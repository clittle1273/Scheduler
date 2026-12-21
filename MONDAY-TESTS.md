# Weekend call and Monday service update

Tested December 21, 2026. Base clittle1273/Scheduler main ec038571763aa6f7e0d4886ca6f07a44607d99e9. Live admin HTML matched the base byte for byte. This is a candidate only. Nothing was deployed.

## Installation and recovery

Extract the update. The five HTML pages, scheduler.js, supabase.js, state.js, styles.css and ui.js belong at the repository root. The last four are unchanged. Keep the existing backend configuration. Reload the admin page after deployment. Regenerate any affected draft and review warnings. Existing published schedules are unchanged. To undo this code change restore the files from Scheduler-rollback-ec03857.zip. This backs up the app code only.

## Changes

* Exclude the weekend caller from ICU and GIM on the following Monday. Use calendar dates across months, years and previously published ranges in either direction.
* Preserve locked assignments and conflicting pins for review. A Monday conflict is an error that blocks publication. Filter weekend, ICU and GIM selections in the admin schedule.
* Prefer weekend coverage after the same week's ICU or GIM among comparable weighted loads. Include half the prospective weekend charge when comparing workloads.
* Give existing locum ICU or GIM coverage priority over automatic weekend placement in the same draft. When weekend call is already fixed, skip conflicting automatic locum service. Review the corresponding warning.
* Prioritize scarce coverage when choosing among eligible BB ICU and Resp pairings within the existing cap. Try one flexible night reassignment in the same week and month to restore coverage when blocked by spacing.

## Test record

One read of live shared state for the comparison. Network blocked before simulation. No live writes, no live publication, no real staging backend. No requests or generated schedules included in the package.

All 77 approved requests were in 2026. No saved draft or published archive was available. The app's configured 2027 range is unchanged. Simulation weeks start December 29, 2025 through December 28, 2026 inclusive. Both engines used the same snapshot in isolation. Each year covers 53 whole weeks with 52 adjacent pairs. Rolling runs carried prior weeks and calls as simulated archives.

| Draft size in weeks | Previous Monday conflicts | Revised conflicts | Revised CAR2 gaps |
|---|---:|---:|---:|
| 53 | 22 | 0 | 0 |
| 4 | 5 | 0 | 1 |
| 1 | 12 | 0 | 0 |
| 2 | 9 | 0 | 0 |
| 3 | 6 | 0 | 1 |
| 6 | 27 | 0 | 1 |
| 8 | 10 | 0 | 1 |
| 13 | 11 | 0 | 0 |
| Eight variable runs | 11, 15, 14, 26, 14, 20, 20, 23 | 0 each | 5 total |

Variable lengths use seed 6212849, unsigned 32-bit recurrence x = 1664525x + 1013904223 and 1 + floor(10x / 2^32), continuing across runs. Trim final draft at year end.

Across 183 simulations (53 single weeks, 52 two-week, 50 four-week, 12 months and 16 annual), 2,038 mandatory request checks passed. No missing calls, split weekends, duplicate dates, BF Nephro violations or regular physician call spacing violations. BF received 35 to 37 weekday calls and seven weekends in each annual simulation. The full-year draft met 14 of 18 service preference weeks. Overlapping vacation restrictions took priority. One conflicting locum weekend or service was skipped per annual run and flagged for review.

Remaining issue: August 31, 2026 CAR2 was open in 9 rolling annual simulations and 3 shorter cases. The full-year draft had no required service gaps. Unfilled service warnings still need manual review.

## Synthetic verification

Run from the extracted root with Node and Playwright Chromium available.

    node tests/monday.cjs
    node tests/boundaries.cjs
    node tests/audit.cjs
    node tests/deep.cjs 1000 6212897
    node tests/deep.cjs 1000 871199
    node tests/browser.cjs

All passed. The deep runs checked 63,000 call records. The browser suite intercepted API requests. The Monday tests exercised both services, year boundaries, locked weeks, pinned conflicts, publication rejection, locums, manual eligibility and published history in both directions. No production publication attempts.
