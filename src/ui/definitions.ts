// Definitions shown behind the ⓘ next to every figure and section: a plain explanation of what the figure means and
// where the data come from (owner, 15 Dec 2026: no calculation details). Keyed by the figure's label or the section's
// title. The counting rules themselves are in the engine, the README and validation/mars_reference.py.
import { REPEAT } from '../engine/engine'

export interface Definition {
    what: string
    source: string
}
const ER = 'eRegisters patient records (laboratory, visit and medicine registers)'
const ER_TEST = 'eRegisters malaria test records'
const ER105 = 'HMIS 105 monthly report, in eRegisters'
const H033 = 'HMIS 033b weekly surveillance report, in eHMIS'
const W = `${REPEAT.min}–${REPEAT.max}`
const BY_DRUG = `Of the positive visits where each drug was given, how many were followed by another positive ${W} days later. Only visits at least 28 days ago are counted, so every patient has had time to come back. A higher figure for one drug is a reason to look closer, not proof that the drug is failing.`
const NOT_FAILURE = 'It is a reason to look closer, not proof that the medicine failed.'

export const DEFS: Record<string, Definition> = {
    'Tests by method and month': { what: 'Malaria tests done each month, split into rapid diagnostic tests (RDT) and blood slides (microscopy, B/s).', source: ER_TEST },
    'Testing by place': { what: 'How many malaria tests each place did, how many were positive, the share positive, and the share done by RDT.', source: ER_TEST },
    'Antimalarial recorded by month': { what: 'Each month, the share of positive visits where an antimalarial was entered, and the share where AL was entered.', source: ER },
    'Antimalarials given': { what: 'The antimalarials entered in the medicine register, by product. One visit can have more than one entry.', source: ER },
    'Stock-out days': { what: 'Days each facility reported being out of stock, added up over the months selected.', source: ER105 },
    'Days between positives': { what: 'For patients who tested positive again, how many days passed between the two positive tests. Returns in the first few days may still be the first illness.', source: ER },
    'Evidence': { what: 'Each return that was positive again (a patient who came back positive more than once is counted for each return), sorted by how strong the evidence is. A positive blood slide at the return visit, with P. falciparum, after an ACT is the strongest. An RDT alone is the weakest, because an RDT can stay positive for weeks after cure. This order is for follow-up, not a threshold.', source: ER },
    'Positive again by place': { what: 'For each place: people who tested positive again, everyone who came back and was retested, and everyone who tested positive. People are counted where they came back.', source: ER },
    'Positive again by drug': { what: BY_DRUG, source: ER },
    'Positive again by drug and month': { what: BY_DRUG, source: ER },
    'Positive again by drug and place': { what: BY_DRUG, source: ER },
    'Definitions': { what: 'The counting rules and notes on how to read this report.', source: ER },
    'Summary by place': { what: 'Testing, patients positive again, treatment and data quality side by side for each place in the period.', source: ER_TEST },
    'Patients': { what: 'The patients you can open to see the visits, tests and medicines entered for them in eRegisters at the places your account can see, for the place, period and filter chosen. Visits elsewhere, or not entered, are not shown.', source: ER },
    'Journey': { what: 'One patient\'s visits, malaria tests and medicines over time, oldest first.', source: ER },
    'HMIS 105 comparison': { what: 'Positive malaria tests from patient records next to the confirmed malaria cases in the monthly HMIS 105 report. Small differences are expected because the two are entered and updated at different times.', source: `${ER} and ${ER105}` },
    'Species by facility': { what: 'The malaria species entered on positive blood slides at each facility. P. falciparum causes more than 90% of malaria in Uganda, so a facility with many other species is flagged for checking.', source: ER },
    'Live checks': { what: 'Spot checks done on the date shown. They do not change with the period you select.', source: ER },
    'Map ranking': { what: 'Places listed from highest to lowest on the measure shown on the map. Places with no figure come last.', source: `${ER_TEST} or ${H033}` },
    'Data audit group': { what: 'Open a check to see what it counts, why it matters and what to verify in the facility\'s paper registers.', source: `${ER} and ${ER105}` },
    // ---------- follow-up after a positive (retests) ----------
    [`Retested within ${W} days`]: {
        what: `People who came back and had another malaria test ${W} days after a positive, whatever the result. A repeat positive can only be found among people who came back, so this shows how much follow-up there was. Each person is counted once, where they came back, by their result: positive again, negative, or no valid result. Recent months can still rise as people return.`,
        source: ER,
    },
    'Recorded course below the comparison schedule': {
        what: 'People whose recorded antimalarial course at the visit before they came back was smaller than the standard course for their weight (or, for AL with no weight, their age). It is a sign to check the entry or the dose, not a finding about care. The dose tables still await clinical confirmation.',
        source: `${ER}: weight, age, medicine, quantity, dose, times a day and days`,
    },
    'Weight recorded at positive visits': {
        what: `How often a weight was entered at a positive malaria visit, by facility. Without a weight the dose cannot be fully checked; for AL the age is used instead. The visits are those just before a person came back ${W} days later.`,
        source: `${ER}: weight at the visit`,
    },
    'How to read data quality': { what: 'A guide to this page: how much eRegisters is used, missing results, double entries and patients seen at more than one facility, and what to do about each.', source: ER },
    'How to use the data audit': { what: 'A guide to the data audit: how to read the counts, open a check, find the facilities and correct the entries.', source: ER },
    'Facilities with the most flagged records': { what: 'Facilities with the most entries flagged by the checks. One entry can be flagged by more than one check. Check the paper register before correcting anything.', source: ER },
    'eRegisters use by month': { what: 'For each facility and month: dark if malaria tests were entered, light if there were clinic visits but no malaria tests, empty if nothing was entered.', source: `${ER}, and eRegisters visit counts` },
    'Follow-up after a positive': {
        what: `What happened after a positive malaria test: how many people came back and were tested again ${W} days later, and whether that test was positive again, negative or had no valid result.`,
        source: ER,
    },
    // ---------- weekly surveillance (eHMIS HMIS 033b) ----------
    'Malaria normal channel': {
        what: 'This year\'s weekly confirmed malaria cases drawn against what is usual for the same week in the past 5 years. The shaded band is the normal range; above the top line (the 75th percentile) is above the epidemic threshold. For a district, sub-county or facility, weeks where fewer than 80% of reports came in are left out; national and regional lines use every week. Where reporting was poor in past years, the normal range can be lower than it should be.',
        source: `${H033}: confirmed malaria cases and reporting rate`,
    },
    'Places in upsurge': { what: 'Places whose confirmed cases have been above their own epidemic threshold for at least 2 weeks in a row, in weeks with adequate reporting.', source: H033 },
    'Weekly malaria status': { what: 'The latest week with adequate reporting for the place chosen, with its main malaria figures.', source: H033 },
    'Confirmed cases': { what: 'Malaria cases confirmed by RDT or blood slide in the week.', source: H033 },
    'Suspected (fever)': { what: 'Patients with fever suspected to be malaria in the week.', source: H033 },
    'Tested (RDT + microscopy)': { what: 'RDTs and blood slides done in the week, added together. A patient tested both ways counts twice.', source: H033 },
    'Test positivity': { what: 'The share of malaria tests that were positive.', source: H033 },
    'Malaria deaths': { what: 'Deaths from confirmed malaria in the week.', source: H033 },
    'Negatives treated': { what: 'Patients who tested negative but were still given an antimalarial, and their share of all negative tests.', source: H033 },
    'Treated without a test': { what: 'Patients given an antimalarial without a malaria test.', source: H033 },
    'AL 20/120 stock on hand': { what: 'Artemether/lumefantrine 20/120 mg tablets in stock at the end of the week, added up over the facilities that reported.', source: H033 },
    'RDT stock on hand': { what: 'Malaria rapid diagnostic tests in stock at the end of the week, added up over the facilities that reported.', source: H033 },
    'Malaria incidence by district': {
        what: 'Confirmed malaria cases per 1,000 people in the latest week with adequate reporting, by district. Green is under 4, yellow 4 to 5.9 and red 6 or more cases per 1,000 per week, following the Ministry\'s weekly malaria report. The week shown is the latest in which most districts reported; a district that sent few reports that week can look lower than it is.',
        source: `${H033}; population from the projected population (107a) in eHMIS`,
    },
    'Incidence over the last 5 weeks': {
        what: 'Confirmed malaria cases per 1,000 people in each district over the last 5 weeks, highest first. Green is under 4, yellow 4 to 5.9 and red 6 or more per 1,000. Weeks with poor reporting are marked.',
        source: `${H033}; population from the projected population (107a) in eHMIS`,
    },
    // ---------- MARS (eRegisters) ----------
    'Overview map': { what: 'Where patients tested positive again. Where patient records are not loaded, the map shows test positivity instead.', source: ER_TEST },
    'Malaria tests conducted by month': { what: 'Positive and negative malaria tests each month.', source: ER_TEST },
    'Test positivity rate by month': { what: 'Each month, the share of malaria tests with a result that were positive.', source: ER_TEST },
    'Places to look at': { what: 'The facilities with the most people who tested positive again in the period.', source: ER },
    'Key findings': { what: 'The main points on testing, treatment, patients positive again, stock and data quality, where the figures are available.', source: `${ER_TEST}; stock from the ${ER105}` },
    'Malaria tests conducted': { what: 'Malaria tests entered for the place and period, by RDT, blood slide or PCR. A patient tested twice counts twice.', source: ER_TEST },
    'Malaria tests positive': { what: 'Malaria tests with a positive result, whether entered as "Positive" or with the species. The percentage is the share of tests with a result that were positive; tests with no result are not counted as negative.', source: ER_TEST },
    'Test positivity rate': { what: 'The share of malaria tests with a result that were positive. Tests with no result are left out, not counted as negative.', source: ER_TEST },
    'RDT positivity rate': { what: 'The share of rapid diagnostic tests (RDT) with a result that were positive.', source: ER_TEST },
    'Microscopy (B/s) positivity rate': { what: 'The share of blood slides (B/s) with a result that were positive.', source: ER_TEST },
    'Tests with no result after 7 days': { what: 'Malaria tests still without a result more than 7 days later. This is a data entry problem; they are never counted as negative.', source: ER },
    'People who tested positive': { what: 'The number of different patients who had at least one positive malaria test in the period. A patient tested positive more than once is counted once, and an RDT and a slide on the same visit count as one positive visit.', source: ER },
    [`People positive again within ${W} days`]: { what: `Patients who tested positive again ${W} days after an earlier positive, and their share of everyone who tested positive. ${NOT_FAILURE}`, source: ER },
    'Patients positive again': { what: `Patients who tested positive again ${W} days after an earlier positive, and their share of everyone who tested positive. Each is counted where and when they came back. ${NOT_FAILURE}`, source: ER },
    'Positive by slide (B/s) on return': {
        what: `People who came back ${W} days after a positive and had a positive blood slide. A slide shows live parasites, while an RDT can stay positive for weeks after cure. It is shown as a share of everyone retested and of those retested by slide. A person retested at two places or in two months is counted in each. This is a rough signal, not a treatment-failure rate: a new infection cannot be told apart from a failed treatment, and people who did not come back are not counted.`,
        source: ER,
    },
    'Retested by slide (B/s)': { what: `People who came back ${W} days after a positive and had a blood slide, including slides with a missing result. Guidelines say a suspected treatment failure should be confirmed by blood slide.`, source: ER },
    'Antimalarial at the return visit': {
        what: 'For each return that was positive again (a patient can count more than once), the antimalarial groups entered at the return visit compared with those entered at the previous positive visit. It shows changes in what was recorded, not why a clinician chose them. Only medicines linked to the visit count, so a missing link can hide treatment; "none entered" does not mean the patient was not treated. A repeat positive alone does not show that treatment failed.',
        source: ER,
    },
    'Drug at the previous positive and at the return visit': { what: 'Returns that were positive again (a patient can count more than once), by the drug entered at their previous positive visit (rows) and at the return visit (columns). "Other" means any other antimalarial, or both AL and DHA-PPQ; AL given with injectable artesunate stays AL here.', source: ER },
    'Antimalarial recorded at the earlier visit': { what: 'Of the returns that were positive again (a patient can count more than once), the share with an antimalarial entered at their previous positive visit.', source: ER },
    'Positive visits with an antimalarial recorded': { what: 'The share of positive visits where an antimalarial was entered on the same visit. "Not entered" does not mean "not treated", and an entry does not show the medicine was taken.', source: ER },
    'Artemether/lumefantrine (AL)': { what: 'The share of positive visits where AL was entered on the same visit.', source: ER },
    'Given less than prescribed': { what: 'Antimalarial entries where less was given than was prescribed.', source: ER },
    'Facilities with AL stock-outs': { what: 'Facilities that reported at least one day without AL in the period, out of those that reported AL stock.', source: ER105 },
    'Facilities with RDT stock-outs': { what: 'Facilities that reported at least one day without RDTs in the period, out of those that reported RDT stock.', source: ER105 },
    'Facilities using eRegisters': { what: 'Facilities that entered malaria tests or clinic visits in eRegisters in the month.', source: `${ER}, and eRegisters visit counts` },
    'Tests with no result': { what: 'Malaria tests still without a result more than 7 days later.', source: ER },
    'Same-day repeat visits': { what: 'Separate clinic visits by one patient on the same day, usually a double entry. They are never counted as a patient positive again.', source: ER },
    'People seen at more than one facility': { what: 'Patients with malaria tests at more than one facility in the period.', source: ER },
    'Impossible stock values': { what: 'Stock figures that cannot be right, such as more stock-out days than the month has. They are left out of the stock figures.', source: ER105 },
    'Types of data issue found': { what: 'How many different checks found at least one problem.', source: ER },
    'Issue occurrences': { what: 'All the problems found, added up across the checks. One entry can be counted by more than one check.', source: ER },
    'Facilities with flagged records': { what: 'Facilities with at least one entry flagged by the checks.', source: ER },
    'Facilities with doubtful species': { what: 'Facilities entering far more P. malariae, P. vivax or P. ovale than chance would explain. P. falciparum causes more than 90% of malaria in Uganda, so the species entries there should be checked.', source: ER },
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
