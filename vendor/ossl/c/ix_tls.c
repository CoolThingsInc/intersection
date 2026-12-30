/* The only code that calls OpenSSL: a TLS client over memory, and one signature. No sockets, no files, no callbacks into
 * Blood. Handles are pointers in a uint64_t; Blood owns each one once and uses it from one thread at a time.
 * A function that can fail answers with a negative number, and ix_tls_fault says why. */
#include <openssl/bio.h>
#include <openssl/crypto.h>
#include <openssl/err.h>
#include <openssl/evp.h>
#include <openssl/pem.h>
#include <openssl/ssl.h>
#include <openssl/x509v3.h>
#include <stdatomic.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

enum { IX_NONE = 0, IX_CERT = 1, IX_ALERT = 2, IX_PROTOCOL = 3 };

typedef struct {
    SSL *ssl;
    BIO *in, *out;  /* owned by ssl */
    int kind;       /* IX_*, set once */
    int64_t code;   /* X509_V_ERR_*, the alert's number or OpenSSL's packed error */
    int64_t when;   /* the end or the beginning of a certificate that is not valid now, seconds since 1970 */
    char who[256];  /* whom a refused certificate is for, or who signed it */
} ix_conn;

#define CTX(h) ((SSL_CTX *)(uintptr_t)(h))
#define CONN(h) ((ix_conn *)(uintptr_t)(h))

/* Whom connections believe. NULL until ix_tls_ctx_use, and then every connection is refused. A context
 * that was in use is never freed: another thread may be opening a connection from it. */
static _Atomic(SSL_CTX *) in_use;

void ix_tls_ctx_use(uint64_t ctx) { atomic_store(&in_use, CTX(ctx)); }

/* Appends text that a stranger wrote: printable ASCII only, cut where the room ends. */
static void add_text(char *to, size_t room, const unsigned char *p, int n) {
    size_t at = strlen(to);
    for (int i = 0; i < n && at + 1 < room; i++) to[at++] = p[i] >= 0x20 && p[i] < 0x7f ? (char)p[i] : '?';
    to[at] = 0;
}

static void add_names(char *to, size_t room, X509 *x) {
    GENERAL_NAMES *names = X509_get_ext_d2i(x, NID_subject_alt_name, NULL, NULL);
    int told = 0;
    for (int i = 0; i < sk_GENERAL_NAME_num(names) && told < 3; i++) {
        const GENERAL_NAME *g = sk_GENERAL_NAME_value(names, i);
        if (g->type != GEN_DNS) continue;
        if (told++) add_text(to, room, (const unsigned char *)", ", 2);
        add_text(to, room, ASN1_STRING_get0_data(g->d.dNSName), ASN1_STRING_length(g->d.dNSName));
    }
    GENERAL_NAMES_free(names);
}

static void add_issuer(char *to, size_t room, X509 *x) {
    const X509_NAME *n = X509_get_issuer_name(x);
    int at = X509_NAME_get_index_by_NID(n, NID_commonName, -1);
    if (at < 0) at = X509_NAME_get_index_by_NID(n, NID_organizationName, -1);
    if (at < 0) return;
    const ASN1_STRING *s = X509_NAME_ENTRY_get_data(X509_NAME_get_entry(n, at));
    add_text(to, room, ASN1_STRING_get0_data(s), ASN1_STRING_length(s));
}

static int64_t seconds(const ASN1_TIME *t) {
    int days, secs;
    ASN1_TIME *epoch = ASN1_TIME_set(NULL, 0);
    int64_t out = epoch && ASN1_TIME_diff(&days, &secs, epoch, t) ? (int64_t)days * 86400 + secs : 0;
    ASN1_TIME_free(epoch);
    return out;
}

/* Remembers what is wrong with a certificate while it is at hand. Never changes the verdict. */
static int note_certificate(int ok, X509_STORE_CTX *v) {
    if (ok) return ok;
    ix_conn *c = SSL_get_app_data((SSL *)X509_STORE_CTX_get_ex_data(v, SSL_get_ex_data_X509_STORE_CTX_idx()));
    X509 *x = X509_STORE_CTX_get_current_cert(v);
    if (!c || c->kind || !x) return ok;
    c->kind = IX_CERT;
    c->code = X509_STORE_CTX_get_error(v);
    if (c->code == X509_V_ERR_CERT_HAS_EXPIRED) c->when = seconds(X509_get0_notAfter(x));
    else if (c->code == X509_V_ERR_CERT_NOT_YET_VALID) c->when = seconds(X509_get0_notBefore(x));
    else if (c->code == X509_V_ERR_HOSTNAME_MISMATCH || c->code == X509_V_ERR_IP_ADDRESS_MISMATCH) add_names(c->who, sizeof c->who, x);
    else add_issuer(c->who, sizeof c->who, x);
    return ok;
}

