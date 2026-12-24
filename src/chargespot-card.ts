import { LitElement, PropertyValues, TemplateResult, html, svg, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  Availability,
  ChargeSpotCardConfig,
  HistoryStates,
  HassEntity,
  HomeAssistant,
  LovelaceCard,
  LovelaceCardEditor,
  LovelaceGridOptions,
} from './types.js';
import { localize } from './localize';
import {
  arrangeStations,
  availability,
  changedSince,
  cleanSiteName,
  describePoint,
  evseId,
  formatDistance,
  formatDuration,
  freedAt,
  appendChanges,
  distinctTitles,
  freeCount,
  freeLabel,
  siteFreeLabel,
  typicalOccupation,
  freeShade,
  groupStations,
  mapUrl,
  navUrl,
  pointMatches,
  positionOf,
  rangeKm,
  queryHistory,
  hassChanged,
  reportedChange,
  slotAverages,
  siteSegments,
  capacity,
  siteShade,
  siteTitle,
  splitEvseId,
  Station,
  stationLevel,
  summarizeKinds,
  isPointSensor,
  lastTold,
  told,
  knownSites,
} from './utils';
import './history';

/** How long an occupation at a site usually lasts, and how many it rests on. */
type Typical = NonNullable<ReturnType<typeof typicalOccupation>>;
import styles from './styles/card.styles.scss';

export interface LovelaceHelpers {
  createCardElement(config: { type: string; [key: string]: unknown }): LovelaceCard;
}

type LovelaceCardConstructor = new () => LovelaceCard;

/** The dialog key of all shown sites together, opened from the title's summary. */
const ALL_SITES = '*';
const ELEMENT_NAME = 'chargespot-card';
const EDITOR_ELEMENT_NAME = `${ELEMENT_NAME}-editor`;

const DEFAULT_TREND_HOURS = 24;
const TREND_SLOTS = 24;
const WEEK_MS = 7 * 24 * 3_600_000;
const TREND_REFRESH_MS = 5 * 60_000;

/** How long a live status change stays highlighted. */
const CHANGE_MS = 2000;
// How long a point that was just freed says so, by default: it may still be warm, or the next car may be waiting.
const JUST_FREED_MINUTES = 5;

