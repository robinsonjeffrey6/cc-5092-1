#!/usr/bin/env python3
"""Independent verifier for shadow-door saves.

Run with -I so an untrusted save directory cannot shadow the stdlib:
    python3 -I tools/verify_saves.py saves/save-a-adaptive.json saves/save-b-fixed.json

The verifier only trusts the JSON document and recomputes every claim from it:
  * endpoint sampled angles coincide across the two saves
  * one save contains an interior mutual-slit intersection, the other none
  * light duration is reconstructed from the wall's own recorded bands
  * the bolt-drop record agrees with the player's final side
  * adaptive saves actually used analytic jumps or shrunk steps
"""
import json
import math
import sys

TAU = 2.0 * math.pi
ANGLE_TOL = 1e-9
INTERIOR_EPS = 1e-6


def load(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def recorded_light_seconds(wall):
    """Inverse calculation straight from the recorded light/dark bands."""
    res = float(wall["resolution"])
    bands = wall["bands"]
    intervals = []
    start = None
    for i, b in enumerate(bands):
        if b == 1 and start is None:
            start = i * res
        elif b == 0 and start is not None:
            intervals.append((start, i * res))
            start = None
    if start is not None:
        intervals.append((start, len(bands) * res))
    return sum(b - a for a, b in intervals), intervals


def interior_crossings(save):
    duration = save["config"]["duration"]
    return [
        c
        for c in save["result"]["slitCrossings"]
        if INTERIOR_EPS < c["t"] < duration - INTERIOR_EPS
    ]


def check_pair(path_a, path_b):
    a, b = load(path_a), load(path_b)
    ra, rb = a["result"], b["result"]
    failures = []

    def expect(cond, msg):
        print(("  ok  " if cond else " FAIL ") + msg)
        if not cond:
            failures.append(msg)

    print(f"pair: {path_a}  <->  {path_b}")

    dt = abs(ra["towerThetaEnd"] - rb["towerThetaEnd"])
    dr = abs(ra["roomThetaEnd"] - rb["roomThetaEnd"])
    # Endpoints are modulo-TAU angles, so compare on the circle.
    dt = min(dt, TAU - dt)
    dr = min(dr, TAU - dr)
    expect(dt <= ANGLE_TOL, f"tower endpoint angles coincide (delta={dt:.2e})")
    expect(dr <= ANGLE_TOL, f"room endpoint angles coincide (delta={dr:.2e})")

    ca, cb = interior_crossings(a), interior_crossings(b)
    expect(len(ca) >= 2, f"save A has interior slit intersections ({len(ca)} edges)")
    expect(len(cb) == 0, f"save B has no interior slit intersection ({len(cb)} edges)")

    # Reconstruct light from the wall record rather than the clock model.
    lit_a, iv_a = recorded_light_seconds(ra["wall"])
    lit_b, _ = recorded_light_seconds(rb["wall"])
    expect(lit_a > 0, f"save A wall records light ({lit_a:.4f}s over {len(iv_a)} band(s))")
    expect(abs(lit_a - ra["wall"]["totalLitDuration"]) < 1e-9,
           "save A inverse duration matches stored summary")
    expect(lit_b == 0, f"save B wall records no light ({lit_b:.4f}s)")

    # Solver behaviour required by the adaptive strategy.
    if a.get("mode") == "adaptive":
        strat = a.get("strategy")
        chosen = {s["choice"] for s in ra["solverLog"]}
        if strat == "analytic":
            expect("analytic-intersection" in chosen,
                   "adaptive save jumped to exact intersection times")
        elif strat == "fine":
            expect("shrink-step" in chosen, "fine save shortened steps near crossings")

    # Bolt drop must be consistent with the side the player ended on.
    for save in (a, b):
        r = save["result"]
        side = r["finalSide"]
        expect(side in ("far", "room"), f"{save.get('label')}: final side recorded ({side})")
        for drop in r["boltDrops"]:
            expect(drop["crossed"] == (drop["playerX"] >= drop["thresholdX"]),
                   f"{save.get('label')}: drop crossing flag matches player position")
        if r["outcome"] in ("passed", "passed-before-shut"):
            expect(side == "far", f"{save.get('label')}: passing run ends on far side")
        if r["outcome"] == "locked-out":
            expect(side == "room", f"{save.get('label')}: locked-out run stays room side")

    print(f"  outcome A={ra['outcome']} side={ra['finalSide']} | "
          f"outcome B={rb['outcome']} side={rb['finalSide']}")
    print("  result:", "PASS" if not failures else f"{len(failures)} FAILURE(S)")
    return not failures


def main(argv):
    if len(argv) != 3:
        print(__doc__)
        return 2
    return 0 if check_pair(argv[1], argv[2]) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
