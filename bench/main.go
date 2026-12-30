// gwbench compares LLM gateways: one process holds the fake provider and the load generator.
package main

import (
	"cmp"
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

// target describes one gateway. With Cmd the harness installs, starts and stops it, otherwise it attaches
// to URL and PIDs. $NAME and ${NAME} in the file come from the environment. Paths are relative to the
// folder gwbench runs in, and so are the commands Prepare, Setup and Journal.
type target struct {
	Name    string            `json:"name"`
	Note    string            `json:"note,omitempty"`
	Cmd     []string          `json:"cmd,omitempty"`
	Env     map[string]string `json:"env,omitempty"`
	Dir     string            `json:"dir,omitempty"`     // working folder, wiped before a cold start
	Prepare []string          `json:"prepare,omitempty"` // runs before the cold start
	Setup   []string          `json:"setup,omitempty"`   // runs once the cold start answers Health
	Health  string            `json:"health,omitempty"`  // answers 200 when the gateway is up
	Keys    string            `json:"keys,omitempty"`    // file with one key per line; "{key}" in Headers is one of them
	URL     string            `json:"url"`
	Headers map[string]string `json:"headers,omitempty"`
	Paths   map[string]string `json:"paths,omitempty"` // api -> path; an api left out is not measured
	Models  map[string]string `json:"models,omitempty"`
	PIDs    []int             `json:"pids,omitempty"`
	Ship    []string          `json:"ship,omitempty"`     // the program
	Image   string            `json:"image,omitempty"`    // OCI archive of the published image
	ImageMB float64           `json:"image_mb,omitempty"` // or its compressed size, when it is in a registry
	Drain   string            `json:"drain,omitempty"`    // how long to wait before the stop, for a gateway that writes its journal in batches
	Journal []string          `json:"journal,omitempty"`  // prints rows|input|cached|output|picodollars, after the stop

	direct bool
	ep     *endpoint
}

type cell struct {
	Target   string             `json:"target"`
	Round    int                `json:"round"`
	Scenario string             `json:"scenario"`
	Busy     float64            `json:"host_busy_pct"`  // the rest of the machine, right before the cell
	Other    float64            `json:"other_busy_pct"` // machine share used by everything else during the cell
	Attempts int                `json:"attempts"`       // tries until the machine was quiet enough; the quietest one is kept
	Values   map[string]float64 `json:"values"`
	Tally    *tally             `json:"answers,omitempty"`
}

type output struct {
	Machine  map[string]string  `json:"machine"`
	Note     string             `json:"note,omitempty"`
	Started  string             `json:"started"`
	Finished string             `json:"finished"`
	Args     []string           `json:"args"`
	Targets  []*target          `json:"targets"`
	Sizes    map[string]float64 `json:"ship_mb"`
	Images   map[string]float64 `json:"image_mb"`
	Sums     map[string]string  `json:"ship_sha256"`
	Cells    []cell             `json:"cells"`
}

// work holds what a run writes. It has to be on a local disk: gateways keep SQLite databases there.
var work = cmp.Or(os.Getenv("BENCH_WORK"), filepath.Join(os.TempDir(), "gwbench"))

var (
	fakeAddr  = flag.String("fake", "127.0.0.1:18160", "address of the fake provider; gateways must use it as their upstream")
	sheets    = flag.String("datasheets", filepath.Join(work, "datasheet"), "folder served under /datasheet/")
	targetsF  = flag.String("targets", "", "comma-separated target files")
	name      = flag.String("name", "gateway", "name of the ad hoc target given with -url")
	urlF      = flag.String("url", "", "base URL of a running gateway")
	headersF  headerFlag
	pidsF     = flag.String("pid", "", "comma-separated process ids of a running gateway")
	rounds    = flag.Int("rounds", 3, "interleaved rounds")
	holdF     = flag.String("hold", "100,1000,4000", "parallel streams of the hold test")
	holdFor   = flag.Duration("hold-for", 30*time.Second, "how long all streams stay open together")
	holdEvery = flag.Int("hold-rounds", 2, "rounds that include the hold test")
	window    = flag.Duration("window", 5*time.Second, "measured window of each request-rate cell")
	warm      = flag.Duration("warm", 2*time.Second, "load before that window, so that a queue which only absorbs a burst is full")
	outF      = flag.String("out", "results/latest", "result path without extension")
	noteF     = flag.String("note", "", "printed above the table")
	only      = flag.String("only", "", "comma-separated scenarios: start,rps,latency,many,body,hold")
	rest      = flag.Duration("rest", time.Minute, "how long after its start a gateway's memory at rest is read")
	many      = flag.Int64("many", 100_000, "requests after which memory is read again")
	keyCount  = flag.Int("keys", 20, "keys every gateway gets; Intersection gives one key at most a quarter of its places")
	maxBusy   = flag.Float64("max-busy", 25, "wait before a cell while the machine is busier than this, in percent")
	quietFor  = flag.Duration("quiet-for", 3*time.Minute, "longest wait for a quiet machine before a cell")
	maxOther  = flag.Float64("max-other", 12, "repeat a cell when other work took more than this percent of the machine")
	serveOnly = flag.Bool("serve", false, "only run the fake provider")
	render    = flag.String("render", "", "render the table of an existing result file and exit")
)

type headerFlag map[string]string

func (h *headerFlag) String() string { return "" }
func (h *headerFlag) Set(s string) error {
	k, v, ok := strings.Cut(s, ":")
	if !ok {
		return fmt.Errorf("want 'Name: value'")
	}
	if *h == nil {
		*h = headerFlag{}
	}
	(*h)[strings.TrimSpace(k)] = strings.TrimSpace(v)
	return nil
}

// child is the first process of the running target, so that nothing outlives the harness.
var child atomic.Int64

// killTree ends the target and everything it started, also what moved to a process group of its own.
func killTree() {
	if pid := int(child.Load()); pid != 0 {
		kill(tree([]int{pid}))
	}
}

func kill(pids []int) {
	for _, pid := range pids {
		syscall.Kill(pid, syscall.SIGKILL)
	}
}

func die(f string, a ...any) {
	fmt.Fprintf(os.Stderr, "gwbench: "+f+"\n", a...)
	killTree()
	os.Exit(1)
}

func main() {
	flag.Var(&headersF, "header", "header sent with every request, repeatable")
	flag.Parse()
	if *render != "" {
		var o output
		raw, err := os.ReadFile(*render)
		if err == nil {
			err = json.Unmarshal(raw, &o)
		}
		if err != nil {
			die("%v", err)
		}
		fmt.Print(markdown(&o))
		return
	}
	debug.SetGCPercent(800)
	f := &fake{dir: *sheets, canned: *serveOnly}
	if err := f.listen(*fakeAddr); err != nil {
		die("fake provider: %v", err)
	}
	if *serveOnly {
		fmt.Println("fake provider on", *fakeAddr)
		select {}
	}
	go func() {
		c := make(chan os.Signal, 1)
		signal.Notify(c, os.Interrupt, syscall.SIGTERM)
		<-c
		killTree()
		os.Exit(130)
	}()
	var list []*target
	for _, p := range strings.FieldsFunc(*targetsF, func(r rune) bool { return r == ',' }) {
		raw, err := os.ReadFile(p)
		if err != nil {
			die("%v", err)
		}
		t := &target{}
		if err := json.Unmarshal([]byte(os.ExpandEnv(string(raw))), t); err != nil {
			die("%s: %v", p, err)
		}
		list = append(list, t)
	}
	if *urlF != "" {
		t := &target{Name: *name, URL: *urlF, Headers: headersF}
		for _, p := range strings.FieldsFunc(*pidsF, func(r rune) bool { return r == ',' }) {
			v, err := strconv.Atoi(p)
			if err != nil {
				die("-pid: %v", err)
			}
			t.PIDs = append(t.PIDs, v)
		}
		list = append(list, t)
	}
	if len(list) == 0 {
		die("give -targets or -url")
	}
	list = append([]*target{{Name: "direct", URL: "http://" + *fakeAddr, direct: true, Note: "load generator straight to the fake provider"}}, list...)
	o := &output{Machine: machine(), Note: *noteF, Started: time.Now().Format(time.RFC3339), Args: os.Args[1:], Targets: list, Sizes: map[string]float64{}, Images: map[string]float64{}, Sums: map[string]string{}}
	for _, t := range list {
		t.connect()
		if o.Images[t.Name] = t.ImageMB; t.Image != "" {
			mb, err := imageMB(t.Image)
			if err != nil {
				die("%s: %s: %v", t.Name, t.Image, err)
			}
			o.Images[t.Name] = mb
		}
		for _, p := range t.Ship {
			filepath.WalkDir(p, func(path string, d os.DirEntry, err error) error {
				if err != nil {
					die("%s: %v", t.Name, err)
				}
				if i, err := d.Info(); err == nil && i.Mode().IsRegular() {
					o.Sizes[t.Name] += float64(i.Size()) / (1 << 20)
					raw, err := os.ReadFile(path)
					if err != nil {
						die("%s: %v", t.Name, err)
					}
					o.Sums[path] = fmt.Sprintf("%x", sha256.Sum256(raw))
				}
				return nil
			})
		}
	}
	for api := range apiNames { // the fake and the generator are warm before anybody is measured
		drive(list[0].ep, getShape(api, false, smallTokens), requestBody(api, false, 0, list[0].ep.models[api]), 16, 0, 0, time.Second)
	}
	for r := range *rounds {
		order := rand.Perm(len(list))
		for _, i := range order {
			b := &bench{o: o, t: list[i], f: f, round: r}
			b.run()
		}
	}
	o.Finished = time.Now().Format(time.RFC3339)
	save(o)
	fmt.Print(markdown(o))
}

func save(o *output) {
	raw, err := json.MarshalIndent(o, "", " ")
	if err != nil {
		die("%v", err)
	}
	if err := os.WriteFile(*outF+".json", raw, 0o644); err != nil {
		die("%v", err)
	}
	if err := os.WriteFile(*outF+".md", []byte(markdown(o)), 0o644); err != nil {
		die("%v", err)
	}
}

func run1(name string, args ...string) string {
	out, _ := exec.Command(name, args...).Output()
	return strings.TrimSpace(string(out))
}

func machine() map[string]string {
	m := map[string]string{"os": runtime.GOOS, "arch": runtime.GOARCH, "cpus": strconv.Itoa(runtime.NumCPU()), "go": runtime.Version()}
	if runtime.GOOS == "darwin" {
		m["cpu"] = run1("sysctl", "-n", "machdep.cpu.brand_string")
		m["os_version"] = run1("sw_vers", "-productVersion")
		m["mem_bytes"] = run1("sysctl", "-n", "hw.memsize")
	} else {
		m["cpu"] = run1("sh", "-c", "grep -m1 'model name' /proc/cpuinfo | cut -d: -f2")
		m["os_version"] = run1("uname", "-r")
		m["mem_bytes"] = run1("sh", "-c", "awk '/MemTotal/{print $2*1024}' /proc/meminfo")
	}
	return m
}

// quiet waits until the machine is at most maxBusy percent busy for two readings in a row and
// returns the last one. macOS refreshes the counters about once a second, hence the long step.
func quiet() float64 {
	calm := 0
	for deadline := time.Now().Add(*quietFor); ; {
		b0, a0 := hostTicks()
		b1, a1 := b0, a0
		for a1-a0 < uint64(50*runtime.NumCPU()) { // half a second of every CPU
			time.Sleep(250 * time.Millisecond)
			b1, a1 = hostTicks()
		}
		busy := float64(b1-b0) / float64(a1-a0) * 100
		if busy <= *maxBusy {
			calm++
		} else {
			calm = 0
		}
		if calm == 2 || time.Now().After(deadline) {
			return busy
		}
	}
}

// bench measures one target in one round.
type bench struct {
	o     *output
	t     *target
	f     *fake
	round int
	cmd   *exec.Cmd
	pids  []int
	begun time.Time
	busy  float64
	other float64
	tries int
	hangs bool    // closes the connection after every answer
	rps   float64 // short chat requests a second on 16 connections
}

func (b *bench) want(s string) bool {
	return *only == "" || slices.Contains(strings.Split(*only, ","), s)
}

func (b *bench) add(scenario string, v map[string]float64, t *tally) {
	b.o.Cells = append(b.o.Cells, cell{b.t.Name, b.round, scenario, b.busy, b.other, max(b.tries, 1), v, t})
	b.busy, b.other, b.tries = 0, 0, 0
	line, _ := json.Marshal(v)
	fmt.Fprintf(os.Stderr, "%s r%d %-14s %-22s %s", time.Now().Format("15:04:05"), b.round, b.t.Name, scenario, line)
	if t != nil {
		line, _ = json.Marshal(t)
		fmt.Fprintf(os.Stderr, " %s", line)
	}
	fmt.Fprintln(os.Stderr)
	save(b.o)
}

func (b *bench) has(api int) bool { return b.t.ep.heads[0][api] != "" }

// probe is the small call that counts as "serving".
func (b *bench) probeAPI() int {
	for api := range apiNames {
		if b.has(api) {
			return api
		}
	}
	die("%s has no path", b.t.Name)
	return 0
}

const smallTokens = 8

func (b *bench) req(api int, stream bool, size int) reqTemplate {
	return requestBody(api, stream, size, b.t.ep.models[api])
}

// connect reads the keys, if there are any yet, and prepares the requests.
func (t *target) connect() {
	keys := []string{""}
	if t.Keys != "" {
		if raw, err := os.ReadFile(t.Keys); err == nil && len(strings.Fields(string(raw))) > 0 {
			keys = strings.Fields(string(raw))
		}
	}
	ep, err := newEndpoint(t.URL, t.Headers, t.Paths, t.Models, keys)
	if err != nil {
		die("%s: %v", t.Name, err)
	}
	t.ep = ep
}

func (b *bench) logPath() string { return filepath.Join(work, "run", b.t.Name+".log") }

// hook runs a command of the target file.
func (b *bench) hook(name string, args []string) string {
	if len(args) == 0 {
		return ""
	}
	cmd := exec.Command(args[0], args[1:]...)
	cmd.Env = append(os.Environ(), "BENCH_DIR="+b.t.Dir, "BENCH_URL="+b.t.URL, "BENCH_UPSTREAM=http://"+*fakeAddr,
		"BENCH_LOG="+b.logPath(), "BENCH_KEYS_FILE="+b.t.Keys, "BENCH_KEYS="+strconv.Itoa(*keyCount))
	var errs strings.Builder
	cmd.Stderr = &errs
	out, err := cmd.Output()
	if err != nil {
		die("%s: %s: %v: %s", b.t.Name, name, err, errs.String())
	}
	return strings.TrimSpace(string(out))
}

// install wipes the folder, starts the gateway on nothing and makes its keys. It returns the time
// until it was up.
func (b *bench) install() time.Duration {
	t := b.t
	if t.Dir != "" {
		os.RemoveAll(t.Dir)
		if err := os.MkdirAll(t.Dir, 0o755); err != nil {
			die("%v", err)
		}
	}
	os.Remove(b.logPath())
	b.hook("prepare", t.Prepare)
	begin := b.launch()
	for {
		r, err := http.Get(t.URL + t.Health)
		if err == nil {
			r.Body.Close()
			if r.StatusCode == 200 {
				break
			}
		}
		b.patience(begin, err)
	}
	took := time.Since(begin)
	http.DefaultClient.CloseIdleConnections()
	b.hook("setup", t.Setup)
	t.connect()
	return took
}

// patience waits a little, or gives up after ten minutes.
func (b *bench) patience(begin time.Time, last any) {
	if time.Since(begin) > 10*time.Minute {
		die("%s does not serve: %v", b.t.Name, last)
	}
	time.Sleep(2 * time.Millisecond)
}

func (b *bench) launch() time.Time {
	t := b.t
	if c, err := net.Dial("tcp", t.ep.addr); err == nil {
		c.Close()
		die("%s: something already listens on %s", t.Name, t.ep.addr)
	}
	bin := t.Cmd[0]
	if strings.Contains(bin, "/") {
		var err error
		if bin, err = filepath.Abs(bin); err != nil {
			die("%v", err)
		}
	}
	cmd := exec.Command(bin, t.Cmd[1:]...)
	cmd.Dir = t.Dir
	cmd.Env = os.Environ()
	for k, v := range t.Env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	logf, err := os.OpenFile(b.logPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		die("%v", err)
	}
	defer logf.Close()
	cmd.Stdout, cmd.Stderr = logf, logf
	b.busy = quiet()
	begin := time.Now()
	if err := cmd.Start(); err != nil {
		die("%s: %v", t.Name, err)
	}
	child.Store(int64(cmd.Process.Pid))
	b.cmd, b.pids, b.begun = cmd, []int{cmd.Process.Pid}, begin
	return begin
}

// start launches an installed target and returns the time until its first whole answer.
func (b *bench) start() time.Duration {
	api := b.probeAPI()
	req := b.req(api, false, 0)
	begin := b.launch()
	for {
		k := newCaller(b.t.ep, 0, getShape(api, false, smallTokens), req, 0)
		err := k.call()
		k.close()
		if err == nil {
			return time.Since(begin)
		}
		b.patience(begin, err)
	}
}

func (b *bench) stop() {
	if b.cmd == nil {
		return
	}
	pids := tree(b.pids)
	syscall.Kill(b.cmd.Process.Pid, syscall.SIGTERM)
	done := make(chan struct{})
	go func() { b.cmd.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(time.Minute): // it may still be writing its journal
	}
	kill(pids)
	<-done
	child.Store(0)
	b.cmd = nil
}

func pct(sorted []int64, p float64) float64 {
	if len(sorted) == 0 {
		return 0
	}
	return float64(sorted[min(int(p*float64(len(sorted))), len(sorted)-1)]) / 1e3
}

// spread adds p50, p99 and the worst value in microseconds.
func spread(v map[string]float64, name string, x []int64) {
	slices.Sort(x)
	v[name+"_p50_us"], v[name+"_p99_us"], v[name+"_max_us"] = pct(x, 0.50), pct(x, 0.99), pct(x, 1)
}

// metered runs load and reports CPU (one second of tail included), peaks and how much of the machine
// went to anything but the harness and the target.
func (b *bench) metered(v map[string]float64, load func()) float64 {
	b.busy = quiet()
	var self0, self1 syscall.Rusage
	syscall.Getrusage(syscall.RUSAGE_SELF, &self0)
	before, w := treeStat(b.pids), watch(b.pids)
	b0, a0 := hostTicks()
	load()
	b1, a1 := hostTicks()
	syscall.Getrusage(syscall.RUSAGE_SELF, &self1)
	during := treeStat(b.pids).CPU - before.CPU
	own := during + seconds(self1.Utime) + seconds(self1.Stime) - seconds(self0.Utime) - seconds(self0.Stime)
	total := float64(max(a1-a0, 1)) / 100 // both systems count 100 ticks per CPU second
	b.other = max(0, (float64(b1-b0)/100-own)/total*100)
	if len(b.pids) == 0 {
		w.done()
		return 0
	}
	time.Sleep(time.Second)
	peak := w.done()
	v["peak_rss_mb"], v["peak_private_mb"], v["peak_threads"], v["peak_processes"] = peak.RSSMB, peak.PrivateMB, float64(peak.Threads), float64(peak.Procs)
	v["cpu_s"] = treeStat(b.pids).CPU - before.CPU
	return v["cpu_s"]
}

func seconds(t syscall.Timeval) float64 { return float64(t.Sec) + float64(t.Usec)/1e6 }

// steadily repeats a cell while other work on the machine took more than maxOther percent of it and
// records the quietest attempt.
func (b *bench) steadily(name string, attempts int, measure func() (map[string]float64, *tally)) {
	var bestV map[string]float64
	var bestT *tally
	busy, other := 0.0, 0.0
	n := 0
	for n < attempts {
		v, t := measure()
		n++
		if bestV == nil || b.other < other {
			bestV, bestT, busy, other = v, t, b.busy, b.other
		}
		if other <= *maxOther {
			break
		}
	}
	b.busy, b.other, b.tries = busy, other, n
	b.add(name, bestV, bestT)
}

func (b *bench) run() {
	t := b.t
	b.pids = t.PIDs
	if len(t.Cmd) > 0 {
		os.MkdirAll(filepath.Join(work, "run"), 0o755)
		b.f.mu.Lock()
		b.f.sent = bill{}
		b.f.mu.Unlock()
		cold := b.install()
		b.stop()
		warm := b.start()
		b.add("start", map[string]float64{"cold_ms": float64(cold.Microseconds()) / 1e3, "warm_ms": float64(warm.Microseconds()) / 1e3}, nil)
	}
	defer func() {
		if d, err := time.ParseDuration(t.Drain); err == nil {
			time.Sleep(d)
		}
		b.stop()
		if len(t.Journal) > 0 {
			b.journal()
		}
	}()
	if len(b.pids) > 0 {
		b.settle()
	}
	if b.want("latency") {
		for _, api := range []int{apiMessages, apiResponses, apiChat} {
			if b.has(api) {
				// One quiet stream at a time, then a busy small team: 100 streams at 20 ms per token.
				b.latency(api, 1, 40, 5*time.Millisecond, 0, 10)
				b.latency(api, 100, 100, 20*time.Millisecond, 20*time.Millisecond, 1)
			}
		}
		// A big installation: 1,000 streams that begin within a second, ten tokens a second each.
		if b.has(apiMessages) {
			b.latency(apiMessages, 1000, 50, 100*time.Millisecond, time.Second, 1)
		} else {
			b.latency(apiChat, 1000, 50, 100*time.Millisecond, time.Second, 1)
		}
	}
	if b.want("rps") {
		b.rate(apiChat, 32, steadyRate)
		for _, conns := range []int{1, 16, 128} {
			b.rate(apiChat, conns, 0)
		}
		for _, api := range []int{apiMessages, apiResponses, apiEmbeddings} {
			b.rate(api, 16, 0)
		}
	}
	// It would run out of ports long before 100,000 requests, or out of time.
	if b.want("many") && len(b.pids) > 0 && !b.hangs && (b.rps == 0 || float64(*many)/b.rps < manyFor.Seconds()) {
		b.crowd()
	}
	if b.want("body") {
		b.bigBody()
	}
	if b.want("hold") && b.round < *holdEvery {
		for s := range strings.SplitSeq(*holdF, ",") {
			n, _ := strconv.Atoi(s)
			b.hold(n)
		}
	}
	if len(b.pids) > 0 {
		b.state("after", 10*time.Second, map[string]float64{}, nil)
	}
}

// settle waits until work left over from the start is done and -rest has passed, then records the
// state at rest.
func (b *bench) settle() {
	begin := time.Now()
	settled := 0.0
	last := treeStat(b.pids)
	for {
		at := time.Now()
		time.Sleep(3 * time.Second)
		s := treeStat(b.pids)
		burn := (s.CPU - last.CPU) / time.Since(at).Seconds()
		last = s
		if burn >= 0.02 {
			settled = time.Since(begin).Seconds()
		}
		if (burn < 0.02 || time.Since(begin) > 2*time.Minute) && time.Since(b.begun) > *rest {
			b.add("idle", map[string]float64{"rss_mb": s.RSSMB, "private_mb": s.PrivateMB, "threads": float64(s.Threads), "processes": float64(s.Procs), "cpu_ms_per_s": burn * 1e3, "settled_after_s": settled}, nil)
			return
		}
	}
}

// state records memory now, after pause.
func (b *bench) state(name string, pause time.Duration, v map[string]float64, t *tally) {
	time.Sleep(pause)
	s := treeStat(b.pids)
	v["rss_mb"], v["private_mb"], v["threads"], v["processes"] = s.RSSMB, s.PrivateMB, float64(s.Threads), float64(s.Procs)
	b.add(name, v, t)
}

// manyFor is the longest that crowd may take.
const manyFor = 10 * time.Minute

// crowd sends -many small requests on 16 connections until every one of them is answered, which is the
// rate a gateway can keep up, and then reads its memory.
func (b *bench) crowd() {
	api := b.probeAPI()
	b.busy = quiet()
	r := deliver(b.t.ep, getShape(api, false, smallTokens), b.req(api, false, 0), 16, *many, manyFor)
	if r.Total < *many {
		b.add("many", map[string]float64{"requests": float64(r.Total)}, &r.Tally)
		return
	}
	b.state("many", 10*time.Second, map[string]float64{"requests": float64(r.Total), "rps": r.RPS}, &r.Tally)
}

// journal compares what the gateway wrote down with what the provider billed.
func (b *bench) journal() {
	out := b.hook("journal", b.t.Journal)
	f := strings.Split(out, "|")
	if len(f) != 5 {
		die("%s: journal printed %q, want rows|input|cached|output|picodollars", b.t.Name, out)
	}
	sent := b.f.billed()
	v := map[string]float64{}
	for i, want := range []int64{sent.Rows, sent.Input, sent.Cached, sent.Output, sent.Cost} {
		got, err := strconv.ParseFloat(f[i], 64)
		if err != nil {
			die("%s: journal: %v", b.t.Name, err)
		}
		name := []string{"rows", "input", "cached", "output", "cost"}[i]
		v[name+"_sent"], v[name+"_kept"], v[name+"_pct"] = float64(want), got, got/float64(want)*100
	}
	b.add("journal", v, nil)
}

func (b *bench) latency(api, conns, tokens int, gap, ramp time.Duration, times int) {
	sh, req := getShape(api, true, tokens), b.req(api, true, 4096)
	streams(b.t.ep, sh, req, min(conns, 100), 0, 0, 2) // warm the path
	b.steadily(fmt.Sprintf("stream/%s/%d", apiNames[api], conns), 5, func() (map[string]float64, *tally) {
		var r streamResult
		v := map[string]float64{}
		cpu := b.metered(v, func() { r = streams(b.t.ep, sh, req, conns, gap, ramp, times) })
		spread(v, "first", r.First)
		spread(v, "chunk", r.Chunk)
		v["chunks"], v["burst"] = float64(len(r.Chunk)), float64(r.Burst)
		if len(b.pids) > 0 && len(r.Chunk) > 0 {
			v["cpu_s_per_1000_chunks"] = cpu / float64(len(r.Chunk)) * 1000
		}
		return v, &r.Tally
	})
}

// steadyRate is far above what a small team sends and far below saturation.
const steadyRate = 300

// rate runs small calls on conns connections, as fast as they go or at perSecond.
func (b *bench) rate(api, conns, perSecond int) {
	if !b.has(api) {
		return
	}
	name := fmt.Sprintf("rps/%s/%d", apiNames[api], conns)
	if perSecond > 0 {
		name = fmt.Sprintf("steady/%s/%d", apiNames[api], perSecond)
	}
	b.steadily(name, 3, func() (map[string]float64, *tally) {
		var r closedResult
		v := map[string]float64{}
		cpu := b.metered(v, func() {
			r = drive(b.t.ep, getShape(api, false, smallTokens), b.req(api, false, 0), conns, perSecond, *warm, *window)
		})
		v["rps"] = r.RPS
		if api == apiChat && conns == 16 {
			b.rps = r.RPS
		}
		spread(v, "lat", r.Latency)
		if len(b.pids) > 0 && r.Total > 0 {
			v["cpu_s_per_1000"] = cpu / float64(r.Total) * 1000
		}
		b.hangs = b.hangs || r.Tally.Closed > r.Tally.ok()/2
		if r.Tally.Closed > 2000 {
			// A gateway that closes after every answer leaves its ports in TIME_WAIT (2 x 15 s on macOS).
			time.Sleep(31 * time.Second)
		}
		return v, &r.Tally
	})
}

func (b *bench) bigBody() {
	api := apiMessages
	if !b.has(api) {
		api = b.probeAPI()
	}
	req := b.req(api, true, 10<<20)
	b.steadily("body10mb/"+apiNames[api], 3, func() (map[string]float64, *tally) {
		v := map[string]float64{"body_mb": float64(len(req.body)) / (1 << 20)}
		var r streamResult
		cpu := b.metered(v, func() { r = streams(b.t.ep, getShape(api, true, smallTokens), req, 1, 0, 0, 10) })
		spread(v, "first", r.First)
		if len(b.pids) > 0 {
			v["cpu_ms_per_request"] = cpu * 1e3 / 10
		}
		return v, &r.Tally
	})
}

// hold keeps n slow streams open together for hold-for, one token every 500 ms.
func (b *bench) hold(n int) {
	const gap = 500 * time.Millisecond
	api := apiMessages
	if !b.has(api) {
		api = apiChat
	}
	ramp := time.Duration(n) * time.Millisecond
	tokens := int((*holdFor + ramp) / gap)
	b.steadily(fmt.Sprintf("hold/%d", n), 2, func() (map[string]float64, *tally) {
		v := map[string]float64{}
		var r streamResult
		b.f.peak.Store(0)
		cpu := b.metered(v, func() { r = streams(b.t.ep, getShape(api, true, tokens), b.req(api, true, 4096), n, gap, ramp, 1) })
		v["open_at_once"] = float64(b.f.peak.Load())
		spread(v, "first", r.First)
		spread(v, "chunk", r.Chunk)
		v["chunks"] = float64(len(r.Chunk))
		if len(b.pids) > 0 {
			v["cpu_pct_of_core"] = cpu / (*holdFor + ramp).Seconds() * 100
		}
		return v, &r.Tally
	})
}
