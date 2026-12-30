package main

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// endpoint is a gateway, or the fake itself for the direct path.
type endpoint struct {
	addr   string
	heads  [][4]string // per key, then per api: request head up to "Content-Length: "; empty = not supported
	models [4]string
}

// newEndpoint prepares one head per key. "{key}" in a header value is where the key goes.
func newEndpoint(base string, headers, paths, models map[string]string, keys []string) (*endpoint, error) {
	u, err := url.Parse(base)
	if err != nil {
		return nil, err
	}
	if u.Scheme != "http" {
		return nil, errors.New("only http:// targets")
	}
	e := &endpoint{addr: u.Host}
	defPaths := []string{"/v1/chat/completions", "/v1/messages", "/v1/responses", "/v1/embeddings"}
	defModels := []string{"gpt-4.1", "claude-opus-5-6", "gpt-5.5", "text-embedding-3-small"}
	e.heads = make([][4]string, len(keys))
	for i, name := range apiNames {
		p := defPaths[i]
		if paths != nil {
			p = paths[name]
		}
		e.models[i] = defModels[i]
		if m := models[name]; m != "" {
			e.models[i] = m
		}
		if p == "" {
			continue
		}
		for n, key := range keys {
			var b strings.Builder
			b.WriteString("POST " + strings.TrimSuffix(u.Path, "/") + p + " HTTP/1.1\r\nHost: " + u.Host + "\r\nUser-Agent: gwbench/1\r\nAccept: */*\r\nContent-Type: application/json\r\n")
			if i == apiMessages {
				b.WriteString("anthropic-version: 2023-06-01\r\n")
			}
			for k, v := range headers {
				b.WriteString(k + ": " + strings.ReplaceAll(v, "{key}", key) + "\r\n")
			}
			b.WriteString("Content-Length: ")
			e.heads[n][i] = b.String()
		}
	}
	return e, nil
}

// dialSlots keeps simultaneous connects below the listen backlog (128 on macOS).
var dialSlots = make(chan struct{}, 48)

func dial(addr string) (net.Conn, error) {
	dialSlots <- struct{}{}
	defer func() { <-dialSlots }()
	return net.DialTimeout("tcp", addr, 10*time.Second)
}

type tally struct {
	Exact    int64  `json:"exact"`
	Content  int64  `json:"content_only"`
	Broken   int64  `json:"broken"`
	Refused  int64  `json:"refused"` // answered with another status than 200
	Errors   int64  `json:"errors"`
	ReqExact int64  `json:"request_exact"`
	ReqDiff  int64  `json:"request_changed"`
	Closed   int64  `json:"connection_closed"` // answers after which the gateway closed the connection
	Note     string `json:"note,omitempty"`
}

func (t *tally) add(o tally) {
	t.Exact += o.Exact
	t.Content += o.Content
	t.Broken += o.Broken
	t.Refused += o.Refused
	t.Errors += o.Errors
	t.ReqExact += o.ReqExact
	t.ReqDiff += o.ReqDiff
	t.Closed += o.Closed
	if t.Note == "" {
		t.Note = o.Note
	}
}

func (t tally) ok() int64 { return t.Exact + t.Content }

// caller owns one keep-alive connection and the buffers of one exchange at a time.
type caller struct {
	e      *endpoint
	c      net.Conn
	r      reader
	j      *job
	req    reqTemplate
	out    []byte
	body   int
	got    []byte
	needle []byte

	firstAt int64
	doneAt  int64
	startAt int64
	arrive  []int64 // per token: clock of the read that completed it
	found   int
	tally   tally
	timeout time.Duration
}

// newCaller is the w-th of its group; keys are dealt out in turn.
func newCaller(e *endpoint, w int, sh *shape, req reqTemplate, gap time.Duration) *caller {
	j := &job{sh: sh, gap: gap, want: append([]byte(nil), sh.tmpl...), sent: make([]atomic.Int64, sh.n)}
	k := &caller{e: e, j: j, req: req, arrive: make([]int64, sh.n), timeout: 60 * time.Second}
	head := e.heads[w%len(e.heads)][sh.api] + strconv.Itoa(len(req.body)) + "\r\n\r\n"
	k.out = append([]byte(head), req.body...)
	k.body = len(head)
	j.body = k.out[k.body:]
	k.r.buf = make([]byte, 16<<10)
	return k
}

