package wire

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

// The other side of the gateway: a provider with every byte under control. The same thing plays the console.

// field is one header line as it was on the wire, without the blanks around the value.
type field struct{ name, value string }

type fields []field

func (fs fields) get(name string) []string {
	var out []string
	for _, f := range fs {
		if strings.EqualFold(f.name, name) {
			out = append(out, f.value)
		}
	}
	return out
}

func (fs fields) one(name string) string { return strings.Join(fs.get(name), ", ") }

// call is one request as the provider received it.
type call struct {
	method, target string
	fields
	framing string // length, chunked, none
	size    int64
	sum     string
	at      time.Time
	// link counts the provider's connections: requests with the same number came over the same one.
	link int64
}

// link is the provider's end of one connection.
type link struct {
	c  *net.TCPConn
	br *bufio.Reader
	n  int64
	// keep: the next request may come over this connection. A script sets it before it says anything.
	keep bool
	// gone gets the moment when a kept connection ends.
	gone chan time.Time
}

func (l *link) say(s string) error {
	if !l.keep {
		s = closing(s)
	}
	_, err := l.c.Write([]byte(s))
	return err
}

// closing puts into an answer that its connection ends with it, as an honest server does. Without it the
// gateway would be right to send another request over a connection that is just being closed.
func closing(s string) string {
	head, rest, ok := strings.Cut(s, "\r\n\r\n")
	if !ok || !strings.HasPrefix(head, "HTTP/1.1 ") {
		return s
	}
	if strings.HasPrefix(head, "HTTP/1.1 1") {
		return head + "\r\n\r\n" + closing(rest)
	}
	if strings.Contains(strings.ToLower(head), "\r\nconnection:") {
		return s
	}
	return head + "\r\nConnection: close\r\n\r\n" + rest
}

// kept is a script whose connection stays open for the next request.
func kept(run script) script { return func(l *link, c *call) { l.keep = true; run(l, c) } }

// reset closes so that the gateway sees RST instead of an orderly end.
func (l *link) reset() { l.c.SetLinger(0); l.c.Close() }

// waitGone reads until the gateway closes and tells when that was. Zero: it did not within d.
func (l *link) waitGone(d time.Duration) time.Time {
	l.c.SetReadDeadline(time.Now().Add(d))
	if _, err := io.Copy(io.Discard, l.br); ended(err) == "timeout" {
		return time.Time{}
	}
	return time.Now()
}

func ended(err error) string {
	var ne net.Error
	switch {
	case err == nil, errors.Is(err, io.EOF):
		return "eof"
	case errors.Is(err, syscall.ECONNRESET), errors.Is(err, syscall.EPIPE):
		return "reset"
	case errors.As(err, &ne) && ne.Timeout():
		return "timeout"
	}
	return err.Error()
}

// script answers one request. The connection closes when it returns, unless it has set keep.
type script func(l *link, c *call)

type scripted struct {
	run      script
	skipBody func(*call) bool // whom to answer before the request body has been read
	calls    chan *call
}

type provider struct {
	addr string
	// behind answers `/api/…` when this is a console.
	behind string
	close  func() error
	cases  sync.Map
	serial atomic.Int64
	// open connections, and how many there have ever been.
	open, met atomic.Int64
}

func startProvider(addr string) (*provider, error) {
	ln, err := net.Listen("tcp4", addr)
	if err != nil {
		return nil, err
	}
	p := &provider{addr: addr, close: ln.Close}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			p.open.Add(1)
			go func() {
				defer p.open.Add(-1)
				defer c.Close()
				p.serve(&link{c: c.(*net.TCPConn), br: bufio.NewReaderSize(c, 64<<10), n: p.met.Add(1)})
			}()
		}
	}()
	return p, nil
}

// answer registers a script and returns the query that selects it. The gateway must pass a query on
// as it came, so nothing about the request itself has to be special.
func (p *provider) answer(run script) (string, *scripted) {
	id := fmt.Sprintf("k%d", p.serial.Add(1))
	s := &scripted{run: run, calls: make(chan *call, 4096)}
	p.cases.Store(id, s)
	return "case=" + id, s
}

func (s *scripted) next(t testing.TB) *call {
	t.Helper()
	select {
	case c := <-s.calls:
		return c
	case <-time.After(5 * time.Second):
		t.Fatal("the request never reached the provider")
		return nil
	}
}

// untouched fails if anything reached the provider.
func (s *scripted) untouched(t testing.TB) {
	t.Helper()
	select {
	case c := <-s.calls:
		t.Errorf("a refused request reached the provider: %s %s", c.method, c.target)
	case <-time.After(20 * time.Millisecond):
	}
}

func (p *provider) serve(l *link) {
	for p.one(l) && l.keep {
		l.keep = false
	}
	if l.gone != nil {
		l.gone <- time.Now()
	}
}

