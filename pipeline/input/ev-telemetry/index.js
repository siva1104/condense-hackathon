const TICK_MS = Number(process.env.TICK_MS || 1000);
const NOMINAL_PACK_VOLTAGE_V = 400;
const CHARGING_EFFICIENCY = 0.95;
const DISCHARGING_EFFICIENCY = 0.95;
const KAFKA_TOPIC = process.env.KAFKA_TOPIC || "the-outlier_raw-ev-telemetry";

const CHARGING_HUBS = [
  { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698913, lng: 77.7495283, covered: true, max_kw: 60 },
  { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9354854, lng: 77.6243304, covered: true, max_kw: 30 },
  { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.927616, lng: 77.6763605, covered: false, max_kw: 60 },
  { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.845743, lng: 77.6595703, covered: true, max_kw: 15 },
];

function randomBetween(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function randomDrivingInterval() {
  return randomBetween(20_000, 45_000);
}

function randomDeliveryStopDuration() {
  return randomBetween(8_000, 15_000);
}

function isAtHub(ev) {
  const radians = Math.PI / 180;
  return CHARGING_HUBS.some((hub) => {
    const latitudeDelta = (hub.lat - ev.lat) * radians;
    const longitudeDelta = (hub.lng - ev.lng) * radians;
    const haversine = Math.sin(latitudeDelta / 2) ** 2
      + Math.cos(ev.lat * radians) * Math.cos(hub.lat * radians) * Math.sin(longitudeDelta / 2) ** 2;
    const distanceMeters = 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
    return distanceMeters <= 500;
  });
}

const VEHICLE_SPECS = [
  { type: "4W_DELIVERY_VAN", battery_kwh: 38.0, base_wh_per_km: 195, max_payload_kg: 500 },
  { type: "3W_CARGO_EV", battery_kwh: 14.5, base_wh_per_km: 110, max_payload_kg: 350 },
  { type: "4W_FLEET_CAB", battery_kwh: 40.5, base_wh_per_km: 155, max_payload_kg: 300 },
];

const fleet = Array.from({ length: 20 }, (_, i) => {
  const hub = CHARGING_HUBS[i % CHARGING_HUBS.length];
  const spec = VEHICLE_SPECS[i % VEHICLE_SPECS.length];
  const vehicleId = `BLR-EV-${String(i + 1).padStart(3, "0")}`;
  const initialPayloadRatio = vehicleId === "BLR-EV-007"
    ? 0.94
    : vehicleId === "BLR-EV-011"
      ? 0.96
      : 0.35 + Math.random() * 0.45;
  return {
    vehicle_id: vehicleId,
    vehicle_type: spec.type,
    battery_capacity_kwh: spec.battery_kwh,
    base_wh_per_km: spec.base_wh_per_km,
    max_payload_kg: spec.max_payload_kg,
    payload_kg: Math.round(spec.max_payload_kg * initialPayloadRatio),
    deliveryDriveRemainingMs: randomDrivingInterval(),
    deliveryStopRemainingMs: 0,
    deliveryStopUnloaded: false,
    lat: hub.lat + (Math.random() - 0.5) * 0.03,
    lng: hub.lng + (Math.random() - 0.5) * 0.03,
    heading_rad: Math.random() * Math.PI * 2,
    soc_pct: 45 + Math.random() * 45,
    remaining_route_km: 25 + Math.random() * 45,
    pack_temp_c: 33 + Math.random() * 4,
    odometer_km: 12000 + i * 2150,
  };
});

function finishDeliveryStop(ev) {
  if (ev.payload_kg === 0 && isAtHub(ev)) {
    ev.payload_kg = Math.round(ev.max_payload_kg * (0.6 + Math.random() * 0.3));
  }
  ev.deliveryDriveRemainingMs = randomDrivingInterval();
  ev.deliveryStopRemainingMs = 0;
  ev.deliveryStopUnloaded = false;
}

function advanceDeliveryState(ev, speed, chargingState) {
  if (chargingState !== "DISCHARGING") return speed;

  const completeStopTick = () => {
    speed = 0;
    if (!ev.deliveryStopUnloaded) {
      const packageWeightKg = randomBetween(15, 45);
      ev.payload_kg = Math.max(0, ev.payload_kg - packageWeightKg);
      ev.deliveryStopUnloaded = true;
    }
    ev.deliveryStopRemainingMs = Math.max(0, ev.deliveryStopRemainingMs - TICK_MS);
    if (ev.deliveryStopRemainingMs === 0) finishDeliveryStop(ev);
  };

  if (ev.deliveryStopRemainingMs > 0) {
    completeStopTick();
    return speed;
  }
  if (speed <= 0) return speed;

  ev.deliveryDriveRemainingMs = Math.max(0, ev.deliveryDriveRemainingMs - TICK_MS);
  if (ev.deliveryDriveRemainingMs === 0) {
    ev.deliveryStopRemainingMs = randomDeliveryStopDuration();
    ev.deliveryStopUnloaded = false;
    completeStopTick();
  }
  return speed;
}

let tick = 0;
let isSending = false;

function buildEvent(ev, nowIso) {
  ev.heading_rad += (Math.random() - 0.5) * 0.25;
  let speed = 24 + Math.random() * 14;
  let chargingState = "DISCHARGING";
  let weather = "CLEAR";
  let surface = "DRY_ASPHALT";
  let gradePct = Number(((Math.random() - 0.5) * 1.5).toFixed(1));
  let ambientTemp = 32.0;
  let maxCellV = 3.86;
  let minCellV = 3.83;
  let currentA = -(28 + (ev.payload_kg / ev.max_payload_kg) * 20);

  ev.pack_temp_c = 34 + Math.random() * 3;

  const cycle = tick % 90;

  // 1) 4-second transient noise spike (filtered by 15s alert rule)
  if (ev.vehicle_id === "BLR-EV-003" && cycle >= 8 && cycle <= 11) {
    ev.pack_temp_c = 52.4;
  }

  // 2) Heavy rain + near-full cargo on ORR -> range deficit
  if (ev.vehicle_id === "BLR-EV-007" && cycle >= 10 && cycle <= 55) {
    ev.soc_pct = Math.min(ev.soc_pct, 26.0);
    ev.remaining_route_km = 44.0;
    weather = "HEAVY_RAIN";
    surface = "WET_ASPHALT";
    ambientTemp = 24.5;
    currentA = -54.0;
  }

  // 3) Extreme sun + sustained overheat inside Whitefield Fast Hub
  if (ev.vehicle_id === "BLR-EV-014" && cycle >= 15 && cycle <= 75) {
    ev.lat = 12.9698913;
    ev.lng = 77.7495283;
    speed = 0;
    chargingState = "FAST_CHARGING";
    weather = "EXTREME_SUN";
    ambientTemp = 41.2;
    currentA = 92.0;
    ev.pack_temp_c = Math.min(56.5, 45.0 + (cycle - 15) * 0.45);
  }

  // 4) Steep uphill (+6.5%) + heavy cargo + rough road + sun exposure
  if (ev.vehicle_id === "BLR-EV-011" && cycle >= 20 && cycle <= 80) {
    ev.soc_pct = Math.min(ev.soc_pct, 29.0);
    ev.remaining_route_km = 48.0;
    gradePct = 6.5;
    surface = "ROUGH_ROAD";
    weather = "EXTREME_SUN";
    ambientTemp = 39.8;
    currentA = -68.0;
    ev.pack_temp_c = 44.8;
  }

  // 5) Cell voltage imbalance under load (170 mV delta)
  if (ev.vehicle_id === "BLR-EV-019" && cycle >= 25 && cycle <= 85) {
    maxCellV = 3.89;
    minCellV = 3.72;
    ev.pack_temp_c = 43.2;
  }

  if (cycle === 0) {
    ev.soc_pct = 55 + Math.random() * 35;
    ev.remaining_route_km = 30 + Math.random() * 35;
  }

  speed = advanceDeliveryState(ev, speed, chargingState);
  if (speed > 0) {
    if (ev.vehicle_id === "BLR-EV-007" && cycle >= 10 && cycle <= 55) {
      ev.lat = 12.927616 + (Math.random() - 0.5) * 0.004;
      ev.lng = 77.6763605 + (Math.random() - 0.5) * 0.004;
    }
    ev.lat += Math.cos(ev.heading_rad) * 0.00025;
    ev.lng += Math.sin(ev.heading_rad) * 0.00025;
  }
  ev.remaining_route_km = Math.max(2, ev.remaining_route_km - speed / 3600);
  ev.odometer_km += speed / 3600;

  // ---------------------------------------------------------------------------
  // SOC update — runs AFTER all five test scenarios have set currentA and
  // chargingState, so the real scenario values drive the SOC change.
  //
  //   Energy (kWh)  = (Current (A) x Voltage (V) x Time (hours)) / 1000
  //   SOC change(%) = (Energy (kWh) / Battery Capacity (kWh)) x 100
  //
  // Direction precedence:
  //   1. If current_a is non-zero, its SIGN decides (positive -> charging,
  //      negative -> discharging).
  //   2. If current_a is exactly zero, fall back to charging_state
  //      (CHARGING / FAST_CHARGING -> charging, otherwise discharging).
  // Efficiency is applied to the energy that actually reaches / leaves the pack.
  // ---------------------------------------------------------------------------
  const elapsedHours = (TICK_MS / 1000) / 3600;

  // Nominal pack voltage is used directly — 400 V is the pack's nominal value,
  // so it is not scaled by SOC.
  const voltage = NOMINAL_PACK_VOLTAGE_V;

  let isCharging;
  if (currentA !== 0) {
    isCharging = currentA > 0;
  } else {
    isCharging = chargingState === "CHARGING" || chargingState === "FAST_CHARGING";
  }

  const energyKwh = (Math.abs(currentA) * voltage * elapsedHours) / 1000;
  const efficiency = isCharging ? CHARGING_EFFICIENCY : DISCHARGING_EFFICIENCY;
  const socDeltaPct = (energyKwh / ev.battery_capacity_kwh) * 100 * efficiency;

  ev.soc_pct = Math.min(
    100,
    Math.max(0, ev.soc_pct + (isCharging ? socDeltaPct : -socDeltaPct))
  );

  return {
    event_id: `${ev.vehicle_id}-${Date.now()}`,
    vehicle_id: ev.vehicle_id,
    vehicle_type: ev.vehicle_type,
    timestamp: nowIso,
    lat: Number(ev.lat.toFixed(6)),
    lng: Number(ev.lng.toFixed(6)),
    speed_kmph: Number(speed.toFixed(1)),
    soc_pct: Number(ev.soc_pct.toFixed(2)),
    battery_capacity_kwh: ev.battery_capacity_kwh,
    base_wh_per_km: ev.base_wh_per_km,
    payload_kg: ev.payload_kg,
    max_payload_kg: ev.max_payload_kg,
    remaining_route_km: Number(ev.remaining_route_km.toFixed(1)),
    pack_temp_c: Number(ev.pack_temp_c.toFixed(2)),
    ambient_temp_c: ambientTemp,
    max_cell_v: maxCellV,
    min_cell_v: minCellV,
    current_a: Number(currentA.toFixed(1)),
    charging_state: chargingState,
    weather_condition: weather,
    road_grade_pct: gradePct,
    surface_type: surface,
    odometer_km: Number(ev.odometer_km.toFixed(1)),
  };
}

async function start() {
  const { Kafka, Partitioners } = require("kafkajs");
  const brokers = (process.env.KAFKA_BROKERS || "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (!brokers.length || !process.env.KAFKA_USERNAME || !process.env.KAFKA_PASSWORD) {
    throw new Error("Missing KAFKA_BROKERS, KAFKA_USERNAME, or KAFKA_PASSWORD env vars.");
  }

  const kafka = new Kafka({
    clientId: "condense-ev-simulator",
    brokers,
    ssl: process.env.KAFKA_SSL === "true",
    sasl: {
      mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
      username: process.env.KAFKA_USERNAME,
      password: process.env.KAFKA_PASSWORD,
    },
  });

  const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  await producer.connect();
  console.log(`[SIMULATOR] Connected to ${brokers.join(", ")} -> ${KAFKA_TOPIC}`);

  setInterval(async () => {
    if (isSending) return;
    isSending = true;
    tick++;
    try {
      const nowIso = new Date().toISOString();
      const events = fleet.map((ev) => buildEvent(ev, nowIso));
      await producer.send({
        topic: KAFKA_TOPIC,
        messages: events.map((e) => ({ key: e.vehicle_id, value: JSON.stringify(e) })),
      });
      if (tick % 5 === 0) {
        console.log(`[Tick ${tick}] Published ${events.length} events to ${KAFKA_TOPIC}`);
      }
    } catch (err) {
      console.error(`[Tick ${tick}] Send error:`, err.message);
    } finally {
      isSending = false;
    }
  }, TICK_MS);

  const shutdown = async () => {
    await producer.disconnect().catch(() => { });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (require.main === module) {
  start().catch((err) => {
    console.error("[STARTUP FAILED]", err.message);
    process.exit(1);
  });
}

module.exports = {
  buildEvent,
  fleet,
  CHARGING_HUBS,
  setTickForTests(value) {
    tick = value;
  },
};