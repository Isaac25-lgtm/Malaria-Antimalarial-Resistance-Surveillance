// Patient journeys: every visit, malaria test and medicine of a patient who tested positive again, in date order.
// Anonymous IDs unless identified display is switched on and eRegisters allows the signed-in account to see people.
// Identified: names and every person detail are shown, and nothing in the journey is hidden. Otherwise sensitive
// conditions, tests and medicines are left out (src/config/privacy.ts).
import { useDataEngine } from '@dhis2/app-runtime'
import { useEffect, useMemo, useState } from 'react'
import { ANTIMALARIALS, classifyResult, DE, DETAIL, MALARIA_DIAGNOSES, MALARIA_TESTS, MEDICINE_OPTION_SET, patientLink, PROGRAM, STAGES } from '../../config/eregisters'
import { SENSITIVE_MEDICINE_NAMES, withoutSensitive } from '../../config/privacy'
import { loadJourney } from '../../data/loader'
import { loadPeople, personDetail, personLabel, personOf } from '../../data/people'
import { anonId, type RawEvent } from '../../data/transform'
import { evidence, repeatSlideNote, repeatSpecies, visitKey, type Engine, type Evidence } from '../../engine/engine'
import { dataAudit, probableStrength } from '../../engine/audit'
import { scheduleMg } from '../../engine/dosing'
import { dayLabel, mlab } from '../../engine/periods'
import { Caution, PageHead, TestFilterSelect } from '../common'
import { fint, fmt } from '../format'
import { matchesTest, SUSPECTED_DEF, testFilterCounts, type TestFilter } from '../insights'
import { NeedsDistrict, Panel } from '../Layout'
import { HiddenDetails, HiddenName, usePeople } from '../people'
import { useStore } from '../store'
import { EvidenceTag, methods, speciesLabel } from './Repeats'

const medNames = new Map<string, string>(Object.entries(ANTIMALARIALS))
const RES: Record<string, string> = { pos: 'Positive', neg: 'Negative', ind: 'Indeterminate', nr: 'No result recorded', unm: 'Other result' }
const list = (v?: string) => (v || '').split(',').map((s) => s.trim()).filter(Boolean)

export interface VisitMed {
    code: string
    name: string
    am: boolean
    qty?: string
    qtyRx?: string
    dose?: string
    freq?: string
    days?: string
    reason?: string
}
export interface Visit {
    key: string
    d: string
    ou: string
    tests: { m: string; r: string; sp?: string; rejected?: boolean }[]
    /** laboratory tests other than malaria */
    other: { name: string; result: string }[]
    meds: VisitMed[]
    gap: number | null
    sameDays: string[]
    assessed: boolean
    malariaDx: string[]
    /** every diagnosis recorded on the visit */
    dx: string[]
    symptoms: string[]
    age?: number
    ageRecorded?: string
    weight?: string
    temp?: string
    /** new or returning patient, referred in, transferred in, emergency */
    flags: string[]
    outcome?: string
    admission?: { ward?: string; admitted?: string; discharged?: string; status?: string; dx: string[]; transfusion?: string }
    /** every other recorded value (identified display only: the gateway passes them through only then) */
    extra: { de: string; value: string }[]
}
/** Data elements MARS already shows in its own words; anything else recorded goes to "All other recorded details". */
const SHOWN = new Set<string>([...Object.values(DE), ...Object.values(DETAIL)].filter((x) => x !== DETAIL.nutrition))

