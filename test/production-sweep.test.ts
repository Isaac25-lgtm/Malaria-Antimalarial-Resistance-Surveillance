// Production sweep (10 Dec 2026): acceptance tests for the release-hold findings. Synthetic data only.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askFacts } from '../src/ai/askFacts'
import { ASK_NOTES, resolveAnswer } from '../src/ai/askNotes'
import { factProblem, periodLabel } from '../src/ai/outbound'
import { filterQuestion, placeWords } from '../src/ai/questionFilter'
import { incidenceBand, W033B, WEEKLY_REPORTING } from '../src/config/ehmis'
import { signOut, SIGN_OUT_URL } from '../src/data/signout'
import { clearWeekly, loadChannelSeries } from '../src/data/weekly'
import { CHANNEL, incidenceTrend, incidenceWeek, normalChannel, screenSpikes, toWeekSeries, upsurgeStatus, upsurgeWeeks, type WeekSeries } from '../src/engine/channel'
import { Engine } from '../src/engine/engine'
import { buildPeriods } from '../src/engine/periods'
import { makeDataset } from './helpers'

const worker = async () => (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
afterEach(() => vi.unstubAllGlobals())

// ---------- Critical: nothing personal reaches the provider ----------
describe('Ask MARS outbound message', () => {
    const DATE = '14 March 1987'
    const PERSON = 'Synthetic Akello'
    function recorder(reply: unknown = { answer: ['[[fact:1]]'], page: null }) {
        const bodies: string[] = []
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (url.includes('/api/organisationUnits/PaderDist01?')) return Response.json({ name: 'Pader District', ancestors: [{ name: 'Northern Region' }, { name: 'Uganda' }] })
            if (url.includes('/api/organisationUnits?')) return Response.json({ organisationUnits: [{ name: 'Pader District' }, { name: 'Acholi-Bur HC III' }, { name: 'Atanga HC III' }] })
            if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-chat' }] })
            bodies.push(String(init?.body))
            return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] })
        }))
        return bodies
    }
    const ask = async (body: unknown, identified: '0' | '1') =>
        (await worker()).fetch(new Request('https://mars.example/ai/ask', { method: 'POST', headers: { cookie: 'JSESSIONID=synthetic', 'content-type': 'application/json' }, body: JSON.stringify(body) }), { DEEPSEEK_API_KEY: 'k', MARS_IDENTIFIED: identified })

    it('the browser drops dates, numbers and unknown words from the question', () => {
        const q = filterQuestion(`Why did ${PERSON} born ${DATE} test positive again at Atanga on 3/4/2026, phone 0772 123 456?`, placeWords(['Atanga HC III']))
        expect(q).toBe('why did … test positive again at atanga on …')
    })
    for (const identified of ['1', '0'] as const)
        it(`records no personal detail in the whole provider body (identified=${identified}), from any client-controlled field`, async () => {
            const bodies = recorder()
            const res = await ask({
                question: `positivity at Atanga for ${PERSON} born ${DATE}, phone 0772123456 May Rose`,
                place: 'PaderDist01',
                period: '202612',
                facts: [
                    'Highest test positivity within Pader District in Dec 2026: Atanga HC III 45.2% of 1,204 tests; Acholi-Bur HC III 30.0% of 310 tests.',
                    `${PERSON} was born ${DATE}.`,
                    'Seen on 14 Mar 2026 at Atanga HC III.',
                    'Call 0772 123 456 or +256772123456.',
                    'Visit ID MARS-ABCD2345, record CMAB12345678CD.',
                    'Patient aged 34 from Lacor village.',
                    'May Rose tested positive.',
                ],
            }, identified)
            expect(res.status).toBe(200)
            const all = bodies.join('\n')
            expect(all).not.toMatch(/Akello|1987|March|14 Mar|0772|772 123|\+256|MARS-ABCD|CMAB|aged|Lacor|may rose/i)
            // the useful aggregate statement still goes, with the gateway's own place name and period label
            expect(all).toContain('[[fact:1]] Highest test positivity within Pader District in Dec 2026: Atanga HC III 45.2% of 1,204 tests')
            expect(all).toContain('Place: Pader District')
            expect(all).toContain('Period: Dec 2026')
            expect(all).toContain('Question: Summarise test positivity.')
            for (const k of [2, 3, 4, 5, 6, 7]) expect(all).toContain(`[[fact:${k}]] (not available)`)
        })
    it('never sends a place name or period label the browser wrote', async () => {
        const bodies = recorder()
        expect((await ask({ question: 'positivity', place: 'Synthetic Akello 14 March 1987', period: '202612', facts: [] }, '1')).status).toBe(401)
        expect((await ask({ question: 'positivity', place: 'PaderDist01', period: 'born 14 March 1987', facts: [] }, '1')).status).toBe(400)
        expect(bodies).toHaveLength(0)
        expect(periodLabel('2026q3')).toBe('Oct–Dec 2026')
        expect(periodLabel('custom:202607:202612')).toBe('Jul 2026 – Dec 2026')
        expect(periodLabel('all')).toBe('all months with data in MARS')
    })
    it('every statement the dashboard builds passes the gateway check (vocabulary in step with askFacts)', async () => {
        const D = JSON.parse(readFileSync(join(__dirname, 'fixtures-synthetic', 'dataset.json'), 'utf8'))
        const rows = Object.entries<any>(D.units).map(([id, u]) => ({ id, name: u.name, level: u.level, parent: u.parent }))
        const E = new Engine(makeDataset(rows, D.tests, D.meds, D.today))
        // weekly 033b for the normal-channel statements
        const rowsOut: string[][] = []
        for (const id of Object.keys(D.units)) for (let y = 2021; y <= 2026; y++) for (let w = 1; w <= 49; w++) {
            rowsOut.push([W033B.confirmed, `${y}W${w}`, id, String(y === 2026 && w > 45 ? 90 : 20 + (w % 5))])
            rowsOut.push([WEEKLY_REPORTING, `${y}W${w}`, id, '95'])
        }
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ headers: ['dx', 'pe', 'ou', 'value'].map((name) => ({ name })), rows: rowsOut })))
        clearWeekly()
        await loadChannelSeries(Object.keys(D.units), D.today)
        const months = ['202607', '202608', '202609', '202610', '202611']
        const P = buildPeriods(months)
        const places = placeWords(rows.map((r) => r.name))
        const problems: string[] = []
        let channel = 0
        for (const id of Object.keys(D.units))
            for (const per of [P.all, ...P.q, ...P.m])
                for (const f of askFacts(E, id, per, months)) {
                    if (/normal channel/.test(f)) channel++
                    const p = factProblem(f, places)
                    if (p) problems.push(`${p}: ${f}`)
                }
        clearWeekly()
        expect(channel).toBeGreaterThan(0)
        expect(problems).toEqual([])
    })
})

