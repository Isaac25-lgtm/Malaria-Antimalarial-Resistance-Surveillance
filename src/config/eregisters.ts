// eRegisters (DHIS2 2.43) identifiers, verified against the live server on 2 December 2026.
// Every identifier MARS reads lives here, so a metadata change on eRegisters is a one-file update.
import antimalarialCodes from './antimalarials.json'

export const NATIONAL = 'akV6429SUqu'
/** Data in eRegisters starts with the July 2026 roll-out; earlier months are not loaded. */
export const FIRST_MONTH = '202607'

/** "Medical Registers" tracker programme (tracked entity type: Person). */
export const PROGRAM = 'ueBhWkWll5v'
export const STAGES = {
    visit: 'K2nxbE9ubSs', // Medical Visit
    lab: 'zKGWob5AZKP', // Laboratory Tests
    medicine: 'DA0Yt3V16AN', // Medicines and Supplies
} as const

export const DE = {
    parent: 'Wx7x4sMAa62', // "Parent Event": links lab and medicine records to their clinic visit
    testType: 'uiTFOkMMwV3', // LAB-Type of laboratory Test
    result: 'yzmgiNZEUCz', // LAB-Laboratory test result (one list shared by every lab test)
    medicine: 'ZDN18IlfOGh', // TX-Essential medicine/health supply given (product code)
    qtyGiven: 'gJuWvi6vOdu',
    qtyPrescribed: 'Xp30JeqIjSh',
    notDispensedReason: 'C7YPMRG4eVx',
    diagnosis: 'GdWHQHW4cyT', // Outpatient Diagnosis (multiple option codes)
} as const
export const MEDICINE_OPTION_SET = 'Fm205YyFeRg'
export const MALARIA_DIAGNOSES = ['Malaria', 'Malaria in Pregnancy', 'Cerebral Malaria']

/** Malaria test types (option codes) and the method each one is. */
export const MALARIA_TESTS: Record<string, 'rdt' | 'bs' | 'pcr'> = {
    'Malaria Test RDT': 'rdt',
    'Malaria Test Microscopy Bs': 'bs',
    'Malaria DNA PCR': 'pcr',
}

/**
 * Result rule (agreed 2 Dec 2026). A result means malaria only together with a malaria test type, because the result
 * list is shared with HIV, syphilis and every other laboratory test. Most positives are the plain "Positive" option;
 * a minority carry the species ("Malaria: Positive – Plasmodium falciparum", …).
 */
export type Result = 'pos' | 'neg' | 'ind' | 'nr' | 'unm'
export function classifyResult(raw: string | null | undefined): { r: Result; species?: string } {
    const v = (raw || '').trim()
    if (!v) return { r: 'nr' }
    const n = v.replace(/[–—]/g, '-').toLowerCase()
    if (n === 'positive') return { r: 'pos' }
    if (n === 'negative') return { r: 'neg' }
    const m = n.match(/^malaria: positive - (.+)$/)
    if (m) return { r: 'pos', species: v.replace(/^Malaria: Positive [–—-] /, '') }
    if (n.startsWith('malaria: indeterminate')) return { r: 'ind' }
    return { r: 'unm' }
}

/** Antimalarial medicines (code -> name), taken from the "Essential Medicines and Supplies" option set. */
export const ANTIMALARIALS: Record<string, string> = antimalarialCodes as Record<string, string>
export const isAL = (code: string) => /lumefantrine/i.test(ANTIMALARIALS[code] || '')
export const medicineGroup = (code: string): string => {
    const n = (ANTIMALARIALS[code] || '').toLowerCase()
    if (n.includes('lumefantrine')) return 'Artemether/lumefantrine (AL)'
    if (n.includes('dihydroartemisinin')) return 'Dihydroartemisinin/piperaquine (DHA-PPQ)'
    if (n.includes('artesunate') && (n.includes('injection') || n.includes('rectal'))) return 'Artesunate (severe malaria)'
    // artesunate-amodiaquine, artesunate-pyronaridine, artemisinin-piperaquine, arterolane-piperaquine
    if (n.includes('/') && (n.includes('artesunate') || n.includes('piperaquine'))) return 'Other ACTs'
    if (n.includes('artemether')) return 'Artemether injection'
    if (n.includes('quinine')) return 'Quinine'
    return 'Other antimalarial'
}

