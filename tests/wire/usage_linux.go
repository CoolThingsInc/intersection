package wire

import (
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// usageOf reads a process's memory in use, its peak, and the CPU time it has spent.
func usageOf(pid int) (now, peak uint64, cpu time.Duration) {
	status, _ := os.ReadFile(fmt.Sprintf("/proc/%d/status", pid))
	for line := range strings.Lines(string(status)) {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		kb, _ := strconv.ParseUint(f[1], 10, 64)
		switch f[0] {
		case "RssAnon:":
			now = kb << 10
		case "VmHWM:":
			peak = kb << 10
		}
	}
	stat, _ := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	// The name in parentheses may hold blanks. User and system time are fields 14 and 15, in 1/100 s.
	_, rest, _ := strings.Cut(string(stat), ") ")
	if f := strings.Fields(rest); len(f) > 12 {
		user, _ := strconv.ParseInt(f[11], 10, 64)
		system, _ := strconv.ParseInt(f[12], 10, 64)
		cpu = time.Duration(user+system) * 10 * time.Millisecond
	}
	return now, peak, cpu
}

// inUse is the memory that the process has not given back: here the same as [usageOf] says.
func inUse(pid int) uint64 { now, _, _ := usageOf(pid); return now }

// threadsOf says in which system call every thread waits, for a gateway that does not end.
func threadsOf(pid int) string {
	var all []string
	tasks, _ := filepath.Glob(fmt.Sprintf("/proc/%d/task/*", pid))
	for _, task := range tasks {
		name, _ := os.ReadFile(task + "/comm")
		call, _ := os.ReadFile(task + "/syscall")
		all = append(all, strings.TrimSpace(string(name))+": "+strings.TrimSpace(string(call)))
	}
	return strings.Join(all, "\n")
}

// theirEnd finds the end of a connection that another process has. The answer says whether it still holds it, also when
// the connection is dead. Its port would not tell: Linux lets several connections share one.
func theirEnd(pid int, c *net.TCPConn) (holds func() bool) {
	table, _ := os.ReadFile("/proc/net/tcp")
	theirs, ours := fmt.Sprintf(":%04X", c.RemoteAddr().(*net.TCPAddr).Port), fmt.Sprintf(":%04X", c.LocalAddr().(*net.TCPAddr).Port)
	socket := ""
	for line := range strings.Lines(string(table)) {
		if f := strings.Fields(line); strings.HasSuffix(f[1], theirs) && strings.HasSuffix(f[2], ours) {
			socket = "socket:[" + f[9] + "]"
		}
	}
	return func() bool {
		files, _ := filepath.Glob(fmt.Sprintf("/proc/%d/fd/*", pid))
		for _, file := range files {
			if to, _ := os.Readlink(file); to == socket {
				return true
			}
		}
		return false
	}
}

// smallPackets lets a connection over 127.0.0.1 have packets as a real network has them. There they are of 64 KB, and to
// a client that has less room Linux sends a piece every 200 ms, whoever the server is.
func smallPackets(_, _ string, c syscall.RawConn) error {
	return c.Control(func(fd uintptr) { syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_MAXSEG, 1400) })
}
