# BambuGarden

Selbstgehostete Verwaltung für 3D-Druck-Dateien: STL- und 3MF-Bibliothek,
MakerWorld-Wunschliste für Mitbewohner und Freunde, Live-Status und
Druckstatistik für Bambu-Lab-Drucker.

Läuft als **ein Container** mit SQLite im Volume — gedacht für einen Portainer-Stack
im Heimnetz.

---

## Was es kann

**Startseite**
- Einwurfbox für Wünsche: MakerWorld-Link einfügen, Vorschau prüfen, fertig —
  mehrere Links auf einmal werden erkannt und gemeinsam eingetragen
- Live-Kachel je Drucker mit Fortschritt, Restzeit, voraussichtlicher Endzeit
  und den Farben, die gerade im AMS stecken
- „Der Drucker in Zahlen“: Druckzeit, verdrucktes Filament samt Länge,
  gestapelte Schichten, Erfolgsquote, Bibliotheks- und Wunschstand
- Die anstehenden Wünsche nach Stimmen sortiert, direkt von hier abstimmbar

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
- Mit dem **BambuGarden-Helfer** öffnet ein Klick die Datei direkt in Bambu
  Studio, ohne dass etwas im Download-Ordner landet — siehe *Helfer einrichten*
- Ohne Helfer wird heruntergeladen; ein Doppelklick öffnet die Datei über die
  Dateizuordnung in Bambu Studio
- Der `bambustudio://`-Aufruf lässt sich in den Einstellungen aktivieren,
  funktioniert bei selbstgehosteten Instanzen aber nicht — siehe *Bekannte Grenzen*
- Zum Teilen gibt es signierte Download-Links, die nach 2 Stunden ablaufen
- Die Oberfläche ist auf Telefonen bedienbar: die Navigation wird zur
  Schublade, Dialoge fahren von unten auf

**Wunschliste**
- Andere Nutzer legen MakerWorld-Links ab; Titel, Bild, Designer und Lizenz
  kommen automatisch über die offene MakerWorld-API
- Abstimmung per Daumen hoch, Status `offen / eingeplant / gedruckt / abgelehnt`
  (Status setzen dürfen nur Admins)
- **„In die Bibliothek“** holt den Wunsch als Model herüber: Titel, Beschreibung,
  Designer, Lizenz, Tags und Titelbild werden übernommen, der Wunsch bleibt mit
  dem Model verknüpft. Liegt für einen Drucker eine Bambu-Cloud-Anmeldung vor,
  kommt bei MakerWorld auch die druckfertige 3MF mit — siehe *Bekannte Grenzen*

**Modelle finden**
- In der Kopfleiste liegt eine Sammlung der gängigen Quellen: MakerWorld,
  Printables, Thingiverse, Cults3D, MyMiniFactory, Fab365 sowie die Suchdienste
  Yeggi, STLFinder und Thangs. Alles öffnet in einem neuen Tab
- Auf schmalen Bildschirmen bleibt davon der Knopf mit dem Kompass, der die
  ganze Liste als Blatt aufklappt

**Drucker**
- Anbindung wahlweise über **LAN-Modus** (MQTT direkt zum Drucker) oder
  **Bambu Cloud** — pro Drucker umschaltbar
- Live: Fortschritt als Ring, Schicht, Restzeit und voraussichtliche Endzeit,
  Düsen-/Bett-/Kammertemperatur mit Aufheiz-Anzeige, Lüfter
- AMS-Fächer als Spulen: Farbe, Farbname, Materialtyp, Restbestand und das
  gerade aktive Fach; offline bleiben die letzten Werte gedimmt stehen
- Steuerung: Pause, Fortsetzen, Abbrechen, Kammerlicht
- Jeder Druckauftrag wird automatisch mitgeschrieben und — wenn der Dateiname
  passt — mit dem Model in der Bibliothek verknüpft
