package main

import (
	"archive/tar"
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
)

type descriptor struct {
	Digest   string `json:"digest"`
	Size     int64  `json:"size"`
	Platform struct {
		Arch string `json:"architecture"`
	} `json:"platform"`
}

// imageMB is what a server downloads for linux/amd64: the compressed layers of an OCI archive.
func imageMB(path string) (float64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	small := map[string][]byte{}
	for r := tar.NewReader(f); ; {
		h, err := r.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return 0, err
		}
		if h.Size < 1<<20 {
			if small[strings.TrimPrefix(h.Name, "./")], err = io.ReadAll(r); err != nil {
				return 0, err
			}
		}
	}
	name := "index.json"
	for range 4 {
		var m struct {
			Manifests []descriptor `json:"manifests"`
			Layers    []descriptor `json:"layers"`
		}
		if err := json.Unmarshal(small[name], &m); err != nil {
			return 0, err
		}
		if len(m.Layers) > 0 {
			sum := int64(0)
			for _, l := range m.Layers {
				sum += l.Size
			}
			return float64(sum) / (1 << 20), nil
		}
		name = ""
		for _, d := range m.Manifests {
			if d.Platform.Arch == "amd64" || len(m.Manifests) == 1 {
				name = "blobs/" + strings.Replace(d.Digest, ":", "/", 1)
			}
		}
	}
	return 0, errors.New("no image for linux/amd64")
}
