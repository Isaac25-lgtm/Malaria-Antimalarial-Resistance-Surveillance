// MARS calculation engine: pure functions over the loaded dataset. Every screen, map, export and Ask MARS answer uses it,
// so they cannot disagree. Rules (agreed 2 Dec 2026):
//  - a malaria positive needs a malaria test type AND a positive result (see config/eregisters.ts classifyResult);
//  - tests recorded under the same clinic visit (RDT and slide together) are ONE encounter;
//  - "suspected" = positive again 1–28 days after the previous positive encounter (exploratory, not an approved method;
//    widened from 7–28 days to 3–28 by the owner on 11 Dec 2026, and to every return from the next day, 1–28, on 15 Dec 2026);
//    a repeat is counted where and when the second positive happened;
//  - two or more separate visits with malaria tests by one patient on the same day are a data issue, never a repeat;
//  - positivity = positive / (positive + negative); blank results are not counted as negative;
//  - a blank result older than 7 days is a data issue; newer blanks may still be awaiting entry;
//  - treated = an antimalarial recorded on the same clinic visit as the positive test; "not recorded" is never "not treated".
import { isAL, medicineGroup } from '../config/eregisters'
import { daysBetween, monthOf } from './periods'
import type { Dataset, Encounter, Med, Period, RepeatPair, SameDayIssue, StockKey, Test } from './types'

export const REPEAT = { min: 1, max: 28 } as const
export const BLANK_GRACE_DAYS = 7
export const r1 = (v: number): number => Math.round(v * 10 + (v >= 0 ? 1e-9 : -1e-9)) / 10
export const pct = (a: number, b: number): number | null => (b > 0 ? r1((100 * a) / b) : null)

export type TestSummary = { [K in keyof Tally]: number | null } & {
    positivity: number | null
    rdtShare: number | null
    /** where the figures come from: patient records (live), server counts (as of the last eRegisters analytics run), or both */
    source: 'records' | 'server' | 'mixed' | 'none'
}

export interface PatientSummary {
    positivePatients: number
    encounters: number
    suspectedPatients: number
    suspectedPairs: number
    suspectedPct: number | null
    treated: number
    treatedPct: number | null
    al: number
    alPct: number | null
    sameDay: number
    multiFacility: number
    /** people tested again 1–28 days after a positive, whatever the result (counted where and when the retest happened) */
    retestedPeople: number
    /** retest visits (a person can be retested more than once) */
    retestVisits: number
    /** retested people with no positive retest and at least one negative retest */
    retestedNegative: number
    /** retested people whose retests have no valid result (no positive, no negative) */
    retestedNoResult: number
    /** retested people with a blood slide (B/s) at one or more of their retests */
    slideRetested: number
    /** retested people with a positive blood slide at one or more of their retests */
    slidePositive: number
    /** slidePositive ÷ retestedPeople × 100 */
    slidePositivePct: number | null
    /** slidePositive ÷ slideRetested × 100 */
    slidePositiveOfSlidePct: number | null
}

/**
 * A retest (owner, 10 Dec 2026): a later clinic visit with any malaria test, 1–28 days after the person's most recent
 * earlier positive. A positive retest is exactly the second half of a "positive again" pair, so retested people =
 * positive again + negative + no valid result. Counted where and when the retest happened, like "positive again".
 */
export interface Retest {
    p: string
    ou: string
    d: string
    gap: number
    result: 'pos' | 'neg' | 'none'
    /** a blood slide (B/s) was taken at this retest visit, whatever its result */
    slide: boolean
    /** the slide at this retest visit was positive */
    slidePos: boolean
    /** the earlier positive this retest follows (the "first encounter" for the dose check) */
    from: Encounter
}

type Tally = { tests: number; rdt: number; bs: number; pcr: number; pos: number; neg: number; posRdt: number; posBs: number; negRdt: number; negBs: number; ind: number; blank: number; blankOld: number; unmapped: number }
const zero = (): Tally => ({ tests: 0, rdt: 0, bs: 0, pcr: 0, pos: 0, neg: 0, posRdt: 0, posBs: 0, negRdt: 0, negBs: 0, ind: 0, blank: 0, blankOld: 0, unmapped: 0 })

