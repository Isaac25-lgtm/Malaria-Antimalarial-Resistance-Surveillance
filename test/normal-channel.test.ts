// Malaria normal channel (owner decisions, 10 Dec 2026). Reference percentiles from numpy.percentile (linear).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { channelPeriods, isoWeekOf, isoWeeksInYear, minReportingFor, normalChannel, screenSpikes, percentile, selectableYears, toWeekSeries, upsurgeStatus, windowPeriods, type WeekSeries } from '../src/engine/channel'
import { W033B, WEEKLY_REPORTING } from '../src/config/ehmis'

const series = (rows: [string, number | null, number | null][]): WeekSeries => new Map(rows.map(([p, cases, rr]) => [p, { cases, rr }]))
const baselineFor = (week: number, values: number[]) => values.map((v, i) => [`${2021 + i}W${week}`, v, 100] as [string, number, number])

it('percentiles match numpy (linear interpolation, Excel PERCENTILE.INC)', () => {
    const cases: [number[], number[]][] = [[[10, 20, 30, 40, 50], [20, 30, 40]], [[100, 80, 120, 90, 110], [90, 100, 110]], [[5, 5, 5, 5, 5], [5, 5, 5]], [[1, 2, 3], [1.5, 2, 2.5]]]
    for (const [v, want] of cases) expect([0.25, 0.5, 0.75].map((p) => percentile(v, p))).toEqual(want)
    expect(percentile([], 0.5)).toBeNull()
})

it('ISO weeks: 53-week years and week of a date', () => {
    expect([2020, 2021, 2022, 2025, 2026].map(isoWeeksInYear)).toEqual([53, 52, 52, 52, 53])
    expect(isoWeekOf('2026-12-10')).toEqual({ year: 2026, week: 50 })
    expect(isoWeekOf('2021-01-03')).toEqual({ year: 2020, week: 53 })
    expect(channelPeriods(2026, 3)[0]).toBe('2021W1')
    expect(channelPeriods(2026, 3).slice(-1)[0]).toBe('2026W3')
})

it('loads a window for this year and recent years, under the gateway limit of 400 weeks', () => {
    const w26 = windowPeriods(2026, 50, 2020)
    expect([w26[0], w26.slice(-1)[0], w26.length]).toEqual(['2020W1', '2026W50', 53 + 52 * 5 + 50])
    const w30 = windowPeriods(2030, 53, 2020)
    expect(w30[0]).toBe('2024W1')
    expect(w30.length).toBeLessThanOrEqual(400)
    expect(selectableYears(2026, 2020)).toEqual([2026, 2025, 2024, 2023])
    expect(selectableYears(2030, 2020)).toEqual([2030, 2029, 2028, 2027])
})

it('builds the channel from the same week of the 5 previous years, with zones and mean + 2 SD', () => {
    const s = series([...baselineFor(10, [10, 20, 30, 40, 50]), ['2026W10', 45, 95], ['2020W10', 999, 100]]) // 2020 is outside 2021-2025
    const w = normalChannel(s, 2026)[9]
    expect([w.p25, w.p50, w.p75, w.mean2sd]).toEqual([20, 30, 40, 61.6])
    expect(w.baseline).toEqual([10, 20, 30, 40, 50])
    expect(w.zone).toBe('upsurge')
    const zone = (c: number) => normalChannel(series([...baselineFor(10, [10, 20, 30, 40, 50]), ['2026W10', c, 100]]), 2026)[9].zone
    expect([15, 20, 25, 35, 40, 41].map(zone)).toEqual(['low', 'normal', 'normal', 'alert', 'alert', 'upsurge'])
})

it('week 53 uses week 52 of baseline years without a week 53; too little history gives no channel', () => {
    const s = series([...baselineFor(52, [1, 2, 3, 4, 5]), ['2026W53', 9, 100]])
    expect(normalChannel(s, 2026)[52].p50).toBe(3)
    const thin = series([['2024W5', 7, 100], ['2025W5', 8, 100], ['2026W5', 50, 100]])
    expect(normalChannel(thin, 2026)[4]).toMatchObject({ p75: null, zone: null })
})

