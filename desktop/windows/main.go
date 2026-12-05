package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"time"
)

//go:embed ui.html ui.js ui.css desktop-shell.js payload/site payload/items.json payload/aodp-installer.exe payload/LICENSE-AODP
var files embed.FS

type asset struct {
	path, mime, filename string
}

var assets = map[string]asset{
	"/":               {"ui.html", "text/html; charset=utf-8", ""},
	"/ui.js":          {"ui.js", "text/javascript; charset=utf-8", ""},
	"/ui.css":         {"ui.css", "text/css; charset=utf-8", ""},
	"/items.json":     {"payload/items.json", "application/json; charset=utf-8", ""},
	"/aodp-license":   {"payload/LICENSE-AODP", "text/plain; charset=utf-8", ""},
	"/aodp-installer": {"payload/aodp-installer.exe", "application/octet-stream", "albiondata-client-0.1.61-amd64-installer.exe"},
}

func companion(host, path string, gate *gate) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host || !strings.HasPrefix(r.URL.Path, path) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		route := "/" + strings.TrimPrefix(r.URL.Path, path)
		if r.Method == http.MethodPost {
			if (route != "/draft" && route != "/logout") || r.Header.Get("Origin") != "http://"+host || r.Header.Get("Content-Type") != "application/json" {
				http.Error(w, "Invalid request", 400)
				return
			}
			if route == "/logout" {
				gate.reset()
				w.WriteHeader(204)
				return
			}
		} else if r.Method != http.MethodGet {
			http.Error(w, "Invalid request", 400)
			return
		}
		if route == "/status" {
			info := gate.authorize(r.Context())
			info.Owner = ""
			writeJSON(w, 200, info)
			return
		}
		if route == "/draft" || route == "/items.json" || route == "/aodp-installer" {
			info := gate.authorize(r.Context())
			if info.State != "ready" {
				http.Error(w, "Sign-in or update required", 403)
				return
			}
			if route == "/draft" {
				gate.draft(w, r, info.Owner)
				return
			}
		}
		file, ok := assets[route]
		if !ok {
			http.NotFound(w, r)
			return
		}
		body, err := files.ReadFile(file.path)
		if err != nil {
			http.Error(w, "Asset unavailable", 500)
			return
		}
		w.Header().Set("Content-Type", file.mime)
		if file.filename != "" {
			w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", file.filename))
		}
		_, _ = w.Write(body)
	}
}

func main() {
	noBrowser := flag.Bool("no-browser", false, "local test mode without a Windows window")
	flag.Parse()
	address := "127.0.0.1:31684"
	if *noBrowser {
		address = "127.0.0.1:0"
	}
	listener, err := net.Listen("tcp4", address)
	if err != nil {
		showStartupError("Не удалось запустить Albion Scanner. Если он уже открыт, найди его на панели задач. / Could not start Albion Scanner. Check the taskbar.")
		return
	}
	defer listener.Close()
	host := listener.Addr().String()
	config, err := os.UserConfigDir()
	if err != nil {
		showStartupError("Не удалось открыть папку приложения. / Could not open the application folder.")
		return
	}
	key := nonce()
	gate := newGate(filepath.Join(config, "AlbionScanner", "drafts"))
	srv := &http.Server{Handler: nativeWindow(host, key, gate, openExternal), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, WriteTimeout: 20 * time.Second}
	url := "http://" + host + "/_desktop/start/" + key
	if !*noBrowser {
		go func() { _ = srv.Serve(listener) }()
		if err := showNative(url, config); err != nil {
			showStartupError("Не удалось открыть окно Albion Scanner. Установи или обнови Microsoft Edge WebView2 Runtime с сайта Microsoft. / Install or update Microsoft Edge WebView2 Runtime from Microsoft.")
		}
		_ = srv.Close()
		return
	}
	fmt.Printf("Albion Scanner Desktop: %s\n", url)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	go func() {
		<-ctx.Done()
		wait, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(wait)
	}()
	if err := srv.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Print(err)
	}
}