export const visitKey = (parent: string | null | undefined, event: string) => parent?.trim() || 'test:' + event

// ---------- the drug given at a positive visit (agreed 4 Dec 2026) ----------
// AL and DHA-PPQ are tracked separately. A visit with both, or with any other antimalarial only, is "other".
export type DrugGroup = 'al' | 'dha' | 'other' | 'none'
export const DRUG_GROUPS: { id: DrugGroup; label: string }[] = [
    { id: 'al', label: 'Artemether/lumefantrine (AL)' },
    { id: 'dha', label: 'Dihydroartemisinin/piperaquine (DHA-PPQ)' },
    { id: 'other', label: 'Other antimalarial, or more than one ACT' },
    { id: 'none', label: 'No antimalarial recorded' },
]
const AL_GROUP = 'Artemether/lumefantrine (AL)'
const DHA_GROUP = 'Dihydroartemisinin/piperaquine (DHA-PPQ)'
const ACT_GROUPS = new Set([AL_GROUP, DHA_GROUP, 'Other ACTs'])
export function drugGroup(e: Pick<Encounter, 'meds'>): DrugGroup {
    const al = e.meds.includes(AL_GROUP)
    const dha = e.meds.includes(DHA_GROUP)
    if (al && !dha) return 'al'
    if (dha && !al) return 'dha'
    return e.meds.length ? 'other' : 'none'
}
export const hadACT = (e: Pick<Encounter, 'meds'>): boolean => e.meds.some((m) => ACT_GROUPS.has(m))

// ---------- how strong the evidence behind a repeat positive is (ordering only, no threshold) ----------
// A slide (microscopy) shows live parasites; an HRP2 RDT can stay positive for weeks after cure. Species other than
// P. falciparum point to relapse (vivax, ovale) or a long-lasting infection (malariae) more than to treatment failure.
export type Evidence = 1 | 2 | 3 | 4 | 5
export const EVIDENCE: Record<Evidence, { short: string; label: string }> = {
    1: { short: 'Strongest', label: 'Slide-confirmed P. falciparum after an ACT' },
    2: { short: 'Strong', label: 'Slide-confirmed after an ACT (species not recorded or mixed)' },
    3: { short: 'Slide, no ACT', label: 'Slide-confirmed, but no ACT recorded at the earlier visit' },
    4: { short: 'Other species', label: 'Not P. falciparum: more likely a relapse or long-lasting infection than treatment failure' },
    5: { short: 'Not slide-confirmed', label: 'No positive microscopy result at the return visit (including RDT or PCR positives)' },
}
/** The species recorded for a repeat: at the repeat visit, otherwise at the earlier one. */
export const repeatSpecies = (r: Pick<RepeatPair, 'first' | 'second'>): string | undefined => r.second.species || r.first.species
export const isOtherSpecies = (sp: string | undefined): boolean => !!sp && !/falciparum|mixed/i.test(sp)
export function evidence(r: Pick<RepeatPair, 'first' | 'second'>): Evidence {
    const sp = repeatSpecies(r)
    if (isOtherSpecies(sp)) return 4
    if (!slidePositiveAtRepeat(r)) return 5
    if (!hadACT(r.first)) return 3
    return sp && /falciparum/i.test(sp) && !/mixed/i.test(sp) ? 1 : 2
}
/** A positive slide at the repeat visit, any species. */
export const slidePositiveAtRepeat = (r: Pick<RepeatPair, 'second'>): boolean => r.second.methods.includes('bs')
/** A slide was taken at the repeat visit (positive or not). */
export const slideAtRepeat = (r: Pick<RepeatPair, 'second'>): boolean => r.second.allMethods.includes('bs')

