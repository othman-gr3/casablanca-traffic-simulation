# Casablanca Traffic Simulation

A SUMO-based traffic simulation for a Casablanca boulevard and signalized
intersection. The Python tools compare fixed-time signals with an adaptive
Max-Pressure controller, stream per-second traffic measurements to Kafka (or
to a local JSONL file), and analyze vehicle speeds, stops, and waiting times.

**GitHub description:** SUMO-based Casablanca traffic simulation with adaptive
Max-Pressure signal control, Kafka event streaming, FastAPI run controls, and
offline traffic analytics.

## What is implemented

- **SUMO scenario:** OpenStreetMap-derived road network and configurable
  eastbound, westbound, and side-road vehicle flows.
- **Signal control:** SUMO's configured signal program (`FIXED`) or a Python
  Max-Pressure agent (`MAXPRESSURE`) with green, yellow, and all-red stages.
- **Event publishing:** One event per simulated second, split across
  `simulation.events`, `vehicle.observations`, `intersection.state`, and
  `signal.decisions`. The legacy `traffic.metrics` event remains available for
  backward compatibility.
- **Run-control API:** FastAPI endpoints to start, stop, and check a simulation.
- **Tracking service:** Kafka-based vehicle trajectory and indicator processing
  on `vehicle.indicators`, including stops, waiting, travel time, and flow.
- **API gateway:** Spring Cloud Gateway routes manager requests and provides
  browser CORS. Analysts create accounts and each account sees its own runs and
  campaigns; there are no role levels.
- **Supervision:** Python Kafka consumer applies corridor speed and phase-change
  thresholds, publishing versioned events to `supervision.alerts`.
- **Manager:** Spring Boot 4.2 REST and STOMP WebSocket service
  with PostgreSQL history.
- **Dashboard:** React 19, MUI 7, and Plotly live and history visualization.
- **Local infrastructure:** Docker Compose configuration for all core services.

## Architecture and current scope

```text
SUMO + TraCI
  -> FastAPI start/stop/status
  -> FIXED or Max-Pressure
  -> split Kafka topics
        simulation.events
        vehicle.observations
        intersection.state
        signal.decisions
             |
             +--> tracking service
             |      -> vehicle.indicators
             |
             +--> supervision service
             |      -> supervision.alerts
             |
             +--> Spring Cloud Gateway :8080
                    -> Spring Boot manager :8080
                    -> PostgreSQL
                    -> WebSocket
                         -> React 19 + MUI + Plotly dashboard
```

Analysts can create an account or sign in to the dashboard. The manager issues
short-lived signed access tokens, hashes passwords before storage, associates
simulations and campaigns with their owner, and checks ownership for history,
analysis, comparisons, campaigns, and STOMP subscriptions. All accounts have the
same permissions. The first registered account adopts existing unassigned
history; later accounts only see their own data. The dashboard uses STOMP for
simulation observations, intersection state, and indicators.

## Project layout

| Path | Purpose |
| --- | --- |
| `docker-compose.yml` | Starts Kafka, PostgreSQL, simulation, tracker, supervision, gateway, manager, and dashboard. |
| `.env.example` | Template for local database and authentication settings; copy to `.env`. |
| `requirements.txt` | Python packages used by the API, Kafka publisher, and analysis. |
| `simulation/casablanca.sumocfg` | SUMO run configuration, network/route references, time range, and random seed. |
| `simulation/map.osm` | OpenStreetMap source data for the area. |
| `simulation/net_raw.net.xml` | SUMO network generated from the OSM data. |
| `simulation/speed.edg.xml` | Speed overrides used when building the final SUMO network. |
| `simulation/net.net.xml` | Final SUMO network used by the scenario. |
| `simulation/flows.rou.xml` | Vehicle type and traffic flow definitions. |
| `simulation/agent.py` | Max-Pressure traffic signal controller. |
| `simulation/sim_publisher.py` | Runs SUMO and publishes or writes simulation events. |
| `simulation/api.py` | FastAPI start, stop, and status endpoints. |
| `simulation/kafka_to_jsonl.py` | Converts Kafka or dry-run events to the tracker input format. |
| `simulation/tracker.py` | Computes vehicle metrics and creates analysis outputs. |
| `simulation/tracking_service.py` | Kafka tracking service that publishes `vehicle.indicators`. |
| `simulation/supervision_service.py` | Consumes intersection and decision events and publishes corridor alerts. |
| `simulation/monitor.py` | Standalone SUMO monitoring and plotting script. |
| `backend/` | Spring Boot 4.2 manager, REST/WebSocket API, Kafka consumers, and JPA persistence. |
| `gateway/` | Spring Cloud Gateway service routes. |
| `frontend/` | React 19 + TypeScript + MUI 7 + Plotly dashboard. |

Generated event logs, CSV reports, PNG plots, simulation logs, local environment
files, and Python caches are excluded from Git. Run the scripts to recreate
those outputs locally.

## Requirements

- Python 3.10 or newer
- Eclipse SUMO, including `sumo` (and optionally `sumo-gui`)
- Docker Desktop with Docker Compose, if using Kafka/PostgreSQL
- Java 17 or newer and Maven 3.9+, if building/running the Spring services locally
- SUMO's Python tools available via the `SUMO_HOME` environment variable