describe('upsurge rule', () => {
    const base = Array.from({ length: 12 }, (_, i) => baselineFor(i + 1, [10, 20, 30, 40, 50])).flat()
    const status = (cur: [number, number, number][]) => upsurgeStatus(normalChannel(series([...base, ...cur.map(([w, c, rr]) => [`2026W${w}`, c, rr] as [string, number, number])]), 2026))
    it('needs 2 consecutive adequately reported weeks above the 75th percentile', () => {
        expect(status([[1, 30, 90], [2, 45, 90]])).toMatchObject({ weeksAbove: 1, inUpsurge: false })
        expect(status([[1, 45, 90], [2, 45, 90], [3, 60, 90]])).toMatchObject({ weeksAbove: 3, inUpsurge: true })
        expect(status([[1, 45, 90], [2, 30, 90], [3, 45, 90]])).toMatchObject({ weeksAbove: 1, inUpsurge: false })
    })
    it('a week under 80% reporting neither counts nor breaks the run, and is flagged', () => {
        const s = status([[1, 45, 90], [2, 99, 60], [3, 45, 85]])
        expect(s).toMatchObject({ weeksAbove: 2, inUpsurge: true })
        expect(s.latest?.week).toBe(3)
        const onlyLow = status([[1, 45, 90], [2, 99, 50]])
        expect(onlyLow).toMatchObject({ weeksAbove: 1, inUpsurge: false })
        expect(onlyLow.newest).toMatchObject({ week: 2, lowReporting: true })
    })
})

it('the 80% reporting rule applies to districts and facilities; national and regional weeks all count', () => {
    const base = Array.from({ length: 3 }, (_, i) => baselineFor(i + 1, [10, 20, 30, 40, 50])).flat()
    const cur: [string, number, number][] = [['2026W1', 45, 72], ['2026W2', 45, 71]]
    const s = series([...base, ...cur])
    expect([minReportingFor(1), minReportingFor(2), minReportingFor(3), minReportingFor(6)]).toEqual([0, 0, 80, 80])
    expect(upsurgeStatus(normalChannel(s, 2026, minReportingFor(3)))).toMatchObject({ latest: null, inUpsurge: false })
    expect(upsurgeStatus(normalChannel(s, 2026, minReportingFor(1)))).toMatchObject({ weeksAbove: 2, inUpsurge: true })
})

it('leaves out implausible weeks (typing errors) and reports them', () => {
    const s = series([['2026W1', 100, 90], ['2026W2', 120, 90], ['2026W3', 55445487, 90], ['2026W4', 1500, 90], ['2026W5', 2200, 90], ['2026W6', null, 0]])
    const out = screenSpikes(s)
    expect(out.excluded).toEqual([{ period: '2026W3', cases: 55445487 }])
    expect(out.series.get('2026W3')?.cases).toBeNull()
    // 10 x median and at least 2,000 above it: 1,500 and 2,200 against a median of 120 stay (limit 2,120 -> 2,200 out)
    expect(out.series.get('2026W4')?.cases).toBe(1500)
    expect(screenSpikes(series([['2026W1', 5, 90], ['2026W2', 60, 90]])).excluded).toEqual([])
})

it('weekly totals leave out impossible facility values and name them', async () => {
    const { loadWeekTotals } = await import('../src/data/weekly')
    const rows = [
        [W033B.suspected, 'F1', '120'], [W033B.suspected, 'F2', '55445487'], [W033B.rdtTested, 'F1', '110'],
        [W033B.alStock, 'F1', '24000'], [W033B.alStock, 'F3', '1160111177'], [W033B.deaths, 'F1', '1'],
    ]
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ headers: [{ name: 'dx' }, { name: 'ou' }, { name: 'value' }], rows, metaData: { items: { F2: { name: '79 BN Military HC II' }, F3: { name: 'Lake Katwe Prisons HC II' } } } })))
    try {
        const t = await loadWeekTotals('D', false, '2026W49')
        expect(t.totals).toEqual({ suspected: 120, rdtTested: 110, alStock: 24000, deaths: 1 })
        expect(t.excluded.map((e) => [e.facility, e.item])).toEqual([['Lake Katwe Prisons HC II', 'alStock'], ['79 BN Military HC II', 'suspected']])
        expect(t.facilities).toBe(3)
    } finally {
        vi.unstubAllGlobals()
    }
})

it('reads analytics rows and treats a reported week with no case row as zero cases', () => {
    const headers = ['dx', 'pe', 'ou', 'value']
    const rows = [[W033B.confirmed, '2026W1', 'A', '12'], [WEEKLY_REPORTING, '2026W1', 'A', '90'], [WEEKLY_REPORTING, '2026W2', 'A', '85'], [W033B.confirmed, '2026W3', 'A', '4']]
    const s = toWeekSeries(rows, headers, W033B.confirmed, WEEKLY_REPORTING).get('A')!
    expect(s.get('2026W1')).toEqual({ cases: 12, rr: 90 })
    expect(s.get('2026W2')).toEqual({ cases: 0, rr: 85 })
    expect(s.get('2026W3')).toEqual({ cases: 4, rr: null })
})

