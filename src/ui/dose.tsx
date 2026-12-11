// Under-dosing at the first positive visit, for the Overview and Positive again pages (owner, 10 Dec 2026).
import { useDataEngine } from '@dhis2/app-runtime'
import { useEffect, useMemo, useState } from 'react'
import { loadDoseDetails, medDose, visitDose } from '../data/doseDetails'
import { DOSE_REASON_TEXT, firstVisitDoses, type DoseGroup, type DoseReason, type FirstVisitDoses } from '../engine/dosing'
import type { Period } from '../engine/types'
import { fint, fmt } from './format'
import { Info } from './Info'
import { useStore } from './store'

/** The dose check for a place and period; loads the visit details it needs (progress 0–1, or null when done). */
export function useFirstVisitDoses(uid: string, per: Period): { d: FirstVisitDoses | null; progress: number | null; failed: boolean } {
    const { eng, ds } = useStore()
    const engine = useDataEngine()
    const [version, setVersion] = useState(0)
    const [progress, setProgress] = useState<number | null>(null)
    const [failed, setFailed] = useState(false)
    const has = eng.patientCoverage(uid) === 'all'
    const d = useMemo(() => (has ? firstVisitDoses(eng, uid, per, visitDose, medDose) : null), [eng, uid, per, has, version])
    const key = d ? d.ids.slice().sort().join(',') : ''
    useEffect(() => {
        if (!d || !d.people.some((x) => x.dose.status === 'unassessed' && x.dose.reason === 'details not loaded')) {
            setProgress(null)
            setFailed(false)
            return
        }
        const ac = new AbortController()
        setFailed(false)
        setProgress(0)
        // the account's own place above each record's facility (the top of the loaded place tree)
        const rootOf = (ou: string | undefined) => {
            let u = ou ? ds.units[ou] : undefined
            while (u?.parent && u.parent !== '__mine__' && ds.units[u.parent]) u = ds.units[u.parent]
            return u?.id
        }
        loadDoseDetails(engine as any, d.ids, (id) => rootOf(d.places[id]), (x) => !ac.signal.aborted && setProgress(x), ac.signal)
            .then(() => !ac.signal.aborted && (setProgress(null), setVersion((v) => v + 1)))
            .catch(() => !ac.signal.aborted && (setProgress(null), setFailed(true)))
        return () => ac.abort()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])
    return { d, progress, failed }
}

const pct = (g: DoseGroup) => (g.assessed ? `${fmt((100 * g.under) / g.assessed)}%` : '—')

/** One line per retest group: under-dosed of assessed, with the reasons others could not be assessed. */
export function UnderDoseLine({ uid, per }: { uid: string; per: Period }) {
    const { d, progress, failed } = useFirstVisitDoses(uid, per)
    if (!d || !d.people.length) return null
    const not = (g: DoseGroup) => g.people - g.assessed
    const reasons = (['pos', 'neg', 'none'] as const)
        .flatMap((k) => Object.entries(d[k].reasons) as [DoseReason, number][])
        .reduce<Record<string, number>>((a, [r, n]) => ((a[r] = (a[r] || 0) + n), a), {})
    return (
        <div className="fu-dose">
            <div className="fu-dose-h">
                <b>Recorded course below the comparison schedule</b> <Info k="Recorded course below the comparison schedule" />
                {progress != null && <span className="muted"> · checking doses {Math.round(progress * 100)}%…</span>}
                {failed && <span className="bad"> · visit details could not be loaded</span>}
            </div>
            <div className="fu-dose-g">
                <div>
                    <span>Positive again</span>
                    <b className={d.pos.under ? 'bad' : ''}>{fint(d.pos.under)}</b>
                    <span className="muted">of {fint(d.pos.assessed)} assessed ({pct(d.pos)})</span>
                </div>
                <div>
                    <span>Negative at retest</span>
                    <b>{fint(d.neg.under)}</b>
                    <span className="muted">of {fint(d.neg.assessed)} assessed ({pct(d.neg)})</span>
                </div>
                <div>
                    <span>No valid retest result</span>
                    <b>{fint(d.none.under)}</b>
                    <span className="muted">of {fint(d.none.assessed)} assessed ({pct(d.none)})</span>
                </div>
                <div>
                    <span>Not assessed</span>
                    <b>{fint(not(d.pos) + not(d.neg) + not(d.none))}</b>
                    <span className="muted">
                        {Object.entries(reasons)
                            .sort((a, b) => b[1] - a[1])
                            .map(([r, n]) => `${fint(n)} ${DOSE_REASON_TEXT[r as DoseReason]}`)
                            .join(' · ') || '—'}
                    </span>
                </div>
            </div>
            <p className="note">
                At the positive visit preceding the selected retest ({fint(d.pos.byWeight + d.neg.byWeight + d.none.byWeight)} assessed by weight, {fint(d.pos.byAge + d.neg.byAge + d.none.byAge)} by age for AL). The comparison uses recorded dispensing or, when blank, the prescription. Verify the product, units and course in the register before interpreting a flag.
            </p>
        </div>
    )
}
