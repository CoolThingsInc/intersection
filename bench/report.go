package main

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

type row struct {
	title    string
	scenario string // "*" at the end matches a prefix
	value    string
	digits   int
	scale    float64
	worst    bool // report the largest round instead of the median
}

// added tells whether a value is a latency, which is shown minus the direct path of the same round.
func (r row) added() bool {
	return strings.HasPrefix(r.value, "first_") || strings.HasPrefix(r.value, "chunk_") || strings.HasPrefix(r.value, "lat_")
}

var rows = []row{
	{"First start on nothing, until it is up, ms", "start", "cold_ms", 0, 1, false},
	{"Every later start, until the first model answer, ms", "start", "warm_ms", 0, 1, false},
	{"Memory at rest after a minute, MB RSS", "idle", "rss_mb", 1, 1, false},
	{"Memory at rest after a minute, MB private", "idle", "private_mb", 1, 1, false},
	{"CPU at rest, ms per s", "idle", "cpu_ms_per_s", 1, 1, false},
	{"Background work after the start, s", "idle", "settled_after_s", 0, 1, false},
	{"Processes idle", "idle", "processes", 0, 1, false},
	{"Threads idle", "idle", "threads", 0, 1, false},

	{"Messages, 1 stream: first byte p50, us", "stream/messages/1", "first_p50_us", 0, 1, false},
	{"Messages, 1 stream: first byte p99, us", "stream/messages/1", "first_p99_us", 0, 1, false},
	{"Messages, 1 stream: chunk p50, us", "stream/messages/1", "chunk_p50_us", 0, 1, false},
	{"Messages, 1 stream: chunk p99, us", "stream/messages/1", "chunk_p99_us", 0, 1, false},
	{"Messages, 100 streams: first byte p50, us", "stream/messages/100", "first_p50_us", 0, 1, false},
	{"Messages, 100 streams: first byte p99, us", "stream/messages/100", "first_p99_us", 0, 1, false},
	{"Messages, 100 streams: first byte worst, us", "stream/messages/100", "first_max_us", 0, 1, true},
	{"Messages, 100 streams: chunk p50, us", "stream/messages/100", "chunk_p50_us", 0, 1, false},
	{"Messages, 100 streams: chunk p99, us", "stream/messages/100", "chunk_p99_us", 0, 1, false},
	{"Messages, 100 streams: chunk worst, us", "stream/messages/100", "chunk_max_us", 0, 1, true},
	{"Messages, 1 000 streams: first byte p50, us", "stream/messages/1000", "first_p50_us", 0, 1, false},
	{"Messages, 1 000 streams: first byte p99, us", "stream/messages/1000", "first_p99_us", 0, 1, false},
	{"Messages, 1 000 streams: chunk p50, us", "stream/messages/1000", "chunk_p50_us", 0, 1, false},
	{"Messages, 1 000 streams: chunk p99, us", "stream/messages/1000", "chunk_p99_us", 0, 1, false},
	{"Messages: CPU ms per 1 000 chunks", "stream/messages/100", "cpu_s_per_1000_chunks", 1, 1000, false},
	{"Responses, 100 streams: first byte p50, us", "stream/responses/100", "first_p50_us", 0, 1, false},
	{"Responses, 100 streams: first byte p99, us", "stream/responses/100", "first_p99_us", 0, 1, false},
	{"Responses, 100 streams: chunk p50, us", "stream/responses/100", "chunk_p50_us", 0, 1, false},
	{"Responses, 100 streams: chunk p99, us", "stream/responses/100", "chunk_p99_us", 0, 1, false},
	{"Chat, 1 stream: first byte p50, us", "stream/chat/1", "first_p50_us", 0, 1, false},
	{"Chat, 1 stream: chunk p50, us", "stream/chat/1", "chunk_p50_us", 0, 1, false},
	{"Chat, 100 streams: first byte p50, us", "stream/chat/100", "first_p50_us", 0, 1, false},
	{"Chat, 100 streams: first byte p99, us", "stream/chat/100", "first_p99_us", 0, 1, false},
	{"Chat, 100 streams: chunk p50, us", "stream/chat/100", "chunk_p50_us", 0, 1, false},
	{"Chat, 100 streams: chunk p99, us", "stream/chat/100", "chunk_p99_us", 0, 1, false},
	{"Chat, 100 streams: chunk worst, us", "stream/chat/100", "chunk_max_us", 0, 1, true},
	{"Chat: CPU ms per 1 000 chunks", "stream/chat/100", "cpu_s_per_1000_chunks", 1, 1000, false},

	{"Chat at a steady 300 req/s: overhead p50, us", "steady/chat/300", "lat_p50_us", 0, 1, false},
	{"Chat at a steady 300 req/s: overhead p99, us", "steady/chat/300", "lat_p99_us", 0, 1, false},
	{"Chat at a steady 300 req/s: CPU s per 1 000 requests", "steady/chat/300", "cpu_s_per_1000", 3, 1, false},
	{"Chat req/s, 1 connection", "rps/chat/1", "rps", 0, 1, false},
	{"Chat req/s, 16 connections", "rps/chat/16", "rps", 0, 1, false},
	{"Chat req/s, 128 connections", "rps/chat/128", "rps", 0, 1, false},
	{"Chat, 16 connections: overhead p50, us", "rps/chat/16", "lat_p50_us", 0, 1, false},
	{"Chat, 16 connections: overhead p99, us", "rps/chat/16", "lat_p99_us", 0, 1, false},
	{"Chat, 128 connections: overhead p99, us", "rps/chat/128", "lat_p99_us", 0, 1, false},
	{"Messages req/s, 16 connections", "rps/messages/16", "rps", 0, 1, false},
	{"Responses req/s, 16 connections", "rps/responses/16", "rps", 0, 1, false},
	{"Embeddings req/s, 16 connections", "rps/embeddings/16", "rps", 0, 1, false},
	{"CPU s per 1 000 requests, chat, 16 conn.", "rps/chat/16", "cpu_s_per_1000", 3, 1, false},
	{"CPU s per 1 000 requests, messages, 16 conn.", "rps/messages/16", "cpu_s_per_1000", 3, 1, false},
	{"Memory peak in chat at 128 conn., MB RSS", "rps/chat/128", "peak_rss_mb", 1, 1, false},

	{"100 000 chat requests in a row, req/s, 16 connections", "many", "rps", 0, 1, false},
	{"Memory after 100 000 requests, MB RSS", "many", "rss_mb", 1, 1, false},
	{"Memory after 100 000 requests, MB private", "many", "private_mb", 1, 1, false},

	{"10 MB body: first byte p50, ms", "body10mb/*", "first_p50_us", 1, 0.001, false},
	{"10 MB body: first byte worst, ms", "body10mb/*", "first_max_us", 1, 0.001, true},
	{"10 MB body: CPU ms per request", "body10mb/*", "cpu_ms_per_request", 1, 1, false},
	{"10 MB body: memory peak, MB RSS", "body10mb/*", "peak_rss_mb", 1, 1, false},

	{"Hold 100: chunk p99, us", "hold/100", "chunk_p99_us", 0, 1, false},
	{"Hold 100: memory peak, MB RSS", "hold/100", "peak_rss_mb", 1, 1, false},
	{"Hold 100: CPU, % of a core", "hold/100", "cpu_pct_of_core", 1, 1, false},
	{"Hold 1000: chunk p99, us", "hold/1000", "chunk_p99_us", 0, 1, false},
	{"Hold 1000: memory peak, MB RSS", "hold/1000", "peak_rss_mb", 1, 1, false},
	{"Hold 1000: memory peak, MB private", "hold/1000", "peak_private_mb", 1, 1, false},
	{"Hold 1000: CPU, % of a core", "hold/1000", "cpu_pct_of_core", 1, 1, false},
	{"Hold 4000: open at once", "hold/4000", "open_at_once", 0, 1, false},
	{"Hold 4000: first byte p99, us", "hold/4000", "first_p99_us", 0, 1, false},
	{"Hold 4000: chunk p99, us", "hold/4000", "chunk_p99_us", 0, 1, false},
	{"Hold 4000: chunk worst, us", "hold/4000", "chunk_max_us", 0, 1, true},
	{"Hold 4000: memory peak, MB RSS", "hold/4000", "peak_rss_mb", 1, 1, false},
	{"Hold 4000: CPU, % of a core", "hold/4000", "cpu_pct_of_core", 1, 1, false},
	{"Hold 4000: threads", "hold/4000", "peak_threads", 0, 1, false},

	{"Memory 10 s after load, MB RSS", "after", "rss_mb", 1, 1, false},
	{"Memory 10 s after load, MB private", "after", "private_mb", 1, 1, false},
	{"Journal: requests kept, %", "journal", "rows_pct", 2, 1, false},
	{"Journal: uncached input tokens, %", "journal", "input_pct", 2, 1, false},
	{"Journal: cached input tokens, %", "journal", "cached_pct", 2, 1, false},
	{"Journal: output tokens, %", "journal", "output_pct", 2, 1, false},
	{"Journal: cost, %", "journal", "cost_pct", 2, 1, false},
}

