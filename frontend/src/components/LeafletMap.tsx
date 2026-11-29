import { useEffect, useRef } from "react";
import * as L from "leaflet";
<<<<<<< HEAD
import type { Hub, Theme, Vehicle } from "../types";
import { EmptyState, riskLevel, riskLevelLabel } from "./ui";
import {
  escapeHtml,
  hubGeofenceRadiusMeters,
  hubMarkerHtml,
  hubPopupHtml,
  legendEntries,
  observeMapResize,
  vehicleMarkerHtml,
  vehiclePopupHtml,
} from "../lib/mapMarkers";
=======
import bengaluruRoads from "../data/bengaluruRoads.json";
import { snapToNearestRoad } from "../lib/roadSnap";
import type { Hub, Vehicle } from "../types";
import { EmptyState, formatNumber, getVehicleVisualState, isAtRisk } from "./ui";
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const NORMAL_VEHICLE_COLOR = "#3b82f6";
const CRITICAL_VEHICLE_COLOR = "#ef4444";
const HUB_COLOR = "#10b981";
const METERS_PER_DEGREE = 111_320;
const ROAD_POLYLINES = bengaluruRoads.routes.map((route) => route.coordinates);
const HUB_BUILDING_COORDINATES: Record<string, Pick<Hub, "lat" | "lng">> = {
  "HUB-WFD": { lat: 12.9698913, lng: 77.7495283 },
  "HUB-KRM": { lat: 12.9354854, lng: 77.6243304 },
  "HUB-ORR": { lat: 12.927616, lng: 77.6763605 },
  "HUB-ECY": { lat: 12.845743, lng: 77.6595703 },
};
const BOLT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M13.5 2 5 13h5l-.5 9L19 10.5h-5z"/></svg>';
const CHARGING_BADGE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.5 2 5 13h5l-.5 9L19 10.5h-5z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M7 6h4v12H7zm6 0h4v12h-4z"/></svg>';

<<<<<<< HEAD
=======
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function isChargingVehicle(vehicle: Vehicle): boolean {
  return getVehicleVisualState(vehicle) === "charging";
}

function isCriticalVehicle(vehicle: Vehicle): boolean {
  return isAtRisk(vehicle);
}

function hubAtBuilding(hub: Hub): Hub {
  const coordinates = HUB_BUILDING_COORDINATES[hub.id];
  return coordinates ? { ...hub, ...coordinates } : hub;
}

function markerStateMarkup(vehicle: Vehicle): string {
  const state = getVehicleVisualState(vehicle);
  if (state === "charging") {
    return `<span class="marker-charging-badge marker-state-pill" aria-label="Charging">${CHARGING_BADGE_ICON}<span>CHG</span></span>`;
  }
  if (state === "stopped") {
    return `<span class="vehicle-state-badge stopped marker-stopped-pill" aria-label="STOPPED">${PAUSE_ICON}<span>STOPPED</span></span>`;
  }
  return "";
}

function vehicleStatusMarkup(vehicle: Vehicle): string {
  const state = getVehicleVisualState(vehicle);
  if (state === "charging") {
    return `<span class="vehicle-state-badge charging">${BOLT_ICON}<span>CHARGING</span></span>`;
  }
  if (state === "stopped") {
    return `<span class="vehicle-state-badge stopped">${PAUSE_ICON}<span>STOPPED</span></span>`;
  }
  const critical = isCriticalVehicle(vehicle);
  return `<span class="vehicle-state-badge moving${critical ? " critical" : ""}"><i></i><span>MOVING · ${formatNumber(vehicle.speed_kmph, 1)} km/h</span></span>`;
}

