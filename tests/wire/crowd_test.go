package wire

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

// Places, and room for bodies, are given out when the head of a request is in: before one byte of the body.

// announce opens n connections and sends the head of a request with a body of the given length on each. Whoever is let
// in is told to go on, everybody else gets an answer.
func (g *gateway) announce(t *testing.T, n int, a ask, length int) (in []*net.TCPConn, out []*reply) {
	t.Helper()
	head := fmt.Appendf(nil, "%s %s HTTP/1.1\r\nHost: llm.example\r\nExpect: 100-continue\r\nContent-Length: %d\r\n", a.method, a.target, length)
	if a.secret != "" {
		head = fmt.Appendf(head, "x-api-key: %s\r\n", a.secret)
	}
	for _, l := range a.fields {
		head = append(head, l+"\r\n"...)
	}
	head = append(head, "\r\n"...)
	var wg sync.WaitGroup
	var mu sync.Mutex
	for i := range n {
		wg.Go(func() {
			c := dial(t, g.addr)
			c.SetLinger(0) // closed in order, thousands of them would use up this computer's ports for half a minute
			c.Write(head)
			br := bufio.NewReader(c)
			first, _ := br.Peek(12)
			var r *reply
			if string(first) != "HTTP/1.1 100" {
				r = readFrom(br, a)
			}
			mu.Lock()
			defer mu.Unlock()
			if r == nil {
				in = append(in, c)
			} else {
				out = append(out, r)
			}
		})
		if i%40 == 39 { // macOS queues only 128 connections that nobody has accepted yet
			time.Sleep(20 * time.Millisecond)
		}
	}
	wg.Wait()
	return in, out
}

func (g *gateway) serves(t *testing.T, k key, when string) {
	t.Helper()
	where, _ := up.answer(kept(fine))
	if r := g.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)); r.status != 200 {
		t.Errorf("%s, a request to a model got %s %s", when, r, r.body)
	}
}

// from makes a request come from an address, as the proxy in front of us would say it.
func (a ask) from(address string) ask { return a.with("X-Forwarded-For: " + address) }

// dribble sends one byte now and then on every connection until the end of the test.
func dribble(t *testing.T, all []*net.TCPConn) {
	t.Helper()
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Go(func() {
		for {
			for _, c := range all {
				c.Write([]byte("x"))
			}
			select {
			case <-stop:
				return
			case <-time.After(3 * time.Second):
			}
		}
	})
	t.Cleanup(func() { close(stop); wg.Wait() })
}

// The second security review, finding 1: 256 connections from one address announce 8 MB each and send a byte now and
// then. They used to lock everybody out of the console, for nothing and without a key.
func TestDribblersAtTheConsole(t *testing.T) {
	g := own(t)
	visit := func(when string) {
		t.Helper()
		where, _ := g.console.answer(kept(fine))
		for _, a := range []ask{{method: "GET", target: "/docs/?" + where}, {method: "POST", target: "/auth/login?" + where, body: bytes.Repeat([]byte("p"), 100_000)}} {
			if r := g.send(t, a.from("198.51.100.7")); r.status != 200 {
				t.Errorf("%s, %s %s of somebody else got %s %s", when, a.method, a.target, r, r.body)
			}
		}
	}
	before, _, _ := usageOf(g.cmd.Process.Pid)
	in, out := g.announce(t, 256, ask{method: "POST", target: "/auth/login"}.from("203.0.113.9"), 8<<20)
	if len(in) != 32 || len(out) != 224 || out[0].status != 503 {
		t.Errorf("%d of 256 were let in, not 32, the others got %s", len(in), out[0])
	}
	dribble(t, in)
	visit("beside the dribblers")
	// A home has 2^64 addresses of IPv6, and all of them are one.
	home := 0
	for i := range 40 {
		more, _ := g.announce(t, 1, ask{method: "POST", target: "/auth/login"}.from(fmt.Sprintf("2001:db8:1:2::%x", i+1)), 8<<20)
		home += len(more)
	}
	if home != 32 {
		t.Errorf("%d from one /64 were let in, not 32", home)
	}
	visit("beside both")
	if now, _, _ := usageOf(g.cmd.Process.Pid); now > before+(24<<20) {
		t.Errorf("they cost %.0f MB", mb(now-before))
	}
}

