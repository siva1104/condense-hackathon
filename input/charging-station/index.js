const { Kafka } = require("kafkajs");

const OUTPUT_TOPIC = process.env.OUTPUT_TOPIC || "the-outlier_hub-telemetry";
const TICK_MS = Number(process.env.TICK_MS || 3000);
const BATTERY_REF_KWH = 40;

const stations = [
  {
    hub_id: "HUB-WFD",
    hub_name: "Whitefield Fast Hub",
    lat: 12.9698,
    lng: 77.7500,
    covered: true,
    total_bays: 6,
    power_per_bay_kw: 60,
    zero_to_100_charge_min: 52,
    fast_topup_20_to_80_min: 26,
    energy_delivered_today_kwh: 618.4,
    bays: [
      { bay_id: "WFD-B1", occupied: true, remaining_min: 18 },
      { bay_id: "WFD-B2", occupied: true, remaining_min: 31 },
      { bay_id: "WFD-B3", occupied: true, remaining_min: 9 },
      { bay_id: "WFD-B4", occupied: true, remaining_min: 42 },
      { bay_id: "WFD-B5", occupied: false, remaining_min: 0 },
      { bay_id: "WFD-B6", occupied: false, remaining_min: 0 },
    ],
  },
  {
    hub_id: "HUB-KRM",
    hub_name: "Koramangala Charge Bay",
    lat: 12.9352,
    lng: 77.6245,
    covered: true,
    total_bays: 4,
    power_per_bay_kw: 30,
    zero_to_100_charge_min: 100,
    fast_topup_20_to_80_min: 52,
    energy_delivered_today_kwh: 312.8,
    bays: [
      { bay_id: "KRM-B1", occupied: true, remaining_min: 22 },
      { bay_id: "KRM-B2", occupied: true, remaining_min: 58 },
      { bay_id: "KRM-B3", occupied: false, remaining_min: 0 },
      { bay_id: "KRM-B4", occupied: false, remaining_min: 0 },
    ],
  },
  {
    hub_id: "HUB-ORR",
    hub_name: "ORR Bellandur Depot",
    lat: 12.9279,
    lng: 77.6762,
    covered: false,
    total_bays: 6,
    power_per_bay_kw: 60,
    zero_to_100_charge_min: 52,
    fast_topup_20_to_80_min: 26,
    energy_delivered_today_kwh: 540.2,
    bays: [
      { bay_id: "ORR-B1", occupied: true, remaining_min: 14 },
      { bay_id: "ORR-B2", occupied: true, remaining_min: 27 },
      { bay_id: "ORR-B3", occupied: true, remaining_min: 39 },
      { bay_id: "ORR-B4", occupied: false, remaining_min: 0 },
      { bay_id: "ORR-B5", occupied: false, remaining_min: 0 },
      { bay_id: "ORR-B6", occupied: false, remaining_min: 0 },
    ],
  },
  {
    hub_id: "HUB-ECY",
    hub_name: "Electronic City Slow Hub",
    lat: 12.8456,
    lng: 77.6603,
    covered: true,
    total_bays: 4,
    power_per_bay_kw: 15,
    zero_to_100_charge_min: 190,
    fast_topup_20_to_80_min: 102,
    energy_delivered_today_kwh: 188.6,
    bays: [
      { bay_id: "ECY-B1", occupied: true, remaining_min: 64 },
      { bay_id: "ECY-B2", occupied: true, remaining_min: 112 },
      { bay_id: "ECY-B3", occupied: false, remaining_min: 0 },
      { bay_id: "ECY-B4", occupied: false, remaining_min: 0 },
    ],
  },
];

