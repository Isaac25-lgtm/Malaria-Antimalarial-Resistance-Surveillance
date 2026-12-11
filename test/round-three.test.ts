// 4 Dec 2026: repeats by drug, evidence order, map colours, the Overview alert and the patient deep dive.
import { expect, it, vi } from 'vitest'
import { DE, DETAIL, medicineGroup, STAGES } from '../src/config/eregisters'
import { Engine } from '../src/engine/engine'
import { findings, repeatAlert } from '../src/ui/insights'
import { ragOf } from '../src/ui/maps'
import { alTablets, buildVisits, courseCheck, dhaDailyMg, journeyPeople } from '../src/ui/pages/Journeys'
import { makeDataset, med, per, test, UNITS } from './helpers'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))
const ALL = per(['202607', '202608', '202609', '202610', '202611', '202612'])

it('colours places red, yellow or green by patients positive again', () => {
    const c = ragOf([5, 3, 1, 1, 0, null])
    expect([5, 3, 1, 0, null].map(c)).toEqual(['red', 'red', 'yellow', 'green', 'none'])
    expect(ragOf([2])(2)).toBe('red')
    expect(ragOf([0, 0])(0)).toBe('green')
})

it('the Overview alert counts people, slide-confirmed repeats and where they are', () => {
    const tests = [
        test('A', '2026-08-01', 'pos', { v: 'a1' }), test('A', '2026-08-15', 'pos', { v: 'a2', m: 'bs', sp: 'Plasmodium falciparum' }),
        test('B', '2026-08-01', 'pos', { v: 'b1', ou: 'F3' }), test('B', '2026-08-12', 'pos', { v: 'b2', ou: 'F3' }),
        test('C', '2026-08-01', 'pos', { v: 'c1' }),
    ]
    const eng = new Engine(makeDataset(UNITS, tests, [med('A', '2026-08-01', 'a1')]))
    const a = repeatAlert(eng, 'D', ALL)
    expect([a.people, a.pairs, a.slideConfirmed, a.slideFalciparum, a.strongest, a.coverage]).toEqual([2, 2, 1, 1, 1, 'all'])
    expect(a.places.map((x) => [x.id, x.n])).toEqual([['S1', 1], ['S2', 1]])
    expect(findings(eng, 'D', ALL, ALL.months).join(' ')).toContain('1 of 2 repeats were confirmed by a positive slide (B/s) at the return visit, 1 of them P. falciparum')
    // strongest evidence first in the journey list
    expect(journeyPeople(eng.repeats, 'all').map((x) => x.p)).toEqual(['A', 'B'])
})

it('the deep dive keeps every diagnosis, other tests, dosing and admissions, and hides sensitive results', () => {
    const tests = [test('A', '2026-08-01', 'pos', { v: 'V1' })]
    const eng = new Engine(makeDataset(UNITS, tests))
    const dv = (o: Record<string, string>) => Object.entries(o).map(([dataElement, value]) => ({ dataElement, value }))
    const events = [
        { event: 'V1', orgUnit: 'F1', occurredAt: '2026-08-01', programStage: STAGES.visit, dataValues: dv({ [DE.diagnosis]: 'Malaria,Severe Anaemia', [DETAIL.age]: '4.003', [DETAIL.weight]: '14', [DETAIL.ward]: 'General Ward', [DETAIL.admitted]: '2026-08-01', [DETAIL.transfusion]: 'Yes', [DETAIL.referralIn]: 'Yes' }) },
        { event: 'L1', orgUnit: 'F1', occurredAt: '2026-08-01', programStage: STAGES.lab, dataValues: dv({ [DE.parent]: 'V1', [DE.testType]: 'Malaria Test RDT', [DE.result]: 'Positive' }) },
        { event: 'L2', orgUnit: 'F1', occurredAt: '2026-08-01', programStage: STAGES.lab, dataValues: dv({ [DE.parent]: 'V1', [DE.testType]: 'HIV Rapid Test', [DE.result]: 'Positive' }) },
        { event: 'L3', orgUnit: 'F1', occurredAt: '2026-08-01', programStage: STAGES.lab, dataValues: dv({ [DE.parent]: 'V1', [DE.testType]: 'Pregnancy test', [DE.result]: 'Negative' }) },
        { event: 'M1', orgUnit: 'F1', occurredAt: '2026-08-01', programStage: STAGES.medicine, dataValues: dv({ [DE.parent]: 'V1', [DE.medicine]: 'M04A03501A730E', [DE.qtyGiven]: '6', [DE.qtyPrescribed]: '12', [DETAIL.dose]: '1', [DETAIL.frequency]: '2', [DETAIL.duration]: '3', [DE.notDispensedReason]: 'Out of Stock' }) },
    ]
    const [v] = buildVisits(events, eng, 'A')
    expect(v.dx).toEqual(['Malaria', 'Severe Anaemia'])
    expect([v.age, v.weight, v.flags]).toEqual([4, '14', ['Referred in']])
    expect(v.other).toEqual([{ name: 'HIV Rapid Test', result: null }, { name: 'Pregnancy test', result: 'Negative' }])
    expect(v.meds[0]).toMatchObject({ qty: '6', qtyRx: '12', freq: '2', days: '3', reason: 'Out of Stock', am: true })
    expect(v.admission).toMatchObject({ ward: 'General Ward', transfusion: 'Yes' })
})

