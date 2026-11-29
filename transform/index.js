const { Kafka, Partitioners } = require("kafkajs");

const INPUT_TOPIC = process.env.INPUT_TOPIC || "the-outlier_raw-ev-telemetry";
const OUTPUT_RANGE_TOPIC = process.env.OUTPUT_RANGE_TOPIC || "the-outlier_range-intelligence";
const OUTPUT_GEOFENCE_TOPIC = process.env.OUTPUT_GEOFENCE_TOPIC || "the-outlier_hub-geofence-events";
const OUTPUT_ALERTS_TOPIC = process.env.OUTPUT_ALERTS_TOPIC || "the-outlier_dispatch-alerts";
const EMIT_ALERTS = (process.env.EMIT_ALERTS || "true").toLowerCase() === "true";

const CHARGING_HUBS = [
    { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698913, lng: 77.7495283, covered: true, max_kw: 60 },
    { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9354854, lng: 77.6243304, covered: true, max_kw: 30 },
    { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.927616, lng: 77.6763605, covered: false, max_kw: 60 },
    { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.845743, lng: 77.6595703, covered: true, max_kw: 15 },
];

const HUB_RADIUS_KM = 0.5;
const LATE_ARRIVAL_MS = 30000;
const THERMAL_PERSIST_MS = 15000;
const ALERT_COOLDOWN_MS = 30000;
const DIAG_SAMPLE_LIMIT = 3;

// Safety margin required on top of the remaining route before we consider the
// vehicle "comfortable". The alert below fires when true_range_km is under
// remaining_route_km * RANGE_MARGIN_FACTOR (i.e. less than a 15% buffer).
const RANGE_MARGIN_FACTOR = 1.15;

// Per-vehicle stateful memory
const vehicleState = new Map();

// Diagnostic counter: proves whether enrichment actually runs on real payloads.
let diagLogged = 0;

function isFiniteNumber(v) {
    return typeof v === "number" && Number.isFinite(v);
}

/**
 * Validates a decoded raw telemetry event before enrichment.
 * Returns an array of missing/invalid field names (empty array === valid).
 */
