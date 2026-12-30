package wire

import (
	"net"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// Numbers, not verdicts: `mise run wire -- -measure -run TestMeasure -v`, on a quiet machine.

func part(d []time.Duration, p float64) time.Duration {
	slices.Sort(d)
	return d[min(len(d)-1, int(p*float64(len(d))))].Round(time.Microsecond)
}

// streamed sends n events in each of several streams and returns how long each one was on its way.
func streamed(t *testing.T, addr string, k key, streams, n int, gap time.Duration) []time.Duration {
	var mu sync.Mutex
	var all []time.Duration
	var wg sync.WaitGroup
	for range streams {
		wg.Go(func() {
			sent := make([]time.Time, n)
			where, _ := up.answer(func(l *link, _ *call) {
				l.say(streamHead)
				time.Sleep(20 * time.Millisecond)
				next := time.Now()
				for i := range n {
					sent[i] = time.Now()
					if l.say(chunk(event(i))) != nil {
						return
					}
					next = next.Add(gap)
					time.Sleep(time.Until(next))
				}
				l.say(chunk(""))
			})
			var took []time.Duration
			a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k)
			a.seen = func(b []byte) {
				now := time.Now()
				for range strings.Count(string(b), "}\n\n") {
					took = append(took, now.Sub(sent[len(took)]))
				}
			}
			c := dial(t, addr)
			c.Write(append(a.head(), a.body...))
			if r := read(c, a); !r.whole || len(took) != n {
				t.Errorf("%s, %d of %d events", r, len(took), n)
			}
			mu.Lock()
			all = append(all, took...)
			mu.Unlock()
		})
	}
	wg.Wait()
	return all
}

func TestMeasure(t *testing.T) {
	if !*measure {
		t.Skip("runs with -measure")
	}
	g := own(t)
	k := g.key(t, nil)
	pid := g.cmd.Process.Pid
	time.Sleep(200 * time.Millisecond)
	idle, _, cpu0 := usageOf(pid)
	time.Sleep(3 * time.Second)
	_, _, cpu1 := usageOf(pid)
	t.Logf("idle: %.1f MB, %s of CPU in 3 s", mb(idle), cpu1-cpu0)

	for _, s := range []struct {
		streams, events int
		gap             time.Duration
	}{{1, 1500, 2 * time.Millisecond}, {100, 150, 20 * time.Millisecond}} {
		direct := streamed(t, up.addr, k, s.streams, s.events, s.gap)
		through := streamed(t, g.addr, k, s.streams, s.events, s.gap)
		t.Logf("%d streams, an event every %s: added p50 %s, p99 %s", s.streams, s.gap, part(through, .5)-part(direct, .5), part(through, .99)-part(direct, .99))
	}

	// Whole small requests one after another, each on a connection of its own.
	whole := func(addr string) []time.Duration {
		where, _ := up.answer(fine)
		a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
		var took []time.Duration
		for range 1000 {
			c := dial(t, addr)
			began := time.Now()
			c.Write(append(a.head(), a.body...))
			if r := read(c, a); r.status != 200 {
				t.Fatal(r)
			}
			took = append(took, time.Since(began))
			c.Close()
		}
		return took
	}
	direct := whole(up.addr)
	_, _, cpu0 = usageOf(pid)
	through := whole(g.addr)
	_, _, cpu1 = usageOf(pid)
	t.Logf("a small request: added p50 %s, p99 %s, %s of CPU for 1000", part(through, .5)-part(direct, .5), part(through, .99)-part(direct, .99), (cpu1 - cpu0).Round(time.Millisecond))

	// A hundred requests at the same moment: how long until the first byte of each.
	burst := func(addr string, kept bool) []time.Duration {
		where, _ := up.answer(func(l *link, _ *call) { l.say(streamHead + chunk(event(0)) + chunk(lastEvent) + chunk("")) })
		a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k)
		if !kept {
			a.fields = append(a.fields, "Connection: close")
		}
		request := append(a.head(), a.body...)
		conns := make([]*net.TCPConn, 100)
		var mu sync.Mutex
		var took []time.Duration
		for range 20 {
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range conns {
				wg.Go(func() {
					<-start
					began := time.Now()
					if conns[i] == nil {
						conns[i] = dial(t, addr)
					}
					conns[i].Write(request)
					r := read(conns[i], a)
					if !r.whole {
						t.Errorf("in a burst: %s", r)
					}
					if !kept || addr == up.addr {
						conns[i].Close()
						conns[i] = nil
					}
					mu.Lock()
					took = append(took, r.headAt.Sub(began))
					mu.Unlock()
				})
			}
			close(start)
			wg.Wait()
			time.Sleep(20 * time.Millisecond)
		}
		if kept {
			took = took[len(conns):] // the first round has opened the connections
		}
		return took
	}
	direct = burst(up.addr, false)
	fresh, kept := burst(g.addr, false), burst(g.addr, true)
	t.Logf("100 requests at once, first byte: provider itself p50 %s, p99 %s; through us p50 %s, p99 %s; on kept connections p50 %s, p99 %s",
		part(direct, .5), part(direct, .99), part(fresh, .5), part(fresh, .99), part(kept, .5), part(kept, .99))

	hold := func(n int) {
		enough := make(chan struct{})
		where, s := up.answer(func(l *link, _ *call) {
			l.say(streamHead + chunk(event(0)))
			<-enough
			l.say(chunk(lastEvent) + chunk(""))
		})
		a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
		before, _, _ := usageOf(pid)
		var wg sync.WaitGroup
		for i := range n {
			wg.Go(func() { g.send(t, a) })
			if i%10 == 9 {
				time.Sleep(20 * time.Millisecond)
			}
		}
		for range n {
			s.next(t)
		}
		time.Sleep(200 * time.Millisecond)
		now, _, cpu0 := usageOf(pid)
		time.Sleep(3 * time.Second)
		_, _, cpu1 := usageOf(pid)
		t.Logf("%d open streams: %.1f MB, %.1f KB each, %s of CPU in 3 silent seconds", n, mb(now), float64(now-before)/1024/float64(n), (cpu1 - cpu0).Round(time.Microsecond))
		close(enough)
		wg.Wait()
	}
	hold(200)
	hold(1000)

	for _, size := range []int{32, 64} {
		g := own(t)
		where, s := up.answer(fine)
		body := `{"model":"m","input":"` + strings.Repeat("x", size<<20-100) + `"}`
		if r := g.send(t, post("/cliproxy/v1/messages?"+where, body).as(g.key(t, nil))); r.status != 200 {
			t.Fatal(r)
		}
		s.next(t)
		_, peak, _ := usageOf(g.cmd.Process.Pid)
		t.Logf("a body of %d MB: peak %.1f MB", size, mb(peak))
	}

	var cuts []time.Duration
	for range 30 {
		x := begin(t, g, k, flowing)
		time.Sleep(20 * time.Millisecond)
		began := time.Now()
		g.must(t, "POST", "/requests/"+x.id+"/stop", nil, nil)
		<-x.answer
		cuts = append(cuts, time.Since(began))
	}
	t.Logf("a stop from the management side reaches the client in p50 %s, worst %s", part(cuts, .5), part(cuts, 1))
}
