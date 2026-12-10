// Weekly HMIS 033b figures from eHMIS, through the gateway's /hmis route (a second sign-in, kept separate from
// eRegisters). Aggregate figures only; held in memory for this tab.
import { W033B, WEEKLY_REPORTING } from '../config/ehmis'
import { channelPeriods, isoWeekOf, period, toWeekSeries, type WeekSeries } from '../engine/channel'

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

/** Confirmed cases and reporting rates for the channel period (5 baseline years + this year) for these places. */
export async function loadChannelSeries(ids: string[], today: string): Promise<Map<string, WeekSeries>> {
    const { year, week } = isoWeekOf(today)
    const periods = channelPeriods(year, week).join(';')
    const missing = [...new Set(ids)].filter((id) => !cache.has(id))
    for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH)
        const g = await analytics([
            ['dimension', `dx:${W033B.confirmed};${WEEKLY_REPORTING}`],
            ['dimension', `pe:${periods}`],
            ['dimension', `ou:${batch.join(';')}`],
            ['skipMeta', 'true'],
        ])
        const got = toWeekSeries(g.rows, g.headers, W033B.confirmed, WEEKLY_REPORTING)
        for (const id of batch) cache.set(id, got.get(id) || new Map())
    }
    return new Map(ids.map((id) => [id, cache.get(id) || new Map()]))
}

/** Every 033b malaria figure for one place, for this year's weeks: period -> item -> value. */
export async function loadWeekDetail(id: string, today: string): Promise<Record<string, Partial<Record<keyof typeof W033B, number>>>> {
    const hit = detailCache.get(id)
    if (hit) return hit
    const { year, week } = isoWeekOf(today)
    const periods = Array.from({ length: week }, (_, i) => period(year, i + 1)).join(';')
    const byId = new Map<string, keyof typeof W033B>(Object.entries(W033B).map(([k, v]) => [v, k as keyof typeof W033B]))
    const g = await analytics([['dimension', `dx:${Object.values(W033B).join(';')}`], ['dimension', `pe:${periods}`], ['filter', `ou:${id}`], ['skipMeta', 'true']])
    const [dx, pe, v] = ['dx', 'pe', 'value'].map((n) => g.headers.indexOf(n))
    const out: Record<string, Partial<Record<keyof typeof W033B, number>>> = {}
    for (const r of g.rows) {
        const key = byId.get(r[dx])
        const n = Number(r[v])
        if (key && Number.isFinite(n)) (out[r[pe]] ??= {})[key] = n
    }
    detailCache.set(id, out)
    return out
}

/** Cached series only (no network): for Ask MARS statements. */
export const cachedSeries = (id: string): WeekSeries | undefined => cache.get(id)