// Finding 2: 1,024 connections with two keys announce 64 MB each, 64 GB together.
func TestDribblersWithTwoKeys(t *testing.T) {
	g := own(t, "nofile=4096") // 1,024 places, 256 for a key
	one, two, calm := g.key(t, nil), g.key(t, nil), g.key(t, nil)
	before, _, _ := usageOf(g.cmd.Process.Pid)
	var all []*net.TCPConn
	for _, k := range []key{one, two} {
		in, out := g.announce(t, 512, post("/cliproxy/v1/messages", "").as(k), 64<<20)
		if len(in) != 256 || len(out) != 256 {
			t.Fatalf("%d of 512 with one key were let in, not 256", len(in))
		}
		if r := out[0]; r.status != 503 || r.one("x-ix-reason") != "busy" || !strings.Contains(string(r.body), "a quarter of the gateway") {
			t.Errorf("one too many got %s %s", r, r.body)
		}
		all = append(all, in...)
	}
	dribble(t, all)
	for range 20 {
		g.serves(t, calm, "beside the dribblers")
	}
	now, _, _ := usageOf(g.cmd.Process.Pid)
	t.Logf("%.0f MB before, %.0f MB with 512 dribblers", mb(before), mb(now))
	if now > before+(48<<20) {
		t.Errorf("they cost %.0f MB", mb(now-before))
	}
}

// Whoever really sends fills no more than the part of one key, and is told in the middle.
func TestBodiesFillNoMoreThanTheirPart(t *testing.T) {
	g := own(t)
	loud, calm := g.key(t, nil), g.key(t, nil)
	before, _, _ := usageOf(g.cmd.Process.Pid)
	in, _ := g.announce(t, 100, post("/cliproxy/v1/messages", "").as(loud), 64<<20)
	if len(in) != 100 {
		t.Fatalf("only %d were let in", len(in))
	}
	var wg sync.WaitGroup
	var told, sent atomic.Int64
	megabyte := bytes.Repeat([]byte("x"), 1<<20)
	// Together they send twice the part. All hundred would fill the memory that this computer has for its network, and
	// macOS then cuts off whoever uses the most of it, somebody's messenger too.
	for _, c := range in[:12] {
		c.SetWriteBuffer(256 << 10)
		wg.Go(func() {
			for range 20 {
				n, err := c.Write(megabyte)
				sent.Add(int64(n))
				if err != nil {
					break
				}
			}
			c.SetReadDeadline(time.Now().Add(500 * time.Millisecond))
			if r := read(c, ask{}); r.status == 503 && strings.Contains(string(r.body), "a quarter of the gateway") {
				told.Add(1)
			}
		})
	}
	g.serves(t, calm, "while they send")
	wg.Wait()
	g.serves(t, calm, "after they sent")
	now := inUse(g.cmd.Process.Pid)
	t.Logf("%.0f MB before, %.0f MB now, they sent %d MB, %d were told", mb(before), mb(now), sent.Load()>>20, told.Load())
	if now > before+(128+96)<<20 { // the buffers grow in steps
		t.Errorf("one key holds %.0f MB", mb(now-before))
	}
	if told.Load() == 0 {
		t.Error("nobody was told that the part is full")
	}
	for _, c := range in {
		c.Close()
	}
	// All of it is free again.
	where, s := up.answer(kept(fine))
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m","pad":"`+strings.Repeat("a", 60<<20)+`"}`).as(loud)
	for end := time.Now().Add(5 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		if r := g.send(t, a); r.status == 200 {
			if s.next(t).sum != sum(a.body) {
				t.Error("the provider got another body")
			}
			break
		} else if time.Now().After(end) {
			t.Fatalf("60 MB find no room again: %s %s", r, r.body)
		}
	}
}

// A body that says how long it is and one that does not are weighed alike, and whoever leaves in the middle is noted.
func TestUploadThatIsNeverWhole(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	for name, head := range map[string]string{"with a length": "Content-Length: 100000\r\n\r\n", "chunked": "Transfer-Encoding: chunked\r\n\r\n10000\r\n"} {
		c := dial(t, gate.addr)
		fmt.Fprintf(c, "POST /cliproxy/v1/messages HTTP/1.1\r\nHost: x\r\nx-api-key: %s\r\n%s{\"model\":", k.secret, head)
		time.Sleep(20 * time.Millisecond)
		c.Close()
		found := false
		for end := time.Now().Add(5 * time.Second); !found && time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
			for _, j := range gate.rows(t, k) {
				found = found || j.Status == "cancelled" && j.Reason == "client_left"
			}
		}
		if !found {
			t.Errorf("%s: the journal says nothing of it", name)
		}
		k = gate.key(t, nil)
	}
}

