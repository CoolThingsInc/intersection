package wire

import (
	"bufio"
	"bytes"
	"fmt"
	"math/rand"
	"net"
	"slices"
	"strings"
	"testing"
	"time"
)

// What happens when one side stops, breaks or lies.

// A clean end of a broken answer looks like success to the OpenAI SDK, so there must be none.
func TestBrokenAnswersHaveNoCleanEnd(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	start := streamHead + chunk(event(0)) + chunk(event(1))
	mark := "HTTP/1.1 200 OK\r\n"
	for name, c := range map[string]struct {
		run  script
		sent string
	}{
		"reset between chunks":  {func(l *link, _ *call) { l.say(start); time.Sleep(30 * time.Millisecond); l.reset() }, event(0) + event(1)},
		"end between chunks":    {func(l *link, _ *call) { l.say(start) }, event(0) + event(1)},
		"end inside a chunk":    {func(l *link, _ *call) { l.say(start + "40\r\ndata: tor") }, event(0) + event(1) + "data: tor"},
		"not a chunk size":      {func(l *link, _ *call) { l.say(start + "zz\r\n"); l.waitGone(5 * time.Second) }, event(0) + event(1)},
		"less than its length":  {func(l *link, _ *call) { l.say(mark + "Content-Length: 100\r\n\r\nonly this") }, "only this"},
		"end without framing":   {func(l *link, _ *call) { l.say(mark + "Content-Type: text/event-stream\r\n\r\n" + event(0)) }, event(0)},
		"list without framing":  {func(l *link, _ *call) { l.say(mark + "Content-Type: application/json\r\n\r\n" + openAIList[:80]) }, openAIList[:80]},
		"reset without framing": {func(l *link, _ *call) { l.say(mark + "\r\npart"); time.Sleep(30 * time.Millisecond); l.reset() }, "part"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, _ := up.answer(c.run)
			r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k))
			if r.status != 200 || r.whole || !strings.HasPrefix(c.sent, string(r.body)) {
				t.Errorf("%s: %q", r, r.body)
			}
			gate.expect(t, r.one("x-ix-request-id"), "failed", "stream_broken")
		})
	}
}

// These pass as they came, but nobody may take them for a success.
func TestAnswersThatEndTooEarly(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	for name, sent := range map[string]string{
		"no last event":    event(0),
		"error inside 200": event(0) + "event: error\ndata: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}\n\n",
	} {
		where, _ := up.answer(func(l *link, _ *call) { l.say(streamHead + chunk(sent) + chunk("")) })
		r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k))
		if !r.whole || string(r.body) != sent {
			t.Errorf("%s: %s %q", name, r, r.body)
		}
		gate.expect(t, r.one("x-ix-request-id"), "failed", "stream_broken")
	}
}

func TestProviderErrorsPassAsTheyCame(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	for status, reason := range map[string]string{
		"400 Bad Request": "provider_rejected", "401 Unauthorized": "provider_auth", "403 Forbidden": "provider_auth", "404 Not Found": "provider_rejected",
		"413 Payload Too Large": "provider_rejected", "429 Too Many Requests": "provider_limit", "500 Internal Server Error": "provider_failed",
		"502 Bad Gateway": "provider_failed", "503 Service Unavailable": "provider_failed", "520 Web Server Error": "provider_failed", "529 Overloaded": "provider_failed",
	} {
		body := `{"type":"error","error":{"type":"x","message":"` + status + `"}}`
		where, _ := up.answer(func(l *link, _ *call) { l.say(plain(status, body, "retry-after: 7")) })
		r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k))
		if fmt.Sprint(r.status) != status[:3] || string(r.body) != body || r.one("retry-after") != "7" || r.one("x-ix-reason") != "" {
			t.Errorf("%s became %s %s", status, r, r.body)
		}
		gate.expect(t, r.one("x-ix-request-id"), "failed", reason)
	}
}

// 204 with a length used to become 502 in the HTTP library.
func TestAnswersWithoutBody(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	for _, raw := range []string{"HTTP/1.1 204 No Content\r\n\r\n", "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n"} {
		where, _ := up.answer(func(l *link, _ *call) { l.say(raw) })
		r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k))
		if r.status != 204 {
			t.Errorf("%q became %s", raw, r)
		}
	}
}

func TestInterimAnswers(t *testing.T) {
	t.Parallel()
	where, _ := up.answer(func(l *link, c *call) {
		l.say("HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 103 Early Hints\r\nLink: </x>\r\n\r\n")
		fine(l, c)
	})
	if r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(gate.key(t, nil))); r.status != 200 || !r.whole {
		t.Error(r)
	}
}

