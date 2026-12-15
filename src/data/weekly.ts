// Weekly HMIS 033b figures from eHMIS, through the gateway's /hmis route (a second sign-in, kept separate from
// eRegisters). Aggregate figures only; held in memory for this tab.
import { DATA_START_YEAR, FACILITY_WEEK_CAPS, POPULATION, W033B, WEEKLY_REPORTING } from '../config/ehmis'
import { channelPeriods, isoWeekOf, selectableYears, toWeekSeries, windowPeriods, type WeekSeries } from '../engine/channel'
import type { FacilityWeek, Item } from '../engine/weeklyChecks'

const BATCH = 50
const cache = new Map<string, WeekSeries>()
let generation = 0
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
    const started = generation
    const r = await fetch('/hmis/api/analytics?' + q, { credentials: 'same-origin' })
    checkSession(r, started)
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    const j = await r.json()
    if (started !== generation) throw new Error('signed-out')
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
    const started = generation
    const recent = windowPeriods(year, week, DATA_START_YEAR)
    const oldest = selectableYears(year, DATA_START_YEAR).slice(-1)[0] ?? year
    const early = channelPeriods(oldest, 1).filter(p => +p.slice(0, 4) >= DATA_START_YEAR && !recent.includes(p))
    const windows = early.length ? [recent, early] : [recent]
    const fetchFor = async (ou: string, expect: string[]) => {
        const replies = await Promise.all(windows.map(periods => analytics([
            ['dimension', `dx:${W033B.confirmed};${WEEKLY_REPORTING}`],
            ['dimension', `pe:${periods.join(';')}`],
            ['dimension', `ou:${ou}`],
            ['skipMeta', 'true'],
        ])))
        if (started !== generation) throw new Error('signed-out')
        const merged = new Map<string, WeekSeries>()
        for (const g of replies) for (const [id, part] of toWeekSeries(g.rows, g.headers, W033B.confirmed, WEEKLY_REPORTING)) {
            const series = merged.get(id) ?? new Map()
            for (const [key, value] of part) series.set(key, value)
            merged.set(id, series)
        }
        for (const [id, series] of merged) cache.set(id, series)
        for (const id of expect) if (!cache.has(id)) cache.set(id, new Map())
    }
    const waits: Promise<void>[] = []
    const need = [...new Set(ids)].filter((id) => !cache.has(id))
    if (under && need.length > 1) {
        const key = `${under.root};LEVEL-${under.level}`
        let job = pending.get(key)
        if (!job) {
            job = fetchFor(key, need).finally(() => { if (started === generation) pending.delete(key) })
            pending.set(key, job)
        }
        waits.push(job)
    } else {
        const fresh = need.filter((id) => !pending.has(id))
        for (let i = 0; i < fresh.length; i += BATCH) {
            const batch = fresh.slice(i, i + BATCH)
            const job = fetchFor(batch.join(';'), batch).finally(() => { if (started === generation) batch.forEach(id => pending.delete(id)) })
            batch.forEach((id) => pending.set(id, job))
        }
        for (const id of need) {
            const job = pending.get(id)
            if (job) waits.push(job)
        }
    }
    await Promise.all(waits)
    if (started !== generation) throw new Error('signed-out')
    return new Map(ids.map((id) => [id, cache.get(id) || new Map()]))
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
    const started = generation
    const r = await fetch(`/hmis/api/${path}?` + new URLSearchParams(params), { credentials: 'same-origin' })
    checkSession(r, started)
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    const data = await r.json()
    if (started !== generation) throw new Error('signed-out')
    return data
}
function keep(rows: { id: string; name: string; level: number; parent?: { id: string } }[]) {
    for (const o of rows) places.set(o.id, { id: o.id, name: String(o.name).trim(), level: o.level, parent: o.parent?.id || null })
}

