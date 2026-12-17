# ChargeSpot Card – To do

As of: 2026-12-15

## Ideas for the card

- [ ] Map view: sites as dots, coloured by occupancy.
- [ ] Nearby mode: the card builds its sites from the car's position instead of `entities`, e.g. `nearby_from: device_tracker.…` and `nearby_radius: 2000`.
  - Source first: chargecloud's location search (`https://app.chargecloud.de/emobility:ocpi/<operator>/app/2.0/locations?latitude=…&longitude=…&radius=…`, maingau tenant `606a0da0dfdd338ee4134605653d4fd8`). Live status, no key, allows browser requests (CORS `*`); covers maingau's roaming network only.
  - Many operators in one: OCPDB (`https://api.mobidata-bw.de/ocpdb/api/public/v1/locations?lat=…&lon=…&radius=…`, the source of Public EV Chargers) merges Germany's AFIR feeds from Mobilithek (`datex2_*` sources: Tesla, EnBW, eco-movement, e-clearing.net, chargecloud, EWE …) plus the static Bundesnetzagentur register (`bnetza_api`, no status). Open, no key, CORS `*`. Freshness differs by source: Tesla within minutes, EnBW and eco-movement (Ionity) were hours old on 2026-12-16; check `last_updated` per point and grey out stale ones. Probably the better first source, chargecloud as a fallback.
  - Not usable from the card: EnBW's map API answers 403 to any origin but enbw.com. Commercial with live data: TomTom EV Charging Stations Availability (key, refresh every 3 min, free tier unclear), HERE EV Charge Points (contract).
  - Later maybe Open Charge Map (`https://api.openchargemap.io/v3/poi`) for points chargecloud does not know: CORS allowed, but needs an own API key (it would sit in the card config, readable by everyone with the dashboard) and has no live status, so those points stay grey. Rarely has EVSE IDs, so merging means matching by address and position.
  - Refresh every few minutes and when the car has moved a few hundred metres; keep the radius small, every open dashboard queries on its own.
  - Limits to document: no recorder history (no bars, no history dialog, no "occupied since"); the browser sends the car's position to chargecloud on every refresh, so it must be an explicit choice; not an official API.
  - Alternative: an integration of its own that creates sensors for the points near the car (with history), outside this repo. None exists yet: the core has none, a community REST sensor on Open Charge Map shows the nearest chargers without live status.

## Docs

- [ ] README: automation example "Notify me when a charging point becomes free", maybe as a blueprint.

## Integration (functionpointer, not in the card)

- [ ] One entry per site instead of per EVSE ID would be much easier for parks; the API sends the site along. Decide first whether to open an issue or a PR.
- [ ] Prices and opening hours: the API sends `tariff_id` and `opening_times`, the integration does not pass them on to Home Assistant.

## Later

