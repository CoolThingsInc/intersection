package wire

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"testing"
	"time"
)

// A client that sees exactly what is on the wire.

// reply is an answer as the client's socket saw it.
type reply struct {
	line   string
	status int
	fields
	interim []string // status lines before the final one
	framing string   // chunked, length, close, none
	body    []byte
	whole   bool   // the framing itself proved the end of the body
	end     string // how the connection ended if not whole
	headAt  time.Time
}

func (r *reply) String() string {
	return fmt.Sprintf("%q framing=%s body=%d bytes whole=%v end=%q", r.line, r.framing, len(r.body), r.whole, r.end)
}

// ask is one request. Fields are raw header lines.
type ask struct {
	method, target string
	secret         string
	fields         []string
	body           []byte
	chunked        bool
	seen           func([]byte) // called with pieces of the answer as they arrive
}

func post(target string, body string) ask {
	return ask{method: "POST", target: target, body: []byte(body), fields: []string{"Content-Type: application/json"}}
}

func (a ask) with(lines ...string) ask {
	a.fields = append(append([]string(nil), a.fields...), lines...)
	return a
}

func (a ask) as(k key) ask { a.secret = k.secret; return a }

func (a ask) head() []byte {
	var b bytes.Buffer
	fmt.Fprintf(&b, "%s %s HTTP/1.1\r\nHost: llm.example\r\n", a.method, a.target)
	if a.secret != "" {
		fmt.Fprintf(&b, "x-api-key: %s\r\n", a.secret)
	}
	for _, l := range a.fields {
		b.WriteString(l + "\r\n")
	}
	if a.chunked {
		b.WriteString("Transfer-Encoding: chunked\r\n")
	} else if a.method == "POST" {
		fmt.Fprintf(&b, "Content-Length: %d\r\n", len(a.body))
	}
	b.WriteString("\r\n")
	return b.Bytes()
}

func dial(t testing.TB, addr string) *net.TCPConn { t.Helper(); return dialBy(t, net.Dialer{}, addr) }

// dialNarrow connects a client that has room for 4 KB.
func dialNarrow(t testing.TB, addr string) *net.TCPConn {
	t.Helper()
	c := dialBy(t, net.Dialer{Control: smallPackets}, addr)
	c.SetReadBuffer(4 << 10)
	return c
}

func dialBy(t testing.TB, d net.Dialer, addr string) *net.TCPConn {
	t.Helper()
	d.Timeout = 5 * time.Second
	c, err := d.Dial("tcp4", addr)
	if err != nil {
		t.Fatal(err)
	}
	c.SetDeadline(time.Now().Add(60 * time.Second))
	t.Cleanup(func() { c.Close() })
	return c.(*net.TCPConn)
}

// send asks on a fresh connection and reads the whole answer.
func (g *gateway) send(t testing.TB, a ask) *reply {
	t.Helper()
	c := dial(t, g.addr)
	defer c.Close()
	go func() {
		c.Write(a.head())
		if a.chunked {
			c.Write(chunked(a.body, 70_000))
		} else {
			c.Write(a.body)
		}
	}()
	return read(c, a)
}

func chunked(body []byte, most int) []byte {
	var b bytes.Buffer
	for len(body) > 0 {
		n := min(len(body), most)
		fmt.Fprintf(&b, "%x\r\n%s\r\n", n, body[:n])
		body = body[n:]
	}
	b.WriteString("0\r\n\r\n")
	return b.Bytes()
}

type watcher struct {
	buf  bytes.Buffer
	seen func([]byte)
}

func (w *watcher) Write(b []byte) (int, error) {
	if w.seen != nil {
		w.seen(b)
	}
	return w.buf.Write(b)
}

func read(c net.Conn, a ask) *reply { return readFrom(bufio.NewReaderSize(c, 64<<10), a) }

func readFrom(br *bufio.Reader, a ask) *reply {
	r := &reply{framing: "none"}
	for {
		raw, err := readHead(br)
		if err != nil {
			r.end = ended(err)
			return r
		}
		r.line, r.fields = parseHead(raw)
		r.status, _ = strconv.Atoi(strings.SplitN(r.line+"  ", " ", 3)[1])
		if r.status >= 200 || r.status == 101 {
			break
		}
		r.interim = append(r.interim, r.line)
	}
	r.headAt = time.Now()
	w := &watcher{seen: a.seen}
	var err error
	switch length := r.get("content-length"); {
	case a.method == "HEAD" || r.status == 204 || r.status == 304:
		r.whole = true
	case len(r.get("transfer-encoding")) > 0:
		r.framing = "chunked"
		_, r.whole, err = readChunks(br, w)
	case len(length) > 0:
		r.framing = "length"
		n, _ := strconv.ParseInt(length[0], 10, 64)
		var got int64
		got, err = io.CopyN(w, br, n)
		r.whole = got == n
	default:
		r.framing = "close"
		_, err = io.Copy(w, br)
	}
	if !r.whole {
		r.end = ended(err)
	}
	r.body = w.buf.Bytes()
	return r
}

func sum(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:]) }

func clip(b []byte) string {
	if len(b) > 300 {
		return string(b[:300]) + "…"
	}
	return string(b)
}
