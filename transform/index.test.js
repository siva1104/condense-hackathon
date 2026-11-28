"use strict";

/**
 * Unit tests for the EV range/margin transform logic.
 *
 * These exercise the pure functions exported by index.js and focus on the
 * Option B fix: the alert previously named RANGE_DEFICIT_CRITICAL fired even
 * when the (clamped) range_deficit_km was 0. It is now RANGE_MARGIN_LOW and
 * reports honest, buffer-based figures.
 *
 * No Kafka / network / env access is required: processTelemetry is pure aside
 * from a module-level per-vehicle state Map, which is cleared between tests.
 */

const {
    processTelemetry,
    validateRaw,
    haversineKm,
    recommendHub,
    vehicleState,
    RANGE_MARGIN_FACTOR,
} = require("./index");

/** Build a valid raw telemetry event with sensible defaults. */
function baseEvent(overrides = {}) {
    return {
        vehicle_id: "V-TEST-1",
        lat: 12.9698,
        lng: 77.75,
        timestamp: new Date().toISOString(),
        soc_pct: 50,
        battery_capacity_kwh: 40,
        base_wh_per_km: 150,
        remaining_route_km: 10,
        payload_kg: 0,
        max_payload_kg: 1000,
        weather_condition: "CLEAR",
        road_grade_pct: 0,
        surface_type: "SMOOTH",
        pack_temp_c: 30,
        max_cell_v: 4.2,
        min_cell_v: 4.2,
        charging_state: "DISCHARGING",
        ...overrides,
    };
}

beforeEach(() => {
    vehicleState.clear();
});

describe("validateRaw", () => {
    test("accepts a well-formed event (happy path)", () => {
        expect(validateRaw(baseEvent())).toEqual([]);
    });

    test("flags every missing required field", () => {
        const missing = validateRaw({ vehicle_id: "V1" });
        expect(missing).toEqual(
            expect.arrayContaining([
                "lat",
                "lng",
                "timestamp",
                "soc_pct",
                "battery_capacity_kwh",
                "base_wh_per_km",
            ])
        );
    });

    test("rejects non-object / null payloads", () => {
        expect(validateRaw(null)).toEqual(["payload is not an object"]);
        expect(validateRaw("nope")).toEqual(["payload is not an object"]);
    });

    test("rejects non-finite numeric fields", () => {
        const missing = validateRaw(baseEvent({ soc_pct: NaN, lat: "12.9" }));
        expect(missing).toContain("soc_pct");
        expect(missing).toContain("lat");
    });

    test("flags missing remaining_route_km (required for range math)", () => {
        const { remaining_route_km, ...withoutRoute } = baseEvent();
        expect(validateRaw(withoutRoute)).toContain("remaining_route_km");
    });

    test("flags non-finite / non-numeric remaining_route_km", () => {
        expect(validateRaw(baseEvent({ remaining_route_km: NaN }))).toContain("remaining_route_km");
        expect(validateRaw(baseEvent({ remaining_route_km: "120" }))).toContain("remaining_route_km");
        expect(validateRaw(baseEvent({ remaining_route_km: null }))).toContain("remaining_route_km");
        expect(validateRaw(baseEvent({ remaining_route_km: undefined }))).toContain("remaining_route_km");
    });
});

