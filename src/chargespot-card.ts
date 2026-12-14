import { LitElement, TemplateResult, html, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  ChargeSpotCardConfig,
  Connector,
  HassEntity,
  HomeAssistant,
  LovelaceCard,
  LovelaceCardEditor,
  LovelaceGridOptions,
} from './types.js';
import { localize } from './localize';
import styles from './styles/card.styles.scss';

export interface LovelaceHelpers {
  createCardElement(config: { type: string; [key: string]: unknown }): LovelaceCard;
}

type LovelaceCardConstructor = new () => LovelaceCard;

const ELEMENT_NAME = 'chargespot-card';
const EDITOR_ELEMENT_NAME = `${ELEMENT_NAME}-editor`;

/** Integrations whose charging point sensors the card knows. */
export const SUPPORTED_PLATFORMS: readonly string[] = ['chargecloud'];

export type Availability = 'available' | 'occupied' | 'out_of_order' | 'unknown';

// OCPI/OICP status names, which chargecloud and most public charging backends share.
const STATUS_MAP: Record<string, Availability> = {
  AVAILABLE: 'available',
  CHARGING: 'occupied',
  OCCUPIED: 'occupied',
  BLOCKED: 'occupied',
  RESERVED: 'occupied',
  OUTOFORDER: 'out_of_order',
  INOPERATIVE: 'out_of_order',
};

const PLUGS: Record<string, { label: string; icon: string }> = {
  IEC_62196_T2: { label: 'Type 2', icon: 'mdi:ev-plug-type2' },
  IEC_62196_T2_COMBO: { label: 'CCS', icon: 'mdi:ev-plug-ccs2' },
  CHADEMO: { label: 'CHAdeMO', icon: 'mdi:ev-plug-chademo' },
  TESLA: { label: 'Tesla', icon: 'mdi:ev-plug-tesla' },
  DOMESTIC_F: { label: 'Schuko', icon: 'mdi:power-socket-eu' },
};

export function availability(state: string | undefined): Availability {
  return STATUS_MAP[(state ?? '').toUpperCase()] ?? 'unknown';
}

export interface Station {
  key: string;
  name: string;
  address: string;
  points: { entityId: string; stateObj?: HassEntity }[];
}

/**
 * Groups the configured charging points by the site they stand at, keeping the configured order.
 * Points without an address each get their own group.
 */
export function groupStations(hass: HomeAssistant, entityIds: string[]): Station[] {
  const stations = new Map<string, Station>();
  for (const entityId of entityIds) {
    const stateObj = hass.states[entityId];
    const attrs = stateObj?.attributes ?? {};
    const street = typeof attrs.address === 'string' ? attrs.address : '';
    const city = [attrs.postal_code, attrs.city].filter(Boolean).join(' ');
    const address = [street, city].filter(Boolean).join(', ');
    const key = address || entityId;
    if (!stations.has(key)) {
      const device = hass.devices?.[hass.entities?.[entityId]?.device_id ?? ''];
      const name = device?.name_by_user || device?.name || attrs.friendly_name || entityId;
      stations.set(key, { key, name, address, points: [] });
    }
    stations.get(key)!.points.push({ entityId, stateObj });
  }
  return [...stations.values()];
}

/** The connectors attribute, or an empty list when a provider leaves it out or sends something else. */
export function connectorsOf(stateObj?: HassEntity): Connector[] {
  const connectors = stateObj?.attributes.connectors;
  return Array.isArray(connectors) ? (connectors as Connector[]) : [];
}

/** The highest power of a point's connectors in kW, or undefined when none is known. */
export function maxPowerKw(connectors: Connector[]): number | undefined {
  const watts = connectors.map((c) => Number(c.max_power)).filter((p) => Number.isFinite(p) && p > 0);
  if (!watts.length) return undefined;
  const max = Math.max(...watts);
  // shortcut: guesses W vs kW from the size, as no provider states its unit; fix per provider once one is confirmed.
  return max >= 1000 ? max / 1000 : max;
}

declare global {
  interface Window {
    customCards?: {
      type: string;
      name: string;
      description: string;
      documentationURL: string;
      preview?: boolean;
    }[];
    loadCardHelpers(): Promise<LovelaceHelpers>;
  }
}

export class ChargeSpotCard extends LitElement implements LovelaceCard {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotCardConfig;

  public setConfig(config: ChargeSpotCardConfig): void {
    if (!config || !Array.isArray(config.entities)) {
      throw new Error('You need to define a list of charging point entities');
    }
    this._config = config;
  }

