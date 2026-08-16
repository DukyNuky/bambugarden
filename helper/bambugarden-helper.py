#!/usr/bin/env python3
"""
BambuGarden-Helfer — öffnet Druckfiles direkt in Bambu Studio.

Hintergrund: Bambu Studio nimmt über `bambustudio://` nur Adressen seiner
eigenen Server an und lehnt selbstgehostete Instanzen ab. Dieser Helfer läuft
deshalb auf dem Rechner, auf dem Bambu Studio installiert ist, und übernimmt
den Teil, den der Browser nicht darf: Datei holen und Bambu Studio starten.

Zwei Wege führen hier herein:

  1. HTTP auf 127.0.0.1 — die Weboberfläche fragt per `/ping`, ob der Helfer
     läuft, und schickt Öffnen-Wünsche an `/open`. Nur so kann die Oberfläche
     überhaupt wissen, ob der Helfer installiert ist.
  2. `bambugarden://open?url=…` — Rückfallebene über die Dateizuordnung des
     Desktops, falls der Dienst gerade nicht läuft.

Die Dateien landen unter ~/.cache/bambugarden/open und werden nach einem Tag
weggeräumt: Es soll sich ja gerade nichts lokal stapeln.

Nur Standardbibliothek, damit auf dem Desktop nichts nachinstalliert werden muss.
"""

from __future__ import annotations

import glob
import hmac
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = "1.0.0"

CONFIG_DIR = os.path.join(
    os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "bambugarden"
)
CONFIG_PATH = os.path.join(CONFIG_DIR, "helper.json")
CACHE_DIR = os.path.join(
    os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "bambugarden", "open"
)

DEFAULT_PORT = 8477
# Heruntergeladene Dateien werden nach dieser Zeit wieder entfernt.
CACHE_TTL_SECONDS = 24 * 3600
DOWNLOAD_TIMEOUT = 120
MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024


# ---------------------------------------------------------------- Konfiguration


def load_config() -> dict:
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as handle:
            config = json.load(handle)
    except (OSError, ValueError):
        config = {}

    config.setdefault("origins", [])
    config.setdefault("token", "")
    config.setdefault("port", DEFAULT_PORT)
    config.setdefault("command", "")
    return config


# ---------------------------------------------------------------- Bambu Studio


# Reihenfolge: erst das, was im PATH liegt, dann übliche AppImage-Ablagen,
# zuletzt Flatpak. Gefunden wird die erste Variante, die es wirklich gibt.
BINARY_NAMES = ("bambu-studio", "BambuStudio", "bambustudio", "bambu-studio.AppImage")
APPIMAGE_GLOBS = (
    "~/Applications/*ambu*tudio*.AppImage",
    "~/.local/bin/*ambu*tudio*.AppImage",
    "~/bin/*ambu*tudio*.AppImage",
    "~/Downloads/*ambu*tudio*.AppImage",
    "/opt/*ambu*tudio*/*.AppImage",
    "/opt/*ambu*tudio*",
)


