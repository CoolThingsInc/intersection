package wire

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// What the gateway answers by itself.

var numbered = regexp.MustCompile(`^ixr_[0-9A-HJKMNP-TV-Z]{26}$`)

// refused checks everything that every refusal has in common and returns its record.
func (g *gateway) refused(t testing.TB, r *reply, status int, reason string) record {
	t.Helper()
	id := r.one("x-ix-request-id")
	switch {
	case r.status != status, r.one("x-ix-reason") != reason:
		t.Fatalf("%s says %q, not %d %s: %s", r, r.one("x-ix-reason"), status, reason, clip(r.body))
	case !numbered.MatchString(id), r.one("x-request-id") != id:
		t.Errorf("the numbers are %q and %q", id, r.one("x-request-id"))
	case r.one("cache-control") != "no-store", r.one("content-type") != "application/json", !r.whole:
		t.Errorf("%s with %v", r, r.fields)
	case !json.Valid(r.body), !strings.Contains(string(r.body), id):
		t.Errorf("the body does not lead to the request: %s", r.body)
	case strings.Contains(string(r.body), "127.0.0.1"):
		t.Errorf("the client sees our insides: %v %s", r.fields, r.body)
	}
	again := slices.Contains([]string{"busy", "provider_unreachable", "provider_timeout"}, reason)
	if stop := r.one("x-should-retry"); again == (stop == "false") {
		t.Errorf("%s has x-should-retry %q", reason, stop)
	}
	return g.expect(t, id, "failed", reason)
}

// A body may stop anywhere. The reader looks at it in blocks, so every length around several of them is tried.
func TestBodyThatStopsInsideAString(t *testing.T) {
	g := own(t)
	k := g.key(t, nil)
	where, _ := up.answer(kept(fine))
	for _, head := range []string{`{"model":"m","a":"`, `{"a":"`, `{"model":"`} {
		for n := range 700 {
			if r := g.send(t, post("/cliproxy/v1/messages?"+where, head+strings.Repeat("x", n)).as(k)); r.status != 200 && r.status != 400 {
				t.Fatalf("%s and %d more: %s %s", head, n, r, r.body)
			}
		}
	}
}

func TestCredentials(t *testing.T) {
	t.Parallel()
	k, other := gate.key(t, nil), gate.key(t, nil)
	for name, lines := range map[string][]string{
		"bearer":         {"Authorization: Bearer " + k.secret},
		"x-api-key":      {"X-Api-Key: " + k.secret},
		"x-goog-api-key": {"x-goog-api-key: " + k.secret},
		"api-key":        {"api-key: " + k.secret},
		"twice the same": {"Authorization: Bearer " + k.secret, "x-api-key: " + k.secret},
		"with a login":   {"Authorization: Bearer sk-ant-oat01-somebody-elses", "x-api-key: " + k.secret},
	} {
		where, s := up.answer(fine)
		r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).with(lines...))
		if r.status != 200 {
			t.Errorf("%s: %s %s", name, r, r.body)
			continue
		}
		if got := s.next(t); strings.Contains(fmt.Sprint(got.target, got.fields), "sk-") {
			t.Errorf("%s: a secret reached the provider: %s %v", name, got.target, got.fields)
		}
	}
	where, s := up.answer(fine)
	r := gate.send(t, post("/gemini/v1beta/models/gemini-3-pro:generateContent?key="+k.secret+"&"+where, `{}`))
	if r.status != 200 {
		t.Errorf("a key in the query: %s %s", r, r.body)
	} else if got := s.next(t); got.target != "/v1beta/models/gemini-3-pro:generateContent?"+where {
		t.Errorf("a key in the query: the provider was asked for %s", got.target)
	}
	a := post("/cliproxy/v1/messages", `{"model":"m"}`)
	gate.refused(t, gate.send(t, a), 401, "key_required")
	gate.refused(t, gate.send(t, a.with("Authorization: Bearer sk-ant-oat01-somebody-elses")), 401, "key_required")
	gate.refused(t, gate.send(t, a.with("Authorization: Bearer "+k.secret, "x-api-key: "+other.secret)), 401, "ambiguous_key")
}

