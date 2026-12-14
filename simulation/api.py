"""Internal simulation-service REST API: start, stop, status, and scenario catalog."""
import os
import subprocess
import sys
import time

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from scenario_loader import extract_network_topology, list_scenarios, load_scenario

HERE = os.path.dirname(os.path.abspath(__file__))

app = FastAPI(title="Service de simulation")

run = {
    "proc": None,
    "run_id": None,
    "scenario": None,
    "seed": None,
    "controller": None,
    "steps": None,
    "stop_file": None,
    "ready_file": None,
    "stop_requested": False,
    "log": None,
}


class StartRequest(BaseModel):
    run_id: int
    scenario: str = "casablanca_medium"
    seed: int | None = None
    controller: str = Field(default="FIXED", pattern="^(FIXED|MAXPRESSURE)$")
    steps: int | None = None
    delay: float = 0.0
    dry_run: bool = False


def current_state() -> str:
    proc = run["proc"]
    if proc is None:
        return "idle"
    code = proc.poll()
    if code is None:
        return "running"
    if run["stop_requested"]:
        return "stopped"
    return "finished" if code == 0 else "error"


@app.get("/scenarios")
def scenarios():
    return list_scenarios()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/scenarios/{scenario_id}/topology")
def scenario_topology(scenario_id: str):
    try:
        return extract_network_topology(load_scenario(scenario_id))
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc


@app.post("/commands/start")
@app.post("/start")
def start(req: StartRequest):
    if current_state() == "running":
        raise HTTPException(409, "A simulation is already running")

    try:
        scenario_cfg = load_scenario(req.scenario)
    except FileNotFoundError as exc:
        raise HTTPException(422, str(exc)) from exc

    seed = req.seed if req.seed is not None else scenario_cfg.seed_default
    steps = req.steps if req.steps is not None else scenario_cfg.duree_simulee
    if steps <= 0:
        raise HTTPException(422, "steps must be positive")

    stop_file = os.path.join(HERE, f"stop_{req.run_id}.flag")
    ready_file = os.path.join(HERE, f"ready_{req.run_id}.flag")
    for flag in (stop_file, ready_file):
        if os.path.exists(flag):
            os.remove(flag)

    log_path = os.path.join(HERE, f"sim_{req.run_id}.log")
    cmd = [
        sys.executable,
        os.path.join(HERE, "sim_publisher.py"),
        "--scenario", scenario_cfg.id,
        "--seed", str(seed),
        "--steps", str(steps),
        "--run-id", str(req.run_id),
        "--controller", req.controller,
        "--delay", str(req.delay),
        "--stop-file", stop_file,
        "--ready-file", ready_file,
    ]
    if req.dry_run:
        cmd += ["--dry-run", os.path.join(HERE, f"events_{req.run_id}.jsonl")]

    log = open(log_path, "w", encoding="utf-8")
    proc = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT, cwd=HERE)
    log.close()

    run.update(
        proc=proc,
        run_id=req.run_id,
        scenario=scenario_cfg.id,
        seed=seed,
        controller=req.controller,
        steps=steps,
        stop_file=stop_file,
        ready_file=ready_file,
        stop_requested=False,
        log=log_path,
    )

    deadline = time.monotonic() + 30.0
    while time.monotonic() < deadline:
        if os.path.exists(ready_file):
            return {
                "run_id": req.run_id,
                "scenario": scenario_cfg.id,
                "seed": seed,
                "controller": req.controller,
                "steps": steps,
                "state": "running",
            }
        if proc.poll() is not None:
            tail = []
            if os.path.exists(log_path):
                with open(log_path, encoding="utf-8", errors="replace") as f:
                    tail = f.read().strip().splitlines()[-10:]
            raise HTTPException(502, {"message": "Simulation process failed on startup", "log_tail": tail})
        time.sleep(0.05)

    raise HTTPException(504, "Timed out waiting for SUMO startup readiness")


@app.post("/commands/stop")
@app.post("/stop")
def stop():
    if current_state() != "running":
        raise HTTPException(409, "No simulation is running")
    open(run["stop_file"], "w", encoding="utf-8").close()
    run["stop_requested"] = True
    try:
        run["proc"].wait(timeout=15)
    except subprocess.TimeoutExpired:
        run["proc"].terminate()
        run["proc"].wait()
    return {"run_id": run["run_id"], "state": current_state()}


@app.get("/status")
def status():
    state = current_state()
    info = {
        "state": state,
        "run_id": run["run_id"],
        "scenario": run["scenario"],
        "seed": run["seed"],
        "controller": run["controller"],
        "steps": run["steps"],
    }
    if state == "error" and run["log"] and os.path.exists(run["log"]):
        with open(run["log"], encoding="utf-8", errors="replace") as f:
            info["log_tail"] = f.read().strip().splitlines()[-5:]
    return info