/* TLS 1.2 and 1.3, certificates checked, nobody trusted yet. 0: out of memory. */
uint64_t ix_tls_ctx_new(void) {
    ERR_clear_error();
    SSL_CTX *c = SSL_CTX_new(TLS_client_method());
    if (!c) return 0;
    if (!SSL_CTX_set_min_proto_version(c, TLS1_2_VERSION)) {
        SSL_CTX_free(c);
        return 0;
    }
    SSL_CTX_set_verify(c, SSL_VERIFY_PEER, note_certificate);
    SSL_CTX_set_session_cache_mode(c, SSL_SESS_CACHE_OFF);
    SSL_CTX_set_options(c, SSL_OP_NO_RENEGOTIATION | SSL_OP_NO_COMPRESSION);
    SSL_CTX_set_mode(c, SSL_MODE_ENABLE_PARTIAL_WRITE | SSL_MODE_ACCEPT_MOVING_WRITE_BUFFER | SSL_MODE_RELEASE_BUFFERS);
    return (uint64_t)(uintptr_t)c;
}

/* Only for one that was never in use. */
void ix_tls_ctx_free(uint64_t ctx) { SSL_CTX_free(CTX(ctx)); }

static int add_root(SSL_CTX *c, X509 *x) {
    int ok = X509_STORE_add_cert(SSL_CTX_get_cert_store(c), x);
    X509_free(x);
    ERR_clear_error();
    return ok;
}

/* Trusts every certificate of a PEM text and answers how many there were. */
int64_t ix_tls_ctx_add_pem(uint64_t ctx, const uint8_t *p, size_t n) {
    if (n > INT32_MAX) return -1;
    BIO *b = BIO_new_mem_buf(p, (int)n);
    if (!b) return -1;
    int64_t added = 0;
    for (X509 *x; (x = PEM_read_bio_X509(b, NULL, NULL, (void *)"")) != NULL;) added += add_root(CTX(ctx), x);
    ERR_clear_error();
    BIO_free(b);
    return added;
}

int64_t ix_tls_ctx_add_der(uint64_t ctx, const uint8_t *p, size_t n) {
    if (n > INT32_MAX) return -1;
    X509 *x = d2i_X509(NULL, &p, (long)n);
    ERR_clear_error();
    return x ? add_root(CTX(ctx), x) : -1;
}

/* host: a DNS name or an IP address, NUL-terminated. A name is sent as SNI, and the certificate must be
 * issued to it. alpn: protocols, each after its length. 0: nobody is trusted yet, a bad host, or no memory. */
uint64_t ix_tls_conn_new(const char *host, const uint8_t *alpn, size_t alpn_len) {
    ERR_clear_error();
    SSL_CTX *ctx = atomic_load(&in_use);
    if (!ctx || alpn_len > 255) return 0;
    ix_conn *c = OPENSSL_zalloc(sizeof *c);
    if (!c) return 0;
    c->ssl = SSL_new(ctx);
    c->in = BIO_new(BIO_s_mem());
    c->out = BIO_new(BIO_s_mem());
    if (!c->ssl || !c->in || !c->out) {
        BIO_free(c->in);
        BIO_free(c->out);
        goto fail;
    }
    BIO_set_mem_eof_return(c->in, -1); /* empty means "later", not "closed" */
    BIO_set_mem_eof_return(c->out, -1);
    SSL_set_bio(c->ssl, c->in, c->out);
    if (!SSL_set_app_data(c->ssl, c)) goto fail;
    X509_VERIFY_PARAM *v = SSL_get0_param(c->ssl);
    if (X509_VERIFY_PARAM_set1_ip_asc(v, host) != 1) {
        ERR_clear_error();
        X509_VERIFY_PARAM_set_hostflags(v, X509_CHECK_FLAG_NO_PARTIAL_WILDCARDS);
        if (!*host || !X509_VERIFY_PARAM_set1_host(v, host, 0) || !SSL_set_tlsext_host_name(c->ssl, host)) goto fail;
    }
    if (alpn_len > 0 && SSL_set_alpn_protos(c->ssl, alpn, (unsigned)alpn_len) != 0) goto fail;
    SSL_set_connect_state(c->ssl);
    return (uint64_t)(uintptr_t)c;
fail:
    SSL_free(c->ssl);
    OPENSSL_free(c);
    ERR_clear_error();
    return 0;
}

void ix_tls_conn_free(uint64_t h) {
    ix_conn *c = CONN(h);
    SSL_free(c->ssl);
    OPENSSL_free(c);
    ERR_clear_error();
}

/* Bytes from the socket. All of them are taken, or -1. */
int64_t ix_tls_feed(uint64_t h, const uint8_t *p, size_t n) {
    if (n == 0) return 0;
    if (n > INT32_MAX) return -1;
    return BIO_write(CONN(h)->in, p, (int)n) == (int)n ? (int64_t)n : -1;
}

/* Bytes for the socket: how many were put into p, 0 for none. */
int64_t ix_tls_take(uint64_t h, uint8_t *p, size_t n) {
    if (n > INT32_MAX) n = INT32_MAX;
    int r = BIO_read(CONN(h)->out, p, (int)n);
    return r > 0 ? r : 0;
}

