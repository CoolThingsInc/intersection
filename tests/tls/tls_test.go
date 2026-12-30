package tls

import (
	"bytes"
	"crypto/tls"
	"fmt"
	"io"
	mathrand "math/rand/v2"
	"net"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestSpeaksTLS(t *testing.T) {
	for _, v := range []uint16{tls.VersionTLS12, tls.VersionTLS13} {
		conf := secure(good())
		conf.MinVersion, conf.MaxVersion = v, v
		p := start(t, how{conf: conf})
		apply(t, place{ID: "a", Address: p.at("localhost"), Value: "REAL", Kind: "anthropic"})
		if r := post(t, "a", "id=x", small); r.status != 200 || string(r.body) != sum(small) {
			t.Fatalf("%x: %d %s", v, r.status, r.body)
		}
		k := p.call(t, "x")
		if k.vers != v || k.sni != "localhost" || !strings.Contains(strings.ToLower(k.head), "\r\nx-api-key: real\r\n") || strings.Contains(k.head, "sk-ix") {
			t.Errorf("%x %q\n%s", k.vers, k.sni, k.head)
		}
		if r := post(t, "a", "do=blob", small); r.err != nil || !bytes.Equal(r.body, blob) {
			t.Errorf("the answer changed on its way: %d bytes, %v", len(r.body), r.err)
		}
	}
	old := secure(good())
	old.MinVersion, old.MaxVersion = tls.VersionTLS10, tls.VersionTLS11
	p := start(t, how{conf: old})
	if a := ask(t, p.at("localhost"), 3000); a.Status != 0 || a.Cause != "NoTls" {
		t.Errorf("TLS 1.1 was accepted: %+v", a)
	}
}

func TestIPAddressAsHost(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	for _, host := range []string{"127.0.0.1", "[::1]"} {
		if a := ask(t, p.at(host), 3000); a.Status != 200 {
			t.Errorf("%s: %+v", host, a)
		}
	}
	plain := start(t, how{})
	for _, host := range []string{"localhost", "127.0.0.1", "[::1]"} {
		if a := ask(t, fmt.Sprintf("http://%s:%d", host, plain.port), 3000); a.Status != 200 {
			t.Errorf("http://%s: %+v", host, a)
		}
	}
	p = start(t, how{conf: secure(ca.issue(-time.Hour, time.Hour, "localhost"))})
	if a := ask(t, p.at("127.0.0.1"), 3000); a.Cause != "BadCertificate" {
		t.Errorf("a certificate without the address was accepted: %+v", a)
	}
}

// What the owner reads, and that nothing was sent.
func TestRefusals(t *testing.T) {
	yesterday := time.Now().Add(-24 * time.Hour).UTC().Format("2 January 2006")
	silent := func(c net.Conn) { io.Copy(io.Discard, c) }
	plain := func(c net.Conn) {
		buf := make([]byte, 4096)
		c.Read(buf)
		io.WriteString(c, "HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n")
	}
	for _, c := range []struct {
		name  string
		how   how
		cause string
		why   string
	}{
		{"expired", how{conf: secure(ca.issue(-48*time.Hour, -24*time.Hour, "localhost"))}, "BadCertificate", "its certificate expired on " + yesterday},
		{"not yet", how{conf: secure(ca.issue(24*time.Hour, 48*time.Hour, "localhost"))}, "BadCertificate", "its certificate is valid only from "},
		{"other name", how{conf: secure(ca.issue(-time.Hour, time.Hour, "a.example", "b.example"))}, "BadCertificate", "the name is not in its certificate, which is for a.example, b.example"},
		{"unknown authority", how{conf: secure(alien.issue(-time.Hour, time.Hour, "localhost"))}, "BadCertificate", `its certificate is signed by "Somebody Else", which we do not trust`},
		{"self-signed", how{conf: secure(selfSigned.issue(-time.Hour, time.Hour, "localhost"))}, "BadCertificate", "its certificate is signed by itself and not by an authority we trust"},
		{"plain HTTP", how{raw: plain}, "NoTls", "this port does not speak TLS"},
		{"silence", how{raw: silent}, "TooLate", "it took the connection and did not answer our TLS"},
		{"hangs up", how{raw: func(net.Conn) {}}, "Broken", "onnection "},
		{"resets", how{raw: abort}, "Broken", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			p := start(t, c.how)
			a := ask(t, p.at("127.0.0.1"), 1500)
			if strings.Contains(c.name, "name") || c.cause == "BadCertificate" {
				a = ask(t, p.at("localhost"), 1500)
			}
			if a.Cause != c.cause || !strings.Contains(a.Why, c.why) {
				t.Errorf("%+v", a)
			}
			if c.name == "silence" {
				return // through the gate it takes ten seconds: TestLong
			}
			journal(t)
			apply(t, place{ID: "a", Address: p.at("localhost")})
			r := post(t, "a", "", small)
			if r.status != 502 {
				t.Errorf("%d %s", r.status, r.body)
			}
			for _, secret := range []string{"example", "Somebody", "expired on"} {
				if bytes.Contains(r.body, []byte(secret)) {
					t.Errorf("the client reads about the certificate: %s", r.body)
				}
			}
			if j := ending(t); len(j) != 1 || j[0].Reason != "provider_unreachable" || !strings.Contains(j[0].Details, c.why) {
				t.Errorf("the owner reads: %+v", j)
			}
			if p.asked.Load() != 0 {
				t.Error("something was sent")
			}
		})
	}
	if a := ask(t, fmt.Sprintf("https://127.0.0.1:%d", nobody), 1500); a.Cause != "Nobody" {
		t.Errorf("%+v", a)
	}
}

