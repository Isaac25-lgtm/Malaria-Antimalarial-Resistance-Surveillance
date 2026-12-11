// Data audit: entries that look wrong or incomplete in the loaded eRegisters records, with what each one does to the
// figures MARS shows. Pure (no network); computed from the same records as every other page. Owner request, 4 Dec 2026.
//
// These are plausibility checks on data entry, not programme thresholds. Each check states its basis.
import { ANTIMALARIALS } from '../config/eregisters'
import type { Engine } from './engine'
import { BLANK_GRACE_DAYS } from './engine'
import { daysBetween, monthOf } from './periods'
import type { Med, Period, Test } from './types'

/** Older product codes still entered by facilities although they are not in eRegisters' current medicine list. */
export const OLD_MEDICINE_CODES = new Set(['M030190701E', 'Dihydroartemisinin piperaquine 20 160 mg'])

/** mg of the artemisinin part per tablet (artemether or dihydroartemisinin), from the product name; null otherwise. */
export function artemisininMg(code: string): { drug: 'AL' | 'DHA-PPQ'; mg: number } | null {
    const name = ANTIMALARIALS[code] || ''
    if (!/tablet/i.test(name)) return null
    const mg = Number((name.match(/(\d+(?:\.\d+)?)\s*(?:mg)?\s*\//) || [])[1])
    if (!mg) return null
    if (/lumefantrine/i.test(name)) return { drug: 'AL', mg }
    if (/dihydroartemisinin/i.test(name)) return { drug: 'DHA-PPQ', mg }
    return null
}
/** The largest full treatment course for any weight (WHO weight bands): AL 24 tablets of 20/120 mg = 480 mg
 *  artemether; DHA-PPQ 200 mg dihydroartemisinin a day for 3 days = 600 mg. */
export const MAX_COURSE_MG: Record<'AL' | 'DHA-PPQ', number> = { AL: 480, 'DHA-PPQ': 600 }
/** Fewest whole tablets in a 3-day course: AL twice a day, DHA-PPQ once a day. */
export const MIN_COURSE_TABLETS: Record<'AL' | 'DHA-PPQ', number> = { AL: 6, 'DHA-PPQ': 3 }

/**
 * Species plausibility. P. falciparum causes more than 90% of malaria in Uganda, and microscopy surveys find other
 * species in only a few percent of infections. A facility is flagged only when its count of P. malariae, P. vivax and
 * P. ovale slides would occur by chance less than 1 time in 1,000 even if 10% of infections were non-falciparum
 * (a deliberately generous assumption), with at least 5 such slides. Exact binomial upper tail.
 */
export const SPECIES_CHECK = { expected: 0.1, alpha: 0.001, minSlides: 5 }

/** P(X >= k) for X ~ Binomial(n, p), computed in log space (stable for thousands of slides). */
export function binomialUpperTail(k: number, n: number, p: number): number {
    if (k <= 0) return 1
    if (k > n) return 0
    if (p === 0) return 0
    if (p === 1) return 1
    const lr = Math.log(p / (1 - p))
    let logPmf = n * Math.log(1 - p) // i = 0
    const terms: number[] = []
    for (let i = 0; i < n; i++) {
        if (i >= k) terms.push(logPmf)
        logPmf += Math.log((n - i) / (i + 1)) + lr
    }
    terms.push(logPmf) // i = n
    const max = terms.reduce((largest, term) => Math.max(largest, term), -Infinity)
    return Math.min(1, Math.exp(max) * terms.reduce((a, t) => a + Math.exp(t - max), 0))
}

export interface SpeciesRow {
    ou: string
    slides: number
    falciparum: number
    malariae: number
    vivax: number
    ovale: number
    mixed: number
    notRecorded: number
    /** share of species-recorded positive slides that are not P. falciparum or mixed */
    other: number
    /** chance of at least this many non-falciparum slides if 10% of infections were non-falciparum */
    pChance: number
    flagged: boolean
}

/** For every check: the exact rule MARS applies, and what to do about a flagged record. */
export const AUDIT_RULES: Record<string, { rule: string; action: string }> = {
    species: {
        rule: `Per facility: positive slides recorded as P. malariae, P. vivax or P. ovale (at least ${SPECIES_CHECK.minSlides}) tested against the chance of that many if 10% of infections were non-falciparum (exact binomial test); flagged below 1 in 1,000.`,
        action: 'Ask the laboratory which species was seen on the slide and correct the result option in eRegisters. Retrain on the species list ("Plasmodium malariae" is not "malaria").',
    },
    slideNoSpecies: {
        rule: 'Blood slide (B/s) results entered as plain "Positive" with no species option.',
        action: 'Enter the species option seen on the slide ("Positive – P. falciparum" and so on) instead of plain "Positive".',
    },
    blankOld: {
        rule: `Malaria tests with no result entered more than ${BLANK_GRACE_DAYS} days after the test date.`,
        action: 'Find the result in the laboratory register and enter it on the same test record. Do not create a new test.',
    },
    indeterminate: {
        rule: 'Malaria test results entered as "Indeterminate / repeat required".',
        action: 'Check that the repeat test was done and recorded as its own test with a final result.',
    },
    otherResult: {
        rule: 'Malaria tests whose result is not a malaria option (positive, a species, negative, indeterminate or blank).',
        action: 'Correct the result to the malaria result seen in the laboratory register.',
    },
    unlinkedTests: {
        rule: 'Malaria tests with no "Parent Event" (the clinic visit they belong to).',
        action: 'Record laboratory requests from the clinic visit, so the test is attached to that visit.',
    },
    overCourse: {
        rule: 'AL records whose quantity (given or prescribed) contains more artemether than 24 tablets of 20/120 mg (480 mg), the largest course for any weight.',
        action: 'Check the dispensing unit (tablets, not packs) and the strength selected; correct the quantity or product.',
    },
    dhaMulti: {
        rule: 'DHA-PPQ records with more than 600 mg dihydroartemisinin (15 tablets of 40/320 mg), the largest single course.',
        action: 'Confirm whether this was post-discharge chemoprevention or a treatment course; correct the quantity if it was one course.',
    },
    givenOverRx: {
        rule: 'Antimalarial records where the quantity given is larger than the quantity prescribed.',
        action: 'Check the dispensing register and correct either quantity.',
    },
    noQty: {
        rule: 'Antimalarial records with the quantity given left blank.',
        action: 'Enter the quantity dispensed; if nothing was dispensed, record the reason (for example out of stock).',
    },
    oldCodes: {
        rule: 'Antimalarial records using product codes that are no longer in the eRegisters medicine list.',
        action: 'Use the current product in the list for new records.',
    },
    unlinkedMeds: {
        rule: 'Antimalarial records with no "Parent Event" (the clinic visit they belong to).',
        action: 'Dispense from the clinic visit so the medicine is attached to it.',
    },
    noTestVisit: {
        rule: 'Antimalarial records on a clinic visit that has no malaria test.',
        action: 'If a test was done, record it on the visit; if not, review testing before treatment.',
    },
    negativeVisit: {
        rule: 'Antimalarial records on a clinic visit whose malaria tests were all negative.',
        action: 'Check the test result and the medicine entry; treatment after a negative test should be reviewed.',
    },
    untreated: {
        rule: 'Positive visits (a positive malaria test on the visit) with no antimalarial record on the same visit.',
        action: 'Enter the antimalarial given on the same visit; if none was given, record why.',
    },
    sameDay: {
        rule: 'One patient with two or more separate clinic visits with malaria tests on the same day.',
        action: 'Confirm both attendances against the register. Refer confirmed duplicates to the authorised records team.',
    },
    stock: {
        rule: 'HMIS 105 stock-out days greater than the days in the month, or negative stock values.',
        action: 'Correct the HMIS 105 report for that month.',
    },
    multiFacility: {
        rule: 'At least 500 people tested positive in the period and none had malaria tests at more than one facility.',
        action: 'Search for returning patients by name and number before registering a new person.',
    },
}

export interface AuditIssue {
    id: string
    group: 'Laboratory' | 'Medicines' | 'Visits and patients' | 'Stock'
    title: string
    /** records (or people, or facility-months) affected; null where the check cannot run */
    n: number | null
    unit: string
    /** facility -> count, largest first */
    byFacility: { ou: string; n: number }[]
    why: string
    effect: string
    /** the exact check MARS runs */
    rule: string
    /** what the facility or district team should do */
    action: string
}

const add = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) || 0) + n)
const sorted = (m: Map<string, number>) => [...m.entries()].map(([ou, n]) => ({ ou, n })).sort((a, b) => b.n - a.n)

