// Ask MARS with DeepSeek: the key stays on the server, only signed-in users can ask, nothing person-like is sent, and
// the browser keeps only quoted statements and number-free text.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askFacts } from '../src/ai/askFacts'
import { resolveAnswer } from '../src/ai/askNotes'
import { anonId } from '../src/data/transform'
import { Engine } from '../src/engine/engine'
import { makeDataset, med, per, test, UNITS } from './helpers'

describe('gateway /ai routes', async () => {
    const worker = (await import('../deploy/cloudflare/worker.js')).default as { fetch: (r: Request, env: any) => Promise<Response> }
    const env = (key?: string) => ({ MARS_IDENTIFIED: '1', MARS_HMIS_CHECK: '0', ASSETS: { fetch: async () => new Response('asset') }, ...(key ? { DEEPSEEK_API_KEY: key } : {}) })
    afterEach(() => vi.unstubAllGlobals())
    const ask = (body: unknown, e: any, cookie = 'JSESSIONID=abc') =>
        worker.fetch(new Request('https://mars.example/ai/ask', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }), e)

    it('is off without a key, and never reveals the key', async () => {
        expect(await (await worker.fetch(new Request('https://mars.example/ai/status'), env())).json()).toEqual({ enabled: false })
        expect((await ask({ question: 'why?' }, env())).status).toBe(503)
        const on = await (await worker.fetch(new Request('https://mars.example/ai/status'), env('sk-secret'))).text()
        expect(on).toBe('{"enabled":true}')
        expect(on).not.toContain('sk-secret')
    })
    it('refuses people who are not signed in to eRegisters', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 302 })))
        expect((await ask({ question: 'why?' }, env('k'))).status).toBe(401)
        expect((await ask({ question: 'why?' }, env('k'), '')).status).toBe(401)
    })
    it('forwards a rebuilt question with the statements, in order', async () => {
        const sent: any[] = []
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
            if (url.includes('/api/organisationUnits/KyoteraDst1?')) return Response.json({ name: 'Kyotera District', ancestors: [] })
            if (url.includes('/api/organisationUnits?')) return Response.json({ organisationUnits: [{ name: 'Kyotera District' }] })
            if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-chat' }] })
            sent.push(JSON.parse(init.body))
            return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: ['[[fact:1]]', 'This needs a look.'], page: 'repeats' }) } }] })
        }))
        const r = await ask({ question: 'why is … high in kyotera', place: 'KyoteraDst1', period: '2026q3', facts: ['Tests in Kyotera District.', 'Positive tests.', 'Patients tested.'] }, env('k'))
        expect(r.status).toBe(200)
        const user = sent[0].messages[1].content as string
        expect(user).toMatch(/\[\[fact:1\]\] Tests in Kyotera District\.\n\[\[fact:2\]\] Positive tests\.\n\[\[fact:3\]\] Patients tested\./)
        expect(user).toContain('Period: Oct–Dec 2026')
        expect(user).toContain('Question: Explain available surveillance evidence.')
        expect(sent[0].messages[0].content).toMatch(/cannot confirm antimalarial resistance/)
        expect((await r.json()).answer).toEqual(['[[fact:1]]'])
    })
})

describe('browser side', () => {
    const tests = [test('A', '2026-08-01', 'pos', { v: 'V1' }), test('A', '2026-08-15', 'pos', { v: 'V2', m: 'bs', sp: 'Plasmodium falciparum' }), test('B', '2026-08-02', 'neg')]
    const eng = new Engine(makeDataset(UNITS, tests, [med('A', '2026-08-01', 'V1')]))
    const all = per(['202607', '202608', '202609', '202610', '202611', '202612'])
    const facts = askFacts(eng, 'D', all, all.months)

    it('builds aggregate statements only, never patient IDs', () => {
        expect(facts.length).toBeGreaterThan(3)
        expect(facts.join(' ')).not.toContain(anonId('A'))
        expect(facts.join(' ')).not.toMatch(/\bMARS-/)
        expect(facts.every((f) => f.length <= 600)).toBe(true)
        expect(facts.some((f) => f.startsWith('Evidence behind'))).toBe(true)
    })
    it('shows quoted statements and reviewed notes only; drops all model prose', () => {
        expect(resolveAnswer(['[[fact:1]]'], facts)).toEqual([facts[0]])
        expect(resolveAnswer(['This pattern needs a look at the facility.', 'Positivity rose to 45%.', 'This shows artemether resistance.', '[[fact:99]]'], facts)).toEqual([])
    })
})
