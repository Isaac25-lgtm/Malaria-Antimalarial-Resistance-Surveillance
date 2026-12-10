// Reviewed interpretation lines for Ask MARS (production sweep, 10 Dec 2026). DeepSeek chooses which statements and
// which of these notes answer a question; it never writes the wording. A note that interprets a kind of figure is
// shown only when a statement of that kind was given, so an interpretation always sits on dashboard evidence.
// Programme reviewers own this list: change wording here, not in the model prompt.
import { CHANNEL } from '../engine/channel'

export interface AskNote {
    text: string
    /** shown only when one of the statements given matches */
    needs?: RegExp
}

export const ASK_NOTES: Record<string, AskNote> = {
    review: { text: 'This pattern needs a look.', needs: /./ },
    insufficient: { text: 'The available dashboard figures do not answer the question.' },
    scope: { text: 'Check the selected place and period for more context.' },
    guidance: { text: 'For clinical treatment guidance, use the Uganda Clinical Guidelines.' },
    not_resistance: {
        text: 'MARS cannot confirm antimalarial resistance or treatment failure; confirmation needs therapeutic efficacy studies, molecular markers or laboratory investigation.',
    },
    repeat_causes: {
        text: 'A person who tests positive again may have a new infection, a missed or incomplete dose, or an RDT that stays positive after cure.',
        needs: /positive again|repeat positives/i,
    },
    slide_first: {
        text: 'Repeat positives confirmed by slide microscopy after an ACT are the strongest signal and are reviewed first.',
        needs: /^Evidence behind/,
    },
    follow_up: {
        text: 'Recent visits are still within their 28-day follow-up, so these counts can still rise.',
        needs: /follow-up/i,
    },
    data_entry: {
        text: 'Data entry problems may explain some unusual figures; the Data audit page lists them by facility.',
        needs: /data entry problems|species entries/i,
    },
    positivity_context: {
        text: 'Test positivity also depends on who is tested, so compare places with care.',
        needs: /positivity/i,
    },
    upsurge_method: {
        text: `An upsurge means ${CHANNEL.upsurgeWeeks} or more adequately reported weeks in a row above the 75th percentile of the same week in the previous ${CHANNEL.baselineYears} years.`,
        needs: /normal channel|in malaria upsurge/i,
    },
    low_reporting: {
        text: `At district and facility level, weeks with fewer than ${CHANNEL.minReporting}% of expected reports are not counted, because missing reports can make cases look lower.`,
        needs: /normal channel|in malaria upsurge/i,
    },
}

/** Lines to show for the tags DeepSeek returned: statements verbatim and reviewed notes; anything else is dropped. */
export function resolveAnswer(tags: unknown, facts: readonly string[]): string[] {
    const out: string[] = []
    for (const raw of Array.isArray(tags) ? tags.slice(0, 8) : []) {
        const t = String(raw).trim()
        let m: RegExpExecArray | null
        if ((m = /^\[\[fact:([1-9][0-9]?)\]\]$/.exec(t))) {
            const f = facts[Number(m[1]) - 1]
            if (f && f !== '(not available)') out.push(f)
        } else if ((m = /^\[\[note:([a-z_]+)\]\]$/.exec(t))) {
            const n = Object.prototype.hasOwnProperty.call(ASK_NOTES, m[1]) ? ASK_NOTES[m[1]] : undefined
            if (n && (!n.needs || facts.some((f) => n.needs!.test(f)))) out.push(n.text)
        }
    }
    return [...new Set(out)]
}

/** The notes as the model sees them in its instructions. */
export const notesForPrompt = (): string =>
    Object.entries(ASK_NOTES)
        .map(([id, n]) => `[[note:${id}]] ${n.text}${n.needs ? ' (only when a statement of that kind is given)' : ''}`)
        .join('\n')