// ---------- High: no unsupported claim is shown ----------
describe('Ask MARS answers', () => {
    const facts = ['People positive again 3–28 days after an earlier positive, by place within Pader District in Dec 2026: Atanga HC III 4 (2.1% of people positive).', 'Highest test positivity within Pader District in Dec 2026: Atanga HC III 45.2% of 1,204 tests.']
    it('the gateway passes back reference tags only', async () => {
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (url.includes('/api/organisationUnits/PaderDist01?')) return Response.json({ name: 'Pader District', ancestors: [] })
            if (url.includes('/api/organisationUnits?')) return Response.json({ organisationUnits: [] })
            if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-chat' }] })
            return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: ['AL could not clear parasites in Atanga.', '[[fact:1]]', 'Artemether is no longer effective here.', 'Positivity doubled to 90%.', '[[note:repeat_causes]]', '[[fact:1]] and more', '[[note:../x]]'], page: 'repeats' }) } }] })
        }))
        const r = await (await worker()).fetch(new Request('https://mars.example/ai/ask', { method: 'POST', headers: { cookie: 'JSESSIONID=s' }, body: JSON.stringify({ question: 'why', place: 'PaderDist01', period: '202612', facts }) }), { DEEPSEEK_API_KEY: 'k' })
        expect((await r.json()).answer).toEqual(['[[fact:1]]', '[[note:repeat_causes]]'])
    })
    it('the browser shows statements verbatim and reviewed notes; drops paraphrases, comparisons, quantities and bad references', () => {
        expect(resolveAnswer(['AL could not clear parasites.', 'Atanga is worse than Acholi-Bur.', 'Cases rose by a third.', '[[fact:9]]', '[[note:bogus]]', '[[note:constructor]]', '[[fact:0]]'], facts)).toEqual([])
        // a valid interpretation: a reviewed note backed by a statement of its kind
        expect(resolveAnswer(['[[fact:1]]', '[[note:repeat_causes]]'], facts)).toEqual([facts[0], ASK_NOTES.repeat_causes.text])
        // a note whose kind of statement was not given is not shown
        expect(resolveAnswer(['[[note:upsurge_method]]', '[[note:data_entry]]'], facts)).toEqual([])
        // a blanked statement is never shown
        expect(resolveAnswer(['[[fact:2]]'], [facts[0], '(not available)'])).toEqual([])
    })
    it('no reviewed note makes a resistance or treatment-failure claim', () => {
        for (const [id, n] of Object.entries(ASK_NOTES)) if (id !== 'not_resistance') expect(n.text).not.toMatch(/resistan|fail|not working|could not clear/i)
        expect(ASK_NOTES.low_reporting.text).toContain(`${CHANNEL.minReporting}%`)
    })
})

