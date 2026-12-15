# MARS: seventh handoff for Codex (every return 1–28 days, slide shares, antimalarial at the return visit)

On 15 December 2026 the owner made one rule change and asked for two additions suggested by a programme reviewer. All three are in PR #22, which is merged and live. **Nobody but Claude has audited them yet.**

**The question to answer first:** are the new figures correct and honestly labelled, and does the 1–28 day window distort anything else that depends on "the earlier positive"? Report anything a programme audience would misread, straight away.

**Read first:**
- `docs/CODEX_AUDIT_HANDOFF.md`: ground rules.
- `docs/CODEX_HANDOFF_5.md`: the retest and dose rules. Its window (3–28) is now out of date.
- `docs/AUDIT_REPORT.md`, from "Round 6" to the end.

**Ground rules (unchanged):**
- eRegisters and eHMIS are read-only.
- The repository is public: no real data, credentials, patient names, or screenshots of real records.
- Do not deploy. Do not turn names back on: `MARS_IDENTIFIED` stays `"0"`.
- Do not change agreed rules without the owner. List them as questions.
- MARS makes no resistance or treatment-failure claims.

**Where things are:**
- Live site: `https://mars-dashboard.omodingisaac123.workers.dev`, Worker version `9ed93704`, deployed on 15 December from `main` at `9c4fe3c`. Names are off.
- **Branching:** branch from `docs/codex-handoff-7` (`main` plus this file), name it `codex/round7`, and open a PR against `main`. Use your own checkout. Claude uses `../mars-identified`. Your old local `codex/round6` is one commit behind its remote; don't reuse it.

---

## 1. What changed in PR #22

| Change | Where |
|---|---|
| **Window 1–28 days** for both "positive again" and retests (was 3–28). A same-day visit is still a data issue and never a repeat. | `REPEAT` at `src/engine/engine.ts:16`; Python `MIN_GAP` at `validation/mars_reference.py:43` |
| **Slide (B/s) figures among people retested**: `slideRetested`, `slidePositive`, `slidePositivePct` (÷ people retested) and `slidePositiveOfSlidePct` (÷ people retested by slide). People are counted at the facility and in the month of the retest. | `retestSummary` at `engine.ts:165`; slide flags on each retest at `engine.ts:400` and `engine.ts:414` |
| **Antimalarial at the return visit** for each repeat pair: `changed` (a medicine group not recorded the first time), `same`, `firstNone`, `none`. There is also a first-visit by return-visit table of drug groups. | `returnTreatment` at `engine.ts:193`, `returnTreatmentSummary` at `engine.ts:207` |
| **Positive again page**: two new KPIs replace "Confirmed by a positive slide" and "Slide taken at the return visit", which counted repeats. Two new panels, a new list column, and a 1–6 day bin in "Days between the two positives". | `src/ui/pages/Repeats.tsx` |
| **Reports and Ask MARS**: a new KPI, two new tables, two new findings sentences, two provider descriptions, and three new words (`retested`, `added`, `blood`) in the word check. | `src/export/model.ts:95`, `:135`; `src/ui/insights.ts:135`; `src/ai/providerProjection.ts:41`; `src/ai/outbound.ts:26` |
| **Definitions** for the new labels; window labels now come from `REPEAT`. | `src/ui/definitions.ts` |
| **Tests**: `test/return-visits.test.ts` is new. The golden test also checks the new figures. The synthetic fixture was regenerated with 1- and 2-day returns, and the old window tests were updated. | `test/` |

## 2. Owner decisions

- **1–28 days, every return from the next day** (15 December 2026). On 14 December the owner briefly asked for 2–28, then withdrew it.
- The reviewer asked for (1) "a percentage for the B/s … as a percentage of the retests done" and (2) "of those retested and positive, how many were treated and whether the medicine was different from the first episode". Claude chose these details; the owner has not confirmed them:
  - **people**, not visits or pairs, for the slide figures;
  - **two** denominators;
  - "changed" includes **an added** medicine group;
  - the medicine comparison is counted in **repeat pairs**.
- Names stay off; the exact-date question from Round 6 is still with the owner.

## 3. What to audit

### A. Side effects of the 1–28 window (first priority)

Pairing is **consecutive**: each positive pairs only with the one just before it. A next-day return can now take the place of the real first episode. Check each of these and say whether it misleads:

1. **Evidence order** (`evidence`, `engine.ts:117`). Example: AL on day 0, positive again with no ACT recorded on day 1, slide positive on day 20. The day-20 repeat pairs with day 1, so it lands in tier 3 ("slide, no ACT") although AL was given on day 0.
2. **Repeats by drug** (`drugOutcomes`, `engine.ts:529`). In the same example, day 0 is credited with a repeat because day 1 followed it. Day 1's own outcome depends on what was recorded that day.
3. **Antimalarial at the return visit** compares day 20 with day 1, not with day 0.
4. **Dose check.** A retest's `from` is the most recent positive (`src/engine/dosing.ts:197`), which may now be the day-1 visit rather than the treated visit.
5. **Same illness counted twice.** An RDT at a health centre and a slide at a referral facility the next day now count as "positive again". On live Pader data, 19 of 98 pairs are 1–6 days apart. Say whether 1–2 day pairs should be flagged, shown apart, or merged into one episode. This would be a rule change, so it is a question for the owner, with your recommendation.

