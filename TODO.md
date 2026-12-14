# ChargeSpot Card – Todo

Stand: 2026-12-15

## Release 0.1.0

- [ ] `0.1.0` taggen (Tim). Bis dahin schlägt der HACS-Validate-Workflow fehl, alle anderen Checks sind grün.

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

- [ ] Weitere Anbieter: Plattform in `SUPPORTED_PLATFORMS`, Statusnamen in `STATUS_MAP`.

## Erledigt

- Karte: Standorte gruppiert und zuklappbar, Zusammenfassung pro Steckertyp, EVSE-ID, „Belegt seit“ aus der Historie, „Keine Daten“, Verlauf als Balken (an/aus, 1–168 h) mit Verlaufs-Dialog, Entfernung mit Sortierung und „nur freie“, Stecker- und Leistungsfilter, Navigieren (abschaltbar), Kachel-Layout in Tile-Größe, Badge, Animation bei Statuswechsel, Vorschlag im Karten-Picker.
- Editor: Standorte ankreuzen und sortieren, Standorte und Ladepunkte benennen, Einstellungen in Gruppen, Kachel-Modus blendet unwirksame Optionen aus.
- Getestet mit einem großen Park: Tribschenstrasse 21, Luzern, 10 Ladepunkte.
- Repo: Vitest, Playwright-e2e, Husky, README und Release-Notes 0.1.0, Einstellungen wie die übrigen Repos.
