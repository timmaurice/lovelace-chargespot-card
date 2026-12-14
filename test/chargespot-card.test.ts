import { describe, expect, it } from 'vitest';
import { availability, ChargeSpotCard, groupStations, maxPowerKw } from '../src/chargespot-card';
import { ChargeSpotCardEditor } from '../src/editor';
import type { HassEntity, HomeAssistant } from '../src/types';

const site = { address: 'Hauptstr. 1', postal_code: '41564', city: 'Kaarst' };

function point(entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity {
  return { entity_id, state, attributes, last_changed: '', last_updated: '' };
}

const hass: HomeAssistant = {
  language: 'de',
  states: {
    'sensor.a': point('sensor.a', 'AVAILABLE', {
      ...site,
      connectors: [{ standard: 'IEC_62196_T2', power_type: 'AC_3_PHASE', max_power: 22000 }],
    }),
    'sensor.b': point('sensor.b', 'CHARGING', {
      ...site,
      connectors: [
        { standard: 'IEC_62196_T2_COMBO', power_type: 'DC', max_power: 150 },
        { standard: 'CHADEMO', power_type: 'DC', max_power: 50 },
      ],
    }),
    'sensor.c': point('sensor.c', 'OUTOFORDER', { address: 'Bahnhofstr. 2', city: 'Neuss' }),
    'sensor.other': point('sensor.other', '3'),
  },
  entities: {
    'sensor.a': { entity_id: 'sensor.a', device_id: 'd1', platform: 'chargecloud' },
    'sensor.b': { entity_id: 'sensor.b', device_id: 'd1', platform: 'chargecloud' },
    'sensor.other': { entity_id: 'sensor.other', platform: 'tankerkoenig' },
  },
  devices: { d1: { id: 'd1', name: 'Rathaus', name_by_user: 'Rathaus Kaarst' } },
};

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
  it('takes the strongest connector and reads watts as kW', () => {
    expect(maxPowerKw([{ max_power: 22000 }, { max_power: 11000 }])).toBe(22);
    expect(maxPowerKw([{ max_power: 150 }])).toBe(150);
    expect(maxPowerKw([{}])).toBeUndefined();
  });
});

describe('groupStations', () => {
  it('groups points by address, keeps order and names the site after its device', () => {
    const stations = groupStations(hass, ['sensor.a', 'sensor.c', 'sensor.b', 'sensor.missing']);
    expect(stations.map((s) => [s.name, s.points.length])).toEqual([
      ['Rathaus Kaarst', 2],
      ['sensor.c', 1],
      ['sensor.missing', 1],
    ]);
    expect(stations[0].address).toBe('Hauptstr. 1, 41564 Kaarst');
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
    expect(text).toContain('Entität nicht gefunden: sensor.missing');
    expect(root.querySelectorAll('.station')).toHaveLength(1);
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