export function repeatSlideNote(r: Pick<RepeatPair, 'second'>): string {
    if (!slideAtRepeat(r) || slidePositiveAtRepeat(r)) return ''
    return r.second.negativeSlide ? 'slide negative' : 'slide taken without a recorded positive result'
}

export interface DrugOutcome {
    id: DrugGroup
    label: string
    /** positive visits with this drug whose 28-day follow-up has ended */
    visits: number
    /** of those, visits followed by another positive 1–28 days later */
    repeats: number
    pct: number | null
}

// The earliest positive test determines the encounter's date and facility everywhere.
function positiveEncounter(key: string, positives: Test[], allMethods: Set<Test['m']>, negativeSlide: boolean, medicines: Med[]): Encounter {
    positives.sort((a, b) => a.d.localeCompare(b.d))
    const first = positives[0]
    return {
        key, p: first.p, ou: first.ou, d: first.d, v: first.v,
        methods: [...new Set(positives.map((t) => t.m))],
        allMethods: [...allMethods], negativeSlide,
        species: positives.find((t) => t.sp)?.sp,
        antimalarial: medicines.length > 0,
        al: medicines.some((m) => isAL(m.code)),
        meds: [...new Set(medicines.map((m) => medicineGroup(m.code)))],
    }
}

type RetestFigures = 'retestedPeople' | 'retestVisits' | 'retestedNegative' | 'retestedNoResult' | 'slideRetested' | 'slidePositive' | 'slidePositivePct' | 'slidePositiveOfSlidePct'
/**
 * Retested people split by their best retest result: positive, else negative, else no valid result. Slide figures
 * (programme feedback, 15 Dec 2026) count people too: retested with a blood slide at any retest, and positive by slide
 * at any retest, as shares of all people retested and of those retested by slide.
 */
export function retestSummary(rs: Retest[]): Pick<PatientSummary, RetestFigures> {
    const best = new Map<string, 'pos' | 'neg' | 'none'>()
    const slide = new Set<string>()
    const slidePos = new Set<string>()
    for (const r of rs) {
        const b = best.get(r.p)
        if (r.result === 'pos' || !b || (b === 'none' && r.result === 'neg')) best.set(r.p, b === 'pos' ? 'pos' : r.result)
        if (r.slide) slide.add(r.p)
        if (r.slidePos) slidePos.add(r.p)
    }
    const vals = [...best.values()]
    return {
        retestedPeople: best.size, retestVisits: rs.length, retestedNegative: vals.filter((v) => v === 'neg').length, retestedNoResult: vals.filter((v) => v === 'none').length,
        slideRetested: slide.size, slidePositive: slidePos.size, slidePositivePct: pct(slidePos.size, best.size), slidePositiveOfSlidePct: pct(slidePos.size, slide.size),
    }
}

// ---------- the antimalarial recorded at the return visit (programme feedback, 15 Dec 2026) ----------
// For each "positive again" pair, compare the medicine groups linked to the return visit with those linked to the
// previous positive visit. "Switched": nothing in common with before; "added": something from before kept and another
// group added (Codex Round 7: additions are not switches); "same": only groups from before. A missing link is "none
// linked", never "not treated".
export type ReturnTreatment = 'switched' | 'added' | 'same' | 'firstNone' | 'none'
export const RETURN_TREATMENT: { id: ReturnTreatment; label: string }[] = [
    { id: 'switched', label: 'Switched to a different antimalarial' },
    { id: 'added', label: 'Same antimalarial, with another added' },
    { id: 'same', label: 'Same antimalarial as before' },
    { id: 'firstNone', label: 'Antimalarial given; none linked to the previous positive' },
    { id: 'none', label: 'No antimalarial linked to the return visit' },
]
export function returnTreatment(r: Pick<RepeatPair, 'first' | 'second'>): ReturnTreatment {
    if (!r.second.antimalarial) return 'none'
    if (!r.first.antimalarial) return 'firstNone'
    if (r.second.meds.every((m) => r.first.meds.includes(m))) return 'same'
    return r.second.meds.some((m) => r.first.meds.includes(m)) ? 'added' : 'switched'
}
export interface ReturnTreatmentSummary {
    /** repeat pairs */
    total: number
    /** pairs with an antimalarial recorded at the return visit */
    treated: number
    rows: { id: ReturnTreatment; label: string; n: number; pct: number | null }[]
    /** drug group at the earlier positive -> drug group at the return visit -> pairs */
    transitions: Record<DrugGroup, Record<DrugGroup, number>>
}
export function returnTreatmentSummary(pairs: Pick<RepeatPair, 'first' | 'second'>[]): ReturnTreatmentSummary {
    const rows = RETURN_TREATMENT.map(({ id, label }) => ({ id, label, n: pairs.filter((r) => returnTreatment(r) === id).length, pct: null as number | null }))
    for (const r of rows) r.pct = pct(r.n, pairs.length)
    const ids = DRUG_GROUPS.map((g) => g.id)
    const transitions = Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.map((b) => [b, 0]))])) as ReturnTreatmentSummary['transitions']
    for (const r of pairs) transitions[drugGroup(r.first)][drugGroup(r.second)]++
    return { total: pairs.length, treated: pairs.filter((r) => r.second.antimalarial).length, rows, transitions }
}

