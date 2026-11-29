import { useEffect, useRef } from "react";
import * as L from "leaflet";
import bengaluruHubBuildings from "../data/bengaluruHubBuildings.json";
import { escapeHtml, observeMapResize } from "../lib/mapMarkers";
import { getFleetRoute } from "../lib/fleetCurator";
import type { Hub, Vehicle } from "../types";
import {
  EmptyState,
  formatNumber,
  getVehicleOperationalState,
  getVehicleVisualState,
  isAtRisk,
  riskLevel,
  riskLevelLabel,
} from "./ui";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const NORMAL_VEHICLE_COLOR = "#3b82f6";
const CRITICAL_VEHICLE_COLOR = "#ef4444";
type HubBuilding = {
  lat: number;
  lng: number;
  parkingFront: { lat: number; lng: number };
  parkingBays: { lat: number; lng: number }[];
};
const HUB_BUILDINGS = bengaluruHubBuildings.hubs as Record<string, HubBuilding>;

const CAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4.5 13.2 6 8.7a2 2 0 0 1 1.9-1.4h8.2A2 2 0 0 1 18 8.7l1.5 4.5v3.7a1 1 0 0 1-1 1h-1v-1.3h-10v1.3h-1a1 1 0 0 1-1-1z"/><path fill="currentColor" d="m7.1 8.6-.9 2.8h11.6l-.9-2.8a.7.7 0 0 0-.7-.5H7.8a.7.7 0 0 0-.7.5Z"/><circle cx="7.5" cy="14.6" r="1" fill="currentColor"/><circle cx="16.5" cy="14.6" r="1" fill="currentColor"/></svg>';
const BOLT_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" style="flex-shrink:0;display:inline-block" aria-hidden="true"><path fill="currentColor" d="M13.5 2 5 13h5l-.5 9L19 10.5h-5z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" style="flex-shrink:0;display:inline-block" aria-hidden="true"><path fill="currentColor" d="M7 6h4v12H7zm6 0h4v12h-4z"/></svg>';

type RouteLayers = {
  completed: L.Polyline;
  remaining: L.Polyline;
  start: L.Marker;
  stop: L.Marker;
};

function hubAtBuilding(hub: Hub): Hub {
  const building = HUB_BUILDINGS[hub.id];
  return building ? { ...hub, lat: building.lat, lng: building.lng } : hub;
}

function vehicleIcon(vehicle: Vehicle, selected: boolean): L.DivIcon {
  const state = getVehicleVisualState(vehicle);
  const critical = isAtRisk(vehicle);
  const color = critical
    ? CRITICAL_VEHICLE_COLOR
    : state === "stopped"
      ? "#475569"
      : NORMAL_VEHICLE_COLOR;
  const classes = ["vehicle-marker", state, critical ? "critical" : "", selected ? "selected" : ""]
    .filter(Boolean)
    .join(" ");
  const badge = state === "charging"
    ? `<span class="marker-charging-badge marker-state-pill" aria-label="Charging">${BOLT_ICON}<span>CHG</span></span>`
    : state === "stopped"
      ? `<span class="vehicle-state-badge stopped marker-stopped-pill" aria-label="STOPPED">${PAUSE_ICON}<span>STOPPED</span></span>`
      : "";

  return L.divIcon({
    className: "outlier-marker-host",
    html: `<span class="vehicle-marker-canvas"><span class="vehicle-marker-wrap ${state}">${badge}<span class="${classes}" style="color:${color}">${CAR_ICON}</span></span></span>`,
    iconSize: [124, 76],
    iconAnchor: [62, 57],
    popupAnchor: [0, -60],
  });
}

