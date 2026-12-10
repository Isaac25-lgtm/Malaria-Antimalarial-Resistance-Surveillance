// The engine answers from the signed-in dashboard. DeepSeek selects local fact references and approved
// notes using fixed categories. Questions and fact text stay in the browser.
import { useEffect, useRef, useState } from 'react'
import { REPEAT } from '../engine/engine'
import { customPeriod, MON, type PeriodSets } from '../engine/periods'
import type { Period } from '../engine/types'
import { Rich } from './common'
import { fint, fmt } from './format'
import { CAUTION, topFacilities } from './insights'
import { dataAudit } from '../engine/audit'
import { askFacts } from '../ai/askFacts'
import { resolveFactLine } from '../ai/factReferences'
import { filterQuestion, placeWords } from '../ai/questionFilter'
import { loadedNameWords } from '../data/people'
import { ehmisPlaceNames } from '../data/weekly'
import { PAGES, useStore, type Page } from './store'

const SUGG = ['How many tested positive again this month?', 'Which facilities have the most patients positive again?', 'Positivity last month', 'Is antimalarial resistance confirmed?', 'AL stock-outs', 'Tests with no result', 'Show me patient journeys']
/** A named period that is not loaded: answered with "no data", never silently replaced by another period. */
const NO_PERIOD: Period = { id: 'none', label: 'that period', months: [] }
type Msg = { me: boolean; text: string; go?: { unit: string; page: Page; period?: Period }; lines?: string[]; ai?: boolean; pending?: boolean }

/** Approved notes DeepSeek may add by tag. */
const NOTES: Record<string, string> = {
    review: 'This pattern needs a look.',
    insufficient: 'The available dashboard figures do not answer the question.',
    scope: 'Check the selected place and period for more context.',
    guidance: 'For clinical treatment guidance, use the Uganda Clinical Guidelines.',
}

/**
 * Ask DeepSeek through the gateway with the question rebuilt from allowed words only (no patient names or villages can
 * leave) and aggregate statements. Returns the lines that survive the checks: quoted statements, approved notes and
 * number-free sentences without resistance claims; the engine's own answer comes first.
 */
async function askAI(question: string, place: string, period: string, facts: string[], own: string | null): Promise<{ lines: string[]; page: Page | null } | null> {
    const r = await fetch('/ai/ask', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question, place, period, facts }),
    })
    if (!r.ok) return null
    const j = await r.json()
    const resolve = (x: unknown) => {
        const note = /^\[\[note:([a-z]+)\]\]$/.exec(String(x).trim())
        return note ? NOTES[note[1]] ?? null : resolveFactLine(String(x), facts)
    }
    const selected = (Array.isArray(j.answer) ? j.answer : []).map(resolve).filter((x: string | null): x is string => !!x)
    const lines = [...new Set([...(own ? [own] : []), ...selected])]
    const page = (PAGES as readonly string[]).includes(j.page) ? (j.page as Page) : null
    return selected.length ? { lines, page } : null
}
const PAGE_NAME: Record<Page, string> = { overview: 'Overview', testing: 'Testing', repeats: 'Positive again', journeys: 'Patient journeys', treatment: 'Treatment & stock', map: 'Map', dq: 'Data quality', audit: 'Data audit', report: 'Report' }

export function findPeriod(t: string, P: PeriodSets): Period | null {
    let m: RegExpMatchArray | null
    if (/\b(this|current) month\b/.test(t)) return P.m[0] || NO_PERIOD
    if (/\b(last|previous) month\b/.test(t)) return P.m[1] || NO_PERIOD
    if (/\b(this|current) quarter\b/.test(t)) return P.q[0] || NO_PERIOD
    if (/\b(last|previous) quarter\b/.test(t)) return P.q[1] || NO_PERIOD
    if ((m = t.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+(20\d\d))?/))) {
        const mo = String(MON.findIndex((x) => x.toLowerCase() === m![1].slice(0, 3)) + 1).padStart(2, '0')
        const hit = P.m.find((p) => p.id.slice(4) === mo && (!m![2] || p.id.startsWith(m![2])))
        if (!hit) return NO_PERIOD
        if (/\bsince\s+$/.test(t.slice(0, m.index))) {
            const from = hit.months[0]
            const to = P.all.months[P.all.months.length - 1]
            return from === P.all.months[0] ? P.all : customPeriod(P.all.months, from, to)
        }
        return hit
    }
    if (/\b(all|overall|so far)\b/.test(t)) return P.all
    return null
}

