"""Loopback-only smoke test of PocketBase using an ephemeral DB and SMTP sink."""
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import time
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from aiosmtpd.controller import Controller

ADMIN = "admin@example.invalid"
USER = "tester@example.invalid"
PASSWORD = "demo-" + secrets.token_urlsafe(24)
NEXT = "demo-" + secrets.token_urlsafe(24)
ADMIN_PASSWORD = "demo-" + secrets.token_urlsafe(24)
MAIL = Queue()
ENROLL_KEY = secrets.token_hex(32)
ROUTE = "/api/collections/users/"


class Inbox:
    async def handle_DATA(self, _server, _session, _envelope):
        MAIL.put(_envelope.content.decode(errors="replace"))
        return "250 OK"


def port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(binary, data, web, smtp):
    common = [str(binary), "--dir", data, "--migrationsDir",
              str(Path(__file__).resolve().parent / "pb_migrations"), "--hooksDir", str(Path(__file__).resolve().parent / "pb_hooks"),
              "--automigrate=false"]
    subprocess.run([*common, "migrate", "up"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([*common, "superuser", "create", ADMIN, ADMIN_PASSWORD],
                   check=True, stdout=subprocess.DEVNULL)
    with subprocess.Popen([*common, "serve", "--http", f"127.0.0.1:{web}"],
                          stdout=subprocess.DEVNULL, env={**os.environ, "PB_ENROLL_KEY": ENROLL_KEY, "PB_STATS_OWNER_EMAIL": USER}) as proc:
        try:
            def call(path, body=None, token=None, expected=200, method=None, enroll=None):
                headers = {"Content-Type": "application/json"}
                if enroll:
                    headers["X-Albion-Enroll"] = enroll
                if token:
                    headers["Authorization"] = token
                req = Request(f"http://127.0.0.1:{web}{path}",
                              json.dumps(body).encode() if body is not None else None,
                              headers, method=method)
                try:
                    res = urlopen(req, timeout=3)
                except HTTPError as exc:
                    res = exc
                with res:
                    assert res.code == expected, f"{path}: HTTP {res.code}, expected {expected}"
                    return json.loads(res.read() or "null")

            for i in range(60):
                try:
                    call("/api/health")
                    break
                except URLError:
                    if i == 59 or proc.poll() is not None:
                        raise
                    time.sleep(.1)
            token = call("/api/collections/_superusers/auth-with-password",
                         {"identity": ADMIN, "password": ADMIN_PASSWORD})["token"]
            # Tokens are captured only by the loopback sink and never printed.
            call("/api/settings", {
                "smtp": {"enabled": True, "host": "127.0.0.1", "port": smtp, "tls": False},
                "meta": {"appName": "Albion Scanner Pilot", "appURL": f"http://127.0.0.1:{web}",
                         "senderName": "Pilot", "senderAddress": "pilot@example.invalid"},
            }, token, method="PATCH")
            call(ROUTE + "records", {"email": USER, "password": PASSWORD,
                                    "passwordConfirm": PASSWORD}, expected=403)
            call(ROUTE + "records", expected=403)
            call("/api/albion/enroll", {"email": USER}, expected=403)
            call("/api/albion/enroll", {"email": USER}, expected=204, enroll=ENROLL_KEY)
            # Enrollment must not switch the account to a caller-supplied password.
            call("/api/albion/enroll", {"email": USER, "password": PASSWORD},
                 expected=204, enroll=ENROLL_KEY)
            def login(pw, expected=200):
                return call(ROUTE + "auth-with-password", {"identity": USER, "password": pw},
                            expected=expected)

            def mail_token():
                import email
                msg = email.message_from_string(MAIL.get(timeout=8))
                for part in msg.walk():
                    raw = part.get_payload(decode=True)
                    if isinstance(raw, bytes):
                        match = re.search(r"/account/#code=([A-Za-z0-9._-]+)", raw.decode(errors="replace"))
                        if match:
                            return match[1]
                raise AssertionError("Reset link not found in test mail")

            def set_password(pw):
                call(ROUTE + "request-password-reset", {"email": USER}, expected=204)
                code = mail_token()
                call(ROUTE + "confirm-password-reset", {
                    "token": code, "password": pw, "passwordConfirm": pw,
                }, expected=204)
                return code

            login(PASSWORD, 400)
            print("PASS: public data access blocked; sign-in before email confirmation denied")
            first = set_password(PASSWORD)
            session = login(PASSWORD)
            assert session["record"]["verified"] is True
            call(ROUTE + "auth-refresh", {}, session["token"])
            print("PASS: signup via test mail sets chosen password and allows sign-in")

            # Real counts, scoped to this synthetic loopback database.
            stats = {"operation": "registrationStats"}
            other = "ordinary@example.invalid"
            regular = call(ROUTE + "records", {"email": other, "password": NEXT,
                          "passwordConfirm": NEXT, "verified": True}, token=token)
            regular_token = call(ROUTE + "auth-with-password", {"identity": other, "password": NEXT})["token"]
            # Give one record an older creation timestamp, without touching auth data.
            import sqlite3
            with sqlite3.connect(Path(data) / "data.db") as db:
                db.execute("UPDATE users SET created = '2020-01-01 00:00:00.000Z' WHERE id = ?", (regular["id"],))
            call("/api/albion/enroll", stats, session["token"], expected=403)
            call("/api/albion/enroll", stats, expected=403, enroll=ENROLL_KEY)
            call("/api/albion/enroll", stats, regular_token, expected=403, enroll=ENROLL_KEY)
            call("/api/albion/enroll", stats, token, expected=403, enroll=ENROLL_KEY)
            counts = call("/api/albion/enroll", stats, session["token"], enroll=ENROLL_KEY)
            assert counts == {"total": 2, "verified": 2, "last7Days": 1}, counts
            print("PASS: owner-only aggregate, ordinary users and superuser tokens denied")
            second = set_password(NEXT)
            assert first != second
            login(PASSWORD, 400)
            call(ROUTE + "auth-refresh", {}, session["token"], expected=401)
            call(ROUTE + "confirm-password-reset", {
                "token": second, "password": PASSWORD, "passwordConfirm": PASSWORD,
            }, expected=400)
            assert login(NEXT)["record"]["id"] == session["record"]["id"]
            print("PASS: recovery invalidates old password, old session and used link")
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == "__main__":
    with TemporaryDirectory(prefix="albion-pb-smoke-") as data:
        smtp, web = port(), port()
        while web == smtp:
            web = port()
        server = Controller(Inbox(), hostname="127.0.0.1", port=smtp)
        server.start()
        try:
            run(Path(sys.argv[1]).resolve(), data, web, smtp)
        finally:
            server.stop()
