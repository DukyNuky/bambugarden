# Neuigkeiten in BambuGarden

Nach einem Update zeigt BambuGarden beim ersten Aufruf, was sich geändert hat. Alle Versionen stehen jederzeit unter „Neuigkeiten“ neben der Versionsanzeige.

## 0.14.1 · 04.12.2026 · STL in Bambu Studio öffnen

### 🛠 Behoben

#### STL-Dateien öffnen sich in Bambu Studio
Über bambustudio:// nimmt Bambu Studio nur 3MF an und meldete bei STL-Dateien „unbekanntes Format“. Diese Dateien werden jetzt bei der Übergabe als 3MF verpackt, die Geometrie bleibt unverändert.

## 0.14.0 · 01.12.2026 · Jede Platte nur einmal

### 🆕 Neu

#### Neu geslicte Platten werden erkannt
Wird eine unveränderte Platte neu geslict und wieder gedruckt, kommt der Druck zur vorhandenen Datei statt in ein weiteres Model. Es zählen die Objekte auf der Platte und ihre Größe, nicht Einstellungen, Filament oder Lage.

### ⚙️ Geändert

#### „Bibliothek aufräumen“ findet auch gleiche Platten
Das Aufräumen in der Verwaltung führt auch Models mit derselben Platte zusammen und behält jede Platte nur einmal. Es bleibt die Datei, die am häufigsten gedruckt wurde.

## 0.13.0 · 01.12.2026 · Filter und Neuigkeiten

### 🆕 Neu

#### Filter für Sammlung, Druckstand und Herkunft
„Alle Modelle“ zeigt auf Wunsch nur Modelle ohne Sammlung, nur noch nie gedruckte oder nur Modelle von MakerWorld bzw. eigene Dateien. Jeder Eintrag im Menü nennt vorab, wie viele Modelle übrig bleiben.

#### Sammlung auf jeder Kachel
Ein kleines Abzeichen oben links auf dem Vorschaubild zeigt, in welcher Sammlung ein Model liegt. Ein Klick darauf öffnet die Sammlung.

#### Sortierung „Am häufigsten gedruckt“
Die Bibliothek lässt sich nach der Zahl der erfolgreichen Drucke ordnen.

#### Neuigkeiten nach jedem Update
Nach einem Update erscheint beim ersten Aufruf diese Übersicht. Der Knopf „Neuigkeiten“ neben der Versionsanzeige öffnet sie jederzeit wieder.

### ⚙️ Geändert

#### Filter bleiben beim Zurückblättern erhalten
Gewählte Filter, Tag und Sortierung stehen in der Adresszeile. Sie bleiben beim Zurückblättern erhalten und lassen sich als Lesezeichen speichern.

#### Lesbare Titel für archivierte Drucke
Modelle aus dem Druck-Archiv heißen nicht mehr „Würfel + Würfel + Würfel“ oder „Deckel.stl + Unterteil“, Dateiendungen und doppelte Teile fallen weg. Bereits archivierte Modelle werden angepasst, von Hand geänderte Titel bleiben.

## 0.12.1 · 01.12.2026 · SD-Karte zuverlässig lesen

### ⚙️ Geändert

#### Während eines Drucks bleibt die SD-Karte unberührt
Automatisches Sichern und Nachholen warten, bis der Drucker fertig ist, damit der laufende Druck nicht gestört wird.

### 🛠 Behoben

#### SD-Karte öffnete sich mit einem „JSON.parse“-Fehler
Bei vielen Dateien auf der Karte brach das Laden der Liste ab. Die Liste wird jetzt im Hintergrund gelesen und erscheint nach etwa einer halben Minute.

#### Sichern großer Dateien von der SD-Karte brach ab
Große Druckdateien werden jetzt vollständig übertragen. Sichern und Nachholen laufen weiter, auch wenn das Fenster geschlossen wird.

## 0.12.0 · 30.11.2026 · Druck-Archiv und Varianten

### 🆕 Neu

#### Jede gedruckte Platte landet automatisch in der Bibliothek
Nach jedem Druck holt BambuGarden die Datei von der SD-Karte und verknüpft sie mit dem Druck. Dafür braucht der Drucker IP-Adresse und Zugangscode.

