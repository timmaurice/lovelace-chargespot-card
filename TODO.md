# ChargeSpot Card – Todo

Stand: 2026-12-15

## Ideen für die Karte

- [ ] „Meist frei um …“: typische Belegung pro Wochentag und Stunde aus der Historie (der Recorder hält standardmäßig 10 Tage, ENUM-Sensoren haben keine Langzeit-Statistik). Passt als Heatmap in den Verlaufs-Dialog.
- [ ] „Wird voraussichtlich frei“: typische Ladedauer eines Punkts aus der Historie schätzen, klar als Schätzung beschriftet.
- [ ] Kompakte Listen-Variante: eine Zeile pro Standort mit Name, „3 von 8 frei“ und Mini-Verlauf.
- [ ] Kartenansicht: Standorte als Punkte, eingefärbt nach Belegung.

## Doku

- [ ] README: Automations-Beispiel „Benachrichtigen, wenn ein Ladepunkt frei wird“, eventuell als Blueprint.

## Integration (functionpointer, nicht in der Karte)

- [ ] Ein Eintrag pro Standort statt pro EVSE-ID wäre für Parks viel bequemer; die API liefert den Standort mit. Erst entscheiden, ob Issue oder PR.
- [ ] Preise und Öffnungszeiten: Die API liefert `tariff_id` und `opening_times`, die Integration gibt sie nicht an Home Assistant weiter.

## Später

- [ ] Österreich (ladestellen.at) live prüfen: braucht einen eigenen API-Schlüssel von ladestellen.at (Domain `homeassistant.local`); danach das Beta im README streichen.
- [ ] EnBW Charge Stations (mKenfenheuer, Beta): live mit zwei eigenen Einträgen geprüft (2026-12-15), Status, Stecker und EVSE-IDs stimmen. Offen: entscheiden, ob „belegt seit“ ohne `state.updatedAt` und der Verlauf nur mit an/aus für Supported reichen.
- [ ] ChargePoint (mbillow, Beta) live prüfen: braucht ein ChargePoint-Konto, das der Nutzer selbst einträgt.
- [ ] Weitere Anbieter: eine Datei in `src/vendors/` und in `src/vendors/index.ts` eintragen; Code, den mehrere teilen, nach `src/vendors/shared/`. Charge-Station-Map bringt schon eine eigene Karte mit, lohnt nicht.

## Erledigt

- ChargePoint (mbillow/ha-chargepoint, Beta) für die USA: Binärsensoren pro Port, `on` = frei; Status aus `status`, J1772 und NACS als Stecker. Sprachen Niederländisch, Französisch und Italienisch.

- Zweite EnBW-Integration (mKenfenheuer/enbw_chargestations, Beta): Binärsensoren pro Ladepunkt, Status aus dem Attribut `state`, Position vom Device Tracker.

- Wöchentlicher Wächter (`upstream.yml`) für neue Versionen der Integrationen und fehlende Namen im Code.

- Schweiz (ich-tanke-strom.ch) und Österreich (ladestellen.at, Beta) über ihre „Favorite site“-Einträge; Titel-Zusammenfassung `title_summary`.

- Public EV Chargers (MartinKist/ha-public-ev-chargers): OCPDB-Daten mit Tesla-Superchargern; Anbieter-Code je Datei in `src/vendors/`.

- EnBW (kegelmeier/ha-enbw): Status-Sensoren pro Ladepunkt, Adresse und Position vom Stations-Sensor.

- Karte: Standorte gruppiert und zuklappbar, Zusammenfassung pro Steckertyp, EVSE-ID, „Belegt seit“ aus der Historie, „Keine Daten“, Verlauf als Balken (an/aus, 1–168 h) mit Verlaufs-Dialog, Entfernung mit Sortierung und „nur freie“, Stecker- und Leistungsfilter, Navigieren (abschaltbar), Kachel-Layout in Tile-Größe, Badge, Animation bei Statuswechsel, Vorschlag im Karten-Picker.
- Editor: Standorte ankreuzen und sortieren, Standorte und Ladepunkte benennen, Einstellungen in Gruppen, Kachel-Modus blendet unwirksame Optionen aus.
- Getestet mit einem großen Park: Tribschenstrasse 21, Luzern, 10 Ladepunkte.
- Repo: Vitest, Playwright-e2e, Husky, README und Release-Notes 0.1.0, Einstellungen wie die übrigen Repos.
