import { describe, expect, it } from "vitest";
import type { Hub, Vehicle } from "../types";
import {
    escapeHtml,
    hubGeofenceRadiusMeters,
    hubMarkerHtml,
    hubMarkerTone,
    hubPopupHtml,
    isChargingVehicle,
    isCriticalVehicle,
    isHighRiskVehicle,
    legendEntries,
    vehicleMarkerHtml,
    vehicleMarkerTone,
    vehiclePopupHtml,
} from "./mapMarkers";
import { getVehicleOperationalState, riskLevel, riskLevelLabel } from "../components/ui";

/** Minimal vehicle fixture — only the fields the marker helpers read. */
function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
    return {
        vehicle_id: "EV-001",
        vehicle_type: "car",
        lat: 12.935,
        lng: 77.69,
        speed_kmph: 40,
        soc_pct: 72.4,
        oem_range_km: 300,
        true_range_km: 218.6,
        adjusted_wh_per_km: 150,
        range_loss_total_km: 81.4,
        range_loss_load_km: 20,
        range_loss_weather_km: 20,
        range_loss_terrain_km: 20,
        range_loss_thermal_km: 21.4,
        remaining_route_km: 30,
        range_deficit_km: 0,
        pack_temp_c: 34,
        cell_delta_mv: 12,
        risk_score: 10,
        charging_state: "discharging",
        weather_condition: "clear",
        current_hub_id: null,
        recommended_hub: null,
        ...overrides,
    };
}

/** Minimal hub fixture. */
function makeHub(overrides: Partial<Hub> = {}): Hub {
    return {
        id: "HUB-WFD",
        name: "Whitefield Fast Hub",
        lat: 12.9698,
        lng: 77.75,
        covered: true,
        max_kw: 60,
        vehicles_inside: ["EV-001", "EV-002"],
        recommended_for: 3,
        ...overrides,
    };
}

describe("vehicleMarkerTone", () => {
    it("returns 'normal' for a healthy vehicle (blue marker)", () => {
        expect(vehicleMarkerTone(makeVehicle({ risk_score: 10, pack_temp_c: 34 }))).toBe("normal");
    });

    it("returns 'high' for a high-risk vehicle (red marker)", () => {
        expect(vehicleMarkerTone(makeVehicle({ risk_score: 40, pack_temp_c: 46 }))).toBe("high");
    });

    it("returns 'critical' when risk score crosses the critical threshold", () => {
        expect(vehicleMarkerTone(makeVehicle({ risk_score: 75, pack_temp_c: 30 }))).toBe("critical");
    });

    it("returns 'critical' when pack temperature crosses the critical threshold", () => {
        expect(vehicleMarkerTone(makeVehicle({ risk_score: 5, pack_temp_c: 50 }))).toBe("critical");
    });
});

describe("vehicle risk labels and operational state", () => {
    it("labels thermal risk without misclassifying the risk score as critical", () => {
        const vehicle = makeVehicle({ risk_score: 35, pack_temp_c: 50 });
        expect(riskLevel(vehicle)).toBe("thermal");
        expect(riskLevelLabel(riskLevel(vehicle))).toBe("Thermal Alert");
        expect(vehiclePopupHtml(vehicle)).not.toContain("Critical risk");
    });

    it("uses the critical label only when the risk score reaches the threshold", () => {
        const vehicle = makeVehicle({ risk_score: 60, pack_temp_c: 50 });
        expect(riskLevel(vehicle)).toBe("critical");
        expect(riskLevelLabel(riskLevel(vehicle))).toBe("Critical risk");
    });

    it("distinguishes charging, resting, stopped, and moving states", () => {
        expect(getVehicleOperationalState(makeVehicle({ charging_state: "CHARGING", speed_kmph: 0 }))).toBe("charging");
        expect(getVehicleOperationalState(makeVehicle({ speed_kmph: 0, remaining_route_km: 0.1 }))).toBe("resting");
        expect(getVehicleOperationalState(makeVehicle({ speed_kmph: 0, remaining_route_km: 12, trip_status: "ARRIVED" }))).toBe("resting");
        expect(getVehicleOperationalState(makeVehicle({ speed_kmph: 0, remaining_route_km: 12 }))).toBe("stopped");
        expect(getVehicleOperationalState(makeVehicle({ speed_kmph: 20 }))).toBe("moving");
    });
});

