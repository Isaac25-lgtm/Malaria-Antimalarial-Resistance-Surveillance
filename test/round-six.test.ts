import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { DE, DETAIL, PROGRAM, STAGES } from '../src/config/eregisters'
import { SENSITIVE_MEDICINE_NAMES, withoutSensitive } from '../src/config/privacy'
import { loadJourney } from '../src/data/loader'
import { clearDoseDetails, loadDoseDetails } from '../src/data/doseDetails'
import { anonId } from '../src/data/transform'
import { assessCourse, firstVisitDoses } from '../src/engine/dosing'
import { Engine } from '../src/engine/engine'
import { buildReport } from '../src/export/model'
import { buildDocx } from '../src/export/docx'
import { buildPptx } from '../src/export/pptx'
import { buildXlsx } from '../src/export/xlsx'
import { makeDataset, med, per, test, UNITS } from './helpers'

afterEach(() => { vi.unstubAllGlobals(); clearDoseDetails() })
const person = 'Synthetic01'
const period = per(['202608'])
const engine = new Engine(makeDataset(UNITS, [
    test(person, '2026-08-01', 'pos', { v: 'V1' }),
    test(person, '2026-08-10', 'pos'),
], [med(person, '2026-08-01', 'V1', undefined, { id: 'M1', ou: 'F2' })]))

it('checks all Office XML and relationships for patient references and verifies the MARS label', async () => {
    const model = buildReport(engine, 'D', period, period.months, 'Synthetic presenter')
    for (const file of [await buildDocx(model, []), await buildPptx(model), await buildXlsx(model)]) {
        const archive = await JSZip.loadAsync(await file.arrayBuffer())
        const xml = (await Promise.all(archive.file(/\.(xml|rels)$/).map(entry => entry.async('text')))).join(' ')
        expect(xml.includes(person)).toBe(false)
        expect(xml.includes(anonId(person))).toBe(true)
        expect(xml.includes('trackedEntity=')).toBe(false)
    }
}, 30000)

it('warns before exporting and attributes recorded suspicions to the source', () => {
    expect(readFileSync('src/export/ExportMenu.tsx','utf8')).toContain('dates and facilities')
    expect(readFileSync('src/ui/pages/Journeys.tsx','utf8')).toContain('Diagnosis recorded in eRegisters')
})

it('keeps a comma-bearing ward and malaria while suppressing sensitive values under ordinary headings', () => {
    const ward = { dataElement: DETAIL.ward, value: 'Ear, Nose and Throat (ENT)' }
    const values = [ward, { dataElement: DE.diagnosis, value: 'Malaria,Domestic violence,Pregnancy complications' },
        { dataElement: DE.result, value: 'HIV reactive' }, { dataElement: DETAIL.outcome, value: 'TB referral' }]
    expect(withoutSensitive(values)).toEqual([ward, { dataElement: DE.diagnosis, value: 'Malaria' }])
    for (const value of ['Pregnancy complications','Cervical cancer','Urogenital cancer','Mpox','Monkeypox','Rape','Sexual assault'])
        expect(withoutSensitive([{dataElement: DE.diagnosis, value}]), value).toEqual([])
})

it('checks additional medicine labels independently of the static code list', () => {
    for (const name of ['Benzhexol','Benztropine','Clonazepam','Zolpidem','Flunitrazepam','Tetrabenazine',
        'Linezolid','Fluconazole','Co-trimoxazole','Cotrimoxazole','Oxytocin','Carboprost','Dinoprostone','Progesterone'])
        expect(SENSITIVE_MEDICINE_NAMES.test(name), name).toBe(true)
})

it('requires scoped histories and withholds unresolved or sensitive product codes at the gateway', async () => {
    const { default: worker } = await import('../deploy/cloudflare/worker.js')
    const params = new URLSearchParams({ program: PROGRAM, trackedEntity: person, fields: 'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]' })
    const request = () => worker.fetch(new Request('https://mars.example/api/tracker/events?' + params), { MARS_IDENTIFIED: '0' })
    const events = ['NEWONE', 'NEWTWO', 'NEWTHREE'].map((value, i) => ({
        event: 'E' + i, programStage: STAGES.medicine, dataValues: [{ dataElement: DE.medicine, value }],
    }))
    let offline = false
    vi.stubGlobal('fetch', async (url: string) => {
        if (!url.includes('/options?')) return Response.json({ events })
        if (offline) throw Error('unavailable')
        return Response.json({ options: [{code:'NEWONE',name:'Clonazepam'}, {code:'NEWTWO',name:'Paracetamol'}] })
    })
    expect((await request()).status).toBe(403)
    params.set('orgUnit','District001')
    params.set('orgUnitMode','DESCENDANTS')
    const body = await (await request()).text()
    expect(body).not.toMatch(/NEWONE|NEWTHREE/)
    expect(body).toContain('NEWTWO')
    offline = true
    expect(await (await request()).text()).not.toMatch(/NEWONE|NEWTWO|NEWTHREE/)
})

