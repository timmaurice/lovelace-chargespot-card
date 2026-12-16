# ChargeSpot Card – To do

As of: 2026-12-15

## Ideas for the card

- [ ] "Mostly free at …": typical occupancy per weekday and hour from the history (the recorder keeps 10 days by default, enum sensors have no long-term statistics). Fits as a heatmap in the history dialog.
- [ ] "Likely free soon": estimate a point's typical charging time from the history, clearly labelled as an estimate.
- [ ] Compact list variant: one row per site with name, "3 of 8 free" and a mini trend.
- [ ] Map view: sites as dots, coloured by occupancy.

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

- A tap on a site's free count opens its history too, so it works with `trend: false`.
- chargecloud: roaming site names "operator - city - site (provider number)" shortened to the site, also when cut off ("… (98"). README explains how to find the EVSE IDs of an area with chargecloud's location search.
- The title's summary chip opens the history of all shown sites: "All sites" on top, then one faded timeline per site. Free counts, the title chip and the typical day's hour bars take the tile colours too.
- One colour scale for a site's share of free points (green → yellow → red, mixed in OKLCH): header bars, tile and badge icons, the dialog's site timeline. Points with an unknown status or no data do not count; a site with none told stays grey (Fastned via EnBW showed a red line before).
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
