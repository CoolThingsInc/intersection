package wire

import (
	"bufio"
	"bytes"
	"io"
	"math/rand"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// What takes minutes: `mise run wire -- -long`. All of it runs side by side, so the whole suite then
// takes as long as the longest silence, about 16 minutes.

func takesMinutes(t *testing.T) {
	if !*long {
		t.Skip("runs with -long")
	}
	t.Parallel()
}

func mb(n uint64) float64 { return float64(n) / (1 << 20) }

func TestSilenceSurvives(t *testing.T) {
	takesMinutes(t)
	k := gate.key(t, nil)
	for name, run := range map[string]script{
		"before the answer": func(l *link, _ *call) { time.Sleep(14 * time.Minute); l.say(streamHead + chunk(lastEvent) + chunk("")) },
		"inside the answer": func(l *link, _ *call) {
			l.say(streamHead + chunk(event(0)))
			time.Sleep(14*time.Minute + 50*time.Second)
			l.say(chunk(lastEvent) + chunk(""))
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r, _ := patient(t, k, run)
			if r.status != 200 || !r.whole || !strings.HasSuffix(string(r.body), lastEvent) {
				t.Errorf("%s %q", r, r.body)
			}
			gate.expect(t, r.one("x-ix-request-id"), "ok", "")
		})
	}
}

// patient asks with a client that waits longer than the gateway does, and tells how long it took.
func patient(t *testing.T, k key, run script) (*reply, time.Duration) {
	where, _ := up.answer(run)
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k)
	c := dial(t, gate.addr)
	c.SetDeadline(time.Now().Add(20 * time.Minute))
	began := time.Now()
	c.Write(append(a.head(), a.body...))
	return read(c, a), time.Since(began)
}

func TestSilenceEndsAfterFifteenMinutes(t *testing.T) {
	takesMinutes(t)
	k := gate.key(t, nil)
	forever := func(l *link, _ *call) { l.waitGone(20 * time.Minute) }
	t.Run("before the answer", func(t *testing.T) {
		t.Parallel()
		r, took := patient(t, k, forever)
		gate.refused(t, r, 504, "provider_timeout")
		if took < 15*time.Minute || took > 15*time.Minute+30*time.Second {
			t.Errorf("after %s", took)
		}
	})
	t.Run("inside the answer", func(t *testing.T) {
		t.Parallel()
		r, took := patient(t, k, func(l *link, c *call) { l.say(streamHead + chunk(event(0))); forever(l, c) })
		if r.whole || took < 15*time.Minute || took > 15*time.Minute+30*time.Second {
			t.Errorf("%s after %s", r, took)
		}
		gate.expect(t, r.one("x-ix-request-id"), "failed", "stream_broken")
	})
}

// A client that reads nothing slows the provider down instead of filling our memory, and is let go
// after two minutes.
func TestClientThatDoesNotRead(t *testing.T) {
	takesMinutes(t)
	g := own(t)
	before, _, _ := usageOf(g.cmd.Process.Pid)
	var sent atomic.Int64
	gone := make(chan time.Time, 1)
	where, s := up.answer(func(l *link, _ *call) {
		l.say("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 1073741824\r\n\r\n")
		for piece := strings.Repeat("x", 64<<10); l.say(piece) == nil; {
			sent.Add(64 << 10)
		}
		gone <- time.Now()
	})
	c := dial(t, g.addr)
	c.SetDeadline(time.Now().Add(5 * time.Minute))
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(g.key(t, nil))
	began := time.Now()
	c.Write(append(a.head(), a.body...))
	id := g.number(t, s.next(t))
	if took := (<-gone).Sub(began); took < 110*time.Second || took > 150*time.Second {
		t.Errorf("let go after %s", took)
	}
	_, peak, _ := usageOf(g.cmd.Process.Pid)
	if peak-before > 24<<20 {
		t.Errorf("the provider had sent %d MB and our memory grew by %.1f MB", sent.Load()>>20, mb(peak-before))
	}
	g.expect(t, id, "cancelled", "client_left")
}

