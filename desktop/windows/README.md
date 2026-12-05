# Albion Scanner Desktop for Windows x64

Portable companion for 64-bit Windows. It opens a local browser UI, includes the bilingual item catalog, and can prepare an inventory JSON snapshot offline. On the site (or an Android build containing the transfer feature), open Inventory → Transfer inventory (JSON) and review the file. Matching item/quality quantities are updated; unrelated positions are retained. Nothing is sent to the server by the inventory transfer.

The executable also embeds the unmodified installer from [Albion Online Data Project 0.1.61](https://github.com/ao-data/albiondata-client/releases/tag/0.1.61) and its MIT license. The separate official client collects market and gold prices; it does not export your bag. It is not started or installed automatically. This companion has no packet capture, game injection, credentials, or network listener beyond 127.0.0.1. Do not close the console while using the companion page.

Build from a fresh checkout on Linux/WSL with Go, curl, and sha256sum: `bash desktop/windows/build.sh`. The script verifies the upstream installer hash before embedding and creates the Windows EXE and its checksum in `desktop/windows/dist`. The companion is unsigned. Run only a copy matching the published checksum from a trusted source; the bundled official installer remains unmodified.

Windows-native launch and driver installation require a real Windows machine to verify. The local browser interface can also be exercised on Linux using `go run . -no-browser` in this directory after the build script prepares the payloads.

## Sign-in and required updates (v2 and later)

The companion opens an official website approval page. Passwords and the website cookie never leave the site. Match the pairing code, approve, and return to the companion. Local tools stay locked until an account is verified and the version passes online policy. Logging out of the website revokes the companion on its next online check; the local sign-out button only ends this instance. Internet access is required. Drafts are stored per account under the local Windows profile and kept when switching executable versions.

To ship a newer version, bump the integer in `version.txt`. Main-branch CI publishes the exact smoke-tested executable and its SHA-256 at the corresponding `desktop-vN` release. Verify that both assets are downloadable **before** changing the numerical latest/minimum policy in `worker/desktop.js` in a separate production deployment. Raising the minimum blocks the old executable; do not remove a working download until a replacement is available. The app directs the user to the fixed repository release; it never downloads or starts update code automatically. Previously distributed preview binaries that did not have this gate cannot be revoked remotely.
