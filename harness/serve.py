"""Serve the site from src/ and collect played games into games/<id>.json.

    python harness/serve.py [port] [host]    (default 8823 on 127.0.0.1, this computer only)
    python harness/serve.py 8824 0.0.0.0     also reachable from a phone on the same Wi-Fi or Tailscale

GET  api/ping   -> {"collectsGames": true}; the page only uploads when this answers.
POST api/games  -> one game record (JSON, upserted by its id).
games/ is git-ignored: it holds the owner's own play, not project data.
"""
import json
import re
import sys
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "src"
GAMES = ROOT / "games"
ID_RE = re.compile(r"^[0-9A-Za-z-]{1,60}$")
MAX_BYTES = 300_000
LOCK = threading.Lock()  # one writer at a time; the page saves after every move


class Handler(SimpleHTTPRequestHandler):
    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0].endswith("/api/ping"):
            return self._json(200, {"collectsGames": True})
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0].endswith("/api/bench"):
            return self._bench()
        if not self.path.split("?")[0].endswith("/api/games"):
            return self._json(404, {"error": "not found"})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BYTES:
            return self._json(413, {"error": "bad size"})
        try:
            rec = json.loads(self.rfile.read(n))
            gid = str(rec.get("id", ""))
            assert ID_RE.match(gid) and isinstance(rec.get("moves"), list)
        except Exception:
            return self._json(400, {"error": "bad record"})
        GAMES.mkdir(exist_ok=True)
        dest = GAMES / (gid + ".json")
        with LOCK:
            # Saves can arrive out of order: keep only the newest (highest seq) record.
            try:
                old_seq = json.loads(dest.read_text(encoding="utf-8")).get("seq", -1)
            except (OSError, ValueError):
                old_seq = -1
            if rec.get("seq", 0) >= old_seq:
                tmp = GAMES / (gid + ".tmp")
                tmp.write_text(json.dumps(rec), encoding="utf-8")
                tmp.replace(dest)
        return self._json(200, {"ok": True})

    def _bench(self):
        # Results from src/bench.html, one file per run in log/bench/.
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > 50_000:
            return self._json(413, {"error": "bad size"})
        try:
            rec = json.loads(self.rfile.read(n))
        except ValueError:
            return self._json(400, {"error": "bad json"})
        out = ROOT / "log" / "bench"
        out.mkdir(parents=True, exist_ok=True)
        stamp = re.sub(r"[^0-9A-Za-z-]", "-", str(rec.get("at", "")))[:30] or "run"
        (out / (stamp + ".json")).write_text(json.dumps(rec, indent=1), encoding="utf-8")
        return self._json(200, {"ok": True})


if __name__ == "__main__":
    if sys.stdout is None or sys.stderr is None:  # pythonw: no console, log to log/serve.log
        (ROOT / "log").mkdir(exist_ok=True)
        sys.stdout = sys.stderr = open(ROOT / "log" / "serve.log", "a", buffering=1, encoding="utf-8")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8823
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    srv = ThreadingHTTPServer((host, port), partial(Handler, directory=str(SITE)))
    print(f"serving {SITE} on {host}:{port}, games -> {GAMES}", flush=True)
    srv.serve_forever()
