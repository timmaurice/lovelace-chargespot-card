import { TemplateResult, html, svg, nothing } from 'lit';
import { localize } from './localize';
import { HistoryStates, HomeAssistant } from './types.js';
import {
  LENGTH_GROUPS,
  formatClock,
  formatDuration,
  bestHours,
  faultShare,
  freeShade,
  hourlyFull,
  lengthGroups,
  median,
  occupiedStats,
  refills,
  sessions,
  siteSegments,
  statusSegments,
} from './utils';

/** A row of the ranking: a point of the site, or a site when the dialog shows several. */
export interface StatsGroup {
  name: string;
  ids: string[];
  /** A site's parking spaces, where set: its share of time full counts by them. */
  spaces?: number;
  /** Point names for the list of sessions when a row is a site: "Typ 2 · 1" after the site's name. */
  points?: Record<string, string>;
}

export type SessionOrder = 'longest' | 'latest';

/** What the ranking is sorted by, highest first: sessions, typical length, share of the time busy or out of order. */
export type RankBy = 'count' | 'typical' | 'share' | 'fault';

/** How many rows the ranking shows folded, and the list of sessions per page. */
const LIMIT = { ranking: 10, sessions: 20 };

/** Icons with what each stands for, so the short values beside them read without hovering. */
export function iconLegend(hass: HomeAssistant, items: [icon: string, key: string][]): TemplateResult {
  return html`<div class="legend">
    ${items.map(([icon, key]) => html`<span><ha-icon .icon=${icon}></ha-icon>${localize(hass, `card.legend.${key}`)}</span>`)}
  </div>`;
}

/**
 * The history dialog's statistics over its period: key figures, sessions by length, arrivals by hour, a ranking of
 * the points (or sites, `sites`) and the list of sessions. Pure markup: the dialog keeps the list's order and which
 * long sections are unfolded.
 */
