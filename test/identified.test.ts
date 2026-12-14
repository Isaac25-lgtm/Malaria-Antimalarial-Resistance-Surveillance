// Identified display (owner, 4 Dec 2026): names and every detail while developing; anonymous IDs again when switched off.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DE, PERSON_ATTRIBUTES, PROGRAM, STAGES } from '../src/config/eregisters'
import { loadPeople, PERSON_FIELDS, personDetail, personLabel, toPerson } from '../src/data/people'
import { anonId } from '../src/data/transform'
import { Engine } from '../src/engine/engine'
import { buildReport } from '../src/export/model'
import { buildVisits, courseCheck, tabletUnit } from '../src/ui/pages/Journeys'
import { makeDataset, per, test, UNITS } from './helpers'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))

describe('gateway: listed people', async () => {
    const worker = (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
    const env = (on: boolean) => ({ MARS_IDENTIFIED: on ? '1' : '0', MARS_HMIS_CHECK: '0', ASSETS: { fetch: async () => new Response('asset') } })
    afterEach(() => vi.unstubAllGlobals())
    const call = (q: Record<string, string>, on = true) => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
        return worker.fetch(new Request('https://mars.example/api/tracker/trackedEntities?' + new URLSearchParams(q)), env(on))
    }
    const ids = Array.from({ length: 50 }, (_, i) => 'A' + String(i).padStart(10, '0'))
    const ok = { trackedEntities: ids.slice(0, 3).join(','), program: PROGRAM, fields: PERSON_FIELDS, pageSize: '3' }

    it('allows up to 50 exact people with attributes only, and only when identified display is on', async () => {
        expect((await call(ok)).status).toBe(200)
        expect((await call({ ...ok, trackedEntities: ids.join(','), pageSize: '50' })).status).toBe(200)
        expect((await call(ok, false)).status).toBe(403)
    })
    it.each([
        ['more than 50 people', { trackedEntities: [...ids, 'Z0000000000'].join(','), pageSize: '50' }],
        ['a wildcard field list', { fields: '*' }],
        ['enrollments and events', { fields: 'trackedEntity,attributes,enrollments' }],
        ['another program', { program: 'AbCdEfGhIjK' }],
        ['a search by org unit', { orgUnit: 'aBrjuZk0W31' }],
        ['a filter on names', { filter: `${PERSON_ATTRIBUTES.firstName}:like:a` }],
        ['a malformed ID', { trackedEntities: 'abc' }],
        ['a page larger than 50', { pageSize: '1000' }],
        ['no IDs', { trackedEntities: '' }],
    ])('refuses %s', async (_, over) => {
        expect((await call({ ...ok, ...over } as Record<string, string>)).status).toBe(403)
    })
})

describe('people', () => {
    const attrs = [
        { attribute: PERSON_ATTRIBUTES.firstName, displayName: 'MR - First name', value: 'Akello' },
        { attribute: PERSON_ATTRIBUTES.surname, displayName: 'MR - Surname', value: 'Grace' },
        { attribute: PERSON_ATTRIBUTES.sex, displayName: 'MR - Sex', value: 'Female' },
        { attribute: PERSON_ATTRIBUTES.dob, displayName: 'MR - Date of Birth', value: '2022-06-01' },
        { attribute: PERSON_ATTRIBUTES.village, displayName: 'MR - Address (Village)', value: 'Synthetic village' },
        { attribute: 'XXXXXXXXXXX', displayName: 'MR: Age at Registration', value: '' },
    ]
    it('builds a name, age from date of birth, and every labelled attribute', () => {
        const x = toPerson(attrs, '2026-12-04')
        expect([x.name, x.sex, x.age, x.village]).toEqual(['Akello Grace', 'Female', 4, 'Synthetic village'])
        expect(x.all.map((a) => a.label)).toEqual(['First name', 'Surname', 'Sex', 'Date of Birth', 'Address (Village)'])
    })
    it('reads listed people 50 at a time and shows names only when identified display is on', async () => {
        const ids = Array.from({ length: 60 }, (_, i) => 'P' + String(i).padStart(10, '0'))
        const calls: any[] = []
        const eng = {
            query: async (q: any) => {
                calls.push(q.t.params)
                return { t: { trackedEntities: q.t.params.trackedEntities.split(',').map((t: string) => ({ trackedEntity: t, attributes: attrs })) } }
            },
        }
        expect(await loadPeople(eng as any, ids, '2026-12-04')).toBe(60)
        expect(calls.map((c) => c.trackedEntities.split(',').length)).toEqual([50, 10])
        expect(calls[0]).toMatchObject({ program: PROGRAM, fields: PERSON_FIELDS, pageSize: 50 })
        expect(await loadPeople(eng as any, ids, '2026-12-04')).toBe(0)
        expect(personLabel(ids[0], true)).toBe('Akello Grace')
        expect(personLabel(ids[0], false)).toBe(anonId(ids[0]))
        expect(personDetail(ids[0])).toBe('Female · 4 yrs · Synthetic village')
    })
})

