#!/usr/bin/env python3
"""CFP mode: the 12-team Playoff bracket, win chances and title odds. Writes data/cfp.json.

Runs in the hourly Refresh data job after season.py and reads only files saved in this repo
(no Odds API credits, no internet):
  - A game with a line: the Double Gs college model's chance (scripts/cfb_model.py, run just
    before this), the same one College picks shows.
  - A game with no line yet: team ratings. They start at 0.8 x ESPN's FPI (the shrink that came
    closest to the posted bowl lines), then move to fit the posted Playoff lines and the
    title futures. Once the first game is final the futures are stale, so ratings start from
    the last fit before it.
  - Title odds come from working through every possible bracket exactly, not from a simulation.
  - Our winner of each game is whatever was saved last before kickoff; our full bracket is
    whatever was saved last before the first game. Neither changes after that.

Usage: python3 scripts/cfp.py [--now 2026-12-19T02:00:00Z] [--dry-run]
"""
import argparse
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "cfp.json"
SIGMA = 15.25
FPI_SHRINK = 0.8
HFA = 2.5
SEEDS = ["61", "254", "87", "154", "251", "2633", "2390", "252", "84", "2641", "2294", "68"]  # 1..12
CONF = dict(zip(SEEDS, ["SEC", "Big 12", "Independent", "ACC", "SEC", "SEC", "ACC", "Big 12", "Big Ten", "Big 12", "Big Ten", "Pac-12"]))
# node: (round, ESPN game id, slot a, slot b); a slot is a team id or an earlier node.
# Which semifinal bowl each side of the bracket gets isn't in the feed until teams are named.
T = {str(i + 1): t for i, t in enumerate(SEEDS)}
NODES = {
    "A": (1, "401874295", T["8"], T["9"]), "B": (1, "401874297", T["5"], T["12"]),
    "C": (1, "401874298", T["7"], T["10"]), "D": (1, "401874296", T["6"], T["11"]),
    "E": (2, "401874342", T["1"], "A"), "F": (2, "401874321", T["4"], "B"),
    "G": (2, "401874299", T["2"], "C"), "H": (2, "401874320", T["3"], "D"),
    "I": (3, None, "E", "F"), "J": (3, None, "G", "H"), "K": (4, "401874322", "I", "J"),
}
SEMIS = ("401874300", "401874301")
STATS = ("ppd", "def_ppd", "success", "def_success", "ppa_pass", "ppa_rush", "havoc", "rz_td", "talent_grade", "points_pg")


def load(name, default):
    try:
        return json.loads((DATA / name).read_text(encoding="utf-8"))
    except Exception:
        return default


def cdf(x):
    return 0.5 * (1 + math.erf(x / SIGMA / math.sqrt(2)))


def implied(ml):
    ml = float(ml)
    return 100 / (ml + 100) if ml > 0 else -ml / (-ml + 100)


def market(g, books):
    """The consensus for a game from the home side: {spread (home), total, p (home wins), n books}."""
    sp, tot, ps = [], [], []
    for b in (books.get(str(g["id"])) or {}).values():
        if b.get("sp") is not None:
            sp.append(float(b["sp"]))
        if b.get("tot") is not None:
            tot.append(float(b["tot"]))
        if b.get("mlh") and b.get("mla"):
            h, a = implied(b["mlh"]), implied(b["mla"])
            ps.append(h / (h + a))
    o = g.get("odds") or {}
    n = len(sp)
    if not sp and o.get("home_spread") is not None:
        sp = [float(o["home_spread"])]
        n = 1
    if not tot and o.get("total") is not None:
        tot = [float(o["total"])]
    if not sp:
        return None
    s = median(sp)
    p = cdf(-s)
    if ps:
        p = (p + median(ps)) / 2
    return {"spread": s, "total": median(tot) if tot else None, "p": round(p, 4), "n": n}


def walk(rate, lines, done):
    """Chance of each team coming out of each node, exactly."""
    out = {}
    for n, (_, _, a, b) in NODES.items():
        pa = out.get(a) or {a: 1.0}
        pb = out.get(b) or {b: 1.0}
        res = {}
        for x, px in pa.items():
            for y, py in pb.items():
                if done.get(n):
                    p = 1.0 if done[n] == x else 0.0
                elif n in lines and {x, y} == set(lines[n]):
                    p = lines[n][x]
                else:
                    p = cdf(rate[x] - rate[y])
                res[x] = res.get(x, 0) + px * py * p
                res[y] = res.get(y, 0) + px * py * (1 - p)
        out[n] = {t: v for t, v in res.items() if v > 0}
    return out


def logit(p):
    p = min(0.995, max(0.002, p))
    return math.log(p / (1 - p))


