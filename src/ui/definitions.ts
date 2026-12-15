// Definitions shown behind the ⓘ next to every figure and section (owner, 10 Dec 2026): what it is, how it is
// calculated, and where the data come from. Keyed by the figure's label or the section's title.
import { REPEAT } from '../engine/engine'

export interface Definition {
    what: string
    formula?: string
    source: string
}
const ER = 'eRegisters patient records (lab, visit and medicine registers), live'
const ER_TEST = 'Live eRegisters malaria test records where loaded, plus eRegisters event analytics elsewhere'
const ER105 = 'HMIS 105 monthly report in eRegisters'
const H033 = 'HMIS 033b weekly surveillance report in eHMIS'
const POS = 'A malaria positive is a malaria test (RDT, microscopy or PCR) with a positive result ("Positive" or "Malaria: Positive – species").'

const W = `${REPEAT.min}–${REPEAT.max}`
const drugComparison = 'Eligible earlier positive visits with a subsequent repeat divided by eligible earlier visits on that drug. The earlier visit sets the place and month. Follow-up must have reached 28 days.'
export const DEFS: Record<string, Definition> = {
    'Tests by method and month': { what: 'Monthly malaria tests recorded as RDT or microscopy.', formula: 'Count records separately for each of the two methods. PCR is outside this chart.', source: ER_TEST },
    'Testing by place': { what: 'Test counts and results for each place. Positivity uses positive and negative results. RDT share uses all malaria tests.', source: ER_TEST },
    'Antimalarial recorded by month': { what: 'Monthly share of positive clinic visits with an antimalarial recorded, and the share with AL recorded.', source: ER },
    'Antimalarials given': { what: 'Medicine records in the selection, grouped by antimalarial. One visit can contribute several records.', source: ER },
    'Stock-out days': { what: 'Valid reported stock-out days for each commodity, added across selected months by facility.', source: ER105 },
    'Days between positives': { what: 'Distribution of day gaps between the two visits in qualifying repeat-positive pairs.', source: ER },
    'Evidence': { what: 'Repeat-positive pairs grouped by evidence tier. Microscopy at the return visit and the recorded species determine the order.', source: ER },
    'Positive again by place': { what: 'Distinct people by the place of their return visit, including retests with a negative or unavailable result.', source: ER },
    'Positive again by drug': { what: drugComparison, source: ER },
    'Positive again by drug and month': { what: drugComparison, source: ER },
    'Positive again by drug and place': { what: drugComparison, source: ER },
    'Definitions': { what: 'Counting rules and interpretation notes for the selected report.', source: ER },
    'Summary by place': { what: 'Testing, repeat-positive, treatment and data-quality indicators grouped by place for the selected period.', source: ER_TEST },
    'Patients': { what: 'People available for journey review within the selection and active filter.', source: ER },
    'Journey': { what: 'Recorded visits, malaria tests and medicines for the selected person. Repeat flags follow the engine visit dates.', source: ER },
    'HMIS 105 comparison': { what: 'Compare positive malaria tests from patient records with monthly HMIS 105 EP01c confirmed cases. Reporting and refresh timing can differ.', source: ER + ' and ' + ER105 },
    'Species by facility': { what: 'Species entries on positive slides. A facility is flagged when at least five rare-species slides are recorded and the exact binomial upper-tail probability is below 0.001 under a 10% reference proportion.', source: ER },
    'Live checks': { what: 'Historical spot checks recorded on the date shown. These checks do not refresh with the selected period.', source: ER },
    'Map ranking': { what: 'Places ranked by the current map measure, with unavailable values last.', source: ER_TEST + ' or ' + H033 },
    'Data audit group': { what: 'Expand a check for its denominator, threshold, effect and suggested verification against facility source registers.', source: ER + ' and ' + ER105 },
    // ---------- follow-up after a positive (retests) ----------
    [`Retested within ${W} days`]: {
        what: `People who came back and had another malaria test ${REPEAT.min}–${REPEAT.max} days after a positive, whatever the result. This is the follow-up that "positive again" depends on: a repeat positive can only be found among people who were retested.`,
        formula: `A retest is a later clinic visit with any malaria test, ${REPEAT.min}–${REPEAT.max} days after the person's most recent earlier positive. People are counted once, at the facility and in the month of the retest, and classed by their best retest result: positive (the "positive again" figure), else negative, else no valid result. Positives in the last ${REPEAT.max} days can still be retested, so recent months can still rise.`,
        source: ER,
    },
    'Recorded course below the comparison schedule': {
        what: 'People whose recorded ACT course falls below the configured comparison schedule. One earlier positive visit is selected per retested person, using the earliest retest with their best result.',
        formula: 'Compare the recorded artemisinin-component mg with the programme weight bands. For AL only, missing weight permits an age comparison one band lower. The prescribing equation must match the prescribed or dispensed quantity. Use the dispensed quantity when recorded, or the prescription when blank. Zero dispensed contributes no course. Report people flagged out of those assessed within each retest outcome. For DHA-PPQ the programme dosing sheet and the published Uganda Clinical Guidelines 2023 table differ, so the lower of the two is used at each weight: a course that follows either is never flagged. Where two table rows meet at one weight, the lower course is used. This is a data signal, not a finding about care; schedule sources and formulation units await clinical confirmation.',
        source: `${ER}: visit weight and age, medicine product, quantity, dose, times a day and days`,
    },
    'Weight recorded at positive visits': {
        what: 'How often a weight was entered on the clinic visit of a positive malaria test, by facility. Weight is needed to check the antimalarial dose against the configured programme schedule.',
        formula: `Positive visits with a weight above 0 kg ÷ positive visits checked × 100. The visits are those the dose check uses: for each person retested ${REPEAT.min}–${REPEAT.max} days after a positive, the positive visit before the retest, counted at the facility of that visit.`,
        source: `${ER}: visit weight`,
    },
    'How to read data quality': { what: 'A guide to this page: use of eRegisters, completeness, duplicates and following patients between facilities, with what to do about each.', source: ER },
    'How to use the data audit': { what: 'A guide to the data audit: how to read the counts, open a check, find the facilities and correct the entries.', source: ER },
    'Facilities with the most flagged records': { what: 'Flag occurrences summed across checks at each facility. One entry can appear in several checks. Verify against source records before correcting it.', formula: 'Sum over all checks of the entries flagged at the facility; "checks with a count" is how many different checks flagged it.', source: ER },
    'eRegisters use by month': { what: 'For each facility and month: malaria tests recorded (dark), clinic visits but no malaria tests (light), or no activity visible (empty).', formula: 'A facility-month shows testing when at least one test is recorded, or visits only when visit analytics show activity without a malaria test.', source: `${ER}; general visits from eRegisters analytics` },
    'Follow-up after a positive': {
        what: `What happened to people after a positive malaria test: how many came back and were tested again ${REPEAT.min}–${REPEAT.max} days later, and what that retest showed.`,
        formula: 'Retested = positive again + negative + no valid result. Positive again ÷ retested is the share of retested people who were still (or again) positive.',
        source: ER,
    },
    // ---------- weekly surveillance (eHMIS HMIS 033b) ----------
    'Malaria normal channel': {
        what: 'This year\'s weekly confirmed malaria cases drawn over the range seen in the same week of the 5 previous years. Above the 75th percentile is above the epidemic threshold.',
        formula: 'Interpolate the 25th, 50th and 75th percentiles of the same ISO week in up to five prior years. At least three observations are required. Use week 52 in baseline years without week 53. The optional line is mean plus twice the sample standard deviation. District and facility weeks below 80% reporting are skipped. Upsurge requires two eligible successive weeks above the 75th percentile. Screened spikes are excluded.',
        source: `${H033}: 033B-CD01a Malaria (confirmed) cases; reporting rate of the 033b dataset`,
    },
    'Places in upsurge': {
        what: 'Districts (or facilities inside a district) whose weekly confirmed cases are above their own epidemic threshold.',
        formula: 'Upsurge = at least 2 adequately reported weeks in a row above the 75th percentile of the same week in the 5 previous years. A place is stale if its last eligible week is more than four weeks behind the newest eligible place. Current places are ranked by status and cases relative to threshold.',
        source: H033,
    },
    'Weekly malaria status': {
        what: 'The latest week with a usable channel and adequate reporting for the chosen place. Values are summed from available facility records after screening.',
        source: H033,
    },
    'Confirmed cases': { what: 'Malaria cases confirmed by RDT or microscopy in the week.', formula: '033B-CD01a', source: H033 },
    'Suspected (fever)': { what: 'Patients with fever suspected of malaria in the week.', formula: '033B-MA01', source: H033 },
    'Tested (RDT + microscopy)': { what: 'Suspected cases tested for malaria.', formula: '033B-MA02 (RDT) + 033B-MA04 (microscopy)', source: H033 },
    'Test positivity': { what: 'Share of malaria tests that were positive.', formula: '(033B-MA03 RDT positive + 033B-MA05 microscopy positive) ÷ (MA02 + MA04) × 100', source: H033 },
    'Malaria deaths': { what: 'Deaths from confirmed malaria in the week.', formula: '033B-CD01b', source: H033 },
    'Negatives treated': { what: 'Patients who tested negative but were given an antimalarial.', formula: '033B-MA07 (RDT negative treated) + 033B-MA09 (microscopy negative treated); % = that ÷ (tested − positive) × 100', source: H033 },
    'Treated without a test': { what: 'Patients given an antimalarial without being tested.', formula: '033B-MA06', source: H033 },
    'AL 20/120 stock on hand': { what: 'Artemether/lumefantrine 20/120 mg tablets in stock at the end of the week, summed over reporting facilities.', formula: '033B-TR01', source: H033 },
    'RDT stock on hand': { what: 'Malaria rapid diagnostic tests in stock at the end of the week, summed over reporting facilities.', formula: '033B-TR08', source: H033 },
    'Malaria incidence by district': {
        what: 'Confirmed malaria cases per 1,000 people in the latest adequately reported week, by district. Colours: green under 4 (lower), yellow 4–5.9 (moderate), red 6 or more (high) cases per 1,000 per week, the Ministry\'s weekly malaria status report bands merged into three.',
        formula: 'Incidence = screened 033B-CD01a confirmed cases ÷ projected population × 1,000. The map uses the latest ISO week with valid cases and at least 80% reporting in half the districts.',
        source: `${H033}; population: 107a-PP01 in eHMIS, selected year or previous year when missing`,
    },
    'Incidence over the last 5 weeks': {
        what: 'Weekly confirmed malaria cases per 1,000 people for each district over the last 5 weeks, highest first. Cells are green under 4, yellow 4–5.9 and red 6 or more per 1,000.',
        formula: 'Incidence = 033B-CD01a confirmed cases in the week ÷ projected population × 1,000. The table ends at the map week and shows up to five weeks in the selected year. The latest rate sets the order. Below-80% reporting is marked. Trend compares first and last values with a 10% threshold.',
        source: `${H033}; population: 107a-PP01 Projected Population`,
    },

    // ---------- MARS (eRegisters) ----------
    'Overview map': { what: 'Places in the eRegisters selection. With patient coverage it plots people positive again. Without patient coverage it plots test positivity.', formula: 'Distinct patients at the repeat visit or positives ÷ (positives + negatives) × 100, depending on the measure.', source: ER_TEST },
    'Malaria tests conducted by month': { what: 'Positive and negative test counts for each month.', formula: 'Count positive and negative malaria test records separately. Other results are excluded.', source: ER_TEST },
    'Test positivity rate by month': { what: 'Monthly share of positive malaria results among resolved positive or negative tests.', formula: 'positive ÷ (positive + negative) × 100 per month', source: ER_TEST },
    'Places to look at': { what: 'Facilities with the most people positive again in the selected period.', formula: 'Count distinct people at the facility of their repeat positive and rank by count.', source: ER },
    'Key findings': { what: 'Summary of testing, treatment, repeats, stock and data quality when the corresponding figures are available.', source: `${ER_TEST}. Stock comes from ${ER105}.` },
    'Malaria tests conducted': { what: 'Malaria tests recorded in eRegisters for the place and period. Each test record counts once; a patient tested twice counts twice.', formula: 'RDT + microscopy (B/s) + PCR test records. RDT share = RDT tests ÷ all malaria tests × 100.', source: ER_TEST },
    'Malaria tests positive': { what: `Malaria tests with a positive result. ${POS}`, formula: 'Count positive test records. The percentage below the count is positives ÷ (positives + negatives) × 100. Blank, indeterminate and unmapped results are excluded.', source: ER_TEST },
    'Test positivity rate': { what: 'Share of malaria tests with a result that were positive.', formula: 'positive ÷ (positive + negative) × 100; blank results excluded', source: ER_TEST },
    'RDT positivity rate': { what: 'Positivity of RDT tests only.', formula: 'RDT positive ÷ (RDT positive + RDT negative) × 100', source: ER_TEST },
    'Microscopy (B/s) positivity rate': { what: 'Positivity of blood slides (B/s) only.', formula: 'B/s positive ÷ (B/s positive + B/s negative) × 100', source: ER_TEST },
    'Tests with no result after 7 days': { what: `Malaria tests with no result entered more than 7 days later: a data issue, never counted as negative.`, formula: 'tests with a blank result and a test date more than 7 days ago', source: ER },
    'People who tested positive': { what: 'Different patients with at least one positive malaria test in the period.', formula: 'distinct patients with a positive test; tests on the same clinic visit count as one positive visit', source: ER },
    [`People positive again within ${REPEAT.min}–${REPEAT.max} days`]: {
        what: `Patients who tested positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive (exploratory definition). This needs a look; it does not mean the medicine failed.`,
        formula: `people with two consecutive positive visits ${REPEAT.min}–${REPEAT.max} days apart ÷ people who tested positive × 100; counted where and when the second positive happened`,
        source: ER,
    },
    'Patients positive again': {
        what: `Patients who tested positive again ${REPEAT.min}–${REPEAT.max} days after an earlier positive.`,
        formula: `distinct patients with consecutive positive visits ${REPEAT.min}–${REPEAT.max} days apart; % = ÷ people who tested positive × 100`,
        source: ER,
    },
    'Positive by slide (B/s) on return': {
        what: `People retested ${W} days after a positive whose return visit had a positive blood slide. A slide shows live parasites; an RDT can stay positive for weeks after cure. This is a rough signal, not a treatment-failure rate: without PCR a new infection cannot be told apart from a failed treatment, and people who did not come back are not counted.`,
        formula: 'people with a positive slide at a retest ÷ people retested × 100; and ÷ people retested by slide × 100. People are counted once, at the facility and in the month of the retest.',
        source: ER,
    },
    'Retested by slide (B/s)': {
        what: `People retested ${W} days after a positive who had a blood slide at the return visit, whatever its result. Guidelines say a suspected treatment failure should be confirmed by microscopy.`,
        formula: 'people with a slide at a retest ÷ people retested × 100',
        source: ER,
    },
    'Antimalarial at the return visit': {
        what: 'For each repeat (positive again), the antimalarial recorded on the return visit compared with the one recorded on the earlier positive visit. WHO guidance is to treat a failure within 28 days with a different ACT. This shows what was recorded, not whether each return was a treatment failure.',
        formula: '"Different" = the return visit has a medicine group not recorded the first time (AL, DHA-PPQ, another ACT, injectable artesunate or artemether, quinine, other); "same" = only groups recorded the first time. "Not recorded" is not "not treated". % = ÷ repeats × 100',
        source: ER,
    },
    'Drug at the first positive and at the return visit': {
        what: 'Repeats counted by the drug recorded at the earlier positive (rows) and at the return visit (columns).',
        formula: 'Drug groups as elsewhere on this page: AL only, DHA-PPQ only, any other antimalarial or both ACTs, none recorded. AL given with injectable artesunate counts as AL.',
        source: ER,
    },
    'Antimalarial recorded at the earlier visit': { what: 'Repeats where an antimalarial was entered on the first positive visit.', formula: 'repeat pairs with an antimalarial on the earlier visit ÷ all repeat pairs × 100', source: ER },
    'Positive visits with an antimalarial recorded': { what: 'Positive visits with an antimalarial entered on the same clinic visit. "Not recorded" is not "not treated", and a record does not show the medicine was taken.', formula: 'positive visits with an antimalarial ÷ positive visits × 100', source: ER },
    'Artemether/lumefantrine (AL)': { what: 'Positive visits where AL was entered on the same visit.', formula: 'positive visits with AL ÷ positive visits × 100', source: ER },
    'Given less than prescribed': { what: 'Antimalarial records where the quantity given was below the quantity prescribed.', formula: 'records with given < prescribed ÷ records with both quantities × 100', source: ER },
    'Facilities with AL stock-outs': { what: 'Facilities that reported at least one day out of AL stock in the period.', formula: 'Count facilities with AL stock-out days > 0. The denominator counts facilities with valid AL stock data.', source: ER105 },
    'Facilities with RDT stock-outs': { what: 'Facilities that reported at least one day out of RDT stock in the period.', formula: 'facilities with RDT stock-out days > 0, of facilities with valid RDT stock data', source: ER105 },
    'Facilities using eRegisters': { what: 'Facilities that recorded malaria tests or clinic visits in eRegisters in the month.', source: `${ER}; visit counts from eRegisters analytics` },
    'Tests with no result': { what: 'Malaria tests with no result entered more than 7 days later.', source: ER },
    'Same-day repeat visits': { what: 'Separate clinic visits by one patient on the same day: usually a double entry. Never counted as a repeat.', source: ER },
    'People seen at more than one facility': { what: 'Patients with malaria tests at more than one facility in the period.', source: ER },
    'Impossible stock values': { what: 'HMIS 105 stock values that cannot be right (more stock-out days than the month has). They are left out of stock figures.', source: ER105 },
    'Types of data issue found': { what: 'Count checks with a positive count or a scope-level warning without a numeric count.', source: ER },
    'Issue occurrences': { what: 'Sum of numeric counts across the checks. One record can contribute to several counts.', source: ER },
    'Facilities with flagged records': { what: 'Facilities with at least one flagged entry.', source: ER },
    'Facilities with doubtful species': { what: 'Facilities recording so many P. malariae, P. vivax or P. ovale slides that chance is very unlikely (P. falciparum causes more than 90% of malaria in Uganda).', formula: 'exact binomial test: chance under 1 in 1,000 even if 10% of infections were non-falciparum; at least 5 rare-species slides, using positive slides with a recorded species as the denominator', source: ER },
}

const mapDefinitions: Record<string, string> = {
    'Map Malaria upsurge status (normal channel)': 'Places in upsurge',
    'Map Test positivity rate': 'Test positivity rate',
    'Map Malaria tests positive': 'Malaria tests positive',
    'Map Malaria tests conducted': 'Malaria tests conducted',
    [`Map Patients positive again (${W} days)`]: 'Patients positive again',
}
export function defOf(key: unknown): Definition | undefined {
    if (typeof key !== 'string') return undefined
    const label = /^Data audit (Laboratory|Medicines|Visits and patients|Stock)$/.test(key) ? 'Data audit group'
        : Object.prototype.hasOwnProperty.call(mapDefinitions, key) ? mapDefinitions[key] : key
    return Object.prototype.hasOwnProperty.call(DEFS, label) ? DEFS[label] : undefined
}
