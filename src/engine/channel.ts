// Malaria normal channel (owner decisions, 10 Dec 2026, following Uganda's 2019 malaria epidemic preparedness and
// response plan and WHO guidance):
//  - data: weekly confirmed malaria cases from HMIS 033b (eHMIS), for both the baseline and the current year. eRegisters
//    is not used here: in 2026 it held about two thirds of the 033b cases, so mixing the two would distort the channel;
//  - baseline: the same epidemiological week in each of the 5 previous complete years (2021-2025 for 2026, moving forward
//    each January). Week 53 uses week 53 where a baseline year has one, otherwise week 52;
//  - lines: 25th percentile, median and 75th percentile (linear interpolation, as Excel PERCENTILE.INC); the 75th
//    percentile is the epidemic threshold. Mean + 2 SD is offered as a second line;
//  - zones: below the 25th percentile "low", to the median "normal", to the 75th percentile "alert", above it "upsurge";
//  - at district and facility level, a week where fewer than 80% of expected 033b reports arrived is flagged and does
//    not count towards an upsurge (it neither adds to nor breaks a run). Any other week not above the threshold (absent,
//    below it, screened out or an invalid count) ends a run; upsurgeRuns is the one implementation of this rule. National and regional weekly reporting runs at
//    about 70-75% every week (verified 10 Dec 2026), so at those levels every week counts and the rate is shown instead;
//  - upsurge: above the 75th percentile in at least 2 consecutive adequately reported weeks.
export const CHANNEL = { baselineYears: 5, minReporting: 80, upsurgeWeeks: 2, minBaseline: 3 } as const

export interface WeekPoint {
    cases: number | null
    /** % of expected 033b reports received */
    rr: number | null
    /** a case row was received but its value was not a valid count (negative, blank or not a number): stays unavailable */
    invalid?: boolean
}
/** key: DHIS2 weekly period, e.g. "2026W7" */
export type WeekSeries = Map<string, WeekPoint>

export type Zone = 'low' | 'normal' | 'alert' | 'upsurge'
export interface ChannelWeek {
    week: number
    period: string
    p25: number | null
    p50: number | null
    p75: number | null
    mean2sd: number | null
    baseline: number[]
    cases: number | null
    rr: number | null
    lowReporting: boolean
    zone: Zone | null
}

export const isoWeeksInYear = (y: number): number => {
    // ISO 8601: a year has 53 weeks when 1 January is a Thursday, or a Wednesday in a leap year
    const jan1 = new Date(Date.UTC(y, 0, 1)).getUTCDay()
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    return jan1 === 4 || (leap && jan1 === 3) ? 53 : 52
}
export const period = (y: number, w: number) => `${y}W${w}`

/** The ISO week (year, week) of a YYYY-MM-DD date. */
export function isoWeekOf(day: string): { year: number; week: number } {
    const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)))
    const dow = d.getUTCDay() || 7
    d.setUTCDate(d.getUTCDate() + 4 - dow) // Thursday of this week
    const year = d.getUTCFullYear()
    const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7)
    return { year, week }
}

/** Every weekly period from week 1 of (year - baseline years) up to and including the given week. */
export function channelPeriods(year: number, uptoWeek: number): string[] {
    const out: string[] = []
    for (let y = year - CHANNEL.baselineYears; y <= year; y++)
        for (let w = 1; w <= (y === year ? uptoWeek : isoWeeksInYear(y)); w++) out.push(period(y, w))
    return out
}

/** Weeks to load: enough history for this year and the 3 previous years' channels (at most 7 years, under 400 weeks). */
export function windowPeriods(year: number, uptoWeek: number, dataStart: number): string[] {
    const out: string[] = []
    for (let y = Math.max(dataStart, year - CHANNEL.baselineYears - 1); y <= year; y++)
        for (let w = 1; w <= (y === year ? uptoWeek : isoWeeksInYear(y)); w++) out.push(period(y, w))
    return out
}
/** Years whose channel can be drawn: at least the minimum baseline years of data before them. */
export function selectableYears(year: number, dataStart: number): number[] {
    const out: number[] = []
    for (let y = year; y >= Math.max(dataStart + CHANNEL.minBaseline, year - CHANNEL.baselineYears + 2); y--) out.push(y)
    return out
}

