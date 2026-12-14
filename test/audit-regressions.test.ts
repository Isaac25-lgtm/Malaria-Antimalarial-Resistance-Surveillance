import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { DE, HMIS105, STAGES, STOCK } from '../src/config/eregisters'
import { memoryKV, PatientCache } from '../src/data/cache'
import { loadDataset, loadJourney, pullEvents, type DataEngineLike, type UserScope } from '../src/data/loader'
import { Engine } from '../src/engine/engine'
import { buildReport } from '../src/export/model'
import { Panel } from '../src/ui/panels'
import { findings } from '../src/ui/insights'
import { makeDataset, per, test, UNITS } from './helpers'

vi.mock('../src/ui/store', () => ({ useStore: () => ({ go: () => {} }) }))

const month = per(['202607'])
const scope: UserScope = { username: 'audit', displayName: 'Synthetic account', roots: [{ id: 'D', name: 'District', level: 3 }], patients: false }
const grid = (names: string[], rows: string[][]) => ({ headers: names.map((name) => ({ name })), rows })
const now = new Date('2026-07-15T12:00:00Z')

function analyticsServer(opts: { fail?: boolean; stock?: string[][]; facilityOnly?: boolean } = {}): DataEngineLike {
    return {
        async query({ r: { resource, params } }) {
            if (resource === 'organisationUnits') {
                const filter = params?.filter
                const rows = typeof filter === 'string' ? (opts.facilityOnly ? UNITS.filter((u) => u.id === 'F1') : UNITS) : []
                return { r: { organisationUnits: rows.map((u) => ({ ...u, parent: u.parent ? { id: u.parent } : null })) } }
            }
            if (resource.startsWith('analytics/events/aggregate/')) {
                if (opts.fail) throw new Error('analytics unavailable')
                if (params?.stage !== STAGES.lab) return { r: grid(['ou', 'pe', 'value'], []) }
                // Filtered counts, as eRegisters answers them (grouping by option-set fields fails upstream with HTTP 500).
                if ((params?.dimension as string[] | undefined)?.some((d) => d.startsWith(`${STAGES.lab}.`))) throw Object.assign(new Error('could not initialize proxy'), { httpStatusCode: 500 })
                const type = `${STAGES.lab}.${DE.testType}`
                const filters = ([] as unknown[]).concat(params?.filter ?? []).flatMap((f) => String(f).split(','))
                const upstream: [string, string, number][] = [
                    ['Malaria Test RDT', 'Positive', 2],
                    ['Malaria Test RDT', 'Malaria: Positive – Plasmodium falciparum', 1],
                    ['Malaria Test RDT', 'Other: Positive', 4],
                    ['Malaria Test RDT', 'Negative', 3],
                    ['Other test', 'Positive', 10],
                ]
                const matches = (row: [string, string, number], f: string) => {
                    const [field, op, ...rest] = f.split(':')
                    const value = rest.join(':')
                    const x = field === type ? row[0] : row[1]
                    return op === 'EQ' ? x === value : op === 'LIKE' ? x.includes(value) : op === 'IN' ? value.split(';').includes(x) : false
                }
                const n = upstream.filter((row) => filters.every((f) => matches(row, f))).reduce((a, row) => a + row[2], 0)
                return { r: grid(['ou', 'pe', 'value'], n ? [['F1', '202607', String(n)]] : []) }
            }
            if (resource === 'analytics') return { r: grid(['dx', 'ou', 'pe', 'value'], opts.stock || []) }
            if (resource === 'tracker/events') {
                const rows = params?.programStage === STAGES.lab ? [{ event: 'E1', orgUnit: 'F1', trackedEntity: 'P1', occurredAt: '2026-07-04', dataValues: [{ dataElement: DE.testType, value: 'Malaria Test RDT' }, { dataElement: DE.result, value: 'Positive' }] }] : []
                return { r: { pager: { total: rows.length, pageCount: 1 }, instances: rows } }
            }
            return { r: {} }
        },
    }
}

it('keeps private panels out of PNG and document capture', () => {
    const options = { title: 'Synthetic Person', name: 'Synthetic journey', imageExport: false }
    const markup = renderToStaticMarkup(createElement(Panel, { ...options, children: 'Timeline' }))
    expect(markup).not.toContain('png-btn')
    expect(markup).toContain('data-private-panel')
})