func TestRefusals(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	off := gate.key(t, settings{"enabled": false})
	few := gate.key(t, settings{"models": []string{"openai/gpt-5.5"}})
	unknown := key{secret: "sk-ix-0123456789abcdefghijklmnopqrstuvwxyzABCDEFG"}
	where, s := up.answer(fine)
	target := "/openai/v1/responses?" + where
	good := `{"model":"gpt-5.5"}`
	for name, c := range map[string]struct {
		ask    ask
		status int
		reason string
	}{
		"unknown path":         {post("/openai/v1/files?"+where, good).as(k), 404, "path_not_found"},
		"unknown provider":     {post("/nobody/v1/responses?"+where, good).as(k), 404, "path_not_found"},
		"climbing path":        {post("/openai/v1/../admin?"+where, good).as(k), 404, "path_not_found"},
		"escaped slash":        {post("/openai/v1%2Fresponses?"+where, good).as(k), 404, "path_not_found"},
		"wrong method":         {ask{method: "GET", target: target, secret: k.secret}, 404, "path_not_found"},
		"unknown key":          {post(target, good).as(unknown), 401, "key_not_found"},
		"key switched off":     {post(target, good).as(off), 403, "key_inactive"},
		"foreign project":      {post(target, good).as(k).with("x-ix-project: nobody"), 403, "project_not_found"},
		"no model":             {post(target, `{"input":"x"}`).as(k), 400, "model_unreadable"},
		"not JSON":             {post(target, `hello`).as(few), 400, "model_unreadable"},
		"model not allowed":    {post(target, `{"model":"gpt-6"}`).as(few), 403, "model_blocked"},
		"in the background":    {post(target, `{"model":"gpt-5.5","stream":true,"background":true}`).as(k), 400, "background_unsupported"},
		"in the background, 1": {post(target, `{"model":"gpt-5.5","background":1}`).as(k), 400, "background_unsupported"},
		"deferred":             {post(target, `{"model":"gpt-5.5","deferred":true}`).as(k), 400, "background_unsupported"},
		"behind the project":   {post(target, `{"model":"gpt-5.5","background":true}`).as(k).with("x-ix-project: nobody"), 403, "project_not_found"},
		"before the model":     {post(target, `{"model":"gpt-6","background":true}`).as(few), 400, "background_unsupported"},
		"socket without a key": {ask{method: "GET", target: target, fields: []string{"Connection: Upgrade", "Upgrade: websocket"}}, 426, "websocket_not_supported"},
		"socket elsewhere":     {ask{method: "GET", target: "/openai/v1/files", fields: []string{"Upgrade: websocket"}}, 404, "path_not_found"},
	} {
		t.Run(name, func(t *testing.T) { gate.refused(t, gate.send(t, c.ask), c.status, c.reason) })
	}
	// The journal knows whom a refusal concerned.
	if j := gate.refused(t, gate.send(t, post(target, good).as(off)), 403, "key_inactive"); j.Key.ID != off.id || j.Provider != "openai" {
		t.Errorf("the journal says %+v", j)
	}
	if r := gate.send(t, post(target, good).as(few)); r.status != 200 {
		t.Errorf("an allowed model: %s %s", r, r.body)
	}
	s.next(t)
	s.untouched(t)
}

// Codex opens a WebSocket first. 426 sends it to plain requests, on the same connection if it likes.
func TestCodexFallsBackFromWebSocket(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	where, _ := up.answer(fine)
	target := "/openai/v1/responses?" + where
	r := gate.send(t, ask{method: "GET", target: target, secret: k.secret, fields: []string{
		"Connection: Upgrade", "Upgrade: websocket", "Sec-WebSocket-Version: 13", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "User-Agent: codex_cli_rs/0.165.0",
	}})
	gate.refused(t, r, 426, "websocket_not_supported")
	if r := gate.send(t, post(target, `{"model":"gpt-5.5","stream":true}`).as(k)); r.status != 200 {
		t.Error(r)
	}
}

// Only a 400 with this code makes Codex show the text at once.
func TestCodexSeesRefusalsAsInvalidPrompt(t *testing.T) {
	t.Parallel()
	r := gate.send(t, post("/openai/v1/responses", `{"model":"gpt-6"}`).as(gate.key(t, settings{"models": []string{}})).with("User-Agent: codex_cli_rs/0.165.0"))
	gate.refused(t, r, 400, "model_blocked")
	if !strings.Contains(string(r.body), `"code":"invalid_prompt"`) {
		t.Errorf("%s", r.body)
	}
}

func TestEveryDialectHasItsEnvelope(t *testing.T) {
	t.Parallel()
	for target, mark := range map[string]string{
		"/cliproxy/v1/messages":                          `"error_code":"key_required"`,
		"/openai/v1/chat/completions":                    `"code":"key_required"`,
		"/gemini/v1beta/models/gemini-3:generateContent": `"reason":"key_required"`,
	} {
		if r := gate.send(t, post(target, `{"model":"m"}`)); !strings.Contains(string(r.body), mark) {
			t.Errorf("%s: %s", target, r.body)
		}
	}
}

func TestExhaustedLimit(t *testing.T) {
	t.Parallel()
	k := gate.key(t, settings{"limits": []any{settings{"unit": "tokens", "amount": 1, "period": "month"}}})
	where, s := up.answer(func(l *link, _ *call) {
		l.say(plain("200 OK", `{"id":"r","object":"response","status":"completed","model":"gpt-5.5","usage":{"input_tokens":5,"input_tokens_details":{"cached_tokens":0},"output_tokens":7,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":12}}`))
	})
	a := post("/openai/v1/responses?"+where, `{"model":"gpt-5.5"}`).as(k)
	first := gate.send(t, a)
	gate.expect(t, first.one("x-ix-request-id"), "ok", "")
	gate.refused(t, gate.send(t, a), 402, "token_limited")
	s.next(t)
	s.untouched(t)
	// A list of models costs nothing and still answers.
	list, _ := up.answer(func(l *link, _ *call) { l.say(plain("200 OK", `{"object":"list","data":[]}`)) })
	if r := gate.send(t, ask{method: "GET", target: "/openai/v1/models?" + list, secret: k.secret}); r.status != 200 {
		t.Errorf("a model list with a spent limit: %s", r)
	}
}