#### Ältere Drucke nachholen
Im Fenster „SD-Karte“ lassen sich frühere Drucke, deren Datei noch auf der Karte liegt, nachträglich in die Bibliothek übernehmen.

#### Bibliothek aufräumen
In der Verwaltung führt „Bibliothek aufräumen“ Varianten desselben MakerWorld-Designs zusammen, entfernt doppelte Dateien und übernimmt Titel aus der 3MF. Vorher wird automatisch eine Sicherung angelegt.

### ⚙️ Geändert

#### Varianten eines Designs landen beim selben Model
Weitere Druckprofile desselben MakerWorld-Designs kommen zum vorhandenen Model statt in ein neues. Titel, Designer und Lizenz stammen aus der Datei.

#### Druckprofil auf der Model-Seite
Bei Dateien von MakerWorld steht der Name des Druckprofils bei den Dateiangaben.

## 0.11.2 · 30.11.2026 · Stabilere Druckhistorie

### 🛠 Behoben

#### BambuGarden stürzte nach manchen Drucken ab
Ein zweiter Druck, der direkt am Drucker gestartet wurde, brachte den Server zum Absturz. Solche Drucke werden jetzt normal erfasst.

#### Nach einem Verbindungsabbruch fehlte das Druckende
War die Verbindung beim Druckende unterbrochen, landete der nächste Druck im alten Eintrag. Verpasste Druckenden werden jetzt sauber abgeschlossen.

#### 3D-Vorschau zeigte mehrfach platzierte Teile nur einmal
Platten mit mehreren Kopien desselben Teils erscheinen in der Vorschau jetzt vollständig.

## 0.11.1 · 29.11.2026 · Neue Symbole für die Firefox-Erweiterung

### ⚙️ Geändert

#### Firefox-Erweiterung 1.1.1
Die signierte Erweiterung hat neue, scharfe Symbole und lässt sich weiterhin mit einem Klick installieren.

## 0.11.0 · 29.11.2026 · SD-Karte und Druckzähler

### 🆕 Neu

#### Firefox-Erweiterung mit einem Klick installieren
Die Erweiterung ist von Mozilla signiert und lässt sich direkt aus den Einstellungen installieren.

#### Dateien von der SD-Karte übernehmen
Bei Druckern mit IP-Adresse und Zugangscode lassen sich Druckdateien von der SD-Karte in die Bibliothek holen und mit Drucken verknüpfen.

#### Anzeige „schon gedruckt“
Kacheln und Model-Seite zeigen, wie oft ein Model bereits erfolgreich gedruckt wurde.

### ⚙️ Geändert

#### G-Code braucht deutlich weniger Platz
G-Code-Dateien werden gepackt gespeichert, etwa 80 % kleiner, und beim Herunterladen wie gewohnt ausgeliefert.

## 0.10.0 · 29.11.2026 · Druckerseite neu gestaltet

### 🆕 Neu

#### Live-Ansicht des Druckers
Die Druckerseite zeigt den Drucker als Grafik mit Fortschritt, Temperaturen und Lüftern, passend zum jeweiligen Bambu-Lab-Modell.

#### Druckgeschwindigkeit umschalten
Die Geschwindigkeitsstufe lässt sich während des Drucks direkt in BambuGarden ändern.

#### Mehrere AMS und externe Spule
Alle AMS-Einheiten mit Feuchtigkeit und Temperatur sowie die externe Spule werden angezeigt.

## 0.9.2 · 29.11.2026 · Bambu Studio ohne Rückfrage

### ⚙️ Geändert

#### Bambu Studio öffnet ohne Zwischendialog
„In Bambu Studio öffnen“ übergibt die Datei standardmäßig direkt an Bambu Studio.

## 0.9.1 · 29.11.2026 · ZIP-Uploads

### 🆕 Neu

#### ZIP-Dateien beim Hochladen entpacken
STL- und 3MF-Dateien aus einem ZIP-Archiv landen beim Hochladen einzeln im Model.

#### Bambu Studio auch ohne Helfer
Der Knopf auf den Kacheln öffnet Dateien direkt in Bambu Studio, auch wenn der Desktop-Helfer nicht installiert ist.

## 0.9.0 · 29.11.2026 · Sammlungen

