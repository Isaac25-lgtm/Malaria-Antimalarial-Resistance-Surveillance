// What of a typed question may leave the browser for DeepSeek (Round 4 follow-up, 10 Dec 2026).
// Redacting names after the fact cannot catch ordinary names, so the question is rebuilt from an allowlist instead:
// everyday English words, malaria and dashboard terms, short numbers, and the names of places the account can see.
// Every other word (any patient name, village, phone number or ID) becomes "…". Names of patients loaded for
// identified display are removed even when they are also ordinary words or place names.

const ENGLISH = `a an the and or but if then than so because why what which who whose where when how is are was were be been
being am do does did done doing have has had can could should would will shall may might must not no yes this that these
those it its there here their our we you i me my your they them us of in on at to for from by with about into over under
between during before after above below up down out off again once more most less least many much few some any all each
every other another same such only very too just also still even ever never always often usually rate rates number numbers
count counts total totals per percent percentage share proportion trend trends rise rising rose rises risen fall falling fell
falls fallen increase increasing increased increases decrease decreasing decreased decreases high higher highest low lower
lowest big bigger biggest small smaller smallest large largest compare compared comparing comparison versus vs against
explain explains explanation reason reasons cause causes caused causing driving drive drives driven behind happen happened
happening happens show shows showing tell give list summarise summarize summary overview recommend recommends recommendation
recommendations suggest suggestion priority priorities prioritise prioritize focus next do action actions plan plans
improve improving improved improvement worse better best worst concern concerns concerning worry worrying normal unusual
expected unexpected change changes changed recent recently latest current currently last month months week weeks year years
quarter quarters period periods day days today yesterday since until now date dates first second third fourth fifth top
bottom much going doing anything something nothing everything else whether there's what's why's how's isn't aren't don't
doesn't didn't won't can't please thanks thank help need needs want wants know mean means meaning look looks looking see
seen find found happen make makes made get gets getting keep kept stay stays same different difference differences similar
around across within outside inside near nearly almost about approximately overall general generally specific especially
mainly mostly only whole entire part parts area areas place places where's level levels value values figure figures
statistic statistics data information info detail details`
const MALARIA = `malaria test tests tested testing rdt rdts microscopy slide slides smear smears bs b/s pcr positive positives positivity
negative negatives result results case cases confirmed suspected fever fevers death deaths died patient patients people
facility facilities district districts region regions subcounty subcounties sub-county county counties parish health
centre centres center hospital hospitals clinic clinics hc ii iii iv national uganda country nationally regional repeat
repeats repeated again return returns returning returned recurrence recurrent journey journeys treatment treatments treated
treat treating antimalarial antimalarials medicine medicines drug drugs al artemether lumefantrine dha ppq dha-ppq
dihydroartemisinin piperaquine artesunate quinine act acts dose doses dosing dosage course courses tablet tablets stock stocks
stockout stockouts stock-out stock-outs supply supplies upsurge upsurges epidemic epidemics outbreak outbreaks threshold
thresholds channel percentile median incidence population reporting reports report reported completeness data quality audit
error errors entry entries species falciparum malariae vivax ovale mixed evidence strongest strong weak resistance resistant
failure failures failing working efficacy surveillance hmis 033b 105 eregisters ehmis dashboard mars map maps table chart
alert alerts zone zones season seasonal rainy rains rain transmission prevention nets net itn itns irs spraying
community vht vhts referral referrals admission admissions admitted children child under-five under-fives pregnant
pregnancy women anaemia severe uncomplicated hotspot hotspots cluster clusters`
const MONTHS = 'january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec'

const BASE = new Set([...ENGLISH.split(/\s+/), ...MALARIA.split(/\s+/), ...MONTHS.split(/\s+/)].filter(Boolean))
const token = /[\p{L}\p{N}][\p{L}\p{N}'’/-]*/gu

/** Words of place names (districts, sub-counties, facilities) the account can see, lower-cased. */
export function placeWords(names: Iterable<string>): Set<string> {
    const out = new Set<string>()
    for (const n of names) for (const w of n.toLowerCase().match(token) || []) out.add(w)
    return out
}

/**
 * The question as it may be sent: allowed words kept, everything else replaced by "…". `deny` holds words that must
 * never leave even if allowed (the names of patients loaded for identified display).
 */
export function filterQuestion(question: string, places: Set<string>, deny: Set<string> = new Set()): string {
    const out: string[] = []
    for (const raw of question.slice(0, 300).match(token) || []) {
        const w = raw.toLowerCase().replace(/[’]/g, "'")
        const ok = !deny.has(w) && (BASE.has(w) || places.has(w) || /^\d{1,4}$/.test(w) || /^w\d{1,2}$/.test(w) || /^20\d{2}w\d{1,2}$/.test(w))
        const v = ok ? w : '…'
        if (v === '…' && out[out.length - 1] === '…') continue
        out.push(v)
    }
    return out.join(' ')
}

/** The gateway accepts only what filterQuestion produces: lower-case words, short numbers and "…". */
export const FILTERED_QUESTION = /^[\p{Ll}\p{N}'/ -]*(?:…[\p{Ll}\p{N}'/ -]*)*$/u
