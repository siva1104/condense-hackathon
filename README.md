# VoltIQ — Real-Time EV Range & Fleet Intelligence

**Know Your Range. Command Your Fleet.**

VoltIQ is a real-time EV range intelligence and fleet orchestration platform designed for commercial electric vehicle fleets. It combines streaming telemetry, physics-adjusted range prediction, charging hub intelligence, geofence monitoring, and proactive battery safety alerts.

**Built by Team The Outlier | Powered by Condense**

---

## Overview

Commercial EV fleet operators often rely on nominal OEM range estimates based primarily on battery State of Charge (SoC). These estimates may not accurately reflect real-world driving conditions.

Cargo payload, ambient temperature, battery temperature, road gradient, road surface, and weather can significantly affect energy consumption and achievable driving range.

VoltIQ addresses this problem by processing continuous EV telemetry through a real-time streaming pipeline powered by Condense and Kafka.

The platform calculates a physics-adjusted **True Range**, explains range losses across multiple factors, monitors charging hubs, detects geofence transitions, and generates operational alerts to help fleet operators make better dispatch and charging decisions.

## Key Features

### 1. Physics-Based True-Range Intelligence

- Calculates estimated OEM range and physics-adjusted True Range.
- Evaluates energy consumption in Wh/km.
- Accounts for cargo payload and vehicle capacity.
- Considers weather, ambient temperature, road gradient, and road surface.
- Estimates battery thermal derating.
- Provides an explainable range-loss breakdown.

The platform exposes the following metrics:

| Metric | Description |
|---|---|
| `oem_range_km` | Baseline range estimate |
| `true_range_km` | Physics-adjusted estimated range |
| `adjusted_wh_per_km` | Adjusted energy consumption |
| `range_loss_load_km` | Range loss attributed to payload |
| `range_loss_weather_km` | Range loss attributed to weather |
| `range_loss_terrain_km` | Range loss attributed to road conditions |
| `range_loss_thermal_km` | Range loss attributed to battery temperature |
| `range_loss_total_km` | Combined estimated range loss |
| `range_margin_km` | Difference between True Range and remaining route distance |
| `risk_score` | Calculated operational risk indicator |

### 2. Range-Margin Alerts

VoltIQ evaluates whether a vehicle has enough estimated range to complete its remaining route.

It uses a configurable safety margin to identify vehicles that may need charging or rerouting.

- **HIGH:** Vehicle can theoretically complete its route but has insufficient safety margin.
- **CRITICAL:** Estimated True Range is below the remaining route distance.

The platform also calculates:

- `required_range_km`
- `range_margin_km`
- `range_margin_shortfall_km`
- `range_deficit_km`

These metrics help distinguish a low safety margin from an actual estimated range deficit.

### 3. Battery Safety & Thermal Alerts

The system monitors battery pack temperature and charging conditions to identify potential thermal risks.

Supported alert categories include:

- `THERMAL_RUNAWAY_RISK`
- `CELL_IMBALANCE`
- `RANGE_MARGIN_LOW`

Alerts include severity, vehicle information, telemetry context, timestamps, and recommended operational actions.

Thermal monitoring considers sustained high temperatures during fast charging rather than relying only on a single temperature reading.

### 4. Charging Hub Intelligence & Geofencing

VoltIQ models four Bengaluru charging hubs:

| Hub ID | Charging Hub | Location |
|---|---|---|
| `HUB-WFD` | Whitefield Fast Hub | Whitefield |
| `HUB-KRM` | Koramangala Charge Bay | Koramangala |
| `HUB-ORR` | ORR Bellandur Depot | Bellandur |
| `HUB-ECY` | Electronic City Slow Hub | Electronic City |

The platform supports:

- Charging hub location monitoring.
- Nearest-hub recommendations.
- Charging capacity and coverage information.
- Vehicle hub-entry and hub-exit events.
- Battery SoC and temperature snapshots during geofence transitions.

Geofence events include `HUB_ENTER` and `HUB_EXIT`.

### 5. EV Fleet Control Tower

The React dashboard provides an operational interface for monitoring the fleet.

Key dashboard capabilities include:

- Live Bengaluru fleet map.
- Distinct vehicle and charging hub markers.
- Vehicle-level telemetry inspection.
- OEM Range versus True Range comparison.
- Range-loss attribution.
- Charging hub monitoring.
- Geofence event feed.
- Prioritized safety and dispatch alerts.
- Custom vehicle dispatch simulation.
- AI-assisted dispatch recommendations.

### 6. Gemini AI Dispatch Assistance

