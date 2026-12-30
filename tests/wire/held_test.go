package wire

import (
	"net"
	"strings"
	"testing"
	"time"
)

// When the disk is slower than the journal, new requests wait until it has caught up.

func (g *gateway) journalIs(t *testing.T, how string) {
	t.Helper()
	g.must(t, "PUT", "/journal", settings{"id": how}, nil)
}

// begin sends a request and does not wait for its answer.
func (g *gateway) begin(t *testing.T, a ask) (*net.TCPConn, chan *reply) {
	t.Helper()
	c := dial(t, g.addr)
	c.SetDeadline(time.Now().Add(20 * time.Second))
	c.Write(append(a.head(), a.body...))
	got := make(chan *reply, 1)
	go func() { got <- read(c, a) }()
	return c, got
}

func (g *gateway) heard(t *testing.T, what string) int {
	t.Helper()
	var all string
	g.must(t, "GET", "/troubles", nil, &all)
	return strings.Count(all, what)
}

func TestWaitsForTheJournal(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	where, s := up.answer(kept(fine))
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
	g.journalIs(t, "behind")
	var all []chan *reply
	for range 5 {
		_, got := g.begin(t, a)
		all = append(all, got)
	}
	// Nobody has been let through, and nobody has been refused.
	time.Sleep(300 * time.Millisecond)
	s.untouched(t)
	page, _ := g.console.answer(kept(fine))
	if r := g.send(t, ask{method: "GET", target: "/docs/?" + page}); r.status != 200 {
		t.Errorf("the console waits too: %s", r)
	}
	g.journalIs(t, "fine")
	var ids []string
	for i, got := range all {
		r := <-got
		if r.status != 200 {
			t.Fatalf("request %d got %s %s", i, r, r.body)
		}
		ids = append(ids, r.one("x-ix-request-id"))
	}
	for range all {
		s.next(t)
	}
	if n := g.heard(t, "journal waited"); n != 5 {
		t.Errorf("the desk heard of %d that waited", n)
	}
	// The journal shows where the time went.
	if at := g.expect(t, ids[0], "ok", "").Trace; at.Checked > 100_000 || at.Sent < 300_000 {
		t.Errorf("checked after %d us and sent after %d us", at.Checked, at.Sent)
	}
	if r := g.send(t, a); r.status != 200 {
		t.Errorf("after all that: %s", r)
	}
}

func TestWaitsTooLongForTheJournal(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	where, s := up.answer(kept(fine))
	a := post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k)
	g.journalIs(t, "behind")
	begun := time.Now()
	c, got := g.begin(t, a)
	_, other := g.begin(t, post("/cliproxy/v1/messages?"+where, `{"model":"m","stream":true}`).as(k))
	// One of them loses patience before us. Its place is free, and nobody asks the provider for it.
	quitter, _ := g.begin(t, a)
	time.Sleep(200 * time.Millisecond)
	quitter.Close()
	r := <-got
	if took := time.Since(begun); took < 5*time.Second || took > 7*time.Second {
		t.Errorf("refused after %s", took)
	}
	row := g.refused(t, r, 503, "busy")
	if !strings.Contains(string(r.body), "The disk cannot keep up with the journal") {
		t.Errorf("it says %s", r.body)
	}
	g.refused(t, <-other, 503, "busy")
	if !strings.Contains(row.Details, "keep up with the journal") {
		t.Errorf("the journal says %s", row.Details)
	}
	if n := g.heard(t, "journal refused"); n != 2 {
		t.Errorf("the desk heard of %d refusals", n)
	}
	s.untouched(t)
	// The same connection carries on as soon as the disk does.
	g.journalIs(t, "fine")
	c.Write(append(a.head(), a.body...))
	if r := read(c, a); r.status != 200 {
		t.Errorf("the next request on the same connection got %s %s", r, r.body)
	}
	left := 0
	for _, row := range g.rows(t, k) {
		if row.Status == "cancelled" && row.Reason == "client_left" {
			left++
		}
	}
	if left != 1 {
		t.Errorf("%d left while they waited", left)
	}
}

// Somebody stops a request, or its key, while it waits.
func TestStoppedWhileWaiting(t *testing.T) {
	t.Parallel()
	g := own(t)
	k := g.key(t, nil)
	where, s := up.answer(kept(fine))
	g.journalIs(t, "behind")
	_, got := g.begin(t, post("/cliproxy/v1/messages?"+where, `{"model":"m"}`).as(k))
	time.Sleep(200 * time.Millisecond)
	g.must(t, "PATCH", "/keys/"+k.id, settings{"enabled": false}, nil)
	select {
	case r := <-got:
		if r.status == 200 {
			t.Errorf("it got %s", r)
		}
	case <-time.After(2 * time.Second):
		t.Error("it still waits")
	}
	g.journalIs(t, "fine")
	time.Sleep(200 * time.Millisecond)
	s.untouched(t)
}