// Buckets contain source positions. Preserve the original order and always return a fresh array
// because consumers sort the result in place. Same-day issues can belong to several facilities.
class FacilityMonthIndex<T> {
    private buckets = new Map<string, number[]>()
    constructor(private rows: T[]) {}
    add(f: string, month: string, index: number) {
        const key = f + '|' + month
        const bucket = this.buckets.get(key)
        if (bucket) bucket.push(index)
        else this.buckets.set(key, [index])
    }
    select(facilities: string[], months: string[]): T[] {
        const positions = new Set<number>()
        for (const f of facilities) for (const m of months) {
            for (const i of this.buckets.get(f + '|' + m) || []) positions.add(i)
        }
        return [...positions].sort((a, b) => a - b).map(i => this.rows[i])
    }
}

export class Engine {
    readonly ds: Dataset
    readonly encounters: Encounter[] = []
    readonly repeats: RepeatPair[] = []
    readonly sameDay: SameDayIssue[] = []
    readonly retests: Retest[] = []
    /** facility -> month -> tally, from patient records */
    private tally = new Map<string, Map<string, Tally>>()
    private patientFac = new Set<string>()
    private leafCache = new Map<string, string[]>()
    /** person -> facilities where they had malaria tests, with the month of each */
    private personFacs = new Map<string, { ou: string; m: string }[]>()
    private encountersByMonth = new FacilityMonthIndex(this.encounters)
    private repeatsByMonth = new FacilityMonthIndex(this.repeats)
    private issuesByMonth = new FacilityMonthIndex(this.sameDay)
    private retestsByMonth = new FacilityMonthIndex(this.retests)
    private medsByMonth: FacilityMonthIndex<Med>
    private multiByFacility = new Map<string, Set<string>>()
    readonly medsByVisit = new Map<string, Med[]>()
    /** keys of positive encounters followed by another positive 1–28 days later */
    private followed = new Set<string>()

    constructor(ds: Dataset) {
        this.ds = ds
        this.medsByMonth = new FacilityMonthIndex(ds.meds)
        for (const id of ds.patientDistricts) for (const f of this.facilities(id)) this.patientFac.add(f)
        this.index()
    }

