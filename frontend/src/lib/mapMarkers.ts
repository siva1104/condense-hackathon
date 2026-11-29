import type { Hub, Vehicle } from "../types";
import { formatNumber, riskLevel, riskLevelLabel, type RiskLevel } from "../components/ui";

export type VehicleMarkerTone = "normal" | "high" | "critical";
export type HubMarkerTone = "covered" | "uncovered";

/** Minimal surface of a Leaflet map needed to re-measure after a container resize. */
export type ResizableMap = {
    invalidateSize: (options?: { animate?: boolean }) => unknown;
};

/** Minimal surface of a ResizeObserver, so the wiring can be unit-tested without a DOM. */
export type ResizeObserverLike = {
    observe: (target: Element) => void;
    disconnect: () => void;
};

export type ResizeObserverFactory = (callback: () => void) => ResizeObserverLike;

export type ObserveMapResizeOptions = {
    /** Factory that builds the observer; defaults to the global ResizeObserver. */
    createObserver?: ResizeObserverFactory;
    /** Schedules the initial mount sync; defaults to requestAnimationFrame. */
    scheduleFrame?: (callback: () => void) => number;
    /** Cancels a scheduled frame; defaults to cancelAnimationFrame. */
    cancelFrame?: (handle: number) => void;
};

/**
 * Keeps Leaflet's internal size in sync with its container: calls
 * `map.invalidateSize({ animate: false })` once on mount (next frame) and again
 * whenever the observed element resizes. Returns a teardown that cancels the
 * pending frame and disconnects the observer.
 *
 * The map card grows to fill its grid cell, so without this the tiles would leave
 * blank strips along the bottom/right edge after layout changes.
 */
export function observeMapResize(
    target: Element,
    getMap: () => ResizableMap | null | undefined,
    options: ObserveMapResizeOptions = {},
): () => void {
    const createObserver = options.createObserver
        ?? ((callback: () => void) => new ResizeObserver(callback) as unknown as ResizeObserverLike);
    const scheduleFrame = options.scheduleFrame
        ?? ((callback: () => void) => requestAnimationFrame(callback));
    const cancelFrame = options.cancelFrame
        ?? ((handle: number) => cancelAnimationFrame(handle));

    const syncSize = () => {
        getMap()?.invalidateSize({ animate: false });
    };

    const frame = scheduleFrame(syncSize);
    const observer = createObserver(syncSize);
    observer.observe(target);

    return () => {
        cancelFrame(frame);
        observer.disconnect();
    };
}

export function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
    })[character] ?? character);
}

/** Maps a vehicle to the marker tone used on the map: normal (blue) vs risky (red shades). */
export function vehicleMarkerTone(vehicle: { risk_score: number; pack_temp_c: number }): VehicleMarkerTone {
    const level: RiskLevel = riskLevel(vehicle);
    if (level === "normal") return "normal";
    if (level === "high") return "high";
    return "critical";
}

/** Any vehicle flagged high-risk or critical is drawn with a red car marker. */
export function isHighRiskVehicle(vehicle: { risk_score: number; pack_temp_c: number }): boolean {
    return vehicleMarkerTone(vehicle) !== "normal";
}

export function isCriticalVehicle(vehicle: { risk_score: number; pack_temp_c: number }): boolean {
    return riskLevel(vehicle) === "critical";
}

/** Hubs render as green charging-station pins; covered hubs use the primary green. */
export function hubMarkerTone(hub: Pick<Hub, "covered">): HubMarkerTone {
    return hub.covered ? "covered" : "uncovered";
}

/**
 * Car silhouette marker for EVs. Distinct in shape (car) and colour (blue/red)
 * from the charging-station pin so the two families never look alike.
 */
/** True when the vehicle is actively charging — drives the floating indicator. */
export function isChargingVehicle(vehicle: Pick<Vehicle, "charging_state">): boolean {
    return vehicle.charging_state.trim().toLowerCase() === "charging";
}

export function vehicleMarkerHtml(vehicle: Vehicle, selected = false): string {
    const tone = vehicleMarkerTone(vehicle);
    const classes = ["ev-vehicle-marker", `tone-${tone}`];
    if (selected) classes.push("selected");
    const charging = isChargingVehicle(vehicle);
    if (charging) classes.push("charging");
    const label = `${vehicle.vehicle_id} · ${riskLevelLabel(riskLevel(vehicle))}`
        + (charging ? " · charging" : "");
    // The floating charging pill is absolutely positioned inside this wrapper so it
    // never contributes to the icon box — the car circle stays anchored on the exact
    // road/hub coordinate and clicks land on the marker, not the label.
    const chargingPill = charging
        ? '<span class="ev-charge-pill" aria-hidden="true">'
        + '<span class="ev-charge-bolt">⚡</span><span class="ev-charge-text">CHG</span>'
        + "</span>"
        : "";
    return `<span class="${classes.join(" ")}" role="img" aria-label="${escapeHtml(label)}">`
        + '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">'
        + '<path class="ev-car-body" d="M4.6 14.2 5.7 9.6a2 2 0 0 1 1.94-1.52h8.72A2 2 0 0 1 18.3 9.6l1.1 4.6v3.5a.9.9 0 0 1-.9.9h-1.4a.9.9 0 0 1-.9-.9v-.7H7.8v.7a.9.9 0 0 1-.9.9H5.5a.9.9 0 0 1-.9-.9z"/>'
        + '<path class="ev-car-glass" d="M7.6 12.4l.62-2.6a.9.9 0 0 1 .88-.7h5.8a.9.9 0 0 1 .88.7l.62 2.6z"/>'
        + '<circle class="ev-car-wheel" cx="8.3" cy="17.6" r="1.25"/>'
        + '<circle class="ev-car-wheel" cx="15.7" cy="17.6" r="1.25"/>'
        + "</svg>"
        + chargingPill
        + "</span>";
}

