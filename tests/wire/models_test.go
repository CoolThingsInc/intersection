package wire

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

// Every model that a request names, wherever it does so.

// google is a request of Google's own clients, `@google/genai` and `google-genai` for Python 3.12.0, header lines as they
// send them.
func google(method, target, body string, k key) ask {
	return ask{method: method, target: target, body: []byte(body), fields: []string{
		"content-type: application/json", "user-agent: google-genai-sdk/3.12.0 gl-node/v26.12.1",
		"x-goog-api-client: google-genai-sdk/3.12.0 gl-node/v26.12.1", "x-goog-api-key: " + k.secret,
	}}
}

// batch is how both of them send embeddings: with the model of the path in every entry.
func batch(model string) string {
	entry := `{"content":{"role":"user","parts":[{"text":"models/gemini/gemini-embedding-001"}]},"model":"models/` + model + `"}`
	return `{"requests":[` + entry + `,` + entry + `]}`
}

func TestGooglesClients(t *testing.T) {
	t.Parallel()
	k := gate.key(t, nil)
	const hi = `{"contents":[{"parts":[{"text":"Hi"}],"role":"user"}]}`
	for name, c := range map[string]struct{ target, body, path, wanted string }{
		"generate":               {"/v1/models/gemini/gemini-3-pro:generateContent", hi, "/v1/models/gemini-3-pro:generateContent", hi},
		"stream":                 {"/v1/models/gemini/gemini-3-pro:streamGenerateContent", hi, "/v1/models/gemini-3-pro:streamGenerateContent", hi},
		"count":                  {"/v1/models/gemini/gemini-3-pro:countTokens", hi, "/v1/models/gemini-3-pro:countTokens", hi},
		"embed":                  {"/v1/models/gemini/gemini-embedding-001:batchEmbedContents", batch("gemini/gemini-embedding-001"), "/v1/models/gemini-embedding-001:batchEmbedContents", batch("gemini-embedding-001")},
		"generate at a provider": {"/gemini/v1/models/gemini-3-pro:generateContent", hi, "/v1/models/gemini-3-pro:generateContent", hi},
		"embed at a provider":    {"/gemini/v1/models/gemini-embedding-001:batchEmbedContents", batch("gemini-embedding-001"), "/v1/models/gemini-embedding-001:batchEmbedContents", batch("gemini-embedding-001")},
		"the version before":     {"/v1beta/models/gemini/gemini-3-pro:generateContent", hi, "/v1beta/models/gemini-3-pro:generateContent", hi},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, s := up.answer(fine)
			r := gate.send(t, google("POST", c.target+"?"+where, c.body, k))
			if r.status != 200 {
				t.Fatalf("%s %s", r, clip(r.body))
			}
			got := s.next(t)
			if got.one("x-account") != "acc_gemini" || got.target != c.path+"?"+where {
				t.Errorf("it went to %s %s", got.one("x-account"), got.target)
			}
			if got.sum != sum([]byte(c.wanted)) {
				t.Errorf("the provider got %d bytes that are not what it knows", got.size)
			}
		})
	}
	where, s := up.answer(fine)
	if r := gate.send(t, google("GET", "/gemini/v1/models?"+where, "", k)); r.status != 200 || s.next(t).target != "/v1/models?"+where {
		t.Errorf("the provider's list: %s %s", r, clip(r.body))
	}
	// Nothing that a client adds hides from us what an answer has cost, or signs in with another key.
	where, s = up.answer(fine)
	tricks := "?fields=candidates&%24fields=x&alt=proto&callback=f&$key=1&access_token=2&prettyPrint=false&" + where
	gate.send(t, google("POST", "/gemini/v1beta/models/gemini-3-pro:generateContent"+tricks, hi, k).with("X-Goog-FieldMask: candidates", "X-Goog-User-Project: p"))
	got := s.next(t)
	if got.target != "/v1beta/models/gemini-3-pro:generateContent?prettyPrint=false&"+where || len(got.get("x-goog-fieldmask"))+len(got.get("x-goog-user-project")) > 0 {
		t.Errorf("the provider was asked for %s with %v", got.target, got.fields)
	}
	r := gate.send(t, google("GET", "/v1/models", "", k))
	var list struct{ Models []struct{ Name string } }
	if err := json.Unmarshal(r.body, &list); err != nil || len(list.Models) == 0 || !strings.HasPrefix(list.Models[0].Name, "models/") {
		t.Errorf("our own list: %s %s", r, clip(r.body))
	}
	r = gate.send(t, google("POST", "/v1/models/veo-4:predictLongRunning", hi, k))
	gate.refused(t, r, 404, "path_not_found")
	if !strings.Contains(string(r.body), `"status":"NOT_FOUND"`) {
		t.Errorf("not in Google's words: %s", r.body)
	}
}