    // ---------- hierarchy ----------
    private ancestorAt(id: string, level: number): string | null {
        let u = this.ds.units[id]
        while (u && u.level > level) u = this.ds.units[u.parent || '']
        return u && u.level === level ? u.id : null
    }
    districtOf = (id: string): string | null => (this.ds.units[id]?.level === 3 ? id : this.ancestorAt(id, 3))
    patientScopeOf = (id: string): string | null => {
        const district = this.districtOf(id)
        if (district) return district
        let u = this.ds.units[id]
        while (u) {
            if (this.ds.patientRoots?.includes(u.id)) return u.id
            u = this.ds.units[u.parent || '']
        }
        return null
    }
    /** health facilities under a unit (the unit itself if it is a facility) */
    facilities = (uid: string): string[] => {
        const hit = this.leafCache.get(uid)
        if (hit) return hit
        const u = this.ds.units[uid]
        const out = !u ? [] : u.level >= 6 ? [uid] : u.children.flatMap(this.facilities)
        this.leafCache.set(uid, out)
        return out
    }
    /** the units one level down that a person would compare: regions → districts → sub-counties → facilities */
    subunits = (uid: string): string[] => {
        const u = this.ds.units[uid]
        if (!u) return []
        if (u.level === 3 || u.level === 4) {
            const subs = u.children.flatMap((c) => (this.ds.units[c]?.level === 4 ? this.ds.units[c].children : [c])).filter((c) => this.ds.units[c])
            return subs.length ? subs : this.facilities(uid)
        }
        return u.children.filter((c) => this.ds.units[c])
    }
    /** 'all' when every facility under the unit has patient records loaded, 'some' or 'none' */
    patientCoverage = (uid: string): 'all' | 'some' | 'none' => {
        const fs = this.facilities(uid)
        const n = fs.filter((f) => this.patientFac.has(f)).length
        return !fs.length || n === 0 ? 'none' : n === fs.length ? 'all' : 'some'
    }
    hasPatientData = (f: string): boolean => this.patientFac.has(f)

