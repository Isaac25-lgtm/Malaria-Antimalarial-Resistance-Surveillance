import type React from 'react'
import { StackedMonths, LineChart } from '../charts'
import { REPEAT } from '../../engine/engine'
import { Caution, Findings, Kpi, monthPers, PageHead } from '../common'
import { fint, fmt } from '../format'
import { findings, repeatAlert, topFacilities } from '../insights'
import { Panel, SourceNote } from '../Layout'
import { MapView } from '../maps'
import { IncidenceSection, NormalChannelPanel, useChannelChoice, WeeklyStatus } from '../channel'
import { Info } from '../Info'
import { UnderDoseLine } from '../dose'
import { useStore } from '../store'

// A real ward photo behind the MARS introduction (Pexels licence, Speak Media Uganda; see deploy/cloudflare/bg/SOURCES.md),
// resolved against the page so it works under any path.
const HERO_PHOTO = typeof document === 'undefined' ? undefined : ({ '--hero-img': `url("${new URL('./bg/5.jpg', document.baseURI).href}")` } as React.CSSProperties)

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
                <b>Patients positive again</b> <Info k="Patients positive again" />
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

/** Follow-up after a positive (owner, 10 Dec 2026: "a big deal", so it sits right under the headline figures). */
export function FollowUpStrip({ p, extra }: { p: ReturnType<ReturnType<typeof useStore>['eng']['patients']>; extra?: React.ReactNode }) {
    const { go } = useStore()
    if (!p) return null
    const pos = p.suspectedPatients
    const neg = p.retestedNegative
    const none = p.retestedNoResult
    const n = p.retestedPeople
    const seg = [
        { v: pos, label: 'Positive again', colour: '#c0392b' },
        { v: neg, label: 'Negative', colour: '#2e8b57' },
        { v: none, label: 'No valid result', colour: '#9aa5b1' },
    ]
    return (
        <section className="fu" aria-label="Follow-up after a positive">
            <div className="fu-head">
                <b>Follow-up after a positive</b> <Info k="Follow-up after a positive" />
                <a className="fu-open" href="#/repeats" onClick={(e) => (e.preventDefault(), go('repeats'))}>Open Positive again →</a>
            </div>
            <div className="fu-body">
                <div className="fu-big">
                    <span className="fu-n">{fint(n)}</span>
                    <span className="fu-l">people retested {REPEAT.min}–{REPEAT.max} days after a positive <Info k={`Retested within ${REPEAT.min}–${REPEAT.max} days`} /></span>
                    <span className="fu-s">{fint(p.retestVisits)} retest visits</span>
                </div>
                <div className="fu-split">
                    <div className="fu-bar" role="img" aria-label={seg.map((x) => `${x.label} ${x.v}`).join(', ')}>
                        {n > 0 ? seg.filter((x) => x.v > 0).map((x) => <i key={x.label} style={{ flexGrow: x.v, background: x.colour }} title={`${x.label}: ${fint(x.v)}`} />) : <i style={{ flexGrow: 1, background: '#e9ebee' }} />}
                    </div>
                    <div className="fu-rows">
                        {seg.map((x) => (
                            <div key={x.label}>
                                <i style={{ background: x.colour }} />
                                <span>{x.label}</span>
                                <b>{fint(x.v)}</b>
                                <span className="muted">{n ? `${fmt((100 * x.v) / n)}% of retested` : ''}</span>
                            </div>
                        ))}
                    </div>
                </div>
                {extra}
            </div>
        </section>
    )
}

