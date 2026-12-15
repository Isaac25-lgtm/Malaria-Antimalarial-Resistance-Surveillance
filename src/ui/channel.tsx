// Malaria normal channel on the Overview (owner, 10 Dec 2026): weekly confirmed malaria from HMIS 033b (eHMIS) against
// the 25th, 50th and 75th percentiles of the same week in the 5 previous years, and the places in upsurge.
import { useEffect, useMemo, useState } from 'react'
import { CHANNEL, currentStatus, incidenceTrend, incidenceWeek, isoWeekOf, isoWeeksInYear, minReportingFor, normalChannel, period, screenSpikes, selectableYears, STALE_WEEKS, upsurgeStatus, upsurgeWeeks, type ChannelWeek, type UpsurgeStatus, type WeekSeries, type Zone } from '../engine/channel'
import { DATA_START_YEAR, INCIDENCE_BANDS, incidenceBand, incRound, W033B } from '../config/ehmis'
import { ehmisChildren, ehmisDescendants, ehmisPlace, ehmisSignedIn, loadChannelSeries, loadEhmisPlaces, loadPlacesUnder, loadPopulation, loadWeekTotals, type WeekTotals } from '../data/weekly'
import { nice } from './charts'
import { DistrictMap } from './maps'
import { weeklyChecksHref } from '../engine/weeklyChecks'
import { Info } from './Info'
import { fint, fmt } from './format'
import { Panel } from './Layout'
import { useStore } from './store'
import { useTip } from './Tip'

export const ZONE: Record<Zone, { label: string; fill: string; dot: string }> = {
    low: { label: 'Below the 25th percentile', fill: '#e6f4ea', dot: '#7cc47f' },
    normal: { label: 'Normal (25th percentile to median)', fill: '#c4e6cc', dot: '#2f8f5b' },
    alert: { label: 'Alert (median to 75th percentile)', fill: '#ffe9a8', dot: '#d9a400' },
    upsurge: { label: 'Upsurge (above the 75th percentile)', fill: '#f8d0cb', dot: '#c0392b' },
}

type State = 'checking' | 'off' | 'loading' | 'ready' | 'error'

/** Map colours for upsurge status, indexed by upsurgeCode(). */
export const UPSURGE_LEVELS: [string, string][] = [
    [ZONE.low.dot, 'Below the 25th percentile'],
    ['#b9dcc3', 'Normal'],
    [ZONE.alert.dot, 'Alert (above the median)'],
    ['#ef9a6b', 'Above the threshold, 1 week'],
    [ZONE.upsurge.dot, 'In upsurge (2+ weeks above the threshold)'],
]
export function upsurgeCode(s: UpsurgeStatus): number | null {
    if (!s.latest?.zone) return null
    if (s.inUpsurge) return 4
    if (s.weeksAbove === 1) return 3
    return s.latest.zone === 'alert' ? 2 : s.latest.zone === 'normal' ? 1 : 0
}

