// Return visits (owner, 15 Dec 2026): the window is every return 1–28 days after a positive, and two additions from
// programme feedback: slide (B/s) results as a share of the people retested, and the antimalarial recorded at the
// return visit compared with the one recorded the first time.
import { describe, expect, it } from 'vitest'
import { Engine, REPEAT, RETURN_TREATMENT, returnTreatment, returnTreatmentSummary } from '../src/engine/engine'
import { makeDataset, med, per, test, UNITS } from './helpers'

const all = per(['202607', '202608', '202609', '202610', '202611'])
const AL = 'M04A03501A730E'
const DHA = 'M04A03507A745E'
const ARTESUNATE_INJ = 'M04A03303A451P'

describe('window: 1–28 days', () => {
    it('is one to twenty-eight days', () => {
        expect(REPEAT).toEqual({ min: 1, max: 28 })
    })
    const eng = new Engine(
        makeDataset(UNITS, [
            test('A', '2026-08-01', 'pos', { v: 'A1' }), test('A', '2026-08-02', 'pos', { v: 'A2' }), // next day: counted
            test('B', '2026-08-01', 'pos', { v: 'B1' }), test('B', '2026-08-01', 'pos', { v: 'B2' }), // same day: a data issue, never a repeat
            test('C', '2026-08-01', 'pos', { v: 'C1' }), test('C', '2026-08-29', 'pos', { v: 'C2' }), // day 28: counted
            test('D', '2026-08-01', 'pos', { v: 'D1' }), test('D', '2026-08-30', 'pos', { v: 'D2' }), // day 29: not counted
            test('E', '2026-08-01', 'pos', { v: 'E1' }), test('E', '2026-08-02', 'neg', { v: 'E2' }), // retested the next day
            test('F', '2026-08-01', 'pos', { v: 'F1' }), test('F', '2026-08-01', 'neg', { v: 'F2' }), // same day: not a retest
        ])
    )
    it('counts a positive the next day and on day 28, but not the same day or day 29', () => {
        expect(eng.repeats.map((r) => [r.p, r.gap])).toEqual([['A', 1], ['C', 28]])
        expect(eng.sameDay.map((x) => x.p).sort()).toEqual(['B', 'F'])
    })
    it('counts a retest the next day, but not on the same day', () => {
        expect([...new Set(eng.retests.map((r) => r.p))].sort()).toEqual(['A', 'C', 'E'])
    })
})

describe('slide (B/s) results among people retested', () => {
    const bs = (p: string, d: string, r: 'pos' | 'neg', v: string) => test(p, d, r, { v, m: 'bs' })
    const eng = new Engine(
        makeDataset(UNITS, [
            test('A', '2026-08-01', 'pos', { v: 'A1' }), bs('A', '2026-08-10', 'pos', 'A2'), // positive by slide
            test('B', '2026-08-01', 'pos', { v: 'B1' }), bs('B', '2026-08-10', 'neg', 'B2'), // slide negative
            test('C', '2026-08-01', 'pos', { v: 'C1' }), test('C', '2026-08-10', 'neg', { v: 'C2' }), // RDT only
            // RDT positive, slide negative on the same return visit: positive again, retested by slide, not slide-positive
            test('D', '2026-08-01', 'pos', { v: 'D1' }), test('D', '2026-08-10', 'pos', { v: 'D2' }), bs('D', '2026-08-10', 'neg', 'D2'),
            // two retests: slide negative, then slide positive: one person, counted once in each figure
            test('E', '2026-08-01', 'pos', { v: 'E1' }), bs('E', '2026-08-05', 'neg', 'E2'), bs('E', '2026-08-12', 'pos', 'E3'),
            // a slide that is not a retest (no earlier positive) does not count
            bs('G', '2026-08-10', 'neg', 'G1'),
        ])
    )
    const p = eng.patients('D', all)!
    it('counts people, not visits', () => {
        expect(p.retestedPeople).toBe(5) // A, B, C, D, E
        expect(p.slideRetested).toBe(4) // A, B, D, E
        expect(p.slidePositive).toBe(2) // A, E
    })
    it('gives both percentages', () => {
        expect(p.slidePositivePct).toBe(40) // 2 of 5 retested
        expect(p.slidePositiveOfSlidePct).toBe(50) // 2 of 4 retested by slide
    })
    it('counts each person in the month of the retest', () => {
        expect(eng.patients('D', per(['202608']))!).toMatchObject({ slideRetested: 4, slidePositive: 2 })
    })
    it('has no percentage without a denominator', () => {
        const none = new Engine(makeDataset(UNITS, [test('A', '2026-08-01', 'pos')])).patients('D', all)!
        expect([none.slideRetested, none.slidePositive, none.slidePositivePct, none.slidePositiveOfSlidePct]).toEqual([0, 0, null, null])
    })
})

describe('antimalarial at the return visit', () => {
    const pair = (p: string, first: string[], second: string[]) => [
        test(p, '2026-08-01', 'pos', { v: p + '1' }),
        test(p, '2026-08-15', 'pos', { v: p + '2' }),
        ...first.map((c) => med(p, '2026-08-01', p + '1', c)),
        ...second.map((c) => med(p, '2026-08-15', p + '2', c)),
    ]
    const people = {
        A: pair('A', [AL], [DHA]), // switched: nothing in common with the previous visit
        B: pair('B', [AL], [AL]), // same
        C: pair('C', [], [AL]), // none recorded the first time
        D: pair('D', [AL], []), // none recorded at the return visit
        E: pair('E', [AL], [AL, ARTESUNATE_INJ]), // the same one kept and another added
        F: pair('F', [AL, ARTESUNATE_INJ], [AL]), // only medicines given the first time: same
    }
    const eng = new Engine(makeDataset(UNITS, Object.values(people).flatMap((x) => x.filter((r) => 'r' in r)) as any, Object.values(people).flatMap((x) => x.filter((r) => 'code' in r)) as any))
    const of = (p: string) => returnTreatment(eng.repeats.find((r) => r.p === p)!)
    it('classes each repeat by the medicine recorded at the return visit', () => {
        expect(['A', 'B', 'C', 'D', 'E', 'F'].map(of)).toEqual(['switched', 'same', 'firstNone', 'none', 'added', 'same'])
    })
    it('summarises the classes and the drug-to-drug table', () => {
        const s = returnTreatmentSummary(eng.repeatsIn('D', all))
        expect(s.total).toBe(6)
        expect(s.treated).toBe(5)
        expect(Object.fromEntries(s.rows.map((r) => [r.id, r.n]))).toEqual({ switched: 1, added: 1, same: 2, firstNone: 1, none: 1 })
        expect(s.rows.map((r) => r.id)).toEqual(RETURN_TREATMENT.map((x) => x.id))
        // rows: drug at the first positive; columns: drug at the return visit (AL, DHA-PPQ, other, none)
        // AL with injectable artesunate is in the AL group (the existing drug groups), so E and F stay AL -> AL there
        expect(s.transitions.al).toEqual({ al: 3, dha: 1, other: 0, none: 1 }) // B, E, F; A; D
        expect(s.transitions.other).toEqual({ al: 0, dha: 0, other: 0, none: 0 })
        expect(s.transitions.none).toEqual({ al: 1, dha: 0, other: 0, none: 0 }) // C
        expect(s.transitions.dha).toEqual({ al: 0, dha: 0, other: 0, none: 0 })
    })
    it('gives no percentage for an empty selection', () => {
        const s = returnTreatmentSummary([])
        expect(s.total).toBe(0)
        expect(s.rows.every((r) => r.pct === null)).toBe(true)
    })
})
