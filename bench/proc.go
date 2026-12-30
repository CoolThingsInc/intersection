package main

import (
	"sync"
	"time"
)

type procSample struct {
	Procs     int     `json:"processes"`
	Threads   int     `json:"threads"`
	RSSMB     float64 `json:"rss_mb"`
	PrivateMB float64 `json:"private_mb"`
	CPU       float64 `json:"cpu_s"`
}

// tree lists the given processes and everything they started.
func tree(pids []int) []int {
	var all []int
	seen := map[int]bool{}
	queue := append([]int(nil), pids...)
	for len(queue) > 0 {
		pid := queue[0]
		queue = queue[1:]
		if !seen[pid] {
			seen[pid] = true
			all = append(all, pid)
			queue = append(queue, childPids(pid)...)
		}
	}
	return all
}

// treeStat sums the given processes and everything they started.
func treeStat(pids []int) procSample {
	var t procSample
	for _, pid := range tree(pids) {
		if s, ok := procStat(pid); ok {
			t.Procs += s.Procs
			t.Threads += s.Threads
			t.RSSMB += s.RSSMB
			t.PrivateMB += s.PrivateMB
			t.CPU += s.CPU
		}
	}
	return t
}

// watcher samples the tree every 100 ms and keeps the peaks.
type watcher struct {
	stop chan struct{}
	wg   sync.WaitGroup
	peak procSample
}

func watch(pids []int) *watcher {
	w := &watcher{stop: make(chan struct{})}
	if len(pids) == 0 {
		return w
	}
	w.wg.Go(func() {
		for {
			s := treeStat(pids)
			w.peak.Procs = max(w.peak.Procs, s.Procs)
			w.peak.Threads = max(w.peak.Threads, s.Threads)
			w.peak.RSSMB = max(w.peak.RSSMB, s.RSSMB)
			w.peak.PrivateMB = max(w.peak.PrivateMB, s.PrivateMB)
			select {
			case <-w.stop:
				return
			case <-time.After(100 * time.Millisecond):
			}
		}
	})
	return w
}

func (w *watcher) done() procSample {
	close(w.stop)
	w.wg.Wait()
	return w.peak
}
