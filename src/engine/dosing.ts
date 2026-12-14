// Compare the recorded course at the positive visit preceding the selected retest against the
// configured programme bands. Round 5 found the DHA-PPQ table differs from the published UCG 2023; the lower of the two
// is used (owner, 11 Dec 2026).
// Clinical and local product-unit reconciliation is tracked in docs/AUDIT_REPORT.md.
// Courses use mg of artemether (AL), dihydroartemisinin (DHA-PPQ), or artesunate (ASAQ and PA).
//
// A course is assessed only when the record is unambiguous:
//  - every antimalarial on the visit is an oral ACT tablet or sachet listed in DOSE_PRODUCTS, all of one drug;
//  - the quantity is in tablets: dose × times a day × days equals the quantity prescribed or given (held for 99.6% of
//    live Pader records, 4 Dec 2026);
//  - a weight between 2 and 150 kg is recorded on the visit. Without a weight, AL alone is checked against age, allowing
//    one weight band lower than the age suggests (many children are light for their age), so only clear under-dosing
//    counts. Only the AL comparison permits the programme age fallback.
// The course compared is the quantity given, or the quantity prescribed when nothing was entered as given.
// A quantity given of 0 means nothing was dispensed (for example a stock-out). That is not a dose, so it is never
// counted as under-dosing: the record is left out, and a visit where nothing was dispensed is not assessed.
import type { Engine, Retest } from './engine'
import type { Period } from './types'

export type DoseDrug = 'AL' | 'DHA-PPQ' | 'ASAQ' | 'PA'
export const DOSE_DRUG_NAMES: Record<DoseDrug, string> = { AL: 'artemether/lumefantrine', 'DHA-PPQ': 'dihydroartemisinin/piperaquine', ASAQ: 'artesunate/amodiaquine', PA: 'pyronaridine/artesunate' }
const PART: Record<DoseDrug, string> = { AL: 'artemether', 'DHA-PPQ': 'dihydroartemisinin', ASAQ: 'artesunate', PA: 'artesunate' }

/** mg of the artemisinin part per tablet or sachet, by eRegisters product code. */
export const DOSE_PRODUCTS: Record<string, { drug: DoseDrug; mg: number }> = {
    M04A03501A730E: { drug: 'AL', mg: 20 }, // 20/120 tablet
    M04A03501A731E: { drug: 'AL', mg: 20 }, // 20/120 dispersible
    M04A03501A734E: { drug: 'AL', mg: 40 }, // 40/240
    M04A03501A735E: { drug: 'AL', mg: 80 }, // 80/480
    M030190701E: { drug: 'DHA-PPQ', mg: 20 }, // 20/160 (old code)
    'Dihydroartemisinin piperaquine 20 160 mg': { drug: 'DHA-PPQ', mg: 20 },
    M04A03507A744E: { drug: 'DHA-PPQ', mg: 30 },
    M04A03507A745E: { drug: 'DHA-PPQ', mg: 40 },
    M04A03507A746E: { drug: 'DHA-PPQ', mg: 60 },
    M030191736E: { drug: 'DHA-PPQ', mg: 80 },
    M04A03507A747E: { drug: 'DHA-PPQ', mg: 120 },
    M04A03508A748E: { drug: 'ASAQ', mg: 25 }, // amodiaquine/artesunate 67.5/25
    M04A03508A749E: { drug: 'ASAQ', mg: 50 }, // 135/50
    M04A03508A750E: { drug: 'ASAQ', mg: 100 }, // 270/100
    M04A03504A739E: { drug: 'PA', mg: 20 }, // pyronaridine 60 / artesunate 20 granules, per sachet
    M04A03504A740E: { drug: 'PA', mg: 60 }, // pyronaridine 180 / artesunate 60 tablet
}

/** Configured programme comparison pending clinical reconciliation with UCG 2023: [upper weight limit (kg), full course in mg of the artemisinin part, limit included?]. Where two UCG rows
 *  meet at one weight (AL 25–34 / >35; ASAQ 9–18 / 18–36 / ≥36), that weight takes the lower course, so only clear
 *  under-dosing counts (owner, 11 Dec 2026). */
