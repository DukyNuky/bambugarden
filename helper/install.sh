#!/bin/sh
#
# Installiert den BambuGarden-Helfer auf diesem Rechner.
#
# Die drei Platzhalter unten füllt der Server beim Ausliefern mit den Werten
# der eigenen Instanz — das Skript ist damit auf genau diese Installation
# zugeschnitten und braucht keine Rückfragen.
#
#   Installieren:    curl -fsSL <instanz>/api/helper/install.sh?t=… | sh
#   Entfernen:       curl -fsSL <instanz>/api/helper/install.sh?t=… | sh -s -- --uninstall
#
set -eu

ORIGIN='__ORIGIN__'
TOKEN='__TOKEN__'
VERSION='__VERSION__'

DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/bambugarden"
CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/bambugarden"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
SYSTEMD_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"

HELPER="$DATA_DIR/bambugarden-helper.py"
UNIT="$SYSTEMD_DIR/bambugarden-helper.service"
DESKTOP="$DESKTOP_DIR/bambugarden-helper.desktop"
AUTOSTART="$AUTOSTART_DIR/bambugarden-helper.desktop"

say() { printf '%s\n' "$*"; }
fail() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

has_systemd() {
  command -v systemctl >/dev/null 2>&1 && [ -d "/run/user/$(id -u)" ]
}

# ---------------------------------------------------------------- Entfernen

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "-u" ]; then
  if has_systemd; then
    systemctl --user disable --now bambugarden-helper.service >/dev/null 2>&1 || true
  fi
  # Bewusst der volle Pfad samt --serve: ein offener Editor mit derselben
  # Datei im Titel soll hier nicht mit abgeräumt werden.
  pkill -f "^[^ ]*python[0-9.]* $HELPER --serve$" >/dev/null 2>&1 || true
  pkill -f "^$HELPER --serve$" >/dev/null 2>&1 || true

  rm -f "$UNIT" "$DESKTOP" "$AUTOSTART" "$HELPER" "$CONFIG_DIR/helper.json" "$CONFIG_DIR/archive.sqlite"
  rmdir "$DATA_DIR" "$CONFIG_DIR" >/dev/null 2>&1 || true
  rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/bambugarden"

  if has_systemd; then systemctl --user daemon-reload >/dev/null 2>&1 || true; fi
  command -v update-desktop-database >/dev/null 2>&1 &&
    update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true

  say "BambuGarden-Helfer entfernt."
  exit 0
fi

# ---------------------------------------------------------------- Prüfen

command -v python3 >/dev/null 2>&1 ||
  fail "python3 wird gebraucht, ist aber nicht installiert."

if command -v curl >/dev/null 2>&1; then
  fetch() { curl -fsSL "$1" -o "$2"; }
elif command -v wget >/dev/null 2>&1; then
  fetch() { wget -qO "$2" "$1"; }
else
  fail "Weder curl noch wget gefunden."
fi

say "BambuGarden-Helfer $VERSION"
say "Instanz: $ORIGIN"
say ""

# ---------------------------------------------------------------- Ablegen

mkdir -p "$DATA_DIR" "$CONFIG_DIR" "$DESKTOP_DIR"

# Steht die Instanz hinter HTTPS, PUBLIC_URL aber noch auf http://, wäre hier
# Schluss. Da der Unterschied nur am Schema hängt, wird die andere Variante
# einmal mitprobiert — und dann auch die ist, die in der Konfiguration landet.
case "$ORIGIN" in
  http://*) ALT="https://${ORIGIN#http://}" ;;
  *) ALT="" ;;
esac

say "· Helfer wird geladen …"
if fetch "$ORIGIN/api/helper/helper.py" "$HELPER.neu" 2>/dev/null; then
  :