describe("processTelemetry — Option B: RANGE_MARGIN_LOW", () => {
    test("fires RANGE_MARGIN_LOW (HIGH, not CRITICAL) when range is below the buffer but the trip is still reachable", () => {
        // Reproduce the reported case shape: true range just under the route,
        // so range_deficit_km clamps to 0 but the 15% buffer is not met.
        // 50% SoC * 40kWh = 20kWh usable; /150 Wh/km = 133.33 km true range.
        // Set remaining_route_km so true range sits between route and route*1.15.
        const ev = baseEvent({ remaining_route_km: 120 });
        const { alerts, enriched } = processTelemetry(ev);

        // 133.33 >= 120 (reachable) but 133.33 < 138 (120 * 1.15) => margin low.
        expect(enriched.range_deficit_km).toBe(0);

        const alert = alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW");
        expect(alert).toBeDefined();
        expect(alert.severity).toBe("HIGH");
        // No CRITICAL when there is no real deficit.
        expect(alert.range_deficit_km).toBe(0);
        // Signed margin is positive (vehicle can finish) ...
        expect(alert.range_margin_km).toBeGreaterThan(0);
        // ... but the buffer shortfall is positive (below the 15% margin).
        expect(alert.range_margin_shortfall_km).toBeGreaterThan(0);
        expect(alert.required_range_km).toBeCloseTo(120 * RANGE_MARGIN_FACTOR, 2);
    });

    test("escalates RANGE_MARGIN_LOW to CRITICAL when there is a real deficit", () => {
        // remaining_route_km larger than true range => real deficit.
        const ev = baseEvent({ remaining_route_km: 200 });
        const { alerts, enriched } = processTelemetry(ev);

        expect(enriched.range_deficit_km).toBeGreaterThan(0);
        expect(enriched.range_margin_km).toBeLessThan(0);

        const alert = alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW");
        expect(alert).toBeDefined();
        expect(alert.severity).toBe("CRITICAL");
        expect(alert.range_deficit_km).toBeGreaterThan(0);
    });

    test("does NOT fire RANGE_MARGIN_LOW when the vehicle has a comfortable margin", () => {
        // true range ~133 km vs route 50 km => well above 57.5 buffer.
        const ev = baseEvent({ remaining_route_km: 50 });
        const { alerts, enriched } = processTelemetry(ev);

        expect(alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW")).toBeUndefined();
        expect(enriched.range_margin_km).toBeGreaterThan(0);
        expect(enriched.range_margin_shortfall_km).toBe(0);
    });

    test("never emits the legacy RANGE_DEFICIT_CRITICAL alert type", () => {
        const ev = baseEvent({ remaining_route_km: 200 });
        const { alerts } = processTelemetry(ev);
        expect(alerts.find((a) => a.alert_type === "RANGE_DEFICIT_CRITICAL")).toBeUndefined();
    });

    test("enriched payload always carries range_margin_km and range_margin_shortfall_km", () => {
        const { enriched } = processTelemetry(baseEvent());
        expect(typeof enriched.range_margin_km).toBe("number");
        expect(typeof enriched.range_margin_shortfall_km).toBe("number");
    });

    test("applies the alert cooldown: a second identical event does not re-fire", () => {
        const ev = baseEvent({ remaining_route_km: 120 });
        const first = processTelemetry(ev);
        const second = processTelemetry(ev);

        expect(first.alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW")).toBeDefined();
        expect(second.alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW")).toBeUndefined();
    });

    test("boundary: does NOT fire when true range exactly equals 1.15 x remaining route", () => {
        // Derive the unrounded true range, then set the route so R * 1.15 == trueRange.
        const baseline = processTelemetry(baseEvent({ remaining_route_km: 1 })).enriched;
        const trueRange = baseline.oem_range_km; // no penalties on the base event
        const route = trueRange / RANGE_MARGIN_FACTOR; // so route * 1.15 == trueRange

        const { alerts, enriched } = processTelemetry(baseEvent({ remaining_route_km: route }));

        // Strict `<` in the trigger means the exact boundary must not fire.
        expect(alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW")).toBeUndefined();
        // No real deficit, and the margin exactly meets the buffer.
        expect(enriched.range_deficit_km).toBe(0);
        expect(enriched.range_margin_shortfall_km).toBe(0);
    });

    test("boundary: true range exactly equals remaining route => deficit 0, fires as HIGH", () => {
        // Derive the unrounded true range, then set the route equal to it.
        const baseline = processTelemetry(baseEvent({ remaining_route_km: 1 })).enriched;
        const trueRange = baseline.oem_range_km;
        const route = trueRange; // trueRange == remaining route exactly

        const { alerts, enriched } = processTelemetry(baseEvent({ remaining_route_km: route }));

        // Exactly on the edge: deficit clamps to 0 (reachable) ...
        expect(enriched.range_deficit_km).toBe(0);
        expect(enriched.range_margin_km).toBe(0);
        // ... but true range is below the 15% buffer, so it fires as HIGH, not CRITICAL.
        const alert = alerts.find((a) => a.alert_type === "RANGE_MARGIN_LOW");
        expect(alert).toBeDefined();
        expect(alert.severity).toBe("HIGH");
        expect(alert.range_deficit_km).toBe(0);
    });
});

describe("processTelemetry — physics & enrichment", () => {
    test("computes OEM range from usable energy and base consumption", () => {
        // 50% of 40kWh = 20kWh = 20000 Wh / 150 Wh/km = 133.33 km
        const { enriched } = processTelemetry(baseEvent());
        expect(enriched.oem_range_km).toBeCloseTo(133.33, 1);
    });

    test("true range shrinks under heavy rain vs clear weather", () => {
        const clear = processTelemetry(baseEvent({ vehicle_id: "V-CLEAR" }));
        vehicleState.clear();
        const rain = processTelemetry(baseEvent({ vehicle_id: "V-RAIN", weather_condition: "HEAVY_RAIN" }));

        expect(rain.enriched.true_range_km).toBeLessThan(clear.enriched.true_range_km);
        expect(rain.enriched.range_loss_weather_km).toBeGreaterThan(0);
    });

    test("risk score is bounded to 0..100", () => {
        const { enriched } = processTelemetry(
            baseEvent({ remaining_route_km: 500, pack_temp_c: 60, max_cell_v: 4.4, min_cell_v: 4.0 })
        );
        expect(enriched.risk_score).toBeGreaterThanOrEqual(0);
        expect(enriched.risk_score).toBeLessThanOrEqual(100);
    });
});

describe("processTelemetry — thermal persistence", () => {
    test("sustained overheat emits THERMAL_RUNAWAY_RISK after persistence window", () => {
        const ev = baseEvent({ pack_temp_c: 50 });
        const state = vehicleState;

        // First event starts the overheat clock but does not fire yet.
        const first = processTelemetry(ev);
        expect(first.alerts.find((a) => a.alert_type === "THERMAL_RUNAWAY_RISK")).toBeUndefined();

        // Simulate the persistence window having elapsed by rewinding overheatSince.
        const vState = state.get(ev.vehicle_id);
        vState.overheatSince = Date.now() - 20000;

        const second = processTelemetry(ev);
        expect(second.alerts.find((a) => a.alert_type === "THERMAL_RUNAWAY_RISK")).toBeDefined();
    });
});

describe("invalid telemetry is rejected safely", () => {
    test("an event missing remaining_route_km is rejected before processing", () => {
        const { remaining_route_km, ...invalid } = baseEvent();
        const missing = validateRaw(invalid);
        expect(missing).toContain("remaining_route_km");
        // The Kafka handler skips any event whose validateRaw() result is non-empty.
        expect(missing.length).toBeGreaterThan(0);
    });

    test("a NaN remaining_route_km is rejected before processing", () => {
        const missing = validateRaw(baseEvent({ remaining_route_km: NaN }));
        expect(missing).toContain("remaining_route_km");
    });

    test("an event missing core coordinates/energy fields is rejected", () => {
        const invalid = { vehicle_id: "V-BAD", timestamp: new Date().toISOString() };
        const missing = validateRaw(invalid);
        expect(missing.length).toBeGreaterThan(0);
        expect(missing).toEqual(
            expect.arrayContaining([
                "lat",
                "lng",
                "soc_pct",
                "battery_capacity_kwh",
                "base_wh_per_km",
                "remaining_route_km",
            ])
        );
    });

    test("null and non-object payloads are rejected", () => {
        expect(validateRaw(null).length).toBeGreaterThan(0);
        expect(validateRaw(undefined).length).toBeGreaterThan(0);
        expect(validateRaw(42).length).toBeGreaterThan(0);
    });
});

describe("haversineKm / recommendHub", () => {
    test("haversineKm returns 0 for identical points", () => {
        expect(haversineKm(12.9, 77.6, 12.9, 77.6)).toBeCloseTo(0, 5);
    });

    test("recommendHub returns null without valid coordinates", () => {
        expect(recommendHub(baseEvent({ lat: undefined }))).toBeNull();
    });

    test("recommendHub prefers covered hubs in heavy rain", () => {
        // Position near the uncovered ORR hub; in heavy rain a covered hub
        // should win despite the distance penalty.
        const hub = recommendHub(
            baseEvent({ lat: 12.9279, lng: 77.6762, weather_condition: "HEAVY_RAIN", pack_temp_c: 30 })
        );
        expect(hub).not.toBeNull();
        expect(hub.covered).toBe(true);
    });
});
