# MARS: eighth handoff for Codex (weekly report checks, plain definitions, faster Overview, new address)

On 15 December 2026, before a presentation, the owner asked for a run of changes. All of them are merged in PRs #24 and #25 and are live. **Nobody but Claude has audited them yet.**

**The question to answer first:** does the new **Weekly report checks** page (`#/weekly`) flag the right facilities, scoped correctly to whoever signs in? A district or facility account must see only its own places, and a facility account must work without maps. Report anything a programme audience would misread, straight away.

**Read first:**
- `docs/CODEX_AUDIT_HANDOFF.md`: ground rules.
- `docs/CODEX_HANDOFF_7.md`: the 1–28 day window and the return-visit figures.
- `docs/AUDIT_REPORT.md`, section "Round 7". Your Round 7 recommendations are implemented; section 1 says how.

**Ground rules (unchanged):**
- eRegisters and eHMIS are read-only.
- The repository is public: no real data, credentials, patient names, or screenshots of real records.
- Do not deploy. Do not turn names back on: `MARS_IDENTIFIED` stays `"0"`.
- Do not change agreed rules without the owner. List them as questions.
- MARS makes no resistance or treatment-failure claims.

**Where things are:**
- **Live site:** `https://healthanalytics2026.com`, with `www` redirecting to it.
  - The old `https://mars-dashboard.omodingisaac123.workers.dev` still works.
  - Worker version `21fd7ac9`, deployed on 15 December from `main` at `858ca92`. Names are off.
- **Branching:** branch from `docs/codex-handoff-8` (`main` plus this file), name it `codex/round8`, and open a PR against `main`. Use your own checkout; Claude uses `../mars-identified`.

---

## 1. What changed (PRs #24 and #25)

| Change | Where |
|---|---|
| **Your Round 7 recommendations.** The return-visit treatment now has five classes: `switched` (no earlier group), `added` (an earlier group plus a new one), `same`, `firstNone`, `none`. The Python reference does the same, and `golden.json` was regenerated. | `returnTreatment`, `src/engine/engine.ts:195`; `validation/mars_reference.py` (`return_class`) |
| **Early returns.** Returns after 1–2 days get their own bin, "may be the same illness", an "early" tag in the list, and a count under the KPI. The rule itself is unchanged. | `EARLY`, `src/ui/pages/Repeats.tsx:32` |
| **Small denominators.** Percentages are shown in grey when fewer than 30 people sit behind them. | `share()` in `Repeats.tsx` |
| **Plain info cards.** Each card now shows only what the figure means and its source; the formula line is gone. `Definition` is `{ what, source }`. All 75 keys are kept. | `src/ui/definitions.ts`, `src/ui/Info.tsx` |
| **Normal channel starts at Uganda** when the eHMIS account can see the country, otherwise at the dashboard's place. A button switches back to the dashboard's place. | `useChannelChoice`, `src/ui/channel.tsx:313` |
| **Map labels.** The incidence map labels moderate and high districts, plus the highlighted one, placed by rank so labels don't overlap. | `placeTags`, `src/ui/maps.tsx:224`; the `tags` prop at `channel.tsx:750` |
| **Hero section.** Ward photo with the Ministry of Health emblem. Visual only. | `src/ui/pages/Overview.tsx`, `src/ui/mars.css` |
| **Weekly report checks page (new).** One HMIS 033b week, facility by facility (see section 3A). It is linked from the weekly status on the Overview and from Data quality. | `src/engine/weeklyChecks.ts`, `src/data/weekly.ts` (`loadWeekDetail`, `weeksBefore`), `src/ui/pages/WeeklyChecks.tsx` |
| **No links to the live eRegisters site.** The "Open Positive again" link on the follow-up strip is gone, and `RecordLink` always renders nothing. | `Overview.tsx`, `src/ui/pages/Journeys.tsx` |
| **Ask MARS is no longer shown.** Its code and unit tests stay. The smoke test asserts it is absent. | `src/App.tsx` |
| **Overview ready on opening.** The eHMIS figures the Overview needs download while eRegisters records load: the place list, the channel series, this week's 033b totals, and the district series and population. Concurrent requests for the same week share one download. | `prefetchOverview`, `channel.tsx:285`, called at `src/App.tsx:95`; `loadWeekTotals`, `src/data/weekly.ts:196` |
| **Install prompt and installed app.** Light card; the manifest now has a green title bar, a light splash and a padded maskable icon. | `src/ui/app.css`, `deploy/cloudflare/stage.py`, `deploy/cloudflare/icons/android-chrome-maskable-512x512.png` |
| **New address.** The custom domains `healthanalytics2026.com` and `www` moved here from the MNCAH dashboard. `workers_dev` stays on. | `deploy/cloudflare/wrangler.jsonc` |

