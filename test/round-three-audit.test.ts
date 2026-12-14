import { expect, it, vi } from 'vitest'
import { ANTIMALARIALS, DE, DETAIL, HIDDEN_RESULTS, medicineGroup, STAGES } from '../src/config/eregisters'
import { Engine, repeatSlideNote } from '../src/engine/engine'
import { buildReport } from '../src/export/model'
import { repeatAlert, findings } from '../src/ui/insights'
import { mapAreas, metricValue, ragOf } from '../src/ui/maps'
import { buildVisits, courseCheck } from '../src/ui/pages/Journeys'
import { factTag, resolveFactLine } from '../src/ai/factReferences'
import geometry from '../src/assets/geometry.json'
import { makeDataset, per, test, UNITS } from './helpers'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))
const july = per(['202607'])
const dv = (values: Record<string, string>) => Object.entries(values).map(([dataElement, value]) => ({ dataElement, value }))
it.each(['HCV antibody', 'CD4 count', 'Viral Load', 'Gonorrhoea culture', 'Chlamydia NAAT', 'HBV DNA', 'HIV DNA PCR'])('suppresses sensitive test family %s', type => {
    expect(HIDDEN_RESULTS.test(type)).toBe(true)
})
it('minimizes the normal synthetic journey envelope before it is returned', async () => {
    const { projectEvents } = await import('../deploy/cloudflare/worker.js')
    const values = dv({ [DE.testType]: 'HCV antibody', [DE.result]: 'synthetic-result', unused: 'synthetic-private' })
    const page = { pager: { total: 1, pageCount: 1 }, instances: [{ event: 'sample', orgUnit: 'F1', programStage: STAGES.lab,
        attributes: [{ value: 'synthetic-attribute' }], dataValues: values }] }
    const projected = projectEvents(page, new URLSearchParams({ trackedEntity: 'Synthetic01', fields: 'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]' }))
    expect(projected.instances[0].dataValues).toEqual([])
    expect(projected.instances[0]).not.toHaveProperty('attributes')
    expect(projected.pager.total).toBe(1)
})
it('retains an admission without a diagnosis and follows an explicit link to an unparented lab', () => {
    const eng = new Engine(makeDataset(UNITS, []))
    const v = buildVisits([
        { event: 'V', orgUnit: 'F1', occurredAt: '2026-07-01', programStage: STAGES.visit, dataValues: dv({ [DETAIL.ward]: 'Synthetic ward', [DETAIL.age]: '10.005' }) },
        { event: 'L', orgUnit: 'F1', occurredAt: '2026-07-02', programStage: STAGES.lab, dataValues: dv({ [DE.testType]: 'Malaria Test RDT' }) },
        { event: 'M', orgUnit: 'F2', occurredAt: '2026-07-03', programStage: STAGES.medicine, dataValues: dv({ [DE.parent]: 'L', [DE.medicine]: 'M04A03501A730E' }) },
    ], eng, 'A')
    expect(v.map(x => x.key)).toEqual(['V','test:L'])
    expect(v[0].ageRecorded).toBe('10.005')
    expect(v[1]).toMatchObject({ ou: 'F1', d: '2026-07-02', meds: [{ code: 'M04A03501A730E' }] })
})
it('withholds dose interpretation for unspecified dispensing units and unverified extreme weights', () => {
    const name = ANTIMALARIALS.M04A03501A730E
    expect(courseCheck(name, 1, 20)).toBeNull()
    for (const kg of [0.5, 300, 18000]) expect(courseCheck(name, 1, kg, 'tablet')).toBeNull()
})
it('keeps unknown slide results distinct from negatives in export and evidence wording', () => {
    const eng = new Engine(makeDataset(UNITS,[test('A','2026-07-01','pos'),test('A','2026-07-10','pos',{v:'v'}),
        test('A','2026-07-10','ind',{v:'v',m:'bs'})]))
    expect(repeatSlideNote(eng.repeats[0])).toMatch(/positive result/i)
    const report = buildReport(eng,'D',july,july.months,'Synthetic')
    expect(JSON.stringify(report.tables)).not.toContain('slide negative')
    const facts = findings(eng,'D',july,july.months)
    for (const [i, line] of facts.entries()) expect(resolveFactLine(factTag(i),facts,new Set(facts))).toBe(line)
})
const [d1,d2] = geometry.districts.slice(0,2).map(d => d.id)
const roots = [{ id:'N',level:1,name:'N' },{id:'R1',level:2,name:'Region one',parent:'N'},{id:'R2',level:2,name:'Region two',parent:'N'},
    {id:d1,level:3,name:'District one',parent:'R1'},{id:d2,level:3,name:'District two',parent:'R2'},
    {id:'F1',level:6,name:'One',parent:d1},{id:'F2',level:6,name:'Two',parent:d2}]
it.each([{loaded:[]},{loaded:[d1]},{loaded:[d1,d2]}])('scopes map and alerts to selected facilities and covered districts ($loaded)', ({loaded}) => {
    const eng = new Engine(makeDataset(roots, [], [], undefined, { patientDistricts: loaded, points:{ F1:[33,2], F2:[34,2] } }))
    expect(mapAreas(eng,'R1').ids).toEqual([d1])
    expect(mapAreas(eng,'F1').ids).toEqual(['F1'])
    expect(repeatAlert(eng,'N',july)).toMatchObject({ loadedDistricts:loaded.length,districts:2,observed:false })
    expect(metricValue(eng,'F1',july,'suspected')).toBeNull()
})
it('handles narrower account roots and low-count ties', () => {
    const eng = new Engine(makeDataset([{id:'F1',level:6,name:'One'}],[test('A','2026-07-01','pos'),test('A','2026-07-10','pos')],
        [],undefined,{patientRoots:['F1'],patientDistricts:['F1']}))
    expect(repeatAlert(eng,'F1',july)).toMatchObject({ observed:true,people:1,places:[{id:'F1',n:1}] })
    expect([null,0,1].map(ragOf([null,0,0,1,1,1]))).toEqual(['none','green','red'])
})