def find_studio(config: dict) -> list[str] | None:
    """Startbefehl für Bambu Studio ermitteln, oder None wenn nichts passt."""
    override = (config.get("command") or os.environ.get("BAMBUGARDEN_STUDIO") or "").strip()
    if override:
        return shlex.split(override)

    for name in BINARY_NAMES:
        found = shutil.which(name)
        if found:
            return [found]

    for pattern in APPIMAGE_GLOBS:
        for path in sorted(glob.glob(os.path.expanduser(pattern))):
            if os.path.isfile(path) and os.access(path, os.X_OK):
                return [path]

    if shutil.which("flatpak"):
        try:
            listed = subprocess.run(
                ["flatpak", "info", "com.bambulab.BambuStudio"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=10,
            )
            if listed.returncode == 0:
                return ["flatpak", "run", "com.bambulab.BambuStudio"]
        except (OSError, subprocess.SubprocessError):
            pass

    return None


def launch(config: dict, path: str) -> str:
    """
    Datei öffnen. Ohne gefundenes Bambu Studio übernimmt xdg-open die
    Dateizuordnung — dann entscheidet der Desktop, was passiert.
    """
    command = find_studio(config)
    if command is None:
        opener = shutil.which("xdg-open")
        if not opener:
            raise RuntimeError(
                "Bambu Studio wurde nicht gefunden. Pfad in "
                f"{CONFIG_PATH} unter \"command\" eintragen."
            )
        command = [opener]

    subprocess.Popen(  # noqa: S603 — fester Befehl plus lokaler Dateipfad
        [*command, path],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
    )
    return " ".join(command)


# ---------------------------------------------------------------- Datei holen


UNSAFE_NAME = re.compile(r"[^A-Za-z0-9._ +()\-\[\]äöüÄÖÜß]")


def safe_name(name: str) -> str:
    name = os.path.basename(name or "").strip()
    name = UNSAFE_NAME.sub("_", name).lstrip(".")
    return name[:180] or "bambugarden.3mf"


def prune_cache() -> None:
    """Alte Downloads wegräumen — der Sinn der Übung ist ja, nichts zu sammeln."""
    cutoff = time.time() - CACHE_TTL_SECONDS
    try:
        entries = os.listdir(CACHE_DIR)
    except OSError:
        return

    for entry in entries:
        path = os.path.join(CACHE_DIR, entry)
        try:
            if os.path.getmtime(path) < cutoff:
                shutil.rmtree(path, ignore_errors=True)
        except OSError:
            pass


def name_from_headers(response, fallback: str) -> str:
    """
    Dateiname aus Content-Disposition. Wichtig, weil Bambu Studio nach der
    Endung entscheidet, ob es die Datei überhaupt anfasst — ohne .3mf oder
    .stl passiert nichts.

    Bevorzugt wird `filename*` nach RFC 5987: HTTP-Header kommen als latin-1
    herein, ein direkt hineingeschriebener Umlaut wäre also schon kaputt.
    """
    disposition = response.headers.get("Content-Disposition") or ""

    extended = re.search(r"filename\*=\s*UTF-8''([^;]+)", disposition, re.IGNORECASE)
    if extended:
        return urllib.parse.unquote(extended.group(1).strip(), encoding="utf-8", errors="replace")

    plain = re.search(r'filename=\s*"?([^";]+)"?', disposition, re.IGNORECASE)
    if plain:
        name = plain.group(1).strip()
        try:
            return name.encode("latin-1").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            return name

    return fallback


def download(url: str, name: str) -> str:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Nur http- und https-Adressen werden geöffnet")

    prune_cache()
    folder = os.path.join(CACHE_DIR, f"{int(time.time())}-{os.urandom(4).hex()}")
    os.makedirs(folder, exist_ok=True)

    request = urllib.request.Request(url, headers={"User-Agent": f"BambuGarden-Helfer/{VERSION}"})
    with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT) as response:  # noqa: S310
        target = os.path.join(folder, safe_name(name or name_from_headers(response, "")))
        written = 0
        with open(target, "wb") as handle:
            while True:
                chunk = response.read(256 * 1024)
                if not chunk:
                    break
                written += len(chunk)
                if written > MAX_DOWNLOAD_BYTES:
                    raise ValueError("Datei ist zu groß")
                handle.write(chunk)

    return target


def open_from_bambugarden(config: dict, url: str, name: str) -> dict:
    path = download(url, name)
    command = launch(config, path)
    log(f"geöffnet: {os.path.basename(path)} über {command}")
    return {"ok": True, "file": path, "command": command}


# ---------------------------------------------------------------- HTTP


def log(message: str) -> None:
    print(f"[bambugarden-helfer] {message}", file=sys.stderr, flush=True)