## 2. Owner decisions (15 December 2026)

- Info cards: "no one needs to know how it was calculated - just explain it well and the source".
- The normal channel defaults to Uganda.
- A detailed weekly data-quality page "with all the suspected issues like outliers".
- The system must serve anyone who signs in, district or facility, not only Pader. Facilities may have no maps.
- Remove the links that lead to the live eRegisters site.
- Remove Ask MARS "for now".
- The Overview should already be loaded when the dashboard opens.

**Claude chose these thresholds; the owner has not confirmed them:**
- An **unusual jump** needs at least 4 earlier weeks with a value in the last 12. It is flagged when confirmed cases are at least 3 × the facility's median **and** at least 30 above it.
- **Impossible values** use the existing `FACILITY_WEEK_CAPS`. They are reported once and left out of every other check.

## 3. What to audit

### A. Weekly report checks (first priority)

The checks are in `checkWeek`, `src/engine/weeklyChecks.ts:69`; the thresholds are in `unusualJump` at `:59`; the plain titles are in `CHECKS` at `:30`.

1. **Each consistency check.** Confirm that each one compares the right 033b items, without double counting RDT and slide:
   - more positives than tests;
   - more tested than suspected;
   - more confirmed cases than positive tests;
   - more positives treated than positives;
   - more negatives treated than negative tests;
   - more deaths than confirmed cases.
2. **Live Pader, week 49:**
   - 26 facilities had "more tested than suspected";
   - 15 had "more confirmed cases than positive tests".

   Are these real data issues? Or is the comparison wrong, for example because the items count different things in 033b, or because missing and blank values are treated as 0? Say which, with item UIDs.
3. **Reports received.** It reads `WEEKLY_REPORTING` rows: 100 means reported, 0 means not reported. Pader showed 39 of 47 expected facilities, which matches eHMIS. Check:
   - a facility with no row at all;
   - a facility that reported but entered no malaria values.
4. **Unusual jumps.** Check across the year boundary (`weeksBefore`, `src/data/weekly.ts:257`), when there are fewer than 4 earlier weeks, and when the median is 0.
5. **Scope.** The page and `loadWeekDetail` must request:
   - for a facility account: only `ou:<facility>`, with no district column and no map;
   - for a district account: `ou:<district>;LEVEL-6` and `path:like:<district>`.

   `test/weekly-checks.test.ts` covers both. Look for any path that asks for a place the account cannot see, or that shows Uganda-wide rows to a district user.
6. **Wording.** Do the "what" and "what to do" texts accuse a facility, or claim more than the data show?

### B. Start-up prefetch

1. `prefetchOverview` must ask for exactly what the panels ask for; otherwise it doubles the load on eHMIS.
   - Compare its requests with `WeeklyStatus`, `UpsurgePanel` and `IncidenceSection`. Check the same place, year and `under` key.
   - On the live site, as Pader, every weekly section was ready within 1 s of the dashboard opening.
2. **Sign-out while it runs.** The `generation` counter in `src/data/weekly.ts` is meant to discard late results after sign-out; confirm that it does.
3. **No eHMIS session.** It must do nothing.
4. **Uganda-wide accounts.** `loadWeekTotals` for Uganda asks for `LEVEL-6` across the whole country, every facility and every item. Is it too heavy for eHMIS? Should the national view sum a coarser level and only scan facilities on the checks page?

