import { expect, it, vi } from 'vitest'
import { DE, STAGES } from '../src/config/eregisters'
import { canIdentify, loadUserScope, loadDistrictRecords } from '../src/data/loader'
import { Engine } from '../src/engine/engine'
import { buildPeriods, reportingTime } from '../src/engine/periods'
import { findPeriod } from '../src/ui/Ask'
import { buildVisits, journeyPeople, selectedPerson } from '../src/ui/pages/Journeys'
import { findings, matchesTest, testFilterCounts } from '../src/ui/insights'
import { makeDataset, med, per, test, UNITS } from './helpers'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))

const people = [
    test('A', '2026-07-01', 'pos', { v: 'v1' }), test('A', '2026-07-09', 'pos', { v: 'v2' }),
    test('A', '2026-07-17', 'pos', { v: 'v3', m: 'bs' }), test('B', '2026-07-02', 'pos', { v: 'v4' }),
    test('B', '2026-07-02', 'neg', { v: 'v4', m: 'pcr' }), test('B', '2026-07-02', 'neg', { v: 'v4', m: 'bs' }), test('B', '2026-07-12', 'pos', { v: 'v5' }),
]
it('counts distinct clients across mixed pairs and excludes a non-positive PCR from RDT only', () => {
    const { repeats } = new Engine(makeDataset(UNITS, people))
    expect(testFilterCounts(repeats)).toEqual({ all: 2, bs: 1, bsRepeat: 1, rdt: 1 })
    expect(journeyPeople(repeats, 'all').find(x => x.p === 'A')?.n).toBe(2)
    expect(journeyPeople(repeats, 'bsRepeat')).toMatchObject([{ p: 'A', n: 1 }])
    expect(matchesTest(repeats.find(r => r.p === 'B')!, 'rdt')).toBe(false)
    expect(selectedPerson('B', journeyPeople(repeats, 'rdt'))).toBe('A')
    expect(selectedPerson('A', [])).toBeNull()
})

it('joins journey dates, facilities and flags to engine decisions including unparented and negative visits', () => {
    const tests = [test('A', '2026-07-01', 'neg', { v: 'v', ou: 'F2' }), test('A', '2026-07-03', 'pos', { v: 'v' }),
        test('A', '2026-07-09', 'pos', { v: null }), test('A', '2026-07-09', 'neg', { v: null }),
        test('A', '2026-07-16', 'pos', { v: null })]
    const eng = new Engine(makeDataset(UNITS, tests))
    const events = tests.map(t => ({ event: t.id, orgUnit: t.ou, occurredAt: t.d, programStage: STAGES.lab,
        dataValues: [{ dataElement: DE.testType, value: 'Malaria Test RDT' }, { dataElement: DE.result, value: t.r === 'pos' ? 'Positive' : 'Negative' },
            { dataElement: DE.parent, value: t.v ?? '' }] }))
    const visits = buildVisits(events, eng, 'A')
    expect(visits.map(v => [v.d, v.ou, v.gap, v.sameDays])).toEqual([
        ['2026-07-03', 'F1', null, []], ['2026-07-09', 'F1', 6, ['2026-07-09']],
        ['2026-07-09', 'F1', null, ['2026-07-09']], ['2026-07-16', 'F1', 7, []],
    ])
})

it('keeps explicit unloaded periods unavailable and formats the Kampala reporting date', () => {
    const p = buildPeriods(['202607'])
    for (const text of ['tests in june 2026', 'all tests last month', 'all cases last quarter']) {
        expect(findPeriod(text, p)?.months).toEqual([])
    }
    expect(findPeriod('all tests in july 2026', p)?.id).toBe('202607')
    expect(findPeriod('since july 2026', p)?.id).toBe('all')
    expect(findPeriod('since august 2026', buildPeriods(['202607', '202608', '202609']))?.months).toEqual(['202608', '202609'])
    expect(findPeriod('all tests', p)?.id).toBe('all')
    expect(findPeriod('tests', p)).toBeNull()
    expect(reportingTime(new Date('2026-07-31T21:05:00Z'))).toContain('1 Aug 2026')
})

it('rejects a counted Tracker row which cannot become a patient record', async () => {
    const res = await loadDistrictRecords({ async query({ r: { params } }) {
        const rows = params?.programStage === STAGES.lab ? [{ event: 'e', orgUnit: 'F1', occurredAt: '2026-07-04',
            dataValues: [{ dataElement: DE.testType, value: 'Malaria Test RDT' }] }] : []
        return { r: { instances: rows, pager: { total: rows.length } } }
    } }, 'D', '2026-07-15', null)
    expect(res.complete).toBe(false)
    expect(res.warnings.join(' ')).toMatch(/1.*record/)
})

const unit = (id: string, level: number) => ({ id, level, displayName: id, path: '/' + id })
const district = unit('D', 3), other = unit('E', 3), facility = unit('F', 6), national = unit('N', 1)
it.each([
    ['data view only', [district], [], [], true, ['D'], false],
    ['capture only', [], [district], [], true, ['D'], true],
    ['search only', [], [], [district], true, [], false],
    ['facility only', [], [facility], [facility], true, ['F'], true],
    ['multiple districts', [district, other], [facility], [facility], true, ['D', 'E'], true],
    ['national', [national], [facility], [district], true, ['N'], true],
    ['program read denied', [district], [district], [district], false, ['D'], false],
] as const)('documents %s dashboard, patient and identified eligibility', async (_, view, capture, search, read, roots, patient) => {
    const scope = await loadUserScope({ async query({ r }) {
        return { r: r.resource === 'me' ? { username: 'synthetic', displayName: 'Synthetic', dataViewOrganisationUnits: view,
            organisationUnits: capture, teiSearchOrganisationUnits: search } : { access: { data: { read } } } }
    } })
    expect(scope.roots.map(r => r.id)).toEqual(roots)
    expect(scope.patients).toBe(patient)
    expect(canIdentify(scope, false)).toBe(false)
    expect(canIdentify(scope, true)).toBe(patient)
})

it('keeps indexed results ordered and independent of caller sorting or duplicate months', () => {
    const meds = [med('A', '2026-08-01', 'v', undefined, { ou: 'F3' }), med('B', '2026-07-02', 'y')]
    const eng = new Engine(makeDataset(UNITS, people, meds))
    const period = per(['202607', '202608', '202607'])
    expect(eng.medsIn('D', period)).toEqual(meds)
    eng.encountersIn('D', period).reverse()
    expect(eng.encountersIn('D', period)).toEqual(eng.encounters)
})

it('reports treatment as a proportion of positive visits for a returning patient', () => {
    const eng = new Engine(makeDataset(UNITS, people.slice(0, 2), [med('A', '2026-07-01', 'v1')]))
    expect(findings(eng, 'D', per(['202607']), ['202607']).join(' ')).toMatch(/50(?:\.0)?% of positive visits/)
})
