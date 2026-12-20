# Scheduler regression review

This directory contains the updated scheduling engine, application pages, sync logic and tests for review. It uses a synthetic roster, an inert API endpoint and a shared scheduler.js loaded by each page. Live application files at the repository root are unchanged. This directory is for testing only. Do not deploy it over a live roster.

## Run from the review directory

Use Node 22 or later. The browser suite needs Playwright and Chromium. Set CHROME to a Chromium executable if needed. The browser suite intercepts all requests and uses a mock database.

```sh
export TZ=America/Vancouver
node tests/audit.cjs
node tests/boundaries.cjs
node tests/deep.cjs 3000 712391
for seed in 478239 594253 758512 241118
do
  node tests/deep.cjs 1750 "$seed" || exit 1
done
node tests/browser.cjs
```

## Change log

- Applied availability checks on the requested call dates. Weekend blocks respect No Call. A single no-call day no longer removes all weekday night opportunities.
- Reserved dates in both directions across published schedules and locked weeks. Count future same-month calls and already pinned weekends before assigning new work.
- Fill mandatory services before optional clinics, including a qualified handoff when a constrained service runs out of candidates. Keep locked, pinned and locum assignments fixed.
- Repair an uncovered weekend with a same-month swap when both assignments remain eligible.
- Check mismatched calendar records, overlapping weeks and publication dates. Block a conflicting pinned weekend without silently changing the pin.
- Report weekly services by Monday, weekends by Saturday and individual calls by date. Prefer published assignments over duplicate draft rows. Include Echo and cross-year archives. Restore the latest remaining snapshot when unpublishing.
- Test the browser's actual inline night editor, cancellation, save, reload, publication, mobile rendering, polling and stale updates.

## Evidence and remaining checks

The five deterministic batches cover 10,000 scenarios and 315,154 draft call dates. In 35 cases a pinned weekend conflicted with an already published duty. Tests require the pin to stay fixed and publication to be refused. Review these cases manually before changing either assignment. Independent shortage tests require uncovered duties to be visible when no eligible person exists.

These simulations check the specified invariants, not every possible staffing arrangement. Real database permissions, simultaneous writes against a staging server, and iOS Safari remain unverified. Historical summaries without dated rows can only be included over the full archive range.