// ---------- High: sign-out ends both sessions ----------
describe('sign-out', () => {
    const logout = async (fetchImpl: (url: string) => Promise<Response>) => {
        const calls: string[] = []
        vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            calls.push(url)
            return fetchImpl(url)
        }))
        const res = await (await worker()).fetch(new Request('https://mars.example/dhis-web-commons-security/logout.action', { headers: { cookie: 'JSESSIONID=ereg; MARS_HMIS=hmis' } }), { ASSETS: { fetch: async () => new Response('') } })
        return { res, calls, cookies: res.headers.getSetCookie() }
    }
    const expectBothCleared = (cookies: string[]) => {
        expect(cookies.some((c) => /^JSESSIONID=;.*Path=\/;.*Max-Age=0/.test(c))).toBe(true)
        expect(cookies.some((c) => /^MARS_HMIS=;.*Path=\/hmis;.*Max-Age=0/.test(c))).toBe(true)
    }
    it('expires both cookies and ends both upstream sessions', async () => {
        const { res, calls, cookies } = await logout(async () => new Response(null, { status: 302 }))
        expect(res.status).toBe(302)
        expect(calls.some((u) => u.startsWith('https://eregisters.health.go.ug/dhis-web-commons-security/logout.action'))).toBe(true)
        expect(calls.some((u) => u.startsWith('https://hmis.health.go.ug/dhis-web-commons-security/logout.action'))).toBe(true)
        expectBothCleared(cookies)
        expect(res.headers.get('clear-site-data')).toContain('storage')
    })
    for (const down of ['eregisters', 'hmis'])
        it(`still expires both cookies when ${down} cannot be reached`, async () => {
            const { res, cookies } = await logout(async (url) => {
                if (url.includes(down)) throw new Error('unreachable')
                return new Response(null, { status: 302 })
            })
            expect(res.status).toBe(302)
            expectBothCleared(cookies)
        })
    it('the browser reaches the sign-out route even when storage and the cache fail', async () => {
        vi.stubGlobal('localStorage', { setItem: () => { throw new Error('quota') }, removeItem: () => { throw new Error('quota') }, getItem: () => null })
        vi.stubGlobal('indexedDB', { deleteDatabase: () => { throw new Error('blocked') } })
        const posted: unknown[] = []
        vi.stubGlobal('BroadcastChannel', class { postMessage(m: unknown) { posted.push(m) } close() {} })
        const go = vi.fn()
        expect(await signOut({ go, reachable: async () => true })).toBe('done')
        expect(go).toHaveBeenCalledWith(SIGN_OUT_URL)
        expect(posted).toEqual(['signout'])
    })
    it('says sign-out did not finish when MARS cannot be reached', async () => {
        const go = vi.fn()
        expect(await signOut({ go, reachable: async () => false })).toBe('offline')
        expect(go).not.toHaveBeenCalled()
    })
})

