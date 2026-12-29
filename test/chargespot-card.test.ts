import { afterEach, describe, expect, it, vi } from 'vitest';
import { render as draw, type LitElement } from 'lit';
import { ChargeSpotCard } from '../src/chargespot-card';
import {
  availability,
  changedSince,
  freedAt,
  describePoint,
  cleanSiteName,
  distinctTitles,
  distanceKm,
  evseId,
  freeCount,
  formatDistance,
  formatClock,
  formatDuration,
  groupLevel,
  groupStations,
  mapUrl,
  navUrl,
  occupiedStats,
  pointMatches,
  statusSegments,
  type Station,
  slotAverages,
  splitEvseId,
  summarizeKinds,
  maxPowerKw,
  supportedSensors,
  knownSites,
  queryHistory,
  appendChanges,
  bridgeRestarts,
  siteSegments,
  weekHours,
  occupations,
  sessions,
  lengthGroups,
  refills,
  hourlyFull,
  bestHours,
  faultShare,
  withoutSharedPrefix,
  median,
  typicalOccupation,
  axisTicks,
  operatorName,
  hassChanged,
  pointState,
  rangeKm,
  stationLevel,
  siteTitle,
} from '../src/utils';
import { applySites, ChargeSpotBadgeEditor, ChargeSpotCardEditor, orderBySites, pickedSites } from '../src/editor';
import { ChargeSpotBadge } from '../src/chargespot-badge';
import { localize } from '../src/localize';
import { renderStats } from '../src/stats';
import { siblings } from '../src/vendors/shared/device';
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
    expect(formatDuration(125 * min, 'en', true)).toBe('2 hr');
    expect(formatDuration((26 * 60 + 10) * min, 'en', true)).toBe('1 day');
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

describe('plug and power filter', () => {
  it('needs one connector with a wanted plug and enough power', () => {
    const [a, b] = [hass.states['sensor.a'], hass.states['sensor.b']];
    expect(pointMatches(a)).toBe(true);
    expect(pointMatches(a, ['CCS'])).toBe(false);
    expect(pointMatches(b, ['CCS'], 100)).toBe(true);
    // CHAdeMO has 50 kW; the 150 kW belong to the CCS connector.
    expect(pointMatches(b, ['CHAdeMO'], 100)).toBe(false);
    expect(pointMatches(b, [], 100)).toBe(true);
  });
});

describe('statusSegments and occupiedStats', () => {
  it('turns history into status spans and sums occupation across a restart gap', () => {
    const at = (h: number) => (h * hour) / 1000;
    const entries = [
      { s: 'AVAILABLE', lu: at(0) },
      { s: 'CHARGING', lu: at(2) },
      { s: 'unavailable', lu: at(3) },
      { s: 'CHARGING', lu: at(3.5) },
      { s: 'AVAILABLE', lu: at(5) },
      { s: 'AVAILABLE', lu: at(6) },
      { s: 'OUTOFORDER', lu: at(8) },
    ];
    const segments = statusSegments(entries, hour, 10 * hour);
    expect(segments.map((s) => [s.from / hour, s.to / hour, s.status])).toEqual([
      [1, 2, 'available'],
      [2, 3, 'occupied'],
      [3, 3.5, 'no_data'],
      [3.5, 5, 'occupied'],
      [5, 8, 'available'],
      [8, 10, 'out_of_order'],
    ]);
    // The share counts only time with data: 2.5 of 8.5 hours.
    expect(occupiedStats(segments)).toEqual({ total: 2.5 * hour, longest: 2.5 * hour, share: 2.5 / 8.5 });
  });
});

describe('siteSegments, weekHours and axisTicks', () => {
  it('is free while one point is, full while all are taken', () => {
    const at = (h: number) => (h * hour) / 1000;
    const history = {
      a: [
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(2) },
      ],
      b: [
        { s: 'CHARGING', lu: at(1) },
        { s: 'AVAILABLE', lu: at(3) },
      ],
    };
    // A point with an unknown status does not count: the share is among the others.
    const silent = { c: [{ s: 'UNKNOWN', lu: at(0) }] };
    expect(siteSegments({ ...history, ...silent }, ['a', 'b', 'c'], 0, 4 * hour)).toEqual(
      siteSegments(history, ['a', 'b'], 0, 4 * hour),
    );
    expect(siteSegments(silent, ['c'], 0, hour)).toEqual([{ from: 0, to: hour, status: 'unknown', free: 0, total: 0 }]);
    const segments = siteSegments(history, ['a', 'b'], 0, 4 * hour);
    expect(segments.map((s) => [s.from / hour, s.to / hour, s.status, s.free, s.total])).toEqual([
      [0, 1, 'available', 1, 1],
      [1, 2, 'available', 1, 2],
      [2, 3, 'occupied', 0, 2],
      [3, 4, 'available', 1, 2],
    ]);
  });

  it('counts free points no higher than cars still fit where the parking spaces are set', () => {
    const at = (h: number) => (h * hour) / 1000;
    // Three plugs, two spaces: one car leaves one plug free, two cars none.
    const history = {
      a: [{ s: 'CHARGING', lu: at(0) }],
      b: [
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(1) },
      ],
      c: [{ s: 'AVAILABLE', lu: at(0) }],
    };
    const segments = siteSegments(history, ['a', 'b', 'c'], 0, 2 * hour, 2);
    expect(segments.map((s) => [s.from / hour, s.status, s.free, s.total])).toEqual([
      [0, 'available', 1, 2],
      [1, 'occupied', 0, 2],
    ]);
  });

  it('folds spans into weekdays and hours and puts ticks on full hours', () => {
    // 1 January 2026 was a Thursday: row 3 with Monday first.
    const t = (h: number, m = 0) => new Date(2026, 0, 1, h, m).getTime();
    // Both of two points free, then none from 10:30, one from 11:00, no data from 12:00.
    const week = weekHours([
      { from: t(10), to: t(10, 30), status: 'available', free: 2, total: 2 },
      { from: t(10, 30), to: t(11), status: 'occupied', free: 0, total: 2 },
      { from: t(11), to: t(12), status: 'available', free: 1, total: 2 },
      { from: t(12), to: t(13), status: 'no_data', free: 0, total: 0 },
    ]);
    const thursday = week[3];
    expect(thursday[10]).toEqual({ free: 0.5, full: 0.5, known: hour });
    expect(thursday[11]).toEqual({ free: 0.5, full: 0, known: hour });
    expect(thursday[12]).toBeUndefined();
    expect(
      week
        .filter((day, d) => d !== 3)
        .flat()
        .every((x) => x === undefined),
    ).toBe(true);
    expect(axisTicks(t(10, 30), t(10, 30) + 24 * hour, 6).map((x) => new Date(x).getHours())).toEqual([12, 18, 0, 6]);
  });
});

describe('slotAverages', () => {
  it('averages the free points and their share per slot, weighted by time; no share without data', () => {
    const segments = [
      { from: 0, to: 2 * hour, status: 'available' as const, free: 2, total: 2 },
      { from: 2 * hour, to: 3 * hour, status: 'available' as const, free: 1, total: 2 },
      { from: 3 * hour, to: 4 * hour, status: 'no_data' as const, free: 0, total: 0 },
    ];
    // The hour without data does not count as "0 free": the second slot had 1 free while it told.
    expect(slotAverages(segments, 0, 4 * hour, 2)).toEqual([
      { free: 2, share: 1 },
      { free: 1, share: 0.5 },
    ]);
    expect(slotAverages(segments, 0, 4 * hour, 4)).toEqual([
      { free: 2, share: 1 },
      { free: 2, share: 1 },
      { free: 1, share: 0.5 },
      { free: 0, share: undefined },
    ]);
    // Before the timeline begins (a point added since) a slot has nothing.
    expect(slotAverages(segments.slice(1), 0, 4 * hour, 2)[0]).toBeUndefined();
  });
});

describe('withoutSharedPrefix', () => {
  it('drops an operator all names share, and keeps names that differ', () => {
    const names = (...list: string[]) => [...withoutSharedPrefix(new Map(list.map((n, i) => [i, n]))).values()];
    expect(names('Berliner Stadtwerke · Alexanderplatz 1', 'Berliner Stadtwerke · Karl-Marx-Allee 34')).toEqual([
      'Alexanderplatz 1',
      'Karl-Marx-Allee 34',
    ]);
    expect(names('Berliner Stadtwerke · Alexanderplatz 1', 'Tesla · Grunerstr. 20')).toEqual([
      'Berliner Stadtwerke · Alexanderplatz 1',
      'Tesla · Grunerstr. 20',
    ]);
    expect(names('Berliner Stadtwerke · Alexanderplatz 1', 'Bahnhof')).toEqual([
      'Berliner Stadtwerke · Alexanderplatz 1',
      'Bahnhof',
    ]);
    expect(names('Berliner Stadtwerke · Alexanderplatz 1')).toEqual(['Berliner Stadtwerke · Alexanderplatz 1']);
  });
});

describe('refills and hourlyFull', () => {
  it('measures how long a freed point stayed free before the next car, not across an outage', () => {
    const at = (min: number) => min * 60;
    expect(
      refills([
        { s: 'CHARGING', lu: at(0) },
        { s: 'AVAILABLE', lu: at(30) },
        { s: 'CHARGING', lu: at(42) },
        { s: 'AVAILABLE', lu: at(80) },
        { s: 'OUTOFORDER', lu: at(90) },
        { s: 'AVAILABLE', lu: at(100) },
        { s: 'CHARGING', lu: at(110) },
      ]),
    ).toEqual([12 * 60_000]);
    expect(refills()).toEqual([]);
  });

  it('weighs how often a site was full per hour by how long each day has data then', () => {
    const day = new Date(2026, 11, 14).getTime();
    const h = (n: number) => day + n * hour;
    const segments = [
      // Monday: full for the 10 minutes it has data at 8; Tuesday: free all hour.
      { from: h(8), to: h(8) + 10 * 60_000, status: 'occupied' as const, free: 0, total: 2 },
      { from: h(24 + 8), to: h(24 + 9), status: 'available' as const, free: 1, total: 2 },
      { from: h(24 + 9), to: h(24 + 10), status: 'occupied' as const, free: 0, total: 2 },
    ];
    const full = hourlyFull(segments);
    expect(full[8]).toBeCloseTo(10 / 70);
    expect([full[9], full[10]]).toEqual([1, undefined]);
  });

  it('counts out of order as a fault, of the time with data: not an outage, nor a station closed for the night', () => {
    const at = (h: number) => (h * hour) / 1000;
    const entries = [
      { s: 'AVAILABLE', lu: at(0) },
      { s: 'CLOSED', lu: at(2) },
      { s: 'OUTOFORDER', lu: at(4) },
      { s: 'unavailable', lu: at(5) },
      { s: 'AVAILABLE', lu: at(6) },
    ];
    expect(faultShare(entries, 0, 8 * hour)).toBe(1 / 7);
    expect(faultShare([], 0, hour)).toBe(0);
    expect(faultShare([{ s: 'unavailable', lu: 0 }], 0, hour)).toBe(0);
  });

  it('finds the emptiest daytime stretch, stopping at an hour without data', () => {
    const shares = (set: Record<number, number>) => Array.from({ length: 24 }, (_, h) => set[h]);
    // Full 80 % at 6 and 7, 10 % from 8 to 10, then 30 %: 8 to 11 o'clock.
    expect(bestHours(shares({ 6: 0.8, 7: 0.8, 8: 0.1, 9: 0.12, 10: 0.1, 11: 0.3, 12: 0.3 }))).toEqual([8, 11]);
    // An hour without data ends the stretch.
    expect(bestHours(shares({ 8: 0.1, 10: 0.1, 11: 0.5 }))).toEqual([8, 9]);
    // Never full, or only night-time data: no best time.
    expect(bestHours(shares({ 8: 0, 9: 0 }))).toBeUndefined();
    expect(bestHours(shares({ 2: 0.5 }))).toBeUndefined();
  });
});

describe('formatClock', () => {
  it('writes days and hours, hours as h:mm, shorter times in the language’s own unit', () => {
    expect(formatClock(5 * hour + 13 * 60_000, 'de')).toBe('5h 13 Min.');
    // From a day on, days and hours: 94 h 32 min reads as 3 days 22 hours.
    expect(formatClock(94 * hour + 32 * 60_000, 'de')).toBe('3 T 22h');
    expect(formatClock(48 * hour, 'en')).toBe('2d');
    expect(formatClock(45 * 60_000, 'en')).toBe('45m');
    expect(formatClock(20_000, 'en')).toBe('< 1 min');
  });
});

describe('sessions', () => {
  it('finds every occupation in the history: finished, going on, or already on at its start', () => {
    const at = (min: number) => min * 60;
    expect(
      sessions([
        { s: 'CHARGING', lu: at(0) },
        { s: 'AVAILABLE', lu: at(10) },
        { s: 'CHARGING', lu: at(20) },
        { s: 'unavailable', lu: at(30) },
        { s: 'CHARGING', lu: at(35) },
        { s: 'AVAILABLE', lu: at(60) },
        { s: 'CHARGING', lu: at(70) },
      ]),
    ).toEqual([
      { from: 0, end: 600_000 },
      { from: 1_200_000, start: 1_200_000, end: 3_600_000 },
      { from: 4_200_000, start: 4_200_000 },
    ]);
    expect(sessions()).toEqual([]);
  });

  it('ends a session where the data stopped for longer than a restart, and does not know when the next began', () => {
    const at = (min: number) => min * 60;
    // Occupied from 10 min, no data from 40 min to 5 h, occupied again, free at 320 min.
    expect(
      sessions([
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(10) },
        { s: 'unavailable', lu: at(40) },
        { s: 'CHARGING', lu: at(300) },
        { s: 'AVAILABLE', lu: at(320) },
      ]),
    ).toEqual([
      { from: 600_000, start: 600_000, end: 2_400_000 },
      { from: 18_000_000, end: 19_200_000 },
    ]);
    // Data gone for longer than a restart and not back yet: the session ends where it stopped.
    const now = Date.now() / 1000;
    expect(
      sessions([
        { s: 'AVAILABLE', lu: now - 5 * 3600 },
        { s: 'CHARGING', lu: now - 4 * 3600 },
        { s: 'unavailable', lu: now - 3 * 3600 },
      ]),
    ).toEqual([{ from: (now - 4 * 3600) * 1000, start: (now - 4 * 3600) * 1000, end: (now - 3 * 3600) * 1000 }]);
    // The lane's longest occupation agrees: 30 minutes, not until the data came back.
    const lane = statusSegments(
      [
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(10) },
        { s: 'unavailable', lu: at(40) },
        { s: 'CHARGING', lu: at(300) },
        { s: 'AVAILABLE', lu: at(320) },
      ],
      0,
      at(400) * 1000,
    );
    expect(occupiedStats(lane).longest).toBe(30 * 60_000);
  });

  it('groups lengths from under 15 minutes to over 4 hours, and takes their median', () => {
    const min = 60_000;
    expect(lengthGroups([5 * min, 15 * min, 29 * min, 45 * min, 90 * min, 3 * hour, 4 * hour, 9 * hour])).toEqual([
      1, 2, 1, 1, 1, 2,
    ]);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });
});

