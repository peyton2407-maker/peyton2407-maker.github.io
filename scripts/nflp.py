#!/usr/bin/env python3
"""NFL Playoff mode: the playoff race, the 14-team bracket and Super Bowl odds. Writes data/nflp.json.

Runs in the hourly Refresh data job after refresh_data.py and season.py. No Odds API credits.

Two phases:
  - The race (any regular-season game left): plays out every game left many times over with the
    NFL's own tiebreakers (head to head, division, common games, conference, strength of victory
    and of schedule), seeds both conferences and plays the playoffs, reseeding after the Wild
    Card round. A game on the board uses the board's own line (blended_margin: our model with
    injuries, rest and weather); any other game uses team ratings: ESPN's FPI nudged toward the
    posted spreads. Each run also gives every team a small rating shake (1.5 pts) so a season
    can go well or badly as a whole, not only game by game.
  - The bracket (all 272 games final): the seeds are ESPN's, and every team's chance to reach
    each round is worked out exactly over every way the bracket can go, reseeding included.
    Our winner of each game is the last one saved before kickoff; our full bracket is the last
    one saved before the first Wild Card game. Neither changes after that.

Usage: python3 scripts/nflp.py [--now ISO] [--sims 20000] [--dry-run] [--fixture DIR]
  --fixture DIR reads DIR/sched.txt and DIR/seeds.txt in place of ESPN (for tests);
  --fake-final plays out the rest of the season once, to test the bracket phase.
"""
import argparse
import hashlib
import json
import math
import random
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = DATA / "nflp.json"
SEASON = 2026
SIGMA = 13.0  # the board's own NFL sigma (LIVE.NFL_SIGMA)
HFA = 2.15
SHAKE = 1.5
KEEP = 5000  # runs kept in the file for the what-if buttons
SB_DATE = datetime(2027, 2, 14, 23, 30, tzinfo=timezone.utc)
SB_SITE = "SoFi Stadium, Inglewood, Calif."
ESPN = "https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?seasontype={st}&week={w}&dates={y}&limit=50"
STANDINGS = "https://site.api.espn.com/apis/v2/sports/football/nfl/standings?season={y}&seasontype=2"
DIVS = {
    "AFC East": ["BUF", "MIA", "NE", "NYJ"], "AFC North": ["BAL", "CIN", "CLE", "PIT"],
    "AFC South": ["HOU", "IND", "JAX", "TEN"], "AFC West": ["DEN", "KC", "LV", "LAC"],
    "NFC East": ["DAL", "NYG", "PHI", "WSH"], "NFC North": ["CHI", "DET", "GB", "MIN"],
    "NFC South": ["ATL", "CAR", "NO", "TB"], "NFC West": ["ARI", "LAR", "SF", "SEA"],
}
IDS = {"ARI": "22", "ATL": "1", "BAL": "33", "BUF": "2", "CAR": "29", "CHI": "3", "CIN": "4", "CLE": "5", "DAL": "6", "DEN": "7",
       "DET": "8", "GB": "9", "HOU": "34", "IND": "11", "JAX": "30", "KC": "12", "LV": "13", "LAC": "24", "LAR": "14", "MIA": "15",
       "MIN": "16", "NE": "17", "NO": "18", "NYG": "19", "NYJ": "20", "PHI": "21", "PIT": "23", "SF": "25", "SEA": "26", "TB": "27",
       "TEN": "10", "WSH": "28"}
ABBR = sorted(IDS)
IX = {a: i for i, a in enumerate(ABBR)}
DIV = [None] * 32
CONF = [None] * 32
for d, ts in DIVS.items():
    for a in ts:
        DIV[IX[a]], CONF[IX[a]] = d, d[:3]
CONFS = ("AFC", "NFC")
ROUND_BY_COUNT = {6: "wc", 4: "div", 2: "conf", 1: "sb"}  # a postseason week's round, by how many games it has (a Pro Bowl week has no NFL teams)


def load(name, default):
    try:
        return json.loads((DATA / name).read_text(encoding="utf-8"))
    except Exception:
        return default


def get_json(url):
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "Mozilla/5.0 (Double Gs playoff mode)"})
    with urllib.request.urlopen(req, timeout=40) as res:
        return json.loads(res.read().decode("utf-8"))


def cdf(m):
    return 0.5 * (1 + math.erf(m / SIGMA / math.sqrt(2)))


