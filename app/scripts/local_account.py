"""One loopback-only account for the private desktop preview."""
import hashlib
import hmac
import json
import secrets
import threading
import time
from collections import deque
from http.cookies import CookieError, SimpleCookie

COOKIE = "omega_desktop_session"
LIFETIME = 12 * 60 * 60


def derive(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600_000)


class DesktopAccount:
    def __init__(self, path):
        self.path = path
        self.sessions = {}
        self.failures = deque()
        self.lock = threading.Lock()

    def enabled(self):
        return bool(self.path and self.path.is_file())

    def session(self, headers):
        cookie = SimpleCookie()
        try:
            cookie.load(headers.get("Cookie", ""))
        except CookieError:
            return ""
        item = cookie.get(COOKIE)
        return item.value if item else ""

    def active(self, token):
        with self.lock:
            return self.sessions.get(token, 0) > time.monotonic()

    def login(self, email, password):
        with self.lock:
            now = time.monotonic()
            while self.failures and self.failures[0] <= now - 60:
                self.failures.popleft()
            if len(self.failures) >= 6:
                return 429, ""
            verifier = json.loads(self.path.read_bytes())
            digest = derive(password, bytes.fromhex(verifier["salt"]))
            if not (hmac.compare_digest(digest, bytes.fromhex(verifier["hash"])) and
                    hmac.compare_digest(email.strip().casefold().encode(), verifier["email"].encode())):
                self.failures.append(now)
                return 401, ""
            self.failures.clear()
            self.sessions = {key: expiry for key, expiry in self.sessions.items() if expiry > now}
            token = secrets.token_urlsafe(32)
            self.sessions[token] = now + LIFETIME
            return 200, token

    def logout(self, token):
        with self.lock:
            self.sessions.pop(token, None)