// one answers a request. False: none came.
func (p *provider) one(l *link) bool {
	raw, err := readHead(l.br)
	if err != nil {
		return false
	}
	line, fs := parseHead(raw)
	parts := strings.SplitN(line, " ", 3)
	if p.behind != "" && strings.HasPrefix(parts[1], "/api/") {
		p.relay(l, raw)
		return false
	}
	c := &call{method: parts[0], target: parts[1], fields: fs, framing: "none", at: time.Now(), link: l.n}
	_, query, _ := strings.Cut(c.target, "?")
	values, _ := url.ParseQuery(query)
	found, ok := p.cases.Load(values.Get("case"))
	if !ok {
		l.say("HTTP/1.1 404 Not Found\r\nContent-Length: 7\r\n\r\nno case")
		return false
	}
	s := found.(*scripted)
	if len(c.get("transfer-encoding")) > 0 {
		c.framing = "chunked"
	} else if n := c.get("content-length"); len(n) > 0 {
		c.framing = "length"
		c.size, _ = strconv.ParseInt(n[0], 10, 64)
	}
	if s.skipBody == nil || !s.skipBody(c) {
		h := sha256.New()
		if c.framing == "chunked" {
			c.size, _, _ = readChunks(l.br, h)
		} else {
			c.size, _ = io.CopyN(h, l.br, c.size)
		}
		c.sum = hex.EncodeToString(h.Sum(nil))
	}
	s.calls <- c
	s.run(l, c)
	return true
}

var keepAlive = regexp.MustCompile(`(?i)\r\nconnection:[^\r]*`)

// relay hands a request over to the management and its answer back. One for each connection, because the next
// one may be for somebody else.
func (p *provider) relay(l *link, head []byte) {
	c, err := net.Dial("tcp4", p.behind)
	if err != nil {
		return
	}
	defer c.Close()
	c.Write(bytes.Replace(keepAlive.ReplaceAll(head, nil), []byte("\r\n"), []byte("\r\nConnection: close\r\n"), 1))
	go func() { io.Copy(c, l.br); c.Close() }()
	io.Copy(l.c, c)
}

func readHead(br *bufio.Reader) ([]byte, error) {
	var raw []byte
	for {
		line, err := br.ReadSlice('\n')
		raw = append(raw, line...)
		if err != nil && err != bufio.ErrBufferFull {
			return raw, err
		}
		if len(line) == 2 && bytes.HasSuffix(raw, []byte("\r\n\r\n")) {
			return raw, nil
		}
	}
}

func parseHead(raw []byte) (string, fields) {
	lines := strings.Split(strings.TrimSuffix(string(raw), "\r\n\r\n"), "\r\n")
	var fs fields
	for _, l := range lines[1:] {
		name, value, _ := strings.Cut(l, ":")
		fs = append(fs, field{name, strings.Trim(value, " \t")})
	}
	return lines[0], fs
}

// readChunks copies a chunked body into w. whole is true only once the last chunk has arrived.
func readChunks(br *bufio.Reader, w io.Writer) (total int64, whole bool, err error) {
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			return total, false, err
		}
		size, _, _ := strings.Cut(strings.TrimRight(line, "\r\n"), ";")
		n, err := strconv.ParseInt(strings.TrimSpace(size), 16, 64)
		if err != nil {
			return total, false, fmt.Errorf("not a chunk size: %q", line)
		}
		m, err := io.CopyN(w, br, n)
		total += m
		if err != nil {
			return total, false, err
		}
		// After the last chunk there may be trailers before the blank line.
		for {
			end, err := br.ReadString('\n')
			if err != nil {
				return total, false, err
			}
			if end == "\r\n" {
				break
			}
			if n > 0 {
				return total, false, fmt.Errorf("a chunk ends with %q", end)
			}
		}
		if n == 0 {
			return total, true, nil
		}
	}
}

// Answers the scripts are made of.

const streamHead = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n"

func chunk(s string) string { return fmt.Sprintf("%x\r\n%s\r\n", len(s), s) }

func event(i int) string {
	return fmt.Sprintf("event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"%d\"}}\n\n", i)
}

const lastEvent = "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n"

// plain is a complete answer with a length. The status line is spelled out, extra are header lines.
func plain(status, body string, extra ...string) string {
	return fmt.Sprintf("HTTP/1.1 %s\r\nContent-Type: application/json\r\n%sContent-Length: %d\r\n\r\n%s", status, joined(extra), len(body), body)
}

func joined(lines []string) string {
	var b strings.Builder
	for _, l := range lines {
		b.WriteString(l + "\r\n")
	}
	return b.String()
}

func fine(l *link, _ *call) { l.say(plain("200 OK", `{"id":"msg_1","type":"message"}`)) }

// flowing sends an event every few milliseconds until the gateway hangs up.
func flowing(l *link, _ *call) {
	l.say(streamHead)
	for i := 0; l.say(chunk(event(i))) == nil; i++ {
		time.Sleep(5 * time.Millisecond)
	}
}