/** HMIS 105 (monthly) aggregates used for stock context. */
export const STOCK = {
    al: { consumed: 'RIBMopGoWHl', daysOut: 'pDoc60OZDbH', onHand: 'fy34HLoHa0x', label: 'Artemether/lumefantrine' },
    artesunate: { consumed: 'FNT0AWnEok7', daysOut: 'eSjJv1tjFWu', onHand: 'O3hT4aIhzLi', label: 'Artesunate 60 mg' },
    rdt: { consumed: 'oCtCwUE7utd', daysOut: 'SBbhtV3VJvj', onHand: 'HhhkiZDx1vo', label: 'Malaria RDTs' },
} as const
export const HMIS105 = { confirmed: 'wUDxFVBapIc', opdDataset: 'RtEYsASU7PG', commoditiesDataset: 'VDhwrW9DiC1' } as const

/**
 * Extra visit, laboratory and medicine fields shown in one patient's deep dive (verified on live records, 4 Dec 2026).
 * They arrive with that patient's journey only and are never cached. Screening items unrelated to malaria (HIV, PrEP,
 * mental health, substance use, cancer) are not shown.
 */
export const DETAIL = {
    age: 'zxJ9SDZtKUS',
    weight: 'scpPwoNsS27',
    temperature: 'tRXiL9yZ7kL',
    symptoms: 'ZznYqd15BxB',
    patientType: 'lFKnsWk3TxJ',
    referralIn: 'EzGu4kzZZTz',
    transferIn: 'oq1cXo6VYUb',
    emergency: 'VwgjHqghswM',
    outcome: 'WE19mnVVSpq',
    nutrition: 'Cls8oXQSsAm',
    ward: 'raVgmNQfj3X',
    admitted: 'BEBI1UjXzcD',
    discharged: 'EyEYBJDeRGS',
    ipdStatus: 'bQEXxjuUCvm',
    dischargeDx: 'vAmwljQTAAZ',
    transfusion: 'KZYXPNAuOyZ',
    specimenRejected: 'schokr9ilwl',
    dose: 'rMzh1XY71NH',
    frequency: 'drR97X1jrUl',
    duration: 'thCWPmyamn2',
} as const
/** Sensitive laboratory tests, left out of a history while names are off. The wider list is in privacy.ts. */
export const HIDDEN_RESULTS = /hiv(?!er(?:ing|s|ed)?\b)|human immunodeficiency|syphili|treponem|hepatitis|hb[sce]?ag|anti[- ]?hb|hbv|hcv|viral[- ]?load|cd[- ]?[348]|vdrl|tpha|rpr|gonorrh|gonococc|chlamydi|hpv|papilloma/i

/** Person attributes, requested ONLY when identified display is switched on. Verified on live records, 4 Dec 2026. */
export const PERSON_ATTRIBUTES = {
    firstName: 'KSq9EyZ8ZFi',
    surname: 'TWPNbc9O2nK',
    phone: 'hPGgzWsb14m',
    sex: 'bqliZKdUGMX',
    dob: 'Y3DE5CZWySr',
    village: 'oTI0DLitzFY',
    parish: 'W87HAtUHJjB',
} as const

/**
 * "Open in eRegisters" link. Facility staff use the custom "eregisters" app; until its deep-link format is confirmed
 * with the eRegisters team, the standard DHIS2 Capture link is used. One template, changeable without code changes.
 */
export const EREGISTERS_ORIGIN = 'https://eregisters.health.go.ug'
export const PATIENT_LINK = `${EREGISTERS_ORIGIN}/apps/capture#/enrollment?programId={program}&orgUnitId={orgUnit}&teiId={person}`
export const patientLink = (person: string, orgUnit: string) =>
    PATIENT_LINK.replace('{program}', PROGRAM).replace('{orgUnit}', orgUnit).replace('{person}', person)
