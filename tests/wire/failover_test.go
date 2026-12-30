package wire

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"net"
	"os"
	"slices"
	"strings"
	"testing"
	"time"
)

// Another account, another provider, and when not.

// byAccount answers with the script of the account that the gateway has chosen.
func byAccount(scripts map[string]script) script {
	return func(l *link, c *call) {
		run := scripts[c.one("x-account")]
		if run == nil {
			run = says("500 Wrong", "x-wrong: "+c.one("x-account"))
		}
		run(l, c)
	}
}

// says is a provider's whole answer.
func says(status string, extra ...string) script {
	return answers(status, `{"said":"`+status+`"}`, extra...)
}

func answers(status, body string, extra ...string) script {
	return kept(func(l *link, _ *call) { l.say(plain(status, body, extra...)) })
}

// failures that prove the provider has not begun to work: what the journal says, and what the desk hears. With a
// place the account cannot be reached at all.
var harmless = map[string]struct {
	run     script
	status  int
	trouble string
	place   string
}{
	"401":            {says("401 Unauthorized"), 401, "refused", ""},
	"402":            {says("402 Payment Required"), 402, "unpaid", ""},
	"403":            {answers("403 Forbidden", `{"error":{"code":"invalid_api_key"}}`), 403, "refused", ""},
	"429":            {says("429 Too Many Requests", "Retry-After: 17"), 429, "limited 17", ""},
	"503":            {says("503 Service Unavailable"), 503, "overloaded 0", ""},
	"529":            {says("529 Overloaded"), 529, "overloaded 0", ""},
	"no_credential":  {nil, 0, "refused", "none"},
	"dns_failed":     {nil, 0, "away", "http://nowhere.invalid"},
	"connect_failed": {nil, 0, "away", fmt.Sprintf("http://127.0.0.1:%d", deadPort)},
}

// troubles is what the desk has heard about an account.
func (g *gateway) troubles(t *testing.T, account string) []string {
	t.Helper()
	var all string
	g.must(t, "GET", "/troubles", nil, &all)
	var out []string
	for _, l := range strings.Split(all, "\n") {
		if name, what, _ := strings.Cut(l, " "); name == account {
			out = append(out, what)
		}
	}
	return out
}

func TestAnotherAccountTakesOver(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	rng := rand.New(rand.NewSource(11))
	for name, c := range harmless {
		body := fmt.Sprintf(`{"model":"m","stream":true,"input":"%s"}`, strings.Repeat("х", rng.Intn(40_000)))
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			id := "over-" + strings.ReplaceAll(name, "_", "-")
			accounts := gate.provider(t, id, 2)
			if c.place != "" {
				gate.place(t, accounts[0], c.place)
			}
			where, s := up.answer(byAccount(map[string]script{
				accounts[0]: c.run,
				accounts[1]: func(l *link, _ *call) { l.say(streamHead + chunk(event(0)+lastEvent) + chunk("")) },
			}))
			r := gate.send(t, post("/"+id+"/v1/messages?"+where, body).as(k).with("X-Mine: 1", "anthropic-beta: a,b"))
			if r.status != 200 || !r.whole || string(r.body) != event(0)+lastEvent || r.one("retry-after") != "" {
				t.Fatalf("%s %q", r, r.body)
			}
			first := s.next(t)
			second := first
			if c.place == "" {
				second = s.next(t)
			}
			if first.sum != sum([]byte(body)) || second.sum != first.sum || second.target != first.target || second.method != first.method {
				t.Errorf("the second try differs: %+v, %+v", first, second)
			}
			// All but the account is the same, also our number of the request.
			for i, f := range first.fields {
				if g := second.fields[i]; f != g && f.name != "x-account" {
					t.Errorf("%v became %v", f, g)
				}
			}
			s.untouched(t)
			j := gate.expect(t, r.one("x-ix-request-id"), "ok", "")
			if j.Account != accounts[0] || j.AnsweredBy != accounts[1] || j.AnsweredModel != "m" || len(j.Attempts) != 1 {
				t.Fatalf("the journal says %+v", j)
			}
			if a := j.Attempts[0]; a.Account != accounts[0] || a.Status != c.status || (a.Status == 0) != (a.Why == name) || a.Us <= 0 {
				t.Errorf("the journal says of the first try %+v", a)
			}
			if got := gate.troubles(t, accounts[0]); !slices.Equal(got, []string{c.trouble}) {
				t.Errorf("the desk heard %q", got)
			}
		})
	}
}

