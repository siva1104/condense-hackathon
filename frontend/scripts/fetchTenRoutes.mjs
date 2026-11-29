import { mkdir, writeFile } from "node:fs/promises";
import console from "node:console";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = path.join(SCRIPT_DIR, "..", "src", "data", "bengaluruRoutes10.json");
const ROUTER_URL = "https://router.project-osrm.org";
const MIN_REQUEST_INTERVAL_MS = 1200;

const CORRIDORS = [
  {
    vehicle_id: "BLR-EV-001",
    id: "electronic-city-hosur-road",
    corridor: "Electronic City Elevated Expressway (Hosur Rd)",
    terrain_profile: "Elevated Highway",
    operating_role: "High-Speed Express",
    initial_progress_fraction: 0.18,
    waypoints: [[77.6596, 12.8457], [77.6232, 12.9172]],
  },
  {
    vehicle_id: "BLR-EV-002",
    id: "whitefield-hoodi-itpl",
    corridor: "Whitefield Main Rd – Hoodi – ITPL",
    terrain_profile: "Suburban Tech Arterial",
    operating_role: "Heavy Cargo Delivery",
    initial_progress_fraction: 0.62,
    waypoints: [[77.7501, 12.9697], [77.7155, 12.9911], [77.7371, 12.9854]],
  },
  {
    vehicle_id: "BLR-EV-003",
    id: "orr-bellandur-marathahalli-mahadevapura",
    corridor: "Outer Ring Road (Bellandur – Marathahalli – Mahadevapura)",
    terrain_profile: "Congested Ring Corridor",
    operating_role: "Peak-Traffic Freight",
    initial_progress_fraction: 0.34,
    waypoints: [[77.6762, 12.9279], [77.6974, 12.9594], [77.6975, 12.9915]],
  },
  {
    vehicle_id: "BLR-EV-004",
    id: "koramangala-hsr-layout",
    corridor: "Koramangala 80ft Rd – HSR Layout",
    terrain_profile: "Dense Urban Grid",
    operating_role: "Multi-Stop Parcel Van",
    initial_progress_fraction: 0.71,
    waypoints: [[77.6245, 12.9352], [77.6318, 12.9265], [77.6389, 12.9116]],
  },
  {
    vehicle_id: "BLR-EV-005",
    id: "mg-road-indiranagar-old-airport",
    corridor: "MG Road – Indiranagar 100ft Rd – Old Airport Rd",
    terrain_profile: "City Center Stop-and-Go",
    operating_role: "Light Urban Courier",
    initial_progress_fraction: 0.23,
    waypoints: [[77.6069, 12.9759], [77.6408, 12.9784], [77.6388, 12.9604]],
  },
  {
    vehicle_id: "BLR-EV-006",
    id: "bannerghatta-gottigere",
    corridor: "Bannerghatta Main Rd – Gottigere",
    terrain_profile: "Hilly / Undulating Grade",
    operating_role: "High-Grade Climb Test",
    initial_progress_fraction: 0.59,
    waypoints: [[77.6008, 12.9165], [77.5971, 12.8662]],
  },
  {
    vehicle_id: "BLR-EV-007",
    id: "hebbal-ballari-road-airport",
    corridor: "Hebbal Flyover – Ballari Rd (Airport Corridor)",
    terrain_profile: "Fast Open Highway",
    operating_role: "Long-Range Shuttle",
    initial_progress_fraction: 0.41,
    waypoints: [[77.5970, 13.0357], [77.6067, 13.0783]],
  },
  {
    vehicle_id: "BLR-EV-008",
    id: "jayanagar-jp-nagar-banashankari",
    corridor: "Jayanagar 4th Block – JP Nagar – Banashankari",
    terrain_profile: "Residential Mixed Roads",
    operating_role: "Last-Mile E-Loader",
    initial_progress_fraction: 0.82,
    waypoints: [[77.5838, 12.9250], [77.5857, 12.9083], [77.5670, 12.9250]],
  },
  {
    vehicle_id: "BLR-EV-009",
    id: "sarjapur-karmelaram",
    corridor: "Sarjapur Main Rd – Karmelaram",
    terrain_profile: "Uneven Suburban Road",
    operating_role: "Low-SoC Hub Divert",
    initial_progress_fraction: 0.29,
    waypoints: [[77.6660, 12.9189], [77.6896, 12.9115]],
  },
  {
    vehicle_id: "BLR-EV-010",
    id: "whitefield-peenya-industrial-connector",
    corridor: "Whitefield Fast Hub / Peenya Industrial Connector",
    terrain_profile: "Depot / Charging Turnaround",
    operating_role: "Active Hub Charging",
    initial_progress_fraction: 0.67,
    waypoints: [[77.7495, 12.9699], [77.5666, 13.0303]],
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

function createRouteUrl(waypoints) {
  const coordinates = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(";");
  const options = new globalThis.URLSearchParams({
    overview: "full",
    geometries: "geojson",
    steps: "false",
    alternatives: "false",
  });
  return `${ROUTER_URL}/route/v1/driving/${coordinates}?${options}`;
}

async function fetchRoute(corridor) {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await waitForRequestSlot();
    try {
      const response = await globalThis.fetch(createRouteUrl(corridor.waypoints), {
        headers: { "User-Agent": "outlier-ev-control-tower-route-data/1.0" },
        signal: globalThis.AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);

      const result = await response.json();
      const route = result.routes?.[0];
      const coordinates = route?.geometry?.coordinates;
      if (result.code !== "Ok" || !Array.isArray(coordinates) || coordinates.length < 2) {
        throw new Error(`OSRM returned no full route geometry (${result.code ?? "missing code"})`);
      }

      const normalizedCoordinates = coordinates.map((coordinate) => {
        const [lng, lat] = coordinate;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          throw new Error("OSRM route geometry contains an invalid coordinate");
        }
        return [lat, lng];
      });
      return {
        vehicle_id: corridor.vehicle_id,
        id: corridor.id,
        corridor: corridor.corridor,
        terrain_profile: corridor.terrain_profile,
        operating_role: corridor.operating_role,
        initial_progress_fraction: corridor.initial_progress_fraction,
        source: "project-osrm",
        distance_m: route.distance,
        duration_s: route.duration,
        waypoints: result.waypoints.map((waypoint) => ({
          lat: waypoint.location[1],
          lng: waypoint.location[0],
        })),
        coordinates: normalizedCoordinates,
      };
    } catch (error) {
      lastError = error;
      if (attempt < 2) await delay(1500);
    }
  }
  throw new Error(`${corridor.vehicle_id} (${corridor.corridor}): ${lastError.message}`);
}

async function main() {
  const routes = [];
  for (const corridor of CORRIDORS) {
    const route = await fetchRoute(corridor);
    routes.push(route);
    console.log(`[routes] ${route.vehicle_id}: ${route.coordinates.length} road points, ${(route.distance_m / 1000).toFixed(1)} km`);
  }

  const output = {
    source: "OpenStreetMap road network via OSRM",
    generated_at: new Date().toISOString(),
    coordinate_order: "[latitude, longitude]",
    routes,
  };
  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`[routes] Saved ${routes.length} complete Bengaluru routes to ${OUTPUT_PATH}`);
}

main().catch((error) => {
  console.error(`[routes] ${error.message}`);
  process.exitCode = 1;
});
