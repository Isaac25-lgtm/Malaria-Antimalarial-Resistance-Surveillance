// Plain-English findings and comparison rows, computed by the engine. The same sentences appear on screen, in exports and
// as the verified facts Ask MARS may cite. Wording rule: a repeat positive "needs a look"; it never means the medicine failed.
import { evidence, pct, REPEAT, returnTreatmentSummary, slideAtRepeat, slidePositiveAtRepeat, type Engine } from '../engine/engine'
import { mlab } from '../engine/periods'
import type { Period, RepeatPair } from '../engine/types'
import { fint, fmt } from './format'

export const CAUTION = 'Testing positive again means this needs a look, not that the medicine has failed.'
export const SUSPECTED_DEF = `Positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive (exploratory definition, until the programme approves one)`

/** The period of the same length immediately before `per`, if those months are loaded. */
export function previousPeriod(M: string[], per: Period): Period | null {
    const i = M.indexOf(per.months[0])
    const n = per.months.length
    if (i < n) return null
    const months = M.slice(i - n, i)
    return { id: 'prev', label: months.length === 1 ? mlab(months[0]) : `${mlab(months[0])} – ${mlab(months[months.length - 1])}`, months }
}

export interface UnitRow {
    id: string
    name: string
    tests: number | null
    pos: number | null
    positivity: number | null
    rdtShare: number | null
    suspected: number | null
    treatedPct: number | null
    blankOld: number | null
    sameDay: number | null
}

export function unitRows(eng: Engine, ids: string[], per: Period): UnitRow[] {
    return ids.map((id) => {
        const t = eng.testing(id, per)
        const p = eng.patients(id, per)
        return {
            id, name: eng.ds.units[id]?.name || id, tests: t.tests, pos: t.pos, positivity: t.positivity, rdtShare: t.rdtShare,
            suspected: p ? p.suspectedPatients : null, treatedPct: p ? p.treatedPct : null, blankOld: t.blankOld, sameDay: p ? p.sameDay : null,
        }
    })
}

/** Facilities with the most suspected patients in the unit and period. */
export function topFacilities(eng: Engine, uid: string, per: Period, k = 5): { id: string; name: string; n: number }[] {
    const c = new Map<string, Set<string>>()
    for (const r of eng.repeatsIn(uid, per)) c.set(r.second.ou, (c.get(r.second.ou) || new Set()).add(r.p))
    return [...c.entries()].map(([id, s]) => ({ id, name: eng.ds.units[id]?.name || id, n: s.size })).sort((a, b) => b.n - a.n).slice(0, k)
}

export interface RepeatAlert {
    people: number
    pairs: number
    /** repeats with a positive slide at the return visit, any species */
    slideConfirmed: number
    /** of those, P. falciparum or species not recorded (evidence 1–3) */
    slideFalciparum: number
    strongest: number
    /** where the second positives happened, one level below the selected place */
    places: { id: string; name: string; n: number }[]
    coverage: 'all' | 'some' | 'none'
    observed: boolean
    loadedDistricts: number
    districts: number
}

/** The Overview alert: patients positive again in the loaded patient records under `uid`. Wide accounts load patient
 *  records one district at a time, so the alert says how many districts it covers. */