// A program waits as long as this says and goes on by itself.
func TestLimitOfAMinute(t *testing.T) {
	t.Parallel()
	k := gate.key(t, settings{"limits": []any{settings{"unit": "requests", "amount": 1, "period": "minute"}}})
	where, s := up.answer(fine)
	a := post("/openai/v1/responses?"+where, `{"model":"gpt-5.5"}`).as(k)
	first := gate.send(t, a)
	gate.expect(t, first.one("x-ix-request-id"), "ok", "")
	s.next(t)
	r := gate.send(t, a)
	if r.status != 429 || r.one("x-ix-reason") != "rate_limited" || r.one("retry-after") != "30" || r.one("x-should-retry") != "" {
		t.Errorf("%s retry-after=%q x-should-retry=%q %s", r, r.one("retry-after"), r.one("x-should-retry"), r.body)
	}
	s.untouched(t)
}

func TestBodyTooLarge(t *testing.T) {
	t.Parallel()
	const most = 64 << 20
	k := gate.key(t, nil)
	where, s := up.answer(fine)
	big := func(a ask) *reply {
		c := dial(t, gate.addr)
		a.fields = append(a.fields, fmt.Sprintf("Content-Length: %d", most+1))
		a.method = "PUT" // keeps head() from adding a length of its own
		c.Write([]byte(strings.Replace(string(a.head()), "PUT ", "POST ", 1)))
		// The client keeps sending, as most do, and must see the answer all the same.
		go func() {
			for range 64 {
				if _, err := c.Write(make([]byte, 64<<10)); err != nil {
					return
				}
				time.Sleep(time.Millisecond)
			}
		}()
		return read(c, a)
	}
	a := post("/openai/v1/responses?"+where, "")
	if j := gate.refused(t, big(a.as(k)), 413, "body_too_large"); j.Key.ID != k.id {
		t.Errorf("the journal says %+v", j)
	}
	// What is wrong with the key or the project is said before anything about the body.
	gate.refused(t, big(a), 401, "key_required")
	gate.refused(t, big(a.as(k).with("x-ix-project: nobody")), 403, "project_not_found")
	gate.refused(t, big(post("/openai/v1/nothing", "").as(k)), 404, "path_not_found")
	// Without a length the limit is met on the way.
	c := dial(t, gate.addr)
	a = a.as(k)
	a.chunked = true
	c.Write(a.head())
	go func() {
		piece := chunked(make([]byte, 1<<20), 1<<20)
		piece = piece[:len(piece)-len("0\r\n\r\n")]
		for range 70 {
			if _, err := c.Write(piece); err != nil {
				return
			}
		}
	}()
	gate.refused(t, read(c, a), 413, "body_too_large")
	s.untouched(t)
}

func TestHeadLimits(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	where, s := up.answer(fine)
	many := func(n int) ask {
		a := post("/openai/v1/responses?"+where, `{"model":"m"}`).as(k)
		for len(a.fields)+3 < n { // host, key and length are the other three
			a = a.with(fmt.Sprintf("X-F%d: v", len(a.fields)))
		}
		return a
	}
	sized := func(n int) ask {
		a := many(0)
		return a.with("X-Big: " + strings.Repeat("a", n-len(a.with("X-Big: ").head())))
	}
	for name, c := range map[string]struct {
		ask    ask
		status int
	}{
		"64 fields": {many(64), 200}, "65 fields": {many(65), 431},
		"32 KB": {sized(32_768), 200}, "one byte more": {sized(32_769), 431},
	} {
		if r := gate.send(t, c.ask); r.status != c.status {
			t.Errorf("%s: %s", name, r)
		} else if r.status == 200 {
			s.next(t)
		}
	}
	s.untouched(t)
}

func TestWhatIsNotHTTP(t *testing.T) {
	t.Parallel()
	for _, raw := range []string{"hello there\r\n\r\n", "\x16\x03\x01\x02\x00\x01\x00\x01\xfc\x03\x03\r\n\r\n", "CONNECT a:443 HTTP/1.1\r\nHost: a:443\r\n\r\n", "GET / HTTP/1.1\r\n\r\n"} {
		c := dial(t, gate.addr)
		c.Write([]byte(raw))
		if r := read(c, ask{}); r.status != 400 && r.status != 501 {
			t.Errorf("%q got %s", raw, r)
		}
	}
}

func TestHealth(t *testing.T) {
	t.Parallel()
	c := dial(t, gate.addr)
	br := bufio.NewReader(c)
	for range 3 { // on one connection, as a reverse proxy asks
		c.Write(ask{method: "GET", target: "/healthz"}.head())
		if r := readFrom(br, ask{}); r.status != http.StatusOK || string(r.body) != "ok" {
			t.Fatalf("%s %q", r, r.body)
		}
	}
}