function vehicleIcon(vehicle: Vehicle, selected: boolean): L.DivIcon {
  const state = getVehicleVisualState(vehicle);
  const critical = isCriticalVehicle(vehicle);
  const color = critical ? CRITICAL_VEHICLE_COLOR : NORMAL_VEHICLE_COLOR;
  const classes = ["vehicle-marker", state, critical ? "critical" : "", selected ? "selected" : ""]
    .filter(Boolean)
    .join(" ");
  const icon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M4.5 13.2 6 8.7a2 2 0 0 1 1.9-1.4h8.2A2 2 0 0 1 18 8.7l1.5 4.5v3.7a1 1 0 0 1-1 1h-1v-1.3h-10v1.3h-1a1 1 0 0 1-1-1z"/><path fill="${color}" d="m7.1 8.6-.9 2.8h11.6l-.9-2.8a.7.7 0 0 0-.7-.5H7.8a.7.7 0 0 0-.7.5Z"/><circle cx="7.5" cy="14.6" r="1" fill="${color}"/><circle cx="16.5" cy="14.6" r="1" fill="${color}"/></svg>`;
  const statusMarkup = markerStateMarkup(vehicle);
  return L.divIcon({
    className: "outlier-marker-host",
    html: `<span class="vehicle-marker-canvas">${state === "stopped" ? statusMarkup : ""}<span class="vehicle-marker-wrap ${state}">${state === "charging" ? statusMarkup : ""}<span class="${classes}">${icon}</span></span></span>`,
    iconSize: [124, 76],
    iconAnchor: [62, 57],
    popupAnchor: [0, -60],
  });
}

