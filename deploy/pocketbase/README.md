# Closed PocketBase pilot
This is opt-in. The public website and the Android app continue to work as guests. Do not publish PocketBase itself or enable registration for arbitrary addresses with this configuration.

## Before opening the pilot
- Use a separate unprivileged user, loopback-only PocketBase, a persistent private SQLite directory, an encrypted settings key and a tested backup/restore. Do not use the test superuser or the bootstrap link in production. Disable development and hook reload modes. Monitor resource use alongside the VPN. Release v0.40.6 was tested with an empty database; use a new data directory for this provider, and review updates before applying migrations.
- Expose only exact paths (service-to-service) on `auth-api.albionscan.online`: `/api/albion/enroll` and `/api/collections/users/{auth-with-password,auth-refresh,request-password-reset,confirm-password-reset}`. Use a Cloudflare Tunnel to the loopback address, a Cloudflare Access **Service Auth** policy allowing only the Worker's service token, and a final `http_status:404` ingress rule. Never expose `/_/`, database or administrative endpoints. Verify denial without the service token and denial for admin paths even with it. Leave existing listeners, SSH port and VPN configuration unchanged.
- Mail: verify the sending-only subdomain in Resend, disable open/click tracking, set strict TLS, and use a send-only credential. In PocketBase use an app URL of `https://albionscan.online` (without a trailing slash), and an authenticated From address. Do not print mail tokens, credentials or message bodies in infrastructure logs. Check delivery and the exact recovery link in an actual test inbox before a wider launch.
- Worker secrets/variables: `ACCOUNT_PROVIDER=pocketbase`, `PB_PILOT_EMAIL` (a single agreed test address), `PB_ENROLL_KEY` (32 random bytes, hex; same value in PocketBase), `PB_ACCESS_ID`, and `PB_ACCESS_SECRET`. Enable `ACCOUNT_ENABLED=true` last. Set it back to `false` for immediate rollback. Use a protected secret entry interface, not chat, commits, shell history, screenshots, or example files.
- Verify on a phone: old host stays guest-only; new host shows signup only after enabling; unrelated addresses send no mail; inviter reaches the new password form and can log in; reset invalidates the old password and session; logout works; guest scanner, local lists, and legacy sync are unaffected.
- Before any public rollout, review the data residency requirements for the intended audience, abuse controls and a sustainable email quota, service availability, backups and account deletion. The baked-in limit and single address are for a private pilot only.

## Automated local check
Use the official PocketBase v0.40.6 binary and check its published SHA-256 digest. Install `aiosmtpd==1.4.6` into a temporary Python environment and run:

```sh
python deploy/pocketbase/smoke.py /path/to/pocketbase
node --test tests/pocketbase-account.test.mjs
```

The mail sink only listens on 127.0.0.1. The test removes its database automatically.

## Installation layout on Aeza
`albion-pocketbase.service` is a standalone unit; it does not replace existing VPS services or occupy TCP 443. Install the verified binary and these two code directories in `/opt/albion-pocketbase/`, owned by root, writable only by root. Install the unit in `/etc/systemd/system/`. Set `PB_SETTINGS_KEY` (exactly 32 random ASCII characters) and `PB_ENROLL_KEY` (64 hex characters) via a private root-owned mode-0600 `/etc/albion-pocketbase/credentials.env`. Keep the encryption key separately in a secure backup alongside recoverable database backups. Check that the selected loopback port is not occupied before starting. Start only this service first; verify its loopback health and limits before enabling automatic startup.

Do not share PocketBase's admin port or bootstrap link. For local setup, use a securely authenticated local/SSH admin session without changing the existing SSH configuration. If setting up a tunnel, use `tunnel.example.yml` as a reference for a **separate** tunnel; do not overwrite any existing Cloudflare configuration. Validate routing against public and admin paths while leaving the site feature disabled.

### Owner registration statistics

The portal sends a same-origin POST after sign-in. The Worker forwards its
live user credential to the existing private enrollment route, under a fixed
read-only operation; the hook requires the same machine-side protections and
checks the verified user's email against the VPS environment variable
`PB_STATS_OWNER_EMAIL`. Set this explicitly for the site's owner. This is
independent of the registration invite setting. Only counts from the `users`
table are returned: records currently present, verified, and created in the
last seven days. The counts do not include PocketBase administrators or visitors.
No new tunnel paths or administrative endpoints are needed.
