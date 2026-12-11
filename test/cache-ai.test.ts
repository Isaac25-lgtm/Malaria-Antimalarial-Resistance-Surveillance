import { describe, expect, it } from 'vitest'
import { factTag, qualitativeText, resolveFactLine } from '../src/ai/factReferences'
import { memoryKV, PatientCache } from '../src/data/cache'

const sample = { district: 'D', tests: [{ id: 'T1', p: 'TE1', ou: 'F1', d: '2026-07-01', m: 'rdt' as const, r: 'pos' as const, v: 'V1' }], meds: [], syncedAt: '2026-12-01T00:00:00Z', from: '2026-07-01' }

describe('encrypted patient cache', () => {
    it('stores records encrypted and reads them back', async () => {
        const kv = memoryKV()
        const c = new PatientCache(kv, 'host|user')
        await c.housekeeping()
        await c.write(sample)
        const raw = JSON.stringify(Object.fromEntries(await Promise.all((await kv.keys()).map(async (k) => [k, String(await kv.get(k))]))))
        expect(raw).not.toContain('TE1')
        expect(await c.read('D')).toEqual(sample)
    })
    it('another account signing in wipes the cache', async () => {
        const kv = memoryKV()
        const a = new PatientCache(kv, 'host|alice')
        await a.housekeeping()
        await a.write(sample)
        const b = new PatientCache(kv, 'host|bob')
        await b.housekeeping()
        expect(await b.read('D')).toBeNull()
    })
    it('is wiped after 14 days unused', async () => {
        const kv = memoryKV()
        let now = Date.parse('2026-12-01')
        const c = new PatientCache(kv, 'host|user', () => now)
        await c.housekeeping()
        await c.write(sample)
        now += 15 * 86400000
        const later = new PatientCache(kv, 'host|user', () => now)
        await later.housekeeping()
        expect(await later.read('D')).toBeNull()
    })
})

describe('AI text checks', () => {
    const facts = ['66 people tested positive again 3–28 days after an earlier positive.']
    it('a fact reference resolves to the verified fact', () => {
        expect(resolveFactLine(factTag(0), facts)).toBe(facts[0])
    })
    it('numbers the model writes itself are rejected', () => {
        expect(resolveFactLine('About 70 people tested positive again.', facts)).toBeNull()
        expect(resolveFactLine('Several people tested positive again.', facts)).not.toBeNull()
    })
    it.each(['This confirms antimalarial resistance in Pader.', 'These are treatment failures.', 'AL is no longer working here.', 'Pader is a hotspot.'])('resistance or failure claims are rejected: %s', (t) => {
        expect(qualitativeText(t)).toBe(false)
    })
})