### B. Slide figures

1. Check that the units agree: people throughout, with `slidePositive` ⊆ `suspectedPatients` and `slideRetested` ⊆ `retestedPeople`, for every place and period.
2. A person retested in two places, or in two months, counts once in each. Is that consistent with the rest of the page?
3. A slide that is taken but has a blank or unmapped result counts in `slideRetested` (the denominator) but cannot be positive. Should it count?
4. Wording. The KPI calls the figure a rough signal rather than a treatment-failure rate. The definition says why: no PCR correction, and people who did not come back are not counted. Check every place the figure appears, including the exports and Ask MARS, for any wording that suggests a failure rate.
5. Small numbers. Pader has 4 slide-positive of 20 slide retests. Should the percentages be greyed below a minimum, as the drug table does below 30 (`SMALL` in `Repeats.tsx`)?

### C. Antimalarial at the return visit

1. **Linkage.** Medicines are matched to a visit through the Parent Event (`medsByVisit`, `engine.ts:314`). A medicine recorded without that link, or on another day, shows as "none recorded". Measure how often this happens on live data, since it inflates "none".
2. **Groups.** In the classes, AL plus injectable artesunate counts as "changed". In the cross-table it stays in the AL group (`drugGroup`, `engine.ts:94`). Is the difference clear on the page? Should pre-referral or severe-malaria artesunate followed by AL count as a change?
3. **Guideline wording.** The panel says: "WHO advises a different ACT for a failure within 28 days." Check this against the current WHO guidelines and the Uganda Clinical Guidelines 2023. Propose exact wording with a citation, and say if Uganda's rule differs. In particular, check whether Uganda uses a 14-day cut for the medicine to give.
4. Check that the four classes and the table both add up to the pair count for every place and period. The golden test does this on synthetic data only.

### D. Reports and Ask MARS

- The new tables, KPI and findings appear in Word, PowerPoint and Excel. Check them for layout: the patient list is now 12 columns wide, and the cross-table has 6.
- Ask MARS receives only the two new descriptions, never the full sentences with counts. Check that this is enough for the provider to answer a question about the slide figures or the medicine at return, and that no new sentence carries patient-level detail.

## 4. What was checked, and what was not

**Code checks on 15 December, on the code now in `main` at `9c4fe3c`:**
- Type check clean. 358 tests passed, 1 skipped (it needs credentials).
- The browser smoke test passed.
- Both CI runs on PR #22 passed.
- The Python reference computes the new figures independently and matches on all 36 place and period combinations. There are 35 repeat pairs, including 1- and 2-day returns.

**Live, read-only, with the Pader account (all data since July), on a local gateway and then on the live site; both gave the same results:**

| Figure | Value |
|---|---|
| People retested within 1–28 days | 269 (279 visits) |
| Positive again | 96 people, 98 pairs; this was 86 people under 3–28 |
| Negative | 166 |
| No valid result | 7 |
| Positive by slide | 4: 1.5% of retested; 20.0% of the 20 retested by slide |
| Medicine at the return visit | changed 15; same 49; none the first time 9; none recorded 25 (total 98) |
| Cross-table, rows = first visit | AL 26/7/0/10; DHA-PPQ 2/24/2/2; Other 0/3/0/0; None 6/3/0/13 (columns AL, DHA-PPQ, Other, None) |
| Days apart | 1–6: 19; 7–14: 30; 15–21: 22; 22–28: 27 |
| Script errors | 0; names hidden |

**Not checked:**
- Word, PowerPoint or Excel downloaded from the live site after PR #22. Only unit tests cover them.
- Ask MARS on the live site asked about the new figures.
- The new panels on a phone-sized screen.
- Any account other than Pader.

## 5. Waiting on other people

- **Clinical reviewer:**
  - the ASAQ schedule, pyronaridine-artesunate units, AL age bands and the DHA-PPQ lower-of-two choice (from earlier rounds);
  - the guideline wording in 3C;
  - whether a very early return is the same illness.
- **Programme:** approval of the Ask MARS notes.
- **Owner:**
  - the choices listed in section 2;
  - your recommendation on 3A.5;
  - the exact-date question from Round 6.

## 6. How to verify

```bash
npm ci && npm run typecheck && npm test        # 358 passed, 1 skipped
DHIS2_BASE_URL=http://127.0.0.1:8787 npx d2-app-scripts build --standalone && node test/browser-smoke.mjs
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json golden.out.json   # should equal test/fixtures-synthetic/golden.json
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone   # rebuild before staging
python deploy/cloudflare/stage.py && cd deploy/cloudflare && npx wrangler deploy --dry-run
```

Run live checks only with credentials the owner gives you as environment variables. Keep them read-only, and report counts and status codes only.

## Deliverables

1. **Straight away:** anything in 3A or 3C that a programme audience would misread.
2. A **"Round 7"** section in `docs/AUDIT_REPORT.md`. Give each finding a severity, `file:line`, reproduction and fix, and answer each question in section 3.
3. Fixes with a failing test first and minimal changes. If you change any figure's logic, update `validation/mars_reference.py` independently and regenerate `golden.json`.
4. A PR from `codex/round7` against `main` that says what was fixed, what needs the owner, and what could not be verified. Claude will merge and deploy after the owner agrees.
