//go:build ignore

/* Feeds the C layer of vendor/ossl what a broken or hostile server could send. A real OpenSSL server answers
 * in memory, its bytes are changed on the way, and every other round it shows a certificate with random names.
 * Checked: no crash, no access outside of memory (build it with the sanitizers), and never one byte of data
 * that the server did not send. Usage: fuzz SEED ROUNDS */
#include "../../vendor/ossl/c/ix_tls.c"
#include <openssl/rsa.h>
#include <stdio.h>
#include <stdlib.h>

#define HOST "provider.test"

static uint64_t s[2];
static uint32_t rnd(uint32_t n) {
    uint64_t a = s[0], b = s[1];
    s[0] = b;
    a ^= a << 23;
    s[1] = a ^ b ^ (a >> 17) ^ (b >> 26);
    return (uint32_t)((s[1] + b) >> 32) % n;
}

static uint8_t data[200000], wire[1 << 20];
static long opened, refused, whole, broken, waiting;

static void lie(const char *what, long round) {
    printf("WRONG: %s in round %ld\n", what, round);
    exit(1);
}

static size_t mangle(uint8_t *p, size_t n, size_t cap) {
    if (n == 0) return n;
    size_t at = rnd((uint32_t)n), k;
    switch (rnd(8)) {
    case 0: p[at] ^= 1u << rnd(8); return n;
    case 1: return at; /* cut off */
    case 2: for (size_t i = at; i < n && i < at + 64; i++) p[i] = (uint8_t)rnd(256); return n;
    case 3: if (n * 2 >= cap) return n; memcpy(p + n, p, n); return n * 2;
    case 4: p[0] = (uint8_t)rnd(256); return n; /* the type of the record */
    case 5: if (n > 4) { p[3] = (uint8_t)rnd(256); p[4] = (uint8_t)rnd(256); } return n; /* its length */
    case 6:
        n = rnd(20000);
        for (size_t i = 0; i < n; i++) p[i] = (uint8_t)rnd(256);
        if (n > 2 && rnd(2)) { p[0] = (uint8_t)(20 + rnd(5)); p[1] = 3; p[2] = 3; }
        return n;
    default:
        k = rnd(600);
        if (n + k >= cap) return n;
        memmove(p + at + k, p + at, n - at);
        for (size_t i = 0; i < k; i++) p[at + i] = (uint8_t)rnd(256);
        return n + k;
    }
}

static X509 *certificate(EVP_PKEY *key, const char *name, X509 *by, EVP_PKEY *by_key, int odd) {
    X509 *x = X509_new();
    X509_set_version(x, 2);
    ASN1_INTEGER_set(X509_get_serialNumber(x), 1 + rnd(1u << 30));
    X509_gmtime_adj(X509_getm_notBefore(x), odd && !rnd(4) ? 86400 : -86400);
    X509_gmtime_adj(X509_getm_notAfter(x), odd && !rnd(4) ? -3600 : 864000);
    X509_set_pubkey(x, key);
    X509_NAME *n = X509_get_subject_name(x);
    uint8_t text[200];
    if (odd) {
        size_t len = 1 + rnd(60);
        for (size_t i = 0; i < len; i++) text[i] = (uint8_t)rnd(256);
        X509_NAME_add_entry_by_NID(n, NID_organizationName, V_ASN1_T61STRING, text, (int)len, -1, 0);
    }
    X509_NAME_add_entry_by_txt(n, "CN", MBSTRING_ASC, (const uint8_t *)name, -1, -1, 0);
    X509_set_issuer_name(x, by ? X509_get_subject_name(by) : n);
    GENERAL_NAMES *names = sk_GENERAL_NAME_new_null();
    for (uint32_t i = 0, many = odd ? rnd(12) : 1; i < many; i++) {
        size_t len = strlen(name);
        memcpy(text, name, len);
        if (odd && rnd(8)) { len = rnd(sizeof text); for (size_t j = 0; j < len; j++) text[j] = (uint8_t)rnd(256); }
        GENERAL_NAME *g = GENERAL_NAME_new();
        ASN1_IA5STRING *v = ASN1_IA5STRING_new();
        ASN1_STRING_set(v, text, (int)len);
        GENERAL_NAME_set0_value(g, odd && !rnd(6) ? GEN_URI : GEN_DNS, v);
        sk_GENERAL_NAME_push(names, g);
    }
    if (by) X509_add1_ext_i2d(x, NID_subject_alt_name, names, 0, 0);
    sk_GENERAL_NAME_pop_free(names, GENERAL_NAME_free);
    if (!by) {
        BASIC_CONSTRAINTS *b = BASIC_CONSTRAINTS_new();
        b->ca = 1;
        X509_add1_ext_i2d(x, NID_basic_constraints, b, 1, 0);
        BASIC_CONSTRAINTS_free(b);
    }
    X509_sign(x, by_key ? by_key : key, EVP_sha256());
    return x;
}

