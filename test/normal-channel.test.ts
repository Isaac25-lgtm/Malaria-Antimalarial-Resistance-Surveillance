// Malaria normal channel (owner decisions, 10 Dec 2026). Reference percentiles from numpy.percentile (linear).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { channelPeriods, isoWeekOf, isoWeeksInYear, normalChannel, percentile, toWeekSeries, upsurgeStatus, type WeekSeries } from '../src/engine/channel'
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
    it.each([
        ['another data element', q({ dimension: ['dx:XXXXXXXXXXX', weeks, 'ou:aBrjuZk0W31'] })],
        ['monthly periods', q({ dimension: [`dx:${W033B.confirmed}`, 'pe:202611', 'ou:aBrjuZk0W31'] })],
        ['no place', q({ dimension: [`dx:${W033B.confirmed}`, weeks] })],
        ['raw data downloads', '/hmis/api/dataValueSets?dataSet=C4oUitImBPK'],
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
