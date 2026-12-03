#!/usr/bin/env python3
"""Tiny dev server for UAE Live.

Serves the static app and proxies the few data sources that can't be
called straight from the browser (no CORS, or a key that must stay private).

    python3 server.py            # http://localhost:5173
    TOMTOM_KEY=xxx python3 server.py   # also enables the traffic layer
"""
import json
import os
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "5173"))
ROOT = os.path.dirname(os.path.abspath(__file__))
TOMTOM_KEY = os.environ.get("TOMTOM_KEY", "").strip()

# adsb.lol: free, keyless ADS-B data. 250 nm around the middle of the UAE.
FLIGHTS_URL = "https://api.adsb.lol/v2/point/24.4/54.6/250"
FLIGHTS_TTL = 5  # seconds
_cache = {"flights": (0.0, b"")}
_tiles = {}
def _empty_png():
    """A valid 1x1 transparent PNG, served when an upstream tile is missing."""
    import struct, zlib
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"\x00" + b"\x00" * 4)) + chunk(b"IEND", b"")


EMPTY_PNG = _empty_png()


def fetch(url, timeout=10):
    req = urllib.request.Request(url, headers={"User-Agent": "uae-live-mvp/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read(), r.headers.get("Content-Type", "application/octet-stream")
    except urllib.error.URLError as e:
        # macOS's bundled Python ships an old LibreSSL that some servers refuse.
        # Fall back to the system curl, which has a modern TLS stack.
        if "SSL" not in str(e.reason):
            raise
        import subprocess
        out = subprocess.run(["curl", "-sfL", "-m", str(timeout), "-A", "uae-live-mvp/0.1", url],
                             capture_output=True, timeout=timeout + 5)
        if out.returncode != 0:
            raise
        return out.stdout, "application/octet-stream"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if "/api/traffic/" not in (args[0] if args else ""):
            super().log_message(fmt, *args)

    def send_bytes(self, body, ctype, status=200, cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, obj, status=200):
        self.send_bytes(json.dumps(obj).encode(), "application/json", status)

    def do_GET(self):
        path = self.path.split("?", 1)[0]

        if path == "/api/config":
            return self.send_json({"traffic": bool(TOMTOM_KEY)})

        if path == "/api/flights":
            ts, body = _cache["flights"]
            if time.time() - ts > FLIGHTS_TTL or not body:
                try:
                    body, _ = fetch(FLIGHTS_URL)
                    _cache["flights"] = (time.time(), body)
                except Exception as e:  # serve stale data if we have it
                    if not body:
                        return self.send_json({"error": str(e), "ac": []}, 502)
            return self.send_bytes(body, "application/json")

        if path == "/api/route":
            # In-app directions via the FOSSGIS OSRM servers (OpenStreetMap data).
            from urllib.parse import parse_qs, urlparse
            q = parse_qs(urlparse(self.path).query)
            try:
                # Either from=lon,lat&to=lon,lat, or points=lon,lat;lon,lat;... (2–12 stops, a day trip)
                raw = q["points"][0].split(";") if "points" in q else [q["from"][0], q["to"][0]]
                pts = [[float(v) for v in p.split(",")] for p in raw]
                assert 2 <= len(pts) <= 12 and all(len(p) == 2 for p in pts)
            except (KeyError, ValueError, AssertionError):
                return self.send_json({"error": "need from=lon,lat&to=lon,lat or points=lon,lat;..."}, 400)
            mode = "foot" if q.get("mode", ["car"])[0] == "foot" else "car"
            steps = "false" if "points" in q else "true"
            coords = ";".join(f"{p[0]:.5f},{p[1]:.5f}" for p in pts)
            url = (f"https://routing.openstreetmap.de/routed-{mode}/route/v1/driving/{coords}"
                   f"?overview=full&geometries=geojson&steps={steps}")
            try:
                body, _ = fetch(url, timeout=20)
                return self.send_bytes(body, "application/json")
            except Exception as e:
                return self.send_json({"error": str(e)}, 502)

        if path.startswith("/api/radar/"):
            # RainViewer tiles are immutable per frame path, so cache them in memory.
            # This also avoids the browser's CORS failures when RainViewer rate-limits.
            rest = path[len("/api/radar/"):]
            if not all(part.replace("_", "").replace(".png", "").isalnum() for part in rest.split("/")):
                return self.send_json({"error": "bad tile"}, 400)
            hit = _tiles.get(rest)
            if hit is None:
                try:
                    hit, _ = fetch(f"https://tilecache.rainviewer.com/v2/radar/{rest}")
                    _tiles[rest] = hit
                    if len(_tiles) > 3000:
                        _tiles.pop(next(iter(_tiles)))
                except Exception:
                    # Upstream missing or rate-limited (429): blank tile, never cached.
                    return self.send_bytes(EMPTY_PNG, "image/png")
            return self.send_bytes(hit, "image/png", cache="public, max-age=600")

        if path.startswith("/api/traffic/"):
            if not TOMTOM_KEY:
                return self.send_json({"error": "TOMTOM_KEY not set"}, 404)
            try:
                z, x, y = path[len("/api/traffic/"):].removesuffix(".png").split("/")
                int(z), int(x), int(y)
            except ValueError:
                return self.send_json({"error": "bad tile"}, 400)
            url = (f"https://api.tomtom.com/traffic/map/4/tile/flow/relative0/"
                   f"{z}/{x}/{y}.png?key={TOMTOM_KEY}&tileSize=256")
            try:
                body, ctype = fetch(url)
                return self.send_bytes(body, ctype, cache="public, max-age=60")
            except Exception as e:
                return self.send_json({"error": str(e)}, 502)

        if path == "/":
            self.path = "/index.html"
        return super().do_GET()

    def end_headers(self):
        # Keep dev iterations fresh.
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    print(f"UAE Live → http://localhost:{PORT}  (traffic layer: {'on' if TOMTOM_KEY else 'off'})")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
