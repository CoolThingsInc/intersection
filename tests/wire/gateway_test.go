// Package wire drives a running gateway over raw sockets: a scripted provider behind it, clients that
// see every byte in front of it, and a scripted console at its side. `mise run wire` builds and runs it.
package wire

import (
	"bufio"
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

var (
	long    = flag.Bool("long", false, "also run what takes minutes: silence, slow clients, soak")
	measure = flag.Bool("measure", false, "also measure latency, CPU and memory")
	beside  = flag.Bool("beside", false, "take other ports, so that a second run of this suite has room")
	binary  = flag.String("ix", "../../out/ix-wire", "the gateway to test")
)

// Every port of the suite. Tests that need a gateway of their own take one of the spare rows.
const spares = 5

var (
	providerPort = 18101
	deadPort     = 18119 // nothing listens here
	keptPort     = 18100 // a provider of its own, whose connections are counted
	agedPort     = 18099 // the same for the test of their age, which takes minutes beside the first
	firstPort    = 18102 // gateway n, its console and its management: firstPort + 3n
	// For a second gateway on the port of the first.
	secondConsole = firstPort + 3*spares
)

var (
	up   *provider
	gate *gateway
	// free hands out the rows of ports.
	free = make(chan int, spares)
)

func TestMain(m *testing.M) {
	flag.Parse()
	if *beside {
		for _, port := range []*int{&providerPort, &deadPort, &keptPort, &agedPort, &firstPort, &secondConsole} {
			*port += 80
		}
	}
	os.Exit(run(m))
}

func run(m *testing.M) int {
	var err error
	if up, err = startProvider(fmt.Sprintf("127.0.0.1:%d", providerPort)); err != nil {
		fmt.Println(err)
		return 1
	}
	for i := range spares {
		free <- i
	}
	if gate, err = start(nil); err != nil {
		fmt.Println("the gateway did not start:", err)
		return 1
	}
	code := m.Run()
	// A gateway that died, complained or cannot end is a failure whatever the tests say.
	exit, lines := gate.stop()
	if exit != 0 || len(lines) > 0 {
		fmt.Printf("FAIL: the gateway ended with status %d and said:\n%s\n", exit, strings.Join(lines, "\n"))
		return 1
	}
	return code
}

type gateway struct {
	addr    string
	console *provider
	cmd     *exec.Cmd
	done    chan struct{}
	mu      sync.Mutex
	said    []string
	project string
	// What it says when the system allows it few open files.
	narrow string
}

// row is the place of one gateway: its ports and its console.
type row struct {
	n, port int
	console *provider
}

func takeRow() (row, error) {
	r := row{n: <-free}
	r.port = firstPort + 3*r.n
	var err error
	// The test before may have closed its console a moment ago, and the port is free a moment later.
	for range 100 {
		if r.console, err = startProvider(fmt.Sprintf("127.0.0.1:%d", r.port+1)); err == nil {
			r.console.behind = fmt.Sprintf("127.0.0.1:%d", r.port+2)
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	return r, err
}

func (r row) back() { r.console.close(); free <- r.n }

// start runs a gateway of its own and waits until it answers. Arguments like `NAME=value` are settings, `nofile=N` is
// how many files it may open, the rest follow `serve`. front: a port that is already open, as a supervisor hands it over.
func start(front *os.File, args ...string) (*gateway, error) { return startWith(up, front, args...) }

func startWith(p *provider, front *os.File, args ...string) (*gateway, error) {
	r, err := takeRow()
	if err != nil {
		return nil, err
	}
	g, err := r.start(front, args...)
	if err != nil {
		r.back()
		return nil, err
	}
	go func() { <-g.done; r.back() }()
	if err = g.api("PUT", "/place", settings{"address": "http://" + p.addr}, nil); err == nil {
		err = g.addProject()
	}
	if err != nil {
		// Nobody else will end it, and the next test waits for its ports.
		g.cmd.Process.Kill()
		<-g.done
		return nil, err
	}
	return g, nil
}

func (r row) start(front *os.File, args ...string) (*gateway, error) {
	dir, err := os.MkdirTemp("", "ix-wire")
	if err != nil {
		return nil, err
	}
	g := &gateway{addr: fmt.Sprintf("127.0.0.1:%d", r.port), console: r.console, done: make(chan struct{})}
	// Whatever else begins with IX_ would be refused as an unknown setting.
	env := slices.DeleteFunc(os.Environ(), func(v string) bool { return strings.HasPrefix(v, "IX_") })
	env = append(env, fmt.Sprintf("IX_LISTEN=%d", r.port), "IX_DATA="+dir, "IX_ASSETS=../..", "CONSOLE_ADDRESS="+r.console.addr)
	words := []string{*binary, "serve"}
	for _, a := range args {
		if n, few := strings.CutPrefix(a, "nofile="); few {
			words = append([]string{"/bin/sh", "-c", `ulimit -n "$0" && exec "$@"`, n}, words...)
		} else if strings.Contains(a, "=") {
			env = append(env, a)
		} else {
			words = append(words, a)
		}
	}
	g.cmd = exec.Command(words[0], words[1:]...)
	if front != nil {
		env = append(env, "LISTEN_FDS=1")
		g.cmd.ExtraFiles = []*os.File{front}
	}
	g.cmd.Env = env
	stderr, err := g.cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := g.cmd.Start(); err != nil {
		return nil, err
	}
	ready := make(chan struct{})
	go func() {
		lines := bufio.NewScanner(stderr)
		for lines.Scan() {
			if strings.HasPrefix(lines.Text(), "ix: ready") {
				close(ready)
				continue
			}
			// It was asked to end, says by whom, and that it has. Everything else is a complaint.
			if strings.HasPrefix(lines.Text(), "ix: ending, because SIGTERM") || lines.Text() == "ix: ended" {
				continue
			}
			g.mu.Lock()
			// True on a computer that allows few open files, whether a test asked for that or not.
			if strings.HasPrefix(lines.Text(), "ix: the system allows") {
				g.narrow = lines.Text()
			} else {
				g.said = append(g.said, lines.Text())
			}
			g.mu.Unlock()
		}
		g.cmd.Wait()
		os.RemoveAll(dir)
		close(g.done)
	}()
	select {
	case <-ready:
		return g, nil
	case <-g.done:
		return nil, fmt.Errorf("it ended with status %d: %s", g.cmd.ProcessState.ExitCode(), g.lines())
	case <-time.After(10 * time.Second):
		g.cmd.Process.Kill()
		<-g.done
		return nil, fmt.Errorf("not ready in 10 seconds")
	}
}

func (g *gateway) lines() string {
	g.mu.Lock()
	defer g.mu.Unlock()
	return strings.Join(g.said, "\n")
}

// stop asks for an orderly end and returns the exit status and everything the gateway complained about.
func (g *gateway) stop() (int, []string) {
	g.cmd.Process.Signal(syscall.SIGTERM)
	select {
	case <-g.done:
	case <-time.After(20 * time.Second):
		where := threadsOf(g.cmd.Process.Pid)
		g.cmd.Process.Kill()
		<-g.done
		g.said = append(g.said, "it did not end in 20 seconds", where)
	}
	return g.cmd.ProcessState.ExitCode(), g.said
}

// own runs a gateway for one test.
func own(t testing.TB, args ...string) *gateway {
	t.Helper()
	return ownWith(t, up, args...)
}

func ownWith(t testing.TB, p *provider, args ...string) *gateway {
	t.Helper()
	g, err := startWith(p, nil, args...)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { g.cmd.Process.Kill(); <-g.done })
	return g
}

// The API, on the same port as everything else.

func (g *gateway) api(method, path string, body, into any) error {
	var raw []byte
	if body != nil {
		raw, _ = json.Marshal(body)
	}
	req, err := http.NewRequest(method, "http://"+g.addr+"/api"+path, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer ixa_wire")
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	got, _ := io.ReadAll(resp.Body)
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("%s %s: %s: %s", method, path, resp.Status, got)
	}
	if text, ok := into.(*string); ok {
		*text = string(got)
	} else if into != nil {
		return json.Unmarshal(got, into)
	}
	return nil
}

func (g *gateway) must(t testing.TB, method, path string, body, into any) {
	t.Helper()
	if err := g.api(method, path, body, into); err != nil {
		t.Fatal(err)
	}
}

func (g *gateway) addProject() error {
	var made struct{ ID string }
	err := g.api("POST", "/projects", map[string]any{"name": "Wire", "id": "wire"}, &made)
	g.project = made.ID
	return err
}

type key struct{ id, secret string }

type settings map[string]any

const sigterm = syscall.SIGTERM

// key makes a key of its own for a test, so that tests can switch it off or limit it.
func (g *gateway) key(t testing.TB, change settings) key {
	t.Helper()
	limits := change["limits"]
	delete(change, "limits")
	if limits == nil {
		limits = []any{}
	}
	var made struct{ ID string }
	g.must(t, "POST", "/keys", settings{
		"name": t.Name(), "owner": settings{"kind": "project", "id": g.project}, "limits": limits, "expires_at": nil,
	}, &made)
	var device struct{ Secret string }
	g.must(t, "POST", "/keys/"+made.ID+"/devices", settings{"name": "Server"}, &device)
	if len(change) > 0 {
		g.must(t, "PATCH", "/keys/"+made.ID, change, nil)
	}
	return key{made.ID, device.Secret}
}

// provider adds a provider with n accounts and returns the accounts' ids, best first.
func (g *gateway) provider(t testing.TB, id string, n int, kind ...string) []string {
	t.Helper()
	g.must(t, "POST", "/providers", settings{"id": id, "name": id, "kind": append(kind, "compatible")[0]}, nil)
	var accounts []string
	for i := range n {
		var made struct{ ID string }
		g.must(t, "POST", "/providers/"+id+"/accounts", settings{"name": fmt.Sprint(i), "secret": "s"}, &made)
		accounts = append(accounts, made.ID)
	}
	return accounts
}

// place puts an account somewhere else than the scripted provider. "none": it has no credential.
func (g *gateway) place(t testing.TB, account, address string) {
	t.Helper()
	g.must(t, "PUT", "/accounts/"+account+"/place", settings{"address": strings.TrimPrefix(address, "none")}, nil)
}

// number is our number of a request that has reached the provider.
func (g *gateway) number(t testing.TB, c *call) string {
	t.Helper()
	_, id, _ := strings.Cut(c.target, "case=")
	id, _, _ = strings.Cut(id, "&")
	var found struct{ ID string }
	g.must(t, "GET", "/cases/"+id, nil, &found)
	return found.ID
}

// record is what the journal says about a request.
type record struct {
	Status            string
	Reason            string
	HTTPStatus        int `json:"http_status"`
	Method, Path      string
	Provider, Model   string
	Asked, Account    string
	Client, IP        string
	Key, Project      struct{ ID string }
	ProviderRequestID string `json:"provider_request_id"`
	StoppedBy         string `json:"stopped_by"`
	Details           string
	// Trace is how many microseconds after its arrival something happened to the request.
	Trace struct{ Checked, Sent int } `json:"trace_us"`
	// AnsweredBy is empty when the first account did.
	AnsweredBy    string `json:"answered_by"`
	AnsweredModel string `json:"answered_model"`
	Attempts      []struct {
		Account string
		Status  int
		Why     string
		Us      int
	}
}

// journal waits until the request is over and reads its record.
func (g *gateway) journal(t testing.TB, id string) record {
	t.Helper()
	if !strings.HasPrefix(id, "ixr_") || len(id) != 30 {
		t.Fatalf("not a request number: %q", id)
	}
	var r record
	var err error
	for range 200 {
		r = record{}
		if err = g.api("GET", "/requests/"+id, nil, &r); err == nil && r.Status != "running" {
			return r
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("no finished record of %s: %v, status %q", id, err, r.Status)
	return r
}

// rows is everything the journal knows of a key.
func (g *gateway) rows(t testing.TB, k key) (all []record) {
	t.Helper()
	g.must(t, "GET", "/keys/"+k.id+"/requests", nil, &all)
	return all
}

// expect compares how a request ended with how it should have.
func (g *gateway) expect(t testing.TB, id, status, reason string) record {
	t.Helper()
	r := g.journal(t, id)
	if r.Status != status || r.Reason != reason {
		t.Errorf("the journal says %s %q, not %s %q", r.Status, r.Reason, status, reason)
	}
	return r
}