// Without an answer from the provider the client gets ours. It says what is wrong in general words, and the
// journal has the exact ones.
func TestProviderCannotBeReached(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	for name, c := range map[string]struct {
		run     script
		place   string
		status  int
		reason  string
		details string
	}{
		"no credential":       {nil, "none", 503, "provider_not_configured", ""},
		"unknown name":        {nil, "http://nowhere.invalid", 502, "provider_unreachable", "nowhere.invalid"},
		"nobody listens":      {nil, fmt.Sprintf("http://127.0.0.1:%d", deadPort), 502, "provider_unreachable", "refused"},
		"reset":               {func(l *link, _ *call) { l.reset() }, "", 502, "provider_unreachable", "reset"},
		"end":                 {func(l *link, _ *call) {}, "", 502, "provider_unreachable", "ended before"},
		"end inside the head": {func(l *link, _ *call) { l.say("HTTP/1.1 200 OK\r\nContent-Ty") }, "", 502, "provider_unreachable", ""},
		"not HTTP":            {func(l *link, _ *call) { l.say("NOPE\r\n\r\n") }, "", 502, "provider_unreachable", ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			id := "gone-" + strings.ReplaceAll(name, " ", "-")
			account := gate.provider(t, id, 1)[0]
			if c.place != "" {
				gate.place(t, account, c.place)
			}
			where, _ := up.answer(c.run)
			r := gate.send(t, post("/"+id+"/v1/messages?"+where, `{"model":"m"}`).as(k))
			gate.refused(t, r, c.status, c.reason)
			if !strings.Contains(string(r.body), `"type":"error"`) || strings.Contains(string(r.body), "nowhere.invalid") {
				t.Errorf("%s", r.body)
			}
			if j := gate.journal(t, r.one("x-ix-request-id")); !strings.Contains(strings.ToLower(j.Details), c.details) || strings.Contains(j.Details, "127.0.0.1") {
				t.Errorf("the journal says %q", j.Details)
			}
		})
	}
}

// A provider that refuses early closes while the upload is still running. The HTTP library used to
// turn that into 502.
func TestEarlyAnswerDuringAnUpload(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	body := `{"model":"m","input":"` + strings.Repeat("x", 8<<20) + `"}`
	for i := range 20 {
		where, s := up.answer(func(l *link, _ *call) {
			l.say(plain("413 Too Large", `{"e":413}`))
			time.Sleep(time.Duration(i%2) * 5 * time.Millisecond)
		})
		s.skipBody = func(*call) bool { return true }
		if r := gate.send(t, post("/openai/v1/responses?"+where, body).as(k)); r.status != 413 || string(r.body) != `{"e":413}` {
			t.Fatalf("%s %s", r, r.body)
		}
	}
}

func TestClientLeaves(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	silent := func(l *link, _ *call) { l.say(streamHead + chunk(event(0))) }
	for name, c := range map[string]struct {
		run    script
		leave  func(c *net.TCPConn)
		before bool // before the head of the answer
	}{
		"while events flow": {run: flowing, leave: func(c *net.TCPConn) { c.Close() }},
		"in a silent gap":   {run: silent, leave: func(c *net.TCPConn) { c.Close() }},
		"with a reset":      {run: silent, leave: func(c *net.TCPConn) { c.SetLinger(0); c.Close() }},
		"before the answer": {run: func(*link, *call) {}, leave: func(c *net.TCPConn) { c.Close() }, before: true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			gone := make(chan time.Time, 1)
			where, s := up.answer(func(l *link, call *call) {
				if name == "while events flow" {
					c.run(l, call)
					gone <- time.Now()
					return
				}
				c.run(l, call)
				gone <- l.waitGone(5 * time.Second)
			})
			a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k)
			conn := dial(t, gate.addr)
			conn.Write(append(a.head(), a.body...))
			id := gate.number(t, s.next(t))
			if c.before {
				time.Sleep(20 * time.Millisecond)
			} else {
				br := bufio.NewReader(conn)
				readHead(br)
				br.ReadString('}')
			}
			left := time.Now()
			c.leave(conn)
			// Every second here is paid for.
			if at := <-gone; at.IsZero() || at.Sub(left) > 500*time.Millisecond {
				t.Errorf("the provider was let go after %s", at.Sub(left))
			}
			gate.expect(t, id, "cancelled", "client_left")
		})
	}
}

