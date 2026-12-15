import { buildReport } from '../src/export/model'
import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { Engine } from '../src/engine/engine'
import { assessCourse, firstVisitDoses } from '../src/engine/dosing'
import { clearDoseDetails, loadDoseDetails, visitDose } from '../src/data/doseDetails'
import { defOf } from '../src/ui/definitions'
import { AUDIT_RULES } from '../src/engine/audit'
import { PROGRAM, STAGES, DETAIL, DE } from '../src/config/eregisters'
import { toMed } from '../src/data/transform'
import { makeDataset, per, test, UNITS } from './helpers'
import { signOut, SIGN_OUT_URL } from '../src/data/signout'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))

const source = (path: string) => readFileSync(path, 'utf8')
afterEach(() => { vi.unstubAllGlobals(); clearDoseDetails() })

it('partitions people by return facility and month, including negative-only return sites', () => {
    const units = [...UNITS, { id:'D2', level:3, name:'Second district', parent:null }, { id:'F4', level:6, name:'Fourth facility', parent:'D2' }]
    const tests = [
        test('A','2026-07-30','pos'), test('A','2026-08-01','neg',{ou:'F4'}),
        test('A','2026-08-02','neg',{ou:'F4'}), test('A','2026-08-27','neg',{ou:'F4'}),
        test('A','2026-08-28','pos'), test('A','2026-08-28','neg',{ou:'F4'}),
        test('B','2026-07-30','pos'), test('B','2026-08-02','nr',{ou:'F4'}),
    ]
    const engine = new Engine(makeDataset(units, tests))
    expect(engine.patients('D2',per(['202608']))).toMatchObject({ positivePatients:0, retestedPeople:2,
        suspectedPatients:0, retestedNegative:1, retestedNoResult:1, retestVisits:4 }) // A on days 2, 3 and 28; B on day 3
    const report = buildReport(engine, 'D2', per(['202608']), ['202608'], 'Synthetic')
    expect(report.kpis.find(k => k.label.startsWith('Retested'))).toMatchObject({
        value:'2', sub:'0 positive again, 1 negative, 1 no valid result',
    })
    expect(report.findings[0].items.join(' ')).toMatch(/2 people were tested again.*0 were positive again, 1 negative and 1 had no valid result/)
    expect(engine.repeats).toHaveLength(0)
    expect(source('src/ui/pages/Repeats.tsx')).toMatch(/\.filter\([^\n]*retestedPeople/)
    expect(source('src/ui/pages/Overview.tsx')).not.toContain('of {fint(p.positivePatients)} people who tested positive')
})

const al = { code:'M04A03501A730E', dose:4, freq:2, days:3, qtyRx:24 }
it('distinguishes blank, zero and invalid quantities and weights', () => {
    expect(assessCourse([{...al, qtyGiven:-1}],50).status).toBe('unassessed')
    expect(assessCourse([{...al, qtyGiven:24}],-1,18).status).toBe('unassessed')
    expect(assessCourse([{...al, qtyGiven:'0' as any}],50)).toMatchObject({reason:'not dispensed'})
    expect(assessCourse([{...al, qtyGiven:null}],50)).toMatchObject({status:'full'})
    const event = {event:'M',trackedEntity:'P',orgUnit:'F',occurredAt:'2026-08-01',dataValues:[
        {dataElement:DE.medicine,value:al.code},{dataElement:DE.qtyGiven,value:'   '}]}
    expect(toMed(event)?.qty).toBeNull()
})

it('permits a later refresh when a visit was omitted from an earlier completed batch', async () => {
    const query = vi.fn().mockResolvedValueOnce({e:{events:[]}}).mockResolvedValueOnce({e:{events:[
        {event:'A0000000001',programStage:STAGES.visit,dataValues:[{dataElement:DETAIL.weight,value:'25'}]}]}})
    await loadDoseDetails({query},['A0000000001'],()=>'D0000000001')
    await loadDoseDetails({query},['A0000000001'],()=>'D0000000001')
    expect(visitDose('A0000000001')?.weight).toBe(25)
})

it('returns only requested dose events in expected stages and suppresses free text in numeric fields', async () => {
    const {default: worker} = await import('../deploy/cloudflare/worker.js')
    const id = 'A0000000001'
    const params = new URLSearchParams({program:PROGRAM, events:id, fields:'event,programStage,dataValues[dataElement,value]'})
    const upstream = vi.fn(async () => Response.json({pager:{total:10},events:[
        {event:id,programStage:STAGES.visit,dataValues:[{dataElement:DETAIL.age,value:'free text'},{dataElement:DETAIL.weight,value:[17]}]},
        {event:id,program:'other',programStage:STAGES.visit,dataValues:[]},
        {event:'A0000000002',programStage:STAGES.visit,dataValues:[]}
    ]}))
    vi.stubGlobal('fetch',upstream)
    const read = () => worker.fetch(new Request('https://mars.example/api/tracker/events?'+params),{})
    expect((await read()).status).toBe(403)
    expect(upstream).not.toHaveBeenCalled()
    params.set('pageSize','1')
    // the place must be named too, so eRegisters checks the account's scope for it
    expect((await read()).status).toBe(403)
    params.set('orgUnit','D0000000001')
    expect((await read()).status).toBe(403)
    params.set('orgUnitMode','DESCENDANTS')
    expect(await (await read()).json()).toEqual({events:[{event:id,programStage:STAGES.visit,dataValues:[]}]})
    expect(String((upstream.mock.calls as any[])[upstream.mock.calls.length - 1]?.[0])).toContain('orgUnit=D0000000001')
})

it('uses the eHMIS cookie path before the final two-cookie expiry even when local cleanup fails', async () => {
    const calls:string[]=[]
    vi.stubGlobal('fetch', async (url:string, init:RequestInit) => {
        expect(init.method).toBe('POST')
        calls.push(url)
        throw Error('simulated lost upstream')
    })
    await signOut({reachable:async()=>true, go:url=>calls.push(url)})
    expect(calls).toEqual(['/hmis/logout', SIGN_OUT_URL])
})

it('includes the unclassified retest outcome in the dose display and uses provisional clinical wording', () => {
    const text=source('src/ui/dose.tsx')
    expect(text).toContain('No valid retest result')
    expect(text).not.toContain('Under-dosed at the first positive visit')
    expect(defOf('Recorded course below the comparison schedule')).toBeDefined()
})

it('asks staff to verify same-day attendances and explains counts and refresh timing', () => {
    expect(AUDIT_RULES.sameDay.action).not.toMatch(/^Merge or remove/)
    expect(source('src/ui/pages/DataAudit.tsx')).not.toContain('as soon as they are entered')
    expect(defOf('Issue occurrences')).toBeDefined()
})

it('provides definitions for report sections, map measures, audit groups and both monthly test charts', () => {
    for (const key of ['Antimalarial recorded by month', 'Antimalarials given', 'Days between positives',
        'Definitions', 'Evidence', 'HMIS 105 comparison', 'Journey', 'Live checks', 'Map ranking', 'Patients',
        'People positive again within 1–28 days', 'Retested within 1–28 days', 'Map Patients positive again (1–28 days)', 'Positive by slide (B/s) on return', 'Retested by slide (B/s)', 'Antimalarial at the return visit', 'Drug at the previous positive and at the return visit', 'Positive again by drug', 'Positive again by drug and month',
        'Positive again by drug and place', 'Positive again by place', 'Species by facility', 'Stock-out days',
        'Summary by place', 'Testing by place', 'Tests by method and month', 'Data audit Laboratory',
        'Map Test positivity rate']) expect(defOf(key), key).toBeDefined()
    expect(source('src/ui/pages/Testing.tsx')).toContain('name="Tests by method and month"')
})

it('keeps an invalid dispensed quantity distinct from a blank when building a course', () => {
    const row = toMed({event:'M', trackedEntity:'P', orgUnit:'F', occurredAt:'2026-08-01', dataValues:[
        {dataElement:DE.medicine,value:al.code},{dataElement:DE.qtyGiven,value:'invalid'}]})
    expect(row).toHaveProperty('invalidQtyGiven', true)
})

it('reloads older cached records that did not preserve invalid dispensing quantities', async () => {
    const {PatientCache, memoryKV} = await import('../src/data/cache')
    const kv = memoryKV()
    const cache = new PatientCache(kv, 'synthetic')
    await cache.housekeeping()
    await cache.write({district:'D',tests:[],meds:[],syncedAt:'2026-08-01',from:'2026-07-01'})
    const box = await kv.get('d:D')
    delete box.format
    await kv.set('d:D', box)
    expect(await cache.read('D')).toBeNull()
})

it('uses the immediately preceding positive and exposes the effect of duplicate dispensing entries', () => {
    const engine = new Engine(makeDataset(UNITS, [
        test('A', '2026-07-28', 'pos', {v:'V1'}), test('A', '2026-07-30', 'pos', {v:'V2'}),
        test('A', '2026-08-03', 'neg', {v:'V3'}),
    ]))
    expect(firstVisitDoses(engine, 'D', per(['202608']), () => ({}), () => ({})).people[0].from.v).toBe('V2')
    const half = {...al, qtyGiven:12, qtyRx:12, dose:2}
    expect(assessCourse([half], 50).status).toBe('under')
    // identical lines are a possible duplicate entry: not assessed, never added into a full course (owner, 11 Dec 2026)
    expect(assessCourse([half, half], 50)).toEqual({status:'unassessed', reason:'possible duplicate entry'})
    // two different lines (a real split) are still added
    expect(assessCourse([half, {...half, qtyGiven:12, qtyRx:12, dose:2, days:3, freq:2, code:'M04A03501A731E'}], 50).status).toBe('full')
})

it('uses the resolved-test denominator in Journeys and standard indicator names in reports', () => {
    expect(source('src/ui/pages/Journeys.tsx')).toContain('among tests with a positive or negative result')
    expect(source('src/ui/pages/Report.tsx')).not.toContain("'Positivity %'")
    expect(source('src/export/model.ts')).toContain("title: 'Test positivity rate by month'")
})

it('drops reply references to missing facts even if the provider selects them', async () => {
    const {default: worker} = await import('../deploy/cloudflare/worker.js')
    vi.stubGlobal('fetch', async (url: string) => {
        if (url.includes('/api/organisationUnits/')) return Response.json({name:'Sample District'})
        if (url.includes('/api/organisationUnits?')) return Response.json({organisationUnits:[]})
        if (url.endsWith('/models')) return Response.json({data:[{id:'deepseek-chat'}]})
        return Response.json({choices:[{message:{content:JSON.stringify({answer:['[[fact:1]]','[[fact:2]]','[[note:insufficient]]']})}}]})
    })
    const r = await worker.fetch(new Request('https://mars.example/ai/ask',{method:'POST',headers:{cookie:'JSESSIONID=sample'},
        body:JSON.stringify({place:'D0000000001',period:'202608',question:'…',facts:['Unavailable synthetic statement.']})}),{DEEPSEEK_API_KEY:'test'})
    expect((await r.json()).answer).toEqual(['[[note:insufficient]]'])
})

it('preserves the 301st facility in the channel comparison and retries a failed population selection', async () => {
    const {channelPlaces} = await import('../src/ui/channel')
    const {loadPopulation, clearWeekly} = await import('../src/data/weekly')
    const {POPULATION} = await import('../src/config/ehmis')
    const sites = Array.from({length:301}, (_, i) => ({id:'F'+i, level:6, name:'Facility '+i, parent:'D'}))
    const eng = new Engine(makeDataset([{id:'D',level:3,name:'District',parent:null}, ...sites], []))
    expect(channelPlaces(eng, 'D')).toEqual(expect.arrayContaining(['F300']))
    expect(channelPlaces(eng, 'D')).toHaveLength(301)
    clearWeekly()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('temporary')).mockImplementation(async () =>
        Response.json({headers:['dx','pe','ou','value'].map(name=>({name})), rows:[[POPULATION,'2026','A','100'],[POPULATION,'2026','B','200']]})))
    try {
        await expect(loadPopulation(['A'],2026)).rejects.toThrow()
        expect((await loadPopulation(['B'],2026)).get('B')).toBe(200)
        expect((await loadPopulation(['A'],2026)).get('A')).toBe(100)
    } finally { clearWeekly() }
})

it('reads dose details only with the account\'s own place named, grouped by place, and skips records without one', async () => {
    clearDoseDetails()
    const query = vi.fn(async () => ({e:{events:[]}}))
    const place: Record<string, string> = {B0000000001:'D0000000001', B0000000002:'D0000000002', B0000000003:'D0000000001'}
    await loadDoseDetails({query},['B0000000001','B0000000002','B0000000003','B0000000004'],(id)=>place[id])
    const calls = query.mock.calls.map((c:any)=>c[0].e.params)
    expect(calls).toHaveLength(2)
    expect(calls.every((p:any)=>p.orgUnitMode==='DESCENDANTS')).toBe(true)
    expect(Object.fromEntries(calls.map((p:any)=>[p.orgUnit,p.events]))).toEqual({D0000000001:'B0000000001,B0000000003', D0000000002:'B0000000002'})
})