function hubIcon(selected: boolean): L.DivIcon {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20V8.5L12 3l8.5 5.5V20H3.5Z" fill="none" stroke="#fff" stroke-linejoin="round" stroke-width="1.7"/><path d="M13 7.5 8.5 14h3l-.5 3.5 5-6.5h-3.2z" fill="#fff"/><path d="M6.5 20v-3h2v3m7 0v-3h2v3" fill="none" stroke="#fff" stroke-width="1.4"/></svg>';
  return L.divIcon({
    className: "outlier-marker-host",
    html: `<span class="hub-marker${selected ? " selected" : ""}">${icon}</span>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -18],
  });
}

function vehicleStatusMarkup(vehicle: Vehicle): string {
  const state = getVehicleOperationalState(vehicle);
  if (state === "charging") {
    return `<span class="ev-popup-pill charging">${BOLT_ICON}<span>Charging</span></span>`;
  }
  if (state === "resting") {
    return '<span class="ev-popup-pill resting">Trip Completed · Taking Rest</span>';
  }
  if (state === "stopped") {
    return '<span class="ev-popup-pill stopped">Stopped</span>';
  }
  return `<span class="ev-popup-pill moving">Moving · ${formatNumber(vehicle.speed_kmph, 1)} km/h</span>`;
}

function popupSocMarkup(vehicle: Vehicle, charging: boolean): string {
  const percentage = Math.max(0, Math.min(100, vehicle.soc_pct));
  return `<section class="ev-popup-soc"><div class="ev-popup-soc-heading"><span>Battery SoC</span><strong class="tabular">${formatNumber(vehicle.soc_pct, 1)}%</strong></div><div class="ev-popup-soc-track"><span class="ev-popup-soc-fill${charging ? " charging" : ""}" style="width:${percentage}%"></span></div></section>`;
}

function popupRow(label: string, value: string, className = ""): string {
  return `<div class="ev-popup-row${className ? ` ${className}` : ""}"><span>${label}</span><strong>${value}</strong></div>`;
}

function vehiclePopupContent(vehicle: Vehicle, hubs: Hub[]): string {
  const state = getVehicleOperationalState(vehicle);
  const status = vehicleStatusMarkup(vehicle);
  const soc = popupSocMarkup(vehicle, state === "charging");
  const level = riskLevel(vehicle);
  let rows: string;

  if (state === "charging") {
    const hub = hubs.find((candidate) => candidate.id === vehicle.current_hub_id)
      ?? dockingHub(vehicle, hubs);
    rows = hub ? popupRow("Charging at", escapeHtml(hub.name)) : "";
    rows += vehicle.remaining_route_km > 0.2 && vehicle.trip_status !== "ARRIVED"
      ? popupRow("Destination", `${formatNumber(vehicle.remaining_route_km, 1)} km left`)
      : popupRow("Trip Status", "Completed · Taking Rest");
    rows += vehicle.pack_temp_c >= 48
      ? popupRow("Thermal Warning", `${formatNumber(vehicle.pack_temp_c, 1)}°C`, "warning")
      : popupRow("Pack Temp", `${formatNumber(vehicle.pack_temp_c, 1)}°C`);
  } else if (state === "resting") {
    rows = popupRow("Cargo", "Unloaded (0 kg)")
      + popupRow("Pack Temp", `${formatNumber(vehicle.pack_temp_c, 1)}°C`);
  } else if (state === "stopped") {
    rows = popupRow("Destination", `${formatNumber(vehicle.remaining_route_km, 1)} km left to destination`)
      + popupRow("True Range", `${formatNumber(vehicle.true_range_km, 1)} km`);
  } else {
    rows = popupRow("True Range", `${formatNumber(vehicle.true_range_km, 1)} km`)
      + popupRow("Destination", `${formatNumber(vehicle.remaining_route_km, 1)} km left`)
      + popupRow(
        "Risk Score",
        `${formatNumber(vehicle.risk_score)}/100 · ${escapeHtml(riskLevelLabel(level))}`,
        level === "critical" || level === "thermal" || level === "range" ? "warning" : "",
      );
  }

  return `<div class="ev-popup"><header class="ev-popup-header"><strong>${escapeHtml(vehicle.vehicle_id)}</strong>${status}</header>${soc}<div class="ev-popup-details">${rows}</div></div>`;
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = Math.PI / 180;
  const latitudeDelta = (lat2 - lat1) * radians;
  const longitudeDelta = (lng2 - lng1) * radians;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function dockingHub(vehicle: Vehicle, hubs: Hub[]): Hub | null {
  const state = getVehicleVisualState(vehicle);
  if (state !== "charging" && state !== "stopped") return null;

  const currentHub = hubs.find((hub) => hub.id === vehicle.current_hub_id);
  if (currentHub) return currentHub;

  const nearestHub = hubs
    .map((hub) => ({ hub, distance: distanceMeters(vehicle.lat, vehicle.lng, hub.lat, hub.lng) }))
    .sort((left, right) => left.distance - right.distance)[0];
  if (!nearestHub) return null;
  return state === "charging" || nearestHub.distance <= 35 ? nearestHub.hub : null;
}

function dockedPositions(vehicles: Vehicle[], hubs: Hub[]): Map<string, [number, number]> {
  const groupedVehicles = new Map<string, { hub: Hub; vehicles: Vehicle[] }>();
  vehicles.forEach((vehicle) => {
    const hub = dockingHub(vehicle, hubs);
    if (!hub) return;
    const group = groupedVehicles.get(hub.id) ?? { hub, vehicles: [] };
    group.vehicles.push(vehicle);
    groupedVehicles.set(hub.id, group);
  });

  const positions = new Map<string, [number, number]>();
  groupedVehicles.forEach(({ hub, vehicles: dockedVehicles }) => {
    const sortedVehicles = [...dockedVehicles].sort((left, right) => left.vehicle_id.localeCompare(right.vehicle_id));
    const bays = HUB_BUILDINGS[hub.id]?.parkingBays ?? [];
    if (bays.length === 0) return;
    sortedVehicles.forEach((vehicle, index) => {
      const bay = bays[index % bays.length];
      if (bay) positions.set(vehicle.vehicle_id, [bay.lat, bay.lng]);
    });
  });
  return positions;
}

function positionChanged(marker: L.Marker, lat: number, lng: number): boolean {
  const current = marker.getLatLng();
  return current.lat !== lat || current.lng !== lng;
}

function splitRouteAtProgress(
  coordinates: [number, number][],
  progressFraction: number,
): { completed: [number, number][]; remaining: [number, number][] } {
  if (progressFraction <= 0) return { completed: [], remaining: coordinates };
  if (progressFraction >= 1) return { completed: coordinates, remaining: [] };
  const segmentLengths = coordinates.slice(1).map((point, index) => distanceMeters(
    coordinates[index][0],
    coordinates[index][1],
    point[0],
    point[1],
  ));
  const totalLength = segmentLengths.reduce((sum, length) => sum + length, 0);
  const targetLength = totalLength * progressFraction;
  const completed = [coordinates[0]];
  let traversed = 0;
  for (let index = 0; index < segmentLengths.length; index += 1) {
    const segmentLength = segmentLengths[index];
    if (traversed + segmentLength >= targetLength) {
      const ratio = segmentLength === 0 ? 0 : (targetLength - traversed) / segmentLength;
      const splitPoint: [number, number] = [
        coordinates[index][0] + (coordinates[index + 1][0] - coordinates[index][0]) * ratio,
        coordinates[index][1] + (coordinates[index + 1][1] - coordinates[index][1]) * ratio,
      ];
      completed.push(splitPoint);
      return {
        completed,
        remaining: [splitPoint, ...coordinates.slice(index + 1)],
      };
    }
    completed.push(coordinates[index + 1]);
    traversed += segmentLength;
  }
  return { completed: coordinates, remaining: [] };
}

function hubPopupContent(hub: Hub, vehicles: Vehicle[], hubs: Hub[]): string {
  const vehicleIds = new Set(hub.vehicles_inside);
  vehicles.forEach((vehicle) => {
    const assignedHub = dockingHub(vehicle, hubs);
    if (
      vehicle.current_hub_id === hub.id
      || assignedHub?.id === hub.id
      || distanceMeters(vehicle.lat, vehicle.lng, hub.lat, hub.lng) <= 500
    ) {
      vehicleIds.add(vehicle.vehicle_id);
    }
  });
  const vehicleList = [...vehicleIds].sort().map((id) => `<li>${escapeHtml(id)}</li>`).join("");
  return `<div class="outlier-popup-content"><strong class="popup-title">${escapeHtml(hub.name)}</strong><dl><div><dt>Charging Capacity</dt><dd class="tabular">${formatNumber(hub.max_kw, 1)} kW</dd></div><div><dt>Covered Status</dt><dd>${hub.covered ? "Covered bay" : "Open"}</dd></div><div><dt>Charging / inside 500 m</dt><dd class="tabular">${formatNumber(vehicleIds.size)} vehicles</dd></div></dl><ul class="hub-popup-vehicles">${vehicleList || "<li>None</li>"}</ul></div>`;
}

function closeMarkerPopups(vehicleMarkers: Map<string, L.Marker>, hubMarkers: Map<string, L.Marker>): void {
  vehicleMarkers.forEach((marker) => marker.closePopup());
  hubMarkers.forEach((marker) => marker.closePopup());
}

export function LeafletMap({
  vehicles,
  hubs,
  selectedVehicleId,
  selectedHubId = null,
  onSelectVehicle,
  onSelectHub,
  pickMode,
  onMapPick,
}: {
  vehicles: Vehicle[];
  hubs: Hub[];
  selectedVehicleId: string | null;
  selectedHubId?: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectHub?: (hubId: string) => void;
  pickMode: "start" | "stop" | null;
  onMapPick: (lat: number, lng: number) => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const vehicleLayer = useRef<L.LayerGroup | null>(null);
  const hubLayer = useRef<L.LayerGroup | null>(null);
  const routeLayers = useRef<RouteLayers | null>(null);
  const vehicleMarkers = useRef<Map<string, L.Marker>>(new Map());
  const vehicleIconStates = useRef<Map<string, string>>(new Map());
  const vehiclePopupContents = useRef<Map<string, string>>(new Map());
  const hubMarkers = useRef<Map<string, L.Marker>>(new Map());
  const hubIconStates = useRef<Map<string, boolean>>(new Map());
  const hubPopupContents = useRef<Map<string, string>>(new Map());
  const selectVehicleRef = useRef(onSelectVehicle);
  const selectHubRef = useRef(onSelectHub);
  const pickModeRef = useRef(pickMode);
  const mapPickRef = useRef(onMapPick);

  selectVehicleRef.current = onSelectVehicle;
  selectHubRef.current = onSelectHub;
  pickModeRef.current = pickMode;
  mapPickRef.current = onMapPick;

  useEffect(() => {
    const container = mapElement.current;
    if (!container) return;
    const vehicleMarkerCollection = vehicleMarkers.current;
    const vehicleIconStateCollection = vehicleIconStates.current;
    const vehiclePopupContentCollection = vehiclePopupContents.current;
    const hubMarkerCollection = hubMarkers.current;
    const hubIconStateCollection = hubIconStates.current;
    const hubPopupContentCollection = hubPopupContents.current;

    const map = L.map(container, {
      center: [12.935, 77.69],
      zoom: 11,
      zoomControl: false,
      preferCanvas: true,
    });
    mapInstance.current = map;
    L.tileLayer(TILE_URL, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
      className: "dark-map-tiles",
    }).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    hubLayer.current = L.layerGroup().addTo(map);
    vehicleLayer.current = L.layerGroup().addTo(map);
    map.on("click", (event: L.LeafletMouseEvent) => {
      if (pickModeRef.current) mapPickRef.current(event.latlng.lat, event.latlng.lng);
    });
    const stopObservingResize = observeMapResize(container, () => map);

    return () => {
      stopObservingResize();
      routeLayers.current = null;
      vehicleMarkerCollection.clear();
      vehicleIconStateCollection.clear();
      vehiclePopupContentCollection.clear();
      hubMarkerCollection.clear();
      hubIconStateCollection.clear();
      hubPopupContentCollection.clear();
      map.remove();
      mapInstance.current = null;
      vehicleLayer.current = null;
      hubLayer.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstance.current;
    const selectedVehicle = vehicles.find((vehicle) => vehicle.vehicle_id === selectedVehicleId && vehicle.is_custom);
    const coordinates = selectedVehicle?.route_coordinates;
    const routeDistanceKm = selectedVehicle?.route_distance_km;
    const startPoint = selectedVehicle?.start_point;
    const stopPoint = selectedVehicle?.stop_point;
    if (
      !map || !selectedVehicle || !coordinates || coordinates.length < 2
      || typeof routeDistanceKm !== "number" || !startPoint || !stopPoint
    ) {
      if (routeLayers.current) {
        routeLayers.current.completed.remove();
        routeLayers.current.remaining.remove();
        routeLayers.current.start.remove();
        routeLayers.current.stop.remove();
        routeLayers.current = null;
      }
      return;
    }

    if (!routeLayers.current) {
      const startIcon = L.divIcon({
        className: "route-pin-host",
        html: '<span class="route-pin start">A</span>',
        iconSize: [25, 25],
        iconAnchor: [12, 12],
      });
      const stopIcon = L.divIcon({
        className: "route-pin-host",
        html: '<span class="route-pin stop">B</span>',
        iconSize: [25, 25],
        iconAnchor: [12, 12],
      });
      routeLayers.current = {
        completed: L.polyline([], { color: "#9ca3af", opacity: 0.6, weight: 3 }).addTo(map),
        remaining: L.polyline([], { color: "#3b82f6", opacity: 0.9, weight: 3, dashArray: "7 7" }).addTo(map),
        start: L.marker([startPoint.lat, startPoint.lng], { icon: startIcon, interactive: false }).addTo(map),
        stop: L.marker([stopPoint.lat, stopPoint.lng], { icon: stopIcon, interactive: false }).addTo(map),
      };
    }

    const progressFraction = routeDistanceKm > 0
      ? Math.max(0, Math.min(1, (selectedVehicle.route_progress_km ?? 0) / routeDistanceKm))
      : 1;
    const paths = splitRouteAtProgress(coordinates, progressFraction);
    const layers = routeLayers.current;
    layers.completed.setLatLngs(paths.completed.length > 1 ? paths.completed : []);
    layers.remaining.setLatLngs(paths.remaining.length > 1 ? paths.remaining : []);
    layers.start.setLatLng([startPoint.lat, startPoint.lng]);
    layers.stop.setLatLng([stopPoint.lat, stopPoint.lng]);
  }, [selectedVehicleId, vehicles]);

  useEffect(() => {
    const layer = hubLayer.current;
    if (!layer) return;
    const mapHubs = hubs.map(hubAtBuilding);
    const activeHubIds = new Set<string>();
    mapHubs.forEach((hub) => {
      activeHubIds.add(hub.id);
      const popupContent = hubPopupContent(hub, vehicles, mapHubs);
      hubPopupContents.current.set(hub.id, popupContent);
      const selected = hub.id === selectedHubId;
      let marker = hubMarkers.current.get(hub.id);
      if (!marker) {
        marker = L.marker([hub.lat, hub.lng], {
          icon: hubIcon(selected),
          keyboard: true,
          title: `${hub.name} charging station`,
          alt: `${hub.name} charging station`,
          zIndexOffset: 500,
        })
          .on("click", () => {
            closeMarkerPopups(vehicleMarkers.current, hubMarkers.current);
            selectHubRef.current?.(hub.id);
          })
          .bindPopup(
            () => hubPopupContents.current.get(hub.id) ?? popupContent,
            { className: "outlier-popup", autoPan: false, keepInView: false, closeButton: true, closeOnClick: true },
          )
          .addTo(layer);
        hubMarkers.current.set(hub.id, marker);
        hubIconStates.current.set(hub.id, selected);
      } else {
        if (positionChanged(marker, hub.lat, hub.lng)) marker.setLatLng([hub.lat, hub.lng]);
        if (hubIconStates.current.get(hub.id) !== selected) {
          marker.setIcon(hubIcon(selected));
          hubIconStates.current.set(hub.id, selected);
        }
        if (marker.isPopupOpen()) marker.getPopup()?.setContent(popupContent);
      }
    });

    hubMarkers.current.forEach((marker, id) => {
      if (!activeHubIds.has(id)) {
        marker.remove();
        hubMarkers.current.delete(id);
        hubIconStates.current.delete(id);
        hubPopupContents.current.delete(id);
      }
    });
  }, [hubs, selectedHubId, vehicles]);

  useEffect(() => {
    const layer = vehicleLayer.current;
    if (!layer) return;
    const mapHubs = hubs.map(hubAtBuilding);
    const docked = dockedPositions(vehicles, mapHubs);
    const activeVehicleIds = new Set<string>();
    vehicles.forEach((vehicle) => {
      const id = vehicle.vehicle_id;
      const route = vehicle.is_custom ? undefined : getFleetRoute(id);
      if (!vehicle.is_custom && (!route || route.id !== vehicle.fleet_route_id)) return;
      const selected = id === selectedVehicleId;
      const critical = isAtRisk(vehicle);
      const state = getVehicleVisualState(vehicle);
      const iconState = `${critical}:${selected}:${state}`;
      const position = docked.get(id) ?? [vehicle.lat, vehicle.lng];
      activeVehicleIds.add(id);
      const popupContent = vehiclePopupContent(vehicle, mapHubs);
      vehiclePopupContents.current.set(id, popupContent);
      let marker = vehicleMarkers.current.get(id);

      if (!marker) {
        marker = L.marker(position, {
          icon: vehicleIcon(vehicle, selected),
          keyboard: true,
          title: id,
          alt: id,
          zIndexOffset: critical ? 600 : state === "charging" ? 550 : state === "stopped" ? 200 : 100,
        })
          .on("click", () => {
            closeMarkerPopups(vehicleMarkers.current, hubMarkers.current);
            selectVehicleRef.current(id);
          })
          .bindPopup(
            () => vehiclePopupContents.current.get(id) ?? popupContent,
            { className: "ev-leaflet-popup", autoPan: false, keepInView: false, closeButton: true, closeOnClick: true },
          )
          .addTo(layer);
        vehicleMarkers.current.set(id, marker);
        vehicleIconStates.current.set(id, iconState);
      } else {
        if (positionChanged(marker, position[0], position[1])) marker.setLatLng(position);
        if (vehicleIconStates.current.get(id) !== iconState) {
          marker.setIcon(vehicleIcon(vehicle, selected));
          vehicleIconStates.current.set(id, iconState);
        }
        marker.setZIndexOffset(critical ? 600 : state === "charging" ? 550 : state === "stopped" ? 200 : 100);
        if (marker.isPopupOpen()) marker.getPopup()?.setContent(popupContent);
      }
    });

    vehicleMarkers.current.forEach((marker, id) => {
      if (!activeVehicleIds.has(id)) {
        marker.remove();
        vehicleMarkers.current.delete(id);
        vehicleIconStates.current.delete(id);
        vehiclePopupContents.current.delete(id);
      }
    });
  }, [hubs, selectedVehicleId, vehicles]);

  return (
    <div className="map-frame leaflet-map-wrapper">
      <div className="leaflet-map" ref={mapElement} aria-label="Interactive Bengaluru EV fleet map" />
      {vehicles.length === 0 && hubs.length === 0 && (
        <div className="map-empty">
          <EmptyState title="Waiting for live positions" detail="Vehicle and charging station markers will appear when telemetry arrives." />
        </div>
      )}
      <div className="map-coordinate tabular">12.935° N&nbsp; 77.690° E</div>
    </div>
  );
}