// Whatever may already have cost money is not tried again.
func TestNoSecondTry(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	accounts := gate.provider(t, "once", 3)
	for name, run := range map[string]script{
		"400": says("400 Bad Request"), "403": answers("403 Forbidden", `{"error":{"message":"flagged by moderation"}}`), "404": says("404 Not Found"), "408": says("408 Request Timeout"), "413": says("413 Too Large"),
		"500": says("500 Oops"), "502": says("502 Bad Gateway"), "504": says("504 Gateway Timeout"), "520": says("520 Oops"),
		"not HTTP": func(l *link, _ *call) { l.say("NOPE\r\n\r\n") }, "end inside the head": func(l *link, _ *call) { l.say("HTTP/1.1 200 OK\r\nConte") },
		"closed without an answer": func(*link, *call) {}, "reset": func(l *link, _ *call) { l.reset() },
		"broken answer": func(l *link, _ *call) { l.say(streamHead + chunk(event(0))) },
		"error inside": func(l *link, _ *call) {
			l.say(streamHead + chunk("event: error\ndata: {\"type\":\"error\"}\n\n") + chunk(""))
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, s := up.answer(run)
			r := gate.send(t, post("/once/v1/messages?"+where, `{"model":"m"}`).as(k))
			if to := s.next(t).one("x-account"); to != accounts[0] {
				t.Errorf("it went to %s", to)
			}
			s.untouched(t)
			if j := gate.journal(t, r.one("x-ix-request-id")); j.Status != "failed" || len(j.Attempts) != 0 || j.AnsweredBy != "" {
				t.Errorf("the journal says %+v", j)
			}
		})
	}
	if heard := gate.troubles(t, accounts[0]); len(heard) > 0 {
		t.Errorf("the desk rests an account that works: %q", heard)
	}
}

// Answers that providers really give, each with its source.
func TestWhatAnErrorMeans(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("../vectors/provider-errors.json")
	if err != nil {
		t.Fatal(err)
	}
	var known struct {
		Answers []struct {
			What, Kind, Means, Body string
			Status                  int
			Headers                 map[string]string
		}
	}
	if err := json.Unmarshal(raw, &known); err != nil || len(known.Answers) < 87 {
		t.Fatal(len(known.Answers), err)
	}
	k := gate.key(t, nil)
	troubles := map[string][]string{"key": {"refused"}, "place": {"refused"}, "money": {"unpaid"}, "limit": {"limited"}, "away": {"overloaded"}, "missing": {"missing"}}
	for i, a := range known.Answers {
		t.Run(a.What, func(t *testing.T) {
			t.Parallel()
			id := fmt.Sprintf("means-%d", i)
			accounts := gate.provider(t, id, 2, a.Kind)
			var extra []string
			for name, value := range a.Headers {
				extra = append(extra, name+": "+value)
			}
			head, body, _ := strings.Cut(plain(fmt.Sprintf("%d Error", a.Status), a.Body, extra...), "\r\n\r\n")
			failing := kept(func(l *link, _ *call) {
				l.say(head + "\r\n\r\n")
				for _, piece := range []string{body[:len(body)/2], body[len(body)/2:]} {
					time.Sleep(time.Millisecond)
					l.say(piece)
				}
			})
			moves := a.Means != "request"
			ask := func(second script) (*reply, *scripted) {
				where, s := up.answer(byAccount(map[string]script{accounts[0]: failing, accounts[1]: second}))
				return gate.send(t, post("/"+id+"/v1/messages?"+where, `{"model":"m"}`).as(k)), s
			}
			same := func(r *reply) {
				t.Helper()
				if r.status != a.Status || !r.whole || string(r.body) != a.Body {
					t.Errorf("the client got %s %s", r, r.body)
				}
				for name, value := range a.Headers {
					if r.one(name) != value {
						t.Errorf("%s: %q instead of %q", name, r.one(name), value)
					}
				}
			}
			r, s := ask(kept(fine))
			if s.next(t); !moves {
				same(r)
				s.untouched(t)
			} else if r.status != 200 || s.next(t).one("x-account") != accounts[1] {
				t.Errorf("another account should have answered: %s", r)
			}
			j := gate.journal(t, r.one("x-ix-request-id"))
			if len(j.Attempts) > 1 || (len(j.Attempts) == 1) != moves || moves && (j.Attempts[0].Status != a.Status || j.Attempts[0].Account != accounts[0]) {
				t.Errorf("the journal says %+v", j)
			}
			want := troubles[a.Means]
			if heard := gate.troubles(t, accounts[0]); len(heard) != len(want) || len(want) > 0 && !strings.HasPrefix(heard[0], want[0]) {
				t.Errorf("the desk heard %q", heard)
			}
			// Nobody else is left: the client gets it as it came.
			r, _ = ask(failing)
			same(r)
		})
	}
}