/** Weekly series for these places, loaded once eHMIS is signed in. */
export function useChannel(ids: string[], under?: { root: string; level: number }): { state: State; series: Map<string, WeekSeries> } {
    const { ds } = useStore()
    const key = [...new Set(ids)].sort().join(',')
    const [st, setSt] = useState<{ state: State; series: Map<string, WeekSeries> }>({ state: 'checking', series: new Map() })
    useEffect(() => {
        let live = true
        setSt((s) => ({ ...s, state: s.state === 'ready' ? 'loading' : s.state }))
        ehmisSignedIn()
            .then((ok) => {
                if (!ok) return live && setSt({ state: 'off', series: new Map() })
                if (!key) return live && setSt({ state: 'ready', series: new Map() })
                live && setSt((s) => ({ ...s, state: 'loading' }))
                return loadChannelSeries(key.split(','), ds.today, under).then((series) => live && setSt({ state: 'ready', series }))
            })
            .catch((e) => live && setSt({ state: e?.message === 'signed-out' ? 'off' : 'error', series: new Map() }))
        return () => {
            live = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, ds.today, under?.root, under?.level])
    return st
}

/** Channel weeks and status for a place and year; level decides whether the 80% reporting rule applies. */
export function channelFor(series: WeekSeries | undefined, year: number, level = 3): { weeks: ChannelWeek[]; status: UpsurgeStatus; year: number; excluded: { period: string; cases: number }[] } {
    // implausible weekly values (typing errors) are left out of the channel, and reported
    const screened = screenSpikes(series || new Map())
    const weeks = normalChannel(screened.series, year, minReportingFor(level))
    const used = new Set([...Array.from({ length: CHANNEL.baselineYears + 1 }, (_, i) => String(year - i))])
    return { weeks, status: upsurgeStatus(weeks), year, excluded: screened.excluded.filter((e) => used.has(e.period.slice(0, 4))) }
}

/** Line colours (validated for colour-blind separation; each line also differs by dash and is named at its end). */
export const CH_COL = { cases: '#b3261e', p75: '#d97706', p50: '#6b7280', p25: '#0d9488', mean: '#7c3aed', band: '#e9f4ee', surge: '#fbe3e0' }

/**
 * The malaria normal channel, drawn the way Uganda's outbreak reports draw it: this year's weekly cases as a bold line
 * over the 25th percentile, median and 75th percentile (threshold) lines, each named at its end, with the normal range
 * (25th to 75th percentile) lightly shaded and the weeks of an upsurge marked. The weekly reporting rate is printed
 * under each week.
 */
export function ChannelChart({ weeks, showMean, year, h = 470 }: { weeks: ChannelWeek[]; showMean: boolean; year: number; h?: number }) {
    const tip = useTip()
    const W = 1280
    const rrH = 70 // reporting strip
    const pad = { l: 76, r: 200, t: 18, b: 64 + rrH }
    const n = weeks.length
    const plotW = W - pad.l - pad.r
    const plotB = h - pad.b
    const vals = weeks.flatMap((w) => [w.p75, w.cases, showMean ? w.mean2sd : null]).filter((v): v is number => v != null)
    const { top, step } = nice(Math.max(1, ...vals) * 1.08)
    const x = (i: number) => pad.l + (i * plotW) / Math.max(1, n - 1)
    const y = (v: number) => pad.t + (1 - Math.min(v, top) / top) * (plotB - pad.t)
    const colW = plotW / Math.max(1, n - 1)
    const path = (pick: (w: ChannelWeek) => number | null) => {
        let d = ''
        let on = false
        for (const w of weeks) {
            const v = pick(w)
            if (v == null) {
                on = false
                continue
            }
            d += `${on ? 'L' : 'M'}${x(w.week - 1).toFixed(1)},${y(v).toFixed(1)}`
            on = true
        }
        return d
    }
    // the normal range (25th to 75th percentile), in continuous runs
    const bands: string[] = []
    let run: ChannelWeek[] = []
    const flush = () => {
        if (run.length > 1)
            bands.push('M' + run.map((w) => `${x(w.week - 1).toFixed(1)},${y(w.p75!).toFixed(1)}`).join('L') + 'L' + [...run].reverse().map((w) => `${x(w.week - 1).toFixed(1)},${y(w.p25!).toFixed(1)}`).join('L') + 'Z')
        run = []
    }
    for (const w of weeks) (w.p25 != null && w.p75 != null ? run.push(w) : flush())
    flush()
    // weeks belonging to an upsurge: the engine's own runs, so shading always agrees with the status line
    const surge = upsurgeWeeks(weeks)
    const lastRr = Math.max(0, ...weeks.filter((w) => w.rr != null || w.cases != null).map((w) => w.week))
    // direct labels at the right-hand end, nudged apart so they never overlap
    const lastOf = (pick: (w: ChannelWeek) => number | null) => {
        for (let k = weeks.length - 1; k >= 0; k--) {
            const v = pick(weeks[k])
            if (v != null) return { v, i: k }
        }
        return null
    }
    const series = [
        { key: 'cases', label: `${year} confirmed cases`, col: CH_COL.cases, pick: (w: ChannelWeek) => w.cases },
        { key: 'p75', label: '75th percentile (threshold)', col: CH_COL.p75, pick: (w: ChannelWeek) => w.p75 },
        { key: 'p50', label: 'Median', col: CH_COL.p50, pick: (w: ChannelWeek) => w.p50 },
        { key: 'p25', label: '25th percentile', col: CH_COL.p25, pick: (w: ChannelWeek) => w.p25 },
        ...(showMean ? [{ key: 'mean', label: 'Mean + 2 SD', col: CH_COL.mean, pick: (w: ChannelWeek) => w.mean2sd }] : []),
    ]
    const labels = series
        .map((s2) => ({ ...s2, end: lastOf(s2.pick) }))
        .filter((s2) => s2.end)
        .map((s2) => ({ ...s2, ly: y(s2.end!.v) }))
        .sort((a, b) => a.ly - b.ly)
    for (let k = 1; k < labels.length; k++) if (labels[k].ly - labels[k - 1].ly < 16) labels[k].ly = labels[k - 1].ly + 16
    const yt: number[] = []
    for (let v = 0; v <= top + 1e-9; v += step) yt.push(v)
    const rrTop = plotB + 46 // below the week numbers
    const rrY = (v: number) => rrTop + (1 - Math.min(100, v) / 100) * (rrH - 16)
    return (
        <svg viewBox={`0 0 ${W} ${h}`} width="100%" role="img" aria-label={`Malaria normal channel ${year}: weekly confirmed cases against the 25th, 50th and 75th percentiles of the 5 previous years`} className="ch-svg">
            {/* upsurge weeks */}
            {[...surge].map((k) => (
                <rect key={'s' + k} x={x(k - 1) - colW / 2} y={pad.t} width={colW} height={plotB - pad.t} fill={CH_COL.surge} />
            ))}
            {/* grid and y axis */}
            {yt.map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={pad.l + plotW} y1={y(v)} y2={y(v)} stroke="#e8ecf1" />
                    <text x={pad.l - 10} y={y(v) + 4.5} textAnchor="end" fontSize={13} fill="#5b6b7d">{fint(v)}</text>
                </g>
            ))}
            <text transform={`translate(18 ${(pad.t + plotB) / 2}) rotate(-90)`} textAnchor="middle" fontSize={13} fill="#34495e" fontWeight={600}>Confirmed cases per week</text>
            {/* normal range */}
            {bands.map((d, k) => <path key={'b' + k} d={d} fill={CH_COL.band} />)}
            {/* reference lines */}
            <path d={path((w) => w.p25)} fill="none" stroke={CH_COL.p25} strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" />
            <path d={path((w) => w.p50)} fill="none" stroke={CH_COL.p50} strokeWidth={1.6} strokeDasharray="7 5" />
            <path d={path((w) => w.p75)} fill="none" stroke={CH_COL.p75} strokeWidth={2.4} />
            {showMean && <path d={path((w) => w.mean2sd)} fill="none" stroke={CH_COL.mean} strokeWidth={2} strokeDasharray="12 5" />}
            {/* this year */}
            <path d={path((w) => w.cases)} fill="none" stroke={CH_COL.cases} strokeWidth={3} strokeLinejoin="round" />
            {weeks.filter((w) => w.cases != null).map((w) => {
                const up = surge.has(w.week)
                return (
                    <circle key={'c' + w.week} cx={x(w.week - 1)} cy={y(w.cases!)} r={up ? 5 : 3.6}
                        fill={w.lowReporting ? '#ffffff' : up ? CH_COL.cases : '#ffffff'}
                        stroke={w.lowReporting ? '#8a98a6' : CH_COL.cases} strokeWidth={w.lowReporting ? 1.6 : 2} strokeDasharray={w.lowReporting ? '2 2' : undefined} />
                )
            })}
            {/* direct labels */}
            {labels.map((s2) => (
                <g key={'l' + s2.key}>
                    <line x1={x(s2.end!.i) + 6} x2={pad.l + plotW + 8} y1={y(s2.end!.v)} y2={s2.ly} stroke={s2.col} strokeWidth={1} opacity={0.6} />
                    <text x={pad.l + plotW + 12} y={s2.ly + 4.5} fontSize={13.5} fontWeight={s2.key === 'cases' || s2.key === 'p75' ? 700 : 500} fill="#1f2d3d">
                        <tspan fill={s2.col}>● </tspan>
                        {s2.label}
                    </text>
                </g>
            ))}
            {/* x axis */}
            <line x1={pad.l} x2={pad.l + plotW} y1={plotB} y2={plotB} stroke="#b8c2cc" />
            {weeks.filter((w) => w.week === 1 || w.week % 2 === 0).map((w) => (
                <text key={'x' + w.week} x={x(w.week - 1)} y={plotB + 18} textAnchor="middle" fontSize={12} fill="#5b6b7d">{w.week}</text>
            ))}
            {/* reporting rate per week, printed */}
            <text x={pad.l - 10} y={rrTop + 18} textAnchor="end" fontSize={11.5} fill="#34495e" fontWeight={600}>Reports</text>
            <text x={pad.l - 10} y={rrTop + 32} textAnchor="end" fontSize={11.5} fill="#34495e" fontWeight={600}>received %</text>
            <line x1={pad.l} x2={pad.l + plotW} y1={rrY(CHANNEL.minReporting)} y2={rrY(CHANNEL.minReporting)} stroke="#c0392b" strokeDasharray="3 3" strokeWidth={0.8} />
            <text x={pad.l + plotW + 12} y={rrY(CHANNEL.minReporting) + 4} fontSize={11.5} fill="#c0392b">{CHANNEL.minReporting}% reporting line</text>
            {/* weeks with no reporting figure (up to the newest week with any figure): a dash, so missing is not read as 0% */}
            {weeks.filter((w) => w.rr == null && w.week <= lastRr).map((w) => (
                <text key={'m' + w.week} x={x(w.week - 1)} y={rrTop + (rrH - 16) - 3} textAnchor="middle" fontSize={9.5} fill="#9aa5b1">–</text>
            ))}
            {weeks.filter((w) => w.rr != null).map((w) => {
                const v = Math.min(100, w.rr!)
                const low = w.rr! < CHANNEL.minReporting
                return (
                    <g key={'r' + w.week}>
                        <rect x={x(w.week - 1) - colW * 0.36} y={rrY(v)} width={colW * 0.72} height={Math.max(1, rrTop + (rrH - 16) - rrY(v))} rx={2} fill={low ? '#e7a59c' : '#a9bfd2'} />
                        <text x={x(w.week - 1)} y={rrY(v) - 3} textAnchor="middle" fontSize={9.5} fill={low ? '#a1291f' : '#34495e'}>{Math.round(w.rr!)}</text>
                    </g>
                )
            })}
            <text x={pad.l + plotW / 2} y={h - 6} textAnchor="middle" fontSize={13} fill="#34495e" fontWeight={600}>Epidemiological week</text>
            {/* hover targets */}
            {weeks.map((w) => (
                <rect key={'h' + w.week} x={x(w.week - 1) - colW / 2} y={pad.t} width={colW} height={h - pad.t} fill="transparent"
                    {...tip(
                        <>
                            <b>Week {w.week}, {year}</b>
                            Confirmed cases: {w.cases == null ? 'not reported yet' : fint(w.cases)}
                            {w.rr != null && <> · reports received {fmt(w.rr)}%</>}
                            {w.lowReporting && <><br /><i>Under {CHANNEL.minReporting}% of reports: not counted</i></>}
                            <br />
                            75th percentile (threshold): {w.p75 == null ? '—' : fint(w.p75)}
                            <br />
                            Median: {w.p50 == null ? '—' : fint(w.p50)} · 25th percentile: {w.p25 == null ? '—' : fint(w.p25)}
                            {showMean && w.mean2sd != null && <><br />Mean + 2 SD: {fint(w.mean2sd)}</>}
                            {w.zone && <><br />{ZONE[w.zone].label}{surge.has(w.week) ? ' · part of an upsurge' : ''}</>}
                        </>
                    )}
                />
            ))}
        </svg>
    )
}

