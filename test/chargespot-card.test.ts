import { describe, expect, it } from 'vitest';
import {
  availability,
  ChargeSpotCard,
  cleanSiteName,
  evseId,
  formatDuration,
  freeTimeline,
  groupStations,
  mapUrl,
  maxPowerKw,
} from '../src/chargespot-card';
import { ChargeSpotCardEditor } from '../src/editor';
import type { HassEntity, HomeAssistant } from '../src/types';

const site = { address: 'Alexanderplatz 1', postal_code: '10178', city: 'Berlin' };

function point(entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity {
  return { entity_id, state, attributes, last_changed: '', last_updated: '' };
}

const now = Date.now();
const hour = 3_600_000;
// The recorder's answer for the last 24 h: sensor.a free all day, sensor.b free until 6 h ago.
const history = {
  'sensor.a': [{ s: 'AVAILABLE', lu: (now - 24 * hour) / 1000 }],
  'sensor.b': [
    { s: 'AVAILABLE', lu: (now - 24 * hour) / 1000 },
    { s: 'CHARGING', lu: (now - 6 * hour) / 1000 },
  ],
};

const hass: HomeAssistant = {
  language: 'de',
  callWS: async <T>() => history as T,
  states: {
    'sensor.a': point('sensor.a', 'AVAILABLE', {
      ...site,
      connectors: [{ standard: 'IEC_62196_T2', power_type: 'AC_3_PHASE', max_power: 22 }],
    }),
    'sensor.b': point('sensor.b', 'CHARGING', {
      ...site,
      connectors: [
        { standard: 'IEC_62196_T2_COMBO', power_type: 'DC', max_power: 150 },
        { standard: 'CHADEMO', power_type: 'DC', max_power: 50 },
      ],
    }),
    'sensor.c': point('sensor.c', 'OUTOFORDER', {
      address: 'Europaplatz 1',
      city: 'Berlin',
      evse_id: 'DE*XYZ*E9*1',
      friendly_name: '[LIS-K] Bahnhof',
      latitude: 52.525,
      longitude: 13.369,
    }),
    'sensor.other': point('sensor.other', '3'),
  },
  entities: {
    'sensor.a': { entity_id: 'sensor.a', device_id: 'd1', platform: 'chargecloud' },
    'sensor.b': { entity_id: 'sensor.b', device_id: 'd2', platform: 'chargecloud' },
    'sensor.other': { entity_id: 'sensor.other', platform: 'tankerkoenig' },
  },
  devices: {
    d1: {
      id: 'd1',
      name: 'Alexanderplatz',
      name_by_user: 'Alexanderplatz Berlin',
      identifiers: [['chargecloud', 'DE*BER*E0001*01']],
    },
    d2: { id: 'd2', name: 'Alexanderplatz', identifiers: [['chargecloud', 'DE*BER*E0001*02']] },
  },
};

hass.states['sensor.b'].last_changed = new Date(Date.now() - 3 * 3_600_000).toISOString();

async function render(config: Record<string, unknown>): Promise<ShadowRoot> {
  const card = document.createElement('chargespot-card') as ChargeSpotCard;
  card.setConfig({ type: 'custom:chargespot-card', entities: [], ...config });
  card.hass = hass;
  document.body.append(card);
  await card.updateComplete;
  return card.shadowRoot!;
}

describe('availability', () => {
  it('maps OCPI states and falls back to unknown', () => {
    expect(availability('AVAILABLE')).toBe('available');
    expect(availability('charging')).toBe('occupied');
    expect(availability('INOPERATIVE')).toBe('out_of_order');
    expect(availability('unavailable')).toBe('unknown');
    expect(availability(undefined)).toBe('unknown');
  });
});

describe('maxPowerKw', () => {
  it('takes the strongest connector', () => {
    expect(maxPowerKw([{ max_power: 22 }, { max_power: 11 }])).toBe(22);
    expect(maxPowerKw([{}])).toBeUndefined();
  });
});

describe('formatDuration', () => {
  it('shows the two largest units', () => {
    const min = 60_000;
    expect(formatDuration(20_000, 'en')).toBe('< 1 min');
    expect(formatDuration(23 * min, 'en')).toBe('23 min');
    expect(formatDuration(125 * min, 'en')).toBe('2 hr 5 min');
    expect(formatDuration(120 * min, 'en')).toBe('2 hr');
    expect(formatDuration((26 * 60 + 10) * min, 'en')).toBe('1 day 2 hr');
  });
});

describe('freeTimeline', () => {
  it('counts the free points at every change and holds the last count until the end', () => {
    const start = now - 24 * hour;
    expect(freeTimeline(history, ['sensor.a', 'sensor.b'], start, now)).toEqual([
      [start, 2],
      [now - 6 * hour, 1],
      [now, 1],
    ]);
    expect(freeTimeline({}, ['sensor.a'], start, now)).toEqual([]);
  });
});

describe('site names and map links', () => {
  it('tidies provider names', () => {
    expect(cleanSiteName('[LIS-K] Auerstraße 23')).toBe('Auerstraße 23');
    expect(cleanSiteName('Breda |Backer en Ruebweg 2')).toBe('Breda · Backer en Ruebweg 2');
    expect(cleanSiteName('[X]')).toBe('[X]');
  });

  it('takes a configured name by raw or tidied name, but leaves a name set in Home Assistant alone', () => {
    expect(groupStations(hass, ['sensor.c'])[0].name).toBe('Bahnhof');
    expect(groupStations(hass, ['sensor.c'], { '[LIS-K] Bahnhof': 'Berlin Hbf' })[0].name).toBe('Berlin Hbf');
    expect(groupStations(hass, ['sensor.c'], { Bahnhof: 'Berlin Hbf' })[0].name).toBe('Berlin Hbf');
    expect(groupStations(hass, ['sensor.a'])[0].name).toBe('Alexanderplatz Berlin');
  });

  it('links to the coordinates, or the address when there are none', () => {
    const [withPos] = groupStations(hass, ['sensor.c']);
    const [withoutPos] = groupStations(hass, ['sensor.a']);
    expect(mapUrl(withPos)).toBe('https://www.google.com/maps/search/?api=1&query=52.525,13.369');
    expect(mapUrl(withPos, 'apple')).toBe('https://maps.apple.com/?q=Bahnhof&ll=52.525,13.369');
    expect(mapUrl(withPos, 'waze')).toBe('https://waze.com/ul?ll=52.525,13.369&navigate=yes');
    expect(mapUrl(withoutPos)).toBe(
      'https://www.google.com/maps/search/?api=1&query=Alexanderplatz%201%2C%2010178%20Berlin',
    );
  });
});

describe('evseId', () => {
  it('reads the chargecloud device identifier, or an evse_id attribute', () => {
    expect(evseId(hass, 'sensor.a', hass.states['sensor.a'])).toBe('DE*BER*E0001*01');
    expect(evseId(hass, 'sensor.c', hass.states['sensor.c'])).toBe('DE*XYZ*E9*1');
    expect(evseId(hass, 'sensor.other', hass.states['sensor.other'])).toBeUndefined();
  });
});

describe('groupStations', () => {
  it('groups points by address, keeps order and names the site after its device', () => {
    const stations = groupStations(hass, ['sensor.a', 'sensor.c', 'sensor.b', 'sensor.missing']);
    expect(stations.map((s) => [s.name, s.points.length])).toEqual([
      ['Alexanderplatz Berlin', 2],
      ['Bahnhof', 1],
      ['sensor.missing', 1],
    ]);
    expect(stations[0].address).toBe('Alexanderplatz 1, 10178 Berlin');
  });
});

describe('ChargeSpotCard', () => {
  it('rejects a config without an entity list', () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    expect(() => card.setConfig({ type: 'custom:chargespot-card' } as never)).toThrow();
  });

  it('renders the free count, plugs, power and status', async () => {
    const root = await render({ title: 'Laden', entities: ['sensor.a', 'sensor.b', 'sensor.missing'] });
    const text = root.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('1 von 2 frei');
    expect(text).toContain('Type 2');
    expect(text).toContain('22 kW AC');
    expect(text).toContain('CCS · CHAdeMO');
    expect(text).toContain('150 kW DC');
    expect(text).toContain('Belegt');
    expect(text).toMatch(/seit \d+ Std\./);
    expect(text).toContain('DE*BER*E0001*02');
    const link = root.querySelector<HTMLAnchorElement>('a.address')!;
    expect(link.textContent).toBe('Alexanderplatz 1, 10178 Berlin');
    expect(link.target).toBe('_blank');
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    expect(root.querySelectorAll('.station')).toHaveLength(1);
  });

  it('draws the free-count trend from the recorder history', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    expect(root.querySelector('svg.trend path.line')?.getAttribute('d')).toMatch(
      /^M0\.00 2\.00H75\.00V11\.00H100\.00V11\.00$/,
    );
  });

  it('folds and unfolds a site on a header tap, starting folded when configured', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'], collapsed: true });
    const header = root.querySelector<HTMLButtonElement>('.header')!;
    expect(root.querySelectorAll('.point')).toHaveLength(0);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(root.textContent).toContain('1 von 2 frei');
    header.click();
    await (root.host as ChargeSpotCard).updateComplete;
    expect(root.querySelectorAll('.point')).toHaveLength(2);
    header.click();
    await (root.host as ChargeSpotCard).updateComplete;
    expect(root.querySelectorAll('.point')).toHaveLength(0);
  });

  it('opens more-info for a clicked point', async () => {
    const root = await render({ entities: ['sensor.a'] });
    let opened: string | undefined;
    root.host.addEventListener('hass-more-info', (e) => (opened = (e as CustomEvent).detail.entityId));
    root.querySelector<HTMLButtonElement>('.point')!.click();
    expect(opened).toBe('sensor.a');
  });

  it('stubs a new card with every chargecloud sensor', () => {
    expect(ChargeSpotCard.getStubConfig(hass)).toEqual({ entities: ['sensor.a', 'sensor.b'] });
    expect(ChargeSpotCard.getStubConfig()).toEqual({ entities: [] });
  });

  it('registers itself in the card picker', () => {
    expect(window.customCards?.some((c) => c.type === 'chargespot-card')).toBe(true);
  });
});

describe('ChargeSpotCardEditor', () => {
  it('labels the maps apps from the translations', async () => {
    const editor = new ChargeSpotCardEditor();
    editor.hass = hass;
    editor.setConfig({ type: 'custom:chargespot-card', entities: [] });
    document.body.append(editor);
    await editor.updateComplete;
    const form = editor.shadowRoot!.querySelector('ha-form') as unknown as {
      schema: { name: string; selector: { select?: { options: { label: string }[] } } }[];
    };
    const options = form.schema.find((s) => s.name === 'map_provider')!.selector.select!.options;
    expect(options.map((o) => o.label)).toEqual(['Google Maps', 'Apple Maps', 'Waze']);
  });

  it('drops an empty title and keeps the entity list', () => {
    const editor = new ChargeSpotCardEditor();
    let config: unknown;
    editor.addEventListener('config-changed', (e) => (config = (e as CustomEvent).detail.config));
    (editor as unknown as { _valueChanged(e: unknown): void })._valueChanged({
      detail: { value: { type: 'custom:chargespot-card', title: '' } },
    });
    expect(config).toEqual({ type: 'custom:chargespot-card', entities: [] });
  });
});
