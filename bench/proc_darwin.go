package main

/*
#include <libproc.h>
#include <mach/mach_host.h>
#include <mach/mach_init.h>
#include <mach/mach_time.h>
#include <sys/resource.h>

static double ticks_to_ns(void) {
	mach_timebase_info_data_t t;
	mach_timebase_info(&t);
	return (double)t.numer / (double)t.denom;
}

static int usage_of(int pid, struct rusage_info_v4 *out) {
	return proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)out);
}

static void host_ticks(unsigned long long *busy, unsigned long long *all) {
	host_cpu_load_info_data_t c;
	mach_msg_type_number_t n = HOST_CPU_LOAD_INFO_COUNT;
	host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, (host_info_t)&c, &n);
	*busy = (unsigned long long)c.cpu_ticks[CPU_STATE_USER] + c.cpu_ticks[CPU_STATE_SYSTEM] + c.cpu_ticks[CPU_STATE_NICE];
	*all = *busy + c.cpu_ticks[CPU_STATE_IDLE];
}
*/
import "C"

import "unsafe"

var tickNS = float64(C.ticks_to_ns())

// procStat reads one process. PrivateMB is phys_footprint, which also counts compressed pages.
func procStat(pid int) (procSample, bool) {
	var ti C.struct_proc_taskinfo
	if C.proc_pidinfo(C.int(pid), C.PROC_PIDTASKINFO, 0, unsafe.Pointer(&ti), C.int(unsafe.Sizeof(ti))) <= 0 {
		return procSample{}, false
	}
	var ru C.struct_rusage_info_v4
	if C.usage_of(C.int(pid), &ru) != 0 {
		return procSample{}, false
	}
	return procSample{
		Procs:     1,
		Threads:   int(ti.pti_threadnum),
		RSSMB:     float64(ti.pti_resident_size) / (1 << 20),
		PrivateMB: float64(ru.ri_phys_footprint) / (1 << 20),
		CPU:       float64(ti.pti_total_user+ti.pti_total_system) * tickNS / 1e9,
	}, true
}

func childPids(pid int) []int {
	buf := make([]C.int, 1024)
	n := int(C.proc_listchildpids(C.pid_t(pid), unsafe.Pointer(&buf[0]), C.int(len(buf)*4)))
	var out []int
	for i := range min(max(n, 0), len(buf)) {
		out = append(out, int(buf[i]))
	}
	return out
}

// hostTicks returns the busy and the total CPU ticks of the machine.
func hostTicks() (busy, all uint64) {
	var b, a C.ulonglong
	C.host_ticks(&b, &a)
	return uint64(b), uint64(a)
}
