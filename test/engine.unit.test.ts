// Hand-checked cases for each agreed rule.
import { describe, expect, it } from 'vitest'
import { Engine } from '../src/engine/engine'
import { makeDataset, med, per, test, UNITS } from './helpers'

const ALL = per(['202607', '202608', '202609', '202610', '202611', '202612'])

describe('positive encounters and repeats', () => {
    it('an RDT and a slide on the same visit are one positive encounter', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'pos', { v: 'V1' }), test('A', '2026-07-01', 'pos', { v: 'V1', m: 'bs' })]))
        expect(E.patients('D', ALL)!.encounters).toBe(1)
        expect(E.encounters[0].methods.sort()).toEqual(['bs', 'rdt'])
        expect(E.testing('D', ALL).tests).toBe(2)
    })
    it.each([
        [0, 0],
        [1, 1],
        [2, 1],
        [3, 1],
        [6, 1],
        [28, 1],
        [29, 0],
    ])('a second positive %i days later counts as %i repeat', (gap, n) => {
        const d2 = new Date(Date.UTC(2026, 6, 1 + gap)).toISOString().slice(0, 10)
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'pos'), test('A', d2, 'pos')]))
        expect(E.repeats.length).toBe(n)
    })
    it('negative and blank results are never positives; consecutive positives decide the gap', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'pos'), test('A', '2026-07-05', 'neg'), test('A', '2026-07-10', 'nr'), test('A', '2026-07-20', 'pos')]))
        expect(E.repeats.map((r) => r.gap)).toEqual([19])
    })
    it('a repeat is counted where and when the second positive happened', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-25', 'pos', { ou: 'F1' }), test('A', '2026-08-10', 'pos', { ou: 'F3' })]))
        expect(E.patients('S2', per(['202608']))!.suspectedPatients).toBe(1)
        expect(E.patients('S1', ALL)!.suspectedPatients).toBe(0)
        expect(E.patients('D', per(['202607']))!.suspectedPatients).toBe(0)
    })
    it('separate visits on the same day are a data issue, never a repeat', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'pos', { v: 'V1' }), test('A', '2026-07-01', 'pos', { v: 'V2' })]))
        expect(E.sameDay).toHaveLength(1)
        expect(E.repeats).toHaveLength(0)
        expect(E.patients('D', ALL)!.sameDay).toBe(1)
    })
})

describe('positivity and blanks', () => {
    it('positivity uses positives and negatives only; blanks are not negatives', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'pos'), test('B', '2026-07-01', 'neg'), test('C', '2026-07-01', 'nr'), test('D', '2026-07-01', 'ind')]))
        const t = E.testing('D', ALL)
        expect(t.tests).toBe(4)
        expect(t.positivity).toBe(50)
    })
    it('a blank result is a data issue only after 7 days', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-11-30', 'nr'), test('B', '2026-11-20', 'nr')], [], '2026-12-02'))
        expect(E.testing('D', ALL).blank).toBe(2)
        expect(E.testing('D', ALL).blankOld).toBe(1)
    })
})

describe('treatment', () => {
    it('treated = an antimalarial on the same visit; AL is identified by product code', () => {
        const tests = [test('A', '2026-07-01', 'pos', { v: 'V1' }), test('B', '2026-07-01', 'pos', { v: 'V2' }), test('C', '2026-07-01', 'pos', { v: 'V3' })]
        const meds = [med('A', '2026-07-01', 'V1', 'M04A03501A730E'), med('B', '2026-07-01', 'V2', 'M04A03507A745E')]
        const p = new Engine(makeDataset(UNITS, tests, meds)).patients('D', ALL)!
        expect([p.treated, p.al, p.encounters]).toEqual([2, 1, 3])
        expect(p.treatedPct).toBe(66.7)
    })
    it('less given than prescribed is counted only where both quantities exist', () => {
        const meds = [med('A', '2026-07-01', 'V1', 'M04A03501A730E', { qty: 18, qtyRx: 24 }), med('B', '2026-07-01', 'V2', 'M04A03501A730E', { qtyRx: null })]
        expect(new Engine(makeDataset(UNITS, [], meds)).underDispensed('D', ALL)).toEqual({ both: 1, less: 1, all: 2 })
    })
})

