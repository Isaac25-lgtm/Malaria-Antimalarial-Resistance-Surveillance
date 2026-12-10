// eHMIS (https://hmis.health.go.ug, DHIS2 2.43.2): the weekly HMIS 033b malaria figures used for the malaria normal
// channel. Verified on the live server with a district account, 10 Dec 2026. Organisation unit IDs are the same as in
// eRegisters (all 51 Pader facilities, the district and the country match), so places line up directly.
export const EHMIS_ORIGIN = 'https://hmis.health.go.ug'
/** HMIS 033b - Weekly Epidemiological Surveillance Report */
export const WEEKLY_DATASET = 'C4oUitImBPK'
export const WEEKLY_REPORTING = `${WEEKLY_DATASET}.REPORTING_RATE`
/** First year with weekly 033b data in eHMIS (2019 is empty; 2020 is incomplete but usable as history). */
export const DATA_START_YEAR = 2020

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

/** 107a-PP01 Projected Population (yearly, sub-county report summed up): the denominator of the Ministry's malaria
 *  incidence indicators. 144 of 146 districts have a 2026 value (verified 10 Dec 2026). */
export const POPULATION = 'HggITR1P48S'

/** Every item MARS may request from eHMIS (the gateway refuses anything else). */
export const EHMIS_ITEMS: string[] = [...Object.values(W033B), WEEKLY_REPORTING]

/** Incidence colour bands per 1,000 population per week, as in the Ministry's weekly malaria status report. */
export const INCIDENCE_BANDS: { max: number; label: string; colour: string }[] = [
    { max: 1, label: 'under 1', colour: '#fdf1df' },
    { max: 4, label: '1–3.9', colour: '#f9cb90' },
    { max: 6, label: '4–5.9', colour: '#f39251' },
    { max: 10, label: '6–9.9', colour: '#dc5130' },
    { max: Infinity, label: '10 or more', colour: '#8f1d14' },
]

/** Largest value one facility can plausibly report for one week. Anything above is a typing error (seen 10 Dec 2026:
 *  55,445,487 suspected cases at one health centre II; 1,160,111,177 AL tablets in stock at another) and is left out
 *  of totals, and listed. */
export const FACILITY_WEEK_CAPS: Record<keyof typeof W033B, number> = {
    confirmed: 10000, deaths: 100, suspected: 10000, rdtTested: 10000, rdtPositive: 10000, bsTested: 10000, bsPositive: 10000,
    notTestedTreated: 10000, rdtNegativeTreated: 10000, rdtPositiveTreated: 10000, bsNegativeTreated: 10000, bsPositiveTreated: 10000,
    alStock: 5000000, rdtStock: 1000000,
}
