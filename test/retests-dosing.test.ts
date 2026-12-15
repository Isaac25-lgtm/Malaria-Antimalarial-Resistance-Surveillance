// Retests after a positive, and the dose at the first positive visit against the UCG 2023 schedules (10 Dec 2026).
import { describe, expect, it } from 'vitest'
import { Engine } from '../src/engine/engine'
import { alAgeMinimumMg, assessCourse, firstVisitDoses, scheduleMg, tabletQuantity } from '../src/engine/dosing'
import { makeDataset, med, per, test, UNITS } from './helpers'

const all = per(['202607', '202608', '202609', '202610', '202611'])

describe('retests', () => {
    const tests = [
        test('A', '2026-08-01', 'pos', { v: 'VA1' }), test('A', '2026-08-11', 'neg', { v: 'VA2' }), // negative retest
        test('B', '2026-08-01', 'pos', { v: 'VB1' }), test('B', '2026-08-15', 'pos', { v: 'VB2' }), // positive again
        test('C', '2026-08-01', 'pos', { v: 'VC1' }), test('C', '2026-08-21', 'nr', { v: 'VC2' }), // no valid result
        test('D', '2026-08-01', 'pos', { v: 'VD1' }), test('D', '2026-08-01', 'neg', { v: 'VD2' }), // same day: not a retest
        test('E', '2026-08-01', 'pos', { v: 'VE1' }), test('E', '2026-09-10', 'neg', { v: 'VE2' }), // too late
        test('F', '2026-08-01', 'pos', { v: 'VF1' }), test('F', '2026-08-10', 'neg', { v: 'VF2' }), test('F', '2026-08-20', 'pos', { v: 'VF3' }), // negative then positive
        test('G', '2026-08-01', 'neg', { v: 'VG1' }), test('G', '2026-08-12', 'neg', { v: 'VG2' }), // never positive
    ]
    const eng = new Engine(makeDataset(UNITS, tests))
    const p = eng.patients('D', all)!
    it('counts people retested 1–28 days after a positive, whatever the result', () => {
        expect(p.retestedPeople).toBe(4) // A, B, C, F
        expect(p.retestVisits).toBe(5) // A, B, C, F twice
    })
    it('splits them by best result, and positive again equals the existing figure', () => {
        expect(p.suspectedPatients).toBe(2) // B, F
        expect(p.retestedNegative).toBe(1) // A
        expect(p.retestedNoResult).toBe(1) // C
        expect(p.suspectedPatients + p.retestedNegative + p.retestedNoResult).toBe(p.retestedPeople)
    })
    it('links each retest to the positive it follows', () => {
        expect(eng.retests.find((r) => r.p === 'A')!.from.v).toBe('VA1')
        expect(eng.retests.filter((r) => r.p === 'F').map((r) => r.from.v)).toEqual(['VF1', 'VF1'])
    })
})

describe('UCG 2023 schedules', () => {
    it('AL by weight: 6, 12, 18, 24 tablets of 20 mg', () => {
        expect([3, 14.9, 15, 24.9, 25, 34.9, 35, 35.1, 90].map((kg) => scheduleMg('AL', kg))).toEqual([120, 120, 240, 240, 360, 360, 360, 480, 480])
        expect(scheduleMg('AL', 1.5)).toBeNull()
        expect(scheduleMg('AL', 300)).toBeNull()
    })
    it('DHA-PPQ by weight', () => {
        // the lower of the programme sheet and the published UCG 2023 table (printed p. 171) at each weight
        const kgs = [5, 8, 9.9, 10, 11, 17, 18, 20, 20.1, 25, 36, 40, 40.1, 60, 60.1, 80, 80.1]
        expect(kgs.map((kg) => scheduleMg('DHA-PPQ', kg))).toEqual([60, 60, 60, 90, 120, 120, 120, 120, 180, 240, 240, 240, 360, 360, 480, 480, 600])
        // Codex Round 5 example: 18 kg given 3 tablets of 40/320 (120 mg) follows the published table, so it is not under-dosed
        expect(assessCourse([{ code: 'M04A03507A745E', qtyGiven: 3, qtyRx: 3, dose: 1, freq: 1, days: 3 }], 18)).toMatchObject({ status: 'full', wantMg: 120 })
        expect(scheduleMg('DHA-PPQ', 4)).toBeNull()
    })
    it('ASAQ and pyronaridine-artesunate by weight', () => {
        // UCG rows that meet at one weight (AL 25–34 / >35, ASAQ 9–18 / 18–36 / ≥36): the lower course, so only clear under-dosing counts
        expect([5, 9, 18, 18.1, 36, 36.1].map((kg) => scheduleMg('ASAQ', kg))).toEqual([75, 150, 150, 300, 300, 600])
        expect([5, 8, 15, 20, 24, 45, 65].map((kg) => scheduleMg('PA', kg))).toEqual([60, 120, 180, 180, 360, 540, 720])
    })
    it('AL by age allows one band lower', () => {
        expect([1, 5, 10, 30].map((y) => alAgeMinimumMg(y))).toEqual([120, 120, 240, 360])
    })
})

