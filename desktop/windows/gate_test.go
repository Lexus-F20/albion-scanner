package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDesktopGateAndDraft(t *testing.T) {
	min, latest, state, lookup := version, version, "login", 0
	owner := strings.Repeat("a", 64)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/desktop/status" {
			lookup++
		}
		_ = json.NewEncoder(w).Encode(permission{State: state, Minimum: min, Latest: latest, Owner: owner})
	}))
	defer upstream.Close()
	g := newGate(t.TempDir())
	g.remote = upstream.URL
	host, path := "127.0.0.1:7821", "/cap/"
	client := func(route, method, data string, origin bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, "http://"+host+path+route, strings.NewReader(data))
		if origin {
			req.Header.Set("Origin", "http://"+host)
			req.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		companion(host, path, g).ServeHTTP(w, req)
		return w
	}
	next := func() { g.checked = time.Time{} }
	if r := client("aodp-installer", "GET", "", false); r.Code != 403 {
		t.Fatalf("guest installer: %d", r.Code)
	}
	local := g.authorize(context.Background())
	challenge := sha256.Sum256([]byte(g.proof))
	if local.State != "login" || !strings.Contains(local.SignIn, hex.EncodeToString(challenge[:])) || strings.Contains(local.SignIn, g.proof) {
		t.Fatalf("bad local sign-in state")
	}
	state = "ready"
	next()
	if r := client("items.json", "GET", "", false); r.Code != 200 {
		t.Fatalf("verified catalog: %d", r.Code)
	}
	const valid = `{"type":"albion-scanner-inventory","version":1,"items":[{"id":"T4_BAG","quality":1,"quantity":2}]}`
	if r := client("draft", "POST", valid, false); r.Code != 400 {
		t.Fatalf("cross-origin write: %d", r.Code)
	}
	if r := client("draft", "POST", valid, true); r.Code != 204 {
		t.Fatalf("verified draft: %d", r.Code)
	}
	if r := client("draft", "POST", strings.Replace(valid, `"quantity":2`, `"quantity":3`, 1), true); r.Code != 204 {
		t.Fatalf("draft overwrite: %d", r.Code)
	}
	min, latest = version+1, version+1
	before := lookup
	next()
	if r := client("items.json", "GET", "", false); r.Code != 403 {
		t.Fatalf("old version could read catalog")
	}
	if lookup != before {
		t.Fatalf("old version attempted authentication")
	}
	local = g.authorize(context.Background())
	if local.State != "update" || !strings.Contains(local.Download, fmt.Sprintf("desktop-v%d/", latest)) {
		t.Fatalf("unexpected update response")
	}
	if r := client("draft", "POST", valid, true); r.Code != 403 {
		t.Fatalf("old version wrote draft")
	}
	min, latest = version, version
	next()
	if r := client("draft", "GET", "", false); r.Code != 200 || !strings.Contains(r.Body.String(), `"quantity":3`) {
		t.Fatalf("draft lost after lock: %s", r.Body.String())
	}
	state = "login"
	next()
	if r := client("draft", "GET", "", false); r.Code != 403 {
		t.Fatalf("revoked session still has access")
	}
}