- **Cloud-Modus:** der Filamentverbrauch wird aus den Auftragsdaten der
  Bambu-Cloud nachgetragen. Damit zählen auch Drucke mit, die direkt aus Bambu
  Studio kamen und nicht in der Bibliothek liegen — über MQTT meldet der
  Drucker kein Gewicht. Das läuft nach jedem Druck und zusätzlich halbstündlich;
  der Knopf mit der Filamentrolle in der Druckerkachel stößt es von Hand an

**Statistik**
- Druckzeit gesamt, Erfolgsquote, Filamentverbrauch, Drucke pro Monat,
  meistgedruckte Models, Auswertung pro Drucker
- Das Filamentgewicht kommt aus der Bambu-Cloud, sonst aus den Slicer-Daten der
  verknüpften Bibliotheksdatei; gezählt werden nur abgeschlossene Drucke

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

## Helfer einrichten

Bambu Studio nimmt über `bambustudio://` nur Adressen seiner eigenen Server an.
Damit ein Klick in BambuGarden trotzdem direkt in Bambu Studio landet, gibt es
einen kleinen Helfer für den Rechner, auf dem Bambu Studio installiert ist. Er
holt die Datei selbst und startet Bambu Studio damit — im Download-Ordner
bleibt nichts liegen.

Ab Helfer 1.1 öffnet „In Bambu Studio öffnen“ auf MakerWorld das gewählte
Druckprofil wie gewohnt. Der Helfer übernimmt die fertige 3MF aus dem in Bambu
Studio eingestellten Download-Ordner in die Bibliothek. Fehlt die Studio-Konfiguration, verwendet
der Helfer den Download-Ordner des Desktops. In der Bibliothek ist die Datei mit
„MakerWorld“ markiert und lässt sich später erneut öffnen. Er erkennt die
Herkunft an der Modell- oder Profilkennung in der 3MF. Bytegleiche Dateien
werden einmal gespeichert, verschiedene Druckprofile bleiben separat erhalten.

Der Import beginnt bei der ersten Aktivierung mit neuen Dateien. Ist der Server
kurzzeitig offline, versucht der Helfer es erneut, solange die 3MF im
Download-Ordner liegt. Für ein Update eines älteren Helfers denselben
Installationsbefehl erneut ausführen.

Den Installationsbefehl zeigt *Einstellungen → Bambu-Studio-Helfer*; er sieht so
aus und enthält das Token dieser Instanz:

```bash
curl -fsSL 'http://192.168.1.10:8420/api/helper/install.sh?t=…' | sh
```

Was dabei passiert:

- `~/.local/share/bambugarden/bambugarden-helper.py` — der Helfer, ein einzelnes
  Python-Skript ohne Fremdbibliotheken
- ein Benutzerdienst über systemd (ohne systemd: Autostart-Eintrag), der auf
  `127.0.0.1:8477` lauscht — von außen ist da nichts erreichbar
- die Dateizuordnung für `bambugarden://` als Rückfallebene, falls der Dienst
  einmal nicht läuft

Danach zeigt die Einstellungsseite den Helfer als laufend an, und der
Installationsknopf verschwindet. Beim Klick auf ein Druckfile sieht BambuGarden
jedes Mal nach, ob der Helfer da ist; fehlt er — etwa auf dem Handy —, wird der
Download angeboten.

Heruntergeladene Dateien liegen unter `~/.cache/bambugarden` und werden nach
einem Tag weggeräumt. Findet der Helfer Bambu Studio nicht selbst, lässt sich
der Pfad in `~/.config/bambugarden/helper.json` bei `command` eintragen.

Wieder entfernen:

```bash
curl -fsSL 'http://192.168.1.10:8420/api/helper/install.sh?t=…' | sh -s -- --uninstall
```

Wichtig ist auch hier `PUBLIC_URL`: der Helfer bekommt diese Adresse eingetragen
und lädt die Dateien von dort. Steht dort `localhost`, kommt er nicht heran.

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
helper/       Bambu-Studio-Helfer für den Desktop: Python-Skript und
              Installationsskript, werden nur ausgeliefert, nicht gebaut