// The time a body has: 30 seconds, and 20 more for every megabyte that comes.
func TestTimeForABody(t *testing.T) {
	takesMinutes(t)
	k := gate.key(t, nil)
	upload := func(size, piece int, pause time.Duration, fast int) (*reply, time.Duration) {
		where, _ := up.answer(kept(fine))
		a := post("/cliproxy/v1/messages?"+where, `{"model":"m","pad":"`+strings.Repeat("a", size)+`"}`).as(k)
		c := dial(t, gate.addr)
		c.SetDeadline(time.Now().Add(5 * time.Minute))
		begun := time.Now()
		c.Write(append(a.head(), a.body[:fast]...))
		go func() {
			for rest := a.body[fast:]; len(rest) > 0; time.Sleep(pause) {
				n := min(piece, len(rest))
				if _, err := c.Write(rest[:n]); err != nil {
					return
				}
				rest = rest[n:]
			}
		}()
		return read(c, a), time.Since(begun)
	}
	var wg sync.WaitGroup
	for name, c := range map[string]struct {
		size, piece, fast int
		pause             time.Duration
		status            int
		from, to          time.Duration
	}{
		"a slow phone":                   {5 << 20, 7000, 0, 100 * time.Millisecond, 200, 60 * time.Second, 110 * time.Second},
		"a byte every three seconds":     {5 << 20, 1, 0, 3 * time.Second, 408, 28 * time.Second, 34 * time.Second},
		"fast first, then hardly at all": {40 << 20, 1, 39 << 20, 3 * time.Second, 408, 28 * time.Second, 40 * time.Second},
		"a pause of eleven seconds":      {5 << 20, 1 << 20, 0, 11 * time.Second, 408, 9 * time.Second, 13 * time.Second},
	} {
		wg.Go(func() {
			if r, took := upload(c.size, c.piece, c.pause, c.fast); r.status != c.status || took < c.from || took > c.to {
				t.Errorf("%s: %s after %s", name, r, took.Round(time.Millisecond))
			}
		})
	}
	wg.Wait()
}

// A request that is turned away in the middle of its body is over at that moment, though its client does not hang up.
func TestTurnedAwayInTheMiddleOfABody(t *testing.T) {
	t.Parallel()
	g := own(t, "nofile=256") // 16 places for a key
	k := g.key(t, nil)
	in, out := g.announce(t, 17, post("/cliproxy/v1/messages", "").as(k), 1<<20)
	if len(in) != 16 || len(out) != 1 {
		t.Fatalf("%d of 17 were let in, not 16", len(in))
	}
	var wg sync.WaitGroup
	for _, c := range in {
		wg.Go(func() {
			c.SetDeadline(time.Now().Add(30 * time.Second))
			c.Write([]byte(`{"model":`))
			if r := read(c, ask{}); r.status != 408 {
				t.Errorf("a pause of ten seconds got %s", r)
			}
		})
	}
	wg.Wait()
	for _, c := range in {
		c.Write([]byte("and more"))
	}
	g.serves(t, k, "right after the last of them was told")
	left := 0
	for _, row := range g.rows(t, k) {
		if row.Status == "cancelled" && row.Reason == "client_left" {
			left++
		}
	}
	if left != 16 {
		t.Errorf("the journal knows of %d", left)
	}
}

func TestFirstHeadHasTenSeconds(t *testing.T) {
	t.Parallel()
	const health = "GET /healthz HTTP/1.1\r\nHost: x\r\n"
	k := gate.key(t, nil)
	var wg sync.WaitGroup
	defer wg.Wait()
	begun := time.Now()
	inTime := func(what string) {
		if d := time.Since(begun); d < 9*time.Second || d > 14*time.Second {
			t.Errorf("%s was closed after %s", what, d.Round(time.Millisecond))
		}
	}
	wg.Go(func() {
		c := dial(t, gate.addr)
		if n, err := c.Read(make([]byte, 1)); n != 0 || ended(err) == "timeout" {
			t.Errorf("a silent connection: %d bytes, %v", n, err)
		}
		inTime("a silent connection")
	})
	wg.Go(func() {
		c := dial(t, gate.addr)
		c.Write([]byte(health + "X-Slow: "))
		go func() {
			for range 100 {
				c.Write([]byte("a"))
				time.Sleep(200 * time.Millisecond)
			}
		}()
		if r := read(c, ask{}); r.status != 408 {
			t.Errorf("a head that never ends: %s", r)
		}
		inTime("a head that never ends")
	})
	// Whoever has said something once may wait, and a body may take its time.
	wg.Go(func() {
		c := dial(t, gate.addr)
		br := bufio.NewReader(c)
		for i := range 2 {
			c.Write([]byte(health + "\r\n"))
			if r := readFrom(br, ask{}); r.status != 200 {
				t.Errorf("a kept connection, request %d: %s", i, r)
			}
			if i == 0 {
				time.Sleep(12 * time.Second)
			}
		}
	})
	wg.Go(func() {
		where, s := up.answer(kept(fine))
		a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
		c := dial(t, gate.addr)
		c.Write(a.head())
		for i := range a.body {
			time.Sleep(12 * time.Second / time.Duration(len(a.body)))
			c.Write(a.body[i : i+1])
		}
		if r := read(c, a); r.status != 200 || s.next(t).sum != sum(a.body) {
			t.Errorf("a slow body: %s %s", r, r.body)
		}
	})
}

