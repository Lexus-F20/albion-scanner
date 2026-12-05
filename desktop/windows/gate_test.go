package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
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
	if local.State != "update" || local.Download != site+"/account/" {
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

func TestNativeWindowPrintsLocalMarketAndAODPOnlyAfterApproval(t *testing.T) {
	state := "login"
	owner := strings.Repeat("a", 64)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(permission{State: state, Minimum: 2, Latest: 3, Owner: owner})
	}))
	defer upstream.Close()
	g := newGate(t.TempDir())
	g.remote = upstream.URL
	host, token := "127.0.0.1:31684", strings.Repeat("b", 64)
	var opened string
	h := nativeWindow(host, token, g, func(s string) error { opened = s; return nil })
	call := func(method, path, cookie, origin string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "http://"+host+path, strings.NewReader("{}"))
		if cookie != "" {
			r.AddCookie(&http.Cookie{Name: appCookie, Value: cookie})
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
			r.Header.Set("Content-Type", "application/json")
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	if w := call("GET", "/", "", ""); w.Code != 404 {
		t.Fatal("unpaired process exposed app")
	}
	if w := call("GET", "/_desktop/start/"+token, "", ""); w.Code != 303 ||
		!strings.Contains(w.Header().Get("Set-Cookie"), "HttpOnly") {
		t.Fatal("local startup did not gate the window")
	}
	pair := "/" + token + "/open?lang=en"
	if w := call("POST", pair, token, "https://outside.invalid"); w.Code != 403 {
		t.Fatal("external site opened account flow")
	}
	if w := call("POST", pair, token, "http://"+host); w.Code != 204 || !strings.HasPrefix(opened, site+"/desktop/connect/#") ||
		strings.Contains(opened, token) {
		t.Fatal("browser approval callback was not safely opened")
	}
	if w := call("GET", "/_desktop/aodp", token, ""); w.Code != 403 {
		t.Fatal("guest accessed AODP")
	}
	state = "ready"
	g.checked = time.Time{}
	if w := call("GET", "/", token, ""); w.Code != 200 || !strings.Contains(w.Body.String(), "dashboard-scan") ||
		!strings.Contains(w.Body.String(), "/_desktop/aodp") {
		t.Fatal("embedded market missing")
	}
	if w := call("GET", "/_desktop/owner-scope.js", token, ""); !strings.Contains(w.Body.String(), "desktop:"+owner+":") {
		t.Fatal("local data not partitioned")
	}
	if w := call("GET", "/_desktop/aodp", token, ""); w.Code != 200 || !strings.HasPrefix(w.Body.String(), "MZ") {
		t.Fatal("official bundled client missing")
	}
	if w := call("GET", "/api/account/session", token, ""); w.Code != 404 {
		t.Fatal("web account path was forwarded")
	}
	if w := call("POST", "/_desktop/logout", token, "http://"+host); w.Code != 204 {
		t.Fatal("native logout unavailable")
	}
	state = "login"
	if w := call("GET", "/items.json", token, ""); w.Code != 403 {
		t.Fatal("native logout left access")
	}
}