  public static async getConfigElement(): Promise<LovelaceCardEditor> {
    // Loading a core editor pulls in ha-form and the entity selector the editor relies on.
    const helpers = await window.loadCardHelpers();
    const entitiesCard = await helpers.createCardElement({ type: 'entities', entities: [] });
    await (
      entitiesCard.constructor as LovelaceCardConstructor & { getConfigElement(): Promise<LovelaceCardEditor> }
    ).getConfigElement();

    await import('./editor.js');
    return document.createElement(EDITOR_ELEMENT_NAME) as LovelaceCardEditor;
  }

  public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
    const entities = Object.values(hass?.entities ?? {})
      .filter((entry) => SUPPORTED_PLATFORMS.includes(entry.platform ?? '') && entry.entity_id.startsWith('sensor.'))
      .map((entry) => entry.entity_id);
    return { entities };
  }

  public getCardSize(): number {
    return (this._config?.entities.length ?? 0) + 1;
  }

  public getGridOptions(): LovelaceGridOptions {
    return { columns: 6, min_columns: 4, rows: 'auto', min_rows: 2 };
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  private _renderPoint(entityId: string, stateObj?: HassEntity): TemplateResult {
    if (!stateObj) {
      return html`<div class="warning">${localize(this.hass, 'card.entity_not_found', { entity: entityId })}</div>`;
    }
    const connectors = connectorsOf(stateObj);
    const plugs = connectors.map((c) => PLUGS[c.standard ?? '']?.label ?? c.standard).filter(Boolean);
    const icon =
      (connectors.length === 1 && PLUGS[connectors[0].standard ?? '']?.icon) ||
      stateObj.attributes.icon ||
      'mdi:ev-station';
    const kw = maxPowerKw(connectors);
    const current = connectors.some((c) => c.power_type === 'DC') ? 'DC' : connectors.length ? 'AC' : '';
    const power = kw ? `${new Intl.NumberFormat(this.hass.language, { maximumFractionDigits: 1 }).format(kw)} kW` : '';
    const status = availability(stateObj.state);

    return html`
      <button class="point" @click=${() => this._moreInfo(entityId)}>
        <ha-icon class="plug ${status}" .icon=${icon}></ha-icon>
        <span class="info">
          <span class="plugs">${plugs.join(' · ') || stateObj.attributes.friendly_name}</span>
          ${power ? html`<span class="power">${[power, current].filter(Boolean).join(' ')}</span>` : nothing}
        </span>
        <span class="status ${status}">${localize(this.hass, `card.status.${status}`)}</span>
      </button>
    `;
  }

  private _renderStation(station: Station): TemplateResult {
    // A missing entity has no address, so it is its own group: show the warning without a header.
    if (!station.points[0].stateObj) return this._renderPoint(station.points[0].entityId);
    const free = station.points.filter((p) => availability(p.stateObj?.state) === 'available').length;
    const total = station.points.length;
    return html`
      <div class="station">
        <div class="header">
          <div>
            <div class="name">${station.name}</div>
            ${station.address ? html`<div class="address">${station.address}</div>` : nothing}
          </div>
          <span class="summary ${free ? 'available' : 'occupied'}">
            ${localize(this.hass, 'card.free', { free, total })}
          </span>
        </div>
        ${station.points.map((p) => this._renderPoint(p.entityId, p.stateObj))}
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (!this._config || !this.hass) return html``;
    const stations = groupStations(this.hass, this._config.entities);
    return html`
      <ha-card .header=${this._config.title}>
        <div class="card-content">
          ${
            stations.length
              ? stations.map((s) => this._renderStation(s))
              : html`<div class="warning">${localize(this.hass, 'card.no_entities')}</div>`
          }
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    ${unsafeCSS(styles)}
  `;
}

// Defined by hand: a duplicate Lovelace resource loads the bundle twice, and a second define() throws.
if (!customElements.get(ELEMENT_NAME)) {
  customElements.define(ELEMENT_NAME, ChargeSpotCard);
}

if (typeof window !== 'undefined') {
  window.customCards = window.customCards || [];
  if (!window.customCards.some((card) => card.type === ELEMENT_NAME)) {
    window.customCards.push({
      type: ELEMENT_NAME,
      name: 'ChargeSpot Card',
      description: 'Shows the live availability of public EV charging stations.',
      documentationURL: 'https://github.com/timmaurice/lovelace-chargespot-card',
      preview: true,
    });
  }
}
