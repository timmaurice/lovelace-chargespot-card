import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  availability,
  ChargeSpotCard,
  changedSince,
  cleanSiteName,
  distanceKm,
  evseId,
  formatDistance,
  formatDuration,
  freeTimeline,
  groupStations,
  mapUrl,
  type Station,
  slotAverages,
  splitEvseId,
  summarizeKinds,
  maxPowerKw,
} from '../src/chargespot-card';
import { applySites, ChargeSpotCardEditor, knownSites, orderBySites, pickedSites } from '../src/editor';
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
    'zone.home': point('zone.home', 'zoning', { latitude: 52.52, longitude: 13.41 }),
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
    expect(availability('UNKNOWN')).toBe('unknown');
    expect(availability('unavailable')).toBe('no_data');
    expect(availability('unknown')).toBe('no_data');
    expect(availability(undefined)).toBe('no_data');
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

describe('distance', () => {
  it('measures the straight line between two positions', () => {
    // 0.01° of longitude at 52.52° north.
    expect(distanceKm({ latitude: 52.52, longitude: 13.4 }, { latitude: 52.52, longitude: 13.41 })).toBeCloseTo(
      0.677,
      2,
    );
  });

  it('formats metres below 1 km, one decimal below 10 and miles for imperial units', () => {
    expect(formatDistance(0.354, 'en')).toBe('350 m');
    expect(formatDistance(0.001, 'en')).toBe('10 m');
    expect(formatDistance(0.996, 'en')).toBe('1 km');
    expect(formatDistance(4.24, 'en')).toBe('4.2 km');
    expect(formatDistance(12.4, 'en')).toBe('12 km');
    expect(formatDistance(16.09, 'en', true)).toBe('10 mi');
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

  it('takes an own name by the site address only, else the device name set in Home Assistant', () => {
    expect(groupStations(hass, ['sensor.c'])[0].name).toBe('Bahnhof');
    expect(groupStations(hass, ['sensor.c'], { 'Europaplatz 1, Berlin': 'Berlin Hbf' })[0].name).toBe('Berlin Hbf');
    expect(groupStations(hass, ['sensor.c'], { Bahnhof: 'Berlin Hbf' })[0].name).toBe('Bahnhof');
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

describe('summarizeKinds', () => {
  it('counts free points per plug type and power, in order of appearance', () => {
    const points = ['sensor.a', 'sensor.b', 'sensor.e', 'sensor.missing'].map((entityId) => ({
      entityId,
      stateObj: hass.states[entityId],
    }));
    hass.states['sensor.e'] = point('sensor.e', 'AVAILABLE', {
      connectors: [{ standard: 'IEC_62196_T2', power_type: 'AC_3_PHASE', max_power: 22 }],
    });
    points[2].stateObj = hass.states['sensor.e'];
    expect(summarizeKinds(points, 'de').map((k) => [k.label, k.power, k.free, k.total])).toEqual([
      ['Type 2', '22 kW AC', 2, 2],
      ['CCS · CHAdeMO', '150 kW DC', 0, 1],
    ]);
    delete hass.states['sensor.e'];
  });
});

describe('slotAverages', () => {
  it('weighs each count by how long it lasted and leaves slots before the history empty', () => {
    // 4 slots of 10: nothing in the first, 2 free in the second, 2 then 0 half and half in the third.
    const steps: [number, number][] = [
      [10, 2],
      [25, 0],
      [40, 0],
    ];
    expect(slotAverages(steps, 0, 40, 4)).toEqual([undefined, 2, 1, 0]);
  });
});

describe('changedSince', () => {
  const at = (hoursAgo: number) => (now - hoursAgo * hour) / 1000;

  it('finds the change across a restart gap and a repeated row', () => {
    const entries = [
      { s: 'AVAILABLE', lu: at(24) },
      { s: 'CHARGING', lu: at(6) },
      { s: 'unavailable', lu: at(1) },
      { s: 'CHARGING', lu: at(0.9) },
    ];
    expect(changedSince(entries, 'occupied')).toEqual({ since: now - 6 * hour, atLeast: false });
  });

  it('marks a state older than the history as a lower bound', () => {
    expect(changedSince([{ s: 'CHARGING', lu: at(24) }], 'occupied')).toEqual({
      since: now - 24 * hour,
      atLeast: true,
    });
  });

  it('gives nothing when the newest row is another state, i.e. the change is newer than the fetch', () => {
    expect(changedSince([{ s: 'AVAILABLE', lu: at(2) }], 'occupied')).toBeUndefined();
    expect(changedSince(undefined, 'occupied')).toBeUndefined();
  });
});

describe('splitEvseId', () => {
  it('splits off the last part after * or -', () => {
    expect(splitEvseId('DE*TNK*E00136*02')).toEqual(['DE*TNK*E00136*', '02']);
    expect(splitEvseId('DE-GFX-EACE0705960-1')).toEqual(['DE-GFX-EACE0705960-', '1']);
    expect(splitEvseId('ABC123')).toEqual(['', 'ABC123']);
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
  it('sorts the points of a site by EVSE ID, whatever order they were picked in', () => {
    const [site] = groupStations(hass, ['sensor.b', 'sensor.a']);
    expect(site.points.map((p) => p.entityId)).toEqual(['sensor.a', 'sensor.b']);
  });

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
    expect([...root.querySelectorAll('.evse-id strong')].map((s) => s.textContent)).toContain('02');
    const link = root.querySelector<HTMLAnchorElement>('a.address')!;
    expect(link.textContent).toBe('Alexanderplatz 1, 10178 Berlin');
    expect(link.target).toBe('_blank');
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    expect(root.querySelectorAll('.station')).toHaveLength(1);
  });

  it('counts occupied-since from the history, not from last_changed', async () => {
    const root = await render({ entities: ['sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    expect(root.querySelector('.since')?.textContent).toBe('seit 6 Std.');
  });

  it('shows plugs and power on one line, or an own label first with the plugs on the second line', async () => {
    const plain = await render({ entities: ['sensor.a'] });
    expect(plain.querySelector('.point .plugs')?.textContent).toBe('Type 2 · 22 kW AC');
    expect(plain.querySelectorAll('.point .info > span')).toHaveLength(2);
    const root = await render({ entities: ['sensor.a'], labels: { 'sensor.a': 'Left' } });
    expect(root.querySelector('.point .plugs')?.textContent).toBe('Left');
    expect(root.querySelector('.point .power')?.textContent).toBe('Type 2 · 22 kW AC');
  });

  it('says "no data" when the integration has no answer', async () => {
    hass.states['sensor.d'] = point('sensor.d', 'unavailable');
    const root = await render({ entities: ['sensor.d'] });
    expect(root.querySelector('.status')?.textContent).toBe('Keine Daten');
    expect(root.querySelector('.status')?.classList.contains('no_data')).toBe(true);
    delete hass.states['sensor.d'];
  });

  // Slot edges follow Date.now(); pin it to the fixtures' clock so a few ms of test time do not shift them.
  const pinClock = () => vi.useFakeTimers({ toFake: ['Date'], now });
  afterEach(() => vi.useRealTimers());

  const bars = (root: ShadowRoot) =>
    [...root.querySelectorAll('svg.trend rect')].map((r) => [r.getAttribute('class'), r.getAttribute('height')]);

  it('draws 24 bars of the average free count from the recorder history', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    // Both free until 6 h ago, then one: full bars, then half bars, all green (more than a third free).
    expect(bars(root)).toEqual([...Array(18).fill(['available', '20']), ...Array(6).fill(['available', '11'])]);
    expect(root.querySelector('svg.trend rect:last-child title')?.textContent).toMatch(/im Schnitt 1 von 2 frei$/);

    // A single point that is busy is "none free": red.
    const single = await render({ entities: ['sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (single.host as ChargeSpotCard).updateComplete;
    expect(bars(single).slice(-6)).toEqual(Array(6).fill(['out_of_order', '2']));
  });

  it('spreads the bars over the configured period and can hide them', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b'], trend_hours: 48 });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    // The history reaches back 24 of the 48 hours: the older half has no bars.
    expect(bars(root)).toHaveLength(12);
    expect(root.querySelector('svg.trend rect')?.getAttribute('x')).toBe('12.15');

    const hidden = await render({ entities: ['sensor.a', 'sensor.b'], trend: false });
    await new Promise((resolve) => setTimeout(resolve));
    await (hidden.host as ChargeSpotCard).updateComplete;
    expect(hidden.querySelector('svg.trend')).toBeNull();
  });

  it('folds and unfolds a site on a header tap, starting folded when configured', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'], collapsed: true });
    const header = root.querySelector<HTMLButtonElement>('.header')!;
    expect(root.querySelectorAll('.point')).toHaveLength(0);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect([...root.querySelectorAll('.kind')].map((k) => k.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Type 2 · 22 kW AC 1 von 1 frei',
      'CCS · CHAdeMO · 150 kW DC 0 von 1 frei',
    ]);
    const single = await render({ entities: ['sensor.c'], collapsed: true });
    expect(single.querySelector('.kind .status')).toBeNull();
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

  it('suggests itself in the picker with the whole site of a chargecloud sensor, as the stub builds it', () => {
    const suggestion = ChargeSpotCard.getEntitySuggestion(hass, 'sensor.b');
    expect(suggestion).toEqual({ config: { type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b'] } });
    expect(suggestion?.config).toMatchObject(ChargeSpotCard.getStubConfig(hass, 'sensor.b'));
    expect(ChargeSpotCard.getEntitySuggestion(hass, 'sensor.other')).toBeNull();
    expect(ChargeSpotCard.getEntitySuggestion(hass, 'zone.home')).toBeNull();
  });

  it('shows the distance from the chosen entity and puts the nearest site first', async () => {
    const config = { entities: ['sensor.a', 'sensor.c'], distance_from: 'zone.home' };
    const names = (root: ShadowRoot) => [...root.querySelectorAll('.header .name')].map((n) => n.textContent);
    // Alexanderplatz has no position, so it keeps its place unsorted and goes last when sorted.
    expect(names(await render(config))).toEqual(['Alexanderplatz Berlin', 'Bahnhof']);
    const root = await render({ ...config, sort_by_distance: true });
    expect(names(root)).toEqual(['Bahnhof', 'Alexanderplatz Berlin']);
    expect([...root.querySelectorAll('.distance')].map((d) => d.textContent)).toEqual(['2,8 km']);
  });

  it('highlights a point and its site count only when their status changes live', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'] });
    const card = root.host as ChargeSpotCard;
    const changed = () => [...root.querySelectorAll('.changed')].map((e) => e.className.split(' ')[0]);
    expect(changed()).toEqual([]);
    card.hass = { ...hass, states: { ...hass.states, 'sensor.b': { ...hass.states['sensor.b'], state: 'AVAILABLE' } } };
    await card.updateComplete;
    expect(changed()).toEqual(['summary', 'point']);
    const points = root.querySelectorAll('.point');
    expect(points[0].classList.contains('changed')).toBe(false);
    expect(points[1].getAttribute('style')).toContain('--cs-available');
    // The card drops the class by itself after two seconds, so the next change animates again.
    await new Promise((r) => setTimeout(r, 2100));
    await card.updateComplete;
    expect(changed()).toEqual([]);
  });

  it('hides sites without a free point, and says so when none is left', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.c', 'sensor.missing'], only_free: true });
    const text = root.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Alexanderplatz Berlin');
    expect(text).not.toContain('Bahnhof');
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    const none = await render({ entities: ['sensor.c'], only_free: true });
    expect(none.textContent).toContain('Gerade hat kein Standort einen freien Ladepunkt.');
  });

  it('sizes itself for masonry by sites and the points it shows', () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b', 'sensor.c'] });
    expect(card.getCardSize()).toBe(4);
    card.hass = hass;
    // Title, Alexanderplatz header and two points, Europaplatz header and one point.
    expect(card.getCardSize()).toBe(6);
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b', 'sensor.c'], collapsed: true });
    expect(card.getCardSize()).toBe(5);
  });

  it('keeps the newest history when an older answer comes back last', async () => {
    const answers: ((h: object) => void)[] = [];
    const slow = { ...hass, callWS: <T>() => new Promise<T>((r) => answers.push(r as (h: object) => void)) };
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a'] });
    card.hass = slow;
    document.body.append(card);
    await card.updateComplete;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b'] });
    await card.updateComplete;
    expect(answers).toHaveLength(2);
    answers[1]({ 'sensor.b': [] });
    answers[0]({ 'sensor.a': [] });
    await new Promise((r) => setTimeout(r));
    expect(Object.keys((card as unknown as { _history: object })._history)).toEqual(['sensor.b']);
    card.remove();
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

  const site = 'Alexanderplatz 1, 10178 Berlin';

  function editorFor(entities: string[]) {
    const editor = new ChargeSpotCardEditor();
    editor.hass = hass;
    editor.setConfig({ type: 'custom:chargespot-card', entities });
    let config: unknown;
    editor.addEventListener('config-changed', (e) => (config = (e as CustomEvent).detail.config));
    return { editor: editor as unknown as Record<string, (...args: unknown[]) => void>, config: () => config };
  }

  function change(entities: string[], value: Record<string, unknown>): unknown {
    const { editor, config } = editorFor(entities);
    editor._update(value);
    return config();
  }

  it('drops an empty title and default trend settings, and keeps the entity list', () => {
    expect(change([], { title: '', trend: true, trend_hours: 24 })).toEqual({
      type: 'custom:chargespot-card',
      entities: [],
    });
    expect(change([], { trend: false, trend_hours: 48 })).toEqual({
      type: 'custom:chargespot-card',
      entities: [],
      trend: false,
      trend_hours: 48,
    });
  });

  it('lists every chargecloud site with its points', () => {
    expect(knownSites(hass).map((s) => [s.key, s.points.map((p) => p.entityId)])).toEqual([
      [site, ['sensor.a', 'sensor.b']],
    ]);
  });

  it('adds all points of a ticked site and removes them again, keeping hand-picked points', () => {
    const sites = knownSites(hass);
    expect(applySites(['sensor.c'], sites, [], [site])).toEqual(['sensor.c', 'sensor.a', 'sensor.b']);
    expect(applySites(['sensor.c', 'sensor.a', 'sensor.b'], sites, [site], [])).toEqual(['sensor.c']);
    const { editor, config } = editorFor(['sensor.c']);
    editor._toggleSite(sites, sites[0], true);
    expect(config()).toEqual({ type: 'custom:chargespot-card', entities: ['sensor.c', 'sensor.a', 'sensor.b'] });
  });

  it('reorders the entity list by dragged sites, keeping the points of a site together', () => {
    const fake = (key: string, ...ids: string[]) =>
      ({ key, name: key, points: ids.map((entityId) => ({ entityId })) }) as unknown as Station;
    const north = fake('north', 'sensor.n1', 'sensor.n2');
    const south = fake('south', 'sensor.s1');
    const entities = ['sensor.n2', 'sensor.s1', 'sensor.n1', 'sensor.loose'];
    expect(pickedSites([south, north], entities).map((s) => s.key)).toEqual(['north', 'south']);
    expect(orderBySites(entities, [south, north])).toEqual(['sensor.s1', 'sensor.n2', 'sensor.n1', 'sensor.loose']);
  });

  it('keys a site name by the site, so two sites with the same name stay apart, and drops it when cleared', () => {
    const [alex] = knownSites(hass);
    const { editor, config } = editorFor(['sensor.a']);
    editor._rename(alex, 'Office');
    expect(config()).toMatchObject({ names: { [site]: 'Office' } });
    expect(groupStations(hass, ['sensor.a'], { [site]: 'Office' })[0].name).toBe('Office');
    editor._rename(alex, '');
    expect(config()).not.toHaveProperty('names');
  });

  it('writes point labels per site and drops cleared ones without touching other sites', () => {
    const [alex] = knownSites(hass);
    const { editor, config } = editorFor(['sensor.a', 'sensor.b', 'sensor.c']);
    editor._update({ labels: { 'sensor.a': 'Old', 'sensor.c': 'Elsewhere' } });
    editor._relabel(alex, { 'sensor.a': '', 'sensor.b': 'Right' });
    expect(config()).toMatchObject({ labels: { 'sensor.b': 'Right', 'sensor.c': 'Elsewhere' } });
    expect((config() as { labels: object }).labels).not.toHaveProperty('sensor.a');
  });
});