server/src/
  routes/     API-Endpunkte (auth, admin, models, wishlist, printers, stats,
              helper)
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

### Version anheben

```bash
npm run set-version 0.6.0
```

Setzt die Nummer in den drei `package.json`, im Image-Tag der
`docker-compose.yml` und in deren Labels. Der Tag trägt die Version bewusst
statt `latest`: so sieht Portainer nach einem Update ein anderes Image und legt
den Container neu an. Von Hand editieren lohnt nicht — läuft die Nummer
auseinander, zeigt Portainer eine andere Version an als die Anwendung selbst.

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
- **Dateien lassen sich nur bei MakerWorld holen.** Der Import eines Wunsches
  legt für jede Quelle einen Steckbrief mit Quell-Link an, aber die Dateien gibt
  nur MakerWorld heraus — und auch das nur an ein angemeldetes Bambu-Konto.
  Genommen wird das Token, das für einen Drucker im Cloud-Modus hinterlegt ist;
  ohne Cloud-Anmeldung bleibt es beim Steckbrief zum Selbst-Hochladen. Läuft das
  Token ab, meldet der Import das und die Anmeldung will erneuert werden. Modelle,
  die auf MakerWorld erst mit Punkten freigeschaltet werden, kommen ohne Dateien.
  Bevorzugt wird die druckfertige 3MF des Standard-Profils; gibt es die nicht,
  werden die rohen Modelldateien geholt.
- **`bambustudio://` funktioniert nicht mit selbstgehosteten Instanzen.** Bambu
  Studio lädt darüber nur von seinen eigenen Servern (MakerWorld) und bricht bei
  fremden Adressen mit „bitte laden Sie die Datei herunter und importieren Sie
  sie“ ab. Das ist eine Prüfung in Bambu Studio selbst und von einer Webseite
  aus nicht umgehbar. Deshalb der Helfer, der genau diese Lücke schließt. Das
  URL-Format bleibt über `BAMBU_STUDIO_URL_TEMPLATE` anpassbar, falls sich das
  ändert.
- **Der Helfer läuft nur unter Linux.** Er setzt Python 3, XDG-Verzeichnisse und
  systemd oder einen Autostart-Ordner voraus. Für Windows und macOS gibt es
  bisher nichts — dort bleibt es beim Download.
- Ist die Oberfläche über HTTPS erreichbar, blockieren manche Browser die
  Anfrage an `http://127.0.0.1:8477`. Der Helfer wirkt dann nicht installiert;
  der angebotene Download führt zum selben Ziel.
- Enthält eine 3MF keine Geometrie (reine G-Code-Exporte kommen vor), fällt die
  Ansicht auf das eingebettete Vorschaubild des Slicers zurück.
- Ein Druckauftrag wird der Bibliothek nur zugeordnet, wenn der Dateiname auf
  dem Drucker zum hochgeladenen Dateinamen passt.

## Sicherheit

Die App ist für den Betrieb im eigenen Netz gedacht. Wenn sie aus dem Internet
erreichbar sein soll: hinter einen Reverse Proxy mit HTTPS setzen und
`SECURE_COOKIE=true` sowie `PUBLIC_URL` auf die öffentliche Adresse setzen.

Der Helfer nimmt nur Anfragen mit dem Token dieser Instanz an. Das Token liegt
im Volume unter `.helper-token` und bleibt über Neustarts gleich — sonst müsste
der Helfer nach jedem Redeploy neu installiert werden. Wer es in die Hände
bekommt, kann auf einem Rechner mit laufendem Helfer Dateien in Bambu Studio
öffnen lassen; abgerufen wird es nur von angemeldeten Benutzern.

Passwörter liegen scrypt-gehasht in der Datenbank, Sessions sind HMAC-signierte
Cookies. Drucker-Zugangsdaten stehen im Klartext in der SQLite-Datei, weil sie
für die MQTT-Anmeldung im Original gebraucht werden — das Volume entsprechend
behandeln.
