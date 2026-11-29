"use strict";

process.env.TICK_MS = "1000";

const assert = require("node:assert/strict");
const { buildEvent, fleet, CHARGING_HUBS, setTickForTests } = require("./index");

function cloneVehicle(vehicle, overrides = {}) {
  return {
    ...vehicle,
    deliveryDriveRemainingMs: 3000,
    deliveryStopRemainingMs: 0,
    deliveryStopUnloaded: false,
    ...overrides,
  };
}

function assertPayloadFieldsUnchanged(event) {
  assert.deepEqual(Object.keys(event), [
    "event_id",
    "vehicle_id",
    "vehicle_type",
    "timestamp",
    "lat",
    "lng",
    "speed_kmph",
    "soc_pct",
    "battery_capacity_kwh",
    "base_wh_per_km",
    "payload_kg",
    "max_payload_kg",
    "remaining_route_km",
    "pack_temp_c",
    "ambient_temp_c",
    "max_cell_v",
    "min_cell_v",
    "current_a",
    "charging_state",
    "weather_condition",
    "road_grade_pct",
    "surface_type",
    "odometer_km",
  ]);
}

const vehicle = cloneVehicle(fleet[0], {
  vehicle_id: "PAYLOAD-CHECK",
  max_payload_kg: 100,
  payload_kg: 30,
});
let previousEvent = null;
let movingTicks = 0;
let stoppedTicks = 0;
let unloadingTicks = 0;

setTickForTests(1);
for (let index = 0; index < 80; index += 1) {
  const event = buildEvent(vehicle, new Date().toISOString());
  assertPayloadFieldsUnchanged(event);

  if (event.speed_kmph > 0) {
    movingTicks += 1;
    if (previousEvent) {
      assert.equal(event.payload_kg, previousEvent.payload_kg, "payload must not change while moving");
    }
  } else {
    stoppedTicks += 1;
    if (previousEvent && event.payload_kg < previousEvent.payload_kg) unloadingTicks += 1;
  }
  if (previousEvent && event.payload_kg !== previousEvent.payload_kg) {
    assert.equal(event.speed_kmph, 0, "payload changes must happen while stopped");
  }
  previousEvent = event;
}

assert.ok(movingTicks > 0, "vehicle should drive between delivery stops");
assert.ok(stoppedTicks > 0, "vehicle should make delivery stops");
assert.ok(unloadingTicks > 0, "delivery stops should unload packages");

const chargingVehicle = cloneVehicle(fleet.find((entry) => entry.vehicle_id === "BLR-EV-014"));
const chargingPayload = chargingVehicle.payload_kg;
setTickForTests(15);
assert.equal(buildEvent(chargingVehicle, new Date().toISOString()).charging_state, "FAST_CHARGING");
assert.equal(chargingVehicle.payload_kg, chargingPayload, "charging must not change payload");

const depotVehicle = cloneVehicle(fleet[0], {
  vehicle_id: "PAYLOAD-RELOAD-CHECK",
  max_payload_kg: 500,
  payload_kg: 0,
  deliveryStopRemainingMs: 1000,
  deliveryStopUnloaded: true,
  lat: CHARGING_HUBS[0].lat,
  lng: CHARGING_HUBS[0].lng,
});
setTickForTests(1);
const reloadEvent = buildEvent(depotVehicle, new Date().toISOString());
assert.equal(reloadEvent.speed_kmph, 0, "depot reload must complete while stopped");
assert.ok(reloadEvent.payload_kg >= 300 && reloadEvent.payload_kg <= 450);

console.log("Payload physics checks passed: driving stability, stopped unloading, charging stability, depot reload, and Kafka field compatibility.");
