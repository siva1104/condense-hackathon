# Condense Hackathon — Real-Time EV Range & Guided Charging Control Tower

Real-time EV fleet range intelligence and charging dispatch system built on **Condense** and **Condense Managed Kafka** for Configure 2026.

## Modules
- `simulator/` — Synthetic 20-EV Bengaluru telemetry producer (load, weather, terrain, BMS)
- `condense-transform/` — Condense Custom Transform for real-time range and risk calculation
- `backend/` — Node.js + Express Kafka consumer and WebSocket/SSE bridge
- `frontend/` — React + Vite live command dashboard
- `docs/` — Architecture diagrams and Condense pipeline screenshots