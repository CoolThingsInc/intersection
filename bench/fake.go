package main

import (
	"bytes"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

var clockBase = time.Now()

func now() int64 { return int64(time.Since(clockBase)) }

// fake is the provider: raw HTTP/1.1 on one goroutine per connection.
type fake struct {
	dir     string // datasheets served under /datasheet/
	canned  bool   // answer prompts without a job, for trying a gateway by hand
	open    atomic.Int64
	peak    atomic.Int64
	conns   atomic.Int64
	mu      sync.Mutex
	sent    bill // everything answered since the target's cold start
	unknown atomic.Int64
	lastBad atomic.Pointer[string]
}

func (f *fake) listen(addr string) error {
	l, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			f.conns.Add(1)
			go f.serve(c)
		}
	}()
	return nil
}

type reader struct {
	c     net.Conn
	buf   []byte
	start int
	end   int
	at    int64 // clock of the latest read
}

func (r *reader) data() []byte { return r.buf[r.start:r.end] }

func (r *reader) fill() error {
	if r.start == r.end {
		r.start, r.end = 0, 0
	}
	if r.end == len(r.buf) {
		if r.start > 0 {
			copy(r.buf, r.buf[r.start:r.end])
			r.end -= r.start
			r.start = 0
		} else {
			grown := make([]byte, len(r.buf)*2)
			copy(grown, r.buf[:r.end])
			r.buf = grown
		}
	}
	n, err := r.c.Read(r.buf[r.end:])
	r.at = now()
	r.end += n
	if n > 0 {
		return nil
	}
	return err
}

var crlf2 = []byte("\r\n\r\n")

// head returns the next message head without its blank line.
func (r *reader) head() ([]byte, error) {
	for {
		if i := bytes.Index(r.data(), crlf2); i >= 0 {
			h := r.buf[r.start : r.start+i]
			r.start += i + 4
			return h, nil
		}
		if err := r.fill(); err != nil {
			return nil, err
		}
	}
}

func headerValue(head []byte, name string) []byte {
	for {
		i := bytes.IndexByte(head, '\n')
		if i < 0 {
			return nil
		}
		head = head[i+1:]
		if len(head) > len(name) && head[len(name)] == ':' && bytes.EqualFold(head[:len(name)], []byte(name)) {
			v := head[len(name)+1:]
			if e := bytes.IndexByte(v, '\r'); e >= 0 {
				v = v[:e]
			}
			return bytes.TrimSpace(v)
		}
	}
}

// body calls sink with every decoded piece of the body that follows head, as it arrives.
func (r *reader) body(length int, chunked bool, sink func([]byte)) error {
	if !chunked {
		for length > 0 {
			if r.start == r.end {
				if err := r.fill(); err != nil {
					return err
				}
			}
			d := r.data()
			if len(d) > length {
				d = d[:length]
			}
			sink(d)
			r.start += len(d)
			length -= len(d)
		}
		return nil
	}
	for {
		var line []byte
		for {
			if i := bytes.IndexByte(r.data(), '\n'); i >= 0 {
				line = bytes.TrimSpace(r.buf[r.start : r.start+i])
				r.start += i + 1
				break
			}
			if err := r.fill(); err != nil {
				return err
			}
		}
		if i := bytes.IndexByte(line, ';'); i >= 0 {
			line = line[:i]
		}
		size, err := strconv.ParseUint(string(line), 16, 40)
		if err != nil {
			return fmt.Errorf("bad chunk size %q", line)
		}
		if err := r.body(int(size), false, sink); err != nil {
			return err
		}
		for r.end-r.start < 2 {
			if err := r.fill(); err != nil {
				return err
			}
		}
		r.start += 2
		if size == 0 {
			return nil
		}
	}
}

var jobMark = []byte("[[job:")

func findJob(body []byte) *job {
	i := bytes.Index(body, jobMark)
	if i < 0 || len(body) < i+16 {
		return nil
	}
	id, err := strconv.ParseUint(string(body[i+6:i+16]), 10, 64)
	if err != nil {
		return nil
	}
	j := ring[id&(1<<ringBits-1)].Load()
	if j == nil || j.id != id {
		return nil
	}
	return j
}

// billed returns the account so far.
func (f *fake) billed() bill {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.sent
}

func cannedJob(path string, body []byte) *job {
	for api, end := range []string{"/chat/completions", "/messages", "/responses", "/embeddings"} {
		if strings.HasSuffix(strings.SplitN(path, "?", 2)[0], end) {
			sh := getShape(api, bytes.Contains(body, []byte(`"stream":true`)), smallTokens)
			j := &job{sh: sh, gap: 100 * time.Millisecond, want: bytes.Clone(sh.tmpl), sent: make([]atomic.Int64, sh.n)}
			patch(j.want, sh.holes, 0)
			return j
		}
	}
	return nil
}

const respCommon = "HTTP/1.1 200 OK\r\nDate: Thu, 24 Dec 2026 00:00:00 GMT\r\nServer: bench\r\nx-request-id: req_bench0123456789\r\nopenai-processing-ms: 12\r\n"

