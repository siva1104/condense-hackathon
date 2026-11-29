const express = require("express");
const cors = require("cors");
const { Kafka } = require("kafkajs");

const PORT = Number(process.env.portNumber || process.env.PORT || 4000);
const RANGE_TOPIC = process.env.RANGE_TOPIC || "the-outlier_range-intelligence";
const GEOFENCE_TOPIC = process.env.GEOFENCE_TOPIC || "the-outlier_hub-geofence-events";
const ALERTS_TOPIC = process.env.ALERTS_TOPIC || "the-outlier_dispatch-alerts";

const CHARGING_HUBS = [
  { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698, lng: 77.75, covered: true, max_kw: 60 },
  { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9352, lng: 77.6245, covered: true, max_kw: 30 },
  { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.9279, lng: 77.6762, covered: false, max_kw: 60 },
  { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.8456, lng: 77.6603, covered: true, max_kw: 15 },
];

const fleet = new Map();
const alerts = [];
const geofenceEvents = [];
const sseClients = new Set();

const stats = {
  startedAt: new Date().toISOString(),
  kafkaConnected: false,
  telemetryCount: 0,
  alertCount: 0,
  geofenceCount: 0,
  lastMessageAt: null,
};

function buildSnapshot() {
  const vehicles = Array.from(fleet.values()).sort(
    (a, b) => (b.risk_score || 0) - (a.risk_score || 0) || a.vehicle_id.localeCompare(b.vehicle_id)
  );
  const count = vehicles.length || 1;
  const sum = (fn) => vehicles.reduce((acc, v) => acc + (Number(fn(v)) || 0), 0);

  const hubs = CHARGING_HUBS.map((hub) => ({
    ...hub,
    vehicles_inside: vehicles.filter((v) => v.current_hub_id === hub.id).map((v) => v.vehicle_id),
    recommended_for: vehicles.filter((v) => v.recommended_hub?.hub_id === hub.id).length,
  }));

  return {
    generated_at: new Date().toISOString(),
    stats,
    kpis: {
      active_vehicles: vehicles.length,
      critical_vehicles: vehicles.filter((v) => (v.risk_score || 0) >= 60).length,
      high_temp_vehicles: vehicles.filter((v) => (v.pack_temp_c || 0) >= 45).length,
      avg_soc_pct: Number((sum((v) => v.soc_pct) / count).toFixed(1)),
      avg_true_range_km: Number((sum((v) => v.true_range_km) / count).toFixed(1)),
      total_range_loss_km: Number(sum((v) => v.range_loss_total_km).toFixed(1)),
      loss_breakdown_km: {
        load: Number(sum((v) => v.range_loss_load_km).toFixed(1)),
        weather: Number(sum((v) => v.range_loss_weather_km).toFixed(1)),
        terrain: Number(sum((v) => v.range_loss_terrain_km).toFixed(1)),
        thermal: Number(sum((v) => v.range_loss_thermal_km).toFixed(1)),
      },
    },
    hubs,
    vehicles,
    alerts: alerts.slice(0, 30),
    geofence_events: geofenceEvents.slice(0, 30),
  };
}

function broadcast(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) res.write(frame);
}

function fallbackDispatchAnswer(question, snapshot) {
  const q = (question || "").toLowerCase();
  if (!snapshot.vehicles.length) return "Waiting for live EV telemetry from Kafka.";
  const topRisk = snapshot.vehicles.slice(0, 3);
  const hottest = [...snapshot.vehicles].sort((a, b) => (b.pack_temp_c || 0) - (a.pack_temp_c || 0))[0];
  const lowestSoc = [...snapshot.vehicles].sort((a, b) => (a.soc_pct || 0) - (b.soc_pct || 0))[0];

  if (q.includes("temp") || q.includes("thermal") || q.includes("hot")) {
    return `Hottest pack: ${hottest.vehicle_id} at ${hottest.pack_temp_c}°C (risk ${hottest.risk_score}, ${hottest.charging_state}). Recommended hub: ${hottest.recommended_hub?.hub_name} (${hottest.recommended_hub?.reason}).`;
  }
  if (q.includes("soc") || q.includes("low") || q.includes("charge") || q.includes("hub")) {
    return `Lowest SoC: ${lowestSoc.vehicle_id} at ${lowestSoc.soc_pct}% (${lowestSoc.true_range_km} km true range vs ${lowestSoc.remaining_route_km} km remaining). Divert to ${lowestSoc.recommended_hub?.hub_name} (${lowestSoc.recommended_hub?.distance_km} km away).`;
  }
  const lines = topRisk.map(
    (v) =>
      `${v.vehicle_id}: risk ${v.risk_score}, true range ${v.true_range_km} km (loss ${v.range_loss_total_km} km), pack ${v.pack_temp_c}°C -> ${v.recommended_hub?.hub_name}`
  );
  const lb = snapshot.kpis.loss_breakdown_km;
  return `Top fleet priorities (${snapshot.kpis.active_vehicles} EVs live, ${snapshot.kpis.critical_vehicles} critical):\n- ${lines.join("\n- ")}\nTotal range loss: load ${lb.load} km, weather ${lb.weather} km, terrain ${lb.terrain} km, thermal ${lb.thermal} km.`;
}