func atoi(s string) int {
	n, _ := strconv.Atoi(s)
	return n
}

func matches(pattern, s string) bool {
	if p, ok := strings.CutSuffix(pattern, "*"); ok {
		return strings.HasPrefix(s, p)
	}
	return pattern == s
}

func group(f float64, digits int) string {
	s := fmt.Sprintf("%.*f", digits, f)
	whole, frac, _ := strings.Cut(s, ".")
	for i := len(whole) - 3; i > 0 && whole[i-1] != '-'; i -= 3 {
		whole = whole[:i] + " " + whole[i:]
	}
	if frac != "" {
		return whole + "." + frac
	}
	return whole
}

// direct returns the same value measured without a gateway in the same round.
func direct(o *output, round int, r row) (float64, bool) {
	for _, c := range o.Cells {
		if c.Target == "direct" && c.Round == round && matches(r.scenario, c.Scenario) {
			v, ok := c.Values[r.value]
			return v, ok
		}
	}
	return 0, false
}

// markdown renders one table: median of the rounds, then the lowest and the highest round.
func markdown(o *output) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Machine: %s, %s CPUs, %s %s. Started %s. Rounds are interleaved in random order; a cell is the median round (lowest to highest round). Latency rows (first byte, chunk, overhead) show the direct path itself in the first column and, for a gateway, what it ADDS to that column's value of the same round; \"worst\" rows show the worst single sample of all rounds, nothing subtracted.\n\n", o.Machine["cpu"], o.Machine["cpus"], o.Machine["os"], o.Machine["os_version"], o.Started)
	var options []string
	for i, a := range o.Args {
		if strings.HasPrefix(a, "-") && a != "-targets" && a != "-out" && a != "-note" && i+1 < len(o.Args) {
			options = append(options, a+" "+o.Args[i+1])
		}
	}
	if len(options) > 0 {
		b.WriteString("Not the standard run: `" + strings.Join(options, " ") + "`. Rows named after a duration or a number of requests used these instead.\n\n")
	}
	if o.Note != "" {
		b.WriteString(o.Note + "\n\n")
	}
	b.WriteString("| Measure |")
	for _, t := range o.Targets {
		b.WriteString(" " + t.Name + " |")
	}
	b.WriteString("\n|---|" + strings.Repeat("---:|", len(o.Targets)) + "\n")
	for _, size := range []struct {
		title string
		mb    map[string]float64
	}{{"Program, MB", o.Sizes}, {"Image for linux/amd64, compressed, MB", o.Images}} {
		b.WriteString("| " + size.title + " |")
		for _, t := range o.Targets {
			if v := size.mb[t.Name]; v > 0 {
				b.WriteString(" " + group(v, 1) + " |")
			} else {
				b.WriteString(" - |")
			}
		}
		b.WriteString("\n")
	}
	for _, r := range rows {
		line, any := "| "+r.title+" |", false
		for _, t := range o.Targets {
			var x []float64
			for _, c := range o.Cells {
				if c.Target != t.Name || !matches(r.scenario, c.Scenario) {
					continue
				}
				v, ok := c.Values[r.value]
				if !ok || c.Tally != nil && c.Tally.ok() == 0 {
					continue
				}
				if r.added() && !r.worst && t.Name != "direct" {
					floor, ok := direct(o, c.Round, r)
					if !ok {
						continue
					}
					v -= floor
				}
				x = append(x, v*r.scale)
			}
			if len(x) == 0 {
				line += " - |"
				continue
			}
			any = true
			slices.Sort(x)
			mid := (x[(len(x)-1)/2] + x[len(x)/2]) / 2
			if r.worst {
				mid = x[len(x)-1]
			}
			line += " " + group(mid, r.digits)
			if !r.worst && len(x) > 1 {
				line += " (" + group(x[0], r.digits) + " to " + group(x[len(x)-1], r.digits) + ")"
			}
			line += " |"
		}
		if any {
			b.WriteString(line + "\n")
		}
	}
	loud, cells := 0, 0
	for _, c := range o.Cells {
		if c.Attempts > 0 && c.Tally != nil {
			cells++
			if c.Other > 12 {
				loud++
			}
		}
	}
	if cells > 0 {
		fmt.Fprintf(&b, "\nCells where other work still took more than 12%% of the machine after all attempts: %d of %d.\n", loud, cells)
	}
	b.WriteString("\nAnswers over all rounds:\n\n| Target | Byte for byte | Re-encoded, content whole | Broken | Refused | Failed | Request reached the provider unchanged | Connection closed after the answer | First problem |\n|---|---:|---:|---:|---:|---:|---:|---:|---|\n")
	for _, t := range o.Targets {
		var sum tally
		for _, c := range o.Cells {
			if c.Target == t.Name && c.Tally != nil {
				sum.add(*c.Tally)
			}
		}
		note := strings.NewReplacer("|", "/", "\n", " ").Replace(sum.Note)
		fmt.Fprintf(&b, "| %s | %s | %s | %s | %s | %s | %s of %s | %s | %.160s |\n", t.Name, group(float64(sum.Exact), 0), group(float64(sum.Content), 0), group(float64(sum.Broken), 0), group(float64(sum.Refused), 0), group(float64(sum.Errors), 0), group(float64(sum.ReqExact), 0), group(float64(sum.ReqExact+sum.ReqDiff), 0), group(float64(sum.Closed), 0), note)
	}
	return b.String()
}
