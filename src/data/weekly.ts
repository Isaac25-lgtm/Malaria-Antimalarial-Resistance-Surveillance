// Weekly HMIS 033b figures from eHMIS, through the gateway's /hmis route (a second sign-in, kept separate from
// eRegisters). Aggregate figures only; held in memory for this tab.
import { DATA_START_YEAR, FACILITY_WEEK_CAPS, POPULATION, W033B, WEEKLY_REPORTING } from '../config/ehmis'
import { isoWeekOf, isoWeeksInYear, period, toWeekSeries, windowPeriods, type WeekSeries } from '../engine/channel'

const BATCH = 50
const cache = new Map<string, WeekSeries>()
const detailCache = new Map<string, Record<string, Partial<Record<keyof typeof W033B, number>>>>()
let signedIn: Promise<boolean> | null = null

/** Whether this browser has an eHMIS session (checked once per page load). */
export function ehmisSignedIn(): Promise<boolean> {
    signedIn ??= fetch('/hmis/api/me?fields=id', { credentials: 'same-origin' })
        .then((r) => r.ok)
        .catch(() => false)
    return signedIn
}

async function analytics(params: [string, string][]): Promise<{ headers: string[]; rows: string[][] }> {
    const q = new URLSearchParams(params)
    const r = await fetch('/hmis/api/analytics?' + q, { credentials: 'same-origin' })
    if (r.status === 401) {
        signedIn = Promise.resolve(false)
        throw new Error('signed-out')
    }
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    const j = await r.json()
    return { headers: (j.headers || []).map((h: { name: string }) => h.name), rows: j.rows || [] }
}

/** Requests in flight, so panels needing the same places share one download. */
const pending = new Map<string, Promise<void>>()

/**
 * Confirmed cases and reporting rates for these places, for this year and enough history for recent years' channels.
 * `under` asks eHMIS for every place at a level below a root in one request (e.g. all districts of Uganda: about 3 s),
 * instead of batches of named places.
 */
export async function loadChannelSeries(ids: string[], today: string, under?: { root: string; level: number }): Promise<Map<string, WeekSeries>> {
    const { year, week } = isoWeekOf(today)
    const periods = windowPeriods(year, week, DATA_START_YEAR).join(';')
    const fetchFor = async (ou: string, expect: string[]) => {
        const g = await analytics([
            ['dimension', `dx:${W033B.confirmed};${WEEKLY_REPORTING}`],
            ['dimension', `pe:${periods}`],
            ['dimension', `ou:${ou}`],
            ['skipMeta', 'true'],
        ])
        const got = toWeekSeries(g.rows, g.headers, W033B.confirmed, WEEKLY_REPORTING)
        for (const [id, s] of got) cache.set(id, s)
        for (const id of expect) if (!cache.has(id)) cache.set(id, new Map())
    }
    const waits: Promise<void>[] = []
    const need = [...new Set(ids)].filter((id) => !cache.has(id))
    if (under && need.length > 1) {
        const key = `${under.root};LEVEL-${under.level}`
        let job = pending.get(key)
        if (!job) {
            job = fetchFor(key, need).finally(() => pending.delete(key))
            pending.set(key, job)
        }
        waits.push(job)
    } else {
        const fresh = need.filter((id) => !pending.has(id))
        for (let i = 0; i < fresh.length; i += BATCH) {
            const batch = fresh.slice(i, i + BATCH)
            const job = fetchFor(batch.join(';'), batch).finally(() => batch.forEach((id) => pending.delete(id)))
            batch.forEach((id) => pending.set(id, job))
        }
        for (const id of need) {
            const job = pending.get(id)
            if (job) waits.push(job)
        }
    }
    await Promise.all(waits)
    return new Map(ids.map((id) => [id, cache.get(id) || new Map()]))
}

/** Every 033b malaria figure for one place, for the weeks of one year: period -> item -> value. */
export async function loadWeekDetail(id: string, year: number, today: string): Promise<Record<string, Partial<Record<keyof typeof W033B, number>>>> {
    const hit = detailCache.get(id + '|' + year)
    if (hit) return hit
    const now = isoWeekOf(today)
    const last = year === now.year ? now.week : isoWeeksInYear(year)
    const periods = Array.from({ length: last }, (_, i) => period(year, i + 1)).join(';')
    const byId = new Map<string, keyof typeof W033B>(Object.entries(W033B).map(([k, v]) => [v, k as keyof typeof W033B]))
    const g = await analytics([['dimension', `dx:${Object.values(W033B).join(';')}`], ['dimension', `pe:${periods}`], ['filter', `ou:${id}`], ['skipMeta', 'true']])
    const [dx, pe, v] = ['dx', 'pe', 'value'].map((n) => g.headers.indexOf(n))
    const out: Record<string, Partial<Record<keyof typeof W033B, number>>> = {}
    for (const r of g.rows) {
        const key = byId.get(r[dx])
        const n = Number(r[v])
        if (key && Number.isFinite(n)) (out[r[pe]] ??= {})[key] = n
    }
    detailCache.set(id + '|' + year, out)
    return out
}

// ---------- places the eHMIS account can see (for the normal channel's own place picker) ----------
export interface EhmisPlace {
    id: string
    name: string
    level: number
    parent: string | null
}
const places = new Map<string, EhmisPlace>()
const loadedUnder = new Set<string>()
let roots: Promise<string[]> | null = null
const PLACE_FIELDS = 'id,name,level,parent[id]'

async function getJson(path: string, params: [string, string][]): Promise<any> {
    const r = await fetch(`/hmis/api/${path}?` + new URLSearchParams(params), { credentials: 'same-origin' })
    if (r.status === 401) throw new Error('signed-out')
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    return r.json()
}
function keep(rows: { id: string; name: string; level: number; parent?: { id: string } }[]) {
    for (const o of rows) places.set(o.id, { id: o.id, name: String(o.name).trim(), level: o.level, parent: o.parent?.id || null })
}

