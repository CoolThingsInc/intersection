package wire

import (
	"bufio"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"
)

// Connections to providers are used again.

// counted is a gateway in front of a provider that nobody else uses, so its connections can be counted.
type counted struct {
	*gateway
	p *provider
	// One key may not have as many at once as the larger waves need.
	k, second key
}

func startCounted(t *testing.T, port int) counted {
	t.Helper()
	p, err := startProvider(fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { p.close() })
	g := ownWith(t, p, "nofile=4096") // it keeps 256 connections to providers then
	return counted{g, p, g.key(t, nil), g.key(t, nil)}
}

// ask sends one request and returns the answer and what the provider saw of it.
func (g counted) ask(t *testing.T, run script) (*reply, *call) { return g.askAs(t, g.k, run) }

func (g counted) askAs(t *testing.T, k key, run script) (*reply, *call) {
	t.Helper()
	where, s := g.p.answer(run)
	r := g.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k))
	if len(s.calls) == 0 {
		t.Fatalf("the request never reached the provider: %s %s", r, r.body)
	}
	return r, s.next(t)
}

// wave has n requests at the provider at the same moment. They come in groups, because macOS resets clients
// when more than some hundred of them wait to be accepted.
func (g counted) wave(t *testing.T, n int) {
	t.Helper()
	var here, over sync.WaitGroup
	here.Add(n)
	for i := range n {
		come := make(chan bool)
		over.Go(func() {
			r, _ := g.askAs(t, []key{g.k, g.second}[i%2], kept(func(l *link, c *call) { close(come); here.Done(); here.Wait(); fine(l, c) }))
			if r.status != 200 || !r.whole {
				t.Error(r)
			}
		})
		if i%50 == 49 {
			<-come
		}
	}
	over.Wait()
}

func (g counted) opens(t *testing.T, want int64, within time.Duration) {
	t.Helper()
	for began := time.Now(); g.p.open.Load() != want; time.Sleep(5 * time.Millisecond) {
		if time.Since(began) > within {
			t.Fatalf("%d connections are open and not %d", g.p.open.Load(), want)
		}
	}
}

func TestConnectionsAreUsedAgain(t *testing.T) {
	t.Parallel()
	g := startCounted(t, keptPort)
	t.Run("one after another", func(t *testing.T) {
		for range 200 {
			if r, c := g.ask(t, kept(fine)); r.status != 200 || c.link != 1 {
				t.Fatalf("%s over connection %d", r, c.link)
			}
		}
	})
	t.Run("a hundred at once, twice", func(t *testing.T) {
		g.wave(t, 100)
		if n := g.p.met.Load(); n != 100 {
			t.Errorf("%d connections for a hundred requests", n)
		}
		g.wave(t, 100)
		if n := g.p.met.Load(); n != 100 {
			t.Errorf("%d connections after the second hundred", n)
		}
	})
	t.Run("no more than 256 wait", func(t *testing.T) {
		g.wave(t, 300)
		g.opens(t, 256, time.Second)
	})
	// A provider may close whenever it likes. The gateway hears of it and lets go, so that no request goes there.
	const toldOff = "HTTP/1.1 408 Request Timeout\r\nContent-Length: 0\r\n\r\n"
	for name, end := range map[string]struct {
		act  func(*link)
		stay bool
	}{
		"closed":               {act: func(l *link) { l.c.Close() }},
		"reset":                {act: func(l *link) { l.reset() }},
		"half closed":          {func(l *link) { l.c.CloseWrite() }, true},
		"told off and kept":    {func(l *link) { l.say(toldOff) }, true},
		"more than its length": {func(l *link) { l.say("x") }, true},
		"another whole answer": {func(l *link) { fine(l, nil) }, true},
	} {
		t.Run(name, func(t *testing.T) {
			for i := range 20 {
				over := make(chan bool)
				r, _ := g.ask(t, func(l *link, c *call) {
					l.keep = true
					holds := theirEnd(g.cmd.Process.Pid, l.c)
					if !holds() {
						t.Error("nobody has the other end of a living connection")
					}
					fine(l, c)
					// At once in the same packet, and a moment later.
					time.Sleep(time.Duration(i%4) * 300 * time.Microsecond)
					end.act(l)
					// On a busy computer the news of it takes up to a tenth of a second.
					if end.stay {
						over <- !l.waitGone(5 * time.Second).IsZero()
					} else {
						l.c.Close()
						began := time.Now()
						for holds() && time.Since(began) < 5*time.Second {
							time.Sleep(time.Millisecond)
						}
						over <- !holds()
					}
					l.keep = false
				})
				if r.status != 200 {
					t.Fatal(r)
				}
				if !<-over {
					t.Fatal("the gateway keeps its end of a dead connection")
				}
				if r, _ := g.ask(t, kept(fine)); r.status != 200 || string(r.body) != `{"id":"msg_1","type":"message"}` {
					t.Fatalf("the next request got %s %s", r, r.body)
				}
			}
		})
	}
	t.Run("not after an answer that nobody read to its end", func(t *testing.T) {
		for range 20 {
			gone := make(chan time.Time, 1)
			where, s := g.p.answer(kept(func(l *link, _ *call) {
				l.say(streamHead + chunk(event(0)))
				gone <- l.waitGone(5 * time.Second)
			}))
			a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(g.k)
			c := dial(t, g.addr)
			c.Write(append(a.head(), a.body...))
			s.next(t)
			c.Close()
			if (<-gone).IsZero() {
				t.Fatal("the connection waits for another request")
			}
		}
	})
	t.Run("none waits once the gateway leaves", func(t *testing.T) {
		g.wave(t, 20)
		finish := make(chan bool)
		where, s := g.p.answer(kept(func(l *link, _ *call) {
			l.say(streamHead + chunk(event(0)))
			<-finish
			l.say(chunk(lastEvent) + chunk(""))
		}))
		answer := make(chan *reply, 1)
		go func() { answer <- g.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(g.k)) }()
		s.next(t)
		if g.p.open.Load() < 2 {
			t.Fatal("nothing waits")
		}
		g.cmd.Process.Signal(sigterm)
		g.opens(t, 1, time.Second)
		close(finish)
		if r := <-answer; !r.whole || string(r.body) != event(0)+lastEvent {
			t.Errorf("%s %q", r, r.body)
		}
		g.opens(t, 0, time.Second)
		<-g.done
		if code := g.cmd.ProcessState.ExitCode(); code != 0 || len(g.said) > 0 {
			t.Errorf("the gateway ended with %d and said %q", code, g.said)
		}
	})
}

