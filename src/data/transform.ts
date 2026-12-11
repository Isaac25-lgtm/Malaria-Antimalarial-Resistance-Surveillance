// Pure transformations from eRegisters API responses to MARS records. No network here (unit-tested).
// Only the fields MARS needs are kept; every other value in a response is dropped on arrival.
import { classifyResult, DE, MALARIA_TESTS, ANTIMALARIALS } from '../config/eregisters'
import type { CountTable, Med, OrgUnit, ServerCounts, Test } from '../engine/types'

export interface RawEvent {
    event: string
    trackedEntity?: string
    orgUnit: string
    occurredAt?: string
    programStage?: string
    dataValues?: { dataElement: string; value?: string }[]
}

const values = (e: RawEvent): Record<string, string | undefined> => {
    const out: Record<string, string | undefined> = {}
    for (const d of e.dataValues || []) out[d.dataElement] = d.value
    return out
}
const day = (s?: string): string | null => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null)
const num = (s?: string): number | null => (s == null || String(s).trim() === '' || !Number.isFinite(+s) ? null : +s)

/** A laboratory record becomes a Test only if its test type is a malaria test. */
export function toTest(e: RawEvent): Test | null {
    const dv = values(e)
    const m = MALARIA_TESTS[(dv[DE.testType] || '').trim()]
    const d = day(e.occurredAt)
    if (!m || !d || !e.trackedEntity || !e.orgUnit) return null
    const { r, species } = classifyResult(dv[DE.result])
    const t: Test = { id: e.event, p: e.trackedEntity, ou: e.orgUnit, d, m, r, v: dv[DE.parent]?.trim() || null }
    if (species) t.sp = species
    return t
}

/** A medicine record becomes a Med only if it is an antimalarial. */
export function toMed(e: RawEvent): Med | null {
    const dv = values(e)
    const code = (dv[DE.medicine] || '').trim()
    const d = day(e.occurredAt)
    if (!ANTIMALARIALS[code] || !d || !e.trackedEntity || !e.orgUnit) return null
    const given = dv[DE.qtyGiven]
    const qty = num(given)
    const invalidQty = qty == null && String(given ?? '').trim() !== ''
    return { id: e.event, p: e.trackedEntity, ou: e.orgUnit, d, v: dv[DE.parent]?.trim() || null, code, qty, ...(invalidQty ? { invalidQtyGiven: true } : {}), qtyRx: num(dv[DE.qtyPrescribed]) }
}

export interface AnalyticsGrid {
    headers: { name: string }[]
    rows: string[][]
}

/** Event-analytics rows (ou, pe, value) -> facility -> month -> count. */
export function toCounts(g: AnalyticsGrid | null | undefined): CountTable {
    const out: CountTable = {}
    if (!g || !Array.isArray(g.headers) || !Array.isArray(g.rows)) throw new Error('Missing event analytics grid')
    const names = g.headers.map(h => h.name)
    const [org, period, value] = ['ou', 'pe', 'value'].map(name => names.indexOf(name))
    if ([org, period, value].includes(-1)) throw new Error('Unexpected event analytics columns')
    for (const row of g.rows) {
        const facility = row[org]
        const month = row[period]
        const raw = row[value]
        const n = Number(raw)
        if (!facility || !/^\d{6}$/.test(month) || raw == null || !String(raw).trim() || !Number.isSafeInteger(n) || n < 0)
            throw new Error('Invalid event analytics count')
        const byMonth = (out[facility] ??= {})
        byMonth[month] = (byMonth[month] ?? 0) + n
    }
    return out
}

export function addLabCounts(grid: AnalyticsGrid, counts: ServerCounts, typeField: string, resultField?: string): void {
    const names = grid.headers.map((h) => h.name)
    const indexOf = (field: string) => names.findIndex((name) => name === field || name === field.slice(field.lastIndexOf('.') + 1))
    const [type, org, month, value] = [typeField, 'ou', 'pe', 'value'].map(indexOf)
    const result = resultField ? indexOf(resultField) : -1
    if ([type, org, month, value].includes(-1) || (resultField && result === -1)) throw new Error('Unexpected eRegisters laboratory analytics columns')
    const add = (table: CountTable, f: string, m: string, count: number) => {
        const row = (table[f] ??= {})
        row[m] = (row[m] ?? 0) + count
    }
    for (const row of grid.rows) {
        const method = MALARIA_TESTS[row[type]?.trim()]
        if (!method) continue
        const n = Number(row[value])
        const [f, m] = [row[org], row[month]]
        if (!f || !m || !Number.isSafeInteger(n) || n < 0 || row[value] === '') throw new Error('Unexpected eRegisters laboratory count')
        if (result === -1) {
            add(counts.tests, f, m, n)
            add(counts[method]!, f, m, n)
            continue
        }
        const r = classifyResult(row[result]).r
        if (r !== 'pos' && r !== 'neg') continue
        add(counts[r], f, m, n)
        if (method === 'rdt') add(r === 'pos' ? counts.posRdt! : counts.negRdt!, f, m, n)
        if (method === 'bs') add(r === 'pos' ? counts.posBs! : counts.negBs!, f, m, n)
    }
}

/** Aggregate analytics rows (dx, ou, pe, value) -> facility -> month -> dx -> value. */
export function toDxTable(g: AnalyticsGrid | null | undefined): Record<string, Record<string, Record<string, number>>> {
    const out: Record<string, Record<string, Record<string, number>>> = {}
    if (!g?.rows) return out
    const H = g.headers.map((h) => h.name)
    const [id, io, ip, iv] = [H.indexOf('dx'), H.indexOf('ou'), H.indexOf('pe'), H.indexOf('value')]
    for (const r of g.rows) {
        const v = parseFloat(r[iv])
        if (!Number.isFinite(v)) continue
        const f = (out[r[io]] = out[r[io]] || {})
        ;(f[r[ip]] = f[r[ip]] || {})[r[id]] = v
    }
    return out
}

/** Org units from the API -> the dashboard's tree, with children lists. */
export function buildUnits(rows: { id: string; name: string; level: number; parent?: { id: string } | null }[]): Record<string, OrgUnit> {
    const units: Record<string, OrgUnit> = {}
    for (const r of rows) units[r.id] = { id: r.id, name: String(r.name).trim(), level: r.level, parent: r.parent?.id || null, children: [] }
    for (const u of Object.values(units)) if (u.parent && units[u.parent]) units[u.parent].children.push(u.id)
    for (const u of Object.values(units)) u.children.sort((a, b) => units[a].name.localeCompare(units[b].name))
    return units
}

/** Anonymous patient ID shown on screen: stable, short, not the eRegisters reference. 40-bit, collision-safe for 10^5 people. */
export function anonId(p: string): string {
    let h1 = 0x811c9dc5
    let h2 = 0x01000193
    for (let i = 0; i < p.length; i++) {
        const c = p.charCodeAt(i)
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
        h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0
        h2 = (h2 ^ (h2 >>> 13)) >>> 0
    }
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let x = BigInt(h1) * 4294967296n + BigInt(h2)
    let s = ''
    for (let i = 0; i < 8; i++) {
        s += A[Number(x % 32n)]
        x /= 32n
    }
    return 'MARS-' + s
}
