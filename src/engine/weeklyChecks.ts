// Weekly HMIS 033b data checks (owner, 15 Dec 2026): suspected problems in one week's malaria reports, facility by
// facility. Pure functions over figures the signed-in eHMIS account can see; they never change any data.
import { FACILITY_WEEK_CAPS, W033B } from '../config/ehmis'

export type Item = keyof typeof W033B
export interface FacilityWeek {
    id: string
    name: string
    /** district name, when known */
    district: string
    /** the facility's raw values for the week, as entered */
    v: Partial<Record<Item, number>>
    /**
     * this week's report, from the eHMIS reporting rate: 'sent' (100), 'missing' (expected, 0) or 'unknown' (no row, or a
     * blank value). Kept apart from the malaria values, so the list of missing reports matches the reports-received figure.
     */
    status: 'sent' | 'missing' | 'unknown'
}
export interface WeeklyIssue {
    id: string
    name: string
    district: string
    /** what was entered, in words */
    detail: string
    /** for an unusual jump: the facility's usual (median) weekly count */
    usual?: number
}
export type CheckId =
    | 'impossible' | 'unusualJump' | 'positivesOverTests' | 'testsOverSuspected' | 'confirmedOverPositives'
    | 'treatedOverPositives' | 'negativesTreatedOverNegatives' | 'deathsOverCases' | 'notReported' | 'sentEmpty'

/** Each check in plain words: what it finds, and what to do about it. */
export const CHECKS: { id: CheckId; title: string; what: string; todo: string }[] = [
    { id: 'impossible', title: 'Impossible values', what: 'A figure far too large for one facility in one week, or below zero. These are almost always typing errors, and they are left out of every total on the dashboard.', todo: 'Check the weekly register and correct the figure in eHMIS.' },
    { id: 'unusualJump', title: 'Unusual jumps in confirmed cases', what: 'Confirmed cases this week at least three times the facility\'s usual weekly count (the middle value of its earlier weeks) and at least 30 more. It may be a real rise or a typing error.', todo: 'Confirm the figure with the facility. If it is real, it needs a response.' },
    { id: 'positivesOverTests', title: 'More positives than tests', what: 'More positive RDTs than RDTs done, or more positive blood slides than slides done.', todo: 'Check the tested and positive figures in the register.' },
    { id: 'testsOverSuspected', title: 'Combined malaria tests exceed suspected cases', what: 'RDTs and blood slides added together are more than the suspected malaria cases. Some patients may have had both tests, so this is not always an error.', todo: 'Check for patients tested both ways, and that every suspected case was entered.' },
    { id: 'confirmedOverPositives', title: 'More confirmed cases than positive tests', what: 'Confirmed malaria cases are higher than the positive RDTs and blood slides added together. Where a positive-test figure was not entered, the list says so: the reason may be incomplete reporting rather than a wrong figure.', todo: 'Check whether tests were left out or cases entered twice.' },
    { id: 'treatedOverPositives', title: 'More positives treated than positives', what: 'More positive cases treated than positive tests, by RDT or by slide.', todo: 'Check the treated and positive figures.' },
    { id: 'negativesTreatedOverNegatives', title: 'More negatives treated than negative tests', what: 'More people treated after a negative test than there were negative tests.', todo: 'Check the negative-treated figures against the tests.' },
    { id: 'deathsOverCases', title: 'More deaths than confirmed cases', what: 'More malaria deaths than confirmed malaria cases in the week.', todo: 'Check the deaths and confirmed cases.' },
    { id: 'notReported', title: 'No report this week', what: 'Facilities expected to report that have not sent this week\'s report yet (the same facilities as in the reports-received figure). Late reports lower the totals.', todo: 'Follow up so the report is sent.' },
    { id: 'sentEmpty', title: 'Report sent with no malaria figures', what: 'The weekly report is marked as sent, but no malaria figures were entered in it.', todo: 'Check whether the malaria section was left blank by mistake.' },
]

/** The link to the weekly checks page for a place and week. */
export const weeklyChecksHref = (place: string, week: string) => `#/weekly?place=${encodeURIComponent(place)}&week=${encodeURIComponent(week)}`

const LABEL: Record<Item, string> = {
    confirmed: 'confirmed cases', deaths: 'deaths', suspected: 'suspected', rdtTested: 'RDTs done', rdtPositive: 'RDT positives',
    bsTested: 'slides done', bsPositive: 'slide positives', notTestedTreated: 'treated without a test', rdtNegativeTreated: 'RDT negatives treated',
    rdtPositiveTreated: 'RDT positives treated', bsNegativeTreated: 'slide negatives treated', bsPositiveTreated: 'slide positives treated',
    alStock: 'AL tablets in stock', rdtStock: 'RDTs in stock',
}
const n = (x: number) => Math.round(x).toLocaleString('en-US')
const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b)
    const m = s.length >> 1
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Confirmed cases this week far above the facility's usual week: at least 3 times its median and at least 30 more. */
export function unusualJump(value: number, earlier: number[]): boolean {
    if (earlier.length < 4) return false
    const usual = median(earlier)
    return value >= 3 * usual && value - usual >= 30
}

/**
 * Every check for one week. `history` holds each facility's confirmed cases in earlier weeks with a recorded value
 * (for unusual jumps; blank weeks are left out, never counted as 0).
 * A missing value is never read as 0 (Codex Round 8): a comparison runs only when every figure it needs was entered,
 * and a value that is impossible is reported once and treated as not entered by the other checks.
 */
