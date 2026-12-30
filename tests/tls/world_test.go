// Package tls drives the gateway's way to providers over real TLS: providers that keep, break and mangle
// the protocol, certificates of every kind, and on Linux a name server of our own. `mise run tls` builds
// and runs it here, `tests/tls/linux` inside a Linux without any network.
package tls

import (
	"bufio"
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"flag"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var (
	long    = flag.Bool("long", false, "also run what takes minutes")
	measure = flag.Bool("measure", false, "also print speed and memory")
	beside  = flag.Bool("beside", false, "take other ports, so that a second run of this suite has room")
	program = flag.String("way", "../../out/way", "the gateway to test")
	names   = flag.Bool("names", false, "answer DNS on 127.0.0.1:53, which /etc/resolv.conf has to name")
	rounds  = flag.Int("rounds", 300, "damaged connections to try")
)

var (
	gatePort    = 18141
	controlPort = 18142
	nobody      = 18143 // nothing listens here
)

var (
	ca    = newAuthority("Test CA")
	alien = newAuthority("Somebody Else")
	way   *gateway
)

// Certificates.

type authority struct {
	cert *x509.Certificate
	key  *ecdsa.PrivateKey
	der  []byte
}

func must[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

func newAuthority(name string) *authority {
	key := must(ecdsa.GenerateKey(elliptic.P256(), rand.Reader))
	t := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: name}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(240 * time.Hour),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign}
	der := must(x509.CreateCertificate(rand.Reader, t, t, &key.PublicKey, key))
	return &authority{must(x509.ParseCertificate(der)), key, der}
}

// issue makes a server certificate. until: how long from now it is valid.
func (a *authority) issue(from, until time.Duration, hosts ...string) *tls.Certificate {
	key := must(ecdsa.GenerateKey(elliptic.P256(), rand.Reader))
	t := &x509.Certificate{SerialNumber: big.NewInt(time.Now().UnixNano()), Subject: pkix.Name{CommonName: hosts[0]}, NotBefore: time.Now().Add(from), NotAfter: time.Now().Add(until),
		KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	for _, h := range hosts {
		if ip := net.ParseIP(h); ip != nil {
			t.IPAddresses = append(t.IPAddresses, ip)
		} else {
			t.DNSNames = append(t.DNSNames, h)
		}
	}
	parent, signer, chain := a.cert, a.key, [][]byte(nil)
	if a == selfSigned {
		parent, signer = t, key
	}
	chain = append(chain, must(x509.CreateCertificate(rand.Reader, t, parent, &key.PublicKey, signer)))
	return &tls.Certificate{Certificate: chain, PrivateKey: key}
}

var selfSigned = &authority{}

func good(hosts ...string) *tls.Certificate {
	return ca.issue(-time.Hour, 24*time.Hour, append([]string{"localhost", "127.0.0.1", "::1"}, hosts...)...)
}

// Providers.

type provider struct {
	port                   int
	cert                   atomic.Pointer[tls.Certificate] // of startAt: may change
	met, asked, handshakes atomic.Int64
	last                   sync.Map // path -> *call
	stop                   func()
}

type call struct {
	head string
	size int64
	sum  string
	link int64
	nth  int
	sni  string
	vers uint16
	idle time.Duration
}

type how struct {
	conf *tls.Config             // nil: plain TCP
	raw  func(net.Conn)          // instead of everything
	host string                  // default: every address
	wrap func(net.Conn) net.Conn // between the socket and TLS
}

func start(t testing.TB, h how) *provider { return listen(t, h, 0) }

// startAt opens a provider at one address and port. Its certificate can be exchanged while it runs.
func startAt(t testing.TB, host string, port int, cert *tls.Certificate) *provider {
	conf := &tls.Config{NextProtos: []string{"http/1.1"}}
	p := listen(t, how{conf: conf, host: host}, port)
	p.cert.Store(cert)
	conf.GetCertificate = func(*tls.ClientHelloInfo) (*tls.Certificate, error) { return p.cert.Load(), nil }
	return p
}

func listen(t testing.TB, h how, port int) *provider {
	ln, err := net.Listen("tcp", net.JoinHostPort(h.host, strconv.Itoa(port)))
	if err != nil {
		t.Fatal(err)
	}
	p := &provider{port: ln.Addr().(*net.TCPAddr).Port}
	p.stop = func() { ln.Close() }
	t.Cleanup(p.stop)
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			n := p.met.Add(1)
			go func() {
				defer c.Close()
				if h.raw != nil {
					h.raw(c)
					return
				}
				if h.wrap != nil {
					c = h.wrap(c)
				}
				if h.conf != nil {
					s := tls.Server(c, h.conf)
					if s.Handshake() != nil {
						return
					}
					p.handshakes.Add(1)
					c = s
				}
				p.serve(c, n)
			}()
		}
	}()
	return p
}