    // ---------- indexing of patient records ----------
    private index(): void {
        const { tests, meds, today } = this.ds
        meds.forEach((m, i) => {
            this.medsByMonth.add(m.ou, monthOf(m.d), i)
            if (m.v) this.medsByVisit.set(m.v, [...(this.medsByVisit.get(m.v) || []), m])
        })
        const byEnc = new Map<string, Test[]>()
        const negativeSlides = new Set<string>()
        const methodsByVisit = new Map<string, Set<Test['m']>>()
        const byPersonDay = new Map<string, Set<string>>()
        const dayFacs = new Map<string, Set<string>>()
        /** every visit with a malaria test: earliest test date and its facility, and whether any result was +/- */
        const allVisits = new Map<string, { p: string; ou: string; d: string; pos: boolean; neg: boolean }>()
        for (const t of tests) {
            const mo = monthOf(t.d)
            let fm = this.tally.get(t.ou)
            if (!fm) this.tally.set(t.ou, (fm = new Map()))
            let x = fm.get(mo)
            if (!x) fm.set(mo, (x = zero()))
            x.tests++
            x[t.m]++
            if (t.r === 'pos') {
                x.pos++
                if (t.m === 'rdt') x.posRdt++
                if (t.m === 'bs') x.posBs++
            } else if (t.r === 'neg') {
                x.neg++
                if (t.m === 'rdt') x.negRdt++
                if (t.m === 'bs') x.negBs++
            }
            else if (t.r === 'ind') x.ind++
            else if (t.r === 'nr') {
                x.blank++
                if (daysBetween(t.d, today) > BLANK_GRACE_DAYS) x.blankOld++
            } else x.unmapped++
            const visit = visitKey(t.v, t.id)
            const pd = t.p + '|' + t.d
            byPersonDay.set(pd, (byPersonDay.get(pd) || new Set()).add(visit))
            dayFacs.set(pd, (dayFacs.get(pd) || new Set()).add(t.ou))
            const places = this.personFacs.get(t.p)
            if (places) places.push({ ou: t.ou, m: mo })
            else this.personFacs.set(t.p, [{ ou: t.ou, m: mo }])
            const k = t.p + '|' + visit
            const vis = allVisits.get(k)
            if (!vis) allVisits.set(k, { p: t.p, ou: t.ou, d: t.d, pos: t.r === 'pos', neg: t.r === 'neg' })
            else {
                if (t.d < vis.d) (vis.d = t.d), (vis.ou = t.ou)
                vis.pos ||= t.r === 'pos'
                vis.neg ||= t.r === 'neg'
            }
            if (t.m === 'bs' && t.r === 'neg') negativeSlides.add(k)
            const methods = methodsByVisit.get(k) || new Set<Test['m']>()
            methodsByVisit.set(k, methods.add(t.m))
            if (t.r !== 'pos') continue
            const group = byEnc.get(k)
            if (group) group.push(t)
            else byEnc.set(k, [t])
        }
        for (const [person, visits] of this.personFacs) {
            const facilities = new Set(visits.map(v => v.ou))
            if (facilities.size <= 1) {
                this.personFacs.delete(person)
                continue
            }
            for (const facility of facilities) {
                const people = this.multiByFacility.get(facility) || new Set<string>()
                people.add(person)
                this.multiByFacility.set(facility, people)
            }
        }
        for (const [k, ts] of byEnc) {
            const parent = ts[0].v
            const encounter = positiveEncounter(k, ts, methodsByVisit.get(k)!, negativeSlides.has(k), parent ? this.medsByVisit.get(parent) || [] : [])
            this.encountersByMonth.add(encounter.ou, monthOf(encounter.d), this.encounters.length)
            this.encounters.push(encounter)
        }
        const byPerson = new Map<string, Encounter[]>()
        for (const e of this.encounters) {
            const encounters = byPerson.get(e.p)
            if (encounters) encounters.push(e)
            else byPerson.set(e.p, [e])
        }
        for (const [p, es] of byPerson) {
            es.sort((a, b) => a.d.localeCompare(b.d) || a.key.localeCompare(b.key))
            for (let i = 1; i < es.length; i++) {
                const gap = daysBetween(es[i - 1].d, es[i].d)
                if (gap >= REPEAT.min && gap <= REPEAT.max) {
                    this.repeatsByMonth.add(es[i].ou, monthOf(es[i].d), this.repeats.length)
                    this.repeats.push({ p, first: es[i - 1], second: es[i], gap })
                    this.followed.add(es[i - 1].key)
                    this.addRetest({ p, ou: es[i].ou, d: es[i].d, gap, result: 'pos', slide: es[i].allMethods.includes('bs'), slidePos: es[i].methods.includes('bs'), from: es[i - 1] })
                }
            }
        }
        // retests that were not positive: gap from the latest positive on or before the visit day
        for (const [k, vis] of allVisits) {
            if (vis.pos) continue
            const es = byPerson.get(vis.p)
            if (!es) continue
            let last: Encounter | null = null
            for (const e of es) if (e.d <= vis.d) last = e
            if (!last) continue
            const gap = daysBetween(last.d, vis.d)
            if (gap >= REPEAT.min && gap <= REPEAT.max)
                this.addRetest({ p: vis.p, ou: vis.ou, d: vis.d, gap, result: vis.neg ? 'neg' : 'none', slide: !!methodsByVisit.get(k)?.has('bs'), slidePos: false, from: last })
        }
        for (const [pd, visits] of byPersonDay) {
            if (visits.size < 2) continue
            const [p, d] = pd.split('|')
            const facs = [...(dayFacs.get(pd) || [])]
            for (const f of facs) this.issuesByMonth.add(f, monthOf(d), this.sameDay.length)
            this.sameDay.push({ p, d, ou: facs[0], facilities: facs, visits: visits.size, visitKeys: [...visits] })
        }
    }

