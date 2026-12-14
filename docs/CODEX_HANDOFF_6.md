# MARS: sixth handoff for Codex (names off, and the changes since your release check)

MARS is presented to other people on **15 December 2026**. On 14 December the owner asked for personal details to be blurred, so patient names are now off on the live site.

**The question to answer first:** with names off, can anything a presenter shows, clicks or downloads still identify a patient or reveal a sensitive condition? Report any such finding immediately, before finishing the rest.

**Read first:**
- `docs/CODEX_AUDIT_HANDOFF.md`: ground rules.
- `docs/CODEX_HANDOFF_2.md`, section 5: live eRegisters constraints.
- `docs/AUDIT_REPORT.md`, from "Round 5" to the end.

`docs/CODEX_HANDOFF_5.md` has the retest and dose rules. Three things in it are out of date: the names setting, the DHA-PPQ schedule, and its claim that plain "Positive" is unmapped. MARS counts plain "Positive" as positive.

**Ground rules (unchanged):**
- eRegisters and eHMIS are read-only.
- The repository is public: no real data, credentials, patient names, or screenshots of real records.
- Do not deploy. Do not turn names back on.
- Do not change agreed rules without the owner. List them as questions.
- MARS makes no resistance or treatment-failure claims.

**Where things are:**
- Repository: `github.com/Isaac25-lgtm/Malaria-Antimalarial-Resistance-Surveillance`.
- Live site: `https://mars-dashboard.omodingisaac123.workers.dev`, Worker version `2736a757`, deployed on 14 December from `main` at `b8fcae7`.
- **Branching:** branch from `docs/codex-handoff-6` (`main` plus this file), name it `codex/round6`, and open a PR against `main`. Use your own checkout. Claude uses the worktree `../mars-identified`.

---

## 1. What changed

| PR | What | Audited? |
|---|---|---|
| #17 | DHA-PPQ uses the lower of the two references; Ask place-name cache restored. | Covered by your release check |
| #18 | Dependency advisories cleared; account-scope tests. | Covered by your release check |
| #19 | By-ID dose reads name the account's place (the gap you found). Two identical dispensing lines on a visit are "not assessed: possible duplicate entry". | **No** |
| #20 | Names off, plus the two gaps described below. | **No** |

**PR #20 in detail:**
- **Switch:** `MARS_IDENTIFIED` is `"0"` in `deploy/cloudflare/wrangler.jsonc`. The gateway refuses `tracker/trackedEntities`, both single and batch, with 403.
- **Blur:** a drawn bar sits beside the anonymous ID (`HiddenName` and `HiddenDetails` in `src/ui/people.tsx`). It has no text behind it.
- **Named record link:** "Open in eRegisters" used to show in both modes and opened the named record. `RecordLink` (`src/ui/pages/Journeys.tsx:264`) now renders only when names are on.
- **Sensitive history:** previously only the *results* of sensitive tests were withheld. `withoutSensitive` (`src/config/privacy.ts:47`) now removes the diagnosis, discharge diagnosis, symptom, ward, test or medicine itself. The gateway applies it (`worker.js:182`), and `buildVisits` applies it again (`Journeys.tsx:68`).
- **Three older tests** expected the previous rule and were updated: `identified`, `round-three` and `round-three-audit`. New tests are in `test/privacy.test.ts`.

## 2. Owner decisions

- **Names stay off** until the owner asks for them back (14 December 2026).
- **Leaving out sensitive conditions was Claude's extension of the request.** The owner has been told but has not confirmed the categories: HIV, sexual and reproductive health, hepatitis, TB and leprosy, mental health, epilepsy, substance use, and violence. Suggest changes if you see a reason.
- **Retests and "positive again"** use 3–28 days.
- **DHA-PPQ** uses the lower of the two references, and identical dispensing lines are not assessed (11 December 2026).

## 3. What to audit

### A. Names off (first priority)

1. **Other routes to a name.** Check every page, tooltip, search box, URL, page title, file name, export and Ask answer. Check the browser's stored data too, including the state left by a session that had names on before the switch.
2. **Reading a patient history by patient ID.** `eventsAllowed` (`worker.js:112`, the `person` line at 118) accepts a `trackedEntity` without an `orgUnit`. This resembles the by-ID gap fixed in PR #19. Whether eRegisters refuses a patient outside the account's district on this route is **not tested**. Decide whether the request should also name the place. Note that a patient's history can cross districts.
3. **The anonymous ID.** `anonId` (`src/data/transform.ts`) is an unsalted hash of the eRegisters patient ID, so anyone holding a patient ID can work out the MARS ID. The real patient ID is also in browser memory and in the history request URL. Say whether either matters for this audience.
4. **Re-identification.** Facility, exact visit dates, age and weight still show. Say whether a presentation needs less, for example month instead of day. Raise it; do not change it.

### B. The sensitive list (`src/config/privacy.ts`, `src/config/sensitive-medicines.json`)

