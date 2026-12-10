# MARS: fourth handoff for Codex (Round 4 audit)

**Read first:** `docs/CODEX_AUDIT_HANDOFF.md` (ground rules), `docs/CODEX_HANDOFF_2.md` (section 5, live eRegisters constraints), `docs/CODEX_HANDOFF_3.md`, and `docs/AUDIT_REPORT.md` (Rounds 1–3). The ground rules still apply, with one change:
- eRegisters **and eHMIS** are read-only to you;
- the repository is public: no real data, credentials, patient names or screenshots containing them;
- do not deploy;
- do not change agreed rules without the owner;
- MARS makes no resistance or treatment-failure claims.

Repository `github.com/Isaac25-lgtm/Malaria-Antimalarial-Resistance-Surveillance`. Live site: `https://mars-dashboard.omodingisaac123.workers.dev`. Date: 10 December 2026.

**Branching:** branch from `feature/normal-channel` (open PR #8), name it `codex/round4`, and open a PR against `feature/normal-channel`. Note that the owner's local `mars` folder is also used by Claude's worktree `../mars-identified`; work only in your own checkout.

---

## 1. What is new since Round 3 (none of it has been audited)

| Area | Where | Status |
|---|---|---|
| A. Identified display (names on, nothing hidden) | PR #5, merged | live |
| B. Data audit page | PR #5, merged | live |
| C. Ask MARS with DeepSeek | PRs #6 and #7, merged | live; key set as a Cloudflare secret |
| D. eHMIS sign-in and malaria normal channel | PR #8, open | not deployed |
| E. Surveillance Overview: incidence map, 5-week table, definitions (ⓘ), MARS section | PR #8, open | not deployed |

All checks pass on `feature/normal-channel` at `2c51920`: typecheck and 212 tests. Claude checked each part in Chrome against live Pader data (eRegisters) and national eHMIS data through a local gateway.

## 2. Owner decisions to respect (do not change them; report problems)

- **Names on while developing:** `MARS_IDENTIFIED=1`. With names on, nothing is stripped: every journey value and every lab result (including HIV, syphilis, hepatitis and HPV) reaches the browser. Anonymous mode (`0`) keeps your Round 3 projection and redaction. The owner will switch names off before the Ministry presentation.
- **DeepSeek answers every Ask MARS question** when the key is set; the engine's own answer to the question is the first statement.
- **Normal channel:** HMIS 033b weekly confirmed cases from eHMIS, for both the baseline and the current year. Baseline: the same ISO week in the 5 previous years. Lines: 25th/50th/75th percentiles (PERCENTILE.INC); the 75th is the threshold. Upsurge: 2 or more consecutive adequately reported weeks above it. Mean + 2 SD is optional.
- **Two sign-ins:** eHMIS first (skippable), then eRegisters. The two systems usually have different passwords for the same username.
- **The normal channel may show any place the eHMIS account can see**, independent of the eRegisters scope. The owner's eHMIS account sees the whole country.

Claude also made three choices the owner has been told about. Challenge them if they are wrong:
1. The 80% reporting rule applies to districts and facilities only. National 033b weekly reporting is about 71% every week, so at national and regional level every week counts.
2. Typing errors in 033b are left out and listed. Live examples: 55,445,487 suspected cases in one week at 79 BN Military HC II, and 1,160,111,177 AL tablets at Lake Katwe Prisons HC II.
3. A place whose latest adequately reported week is more than 4 weeks behind the newest is not counted as in upsurge; it is listed apart.

## 3. What to audit

### A. Identified display (`src/data/people.ts`, `src/ui/people.tsx`, `deploy/cloudflare/worker.js` `peopleAllowed` line 105)
- Gateway batch person lookup, allowed only when `MARS_IDENTIFIED=1`:
  - exact `trackedEntities` (1–50 comma-separated UIDs, no duplicates), `program`, `fields=trackedEntity,attributes[attribute,displayName,value]`, `pageSize` ≤ 50.
  - Try to read anything beyond the listed people's attributes through it: enrollments, events, other programs, searches by attribute, org unit or ownership.
- Names are held in memory only (`PEOPLE` map). Confirm:
  - names never reach the encrypted cache, `localStorage` or Ask MARS statements;
  - exports carry names only when identified (`buildReport(..., label)`).
- `projectEvents(page, params, showAll)` (line 130): with names on, a journey keeps every value. With names off, it keeps the projection and redaction. District pulls always keep only the calculation fields. Check that no path lets an anonymous session receive a sensitive result.
- `/api/tracker/trackedEntities/{uid}` (single person) has **no parameter validation** in identified mode. Decide whether it needs an allowlist for `fields`.

### B. Data audit (`src/engine/audit.ts`, `src/ui/pages/DataAudit.tsx`)
- Species check: exact binomial upper tail (`binomialUpperTail`, line 39). Flag when P < 0.001 at p0 = 0.10 with at least 5 non-falciparum slides. Check the numerical stability, and that the tests compare against an independent calculation.
- AL above a full course is an error; DHA-PPQ above one course is a separate "check" (post-discharge chemoprevention exists).
- `probableStrength` (line 234): nearest other strength of the same drug giving 100–150% of a full course, with a minimum course size (6 AL, 3 DHA-PPQ tablets). Is the 150% upper bound defensible?
- Visit lookup across all loaded months (a medicine on 1 August linked to a test on 31 July).
- Wording: everything is a "possible entry problem"; nothing calls care wrong.

### C. Ask MARS with DeepSeek (`deploy/cloudflare/worker.js` `handleAI` line 385, `caseLike` 352, `redact` 356, `ASK_SYSTEM` 371; `src/ui/Ask.tsx`; `src/ai/askFacts.ts`; `src/ai/factReferences.ts`)
- Only signed-in eRegisters sessions can ask (checked with `/api/me` upstream). There is a rate limit (30 per 10 minutes per session, per isolate), a 40 KB body limit, and up to 40 statements of 600 characters.
- `caseLike` statements are blanked (numbering kept); the question is redacted.
- **Names on means names exist in the browser.** Prove that no statement, question redaction gap, or `own` engine answer (`Ask.tsx`, the first statement) can carry a patient name, ID, date or village to DeepSeek. `askFacts` must use places and counts only.
- Answers keep only `[[fact:N]]` quotes and number-free text (`resolveFactLine`). Look for ways a model could smuggle numbers (spelled-out forms not in the list, Roman numerals, ordinals) or prohibited claims past `qualitativeText`.
- Token cap: 2,500 (700 cut answers off on `deepseek-flash`). Check that error handling falls back to the engine answer without showing raw errors.

### D. eHMIS route and normal channel
- **Gateway `/hmis`** (`hmisProxy` line 255, `hmisAnalyticsAllowed` 225, `hmisPlacesAllowed` 248):
  - sign-in passes the user's credentials once; the upstream `JSESSIONID` comes back as `MARS_HMIS` (`Path=/hmis`, Secure, HttpOnly, SameSite=Lax);
  - `withoutCookie` (line 173) strips `MARS_HMIS` before any eRegisters request;
  - analytics allow only 033b malaria items, plus `HggITR1P48S` (population) alone; weekly or yearly periods (≤ 400); org units ≤ 300 UIDs or `LEVEL-n`; `skipMeta` true or false; org unit lists use exact fields and filters.
  - Try cross-session leaks (the eRegisters cookie to eHMIS or the reverse), path tricks (`/hmis/../api`, encoded slashes, `/hmis//api`), method tricks, oversized lists, `filter` misuse, and `skipMeta=false` metadata leaking anything beyond names of the requested items and places.
  - An expired eHMIS session (302 to its login page) must surface as 401.
- **Engine** (`src/engine/channel.ts`): `percentile` (numpy-checked), `normalChannel` (week 53 uses week 52 where a baseline year has none), `minReportingFor`, `upsurgeStatus` (low-reporting weeks neither count nor break a run), `screenSpikes` (line 105: over 10 × the place's median and at least 2,000 above it), `windowPeriods` and `selectableYears` (≤ 400 weeks per request), `isoWeekOf`.
  - Review edge cases: a district with mostly zero weeks (median 0 means a limit of 2,000), a new facility with less than 3 baseline years, a year boundary (2026 has 53 ISO weeks), and a place whose series is all low-reporting.
  - `toWeekSeries` treats a week with reports but no case row as 0 cases. Is that right when the reporting rate is 1%?
- **Loader** (`src/data/weekly.ts`):
  - `loadChannelSeries` with `under` (one `LEVEL-n` request) and in-flight sharing (`pending`);
  - `loadWeekTotals` (line 198): facility-level sums with `FACILITY_WEEK_CAPS`, exclusions named from `metaData`;
  - `loadPopulation` (falls back to the previous year).
  - `loadWeekDetail` (line 80) now looks unused. Remove it if so.
  - Caches are module-level and never cleared at sign-out within a tab. Is that acceptable for aggregate data?
- **UI** (`src/ui/channel.tsx`): `channelPlaces`, `districtOf`, `incidenceDistricts` (a district shows its region's districts), the map week (the latest week where at least half the districts reached 80% reporting), the stale rule (`STALE_WEEKS`), and `upsurgeCode` (map colours).
  - The upsurge list and the incidence section both use the spike-screened series. Confirm that the Map page's upsurge option does too.
- **Sign-in page** (`deploy/cloudflare/signin.html`):
  - the step logic;
  - `?ehmis=1` (eHMIS only, then back);
  - skip;
  - saved-password offer only for eRegisters;
  - two-factor for either system;
  - error messages naming the right system.
  - Sign-out (`src/ui/Layout.tsx`) calls `/hmis/logout` first.

### E. Overview, definitions and incidence
- `src/ui/definitions.ts`: every formula must match the code that computes the figure. Check each entry against the engine and 033b item codes; this is the main thing the owner asked for. Report any figure without a definition, and any panel whose `name` does not match a definitions key.
- Incidence = 033b confirmed ÷ `HggITR1P48S` projected population × 1,000. Bands: under 1, 1–3.9, 4–5.9, 6–9.9, 10 or more (the Ministry's weekly report). Population is a sub-county report summed up (`AVERAGE_SUM_ORG_UNIT`). Check that district sums are what the Ministry uses, and that 2 of 146 districts lack 2026 population.
- Accessibility of the ⓘ: it opens on hover or tap. Is it keyboard reachable? (`Info` has `tabIndex=0`, but the tooltip may not open on focus.)
- Performance: a national account loads 146 districts × about 363 weeks (one request, about 3 s upstream) and computes channels for all of them on every render. Measure it and memoise if needed.

## 4. Live facts (verified 10 Dec 2026, read-only)

- eHMIS `https://hmis.health.go.ug`, DHIS2 2.43.2; analytics run nightly; no CORS. Cookie sign-in through `/api/auth/login` works.
- Dataset `C4oUitImBPK` (HMIS 033b, weekly). Items are in `src/config/ehmis.ts`. 033b-TR01 and TR08 are **stock on hand** (Pader: about 660,000 AL tablets against about 1,400 cases a week).
- Weekly 033b exists from 2020; 2019 is empty; 2020 has 66% reporting and implausible deaths. Org unit UIDs are identical to eRegisters (all 51 Pader facilities).
- eRegisters held 67% of the 033b confirmed cases for Jul–Dec 2026, rising from 39% to about 90%. That is why the channel uses 033b only.
- National weekly reporting is about 71% (week 47: 4,904 of 6,888); Acholi region 80–90%; Pader 89–100%.
- With the owner's account in week 49 of 2026 (latest adequate week): 7 of 94 current districts in upsurge, 44 not counted as stale, Kyotera incidence 10.1 per 1,000.

## 5. How to verify
```bash
npm ci && npm run typecheck && npm test          # 212 passing on feature/normal-channel at 2c51920
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone
# live, only if the owner provides credentials as environment variables (read-only; aggregates only, no names in output):
MARS_LIVE_USER=... MARS_LIVE_PASS=... npx vitest run test/live.test.ts
```
eHMIS has no automated live test yet. If you add one, keep it opt-in (for example `MARS_LIVE_EHMIS_USER` and `MARS_LIVE_EHMIS_PASS`, separate from the eRegisters password), read-only, aggregates only. State in the PR which live checks ran.

## Deliverables
1. Append to `docs/AUDIT_REPORT.md` a section **"Round 4"** covering:
   - findings on A–E, each with severity, `file:line`, reproduction and fix;
   - the three choices in section 2 (agree, or the options);
   - a short list of definition mismatches, if any.
2. Fixes with a failing test first, minimal changes. Do not change the owner's decisions in section 2.
3. Typecheck, tests and build green. State which live checks ran.
4. A PR from `codex/round4` against `feature/normal-channel` summarising what was fixed, what needs the owner's decision, and what could not be verified.
