import { LitElement, TemplateResult, html, svg, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import { Availability, HistoryStates, HomeAssistant } from './types.js';
import { localize } from './localize';
import {
  availability,
  axisTicks,
  describePoint,
  evseId,
  formatDuration,
  freeShareSlots,
  hourlyShare,
  occupiedStats,
  queryHistory,
  siteTitle,
  splitEvseId,
  Segment,
  siteSegments,
  Station,
  statusSegments,
} from './utils';
import historyStyles from './styles/history.styles.scss';

/** The whole site's colour by its share of free points: green when all are free, yellow at half, red when none is. */
function shade(free: number): string {
  const taken = 1 - free;
  return taken <= 0.5
    ? `color-mix(in srgb, var(--cs-occupied) ${taken * 200}%, var(--cs-available))`
    : `color-mix(in srgb, var(--cs-out_of_order) ${(taken - 0.5) * 200}%, var(--cs-occupied))`;
}

/** Slots of the whole site's faded timeline: half an hour over a day, two hours over a week. */
const FADE_SLOTS = { 24: 48, 168: 84 } as Record<number, number>;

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
    const week = this._hours > 24;
    const lang = this.hass.language;
    const time = new Intl.DateTimeFormat(
      lang,
      week ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' },
    );
    const tickLabel = new Intl.DateTimeFormat(
      lang,
      week ? { weekday: 'short' } : { hour: '2-digit', minute: '2-digit' },
    );
    const percent = new Intl.NumberFormat(lang, { style: 'percent' });
    const site = siteSegments(
      this._history,
      station.points.map((p) => p.entityId),
      start,
      end,
    );
    const close = (ev: Event) => (ev.currentTarget as HTMLElement).closest('dialog')!.close();
    // One timeline with its stats; for the whole site "occupied" means no point was free.
    const lane = (name: string, segments: Segment[], whole: boolean, now?: Availability) => {
      const { total, longest, share } = occupiedStats(segments);
      return html`
        <div class="lane ${whole ? 'whole' : ''}">
          <span class="lane-name">
            ${now ? html`<span class="dot ${now}" title=${localize(this.hass, `card.status.${now}`)}></span>` : nothing}
            ${name}
          </span>
          <span class="lane-stats">
            ${
              total
                ? localize(this.hass, whole ? 'card.full_total' : 'card.occupied_total', {
                    total: formatDuration(total, lang),
                    longest: formatDuration(longest, lang),
                    share: percent.format(share),
                  })
                : localize(this.hass, whole ? 'card.never_full' : 'card.never_occupied')
            }
          </span>
          <svg class="timeline" viewBox="0 0 1000 10" preserveAspectRatio="none" role="img" aria-label=${name}>
            ${
              whole
                ? this._fade(segments, start, end, time)
                : segments.map(
                    (s) =>
                      svg`<rect class=${s.status} x=${((s.from - start) / period) * 1000} y="0"
                  width=${((s.to - s.from) / period) * 1000} height="10"
                  data-tip=${`${localize(this.hass, `card.status.${s.status}`)} · ${formatDuration(s.to - s.from, lang)}\n${time.format(s.from)}–${s.to === end ? localize(this.hass, 'card.now') : time.format(s.to)}`}></rect>`,
                  )
            }
          </svg>
        </div>
      `;
    };
    return html`
      <dialog
        aria-label=${siteTitle(station)}
        @close=${() => this.dispatchEvent(new Event('closed'))}
        @click=${(ev: Event) => ev.target === ev.currentTarget && (ev.currentTarget as HTMLDialogElement).close()}
        @pointermove=${this._tip}
        @pointerdown=${this._tip}
        @pointerleave=${this._tip}
      >
        <div class="tip" hidden></div>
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
        ${station.points.length > 1 ? lane(localize(this.hass, 'card.whole_site'), site, true) : nothing}
        ${station.points.map(({ entityId, stateObj }) => {
          const id = evseId(this.hass, entityId, stateObj);
          const name = this.labels[entityId] ?? (stateObj ? describePoint(stateObj, lang).label : entityId);
          return lane(
            [name, id && splitEvseId(id)[1]].filter(Boolean).join(' · '),
            statusSegments(this._history[entityId], start, end),
            false,
            availability(stateObj?.state),
          );
        })}
        <div class="axis">
          ${axisTicks(start, end, week ? 24 : 6)
            // Leave room for "now" at the end and keep the first label inside the dialog.
            .filter((t) => t - start > period * 0.04 && t - start < period * 0.9)
            .map(
              (t) =>
                html`<span class="tick" style="left: ${((t - start) / period) * 100}%">${tickLabel.format(t)}</span>`,
            )}
          <span class="now">${localize(this.hass, 'card.now')}</span>
        </div>
        ${week && site.length ? this._typicalDay(site, lang, percent) : nothing}
      </dialog>
    `;
  }

  /**
   * The whole site as a fade between half-hour (two-hour over a week) averages instead of every change, with a
   * hover area per slot.
   */
  private _fade(segments: Segment[], start: number, end: number, time: Intl.DateTimeFormat) {
    const slots = FADE_SLOTS[this._hours];
    const width = (end - start) / slots;
    const total = this.station.points.length;
    const number = new Intl.NumberFormat(this.hass.language, { maximumFractionDigits: 1 });
    const shares = freeShareSlots(segments, start, end, slots);
    return svg`
      <defs>
        <linearGradient id="site-fade">
          ${shares.map(
            (free, i) =>
              svg`<stop offset=${(i + 0.5) / slots} style="stop-color: ${free === undefined ? 'transparent' : shade(free)}"></stop>`,
          )}
        </linearGradient>
      </defs>
      <rect class="fade" x="0" y="0" width="1000" height="10" fill="url(#site-fade)"></rect>
      ${shares.map((free, i) =>
        free === undefined
          ? nothing
          : svg`<rect class="hit" x=${(i * 1000) / slots} y="0" width=${1000 / slots} height="10"
              data-tip=${localize(this.hass, 'card.trend_slot', {
                from: time.format(start + i * width),
                to: time.format(start + (i + 1) * width),
                free: number.format(free * total),
                total,
              })}></rect>`,
      )}
    `;
  }

  /**
   * Our own tooltip for every block with a `data-tip`: the browser's SVG titles show late, and not at all in some
   * apps or on touch.
   */
  private _tip = (ev: PointerEvent): void => {
    const dialog = ev.currentTarget as HTMLDialogElement;
    const tip = dialog.querySelector<HTMLElement>('.tip')!;
    const target = ev.type === 'pointerleave' ? null : (ev.target as Element).closest?.('[data-tip]');
    tip.hidden = !target;
    if (!target) return;
    tip.textContent = target.getAttribute('data-tip');
    const box = dialog.getBoundingClientRect();
    // Kept inside the dialog; it sits above the pointer.
    const x = Math.min(Math.max(ev.clientX - box.left, tip.offsetWidth / 2 + 4), box.width - tip.offsetWidth / 2 - 4);
    tip.style.left = `${x}px`;
    tip.style.top = `${ev.clientY - box.top + dialog.scrollTop}px`;
  };

  /** The week's site timeline folded into one day: per hour, how much of the time no point was free. */
  private _typicalDay(site: Segment[], lang: string, percent: Intl.NumberFormat): TemplateResult {
    const hour = new Intl.DateTimeFormat(lang, { hour: 'numeric' });
    const at = (h: number) => hour.format(new Date(2000, 0, 1, h));
    return html`
      <div class="typical">
        <span class="lane-name">${localize(this.hass, 'card.typical_day')}</span>
        <svg
          class="hours"
          viewBox="0 0 240 40"
          preserveAspectRatio="none"
          role="img"
          aria-label=${localize(this.hass, 'card.typical_day')}
        >
          ${hourlyShare(site, 'occupied').map((share, h) =>
            share === undefined
              ? nothing
              : svg`<rect class="occupied" x=${h * 10 + 1} y=${40 - Math.max(share, 0.02) * 40} width="8"
                  height=${Math.max(share, 0.02) * 40}
                  data-tip=${localize(this.hass, 'card.typical_hour', { hour: at(h), share: percent.format(share) })}></rect>`,
          )}
        </svg>
        <div class="axis">
          ${[6, 12, 18].map((h) => html`<span class="tick" style="left: ${(h / 24) * 100}%">${at(h)}</span>`)}
        </div>
      </div>
    `;
  }

  static styles = css`
    ${unsafeCSS(historyStyles)}
  `;
}

if (!customElements.get('chargespot-history')) customElements.define('chargespot-history', ChargeSpotHistory);
