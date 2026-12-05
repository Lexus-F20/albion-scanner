# Albion Scanner Desktop for Windows x64

Portable companion for 64-bit Windows. It opens a local browser UI, includes the bilingual item catalog, and can prepare an inventory JSON snapshot offline. On the site (or an Android build containing the transfer feature), open Inventory → Transfer inventory (JSON) and review the file. Matching item/quality quantities are updated; unrelated positions are retained. Nothing is sent to the server by the inventory transfer.

The executable also embeds the unmodified installer from [Albion Online Data Project 0.1.61](https://github.com/ao-data/albiondata-client/releases/tag/0.1.61) and its MIT license. The separate official client collects market and gold prices; it does not export your bag. It is not started or installed automatically. This companion has no packet capture, game injection, credentials, or network listener beyond 127.0.0.1. Do not close the console while using the companion page.

Build from a fresh checkout on Linux/WSL with Go, curl, and sha256sum: `bash desktop/windows/build.sh`. The script verifies the upstream installer hash before embedding and creates the Windows EXE and its checksum in `desktop/windows/dist`. The companion is unsigned. Run only a copy matching the published checksum from a trusted source; the bundled official installer remains unmodified.

Windows-native launch and driver installation require a real Windows machine to verify. The local browser interface can also be exercised on Linux using `go run . -no-browser` in this directory after the build script prepares the payloads.
