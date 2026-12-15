// Application state: selection (place, period), page routing, patient journeys, and on-demand district loading.
import { useDataEngine } from '@dhis2/app-runtime'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PatientCache } from '../data/cache'
import { addDistrict, loadDistrictRecords, loadShapes, type LoadResult, type UserScope } from '../data/loader'
import { Engine } from '../engine/engine'
import { buildPeriods, customPeriod, type PeriodSets } from '../engine/periods'
import type { Dataset, Period } from '../engine/types'
import type { TestFilter } from './insights'

export const PAGES = ['overview', 'testing', 'repeats', 'journeys', 'treatment', 'map', 'dq', 'audit', 'report', 'weekly'] as const
export type Page = (typeof PAGES)[number]

export interface AppConfig {
    /** MoH hosting: show patient names to accounts eRegisters allows to see them. Off for the proof of concept. */
    identified: boolean
    /** HMIS 105 reconciliation panel (built, inactive by default) */
    hmisCheck: boolean
}

export interface UiState {
    unit: string
    ptype: 'all' | 'q' | 'm' | 'custom'
    pid: string
    from: string
    to: string
    journey: string | null
    /** line-list filter by test type (B/s or RDT), shared by the Positive again and Patient journeys lists */
    testFilter: TestFilter
}

interface Store {
    ds: Dataset
    eng: Engine
    P: PeriodSets
    M: string[]
    CUR: Period
    scope: UserScope
    mode: LoadResult['mode']
    config: AppConfig
    warnings: string[]
    st: UiState
    set: (p: Partial<UiState>) => void
    page: Page
    go: (p: Page) => void
    select: (uid: string) => void
    openJourney: (person: string) => void
    /** district whose patient records are loading, with progress 0–1 */
    loading: { district: string; label: string; frac: number } | null
    ensureDistrict: (district: string) => Promise<void>
    loadedAt: Date
    cache: PatientCache | null
}
const Ctx = createContext<Store | null>(null)
export const useStore = (): Store => {
    const s = useContext(Ctx)
    if (!s) throw new Error('store missing')
    return s
}

const pageFromHash = (): Page => {
    const h = window.location.hash.replace('#/', '').split(/[/?]/)[0] as Page
    return (PAGES as readonly string[]).includes(h) ? h : 'overview'
}

export function StoreProvider({ data, scope, config, cache, children }: { data: LoadResult; scope: UserScope; config: AppConfig; cache: PatientCache | null; children: ReactNode }) {
    const dataEngine = useDataEngine()
    const [ds, setDs] = useState<Dataset>(data.ds)
    const [warnings, setWarnings] = useState<string[]>(data.warnings)
    const eng = useMemo(() => new Engine(ds), [ds])
    const M = ds.months
    const P = useMemo(() => buildPeriods(M), [M])
    const [st, setSt] = useState<UiState>(() => ({ unit: ds.root, ptype: 'all', pid: 'all', from: M[0] || '', to: M[M.length - 1] || '', journey: null, testFilter: 'all' }))
    const [page, setPage] = useState<Page>(pageFromHash)
    const [loading, setLoading] = useState<Store['loading']>(null)
    const pending = useRef(new Map<string, Promise<void>>())
    const requests = useRef<AbortController | null>(null)
    const loadedAt = useMemo(() => new Date(), [])

    useEffect(() => {
        const controller = new AbortController()
        requests.current = controller
        const on = () => setPage(pageFromHash())
        window.addEventListener('hashchange', on)
        return () => {
            controller.abort()
            window.removeEventListener('hashchange', on)
        }
    }, [])

    const set = useCallback((p: Partial<UiState>) => setSt((s) => ({ ...s, ...p })), [])
    const go = useCallback((p: Page) => {
        window.location.hash = '#/' + p
        window.scrollTo({ top: 0 })
    }, [])

    const ensureDistrict = useCallback(
        async (district: string) => {
            if (!scope.patients || ds.patientDistricts.includes(district) || !ds.units[district]) return
            if (!pending.current.has(district)) {
                const signal = requests.current?.signal
                const run = (async () => {
                    setLoading({ district, label: 'Starting', frac: 0 })
                    try {
                        const rec = await loadDistrictRecords(dataEngine as any, district, ds.today, cache, (label, frac) => {
                            if (!signal?.aborted) setLoading({ district, label, frac })
                        }, signal)
                        const shapes = await loadShapes(dataEngine as any, district, signal)
                        if (signal?.aborted) return
                        setDs((cur) => ({ ...addDistrict(cur, rec), subcountyShapes: { ...cur.subcountyShapes, ...shapes } }))
                        if (rec.warnings.length) setWarnings((w) => [...w, ...rec.warnings])
                    } catch {
                        if (!signal?.aborted) setWarnings((w) => [...w, `Patient records for ${ds.units[district].name} could not be loaded. Open the district again to retry.`])
                    } finally {
                        pending.current.delete(district)
                        if (!signal?.aborted) setLoading(null)
                    }
                })()
                pending.current.set(district, run)
            }
            await pending.current.get(district)
        },
        [scope.patients, ds, dataEngine, cache]
    )

    const select = useCallback(
        (uid: string) => {
            if (!ds.units[uid]) return
            setSt((s) => ({ ...s, unit: uid, journey: null }))
            const d = eng.patientScopeOf(uid)
            if (d && data.mode === 'wide') void ensureDistrict(d)
        },
        [ds, eng, ensureDistrict, data.mode]
    )
    const openJourney = useCallback((person: string) => {
        setSt((s) => ({ ...s, journey: person }))
        window.location.hash = '#/journeys'
        window.scrollTo({ top: 0 })
    }, [])

    const CUR = useMemo<Period>(() => {
        if (st.ptype === 'all') return P.all
        if (st.ptype === 'custom') return customPeriod(M, st.from, st.to)
        const list = P[st.ptype]
        return list.find((p) => p.id === st.pid) || list[0] || P.all
    }, [st.ptype, st.pid, st.from, st.to, P, M])

    const value: Store = { ds, eng, P, M, CUR, scope, mode: data.mode, config, warnings, st, set, page, go, select, openJourney, loading, ensureDistrict, loadedAt, cache }
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