it('checks all catalogue codes against hand-labelled medicine classes and tablet strengths', () => {
    const groups: Record<string,string> = {
        'Artemether/lumefantrine (AL)': 'M04A03501A733E M04A03501A732E M04A03501A731E M04A03501A730E M04A03501A734E M04A03501A735E',
        'Dihydroartemisinin/piperaquine (DHA-PPQ)': 'M030191738E M030191736E M04A03507A747E M04A03507A744E M04A03507A745E M04A03507A746E M030190701E',
        'Other ACTs': 'M04A03508A749E M04A03508A750E M04A03508A748E M04A03502A736E M04A03503A737E M04A03503A738E M04A03504A740E M04A03504A739E',
        'Artemether injection': 'M04A03302A448P M04A03302A446P M04A03302A462P M04A03302A447P',
        'Artesunate (severe malaria)': 'M04A03303B720R M04A03303A452P M04A03303A454R M04A03303A450P M04A03303A453R M04A03303A451P',
        'Quinine': 'M04A03308A466P M04A03308A465E M04A03308A467E M04A03310A469P M04A03312A471E M04A03311A470E M04A03309A468E',
        'Other antimalarial': 'M04A03301A444P M04A03301A445P M04A03301A449P M04A03505A741E M04A03506A742E M04A03304A456P M04A03304A455E M04A03304A459P M04A03304A458E M04A03304A457E M04A03307A464E',
    }
    const legacy = 'Dihydroartemisinin piperaquine 20 160 mg'
    const expected = Object.fromEntries(Object.entries(groups).flatMap(([group, codes]) => codes.split(' ').map(code=>[code,group])))
    expected[legacy] = 'Dihydroartemisinin/piperaquine (DHA-PPQ)'
    expect(Object.keys(expected).sort()).toEqual(Object.keys(ANTIMALARIALS).sort())
    const strengths: Record<string, number> = { M04A03501A730E:20, M04A03501A731E:20, M04A03501A734E:40, M04A03501A735E:80,
        M030191736E:80, M04A03507A747E:120, M04A03507A744E:30, M04A03507A745E:40, M04A03507A746E:60, M030190701E:20, [legacy]:20 }
    for (const [code, name] of Object.entries(ANTIMALARIALS)) {
        expect(medicineGroup(code), code).toBe(expected[code])
        expect(courseCheck(name,1,20,'tablet')?.given,code).toBe(strengths[code])
    }
})

it('uses an explicit negative annotation only for a recorded negative slide', () => {
    const engine = new Engine(makeDataset(UNITS,[test('A','2026-07-01','pos'),test('A','2026-07-10','pos',{v:'v'}),
        test('A','2026-07-10','neg',{v:'v',m:'bs'})]))
    expect(repeatSlideNote(engine.repeats[0])).toBe('slide negative')
})
it('looks up the map count without calculating unrelated clinical measures for each marker', () => {
    const eng = new Engine(makeDataset(UNITS,[test('A','2026-07-01','pos'),test('A','2026-07-10','pos')]))
    const summary = vi.spyOn(eng, 'patients')
    expect(metricValue(eng,'F1',july,'suspected')).toBe(1)
    expect(summary).not.toHaveBeenCalled()
})

// Anonymous display: the gateway trims a journey to the fields MARS shows and leaves out sensitive tests.
// Identified display (owner, 4 Dec 2026: "dont strip anything"): every recorded value reaches the browser.
it.each([
    ['0', false],
    ['1', true],
])('journey projection at the gateway with MARS_IDENTIFIED=%s', async (identified, everything) => {
    const { default: worker } = await import('../deploy/cloudflare/worker.js')
    const values = [
        { event:'L1', programStage:STAGES.lab, dataValues:dv({ [DE.testType]:'Malaria Test RDT', [DE.result]:'Positive' }) },
        { event:'L2', programStage:STAGES.lab, dataValues:dv({ [DE.testType]:'CD4 count', [DE.result]:'synthetic-restricted' }) },
        { event:'V', programStage:STAGES.visit, dataValues:dv({ [DE.diagnosis]:'Synthetic diagnosis', [DETAIL.weight]:'12', unused:'synthetic-extra' }) },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ pager:{total:3},instances:values })))
    try {
        const params = new URLSearchParams({ orgUnit: 'District001', orgUnitMode: 'DESCENDANTS', program:'ueBhWkWll5v', trackedEntity:'Synthetic01', fields:'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]' })
        const response = await worker.fetch(new Request('https://mars.example/api/tracker/events?' + params), { MARS_IDENTIFIED:identified })
        expect(response.status).toBe(200)
        const body = await response.text()
        expect(body.includes('synthetic-restricted')).toBe(everything)
        expect(body.includes('synthetic-extra')).toBe(everything)
        expect(body).toContain('Positive')
        expect(body).toContain('Synthetic diagnosis')
    } finally { vi.unstubAllGlobals() }
})

it('can assess an explicitly recorded tablet quantity but never assumes pack size', () => {
    const name = ANTIMALARIALS.M04A03501A730E
    expect(courseCheck(name, '3 tablets', 20)?.given).toBe(60)
    expect(courseCheck(name, '3 packs', 20)).toBeNull()
    expect(courseCheck(name, '3', 20)).toBeNull()
})