/**
 * Charging-station pin for hubs: a circular green badge with a lightning bolt,
 * visually unrelated to the car markers.
 */
export function hubMarkerHtml(hub: Hub, selected = false): string {
    const tone = hubMarkerTone(hub);
    const classes = ["ev-hub-marker", tone];
    if (selected) classes.push("selected");
    const label = `${hub.name} charging station · ${hub.covered ? "covered" : "not covered"}`;
    return `<span class="${classes.join(" ")}" role="img" aria-label="${escapeHtml(label)}">`
        + '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">'
        + '<path class="ev-bolt" d="M13.4 2.4 6.6 13.1h4.2l-1.2 8.5 6.9-10.8h-4.2z"/>'
        + "</svg>"
        + '<i class="ev-hub-stem" aria-hidden="true"></i>'
        + "</span>";
}

export function hubGeofenceRadiusMeters(): number {
    return 500;
}

export function vehiclePopupHtml(vehicle: Vehicle): string {
    const level = riskLevel(vehicle);
    const rows = [
        ["Vehicle ID", escapeHtml(vehicle.vehicle_id)],
        ["SoC", `${formatNumber(vehicle.soc_pct)}%`],
        ["True range", `${formatNumber(vehicle.true_range_km, 1)} km`],
        ["Risk", `${formatNumber(vehicle.risk_score)} · ${escapeHtml(riskLevelLabel(level))}`],
        ["Charging", escapeHtml(vehicle.charging_state)],
    ];
    return `<div class="map-popup map-popup-vehicle tone-${vehicleMarkerTone(vehicle)}">`
        + `<div class="map-popup-head"><span class="map-popup-icon vehicle">EV</span><strong>${escapeHtml(vehicle.vehicle_id)}</strong></div>`
        + `<span class="map-popup-badge ${level}">${escapeHtml(riskLevelLabel(level))}</span>`
        + '<dl class="map-popup-rows">'
        + rows.map(([term, value]) => `<div><dt>${term}</dt><dd class="tabular">${value}</dd></div>`).join("")
        + "</dl></div>";
}

/** Charging-station click popup: hub name, charging capacity and covered status. */
export function hubPopupHtml(hub: Hub): string {
    const rows = [
        ["Hub name", escapeHtml(hub.name)],
        ["Charging capacity", `${formatNumber(hub.max_kw)} kW`],
        ["Covered status", hub.covered ? "Covered" : "Not covered"],
        ["Vehicles inside", formatNumber(hub.vehicles_inside.length)],
        ["Recommended for", formatNumber(hub.recommended_for)],
    ];
    return '<div class="map-popup map-popup-hub">'
        + `<div class="map-popup-head"><span class="map-popup-icon hub">CHG</span><strong>${escapeHtml(hub.name)}</strong></div>`
        + `<span class="map-popup-badge ${hubMarkerTone(hub)}">${hub.covered ? "Covered" : "Not covered"}</span>`
        + '<dl class="map-popup-rows">'
        + rows.map(([term, value]) => `<div><dt>${term}</dt><dd class="tabular">${escapeHtml(String(value))}</dd></div>`).join("")
        + "</dl></div>";
}

export type LegendEntry = {
    key: string;
    label: string;
    swatch: string;
};

/** Legend entries rendered inside the map, driven by the same tone helpers as the markers. */
export function legendEntries(): LegendEntry[] {
    return [
        { key: "vehicle-normal", label: "EV vehicle · normal (blue)", swatch: "legend-car normal" },
        { key: "vehicle-high", label: "EV vehicle · high risk (red)", swatch: "legend-car high" },
        { key: "vehicle-critical", label: "EV vehicle · critical (dark red)", swatch: "legend-car critical" },
        { key: "hub-covered", label: "Charging station · green (covered)", swatch: "legend-hub covered" },
        { key: "hub-uncovered", label: "Charging station · green (not covered)", swatch: "legend-hub uncovered" },
        { key: "geofence", label: "Hub geofence (500 m)", swatch: "legend-geofence" },
    ];
}
