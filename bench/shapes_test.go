package main

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestShapesAreValidJSON(t *testing.T) {
	for api := range apiNames {
		for _, stream := range []bool{false, true} {
			if api == apiEmbeddings && stream {
				continue
			}
			s := getShape(api, stream, 4)
			if !stream {
				if !json.Valid(s.tmpl) {
					t.Errorf("%s: invalid answer: %s", apiNames[api], s.tmpl)
				}
			} else {
				for line := range bytes.Lines(s.tmpl) {
					d, ok := bytes.CutPrefix(bytes.TrimSpace(line), []byte("data: "))
					if ok && string(d) != "[DONE]" && !json.Valid(d) {
						t.Errorf("%s: invalid event: %s", apiNames[api], d)
					}
				}
			}
			if r := requestBody(api, stream, 100_000, "m"); !json.Valid(r.body) || len(r.holes) != 1 {
				t.Errorf("%s: invalid request", apiNames[api])
			}
		}
	}
}
