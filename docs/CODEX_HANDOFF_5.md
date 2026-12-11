# MARS: fifth handoff for Codex (Round 5 audit)

**Read first:**
- `docs/CODEX_AUDIT_HANDOFF.md`: ground rules.
- `docs/CODEX_HANDOFF_2.md`, section 5: live eRegisters constraints.
- `docs/CODEX_HANDOFF_4.md`.
- `docs/AUDIT_REPORT.md`.

Your production readiness sweep of `1caeb90` is fixed in PR #12, so please re-check it too.

**Ground rules (unchanged):**
- eRegisters and eHMIS are read-only.
- The repository is public: no real data, credentials, patient names, or screenshots containing them.
- Do not deploy.
- Do not change agreed rules without the owner.
- MARS makes no resistance or treatment-failure claims.

**Where things are:**
- Repository: `github.com/Isaac25-lgtm/Malaria-Antimalarial-Resistance-Surveillance`.
- Live site: `https://mars-dashboard.omodingisaac123.workers.dev`. Worker version `df8f3bdd` was deployed from `main` at `282a306` on 11 December 2026.
- **Branching:** branch from `docs/codex-handoff-5` (`main` plus this file) and name it `codex/round5`. Open a PR against `main`. Work only in your own checkout. Claude uses the worktree `../mars-identified`.

---

## 1. What changed since your production sweep (`1caeb90`)

| PR | What | Status |
|---|---|---|
| #12 | Fixes for every sweep finding: 4 Critical/High and 6 Medium/Low (the commit message lists each one). Acceptance tests are in `test/production-sweep.test.ts`. | merged, live; **re-verify** |
| #13 | A. Retest counts. B. Dose check at the first positive visit. C. A new gateway route by event ID. D. Explanations on the Data audit and Data quality pages. E. Indicator labels renamed. | merged, live; **not audited** |
| #14 | Dose check fix: a quantity given of 0 (not dispensed, for example a stock-out) was counted as under-dosed. It is now left out of the course, and a visit where nothing was dispensed is "not assessed: not dispensed". | merged, live; **not audited** |
| #15 | **Window widened to 3–28 days** for positive again and retests (was 7–28). Dose check: where two UCG rows meet at one weight, the lower course is used. Data quality: new panel "Weight recorded at positive visits". | merged, live; **not audited** |

**PR #12 in brief:**
- **Ask MARS:**
  - The gateway now builds the provider message itself. It takes place names from eRegisters, labels the period code, filters the question again (no numbers or month names) and word-checks every statement against `src/ai/outbound.ts`.
  - DeepSeek returns `[[fact:N]]` and `[[note:key]]` tags only. The browser shows facts verbatim and owner-reviewed notes (`askNotes`).
- **Sign-out:** the gateway expires both cookies and sends `Clear-Site-Data` even when an upstream system is down. Browser clean-up steps run independently (`src/data/signout.ts`), and other tabs are notified.
- **Invalid 033b counts** stay unavailable instead of becoming zero.
- **Medium/Low fixes:** chart shading uses the engine's run weeks; the strip shows 0% and missing differently; the 300-place cap is removed; the population retry state is fixed; a trend needs two observed weeks; band colour follows the printed value.

**Checks at `282a306`:**
- Typecheck is clean.
- Vitest: 270 passed, 1 credential-gated test skipped.
- Both builds pass. The browser smoke test passes.
- `stage.py` staged 75 files, and the Wrangler dry run is OK.
- The Python golden values match TypeScript on all 36 place/period combinations, including the retest fields. Python regenerated them on its own after the window change: the synthetic data now has 28 repeat pairs (18 under 7–28).
- Claude re-ran all of the above on this branch (`main` at `282a306` plus this file) on 11 Dec 2026, just before handing over. Results: typecheck 0, 270 passed and 1 skipped, app build 0, golden match True (28 repeat pairs), standalone build and browser smoke test passed, production standalone build 0, 75 files staged, Wrangler dry run OK.