// A cloud gives a machine's credentials to whoever asks from it.
func TestMetadataIsNotCalled(t *testing.T) {
	for _, host := range []string{"169.254.169.254", "[fe80::1]", "[fd00:ec2::254]", "[::ffff:169.254.169.254]", "2852039166", "0xa9fea9fe"} {
		a := ask(t, "http://"+host+"/", 1500)
		if a.Status != 0 || a.Ms > 1000 || a.Cause != "Refused" && a.Cause != "NoName" {
			t.Errorf("%s: %+v", host, a)
		}
	}
	if !*names {
		return
	}
	p := start(t, how{})
	records.Store("inside.test", []string{"169.254.169.254", "fd00:ec2::254"})
	at := fmt.Sprintf("http://inside.test:%d", p.port)
	if a := ask(t, at, 1500); a.Cause != "Refused" || !strings.Contains(a.Why, "169.254.169.254 is an address where clouds") {
		t.Errorf("%+v", a)
	}
	apply(t, place{ID: "a", Address: at})
	journal(t)
	r := post(t, "a", "", small)
	if j := ending(t); r.status != 502 || !strings.Contains(j[0].Details, "where clouds") || bytes.Contains(r.body, []byte("169.254")) {
		t.Errorf("%d %s %+v", r.status, r.body, j)
	}
	records.Store("inside.test", []string{"fe80::1", "169.254.169.254", "127.0.0.1"})
	eventually(t, 40*time.Second, "the good address is used", func() bool { return post(t, "a", "", small).status == 200 })
}

func TestNextAccountOnlyWhenNothingWasSent(t *testing.T) {
	ok := start(t, how{conf: secure(good())})
	bad := start(t, how{conf: secure(alien.issue(-time.Hour, time.Hour, "localhost"))})
	apply(t, place{ID: "ok", Address: ok.at("localhost")}, place{ID: "same", Address: ok.at("localhost")}, place{ID: "bad", Address: bad.at("localhost")},
		place{ID: "nobody", Address: fmt.Sprintf("https://localhost:%d", nobody)})
	for _, first := range []string{"bad", "nobody", "unknown"} {
		if r := post(t, first+"--ok", "id="+first, large(1)); r.status != 200 || string(r.body) != sum(large(1)) {
			t.Errorf("%s: %d %s", first, r.status, r.body)
		}
	}
	for _, do := range []string{"close", "reset", "junk"} {
		before := ok.asked.Load()
		r := post(t, "ok--same", "do="+do, small)
		if n := ok.asked.Load() - before; r.status != 502 || n != 1 {
			t.Errorf("%s: %d, and the provider was asked %d times", do, r.status, n)
		}
	}
}