// The words of an error are waited for, but not longer than it takes to read them.
func TestErrorsAreHeldBackBriefly(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	accounts := gate.provider(t, "held", 2)
	send := func(t *testing.T, run script) (*reply, *scripted) {
		where, s := up.answer(byAccount(map[string]script{accounts[0]: run, accounts[1]: kept(fine)}))
		return gate.send(t, post("/held/v1/messages?"+where, `{"model":"m"}`).as(k)), s
	}
	const chunked = "HTTP/1.1 400 Bad\r\nTransfer-Encoding: chunked\r\n\r\n"
	t.Run("a long one begins before it ends", func(t *testing.T) {
		t.Parallel()
		page := strings.Repeat("<p>no</p>", 1000)
		read := make(chan bool, 1)
		where, _ := up.answer(func(l *link, _ *call) {
			l.say(chunked + chunk(page))
			select {
			case <-read:
			case <-time.After(5 * time.Second):
				t.Error("it was held back to its end")
			}
			for range 10 {
				l.say(chunk(page))
			}
			l.say(chunk(""))
		})
		a := post("/held/v1/messages?"+where, `{"model":"m"}`).as(k)
		a.seen = func([]byte) {
			select {
			case read <- true:
			default:
			}
		}
		if r := gate.send(t, a); r.status != 400 || !r.whole || string(r.body) != strings.Repeat(page, 11) {
			t.Error(r)
		}
	})
	t.Run("one that breaks off breaks off", func(t *testing.T) {
		t.Parallel()
		r, _ := send(t, func(l *link, _ *call) { l.say(chunked + chunk(`{"error":`)) })
		if r.status != 400 || r.whole || string(r.body) != `{"error":` {
			t.Errorf("%s %q", r, r.body)
		}
		gate.expect(t, r.one("x-ix-request-id"), "failed", "provider_rejected")
	})
	t.Run("what was read before the break counts", func(t *testing.T) {
		t.Parallel()
		r, s := send(t, func(l *link, _ *call) {
			l.say("HTTP/1.1 429 Slow\r\nRetry-After: 3\r\nContent-Length: 50\r\n\r\nslow")
		})
		if s.next(t); r.status != 200 || s.next(t).one("x-account") != accounts[1] {
			t.Error(r)
		}
	})
	t.Run("one without a word", func(t *testing.T) {
		t.Parallel()
		if r, _ := send(t, kept(func(l *link, _ *call) { l.say(plain("429 Slow", "")) })); r.status != 200 {
			t.Error(r)
		}
		if r, _ := send(t, kept(func(l *link, _ *call) { l.say(plain("400 Bad", "")) })); r.status != 400 || !r.whole || len(r.body) != 0 {
			t.Errorf("%s %q", r, r.body)
		}
	})
	t.Run("the client does not wait for it", func(t *testing.T) {
		t.Parallel()
		gone := make(chan time.Time, 1)
		where, s := up.answer(func(l *link, _ *call) { l.say(chunked + chunk("{")); gone <- l.waitGone(5 * time.Second) })
		a := post("/held/v1/messages?"+where, `{"model":"m"}`).as(k)
		c := dial(t, gate.addr)
		c.Write(append(a.head(), a.body...))
		id := gate.number(t, s.next(t))
		time.Sleep(20 * time.Millisecond)
		left := time.Now()
		c.Close()
		if at := <-gone; at.IsZero() || at.Sub(left) > 500*time.Millisecond {
			t.Errorf("the provider was let go after %s", at.Sub(left))
		}
		gate.expect(t, id, "cancelled", "client_left")
	})
}