/* For r <= 0 from OpenSSL. 0: needs more bytes. -1: the peer said goodbye. -2: broken, see ix_tls_fault. */
static int64_t outcome(ix_conn *c, int r) {
    int e = SSL_get_error(c->ssl, r);
    if (e == SSL_ERROR_WANT_READ || e == SSL_ERROR_WANT_WRITE) return 0;
    if (e == SSL_ERROR_ZERO_RETURN) return -1;
    if (c->kind == IX_NONE) {
        unsigned long q = ERR_peek_error();
        int reason = ERR_GET_REASON(q);
        int alert = ERR_GET_LIB(q) == ERR_LIB_SSL && reason > SSL_AD_REASON_OFFSET && reason < SSL_AD_REASON_OFFSET + 256;
        c->kind = alert ? IX_ALERT : IX_PROTOCOL;
        c->code = alert ? reason - SSL_AD_REASON_OFFSET : (int64_t)q;
    }
    ERR_clear_error();
    return -2;
}

/* 1: established. Otherwise as `outcome`. */
int64_t ix_tls_handshake(uint64_t h) {
    ix_conn *c = CONN(h);
    if (c->kind) return -2;
    ERR_clear_error();
    int r = SSL_do_handshake(c->ssl);
    return r == 1 ? 1 : outcome(c, r);
}

/* n > 0: bytes read or written. Otherwise as `outcome`. */
int64_t ix_tls_read(uint64_t h, uint8_t *p, size_t n) {
    ix_conn *c = CONN(h);
    if (c->kind) return -2;
    if (n > INT32_MAX) n = INT32_MAX;
    ERR_clear_error();
    int r = SSL_read(c->ssl, p, (int)n);
    return r > 0 ? r : outcome(c, r);
}

int64_t ix_tls_write(uint64_t h, const uint8_t *p, size_t n) {
    ix_conn *c = CONN(h);
    if (c->kind) return -2;
    if (n == 0) return 0;
    if (n > INT32_MAX) n = INT32_MAX;
    ERR_clear_error();
    int r = SSL_write(c->ssl, p, (int)n);
    return r > 0 ? r : outcome(c, r);
}

/* Queues the goodbye. */
void ix_tls_shutdown(uint64_t h) {
    ix_conn *c = CONN(h);
    if (!c->kind && SSL_is_init_finished(c->ssl)) SSL_shutdown(c->ssl);
    ERR_clear_error();
}

/* The kind of the failure, its number, its date, and OpenSSL's words for it. The return value is the kind. */
int32_t ix_tls_fault(uint64_t h, int64_t *code, int64_t *when, uint8_t *words, size_t n) {
    ix_conn *c = CONN(h);
    *code = c->code;
    *when = c->when;
    const char *s = c->kind == IX_CERT    ? X509_verify_cert_error_string((long)c->code)
                    : c->kind == IX_ALERT ? SSL_alert_desc_string_long((int)c->code)
                                          : ERR_reason_error_string((unsigned long)c->code);
    if (n > 0) snprintf((char *)words, n, "%s", s ? s : "unknown");
    return c->kind;
}

/* Whom a refused certificate is for, or who signed it: the length of the text. */
int64_t ix_tls_who(uint64_t h, uint8_t *p, size_t n) {
    size_t len = strlen(CONN(h)->who);
    if (len > n) len = n;
    memcpy(p, CONN(h)->who, len);
    return (int64_t)len;
}

/* The protocol the server chose: the length of its name, 0 for none. */
int64_t ix_tls_alpn(uint64_t h, uint8_t *p, size_t n) {
    const unsigned char *a;
    unsigned len;
    SSL_get0_alpn_selected(CONN(h)->ssl, &a, &len);
    if (len == 0 || len > n) return 0;
    memcpy(p, a, len);
    return len;
}

/* Nobody is asked for a password: a key that has one cannot be used. */
static int no_password(char *to, int room, int writing, void *unused) {
    (void)to, (void)room, (void)writing, (void)unused;
    return -1;
}

/* RSA with SHA-256 and PKCS #1 v1.5 over data, by a private key in PEM: how long the signature in p is. -1: this is no
 * such key, or p is too small. */
int64_t ix_tls_sign(const uint8_t *pem, size_t pem_n, const uint8_t *data, size_t data_n, uint8_t *p, size_t n) {
    if (pem_n == 0 || pem_n > INT32_MAX) return -1;
    int64_t out = -1;
    BIO *in = BIO_new_mem_buf(pem, (int)pem_n);
    EVP_PKEY *key = in ? PEM_read_bio_PrivateKey(in, NULL, no_password, NULL) : NULL;
    EVP_MD_CTX *md = EVP_MD_CTX_new();
    size_t len = n;
    if (key && md && EVP_PKEY_get_base_id(key) == EVP_PKEY_RSA && EVP_DigestSignInit(md, NULL, EVP_sha256(), NULL, key) == 1 &&
        EVP_DigestSign(md, p, &len, data, data_n) == 1)
        out = (int64_t)len;
    EVP_MD_CTX_free(md);
    EVP_PKEY_free(key);
    BIO_free(in);
    ERR_clear_error();
    return out;
}
