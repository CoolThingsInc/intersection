package tls

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func resident() float64 {
	pid := strconv.Itoa(way.cmd.Process.Pid)
	if raw, err := os.ReadFile("/proc/" + pid + "/status"); err == nil {
		_, rest, _ := strings.Cut(string(raw), "VmRSS:")
		kb, _ := strconv.ParseFloat(strings.Fields(rest)[0], 64)
		return kb / 1024
	}
	out, _ := exec.Command("ps", "-o", "rss=", "-p", pid).Output()
	kb, _ := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	return kb / 1024
}

func middle(d []time.Duration) string {
	slices.Sort(d)
	return fmt.Sprintf("p50 %s, p99 %s", d[len(d)/2].Round(time.Microsecond), d[len(d)*99/100].Round(time.Microsecond))
}

// Numbers for a release build: `tests/tls/build --release`, then `go test -run TestMeasure -measure -v .`
func TestMeasure(t *testing.T) {
	if !*measure {
		t.Skip("-measure")
	}
	p := start(t, how{conf: secure(good())})
	plain := start(t, how{})
	apply(t, place{ID: "tls", Address: p.at("127.0.0.1")}, place{ID: "plain", Address: fmt.Sprintf("http://127.0.0.1:%d", plain.port)})
	t.Logf("memory at rest: %.1f MB", resident())
	for _, to := range []string{"plain", "tls"} {
		var again, fresh []time.Duration
		for range 2000 {
			again = append(again, post(t, to, "", small).took)
		}
		for range 300 {
			post(t, to, "do=last&ms=1", small)
			time.Sleep(4 * time.Millisecond)
			fresh = append(fresh, post(t, to, "", small).took)
		}
		began := time.Now()
		r, err := client.Do(request(to, "do=big&mb=1024", small))
		if err != nil {
			t.Fatal(err)
		}
		n, _ := io.Copy(io.Discard, r.Body)
		r.Body.Close()
		t.Logf("%s: whole request %s; over a new connection %s; one answer %.0f MB/s", to, middle(again), middle(fresh), float64(n)/1e6/time.Since(began).Seconds())
	}
	for _, many := range []int{100, 1000} {
		var wg sync.WaitGroup
		var lock sync.Mutex
		var firsts []time.Duration
		for i := range many {
			if i%50 == 49 { // a Mac refuses more than 128 unanswered connections
				time.Sleep(20 * time.Millisecond)
			}
			wg.Go(func() {
				at := time.Now()
				r, err := client.Do(request("tls", "do=stream&n=6&ms=1000", small))
				if err != nil {
					t.Error(err)
					return
				}
				lock.Lock()
				firsts = append(firsts, time.Since(at))
				lock.Unlock()
				io.Copy(io.Discard, r.Body)
				r.Body.Close()
			})
		}
		time.Sleep(4 * time.Second)
		lock.Lock()
		t.Logf("%d streams begun at once: headers %s; memory %.1f MB", many, middle(firsts), resident())
		lock.Unlock()
		wg.Wait()
	}
}
