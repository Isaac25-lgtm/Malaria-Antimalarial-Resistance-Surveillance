import { afterEach, describe, expect, it, vi } from 'vitest'
import { DE, MALARIA_TESTS, PROGRAM, STAGES, STOCK } from '../src/config/eregisters'
import { memoryKV, PatientCache } from '../src/data/cache'
import { loadDistrictRecords, pullEvents, type DataEngineLike } from '../src/data/loader'

const lab = (id: string, extra: Record<string, string> = {}) => ({ event: id, trackedEntity: 'TE' + id, orgUnit: 'F1', occurredAt: '2026-08-01', dataValues: [{ dataElement: 'uiTFOkMMwV3', value: 'Malaria Test RDT' }, { dataElement: 'yzmgiNZEUCz', value: 'Positive' }, ...Object.entries(extra).map(([dataElement, value]) => ({ dataElement, value }))] })

/** A fake eRegisters: serves `rows` in pages; `shift` simulates a record entered while paging (rows move by one). */
function fakeServer(rows: any[], opts: { shiftOnce?: boolean; meds?: any[] } = {}): DataEngineLike & { calls: any[] } {
    let shifted = !opts.shiftOnce
    const calls: any[] = []
    return {
        calls,
        async query(q) {
            const { resource, params = {} } = q.r as any
            calls.push({ resource, params })
            const src = params.programStage === 'DA0Yt3V16AN' ? opts.meds || [] : rows
            if (resource !== 'tracker/events') return { r: {} }
            const size = Number(params.pageSize)
            const page = Number(params.page || 1)
            let list = src
            if (!shifted && page === 2) {
                list = [src[0], ...src] // a page shift: one record appears twice, the last is pushed off
                shifted = true
            }
            const total = src.length
            return { r: { pager: { total, pageCount: Math.max(1, Math.ceil(total / size)) }, instances: list.slice((page - 1) * size, page * size) } }
        },
    }
}

describe('audited paging', () => {
    it('a complete pull: distinct records equal the server total', async () => {
        const rows = Array.from({ length: 2500 }, (_, i) => lab('E' + i))
        const r = await pullEvents(fakeServer(rows), {})
        expect([r.rows.length, r.total, r.complete]).toEqual([2500, 2500, true])
    })
    it('a page shift is detected and the pull is retried', async () => {
        const rows = Array.from({ length: 2500 }, (_, i) => lab('E' + i))
        const s = fakeServer(rows, { shiftOnce: true })
        const r = await pullEvents(s, {})
        expect(r.complete).toBe(true)
        expect(s.calls.filter((c) => c.params.page === 1)).toHaveLength(2)
    })
})

describe('district records with the cache', () => {
    it('first load pulls everything and fills the cache; the next load asks only for changes', async () => {
        const rows = [lab('A'), lab('B')]
        const cache = new PatientCache(memoryKV(), 'h|u')
        await cache.housekeeping()
        const s1 = fakeServer(rows)
        const r1 = await loadDistrictRecords(s1, 'D', '2026-12-02', cache)
        expect([r1.tests.length, r1.fromCache]).toEqual([2, false])
        const s2 = fakeServer(rows)
        const r2 = await loadDistrictRecords(s2, 'D', '2026-12-02', cache)
        expect(r2.fromCache).toBe(true)
        expect(s2.calls.some((c) => c.params.updatedAfter)).toBe(true)
    })
    it('a deleted record (totals no longer match) forces a full reload', async () => {
        const cache = new PatientCache(memoryKV(), 'h|u')
        await cache.housekeeping()
        await loadDistrictRecords(fakeServer([lab('A'), lab('B')]), 'D', '2026-12-02', cache)
        const r = await loadDistrictRecords(fakeServer([lab('A')]), 'D', '2026-12-02', cache)
        expect([r.tests.length, r.fromCache]).toEqual([1, false])
    })
})