function validateRaw(raw) {
    if (!raw || typeof raw !== "object") return ["payload is not an object"];
    const missing = [];
    if (!raw.vehicle_id) missing.push("vehicle_id");
    if (!isFiniteNumber(raw.lat)) missing.push("lat");
    if (!isFiniteNumber(raw.lng)) missing.push("lng");
    if (!raw.timestamp) missing.push("timestamp");
    if (!isFiniteNumber(raw.soc_pct)) missing.push("soc_pct");
    if (!isFiniteNumber(raw.battery_capacity_kwh)) missing.push("battery_capacity_kwh");
    if (!isFiniteNumber(raw.base_wh_per_km)) missing.push("base_wh_per_km");
    // Required for the range-margin/deficit calculation; without it the derived
    // fields would be NaN, so reject the event instead of emitting bad numbers.
    if (!isFiniteNumber(raw.remaining_route_km)) missing.push("remaining_route_km");
    return missing;
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function recommendHub(ev) {
    // Guard: without valid coordinates no hub can be scored. Return null and let
    // callers degrade gracefully instead of throwing on `null.hub_name`.
    if (!isFiniteNumber(ev.lat) || !isFiniteNumber(ev.lng)) return null;

    let best = null;
    let bestScore = Infinity;

    for (const hub of CHARGING_HUBS) {
        const distKm = haversineKm(ev.lat, ev.lng, hub.lat, hub.lng);
        let penalty = distKm * 10;

        // Prefer covered hubs during heavy rain
        if (ev.weather_condition === "HEAVY_RAIN" && !hub.covered) penalty += 60;
        // Avoid high-kW fast charging when battery pack is hot
        if (ev.pack_temp_c > 45 && hub.max_kw >= 50) penalty += 80;
        if (ev.pack_temp_c > 45 && hub.max_kw <= 30) penalty -= 15;

        if (penalty < bestScore) {
            bestScore = penalty;
            best = {
                hub_id: hub.id,
                hub_name: hub.name,
                distance_km: Number(distKm.toFixed(2)),
                covered: hub.covered,
                max_kw: hub.max_kw,
                reason:
                    ev.pack_temp_c > 45
                        ? "Thermal-safe moderate charging"
                        : ev.weather_condition === "HEAVY_RAIN"
                            ? "Weather-protected covered bay"
                            : "Nearest available hub",
            };
        }
    }
    return best;
}

function hubName(hub) {
    return hub && hub.hub_name ? hub.hub_name : "an available hub";
}

function getState(vehicleId) {
    if (!vehicleState.has(vehicleId)) {
        vehicleState.set(vehicleId, {
            currentHubId: null,
            overheatSince: null,
            lastAlertAt: {},
        });
    }
    return vehicleState.get(vehicleId);
}

function canEmitAlert(state, alertType, nowMs) {
    const prev = state.lastAlertAt[alertType] || 0;
    if (nowMs - prev < ALERT_COOLDOWN_MS) return false;
    state.lastAlertAt[alertType] = nowMs;
    return true;
}

function processTelemetry(ev) {
    const nowMs = Date.now();
    const eventMs = Date.parse(ev.timestamp) || nowMs;
    const isLateArrival = nowMs - eventMs > LATE_ARRIVAL_MS;
    const state = getState(ev.vehicle_id);

    // 1. Physics & Range Loss Calculation
    const usableWh = (ev.soc_pct / 100) * ev.battery_capacity_kwh * 1000;
    const oemRangeKm = usableWh / ev.base_wh_per_km;

    const loadFactor = 0.25 * (ev.payload_kg / Math.max(1, ev.max_payload_kg));
    const weatherFactor =
        ev.weather_condition === "HEAVY_RAIN"
            ? 0.18
            : ev.weather_condition === "EXTREME_SUN"
                ? 0.14
                : 0;
    const gradeFactor = Math.max(0, ev.road_grade_pct || 0) * 0.06;
    const surfaceFactor =
        ev.surface_type === "ROUGH_ROAD" ? 0.12 : ev.surface_type === "WET_ASPHALT" ? 0.06 : 0;
    const terrainFactor = gradeFactor + surfaceFactor;
    const thermalFactor = ev.pack_temp_c > 45 ? 0.08 : 0;

    const totalPenalty = loadFactor + weatherFactor + terrainFactor + thermalFactor;
    const adjustedWhPerKm = ev.base_wh_per_km * (1 + totalPenalty);
    const trueRangeKm = usableWh / adjustedWhPerKm;
    const totalRangeLossKm = Math.max(0, oemRangeKm - trueRangeKm);

    const share = (f) => (totalPenalty > 0 ? Number(((f / totalPenalty) * totalRangeLossKm).toFixed(2)) : 0);
    const rangeDeficitKm = Number(Math.max(0, ev.remaining_route_km - trueRangeKm).toFixed(2));
    // Signed margin: how much range is left AFTER the remaining route.
    // Negative => the vehicle cannot finish the trip (a real deficit exists).
    // Positive => the vehicle can finish, but with less than the safety buffer.
    const rangeMarginKm = Number((trueRangeKm - ev.remaining_route_km).toFixed(2));
    // Buffer-based shortfall: how far below the 15% safety margin the vehicle is.
    // Zero whenever the vehicle has at least the required margin.
    const rangeMarginShortfallKm = Number(
        Math.max(0, ev.remaining_route_km * RANGE_MARGIN_FACTOR - trueRangeKm).toFixed(2)
    );
    const cellDeltaMv = Math.round(((ev.max_cell_v || 0) - (ev.min_cell_v || 0)) * 1000);

    // Risk score 0-100
    let riskScore = 0;
    if (rangeDeficitKm > 0) riskScore += Math.min(45, rangeDeficitKm * 2.5);
    if (ev.pack_temp_c >= 45) riskScore += Math.min(35, (ev.pack_temp_c - 42) * 3);
    if (cellDeltaMv >= 100) riskScore += Math.min(20, (cellDeltaMv - 80) * 0.25);
    riskScore = Math.min(100, Math.round(riskScore));

    const recommendedHub = recommendHub(ev);

    // 2. Hub Geofence Check (500m radius)
    let insideHub = null;
    for (const hub of CHARGING_HUBS) {
        if (haversineKm(ev.lat, ev.lng, hub.lat, hub.lng) <= HUB_RADIUS_KM) {
            insideHub = hub;
            break;
        }
    }

    let geofenceEvent = null;
    const newHubId = insideHub ? insideHub.id : null;
    if (!isLateArrival && newHubId !== state.currentHubId) {
        if (newHubId) {
            geofenceEvent = {
                event_type: "HUB_ENTER",
                vehicle_id: ev.vehicle_id,
                hub_id: insideHub.id,
                hub_name: insideHub.name,
                soc_pct: ev.soc_pct,
                pack_temp_c: ev.pack_temp_c,
                charging_state: ev.charging_state,
                timestamp: ev.timestamp,
            };
        } else if (state.currentHubId) {
            const prevHub = CHARGING_HUBS.find((h) => h.id === state.currentHubId);
            geofenceEvent = {
                event_type: "HUB_EXIT",
                vehicle_id: ev.vehicle_id,
                hub_id: state.currentHubId,
                hub_name: prevHub ? prevHub.name : state.currentHubId,
                soc_pct: ev.soc_pct,
                pack_temp_c: ev.pack_temp_c,
                charging_state: ev.charging_state,
                timestamp: ev.timestamp,
            };
        }
        state.currentHubId = newHubId;
    }

    // 3. Stateful Alert Evaluation (Skip late arrivals to protect real-time windows)
    const alerts = [];
    if (!isLateArrival) {
        // 15-second sustained thermal persistence check (suppresses 4s spikes)
        if (ev.pack_temp_c >= 48) {
            if (!state.overheatSince) state.overheatSince = nowMs;
            const persistSec = Math.round((nowMs - state.overheatSince) / 1000);
            if (nowMs - state.overheatSince >= THERMAL_PERSIST_MS && canEmitAlert(state, "THERMAL_RUNAWAY_RISK", nowMs)) {
                alerts.push({
                    alert_type: "THERMAL_RUNAWAY_RISK",
                    severity: "CRITICAL",
                    vehicle_id: ev.vehicle_id,
                    pack_temp_c: ev.pack_temp_c,
                    persisted_sec: persistSec,
                    charging_state: ev.charging_state,
                    recommended_action: `Throttle charging immediately; reroute to ${hubName(recommendedHub)}`,
                    timestamp: ev.timestamp,
                });
            }
        } else {
            state.overheatSince = null;
        }

        if (cellDeltaMv >= 120 && canEmitAlert(state, "CELL_IMBALANCE", nowMs)) {
            alerts.push({
                alert_type: "CELL_IMBALANCE",
                severity: "HIGH",
                vehicle_id: ev.vehicle_id,
                cell_delta_mv: cellDeltaMv,
                pack_temp_c: ev.pack_temp_c,
                recommended_action: "Schedule BMS cell balancing after current trip",
                timestamp: ev.timestamp,
            });
        }

        if (trueRangeKm < ev.remaining_route_km * RANGE_MARGIN_FACTOR && canEmitAlert(state, "RANGE_MARGIN_LOW", nowMs)) {
            const isActualDeficit = rangeDeficitKm > 0;
            alerts.push({
                alert_type: "RANGE_MARGIN_LOW",
                severity: isActualDeficit ? "CRITICAL" : "HIGH",
                vehicle_id: ev.vehicle_id,
                true_range_km: Number(trueRangeKm.toFixed(2)),
                oem_range_km: Number(oemRangeKm.toFixed(2)),
                remaining_route_km: ev.remaining_route_km,
                // Signed margin: negative means a real deficit, positive means
                // the vehicle can finish but is below the safety buffer.
                range_margin_km: rangeMarginKm,
                // Clamped true deficit (0 when the vehicle can still finish).
                range_deficit_km: rangeDeficitKm,
                // How far below the required 15% margin the vehicle is (>0 here).
                range_margin_shortfall_km: rangeMarginShortfallKm,
                required_range_km: Number((ev.remaining_route_km * RANGE_MARGIN_FACTOR).toFixed(2)),
                recommended_hub: recommendedHub,
                recommended_action: `Divert to ${hubName(recommendedHub)}${recommendedHub ? ` (${recommendedHub.distance_km} km away)` : ""}`,
                timestamp: ev.timestamp,
            });
        }
    }

    const enriched = {
        ...ev,
        is_late_arrival: isLateArrival,
        oem_range_km: Number(oemRangeKm.toFixed(2)),
        true_range_km: Number(trueRangeKm.toFixed(2)),
        adjusted_wh_per_km: Number(adjustedWhPerKm.toFixed(1)),
        range_loss_total_km: Number(totalRangeLossKm.toFixed(2)),
        range_loss_load_km: share(loadFactor),
        range_loss_weather_km: share(weatherFactor),
        range_loss_terrain_km: share(terrainFactor),
        range_loss_thermal_km: share(thermalFactor),
        range_deficit_km: rangeDeficitKm,
        range_margin_km: rangeMarginKm,
        range_margin_shortfall_km: rangeMarginShortfallKm,
        cell_delta_mv: cellDeltaMv,
        risk_score: riskScore,
        current_hub_id: state.currentHubId,
        recommended_hub: recommendedHub,
        processed_at: new Date().toISOString(),
    };

    return { enriched, geofenceEvent, alerts };
}

async function start() {
    const brokers = (process.env.KAFKA_BROKERS || "")
        .split(",")
        .map((b) => b.trim())
        .filter(Boolean);

    if (!brokers.length || !process.env.KAFKA_USERNAME || !process.env.KAFKA_PASSWORD) {
        throw new Error("Missing KAFKA_BROKERS, KAFKA_USERNAME, or KAFKA_PASSWORD env vars.");
    }

    const kafka = new Kafka({
        clientId: "condense-ev-range-transform",
        brokers,
        ssl: process.env.KAFKA_SSL === "true",
        sasl: {
            mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
            username: process.env.KAFKA_USERNAME,
            password: process.env.KAFKA_PASSWORD,
        },
    });

    const consumer = kafka.consumer({ groupId: process.env.KAFKA_GROUP_ID || "the-outlier_range-engine" });
    const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });

    await Promise.all([consumer.connect(), producer.connect()]);
    await consumer.subscribe({ topic: INPUT_TOPIC, fromBeginning: false });

    console.log(`[TRANSFORM] Listening on ${INPUT_TOPIC} -> ${OUTPUT_RANGE_TOPIC}`);

    let processedCount = 0;

    await consumer.run({
        eachMessage: async ({ message }) => {
            if (!message.value) return;
            try {
                const rawStr = message.value.toString();
                const raw = JSON.parse(rawStr);

                // Defensive validation: log exactly which fields are missing
                // rather than throwing an opaque error downstream.
                const missing = validateRaw(raw);
                if (missing.length > 0) {
                    console.error(
                        `[TRANSFORM] Skipping malformed event (missing/invalid: ${missing.join(", ")})`
                    );
                    return;
                }

                const { enriched, geofenceEvent, alerts } = processTelemetry(raw);

                const enrichedStr = JSON.stringify(enriched);

                // DIAGNOSTIC: prove enrichment runs and that output != input.
                // Logs the first few payloads with byte sizes and enrichment fields.
                if (diagLogged < DIAG_SAMPLE_LIMIT) {
                    diagLogged++;
                    console.log(
                        `[TRANSFORM][DIAG] #${diagLogged} vehicle=${enriched.vehicle_id} ` +
                        `raw_bytes=${Buffer.byteLength(rawStr)} enriched_bytes=${Buffer.byteLength(enrichedStr)} ` +
                        `added_fields=${Object.keys(enriched).length - Object.keys(raw).length} ` +
                        `true_range_km=${enriched.true_range_km} risk_score=${enriched.risk_score} ` +
                        `recommended_hub=${enriched.recommended_hub ? enriched.recommended_hub.hub_id : "none"}`
                    );
                }

                const sends = [
                    producer.send({
                        topic: OUTPUT_RANGE_TOPIC,
                        messages: [{ key: enriched.vehicle_id, value: enrichedStr }],
                    }),
                ];

                if (geofenceEvent) {
                    sends.push(
                        producer.send({
                            topic: OUTPUT_GEOFENCE_TOPIC,
                            messages: [{ key: geofenceEvent.vehicle_id, value: JSON.stringify(geofenceEvent) }],
                        })
                    );
                }

                if (EMIT_ALERTS && alerts.length > 0) {
                    sends.push(
                        producer.send({
                            topic: OUTPUT_ALERTS_TOPIC,
                            messages: alerts.map((a) => ({ key: a.vehicle_id, value: JSON.stringify(a) })),
                        })
                    );
                }

                await Promise.all(sends);
                processedCount++;
                if (processedCount % 100 === 0) {
                    console.log(`[TRANSFORM] Processed ${processedCount} EV events`);
                }
            } catch (err) {
                console.error("[TRANSFORM] Message error:", err.message);
            }
        },
    });

    const shutdown = async () => {
        await Promise.all([consumer.disconnect().catch(() => { }), producer.disconnect().catch(() => { })]);
        process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

if (require.main === module) {
    start().catch((err) => {
        console.error("[TRANSFORM STARTUP FAILED]", err.message);
        process.exit(1);
    });
}

// Export pure logic + constants for unit testing. The runtime entrypoint above
// still executes on require, so tests import these symbols without re-triggering
// the Kafka loop (guarded by `require.main`).
module.exports = {
    processTelemetry,
    validateRaw,
    recommendHub,
    haversineKm,
    vehicleState,
    RANGE_MARGIN_FACTOR,
};