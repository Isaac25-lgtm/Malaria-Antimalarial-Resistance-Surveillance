import { useState } from 'react'
import { DRUG_GROUPS, EVIDENCE, evidence, pct, REPEAT, repeatSpecies, repeatSlideNote, returnTreatmentSummary, type DrugGroup, type DrugOutcome, type Evidence } from '../../engine/engine'
import { dataAudit } from '../../engine/audit'
import { dayLabel } from '../../engine/periods'
import { CountBars, DataTable, LineChart } from '../charts'
import { Caution, Kpi, monthPers, PageHead, TestFilterSelect } from '../common'
import { fint, fmt } from '../format'
import { matchesTest, SUSPECTED_DEF, TEST_FILTERS, testFilterCounts } from '../insights'
import { NeedsDistrict, Panel } from '../Layout'
import { PersonCell, usePeople } from '../people'
import { useStore } from '../store'
import { UnderDoseLine } from '../dose'
import { FollowUpStrip } from './Overview'

const METHOD: Record<string, string> = { rdt: 'RDT', bs: 'Microscopy', pcr: 'PCR' }
export const methods = (ms: string[]) => ms.map((m) => METHOD[m] || m).join(' + ')
/** Percentages from fewer visits than this are shown in grey: one patient moves them a lot. */
export const SMALL = 30

export function EvidenceTag({ tier }: { tier: Evidence }) {
    return (
        <span className={`ev ev${tier}`} title={EVIDENCE[tier].label}>
            {tier} · {EVIDENCE[tier].short}
        </span>
    )
}
export const speciesLabel = (sp: string | undefined) => (sp ? sp.replace(/^Plasmodium /, 'P. ') : '')
const SHORT_DRUG: Record<DrugGroup, string> = { al: 'AL', dha: 'DHA-PPQ', other: 'Other', none: 'None recorded' }
/** A percentage, in grey when its denominator is under SMALL (Codex Round 7): one person moves it a lot. */
const share = (v: number | null, denominator: number) => (v == null ? '—' : denominator < SMALL ? <span className="muted" title={`from only ${denominator}`}>{fmt(v)}%</span> : `${fmt(v)}%`)
/** Returns after 1–2 days may still be the first illness, or a referral (Codex Round 7). */
export const EARLY = 2
const rate = (r: Pick<DrugOutcome, 'visits' | 'repeats' | 'pct'> | undefined) =>
    !r || !r.visits ? '—' : r.visits < SMALL ? <span className="muted">{fmt(r.pct)}</span> : fmt(r.pct)

