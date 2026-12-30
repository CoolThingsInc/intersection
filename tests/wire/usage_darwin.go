package wire

/*
#include <libproc.h>
#include <mach/mach_time.h>
#include <sys/resource.h>
static int usage(int pid, unsigned long long *now, unsigned long long *peak, unsigned long long *cpu_ns) {
	struct rusage_info_v4 ri;
	if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&ri) != 0) return -1;
	mach_timebase_info_data_t tb;
	mach_timebase_info(&tb);
	*now = ri.ri_phys_footprint;
	*peak = ri.ri_lifetime_max_phys_footprint;
	*cpu_ns = (ri.ri_user_time + ri.ri_system_time) * tb.numer / tb.denom;
	return 0;
}
*/
import "C"

import (
	"context"
	"net"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// usageOf reads a process's memory in use, its peak, and the CPU time it has spent.
func usageOf(pid int) (now, peak uint64, cpu time.Duration) {
	var n, p, c C.ulonglong
	C.usage(C.int(pid), &n, &p, &c)
	return uint64(n), uint64(p), time.Duration(c)
}

// inUse is the memory that the process has not given back. Apple's allocator keeps blocks that were freed with all their
// pages, hundreds of megabytes of them; the one in our image returns a large block to the system at once.
func inUse(pid int) uint64 {
	now, _, _ := usageOf(pid)
	out, _ := exec.Command("vmmap", "-summary", strconv.Itoa(pid)).Output()
	for line := range strings.Lines(string(out)) {
		_, sizes, empty := strings.Cut(line, "(empty)")
		if f := strings.Fields(sizes); empty && strings.HasPrefix(line, "Malloc") && len(f) > 3 {
			for _, size := range f[2:4] { // after virtual and resident come dirty and swapped: 342.3M
				n, _ := strconv.ParseFloat(size[:len(size)-1], 64)
				now -= min(now, uint64(n*float64(uint64(1)<<map[byte]int{'K': 10, 'M': 20, 'G': 30}[size[len(size)-1]])))
			}
		}
	}
	return now
}

// threadsOf says what every thread is doing, for a gateway that does not end.
func threadsOf(pid int) string {
	out, _ := exec.Command("sample", strconv.Itoa(pid), "1", "-mayDie").Output()
	_, graph, _ := strings.Cut(string(out), "Call graph:")
	graph, _, _ = strings.Cut(graph, "Total number in stack")
	return graph
}

// theirEnd: whoever holds the other end of a connection, alive or dead, has its port, and nobody else can listen there.
func theirEnd(_ int, c *net.TCPConn) (holds func() bool) {
	// Otherwise Go shares the port with whoever has it.
	alone := net.ListenConfig{Control: func(_, _ string, c syscall.RawConn) error {
		return c.Control(func(fd uintptr) { syscall.SetsockoptInt(int(fd), syscall.SOL_SOCKET, syscall.SO_REUSEADDR, 0) })
	}}
	return func() bool {
		ln, err := alone.Listen(context.Background(), "tcp4", c.RemoteAddr().String())
		if err == nil {
			ln.Close()
		}
		return err != nil
	}
}

// smallPackets is for Linux.
var smallPackets func(network, address string, c syscall.RawConn) error