# ---- the season ---------------------------------------------------------------------------
def espn_games(seasontype, week, count=None):
    out = []
    d = get_json(ESPN.format(st=seasontype, w=week, y=SEASON))
    if count is not None:
        count.append(len(d.get("events") or []))
    for e in d.get("events") or []:
        c = (e.get("competitions") or [{}])[0]
        side = {x.get("homeAway"): x for x in c.get("competitors") or []}
        h, a = side.get("home"), side.get("away")
        if not h or not a:
            continue
        st = (c.get("status") or e.get("status") or {}).get("type") or {}
        ha, aa = h["team"].get("abbreviation"), a["team"].get("abbreviation")
        ha, aa = {"WAS": "WSH"}.get(ha, ha), {"WAS": "WSH"}.get(aa, aa)
        if ha not in IX or aa not in IX:  # the Pro Bowl, a TBD slot
            continue
        out.append({"id": str(e["id"]), "week": week, "date": e.get("date"), "home": ha, "away": aa,
                    "final": bool(st.get("completed")), "state": st.get("state"),
                    "hs": int(h.get("score") or 0), "as": int(a.get("score") or 0), "neutral": bool(c.get("neutralSite")),
                    "tv": ((c.get("broadcasts") or [{}])[0].get("names") or [None])[0], "venue": (c.get("venue") or {}).get("fullName")})
    return out


def fixture_games(folder):
    out = []
    for i, r in enumerate((Path(folder) / "sched.txt").read_text().strip().split(";")):
        p = r.split()
        w, h, a = int(p[0]), p[1], p[2]
        g = {"id": f"fx{i}", "week": w, "date": (datetime(2026, 9, 10, tzinfo=timezone.utc) + timedelta(days=7 * (w - 1) + 3)).strftime("%Y-%m-%dT%H:%MZ"),
             "home": h, "away": a, "final": False, "state": "pre", "hs": 0, "as": 0, "neutral": "N" in p[3:], "tv": None, "venue": None}
        if len(p) > 3 and "-" in p[3]:
            g["hs"], g["as"] = map(int, p[3].split("-"))
            g["final"], g["state"] = True, "post"
        out.append(g)
    return out


def espn_seeds():
    d = get_json(STANDINGS.format(y=SEASON))
    out = {}
    for c in d.get("children") or []:
        for e in (c.get("standings") or {}).get("entries") or []:
            s = {x.get("name"): x for x in e.get("stats") or []}
            a = {"WAS": "WSH"}.get(e["team"].get("abbreviation"), e["team"].get("abbreviation"))
            seed = (s.get("playoffSeed") or {}).get("value")
            out[a] = {"seed": int(seed) if seed else None, "clinch": (s.get("clincher") or {}).get("displayValue") or ""}
    return out


def fixture_seeds(folder):
    out = {}
    for line in (Path(folder) / "seeds.txt").read_text().strip().splitlines():
        for tok in line.split(":", 1)[1].split():
            a, _, seed, cl = tok.split("/")
            out[a] = {"seed": int(seed), "clinch": cl}
    return out


