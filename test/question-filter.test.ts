// Ask MARS: what of a typed question may leave the browser (Round 4 follow-up).
import { expect, it } from 'vitest'
import { FILTERED_QUESTION, filterQuestion, placeWords } from '../src/ai/questionFilter'

const places = placeWords(['Pader District', 'Kyotera District', 'Acholi-Bur Health Centre III'])

it('keeps everyday, malaria and place words; replaces every other word', () => {
    expect(filterQuestion('Why is malaria rising in Kyotera this week?', places)).toBe('why is malaria rising in kyotera this week')
    expect(filterQuestion('What happened to Akello Grace from Kalongo village at Acholi-Bur?', places)).toBe('what happened to … from … at acholi-bur')
    expect(filterQuestion('Did patient 0772123456 or NIN CM12345678ABCD get AL on 12/10/2026?', places)).toBe('did patient … or … get al on …')
    // numbers and month names never leave: the period is resolved in the browser and sent as a code
    expect(filterQuestion('Compare 2025 and 2026, week 49 (W49)', places)).toBe('compare … and … week …')
    expect(filterQuestion('Born 12 March 2025, seen on 3 may', places)).toBe('… seen on … may')
})

it('removes the names of patients loaded for identified display, even when they are ordinary or place words', () => {
    const deny = new Set(['pader', 'grace', 'okello'])
    expect(filterQuestion('Is Okello from Pader positive again?', places, deny)).toBe('is … from … positive again')
})

it('the gateway form accepts only what the filter produces', () => {
    for (const q of ['why is malaria rising in kyotera this week', 'what happened to … from … at acholi-bur', '…']) expect(FILTERED_QUESTION.test(q)).toBe(true)
    for (const q of ['Akello Grace', 'me@example.org', 'why? <script>']) expect(FILTERED_QUESTION.test(q)).toBe(false)
})