func (k *caller) close() {
	if k.c != nil {
		k.c.Close()
		k.c = nil
	}
}

func (k *caller) fail(err error) error {
	k.close()
	k.tally.Errors++
	if k.tally.Note == "" {
		k.tally.Note = err.Error()
	}
	return err
}

// note keeps the first problem of this caller.
func (k *caller) note(f string, a ...any) error {
	err := fmt.Errorf(f, a...)
	if k.tally.Note == "" {
		k.tally.Note = err.Error()
	}
	return err
}

// call performs one exchange and leaves its clocks in k. Only a whole answer is not an error.
func (k *caller) call() error {
	if k.c == nil {
		c, err := dial(k.e.addr)
		if err != nil {
			return k.fail(err)
		}
		k.c = c
		k.r.c, k.r.start, k.r.end = c, 0, 0
	}
	j := k.j
	j.id = nextID.Add(1)
	patch(j.want, j.sh.holes, j.id)
	for _, h := range k.req.holes {
		patch(k.out[k.body:], []int{h}, j.id)
	}
	slot := &ring[j.id&(1<<ringBits-1)]
	slot.Store(j)
	defer slot.Store(nil)
	k.got, k.found, k.firstAt = k.got[:0], 0, 0
	life := k.timeout + time.Duration(j.sh.n)*j.gap
	k.c.SetDeadline(time.Now().Add(life))
	k.startAt = now()
	if _, err := k.c.Write(k.out); err != nil {
		return k.fail(err)
	}
	h, err := k.r.head()
	if err != nil {
		return k.fail(fmt.Errorf("reading the head: %w", err))
	}
	status := 0
	if len(h) > 12 {
		status, _ = strconv.Atoi(string(h[9:12]))
	}
	length, _ := strconv.Atoi(string(headerValue(h, "content-length")))
	chunked := bytes.EqualFold(headerValue(h, "transfer-encoding"), []byte("chunked"))
	closing := bytes.EqualFold(headerValue(h, "connection"), []byte("close")) // h dies with the next read
	scan := 0
	k.needle = append(k.needle[:0], tokenText(0)...)
	patch(k.needle, []int{len(k.needle) - 10}, j.id)
	err = k.r.body(length, chunked, func(p []byte) {
		if k.firstAt == 0 {
			k.firstAt = k.r.at
		}
		k.got = append(k.got, p...)
		if !j.sh.stream {
			return
		}
		for k.found < j.sh.n {
			i := bytes.Index(k.got[scan:], k.needle)
			if i < 0 {
				if s := len(k.got) - len(k.needle); s > scan {
					scan = s
				}
				return
			}
			scan += i + len(k.needle)
			k.arrive[k.found] = k.r.at
			k.found++
			putSeq(k.needle, k.found)
		}
	})
	if err != nil {
		return k.fail(fmt.Errorf("reading the body after %d bytes: %w", len(k.got), err))
	}
	k.doneAt = k.r.at
	if closing {
		k.tally.Closed++
		defer k.close()
	}
	if status != 200 {
		k.tally.Refused++
		return k.note("status %d: %.300s", status, k.got)
	}
	if !j.sh.stream && j.sh.api != apiEmbeddings {
		for k.found < j.sh.n {
			i := bytes.Index(k.got[scan:], k.needle)
			if i < 0 {
				break
			}
			scan += i + len(k.needle)
			k.found++
			putSeq(k.needle, k.found)
		}
	}
	switch check(j, k.got, k.found) {
	case vExact:
		k.tally.Exact++
	case vContent:
		k.tally.Content++
	default:
		k.tally.Broken++
		return k.note("broken answer, %d of %d tokens: %.300s", k.found, j.sh.n, k.got)
	}
	if j.reqExact.Load() {
		k.tally.ReqExact++
	} else {
		k.tally.ReqDiff++
	}
	return nil
}

// putSeq rewrites the token number inside " tNNNN.<id>".
func putSeq(needle []byte, i int) {
	for p := 5; p >= 2; p-- {
		needle[p] = byte('0' + i%10)
		i /= 10
	}
}

