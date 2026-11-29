# VoltIQ — Real-Time EV Range & Fleet Intelligence

**Know Your Range. Command Your Fleet.**

VoltIQ is a real-time electric vehicle (EV) fleet intelligence platform designed to help fleet operators make safer, more reliable decisions about vehicle dispatch, battery range, and charging.

The platform streams EV and charging-hub telemetry through **Condense**, processes the data with a custom Node.js transformation service, and presents live fleet intelligence through a React dashboard.

> **Team:** The Outlier

---

## Table of Contents

- [Overview](#overview)
- [Key Capabilities](#key-capabilities)
- [System Architecture](#system-architecture)
- [Streaming Dataflow](#streaming-dataflow)
- [Kafka Topics](#kafka-topics)
- [Technology Stack](#technology-stack)
- [Repository Structure](#repository-structure)
- [How the Platform Works](#how-the-platform-works)
- [Configuration](#configuration)
- [Run Locally](#run-locally)
- [Output API](#output-api)
- [Testing](#testing)
- [Deployment](#deployment)
- [Demo and Access](#demo-and-access)
- [Team](#team)
- [License](#license)

---

## Overview

An EV's displayed range is an estimate. Real-world range can change with battery condition, state of charge, vehicle load, weather, terrain, energy consumption, and driving conditions.

VoltIQ combines live vehicle telemetry with charging-station information to provide a more useful operational view of an EV fleet.

The platform is built around four connected parts:

1. **EV telemetry input** — publishes live telemetry for a simulated fleet of 20 electric vehicles.
2. **Charging-station input** — publishes live bay and hub telemetry for four charging hubs.
3. **Condense streaming pipeline** — joins and processes the incoming streams, calculates range intelligence, and emits geofence events and dispatch alerts.
4. **Fleet Control Tower** — consumes the processed data through an API and streams updates to the dashboard.

## Key Capabilities

### Real-world range intelligence

- Estimates usable driving range from live battery and vehicle telemetry.
- Compares estimated range with the remaining route requirement.
- Calculates range margin to identify journeys that may not have a sufficient safety buffer.
- Accounts for operational factors such as vehicle load, weather, terrain, and energy consumption when those inputs are available.

### Charging-hub awareness

- Ingests telemetry from four charging hubs.
- Combines vehicle and hub information in the streaming transformation.
- Tracks hub geofence events and charging-related operational information.
- Helps identify a relevant charging hub when a vehicle needs charging support.

### Battery and vehicle risk alerts

The processing pipeline evaluates incoming telemetry and can produce alerts for conditions such as:

- Low range margin.
- Sustained high battery temperature / thermal risk.
- Battery cell imbalance.
- Charging-hub geofence transitions.

Alerts are published as streaming events so that the dashboard can surface operational risks.

### Live fleet dashboard

The VoltIQ dashboard is designed to bring fleet status, vehicle information, range intelligence, charging hubs, and alerts into one operational interface.

### AI-assisted dispatch

The output API includes an AI-assisted dispatch capability using Gemini when configured. A rules-based fallback is available when AI assistance cannot be used.

---

## System Architecture

### End-to-End Architecture Diagram

![VoltIQ System Architecture](assets/system-architecture.png)

### Live Condense Pipeline Topology

![Condense Live Pipeline](assets/condense-pipeline.png)

### Streaming Dataflow

```mermaid
flowchart LR
    A["EV Telemetry<br/>pipeline/input/ev-telemetry · 20 EVs"] --> T1[("the-outlier_raw-telemetry")]
    B["Charging Station<br/>pipeline/input/charging-station · 4 Hubs"] --> T2[("the-outlier_hub-telemetry")]

    T1 --> C["ev-range-transform<br/>True Range · Bay Join · Alerts"]
    T2 --> C

    C --> T3[("the-outlier_hub-geofence-events")]
    C --> T4[("the-outlier_range-intelligence")]
    C --> T5[("the-outlier_dispatch-alerts")]

    T3 --> D["EV Fleet Control Tower API<br/>SSE Stream · Snapshot · AI"]
    T4 --> D
    T5 --> D

    D -->|"HTTPS / SSE · 1 Hz"| E["VoltIQ EV Control Tower UI<br/>React · Leaflet · Live AI"]
```

### Architecture components

| Component | Responsibility |
|---|---|
| EV telemetry producer | Generates and publishes telemetry for the simulated EV fleet. |
| Charging-station producer | Publishes charging-hub and bay telemetry. |
| Condense | Provides the Kafka-compatible streaming infrastructure used to move telemetry and processed events. |
| `ev-range-transform` | Consumes both input streams, performs range and hub-related processing, and publishes enriched output events. |
| EV Fleet Control Tower API | Consumes processed topics, maintains the current fleet view, and exposes REST and Server-Sent Events (SSE) endpoints. |
| VoltIQ dashboard | Displays live fleet information and operational intelligence. |

---

## Kafka Topics

The streaming pipeline uses the following topics:

| Topic | Purpose |
|---|---|
| `the-outlier_raw-telemetry` | Raw EV telemetry from the vehicle producer. |
| `the-outlier_hub-telemetry` | Charging-hub and bay telemetry from the charging-station producer. |
| `the-outlier_hub-geofence-events` | Vehicle-to-hub geofence events produced by the transformation service. |
| `the-outlier_range-intelligence` | Enriched range and vehicle intelligence. |
| `the-outlier_dispatch-alerts` | Operational alerts and recommended dispatch actions. |

The transform service consumes the two input topics and publishes the three processed topics. The output API consumes the processed topics for dashboard delivery.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| Map and fleet visualization | Leaflet |
| Streaming infrastructure | Condense / Kafka-compatible topics |
| Producers and stream processing | Node.js, KafkaJS |
| Output API | Node.js, Express |
| Live dashboard updates | Server-Sent Events (SSE) |
| AI assistance | Google Gemini 2.5 Flash (when configured) |
| Deployment | Condense for streaming services; Vercel for the frontend, if deployed |

---

## Repository Structure

```text
condense-hackathon/
├── assets/
│   ├── system-architecture.png
│   └── condense-pipeline.png
├── frontend/                       # VoltIQ React + Vite dashboard
├── pipeline/
│   ├── input/
│   │   ├── ev-telemetry/            # EV fleet telemetry producer
│   │   └── charging-station/        # Charging-hub telemetry producer
│   ├── transform/                  # Range, hub matching, and alert processing
│   └── output-api/                 # Express API, Kafka consumer, and AI dispatch
├── .gitignore
├── LICENSE
└── README.md
```

---

## How the Platform Works

1. **Generate telemetry:** The EV producer emits vehicle telemetry. The charging-station producer emits hub and bay telemetry.
2. **Stream the inputs:** The producers publish to their respective Condense/Kafka topics.
3. **Process and enrich:** `ev-range-transform` consumes both input streams and applies the range, hub-matching, geofence, and alert logic.
4. **Publish intelligence:** The transform service publishes range intelligence, geofence events, and dispatch alerts to their output topics.
5. **Consume the outputs:** The Fleet Control Tower API consumes the processed topics and maintains the latest fleet state.
6. **Update the dashboard:** The frontend retrieves snapshots over HTTPS and receives live updates through SSE.

---

## Configuration

Each service is configured through environment variables. Keep credentials and API keys in local environment files or the deployment platform's secret manager.

Typical configuration values include:

### Streaming services

- Kafka/Condense broker address.
- Kafka username and password.
- SASL mechanism and SSL configuration.
- Input and output topic names.
- Consumer group IDs.

### Output API

- Port configuration.
- Kafka/Condense connection settings.
- Topic names.
- Optional Gemini API key.

### Frontend

- The deployed or local output API base URL, using the environment variable name expected by the frontend application.

**Security:** Do not commit `.env` files, broker passwords, API keys, access tokens, or other credentials to GitHub. Use placeholder values in example configuration files.

---

## Run Locally

The repository contains separate frontend and pipeline services. Install dependencies in each service directory before starting it.

### 1. Clone the repository

```bash
git clone https://github.com/siva1104/condense-hackathon.git
cd condense-hackathon
```

### 2. Install frontend dependencies

```bash
cd frontend
npm install
```

Configure the frontend API base URL using the environment variable read by the frontend code, then start the Vite development server using the script defined in `frontend/package.json` (commonly `npm run dev`).

### 3. Install producer dependencies

Install dependencies separately in:

```text
pipeline/input/ev-telemetry
pipeline/input/charging-station
```

Configure each producer with the appropriate Condense/Kafka connection credentials and topic names. Start each producer using the scripts defined in its `package.json`.

### 4. Install and start the transform service

```bash
cd pipeline/transform
npm install
```

Configure the input topics, output topics, broker connection, and consumer group. Start the transform service using the script defined in `pipeline/transform/package.json`.

### 5. Install and start the output API

```bash
cd pipeline/output-api
npm install
```

Configure the broker connection, processed topic names, and optional Gemini API key. Start the API using the script defined in `pipeline/output-api/package.json`.

> **Note:** Exact npm scripts and environment-variable names can vary by service version. Use each service's `package.json` and environment example as the source of truth. Start the streaming infrastructure and backend services before connecting the dashboard.

---

## Output API

The Fleet Control Tower API provides the dashboard with fleet data and live updates.

| Endpoint | Purpose |
|---|---|
| `/` | Service information and status. |
| `/api/health` | Health and connection status. |
| `/api/snapshot` | Current fleet snapshot. |
| `/api/stream` | Server-Sent Events stream for live updates. |
| `/api/agent` | AI-assisted dispatch interaction. |

The API consumes the processed Kafka topics and provides a unified interface for the frontend.

---

## Testing

The transform service includes automated tests for core processing logic and validation.

Run the test suite from the transform service directory:

```bash
cd pipeline/transform
npm test
```

The project has previously passed a 25-test transform test suite. Re-run the tests against the current checkout before relying on that result for a new release.

---

## Deployment

The platform is split into independently deployable services:

- **Input producers:** deploy the EV telemetry and charging-station producers with their required streaming credentials.
- **Transform service:** deploy `pipeline/transform` as the Condense-connected stream processor.
- **Output API:** deploy `pipeline/output-api` as the dashboard-facing API and Kafka consumer.
- **Frontend:** deploy `frontend` to a static frontend hosting provider such as Vercel, configured with the deployed API base URL.

Before sharing a deployment:

1. Confirm that both input producers are publishing.
2. Confirm that the transform service is consuming both input topics.
3. Confirm that all three processed topics are receiving events.
4. Check `/api/health` and `/api/snapshot`.
5. Open the dashboard and verify that live updates arrive.
6. Confirm that no credentials or private environment files are included in the public repository.

---

## Demo and Access

- **GitHub repository:** https://github.com/siva1104/condense-hackathon
- **Live dashboard:** Add the deployed frontend URL.
- **Demo video:** Add the public or unlisted video URL.

For a hackathon evaluation, provide the dashboard URL, a short demonstration video, and any required Condense access instructions separately through the official submission form. Never include passwords or secret credentials in this README.

---

## Team

**The Outlier**

Built for the Condense hackathon.

---

## License

This project is open source under the license specified in the [`LICENSE`](LICENSE) file.
"""

path = Path("/mnt/data/README.md")
path.write_text(readme, encoding="utf-8")
print(f"Created {path} ({path.stat().st_size:,} bytes)")
