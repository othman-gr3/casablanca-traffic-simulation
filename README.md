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
- **Event publishing:** One event per simulated second, sent to Kafka topic
  `traffic.metrics` or written to a JSONL file for offline runs.
- **Run-control API:** FastAPI endpoints to start, stop, and check a simulation.
- **Offline analytics:** Per-vehicle summaries, speed-by-road-segment data,
  waiting-time classes, and plots.
- **Local infrastructure:** Docker Compose configuration for Kafka and
  PostgreSQL.

## Architecture and current scope

```text
SUMO network and vehicle flows
             |
      TraCI simulation
             |
   FIXED or Max-Pressure
             |
  Kafka: traffic.metrics
       or local JSONL
             |
    kafka_to_jsonl.py
             |
   vehicle_events.jsonl
             |
       tracker.py
             |
     CSVs and plots

FastAPI -------- starts/stops the simulation and reports status
Docker Compose - provides Kafka and PostgreSQL for local development
```

The current repository contains the Python simulation, publisher, API, and
analysis scripts. A Spring Boot backend, React dashboard, and application code
that reads or writes PostgreSQL are **not included** in this folder; the
architecture diagram describing those components should be treated as a
proposed/future design, not as implemented functionality.

## Project layout

| Path | Purpose |
| --- | --- |
| `docker-compose.yml` | Starts Kafka and PostgreSQL for local development. |
| `.env.example` | Template for local PostgreSQL settings; copy to `.env`. |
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
| `simulation/monitor.py` | Standalone SUMO monitoring and plotting script. |

Generated event logs, CSV reports, PNG plots, simulation logs, local environment
files, and Python caches are excluded from Git. Run the scripts to recreate
those outputs locally.

## Requirements

- Python 3.10 or newer
- Eclipse SUMO, including `sumo` (and optionally `sumo-gui`)
- Docker Desktop with Docker Compose, if using Kafka/PostgreSQL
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
python kafka_to_jsonl.py --file events_dry.jsonl --run-id 1 --out vehicle_events.jsonl
python tracker.py --events vehicle_events.jsonl
```

The tracker writes `vehicle_summary.csv`, `segment_speeds.csv`, and the plots
`vehicle_profile.png`, `space_time.png`, and `overview.png` to the current
directory.

### Kafka-backed run

1. In the project root, copy `.env.example` to `.env` and set a strong local
   `POSTGRES_PASSWORD`. Do not commit `.env`.
2. Start the supporting services:

   ```powershell
   docker compose up -d
   ```

3. From the `simulation` folder, run the publisher without `--dry-run`:

   ```powershell
   python sim_publisher.py --cfg casablanca.sumocfg --steps 600 --run-id 1 --controller FIXED
   ```

4. Read the Kafka events into an analysis file:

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