/** The account's eHMIS view roots, with the regions and districts under them (one request each). */
export function loadEhmisPlaces(): Promise<string[]> {
    roots ??= (async () => {
        const me = await getJson('me', [['fields', 'id,dataViewOrganisationUnits[id,name,level]']])
        const rs: { id: string; name: string; level: number }[] = me.dataViewOrganisationUnits || []
        keep(rs)
        for (const r of rs) {
            const j = await getJson('organisationUnits', [['fields', PLACE_FIELDS], ['filter', `path:like:${r.id}`], ['filter', 'level:le:3'], ['paging', 'false']])
            keep(j.organisationUnits || [])
        }
        return rs.map((r) => r.id)
    })().catch((e) => {
        roots = null
        throw e
    })
    return roots
}

/** Sub-counties and health facilities inside a district, loaded once. */
export async function loadPlacesUnder(district: string): Promise<void> {
    if (loadedUnder.has(district)) return
    const j = await getJson('organisationUnits', [['fields', PLACE_FIELDS], ['filter', `path:like:${district}`], ['filter', 'level:le:6'], ['paging', 'false']])
    keep(j.organisationUnits || [])
    loadedUnder.add(district)
}

export const ehmisPlace = (id: string): EhmisPlace | undefined => places.get(id)
export const ehmisChildren = (id: string): EhmisPlace[] => [...places.values()].filter((p) => p.parent === id).sort((a, b) => a.name.localeCompare(b.name))
/** Every loaded place under `id` at the given level. */
export function ehmisDescendants(id: string, level: number): EhmisPlace[] {
    const out: EhmisPlace[] = []
    const walk = (p: string) => {
        for (const c of ehmisChildren(p)) {
            if (c.level === level) out.push(c)
            else if (c.level < level) walk(c.id)
        }
    }
    walk(id)
    return out
}

/** Cached series only (no network): for Ask MARS statements. */
export const cachedSeries = (id: string): WeekSeries | undefined => cache.get(id)

// ---------- population (107a-PP01 Projected Population, yearly) for incidence per 1,000 ----------
const popCache = new Map<string, number | null>()

/** Projected population for these places in a year (falls back to the previous year where a value is missing). */
export async function loadPopulation(ids: string[], year: number): Promise<Map<string, number | null>> {
    const missing = [...new Set(ids)].filter((id) => !popCache.has(id + '|' + year))
    for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH)
        const g = await analytics([['dimension', `dx:${POPULATION}`], ['dimension', `pe:${year};${year - 1}`], ['dimension', `ou:${batch.join(';')}`], ['skipMeta', 'true']])
        const [pe, ou, v] = ['pe', 'ou', 'value'].map((n) => g.headers.indexOf(n))
        const got = new Map<string, Record<string, number>>()
        for (const r of g.rows) {
            const n = Number(r[v])
            if (Number.isFinite(n) && n > 0) (got.get(r[ou]) || got.set(r[ou], {}).get(r[ou])!)[r[pe]] = n
        }
        for (const id of batch) {
            const x = got.get(id) || {}
            popCache.set(id + '|' + year, x[String(year)] ?? x[String(year - 1)] ?? null)
        }
    }
    return new Map(ids.map((id) => [id, popCache.get(id + '|' + year) ?? null]))
}

// ---------- one week, facility by facility, with implausible values left out ----------
export type WeekItems = Partial<Record<keyof typeof W033B, number>>
export interface WeekTotals {
    totals: WeekItems
    facilities: number
    excluded: { facility: string; item: keyof typeof W033B; value: number }[]
}
const weekCache = new Map<string, WeekTotals>()

/** All 033b malaria items for one week, summed facility by facility; a value above FACILITY_WEEK_CAPS is left out. */
export async function loadWeekTotals(place: string, isFacility: boolean, wk: string): Promise<WeekTotals> {
    const hit = weekCache.get(place + '|' + wk)
    if (hit) return hit
    const byId = new Map<string, keyof typeof W033B>(Object.entries(W033B).map(([k, v]) => [v, k as keyof typeof W033B]))
    const q = new URLSearchParams([
        ['dimension', `dx:${Object.values(W033B).join(';')}`],
        ['dimension', `ou:${isFacility ? place : place + ';LEVEL-6'}`],
        ['filter', `pe:${wk}`],
        ['skipMeta', 'false'],
    ])
    const r = await fetch('/hmis/api/analytics?' + q, { credentials: 'same-origin' })
    if (r.status === 401) throw new Error('signed-out')
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    const j = await r.json()
    const H: string[] = (j.headers || []).map((h: { name: string }) => h.name)
    const [dx, ou, v] = ['dx', 'ou', 'value'].map((n) => H.indexOf(n))
    const names: Record<string, { name?: string }> = j.metaData?.items || {}
    const out: WeekTotals = { totals: {}, facilities: 0, excluded: [] }
    const seen = new Set<string>()
    for (const row of j.rows || []) {
        const item = byId.get(row[dx])
        const n = Number(row[v])
        if (!item || !Number.isFinite(n)) continue
        seen.add(row[ou])
        if (n > FACILITY_WEEK_CAPS[item]) {
            out.excluded.push({ facility: names[row[ou]]?.name || row[ou], item, value: n })
            continue
        }
        out.totals[item] = (out.totals[item] ?? 0) + n
    }
    out.facilities = seen.size
    out.excluded.sort((a, b) => b.value - a.value)
    weekCache.set(place + '|' + wk, out)
    return out
}
