// The provider sees only these labels and reference positions. The browser owns all statement text.
export const ASK_TOPICS = ['overview', 'testing', 'repeats', 'treatment', 'stock', 'quality', 'audit', 'surveillance', 'guidance', 'general'] as const
type Topic = typeof ASK_TOPICS[number]
export const ASK_CATEGORIES = ['local', 'testing', 'repeats', 'treatment', 'stock', 'quality', 'audit', 'surveillance', 'summary', 'unavailable'] as const
export const ASK_PAGES = ['overview', 'testing', 'repeats', 'journeys', 'treatment', 'map', 'dq', 'audit', 'report'] as const
export const ASK_NOTES = {
    review: 'This pattern needs a look.',
    insufficient: 'The available dashboard figures do not answer the question.',
    scope: 'Check the selected place and period for more context.',
    guidance: 'For clinical treatment guidance, use the Uganda Clinical Guidelines.',
} as const

export function askTopic(question: string): Topic {
    if (/resistan|failure|dose|prescri|clinical advice/i.test(question)) return 'guidance'
    if (/hmis|upsurge|channel|incidence/i.test(question)) return 'surveillance'
    if (/audit|species|entry error/i.test(question)) return 'audit'
    if (/again|repeat|return|journey/i.test(question)) return 'repeats'
    if (/stock/i.test(question)) return 'stock'
    if (/drug|medicine|treat|artemether|dha/i.test(question)) return 'treatment'
    if (/quality|no result|blank|duplicate/i.test(question)) return 'quality'
    if (/test|positive|malaria|cases/i.test(question)) return 'testing'
    return /overview|summary|compare/i.test(question) ? 'overview' : 'general'
}

export function factCategory(line: string): typeof ASK_CATEGORIES[number] {
    if (/unavailable|open a district/i.test(line)) return 'unavailable'
    if (/033b/i.test(line)) return 'surveillance'
    if (/data audit|species entries/i.test(line)) return 'audit'
    if (/stock/i.test(line)) return 'stock'
    if (/follow-up|antimalarial|given al/i.test(line)) return 'treatment'
    if (/again|repeat positives/i.test(line)) return 'repeats'
    if (/no result|double entries/i.test(line)) return 'quality'
    return /test|positivity/i.test(line) ? 'testing' : 'summary'
}

export function approvedAnswerTag(value: unknown, count: number): value is string {
    if (typeof value !== 'string') return false
    const fact = /^\[\[fact:([1-9]\d?)\]\]$/.exec(value)
    if (fact) return Number(fact[1]) <= count
    const note = /^\[\[note:([a-z]+)\]\]$/.exec(value)
    return !!note && Object.prototype.hasOwnProperty.call(ASK_NOTES, note[1])
}

export function localAnswer(value: unknown, facts: readonly string[]): string | null {
    if (!approvedAnswerTag(value, facts.length)) return null
    if (value.startsWith('[[fact:')) return facts[Number(value.slice(7,-2)) - 1]
    return ASK_NOTES[value.slice(7,-2) as keyof typeof ASK_NOTES]
}