func TestThousandAndTwentyFourRequests(t *testing.T) {
	takesMinutes(t)
	g := own(t, "nofile=4096")
	keys := []key{g.key(t, nil), g.key(t, nil), g.key(t, nil), g.key(t, nil), g.key(t, nil)}
	const most, each = 1024, 256
	before, _, _ := usageOf(g.cmd.Process.Pid)
	enough := make(chan struct{})
	where, s := up.answer(func(l *link, _ *call) {
		l.say(streamHead + chunk(event(0)))
		<-enough
		l.say(chunk(lastEvent) + chunk(""))
	})
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`)
	var wg sync.WaitGroup
	var good atomic.Int64
	for i := range most {
		if i == each { // as many as one key may have
			for range i {
				s.next(t)
			}
			r := g.send(t, a.as(keys[0]))
			if g.refused(t, r, 503, "busy"); !strings.Contains(string(r.body), "a quarter of the gateway") {
				t.Errorf("one too many of a key: %s", r.body)
			}
		}
		wg.Go(func() {
			a := a.as(keys[i/each])
			c := dial(t, g.addr)
			c.SetDeadline(time.Now().Add(3 * time.Minute))
			c.Write(append(a.head(), a.body...))
			if r := read(c, a); r.whole && string(r.body) == event(0)+lastEvent {
				good.Add(1)
			}
		})
		if i%10 == 9 { // macOS queues only 128 connections that nobody has accepted yet
			time.Sleep(20 * time.Millisecond)
		}
	}
	for range most - each {
		s.next(t)
	}
	g.refused(t, g.send(t, a.as(keys[4])), 503, "busy")
	now, _, _ := usageOf(g.cmd.Process.Pid)
	t.Logf("%d open streams: %.1f MB, %.1f KB each", most, mb(now), float64(now-before)/1024/most)
	// There is a place for every 128 KB of memory, so each may use only a part of that.
	if now-before > most*32<<10 {
		t.Error("they cost too much")
	}
	close(enough)
	wg.Wait()
	if good.Load() != most {
		t.Errorf("%d of %d streams ended well", good.Load(), most)
	}
	if r := g.send(t, a.as(keys[0])); r.status != 200 {
		t.Errorf("after them: %s", r)
	}
}

// Everything at once for three minutes: good answers, broken ones, clients that leave.
func TestSoak(t *testing.T) {
	takesMinutes(t)
	g := own(t)
	k := g.key(t, nil)
	end := time.Now().Add(3 * time.Minute)
	var good, broken, left atomic.Int64
	var wg sync.WaitGroup
	for w := range 40 {
		wg.Go(func() {
			rng := rand.New(rand.NewSource(int64(w)))
			for time.Now().Before(end) && !t.Failed() {
				// macOS keeps a closed connection's port for 30 s and has 16,000 of them.
				time.Sleep(time.Duration(200+rng.Intn(400)) * time.Millisecond)
				kind := []string{"stream", "json", "binary"}[rng.Intn(3)]
				framing := []string{"chunked", "length", "close"}[rng.Intn(3)]
				if kind == "binary" && framing == "close" {
					continue // nothing could tell whether such an answer is whole
				}
				body := payload(rng, kind, 200+rng.Intn(60_000))
				raw := framed(rng, kind, framing, body, 1+rng.Intn(3000))
				fate := rng.Intn(10)
				where, s := up.answer(func(l *link, c *call) {
					switch fate {
					case 0:
						l.say(string(raw[:len(raw)/2]))
						time.Sleep(5 * time.Millisecond)
						l.reset()
					case 1:
						flowing(l, c)
					default:
						torn(raw, []int{rng.Intn(len(raw))})(l, c)
					}
				})
				input := `{"model":"m","input":"` + strings.Repeat("y", rng.Intn(200_000)) + `"}`
				a := post("/cliproxy/v1/messages?"+where, input).as(k)
				if fate == 1 {
					c := dial(t, g.addr)
					c.Write(append(a.head(), a.body...))
					br := bufio.NewReader(c)
					readHead(br)
					br.ReadString('}')
					c.Close()
					left.Add(1)
					continue
				}
				r := g.send(t, a)
				if got := s.next(t); got.sum != sum([]byte(input)) {
					t.Errorf("a request changed on its way: %d bytes of %d", got.size, len(input))
				}
				switch {
				case fate == 0 && r.whole:
					t.Errorf("a broken answer looks whole: %s", r)
				case fate == 0:
					broken.Add(1)
				case !r.whole || !bytes.Equal(r.body, body):
					t.Errorf("%s/%s: %s, %d bytes sent", kind, framing, r, len(body))
				default:
					good.Add(1)
				}
			}
		})
	}
	wg.Wait()
	time.Sleep(time.Second)
	now, peak, _ := usageOf(g.cmd.Process.Pid)
	t.Logf("%d good, %d broken, %d left early; memory %.1f MB, peak %.1f MB", good.Load(), broken.Load(), left.Load(), mb(now), mb(peak))
	if code, lines := g.stop(); code != 0 || len(lines) > 0 {
		t.Errorf("status %d, it said %q", code, lines)
	}
}

// Damaged requests and damaged answers. One trap would end the process and every stream in it.
func TestDamage(t *testing.T) {
	t.Parallel()
	seconds, workers := 3*time.Second, 8
	if *long {
		seconds, workers = 2*time.Minute, 24
	}
	g := own(t)
	k := g.key(t, nil)
	seed := time.Now().UnixNano()
	t.Logf("seed %d", seed)
	where, _ := up.answer(fine)
	target := "/cliproxy/v1/messages?" + where
	secret := " HTTP/1.1\r\nHost: x\r\nx-api-key: " + k.secret + "\r\n"
	requests := []string{
		"POST " + target + secret + "Content-Length: 23\r\nContent-Type: application/json\r\n\r\n{\"model\":\"m\",\"x\":[1,2]}",
		"POST " + target + secret + "Transfer-Encoding: chunked\r\n\r\n5\r\n{\"mod\r\nb;a=b\r\nel\":\"m\"}   \r\n0\r\nT: v\r\n\r\n",
		"POST " + target + secret + "Expect: 100-continue\r\nContent-Length: 13\r\n\r\n{\"model\":\"m\"}",
		"POST /openai/v1/images/edits?" + where + secret + "Content-Type: multipart/form-data; boundary=X\r\nContent-Length: 73\r\n\r\n--X\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\ngpt-image-2\r\n--X--\r\n",
		"GET /openai/v1/models?" + where + secret + "Connection: close, X-A\r\nX-A: 1\r\n\r\n",
		"GET /openai/v1/responses" + secret + "Connection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
		"GET /healthz HTTP/1.1\r\nHost: x\r\n\r\nGET /openai/v1/models/gpt%2F5?" + where + secret + "Authorization: Bearer x\r\nCookie: a=1\r\n\r\n",
	}
	answers := []string{
		streamHead + chunk(event(1)) + chunk(lastEvent) + chunk(""),
		plain("200 OK", `{"id":"m","usage":{"input_tokens":12,"output_tokens":7}}`, "Date: x", "request-id: a"),
		"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\n\r\ndata: {\"message\":{\"usage\":{\"output_tokens\":5}}}\n\n",
		"HTTP/1.1 103 Early Hints\r\nLink: <a>\r\n\r\n" + plain("429 Too Many", "{}", "Retry-After: 1"),
		"HTTP/1.1 503 No\r\nContent-Length: 2\r\n\r\nno",
		"HTTP/1.1 204 No Content\r\n\r\n",
	}
	end := time.Now().Add(seconds)
	var tried atomic.Int64
	var wg sync.WaitGroup
	for w := range workers {
		wg.Go(func() {
			rng := rand.New(rand.NewSource(seed + int64(w)))
			for i := 1; time.Now().Before(end) && !t.Failed(); i++ {
				time.Sleep(time.Duration(10+rng.Intn(30)) * time.Millisecond)
				raw := requests[rng.Intn(len(requests))]
				if rng.Intn(2) == 0 {
					raw = damage(rng, raw)
				} else {
					answer := damage(rng, answers[rng.Intn(len(answers))])
					broken, _ := up.answer(torn([]byte(answer), []int{rng.Intn(len(answer) + 1)}))
					raw = strings.ReplaceAll(requests[0], where, broken)
				}
				c := dial(t, g.addr)
				c.SetDeadline(time.Now().Add(2 * time.Second))
				io.WriteString(c, raw)
				if rng.Intn(4) > 0 {
					c.CloseWrite() // an unfinished request would otherwise wait for its rest
				}
				io.Copy(io.Discard, c)
				c.SetLinger(0)
				c.Close()
				tried.Add(1)
				if i%30 == 0 {
					if r := g.send(t, post(target, `{"model":"m"}`).as(k)); r.status != 200 || !r.whole {
						t.Errorf("a healthy request in between: %s %s", r, r.body)
					}
				}
			}
		})
	}
	wg.Wait()
	t.Logf("%d damaged exchanges", tried.Load())
	if code, lines := g.stop(); code != 0 || len(lines) > 0 {
		t.Errorf("status %d, it said:\n%s", code, strings.Join(lines, "\n"))
	}
}

var debris = []string{"\r\n", "\n", "\r", "\r\n\r\n", ":", " ", "\t", "\x00", "\xff", "0", "ffffffffffffffff", "18446744073709551616", "-1", "+5", "0x10",
	"Transfer-Encoding: chunked\r\n", "Content-Length: 5\r\n", "Content-Length: 0\r\n", "Connection: close, ,upgrade\r\n", "Upgrade: websocket\r\n",
	"HTTP/1.0", "Host: x\r\n", ";ext=\"a\\\"b\"", "x: y\r\n", ",", "%", "%00", "?", "&", "\"", "\\", "\\ud800", "{", "[", "x-api-key: \r\n", "x-ix-project: \xd0\r\n",
	"x-account: \r\n", "content-encoding: gzip\r\n", "/../", "x-real-ip: ,,,\r\n", "x-codex-turn-metadata: {\"a\":\r\n"}

// damage changes a few places the way networks, bugs and attackers do.
func damage(rng *rand.Rand, text string) string {
	b := []byte(text)
	for range 1 + rng.Intn(4) {
		if len(b) == 0 {
			break
		}
		at := rng.Intn(len(b))
		to := min(len(b), at+1+rng.Intn(40))
		switch rng.Intn(6) {
		case 0:
			b[at] = byte(rng.Intn(256))
		case 1:
			b = append(b[:at:at], b[to:]...)
		case 2:
			b = append(b[:at:at], append([]byte(debris[rng.Intn(len(debris))]), b[at:]...)...)
		case 3:
			b = append(b[:to:to], b[at:]...)
		case 4:
			b = b[:at]
		case 5:
			b = append(b[:at:at], append(bytes.Repeat(b[at:at+1], rng.Intn(9000)), b[at:]...)...)
		}
	}
	return string(b)
}