describe("isHighRiskVehicle / isCriticalVehicle", () => {
    it("flags high and critical vehicles but not normal ones", () => {
        expect(isHighRiskVehicle(makeVehicle({ risk_score: 10 }))).toBe(false);
        expect(isHighRiskVehicle(makeVehicle({ risk_score: 40 }))).toBe(true);
        expect(isHighRiskVehicle(makeVehicle({ risk_score: 90 }))).toBe(true);
    });

    it("flags only critical vehicles as critical", () => {
        expect(isCriticalVehicle(makeVehicle({ risk_score: 40 }))).toBe(false);
        expect(isCriticalVehicle(makeVehicle({ risk_score: 90 }))).toBe(true);
    });
});

describe("hubMarkerTone", () => {
    it("maps covered hubs to the 'covered' tone", () => {
        expect(hubMarkerTone(makeHub({ covered: true }))).toBe("covered");
    });

    it("maps uncovered hubs to the 'uncovered' tone", () => {
        expect(hubMarkerTone(makeHub({ covered: false }))).toBe("uncovered");
    });
});

describe("vehicleMarkerHtml", () => {
    it("renders a car marker with the normal tone for a healthy EV", () => {
        const html = vehicleMarkerHtml(makeVehicle({ risk_score: 10 }));
        expect(html).toContain("ev-vehicle-marker");
        expect(html).toContain("tone-normal");
        expect(html).toContain("ev-car-body");
    });

    it("renders a red (critical) car marker for a critical EV", () => {
        const html = vehicleMarkerHtml(makeVehicle({ risk_score: 95 }));
        expect(html).toContain("tone-critical");
        expect(html).toContain("ev-car-body");
    });

    it("adds the selected class when selected", () => {
        expect(vehicleMarkerHtml(makeVehicle(), true)).toContain("selected");
    });

    it("never emits the charging-station marker markup", () => {
        const html = vehicleMarkerHtml(makeVehicle());
        expect(html).not.toContain("ev-hub-marker");
        expect(html).not.toContain("ev-bolt");
    });

    it("escapes the vehicle id in the aria-label", () => {
        const html = vehicleMarkerHtml(makeVehicle({ vehicle_id: "<script>" }));
        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;script&gt;");
    });

    it("omits the charging pill for a discharging vehicle", () => {
        const html = vehicleMarkerHtml(makeVehicle({ charging_state: "discharging" }));
        expect(html).not.toContain("ev-charge-pill");
        expect(html).not.toContain("charging");
    });

    it("adds a floating charging pill when the vehicle is charging", () => {
        const html = vehicleMarkerHtml(makeVehicle({ charging_state: "charging" }));
        expect(html).toContain("ev-charge-pill");
        expect(html).toContain("ev-charge-bolt");
        expect(html).toContain("⚡");
        expect(html).toContain("CHG");
        expect(html).toContain("charging");
    });

    it("renders the charging pill alongside the selected state", () => {
        const html = vehicleMarkerHtml(makeVehicle({ charging_state: "charging" }), true);
        expect(html).toContain("selected");
        expect(html).toContain("ev-charge-pill");
    });

    it("never uses yellow/amber/gold accents for the charging pill", () => {
        const html = vehicleMarkerHtml(makeVehicle({ charging_state: "charging" }));
        expect(html.toLowerCase()).not.toMatch(/#(f59e0b|eab308|facc15|fbbf24|fcd34d|d97706|b45309)/);
    });
});

describe("isChargingVehicle", () => {
    it("is true only for the 'charging' state", () => {
        expect(isChargingVehicle({ charging_state: "charging" })).toBe(true);
        expect(isChargingVehicle({ charging_state: "discharging" })).toBe(false);
        expect(isChargingVehicle({ charging_state: "idle" })).toBe(false);
    });

    it("ignores surrounding whitespace and casing", () => {
        expect(isChargingVehicle({ charging_state: "  Charging  " })).toBe(true);
        expect(isChargingVehicle({ charging_state: "CHARGING" })).toBe(true);
    });
});

describe("hubMarkerHtml", () => {
    it("renders a green charging-station pin with a lightning bolt", () => {
        const html = hubMarkerHtml(makeHub());
        expect(html).toContain("ev-hub-marker");
        expect(html).toContain("covered");
        expect(html).toContain("ev-bolt");
    });

    it("marks uncovered hubs with the uncovered tone", () => {
        expect(hubMarkerHtml(makeHub({ covered: false }))).toContain("uncovered");
    });

    it("never emits the car marker markup", () => {
        const html = hubMarkerHtml(makeHub());
        expect(html).not.toContain("ev-vehicle-marker");
        expect(html).not.toContain("ev-car-body");
    });
});

describe("vehiclePopupHtml", () => {
    it("shows vehicle id, SoC, true range and risk", () => {
        const html = vehiclePopupHtml(
            makeVehicle({ vehicle_id: "EV-42", soc_pct: 58.2, true_range_km: 141.7, risk_score: 72, pack_temp_c: 30 }),
        );
        expect(html).toContain("EV-42");
        expect(html).toContain("Vehicle ID");
        expect(html).toContain("SoC");
        expect(html).toContain("True range");
        expect(html).toContain("141.7 km");
        expect(html).toContain("Risk");
        expect(html).toContain("Critical risk");
    });

    it("includes the tone class matching the vehicle risk", () => {
        expect(vehiclePopupHtml(makeVehicle({ risk_score: 10 }))).toContain("tone-normal");
    });
});

describe("hubPopupHtml", () => {
    it("shows hub name, charging capacity and covered status", () => {
        const html = hubPopupHtml(makeHub({ name: "ORR Bellandur Depot", max_kw: 60, covered: false }));
        expect(html).toContain("ORR Bellandur Depot");
        expect(html).toContain("Hub name");
        expect(html).toContain("Charging capacity");
        expect(html).toContain("60 kW");
        expect(html).toContain("Not covered");
    });

    it("reports covered hubs as covered", () => {
        expect(hubPopupHtml(makeHub({ covered: true }))).toContain("Covered");
    });
});

describe("legendEntries", () => {
    it("lists separate entries for vehicle tones and charging stations", () => {
        const entries = legendEntries();
        const keys = entries.map((entry) => entry.key);
        expect(keys).toContain("vehicle-normal");
        expect(keys).toContain("vehicle-high");
        expect(keys).toContain("vehicle-critical");
        expect(keys).toContain("hub-covered");
        expect(keys).toContain("hub-uncovered");
    });

    it("uses car swatches for vehicles and hub swatches for stations", () => {
        const entries = legendEntries();
        const normal = entries.find((entry) => entry.key === "vehicle-normal");
        const hub = entries.find((entry) => entry.key === "hub-covered");
        expect(normal?.swatch).toContain("legend-car");
        expect(hub?.swatch).toContain("legend-hub");
    });
});

describe("hubGeofenceRadiusMeters", () => {
    it("returns the fixed 500 m hub geofence radius", () => {
        expect(hubGeofenceRadiusMeters()).toBe(500);
    });
});

describe("escapeHtml", () => {
    it("escapes html-sensitive characters", () => {
        expect(escapeHtml("<a href=\"x\">&'</a>")).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
    });

    it("leaves plain text untouched", () => {
        expect(escapeHtml("Whitefield Fast Hub")).toBe("Whitefield Fast Hub");
    });
});