export const SCHEDULE: Record<DoseDrug, { min: number; bands: [number, number, boolean?][] }> = {
    // AL 20/120: 2–14 kg 6 tablets, 15–24 kg 12, 25–34 kg 18, over 35 kg 24 (35 kg itself: 18)
    AL: { min: 2, bands: [[15, 6 * 20], [25, 12 * 20], [35, 18 * 20, true], [Infinity, 24 * 20]] },
    // DHA-PPQ: two references disagree (Codex Round 5, 11 Dec 2026). The programme sheet: 20/160 for 5–<8 kg 3 tablets,
    // 8–<11 4½, 11–<17 6; 40/320 for 17–<25 4½, 25–<36 6, 36–<60 9, 60–<80 12, 80+ 15. The published UCG 2023 (printed
    // p. 171), 40/320 tablets a day for 3 days: under 10 kg ½, 10–20 1, 20–40 2, 40–60 3, 60–80 4, over 80 5.
    // Each band below is the LOWER of the two (owner, 11 Dec 2026), and a weight shared by two published rows (20, 40,
    // 60, 80 kg) takes the lower, so a course that follows either reference is never flagged.
    'DHA-PPQ': { min: 5, bands: [[10, 60], [11, 90], [20, 120, true], [25, 180], [40, 240, true], [60, 360, true], [80, 480, true], [Infinity, 600]] },
    // ASAQ: 50/135 for 5–<9 kg 1½ tablets, 9–18 kg 3; 100/270 for 18–36 kg 3, 36 kg and over 6 (18 and 36 kg: the lower)
    ASAQ: { min: 5, bands: [[9, 1.5 * 50], [18, 3 * 50, true], [36, 3 * 100, true], [Infinity, 6 * 100]] },
    // pyronaridine-artesunate: 60/20 sachets 5–<8 kg 3, 8–<15 6, 15–<20 9; 180/60 tablets 20–<24 3, 24–<45 6, 45–<65 9, 65+ 12
    PA: { min: 5, bands: [[8, 3 * 20], [15, 6 * 20], [20, 9 * 20], [24, 3 * 60], [45, 6 * 60], [65, 9 * 60], [Infinity, 12 * 60]] },
}

export function scheduleMg(drug: DoseDrug, kg: number): number | null {
    const s = SCHEDULE[drug]
    if (!Number.isFinite(kg) || kg < s.min || kg > 150) return null
    return s.bands.find(([max, , incl]) => kg < max || (incl && kg === max))![1]
}

/** AL by age when no weight is recorded (configured age equivalents pending clinical confirmation: under 3 years 6 tablets, 3–8 12, 9–14 18, 15+ 24),
 *  less one band: the smallest course that could still be right for a light child. */
const AL_AGE: [number, number][] = [[3, 6], [9, 12], [15, 18], [Infinity, 24]]
export function alAgeMinimumMg(ageYears: number): number | null {
    if (!Number.isFinite(ageYears) || ageYears < 0 || ageYears > 120) return null
    const i = AL_AGE.findIndex(([max]) => ageYears < max)
    return AL_AGE[Math.max(0, i - 1)][1] * 20
}

export interface DoseRecord {
    code: string
    invalidQtyGiven?: boolean
    qtyGiven?: number | null
    qtyRx?: number | null
    dose?: number | null
    freq?: number | null
    days?: number | null
}

export type DoseReason = 'no visit linked' | 'no antimalarial' | 'not dispensed' | 'possible duplicate entry' | 'not an oral ACT' | 'more than one ACT' | 'quantity not in tablets' | 'no weight' | 'weight outside schedule' | 'details not loaded'
export type DoseResult =
    | { status: 'under' | 'full'; drug: DoseDrug; givenMg: number; wantMg: number; basis: 'weight' | 'age'; part: string }
    | { status: 'unassessed'; reason: DoseReason }

const num = (x: unknown) => (x == null || String(x).trim() === '' ? NaN : Number(x))
/** Quantity in tablets, or null when the record does not show it is in tablets. */
export function tabletQuantity(m: DoseRecord): number | null {
    if (m.invalidQtyGiven) return null
    const [d, f, n] = [m.dose, m.freq, m.days].map(num)
    const given = num(m.qtyGiven)
    const rx = num(m.qtyRx)
    if (![d, f, n].every((x) => Number.isFinite(x) && x > 0)) return null
    const course = d * f * n
    const same = (q: number) => Number.isFinite(q) && Math.abs(q - course) < 1e-6
    if (!same(rx) && !same(given)) return null
    const q = m.qtyGiven == null || String(m.qtyGiven).trim() === '' ? rx : given
    return Number.isFinite(q) && q >= 0 && q <= 100 ? q : null
}

