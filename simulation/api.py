"""
Control service (stage 4): FastAPI with three endpoints to start, stop and
follow the simulation. It only starts/stops the simulation service; it holds no
traffic logic.

Run:  python -m uvicorn api:app --port 8000
Docs: http://localhost:8000/docs
"""
import os
import subprocess
import sys

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

HERE = os.path.dirname(os.path.abspath(__file__))
CFG = os.path.join(HERE, "casablanca.sumocfg")
TLS = "cluster_2568696260_2568696357_428420353_428420354"

app = FastAPI(title="Service de simulation")

# one simulation at a time: this dictionary holds the current (or last) run
run = {"proc": None, "run_id": None, "controller": None, "steps": None,
       "stop_file": None, "stop_requested": False, "log": None}


class StartRequest(BaseModel):
    run_id: int
    controller: str = "FIXED"          # FIXED or MAXPRESSURE
    steps: int = 3600
    delay: float = 0.0                 # seconds between events (0.05 to 0.1 for a live dashboard)
    dry_run: bool = False              # write events to a file instead of Kafka (tests)


def current_state():
    proc = run["proc"]
    if proc is None:
        return "idle"
    code = proc.poll()
    if code is None:
        return "running"
    if run["stop_requested"]:
        return "stopped"
    return "finished" if code == 0 else "error"


@app.post("/start")
def start(req: StartRequest):
    if current_state() == "running":
        raise HTTPException(409, "A simulation is already running")
    if req.controller not in ("FIXED", "MAXPRESSURE"):
        raise HTTPException(422, "controller must be FIXED or MAXPRESSURE")
    if not os.path.exists(CFG):
        raise HTTPException(404, "Scenario not found: casablanca.sumocfg")

    stop_file = os.path.join(HERE, f"stop_{req.run_id}.flag")
    if os.path.exists(stop_file):
        os.remove(stop_file)
    log_path = os.path.join(HERE, f"sim_{req.run_id}.log")
    cmd = [sys.executable, os.path.join(HERE, "sim_publisher.py"),
           "--cfg", CFG, "--tls", TLS, "--steps", str(req.steps),
           "--run-id", str(req.run_id), "--controller", req.controller,
           "--delay", str(req.delay), "--stop-file", stop_file]
    if req.dry_run:
        cmd += ["--dry-run", os.path.join(HERE, f"events_{req.run_id}.jsonl")]

    log = open(log_path, "w")
    proc = subprocess.Popen(cmd, stdout=log, stderr=subprocess.STDOUT, cwd=HERE)
    run.update(proc=proc, run_id=req.run_id, controller=req.controller, steps=req.steps,
               stop_file=stop_file, stop_requested=False, log=log_path)
    return {"run_id": req.run_id, "state": "running"}


@app.post("/stop")
def stop():
    if current_state() != "running":
        raise HTTPException(409, "No simulation is running")
    open(run["stop_file"], "w").close()      # the simulation ends cleanly at the next step
    run["stop_requested"] = True
    try:
        run["proc"].wait(timeout=15)
    except subprocess.TimeoutExpired:
        run["proc"].terminate()              # last resort
        run["proc"].wait()
    return {"run_id": run["run_id"], "state": current_state()}


@app.get("/status")
def status():
    state = current_state()
    info = {"state": state, "run_id": run["run_id"], "controller": run["controller"],
            "steps": run["steps"]}
    if state == "error" and run["log"] and os.path.exists(run["log"]):
        with open(run["log"], errors="replace") as f:
            info["log_tail"] = f.read().strip().splitlines()[-5:]
    return info