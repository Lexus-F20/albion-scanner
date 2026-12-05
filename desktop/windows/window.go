package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

const appCookie = "albion_desktop_local"
const windowCSP = "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data: blob:; connect-src 'self' https://europe.albion-online-data.com https://west.albion-online-data.com https://east.albion-online-data.com https://cdn.jsdelivr.net https://tessdata.projectnaptha.com"

func cookieMatches(r *http.Request, token string) bool {
	value, err := r.Cookie(appCookie)
	return err == nil && subtle.ConstantTimeCompare([]byte(value.Value), []byte(token)) == 1
}

func nativeWindow(host, key string, gate *gate, external func(string) error) http.HandlerFunc {
	origin := "http://" + host
	legacy := companion(host, "/"+key+"/", gate)
	records, _ := fs.Sub(files, "payload/site")
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", windowCSP)
		if r.URL.Path == "/_desktop/start/"+key && r.Method == http.MethodGet {
			http.SetCookie(w, &http.Cookie{Name: appCookie, Value: key, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
			http.Redirect(w, r, "/_desktop/sign-in", http.StatusSeeOther)
			return
		}
		if !cookieMatches(r, key) {
			http.NotFound(w, r)
			return
		}
		if r.URL.Path == "/_desktop/sign-in" && r.Method == http.MethodGet {
			http.Redirect(w, r, "/"+key+"/", http.StatusSeeOther)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/"+key+"/") {
			if r.URL.Path == "/"+key+"/open" {
				if !localWrite(r, origin) {
					http.Error(w, "Forbidden", 403)
					return
				}
				info := gate.authorize(r.Context())
				if info.State != "login" || external(info.SignIn+"&lang="+requestLanguage(r)) != nil {
					http.Error(w, "Browser unavailable", 503)
					return
				}
				w.WriteHeader(204)
				return
			}
			legacy(w, r)
			return
		}
		if r.URL.Path == "/_desktop/state" && r.Method == http.MethodGet {
			writeJSON(w, 200, map[string]string{"state": gate.authorize(r.Context()).State})
			return
		}
		if r.URL.Path == "/_desktop/logout" {
			if !localWrite(r, origin) {
				http.Error(w, "Forbidden", 403)
				return
			}
			gate.reset()
			w.WriteHeader(204)
			return
		}
		session := gate.authorize(r.Context())
		if session.State != "ready" {
			if r.Method == http.MethodGet && r.Header.Get("Sec-Fetch-Mode") == "navigate" {
				http.Redirect(w, r, "/_desktop/sign-in", http.StatusSeeOther)
				return
			}
			http.Error(w, "Sign-in or update required", 403)
			return
		}
		if r.URL.Path == "/_desktop/legacy" && r.Method == http.MethodGet {
			http.Redirect(w, r, "/"+key+"/#transfer", http.StatusSeeOther)
			return
		}
		if r.URL.Path == "/_desktop/external" {
			if !localWrite(r, origin) {
				http.Error(w, "Forbidden", 403)
				return
			}
			var req struct {
				URL string `json:"url"`
			}
			if json.NewDecoder(http.MaxBytesReader(w, r.Body, 2048)).Decode(&req) != nil || !externalAllowed(req.URL) {
				http.Error(w, "Unsupported link", 400)
				return
			}
			if external(req.URL) != nil {
				http.Error(w, "Browser unavailable", 503)
				return
			}
			w.WriteHeader(204)
			return
		}
		if r.URL.Path == "/_desktop/aodp" && r.Method == http.MethodGet {
			f, _ := files.ReadFile("payload/aodp-installer.exe")
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("Content-Disposition", `attachment; filename="albiondata-client-0.1.61-amd64-installer.exe"`)
			http.ServeContent(w, r, "installer.exe", time.Time{}, bytes.NewReader(f))
			return
		}
		if r.URL.Path == "/_desktop/desktop-shell.js" || r.URL.Path == "/_desktop/owner-scope.js" {
			if r.Method != http.MethodGet {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			if strings.HasSuffix(r.URL.Path, "owner-scope.js") {
				fmt.Fprintf(w, `(()=>{const s=localStorage,p=%q;for(const m of ['getItem','setItem','removeItem']){const f=Storage.prototype[m];Storage.prototype[m]=function(k,...v){return f.call(this,this===s?p+k:k,...v)}}})();`, "desktop:"+session.Owner+":")
			} else {
				b, _ := files.ReadFile("desktop-shell.js")
				_, _ = w.Write(b)
			}
			return
		}
		if strings.HasPrefix(r.URL.Path, "/gi/") || strings.HasPrefix(r.URL.Path, "/api/") {
			proxyData(w, r, origin, gate)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		file := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if file == "" {
			file = "index.html"
		}
		if strings.HasSuffix(r.URL.Path, "/") && file != "index.html" {
			file += "/index.html"
		}
		switch {
		case file == "sw.js", strings.HasPrefix(file, "account/"), strings.HasPrefix(file, "desktop/"), strings.HasPrefix(file, "scan-funnel/"):
			http.NotFound(w, r)
			return
		}
		body, err := fs.ReadFile(records, file)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if strings.HasSuffix(file, ".html") {
			body = bytes.Replace(body, []byte("</head>"), []byte(`<script src="/_desktop/owner-scope.js"></script><script defer src="/_desktop/desktop-shell.js"></script></head>`), 1)
			if file == "index.html" {
				body = bytes.Replace(body, []byte("<main class=\"wrap\" id=\"main-content\" tabindex=\"-1\">"), []byte(`<main class="wrap" id="main-content" tabindex="-1"><section id="desktop-tools" class="panel"><strong>Albion Online Data Project</strong> · <a href="/_desktop/aodp" download>Скачать официальный клиент AODP</a> · <a href="/_desktop/legacy" data-desktop-legacy>Черновики Windows v2</a> · <button type="button" class="btn ghost small">Выйти из аккаунта</button></section>`), 1)
				body = bytes.ReplaceAll(body, []byte(`<script defer src="funnel-client.js?v=public-domain-1"></script>`), nil)
			}
		}
		switch ext := path.Ext(file); ext {
		case ".js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		case ".json":
			w.Header().Set("Content-Type", "application/json")
		default:
			if typ := mime.TypeByExtension(ext); typ != "" {
				w.Header().Set("Content-Type", typ)
			}
		}
		http.ServeContent(w, r, file, time.Time{}, bytes.NewReader(body))
	}
}

func requestLanguage(r *http.Request) string {
	if r.URL.Query().Get("lang") == "en" {
		return "en"
	}
	return "ru"
}
func localWrite(r *http.Request, origin string) bool {
	return r.Method == http.MethodPost && r.Header.Get("Origin") == origin && r.Header.Get("Content-Type") == "application/json"
}
func externalAllowed(link string) bool {
	u, err := url.Parse(link)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	switch u.Hostname() {
	case "albionscan.online", "www.albion-online-data.com", "albion-online-data.com", "github.com", "albiononline.com", "www.albiononline.com":
		return true
	}
	return false
}

func proxyData(w http.ResponseWriter, r *http.Request, origin string, g *gate) {
	p := r.URL.Path
	allowed := p == "/api/sync" || p == "/api/guild" || strings.HasPrefix(p, "/api/guild/") || p == "/api/feedback" || strings.HasPrefix(p, "/gi/")
	if !allowed || len(r.URL.RawQuery) > 2048 || r.Method != http.MethodGet && r.Method != http.MethodPut && r.Method != http.MethodPost {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet && !((r.Method == http.MethodPost || r.Method == http.MethodPut) && r.Header.Get("Origin") == origin && r.Header.Get("Content-Type") == "application/json") {
		http.Error(w, "Forbidden", 403)
		return
	}
	target := &url.URL{Scheme: "https", Host: "albionscan.online", Path: p, RawQuery: r.URL.RawQuery}
	req, err := http.NewRequestWithContext(r.Context(), r.Method, target.String(), http.MaxBytesReader(w, r.Body, 1024*1024))
	if err != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	for _, h := range []string{"Accept", "Content-Type", "X-Sync-Code", "X-Officer-Key", "X-Admin-Key"} {
		if v := r.Header.Get(h); v != "" {
			req.Header.Set(h, v)
		}
	}
	res, err := g.client.Do(req)
	if err != nil {
		http.Error(w, "Data temporarily unavailable", 502)
		return
	}
	defer res.Body.Close()
	typ := res.Header.Get("Content-Type")
	if !strings.HasPrefix(typ, "application/json") {
		http.Error(w, "Data temporarily unavailable", 502)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(res.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(res.Body, 16*1024*1024))
}
