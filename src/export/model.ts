// One report model for the selected place and period, computed from the same engine results as the screens. Word,
// PowerPoint and Excel are generated from this model only, so the numbers in every file equal the numbers on screen.
// Exports are aggregate by default: patients appear as anonymous IDs, or by name when identified display is on.
import { anonId } from '../data/transform'
import { DRUG_GROUPS, evidence, EVIDENCE, REPEAT, repeatSpecies, repeatSlideNote, returnTreatmentSummary, type Engine } from '../engine/engine'
import { dataAudit } from '../engine/audit'
import { dayLabel, mlab, reportingTime } from '../engine/periods'
import type { Band, Period } from '../engine/types'
import { fint, fmt } from '../ui/format'
import { CAUTION, findings, SUSPECTED_DEF, unitRows, usesBs } from '../ui/insights'

const TEST_NAME: Record<string, string> = { rdt: 'RDT', bs: 'Microscopy (B/s)', pcr: 'PCR' }
const testNames = (ms: string[]) => ms.map((m) => TEST_NAME[m] || m).join(' + ')

export interface Cell {
    v: string | number | null
    band?: Band | null
    bold?: boolean
}
export interface TableModel {
    title: string
    head: string[]
    rows: Cell[][]
    note?: string
}
export interface ChartModel {
    title: string
    kind: 'line' | 'bar'
    categories: string[]
    series: { name: string; values: (number | null)[] }[]
    unit: string
    target?: number
}
export interface IndicatorRow {
    unit: string
    indicator: string
    numerator: number
    denominator: number
    multiplier: number
    value: number | null
    band: string
}
export interface SectionModel {
    /** patients named (identified display) rather than anonymous IDs */
    identified?: boolean
    page: string
    title: string
    unit: string
    period: string
    comparison: string | null
    generatedBy: string
    generatedAt: string
    kpis: { label: string; value: string; band: Band; sub: string }[]
    tables: TableModel[]
    charts: ChartModel[]
    findings: { heading: string; items: string[] }[]
    notes: string[]
    indicators: IndicatorRow[]
    mapSvg?: string
}

export const NOTES = [
    'Source: eRegisters (DHIS2), read live and read-only with the user\'s own eRegisters permissions. Data start in July 2026.',
    'A malaria positive is a malaria test (RDT, microscopy or PCR) with a positive result. Tests recorded under the same clinic visit count as one positive visit.',
    `"Positive again": ${SUSPECTED_DEF}. ${CAUTION}`,
    'Each pair uses the immediately previous positive. Early returns may reflect one illness. Slide shares include only people retested and cannot establish treatment failure. Slide coverage includes missing results.',
    'Positivity counts only tests with a result. Tests with no result after 7 days are listed as a data issue, never as negative.',
    'An antimalarial is "recorded" when it is entered on the same clinic visit as the positive test. A record shows what was entered, not that it was taken. Medicine batches are not recorded in eRegisters.',
    'Evidence order of a repeat (for follow-up, not a threshold): 1 slide-confirmed P. falciparum after an ACT; 2 slide-confirmed after an ACT, species not recorded or mixed; 3 slide-confirmed, no ACT recorded at the earlier visit; 4 species other than P. falciparum (more likely relapse or a long-lasting infection); 5 not confirmed by slide (an RDT can stay positive after cure).',
    'Two or more separate visits by one patient on the same day are flagged as possible double entries and never counted as a repeat positive.',
    'Stock: HMIS 105 monthly reports. Facilities that did not report are "not reported", never "in stock". Impossible values (more stock-out days than the month has) are excluded and listed.',
]