def fit(base, margins, futures, lines, done):
    """Nudge the ratings toward posted lines (1.5-pt tolerance) and the futures, from a 3-pt prior."""
    d = {t: 0.0 for t in base}
    fut_total = sum(futures.values())
    use_fut = len(futures) >= 2 and not any(done.values()) and fut_total > 50  # stale once games are final

    def cost():
        r = {t: base[t] + d[t] for t in base}
        c = sum(v * v for v in d.values()) / (2 * 9.0)
        for x, y, m in margins:
            c += (r[x] - r[y] - m) ** 2 / (2 * 1.5 ** 2)
        if use_fut:
            w = walk(r, lines, done)["K"]
            for t, f in futures.items():
                c += (logit(w.get(t, 0)) - logit(f / fut_total)) ** 2 / (2 * 0.2 ** 2)
        return c
    step, best = 1.0, cost()
    while step > 0.04:
        moved = False
        for t in d:
            for s in (step, -step):
                d[t] += s
                c = cost()
                if c < best - 1e-9:
                    best, moved = c, True
                    break
                d[t] -= s
        if not moved:
            step /= 2
    return {t: round(base[t] + d[t], 2) for t in base}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--now")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    now = datetime.fromisoformat(args.now.replace("Z", "+00:00")) if args.now else datetime.now(timezone.utc)
    iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    snap, season, books = load("snapshot.json", {}), load("season.json", {}), load("books.json", {}).get("games") or {}
    model = load("cfb-model.json", {}).get("picks") or {}
    adv = (json.loads((ROOT / "split" / "advanced.json").read_text()) if (ROOT / "split" / "advanced.json").exists() else {}).get("teams") or {}
    old = load("cfp.json", {})
    if now > datetime(2027, 2, 5, tzinfo=timezone.utc):
        print("season over; cfp.json stays as it is")
        return 0
    games = {str(g["id"]): g for g in snap.get("games") or [] if g.get("league") == "cfb"}
    ratings = {str(r["id"]): r for r in (snap.get("ratings") or {}).get("cfb") or []}
    sea = {str(t["id"]): t for t in season.get("cfb") or []}
    missing = [t for t in SEEDS if t not in ratings]
    if missing:
        print("no rating for", missing, "- keeping the old file")
        return 0

    # every team's scoring this season, for the totals of games with no line
    pf, pa, info = {}, {}, {}
    for g in games.values():
        for s, o in (("home", "away"), ("away", "home")):
            tid = str(g[s].get("id"))
            if tid in T.values():
                if tid not in info or g["date"] > info[tid][0]:
                    info[tid] = (g["date"], g[s])
                if g.get("completed"):
                    try:
                        pf.setdefault(tid, []).append(int(g[s]["score"]))
                        pa.setdefault(tid, []).append(int(g[o]["score"]))
                    except (TypeError, ValueError, KeyError):
                        pass

    # which game each node is: the two semifinals are told apart once ESPN names a team
    under = {}
    for n, (_, _, a, b) in NODES.items():
        under[n] = (under.get(a) or {a}) | (under.get(b) or {b})
    gid = {n: v[1] for n, v in NODES.items()}
    for n in ("I", "J"):
        for s in SEMIS:
            g = games.get(s)
            if g and (str(g["home"]["id"]) in under[n] or str(g["away"]["id"]) in under[n]):
                gid[n] = s
                gid["J" if n == "I" else "I"] = SEMIS[1 - SEMIS.index(s)]

    lines, done, nodes, margins = {}, {}, {}, []
    for n, (rd, _, a, b) in NODES.items():
        g = games.get(gid[n]) if gid[n] else None
        row = {"round": rd, "gid": gid[n], "a": a, "b": b}
        if g:
            h, w = str(g["home"]["id"]), str(g["away"]["id"])
            row.update(date=g["date"], venue=g.get("venue"), city=g.get("city"), state=g.get("state"), tv=(g.get("broadcasts") or [None])[0])
            if h in under[n] and w in under[n]:
                if g.get("completed") and str(g.get("status", "")).startswith("STATUS_FINAL") and g["home"]["score"] != g["away"]["score"]:
                    hs, as_ = int(g["home"]["score"]), int(g["away"]["score"])
                    done[n] = h if hs > as_ else w
                    row["score"] = {h: hs, w: as_}
                kicked = datetime.fromisoformat(g["date"].replace("Z", "+00:00")) <= now
                m = market(g, books) if not kicked else (old.get("nodes") or {}).get(n, {}).get("market")
                if m and gid[n] in model:
                    m = {**m, "p": model[gid[n]]["home"]}
                if m:
                    row["market"] = {**m, "home": h}
                    lines[n] = {h: m["p"], w: 1 - m["p"]}
                    margins.append((h, w, -m["spread"] - (0 if g.get("neutral") else HFA)))
        nodes[n] = row
    base = {t: FPI_SHRINK * ratings[t]["fpi"] for t in SEEDS}
    futures = {t: sea[t]["futures"]["market"] for t in SEEDS if (sea.get(t) or {}).get("futures")}
    rate = fit(base, margins, futures, lines, done)
    if done and old.get("base"):
        rate = fit(old["base"], margins, {}, lines, done)
    mid = sum(rate.values()) / 12
    rate = {t: round(v - mid, 2) for t, v in rate.items()}
    start = old["base"] if done and old.get("base") else rate
    reach = walk(rate, lines, done)

    where = {}
    for n, v in NODES.items():
        for s in (v[2], v[3]):
            if s in T.values():
                where[s] = n
    nxt = {"A": "E", "B": "F", "C": "G", "D": "H", "E": "I", "F": "I", "G": "J", "H": "J", "I": "K", "J": "K"}

    def path(t):
        n, o = where[t], {}
        while n:
            o[{1: "r1", 2: "qf", 3: "sf", 4: "title"}[NODES[n][0]]] = round(reach[n].get(t, 0), 4)
            n = nxt.get(n)
        return o

    # team averages over games with both scores; the 12-team mean is the yardstick
    teams = []
    for i, t in enumerate(SEEDS):
        x, s, a = (info.get(t) or (None, {}))[1], sea.get(t) or {}, adv.get(t) or {}
        last = x.get("name") or s.get("name")
        teams.append({
            "id": t, "seed": i + 1, "abbr": s.get("abbr") or x.get("abbr"), "name": last, "short": s.get("short") or x.get("short"), "conf": CONF[t],
            "record": f"{int(s['w'])}-{int(s['l'])}" if s.get("w") is not None else x.get("record"),
            "rating": rate[t], "fpi": round(ratings[t]["fpi"], 1), "fpiRank": ratings[t].get("fpi_rank"),
            "pf": round(sum(pf[t]) / len(pf[t]), 1) if pf.get(t) else None, "pa": round(sum(pa[t]) / len(pa[t]), 1) if pa.get(t) else None,
            "coach": a.get("coach"), "ats": a.get("ats"),
            "stats": {k: round(a[k], 3) for k in STATS if isinstance(a.get(k), (int, float))},
            "ranks": {k: a[k + ("_r" if k != "talent_grade" else "")] if k != "talent_grade" else a.get("talent_r") for k in STATS if k == "talent_grade" or a.get(k + "_r")},
            "futures": s.get("futures"), "odds": path(t),
        })

    # winners: the last one saved before kickoff stands
    picks = dict(old.get("picks") or {})
    for n, row in nodes.items():
        g = games.get(row["gid"]) if row["gid"] else None
        if not g or not row.get("date"):
            continue
        h, w = str(g["home"]["id"]), str(g["away"]["id"])
        if not (h in under[n] and w in under[n]):
            continue
        if datetime.fromisoformat(g["date"].replace("Z", "+00:00")) > now:
            ph = lines[n][h] if n in lines else cdf(rate[h] - rate[w])
            picks[n] = {"pick": h if ph >= 0.5 else w, "p": round(max(ph, 1 - ph), 4), "at": (picks.get(n) or {}).get("at") if (picks.get(n) or {}).get("p") == round(max(ph, 1 - ph), 4) else iso}
        elif n in picks:
            picks[n]["locked"] = True
            if done.get(n):
                picks[n]["result"] = "HIT" if picks[n]["pick"] == done[n] else "MISS"

    # our bracket: the favorite at every step, frozen at the first kickoff
    bracket = old.get("bracket")
    first = min(datetime.fromisoformat(r["date"].replace("Z", "+00:00")) for r in nodes.values() if r.get("date"))
    if not bracket or now < first:
        bracket = {}
        for n, (_, _, a, b) in NODES.items():
            x, y = bracket.get(a, a), bracket.get(b, b)
            p = lines[n][x] if n in lines and x in lines[n] and y in lines[n] else cdf(rate[x] - rate[y])
            bracket[n] = x if p >= 0.5 else y

    day = (now - timedelta(hours=5)).strftime("%Y-%m-%d")
    hist = [h for h in old.get("history") or [] if h["d"] != day]
    hist.append({"d": day, "t": {t["id"]: t["odds"].get("title", 0) for t in teams}})
    out = {"updated": iso, "first": first.strftime("%Y-%m-%dT%H:%M:%SZ"), "sigma": SIGMA, "base": start, "teams": teams, "nodes": nodes, "done": done, "picks": picks, "bracket": bracket, "history": hist[-60:]}
    # the checks: odds that don't add up never get published
    for k, want in (("r1", None), ("qf", 4), ("sf", 2), ("title", 1)):
        tot = sum(t["odds"].get(k, 0) for t in teams)
        assert want is None or abs(tot - want) < 0.01, f"{k} adds to {tot}"
    if args.dry_run or "--print" in sys.argv:
        for t in sorted(teams, key=lambda t: -t["odds"]["title"]):
            print(t["seed"], t["abbr"], t["rating"], t["odds"], (t["futures"] or {}).get("market"))
    strip = lambda d: {k: v for k, v in d.items() if k != "updated"}
    if not args.dry_run and strip(old) != strip(json.loads(json.dumps(out))):
        OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("cfp: bracket saved,", len(lines), "games priced,", len(done), "final")
    return 0


if __name__ == "__main__":
    sys.exit(main())