describe('occupations and typicalOccupation', () => {
  const at = (min: number) => min * 60;
  it('measures finished occupations, not one under way at the start, across unknown and no data', () => {
    expect(
      occupations([
        { s: 'CHARGING', lu: at(0) }, // already going on: its start is unknown
        { s: 'AVAILABLE', lu: at(10) },
        { s: 'CHARGING', lu: at(20) },
        { s: 'unavailable', lu: at(30) },
        { s: 'UNKNOWN', lu: at(35) },
        { s: 'CHARGING', lu: at(40) },
        { s: 'AVAILABLE', lu: at(60) },
        { s: 'CHARGING', lu: at(70) }, // still going on
      ]).map((ms) => ms / 60_000),
    ).toEqual([40]);
  });

  it('takes the median of a site, only from three occupations on', () => {
    const point = (...lengths: number[]) =>
      lengths.flatMap((l, i) => [
        { s: 'CHARGING', lu: at(i * 100 + 1) },
        { s: 'AVAILABLE', lu: at(i * 100 + 1 + l) },
      ]);
    const free = [{ s: 'AVAILABLE', lu: at(0) }];
    expect(typicalOccupation({ a: [...free, ...point(30, 50)] }, ['a'])).toBeUndefined();
    expect(typicalOccupation({ a: [...free, ...point(30, 50)], b: [...free, ...point(20)] }, ['a', 'b'])).toEqual({
      median: 30 * 60_000,
      count: 3,
    });
    expect(typicalOccupation({ a: [...free, ...point(10, 20, 30, 50)] }, ['a'])?.median).toBe(25 * 60_000);
  });
});

describe('bridgeRestarts', () => {
  it('drops no-data spells up to an hour between known states, keeps longer and open ones', () => {
    const at = (min: number) => min * 60;
    const states = (entries: { s: string; lu: number }[]) => bridgeRestarts(entries).map((e) => e.s);
    // Restart: three rows of unavailable, then unknown for 47 minutes.
    expect(
      states([
        { s: 'CHARGING', lu: at(0) },
        { s: 'unavailable', lu: at(10) },
        { s: 'unavailable', lu: at(10) },
        { s: 'unknown', lu: at(12) },
        { s: 'AVAILABLE', lu: at(59) },
      ]),
    ).toEqual(['CHARGING', 'AVAILABLE']);
    // Two hours without data is an outage, not a restart.
    expect(
      states([
        { s: 'CHARGING', lu: at(0) },
        { s: 'unavailable', lu: at(10) },
        { s: 'AVAILABLE', lu: at(130) },
      ]),
    ).toEqual(['CHARGING', 'unavailable', 'AVAILABLE']);
    // No state before it, or still without data now: nothing to bridge.
    expect(
      states([
        { s: 'unknown', lu: at(0) },
        { s: 'AVAILABLE', lu: at(5) },
      ]),
    ).toEqual(['unknown', 'AVAILABLE']);
    expect(
      states([
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'unavailable', lu: at(5) },
      ]),
    ).toEqual(['AVAILABLE', 'unavailable']);
  });
});

describe('site names and map links', () => {
  it("tidies a site's name only with its own provider's rule", () => {
    const parkhaus = point('sensor.parkhaus', 'AVAILABLE', {
      address: 'Hauptstraße 1',
      friendly_name: 'Parkhaus Mitte (Ebene 1, Nord)',
    });
    const rotkreuz = point('sensor.rotkreuz', 'AVAILABLE', {
      address: 'Haldenstrasse 2',
      friendly_name: 'CKW Rotkreuz, ZG',
    });
    const h: HomeAssistant = {
      ...hass,
      states: { [parkhaus.entity_id]: parkhaus, [rotkreuz.entity_id]: rotkreuz },
      entities: {
        [parkhaus.entity_id]: { entity_id: parkhaus.entity_id, platform: 'chargecloud' },
        [rotkreuz.entity_id]: { entity_id: rotkreuz.entity_id, platform: 'chargecloud' },
      },
      devices: {},
    };
    // ChargePoint's "(street, city)" and EnBW's ", DE" rules are not chargecloud's.
    expect(groupStations(h, [parkhaus.entity_id, rotkreuz.entity_id]).map((s) => s.name)).toEqual([
      'Parkhaus Mitte (Ebene 1, Nord)',
      'CKW Rotkreuz, ZG',
    ]);
  });

  it('tidies provider names', () => {
    expect(cleanSiteName('[LIS-K] Auerstraße 23')).toBe('Auerstraße 23');
    expect(cleanSiteName('Breda |Backer en Ruebweg 2')).toBe('Breda · Backer en Ruebweg 2');
    expect(cleanSiteName('Alexanderstr. 4, 10178 Berlin, DE')).toBe('Alexanderstr. 4, 10178 Berlin');
    expect(cleanSiteName('[X]')).toBe('[X]');
    // Roaming partners: operator, city, site and a provider number; a long name comes cut off.
    expect(cleanSiteName('Stadtwerke Berlin AG - Berlin - Alexanderplatz 3 ggü. (98)')).toBe('Alexanderplatz 3 ggü.');
    expect(cleanSiteName('Spirii - Amsterdam - Circle K Amsterdam inz Kadoelen (116)')).toBe(
      'Circle K Amsterdam inz Kadoelen',
    );
    expect(
      cleanSiteName('Stadtwerke Berlin AG - Berlin - Ladebordstein Karl-Marx-Allee 1 / Ecke Alexanderstr (98'),
    ).toBe('Ladebordstein Karl-Marx-Allee 1 / Ecke Alexanderstr');
    expect(cleanSiteName('GVG - Fürstenbergstr.')).toBe('GVG - Fürstenbergstr.');
  });

  it('takes an own name by the site address only, else the device name set in Home Assistant', () => {
    expect(groupStations(hass, ['sensor.c'])[0].name).toBe('Bahnhof');
    expect(groupStations(hass, ['sensor.c'], { 'Europaplatz 1, Berlin': 'Berlin Hbf' })[0].name).toBe('Berlin Hbf');
    expect(groupStations(hass, ['sensor.c'], { Bahnhof: 'Berlin Hbf' })[0].name).toBe('Bahnhof');
    expect(groupStations(hass, ['sensor.a'])[0].name).toBe('Alexanderplatz Berlin');
  });

  it('starts route guidance by coordinates, or by address when there are none', () => {
    const [withPos] = groupStations(hass, ['sensor.c']);
    const [withoutPos] = groupStations(hass, ['sensor.a']);
    expect(navUrl(withPos)).toBe('https://www.google.com/maps/dir/?api=1&destination=52.525,13.369');
    expect(navUrl(withPos, 'apple')).toBe('https://maps.apple.com/?daddr=52.525,13.369');
    expect(navUrl(withPos, 'waze')).toBe('https://waze.com/ul?ll=52.525,13.369&navigate=yes');
    expect(navUrl(withoutPos, 'waze')).toBe(
      'https://waze.com/ul?q=Alexanderplatz%201%2C%2010178%20Berlin&navigate=yes',
    );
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

describe('EnBW (kegelmeier/ha-enbw)', () => {
  const point1 = point('sensor.hbf_ladepunkt_1', 'AVAILABLE', {
    evse_id: 'DE*ENB*E42*1',
    plug_types: ['CCS (Typ 2)'],
    max_power_kw: 150,
  });
  const point2 = point('sensor.hbf_ladepunkt_2', 'OUT_OF_SERVICE', {
    evse_id: 'DE*ENB*E42*2',
    plug_types: ['Typ 2', 'Typ 2'],
    max_power_kw: 22,
    status_changed_at: new Date(now - 5 * hour).toISOString(),
  });
  const entity = (entity_id: string, translation_key: string) => ({
    entity_id,
    device_id: 'e1',
    platform: 'enbw',
    translation_key,
  });
  const enbw: HomeAssistant = {
    ...hass,
    states: {
      [point1.entity_id]: point1,
      [point2.entity_id]: point2,
      'sensor.hbf_available': point('sensor.hbf_available', '1'),
      'binary_sensor.hbf_available': point('binary_sensor.hbf_available', 'on', {
        address: 'Europaplatz 1, 10557 Berlin, DE',
        latitude: 52.525,
        longitude: 13.369,
      }),
    },
    entities: {
      [point1.entity_id]: entity(point1.entity_id, 'charge_point_status'),
      [point2.entity_id]: entity(point2.entity_id, 'charge_point_status'),
      'sensor.hbf_available': entity('sensor.hbf_available', 'available_charge_points'),
      'binary_sensor.hbf_available': entity('binary_sensor.hbf_available', 'station_available'),
    },
    devices: { e1: { id: 'e1', name: 'Europaplatz 1, 10557 Berlin, DE', identifiers: [['enbw', 'enbw_42']] } },
  };

  it('takes only the point sensors, and the site from the station entity of the same device', () => {
    expect(supportedSensors(enbw)).toEqual([point1.entity_id, point2.entity_id]);
    expect(ChargeSpotCard.getEntitySuggestion(enbw, 'sensor.hbf_available')).toBeNull();
    const [site] = groupStations(enbw, supportedSensors(enbw));
    expect(site).toMatchObject({ name: 'Europaplatz 1, 10557 Berlin', latitude: 52.525, longitude: 13.369 });
    expect(site.points.map((p) => p.entityId)).toEqual([point1.entity_id, point2.entity_id]);
  });

  it('renders again only for a change it shows: its points, their station entity, language or registries', () => {
    const changed = (h: HomeAssistant, id: string) => ({
      ...h,
      states: { ...h.states, [id]: { ...h.states[id], state: 'changed' } },
    });
    const elsewhere = { ...enbw, states: { ...enbw.states, 'light.kitchen': point('light.kitchen', 'on') } };
    expect(hassChanged(enbw, elsewhere, [point1.entity_id])).toBe(false);
    expect(hassChanged(enbw, changed(enbw, point1.entity_id), [point1.entity_id])).toBe(true);
    // The station's binary sensor holds the address: a change there shows too.
    expect(hassChanged(enbw, changed(enbw, 'binary_sensor.hbf_available'), [point1.entity_id])).toBe(true);
    expect(hassChanged(enbw, { ...enbw, language: 'en' }, [point1.entity_id])).toBe(true);
    expect(hassChanged(undefined, enbw, [])).toBe(true);
  });

  it('names a point without data by its own part, and takes no station ID for its EVSE ID', () => {
    // ha-enbw drops the attributes while a point has no data.
    const silent = point('sensor.hbf_charger_3', 'unknown', {
      friendly_name: 'Europaplatz 1, 10557 Berlin, DE Charger 3',
    });
    const withIt: HomeAssistant = {
      ...enbw,
      states: { ...enbw.states, [silent.entity_id]: silent },
      entities: { ...enbw.entities, [silent.entity_id]: entity(silent.entity_id, 'charge_point_status') },
    };
    expect(describePoint(silent, 'de', withIt).label).toBe('Charger 3');
    expect(evseId(withIt, silent.entity_id, silent)).toBeUndefined();
  });

  it('reads plug names, power and status', () => {
    expect(describePoint(point1, 'de')).toMatchObject({ label: 'CCS', icon: 'mdi:ev-plug-ccs2', power: '150 kW DC' });
    expect(describePoint(point2, 'de')).toMatchObject({ label: 'Type 2', power: '22 kW AC' });
    expect(availability('OUT_OF_SERVICE')).toBe('out_of_order');
    expect(evseId(enbw, point2.entity_id, point2)).toBe('DE*ENB*E42*2');
  });

  it('names a site after its operator, with the address below', async () => {
    const operated = { ...enbw, devices: { e1: { ...enbw.devices.e1, manufacturer: 'Q-Park Germany GmbH' } } };
    const [site] = groupStations(operated, supportedSensors(operated));
    expect(site.name).toBe('Q-Park Germany');
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: [point1.entity_id, point2.entity_id] });
    card.hass = operated;
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.address')?.textContent).toBe('Europaplatz 1, 10557 Berlin');
    card.remove();
  });

  it('takes the time since the change from the operator, and shows the address only once', async () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: [point1.entity_id, point2.entity_id] });
    card.hass = enbw;
    document.body.append(card);
    await card.updateComplete;
    const root = card.shadowRoot!;
    // The recorder knows nothing about this point; the operator's time says 5 hours.
    expect(root.querySelector('.since')?.textContent).toBe('5 Std.');
    expect(root.querySelector('.address')).toBeNull();
    card.remove();
  });

  it('counts occupied-since from the car, not from a change between OCCUPIED and BLOCKED', async () => {
    const id = point1.entity_id;
    const ago = (min: number) => now - min * 60_000;
    const since = async (rows: { s: string; lu: number }[]) => {
      const blocked = point(id, 'BLOCKED', {
        ...point1.attributes,
        status_changed_at: new Date(ago(5)).toISOString(),
      });
      blocked.last_changed = new Date(ago(5)).toISOString();
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.setConfig({ type: 'custom:chargespot-card', entities: [id] });
      card.hass = {
        ...enbw,
        states: { ...enbw.states, [id]: blocked },
        callWS: async <T>() => ({ [id]: rows }) as T,
      };
      document.body.append(card);
      await new Promise((resolve) => setTimeout(resolve));
      await card.updateComplete;
      card.remove();
      return card.shadowRoot!.querySelector('.since')?.textContent;
    };
    const row = (s: string, min: number) => ({ s, lu: ago(min) / 1000 });
    expect(await since([row('AVAILABLE', 600), row('OCCUPIED', 125), row('BLOCKED', 5)])).toBe('2 Std.');
    // Without such a change the operator's time stays the one to go by.
    expect(await since([row('AVAILABLE', 600), row('BLOCKED', 4)])).toBe('5 Min.');
  });
});

