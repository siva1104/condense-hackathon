require("dotenv").config();
const fs = require("fs");
const readline = require("readline");
const { Kafka, Partitioners } = require("kafkajs");

const OUTPUT_MODE = (process.env.OUTPUT_MODE || "kafka").toLowerCase();
const TICK_MS = Number(process.env.TICK_MS || 1000);
const DUMP_SAMPLE = process.env.DUMP_SAMPLE === "true";
const SAMPLE_FILE = "sample-events.jsonl";

// 4 Bengaluru charging hubs (use these exact coordinates for geofencing & routing)
const CHARGING_HUBS = [
  { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698, lng: 77.7500, covered: true, max_kw: 60 },
  { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9352, lng: 77.6245, covered: true, max_kw: 30 },
  { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.9279, lng: 77.6762, covered: false, max_kw: 60 },
  { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.8456, lng: 77.6603, covered: true, max_kw: 15 },
];

// Commercial EV classes with realistic battery and payload specs
const VEHICLE_SPECS = [
  { type: "4W_DELIVERY_VAN", battery_kwh: 38.0, base_wh_per_km: 195, max_payload_kg: 500 },
  { type: "3W_CARGO_EV", battery_kwh: 14.5, base_wh_per_km: 110, max_payload_kg: 350 },
  { type: "4W_FLEET_CAB", battery_kwh: 40.5, base_wh_per_km: 155, max_payload_kg: 300 },
];

// Initialize 20 virtual Bengaluru EVs
const fleet = Array.from({ length: 20 }, (_, i) => {
  const hub = CHARGING_HUBS[i % CHARGING_HUBS.length];
  const spec = VEHICLE_SPECS[i % VEHICLE_SPECS.length];
  return {
    vehicle_id: `BLR-EV-${String(i + 1).padStart(3, "0")}`,
    vehicle_type: spec.type,
    battery_capacity_kwh: spec.battery_kwh,
    base_wh_per_km: spec.base_wh_per_km,
    max_payload_kg: spec.max_payload_kg,
    payload_kg: Math.round(spec.max_payload_kg * (0.35 + Math.random() * 0.45)),
    lat: hub.lat + (Math.random() - 0.5) * 0.03,
    lng: hub.lng + (Math.random() - 0.5) * 0.03,
    heading_rad: Math.random() * Math.PI * 2,
    soc_pct: 45 + Math.random() * 45,
    remaining_route_km: 25 + Math.random() * 45,
    pack_temp_c: 33 + Math.random() * 4,
    odometer_km: 12000 + i * 2150,
  };
});

// Live demo scenario toggles (auto-run on timeline + toggleable via keyboard)
const scenarios = {
  rainstormORR: false,    // BLR-EV-007: heavy cargo + heavy rain -> range deficit
  hotFastCharge: false,   // BLR-EV-014: enters Whitefield hub >49C while fast charging
  uphillHeavyLoad: false, // BLR-EV-011: +6.5% uphill + 96% payload -> compound drain
  transientSpike: false,  // BLR-EV-003: 4s 52C sensor glitch (false-positive filter test)
  cellImbalance: false,   // BLR-EV-019: 170 mV cell voltage spread under load
};

let tick = 0;
let sampleCount = 0;
let isSending = false;
let kafkaProducer = null;

async function initKafkaIfNeeded() {
  if (OUTPUT_MODE !== "kafka") return;

  const brokers = (process.env.KAFKA_BROKERS || "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (!brokers.length || !process.env.KAFKA_TOPIC) {
    throw new Error("Set KAFKA_BROKERS and KAFKA_TOPIC in simulator/.env");
  }

  const kafka = new Kafka({
    clientId: "condense-hackathon-simulator",
    brokers,
    ssl: process.env.KAFKA_SSL === "true", // false for SASL_PLAINTEXT
    sasl: {
      mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
      username: process.env.KAFKA_USERNAME,
      password: process.env.KAFKA_PASSWORD,
    },
  });

  kafkaProducer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
  await kafkaProducer.connect();
  console.log(`[KAFKA] Connected to ${brokers.join(", ")} -> ${process.env.KAFKA_TOPIC}`);
}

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

  ev.lat += Math.cos(ev.heading_rad) * 0.00025;
  ev.lng += Math.sin(ev.heading_rad) * 0.00025;
  ev.remaining_route_km = Math.max(2, ev.remaining_route_km - speed / 3600);
  ev.odometer_km += speed / 3600;
  ev.soc_pct = Math.max(6, ev.soc_pct - 0.04);
  ev.pack_temp_c = 34 + Math.random() * 3;

  // Automatic timeline triggers so all 5 cases appear within 30 seconds
  const autoSpike = tick % 35 >= 8 && tick % 35 <= 11; // 4 seconds only
  const autoRain = tick >= 10 && tick <= 50;
  const autoHotCharge = tick >= 15;
  const autoUphill = tick >= 20;
  const autoImbalance = tick >= 25;

  // Scenario 1: 4s transient sensor spike (must be suppressed by 15s duration rule)
  if (ev.vehicle_id === "BLR-EV-003" && (scenarios.transientSpike || autoSpike)) {
    ev.pack_temp_c = 52.4;
  }

  // Scenario 2: Heavy rain + near-full cargo on ORR -> sudden range deficit
  if (ev.vehicle_id === "BLR-EV-007" && (scenarios.rainstormORR || autoRain)) {
    ev.lat = 12.9279 + (Math.random() - 0.5) * 0.004;
    ev.lng = 77.6762 + (Math.random() - 0.5) * 0.004;
    ev.payload_kg = Math.round(ev.max_payload_kg * 0.94);
    ev.soc_pct = Math.min(ev.soc_pct, 26.0);
    ev.remaining_route_km = 44.0;
    weather = "HEAVY_RAIN";
    surface = "WET_ASPHALT";
    ambientTemp = 24.5;
    currentA = -54.0;
  }

  // Scenario 3: Extreme sun + sustained overheat inside Whitefield Fast Hub geofence
  if (ev.vehicle_id === "BLR-EV-014" && (scenarios.hotFastCharge || autoHotCharge)) {
    ev.lat = 12.9698;
    ev.lng = 77.7500;
    speed = 0;
    chargingState = "FAST_CHARGING";
    weather = "EXTREME_SUN";
    ambientTemp = 41.2;
    currentA = 92.0;
    ev.pack_temp_c = Math.min(56.5, 45.0 + (tick % 30) * 0.45);
  }

  // Scenario 4: Steep uphill (+6.5%) + heavy payload + rough road + sun exposure
  if (ev.vehicle_id === "BLR-EV-011" && (scenarios.uphillHeavyLoad || autoUphill)) {
    ev.payload_kg = Math.round(ev.max_payload_kg * 0.96);
    ev.soc_pct = Math.min(ev.soc_pct, 29.0);
    ev.remaining_route_km = 48.0;
    gradePct = 6.5;
    surface = "ROUGH_ROAD";
    weather = "EXTREME_SUN";
    ambientTemp = 39.8;
    currentA = -68.0;
    ev.pack_temp_c = 44.8;
  }

  // Scenario 5: Cell voltage imbalance under load (170 mV spread)
  if (ev.vehicle_id === "BLR-EV-019" && (scenarios.cellImbalance || autoImbalance)) {
    maxCellV = 3.89;
    minCellV = 3.72;
    ev.pack_temp_c = 43.2;
  }

  // Simulate multi-drop cargo unloading every 30s on regular vehicles
  if (tick % 30 === 0 && !["BLR-EV-007", "BLR-EV-011"].includes(ev.vehicle_id)) {
    ev.payload_kg = Math.max(0, ev.payload_kg - Math.round(Math.random() * 45));
  }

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

