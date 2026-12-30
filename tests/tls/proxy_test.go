package tls

import (
	"bufio"
	"encoding/base64"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

// The way through a proxy. It is written here from RFC 9110 and RFC 1928, and lets through only whoever says the right
// name and password.

const user, password = "ann", "p@ss: word"

type proxy struct {
	port int
	sync.Mutex
	asked []string // where to
}

// through is the proxy's address with the name and the password in it.
func (p *proxy) through(scheme, as string) string {
	return fmt.Sprintf("%s://%s127.0.0.1:%d", scheme, as, p.port)
}

func (p *proxy) seen() []string {
	p.Lock()
	defer p.Unlock()
	all := p.asked
	p.asked = nil
	return all
}

func (p *proxy) join(to string, c net.Conn, from io.Reader, before func(ok bool)) {
	p.Lock()
	p.asked = append(p.asked, to)
	p.Unlock()
	// Only the proxy knows this name.
	s, err := net.Dial("tcp", strings.Replace(to, "only-the-proxy.example.com", "127.0.0.1", 1))
	before(err == nil)
	if err != nil {
		return
	}
	defer s.Close()
	go func() { io.Copy(s, from); s.(*net.TCPConn).CloseWrite() }()
	io.Copy(c, s)
}

func proxyWith(t testing.TB, handle func(p *proxy, c net.Conn)) *proxy {
	ln := must(net.Listen("tcp", "127.0.0.1:0"))
	t.Cleanup(func() { ln.Close() })
	p := &proxy{port: ln.Addr().(*net.TCPAddr).Port}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() { defer c.Close(); handle(p, c) }()
		}
	}()
	return p
}

// slowly sends byte by byte, so that nothing depends on how an answer is cut.
func slowly(c net.Conn, b string) {
	for i := range len(b) {
		io.WriteString(c, b[i:i+1])
		time.Sleep(time.Millisecond)
	}
}

func httpProxy(p *proxy, c net.Conn) {
	br := bufio.NewReader(c)
	r, err := http.ReadRequest(br)
	if err != nil || r.Method != "CONNECT" || r.Host != r.RequestURI {
		io.WriteString(c, "HTTP/1.1 400 Bad Request\r\n\r\n")
		return
	}
	if r.Header.Get("Proxy-Authorization") != "Basic "+base64.StdEncoding.EncodeToString([]byte(user+":"+password)) {
		slowly(c, "HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\n\r\n")
		return
	}
	p.join(r.RequestURI, c, br, func(ok bool) {
		if ok {
			slowly(c, "HTTP/1.1 200 Connection established\r\nVia: test\r\n\r\n")
		} else {
			io.WriteString(c, "HTTP/1.1 502 Bad Gateway\r\n\r\n")
		}
	})
}

func socksProxy(p *proxy, c net.Conn) {
	read := func(n int) []byte { b := make([]byte, n); io.ReadFull(c, b); return b }
	methods := read(int(read(2)[1]))
	if !strings.Contains(string(methods), "\x02") {
		slowly(c, "\x05\xff")
		return
	}
	slowly(c, "\x05\x02")
	read(1)
	u := string(read(int(read(1)[0])))
	if pass := string(read(int(read(1)[0]))); u != user || pass != password {
		slowly(c, "\x01\x01")
		return
	}
	slowly(c, "\x01\x00")
	head := read(4)
	var host string
	switch head[3] {
	case 1:
		host = net.IP(read(4)).String()
	case 3:
		host = string(read(int(read(1)[0])))
	case 4:
		host = net.IP(read(16)).String()
	}
	port := read(2)
	p.join(net.JoinHostPort(host, fmt.Sprint(int(port[0])<<8|int(port[1]))), c, c, func(ok bool) {
		if ok {
			slowly(c, "\x05\x00\x00\x01\x00\x00\x00\x00\x00\x00")
		} else {
			io.WriteString(c, "\x05\x05\x00\x01\x00\x00\x00\x00\x00\x00")
		}
	})
}

const known, stranger = "ann:p%40ss%3A%20word@", "ann:wrong@"

var kinds = map[string]func(*proxy, net.Conn){"http": httpProxy, "socks5": socksProxy}