describe('dose check', () => {
    const al = (q: number, dose = 4, freq = 2, days = 3) => ({ code: 'M04A03501A730E', qtyGiven: q, qtyRx: dose * freq * days, dose, freq, days })
    it('quantity must be confirmed as tablets', () => {
        expect(tabletQuantity(al(24))).toBe(24)
        expect(tabletQuantity({ code: 'x', qtyGiven: 24, qtyRx: 24 })).toBeNull()
        expect(tabletQuantity({ code: 'x', qtyGiven: 2, qtyRx: 2, dose: 4, freq: 2, days: 3 })).toBeNull() // packs?
        expect(tabletQuantity({ code: 'x', qtyGiven: null, qtyRx: 12, dose: 2, freq: 2, days: 3 })).toBe(12) // prescribed when nothing given
    })
    it('flags a course below the schedule for the weight', () => {
        expect(assessCourse([al(18, 3)], 40)).toMatchObject({ status: 'under', givenMg: 360, wantMg: 480, basis: 'weight' })
        expect(assessCourse([al(24)], 40)).toMatchObject({ status: 'full' })
        expect(assessCourse([al(12, 2)], 20)).toMatchObject({ status: 'full' })
        // the field example: a 13 kg child given DHA-PPQ 20/160 × 3 (60 mg) against 120 mg
        expect(assessCourse([{ code: 'M030190701E', qtyGiven: 3, qtyRx: 3, dose: 1, freq: 1, days: 3 }], 13)).toMatchObject({ status: 'under', givenMg: 60, wantMg: 120 })
        // the same tablets at 40/320 would be a full course
        expect(assessCourse([{ code: 'M04A03507A745E', qtyGiven: 3, qtyRx: 3, dose: 1, freq: 1, days: 3 }], 13)).toMatchObject({ status: 'full' })
    })
    it('uses age for AL only when no weight is recorded', () => {
        expect(assessCourse([al(12, 2)], null, 30)).toMatchObject({ status: 'under', basis: 'age', wantMg: 360 })
        expect(assessCourse([al(18, 3)], null, 30)).toMatchObject({ status: 'full', basis: 'age' })
        expect(assessCourse([{ code: 'M04A03507A745E', qtyGiven: 3, qtyRx: 3, dose: 1, freq: 1, days: 3 }], null, 30)).toEqual({ status: 'unassessed', reason: 'no weight' })
    })
    it('leaves ambiguous visits unassessed', () => {
        expect(assessCourse([], 40)).toEqual({ status: 'unassessed', reason: 'no antimalarial' })
        expect(assessCourse([{ code: 'M04A03303A451P', qtyGiven: 3 }], 40)).toEqual({ status: 'unassessed', reason: 'not an oral ACT' })
        expect(assessCourse([al(24), { code: 'M04A03507A745E', qtyGiven: 9, qtyRx: 9, dose: 3, freq: 1, days: 3 }], 40)).toEqual({ status: 'unassessed', reason: 'more than one ACT' })
        expect(assessCourse([{ code: 'M04A03501A730E', qtyGiven: 24, qtyRx: 24 }], 40)).toEqual({ status: 'unassessed', reason: 'quantity not in tablets' })
        expect(assessCourse([al(24)], 200)).toEqual({ status: 'unassessed', reason: 'weight outside schedule' })
    })
    it('treats 0 given as not dispensed, never as under-dosed', () => {
        // nothing given (e.g. stock-out): not a dose given, so not assessed
        expect(assessCourse([al(0)], 40)).toEqual({ status: 'unassessed', reason: 'not dispensed' })
        expect(assessCourse([al(0)], null, 30)).toEqual({ status: 'unassessed', reason: 'not dispensed' })
        // one strength out of stock, another given: only what was given counts (80/480 × 6 = 480 mg, full at 40 kg)
        const al80 = { code: 'M04A03501A735E', qtyGiven: 6, qtyRx: 6, dose: 1, freq: 2, days: 3 }
        expect(assessCourse([al(0), al80], 40)).toMatchObject({ status: 'full', givenMg: 480 })
        // nothing entered as given: the prescribed quantity is used, as before
        expect(assessCourse([{ ...al(24), qtyGiven: null }], 40)).toMatchObject({ status: 'full', givenMg: 480 })
    })
    it('summarises first positive visits by retest result', () => {
        const tests = [
            test('A', '2026-08-01', 'pos', { v: 'VA1' }), test('A', '2026-08-15', 'pos', { v: 'VA2' }),
            test('B', '2026-08-01', 'pos', { v: 'VB1' }), test('B', '2026-08-15', 'neg', { v: 'VB2' }),
            test('C', '2026-08-01', 'pos', { v: 'VC1' }), test('C', '2026-08-15', 'neg', { v: 'VC2' }),
        ]
        const meds = [med('A', '2026-08-01', 'VA1', 'M04A03501A730E', { id: 'MA', qty: 18, qtyRx: 18 }), med('B', '2026-08-01', 'VB1', 'M04A03501A730E', { id: 'MB', qty: 24, qtyRx: 24 })]
        const eng = new Engine(makeDataset(UNITS, tests, meds))
        const visits: Record<string, { weight?: number; age?: number }> = { VA1: { weight: 50 }, VB1: { weight: 50 }, VC1: { age: 20 } }
        const doses: Record<string, { dose: number; freq: number; days: number }> = { MA: { dose: 3, freq: 2, days: 3 }, MB: { dose: 4, freq: 2, days: 3 } }
        const d = firstVisitDoses(eng, 'D', all, (id) => visits[id], (id) => doses[id])
        expect(d.pos).toMatchObject({ people: 1, assessed: 1, under: 1, byWeight: 1 })
        expect(d.neg).toMatchObject({ people: 2, assessed: 1, under: 0, reasons: { 'no antimalarial': 1 } })
        expect(new Set(d.ids)).toEqual(new Set(['VA1', 'MA', 'VB1', 'MB', 'VC1']))
        // before details arrive, nothing is guessed
        const none = firstVisitDoses(eng, 'D', all, () => undefined, () => undefined)
        expect(none.pos.reasons['details not loaded']).toBe(1)
    })
})