The output API integrates Gemini AI to provide dispatch-related recommendations using available fleet and telemetry information.

A rules-based fallback is also available when the Gemini API key is not configured.

---

## System Architecture

VoltIQ uses a streaming architecture in which input services publish telemetry to Kafka topics, a custom Node.js transformation engine processes the data, and an output API makes the enriched information available to the dashboard.

```mermaid
flowchart TD
    A["EV Telemetry Simulator"] --> T1[("Raw EV Telemetry Topic")]
    B["Charging Station Producer"] --> T1

    T1 --> C["EV Range Intelligence Engine"]

    C --> T2[("Range Intelligence Topic")]
    C --> T3[("Hub Geofence Events Topic")]
    C --> T4[("Dispatch Alerts Topic")]

    T2 --> D["EV Fleet Control Tower API"]
    T3 --> D
    T4 --> D

    D --> E["React + Vite Dashboard"]
    E --> F["Fleet Operators"]
```

### Architecture Components

| Component | Responsibility | Technology |
|---|---|---|
| EV Telemetry Input | Produces vehicle telemetry | Node.js, KafkaJS |
| Charging Station Input | Produces charging hub telemetry | Node.js, KafkaJS |
| Streaming Platform | Transports streaming events | Condense, Apache Kafka |
| Transform Engine | Calculates range intelligence and detects events | Node.js, KafkaJS |
| Output API | Consumes processed streams and exposes REST/SSE endpoints | Express, KafkaJS |
| AI Assistance | Generates dispatch recommendations | Gemini AI |
| Frontend | Displays fleet intelligence and monitoring tools | React, Vite, TypeScript, Leaflet |
| Deployment | Hosts streaming services and dashboard | Condense, Vercel |

---

## Condense Streaming Pipeline

Condense is the streaming infrastructure used to connect the input producers, transformation engine, and downstream consumers.

### Data Flow

1. The EV telemetry producer generates vehicle events.
2. The charging station producer generates hub-related events.
3. Both input streams publish to the raw telemetry Kafka topic.
4. The transformation engine consumes the raw stream.
5. The engine calculates True Range, range-loss metrics, risk indicators, and hub recommendations.
6. It publishes enriched telemetry, geofence events, and dispatch alerts to separate Kafka topics.
7. The output API consumes these topics and maintains the latest fleet state.
8. The dashboard receives updates through REST endpoints and Server-Sent Events (SSE).

### Kafka Topics

| Kafka Topic | Producer | Consumer | Purpose |
|---|---|---|---|
| `the-outlier_raw-ev-telemetry` | Input producers | Transform engine | Raw vehicle and hub telemetry |
| `the-outlier_range-intelligence` | Transform engine | Output API | Enriched vehicle intelligence |
| `the-outlier_hub-geofence-events` | Transform engine | Output API | Hub entry and exit events |
| `the-outlier_dispatch-alerts` | Transform engine | Output API | Operational alerts |

---

## Project Structure

```text
condense-hackathon/
│
├── input/
│   ├── ev-telemetry/
│   │   ├── index.js
│   │   ├── package.json
│   │   └── Dockerfile
│   │
│   └── charging-station/
│       ├── index.js
│       ├── package.json
│       └── Dockerfile
│
├── transform/
│   ├── index.js
│   ├── index.test.js
│   ├── package.json
│   ├── package-lock.json
│   └── Dockerfile
│
├── output-api/
│   ├── index.js
│   ├── package.json
│   └── Dockerfile
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── App.tsx
│   │   └── styles.css
│   ├── public/
│   ├── package.json
│   └── vite.config.ts
│
├── LICENSE
└── README.md
```

---

## Technology Stack

**Streaming & Backend**
- Condense
- Apache Kafka
- Node.js
- KafkaJS
- Express.js

**Frontend**
- React
- Vite
- TypeScript
- Tailwind CSS
- Leaflet

**AI**
- Google Gemini API

**Deployment**
- Condense for streaming services
- Vercel for the frontend

---

## Environment Configuration

Each backend service uses environment variables for its Kafka connection and application configuration.

Never commit actual credentials or API keys to GitHub.

### Shared Kafka Configuration

```env
KAFKA_BROKERS=<your-condense-broker:9093>
KAFKA_USERNAME=<your-kafka-username>
KAFKA_PASSWORD=<your-kafka-password>
KAFKA_SASL_MECHANISM=scram-sha-512
KAFKA_SSL=false
```

Use the actual security settings provided by your Condense broker.

### EV Telemetry Producer

```env
KAFKA_TOPIC=the-outlier_raw-ev-telemetry
TICK_MS=1000
```