# ---- standings and the NFL's tiebreakers ----------------------------------------------------
class Table:
    """One finished (or played-out) season: results by team, then the tiebreak steps."""

    def __init__(self, res, rng):
        self.res, self.rng = res, rng  # res[t] = [(opp, 1 | .5 | 0), ...]
        self.W = [sum(s for _, s in r) for r in res]
        self.G = [len(r) for r in res]
        self.pct = [self.W[t] / self.G[t] if self.G[t] else 0 for t in range(32)]
        self.divrank = {}

    def rec(self, t, keep):
        w = g = 0
        for o, s in self.res[t]:
            if keep(o):
                w += s
                g += 1
        return w / g if g else None, g

    def common(self, group):
        opp = None
        for t in group:
            s = {o for o, _ in self.res[t]} - set(group)
            opp = s if opp is None else opp & s
        return opp or set()

    def sov(self, t):
        w = g = 0
        for o, s in self.res[t]:
            if s == 1:
                w += self.W[o]
                g += self.G[o]
        return w / g if g else 0

    def sos(self, t):
        w = g = 0
        for o, _ in self.res[t]:
            w += self.W[o]
            g += self.G[o]
        return w / g if g else 0

    def best(self, group, kind):
        """The club that comes out on top of a tie, by the NFL's order of steps."""
        if len(group) == 1:
            return group[0]
        if kind == "wc":  # a tie among clubs of one division goes to the division's own order first
            top = {}
            for t in group:
                if DIV[t] not in top or self.divrank[t] < self.divrank[top[DIV[t]]]:
                    top[DIV[t]] = t
            if len(top) < len(group):
                return self.best(list(top.values()), kind)
        S = set(group)
        if kind == "div":
            steps = [lambda t: self.rec(t, lambda o: o in S)[0] or 0,
                     lambda t: self.rec(t, lambda o: DIV[o] == DIV[t])[0] or 0,
                     "common", lambda t: self.rec(t, lambda o: CONF[o] == CONF[t])[0] or 0, self.sov, self.sos]
        else:
            steps = ["h2h", lambda t: self.rec(t, lambda o: CONF[o] == CONF[t])[0] or 0, "common4", self.sov, self.sos]
        for st in steps:
            if st == "h2h":
                if len(group) == 2:
                    a, b = group
                    p, g = self.rec(a, lambda o: o == b)
                    if g and p != 0.5:
                        return a if p > 0.5 else b
                    continue
                sweep = [t for t in group if all(any(o == u for o, _ in self.res[t]) for u in group if u != t)]
                if len(sweep) == len(group):  # only when every club played every other
                    for t in group:
                        if all(any(o == u and s == 1 for o, s in self.res[t]) for u in group if u != t):
                            return t
                    lost = [t for t in group if all(not any(o == u and s > 0 for o, s in self.res[t]) for u in group if u != t)]
                    if lost and len(lost) < len(group):
                        return self.best([t for t in group if t not in lost], kind)
                continue
            if st in ("common", "common4"):
                opp = self.common(group)
                vals = {t: self.rec(t, lambda o: o in opp) for t in group}
                if st == "common4" and any(g < 4 for _, g in vals.values()):
                    continue
                vals = {t: v[0] or 0 for t, v in vals.items()}
            else:
                vals = {t: st(t) for t in group}
            top = max(vals.values())
            keep = [t for t in group if vals[t] >= top - 1e-9]
            if len(keep) < len(group):
                return keep[0] if len(keep) == 1 else self.best(keep, kind)
        return self.rng.choice(group)

    def order(self, teams, kind):
        """Teams best to worst: by win percentage, ties broken one club at a time."""
        teams = sorted(teams, key=lambda t: -self.pct[t])
        out, i = [], 0
        while i < len(teams):
            j = i
            while j < len(teams) and abs(self.pct[teams[j]] - self.pct[teams[i]]) < 1e-9:
                j += 1
            tied = teams[i:j]
            while tied:
                b = self.best(tied, kind)
                out.append(b)
                tied.remove(b)
            i = j
        return out

    def seeds(self):
        """{conf: [seed 1..7 team]} and every team's division place."""
        winners = {}
        for d, ts in DIVS.items():
            o = self.order([IX[a] for a in ts], "div")
            for k, t in enumerate(o):
                self.divrank[t] = k
            winners[d] = o[0]
        out = {}
        for c in CONFS:
            dw = [t for d, t in winners.items() if d.startswith(c)]
            rest = [t for t in range(32) if CONF[t] == c and t not in dw]
            top = self.order(dw, "wc")
            wild = []
            rest.sort(key=lambda t: -self.pct[t])
            i = 0
            while len(wild) < 3:
                j = i
                while j < len(rest) and abs(self.pct[rest[j]] - self.pct[rest[i]]) < 1e-9:
                    j += 1
                grp = rest[i:j]
                if len(wild) + len(grp) <= 3:
                    wild += self.order(grp, "wc") if len(grp) > 1 else grp
                else:
                    while len(wild) < 3:
                        b = self.best(grp, "wc")
                        wild.append(b)
                        grp.remove(b)
                i = j
            out[c] = top + wild
        return out


# ---- the playoffs -------------------------------------------------------------------------
def conf_paths(seeds, p, force):
    """Every way one conference's bracket can go: {(round, team): chance}. seeds: [team by seed],
    p(x, y): chance x beats y with x at home, force: {(round, team, team): winner} for games decided."""
    reach = {}

    def add(k, v):
        reach[k] = reach.get(k, 0) + v

    def game(x, y, rd):
        f = force.get((rd, frozenset((x, y))))
        if f is not None:
            return 1.0 if f == x else 0.0
        return p(x, y)
    wc = [(seeds[1], seeds[6]), (seeds[2], seeds[5]), (seeds[3], seeds[4])]
    for t in seeds:
        add(("wc", t), 1)
    add(("div", seeds[0]), 1)
    for mask in range(8):
        pw, alive = 1.0, [seeds[0]]
        for k, (x, y) in enumerate(wc):
            q = game(x, y, "wc")
            if mask >> k & 1:
                pw *= q
                alive.append(x)
            else:
                pw *= 1 - q
                alive.append(y)
        if pw == 0:
            continue
        for t in alive[1:]:
            add(("div", t), pw)
        alive.sort(key=seeds.index)
        dv = [(alive[0], alive[3]), (alive[1], alive[2])]
        for m2 in range(4):
            pd, left = pw, []
            for k, (x, y) in enumerate(dv):
                q = game(x, y, "div")
                pd *= q if m2 >> k & 1 else 1 - q
                left.append(x if m2 >> k & 1 else y)
            if pd == 0:
                continue
            for t in left:
                add(("conf", t), pd)
            left.sort(key=seeds.index)
            q = game(left[0], left[1], "conf")
            add(("sb", left[0]), pd * q)
            add(("sb", left[1]), pd * (1 - q))
    return reach


