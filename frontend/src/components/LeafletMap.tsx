import { useEffect, useRef } from "react";
import * as L from "leaflet";
import type { Hub, Theme, Vehicle } from "../types";
import { EmptyState, formatNumber, isAtRisk } from "./ui";

const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export function LeafletMap({
  vehicles,
  hubs,
  selectedVehicleId,
  theme,
  onSelectVehicle,
}: {
  vehicles: Vehicle[];
  hubs: Hub[];
  selectedVehicleId: string | null;
  theme: Theme;
  onSelectVehicle: (vehicleId: string) => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const vehicleLayer = useRef<L.LayerGroup | null>(null);
  const hubLayer = useRef<L.LayerGroup | null>(null);
  const selectRef = useRef(onSelectVehicle);

  selectRef.current = onSelectVehicle;

  useEffect(() => {
    if (!mapElement.current) return;

    const map = L.map(mapElement.current, {
      center: [12.935, 77.69],
      zoom: 11,
      zoomControl: false,
      preferCanvas: true,
    });
    L.tileLayer(TILE_URL, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
      className: "dark-map-tiles",
    }).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    vehicleLayer.current = L.layerGroup().addTo(map);
    hubLayer.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      vehicleLayer.current = null;
      hubLayer.current = null;
    };
  }, []);

  useEffect(() => {
    const layer = hubLayer.current;
    if (!layer) return;
    layer.clearLayers();
    const contrastColor = theme === "dark" ? "#fafafa" : "#09090b";

    hubs.forEach((hub) => {
      L.circle([hub.lat, hub.lng], {
        radius: 500,
        color: contrastColor,
        weight: 1,
        opacity: 0.6,
        fillColor: contrastColor,
        fillOpacity: 0.07,
      })
        .bindTooltip(`${escapeHtml(hub.name)} · 500 m geofence`)
        .addTo(layer);
      L.circleMarker([hub.lat, hub.lng], {
        radius: 5,
        color: contrastColor,
        weight: 2,
        fillColor: "#10b981",
        fillOpacity: 1,
      })
        .bindTooltip(escapeHtml(hub.name))
        .addTo(layer);
    });
  }, [hubs, theme]);

  useEffect(() => {
    const layer = vehicleLayer.current;
    if (!layer) return;
    layer.clearLayers();

    vehicles.forEach((vehicle) => {
      const risk = isAtRisk(vehicle);
      const selected = vehicle.vehicle_id === selectedVehicleId;
      const marker = L.marker([vehicle.lat, vehicle.lng], {
        icon: L.divIcon({
          className: "outlier-marker-host",
          html: `<span class="vehicle-marker ${risk ? "risk" : "healthy"}${selected ? " selected" : ""}"><span></span></span>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
        keyboard: true,
        title: vehicle.vehicle_id,
      });
      marker.bindTooltip(
        `<strong>${escapeHtml(vehicle.vehicle_id)}</strong><br>${formatNumber(vehicle.true_range_km, 1)} km true range · ${formatNumber(vehicle.soc_pct)}% SoC`,
        { direction: "top", offset: [0, -10], className: "outlier-tooltip" },
      );
      marker.on("click", () => selectRef.current(vehicle.vehicle_id));
      marker.addTo(layer);
    });
  }, [selectedVehicleId, vehicles]);

  return (
    <div className="map-frame">
      <div className="leaflet-map" ref={mapElement} aria-label="Interactive Bengaluru EV fleet map" />
      {vehicles.length === 0 && (
        <div className="map-empty">
          <EmptyState title="Waiting for live positions" detail="Vehicle markers will appear when telemetry arrives." />
        </div>
      )}
      <div className="map-coordinate tabular">12.935° N&nbsp; 77.690° E</div>
    </div>
  );
}
