package wire

import (
	"bufio"
	"bytes"
	"fmt"
	"math/rand"
	"net"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// What must arrive exactly as it was sent.

// claudeCode is what a nested agent of Claude Code sends, plus what a reverse proxy adds.
var claudeCode = []string{
	"Accept: application/json", "User-Agent: claude-cli/2.1.357 (external, cli)", "X-Claude-Code-Session-Id: 0194f0b6-0000-7000-8000-000000000000",
	"X-Stainless-Arch: arm64", "X-Stainless-Lang: js", "X-Stainless-OS: MacOS", "X-Stainless-Package-Version: 0.99.0",
	"X-Stainless-Retry-Count: 0", "X-Stainless-Runtime: node", "X-Stainless-Runtime-Version: v26.1.0", "X-Stainless-Timeout: 600",
	"anthropic-beta: claude-code-20250219,interleaved-thinking-2025-05-14,context-management-2025-06-27", "anthropic-dangerous-direct-browser-access: true",
	"anthropic-version: 2023-06-01", "x-app: cli", "X-Claude-Code-Agent-Id: a1", "X-Claude-Code-Parent-Agent-Id: a0", "accept-language: *",
	"Accept-Encoding: gzip, deflate, br, zstd", "Content-Type: application/json",
}

var fromProxy = []string{
	"X-Forwarded-For: 192.0.2.7", "X-Forwarded-Host: llm.example", "X-Forwarded-Port: 443", "X-Forwarded-Proto: https",
	"X-Forwarded-Server: edge", "X-Real-Ip: 192.0.2.7",
}

// fromBrowser is what a page adds when it calls an API.
var fromBrowser = []string{"Origin: https://app.example", "Referer: https://app.example/", "Sec-Fetch-Mode: cors", "sec-ch-ua: x"}

func TestClaudeCodeReachesItsProviderUnchanged(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	where, s := up.answer(fine)
	body := `{"model":"claude-opus-5-6","stream":true,"messages":[{"role":"user","content":"Привет 👋🏽"}]}`
	a := post("/cliproxy/v1/messages?beta=true&"+where, body).as(k)
	a.fields = append(append([]string{"x-ix-project: " + gate.project, "Cookie: a=1", "OpenAI-Organization: org"}, claudeCode...), slices.Concat(fromProxy, fromBrowser)...)
	r := gate.send(t, a)
	got := s.next(t)
	if r.status != 200 || got.method != "POST" || got.target != "/v1/messages?beta=true&"+where || got.sum != sum([]byte(body)) {
		t.Fatalf("%s; the provider got %s %s, body as sent: %v", r, got.method, got.target, got.sum == sum([]byte(body)))
	}
	// Behind what the client offered stands our word that nothing is to be compressed.
	want := append(append([]string(nil), claudeCode...), "accept-encoding: gzip;q=0, deflate;q=0, br;q=0, zstd;q=0", "x-account: acc_cliproxy")
	var lines []string
	for _, f := range got.fields {
		// The HTTP library writes these two itself.
		if !strings.EqualFold(f.name, "host") && !strings.EqualFold(f.name, "content-length") && !strings.EqualFold(f.name, "connection") {
			lines = append(lines, f.name+": "+f.value)
		}
	}
	if !slices.Equal(lines, want) {
		t.Errorf("the provider got the header fields\n  %s\nand not\n  %s", strings.Join(lines, "\n  "), strings.Join(want, "\n  "))
	}
	if j := gate.expect(t, r.one("x-ix-request-id"), "ok", ""); j.Model != "claude-opus-5-6" || j.Provider != "cliproxy" || j.Key.ID != k.id || j.Client != "claude-cli/2.1.357" {
		t.Errorf("the journal says %+v", j)
	}
}

func TestOtherProvidersAreAskedForPlainText(t *testing.T) {
	t.Parallel()
	where, s := up.answer(fine)
	gate.send(t, post("/openrouter/v1/chat/completions?"+where, `{"model":"m"}`).with("Accept-Encoding: gzip, br").as(gate.key(t, nil)))
	got := s.next(t)
	if e := got.get("accept-encoding"); !slices.Equal(e, []string{"identity"}) {
		t.Errorf("accept-encoding is %q", e)
	}
	if got.target != "/api/v1/chat/completions?"+where {
		t.Errorf("the provider was asked for %s", got.target)
	}
}

// The HTTP library used to add a User-Agent of its own.
func TestNothingIsInvented(t *testing.T) {
	t.Parallel()
	where, s := up.answer(fine)
	a := ask{method: "GET", target: "/openai/v1/models?" + where, secret: gate.key(t, nil).secret}
	gate.send(t, a)
	var names []string
	for _, f := range s.next(t).fields {
		names = append(names, strings.ToLower(f.name))
	}
	slices.Sort(names)
	if want := []string{"accept-encoding", "connection", "host", "x-account"}; !slices.Equal(names, want) {
		t.Errorf("the provider got the fields %q", names)
	}
}

func TestFieldsNamedByConnectionEndHere(t *testing.T) {
	t.Parallel()
	where, s := up.answer(fine)
	gate.send(t, post("/openai/v1/responses?"+where, `{"model":"m"}`).as(gate.key(t, nil)).with("Connection: keep-alive, X-Hop", "X-Hop: 1", "X-Stays: a\tb", "x-stays:", "TE: trailers"))
	got := s.next(t)
	if len(got.get("x-hop")) > 0 || len(got.get("te")) > 0 {
		t.Errorf("a field of one connection reached the provider: %v", got.fields)
	}
	if stays := got.get("x-stays"); !slices.Equal(stays, []string{"a\tb", ""}) {
		t.Errorf("x-stays became %q", stays)
	}
}

func TestAnswerHeaderFields(t *testing.T) {
	t.Parallel()
	where, _ := up.answer(func(l *link, _ *call) {
		l.say(plain("200 Fine By Me", "{}", "Date: Mon, 01 Jan 2024 00:00:00 GMT", "request-id: req_1", "retry-after: 3", "X-Twice: 1", "x-twice: 2",
			"X-Utf8: Привет", "Set-Cookie: a=1", "Server: up", "Via: 1.1 google", "Alt-Svc: h3", "Strict-Transport-Security: max-age=1",
			"Access-Control-Allow-Origin: *", "WWW-Authenticate: Bearer", "Keep-Alive: timeout=5", "Clear-Site-Data: \"*\"", "NEL: {}", "Report-To: {}",
			"Reporting-Endpoints: a=\"https://b\"", "Set-Cookie2: a=1"))
	})
	r := gate.send(t, post("/anthropic/v1/messages?"+where, `{"model":"m"}`).as(gate.key(t, nil)))
	for name, want := range map[string]string{
		"date": "Mon, 01 Jan 2024 00:00:00 GMT", "request-id": "req_1", "retry-after": "3", "x-twice": "1, 2", "x-utf8": "Привет", "content-type": "application/json",
		"set-cookie": "", "server": "", "via": "", "alt-svc": "", "strict-transport-security": "", "access-control-allow-origin": "",
		"www-authenticate": "", "keep-alive": "", "clear-site-data": "", "nel": "", "report-to": "", "reporting-endpoints": "", "set-cookie2": "",
	} {
		if got := r.one(name); got != want {
			t.Errorf("%s is %q, not %q", name, got, want)
		}
	}
	if j := gate.journal(t, r.one("x-ix-request-id")); j.ProviderRequestID != "req_1" {
		t.Errorf("the journal knows the provider's number as %q", j.ProviderRequestID)
	}
}

// Bodies

var kinds = map[string]string{"stream": "text/event-stream; charset=utf-8", "json": "application/json", "binary": "application/octet-stream"}

// payload draws a body of about n bytes. Binary ones are full of things that look like chunk framing.
func payload(rng *rand.Rand, kind string, n int) []byte {
	words := []string{"Привет", "token", "👋🏽", "naïve", `\n`, `{\"a\":1}`, "日本語", " ", "\u2028", "data:", "0", "usage"}
	var b bytes.Buffer
	switch kind {
	case "stream":
		for i := 0; b.Len() < n; i++ {
			fmt.Fprintf(&b, "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"%s\"}}\n\n", words[rng.Intn(len(words))])
		}
		b.WriteString(lastEvent)
	case "json":
		b.WriteString(`{"id":"msg_1","content":[{"type":"text","text":"`)
		for b.Len() < n {
			b.WriteString(words[rng.Intn(len(words))])
		}
		b.WriteString(`"}],"usage":{"input_tokens":5,"output_tokens":7}}`)
	default:
		raw := make([]byte, n)
		rng.Read(raw)
		for i := 0; i+7 < n; i += 97 {
			copy(raw[i:], "\r\n0\r\n\r\n")
		}
		return raw
	}
	return b.Bytes()
}

// framed is a whole answer. Chunk sizes are legal but as strange as the grammar allows.
func framed(rng *rand.Rand, kind, framing string, body []byte, most int) []byte {
	head := "HTTP/1.1 200 OK\r\nContent-Type: " + kinds[kind] + "\r\n"
	switch framing {
	case "length":
		return append(fmt.Appendf(nil, "%sContent-Length: %d\r\n\r\n", head, len(body)), body...)
	case "close":
		return append([]byte(head+"Connection: close\r\n\r\n"), body...)
	}
	b := bytes.NewBufferString(head + "Transfer-Encoding: chunked\r\n\r\n")
	for len(body) > 0 {
		n := min(1+rng.Intn(most), len(body))
		fmt.Fprintf(b, []string{"%x\r\n", "%X\r\n", "000%x\r\n", "%x;ext=1\r\n", "%x; name=\"v;x\"\r\n"}[rng.Intn(5)], n)
		b.Write(body[:n])
		b.WriteString("\r\n")
		body = body[n:]
	}
	b.WriteString([]string{"0\r\n\r\n", "0\r\nX-Trailer: t\r\n\r\n"}[rng.Intn(2)])
	return b.Bytes()
}

// torn sends raw in pieces, each its own packet. Unless raw ends with its connection, the next request comes
// over the same one, so an answer that was not read to its very end spoils that.
func torn(raw []byte, cuts []int) script {
	return func(l *link, _ *call) {
		l.keep = !bytes.Contains(raw, []byte("Connection: close"))
		from := 0
		for _, to := range append(slices.Clone(cuts), len(raw)) {
			if to <= from {
				continue
			}
			if l.say(string(raw[from:to])) != nil {
				return
			}
			if from = to; to < len(raw) {
				time.Sleep(500 * time.Microsecond)
			}
		}
	}
}

func TestAnswersPassByteForByte(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	rng := rand.New(rand.NewSource(7))
	check := func(name string, body, raw []byte, cuts []int) {
		where, _ := up.answer(torn(raw, cuts))
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			r := gate.send(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k))
			if r.status != 200 || !r.whole || !bytes.Equal(r.body, body) {
				t.Errorf("%s, %d bytes sent, equal: %v", r, len(body), bytes.Equal(r.body, body))
			}
		})
	}
	for kind := range kinds {
		for _, framing := range []string{"chunked", "length", "close"} {
			if kind == "binary" && framing == "close" {
				continue // nothing could tell whether such an answer is whole, so it has no clean end
			}
			for _, n := range []int{0, 1, 1000, 16_383, 16_384, 16_385, 1 << 20, 8 << 20} {
				body := payload(rng, kind, n)
				raw := framed(rng, kind, framing, body, []int{37, 5000, 200_000}[rng.Intn(3)])
				var cuts []int
				for range 12 {
					cuts = append(cuts, rng.Intn(len(raw)))
				}
				slices.Sort(cuts)
				check(fmt.Sprintf("%s/%s/%d", kind, framing, n), body, raw, cuts)
			}
		}
	}
	// A small answer cut once, at every possible place: inside the head, a chunk size, a character.
	for _, framing := range []string{"chunked", "length", "close"} {
		body := payload(rng, "stream", 200)
		raw := framed(rng, "stream", framing, body, 40)
		for at := 1; at < len(raw); at += 1 + rng.Intn(3) {
			check(fmt.Sprintf("cut/%s/%d", framing, at), body, raw, []int{at})
		}
	}
}