export function repeatAlert(eng: Engine, uid: string, per: Period): RepeatAlert {
    const pairs = eng.repeatsIn(uid, per)
    const subs = eng.ds.units[uid]?.level >= 6 ? [uid] : eng.subunits(uid)
    const home = new Map<string, string>()
    for (const s of subs) for (const f of eng.facilities(s)) home.set(f, s)
    const by = new Map<string, Set<string>>()
    for (const r of pairs) {
        const s = home.get(r.second.ou) || r.second.ou
        by.set(s, (by.get(s) || new Set()).add(r.p))
    }
    const scopeDistricts = new Set(eng.facilities(uid).map((f) => eng.patientScopeOf(f)).filter((d): d is string => !!d))
    const tiers = pairs.map(evidence)
    return {
        people: new Set(pairs.map((r) => r.p)).size,
        pairs: pairs.length,
        slideConfirmed: pairs.filter(slidePositiveAtRepeat).length,
        slideFalciparum: tiers.filter((t) => t <= 3).length,
        strongest: tiers.filter((t) => t === 1).length,
        places: [...by.entries()].map(([id, s]) => ({ id, name: eng.ds.units[id]?.name || id, n: s.size })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
        coverage: eng.patientCoverage(uid),
        observed: eng.observedPatientActivity(uid, per),
        loadedDistricts: [...scopeDistricts].filter((d) => eng.ds.patientDistricts.includes(d)).length,
        districts: scopeDistricts.size,
    }
}

export function findings(eng: Engine, uid: string, per: Period, M: string[]): string[] {
    const place = eng.ds.units[uid]?.name || 'this area'
    const t = eng.testing(uid, per)
    const out: string[] = []
    if (t.tests == null) return [`Malaria testing figures are unavailable for ${place} in ${per.label}.`]
    if (!t.tests) return [`No malaria tests are recorded in eRegisters for ${place} in ${per.label}.`]
    out.push(`${fint(t.tests)} malaria tests were recorded in ${place} in ${per.label}; ${fint(t.pos)} were positive (${fmt(t.positivity)}% of tests with a result).`)
    out.push(`${fmt(t.rdtShare)}% of tests were RDTs and ${fmt(pct(t.bs ?? 0, t.tests))}% were microscopy (B/s).`)
    const prev = previousPeriod(M, per)
    if (prev) {
        const q = eng.testing(uid, prev)
        if (q.positivity != null && t.positivity != null && !per.partial) {
            const d = Math.round((t.positivity - q.positivity) * 10) / 10
            out.push(`Positivity ${d === 0 ? 'was unchanged' : `${d > 0 ? 'rose' : 'fell'} by ${fmt(Math.abs(d))} points`} compared with ${prev.label} (${fmt(q.positivity)}%).`)
        }
    }
    const p = eng.patients(uid, per)
    if (p) {
        out.push(`${fint(p.positivePatients)} people tested positive; ${fint(p.suspectedPatients)} of them (${fmt(p.suspectedPct)}%) tested positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive.`)
        if (p.retestedPeople) out.push(`${fint(p.retestedPeople)} people were tested again ${REPEAT.min}–${REPEAT.max} days after a positive: ${fint(p.suspectedPatients)} were positive again, ${fint(p.retestedNegative)} negative and ${fint(p.retestedNoResult)} had no valid result.`)
        const top = topFacilities(eng, uid, per, 3).filter((f) => f.id !== uid)
        if (top.length && p.suspectedPatients) out.push(`Most of these patients were seen at ${top.map((f) => `${f.name} (${fint(f.n)})`).join(', ')}.`)
        const pairs = eng.repeatsIn(uid, per)
        if (pairs.length) {
            const slide = pairs.filter(slidePositiveAtRepeat).length
            const falc = pairs.filter((r) => evidence(r) <= 3).length
            const taken = pairs.filter(slideAtRepeat).length
            out.push(
                `${fint(slide)} of ${fint(pairs.length)} repeats were confirmed by a positive slide (B/s) at the return visit` +
                    (slide ? `, ${fint(falc)} of them P. falciparum, mixed or species not recorded` : '') +
                    `; a slide was taken at ${fint(taken)} return visits (${fmt(pct(taken, pairs.length))}%).`
            )
        }
        if (p.retestedPeople)
            out.push(
                p.slideRetested
                    ? `Of ${fint(p.retestedPeople)} people retested, ${fint(p.slideRetested)} had a blood slide (B/s) and ${fint(p.slidePositive)} had a positive slide: ${fmt(p.slidePositivePct)}% of people retested and ${fmt(p.slidePositiveOfSlidePct)}% of those retested by slide. This is not a treatment failure rate.`
                    : `Of ${fint(p.retestedPeople)} people retested, none had a blood slide (B/s).`
            )
        if (pairs.length) {
            const r = returnTreatmentSummary(pairs)
            const n = Object.fromEntries(r.rows.map((x) => [x.id, x.n]))
            out.push(
                `At the return visit of the ${fint(r.total)} repeat pairs, ${fint(r.treated)} (${fmt(pct(r.treated, r.total))}%) had a linked antimalarial. Compared with the previous positive, ${fint(n.switched)} switched to a different antimalarial, ${fint(n.added)} kept the same one with another added, ${fint(n.same)} had the same one and ${fint(n.firstNone)} had none linked before. ${fint(n.none)} had none linked at return.`
            )
        }
        const drugs = eng.drugOutcomes(uid, per)
        const said = drugs?.rows.filter((r) => (r.id === 'al' || r.id === 'dha') && r.visits > 0) || []
        if (said.length)
            out.push(
                `Counting by the place and month of the earlier positive visit, among visits with 28 days of follow-up, ${said
                    .map((r) => `${fint(r.repeats)} of ${fint(r.visits)} given ${r.id === 'al' ? 'AL' : 'DHA-PPQ'} (${fmt(r.pct)}%)`)
                    .join(' and ')} were followed by another positive within ${REPEAT.min}–${REPEAT.max} days.`
            )
        if (p.treatedPct != null) out.push(`An antimalarial was recorded for ${fmt(p.treatedPct)}% of positive visits; artemether/lumefantrine for ${fmt(p.alPct)}%.`)
        if (p.sameDay) out.push(`${fint(p.sameDay)} same-day repeat visits are flagged as possible double entries.`)
    } else {
        out.push(`Open a district to see patient-level findings (repeat positives, treatment and patient journeys).`)
    }
    if (t.blankOld) out.push(`${fint(t.blankOld)} malaria tests still have no result recorded more than 7 days later.`)
    const s = eng.stock(uid, per)
    if (s.reporters.al) out.push(`${fint(s.out.al)} of ${fint(s.reporters.al)} facilities with valid AL stock-out data reported artemether/lumefantrine stock-out days.`)
    if (s.reporters.rdt) out.push(`${fint(s.out.rdt)} of ${fint(s.reporters.rdt)} facilities with valid RDT stock-out data reported RDT stock-out days.`)
    return out
}

/** Line-list filter by the test that confirmed each positive (agreed 3 Dec 2026: microscopy clients are of most interest,
 *  because an RDT can stay positive after cure). */
export type TestFilter = 'all' | 'bs' | 'bsRepeat' | 'rdt'
export const TEST_FILTERS: { id: TestFilter; label: string }[] = [
    { id: 'all', label: 'All clients' },
    { id: 'bs', label: 'Microscopy (B/s) clients' },
    { id: 'bsRepeat', label: 'B/s at the repeat visit' },
    { id: 'rdt', label: 'RDT only' },
]
type PairLike = Pick<RepeatPair, 'first' | 'second'>
export const usesBs = (r: PairLike) => r.first.methods.includes('bs') || slidePositiveAtRepeat(r)
export function matchesTest(r: PairLike, f: TestFilter): boolean {
    if (f === 'bs') return usesBs(r)
    if (f === 'bsRepeat') return slidePositiveAtRepeat(r)
    if (f === 'rdt') return [...r.first.allMethods, ...r.second.allMethods].every((m) => m === 'rdt')
    return true
}
/** Number of distinct clients (people) matching each filter. */
export function testFilterCounts(pairs: (PairLike & { p: string })[]): Record<TestFilter, number> {
    const out = {} as Record<TestFilter, number>
    for (const f of TEST_FILTERS) out[f.id] = new Set(pairs.filter((r) => matchesTest(r, f.id)).map((r) => r.p)).size
    return out
}