// overhead is the client's time to the first body byte minus the time the fake itself held the call.
func (k *caller) overhead() int64 {
	return (k.firstAt - k.startAt) - (k.j.first.Load() - k.j.recvd.Load())
}

type closedResult struct {
	RPS     float64
	Latency []int64 // overhead per request
	Total   int64   // every request, warm-up included
	Tally   tally
}

// again is how long a caller waits after a refusal or a failure before it tries once more.
const again = 100 * time.Millisecond

// deliver sends requests until n of them were answered whole, or the time is over.
func deliver(e *endpoint, sh *shape, req reqTemplate, conns int, n int64, most time.Duration) closedResult {
	var res closedResult
	var mu sync.Mutex
	var wg sync.WaitGroup
	var left atomic.Int64
	left.Store(n)
	begin := time.Now()
	for w := range conns {
		wg.Go(func() {
			k := newCaller(e, w, sh, req, 0)
			defer k.close()
			for left.Add(-1) >= 0 && time.Since(begin) < most {
				for k.call() != nil && time.Since(begin) < most {
					time.Sleep(again)
				}
			}
			mu.Lock()
			res.Tally.add(k.tally)
			mu.Unlock()
		})
	}
	wg.Wait()
	res.Total = res.Tally.ok()
	res.RPS = float64(res.Total) / time.Since(begin).Seconds()
	return res
}

// drive keeps conns connections busy: warm-up first, then the measured window. With rate > 0 calls
// start on a fixed schedule instead, and a call that starts late carries its delay as latency.
func drive(e *endpoint, sh *shape, req reqTemplate, conns, rate int, warm, window time.Duration) closedResult {
	var res closedResult
	var mu sync.Mutex
	var wg sync.WaitGroup
	origin := now()
	begin := origin + int64(warm)
	var ticket atomic.Int64
	stop := begin + int64(window)
	var counted int64
	for w := range conns {
		wg.Go(func() {
			k := newCaller(e, w, sh, req, 0)
			defer k.close()
			var lat []int64
			var n, all int64
			for now() < stop {
				var due int64
				if rate > 0 {
					due = origin + (ticket.Add(1)-1)*int64(time.Second)/int64(rate)
					if due >= stop {
						break
					}
					time.Sleep(time.Duration(due - now()))
				}
				if k.call() != nil {
					time.Sleep(again)
					continue
				}
				all++
				if k.startAt >= begin && k.doneAt <= stop {
					n++
					l := k.overhead()
					if rate > 0 {
						l += k.startAt - due
					}
					lat = append(lat, l)
				}
			}
			mu.Lock()
			counted += n
			res.Total += all
			res.Latency = append(res.Latency, lat...)
			res.Tally.add(k.tally)
			mu.Unlock()
		})
	}
	wg.Wait()
	res.RPS = float64(counted) / window.Seconds()
	return res
}

type streamResult struct {
	First []int64 // overhead to the first body byte
	Chunk []int64 // per token event: client read minus fake write
	Burst int64   // token events that arrived in the same read as an earlier one
	Tally tally
}

// streams opens n streams spread over ramp and reads each to its end, times rounds.
func streams(e *endpoint, sh *shape, req reqTemplate, n int, gap, ramp time.Duration, rounds int) streamResult {
	var res streamResult
	var mu sync.Mutex
	var wg sync.WaitGroup
	for w := range n {
		wg.Go(func() {
			time.Sleep(ramp * time.Duration(w) / time.Duration(n))
			k := newCaller(e, w, sh, req, gap)
			defer k.close()
			var first, chunk []int64
			var burst int64
			for range rounds {
				if k.call() != nil {
					continue
				}
				first = append(first, k.overhead())
				for i := 0; i < k.found; i++ {
					chunk = append(chunk, k.arrive[i]-k.j.sent[i].Load())
					if i > 0 && k.arrive[i] == k.arrive[i-1] {
						burst++
					}
				}
			}
			mu.Lock()
			res.First = append(res.First, first...)
			res.Chunk = append(res.Chunk, chunk...)
			res.Burst += burst
			res.Tally.add(k.tally)
			mu.Unlock()
		})
	}
	wg.Wait()
	return res
}