func TestProxy(t *testing.T) {
	for scheme, handle := range kinds {
		t.Run(scheme, func(t *testing.T) {
			provider := start(t, how{conf: secure(good("only-the-proxy.example.com"))})
			px := proxyWith(t, handle)
			for _, host := range []string{"only-the-proxy.example.com", "127.0.0.1", "[::1]"} {
				at, want := provider.at(host), fmt.Sprintf("%s:%d", host, provider.port)
				for _, body := range []string{"", "hello"} {
					if a := control[answer](t, "POST", "/ask", map[string]any{"place": place{Address: at, Proxy: px.through(scheme, known)}, "method": "POST", "body": body, "timeout_ms": 5000}); a.Status != 200 {
						t.Fatalf("our own call to %s: %+v", host, a)
					}
					if s := px.seen(); len(s) != 1 || s[0] != want {
						t.Errorf("the proxy was asked for %q, not %s", s, want)
					}
				}
				apply(t, place{ID: "a", Address: at, Value: "REAL", Kind: "anthropic", Proxy: px.through(scheme, known)})
				before := provider.handshakes.Load()
				for range 3 {
					if r := post(t, "a", "id=x", small); r.status != 200 || string(r.body) != sum(small) {
						t.Fatalf("%s: %d %s", host, r.status, r.body)
					}
				}
				if s := px.seen(); len(s) != 1 || s[0] != want || provider.handshakes.Load() != before+1 {
					t.Errorf("three requests in a row made %d connections: %q", provider.handshakes.Load()-before, s)
				}
				// The proxy's password is the proxy's.
				if k := provider.call(t, "x"); strings.Contains(strings.ToLower(k.head), "proxy-") || !strings.Contains(strings.ToLower(k.head), "\r\nx-api-key: real\r\n") {
					t.Errorf("the provider reads\n%s", k.head)
				}
			}
			if r := post(t, "a", "do=blob", small); r.err != nil || string(r.body) != string(blob) {
				t.Errorf("a long answer changed on its way: %d bytes, %v", len(r.body), r.err)
			}
			// Without TLS too.
			plain := start(t, how{})
			apply(t, place{ID: "a", Address: fmt.Sprintf("http://only-the-proxy.example.com:%d", plain.port), Proxy: px.through(scheme, known)})
			if r := post(t, "a", "", small); r.status != 200 || string(r.body) != sum(small) {
				t.Errorf("without TLS: %d %s", r.status, r.body)
			}
			// Whoever has another password at the same proxy does not get the connection of this one.
			px.seen()
			apply(t, place{ID: "a", Address: fmt.Sprintf("http://only-the-proxy.example.com:%d", plain.port), Proxy: px.through(scheme, stranger)})
			if r := post(t, "a", "", small); r.status != 502 {
				t.Errorf("a stranger got through: %d %s", r.status, r.body)
			}
		})
	}
}

func TestProxyRefuses(t *testing.T) {
	provider := start(t, how{conf: secure(good("only-the-proxy.example.com"))})
	closed := fmt.Sprintf("http://only-the-proxy.example.com:%d", nobody)
	says := func(b string) func(*proxy, net.Conn) {
		return func(_ *proxy, c net.Conn) { c.Read(make([]byte, 4096)); io.WriteString(c, b); time.Sleep(50 * time.Millisecond) }
	}
	for _, c := range []struct {
		name, scheme, as, to string
		handle               func(*proxy, net.Conn)
		cause, why           string
	}{
		{"wrong password", "http", stranger, "", httpProxy, "Proxy", "wants another name or password: 407"},
		{"wrong password", "socks5", stranger, "", socksProxy, "Proxy", "wants another name or password"},
		{"no name", "socks5", "", "", socksProxy, "Proxy", "wants a name and a password"},
		{"nobody behind it", "http", known, closed, httpProxy, "Proxy", "does not let us through: 502"},
		{"nobody behind it", "socks5", known, closed, socksProxy, "Proxy", "was refused by the server"},
		{"not a proxy", "http", "", "", says("SSH-2.0-OpenSSH_9.9\r\n\r\n"), "Proxy", "does not speak HTTP"},
		{"not a proxy", "socks5", "", "", says("HTTP/1.1 400 Bad Request\r\n\r\n"), "Proxy", "does not speak SOCKS5"},
		{"hangs up", "http", "", "", func(*proxy, net.Conn) {}, "", ""},
		{"hangs up", "socks5", "", "", func(*proxy, net.Conn) {}, "", ""},
		{"says too much", "http", "", "", says("HTTP/1.1 200 OK\r\n\r\nhello"), "Proxy", "said more than it should"},
		{"never ends", "http", "", "", says("HTTP/1.1 200 OK\r\nX: " + strings.Repeat("x", 40_000)), "", ""},
		{"silent", "http", "", "", func(_ *proxy, c net.Conn) { io.Copy(io.Discard, c) }, "Nobody", "no connection in time"},
	} {
		t.Run(c.scheme+" "+c.name, func(t *testing.T) {
			to := c.to
			if to == "" {
				to = provider.at("only-the-proxy.example.com")
			}
			px := proxyWith(t, c.handle)
			through := px.through(c.scheme, c.as)
			a := control[answer](t, "POST", "/ask", map[string]any{"place": place{Address: to, Proxy: through}, "timeout_ms": 1500})
			a.Cause = strings.TrimPrefix(a.Cause, "Cause.")
			if a.Status != 0 || c.cause != "" && a.Cause != c.cause || !strings.Contains(a.Why, c.why) {
				t.Errorf("%+v", a)
			}
			if c.name == "silent" {
				return
			}
			journal(t)
			apply(t, place{ID: "a", Address: to, Proxy: through})
			if r := post(t, "a", "", small); r.status != 502 || strings.Contains(string(r.body), "127.0.0.1:"+fmt.Sprint(px.port)) {
				t.Errorf("the client reads: %d %s", r.status, r.body)
			}
			if j := ending(t); len(j) != 1 || j[0].Reason != "provider_unreachable" || !strings.Contains(j[0].Details, c.why) || strings.Contains(j[0].Details, "wrong") {
				t.Errorf("the owner reads: %+v", j)
			}
		})
	}
	if provider.asked.Load() != 0 {
		t.Error("something was sent")
	}
}