it('invalidates existing cache instances when the owner changes or the session is wiped', async () => {
    const kv = memoryKV()
    const a = new PatientCache(kv, 'host|account-a')
    const b = new PatientCache(kv, 'host|account-b')
    const rec = { district: 'D', tests: [test('synthetic', '2026-07-04', 'pos')], meds: [], from: '2026-07-01', syncedAt: '2026-07-15T12:00:00Z' }
    await a.housekeeping()
    await b.housekeeping()
    await b.write(rec)
    expect(await a.read('D')).toBeNull()
    await a.write({ ...rec, tests: [] })
    expect(await b.read('D')).toEqual(rec)
    await b.clear()
    await b.write(rec)
    expect(await kv.keys()).toEqual([])
})

it('keeps missing summary counts and server-only blank-result metrics unknown', async () => {
    const failed = await loadDataset(analyticsServer({ fail: true }), scope, undefined, undefined, { now })
    const eng = new Engine(failed.ds)
    expect(failed.warnings).toHaveLength(1)
    expect(eng.testing('D', month)).toMatchObject({ tests: null, pos: null, blankOld: null, source: 'none' })
    expect(findings(eng, 'D', month, month.months).join(' ')).toContain('unavailable')
    const observed = new Engine((await loadDataset(analyticsServer(), scope, undefined, undefined, { now })).ds)
    expect(observed.testing('D', month)).toMatchObject({ blankOld: null, source: 'server' })
    expect(observed.testing('F2', month).tests).toBeNull()
})

it('keeps parent patient metrics unknown until every facility has record coverage', () => {
    const units = [{ id: 'N', name: 'Country', level: 1 }, ...UNITS.map((u) => u.id === 'D' ? { ...u, parent: 'N' } : u), { id: 'D2', name: 'Other district', level: 3, parent: 'N' }, { id: 'F4', name: 'Facility 4', level: 6, parent: 'D2' }]
    const eng = new Engine(makeDataset(units, [test('synthetic', '2026-07-04', 'pos')], [], undefined, { patientDistricts: ['D'] }))
    expect(eng.patients('D', month)?.positivePatients).toBe(1)
    expect(eng.patients('N', month)).toBeNull()
    expect(eng.testing('N', month).blankOld).toBeNull()
})

it('counts with exact malaria test-type and result filters (no grouping by option sets)', async () => {
    const { ds } = await loadDataset(analyticsServer(), scope, undefined, undefined, { now })
    expect(new Engine(ds).testing('D', month)).toMatchObject({ tests: 10, pos: 3, neg: 3, positivity: 50, posRdt: 3 })
})

it('partitions oversized analytics by scoped facilities without counting a response twice', async () => {
    const server = analyticsServer()
    const seen: string[] = []
    const eng: DataEngineLike = { async query(q, options) {
        const { resource, params } = q.r
        const unitDimension = (params?.dimension as string[] | undefined)?.find((item) => item.startsWith('ou:'))
        if (resource.startsWith('analytics/events/aggregate/') && unitDimension?.includes('LEVEL-6')) {
            throw Object.assign(new Error('Maximum rows reached'), { httpStatusCode: 409 })
        }
        const result = await server.query(q, options)
        if (resource.startsWith('analytics/events/aggregate/') && unitDimension) {
            seen.push(unitDimension)
            result.r.rows = result.r.rows.filter((row: string[]) => row.includes('F1') && unitDimension.slice(3).split(';').includes('F1'))
        }
        return result
    } }
    const { ds, warnings } = await loadDataset(eng, scope, undefined, undefined, { now })
    expect(seen).toContain('ou:F1;F2')
    expect(seen).toContain('ou:F3')
    expect(warnings).toEqual([])
    expect(new Engine(ds).testing('D', month)).toMatchObject({ tests: 10, pos: 3 })
})