async function shutdown() {
  console.log("\n[SIMULATOR] Shutting down...");
  if (kafkaProducer) {
    await kafkaProducer.disconnect().catch(() => {});
  }
  process.exit(0);
}

function setupKeyboardControls() {
  if (!process.stdin.isTTY) return;
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  console.log(
    "\nLive Controls: [1] Reset | [2] Rainstorm ORR | [3] Hot Fast-Charge | [4] Uphill Load | [5] 4s Noise Spike | [6] Cell Imbalance | [q] Quit\n"
  );

  process.stdin.on("keypress", (_, key) => {
    if (!key) return;
    if (key.name === "q" || (key.ctrl && key.name === "c")) {
      shutdown();
      return;
    }
    if (key.name === "1") Object.keys(scenarios).forEach((k) => (scenarios[k] = false));
    if (key.name === "2") scenarios.rainstormORR = !scenarios.rainstormORR;
    if (key.name === "3") scenarios.hotFastCharge = !scenarios.hotFastCharge;
    if (key.name === "4") scenarios.uphillHeavyLoad = !scenarios.uphillHeavyLoad;
    if (key.name === "5") scenarios.transientSpike = !scenarios.transientSpike;
    if (key.name === "6") scenarios.cellImbalance = !scenarios.cellImbalance;
    console.log("[SCENARIOS]", scenarios);
  });
}

async function start() {
  if (DUMP_SAMPLE && fs.existsSync(SAMPLE_FILE)) fs.unlinkSync(SAMPLE_FILE);
  await initKafkaIfNeeded();
  setupKeyboardControls();
  process.on("SIGINT", shutdown);

  console.log(
    `[CONDENSE HACKATHON SIMULATOR] Mode=${OUTPUT_MODE.toUpperCase()} | Vehicles=${fleet.length} | Interval=${TICK_MS}ms`
  );

  setInterval(async () => {
    if (isSending) return;
    isSending = true;
    tick++;

    try {
      const nowIso = new Date().toISOString();
      const events = fleet.map((ev) => buildEvent(ev, nowIso));

      if (DUMP_SAMPLE && sampleCount < 40) {
        const lines = events
          .slice(0, 40 - sampleCount)
          .map((e) => JSON.stringify(e))
          .join("\n") + "\n";
        fs.appendFileSync(SAMPLE_FILE, lines);
        sampleCount = Math.min(40, sampleCount + events.length);
      }

      if (OUTPUT_MODE === "kafka" && kafkaProducer) {
        await kafkaProducer.send({
          topic: process.env.KAFKA_TOPIC,
          messages: events.map((e) => ({
            key: e.vehicle_id,
            value: JSON.stringify(e),
          })),
        });
        console.log(`[Tick ${tick}] Sent ${events.length} events -> ${process.env.KAFKA_TOPIC}`);
      } else {
        events
          .filter((e) =>
            ["BLR-EV-003", "BLR-EV-007", "BLR-EV-011", "BLR-EV-014", "BLR-EV-019"].includes(e.vehicle_id)
          )
          .forEach((e) => console.log(JSON.stringify(e)));
      }
    } catch (err) {
      console.error(`[Tick ${tick}] Error:`, err.message);
    } finally {
      isSending = false;
    }
  }, TICK_MS);
}

start().catch((err) => {
  console.error("Startup failed:", err.message);
  process.exit(1);
});