func (f *fake) serve(c net.Conn) {
	defer c.Close()
	r := &reader{c: c, buf: make([]byte, 16<<10)}
	var body, out []byte
	for {
		h, err := r.head()
		if err != nil {
			return
		}
		line := h
		if before, _, ok := bytes.Cut(h, []byte{'\r'}); ok {
			line = before
		}
		parts := bytes.Split(line, []byte(" "))
		if len(parts) < 3 {
			return
		}
		method, path := string(parts[0]), string(parts[1])
		anthropic := headerValue(h, "anthropic-version") != nil
		length, _ := strconv.Atoi(string(headerValue(h, "content-length")))
		chunked := bytes.EqualFold(headerValue(h, "transfer-encoding"), []byte("chunked"))
		if bytes.EqualFold(headerValue(h, "expect"), []byte("100-continue")) {
			c.Write([]byte("HTTP/1.1 100 Continue\r\n\r\n"))
		}
		body = body[:0]
		if err := r.body(length, chunked, func(p []byte) { body = append(body, p...) }); err != nil {
			return
		}
		got := now()
		if method == "GET" {
			if !f.get(c, path, anthropic) {
				return
			}
			continue
		}
		j := findJob(body)
		if j == nil && f.canned {
			j = cannedJob(path, body)
		}
		if j == nil {
			f.unknown.Add(1)
			s := method + " " + path + " " + string(body[:min(len(body), 200)])
			f.lastBad.Store(&s)
			msg := `{"error":{"message":"no job in the prompt","type":"not_found_error"}}`
			fmt.Fprintf(c, "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", len(msg), msg)
			return
		}
		f.mu.Lock()
		f.sent.add(j.sh)
		f.mu.Unlock()
		j.recvd.Store(got)
		j.reqExact.Store(bytes.Equal(body, j.body))
		if !j.sh.stream {
			out = append(out[:0], respCommon...)
			out = append(out, "Content-Type: application/json\r\nContent-Length: "...)
			out = strconv.AppendInt(out, int64(len(j.want)), 10)
			out = append(out, "\r\n\r\n"...)
			out = append(out, j.want...)
			j.first.Store(now())
			if _, err := c.Write(out); err != nil {
				return
			}
			continue
		}
		if !f.stream(c, j, &out) {
			return
		}
	}
}

func appendChunk(out, p []byte) []byte {
	out = strconv.AppendInt(out, int64(len(p)), 16)
	out = append(out, "\r\n"...)
	out = append(out, p...)
	return append(out, "\r\n"...)
}

// stream writes the prologue at once, one token event per write and per HTTP chunk at the job's
// pace, then the epilogue with the last-chunk marker.
func (f *fake) stream(c net.Conn, j *job, buf *[]byte) bool {
	n := f.open.Add(1)
	defer f.open.Add(-1)
	for {
		p := f.peak.Load()
		if n <= p || f.peak.CompareAndSwap(p, n) {
			break
		}
	}
	out := append((*buf)[:0], respCommon...)
	out = append(out, "Content-Type: text/event-stream; charset=utf-8\r\nCache-Control: no-cache\r\nTransfer-Encoding: chunked\r\n\r\n"...)
	out = appendChunk(out, j.want[:j.sh.pro])
	begin := time.Now()
	j.first.Store(now())
	if _, err := c.Write(out); err != nil {
		return false
	}
	at := j.sh.pro
	for i, end := range j.sh.ends {
		if j.gap > 0 {
			time.Sleep(time.Until(begin.Add(time.Duration(i+1) * j.gap)))
		}
		out = appendChunk(out[:0], j.want[at:end])
		at = end
		j.sent[i].Store(now())
		if _, err := c.Write(out); err != nil {
			return false
		}
	}
	out = appendChunk(out[:0], j.want[at:])
	out = append(out, "0\r\n\r\n"...)
	*buf = out
	_, err := c.Write(out)
	return err == nil
}

// get serves the model list and the local copies of Bifrost's datasheets.
func (f *fake) get(c net.Conn, path string, anthropic bool) bool {
	body := []byte(`{"object":"list","data":[{"id":"gpt-4.1","object":"model","created":1798000000,"owned_by":"openai"},{"id":"gpt-5.5","object":"model","created":1798000000,"owned_by":"openai"},{"id":"text-embedding-3-small","object":"model","created":1798000000,"owned_by":"openai"}]}`)
	if anthropic {
		body = []byte(`{"data":[{"type":"model","id":"claude-opus-5-6","display_name":"Claude Opus 5.6","created_at":"2026-10-01T00:00:00Z"}],"has_more":false,"first_id":"claude-opus-5-6","last_id":"claude-opus-5-6"}`)
	}
	status := "200 OK"
	if len(path) > 11 && path[:11] == "/datasheet/" {
		var err error
		if body, err = os.ReadFile(filepath.Join(f.dir, filepath.Base(path))); err != nil {
			body, status = []byte("{}"), "404 Not Found"
		}
	}
	_, err := fmt.Fprintf(c, "HTTP/1.1 %s\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", status, len(body), body)
	return err == nil
}
