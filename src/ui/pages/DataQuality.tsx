// Data quality: facilities using eRegisters, missing results, same-day repeat visits, people seen at more than one
// facility, impossible stock values. Each issue is attributed to the facility that can fix it.
import { PersonCell, usePeople } from '../people'
import { dayLabel, mshort } from '../../engine/periods'
import { DataTable } from '../charts'
import { Kpi, PageHead } from '../common'
import { fint, fmt } from '../format'
import { Panel } from '../Layout'
import { useStore } from '../store'
import { useFirstVisitDoses } from '../dose'
import { visitDose } from '../../data/doseDetails'
import { REPEAT } from '../../engine/engine'
import type { Period } from '../../engine/types'

const STOCK_LABEL: Record<string, string> = { al_out: 'AL days out of stock', art_out: 'Artesunate days out of stock', rdt_out: 'RDT days out of stock' }

export function DataQuality() {
    const { eng, ds, st, CUR, M, select, config } = useStore()
    const u = st.unit
    const facs = eng.facilities(u)
    const t = eng.testing(u, CUR)
    const p = eng.patients(u, CUR)
    const same = p ? eng.sameDayIn(u, CUR) : []
    const on = usePeople(same.slice(0, 200).map((x) => x.p))
    const lastFull = M.length > 1 ? M[M.length - 2] : M[0]
    const visitSource = ds.countsAsOf ? `visit analytics as of ${ds.countsAsOf}` : 'visit analytics can lag by days'
    const active = lastFull ? eng.activeFacilities(u, lastFull) : 0
    const blankRows = facs
        .map((f) => ({ f, t: eng.testing(f, CUR) }))
        .filter((x) => (x.t.blankOld ?? 0) > 0)
        .sort((a, b) => (b.t.blankOld ?? 0) - (a.t.blankOld ?? 0))
    const sameByFac = new Map<string, number>()
    for (const x of same) sameByFac.set(x.ou, (sameByFac.get(x.ou) || 0) + 1)
    const stockBad = ds.stockIssues.filter((x) => facs.includes(x.ou) && CUR.months.includes(x.m))
    const showGrid = facs.length <= 120
    return (
        <div className="page">
            <PageHead title="Data quality" lede="Is eRegisters being used, and is it complete? Facility use by month, results never entered, double entries, patients registered twice and impossible stock values, each with the facility that can fix it. The Data audit page goes further, checking every entry that cannot be right.">
                <a className="wk-more" href="#/weekly">Weekly malaria reports (HMIS 033b): impossible figures, unusual jumps, figures that do not add up, missing reports →</a>
            </PageHead>
            <Panel title="How to read data quality" name="How to read data quality">
                <ol className="howto">
                    <li><b>Use first.</b> "Facilities using eRegisters" shows how many facilities recorded malaria tests last month. Figures from facilities not using eRegisters are missing, not zero.</li>
                    <li><b>Completeness.</b> Tests with no result after 7 days are left out of positivity and can hide a repeat positive. Each one should be completed from the laboratory register.</li>
                    <li><b>Duplicates.</b> Two visits by one patient on the same day are usually one visit entered twice; they inflate counts.</li>
                    <li><b>Weight.</b> Without a weight, MARS cannot check most antimalarial doses against the schedule. Record the weight at every malaria visit.</li>
                    <li><b>Following patients.</b> If nobody is ever seen at more than one facility, returning patients are being registered as new people, and MARS cannot follow them.</li>
                    <li><b>Act.</b> Click a facility name to open it, correct the records at the facility, and check again: figures are recalculated from live records.</li>
                </ol>
            </Panel>
            <div className="kpis">
                <Kpi label="Facilities using eRegisters" value={ds.countsFailed ? '—' : `${fint(active)} of ${fint(facs.length)}`} sub={lastFull ? `activity in ${mshort(lastFull)} · ${visitSource}` : ''} />
                <Kpi label="Tests with no result" value={fint(t.blankOld)} sub="older than 7 days" tone={t.blankOld ? 'B' : 'N'} />
                <Kpi label="Same-day repeat visits" value={p ? fint(same.length) : '—'} sub="possible double entries" tone={same.length ? 'B' : 'N'} />
                <Kpi label="People seen at more than one facility" value={p ? fint(p.multiFacility) : '—'} sub="with malaria tests in the period" tip="If this stays at zero while patients do move between facilities, staff are registering returning patients as new people, and MARS cannot follow them across facilities." />
                <Kpi label="Impossible stock values" value={fint(ds.stockFailed ? null : stockBad.length)} sub="excluded from stock figures" tone={stockBad.length ? 'B' : 'N'} />
            </div>
            {showGrid && (
                <Panel title="Facilities using eRegisters, by month" sub="dark = malaria tests recorded · light = visits but no malaria tests · empty = no activity visible in the available data" name="eRegisters use by month">
                    <div className="hscroll">
                        <table className="mini-tbl usegrid">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Health facility</th>
                                    {M.map((m) => (
                                        <th key={m}>{mshort(m)}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {facs
                                    .slice()
                                    .sort((a, b) => ds.units[a].name.localeCompare(ds.units[b].name))
                                    .map((f) => (
                                        <tr key={f}>
                                            <td className="click" style={{ textAlign: 'left' }} onClick={() => select(f)}>
                                                {ds.units[f].name}
                                            </td>
                                            {M.map((m) => {
                                                const s = eng.status(f, m)
                                                return <td key={m} className={`use-${s}`} title={s === 'active' ? 'malaria tests recorded' : s === 'no-tests' ? 'visits, no malaria tests' : ds.countsFailed ? 'summary counts unavailable' : 'no data'} />
                                            })}
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="note">General visits come from analytics and may take days to appear. Malaria tests use live records where loaded and analytics elsewhere. An empty cell can reflect this delay.</p>
                    <p className="note"><b>Why it matters:</b> a facility that stops recording disappears from every MARS figure. <b>What to do:</b> follow up facilities with empty or light months, starting with the busiest.</p>
                </Panel>
            )}
            <div className="grid3 g-two">
                <Panel title="Malaria tests with no result after 7 days" sub="by facility" name="Tests with no result">
                    {blankRows.length ? (
                        <DataTable head={['Health facility', 'Tests with no result', 'All malaria tests']} num={[1, 2]} rows={blankRows.map((x) => [<span className="click" onClick={() => select(x.f)}>{ds.units[x.f].name}</span>, x.t.blankOld, x.t.tests])} />
                    ) : null}
                    {blankRows.length ? (
                        <p className="note"><b>Why it matters:</b> a test with no result is left out of positivity and can hide a repeat positive. <b>What to do:</b> enter the result from the laboratory register on the same test record.</p>
                    ) : (
                        <p className="muted">{t.blankOld == null ? 'A complete count is unavailable for this place and period.' : 'None in this place and period.'}</p>
                    )}
                </Panel>
                <Panel title="Same-day repeat visits" sub="one patient, two or more separate visits with malaria tests on the same day" name="Same-day repeat visits">
                    {!p ? (
                        <p className="muted">Open a district to check this.</p>
                    ) : same.length ? (
                        <>
                            <DataTable
                                head={['Health facility', 'Same-day repeats']}
                                num={[1]}
                                rows={[...sameByFac.entries()].sort((a, b) => b[1] - a[1]).map(([f, n]) => [<span className="click" onClick={() => select(f)}>{ds.units[f]?.name}</span>, n])}
                            />
                            <details>
                                <summary>Patients ({fint(same.length)})</summary>
                                <DataTable
                                    head={['Patient', 'Date', 'Visits that day', 'Facilities']}
                                    num={[2]}
                                    rows={same.slice(0, 200).map((x) => [<PersonCell p={x.p} on={on} />, dayLabel(x.d), x.visits, x.facilities.map((f) => ds.units[f]?.name).join(', ')])}
                                />
                            </details>
                            <p className="note"><b>Why it matters:</b> a duplicate visit inflates test counts and is never counted as a repeat. <b>What to do:</b> keep one visit per attendance and remove or merge the other.</p>
                        </>
                    ) : (
                        <p className="muted">None in this place and period.</p>
                    )}
                </Panel>
            </div>
            <WeightRecorded uid={u} per={CUR} />
            {stockBad.length > 0 && (
                <Panel title="Impossible stock values (excluded)" sub="more days out of stock than the month has, or a negative quantity" name="Impossible stock values">
                    <DataTable head={['Health facility', 'Month', 'Item', 'Value entered']} num={[3]} rows={stockBad.map((x) => [ds.units[x.ou]?.name, mshort(x.m), STOCK_LABEL[x.key] || x.key, x.value])} />
                </Panel>
            )}
            {config.hmisCheck && p && (
                <Panel title="Comparison with HMIS 105" sub="positive tests in patient records vs HMIS 105 EP01c confirmed malaria" name="HMIS 105 comparison">
                    <DataTable
                        head={['Month', 'Positive tests (eRegisters records)', 'Confirmed malaria (HMIS 105)', 'Records as % of HMIS 105']}
                        num={[1, 2, 3]}
                        rows={CUR.months.map((m) => {
                            const rec = eng.testing(u, { id: m, label: m, months: [m] }).pos
                            const h = facs.reduce((a, f) => a + (ds.hmis105[f]?.[m] || 0), 0)
                            return [mshort(m), rec, h || '—', h && rec != null ? `${Math.round((1000 * rec) / h) / 10}%` : '—']
                        })}
                    />
                    <p className="note">HMIS 105 comes from eRegisters analytics, which may lag by some days. A large gap points to a recording problem at a facility.</p>
                </Panel>
            )}
        </div>
    )
}

/** Weight recorded at the positive visits the dose check uses (retested people's positive visit before the retest). */
function WeightRecorded({ uid, per }: { uid: string; per: Period }) {
    const { ds, select } = useStore()
    const { d, progress, failed } = useFirstVisitDoses(uid, per)
    if (!d || !d.people.length) return null
    const byFac = new Map<string, { n: number; w: number }>()
    for (const x of d.people) {
        const vd = x.from.v ? visitDose(x.from.v) : undefined
        if (!vd) continue
        const r = byFac.get(x.from.ou) || { n: 0, w: 0 }
        r.n++
        if (vd.weight != null && vd.weight > 0) r.w++
        byFac.set(x.from.ou, r)
    }
    const rows = [...byFac].sort((a, b) => b[1].n - b[1].w - (a[1].n - a[1].w) || b[1].n - a[1].n)
    const n = rows.reduce((a, [, r]) => a + r.n, 0)
    const w = rows.reduce((a, [, r]) => a + r.w, 0)
    const share = (a: number, b: number) => (b ? `${fmt((100 * a) / b)}%` : '—')
    return (
        <Panel
            title="Weight recorded at positive visits"
            sub={`positive visits of people retested within ${REPEAT.min}–${REPEAT.max} days (the visits checked for dosing), by facility`}
            name="Weight recorded at positive visits"
        >
            {progress != null && <p className="muted">Loading visit details {Math.round(progress * 100)}%…</p>}
            {failed && <p className="bad">Visit details could not be loaded.</p>}
            {!n && progress == null && !failed && <p className="muted">No linked visit details are available for this sample.</p>}
            {n > 0 && (
                <>
                    <p>
                        <b>{fint(w)}</b> of <b>{fint(n)}</b> positive visits had a weight recorded ({share(w, n)}).
                    </p>
                    <DataTable
                        head={['Health facility', 'Positive visits', 'Weight recorded', 'Without weight', '% with weight']}
                        num={[1, 2, 3, 4]}
                        rows={rows.map(([ou, r]) => [
                            <span className="click" onClick={() => select(ou)}>{ds.units[ou]?.name ?? ou}</span>,
                            r.n,
                            r.w,
                            r.n - r.w,
                            share(r.w, r.n),
                        ])}
                    />
                    <p className="note">
                        <b>Why it matters:</b> antimalarial doses are set by weight. Without a weight, MARS cannot tell whether a patient received a full course (AL can be checked roughly by age; other ACTs cannot). <b>What to do:</b> weigh every patient with malaria and enter the weight on the clinic visit in eRegisters before prescribing.
                    </p>
                </>
            )}
        </Panel>
    )
}
