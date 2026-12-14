import { LitElement, TemplateResult, html } from 'lit';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotCardConfig, HomeAssistant, LovelaceCardEditor } from './types.js';
import { localize } from './localize';
import { groupStations, Station, SUPPORTED_PLATFORMS } from './chargespot-card';

const EDITOR_ELEMENT_NAME = 'chargespot-card-editor';

const MAP_PROVIDERS = ['google', 'apple', 'waze'] as const;

/** Every site the supported integrations know, from all their charging point sensors. */
export function knownSites(hass: HomeAssistant, names?: Record<string, string>): Station[] {
  const entityIds = Object.values(hass.entities ?? {})
    .filter((e) => SUPPORTED_PLATFORMS.includes(e.platform ?? '') && e.entity_id.startsWith('sensor.'))
    .map((e) => e.entity_id);
  return groupStations(hass, entityIds, names);
}

/** Adds the points of newly ticked sites and drops those of unticked ones, keeping hand-picked points. */
export function applySites(entities: string[], sites: Station[], before: string[], after: string[]): string[] {
  const pointsOf = (keys: string[]) =>
    sites.filter((s) => keys.includes(s.key)).flatMap((s) => s.points.map((p) => p.entityId));
  const removed = new Set(pointsOf(before.filter((k) => !after.includes(k))));
  const kept = entities.filter((id) => !removed.has(id));
  return [...kept, ...pointsOf(after.filter((k) => !before.includes(k))).filter((id) => !kept.includes(id))];
}

const selectedSites = (sites: Station[], entities: string[]) =>
  sites.filter((s) => s.points.some((p) => entities.includes(p.entityId))).map((s) => s.key);

const schema = (hass: HomeAssistant, sites: Station[]) => [
  { name: 'title', selector: { text: {} } },
  {
    name: 'sites',
    selector: {
      select: {
        multiple: true,
        mode: 'list',
        options: sites.map((s) => ({
          value: s.key,
          label: `${s.name} (${localize(hass, s.points.length === 1 ? 'editor.point' : 'editor.points', { count: s.points.length })})`,
        })),
      },
    },
  },
  { name: 'collapsed', selector: { boolean: {} } },
  { name: 'trend', selector: { boolean: {} } },
  {
    name: 'trend_hours',
    selector: { number: { min: 1, max: 168, step: 1, mode: 'box', unit_of_measurement: 'h' } },
  },
  {
    name: 'map_provider',
    selector: {
      select: {
        mode: 'dropdown',
        options: MAP_PROVIDERS.map((value) => ({ value, label: localize(hass, `editor.map_providers.${value}`) })),
      },
    },
  },
  {
    name: 'entities',
    selector: {
      entity: {
        multiple: true,
        reorder: true,
        filter: SUPPORTED_PLATFORMS.map((integration) => ({ integration, domain: 'sensor' })),
      },
    },
  },
  { name: 'names', selector: { object: {} } },
];

export class ChargeSpotCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotCardConfig;

  public setConfig(config: ChargeSpotCardConfig): void {
    this._config = config;
  }

  private _valueChanged(ev: CustomEvent<{ value: ChargeSpotCardConfig & { sites?: string[] } }>): void {
    const { sites: picked = [], ...value } = ev.detail.value;
    const sites = knownSites(this.hass, this._config.names);
    const entities = applySites(value.entities ?? [], sites, selectedSites(sites, this._config.entities ?? []), picked);
    const config: ChargeSpotCardConfig = { ...value, entities };
    if (!config.title) delete config.title;
    if (!config.collapsed) delete config.collapsed;
    if (config.trend !== false) delete config.trend;
    if (!config.trend_hours || config.trend_hours === 24) delete config.trend_hours;
    if (!config.map_provider || config.map_provider === 'google') delete config.map_provider;
    if (!config.names || !Object.keys(config.names).length) delete config.names;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  protected render(): TemplateResult {
    if (!this.hass || !this._config) return html``;
    const sites = knownSites(this.hass, this._config.names);
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ map_provider: 'google', trend: true, trend_hours: 24, ...this._config, sites: selectedSites(sites, this._config.entities ?? []) }}
        .schema=${schema(this.hass, sites)}
        .computeLabel=${(s: { name: string }) => localize(this.hass, `editor.${s.name}`)}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
  }
}

if (!customElements.get(EDITOR_ELEMENT_NAME)) {
  customElements.define(EDITOR_ELEMENT_NAME, ChargeSpotCardEditor);
}
