// Names off (owner, 14 Dec 2026, for the presentation): no name, no way back to the named record, and no sensitive
// condition, test or medicine in a history. All values here are synthetic or option names from eRegisters.
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import antimalarials from '../src/config/antimalarials.json'
import { ANTIMALARIALS, DE, DETAIL, MALARIA_DIAGNOSES, MALARIA_TESTS, STAGES } from '../src/config/eregisters'
import { SENSITIVE_MEDICINE_NAMES, SENSITIVE_MEDICINES, SENSITIVE_TERMS } from '../src/config/privacy'
import { anonId } from '../src/data/transform'
import { Engine } from '../src/engine/engine'
import { HiddenDetails, HiddenName, PersonCell } from '../src/ui/people'
import { buildVisits, RecordLink } from '../src/ui/pages/Journeys'
import { makeDataset, test, UNITS } from './helpers'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))
const dv = (values: Record<string, string>) => Object.entries(values).map(([dataElement, value]) => ({ dataElement, value }))
const ev = (event: string, programStage: string, values: Record<string, string>) => ({ event, programStage, orgUnit: 'F1', occurredAt: '2026-08-01', dataValues: dv(values) })
const ARV = 'M01A01105A811E'
const AL = Object.keys(antimalarials)[0]
const history = [
    ev('V1', STAGES.visit, { [DE.diagnosis]: 'Malaria,Known HIV,Pneumonia', [DETAIL.symptoms]: 'Headache,Penile discharge', [DETAIL.ward]: 'TB ward', [DETAIL.dischargeDx]: 'Syphilis,Severe Anaemia', [DETAIL.admitted]: '2026-08-01' }),
    ev('L1', STAGES.lab, { [DE.parent]: 'V1', [DE.testType]: 'Malaria Test RDT', [DE.result]: 'Positive' }),
    ev('L2', STAGES.lab, { [DE.parent]: 'V1', [DE.testType]: 'HIV test', [DE.result]: 'Reactive' }),
    ev('L3', STAGES.lab, { [DE.parent]: 'V1', [DE.testType]: 'Glucose', [DE.result]: 'Normal' }),
    ev('M1', STAGES.medicine, { [DE.parent]: 'V1', [DE.medicine]: AL, [DE.qtyGiven]: '24' }),
    ev('M2', STAGES.medicine, { [DE.parent]: 'V1', [DE.medicine]: ARV, [DE.qtyGiven]: '30' }),
]
const SECRET = /HIV|Penile|TB ward|Syphilis|Reactive|M01A01105A811E/

describe('what counts as sensitive', () => {
    it.each(['Known HIV', 'New HIV', 'Kaposi Sarcoma', 'Cryptoccocal Meningitis', 'Other Sexually Transmitted Infections', 'Urethral discharges',
        'Hepatitis B', 'Presumptive MDR TB Cases', 'Leprosy', 'Schizophrenia', 'Other Adult Mental Disorders', 'Epilepsy Known', 'Alcohol Use Disorder',
        'Injuries due to Gender based violence', 'Child abuse and Neglect', 'Attempted Suicide or Self harm', 'Abortions due to other causes',
        'TB LAM', 'CD8', 'Pregnancy test', 'TST', 'Psychiatric ward', 'Penile discharge'])('hides %s', (x) => expect(SENSITIVE_TERMS.test(x)).toBe(true))
    it.each([...MALARIA_DIAGNOSES, 'Severe Malaria', 'Suspect Malaria Treatment failure on AL', ...Object.keys(MALARIA_TESTS), 'Pneumonia', 'Severe Anaemia',
        'Typhoid Fever', 'Altered mental status', 'Convulsions  seizures', 'Headache', 'Full blood count', 'Glucose', 'General Ward', 'Paediatrics ward'])(
        'keeps %s', (x) => expect(SENSITIVE_TERMS.test(x)).toBe(false))
    it('lists sensitive medicines by code and never an antimalarial', () => {
        expect(SENSITIVE_MEDICINES.size).toBeGreaterThan(250)
        expect(SENSITIVE_MEDICINES.has(ARV)).toBe(true)
        for (const [code, name] of Object.entries(ANTIMALARIALS)) {
            expect(SENSITIVE_MEDICINES.has(code), name).toBe(false)
            expect(SENSITIVE_MEDICINE_NAMES.test(name), name).toBe(false)
        }
        for (const name of ['Paracetamol 500mg Tablet', 'Amoxicillin 250mg Capsule', 'Diethylcarbamazine citrate 100mg Tablet']) expect(SENSITIVE_MEDICINE_NAMES.test(name)).toBe(false)
    })
})

describe('the gateway', async () => {
    const worker = (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
    afterEach(() => vi.unstubAllGlobals())
    const journey = async (on: string) => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ pager: { total: history.length }, instances: history })))
        const params = new URLSearchParams({ orgUnit: 'District001', orgUnitMode: 'DESCENDANTS', program: 'ueBhWkWll5v', trackedEntity: 'Synthetic01', fields: 'event,programStage,orgUnit,occurredAt,dataValues[dataElement,value]' })
        const r = await worker.fetch(new Request('https://mars.example/api/tracker/events?' + params), { MARS_IDENTIFIED: on })
        expect(r.status).toBe(200)
        return r.text()
    }
    it('drops sensitive entries before they reach the browser and keeps the malaria record', async () => {
        const body = await journey('0')
        expect(body).not.toMatch(SECRET)
        for (const kept of ['Malaria,Pneumonia', 'Malaria Test RDT', 'Positive', 'Glucose', 'Severe Anaemia', AL]) expect(body).toContain(kept)
        expect(await journey('1')).toMatch(SECRET)
    })
    it('ships with names off', () => {
        expect(readFileSync('deploy/cloudflare/wrangler.jsonc', 'utf8')).toMatch(/"MARS_IDENTIFIED":\s*"0"/)
    })
})

describe('the screen', () => {
    const eng = new Engine(makeDataset(UNITS, [test('A', '2026-08-01', 'pos', { v: 'V1' })]))
    it('builds the same history without the gateway', () => {
        const off = JSON.stringify(buildVisits(history as any, eng, 'A'))
        expect(off).not.toMatch(SECRET)
        expect(off).toContain('Pneumonia')
        expect(JSON.stringify(buildVisits(history as any, eng, 'A', true))).toMatch(SECRET)
    })
    it('shows a blurred bar and the anonymous ID in place of a name, with nothing behind the blur', () => {
        const cell = renderToStaticMarkup(createElement(PersonCell, { p: 'A', on: false }))
        expect(cell).toContain(anonId('A'))
        expect(cell).toContain('Name hidden')
        const bar = renderToStaticMarkup(createElement(HiddenName))
        expect(bar.replace(/<[^>]+>/g, '')).toBe('')
        const details = renderToStaticMarkup(createElement(HiddenDetails))
        for (const label of ['Name', 'Phone', 'Village', 'Date of birth']) expect(details).toContain(label)
    })
    it('offers the link to the named eRegisters record only when names are on', () => {
        const link = (on: boolean) => renderToStaticMarkup(createElement(RecordLink, { person: 'Synthetic01', orgUnit: 'F1', identified: on }))
        expect(link(false)).toBe('')
        expect(link(true)).toContain('Synthetic01')
    })
})
