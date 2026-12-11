import { expect, it, vi } from 'vitest'
import { W033B, WEEKLY_REPORTING, POPULATION } from '../src/config/ehmis'
import { binomialUpperTail } from '../src/engine/audit'
import { normalChannel, upsurgeStatus, toWeekSeries, incidenceWeek } from '../src/engine/channel'
import { defOf } from '../src/ui/definitions'
import { clearPeople, loadPeople, personOf } from '../src/data/people'
import { loadPopulation, clearWeekly, loadEhmisPlaces } from '../src/data/weekly'
import { incidenceDistricts } from '../src/ui/channel'

vi.mock('@dhis2/app-runtime', () => ({ useDataEngine: () => ({}) }))

it('Ask: the gateway rebuilds the question itself and never forwards identifiers', async () => {
    const { default: worker } = await import('../deploy/cloudflare/worker.js')
    const outbound: { messages: { content: string }[] }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, opt: RequestInit) => {
        if (url.includes('/api/organisationUnits/PaderDist01?')) {
            expect(new Headers(opt.headers).get('cookie')).toBe('JSESSIONID=round-four')
            return Response.json({ name: 'Pader District', ancestors: [{ name: 'Uganda' }] })
        }
        if (url.includes('/api/organisationUnits?')) return Response.json({ organisationUnits: [{ name: 'Pader District' }] })
        if (url.endsWith('/models')) return Response.json({ data: [{ id: 'deepseek-chat' }] })
        outbound.push(JSON.parse(String(opt.body)))
        return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: ['[[fact:1]]', 'This needs a look.'], page: 'repeats' }) } }] })
    }))
    const ask = (body: unknown) => worker.fetch(new Request('https://mars.example/ai/ask', {
        method: 'POST', headers: { cookie: 'JSESSIONID=round-four; MARS_HMIS=other-session' }, body: JSON.stringify(body),
    }), { DEEPSEEK_API_KEY: 'synthetic' })
    try {
        const privateText = 'Synthetic Person of Synthetic Village on 2 December 2026'
        // nothing recognisable left: refused before anything leaves
        for (const q of ['0772123456', 'Akello 12/03/2025', '+256 772 123 456']) expect((await ask({ question: q, place: 'PaderDist01', period: '202612', facts: [] })).status).toBe(400)
        expect(outbound).toHaveLength(0)
        // raw text sent by a modified browser is filtered again; person-like statements are blanked
        const response = await ask({ question: `why did ${privateText} test positive again in pader`, place: 'PaderDist01', period: '202612',
            facts: ['Pader District: 66 people tested positive again.', `${privateText} tested positive.`, 'Ref MARS-ABCD2345 was seen.'] })
        expect(response.status).toBe(200)
        const sent = outbound[0].messages[1].content
        expect(sent).toContain('[[fact:1]] Pader District: 66 people tested positive again.')
        expect(sent).toContain('[[fact:2]] (not available)')
        expect(sent).toContain('[[fact:3]] (not available)')
        expect(sent).toContain('Period: Dec 2026')
        expect(sent).not.toMatch(/Synthetic|MARS-ABCD2345|December|\b2 /)
        // prose from the model is never passed on
        expect(await response.json()).toEqual({ answer: ['[[fact:1]]'], page: 'repeats' })
    } finally { vi.unstubAllGlobals() }
})

it('does not count a missing week as part of a run while allowing the reporting exception', () => {
    const data = new Map<string,{cases:number|null;rr:number|null}>()
    for (let year=2021;year<=2025;year++) for (const week of [1,2,3]) data.set(year+'W'+week,{cases:20,rr:100})
    data.set('2026W1',{cases:30,rr:100})
    data.set('2026W3',{cases:30,rr:100})
    expect(upsurgeStatus(normalChannel(data,2026)).inUpsurge).toBe(false)
    data.set('2026W2',{cases:null,rr:30})
    expect(upsurgeStatus(normalChannel(data,2026)).inUpsurge).toBe(true)
})

it('keeps invalid rows unknown and requires a reporting quorum for the incidence map', () => {
    const grid = toWeekSeries([[W033B.confirmed,'2026W1','D',' '],[WEEKLY_REPORTING,'2026W2','D','81']],
        ['dx','pe','ou','value'],W033B.confirmed,WEEKLY_REPORTING)
    // an invalid case row stays unknown (never a zero)
    expect(grid.get('D')?.get('2026W1')?.cases ?? null).toBeNull()
    expect(incidenceWeek(['D','E','F'],grid,2026)).toBeUndefined()
    expect(incidenceWeek(['D','E'],grid,2026)).toBe(2)
})

