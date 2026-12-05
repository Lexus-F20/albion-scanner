//go:build !windows

package main

import (
	"errors"
	"log"
)

func openExternal(string) error { return errors.New("browser launch is only supported on Windows") }
func showNative(string, string) error {
	return errors.New("Windows is required; run with -no-browser for tests")
}
func showStartupError(text string) { log.Print(text) }
