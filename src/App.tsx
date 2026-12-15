import { clearPeople } from './data/people'
import { clearWeekly } from './data/weekly'
import { AUTH_CHANNEL } from './data/signout'
import { clearDoseDetails } from './data/doseDetails'
import { useDataEngine } from '@dhis2/app-runtime'
import { useEffect, useState } from 'react'
import { indexedKV, PatientCache, sharedComputer, wipeCache } from './data/cache'
import { loadDataset, loadUserScope, type LoadResult, type UserScope } from './data/loader'
import { ExportMenu } from './export/ExportMenu'
import { PhotoBackdrop } from './ui/Backdrop'
import { LoadRing } from './ui/charts'
import { InstallPrompt } from './ui/Install'
import { DistrictBar, Footer, Sidebar, Topbar } from './ui/Layout'
import { DataQuality } from './ui/pages/DataQuality'
import { DataAudit } from './ui/pages/DataAudit'
import { WeeklyChecks } from './ui/pages/WeeklyChecks'
import { Journeys } from './ui/pages/Journeys'
import { MapPage } from './ui/pages/MapPage'
import { Overview } from './ui/pages/Overview'
import { Repeats } from './ui/pages/Repeats'
import { Report } from './ui/pages/Report'
import { Testing } from './ui/pages/Testing'
import { Treatment } from './ui/pages/Treatment'
import { StoreProvider, useStore, type AppConfig } from './ui/store'
import { TipProvider } from './ui/Tip'
import { WelcomePopup } from './ui/Welcome'
import { prefetchOverview } from './ui/channel'
import { kampalaDay } from './engine/periods'
import './ui/dashboard.css'
import './ui/app.css'
import './ui/mars.css'

// Ask MARS is off (owner, 15 Dec 2026): the chat is no longer shown; its code and tests stay for a later decision.

if (typeof document !== 'undefined') document.documentElement.setAttribute('data-theme', 'light')
if (typeof document !== 'undefined') document.documentElement.style.setProperty('--frame-img', `url("${new URL('./frame.jpg', document.baseURI).href}")`)

/** Switches set by the hosting gateway (identified display for MoH hosting; HMIS 105 check). Off when not hosted. */
async function loadConfig(): Promise<AppConfig> {
    try {
        const r = await fetch('/mars/config', { credentials: 'same-origin' })
        if (r.ok) {
            const j = await r.json()
            return { identified: !!j.identified, hmisCheck: !!j.hmisCheck }
        }
    } catch {
        /* not hosted through the gateway */
    }
    return { identified: false, hmisCheck: false }
}

type Stage =
    | { kind: 'scope' }
    | { kind: 'data'; done: number; total: number; label: string; name: string }
    | { kind: 'ready'; scope: UserScope; data: LoadResult; config: AppConfig; cache: PatientCache | null }
    | { kind: 'error'; message: string }