// Where the system allows few open files there are few places, and the gateway says so when it starts.
func TestFewOpenFiles(t *testing.T) {
	t.Parallel()
	g := own(t, "nofile=1024")
	if g.mu.Lock(); !strings.Contains(g.narrow, "allows 1024 open files, so 256 requests") {
		t.Errorf("it said %q", g.narrow)
	}
	g.mu.Unlock()
	in, out := g.announce(t, 100, post("/cliproxy/v1/messages", "").as(g.key(t, nil)), 1000)
	if len(in) != 64 || len(out) != 36 {
		t.Errorf("%d of 100 with one key were let in, not a quarter of 256", len(in))
	}
	g.serves(t, g.key(t, nil), "beside them")
}

// inOneLook lets the gateway stand still while do runs, so that afterwards it finds everything at once, as on a busy
// computer. macOS hands it the first thing that comes all the same, so that is a question from other, whose answer
// nobody reads.
func (g *gateway) inOneLook(t *testing.T, other *net.TCPConn, do func()) {
	t.Helper()
	g.cmd.Process.Signal(syscall.SIGSTOP)
	defer g.cmd.Process.Signal(syscall.SIGCONT)
	var how syscall.WaitStatus
	err := error(syscall.EINTR)
	for errors.Is(err, syscall.EINTR) {
		_, err = syscall.Wait4(g.cmd.Process.Pid, &how, syscall.WUNTRACED, nil)
	}
	if err != nil || how.Exited() || how.Signaled() {
		t.Fatalf("the gateway does not stand still: %v, %v", err, how)
	}
	other.Write([]byte("GET /healthz HTTP/1.1\r\nHost: x\r\n\r\n"))
	time.Sleep(30 * time.Millisecond) // when that is too short, the test proves less but does not fail
	do()
}

// All places for connections are taken by some that say nothing more.
func TestNewcomerFindsRoom(t *testing.T) {
	t.Parallel()
	const all = 512
	g := own(t, "nofile=1024")
	healthy := func(c *net.TCPConn) bool {
		c.Write([]byte("GET /healthz HTTP/1.1\r\nHost: x\r\n\r\n"))
		return read(c, ask{}).status == 200
	}
	var idle []*net.TCPConn
	for i := range all {
		c := dial(t, g.addr)
		c.SetLinger(0)
		if !healthy(c) {
			t.Fatalf("connection %d is not served", i)
		}
		idle = append(idle, c)
		if i < 2 {
			time.Sleep(5 * time.Millisecond)
		}
	}
	if !healthy(dial(t, g.addr)) {
		t.Error("the newcomer is not served")
	}
	if n, err := idle[0].Read(make([]byte, 1)); n != 0 || ended(err) == "timeout" {
		t.Errorf("the one that was idle longest is still there: %d, %v", n, err)
	}
	if !healthy(idle[1]) || !healthy(idle[all-1]) {
		t.Error("somebody else had to go too")
	}
	// Many who come at once do not push each other out, though nobody has read yet what they ask.
	var wg sync.WaitGroup
	var served atomic.Int64
	for range 60 {
		wg.Go(func() {
			if healthy(dial(t, g.addr)) {
				served.Add(1)
			}
		})
	}
	wg.Wait()
	if served.Load() != 60 {
		t.Errorf("%d of 60 who came together were served", served.Load())
	}
	// Whoever has not brought one whole head within a second goes before all of them, even if a byte of his comes in the
	// same moment as the newcomer.
	stranger := dial(t, g.addr)
	time.Sleep(1100 * time.Millisecond)
	var newcomer *net.TCPConn
	g.inOneLook(t, idle[200], func() {
		stranger.Write([]byte("G"))
		newcomer = dial(t, g.addr)
	})
	if !healthy(newcomer) {
		t.Error("a newcomer beside the stranger is not served")
	}
	if n, err := stranger.Read(make([]byte, 1)); n != 0 || ended(err) == "timeout" {
		t.Errorf("the stranger is still there: %d, %v", n, err)
	}
	// 62 of them have gone by now: one for the first newcomer, 60 for those who came together and one for the stranger.
	// idle[1] has asked again since, so idle[63] is the next in line.
	if !healthy(idle[63]) {
		t.Error("a kept connection had to go instead of the stranger")
	}
}

