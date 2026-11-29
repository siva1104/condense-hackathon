import { useMemo, useState } from "react";
import { ArrowDownWideNarrow, Search, SlidersHorizontal } from "lucide-react";
import type { DemoSpeed, Vehicle } from "../types";
import {
  CustomVehicleControls,
  EmptyState,
  formatIstTime,
  formatNumber,
  getVehicleOperationalState,
  isAtRisk,
  Panel,
  riskLevel,
  riskLevelLabel,
  VehicleStatusBadge,
} from "./ui";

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
    .filter((vehicle) => (
      `${vehicle.vehicle_id} ${vehicle.vehicle_type} ${vehicle.operating_role ?? ""} ${vehicle.terrain_profile ?? ""} ${vehicle.fleet_corridor ?? ""}`
    ).toLowerCase().includes(query.toLowerCase()))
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
                  const state = getVehicleOperationalState(vehicle);
                  const showDrivingRange = state === "moving" || state === "stopped";
                  const socWidth = Math.max(0, Math.min(100, vehicle.soc_pct));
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
                        {vehicle.operating_role && (
                          <small className="vehicle-type">{vehicle.operating_role} · {vehicle.terrain_profile}</small>
                        )}
                      </td>
                      <td className="fleet-risk-cell">
                        {state === "moving" ? (
                          <>
                            <strong className={`tabular ${atRisk ? "critical-text" : ""}`}>{formatNumber(vehicle.risk_score)}/100</strong>
                            <small className={riskLevel(vehicle) === "normal" ? "" : "critical-text"}>{riskLevelLabel(riskLevel(vehicle))}</small>
                          </>
                        ) : <span className="muted-cell">—</span>}
                      </td>
                      <td>
                        <div className={`fleet-soc-cell${state === "charging" ? " charging" : ""}`}>
                          <span className="tabular">{formatNumber(vehicle.soc_pct, 1)}%</span>
                          {state === "charging" && (
                            <span className="fleet-soc-track"><i style={{ width: `${socWidth}%` }} /></span>
                          )}
                        </div>
                      </td>
                      <td className="tabular">{showDrivingRange ? `${formatNumber(vehicle.true_range_km, 1)} km` : "—"}</td>
                      <td className="tabular">
                        {state === "resting" || (state === "charging" && (vehicle.remaining_route_km <= 0.2 || vehicle.trip_status === "ARRIVED"))
                          ? "Completed · Taking Rest"
                          : state === "charging"
                            ? `${formatNumber(vehicle.remaining_route_km, 1)} km left`
                            : state === "stopped"
                              ? `${formatNumber(vehicle.remaining_route_km, 1)} km left to destination`
                              : `${formatNumber(vehicle.remaining_route_km, 1)} km left`}
                      </td>
                      <td className={`tabular ${vehicle.pack_temp_c >= 48 ? "critical-text" : ""}`}>
                        {state === "charging" && vehicle.pack_temp_c >= 48
                          ? `Thermal Warning · ${formatNumber(vehicle.pack_temp_c, 1)} °C`
                          : `${formatNumber(vehicle.pack_temp_c, 1)} °C`}
                      </td>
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
