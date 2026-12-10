import { clearPeople } from '../data/people'
import { clearWeekly } from '../data/weekly'
import { reportingTime } from '../engine/periods'
// Shell: sidebar, top bar (place and period), breadcrumbs, district loading bar, footer.
import React, { useMemo, useState, type ReactNode } from 'react'
import { wipeCache } from '../data/cache'
import { fint } from './format'
import { NAV } from './icons'
import { useIdentified } from './people'
import { useStore, type Page } from './store'
export { Card, nodeToPngBlob, Panel, PngButton } from './panels'

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { page, go, scope, loadedAt, ds } = useStore()
    return (
        <aside className="side" id="side" aria-label="Sections" data-open={open || undefined}>
            <div className="brand">
                <div className="flag" aria-hidden="true" />
                <div>
                    <span>Ministry of Health · Uganda</span>
                    <b>MARS · Malaria surveillance</b>
                </div>
            </div>
            <nav id="nav">
                {NAV.map((n) => (
                    <a
                        key={n.page}
                        href={`#/${n.page}`}
                        className={page === n.page ? 'active' : ''}
                        aria-current={page === n.page ? 'page' : undefined}
                        onClick={(e) => {
                            e.preventDefault()
                            go(n.page as Page)
                            onClose()
                        }}
                    >
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: n.svg }} />
                        <span>{n.label}</span>
                    </a>
                ))}
            </nav>
            <div className="sep" />
            <div className="foot">
                Signed in: {scope.displayName}
                <br />
                Source: eRegisters (live)
                <br />
                Loaded {reportingTime(loadedAt)}
                {ds.countsAsOf && (
                    <>
                        <br />
                        Summary counts as of {ds.countsAsOf}
                    </>
                )}
                <br />
                <SignOut />
            </div>
        </aside>
    )
}

