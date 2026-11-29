# Map marker distinguishability — walkthrough

This change improves the dashboard map so **EV vehicles** and **charging stations**
are instantly distinguishable, and enriches the click popups with the fields you
asked for. Existing dashboard behaviour (selection sync, geofence rings, live
telemetry) is untouched.

## What changed

| File | Change |
| --- | --- |
| `src/lib/mapMarkers.ts` | Marker tone helpers + popup/legend HTML |
| `src/components/LeafletMap.tsx` | Sectioned legend, richer tooltips, popup wiring |
| `src/styles.css` | Legend group heading styling |
| `src/lib/mapMarkers.test.ts` | New Vitest suite |
| `package.json` / `vite.config.ts` | Vitest test runner |

## Marker design

Two **deliberately different shape families** — they can never be confused:

- **EV vehicles → car silhouette**
  - **Blue** car (`tone-normal`) for healthy EVs.
  - **Red** car (`tone-high`) for high-risk EVs.
  - **Dark red** car (`tone-critical`) for critical EVs.
- **Charging stations → green circular pin with a lightning bolt + ground stem**
  - **Green** (`covered`) and a lighter **green** (`uncovered`) variant.

Tone is driven entirely by the shared `riskLevel()` rule in `components/ui.tsx`
(risk score ≥ 60 or pack temp ≥ 48 °C ⇒ critical), so the map, the legend, and the
rest of the dashboard always agree.

## Legend

The in-map legend (top-right) is now **grouped**:

```
Map legend
EV vehicles
  ▬ EV vehicle · normal (blue)
  ▬ EV vehicle · high risk (red)
  ▬ EV vehicle · critical (dark red)
Charging stations
  ◉ Charging station · green (covered)
  ◉ Charging station · green (not covered)
  ◌ Hub geofence (500 m)
```

## Click popups

- **Vehicle** → `Vehicle ID`, `SoC`, `True range`, `Risk` (score + level), `Charging`.
- **Charging station** → `Hub name`, `Charging capacity` (kW), `Covered status`,
  plus vehicles inside / recommended-for.

Markers are bound to the **real coordinates from the API** — `vehicle.lat/lng` and
`hub.lat/lng` — nothing is hardcoded in the frontend.

## Running the tests

The suite lives at `src/lib/mapMarkers.test.ts` and covers tone mapping, distinct
vehicle-vs-station marker markup, legend entries, popup content and HTML escaping.

```bash
cd condense-hackathon/frontend
npm install     # installs vitest + existing deps
npm test        # runs vitest
```

> **Note:** this sandbox has no Node.js runtime installed, so the suite could not
> be executed here. Install Node.js (or use the project's container) and run the
> commands above to validate.
