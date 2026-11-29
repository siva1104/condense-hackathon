import { execFile } from "node:child_process";
import console from "node:console";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(SCRIPT_DIR, "..");
const ROADS_PATH = path.join(FRONTEND_DIR, "src", "data", "bengaluruRoads.json");
const OUTPUT_PATH = path.join(FRONTEND_DIR, "src", "data", "bengaluruHubBuildings.json");
const OVERPASS_URLS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const METERS_PER_DEGREE = 111_320;
const MIN_ROAD_CLEARANCE_METERS = 35;
const MIN_REQUEST_INTERVAL_MS = 1200;
const CURL_COMMAND = process.platform === "win32" ? "curl.exe" : "curl";
const execFileAsync = promisify(execFile);

const HUBS = [
  { id: "HUB-WFD", name: "Whitefield Fast Hub", lat: 12.9698, lng: 77.75 },
  { id: "HUB-KRM", name: "Koramangala Charge Bay", lat: 12.9352, lng: 77.6245 },
  { id: "HUB-ORR", name: "ORR Bellandur Depot", lat: 12.9279, lng: 77.6762 },
  { id: "HUB-ECY", name: "Electronic City Slow Hub", lat: 12.8456, lng: 77.6603 },
];

let lastRequestStartedAt = 0;

async function waitForRequestSlot() {
  const elapsed = Date.now() - lastRequestStartedAt;
  if (lastRequestStartedAt && elapsed < MIN_REQUEST_INTERVAL_MS) {
    await delay(MIN_REQUEST_INTERVAL_MS - elapsed);
  }
  lastRequestStartedAt = Date.now();
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const radians = Math.PI / 180;
  const deltaLat = (lat2 - lat1) * radians;
  const deltaLng = (lng2 - lng1) * radians;
  const haversine = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(deltaLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function distanceFromRoads(lat, lng, polylines) {
  const metersPerLongitudeDegree = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  let minimumDistance = Number.POSITIVE_INFINITY;

  for (const polyline of polylines) {
    for (let index = 0; index < polyline.length - 1; index += 1) {
      const start = polyline[index];
      const end = polyline[index + 1];
      const startX = (start[1] - lng) * metersPerLongitudeDegree;
      const startY = (start[0] - lat) * METERS_PER_DEGREE;
      const segmentX = (end[1] - start[1]) * metersPerLongitudeDegree;
      const segmentY = (end[0] - start[0]) * METERS_PER_DEGREE;
      const lengthSquared = segmentX ** 2 + segmentY ** 2;
      const projection = lengthSquared === 0
        ? 0
        : Math.max(0, Math.min(1, -(startX * segmentX + startY * segmentY) / lengthSquared));
      const offsetX = startX + projection * segmentX;
      const offsetY = startY + projection * segmentY;
      minimumDistance = Math.min(minimumDistance, Math.hypot(offsetX, offsetY));
    }
  }

  return minimumDistance;
}

async function queryBuildings(hub) {
  const query = `[out:json][timeout:60];way(around:300,${hub.lat},${hub.lng})["building"];out center;`;
  const errors = [];

  for (const endpoint of OVERPASS_URLS) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await waitForRequestSlot();
      try {
        const { stdout } = await execFileAsync(CURL_COMMAND, [
          "--fail",
          "--silent",
          "--show-error",
          "--max-time",
          "90",
          "--get",
          "--data-urlencode",
          `data=${query}`,
          "--user-agent",
          "outlier-ev-control-tower/1.0",
          endpoint,
        ], { maxBuffer: 64 * 1024 * 1024 });
        const data = JSON.parse(stdout);
        if (!Array.isArray(data.elements)) throw new Error("Overpass response has no elements array");
        return data.elements;
      } catch (error) {
        errors.push(`${endpoint} attempt ${attempt}: ${error.message}`);
        if (attempt < 2) await delay(1500);
      }
    }
  }

  throw new Error(`Overpass query failed for ${hub.id}: ${errors.join("; ")}`);
}

async function main() {
  const roadData = JSON.parse(await readFile(ROADS_PATH, "utf8"));
  const polylines = roadData.routes.map((route) => route.coordinates);
  const selections = {};

  for (const hub of HUBS) {
    const buildings = await queryBuildings(hub);
    const candidates = buildings
      .filter((element) => element.type === "way" && element.center)
      .map((element) => {
        const { lat, lon: lng } = element.center;
        return {
          osm_way_id: element.id,
          lat,
          lng,
          building: element.tags?.building ?? "yes",
          name: element.tags?.name ?? null,
          distance_from_original_m: Number(distanceMeters(hub.lat, hub.lng, lat, lng).toFixed(1)),
          road_clearance_m: Number(distanceFromRoads(lat, lng, polylines).toFixed(1)),
        };
      })
      .filter((candidate) =>
        candidate.distance_from_original_m <= 300
        && candidate.road_clearance_m >= MIN_ROAD_CLEARANCE_METERS
      )
      .sort((left, right) =>
        left.distance_from_original_m - right.distance_from_original_m
        || right.road_clearance_m - left.road_clearance_m
      );

    if (candidates.length === 0) {
      throw new Error(
        `No building centroid for ${hub.id} is within 300 m and at least ${MIN_ROAD_CLEARANCE_METERS} m from the road polylines.`
      );
    }

    selections[hub.id] = candidates[0];
    console.log(
      `${hub.id}: OSM way ${candidates[0].osm_way_id}, ${candidates[0].lat}, ${candidates[0].lng}; `
      + `${candidates[0].distance_from_original_m} m from hub, `
      + `${candidates[0].road_clearance_m} m from roads (${candidates.length} qualifying buildings)`
    );
  }

  const output = {
    source: "OpenStreetMap Overpass API (building way centers)",
    generated_at: new Date().toISOString(),
    minimum_road_clearance_m: MIN_ROAD_CLEARANCE_METERS,
    hubs: selections,
  };
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Saved verified building coordinates to ${OUTPUT_PATH}`);
}

main().catch((error) => {
  console.error(`[hub-buildings] ${error.message}`);
  process.exitCode = 1;
});