elif [ -n "$ALT" ] && fetch "$ALT/api/helper/helper.py" "$HELPER.neu" 2>/dev/null; then
  say "  $ORIGIN antwortet nicht, $ALT schon — der Helfer merkt sich $ALT."
  say "  Dauerhaft gehört PUBLIC_URL der Instanz auf diese Adresse gesetzt,"
  say "  sonst zeigen auch die Download-Links ins Leere."
  ORIGIN="$ALT"
else
  fail "Helfer konnte nicht von $ORIGIN geladen werden${ALT:+ (auch nicht von $ALT)}.
Der Helfer lädt die Dateien später von genau dieser Adresse — sie kommt aus
PUBLIC_URL der Instanz. Stimmt die Adresse dort?"
fi
mv "$HELPER.neu" "$HELPER"
chmod +x "$HELPER"

# Das Token verbindet Helfer und Instanz: ohne passendes Token nimmt der Helfer
# keine Öffnen-Wünsche an, egal von welcher Seite sie kommen.
umask 077
cat > "$CONFIG_DIR/helper.json" <<CONFIG
{
  "version": "$VERSION",
  "origins": ["$ORIGIN"],
  "token": "$TOKEN",
  "port": 8477,
  "command": ""
}
CONFIG
umask 022

# ---------------------------------------------------------------- Dateizuordnung

cat > "$DESKTOP" <<DESKTOP_FILE
[Desktop Entry]
Type=Application
Name=BambuGarden-Helfer
Comment=Öffnet Druckfiles aus BambuGarden in Bambu Studio
Exec=$HELPER %u
Terminal=false
NoDisplay=true
MimeType=x-scheme-handler/bambugarden;
DESKTOP_FILE

command -v update-desktop-database >/dev/null 2>&1 &&
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
command -v xdg-mime >/dev/null 2>&1 &&
  xdg-mime default bambugarden-helper.desktop x-scheme-handler/bambugarden >/dev/null 2>&1 || true

# ---------------------------------------------------------------- Dienst

if has_systemd; then
  mkdir -p "$SYSTEMD_DIR"
  cat > "$UNIT" <<UNIT_FILE
[Unit]
Description=BambuGarden-Helfer
Documentation=$ORIGIN

[Service]
Type=simple
ExecStart=$HELPER --serve
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
UNIT_FILE

  systemctl --user daemon-reload
  systemctl --user enable bambugarden-helper.service
  systemctl --user restart bambugarden-helper.service
  say "· Dienst über systemd eingerichtet und gestartet."
  START_HINT="systemctl --user restart bambugarden-helper.service"
else
  # Ohne systemd: beim Anmelden starten und jetzt einmal von Hand.
  mkdir -p "$AUTOSTART_DIR"
  cat > "$AUTOSTART" <<AUTOSTART_FILE
[Desktop Entry]
Type=Application
Name=BambuGarden-Helfer
Exec=$HELPER --serve
Terminal=false
X-GNOME-Autostart-enabled=true
AUTOSTART_FILE

  pkill -f "^[^ ]*python[0-9.]* $HELPER --serve$" >/dev/null 2>&1 || true
  pkill -f "^$HELPER --serve$" >/dev/null 2>&1 || true
  nohup "$HELPER" --serve >/dev/null 2>&1 &
  say "· Autostart eingerichtet und gestartet (kein systemd gefunden)."
  START_HINT="$HELPER --serve"
fi

# ---------------------------------------------------------------- Nachsehen

sleep 1
if command -v curl >/dev/null 2>&1 &&
   curl -fsS --max-time 3 http://127.0.0.1:8477/ping >/dev/null 2>&1; then
  say "· Helfer antwortet."
else
  say "· Helfer antwortet noch nicht — bei Problemen: $START_HINT"
fi

say ""
say "Fertig. In BambuGarden öffnet der Knopf „In Bambu Studio öffnen“ die Datei"
say "ab jetzt direkt — heruntergeladen wird sie in ~/.cache/bambugarden und dort"
say "nach einem Tag wieder weggeräumt."
say ""
say "Bambu Studio nicht gefunden? Pfad in $CONFIG_DIR/helper.json bei \"command\" eintragen."