## 2. Owner decisions (respect them; report problems)

**Window** (owner, 11 Dec 2026): **3–28 days**, widened from 7–28, for both "positive again" and retests. It is one constant, `REPEAT` in `src/engine/engine.ts:16`. Under 3 days is the same illness, still on treatment. Days 3–6 are now included, when parasites should already be clearing. An RDT can stay positive for weeks after cure, so early RDT repeats are weak evidence; the evidence order already ranks slide-confirmed repeats first.

**Retest** (owner, 10 Dec 2026):
- A retest is a later clinic visit with any malaria test, 3–28 days after the person's most recent earlier positive.
- A positive retest is exactly the second half of an existing "positive again" pair.
- For a visit that is not positive, the gap is measured from the latest positive on or before that day. The result is `neg` if any test was negative, otherwise `none`.
- A retest is counted at the place and month where it happened.
- People are classed by their best result (pos > neg > none). Retested people = positive again + negative + no valid result.

**Dose check** (owner, 10 Dec 2026; UCG 2023 schedules for AL, DHA-PPQ, ASAQ and pyronaridine-artesunate):
- Doses are compared in mg of the artemisinin part, so any tablet strength can be compared.
- A course is assessed only when:
  - every antimalarial on the visit is an oral ACT in `DOSE_PRODUCTS`, all of one drug;
  - dose × times a day × days equals the quantity prescribed or given;
  - the weight is between 2 and 150 kg.
