package tls

import (
	"encoding/binary"
	"fmt"
	"net"
	"strings"
	"sync"
	"testing"
	"time"
)

// A name server that says what the test wants. No entry: there is no such name. Empty list: it keeps silent.
var records sync.Map

func serveNames() error {
	c, err := net.ListenPacket("udp", "127.0.0.1:53")
	if err != nil {
		return fmt.Errorf("the name server: %w", err)
	}
	go func() {
		buf := make([]byte, 1500)
		for {
			n, from, err := c.ReadFrom(buf)
			if err != nil {
				return
			}
			if out := resolve(buf[:n]); out != nil {
				c.WriteTo(out, from)
			}
		}
	}()
	return nil
}

func resolve(q []byte) []byte {
	var labels []string
	at := 12
	for q[at] != 0 {
		labels = append(labels, string(q[at+1:at+1+int(q[at])]))
		at += int(q[at]) + 1
	}
	kind := binary.BigEndian.Uint16(q[at+1:])
	question := q[12 : at+5]
	out := append([]byte{q[0], q[1], 0x81, 0x80, 0, 1, 0, 0, 0, 0, 0, 0}, question...)
	v, known := records.Load(strings.ToLower(strings.Join(labels, ".")))
	if !known {
		out[3] = 0x83
		return out
	}
	list := v.([]string)
	if len(list) == 0 {
		return nil
	}
	count := 0
	for _, a := range list {
		ip := net.ParseIP(a)
		raw, wanted := []byte(ip.To4()), uint16(1)
		if raw == nil {
			raw, wanted = ip.To16(), 28
		}
		if wanted != kind {
			continue
		}
		count++
		out = append(out, 0xc0, 12, 0, byte(wanted), 0, 1, 0, 0, 0, 1, 0, byte(len(raw)))
		out = append(out, raw...)
	}
	out[7] = byte(count)
	return out
}

func needNames(t *testing.T) {
	if !*names {
		t.Skip("needs a name server of its own: tests/tls/linux")
	}
}

func eventually(t *testing.T, within time.Duration, what string, ok func() bool) time.Duration {
	t.Helper()
	began := time.Now()
	for time.Since(began) < within {
		if ok() {
			return time.Since(began)
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("not within %s: %s", within, what)
	return 0
}

func TestNames(t *testing.T) {
	needNames(t)
	p := start(t, how{conf: secure(good("a.test", "b.test", "gone.test")), host: "127.0.0.1"})
	other := start(t, how{conf: secure(good("a.test")), host: "127.0.0.1"})
	records.Store("a.test", []string{"127.0.0.1"})
	records.Delete("b.test")

	t.Run("a new name is ready when apply returns", func(t *testing.T) {
		if r := apply(t, place{ID: "a", Address: p.at("a.test")}); r.Why != "" || r.Ms > 1000 {
			t.Fatalf("%+v", r)
		}
		if r := post(t, "a", "", small); r.status != 200 {
			t.Fatalf("%d %s", r.status, r.body)
		}
	})
	t.Run("a name that does not exist fails at once, and appears later", func(t *testing.T) {
		apply(t, place{ID: "a", Address: p.at("a.test")}, place{ID: "b", Address: p.at("b.test")})
		journal(t)
		if r := post(t, "b", "", small); r.status != 502 || r.took > time.Second {
			t.Fatalf("%d in %s: %s", r.status, r.took, r.body)
		}
		records.Store("b.test", []string{"127.0.0.1"})
		t.Log("found after", eventually(t, 40*time.Second, "b.test is found", func() bool { return post(t, "b", "", small).status == 200 }))
	})
	t.Run("a silent name server holds up nobody", func(t *testing.T) {
		records.Store("quiet.test", []string{})
		began := time.Now()
		r := apply(t, place{ID: "a", Address: p.at("a.test")}, place{ID: "quiet", Address: p.at("quiet.test")})
		if r.Ms > 2000 {
			t.Fatalf("apply took %d ms", r.Ms)
		}
		records.Store("a.test", []string{})
		n := 0
		for time.Since(began) < 45*time.Second {
			if r := post(t, "a", "", small); r.status != 200 || r.took > time.Second {
				t.Fatalf("%d in %s: %s", r.status, r.took, r.body)
			}
			n++
			time.Sleep(20 * time.Millisecond)
		}
		t.Log(n, "requests while nobody answered about names")
		records.Store("a.test", []string{"127.0.0.1"})
	})
	t.Run("a dead address is passed over within the same request", func(t *testing.T) {
		silent := start(t, how{host: "127.0.0.3", raw: func(c net.Conn) { time.Sleep(20 * time.Second) }})
		live, err := net.Listen("tcp", fmt.Sprintf("127.0.0.4:%d", silent.port))
		if err != nil {
			t.Fatal(err)
		}
		live.Close()
		ok := startAt(t, "127.0.0.4", silent.port, good("multi.test"))
		for _, c := range []struct {
			first string
			most  time.Duration
		}{{"127.0.0.5", time.Second}, {"127.0.0.3", 5 * time.Second}, {"2001:db8::1", time.Second}} {
			name := fmt.Sprintf("m%d.multi.test", time.Now().UnixNano())
			records.Store(name, []string{c.first, "127.0.0.4"})
			ok.cert.Store(good(name))
			apply(t, place{ID: "m", Address: fmt.Sprintf("https://%s:%d", name, silent.port)})
			first := post(t, "m", "", small)
			client.CloseIdleConnections()
			time.Sleep(4500 * time.Millisecond) // its connection is not used again after 4 seconds
			second := post(t, "m", "", small)
			t.Logf("first address %s: %s, then %s", c.first, first.took, second.took)
			if first.status != 200 || second.status != 200 || first.took > c.most || second.took > time.Second {
				t.Errorf("%s: %d in %s, then %d in %s", c.first, first.status, first.took, second.status, second.took)
			}
		}
	})
	t.Run("a name moves", func(t *testing.T) {
		moved := startAt(t, "127.0.0.9", other.port, good("a.test"))
		records.Store("a.test", []string{"127.0.0.1"})
		apply(t, place{ID: "a", Address: other.at("a.test")})
		if r := post(t, "a", "", small); r.status != 200 {
			t.Fatal(r.status)
		}
		records.Store("a.test", []string{"127.0.0.9"})
		t.Log("moved after", eventually(t, 40*time.Second, "requests go to the new address", func() bool {
			post(t, "a", "", small)
			time.Sleep(4200 * time.Millisecond)
			return moved.asked.Load() > 0
		}))
	})
	t.Run("a name that is gone keeps its last address", func(t *testing.T) {
		records.Store("gone.test", []string{"127.0.0.1"})
		apply(t, place{ID: "g", Address: p.at("gone.test")})
		records.Delete("gone.test")
		time.Sleep(35 * time.Second)
		if r := post(t, "g", "", small); r.status != 200 {
			t.Fatalf("%d %s", r.status, r.body)
		}
	})
}