describe('EnBW Charge Stations (mKenfenheuer/enbw_chargestations)', () => {
  // One binary sensor per point, on while occupied or out of order; the operator's status is an attribute.
  const address = 'Europaplatz 1, 10557 Berlin, DE';
  const free = point('binary_sensor.hbf_charge_point_1', 'off', {
    evseId: 'DE*ENB*E42*1',
    plugTypeName: ['CCS (Typ 2)', 'CHAdeMO'],
    maxPowerInKw: [150, 50],
    address,
    state: 'AVAILABLE',
  });
  const broken = point('binary_sensor.hbf_charge_point_2', 'on', {
    evseId: 'DE*ENB*E42*2',
    plugTypeName: ['Typ 2'],
    maxPowerInKw: [22],
    address,
    state: 'OUT_OF_SERVICE',
  });
  const entity = (entity_id: string, translation_key?: string) => ({
    entity_id,
    device_id: 'm1',
    platform: 'enbw_chargestations',
    translation_key,
  });
  const station: HomeAssistant = {
    ...hass,
    states: {
      [free.entity_id]: free,
      [broken.entity_id]: broken,
      'binary_sensor.hbf_charge_station': point('binary_sensor.hbf_charge_station', 'on', { address }),
      'device_tracker.hbf_location': point('device_tracker.hbf_location', 'not_home', {
        latitude: 52.525,
        longitude: 13.369,
      }),
    },
    entities: {
      [free.entity_id]: entity(free.entity_id, 'charge_point'),
      [broken.entity_id]: entity(broken.entity_id, 'charge_point'),
      'binary_sensor.hbf_charge_station': entity('binary_sensor.hbf_charge_station', 'charge_station'),
      'device_tracker.hbf_location': entity('device_tracker.hbf_location', 'location'),
    },
    devices: { m1: { id: 'm1', name: address, identifiers: [['enbw_chargestations', 'enbw_station_42']] } },
  };

  it('takes the charge point binary sensors, with the status, EVSE ID and position the card needs', () => {
    expect(supportedSensors(station)).toEqual([free.entity_id, broken.entity_id]);
    const [site] = groupStations(station, supportedSensors(station));
    expect(site).toMatchObject({ name: 'Europaplatz 1, 10557 Berlin', latitude: 52.525, longitude: 13.369 });
    expect(site.points.map((p) => p.stateObj?.state)).toEqual(['AVAILABLE', 'OUT_OF_SERVICE']);
    expect(freeCount(site)).toBe(1);
    expect(evseId(station, broken.entity_id, site.points[1].stateObj)).toBe('DE*ENB*E42*2');
    expect(describePoint(free, 'de')).toMatchObject({ label: 'CCS · CHAdeMO', power: '150 kW DC' });
    expect(describePoint(broken, 'de')).toMatchObject({ label: 'Type 2', power: '22 kW AC' });
  });

  it('names a site after its operator sensor, tidied, and falls back to the address while it has none', () => {
    const withOperator = (state: string): HomeAssistant => ({
      ...station,
      states: { ...station.states, 'sensor.hbf_operator': point('sensor.hbf_operator', state) },
      entities: { ...station.entities, 'sensor.hbf_operator': entity('sensor.hbf_operator', 'operator') },
    });
    const name = (h: HomeAssistant) => groupStations(h, supportedSensors(h))[0].name;
    expect(name(withOperator('GreenFlux Assets B.V. - (Niederlande)'))).toBe('GreenFlux Assets');
    expect(name(withOperator('unknown'))).toBe('Europaplatz 1, 10557 Berlin');
  });

  it('shows the points as closed while the station is, and counts none of them free', () => {
    const closed: HomeAssistant = {
      ...station,
      states: { ...station.states, 'binary_sensor.hbf_open_now': point('binary_sensor.hbf_open_now', 'off') },
      entities: {
        ...station.entities,
        'binary_sensor.hbf_open_now': entity('binary_sensor.hbf_open_now', 'station_open'),
      },
    };
    const [site] = groupStations(closed, supportedSensors(closed));
    expect(site.points.map((p) => availability(p.stateObj?.state))).toEqual(['closed', 'closed']);
    expect([freeCount(site), stationLevel(site)]).toEqual([0, 'closed']);
  });

  it('reads the on and off the recorder keeps as occupied and free', async () => {
    const history = {
      [free.entity_id]: [
        { s: 'on', lu: 1 },
        { s: 'off', lu: 2 },
      ],
    };
    const answer = await queryHistory({ ...station, callWS: async <T>() => history as T }, [free.entity_id], hour);
    expect(answer[free.entity_id].map((e) => availability(e.s))).toEqual(['occupied', 'available']);
  });
});

describe('closed hours in the history (mKenfenheuer/enbw_chargestations)', () => {
  // A garage open from 7 to 22 o'clock, as the recorder keeps it: on and off only, the station's "Open now" sensor
  // written 0.1 ms before its points in the same run.
  const ids = { a: 'binary_sensor.gar_charge_point_1', b: 'binary_sensor.gar_charge_point_2' };
  const open = 'binary_sensor.gar_open_now';
  const at = (day: number, h: number) => new Date(2026, 11, day, h).getTime() / 1000;
  const gap = 0.0001;
  const row = (s: string, lu: number) => ({ s, lu });
  const rows = () => ({
    [open]: [1, 2, 3].flatMap((day) => [row('on', at(day, 7)), row('off', at(day, 22))]),
    // One car a day for 45 minutes; free otherwise, but on every night, as the station is closed.
    [ids.a]: [1, 2, 3].flatMap((day) => [
      row('off', at(day, 7) + gap),
      row('on', at(day, 12)),
      row('off', at(day, 12) + 45 * 60),
      row('on', at(day, 22) + gap),
    ]),
    // A car that stays over the first night: no row at closing and opening, as the point stays on.
    [ids.b]: [
      row('off', at(1, 7) + gap),
      row('on', at(1, 20)),
      row('off', at(2, 9)),
      row('on', at(2, 22) + gap),
      row('off', at(3, 7) + gap),
    ],
  });
  const garage: HomeAssistant = {
    ...hass,
    states: {
      [ids.a]: point(ids.a, 'on', { state: 'AVAILABLE' }),
      [ids.b]: point(ids.b, 'on', { state: 'AVAILABLE' }),
      [open]: point(open, 'off'),
    },
    entities: Object.fromEntries(
      [ids.a, ids.b, open].map((id) => [
        id,
        {
          entity_id: id,
          device_id: 'gar',
          platform: 'enbw_chargestations',
          translation_key: id === open ? 'station_open' : 'charge_point',
        },
      ]),
    ),
    devices: { gar: { id: 'gar', name: 'Invalidenstraße 50, 10557 Berlin, DE' } },
  };

  it('counts the cars as sessions, not the closed nights', async () => {
    let asked: unknown;
    const callWS = async <T>(message: object) => {
      asked = (message as { entity_ids: string[] }).entity_ids;
      return rows() as T;
    };
    const answer = await queryHistory({ ...garage, callWS }, Object.values(ids), hour);
    expect(asked).toEqual([ids.a, ids.b, open]);
    expect(Object.keys(answer)).toEqual(Object.values(ids));
    expect(occupations(answer[ids.a]).map((ms) => ms / 60_000)).toEqual([45, 45, 45]);
    // Free again at 7: the opening itself is no session of a fraction of a millisecond.
    expect(answer[ids.a].slice(3, 6).map((e) => availability(e.s))).toEqual(['closed', 'available', 'occupied']);
    // Nobody can tell whether the car stayed: closed for the night, occupied before and after.
    expect(sessions(answer[ids.b])).toEqual([
      { from: at(1, 20) * 1000, start: at(1, 20) * 1000, end: at(1, 22) * 1000 },
      { from: at(2, 7) * 1000, start: at(2, 7) * 1000, end: at(2, 9) * 1000 },
    ]);
  });

  it('says nothing about how full the garage is while it is closed', async () => {
    const answer = await queryHistory({ ...garage, callWS: async <T>() => rows() as T }, [ids.a], hour);
    const full = hourlyFull(siteSegments(answer, [ids.a], at(1, 7) * 1000, at(3, 23) * 1000));
    expect([23, 0, 3, 6].map((h) => full[h])).toEqual(Array(4).fill(undefined));
    expect(full[12]).toBeCloseTo(0.75);
  });

  it('adds a closing station to the history the card holds as closed, not as a car', () => {
    const closing = { ...garage, states: { ...garage.states } };
    closing.states[ids.a] = { ...garage.states[ids.a], last_changed: new Date(at(3, 22) * 1000).toISOString() };
    const held = { [ids.a]: [row('AVAILABLE', at(3, 7))] };
    expect(appendChanges(closing, held, [ids.a])?.[ids.a].map((e) => e.s)).toEqual(['AVAILABLE', 'CLOSED']);
  });
});

describe('ChargePoint (mbillow/ha-chargepoint)', () => {
  // One binary sensor per port, on while free; the raw status is an attribute, the address sits on the station.
  const port = (n: number, on: boolean, attributes: Record<string, unknown>) =>
    point(`binary_sensor.market_st_1_port_${n}_j1772`, on ? 'on' : 'off', attributes);
  const j1772 = port(2, true, { status: 'available', level: 'L2', connectors: ['J1772'], max_power_kw: 6.6 });
  const fast = port(1, false, { status: 'in_use', level: 'DC', connectors: ['CCS1', 'NACS'], max_power_kw: 62.5 });
  const broken = port(3, false, { status: 'maintenance_required', level: 'L2', connectors: ['J1772'] });
  const ports = [j1772, fast, broken];
  const entity = (entity_id: string, translation_key: string) => ({
    entity_id,
    device_id: 'c1',
    platform: 'chargepoint',
    translation_key,
  });
  const station: HomeAssistant = {
    ...hass,
    states: {
      ...Object.fromEntries(ports.map((p) => [p.entity_id, p])),
      'binary_sensor.market_st_1_available': point('binary_sensor.market_st_1_available', 'on', {
        address: '1 Market St, San Francisco, CA',
        available_ports: 1,
      }),
    },
    entities: {
      ...Object.fromEntries(ports.map((p) => [p.entity_id, entity(p.entity_id, 'public_port')])),
      'binary_sensor.market_st_1_available': entity('binary_sensor.market_st_1_available', 'public_station'),
    },
    devices: {
      c1: {
        id: 'c1',
        name: 'MARKET ST 1 (1 Market St, San Francisco)',
        identifiers: [['chargepoint', 'public_123456']],
      },
    },
  };

  it("takes the port sensors, ordered by port, with their status and the station's address", () => {
    expect(supportedSensors(station)).toEqual(ports.map((p) => p.entity_id));
    const [site] = groupStations(station, supportedSensors(station));
    expect(site).toMatchObject({ name: 'MARKET ST 1', address: '1 Market St, San Francisco, CA' });
    expect(site.points.map((p) => [p.stateObj?.attributes.evse_id, availability(p.stateObj?.state)])).toEqual([
      ['123456*1', 'occupied'],
      ['123456*2', 'available'],
      ['123456*3', 'out_of_order'],
    ]);
  });

  it('finds the port number in its name once the entity is renamed', () => {
    const renamed = {
      ...j1772,
      entity_id: 'binary_sensor.garage_left',
      attributes: { ...j1772.attributes, friendly_name: 'MARKET ST 1 Port 2 (J1772)' },
    };
    const h = {
      ...station,
      states: { ...station.states, [renamed.entity_id]: renamed },
      entities: { ...station.entities, [renamed.entity_id]: entity(renamed.entity_id, 'public_port') },
    };
    expect(pointState(h, renamed.entity_id)?.attributes.evse_id).toBe('123456*2');
  });

  it("names US plugs, with DC from the port's level", () => {
    expect(describePoint(fast, 'en')).toMatchObject({ label: 'CCS1 · Tesla', power: '62.5 kW DC' });
    expect(describePoint(j1772, 'en')).toMatchObject({ label: 'Type 1', power: '6.6 kW AC' });
  });

  it('reads on as free and off as occupied in the history', async () => {
    const history = {
      [j1772.entity_id]: [
        { s: 'off', lu: 1 },
        { s: 'on', lu: 2 },
      ],
    };
    const answer = await queryHistory({ ...station, callWS: async <T>() => history as T }, [j1772.entity_id], hour);
    expect(answer[j1772.entity_id].map((e) => availability(e.s))).toEqual(['occupied', 'available']);
  });
});

describe('favorite sites (prusuino: ich-tanke-strom.ch, ladestellen.at)', () => {
  // Translated states and no attributes on the point sensors; the site's sensor carries the details.
  const site = point('sensor.charging_station_favorite_location_bahnhof_ab12', '1', {
    count_total: 2,
    street: 'Bahnhofplatz 1',
    postal_code: '3011',
    city: 'Bern',
    latitude: 46.949,
    longitude: 7.439,
    connectors: [
      {
        evse_id: 'CH*ABC*E1',
        status_raw: 'Available',
        plug_types: ['CCS Combo 2 Plug (Cable Attached)'],
        power_kw: 150,
      },
      { evse_id: 'CH*ABC*E2', status_raw: 'Occupied', plug_types: ['Type 2 Outlet'], power_kw: 22 },
    ],
  });
  const one = point('sensor.charging_station_favorite_location_bahnhof_ab12_connector_1_status', 'Frei');
  const two = point('sensor.charging_station_favorite_location_bahnhof_ab12_connector_2_status', 'Occupied');
  const power = point('sensor.charging_station_favorite_location_bahnhof_ab12_connector_1_power_kw', '150');
  const make = (platform: string, keys: boolean): HomeAssistant => {
    const entity = (entity_id: string, translation_key: string) => ({
      entity_id,
      device_id: 's1',
      platform,
      ...(keys ? { translation_key } : {}),
    });
    return {
      ...hass,
      states: Object.fromEntries([site, one, two, power].map((s) => [s.entity_id, s])),
      entities: {
        [site.entity_id]: entity(site.entity_id, 'available'),
        [one.entity_id]: entity(one.entity_id, 'connector_status'),
        [two.entity_id]: entity(two.entity_id, 'connector_status'),
        [power.entity_id]: entity(power.entity_id, 'connector_power'),
      },
      devices: { s1: { id: 's1', name: 'Charging Site Bahnhof Bern', identifiers: [[platform, 'x']] } },
    };
  };

  for (const [platform, keys] of [
    ['ich_tanke_strom', true],
    ['ladestellen_at', false],
  ] as const) {
    it(`${platform}: takes the connector sensors and their details from the site`, () => {
      const h = make(platform, keys);
      expect(supportedSensors(h)).toEqual([one.entity_id, two.entity_id]);
      const [station] = groupStations(h, supportedSensors(h));
      expect(station).toMatchObject({ name: 'Bahnhof Bern', address: 'Bahnhofplatz 1, 3011 Bern', latitude: 46.949 });
      const [a, b] = station.points.map((p) => p.stateObj!);
      expect(evseId(h, one.entity_id, a)).toBe('CH*ABC*E1');
      expect(describePoint(a, 'de')).toMatchObject({ label: 'CCS', power: '150 kW DC' });
      expect(describePoint(b, 'de')).toMatchObject({ label: 'Type 2', power: '22 kW AC' });
      expect(freeCount(station)).toBe(1);
    });
  }

  it('finds a point by its own EVSE ID or number, not by its place in the list, once the site has grown', () => {
    // E15 came later: it is the second in the list, but charge point 3.
    const [first, second] = site.attributes.connectors as object[];
    const added = { evse_id: 'CH*ABC*E15', number: 3, plug_types: ['CHAdeMO'], power_kw: 50 };
    const grown = {
      ...site,
      attributes: { ...site.attributes, connectors: [{ ...first, number: 1 }, added, { ...second, number: 2 }] },
    };
    const h = make('ladestellen_at', false);
    h.states[site.entity_id] = grown;
    const id = (entityId: string) => evseId(h, entityId, pointState(h, entityId));
    expect([one, two].map((p) => id(p.entity_id))).toEqual(['CH*ABC*E1', 'CH*ABC*E2']);
    expect(describePoint(pointState(h, two.entity_id)!, 'de').label).toBe('Type 2');
    // A renamed sensor that tells its EVSE ID keeps its details too (Swiss from 1.21.2).
    const renamed = point('sensor.parkhaus_links', 'Frei', { evse_id: 'CH*ABC*E15' });
    h.states[renamed.entity_id] = renamed;
    h.entities[renamed.entity_id] = { ...h.entities[one.entity_id], entity_id: renamed.entity_id };
    expect(describePoint(pointState(h, renamed.entity_id)!, 'de').label).toBe('CHAdeMO');
    // The Austrian integration names its sensors by key from 1.9.0 on: a renamed one is still a charging point.
    h.entities[renamed.entity_id].translation_key = 'connector_status';
    expect(supportedSensors(h)).toContain(renamed.entity_id);
  });

  it('reads their translated states', () => {
    expect(availability('Frei')).toBe('available');
    expect(availability('Besetzt')).toBe('occupied');
    expect(availability('Occupée')).toBe('occupied');
    expect(availability('Ausser Betrieb')).toBe('out_of_order');
    expect(availability('Fuori servizio')).toBe('out_of_order');
    expect(availability('Unbekannt')).toBe('unknown');
  });

  it('names the plugs of other countries', () => {
    const plug = (name: string) => describePoint(point('sensor.x', 'Frei', { plug_types: [name] }), 'de').label;
    expect(plug('CCS Combo 1 Plug (Cable Attached)')).toBe('CCS1');
    expect(plug('Type 1 Connector (Cable Attached)')).toBe('Type 1');
    expect(plug('Type J Swiss Standard')).toBe('Type J');
    expect(plug('CCS (Typ 2)')).toBe('CCS');
  });
});