export function statusText(s: UpsurgeStatus): { text: string; tone: Zone | 'none' } {
    if (!s.latest) return { text: 'No adequately reported week yet', tone: 'none' }
    if (s.inUpsurge) return { text: `In upsurge: ${s.weeksAbove} weeks in a row above the threshold (to week ${s.latest.week})`, tone: 'upsurge' }
    if (s.weeksAbove === 1) return { text: `Above the threshold in week ${s.latest.week}; one more week makes an upsurge`, tone: 'alert' }
    return { text: `Week ${s.latest.week}: ${ZONE[s.latest.zone!].label.toLowerCase()}`, tone: s.latest.zone! }
}

function SignInToEhmis() {
    return (
        <div className="ch-off">
            <p>The malaria normal channel uses weekly HMIS 033b figures from eHMIS. Sign in to eHMIS to see it.</p>
            <a className="more-btn" href="/signin.html?ehmis=1">Sign in to eHMIS</a>
        </div>
    )
}

/** The places the eHMIS account can see (regions and districts), loaded once eHMIS is signed in. */
export function useEhmisPlaces(): { roots: string[]; ready: boolean } {
    const [st, setSt] = useState<{ roots: string[]; ready: boolean }>({ roots: [], ready: false })
    useEffect(() => {
        let live = true
        ehmisSignedIn()
            .then((ok) => (ok ? loadEhmisPlaces() : []))
            .then((roots) => live && setSt({ roots, ready: true }))
            .catch(() => live && setSt({ roots: [], ready: true }))
        return () => {
            live = false
        }
    }, [])
    return st
}

