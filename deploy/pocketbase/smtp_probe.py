"""One explicitly approved SMTP test; never print credentials or resend on ambiguity."""
import os
import re
import smtplib
import ssl
import sys
from email.message import EmailMessage
from pathlib import Path


def main():
    if len(sys.argv) != 4 or sys.argv[3] != "--send":
        return 2
    recipient, identifier = sys.argv[1:3]
    if not re.fullmatch(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", recipient):
        return 2
    if not re.fullmatch(r"smtp-check-[0-9]{8}-[0-9]{4}", identifier):
        return 2
    conf = dict(line.split("=", 1) for line in
                Path("/etc/albion-pocketbase/credentials.env").read_text().splitlines()
                if line.startswith("PB_RESEND_SMTP_") and "=" in line)
    port = int(conf["PB_RESEND_SMTP_PORT"])
    key = conf["PB_RESEND_SMTP_KEY"]
    if port not in (465, 2465) or not re.fullmatch(r"re_[A-Za-z0-9_-]{16,190}", key):
        return 2
    mail = EmailMessage()
    mail["From"] = "Albion Scanner <no-reply@notify.albionscan.online>"
    mail["To"] = recipient
    mail["Subject"] = "Проверка почты Albion Scanner"
    mail["Message-ID"] = f"<{identifier}@notify.albionscan.online>"
    mail.set_content("Это тестовое письмо с сайта Albion Scanner")
    marker = Path("/run/albion-" + identifier)
    if marker.is_file():
        print(marker.read_text().strip())
        return 3
    with smtplib.SMTP_SSL("smtp.resend.com", port, context=ssl.create_default_context(), timeout=12) as smtp:
        smtp.login("resend", key)
        fd = os.open(marker, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(fd, "w") as lock:
            lock.write("SMTP_TEST_ATTEMPTED\n")
        if smtp.send_message(mail):
            return 4
        marker.write_text("SMTP_TEST_ACCEPTED\n")
        print("SMTP_TEST_ACCEPTED", flush=True)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, smtplib.SMTPException):
        print("SMTP_TEST_CHECK_PROVIDER_LOG")
        sys.exit(1)