describe('title_summary', () => {
  it('sums up the free points of all sites in the title row', async () => {
    const root = await render({ title: 'Berlin', title_summary: true, entities: ['sensor.a', 'sensor.b', 'sensor.c'] });
    expect(root.querySelector('.card-header .title')?.textContent).toBe('Berlin');
    const chip = root.querySelector('.card-header .summary');
    expect(chip?.textContent?.trim()).toBe('1 von 3 frei');
    expect(chip?.classList.contains('available')).toBe(true);
    // Coloured like the tiles: a third free is nearly yellow (yellow sits at a quarter free).
    expect(chip?.getAttribute('style')).toBe(
      '--cs-shade: color-mix(in oklch, var(--cs-occupied) 88.9%, var(--cs-available))',
    );
    expect((root.querySelector('ha-card') as HTMLElement & { header?: string }).header).toBeUndefined();
  });

  it('opens the history of all sites from the summary, one lane per site', async () => {
    // A missing entity keeps its warning but is no site: not in the count, not a lane.
    const root = await render({
      title: 'Berlin',
      title_summary: true,
      entities: ['sensor.a', 'sensor.b', 'sensor.c', 'sensor.missing'],
    });
    expect(root.querySelector('.card-header .summary')?.textContent?.trim()).toBe('1 von 3 frei');
    expect(root.textContent).toContain('Entität nicht gefunden: sensor.missing');
    const card = root.host as ChargeSpotCard;
    root.querySelector<HTMLButtonElement>('.card-header .summary')!.click();
    await card.updateComplete;
    const history = root.querySelector('chargespot-history') as LitElement;
    await history.updateComplete;
    const dialog = history.shadowRoot!;
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe('Berlin');
    expect([...dialog.querySelectorAll('.lane-name')].map((n) => n.textContent?.trim())).toEqual([
      'Alle Standorte',
      'Alexanderplatz Berlin',
      'Bahnhof',
    ]);
    // Each site is a fade of its own.
    expect([...dialog.querySelectorAll('linearGradient')].map((g) => g.id)).toEqual(['fade-all', 'fade-0', 'fade-1']);
    // A site's name opens its points, from the history already loaded; the arrow goes back to all sites.
    expect(dialog.querySelector('.back')).toBeNull();
    dialog.querySelector<HTMLButtonElement>('.lane-name.pick')!.click();
    await history.updateComplete;
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe('Alexanderplatz Berlin');
    expect([...dialog.querySelectorAll('.lane-name')].map((n) => n.textContent?.trim())).toEqual([
      'Ganzer Standort',
      'Type 2 · 01',
      'CCS · CHAdeMO · 02',
    ]);
    dialog.querySelector<HTMLButtonElement>('.back')!.click();
    await history.updateComplete;
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe('Berlin');
    expect(dialog.querySelectorAll('.lane-name.pick')).toHaveLength(2);
    // A picked site that leaves the sites (no data, so no address) takes the dialog back to all, without an arrow.
    dialog.querySelector<HTMLButtonElement>('.lane-name.pick')!.click();
    await history.updateComplete;
    const view = history as unknown as { sites: { key: string }[] };
    view.sites = view.sites.slice(1);
    await history.updateComplete;
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe('Berlin');
    expect(dialog.querySelector('.back')).toBeNull();
  });

  it('leaves the title to ha-card without it', async () => {
    const root = await render({ title: 'Berlin', entities: ['sensor.a'] });
    expect(root.querySelector('.card-header')).toBeNull();
    expect((root.querySelector('ha-card') as HTMLElement & { header?: string }).header).toBe('Berlin');
  });
});

describe('Public EV Chargers (MartinKist/ha-public-ev-chargers)', () => {
  const tesla = point('sensor.supercharger_charge_point_1', 'charging', {
    evse_id: 'DE*TES*E1*1',
    status_last_updated: new Date(now - 2 * hour).toISOString(),
    max_power_kw: 250,
    connectors: [{ standard: 'IEC_62196_T2_COMBO', format: 'CABLE', power_type: 'DC', max_power_kw: 250 }],
  });
  const broken = point('sensor.supercharger_charge_point_2', 'out_of_order', {
    evse_id: 'DE*TES*E1*2',
    connectors: [{ standard: 'IEC_62196_T2_COMBO', format: 'CABLE', power_type: 'DC', max_power_kw: 250 }],
  });
  const entity = (entity_id: string, translation_key: string) => ({
    entity_id,
    device_id: 'p1',
    platform: 'public_ev_chargers',
    translation_key,
  });
  const ocpdb: HomeAssistant = {
    ...hass,
    states: {
      [tesla.entity_id]: tesla,
      [broken.entity_id]: broken,
      'sensor.supercharger_available_charge_points': point('sensor.supercharger_available_charge_points', '0', {
        address: 'Invalidenstraße 1, 10115 Berlin',
        latitude: 52.53,
        longitude: 13.38,
      }),
    },
    entities: {
      [tesla.entity_id]: entity(tesla.entity_id, 'charge_point'),
      [broken.entity_id]: entity(broken.entity_id, 'charge_point'),
      'sensor.supercharger_available_charge_points': entity(
        'sensor.supercharger_available_charge_points',
        'available_charge_points',
      ),
    },
    devices: {
      p1: {
        id: 'p1',
        name: 'Invalidenstraße 1, 10115 Berlin',
        manufacturer: 'Tesla, Inc.',
        identifiers: [['public_ev_chargers', '1']],
      },
    },
  };

  it('takes the point sensors with their lower-case states, plugs and power', () => {
    expect(supportedSensors(ocpdb)).toEqual([tesla.entity_id, broken.entity_id]);
    expect(availability('charging')).toBe('occupied');
    expect(availability('out_of_order')).toBe('out_of_order');
    expect(describePoint(tesla, 'de')).toMatchObject({ label: 'CCS', power: '250 kW DC' });
    expect(pointMatches(tesla, ['CCS'], 150)).toBe(true);
    const [site] = groupStations(ocpdb, supportedSensors(ocpdb));
    expect(site).toMatchObject({ name: 'Tesla', address: 'Invalidenstraße 1, 10115 Berlin', latitude: 52.53 });
    // Tiles and badges have no address line: an operator's name gets the street.
    expect(siteTitle(site)).toBe('Tesla · Invalidenstraße 1');
    expect(siteTitle(groupStations(ocpdb, supportedSensors(ocpdb), { [site.key]: 'Mein Lader' })[0])).toBe(
      'Mein Lader',
    );
  });

  it('adds the street in the list when two shown sites share the operator name', async () => {
    const other = point('sensor.supercharger_2_charge_point_1', 'available', {
      evse_id: 'DE*TES*E2*1',
      connectors: [{ standard: 'IEC_62196_T2_COMBO', format: 'CABLE', power_type: 'DC', max_power_kw: 250 }],
    });
    const two: HomeAssistant = {
      ...ocpdb,
      states: {
        ...ocpdb.states,
        [other.entity_id]: other,
        'sensor.supercharger_2_available_charge_points': point('sensor.supercharger_2_available_charge_points', '1', {
          address: 'Friedrichstraße 2, 10117 Berlin',
        }),
      },
      entities: {
        ...ocpdb.entities,
        [other.entity_id]: { ...entity(other.entity_id, 'charge_point'), device_id: 'p2' },
        'sensor.supercharger_2_available_charge_points': {
          ...entity('sensor.supercharger_2_available_charge_points', 'available_charge_points'),
          device_id: 'p2',
        },
      },
      devices: { ...ocpdb.devices, p2: { ...ocpdb.devices!.p1, id: 'p2', name: 'Friedrichstraße 2, 10117 Berlin' } },
    };
    const names = async (entities: string[]) => {
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.setConfig({ type: 'custom:chargespot-card', entities });
      card.hass = two;
      document.body.append(card);
      await card.updateComplete;
      const shown = [...card.shadowRoot!.querySelectorAll('.station .name')].map((n) => n.textContent);
      card.remove();
      return shown;
    };
    expect(await names([tesla.entity_id, other.entity_id])).toEqual([
      'Tesla · Invalidenstraße 1',
      'Tesla · Friedrichstraße 2',
    ]);
    // Alone, the operator's name is enough: the address line is right below.
    expect(await names([tesla.entity_id])).toEqual(['Tesla']);
    // Both on one road: the first part of the address that differs.
    const site = (key: string, address: string) => ({ key, name: 'IONITY', address, points: [] });
    expect([
      ...distinctTitles([
        site('w', 'Autobahn A61, Rasthof Brohltal West, 56651 Niederzissen'),
        site('o', 'Autobahn A61, Rasthof Brohltal Ost, 56651 Niederzissen'),
        site('x', 'Alexanderplatz 1, 10178 Berlin'),
      ]).values(),
    ]).toEqual(['IONITY · Rasthof Brohltal West', 'IONITY · Rasthof Brohltal Ost', 'IONITY · Alexanderplatz 1']);
  });

  it("says so when the location's live data is outdated", async () => {
    const stale: HomeAssistant = {
      ...ocpdb,
      states: {
        ...ocpdb.states,
        'binary_sensor.supercharger_outdated': point('binary_sensor.supercharger_outdated', 'on'),
      },
      entities: {
        ...ocpdb.entities,
        'binary_sensor.supercharger_outdated': entity('binary_sensor.supercharger_outdated', 'realtime_data_outdated'),
      },
    };
    expect(groupStations(ocpdb, [tesla.entity_id])[0].outdated).toBeUndefined();
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: [tesla.entity_id] });
    card.hass = stale;
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.outdated')?.textContent).toBe('Daten veraltet');
    card.remove();
  });

  it("takes the time since the change from Home Assistant, not the source's lagging status_last_updated", async () => {
    // The source says 2 h ago; Home Assistant saw the change 20 minutes ago, as the history dialog shows it.
    const seen = { ...tesla, last_changed: new Date(now - 20 * 60_000).toISOString() };
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: [tesla.entity_id] });
    card.hass = { ...ocpdb, states: { ...ocpdb.states, [tesla.entity_id]: seen } };
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.since')?.textContent).toBe('20 Min.');
    card.remove();
  });
});

describe('describePoint', () => {
  it('names a plug once even when the point carries it several times', () => {
    const ccs = { standard: 'IEC_62196_T2_COMBO', power_type: 'DC', max_power: 300 };
    const three = point('sensor.x', 'AVAILABLE', { connectors: [ccs, ccs, ccs] });
    expect(describePoint(three, 'de')).toEqual({ label: 'CCS', icon: 'mdi:ev-plug-ccs2', power: '300 kW DC' });
    const mixed = point('sensor.x', 'AVAILABLE', {
      connectors: [ccs, { standard: 'CHADEMO', power_type: 'DC', max_power: 50 }],
    });
    expect(describePoint(mixed, 'de').label).toBe('CCS · CHAdeMO');
  });

  it('lists the plugs in the same order whatever order the provider sends', () => {
    const plugs = (...standards: string[]) =>
      point('sensor.x', 'AVAILABLE', { connectors: standards.map((standard) => ({ standard, power_type: 'DC' })) });
    expect(describePoint(plugs('CHADEMO', 'IEC_62196_T2_COMBO'), 'de').label).toBe('CCS · CHAdeMO');
    expect(describePoint(plugs('IEC_62196_T2_COMBO', 'CHADEMO'), 'de').label).toBe('CCS · CHAdeMO');
    expect(describePoint(plugs('NEMA_5_20', 'IEC_62196_T2'), 'de').label).toBe('Type 2 · NEMA_5_20');
  });
});

