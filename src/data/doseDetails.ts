// Weight and age of first positive visits, and dose, times a day and days of their antimalarial records, for the dose
// check (owner, 10 Dec 2026). Read through the gateway by event ID, 50 at a time; the gateway passes only those values.
// Held in memory for this tab, cleared at sign-out.
import { DETAIL, PROGRAM, STAGES } from '../config/eregisters'
import type { DataEngineLike } from './loader'

export const DOSE_VISIT_FIELDS = 'event,programStage,dataValues[dataElement,value]'
const BATCH = 50

export interface VisitDose {
    weight?: number
    age?: number
}
export interface MedDose {
    dose?: number
    freq?: number
    days?: number
}

const VISITS = new Map<string, VisitDose>()
const MEDS = new Map<string, MedDose>()
let generation = 0

const n = (v: unknown) => {
    const x = Number(String(v ?? '').trim())
    return String(v ?? '').trim() && Number.isFinite(x) ? x : undefined
}

export const visitDose = (id: string | null | undefined): VisitDose | undefined => (id ? VISITS.get(id) : undefined)
export const medDose = (id: string): MedDose | undefined => MEDS.get(id)
export const doseKnown = (id: string): boolean => VISITS.has(id) || MEDS.has(id)

/**
 * Read the visits and medicine records not yet known. `placeOf` gives the account's own place (one of its org units)
 * that holds each record: every request names it, so eRegisters checks the account's scope for that place. Records
 * without a place are not read. `onProgress` gets the share done.
 */
export async function loadDoseDetails(eng: DataEngineLike, ids: string[], placeOf: (id: string) => string | undefined, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<void> {
    const started = generation
    const byPlace = new Map<string, string[]>()
    for (const id of new Set(ids)) {
        const place = id && !doseKnown(id) ? placeOf(id) : undefined
        if (!place) continue
        const group = byPlace.get(place)
        if (group) group.push(id)
        else byPlace.set(place, [id])
    }
    const batches: { place: string; ids: string[] }[] = []
    for (const [place, list] of byPlace) for (let i = 0; i < list.length; i += BATCH) batches.push({ place, ids: list.slice(i, i + BATCH) })
    let done = 0
    const run = async ({ place, ids: batch }: { place: string; ids: string[] }) => {
        const r: any = await eng.query({ e: { resource: 'tracker/events', params: { program: PROGRAM, orgUnit: place, orgUnitMode: 'DESCENDANTS', events: batch.join(','), fields: DOSE_VISIT_FIELDS, pageSize: batch.length } } }, { signal })
        if (signal?.aborted || started !== generation) return
        for (const e of r?.e?.events || r?.e?.instances || []) {
            if (!e?.event || !batch.includes(e.event)) continue
            const dv: Record<string, string> = {}
            for (const x of e.dataValues || []) dv[x.dataElement] = x.value
            if (e.programStage === STAGES.visit) VISITS.set(e.event, { weight: n(dv[DETAIL.weight]), age: n(dv[DETAIL.age]) })
            else if (e.programStage === STAGES.medicine) MEDS.set(e.event, { dose: n(dv[DETAIL.dose]), freq: n(dv[DETAIL.frequency]), days: n(dv[DETAIL.duration]) })
        }
        done++
        onProgress?.(done / batches.length)
    }
    // four requests at a time
    let next = 0
    const worker = async () => {
        while (next < batches.length && !signal?.aborted && started === generation) await run(batches[next++])
    }
    await Promise.all(Array.from({ length: Math.min(4, batches.length) }, worker))
}

export function clearDoseDetails() {
    generation++
    VISITS.clear()
    MEDS.clear()
}