it('AL 20/120 full course by WHO weight bands', () => {
    expect([4, 5, 14.9, 15, 24, 25, 34, 35, 35.1, 70].map(alTablets)).toEqual([null, 6, 6, 12, 12, 18, 18, 18, 24, 24]) // 35 kg sits between UCG rows: the lower course
})

it('only dihydroartemisinin products count as DHA-PPQ; other piperaquine and artesunate combinations are other ACTs', () => {
    expect(medicineGroup('M04A03507A745E')).toBe('Dihydroartemisinin/piperaquine (DHA-PPQ)')
    expect(medicineGroup('M04A03502A736E')).toBe('Other ACTs')
    expect(medicineGroup('M04A03503A737E')).toBe('Other ACTs')
    expect(medicineGroup('M04A03508A749E')).toBe('Other ACTs')
    expect(medicineGroup('M04A03303A451P')).toBe('Artesunate (severe malaria)')
    expect(medicineGroup('M04A03505A741E')).toBe('Other antimalarial')
})

it('full-course check for AL and DHA-PPQ tablets by weight, in mg', () => {
    expect([4, 5, 7.9, 8, 10.5, 11, 16.9, 17, 20, 24.9, 25, 35.9, 36, 40, 59.9, 60, 79.9, 80, 81].map(dhaDailyMg)).toEqual([null, 20, 20, 20, 30, 40, 40, 40, 40, 60, 80, 80, 80, 80, 120, 120, 160, 160, 200])
    // Synthetic example with the dispensing unit explicitly set to tablets.
    expect(courseCheck('Dihydroartemisinin/Piperaquine 20/160mg Tablet', 3, 13, 'tablet')).toEqual({ want: 120, given: 60, part: 'dihydroartemisinin' })
    expect(courseCheck('Dihydroartemisinin/Piperaquine 80mg/640mg Tablet', 3, 30, 'tablet')).toEqual({ want: 240, given: 240, part: 'dihydroartemisinin' })
    expect(courseCheck('Artemether/Lumefantrine 20mg/120mg Tablet', 24, 40, 'tablet')).toEqual({ want: 480, given: 480, part: 'artemether' })
    expect(courseCheck('Artemether/Lumefantrine 80mg/480mg Tablet', 3, 40, 'tablet')).toEqual({ want: 480, given: 240, part: 'artemether' })
    expect(courseCheck('Artemether/Lumefantrine 15mg/90mg/5ml Suspension', 60, 10, 'tablet')).toBeNull()
    expect(courseCheck('Artesunate 60mg Injection', 3, 40, 'tablet')).toBeNull()
    expect(courseCheck('Artemether/Lumefantrine 20mg/120mg Tablet', 6, 3, 'tablet')).toBeNull()
})
