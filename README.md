# BambuGarden

<p align="center">
  <img src="firefox/icon-128.png" alt="BambuGarden Logo" width="84" />
</p>

**BambuGarden** ist eine selbstgehostete Web-App für deine 3D-Druck-Werkstatt: eine zentrale Bibliothek für **STL-, 3MF-, ZIP- und G-Code-Dateien**, eine **MakerWorld-Wunschliste** für Freunde & Familie, eine **Firefox-Erweiterung** für automatische Imports und **Live-Monitoring für Bambu-Lab-Drucker** – alles in **einem einzigen Docker-Container** mit SQLite.

---

## Wofür ist BambuGarden gedacht?

- **Nie wieder verlorene Druckdateien:** Alles, was du auf MakerWorld, Printables, Thingiverse, Cults3D & Co. herunterlädst oder in Bambu Studio öffnest, landet automatisch sortiert in deiner eigenen Bibliothek.
- **Mit einem Klick in Bambu Studio öffnen:** Druckfertige `.3mf`-Platten und `.gcode`-Dateien direkt über `bambustudio://` starten – unter Linux und Windows, ohne lokalen Helfer.
- **Eigene Sammlungen per Drag & Drop:** Modelle in der Bibliothek taggen, favorisieren, in eigene Sammlungen ziehen und sofort sehen, was bereits gedruckt wurde.
- **Bambu-Lab-Drucker im Blick:** Live-Status (LAN & Bambu Cloud) für A1 mini, A1, P1P, P1S, P2S, P3C, X1C, X1E, H2S, H2D und H3C inkl. AMS-Spulen, Geschwindigkeitssteuerung, Druckhistorie und SD-Karten-Import per FTPS (`.gcode` automatisch gzip-komprimiert).

---

## Screenshots

### Bibliothek, Sammlungen & „Schon gedruckt“
![BambuGarden Bibliothek](docs/screenshots/library.png)

### Bambu-Lab-Drucker Live-Ansicht, AMS & Steuerung
![BambuGarden Drucker-Ansicht](docs/screenshots/printers.png)

### Interaktive 3D-Vorschau & 1-Klick-Start in Bambu Studio
![BambuGarden 3D-Vorschau](docs/screenshots/model.png)

---

## Installation

### 1. Mit Docker Compose (empfohlen)

```bash
git clone https://github.com/DukyNuky/bambugarden.git
cd bambugarden
cp .env.example .env
```

In der `.env` mindestens diese Werte anpassen:

| Variable | Beispiel | Beschreibung |
|---|---|---|
| `EXTERNAL_PORT` | `8420` | Port auf dem Host |
| `PUBLIC_URL` | `https://bambugarden.example.com` | Öffentliche bzw. LAN-Adresse der Instanz |
| `ADMIN_PASSWORD` | `sicheres-passwort` | Passwort für das erste `admin`-Konto |
| `SESSION_SECRET` | `openssl rand -hex 32` | Fester Schlüssel für Login-Sessions |

Container starten:

```bash
docker compose up -d --build
```

Danach ist BambuGarden unter `http://<host>:8420` erreichbar. Weitere Nutzer legst du als Admin über Einladungslinks unter **Benutzer** an.

### 2. In Portainer / Dockhand

1. Neuen Stack aus Git-Repository anlegen: `https://github.com/DukyNuky/bambugarden.git`
2. Compose-Pfad: `docker-compose.yml`
3. Die vier Umgebungsvariablen aus der Tabelle oben setzen und **Deploy** klicken.

### 3. Firefox-Erweiterung einrichten (optional)

1. In BambuGarden unter **Einstellungen → Firefox-Erweiterung** auf **„In Firefox installieren“** klicken (signiertes `.xpi`, funktioniert unter Linux & Windows).
2. Auf **„Verbindungscode erzeugen“** klicken (jeder Nutzer nutzt seinen eigenen Code).
3. Den Code im BambuGarden-Icon in der Firefox-Leiste einfügen und die gewünschten automatischen Importe (MakerWorld-Profile sowie STL-, 3MF- und ZIP-Downloads) aktivieren.
