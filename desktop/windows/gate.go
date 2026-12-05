package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed version.txt
var versionText string
var version, _ = strconv.Atoi(strings.TrimSpace(versionText))

const site = "https://albionscan.online"
const downloadBase = "https://github.com/Lexus-F20/albion-scanner/releases/download/desktop-v"
const maxDraft = 32768

var hexValue = regexp.MustCompile("^[0-9a-f]{64}$")
var itemID = regexp.MustCompile("^[A-Z0-9_@]{1,100}$")

type permission struct {
	State    string `json:"state"`
	Minimum  int    `json:"minimum"`
	Latest   int    `json:"latest"`
	Owner    string `json:"owner,omitempty"`
	Version  int    `json:"version,omitempty"`
	Code     string `json:"code,omitempty"`
	SignIn   string `json:"signIn,omitempty"`
	Download string `json:"download,omitempty"`
}

type line struct {
	ID       string `json:"id"`
	Quality  int    `json:"quality"`
	Quantity int    `json:"quantity"`
}
type stock struct {
	Type    string `json:"type"`
	Version int    `json:"version"`
	Items   []line `json:"items"`
}
type gate struct {
	sync.Mutex
	client              *http.Client
	remote, proof, root string
	checked             time.Time
	reply               permission
}

func nonce() string {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}
func newGate(path string) *gate {
	return &gate{
		client: &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		remote: site, proof: nonce(), root: path,
	}
}
func (g *gate) authorize(ctx context.Context) permission {
	g.Lock()
	defer g.Unlock()
	if time.Since(g.checked) < 15*time.Second {
		return g.reply
	}
	state := permission{State: "offline", Version: version}
	defer func() { g.checked = time.Now(); g.reply = state }()
	makeRequest := func(method, path string, args []byte) (permission, bool) {
		req, err := http.NewRequestWithContext(ctx, method, g.remote+path, bytes.NewReader(args))
		if err != nil {
			return permission{}, false
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Cache-Control", "no-cache")
		if args != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := g.client.Do(req)
		if err != nil {
			return permission{}, false
		}
		defer res.Body.Close()
		var data permission
		if res.StatusCode != 200 && res.StatusCode != 426 {
			return permission{}, false
		}
		err = json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&data)
		return data, err == nil && data.Minimum >= 2 && data.Latest >= data.Minimum && data.Latest <= 100000
	}
	cfg, ok := makeRequest(http.MethodGet, "/api/desktop/version", nil)
	if !ok {
		return state
	}
	state.Minimum, state.Latest = cfg.Minimum, cfg.Latest
	state.Download = fmt.Sprintf("%s%d/Albion-Scanner-Windows-x64.exe", downloadBase, state.Latest)
	if version < cfg.Minimum {
		state.State = "update"
		return state
	}
	if version > cfg.Latest {
		return state
	}
	body, _ := json.Marshal(struct {
		Proof   string `json:"proof"`
		Version int    `json:"version"`
	}{g.proof, version})
	remote, ok := makeRequest(http.MethodPost, "/api/desktop/status", body)
	if !ok {
		return state
	}
	if remote.Minimum > version {
		state.State = "update"
		state.Latest = remote.Latest
		state.Download = fmt.Sprintf("%s%d/Albion-Scanner-Windows-x64.exe", downloadBase, remote.Latest)
		return state
	}
	if remote.State == "ready" && hexValue.MatchString(remote.Owner) {
		state.State, state.Owner = "ready", remote.Owner
	} else if remote.State == "login" {
		digest := sha256.Sum256([]byte(g.proof))
		challenge := hex.EncodeToString(digest[:])
		state.State, state.Code = "login", strings.ToUpper(challenge[:8])
		state.SignIn = fmt.Sprintf("%s/desktop/connect/#p=%s&v=%d", site, challenge, version)
	}
	return state
}
func (g *gate) reset() {
	g.Lock()
	defer g.Unlock()
	g.proof = nonce()
	g.checked = time.Time{}
	g.reply = permission{}
}
func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func validDraft(data stock) bool {
	if data.Type != "albion-scanner-inventory" || data.Version != 1 || data.Items == nil || len(data.Items) > 100 {
		return false
	}
	seen := map[string]bool{}
	for _, item := range data.Items {
		key := item.ID + "|" + strconv.Itoa(item.Quality)
		if !itemID.MatchString(item.ID) || item.Quality < 1 || item.Quality > 5 || item.Quantity < 1 || item.Quantity > 1000000 || seen[key] {
			return false
		}
		seen[key] = true
	}
	return true
}

func (g *gate) draft(w http.ResponseWriter, r *http.Request, owner string) {
	g.Lock()
	defer g.Unlock()
	if g.reply.Owner != owner || g.reply.State != "ready" || !hexValue.MatchString(owner) || g.root == "" {
		http.Error(w, "Unavailable", http.StatusServiceUnavailable)
		return
	}
	name := filepath.Join(g.root, owner+".json")
	data := stock{Type: "albion-scanner-inventory", Version: 1, Items: []line{}}
	if r.Method == http.MethodGet {
		buf, err := os.ReadFile(name)
		if os.IsNotExist(err) {
			writeJSON(w, 200, data)
			return
		}
		if err != nil || len(buf) > maxDraft || json.Unmarshal(buf, &data) != nil || !validDraft(data) {
			http.Error(w, "Draft unavailable", 503)
			return
		}
		writeJSON(w, 200, data)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxDraft))
	var updated stock
	if err != nil || json.Unmarshal(raw, &updated) != nil || !validDraft(updated) {
		http.Error(w, "Invalid stock", 400)
		return
	}
	if err = os.MkdirAll(g.root, 0700); err != nil {
		http.Error(w, "Could not save", 503)
		return
	}
	f, err := os.CreateTemp(g.root, "draft-*")
	if err != nil {
		http.Error(w, "Could not save", 503)
		return
	}
	defer os.Remove(f.Name())
	_, err = f.Write(raw)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(f.Name(), name)
	}
	if err != nil {
		http.Error(w, "Could not save", 503)
		return
	}
	w.WriteHeader(204)
}