const app = express();
app.use(cors({ origin: "*" }));
app.use(express.json());

app.get("/", (_req, res) => {
  res.json({
    service: "ev-fleet-api",
    status: "ok",
    port: PORT,
    endpoints: ["/api/health", "/api/snapshot", "/api/stream", "/api/agent"],
  });
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, ...stats, active_vehicles: fleet.size });
});

app.get("/api/snapshot", (_req, res) => {
  res.json(buildSnapshot());
});

app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  res.write(`event: snapshot\ndata: ${JSON.stringify(buildSnapshot())}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => res.write(": ping\n\n"), 15000);
  req.on("close", () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.post("/api/agent", async (req, res) => {
  const question = String(req.body?.question || "").trim();
  if (!question) return res.status(400).json({ error: "question is required" });

  const snapshot = buildSnapshot();
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return res.json({ source: "live-rules", answer: fallbackDispatchAnswer(question, snapshot) });
  }

  try {
    const { GoogleGenAI } = require("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const compactContext = {
      kpis: snapshot.kpis,
      hubs: snapshot.hubs,
      top_risk_vehicles: snapshot.vehicles.slice(0, 8),
      recent_alerts: snapshot.alerts.slice(0, 8),
    };
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `You are an EV Fleet Dispatch Copilot for Bengaluru commercial EVs. Answer concisely with exact vehicle IDs, numbers, and concrete hub actions using ONLY this live telemetry snapshot:\n${JSON.stringify(compactContext)}\n\nDispatcher question: ${question}`,
    });
    res.json({ source: "gemini-2.5-flash", answer: response.text });
  } catch (err) {
    res.json({
      source: "live-rules-fallback",
      warning: err.message,
      answer: fallbackDispatchAnswer(question, snapshot),
    });
  }
});

setInterval(() => {
  if (sseClients.size > 0 && fleet.size > 0) broadcast("snapshot", buildSnapshot());
}, 1000);

async function startKafka() {
  const brokers = (process.env.KAFKA_BROKERS || "").split(",").map((b) => b.trim()).filter(Boolean);
  if (!brokers.length || !process.env.KAFKA_USERNAME || !process.env.KAFKA_PASSWORD) {
    throw new Error("Missing KAFKA_BROKERS, KAFKA_USERNAME, or KAFKA_PASSWORD.");
  }

  const kafka = new Kafka({
    clientId: "condense-ev-fleet-api",
    brokers,
    ssl: (process.env.KAFKA_SSL || "false").toLowerCase() === "true",
    sasl: {
      mechanism: (process.env.KAFKA_SASL_MECHANISM || "scram-sha-512").toLowerCase(),
      username: process.env.KAFKA_USERNAME,
      password: process.env.KAFKA_PASSWORD,
    },
  });

  const consumer = kafka.consumer({ groupId: process.env.KAFKA_GROUP_ID || "the-outlier_dashboard-api" });
  await consumer.connect();
  await consumer.subscribe({ topic: RANGE_TOPIC, fromBeginning: false });
  await consumer.subscribe({ topic: GEOFENCE_TOPIC, fromBeginning: false });
  await consumer.subscribe({ topic: ALERTS_TOPIC, fromBeginning: false });

  stats.kafkaConnected = true;
  console.log(`[OUTPUT-API] Subscribed to ${RANGE_TOPIC}, ${GEOFENCE_TOPIC}, ${ALERTS_TOPIC}`);

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      if (!message.value) return;
      try {
        const data = JSON.parse(message.value.toString());
        stats.lastMessageAt = new Date().toISOString();
        if (topic === RANGE_TOPIC && data.vehicle_id) {
          fleet.set(data.vehicle_id, data);
          stats.telemetryCount++;
        } else if (topic === ALERTS_TOPIC) {
          alerts.unshift({ ...data, received_at: stats.lastMessageAt });
          if (alerts.length > 50) alerts.pop();
          stats.alertCount++;
          broadcast("alert", data);
        } else if (topic === GEOFENCE_TOPIC) {
          geofenceEvents.unshift({ ...data, received_at: stats.lastMessageAt });
          if (geofenceEvents.length > 50) geofenceEvents.pop();
          stats.geofenceCount++;
          broadcast("geofence", data);
        }
      } catch (err) {
        console.error("[OUTPUT-API] Parse error:", err.message);
      }
    },
  });
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[OUTPUT-API] Listening on port ${PORT}`);
  startKafka().catch((err) => console.error("[OUTPUT-API KAFKA ERROR]", err.message));
});
