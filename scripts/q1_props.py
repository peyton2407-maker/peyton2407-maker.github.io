#!/usr/bin/env python3
"""1st quarter player props (data/q1-props.json), from nflverse play-by-play. No Odds API calls.

For every NFL player with a real role: his chance of reaching each 1st quarter line (5+ rushing
yards, 1+ catch, 40+ passing yards...) in his next game. The inputs are his 1st quarters and whole
games this season, his recent workload, what the defense has allowed to his position all season
(1st quarters and whole games), and the game's spread and total. One logistic fit per line
(scripts/q1_model.json), fit on 2020-2026. Fit on 2020-2025 only and tried on 2026, 70-75%
picks hit 72%, 75-80% hit 77% and 80-85% hit 80%. The site picks and locks them (q1pLockRun in
index.html); "results" here is what it grades with. Runs in game-pages.yml.
Usage: python3 scripts/q1_props.py"""
import csv, gzip, io, json, math, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "q1-props.json"
BASE = "https://github.com/nflverse/nflverse-data/releases/download/"
FIX = {"LA": "LAR", "WAS": "WSH", "JAC": "JAX", "OAK": "LV", "SD": "LAC", "STL": "LAR"}
POS_OF = {"rec": ("WR", "TE", "RB"), "rec_yds": ("WR", "TE", "RB"), "rush_yds": ("RB", "QB"), "pass_yds": ("QB",)}
VOL = {"rec": "tgt", "rec_yds": "tgt", "rush_yds": "car", "pass_yds": "att"}
MIN_VOL = {"rec": 3.0, "rec_yds": 3.0, "rush_yds": 4.0, "pass_yds": 18.0}   # a game, to be listed
LINES = {"rec": (1, 2, 3), "rec_yds": (5, 10, 15, 20, 25, 30, 40), "rush_yds": (5, 10, 15, 20, 25, 30), "pass_yds": (25, 30, 40, 50, 60, 75)}
SHARE = 0.235   # of a whole game that lands in the 1st quarter


def fx(t):
    return FIX.get(t, t)


def num(x):
    return float(x) if x not in ("", "NA", None) else 0.0