// Many clients hang up as soon as they have read the last event, before the end of the body.
func TestClientLeavesAfterTheLastEvent(t *testing.T) {
	t.Parallel()
	where, s := up.answer(func(l *link, _ *call) { l.say(streamHead + chunk(event(0)+lastEvent)); l.waitGone(5 * time.Second) })
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(gate.key(t, nil))
	conn := dial(t, gate.addr)
	conn.Write(append(a.head(), a.body...))
	br := bufio.NewReader(conn)
	for line := ""; !strings.Contains(line, "message_stop\"}"); line, _ = br.ReadString('\n') {
	}
	conn.Close()
	gate.expect(t, gate.number(t, s.next(t)), "ok", "")
}

type running struct {
	id     string
	answer chan *reply
	gone   chan time.Time
}

// begin starts a request that would never end by itself.
func begin(t *testing.T, g *gateway, k key, run script) running {
	t.Helper()
	x := running{answer: make(chan *reply, 1), gone: make(chan time.Time, 1)}
	where, s := up.answer(func(l *link, c *call) { run(l, c); x.gone <- l.waitGone(20 * time.Second) })
	go func() {
		x.answer <- g.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k))
	}()
	x.id = gate.number(t, s.next(t))
	return x
}

func (x running) cut(t *testing.T, g *gateway, status, reason string) record {
	t.Helper()
	select {
	case r := <-x.answer:
		if r.whole && r.status == 200 {
			t.Errorf("a stopped stream looks complete: %s", r)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("the stream goes on")
	}
	if (<-x.gone).IsZero() {
		t.Error("the provider goes on")
	}
	return g.expect(t, x.id, status, reason)
}

func TestStoppingRequests(t *testing.T) {
	t.Parallel()
	k, other := gate.key(t, nil), gate.key(t, nil)
	silent := func(l *link, _ *call) { l.say(streamHead + chunk(event(0))) }
	waiting := func(*link, *call) {}
	body := payload(rand.New(rand.NewSource(5)), "stream", 60_000)
	raw := framed(rand.New(rand.NewSource(6)), "stream", "chunked", body, 700)
	var cuts []int
	for at := 300; at < len(raw); at += 300 {
		cuts = append(cuts, at)
	}
	where, _ := up.answer(torn(raw, cuts))
	bystander := make(chan *reply, 1)
	go func() { bystander <- gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(other)) }()

	for name, run := range map[string]script{"flowing": flowing, "silent": silent, "waiting for the answer": waiting} {
		x := begin(t, gate, k, run)
		time.Sleep(20 * time.Millisecond)
		gate.must(t, "POST", "/requests/"+x.id+"/stop", nil, nil)
		if j := x.cut(t, gate, "cancelled", "stopped"); j.StoppedBy == "" {
			t.Errorf("%s: nobody stopped it, says the journal", name)
		}
	}
	var all []running
	for _, run := range []script{flowing, silent, waiting} {
		all = append(all, begin(t, gate, k, run))
	}
	time.Sleep(20 * time.Millisecond)
	gate.must(t, "PATCH", "/keys/"+k.id, settings{"enabled": false}, nil)
	for _, x := range all {
		x.cut(t, gate, "cancelled", "stopped")
	}
	gate.refused(t, gate.send(t, post("/cliproxy/v1/messages", `{"model":"m"}`).as(k)), 403, "key_inactive")
	if r := <-bystander; !r.whole || !bytes.Equal(r.body, body) {
		t.Errorf("another key's stream was damaged: %s", r)
	}
	// Stopping what has ended or never was is no error.
	gate.must(t, "POST", "/requests/"+all[0].id+"/stop", nil, nil)
}

// A key can be switched off while its body is still on the way: the second check has to notice.
func TestKeySwitchedOffDuringTheUpload(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	where, s := up.answer(fine)
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
	c := dial(t, gate.addr)
	c.Write(append(a.head(), a.body[:4]...))
	time.Sleep(50 * time.Millisecond)
	gate.must(t, "PATCH", "/keys/"+k.id, settings{"enabled": false}, nil)
	c.Write(a.body[4:])
	gate.refused(t, read(c, a), 403, "key_inactive")
	s.untouched(t)
}

// Model lists

const (
	openAIList = `{"object":"list","data":[{"id":"gpt-5.5","object":"model","created":1,"owned_by":"openai"}, {"id":"gpt-6","object":"model","x":[1,{"y":2}]}]}`
	claudeList = `{"data":[{"type":"model","id":"gpt-5.5","display_name":"A"},{"type":"model","id":"other","display_name":"B"}],"has_more":false,"first_id":"gpt-5.5","last_id":"other"}`
	geminiList = `{"models":[{"name":"models/gpt-5.5","version":"3"},{"name":"models/other"}]}`
)

