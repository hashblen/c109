#!/usr/bin/env python3
"""Local static server for the Comiket 109 offline catalog viewer.

Serves this folder on http://127.0.0.1:<port>/ (loopback only) and opens the
default browser. No third-party packages are required.

Usage:
    python serve.py              # start on port 8765 and open the browser
    python serve.py --no-open    # do not open the browser
    python serve.py --port 9000  # choose the starting port
"""
import argparse
import functools
import http.server
import os
import socket
import sys
import threading
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PORT = 8765


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".html": "text/html; charset=utf-8",
        ".htm": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".webp": "image/webp",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webmanifest": "application/manifest+json",
    }

    def end_headers(self):
        path = self.path.split("?", 1)[0]
        if path.startswith("/data/images/"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if getattr(self.server, "verbose", False):
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def bind(port_start, host="127.0.0.1", tries=20):
    for port in range(port_start, port_start + tries):
        try:
            return Server((host, port), functools.partial(Handler, directory=ROOT)), host, port
        except OSError:
            continue
    raise SystemExit("空いているポートが見つかりませんでした（%d〜%d）。--port で指定してください。" % (port_start, port_start + tries - 1))


def main(argv=None):
    ap = argparse.ArgumentParser(description="Comiket 109 offline catalog local server")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--no-open", action="store_true")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args(argv)

    if not os.path.exists(os.path.join(ROOT, "index.html")):
        raise SystemExit("index.html が見つかりません: " + ROOT)
    srv, host, port = bind(args.port, args.host)
    srv.verbose = args.verbose
    url = "http://%s:%d/" % (host, port)
    print("コミケ109 オフラインカタログ: " + url)
    print("終了するには Ctrl+C を押してください。")
    sys.stdout.flush()
    if not args.no_open:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        print("\n停止しました。")
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