// The console's address is no place to rest: whoever does not read leaves it to others.
func TestVisitorThatDoesNotRead(t *testing.T) {
	takesMinutes(t)
	// macOS alone takes up to 4 MB of an answer that nobody reads.
	page := strings.Repeat("page", 3<<20)
	// The one who is cut goes on reading what its own computer has kept for it. So the console tells how it ended.
	visit := func(piece int, pause time.Duration) (whole bool, after time.Duration) {
		told := make(chan error, 1)
		where, _ := gate.console.answer(func(l *link, _ *call) { told <- l.say(plain("200 OK", page)) })
		c := dialNarrow(t, gate.addr)
		c.SetDeadline(time.Now().Add(10 * time.Minute))
		begun := time.Now()
		fmt.Fprintf(c, "GET /docs/?%s HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n", where)
		go func() {
			for buf := make([]byte, piece); ; time.Sleep(pause) {
				if _, err := c.Read(buf); err != nil {
					return
				}
			}
		}()
		select {
		case err := <-told:
			return err == nil, time.Since(begun)
		case <-time.After(8 * time.Minute):
			return false, time.Since(begun)
		}
	}
	var wg sync.WaitGroup
	wg.Go(func() {
		whole, after := visit(100, time.Second)
		if t.Logf("100 bytes a second: whole %v after %s", whole, after.Round(time.Second)); whole || after < time.Minute || after > 5*time.Minute {
			t.Error("this one should have been cut")
		}
	})
	wg.Go(func() {
		whole, after := visit(4<<10, 100*time.Millisecond)
		if t.Logf("40 KB a second: whole %v after %s", whole, after.Round(time.Second)); !whole {
			t.Error("this one should have had it all")
		}
	})
	wg.Wait()
}

// A client that follows a provider somewhere else takes its key along.
func TestProviderSendsUsElsewhere(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	away := func(status string) script { return says(status, "Location: https://evil.example/v1/messages") }
	for _, status := range []string{"300 Multiple Choices", "301 Moved Permanently", "302 Found", "303 See Other", "307 Temporary Redirect", "308 Permanent Redirect"} {
		where, _ := up.answer(away(status))
		r := gate.send(t, post("/anthropic/v1/messages?"+where, `{"model":"m"}`).as(k))
		gate.refused(t, r, 502, "provider_failed")
		if r.one("location") != "" || strings.Contains(string(r.body), "evil") || !strings.Contains(string(r.body), "sent us to another address") {
			t.Errorf("%s: %v %s", status, r.fields, r.body)
		}
	}
	// It is the provider's fault, so the next account is asked, and the first one rests.
	accounts := gate.provider(t, "elsewhere", 2)
	where, s := up.answer(byAccount(map[string]script{accounts[0]: away("307 Temporary Redirect"), accounts[1]: fine}))
	body := `{"model":"m"}`
	if r := gate.send(t, post("/elsewhere/v1/messages?"+where, body).as(k)); r.status != 200 || s.next(t).sum != sum([]byte(body)) || s.next(t).sum != sum([]byte(body)) {
		t.Errorf("with a second account: %s %s", r, r.body)
	}
	if got := gate.troubles(t, accounts[0]); len(got) != 1 {
		t.Errorf("the desk heard %q", got)
	}
	// This one sends nobody anywhere.
	where, _ = up.answer(func(l *link, _ *call) { l.say("HTTP/1.1 304 Not Modified\r\nETag: \"1\"\r\n\r\n") })
	if r := gate.send(t, ask{method: "GET", target: "/openai/v1/models?" + where, fields: []string{"If-None-Match: \"1\""}}.as(k)); r.status != 304 || r.one("etag") != `"1"` {
		t.Errorf("not modified: %s %v", r, r.fields)
	}
}