describe('summary counts and facility status', () => {
    it('without patient records, figures come from server counts', () => {
        const ds = makeDataset(UNITS, [], [], '2026-12-02', {
            patientDistricts: [],
            counts: { tests: { F1: { '202607': 10 } }, rdt: { F1: { '202607': 9 } }, bs: { F1: { '202607': 1 } }, pos: { F1: { '202607': 4 } }, neg: { F1: { '202607': 6 } }, visits: { F1: { '202607': 30 }, F2: { '202607': 5 } } },
        })
        const E = new Engine(ds)
        const t = E.testing('D', ALL)
        expect([t.tests, t.pos, t.positivity, t.source]).toEqual([10, 4, 40, 'server'])
        expect(E.patients('D', ALL)).toBeNull()
        expect([E.status('F1', '202607'), E.status('F2', '202607'), E.status('F3', '202607')]).toEqual(['active', 'no-tests', 'none'])
    })
    it('stock: facilities that did not report are not counted as in stock', () => {
        const ds = makeDataset(UNITS, [], [], '2026-12-02', { stock: { F1: { '202607': { al_out: 5, rdt_out: 0 } }, F2: { '202607': { al_out: 0 } } } })
        const s = new Engine(ds).stock('D', ALL)
        expect([s.reporting, s.facilities, s.out.al, s.out.rdt]).toEqual([2, 3, 1, 0])
    })
    it('people seen at more than one facility are counted', () => {
        const E = new Engine(makeDataset(UNITS, [test('A', '2026-07-01', 'neg', { ou: 'F1' }), test('A', '2026-08-01', 'neg', { ou: 'F3' }), test('B', '2026-07-01', 'neg')]))
        expect(E.patients('D', ALL)!.multiFacility).toBe(1)
    })
})

describe('line-list filter by test type (B/s or RDT)', async () => {
    const { matchesTest, testFilterCounts } = await import('../src/ui/insights')
    const E = new Engine(makeDataset(UNITS, [
        // A: RDT then RDT
        test('A', '2026-07-01', 'pos'), test('A', '2026-07-15', 'pos'),
        // B: RDT then slide at the repeat
        test('B', '2026-07-01', 'pos'), test('B', '2026-07-15', 'pos', { m: 'bs' }),
        // C: slide first, RDT at the repeat
        test('C', '2026-07-01', 'pos', { m: 'bs' }), test('C', '2026-07-15', 'pos'),
    ]))
    const pairs = E.repeatsIn('D', ALL)
    const who = (f: 'all' | 'bs' | 'bsRepeat' | 'rdt') => pairs.filter((r) => matchesTest(r, f)).map((r) => r.p).sort()
    it('sieves clients by the test that confirmed each positive', () => {
        expect(who('all')).toEqual(['A', 'B', 'C'])
        expect(who('bs')).toEqual(['B', 'C'])
        expect(who('bsRepeat')).toEqual(['B'])
        expect(who('rdt')).toEqual(['A'])
        expect(testFilterCounts(pairs)).toEqual({ all: 3, bs: 2, bsRepeat: 1, rdt: 1 })
    })
})