it('loads each real account root separately and keeps only its own history rows', async () => {
    const calls: string[] = []
    const query = vi.fn(async ({r}: any) => {
        calls.push(r.params.orgUnit)
        const ou = r.params.orgUnit === 'D' ? 'F1' : 'F4'
        return {r:{pager:{total:2},events:[{event:ou,orgUnit:ou},{event:'other',orgUnit:'OUT'}]}}
    })
    const units = makeDataset([...UNITS, {id:'F4',level:6,parent:null,name:'Other'}], []).units
    const result = await loadJourney({query}, person, ['D','F4'], units)
    expect(calls).toEqual(['D','F4'])
    expect(result.map(r => r.orgUnit)).toEqual(['F1','F4'])
})

it('places medicine and visit independently and reconciles unassessed counts', () => {
    const summary = firstVisitDoses(engine,'D',period,()=>undefined,()=>undefined)
    expect(summary.places).toEqual({V1:'F1',M1:'F2'})
    for (const group of [summary.pos,summary.neg,summary.none])
        expect(group.assessed + Object.values(group.reasons).reduce((sum,n) => sum+n,0)).toBe(group.people)
})

it('batches by place, skips unknown sites and splits at fifty', async () => {
    const ids = Array.from({length:53}, (_,i) => String(i))
    const calls: [string,number][] = []
    const query = vi.fn(async ({e}:any) => { calls.push([e.params.orgUnit,e.params.pageSize]); return {e:{events:[]}} })
    await loadDoseDetails({query}, ids, id => id === '52' ? undefined : id === '51' ? 'B' : 'A')
    expect(calls).toEqual([['A',50],['A',1],['B',1]])
})

it('distinguishes all six dispensing fields while retaining the quantity equation', () => {
    const line = {code:'M04A03501A730E',qtyGiven:12,qtyRx:12,dose:2,freq:2,days:3}
    for (const difference of [{code:'M04A03501A731E'},{qtyGiven:11},{qtyRx:13}])
        expect(assessCourse([line,{...line,...difference}],50)).toMatchObject({givenMg:difference.qtyGiven ? 460 : 480})
    for (const difference of [{dose:4},{freq:4},{days:6}]) {
        const split = {...line,qtyRx:24}
        expect(assessCourse([split,{...split,...difference}],50)).toMatchObject({givenMg:480})
    }
})

it('rejects detached branches when choosing the assigned dose scope', async () => {
    const { assignedRoot } = await import('../src/data/loader')
    const units = makeDataset(UNITS, []).units
    expect(assignedRoot(units, ['D'], 'F1')).toBe('D')
    expect(assignedRoot(units, ['S1','S2'], 'F3')).toBe('S2')
    expect(assignedRoot(units, ['D'], 'unknown')).toBeUndefined()
    expect(assignedRoot(units, ['D'], '__mine__')).toBeUndefined()
    units.S1.parent = 'missing'
    expect(assignedRoot(units, ['D'], 'F1')).toBeUndefined()
})

it('distinguishes shivering from HIV and keeps the screening abbreviation', () => {
    const symptom = {dataElement:DETAIL.symptoms, value:'Shivering'}
    expect(withoutSensitive([symptom])).toEqual([symptom])
    expect(withoutSensitive([{dataElement:DE.testType,value:'HIV1/2'}])).toEqual([])
})

it('shows malaria in pregnancy as malaria while names are off, and says the history is incomplete', async () => {
    const dx = (value: string) => [{ dataElement: DE.diagnosis, value }]
    expect(withoutSensitive(dx('Malaria in Pregnancy'))).toEqual(dx('Malaria'))
    expect(withoutSensitive(dx('Malaria,Malaria in Pregnancy,Pneumonia'))).toEqual(dx('Malaria,Pneumonia'))
    expect(withoutSensitive([{ dataElement: DETAIL.dischargeDx, value: 'Malaria in Pregnancy,Known HIV' }])).toEqual([{ dataElement: DETAIL.dischargeDx, value: 'Malaria' }])
    const { projectEvents } = await import('../deploy/cloudflare/worker.js')
    const page = { events: [{ event: 'V1', programStage: STAGES.visit, orgUnit: 'F1', occurredAt: '2026-08-01', dataValues: dx('Malaria in Pregnancy') }] }
    const params = new URLSearchParams({ trackedEntity: person })
    expect(JSON.stringify(projectEvents(page, params))).not.toContain('Pregnancy')
    expect(JSON.stringify(projectEvents(page, params, true))).toContain('Malaria in Pregnancy')
    expect(readFileSync('src/ui/pages/Journeys.tsx', 'utf8')).toContain('sensitive conditions, tests and medicines are left out')
})
