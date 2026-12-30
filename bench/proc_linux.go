package main

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// procStat reads one process. PrivateMB is Private_Clean + Private_Dirty from smaps_rollup.
func procStat(pid int) (procSample, bool) {
	raw, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return procSample{}, false
	}
	f := strings.Fields(string(raw[strings.LastIndexByte(string(raw), ')')+1:]))
	num := func(i int) float64 { v, _ := strconv.ParseFloat(f[i], 64); return v }
	s := procSample{
		Procs:   1,
		Threads: int(num(17)),
		RSSMB:   num(21) * float64(os.Getpagesize()) / (1 << 20),
		CPU:     (num(11) + num(12)) / 100, // USER_HZ is 100 on every Linux ABI
	}
	if raw, err := os.ReadFile(fmt.Sprintf("/proc/%d/smaps_rollup", pid)); err == nil {
		for line := range strings.Lines(string(raw)) {
			if strings.HasPrefix(line, "Private_Clean:") || strings.HasPrefix(line, "Private_Dirty:") {
				v, _ := strconv.ParseFloat(strings.Fields(line)[1], 64)
				s.PrivateMB += v / 1024
			}
		}
	}
	return s, true
}

func childPids(pid int) []int {
	var out []int
	tasks, _ := os.ReadDir(fmt.Sprintf("/proc/%d/task", pid))
	for _, t := range tasks {
		raw, _ := os.ReadFile(fmt.Sprintf("/proc/%d/task/%s/children", pid, t.Name()))
		for _, p := range strings.Fields(string(raw)) {
			v, _ := strconv.Atoi(p)
			out = append(out, v)
		}
	}
	return out
}

// hostTicks returns the busy and the total CPU ticks of the machine.
func hostTicks() (busy, all uint64) {
	raw, _ := os.ReadFile("/proc/stat")
	line, _, _ := strings.Cut(string(raw), "\n")
	for i, f := range strings.Fields(line)[1:] {
		v, _ := strconv.ParseUint(f, 10, 64)
		if i < 8 { // guest time is already inside user time
			all += v
			if i != 3 && i != 4 {
				busy += v
			}
		}
	}
	return busy, all
}
