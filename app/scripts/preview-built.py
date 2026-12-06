#!/usr/bin/env python3
"""Serve the prepared static build locally, including React Router deep links."""
import argparse
import json
from local_account import DesktopAccount, COOKIE, LIFETIME
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit
import threading
import webbrowser

parser = argparse.ArgumentParser()
parser.add_argument('directory', type=Path)
parser.add_argument('--port', type=int, default=8050)
parser.add_argument('--no-open', action='store_true')
parser.add_argument('--wohnung', type=Path, help='Private Wohnungsdatei für die lokale Möbelansicht')
args = parser.parse_args()
root = args.directory.resolve()
account = DesktopAccount(args.wohnung.resolve().with_name('desktop-account.json') if args.wohnung else None)
local_hosts = {f'127.0.0.1:{args.port}', f'localhost:{args.port}'}


class PreviewHandler(SimpleHTTPRequestHandler):
    def local_request(self, write=False):
        host = self.headers.get('Host')
        origin = self.headers.get('Origin')
        if host not in local_hosts or (origin is not None and origin != 'http://' + host):
            self.send_error(403)
            return False
        if write and (origin != 'http://' + host or self.headers.get_content_type() != 'application/json'):
            self.send_error(403)
            return False
        return True

    def auth_reply(self, status, active=False, cookie=None):
        data = json.dumps({'enabled': account.enabled(), 'role': 'ADMIN' if active else None}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        if cookie is not None:
            age = LIFETIME if cookie else 0
            self.send_header('Set-Cookie', f'{COOKIE}={cookie}; HttpOnly; SameSite=Strict; Path=/__local; Max-Age={age}')
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in ('/__local/login', '/__local/logout') or not account.enabled():
            self.send_error(404)
            return
        if not self.local_request(write=True):
            return
        if path == '/__local/logout':
            account.logout(account.session(self.headers))
            self.auth_reply(200, cookie='')
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2048:
                raise ValueError()
            values = json.loads(self.rfile.read(length))
            email, password = values['email'], values['password']
            if not isinstance(email, str) or not isinstance(password, str):
                raise ValueError()
        except (ValueError, KeyError, TypeError):
            self.auth_reply(400)
            return
        status, token = account.login(email, password)
        self.auth_reply(status, active=bool(token), cookie=token or None)

    def do_GET(self):
        requested = unquote(urlsplit(self.path).path)
        if requested.startswith('/__local/') and not self.local_request():
            return
        if requested == '/__local/session':
            self.auth_reply(200, active=account.active(account.session(self.headers)))
            return
        if args.wohnung and requested == '/wohnung':
            self.send_response(302)
            self.send_header('Location', '/saugroboter?live&plan=wohnung&ansicht=moebel')
            self.end_headers()
            return
        if requested in ('/__local/wohnung.json', '/__local/wohnung-laser.json', '/__local/aquarium.jpg'):
            if not account.active(account.session(self.headers)):
                self.auth_reply(401)
                return
            file = args.wohnung
            photo = requested.endswith('.jpg')
            if requested.endswith('/wohnung-laser.json') and file:
                file = file.with_name('wohnung-nico-laser.json')
            if photo and file:
                file = file.with_name('aquarium.jpg')
            if not file or not file.is_file():
                self.send_error(404)
                return
            data = file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', 'image/jpeg' if photo else 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        candidate = (root / requested.lstrip('/')).resolve()
        if not candidate.is_relative_to(root):
            self.send_error(403)
            return
        if not candidate.exists() and not Path(requested).suffix:
            self.path = '/index.html'
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

server = ThreadingHTTPServer(('127.0.0.1', args.port), partial(PreviewHandler, directory=str(root)))
url = f'http://127.0.0.1:{args.port}/'
print(f'Omega Atelier — lokale Vorschau: {url}', flush=True)
print('Zum Beenden dieses Fenster schließen oder Ctrl+C drücken.', flush=True)
if not args.no_open:
    threading.Timer(.5, lambda: webbrowser.open(url)).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    server.server_close()
