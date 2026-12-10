// Malaria normal channel on the Overview (owner, 10 Dec 2026): weekly confirmed malaria from HMIS 033b (eHMIS) against
// the 25th, 50th and 75th percentiles of the same week in the 5 previous years, and the places in upsurge.
import { useEffect, useState } from 'react'
import { CHANNEL, isoWeekOf, normalChannel, upsurgeStatus, type ChannelWeek, type UpsurgeStatus, type WeekSeries, type Zone } from '../engine/channel'
import { ehmisSignedIn, loadChannelSeries, loadWeekDetail } from '../data/weekly'
import { nice } from './charts'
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
export function useChannel(ids: string[]): { state: State; series: Map<string, WeekSeries> } {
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
                return loadChannelSeries(key.split(','), ds.today).then((series) => live && setSt({ state: 'ready', series }))
            })
            .catch((e) => live && setSt({ state: e?.message === 'signed-out' ? 'off' : 'error', series: new Map() }))
        return () => {
            live = false
        }
    }, [key, ds.today])
    return st
}

/** Channel weeks and status for a place, for the current ISO year. */
export function channelFor(series: WeekSeries | undefined, today: string): { weeks: ChannelWeek[]; status: UpsurgeStatus; year: number } {
    const { year } = isoWeekOf(today)
    const weeks = normalChannel(series || new Map(), year)
    return { weeks, status: upsurgeStatus(weeks), year }
}

