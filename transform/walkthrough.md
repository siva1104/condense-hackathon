# Walkthrough — Option B: `RANGE_DEFICIT_CRITICAL` → `RANGE_MARGIN_LOW`

## Problem

A `RANGE_DEFICIT_CRITICAL` alert was emitted with `range_deficit_km: 0`, which
looked contradictory. Root cause:

- `range_deficit_km` is a **clamped** value: `max(0, remaining_route_km − true_range_km)`.
  With `remaining_route_km = 64` and `true_range_km = 64.34`, the raw difference
  is `−0.34`, clamped to `0` — correct, the vehicle can just reach the destination.
- The alert trigger, however, used a **15% safety buffer**:
  `true_range_km < remaining_route_km * 1.15`. Here `64.34 < 73.6` is true, so the
  alert fired even though there was no real deficit.

The condition conflated *"insufficient safety margin"* with *"insufficient range"*,
while the payload reported the latter.

## Fix (Option B — buffer behaviour kept, payload made honest)

The 15% early-warning behaviour is preserved (it's a deliberate product feature),
but the alert is renamed and now reports figures that match what it measures.

### Changes in `index.js`

1. **Extracted the magic number** `1.15` into a named constant `RANGE_MARGIN_FACTOR`.
2. **New honest figures** computed in `processTelemetry`:
   - `range_margin_km` — signed margin (`true_range_km − remaining_route_km`).
     Negative ⇒ real deficit; positive ⇒ reachable but below the buffer.
   - `range_margin_shortfall_km` — how far below the 15% margin
     (`max(0, remaining_route_km * 1.15 − true_range_km)`).
3. **Renamed the alert** `RANGE_DEFICIT_CRITICAL` → `RANGE_MARGIN_LOW`.
4. **Conditional severity:**
   - `HIGH` when the trip is still reachable (only the margin is breached,
     `range_deficit_km == 0`) — no more `CRITICAL` paired with a zero deficit.
   - `CRITICAL` only when there is a real deficit (`range_deficit_km > 0`).
5. **Alert payload** now carries `range_margin_km`, `range_deficit_km`,
   `range_margin_shortfall_km`, and `required_range_km` (the buffered threshold).
6. **Enriched payload** also carries `range_margin_km` and
   `range_margin_shortfall_km`.
7. **Testability:** the pure logic is exported; the Kafka runtime entrypoint is
   guarded by `require.main === module` so importing the module in tests does not
   start the consumer.

No environment variables were added or changed, so `env_variables.json` is
unaffected.

### Follow-up (review gaps closed)

- **Validation:** `validateRaw` now also requires a finite `remaining_route_km`.
  Without it the derived range fields would be `NaN`, so such events are rejected
  before processing (matching the existing `eachMessage` gate).
- **Boundary tests added:** exact `true_range_km == remaining_route_km * 1.15`
  (does not fire, due to strict `<`) and exact `true_range_km == remaining_route_km`
  (deficit `0`, fires as `HIGH`).
- **Rejection tests added:** missing / `NaN` / non-numeric `remaining_route_km`,
  missing core fields, and null/non-object payloads.

Test count grew from 17 to **25** (all passing).

## Before / after

```js
// BEFORE — fires on insufficient margin, reported as if it were a deficit
if (trueRangeKm < ev.remaining_route_km * 1.15 && canEmitAlert(state, "RANGE_DEFICIT_CRITICAL", nowMs)) {
    alerts.push({
        alert_type: "RANGE_DEFICIT_CRITICAL",
        severity: "CRITICAL",
        range_deficit_km: rangeDeficitKm, // could be 0 while severity is CRITICAL
        ...
    });
}

// AFTER — same buffer trigger, honest name/severity/figures
if (trueRangeKm < ev.remaining_route_km * RANGE_MARGIN_FACTOR && canEmitAlert(state, "RANGE_MARGIN_LOW", nowMs)) {
    const isActualDeficit = rangeDeficitKm > 0;
    alerts.push({
        alert_type: "RANGE_MARGIN_LOW",
        severity: isActualDeficit ? "CRITICAL" : "HIGH",
        range_margin_km: rangeMarginKm,                   // signed
        range_deficit_km: rangeDeficitKm,                 // clamped true deficit
        range_margin_shortfall_km: rangeMarginShortfallKm,
        required_range_km: Number((ev.remaining_route_km * RANGE_MARGIN_FACTOR).toFixed(2)),
        ...
    });
}
```

## Migration note for consumers

Any downstream consumer that matched on `alert_type === "RANGE_DEFICIT_CRITICAL"`
must be updated to match `"RANGE_MARGIN_LOW"`. Severity is no longer always
`CRITICAL`; use `range_deficit_km > 0` (or the new `severity` value) to
distinguish a real deficit from a low-margin warning.

## Tests

- **File:** `index.test.js` (Jest)
- **Result:** 17 passed / 17 total
- **Run:**
  ```bash
  npm install
  npm test
  ```

Coverage includes: the reported zero-deficit-but-alerted case now yielding
`HIGH` (not `CRITICAL`), escalation to `CRITICAL` on a real deficit, no firing
with a comfortable margin, absence of the legacy alert type, alert cooldown,
physics/enrichment, thermal persistence, and hub recommendation.

## Environment note

Node.js was not installed on this machine; Node 20 LTS (v20.20.2 / npm 10.8.2)
was installed via nvm to run the suite.
