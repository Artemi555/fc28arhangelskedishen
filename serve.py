#!/usr/bin/env python3
"""Локальный статический сервер для FC 28 · Arkhangelsk Edition.

Использование:
    python3 serve.py          # http://localhost:3000
    python3 serve.py 8080     # свой порт
"""
import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))


class GameHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
    }

    def end_headers(self):
        # Разметку и скрипты отдаём без кеша (правки видны сразу после перезагрузки),
        # статические картинки кешируем — они не меняются на лету.
        path = self.path.split("?", 1)[0]
        if path.endswith("/") or path.endswith(".html") or path.endswith(".js"):
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
    handler = partial(GameHandler, directory=ROOT)
    server = ThreadingHTTPServer(("0.0.0.0", port), handler)
    print(f"Game is available on http://0.0.0.0:{port}/ (serving {ROOT})", flush=True)
    server.serve_forever()