- [ ] Austria (ladestellen.at): check with live data, then drop the beta in the README. Needs a personal ladestellen.at API key (domain `homeassistant.local`), which is only given to people with an Austrian address; help wanted in [#3](https://github.com/timmaurice/lovelace-chargespot-card/issues/3).
- [ ] ChargePoint (mbillow, beta): check with live data. ChargePoint no longer lets new users in Europe sign up; help wanted in [#2](https://github.com/timmaurice/lovelace-chargespot-card/issues/2).
- [ ] More providers: add a file in `src/vendors/` and list it in `src/vendors/index.ts`; code several share goes to `src/vendors/shared/`. Charge-Station-Map brings its own card, not worth it.

## Done

- History dialog tab "Stats": the last 7 days' charging sessions as key figures, by length, arrivals by hour, a ranking of points (or sites) and the list of sessions (`src/stats.ts`, `sessions()`/`lengthGroups()`/`median()` in utils).

- The history dialog's title tells sites of one name apart like the list ("… · Rasthof Brohltal Ost").

- History dialog stats: icons and short times ("5:13 h", "45 min"), the whole sentence as each piece's tooltip; they fit one line where the words took two or three.

- History dialog: charging sessions per point and site (every one in the period: finished, going on, or already on at its start), and for a site how long one usually takes.
- README and package description name "EnBW Charging Stations" in full and say the integrations are community projects, not EnBW's or Tesla's.

- Public EV Chargers: "occupied for" and "just freed" go by the recorder, not `status_last_updated` (minutes to hours older than the change Home Assistant sees).

- Sections view: the list and compact rows ask for the full width (12 columns, at least 6); tiles stay half wide like Home Assistant's tile card.

- A point without data shows its own name ("Charger 2") and no station ID as EVSE ID; only chargecloud's device identifier is an EVSE ID.

- EVSE IDs: the bold end is the shortest one unique within the site (with the pillar where pillars count from 1, as at EnBW parks); the history dialog names a point by that end ("CCS · E903075*1").

- A status change goes onto the history the card holds instead of a new recorder query for all points (a query per change before; Kamen's 56 points changed every few minutes). The full fetch every 5 minutes stays; a point showing its last status again with a newer change time (a car swap in between) still triggers one.
- `free_soon` reads a week of history, whatever `trend_hours` says.
- Sites sharing a name get the first part of their address that differs from the others' (list, tiles, compact, all-sites dialog).

- A site, kind, tile, badge or title where no point tells a status says "status unknown" instead of "0 of N free".

- History dialog, 7-day view: a typical week (weekday × hour heatmap of the average share of free points, the current hour framed; the tooltip adds how often it was full) replaces the typical day.
- README: new screenshots from a demo instance (`npm run screenshots`, invented Berlin sites with a generated week of history); features grouped, the per-integration help and the colour/history details folded.
- `free_soon`: a busy point says when it likely frees up, from the median of the site's finished occupations (at least three); the site header says it when none is free.
- `layout: compact`: one row per site with name, bars and free count.

- A tap on a site's free count opens its history too, so it works with `trend: false`.
- chargecloud: roaming site names "operator - city - site (provider number)" shortened to the site, also when cut off ("… (98"). README explains how to find the EVSE IDs of an area with chargecloud's location search.
- The title's summary chip opens the history of all shown sites: "All sites" on top, then one faded timeline per site. Free counts, the title chip and the typical day's hour bars take the tile colours too.
- One colour scale for a site's share of free points (green → yellow at a quarter free → red, mixed in OKLCH): header bars, tile and badge icons, the dialog's site timeline. Points with an unknown status or no data do not count; a site with none told stays grey (Fastned via EnBW showed a red line before).
- History bridges restart gaps (up to an hour without data between two known states) in the dialog and the bar chart.
- History dialog: hovering or tapping a stretch shows its status, length and time ("now" for one still going on) in the dialog's own tooltip; the browser's SVG titles showed late or not at all.
- History dialog: each point's occupied time also as a share of the time with data.
- History dialog: a timeline for the whole site, fading green → yellow → red by the share of points taken (half-hour averages, two hours over 7 days) (full = no point free), a status dot per point, axis ticks every 6 hours or at midnight, and in the 7-day view a typical day (per hour, how often the site was full).
- Closed stations show as closed (EnBW Charge Stations' "Open now"); "data outdated" when Public EV Chargers says so; badge for the nearest free site (`nearest_free_from`); sites beyond the car's range greyed out (`range_entity`); `tap_action` and `hold_action`.
- EnBW Charge Stations (mKenfenheuer) supported: a replay of real API answers matched ha-enbw on 22 of 22 points, and two live entries are right. Its limits (no operator change time, history of on/off only) are in the README.
- Logo (`icon.png`) for the App Store page; GitHub description and topics name all providers.
- Spanish, Dutch, French and Italian; Spain shown for chargecloud and EnBW (both checked live in Madrid and Barcelona).
- Warnings about missing entities wrap inside the card instead of running past its edge.
- ChargePoint (mbillow/ha-chargepoint, beta) for the USA: binary sensors per port, `on` = free; status from `status`, J1772 and NACS as plugs.
- Second EnBW integration (mKenfenheuer/enbw_chargestations, beta): binary sensors per charging point, status from the `state` attribute, position from the device tracker.
- Weekly watch (`upstream.yml`) for new versions of the integrations and names missing from their code.
- Switzerland (ich-tanke-strom.ch) and Austria (ladestellen.at, beta) through their "favorite site" entries; title summary `title_summary`.
- Public EV Chargers (MartinKist/ha-public-ev-chargers): OCPDB data with Tesla Superchargers; provider code in one file each in `src/vendors/`.
- EnBW (kegelmeier/ha-enbw): status sensors per charging point, address and position from the station's sensor.
- Card: sites grouped and foldable, summary per plug kind, EVSE ID, "occupied for" from the history, "no data", trend as bars (on/off, 1–168 h) with a history dialog, distance with sorting and "only free", plug and power filter, navigate (can be switched off), tile layout in tile size, badge, animation on status changes, suggestion in the card picker.
- Editor: tick and sort sites, name sites and charging points, settings in groups, tile mode hides options that do nothing.
- Tested with a large park: Tribschenstrasse 21, Lucerne, 10 charging points.
- Repo: Vitest, Playwright e2e, Husky, README and release notes 0.1.0, settings like the other repos.