export function ChannelChart({ weeks, showMean, h = 300 }: { weeks: ChannelWeek[]; showMean: boolean; h?: number }) {
    const tip = useTip()
    const W = 760
    const pad = { l: 48, r: 12, t: 10, b: 26 }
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
                    <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill="#5b6b7d">{fint(v)}</text>
                </g>
            ))}
            {weeks.filter((w) => w.week === 1 || w.week % 4 === 0).map((w) => (
                <text key={w.week} x={x(w.week - 1)} y={h - 8} textAnchor="middle" fontSize={10.5} fill="#5b6b7d">W{w.week}</text>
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
    const W = 760, h = 54, l = 48, r = 12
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

export function NormalChannelPanel() {
    const { ds, st } = useStore()
    const u = st.unit
    const { state, series } = useChannel([u])
    const [showMean, setShowMean] = useState(false)
    const { weeks, status, year } = channelFor(series.get(u), ds.today)
    const s = statusText(status)
    const hasBaseline = weeks.some((w) => w.p75 != null)
    return (
        <Panel
            title="Malaria normal channel"
            sub={`${ds.units[u]?.name} · ${year} · confirmed cases per week (HMIS 033b)`}
            name="Malaria normal channel"
            extra={
                state === 'ready' && hasBaseline ? (
                    <label className="ch-toggle no-export">
                        <input type="checkbox" checked={showMean} onChange={(e) => setShowMean(e.target.checked)} /> mean + 2 SD
                    </label>
                ) : undefined
            }
        >
            {state === 'off' ? (
                <SignInToEhmis />
            ) : state === 'error' ? (
                <p className="muted">eHMIS could not be reached. The normal channel will load when it is available.</p>
            ) : state !== 'ready' ? (
                <p className="muted">Loading weekly figures from eHMIS…</p>
            ) : !hasBaseline ? (
                <p className="muted">There are not enough past years of 033b reports for this place to draw a normal channel.</p>
            ) : (
                <>
                    <div className={`ch-status z-${s.tone}`}>{s.text}</div>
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
                    <p className="note">
                        Baseline: the same week in {year - CHANNEL.baselineYears}–{year - 1}. Threshold: the 75th percentile (Uganda's malaria epidemic preparedness and response plan). An upsurge is {CHANNEL.upsurgeWeeks} or more weeks in a row above the threshold, counting only weeks with at least {CHANNEL.minReporting}% of reports.
                    </p>
                </>
            )}
        </Panel>
    )
}

/** Places to list under the selected one: districts for national and regional views, facilities for a district or below. */
export function channelPlaces(eng: ReturnType<typeof useStore>['eng'], u: string): string[] {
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

export function UpsurgePanel() {
    const { eng, ds, st, select } = useStore()
    const u = st.unit
    const places = channelPlaces(eng, u)
    const { state, series } = useChannel(places)
    const rows = places
        .map((id) => ({ id, ...channelFor(series.get(id), ds.today) }))
        .filter((r) => r.status.latest)
        // most severe first: in upsurge, above the threshold one week, alert, normal, low; then cases relative to the threshold
        .sort((a, b) => (upsurgeCode(b.status) ?? -1) - (upsurgeCode(a.status) ?? -1) || ratio(b) - ratio(a))
    const up = rows.filter((r) => r.status.inUpsurge)
    function ratio(r: { status: UpsurgeStatus }) {
        const w = r.status.latest
        return w && w.p75 ? (w.cases ?? 0) / w.p75 : 0
    }
    const kind = ds.units[u]?.level < 3 ? 'districts' : 'health facilities'
    return (
        <Panel title={`${kind[0].toUpperCase() + kind.slice(1)} in upsurge`} sub="above the 75th percentile, 2+ weeks in a row" name="Places in upsurge">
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
                                    <td className="click" style={{ textAlign: 'left' }} onClick={() => select(r.id)}>
                                        <i className="rag-dot" style={{ background: ZONE[r.status.latest!.zone!].dot }} />
                                        {ds.units[r.id]?.name}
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
                </>
            )}
        </Panel>
    )
}

/** This week's 033b malaria figures for the selected place (like the Ministry's weekly malaria status report). */
export function WeeklyStatus() {
    const { ds, st } = useStore()
    const u = st.unit
    const { state, series } = useChannel([u])
    const [detail, setDetail] = useState<Awaited<ReturnType<typeof loadWeekDetail>> | null>(null)
    useEffect(() => {
        if (state !== 'ready') return
        let live = true
        loadWeekDetail(u, ds.today).then((d) => live && setDetail(d)).catch(() => live && setDetail(null))
        return () => {
            live = false
        }
    }, [state, u, ds.today])
    if (state !== 'ready' || !detail) return null
    const { status } = channelFor(series.get(u), ds.today)
    const wk = status.latest
    if (!wk) return null
    const d = detail[wk.period] || {}
    const tested = (d.rdtTested ?? 0) + (d.bsTested ?? 0)
    const pos = (d.rdtPositive ?? 0) + (d.bsPositive ?? 0)
    const negTreated = (d.rdtNegativeTreated ?? 0) + (d.bsNegativeTreated ?? 0)
    const pct = (a: number, b: number) => (b > 0 ? `${fmt((100 * a) / b)}%` : '—')
    const items: [string, string, string?][] = [
        ['Confirmed cases', fint(d.confirmed ?? wk.cases ?? 0)],
        ['Suspected (fever)', fint(d.suspected ?? 0)],
        ['Tested (RDT + microscopy)', fint(tested)],
        ['Test positivity', pct(pos, tested)],
        ['Malaria deaths', fint(d.deaths ?? 0)],
        ['Negatives treated', fint(negTreated), `${pct(negTreated, tested - pos)} of negative tests`],
        ['Treated without a test', fint(d.notTestedTreated ?? 0)],
        ['AL 20/120 stock on hand', fint(d.alStock ?? 0), 'tablets'],
        ['RDT stock on hand', fint(d.rdtStock ?? 0), 'tests'],
    ]
    return (
        <Panel title={`Week ${wk.week} in HMIS 033b`} sub={`${ds.units[u]?.name} · ${fmt(wk.rr)}% of reports received`} name="Weekly malaria status">
            <div className="wk-grid">
                {items.map(([label, value, sub]) => (
                    <div key={label} className="wk-item">
                        <span>{label}</span>
                        <b>{value}</b>
                        {sub && <small>{sub}</small>}
                    </div>
                ))}
            </div>
        </Panel>
    )
}
