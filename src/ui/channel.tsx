// Malaria normal channel on the Overview (owner, 10 Dec 2026): weekly confirmed malaria from HMIS 033b (eHMIS) against
// the 25th, 50th and 75th percentiles of the same week in the 5 previous years, and the places in upsurge.
import { useEffect, useMemo, useState } from 'react'
import { CHANNEL, currentStatus, incidenceWeek, isoWeekOf, isoWeeksInYear, minReportingFor, normalChannel, period, screenSpikes, selectableYears, STALE_WEEKS, upsurgeStatus, type ChannelWeek, type UpsurgeStatus, type WeekSeries, type Zone } from '../engine/channel'
import { DATA_START_YEAR, INCIDENCE_BANDS, W033B } from '../config/ehmis'
import { ehmisChildren, ehmisDescendants, ehmisPlace, ehmisSignedIn, loadChannelSeries, loadEhmisPlaces, loadPlacesUnder, loadPopulation, loadWeekTotals, type WeekTotals } from '../data/weekly'
import { nice } from './charts'
import { DistrictMap } from './maps'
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

export function ChannelChart({ weeks, showMean, h = 300 }: { weeks: ChannelWeek[]; showMean: boolean; h?: number }) {
    const tip = useTip()
    const W = 1200
    const pad = { l: 60, r: 12, t: 12, b: 30 }
    const n = weeks.length
    const vals = weeks.flatMap((w) => [w.p75, w.cases, showMean ? w.mean2sd : null]).filter((v): v is number => v != null)
    const { top, step } = nice(Math.max(1, ...vals) * 1.12)
    const x = (i: number) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(1, n - 1)
    const y = (v: number) => pad.t + (1 - Math.min(v, top) / top) * (h - pad.t - pad.b)
    // continuous runs of weeks with a baseline
    const runs: ChannelWeek[][] = []
    let run: ChannelWeek[] = []
    for (const w of weeks) {
        if (w.p75 == null) {
            if (run.length) runs.push(run)
            run = []
        } else run.push(w)
    }
    if (run.length) runs.push(run)
    const band = (run: ChannelWeek[], lo: (w: ChannelWeek) => number, hi: (w: ChannelWeek) => number) =>
        'M' + run.map((w) => `${x(w.week - 1).toFixed(1)},${y(hi(w)).toFixed(1)}`).join('L') + 'L' + [...run].reverse().map((w) => `${x(w.week - 1).toFixed(1)},${y(lo(w)).toFixed(1)}`).join('L') + 'Z'
    const line = (pts: [number, number][]) => (pts.length ? 'M' + pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join('L') : '')
    const seg = (pick: (w: ChannelWeek) => number | null) => {
        const out: string[] = []
        let cur: [number, number][] = []
        for (const w of weeks) {
            const v = pick(w)
            if (v == null) {
                if (cur.length) out.push(line(cur))
                cur = []
            } else cur.push([x(w.week - 1), y(v)])
        }
        if (cur.length) out.push(line(cur))
        return out.join('')
    }
    const yt: number[] = []
    for (let v = 0; v <= top + 1e-9; v += step) yt.push(v)
    return (
        <svg viewBox={`0 0 ${W} ${h}`} width="100%" role="img" aria-label="Malaria normal channel: weekly confirmed cases against the 5-year baseline">
            {runs.map((r, i) => (
                <g key={i}>
                    <path d={band(r, () => 0, (w) => w.p25!)} fill={ZONE.low.fill} />
                    <path d={band(r, (w) => w.p25!, (w) => w.p50!)} fill={ZONE.normal.fill} />
                    <path d={band(r, (w) => w.p50!, (w) => w.p75!)} fill={ZONE.alert.fill} />
                    <path d={band(r, (w) => w.p75!, () => top)} fill={ZONE.upsurge.fill} />
                </g>
            ))}
            {yt.map((v) => (
                <g key={v}>
                    <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#fff" strokeOpacity={0.7} />
                    <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize={13} fill="#5b6b7d">{fint(v)}</text>
                </g>
            ))}
            {weeks.filter((w) => w.week === 1 || w.week % 4 === 0).map((w) => (
                <text key={w.week} x={x(w.week - 1)} y={h - 8} textAnchor="middle" fontSize={13} fill="#5b6b7d">W{w.week}</text>
            ))}
            <path d={seg((w) => w.p75)} fill="none" stroke="#c0392b" strokeWidth={1.4} />
            <path d={seg((w) => w.p50)} fill="none" stroke="#5b6b7d" strokeWidth={1} strokeDasharray="4 3" />
            <path d={seg((w) => w.p25)} fill="none" stroke="#2f8f5b" strokeWidth={1} />
            {showMean && <path d={seg((w) => w.mean2sd)} fill="none" stroke="#6c3fa8" strokeWidth={1.3} strokeDasharray="6 4" />}
            <path d={seg((w) => w.cases)} fill="none" stroke="#0b2545" strokeWidth={2.2} />
            {weeks.filter((w) => w.cases != null).map((w) => (
                <circle key={w.week} cx={x(w.week - 1)} cy={y(w.cases!)} r={3.2}
                    fill={w.lowReporting ? '#fff' : w.zone ? ZONE[w.zone].dot : '#0b2545'} stroke={w.lowReporting ? '#8a98a6' : '#fff'} strokeWidth={1.2} />
            ))}
            {weeks.map((w) => (
                <rect key={'h' + w.week} x={x(w.week - 1) - (W - pad.l - pad.r) / n / 2} y={pad.t} width={(W - pad.l - pad.r) / n} height={h - pad.t - pad.b} fill="transparent"
                    {...tip(
                        <>
                            <b>Week {w.week}</b>
                            <br />
                            Confirmed cases: {w.cases == null ? 'not reported yet' : fint(w.cases)}
                            {w.rr != null && <> · reports received {fmt(w.rr)}%</>}
                            {w.lowReporting && <><br /><i>Under {CHANNEL.minReporting}% of reports: not counted</i></>}
                            <br />
                            75th percentile (threshold): {w.p75 == null ? '—' : fint(w.p75)} · median {w.p50 == null ? '—' : fint(w.p50)} · 25th {w.p25 == null ? '—' : fint(w.p25)}
                            {showMean && w.mean2sd != null && <><br />Mean + 2 SD: {fint(w.mean2sd)}</>}
                            {w.zone && <><br />{ZONE[w.zone].label}</>}
                        </>
                    )}
                />
            ))}
        </svg>
    )
}

