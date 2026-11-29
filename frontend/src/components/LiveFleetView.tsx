import { useMemo, useState } from "react";
import { ArrowDownWideNarrow, Search, SlidersHorizontal } from "lucide-react";
import type { DemoSpeed, Vehicle } from "../types";
import { CustomVehicleControls, EmptyState, formatIstTime, formatNumber, isAtRisk, Panel, VehicleStatusBadge } from "./ui";

export function LiveFleetView({
  vehicles,
  selectedVehicleId,
  onSelectVehicle,
  snapshotTime,
  onTogglePause,
  onSetDemoSpeed,
  onDivert,
  onRemoveVehicle,
}: {
  vehicles: Vehicle[];
  selectedVehicleId: string | null;
  onSelectVehicle: (vehicleId: string) => void;
  snapshotTime: string | null;
  onTogglePause: (vehicle: Vehicle) => void;
  onSetDemoSpeed: (vehicleId: string, speed: DemoSpeed) => void;
  onDivert: (vehicleId: string) => void;
  onRemoveVehicle: (vehicleId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [atRiskOnly, setAtRiskOnly] = useState(false);
  const filteredVehicles = useMemo(() => vehicles
    .filter((vehicle) => !atRiskOnly || isAtRisk(vehicle))
    .filter((vehicle) => `${vehicle.vehicle_id} ${vehicle.vehicle_type}`.toLowerCase().includes(query.toLowerCase()))
    .sort((left, right) => right.risk_score - left.risk_score), [atRiskOnly, query, vehicles]);

  return (
    <div className="view-content">
      <Panel title="Live Fleet" eyebrow="CONDENSE TELEMETRY" className="table-panel">
        <div className="table-toolbar">
          <label className="search-field">
            <Search size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search vehicle ID or type"
              aria-label="Search fleet"
            />
          </label>
          <button
            type="button"
            className={`filter-toggle ${atRiskOnly ? "selected" : ""}`}
            onClick={() => setAtRiskOnly((current) => !current)}
            aria-pressed={atRiskOnly}
          >
            <SlidersHorizontal size={15} /> At-Risk only
          </button>
          <span className="table-result-count tabular">{formatNumber(filteredVehicles.length)} vehicles</span>
        </div>
        {filteredVehicles.length === 0 ? (
          <EmptyState
            title={vehicles.length === 0 ? "Waiting for live fleet telemetry" : "No vehicles match"}
            detail={vehicles.length === 0 ? "Vehicles appear here when the Condense stream delivers a snapshot." : "Adjust the search or turn off the At-Risk filter."}
          />
        ) : (
          <div className="table-scroll">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th><span>Risk score <ArrowDownWideNarrow size={13} /></span></th>
                  <th>Battery SoC</th>
                  <th>True range</th>
                  <th>Route remaining</th>
                  <th>Pack temp</th>
                  <th>Status</th>
                  <th>Updated (IST)</th>
                  <th>Dispatch controls</th>
                </tr>
              </thead>
              <tbody>
                {filteredVehicles.map((vehicle) => {
                  const atRisk = isAtRisk(vehicle);
                  return (
                    <tr
                      key={vehicle.vehicle_id}
                      className={selectedVehicleId === vehicle.vehicle_id ? "selected" : ""}
                      onClick={() => onSelectVehicle(vehicle.vehicle_id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onSelectVehicle(vehicle.vehicle_id);
                        }
                      }}
                      tabIndex={0}
                      aria-selected={selectedVehicleId === vehicle.vehicle_id}
                    >
                      <td>
                        <span className="vehicle-id">{vehicle.vehicle_id} {vehicle.is_custom && <i className="custom-tag">CUSTOM</i>}</span>
                        <small className="vehicle-type">{vehicle.vehicle_type}</small>
                      </td>
                      <td className={`tabular ${atRisk ? "critical-text" : ""}`}>{formatNumber(vehicle.risk_score)}</td>
                      <td className="tabular">{formatNumber(vehicle.soc_pct, 1)}%</td>
                      <td className="tabular">{formatNumber(vehicle.true_range_km, 1)} km</td>
                      <td className="tabular">{formatNumber(vehicle.remaining_route_km, 1)} km</td>
                      <td className={`tabular ${vehicle.pack_temp_c >= 48 ? "critical-text" : ""}`}>{formatNumber(vehicle.pack_temp_c, 1)} °C</td>
                      <td><VehicleStatusBadge vehicle={vehicle} /></td>
                      <td className="tabular">{formatIstTime(snapshotTime)}</td>
                      <td>
                        <CustomVehicleControls
                          vehicle={vehicle}
                          onTogglePause={onTogglePause}
                          onSetDemoSpeed={onSetDemoSpeed}
                          onDivert={onDivert}
                          onRemove={onRemoveVehicle}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
