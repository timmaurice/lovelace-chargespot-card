import { LitElement, html, css, nothing, TemplateResult, unsafeCSS } from 'lit';
import styles from './styles/badge.styles.scss';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotHistory } from './history';
import { freeCount, groupStations, stationLevel, supportedSensors } from './utils';
import { localize } from './localize';
import { HomeAssistant } from './types.js';

const BADGE_NAME = 'chargespot-badge';

export interface ChargeSpotBadgeConfig {
  type: string;
  /** Any charging point of the site; the badge counts the whole site and opens its history. */
  entity: string;
  name?: string;
  show_name?: boolean;
}

/** A dashboard badge with the free count of one site, e.g. "Office · 1 of 2 free". */
export class ChargeSpotBadge extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotBadgeConfig;

  public setConfig(config: ChargeSpotBadgeConfig): void {
    if (!config?.entity) throw new Error('entity is required');
    this._config = config;
  }

  public static getStubConfig(hass?: HomeAssistant): Partial<ChargeSpotBadgeConfig> {
    return { entity: supportedSensors(hass)[0] ?? '' };
  }

  public static async getConfigElement(): Promise<HTMLElement> {
    await import('./editor.js');
    return document.createElement('chargespot-badge-editor');
  }

  private _site() {
    const { entity } = this._config;
    const sites = groupStations(this.hass, supportedSensors(this.hass));
    return sites.find((s) => s.points.some((p) => p.entityId === entity)) ?? groupStations(this.hass, [entity])[0];
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this._config || !this.hass) return nothing;
    const site = this._site();
    if (!site.points[0].stateObj) {
      return html`<div class="badge out_of_order">
        <ha-icon .icon=${'mdi:alert'}></ha-icon>
        <span class="content">${localize(this.hass, 'card.entity_not_found', { entity: this._config.entity })}</span>
      </div>`;
    }
    const free = freeCount(site);
    const total = site.points.length;
    const showName = this._config.show_name !== false;
    return html`
      <div
        class="badge ${stationLevel(site)}"
        role="button"
        tabindex="0"
        @click=${this._openHistory}
        @keydown=${(ev: KeyboardEvent) => (ev.key === 'Enter' || ev.key === ' ') && this._openHistory()}
      >
        <ha-icon .icon=${'mdi:ev-station'}></ha-icon>
        <span class="info">
          ${showName ? html`<span class="label">${this._config.name || site.name}</span>` : nothing}
          <span class="content">${localize(this.hass, 'card.free', { free, total })}</span>
        </span>
      </div>
    `;
  }

  /** Opens the site's history; a badge has no card around it, so the dialog goes into the page. */
  private _openHistory(): void {
    const dialog = document.createElement('chargespot-history') as ChargeSpotHistory;
    dialog.hass = this.hass;
    dialog.station = this._site();
    dialog.addEventListener('closed', () => dialog.remove());
    document.body.append(dialog);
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
