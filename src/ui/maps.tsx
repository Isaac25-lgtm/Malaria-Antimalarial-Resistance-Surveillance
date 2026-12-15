// Maps: districts (bundled boundaries, same IDs as eRegisters) or, inside a loaded district, its sub-counties (from
// eRegisters), with health facilities as points. Testing measures use a neutral scale (darker = more, never "worse").
// Patients positive again use red / yellow / green (owner, 4 Dec 2026): green = none, and the places with any are split
// into the top half (red) and the rest (yellow). The colours compare places in view; they are not approved thresholds.
// Grey = no data, never zero.
import type { ReactNode } from 'react'
import geometry from '../assets/geometry.json'
import { REPEAT, type Engine } from '../engine/engine'
import type { Period } from '../engine/types'
import { fint, fmt, shortName } from './format'
import { useStore } from './store'
import { useTip } from './Tip'

interface Feature {
    id: string
    type: string
    coordinates: any
}
const GEO = geometry as unknown as { districts: Feature[] }
type Pt = [number, number]

export type MapMetric = 'positivity' | 'pos' | 'tests' | 'suspected' | 'upsurge'
export const METRICS: Record<MapMetric, { label: string; unit: string; patient?: boolean }> = {
    upsurge: { label: 'Malaria upsurge status (normal channel)', unit: '' },
    positivity: { label: 'Test positivity rate', unit: '%' },
    pos: { label: 'Malaria tests positive', unit: '' },
    tests: { label: 'Malaria tests conducted', unit: '' },
    suspected: { label: `Patients positive again (${REPEAT.min}–${REPEAT.max} days)`, unit: '', patient: true },
}
const PALETTE = ['#e3eef4', '#b4d3e2', '#7fb1cc', '#4a88ad', '#1f5c82']
export const RAG = { red: '#d64541', yellow: '#f2c94c', green: '#7cc47f', none: '#e9ebee' } as const
/** Red / yellow / green for counts of patients positive again: green none, red the top half of places with any. */
export function ragOf(values: (number | null)[]): (v: number | null) => keyof typeof RAG {
    const any = values.filter((v): v is number => v != null && v > 0).sort((a, b) => b - a)
    const cut = any.length ? any[Math.ceil(any.length / 2) - 1] : Infinity
    return (v) => (v == null ? 'none' : v === 0 ? 'green' : v >= cut ? 'red' : 'yellow')
}
export const RAG_LABEL = { red: 'Most patients positive again', yellow: 'Fewer', green: 'None', none: 'No data' } as const

export function metricValue(eng: Engine, uid: string, per: Period, k: MapMetric): number | null {
    if (k === 'upsurge') return null // weekly eHMIS figures: supplied by the page as an override
    if (k === 'suspected') return eng.repeatPeople(uid, per)
    const t = eng.testing(uid, per)
    return k === 'positivity' ? t.positivity : k === 'pos' ? t.pos : t.tests
}

function extent(feats: Feature[], pts: Pt[]): [number, number, number, number] {
    let [minx, miny, maxx, maxy] = [999, 999, -999, -999]
    const walk = (c: any): void => {
        if (typeof c[0] === 'number') {
            minx = Math.min(minx, c[0])
            maxx = Math.max(maxx, c[0])
            miny = Math.min(miny, c[1])
            maxy = Math.max(maxy, c[1])
        } else c.forEach(walk)
    }
    feats.forEach((f) => walk(f.coordinates))
    pts.forEach(walk)
    return [minx, miny, maxx, maxy]
}
function projector(ext: [number, number, number, number], W: number, H: number, pad: number) {
    const [minx, miny, maxx, maxy] = ext
    const k = Math.cos(((miny + maxy) / 2) * (Math.PI / 180))
    const sx = Math.max(1e-6, (maxx - minx) * k)
    const sy = Math.max(1e-6, maxy - miny)
    const sc = Math.min((W - 2 * pad) / sx, (H - 2 * pad) / sy)
    const px = (x: number) => pad + (x - minx) * k * sc + (W - 2 * pad - sx * sc) / 2
    const py = (y: number) => pad + (maxy - y) * sc + (H - 2 * pad - sy * sc) / 2
    const path = (c: any): string => (typeof c[0][0] === 'number' ? 'M' + (c as Pt[]).map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join('L') + 'Z' : (c as any[]).map(path).join(''))
    return { px, py, path }
}
/** Five classes from the values (equal-count breaks), so a handful of places still spread across the scale. */
function classes(vals: number[]): number[] {
    const v = [...vals].sort((a, b) => a - b)
    if (!v.length) return []
    return [1, 2, 3, 4].map((i) => v[Math.min(v.length - 1, Math.floor((i * v.length) / 5))])
}

