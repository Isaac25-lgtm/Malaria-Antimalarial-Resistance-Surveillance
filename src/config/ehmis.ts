// eHMIS (https://hmis.health.go.ug, DHIS2 2.43.2): the weekly HMIS 033b malaria figures used for the malaria normal
// channel. Verified on the live server with a district account, 10 Dec 2026. Organisation unit IDs are the same as in
// eRegisters (all 51 Pader facilities, the district and the country match), so places line up directly.
export const EHMIS_ORIGIN = 'https://hmis.health.go.ug'
/** HMIS 033b - Weekly Epidemiological Surveillance Report */
export const WEEKLY_DATASET = 'C4oUitImBPK'
export const WEEKLY_REPORTING = `${WEEKLY_DATASET}.REPORTING_RATE`

export const W033B = {
    confirmed: 'fUflbWWhouR', // 033B-CD01a Malaria (confirmed) - cases
    deaths: 'IoZCByEDSnX', // 033B-CD01b Malaria (confirmed) - deaths
    suspected: 'Nn9jPjcjg1j', // 033B-MA01 Suspected malaria (fever)
    rdtTested: 'lQXr10kZXrB', // 033B-MA02
    rdtPositive: 'IPKYiWv1XVS', // 033B-MA03
    bsTested: 'RGDv14C4Cdw', // 033B-MA04 microscopy
    bsPositive: 'QUkfKUGRuPs', // 033B-MA05
    notTestedTreated: 'PV8F3aPDKCu', // 033B-MA06
    rdtNegativeTreated: 'YBXFadujBCQ', // 033B-MA07
    rdtPositiveTreated: 'qR6OsOxADKt', // 033B-MA08
    bsNegativeTreated: 'sDDBGMsrw6z', // 033B-MA09
    bsPositiveTreated: 'S97lGebltuo', // 033B-MA10
    alStock: 'yEBHw6JcWsq', // 033B-TR01 AL 20/120 tablets, stock on hand
    rdtStock: 'OUq5CEoJ97W', // 033B-TR08 malaria RDTs, stock on hand
} as const

/** Every weekly item MARS may request from eHMIS (the gateway refuses anything else). */
export const EHMIS_ITEMS: string[] = [...Object.values(W033B), WEEKLY_REPORTING]