// OpenCode Go answers nothing without the number of a conversation, and only it gets one from us.
func TestNumberOfAConversation(t *testing.T) {
	t.Parallel()
	k, other := gate.key(t, nil), gate.key(t, nil)
	gate.provider(t, "go", 1, "opencode-go")
	number := func(k key, provider string, lines ...string) string {
		where, s := up.answer(kept(fine))
		gate.send(t, post("/"+provider+"/v1/chat/completions?"+where, `{"model":"m"}`).as(k).with(lines...))
		return s.next(t).one("x-opencode-session")
	}
	mine := number(k, "go")
	if !strings.HasPrefix(mine, "ses_") || len(mine) != 16 || strings.Contains(mine, k.id) || number(k, "go") != mine || number(other, "go") == mine {
		t.Errorf("a key's own number is %q", mine)
	}
	if got := number(k, "go", "x-session-id: abc"); got != "abc" {
		t.Errorf("the client's conversation became %q", got)
	}
	if got := number(k, "go", "x-opencode-session: ses_1", "x-session-id: abc"); got != "ses_1" {
		t.Errorf("the client's own number became %q", got)
	}
	if got := number(k, "groq"); got != "" {
		t.Errorf("another provider got %q", got)
	}
}

func TestWhenNobodyWorks(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	t.Run("the provider's last answer counts", func(t *testing.T) {
		accounts := gate.provider(t, "nobody-1", 3)
		gate.place(t, accounts[1], harmless["dns_failed"].place)
		where, s := up.answer(byAccount(map[string]script{accounts[0]: harmless["429"].run, accounts[2]: says("401 Unauthorized", "x-last: 1")}))
		r := gate.send(t, post("/nobody-1/v1/messages?"+where, `{"model":"m"}`).as(k))
		if r.status != 401 || string(r.body) != `{"said":"401 Unauthorized"}` || r.one("x-last") != "1" || r.one("x-ix-reason") != "" {
			t.Errorf("%s %s", r, r.body)
		}
		s.next(t)
		s.next(t)
		s.untouched(t)
		j := gate.expect(t, r.one("x-ix-request-id"), "failed", "provider_auth")
		if len(j.Attempts) != 2 || j.AnsweredBy != accounts[2] {
			t.Errorf("the journal says %+v", j)
		}
		if got := gate.troubles(t, accounts[2]); !slices.Equal(got, []string{"refused"}) {
			t.Errorf("the desk heard about the last one %q", got)
		}
	})
	t.Run("or ours", func(t *testing.T) {
		accounts := gate.provider(t, "nobody-2", 2)
		gate.place(t, accounts[1], harmless["connect_failed"].place)
		where, _ := up.answer(harmless["429"].run)
		gate.refused(t, gate.send(t, post("/nobody-2/v1/messages?"+where, `{"model":"m"}`).as(k)), 502, "provider_unreachable")
	})
}

// The first account refuses while the upload still runs. The next one must get every byte.
func TestLargeBodyForTheNextAccount(t *testing.T) {
	t.Parallel()
	accounts := gate.provider(t, "large", 2)
	where, s := up.answer(byAccount(map[string]script{accounts[0]: harmless["429"].run, accounts[1]: fine}))
	s.skipBody = func(c *call) bool { return c.one("x-account") == accounts[0] }
	body := `{"model":"m","input":"` + strings.Repeat("0123456789abcdef", 20<<16) + `"}`
	k := gate.key(t, nil)
	r := gate.send(t, post("/large/v1/responses?"+where, body).as(k))
	if s.next(t); r.status != 200 || s.next(t).sum != sum([]byte(body)) {
		t.Errorf("%s %s", r, clip(r.body))
	}
	// The same when nobody was there to take the first try.
	gate.place(t, accounts[0], harmless["connect_failed"].place)
	if r := gate.send(t, post("/large/v1/responses?"+where, body).as(k)); r.status != 200 || s.next(t).sum != sum([]byte(body)) {
		t.Errorf("%s %s", r, clip(r.body))
	}
}