function hubIcon(): L.DivIcon {
  const icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 20V8.5L12 3l8.5 5.5V20H3.5Z" fill="none" stroke="#fff" stroke-linejoin="round" stroke-width="1.7"/><path d="M13 7.5 8.5 14h3l-.5 3.5 5-6.5h-3.2z" fill="#fff"/><path d="M6.5 20v-3h2v3m7 0v-3h2v3" fill="none" stroke="#fff" stroke-width="1.4"/></svg>';
  return L.divIcon({
    className: "outlier-marker-host",
    html: `<span class="hub-marker">${icon}</span>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -18],
  });
}

function vehiclePopupContent(vehicle: Vehicle): string {
  const critical = isCriticalVehicle(vehicle);
  return `<div class="outlier-popup-content"><strong class="popup-title">${escapeHtml(vehicle.vehicle_id)}</strong>${vehicleStatusMarkup(vehicle)}<dl><div><dt>Battery SoC</dt><dd class="tabular">${formatNumber(vehicle.soc_pct, 1)}%</dd></div><div><dt>True Range</dt><dd class="tabular">${formatNumber(vehicle.true_range_km, 1)} km</dd></div><div><dt>Risk Score</dt><dd class="popup-risk${critical ? " critical" : ""} tabular">${formatNumber(vehicle.risk_score)}/100</dd></div></dl></div>`;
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
  const charging = isChargingVehicle(vehicle);
  if (!charging && state !== "stopped") return null;

  const currentHub = hubs.find((hub) => hub.id === vehicle.current_hub_id);
  if (currentHub) return currentHub;

  const nearestHub = hubs
    .map((hub) => ({ hub, distance: distanceMeters(vehicle.lat, vehicle.lng, hub.lat, hub.lng) }))
    .sort((left, right) => left.distance - right.distance)[0];
  if (!nearestHub) return null;
  return charging || nearestHub.distance <= 500 ? nearestHub.hub : null;
}

function stableHash(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16_777_619);
  }
  return hash >>> 0;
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
    dockedVehicles.forEach((vehicle) => {
      const offset = stableHash(vehicle.vehicle_id);
      const angle = (offset / 4_294_967_296) * Math.PI * 2;
      const radiusMeters = 18 + (offset % 701) / 100;
      const lat = hub.lat + (radiusMeters * Math.cos(angle)) / METERS_PER_DEGREE;
      const lng = hub.lng + (radiusMeters * Math.sin(angle))
        / (METERS_PER_DEGREE * Math.cos(hub.lat * Math.PI / 180));
      positions.set(vehicle.vehicle_id, [lat, lng]);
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

function closeMarkerPopups(vehicleMarkers: Map<string, L.Marker>, hubMarkers: Map<string, L.Marker>): void {
  vehicleMarkers.forEach((marker) => marker.closePopup());
  hubMarkers.forEach((marker) => marker.closePopup());
}

>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
export function LeafletMap({
  vehicles,
  hubs,
  selectedVehicleId,
<<<<<<< HEAD
  selectedHubId = null,
  theme,
  onSelectVehicle,
  onSelectHub,
=======
  onSelectVehicle,
  pickMode,
  onMapPick,
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
}: {
  vehicles: Vehicle[];
  hubs: Hub[];
  selectedVehicleId: string | null;
<<<<<<< HEAD
  selectedHubId?: string | null;
  theme: Theme;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectHub?: (hubId: string) => void;
=======
  onSelectVehicle: (vehicleId: string) => void;
  pickMode: "start" | "stop" | null;
  onMapPick: (lat: number, lng: number) => void;
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const vehicleLayer = useRef<L.LayerGroup | null>(null);
  const hubLayer = useRef<L.LayerGroup | null>(null);
<<<<<<< HEAD
  const vehicleMarkers = useRef<Map<string, L.Marker>>(new Map());
  const hubMarkers = useRef<Map<string, L.Marker>>(new Map());
  const selectVehicleRef = useRef(onSelectVehicle);
  const selectHubRef = useRef(onSelectHub);

  selectVehicleRef.current = onSelectVehicle;
  selectHubRef.current = onSelectHub;
=======
  const routeLayers = useRef<{
    completed: L.Polyline;
    remaining: L.Polyline;
    start: L.Marker;
    stop: L.Marker;
  } | null>(null);
  const vehicleMarkers = useRef<Map<string, L.Marker>>(new Map());
  const vehicleIconStates = useRef<Map<string, string>>(new Map());
  const hubMarkers = useRef<Map<string, L.Marker>>(new Map());
  const geofenceCircles = useRef<Map<string, L.Circle>>(new Map());
  const selectRef = useRef(onSelectVehicle);
  const pickModeRef = useRef(pickMode);
  const mapPickRef = useRef(onMapPick);

  selectRef.current = onSelectVehicle;
  pickModeRef.current = pickMode;
  mapPickRef.current = onMapPick;
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)

  useEffect(() => {
    if (!mapElement.current) return;
    const vehicleMarkerCollection = vehicleMarkers.current;
    const vehicleIconStateCollection = vehicleIconStates.current;
    const hubMarkerCollection = hubMarkers.current;
    const geofenceCollection = geofenceCircles.current;

    const map = L.map(mapElement.current, {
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
<<<<<<< HEAD
    vehicleLayer.current = L.layerGroup().addTo(map);

    // Legend lives inside the map so vehicle and charging-station symbols stay self-explanatory.
    // Entries are grouped so the two marker families (cars vs charging stations) are unmistakable.
    const legend = new L.Control({ position: "topright" });
    legend.onAdd = () => {
      const container = L.DomUtil.create("div", "map-legend-card");
      container.setAttribute("role", "note");
      container.setAttribute("aria-label", "Map legend");
      const entries = legendEntries();
      const renderEntry = (entry: (typeof entries)[number]) =>
        `<li><i class="${entry.swatch}" aria-hidden="true"></i><span>${escapeHtml(entry.label)}</span></li>`;
      const vehicleEntries = entries.filter((entry) => entry.key.startsWith("vehicle-"));
      const stationEntries = entries.filter((entry) => entry.key.startsWith("hub-"));
      const geofenceEntries = entries.filter((entry) => entry.key === "geofence");
      container.innerHTML = '<p class="map-legend-title">Map legend</p>'
        + `<p class="map-legend-group">EV vehicles</p><ul>${vehicleEntries.map(renderEntry).join("")}</ul>`
        + `<p class="map-legend-group">Charging stations</p><ul>${[...stationEntries, ...geofenceEntries].map(renderEntry).join("")}</ul>`;
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);
      return container;
    };
    legend.addTo(map);
=======
    map.on("click", (event: L.LeafletMouseEvent) => {
      if (pickModeRef.current) mapPickRef.current(event.latlng.lat, event.latlng.lng);
    });
    const container = mapElement.current;
    const resizeObserver = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    resizeObserver.observe(container);
    const frame = window.requestAnimationFrame(() => map.invalidateSize({ animate: false }));
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)

    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(frame);
      routeLayers.current = null;
      mapInstance.current = null;
      map.remove();
      mapInstance.current = null;
      vehicleLayer.current = null;
      hubLayer.current = null;
<<<<<<< HEAD
      vehicleMarkers.current.clear();
      hubMarkers.current.clear();
=======
      vehicleMarkerCollection.clear();
      vehicleIconStateCollection.clear();
      hubMarkerCollection.clear();
      geofenceCollection.clear();
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
    };
  }, []);

  // Keep Leaflet's internal size in sync with the container: the map card now grows
  // to fill its grid cell, so tiles must be re-measured whenever the box resizes
  // (otherwise blank strips appear along the bottom/right edge). A single rAF pass
  // on mount handles the initial layout before the first observer callback fires.
  useEffect(() => {
    const container = mapElement.current;
    if (!container) return;

    return observeMapResize(container, () => mapInstance.current);
  }, []);

  // Charging stations: green pin markers, geofence ring, hub popup on click.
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
<<<<<<< HEAD
    layer.clearLayers();
    hubMarkers.current.clear();

    const contrastColor = theme === "dark" ? "#fafafa" : "#09090b";
    const radius = hubGeofenceRadiusMeters();

    hubs.forEach((hub) => {
      L.circle([hub.lat, hub.lng], {
        radius,
        color: contrastColor,
        weight: 1,
        opacity: 0.6,
        fillColor: "#22c55e",
        fillOpacity: 0.06,
        interactive: false,
      }).addTo(layer);
=======

    const mapHubs = hubs.map(hubAtBuilding);
    const activeHubIds = new Set<string>();
    mapHubs.forEach((hub) => {
      activeHubIds.add(hub.id);
      let circle = geofenceCircles.current.get(hub.id);
      if (!circle) {
        circle = L.circle([hub.lat, hub.lng], {
          radius: 500,
          color: HUB_COLOR,
          weight: 1,
          opacity: 0.62,
          fillColor: HUB_COLOR,
          fillOpacity: 0.08,
        }).addTo(layer);
        geofenceCircles.current.set(hub.id, circle);
      } else {
        circle.setLatLng([hub.lat, hub.lng]);
      }

      const popupContent = hubPopupContent(hub, vehicles, mapHubs);
      let marker = hubMarkers.current.get(hub.id);
      if (!marker) {
        marker = L.marker([hub.lat, hub.lng], {
          icon: hubIcon(),
          keyboard: true,
          title: hub.name,
          zIndexOffset: 400,
        })
          .on("click", () => closeMarkerPopups(vehicleMarkers.current, hubMarkers.current))
          .bindPopup(popupContent, { className: "outlier-popup", autoPanPadding: [16, 16] })
          .addTo(layer);
        hubMarkers.current.set(hub.id, marker);
      } else {
        if (positionChanged(marker, hub.lat, hub.lng)) marker.setLatLng([hub.lat, hub.lng]);
        marker.setPopupContent(popupContent);
      }
    });

    geofenceCircles.current.forEach((circle, id) => {
      if (!activeHubIds.has(id)) {
        circle.remove();
        geofenceCircles.current.delete(id);
      }
    });
    hubMarkers.current.forEach((marker, id) => {
      if (!activeHubIds.has(id)) {
        marker.remove();
        hubMarkers.current.delete(id);
      }
    });
  }, [hubs, vehicles]);
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)

      const selected = hub.id === selectedHubId;
      const marker = L.marker([hub.lat, hub.lng], {
        icon: L.divIcon({
          className: "map-marker-host",
          html: hubMarkerHtml(hub, selected),
          iconSize: [26, 32],
          iconAnchor: [13, 32],
          popupAnchor: [0, -30],
        }),
        keyboard: true,
        title: `${hub.name} charging station`,
        alt: `${hub.name} charging station`,
        zIndexOffset: 500,
      });
      marker.bindTooltip(
        `<strong>${escapeHtml(hub.name)}</strong><br>${hub.covered ? "Covered" : "Not covered"} · ${hub.max_kw} kW capacity`,
        { direction: "top", offset: [0, -26], className: "outlier-tooltip" },
      );
      marker.bindPopup(hubPopupHtml(hub), { className: "map-popup-shell", maxWidth: 280 });
      marker.on("click", () => selectHubRef.current?.(hub.id));
      marker.addTo(layer);
      hubMarkers.current.set(hub.id, marker);
    });
  }, [hubs, theme, selectedHubId]);

  // EVs: car markers, blue for normal, red for high risk, dark red for critical.
  useEffect(() => {
    const layer = vehicleLayer.current;
    if (!layer) return;
<<<<<<< HEAD
    layer.clearLayers();
    vehicleMarkers.current.clear();
=======
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)

    const docked = dockedPositions(vehicles, hubs.map(hubAtBuilding));
    const activeVehicleIds = new Set<string>();
    vehicles.forEach((vehicle) => {
<<<<<<< HEAD
      const selected = vehicle.vehicle_id === selectedVehicleId;
      const marker = L.marker([vehicle.lat, vehicle.lng], {
        icon: L.divIcon({
          className: "map-marker-host",
          html: vehicleMarkerHtml(vehicle, selected),
          iconSize: [22, 22],
          iconAnchor: [11, 11],
          popupAnchor: [0, -12],
        }),
        keyboard: true,
        title: vehicle.vehicle_id,
        alt: vehicle.vehicle_id,
      });
      marker.bindTooltip(
        `<strong>${escapeHtml(vehicle.vehicle_id)}</strong><br>${vehicle.true_range_km.toFixed(1)} km true range · ${Math.round(vehicle.soc_pct)}% SoC<br>${escapeHtml(riskLevelLabel(riskLevel(vehicle)))}`,
        { direction: "top", offset: [0, -12], className: "outlier-tooltip" },
      );
      marker.bindPopup(vehiclePopupHtml(vehicle), { className: "map-popup-shell", maxWidth: 280 });
      marker.on("click", () => selectVehicleRef.current(vehicle.vehicle_id));
      marker.addTo(layer);
      vehicleMarkers.current.set(vehicle.vehicle_id, marker);
=======
      const id = vehicle.vehicle_id;
      activeVehicleIds.add(id);
      const selected = id === selectedVehicleId;
      const critical = isCriticalVehicle(vehicle);
      const state = getVehicleVisualState(vehicle);
      const iconState = `${critical}:${selected}:${state}`;
      const position = vehicle.is_custom
        ? docked.get(id) ?? [vehicle.lat, vehicle.lng] as [number, number]
        : docked.get(id) ?? snapToNearestRoad(vehicle.lat, vehicle.lng, ROAD_POLYLINES);
      const popupContent = vehiclePopupContent(vehicle);
      let marker = vehicleMarkers.current.get(id);

      if (!marker) {
        marker = L.marker(position, {
          icon: vehicleIcon(vehicle, selected),
          keyboard: true,
          title: id,
          zIndexOffset: critical ? 600 : state === "charging" ? 550 : state === "stopped" ? 200 : 100,
        })
          .on("click", () => {
            closeMarkerPopups(vehicleMarkers.current, hubMarkers.current);
            selectRef.current(id);
          })
          .bindPopup(popupContent, { className: "outlier-popup", autoPanPadding: [16, 16] })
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
        marker.setPopupContent(popupContent);
      }
>>>>>>> 994d6c9 (updated map, hub locations, and custom ev dispatch)
    });

    vehicleMarkers.current.forEach((marker, id) => {
      if (!activeVehicleIds.has(id)) {
        marker.remove();
        vehicleMarkers.current.delete(id);
        vehicleIconStates.current.delete(id);
      }
    });
  }, [hubs, selectedVehicleId, vehicles]);

  // Selecting from elsewhere in the dashboard opens the matching popup on the map.
  useEffect(() => {
    if (!selectedVehicleId) return;
    vehicleMarkers.current.get(selectedVehicleId)?.openPopup();
  }, [selectedVehicleId, vehicles]);

  useEffect(() => {
    if (!selectedHubId) return;
    hubMarkers.current.get(selectedHubId)?.openPopup();
  }, [selectedHubId, hubs]);

  return (
    <div className="map-frame">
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