/** Name of a place from eHMIS, or from eRegisters. */
export function usePlaceName(): (id: string) => string {
    const { ds } = useStore()
    return (id) => ehmisPlace(id)?.name || ds.units[id]?.name || id
}
const levelOf = (id: string, fallback?: number) => ehmisPlace(id)?.level ?? fallback ?? 0
function districtOf(id: string): string | null {
    let p = ehmisPlace(id)
    while (p && p.level > 3) p = ehmisPlace(p.parent || '')
    return p && p.level === 3 ? p.id : null
}

/**
 * Starts the eHMIS downloads the Overview needs while the eRegisters records load, so the normal channel, the weekly
 * reports and the incidence map are ready when the dashboard opens (owner, 15 Dec 2026). It asks for exactly what the
 * panels ask for, through the same caches, so a panel opened early simply waits for the same download.
 */
export async function prefetchOverview(today: string, fallback?: { id: string; level: number }): Promise<void> {
    if (!(await ehmisSignedIn())) return
    const roots = await loadEhmisPlaces()
    const place = roots.find((r) => ehmisPlace(r)?.level === 1) ?? fallback?.id ?? roots[0]
    if (!place) return
    const lvl = levelOf(place, fallback?.id === place ? fallback.level : undefined)
    const year = isoWeekOf(today).year
    const weekly = loadChannelSeries([place], today).then((s) => {
        const wk = channelFor(s.get(place), year, lvl).status.latest
        return wk ? loadWeekTotals(place, lvl >= 6, wk.period) : null
    })
    const { root, ids } = incidenceDistricts(place, lvl)
    const incidence = ids.length ? loadChannelSeries(ids, today, { root, level: 3 }).then(() => loadPopulation(ids, year)) : null
    await Promise.allSettled([weekly, incidence])
}

/**
 * The normal channel's own place and year (any place the eHMIS account can see). It starts at the whole country when
 * the eHMIS account can see it (owner, 15 Dec 2026), otherwise at the dashboard's place. `setPlace(null)` follows the
 * dashboard's place.
 */
export interface ChannelChoice {
    place: string
    year: number
    setPlace: (id: string | null) => void
    setYear: (y: number) => void
    following: boolean
}
export function useChannelChoice(): ChannelChoice {
    const { st, ds } = useStore()
    const { roots } = useEhmisPlaces()
    const national = roots.find((r) => ehmisPlace(r)?.level === 1) ?? null
    // undefined: not chosen yet (the country); null: follow the dashboard's place; a string: the place chosen here
    const [place, setPlace] = useState<string | null | undefined>(undefined)
    const [year, setYear] = useState<number | null>(null)
    // an account with several districts has the made-up place "__mine__", which eHMIS does not know: use its first eHMIS place
    const home = st.unit.startsWith('__') ? (roots[0] ?? st.unit) : st.unit
    const shown = place === undefined ? (national ?? home) : (place ?? home)
    return { place: shown, year: year ?? isoWeekOf(ds.today).year, setPlace, setYear, following: shown === home }
}

