// Verified statements for Ask MARS with DeepSeek: aggregate counts and percentages for a place and period, computed by
// the engine. They name places, never patients, so nothing identifies a person even with identified display on.
import { dataAudit } from '../engine/audit'
import { EVIDENCE, evidence, REPEAT, type Engine } from '../engine/engine'
import type { Period } from '../engine/types'
import { fint, fmt } from '../ui/format'
import { findings } from '../ui/insights'
import { CHANNEL, currentStatus, isoWeekOf, minReportingFor, normalChannel, screenSpikes, upsurgeStatus } from '../engine/channel'
import { cachedSeries } from '../data/weekly'

const ZONE_WORDS = { low: 'below the 25th percentile', normal: 'in the normal range', alert: 'in the alert zone (above the median)', upsurge: 'above the threshold (75th percentile)' } as const

export function channelFacts(eng: Engine, uid: string): string[] {
    const { year } = isoWeekOf(eng.ds.today)
    const name = (id: string) => eng.ds.units[id]?.name || id
    const out: string[] = []
    const own = cachedSeries(uid)
    if (own) {
        const s = upsurgeStatus(normalChannel(screenSpikes(own).series, year, minReportingFor(eng.ds.units[uid]?.level ?? 3)))
        const w = s.latest
        if (w)
            out.push(
                `Malaria normal channel for ${name(uid)} (weekly confirmed cases, HMIS 033b): in week ${w.week} of ${year} there were ${fint(w.cases)} confirmed cases against a threshold of ${fint(w.p75)} (75th percentile of the same week in ${year - CHANNEL.baselineYears}-${year - 1}); this is ${ZONE_WORDS[w.zone!]}, with ${s.weeksAbove} consecutive adequately reported weeks above the threshold, so ${name(uid)} is ${s.inUpsurge ? '' : 'not '}in upsurge.`
            )
    }
    const statuses = eng.subunits(uid).flatMap(id => {
        const series = cachedSeries(id)
        const level = eng.ds.units[id]?.level ?? 3
        return series ? [{ id, status: upsurgeStatus(normalChannel(screenSpikes(series).series, year, minReportingFor(level))) }] : []
    })
    const newest = Math.max(0, ...statuses.map(({ status }) => status.latest?.week ?? 0))
    const current = statuses.filter(({ status }) => currentStatus(status, newest))
    const up = current.filter(({ status }) => status.inUpsurge).map(({ id }) => name(id))
    if (current.length) out.push(`Current places within ${name(uid)} in malaria upsurge (HMIS 033b): ${up.length} of ${current.length}${up.length ? `: ${up.slice(0, 10).join(', ')}` : ''}.`)
    return out
}

export const MAX_FACTS = 40
/** Statements longer than 600 characters end at a whole word, so the gateway's word check still passes. */
export const clip600 = (f: string): string => (f.length <= 600 ? f : f.slice(0, 599).replace(/[\s,;:(]+\S*$/, '') + '…')

export function askFacts(eng: Engine, uid: string, per: Period, M: string[]): string[] {
    const name = (id: string) => eng.ds.units[id]?.name || id
    const place = name(uid)
    const out = [...findings(eng, uid, per, M)]

    // places one level down: testing and positivity
    const subs = eng.subunits(uid)
    const tested = subs.map((id) => ({ id, t: eng.testing(id, per) })).filter((x) => x.t.positivity != null && (x.t.tests ?? 0) > 0)
    if (tested.length > 1) {
        const hi = [...tested].sort((a, b) => (b.t.positivity ?? 0) - (a.t.positivity ?? 0)).slice(0, 3)
        out.push(`Highest test positivity within ${place} in ${per.label}: ${hi.map((x) => `${name(x.id)} ${fmt(x.t.positivity)}% of ${fint(x.t.tests)} tests`).join('; ')}.`)
        const lo = [...tested].sort((a, b) => (a.t.positivity ?? 0) - (b.t.positivity ?? 0)).slice(0, 3)
        out.push(`Lowest test positivity within ${place} in ${per.label}: ${lo.map((x) => `${name(x.id)} ${fmt(x.t.positivity)}%`).join('; ')}.`)
    }

    const p = eng.patients(uid, per)
    if (p) {
        // places with the most people positive again
        const byPlace = subs.map((id) => ({ id, p: eng.patients(id, per) })).filter((x) => x.p && x.p.suspectedPatients > 0)
        byPlace.sort((a, b) => b.p!.suspectedPatients - a.p!.suspectedPatients)
        if (byPlace.length)
            out.push(`People positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive, by place within ${place} in ${per.label}: ${byPlace.slice(0, 6).map((x) => `${name(x.id)} ${fint(x.p!.suspectedPatients)} (${fmt(x.p!.suspectedPct)}% of people positive)`).join('; ')}.`)

        // evidence order
        const pairs = eng.repeatsIn(uid, per)
        if (pairs.length) {
            const n = [1, 2, 3, 4, 5].map((k) => pairs.filter((r) => evidence(r) === k).length)
            out.push(`Evidence behind the ${fint(pairs.length)} repeat positives in ${place}, ${per.label}: ${([1, 2, 3, 4, 5] as const).map((k, i) => `level ${k} ${EVIDENCE[k].short.toLowerCase()} ${fint(n[i])}`).join('; ')}.`)
        }

        // repeats by drug
        const d = eng.drugOutcomes(uid, per)
        if (d)
            out.push(`Positive visits by the drug recorded, and how many were followed by another positive ${REPEAT.min}–${REPEAT.max} days later (visits whose 28-day follow-up has ended), ${place}, ${per.label}: ${d.rows.map((r) => `${r.label} ${fint(r.repeats)} of ${fint(r.visits)}${r.pct != null ? ` (${fmt(r.pct)}%)` : ''}`).join('; ')}.`)

        // data audit
        const a = dataAudit(eng, uid, per)
        if (a) {
            const found = a.issues.filter((i) => i.n != null && i.n > 0).sort((x, y) => (y.n ?? 0) - (x.n ?? 0))
            if (found.length) out.push(`Possible data entry problems in ${place}, ${per.label} (data audit): ${found.slice(0, 8).map((i) => `${i.title.toLowerCase()} ${fint(i.n)} ${i.unit} in ${fint(i.byFacility.length)} facilities`).join('; ')}.`)
            const flagged = a.species.filter((r) => r.flagged)
            if (flagged.length)
                out.push(`Facilities in ${place} whose species entries on positive slides look doubtful (far more non-falciparum species than expected in Uganda): ${flagged.slice(0, 6).map((r) => `${name(r.ou)} (${fint(r.malariae + r.vivax + r.ovale)} of ${fint(r.slides)} positive slides)`).join('; ')}.`)
        }
    }
    // malaria normal channel (weekly HMIS 033b from eHMIS), from figures already loaded on the Overview
    const ch = channelFacts(eng, uid)
    out.splice(Math.min(out.length, 3), 0, ...ch)
    return out.slice(0, MAX_FACTS).map(clip600)
}