func TestModelLists(t *testing.T) {
	t.Parallel()
	whole := gate.key(t, nil)
	few := gate.key(t, settings{"models": []string{"openai/gpt-5.5", "anthropic/gpt-5.5", "gemini/gpt-5.5"}})
	for target, list := range map[string]string{"/openai/v1/models": openAIList, "/anthropic/v1/models": claudeList, "/gemini/v1beta/models": geminiList} {
		raw := framed(rand.New(rand.NewSource(1)), "json", "chunked", []byte(list), 30)
		where, s := up.answer(torn(raw, []int{50, 200}))
		a := ask{method: "GET", target: target + "?limit=1000&" + where, fields: []string{"Accept-Encoding: gzip"}}
		if r := gate.send(t, a.as(whole)); r.status != 200 || string(r.body) != list {
			t.Errorf("%s for a key without limits: %s %s", target, r, r.body)
		}
		s.next(t)
		r := gate.send(t, a.as(few))
		if e := s.next(t).get("accept-encoding"); !slices.Equal(e, []string{"identity"}) {
			t.Errorf("a list that has to be read was asked for as %q", e)
		}
		if body := string(r.body); r.status != 200 || !r.whole || !strings.Contains(body, "gpt-5.5") || strings.Contains(body, `"gpt-6"`) || strings.Contains(body, "other\",\"display") {
			t.Errorf("%s for a limited key: %s %s", target, r, body)
		}
		gate.expect(t, r.one("x-ix-request-id"), "ok", "")
	}
	for name, run := range map[string]script{
		"not a list": func(l *link, _ *call) { l.say(plain("200 OK", "<html>")) },
		"broken off": func(l *link, _ *call) {
			l.say("HTTP/1.1 200 OK\r\nContent-Length: 900\r\n\r\n" + openAIList)
		},
	} {
		where, _ := up.answer(run)
		r := gate.send(t, ask{method: "GET", target: "/openai/v1/models?" + where, secret: few.secret})
		gate.refused(t, r, 502, "provider_failed")
		if strings.Contains(string(r.body), "gpt-6") {
			t.Errorf("%s: a limited key saw the whole list: %s", name, r.body)
		}
	}
	where, _ := up.answer(func(l *link, _ *call) { l.say(plain("401 Unauthorized", `{"e":1}`)) })
	if r := gate.send(t, ask{method: "GET", target: "/openai/v1/models?" + where, secret: few.secret}); r.status != 401 || string(r.body) != `{"e":1}` {
		t.Errorf("a refused list: %s %s", r, r.body)
	}
}

// Ending

func TestDrain(t *testing.T) {
	t.Parallel()
	g := own(t, "--drain-ms", "10000")
	k := g.key(t, nil)
	finish := make(chan struct{})
	last := func(l *link, _ *call) {
		l.say(streamHead + chunk(event(0)))
		<-finish
		l.say(chunk(lastEvent) + chunk(""))
	}
	var answers []chan *reply
	for range 5 {
		where, s := up.answer(last)
		answer := make(chan *reply, 1)
		go func() { answer <- g.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)) }()
		s.next(t)
		answers = append(answers, answer)
	}
	time.Sleep(100 * time.Millisecond)
	exit := make(chan int, 1)
	go func() { code, _ := g.stop(); exit <- code }()
	time.Sleep(300 * time.Millisecond)
	if c, err := net.DialTimeout("tcp4", g.addr, time.Second); err == nil {
		c.SetDeadline(time.Now().Add(time.Second))
		c.Write(ask{method: "GET", target: "/healthz"}.head())
		if r := read(c, ask{}); r.status != 0 {
			t.Errorf("a gateway that is leaving still takes requests: %s", r)
		}
		c.Close()
	}
	close(finish)
	for _, a := range answers {
		if r := <-a; !r.whole || string(r.body) != event(0)+lastEvent {
			t.Errorf("the end cost a stream: %s", r)
		}
	}
	if code := <-exit; code != 0 {
		t.Errorf("exit status %d", code)
	}
}

func TestSecondSignalEndsAtOnce(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	x := begin(t, g, k, func(l *link, _ *call) { l.say(streamHead + chunk(event(0))) })
	g.cmd.Process.Signal(sigterm)
	time.Sleep(300 * time.Millisecond)
	select {
	case <-g.done:
		t.Fatal("the first signal did not wait for the running answer")
	default:
	}
	g.cmd.Process.Signal(sigterm)
	select {
	case <-g.done:
	case <-time.After(3 * time.Second):
		t.Fatal("the second signal changed nothing")
	}
	// Anything else would make a supervisor start it again.
	if code := g.cmd.ProcessState.ExitCode(); code != 0 {
		t.Errorf("exit status %d", code)
	}
	if r := <-x.answer; r.whole {
		t.Error(r)
	}
}