### Charging Station Producer

```env
OUTPUT_TOPIC=the-outlier_raw-ev-telemetry
```

### Transform Engine

```env
INPUT_TOPIC=the-outlier_raw-ev-telemetry

OUTPUT_RANGE_TOPIC=the-outlier_range-intelligence
OUTPUT_GEOFENCE_TOPIC=the-outlier_hub-geofence-events
OUTPUT_ALERTS_TOPIC=the-outlier_dispatch-alerts

KAFKA_GROUP_ID=the-outlier_range-engine
EMIT_ALERTS=true
```

The transform engine also requires the shared Kafka configuration.

### Output API

```env
RANGE_TOPIC=the-outlier_range-intelligence
GEOFENCE_TOPIC=the-outlier_hub-geofence-events
ALERTS_TOPIC=the-outlier_dispatch-alerts

GEMINI_API_KEY=<your-gemini-api-key>
```

The output API also requires the shared Kafka configuration.

### Frontend

Create a `.env` file inside `frontend/`:

```env
VITE_API_URL=https://<your-output-api-url>
```

Use the environment variable name expected by the frontend source code. Never expose Kafka credentials or Gemini API secrets through Vite environment variables.

---

## Local Development

### Prerequisites

- Node.js 20 or later
- npm
- Access to a configured Condense Kafka broker
- Configured environment variables

### 1. Clone the Repository

```bash
git clone https://github.com/siva1104/condense-hackathon.git
cd condense-hackathon
```

### 2. Install Dependencies

Install dependencies separately for each Node.js service:

```bash
cd input/ev-telemetry
npm install
```

```bash
cd ../charging-station
npm install
```

```bash
cd ../../transform
npm install
```

```bash
cd ../output-api
npm install
```

### 3. Configure Environment Variables

Create the required `.env` files for the services and provide your Condense Kafka connection details.

### 4. Start the Services

Start each producer, transform engine, and output API using the scripts defined in their respective `package.json` files.

Ensure the Kafka broker is reachable and all required topics and permissions are configured.

### 5. Start the Frontend

```bash
cd frontend
npm install
npm run dev
```

### 6. Build for Production

```bash
npm run build
```

The production build is generated in:

```text
frontend/dist/
```

---

## Output API Endpoints

The output API exposes REST endpoints and a Server-Sent Events stream.

| Endpoint | Method | Purpose |
|---|---|---|
| `/` | GET | Service information |
| `/api/health` | GET | API and processing health |
| `/api/snapshot` | GET | Current fleet snapshot |
| `/api/stream` | GET | Live Server-Sent Events stream |
| `/api/agent` | POST | AI-assisted dispatch recommendations |

### Health Check

```bash
curl https://<your-output-api-url>/api/health
```

### Fleet Snapshot

```bash
curl https://<your-output-api-url>/api/snapshot
```

### Live Event Stream

```text
https://<your-output-api-url>/api/stream
```

---

## Automated Testing

The transform engine includes automated tests for range calculations, alert rules, and telemetry validation.

Run the test suite from the transform directory:

```bash
cd transform
npm install
npm test
```

The test suite covers:

- True Range and range-margin logic.
- Safety-margin boundary conditions.
- Range alert severity.
- Invalid telemetry handling.
- Required telemetry field validation.

---

## Demo

**Project:** VoltIQ — Real-Time EV Range & Fleet Intelligence

**Team:** The Outlier

**Platform:** Condense

**Dashboard:** [Add deployed Vercel URL]

**Demo Video:** [Add YouTube demo link]

The demonstration covers:

1. The EV fleet monitoring problem.
2. Condense streaming pipeline architecture.
3. Live vehicle telemetry and fleet visualization.
4. OEM Range versus physics-adjusted True Range.
5. Range-loss attribution and charging hub recommendations.
6. Geofence events and battery safety alerts.
7. Interactive dispatch simulation and AI recommendations.

---

## Why VoltIQ Matters

VoltIQ aims to move commercial EV fleet operations beyond static battery estimates.

By combining streaming telemetry, explainable range intelligence, charging hub awareness, and proactive safety monitoring, the platform helps operators understand what is happening across their fleet and make more informed operational decisions.

**From estimated range to intelligent range. From reactive monitoring to proactive fleet operations.**

---

## Team

**Team The Outlier**

Built for the Condense Hackathon.

**Product:** VoltIQ  
**Tagline:** Know Your Range. Command Your Fleet.

---

## License

This project is licensed under the terms of the license provided in the [`LICENSE`](LICENSE) file.

