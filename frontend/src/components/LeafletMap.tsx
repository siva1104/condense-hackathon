import { useEffect, useRef } from "react";
import * as L from "leaflet";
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

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function LeafletMap({
  vehicles,
  hubs,
  selectedVehicleId,
  selectedHubId = null,
  theme,
  onSelectVehicle,
  onSelectHub,
}: {
  vehicles: Vehicle[];
  hubs: Hub[];
  selectedVehicleId: string | null;
  selectedHubId?: string | null;
  theme: Theme;
  onSelectVehicle: (vehicleId: string) => void;
  onSelectHub?: (hubId: string) => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<L.Map | null>(null);
  const vehicleLayer = useRef<L.LayerGroup | null>(null);
  const hubLayer = useRef<L.LayerGroup | null>(null);
  const vehicleMarkers = useRef<Map<string, L.Marker>>(new Map());
  const hubMarkers = useRef<Map<string, L.Marker>>(new Map());
  const selectVehicleRef = useRef(onSelectVehicle);
  const selectHubRef = useRef(onSelectHub);

  selectVehicleRef.current = onSelectVehicle;
  selectHubRef.current = onSelectHub;

  useEffect(() => {
    if (!mapElement.current) return;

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

    return () => {
      map.remove();
      mapInstance.current = null;
      vehicleLayer.current = null;
      hubLayer.current = null;
      vehicleMarkers.current.clear();
      hubMarkers.current.clear();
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
    const layer = hubLayer.current;
    if (!layer) return;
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
    layer.clearLayers();
    vehicleMarkers.current.clear();

    vehicles.forEach((vehicle) => {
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
    });
  }, [selectedVehicleId, vehicles]);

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
