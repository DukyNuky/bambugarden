# BambuGarden

Selbstgehostete Verwaltung für 3D-Druck-Dateien: STL- und 3MF-Bibliothek,
MakerWorld-Wunschliste für Mitbewohner und Freunde, Live-Status und
Druckstatistik für Bambu-Lab-Drucker.

Läuft als **ein Container** mit SQLite im Volume — gedacht für einen Portainer-Stack
im Heimnetz.

---

## Was es kann

**Bibliothek**
- STL, 3MF, G-Code und Bilder hochladen — beim Import umschaltbar:
  **Projekt** (alle Dateien in ein Model) oder **Einzeln** (jede Datei wird ein
  eigenes Model mit dem Dateinamen als Titel)
- Models taggen, durchsuchen, favorisieren
- Aus Bambu-3MFs werden automatisch Druckzeit, Filamentgewicht, Filamenttyp,
  Schichthöhe und das eingebettete Vorschaubild gelesen
- Aus STLs werden Dreieckszahl und Bauraum-Maße gelesen; das Vorschaubild rendert
  der Browser beim Upload
- Interaktive 3D-Vorschau für STL **und** 3MF; enthält ein Model mehrere davon,
  lässt sich zwischen ihnen umschalten
- Auf der Kachel erscheinen beim Überfahren Favorit, „In Bambu Studio öffnen“
  und Löschen

**Dateien zum Drucken holen**
- Erreichbar aus der Übersicht (Kachel), an jeder Datei in der Liste und über
  das Panel auf der Model-Seite — 3MF, G-Code und STL
- Standardmäßig wird die Datei heruntergeladen; ein Doppelklick öffnet sie über
  die Dateizuordnung in Bambu Studio
- Der `bambustudio://`-Aufruf lässt sich in den Einstellungen aktivieren,
  funktioniert bei selbstgehosteten Instanzen aber nicht — siehe *Bekannte Grenzen*
- Zum Teilen gibt es signierte Download-Links, die nach 2 Stunden ablaufen

**Wunschliste**
- Andere Nutzer legen MakerWorld-Links ab; Titel, Bild, Designer und Lizenz
  kommen automatisch über die offene MakerWorld-API
- Abstimmung per Daumen hoch, Status `offen / eingeplant / gedruckt / abgelehnt`
  (Status setzen dürfen nur Admins)

**Drucker**
- Anbindung wahlweise über **LAN-Modus** (MQTT direkt zum Drucker) oder
  **Bambu Cloud** — pro Drucker umschaltbar
- Live: Fortschritt, Schicht, Restzeit, Düsen-/Bett-/Kammertemperatur, Lüfter,
  AMS-Fächer mit Farbe und Füllstand
- Steuerung: Pause, Fortsetzen, Abbrechen, Kammerlicht
- Jeder Druckauftrag wird automatisch mitgeschrieben und — wenn der Dateiname
  passt — mit dem Model in der Bibliothek verknüpft

**Statistik**
- Druckzeit gesamt, Erfolgsquote, Filamentverbrauch, Drucke pro Monat,
  meistgedruckte Models, Auswertung pro Drucker

**Benutzer**
- Kein offener Zugang: Konten entstehen ausschließlich über Einladungscodes,
  die ein Admin erzeugt

---

## Installation in Portainer

### Stack aus dem Repository

1. Portainer → **Stacks** → **Add stack** → **Repository**
2. Repository-URL: `https://github.com/DukyNuky/bambugarden.git`, Compose-Pfad: `docker-compose.yml`
3. Unter **Environment variables** mindestens setzen:

   | Variable | Beispiel | Bedeutung |
   |---|---|---|
   | `EXTERNAL_PORT` | `8420` | Port auf dem Host |
   | `PUBLIC_URL` | `http://192.168.1.10:8420` | Adresse, unter der die Instanz erreichbar ist |
   | `ADMIN_PASSWORD` | `…` | Passwort des ersten Admins |
   | `SESSION_SECRET` | `openssl rand -hex 32` | konstant halten, sonst fliegen alle Logins raus |

4. **Deploy the stack**

Alle weiteren Variablen und ihre Vorgabewerte stehen in [`.env.example`](.env.example).

`PUBLIC_URL` ist wichtig: Bambu Studio läuft auf deinem Rechner und muss die
Datei selbst herunterladen können. Steht dort `localhost`, findet Bambu Studio
nichts.

### Ohne Portainer

```bash
git clone https://github.com/DukyNuky/bambugarden.git
cd bambugarden
cp .env.example .env      # anpassen
docker compose up -d --build
docker compose logs -f    # beim ersten Start steht hier ggf. das Admin-Passwort
```

Bleibt `ADMIN_PASSWORD` leer, erzeugt der Container beim allerersten Start ein
Zufallspasswort und schreibt es einmalig ins Log.

---

## Drucker einrichten

### LAN-Modus (empfohlen)

Am Drucker: **Einstellungen → Allgemein → LAN-Modus**. Dort stehen IP-Adresse,
Seriennummer und der achtstellige Access-Code. Diese drei Werte trägst du in
BambuGarden unter *Drucker → Drucker hinzufügen* ein.