/** The account's eHMIS view roots, with the regions and districts under them (one request each). */
export function loadEhmisPlaces(): Promise<string[]> {
    const started = generation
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
        if (started === generation) roots = null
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
/** Whether a place sits inside one of the account's eHMIS roots (walking up the places already loaded). */
export function insideRoots(id: string, rootIds: string[]): boolean {
    let p = places.get(id)
    for (let i = 0; p && i < 8; i++) {
        if (rootIds.includes(p.id)) return true
        p = p.parent ? places.get(p.parent) : undefined
    }
    return false
}
export const ehmisPlaceNames = (): string[] => [...places.values()].map((p) => p.name)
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
const popPending = new Map<string, Promise<Map<string, number | null>>>()
export function loadPopulation(ids: string[], year: number): Promise<Map<string, number | null>> {
    // the start-up prefetch and the incidence panel ask for the same places: share one download
    const key = [...new Set(ids)].sort().join(',') + '|' + year
    let job = popPending.get(key)
    if (!job) {
        job = fetchPopulation(ids, year).finally(() => popPending.get(key) === job && popPending.delete(key))
        popPending.set(key, job)
    }
    return job
}
async function fetchPopulation(ids: string[], year: number): Promise<Map<string, number | null>> {
    const missing = [...new Set(ids)].filter((id) => !popCache.has(id + '|' + year))
    for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH)
        const g = await analytics([['dimension', `dx:${POPULATION}`], ['dimension', `pe:${year};${year - 1}`], ['dimension', `ou:${batch.join(';')}`], ['skipMeta', 'true']])
        const [pe, ou, v] = ['pe', 'ou', 'value'].map((n) => g.headers.indexOf(n))
        if ([pe, ou, v].includes(-1)) throw new Error('Unexpected eHMIS population columns')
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
const weekPending = new Map<string, Promise<WeekTotals>>()
export function loadWeekTotals(place: string, isFacility: boolean, wk: string): Promise<WeekTotals> {
    const key = place + '|' + wk
    const hit = weekCache.get(key)
    if (hit) return Promise.resolve(hit)
    // the start-up prefetch and the panel ask for the same week: share one download
    let job = weekPending.get(key)
    if (!job) {
        job = fetchWeekTotals(place, isFacility, wk).finally(() => weekPending.get(key) === job && weekPending.delete(key))
        weekPending.set(key, job)
    }
    return job
}
async function fetchWeekTotals(place: string, isFacility: boolean, wk: string): Promise<WeekTotals> {
    const byId = new Map<string, keyof typeof W033B>(Object.entries(W033B).map(([k, v]) => [v, k as keyof typeof W033B]))
    const q = new URLSearchParams([
        ['dimension', `dx:${Object.values(W033B).join(';')}`],
        ['dimension', `ou:${isFacility ? place : place + ';LEVEL-6'}`],
        ['filter', `pe:${wk}`],
        ['skipMeta', 'false'],
    ])
    const started = generation
    const r = await fetch('/hmis/api/analytics?' + q, { credentials: 'same-origin' })
    checkSession(r, started)
    if (!r.ok) throw new Error(`eHMIS answered ${r.status}`)
    const j = await r.json()
    if (started !== generation) throw new Error('signed-out')
    const H: string[] = (j.headers || []).map((h: { name: string }) => h.name)
    const [dx, ou, v] = ['dx', 'ou', 'value'].map((n) => H.indexOf(n))
    if ([dx, ou, v].includes(-1)) throw new Error('Unexpected eHMIS weekly columns')
    const names: Record<string, { name?: string }> = j.metaData?.items || {}
    const out: WeekTotals = { totals: {}, facilities: 0, excluded: [] }
    const seen = new Set<string>()
    for (const row of j.rows || []) {
        const item = byId.get(row[dx])
        const n = Number(row[v])
        if (!item || !String(row[v] ?? '').trim() || !Number.isFinite(n)) continue
        seen.add(row[ou])
        if (n < 0 || n > FACILITY_WEEK_CAPS[item]) {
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

// ---------- one week's figures facility by facility, for the weekly data checks (owner, 15 Dec 2026) ----------
const detailCache = new Map<string, WeekDetail>()
export interface WeekDetail {
    rows: FacilityWeek[]
    /** confirmed cases per facility in the 12 weeks before, for unusual jumps */
    history: Map<string, number[]>
    /** facilities expected to report, and those that did */
    expected: number
    reported: number
}

/** The ISO weeks before `wk` ("2026W50"), newest first. */
export function weeksBefore(wk: string, count: number): string[] {
    const m = /^(\d{4})W(\d{1,2})$/.exec(wk)
    if (!m) return []
    const jan4 = new Date(Date.UTC(+m[1], 0, 4))
    const monday = jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 864e5 + (+m[2] - 1) * 7 * 864e5
    return Array.from({ length: count }, (_, i) => {
        const { year, week } = isoWeekOf(new Date(monday - (i + 1) * 7 * 864e5).toISOString().slice(0, 10))
        return `${year}W${week}`
    })
}

/**
 * Everything the weekly checks need for a place the account can see: every 033b malaria value by facility, which
 * facilities were expected to report and did, each facility's confirmed cases in the 12 weeks before, and the
 * facility's district. Four read-only requests; eHMIS itself limits them to the account's own places.
 */
export async function loadWeekDetail(place: string, isFacility: boolean, wk: string): Promise<WeekDetail> {
    const key = place + '|' + wk
    const hit = detailCache.get(key)
    if (hit) return hit
    const ou = isFacility ? place : place + ';LEVEL-6'
    const byId = new Map<string, Item>(Object.entries(W033B).map(([k, v]) => [v, k as Item]))
    const started = generation
    const [values, reporting, past] = await Promise.all([
        getJson('analytics', [['dimension', `dx:${Object.values(W033B).join(';')}`], ['dimension', `ou:${ou}`], ['filter', `pe:${wk}`], ['skipMeta', 'false']]),
        getJson('analytics', [['dimension', `dx:${WEEKLY_REPORTING}`], ['dimension', `ou:${ou}`], ['filter', `pe:${wk}`], ['skipMeta', 'false']]),
        getJson('analytics', [['dimension', `dx:${W033B.confirmed}`], ['dimension', `ou:${ou}`], ['dimension', `pe:${weeksBefore(wk, 12).join(';')}`], ['skipMeta', 'true']]),
        isFacility ? Promise.resolve() : loadPlacesUnder(place).catch(() => {}),
    ])
    if (started !== generation) throw new Error('signed-out')
    const col = (g: any, name: string) => (g.headers || []).findIndex((h: { name: string }) => h.name === name)
    const facilities = new Map<string, FacilityWeek>()
    const names: Record<string, { name?: string }> = { ...(reporting.metaData?.items || {}), ...(values.metaData?.items || {}) }
    const districtName = (id: string) => {
        let p = ehmisPlace(id)
        while (p && p.level > 3) p = ehmisPlace(p.parent || '')
        return p && p.level === 3 ? p.name : ''
    }
    const row = (id: string) => {
        let r = facilities.get(id)
        if (!r) facilities.set(id, (r = { id, name: String(names[id]?.name || ehmisPlace(id)?.name || id).trim(), district: districtName(id), v: {}, status: 'unknown' }))
        return r
    }
    {
        const [dx, o, v] = ['dx', 'ou', 'value'].map((h) => col(values, h))
        if ([dx, o, v].includes(-1)) throw new Error('Unexpected eHMIS weekly columns')
        for (const r of values.rows || []) {
            const item = byId.get(r[dx])
            const x = Number(r[v])
            if (!item || !String(r[v] ?? '').trim() || !Number.isFinite(x)) continue
            row(r[o]).v[item] = x
        }
    }
    let expected = 0
    let reported = 0
    {
        const [o, v] = ['ou', 'value'].map((h) => col(reporting, h))
        // 100 = sent, 0 = expected and not sent; a blank value is "unknown" and is not counted either way
        for (const r of reporting.rows || []) {
            const raw = String(r[v] ?? '').trim()
            const x = Number(raw)
            if (!raw || !Number.isFinite(x)) continue
            const f = row(r[o])
            expected++
            if (x > 0) (f.status = 'sent'), reported++
            else f.status = 'missing'
        }
    }
    const history = new Map<string, number[]>()
    {
        const [o, v] = ['ou', 'value'].map((h) => col(past, h))
        for (const r of past.rows || []) {
            const raw = String(r[v] ?? '').trim()
            const x = Number(raw)
            if (!raw || !Number.isFinite(x) || x < 0 || x > FACILITY_WEEK_CAPS.confirmed) continue
            history.set(r[o], [...(history.get(r[o]) || []), x])
        }
    }
    const out = { rows: [...facilities.values()], history, expected, reported }
    detailCache.set(key, out)
    return out
}

export function clearWeekly() {
    generation++
    signedIn = null
    roots = null
    cache.clear()
    pending.clear()
    places.clear()
    loadedUnder.clear()
    popCache.clear()
    weekCache.clear()
    weekPending.clear()
    popPending.clear()
    detailCache.clear()
}

function checkSession(response: Response, started: number) {
    if (started !== generation) throw new Error('signed-out')
    if (response.status === 401) {
        clearWeekly()
        signedIn = Promise.resolve(false)
        throw new Error('signed-out')
    }
}
