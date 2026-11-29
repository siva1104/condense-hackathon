from pathlib import Path

readme = r'''# VoltIQ — Real-Time EV Range & Fleet Intelligence

**Know Your Range. Command Your Fleet.**

VoltIQ is a real-time electric vehicle range intelligence and fleet orchestration platform designed for commercial EV fleets.

It combines live streaming telemetry, physics-adjusted range prediction, charging hub intelligence, geofence monitoring, battery safety alerts, and AI-assisted dispatch recommendations.

**Built by Team The Outlier | Powered by Condense**

---

## Overview

Commercial EV fleet operators often rely on nominal OEM battery range estimates based primarily on battery State of Charge (SoC). However, these estimates do not always reflect real-world driving conditions.

Cargo payload, ambient temperature, battery temperature, road gradient, road surface, and weather can significantly affect energy consumption and achievable driving range.

VoltIQ addresses this problem through a real-time streaming architecture powered by Condense and Apache Kafka.

The platform continuously processes vehicle telemetry, calculates physics-adjusted **True Range**, identifies range losses across multiple factors, monitors charging hubs, detects geofence transitions, and generates operational alerts.

The goal is to help fleet operators make safer, more reliable, and data-driven vehicle dispatch and charging decisions.

---

## Key Features

### 1. Physics-Based True-Range Intelligence

VoltIQ calculates a more realistic driving range by considering real-world energy consumption factors rather than relying exclusively on OEM estimates.

The intelligence engine evaluates:

- Vehicle battery State of Charge (SoC).
- Cargo payload and maximum vehicle capacity.
- Ambient and battery pack temperature.
- Weather conditions.
- Road gradient and surface conditions.
- Battery thermal derating.

It provides an explainable breakdown of estimated range loss.

| Metric | Description |
|---|---|
| `oem_range_km` | Baseline OEM range estimate |
| `true_range_km` | Physics-adjusted estimated driving range |
| `adjusted_wh_per_km` | Adjusted energy consumption |
| `range_loss_load_km` | Range loss attributed to payload |
| `range_loss_weather_km` | Range loss attributed to weather |
| `range_loss_terrain_km` | Range loss attributed to terrain |
| `range_loss_thermal_km` | Range loss attributed to battery temperature |
| `range_loss_total_km` | Combined estimated range loss |
| `range_margin_km` | Difference between True Range and remaining route distance |
| `risk_score` | Operational risk indicator |

### 2. Range-Margin Intelligence

VoltIQ evaluates whether a vehicle has sufficient estimated range to complete its remaining journey.

A configurable safety margin helps identify vehicles that may require charging or rerouting before they become stranded.

The system distinguishes between:

- **HIGH:** The estimated range can cover the remaining route, but the safety margin is insufficient.
- **CRITICAL:** The estimated True Range is below the remaining route distance.

Additional range metrics include:

- `required_range_km`
- `range_margin_km`
- `range_margin_shortfall_km`
- `range_deficit_km`

This distinction helps operators understand the difference between a low safety margin and an actual estimated range deficit.

### 3. Battery Safety & Thermal Alerts

The platform monitors battery pack temperature and charging conditions to identify potential battery safety risks.

Supported alert categories include:

- `THERMAL_RUNAWAY_RISK`
- `CELL_IMBALANCE`
- `RANGE_MARGIN_LOW`

Thermal monitoring considers sustained high battery temperatures, particularly during fast charging.

Alerts include severity, vehicle information, telemetry context, timestamps, and recommended operational actions.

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
- Vehicle hub-entry and hub-exit detection.
- SoC and battery temperature snapshots during geofence transitions.
- Charging station telemetry monitoring.

Geofence events include `HUB_ENTER` and `HUB_EXIT`.

### 5. EV Fleet Control Tower

The VoltIQ dashboard provides an interactive interface for monitoring and managing fleet operations.

Key capabilities include:

- Live Bengaluru fleet map.
- Distinct vehicle and charging hub markers.
- Vehicle-level telemetry inspection.
- OEM Range versus True Range comparison.
- Multi-factor range-loss breakdown.
- Charging hub monitoring.
- Geofence event feed.
- Prioritized safety and dispatch alerts.
- Custom vehicle dispatch simulation.
- AI-assisted dispatch recommendations.

### 6. Gemini AI Dispatch Assistance

The output API integrates Gemini AI to generate dispatch-related recommendations using available fleet and telemetry information.

A rules-based fallback is also available when the Gemini API key is not configured.

---

## System Architecture

VoltIQ follows a real-time streaming architecture.

Input services publish EV and charging station telemetry to Kafka. A custom Node.js transformation engine processes the incoming events and publishes enriched intelligence, geofence events, and dispatch alerts.

The output API consumes the processed streams and makes the latest information available to the frontend through REST endpoints and Server-Sent Events (SSE).

### Architecture Diagram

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

    D -->|HTTPS / JSON / SSE| E["VoltIQ Dashboard"]

    E --> F["Fleet Operators"]
```

### Architecture Components

| Component | Responsibility | Technology |
|---|---|---|
| EV Telemetry Input | Produces vehicle telemetry | Node.js, KafkaJS |
| Charging Station Input | Produces charging hub telemetry | Node.js, KafkaJS |
| Streaming Infrastructure | Transports real-time events | Condense, Apache Kafka |
| Transform Engine | Calculates range intelligence and detects events | Node.js, KafkaJS |
| Output API | Consumes processed streams and exposes REST/SSE endpoints | Express.js, KafkaJS |
| AI Assistance | Generates dispatch recommendations | Gemini AI |
| Frontend | Displays fleet intelligence and monitoring tools | React, Vite, TypeScript, Leaflet |
| Deployment | Hosts streaming services and dashboard | Condense, Vercel |

---

## Condense Streaming Pipeline

Condense is the streaming infrastructure connecting the input producers, transformation engine, and downstream consumers.

### Data Processing Flow

1. The EV telemetry producer generates vehicle events.
2. The charging station producer generates hub-related events.
3. Both input producers publish their events to the raw telemetry Kafka topic.
4. The transformation engine consumes incoming telemetry.
5. The engine calculates True Range, range-loss metrics, risk indicators, and charging hub recommendations.
6. It publishes enriched telemetry, geofence events, and dispatch alerts to separate Kafka topics.
7. The output API consumes these topics and maintains the latest fleet state.
8. The frontend receives updated information through REST endpoints and SSE.

### Kafka Topics

| Kafka Topic | Producer | Consumer | Purpose |
|---|---|---|---|
| `the-outlier_raw-ev-telemetry` | Input producers | Transform engine | Raw vehicle and hub telemetry |
| `the-outlier_range-intelligence` | Transform engine | Output API | Enriched vehicle intelligence |
| `the-outlier_hub-geofence-events` | Transform engine | Output API | Hub entry and exit events |
| `the-outlier_dispatch-alerts` | Transform engine | Output API | Operational safety and dispatch alerts |

---

## Repository Structure

```text
condense-hackathon/
│
├── frontend/                       # VoltIQ React + Vite + TypeScript + Tailwind + Leaflet UI
│
├── pipeline/
│   │
│   ├── input/
│   │   ├── ev-telemetry/            # 20-EV fleet telemetry Kafka producer
│   │   └── charging-station/        # 4-hub charging bay and load Kafka producer
│   │
│   ├── transform/                   # True-range physics, hub matching and alert processing
│   │
│   └── output-api/                  # Express REST API, stateful Kafka consumer and Gemini AI
│
├── .gitignore
├── LICENSE
└── README.md
```

### Directory Overview

| Directory | Description |
|---|---|
| `frontend/` | Interactive VoltIQ fleet dashboard and visualization interface |
| `pipeline/input/ev-telemetry/` | Generates and publishes EV telemetry to Kafka |
| `pipeline/input/charging-station/` | Generates charging hub and station telemetry |
| `pipeline/transform/` | Processes streaming data and calculates True Range, range margins, geofence events, and safety alerts |
| `pipeline/output-api/` | Consumes processed Kafka topics and exposes REST/SSE endpoints with Gemini AI dispatch assistance |

---

## Technology Stack

### Streaming & Backend

- Condense
- Apache Kafka
- Node.js
- KafkaJS
- Express.js

### Frontend

- React
- Vite
- TypeScript
- Tailwind CSS
- Leaflet

### Artificial Intelligence

- Google Gemini API

### Deployment

- Condense for streaming services and pipeline processing.
- Vercel for the frontend dashboard.

---

## Environment Configuration

Each backend service uses environment variables for its Kafka connection and application configuration.

**Never commit actual credentials, passwords, or API keys to GitHub.**

### Shared Kafka Configuration

Configure the following variables for the backend services:

```env
KAFKA_BROKERS=<your-condense-broker:9093>
KAFKA_USERNAME=<your-kafka-username>
KAFKA_PASSWORD=<your-kafka-password>
KAFKA_SASL_MECHANISM=scram-sha-512
KAFKA_SSL=false
```

Use the actual security settings provided by your Condense broker.

### 1. EV Telemetry Producer

Location: `pipeline/input/ev-telemetry/`

```env
KAFKA_TOPIC=the-outlier_raw-ev-telemetry
TICK_MS=1000
```

### 2. Charging Station Producer

Location: `pipeline/input/charging-station/`

```env
OUTPUT_TOPIC=the-outlier_raw-ev-telemetry
```

### 3. Transform Engine

Location: `pipeline/transform/`

```env
INPUT_TOPIC=the-outlier_raw-ev-telemetry

OUTPUT_RANGE_TOPIC=the-outlier_range-intelligence
OUTPUT_GEOFENCE_TOPIC=the-outlier_hub-geofence-events
OUTPUT_ALERTS_TOPIC=the-outlier_dispatch-alerts

KAFKA_GROUP_ID=the-outlier_range-engine
EMIT_ALERTS=true
```

The transform engine also requires the shared Kafka configuration.

### 4. Output API

Location: `pipeline/output-api/`

```env
RANGE_TOPIC=the-outlier_range-intelligence
GEOFENCE_TOPIC=the-outlier_hub-geofence-events
ALERTS_TOPIC=the-outlier_dispatch-alerts

GEMINI_API_KEY=<your-gemini-api-key>
```

The output API also requires the shared Kafka configuration.

### 5. Frontend

Location: `frontend/`

Create a `.env` file inside the frontend directory:

```env
VITE_API_URL=https://<your-output-api-url>
```

Use the environment variable name expected by the frontend source code.

Never expose Kafka credentials or Gemini API secrets through Vite environment variables.

---

## Local Development

### Prerequisites

- Node.js 20 or later.
- npm.
- Access to a configured Condense Kafka broker.
- Configured environment variables.
- Git.

### 1. Clone the Repository

```bash
git clone https://github.com/siva1104/condense-hackathon.git
cd condense-hackathon
```

### 2. Install Backend Dependencies

Install dependencies separately for each service.

**EV Telemetry Producer**

```bash
cd pipeline/input/ev-telemetry
npm install
```

**Charging Station Producer**

```bash
cd ../charging-station
npm install
```

**Transform Engine**

```bash
cd ../../transform
npm install
```

**Output API**

```bash
cd ../output-api
npm install
```

### 3. Configure Environment Variables

Create the required environment files for each service.

Provide the Condense Kafka broker details and the necessary application configuration.

### 4. Start the Backend Services

Start the EV telemetry producer, charging station producer, transform engine, and output API using the scripts configured in their respective `package.json` files.

Ensure the Kafka broker is reachable and all required topics and permissions are configured.

### 5. Start the Frontend

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

### 6. Build the Frontend for Production

```bash
npm run build
```

The production build is generated in:

```text
frontend/dist/
```

---

## Output API Documentation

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
cd pipeline/transform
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

## Deployment

### Backend & Streaming Services

The backend services are containerized using Dockerfiles and deployed through Condense.

Each service requires its own application configuration and environment variables.

The Condense pipeline connects the producers, transform engine, and output API through Kafka topics.

### Frontend Dashboard

The frontend is deployed using Vercel.

Recommended Vercel configuration:

| Setting | Value |
|---|---|
| Framework Preset | Vite |
| Root Directory | `frontend` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` |

Configure `VITE_API_URL` with the deployed output API URL.

---

## Hackathon Demo

**Project:** VoltIQ — Real-Time EV Range & Fleet Intelligence

**Team:** The Outlier

**Streaming Platform:** Condense

**Dashboard:** [Add deployed Vercel URL]

**Demo Video:** [Add YouTube demo link]

### Demo Walkthrough

1. **Problem Introduction:** Explain why conventional OEM range estimates are insufficient for commercial EV fleet operations.
2. **Condense Architecture:** Demonstrate the two input streams, Kafka topics, transformation engine, and output API.
3. **Live Fleet Monitoring:** Show the Bengaluru fleet map and vehicle telemetry.
4. **True-Range Intelligence:** Compare OEM Range with physics-adjusted True Range and explain the range-loss breakdown.
5. **Charging Hub Intelligence:** Demonstrate charging hub recommendations and geofence events.
6. **Safety Alerts:** Show thermal risk, cell imbalance, and range-margin alerts.
7. **Dispatch Assistance:** Demonstrate custom vehicle dispatch and AI-assisted recommendations.

---

## Why VoltIQ?

VoltIQ aims to move commercial EV fleet operations beyond static battery estimates.

By combining real-time streaming telemetry, physics-based range intelligence, charging hub awareness, and proactive battery safety monitoring, the platform helps operators understand fleet conditions and make more informed operational decisions.

**From estimated range to intelligent range.**

**From reactive monitoring to proactive fleet operations.**

---

## Team

**Team The Outlier**

Built for the Condense Hackathon.

**Product:** VoltIQ  
**Tagline:** Know Your Range. Command Your Fleet.

---

## License

This project is distributed under the terms of the license available in the [`LICENSE`](LICENSE) file.
'''

path = Path("/mnt/data/README.md")
path.write_text(readme, encoding="utf-8")
print(f"Created {path} ({path.stat().st_size:,} bytes)")