- Where two UCG rows meet at one weight (AL 25–34 kg and ">35 kg", so 35 kg; ASAQ 9–18 / 18–36 / ≥36 kg, so 18 and 36 kg), the lower course is used, so only clear under-dosing counts (owner, 11 Dec 2026, PR #15). The UCG tables the owner shared give weights only, no ages.
- Without a weight, only AL is checked, against age bands, allowing one band lower than the age suggests:
  - under 3 years: 6 tablets;
  - 3–8 years: 12 tablets;
  - 9–14 years: 18 tablets;
  - 15 years and over: 24 tablets.
- "Under-dosed" means the mg given is below the schedule minus 0.01 mg.
- The quantity used is the quantity given, or the quantity prescribed when nothing was entered as given.
- A quantity given of 0 means not dispensed. It is never counted as under-dosing (owner, 11 Dec 2026, PR #14).

**Unchanged from earlier rounds:**
- Patient names are on while developing (`MARS_IDENTIFIED=1`). The owner will say "anonymise and deploy" before the Ministry presentation.
- DeepSeek takes part in every Ask question, but must never receive names or other personal details.

## 3. What to audit

### A. Retests (`src/engine/engine.ts`)
- Code to read:
  - `Retest` (line 55) and `retestSummary` (148).
  - The `allVisits` collection (264–296).
  - Positive retests (342) and non-positive retests (347–356).
  - `addRetest` / `retestsIn` (408–412) and `patients()` (461).
- Check the definition against section 2 with edge cases:
  - a negative visit and a positive visit on the same day at two facilities;
  - a gap of exactly 2, 3 and 28 days;
  - a later positive outside the window;
  - a retest in a different district from the first positive;
  - a period boundary (the retest falls in month M while the first positive falls in M−1);
  - several negatives inside one window, which count as several visits but one person.
- `validation/mars_reference.py` reimplements this independently. Confirm that it really is independent, and not a transliteration that shares the same bug.
- UI and outputs to check:
  - `FollowUpStrip` (`src/ui/pages/Overview.tsx:75`) on Overview and Repeats;
  - the "Retested" column in the Repeats table;
  - the KPI and audit table in `src/export/model.ts`;
  - the findings sentence in `src/ui/insights.ts`.
  - The three parts must add up to the total everywhere.

### B. Dose check (`src/engine/dosing.ts`, `src/data/doseDetails.ts`, `src/ui/dose.tsx`)
- **Schedules:** check `SCHEDULE` (line 46) and `DOSE_PRODUCTS` (24) against UCG 2023 and the eRegisters product names in `src/config/antimalarials.json`.
  - Flag any oral ACT code that is missing.
  - Flag any code whose mg is wrong.
  - Note the string code `'Dihydroartemisinin piperaquine 20 160 mg'`, which is a legacy option code.
- **Fixed in PR #14; please verify:** `assessCourse` (line 101) drops records with quantity given 0 before adding up the course. If all records are dropped, the visit is "not dispensed". `tabletQuantity` (88) still prefers the quantity given over the quantity prescribed. Check that:
  - a blank quantity given still falls back to the quantity prescribed;
  - "0" as a string is treated the same as 0;
  - a visit with one strength not dispensed and another strength given is assessed on the given one only.
  - `DE.notDispensedReason` is not part of the district pull, so 0 given is the only signal. Is that enough?
- **Possible issues Claude noticed but did not resolve. Please decide and test them:**
  1. `firstVisitDoses` (166) checks the positive visit that the person's best-result earliest retest follows. That is not always the person's first positive in the period. Is that what "first encounter" should mean? Raise it with the owner; don't change it.
  2. Two records of the same drug on one visit are added together. A duplicate entry therefore hides under-dosing rather than creating it. Is that acceptable?
  3. Event IDs that the gateway did not return go to `MISSING` and stay "details not loaded" for the whole session (cleared at sign-out).
- **Rendering:** `UnderDoseLine` (`src/ui/dose.tsx:41`) shows the under-dosed count out of those assessed, by group, with the reasons for the rest.
  - Check that nothing on screen calls care wrong.
  - Check that the counts by weight and by age add up to the number assessed.
- **Memory:** details are held in module memory only, cleared by `clearDoseDetails` at sign-out and on cross-tab notice. Confirm they never reach IndexedDB, localStorage, exports or Ask MARS.

### C. Gateway route by event ID (`deploy/cloudflare/worker.js`)
- **What the route allows:**
  - `visitsByIdAllowed` (line 99), reached when `events` is present.
  - Keys must be exactly `program`, `events`, `fields`, `pageSize`, each given once.
  - 1–50 distinct IDs.
  - `fields` must equal `event,programStage,dataValues[dataElement,value]`.
- **What comes back:** the projection (around line 154) keeps only `event`, `programStage`, and these values:
  - visit stage: weight and age;
  - medicine stage: dose, times a day and days.
- **Try to get more through it:**
  - other stages, other programs, or IDs from another program;
  - `events` combined with `orgUnit` or `filter`;
  - encoded commas, a repeated `events`, or `pageSize` tricks;
  - events outside the user's scope (upstream should refuse them; confirm).
- **Anonymous mode:** age and weight now reach the browser even with names off. They are needed for the check, but decide whether they are acceptable, given that they are always next to an event ID.
- **Workerd:** the module may export only functions or handlers. Exporting a string constant crashed start-up once. The guard test is at the end of `test/production-sweep.test.ts`.

### D. Data audit and Data quality explanations
- `src/engine/audit.ts` `AUDIT_RULES`: every check id has a rule and an action. Also check `src/ui/pages/DataAudit.tsx` (the how-to panel, and "Facilities with the most flagged records") and `src/ui/pages/DataQuality.tsx` (the how-to panel, plus the "Why it matters" and "What to do" notes).
- The owner will use these pages as a **data quality tool** for facilities. Check that:
  - each explanation matches what the code actually checks, including thresholds such as `SPECIES_CHECK.minSlides`;
  - the "effect on figures" text is true;
  - the "what to do" actions are things a facility can actually do in eRegisters.
- **New in PR #15:** `WeightRecorded` at the end of `src/ui/pages/DataQuality.tsx`. It reports weight recorded by facility for the visits the dose check uses (one positive visit per retested person, at that visit's facility).
  - It is a sample, not every positive visit, because weight is only fetched for those visits. Check that the panel and its definition say so clearly.
  - Check that visits whose details are not loaded are left out rather than counted as "no weight".
- Wording must stay "possible entry problem"; nothing should imply wrong care.

### E. Label renames and definitions
- Renamed labels:
  - "Malaria tests" → "Malaria tests conducted"
  - "Positive tests" → "Malaria tests positive"
  - "Positivity" → "Test positivity rate"
  - RDT and microscopy positivity → "RDT positivity rate" and "Microscopy (B/s) positivity rate"
  - "No result recorded" → "Tests with no result after 7 days"
  - other renames as listed in the PR #13 description.
- Every visible panel or KPI name must still match a key in `src/ui/definitions.ts`, and every formula must match the code. Report:
  - leftover old labels (for example in Journeys, Ask, exports and the PowerPoint/Word templates);
  - names with no definition;
  - definitions with no panel.

### F. Re-verify PR #12
Re-run your sweep acceptance scenarios against `main`. These include the outbound provider-body recorder (identified and anonymous), unsupported-claim replies, the two-account sign-out test, and the invalid 033b count cases. Then add a disposition for each sweep row to `AUDIT_REPORT.md`.

## 4. Live facts (verified 11 Dec 2026, read-only, aggregates only)

- **By-ID route on the live site (Pader account):** 30 visit and medicine event IDs were requested and 30 returned. The only keys were `event`, `programStage` and `dataValues`. The only data elements were weight, age, dose, times a day and days.
- **Refused requests:** `fields=*` returned 403, and 51 IDs returned 403.
- **Weight coverage is partial:**
  - 17 of 50 visits in an earlier Pader sample;
  - 10 of 13 in the AL sample for 11 Dec.
  - Expect many people to be checked by age (AL only) or not assessed.
- **Tablet quantities:** dose × times a day × days matched the quantity for 99.6% of live Pader medicine records (4 Dec 2026).
- **Plain "Positive" results:** the eRegisters result option "Positive" (without a species) is not mapped. MARS sees about 5% of results this way. This is unchanged; see the owner's notes in earlier handoffs.

## 5. Still open (not for you to decide)
- **Dependency advisory scan:** still unverified. The npm registry was unreachable in your sweep, and Dependabot is off. Please run it if you can reach the registry.
- **`askNotes` wording:** the programme reviewer has not yet signed off on the Ask MARS notes.
- **Age bands:** the AL age bands are WHO's age equivalents (the UCG tables have no ages). They await a clinical reviewer's confirmation.
- **"First encounter" (3B question 1):** Claude recommended keeping the positive visit just before the retest. For a run of positives, that is the first positive of the run. No owner decision is recorded yet; give your view.
- **Patient names:** names must be turned off before the presentation. That is owner-triggered.

## 6. How to verify
```bash
npm ci && npm run typecheck && npm test        # 270 passed, 1 skipped at 282a306
npm run build
DHIS2_BASE_URL=http://127.0.0.1:8787 npx d2-app-scripts build --standalone && node test/browser-smoke.mjs
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json golden.out.json   # should equal test/fixtures-synthetic/golden.json
cd deploy/cloudflare && python stage.py && npx wrangler deploy --dry-run
```
Live checks only with credentials the owner gives you as environment variables. They must be read-only and must report aggregates only, with no names, IDs or record values in the output, PR or report.

## Deliverables
1. A **"Round 5"** section in `docs/AUDIT_REPORT.md`:
   - findings on A–F, each with severity, `file:line`, reproduction and fix;
   - your view on the PR #14 fix and the three open dose-check questions in 3B;
   - a list of definition or label mismatches.
2. Fixes with a failing test first and minimal changes. Do not change the owner's decisions in section 2; list them as questions instead.
3. Typecheck, tests, both builds and the smoke test green. State which live checks ran.
4. A PR from `codex/round5` against `main` summarising what was fixed, what needs the owner, and what could not be verified.
