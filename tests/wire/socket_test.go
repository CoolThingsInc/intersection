package wire

import (
	"fmt"
	"net"
	"os"
	"os/signal"
	"syscall"
	"testing"
	"time"
)

// A supervisor keeps the port open while gateways come and go.

func TestInheritedPort(t *testing.T) {
	t.Parallel()
	r, err := takeRow()
	if err != nil {
		t.Fatal(err)
	}
	defer r.back()
	ln, err := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", r.port))
	if err != nil {
		t.Fatal(err)
	}
	front, err := ln.(*net.TCPListener).File()
	if err != nil {
		t.Fatal(err)
	}
	ln.Close() // the copy keeps the port
	defer front.Close()
	ready := make(chan os.Signal, 4)
	signal.Notify(ready, syscall.SIGUSR1)
	defer signal.Stop(ready)

	begun := func(more ...string) *gateway {
		t.Helper()
		g, err := r.start(front, append(more, fmt.Sprintf("SUPERVISOR_PID=%d", os.Getpid()))...)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { g.cmd.Process.Kill(); <-g.done })
		select {
		case <-ready:
		case <-time.After(5 * time.Second):
			t.Fatal("the supervisor was not told")
		}
		return g
	}
	health := func(when string) {
		t.Helper()
		c := dial(t, fmt.Sprintf("127.0.0.1:%d", r.port))
		defer c.Close()
		c.Write(ask{method: "GET", target: "/healthz"}.head())
		c.SetDeadline(time.Now().Add(10 * time.Second))
		if got := read(c, ask{}); got.status != 200 {
			t.Errorf("%s: %s", when, got)
		}
	}

	old := begun()
	health("the first gateway")
	// A long answer on the old gateway outlives the change.
	finish := make(chan struct{})
	where, s := r.console.answer(func(l *link, _ *call) {
		l.say(streamHead + chunk(event(0)))
		<-finish
		l.say(chunk(lastEvent) + chunk(""))
	})
	answer := make(chan *reply, 1)
	go func() { answer <- old.send(t, ask{method: "GET", target: "/docs/?" + where}) }()
	s.next(t)

	old.cmd.Process.Signal(sigterm)
	time.Sleep(300 * time.Millisecond) // it no longer takes connections
	waiting := make(chan struct{})
	go func() { health("a connection that came between two gateways"); close(waiting) }()
	select {
	case <-waiting:
		t.Error("the old gateway still takes connections")
	case <-time.After(300 * time.Millisecond):
	}
	young := begun(fmt.Sprintf("CONSOLE_ADDRESS=127.0.0.1:%d", secondConsole))
	<-waiting
	health("the second gateway")

	close(finish)
	if got := <-answer; !got.whole || string(got.body) != event(0)+lastEvent {
		t.Errorf("the change cost an answer: %s %q", got, got.body)
	}
	select {
	case <-old.done: // it was asked once and has nothing left to do
	case <-time.After(5 * time.Second):
		t.Fatal("the old gateway stays")
	}
	if code := old.cmd.ProcessState.ExitCode(); code != 0 || len(old.said) > 0 {
		t.Errorf("the old gateway ended with %d and said %q", code, old.said)
	}
	if code, said := young.stop(); code != 0 || len(said) > 0 {
		t.Errorf("the second gateway ended with %d and said %q", code, said)
	}
}

func TestWrongSettings(t *testing.T) {
	t.Parallel()
	r, err := takeRow()
	if err != nil {
		t.Fatal(err)
	}
	defer r.back()
	for _, bad := range []string{"IX_LISTEN=many", "IX_TRUSTED_PROXIES=10.0.0.0/99"} {
		if g, err := r.start(nil, bad); err == nil {
			t.Errorf("%s was accepted", bad)
			g.stop()
		} else if want := "it ended with status 2: ix: "; len(err.Error()) < len(want) || err.Error()[:len(want)] != want {
			t.Errorf("%s: %v", bad, err)
		}
	}
}
