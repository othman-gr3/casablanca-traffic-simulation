"""Max-Pressure agent for one signalised intersection (reactive agent with internal state)."""
import traci


class MaxPressureAgent:
    def __init__(self, tls_id, min_green=10, max_green=60, yellow=3, all_red=2):
        self.tls = tls_id
        self.min_green, self.max_green = min_green, max_green
        self.yellow, self.all_red = yellow, all_red

        logic = traci.trafficlight.getAllProgramLogics(tls_id)[0]
        states = [p.state for p in logic.phases]
        # green phases = phases with a green and no yellow; keep order, drop duplicates
        self.greens = []
        for s in states:
            if ("G" in s or "g" in s) and "y" not in s and s not in self.greens:
                self.greens.append(s)
        self.links = traci.trafficlight.getControlledLinks(tls_id)
        self.n = len(self.links)

        # internal state: a small state machine green -> yellow -> all red -> green
        self.cur, self.next = 0, 0
        self.stage, self.timer = "green", 0
        self.decisions = []          # one record per phase change (for the safety check)
        self._green_started = 0.0
        traci.trafficlight.setRedYellowGreenState(tls_id, self.greens[0])

    @property
    def label(self):
        """Current state of the agent, e.g. 'green:0', 'yellow:0', 'allred:0'."""
        return f"{self.stage}:{self.cur}"

    def _queue(self, lane):
        return traci.lane.getLastStepHaltingNumber(lane)

    def pressures(self):
        """Pressure of each green phase = sum over its movements of (in-queue - out-queue)."""
        q = {}
        result = []
        for state in self.greens:
            p = 0
            for i, ch in enumerate(state):
                if ch in "Gg":
                    for (lane_in, lane_out, _via) in self.links[i]:
                        for lane in (lane_in, lane_out):
                            if lane not in q:
                                q[lane] = self._queue(lane)
                        p += q[lane_in] - q[lane_out]
            result.append(p)
        return result

    def decide(self, t):
        """Called once per simulated second, before the simulation advances."""
        self.timer += 1
        if self.stage == "green":
            if self.timer >= self.min_green:
                p = self.pressures()
                best = max(range(len(p)), key=lambda k: (p[k], k == self.cur))
                if self.timer >= self.max_green and best == self.cur:
                    others = [k for k in range(len(p)) if k != self.cur]
                    best = max(others, key=lambda k: p[k]) if others else self.cur
                if best != self.cur:
                    self.next = best
                    self.stage, self.timer = "yellow", 0
                    traci.trafficlight.setRedYellowGreenState(
                        self.tls, self.greens[self.cur].replace("G", "y").replace("g", "y"))
                    self.decisions.append({
                        "t": t, "from": self.cur, "to": best, "pressures": p,
                        "green_duration": t - self._green_started})
        elif self.stage == "yellow" and self.timer >= self.yellow:
            self.stage, self.timer = "allred", 0
            traci.trafficlight.setRedYellowGreenState(self.tls, "r" * self.n)
        elif self.stage == "allred" and self.timer >= self.all_red:
            self.stage, self.timer = "green", 0
            self.cur = self.next
            self._green_started = t
            traci.trafficlight.setRedYellowGreenState(self.tls, self.greens[self.cur])