describe('gateway: visits by ID for the dose check', () => {
    it('allows at most 50 listed events with the dose fields, and passes only weight, age and dose values', async () => {
        const { default: worker } = await import('../deploy/cloudflare/worker.js')
        const ids = Array.from({ length: 3 }, (_, i) => `Abcdefghij${i}`)
        const url = (q: Record<string, string>) => 'https://mars.example/api/tracker/events?' + new URLSearchParams({ program: 'ueBhWkWll5v', fields: 'event,programStage,dataValues[dataElement,value]', ...q })
        const upstream = { events: [
            { event: ids[0], programStage: 'K2nxbE9ubSs', dataValues: [{ dataElement: 'scpPwoNsS27', value: '14' }, { dataElement: 'zxJ9SDZtKUS', value: '3.5' }, { dataElement: 'ZznYqd15BxB', value: 'cough' }] },
            { event: ids[1], programStage: 'DA0Yt3V16AN', dataValues: [{ dataElement: 'rMzh1XY71NH', value: '2' }, { dataElement: 'ZDN18IlfOGh', value: 'M04A03501A730E' }] },
            { event: ids[2], programStage: 'zKGWob5AZKP', dataValues: [{ dataElement: 'aaaaaaaaaaa', value: 'HIV positive' }] },
        ] }
        const { vi } = await import('vitest')
        vi.stubGlobal('fetch', vi.fn(async () => Response.json(upstream)))
        try {
            const env = { MARS_IDENTIFIED: '0', ASSETS: { fetch: async () => new Response('') } }
            const place = { orgUnit: 'D0000000001', orgUnitMode: 'DESCENDANTS' }
            const ok = await worker.fetch(new Request(url({ events: ids.join(','), pageSize: '3', ...place }), { headers: { cookie: 'JSESSIONID=x' } }), env)
            expect(ok.status).toBe(200)
            const j = await ok.json()
            expect(j.events[0].dataValues.map((d: any) => d.dataElement)).toEqual(['scpPwoNsS27', 'zxJ9SDZtKUS'])
            expect(j.events[1].dataValues.map((d: any) => d.dataElement)).toEqual(['rMzh1XY71NH'])
            expect(j.events.map((e: any) => e.event)).toEqual(ids.slice(0, 2))
            const many = Array.from({ length: 51 }, (_, i) => `Abcdefgh${String(i).padStart(3, '0')}`)
            expect((await worker.fetch(new Request(url({ events: many.join(',') })), env)).status).toBe(403)
            expect((await worker.fetch(new Request(url({ events: ids.join(','), fields: 'event,dataValues' })), env)).status).toBe(403)
            expect((await worker.fetch(new Request(url({ events: ids.join(','), orgUnit: 'Abcdefghij1' })), env)).status).toBe(403)
            // without a named place, or with another mode, the request is refused before it reaches eRegisters
            expect((await worker.fetch(new Request(url({ events: ids.join(','), pageSize: '3' })), env)).status).toBe(403)
            expect((await worker.fetch(new Request(url({ events: ids.join(','), pageSize: '3', orgUnit: 'D0000000001', orgUnitMode: 'ACCESSIBLE' })), env)).status).toBe(403)
        } finally {
            vi.unstubAllGlobals()
        }
    })
})
