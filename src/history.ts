import { LitElement, PropertyValues, TemplateResult, html, svg, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import { Availability, HistoryStates, HomeAssistant } from './types.js';
import { localize } from './localize';
import {
  availability,
  axisTicks,
  describePoint,
  distinctTitles,
  withoutSharedPrefix,
  evseId,
  formatClock,
  formatDuration,
  freeShade,
  slotAverages,
  occupiedStats,
  sessions,
  queryHistory,
  appendChanges,
  siteTitle,
  splitEvseId,
  weekHours,
  Segment,
  siteSegments,
  capacity,
  Station,
  statusSegments,
  typicalOccupation,
} from './utils';
import { iconLegend, RankBy, renderStats, SessionOrder, StatsGroup } from './stats';
import historyStyles from './styles/history.styles.scss';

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
  /** The site's title where the card tells it apart from another of the same name ("… · Rasthof Brohltal Ost"). */
  @property({ attribute: false }) public heading?: string;
  /** The card's sites when its summary opened the dialog: `station` then holds all their points. */
  @property({ attribute: false }) public sites?: Station[];
  @state() private _hours = 24;
  /** The statistics tab: the week's sessions instead of the timelines. */
  @state() private _stats = false;
  @state() private _order: SessionOrder = 'latest';
  @state() private _rankBy: RankBy = 'count';
  @state() private _expanded = false;
  @state() private _page = 0;
  @state() private _history: HistoryStates = {};
  // A site picked from the summary's lanes: the dialog shows its points, and the arrow goes back to all sites.
  @state() private _picked?: string;
  private _fetches = 0;

  protected firstUpdated(): void {
    this.shadowRoot!.querySelector('dialog')?.showModal();
    this._load(24);
  }

  private async _load(hours: number, stats = false): Promise<void> {
    // "7 days" and the stats read the same week: switching between them needs no new query.
    const loaded = hours === this._hours && Object.keys(this._history).length > 0;
    this._hours = hours;
    this._stats = stats;
    this._expanded = false;
    this._page = 0;
    if (loaded) return;
    this._history = {};
    await this._fetch();
  }

  private async _fetch(): Promise<void> {
    const fetch = ++this._fetches;
    try {
      const history = await queryHistory(
        this.hass,
        this.station.points.map((p) => p.entityId),
        this._hours * 3_600_000,
      );
      if (fetch === this._fetches) this._history = history;
    } catch {
      // Without history the dialog shows the points without lanes.
    }
  }

  // A change while the dialog is open goes onto its history as on the card, so a lane's end matches its dot; a car
  // swap (the same status as the last entry) needs a new query.
  protected updated(changed: PropertyValues): void {
    if (!changed.has('hass') || !Object.keys(this._history).length) return;
    const appended = appendChanges(
      this.hass,
      this._history,
      this.station.points.map((p) => p.entityId),
    );
    if (!appended) this._fetch();
    else if (appended !== this._history) this._history = appended;
  }

  // A picked site that left the card's sites (all its points without data for a while, so it has no address) is
  // dropped: the dialog goes back to all sites for good instead of showing them under a back arrow.
  protected willUpdate(): void {
    if (this._picked && !this.sites?.some((s) => s.key === this._picked)) this._picked = undefined;
  }

  /** What the dialog shows: the picked site, or what it was opened for. Its history holds all their points. */
  private get _view(): { station: Station; sites?: Station[]; heading?: string } {
    const site = this._picked ? this.sites?.find((s) => s.key === this._picked) : undefined;
    if (!site) return { station: this.station, sites: this.sites, heading: this.heading };
    // The lane's name: an operator all sites share would push the part that tells it apart past the ellipsis.
    return { station: site, heading: this._siteNames().get(site.key) };
  }

  private _renderStats(start: number, end: number): TemplateResult | typeof nothing {
    // Before the week's history arrives there is nothing to count yet.
    if (!Object.keys(this._history).length) return nothing;
    const { station, sites } = this._view;
    const titles = this._siteNames();
    const groups: StatsGroup[] = sites?.length
      ? sites.map((s) => ({
          name: titles.get(s.key)!,
          ids: s.points.map((p) => p.entityId),
          spaces: s.spaces,
          points: Object.fromEntries(s.points.map((p) => [p.entityId, this._pointName(p.entityId, s.points)])),
        }))
      : station.points.map((p) => ({ name: this._pointName(p.entityId), ids: [p.entityId] }));
    return renderStats(
      this.hass,
      this._history,
      groups,
      !!sites?.length,
      { start, end, spaces: station.sites ? undefined : station.spaces },
      {
        order: this._order,
        expanded: this._expanded,
        page: this._page,
        rankBy: this._rankBy,
        onOrder: (order) => {
          this._order = order;
          this._page = 0;
        },
        onRankBy: (by) => (this._rankBy = by),
        onExpand: () => (this._expanded = !this._expanded),
        onPage: (page) => (this._page = page),
      },
    );
  }

  /**
   * The names of the card's sites, as the card tells them apart. When every one starts with the same operator
   * ("Berliner Stadtwerke · …"), that part says nothing here and is left out.
   */
  private _siteNames(): Map<string, string> {
    const sites = this.sites ?? [];
    const titles = distinctTitles(sites);
    return withoutSharedPrefix(new Map(sites.map((s) => [s.key, titles.get(s.key) ?? siteTitle(s)])));
  }

  /** A point's name with the end of its EVSE ID that tells it apart: "1" or, where pillars repeat, "E903075*1". */
  private _pointName(entityId: string, points = this._view.station.points): string {
    const stateObj = this.hass.states[entityId];
    const id = evseId(this.hass, entityId, stateObj);
    const siblings = points.map((p) => evseId(this.hass, p.entityId, p.stateObj)).filter((e): e is string => !!e);
    const name =
      this.labels[entityId] ?? (stateObj ? describePoint(stateObj, this.hass.language, this.hass).label : entityId);
    return [name, id && splitEvseId(id, siblings)[1]].filter(Boolean).join(' · ');
  }

  protected render(): TemplateResult | typeof nothing {
    const { station, sites, heading } = this._view;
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
    const ids = station.points.map((p) => p.entityId);
    // Several sites (the title's count) fill up one by one: their sum is not capped by spaces, each site's lane is.
    const site = siteSegments(this._history, ids, start, end, station.sites ? undefined : station.spaces);
    const total = station.sites ? station.points.length : capacity(station);
    const close = (ev: Event) => (ev.currentTarget as HTMLElement).closest('dialog')!.close();
    const titles = this._siteNames();
    // One timeline with its stats. A site's (`fade`: its point count and gradient id) is a fade, and "occupied"
    // there means no point was free; `top` sets the whole site apart from the lanes below.
    // One piece of a lane's stats: an icon, a short value, and the whole sentence as its tooltip.
    const stat = (icon: string, text: string, tip: string) =>
      html`<span class="part" data-tip=${tip} aria-label=${tip}><ha-icon .icon=${icon}></ha-icon>${text}</span>`;
    const lane = (
      name: string,
      segments: Segment[],
      ids: string[],
      {
        fade,
        now,
        top,
        pick,
      }: { fade?: { total: number; id: string }; now?: Availability; top?: boolean; pick?: string } = {},
    ) => {
      const { total, longest, share } = occupiedStats(segments);
      const whole = !!fade;
      // A point that was never free either (out of order all along) says its status, not "not occupied".
      const neverFree = !whole && !segments.some((s) => s.status === 'available');
      // Charging sessions in the period (one already on at its start too); for a site how long one usually lasts.
      const count = ids.reduce((sum, id) => sum + sessions(this._history[id]).length, 0);
      const typical = whole ? typicalOccupation(this._history, ids) : undefined;
      return html`
        <div class="lane ${top ? 'whole' : ''}">
          ${
            pick
              ? html`<button
                  class="lane-name pick"
                  @click=${() => {
                    this._picked = pick;
                    this._page = 0;
                  }}
                >
                  <span>${name}</span><ha-icon .icon=${'mdi:chevron-right'}></ha-icon>
                </button>`
              : html`<span class="lane-name">
                  ${
                    now
                      ? html`<span class="dot ${now}" title=${localize(this.hass, `card.status.${now}`)}></span>`
                      : nothing
                  }
                  ${name}
                </span>`
          }
          <span class="lane-stats">
            ${
              total
                ? nothing
                : html`<span class="part"
                    >${
                      neverFree
                        ? now
                          ? localize(this.hass, `card.status.${now}`)
                          : nothing
                        : localize(this.hass, whole ? 'card.never_full' : 'card.never_occupied')
                    }</span
                  >`
            }
            ${
              // Icons and short times keep the line short; each piece says in full what it is on hover or tap.
              total
                ? [
                    stat(
                      whole ? 'mdi:gauge-full' : 'mdi:timer-outline',
                      `${formatClock(total, lang)} (${percent.format(share)})`,
                      localize(this.hass, whole ? 'card.tip.full' : 'card.tip.occupied', {
                        total: formatDuration(total, lang),
                        share: percent.format(share),
                      }),
                    ),
                    stat(
                      'mdi:arrow-expand-horizontal',
                      formatClock(longest, lang),
                      localize(this.hass, whole ? 'card.tip.longest_full' : 'card.tip.longest', {
                        duration: formatDuration(longest, lang),
                      }),
                    ),
                  ]
                : nothing
            }
            ${
              count
                ? stat(
                    'mdi:car-electric-outline',
                    String(count),
                    localize(this.hass, count === 1 ? 'card.sessions_one' : 'card.sessions', { count }),
                  )
                : nothing
            }
            ${
              typical
                ? stat(
                    'mdi:approximately-equal',
                    formatClock(typical.median, lang),
                    localize(this.hass, 'card.tip.usually', { duration: formatDuration(typical.median, lang) }),
                  )
                : nothing
            }
          </span>
          <svg class="timeline" viewBox="0 0 1000 10" preserveAspectRatio="none" role="img" aria-label=${name}>
            ${
              whole
                ? this._fade(segments, start, end, time, fade!.total, fade!.id)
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
        aria-label=${heading ?? siteTitle(station)}
        @close=${() => this.dispatchEvent(new Event('closed'))}
        @click=${(ev: Event) => ev.target === ev.currentTarget && (ev.currentTarget as HTMLDialogElement).close()}
        @pointermove=${this._tip}
        @pointerdown=${this._tip}
        @pointerleave=${this._tip}
      >
        <div class="tip" hidden></div>
        <div class="dialog-head">
          ${
            this._picked
              ? html`<button
                  class="close back"
                  aria-label=${localize(this.hass, 'card.all_sites')}
                  title=${localize(this.hass, 'card.all_sites')}
                  @click=${() => {
                    this._picked = undefined;
                    this._page = 0;
                  }}
                >
                  <ha-icon .icon=${'mdi:arrow-left'}></ha-icon>
                </button>`
              : nothing
          }
          <span class="dialog-title" title=${heading ?? siteTitle(station)}>${heading ?? siteTitle(station)}</span>
          ${[24, 168].map(
            (hours) =>
              html`<button
                class="period ${!this._stats && hours === this._hours ? 'active' : ''}"
                @click=${() => this._load(hours)}
              >
                ${localize(this.hass, hours === 24 ? 'card.period_day' : 'card.period_week')}
              </button>`,
          )}
          <button
            class="period stats-tab ${this._stats ? 'active' : ''}"
            title=${localize(this.hass, 'card.stats.tab')}
            aria-label=${localize(this.hass, 'card.stats.tab')}
            aria-pressed=${this._stats}
            @click=${() => this._load(168, true)}
          >
            <ha-icon .icon=${'mdi:chart-box-outline'}></ha-icon>
          </button>
          <button class="close" aria-label=${localize(this.hass, 'card.close')} @click=${close}>
            <ha-icon .icon=${'mdi:close'}></ha-icon>
          </button>
        </div>
        ${
          this._stats
            ? this._renderStats(start, end)
            : html`
                ${
                  station.points.length > 1
                    ? lane(localize(this.hass, sites?.length ? 'card.all_sites' : 'card.whole_site'), site, ids, {
                        fade: { total, id: 'fade-all' },
                        top: true,
                      })
                    : nothing
                }
                ${
                  sites?.length
                    ? // Several sites (the card's summary): one faded lane per site instead of every point.
                      sites.map((s, i) =>
                        lane(
                          titles.get(s.key)!,
                          siteSegments(
                            this._history,
                            s.points.map((p) => p.entityId),
                            start,
                            end,
                            s.spaces,
                          ),
                          s.points.map((p) => p.entityId),
                          { fade: { total: capacity(s), id: `fade-${i}` }, pick: s.key },
                        ),
                      )
                    : station.points.map(({ entityId, stateObj }) => {
                        return lane(
                          this._pointName(entityId),
                          statusSegments(this._history[entityId], start, end),
                          [entityId],
                          { now: availability(stateObj?.state) },
                        );
                      })
                }
                <div class="axis">
                  ${axisTicks(start, end, week ? 24 : 6)
                    // Leave room for "now" at the end and keep the first label inside the dialog.
                    .filter((t) => t - start > period * 0.04 && t - start < period * 0.9)
                    .map(
                      (t) =>
                        html`<span class="tick" style="left: ${((t - start) / period) * 100}%"
                          >${tickLabel.format(t)}</span
                        >`,
                    )}
                  <span class="now">${localize(this.hass, 'card.now')}</span>
                </div>
                ${iconLegend(this.hass, [
                  ...(station.points.length > 1 ? [['mdi:gauge-full', 'full'] as [string, string]] : []),
                  ...(sites?.length ? [] : [['mdi:timer-outline', 'occupied'] as [string, string]]),
                  ['mdi:arrow-expand-horizontal', 'longest'],
                  ['mdi:car-electric-outline', 'sessions'],
                  ...(station.points.length > 1 ? [['mdi:approximately-equal', 'usually'] as [string, string]] : []),
                ])}
                ${week && site.length ? this._typicalWeek(site, lang, percent) : nothing}
              `
        }
      </dialog>
    `;
  }

  /**
   * The whole site as a fade between half-hour (two-hour over a week) averages instead of every change, with a
   * hover area per slot.
   */
  private _fade(segments: Segment[], start: number, end: number, time: Intl.DateTimeFormat, total: number, id: string) {
    const slots = FADE_SLOTS[this._hours];
    const width = (end - start) / slots;
    const number = new Intl.NumberFormat(this.hass.language, { maximumFractionDigits: 1 });
    const shares = slotAverages(segments, start, end, slots).map((slot) => slot?.share);
    return svg`
      <defs>
        <linearGradient id=${id}>
          ${shares.map(
            (free, i) =>
              svg`<stop offset=${(i + 0.5) / slots} style="stop-color: ${free === undefined ? 'transparent' : freeShade(free)}"></stop>`,
          )}
        </linearGradient>
      </defs>
      <rect class="fade" x="0" y="0" width="1000" height="10" fill="url(#${id})"></rect>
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
  /** The week's site timeline folded into weekdays and hours: per cell, how many points were free on average. */
  private _typicalWeek(site: Segment[], lang: string, percent: Intl.NumberFormat): TemplateResult {
    const hour = new Intl.DateTimeFormat(lang, { hour: 'numeric' });
    const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short' });
    const at = (h: number) => hour.format(new Date(2000, 0, 1, h));
    // 1 January 2024 was a Monday.
    const day = (d: number) => weekday.format(new Date(2024, 0, 1 + d));
    const label = localize(this.hass, 'card.typical_week');
    const now = new Date();
    const { station } = this._view;
    const total = station.sites ? station.points.length : capacity(station);
    const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    return html`
      <div class="typical">
        <span class="lane-name">${label}</span>
        <div class="week">
          <div class="days">${[0, 1, 2, 3, 4, 5, 6].map((d) => html`<span>${day(d)}</span>`)}</div>
          <svg class="hours" viewBox="0 0 240 70" preserveAspectRatio="none" role="img" aria-label=${label}>
            ${weekHours(site).flatMap((row, d) =>
              row.map((cell, h) =>
                cell === undefined
                  ? nothing
                  : svg`<rect style="fill: ${freeShade(cell.free)}" x=${h * 10 + 0.5} y=${d * 10 + 0.5} width="9" height="9"
                      data-tip=${localize(this.hass, 'card.typical_hour', {
                        hour: `${day(d)} ${at(h)}`,
                        free: number.format(cell.free * total),
                        total,
                        full: percent.format(cell.full),
                      })}></rect>`,
              ),
            )}
            ${
              // Now: the current weekday and hour, framed.
              svg`<rect class="now" x=${now.getHours() * 10 + 0.5} y=${((now.getDay() + 6) % 7) * 10 + 0.5} width="9" height="9"></rect>`
            }
          </svg>
          <div class="axis cells">
            ${[6, 12, 18].map((h) => html`<span class="tick" style="left: ${(h / 24) * 100}%">${at(h)}</span>`)}
          </div>
        </div>
        <div class="scale">
          ${localize(this.hass, 'card.legend.free', { count: 0 })}
          <span
            class="ramp"
            style="background: linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map(freeShade).join(', ')})"
          ></span>
          ${localize(this.hass, 'card.legend.free', { count: total })}
        </div>
      </div>
    `;
  }

  static styles = css`
    ${unsafeCSS(historyStyles)}
  `;
}

if (!customElements.get('chargespot-history')) customElements.define('chargespot-history', ChargeSpotHistory);