Funktioniert ohne Bambu-Konto und ohne Internet. Der Container muss den Drucker
im Netzwerk erreichen können — bei der Standard-Bridge im Compose ist das der Fall,
solange der Docker-Host selbst den Drucker erreicht.

### Bambu Cloud

Anmeldung mit E-Mail und Passwort des Bambu-Kontos; bei aktivierter
Zwei-Faktor-Bestätigung fragt der Dialog anschließend nach dem Code aus der
E-Mail. Danach lässt sich der Drucker aus der Geräteliste auswählen.

Die Cloud-API ist von Bambu **nicht offiziell dokumentiert**. Sie funktioniert
auch von unterwegs, kann aber durch Updates auf Bambu-Seite brechen. Für den
Betrieb zuhause ist der LAN-Modus die stabilere Wahl.

Zugangstoken laufen ab. Meldet sich der Drucker mit einem Verbindungsfehler,
gibt es auf seiner Karte den Knopf **Cloud-Zugang erneuern** — Seriennummer,
Druckhistorie und Statistik bleiben dabei erhalten.

---

## Entwicklung

```bash
npm install
npm run dev        # API auf :8080, Vite mit Proxy auf :5173
```

Für den lokalen Start ohne Container:

```bash
DATA_DIR=./data ADMIN_PASSWORD=geheim123 npm run dev
```

```
server/src/
  routes/     API-Endpunkte (auth, admin, models, wishlist, printers, stats)
  printer/    MQTT-Anbindung: manager.ts (Zustand + Historie), cloud.ts (Login), types.ts
  lib/        Auth, Datei-Ablage, 3MF/STL-Parser, Mesh-Extraktion für die
              3D-Ansicht, signierte Links, Link-Metadaten
  db/         SQLite-Schema
web/src/
  pages/      Bibliothek, Model-Detail, Wunschliste, Drucker, Statistik, Verwaltung
  components/ Layout, Upload-Dialog, 3D-Viewer, Diagramm, Modal, Icons
  lib/        API-Client, Auth-Context, SSE-Live-Status, three.js-Szene
```

Build prüfen: `npm run build`

---

## Läuft der aktuelle Stand?

Version, Commit und Bauzeit stehen unten in der Seitenleiste, auf der
Anmeldeseite und ausführlich unter *Einstellungen → Version & Stand*.

Ohne Anmeldung abrufbar — praktisch direkt nach einem Redeploy:

```bash
curl -s http://192.168.1.10:8420/api/health
# {"ok":true,"version":"0.2.0","commit":"2344078a",
#  "buildTime":"2026-08-16T09:12:44.201Z","startedAt":"2026-08-16T09:13:02.870Z",
#  "uptimeSeconds":31}
```

- **buildTime** — wann das Image gebaut wurde
- **startedAt** — wann der Container zuletzt gestartet ist
- **commit** — der Stand, aus dem gebaut wurde; stimmt er nicht mit dem
  Repository überein, hat Portainer das Image nicht neu gebaut. In dem Fall im
  Stack **Re-pull image and redeploy** bzw. **Update the stack** mit gesetzter
  Option *Re-build image* verwenden.

Der Commit wird beim Bauen aus dem `.git`-Verzeichnis gelesen und landet in
`build-info.json` im Image; alternativ lässt er sich über den Build-Arg
`GIT_SHA` vorgeben.

## Bekannte Grenzen

- **Printables und Thingiverse** beantworten Abrufe vom Server aus mit `403`
  (Bot-Schutz). Für solche Links wird ein Titel aus der URL abgeleitet, den man
  im Dialog überschreiben kann. MakerWorld-Links werden vollständig aufgelöst.
- **`bambustudio://` funktioniert nicht mit selbstgehosteten Instanzen.** Bambu
  Studio lädt darüber nur von seinen eigenen Servern (MakerWorld) und bricht bei
  fremden Adressen mit „bitte laden Sie die Datei herunter und importieren Sie
  sie“ ab. Das ist eine Prüfung in Bambu Studio selbst und von einer Webseite
  aus nicht umgehbar. Deshalb ist der Download die Vorgabe. Das URL-Format
  bleibt über `BAMBU_STUDIO_URL_TEMPLATE` anpassbar, falls sich das ändert.
- Enthält eine 3MF keine Geometrie (reine G-Code-Exporte kommen vor), fällt die
  Ansicht auf das eingebettete Vorschaubild des Slicers zurück.
- Ein Druckauftrag wird der Bibliothek nur zugeordnet, wenn der Dateiname auf
  dem Drucker zum hochgeladenen Dateinamen passt.

## Sicherheit

Die App ist für den Betrieb im eigenen Netz gedacht. Wenn sie aus dem Internet
erreichbar sein soll: hinter einen Reverse Proxy mit HTTPS setzen und
`SECURE_COOKIE=true` sowie `PUBLIC_URL` auf die öffentliche Adresse setzen.

Passwörter liegen scrypt-gehasht in der Datenbank, Sessions sind HMAC-signierte
Cookies. Drucker-Zugangsdaten stehen im Klartext in der SQLite-Datei, weil sie
für die MQTT-Anmeldung im Original gebraucht werden — das Volume entsprechend
behandeln.
