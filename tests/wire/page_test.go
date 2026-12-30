package wire

import (
	"strings"
	"testing"
)

// The console lives at the same address as the providers, so nothing that a provider says may become a page there.

func TestBrowserOpensNoProvider(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	where, s := up.answer(fine)
	asks := []ask{
		{method: "GET", target: "/gemini/v1beta/models?key=" + k.secret + "&" + where},
		{method: "GET", target: "/openai/v1/models?key=" + k.secret + "&" + where},
		{method: "GET", target: "/v1/models?key=" + k.secret},
		// A form on any page in the world can send this one.
		{method: "POST", target: "/gemini/v1beta/models/m:generateContent?key=" + k.secret + "&" + where, body: []byte("a=1"), fields: []string{"Content-Type: text/plain"}},
	}
	page := []string{"Sec-Fetch-Dest: document", "Sec-Fetch-Mode: navigate", "Sec-Fetch-Site: cross-site"}
	for _, said := range [][]string{
		page,
		{"Sec-Fetch-Dest: iframe", "Sec-Fetch-Mode: navigate"},
		{"sec-fetch-mode: navigate"},
		{"Sec-Fetch-Dest: script", "Sec-Fetch-Mode: no-cors"},
		{"Sec-Fetch-Dest: serviceworker", "Sec-Fetch-Mode: same-origin"},
	} {
		for _, a := range asks {
			r := gate.send(t, a.with(said...))
			gate.refused(t, r, 404, "path_not_found")
			if !strings.Contains(string(r.body), "is for programs and cannot be opened in a browser") {
				t.Errorf("%v %s: %s", said, a.target, r.body)
			}
		}
	}
	if n := len(s.calls); n != 0 {
		t.Errorf("the provider was asked %d times", n)
	}
	// A program inside a page still gets its answer, and the console its pages.
	for _, said := range [][]string{{"Sec-Fetch-Dest: empty", "Sec-Fetch-Mode: cors", "Sec-Fetch-Site: cross-site"}, {"Sec-Fetch-Mode: cors"}} {
		if r := gate.send(t, asks[0].with(said...)); r.status != 200 {
			t.Errorf("%v: %s %s", said, r, r.body)
		} else {
			s.next(t)
		}
	}
	if r, _ := gate.fetch(t, ask{method: "GET", target: "/", fields: page}, fine); r.status != 200 {
		t.Errorf("the console: %s", r)
	}
}

func TestProviderRunsNothingInABrowser(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	send := func(head string) *reply {
		where, _ := up.answer(func(l *link, _ *call) { l.say("HTTP/1.1 " + head + "Content-Length: 2\r\n\r\n{}") })
		return gate.send(t, post("/anthropic/v1/messages?"+where, `{"model":"m"}`).as(k))
	}
	check := func(head, sniff, policy string) {
		t.Helper()
		r := send(head)
		if string(r.body) != "{}" || r.one("x-content-type-options") != sniff || r.one("content-security-policy") != policy {
			t.Errorf("%q: %s %v", head, r, r.fields)
		}
	}
	for _, kind := range []string{
		"text/html", "Text/HTML; charset=utf-8", "application/xhtml+xml", "image/svg+xml", "text/xml", "application/xml; charset=utf-8", "application/atom+xml",
		"text/xsl", "multipart/x-mixed-replace; boundary=x", "application/json, text/html", "application/json\r\nContent-Type: text/html", "html", "*/*", "unknown/unknown",
	} {
		check("200 OK\r\nContent-Type: "+kind+"\r\n", "nosniff", "sandbox")
	}
	check("200 OK\r\n", "nosniff", "sandbox")
	check("404 Not Found\r\nContent-Type: text/html\r\n", "nosniff", "sandbox")
	// What the provider says about it only counts where it is stricter.
	own := "\r\nX-Content-Type-Options: off\r\nContent-Security-Policy: script-src *\r\n"
	check("200 OK\r\nContent-Type: text/html"+own, "nosniff", "script-src *, sandbox")
	for _, kind := range []string{"application/json", "text/event-stream; charset=utf-8", "text/plain", "application/octet-stream", "image/png", "audio/mpeg", `application/json; note="text/html"`} {
		check("200 OK\r\nContent-Type: "+kind+"\r\n", "", "")
	}
	check("200 OK\r\nContent-Type: application/json"+own, "off", "script-src *")
}
