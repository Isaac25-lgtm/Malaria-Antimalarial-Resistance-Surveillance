// Core types shared by the loader, the calculation engine and the screens.
import type { Result } from '../config/eregisters'

/** Organisation unit. eRegisters levels: 1 national, 2 region, 3 district/city, 4 DLG, 5 sub-county, 6 health facility. */
export interface OrgUnit {
    id: string
    name: string
    level: number
    parent: string | null
    children: string[]
}

/** One malaria test (laboratory-stage record). Patient identity is the eRegisters person reference only. */
export interface Test {
    id: string
    /** eRegisters person (tracked entity) reference */
    p: string
    /** facility */
    ou: string
    /** date of the test, YYYY-MM-DD */
    d: string
    m: 'rdt' | 'bs' | 'pcr'
    r: Result
    sp?: string
    /** the clinic visit this test belongs to (Parent Event), if recorded */
    v: string | null
}

/** One antimalarial medicine record (medicines stage, antimalarial codes only). */
export interface Med {
    invalidQtyGiven?: true
    id: string
    p: string
    ou: string
    d: string
    v: string | null
    code: string
    qty: number | null
    qtyRx: number | null
}

/** Facility -> month (YYYYMM) -> count. */
export type CountTable = Record<string, Record<string, number>>

export interface ServerCounts {
    tests: CountTable
    rdt: CountTable
    bs: CountTable
    pcr?: CountTable
    pos: CountTable
    neg: CountTable
    posRdt?: CountTable
    negRdt?: CountTable
    posBs?: CountTable
    negBs?: CountTable
    visits: CountTable
}

export type StockKey = 'al_out' | 'al_cons' | 'al_soh' | 'art_out' | 'art_cons' | 'art_soh' | 'rdt_out' | 'rdt_cons' | 'rdt_soh'

export interface Dataset {
    /** months covered, YYYYMM, from July 2026 to the current month */
    months: string[]
    units: Record<string, OrgUnit>
    root: string
    /** Districts or narrower account roots whose patient-level records are loaded. */
    patientDistricts: string[]
    /** Narrower organisation-unit roots eligible for on-demand loading. */
    patientRoots?: string[]
    tests: Test[]
    meds: Med[]
    /** server-side counts (eRegisters event analytics) for facilities without patient-level records */
    counts: ServerCounts
    /** The summary query failed, so scopes depending on it cannot publish complete totals. */
    countsFailed?: boolean
    /** date of the last eRegisters analytics run, which server counts reflect */
    countsAsOf: string | null
    /** HMIS 105 stock values: facility -> month -> key -> value; absent = not reported */
    stock: Record<string, Record<string, Partial<Record<StockKey, number>>>>
    stockFailed?: boolean
    /** stock values excluded as impossible (e.g. more days out of stock than days in the month) */
    stockIssues: { ou: string; m: string; key: StockKey; value: number }[]
    /** HMIS 105 EP01c confirmed malaria (facility -> month), for the optional comparison panel */
    hmis105: CountTable
    /** facility point coordinates [lon, lat] */
    points: Record<string, [number, number]>
    /** sub-county polygons for loaded districts (GeoJSON-like coordinates) */
    subcountyShapes: Record<string, { type: string; coordinates: any }>
    /** the day the data were loaded, YYYY-MM-DD (for "older than 7 days" rules) */
    today: string
}

export interface Period {
    id: string
    label: string
    months: string[]
    partial?: boolean
}

export interface Encounter {
    key: string
    p: string
    ou: string
    d: string
    v: string | null
    methods: ('rdt' | 'bs' | 'pcr')[]
    /** Every malaria test method on this visit, including non-positive tests. */
    allMethods: Test['m'][]
    negativeSlide: boolean
    species?: string
    antimalarial: boolean
    al: boolean
    meds: string[]
}

/** Two consecutive positive encounters of one patient, 3–28 days apart (exploratory definition). */
export interface RepeatPair {
    p: string
    first: Encounter
    second: Encounter
    gap: number
}

/** Two or more separate visits with malaria tests by one patient on one day: a data issue. */
export interface SameDayIssue {
    p: string
    d: string
    ou: string
    facilities: string[]
    visitKeys: string[]
    visits: number
}

/** Colour classes used by charts and tables. MARS has no approved malaria targets yet, so it uses N (neutral) and B (data issue) mostly. */
export type Band = 'G' | 'Y' | 'R' | 'B' | 'N'