/** `label` names patients in the repeat table; anonymous IDs unless identified display is on. */
export function buildReport(eng: Engine, unit: string, per: Period, M: string[], user: string, label: (p: string) => string = anonId): SectionModel {
    const ds = eng.ds
    const name = ds.units[unit]?.name || unit
    const t = eng.testing(unit, per)
    const p = eng.patients(unit, per)
    const s = eng.stock(unit, per)
    const m: SectionModel = {
        page: 'report',
        title: 'MARS — malaria surveillance report',
        unit: name,
        period: per.label,
        comparison: null,
        generatedBy: user,
        generatedAt: reportingTime(new Date()),
        identified: label !== anonId,
        kpis: [
            { label: 'Malaria tests conducted', value: fint(t.tests), band: 'N', sub: `${fmt(t.rdtShare)}% RDT` },
            { label: 'Malaria tests positive', value: fint(t.pos), band: 'N', sub: `${fmt(t.positivity)}% positivity` },
            { label: 'People who tested positive', value: p ? fint(p.positivePatients) : '—', band: 'N', sub: p ? `${fint(p.encounters)} positive visits` : 'patient records not loaded' },
            { label: `Retested (${REPEAT.min}–${REPEAT.max} days)`, value: p ? fint(p.retestedPeople) : '—', band: 'N', sub: p ? `${fint(p.suspectedPatients)} positive again, ${fint(p.retestedNegative)} negative, ${fint(p.retestedNoResult)} no valid result` : '' },
            { label: `Positive again (${REPEAT.min}–${REPEAT.max} days)`, value: p ? fint(p.suspectedPatients) : '—', band: 'N', sub: p ? `${fmt(p.suspectedPct)}% of people positive` : '' },
            { label: 'Positive by slide (B/s) on return', value: p ? fint(p.slidePositive) : '—', band: 'N', sub: p ? `${p.slidePositivePct == null ? '—' : fmt(p.slidePositivePct) + '%'} of ${fint(p.retestedPeople)} people retested · ${p.slidePositiveOfSlidePct == null ? '—' : fmt(p.slidePositiveOfSlidePct) + '%'} of ${fint(p.slideRetested)} retested by slide` : '' },
            { label: 'Positive visits with an antimalarial recorded', value: p?.treatedPct != null ? `${fmt(p.treatedPct)}%` : '—', band: 'N', sub: p ? `AL ${fmt(p.alPct)}%` : '' },
            { label: 'Facilities with AL stock-outs', value: s.reporters.al ? fint(s.out.al) : '—', band: 'N', sub: s.reporters.al ? `of ${fint(s.reporters.al)} with valid AL data` : 'AL stock-out figures unavailable' },
        ],
        tables: [],
        charts: [],
        findings: [{ heading: 'Key findings', items: findings(eng, unit, per, M) }],
        notes: NOTES,
        indicators: [],
    }
    const months = M.filter((x) => per.months.includes(x))
    const mon = months.map((x) => ({ x, t: eng.testing(unit, { id: x, label: x, months: [x] }), p: eng.patients(unit, { id: x, label: x, months: [x] }) }))
    m.tables.push({
        title: `Malaria testing by month — ${name}`,
        head: ['Month', 'Malaria tests conducted', 'RDT', 'Microscopy', 'Malaria tests positive', 'Test positivity rate (%)', 'Positive again', 'Antimalarial recorded %'],
        rows: mon.map((r) => [{ v: mlab(r.x) }, { v: r.t.tests }, { v: r.t.rdt }, { v: r.t.bs }, { v: r.t.pos }, { v: r.t.positivity }, { v: r.p ? r.p.suspectedPatients : null }, { v: r.p?.treatedPct ?? null }]),
    })
    m.charts.push({ title: 'Test positivity rate by month', kind: 'line', categories: mon.map((r) => mlab(r.x)), series: [{ name, values: mon.map((r) => r.t.positivity) }], unit: '%' })
    m.charts.push({ title: 'Malaria tests positive by month', kind: 'bar', categories: mon.map((r) => mlab(r.x)), series: [{ name: 'Positive', values: mon.map((r) => r.t.pos) }], unit: '' })
    const subs = eng.subunits(unit)
    if (subs.length) {
        const rows = unitRows(eng, subs, per)
        m.tables.push({
            title: `By place — ${name}`,
            head: ['Place', 'Malaria tests conducted', 'Malaria tests positive', 'Test positivity rate (%)', 'RDT share %', 'Positive again', 'Antimalarial recorded %', 'Tests with no result after 7 days'],
            rows: rows.map((r) => [{ v: r.name }, { v: r.tests }, { v: r.pos }, { v: r.positivity }, { v: r.rdtShare }, { v: r.suspected }, { v: r.treatedPct }, { v: r.blankOld, band: r.blankOld ? 'B' : null }]),
        })
    }
    if (p) {
        const pairs = eng
            .repeatsIn(unit, per)
            .map((r) => ({ ...r, ev: evidence(r) }))
            .sort((a, b) => a.ev - b.ev || b.second.d.localeCompare(a.second.d))
        m.tables.push({
            title: `Patients positive again within ${REPEAT.min}–${REPEAT.max} days${label === anonId ? ' (anonymous IDs)' : ''}, strongest evidence first`,
            head: ['Evidence', 'Patient', 'Health facility', 'Previous positive', 'Positive again', 'Days apart', 'Test at previous positive', 'Test at repeat', 'Species', 'Microscopy (B/s) client', 'Antimalarial at previous visit', 'Antimalarial at return visit'],
            rows: pairs.map((r) => [{ v: `${r.ev} · ${EVIDENCE[r.ev].short}` }, { v: label(r.p) }, { v: ds.units[r.second.ou]?.name || '' }, { v: dayLabel(r.first.d) }, { v: dayLabel(r.second.d) }, { v: r.gap }, { v: testNames(r.first.methods) }, { v: testNames(r.second.methods) + (repeatSlideNote(r) ? ` (${repeatSlideNote(r)})` : '') }, { v: repeatSpecies(r) || 'not recorded' }, { v: usesBs(r) ? 'Yes' : 'No' }, { v: r.first.antimalarial ? r.first.meds.join(', ') : 'not recorded' }, { v: r.second.antimalarial ? r.second.meds.join(', ') : 'not recorded' }]),
            note: `${CAUTION} Species comes from the return visit when recorded, otherwise the earlier positive. Evidence levels 1–5 are explained in the notes.`,
        })
        if (pairs.length) {
            const rt = returnTreatmentSummary(pairs)
            m.tables.push({
                title: `Antimalarial at the return visit — ${name}`,
                head: ['Recorded at the return visit', 'Repeats', '%'],
                rows: rt.rows.map((r) => [{ v: r.label }, { v: r.n }, { v: r.pct }]),
                note: 'Compared with the previous positive. A missing visit link can hide treatment. A new group includes additions.',
            })
            const short: Record<string, string> = { al: 'AL', dha: 'DHA-PPQ', other: 'Other', none: 'None recorded' }
            m.tables.push({
                title: `Drug at the previous positive and at the return visit — ${name}`,
                head: ['At previous positive / at return visit', ...DRUG_GROUPS.map((g) => short[g.id]), 'Total'],
                rows: DRUG_GROUPS.map((g) => [{ v: short[g.id] }, ...DRUG_GROUPS.map((h) => ({ v: rt.transitions[g.id][h.id] })), { v: DRUG_GROUPS.reduce((a, h) => a + rt.transitions[g.id][h.id], 0) }]),
                note: 'Repeats. Other = any other antimalarial, or both AL and DHA-PPQ. Adding injectable artesunate to AL counts as a new group but stays AL here.',
            })
        }
        const drugs = eng.drugOutcomes(unit, per)
        if (drugs)
            m.tables.push({
                title: `Positive again, by the drug given at the earlier positive — ${name}`,
                head: ['Drug at the earlier positive visit', 'Positive visits (28-day follow-up ended)', `Positive again within ${REPEAT.min}–${REPEAT.max} days`, '%'],
                rows: drugs.rows.map((r) => [{ v: r.label }, { v: r.visits }, { v: r.repeats }, { v: r.pct }]),
                note: `Counted where and when the drug was given.${drugs.pending ? ` ${fint(drugs.pending)} positive visits from the last ${REPEAT.max} days are left out because a repeat could still happen.` : ''} RDTs can stay positive after cure. A higher percentage for one drug calls for review and cannot establish treatment failure.`,
            })
        const mix = eng.medicineMix(unit, per)
        if (mix.length) m.tables.push({ title: 'Antimalarials given', head: ['Medicine', 'Records'], rows: mix.map((x) => [{ v: x.label }, { v: x.n }]) })
    }
    const audit = dataAudit(eng, unit, per)
    if (audit) {
        const found = audit.issues.filter((x) => x.n == null || x.n > 0)
        if (found.length)
            m.tables.push({
                title: `Data audit — ${name}`,
                head: ['Possible entry problem', 'Entries', 'Facilities', 'What is checked', 'Effect on MARS', 'What to do'],
                rows: found.map((x) => [{ v: x.title }, { v: x.n }, { v: x.byFacility.length || null }, { v: x.rule }, { v: x.effect }, { v: x.action }]),
                note: 'Checks on data entry, not on care; each needs confirming at the facility. Facility lists are on the Data audit page.',
            })
    }
    return m
}

/** Cells: numbers with decimals show one decimal; counts show as integers. */
export const fmtCell = (v: Cell['v'], _band?: Band | null): string => (v == null ? '—' : typeof v === 'number' ? (Number.isInteger(v) ? fint(v) : fmt(v)) : v)
export const BAND_HEX: Record<string, string> = { G: '16A116', Y: 'FFF200', R: 'E31A1C', B: '1F78D1', N: 'EEF1F5' }
export const BAND_TEXT = (b?: string | null) => (b === 'G' || b === 'R' || b === 'B' ? 'FFFFFF' : '0B0B0B')