// ---------- High: invalid weekly counts stay unavailable ----------
describe('weekly 033b parsing', () => {
    const H = ['dx', 'pe', 'ou', 'value']
    const rr = [WEEKLY_REPORTING, '2026W5', 'D', '92']
    for (const bad of ['-3', '', ' ', 'abc', 'NaN'])
        for (const order of ['case first', 'reporting first'])
            it(`an invalid count (${JSON.stringify(bad)}, ${order}) is unavailable and does not qualify the incidence week`, () => {
                const c = [W033B.confirmed, '2026W5', 'D', bad]
                const s = toWeekSeries(order === 'case first' ? [c, rr] : [rr, c], H, W033B.confirmed, WEEKLY_REPORTING)
                expect(s.get('D')!.get('2026W5')!.cases).toBeNull()
                expect(s.get('D')!.get('2026W5')!.rr).toBe(92)
                expect(incidenceWeek(['D'], s, 2026)).toBeUndefined()
            })
    it('a true zero and an omitted zero row (reports received) are both zero', () => {
        const s = toWeekSeries([[W033B.confirmed, '2026W5', 'D', '0'], rr, [WEEKLY_REPORTING, '2026W6', 'D', '92']], H, W033B.confirmed, WEEKLY_REPORTING)
        expect(s.get('D')!.get('2026W5')!.cases).toBe(0)
        expect(s.get('D')!.get('2026W6')!.cases).toBe(0)
        expect(incidenceWeek(['D'], s, 2026)).toBe(6)
    })
})

// ---------- Medium and Low ----------
describe('chart, comparison and incidence display', () => {
    const base = (): WeekSeries => {
        const s: WeekSeries = new Map()
        for (let y = 2021; y <= 2025; y++) for (let w = 1; w <= 12; w++) s.set(`${y}W${w}`, { cases: 20, rr: 100 })
        return s
    }
    const check = (s: WeekSeries) => {
        const weeks = normalChannel(screenSpikes(s).series, 2026, CHANNEL.minReporting)
        const st = upsurgeStatus(weeks)
        const shaded = upsurgeWeeks(weeks)
        // the shading always contains the run the status counts
        const counted: number[] = []
        for (let w = st.latest?.week ?? 0; w >= 1 && counted.length < st.weeksAbove; w--) if (!weeks[w - 1].lowReporting) counted.push(w)
        if (st.inUpsurge) for (const w of counted) expect(shaded.has(w)).toBe(true)
        else expect(shaded.has(st.latest?.week ?? -1)).toBe(false)
        return { st, shaded }
    }
    it('an explicit 0%-reporting week between two weeks above the threshold: counted and shaded alike', () => {
        const s = base()
        s.set('2026W1', { cases: 40, rr: 100 })
        s.set('2026W2', { cases: null, rr: 0 })
        s.set('2026W3', { cases: 40, rr: 100 })
        const { st, shaded } = check(s)
        expect(st.weeksAbove).toBe(2)
        expect([...shaded]).toEqual([1, 3])
    })
    it('an absent week, a below-threshold week or a screened week breaks the run in both', () => {
        for (const mid of [undefined, { cases: 10, rr: 100 }, { cases: 999999, rr: 100 }]) {
            const s = base()
            s.set('2026W1', { cases: 40, rr: 100 })
            if (mid) s.set('2026W2', mid)
            s.set('2026W3', { cases: 40, rr: 100 })
            const { st, shaded } = check(s)
            expect(st.weeksAbove).toBe(1)
            expect(shaded.size).toBe(0)
        }
    })
    it('the upsurge comparison keeps every place (no 300 cap)', () => {
        const src = readFileSync(join(__dirname, '..', 'src', 'ui', 'channel.tsx'), 'utf8')
        expect(src).not.toMatch(/slice\(0, 300\)/)
    })
    it('a trend needs two different observed weeks', () => {
        expect(incidenceTrend([5])).toBe('')
        expect(incidenceTrend([null, 5, null])).toBe('')
        expect(incidenceTrend([5, 5])).toBe('▬')
        expect(incidenceTrend([4, null, 6])).toBe('▲')
    })
    it('incidence colour follows the printed value at the band edges', () => {
        expect(incidenceBand(3.94)!.label).toMatch(/^Lower/)
        expect(incidenceBand(3.99)!.label).toMatch(/^Moderate/) // printed 4.0
        expect(incidenceBand(4)!.label).toMatch(/^Moderate/)
        expect(incidenceBand(4.01)!.label).toMatch(/^Moderate/)
        expect(incidenceBand(5.94)!.label).toMatch(/^Moderate/)
        expect(incidenceBand(5.99)!.label).toMatch(/^High/) // printed 6.0
        expect(incidenceBand(6)!.label).toMatch(/^High/)
        expect(incidenceBand(null)).toBeNull()
    })
})

it('the Worker module exports only functions and handlers (workerd refuses anything else at start-up)', async () => {
    const mod = await import('../deploy/cloudflare/worker.js')
    for (const [name, value] of Object.entries(mod)) expect(typeof value === 'function' || (name === 'default' && typeof value === 'object'), name).toBe(true)
})
