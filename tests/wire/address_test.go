package wire

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"
)

// One address for everything: the common paths of all providers, and the console beside them.

func TestCommonAddress(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	long := strings.Repeat("слово ", 100_000)
	for name, c := range map[string]struct {
		target, body, asked   string // body has %s where the model's value stands
		account, path, wanted string
	}{
		"messages":          {"/v1/messages", `{"model":%s,"max_tokens":5}`, `"anthropic/claude-opus-5-6"`, "acc_anthropic", "/v1/messages", `"claude-opus-5-6"`},
		"responses, last":   {"/v1/responses", `{"input":"` + long + `","model":%s}`, `"openai/gpt-5.5"`, "acc_openai", "/v1/responses", `"gpt-5.5"`},
		"escaped slash":     {"/v1/responses", `{"model" : %s}`, `"openai\/gpt-5.5"`, "acc_openai", "/v1/responses", `"gpt-5.5"`},
		"a slash inside":    {"/v1/chat/completions", `{"model":%s}`, `"openrouter/anthropic/claude-opus-5.6"`, "acc_openrouter", "/api/v1/chat/completions", `"anthropic/claude-opus-5.6"`},
		"Google's own path": {"/v1/chat/completions", `{"model":%s}`, `"gemini/gemini-3-pro"`, "acc_gemini", "/v1beta/openai/chat/completions", `"gemini-3-pro"`},
		"address with v1":   {"/v1/chat/completions", `{"model":%s}`, `"groq/llama-4"`, "acc_groq", "/openai/v1/chat/completions", `"llama-4"`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, s := up.answer(fine)
			r := gate.send(t, post(c.target+"?beta=true&"+where, fmt.Sprintf(c.body, c.asked)).as(k))
			if r.status != 200 {
				t.Fatalf("%s %s", r, clip(r.body))
			}
			got := s.next(t)
			if got.one("x-account") != c.account || got.target != c.path+"?beta=true&"+where {
				t.Errorf("it went to %s %s", got.one("x-account"), got.target)
			}
			if got.sum != sum(fmt.Appendf(nil, c.body, c.wanted)) {
				t.Errorf("more than the model's name has changed: %d bytes", got.size)
			}
			j := gate.expect(t, r.one("x-ix-request-id"), "ok", "")
			if j.Model != strings.Trim(c.wanted, `"`) || j.Asked != strings.ReplaceAll(strings.Trim(c.asked, `"`), `\`, "") || j.Account != c.account || j.Path != c.target {
				t.Errorf("the journal says %+v", j)
			}
		})
	}
	for _, bad := range []string{`{"model":"nobody/x"}`, `{"model":"no-such-model"}`} {
		gate.refused(t, gate.send(t, post("/v1/responses", bad).as(k)), 404, "model_not_found")
	}
	gate.refused(t, gate.send(t, post("/v1/responses", `{}`)), 401, "key_required")
	gate.refused(t, gate.send(t, post("/v1/responses", `{}`).as(k)), 400, "model_unreadable")
}

func TestImageEditOnTheCommonAddress(t *testing.T) {
	t.Parallel()
	image := payload(rand.New(rand.NewSource(4)), "binary", 2<<20)
	form := func(model string) []byte {
		return slices.Concat([]byte("--XX\r\nContent-Disposition: form-data; name=\"image\"; filename=\"a.png\"\r\n\r\n"), image,
			[]byte("\r\n--XX\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n"+model+"\r\n--XX--\r\n"))
	}
	where, s := up.answer(fine)
	a := ask{method: "POST", target: "/v1/images/edits?" + where, body: form("openai/gpt-image-2"), fields: []string{"Content-Type: multipart/form-data; boundary=XX"}}
	if r := gate.send(t, a.as(gate.key(t, nil))); r.status != 200 || s.next(t).sum != sum(form("gpt-image-2")) {
		t.Errorf("%s %s", r, clip(r.body))
	}
}

func TestListOfAllModels(t *testing.T) {
	t.Parallel()
	whole, few := gate.key(t, nil), gate.key(t, settings{"models": []string{"openai/*"}})
	get := func(target string, k key) *reply {
		return gate.send(t, ask{method: "GET", target: target, secret: k.secret})
	}
	r := get("/v1/models", whole)
	if text := string(r.body); r.status != 200 || !json.Valid(r.body) || !strings.Contains(text, "anthropic/claude-opus-5-6") || !strings.Contains(text, "openai/gpt-5.5") {
		t.Errorf("%s %s", r, r.body)
	}
	if j := gate.expect(t, r.one("x-ix-request-id"), "ok", ""); j.Provider != "" || j.Key.ID != whole.id || j.HTTPStatus != 200 {
		t.Errorf("the journal says %+v", j)
	}
	if text := string(get("/v1/models", few).body); strings.Contains(text, "anthropic/") || !strings.Contains(text, "openai/gpt-5.5") {
		t.Errorf("a limited key sees %s", text)
	}
	if r := get("/v1/models/openai/gpt-5.5", few); r.status != 200 || !strings.Contains(string(r.body), "openai/gpt-5.5") {
		t.Errorf("one model: %s %s", r, r.body)
	}
	gate.refused(t, get("/v1/models/anthropic/claude-opus-5-6", few), 404, "model_not_found")
	gate.refused(t, get("/v1/models", key{}), 401, "key_required")
}

// The console

// fetch is a request for the console, which plays the script.
func (g *gateway) fetch(t *testing.T, a ask, run script) (*reply, *call) {
	t.Helper()
	where, s := g.console.answer(run)
	mark := "?"
	if strings.Contains(a.target, "?") {
		mark = "&"
	}
	a.target += mark + where
	r := g.send(t, a)
	return r, s.next(t)
}

func TestConsoleGetsTheRestUntouched(t *testing.T) {
	t.Parallel()
	answer := "HTTP/1.1 418 I am a page\r\nContent-Type: text/html\r\nSet-Cookie: ix=1; HttpOnly\r\nSet-Cookie: b=2\r\nServer: console\r\nWWW-Authenticate: Bearer\r\nAccess-Control-Allow-Origin: *\r\nETag: \"1\"\r\nContent-Length: 5\r\n\r\nhello"
	for _, c := range []ask{
		{method: "GET", target: "/"},
		{method: "GET", target: "/docs/start?q=a%20b"},
		{method: "GET", target: "/assets/app.4f1c.js"},
		{method: "GET", target: "/connect/7KQ2M9XWPD4HTR8C"},
		{method: "GET", target: "/auth/okta/callback?code=1&state=2"},
		{method: "GET", target: "/metrics"},
		{method: "POST", target: "/scim/v2/Users", body: []byte(`{"userName":"alice@example.com"}`)},
		{method: "DELETE", target: "/scim/v2/Users/per_1"},
	} {
		sent := []string{"Cookie: ix=1; b=2", "Authorization: Bearer ixa_1", "Accept: */*", "Origin: https://gw.example.com", "Sec-Fetch-Site: same-origin", "If-None-Match: \"0\"", "Accept-Encoding: gzip"}
		r, got := gate.fetch(t, c.with(sent...), func(l *link, _ *call) { l.say(answer) })
		if got.method != c.method || !strings.HasPrefix(got.target, c.target) || got.sum != sum(c.body) {
			t.Errorf("%s %s became %s %s with %d bytes", c.method, c.target, got.method, got.target, got.size)
		}
		var lines []string
		for _, f := range got.fields[:min(len(sent), len(got.fields))] {
			lines = append(lines, f.name+": "+f.value)
		}
		// The library writes `Host` and the length by itself, before or after the rest.
		for _, l := range sent {
			if name, value, _ := strings.Cut(l, ": "); got.one(name) != value {
				t.Errorf("%s %s: %s became %q in %q", c.method, c.target, l, got.one(name), lines)
			}
		}
		if got.one("x-ix-client-ip") != "127.0.0.1" || got.one("x-forwarded-host") != "llm.example" || got.one("x-forwarded-proto") != "http" {
			t.Errorf("the console was told %v", got.fields)
		}
		if r.line != "HTTP/1.1 418 I am a page" && r.status != 418 || string(r.body) != "hello" || !slices.Equal(r.get("set-cookie"), []string{"ix=1; HttpOnly", "b=2"}) ||
			r.one("server") != "console" || r.one("www-authenticate") != "Bearer" || r.one("access-control-allow-origin") != "*" || r.one("x-ix-request-id") != "" {
			t.Errorf("%s %v %q", r, r.fields, r.body)
		}
	}
}

func TestConsoleLearnsWhoAsks(t *testing.T) {
	t.Parallel()
	claims := []string{"X-Forwarded-For: 198.51.100.1, 203.0.113.9", "X-Real-IP: 1.1.1.1", "Forwarded: for=1.1.1.1", "X-IX-Client-IP: 1.1.1.1", "X-Forwarded-Proto: https", "X-Forwarded-Host: gw.example.com"}
	a := ask{method: "GET", target: "/docs/"}.with(claims...)
	// The tests come from this computer, which is a trusted proxy unless the settings say otherwise.
	_, got := gate.fetch(t, a, fine)
	if ip := got.get("x-ix-client-ip"); !slices.Equal(ip, []string{"203.0.113.9"}) || got.one("x-forwarded-proto") != "https" || got.one("x-forwarded-host") != "gw.example.com" {
		t.Errorf("behind a proxy the console was told %v", got.fields)
	}
	if len(got.get("x-forwarded-for"))+len(got.get("x-real-ip"))+len(got.get("forwarded")) > 0 {
		t.Errorf("a claim reached the console: %v", got.fields)
	}
	g := own(t, "IX_TRUSTED_PROXIES=10.0.0.0/8")
	_, got = g.fetch(t, a, fine)
	if ip := got.get("x-ix-client-ip"); !slices.Equal(ip, []string{"127.0.0.1"}) || got.one("x-forwarded-proto") != "http" || got.one("x-forwarded-host") != "llm.example" {
		t.Errorf("a stranger's claims were believed: %v", got.fields)
	}
	// The journal knows the same address.
	where, _ := up.answer(fine)
	r := g.send(t, post("/openai/v1/responses?"+where, `{"model":"m"}`).as(g.key(t, nil)).with(claims...))
	if j := g.journal(t, r.one("x-ix-request-id")); j.IP != "127.0.0.1" {
		t.Errorf("the journal says the caller was at %q", j.IP)
	}
}

func TestConsoleStreams(t *testing.T) {
	t.Parallel()
	next := make(chan struct{}, 1)
	a := ask{method: "GET", target: "/assets/live"}
	seen := 0
	a.seen = func([]byte) { seen++; next <- struct{}{} }
	r, _ := gate.fetch(t, a, func(l *link, _ *call) {
		l.say("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n")
		for range 3 {
			l.say(chunk("data: x\n\n"))
			select {
			case <-next:
			case <-time.After(5 * time.Second):
				t.Error("an event is held back")
				return
			}
		}
		l.say(chunk(""))
	})
	if !r.whole || seen != 3 {
		t.Errorf("%s, %d events", r, seen)
	}
}

// The console may hang, fall silent or refuse connections: models do not notice.
func TestConsoleInTrouble(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	where, held := g.console.answer(func(l *link, _ *call) { l.waitGone(30 * time.Second) })
	c := dial(t, g.addr)
	c.Write(ask{method: "GET", target: "/docs/?" + where}.head())
	held.next(t)
	for name, run := range map[string]script{"closed": func(*link, *call) {}, "reset": func(l *link, _ *call) { l.reset() }} {
		if r, _ := g.fetch(t, ask{method: "GET", target: "/docs/"}, run); r.status != 502 || !r.whole {
			t.Errorf("%s: %s %s", name, r, r.body)
		}
	}
	g.console.close()
	if r := g.send(t, ask{method: "GET", target: "/docs/"}); r.status != 502 || !r.whole {
		t.Errorf("nobody listens: %s %s", r, r.body)
	}
	where, _ = up.answer(fine)
	if r := g.send(t, post("/openai/v1/responses?"+where, `{"model":"m"}`).as(k)); r.status != 200 {
		t.Errorf("a model beside it: %s", r)
	}
}

func TestLargeUploadsForTheConsole(t *testing.T) {
	t.Parallel()
	body := bytes.Repeat([]byte("0123456789abcdef"), 8<<16)
	r, got := gate.fetch(t, ask{method: "POST", target: "/scim/v2/Bulk", body: body}, fine)
	if r.status != 200 || got.sum != sum(body) {
		t.Errorf("%s, %d of %d bytes", r, got.size, len(body))
	}
	// What is too much, or does not say how much it is, is refused in plain words: this is no request for a model.
	for head, status := range map[string]int{
		fmt.Sprintf("POST /scim/v2/Bulk HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n", 8<<20+1): 413,
		fmt.Sprintf("POST /scim/v2/Bulk HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n", 65<<20):  413,
		"POST /scim/v2/Bulk HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n":               411,
		"GET /healthz HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n":                           413,
	} {
		c := dial(t, gate.addr)
		c.Write([]byte(head))
		if r := read(c, ask{}); r.status != status || r.one("x-ix-reason") != "" {
			t.Errorf("%q: %s %v", head, r, r.fields)
		}
	}
}

// One connection carries a thousand answers, whatever their framing. A cut one closes it.
func TestConnectionIsReused(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	rng := rand.New(rand.NewSource(21))
	c := dial(t, gate.addr)
	br := bufio.NewReader(c)
	var body []byte
	var raw []byte
	where, _ := up.answer(func(l *link, _ *call) { l.say(string(raw)) })
	a := post("/anthropic/v1/messages?"+where, `{"model":"m","stream":true}`).as(k)
	for i := range 1000 {
		kind, framing := []string{"stream", "json"}[i%2], []string{"chunked", "length", "close"}[i%3]
		body = payload(rng, kind, rng.Intn(20_000))
		raw = framed(rng, kind, framing, body, 3000)
		c.Write(append(a.head(), a.body...))
		r := readFrom(br, a)
		if r.status != 200 || !r.whole || !bytes.Equal(r.body, body) || r.one("connection") != "" {
			t.Fatalf("answer %d, %s, %s: %s %v", i, kind, framing, r, r.fields)
		}
	}
	raw = []byte(streamHead + chunk(event(0)))
	c.Write(append(a.head(), a.body...))
	if r := readFrom(br, a); r.whole || r.end != "eof" && r.end != "reset" {
		t.Errorf("a cut answer: %s", r)
	}
}

// A second request sent before the first answer is over is not lost in silence: the connection ends after
// the first answer, and the client sends it again.
func TestImpatientClient(t *testing.T) {
	t.Parallel()
	where, _ := up.answer(func(l *link, _ *call) {
		l.say(streamHead + chunk(event(0)))
		time.Sleep(50 * time.Millisecond)
		l.say(chunk(lastEvent) + chunk(""))
	})
	a := post("/openai/v1/responses?"+where, `{"model":"m"}`).as(gate.key(t, nil))
	c := dial(t, gate.addr)
	c.Write(append(a.head(), a.body...))
	time.Sleep(20 * time.Millisecond)
	c.Write(append(a.head(), a.body...))
	br := bufio.NewReader(c)
	if r := readFrom(br, a); !r.whole || string(r.body) != event(0)+lastEvent {
		t.Errorf("the first answer: %s", r)
	}
	if r := readFrom(br, a); r.end != "eof" && r.end != "reset" {
		t.Errorf("then came %s", r)
	}
}

// A browser opens one connection and uses it for everything.
func TestOneConnectionForBothSides(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	c := dial(t, gate.addr)
	br := bufio.NewReader(c)
	for i := range 6 {
		if i%2 == 0 {
			where, _ := gate.console.answer(fine)
			c.Write(ask{method: "GET", target: "/docs/?" + where}.head())
			if r := readFrom(br, ask{}); r.status != 200 || r.one("x-ix-request-id") != "" {
				t.Fatal(r, r.fields)
			}
			continue
		}
		where, _ := up.answer(fine)
		a := post("/openai/v1/responses?"+where, `{"model":"m"}`).as(k)
		c.Write(append(a.head(), a.body...))
		r := readFrom(br, a)
		if r.status != http.StatusOK {
			t.Fatal(r)
		}
		gate.expect(t, r.one("x-ix-request-id"), "ok", "")
	}
	c.CloseWrite()
	if rest, _ := io.ReadAll(br); len(rest) > 0 {
		t.Errorf("after the last answer came %q", rest)
	}
}

// Nobody needs a key for the console, so a crowd there may not take the places of requests to models.
func TestCrowdAtTheConsole(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	stay := make(chan bool)
	where, s := g.console.answer(func(l *link, _ *call) { <-stay; l.say(plain("200 OK", "in")) })
	answers := make(chan *reply, 300)
	for i := range 300 {
		go func() {
			answers <- g.send(t, ask{method: "GET", target: "/docs/?" + where}.from(fmt.Sprintf("198.51.100.%d", i%200)))
		}()
		if i < 256 && i%40 == 39 {
			for range 40 {
				s.next(t)
			}
		}
	}
	for range 256 - 240 {
		s.next(t)
	}
	for range 300 - 256 {
		if r := <-answers; r.status != 503 || !strings.Contains(string(r.body), "console") || r.one("retry-after") != "1" {
			t.Fatalf("one too many got %s %s", r, r.body)
		}
	}
	model, _ := up.answer(kept(fine))
	if r := g.send(t, post("/cliproxy/v1/messages?"+model, `{"model":"m"}`).as(k)); r.status != 200 {
		t.Errorf("a request to a model got %s", r)
	}
	close(stay)
	for range 256 {
		if r := <-answers; r.status != 200 || string(r.body) != "in" {
			t.Fatalf("one of the crowd got %s", r)
		}
	}
	// Their places are free again.
	again, _ := g.console.answer(kept(fine))
	if r := g.send(t, ask{method: "GET", target: "/docs/?" + again}); r.status != 200 {
		t.Error(r)
	}
}
