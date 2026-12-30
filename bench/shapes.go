package main

import (
	"bytes"
	"fmt"
	"math"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Recorded-shape traffic. Every response is rendered once per (api, stream, n) and then only the
// ten-digit job id is patched in, so the fake costs one copy per request and each response is unique.

const (
	apiChat = iota
	apiMessages
	apiResponses
	apiEmbeddings
)

var apiNames = []string{"chat", "messages", "responses", "embeddings"}

const idHole = "@@@@@@@@@@" // ten bytes, replaced by the decimal job id

// job is the shared record of one exchange. The client fills it in, the fake finds it by the id in
// the prompt, and both write their clock readings here, so nothing is added to the traffic itself.
type job struct {
	id    uint64
	sh    *shape
	gap   time.Duration
	want  []byte
	body  []byte
	sent  []atomic.Int64 // per token: clock right before the fake's write
	recvd atomic.Int64   // clock when the fake held the whole request
	first atomic.Int64   // clock right before the fake's first response write

	reqExact atomic.Bool
}

const ringBits = 20

var ring [1 << ringBits]atomic.Pointer[job]
var nextID atomic.Uint64

type shape struct {
	api    int
	stream bool
	n      int
	tmpl   []byte
	holes  []int
	pro    int   // end of the prologue events
	ends   []int // end of token event i
}

type shapeKey struct {
	api    int
	stream bool
	n      int
}

var shapeMu sync.Mutex
var shapeCache = map[shapeKey]*shape{}

func tokenText(i int) string { return fmt.Sprintf(" t%04d.%s", i, idHole) }

// tricky is text whose JSON encoding differs between encoders. It exposes re-encoding gateways.
const tricky = ` \u2014 <b>&amp;</b> \"q\" \\ caf\u00e9 🙂 a\/b\n`

func getShape(api int, stream bool, n int) *shape {
	k := shapeKey{api, stream, n}
	shapeMu.Lock()
	defer shapeMu.Unlock()
	if s := shapeCache[k]; s != nil {
		return s
	}
	s := &shape{api: api, stream: stream, n: n}
	var b bytes.Buffer
	if stream {
		renderStream(&b, s)
	} else {
		renderJSON(&b, s)
	}
	s.tmpl = b.Bytes()
	s.holes = findHoles(s.tmpl)
	shapeCache[k] = s
	return s
}

func findHoles(b []byte) []int {
	var out []int
	for at := 0; ; {
		i := bytes.Index(b[at:], []byte(idHole))
		if i < 0 {
			return out
		}
		out = append(out, at+i)
		at += i + len(idHole)
	}
}

func patch(b []byte, holes []int, id uint64) {
	var d [10]byte
	for i := 9; i >= 0; i-- {
		d[i] = byte('0' + id%10)
		id /= 10
	}
	for _, h := range holes {
		copy(b[h:], d[:])
	}
}

func ev(b *bytes.Buffer, name, data string) {
	if name != "" {
		b.WriteString("event: " + name + "\n")
	}
	b.WriteString("data: " + data + "\n\n")
}

func deltaText(i int) string {
	t := tokenText(i)
	if i == 2 {
		t += tricky
	}
	return t
}

func renderStream(b *bytes.Buffer, s *shape) {
	mark := func() { s.ends = append(s.ends, b.Len()) }
	switch s.api {
	case apiChat:
		c := func(delta, finish, usage string) {
			ev(b, "", `{"id":"chatcmpl-bench`+idHole+`","object":"chat.completion.chunk","created":1798000000,"model":"gpt-4.1","service_tier":"default","system_fingerprint":"fp_a1b2c3d4e5","choices":[{"index":0,"delta":`+delta+`,"logprobs":null,"finish_reason":`+finish+`}],"usage":`+usage+`}`)
		}
		c(`{"role":"assistant","content":"","refusal":null}`, "null", "null")
		s.pro = b.Len()
		for i := 0; i < s.n; i++ {
			c(`{"content":"`+deltaText(i)+`"}`, "null", "null")
			mark()
		}
		c(`{}`, `"stop"`, "null")
		ev(b, "", `{"id":"chatcmpl-bench`+idHole+`","object":"chat.completion.chunk","created":1798000000,"model":"gpt-4.1","service_tier":"default","system_fingerprint":"fp_a1b2c3d4e5","choices":[],"usage":{"prompt_tokens":1234,"completion_tokens":`+strconv.Itoa(s.n)+`,"total_tokens":`+strconv.Itoa(1234+s.n)+`,"prompt_tokens_details":{"cached_tokens":1024,"audio_tokens":0},"completion_tokens_details":{"reasoning_tokens":0,"audio_tokens":0,"accepted_prediction_tokens":0,"rejected_prediction_tokens":0}}}`)
		ev(b, "", "[DONE]")
	case apiMessages:
		ev(b, "message_start", `{"type":"message_start","message":{"model":"claude-opus-5-6","id":"msg_bench`+idHole+`","type":"message","role":"assistant","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":210,"cache_creation_input_tokens":0,"cache_read_input_tokens":1024,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":0},"output_tokens":1,"service_tier":"standard"}}}`)
		ev(b, "content_block_start", `{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
		ev(b, "ping", `{"type": "ping"}`)
		s.pro = b.Len()
		for i := 0; i < s.n; i++ {
			ev(b, "content_block_delta", `{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"`+deltaText(i)+`"}}`)
			mark()
		}
		ev(b, "content_block_stop", `{"type":"content_block_stop","index":0}`)
		ev(b, "message_delta", `{"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"input_tokens":210,"cache_creation_input_tokens":0,"cache_read_input_tokens":1024,"output_tokens":`+strconv.Itoa(s.n)+`}}`)
		ev(b, "message_stop", `{"type":"message_stop"}`)
	case apiResponses:
		seq := 0
		r := func(name, rest string) {
			ev(b, name, `{"type":"`+name+`","sequence_number":`+strconv.Itoa(seq)+`,`+rest+`}`)
			seq++
		}
		var full strings.Builder
		for i := 0; i < s.n; i++ {
			full.WriteString(deltaText(i))
		}
		item := func(status, content string) string {
			return `{"id":"msg_bench` + idHole + `","type":"message","status":"` + status + `","content":[` + content + `],"role":"assistant"}`
		}
		part := func(t string) string {
			return `{"type":"output_text","annotations":[],"logprobs":[],"text":"` + t + `"}`
		}
		r("response.created", `"response":`+responsesObject("in_progress", "", 0))
		r("response.in_progress", `"response":`+responsesObject("in_progress", "", 0))
		r("response.output_item.added", `"output_index":0,"item":`+item("in_progress", ""))
		r("response.content_part.added", `"item_id":"msg_bench`+idHole+`","output_index":0,"content_index":0,"part":`+part(""))
		s.pro = b.Len()
		for i := 0; i < s.n; i++ {
			r("response.output_text.delta", `"item_id":"msg_bench`+idHole+`","output_index":0,"content_index":0,"delta":"`+deltaText(i)+`","logprobs":[],"obfuscation":"x7Kq2"`)
			mark()
		}
		r("response.output_text.done", `"item_id":"msg_bench`+idHole+`","output_index":0,"content_index":0,"text":"`+full.String()+`","logprobs":[]`)
		r("response.content_part.done", `"item_id":"msg_bench`+idHole+`","output_index":0,"content_index":0,"part":`+part(full.String()))
		r("response.output_item.done", `"output_index":0,"item":`+item("completed", part(full.String())))
		r("response.completed", `"response":`+responsesObject("completed", item("completed", part(full.String())), s.n))
	}
}

func responsesObject(status, output string, out int) string {
	usage := "null"
	if status == "completed" {
		usage = `{"input_tokens":1234,"input_tokens_details":{"cached_tokens":1024},"output_tokens":` + strconv.Itoa(out) + `,"output_tokens_details":{"reasoning_tokens":0},"total_tokens":` + strconv.Itoa(1234+out) + `}`
	}
	return `{"id":"resp_bench` + idHole + `","object":"response","created_at":1798000000,"status":"` + status + `","background":false,"error":null,"incomplete_details":null,"instructions":null,"max_output_tokens":null,"model":"gpt-5.5","output":[` + output + `],"parallel_tool_calls":true,"previous_response_id":null,"reasoning":{"effort":"medium","summary":null},"service_tier":"default","store":false,"temperature":1.0,"text":{"format":{"type":"text"},"verbosity":"medium"},"tool_choice":"auto","tools":[],"top_p":1.0,"truncation":"disabled","usage":` + usage + `,"user":null,"metadata":{}}`
}

func renderJSON(b *bytes.Buffer, s *shape) {
	var full strings.Builder
	for i := 0; i < s.n; i++ {
		full.WriteString(deltaText(i))
	}
	switch s.api {
	case apiChat:
		b.WriteString(`{"id":"chatcmpl-bench` + idHole + `","object":"chat.completion","created":1798000000,"model":"gpt-4.1","choices":[{"index":0,"message":{"role":"assistant","content":"` + full.String() + `","refusal":null,"annotations":[]},"logprobs":null,"finish_reason":"stop"}],"usage":{"prompt_tokens":1234,"completion_tokens":` + strconv.Itoa(s.n) + `,"total_tokens":` + strconv.Itoa(1234+s.n) + `,"prompt_tokens_details":{"cached_tokens":1024,"audio_tokens":0},"completion_tokens_details":{"reasoning_tokens":0,"audio_tokens":0,"accepted_prediction_tokens":0,"rejected_prediction_tokens":0}},"service_tier":"default","system_fingerprint":"fp_a1b2c3d4e5"}`)
	case apiMessages:
		b.WriteString(`{"model":"claude-opus-5-6","id":"msg_bench` + idHole + `","type":"message","role":"assistant","content":[{"type":"text","text":"` + full.String() + `"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":210,"cache_creation_input_tokens":0,"cache_read_input_tokens":1024,"cache_creation":{"ephemeral_5m_input_tokens":0,"ephemeral_1h_input_tokens":0},"output_tokens":` + strconv.Itoa(s.n) + `,"service_tier":"standard"}}`)
	case apiResponses:
		b.WriteString(responsesObject("completed", `{"id":"msg_bench`+idHole+`","type":"message","status":"completed","content":[{"type":"output_text","annotations":[],"logprobs":[],"text":"`+full.String()+`"}],"role":"assistant"}`, s.n))
	case apiEmbeddings:
		b.WriteString(`{"object":"list","data":[{"object":"embedding","index":0,"embedding":[`)
		for i := range embeddingDims {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(strconv.FormatFloat(math.Sin(float64(i+1)*1.7)*0.05, 'f', 8, 64))
		}
		b.WriteString(`]}],"model":"text-embedding-3-small","usage":{"prompt_tokens":8,"total_tokens":8}}`)
	}
}

const embeddingDims = 1536

// request bodies

type reqTemplate struct {
	body  []byte
	holes []int
}

// filler is prose with the escapes that real prompts carry (code, quotes, newlines).
var filler = strings.Repeat(`The quick brown fox reads \"config.go\" at line 42:\n\tif err != nil { return err }\n`, 800)

// requestBody renders a client request. size pads the conversation to about that many bytes.
func requestBody(api int, stream bool, size int, model string) reqTemplate {
	var b strings.Builder
	prompt := "[[job:" + idHole + "]] Say something short."
	st := strconv.FormatBool(stream)
	var pad []string
	for n := 0; n < size; n += len(filler) {
		pad = append(pad, filler)
	}
	turns := func(text func(role, t string) string) string {
		out := []string{text("user", prompt)}
		for i, p := range pad {
			role := "assistant"
			if i%2 == 1 {
				role = "user"
			}
			out = append(out, text(role, p))
		}
		if len(pad)%2 == 1 {
			out = append(out, text("user", "Continue."))
		}
		return strings.Join(out, ",")
	}
	plain := func(role, t string) string { return `{"role":"` + role + `","content":"` + t + `"}` }
	switch api {
	case apiChat:
		b.WriteString(`{"model":"` + model + `","messages":[{"role":"system","content":"You are terse."},` + turns(plain) + `],"stream":` + st)
		if stream {
			b.WriteString(`,"stream_options":{"include_usage":true}`)
		}
		b.WriteString(`}`)
	case apiMessages:
		b.WriteString(`{"model":"` + model + `","max_tokens":1024,"system":[{"type":"text","text":"You are terse.","cache_control":{"type":"ephemeral"}}],"messages":[` + turns(func(role, t string) string {
			return `{"role":"` + role + `","content":[{"type":"text","text":"` + t + `"}]}`
		}) + `],"stream":` + st + `}`)
	case apiResponses:
		b.WriteString(`{"model":"` + model + `","instructions":"You are terse.","input":[` + turns(func(role, t string) string {
			kind := "input_text"
			if role == "assistant" {
				kind = "output_text"
			}
			return `{"type":"message","role":"` + role + `","content":[{"type":"` + kind + `","text":"` + t + `"}]}`
		}) + `],"store":false,"stream":` + st + `}`)
	case apiEmbeddings:
		b.WriteString(`{"model":"` + model + `","input":"` + prompt + `","encoding_format":"float"}`)
	}
	body := []byte(b.String())
	return reqTemplate{body, findHoles(body)}
}

// verdict of one response against what the fake sent
const (
	vExact   = iota // byte for byte
	vContent        // re-encoded, but every token in order and the usage number are there
	vBroken
)

func usageNeedle(s *shape) string {
	switch s.api {
	case apiChat:
		return `"completion_tokens":` + strconv.Itoa(s.n)
	case apiEmbeddings:
		return `"prompt_tokens":8`
	}
	return `"output_tokens":` + strconv.Itoa(s.n)
}

// check compares a finished response with the job. found is how many tokens the reader saw in order.
func check(j *job, got []byte, found int) int {
	if bytes.Equal(got, j.want) {
		return vExact
	}
	if j.sh.api == apiEmbeddings {
		if embeddingEqual(got, j.want) && bytes.Contains(got, []byte(usageNeedle(j.sh))) {
			return vContent
		}
		return vBroken
	}
	if found == j.sh.n && bytes.Contains(got, []byte(usageNeedle(j.sh))) {
		return vContent
	}
	return vBroken
}

func embeddingEqual(a, b []byte) bool {
	x, y := floats(a), floats(b)
	if len(x) != embeddingDims || len(y) != embeddingDims {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return false
		}
	}
	return true
}

func floats(b []byte) []float32 {
	at := bytes.Index(b, []byte(`"embedding":[`))
	if at < 0 {
		return nil
	}
	b = b[at+len(`"embedding":[`):]
	end := bytes.IndexByte(b, ']')
	if end < 0 {
		return nil
	}
	var out []float32
	for p := range strings.SplitSeq(string(b[:end]), ",") {
		f, err := strconv.ParseFloat(strings.TrimSpace(p), 32)
		if err != nil {
			return nil
		}
		out = append(out, float32(f))
	}
	return out
}

// bill is what a provider charges for: tokens by kind, and their price in picodollars.
type bill struct {
	Rows, Input, Cached, Output, Cost int64
}

// prices per token in picodollars, the same on openai.com and anthropic.com, in Bifrost's list and in ours.
var prices = [4]struct{ input, cached, output int64 }{
	apiChat:       {2_000_000, 500_000, 8_000_000},  // gpt-4.1
	apiMessages:   {4_000_000, 200_000, 20_000_000}, // claude-opus-5-6
	apiResponses:  {5_000_000, 500_000, 30_000_000}, // gpt-5.5
	apiEmbeddings: {20_000, 0, 0},                   // text-embedding-3-small
}

// add counts one served answer, as the shapes above report it.
func (b *bill) add(s *shape) {
	in, cached, out := int64(210), int64(1024), int64(s.n)
	if s.api == apiEmbeddings {
		in, cached, out = 8, 0, 0
	}
	p := prices[s.api]
	b.Rows++
	b.Input += in
	b.Cached += cached
	b.Output += out
	b.Cost += in*p.input + cached*p.cached + out*p.output
}
