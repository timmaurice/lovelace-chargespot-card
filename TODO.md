# ChargeSpot Card – Todo

Stand: 2026-12-14

## Vor dem ersten Release

- [x] Aktuelle Änderungen committen und pushen: Belegt-seit, aufklappbare Standorte, EVSE-ID, 24-h-Verlauf, `max_power` in kW, Standortnamen, Karten-Link.
- [x] README ergänzen: Optionen `collapsed`, `map_provider`, `names`, Verlauf, EVSE-ID, Screenshot der Karte.
- [x] Release-Notes `.github/release-notes/0.1.0.md` schreiben.
- [ ] Release `0.1.0` taggen (Tim). Bis dahin schlägt der HACS-Validate-Workflow fehl.
- [ ] Prüfen, dass CI (Build and Test, zizmor) auf GitHub grün läuft.

## Ladepark

- [x] Zugeklappte Ansicht mit Zusammenfassung pro Steckertyp und Leistung, z. B. „CCS 300 kW · 3 von 8 frei“.
- [x] Editor: ganze Standorte auswählen statt einzelner Sensoren. Heute heißen alle Punkte eines Standorts gleich, z. B. zweimal „CKW Haldenstrasse 2 Rotkreuz“.
- [x] Mit echten EVSE-IDs eines großen Parks getestet: Tribschenstrasse 21, Luzern, 10 Ladepunkte (`CH*CKW*EDP1000*346` bis `*363`).
- [ ] Integration (functionpointer): Ein Eintrag pro Standort statt pro EVSE-ID wäre für Parks viel bequemer. Die API liefert den Standort sowieso mit. Erst entscheiden, ob dafür ein Issue oder ein PR dort sinnvoll ist.

## Verlauf und Belegt-seit

- [x] Belegt-seit nach einem Home-Assistant-Neustart: `last_changed` zählt ab dem Neustart. Der echte Wechselzeitpunkt ließe sich aus der schon geladenen Historie ablesen.
- [ ] Können wir die History mit mehr details anzeigen in einer lightbox bei klick auf sie.
- [x] Verlauf mit echten 24-h-Daten im Docker anschauen. Er erscheint erst ab einer Stunde Historie.
- [x] Entscheiden, ob Verlauf und Zeitraum (24 h) einstellbar sein sollen.

## Anzeige und Alltag

- [x] „Keine Daten“ statt „Unbekannt“, wenn die Integration nicht antwortet (`unavailable`). Heute sieht das aus wie ein Status der Ladesäule.
- [x] Nächster freier Ladepunkt: Entfernung von `zone.home`, Fahrzeug oder `person.*` anzeigen, danach sortieren, Option „nur Standorte mit freien Punkten“.
- [ ] „Meist frei um …“: typische Belegung pro Stunde aus der Historie (standardmäßig 10 Tage, ENUM-Sensoren haben keine Langzeit-Statistik).
- [ ] Kompakte Darstellung: eine Zeile pro Standort (Name, „3 von 8 frei“, Mini-Verlauf) oder eine Badge-Variante.
- [ ] README: Automations-Beispiel „Benachrichtigen, wenn ein Ladepunkt frei wird“.
- [x] Vorschlag im Karten-Picker über `getEntitySuggestion`, wie bei der Tankerkönig-Karte.
- [ ] Preise und Öffnungszeiten: Die chargecloud-API liefert `tariff_id` und `opening_times`, die Integration gibt sie aber nicht an Home Assistant weiter. Ginge nur über eine Änderung an der Integration.

## Später

- [ ] Weitere Anbieter: Plattform in `SUPPORTED_PLATFORMS`, Statusnamen in `STATUS_MAP`.
- [x] Playwright-e2e-Tests wie bei der Tankerkönig-Karte.
- [x] Husky-Pre-commit-Hook (format + lint) wie in den anderen Karten.