/** Percentile with linear interpolation between closest ranks (Excel PERCENTILE.INC, R type 7). */
export function percentile(values: number[], p: number): number | null {
    if (!values.length) return null
    const v = [...values].sort((a, b) => a - b)
    const h = (v.length - 1) * p
    const lo = Math.floor(h)
    return v[lo] + (h - lo) * ((v[Math.min(lo + 1, v.length - 1)] ?? v[lo]) - v[lo])
}
function mean2sd(values: number[]): number | null {
    if (values.length < 2) return null
    const m = values.reduce((a, b) => a + b, 0) / values.length
    const sd = Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / (values.length - 1))
    return m + 2 * sd
}
const r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10)

export function zoneOf(cases: number, w: Pick<ChannelWeek, 'p25' | 'p50' | 'p75'>): Zone | null {
    if (w.p25 == null || w.p50 == null || w.p75 == null) return null
    return cases > w.p75 ? 'upsurge' : cases > w.p50 ? 'alert' : cases >= w.p25 ? 'normal' : 'low'
}

/**
 * Implausible weekly values (typing errors such as 55,445,487 suspected cases at one health centre, seen in 033b on
 * 10 Dec 2026) are left out of the channel: a week more than 10 times the place's own median week AND at least 2,000
 * cases above it. They are returned so the screen can say what was left out.
 */
export function screenSpikes(series: WeekSeries): { series: WeekSeries; excluded: { period: string; cases: number }[] } {
    const vals = [...series.values()].map((p) => p.cases).filter((v): v is number => v != null).sort((a, b) => a - b)
    if (!vals.length) return { series, excluded: [] }
    const median = vals[Math.floor((vals.length - 1) / 2)]
    const limit = Math.max(10 * median, median + 2000)
    const excluded: { period: string; cases: number }[] = []
    const out: WeekSeries = new Map()
    for (const [k, p] of series) {
        if (p.cases != null && p.cases > limit) {
            excluded.push({ period: k, cases: p.cases })
            out.set(k, { ...p, cases: null })
        } else out.set(k, p)
    }
    return { series: out, excluded }
}

/** A place whose latest adequately reported week is more than this many weeks behind the newest is not current. */
export const STALE_WEEKS = 4

/** Reporting rate needed for a week to count: districts and facilities only (see above). */
export const minReportingFor = (level: number): number => (level >= 3 ? CHANNEL.minReporting : 0)

/** The channel and this year's weeks for one place. */
export function normalChannel(series: WeekSeries, year: number, minReporting: number = CHANNEL.minReporting): ChannelWeek[] {
    const out: ChannelWeek[] = []
    for (let w = 1; w <= isoWeeksInYear(year); w++) {
        const baseline: number[] = []
        for (let y = year - CHANNEL.baselineYears; y < year; y++) {
            const bw = w === 53 && isoWeeksInYear(y) < 53 ? 52 : w
            const c = series.get(period(y, bw))?.cases
            if (c != null && Number.isFinite(c)) baseline.push(c)
        }
        const enough = baseline.length >= CHANNEL.minBaseline
        const cur = series.get(period(year, w))
        const cw: ChannelWeek = {
            week: w,
            period: period(year, w),
            p25: enough ? r1(percentile(baseline, 0.25)) : null,
            p50: enough ? r1(percentile(baseline, 0.5)) : null,
            p75: enough ? r1(percentile(baseline, 0.75)) : null,
            mean2sd: enough ? r1(mean2sd(baseline)) : null,
            baseline,
            cases: cur?.cases ?? null,
            rr: cur?.rr ?? null,
            lowReporting: cur != null && minReporting > 0 && (cur.rr == null || cur.rr < minReporting),
            zone: null,
        }
        if (cw.cases != null) cw.zone = zoneOf(cw.cases, cw)
        out.push(cw)
    }
    return out
}

export interface UpsurgeStatus {
    /** latest adequately reported week with a zone */
    latest: ChannelWeek | null
    /** consecutive adequately reported weeks above the 75th percentile, ending at the latest one */
    weeksAbove: number
    inUpsurge: boolean
    /** the most recent week with any data, even if under-reported */
    newest: ChannelWeek | null
}

/**
 * One rule for both the status and the chart: walking forward, an under-reported week neither adds to nor breaks a run;
 * any other week that is not above the threshold (below it, absent, screened out or an invalid count) ends the run.
 * Returns each run of counted weeks above the threshold, in week order.
 */
