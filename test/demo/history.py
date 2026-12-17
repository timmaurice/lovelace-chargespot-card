#!/usr/bin/env python3
"""Writes a week of invented charging history for the demo points into the recorder database.

Run it with the demo Home Assistant stopped (npm run screenshots does that): python3 -I history.py <db> <points>.
Each point ends in the status points.json gives it, so the live state and the history agree. A second run
replaces what the first wrote. Fixed seed: the same week each time, only shifted to now.
"""

import json
import random
import sqlite3
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Europe/Berlin")
WEEK = 7 * 86400

# How busy an hour is, 0 to 1: quiet nights, a morning bump, the evening peak.
HOURS = [0.05, 0.03, 0.02, 0.02, 0.03, 0.08, 0.25, 0.5, 0.6, 0.5, 0.45, 0.5,
         0.6, 0.55, 0.5, 0.6, 0.8, 1.0, 1.0, 0.85, 0.6, 0.4, 0.25, 0.1]

# Points whose car left just before the pictures are taken.
JUST_FREED = {"alex_4"}

# Per site: chance per minute that a free point gets a car at the busiest hour, and the typical session in minutes.
SITES = {
    "alex": (0.1, 40),
    "potsdam": (0.008, 150),
    "tempelhof": (0.07, 30),
}


def weight(ts: float) -> float:
    t = datetime.fromtimestamp(ts, TZ)
    w = HOURS[t.hour]
    if t.weekday() == 4 and t.hour >= 14:  # Friday afternoon
        w *= 1.25
    if t.weekday() >= 5:  # weekend: later mornings, busier middays
        w *= 0.5 if t.hour < 10 else 1.15
    return min(w, 1.2)


def session(rng: random.Random, typical: float) -> float:
    minutes = rng.lognormvariate(0, 0.35) * typical
    return min(max(minutes, typical / 3), typical * 3) * 60


def simulate(rng, rate, typical, start, end):
    """(time, status) changes from start to end, minute by minute."""
    rows = [(start, "AVAILABLE")]
    t = start
    while t < end:
        if rng.random() < weight(t) * rate:
            rows.append((t, "CHARGING"))
            t += session(rng, typical)
            if t < end:
                rows.append((t, "AVAILABLE"))
        t += 60
    return [r for r in rows if r[0] < end]


def main(db_path: str, points_path: str) -> None:
    points = json.load(open(points_path))
    prefix = points["prefix"]
    now = time.time()
    rng = random.Random(42)
    db = sqlite3.connect(db_path)
    written = 0
    for key, site, _evse, status in points["points"]:
        entity_id = f"sensor.{prefix}_{key}"
        meta = db.execute("SELECT metadata_id FROM states_meta WHERE entity_id = ?", (entity_id,)).fetchone()
        if not meta:
            sys.exit(f"{entity_id} is not in the recorder yet: start the demo once and wait a few seconds")
        metadata_id = meta[0]
        latest = db.execute(
            "SELECT state_id, attributes_id FROM states WHERE metadata_id = ? ORDER BY last_updated_ts DESC LIMIT 1",
            (metadata_id,),
        ).fetchone()
        # Keep only Home Assistant's own latest row; everything before it is ours to write.
        db.execute("UPDATE states SET old_state_id = NULL WHERE metadata_id = ?", (metadata_id,))
        db.execute("DELETE FROM states WHERE metadata_id = ? AND state_id != ?", (metadata_id, latest[0]))

        rate, typical = SITES[site]
        # The current status began a little ago: a car charging for a while, a point free for some minutes.
        if status == "OUTOFORDER":
            since = now - 2 * 86400
        elif status == "CHARGING":
            since = now - rng.uniform(0.2, 0.7) * typical * 60
        else:
            since = now - rng.uniform(5, 60) * 60
            # One car has just left, so the pictures show a point freed minutes ago ("for 2 mins").
            if key in JUST_FREED:
                since = now - 90
        rows = simulate(rng, rate, typical, now - WEEK - 3600, since - 300)
        if rows[-1][1] == status:
            rows.append((since - 300, "CHARGING" if status == "AVAILABLE" else "AVAILABLE"))
        rows.append((since, status))
        db.executemany(
            "INSERT INTO states (state, last_updated_ts, metadata_id, attributes_id, origin_idx) VALUES (?, ?, ?, ?, 0)",
            [(s, ts, metadata_id, latest[1]) for ts, s in rows],
        )
        written += len(rows)
    db.commit()
    print(f"wrote {written} states for {len(points['points'])} demo points")


if __name__ == "__main__":
    main(*sys.argv[1:3])
