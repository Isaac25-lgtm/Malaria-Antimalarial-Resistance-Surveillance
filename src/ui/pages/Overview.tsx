import { StackedMonths, LineChart } from '../charts'
import { REPEAT } from '../../engine/engine'
import { Caution, Findings, Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { findings, repeatAlert, SUSPECTED_DEF, topFacilities } from '../insights'
import { Panel, SourceNote } from '../Layout'
import { MapView } from '../maps'
import { NormalChannelPanel, UpsurgePanel, WeeklyStatus } from '../channel'
import { useStore } from '../store'

/** Front-page alert: patients positive again and where they are. The dot pulses while there are any. */
function RepeatAlertPanel() {
    const { eng, st, CUR, select, go } = useStore()
    const a = repeatAlert(eng, st.unit, CUR)
    const live = a.people > 0
    const partial = a.coverage === 'some'
    return (
        <div className={`alert-panel${live ? ' live' : ''}`} role="status" aria-live="polite">
            <div className="al-head">
                <span className={`al-dot${live ? ' pulse' : ''}`} aria-hidden="true" />
                <b>Patients positive again</b>
                <span className="muted"> · {CUR.label}</span>
            </div>
            {a.coverage === 'none' ? (
                <p className="muted">Choose a district to load its patient records. Repeat positives are found from patient records.</p>
            ) : !a.observed ? (
                <p className="muted">No activity is available for this period in the loaded patient records.</p>
            ) : (
                <>
                    <div className="al-big">
                        <span className="al-n">{fint(a.people)}</span>
                        <span>
                            {a.people === 1 ? 'patient' : 'patients'} tested positive again {REPEAT.min}–{REPEAT.max} days after an earlier positive
                            {a.pairs > a.people ? ` (${fint(a.pairs)} times)` : ''}
                        </span>
                    </div>
                    {live && (
                        <div className="al-ev">
                            <span className={`ev ${a.slideConfirmed ? 'ev2' : 'ev5'}`}>{fint(a.slideConfirmed)} confirmed by a positive slide (B/s)</span>
                            <span className={`ev ${a.strongest ? 'ev1' : 'ev5'}`}>{fint(a.strongest)} positive slide after an ACT, P. falciparum recorded at the return or earlier visit</span>
                        </div>
                    )}
                    {live && (
                        <ul className="al-places">
                            {a.places.slice(0, 6).map((x) => (
                                <li key={x.id}>
                                    <a href="#" onClick={(e) => (e.preventDefault(), select(x.id), go('repeats'))}>
                                        {x.name}
                                    </a>
                                    <b>{fint(x.n)}</b>
                                </li>
                            ))}
                            {a.places.length > 6 && <li className="muted">and {fint(a.places.length - 6)} more places</li>}
                        </ul>
                    )}
                    {partial && (
                        <p className="note">
                            From patient records loaded for {fint(a.loadedDistricts)} of {fint(a.districts)} reporting areas. Choose a district to add it.
                        </p>
                    )}
                    <button type="button" className="more-btn" onClick={() => go('repeats')}>
                        {live ? 'See the patients, strongest evidence first →' : 'Open Positive again →'}
                    </button>
                </>
            )}
            <Caution />
        </div>
    )
}

export function Overview() {
    const { eng, st, CUR, M, select, go } = useStore()
    const u = st.unit
    const t = eng.testing(u, CUR)
    const p = eng.patients(u, CUR)
    const s = eng.stock(u, CUR)
    const pers = monthPers(M)
    const monthly = pers.map((x) => eng.testing(u, x))
    const top = p ? topFacilities(eng, u, CUR, 6) : []
    return (
        <div className="page">
            <PageHead title="Overview" lede="Malaria testing, patients who test positive again, treatment and stock, from eRegisters patient records." />
            <div className="kpis">
                <Kpi label="Malaria tests" value={fint(t.tests)} sub={`${fmt(t.rdtShare)}% RDT · ${fint(t.bs)} microscopy`} page="testing" />
                <Kpi label="Positive tests" value={fint(t.pos)} sub={`${fmt(t.positivity)}% of tests with a result`} page="testing" />
                <Kpi label="People who tested positive" value={p ? fint(p.positivePatients) : '—'} sub={p ? `${fint(p.encounters)} positive visits` : 'open a district'} page="journeys" />
                <Kpi label="Positive again within 7–28 days" value={p ? fint(p.suspectedPatients) : '—'} sub={p ? `${fmt(p.suspectedPct)}% of people who tested positive` : 'open a district'} page="repeats" tip={SUSPECTED_DEF} />
                <Kpi label="Antimalarial recorded" value={p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—'} sub={p ? `of positive visits · AL ${fmt(p.alPct)}%` : 'open a district'} page="treatment" />
                <Kpi label="AL stock-outs" value={s.reporters.al ? fint(s.out.al) : '—'} sub={s.reporters.al ? `of ${fint(s.reporters.al)} facilities with valid AL data` : 'AL stock-out figures unavailable'} page="treatment" />
            </div>
            <SourceNote source={t.source} />
            <div className="ch-row">
                <NormalChannelPanel />
                <UpsurgePanel />
            </div>
            <WeeklyStatus />
            <div className="grid3 g-two">
                <RepeatAlertPanel />
                <Panel
                    title={eng.patientCoverage(u) === 'none' ? 'Test positivity by area' : 'Patients positive again, by area'}
                    sub={eng.patientCoverage(u) === 'none' ? '%' : 'red = most, yellow = fewer, green = none'}
                    name="Overview map"
                    details="map"
                >
                    <MapView metric={eng.patientCoverage(u) === 'none' ? 'positivity' : 'suspected'} per={CUR} H={380} />
                </Panel>
            </div>
            <div className="grid3">
                <Panel title="Malaria tests by month" sub="positive and negative" name="Malaria tests by month" details="testing">
                    <StackedMonths months={M} selected={CUR.months} series={[monthly.map((x) => x.pos), monthly.map((x) => x.neg)]} colors={['#c0392b', '#9fb7cc']} names={['Positive', 'Negative']} />
                    <div className="legend">
                        <span><i style={{ background: '#c0392b' }} />Positive</span>
                        <span><i style={{ background: '#9fb7cc' }} />Negative</span>
                        <span className="muted">shaded = selected period</span>
                    </div>
                </Panel>
                <Panel title="Test positivity by month" sub="%" name="Test positivity by month" details="testing">
                    <LineChart pers={pers} series={[{ name: 'Positivity', vals: monthly.map((x) => x.positivity) }]} selected={CUR.months} unit="%" aria="Malaria test positivity by month" h={230} />
                </Panel>
                <Panel title="Places to look at" sub="most patients positive again" name="Places to look at" details="repeats">
                    {!p ? (
                        <p className="muted">Open a district to see patient-level findings.</p>
                    ) : top.length === 0 ? (
                        <p className="muted">No patient tested positive again within 7–28 days in this place and period.</p>
                    ) : (
                        <table className="mini-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Health facility</th>
                                    <th>Patients</th>
                                </tr>
                            </thead>
                            <tbody>
                                {top.map((f) => (
                                    <tr key={f.id}>
                                        <td className="click" style={{ textAlign: 'left' }} onClick={() => (select(f.id), go('repeats'))}>
                                            {f.name}
                                        </td>
                                        <td>{fint(f.n)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    <Caution />
                </Panel>
            </div>
            <Panel title="Key findings" name="Key findings" details="report">
                <Findings items={findings(eng, u, CUR, M)} />
            </Panel>
        </div>
    )
}
