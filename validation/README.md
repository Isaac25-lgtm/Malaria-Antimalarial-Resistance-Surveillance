# Validation

`mars_reference.py` is an independent Python implementation of the MARS rules, written from their wording rather than
from the TypeScript code. It produces a synthetic dataset (fixed seed, no real people) and the figures that the
TypeScript engine must reproduce exactly (`test/engine.golden.test.ts`).

```bash
python validation/mars_reference.py make-fixture test/fixtures-synthetic/dataset.json
python validation/mars_reference.py golden test/fixtures-synthetic/dataset.json test/fixtures-synthetic/golden.json
npm test
```

Checked: tests, RDT, microscopy, positive, negative, positivity, tests with no result after 7 days, positive visits,
people who tested positive, people positive again 1–28 days, repeat pairs, antimalarial recorded, AL recorded,
people retested by slide and positive by slide, the antimalarial at the return visit (same, different, none) and
same-day repeat visits, for 6 places × 6 periods.

Live checks against eRegisters (2 Dec 2026, Pader): positives reconcile with HMIS 105 EP01c within 0.2% every month
(July–November 2026); the per-facility and district-wide downloads return identical records.
