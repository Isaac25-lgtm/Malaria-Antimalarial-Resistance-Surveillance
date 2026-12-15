// Weekly HMIS 033b data checks (owner, 15 Dec 2026): every suspected problem in one week's reports, facility by
// facility, for the place the signed-in eHMIS account chose. Synthetic figures only.
import { describe, expect, it } from 'vitest'
import { checkWeek, CHECKS, unusualJump, type FacilityWeek } from '../src/engine/weeklyChecks'

const f = (id: string, v: FacilityWeek['v'], reported = true): FacilityWeek => ({ id, name: 'Facility ' + id, district: 'District', v, reported })

describe('weekly checks', () => {
    const rows = [
        f('OK', { suspected: 50, rdtTested: 40, rdtPositive: 20, confirmed: 20, rdtPositiveTreated: 20, rdtNegativeTreated: 2, deaths: 0 }),
        f('BIG', { suspected: 461461461, rdtTested: 40 }), // a typing error: impossible for one facility in one week
        f('POS', { suspected: 50, rdtTested: 10, rdtPositive: 12, bsTested: 2, bsPositive: 3, confirmed: 15 }), // positives above tests
        f('TST', { suspected: 10, rdtTested: 30, rdtPositive: 5, confirmed: 5 }), // more tested than suspected
        f('CNF', { suspected: 50, rdtTested: 40, rdtPositive: 10, confirmed: 25 }), // confirmed above positive tests
        f('TRT', { suspected: 50, rdtTested: 40, rdtPositive: 10, confirmed: 10, rdtPositiveTreated: 14 }), // more positives treated than positives
        f('NEG', { suspected: 50, rdtTested: 40, rdtPositive: 35, confirmed: 35, rdtNegativeTreated: 9 }), // more negatives treated than negatives (5)
        f('DTH', { suspected: 50, rdtTested: 40, rdtPositive: 3, confirmed: 3, deaths: 4 }), // deaths above confirmed cases
        f('NONE', {}, false), // no report this week
    ]
    const out = checkWeek(rows, new Map())
    const ids = (k: keyof typeof out) => out[k].map((x) => x.id)
    it('finds each kind of problem, and nothing at a facility whose figures agree', () => {
        expect(ids('impossible')).toEqual(['BIG'])
        expect(ids('positivesOverTests')).toEqual(['POS'])
        expect(ids('testsOverSuspected')).toEqual(['TST'])
        expect(ids('confirmedOverPositives')).toEqual(['CNF'])
        expect(ids('treatedOverPositives')).toEqual(['TRT'])
        expect(ids('negativesTreatedOverNegatives')).toEqual(['NEG'])
        expect(ids('deathsOverCases')).toEqual(['DTH'])
        expect(ids('notReported')).toEqual(['NONE'])
        expect(Object.values(out).flat().some((x) => x.id === 'OK')).toBe(false)
    })
    it('leaves an impossible value out of the other checks', () => {
        // BIG has 461 million suspected and 40 tests: not also "more tested than suspected" or anything else
        expect(Object.entries(out).filter(([k, xs]) => k !== 'impossible' && xs.some((x) => x.id === 'BIG'))).toEqual([])
    })
    it('describes every check in plain words, in a fixed order', () => {
        expect(Object.keys(out)).toEqual(CHECKS.map((c) => c.id))
        for (const c of CHECKS) expect(c.title.length && c.what.length && c.todo.length).toBeTruthy()
    })
})

describe('unusual jump in confirmed cases', () => {
    it('needs at least 4 earlier weeks', () => {
        expect(unusualJump(300, [10, 12, 9])).toBe(false)
    })
    it('flags a week far above the usual count, not ordinary ups and downs', () => {
        expect(unusualJump(120, [10, 12, 9, 11, 14, 10])).toBe(true) // usual about 11
        expect(unusualJump(30, [10, 12, 9, 11, 14, 10])).toBe(false) // under 3 times and under 30 more
        expect(unusualJump(36, [2, 3, 2, 4])).toBe(true) // 3 times and 30 more
        expect(unusualJump(25, [0, 0, 0, 0])).toBe(false) // under 30 more
    })
    it('is reported with the usual count', () => {
        const out = checkWeek([f('J', { confirmed: 120, suspected: 200, rdtTested: 150, rdtPositive: 120 })], new Map([['J', [10, 12, 9, 11, 14, 10]]]))
        expect(out.unusualJump).toMatchObject([{ id: 'J', usual: 10.5 }])
    })
})

describe('weeks before', () => {
    it('steps back across the new year', async () => {
        const { weeksBefore } = await import('../src/data/weekly')
        expect(weeksBefore('2026W2', 3)).toEqual(['2026W1', '2025W52', '2025W51'])
        expect(weeksBefore('2026W50', 2)).toEqual(['2026W49', '2026W48'])
        expect(weeksBefore('bad', 2)).toEqual([])
    })
})

describe('weekly checks stay inside the account', () => {
    it('a facility account asks only about its own facility; a district account only about facilities under it', async () => {
        const { vi } = await import('vitest')
        const { loadWeekDetail, clearWeekly } = await import('../src/data/weekly')
        const urls: string[] = []
        const grid = (rows: string[][], headers: string[]) => ({ headers: headers.map((name) => ({ name })), rows, metaData: { items: {} } })
        vi.stubGlobal('fetch', vi.fn(async (u: string) => {
            urls.push(decodeURIComponent(String(u)))
            if (String(u).includes('organisationUnits')) return Response.json({ organisationUnits: [] })
            if (String(u).includes('REPORTING_RATE')) return Response.json(grid([['Fac00000001', '100']], ['ou', 'value']))
            return Response.json(grid([], ['dx', 'ou', 'value']))
        }))
        clearWeekly()
        const fac = await loadWeekDetail('Fac00000001', true, '2026W50')
        expect(fac).toMatchObject({ expected: 1, reported: 1 })
        expect(urls.every((u) => u.includes('ou:Fac00000001') && !u.includes('LEVEL'))).toBe(true)
        expect(urls.some((u) => u.includes('organisationUnits'))).toBe(false)
        urls.length = 0
        await loadWeekDetail('Dis00000001', false, '2026W50')
        const analytics = urls.filter((u) => u.includes('analytics'))
        expect(analytics.length).toBe(3)
        expect(analytics.every((u) => u.includes('ou:Dis00000001;LEVEL-6'))).toBe(true)
        expect(urls.filter((u) => u.includes('organisationUnits')).every((u) => u.includes('path:like:Dis00000001'))).toBe(true)
        clearWeekly()
        vi.unstubAllGlobals()
    })
})
