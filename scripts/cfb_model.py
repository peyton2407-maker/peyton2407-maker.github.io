#!/usr/bin/env python3
"""The Double Gs college model: our own rating of every team and our winner of every game.
Writes data/cfb-model.json. Runs in the hourly Refresh data job before cfp.py; no credits.

Rating: points better than an average team, updated after every final since 2021. Each update
moves 30% of the way (more early in a season) from what we expected toward a mix of the score
(capped at 28 points off) and the closing line of that finished game. Ratings keep 60% between
seasons. Our number on a game is 20% our rating and 80% the books' line; every setting was picked
on 2022-2024 and then tested on 2025 and 2026, walking forward (a game never sees its own result):
the rating alone is a point or two behind the books at picking winners, the mix is level with them.
The Split is separate and isn't touched.

Our pick of a game is the last one saved before kickoff. It never changes after that, and it's
graded on the final. Usage: python3 scripts/cfb_model.py [--now ISO] [--dry-run]
"""
import argparse
import collections
import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from statistics import NormalDist

sys.path.insert(0, str(Path(__file__).parent))
from cfp import market  # noqa: E402  the books' consensus for a game

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "cfb-model.json"
N = NormalDist()
SIGMA, HFA, STEP, CARRY, FROM_LINE, CAP, EARLY, OURS = 15.25, 2.4, 0.30, 0.60, 0.70, 28, 1, 0.20


