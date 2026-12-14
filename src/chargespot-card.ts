import { LitElement, TemplateResult, html, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  ChargeSpotCardConfig,
  Connector,
  HistoryStates,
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

const TREND_MS = 24 * 3_600_000;
const TREND_REFRESH_MS = 5 * 60_000;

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
  latitude?: number;
  longitude?: number;
  points: { entityId: string; stateObj?: HassEntity }[];
}

/** Drops operator tags like "[LIS-K] " and turns "City |Street" into "City · Street". */
export function cleanSiteName(name: string): string {
  return (
    name
      .replace(/^\[[^\]]*\]\s*/, '')
      .replace(/\s*\|\s*/g, ' · ')
      .trim() || name
  );
}

/** A link that opens the site in the chosen maps app, by coordinates when known, else by address. */
export function mapUrl(station: Station, provider: ChargeSpotCardConfig['map_provider'] = 'google'): string {
  const { latitude: lat, longitude: lon } = station;
  const hasPos = typeof lat === 'number' && typeof lon === 'number';
  const query = encodeURIComponent(station.address || station.name);
  if (provider === 'apple')
    return `https://maps.apple.com/?q=${encodeURIComponent(station.name)}&${hasPos ? `ll=${lat},${lon}` : `address=${query}`}`;
  if (provider === 'waze')
    return hasPos ? `https://waze.com/ul?ll=${lat},${lon}&navigate=yes` : `https://waze.com/ul?q=${query}`;
  return `https://www.google.com/maps/search/?api=1&query=${hasPos ? `${lat},${lon}` : query}`;
}

/**
 * Groups the configured charging points by the site they stand at, keeping the configured order.
 * Points without an address each get their own group.
 */
export function groupStations(hass: HomeAssistant, entityIds: string[], names: Record<string, string> = {}): Station[] {
  const stations = new Map<string, Station>();
  for (const entityId of entityIds) {
    const stateObj = hass.states[entityId];
    const attrs = stateObj?.attributes ?? {};
    const street = typeof attrs.address === 'string' ? attrs.address.replace(/\s+/g, ' ').trim() : '';
    const city = [attrs.postal_code, attrs.city].filter(Boolean).join(' ');
    const address = [street, city].filter(Boolean).join(', ');
    const key = address || entityId;
    if (!stations.has(key)) {
      const device = hass.devices?.[hass.entities?.[entityId]?.device_id ?? ''];
      const raw = device?.name || attrs.friendly_name || entityId;
      // A device name the user set in Home Assistant is taken as is; the provider's gets tidied up.
      const shown = device?.name_by_user || cleanSiteName(raw);
      const name = names[raw] ?? names[shown] ?? shown;
      const position = (v: unknown) => (typeof v === 'number' ? v : undefined);
      stations.set(key, {
        key,
        name,
        address,
        latitude: position(attrs.latitude),
        longitude: position(attrs.longitude),
        points: [],
      });
    }
    stations.get(key)!.points.push({ entityId, stateObj });
  }
  return [...stations.values()];
}

/**
 * The charging point's EVSE ID: an `evse_id` attribute if the provider sets one, else the device
 * identifier of a supported integration (chargecloud keeps it only there).
 */
export function evseId(hass: HomeAssistant, entityId: string, stateObj?: HassEntity): string | undefined {
  if (typeof stateObj?.attributes.evse_id === 'string') return stateObj.attributes.evse_id;
  const device = hass.devices?.[hass.entities?.[entityId]?.device_id ?? ''];
  return device?.identifiers?.find(([domain]) => SUPPORTED_PLATFORMS.includes(domain))?.[1];
}

/** The connectors attribute, or an empty list when a provider leaves it out or sends something else. */
export function connectorsOf(stateObj?: HassEntity): Connector[] {
  const connectors = stateObj?.attributes.connectors;
  return Array.isArray(connectors) ? (connectors as Connector[]) : [];
}

/** The highest power of a point's connectors in kW (chargecloud reports kW), or undefined when none is known. */
export function maxPowerKw(connectors: Connector[]): number | undefined {
  const powers = connectors.map((c) => Number(c.max_power)).filter((p) => Number.isFinite(p) && p > 0);
  return powers.length ? Math.max(...powers) : undefined;
}

/** A duration in its two largest units, e.g. "2 Std. 5 Min.", for the time a point has kept its status. */
export function formatDuration(ms: number, language: string): string {
  const fmt = (value: number, unit: string) =>
    value ? new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(value) : '';
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return minutes ? fmt(minutes, 'minute') : `< ${fmt(1, 'minute')}`;
  if (hours < 24) return [fmt(hours, 'hour'), fmt(minutes % 60, 'minute')].filter(Boolean).join(' ');
  return [fmt(Math.floor(hours / 24), 'day'), fmt(hours % 24, 'hour')].filter(Boolean).join(' ');
}

/**
 * How many of the given points were free over time, as [time ms, count] steps from `start`, ending at `end`.
 * Every point's first history entry is its state at `start`, so the count is complete from there on.
 */