it('with identified display on, the journey hides nothing; off, sensitive tests are left out', () => {
    const eng = new Engine(makeDataset(UNITS, [test('A', '2026-08-01', 'pos', { v: 'V1' })]))
    const ev = (event: string, stage: string, dv: Record<string, string>) => ({ event, orgUnit: 'F1', occurredAt: '2026-08-01', programStage: stage, dataValues: Object.entries(dv).map(([dataElement, value]) => ({ dataElement, value })) })
    const events = [
        ev('V1', STAGES.visit, { [DE.diagnosis]: 'Malaria' }),
        ev('L2', STAGES.lab, { [DE.parent]: 'V1', [DE.testType]: 'HIV Rapid Test', [DE.result]: 'Negative' }),
    ]
    expect(buildVisits(events, eng, 'A')[0].other).toEqual([])
    expect(buildVisits(events, eng, 'A', true)[0].other).toEqual([{ name: 'HIV Rapid Test', result: 'Negative' }])
})

it('exports name patients only when given a label', () => {
    const tests = [test('A', '2026-08-01', 'pos'), test('A', '2026-08-15', 'pos')]
    const eng = new Engine(makeDataset(UNITS, tests))
    const all = per(['202608'])
    const anon = buildReport(eng, 'D', all, all.months, 'Synthetic')
    const named = buildReport(eng, 'D', all, all.months, 'Synthetic', () => 'Akello Grace')
    const rows = (m: typeof anon) => m.tables.find((t) => t.title.startsWith('Patients positive again'))!
    expect(rows(anon).title).toContain('(anonymous IDs)')
    expect(rows(anon).rows[0][1].v).toBe(anonId('A'))
    expect(rows(named).title).not.toContain('anonymous')
    expect(rows(named).rows[0][1].v).toBe('Akello Grace')
    expect([anon.identified, named.identified]).toEqual([false, true])
})

it('treats a quantity as tablets only when the record agrees with itself (live check, 4 Dec 2026)', () => {
    expect(tabletUnit({ dose: '1', freq: '1', days: '3', qtyRx: '3' })).toBe('tablet')
    expect(tabletUnit({ dose: '0.5', freq: '1', days: '3', qtyRx: '1.5' })).toBe('tablet')
    expect(tabletUnit({ dose: '4', freq: '2', days: '3', qtyRx: '144' })).toBeUndefined()
    expect(tabletUnit({ dose: '1', freq: '1', days: undefined, qtyRx: '3' })).toBeUndefined()
    const dha = 'Dihydroartemisinin/Piperaquine 20/160mg Tablet'
    expect(courseCheck(dha, '3', 13, tabletUnit({ dose: '1', freq: '1', days: '3', qtyRx: '3' }))).toEqual({ want: 120, given: 60, part: 'dihydroartemisinin' })
    expect(courseCheck(dha, '3', 13, tabletUnit({ dose: '1', freq: '1', days: '3', qtyRx: '9' }))).toBeNull()
})