func TestRequestBodiesPassByteForByte(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	rng := rand.New(rand.NewSource(9))
	for _, n := range []int{0, 1024, 1 << 20, 32 << 20} {
		body := append([]byte(`{"model":"m","input":"`), bytes.ReplaceAll(payload(rng, "json", n), []byte(`"`), []byte("'"))...)
		body = append(bytes.ReplaceAll(body, []byte(`\`), []byte("/")), `"}`...)
		for _, chunked := range []bool{false, true} {
			t.Run(fmt.Sprintf("%d/chunked=%v", n, chunked), func(t *testing.T) {
				where, s := up.answer(fine)
				a := post("/openai/v1/responses?"+where, string(body)).as(k)
				a.chunked = chunked
				r := gate.send(t, a)
				if r.status != 200 {
					t.Fatalf("%s %s", r, clip(r.body))
				}
				if got := s.next(t); got.sum != sum(body) || got.framing != "length" {
					t.Errorf("the provider got %d of %d bytes, framed by %s", got.size, len(body), got.framing)
				}
			})
		}
	}
}

// curl and some SDKs wait for permission before they send a large body.
func TestExpectContinue(t *testing.T) {
	t.Parallel()
	where, s := up.answer(fine)
	a := post("/openai/v1/responses?"+where, `{"model":"m"}`).as(gate.key(t, nil)).with("Expect: 100-continue")
	c := dial(t, gate.addr)
	c.Write(a.head())
	br := bufio.NewReader(c)
	if raw, err := readHead(br); err != nil || !strings.HasPrefix(string(raw), "HTTP/1.1 100 ") {
		t.Fatalf("instead of permission came %q, %v", raw, err)
	}
	c.Write(a.body)
	if r := readFrom(br, a); r.status != 200 {
		t.Error(r)
	}
	if e := s.next(t).get("expect"); len(e) > 0 {
		t.Errorf("the provider was asked for permission too: %q", e)
	}
}

func TestImageEditWithTheModelLast(t *testing.T) {
	t.Parallel()
	where, s := up.answer(fine)
	image := payload(rand.New(rand.NewSource(3)), "binary", 3<<20)
	var b bytes.Buffer
	b.WriteString("--XX\r\nContent-Disposition: form-data; name=\"image\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\n")
	b.Write(image)
	b.WriteString("\r\n--XX\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\ngpt-image-2\r\n--XX--\r\n")
	a := ask{method: "POST", target: "/openai/v1/images/edits?" + where, body: b.Bytes(), fields: []string{"Content-Type: multipart/form-data; boundary=XX"}}
	r := gate.send(t, a.as(gate.key(t, nil)))
	if r.status != 200 || s.next(t).sum != sum(b.Bytes()) {
		t.Fatalf("%s %s", r, clip(r.body))
	}
	if j := gate.journal(t, r.one("x-ix-request-id")); j.Model != "gpt-image-2" {
		t.Errorf("the journal says the model was %q", j.Model)
	}
}

func TestThirtyMegabyteImageAnswers(t *testing.T) {
	t.Parallel()
	image := strings.Repeat("iVBORw0KGgoAAAANSUhEUg", (30<<20)/22)
	k := gate.key(t, nil)
	for name, answer := range map[string]string{
		"json":   plain("200 OK", `{"data":[{"b64_json":"`+image+`"}]}`),
		"stream": streamHead + chunk("event: image_generation.completed\ndata: {\"b64_json\":\""+image+"\"}\n\n"+lastEvent) + chunk(""),
	} {
		where, _ := up.answer(func(l *link, _ *call) { l.say(answer) })
		r := gate.send(t, post("/openai/v1/images/generations?"+where, `{"model":"gpt-image-2"}`).as(k))
		if r.status != 200 || !r.whole || !bytes.Contains(r.body, []byte(image)) {
			t.Errorf("%s: %s", name, r)
		}
	}
}

// The provider sends nothing more until the client has seen the last piece, so a gateway that kept
// anything back to send it with the next event would wait for ever.
func TestSmallEventsArriveAtOnce(t *testing.T) {
	t.Parallel()
	events := []string{"event: ping\ndata: {\"type\":\"ping\"}\n\n", ": keep-alive\n\n", "event: keepalive\ndata: {}\n\n", "\n"}
	arrived := make(chan struct{}, 1)
	where, _ := up.answer(func(l *link, _ *call) {
		l.say(streamHead)
		for _, e := range events {
			l.say(chunk(e))
			select {
			case <-arrived:
			case <-time.After(10 * time.Second):
				t.Errorf("%q is held back", e)
				return
			}
		}
		l.say(chunk(lastEvent) + chunk(""))
	})
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(gate.key(t, nil))
	seen, next := "", 0
	a.seen = func(b []byte) {
		seen += string(b)
		if next < len(events) && strings.HasSuffix(seen, events[next]) {
			next++
			arrived <- struct{}{}
		}
	}
	if r := gate.send(t, a); !r.whole || seen != strings.Join(events, "")+lastEvent {
		t.Errorf("%s: %q", r, seen)
	}
}

// The gateway asks a provider for more only when the client has read what is there. Eight clients read in fits and
// starts, far more than the system keeps between them and us, and each gets everything: nobody is forgotten after a pause.
func TestReadersThatPause(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	var body strings.Builder
	for i := 0; body.Len() < 16<<20; i++ {
		body.WriteString(event(i))
	}
	want := sum([]byte(body.String()))
	where, _ := up.answer(func(l *link, _ *call) {
		l.say(streamHead)
		for rest := body.String(); rest != ""; {
			n := min(len(rest), 60_000)
			if l.say(chunk(rest[:n])) != nil {
				return
			}
			rest = rest[n:]
		}
		l.say(chunk(""))
	})
	var wg sync.WaitGroup
	for i := range 8 {
		wg.Go(func() {
			rng := rand.New(rand.NewSource(int64(i)))
			c := dial(t, g.addr)
			c.SetReadBuffer(64 << 10)
			c.SetDeadline(time.Now().Add(20 * time.Second))
			a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
			c.Write(append(a.head(), a.body...))
			r := readFrom(bufio.NewReaderSize(&fitful{c, rng, 0}, 64<<10), a)
			if r.status != 200 || !r.whole || sum(r.body) != want {
				t.Errorf("client %d got %s, not %d bytes", i, r, body.Len())
			}
		})
	}
	wg.Wait()
}

// fitful reads a while and then rests.
type fitful struct {
	c    net.Conn
	rng  *rand.Rand
	left int
}

func (f *fitful) Read(b []byte) (int, error) {
	if f.left <= 0 {
		time.Sleep(time.Duration(f.rng.Intn(100)) * time.Millisecond)
		f.left = 20_000 + f.rng.Intn(3_000_000)
	}
	n, err := f.c.Read(b)
	f.left -= n
	return n, err
}