def bracket_odds(field, p, force, sbp):
    """Chance of each team reaching each round, and winning the Super Bowl, exactly."""
    r = {c: conf_paths(field[c], p, force) for c in CONFS}
    out = {}
    for c in CONFS:
        for (rd, t), v in r[c].items():
            out.setdefault(t, {})[rd] = v
    a = [(t, v) for (rd, t), v in r["AFC"].items() if rd == "sb"]
    n = [(t, v) for (rd, t), v in r["NFC"].items() if rd == "sb"]
    for x, px in a:
        for y, py in n:
            f = force.get(("sb", frozenset((x, y))))
            q = (1.0 if f == x else 0.0) if f is not None else sbp(x, y)
            out[x]["champ"] = out[x].get("champ", 0) + px * py * q
            out[y]["champ"] = out[y].get("champ", 0) + px * py * (1 - q)
    return out


# ---- ratings ------------------------------------------------------------------------------
def fit_ratings(fpi, lines):
    """FPI, moved toward the posted spreads: a 3-pt prior, each line worth a 2-pt miss."""
    d = [0.0] * 32
    for _ in range(200):
        moved = 0
        for t in range(32):
            num, den = 0.0, 1 / 9.0
            for h, a, m in lines:
                if t in (h, a):
                    sgn = 1 if t == h else -1
                    rest = (fpi[h] + d[h] - fpi[a] - d[a] + HFA) - sgn * d[t]
                    num += sgn * (m - rest) / 4.0
                    den += 1 / 4.0
            nd = num / den
            moved = max(moved, abs(nd - d[t]))
            d[t] = nd
        if moved < 1e-4:
            break
    return [fpi[t] + d[t] for t in range(32)]