export function Overview() {
    const ch = useChannelChoice()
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
            <PageHead title="Overview" lede="Weekly malaria surveillance for any place your eHMIS account can see, then MARS: patients who test positive again, their treatment and the quality of the data behind it." />

            <section className="sv-sec" aria-labelledby="sv-h">
                <div className="sec-head">
                    <span className="sec-tag">Malaria surveillance</span>
                    <h2 id="sv-h">Is malaria above normal, and where?</h2>
                    <p>
                        Weekly confirmed malaria from the HMIS 033b report in eHMIS: this year against the same weeks of the 5 previous years (the normal channel), the places in upsurge, the latest week's figures and incidence by district. Choose any place your eHMIS account can see; point at <Info d={{ what: 'Each figure and section has an ⓘ explaining what it is, how it is calculated and where the data come from.', source: 'MARS' }} /> for definitions.
                    </p>
                </div>
                <NormalChannelPanel c={ch} />
                <WeeklyStatus c={ch} />
                <IncidenceSection c={ch} />
            </section>

            <section className="mars-sec" aria-labelledby="mars-h">
                <div className="mars-hero" style={HERO_PHOTO}>
                    <div className="mars-badge">
                        <img src="./moh-emblem.png" alt="Ministry of Health, Uganda" />
                    </div>
                    <div className="mars-hero-body">
                        <span className="sec-tag light">Malaria Antimalarial Resistance Surveillance</span>
                        <h2 id="mars-h">Are our antimalarials still working?</h2>
                        <p>
                            MARS follows every malaria patient in eRegisters, visit by visit. It finds patients who test positive again {REPEAT.min}–{REPEAT.max} days after an earlier positive, ranks them by the strength of the evidence (a positive blood slide counts most), links each one to the medicine given and the dose, and checks the data behind it. A repeat positive needs a look; only efficacy studies and laboratory tests can confirm resistance.
                        </p>
                        <div className="mars-pillars">
                            <a href="#/repeats" onClick={(e) => (e.preventDefault(), go('repeats'))}><b>Positive again</b><span>who, where, how strong the evidence</span></a>
                            <a href="#/journeys" onClick={(e) => (e.preventDefault(), go('journeys'))}><b>Patient journeys</b><span>every visit, test and dose</span></a>
                            <a href="#/treatment" onClick={(e) => (e.preventDefault(), go('treatment'))}><b>Treatment &amp; stock</b><span>what was given, what ran out</span></a>
                            <a href="#/audit" onClick={(e) => (e.preventDefault(), go('audit'))}><b>Data audit</b><span>entries that look wrong</span></a>
                        </div>
                    </div>
                </div>
            <div className="kpis">
                <Kpi label="Malaria tests conducted" value={fint(t.tests)} sub={`${fmt(t.rdtShare)}% RDT · ${fint(t.bs)} microscopy`} page="testing" />
                <Kpi label="Malaria tests positive" value={fint(t.pos)} sub={`${fmt(t.positivity)}% of tests with a result`} page="testing" />
                <Kpi label="People who tested positive" value={p ? fint(p.positivePatients) : '—'} sub={p ? `${fint(p.encounters)} positive visits` : 'open a district'} page="journeys" />
                <Kpi label={`People positive again within ${REPEAT.min}–${REPEAT.max} days`} value={p ? fint(p.suspectedPatients) : '—'} sub={p ? `${fmt(p.suspectedPct)}% of people who tested positive` : 'open a district'} page="repeats" />
                <Kpi label="Positive visits with an antimalarial recorded" value={p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—'} sub={p ? `of positive visits · AL ${fmt(p.alPct)}%` : 'open a district'} page="treatment" />
                <Kpi label="Facilities with AL stock-outs" value={s.reporters.al ? fint(s.out.al) : '—'} sub={s.reporters.al ? `of ${fint(s.reporters.al)} facilities with valid AL data` : 'AL stock-out figures unavailable'} page="treatment" />
            </div>
            <FollowUpStrip p={p} extra={<UnderDoseLine uid={u} per={CUR} />} />
            <SourceNote source={t.source} />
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
                <Panel title="Malaria tests conducted by month" sub="positive and negative" name="Malaria tests conducted by month" details="testing">
                    <StackedMonths months={M} selected={CUR.months} series={[monthly.map((x) => x.pos), monthly.map((x) => x.neg)]} colors={['#c0392b', '#9fb7cc']} names={['Positive', 'Negative']} />
                    <div className="legend">
                        <span><i style={{ background: '#c0392b' }} />Positive</span>
                        <span><i style={{ background: '#9fb7cc' }} />Negative</span>
                        <span className="muted">shaded = selected period</span>
                    </div>
                </Panel>
                <Panel title="Test positivity rate by month" sub="%" name="Test positivity rate by month" details="testing">
                    <LineChart pers={pers} series={[{ name: 'Test positivity rate', vals: monthly.map((x) => x.positivity) }]} selected={CUR.months} unit="%" aria="Test positivity rate by month" h={230} />
                </Panel>
                <Panel title="Places to look at" sub="most patients positive again" name="Places to look at" details="repeats">
                    {!p ? (
                        <p className="muted">Open a district to see patient-level findings.</p>
                    ) : top.length === 0 ? (
                        <p className="muted">No patient tested positive again within {REPEAT.min}–{REPEAT.max} days in this place and period.</p>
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
            </section>
        </div>
    )
}
