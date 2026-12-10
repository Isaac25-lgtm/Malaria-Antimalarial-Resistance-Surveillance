// Ask MARS with DeepSeek: the key stays on the server, only signed-in users can ask, nothing person-like is sent, and
// the browser keeps only quoted statements and number-free text.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askFacts } from '../src/ai/askFacts'
import { resolveFactLine } from '../src/ai/factReferences'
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
    it('sends fixed categories and rejects prose outside the provider contract', async () => {
        const sent: any[] = []
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
            if (url.includes('/api/me')) return Response.json({ id: 'x' })
            if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-chat' }] })
            sent.push(JSON.parse(init.body))
            return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: ['[[fact:1]]', 'This needs a look.'], page: 'repeats' }) } }] })
        }))
        const r = await ask({ topic: 'repeats', categories: ['local', 'synthetic private text', 'stock'] }, env('k'))
        expect(r.status).toBe(200)
        expect(await r.json()).toEqual({ answer: ['[[fact:1]]'], page: 'repeats' })
        const user = sent[0].messages[1].content as string
        expect(user).not.toContain('synthetic private text')
        expect(JSON.parse(user).statements.map((s: { category: string }) => s.category)).toEqual(['local', 'unavailable', 'stock'])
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
    it('keeps quoted statements and number-free text; drops invented numbers and resistance claims', () => {
        expect(resolveFactLine('[[fact:1]]', facts)).toBe(facts[0])
        expect(resolveFactLine('This pattern needs a look at the facility.', facts)).toBe('This pattern needs a look at the facility.')
        expect(resolveFactLine('Positivity rose to 45%.', facts)).toBeNull()
        expect(resolveFactLine('This shows artemether resistance.', facts)).toBeNull()
        expect(resolveFactLine('[[fact:99]]', facts)).toBeNull()
    })
})