describe('repeats by the drug given at the earlier positive (4 Dec 2026)', async () => {
    const { drugGroup, evidence, slideAtRepeat } = await import('../src/engine/engine')
    const AL = 'M04A03501A730E'
    const DHA = 'M04A03507A745E'
    const QUININE = 'M04A03308A465E'
    // one person per case: first positive with a drug, second positive (RDT) 14 days later or none
    const visit = (p: string, d: string, code?: string, o: Partial<Parameters<typeof test>[3]> = {}) => {
        const v = `${p}-${d}`
        return { t: test(p, d, 'pos', { v, ...o }), m: code ? [med(p, d, v, code)] : [] }
    }
    const build = (rows: ReturnType<typeof visit>[], today = '2026-12-02') =>
        new Engine(makeDataset(UNITS, rows.map((r) => r.t), rows.flatMap((r) => r.m), today))

    it('groups visits by drug and counts those followed by a positive 1–28 days later', () => {
        const E = build([
            visit('A', '2026-08-01', AL), visit('A', '2026-08-15'),
            visit('B', '2026-08-01', AL),
            visit('C', '2026-08-01', DHA), visit('C', '2026-08-30'), // 29 days: not a repeat
            visit('D', '2026-08-01', QUININE), visit('D', '2026-08-10'),
            visit('E', '2026-08-01'),
        ])
        const d = E.drugOutcomes('D', per(['202608']))!
        const row = (id: string) => d.rows.find((r) => r.id === id)!
        expect([row('al').visits, row('al').repeats, row('al').pct]).toEqual([2, 1, 50])
        expect([row('dha').visits, row('dha').repeats]).toEqual([1, 0])
        expect([row('other').visits, row('other').repeats]).toEqual([1, 1])
        // E's visit plus the untreated second visits of A, C and D
        expect([row('none').visits, row('none').repeats]).toEqual([4, 0])
    })
    it('counts the drug where and when it was given, not at the repeat', () => {
        const E = build([visit('A', '2026-08-25', AL), visit('A', '2026-09-05', undefined, { ou: 'F3' })])
        expect(E.drugOutcomes('S1', per(['202608']))!.rows[0]).toMatchObject({ visits: 1, repeats: 1 })
        expect(E.drugOutcomes('S2', per(['202609']))!.rows[0]).toMatchObject({ visits: 0, repeats: 0 })
    })
    it('leaves out visits whose 28-day follow-up has not ended', () => {
        const E = build([visit('A', '2026-11-10', AL), visit('B', '2026-11-04', AL)], '2026-12-02')
        const d = E.drugOutcomes('D', per(['202611']))!
        expect(d.pending).toBe(1)
        expect(d.rows[0].visits).toBe(1)
    })
    it('a visit with both AL and DHA-PPQ is "other"', () => {
        expect(drugGroup({ meds: ['Artemether/lumefantrine (AL)', 'Dihydroartemisinin/piperaquine (DHA-PPQ)'] })).toBe('other')
        expect(drugGroup({ meds: ['Artemether/lumefantrine (AL)', 'Artesunate (severe malaria)'] })).toBe('al')
        expect(drugGroup({ meds: [] })).toBe('none')
    })

    const pair = (second: { methods: string[]; allMethods?: string[]; species?: string }, firstMeds: string[], firstSpecies?: string) => ({
        first: { methods: ['rdt'], allMethods: ['rdt'], meds: firstMeds, species: firstSpecies },
        second: { methods: second.methods, allMethods: second.allMethods || second.methods, meds: [], species: second.species },
    }) as any
    const ACT = ['Artemether/lumefantrine (AL)']
    it.each([
        ['slide P. falciparum after an ACT', pair({ methods: ['bs'], species: 'Plasmodium falciparum' }, ACT), 1],
        ['slide, species not recorded, after an ACT', pair({ methods: ['bs'] }, ACT), 2],
        ['slide, mixed infection, after an ACT', pair({ methods: ['bs'], species: 'Mixed infection' }, ACT), 2],
        ['slide after an ACT recorded as another ACT', pair({ methods: ['bs'] }, ['Other ACTs']), 2],
        ['slide, quinine only before', pair({ methods: ['bs'], species: 'Plasmodium falciparum' }, ['Quinine']), 3],
        ['slide, nothing recorded before', pair({ methods: ['bs'] }, []), 3],
        ['slide P. ovale after an ACT', pair({ methods: ['bs'], species: 'Plasmodium ovale' }, ACT), 4],
        ['RDT repeat, P. malariae at the earlier visit', pair({ methods: ['rdt'] }, ACT, 'Plasmodium malariae'), 4],
        ['RDT repeat after an ACT', pair({ methods: ['rdt'] }, ACT), 5],
        ['RDT positive, slide negative at the repeat', pair({ methods: ['rdt'], allMethods: ['rdt', 'bs'] }, ACT), 5],
    ])('evidence: %s', (_, r, want) => {
        expect(evidence(r)).toBe(want)
    })
    it('a slide taken at the repeat counts whether or not it was positive', () => {
        expect(slideAtRepeat(pair({ methods: ['rdt'], allMethods: ['rdt', 'bs'] }, ACT))).toBe(true)
        expect(slideAtRepeat(pair({ methods: ['rdt'] }, ACT))).toBe(false)
    })
})