describe('gateway /hmis', async () => {
    const worker = (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
    const env = { MARS_IDENTIFIED: '1', MARS_HMIS_CHECK: '0', ASSETS: { fetch: async () => new Response('asset') } }
    afterEach(() => vi.unstubAllGlobals())
    const weeks = 'pe:2026W1;2026W2'
    const q = (params: Record<string, string | string[]>) => {
        const u = new URLSearchParams()
        for (const [k, v] of Object.entries(params)) for (const x of [v].flat()) u.append(k, x)
        return '/hmis/api/analytics?' + u
    }
    const call = (path: string, cookie = 'MARS_HMIS=hm1; JSESSIONID=er1', init: RequestInit = {}) =>
        worker.fetch(new Request('https://mars.example' + path, { ...init, headers: { cookie, ...(init.headers || {}) } }), env)

    it('signs in to eHMIS and keeps its session under a separate cookie', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{"loginStatus":"SUCCESS"}', { status: 200, headers: { 'set-cookie': 'JSESSIONID=abc123; Path=/; Secure; HttpOnly' } })))
        const r = await call('/hmis/api/auth/login', '', { method: 'POST', body: '{"username":"u","password":"p"}' })
        expect(r.status).toBe(200)
        expect(r.headers.get('set-cookie')).toBe('MARS_HMIS=abc123; Path=/hmis; Secure; HttpOnly; SameSite=Lax')
        expect((fetch as any).mock.calls[0][0]).toBe('https://hmis.health.go.ug/api/auth/login')
    })
    it('sends only the eHMIS session to eHMIS, and only the eRegisters session to eRegisters', async () => {
        const seen: [string, string | null][] = []
        vi.stubGlobal('fetch', vi.fn(async (u: string, init: any) => (seen.push([u, new Headers(init?.headers).get('cookie')]), new Response('{}', { status: 200 }))))
        await call(q({ dimension: [`dx:${W033B.confirmed}`, weeks, 'ou:aBrjuZk0W31'], skipMeta: 'true' }))
        await call('/api/me')
        expect(seen[0]).toEqual([expect.stringMatching(/^https:\/\/hmis\.health\.go\.ug\/api\/analytics\?/), 'JSESSIONID=hm1'])
        expect(seen[1][0]).toMatch(/^https:\/\/eregisters\.health\.go\.ug\/api\/me/)
        expect(seen[1][1]).toBe('JSESSIONID=er1')
    })
    it('allows projected population by year for incidence', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
        expect((await call(q({ dimension: ['dx:HggITR1P48S', 'pe:2026;2025', 'ou:aBrjuZk0W31;NREoMszwQZW'], skipMeta: 'true' }))).status).toBe(200)
    })
    it('lets the place picker read place names and hierarchy only', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
        const ok = '/hmis/api/organisationUnits?fields=id,name,level,parent[id]&filter=path:like:akV6429SUqu&filter=level:le:3&paging=false'
        expect((await call(ok)).status).toBe(200)
        expect((await call('/hmis/api/me?fields=id,dataViewOrganisationUnits[id,name,level]')).status).toBe(200)
        for (const bad of [
            '/hmis/api/organisationUnits?fields=*&filter=level:le:3&paging=false',
            '/hmis/api/organisationUnits?fields=id,name,level,parent[id]&filter=name:like:a&paging=false',
            '/hmis/api/organisationUnits?fields=id,name,level,parent[id]&filter=level:le:3',
            '/hmis/api/organisationUnits/aBrjuZk0W31?fields=users',
            '/hmis/api/me?fields=userCredentials',
        ]) expect((await call(bad)).status, bad).toBe(403)
    })
    it.each([
        ['another data element', q({ dimension: ['dx:XXXXXXXXXXX', weeks, 'ou:aBrjuZk0W31'] })],
        ['monthly periods', q({ dimension: [`dx:${W033B.confirmed}`, 'pe:202611', 'ou:aBrjuZk0W31'] })],
        ['no place', q({ dimension: [`dx:${W033B.confirmed}`, weeks] })],
        ['raw data downloads', '/hmis/api/dataValueSets?dataSet=C4oUitImBPK'],
        ['population mixed with other items', q({ dimension: [`dx:HggITR1P48S;${W033B.confirmed}`, 'pe:2026', 'ou:aBrjuZk0W31'] })],
        ['another yearly item', q({ dimension: ['dx:NZEgl4PgF4l', 'pe:2026', 'ou:aBrjuZk0W31'] })],
        ['events', '/hmis/api/tracker/events'],
        ['a wildcard user query', '/hmis/api/me?fields=*'],
    ])('refuses %s', async (_, path) => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
        expect((await call(path)).status).toBe(403)
        expect(fetch).not.toHaveBeenCalled()
    })
    it('refuses writes, and reports signed out without an eHMIS session', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
        expect((await call('/hmis/api/dataValues', undefined, { method: 'POST', body: '{}' })).status).toBe(403)
        expect((await call('/hmis/api/me?fields=id', 'JSESSIONID=er1')).status).toBe(401)
        expect(fetch).not.toHaveBeenCalled()
    })
})