### C. Plain definitions

1. Check every one of the 75 definitions: it must describe what the figure actually counts, after the formulas were removed.
2. Pay particular attention to the window labels (1–28 days), "positive again", slide shares, and the five return-visit classes.

### D. Leftovers from removed features

1. **Ask MARS.** Nothing on screen or in exports should point to it: help text, welcome popup, page names, Data quality text. `FACT_VOCAB` and `src/ai/` stay. Say whether anything else still runs at start-up for it.
2. **eRegisters links.** Look for any remaining link to `eregisters.health.go.ug` in the UI or in exports. The `patientLink` function in `src/config/eregisters.ts` is now unused.

## 4. Checked by Claude on live data (Pader accounts, names off)

| Check | Result |
|---|---|
| Normal channel default | "MOH - Uganda"; the button switches to Pader District |
| Map labels | 8 districts (moderate and high incidence) |
| Info card | Explanation and source only |
| Weekly checks, Pader week 49 | 39 of 47 reports received; impossible values 0; unusual jumps 0; more positives than tests 0; more tested than suspected 26; more confirmed than positive tests 15; more positives treated than positives 0; more negatives treated than negative tests 0; more deaths than confirmed cases 0 |
| Links to eRegisters | 0 on Overview, Positive again and Journeys |
| Ask MARS button | Absent |
| Weekly sections at opening | Ready within 1 s |
| Script errors | 0 |

**Not checked:**
- A real facility-level account, or any district other than Pader. The facility path is covered only by the synthetic smoke account and by unit tests.
- A national account. The heavy request in 3B.4 is untested live.
- Installing the app on a phone: splash screen and maskable icon.
- Word, PowerPoint or Excel downloaded after these changes.

## 5. Waiting on other people

- **Owner:**
  - the thresholds in section 2;
  - whether to switch off the `workers.dev` address;
  - whether Ask MARS comes back.
- **MNCAH dashboard:** it no longer has the custom domain. A future MNCAH deploy whose config still names `healthanalytics2026.com` would try to take it back. Note this; do not change it.
- **Earlier rounds:** the items listed in `CODEX_HANDOFF_7.md` section 5 are still open.

## 6. How to verify

```bash
npm ci && npm run typecheck && npm test        # 371 passed, 1 skipped
DHIS2_BASE_URL=http://127.0.0.1:8787 npx d2-app-scripts build --standalone && node test/browser-smoke.mjs
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json golden.out.json   # should equal test/fixtures-synthetic/golden.json
DHIS2_BASE_URL=https://eregisters.health.go.ug npx d2-app-scripts build --standalone   # rebuild before staging
python deploy/cloudflare/stage.py && cd deploy/cloudflare && npx wrangler deploy --dry-run
```

**Local gateway against live data.** Because `wrangler.jsonc` now has custom-domain routes, `wrangler dev` reports the custom domain as the request's origin. The app then calls `healthanalytics2026.com` and fails with a CORS error. For local checks:
1. Copy `wrangler.jsonc` without the `routes` block to a temporary config.
2. Run `wrangler dev --config <that file>`.
3. Build with `DHIS2_BASE_URL=http://127.0.0.1:<port>`.
4. Delete the temporary config afterwards.

Run live checks only with credentials the owner gives you as environment variables. Keep them read-only, and report counts and status codes only.

## Deliverables

1. **Straight away:** anything in 3A that would mislead a programme audience, and any scope leak in 3A.5.
2. A **"Round 8"** section in `docs/AUDIT_REPORT.md`. Give each finding a severity, `file:line`, reproduction and fix, and answer each question in section 3.
3. Fixes with a failing test first and minimal changes. If you change any figure's logic, update `validation/mars_reference.py` independently and regenerate `golden.json`.
4. A PR from `codex/round8` against `main` that says what was fixed, what needs the owner, and what could not be verified. Claude will merge and deploy after the owner agrees.
