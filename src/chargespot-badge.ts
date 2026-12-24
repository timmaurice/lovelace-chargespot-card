import { LitElement, PropertyValues, html, css, nothing, TemplateResult, unsafeCSS } from 'lit';
import styles from './styles/badge.styles.scss';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotHistory } from './history';
import {
  arrangeStations,
  formatDistance,
  freeCount,
  siteFreeLabel,
  groupStations,
  hassChanged,
  knownSites,
  positionOf,
  siteShade,
  siteTitle,
  Station,
  stationLevel,
  supportedSensors,
} from './utils';
import { localize } from './localize';
import { HomeAssistant } from './types.js';

const BADGE_NAME = 'chargespot-badge';

export interface ChargeSpotBadgeConfig {
  type: string;
  /** Any charging point of the site; the badge counts the whole site and opens its history. */
  entity?: string;
  /** A zone, person or tracker: the badge shows the nearest site with a free point instead of a fixed one. */
  nearest_free_from?: string;
  name?: string;
  show_name?: boolean;
  /** Parking spaces of the site where several plugs share one, as the card's `spaces`; not with `nearest_free_from`. */
  spaces?: number;
}

/** A dashboard badge with the free count of one site, e.g. "Office · 1 of 2 free". */
export class ChargeSpotBadge extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotBadgeConfig;
  // The history dialog while it is open: it lives in the page, outside the badge, so the badge keeps it current.
  private _dialog?: ChargeSpotHistory;

  public setConfig(config: ChargeSpotBadgeConfig): void {
    if (!config?.entity && !config?.nearest_free_from) throw new Error('entity or nearest_free_from is required');
    this._config = config;
  }

  public static getStubConfig(hass?: HomeAssistant): Partial<ChargeSpotBadgeConfig> {
    return { entity: supportedSensors(hass)[0] ?? '' };
  }

  public static async getConfigElement(): Promise<HTMLElement> {
    await import('./editor.js');
    return document.createElement('chargespot-badge-editor');
  }

  // The points a fixed badge's site has, and those that have not told theirs yet: it can turn out to be this one.
  private _watched: string[] = [];

  // A new `hass` comes on every state change in the house; the nearest free site can be any charging point's.
  protected shouldUpdate(changed: PropertyValues): boolean {
    if (!this._config || changed.size > 1 || !changed.has('hass')) return true;
    const from = this._config.nearest_free_from;
    const watched = from ? [...supportedSensors(this.hass), from] : this._watched;
    return hassChanged(changed.get('hass') as HomeAssistant | undefined, this.hass, watched);
  }

  /** The configured site, or the nearest one with a free point (none while no site has one). */
  private _site(): { station: Station; distance?: number } | undefined {
    const { entity = '', nearest_free_from: from } = this._config;
    const sites = knownSites(this.hass);
    if (from) {
      const origin = positionOf(this.hass.states[from]);
      // Without a position (a tracker that only knows home or away) there is no nearest: any site with a free point.
      return arrangeStations(sites, origin, { sort_by_distance: true, only_free: true }).find(
        (s) => (!origin || s.distance !== undefined) && freeCount(s.station) > 0,
      );
    }
    const station =
      sites.find((s) => s.points.some((p) => p.entityId === entity)) ?? groupStations(this.hass, [entity])[0];
    this._watched = [station, ...sites.filter((s) => !s.address)].flatMap((s) => s.points.map((p) => p.entityId));
    return { station: this._config.spaces ? { ...station, spaces: this._config.spaces } : station };
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this._config || !this.hass) return nothing;
    const found = this._site();
    const showName = this._config.show_name !== false;
    if (!found) {
      return html`<div class="badge unknown">
        <ha-icon .icon=${'mdi:ev-station'}></ha-icon>
        <span class="info">
          ${showName && this._config.name ? html`<span class="label">${this._config.name}</span>` : nothing}
          <span class="content">${localize(this.hass, 'card.none_free_short')}</span>
        </span>
      </div>`;
    }
    const { station: site, distance } = found;
    if (!site.points[0].stateObj) {
      return html`<div class="badge out_of_order">
        <ha-icon .icon=${'mdi:alert'}></ha-icon>
        <span class="content"
          >${localize(this.hass, 'card.entity_not_found', { entity: this._config.entity ?? '' })}</span
        >
      </div>`;
    }
    const shade = siteShade(site);
    const away =
      distance === undefined
        ? ''
        : ` · ${formatDistance(distance, this.hass.language, this.hass.config?.unit_system?.length === 'mi')}`;
    return html`
      <div
        class="badge ${stationLevel(site)}"
        style=${shade ? `--cs-shade: ${shade}` : nothing}
        role="button"
        tabindex="0"
        @click=${this._openHistory}
        @keydown=${(ev: KeyboardEvent) => (ev.key === 'Enter' || ev.key === ' ') && this._openHistory()}
      >
        <ha-icon .icon=${'mdi:ev-station'}></ha-icon>
        <span class="info">
          ${showName ? html`<span class="label">${this._config.name || siteTitle(site)}</span>` : nothing}
          <span class="content">${siteFreeLabel(this.hass, site)}${away}</span>
        </span>
      </div>
    `;
  }

  // The dialog lives outside the badge: without this it would stay on top when the browser goes back to another view.
  public disconnectedCallback(): void {
    super.disconnectedCallback();
    this._dialog?.remove();
    this._dialog = undefined;
  }

  /** Opens the site's history; a badge has no card around it, so the dialog goes into the page. */
  private _openHistory(): void {
    const station = this._site()?.station;
    if (!station) return;
    const dialog = document.createElement('chargespot-history') as ChargeSpotHistory;
    dialog.hass = this.hass;
    dialog.station = station;
    dialog.addEventListener('closed', () => {
      dialog.remove();
      this._dialog = undefined;
    });
    document.body.append(dialog);
    this._dialog = dialog;
  }

  // The open dialog follows the live states, as the card's does: its site stays the one it opened with.
  protected updated(): void {
    if (!this._dialog) return;
    this._dialog.hass = this.hass;
    const key = this._dialog.station.key;
    const own = this._site()?.station;
    const station = own?.key === key ? own : knownSites(this.hass).find((s) => s.key === key);
    if (station) this._dialog.station = station;
  }

  static styles = css`
    ${unsafeCSS(styles)}
  `;
}

if (!customElements.get(BADGE_NAME)) customElements.define(BADGE_NAME, ChargeSpotBadge);

if (typeof window !== 'undefined') {
  window.customBadges = window.customBadges || [];
  if (!window.customBadges.some((badge) => badge.type === BADGE_NAME)) {
    window.customBadges.push({
      type: BADGE_NAME,
      name: 'ChargeSpot Badge',
      description: 'Shows how many charging points of a site are free.',
      documentationURL: 'https://github.com/timmaurice/lovelace-chargespot-card',
      preview: true,
    });
  }
}
