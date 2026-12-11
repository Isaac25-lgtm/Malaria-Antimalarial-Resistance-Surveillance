// Every account sees only its own places (owner, 11 Dec 2026): MARS builds its place list from the signed-in account's
// own org units, and every request it makes names only those places or places under them. eRegisters then authorises
// each read with the user's own session (live, Pader account: other districts and national return 403/409).
import { expect, it } from 'vitest'
import { loadDataset, loadUserScope, type DataEngineLike } from '../src/data/loader'

const me = (dataView: any[], capture: any[] = dataView) => ({
    username: 'synthetic', displayName: 'Synthetic account',
    organisationUnits: capture, dataViewOrganisationUnits: dataView, teiSearchOrganisationUnits: capture,
})
const meServer = (body: any): DataEngineLike => ({
    async query(q) {
        if (q.r.resource === 'me') return { r: body }
        if (q.r.resource.startsWith('programs/')) return { r: { access: { data: { read: true } } } }
        throw new Error('unexpected ' + q.r.resource)
    },
})

it('takes the places from the signed-in account: facility, district, or several, without duplicates', async () => {
    const fac = { id: 'F0000000001', displayName: 'Synthetic HC III', level: 6, path: '/N/R/D0000000001/S/F0000000001' }
    const dis = { id: 'D0000000001', displayName: 'Synthetic District', level: 3, path: '/N/R/D0000000001' }
    const other = { id: 'D0000000002', displayName: 'Second District', level: 3, path: '/N/R/D0000000002' }
    expect((await loadUserScope(meServer(me([fac])))).roots.map((r) => r.id)).toEqual(['F0000000001'])
    // a facility inside an assigned district is not a second root
    expect((await loadUserScope(meServer(me([dis, fac])))).roots.map((r) => r.id)).toEqual(['D0000000001'])
    expect((await loadUserScope(meServer(me([dis, other])))).roots.map((r) => r.id)).toEqual(['D0000000002', 'D0000000001']) // by level, then name
    // no data-view places: the capture places are used, never anything wider
    expect((await loadUserScope(meServer(me([], [fac])))).roots.map((r) => r.id)).toEqual(['F0000000001'])
    expect((await loadUserScope(meServer(me([], [])))).roots).toEqual([])
})

it('a facility account only ever asks for its own facility', async () => {
    const asked: string[] = []
    const eng: DataEngineLike = {
        async query(q) {
            const { resource, params = {} } = q.r as { resource: string; params?: Record<string, any> }
            const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).flatMap((x) => String(x).split(','))
            for (const f of list(params.filter)) if (f.startsWith('path:like:')) asked.push(f.slice(10))
            for (const d of list(params.dimension)) if (d.startsWith('ou:')) asked.push(...d.slice(3).split(';'))
            if (params.orgUnit) asked.push(String(params.orgUnit))
            if (resource === 'organisationUnits') return { r: { organisationUnits: [{ id: 'F0000000001', displayName: 'Synthetic HC III', level: 6, parent: { id: 'S' } }] } }
            if (resource.startsWith('analytics')) return { r: { headers: [], rows: [] } }
            if (resource === 'tracker/events') return { r: { instances: [], pager: { total: 0, pageCount: 1 } } }
            return { r: {} }
        },
    }
    const scope = { username: 'synthetic', displayName: 'Synthetic account', roots: [{ id: 'F0000000001', name: 'Synthetic HC III', level: 6 }], patients: true }
    await loadDataset(eng, scope, undefined, undefined, { now: new Date('2026-08-15T12:00:00Z') })
    expect(asked.length).toBeGreaterThan(0)
    expect(new Set(asked.filter((x) => x !== 'LEVEL-6'))).toEqual(new Set(['F0000000001']))
})
