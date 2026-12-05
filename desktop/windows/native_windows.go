package main

import (
	"fmt"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
)

var shellExecute = syscall.NewLazyDLL("shell32.dll").NewProc("ShellExecuteW")
var messageBox = syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW")

func openExternal(url string) error {
	verb, _ := syscall.UTF16PtrFromString("open")
	target, err := syscall.UTF16PtrFromString(url)
	if err != nil {
		return err
	}
	result, _, _ := shellExecute.Call(0, uintptr(unsafe.Pointer(verb)), uintptr(unsafe.Pointer(target)), 0, 0, 1)
	runtime.KeepAlive(verb)
	runtime.KeepAlive(target)
	if result <= 32 {
		return fmt.Errorf("Windows cannot open the browser (%d)", result)
	}
	return nil
}

func showStartupError(text string) {
	msg, _ := syscall.UTF16PtrFromString(text)
	title, _ := syscall.UTF16PtrFromString("Albion Scanner")
	_, _, _ = messageBox.Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x10)
	runtime.KeepAlive(msg)
	runtime.KeepAlive(title)
}

func showNative(url, config string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	view := webview2.NewWithOptions(webview2.WebViewOptions{
		DataPath:      filepath.Join(config, "AlbionScanner", "WebView2"),
		AutoFocus:     true,
		WindowOptions: webview2.WindowOptions{Title: "Albion Scanner", Width: 1200, Height: 790, Center: true},
	})
	if view == nil {
		return fmt.Errorf("WebView2 no window")
	}
	defer view.Destroy()
	view.Navigate(url)
	view.Run()
	return nil
}