export function renderStats(
  hass: HomeAssistant,
  history: HistoryStates,
  groups: StatsGroup[],
  sites: boolean,
  period: { start: number; end: number; spaces?: number },
  list: {
    order: SessionOrder;
    rankBy: RankBy;
    /** The ranking unfolded past its first rows. */
    expanded: boolean;
    /** The page of the list of sessions, from 0; one past the last shows the last. */
    page: number;
    onOrder: (order: SessionOrder) => void;
    onRankBy: (by: RankBy) => void;
    onExpand: () => void;
    onPage: (page: number) => void;
  },
): TemplateResult {
  const { start, end } = period;
  const lang = hass.language;
  const t = (key: string, values?: Record<string, string | number>) => localize(hass, `card.stats.${key}`, values);
  const percent = new Intl.NumberFormat(lang, { style: 'percent' });
  const when = new Intl.DateTimeFormat(lang, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const ids = groups.flatMap((g) => g.ids);
  // Each point's sessions and each site's timeline once: the figures, charts and ranking below share them.
  const sessionsOf = new Map(ids.map((id) => [id, sessions(history[id])]));
  const finished = (id: string) =>
    sessionsOf
      .get(id)!
      .filter((s) => s.start !== undefined && s.end !== undefined)
      .map((s) => s.end! - s.start!);
  const siteOf = new Map(sites ? groups.map((g) => [g, siteSegments(history, g.ids, start, end, g.spaces)]) : []);
  const whole = sites ? [] : siteSegments(history, ids, start, end, period.spaces);
  const all = groups.flatMap((g) =>
    g.ids.flatMap((id) => {
      // A session already on when the history begins (the period's start, or later for a point added since) lasted
      // at least from then; one still on runs until now.
      const first = Math.max(start, (history[id]?.[0]?.lu ?? 0) * 1000);
      const name = g.points?.[id] ? `${g.name} · ${g.points[id]}` : g.name;
      return sessionsOf.get(id)!.map((s) => ({ ...s, name, ms: (s.end ?? end) - (s.start ?? first) }));
    }),
  );
  if (!all.length) return html`<div class="stats-empty">${t('none')}</div>`;
  const lengths = all.filter((s) => s.start !== undefined && s.end !== undefined).map((s) => s.ms);
  const typical = median(lengths);
  // The history may begin later than the period (a point added since, or a young recorder): say from when, and how
  // many sessions that makes a day.
  const since = Math.max(start, Math.min(...ids.map((id) => (history[id]?.[0]?.lu ?? Infinity) * 1000)));
  const days = (end - since) / 86_400_000;
  const perDay = new Intl.NumberFormat(lang, { maximumFractionDigits: days < 2 ? 1 : 0 });

  const groupsByLength = lengthGroups(lengths);
  const most = Math.max(...groupsByLength, 1);
  const minutes = new Intl.NumberFormat(lang, { style: 'unit', unit: 'minute', unitDisplay: 'short' });
  const hours = new Intl.NumberFormat(lang, { style: 'unit', unit: 'hour', unitDisplay: 'short' });
  const bound = (min: number) => (min < 60 ? minutes : hours).format(min < 60 ? min : min / 60);
  const range = (i: number) => {
    if (i === 0) return `< ${bound(LENGTH_GROUPS[0])}`;
    if (i === LENGTH_GROUPS.length) return `> ${bound(LENGTH_GROUPS[i - 1])}`;
    const [from, to] = [LENGTH_GROUPS[i - 1], LENGTH_GROUPS[i]];
    // "15–30 Min.", "1–2 Std.": the unit once, after the upper bound.
    return to <= 60 ? `${from}–${minutes.format(to)}` : `${from / 60}–${hours.format(to / 60)}`;
  };

  const arrivals = Array<number>(24).fill(0);
  for (const s of all) if (s.start !== undefined) arrivals[new Date(s.start).getHours()]++;
  const busiest = Math.max(...arrivals, 1);
  const hour = new Intl.DateTimeFormat(lang, { hour: 'numeric' });
  const at = (h: number) => hour.format(new Date(2000, 0, 1, h));

  // Sessions begun on each day the history covers, the first and the last one in part.
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const dayList: number[] = [];
  for (let day = midnight(since); day <= end; day = new Date(day).setDate(new Date(day).getDate() + 1)) {
    dayList.push(day);
  }
  const perDayCounts = dayList.map(
    (day) => all.filter((s) => s.start !== undefined && midnight(s.start) === day).length,
  );
  const busiestDay = Math.max(...perDayCounts, 1);
  const weekday = new Intl.DateTimeFormat(lang, { weekday: 'short' });
  const date = new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'numeric' });

  // How often the site was full at each hour of the day; across sites the average of theirs, as for the share.
  const hourlies = sites
    ? groups.filter((g) => g.ids.some((id) => history[id]?.length)).map((g) => hourlyFull(siteOf.get(g)!))
    : [hourlyFull(whole)];
  const fullAt = Array.from({ length: 24 }, (_, h) => {
    const told = hourlies.map((row) => row[h]).filter((v): v is number => v !== undefined);
    return told.length ? told.reduce((sum, v) => sum + v, 0) / told.length : undefined;
  });
  const toldHours = fullAt.filter((v): v is number => v !== undefined);
  const fullest = toldHours.length ? fullAt.indexOf(Math.max(...toldHours)) : -1;
  const best = bestHours(fullAt);
  const shareLabel = ids.length > 1 ? 'share_full' : 'share_occupied';

  // How long a point that a car left stayed free before the next one came.
  const gaps = ids.flatMap((id) => refills(history[id]));
  const refill = gaps.length >= 3 ? median(gaps) : undefined;

  const fault = (id: string) => faultShare(history[id], start, end);

  const ranking = groups
    .map((g) => ({
      name: g.name,
      known: g.ids.some((id) => history[id]?.length),
      count: g.ids.reduce((sum, id) => sum + sessionsOf.get(id)!.length, 0),
      typical: median(g.ids.flatMap(finished)),
      // A site counts as busy while no point was free, a point while it was occupied.
      share: occupiedStats(sites ? siteOf.get(g)! : statusSegments(history[g.ids[0]], start, end)).share,
      fault: g.ids.reduce((sum, id) => sum + fault(id), 0) / g.ids.length,
    }))
    // A point without a typical length goes last when sorting by it; ties go by sessions.
    .sort((a, b) => (b[list.rankBy] ?? -1) - (a[list.rankBy] ?? -1) || b.count - a.count);
  // The bars show the value the ranking is sorted by.
  const top = Math.max(...ranking.map((r) => r[list.rankBy] ?? 0)) || 1;
  // The share of the time no point was free (a single point: it was occupied). Across sites all are rarely full at
  // once, so there it is the average of the sites that have a history.
  const shares = sites ? ranking.filter((r) => r.known).map((r) => r.share) : [occupiedStats(whole).share];
  const full = shares.length ? shares.reduce((sum, share) => sum + share, 0) / shares.length : 0;
  const rankIcons: Record<RankBy, string> = {
    count: 'mdi:car-electric-outline',
    typical: 'mdi:approximately-equal',
    share: sites ? 'mdi:gauge-full' : 'mdi:timer-outline',
    fault: 'mdi:wrench-outline',
  };

  const ordered = [...all].sort((a, b) =>
    list.order === 'longest' ? b.ms - a.ms : (b.start ?? start) - (a.start ?? start),
  );
  // The ranking folds to its first rows and unfolds again; the sessions go page by page, however many there are.
  const rows = list.expanded ? ranking : ranking.slice(0, LIMIT.ranking);
  const fold =
    ranking.length > LIMIT.ranking
      ? html`<button class="show-all" @click=${list.onExpand}>
          ${list.expanded ? t('show_less') : t('show_all', { count: ranking.length })}
        </button>`
      : nothing;
  const size = LIMIT.sessions;
  const pages = Math.ceil(ordered.length / size);
  const page = Math.min(list.page, pages - 1);
  const onPage = ordered.slice(page * size, (page + 1) * size);
  const pager =
    pages > 1
      ? html`<div class="pager">
          <button aria-label=${t('previous')} ?disabled=${page === 0} @click=${() => list.onPage(page - 1)}>
            <ha-icon .icon=${'mdi:chevron-left'}></ha-icon>
          </button>
          <span>${t('page', { from: page * size + 1, to: page * size + onPage.length, total: ordered.length })}</span>
          <button aria-label=${t('next')} ?disabled=${page === pages - 1} @click=${() => list.onPage(page + 1)}>
            <ha-icon .icon=${'mdi:chevron-right'}></ha-icon>
          </button>
        </div>`
      : nothing;

  return html`
    <div class="stats">
      <div class="figures">
        <div class="figure"><span class="value">${all.length}</span>${t('sessions')}</div>
        <div class="figure">
          <span class="value">${typical !== undefined ? formatClock(typical, lang) : '–'}</span>${t('typical')}
        </div>
        <div class="figure">
          <span class="value">${lengths.length ? formatClock(Math.max(...lengths), lang) : '–'}</span>${t('longest')}
        </div>
        <div class="figure" data-tip=${sites ? t('full_sites', { share: percent.format(full) }) : nothing}>
          <span class="value">${sites ? 'Ø ' : ''}${percent.format(full)}</span
          >${t(ids.length > 1 ? 'full' : 'occupied')}
        </div>
      </div>
      <div class="stats-period">
        ${since - start > 3_600_000 ? t('since', { time: when.format(since) }) : t('last_week')}${
          days >= 1 ? html` · ${t('per_day', { count: perDay.format(all.length / days) })}` : nothing
        }
      </div>

      <!-- When it is free first, then what explains it, then the background. -->
      ${
        toldHours.length
          ? html`<h3>${t(ids.length > 1 ? 'full_by_hour' : 'occupied_by_hour')}</h3>
              <svg
                class="full-hours"
                viewBox="0 0 240 10"
                preserveAspectRatio="none"
                role="img"
                aria-label=${t(ids.length > 1 ? 'full_by_hour' : 'occupied_by_hour')}
              >
                ${fullAt.map((share, h) =>
                  share === undefined
                    ? nothing
                    : svg`<rect x=${h * 10 + 1} y="0" width="8" height="10" rx="1" style="fill: ${freeShade(1 - share)}"
                        data-tip=${`${at(h)}: ${t(shareLabel, { share: percent.format(share) })}`}></rect>`,
                )}
              </svg>
              <div class="axis cells">
                ${[6, 12, 18].map((h) => html`<span class="tick" style="left: ${(h / 24) * 100}%">${at(h)}</span>`)}
              </div>
              <div class="stats-note">
                ${
                  fullest >= 0 && fullAt[fullest]! > 0
                    ? [
                        best
                          ? t('best', {
                              range: hour.formatRange(new Date(2000, 0, 1, best[0]), new Date(2000, 0, 1, best[1])),
                            })
                          : '',
                        t('fullest', { hour: at(fullest) }),
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : t('never_full_hours')
                }
              </div>`
          : nothing
      }

      <h3>${t('by_hour')}</h3>
      <svg class="arrivals" viewBox="0 0 240 60" preserveAspectRatio="none" role="img" aria-label=${t('by_hour')}>
        ${arrivals.map(
          (count, h) =>
            svg`<rect x=${h * 10 + 1} y=${60 - (count / busiest) * 58} width="8" height=${Math.max((count / busiest) * 58, 0.5)}
              data-tip=${t('arrivals', { hour: at(h), count })}></rect>`,
        )}
      </svg>
      <div class="axis cells">
        ${[6, 12, 18].map((h) => html`<span class="tick" style="left: ${(h / 24) * 100}%">${at(h)}</span>`)}
      </div>
      ${refill !== undefined ? html`<div class="stats-note">${t('refill', { duration: formatDuration(refill, lang) })}</div>` : nothing}
      ${
        dayList.length > 1
          ? html`<h3>${t('by_day')}</h3>
              <svg
                class="per-day"
                viewBox="0 0 ${dayList.length * 10} 40"
                preserveAspectRatio="none"
                role="img"
                aria-label=${t('by_day')}
              >
                ${perDayCounts.map(
                  (count, i) =>
                    svg`<rect x=${i * 10 + 1} y=${40 - (count / busiestDay) * 38} width="8" height=${Math.max((count / busiestDay) * 38, 0.5)}
                      data-tip=${`${date.format(dayList[i])}: ${localize(hass, count === 1 ? 'card.sessions_one' : 'card.sessions', { count })}`}></rect>`,
                )}
              </svg>
              <div class="day-labels">${dayList.map((d) => html`<span>${weekday.format(d)}</span>`)}</div>`
          : nothing
      }

      <h3>${t('by_length')} <small>${t('finished', { count: lengths.length })}</small></h3>
      <div class="bars">
        ${groupsByLength.map(
          (count, i) => html`
            <span class="bar-label">${range(i)}</span>
            <span class="bar"><span style="width: ${(count / most) * 100}%"></span></span>
            <span class="bar-value"
              >${count}${lengths.length ? html` <small>(${percent.format(count / lengths.length)})</small>` : nothing}</span
            >
          `,
        )}
      </div>

      <div class="ranking">
        <h3 class="rank-head">${t(sites ? 'by_site' : 'by_point')}</h3>
        ${(['count', 'typical', 'share', 'fault'] as const).map(
          (by) =>
            html`<button
              class="period rank-sort ${by === list.rankBy ? 'active' : ''}"
              title=${t(`rank_${by}`)}
              aria-label=${t(`rank_${by}`)}
              aria-pressed=${by === list.rankBy}
              @click=${() => list.onRankBy(by)}
            >
              <ha-icon .icon=${rankIcons[by]}></ha-icon>
            </button>`,
        )}
        ${rows.map(
          (r) => html`
            <span class="rank-name">${r.name}</span>
            <span class="bar"><span style="width: ${((r[list.rankBy] ?? 0) / top) * 100}%"></span></span>
            <span
              class="rank-stat"
              data-tip=${localize(hass, r.count === 1 ? 'card.sessions_one' : 'card.sessions', { count: r.count })}
              >${r.count}</span
            >
            <span
              class="rank-stat rank-typical"
              data-tip=${
                r.typical !== undefined
                  ? localize(hass, 'card.tip.usually', { duration: formatDuration(r.typical, lang) })
                  : t('no_typical')
              }
              >${r.typical !== undefined ? formatClock(r.typical, lang) : '–'}</span
            >
            <span
              class="rank-stat"
              data-tip=${t(sites ? 'share_full' : 'share_occupied', { share: percent.format(r.share) })}
              >${percent.format(r.share)}</span
            >
            <span class="rank-stat" data-tip=${t('fault', { share: percent.format(r.fault) })}
              >${percent.format(r.fault)}</span
            >
          `,
        )}
      </div>

      ${iconLegend(hass, [
        [rankIcons.count, 'sessions'],
        [rankIcons.typical, 'usually'],
        [rankIcons.share, sites ? 'full' : 'occupied'],
        [rankIcons.fault, 'fault'],
      ])}
      ${fold}

      <div class="list-head">
        <h3>${t('list')}</h3>
        <span class="sort">
          ${(['latest', 'longest'] as const).map(
            (order) =>
              html`<button class="period ${order === list.order ? 'active' : ''}" @click=${() => list.onOrder(order)}>
                ${t(`order_${order}`)}
              </button>`,
          )}
        </span>
      </div>
      <div class="sessions">
        ${onPage.map(
          (s) => html`
            <span class="session-when">${s.start !== undefined ? when.format(s.start) : t('before')}</span>
            <span class="session-name">${s.name}</span>
            <span class="session-length ${s.end === undefined ? 'running' : ''}"
              >${s.start === undefined ? '≥ ' : ''}${formatClock(s.ms, lang)}${
                s.end === undefined ? html` <small>${t('running')}</small>` : nothing
              }</span
            >
          `,
        )}
      </div>
      ${pager}
    </div>
  `;
}