export function freeTimeline(
  history: HistoryStates,
  entityIds: string[],
  start: number,
  end: number,
): [number, number][] {
  const events = entityIds
    .flatMap((id) =>
      (history[id] ?? []).map((e) => ({
        id,
        t: Math.max(e.lu * 1000, start),
        free: availability(e.s) === 'available',
      })),
    )
    .sort((a, b) => a.t - b.t);
  const free = new Map<string, boolean>();
  const steps: [number, number][] = [];
  for (const { id, t, free: isFree } of events) {
    free.set(id, isFree);
    const count = [...free.values()].filter(Boolean).length;
    if (steps.length && steps[steps.length - 1][0] === t) steps[steps.length - 1][1] = count;
    else steps.push([t, count]);
  }
  if (steps.length) steps.push([end, steps[steps.length - 1][1]]);
  return steps;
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
  // Sites the user folded or unfolded, i.e. those that differ from the configured default.
  @state() private _toggled = new Set<string>();
  @state() private _history: HistoryStates = {};
  private _historyAt = 0;
  private _ticker?: number;

  // The occupied-since times move on even when no state does.
  public connectedCallback(): void {
    super.connectedCallback();
    this._ticker = window.setInterval(() => {
      this.requestUpdate();
      if (Date.now() - this._historyAt > TREND_REFRESH_MS) this._fetchHistory();
    }, 60_000);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._ticker);
  }

  public setConfig(config: ChargeSpotCardConfig): void {
    if (!config || !Array.isArray(config.entities)) {
      throw new Error('You need to define a list of charging point entities');
    }
    this._config = config;
    this._historyAt = 0;
  }

  protected updated(): void {
    if (this.hass && this._config && !this._historyAt) this._fetchHistory();
  }

  private async _fetchHistory(): Promise<void> {
    this._historyAt = Date.now();
    const entityIds = this._config.entities.filter((id) => this.hass.states[id]);
    if (!entityIds.length) return;
    try {
      this._history = await this.hass.callWS<HistoryStates>({
        type: 'history/history_during_period',
        start_time: new Date(Date.now() - TREND_MS).toISOString(),
        entity_ids: entityIds,
        minimal_response: true,
        no_attributes: true,
      });
    } catch {
      // No recorder, or a user without history access: the card works without the trend.
    }
  }

  private _renderTrend(station: Station): TemplateResult | typeof nothing {
    const end = Date.now();
    const start = end - TREND_MS;
    const steps = freeTimeline(
      this._history,
      station.points.map((p) => p.entityId),
      start,
      end,
    );
    // A line squeezed into the last minutes of a 24 h axis reads as a glitch, so wait for an hour of history.
    if (steps.length < 2 || end - steps[0][0] < 3_600_000) return nothing;
    const total = station.points.length;
    const x = (t: number) => (((t - start) / TREND_MS) * 100).toFixed(2);
    const y = (n: number) => (20 - (n / total) * 18).toFixed(2);
    const line = steps.map(([t, n], i) => (i ? `H${x(t)}V${y(n)}` : `M${x(t)} ${y(n)}`)).join('');
    return html`
      <svg
        class="trend"
        viewBox="0 0 100 20"
        preserveAspectRatio="none"
        role="img"
        aria-label=${localize(this.hass, 'card.trend')}
      >
        <title>${localize(this.hass, 'card.trend')}</title>
        <path class="area" d="${line}V20H${x(steps[0][0])}Z"></path>
        <path class="line" d=${line}></path>
      </svg>
    `;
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

  private _toggle(key: string): void {
    const toggled = new Set(this._toggled);
    if (!toggled.delete(key)) toggled.add(key);
    this._toggled = toggled;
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
    const id = evseId(this.hass, entityId, stateObj);
    // shortcut: last_changed restarts with Home Assistant, so after a restart this counts from the restart.
    const since =
      status === 'occupied' || status === 'out_of_order'
        ? localize(this.hass, 'card.since', {
            duration: formatDuration(Date.now() - Date.parse(stateObj.last_changed), this.hass.language),
          })
        : '';

    return html`
      <button class="point" @click=${() => this._moreInfo(entityId)}>
        <ha-icon class="plug ${status}" .icon=${icon}></ha-icon>
        <span class="info">
          <span class="plugs">${plugs.join(' · ') || stateObj.attributes.friendly_name}</span>
          ${power ? html`<span class="power">${[power, current].filter(Boolean).join(' ')}</span>` : nothing}
          ${id ? html`<span class="evse-id">${id}</span>` : nothing}
        </span>
        <span class="state">
          <span class="status ${status}">${localize(this.hass, `card.status.${status}`)}</span>
          ${since ? html`<span class="since">${since}</span>` : nothing}
        </span>
      </button>
    `;
  }

  private _renderStation(station: Station): TemplateResult {
    // A missing entity has no address, so it is its own group: show the warning without a header.
    if (!station.points[0].stateObj) return this._renderPoint(station.points[0].entityId);
    const free = station.points.filter((p) => availability(p.stateObj?.state) === 'available').length;
    const total = station.points.length;
    const open = Boolean(this._config.collapsed) === this._toggled.has(station.key);
    return html`
      <div class="station">
        <button class="header" aria-expanded=${open} @click=${() => this._toggle(station.key)}>
          <span class="name">${station.name}</span>
          <span class="summary ${free ? 'available' : 'occupied'}">
            ${localize(this.hass, 'card.free', { free, total })}
          </span>
          <ha-icon class="chevron ${open ? 'open' : ''}" .icon=${'mdi:chevron-down'}></ha-icon>
        </button>
        ${
          station.address
            ? html`<a
                class="address"
                href=${mapUrl(station, this._config.map_provider)}
                target="_blank"
                rel="noopener noreferrer"
                >${station.address}</a
              >`
            : nothing
        }
        ${this._renderTrend(station)}
        ${open ? station.points.map((p) => this._renderPoint(p.entityId, p.stateObj)) : nothing}
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (!this._config || !this.hass) return html``;
    const stations = groupStations(this.hass, this._config.entities, this._config.names);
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
