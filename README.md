# 🔌 ChargeSpot Card

[![Marketplace / HACS](https://img.shields.io/badge/Marketplace%20%2F%20HACS-Custom-41BDF5.svg?style=flat-square)](https://hacs.xyz/docs/faq/custom_repositories/)
![GitHub release (latest by date)](https://img.shields.io/github/v/release/timmaurice/lovelace-chargespot-card?style=flat-square)
[![GH-downloads](https://img.shields.io/github/downloads/timmaurice/lovelace-chargespot-card/total?style=flat-square)](https://github.com/timmaurice/lovelace-chargespot-card/releases)
[![GH-last-commit](https://img.shields.io/github/last-commit/timmaurice/lovelace-chargespot-card.svg?style=flat-square)](https://github.com/timmaurice/lovelace-chargespot-card/commits/main)
[![GH-code-size](https://img.shields.io/github/languages/code-size/timmaurice/lovelace-chargespot-card.svg?style=flat-square)](https://github.com/timmaurice/lovelace-chargespot-card)
![GitHub](https://img.shields.io/github/license/timmaurice/lovelace-chargespot-card?style=flat-square)

A custom Lovelace card for Home Assistant that shows the live availability of public EV charging points, grouped by site, so you see at a glance where you can plug in. It reads seven charging integrations, from chargecloud, EnBW Charging Stations and Public EV Chargers in Germany to ich-tanke-strom.ch in Switzerland, ladestellen.at in Austria and ChargePoint in North America: see [Supported integrations](#supported-integrations).

<table>
  <tr>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image.png" alt="List layout" width="400" /></picture><br />
      <b>List</b><br />
      <sub>Sites with their points, plugs, power and free counts; bars of the last 24 hours</sub>
    </td>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-history-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-history.png" alt="History dialog over 24 hours" width="400" /></picture><br />
      <b>History</b><br />
      <sub>The whole site and every point over 24 hours or 7 days</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-week-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-week.png" alt="History dialog with the typical week" width="400" /></picture><br />
      <b>Typical week</b><br />
      <sub>How many points are usually free on each weekday and hour</sub>
    </td>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-stats-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-stats.png" alt="History dialog's stats tab" width="400" /></picture><br />
      <b>Stats</b><br />
      <sub>The last 7 days' charging sessions of all sites (a tap on the title's count): by length, arrival hour and site</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-compact-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-compact.png" alt="Compact layout" width="400" /></picture><br />
      <b>Compact</b><br />
      <sub>One row per site: name, bars and free count</sub>
    </td>
    <td align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-tile-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-tile.png" alt="Tile layout" width="400" /></picture><br />
      <b>Tiles</b><br />
      <sub>One tile per site, like Home Assistant's tile card</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center" valign="top">
      <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-badge-dark.png" /><img src="https://raw.githubusercontent.com/timmaurice/lovelace-chargespot-card/main/images/image-badge.png" alt="Badges" width="350" /></picture><br />
      <b>Badges</b><br />
      <sub>A site's free count at the top of a dashboard, here "2 of 6 free" and "0 of 4 free"</sub>
    </td>
  </tr>
</table>

## Features

**At a glance**

- **Sites, not sensors:** the points of a site in one group, with a "6 of 10 free" count. Two sites of one operator get the part of their address that tells them apart, e.g. "IONITY · Rasthof Brohltal Ost".
- **Colours you can read from afar:** green when all points are free, yellow when a quarter is, red when none is.
- **Occupied for:** how long a point has been busy or out of order, taken from the recorder, so it survives a restart.
- **Free soon** (option): an estimate of when a busy point frees up, from how long charging there usually takes.
- **Honest about gaps:** "No data" or "status unknown" instead of a guessed status, with the last status the point told ("last: Out of order").

**History**

- **Bars per site:** the average free points over the last 24 hours, or up to 7 days.
- **History dialog:** a tap on the bars or the count shows the whole site and every point over 24 hours or 7 days.
- **Typical week:** a heatmap of how many points are usually free on each weekday and hour, with the current hour framed.
- **Stats:** the dialog's third tab (chart icon) counts the last 7 days' charging sessions: how many (and how many on each day), how long they usually take, how much of the time the site was full and at which hours, how soon a freed point is taken again, grouped by length, when cars arrive by hour, which points (or sites) are used most or fail most often, and every session as a list, latest or longest first.

**Finding the right charger**

- **Distance and order:** how far each site is from home, a person or your car; nearest first, full sites hidden if you like.
- **Out of range:** with your car's range sensor, sites it cannot reach are greyed out.
- **Navigate:** addresses open Google Maps, Apple Maps or Waze, and "Navigate" starts route guidance to a site with a free point.
- **Filters:** only the plugs and the power your car needs, e.g. CCS from 50 kW.

**Layouts and editing**

- **List, compact or tiles:** full detail, one row per site, or one tile per site like Home Assistant's tile card.
- **Badge:** "3 of 10 free" at the top of a dashboard, for one site or the nearest one with a free point.
- **Visual editor:** tick whole sites, drag them into order, give sites and points your own names, and set a site's parking spaces where plugs share them (under the tag icon beside the site).

<details>
<summary><b>How the colours and the history work</b></summary>

- A site's colour comes from its share of free points right now (counts, title chip, tile and badge icons) or over a slot of time (bars, the dialog's site timeline, the typical week). Out of order and closed sites keep red and grey. Points whose status the provider does not tell (unknown, no data) are left out of the share; a site where no point tells one says "status unknown" (Fastned sends EnBW none).
- The dialog's site timeline fades between half-hour averages (two hours over 7 days); each point below has its own timeline with its current status as a dot. The stats use icons and short times ("14h 14m", "3d 21h") to stay on one line: how long and which share of the time a point was occupied (a site: full), its longest occupation, the charging sessions in the period (one already under way when it starts included) and, for a site, how long one usually takes (the median); a legend below says what each icon stands for, and hover or tap a piece for the whole sentence. Hover or tap a stretch for its status, length and time. A point out of order the whole period says so. The typical week has a colour scale from none to all points free. A tap on the title's summary chip opens all sites together, one timeline per site; a site's name there opens its own points, and the arrow goes back.
- Where the recorder holds less than the 7 days (a site added since, a young installation), the tab says since when. Across several sites the list names the point after the site, and the share of time full is the sites' average, marked "Ø" (all of them are rarely full at once). The stats tab finds a charging session wherever a point turns occupied and ends where it turns free again; a gap without data does not split one. Its length groups and typical length count only finished sessions with a known start; one already on when the history begins, or when data comes back after more than an hour, shows as "already on" with "≥" its length since then, one still on as "charging". The ranking lists points (or sites) with their sessions, typical length, share of time occupied (for sites: the share of time no point was free) and share of time out of order (of the time with a status, so an outage of Home Assistant or the integration is no fault), sorted by any of the four with the buttons beside its heading, the bars showing that value. The ranking shows its first 10 rows until "show all" and folds back with "show less"; the list of sessions goes 20 to a page.
- The typical week colours each weekday and hour by the average share of free points; hover a cell for the average and how often the site was full. The recorder keeps 10 days by default, so each cell rests on one or two days.
- A restart of Home Assistant or the integration leaves no gap: up to an hour without data is filled with the status from before.
- Points that change status while you look flash briefly in their new colour (off with reduced motion).

</details>

## Supported integrations

| Integration                                                                              | Countries               | Charging points                                                              | Live status                                 | Status    | API key                               | Stars                                                                                                                                                                                                                       | Issues                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------- | ------------------------------------------- | --------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [chargecloud](https://github.com/functionpointer/home-assistant-chargecloud-integration) | 🇩🇪 🇳🇱 🇦🇹 🇨🇭 🇪🇸 and more | About 100,000 in 10 countries run on chargecloud's backend, by its own count | Yes                                         | Supported | Not needed                            | [![GH-stars](https://img.shields.io/github/stars/functionpointer/home-assistant-chargecloud-integration?style=flat-square&label=%20)](https://github.com/functionpointer/home-assistant-chargecloud-integration/stargazers) | [![GH-issues](https://img.shields.io/github/issues/functionpointer/home-assistant-chargecloud-integration?style=flat-square&label=%20)](https://github.com/functionpointer/home-assistant-chargecloud-integration/issues) |
| [EnBW Charge Stations](https://github.com/mKenfenheuer/enbw_chargestations)              | 🇩🇪 🇦🇹 🇨🇭 🇪🇸 and 13 more | The same network as EnBW Charging Stations                                   | Only where the operator shares it with EnBW | Supported | Needed, read from EnBW's charging map | [![GH-stars](https://img.shields.io/github/stars/mKenfenheuer/enbw_chargestations?style=flat-square&label=%20)](https://github.com/mKenfenheuer/enbw_chargestations/stargazers)                                             | [![GH-issues](https://img.shields.io/github/issues/mKenfenheuer/enbw_chargestations?style=flat-square&label=%20)](https://github.com/mKenfenheuer/enbw_chargestations/issues)                                             |
| [EnBW Charging Stations](https://github.com/kegelmeier/ha-enbw)                          | 🇩🇪 🇦🇹 🇨🇭 🇪🇸 and 13 more | Over 900,000 in EnBW's roaming network, by its own count                     | Only where the operator shares it with EnBW | Supported | Not needed (built in)                 | [![GH-stars](https://img.shields.io/github/stars/kegelmeier/ha-enbw?style=flat-square&label=%20)](https://github.com/kegelmeier/ha-enbw/stargazers)                                                                         | [![GH-issues](https://img.shields.io/github/issues/kegelmeier/ha-enbw?style=flat-square&label=%20)](https://github.com/kegelmeier/ha-enbw/issues)                                                                         |
| [Public EV Chargers](https://github.com/MartinKist/ha-public-ev-chargers)                | 🇩🇪 🇨🇭                   | About 116,000 sites in MobiData BW's OCPDB, Tesla Superchargers included     | Only where the operator sends it            | Supported | Not needed                            | [![GH-stars](https://img.shields.io/github/stars/MartinKist/ha-public-ev-chargers?style=flat-square&label=%20)](https://github.com/MartinKist/ha-public-ev-chargers/stargazers)                                             | [![GH-issues](https://img.shields.io/github/issues/MartinKist/ha-public-ev-chargers?style=flat-square&label=%20)](https://github.com/MartinKist/ha-public-ev-chargers/issues)                                             |
| [Swiss Charging Stations](https://github.com/prusuino/ha_swiss_charging_stations)        | 🇨🇭                      | About 19,000 with live status from ich-tanke-strom.ch                        | Yes                                         | Supported | Not needed                            | [![GH-stars](https://img.shields.io/github/stars/prusuino/ha_swiss_charging_stations?style=flat-square&label=%20)](https://github.com/prusuino/ha_swiss_charging_stations/stargazers)                                       | [![GH-issues](https://img.shields.io/github/issues/prusuino/ha_swiss_charging_stations?style=flat-square&label=%20)](https://github.com/prusuino/ha_swiss_charging_stations/issues)                                       |
| [Austrian Charging Stations](https://github.com/prusuino/ha_austrian_charging_stations)  | 🇦🇹                      | About 39,000, all that operators must report to ladestellen.at               | Yes                                         | Beta      | Free, personal                        | [![GH-stars](https://img.shields.io/github/stars/prusuino/ha_austrian_charging_stations?style=flat-square&label=%20)](https://github.com/prusuino/ha_austrian_charging_stations/stargazers)                                 | [![GH-issues](https://img.shields.io/github/issues/prusuino/ha_austrian_charging_stations?style=flat-square&label=%20)](https://github.com/prusuino/ha_austrian_charging_stations/issues)                                 |
| [ChargePoint](https://github.com/mbillow/ha-chargepoint)                                 | 🇺🇸 🇨🇦 🇪🇺                | The public stations of ChargePoint's network you pick                        | Yes                                         | Beta      | Account; no new ones in Europe        | [![GH-stars](https://img.shields.io/github/stars/mbillow/ha-chargepoint?style=flat-square&label=%20)](https://github.com/mbillow/ha-chargepoint/stargazers)                                                                 | [![GH-issues](https://img.shields.io/github/issues/mbillow/ha-chargepoint?style=flat-square&label=%20)](https://github.com/mbillow/ha-chargepoint/issues)                                                                 |

All of them are community integrations; none comes from the companies whose networks they read, such as EnBW or Tesla. The counts are the sources' own and grow every month. One site can be in several sources: pick the one that has a live status for it, as not every operator shares it everywhere.

### Finding your charging points

Tap an integration for how to add its charging points.

<details>
<summary><b>chargecloud</b></summary>

One entry per charging point, by its EVSE ID (e.g. `DE*TNK*E00136*01`). It is printed on the charger and shown in most charging apps. The card groups the points of a site by their address, and shortens a roaming partner's long site name ("Stadtwerke Berlin AG - Berlin - Alexanderplatz 3 (98)") to the site ("Alexanderplatz 3").

- **Finding the EVSE IDs of a whole area:** chargecloud's own location search lists every site around a point, with each point's EVSE ID and live status. Put in the latitude, longitude and a radius in metres, e.g. around Alexanderplatz in Berlin:
  `https://app.chargecloud.de/emobility:ocpi/606a0da0dfdd338ee4134605653d4fd8/app/2.0/locations?latitude=52.5219&longitude=13.4132&radius=300`
  The answer is JSON: under `data`, one entry per site with its `address`, and under `evses` the `id` of each point (e.g. `DEALLEGO0025691`) and its `status`. Add each ID you want as its own chargecloud entry. Keep the radius small (a few hundred metres in a city): the list gets long fast, and without a radius the search fails. This is the same service the integration talks to, not an official API, so it may change.

</details>

<details>
<summary><b>EnBW Charge Stations</b></summary>

The same EnBW data as EnBW Charging Stations below, from another integration: one entry per station. It needs the API key that EnBW's charging map uses, its README shows how to read it in the browser. Each charging point is a binary sensor; the card reads the operator's status from its attributes, so it tells occupied from out of order, and the position from the station's device tracker. Like EnBW Charging Stations, it names a site after its operator. Two limits come from the integration: it does not pass on when the operator changed a point's status, so "occupied for" counts from the change Home Assistant saw, and its history keeps only occupied or free, so a point out of order counts from its last change in Home Assistant, and one that works again after a repair shows as just freed. A station that is closed right now shows its points as closed, and the history, the stats and the "free soon" estimate leave out the hours it was closed, by the integration's "Open now" sensor (keep it enabled and in the recorder). Time out of order still counts as occupied there, so a repair shows as one long charging session.

</details>

<details>
<summary><b>EnBW Charging Stations</b></summary>

One entry per station. Search near a location while adding the integration, or enter the station ID from EnBW's charging map. The card offers only the status sensors of the points, not the station's counts, and takes the address and position from the station. It names a site after its operator (e.g. "Q-Park Germany"), with the address below; tiles and badges add the street, "Q-Park Germany · Alexanderstraße 2", as one operator often runs several sites.

</details>

<details>
<summary><b>Public EV Chargers</b></summary>

One entry, with every location as a sub-entry. Add a location on the map, by address or operator (e.g. `Tesla`), or by its OCPDB ID. The card takes the address and position from the location's own sensors and names the site after its operator (e.g. "Tesla"). When the source sent no fresh status for a while, the site says "data outdated". "Occupied for" and "just freed" count from when Home Assistant saw the change: the source's own change time is often minutes to hours older than that.

</details>

<details>
<summary><b>Swiss Charging Stations</b></summary>

Add a **favorite site** (not a radius or a single station): search near a location and pick an entry marked 📍. No account or key needed. The search can take half a minute.

</details>

<details>
<summary><b>Austrian Charging Stations (beta)</b></summary>

Register for a free personal API key at [ladestellen.at](https://admin.ladestellen.at/#/api/registrieren) and enter `homeassistant.local` as the authorized domain, then add a **favorite site** as for Switzerland. Beta: built like the Swiss support but not yet tried with live data, as ladestellen.at gives keys only to people with an Austrian address. If you use it, please tell us in [issue #3](https://github.com/timmaurice/lovelace-chargespot-card/issues/3) whether the card shows your points right.

</details>

<details>
<summary><b>ChargePoint (beta)</b></summary>

**You need a ChargePoint account, and new private ones are no longer possible in Europe:** since 30 June 2026 accounts there come [only through an organisation such as an employer, fleet or leasing provider](https://www.electrive.com/2026/06/19/chargepoint-ends-app-and-rfid-access-for-private-customers-in-europe/). Sign in with it, then add stations in the integration's options under **Manage Public Chargers**: drop a pin and pick stations from the results. Each port is a binary sensor; the card reads its raw status, so it tells in use from out of order. ChargePoint gives no EVSE ID and no position, so the card numbers the ports by station and port, and shows no distance. Its history keeps only free or not, so a port that works again after a repair shows as just freed, and time out of order or unreachable counts as a charging session in the stats and the "free soon" estimate. After adding a station, restart Home Assistant (or reload the integration) before you pick its ports in the card: on its next start the integration renames them to `binary_sensor.public_<station>_port_<n>_available`. Beta: tried with test data only. If you use ChargePoint, please tell us in [issue #2](https://github.com/timmaurice/lovelace-chargespot-card/issues/2) whether the card shows your ports right. The integration's diagnostics help most (**Settings** > **Devices & services** > **ChargePoint** > ⋮ > **Download diagnostics**); it hides your email, phone and account number, but look through it before you attach it.

</details>

For both Swiss and Austrian favorite sites the card reads the EVSE ID, plugs, power and address from the site's sensor. Swiss points can be renamed from version 1.21.2 of the integration on. Austrian ones (and older Swiss ones) are matched by the number in their entity ID (`…_connector_<n>_status`), so keep those entity IDs as the integration creates them.

Other providers can follow: each one is a small file in `src/vendors/`. The card reads an OCPI-like status (`AVAILABLE`, `CHARGING`, `OUTOFORDER`, …) and the plugs from a `connectors` attribute, or from whatever the provider's file translates.

## Localization

The card and its editor are available in the following languages:

- Dutch
- English
- French
- German
- Italian
- Spanish

<details>
<summary>Contributing Translations</summary>

If you would like to contribute a new translation:

1.  Fork the repository on GitHub.
2.  In the `src/translation` directory, copy `en.json` and rename it to your language code (e.g., `fr.json` for French).
3.  Translate all the values in the new file.
4.  Submit a pull request with your changes.

</details>

<!-- ha-marketplace:exclude-start -->

## Installation

### Marketplace or HACS (Recommended)

Until the card is in the default catalog, add this repository as a custom repository (type **Dashboard**). From Home Assistant 2026.11, find it under **Settings** → **Marketplace**; on earlier versions, in the [Home Assistant Community Store (HACS)](https://hacs.xyz/). The button opens it in whichever of the two your Home Assistant has:

<a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=timmaurice&repository=lovelace-chargespot-card&category=plugin" target="_blank" rel="noreferrer noopener"><img src="https://my.home-assistant.io/badges/hacs_repository.svg" alt="Open this repository in the Marketplace or HACS of your Home Assistant instance." /></a>

<details>
<summary>Manual Installation</summary>

1.  Download the `chargespot-card.js` file from the [latest release](https://github.com/timmaurice/lovelace-chargespot-card/releases).
2.  Place it in your `config/www` directory.
3.  Add the resource reference to your Lovelace configuration under `Settings` -> `Dashboards` -> `...` -> `Resources`.
    - URL: `/local/chargespot-card.js`
    - Resource Type: `JavaScript Module`

You can now add the card to your dashboard.

</details>

<!-- ha-marketplace:exclude-end -->

## Configuration

Everything can be set in the visual editor. In YAML:

```yaml
type: custom:chargespot-card
title: Charging near the office
entities:
  - sensor.alexanderplatz
  - sensor.alexanderplatz_2
  - sensor.europaplatz
collapsed: true
trend_hours: 48
map_provider: apple
distance_from: person.alex
sort_by_distance: true
only_free: true
plugs:
  - CCS
min_power: 50
names:
  'Alexanderplatz 1, 10178 Berlin': Office
labels:
  sensor.alexanderplatz: Left
  sensor.alexanderplatz_2: Right
```

| Option               | Type    | Default  | Description                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------- | ------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entities`           | list    | required | The charging point sensors. Sites appear in the order of their first point; the points of a site are sorted by EVSE ID.                                                                                                                                                                                                                                                                                                                 |
| `title`              | string  |          | Card title.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `title_summary`      | boolean | `false`  | Sum up the free points of all shown sites in a chip at the end of the title row. A tap on it opens the history of all shown sites together, one timeline per site.                                                                                                                                                                                                                                                                      |
| `collapsed`          | boolean | `false`  | Start every site folded to its header and a summary per plug type.                                                                                                                                                                                                                                                                                                                                                                      |
| `trend`              | boolean | `true`   | Show the bar chart of free points in the site header.                                                                                                                                                                                                                                                                                                                                                                                   |
| `trend_hours`        | number  | `24`     | Period of the bar chart and of the history read for the occupied-since times, 1 to 168 hours.                                                                                                                                                                                                                                                                                                                                           |
| `free_soon`          | boolean | `false`  | Estimate when busy points free up: from the history, how long charging at the site usually takes (the median of at least three finished sessions in the last 7 days; the card then reads a week of history, whatever `trend_hours` says), shown as "free in about 25 min" at a busy point and, when none is free, in the site's header. Only an estimate: a car may stay much longer.                                                   |
| `just_freed_minutes` | number  | `5`      | For this many minutes a point that was occupied and became free shows in green how long it has been free ("for 2 mins"): it may still be warm and charge slower, or the next car may already be waiting. `0` turns it off.                                                                                                                                                                                                              |
| `map_provider`       | string  | `google` | Maps app the address opens: `google`, `apple` or `waze`.                                                                                                                                                                                                                                                                                                                                                                                |
| `distance_from`      | string  |          | Entity to measure each site's distance from: a zone (`zone.home`), a person or a device tracker such as your car. Straight-line distance, in miles when Home Assistant uses imperial units.                                                                                                                                                                                                                                             |
| `sort_by_distance`   | boolean | `false`  | Nearest site first. Needs `distance_from`; sites without a position go last.                                                                                                                                                                                                                                                                                                                                                            |
| `range_entity`       | string  |          | The car's range sensor, e.g. `sensor.my_car_range` (km or mi). Sites farther away than the range in a straight line are greyed out and say "out of range". Needs `distance_from`.                                                                                                                                                                                                                                                       |
| `only_free`          | boolean | `false`  | Hide sites without a free point from the list. The title's count and the history of all sites still cover them, and a line below the sites says how many are hidden, with a link to show them for now.                                                                                                                                                                                                                                  |
| `plugs`              | list    |          | Only points with one of these plugs: `Type 2`, `CCS`, `CHAdeMO`, `Type 1`, `CCS1`, `Tesla`, `Schuko`, `Type J`. A point without data right now stays and says "No data".                                                                                                                                                                                                                                                                |
| `min_power`          | number  |          | Only points with a connector of at least this power in kW. With `plugs`, it must be the same connector. A point without data right now stays, as with `plugs`.                                                                                                                                                                                                                                                                          |
| `navigate`           | boolean | `true`   | Show the "Navigate" link at sites with a free point. It opens the maps app from `map_provider`.                                                                                                                                                                                                                                                                                                                                         |
| `layout`             | string  | `list`   | `tile` shows one compact tile per site instead of the list; a tap opens the history. Tiles ignore `collapsed`, `trend`, `trend_hours`, `navigate` and `map_provider`. `compact` shows one row per site with its name, the bars and the free count, and a tap opens the history; it ignores `collapsed`, `navigate`, `map_provider` and `free_soon`.                                                                                     |
| `tap_action`         | action  |          | Home Assistant's [action](https://www.home-assistant.io/dashboards/actions/) on a tap on a point or tile, e.g. `navigate` or `url`. Without it a point opens its details and a tile the history.                                                                                                                                                                                                                                        |
| `hold_action`        | action  |          | Home Assistant's action on holding a point or tile for half a second.                                                                                                                                                                                                                                                                                                                                                                   |
| `names`              | map     |          | Own site names, keyed by the site's address as the card shows it under the site name.                                                                                                                                                                                                                                                                                                                                                   |
| `spaces`             | map     |          | Parking spaces of a site, keyed like `names`, where several plugs share one, e.g. a charger with CCS, CHAdeMO and Type 2 for two cars. The site's count then goes up to its spaces and never shows more points free than cars still fit: with two spaces and two cars charging it says "0 of 2 free", even if a third plug is free. The bars, the history and its stats count the same way; the plugs themselves keep their own status. |
| `labels`             | map     |          | Own names for single points, keyed by entity ID. The plug type and power move to the second line.                                                                                                                                                                                                                                                                                                                                       |

The bar chart and the occupied-since times read the recorder history, which is on by default. Without it the card still works, without the chart, and the times start again after a restart.

### Badge

Add it under **Badges → By badge → ChargeSpot Badge**, or in YAML:

```yaml
badges:
  - type: custom:chargespot-badge
    entity: sensor.alexanderplatz_berlin
```

| Name                | Type    | Default | Description                                                                                                                                                            |
| ------------------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entity`            | string  |         | Any charging point of the site; the badge counts all. **Required** without `nearest_free_from`.                                                                        |
| `nearest_free_from` | string  |         | A zone, person or device tracker: the badge shows the nearest site with a free point, with its distance, instead of a fixed site, and "none free" while there is none. |
| `name`              | string  |         | Own name instead of the site name.                                                                                                                                     |
| `show_name`         | boolean | `true`  | Show the name above the count.                                                                                                                                         |
| `spaces`            | number  |         | Parking spaces of the site where several plugs share one, as the card's `spaces`: the count goes up to them. Not with `nearest_free_from`.                             |

<!-- ha-marketplace:exclude-start -->

## Development

<details>
<summary>To contribute to the development, you'll need to set up a build environment.</summary>

1.  **Clone the repository:**

    ```bash
    git clone https://github.com/timmaurice/lovelace-chargespot-card.git
    cd lovelace-chargespot-card
    ```

2.  **Install dependencies:**

    ```bash
    npm install
    ```

3.  **Build the card:**

    ```bash
    npm run build
    ```

A pre-commit hook (Husky) checks formatting and lint; `npm test` runs the unit tests.

### Local Testing with Docker

To test your compiled card locally without modifying your production Home Assistant setup:

1. Build the card with `npm run build` or keep it auto-compiling using `npm run watch`.
2. Run `npm run docker:start` to spin up a local Home Assistant container.
3. Access Home Assistant at [http://localhost:8144](http://localhost:8144) and complete the onboarding process.
4. Navigate to **Settings** -> **Dashboards** -> **⋮** (top right) -> **Resources**.
5. Add the url `/local/chargespot-card/chargespot-card.js` with the Resource Type `JavaScript Module`.
6. Install the chargecloud integration and add a few EVSE IDs so you have charging points to test with.
7. Add the custom card in your local dashboard to verify your changes!

When you're done, you can clean up the environment by running `npm run docker:stop`. Note that your configuration will persist in the `test/ha-config` folder.

### End-to-end tests

The Playwright suite runs from a fresh clone with one command (Docker and Node required):

```bash
npm ci && npx playwright install chromium && npm run test:e2e
```

It uses its own Home Assistant (`docker-compose.e2e.yml`, port 8145), so the manual test instance stays as it is. Global setup builds the card, onboards Home Assistant through the API (user `admin` / `password`), registers the bundle as a Lovelace resource and adds a small stand-in chargecloud integration (`test/e2e/ha-fixture`) with five charging points in Berlin, so no network access is needed. CI runs the same thing in `.github/workflows/e2e.yml`.

### Screenshots

```bash
npm run screenshots
```

Takes the pictures at the top of this README, light and dark (`images/`, the dark ones end in `-dark.png`), from a demo Home Assistant of its own (`docker-compose.demo.yml`, port 8146): the stand-in integration shows invented sites in Berlin (`test/demo/points.json`), and `test/demo/history.py` writes a week of made-up charging into its recorder, so bars, dialog and typical week are full. No real charging data ends up in the pictures. Log in to it at http://localhost:8146 with `admin` / `password`; the demo dashboard is `/e2e-demo/0` to `/e2e-demo/3`.

</details>

<!-- ha-marketplace:exclude-end -->

---

For further assistance or to [report issues](https://github.com/timmaurice/lovelace-chargespot-card/issues), please visit the [GitHub repository](https://github.com/timmaurice/lovelace-chargespot-card).

## ☕ Support My Work

[<img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="30" />](https://www.buymeacoffee.com/timmaurice)