def when(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def history(snap):
    rows, names = [], {}
    with open(DATA / "backtests" / "cfb-hist-lines.csv", encoding="utf-8") as f:
        raw = list(csv.DictReader(f))
    for r in raw:
        names[r["home_id"]] = r["home_team"]
    for r in raw:
        try:
            m = float(r["home_points"]) - float(r["away_points"])
        except ValueError:
            continue
        rows.append((when(r["start_date"]), int(r["season"]), r["home_team"], r["away_team"], r["neutral_site"] == "True", m,
                     float(r["home_spread"]) if r["home_spread"] else None, r["home_division"] == r["away_division"] == "fbs"))
    fbs = {str(r["id"]) for r in snap["ratings"]["cfb"]}
    for g in snap["games"]:
        if g["league"] != "cfb" or not g.get("completed") or not str(g.get("status", "")).startswith("STATUS_FINAL"):
            continue
        h, a = g["home"], g["away"]
        try:
            m = int(h["score"]) - int(a["score"])
        except (TypeError, ValueError):
            continue
        rows.append((when(g["date"]), 2026, names.get(str(h["id"]), str(h["id"])), names.get(str(a["id"]), str(a["id"])), bool(g.get("neutral")), m,
                     (g.get("odds") or {}).get("home_spread"), str(h["id"]) in fbs and str(a["id"]) in fbs))
    rows.sort(key=lambda r: r[0])
    return rows, names


def rate(rows):
    """Ratings after every game, and the walk-forward test of 2025 and 2026 on the way."""
    R, seen, yr, i = collections.defaultdict(float), collections.Counter(), None, 0
    test = {y: {"n": 0, "ours": 0, "books": 0} for y in (2025, 2026)}
    while i < len(rows):
        if rows[i][1] != yr:
            yr, mid = rows[i][1], sum(R.values()) / max(1, len(R))
            for k in R:
                R[k] = mid + (R[k] - mid) * CARRY
            seen.clear()
        j = i
        while j < len(rows) and rows[j][1] == yr and (rows[j][0] - rows[i][0]).total_seconds() < 40 * 3600:
            j += 1
        exp = [R[h] - R[a] + (0 if ne else HFA) for _, _, h, a, ne, *_ in rows[i:j]]  # before any of these games
        for (_, y, h, a, ne, m, sp, ok), p in zip(rows[i:j], exp):
            if y in test and ok and sp not in (None, 0) and m and min(seen[h], seen[a]) >= 3:
                t, mix = test[y], OURS * p - (1 - OURS) * sp
                t["n"] += 1
                t["ours"] += (mix > 0) == (m > 0)
                t["books"] += (sp < 0) == (m > 0)
            got = p + max(-CAP, min(CAP, m - p))
            if sp is not None:
                got = (1 - FROM_LINE) * got - FROM_LINE * sp
            for t, sg in ((h, 1), (a, -1)):
                R[t] += sg * STEP * (1 + EARLY / (1 + seen[t])) * (got - p)
        for _, _, h, a, *_ in rows[i:j]:
            seen[h] += 1
            seen[a] += 1
        i = j
    return R, test


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--now")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    now = when(args.now) if args.now else datetime.now(timezone.utc)
    iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    snap = json.loads((DATA / "snapshot.json").read_text(encoding="utf-8"))
    try:
        books = json.loads((DATA / "books.json").read_text()).get("games") or {}
    except Exception:
        books = {}
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))
    except Exception:
        old = {}
    rows, names = history(snap)
    R, test = rate(rows)
    fbs = {str(r["id"]): R[names.get(str(r["id"]), str(r["id"]))] for r in snap["ratings"]["cfb"]}
    mid = sum(fbs.values()) / len(fbs)
    order = sorted(fbs, key=lambda t: -fbs[t])
    ratings = {t: [round(fbs[t] - mid, 1), i + 1] for i, t in enumerate(order)}
    picks = dict(old.get("picks") or {})
    for g in snap["games"]:
        if g["league"] != "cfb":
            continue
        gid, h, a = str(g["id"]), str(g["home"]["id"]), str(g["away"]["id"])
        if h not in fbs or a not in fbs:
            continue
        if when(g["date"]) > now and not g.get("completed"):
            ours = fbs[h] - fbs[a] + (0 if g.get("neutral") else HFA)
            m = market(g, books)
            if m:
                win = OURS * ours + (1 - OURS) * SIGMA * N.inv_cdf(min(0.995, max(0.005, m["p"])))
                margin = OURS * ours - (1 - OURS) * m["spread"]
            else:
                continue  # no line yet: wait, our rating alone isn't good enough to call it
            ph = N.cdf(win / SIGMA)
            tot = m["total"]
            hs = as_ = None
            if tot is not None:
                hs, as_ = max(0, round((tot + margin) / 2)), max(0, round((tot - margin) / 2))
                if hs == as_ or (hs > as_) != (ph >= 0.5):
                    lo = min(hs, as_)
                    hs, as_ = (lo + 1, lo) if ph >= 0.5 else (lo, lo + 1)
            picks[gid] = {"d": g["date"], "g": f"{g['away']['abbr']} @ {g['home']['abbr']}", "side": "home" if ph >= 0.5 else "away", "p": round(max(ph, 1 - ph), 4),
                          "home": round(ph, 4), "margin": round(margin, 1), "rating": round(ours, 1), "spread": m["spread"], "total": tot, "hs": hs, "as": as_, "books": m["n"]}
        elif gid in picks:
            x = picks[gid]
            x["locked"] = True
            if g.get("completed") and str(g.get("status", "")).startswith("STATUS_FINAL"):
                s = int(g["home"]["score"]) - int(g["away"]["score"])
                if s:
                    x["result"] = "HIT" if (s > 0) == (x["side"] == "home") else "MISS"
                    x["final"] = [int(g["away"]["score"]), int(g["home"]["score"])]
    done = [x for x in picks.values() if x.get("result")]
    out = {"updated": iso, "record": {"w": sum(x["result"] == "HIT" for x in done), "l": sum(x["result"] == "MISS" for x in done)},
           "test": test, "ratings": ratings, "picks": picks}
    if args.dry_run:
        ab = {str(r["id"]): r["abbr"] for r in snap["ratings"]["cfb"]}
        print(test, [(ab[t], ratings[t][0]) for t in order[:16]])
        for x in sorted(picks.values(), key=lambda x: -x["p"]):
            print(x["g"], x["side"], x["p"], "ours", x["margin"], "rating", x["rating"], "line", x["spread"], (x["as"], x["hs"]), "FLIP" if x["margin"] * x["spread"] > 0 else "")
        return 0
    same = lambda d: {k: v for k, v in d.items() if k != "updated"}
    if same(old) != same(json.loads(json.dumps(out))):
        OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print("college model:", len(picks), "picks saved, record", out["record"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