/** Is this recorded course below the configured programme schedule? `antimalarials` are every antimalarial record on the visit. */
export function assessCourse(recorded: DoseRecord[], weightKg?: number | null, ageYears?: number | null): DoseResult {
    if (!recorded.length) return { status: 'unassessed', reason: 'no antimalarial' }
    // 0 given: not dispensed, so not part of the dose taken home
    const antimalarials = recorded.filter((m) => num(m.qtyGiven) !== 0)
    if (!antimalarials.length) return { status: 'unassessed', reason: 'not dispensed' }
    // Identical lines (same product, quantities and dosing) are most often one course entered twice. Adding them could
    // turn two half courses into a full one, so the visit is not assessed (owner, 11 Dec 2026).
    const line = (m: DoseRecord) => [m.code, num(m.qtyGiven), num(m.qtyRx), num(m.dose), num(m.freq), num(m.days)].join('|')
    if (new Set(antimalarials.map(line)).size < antimalarials.length) return { status: 'unassessed', reason: 'possible duplicate entry' }
    const products = antimalarials.map((m) => DOSE_PRODUCTS[m.code])
    if (products.some((p) => !p)) return { status: 'unassessed', reason: 'not an oral ACT' }
    const drug = products[0]!.drug
    if (products.some((p) => p!.drug !== drug)) return { status: 'unassessed', reason: 'more than one ACT' }
    let givenMg = 0
    for (let i = 0; i < antimalarials.length; i++) {
        const q = tabletQuantity(antimalarials[i])
        if (q == null) return { status: 'unassessed', reason: 'quantity not in tablets' }
        givenMg += q * products[i]!.mg
    }
    const kg = num(weightKg)
    if (weightKg != null && String(weightKg).trim() !== '') {
        const want = scheduleMg(drug, kg)
        if (want == null) return { status: 'unassessed', reason: 'weight outside schedule' }
        return { status: givenMg < want - 0.01 ? 'under' : 'full', drug, givenMg, wantMg: want, basis: 'weight', part: PART[drug] }
    }
    const age = num(ageYears)
    if (drug === 'AL' && Number.isFinite(age)) {
        const want = alAgeMinimumMg(age)
        if (want != null) return { status: givenMg < want - 0.01 ? 'under' : 'full', drug, givenMg, wantMg: want, basis: 'age', part: PART[drug] }
    }
    return { status: 'unassessed', reason: 'no weight' }
}

export const DOSE_REASON_TEXT: Record<DoseReason, string> = {
    'no visit linked': 'test not linked to a clinic visit',
    'no antimalarial': 'no antimalarial recorded',
    'not dispensed': 'antimalarial prescribed but 0 given (not dispensed)',
    'possible duplicate entry': 'the same medicine entered twice on the visit (possible duplicate; check the register)',
    'not an oral ACT': 'injection, syrup or a medicine outside the UCG ACT tables',
    'more than one ACT': 'more than one ACT on the visit',
    'quantity not in tablets': 'dose, times a day and days do not confirm a tablet quantity',
    'no weight': 'no weight recorded (age is used for AL only)',
    'weight outside schedule': 'weight outside the schedule range',
    'details not loaded': 'visit details not loaded',
}

export interface DoseGroup {
    people: number
    assessed: number
    under: number
    byWeight: number
    byAge: number
    reasons: Partial<Record<DoseReason, number>>
}
const group = (): DoseGroup => ({ people: 0, assessed: 0, under: 0, byWeight: 0, byAge: 0, reasons: {} })

export interface FirstVisitDoses {
    pos: DoseGroup
    neg: DoseGroup
    none: DoseGroup
    /** visit and medicine event IDs whose details are needed */
    ids: string[]
    /** the facility of each of those IDs (the positive visit's facility) */
    places: Record<string, string>
    /** each person's first positive visit and the result of the check */
    people: { p: string; result: Retest['result']; from: Retest['from']; dose: DoseResult }[]
}

/**
 * The dose at each retested person's first positive visit: the positive their earliest retest of their best result
 * follows (positive again, else negative, else no valid result), in the place and period.
 */
export function firstVisitDoses(
    eng: Engine,
    uid: string,
    per: Period,
    visit: (id: string) => { weight?: number; age?: number } | undefined,
    med: (id: string) => { dose?: number; freq?: number; days?: number } | undefined,
): FirstVisitDoses {
    const rank = { pos: 0, neg: 1, none: 2 } as const
    const best = new Map<string, Retest>()
    for (const r of eng.retestsIn(uid, per)) {
        const b = best.get(r.p)
        if (!b || rank[r.result] < rank[b.result] || (rank[r.result] === rank[b.result] && r.d < b.d)) best.set(r.p, r)
    }
    const out: FirstVisitDoses = { pos: group(), neg: group(), none: group(), ids: [], places: {}, people: [] }
    for (const r of best.values()) {
        const g = out[r.result]
        g.people++
        const v = r.from.v
        const meds = v ? eng.medsByVisit.get(v) || [] : []
        if (v) {
            out.ids.push(v)
            out.places[v] = r.from.ou
            for (const medicine of meds) {
                out.ids.push(medicine.id)
                out.places[medicine.id] = medicine.ou
            }
        }
        let dose: DoseResult
        if (!v) dose = { status: 'unassessed', reason: 'no visit linked' }
        else {
            const vd = visit(v)
            const md = meds.map((m) => m.qty === 0 ? {} : med(m.id))
            if (!vd || md.some((x) => !x)) dose = { status: 'unassessed', reason: 'details not loaded' }
            else dose = assessCourse(meds.map((m, i) => ({ code: m.code, invalidQtyGiven: m.invalidQtyGiven, qtyGiven: m.qty, qtyRx: m.qtyRx, ...md[i] })), vd.weight, vd.age)
        }
        if (dose.status === 'unassessed') g.reasons[dose.reason] = (g.reasons[dose.reason] || 0) + 1
        else {
            g.assessed++
            if (dose.basis === 'weight') g.byWeight++
            else g.byAge++
            if (dose.status === 'under') g.under++
        }
        out.people.push({ p: r.p, result: r.result, from: r.from, dose })
    }
    return out
}