static void one(long r, SSL_CTX *server, X509 *odd) {
    uint64_t h = ix_tls_conn_new(HOST, (const uint8_t *)"\x08http/1.1", 9);
    if (!h) lie("no connection", r);
    SSL *ss = SSL_new(server);
    if (odd) SSL_use_certificate(ss, odd);
    BIO *in = BIO_new(BIO_s_mem()), *out = BIO_new(BIO_s_mem());
    BIO_set_mem_eof_return(in, -1);
    BIO_set_mem_eof_return(out, -1);
    SSL_set_bio(ss, in, out);
    SSL_set_accept_state(ss);
    int clean = !odd && !rnd(10);  /* nothing is changed */
    uint32_t evil = rnd(8);        /* from this turn on, now and then */
    size_t sent = 0, have = 0, total = 1 + rnd(sizeof data);
    int open = 0, over = 0, idle = 0, closed = 0;
    if (ix_tls_handshake(h) != 0) lie("a handshake without the server", r);
    for (uint32_t turn = 0; !over && idle < 4; turn++) {
        for (int64_t n; (n = ix_tls_take(h, wire, sizeof wire)) > 0;) BIO_write(in, wire, (int)n);
        if (!SSL_is_init_finished(ss)) {
            SSL_do_handshake(ss);
        } else if (sent < total) {
            size_t k = 1 + rnd(40000);
            if (k > total - sent) k = total - sent;
            if (SSL_write(ss, data + sent, (int)k) == (int)k) sent += k;
            if (r % 16 == 1 && SSL_version(ss) == TLS1_3_VERSION) SSL_key_update(ss, SSL_KEY_UPDATE_REQUESTED);
        } else if (!closed) {
            SSL_shutdown(ss);
            closed = 1;
        }
        ERR_clear_error();
        int n = BIO_read(out, wire, (int)(sizeof wire / 2));
        size_t m = n > 0 ? (size_t)n : 0;
        idle = m ? 0 : idle + 1;
        if (!clean && turn >= evil && rnd(2)) m = mangle(wire, m, sizeof wire);
        for (size_t at = 0; at < m && !over;) {
            size_t k = 1 + rnd(20000);
            if (k > m - at) k = m - at;
            uint8_t *copy = malloc(k); /* a block of its own shows every byte read past it */
            memcpy(copy, wire + at, k);
            if (ix_tls_feed(h, copy, k) != (int64_t)k) lie("not all was taken", r);
            free(copy);
            at += k;
            if (!open) {
                int64_t q = ix_tls_handshake(h);
                if (q == 1) { open = 1; opened++; }
                else if (q < 0) { refused++; over = 1; }
            }
            while (open && !over) {
                size_t room = 1 + rnd(17000);
                uint8_t *b = malloc(room);
                int64_t q = ix_tls_read(h, b, room);
                if (q > 0) {
                    if (have + (size_t)q > sent || memcmp(b, data + have, (size_t)q)) lie("data the server did not send", r);
                    have += (size_t)q;
                }
                free(b);
                if (q == 0) break;
                if (q < 0) {
                    over = 1;
                    if (q == -1 && have != total) lie("a clean end before all the data", r);
                    if (q == -1) whole++; else broken++;
                }
            }
            if (open && !over && !rnd(8)) { uint8_t b[64]; memset(b, 7, sizeof b); ix_tls_write(h, b, sizeof b); }
        }
    }
    if (!over) waiting++;
    if (clean && have != total) lie("an unchanged connection did not deliver", r);
    int64_t code, when;
    size_t room = 1 + rnd(300);
    uint8_t *w = malloc(room);
    ix_tls_fault(h, &code, &when, w, room);
    ix_tls_who(h, w, room);
    ix_tls_alpn(h, w, room);
    if (rnd(2)) ix_tls_shutdown(h);
    if (over) {
        if (ix_tls_read(h, w, room) > 0) lie("data after the end", r);
        ix_tls_write(h, w, 1);
        ix_tls_handshake(h);
    }
    free(w);
    ix_tls_conn_free(h);
    SSL_free(ss);
}