export function upsurgeRuns(weeks: ChannelWeek[]): number[][] {
    const runs: number[][] = []
    let cur: number[] = []
    for (const w of weeks) {
        if (w.lowReporting) continue
        if (w.zone === 'upsurge') cur.push(w.week)
        else if (cur.length) {
            runs.push(cur)
            cur = []
        }
    }
    if (cur.length) runs.push(cur)
    return runs
}

/** Weeks that belong to an upsurge (a run of at least CHANNEL.upsurgeWeeks counted weeks): what the chart shades. */
export function upsurgeWeeks(weeks: ChannelWeek[]): Set<number> {
    return new Set(upsurgeRuns(weeks).filter((r) => r.length >= CHANNEL.upsurgeWeeks).flat())
}

export function upsurgeStatus(weeks: ChannelWeek[]): UpsurgeStatus {
    const withData = weeks.filter((w) => w.cases != null)
    const good = withData.filter((w) => !w.lowReporting && w.zone)
    const latest = good[good.length - 1] || null
    const last = latest ? upsurgeRuns(weeks.slice(0, weeks.indexOf(latest) + 1)).pop() : undefined
    const run = latest && last && last[last.length - 1] === latest.week ? last.length : 0
    return { latest, weeksAbove: run, inUpsurge: run >= CHANNEL.upsurgeWeeks, newest: withData[withData.length - 1] || null }
}

/** Analytics rows (dx, pe, ou, value) -> place -> period -> cases and reporting rate. */
export function toWeekSeries(rows: string[][], headers: string[], casesItem: string, reportingItem: string): Map<string, WeekSeries> {
    const [dx, pe, ou, v] = ['dx', 'pe', 'ou', 'value'].map((n) => headers.indexOf(n))
    if ([dx, pe, ou, v].includes(-1)) throw new Error('Unexpected eHMIS analytics columns')
    const out = new Map<string, WeekSeries>()
    for (const r of rows) {
        if (!r[ou] || !r[pe] || (r[dx] !== casesItem && r[dx] !== reportingItem)) continue
        const n = Number(r[v])
        const valid = !!String(r[v] ?? '').trim() && Number.isFinite(n) && n >= 0 && (r[dx] !== reportingItem || n <= 100)
        let s = out.get(r[ou])
        if (!s) out.set(r[ou], (s = new Map()))
        const pt: WeekPoint = s.get(r[pe]) || { cases: null, rr: null }
        if (r[dx] === casesItem) {
            if (valid) pt.cases = n
            else pt.invalid = true
        } else if (valid) pt.rr = n
        s.set(r[pe], pt)
    }
    // eHMIS analytics leaves out zero values: a week with reports received but no case row had no confirmed cases.
    // A case row that arrived with an invalid value is not an omitted zero: it stays unavailable.
    for (const s of out.values()) for (const pt of s.values()) if (pt.cases == null && !pt.invalid && pt.rr != null && pt.rr > 0) pt.cases = 0
    return out
}

export function incidenceWeek(ids: string[], series: Map<string, WeekSeries>, year: number): number | undefined {
    if (!ids.length) return undefined
    for (let week = isoWeeksInYear(year); week >= 1; week--) {
        const key = period(year, week)
        let adequate = 0
        for (const id of ids) {
            const point = series.get(id)?.get(key)
            if (point?.cases != null && (point.rr ?? 0) >= CHANNEL.minReporting) adequate++
        }
        if (adequate >= ids.length / 2) return week
    }
    return undefined
}

/** Change marker for a row of weekly rates: compares the first and last weeks that have a value, so it needs two
 *  different observed weeks; '' otherwise. More than 10% up or down is ▲ or ▼, else ▬. */
export function incidenceTrend(values: (number | null)[]): '' | '▲' | '▼' | '▬' {
    const seen = values.filter((v): v is number => v != null && Number.isFinite(v))
    if (seen.length < 2) return ''
    const a = seen[0], b = seen[seen.length - 1]
    return b > a * 1.1 ? '▲' : b < a * 0.9 ? '▼' : '▬'
}

export function currentStatus(status: UpsurgeStatus, newest: number): boolean {
    return status.latest !== null && status.latest.week >= newest - STALE_WEEKS
}