    // ---------- testing ----------
    testing(uid: string, per: Period): TestSummary {
        const x = zero()
        let fromRecords = 0
        let fromServer = 0
        const c = this.ds.counts
        const fs = this.facilities(uid)
        const allRecords = fs.length > 0 && fs.every((f) => this.patientFac.has(f))
        const match = ['tests', 'rdt', 'bs', 'pcr', 'pos', 'neg', 'posRdt', 'negRdt', 'posBs', 'negBs'] as const
        for (const f of fs) {
            if (this.patientFac.has(f)) {
                const fm = this.tally.get(f)
                for (const m of per.months) {
                    const t = fm?.get(m)
                    if (t) for (const k of Object.keys(x) as (keyof Tally)[]) x[k] += t[k]
                    if (t || c.visits[f]?.[m]) fromRecords++
                }
            } else {
                for (const m of per.months) {
                    if (c.tests[f]?.[m] != null || c.visits[f]?.[m]) fromServer++
                    for (const key of match) x[key] += c[key]?.[f]?.[m] ?? 0
                }
            }
        }
        const available = (fromRecords > 0 || fromServer > 0) && (!this.ds.countsFailed || allRecords)
        const count = (key: keyof Tally, known = true) => available && known ? x[key] : null
        return {
            tests: count('tests'), rdt: count('rdt'), bs: count('bs'), pcr: count('pcr', allRecords || !!c.pcr),
            pos: count('pos'), neg: count('neg'),
            posRdt: count('posRdt', allRecords || !!c.posRdt), negRdt: count('negRdt', allRecords || !!c.negRdt),
            posBs: count('posBs', allRecords || !!c.posBs), negBs: count('negBs', allRecords || !!c.negBs),
            ind: count('ind', allRecords), blank: count('blank', allRecords), blankOld: count('blankOld', allRecords), unmapped: count('unmapped', allRecords),
            positivity: available ? pct(x.pos, x.pos + x.neg) : null,
            rdtShare: available ? pct(x.rdt, x.tests) : null,
            source: !available ? 'none' : fromRecords && fromServer ? 'mixed' : fromRecords ? 'records' : 'server',
        }
    }

    // ---------- patients (patient records only) ----------
    encountersIn(uid: string, per: Period): Encounter[] {
        return this.encountersByMonth.select(this.facilities(uid), per.months)
    }
    private addRetest(r: Retest) {
        this.retestsByMonth.add(r.ou, monthOf(r.d), this.retests.length)
        this.retests.push(r)
    }
    retestsIn(uid: string, per: Period): Retest[] {
        return this.retestsByMonth.select(this.facilities(uid), per.months)
    }
    repeatsIn(uid: string, per: Period): RepeatPair[] {
        return this.repeatsByMonth.select(this.facilities(uid), per.months)
    }
    sameDayIn(uid: string, per: Period): SameDayIssue[] {
        return this.issuesByMonth.select(this.facilities(uid), per.months)
    }
    multiFacilityPeople(uid: string, per: Period): number {
        const scope = new Set(this.facilities(uid))
        const candidates = new Set<string>()
        for (const f of scope) for (const person of this.multiByFacility.get(f) || []) candidates.add(person)
        const months = new Set(per.months)
        let n = 0
        for (const person of candidates) {
            const visited = new Set(this.personFacs.get(person)!.filter(v => months.has(v.m)).map(v => v.ou))
            if (visited.size > 1 && [...visited].some(f => scope.has(f))) n++
        }
        return n
    }
    observedPatientActivity(uid: string, per: Period): boolean {
        return this.facilities(uid).some(f => this.hasPatientData(f) &&
            per.months.some(m => this.tally.get(f)?.has(m) || this.ds.counts.visits[f]?.[m]))
    }
    repeatPeople(uid: string, per: Period): number | null {
        if (this.patientCoverage(uid) !== 'all' || !this.observedPatientActivity(uid, per)) return null
        return new Set(this.repeatsIn(uid, per).map(r => r.p)).size
    }
    patients(uid: string, per: Period): PatientSummary | null {
        if (this.patientCoverage(uid) !== 'all' || !this.observedPatientActivity(uid, per)) return null
        const enc = this.encountersIn(uid, per)
        const people = new Set(enc.map((e) => e.p))
        const rep = this.repeatsIn(uid, per)
        const repPeople = new Set(rep.map((r) => r.p))
        const treated = enc.filter((e) => e.antimalarial).length
        const al = enc.filter((e) => e.al).length
        return {
            positivePatients: people.size,
            encounters: enc.length,
            suspectedPatients: repPeople.size,
            suspectedPairs: rep.length,
            suspectedPct: pct(repPeople.size, people.size),
            treated,
            treatedPct: pct(treated, enc.length),
            al,
            alPct: pct(al, enc.length),
            sameDay: this.sameDayIn(uid, per).length,
            multiFacility: this.multiFacilityPeople(uid, per),
            ...retestSummary(this.retestsIn(uid, per)),
        }
    }

