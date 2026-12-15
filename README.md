<div align="center">

# MARS

### Malaria Antimalarial Resistance Surveillance

**Malaria patients who test positive again after treatment, found early in eRegisters, traced visit by visit, and never described as more than the data can show.**

Ministry of Health Uganda · proof of concept

[![DHIS2 App Platform](https://img.shields.io/badge/DHIS2-App_Platform-1A5632)](https://developers.dhis2.org/docs/app-platform/getting-started)
[![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![eRegisters](https://img.shields.io/badge/eRegisters-DHIS2_2.43-1A5632)](https://eregisters.health.go.ug)

</div>

---

> ### ⚠️ What a signal means
>
> **A patient who tests positive again needs a look. That does not mean the medicine has failed.**
>
> A second positive within weeks can be a new infection, a missed dose, a course
> that was never finished, or an RDT that stays positive after the parasites are
> gone. Routine register data cannot tell these apart. Resistance is confirmed
> only by therapeutic efficacy studies, molecular markers and reference-laboratory
> work. MARS shows where to look; it never claims resistance.

---

## Why MARS exists

Uganda's malaria information sits in places that rarely meet:

- **monthly HMIS 105 reports**: how many were tested, how many were positive, how many days the facility had no AL in stock
- **the eRegisters OPD and laboratory registers**: one record per visit and per test
- **the medicine register**: what was prescribed and what was given

Aggregate reports tell a district officer how many people had malaria. They cannot
tell them that **the same person** came back positive ten days after receiving
AL. That pattern is the earliest routine warning that treatment may not be
working. It can also be explained by reinfection in a high-transmission season, a
stock-out that changed what was given, or a register entered twice.

Since July 2026, eRegisters records individual patients. MARS links each
patient's tests and medicines over time, finds those who test positive again,
and shows each one's full journey so a district team can decide whether it is
worth following up.

---

## What MARS shows

| Page | The question it answers |
| --- | --- |
| **Overview** | Opens with **weekly malaria surveillance** for any place the eHMIS account can see (its own place and year pickers): the **malaria normal channel** (weekly confirmed cases from HMIS 033b against the same week in the 5 previous years), the districts or facilities in upsurge, the latest week's 033b figures, a **map of weekly incidence per 1,000 by district** and a **table of incidence over the last 5 weeks**. Scrolling down, the **MARS** section introduces resistance surveillance: patients positive again, their journeys, treatment and the data audit. Every figure and section has an ⓘ with its definition, formula and source. |
| **Testing** | How many RDTs and blood slides (B/s), what share positive, by month and by facility? |
| **Positive again** | Who tested positive again 1–28 days after an earlier positive, where, by which test, and was an antimalarial recorded the first time? How many people retested had a **blood slide (B/s)**, and how many were positive by slide, as a share of everyone retested and of those retested by slide? Which antimalarial was recorded **at the return visit**: a different one from the first time, the same, or none? Patients are listed **strongest evidence first** (below), with species, and can be filtered to **microscopy (B/s) clients**, B/s at the repeat visit, or RDT only. A second section compares repeats **by the drug given at the earlier positive** (AL, DHA-PPQ), by place and by month. |
| **Patient journeys** | A deep dive on each such patient: every visit, diagnosis, symptom, test, medicine (dose, prescribed, given) and admission, in date order; whether the antimalarial dose was a full course for the patient's weight; and what was happening at the facility at the time (stock-outs, positivity, other repeats) |
| **Treatment & stock** | Was an antimalarial recorded for positive patients? Which ones? Was less given than prescribed? Which facilities ran out of AL or RDTs? |
| **Map** | Where are the repeat positives (red = most, yellow = fewer, green = none) and where is positivity high, by sub-county or district? |
| **Data quality** | Which facilities are using eRegisters, and where are results missing, visits doubled or stock values impossible? |
| **Data audit** | Which entries look wrong, how many, where, and what each does to the figures: species that are implausible for Uganda (exact binomial test), AL quantities above any full course, possible wrong strength, medicines not linked to a visit or given after a negative test, blank results, double entries and impossible stock values. Each check states its basis. |
| **Report** | Key findings, with downloads in Word, PowerPoint and Excel |
| **Ask MARS** | Plain-language questions about the figures, answered from the dashboard with a link to the right page |

Every patient appears under an anonymous ID (`MARS-XXXXXXXX`). Names appear only
if identified display is switched on, which is meant for Ministry hosting. With names
off, the link to the eRegisters record is removed and HIV, sexual and reproductive health,
hepatitis, TB, mental health, epilepsy, substance use and violence entries are left out of
patient histories before they reach the browser.

---

## The rules, and why each one exists

These rules were agreed on 2 December 2026 and checked against live data.

| Rule | Why it matters |
| --- | --- |
| **Malaria positive** = a malaria test (RDT, microscopy, PCR) **with** a positive result | eRegisters' result list is shared with HIV, syphilis and other tests. Matching the result alone would count those positives too. |
| A plain **"Positive"** on a malaria test counts | About 95% of malaria positives are recorded as plain "Positive", not "Malaria: Positive – *species*". A system that read only the species options would have **missed 19 of every 20 positives**. With this rule, MARS matches HMIS 105 confirmed malaria to within 0.2% in every month checked (Pader, July–November 2026). |
| An RDT and a slide on the same visit are **one** positive visit | Otherwise a confirmed RDT would look like a patient positive twice. |
| **Positive again** = two positive visits by one person **1–28 days** apart | Every return from the next day counts (owner, 15 Dec 2026; widened from 7–28 days on 11 Dec and from 3–28 days on 15 Dec). Returns in the first days may still be the first illness under treatment, so the "Days between the two positives" panel shows 1–6 days separately. An RDT can stay positive for weeks after cure, so early RDT repeats are weak evidence; slide-confirmed repeats are stronger. The window is exploratory until the programme approves a definition. |
| Two separate visits by one person **on the same day** are a data issue, never a repeat | They are usually a register entered twice. |
| A test with **no result after 7 days** is a data issue, never a negative | A blank counted as negative would lower positivity. |
| **Treated** = an antimalarial entered on the same visit as the positive test | "Not recorded" is shown as not recorded, never as "not treated". A recorded medicine also does not prove the patient took it. |
| A facility that did not report stock is **"not reported"**, never "in stock" | Silence is not stock. |
| **Evidence order** of a repeat: 1 slide-confirmed *P. falciparum* after an ACT · 2 slide-confirmed after an ACT, species not recorded or mixed · 3 slide-confirmed, no ACT recorded · 4 another species · 5 not confirmed by slide | A slide shows live parasites; an HRP2 RDT can stay positive for weeks after cure. *P. vivax* and *P. ovale* relapse and *P. malariae* persists, so they are listed apart from *falciparum*. This is an order for follow-up, not a threshold. |
| **By drug**: of positive visits with AL (or DHA-PPQ), the share followed by another positive 7–28 days later, counted where and when the drug was given | Visits from the last 28 days are left out, because a repeat could still happen. |
| **Malaria normal channel**: weekly confirmed cases from HMIS 033b (eHMIS) against the same week in the 5 previous complete years (2021–2025 for 2026); 75th percentile = threshold; **upsurge = 2 or more consecutive weeks above it**; weeks with under 80% of 033b reports are flagged and not counted; mean + 2 SD optional | Uganda's 2019 malaria epidemic preparedness and response plan uses the 75th percentile for the country and every district. eRegisters is not used for the channel: in 2026 it held about two thirds of the 033b cases, so mixing the sources would distort it. |
| **Weekly incidence** = 033b confirmed cases ÷ projected population (107a-PP01, current year) × 1,000; colours follow the Ministry's weekly malaria status report (under 1, 1–3.9, 4–5.9, 6–9.9, 10 or more) | The same population as the Ministry's own malaria incidence indicators. |
| **Typing errors in 033b are left out and listed**: one facility's weekly value above what any facility could report (10,000 patients, 100 deaths, 5 million AL tablets, 1 million RDTs), and a place's week more than 10 times its usual week and 2,000 cases above it | On 10 Dec 2026 one health centre II reported 55,445,487 suspected cases in a week and another 1,160,111,177 AL tablets in stock. |
| The 80% reporting rule applies to districts and facilities; national and regional weeks all count; a place with no adequately reported week in the last 4 is not counted as in upsurge | National weekly 033b reporting runs at about 70–75% every week. |
| **Map colours** for repeat positives: green none; places with any split into the top half (red) and the rest (yellow) | They compare places on the map with each other. They are not approved thresholds. |
| **Full course** for AL and DHA-PPQ tablets checked against WHO weight bands, in mg of artemether or dihydroartemisinin | Under-dosing is a known cause of treatment failure, and eRegisters records weight and quantity given. |

---

## What the live data taught us

Each of these was found by checking MARS against live eRegisters. Each would have
given someone a wrong figure to act on.

**Most positives were invisible.** The first data mapping recognised only
"Malaria: Positive – *species*". Live data showed that most facilities record
plain "Positive" and species is recorded almost only for blood slides. Without
the rule above, MARS would have shown about one twentieth of the malaria in Pader.

**An old medicine code hid DHA-PPQ.** Facilities still enter a product code for
DHA-PPQ 20/160 mg that is no longer in eRegisters' current medicine list. 297
Pader records used it. Those patients looked as if no antimalarial had been
recorded. MARS now builds its antimalarial list from codes found in real
records, not only from the official list.

**A facility reported 33,480 days without AL in one month.** A month has at most
31. Impossible values are not capped or averaged. They are left out and listed
on the Data quality page so someone can correct them at the facility.

**December looked like zero.** eRegisters' summary counts are refreshed only when
its analytics run. A month the analytics have not reached yet is shown as
**unavailable**, not as a month with no malaria.

> A dashboard full of zeroes looks finished, and it would be wrong. MARS is built
> around the difference between *no malaria* and *no data yet*.

---

## Live pilot: Pader District

MARS signs in with the user's own eRegisters account and shows exactly what that
account can see. No username is special-cased. A district account sees its
district. A national account sees the whole country, with patient-level detail
loaded one district at a time.

The pilot so far is **Pader District**, because that is the scope of the account
available for testing.

| | |
| --- | --- |
| eRegisters version | DHIS2 2.43.3 |
| Facilities in scope | 51 |
| Data from | July 2026 |
| Check against HMIS 105 confirmed malaria | within 0.2% every month, July–November 2026 |
| First load of a district's patient records | about 70–115 s |
| Later loads (encrypted browser cache, changes only) | about 10 s |
| Summary counts for a wide account | about 1–12 s |
| One patient's journey | under 1 s |

**What MARS does**

- loads the account's places, eRegisters summary counts and HMIS 105 stock for any scope, including national
- downloads malaria tests and antimalarial records district by district, and checks that every download is complete: the number received must equal the server's total, otherwise it retries once and shows any gap
- links each test and medicine to its clinic visit, and each visit to the patient
- keeps patient records in the browser, **encrypted** (AES-GCM, key not exportable), with only the fields MARS uses. Names, NIN and phone numbers are never stored.
- wipes that cache at sign-out, when another account signs in, and after 14 days unused, and never writes it when "shared computer" is ticked at sign-in

**What MARS never does**

- write, change or delete anything in eRegisters. The gateway refuses every write except sign-in.
- show a missing figure as zero
- count a blank result as negative
- present a district figure as a national one
- show a patient's name unless identified display is switched on
- send patient data to an AI service. Ask MARS answers from dashboard figures in the browser.

---

## Architecture

Same design as the Ministry's MNCAH dashboard.

```mermaid
flowchart LR
  U["Programme staff<br/>browser or phone"] -->|eRegisters username + password| G["MARS site<br/>app + read-only gateway"]
  G -->|reads only, the user's own session| E[("eRegisters<br/>DHIS2 2.43")]
  G --> A["App in the browser"]
  A --> L["Loader<br/>scoped · every download checked"]
  L --> C[("Encrypted cache")]
  L --> EN["Calculation engine<br/>pure · golden-tested"]
  EN --> V["Pages · maps · journeys · Ask MARS"]
  EN --> X["Word · PowerPoint · Excel"]
```

| Layer | Technology |
| --- | --- |
| Application | DHIS2 App Platform, React 18, TypeScript. Can also be installed inside eRegisters (`build/bundle/mars-*.zip`). |
| Gateway and hosting | Cloudflare Worker (`deploy/cloudflare/worker.js`). It serves the app and forwards only the exact reads MARS uses, with every parameter checked against an allowlist. Line-level analytics, raw data-value downloads and wildcard field requests are refused. |
| eHMIS | A second sign-in (eHMIS, then eRegisters) for the weekly HMIS 033b figures. The gateway keeps the eHMIS session under its own cookie and passes only sign-in, sign-out and the 033b malaria analytics (exact items, weekly periods). Anyone without eHMIS can skip it and sees everything except the normal channel. |
| Calculation | `src/engine/`, pure functions with no network access, tested against an independent Python reference (`validation/mars_reference.py`) |
| Maps | Facility points and sub-county boundaries from eRegisters' own organisation-unit geometry |
| Ask MARS | When configured, DeepSeek receives a fixed question topic and categories of available facts. It selects fact references and approved notes. The engine answer comes first when available. Question text, place names, dates and exact figures stay in the browser. |

### Switches (Cloudflare variables, `wrangler.jsonc`)

| Variable | Default | Effect |
| --- | --- | --- |
| `MARS_IDENTIFIED` | `0` | `1` shows patient names and phone numbers on journeys, for accounts eRegisters allows to see them (Ministry hosting only). The gateway refuses person records while this is `0`. |
| `MARS_HMIS_CHECK` | `0` | `1` shows the HMIS 105 comparison on the Data quality page |

Every eRegisters identifier MARS uses is in `src/config/eregisters.ts`, verified
against the live server. The **Open in eRegisters** link uses the standard DHIS2
Capture address until the eRegisters team confirms its own deep-link format.

---

## Quality and verification

| Check | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | clean |
| Unit, golden, loader and gateway tests | `npm test` | **119 passed**; the live test is opt-in |
| Golden tests | `test/engine.golden.test.ts` | engine matches the independent Python reference on synthetic data |
| Production build | `npm run build` | succeeds |
| Browser smoke test | `node test/browser-smoke.mjs` (CI) | passes |
| Live check | `MARS_LIVE_USER=… MARS_LIVE_PASS=… npx vitest run test/live.test.ts` | Pader: every page loads, every download complete, no warnings (3 December 2026) |
| Independent audit | `docs/AUDIT_REPORT.md` | two rounds of line-by-line review, with every finding fixed or recorded as open |

Golden tests use synthetic data only. No real eRegisters extract is committed to
this repository.

---

## Development

```bash
npm ci
npm run typecheck && npm test
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
python deploy/cloudflare/stage.py
cd deploy/cloudflare && npm install && npx wrangler dev --local      # http://127.0.0.1:8787
npx wrangler deploy
```

```
src/
  config/      eRegisters identifiers, the result rule, the antimalarial list
  data/        loader (scoped, every download checked), parsers, encrypted cache
  engine/      calculation engine and periods (pure, tested)
  ui/          shell, pages, maps, patient journeys, Ask MARS, findings
  export/      report model and Word / PowerPoint / Excel writers
  ai/          checks for fact references and generated text
deploy/        hosted build: read-only gateway and sign-in page
validation/    Python reference calculation
test/          unit, golden (synthetic data only), loader, gateway, live (opt-in)
docs/          audit handoffs and the audit report
```

---

## Current limitations

These are stated here, not left for users to discover.

- **This is a proof of concept.** It runs on Cloudflare for demonstration to the Ministry. It is not running on Ministry infrastructure, and nothing here claims Ministry endorsement.
- **Live data so far covers one district.** National scope needs a national account, not a code change.
- **Data start in July 2026.** Earlier months exist only as aggregates in eHMIS.
- **Patients may not be followed across facilities.** In Pader, no patient had malaria tests at more than one facility. Either patients do not move, or returning patients are registered as new people at each facility. In the second case, MARS cannot link them until facilities search for existing records before registering.
- **Cross-district repeats** (positive in one district, again in another) need a server process, planned for a later phase.
- **Medicine batches are not recorded** in eRegisters, so a failing batch cannot be traced. A recorded medicine does not show it was taken.
- **No population denominators**, so there is no incidence per population.
- **Summary counts are only as recent as eRegisters' last analytics run**, shown in the sidebar. Patient-level figures are live.
- **The 7–28 day window and the other rules are exploratory** until the programme approves them (see the rule questions in `docs/AUDIT_REPORT.md`).
- **Read-only.** There is no investigation or referral workflow yet.

---

## Author

<div align="center">

### Isaac Omoding

**Data Scientist · AI & Machine Learning Specialist**

[![GitHub](https://img.shields.io/badge/GitHub-Isaac25--lgtm-181717?logo=github&logoColor=white)](https://github.com/Isaac25-lgtm)

</div>

Architect of MARS: the eRegisters integration, the rules, the calculation engine,
the geospatial analysis and the interface.

The hardest part of surveillance is not finding a signal. It is saying no more
than the data supports. In MARS a missing figure is never shown as zero, a blank
result is never counted as negative, and a repeat positive is never called
resistance.

---

<div align="center">

*Routine data can show you where to look. It cannot show you that a drug has stopped working.*

*MARS does the first part carefully, so the second part is worth doing.*

<sub>Ministry of Health Uganda · BSD-3-Clause · built on the MNCAH dashboard design</sub>

</div>