it('requires upstream totals and retrieves all pages of a patient journey', async () => {
    const noTotal = await pullEvents({ async query() { return { r: { instances: [] } } } }, {})
    expect(noTotal.complete).toBe(false)
    const rows = Array.from({ length: 1001 }, (_, i) => ({ event: `synthetic${i}`, orgUnit: 'F1' }))
    const eng: DataEngineLike = { async query({ r: { params } }) {
        const limit = Number(params?.pageSize)
        const offset = (Number(params?.page ?? 1) - 1) * limit
        return { r: { pager: { total: rows.length, pageCount: Math.ceil(rows.length / limit) }, instances: rows.slice(offset, offset + limit) } }
    } }
    expect(await loadJourney(eng, 'synthetic', ['F1'], makeDataset(UNITS, []).units)).toHaveLength(rows.length)
})

it('counts stock reporting independently for each commodity', async () => {
    const { ds } = await loadDataset(analyticsServer({ stock: [
        [`${HMIS105.commoditiesDataset}.ACTUAL_REPORTS`, 'F1', '202607', '1'],
        [STOCK.al.daysOut, 'F1', '202607', '40'],
        [STOCK.rdt.daysOut, 'F2', '202607', '3'],
    ] }), scope, undefined, undefined, { now })
    expect(ds.stockIssues).toHaveLength(1)
    expect(new Engine(ds).stock('D', month)).toMatchObject({ reporters: { al: 0, rdt: 2, art: 1 }, out: { al: 0, rdt: 1 } })
})

it('loads patient records within a facility-only account scope', async () => {
    const { ds } = await loadDataset(analyticsServer({ facilityOnly: true }), { ...scope, patients: true, roots: [{ id: 'F1', name: 'Facility 1', level: 6 }] }, undefined, undefined, { now })
    expect(new Engine(ds).patients('F1', month)?.positivePatients).toBe(1)
})

it('exports every qualifying repeat pair when the list exceeds 500', () => {
    const tests = Array.from({ length: 501 }, (_, i) => [test(`person${i}`, '2026-07-01', 'pos'), test(`person${i}`, '2026-07-08', 'pos')]).flat()
    const report = buildReport(new Engine(makeDataset(UNITS, tests)), 'D', month, month.months, 'Synthetic account')
    const repeatTable = report.tables.find((table) => table.title.startsWith('Patients positive again'))
    expect(repeatTable?.rows).toHaveLength(501)
})

it.each(['schema', 'method totals'])('withholds malformed exact-filter aggregates (%s)', async kind => {
    const upstream = analyticsServer()
    const eng: DataEngineLike = { async query(q, opts) {
        const response = await upstream.query(q, opts)
        const filters = q.r.params?.filter
        if (Array.isArray(filters) && filters[0]?.endsWith(':EQ:Malaria Test Microscopy Bs') && filters[1]?.endsWith(':EQ:Positive')) {
            response.r = kind === 'schema' ? grid(['ou', 'pe'], [['F1', '202607']]) : grid(['ou', 'pe', 'value'], [['F1', '202607', '1']])
        }
        return response
    } }
    const { ds, warnings } = await loadDataset(eng, scope, undefined, undefined, { now })
    expect(warnings).toHaveLength(1)
    expect(new Engine(ds).testing('D', month).pos).toBeNull()
})

it('keeps test-method and result filters on every month partition', async () => {
    const upstream = analyticsServer()
    const seen = new Map<string, Set<string>>()
    const eng: DataEngineLike = { async query(q, opts) {
        const { resource, params } = q.r
        const original = await upstream.query(q, opts)
        if (!resource.startsWith('analytics/events/aggregate/')) return original
        const pe = (params?.dimension as string[]).find(d => d.startsWith('pe:'))!
        if (pe.includes(';')) throw Object.assign(new Error('Maximum rows reached'), { httpStatusCode: 409 })
        const key = JSON.stringify(params?.filter ?? [])
        const months = seen.get(key) ?? new Set<string>()
        seen.set(key, months.add(pe))
        original.r.rows = original.r.rows.filter((row: string[]) => pe === 'pe:' + row[1])
        return original
    } }
    const { ds, warnings } = await loadDataset(eng, scope, undefined, undefined, { now: new Date('2026-08-10T12:00:00Z') })
    expect(warnings).toEqual([])
    expect(seen.size).toBe(13)
    for (const months of seen.values()) expect([...months].sort()).toEqual(['pe:202607', 'pe:202608'])
    expect(new Engine(ds).testing('D', month)).toMatchObject({ tests: 10, posRdt: 3, negRdt: 3 })
})
