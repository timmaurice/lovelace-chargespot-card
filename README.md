# ChargeSpot Card

A Lovelace card that shows the live availability of public EV charging stations in Home Assistant.

Charging points are grouped by the site they stand at. Each site shows how many points are free, and each point shows its plugs, its maximum power and its status. Tapping a point opens its more-info dialog.

## Supported integrations

| Integration                                                                              | Status    |
| ---------------------------------------------------------------------------------------- | --------- |
| [chargecloud](https://github.com/functionpointer/home-assistant-chargecloud-integration) | Supported |

Other providers can follow: the card reads an OCPI-style status (`AVAILABLE`, `CHARGING`, `OUTOFORDER`, …) and an optional `connectors` attribute.

## Installation

### Home Assistant Marketplace

1. Open the Home Assistant Marketplace and search for **ChargeSpot Card**.
2. Install it and reload the browser.

### Manual

1. Download `chargespot-card.js` from the [latest release](https://github.com/timmaurice/lovelace-chargespot-card/releases).
2. Copy it to `config/www/`.
3. Add `/local/chargespot-card.js` as a JavaScript module under **Settings → Dashboards → Resources**.

## Configuration

The card has a visual editor. In YAML:

```yaml
type: custom:chargespot-card
title: Charging stations
entities:
  - sensor.alexanderplatz
  - sensor.alexanderplatz_2
```

| Option     | Type   | Required | Description                         |
| ---------- | ------ | -------- | ----------------------------------- |
| `entities` | list   | yes      | The charging point sensors to show. |
| `title`    | string | no       | Card title.                         |

## Development

```bash
npm install
npm test
npm run build
```

`npm run docker:start` starts a Home Assistant test instance on port 8144 with `dist/` mounted at `/local/chargespot-card/`.