/** Sign out: remove this browser's cached patient records first, then end the eHMIS and eRegisters sessions. */
export function SignOut() {
    const out = '/dhis-web-commons-security/logout.action'
    return (
        <a
            href={out}
            className="signout"
            onClick={async (e) => {
                e.preventDefault()
                try {
                    try { localStorage.setItem('mars-session', crypto.randomUUID()) } catch { /* storage unavailable */ }
                    clearPeople()
                    clearWeekly()
                    await wipeCache()
                    localStorage.removeItem('mars-shared')
                    // end the eHMIS session too (weekly 033b for the normal channel)
                    await fetch('/hmis/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
                } finally {
                    window.location.href = out
                }
            }}
        >
            Sign out
        </a>
    )
}

export function Topbar({ onMenu, exportMenu }: { onMenu: () => void; exportMenu: ReactNode }) {
    const { ds, st, set, P, M, CUR, select, mode } = useStore()
    const [filtersOpen, setFiltersOpen] = useState(false)
    const [q, setQ] = useState('')
    const options = useMemo(() => {
        const out: { id: string; label: string }[] = []
        const walk = (id: string, depth: number) => {
            const u = ds.units[id]
            if (!u) return
            const show = u.level !== 4 && (u.level <= 3 || (mode === 'district' && (u.level === 5 || u.level === 6)))
            if (show) out.push({ id, label: '   '.repeat(depth) + (u.level === 6 ? '· ' : '') + u.name })
            u.children.forEach((c) => walk(c, depth + (show ? 1 : 0)))
        }
        walk(ds.root, 0)
        return out
    }, [ds, mode])
    const hits = useMemo(() => {
        const qq = q.trim().toLowerCase()
        if (qq.length < 2) return []
        return Object.values(ds.units)
            .filter((u) => [3, 5, 6].includes(u.level) && u.name.toLowerCase().includes(qq))
            .slice(0, 12)
    }, [q, ds])
    const list = st.ptype === 'q' || st.ptype === 'm' ? P[st.ptype] : []
    const monthLabel = (m: string) => P.m.find((p) => p.id === m)?.label || m
    return (
        <div className={`topbar ${filtersOpen ? 'filters-open' : ''}`}>
            <div className="m-head">
                <button type="button" onClick={onMenu} aria-label="Open menu" aria-controls="side">
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                </button>
                <div className="m-title">
                    <b>MARS</b>
                    <span>
                        {ds.units[st.unit]?.name} · {CUR.label}
                    </span>
                </div>
                <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                        <path d="M4 6h16l-6 7v5l-4 2v-7z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                    </svg>
                    <span>Filters</span>
                </button>
            </div>
            <h1>MARS · Malaria Antimalarial Resistance Surveillance</h1>
            <div className="sub">Malaria testing, patients who test positive again, treatment and stock, from eRegisters</div>
            <div className="controls">
                <label>
                    Place
                    <select value={st.unit} onChange={(e) => select(e.target.value)}>
                        {options.map((o) => (
                            <option key={o.id} value={o.id}>
                                {o.label}
                            </option>
                        ))}
                        {!options.some((o) => o.id === st.unit) && ds.units[st.unit] && <option value={st.unit}>{ds.units[st.unit].name}</option>}
                    </select>
                </label>
                {mode === 'wide' && (
                    <label className="srch">
                        Search
                        <input placeholder="District, sub-county or facility…" size={22} value={q} onChange={(e) => setQ(e.target.value)} />
                        {hits.length > 0 && (
                            <ul className="srch-list" role="listbox">
                                {hits.map((u) => (
                                    <li key={u.id} role="option" aria-selected={false} onMouseDown={(e) => (e.preventDefault(), setQ(''), select(u.id))}>
                                        <b>{u.name}</b>
                                        <span>{u.level === 6 ? 'health facility' : u.level === 5 ? 'sub-county' : 'district'}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </label>
                )}
                <label>
                    Period
                    <select
                        value={st.ptype}
                        onChange={(e) => {
                            const t = e.target.value as typeof st.ptype
                            set({ ptype: t, pid: t === 'q' ? P.q[0]?.id || 'all' : t === 'm' ? P.m[0]?.id || 'all' : 'all' })
                        }}
                    >
                        <option value="all">All data (since July 2026)</option>
                        <option value="q">Quarter</option>
                        <option value="m">Month</option>
                        <option value="custom">Custom range</option>
                    </select>
                </label>
                {(st.ptype === 'q' || st.ptype === 'm') && (
                    <label>
                        {st.ptype === 'q' ? 'Quarter' : 'Month'}
                        <select value={st.pid} onChange={(e) => set({ pid: e.target.value })}>
                            {list.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.label}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                {st.ptype === 'custom' && (
                    <>
                        <label>
                            From
                            <select value={st.from} onChange={(e) => set({ from: e.target.value, to: e.target.value > st.to ? e.target.value : st.to })}>
                                {M.map((m) => (
                                    <option key={m} value={m}>
                                        {monthLabel(m)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            To
                            <select value={st.to} onChange={(e) => set({ to: e.target.value, from: e.target.value < st.from ? e.target.value : st.from })}>
                                {M.map((m) => (
                                    <option key={m} value={m}>
                                        {monthLabel(m)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </>
                )}
                <label>&nbsp;{exportMenu}</label>
                <label className="m-only">
                    &nbsp;
                    <button type="button" id="m-done" onClick={() => (setFiltersOpen(false), window.scrollTo({ top: 0 }))}>
                        Done
                    </button>
                </label>
            </div>
            <Crumbs />
        </div>
    )
}

function Crumbs() {
    const { ds, st, select } = useStore()
    const path: string[] = []
    let u: string | null = st.unit
    while (u && ds.units[u]) {
        if (ds.units[u].level !== 4) path.unshift(u)
        u = ds.units[u].parent
    }
    const kind: Record<number, string> = { 5: 'sub-county', 6: 'health facility' }
    return (
        <div className="crumbs">
            {path.map((p, i) =>
                i < path.length - 1 ? (
                    <React.Fragment key={p}>
                        <a href="#" onClick={(e) => (e.preventDefault(), select(p))}>
                            {ds.units[p].name}
                        </a>{' '}
                        ›{' '}
                    </React.Fragment>
                ) : (
                    <b key={p}>{ds.units[p].name}</b>
                )
            )}
            {kind[ds.units[st.unit]?.level] && <span className="muted"> · {kind[ds.units[st.unit].level]}</span>}
        </div>
    )
}

/** Wide accounts: progress while a district's patient records load, or an invitation to load one. */
export function DistrictBar() {
    const { loading, ds, st, eng, mode, scope, ensureDistrict } = useStore()
    if (loading)
        return (
            <div className="banner" role="status">
                Loading patient records for <b>{ds.units[loading.district]?.name}</b>: {loading.label.toLowerCase()} ({Math.round(loading.frac * 100)}%). Summary figures are already shown.
            </div>
        )
    if (mode !== 'wide' || !scope.patients) return null
    const d = eng.districtOf(st.unit)
    if (d && !ds.patientDistricts.includes(d))
        return (
            <div className="banner" role="status">
                Patient-level analysis for {ds.units[d].name} is not loaded yet.{' '}
                <button type="button" className="more-btn" onClick={() => void ensureDistrict(d)}>
                    Load {ds.units[d].name}
                </button>
            </div>
        )
    return null
}

/** Shown in place of patient-level panels where no patient records are loaded for the selected place. */
export function NeedsDistrict() {
    const { eng, scope, mode, st } = useStore()
    return (
        <p className="muted">
            {!scope.patients
                ? 'Your eRegisters account cannot open individual records, so patient-level analysis is not available.'
                : mode === 'wide' && eng.patientCoverage(st.unit) !== 'all'
                  ? 'Choose a district, or a place inside one, to load its patient records. This takes about a minute the first time and seconds after that.'
                  : 'Patient figures are unavailable for this place and period.'}
        </p>
    )
}

/** Note where figures come from eRegisters' summary counts rather than patient records. */
export function SourceNote({ source }: { source: string }) {
    const { ds } = useStore()
    if (source !== 'server' && source !== 'mixed') return null
    return (
        <p className="note">
            Figures {source === 'mixed' ? 'partly ' : ''}from eRegisters summary counts{ds.countsAsOf ? `, as of ${ds.countsAsOf}` : ''}. Open a district for live patient-level figures.
        </p>
    )
}

export function Footer() {
    const identified = useIdentified()
    return (
        <footer>
            <span>
                <b>Ministry of Health — Uganda</b> · MARS: Malaria Antimalarial Resistance Surveillance · proof of concept
            </span>
            <span>Source: eRegisters (DHIS2), read-only · {identified ? 'patients shown by name: confidential' : 'patients shown with anonymous IDs'}</span>
        </footer>
    )
}

export const num = (v: number | null | undefined): string => (v == null ? '—' : fint(v))