func TestEndDuringTheSecondTry(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	accounts := gate.provider(t, "midway", 2)
	try := func(t *testing.T) (*net.TCPConn, ask, string, chan time.Time) {
		gone := make(chan time.Time, 1)
		where, s := up.answer(byAccount(map[string]script{
			accounts[0]: harmless["503"].run, accounts[1]: func(l *link, _ *call) { gone <- l.waitGone(5 * time.Second) },
		}))
		a := post("/midway/v1/messages?"+where, `{"model":"m"}`).as(k)
		c := dial(t, gate.addr)
		c.Write(append(a.head(), a.body...))
		s.next(t)
		id := gate.number(t, s.next(t))
		time.Sleep(20 * time.Millisecond)
		return c, a, id, gone
	}
	t.Run("the client leaves", func(t *testing.T) {
		t.Parallel()
		c, _, id, gone := try(t)
		left := time.Now()
		c.Close()
		if at := <-gone; at.IsZero() || at.Sub(left) > 500*time.Millisecond {
			t.Errorf("the provider was let go after %s", at.Sub(left))
		}
		if j := gate.expect(t, id, "cancelled", "client_left"); len(j.Attempts) != 1 {
			t.Errorf("the journal says %+v", j)
		}
	})
	t.Run("somebody stops it", func(t *testing.T) {
		t.Parallel()
		c, a, id, gone := try(t)
		gate.must(t, "POST", "/requests/"+id+"/stop", nil, nil)
		if r := read(c, a); r.whole {
			t.Error(r)
		}
		if (<-gone).IsZero() {
			t.Error("the provider goes on")
		}
		gate.expect(t, id, "cancelled", "stopped")
	})
}

// An alias goes from provider to provider, and each one reads its own name of the model in a body that is
// otherwise the client's.
func TestAliasOverTwoProviders(t *testing.T) {
	t.Parallel()
	one, two := gate.provider(t, "one", 1)[0], gate.provider(t, "two", 1)[0]
	gate.must(t, "PUT", "/aliases/fast", settings{"targets": []settings{{"provider": "one", "model": "gpt-6-mini"}, {"provider": "two", "model": "meta-llama/llama-4-maverick"}}}, nil)
	where, s := up.answer(byAccount(map[string]script{one: harmless["429"].run, two: fine}))
	body := `{ "stream" : true, "messages":[{"role":"user","content":"\"model\":\"fast\" Привет"}],  "model"	: %s , "x": 1.0e5}`
	r := gate.send(t, post("/v1/chat/completions?"+where, fmt.Sprintf(body, `"fast"`)).as(gate.key(t, nil)))
	if r.status != 200 {
		t.Fatalf("%s %s", r, r.body)
	}
	for _, model := range []string{`"gpt-6-mini"`, `"meta-llama/llama-4-maverick"`} {
		if c := s.next(t); c.sum != sum(fmt.Appendf(nil, body, model)) {
			t.Errorf("%s got another body of %d bytes", c.one("x-account"), c.size)
		}
	}
	j := gate.expect(t, r.one("x-ix-request-id"), "ok", "")
	if j.Asked != "fast" || j.Model != "gpt-6-mini" || j.Provider != "one" || j.AnsweredBy != two {
		t.Errorf("the journal says %+v", j)
	}
}

func TestModelListFromTheNextAccount(t *testing.T) {
	t.Parallel()
	accounts := gate.provider(t, "lists", 2)
	k := gate.key(t, settings{"models": []string{"lists/gpt-5.5"}})
	where, _ := up.answer(byAccount(map[string]script{accounts[0]: harmless["401"].run, accounts[1]: func(l *link, _ *call) { l.say(plain("200 OK", openAIList)) }}))
	r := gate.send(t, ask{method: "GET", target: "/lists/v1/models?" + where, secret: k.secret})
	if r.status != 200 || !strings.Contains(string(r.body), "gpt-5.5") || strings.Contains(string(r.body), "gpt-6") {
		t.Errorf("%s %s", r, r.body)
	}
	if j := gate.expect(t, r.one("x-ix-request-id"), "ok", ""); j.AnsweredBy != accounts[1] {
		t.Errorf("the journal says %+v", j)
	}
}