function ChannelControls({ c }: { c: ChannelChoice }) {
    const { ds } = useStore()
    const { roots, ready } = useEhmisPlaces()
    const name = usePlaceName()
    const [, bump] = useState(0)
    const district = levelOf(c.place, ds.units[c.place]?.level) >= 3 ? districtOf(c.place) || (ds.units[c.place]?.level === 3 ? c.place : null) : null
    useEffect(() => {
        if (!district) return
        let live = true
        loadPlacesUnder(district).then(() => live && bump((v) => v + 1)).catch(() => {})
        return () => {
            live = false
        }
    }, [district])
    if (!ready || !roots.length) return null
    const area = district || c.place
    const areaOptions: { id: string; label: string }[] = []
    const walk = (id: string, depth: number) => {
        const p = ehmisPlace(id)
        if (!p || p.level > 3) return
        areaOptions.push({ id, label: '\u00a0\u00a0\u00a0'.repeat(depth) + p.name })
        if (p.level < 3) ehmisChildren(id).forEach((ch) => walk(ch.id, depth + 1))
    }
    roots.forEach((r) => walk(r, 0))
    const within: { id: string; label: string }[] = []
    if (district)
        for (const sc of ehmisChildren(district).flatMap((x) => (x.level === 4 ? ehmisChildren(x.id) : [x]))) {
            within.push({ id: sc.id, label: sc.name })
            for (const f of ehmisDescendants(sc.id, 6)) within.push({ id: f.id, label: '\u00a0\u00a0\u00a0· ' + f.name })
        }
    const years = selectableYears(isoWeekOf(ds.today).year, DATA_START_YEAR)
    return (
        <div className="ch-controls no-export">
            <label>
                Place
                <select value={area} onChange={(e) => c.setPlace(e.target.value)}>
                    {!areaOptions.some((o) => o.id === area) && <option value={area}>{name(area)}</option>}
                    {areaOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                </select>
            </label>
            {district && (
                <label>
                    Within {name(district)}
                    <select value={c.place === district ? '' : c.place} onChange={(e) => c.setPlace(e.target.value || district)}>
                        <option value="">Whole district</option>
                        {within.map((o) => (
                            <option key={o.id} value={o.id}>{o.label}</option>
                        ))}
                    </select>
                </label>
            )}
            <label>
                Year
                <select value={c.year} onChange={(e) => c.setYear(+e.target.value)}>
                    {years.map((y) => (
                        <option key={y} value={y}>{y}</option>
                    ))}
                </select>
            </label>
            {!c.following && (
                <button type="button" className="more-btn ghost" onClick={() => c.setPlace(null)}>
                    Show the dashboard's place
                </button>
            )}
        </div>
    )
}

export function NormalChannelPanel({ c }: { c: ChannelChoice }) {
    const name = usePlaceName()
    const { state, series } = useChannel([c.place])
    const [showMean, setShowMean] = useState(false)
    const { ds } = useStore()
    const lvl = levelOf(c.place, ds.units[c.place]?.level)
    const { weeks, status, year, excluded } = channelFor(series.get(c.place), c.year, lvl)
    const s = statusText(status)
    const hasBaseline = weeks.some((w) => w.p75 != null)
    return (
        <Panel
            title="Malaria normal channel"
            sub={`${name(c.place)} · ${year} · confirmed cases per week (HMIS 033b)`}
            name="Malaria normal channel"
            extra={
                state === 'ready' && hasBaseline ? (
                    <label className="ch-toggle no-export">
                        <input type="checkbox" checked={showMean} onChange={(e) => setShowMean(e.target.checked)} /> mean + 2 SD
                    </label>
                ) : undefined
            }
        >
            {state !== 'off' && <ChannelControls c={c} />}
            {state === 'off' ? (
                <SignInToEhmis />
            ) : state === 'error' ? (
                <p className="muted">eHMIS could not be reached. The normal channel will load when it is available.</p>
            ) : state !== 'ready' ? (
                <p className="muted">Loading weekly figures from eHMIS…</p>
            ) : !hasBaseline ? (
                <p className="muted">There are not enough past years of 033b reports for this place and year to draw a normal channel.</p>
            ) : (
                <>
                    <div className={`ch-status z-${s.tone}`}>{s.text}</div>
                    <UpsurgePanel c={c} compact />
                    <ChannelChart weeks={weeks} showMean={showMean} year={year} />
                    <div className="legend ch-legend">
                        <span><i className="ln" style={{ background: CH_COL.cases }} />{year} confirmed cases</span>
                        <span><i className="ln" style={{ background: CH_COL.p75 }} />75th percentile: epidemic threshold</span>
                        <span><i className="ln dash" style={{ borderColor: CH_COL.p50 }} />Median</span>
                        <span><i className="ln dot" style={{ borderColor: CH_COL.p25 }} />25th percentile</span>
                        {showMean && <span><i className="ln dash" style={{ borderColor: CH_COL.mean }} />Mean + 2 SD</span>}
                        <span><i style={{ background: CH_COL.band }} />Normal range (25th–75th percentile)</span>
                        <span><i style={{ background: CH_COL.surge }} />Upsurge weeks</span>
                        <span className="muted">filled red dot = week in an upsurge · grey hollow dot = under {CHANNEL.minReporting}% of reports, not counted</span>
                    </div>
                    {excluded.length > 0 && (
                        <p className="note bad">
                            Left out as implausible (more than 10 times this place's usual week): {excluded.map((e) => `${e.period.replace('W', ' week ')} (${fint(e.cases)} cases)`).join('; ')}.
                        </p>
                    )}
                    <p className="note">
                        Baseline: the same week in the {CHANNEL.baselineYears} previous years ({year - CHANNEL.baselineYears}–{year - 1}; years without 033b data are left out). Threshold: the 75th percentile (Uganda's malaria epidemic preparedness and response plan). An upsurge is {CHANNEL.upsurgeWeeks} or more weeks in a row above the threshold
                        {lvl >= 3
                            ? `, counting only weeks with at least ${CHANNEL.minReporting}% of reports.`
                            : `. National and regional 033b reporting is usually about 70–75% every week, so every week is counted here; the ${CHANNEL.minReporting}% rule applies to districts and facilities, where upsurges are declared.`}
                    </p>
                </>
            )}
        </Panel>
    )
}

/** Places to list under the chosen one: districts for the country or a region, facilities for a district or below.
 *  Uses eHMIS places when loaded (any place the eHMIS account sees), otherwise the eRegisters hierarchy. */
export function channelPlaces(eng: ReturnType<typeof useStore>['eng'], u: string): string[] {
    const lvl = levelOf(u, eng.ds.units[u]?.level)
    if (ehmisPlace(u)) {
        if (lvl < 3) return ehmisDescendants(u, 3).map((p) => p.id)
        if (lvl < 6) return ehmisDescendants(u, 6).map((p) => p.id)
        return []
    }
    const unit = eng.ds.units[u]
    if (!unit) return []
    if (unit.level < 3) {
        const out: string[] = []
        const walk = (id: string) => {
            const x = eng.ds.units[id]
            if (!x) return
            if (x.level === 3) out.push(id)
            else if (x.level < 3) x.children.forEach(walk)
        }
        walk(u)
        return out
    }
    return eng.facilities(u).filter((f) => f !== u)
}

export function UpsurgePanel({ c, compact = false }: { c: ChannelChoice; compact?: boolean }) {
    const { eng, ds, select } = useStore()
    const name = usePlaceName()
    const u = c.place
    const [, bump] = useState(0)
    const lvl = levelOf(u, ds.units[u]?.level)
    const district = lvl >= 3 ? districtOf(u) : null
    useEffect(() => {
        if (!district) return
        let live = true
        loadPlacesUnder(district).then(() => live && bump((v) => v + 1)).catch(() => {})
        return () => {
            live = false
        }
    }, [district])
    const places = channelPlaces(eng, u)
    const { state, series } = useChannel(places, lvl < 3 && ehmisPlace(u) ? { root: u, level: 3 } : undefined)
    function ratio(r: { status: UpsurgeStatus }) {
        const w = r.status.latest
        return w && w.p75 ? (w.cases ?? 0) / w.p75 : 0
    }
    const placeKey = places.join(',')
    const all = useMemo(() => places.map(id => ({ id, ...channelFor(series.get(id), c.year) })).filter(r => r.status.latest),
        [placeKey, series, c.year])
    // a place whose last adequately reported week is far behind the others is not current: not counted, shown apart
    const newest = Math.max(0, ...all.map((r) => r.status.latest!.week))
    const isStale = (r: (typeof all)[number]) => !currentStatus(r.status, newest)
    const rows = all
        .filter((r) => !isStale(r))
        // most severe first: in upsurge, above the threshold one week, alert, normal, low; then cases relative to the threshold
        .sort((a, b) => (upsurgeCode(b.status) ?? -1) - (upsurgeCode(a.status) ?? -1) || ratio(b) - ratio(a))
    const stale = all.filter(isStale).sort((a, b) => a.status.latest!.week - b.status.latest!.week)
    const up = rows.filter((r) => r.status.inUpsurge)
    const kind = lvl < 3 ? 'districts' : 'health facilities'
    // open a place: in the dashboard when the eRegisters account covers it, otherwise in the normal channel only
    const open = (id: string) => (ds.units[id] ? (select(id), c.setPlace(null)) : c.setPlace(id))
    // one line inside the normal channel panel (owner, 10 Dec 2026: the chart runs full width, no table beside it)
    if (compact) {
        if (state !== 'ready' || !places.length || !all.length) return null
        return (
            <div className="ch-upline">
                <b className={up.length ? 'bad' : ''}>{fint(up.length)}</b> of {fint(rows.length)} {kind} in upsurge
                {up.length > 0 && ': '}
                {up.slice(0, 20).map((r, i) => (
                    <span key={r.id}>
                        {i > 0 && ', '}
                        <span className="click" onClick={() => open(r.id)}>{name(r.id)}</span> ({r.status.weeksAbove} wk)
                    </span>
                ))}
                {up.length > 20 && ` and ${fint(up.length - 20)} more`}
                {stale.length > 0 && <span className="muted"> · {fint(stale.length)} not counted: no adequately reported week in the last {STALE_WEEKS} weeks</span>}
            </div>
        )
    }
    return (
        <Panel title={`${kind[0].toUpperCase() + kind.slice(1)} in upsurge`} sub={`${name(u)} · ${c.year} · above the 75th percentile, 2+ weeks in a row`} name="Places in upsurge">
            {state === 'off' ? (
                <SignInToEhmis />
            ) : state !== 'ready' ? (
                <p className="muted">{state === 'error' ? 'eHMIS could not be reached.' : 'Loading weekly figures from eHMIS…'}</p>
            ) : !places.length ? (
                <p className="muted">No places under this one.</p>
            ) : (
                <>
                    <div className="ch-count">
                        <b className={up.length ? 'bad' : ''}>{fint(up.length)}</b> of {fint(rows.length)} {kind} in upsurge
                    </div>
                    <table className="mini-tbl">
                        <thead>
                            <tr>
                                <th style={{ textAlign: 'left' }}>Place</th>
                                <th>Week</th>
                                <th>Cases</th>
                                <th title="75th percentile of the same week in the 5 previous years">Threshold</th>
                                <th title="Consecutive adequately reported weeks above the threshold">Above</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.slice(0, 15).map((r) => (
                                <tr key={r.id}>
                                    <td className="click" style={{ textAlign: 'left' }} onClick={() => open(r.id)}>
                                        <i className="rag-dot" style={{ background: ZONE[r.status.latest!.zone!].dot }} />
                                        {name(r.id)}
                                    </td>
                                    <td>W{r.status.latest!.week}</td>
                                    <td>{fint(r.status.latest!.cases)}</td>
                                    <td>{fint(r.status.latest!.p75)}</td>
                                    <td className={r.status.inUpsurge ? 'bad' : ''}>{r.status.weeksAbove ? `${r.status.weeksAbove} wk` : '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {rows.length > 15 && <p className="note">Showing the 15 most affected of {fint(rows.length)}.</p>}
                    {stale.length > 0 && (
                        <p className="note">
                            Not counted, no adequately reported week since: {stale.slice(0, 12).map((r) => `${name(r.id)} (week ${r.status.latest!.week})`).join(', ')}
                            {stale.length > 12 ? ` and ${fint(stale.length - 12)} more` : ''}. Their 033b reporting is below {CHANNEL.minReporting}% in recent weeks.
                        </p>
                    )}
                </>
            )}
        </Panel>
    )
}

/** The latest adequately reported week's 033b malaria figures for the chosen place and year, summed facility by
 *  facility with implausible values left out (and listed). */
export function WeeklyStatus({ c }: { c: ChannelChoice }) {
    const { ds } = useStore()
    const name = usePlaceName()
    const u = c.place
    const { state, series } = useChannel([u])
    const lvl = levelOf(u, ds.units[u]?.level)
    const { status } = channelFor(series.get(u), c.year, lvl)
    const wk = status.latest
    const [details, setWeek] = useState<{ key: string; data: WeekTotals } | null>(null)
    const detailKey = u + '|' + wk?.period
    const week = details?.key === detailKey ? details.data : null
    useEffect(() => {
        if (state !== 'ready' || !wk) return
        let live = true
        setWeek(null)
        loadWeekTotals(u, lvl >= 6, wk.period).then(data => live && setWeek({ key: detailKey, data })).catch(() => live && setWeek(null))
        return () => {
            live = false
        }
    }, [state, u, wk?.period, lvl])
    if (state !== 'ready' || !wk || !week) return null
    const d = week.totals
    const value = (item: keyof typeof W033B) => d[item] ?? null
    const sum = (first: keyof typeof W033B, second: keyof typeof W033B) => {
        if (week.excluded.some(e => e.item === first || e.item === second)) return null
        return d[first] == null && d[second] == null ? null : (d[first] ?? 0) + (d[second] ?? 0)
    }
    const tested = sum('rdtTested', 'bsTested')
    const pos = sum('rdtPositive', 'bsPositive')
    const negTreated = sum('rdtNegativeTreated', 'bsNegativeTreated')
    const pct = (n: number | null, denominator: number | null) =>
        n != null && denominator != null && denominator > 0 && n <= denominator ? `${fmt((100 * n) / denominator)}%` : '—'
    const items: [string, string, string?][] = [
        ['Confirmed cases', fint(value('confirmed'))],
        ['Suspected (fever)', fint(value('suspected'))],
        ['Tested (RDT + microscopy)', fint(tested)],
        ['Test positivity', pct(pos, tested)],
        ['Malaria deaths', fint(value('deaths'))],
        ['Negatives treated', fint(negTreated), `${pct(negTreated, tested != null && pos != null ? tested - pos : null)} of negative tests`],
        ['Treated without a test', fint(value('notTestedTreated'))],
        ['AL 20/120 stock on hand', fint(value('alStock')), 'tablets'],
        ['RDT stock on hand', fint(value('rdtStock')), 'tests'],
    ]
    const LABEL: Record<string, string> = { suspected: 'suspected', rdtTested: 'RDT tests', bsTested: 'microscopy tests', rdtPositive: 'RDT positives', bsPositive: 'microscopy positives', confirmed: 'confirmed cases', deaths: 'deaths', alStock: 'AL tablets in stock', rdtStock: 'RDTs in stock' }
    return (
        <Panel title={`Week ${wk.week} of ${c.year} in HMIS 033b`} sub={`${name(u)} · ${fmt(wk.rr)}% of reports received · ${fint(week.facilities)} facilities with malaria values`} name="Weekly malaria status">
            <div className="wk-grid">
                {items.map(([label, value, sub]) => (
                    <div key={label} className="wk-item">
                        <span>{label} <Info k={label} /></span>
                        <b>{value}</b>
                        {sub && <small>{sub}</small>}
                    </div>
                ))}
            </div>
            {week.excluded.length > 0 && (
                <p className="note bad">
                    Left out as impossible for one facility in one week ({week.excluded.length}):{' '}
                    {week.excluded.slice(0, 8).map((e) => `${e.facility}: ${fint(e.value)} ${LABEL[e.item] || e.item}`).join('; ')}
                    {week.excluded.length > 8 ? '; …' : ''}. These are likely typing errors in 033b and should be corrected at the facility.
                </p>
            )}
            <a className="wk-more" href={weeklyChecksHref(u, wk.period)} onClick={() => window.scrollTo({ top: 0 })}>
                All data checks for this week: impossible figures, unusual jumps, figures that do not add up, missing reports →
            </a>
        </Panel>
    )
}

// ---------- weekly incidence by district (map + last 5 weeks) ----------
const bandOf = incidenceBand
const incColour = (v: number | null) => bandOf(v)?.colour || '#e9ebee'
const FEW_REPORTS = '#c9ced6'

/** Districts to show for the chosen place: all under the country or a region; for a district or below, its region. */
export function incidenceDistricts(place: string, level: number): { root: string; ids: string[]; highlight: string | null } {
    if (level < 3) return { root: place, ids: ehmisDescendants(place, 3).map((p) => p.id), highlight: null }
    const d = districtOf(place) || place
    const parent = ehmisPlace(d)?.parent
    const siblings = parent ? ehmisDescendants(parent, 3).map(p => p.id) : []
    if (parent && siblings.includes(d)) return { root: parent, ids: siblings, highlight: d }
    return { root: d, ids: level === 3 || ehmisPlace(d)?.level === 3 ? [d] : [], highlight: d }
}

export function IncidenceSection({ c }: { c: ChannelChoice }) {
    const { ds, select } = useStore()
    const name = usePlaceName()
    useEhmisPlaces()
    const lvl = levelOf(c.place, ds.units[c.place]?.level)
    const { root, ids, highlight } = incidenceDistricts(c.place, lvl)
    const { state, series: raw } = useChannel(ids, { root, level: 3 })
    // Screen each series once per load, then reuse it across map and ranking.
    const series = useMemo(() => new Map([...raw].map(([id, x]) => [id, screenSpikes(x).series])), [raw])
    // status, values and selection key travel together, so a later success for the same selection clears an old error
    const [popResult, setPop] = useState<{ key: string; values: Map<string, number | null> | null; error: boolean } | null>(null)
    const [all, setAll] = useState(false)
    const key = ids.join(',') + '|' + c.year
    useEffect(() => {
        if (state !== 'ready' || !ids.length) return
        let live = true
        loadPopulation(ids, c.year).then(values => live && setPop({ key, values, error: false })).catch(() => live && setPop({ key, values: null, error: true }))
        return () => {
            live = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state, key])
    if (state === 'off') return null
    const weeks = Array.from({ length: isoWeeksInYear(c.year) }, (_, i) => i + 1)
    const pop = (popResult?.key === key && popResult.values) || new Map<string, number | null>()
    const popError = popResult?.key === key && popResult.error
    const mapWeek = incidenceWeek(ids, series, c.year)
    const inc = (id: string, w: number) => {
        const pt = series.get(id)?.get(period(c.year, w))
        const p = pop.get(id)
        return pt?.cases != null && p ? (pt.cases / p) * 1000 : null
    }
    const last5 = mapWeek ? weeks.filter((w) => w <= mapWeek && w > mapWeek - 5) : []
    const rows = ids
        .map((id) => ({ id, v: last5.map((w) => inc(id, w)), rr: last5.map((w) => series.get(id)?.get(period(c.year, w))?.rr ?? null) }))
        .sort((a, b) => (b.v[b.v.length - 1] ?? -1) - (a.v[a.v.length - 1] ?? -1))
    const shown = all ? rows : rows.slice(0, 15)
    const f1 = (v: number | null) => (v == null ? '—' : incRound(v).toFixed(1))
    const unavailable = state === 'error' || (state === 'ready' && (!ids.length || popError || (pop.size > 0 && !mapWeek)))
    const loading = !unavailable && (state !== 'ready' || !pop.size)
    // a district that sent few reports that week is shown apart, not coloured as if its incidence were known (Codex Round 8)
    const fewReports = (id: string) => {
        const rr = mapWeek ? series.get(id)?.get(period(c.year, mapWeek))?.rr : null
        return rr != null && rr < CHANNEL.minReporting
    }
    const legend = (
        <>
            {INCIDENCE_BANDS.map((b) => (
                <span key={b.label}><i style={{ background: b.colour }} />{b.label}</span>
            ))}
            <span><i style={{ background: FEW_REPORTS }} />under {CHANNEL.minReporting}% of reports</span>
            <span><i style={{ background: '#e9ebee' }} />no data</span>
            <span className="muted">confirmed cases per 1,000 people in week {mapWeek ?? '—'}</span>
        </>
    )
    return (
        <div className="ch-row2">
            <Panel title="Malaria incidence by district" sub={`${name(root)} · week ${mapWeek ?? '—'} of ${c.year} · per 1,000 people`} name="Malaria incidence by district">
                {unavailable ? (
                    <p className="muted">Incidence is unavailable for this selection. A map week requires valid case data and at least 80% reporting in half the districts.</p>
                ) : loading ? (
                    <p className="muted">Loading weekly figures and populations from eHMIS…</p>
                ) : (
                    <DistrictMap
                        ids={ids}
                        name={name}
                        highlight={highlight}
                        colour={(id) => (!mapWeek ? '#e9ebee' : fewReports(id) ? FEW_REPORTS : incColour(inc(id, mapWeek)))}
                        label={(id) => {
                            const pt = mapWeek ? series.get(id)?.get(period(c.year, mapWeek)) : undefined
                            const v = mapWeek ? inc(id, mapWeek) : null
                            return (
                                <>
                                    <b>{name(id)}</b>
                                    <br />
                                    Week {mapWeek}: {v == null ? 'no data' : `${f1(v)} per 1,000`}
                                    {pt?.cases != null && <> · {fint(pt.cases)} confirmed cases</>}
                                    <br />
                                    Population {pop.get(id) ? fint(pop.get(id)!) : 'not available'} · reports received {pt?.rr == null ? '—' : `${fmt(pt.rr)}%`}
                                    {fewReports(id) && (
                                        <>
                                            <br />
                                            Few reports this week: incidence may be lower than it is
                                        </>
                                    )}
                                </>
                            )
                        }}
                        legend={legend}
                        onPick={(id) => c.setPlace(id)}
                        tags={(id) => {
                            // name the districts at moderate or high incidence (and the chosen one), quietly
                            const v = mapWeek ? inc(id, mapWeek) : null
                            const high = v != null && incRound(v) >= INCIDENCE_BANDS[0].max
                            if (!high && id !== highlight) return null
                            return { text: '', sub: v == null ? undefined : f1(v), rank: id === highlight ? Infinity : v ?? 0 }
                        }}
                    />
                )}
            </Panel>
            <Panel title="Incidence over the last 5 weeks" sub={`${name(root)} · confirmed cases per 1,000 people · highest first`} name="Incidence over the last 5 weeks">
                {unavailable ? (
                    <p className="muted">Incidence is unavailable for this selection. A map week requires valid case data and at least 80% reporting in half the districts.</p>
                ) : loading ? (
                    <p className="muted">Loading…</p>
                ) : (
                    <>
                        <table className="mini-tbl inc-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>District</th>
                                    {last5.map((w) => (
                                        <th key={w}>W{w}</th>
                                    ))}
                                    <th title="Change from the first to the last of these weeks">Trend</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((r) => {
                                    const trend = incidenceTrend(r.v)
                                    return (
                                        <tr key={r.id} className={r.id === highlight ? 'hl' : ''}>
                                            <td className="click" style={{ textAlign: 'left' }} onClick={() => (ds.units[r.id] ? (select(r.id), c.setPlace(null)) : c.setPlace(r.id))}>
                                                {name(r.id)}
                                            </td>
                                            {r.v.map((v, i) => (
                                                <td key={i} className={`inc ${r.rr[i] != null && r.rr[i]! < CHANNEL.minReporting ? 'lowrr' : ''}`} style={{ background: incColour(v), color: bandOf(v)?.text }}
                                                    title={r.rr[i] != null && r.rr[i]! < CHANNEL.minReporting ? `only ${fmt(r.rr[i])}% of reports received` : undefined}>
                                                    {f1(v)}
                                                </td>
                                            ))}
                                            <td className={trend === '▲' ? 'bad' : ''}>{trend}</td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                        {rows.length > 15 && (
                            <button type="button" className="more-btn ghost" onClick={() => setAll(!all)}>
                                {all ? 'Show the 15 highest' : `Show all ${fint(rows.length)} districts`}
                            </button>
                        )}
                        <p className="note">Underlined values are based on fewer than {CHANNEL.minReporting}% of expected reports. Population uses the previous year where the selected year is missing. ▲ ▼ ▬: more than 10% up, down or steady between the first and last week with a value{last5.length < 5 && last5.length ? ` (only W${last5[0]}–W${last5[last5.length - 1]} are available this year)` : ''}; blank when fewer than two weeks have a value.</p>
                    </>
                )}
            </Panel>
        </div>
    )
}