export default function Ask() {
    const S = useStore()
    const { eng, ds, P, CUR, st, select, go } = S
    const [open, setOpen] = useState(false)
    const [msgs, setMsgs] = useState<Msg[]>([])
    const [q, setQ] = useState('')
    const [aiOn, setAiOn] = useState(false)
    useEffect(() => {
        fetch('/ai/status', { credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : { enabled: false }))
            .then((j) => setAiOn(!!j.enabled))
            .catch(() => setAiOn(false))
    }, [])
    const body = useRef<HTMLDivElement>(null)
    const inp = useRef<HTMLInputElement>(null)
    useEffect(() => {
        if (open && !msgs.length) setMsgs([{ me: false, text: `Hello. Ask me about malaria testing, patients who test positive again, treatment, stock or data quality for any place your eRegisters account can see. If you don't name a place or period I use the selected one (**${ds.units[st.unit]?.name}**, ${CUR.label}).` }])
        if (open) inp.current?.focus()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open])
    useEffect(() => {
        body.current?.scrollTo({ top: body.current.scrollHeight })
    }, [msgs])

    const names = Object.values(ds.units)
        .filter((u) => [2, 3, 5, 6].includes(u.level))
        .map((u) => [u.id, u.name.toLowerCase().replace(/ (district|region|sub county|town council|division)$/, '')] as const)
        .sort((a, b) => b[1].length - a[1].length)
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const findUnit = (t: string): string | null => {
        for (const [id, n] of names) if (n.length > 2 && new RegExp('\\b' + esc(n) + '\\b').test(t)) return id
        return /\b(uganda|national|whole country)\b/.test(t) ? ds.root : null
    }
    function answer(raw: string): Msg | null {
        const t = ' ' + raw.toLowerCase().replace(/[?!,;]/g, ' ').replace(/\s+/g, ' ') + ' '
        if (/^\s*(help|hi|hello|hey|what can you)/.test(t)) return { me: false, text: 'I answer questions about this dashboard\'s figures for any place and period you can see, and open the right page. Try a suggestion below.' }
        if (/\b(dose|dosage|should i (give|treat)|prescribe|how to treat|clinical advice)\b/.test(t)) return { me: false, text: 'I only answer questions about the dashboard\'s data. For treatment guidance, use the Uganda Clinical Guidelines or ask a clinician.' }
        if (/resistan|not working|stopped working|failing|failure/.test(t))
            return { me: false, text: `MARS cannot confirm antimalarial resistance or treatment failure. It shows patients who test **positive again ${REPEAT.min}–${REPEAT.max} days** after an earlier positive, which can also be a new infection, a missed dose, or an RDT that stays positive after cure. ${CAUTION} Confirmation needs formal testing: therapeutic efficacy studies, molecular markers or laboratory investigation.`, go: { unit: st.unit, page: 'repeats' } }
        const u = findUnit(t) || st.unit
        const per = findPeriod(t, P) || CUR
        if (!per.months.length) return { me: false, text: `There is no data for ${per.label} yet. eRegisters data in MARS run from ${P.all.label.replace(' (all data)', '')}.` }
        const name = ds.units[u]?.name || ''
        const where = `**${name}**, ${per.label}`
        const PG: [Page, RegExp][] = [['journeys', /journey|history|timeline/], ['repeats', /again|repeat|return|came back|recurr|suspect/], ['treatment', /treat|antimalarial|\bal\b|artemether|lumefantrine|medicine|stock/], ['audit', /audit|wrong|error|mistake|species|strength|wrongly/], ['dq', /quality|no result|blank|duplicate|same.?day|missing/], ['map', /\bmaps?\b/], ['testing', /test|positiv|rdt|microscop|slide|b\/s/], ['overview', /overview|summary|home/]]
        const topic = (PG.find(([, re]) => re.test(t)) || [null])[0]
        if (/\b(open|go to|take me|show me|navigate)\b/.test(t) && topic) return { me: false, text: `Opening **${PAGE_NAME[topic]}** for ${where}.`, go: { unit: u, period: per, page: topic } }
        const tt = eng.testing(u, per)
        const p = eng.patients(u, per)
        const needP = `Patient-level figures are unavailable for ${where}.`
        if (/\b(which|where|most|highest|top|lowest)\b/.test(t) && /(facilit|place|sub.?count|district)/.test(t)) {
            if (/again|repeat|return/.test(t)) {
                if (!p) return { me: false, text: needP }
                const top = topFacilities(eng, u, per, 5)
                return { me: false, text: top.length ? `Most patients positive again in ${where}: ${top.map((f, i) => `${i + 1}. ${f.name} **${fint(f.n)}**`).join(' · ')}.` : `No patient tested positive again in ${where}.`, go: { unit: u, period: per, page: 'repeats' } }
            }
            const rows = eng.subunits(u).map((id) => ({ id, v: eng.testing(id, per) })).filter((r) => r.v.positivity != null)
            if (!rows.length) return { me: false, text: `Test positivity by place is unavailable for ${where}.`, go: { unit: u, period: per, page: 'testing' } }
            const low = /lowest/.test(t)
            rows.sort((a, b) => (low ? (a.v.positivity ?? 0) - (b.v.positivity ?? 0) : (b.v.positivity ?? 0) - (a.v.positivity ?? 0)))
            return { me: false, text: `${low ? 'Lowest' : 'Highest'} test positivity in ${where}: ${rows.slice(0, 5).map((r, i) => `${i + 1}. ${ds.units[r.id].name} **${fmt(r.v.positivity)}%** (${fint(r.v.tests)} tests)`).join(' · ')}.`, go: { unit: u, period: per, page: 'testing' } }
        }
        if (topic === 'repeats' || topic === 'journeys') {
            if (!p) return { me: false, text: needP }
            return { me: false, text: `${where}: **${fint(p.suspectedPatients)}** people tested positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive (${fmt(p.suspectedPct)}% of ${fint(p.positivePatients)} people who tested positive). ${CAUTION}`, go: { unit: u, period: per, page: topic } }
        }
        if (topic === 'treatment') {
            if (/stock/.test(t)) {
                const s = eng.stock(u, per)
                const commodities = { al: 'AL', rdt: 'RDT', art: 'artesunate' } as const
                const reported = (Object.keys(commodities) as (keyof typeof commodities)[]).map((k) => s.reporters[k]
                    ? `**${fint(s.out[k])}** of ${fint(s.reporters[k])} facilities with valid data reported ${commodities[k]} stock-out days`
                    : `${commodities[k]} stock-out figures unavailable`)
                return { me: false, text: `${where}: ${reported.join('. ')}.`, go: { unit: u, period: per, page: 'treatment' } }
            }
            if (!p) return { me: false, text: needP }
            return { me: false, text: `${where}: an antimalarial was recorded for **${fmt(p.treatedPct)}%** of positive visits; artemether/lumefantrine for **${fmt(p.alPct)}%**. A record shows what was entered, not that it was taken.`, go: { unit: u, period: per, page: 'treatment' } }
        }
        if (topic === 'audit') {
            const a = dataAudit(eng, u, per)
            if (!a) return { me: false, text: needP }
            const found = a.issues.filter((i) => i.n == null || i.n > 0).sort((x, y) => (y.n ?? 0) - (x.n ?? 0))
            return {
                me: false,
                text: `${where}: **${fint(found.length)}** kinds of possible entry error. ${found.slice(0, 4).map((i) => `${i.title}: **${i.n == null ? 'yes' : fint(i.n)}**`).join(' · ')}.${a.speciesFlagged.size ? ` **${fint(a.speciesFlagged.size)}** facilities record species that look wrong.` : ''}`,
                go: { unit: u, period: per, page: 'audit' },
            }
        }
        if (topic === 'dq') {
            if (tt.blankOld == null) return { me: false, text: `The count of tests missing a result after 7 days is unavailable for ${where}.`, go: { unit: u, period: per, page: 'dq' } }
            return { me: false, text: `${where}: **${fint(tt.blankOld)}** malaria tests have no result after 7 days${p ? `; **${fint(p.sameDay)}** same-day repeat visits are flagged as possible double entries` : ''}.`, go: { unit: u, period: per, page: 'dq' } }
        }
        if (topic === 'testing' || /malaria|cases?/.test(t)) {
            if (tt.tests == null) return { me: false, text: `Malaria testing figures are unavailable for ${where}.`, go: { unit: u, period: per, page: 'testing' } }
            return { me: false, text: `${where}: **${fint(tt.tests)}** malaria tests (${fmt(tt.rdtShare)}% RDT), **${fint(tt.pos)}** positive, positivity **${fmt(tt.positivity)}%**.`, go: { unit: u, period: per, page: 'testing' } }
        }
        return null
    }

    const send = (text: string) => {
        if (!text.trim()) return
        let a: Msg | null = null
        try {
            a = answer(text)
        } catch {
            a = null
        }
        const navigate = /\b(open|go to|take me|show me|navigate)\b/i.test(text)
        // DeepSeek answers every question when configured; "open ..." requests still go straight to the page
        const useAI = aiOn
        if (useAI) {
            const t = ' ' + text.toLowerCase() + ' '
            const u = findUnit(t) || st.unit
            const per = findPeriod(t, P) || CUR
            const own = a?.text ? a.text.replace(/\*\*/g, '') : null
            const facts = [...(own ? [own] : []), ...(per.months.length ? askFacts(eng, u, per, S.M) : [])].slice(0, 40)
            if (a?.go && navigate) openTarget(a.go)
            const id = Date.now()
            setMsgs((m) => [...m, { me: true, text }, { me: false, text: 'Thinking…', pending: true, ai: true, lines: [String(id)] }])
            const done = (msg: Msg) => setMsgs((m) => m.map((x) => (x.pending && x.lines?.[0] === String(id) ? msg : x)))
            // only allowed words leave the browser: patient names and villages become "…"
            const sent = filterQuestion(text, placeWords([...Object.values(ds.units).map((x) => x.name), ...ehmisPlaceNames()]), loadedNameWords())
            askAI(sent || '…', ds.units[u]?.name || '', per.label, facts, own)
                .then((res) =>
                    done(
                        res
                            ? { me: false, text: '', lines: res.lines, ai: true, go: res.page ? { unit: u, period: per, page: res.page } : a?.go }
                            : a || { me: false, text: 'I could not answer that from the dashboard figures. Try naming a place, a period or a topic such as testing, patients positive again, treatment or data audit.' }
                    )
                )
                .catch(() => done(a || { me: false, text: 'The assistant could not be reached. Questions about specific figures still work: try a suggestion below.' }))
            return
        }
        const msg = a || { me: false, text: "I didn't recognise a topic. Ask about testing, positivity, patients positive again, treatment, stock or data quality, and name a place or period if you like." }
        setMsgs((m) => [...m, { me: true, text }, msg])
        if (msg.go && navigate) openTarget(msg.go)
    }
    const openTarget = (g: { unit: string; page: Page; period?: Period }) => {
        if (g.unit !== st.unit) select(g.unit)
        if (g.period) {
            const { id, months } = g.period
            if (id.startsWith('custom:')) S.set({ ptype: 'custom', from: months[0], to: months[months.length - 1] })
            else S.set({ ptype: id === 'all' ? 'all' : P.q.some(q => q.id === id) ? 'q' : 'm', pid: id })
        }
        go(g.page)
    }
    return (
        <>
            {open && (
                <div className="ask-panel" role="dialog" aria-label="Ask MARS">
                    <div className="ask-hd">
                        <span className="orb sm moh" aria-hidden="true">
                            <img src="./moh-emblem.png" alt="" />
                        </span>
                        <div>
                            <b>Ask MARS</b>
                            <span>Ask about malaria data, then go straight to the page</span>
                        </div>
                        <button type="button" className="ask-x" aria-label="Close" onClick={() => setOpen(false)}>
                            ×
                        </button>
                    </div>
                    <div className="ask-body" ref={body} aria-live="polite">
                        {msgs.map((m, i) => (
                            <div key={i} className={`ask-m ${m.me ? 'me' : 'bot'}`}>
                                {m.me ? m.text : m.lines && !m.pending ? (
                                    <div className="ask-lines">
                                        {m.lines.map((l, k) => (
                                            <p key={k}>
                                                <Rich text={l} />
                                            </p>
                                        ))}
                                    </div>
                                ) : (
                                    <Rich text={m.text} />
                                )}
                                {!m.me && m.ai && !m.pending && <div className="ask-ai">AI-assisted · every figure is quoted from the dashboard</div>}
                                {!m.me && m.go && (
                                    <div className="ask-how">
                                        <a className="ask-open" onClick={() => openTarget(m.go!)}>
                                            Open in dashboard →
                                        </a>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                    <div className="ask-sugg">
                        {SUGG.map((s) => (
                            <button key={s} type="button" onClick={() => send(s)}>
                                {s}
                            </button>
                        ))}
                    </div>
                    <form
                        className="ask-in"
                        onSubmit={(e) => {
                            e.preventDefault()
                            send(q)
                            setQ('')
                        }}
                    >
                        <input ref={inp} type="text" placeholder="Ask about a place or period (no patient details)…" aria-label="Your question" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
                        <button type="submit" aria-label="Send">
                            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                                <path fill="currentColor" d="M3 20.5 21 12 3 3.5l2.5 7L15 12l-9.5 1.5z" />
                            </svg>
                        </button>
                    </form>
                    <div className="ask-note">
                        Answers use the dashboard figures your account can see.{' '}
                        {aiOn ? 'Questions are answered with DeepSeek, which receives your question with any unrecognised word (such as a person’s name) removed, and summary figures for places. Patient names and records are never sent.' : 'Patient details are never sent anywhere.'}
                    </div>
                </div>
            )}
            <button type="button" className={`ask-fab ${open ? 'on' : ''}`} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
                <span className="orb moh" aria-hidden="true">
                    <img src="./moh-emblem.png" alt="" />
                </span>
                <span>Ask MARS</span>
            </button>
        </>
    )
}