int main(int c, char **v) {
    if (c < 3) return 2;
    s[0] = strtoull(v[1], 0, 10) * 0x9E3779B97F4A7C15ull + 1;
    s[1] = 88172645463325252ull;
    for (int i = 0; i < 20; i++) rnd(2);
    long rounds = atol(v[2]);
    for (size_t i = 0; i < sizeof data; i++) data[i] = (uint8_t)rnd(256);

    EVP_PKEY *ca_key = EVP_EC_gen("P-256"), *key = EVP_EC_gen("P-256");
    X509 *ca = certificate(ca_key, "Test CA", 0, 0, 0), *good = certificate(key, HOST, ca, ca_key, 0);
    uint8_t *der = 0;
    int size = i2d_X509(ca, &der);
    if (ix_tls_conn_new(HOST, data, 0) != 0) lie("a connection that trusts nobody", 0);
    uint64_t ctx = ix_tls_ctx_new();
    if (ix_tls_ctx_add_der(ctx, der, (size_t)size) != 1) lie("the authority was not taken", 0);
    ix_tls_ctx_use(ctx);
    SSL_CTX *server[2];
    for (int i = 0; i < 2; i++) {
        server[i] = SSL_CTX_new(TLS_server_method());
        if (i) SSL_CTX_set_max_proto_version(server[i], TLS1_2_VERSION);
        if (SSL_CTX_use_certificate(server[i], good) != 1 || SSL_CTX_use_PrivateKey(server[i], key) != 1) return 4;
    }
    for (long r = 0; r < rounds; r++) {
        X509 *odd = r % 8 == 3 ? certificate(key, HOST, rnd(4) ? ca : good, rnd(4) ? ca_key : key, 1) : 0;
        one(r, server[r & 1], odd);
        X509_free(odd);
        /* What the owner's file could hold. */
        if (r % 64 == 0) {
            size_t n = rnd(3000);
            uint8_t *junk = malloc(n + 1);
            for (size_t i = 0; i < n; i++) junk[i] = (uint8_t)rnd(256);
            if (n > 40 && rnd(2)) memcpy(junk, "-----BEGIN CERTIFICATE-----\n", 28);
            uint64_t other = ix_tls_ctx_new();
            if (ix_tls_ctx_add_pem(other, junk, n) > 0 || ix_tls_ctx_add_der(other, junk, n) > 0) lie("noise became an authority", r);
            free(junk);
            ix_tls_ctx_free(other);
        }
    }
    printf("%ld rounds: %ld opened, %ld refused, %ld whole, %ld broken while reading, %ld still waiting\n", rounds, opened, refused, whole, broken, waiting);
    /* On Linux the sanitizer now looks for what nobody has freed, and that has to be a fault of the rounds. */
    for (int i = 0; i < 2; i++) SSL_CTX_free(server[i]);
    X509_free(good);
    X509_free(ca);
    EVP_PKEY_free(key);
    EVP_PKEY_free(ca_key);
    OPENSSL_free(der);
    return 0;
}