func TestBrokenAnswerIsSeen(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	apply(t, place{ID: "a", Address: p.at("localhost")})
	if r := post(t, "a", "do=part", small); r.status != 200 || r.err == nil || !bytes.Contains(r.body, []byte("data: part")) {
		t.Errorf("%d %q %v", r.status, r.body, r.err)
	}
}

func TestUploads(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	apply(t, place{ID: "a", Address: p.at("localhost")})
	body := large(32)
	if r := post(t, "a", "", body); r.status != 200 || string(r.body) != sum(body) {
		t.Fatalf("%d %s %v", r.status, r.body, r.err)
	}
	// It refuses before it has read the body, and closes at once or a moment later.
	for i := range 20 {
		if r := post(t, "a", fmt.Sprintf("do=early&ms=%d", i%2*300), body); r.status != 413 || string(r.body) != "early" {
			t.Fatalf("round %d: %d %q %v", i, r.status, r.body, r.err)
		}
	}
}

func TestManyStreams(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	apply(t, place{ID: "a", Address: p.at("localhost")})
	// One client asks for 100 MB and reads nothing.
	stuck := must(net.Dial("tcp", fmt.Sprintf("127.0.0.1:%d", gatePort)))
	defer stuck.Close()
	fmt.Fprintf(stuck, "POST /a/v1/messages?do=big&mb=100 HTTP/1.1\r\nHost: x\r\nX-Api-Key: k\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n%s", len(small), small)
	var wg sync.WaitGroup
	var whole atomic.Int64
	for range 100 {
		wg.Go(func() {
			if r := post(t, "a", "do=stream&n=40&ms=50", small); r.err == nil && bytes.Count(r.body, []byte("data:")) == 40 {
				whole.Add(1)
			}
		})
	}
	wg.Wait()
	if whole.Load() != 100 {
		t.Errorf("%d of 100 streams were whole", whole.Load())
	}
	stuck.SetReadDeadline(time.Now().Add(30 * time.Second))
	if n, _ := io.CopyN(io.Discard, stuck, 100<<20); n != 100<<20 {
		t.Errorf("the slow client got %d bytes", n)
	}
}

// A connection serves again, but not after 4 seconds, and a request on one that is just closing arrives
// at most once.
func TestReuse(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	apply(t, place{ID: "a", Address: p.at("127.0.0.1")})
	for i := range 20 {
		post(t, "a", fmt.Sprintf("id=r%d", i), small)
	}
	if n := p.handshakes.Load(); n != 1 {
		t.Errorf("20 requests in a row used %d connections", n)
	}
	time.Sleep(4300 * time.Millisecond)
	post(t, "a", "id=after", small)
	if k := p.call(t, "after"); k.nth != 1 {
		t.Errorf("a connection was used again after %s", k.idle)
	}

	failed, reused := 0, 0
	for i := range 200 {
		began := time.Now()
		post(t, "a", "do=last&ms=20", small)
		time.Sleep(max(0, 21*time.Millisecond+time.Duration(mathrand.IntN(3000)-1500)*time.Microsecond-time.Since(began)))
		before := p.asked.Load()
		id := fmt.Sprintf("race%d", i)
		r := post(t, "a", "id="+id, small)
		n := p.asked.Load() - before
		if n > 1 || r.status == 200 && n != 1 {
			t.Fatalf("round %d: status %d, the provider was asked %d times", i, r.status, n)
		}
		if r.status != 200 {
			failed++
		} else if p.call(t, id).nth > 1 {
			reused++
		}
	}
	t.Logf("200 races with a closing connection: %d failed, %d went over it in time", failed, reused)
}

func TestNewCredentialCutsNothing(t *testing.T) {
	p := start(t, how{conf: secure(good())})
	at := func(value string) place {
		return place{ID: "a", Address: p.at("localhost"), Header: "authorization", Value: value}
	}
	apply(t, at("Bearer one"))
	done := make(chan reply)
	go func() { done <- post(t, "a", "do=stream&n=30&ms=50&id=long", small) }()
	time.Sleep(300 * time.Millisecond)
	apply(t, at("Bearer two"))
	if post(t, "a", "id=new", small); !strings.Contains(p.call(t, "new").head, "Bearer two") {
		t.Error("the old credential is still in use")
	}
	apply(t)
	if r := post(t, "a", "", small); r.status != 503 {
		t.Errorf("a place that is gone: %d %s", r.status, r.body)
	}
	if r := <-done; r.err != nil || bytes.Count(r.body, []byte("data:")) != 30 {
		t.Errorf("the running stream was cut: %v", r.err)
	}
}