declare global {
  interface Window {
    customCards?: {
      type: string;
      name: string;
      description: string;
      documentationURL: string;
      preview?: boolean;
      getEntitySuggestion?: (hass: HomeAssistant, entityId: string) => { config: Record<string, unknown> } | null;
    }[];
    customBadges?: { type: string; name: string; description: string; documentationURL: string; preview?: boolean }[];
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
  // The points' last_changed at the last fetch: a change since is not in that history yet.
  private _fetchedFor = '';
  private _fetches = 0;
  // The site whose history dialog is open.
  @state() private _dialog?: string;
  // Sites without a free point shown for now, though `only_free` hides them.
  @state() private _showHidden = false;
  // Last seen value per point (status) and site (free count), and when it changed, to animate live changes.
  private _seen = new Map<string, { value: string; at: number }>();
  private _ticker?: number;

  // The occupied-since times move on even when no state does.
  public connectedCallback(): void {
    super.connectedCallback();
    this._ticker = window.setInterval(() => {
      this.requestUpdate();
      if (this._usesHistory && Date.now() - this._historyAt > TREND_REFRESH_MS) this._fetchHistory();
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

  // Home Assistant hands over a new `hass` on every state change in the house: render only for one that shows here.
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!this._config || changed.size > 1 || !changed.has('hass')) return true;
    const { entities, range_entity, distance_from } = this._config;
    const watched = [...entities, range_entity, distance_from].filter((id): id is string => !!id);
    return hassChanged(changed.get('hass') as HomeAssistant | undefined, this.hass, watched);
  }

  // A change of a shown point goes onto the history as it comes, so a car swap between two fetches shows at once;
  // the full fetch every few minutes stays the reference, without a query per change.
  protected updated(): void {
    if (!this.hass || !this._config) return;
    // A dialog whose site is gone is closed for good, not opened again by itself when the site comes back.
    if (this._dialog && !this.shadowRoot!.querySelector('chargespot-history')) this._dialog = undefined;
    if (!this._usesHistory) return;
    if (!this._historyAt) {
      this._fetchHistory();
      return;
    }
    const changes = this._changes();
    if (changes === this._fetchedFor) return;
    const appended = appendChanges(this.hass, this._history, this._config.entities);
    if (appended) {
      this._fetchedFor = changes;
      this._history = appended;
    } else this._fetchHistory();
  }

  private _changes(): string {
    return this._config.entities.map((id) => this.hass.states[id]?.last_changed).join();
  }

  /** Tiles, and compact rows without bars, show nothing from the history; their dialog reads its own. */
  private get _usesHistory(): boolean {
    const { layout, trend } = this._config ?? {};
    return layout !== 'tile' && (layout !== 'compact' || trend !== false);
  }

  private get _periodMs(): number {
    return (this._config.trend_hours || DEFAULT_TREND_HOURS) * 3_600_000;
  }

  /** How far back the card reads the history: the bars' period, and a week for the estimates of `free_soon`. */
  private get _fetchMs(): number {
    return this._config.free_soon ? Math.max(this._periodMs, WEEK_MS) : this._periodMs;
  }

  private async _fetchHistory(): Promise<void> {
    this._historyAt = Date.now();
    this._fetchedFor = this._changes();
    const fetch = ++this._fetches;
    const entityIds = this._config.entities.filter((id) => this.hass.states[id]);
    if (!entityIds.length) return;
    try {
      const history = await queryHistory(this.hass, entityIds, this._fetchMs);
      // A newer fetch (after a config change) may have started meanwhile; its answer wins.
      if (fetch === this._fetches) this._history = history;
    } catch {
      // No recorder, or a user without history access: the card works without the trend.
    }
  }

  private _openHistory(station: Station): void {
    this._dialog = station.key;
  }

  /** The shown sites as one, for the title's summary: its chip and its history. */
  private _allSites(stations: Station[]): Station {
    return {
      key: ALL_SITES,
      name: this._config.title || localize(this.hass, 'card.all_sites'),
      address: '',
      points: stations.flatMap((s) => s.points),
      sites: stations,
    };
  }

  /** The tile colour for a count or icon, by the share of free points; nothing for out of order and the like. */
  private _shade(station: Station): string | typeof nothing {
    const shade = siteShade(station);
    return shade ? `--cs-shade: ${shade}` : nothing;
  }

  private _renderDialog(stations: Station[], shown: Station[]): TemplateResult | typeof nothing {
    const all = this._dialog === ALL_SITES;
    const station = all ? this._allSites(shown) : stations.find((s) => s.key === this._dialog);
    return station
      ? html`<chargespot-history
          .hass=${this.hass}
          .station=${station}
          .sites=${all ? shown : undefined}
          .heading=${this._titles.get(station.key)}
          .labels=${this._config.labels ?? {}}
          @closed=${() => (this._dialog = undefined)}
        ></chargespot-history>`
      : nothing;
  }

  private _renderTrend(station: Station): TemplateResult | typeof nothing {
    if (this._config.trend === false) return nothing;
    const period = this._periodMs;
    const end = Date.now();
    const start = end - period;
    const ids = station.points.map((p) => p.entityId);
    const segments = siteSegments(this._history, ids, start, end, station.spaces);
    // Wait for one full slot of history: a lone sliver at the right edge reads as a glitch.
    if (!segments.length || end - segments[0].from < period / TREND_SLOTS) return nothing;
    const total = capacity(station);
    const lang = this.hass.language;
    const time = new Intl.DateTimeFormat(
      lang,
      period > 24 * 3_600_000
        ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' },
    );
    const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    const width = period / TREND_SLOTS;
    const label = localize(this.hass, 'card.trend', { hours: Math.round(period / 3_600_000) });
    return html`
      <button class="trend-button" title=${label} @click=${() => this._openHistory(station)}>
        <svg class="trend" viewBox="0 0 ${TREND_SLOTS} 20" preserveAspectRatio="none" role="img" aria-label=${label}>
          ${slotAverages(segments, start, end, TREND_SLOTS).map((slot, i) => {
            if (slot === undefined) return nothing;
            const height = 2 + (slot.free / total) * 18;
            // Coloured by the share free among points with a told status, as in the dialog; grey when none told one.
            const fill = slot.share === undefined ? 'var(--cs-unknown)' : freeShade(slot.share);
            return svg`<rect style="fill: ${fill}" x=${i + 0.15} y=${20 - height} width="0.7" height=${height}>
            <title>${
              // A slot in which no point told its status says so, not "0 of n free".
              slot.share === undefined
                ? `${time.format(start + i * width)}–${time.format(start + (i + 1) * width)}: ${localize(this.hass, 'card.status.no_data')}`
                : localize(this.hass, 'card.trend_slot', {
                    from: time.format(start + i * width),
                    to: time.format(start + (i + 1) * width),
                    free: number.format(slot.free),
                    total,
                  })
            }</title>
          </rect>`;
          })}
        </svg>
      </button>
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

  /** All charging points the supported integrations know, or only those at the site of `around`. */
  // HA passes (hass, entities, entitiesFallback); the card picks its own points instead.
  // One site keeps the picker preview small; the editor adds more.
  public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
    const [site] = hass ? knownSites(hass) : [];
    return { entities: site ? site.points.map((p) => p.entityId) : [] };
  }

  /** The picker suggests the card, with the point's whole site, for a charging point sensor of a supported integration. */
  public static getEntitySuggestion(hass: HomeAssistant, entityId: string): { config: Record<string, unknown> } | null {
    if (!isPointSensor(hass?.entities?.[entityId])) return null;
    const site = knownSites(hass).find((s) => s.points.some((p) => p.entityId === entityId));
    return {
      config: { type: `custom:${ELEMENT_NAME}`, entities: site ? site.points.map((p) => p.entityId) : [entityId] },
    };
  }

  /** Masonry rows: one for the title, per site its header plus a point each, or two when it starts folded. */
  public getCardSize(): number {
    if (!this.hass || !this._config) return (this._config?.entities.length ?? 0) + 1;
    const stations = groupStations(this.hass, this._config.entities);
    return stations.reduce((rows, s) => rows + (this._config.collapsed ? 2 : 1 + s.points.length), 1);
  }

  public getGridOptions(): LovelaceGridOptions {
    const layout = this._config?.layout ?? 'list';
    // Tiles are half wide like Home Assistant's tile card; the list and compact rows need the width for names.
    if (layout === 'tile') return { columns: 6, min_columns: 3, rows: 'auto', min_rows: 1 };
    return { columns: 12, min_columns: 6, rows: 'auto', min_rows: layout === 'compact' ? 1 : 2 };
  }

  private _toggle(key: string): void {
    const toggled = new Set(this._toggled);
    if (!toggled.delete(key)) toggled.add(key);
    this._toggled = toggled;
  }

  private _holdTimer?: number;
  private _held = false;

  /** A configured hold action starts after half a second of pressing; the click that ends the press is then dropped. */
  private _press(entityId: string): void {
    if (!this._config.hold_action) return;
    this._held = false;
    this._holdTimer = window.setTimeout(() => {
      this._held = true;
      this._action(entityId, 'hold');
    }, 500);
  }

  private _release(): void {
    window.clearTimeout(this._holdTimer);
  }

  /** A tap runs the configured tap action, else the card's own. */
  private _tap(entityId: string, own: () => void): void {
    if (this._held) {
      this._held = false;
      return;
    }
    if (this._config.tap_action) this._action(entityId, 'tap');
    else own();
  }

  /** Lets Home Assistant run the action (more-info, navigate, url, perform-action, …) for the point. */
  private _action(entityId: string, action: 'tap' | 'hold'): void {
    const { tap_action, hold_action } = this._config;
    this.dispatchEvent(
      new CustomEvent('hass-action', {
        detail: { config: { entity: entityId, tap_action, hold_action }, action },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  /** When a point took on its status: the operator's time, else the history, else `last_changed`. */
  private _since(entityId: string, stateObj: HassEntity, status: Availability): { start: number; atLeast: boolean } {
    // A change newer than the last history fetch is not in it yet; last_changed has it then.
    const run = changedSince(this._history[entityId], status);
    // The operator's own change time, where a provider sends one, beats the recorder's shorter memory, but it starts
    // again when only the status name changes (EnBW: OCCUPIED to BLOCKED).
    const reported = run?.renamed ? undefined : reportedChange(stateObj);
    const fromHistory = reported === undefined ? run : undefined;
    const start = reported ?? fromHistory?.since ?? Date.parse(stateObj.last_changed);
    // "At least" only when the history reaches back to the start of the period, not for a point added since.
    const atLeast = Boolean(fromHistory?.atLeast && fromHistory.since - (this._historyAt - this._fetchMs) < 60_000);
    return { start, atLeast };
  }

  /** How long an occupation that began at `start` likely goes on, in ms; undefined once it outlasted the typical one. */
  private _remaining(start: number, typical: Typical): number | undefined {
    const left = start + typical.median - Date.now();
    return left > 0 ? left : undefined;
  }

  /** The estimate's tooltip: what it rests on. */
  private _soonTitle(typical: Typical): string {
    return localize(this.hass, 'card.free_soon_title', {
      duration: formatDuration(typical.median, this.hass.language),
      count: typical.count,
    });
  }

  private _renderPoint(
    entityId: string,
    stateObj?: HassEntity,
    typical?: Typical,
    siblings?: string[],
  ): TemplateResult {
    if (!stateObj) {
      return html`<div class="warning">${localize(this.hass, 'card.entity_not_found', { entity: entityId })}</div>`;
    }
    const { label, icon, power } = describePoint(stateObj, this.hass.language, this.hass);
    const custom = this._config.labels?.[entityId];
    const status = availability(stateObj.state);
    const id = evseId(this.hass, entityId, stateObj);
    let duration = '';
    let exact = '';
    let soon: number | undefined;
    if (status === 'occupied' || status === 'out_of_order') {
      const { start, atLeast } = this._since(entityId, stateObj, status);
      duration = formatDuration(Date.now() - start, this.hass.language, true);
      exact = formatDuration(Date.now() - start, this.hass.language);
      if (atLeast) [duration, exact] = [`> ${duration}`, `> ${exact}`];
      if (status === 'occupied' && typical) soon = this._remaining(start, typical);
    }
    let fresh = false;
    if (status === 'available') {
      const freed = freedAt(this._history[entityId], Date.parse(stateObj.last_changed));
      const start = freed === undefined ? undefined : (reportedChange(stateObj) ?? freed);
      fresh =
        start !== undefined && Date.now() - start < (this._config.just_freed_minutes ?? JUST_FREED_MINUTES) * 60_000;
      // "for 2 mins" in green beside "Available", without the word twice.
      if (fresh) {
        duration = localize(this.hass, 'card.since', {
          duration: formatDuration(Date.now() - start!, this.hass.language, true),
        });
        exact = formatDuration(Date.now() - start!, this.hass.language);
      }
    }
    // No status now (the provider went quiet): what it said last, e.g. out of order while the point restarts.
    const last = told(status) ? undefined : lastTold(this._history[entityId]);

    const changed = this._justChanged(entityId, status);
    return html`
      <button
        class="point ${changed ? 'changed' : ''}"
        style="--cs-flash: var(--cs-${status})"
        @click=${() => this._tap(entityId, () => this._moreInfo(entityId))}
        @pointerdown=${() => this._press(entityId)}
        @pointerup=${this._release}
        @pointerleave=${this._release}
        @pointercancel=${this._release}
      >
        <ha-icon class="plug ${status}" .icon=${icon}></ha-icon>
        <span class="info">
          <span class="plugs"
            >${custom ?? label}${!custom && power ? html`<span class="power"> · ${power}</span>` : nothing}</span
          >
          ${custom ? html`<span class="power">${[label, power].filter(Boolean).join(' · ')}</span>` : nothing}
          ${
            id
              ? html`<span class="evse-id"
                  >${splitEvseId(id, siblings)[0]}<strong>${splitEvseId(id, siblings)[1]}</strong></span
                >`
              : nothing
          }
        </span>
        <span class="state">
          <span class="times">
            ${
              duration || fresh
                ? html`<span
                    class="since ${fresh ? 'fresh' : ''}"
                    title=${localize(this.hass, 'card.since', { duration: exact })}
                    >${duration}</span
                  >`
                : nothing
            }
            ${
              last
                ? html`<span
                    class="since"
                    title=${localize(this.hass, 'card.since', {
                      duration: formatDuration(Date.now() - Date.parse(stateObj.last_changed), this.hass.language),
                    })}
                    >${localize(this.hass, 'card.last_status', {
                      status: localize(this.hass, `card.status.${last}`),
                    })}</span
                  >`
                : nothing
            }
            ${
              soon !== undefined
                ? html`<span class="soon" title=${this._soonTitle(typical!)}
                    >${localize(this.hass, 'card.free_soon', { duration: formatDuration(soon, this.hass.language, true) })}</span
                  >`
                : nothing
            }
          </span>
          <span class="status ${status}">${localize(this.hass, `card.status.${status}`)}</span>
        </span>
      </button>
    `;
  }

  /**
   * Whether `key` changed to `value` in the last two seconds. The first value seen is not a change,
   * so nothing animates on page load. A render after the two seconds drops the class again, so the
   * next change adds it anew and the animation plays again.
   */
  private _justChanged(key: string, value: string): boolean {
    const seen = this._seen.get(key);
    if (!seen) this._seen.set(key, { value, at: 0 });
    else if (seen.value !== value) {
      this._seen.set(key, { value, at: Date.now() });
      // A little after the two seconds: a timer may fire a hair before Date.now() says they are over.
      setTimeout(() => this.requestUpdate(), CHANGE_MS + 50);
    }
    return Date.now() - (this._seen.get(key)?.at ?? 0) < CHANGE_MS;
  }

  private _renderKinds(station: Station): TemplateResult[] {
    const kinds = summarizeKinds(station.points, this.hass.language, this.hass);
    // With a single kind the header's count already says it all.
    const counted = kinds.length > 1;
    return kinds.map(
      (kind) => html`
        <div class="kind">
          <ha-icon class="plug ${kind.level}" .icon=${kind.icon}></ha-icon>
          <span class="kind-label"
            >${kind.label}${kind.power ? html`<span class="power"> · ${kind.power}</span>` : nothing}</span
          >
          ${
            counted ? html`<span class="kind-count ${kind.level}">${freeLabel(this.hass, kind.states)}</span>` : nothing
          }
        </div>
      `,
    );
  }

  // Titles that tell shown sites with one name apart, by site key, while rendering.
  private _titles = new Map<string, string>();

  // The car's range in km while rendering, from `range_entity`.
  private _range?: number;

  /** Farther than the car's range: the straight line is the shortest road, so such a site is surely out of reach. */
  private _far(distance?: number): boolean {
    return distance !== undefined && this._range !== undefined && distance > this._range;
  }

  private _renderStation(station: Station, distance?: number): TemplateResult {
    const free = freeCount(station);
    // Points of a folded site are not drawn, but their status is tracked so unfolding shows no stale change.
    for (const p of station.points) this._justChanged(p.entityId, availability(p.stateObj?.state));
    const freeChanged = this._justChanged(`site:${station.key}`, String(free));
    const open = Boolean(this._config.collapsed) === this._toggled.has(station.key);
    const typical = this._config.free_soon ? this._typical(station) : undefined;
    // The site's EVSE IDs, so each point shows the end that tells it apart.
    const ids = station.points.map((p) => evseId(this.hass, p.entityId, p.stateObj)).filter((id): id is string => !!id);
    // None free: when the first busy point likely frees up.
    const soonest = typical && !free ? this._soonest(station, typical) : undefined;
    return html`
      <div class="station ${this._far(distance) ? 'far' : ''}">
        <div class="head">
          <button class="header" aria-expanded=${open} @click=${() => this._toggle(station.key)}>
            <ha-icon class="chevron ${open ? 'open' : ''}" .icon=${'mdi:chevron-right'}></ha-icon>
            <span class="name">${this._titles.get(station.key) ?? station.name}</span>
          </button>
          ${this._renderTrend(station)}
          <button
            class="summary ${stationLevel(station)} ${freeChanged ? 'changed' : ''}"
            style=${this._shade(station)}
            title=${localize(this.hass, 'card.show_history')}
            @click=${() => this._openHistory(station)}
          >
            ${siteFreeLabel(this.hass, station)}
          </button>
          <div class="address-row">
            ${
              // A site named by its address (EnBW without an operator) needs no second address line.
              station.address && cleanSiteName(station.address) !== station.name
                ? html`<a
                    class="address"
                    href=${mapUrl(station, this._config.map_provider)}
                    target="_blank"
                    rel="noopener noreferrer"
                    >${cleanSiteName(station.address)}</a
                  >`
                : nothing
            }
            ${distance !== undefined ? html`<span class="distance">${this._distance(distance)}</span>` : nothing}
            ${this._far(distance) ? html`<span class="far-label">${localize(this.hass, 'card.out_of_range')}</span>` : nothing}
            ${station.outdated ? html`<span class="outdated">${localize(this.hass, 'card.outdated')}</span>` : nothing}
            ${
              soonest !== undefined
                ? html`<span class="soon" title=${this._soonTitle(typical!)}
                    >${localize(this.hass, 'card.site_free_soon', {
                      duration: formatDuration(soonest, this.hass.language, true),
                    })}</span
                  >`
                : nothing
            }
            ${
              free && this._config.navigate !== false
                ? html`<a
                    class="navigate"
                    href=${navUrl(station, this._config.map_provider)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ha-icon .icon=${'mdi:navigation-variant'}></ha-icon
                    ><span>${localize(this.hass, 'card.navigate')}</span>
                  </a>`
                : nothing
            }
          </div>
        </div>
        ${open ? station.points.map((p) => this._renderPoint(p.entityId, p.stateObj, typical, ids)) : this._renderKinds(station)}
      </div>
    `;
  }

  // By the points they are for, until the history changes: a week of it is too much to go through on every render.
  private _typicals = new Map<string, Typical | undefined>();

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has('_history')) this._typicals.clear();
  }

  /** How long an occupation at the site usually lasts, from the history the card holds. */
  private _typical(station: Station): Typical | undefined {
    const ids = station.points.map((p) => p.entityId);
    const key = ids.join();
    if (!this._typicals.has(key)) this._typicals.set(key, typicalOccupation(this._history, ids));
    return this._typicals.get(key);
  }

  /** The shortest likely wait until a busy point of the site is free, in ms. */
  private _soonest(station: Station, typical: Typical): number | undefined {
    const left = station.points
      .filter((p) => p.stateObj && availability(p.stateObj.state) === 'occupied')
      .map((p) => this._since(p.entityId, p.stateObj!, 'occupied').start)
      .map((start) => this._remaining(start, typical))
      .filter((ms): ms is number => ms !== undefined);
    return left.length ? Math.min(...left) : undefined;
  }

  /** `layout: compact`: one row per site with its name, the trend and the count; a tap opens the history. */
  private _renderCompact(station: Station, distance?: number): TemplateResult {
    const free = freeCount(station);
    const freeChanged = this._justChanged(`site:${station.key}`, String(free));
    return html`
      <div class="station compact ${this._far(distance) ? 'far' : ''}">
        <div class="head">
          <button
            class="header"
            title=${localize(this.hass, 'card.show_history')}
            @click=${() => this._openHistory(station)}
          >
            <span class="name">${this._titles.get(station.key) ?? siteTitle(station)}</span>
            ${distance !== undefined ? html`<span class="distance">${this._distance(distance)}</span>` : nothing}
          </button>
          ${this._renderTrend(station)}
          <button
            class="summary ${stationLevel(station)} ${freeChanged ? 'changed' : ''}"
            style=${this._shade(station)}
            title=${localize(this.hass, 'card.show_history')}
            @click=${() => this._openHistory(station)}
          >
            ${siteFreeLabel(this.hass, station)}
          </button>
        </div>
      </div>
    `;
  }

  private _distance(km: number): string {
    return formatDistance(km, this.hass.language, this.hass.config?.unit_system?.length === 'mi');
  }

  private _renderTile(station: Station, distance?: number): TemplateResult {
    const free = freeCount(station);
    const changed = this._justChanged(`site:${station.key}`, String(free));
    const state = [
      siteFreeLabel(this.hass, station),
      distance !== undefined ? this._distance(distance) : '',
      this._far(distance) ? localize(this.hass, 'card.out_of_range') : '',
      station.outdated ? localize(this.hass, 'card.outdated') : '',
    ];
    return html`
      <button
        class="tile ${stationLevel(station)} ${changed ? 'changed' : ''} ${this._far(distance) ? 'far' : ''}"
        style=${this._shade(station)}
        @click=${() => this._tap(station.points[0].entityId, () => this._openHistory(station))}
        @pointerdown=${() => this._press(station.points[0].entityId)}
        @pointerup=${this._release}
        @pointerleave=${this._release}
        @pointercancel=${this._release}
      >
        <span class="tile-icon"><ha-icon .icon=${'mdi:ev-station'}></ha-icon></span>
        <span class="tile-info">
          <span class="name">${this._titles.get(station.key) ?? siteTitle(station)}</span>
          <span class="tile-state">${state.filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    `;
  }

  /** How many sites `only_free` hides, and a link that shows them for now (or hides them again). */
  private _renderHidden(count: number): TemplateResult {
    const key = `card.hidden.${this._showHidden ? 'shown' : 'hidden'}_${count === 1 ? 'one' : 'other'}`;
    return html`
      <div class="hidden-note">
        <span>${localize(this.hass, key, { count })}</span>
        <button @click=${() => (this._showHidden = !this._showHidden)}>
          ${localize(this.hass, this._showHidden ? 'card.hidden.hide' : 'card.hidden.show')}
        </button>
      </div>
    `;
  }

  /** The title with one chip for all shown sites together, e.g. "47 of 62 free". */
  private _renderTitle(stations: Station[]): TemplateResult {
    const all = this._allSites(stations);
    return html`
      <div class="card-header">
        <span class="title">${this._config.title ?? ''}</span>
        <button
          class="summary ${stationLevel(all)}"
          style=${this._shade(all)}
          title=${localize(this.hass, 'card.show_history')}
          @click=${() => this._openHistory(all)}
        >
          ${siteFreeLabel(this.hass, all)}
        </button>
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (!this._config || !this.hass) return html``;
    const { entities, names, spaces, plugs, min_power } = this._config;
    // Filtered points are left out entirely, so the counts and the trend cover only what fits the car.
    const groups = groupStations(this.hass, entities, names, spaces, (p) => pointMatches(p, plugs, min_power));
    // A missing entity has no address, so it is a group of its own without a state: it shows its warning, but is no
    // site, in the list, the title's count or the history of all sites.
    const missing = groups.filter((s) => !s.points.some((p) => p.stateObj));
    const stations = groups.filter((s) => !missing.includes(s));
    const origin = this._config.distance_from ? positionOf(this.hass.states[this._config.distance_from]) : undefined;
    this._range = this._config.range_entity ? rangeKm(this.hass.states[this._config.range_entity]) : undefined;
    // `only_free` hides sites from the list, not from the counts: the title's count and its history cover them all.
    const all = arrangeStations(stations, origin, { ...this._config, only_free: false });
    const free = this._config.only_free ? arrangeStations(stations, origin, this._config) : all;
    const hidden = all.length - free.length;
    const shown = this._showHidden ? all : free;
    this._titles = distinctTitles(all.map((s) => s.station));
    const { layout = 'list' } = this._config;
    const empty = !this._config.entities.length
      ? 'card.no_entities'
      : stations.length
        ? 'card.none_free'
        : 'card.none_match';
    const { title, title_summary } = this._config;
    return html`
      <ha-card .header=${title_summary ? undefined : title}>
        ${title_summary ? this._renderTitle(all.map((s) => s.station)) : nothing}
        <div class="card-content ${layout === 'tile' ? 'tiles' : layout}">
          ${shown.map(({ station, distance }) =>
            layout === 'tile'
              ? this._renderTile(station, distance)
              : layout === 'compact'
                ? this._renderCompact(station, distance)
                : this._renderStation(station, distance),
          )}
          ${
            // Nothing to show says why, unless no configured entity exists at all: the missing ones' warnings say it.
            !shown.length && (!missing.length || this._config.entities.some((id) => this.hass.states[id]))
              ? html`<div class="warning">${localize(this.hass, empty)}</div>`
              : nothing
          }
          ${missing.flatMap((s) => s.points).map((p) => this._renderPoint(p.entityId))}
          ${hidden ? this._renderHidden(hidden) : nothing}
        </div>
        ${this._renderDialog(
          stations,
          all.map((s) => s.station),
        )}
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
      getEntitySuggestion: (hass: HomeAssistant, entityId: string) =>
        ChargeSpotCard.getEntitySuggestion(hass, entityId),
    });
  }
}