// A key for one model reaches no other by a side door.
func TestNoOtherWayToAModel(t *testing.T) {
	t.Parallel()
	few := gate.key(t, settings{"models": []string{"openai/cheap", "anthropic/cheap", "gemini/cheap", "openrouter/cheap"}})
	plain := []string{"Content-Type: application/json"}
	form := []string{"Content-Type: multipart/form-data; boundary=XX"}
	field := func(name, value string) string {
		return "--XX\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n"
	}
	for name, c := range map[string]struct {
		target, body string
		fields       []string
		status       int // 200: nothing here is forbidden, and it looks nearly the same
		reason       string
	}{
		"another case":                   {"/openai/v1/responses", `{"model":"cheap","Model":"dear"}`, plain, 400, "model_unreadable"},
		"another case, at Google":        {"/gemini/v1/models/cheap:generateContent", `{"Model":"models/dear"}`, plain, 400, "model_unreadable"},
		"the body against the path":      {"/gemini/v1beta/models/cheap:generateContent", `{"model":"models/dear"}`, plain, 403, "model_blocked"},
		"the body repeats the path":      {"/gemini/v1beta/models/cheap:generateContent", `{"model":"models/cheap"}`, plain, 200, ""},
		"something after the body":       {"/gemini/v1/models/cheap:generateContent", `{"model":"models/dear"} x`, plain, 400, "model_unreadable"},
		"one entry of a batch":           {"/gemini/v1/models/cheap:batchEmbedContents", `{"requests":[{"model":"models/cheap"},{"model":"models/dear"}]}`, plain, 403, "model_blocked"},
		"every entry of a batch":         {"/gemini/v1/models/cheap:batchEmbedContents", `{"requests":[{"model":"models/cheap"},{"model":"models/cheap"}]}`, plain, 200, ""},
		"a fallback":                     {"/anthropic/v1/messages", `{"model":"cheap","fallbacks":[{"model":"dear"}]}`, plain, 403, "model_blocked"},
		"an allowed fallback":            {"/anthropic/v1/messages", `{"model":"cheap","fallbacks":[{"model":"cheap"}]}`, plain, 200, ""},
		"a helper of a helper":           {"/openrouter/v1/chat/completions", `{"model":"cheap","tools":[{"type":"openrouter:subagent","parameters":{"model":"cheap","tools":[{"parameters":{"analysis_models":["dear"]}}]}}]}`, plain, 403, "model_blocked"},
		"who draws an SVG":               {"/openai/v1/responses", `{"model":"cheap","tools":[{"type":"image_generation","svg":{"model":"dear"}}]}`, plain, 403, "model_blocked"},
		"who draws an SVG, in a form":    {"/openai/v1/images/edits", field("model", "cheap") + field("svg[model]", "dear") + "--XX--\r\n", form, 403, "model_blocked"},
		"a second field for the model":   {"/openai/v1/images/edits", field("model", "cheap") + field("Model", "dear") + "--XX--\r\n", form, 400, "model_unreadable"},
		"the paper behind a picture":     {"/openai/v1/images/generations", `{"model":"cheap","background":"transparent"}`, plain, 200, ""},
		"a form with one model":          {"/openai/v1/images/edits", field("model", "cheap") + field("prompt", "model=dear") + "--XX--\r\n", form, 200, ""},
		"a model in somebody's notes":    {"/openai/v1/responses", `{"model":"cheap","metadata":{"model":"dear"},"input":[{"model":"dear"}]}`, plain, 200, ""},
		"a tool with a model of its own": {"/openai/v1/responses", `{"model":"cheap","tools":[{"type":"function","name":"f","parameters":{"properties":{"model":{"default":"dear"}}}}]}`, plain, 200, ""},
		"a form of two types":            {"/openai/v1/images/edits", field("model", "cheap") + "--XX--\r\n", append(form, "Content-Type: application/json"), 400, "model_unreadable"},
		"Azure's header":                 {"/openai/v1/responses", `{"model":"cheap"}`, append(plain, "x-ms-oai-image-generation-deployment: dear"), 403, "model_blocked"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, _ := up.answer(fine)
			r := gate.send(t, ask{method: "POST", target: c.target + "?" + where, body: []byte(c.body), fields: c.fields, secret: few.secret})
			if c.status != 200 {
				gate.refused(t, r, c.status, c.reason)
			} else if r.status != 200 {
				t.Errorf("%s %s", r, clip(r.body))
			}
		})
	}
}

// What we have read as JSON goes on as JSON, whatever the client calls it. `curl -d` calls every body a form, and in a
// form this one would name the forbidden model.
func TestJSONGoesOnAsJSON(t *testing.T) {
	t.Parallel()
	few := gate.key(t, settings{"models": []string{"openai/cheap"}})
	const body = `{"model":"cheap","x":"&model=dear&"}`
	for name, lines := range map[string][]string{
		"curl":                       {"Content-Type: application/x-www-form-urlencoded"},
		"no type":                    {},
		"a page's fetch":             {"Content-Type: text/plain;charset=UTF-8"},
		"another charset":            {"Content-Type: application/json; charset=utf-7"},
		"two types":                  {"Content-Type: application/json", "Content-Type: application/x-www-form-urlencoded"},
		"a type for this connection": {"Connection: content-type", "Content-Type: application/json"},
		"both":                       {"Connection: content-type", "Content-Type: application/x-www-form-urlencoded"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			where, s := up.answer(fine)
			r := gate.send(t, ask{method: "POST", target: "/openai/v1/responses?" + where, body: []byte(body), fields: lines, secret: few.secret})
			if r.status != 200 {
				t.Fatalf("%s %s", r, clip(r.body))
			}
			if got := s.next(t); !slices.Equal(got.get("content-type"), []string{"application/json"}) || got.sum != sum([]byte(body)) {
				t.Errorf("the provider got the types %q and %d bytes", got.get("content-type"), got.size)
			}
		})
	}
	// A type that says JSON plainly stays as the client wrote it.
	where, s := up.answer(fine)
	gate.send(t, ask{method: "POST", target: "/openai/v1/responses?" + where, body: []byte(body), fields: []string{"CONTENT-TYPE: application/json; charset=UTF-8"}, secret: few.secret})
	if got := s.next(t); !slices.Equal(got.get("content-type"), []string{"application/json; charset=UTF-8"}) {
		t.Errorf("a plain type became %q", got.get("content-type"))
	}
}