# ---- main ---------------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--now")
    ap.add_argument("--sims", type=int, default=20000)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--fixture")
    ap.add_argument("--fake-final", action="store_true")
    ap.add_argument("--out")
    ap.add_argument("--print", action="store_true")
    args = ap.parse_args()
    now = datetime.fromisoformat(args.now.replace("Z", "+00:00")) if args.now else datetime.now(timezone.utc)
    iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    out_path = Path(args.out) if args.out else OUT
    old = {}
    try:
        old = json.loads(out_path.read_text(encoding="utf-8"))
    except Exception:
        pass
    if now > SB_DATE + timedelta(days=4):
        print("nflp: season over; the file stays as it is")
        return 0
    snap, season = load("snapshot.json", {}), load("season.json", {})
    rng = random.Random(args.seed)  # reseeded below from the inputs, so the same inputs give the same file

    # the schedule, from ESPN (or the test files)
    if args.fixture:
        games, espn = fixture_games(args.fixture), fixture_seeds(args.fixture)
        post = []
    else:
        games, post = [], []
        for w in range(1, 19):
            games += espn_games(2, w)
        if len(games) < 272:
            print(f"nflp: only {len(games)} regular-season games from ESPN; keeping the old file")
            return 0
        for w in range(1, 6):
            try:
                n = []
                for g in espn_games(3, w, n):
                    g["round"] = ROUND_BY_COUNT.get(n[0])
                    if g["round"]:
                        post.append(g)
            except Exception as e:
                print("nflp: postseason week", w, "skipped:", e)
        try:
            espn = espn_seeds()
        except Exception as e:
            print("nflp: standings skipped:", e)
            espn = {}
    if args.fake_final:  # test only: play the rest of the season once, by the coin
        espn = {}
        for g in games:
            if not g["final"]:
                g["final"], g["state"], g["hs"], g["as"] = True, "post", rng.choice([(24, 17), (17, 24)])[0], 0
                g["as"] = 20 if g["hs"] == 17 else 13
                g["hs"], g["as"] = (g["hs"], g["as"]) if rng.random() < 0.55 else (g["as"], g["hs"])

    # the board: ratings and the projections on this week's and next week's games
    board = {}
    for g in snap.get("games") or []:
        if g.get("league") == "nfl":
            k = (g["home"].get("abbr"), g["away"].get("abbr"), g.get("week"))
            board[k] = g
    rate_by_id = {str(r["id"]): r for r in (snap.get("ratings") or {}).get("nfl") or []}
    if len(rate_by_id) < 32:
        print("nflp: missing NFL ratings; keeping the old file")
        return 0
    fpi = [float(rate_by_id[IDS[a]]["fpi"]) for a in ABBR]
    lines = []
    for g in board.values():
        o = g.get("odds") or {}
        if not g.get("completed") and o.get("home_spread") is not None and g.get("week", 0) <= 18:
            h, a = IX.get(g["home"]["abbr"]), IX.get(g["away"]["abbr"])
            if h is not None and a is not None:
                lines.append((h, a, -float(o["home_spread"])))
    rating = fit_ratings(fpi, lines)
    mid = sum(rating) / 32
    rating = [r - mid for r in rating]
    sea = {t["abbr"] if t.get("abbr") != "WAS" else "WSH": t for t in season.get("nfl") or []}

    def board_margin(g):
        b = board.get((g["home"], g["away"], g["week"]))
        m = ((b or {}).get("proj") or {}).get("blended_margin")
        return float(m) if m is not None else None

    def margin(h, a, neutral=False):
        return rating[h] - rating[a] + (0 if neutral else HFA)

    res0 = [[] for _ in range(32)]
    left = []
    for g in games:
        h, a = IX[g["home"]], IX[g["away"]]
        if g["final"]:
            s = 1 if g["hs"] > g["as"] else 0 if g["hs"] < g["as"] else 0.5
            res0[h].append((a, s))
            res0[a].append((h, 1 - s))
        else:
            bm = board_margin(g)
            left.append((h, a, bm if bm is not None else margin(h, a, g["neutral"]), g))
    phase = "race" if left else "bracket"
    if args.seed is None:
        key = json.dumps([res0, [(h, a, round(m, 2)) for h, a, m, _ in left], [round(r, 2) for r in rating]])
        rng.seed(int(hashlib.md5(key.encode()).hexdigest()[:12], 16))
    week = (snap.get("meta") or {}).get("nfl_week")

    team_rows = []
    for t, a in enumerate(ABBR):
        w = sum(1 for _, s in res0[t] if s == 1)
        l = sum(1 for _, s in res0[t] if s == 0)
        ti = sum(1 for _, s in res0[t] if s == 0.5)
        r = rate_by_id[IDS[a]]
        team_rows.append({"id": IDS[a], "abbr": a, "name": r.get("name"), "short": (sea.get(a) or {}).get("short") or r.get("name", "").split()[-1],
                          "conf": CONF[t], "div": DIV[t], "w": w, "l": l, "t": ti, "rating": round(rating[t], 2), "fpi": round(fpi[t], 1),
                          "seedNow": (espn.get(a) or {}).get("seed"), "clinch": (espn.get(a) or {}).get("clinch") or "",
                          "espn": {k: (sea.get(a) or {}).get(k) for k in ("playoff", "div", "title")}, "futures": (sea.get(a) or {}).get("futures")})

    out = {"updated": iso, "phase": phase, "week": week, "sigma": SIGMA, "hfa": HFA, "season": SEASON,
           "sb": {"date": SB_DATE.strftime("%Y-%m-%dT%H:%M:%SZ"), "site": SB_SITE}}

    if phase == "race":
        # this week's games still to play: the what-if buttons and the games that matter most
        upcoming = sorted([x for x in left if x[3]["state"] == "pre"], key=lambda x: (x[3]["week"], x[3]["date"] or ""))
        wk = upcoming[0][3]["week"] if upcoming else None
        hot = [x for x in upcoming if x[3]["week"] == wk][:16]
        hot_ix = {id(x[3]): k for k, x in enumerate(hot)}
        N = max(200, args.sims)
        tally = {k: [0] * 32 for k in ("playoff", "div", "bye", "divr", "conf", "sb", "champ", "wins")}
        seedc = [[0] * 8 for _ in range(32)]
        cond = [[[0] * 32, [0] * 32, 0] for _ in hot]  # per game: playoff counts if home won, if away won, home wins
        kept = []
        byw = [{} for _ in range(32)]  # final wins -> [runs, made it, won the division]
        sbpair, wcpair = {}, {}  # (AFC, NFC) -> [runs, AFC won]; (home, away) -> runs
        for s in range(N):
            shake = [rng.gauss(0, SHAKE) for _ in range(32)]
            res = [list(r) for r in res0]
            mask = 0
            for h, a, m, g in left:
                hw = rng.random() < cdf(m + shake[h] - shake[a])
                res[h].append((a, 1 if hw else 0))
                res[a].append((h, 0 if hw else 1))
                k = hot_ix.get(id(g))
                if k is not None and hw:
                    mask |= 1 << k
            T = Table(res, rng)
            field = T.seeds()
            made = set()
            for c in CONFS:
                for i, t in enumerate(field[c]):
                    seedc[t][i + 1] += 1
                    made.add(t)
                    tally["playoff"][t] += 1
                    if i < 4:
                        tally["div"][t] += 1
                    if i == 0:
                        tally["bye"][t] += 1
            for t in range(32):
                tally["wins"][t] += T.W[t]
                if t not in made:
                    seedc[t][0] += 1
                b = byw[t].setdefault(T.W[t], [0, 0, 0])
                b[0] += 1
                if t in made:
                    b[1] += 1
                    if T.divrank[t] == 0:
                        b[2] += 1

            def pg(x, y, home=True):
                return rng.random() < cdf(rating[x] + shake[x] - rating[y] - shake[y] + (HFA if home else 0))
            sb = []
            for c in CONFS:
                sd = field[c]
                for x, y in ((sd[1], sd[6]), (sd[2], sd[5]), (sd[3], sd[4])):
                    wcpair[(x, y)] = wcpair.get((x, y), 0) + 1
                alive = [sd[0]] + [x if pg(x, y) else y for x, y in ((sd[1], sd[6]), (sd[2], sd[5]), (sd[3], sd[4]))]
                for t in alive[1:]:
                    tally["divr"][t] += 1
                tally["divr"][sd[0]] += 1
                alive.sort(key=sd.index)
                two = [x if pg(x, y) else y for x, y in ((alive[0], alive[3]), (alive[1], alive[2]))]
                two.sort(key=sd.index)
                for t in two:
                    tally["conf"][t] += 1
                sb.append(two[0] if pg(two[0], two[1]) else two[1])
            champ = sb[0] if pg(sb[0], sb[1], home=False) else sb[1]
            for t in sb:
                tally["sb"][t] += 1
            tally["champ"][champ] += 1
            sp = sbpair.setdefault((sb[0], sb[1]), [0, 0])
            sp[0] += 1
            sp[1] += champ == sb[0]
            for k in range(len(hot)):
                hw = mask >> k & 1
                row = cond[k][0] if hw else cond[k][1]
                for t in made:
                    row[t] += 1
                cond[k][2] += hw
            if len(kept) < KEEP:
                bits = 0
                for t in made:
                    bits |= 1 << t
                kept.append(f"{mask:04x}{bits:08x}{champ:02x}")
        for t, row in enumerate(team_rows):
            row.update({"playoff": round(tally["playoff"][t] / N, 4), "divWin": round(tally["div"][t] / N, 4), "bye": round(tally["bye"][t] / N, 4),
                        "divRound": round(tally["divr"][t] / N, 4), "confGame": round(tally["conf"][t] / N, 4), "sbGame": round(tally["sb"][t] / N, 4),
                        "champ": round(tally["champ"][t] / N, 4), "projW": round(tally["wins"][t] / N, 1),
                        "seeds": [round(x / N, 4) for x in seedc[t]],
                        "byWins": [[w, round(v[0] / N, 4), round(v[1] / v[0], 3), round(v[2] / v[0], 3)] for w, v in sorted(byw[t].items()) if v[0] / N >= 0.005]})
        # each team's games left: our chance to win each, and how hard the run-in is
        for t, row in enumerate(team_rows):
            sched = []
            for h, a, m, g in left:
                if t in (h, a):
                    p = cdf(m)
                    o = a if t == h else h
                    sched.append({"gid": g["id"], "week": g["week"], "date": g["date"], "opp": IDS[ABBR[o]], "home": t == h, "neutral": g["neutral"],
                                  "p": round(p if t == h else 1 - p, 3), "board": board_margin(g) is not None, "orat": round(rating[o], 1)})
            sched.sort(key=lambda x: (x["week"], x["date"] or ""))
            row["left"] = sched
            row["sosLeft"] = round(sum(x["orat"] for x in sched) / len(sched), 2) if sched else None
            row["xWinsLeft"] = round(sum(x["p"] for x in sched), 2)
        ranked = sorted([r for r in team_rows if r["sosLeft"] is not None], key=lambda r: -r["sosLeft"])
        for i, r in enumerate(ranked):
            r["sosRank"] = i + 1
        matters = []
        for k, (h, a, m, g) in enumerate(hot):
            nh = cond[k][2]
            na = N - nh
            sw = []
            for t in range(32):
                if nh and na:
                    ph, pa = cond[k][0][t] / nh, cond[k][1][t] / na
                    if abs(ph - pa) >= 0.02:
                        sw.append({"t": IDS[ABBR[t]], "h": round(ph, 3), "a": round(pa, 3)})
            sw.sort(key=lambda x: -abs(x["h"] - x["a"]))
            matters.append({"gid": g["id"], "week": g["week"], "date": g["date"], "home": IDS[g["home"]], "away": IDS[g["away"]],
                            "p": round(cdf(m), 4), "board": board_margin(g) is not None, "tv": g.get("tv"),
                            "stake": round(sum(abs(x["h"] - x["a"]) for x in sw), 3), "swing": sw[:6]})
        idx = {ABBR[t]: t for t in range(32)}
        out["sbPairs"] = [{"afc": IDS[ABBR[a]], "nfc": IDS[ABBR[n]], "p": round(v[0] / N, 4), "afcWins": round(v[1] / v[0], 3)}
                          for (a, n), v in sorted(sbpair.items(), key=lambda z: -z[1][0])[:10]]
        out["wcPairs"] = {c: [{"home": IDS[ABBR[h]], "away": IDS[ABBR[a]], "p": round(v / N, 4)}
                              for (h, a), v in sorted(((k, v) for k, v in wcpair.items() if CONF[k[0]] == c), key=lambda z: -z[1])[:8]] for c in CONFS}
        out.update({"sims": N, "teams": team_rows, "games": matters, "keep": {"order": [IDS[ABBR[t]] for t in range(32)], "runs": "".join(kept)},
                    "field": {c: [IDS[a] for a, v in sorted(((a, v) for a, v in espn.items() if CONF[idx[a]] == c and v.get("seed") and v["seed"] <= 7), key=lambda z: z[1]["seed"])] for c in CONFS}})
        for c in CONFS:  # ESPN's field today; our own tiebreakers when ESPN isn't there
            if len(out["field"][c]) != 7:
                T = Table(res0, rng)
                out["field"] = {cc: [IDS[ABBR[t]] for t in f] for cc, f in T.seeds().items()}
                break
        champ_key = "champ"
    else:
        # the bracket: ESPN's seeds, or our own tiebreakers if ESPN's standings didn't load
        field = {}
        for c in CONFS:
            f = sorted([(v["seed"], a) for a, v in espn.items() if v.get("seed") and v["seed"] <= 7 and CONF[IX[a]] == c])
            field[c] = [IX[a] for _, a in f]
        if any(len(field[c]) != 7 for c in CONFS):
            field = Table(res0, rng).seeds()
        seed_of = {t: (i + 1, c) for c in CONFS for i, t in enumerate(field[c])}
        if args.fake_final and not post:  # test only: a posted Wild Card round, the first game final
            for k, (c, (x, y)) in enumerate((c, pr) for c in CONFS for pr in ((1, 6), (2, 5), (3, 4))):
                h, a = field[c][x], field[c][y]
                post.append({"id": f"fxw{k}", "round": "wc", "date": f"2027-01-{16 + k // 2}T{18 + 3 * (k % 2)}:00Z", "home": ABBR[h], "away": ABBR[a],
                             "final": k == 0, "state": "post" if k == 0 else "pre", "hs": 27 if k == 0 else 0, "as": 20 if k == 0 else 0,
                             "neutral": False, "tv": "CBS", "venue": None})
        # the playoff games ESPN has posted, matched by the two teams
        pmap = {}
        for g in post:
            h, a = IX[g["home"]], IX[g["away"]]
            if h in seed_of and a in seed_of:
                pmap[(g["round"], frozenset((h, a)))] = g
        force, nodes = {}, {}

        def pgame(x, y, rd):
            g = pmap.get((rd, frozenset((x, y))))
            home = x if rd == "sb" else min((x, y), key=lambda t: seed_of[t][0])
            other = y if home == x else x
            neutral = rd == "sb"
            m = rating[home] - rating[other] + (0 if neutral else HFA)
            bb = next((v for k, v in board.items() if {k[0], k[1]} == {ABBR[x], ABBR[y]} and (v.get("week") or 0) >= 19 and not v.get("completed")), None)
            if bb and ((bb.get("proj") or {}).get("blended_margin")) is not None:
                bm = float(bb["proj"]["blended_margin"])
                m = bm if ABBR[home] == bb["home"]["abbr"] else -bm
            ph = cdf(m)
            return ph if x == home else 1 - ph, g

        def p(x, y):
            rd = "wc"
            for r in ("wc", "div", "conf"):
                if (r, frozenset((x, y))) in pmap:
                    rd = r
            return pgame(x, y, rd)[0]

        def sbp(x, y):
            return pgame(x, y, "sb")[0]
        for (rd, pair), g in pmap.items():
            if g["final"] and g["hs"] != g["as"]:
                force[(rd, pair)] = IX[g["home"]] if g["hs"] > g["as"] else IX[g["away"]]
        odds = bracket_odds(field, p, force, sbp)
        games_out = []
        for (rd, pair), g in pmap.items():
            x, y = sorted(pair, key=lambda t: (seed_of[t][1], seed_of[t][0]))
            px, _ = pgame(x, y, rd)
            games_out.append({"gid": g["id"], "round": rd, "date": g["date"], "home": IDS[g["home"]], "away": IDS[g["away"]],
                              "tv": g.get("tv"), "venue": g.get("venue"), "final": g["final"], "state": g["state"],
                              "score": {IDS[g["home"]]: g["hs"], IDS[g["away"]]: g["as"]} if g["state"] != "pre" else None,
                              "p": {IDS[ABBR[x]]: round(px, 4), IDS[ABBR[y]]: round(1 - px, 4)}})
        for t, row in enumerate(team_rows):
            o = odds.get(t) or {}
            row.update({"divRound": round(o.get("div", 0), 4), "confGame": round(o.get("conf", 0), 4), "sbGame": round(o.get("sb", 0), 4),
                        "champ": round(o.get("champ", 0), 4), "playoff": 1.0 if t in seed_of else 0.0, "seed": (seed_of.get(t) or (None,))[0]})
        # our winners: the last saved before kickoff stands
        picks = dict(old.get("picks") or {}) if old.get("phase") == "bracket" else {}
        for gg in games_out:
            k = gg["gid"]
            ids = list(gg["p"])
            if gg["state"] == "pre" and datetime.fromisoformat(gg["date"].replace("Z", "+00:00")) > now:
                best = max(ids, key=lambda i: gg["p"][i])
                prev = picks.get(k) or {}
                pv = round(gg["p"][best], 4)
                picks[k] = {"pick": best, "p": pv, "round": gg["round"], "at": prev.get("at") if prev.get("p") == pv and prev.get("pick") == best else iso}
            elif k in picks:
                picks[k]["locked"] = True
                if gg["final"] and gg["score"]:
                    w = max(gg["score"], key=gg["score"].get)
                    picks[k]["result"] = "HIT" if picks[k]["pick"] == w else "MISS"
        # our bracket: the favorite at every step, saved until the first Wild Card kickoff
        first = min((datetime.fromisoformat(g["date"].replace("Z", "+00:00")) for g in post if g.get("round") == "wc" and g.get("date")), default=None)
        ours = old.get("ours") if old.get("phase") == "bracket" else None
        if not ours or (first and now < first) or not first:
            ours = {}
            for c in CONFS:
                sd = field[c]
                alive = [sd[0]]
                for x, y in ((sd[1], sd[6]), (sd[2], sd[5]), (sd[3], sd[4])):
                    wv = x if p(x, y) >= 0.5 else y
                    ours[f"{c[0]}{seed_of[x][0]}{seed_of[y][0]}"] = IDS[ABBR[wv]]
                    alive.append(wv)
                alive.sort(key=sd.index)
                two = []
                for k, (x, y) in enumerate(((alive[0], alive[3]), (alive[1], alive[2]))):
                    wv = x if p(x, y) >= 0.5 else y
                    ours[f"{c[0]}D{k + 1}"] = IDS[ABBR[wv]]
                    two.append(wv)
                two.sort(key=sd.index)
                wv = two[0] if p(two[0], two[1]) >= 0.5 else two[1]
                ours[f"{c[0]}C"] = IDS[ABBR[wv]]
            a, n = IX[next(a for a, i in IDS.items() if i == ours["AC"])], IX[next(a for a, i in IDS.items() if i == ours["NC"])]
            ours["SB"] = IDS[ABBR[a if sbp(a, n) >= 0.5 else n]]
        out.update({"teams": team_rows, "field": {c: [IDS[ABBR[t]] for t in field[c]] for c in CONFS}, "games": games_out,
                    "picks": picks, "ours": ours, "first": first.strftime("%Y-%m-%dT%H:%M:%SZ") if first else None})
        champ_key = "champ"

    # the checks: odds that don't add up never get published
    tot = sum(t[champ_key] for t in out["teams"])
    assert abs(tot - 1) < 0.01, f"Super Bowl odds add to {tot}"
    for c in CONFS:
        sbg = sum(t["sbGame"] for t in out["teams"] if t["conf"] == c)
        assert abs(sbg - 1) < 0.01, f"{c} Super Bowl trips add to {sbg}"
    if phase == "race":
        assert abs(sum(t["playoff"] for t in out["teams"]) - 14) < 0.05, "playoff spots don't add to 14"
    day = (now - timedelta(hours=5)).strftime("%Y-%m-%d")
    hist = [h for h in old.get("history") or [] if h["d"] != day]
    hist.append({"d": day, "t": {t["id"]: t["champ"] for t in out["teams"] if t["champ"] >= 0.001}})
    out["history"] = hist[-90:]
    if args.dry_run or args.print:
        for t in sorted(out["teams"], key=lambda t: -t["champ"])[:18]:
            print(t["abbr"], f'{t["w"]}-{t["l"]}', t["rating"], "playoff", t.get("playoff"), "div", t.get("divWin"), "bye", t.get("bye"),
                  "sb", t["champ"], "espn", t["espn"])
    strip = lambda d: {k: v for k, v in d.items() if k not in ("updated", "keep")}
    if not args.dry_run and (strip(old) != strip(json.loads(json.dumps(out))) or not old):
        out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"nflp: {phase}, {len(out['teams'])} teams" + (f", {out.get('sims')} runs" if phase == "race" else f", {len(out['games'])} playoff games"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