it('checks independent binomial reference values and degenerate probabilities', () => {
    expect(binomialUpperTail(5,12,0.1)).toBeCloseTo(0.00432934327,10)
    expect(binomialUpperTail(1,10,0)).toBe(0)
    expect(binomialUpperTail(1,10,1)).toBe(1)
    expect(binomialUpperTail(1,200000,0.1)).toBeCloseTo(1,9)
})

it('places an actual definition beside every named Overview panel', () => {
    for (const label of ['Overview map','Malaria tests conducted by month','Test positivity rate by month','Places to look at','Key findings'])
        expect(defOf(label)?.what, label).toBeTruthy()
})

it('does not repopulate names when an account changes while a request is pending',async () => {
    const uid = 'Synthetic01'
    let release!: (x:unknown)=>void
    const read = loadPeople({query:()=>new Promise(resolve=>{release=resolve})},[uid],'2026-12-10')
    clearPeople()
    release({t:{instances:[{trackedEntity:uid,attributes:[]}]}})
    await read
    expect(personOf(uid)).toBeUndefined()
})

it('uses only the current pop year or its predecessor and clears session data', async () => {
    vi.stubGlobal('fetch',vi.fn(async () => Response.json({headers:['dx','pe','ou','value'].map(name=>({name})),
        rows:[[POPULATION,'2025','Synthetic01','1000']]})))
    try {
        expect((await loadPopulation(['Synthetic01'],2026)).get('Synthetic01')).toBe(1000)
        clearWeekly()
        await loadPopulation(['Synthetic01'],2026)
        expect(fetch).toHaveBeenCalledTimes(2)
    } finally { vi.unstubAllGlobals() }
})

it('restricts eHMIS response metadata to the reported facilities and supports expired sessions', async () => {
    const { default: worker } = await import('../deploy/cloudflare/worker.js')
    const params = new URLSearchParams([['dimension','dx:'+W033B.confirmed],['dimension','ou:Facility001'],['dimension','pe:2026W1'],['skipMeta','false']])
    const route = 'https://mars.example/hmis/api/analytics?' + params
    const ask = () => worker.fetch(new Request(route,{headers:{ cookie:'MARS_HMIS=week; JSESSIONID=other' }}),{})
    const send = vi.fn().mockResolvedValueOnce(Response.json({
        headers:['dx','ou','pe','value'].map(name=>({name,extra:'excluded'})),
        rows:[[W033B.confirmed,'Facility001','2026W1','7']],
        metaData:{items:{Facility001:{name:'Facility',extra:'excluded'}, Facility002:{name:'excluded'}}},
    })).mockResolvedValueOnce(new Response(null,{status:302,headers:{location:'/login'}}))
    vi.stubGlobal('fetch',send)
    try {
        expect(await (await ask()).text()).not.toContain('excluded')
        expect((await ask()).status).toBe(401)
        expect(new Headers(send.mock.calls[0][1].headers).get('cookie')).toBe('JSESSIONID=week')
    } finally { vi.unstubAllGlobals() }
})

it('uses the all-negative label only when every linked test is negative', async () => {
    const { dataAudit } = await import('../src/engine/audit')
    const { Engine } = await import('../src/engine/engine')
    const { makeDataset, UNITS, test, med, per } = await import('./helpers')
    const labs = [test('A','2026-07-01','neg',{v:'one'}),test('A','2026-07-01','nr',{v:'one'})]
    const meds = [med('A','2026-08-01','one')]
    const result = dataAudit(new Engine(makeDataset(UNITS,labs,meds)), 'D', per(['202608']))
    expect(result?.issues.find(issue => issue.id === 'negativeVisit')?.n).toBe(0)
})

it('includes the selected district for a district-only eHMIS account', async () => {
    vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path.includes('/me?')
        ? {dataViewOrganisationUnits:[{id:'District001',name:'Synthetic district',level:3}]}
        : {organisationUnits:[]})))
    try {
        clearWeekly()
        await loadEhmisPlaces()
        expect(incidenceDistricts('District001',3).ids).toEqual(['District001'])
    } finally { clearWeekly(); vi.unstubAllGlobals() }
})
