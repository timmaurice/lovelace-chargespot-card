import { LitElement, TemplateResult, html, svg, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import { HistoryStates, HomeAssistant } from './types.js';
import { localize } from './localize';
import {
  describePoint,
  evseId,
  formatDuration,
  occupiedStats,
  queryHistory,
  siteTitle,
  splitEvseId,
  Station,
  statusSegments,
} from './utils';
import historyStyles from './styles/history.styles.scss';

/**
 * A modal with every point of a site as a timeline coloured by status, over 24 hours or 7 days.
 * The card and the badge open it; it fires `closed` when the user closes it.
 */
export class ChargeSpotHistory extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public station!: Station;
  @property({ attribute: false }) public labels: Record<string, string> = {};
  @state() private _hours = 24;
  @state() private _history: HistoryStates = {};
  private _fetches = 0;

  protected firstUpdated(): void {
    this.shadowRoot!.querySelector('dialog')?.showModal();
    this._load(24);
  }

  private async _load(hours: number): Promise<void> {
    this._hours = hours;
    this._history = {};
    const fetch = ++this._fetches;
    try {
      const history = await queryHistory(
        this.hass,
        this.station.points.map((p) => p.entityId),
        hours * 3_600_000,
      );
      if (fetch === this._fetches) this._history = history;
    } catch {
      // Without history the dialog shows the points without lanes.
    }
  }

  protected render(): TemplateResult | typeof nothing {
    const { station } = this;
    if (!station || !this.hass) return nothing;
    const period = this._hours * 3_600_000;
    const end = Date.now();
    const start = end - period;
    const lang = this.hass.language;
    const time = new Intl.DateTimeFormat(
      lang,
      this._hours > 24
        ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' },
    );
    const close = (ev: Event) => (ev.currentTarget as HTMLElement).closest('dialog')!.close();
    return html`
      <dialog
        aria-label=${siteTitle(station)}
        @close=${() => this.dispatchEvent(new Event('closed'))}
        @click=${(ev: Event) => ev.target === ev.currentTarget && (ev.currentTarget as HTMLDialogElement).close()}
      >
        <div class="dialog-head">
          <span class="dialog-title">${siteTitle(station)}</span>
          ${[24, 168].map(
            (hours) =>
              html`<button class="period ${hours === this._hours ? 'active' : ''}" @click=${() => this._load(hours)}>
                ${localize(this.hass, hours === 24 ? 'card.period_day' : 'card.period_week')}
              </button>`,
          )}
          <button class="close" aria-label=${localize(this.hass, 'card.close')} @click=${close}>
            <ha-icon .icon=${'mdi:close'}></ha-icon>
          </button>
        </div>
        ${station.points.map(({ entityId, stateObj }) => {
          const segments = statusSegments(this._history[entityId], start, end);
          const { total, longest } = occupiedStats(segments);
          const id = evseId(this.hass, entityId, stateObj);
          const name = this.labels[entityId] ?? (stateObj ? describePoint(stateObj, lang).label : entityId);
          return html`
            <div class="lane">
              <span class="lane-name">${[name, id && splitEvseId(id)[1]].filter(Boolean).join(' · ')}</span>
              <span class="lane-stats">
                ${
                  total
                    ? localize(this.hass, 'card.occupied_total', {
                        total: formatDuration(total, lang),
                        longest: formatDuration(longest, lang),
                      })
                    : localize(this.hass, 'card.never_occupied')
                }
              </span>
              <svg class="timeline" viewBox="0 0 1000 10" preserveAspectRatio="none" role="img" aria-label=${name}>
                ${segments.map(
                  (s) =>
                    svg`<rect class=${s.status} x=${((s.from - start) / period) * 1000} y="0"
                      width=${((s.to - s.from) / period) * 1000} height="10">
                      <title>${time.format(s.from)}–${time.format(s.to)}: ${localize(this.hass, `card.status.${s.status}`)}</title>
                    </rect>`,
                )}
              </svg>
            </div>
          `;
        })}
        <div class="axis"><span>${time.format(start)}</span><span>${localize(this.hass, 'card.now')}</span></div>
      </dialog>
    `;
  }

  static styles = css`
    ${unsafeCSS(historyStyles)}
  `;
}

if (!customElements.get('chargespot-history')) customElements.define('chargespot-history', ChargeSpotHistory);