func secure(cert *tls.Certificate) *tls.Config {
	return &tls.Config{Certificates: []tls.Certificate{*cert}, NextProtos: []string{"h2", "http/1.1"}}
}

func (p *provider) at(host string) string { return fmt.Sprintf("https://%s:%d", host, p.port) }

var blob = func() []byte {
	b := make([]byte, 700_001)
	for i := range b {
		b[i] = byte(i*7 + i>>9)
	}
	return b
}()

const sse = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n"

func chunk(s string) string { return fmt.Sprintf("%x\r\n%s\r\n", len(s), s) }

func abort(c net.Conn) {
	if s, ok := c.(*tls.Conn); ok {
		c = s.NetConn()
	}
	if t, ok := c.(*net.TCPConn); ok {
		t.SetLinger(0)
	}
	c.Close()
}

func (p *provider) serve(c net.Conn, link int64) {
	br := bufio.NewReaderSize(c, 65536)
	var since time.Time
	for nth := 1; ; nth++ {
		var head strings.Builder
		for !strings.HasSuffix(head.String(), "\r\n\r\n") {
			line, err := br.ReadString('\n')
			if err != nil {
				return
			}
			head.WriteString(line)
		}
		k := &call{head: head.String(), link: link, nth: nth}
		if !since.IsZero() {
			k.idle = time.Since(since)
		}
		if s, ok := c.(*tls.Conn); ok {
			st := s.ConnectionState()
			k.sni, k.vers = st.ServerName, st.Version
		}
		p.asked.Add(1)
		target := strings.Fields(k.head)[1]
		u := must(url.Parse(target))
		q := u.Query()
		num := func(name string) int { n, _ := strconv.Atoi(q.Get(name)); return n }
		do := q.Get("do")
		p.last.Store(q.Get("id"), k)
		if do == "early" {
			io.WriteString(c, "HTTP/1.1 413 Too Large\r\nContent-Length: 5\r\nConnection: close\r\n\r\nearly")
			time.Sleep(time.Duration(num("ms")) * time.Millisecond)
			return
		}
		body := sha256.New()
		if i := strings.Index(strings.ToLower(k.head), "\r\ncontent-length: "); i >= 0 {
			n, _ := strconv.ParseInt(strings.TrimSpace(strings.SplitN(k.head[i+18:], "\r\n", 2)[0]), 10, 64)
			got, err := io.CopyN(body, br, n)
			if k.size = got; err != nil {
				return
			}
		}
		k.sum = hex.EncodeToString(body.Sum(nil))
		switch do {
		case "stream":
			io.WriteString(c, sse)
			for i := range num("n") {
				time.Sleep(time.Duration(num("ms")) * time.Millisecond)
				if _, err := io.WriteString(c, chunk(fmt.Sprintf("data: %d %d\n\n", i, time.Now().UnixNano()))); err != nil {
					return
				}
			}
			io.WriteString(c, "0\r\n\r\n")
		case "blob":
			io.WriteString(c, sse)
			for at, n := 0, 1; at < len(blob); n = n*7%9973 + 1 {
				end := min(at+n, len(blob))
				if _, err := io.WriteString(c, chunk(string(blob[at:end]))); err != nil {
					return
				}
				at = end
			}
			io.WriteString(c, "0\r\n\r\n")
			if num("once") == 1 {
				return
			}
		case "big":
			fmt.Fprintf(c, "HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n", num("mb")<<20)
			for range num("mb") * 16 {
				if _, err := c.Write(make([]byte, 65536)); err != nil {
					return
				}
			}
		case "reset":
			abort(c)
			return
		case "close":
			return
		case "part":
			io.WriteString(c, sse+chunk("data: part\n\n"))
			time.Sleep(100 * time.Millisecond)
			abort(c)
			return
		case "junk":
			io.WriteString(c, "this is not http\r\n\r\n")
			return
		case "late":
			time.Sleep(time.Duration(num("ms")) * time.Millisecond)
			fallthrough
		case "last": // answers, and its idle time ends soon after
			io.WriteString(c, "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok")
			if do == "last" {
				c.SetReadDeadline(time.Now().Add(time.Duration(num("ms")) * time.Millisecond))
			}
		default:
			fmt.Fprintf(c, "HTTP/1.1 200 OK\r\nContent-Length: %d\r\n\r\n%s", len(k.sum), k.sum)
		}
		since = time.Now()
	}
}

func (p *provider) call(t testing.TB, id string) *call {
	t.Helper()
	k, ok := p.last.Load(id)
	if !ok {
		t.Fatalf("the provider never saw %s", id)
	}
	return k.(*call)
}

// The gateway.

type gateway struct {
	cmd  *exec.Cmd
	said bytes.Buffer
	done chan struct{}
}

type place struct {
	ID      string `json:"id"`
	Address string `json:"address"`
	Header  string `json:"header"`
	Value   string `json:"value"`
	Kind    string `json:"kind,omitempty"`
	Proxy   string `json:"proxy,omitempty"`
}