describe('groupLevel', () => {
  it('is free with one free point, occupied with one busy, out of order only when none works', () => {
    expect(groupLevel(['CHARGING', 'AVAILABLE'])).toBe('available');
    expect(groupLevel(['CHARGING', 'OUTOFORDER'])).toBe('occupied');
    expect(groupLevel(['OUTOFORDER', 'unavailable'])).toBe('out_of_order');
    expect(groupLevel(['unavailable', undefined])).toBe('unknown');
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

describe('changedSince', () => {
  const at = (hoursAgo: number) => (now - hoursAgo * hour) / 1000;

  it('finds the change across a restart gap and a repeated row', () => {
    const entries = [
      { s: 'AVAILABLE', lu: at(24) },
      { s: 'CHARGING', lu: at(6) },
      { s: 'unavailable', lu: at(1) },
      { s: 'CHARGING', lu: at(0.9) },
    ];
    expect(changedSince(entries, 'occupied')).toEqual({ since: now - 6 * hour, atLeast: false, renamed: false });
  });

  it('marks a state older than the history as a lower bound', () => {
    expect(changedSince([{ s: 'CHARGING', lu: at(24) }], 'occupied')).toEqual({
      since: now - 24 * hour,
      atLeast: true,
      renamed: false,
    });
  });

  it('gives nothing when the newest row is another state, i.e. the change is newer than the fetch', () => {
    expect(changedSince([{ s: 'AVAILABLE', lu: at(2) }], 'occupied')).toBeUndefined();
    expect(changedSince(undefined, 'occupied')).toBeUndefined();
  });
});

describe('freedAt', () => {
  const at = (hoursAgo: number) => (now - hoursAgo * hour) / 1000;

  it('finds when an occupied point became free, across a restart row', () => {
    const entries = [
      { s: 'CHARGING', lu: at(2) },
      { s: 'AVAILABLE', lu: at(0.05) },
      { s: 'unavailable', lu: at(0.04) },
      { s: 'AVAILABLE', lu: at(0.03) },
    ];
    expect(freedAt(entries, now)).toBe(now - 0.05 * hour);
  });

  it('takes last_changed when the change is newer than the history', () => {
    expect(freedAt([{ s: 'CHARGING', lu: at(2) }], now - 60_000)).toBe(now - 60_000);
  });

  it('gives nothing after unknown or out of order, or without history', () => {
    expect(
      freedAt(
        [
          { s: 'UNKNOWN', lu: at(2) },
          { s: 'AVAILABLE', lu: at(0.01) },
        ],
        now,
      ),
    ).toBeUndefined();
    expect(freedAt([{ s: 'OUTOFORDER', lu: at(2) }], now)).toBeUndefined();
    expect(freedAt([{ s: 'AVAILABLE', lu: at(24) }], now)).toBeUndefined();
    expect(freedAt(undefined, now)).toBeUndefined();
  });
});

describe('splitEvseId', () => {
  it('splits off the last part after * or -', () => {
    expect(splitEvseId('DE*TNK*E00136*02')).toEqual(['DE*TNK*E00136*', '02']);
    expect(splitEvseId('DE-GFX-EACE0705960-1')).toEqual(['DE-GFX-EACE0705960-', '1']);
    expect(splitEvseId('ABC123')).toEqual(['', 'ABC123']);
    // Every pillar counts from 1: the pillar comes along, for all points of the site alike.
    const kamen = ['DE*EBW*E906148*1', 'DE*EBW*E906148*2', 'DE*EBW*E903083*1', 'DE*EBW*E903083*2'];
    expect(kamen.map((id) => splitEvseId(id, kamen)[1])).toEqual(['E906148*1', 'E906148*2', 'E903083*1', 'E903083*2']);
    expect(splitEvseId('DE*EBW*E906148*1', kamen)).toEqual(['DE*EBW*', 'E906148*1']);
    // Unique numbers stay short.
    const tesla = ['DE*TSL*E0NDHAU', 'DE*TSL*E0NDHAX'];
    expect(tesla.map((id) => splitEvseId(id, tesla)[1])).toEqual(['E0NDHAU', 'E0NDHAX']);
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

  it('keeps a point without data with its site: the point on a device of the same name', () => {
    // Its whole location sends nothing (Public EV Chargers: a device per location): no address to group by.
    const quiet: HomeAssistant = {
      ...hass,
      states: { ...hass.states, 'sensor.quiet': point('sensor.quiet', 'unavailable') },
      entities: {
        ...hass.entities,
        'sensor.quiet': { entity_id: 'sensor.quiet', device_id: 'd3', platform: 'chargecloud' },
      },
      devices: { ...hass.devices, d3: { id: 'd3', name: 'Alexanderplatz' } },
    };
    // Listed first, before the points that tell the address: still with them.
    const sites = groupStations(quiet, ['sensor.quiet', 'sensor.a', 'sensor.b', 'sensor.c']);
    expect(sites.map((s) => [s.address, s.points.map((p) => p.entityId).sort()])).toEqual([
      ['Alexanderplatz 1, 10178 Berlin', ['sensor.a', 'sensor.b', 'sensor.quiet']],
      ['Europaplatz 1, Berlin', ['sensor.c']],
    ]);
    // Without a namesake it stays with its device.
    expect(groupStations(quiet, ['sensor.quiet']).map((s) => s.key)).toEqual(['Alexanderplatz']);
  });

  it('keeps the points of a station together by their device while none tells an address', () => {
    // mKenfenheuer's entities drop every attribute while the integration has no data, the station's too.
    const silent = (id: string) => point(id, 'unavailable');
    const ids = ['binary_sensor.gs_charge_point_1', 'binary_sensor.gs_charge_point_2'];
    const quiet: HomeAssistant = {
      ...hass,
      states: { ...hass.states, ...Object.fromEntries(ids.map((id) => [id, silent(id)])) },
      entities: {
        ...hass.entities,
        ...Object.fromEntries(
          ids.map((id) => [
            id,
            { entity_id: id, device_id: 'gs', platform: 'enbw_chargestations', translation_key: 'charge_point' },
          ]),
        ),
      },
      devices: { ...hass.devices, gs: { id: 'gs', name: 'Geldersekade 8, 1012 BH Amsterdam, NL' } },
    };
    const sites = groupStations(quiet, ids);
    expect(sites.map((s) => s.points.length)).toEqual([2]);
  });

  it("keeps a site's name, spaces, operator and position while all its entities are without data", () => {
    const ids = ['binary_sensor.out_charge_point_1', 'binary_sensor.out_charge_point_2'];
    const address = 'Invalidenstraße 50, 10557 Berlin, DE';
    const all = [...ids, 'sensor.out_operator', 'device_tracker.out_location'];
    const keys = ['charge_point', 'charge_point', 'operator', 'location'];
    const live: HomeAssistant = {
      ...hass,
      states: {
        [ids[0]]: point(ids[0], 'off', { address, state: 'AVAILABLE' }),
        [ids[1]]: point(ids[1], 'on', { address, state: 'OCCUPIED' }),
        'sensor.out_operator': point('sensor.out_operator', 'Berliner Stadtwerke GmbH'),
        'device_tracker.out_location': point('device_tracker.out_location', 'not_home', {
          latitude: 52.528,
          longitude: 13.372,
        }),
      },
      entities: Object.fromEntries(
        all.map((id, i) => [
          id,
          { entity_id: id, device_id: 'out', platform: 'enbw_chargestations', translation_key: keys[i] },
        ]),
      ),
      devices: { out: { id: 'out', name: address } },
    };
    const outage = { ...live, states: Object.fromEntries(all.map((id) => [id, point(id, 'unavailable')])) };
    const about = (h: HomeAssistant, names = {}) =>
      groupStations(h, ids, names, { [address]: 1 }).map(({ points, ...station }) => [station, points.length]);
    // A page opened during the outage: EnBW names the device by the address, so own settings still find their site.
    expect(about(outage, { [address]: 'Office' })).toMatchObject([[{ key: address, name: 'Office', spaces: 1 }, 2]]);

    const before = about(live);
    expect(before).toMatchObject([[{ name: 'Berliner Stadtwerke', spaces: 1, latitude: 52.528 }, 2]]);
    expect(about(outage)).toEqual(before);
    expect(about(outage, { [address]: 'Office' })).toMatchObject([[{ name: 'Office' }, 2]]);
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
    expect(text).toMatch(/\d+ Std\. Belegt/);
    expect(text).toContain('DE*BER*E0001*02');
    expect([...root.querySelectorAll('.evse-id strong')].map((s) => s.textContent)).toContain('02');
    const link = root.querySelector<HTMLAnchorElement>('a.address')!;
    expect(link.textContent).toBe('Alexanderplatz 1, 10178 Berlin');
    expect(link.target).toBe('_blank');
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    expect(root.querySelectorAll('.station')).toHaveLength(1);
  });

  it('warns about every missing entity of a device that has none in the states (an integration that did not load)', async () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.gone_1', 'sensor.gone_2'] });
    card.hass = {
      ...hass,
      entities: {
        ...hass.entities,
        'sensor.gone_1': { entity_id: 'sensor.gone_1', device_id: 'g', platform: 'chargecloud' },
        'sensor.gone_2': { entity_id: 'sensor.gone_2', device_id: 'g', platform: 'chargecloud' },
      },
      devices: { ...hass.devices, g: { id: 'g', name: 'Gone' } },
    };
    document.body.append(card);
    await card.updateComplete;
    const warnings = [...card.shadowRoot!.querySelectorAll('.warning')].map((w) => w.textContent?.trim());
    expect(warnings).toEqual(['Entität nicht gefunden: sensor.gone_1', 'Entität nicht gefunden: sensor.gone_2']);
    expect(card.shadowRoot!.querySelectorAll('.station')).toHaveLength(1);
  });

  it('counts occupied-since from the history, not from last_changed', async () => {
    const root = await render({ entities: ['sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    expect(root.querySelector('.since')?.textContent).toBe('6 Std.');
    expect(root.querySelector('.since')?.getAttribute('title')).toBe('seit 6 Std.');
  });

  it('reads a week of history for the estimates of free_soon, the bars period otherwise', async () => {
    const reach = async (config: Record<string, unknown>) => {
      let start = '';
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'], ...config });
      card.hass = {
        ...hass,
        callWS: async <T>(message: Record<string, unknown>) => ((start = String(message.start_time)), history) as T,
      };
      document.body.append(card);
      await new Promise((resolve) => setTimeout(resolve));
      card.remove();
      return Math.round((Date.now() - Date.parse(start)) / hour);
    };
    expect(await reach({})).toBe(24);
    expect(await reach({ free_soon: true })).toBe(168);
    expect(await reach({ free_soon: true, trend_hours: 168 })).toBe(168);
  });

  it('adds a status change to the history it holds, without asking the recorder again', async () => {
    let calls = 0;
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'] });
    card.hass = { ...hass, callWS: async <T>() => (calls++, history) as T };
    document.body.append(card);
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    // The car leaves: free since a minute, from the occupied run in the history.
    const b = { ...hass.states['sensor.b'], state: 'AVAILABLE', last_changed: new Date(now - 60_000).toISOString() };
    card.hass = { ...card.hass, states: { ...hass.states, 'sensor.b': b } };
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    expect(calls).toBe(1);
    expect(card.shadowRoot!.querySelector('.since.fresh')?.textContent).toBe('seit 1 Min.');
    card.remove();
  });

  it('asks once after a restart, whose new change time the recorder has no entry for', async () => {
    let calls = 0;
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b'] });
    const restarted = { ...hass.states['sensor.a'], last_changed: new Date(now - 10 * 60_000).toISOString() };
    const states = { ...hass.states, 'sensor.a': restarted };
    card.hass = { ...hass, states, callWS: async <T>() => (calls++, history) as T };
    document.body.append(card);
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    // The other point changes: sensor.a still shows the status of its last entry, but that is no car swap.
    const b = { ...hass.states['sensor.b'], state: 'AVAILABLE', last_changed: new Date(now - 60_000).toISOString() };
    card.hass = { ...card.hass, states: { ...states, 'sensor.b': b } };
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    expect(calls).toBe(1);
    card.remove();
  });

  it('reads no history for tiles and for compact rows without bars, which show nothing from it', async () => {
    const queries = async (config: Record<string, unknown>) => {
      let calls = 0;
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.hass = { ...hass, callWS: async <T>() => (calls++, history) as T };
      const set = (more: object) => card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'], ...more });
      set(config);
      document.body.append(card);
      await new Promise((resolve) => setTimeout(resolve));
      const before = calls;
      // Switched to the list in the editor, it reads it.
      set({});
      await new Promise((resolve) => setTimeout(resolve));
      card.remove();
      return [before, calls - before];
    };
    expect(await queries({ layout: 'tile' })).toEqual([0, 1]);
    expect(await queries({ layout: 'compact', trend: false })).toEqual([0, 1]);
    expect(await queries({ layout: 'compact' })).toEqual([1, 1]);
  });

  it('names the last status a point told while it tells none, e.g. out of order before a restart', async () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'] });
    const quiet = {
      ...hass.states['sensor.b'],
      state: 'unknown',
      last_changed: new Date(now - 46 * 60_000).toISOString(),
    };
    const before = {
      'sensor.b': [
        { s: 'AVAILABLE', lu: (now - 24 * hour) / 1000 },
        { s: 'OUTOFORDER', lu: (now - 2 * hour) / 1000 },
        { s: 'unknown', lu: (now - 46 * 60_000) / 1000 },
      ],
    };
    card.hass = { ...hass, states: { ...hass.states, 'sensor.b': quiet }, callWS: async <T>() => before as T };
    document.body.append(card);
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    const hint = card.shadowRoot!.querySelector<HTMLElement>('.point .since')!;
    expect(hint.textContent).toBe('zuletzt: Außer Betrieb');
    expect(hint.title).toBe('seit 46 Min.');
    expect(card.shadowRoot!.querySelector('.point .status')?.textContent).toBe('Keine Daten');
    card.remove();
  });

  it('reloads the history when a point changes back to its last status, so a car swap starts a new occupied-since', async () => {
    let calls = 0;
    const swap = {
      'sensor.b': [
        ...history['sensor.b'],
        { s: 'AVAILABLE', lu: (now - 2 * 60_000) / 1000 },
        { s: 'CHARGING', lu: (now - 60_000) / 1000 },
      ],
    };
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'] });
    card.hass = { ...hass, callWS: async <T>() => (calls++ ? swap : history) as T };
    document.body.append(card);
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.since')?.textContent).toBe('6 Std.');
    const b = { ...hass.states['sensor.b'], last_changed: new Date(now - 60_000).toISOString() };
    card.hass = { ...card.hass, states: { ...hass.states, 'sensor.b': b } };
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
    expect(calls).toBe(2);
    expect(card.shadowRoot!.querySelector('.since')?.textContent).toBe('1 Min.');
    card.remove();
  });

  it('shows in green for how long a point is free after it was occupied, 5 minutes or as set', async () => {
    const freed = (ago: number, options: Record<string, unknown>) => {
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.b'], ...options });
      const b = { ...hass.states['sensor.b'], state: 'AVAILABLE', last_changed: new Date(now - ago).toISOString() };
      card.hass = { ...hass, states: { ...hass.states, 'sensor.b': b } };
      document.body.append(card);
      return card;
    };
    for (const [ago, text] of [
      [2 * 60_000, 'seit 2 Min.'],
      [6 * 60_000, undefined],
    ] as const) {
      const card = freed(ago, {});
      await new Promise((resolve) => setTimeout(resolve));
      await card.updateComplete;
      expect(card.shadowRoot!.querySelector('.since.fresh')?.textContent).toBe(text);
    }
    // The user's own span: longer, or never.
    for (const [minutes, text] of [
      [10, 'seit 6 Min.'],
      [0, undefined],
    ] as const) {
      const card = freed(6 * 60_000, { just_freed_minutes: minutes });
      await new Promise((resolve) => setTimeout(resolve));
      await card.updateComplete;
      expect(card.shadowRoot!.querySelector('.since.fresh')?.textContent).toBe(text);
    }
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
    // Not "0 von 1 frei": nothing says the point is taken.
    expect(root.querySelector('.station .summary')?.textContent?.trim()).toBe('Status unbekannt');
    delete hass.states['sensor.d'];
  });

  // Slot edges follow Date.now(); pin it to the fixtures' clock so a few ms of test time do not shift them.
  const pinClock = () => vi.useFakeTimers({ toFake: ['Date'], now });
  afterEach(() => vi.useRealTimers());

  const bars = (root: ShadowRoot) =>
    [...root.querySelectorAll('svg.trend rect')].map((r) => [r.getAttribute('style'), r.getAttribute('height')]);
  const shade = (mix: string) => `fill: color-mix(in oklch, ${mix})`;
  const green = shade('var(--cs-occupied) 0%, var(--cs-available)');
  // Half free is two thirds of the way to yellow, which sits at a quarter free.
  const yellow = shade('var(--cs-occupied) 66.7%, var(--cs-available)');
  const red = shade('var(--cs-full) 100%, var(--cs-occupied)');

  it('draws 24 bars of the average free count from the recorder history', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (root.host as ChargeSpotCard).updateComplete;
    // Both free until 6 h ago, then one: full green bars, then half bars, mostly yellow, like the dialog's site timeline.
    expect(bars(root)).toEqual([...Array(18).fill([green, '20']), ...Array(6).fill([yellow, '11'])]);
    expect(root.querySelector('svg.trend rect:last-child title')?.textContent).toMatch(/im Schnitt 1 von 2 frei$/);

    // None free: red, busy or out of order alike.
    const single = await render({ entities: ['sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (single.host as ChargeSpotCard).updateComplete;
    expect(bars(single).slice(-6)).toEqual(Array(6).fill([red, '2']));

    Object.assign(history, {
      'sensor.c': [
        { s: 'AVAILABLE', lu: (now - 24 * hour) / 1000 },
        { s: 'OUTOFORDER', lu: (now - 6 * hour) / 1000 },
      ],
    });
    const broken = await render({ entities: ['sensor.c'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (broken.host as ChargeSpotCard).updateComplete;
    expect(bars(broken).slice(-6)).toEqual(Array(6).fill([red, '2']));

    // The provider tells nothing (Fastned via EnBW: all unknown): grey, not red.
    (history as Record<string, { s: string; lu: number }[]>)['sensor.c'][1].s = 'UNKNOWN';
    const silent = await render({ entities: ['sensor.c'] });
    await new Promise((resolve) => setTimeout(resolve));
    await (silent.host as ChargeSpotCard).updateComplete;
    expect(bars(silent).slice(-6)).toEqual(Array(6).fill(['fill: var(--cs-unknown)', '2']));
    // Its tooltip says there is no data, not "0 of 1 free".
    expect(silent.querySelector('.trend rect:last-child title')?.textContent).toMatch(/: Keine Daten$/);
    delete (history as Record<string, unknown>)['sensor.c'];
  });

  it('estimates when a busy point frees up from the finished occupations at the site', async () => {
    pinClock();
    const saved = history['sensor.b'];
    const ago = (h: number) => (now - h * hour) / 1000;
    // Charging for 8 h, 8 h and 45 min before; charging again for 6 h: the median says 2 h to go.
    history['sensor.b'] = [
      { s: 'AVAILABLE', lu: ago(24) },
      { s: 'CHARGING', lu: ago(23) },
      { s: 'AVAILABLE', lu: ago(15) },
      { s: 'CHARGING', lu: ago(14.9) },
      { s: 'AVAILABLE', lu: ago(6.9) },
      { s: 'CHARGING', lu: ago(6.8) },
      { s: 'AVAILABLE', lu: ago(6.05) },
      { s: 'CHARGING', lu: ago(6) },
    ];
    try {
      const root = await render({ entities: ['sensor.b'], free_soon: true });
      await new Promise((resolve) => setTimeout(resolve));
      await (root.host as ChargeSpotCard).updateComplete;
      const soon = root.querySelector('.point .soon')!;
      expect(soon.textContent).toBe('frei in ca. 2 Std.');
      expect(soon.getAttribute('title')).toBe(
        'Schätzung: ein Ladevorgang dauert hier meist 8 Std. (aus 3 Ladevorgängen)',
      );
      // None free at the site: the header says when the first one likely is.
      expect(root.querySelector('.address-row .soon')?.textContent).toBe('ein Punkt frei in ca. 2 Std.');

      // Off by default.
      const off = await render({ entities: ['sensor.b'] });
      await new Promise((resolve) => setTimeout(resolve));
      await (off.host as ChargeSpotCard).updateComplete;
      expect(off.querySelector('.soon')).toBeNull();
    } finally {
      history['sensor.b'] = saved;
    }
  });

  it('shows one row per site in the compact layout, and a tap opens its history', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.c'], layout: 'compact' });
    expect(root.querySelector('.card-content')?.classList.contains('compact')).toBe(true);
    const rows = [...root.querySelectorAll('.station.compact')];
    expect(rows.map((r) => r.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Alexanderplatz Berlin 1 von 2 frei',
      'Bahnhof 0 von 1 frei',
    ]);
    // No points, kinds or address lines.
    expect(root.querySelector('.point, .kind, .address-row')).toBeNull();
    rows[0].querySelector<HTMLButtonElement>('.header')!.click();
    const card = root.host as ChargeSpotCard;
    await card.updateComplete;
    const dialog = root.querySelector('chargespot-history') as LitElement;
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector('.dialog-title')?.textContent).toBe('Alexanderplatz Berlin');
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

  it('runs the configured tap and hold actions through Home Assistant instead', async () => {
    vi.useFakeTimers();
    const tap_action = { action: 'navigate', navigation_path: '/lovelace/car' };
    const hold_action = { action: 'more-info' };
    const root = await render({ entities: ['sensor.a'], tap_action, hold_action });
    const actions: unknown[] = [];
    root.host.addEventListener('hass-action', (e) => actions.push((e as CustomEvent).detail));
    const button = root.querySelector<HTMLButtonElement>('.point')!;
    button.click();
    button.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(500);
    button.dispatchEvent(new Event('pointerup'));
    // The click that ends a hold does not tap as well.
    button.click();
    vi.useRealTimers();
    const config = { entity: 'sensor.a', tap_action, hold_action };
    expect(actions).toEqual([
      { config, action: 'tap' },
      { config, action: 'hold' },
    ]);
  });

  it('stubs a new card with the first site', () => {
    expect(ChargeSpotCard.getStubConfig(hass)).toEqual({ entities: ['sensor.a', 'sensor.b'] });
    expect(ChargeSpotCard.getStubConfig()).toEqual({ entities: [] });
    // The picker preview calls it with HA's own entity lists, which must not end up in the config.
    const stub = ChargeSpotCard.getStubConfig as (...args: unknown[]) => unknown;
    expect(stub(hass, ['light.x'], ['sensor.y'])).toEqual({ entities: ['sensor.a', 'sensor.b'] });
  });

  it('suggests itself in the picker with the whole site of a chargecloud sensor', () => {
    const suggestion = ChargeSpotCard.getEntitySuggestion(hass, 'sensor.b');
    expect(suggestion).toEqual({ config: { type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.b'] } });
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
    await new Promise((r) => setTimeout(r, 2200));
    await card.updateComplete;
    expect(changed()).toEqual([]);
  });

  it('counts no more points as free than cars still fit where the parking spaces are set', async () => {
    // Alexanderplatz: one point free, one charging; with one space the car there takes it.
    const ALEXANDERPLATZ = 'Alexanderplatz 1, 10178 Berlin';
    const full = await render({
      entities: ['sensor.a', 'sensor.b', 'sensor.c'],
      spaces: { [ALEXANDERPLATZ]: 1 },
      title_summary: true,
    });
    const summary = full.querySelector<HTMLElement>('.station .summary')!;
    expect(summary.textContent!.trim()).toBe('0 von 1 frei');
    expect(summary.classList.contains('occupied')).toBe(true);
    expect(full.querySelector('.navigate')).toBeNull();
    // The title's count adds the sites up: no space at Alexanderplatz, Bahnhof's one point out of order.
    expect(full.querySelector('.card-header .summary')?.textContent?.trim()).toBe('0 von 2 frei');
    // The free plug itself still says so.
    expect([...full.querySelectorAll('.point .status')].map((e) => e.textContent)).toContain('Frei');
    // Room for two: the free point counts again.
    const room = await render({ entities: ['sensor.a', 'sensor.b'], spaces: { [ALEXANDERPLATZ]: 2 } });
    expect(room.querySelector('.station .summary')?.textContent?.trim()).toBe('1 von 2 frei');
    // More spaces than plugs: the count is out of the plugs, as in the history.
    const many = await render({ entities: ['sensor.a', 'sensor.b'], spaces: { [ALEXANDERPLATZ]: 5 } });
    expect(many.querySelector('.station .summary')?.textContent?.trim()).toBe('1 von 2 frei');
  });

  it('leaves out points that do not fit the plug and power filter, and says so when none fits', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'], plugs: ['CCS'] });
    expect(root.querySelectorAll('.point')).toHaveLength(1);
    expect(root.querySelector('.summary')?.textContent?.trim()).toBe('0 von 1 frei');
    // A missing entity beside them does not hide why nothing is shown.
    const none = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.missing'], min_power: 400 });
    expect(none.textContent).toContain('Kein Ladepunkt passt zum Stecker- und Leistungsfilter.');
    expect(none.textContent).toContain('Entität nicht gefunden: sensor.missing');
  });

  it('keeps a point without data in a filtered card, as "no data"', async () => {
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({
      type: 'custom:chargespot-card',
      entities: ['sensor.a', 'sensor.b', 'sensor.quiet'],
      min_power: 100,
    });
    // Unavailable: Home Assistant drops the connectors with every other attribute of the integration.
    card.hass = {
      ...hass,
      states: { ...hass.states, 'sensor.quiet': point('sensor.quiet', 'unavailable') },
      entities: {
        ...hass.entities,
        'sensor.quiet': { entity_id: 'sensor.quiet', device_id: 'd3', platform: 'chargecloud' },
      },
      devices: { ...hass.devices, d3: { id: 'd3', name: 'Alexanderplatz' } },
    };
    document.body.append(card);
    await card.updateComplete;
    const root = card.shadowRoot!;
    // The 22 kW point tells its power and stays out.
    expect([...root.querySelectorAll('.point .status')].map((s) => s.textContent)).toEqual(['Belegt', 'Keine Daten']);
    expect(root.querySelector('.summary')?.textContent?.trim()).toBe('0 von 2 frei');
  });

  it("greys out a site beyond the car's range, in miles too", async () => {
    expect(rangeKm(point('sensor.range', '10', { unit_of_measurement: 'mi' }))).toBeCloseTo(16.09, 2);
    expect(rangeKm(point('sensor.range', 'unavailable'))).toBeUndefined();
    const card = document.createElement('chargespot-card') as ChargeSpotCard;
    card.setConfig({
      type: 'custom:chargespot-card',
      entities: ['sensor.c'],
      distance_from: 'zone.home',
      range_entity: 'sensor.range',
    });
    // Europaplatz is about 2.8 km from home: out of a 2 km range, within 5 km.
    const withRange = (km: string) => ({
      ...hass,
      states: { ...hass.states, 'sensor.range': point('sensor.range', km, { unit_of_measurement: 'km' }) },
    });
    card.hass = withRange('2');
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.station')!.classList.contains('far')).toBe(true);
    expect(card.shadowRoot!.querySelector('.far-label')?.textContent).toBe('außer Reichweite');
    card.hass = withRange('5');
    await card.updateComplete;
    expect(card.shadowRoot!.querySelector('.far')).toBeNull();
    card.remove();
  });

  it('offers route guidance only at a site with a free point', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.c'] });
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a.navigate')];
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=Alexanderplatz%201%2C%2010178%20Berlin',
    );
    expect(links[0].textContent?.trim()).toBe('Navigieren');
    const off = await render({ entities: ['sensor.a', 'sensor.b'], navigate: false });
    expect(off.querySelector('a.navigate')).toBeNull();
  });

  it('shows a tile per site, and a tap opens the history of its points', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.c'], layout: 'tile' });
    const tiles = [...root.querySelectorAll<HTMLButtonElement>('.tile')];
    expect(tiles.map((t) => t.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      'Alexanderplatz Berlin 1 von 2 frei',
      'Bahnhof 0 von 1 frei',
    ]);
    // Its only point is out of order: its own grey, not the orange of a busy site.
    expect(tiles[1].classList.contains('out_of_order')).toBe(true);
    // A working site's icon takes its share of free points as colour (half free: mostly yellow); out of order keeps its grey.
    expect(tiles[0].getAttribute('style')).toBe(
      '--cs-shade: color-mix(in oklch, var(--cs-occupied) 66.7%, var(--cs-available))',
    );
    expect(tiles[1].getAttribute('style')).toBeNull();
    tiles[0].click();
    const card = root.host as ChargeSpotCard;
    await card.updateComplete;
    const history = root.querySelector('chargespot-history') as LitElement;
    await history.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
    await history.updateComplete;
    const dialog = history.shadowRoot!.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('.dialog-title')?.textContent).toBe('Alexanderplatz Berlin');
    // The whole site first (one point stayed free: never full), then each point with its current status as a dot.
    const lanes = [...dialog.querySelectorAll('.lane')];
    expect(lanes.map((l) => l.querySelector('.lane-name')?.textContent?.trim())).toEqual([
      'Ganzer Standort',
      'Type 2 · 01',
      'CCS · CHAdeMO · 02',
    ]);
    // One car came in the period; one session is too few for a typical length.
    // Each piece of the stats: icon, short value, the whole sentence as its tooltip.
    const parts = (lane: Element) =>
      [...lane.querySelectorAll('.lane-stats .part')].map((p) => [
        p.querySelector('ha-icon') ? (p.querySelector('ha-icon') as unknown as { icon: string }).icon : null,
        p.textContent?.trim(),
        p.getAttribute('data-tip'),
      ]);
    expect(parts(lanes[0])).toEqual([
      [null, 'nie voll belegt', null],
      ['mdi:car-electric-outline', '1', '1 Ladevorgang'],
    ]);
    // A fade of half-hour averages, green while both were free, the occupied colour once one was taken.
    const stops = [...lanes[0].querySelectorAll('stop')].map((stop) => stop.getAttribute('style'));
    expect(stops).toHaveLength(48);
    expect(stops[0]).toBe('stop-color: color-mix(in oklch, var(--cs-occupied) 0%, var(--cs-available))');
    expect(stops[47]).toBe('stop-color: color-mix(in oklch, var(--cs-occupied) 66.7%, var(--cs-available))');
    expect(lanes[0].querySelector('rect.hit:last-child')?.getAttribute('data-tip')).toMatch(/im Schnitt 1 von 2 frei$/);
    expect(lanes.map((l) => l.querySelector('.dot')?.getAttribute('class'))).toEqual([
      undefined,
      'dot available',
      'dot occupied',
    ]);
    expect(lanes[1].querySelector('.lane-stats')?.textContent?.trim()).toBe('nicht belegt');
    expect(parts(lanes[2]).map(([icon, text]) => [icon, text?.replace(/\s/g, ' ')])).toEqual([
      ['mdi:timer-outline', '6h (25 %)'],
      ['mdi:arrow-expand-horizontal', '6h'],
      ['mdi:car-electric-outline', '1'],
    ]);
    expect(parts(lanes[2])[0][2]?.replace(/\s/g, ' ')).toBe('6 Std. belegt, 25 % der Zeit');
    expect([...lanes[2].querySelectorAll('rect')].map((r) => r.getAttribute('class'))).toEqual([
      'available',
      'occupied',
    ]);
    // Hover: status and length first, then the time; a span still going on ends "now".
    const last = lanes[2].querySelector('rect:last-child')!;
    expect(last.getAttribute('data-tip')).toMatch(/^Belegt · 6 Std\.\n\d\d:\d\d–jetzt$/);
    // Our own tooltip shows it at once, and goes when the pointer leaves the dialog.
    const tip = dialog.querySelector<HTMLElement>('.tip')!;
    expect(tip.hidden).toBe(true);
    last.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 50, clientY: 50 }));
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(last.getAttribute('data-tip'));
    dialog.dispatchEvent(new MouseEvent('pointerleave'));
    expect(tip.hidden).toBe(true);
    // Ticks every 6 hours, "now" at the end; the typical day only in the 7-day view.
    expect(dialog.querySelectorAll('.axis .tick').length).toBeGreaterThanOrEqual(3);
    expect(dialog.querySelector('.axis .now')?.textContent).toBe('jetzt');
    // Below the lanes, what each icon stands for.
    expect([...dialog.querySelectorAll('.legend span')].map((s) => s.textContent?.trim())).toEqual([
      'Zeit voll',
      'Zeit belegt',
      'längste am Stück',
      'Ladevorgänge',
      'übliche Ladedauer',
    ]);
    expect(dialog.querySelector('.typical')).toBeNull();
    dialog.querySelectorAll<HTMLButtonElement>('.period')[1].click();
    await new Promise((resolve) => setTimeout(resolve));
    await history.updateComplete;
    // A cell per weekday and hour with history (the last day reaches into 25 hour cells), and the current hour framed.
    expect(dialog.querySelectorAll('.typical rect:not(.now)')).toHaveLength(25);
    expect(dialog.querySelectorAll('.typical rect.now')).toHaveLength(1);
    expect(dialog.querySelectorAll('.typical .days span')).toHaveLength(7);
    expect(dialog.querySelector('.typical rect')?.getAttribute('data-tip')).toMatch(
      /^\S+ \d+ Uhr: im Schnitt 2 von 2 frei · 0\s?% der Zeit voll$/,
    );
    // All free: green, on the same scale as the site timeline.
    expect(dialog.querySelector('.typical rect')?.getAttribute('style')).toBe(
      'fill: color-mix(in oklch, var(--cs-occupied) 0%, var(--cs-available))',
    );
    // The colour scale under it, from none to all points free.
    expect(dialog.querySelector('.scale')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('0 frei 2 frei');
    dialog.querySelector<HTMLButtonElement>('.close')!.click();
    await card.updateComplete;
    expect(root.querySelector('chargespot-history')).toBeNull();
    // A point out of order all along says so, not "not occupied" (which reads as free).
    tiles[1].click();
    await card.updateComplete;
    const broken = root.querySelector('chargespot-history') as LitElement;
    await broken.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
    await broken.updateComplete;
    expect(broken.shadowRoot!.querySelector('.lane .lane-stats')?.textContent?.trim()).toBe('Außer Betrieb');
  });

  it('puts a change onto the open dialog, so a lane ends in the status its dot shows', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b'], layout: 'tile' });
    root.querySelector<HTMLButtonElement>('.tile')!.click();
    const card = root.host as ChargeSpotCard;
    await card.updateComplete;
    const history = root.querySelector('chargespot-history') as LitElement;
    await history.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
    await history.updateComplete;
    const end = () =>
      [...history.shadowRoot!.querySelectorAll('.lane')][1].querySelector('rect:last-child')?.getAttribute('class');
    expect(end()).toBe('available');
    // A car arrived an hour ago; the other point's state matches its history (a mismatch would read as a car swap and
    // query the history again).
    const { 'sensor.a': a, 'sensor.b': b } = card.hass.states;
    card.hass = {
      ...card.hass,
      states: {
        ...card.hass.states,
        'sensor.a': { ...a, state: 'CHARGING', last_changed: new Date(now - hour).toISOString() },
        'sensor.b': { ...b, last_changed: new Date(now - 6 * hour).toISOString() },
      },
    };
    await card.updateComplete;
    await history.updateComplete;
    await history.updateComplete;
    expect(end()).toBe('occupied');
  });

  it('keeps the dialog and the own name through an outage, and does not reopen the dialog of a site that went', async () => {
    const names = { 'Alexanderplatz 1, 10178 Berlin': 'Office' };
    const root = await render({ entities: ['sensor.a', 'sensor.b'], names });
    const card = root.host as ChargeSpotCard;
    const show = async (states: HomeAssistant['states']) => {
      card.hass = { ...hass, states };
      await card.updateComplete;
      await card.updateComplete;
      const dialog = root.querySelector('chargespot-history') as (LitElement & { station: Station }) | null;
      return [root.querySelector('.header .name')?.textContent, dialog?.station.name];
    };
    root.querySelector<HTMLElement>('.summary')!.click();
    expect(await show(hass.states)).toEqual(['Office', 'Office']);
    const last_changed = new Date().toISOString();
    const quiet = Object.fromEntries(
      ['sensor.a', 'sensor.b'].map((id) => [id, { ...point(id, 'unavailable'), last_changed }]),
    );
    expect(await show(quiet)).toEqual(['Office', 'Office']);
    // The entities themselves are gone: the dialog closes and stays closed.
    expect(await show({})).toEqual([undefined, undefined]);
    expect(await show(hass.states)).toEqual(['Office', undefined]);
  });

  it('opens the history dialog from the trend in the site header', async () => {
    pinClock();
    const root = await render({ entities: ['sensor.a', 'sensor.b'] });
    await new Promise((resolve) => setTimeout(resolve));
    const card = root.host as ChargeSpotCard;
    await card.updateComplete;
    root.querySelector<HTMLButtonElement>('.trend-button')!.click();
    await card.updateComplete;
    const history = root.querySelector('chargespot-history') as LitElement;
    await history.updateComplete;
    expect(history.shadowRoot!.querySelector('.dialog-title')?.textContent).toBe('Alexanderplatz Berlin');
    // The header's fold button is not the trend's: the site stays as it was.
    expect(root.querySelector('.header')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('counts the sessions of a site in its stats tab: by length, by hour, by point and as a list', async () => {
    const min = 60_000;
    const at = (ms: number) => (now - ms) / 1000;
    const week = {
      // Two finished sessions of 30 and 10 minutes.
      'sensor.a': [
        { s: 'AVAILABLE', lu: at(24 * hour) },
        { s: 'CHARGING', lu: at(10 * hour) },
        { s: 'AVAILABLE', lu: at(10 * hour - 30 * min) },
        { s: 'CHARGING', lu: at(5 * hour) },
        { s: 'AVAILABLE', lu: at(5 * hour - 10 * min) },
      ],
      // One already on when the history begins (lasting at least 4 h), one still on for 2 h.
      'sensor.b': [
        { s: 'CHARGING', lu: at(24 * hour) },
        { s: 'AVAILABLE', lu: at(20 * hour) },
        { s: 'CHARGING', lu: at(2 * hour) },
      ],
    };
    const root = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.c'], title_summary: true });
    const card = root.host as ChargeSpotCard;
    card.hass = { ...hass, callWS: async <T>() => week as T };
    const open = async (button: string) => {
      root.querySelector<HTMLButtonElement>(button)!.click();
      await card.updateComplete;
      const dialog = root.querySelector('chargespot-history') as LitElement;
      await dialog.updateComplete;
      dialog.shadowRoot!.querySelectorAll<HTMLButtonElement>('.period')[2].click();
      await new Promise((resolve) => setTimeout(resolve));
      await dialog.updateComplete;
      return dialog.shadowRoot!;
    };
    const texts = (dialog: ShadowRoot, selector: string) =>
      [...dialog.querySelectorAll(selector)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());

    let queries = 0;
    card.hass = { ...hass, callWS: async <T>() => (queries++, week) as T };
    const site = await open('.station .summary');
    expect(site.querySelector('.dialog-head .period.active')?.getAttribute('aria-label')).toBe('Statistik');
    // The day, then the week for the stats; back to "7 days" reads no third time.
    expect(queries).toBe(2);
    site.querySelectorAll<HTMLButtonElement>('.dialog-head .period')[1].click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(queries).toBe(2);
    site.querySelectorAll<HTMLButtonElement>('.dialog-head .period')[2].click();
    await (root.querySelector('chargespot-history') as LitElement).updateComplete;
    // Both points ran into each other never: the site was never full.
    expect(texts(site, '.figure .value')).toEqual(['4', '20 Min.', '30 Min.', '0 %']);
    // The history begins a day ago, not a week: from when, and the sessions a day.
    expect(texts(site, '.stats-period')[0]).toMatch(/^seit .+ · Ø 4 pro Tag$/);
    expect(texts(site, '.bar-value')).toEqual(['1 (50 %)', '0 (0 %)', '1 (50 %)', '0 (0 %)', '0 (0 %)', '0 (0 %)']);
    expect(site.querySelectorAll('.arrivals rect[data-tip]')).toHaveLength(24);
    // The days the history covers, how often full per hour, and a fault share per point.
    expect(site.querySelectorAll('.per-day rect')).toHaveLength(2);
    expect(site.querySelectorAll('.full-hours rect').length).toBeGreaterThan(0);
    expect(texts(site, '.stats-note')[0]).toMatch(
      /^Am ehesten frei: .+ · am vollsten um .+$|^In diesem Zeitraum zu keiner Stunde voll$/,
    );
    expect(site.querySelectorAll('.ranking .rank-stat')).toHaveLength(8);
    expect([...site.querySelectorAll('.ranking + .legend span')].map((s) => s.textContent?.trim())).toEqual([
      'Ladevorgänge',
      'übliche Ladedauer',
      'Zeit belegt',
      'Störung',
    ]);
    expect(texts(site, 'h3')).toContain('Nach Ladepunkt');
    expect(site.querySelectorAll('.rank-name')).toHaveLength(2);
    // Sorted by typical length, the point without one goes last; the bars follow the sort.
    site.querySelector<HTMLButtonElement>('[aria-label="Nach typischer Dauer sortieren"]')!.click();
    await (root.querySelector('chargespot-history') as LitElement).updateComplete;
    expect(texts(site, '.rank-typical')).toEqual(['20 Min.', '–']);
    expect([...site.querySelectorAll<HTMLElement>('.ranking .bar span')].map((b) => b.style.width)).toEqual([
      '100%',
      '0%',
    ]);
    // Latest first, the one already on when the history begins last.
    expect(texts(site, '.session-length')).toEqual(['2h läuft', '10 Min.', '30 Min.', '≥ 4h']);
    expect(texts(site, '.session-when')[3]).toBe('schon vorher');
    // Longest first: the one already on, then the one going on, then the finished ones.
    site.querySelectorAll<HTMLButtonElement>('.list-head .period')[1].click();
    await (root.querySelector('chargespot-history') as LitElement).updateComplete;
    expect(texts(site, '.session-length')).toEqual(['≥ 4h', '2h läuft', '30 Min.', '10 Min.']);
    site.querySelector<HTMLButtonElement>('.close')!.click();
    await card.updateComplete;

    // From the title's chip: a row per site.
    const sites = await open('.card-header .summary');
    expect(texts(sites, 'h3')).toContain('Nach Standort');
    expect(texts(sites, '.rank-name')).toEqual(['Alexanderplatz Berlin', 'Bahnhof']);
    // Across sites, how often a site was full on average; Bahnhof without a history does not count.
    expect(texts(sites, '.figure .value')[3]).toBe('Ø 0 %');
    expect(sites.querySelectorAll('.figure')[3].getAttribute('data-tip')).toMatch(
      /^Ein Standort war im Schnitt 0\s% der Zeit voll\.$/,
    );
    // Across sites the list names the point too.
    expect(texts(sites, '.session-name').every((name) => name.startsWith('Alexanderplatz Berlin · '))).toBe(true);
  });

  it("opens the history from the site's count too, with the trend switched off", async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b'], trend: false });
    const card = root.host as ChargeSpotCard;
    expect(root.querySelector('.trend-button')).toBeNull();
    const count = root.querySelector<HTMLButtonElement>('.station .summary')!;
    expect(count.title).toBe('Verlauf anzeigen');
    count.click();
    await card.updateComplete;
    const history = root.querySelector('chargespot-history') as LitElement;
    await history.updateComplete;
    expect(history.shadowRoot!.querySelector('.dialog-title')?.textContent).toBe('Alexanderplatz Berlin');
  });

  it('hides sites without a free point, and says so when none is left', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.c', 'sensor.missing'], only_free: true });
    const text = root.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Alexanderplatz Berlin');
    expect(text).not.toContain('Bahnhof');
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    const none = await render({ entities: ['sensor.c', 'sensor.missing'], only_free: true });
    expect(none.textContent).toContain('Gerade hat kein Standort einen freien Ladepunkt.');
    expect(none.textContent).toContain('Entität nicht gefunden: sensor.missing');
  });

  it('counts hidden sites in the title and its history, and shows them on request', async () => {
    const root = await render({ entities: ['sensor.a', 'sensor.b', 'sensor.c'], only_free: true, title_summary: true });
    const card = root.host as ChargeSpotCard;
    const names = () => [...root.querySelectorAll('.station .name')].map((n) => n.textContent);
    expect(names()).toEqual(['Alexanderplatz Berlin']);
    // Bahnhof is hidden, not gone: the title counts its point too.
    expect(root.querySelector('.card-header .summary')?.textContent?.trim()).toBe('1 von 3 frei');
    const note = () => root.querySelector('.hidden-note')!.textContent!.replace(/\s+/g, ' ').trim();
    // The dot before the link is drawn by CSS, not text.
    expect(note()).toBe('1 Standort ohne freien Ladepunkt ausgeblendet Anzeigen');
    root.querySelector<HTMLButtonElement>('.hidden-note button')!.click();
    await card.updateComplete;
    expect(names()).toEqual(['Alexanderplatz Berlin', 'Bahnhof']);
    expect(note()).toBe('1 Standort ohne freien Ladepunkt Ausblenden');
    // The history of all sites covers the hidden one as well.
    root.querySelector<HTMLButtonElement>('.hidden-note button')!.click();
    await card.updateComplete;
    root.querySelector<HTMLButtonElement>('.card-header .summary')!.click();
    await card.updateComplete;
    const dialog = root.querySelector('chargespot-history') as LitElement & { sites: { name: string }[] };
    expect(dialog.sites.map((s) => s.name)).toEqual(['Alexanderplatz Berlin', 'Bahnhof']);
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

  it('asks for the full width for the list and compact rows, half for tiles', () => {
    const grid = (layout?: 'list' | 'tile' | 'compact') => {
      const card = document.createElement('chargespot-card') as ChargeSpotCard;
      card.setConfig({ type: 'custom:chargespot-card', entities: [], ...(layout ? { layout } : {}) });
      return card.getGridOptions().columns;
    };
    expect([grid(), grid('compact'), grid('tile')]).toEqual([12, 12, 6]);
  });

  it('registers itself in the card picker', () => {
    expect(window.customCards?.some((c) => c.type === 'chargespot-card')).toBe(true);
  });
});

describe('ChargeSpotCardEditor', () => {
  type Field = { name: string; schema?: Field[]; selector?: { select?: { options: { label: string }[] } } };
  async function fields(config: Record<string, unknown>): Promise<Field[]> {
    const editor = new ChargeSpotCardEditor();
    editor.hass = hass;
    editor.setConfig({ type: 'custom:chargespot-card', entities: [], ...config });
    document.body.append(editor);
    await editor.updateComplete;
    const form = editor.shadowRoot!.querySelector('ha-form') as unknown as { schema: Field[] };
    editor.remove();
    return form.schema.flatMap((s) => s.schema ?? [s]);
  }

  it('labels the maps apps from the translations', async () => {
    const options = (await fields({})).find((s) => s.name === 'map_provider')!.selector!.select!.options;
    expect(options.map((o) => o.label)).toEqual(['Google Maps', 'Apple Maps', 'Waze']);
  });

  it('leaves out the options tiles do not use, and the period when the trend is off', async () => {
    const names = async (config: Record<string, unknown>) => (await fields(config)).map((f) => f.name);
    expect(await names({})).toEqual(
      expect.arrayContaining(['collapsed', 'trend', 'trend_hours', 'navigate', 'map_provider']),
    );
    expect(await names({ trend: false })).not.toContain('trend_hours');
    const tile = await names({ layout: 'tile' });
    expect(tile.filter((n) => ['collapsed', 'trend', 'trend_hours', 'navigate', 'map_provider'].includes(n))).toEqual(
      [],
    );
    expect(tile).toEqual(expect.arrayContaining(['distance_from', 'plugs', 'min_power']));
  });

  it('offers only the bars for compact rows, and the estimate for the list', async () => {
    const names = async (config: Record<string, unknown>) => (await fields(config)).map((f) => f.name);
    expect(await names({})).toContain('free_soon');
    const compact = await names({ layout: 'compact' });
    expect(compact).toEqual(expect.arrayContaining(['trend', 'trend_hours']));
    expect(compact.filter((n) => ['collapsed', 'navigate', 'map_provider', 'free_soon'].includes(n))).toEqual([]);
    const layouts = (await fields({})).find((f) => f.name === 'layout')!.selector!.select!.options;
    expect(layouts.map((o) => o.label)).toEqual(['Liste', 'Kacheln', 'Kompakt']);
  });

  it('offers nearest site first only with a place to measure from', async () => {
    const names = async (config: Record<string, unknown>) => (await fields(config)).map((f) => f.name);
    expect(await names({})).not.toContain('sort_by_distance');
    expect(await names({ distance_from: 'zone.home' })).toContain('sort_by_distance');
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
    editor._editSite(alex, { name: 'Office' });
    expect(config()).toMatchObject({ names: { [site]: 'Office' } });
    expect(groupStations(hass, ['sensor.a'], { [site]: 'Office' })[0].name).toBe('Office');
    // Its parking spaces, keyed the same way.
    // No more spaces than the site has points: Alexanderplatz has two.
    editor._editSite(alex, { spaces: 17 });
    expect(config()).toMatchObject({ names: { [site]: 'Office' }, spaces: { [site]: 2 } });
    editor._editSite(alex, { name: '' });
    expect(config()).not.toHaveProperty('names');
    expect(config()).toMatchObject({ spaces: { [site]: 2 } });
    editor._editSite(alex, { spaces: undefined });
    expect(config()).not.toHaveProperty('spaces');
  });

  it('writes point labels and drops cleared ones without touching others', () => {
    const { editor, config } = editorFor(['sensor.a', 'sensor.b', 'sensor.c']);
    editor._update({ labels: { 'sensor.a': 'Old', 'sensor.c': 'Elsewhere' } });
    editor._relabel('sensor.a', '');
    editor._relabel('sensor.b', 'Right');
    expect(config()).toMatchObject({ labels: { 'sensor.b': 'Right', 'sensor.c': 'Elsewhere' } });
    expect((config() as { labels: object }).labels).not.toHaveProperty('sensor.a');
  });

  it('lists a configured point no integration knows any more, so it can be removed', async () => {
    const editor = new ChargeSpotCardEditor();
    editor.hass = hass;
    editor.setConfig({ type: 'custom:chargespot-card', entities: ['sensor.a', 'sensor.gone'] });
    let config: { entities: string[] } | undefined;
    editor.addEventListener('config-changed', (e) => (config = (e as CustomEvent).detail.config));
    document.body.append(editor);
    await editor.updateComplete;
    const missing = [...editor.shadowRoot!.querySelectorAll('.missing')];
    expect(missing.map((m) => m.textContent!.trim())).toEqual(['Entität nicht gefunden: sensor.gone']);
    missing[0].querySelector('button')!.click();
    expect(config?.entities).toEqual(['sensor.a']);
    editor.remove();
  });
});

describe('ChargeSpotBadge', () => {
  async function badge(config: Record<string, unknown>): Promise<ShadowRoot> {
    const el = new ChargeSpotBadge();
    el.setConfig({ type: 'custom:chargespot-badge', entity: 'sensor.b', ...config } as never);
    el.hass = hass;
    document.body.append(el);
    await el.updateComplete;
    return el.shadowRoot!;
  }
  const text = (root: ShadowRoot) => root.querySelector('.badge')!.textContent!.replace(/\s+/g, ' ').trim();

  it('counts the whole site of the chosen point', async () => {
    const root = await badge({});
    expect(text(root)).toBe('Alexanderplatz Berlin 1 von 2 frei');
    expect(root.querySelector('.badge')!.classList.contains('available')).toBe(true);
    // One parking space, taken by the car at the other plug: none free.
    expect(text(await badge({ spaces: 1 }))).toBe('Alexanderplatz Berlin 0 von 1 frei');
    // Half free: the icon is mostly yellow, like the card's bars.
    expect(root.querySelector('.badge')!.getAttribute('style')).toContain('var(--cs-occupied) 66.7%');
  });

  it('renders again only for its own site, and for a point that turns out to stand there', async () => {
    const el = new ChargeSpotBadge();
    el.setConfig({ type: 'custom:chargespot-badge', entity: 'sensor.b' });
    const cloud = (id: string) => ({ [id]: { entity_id: id, platform: 'chargecloud' } });
    const house: HomeAssistant = {
      ...hass,
      states: { ...hass.states, 'sensor.late': point('sensor.late', 'unavailable') },
      entities: { ...hass.entities, ...cloud('sensor.c'), ...cloud('sensor.late') },
    };
    el.hass = house;
    document.body.append(el);
    await el.updateComplete;
    const renders = vi.spyOn(el as unknown as { render(): unknown }, 'render');
    const change = async (state: HassEntity) => {
      el.hass = { ...el.hass, states: { ...el.hass.states, [state.entity_id]: state } };
      await el.updateComplete;
      return renders.mock.calls.length;
    };
    // Another site's point, then one of its own, then one that had no data (and no address) until now.
    expect(await change({ ...hass.states['sensor.c'], state: 'AVAILABLE' })).toBe(0);
    expect(await change({ ...hass.states['sensor.a'], state: 'CHARGING' })).toBe(1);
    expect(await change(point('sensor.late', 'AVAILABLE', site))).toBe(2);
    expect(text(el.shadowRoot!)).toBe('Alexanderplatz Berlin 1 von 3 frei');
  });

  it('takes an own name, can hide it, and warns about a missing entity', async () => {
    expect(text(await badge({ name: 'Büro' }))).toBe('Büro 1 von 2 frei');
    expect(text(await badge({ show_name: false }))).toBe('1 von 2 frei');
    expect(text(await badge({ entity: 'sensor.gone' }))).toBe('Entität nicht gefunden: sensor.gone');
  });

  it('takes its open history along when it leaves the page, e.g. on the browser going back', async () => {
    const root = await badge({});
    root.querySelector<HTMLElement>('.badge')!.click();
    expect(document.body.querySelector('chargespot-history')).not.toBeNull();
    root.host.remove();
    expect(document.body.querySelector('chargespot-history')).toBeNull();
  });

  it('opens the history of its site on tap, stubs with a charging point and shows up in the badge picker', async () => {
    const root = await badge({});
    root.querySelector<HTMLElement>('.badge')!.click();
    const history = document.body.querySelector('chargespot-history') as LitElement & {
      station: { name: string; points: { stateObj?: { state: string } }[] };
    };
    expect(history.station.name).toBe('Alexanderplatz Berlin');
    await history.updateComplete;
    // The open dialog follows a change of state: the badge hands it on.
    const host = root.host as ChargeSpotBadge;
    const taken = { ...hass.states['sensor.a'], state: 'CHARGING', last_changed: new Date(now).toISOString() };
    host.hass = { ...hass, states: { ...hass.states, 'sensor.a': taken } };
    await host.updateComplete;
    expect(history.station.points.map((p) => p.stateObj?.state)).toEqual(['CHARGING', 'CHARGING']);
    history.shadowRoot!.querySelector('dialog')!.close();
    expect(document.body.querySelector('chargespot-history')).toBeNull();
    expect(ChargeSpotBadge.getStubConfig(hass)).toEqual({ entity: 'sensor.a' });
    expect(window.customBadges?.map((b) => b.type)).toContain('chargespot-badge');
    expect(() => new ChargeSpotBadge().setConfig({ type: 'custom:chargespot-badge' } as never)).toThrow();
  });
});

describe('ChargeSpotBadgeEditor', () => {
  it('offers one entry per site, shows any point as its site and drops default values', async () => {
    const editor = new ChargeSpotBadgeEditor();
    editor.hass = hass;
    editor.setConfig({ type: 'custom:chargespot-badge', entity: 'sensor.b' });
    let config: Record<string, unknown> | undefined;
    editor.addEventListener('config-changed', (e) => (config = (e as CustomEvent).detail.config));
    document.body.append(editor);
    await editor.updateComplete;
    const form = editor.shadowRoot!.querySelector('ha-form') as unknown as HTMLElement & {
      data: { entity: string };
      schema: { name: string; selector: { select?: { options: { value: string; label: string }[] } } }[];
    };
    expect(form.schema.find((f) => f.name === 'entity')!.selector.select!.options).toEqual([
      { value: 'sensor.a', label: 'Alexanderplatz Berlin, Alexanderplatz 1, 10178 Berlin (2 Ladepunkte)' },
    ]);
    expect(form.data.entity).toBe('sensor.a');
    form.dispatchEvent(
      new CustomEvent('value-changed', { detail: { value: { entity: 'sensor.a', name: '', show_name: true } } }),
    );
    expect(config).toEqual({ type: 'custom:chargespot-badge', entity: 'sensor.a' });
    form.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { entity: 'sensor.a', spaces: 1 } } }));
    expect(config).toEqual({ type: 'custom:chargespot-badge', entity: 'sensor.a', spaces: 1 });
    // Measuring from a place replaces the fixed site, and its spaces with it.
    form.dispatchEvent(new CustomEvent('value-changed', { detail: { value: { nearest_free_from: 'zone.home' } } }));
    expect(config).toEqual({ type: 'custom:chargespot-badge', nearest_free_from: 'zone.home' });
    await editor.updateComplete;
    expect(form.schema.map((f) => f.name)).toEqual(['nearest_free_from', 'name', 'show_name']);
    editor.remove();
  });
});

describe('ChargeSpotBadge nearest free', () => {
  const at = (lat: number) => ({ latitude: lat, longitude: 13.41 });
  const near = (aState: string): HomeAssistant => ({
    ...hass,
    states: {
      ...hass.states,
      'sensor.a': {
        ...hass.states['sensor.a'],
        state: aState,
        attributes: { ...hass.states['sensor.a'].attributes, ...at(52.53) },
      },
      'sensor.b': { ...hass.states['sensor.b'], attributes: { ...hass.states['sensor.b'].attributes, ...at(52.53) } },
    },
  });
  const show = async (h: HomeAssistant) => {
    const badge = document.createElement('chargespot-badge') as ChargeSpotBadge;
    badge.setConfig({ type: 'custom:chargespot-badge', nearest_free_from: 'zone.home' });
    badge.hass = h;
    document.body.append(badge);
    await badge.updateComplete;
    const text = badge.shadowRoot!.textContent!.replace(/\s+/g, ' ').trim();
    badge.remove();
    return text;
  };

  it('shows the nearest site with a free point and its distance, or that none is free', async () => {
    expect(await show(near('AVAILABLE'))).toBe('Alexanderplatz Berlin 1 von 2 frei · 1,1 km');
    expect(await show(near('CHARGING'))).toBe('keiner frei');
  });

  it('takes any site with a free point when the place has no position', async () => {
    const away = { ...near('AVAILABLE'), states: { ...near('AVAILABLE').states } };
    away.states['zone.home'] = point('zone.home', 'not_home');
    expect(await show(away)).toBe('Alexanderplatz Berlin 1 von 2 frei');
  });
});

describe('localize', () => {
  it('speaks the languages of the countries the integrations cover, by region too, else English', () => {
    const say = (language: string) => localize({ ...hass, language }, 'card.free', { free: 2, total: 3 });
    expect(['nl', 'es', 'fr-CH', 'it', 'de-AT', 'en-US', 'pt'].map(say)).toEqual([
      '2 van 3 vrij',
      '2 de 3 libres',
      '2 sur 3 libres',
      '2 di 3 liberi',
      '2 von 3 frei',
      '2 of 3 free',
      '2 of 3 free',
    ]);
  });
});

describe('operatorName', () => {
  it('drops legal forms and country notes, and leaves other names alone', () => {
    expect(
      [
        'Berliner Stadtwerke GmbH',
        'EDEKA Versorgungsgesellschaft mbH',
        'EnBW mobility+ AG & Co. KG',
        'Endesa',
        'Iberdrola, S.A.',
        '',
      ].map(operatorName),
    ).toEqual([
      'Berliner Stadtwerke',
      'EDEKA Versorgungsgesellschaft',
      'EnBW mobility+',
      'Endesa',
      'Iberdrola',
      undefined,
    ]);
  });
});

describe('siblings', () => {
  it('finds the entities of a device, and sees a new registry at once', () => {
    const entities = {
      'sensor.a': { entity_id: 'sensor.a', device_id: 'd1' },
      'sensor.b': { entity_id: 'sensor.b', device_id: 'd1' },
      'sensor.c': { entity_id: 'sensor.c', device_id: 'd2' },
    };
    const h = { ...hass, entities };
    expect(siblings(h, 'sensor.a').map((e) => e.entity_id)).toEqual(['sensor.a', 'sensor.b']);
    expect(siblings(h, 'sensor.missing')).toEqual([]);
    const moved = { ...h, entities: { ...entities, 'sensor.c': { entity_id: 'sensor.c', device_id: 'd1' } } };
    expect(siblings(moved, 'sensor.a').map((e) => e.entity_id)).toEqual(['sensor.a', 'sensor.b', 'sensor.c']);
  });
});

describe('renderStats', () => {
  it('measures a session already on after an outage from when the data came back, not from the start of the week', () => {
    const start = now - 7 * 24 * hour;
    const at = (h: number) => (start + h * hour) / 1000;
    // 5 hours without data, a car there when it comes back; the day before a session of 3 hours.
    const history = {
      p: [
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(80) },
        { s: 'AVAILABLE', lu: at(83) },
        { s: 'unavailable', lu: at(100) },
        { s: 'CHARGING', lu: at(105) },
        { s: 'AVAILABLE', lu: at(107) },
      ],
    };
    const el = document.createElement('div');
    const list = (order: 'latest' | 'longest') => {
      const none = () => {};
      draw(
        renderStats(
          { language: 'de' } as HomeAssistant,
          history,
          [{ name: 'p', ids: ['p'] }],
          false,
          { start, end: now },
          {
            order,
            rankBy: 'count',
            expanded: false,
            page: 0,
            onOrder: none,
            onRankBy: none,
            onExpand: none,
            onPage: none,
          },
        ),
        el,
      );
      return [...el.querySelectorAll('.session-length')].map((e) => e.textContent!.trim());
    };
    expect(list('longest')).toEqual(['3h', '≥ 2h']);
    expect(list('latest')).toEqual(['≥ 2h', '3h']);
  });

  it('pages the list of sessions and folds the ranking again', () => {
    const start = now - 7 * 24 * hour;
    const at = (h: number) => (start + h * hour) / 1000;
    // Twelve points: the first charged 25 times, every other once; 36 sessions in all.
    const history: Record<string, { s: string; lu: number }[]> = {
      p0: Array.from({ length: 25 }, (_, k) => [
        { s: 'AVAILABLE', lu: at(k * 4) },
        { s: 'CHARGING', lu: at(k * 4 + 1) },
      ]).flat(),
    };
    for (let i = 1; i < 12; i++) {
      history[`p${i}`] = [
        { s: 'AVAILABLE', lu: at(0) },
        { s: 'CHARGING', lu: at(1) },
        { s: 'AVAILABLE', lu: at(2) },
      ];
    }
    const groups = Object.keys(history).map((id) => ({ name: id, ids: [id] }));
    const pages: number[] = [];
    let folds = 0;
    const el = document.createElement('div');
    const show = (expanded: boolean, page: number) =>
      draw(
        renderStats(
          { language: 'de' } as HomeAssistant,
          history,
          groups,
          false,
          { start, end: now },
          {
            order: 'latest',
            rankBy: 'count',
            expanded,
            page,
            onOrder: () => {},
            onRankBy: () => {},
            onExpand: () => folds++,
            onPage: (p) => pages.push(p),
          },
        ),
        el,
      );
    const text = (selector: string) => el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    show(false, 0);
    expect(el.querySelectorAll('.rank-name')).toHaveLength(10);
    expect(text('.show-all')).toBe('Alle 12 anzeigen');
    expect(el.querySelectorAll('.session-when')).toHaveLength(20);
    expect(text('.pager span')).toBe('1–20 von 36');
    const [back, forward] = el.querySelectorAll<HTMLButtonElement>('.pager button');
    expect(back.disabled).toBe(true);
    forward.click();
    el.querySelector<HTMLButtonElement>('.show-all')!.click();
    expect([pages, folds]).toEqual([[1], 1]);
    // Unfolded it folds again; the last page holds the rest.
    show(true, 1);
    expect(el.querySelectorAll('.rank-name')).toHaveLength(12);
    expect(text('.show-all')).toBe('Weniger anzeigen');
    expect(el.querySelectorAll('.session-when')).toHaveLength(16);
    expect(text('.pager span')).toBe('21–36 von 36');
    expect(el.querySelectorAll<HTMLButtonElement>('.pager button')[1].disabled).toBe(true);
    // A page past the end (fewer sessions since) shows the last one.
    show(true, 5);
    expect(text('.pager span')).toBe('21–36 von 36');
  });
});