export function Repeats() {
    const { eng, ds, st, CUR, M, select, openJourney } = useStore()
    const [showAll, setShowAll] = useState(false)
    const u = st.unit
    const on = usePeople(eng.repeatsIn(u, CUR).map((r) => r.p))
    const p = eng.patients(u, CUR)
    if (!p)
        return (
            <div className="page">
                <PageHead title="Positive again" lede={SUSPECTED_DEF + '.'} />
                <NeedsDistrict />
            </div>
        )
    const pairs = eng
        .repeatsIn(u, CUR)
        .map((r) => ({ ...r, ev: evidence(r) }))
        .sort((a, b) => a.ev - b.ev || b.second.d.localeCompare(a.second.d))
    const gaps = [
        { label: `${REPEAT.min}–${EARLY} days (may be the same illness)`, n: pairs.filter((r) => r.gap <= EARLY).length },
        { label: `${EARLY + 1}–6 days`, n: pairs.filter((r) => r.gap > EARLY && r.gap <= 6).length },
        { label: '7–14 days', n: pairs.filter((r) => r.gap >= 7 && r.gap <= 14).length },
        { label: '15–21 days', n: pairs.filter((r) => r.gap >= 15 && r.gap <= 21).length },
        { label: `22–${REPEAT.max} days`, n: pairs.filter((r) => r.gap >= 22).length },
    ]
    const treatedFirst = pairs.filter((r) => r.first.antimalarial).length
    const early = new Set(pairs.filter((r) => r.gap <= EARLY).map((r) => r.p)).size
    const returned = returnTreatmentSummary(pairs)
    const W = `${REPEAT.min}–${REPEAT.max}`
    const subs = eng.subunits(u)
    const byPlace = subs
        .map((id) => ({ id, p: eng.patients(id, CUR) }))
        .filter((x) => x.p && (x.p.positivePatients > 0 || x.p.retestedPeople > 0))
        .sort((a, b) => (b.p!.suspectedPatients - a.p!.suspectedPatients) || (b.p!.positivePatients - a.p!.positivePatients))
    const filterCounts = testFilterCounts(pairs)
    const shownPairs = pairs.filter((r) => matchesTest(r, st.testFilter))
    const filterLabel = TEST_FILTERS.find((f) => f.id === st.testFilter)?.label || ''
    const list = showAll ? shownPairs : shownPairs.slice(0, 40)
    const tiers = ([1, 2, 3, 4, 5] as Evidence[]).map((t) => ({ t, pairs: pairs.filter((r) => r.ev === t) }))
    const audit = dataAudit(eng, u, { id: 'all', label: 'all', months: ds.months })
    const doubtful = tiers[3].pairs.filter((r) => audit?.speciesFlagged.has(r.second.ou) || audit?.speciesFlagged.has(r.first.ou)).length

    const drugs = eng.drugOutcomes(u, CUR)!
    const drug = (id: string, d = drugs) => d.rows.find((r) => r.id === id)!
    const pers = monthPers(M)
    const monthly = pers.map((x) => eng.drugOutcomes(u, x))
    const drugPlaces = subs
        .map((id) => ({ id, d: eng.drugOutcomes(id, CUR) }))
        .filter((x) => x.d && (drug('al', x.d).visits || drug('dha', x.d).visits))
        .sort((a, b) => drug('al', b.d!).repeats + drug('dha', b.d!).repeats - (drug('al', a.d!).repeats + drug('dha', a.d!).repeats) || drug('al', b.d!).visits - drug('al', a.d!).visits)
    const placeHead = eng.ds.units[u]?.level === 3 ? 'Sub-county' : 'Place'

    return (
        <div className="page">
            <PageHead title="Positive again" lede={<>{SUSPECTED_DEF}. People count once per selection. Each pair compares the return with the immediately previous positive. A return after 1–2 days may be part of the same illness.</>}>
                <Caution />
            </PageHead>
            <div className="kpis">
                <Kpi label={`Retested within ${W} days`} value={fint(p.retestedPeople)} sub={`${fint(p.suspectedPatients)} positive again, ${fint(p.retestedNegative)} negative, ${fint(p.retestedNoResult)} no valid result`} />
                <Kpi label="Patients positive again" value={fint(p.suspectedPatients)} sub={`${fmt(p.suspectedPct)}% of ${fint(p.positivePatients)} people who tested positive · ${fint(early)} returned within ${EARLY} days`} />
                <Kpi
                    label="Positive by slide (B/s) on return"
                    value={fint(p.slidePositive)}
                    sub={<>{share(p.slidePositivePct, p.retestedPeople)} of {fint(p.retestedPeople)} people retested · {share(p.slidePositiveOfSlidePct, p.slideRetested)} of {fint(p.slideRetested)} retested by slide. A rough signal, not a treatment-failure rate.</>}
                />
                <Kpi
                    label="Retested by slide (B/s)"
                    value={fint(p.slideRetested)}
                    sub={<>{share(pct(p.slideRetested, p.retestedPeople), p.retestedPeople)} of {fint(p.retestedPeople)} people retested, including slides with a missing result.</>}
                />
                <Kpi label="Antimalarial recorded at the earlier visit" value={pairs.length ? `${fmt((100 * treatedFirst) / pairs.length)}%` : '—'} sub={`${fint(treatedFirst)} of ${fint(pairs.length)}`} />
            </div>

            <FollowUpStrip p={p} extra={<UnderDoseLine uid={st.unit} per={CUR} />} />

            <div className="grid3">
                <Panel title="How strong is the evidence?" sub="Strongest first. Species comes from the return visit when recorded, otherwise the earlier positive." name="Evidence">
                    {pairs.length ? (
                        <table className="mini-tbl ev-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Evidence</th>
                                    <th>Repeats</th>
                                </tr>
                            </thead>
                            <tbody>
                                {tiers.map(({ t, pairs: ps }) => (
                                    <tr key={t}>
                                        <td style={{ textAlign: 'left' }}>
                                            <EvidenceTag tier={t} />
                                            <div className="ev-why">{EVIDENCE[t].label}</div>
                                            {t === 4 && doubtful > 0 && (
                                                <div className="ev-why bad">
                                                    {fint(doubtful)} of these come from facilities whose species entries look doubtful (see Data audit): they may be P. falciparum.
                                                </div>
                                            )}
                                        </td>
                                        <td>{fint(ps.length)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p className="muted">None in this period.</p>
                    )}
                    <p className="note">This is an order for follow-up, not a threshold: start with the patients at the top of the list below.</p>
                </Panel>
                <Panel title="Days between the two positives" name="Days between positives">
                    <CountBars items={gaps} N={pairs.length} aria="Days between the two positive tests" head="Interval" />
                </Panel>
                <Panel title="By place" sub="click a name to open it" name="Positive again by place">
                    {byPlace.length ? (
                        <table className="mini-tbl">
                            <thead>
                                <tr>
                                    <th style={{ textAlign: 'left' }}>Place</th>
                                    <th>Positive again</th>
                                    <th title={`People tested again ${W} days after a positive, whatever the result`}>Retested</th>
                                    <th>People positive</th>
                                    <th>%</th>
                                </tr>
                            </thead>
                            <tbody>
                                {byPlace.slice(0, 14).map((x) => (
                                    <tr key={x.id}>
                                        <td className="click" style={{ textAlign: 'left' }} onClick={() => select(x.id)}>
                                            {ds.units[x.id].name}
                                        </td>
                                        <td>{fint(x.p!.suspectedPatients)}</td>
                                        <td>{fint(x.p!.retestedPeople)}</td>
                                        <td>{fint(x.p!.positivePatients)}</td>
                                        <td>{fmt(x.p!.suspectedPct)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p className="muted">No places with positive patients in this period.</p>
                    )}
                </Panel>
            </div>

            <div className="grid3 g-two">
                <Panel title="Antimalarial at the return visit" sub={`${fint(returned.total)} repeats · compared with the previous positive visit`} name="Antimalarial at the return visit">
                    {returned.total ? (
                        <DataTable head={['Recorded at the return visit', 'Repeats', '%']} num={[1, 2]} rows={returned.rows.map((r) => [r.label, fint(r.n), share(r.pct, returned.total)])} />
                    ) : (
                        <p className="muted">None in this period.</p>
                    )}
                    <p className="note">Only medicines linked to each visit count. A missing link can hide treatment. An added group counts even if the previous medicine continues.</p>
                </Panel>
                <Panel title="Drug at the previous positive and at the return visit" sub="repeats · rows: previous positive, columns: return visit" name="Drug at the previous positive and at the return visit">
                    {returned.total ? (
                        <DataTable
                            head={['Previous positive', ...DRUG_GROUPS.map((g) => SHORT_DRUG[g.id]), 'Total']}
                            num={[1, 2, 3, 4, 5]}
                            rows={DRUG_GROUPS.map((g) => {
                                const row = returned.transitions[g.id]
                                return [SHORT_DRUG[g.id], ...DRUG_GROUPS.map((h) => fint(row[h.id])), fint(DRUG_GROUPS.reduce((a, h) => a + row[h.id], 0))]
                            })}
                        />
                    ) : (
                        <p className="muted">None in this period.</p>
                    )}
                    <p className="note">Other = any other antimalarial, or both AL and DHA-PPQ. Adding injectable artesunate to AL counts as a new group above but stays AL here.</p>
                </Panel>
            </div>

            <Panel
                title="Patients positive again"
                sub={`${st.testFilter === 'all' ? fint(pairs.length) : `${fint(shownPairs.length)} of ${fint(pairs.length)}`} repeat pairs · strongest evidence first, then newest · open a journey to see every visit`}
                name="Patients positive again"
                extra={pairs.length > 0 ? <TestFilterSelect counts={filterCounts} /> : undefined}
            >
                {pairs.length === 0 ? (
                    <p className="muted">No patient tested positive again within {REPEAT.min}–{REPEAT.max} days in this place and period.</p>
                ) : shownPairs.length === 0 ? (
                    <p className="muted">No {filterLabel.toLowerCase()} among the patients positive again in this place and period.</p>
                ) : (
                    <>
                        <DataTable
                            head={['Evidence', 'Patient', 'Health facility', 'Previous positive', 'Positive again', 'Days apart', 'Tests', 'Species', 'Antimalarial at previous visit', 'Antimalarial at return visit', '']}
                            num={[5]}
                            rows={list.map((r) => [
                                <EvidenceTag tier={r.ev} />,
                                <PersonCell p={r.p} on={on} />,
                                ds.units[r.second.ou]?.name + (r.first.ou !== r.second.ou ? ` (previous: ${ds.units[r.first.ou]?.name})` : ''),
                                dayLabel(r.first.d),
                                dayLabel(r.second.d),
                                r.gap <= EARLY ? <span title="A return this soon may still be the first illness, or a referral">{r.gap} <small className="muted">early</small></span> : r.gap,
                                `${methods(r.first.methods)} → ${methods(r.second.methods)}` + (repeatSlideNote(r) ? ` (${repeatSlideNote(r)})` : ''),
                                speciesLabel(repeatSpecies(r)) || <span className="muted">not recorded</span>,
                                r.first.antimalarial ? r.first.meds.join(', ') : <span className="muted">not recorded</span>,
                                r.second.antimalarial ? r.second.meds.join(', ') : <span className="muted">not recorded</span>,
                                <button type="button" className="more-btn" onClick={() => openJourney(r.p)}>
                                    Journey →
                                </button>,
                            ])}
                        />
                        {shownPairs.length > 40 && (
                            <button type="button" className="more-btn ghost" onClick={() => setShowAll(!showAll)}>
                                {showAll ? 'Show the first 40' : `Show all ${fint(shownPairs.length)}`}
                            </button>
                        )}
                    </>
                )}
            </Panel>

            <h3 className="section-h">By the drug given at the earlier positive</h3>
            <p className="note">
                Of the positive visits where each drug was recorded, how many were followed by another positive test {REPEAT.min}–{REPEAT.max} days later. Counted where and when the drug was given.
                {drugs.pending > 0 && <> {fint(drugs.pending)} positive visits from the last {REPEAT.max} days are left out because a repeat could still happen.</>} Percentages from fewer than {SMALL} visits are grey.
            </p>
            <div className="grid3 g-two">
                <Panel title="Positive again, by drug" sub="this place and period" name="Positive again by drug">
                    <DataTable
                        head={['Drug at the earlier positive visit', 'Positive visits', 'Positive again', '%']}
                        num={[1, 2, 3]}
                        rows={drugs.rows.map((r) => [r.label, fint(r.visits), fint(r.repeats), rate(r)])}
                    />
                    <p className="note">RDTs can stay positive after cure. A higher percentage for one drug calls for review and cannot establish treatment failure.</p>
                </Panel>
                <Panel title="By month" sub="% of visits with each drug followed by a positive" name="Positive again by drug and month">
                    <LineChart
                        pers={pers}
                        series={[
                            { name: 'AL', vals: monthly.map((d) => (d ? drug('al', d).pct : null)) },
                            { name: 'DHA-PPQ', vals: monthly.map((d) => (d ? drug('dha', d).pct : null)) },
                        ]}
                        selected={CUR.months}
                        unit="%"
                        aria="Positive again by drug and month"
                        h={230}
                    />
                    <div className="legend">
                        <span><i style={{ background: 'var(--s1)' }} />{DRUG_GROUPS[0].label}</span>
                        <span><i style={{ background: 'var(--s2)' }} />{DRUG_GROUPS[1].label}</span>
                    </div>
                </Panel>
            </div>
            {drugPlaces.length > 0 && (
                <Panel title={`By ${placeHead.toLowerCase()}`} sub="AL and DHA-PPQ side by side · click a name to open it" name="Positive again by drug and place">
                    <DataTable
                        head={[placeHead, 'AL visits', 'AL positive again', 'AL %', 'DHA-PPQ visits', 'DHA-PPQ positive again', 'DHA-PPQ %']}
                        num={[1, 2, 3, 4, 5, 6]}
                        rows={drugPlaces.map((x) => {
                            const al = drug('al', x.d!)
                            const dha = drug('dha', x.d!)
                            return [
                                <span className="click" onClick={() => select(x.id)}>{ds.units[x.id]?.name}</span>,
                                fint(al.visits), fint(al.repeats), rate(al),
                                fint(dha.visits), fint(dha.repeats), rate(dha),
                            ]
                        })}
                    />
                </Panel>
            )}
        </div>
    )
}