func TestMain(m *testing.M) {
	flag.Parse()
	if *beside {
		for _, port := range []*int{&gatePort, &controlPort, &nobody} {
			*port += 10
		}
	}
	os.Exit(run(m))
}

func run(m *testing.M) int {
	dir := must(os.MkdirTemp("", "ix-tls"))
	defer os.RemoveAll(dir)
	file := filepath.Join(dir, "ca.pem")
	os.WriteFile(file, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: ca.der}), 0o600)
	// A list of our own beside the owner's file: the system has none in an empty container.
	os.WriteFile(filepath.Join(dir, "list.pem"), pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: newAuthority("Nobody's CA").der}), 0o600)
	os.Mkdir(filepath.Join(dir, "assets"), 0o700)
	os.Rename(filepath.Join(dir, "list.pem"), filepath.Join(dir, "assets", "ca.pem"))
	if *names {
		if err := serveNames(); err != nil {
			fmt.Println(err)
			return 1
		}
	}
	way = &gateway{done: make(chan struct{})}
	way.cmd = exec.Command(*program)
	way.cmd.Env = []string{fmt.Sprintf("IX_LISTEN=%d", gatePort), fmt.Sprintf("CONTROL=%d", controlPort), "IX_CA_FILE=" + file, "IX_ASSETS=" + filepath.Join(dir, "assets")}
	way.cmd.Stderr = &way.said
	if err := way.cmd.Start(); err != nil {
		fmt.Println(err)
		return 1
	}
	go func() { way.cmd.Wait(); close(way.done) }()
	for range 500 {
		if c, err := net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", controlPort)); err == nil {
			c.Close()
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	code := m.Run()
	select {
	case <-way.done:
		fmt.Printf("FAIL: the gateway died: %v\n%s\n", way.cmd.ProcessState, way.said.String())
		return 1
	default:
	}
	way.cmd.Process.Kill()
	return code
}

func control[T any](t testing.TB, method, path string, body any) T {
	t.Helper()
	req := must(http.NewRequest(method, fmt.Sprintf("http://127.0.0.1:%d%s", controlPort, path), bytes.NewReader(must(json.Marshal(body)))))
	r, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	raw := must(io.ReadAll(r.Body))
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("%s %s: %v: %s", method, path, err, raw)
	}
	return out
}

type answer struct {
	Status     int
	Body       string
	Cause, Why string
	Ms         int64
}

type ended struct {
	Path                      string
	Status                    int
	Reason, Details, Attempts string
}

// apply puts places in force; what is not named is gone.
func apply(t testing.TB, places ...place) answer {
	t.Helper()
	return control[answer](t, "POST", "/apply", places)
}

func ask(t testing.TB, address string, ms int) answer {
	t.Helper()
	a := control[answer](t, "POST", "/ask", map[string]any{"place": place{ID: "tried", Address: address}, "target": "/v1/models?id=ask", "timeout_ms": ms})
	a.Cause = strings.TrimPrefix(a.Cause, "Cause.")
	return a
}

func journal(t testing.TB) []ended { t.Helper(); return control[[]ended](t, "GET", "/journal", nil) }

// ending waits for the record of the last request: it is written after the client has its answer.
func ending(t testing.TB) (all []ended) {
	t.Helper()
	for range 100 {
		if all = append(all, journal(t)...); len(all) > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	return all
}

type reply struct {
	status int
	head   http.Header
	body   []byte
	err    error // of the body: nil when it is whole
	took   time.Duration
}

var client = &http.Client{Transport: &http.Transport{MaxIdleConnsPerHost: 256, DisableCompression: true}}

func request(to, query string, body []byte) *http.Request {
	r := must(http.NewRequest("POST", fmt.Sprintf("http://127.0.0.1:%d/%s/v1/messages?%s", gatePort, to, query), bytes.NewReader(body)))
	r.Header.Set("X-Api-Key", "sk-ix-anybody")
	r.Header.Set("Content-Type", "application/json")
	return r
}

// post sends a request to a model through the gate. query: what the provider should do.
func post(t testing.TB, to, query string, body []byte) reply {
	t.Helper()
	req := request(to, query, body)
	began := time.Now()
	r, err := client.Do(req)
	if err != nil {
		return reply{err: err, took: time.Since(began)}
	}
	defer r.Body.Close()
	got, err := io.ReadAll(r.Body)
	return reply{r.StatusCode, r.Header, got, err, time.Since(began)}
}

var small = []byte(`{"model":"m","max_tokens":1,"messages":[{"role":"user","content":"hi"}]}`)

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func large(mb int) []byte {
	b := bytes.Repeat([]byte("0123456789abcdef"), mb<<16)
	copy(b, `{"model":"m","max_tokens":1,"messages":[{"role":"user","content":"`)
	copy(b[len(b)-4:], `"}]}`)
	return b
}