### 🆕 Neu

#### Eigene Sammlungen
In der Seitenleiste lassen sich Sammlungen anlegen. Modelle werden per Drag & Drop einsortiert, verschoben oder wieder herausgenommen.

#### ZIP-Import in der Firefox-Erweiterung
Auch ZIP-Downloads von Modellportalen landen über die Erweiterung in der Bibliothek.

### ⚙️ Geändert

#### Neues Logo
BambuGarden hat ein eigenes Logo: eine Druckdüse über einem Bambushalm.

## 0.8.0 · 29.11.2026 · Firefox-Erweiterung

### 🆕 Neu

#### Firefox-Erweiterung
Druckprofile von MakerWorld sowie STL- und 3MF-Downloads landen mit einem Klick in der Bibliothek.

## 0.7.2 · 28.11.2026 · Helfer übernimmt mehr Downloads

### 🛠 Behoben

#### Downloads aus Bambu Studio wurden nicht immer übernommen
Der Desktop-Helfer archiviert Downloads aus Bambu Studio jetzt auch, wenn keine passende Einstellungsdatei vorhanden ist.

## 0.7.1 · 28.11.2026 · Helfer neu koppeln

### 🛠 Behoben

#### Desktop-Helfer verlor nach der Anmeldung die Verbindung
Nach einer neuen Anmeldung wird der Helfer automatisch wieder gekoppelt.

## 0.7.0 · 28.11.2026 · Druckprofile aus Bambu Studio

### 🆕 Neu

#### MakerWorld-Druckprofile automatisch archivieren
Der Desktop-Helfer legt Druckprofile, die von MakerWorld aus in Bambu Studio geöffnet werden, automatisch in der Bibliothek ab.

## 0.6.0 · 17.08.2026 · Wünsche übernehmen

### 🆕 Neu

#### Wunsch als Model übernehmen
Ein Wunsch lässt sich mit Titel, Beschreibung, Designer, Lizenz, Tags und Titelbild in die Bibliothek holen. Mit Bambu-Cloud-Anmeldung kommen die Dateien von MakerWorld gleich mit.

#### Modellportale in der Kopfleiste
Die Kopfleiste verlinkt die gängigen Portale und Suchdienste für 3D-Modelle.

## 0.5.0 · 16.08.2026 · Startseite und Filamentverbrauch

### 🆕 Neu

#### Neue Startseite
Die Startseite zeigt Zahlen zur Bibliothek, die AMS-Farben und ein Feld für schnelle Wünsche.

#### Filamentverbrauch aus der Bambu-Cloud
Für Drucke wird das verbrauchte Filament aus der Bambu-Cloud nachgetragen.

### ⚙️ Geändert

#### Einladungslinks füllen den Code aus
Wer einen Einladungslink öffnet, findet den Code bereits im Anmeldeformular.

## 0.4.0 · 16.08.2026 · Desktop-Helfer und Handy-Ansicht

### 🆕 Neu

#### Desktop-Helfer für Bambu Studio
Ein kleiner Helfer auf dem PC öffnet Dateien aus BambuGarden mit einem Klick in Bambu Studio.

#### Ansicht für das Handy
Alle Seiten lassen sich auf dem Handy bedienen, die Seitenleiste klappt als Menü aus.

## 0.3.0 · 16.08.2026 · 3D-Vorschau

### 🆕 Neu

#### 3D-Vorschau für 3MF-Dateien
Modelle lassen sich auf der Model-Seite dreidimensional drehen und betrachten.

#### Löschen und Bambu Studio direkt aus der Übersicht
Die Kacheln haben Knöpfe zum Öffnen in Bambu Studio und zum Löschen.

## 0.2.0 · 16.08.2026 · Versionsanzeige

### 🆕 Neu

#### Version und Stand sichtbar
Seitenleiste und Einstellungen zeigen, welche Version läuft und seit wann.

## 0.1.0 · 16.08.2026 · Erste Version

### 🆕 Neu

#### Bibliothek, Wunschliste und Druckerstatus
BambuGarden sammelt STL- und 3MF-Dateien, führt eine gemeinsame Wunschliste und zeigt den Live-Status der Bambu-Lab-Drucker.
