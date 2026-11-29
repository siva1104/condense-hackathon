import { mkdir, readFile, writeFile } from "node:fs/promises";
import console from "node:console";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(SCRIPT_DIR, "..");
const OUTPUT_PATH = path.join(FRONTEND_DIR, "src", "data", "bengaluruRoads.json");
const PRIMARY_ROUTER = "https://router.project-osrm.org";
const FALLBACK_ROUTER = "https://routing.openstreetmap.de/routed-car";
const MIN_REQUEST_INTERVAL_MS = 1200;

const HUBS = {
  whitefield: [77.75, 12.9698],
  koramangala: [77.6245, 12.9352],
  bellandur: [77.6762, 12.9279],
  electronicCity: [77.6603, 12.8456],
};

// The simulator seeds vehicles at these four hubs and otherwise moves them with
// random headings; its source defines no explicit route waypoint sequences.
const CORRIDORS = [
  {
    id: "simulator-hub-connectors",
    name: "Simulator hub connectors",
    waypoints: [HUBS.koramangala, HUBS.bellandur, HUBS.whitefield, HUBS.electronicCity],
  },
  {
    id: "orr-bellandur-marathahalli-silk-board",
    name: "ORR Bellandur – Marathahalli – Silk Board",
    waypoints: [
      HUBS.bellandur,
      [77.6974, 12.9594],
      [77.6232, 12.9172],
    ],
  },
  {
    id: "whitefield-main-road",
    name: "Whitefield Main Road",
    waypoints: [
      [77.7501, 12.9697],
      [77.7371, 12.9854],
      [77.7481, 12.9442],
    ],
  },
  {
    id: "koramangala-sarjapur-road",
    name: "Koramangala – Sarjapur Road",
    waypoints: [
      HUBS.koramangala,
      [77.6264, 12.9224],
      [77.6503, 12.9197],
      [77.6762, 12.9279],
    ],
  },
  {
    id: "hosur-road-electronic-city",
    name: "Hosur Road – Electronic City",
    waypoints: [
      HUBS.electronicCity,
      [77.6645, 12.8712],
      [77.6232, 12.9172],
    ],
  },
  {
    id: "old-airport-road",
    name: "Old Airport Road",
    waypoints: [
      [77.6388, 12.9604],
      [77.6512, 12.9584],
      [77.6974, 12.9594],
    ],
  },
  {
    id: "mg-road-indiranagar",
    name: "MG Road – Indiranagar",
    waypoints: [
      [77.6056, 12.9753],
      [77.6171, 12.9748],
      [77.6406, 12.9788],
      [77.6388, 12.9604],
    ],
  },
];

let lastRequestStartedAt = 0;

async function waitForRequestSlot() {
  const elapsed = Date.now() - lastRequestStartedAt;
  if (lastRequestStartedAt && elapsed < MIN_REQUEST_INTERVAL_MS) {
    await delay(MIN_REQUEST_INTERVAL_MS - elapsed);
  }
  lastRequestStartedAt = Date.now();
}

function routeUrl(baseUrl, waypoints) {
  const coordinates = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(";");
  return `${baseUrl}/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false&alternatives=false`;
}

async function requestRoute(baseUrl, corridor) {
  await waitForRequestSlot();
  const response = await globalThis.fetch(routeUrl(baseUrl, corridor.waypoints), {
    headers: { "User-Agent": "outlier-ev-control-tower-road-data/1.0" },
    signal: globalThis.AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const result = await response.json();
  const coordinates = result.routes?.[0]?.geometry?.coordinates;
  if (result.code !== "Ok" || !Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error(`OSRM returned no full route geometry (${result.code ?? "missing code"})`);
  }

  return coordinates.map(([lng, lat]) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error("OSRM route geometry contains an invalid coordinate");
    }
    return [lat, lng];
  });
}

async function readCachedRoutes() {
  let contents;
  try {
    contents = await readFile(OUTPUT_PATH, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return new Map();
    throw error;
  }
  const data = JSON.parse(contents);
  return new Map((data.routes ?? []).map((route) => [route.id, route.coordinates]));
}

async function fetchCorridor(corridor, cachedRoutes) {
  const errors = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const coordinates = await requestRoute(PRIMARY_ROUTER, corridor);
      console.log(`[roads] ${corridor.id}: ${coordinates.length} OSM road points`);
      return { id: corridor.id, name: corridor.name, source: "project-osrm", coordinates };
    } catch (error) {
      errors.push(`primary attempt ${attempt}: ${error.message}`);
    }
  }

  try {
    const coordinates = await requestRoute(FALLBACK_ROUTER, corridor);
    console.warn(`[roads] ${corridor.id}: used the OSRM-compatible fallback router`);
    return { id: corridor.id, name: corridor.name, source: "fallback-osrm", coordinates };
  } catch (error) {
    errors.push(`fallback router: ${error.message}`);
  }

  const cachedCoordinates = cachedRoutes.get(corridor.id);
  if (Array.isArray(cachedCoordinates) && cachedCoordinates.length >= 2) {
    console.warn(`[roads] ${corridor.id}: using its previously fetched dense road geometry`);
    return { id: corridor.id, name: corridor.name, source: "cached-osrm", coordinates: cachedCoordinates };
  }

  throw new Error(`Unable to fetch ${corridor.name}: ${errors.join("; ")}`);
}

async function main() {
  const cachedRoutes = await readCachedRoutes();
  const routes = [];
  for (const corridor of CORRIDORS) {
    routes.push(await fetchCorridor(corridor, cachedRoutes));
  }

  const output = {
    source: "OpenStreetMap road network via OSRM",
    generated_at: new Date().toISOString(),
    coordinate_order: "[latitude, longitude]",
    routes,
  };
  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`[roads] Saved ${routes.length} complete corridors to ${OUTPUT_PATH}`);
}

main().catch((error) => {
  console.error(`[roads] ${error.message}`);
  process.exitCode = 1;
});