describe('gateway (worker.js)', async () => {
    const worker = (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
    const env = (over: Record<string, string> = {}) => ({ MARS_IDENTIFIED: '0', MARS_HMIS_CHECK: '0', ASSETS: { fetch: async () => new Response('asset') }, ...over })
    afterEach(() => vi.unstubAllGlobals())
    const upstreamOk = () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))
    const call = (path: string, method = 'GET', e = env()) => worker.fetch(new Request('https://mars.example' + path, { method, body: method === 'GET' ? undefined : '{}' }), e)
    const events = new URLSearchParams({ program: PROGRAM, orgUnit: 'AbCdEfGhIjK', orgUnitMode: 'DESCENDANTS', programStage: STAGES.lab, filter: `${DE.testType}:in:${Object.keys(MALARIA_TESTS).join(';')}`, fields: 'event' })

    it('reads that MARS uses are forwarded', async () => {
        upstreamOk()
        for (const p of [`/api/tracker/events?${events}`, '/api/organisationUnits', '/api/me', '/api/options']) expect((await call(p)).status).toBe(200)
    })
    it('person records (names) are refused unless identified display is on', async () => {
        upstreamOk()
        expect((await call('/api/tracker/trackedEntities/AbCdEfGhIjK')).status).toBe(403)
        expect((await call(`/api/tracker/trackedEntities/AbCdEfGhIjK?program=${PROGRAM}&fields=trackedEntity,attributes[attribute,displayName,value]`, 'GET', env({ MARS_IDENTIFIED: '1' }))).status).toBe(200)
    })
    it('events cannot be expanded into person details', async () => {
        upstreamOk()
        for (const fields of ['event,attributes', 'relationships']) {
            const query = new URLSearchParams(events)
            query.set('fields', fields)
            expect((await call(`/api/tracker/events?${query}`)).status).toBe(403)
        }
    })
    it('line-level analytics (which can carry names) is refused; aggregate analytics is allowed', async () => {
        upstreamOk()
        for (const p of ['/api/analytics/events/query/ueBhWkWll5v?dimension=KSq9EyZ8ZFi', '/api/43/analytics/enrollments/query/ueBhWkWll5v', '/api/analytics/trackedEntities/query/QG9qZrGHLzV', '/api/analytics/rawData.json'])
            expect((await call(p)).status).toBe(403)
        const dimensions = 'dimension=ou:AbCdEfGhIjK;LEVEL-6&dimension=pe:202607'
        expect((await call(`/api/analytics?dimension=dx:${STOCK.al.daysOut}&${dimensions}`)).status).toBe(200)
        expect((await call(`/api/43/analytics/events/aggregate/${PROGRAM}?stage=${STAGES.visit}&${dimensions}`)).status).toBe(200)
    })
    it('events cannot be widened with wildcard field selections', async () => {
        upstreamOk()
        for (const fields of ['*', ':all', ':owner', 'event,trackedEntity[*]']) {
            const query = new URLSearchParams(events)
            query.set('fields', fields)
            expect((await call(`/api/tracker/events?${query}`)).status).toBe(403)
        }
    })
    it('every write except sign-in is blocked', async () => {
        upstreamOk()
        for (const [p, m] of [['/api/tracker', 'POST'], ['/api/dataValueSets', 'POST'], ['/api/tracker/events', 'PUT'], ['/api/users', 'DELETE'], ['/api/auth/login', 'OPTIONS']]) expect((await call(p, m)).status).toBe(403)
        expect((await call('/api/auth/login', 'POST')).status).toBe(200)
    })
    it('the config endpoint reports the switches', async () => {
        expect(await (await call('/mars/config')).json()).toEqual({ identified: false, hmisCheck: false })
    })
    it('limits the aggregate route to MARS reporting dimensions and exact count filters', async () => {
        upstreamOk()
        const prefix = '/api/43/analytics/events/aggregate/ueBhWkWll5v?stage=zKGWob5AZKP&dimension=ou:AbCdEfGhIjK;LEVEL-6&dimension=pe:202607'
        const type = `${STAGES.lab}.${DE.testType}:EQ:Malaria Test RDT`
        const ok = (...filters: string[]) => prefix + filters.map((f) => '&filter=' + encodeURIComponent(f)).join('')
        expect((await call(ok(type))).status).toBe(200)
        for (const r of ['EQ:Positive', 'LIKE:Positive –', 'EQ:Negative']) expect((await call(ok(type, `${STAGES.lab}.${DE.result}:${r}`))).status).toBe(200)
        // the App Platform joins array parameters with commas
        expect((await call(prefix + '&filter=' + encodeURIComponent(`${type},${STAGES.lab}.${DE.result}:EQ:Positive`))).status).toBe(200)
        // grouping by option-set fields (crashes DHIS2 2.43.3) and person attributes are refused
        expect((await call(prefix + '&dimension=' + encodeURIComponent(`${STAGES.lab}.${DE.result}`))).status).toBe(403)
        expect((await call(prefix + '&dimension=KSq9EyZ8ZFi')).status).toBe(403)
        // any other filter value, a filter on another stage, or a result filter without a test type is refused
        expect((await call(ok(type, `${STAGES.lab}.${DE.result}:LIKE:a`))).status).toBe(403)
        expect((await call(ok('KSq9EyZ8ZFi:LIKE:a'))).status).toBe(403)
        expect((await call(ok(`${STAGES.lab}.${DE.result}:EQ:Positive`))).status).toBe(403)
        expect((await call(prefix.replace('zKGWob5AZKP', STAGES.visit) + '&filter=' + encodeURIComponent(type))).status).toBe(403)
        expect((await call(prefix + '&dimension=unsupportedDimension')).status).toBe(403)
        expect((await call(prefix + '&unexpectedParameter=value')).status).toBe(403)
    })
    // Owner decision, 4 Dec 2026: Ask MARS uses DeepSeek (as MNCAH). Nothing is forwarded without a key and a signed-in
    // eRegisters session; see test/ask-deepseek.test.ts for redaction and what is sent.
    it('forwards caller text only with a key and a signed-in eRegisters session', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 302 })))
        const e = env({ DEEPSEEK_API_KEY: 'synthetic-key', DEEPSEEK_MODEL: 'synthetic-model' })
        expect((await call('/ai/ask', 'POST', env({ DEEPSEEK_API_KEY: 'synthetic-key', MARS_ASK: '0' }))).status).toBe(404) // Ask MARS switched off
        expect(await (await call('/ai/status', 'GET', e)).json()).toEqual({ enabled: true })
        const response = await worker.fetch(new Request('https://mars.example/ai/ask', {
            method: 'POST', headers: { cookie: 'JSESSIONID=synthetic' }, body: JSON.stringify({ question: 'Synthetic Person' }),
        }), e)
        expect(response.status).toBe(401)
        expect((fetch as any).mock.calls.every(([u]: [string]) => !String(u).includes('deepseek'))).toBe(true)
    })})