function stepStation(station, tickSec) {
  let livePowerKw = 0;

  for (const bay of station.bays) {
    if (bay.occupied) {
      bay.remaining_min = Math.max(0, Number((bay.remaining_min - 0.25).toFixed(2)));
      if (bay.remaining_min <= 0) {
        bay.occupied = false;
      } else {
        const taperFactor = bay.remaining_min < 10 ? 0.55 : 0.88 + Math.random() * 0.08;
        livePowerKw += station.power_per_bay_kw * taperFactor;
      }
    } else if (Math.random() < 0.03) {
      bay.occupied = true;
      const minT = Math.round(station.fast_topup_20_to_80_min * 0.6);
      const maxT = station.zero_to_100_charge_min;
      bay.remaining_min = Math.round(minT + Math.random() * (maxT - minT));
      livePowerKw += station.power_per_bay_kw * 0.9;
    }
  }

  const occupiedBays = station.bays.filter((b) => b.occupied).length;
  const availableBays = station.total_bays - occupiedBays;
  const activeTimes = station.bays.filter((b) => b.occupied).map((b) => b.remaining_min);
  const nextFreeMin = activeTimes.length > 0 ? Math.ceil(Math.min(...activeTimes)) : 0;
  const avgRemainMin =
    activeTimes.length > 0
      ? Math.round(activeTimes.reduce((sum, v) => sum + v, 0) / activeTimes.length)
      : 0;

  livePowerKw = Number(livePowerKw.toFixed(1));
  station.energy_delivered_today_kwh = Number(
    (station.energy_delivered_today_kwh + (livePowerKw * tickSec) / 3600).toFixed(2)
  );

  const loadRatio = occupiedBays / station.total_bays;
  const gridVoltage = Number((416 - loadRatio * 7 + (Math.random() * 2 - 1)).toFixed(1));
  const stationTemp = Number((30 + loadRatio * 7 + (station.covered ? 0 : 4.5)).toFixed(1));

  return {
    record_type: "CHARGING_STATION",
    hub_id: station.hub_id,
    hub_name: station.hub_name,
    lat: station.lat,
    lng: station.lng,
    covered: station.covered,
    status: availableBays === 0 ? "FULL" : "OPERATIONAL",
    total_bays: station.total_bays,
    occupied_bays: occupiedBays,
    available_bays: availableBays,
    power_per_bay_kw: station.power_per_bay_kw,
    max_station_power_kw: station.total_bays * station.power_per_bay_kw,
    live_power_kw: livePowerKw,
    energy_delivered_today_kwh: station.energy_delivered_today_kwh,
    est_charge_time_remaining_min: avgRemainMin,
    next_bay_free_min: availableBays > 0 ? 0 : nextFreeMin,
    zero_to_100_charge_min: station.zero_to_100_charge_min,
    fast_topup_20_to_80_min: station.fast_topup_20_to_80_min,
    reference_pack_kwh: BATTERY_REF_KWH,
    grid_voltage_v: gridVoltage,
    station_temp_c: stationTemp,
    timestamp: new Date().toISOString(),
  };
}

async function run() {
  const brokers = (process.env.KAFKA_BROKERS || "")
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  if (!brokers.length) {
    throw new Error("KAFKA_BROKERS environment variable is required.");
  }

  const kafka = new Kafka({
    clientId: "condense-ev-charging-station",
    brokers,
    ssl: (process.env.KAFKA_SSL || "false").toLowerCase() === "true",
    sasl: {
      mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
      username: process.env.KAFKA_USERNAME,
      password: process.env.KAFKA_PASSWORD,
    },
  });

  const producer = kafka.producer();
  await producer.connect();
  console.log(`[CHARGING-STATION] Connected. Streaming 4 hubs to ${OUTPUT_TOPIC} every ${TICK_MS}ms`);

  const tickSec = TICK_MS / 1000;
  let tickCount = 0;

  const timer = setInterval(async () => {
    const messages = stations.map((st) => {
      const payload = stepStation(st, tickSec);
      return { key: payload.hub_id, value: JSON.stringify(payload) };
    });

    try {
      await producer.send({ topic: OUTPUT_TOPIC, messages });
      tickCount += 1;
      if (tickCount % 10 === 0) {
        console.log(`[CHARGING-STATION] Sent ${tickCount * stations.length} hub records to ${OUTPUT_TOPIC}`);
      }
    } catch (err) {
      console.error("[CHARGING-STATION] Send error:", err.message);
    }
  }, TICK_MS);

  const shutdown = async () => {
    clearInterval(timer);
    await producer.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

run().catch((err) => {
  console.error("[CHARGING-STATION FATAL]", err.message);
  process.exit(1);
});