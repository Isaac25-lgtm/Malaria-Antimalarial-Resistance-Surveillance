import { REPEAT } from '../engine/engine'

const WINDOW = `${REPEAT.min}–${REPEAT.max}`
// The provider selects local statements by reference. Never interpolate a question or an
// unrecognised statement. Complex statements keep their exact wording on the dashboard.
const topics: [RegExp, string][] = [
    [/\b(positive again|repeat\w*|retest\w*|recurrence)\b/i, 'repeat testing'],
    [/\b(positivity|positive tests?)\b/i, 'test positivity'],
    [/\b(resistan\w*|fail\w*|efficacy)\b/i, 'resistance and the limits of the evidence'],
    [/\b(antimalarials?|drug\w*|treat\w*|medicin\w*|dose\w*|al|dha-ppq)\b/i, 'medicines and recorded treatment'],
    [/\b(stock\w*|stock-out\w*)\b/i, 'stock availability'],
    [/\b(upsurg\w*|threshold\w*|channel|outbreak\w*)\b/i, 'the weekly normal channel'],
    [/\b(incidence|population)\b/i, 'incidence'],
    [/\b(data quality|audit|reporting|entry|completeness)\b/i, 'reporting and data quality'],
    [/\b(species|microscopy|slides?|b\/s|rdts?)\b/i, 'test methods and species'],
    [/\b(tests?|testing|cases?|deaths?)\b/i, 'malaria surveillance counts'],
]

export function providerQuestion(input: string): string {
    const subjects = topics.filter(([pattern]) => pattern.test(input)).map(([, label]) => label)
    if (/\breturn(?:s|ed|ing)?\b/i.test(input) && /\b(antimalarials?|drugs?|medicines?|treat\w*)\b/i.test(input))
        subjects.push('medicines at the return visit')
    if (/\bretest\w*\b/i.test(input) && /\b(slides?|microscopy|bs|b\/s)\b/i.test(input))
        subjects.push('slides among people retested')
    const intent = /\b(why|explain|reason|cause)\b/i.test(input) ? 'Explain' :
        /\b(compare|versus|highest|lowest|rank)\b/i.test(input) ? 'Compare' :
        /\b(trend|rising|falling|change)\b/i.test(input) ? 'Describe the trend in' : 'Summarise'
    return intent + ' ' + (subjects.join(', ') || 'available surveillance evidence') + '.'
}

const descriptions: [RegExp, string][] = [
    [/^Malaria normal channel for /, 'Weekly confirmed cases, threshold and upsurge status.'],
    [/^Current places within /, 'Places currently in upsurge.'],
    [/^People positive again .* by place within /, 'Places ranked by people positive again.'],
    [/^Highest test positivity within /, 'Places with the highest test positivity.'],
    [/^Lowest test positivity within /, 'Places with the lowest test positivity.'],
    [/^Evidence behind the /, 'Repeat positives by evidence level.'],
    [/^Positive visits by the drug recorded,/, 'Repeat positives by recorded drug.'],
    [/^Possible data entry problems in /, 'Counts of possible data entry problems.'],
    [/^Facilities in .* whose species entries /, 'Facilities with unusual recorded species distributions.'],
    [/^Most of these patients were seen at /, 'Facilities with the most repeat positives.'],
    [/^Counting by the place and month /, 'Repeat positives after AL and DHA-PPQ with completed follow-up.'],
    [/^(Test positivity rate|Positivity) (was unchanged|rose by|fell by)/, 'Change in test positivity from the previous period.'],
    [/^[\d,]+ of [\d,]+ repeats were confirmed/, 'Slide confirmation at the repeat visit.'],
    [/^Of [\d,]+ people retested, /, 'Slide (B/s) results among people retested.'],
    [/^At the return visit of the /, 'Antimalarials recorded at the return visit.'],
    [/^Open a district to see /, 'District selection is required for patient-level findings.'],
    [/^Malaria testing figures are unavailable for /, 'Malaria testing figures are unavailable.'],
    [/^No malaria tests are recorded /, 'No malaria tests were recorded.'],
]

const count = String.raw`(?:0|[1-9]\d{0,2}(?:,\d{3}){0,2})`
const rate = String.raw`(?:100(?:\.0+)?|[1-9]?\d(?:\.\d{1,2})?)`
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Each free slot is a formatted count, a percentage, or a full name read from the upstream.
// Complex topics use a fixed description; the model can still select the full local statement.
export function providerFact(f: string, place: string, period: string, names: Set<string>): string | null {
    if (!f || f.length > 600) return null
    const slots: Record<string, string> = { '#': count, '@': rate, '{place}': escape(place), '{period}': escape(period) }
    const patterns = [
        `{place}: # people tested positive again\\.`, `Tests in {place}\\.`, 'Positive tests\\.', 'Patients tested\\.',
        `# malaria tests were recorded in {place} in {period}; # were positive \\(@% of tests with a result\\)\\.`,
        '@% of tests were RDTs and @% were microscopy \\(B/s\\)\\.',
        `# people tested positive; # of them \\(@%\\) tested positive again ${WINDOW} days after an earlier positive\\.`,
        `# people were tested again ${WINDOW} days after a positive: # were positive again, # negative and # had no valid result\\.`,
        'An antimalarial was recorded for @% of positive visits; artemether/lumefantrine for @%\\.',
        '# same-day repeat visits are flagged as possible double entries\\.',
        '# malaria tests still have no result recorded more than 7 days later\\.',
        '# of # facilities with valid AL stock-out data reported artemether/lumefantrine stock-out days\\.',
        '# of # facilities with valid RDT stock-out data reported RDT stock-out days\\.',
    ]
    if (patterns.some(template => new RegExp('^(?:' + template.replace(/#|@|\{place\}|\{period\}/g, key => slots[key]) + ')$').test(f))) return f
    for (const direction of ['Highest', 'Lowest']) {
        const prefix = direction + ' test positivity within ' + place + ' in ' + period + ': '
        if (!f.startsWith(prefix) || !f.endsWith('.')) continue
        const rows = f.slice(prefix.length, -1).split('; ')
        const row = new RegExp('^(.+) ' + rate + '%' + (direction === 'Highest' ? ' of ' + count + ' tests' : '') + '$')
        const trustedRows = rows.length <= 3 && rows.every(item => {
            const match = row.exec(item)
            return match !== null && names.has(match[1])
        })
        if (trustedRows) return f
    }
    return descriptions.find(([pattern]) => pattern.test(f))?.[1] ?? null
}