export function checkWeek(rows: FacilityWeek[], history: Map<string, number[]>): Record<CheckId, WeeklyIssue[]> {
    const out = Object.fromEntries(CHECKS.map((c) => [c.id, [] as WeeklyIssue[]])) as Record<CheckId, WeeklyIssue[]>
    for (const r of rows) {
        const base = { id: r.id, name: r.name, district: r.district }
        const any = Object.keys(r.v).length > 0
        if (r.status === 'missing') out.notReported.push({ ...base, detail: any ? 'report not marked as sent, though malaria figures were entered' : 'no report this week' })
        if (r.status === 'sent' && !any) out.sentEmpty.push({ ...base, detail: 'report sent; no malaria figures' })
        if (!any) continue
        const bad = (Object.entries(r.v) as [Item, number][]).filter(([k, x]) => x < 0 || x > FACILITY_WEEK_CAPS[k])
        if (bad.length) out.impossible.push({ ...base, detail: bad.map(([k, x]) => `${n(x)} ${LABEL[k]}`).join('; ') })
        const v: Partial<Record<Item, number>> = { ...r.v }
        for (const [k] of bad) delete v[k]
        const has = (...ks: Item[]) => ks.every((k) => v[k] != null)
        const g = (k: Item) => v[k] as number
        const issue = (id: CheckId, detail: string) => out[id].push({ ...base, detail })

        if (has('confirmed') && history.has(r.id) && unusualJump(g('confirmed'), history.get(r.id)!)) {
            const usual = median(history.get(r.id)!)
            out.unusualJump.push({ ...base, usual, detail: `${n(g('confirmed'))} confirmed cases; usually about ${n(usual)} a week` })
        }
        const pos: string[] = []
        if (has('rdtPositive', 'rdtTested') && g('rdtPositive') > g('rdtTested')) pos.push(`${n(g('rdtPositive'))} RDT positives from ${n(g('rdtTested'))} RDTs done`)
        if (has('bsPositive', 'bsTested') && g('bsPositive') > g('bsTested')) pos.push(`${n(g('bsPositive'))} slide positives from ${n(g('bsTested'))} slides done`)
        if (pos.length) issue('positivesOverTests', pos.join('; '))
        // a test figure left out as impossible makes the total unknown; a blank one adds nothing to what is known
        const testsKnown = !bad.some(([k]) => k === 'rdtTested' || k === 'bsTested') && has('suspected') && (has('rdtTested') || has('bsTested'))
        const tested = (v.rdtTested ?? 0) + (v.bsTested ?? 0)
        if (testsKnown && tested > g('suspected')) issue('testsOverSuspected', `${n(tested)} tests (RDT and slide added); ${n(g('suspected'))} suspected`)
        const positivesKnown = !bad.some(([k]) => k === 'rdtPositive' || k === 'bsPositive') && has('confirmed') && (has('rdtPositive') || has('bsPositive'))
        const positives = (v.rdtPositive ?? 0) + (v.bsPositive ?? 0)
        if (positivesKnown && g('confirmed') > positives) {
            const blank = !has('rdtPositive') ? ' (RDT positives not entered)' : !has('bsPositive') && has('bsTested') && g('bsTested') > 0 ? ' (slide positives not entered)' : ''
            issue('confirmedOverPositives', `${n(g('confirmed'))} confirmed cases; ${n(positives)} positive tests${blank}`)
        }
        const treated: string[] = []
        if (has('rdtPositiveTreated', 'rdtPositive') && g('rdtPositiveTreated') > g('rdtPositive')) treated.push(`${n(g('rdtPositiveTreated'))} RDT positives treated from ${n(g('rdtPositive'))} RDT positives`)
        if (has('bsPositiveTreated', 'bsPositive') && g('bsPositiveTreated') > g('bsPositive')) treated.push(`${n(g('bsPositiveTreated'))} slide positives treated from ${n(g('bsPositive'))} slide positives`)
        if (treated.length) issue('treatedOverPositives', treated.join('; '))
        const neg: string[] = []
        // negatives = tested - positive, only when both were entered and make sense (positives above tests is its own check)
        const negatives = (t: Item, p: Item) => (has(t, p) && g(t) >= g(p) ? g(t) - g(p) : null)
        const rdtNeg = negatives('rdtTested', 'rdtPositive')
        const bsNeg = negatives('bsTested', 'bsPositive')
        if (has('rdtNegativeTreated') && rdtNeg != null && g('rdtNegativeTreated') > rdtNeg) neg.push(`${n(g('rdtNegativeTreated'))} RDT negatives treated from ${n(rdtNeg)} negative RDTs`)
        if (has('bsNegativeTreated') && bsNeg != null && g('bsNegativeTreated') > bsNeg) neg.push(`${n(g('bsNegativeTreated'))} slide negatives treated from ${n(bsNeg)} negative slides`)
        if (neg.length) issue('negativesTreatedOverNegatives', neg.join('; '))
        if (has('deaths', 'confirmed') && g('deaths') > 0 && g('deaths') > g('confirmed')) issue('deathsOverCases', `${n(g('deaths'))} deaths; ${n(g('confirmed'))} confirmed cases`)
    }
    for (const xs of Object.values(out)) xs.sort((a, b) => a.district.localeCompare(b.district) || a.name.localeCompare(b.name))
    return out
}