// damaged changes what the provider sends, somewhere in the first records.
type damaged struct {
	net.Conn
	rnd  *mathrand.Rand
	left int
}

func (d *damaged) Write(b []byte) (int, error) {
	if d.left--; d.left != 0 || len(b) == 0 {
		return d.Conn.Write(b)
	}
	out := slices.Clone(b)
	at := d.rnd.IntN(len(out))
	switch d.rnd.IntN(6) {
	case 0:
		out[at] ^= 1 << d.rnd.IntN(8)
	case 1:
		d.Conn.Write(out[:at])
		return 0, net.ErrClosed
	case 2:
		noise := make([]byte, d.rnd.IntN(400))
		for i := range noise {
			noise[i] = byte(d.rnd.Uint32())
		}
		out = slices.Insert(out, at, noise...)
	case 3:
		out = append(out, out...)
	case 4:
		if len(out) > 5 {
			out[3], out[4] = byte(d.rnd.Uint32()), byte(d.rnd.Uint32())
		}
	default:
		out = make([]byte, d.rnd.IntN(20_000)+5)
		for i := range out {
			out[i] = byte(d.rnd.Uint32())
		}
		copy(out, []byte{byte(20 + d.rnd.IntN(6)), 3, 3})
	}
	_, err := d.Conn.Write(out)
	return len(b), err
}

func TestDamagedRecords(t *testing.T) {
	var serial atomic.Uint64
	p := start(t, how{conf: secure(good()), wrap: func(c net.Conn) net.Conn {
		r := mathrand.New(mathrand.NewPCG(serial.Add(1), 1))
		return &damaged{c, r, []int{1, 1, 2, 2, 3, 4, 6, 1 << 30}[r.IntN(8)]}
	}})
	apply(t, place{ID: "a", Address: p.at("127.0.0.1")})
	var wg sync.WaitGroup
	var whole, broken, refused atomic.Int64
	for lane := range 8 {
		wg.Go(func() {
			for i := lane; i < *rounds; i += 8 {
				r := post(t, "a", "do=blob&once=1", small)
				switch {
				case r.status != 200:
					refused.Add(1)
				case r.err == nil && bytes.Equal(r.body, blob):
					whole.Add(1)
				case r.err != nil && bytes.HasPrefix(blob, r.body):
					broken.Add(1)
				default:
					t.Errorf("round %d: %d bytes that nobody sent, %v", i, len(r.body), r.err)
				}
			}
		})
	}
	wg.Wait()
	t.Logf("whole %d, broken off %d, refused %d", whole.Load(), broken.Load(), refused.Load())
	if whole.Load() == 0 || broken.Load() == 0 || refused.Load() == 0 {
		t.Error("the damage never hit one of the three")
	}
}

func TestLong(t *testing.T) {
	if !*long {
		t.Skip("-long")
	}
	p := start(t, how{conf: secure(good())})
	mute := start(t, how{raw: func(c net.Conn) { io.Copy(io.Discard, c) }})
	apply(t, place{ID: "a", Address: p.at("localhost")}, place{ID: "mute", Address: mute.at("127.0.0.1")})
	t.Run("silence instead of TLS", func(t *testing.T) {
		t.Parallel()
		if r := post(t, "mute--a", "", small); r.status != 200 || r.took < 9*time.Second || r.took > 12*time.Second {
			t.Errorf("%d in %s: %s", r.status, r.took, r.body)
		}
	})
	t.Run("six minutes of silence in a stream", func(t *testing.T) {
		t.Parallel()
		if r := post(t, "a", "do=stream&n=1&ms=370000", small); r.err != nil || bytes.Count(r.body, []byte("data:")) != 1 {
			t.Errorf("%d %q %v", r.status, r.body, r.err)
		}
	})
}