class Handler(BaseHTTPRequestHandler):
    server_version = f"BambuGardenHelper/{VERSION}"
    protocol_version = "HTTP/1.1"

    config: dict = {}

    # ---- Hilfen

    def cors(self) -> None:
        """
        Absichtlich für jede Herkunft offen: Die Instanz ist mal über IP, mal
        über einen Hostnamen erreichbar, und `/ping` muss in allen Fällen
        antworten, sonst wirkt der Helfer nicht installiert. Geschützt wird
        stattdessen `/open` über das Token aus der Installation — ohne das
        kann keine fremde Seite hier etwas auslösen.
        """
        origin = self.headers.get("Origin")
        self.send_header("Access-Control-Allow-Origin", origin or "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Vary", "Origin")
        # Chrome verlangt das für Anfragen aus dem Netz an 127.0.0.1.
        if self.headers.get("Access-Control-Request-Private-Network"):
            self.send_header("Access-Control-Allow-Private-Network", "true")

    def reply(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.cors()
        self.end_headers()
        self.wfile.write(body)

    def authorized(self, token: str) -> bool:
        expected = self.config.get("token") or ""
        if not expected:
            return True  # ohne hinterlegtes Token nicht abgesichert (Handbetrieb)
        return hmac.compare_digest(str(token or ""), str(expected))

    # ---- Methoden

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.cors()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        path = urllib.parse.urlparse(self.path).path
        if path not in ("/ping", "/"):
            self.reply(404, {"error": "Unbekannter Endpunkt"})
            return

        studio = find_studio(self.config)
        self.reply(
            200,
            {
                "ok": True,
                "app": "bambugarden-helper",
                "version": VERSION,
                "studio": " ".join(studio) if studio else None,
                "studioFound": studio is not None,
                "origins": self.config.get("origins", []),
            },
        )

    def do_POST(self) -> None:  # noqa: N802
        path = urllib.parse.urlparse(self.path).path
        if path != "/open":
            self.reply(404, {"error": "Unbekannter Endpunkt"})
            return

        try:
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, OSError):
            self.reply(400, {"error": "Ungültige Anfrage"})
            return

        if not self.authorized(payload.get("token", "")):
            self.reply(403, {"error": "Token passt nicht — Helfer neu installieren"})
            return

        url = str(payload.get("url") or "")
        if not url:
            self.reply(400, {"error": "Keine Adresse angegeben"})
            return

        try:
            result = open_from_bambugarden(self.config, url, str(payload.get("name") or ""))
        except Exception as error:  # noqa: BLE001 — Meldung soll in der Oberfläche landen
            log(f"Fehler: {error}")
            self.reply(500, {"error": str(error)})
            return

        self.reply(200, result)

    def log_message(self, *_args) -> None:
        """Zugriffe nicht mitschreiben — relevante Meldungen laufen über log()."""


# ---------------------------------------------------------------- Einstiege


def handle_uri(config: dict, uri: str) -> int:
    """`bambugarden://open?url=…&name=…` — Rückfallebene ohne laufenden Dienst."""
    parsed = urllib.parse.urlparse(uri)
    query = urllib.parse.parse_qs(parsed.query)
    url = (query.get("url") or query.get("file") or [""])[0]
    name = (query.get("name") or [""])[0]

    if not url:
        log("Aufruf ohne url-Parameter")
        return 2

    try:
        open_from_bambugarden(config, url, name)
    except Exception as error:  # noqa: BLE001
        log(f"Fehler: {error}")
        return 1
    return 0


def serve(config: dict) -> int:
    port = int(config.get("port") or DEFAULT_PORT)
    Handler.config = config

    # Nur auf dem Loopback lauschen — der Helfer soll aus dem Netz unsichtbar sein.
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    studio = find_studio(config)
    log(f"Version {VERSION} lauscht auf 127.0.0.1:{port}")
    log(f"Bambu Studio: {' '.join(studio) if studio else 'nicht gefunden (xdg-open wird benutzt)'}")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


def main(argv: list[str]) -> int:
    os.makedirs(CACHE_DIR, exist_ok=True)
    config = load_config()

    argument = argv[1] if len(argv) > 1 else ""

    if argument in ("--version", "-V"):
        print(VERSION)
        return 0
    if argument in ("--help", "-h"):
        print(__doc__.strip())
        return 0
    if argument.startswith("bambugarden://"):
        return handle_uri(config, argument)
    if argument and argument != "--serve":
        log(f"Unbekanntes Argument: {argument}")
        return 2

    return serve(config)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