export interface DataAudit {
    issues: AuditIssue[]
    species: SpeciesRow[]
    /** facilities whose species entries fail the plausibility check */
    speciesFlagged: Set<string>
}

/** The audit for a place and period. Null without patient records for every facility under the place. */
export function dataAudit(eng: Engine, uid: string, per: Period): DataAudit | null {
    if (eng.patientCoverage(uid) !== 'all') return null
    const facs = new Set(eng.facilities(uid))
    const months = new Set(per.months)
    const inScope = (x: { ou: string; d: string }) => facs.has(x.ou) && months.has(monthOf(x.d))
    const tests: Test[] = eng.ds.tests.filter(inScope)
    const meds: Med[] = eng.ds.meds.filter(inScope)
    const today = eng.ds.today

    // ---------- laboratory ----------
    const blankOld = new Map<string, number>()
    const indeterminate = new Map<string, number>()
    const otherResult = new Map<string, number>()
    const unlinkedTests = new Map<string, number>()
    const slideNoSpecies = new Map<string, number>()
    const sp = new Map<string, SpeciesRow>()
    // a medicine's visit may have its test in another month or outside the selection: look up every loaded test
    const resultsByVisit = new Map<string, Set<Test['r']>>()
    for (const t of eng.ds.tests) if (t.v) resultsByVisit.set(t.v, (resultsByVisit.get(t.v) || new Set()).add(t.r))
    for (const t of tests) {
        if (t.r === 'nr' && daysBetween(t.d, today) > BLANK_GRACE_DAYS) add(blankOld, t.ou)
        if (t.r === 'ind') add(indeterminate, t.ou)
        if (t.r === 'unm') add(otherResult, t.ou)
        if (!t.v) add(unlinkedTests, t.ou)
        if (t.m === 'bs' && t.r === 'pos') {
            let row = sp.get(t.ou)
            if (!row) sp.set(t.ou, (row = { ou: t.ou, slides: 0, falciparum: 0, malariae: 0, vivax: 0, ovale: 0, mixed: 0, notRecorded: 0, other: 0, pChance: 1, flagged: false }))
            row.slides++
            const s = (t.sp || '').toLowerCase()
            if (!s) {
                row.notRecorded++
                add(slideNoSpecies, t.ou)
            } else if (s.includes('falciparum')) row.falciparum++
            else if (s.includes('malariae')) row.malariae++
            else if (s.includes('vivax')) row.vivax++
            else if (s.includes('ovale')) row.ovale++
            else row.mixed++
        }
    }
    const species = [...sp.values()]
    for (const r of species) {
        const recorded = r.slides - r.notRecorded
        const other = r.malariae + r.vivax + r.ovale
        r.other = recorded ? other / recorded : 0
        r.pChance = binomialUpperTail(other, recorded, SPECIES_CHECK.expected)
        r.flagged = other >= SPECIES_CHECK.minSlides && r.pChance < SPECIES_CHECK.alpha
    }
    species.sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.other - a.other || b.slides - a.slides)
    const speciesFlagged = new Set(species.filter((r) => r.flagged).map((r) => r.ou))
    const flaggedSlides = new Map(species.filter((r) => r.flagged).map((r) => [r.ou, r.malariae + r.vivax + r.ovale]))

    // ---------- medicines ----------
    const overCourse = new Map<string, number>()
    const dhaMulti = new Map<string, number>()
    const givenOverRx = new Map<string, number>()
    const noQty = new Map<string, number>()
    const oldCodes = new Map<string, number>()
    const unlinkedMeds = new Map<string, number>()
    const noTestVisit = new Map<string, number>()
    const negativeVisit = new Map<string, number>()
    for (const m of meds) {
        const s = artemisininMg(m.code)
        const most = Math.max(m.qty ?? 0, m.qtyRx ?? 0)
        // AL has no multi-course use; DHA-PPQ does (post-discharge malaria chemoprevention: monthly courses)
        if (s && most * s.mg > MAX_COURSE_MG[s.drug]) add(s.drug === 'AL' ? overCourse : dhaMulti, m.ou)
        if (m.qty != null && m.qtyRx != null && m.qty > m.qtyRx) add(givenOverRx, m.ou)
        if (m.qty == null) add(noQty, m.ou)
        if (OLD_MEDICINE_CODES.has(m.code)) add(oldCodes, m.ou)
        if (!m.v) {
            add(unlinkedMeds, m.ou)
            continue
        }
        const res = resultsByVisit.get(m.v)
        if (!res) add(noTestVisit, m.ou)
        else if (res.size === 1 && res.has('neg')) add(negativeVisit, m.ou)
    }

    // ---------- visits and patients ----------
    const p = eng.patients(uid, per)
    const untreated = new Map<string, number>()
    for (const e of eng.encountersIn(uid, per)) if (!e.antimalarial) add(untreated, e.ou)
    const sameDay = new Map<string, number>()
    for (const s of eng.sameDayIn(uid, per)) add(sameDay, s.ou)

    // ---------- stock ----------
    const stock = new Map<string, number>()
    for (const s of eng.ds.stockIssues) if (facs.has(s.ou) && months.has(s.m)) add(stock, s.ou)

    const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)
    const issue = (id: string, group: AuditIssue['group'], title: string, m: Map<string, number>, unit: string, why: string, effect: string): AuditIssue => ({
        id, group, title, n: total(m), unit, byFacility: sorted(m), why, effect, ...AUDIT_RULES[id],
    })
    const issues: AuditIssue[] = [
        issue('species', 'Laboratory', 'Species entries that look wrong', flaggedSlides, 'positive slides',
            'P. falciparum causes more than 90% of malaria in Uganda. These facilities record so many P. malariae, P. vivax or P. ovale slides that chance is very unlikely (under 1 in 1,000, even assuming 10% non-falciparum). The species may be chosen wrongly from the list ("Plasmodium malariae" reads like "malaria"); confirm with the laboratory.',
            'Repeats with a recorded non-falciparum species are placed at evidence level 4, so a mis-recorded species can push a strong signal to the bottom of the list.'),
        issue('slideNoSpecies', 'Laboratory', 'Positive slides with no species', slideNoSpecies, 'positive slides',
            'The result was entered as plain "Positive" instead of the species option.',
            'The earlier positive may supply a species for the repeat. Verify both slides before interpreting the evidence level.'),
        issue('blankOld', 'Laboratory', `Malaria tests with no result after ${BLANK_GRACE_DAYS} days`, blankOld, 'tests',
            'The test was recorded but its result never entered.', 'Left out of positivity (never counted as negative); a missed positive can hide a repeat.'),
        issue('indeterminate', 'Laboratory', 'Indeterminate results', indeterminate, 'tests',
            'Entered as "Indeterminate / repeat required".', 'Left out of positivity; check that the repeat test was recorded.'),
        issue('otherResult', 'Laboratory', 'Malaria tests with a non-malaria result', otherResult, 'tests',
            'A result from another test (for example a urine or HIV option) was chosen for a malaria test.', 'Left out of positivity and repeats.'),
        issue('unlinkedTests', 'Laboratory', 'Malaria tests not linked to a clinic visit', unlinkedTests, 'tests',
            'The test has no parent visit, so it cannot be joined to the diagnosis or the medicines given.', 'Each unlinked test counts as its own visit; treatment on that visit cannot be seen.'),
        issue('overCourse', 'Medicines', 'AL quantity above the tablet-based course maximum', overCourse, 'records',
            'Above the largest WHO course (24 tablets of AL 20/120 mg, or the same amount of artemether in another strength). AL is not given as more than one course, so this usually means packs were entered as tablets or the wrong strength was selected.',
            'Dose checks on these records are unreliable.'),
        issue('dhaMulti', 'Medicines', 'DHA-PPQ for more than one course', dhaMulti, 'records',
            'Above the largest WHO treatment course (600 mg dihydroartemisinin). This can be correct, for example post-discharge malaria chemoprevention (monthly courses after severe anaemia), or an entry error. Check the duration recorded.',
            'Not counted as an error in itself; dose checks treat the record as a single course only when it agrees with itself.'),
        issue('givenOverRx', 'Medicines', 'More given than prescribed', givenOverRx, 'records', 'Quantity given is larger than quantity prescribed.', 'Shown as entered; the dose check uses the quantity given.'),
        issue('noQty', 'Medicines', 'Antimalarials with no quantity given', noQty, 'records', 'The quantity given was left blank.', 'No dose check is possible.'),
        issue('oldCodes', 'Medicines', 'Old medicine codes still in use', oldCodes, 'records',
            'Older product codes that are no longer in eRegisters\' medicine list (for example DHA-PPQ 20/160 mg).', 'MARS recognises these codes; other systems reading eRegisters may miss them.'),
        issue('unlinkedMeds', 'Medicines', 'Antimalarials not linked to a clinic visit', unlinkedMeds, 'records', 'The medicine has no parent visit.', 'Not counted as treatment for any positive test.'),
        issue('noTestVisit', 'Medicines', 'Antimalarials on a visit with no malaria test', noTestVisit, 'records',
            'Treatment without a recorded test: either the test was not entered, or the patient was treated without testing.', 'The visit does not appear as a positive visit, so its treatment is not counted.'),
        issue('negativeVisit', 'Medicines', 'Antimalarials after a negative test only', negativeVisit, 'records',
            'An antimalarial on a visit whose malaria tests were all negative.', 'Not counted as treatment of a positive; worth checking for test or entry errors.'),
        issue('untreated', 'Visits and patients', 'Positive visits with no antimalarial recorded', untreated, 'positive visits',
            'The medicine may not have been entered, or entered on another visit.', '"Positive visits with an antimalarial recorded" can understate treatment if a medicine was given without a linked record; a repeat cannot be linked to a drug.'),
        issue('sameDay', 'Visits and patients', 'Separate visits by one patient on the same day', sameDay, 'patient-days',
            'Usually the same visit entered twice.', 'Never counted as a repeat; may inflate test counts.'),
        issue('stock', 'Stock', 'Impossible stock-out values', stock, 'values', 'More stock-out days than the month has.', 'Left out of stock figures.'),
    ]
    // only meaningful with many positive patients (a few hundred would normally include some who move)
    if (p && p.multiFacility === 0 && p.positivePatients >= 500)
        issues.push({
            id: 'multiFacility', group: 'Visits and patients', title: 'No patient seen at more than one facility', n: null, unit: '', byFacility: [],
            why: 'Patients who move between facilities appear to be registered again as new people instead of being found by search.',
            effect: 'A repeat at a second facility cannot be linked to the first positive.',
            ...AUDIT_RULES.multiFacility,
        })
    return { issues, species, speciesFlagged }
}

/** A dose that is short for the recorded strength but a full course for another strength of the same drug: the
 *  strength was probably selected wrongly. Returns that strength's product name. */
export function probableStrength(code: string, quantity: number, wantMg: number): string | null {
    const s = artemisininMg(code)
    // a 3-day course takes at least 6 AL tablets (twice a day) or 3 DHA-PPQ tablets (once a day)
    if (!s || !(quantity >= MIN_COURSE_TABLETS[s.drug]) || quantity * s.mg >= wantMg) return null
    let best: { name: string; total: number } | null = null
    for (const other of Object.keys(ANTIMALARIALS)) {
        const o = artemisininMg(other)
        if (!o || o.drug !== s.drug || o.mg === s.mg) continue
        const total = quantity * o.mg
        if (total >= wantMg && total <= wantMg * 1.5 && (!best || total < best.total)) best = { name: ANTIMALARIALS[other], total }
    }
    if (best) return best.name
    return null
}