    /**
     * Repeats by the drug given at the earlier positive. Counted where and when the drug was given (the earlier visit),
     * unlike "positive again", which is counted at the second positive. Visits less than 28 days before the load date are
     * left out of both counts, because a repeat could still happen. Null without full patient coverage.
     */
    drugOutcomes(uid: string, per: Period): { rows: DrugOutcome[]; pending: number } | null {
        if (this.patientCoverage(uid) !== 'all') return null
        const rows = DRUG_GROUPS.map(({ id, label }) => ({ id, label, visits: 0, repeats: 0, pct: null as number | null }))
        const at = new Map(rows.map((r) => [r.id, r]))
        let pending = 0
        for (const e of this.encountersIn(uid, per)) {
            if (daysBetween(e.d, this.ds.today) < REPEAT.max) {
                pending++
                continue
            }
            const row = at.get(drugGroup(e))!
            row.visits++
            if (this.followed.has(e.key)) row.repeats++
        }
        for (const r of rows) r.pct = pct(r.repeats, r.visits)
        return { rows, pending }
    }

    // ---------- facility status: is the facility using eRegisters that month? ----------
    status(f: string, m: string): 'active' | 'no-tests' | 'none' {
        const tests = this.patientFac.has(f) ? this.tally.get(f)?.get(m)?.tests || 0 : this.ds.counts.tests[f]?.[m] || 0
        const visits = this.ds.counts.visits[f]?.[m] || 0
        if (tests > 0) return 'active'
        return visits > 0 ? 'no-tests' : 'none'
    }
    activeFacilities(uid: string, m: string): number {
        return this.facilities(uid).filter((f) => this.status(f, m) !== 'none').length
    }

    // ---------- treatment and stock ----------
    medsIn(uid: string, per: Period): Med[] {
        return this.medsByMonth.select(this.facilities(uid), per.months)
    }
    medicineMix(uid: string, per: Period): { label: string; n: number }[] {
        const c = new Map<string, number>()
        for (const m of this.medsIn(uid, per)) c.set(medicineGroup(m.code), (c.get(medicineGroup(m.code)) || 0) + 1)
        return [...c.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n)
    }
    /** records where less was given than prescribed (only where both quantities are recorded) */
    underDispensed(uid: string, per: Period): { both: number; less: number; all: number } {
        const ms = this.medsIn(uid, per)
        const both = ms.filter((m) => m.qty != null && m.qtyRx != null)
        return { both: both.length, less: both.filter((m) => (m.qty as number) < (m.qtyRx as number)).length, all: ms.length }
    }
    stock(uid: string, per: Period) {
        const fs = this.facilities(uid)
        const out = { al: 0, art: 0, rdt: 0 }
        const daysOut = { al: 0, art: 0, rdt: 0 }
        const reporters = { al: 0, art: 0, rdt: 0 }
        let reporting = 0
        for (const f of fs) {
            let rep = false
            const hit = { al: false, art: false, rdt: false }
            const valid = { al: false, art: false, rdt: false }
            for (const m of per.months) {
                const v = this.ds.stock[f]?.[m]
                if (!v) continue
                rep = true
                for (const k of ['al', 'art', 'rdt'] as const) {
                    const d = v[`${k}_out` as StockKey]
                    if (d == null) continue
                    valid[k] = true
                    if (d > 0) {
                        hit[k] = true
                        daysOut[k] += d
                    }
                }
            }
            if (rep) reporting++
            for (const k of ['al', 'art', 'rdt'] as const) {
                if (valid[k]) reporters[k]++
                if (hit[k]) out[k]++
            }
        }
        return { reporting, reporters, facilities: fs.length, out, daysOut }
    }
}