export function buildVisits(recorded: RawEvent[], eng: Engine, person: string, showAll = false): Visit[] {
    const events = showAll ? recorded : recorded.map((e) => ({ ...e, dataValues: withoutSensitive(e.dataValues || [], medNames) }))
    const by = new Map<string, Visit>()
    const encounters = new Map(eng.encounters.filter(e => e.p === person).map(e => [e.key, e]))
    const gaps = new Map(eng.repeats.filter(r => r.p === person).map(r => [r.second.key, r.gap]))
    const issueDays = new Map<string, string[]>()
    for (const issue of eng.sameDay) if (issue.p === person) {
        for (const k of issue.visitKeys) issueDays.set(k, [...(issueDays.get(k) || []), issue.d])
    }
    const unparentedLabs = new Set(events.filter(e => e.programStage === STAGES.lab &&
        !e.dataValues?.some(d => d.dataElement === DE.parent && d.value?.trim())).map(e => e.event))
    for (const e of events) {
        const dv: Record<string, string | undefined> = {}
        for (const x of e.dataValues || []) dv[x.dataElement] = x.value
        const parent = dv[DE.parent]?.trim()
        const k = e.programStage === STAGES.visit ? e.event :
            parent && unparentedLabs.has(parent) ? visitKey(null, parent) : visitKey(parent, e.event)
        const d = (e.occurredAt || '').slice(0, 10)
        let v = by.get(k)
        if (!v) by.set(k, (v = { key: k, d, ou: e.orgUnit, tests: [], other: [], meds: [], malariaDx: [], dx: [], symptoms: [], flags: [], gap: null, sameDays: issueDays.get(k) || [], assessed: false, extra: [] }))
        for (const x of e.dataValues || []) if (!SHOWN.has(x.dataElement) && x.value != null && String(x.value).trim()) v.extra.push({ de: x.dataElement, value: String(x.value).trim() })
        if (d && d < v.d) v.d = d
        if (e.programStage === STAGES.visit) {
            v.ou = e.orgUnit
            v.dx = list(dv[DE.diagnosis])
            v.malariaDx = v.dx.filter((s) => MALARIA_DIAGNOSES.includes(s))
            v.symptoms = list(dv[DETAIL.symptoms])
            const age = Number(dv[DETAIL.age])
            if (dv[DETAIL.age]?.trim() && Number.isFinite(age) && age >= 0) {
                v.age = Math.floor(age)
                v.ageRecorded = dv[DETAIL.age]
            }
            v.weight = dv[DETAIL.weight] || undefined
            v.temp = dv[DETAIL.temperature] || undefined
            v.outcome = dv[DETAIL.outcome] || undefined
            if (dv[DETAIL.patientType]) v.flags.push(dv[DETAIL.patientType] === 'Re-attendance' ? 'Returning patient' : `${dv[DETAIL.patientType]} patient`)
            if (dv[DETAIL.referralIn] === 'Yes') v.flags.push('Referred in')
            if (dv[DETAIL.transferIn] === 'Yes') v.flags.push('Transferred in')
            if (dv[DETAIL.emergency] === 'Yes') v.flags.push('Emergency')
            if (dv[DETAIL.ward] || dv[DETAIL.admitted])
                v.admission = { ward: dv[DETAIL.ward], admitted: dv[DETAIL.admitted], discharged: dv[DETAIL.discharged], status: dv[DETAIL.ipdStatus], dx: list(dv[DETAIL.dischargeDx]), transfusion: dv[DETAIL.transfusion] }
        } else if (e.programStage === STAGES.lab) {
            const type = (dv[DE.testType] || '').trim()
            const m = MALARIA_TESTS[type]
            if (m) {
                const r = classifyResult(dv[DE.result])
                v.tests.push({ m, r: r.r, sp: r.species, rejected: dv[DETAIL.specimenRejected] === 'Yes' || undefined })
            } else if (type) v.other.push({ name: type, result: dv[DE.result] || 'no result recorded' })
        } else if (e.programStage === STAGES.medicine) {
            const code = (dv[DE.medicine] || '').trim()
            if (code && (showAll || !SENSITIVE_MEDICINE_NAMES.test(medNames.get(code) || '')))
                v.meds.push({
                    code, name: medNames.get(code) || code, am: !!ANTIMALARIALS[code], qty: dv[DE.qtyGiven], qtyRx: dv[DE.qtyPrescribed],
                    dose: dv[DETAIL.dose], freq: dv[DETAIL.frequency], days: dv[DETAIL.duration], reason: dv[DE.notDispensedReason],
                })
        }
    }
    for (const v of by.values()) {
        const encounter = encounters.get(person + '|' + v.key)
        if (!encounter) continue
        v.d = encounter.d
        v.ou = encounter.ou
        v.gap = gaps.get(encounter.key) ?? null
        v.assessed = true
    }
    return [...by.values()].filter((v) => v.tests.length || v.other.length || v.meds.length || v.dx.length || v.admission ||
        v.ageRecorded || v.weight || v.temp || v.symptoms.length || v.flags.length || v.outcome).sort((a, b) => a.d.localeCompare(b.d))
}