function ReportingBars({ weeks }: { weeks: ChannelWeek[] }) {
    const tip = useTip()
    const W = 1200, h = 54, l = 60, r = 12
    const bw = (W - l - r) / weeks.length
    const y = (v: number) => 4 + (1 - v / 100) * (h - 12)
    return (
        <svg viewBox={`0 0 ${W} ${h}`} width="100%" role="img" aria-label="033b reports received by week">
            <text x={l - 6} y={h - 10} textAnchor="end" fontSize={10} fill="#5b6b7d">reports</text>
            <line x1={l} x2={W - r} y1={y(CHANNEL.minReporting)} y2={y(CHANNEL.minReporting)} stroke="#c0392b" strokeDasharray="3 3" strokeWidth={0.8} />
            <text x={l - 6} y={y(CHANNEL.minReporting) + 3} textAnchor="end" fontSize={10} fill="#c0392b">{CHANNEL.minReporting}%</text>
            {weeks.filter((w) => w.rr != null).map((w) => (
                <rect key={w.week} x={l + (w.week - 1) * bw + 1} y={y(Math.min(100, w.rr!))} width={Math.max(1, bw - 2)} height={h - 8 - y(Math.min(100, w.rr!))}
                    fill={w.rr! < CHANNEL.minReporting ? '#e0a49c' : '#9fb7cc'} {...tip(<>Week {w.week}: {fmt(w.rr)}% of 033b reports received</>)} />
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

/** The normal channel's own place and year (any place the eHMIS account can see), defaulting to the dashboard's. */
export interface ChannelChoice {
    place: string
    year: number
    setPlace: (id: string | null) => void
    setYear: (y: number) => void
    following: boolean
}
export function useChannelChoice(): ChannelChoice {
    const { st, ds } = useStore()
    const [place, setPlace] = useState<string | null>(null)
    const [year, setYear] = useState<number | null>(null)
    return { place: place ?? st.unit, year: year ?? isoWeekOf(ds.today).year, setPlace, setYear, following: place == null }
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
                    Back to the dashboard's place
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
                    <ChannelChart weeks={weeks} showMean={showMean} />
                    <ReportingBars weeks={weeks} />
                    <div className="legend">
                        {(['low', 'normal', 'alert', 'upsurge'] as Zone[]).map((z) => (
                            <span key={z}><i style={{ background: ZONE[z].fill, border: '1px solid #d6dde5' }} />{ZONE[z].label}</span>
                        ))}
                        <span><i style={{ background: '#0b2545' }} />{year} confirmed cases</span>
                        {showMean && <span><i style={{ background: '#6c3fa8' }} />Mean + 2 SD</span>}
                        <span className="muted">hollow dot = under {CHANNEL.minReporting}% of reports, not counted · bars = reports received</span>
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
        if (lvl < 3) return ehmisDescendants(u, 3).map((p) => p.id).slice(0, 300)
        if (lvl < 6) return ehmisDescendants(u, 6).map((p) => p.id).slice(0, 300)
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
        return out.slice(0, 300)
    }
    return eng.facilities(u).filter((f) => f !== u).slice(0, 300)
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
        </Panel>
    )
}

// ---------- weekly incidence by district (map + last 5 weeks) ----------
const bandOf = (v: number | null) => (v == null ? null : INCIDENCE_BANDS.find((b) => v < b.max) || INCIDENCE_BANDS[INCIDENCE_BANDS.length - 1])
const incColour = (v: number | null) => bandOf(v)?.colour || '#e9ebee'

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
    const [popResult, setPop] = useState<{ key: string; values: Map<string, number | null> } | null>(null)
    const [popError, setPopError] = useState('')
    const [all, setAll] = useState(false)
    const key = ids.join(',') + '|' + c.year
    useEffect(() => {
        if (state !== 'ready' || !ids.length) return
        let live = true
        loadPopulation(ids, c.year).then(values => live && setPop({ key, values })).catch(() => live && setPopError(key))
        return () => {
            live = false
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state, key])
    if (state === 'off') return null
    const weeks = Array.from({ length: isoWeeksInYear(c.year) }, (_, i) => i + 1)
    const pop = popResult?.key === key ? popResult.values : new Map<string, number | null>()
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
    const f1 = (v: number | null) => (v == null ? '—' : v.toFixed(1))
    const unavailable = state === 'error' || (state === 'ready' && (!ids.length || popError === key || (pop.size > 0 && !mapWeek)))
    const loading = !unavailable && (state !== 'ready' || !pop.size)
    const legend = (
        <>
            {INCIDENCE_BANDS.map((b) => (
                <span key={b.label}><i style={{ background: b.colour }} />{b.label}</span>
            ))}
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
                        colour={(id) => (mapWeek ? incColour(inc(id, mapWeek)) : '#e9ebee')}
                        label={(id) => {
                            const pt = mapWeek ? series.get(id)?.get(period(c.year, mapWeek)) : undefined
                            const v = mapWeek ? inc(id, mapWeek) : null
                            return (
                                <>
                                    <b>{name(id)}</b>
                                    <br />
                                    Week {mapWeek}: {v == null ? 'no data' : `${v.toFixed(1)} per 1,000`}
                                    {pt?.cases != null && <> · {fint(pt.cases)} confirmed cases</>}
                                    <br />
                                    Population {pop.get(id) ? fint(pop.get(id)!) : 'not available'} · reports received {pt?.rr == null ? '—' : `${fmt(pt.rr)}%`}
                                </>
                            )
                        }}
                        legend={legend}
                        onPick={(id) => c.setPlace(id)}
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
                                    const a = r.v[0], b = r.v[r.v.length - 1]
                                    const trend = a == null || b == null ? '' : b > a * 1.1 ? '▲' : b < a * 0.9 ? '▼' : '▬'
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
                        <p className="note">Underlined values are based on fewer than {CHANNEL.minReporting}% of expected reports. Population uses the previous year where the selected year is missing. ▲ ▼: more than 10% up or down over the 5 weeks.</p>
                    </>
                )}
            </Panel>
        </div>
    )
}