1. **Completeness.** The patterns were compared with the live option lists: 476 diagnoses, 129 symptoms, 21 wards, 131 tests and 3,020 medicines. They currently remove 87, 8, 2, 34 and 293 of them. One person chose the patterns, and nobody has reviewed them clinically.
2. **Known candidates that are still shown.** Please give a view on each:
   - Medicines: benzhexol, benztropine, clonazepam, zolpidem, flunitrazepam, tetrabenazine, linezolid, fluconazole, co-trimoxazole, oxytocin, carboprost and dinoprostone. Some progesterone products are also shown.
   - Diagnoses: cervical cancer, urogenital cancers, pregnancy complications and monkeypox.
3. **Wrongly hidden entries.** Look for patterns that catch something harmless. No malaria diagnosis, malaria test or antimalarial may ever be hidden. Tests cover the configured ones.
4. **Medicines added to eRegisters later.** The gateway matches medicines by code only. A new sensitive code would reach the browser, where the app hides it by name once the name has loaded. If the name lookup fails, the raw code shows. Decide whether that is acceptable.
5. **Inference.** A visit whose entries were all removed can still appear with its facility, date, weight or "returning patient". Check whether what is left suggests that something was removed.
6. **Wards and commas.** `withoutSensitive` splits ward values on commas like the multi-choice fields. One live ward name contains a comma ("Ear, Nose and Throat (ENT)"). Confirm it survives unchanged.

### C. PR #19

- **By-ID dose route:** `visitsByIdAllowed` in `worker.js`, and the batching by place in `src/data/doseDetails.ts`. Check accounts with several places, nested places, and a record whose facility is not in the loaded tree.
- **Duplicate lines:** `src/engine/dosing.ts`. Check that two lines differing in any one field are still added together, and that the "not assessed" reasons add up to the total.

### D. Small observation to check

`MALARIA_DIAGNOSES` (`src/config/eregisters.ts:28`) has three entries. The live list also has "Severe Malaria" and four "Suspect Malaria Treatment failure on …" diagnoses (AL, ASAQ, ASPY, DP). `malariaDx` in `Journeys.tsx` is filled from that list, but nothing appears to read it, so there may be no effect. The treatment-failure wording can appear in a history because a clinician recorded it. Say whether the page should make that clear, since MARS itself makes no such claim.

## 4. What was checked, and what was not

**Code checks on 14 December, on the code now in `main` at `b8fcae7`:**
- Typecheck clean. 334 tests passed, 1 skipped (it needs credentials).
- The browser smoke test passed. It runs with names off.
- The Python reference matches on all 36 place and period combinations (28 repeat pairs).
- Both CI runs on PR #20 passed. 75 files were staged, and the Wrangler dry run was clean.
- `npm audit`: 0 critical and 0 high at the root (58 moderate, 4 low); 0 in the Cloudflare tree.

**Live, read-only, with the Pader account:**
- `/mars/config` returns `identified: false`.
- All nine pages opened with no script errors.
- 37 patient histories loaded (373 events). The browser made no person-record requests, and no page had a link to an eRegisters record.
- A direct person-record request returned 403, both single and batch.
- None of the 373 events contained a value on the sensitive list. **This used the same list as the filter.** It proves the filter runs, not that the list is complete.

**Not checked:**
- Downloading Word, PowerPoint or Excel from the live site with names off. Only unit tests cover the anonymous IDs in exports.
- Ask MARS on the live site with names off.
- A tab or stored cache left over from a names-on session.
- Any account other than Pader. The owner has no second account.
- PR #20 on a phone-sized screen.

## 5. Waiting on other people

- **Clinical reviewer:** the ASAQ schedule, the pyronaridine-artesunate units, the AL age bands, and the DHA-PPQ lower-of-two choice.
- **Programme:** approval of the Ask MARS notes.
- **Owner:** confirmation of the sensitive categories in section 2.

## 6. How to verify

```bash
npm ci && npm run typecheck && npm test        # 334 passed, 1 skipped
npm run build
DHIS2_BASE_URL=http://127.0.0.1:8787 npx d2-app-scripts build --standalone && node test/browser-smoke.mjs
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json golden.out.json   # should equal test/fixtures-synthetic/golden.json
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone   # rebuild before staging
python deploy/cloudflare/stage.py && cd deploy/cloudflare && npx wrangler deploy --dry-run
```

Run live checks only with credentials the owner gives you as environment variables. Keep them read-only, and report counts and status codes only.

## Deliverables

1. **Straight away:** anything in section 3A or 3B that should be fixed, or avoided by the presenter, before 15 December.
2. A **"Round 6"** section in `docs/AUDIT_REPORT.md`. Give each finding a severity, `file:line`, reproduction and fix, plus your view on each candidate in 3B.
3. Fixes with a failing test first and minimal changes.
4. A PR from `codex/round6` against `main` that says what was fixed, what needs the owner, and what could not be verified. Claude will merge and deploy after the owner agrees.