/** Which areas to draw for the selected place. */
export function mapAreas(eng: Engine, unit: string): { level: 'facility' | 'subcounty' | 'district'; ids: string[]; feats: Feature[] } {
    const { ds } = eng
    const facilities = eng.facilities(unit)
    const level = ds.units[unit]?.level
    const district = eng.districtOf(unit)
    if (level >= 4 || (district && ds.patientDistricts.includes(district))) {
        const subs = level === 5 ? [unit] : eng.subunits(unit).filter(id => ds.units[id]?.level === 5)
        if (subs.length && subs.every(id => ds.subcountyShapes[id])) {
            return { level: 'subcounty', ids: subs, feats: subs.map(id => ({ id, ...ds.subcountyShapes[id] })) }
        }
        if (level >= 4) return { level: 'facility', ids: facilities, feats: [] }
    }
    const ids = [...new Set(facilities.map(f => eng.districtOf(f)).filter((id): id is string => !!id))]
    const scope = new Set(ids)
    return { level: 'district', ids, feats: GEO.districts.filter(f => scope.has(f.id)) }
}

/** Values and colours supplied by the page (the upsurge map uses weekly eHMIS figures, not the engine). */
export interface MapOverride {
    values: Map<string, number | null>
    colour: (v: number | null) => string
    text: (v: number | null) => string
    legend: [string, string][]
}

export function MapView({ metric, per, H = 460, W = 640, showPoints = true, override }: { metric: MapMetric; per: Period; H?: number; W?: number; showPoints?: boolean; override?: MapOverride }) {
    const { eng, ds, st, select } = useStore()
    const tip = useTip()
    const { ids, feats, level } = mapAreas(eng, st.unit)
    const vals = new Map(ids.map((id) => [id, override ? override.values.get(id) ?? null : metricValue(eng, id, per, metric)]))
    const nums = [...vals.values()].filter((v): v is number => v != null)
    const br = classes(nums)
    const rag = !override && metric === 'suspected' ? ragOf([...vals.values()]) : null
    const colour = (v: number | null) => (override ? override.colour(v) : rag ? RAG[rag(v)] : v == null ? '#e9ebee' : PALETTE[br.filter((b) => v > b).length])
    const facs = (showPoints && !override) || level === 'facility' ? eng.facilities(st.unit).filter(f => ds.points[f]) : []
    if (!feats.length && !facs.length) return <p className="muted">No mapped locations are available for this place.</p>
    const pts = facs.map((f) => ds.points[f] as Pt)
    const P = projector(extent(feats, pts), W, H, 14)
    // circles: positive tests, or patients positive again on the red / yellow / green map
    const fpos = new Map(facs.map((f) => [f, level === 'facility' ? vals.get(f) ?? null : rag ? metricValue(eng, f, per, 'suspected') : eng.testing(f, per).pos]))
    const maxPos = Math.max(1, ...[...fpos.values()].map((n) => n ?? 0))
    const circleLabel = level === 'facility' ? METRICS[metric].label : rag ? 'Patients positive again' : 'Malaria tests positive'
    const m = METRICS[metric]
    const txt = (v: number | null) => (override ? override.text(v) : v == null ? 'no data' : m.unit === '%' ? `${fmt(v)}%` : fint(v))
    return (
        <div className="mapwrap">
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`${m.label} by ${level}`}>
                {feats.map((f) => {
                    const v = vals.get(f.id) ?? null
                    const name = ds.units[f.id]?.name || ''
                    return (
                        <path
                            key={f.id}
                            d={P.path(f.type === 'Polygon' ? f.coordinates : f.coordinates)}
                            fill={colour(v)}
                            stroke="#fff"
                            strokeWidth={1.2}
                            style={{ cursor: 'pointer' }}
                            {...tip(
                                <>
                                    <b>{name}</b>
                                    <br />
                                    {m.label}: {txt(v)}
                                </>
                            )}
                            onClick={() => select(f.id)}
                        />
                    )
                })}
                {facs.map((f) => {
                    const [x, y] = ds.points[f] as Pt
                    const n = fpos.get(f) ?? null
                    if (rag && !n && level !== 'facility') return null
                    return (
                        <circle
                            key={f}
                            cx={P.px(x)}
                            cy={P.py(y)}
                            r={2.5 + 9 * Math.sqrt((n ?? 0) / maxPos)}
                            fill={level === 'facility' ? colour(n) : n == null ? '#e9ebee' : rag ? 'rgba(90,15,15,.75)' : 'rgba(217,130,43,.55)'}
                            stroke={n == null ? '#818895' : rag ? '#fff' : '#a35b12'}
                            strokeWidth={0.8}
                            {...tip(
                                <>
                                    <b>{ds.units[f]?.name}</b>
                                    <br />
                                    {circleLabel}: {override ? txt(n) : n == null ? 'no data' : fint(n)}
                                </>
                            )}
                            onClick={() => select(f)}
                        />
                    )
                })}
                {feats.length <= 40 &&
                    feats.map((f) => {
                        const c = labelPoint(f.coordinates)
                        return c ? (
                            <text key={'l' + f.id} x={P.px(c[0])} y={P.py(c[1])} textAnchor="middle" className="maplab">
                                {shortName(ds.units[f.id]?.name || '').replace(/ (Sub County|Town Council|Division)$/i, '')}
                            </text>
                        ) : null
                    })}
            </svg>
            {override ? (
                <div className="legend">
                    {override.legend.map(([c, label]) => (
                        <span key={label}>
                            <i style={{ background: c }} />
                            {label}
                        </span>
                    ))}
                </div>
            ) : rag ? (
                <div className="legend">
                    {(['red', 'yellow', 'green', 'none'] as const).map((k) => (
                        <span key={k}>
                            <i style={{ background: RAG[k] }} />
                            {RAG_LABEL[k]}
                        </span>
                    ))}
                    {level !== 'facility' && facs.length > 0 && <span className="muted">dark circles = health facilities with patients positive again</span>}
                    <span className="muted">Colours compare the places on this map; they are not approved thresholds.</span>
                </div>
            ) : (
            <div className="legend">
                {br.length > 0 &&
                    PALETTE.map((c, i) => (
                        <span key={c}>
                            <i style={{ background: c }} />
                            {i === 0 ? `≤ ${txt(br[0])}` : i === PALETTE.length - 1 ? `> ${txt(br[br.length - 1])}` : `${txt(br[i - 1])} – ${txt(br[i])}`}
                        </span>
                    ))}
                <span>
                    <i style={{ background: '#e9ebee' }} />
                    no data
                </span>
                {level !== 'facility' && showPoints && facs.length > 0 && <span className="muted">circles = health facilities, sized by positive tests</span>}
            </div>
            )}
        </div>
    )
}