def get(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": "Double Gs 1st quarter props"})
    return urllib.request.urlopen(req, timeout=180).read()


def load(f):
    games, logs = {}, {}
    rd = csv.reader(f)
    ix = {k: i for i, k in enumerate(next(rd))}
    for r in rd:
        def g(k):
            return r[ix[k]]
        gid = g("game_id")
        if gid not in games:
            games[gid] = {"week": int(g("week")), "home": fx(g("home_team")), "away": fx(g("away_team")), "q2": False}
        if g("qtr") == "2":
            games[gid]["q2"] = True
        if g("two_point_attempt") == "1" or g("play_deleted") == "1" or not g("posteam"):
            continue
        q, o, d = g("qtr") == "1", fx(g("posteam")), fx(g("defteam"))

        def add(pid, **kv):
            if pid in ("", "NA"):
                return
            e = logs.setdefault((pid, gid), {"team": o, "opp": d, "full": defaultdict(float), "q1": defaultdict(float)})
            for k, v in kv.items():
                e["full"][k] += v
                if q:
                    e["q1"][k] += v
        if g("pass_attempt") == "1" and g("sack") != "1":
            add(g("passer_player_id"), att=1, pass_yds=num(g("passing_yards")))
            add(g("receiver_player_id"), tgt=1, rec=num(g("complete_pass")), rec_yds=num(g("receiving_yards")))
        if g("rush_attempt") == "1":
            add(g("rusher_player_id"), car=1, rush_yds=num(g("rushing_yards")))
    return games, logs


def main():
    now = datetime.now(timezone.utc)
    season = now.year if now.month >= 3 else now.year - 1
    coef = json.loads((ROOT / "scripts" / "q1_model.json").read_text())["coef"]
    try:
        games, logs = load(io.TextIOWrapper(gzip.GzipFile(fileobj=io.BytesIO(get(f"pbp/play_by_play_{season}.csv.gz"))), encoding="utf-8"))
        roster = list(csv.DictReader(io.StringIO(get(f"rosters/roster_{season}.csv").decode("utf-8"))))
    except Exception as e:
        print("1st quarter props: download failed:", str(e)[:200])
        return 0
    who = {}
    for r in roster:
        if r.get("gsis_id"):
            who[r["gsis_id"]] = {"pos": r["position"], "team": fx(r["team"]), "name": r["full_name"], "espn": str(r.get("espn_id") or "").split(".")[0], "status": r.get("status")}
    pos = {p: w["pos"] for p, w in who.items()}

    snap = json.loads((ROOT / "data" / "snapshot.json").read_text(encoding="utf-8"))["games"]
    nfl = [g for g in snap if g.get("league") == "nfl"]
    espn = {(int(g["week"]), g["home"]["abbr"], g["away"]["abbr"]): str(g["id"]) for g in nfl if g.get("week")}

    # the season so far
    hist, n_def = defaultdict(list), defaultdict(int)
    allowed = defaultdict(lambda: [0.0, 0.0])
    done = {k for k, g in games.items() if g["q2"]}
    for k in done:
        n_def[games[k]["home"]] += 1
        n_def[games[k]["away"]] += 1
    for (pid, gid), e in sorted(logs.items(), key=lambda x: games[x[0][1]]["week"]):
        if gid not in done:
            continue
        hist[pid].append((games[gid]["week"], e))
        for st in LINES:
            a = allowed[(e["opp"], pos.get(pid), st)]
            a[0] += e["q1"][st]
            a[1] += e["full"][st]
    team_weeks = defaultdict(list)
    for k in done:
        for s in ("home", "away"):
            team_weeks[games[k][s]].append(games[k]["week"])
    total_n = sum(n_def.values())
    league = defaultdict(lambda: [0.0, 0.0])
    for (t, ps, st), v in allowed.items():
        league[(ps, st)][0] += v[0] / total_n
        league[(ps, st)][1] += v[1] / total_n

    def defense(t, ps, st):
        n, lg, v = n_def[t], league[(ps, st)], allowed.get((t, ps, st), [0.0, 0.0])
        q = (v[0] + 6 * lg[0]) / ((n + 6) * max(lg[0], 1e-6))
        f = (v[1] + 4 * lg[1]) / ((n + 4) * max(lg[1], 1e-6))
        order = sorted(n_def, key=lambda x: allowed.get((x, ps, st), [0, 0])[1] / n_def[x])
        order_q = sorted(n_def, key=lambda x: allowed.get((x, ps, st), [0, 0])[0] / n_def[x])
        return q, f, order.index(t) + 1 if t in order else None, order_q.index(t) + 1 if t in order_q else None

    out = []
    for g in nfl:
        try:
            k = datetime.fromisoformat(str(g["date"]).replace("Z", "+00:00"))
        except ValueError:
            continue
        o = g.get("odds") or {}
        if not (now < k < now + timedelta(days=8)) or o.get("home_spread") is None or not o.get("total"):
            continue
        for side, other in (("home", "away"), ("away", "home")):
            team, opp = g[side]["abbr"], g[other]["abbr"]
            fav = -float(o["home_spread"]) if side == "home" else float(o["home_spread"])
            last2 = sorted(set(team_weeks[team]))[-2:]
            # the passer with the most attempts in this team's last game is the only QB listed
            qb = max((p for p in hist if pos.get(p) == "QB" and hist[p][-1][1]["team"] == team and last2 and hist[p][-1][0] == last2[-1]),
                     key=lambda p: hist[p][-1][1]["full"]["att"], default=None)
            for pid, L in hist.items():
                w = who.get(pid)
                if not w or w["team"] != team or L[-1][1]["team"] != team or not w["espn"] or len(L) < 3 or L[-1][0] not in last2:
                    continue
                if w["status"] and w["status"] != "ACT":
                    continue
                if w["pos"] == "QB" and pid != qb:
                    continue
                n = len(L)
                for st, lines in LINES.items():
                    if w["pos"] not in POS_OF[st]:
                        continue
                    vol = VOL[st]
                    fv = sum(e["full"][vol] for _, e in L) / n
                    if fv < MIN_VOL[st]:
                        continue
                    fm, qm = sum(e["full"][st] for _, e in L) / n, sum(e["q1"][st] for _, e in L) / n
                    qv = sum(e["q1"][vol] for _, e in L) / n
                    r4 = L[-4:]
                    fv4 = sum(e["full"][vol] for _, e in r4) / len(r4)
                    base = SHARE * fm
                    eq, ev = (qm * n + 5 * base) / (n + 5), (qv * n + 5 * SHARE * fv) / (n + 5)
                    dq, df, rank, rank_q = defense(opp, w["pos"], st)
                    pad = 0.3 if st == "rec" else 2
                    chances, hits = {}, {}
                    for t in lines:
                        h = sum(e["q1"][st] >= t for _, e in L)
                        x = [math.log(max(eq, 0) + pad), math.log(max(base, 0) + pad), math.log(ev + 0.2), math.log((fv4 + 0.5) / (fv + 0.5)),
                             math.log(min(2.0, max(0.4, dq))), math.log(min(2.0, max(0.4, df))), (float(o["total"]) / 2 + fav / 2 - 22) / 5, fav / 7,
                             1.0 if side == "home" else 0.0, (h + 2) / (n + 4), 1.0 if w["pos"] == "TE" else 0.0, 1.0 if w["pos"] == "RB" else 0.0, 1.0 if w["pos"] == "QB" else 0.0]
                        c = coef[f"{st}|{t}"]
                        chances[str(t)] = 1 / (1 + math.exp(-(c[0] + sum(a * b for a, b in zip(c[1:], x)))))
                        hits[str(t)] = h
                    top = 1.0   # a higher line is never likelier than a lower one
                    for t in lines:
                        top = min(top, chances[str(t)])
                        chances[str(t)] = round(top, 4)
                    out.append({"gid": str(g["id"]), "pid": w["espn"], "name": w["name"], "pos": w["pos"], "team": team, "opp": opp, "stat": st, "n": n, "avg": round(qm, 1),
                                "last": [round(e["q1"][st]) for _, e in L], "p": chances, "hits": hits, "def": rank, "defq": rank_q, "defn": len(n_def)})
    # the season form behind prop overs (formOver in index.html): each player's full-game numbers this
    # season and what his next opponent allows. Coefficients fit on 2020-2025
    # (prop_form_model.json). Against 1,147 graded 2026 props it added nothing to unders; overs it
    # agreed with by 5+ points went 78-60 and the rest 107-131.
    form = {}
    for g in nfl:
        try:
            k = datetime.fromisoformat(str(g["date"]).replace("Z", "+00:00"))
        except ValueError:
            continue
        if not (now < k < now + timedelta(days=8)):
            continue
        for side, other in (("home", "away"), ("away", "home")):
            team, opp = g[side]["abbr"], g[other]["abbr"]
            for pid, L in hist.items():
                w = who.get(pid)
                if not w or w["team"] != team or not w["espn"] or len(L) < 4:
                    continue
                for st in ("rec", "rec_yds", "rush_yds"):
                    if w["pos"] not in POS_OF[st]:
                        continue
                    f = defense(opp, w["pos"], st)[1]
                    form[f"{g['id']}|{w['espn']}|{st}"] = {"x": [round(e["full"][st]) for _, e in L], "v": [round(e["full"][VOL[st]]) for _, e in L], "d": round(min(2.0, max(0.5, f)), 3), "h": side == "home"}
    # what happened, for grading: every listed stat in the last three weeks' games. A player with no
    # target, carry or pass all game isn't in here, and his pick is void.
    newest = max((games[k]["week"] for k in done), default=0)
    results, graded_games = {}, []
    for k in done:
        gid = espn.get((games[k]["week"], games[k]["home"], games[k]["away"]))
        if gid and games[k]["week"] >= newest - 2:
            graded_games.append(gid)
    for (pid, gid), e in logs.items():
        g = games[gid]
        eid = espn.get((g["week"], g["home"], g["away"]))
        w = who.get(pid)
        if gid in done and eid in graded_games and w and w["espn"]:
            results[f"{eid}|{w['espn']}"] = [round(e["q1"][s]) for s in ("rec", "rec_yds", "rush_yds", "pass_yds")]
    OUT.write_text(json.dumps({"at": now.strftime("%Y-%m-%dT%H:%MZ"), "through_week": newest, "players": out, "form": form, "coef": json.loads((ROOT / "scripts" / "prop_form_model.json").read_text())["coef"], "done": sorted(graded_games), "results": results}, separators=(",", ":")), encoding="utf-8")
    print(f"1st quarter props: {len(out)} player lines in {len({x['gid'] for x in out})} games, {len(results)} results")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
