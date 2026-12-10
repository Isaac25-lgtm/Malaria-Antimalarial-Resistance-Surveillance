// Patient names and details, for identified display only (MARS_IDENTIFIED=1 and an account eRegisters lets see them).
// Read through the gateway in batches of at most 50 listed people, kept in memory for this browser tab only: never
// written to the encrypted cache, never exported unless identified display is on, never sent to Ask MARS.
import { PERSON_ATTRIBUTES, PROGRAM } from '../config/eregisters'
import { daysBetween } from '../engine/periods'
import type { DataEngineLike } from './loader'
import { anonId } from './transform'

export const PERSON_FIELDS = 'trackedEntity,attributes[attribute,displayName,value]'
export const PEOPLE_BATCH = 50

export interface Person {
    name: string
    sex?: string
    dob?: string
    age?: number
    village?: string
    parish?: string
    phone?: string
    /** every attribute eRegisters returned, labelled */
    all: { label: string; value: string }[]
}

const PEOPLE = new Map<string, Person>()
let generation = 0

export function toPerson(attrs: { attribute: string; displayName?: string; value?: string }[], today: string): Person {
    const a: Record<string, string> = {}
    for (const x of attrs) if (x.value != null && String(x.value).trim()) a[x.attribute] = String(x.value).trim()
    const dob = a[PERSON_ATTRIBUTES.dob]?.slice(0, 10)
    const days = dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) ? daysBetween(dob, today) : NaN
    return {
        name: [a[PERSON_ATTRIBUTES.firstName], a[PERSON_ATTRIBUTES.surname]].filter(Boolean).join(' '),
        sex: a[PERSON_ATTRIBUTES.sex],
        dob,
        age: Number.isFinite(days) && days >= 0 ? Math.floor(days / 365.25) : undefined,
        village: a[PERSON_ATTRIBUTES.village],
        parish: a[PERSON_ATTRIBUTES.parish],
        phone: a[PERSON_ATTRIBUTES.phone],
        all: attrs
            .filter((x) => x.value != null && String(x.value).trim())
            .map((x) => ({ label: (x.displayName || x.attribute).replace(/^MR\s*[-:]\s*/, ''), value: String(x.value).trim() })),
    }
}

export const personOf = (p: string): Person | undefined => PEOPLE.get(p)
/** Every word of the names, villages and parishes held for identified display: never sent to Ask MARS's provider. */
export function loadedNameWords(): Set<string> {
    const out = new Set<string>()
    for (const x of PEOPLE.values())
        for (const v of [x.name, x.village, x.parish, ...x.all.map((a) => a.value)])
            for (const w of String(v || '').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’/-]*/gu) || []) out.add(w)
    return out
}
/** The name when identified display is on and known, otherwise the anonymous ID. */
export const personLabel = (p: string, identified: boolean): string => (identified && PEOPLE.get(p)?.name) || anonId(p)
/** Sex, age and village, for a second line under the name. */
export const personDetail = (p: string): string => {
    const x = PEOPLE.get(p)
    if (!x) return ''
    return [x.sex, x.age != null ? `${x.age} yrs` : '', x.village].filter(Boolean).join(' · ')
}

/** Read the people not yet known, 50 at a time. People eRegisters does not return stay anonymous. */
export async function loadPeople(eng: DataEngineLike, ids: string[], today: string, signal?: AbortSignal): Promise<number> {
    const started = generation
    const missing = [...new Set(ids)].filter((p) => !PEOPLE.has(p))
    let added = 0
    for (let i = 0; i < missing.length; i += PEOPLE_BATCH) {
        if (signal?.aborted) break
        const batch = missing.slice(i, i + PEOPLE_BATCH)
        const r: any = await eng.query(
            { t: { resource: 'tracker/trackedEntities', params: { trackedEntities: batch.join(','), program: PROGRAM, fields: PERSON_FIELDS, pageSize: batch.length } } },
            { signal }
        )
        if (signal?.aborted || started !== generation) return added
        for (const t of r?.t?.trackedEntities || r?.t?.instances || []) {
            if (!t?.trackedEntity || !batch.includes(t.trackedEntity)) continue
            PEOPLE.set(t.trackedEntity, toPerson(t.attributes || [], today))
            added++
        }
    }
    return added
}

export function clearPeople() {
    generation++
    PEOPLE.clear()
}
