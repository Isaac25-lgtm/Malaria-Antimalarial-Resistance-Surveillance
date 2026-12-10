// What the gateway sends to DeepSeek, and what it accepts back (production sweep, 10 Dec 2026).
// The browser's copy of anything is not trusted. The gateway:
//  - reads the place name and the words of every place name under it from eRegisters itself, with the user's session;
//  - turns the period code into a label itself;
//  - filters the question again (questionFilter.ts) with those place words;
//  - keeps a dashboard statement only when every word is a dashboard word or a word of a place name it read, every
//    number is an aggregate figure (no leading zeros, no long digit runs, no numbers side by side, years 20xx only),
//    and no month name sits next to a day number; any other statement is replaced by "(not available)";
//  - passes back only reference tags: [[fact:N]] and [[note:id]]. Model prose is never shown.
import { BASE, MONTHS } from './questionFilter'

/** Words the dashboard's own statements use (askFacts, findings and the local answers), beyond the question words. */
const FACT_VOCAB = `according adequately administered after against aged all already among an analysed another antimalarial
antimalarials any appear are area as at available based baseline been before behind being below both but by called can
cases check checked children compared confirmed consecutive could counted counts course courses current currently days did
different doubtful drug drugs earlier ended entered entry errors evidence expected falciparum far few figures first five
followed follow-up for found from given had has have highest how if in include including individual infection instead into
is it kinds level levels like likely look lowest made many mean medicine months more most much named needed needs new no
non-falciparum not of on one only open or other outcome over pages part pattern patients people percentile period place
places positive positives possible previous proportion range rate rather received recorded records repeat repeats reports
result results same seen selected shows slide slide-confirmed slides so some species still suspected taken tested than that
the their them then there these they this those threshold through time to total tracked treated treatment two under
unknown up upsurge using valid visit visits was week weeks were when whether which who whose with within without would
year years zone above alert normal range artemether lumefantrine dihydroartemisinin piperaquine dha-ppq act acts ppq al dha
rdt rdts microscopy b/s positivity negative tests test hmis 033b eregisters ehmis vs none mixed unknown other-species
strength strengths tablets tablet dose doses unlinked duplicate duplicates same-day blank result-less amount cannot
chance checking checks chemoprevention chosen clinical common confirm confirmation correct counting cure diagnosis double
duration either example exploratory failed findings flagged formal guidance guidelines impossible indeterminate inflate
injection investigation itself laboratory larger later left linked long-lasting longer markers maximum mis-recorded missed
missing molecular monthly older packs patient-days patient-level plasmodium post-discharge prescribed problems programme
quantity reach reached record rectal registered relapse required run separate signal single studies tablet-based
therapeutic twice unavailable unchanged unlikely unmapped unreliable untreated use uses weekly worth wrong wrongly yet
artemether/lumefantrine dihydroartemisinin/piperaquine art p points shown non-malaria`

export const FACT_WORDS = new Set([...BASE, ...FACT_VOCAB.split(/\s+/)].filter(Boolean))
/** Extra statement words can be added without touching the gateway code (tests keep this in step with askFacts). */
export function addFactWords(words: Iterable<string>) {
    for (const w of words) FACT_WORDS.add(w.toLowerCase())
}

const PART = /[\p{L}\p{N}]+(?:['’/-][\p{L}\p{N}]+)*(?:[.,]\p{N}+)*%?|[^\s]/gu
const NUMBER = /^(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,2})(?:\.\d{1,2})?%?$/
const YEAR = /^20\d{2}$/
const isFigure = (p: string) => NUMBER.test(p) || YEAR.test(p) || /^20\d{2}[-/]20\d{2}$/.test(p) || /^[1-9]\d?-(?:day|week|month|year)s?$/.test(p)

/** Why a statement may not leave (null when it may). Exported for tests. */
export function factProblem(text: string, places: Set<string>): string | null {
    if (text.length > 600) return 'too long'
    if (/[^\p{L}\p{N}\s.,;:()'’/%–—\-…*·=]/u.test(text)) return 'character'
    const parts = text.normalize('NFKC').match(PART) || []
    let prev: { kind: 'num' | 'word' | 'month' | 'other'; v: string } = { kind: 'other', v: '' }
    for (const p of parts) {
        const w = p.toLowerCase()
        let kind: 'num' | 'word' | 'month' | 'other' = 'other'
        if (places.has(w) || (/\p{N}/u.test(w) && FACT_WORDS.has(w))) kind = 'word' // place words read from eRegisters; form names such as 033b
        else if (/^\p{N}/u.test(p)) {
            if (!isFigure(p) && !/^[1-9]\d?(?:st|nd|rd|th)$/.test(p)) return 'number ' + p
            kind = 'num'
            if (prev.kind === 'num') return 'numbers side by side'
            if (prev.kind === 'month' && !YEAR.test(p)) return 'date'
        } else if (/^\p{L}/u.test(p)) {
            if (MONTHS.has(w) || w === 'may') {
                kind = 'month'
                if (prev.kind === 'num' && /^\d{1,2}(?:st|nd|rd|th)?$/.test(prev.v)) return 'date'
            } else if (!FACT_WORDS.has(w)) return 'word ' + p
            else kind = 'word'
        } else if (!/[.,;:()–—-]/.test(p)) continue
        prev = { kind, v: p }
    }
    return null
}

export const factAllowed = (text: string, places: Set<string>): boolean => factProblem(text, places) === null

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const month = (ym: string) => `${MON[Number(ym.slice(4, 6)) - 1]} ${ym.slice(0, 4)}`
/** The label the gateway gives a period code, or null when the code is not one MARS uses. */
export function periodLabel(id: string): string | null {
    let m: RegExpExecArray | null
    if ((m = /^(20\d{2})(0[1-9]|1[0-2])$/.exec(id))) return month(id)
    // quarters are coded with a zero-based index, as in src/engine/periods.ts: 2026q3 is Oct–Dec 2026
    if ((m = /^(20\d{2})q([0-3])$/.exec(id))) {
        const first = Number(m[2]) * 3
        return `${MON[first]}–${MON[first + 2]} ${m[1]}`
    }
    if (id === 'all') return 'all months with data in MARS'
    if ((m = /^custom:(20\d{2}(?:0[1-9]|1[0-2])):(20\d{2}(?:0[1-9]|1[0-2]))$/.exec(id)) && m[1] <= m[2]) return `${month(m[1])} – ${month(m[2])}`
    return null
}

/** The only answer lines passed back: a reference to a statement or to a reviewed note. */
export const ANSWER_TAG = /^\[\[(?:fact:[1-9][0-9]?|note:[a-z_]{2,30})\]\]$/