### Set up Python and SUMO (Windows PowerShell)

From the project root:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

Set `SUMO_HOME` to your SUMO installation directory (adjust the path to your
installation). The scripts add its `tools` directory so Python can import
TraCI.

```powershell
$env:SUMO_HOME = "C:\Program Files (x86)\Eclipse\Sumo"
$env:Path = "$env:SUMO_HOME\bin;$env:Path"
```

## Run a simulation

### Local dry run (no Kafka required)

From the `simulation` folder:

```powershell
python sim_publisher.py --cfg casablanca.sumocfg --steps 600 --run-id 1 --controller MAXPRESSURE --dry-run events_dry.jsonl
python tracking_service.py --file events_dry.vehicle_observations.jsonl --out vehicle_indicators.jsonl
```

The offline tracker writes JSON indicators to `vehicle_indicators.jsonl`.
`tracker.py` remains available for the earlier CSV and PNG analysis workflow.

### Kafka-backed run

1. In the project root, copy `.env.example` to `.env`, set a strong local
   `POSTGRES_PASSWORD`, and replace `JWT_SECRET` with a random secret of at least
   32 characters. Do not commit `.env`.
2. Start the supporting services:

   ```powershell
   docker compose up -d --build
   ```

3. Open <http://localhost:3000> and use the dashboard. The gateway is available
   at <http://localhost:8080>.

4. From the `simulation` folder, run the publisher without `--dry-run`:

   ```powershell
   python sim_publisher.py --cfg casablanca.sumocfg --steps 600 --run-id 1 --controller FIXED
   ```

6. Read the Kafka events into an analysis file:

   ```powershell
   python kafka_to_jsonl.py --run-id 1 --out vehicle_events.jsonl
   python tracker.py --events vehicle_events.jsonl
   ```

The Kafka consumer waits for five seconds of silence before it exits. Use the
same run ID to select the events from a specific simulation.

### Run the control API

From the `simulation` folder, start the API:

```powershell
python -m uvicorn api:app --port 8000
```

Interactive API documentation is available at <http://localhost:8000/docs>.
The API provides:

- `POST /start` — start a run; request fields include `run_id`, `controller`,
  `steps`, `delay`, and `dry_run`.
- `POST /stop` — request a clean stop.
- `GET /status` — check the current or most recent run.

For example, start a local dry run from another PowerShell window:

```powershell
Invoke-RestMethod -Uri http://localhost:8000/start -Method Post `
  -ContentType "application/json" `
  -Body '{"run_id":1,"controller":"MAXPRESSURE","steps":600,"dry_run":true}'
```

## Kafka event contracts

Every split-topic event uses `schema_version: 1`, `event_type`, `run_id`,
`intersection_id`, and `t`.

- `simulation.events`: `simulation.started` and `simulation.finished` with
  status, controller, requested steps, and completed steps.
- `vehicle.observations`: `position` observations and a final `exit`
  observation for each vehicle.
- `intersection.state`: traffic-light phase, boulevard mean speed, and road
  queue/speed/wait data.
- `signal.decisions`: old and new phase numbers, Max-Pressure values, and green
  duration.
- `vehicle.indicators`: per-vehicle travel time, stops, waiting time, mean speed,
  speed curves, and 60-second flow indicators.
- `supervision.alerts`: threshold alerts with schema version, run/intersection
  identifiers, simulation time, severity, type, message, and idempotency key.

The supervision service emits `LOW_BOULEVARD_SPEED` when mean speed is below
5 m/s, and `FREQUENT_PHASE_CHANGES` when at least four Max-Pressure decisions
or phase changes occur in its rolling 60-second simulation-time window. Each
threshold transition emits one alert; it re-arms after the condition clears.

## Service build checks

The manager uses PostgreSQL in Compose and H2 for Java tests. Focused checks
from the repository root:

```powershell
mvn -f gateway/pom.xml test
mvn -f backend/pom.xml test
python -m unittest discover -s simulation -p "test_supervision_service.py"
cd frontend
npm run build
```

Flow is calculated as the number of vehicles whose explicit `exit`
observation falls in a 60-second tumbling window. The `hourly_equivalent`
field extrapolates that window to 60 minutes; it is a rate estimate, not a
measured hourly flow.

## Traffic analysis

`tracker.py` expects one JSON object per line with vehicle ID (`veh`), time
(`t`), boulevard position (`x`), speed, and waiting time. It can filter the
analysis by warm-up period, vehicle, stop-line position, and time window:

```powershell
python tracker.py --events vehicle_events.jsonl --warmup 300 --window 600 1000
```

Use `--help` on the scripts for all command-line options. The `monitor.py`
script is a separate direct-SUMO monitoring workflow; it writes road and
boulevard metrics and `metrics.png`.

## OpenStreetMap attribution

The scenario's `map.osm` data is from OpenStreetMap and is available under the
Open Database License (ODbL). © OpenStreetMap contributors.
<https://www.openstreetmap.org/copyright>

## License

No license has been selected for the project code yet. Unless a license is
added, the code is subject to the applicable default copyright rules.