// A client that reads slowly gets its next answer over the same connection too, also when the end of the last
// one had to wait for it.
func TestSlowReadersKeepTheirConnection(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	c := dialNarrow(t, gate.addr)
	br := bufio.NewReaderSize(c, 1<<10)
	for i, size := range []int{0, 100, 40_000, 300_000, 1_000_000, 3_000_000, 1, 700_000, 5} {
		body := `{"id":"msg_1","type":"message","text":"` + strings.Repeat("x", size) + `"}`
		where, s := up.answer(kept(func(l *link, _ *call) { l.say(plain("200 OK", body)) }))
		a := post("/openai/v1/responses?"+where, `{"model":"m"}`).as(k)
		c.Write(append(a.head(), a.body...))
		s.next(t)
		// Everything between the provider and the client fills up.
		time.Sleep(20 * time.Millisecond)
		r := readFrom(br, a)
		if r.status != 200 || !r.whole || string(r.body) != body || r.one("connection") != "" {
			t.Fatalf("answer %d of %d bytes: %s", i, size, r)
		}
		gate.expect(t, r.one("x-ix-request-id"), "ok", "")
	}
}

// The gateway closes by its own clock, so that it is always the first to do it.
func TestAgeOfConnections(t *testing.T) {
	takesMinutes(t)
	g := startCounted(t, agedPort)
	idle := make(chan time.Time, 1)
	g.ask(t, kept(func(l *link, c *call) { l.gone = idle; fine(l, c) }))
	left := time.Now()
	if waited := (<-idle).Sub(left); waited < 29*time.Second || waited > 31*time.Second {
		t.Errorf("an idle connection was closed after %s", waited)
	}
	began, first := time.Now(), int64(0)
	for time.Since(began) < 250*time.Second {
		r, c := g.ask(t, kept(fine))
		if r.status != 200 {
			t.Fatal(r)
		}
		if first == 0 {
			first = c.link
		}
		if age := time.Since(began); c.link != first {
			if age < 238*time.Second || age > 245*time.Second {
				t.Errorf("the first connection served for %s", age)
			}
			return
		}
		time.Sleep(2 * time.Second)
	}
	t.Error("a connection is used for ever")
}