/** Tags for a busy map: highest rank first; a tag whose box would overlap one already placed is left out. */
function placeTags(feats: Feature[], tags: (id: string) => MapTag | null, P: ReturnType<typeof projector>, name: (id: string) => string): ReactNode[] {
    const want = feats
        .map((f) => ({ f, t: tags(f.id), c: labelPoint(f.coordinates) }))
        .filter((x): x is { f: Feature; t: MapTag; c: Pt } => !!x.t && !!x.c)
        .sort((a, b) => b.t.rank - a.t.rank)
    const boxes: [number, number, number, number][] = []
    const out: ReactNode[] = []
    for (const { f, t, c } of want) {
        const x = P.px(c[0])
        const y = P.py(c[1])
        const text = t.text || districtShort(name(f.id))
        const w = Math.max(text.length, (t.sub || '').length) * 5.4 + 6
        const h = t.sub ? 22 : 12
        const box: [number, number, number, number] = [x - w / 2, y - 9, x + w / 2, y - 9 + h]
        if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue
        boxes.push(box)
        out.push(
            <text key={'t' + f.id} x={x} y={y} textAnchor="middle" className="maplab maptag">
                {text}
                {t.sub && <tspan x={x} dy="10" className="maptag-sub">{t.sub}</tspan>}
            </text>
        )
    }
    return out
}

/** A rough label position: the average of the largest ring's points. */
function labelPoint(c: any): Pt | null {
    let best: Pt[] = []
    const walk = (x: any): void => {
        if (typeof x[0][0] === 'number') {
            if (x.length > best.length) best = x
        } else x.forEach(walk)
    }
    try {
        walk(c)
    } catch {
        return null
    }
    if (!best.length) return null
    return [best.reduce((a, p) => a + p[0], 0) / best.length, best.reduce((a, p) => a + p[1], 0) / best.length]
}

/** Districts from the bundled boundaries (same IDs as eHMIS and eRegisters), for surveillance maps beyond the
 *  eRegisters account's own scope. */
/** A small label on a busy map: shown for the places that matter, highest rank first, skipping any that would overlap. */
export interface MapTag {
    text: string
    sub?: string
    rank: number
}
const districtShort = (n: string) => shortName(n).replace(/ (District|City)$/i, '')

export function DistrictMap({ ids, colour, label, name, legend, onPick, highlight, tags, H = 440, W = 560 }: { ids: string[]; colour: (id: string) => string; label: (id: string) => ReactNode; name: (id: string) => string; legend: ReactNode; onPick?: (id: string) => void; highlight?: string | null; tags?: (id: string) => MapTag | null; H?: number; W?: number }) {
    const tip = useTip()
    const set = new Set(ids)
    const feats = GEO.districts.filter((f) => set.has(f.id))
    if (!feats.length) return <p className="muted">No district boundaries are available for this place.</p>
    const P = projector(extent(feats, []), W, H, 12)
    return (
        <div className="mapwrap">
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Districts">
                {feats.map((f) => (
                    <path key={f.id} d={P.path(f.coordinates)} fill={colour(f.id)} stroke={f.id === highlight ? '#0b2545' : '#fff'} strokeWidth={f.id === highlight ? 2.4 : 0.8}
                        style={{ cursor: onPick ? 'pointer' : undefined }} {...tip(label(f.id))} onClick={() => onPick?.(f.id)} />
                ))}
                {feats.length <= 40 &&
                    feats.map((f) => {
                        const c = labelPoint(f.coordinates)
                        return c ? <text key={'l' + f.id} x={P.px(c[0])} y={P.py(c[1])} textAnchor="middle" className="maplab">{districtShort(name(f.id))}</text> : null
                    })}
                {feats.length > 40 && tags && placeTags(feats, tags, P, name)}
            </svg>
            <div className="legend">{legend}</div>
        </div>
    )
}