const App = () => {
    const engine = useDataEngine()
    const [stage, setStage] = useState<Stage>({ kind: 'scope' })
    useEffect(() => {
        const ac = new AbortController()
        const sessionChanged = (event: StorageEvent) => {
            if (event.key !== 'mars-session' && event.key !== 'mars-ehmis-session') return
            clearPeople()
            clearWeekly()
            clearDoseDetails()
            ac.abort()
            setStage({ kind: 'error', message: 'The sign-in session changed in another tab. Reload to continue.' })
        }
        window.addEventListener('storage', sessionChanged)
        // signed out in another tab (also when that tab's storage failed): drop this view
        let auth: BroadcastChannel | null = null
        try {
            auth = new BroadcastChannel(AUTH_CHANNEL)
            auth.onmessage = () => {
                clearPeople()
                clearWeekly()
                clearDoseDetails()
                ac.abort()
                setStage({ kind: 'error', message: 'You signed out in another tab. Sign in again to continue.' })
            }
        } catch {
            auth = null
        }
        ;(async () => {
            try {
                const [scope, config] = await Promise.all([loadUserScope(engine as any, ac.signal), loadConfig()])
                if (ac.signal.aborted) return
                if (!scope.roots.length) {
                    setStage({ kind: 'error', message: 'Your eRegisters account is not assigned to any organisation unit for data analysis. Ask your eRegisters administrator to assign one.' })
                    return
                }
                // eHMIS figures for the Overview download while the eRegisters records load (best effort)
                prefetchOverview(kampalaDay(), scope.roots.length === 1 ? scope.roots[0] : undefined).catch(() => {})
                const shared = sharedComputer()
                const kv = shared ? null : indexedKV()
                if (!kv) await wipeCache().catch(() => {})
                const cache = kv ? new PatientCache(kv, `${location.host}|${scope.username}`) : null
                if (cache) await cache.housekeeping().catch(() => {})
                if (ac.signal.aborted) return
                const name = scope.displayName || scope.username
                setStage({ kind: 'data', done: 0, total: 1, label: 'Starting', name })
                const data = await loadDataset(engine as any, scope, (done, total, label) => {
                    if (!ac.signal.aborted) setStage({ kind: 'data', done, total, label, name })
                }, ac.signal, { cache })
                if (!ac.signal.aborted) setStage({ kind: 'ready', scope, data, config, cache })
            } catch (e: any) {
                if (!ac.signal.aborted) setStage({ kind: 'error', message: e?.message || 'eRegisters could not be reached.' })
            }
        })()
        return () => {
            ac.abort()
            window.removeEventListener('storage', sessionChanged)
            auth?.close()
        }
    }, [engine])
    if (stage.kind === 'error')
        return (
            <div className="viz-root app-msg" role="alert">
                <h2>MARS could not load</h2>
                <p>{stage.message}</p>
                <button type="button" className="more-btn" onClick={() => window.location.reload()}>
                    Try again
                </button>
            </div>
        )
    if (stage.kind !== 'ready') {
        const pct = stage.kind === 'data' ? Math.round((100 * stage.done) / Math.max(1, stage.total)) : 0
        return (
            <div className="viz-root app-msg app-load" aria-busy="true">
                <PhotoBackdrop />
                <div className="load-card">
                    <div className="flagbar" aria-hidden="true" />
                    {stage.kind === 'data' && stage.name ? (
                        <p className="load-hi">
                            Welcome, <b>{stage.name}</b>
                        </p>
                    ) : null}
                    <h2>MARS · Malaria surveillance</h2>
                    <LoadRing pct={pct} size={118} />
                    <p className="load-step">{stage.kind === 'scope' ? 'Checking your eRegisters access…' : `Loading ${stage.label.toLowerCase()}…`}</p>
                    <div className="progress" aria-hidden="true">
                        <div style={{ width: `${pct}%` }} />
                    </div>
                    <p className="muted">Only the places and records your eRegisters account can access are loaded. The first load of a district takes about a minute; after that it takes seconds.</p>
                </div>
            </div>
        )
    }
    return (
        <TipProvider>
            <StoreProvider data={stage.data} scope={stage.scope} config={stage.config} cache={stage.cache}>
                <Shell />
            </StoreProvider>
        </TipProvider>
    )
}

function Shell() {
    const { page, warnings, scope } = useStore()
    const [navOpen, setNavOpen] = useState(false)
    useEffect(() => {
        const k = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false)
        document.addEventListener('keydown', k)
        return () => document.removeEventListener('keydown', k)
    }, [])
    return (
        <div className="viz-root">
            <InstallPrompt />
            <WelcomePopup name={scope.displayName || scope.username} user={scope.username} area={scope.roots.map((r) => r.name).join(', ')} />
            {warnings.length > 0 && (
                <div className="banner" role="status">
                    {warnings.map((w, i) => (
                        <div key={i}>{w}</div>
                    ))}
                </div>
            )}
            <div className="flagbar" aria-hidden="true" />
            <div className="shell">
                <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />
                <div className="mainc">
                    <Topbar onMenu={() => setNavOpen(true)} exportMenu={<ExportMenu />} />
                    <div className="nav-scrim" data-open={navOpen || undefined} onClick={() => setNavOpen(false)} />
                    <main>
                        <DistrictBar />
                        {page === 'overview' && <Overview />}
                        {page === 'testing' && <Testing />}
                        {page === 'repeats' && <Repeats />}
                        {page === 'journeys' && <Journeys />}
                        {page === 'treatment' && <Treatment />}
                        {page === 'map' && <MapPage />}
                        {page === 'dq' && <DataQuality />}
                        {page === 'audit' && <DataAudit />}
                        {page === 'report' && <Report />}
                        {page === 'weekly' && <WeeklyChecks />}
                    </main>
                    <Footer />
                </div>
            </div>
        </div>
    )
}

export default App
