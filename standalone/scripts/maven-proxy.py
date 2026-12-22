#!/usr/bin/env python3
"""Local Maven repository proxy for sandboxes where Java TCP egress is
blocked but curl/python egress works. Gradle talks HTTP to 127.0.0.1;
this process fetches artifacts from Google Maven / Maven Central /
Gradle Plugin Portal through the environment proxy and caches them.

Usage: python3 scripts/maven-proxy.py [port] [cache-dir]
Then:  gradle -I scripts/maven-local.init.gradle assembleDebug
"""
import hashlib
import os
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 18080
CACHE = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.home() / ".cache" / "osa-maven-proxy"
UPSTREAMS = [
    "https://dl.google.com/dl/android/maven2",
    "https://repo.maven.apache.org/maven2",
    "https://plugins.gradle.org/m2",
]
CACHE.mkdir(parents=True, exist_ok=True)


def fetch(path: str) -> tuple[int, bytes]:
    key = hashlib.sha256(path.encode()).hexdigest()
    cached = CACHE / key
    if cached.exists():
        return 200, cached.read_bytes()
    for base in UPSTREAMS:
        url = base + path
        proc = subprocess.run(
            ["curl", "-sL", "-w", "\n%{http_code}", url],
            capture_output=True,
            timeout=180,
        )
        out = proc.stdout
        body, _, code = out.rpartition(b"\n")
        if code.strip() == b"200" and body:
            cached.write_bytes(body)
            return 200, body
    return 404, b"not found"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        code, body = fetch(self.path)
        self.send_response(code)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_HEAD(self):  # noqa: N802
        code, body = fetch(self.path)
        self.send_response(code)
        self.send_header("content-length", str(len(body)))
        self.end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("maven-proxy %s\n" % (fmt % args))


if __name__ == "__main__":
    print(f"maven-proxy on 127.0.0.1:{PORT}, cache {CACHE}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