/** AL 20/120 mg tablets for a full course by weight (UCG 2023, src/engine/dosing.ts). */
export function alTablets(weightKg: number): number | null {
    const mg = Number.isFinite(weightKg) && weightKg >= 5 ? scheduleMg('AL', weightKg) : null
    return mg == null ? null : mg / 20
}
/** DHA-PPQ: daily dihydroartemisinin (mg) by weight, once a day for 3 days (UCG 2023, src/engine/dosing.ts). */
export function dhaDailyMg(weightKg: number): number | null {
    const mg = scheduleMg('DHA-PPQ', weightKg)
    return mg == null ? null : mg / 3
}
/**
 * Full course for AL or DHA-PPQ tablets, in mg of the artemisinin part (artemether or dihydroartemisinin), compared
 * with what was given. Null for other medicines, syrups and suspensions, or when weight or quantity is missing.
 */
export function courseCheck(name: string, quantity: number | string, weightKg: number, quantityUnit?: 'tablet'): { want: number; given: number; part: string } | null {
    // A tablet formulation alone does not identify the dispensing unit. Extremely large weight
    // entries require unit verification before an automated comparison.
    const labelled = typeof quantity === 'string' && quantity.trim().match(/^(\d+(?:\.\d+)?)\s+tablets?$/i)
    if ((!labelled && quantityUnit !== 'tablet') || weightKg >= 300) return null
    const qty = Number(labelled ? labelled[1] : quantity)
    const n = name.toLowerCase()
    const mg = Number((name.match(/(\d+(?:\.\d+)?)\s*(?:mg)?\s*\//) || [])[1])
    if (!/tablet/.test(n) || !mg || !Number.isFinite(qty) || qty <= 0) return null
    if (n.includes('lumefantrine')) {
        const tabs = alTablets(weightKg)
        return tabs == null ? null : { want: tabs * 20, given: qty * mg, part: 'artemether' }
    }
    if (n.includes('dihydroartemisinin')) {
        const daily = dhaDailyMg(weightKg)
        return daily == null ? null : { want: daily * 3, given: qty * mg, part: 'dihydroartemisinin' }
    }
    return null
}

/**
 * Quantities are in tablets when the record agrees with itself: dose × times a day × days = quantity prescribed.
 * Verified on live Pader records (4 Dec 2026): 99.6% of 8,000 antimalarial records since October agree, and AL 20/120
 * prescriptions cluster on 6, 12, 18 and 24. A record that does not agree is never assessed.
 */
export function tabletUnit(m: Pick<VisitMed, 'dose' | 'freq' | 'days' | 'qtyRx'>): 'tablet' | undefined {
    const [d, f, n, rx] = [m.dose, m.freq, m.days, m.qtyRx].map((x) => (x == null || x === '' ? NaN : Number(x)))
    return [d, f, n, rx].every((x) => Number.isFinite(x) && x > 0) && Math.abs(d * f * n - rx) < 1e-6 ? 'tablet' : undefined
}

/** Names of the program's data elements, for "All other recorded details" (read once from the program metadata). */
const elementNames = new Map<string, string>()
async function loadElementNames(engine: { query: (q: any, o?: any) => Promise<any> }, signal?: AbortSignal): Promise<number> {
    const r = await engine.query({ p: { resource: `programs/${PROGRAM}`, params: { fields: 'programStages[programStageDataElements[dataElement[id,displayName]]]' } } }, { signal })
    for (const st of r?.p?.programStages || []) for (const x of st.programStageDataElements || []) if (x?.dataElement?.id) elementNames.set(x.dataElement.id, x.dataElement.displayName)
    return elementNames.size
}

export function journeyPeople(allPairs: Engine['repeats'], filter: TestFilter) {
    const m = new Map<string, { p: string; last: string; n: number; ou: string; ev: Evidence }>()
    for (const r of allPairs.filter((x) => matchesTest(x, filter))) {
        const x = m.get(r.p)
        m.set(r.p, {
            ...(x && x.last > r.second.d ? x : { p: r.p, last: r.second.d, ou: r.second.ou }),
            n: (x?.n || 0) + 1,
            ev: Math.min(x?.ev ?? 5, evidence(r)) as Evidence,
        })
    }
    // strongest evidence first, then the most recent
    return [...m.values()].sort((a, b) => a.ev - b.ev || b.last.localeCompare(a.last))
}

export function selectedPerson(selection: string | null, shown: { p: string }[]) {
    return shown.some(x => x.p === selection) ? selection : shown[0]?.p || null
}

export function Journeys() {
    const { eng, ds, st, set, CUR } = useStore()
    const u = st.unit
    const p = eng.patients(u, CUR)
    const allPairs = useMemo(() => eng.repeatsIn(u, CUR), [eng, u, CUR])
    const on = usePeople(allPairs.map((r) => r.p))
    const filterCounts = testFilterCounts(allPairs)
    const people = useMemo(() => journeyPeople(allPairs, st.testFilter), [allPairs, st.testFilter])
    const [q, setQ] = useState('')
    const qq = q.trim().toLowerCase()
    const shown = people.filter(
        (x) =>
            !qq ||
            anonId(x.p).toLowerCase().includes(qq) ||
            (ds.units[x.ou]?.name || '').toLowerCase().includes(qq) ||
            (on && [personOf(x.p)?.name, personOf(x.p)?.village].some((s) => s?.toLowerCase().includes(qq)))
    )
    const sel = selectedPerson(st.journey, shown)
    if (!p)
        return (
            <div className="page">
                <PageHead title="Patient journeys" />
                <NeedsDistrict />
            </div>
        )
    return (
        <div className="page">
            <PageHead title="Patient journeys" lede={<>Everything recorded for each patient who tested positive again ({SUSPECTED_DEF.toLowerCase()}): visits, tests, medicines and admissions, with what was happening at the facility. Strongest evidence first.</>}>
                <Caution />
            </PageHead>
            <div className="journeys">
                <Panel title="Patients" sub={`${fint(people.length)} in this place and period`} name="Patients" extra={allPairs.length > 0 ? <TestFilterSelect counts={filterCounts} /> : undefined}>
                    <input className="j-search" placeholder={on ? 'Search name, village, ID or facility…' : 'Search ID or facility…'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search patients" />
                    <ul className="j-list">
                        {shown.slice(0, 300).map((x) => (
                            <li key={x.p} className={x.p === sel ? 'on' : ''} onClick={() => set({ journey: x.p })}>
                                <b>
                                    {!on && <HiddenName />}
                                    {personLabel(x.p, on)} <EvidenceTag tier={x.ev} />
                                </b>
                                {on && personDetail(x.p) && <span>{personDetail(x.p)}</span>}
                                <span>
                                    {ds.units[x.ou]?.name} · last positive {dayLabel(x.last)}
                                    {x.n > 1 ? ` · ${x.n} times` : ''}
                                </span>
                            </li>
                        ))}
                        {!shown.length && <li className="muted">No patients.</li>}
                    </ul>
                </Panel>
                {sel ? <Timeline key={sel} person={sel} identified={on} /> : <Panel title="Journey" name="Journey"><p className="muted">Choose a patient.</p></Panel>}
            </div>
        </div>
    )
}

/** Opens the patient's own record, which carries the name, so it is offered only when names are on. */
export function RecordLink({ person, orgUnit, identified }: { person: string; orgUnit: string; identified: boolean }) {
    if (!identified) return null
    return (
        <a className="det no-export" href={patientLink(person, orgUnit)} target="_blank" rel="noopener noreferrer">
            Open in eRegisters ↗
        </a>
    )
}

function Timeline({ person, identified }: { person: string; identified: boolean }) {
    const engine = useDataEngine()
    const { ds, eng, scope } = useStore()
    const [events, setEvents] = useState<(RawEvent & { programStage?: string })[] | null>(null)
    const [, setPeopleVersion] = useState(0)
    const [err, setErr] = useState('')
    useEffect(() => {
        const ac = new AbortController()
        setEvents(null)
        setErr('')
        loadJourney(engine as any, person, scope.roots.map(root => root.id), ds.units, ac.signal)
            .then(async (evs) => {
                const codes = [...new Set(evs.flatMap((e) => (e.dataValues || []).filter((x) => x.dataElement === DE.medicine).map((x) => String(x.value || '').trim())))].filter((c) => c && !medNames.has(c))
                if (codes.length) {
                    try {
                        const r = await (engine as any).query({ o: { resource: 'options', params: { filter: [`optionSet.id:eq:${MEDICINE_OPTION_SET}`, `code:in:[${codes.join(',')}]`], fields: 'code,name', paging: false } } }, { signal: ac.signal })
                        for (const o of r.o.options || []) medNames.set(o.code, o.name)
                    } catch {
                        /* Anonymous histories omit unresolved medicines. */
                    }
                }
                if (!ac.signal.aborted) setEvents(evs)
            })
            .catch(() => !ac.signal.aborted && setErr('The journey could not be loaded for the assigned places.'))
        if (identified && !personOf(person))
            loadPeople(engine as any, [person], ds.today, ac.signal)
                .then((n) => n && !ac.signal.aborted && setPeopleVersion((v) => v + 1))
                .catch(() => {})
        return () => ac.abort()
    }, [person, engine, identified, ds.today, ds.units, scope.roots])
    const visits = useMemo(() => events ? buildVisits(events, eng, person, identified) : [], [events, eng, person, identified])
    useEffect(() => {
        if (!identified || elementNames.size) return
        const ac = new AbortController()
        loadElementNames(engine as any, ac.signal).then((n) => n && !ac.signal.aborted && setPeopleVersion((v) => v + 1)).catch(() => {})
        return () => ac.abort()
    }, [identified, engine])
    const who = identified ? personOf(person) : undefined
    const firstOu = visits[0]?.ou || ''
    return (
        <Panel
            title={who?.name ? `${who.name}${who.phone ? ` · ${who.phone}` : ''}` : anonId(person)}
            sub={who?.name ? anonId(person) : identified ? '' : 'Personal details are hidden'}
            definitionKey="Journey"
            name={`Journey ${anonId(person)}`}
            imageExport={false}
            extra={<RecordLink person={person} orgUnit={firstOu} identified={identified} />}
        >
            {err && <p className="muted">{err}</p>}
            {!events && !err && <p className="muted">Loading this patient's visits…</p>}
            {events && !visits.length && <p className="muted">No malaria tests or medicines recorded for this patient.</p>}
            {events && visits.length > 0 && <DeepDive person={person} visits={visits} identified={identified} />}
            <ol className="timeline">
                {visits.map((v) => {
                    const pos = v.tests.some((t) => t.r === 'pos')
                    return (
                        <li key={v.key} className={pos ? 'pos' : ''}>
                            <div className="t-date">{dayLabel(v.d)}</div>
                            <div className="t-body">
                                <div className="t-fac">
                                    {ds.units[v.ou]?.name || 'Health facility'}
                                    {v.flags.length > 0 && <> · {v.flags.join(' · ')}</>}
                                </div>
                                {(v.age != null || v.weight || v.temp) && (
                                    <div className="t-meta">
                                        {[v.ageRecorded && `Age entry ${v.ageRecorded}`, v.weight && `${v.weight} kg`, v.temp && `${v.temp} °C`].filter(Boolean).join(' · ')}
                                    </div>
                                )}
                                {v.symptoms.length > 0 && <div className="t-other">Signs and symptoms: {v.symptoms.join(', ')}</div>}
                                {v.dx.length > 0 && <div>Diagnosis recorded in eRegisters: {v.dx.join(', ')}</div>}
                                {v.tests.map((t, i) => (
                                    <div key={i} className={t.r === 'pos' ? 't-pos' : ''}>
                                        {t.m === 'rdt' ? 'RDT' : t.m === 'bs' ? 'Microscopy (B/s)' : 'PCR'}: <b>{RES[t.r]}</b>
                                        {t.sp ? ` (${t.sp})` : ''}
                                        {t.rejected ? ' · specimen rejected' : ''}
                                    </div>
                                ))}
                                {v.other.length > 0 && (
                                    <div className="t-other">
                                        Other tests: {v.other.map((o) => `${o.name}: ${o.result}`).join(' · ')}
                                    </div>
                                )}
                                {v.meds.length > 0 && (
                                    <div className="t-meds">
                                        {v.meds.map((m, i) => (
                                            <span key={i} className={m.am ? 'am' : ''} title={dosing(m)}>
                                                {m.name}
                                                {m.qty ? ` × ${m.qty}` : ''}
                                                {m.am && short(m) ? <span className="t-short"> (prescribed {m.qtyRx})</span> : null}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                {v.meds.filter((m) => m.reason).map((m, i) => <div key={i} className="t-flag dq">{m.name}: {m.reason}</div>)}
                                {v.admission && (
                                    <div className="t-adm">
                                        Admitted{v.admission.ward ? ` to ${v.admission.ward}` : ''}
                                        {v.admission.admitted ? ` on ${dayLabel(v.admission.admitted)}` : ''}
                                        {v.admission.discharged ? `, discharged ${dayLabel(v.admission.discharged)}` : ''}
                                        {v.admission.status ? ` · ${v.admission.status.replace(/^[A-Z] - /, '')}` : ''}
                                        {v.admission.dx.length ? ` · discharge diagnosis recorded in eRegisters: ${v.admission.dx.join(', ')}` : ''}
                                        {v.admission.transfusion === 'Yes' ? ' · needed a blood transfusion' : ''}
                                    </div>
                                )}
                                {v.outcome && v.outcome !== 'Managed' && <div className="t-meta">Outcome: {v.outcome}</div>}
                                {identified && v.extra.length > 0 && (
                                    <details className="t-extra">
                                        <summary>All other recorded details ({v.extra.length})</summary>
                                        <dl className="dd-attrs">
                                            {v.extra.map((x, i) => (
                                                <div key={i}>
                                                    <dt>{elementNames.get(x.de) || x.de}</dt>
                                                    <dd>{x.value}</dd>
                                                </div>
                                            ))}
                                        </dl>
                                    </details>
                                )}
                                {v.gap !== null && <div className="t-flag">⚠ Positive again after {v.gap} days</div>}
                                {v.sameDays.map(d => <div key={d} className="t-flag dq">Separate visits on {dayLabel(d)} · possible double entry</div>)}
                                {pos && !v.assessed && <div className="muted">Repeat status unavailable in the loaded records.</div>}
                            </div>
                        </li>
                    )
                })}
            </ol>
            <p className="note">Highlighted medicines are antimalarials; point at a medicine to see its dose. A recorded medicine shows what was entered, not that it was taken.{identified ? '' : ' Names are hidden, and sensitive conditions, tests and medicines are left out. Dates, facilities and clinical details may still identify someone. Recorded diagnoses reflect the source register. MARS cannot confirm treatment failure.'}</p>
        </Panel>
    )
}

const short = (m: VisitMed) => m.qty != null && m.qtyRx != null && m.qty !== '' && m.qtyRx !== '' && Number(m.qty) < Number(m.qtyRx)
const dosing = (m: VisitMed) =>
    [m.dose && `dose ${m.dose}`, m.freq && (m.freq === '1' ? 'once a day' : m.freq === '2' ? 'twice a day' : `${m.freq} times a day`), m.days && `for ${m.days} days`, m.qtyRx && `prescribed ${m.qtyRx}`, m.qty && `given ${m.qty}`].filter(Boolean).join(', ')

/** The deep dive: why the patient is listed, the treatment at the earlier positive, and the facility at the time. */
function DeepDive({ person, visits, identified }: { person: string; visits: Visit[]; identified: boolean }) {
    const { eng, ds } = useStore()
    const pairs = eng.repeats.filter((r) => r.p === person)
    const visitOf = (key: string) => visits.find((v) => person + '|' + v.key === key)
    const last = [...visits].reverse()
    const age = last.find((v) => v.ageRecorded)?.ageRecorded
    const weight = last.find((v) => v.weight)?.weight
    const month = (d: string) => ({ id: d.slice(0, 7), label: d.slice(0, 7), months: [d.slice(0, 4) + d.slice(5, 7)] })
    const places = [...new Map(pairs.flatMap((r) => [r.first, r.second]).map((e) => [e.ou + '|' + e.d.slice(0, 7), e])).values()]
    // species entries that fail the plausibility check at the facilities involved (all loaded months)
    const doubtful = new Set(
        [...new Set(pairs.flatMap((r) => [r.first.ou, r.second.ou]))].filter((ou) => dataAudit(eng, ou, { id: 'all', label: 'all', months: ds.months })?.speciesFlagged.has(ou))
    )
    return (
        <div className="dd">
            <div className="dd-card">
                <h4>Why this patient is listed</h4>
                {pairs.length === 0 && <div className="muted">No repeat positive in the loaded records.</div>}
                {pairs.map((r) => (
                    <div key={r.second.key}>
                        <EvidenceTag tier={evidence(r)} /> {dayLabel(r.first.d)} → {dayLabel(r.second.d)}, {r.gap} days apart
                        <div className="t-meta">
                            {methods(r.first.methods)} → {methods(r.second.methods)}
                            {repeatSpecies(r) ? ` · ${speciesLabel(repeatSpecies(r))} (${r.second.species ? 'return visit' : 'earlier visit'})` : ''}
                            {repeatSlideNote(r) && ` · ${repeatSlideNote(r)}`}
                        </div>
                        {repeatSpecies(r) && (doubtful.has(r.second.ou) || doubtful.has(r.first.ou)) && (
                            <div className="bad">The species may be mis-recorded: this facility records far more non-falciparum species than expected (see Data audit). The evidence level depends on it.</div>
                        )}
                    </div>
                ))}
            </div>
            <div className="dd-card">
                <h4>Treatment at the earlier positive</h4>
                {pairs.map((r) => {
                    const v = visitOf(r.first.key)
                    const am = v?.meds.filter((m) => m.am) || []
                    const w = Number(v?.weight)
                    return (
                        <div key={r.first.key}>
                            <b>{dayLabel(r.first.d)}:</b>{' '}
                            {am.length === 0 ? (
                                <span className="bad">no antimalarial recorded</span>
                            ) : (
                                am.map((m, i) => {
                                    const c = am.length === 1 && v?.weight && m.qty ? courseCheck(m.name, m.qty, w, tabletUnit(m)) : null
                                    return (
                                        <div key={i}>
                                            {m.name}
                                            <div className="t-meta">
                                                {dosing(m) || 'dose not recorded'}
                                                {short(m) && <span className="bad"> · less given than prescribed</span>}
                                                {m.reason && <> · {m.reason}</>}
                                                {!c && m.qty && /tablet/i.test(m.name) && <div>Course comparison unavailable. It requires one dispensing record with a verified tablet quantity and weight.</div>}
                                                {c && (
                                                    <div className={c.given < c.want ? 'bad' : ''}>
                                                        {v!.weight} kg: reference course {c.want} mg {c.part}. Recorded quantity corresponds to {c.given} mg if measured in tablets
                                                        {c.given < c.want ? ' (less than a full course)' : ''}
                                                    </div>
                                                )}
                                                {c && c.given < c.want && probableStrength(m.code, Number(m.qty), c.want) && (
                                                    <div>
                                                        The same number of {probableStrength(m.code, Number(m.qty), c.want)} tablets would be closer to the reference course. Check the recorded strength and dispensing unit (see Data audit).
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )
                                })
                            )}
                        </div>
                    )
                })}
            </div>
            <div className="dd-card">
                <h4>At the facility at the time</h4>
                {places.map((e) => {
                    const per = month(e.d)
                    const m = per.months[0]
                    const stock = ds.stock[e.ou]?.[m]
                    const t = eng.testing(e.ou, per)
                    const others = new Set(eng.repeatsIn(e.ou, per).map((r) => r.p).filter((p) => p !== person)).size
                    return (
                        <div key={e.ou + m}>
                            <b>{ds.units[e.ou]?.name}</b>, {mlab(m)}
                            <div className="t-meta">
                                AL stock-out:{' '}
                                {stock?.al_out == null ? 'not reported' : stock.al_out > 0 ? <span className="bad">{stock.al_out} days</span> : 'none'}
                                {' · '}RDT stock-out: {stock?.rdt_out == null ? 'not reported' : stock.rdt_out > 0 ? <span className="bad">{stock.rdt_out} days</span> : 'none'}
                                <br />
                                Test positivity rate {t.positivity == null ? '—' : `${fmt(t.positivity)}%`} among tests with a positive or negative result · {fint(t.tests)} tests conducted ·{' '}
                                {others ? <span className="bad">{fint(others)} other {others === 1 ? 'patient' : 'patients'} positive again</span> : 'no other patient positive again'}
                            </div>
                        </div>
                    )
                })}
            </div>
            <div className="dd-card">
                <h4>About the patient</h4>
                {!identified && <HiddenDetails />}
                {identified && personOf(person) && (
                    <dl className="dd-attrs">
                        {personOf(person)!.all.map((a, i) => (
                            <div key={i}>
                                <dt>{a.label}</dt>
                                <dd>{a.value}</dd>
                            </div>
                        ))}
                    </dl>
                )}
                <div>{age != null ? `Age entry ${age}` : 'Age not recorded'}{weight ? ` · ${weight} kg` : ''}</div>
                <div className="t-meta">
                    {visits.length} {visits.length === 1 ? 'visit' : 'visits'} recorded · {new Set(visits.map((v) => v.ou)).size} {new Set(visits.map((v) => v.ou)).size === 1 ? 'facility' : 'facilities'}
                    {visits.some((v) => v.admission) ? ' · admitted at least once' : ''}
                </div>
            </div>
        </div>
    )
}
