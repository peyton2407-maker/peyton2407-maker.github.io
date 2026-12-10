// NFL Playoff mode (#nflp): the playoff race, then the 14-team bracket, our winners, Super Bowl
// odds and the matchup lab. Loaded the first time the page opens. Numbers come from
// data/nflp.json (scripts/nflp.py, hourly); scores come from the board's own games. A visitor's
// bracket is kept in their browser and in the link they copy, nowhere else.
(function () {
  const $id = (x) => document.getElementById(x);
  const esc = (s) => pbEsc(s);
  const CONFS = ["AFC", "NFC"];
  // the bracket: three Wild Card games a conference, then reseeding
  const ORDER = ["A27", "A36", "A45", "N27", "N36", "N45", "AD1", "AD2", "ND1", "ND2", "AC", "NC", "SB"];
  const RD = (n) => n === "SB" ? "sb" : n[1] === "D" ? "div" : n[1] === "C" ? "conf" : "wc";
  const PTS = { wc: 1, div: 2, conf: 4, sb: 8 };
  const ROUND = { wc: "Wild Card", div: "Divisional", conf: "Conference title", sb: "Super Bowl" };
  // team colors that read on a dark page: [main, deep]
  const COL = { 22: ["#c8243f", "#3d0812"], 1: ["#d72a3c", "#2a0b0f"], 33: ["#6b4fd8", "#1b1040"], 2: ["#2f6bea", "#0a1f4f"], 29: ["#1ea1dc", "#062b3d"], 3: ["#e8702a", "#0b1630"],
    4: ["#fb5a12", "#2a1004"], 5: ["#ff6a1a", "#3a1a08"], 6: ["#7f9cc9", "#041e42"], 7: ["#fb5a12", "#0a2343"], 8: ["#1d8fd6", "#0b2236"], 9: ["#ffb612", "#203731"],
    34: ["#d22f3f", "#03202f"], 11: ["#3a74d6", "#002c5f"], 30: ["#14a3b3", "#062a2e"], 12: ["#e31837", "#3f0710"], 13: ["#b3b8bd", "#151515"], 24: ["#2aa8e6", "#06284a"],
    14: ["#3a6fe0", "#0a1d4d"], 15: ["#13a7a6", "#063b3b"], 16: ["#7d49c9", "#26104a"], 17: ["#c8243b", "#002244"], 18: ["#d3bc8d", "#161616"], 19: ["#2c5dd6", "#0b2265"],
    20: ["#1f9c5e", "#0b3a23"], 21: ["#1a8c86", "#033b3d"], 23: ["#ffb612", "#141414"], 25: ["#d9262f", "#3c0b0b"], 26: ["#69be28", "#002244"], 27: ["#d50a0a", "#2a2421"],
    10: ["#4b92db", "#0c2340"], 28: ["#b72e33", "#3d0d10"] };
  const KEY = "gg-nflp-2026";
  let allGames = false, C = null, BY = {}, RUNS = null, BASE = null, pickTeam = null, shared = null, whatIf = {}, lab = null, labAt = "n", entered = false, tick = 0, note = "";

  const col = (t) => (COL[t] || ["#8aa0c8", "#16223a"]);
  const logo = (t, cls) => `<img class="${cls || ""}" src="/assets/logos/nfl/${t}.webp" alt="" loading="lazy">`;
  const pct = (p) => p >= 0.995 ? (p === 1 ? "100%" : ">99%") : p < 0.005 ? (p === 0 ? "0%" : "<1%") : p < 0.0995 && p * 100 % 1 ? (p * 100).toFixed(1) + "%" : Math.round(p * 100) + "%";
  const whole = (p) => p > 0 && p < 0.005 ? "<1%" : p < 1 && p > 0.995 ? ">99%" : Math.round(p * 100) + "%";
  const cdf = (m) => { const x = m / C.sigma / Math.SQRT2, t = 1 / (1 + 0.3275911 * Math.abs(x)); const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return 0.5 * (1 + (x >= 0 ? e : -e)); };
  const fair = (p) => p <= 0.002 ? "n/a" : p >= 0.5 ? "-" + Math.round(100 * p / (1 - p)) : "+" + (Math.round(100 * (1 - p) / p / 5) * 5).toLocaleString("en-US");
  const when = (iso) => new Intl.DateTimeFormat([], { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
  const time = (iso) => new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const rec = (t) => `${t.w}-${t.l}${t.t ? "-" + t.t : ""}`;
  const board = (id) => id ? (DATA.games || []).find((g) => String(g.id) === String(id)) : null;
  const isLive = (g) => g && typeof isLiveGame === "function" && isLiveGame(g);
  const race = () => C.phase === "race";
  const CLINCH = { x: "Clinched a playoff spot", y: "Clinched the division", z: "Clinched a bye", "*": "Clinched home field", e: "Eliminated" };

  // ---- the race: what-if from the runs kept in the file ------------------------------------
  function runs() {
    if (RUNS) return RUNS;
    const s = (C.keep && C.keep.runs) || "", order = (C.keep && C.keep.order) || [];
    RUNS = [];
    for (let i = 0; i + 14 <= s.length; i += 14) RUNS.push({ m: parseInt(s.slice(i, i + 4), 16), b: parseInt(s.slice(i + 4, i + 12), 16), c: order[parseInt(s.slice(i + 12, i + 14), 16)] });
    RUNS.order = order;
    BASE = tallyRuns(RUNS);
    return RUNS;
  }
  function tallyRuns(list) {
    const order = RUNS.order, n = list.length || 1, po = {}, ch = {};
    order.forEach((id) => { po[id] = 0; ch[id] = 0; });
    list.forEach((r) => { order.forEach((id, i) => { if (Math.floor(r.b / 2 ** i) % 2) po[id]++; }); ch[r.c] = (ch[r.c] || 0) + 1; });
    order.forEach((id) => { po[id] /= n; ch[id] /= n; });
    return { po, ch, n: list.length };
  }
  // every team's playoff and Super Bowl chances, with the what-if results played
  function raceOdds() {
    const keys = Object.keys(whatIf);
    const out = {};
    C.teams.forEach((t) => { out[t.id] = { playoff: t.playoff, champ: t.champ, d: 0, dc: 0 }; });
    if (!keys.length) return { odds: out, n: null };
    const R = runs(), sub = R.filter((r) => keys.every((k) => (Math.floor(r.m / 2 ** k) % 2) === whatIf[k]));
    if (!sub.length) return { odds: out, n: 0 };
    const T = tallyRuns(sub), clamp = (v) => Math.max(0, Math.min(1, v));
    C.teams.forEach((t) => {
      const fixed = t.playoff === 0 || t.playoff === 1;
      const p = fixed ? t.playoff : clamp(t.playoff + T.po[t.id] - BASE.po[t.id]);
      const c = t.champ === 0 ? 0 : clamp(t.champ + T.ch[t.id] - BASE.ch[t.id]);
      out[t.id] = { playoff: p, champ: c, d: p - t.playoff, dc: c - t.champ };
    });
    return { odds: out, n: sub.length };
  }

  // ---- the bracket ---------------------------------------------------------------------------
  const seedOf = {};
  function indexField() { CONFS.forEach((c) => (C.field[c] || []).forEach((id, i) => { seedOf[id] = { seed: i + 1, conf: c }; })); }
  const sKey = (rd, x, y) => rd + ":" + [x, y].sort().join("-");
  function posted(rd, x, y) { return (C.games || []).find((g) => g.round === rd && [g.home, g.away].includes(x) && [g.home, g.away].includes(y)); }
  // a game's winner: the live board first (minutes), then the hourly file
  function realWinner(rd, x, y) {
    const g = x && y && posted(rd, x, y);
    if (!g) return null;
    const b = board(g.gid);
    if (b && b.completed) { const h = Number(b.home.score), a = Number(b.away.score); if (h !== a && h + a > 0) return String(h > a ? b.home.id : b.away.id); }
    if (g.final && g.score) { const [p, q] = Object.keys(g.score); if (g.score[p] !== g.score[q]) return g.score[p] > g.score[q] ? p : q; }
    return null;
  }
  function kicked(rd, x, y) { const g = x && y && posted(rd, x, y); return !!g && (g.state !== "pre" || Date.parse(g.date) <= Date.now()); }
  // chance x beats y: the board's own line once the game is posted, our ratings before that
  function prob(rd, x, y) {
    const g = posted(rd, x, y);
    if (g && g.p && g.p[x] != null) return g.p[x];
    const hx = rd === "sb" ? 0 : seedOf[x].seed < seedOf[y].seed ? C.hfa : -C.hfa;
    return cdf(BY[x].rating - BY[y].rating + hx);
  }
  // the two sides of every game, from real winners first and then the picks in b
  function tree(b) {
    const T = {};
    const won = (n) => { const [x, y] = T[n] || []; return (x && y && realWinner(RD(n), x, y)) || (b[n] && [x, y].includes(b[n]) ? b[n] : null); };
    CONFS.forEach((c) => {
      const f = C.field[c], L = c[0];
      T[L + "27"] = [f[1], f[6]]; T[L + "36"] = [f[2], f[5]]; T[L + "45"] = [f[3], f[4]];
      const w = [L + "27", L + "36", L + "45"].map(won);
      if (w.every(Boolean)) {
        const alive = [f[0], ...w].sort((p, q) => seedOf[p].seed - seedOf[q].seed);
        T[L + "D1"] = [alive[0], alive[3]]; T[L + "D2"] = [alive[1], alive[2]];
      } else { T[L + "D1"] = [f[0], null]; T[L + "D2"] = [null, null]; }
      const d = [won(L + "D1"), won(L + "D2")];
      T[L + "C"] = d.every(Boolean) ? d.sort((p, q) => seedOf[p].seed - seedOf[q].seed) : d;
    });
    T.SB = [won("AC"), won("NC")];
    T.won = won;
    return T;
  }
  // every team's chance to reach each round and win it all, over every way the bracket can go
  function bracketOdds(force) {
    const reach = {};
    const add = (t, k, v) => { (reach[t] = reach[t] || { div: 0, conf: 0, sb: 0, champ: 0 })[k] += v; };
    const q = (rd, x, y) => { const w = realWinner(rd, x, y) || (force || {})[sKey(rd, x, y)]; return w ? (w === x ? 1 : 0) : prob(rd, x, y); };
    const sbFrom = {};
    CONFS.forEach((c) => {
      const f = C.field[c], wc = [[f[1], f[6]], [f[2], f[5]], [f[3], f[4]]], to = (sbFrom[c] = {});
      f.forEach((t) => { reach[t] = reach[t] || { div: 0, conf: 0, sb: 0, champ: 0 }; });
      add(f[0], "div", 1);
      for (let m = 0; m < 8; m++) {
        let pw = 1; const alive = [f[0]];
        wc.forEach(([x, y], k) => { const p = q("wc", x, y); if ((m >> k) & 1) { pw *= p; alive.push(x); } else { pw *= 1 - p; alive.push(y); } });
        if (!pw) continue;
        alive.slice(1).forEach((t) => add(t, "div", pw));
        alive.sort((p, r) => seedOf[p].seed - seedOf[r].seed);
        const dv = [[alive[0], alive[3]], [alive[1], alive[2]]];
        for (let m2 = 0; m2 < 4; m2++) {
          let pd = pw; const two = [];
          dv.forEach(([x, y], k) => { const p = q("div", x, y); pd *= (m2 >> k) & 1 ? p : 1 - p; two.push((m2 >> k) & 1 ? x : y); });
          if (!pd) continue;
          two.forEach((t) => add(t, "conf", pd));
          two.sort((p, r) => seedOf[p].seed - seedOf[r].seed);
          const p = q("conf", two[0], two[1]);
          to[two[0]] = (to[two[0]] || 0) + pd * p; to[two[1]] = (to[two[1]] || 0) + pd * (1 - p);
        }
      }
      Object.entries(to).forEach(([t, v]) => add(t, "sb", v));
    });
    Object.entries(sbFrom.AFC).forEach(([x, px]) => Object.entries(sbFrom.NFC).forEach(([y, py]) => { const p = q("sb", x, y); add(x, "champ", px * py * p); add(y, "champ", px * py * (1 - p)); }));
    return reach;
  }
  function out(t, T) { // knocked out in the real bracket
    return ORDER.some((n) => { const [x, y] = T[n] || []; const w = x && y && realWinner(RD(n), x, y); return w && [x, y].includes(t) && w !== t; });
  }

  // ---- a visitor's bracket -------------------------------------------------------------------
  let mine = null;
  function load() {
    if (mine) return mine;
    try { mine = decode(localStorage.getItem(KEY) || ""); } catch (e) { mine = {}; }
    return mine;
  }
  function save() { try { localStorage.setItem(KEY, encode(mine)); } catch (e) {} }
  function encode(b) { return ORDER.map((n) => !b[n] ? "0" : n === "SB" ? (seedOf[b[n]].conf === "AFC" ? "a" : "n") : String(seedOf[b[n]].seed)).join(""); }
  function decode(s) {
    const b = {};
    if (!/^[0-7]{12}[0an]$/.test(s)) return b;
    ORDER.forEach((n, i) => {
      if (n === "SB") return;
      const k = Number(s[i]); if (k) b[n] = C.field[n[0] === "A" ? "AFC" : "NFC"][k - 1];
    });
    if (s[12] !== "0") b.SB = "pending:" + s[12];
    clean(b);
    if (b.SB && String(b.SB).startsWith("pending:")) { const T = tree(b); b.SB = s[12] === "a" ? T.SB[0] : T.SB[1]; if (!b.SB) delete b.SB; }
    return b;
  }
  function clean(b) {
    ORDER.forEach((n) => { if (!b[n] || String(b[n]).startsWith("pending:")) return; const T = tree(b); if (!(T[n] || []).includes(b[n])) delete b[n]; });
  }
  function choose(n, t) {
    if (shared) return;
    const T = tree(load()), [x, y] = T[n];
    if (!x || !y || kicked(RD(n), x, y)) return;
    if (mine[n] === t) delete mine[n]; else mine[n] = t;
    clean(mine);
    note = "";
    save(); draw("bracket");
  }
  function fill() {
    load();
    ORDER.forEach((n) => {
      const T = tree(mine), [x, y] = T[n];
      if (!x || !y || kicked(RD(n), x, y)) return;
      const g = posted(RD(n), x, y), ours = g && C.picks && C.picks[g.gid];
      mine[n] = ours ? ours.pick : prob(RD(n), x, y) >= 0.5 ? x : y;
    });
    note = "That's our bracket. Change whatever you don't believe.";
    save(); draw("bracket");
  }
  function points(b) {
    let got = 0, w = 0, l = 0;
    const T = tree({});
    ORDER.forEach((n) => { const [x, y] = T[n] || []; const r = x && y && realWinner(RD(n), x, y); if (!r || !b[n]) return; if (b[n] === r) { got += PTS[RD(n)]; w++; } else l++; });
    return { got, w, l };
  }
  function perfect(b) {
    let p = 1;
    const T = tree(b);
    for (const n of ORDER) {
      if (!b[n]) return null;
      const [x, y] = T[n];
      if (!x || !y) return null;
      const r = realWinner(RD(n), x, y);
      if (r) { if (r !== b[n]) return 0; continue; }
      p *= prob(RD(n), b[n], b[n] === x ? y : x);
    }
    return p;
  }

  // ---- the hero ------------------------------------------------------------------------------
  function nextGame() {
    const list = (C.games || []).filter((g) => (!g.state || g.state === "pre") && Date.parse(g.date) > Date.now()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    return list[0] || null;
  }
  function heroHtml() {
    const champ = !race() && tree({}).won("SB");
    const live = (C.games || []).map((g) => board(g.gid)).find(isLive);
    const nx = nextGame();
    let clock = "";
    if (champ) clock = `<div class="nf-next"><span>Super Bowl champions</span><b>${esc(BY[champ].short)}</b></div>`;
    else if (live) clock = `<button type="button" class="nf-next live" data-nfgame="${live.id}"><span>Live now, ${esc(live.status_detail || "")}</span><b>${esc(live.away.abbr)} ${esc(live.away.score)}, ${esc(live.home.abbr)} ${esc(live.home.score)}</b></button>`;
    else if (nx) clock = `<div class="nf-next"><span>${esc(BY[nx.away].short)} at ${esc(BY[nx.home].short)}, ${when(nx.date)} ${time(nx.date)}</span><div class="nf-clock" id="nfClock" data-to="${Date.parse(nx.date)}" role="timer" aria-label="Time to kickoff"></div></div>`;
    const top = [...C.teams].sort((a, b) => b.champ - a.champ)[0];
    let lead;
    if (champ) lead = `${esc(BY[champ].short)} won Super Bowl LXI.`;
    else if (race()) {
      const alive = C.teams.filter((t) => t.playoff > 0 && t.playoff < 1).length, inn = C.teams.filter((t) => t.playoff === 1 || t.clinch === "x" || t.clinch === "y" || t.clinch === "z" || t.clinch === "*").length;
      const wk = C.week ? Math.max(0, 18 - C.week + 1) : null;
      lead = `${esc(top.short)} is the team to beat at <b>${whole(top.champ)}</b>. ${alive} teams are still fighting for ${14 - inn} spots${wk ? `, with ${wk} week${wk === 1 ? "" : "s"} left` : ""}. Flip this week's games and watch the race move.`;
    } else {
      const left = ORDER.filter((n) => { const T = tree({}); const [x, y] = T[n] || []; return !(x && y && realWinner(RD(n), x, y)); }).length;
      lead = `${esc(top.short)} is the team to beat at <b>${whole(top.champ)}</b>. ${left} game${left === 1 ? "" : "s"} left. Fill out a bracket and try to beat ours.`;
    }
    const nav = race()
      ? `<button type="button" data-nfjump="race">The race</button><button type="button" data-nfjump="picture">Playoff picture</button><button type="button" data-nfjump="divs">Division races</button><button type="button" data-nfjump="team">Team breakdown</button><button type="button" data-nfjump="matter">Games that matter</button><button type="button" data-nfjump="matchups">Likeliest matchups</button><button type="button" data-nfjump="bracket">Projected bracket</button><button type="button" data-nfjump="odds">Super Bowl odds</button><button type="button" data-nfjump="lab">Matchup lab</button>`
      : `<button type="button" data-nfjump="bracket">Make your bracket</button><button type="button" data-nfjump="picks">Our picks</button><button type="button" data-nfjump="odds">Super Bowl odds</button><button type="button" data-nfjump="lab">Matchup lab</button>`;
    return `<header class="nf-hero">
      <div class="nf-hero-top">
        <div><small class="nf-kicker">${race() ? "NFL Playoff mode · The race" : "NFL Playoff mode"}</small><h1>Road to Super&nbsp;Bowl&nbsp;LXI</h1><p>${lead}</p></div>
        ${clock}
      </div>
      <div id="nfSky">${skyHtml()}</div>
      <nav class="nf-jump" aria-label="NFL Playoff mode">${nav}<a href="#nfl" data-nfexit>Exit Playoff mode</a></nav>
    </header>`;
  }
  // the towers: each contender's chance to win the Super Bowl
  function skyHtml() {
    let list, chips = "", on = Object.keys(whatIf).length, warn = "";
    if (race()) {
      const R = raceOdds();
      list = [...C.teams].sort((a, b) => b.champ - a.champ).slice(0, 12).map((t) => ({ t, v: R.odds[t.id].champ, d: R.odds[t.id].dc, out: t.playoff === 0 }));
      const open = (C.games || []).map((g, k) => ({ g, k })).filter(({ g }) => Date.parse(g.date) > Date.now() && g.stake > 0.04).sort((a, b) => b.g.stake - a.g.stake).slice(0, 8);
      chips = open.map(({ g, k }) => `<span class="nf-wi">${[[g.away, 0], [g.home, 1]].map(([t, v]) => `<button type="button" data-nfwhat="${k}:${v}" aria-pressed="${whatIf[k] === v}" aria-label="What if ${esc(BY[t].short)} wins" style="--c:${col(t)[0]}">${logo(t)}${esc(BY[t].abbr)}</button>`).join("")}</span>`).join("");
      if (on && R.n != null && R.n < 150) warn = `<small class="nf-warn">Only ${R.n} of our runs went that way, so treat these as rough.</small>`;
    } else {
      const now = bracketOdds(), w = bracketOdds(whatIf), T = tree({});
      list = CONFS.flatMap((c) => C.field[c]).map((id) => ({ t: BY[id], v: (w[id] || {}).champ || 0, d: ((w[id] || {}).champ || 0) - ((now[id] || {}).champ || 0), out: out(id, T) })).sort((a, b) => (now[b.t.id] || {}).champ - (now[a.t.id] || {}).champ);
      const open = ORDER.filter((n) => { const [x, y] = T[n] || []; return x && y && !realWinner(RD(n), x, y) && !kicked(RD(n), x, y); });
      const rd = open.length ? RD(open[0]) : null;
      chips = open.filter((n) => RD(n) === rd).map((n) => { const [x, y] = T[n], k = sKey(rd, x, y); return `<span class="nf-wi">${[y, x].map((t) => `<button type="button" data-nfwhat="${k}|${t}" aria-pressed="${whatIf[k] === t}" aria-label="What if ${esc(BY[t].short)} wins" style="--c:${col(t)[0]}">${logo(t)}${esc(BY[t].abbr)}</button>`).join("")}</span>`; }).join("");
    }
    const max = Math.max(...list.map((x) => x.v), 0.01);
    return `<div class="nf-sky" role="list" aria-label="Chance to win the Super Bowl" style="--n:${list.length}">${list.map((x) => `<div class="nf-col${x.out ? " out" : ""}" role="listitem" style="--c:${col(x.t.id)[0]};--d:${col(x.t.id)[1]};--h:${(x.v / max * 100).toFixed(1)}%">
        <div class="nf-tower"><div class="nf-cap">${logo(x.t.id)}<b>${x.out ? "Out" : whole(x.v)}</b>${on && Math.abs(x.d) >= 0.005 ? `<i class="${x.d > 0 ? "up" : "dn"}">${x.d > 0 ? "+" : "−"}${Math.round(Math.abs(x.d * 100)) || "<1"}</i>` : ""}</div><div class="nf-bar"></div></div>
        <span>${seedOf[x.t.id] && !race() ? `<small>${seedOf[x.t.id].seed}</small> ` : ""}${esc(x.t.abbr)}</span>
      </div>`).join("")}</div>
      ${chips ? `<div class="nf-what"><b>${race() ? "What if they win this week?" : "What if they win?"}</b>${chips}${on ? `<button type="button" class="nf-text" data-nfwhat="clear">Reset</button>` : ""}${warn}</div>` : ""}`;
  }

  // ---- the race ------------------------------------------------------------------------------
  function raceHtml() {
    const R = raceOdds(), on = Object.keys(whatIf).length;
    const arrow = (d) => on && Math.abs(d) >= 0.005 ? `<i class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"}${Math.round(Math.abs(d * 100)) || "<1"}</i>` : "";
    const table = (c) => {
      const rows = C.teams.filter((t) => t.conf === c).sort((a, b) => (a.seedNow || 99) - (b.seedNow || 99) || b.playoff - a.playoff);
      return `<div class="nf-tw"><table class="nf-t nf-race"><caption>${c}</caption><thead><tr><th scope="col">Today</th><th scope="col">Team</th><th scope="col">Playoffs</th><th scope="col">Division</th><th scope="col" title="No. 1 seed, the only bye">Bye</th><th scope="col">Super Bowl</th></tr></thead><tbody>${rows.map((t, i) => {
        const o = R.odds[t.id], cl = t.clinch && CLINCH[t.clinch] ? `<em class="nf-cl c-${t.clinch === "*" ? "s" : t.clinch}" title="${CLINCH[t.clinch]}">${t.clinch === "e" ? "Out" : t.clinch === "y" || t.clinch === "z" || t.clinch === "*" ? "Div" : "In"}</em>` : "";
        return `<tr class="${i === 6 ? "cut " : ""}${t.clinch === "e" ? "out" : ""}" style="--c:${col(t.id)[0]}"><td class="sd">${t.seedNow && t.seedNow <= 7 ? t.seedNow : "–"}</td><th scope="row">${logo(t.id)}<span><b><button type="button" class="nf-tl" data-nfteam="${t.id}">${esc(t.short)}</button>${cl}</b><em>${rec(t)} · ${esc(t.div.replace(/^(AFC|NFC) /, ""))}</em></span></th>
          <td class="big"><div class="nf-meter"><u style="width:${(o.playoff * 100).toFixed(1)}%"></u></div><b>${whole(o.playoff)}</b>${arrow(o.d)}</td><td>${whole(t.divWin)}</td><td>${whole(t.bye)}</td><td>${pct(o.champ)}${arrow(o.dc)}</td></tr>`;
      }).join("")}</tbody></table></div>`;
    };
    return `<div class="nf-h"><h2>The race</h2><p>Every team's chance to make it, from our model playing out the rest of the season ${C.sims ? Number(C.sims).toLocaleString("en-US") + " times" : "many times"} with the NFL's own tiebreakers. “Today” is where a team would be seeded if the season ended now. The line is the cut: seven teams a conference get in, and only the No. 1 seed gets a bye.</p></div>
      <div class="nf-two">${CONFS.map(table).join("")}</div>`;
  }
  function matterHtml() {
    const list = (C.games || []).map((g, k) => ({ g, k })).filter(({ g }) => g.stake > 0.02).sort((a, b) => b.g.stake - a.g.stake);
    if (!list.length) return `<div class="nf-h"><h2>Games that matter</h2><p>No game left this week moves anyone's playoff chances much.</p></div>`;
    const cards = list.slice(0, allGames ? 99 : 6).map(({ g, k }) => {
      const h = g.home, a = g.away, b = board(g.gid), live = isLive(b), fin = b && b.completed, ph = g.p, pick = ph >= 0.5 ? h : a;
      const rows = (g.swing || []).slice(0, 4).map((s) => `<li style="--c:${col(s.t)[0]}">${logo(s.t)}<span><b><button type="button" class="nf-tl" data-nfteam="${s.t}">${esc(BY[s.t].short)}</button></b> ${whole(s.h)} to make it if ${esc(BY[h].abbr)} wins, ${whole(s.a)} if ${esc(BY[a].abbr)} wins</span><i>${Math.round(Math.abs(s.h - s.a) * 100)} pts</i></li>`).join("");
      return `<article class="nf-card" style="--a:${col(a)[0]};--ad:${col(a)[1]};--h:${col(h)[0]};--hd:${col(h)[1]}">
        <div class="nf-face"><div class="nf-side">${logo(a)}<b>${esc(BY[a].short)}</b><span>${rec(BY[a])}</span></div>
          <div class="nf-vs">${fin || live ? `<strong>${esc(b.away.score)} <i>–</i> ${esc(b.home.score)}</strong><span>${fin ? "Final" : esc(b.status_detail || "Live")}</span>` : `<strong>at</strong><span>${when(g.date)}</span><span>${time(g.date)}${g.tv ? ", " + esc(g.tv) : ""}</span>`}</div>
          <div class="nf-side">${logo(h)}<b>${esc(BY[h].short)}</b><span>${rec(BY[h])}</span></div></div>
        <div class="nf-split" role="img" aria-label="${esc(BY[a].short)} ${whole(1 - ph)}, ${esc(BY[h].short)} ${whole(ph)}"><i style="width:${((1 - ph) * 100).toFixed(1)}%"></i><u></u><b>${whole(1 - ph)}</b><b>${whole(ph)}</b></div>
        <div class="nf-body">
          <div class="nf-verdict"><span>Our winner</span><strong style="color:color-mix(in srgb, ${col(pick)[0]} 62%, #fff)">${esc(BY[pick].short)}</strong><em>${whole(Math.max(ph, 1 - ph))} to win</em></div>
          <h4>What's riding on it</h4><ul class="nf-swing">${rows}</ul>
          <div class="nf-card-btns">${fin || live ? "" : [[a, 0], [h, 1]].map(([t, v]) => `<button type="button" class="nf-btn nf-sm" data-nfwhat="${k}:${v}" aria-pressed="${whatIf[k] === v}">What if ${esc(BY[t].abbr)} wins?</button>`).join("")}${b ? `<button type="button" class="nf-text" data-nfgame="${b.id}">Everything on this game</button>` : ""}</div>
        </div></article>`;
    }).join("");
    return `<div class="nf-h"><h2>Games that matter</h2><p>This week's games ranked by how far they move the playoff picture, counting every team they touch.</p></div><div class="nf-cards">${cards}</div>${list.length > 6 ? `<button type="button" class="nf-btn nf-more" data-nfmore>${allGames ? "Show the top 6" : `Show all ${list.length} games`}</button>` : ""}`;
  }
  // ---- the race, in detail -----------------------------------------------------------------
  const finalRec = (t, W) => { const w = W - 0.5 * t.t, l = 17 - w - t.t; return `${w}-${l}${t.t ? "-" + t.t : ""}`; };
  const ord = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  const heat = (p, c) => p < 0.005 ? "" : `background:color-mix(in srgb, ${c} ${Math.round(14 + 86 * Math.sqrt(p))}%, #0e1524)`;
  function pictureHtml() {
    const grid = (c) => {
      const rows = C.teams.filter((t) => t.conf === c && t.playoff >= 0.005).map((t) => ({ t, x: t.seeds.slice(1).reduce((s, p, i) => s + p * (i + 1), 0) + t.seeds[0] * 9 }))
        .sort((a, b) => a.x - b.x);
      return `<div class="nf-tw"><table class="nf-grid"><caption>${c}</caption><thead><tr><th scope="col">Team</th>${[1, 2, 3, 4, 5, 6, 7].map((k) => `<th scope="col">${k}</th>`).join("")}<th scope="col">Out</th></tr></thead><tbody>${rows.map(({ t }) =>
        `<tr><th scope="row"><button type="button" class="nf-tl" data-nfteam="${t.id}">${logo(t.id)}<span>${esc(t.abbr)}</span></button><em>${rec(t)}</em></th>${t.seeds.slice(1).map((p, i) => `<td style="${heat(p, col(t.id)[0])}"${p >= 0.5 ? ' class="hi"' : ""}>${p >= 0.005 ? whole(p) : ""}</td>`).join("")}<td class="o" style="${heat(t.seeds[0] * 0.6, "#5b6476")}">${t.seeds[0] >= 0.005 ? whole(t.seeds[0]) : ""}</td></tr>`).join("")}</tbody></table></div>`;
    };
    return `<div class="nf-h"><h2>The playoff picture</h2><p>Where every team with a real shot ends up, seed by seed. Seeds 1 to 4 go to the division winners, 5 to 7 are the wild cards. Only No. 1 skips the Wild Card round, and the top seeds host every game they play until the Super Bowl. Tap a team for its full breakdown.</p></div>
      <div class="nf-two">${CONFS.map(grid).join("")}</div>`;
  }
  function divsHtml() {
    const divs = [...new Set(C.teams.map((t) => t.div))].sort((a, b) => a.slice(4).localeCompare(b.slice(4)) || a.localeCompare(b));
    const order = CONFS.flatMap((c) => ["East", "North", "South", "West"].map((d) => `${c} ${d}`)).filter((d) => divs.includes(d));
    const card = (d) => {
      const ts = C.teams.filter((t) => t.div === d).sort((a, b) => b.divWin - a.divWin || b.w - a.w);
      const lead = ts[0], settled = lead.divWin >= 0.995 ? "Decided" : lead.divWin >= 0.8 ? "Nearly decided" : ts[1].divWin >= 0.2 ? "A real race" : "Leaning";
      return `<article class="nf-div" style="--c:${col(lead.id)[0]}"><header><h3>${esc(d)}</h3><span>${settled}</span></header>${ts.map((t) => `<button type="button" class="nf-drow" data-nfteam="${t.id}" style="--c:${col(t.id)[0]}">${logo(t.id)}<b>${esc(t.short)}</b><em>${rec(t)}</em><i class="nf-dbar"><u style="width:${(t.divWin * 100).toFixed(1)}%"></u></i><strong>${t.divWin >= 0.995 ? "✓" : t.divWin === 0 ? "–" : whole(t.divWin)}</strong></button>`).join("")}<footer>Projected: ${ts.map((t) => `${esc(t.abbr)} ${t.projW}`).join(" · ")} wins</footer></article>`;
    };
    return `<div class="nf-h"><h2>Division races</h2><p>Each team's chance to win its division, and the wins we expect them to finish with. A division title means a home playoff game.</p></div><div class="nf-divs">${order.map(card).join("")}</div>`;
  }
  function teamHtml() {
    if (!pickTeam) { const s = C.teams.filter((t) => t.playoff > 0.15 && t.playoff < 0.85).sort((a, b) => Math.abs(a.playoff - 0.5) - Math.abs(b.playoff - 0.5)); pickTeam = (s[0] || C.teams[0]).id; }
    const t = BY[pickTeam], c = col(t.id);
    const sel = `<select data-nfpickteam aria-label="Pick a team">${CONFS.map((cf) => `<optgroup label="${cf}">${C.teams.filter((x) => x.conf === cf).sort((a, b) => a.short.localeCompare(b.short)).map((x) => `<option value="${x.id}"${x.id === t.id ? " selected" : ""}>${esc(x.short)}</option>`).join("")}</optgroup>`).join("")}</select>`;
    const tiles = [["Make the playoffs", whole(t.playoff)], ["Win the division", whole(t.divWin)], ["No. 1 seed and the bye", whole(t.bye)], ["Win the Super Bowl", pct(t.champ)]]
      .map(([l, v]) => `<div class="nf-tile"><span>${l}</span><b>${v}</b></div>`).join("");
    const seeds = `<div class="nf-seeds" role="img" aria-label="Chance of each seed">${t.seeds.slice(1).map((p, i) => `<div><i style="height:${Math.max(2, p * 100 / Math.max(...t.seeds, 0.01)).toFixed(1)}%"></i><b>${p >= 0.005 ? whole(p) : "–"}</b><span>${i + 1}</span></div>`).join("")}<div class="o"><i style="height:${Math.max(2, t.seeds[0] * 100 / Math.max(...t.seeds, 0.01)).toFixed(1)}%"></i><b>${t.seeds[0] >= 0.005 ? whole(t.seeds[0]) : "–"}</b><span>Out</span></div></div>`;
    const bw = (t.byWins || []).slice().reverse();
    const need = bw.filter((r) => r[2] >= 0.5).pop();
    const recs = bw.length ? `<table class="nf-mini"><thead><tr><th>Finishes</th><th>How often</th><th>Makes it</th><th>Wins division</th></tr></thead><tbody>${bw.map(([W, sh, po, dv]) => `<tr${need && need[0] === W ? ' class="need"' : ""}><th>${finalRec(t, W)}</th><td>${whole(sh)}</td><td><i class="nf-pbar"><u style="width:${(po * 100).toFixed(0)}%"></u></i>${whole(po)}</td><td>${whole(dv)}</td></tr>`).join("")}</tbody></table>` : "";
    const left = (t.left || []).map((g) => {
      const o = BY[g.opp], b = board(g.gid), fin = b && b.completed;
      const mine = fin ? (String(b.home.id) === t.id ? Number(b.home.score) : Number(b.away.score)) : null, theirs = fin ? (String(b.home.id) === t.id ? Number(b.away.score) : Number(b.home.score)) : null;
      return `<li style="--c:${col(o.id)[0]}"><span class="wk">Wk ${g.week}</span><span class="when">${g.date && !/T05:00/.test(g.date) ? when(g.date) : "Date TBD"}</span><span class="opp">${g.home ? "vs" : "at"} ${logo(o.id)}<button type="button" class="nf-tl" data-nfteam="${o.id}" title="${esc(o.short)}, ${rec(o)}">${esc(o.short)}</button></span>${fin ? `<b class="${mine > theirs ? "w" : "l"}">${mine > theirs ? "W" : mine < theirs ? "L" : "T"} ${mine}-${theirs}</b>` : `<span class="pw"><i style="width:${(g.p * 100).toFixed(0)}%"></i></span><b>${whole(g.p)}</b>`}</li>`;
    }).join("");
    const path = [["Divisional round", t.divRound], ["Conference title game", t.confGame], ["Super Bowl", t.sbGame], ["Champion", t.champ]].map(([l, v]) => `<div><span>${l}</span><b>${pct(v)}</b><i><u style="width:${(v * 100).toFixed(1)}%"></u></i></div>`).join("");
    const nLeft = (t.left || []).length, wl = Math.round(t.projW - 0.5 * t.t);
    const story = [];
    if (t.clinch && CLINCH[t.clinch]) story.push(CLINCH[t.clinch] + ".");
    if (nLeft) story.push(`We expect ${t.xWinsLeft.toFixed(1)} wins from the ${nLeft} games left, for about ${wl}-${17 - wl - t.t}${t.t ? "-" + t.t : ""}.`);
    if (t.sosRank) story.push(`Their run-in is the ${ord(t.sosRank)} hardest of 32 by our ratings.`);
    if (need && t.playoff > 0.005 && t.playoff < 0.995) story.push(`${finalRec(t, need[0])} is the worst finish that still gets them in more often than not (${whole(need[2])}).`);
    return `<div class="nf-h"><h2>Team breakdown</h2><p>Pick any team for its seed chances, the record it needs, every game it has left and its road to the Super Bowl.</p></div>
      <div class="nf-team" style="--c:${c[0]};--d:${c[1]}">
        <header class="nf-th">${logo(t.id)}<div><h3>${esc(t.name || t.short)}</h3><p>${rec(t)} · ${esc(t.div)}${t.seedNow && t.seedNow <= 7 ? ` · No. ${t.seedNow} seed today` : t.seedNow ? ` · ${ord(t.seedNow)} in the ${t.conf} today` : ""} · rated ${t.rating > 0 ? "+" : ""}${t.rating.toFixed(1)}</p></div>${sel}</header>
        <div class="nf-tiles">${tiles}</div>
        ${story.length ? `<p class="nf-story">${esc(story.join(" "))}</p>` : ""}
        <div class="nf-tgrid">
          <section><h4>Where they'll be seeded</h4>${seeds}<h4>Their road</h4><div class="nf-path">${path}</div></section>
          <section><h4>The record they need</h4>${recs || "<p class=\"nf-muted\">Their season is set.</p>"}</section>
          <section><h4>Games left</h4>${left ? `<ul class="nf-left">${left}</ul>` : "<p class=\"nf-muted\">No games left.</p>"}<button type="button" class="nf-text" data-nflabteam="${t.id}">Put them in the matchup lab</button></section>
        </div>
      </div>`;
  }
  function matchupsHtml() {
    const sb = (C.sbPairs || []).slice(0, 6).map((m) => {
      const fav = m.afcWins >= 0.5 ? m.afc : m.nfc, fp = Math.max(m.afcWins, 1 - m.afcWins);
      return `<li style="--a:${col(m.afc)[0]};--h:${col(m.nfc)[0]}"><span class="t">${logo(m.afc)}<b>${esc(BY[m.afc].abbr)}</b></span><span class="v">vs</span><span class="t">${logo(m.nfc)}<b>${esc(BY[m.nfc].abbr)}</b></span><strong>${pct(m.p)}</strong><em>${esc(BY[fav].short)} ${whole(fp)}</em></li>`;
    }).join("");
    const wc = (c) => (C.wcPairs[c] || []).slice(0, 5).map((m) => `<li style="--a:${col(m.away)[0]};--h:${col(m.home)[0]}"><span class="t">${logo(m.away)}<b>${esc(BY[m.away].abbr)}</b></span><span class="v">at</span><span class="t">${logo(m.home)}<b>${esc(BY[m.home].abbr)}</b></span><strong>${pct(m.p)}</strong></li>`).join("");
    return `<div class="nf-h"><h2>Likeliest matchups</h2><p>The games that come up most often when we play it all out. There are hundreds of possible Super Bowls, so even the likeliest one is a long way from a sure thing.</p></div>
      <div class="nf-mx"><article><h3>Super Bowl LXI</h3><p>How often it happens, and who we'd favor</p><ol class="nf-ml">${sb}</ol></article>${CONFS.map((c) => `<article><h3>${c} Wild Card games</h3><p>Likeliest first-round games</p><ol class="nf-ml">${wc(c)}</ol></article>`).join("")}</div>`;
  }
  function projectedHtml() {
    const conf = (c) => {
      const f = C.field[c];
      const g = (x, y) => { const p = cdf(BY[x].rating - BY[y].rating + C.hfa); return `<div class="nf-node"><div class="nf-nh"><b>Wild Card</b><span>${seedOfNow(y)} at ${seedOfNow(x)}</span></div>${[[x, p], [y, 1 - p]].map(([t, q]) => `<div class="nf-row ro" style="--c:${col(t)[0]};--d:${col(t)[1]};--p:${Math.round(q * 100)}%"><small>${f.indexOf(t) + 1}</small>${logo(t)}<b>${esc(BY[t].abbr)}</b><em>${whole(q)}</em></div>`).join("")}</div>`; };
      return `<div class="nf-proj"><h3>${c}</h3><div class="nf-node bye"><div class="nf-nh"><b>Bye</b><span>No. 1 seed</span></div><div class="nf-row ro on" style="--c:${col(f[0])[0]};--d:${col(f[0])[1]};--p:100%"><small>1</small>${logo(f[0])}<b>${esc(BY[f[0]].abbr)}</b><em>${whole(BY[f[0]].bye)} to hold it</em></div></div>${g(f[1], f[6])}${g(f[2], f[5])}${g(f[3], f[4])}</div>`;
    };
    return `<div class="nf-h"><h2>Projected bracket</h2><p>If the season ended today. The field is set after Week 18 on Jan. 10, and that's when you can make your own bracket here and try to beat ours.</p></div><div class="nf-two">${CONFS.map(conf).join("")}</div>`;
  }
  const seedOfNow = (t) => esc(BY[t].abbr);

  // ---- the bracket phase ---------------------------------------------------------------------
  function nodeHtml(n, b) {
    const T = tree(b), [x, y] = T[n], rd = RD(n), w = x && y && realWinner(rd, x, y), started = x && y && kicked(rd, x, y), lock = !!shared || started || !!w;
    const g = x && y && posted(rd, x, y), bg = g && board(g.gid), live = isLive(bg);
    const info = live ? `<em class="nf-live">${esc(bg.status_detail || "Live")}</em>` : w ? "Final" : g ? `${when(g.date)}, ${time(g.date)}` : rd === "sb" ? "Feb. 14" : "";
    const label = (k) => {
      if (n.endsWith("D1") && k === 1) return "Lowest seed left";
      if (n.endsWith("D2")) return "Wild Card winner";
      if (rd === "conf") return "Divisional winner";
      return k ? "NFC champion" : "AFC champion";
    };
    const row = (t, o, k) => {
      if (!t) return `<div class="nf-row empty"><span>${label(k)}</span></div>`;
      const p = o ? prob(rd, t, o) : null, picked = b[n] === t, s = seedOf[t];
      const sc = bg && (live || w) ? (String(bg.home.id) === t ? bg.home.score : String(bg.away.id) === t ? bg.away.score : null) : null;
      const st = w && picked ? (w === t ? " hit" : " miss") : "";
      return `<button type="button" class="nf-row${picked ? " on" : ""}${w && w !== t ? " lost" : ""}${st}" data-nfpick="${n}:${t}"${lock || !o ? " disabled" : ""} aria-pressed="${picked}" aria-label="${esc(BY[t].short)} wins${p != null && !w ? ", " + whole(p) + " chance" : ""}" style="--c:${col(t)[0]};--d:${col(t)[1]};--p:${p != null ? Math.round(p * 100) : 50}%"><small>${rd === "sb" ? s.conf[0] : s.seed}</small>${logo(t)}<b>${esc(BY[t].abbr)}</b><em>${sc != null ? esc(sc) : st ? "" : p != null ? whole(p) : ""}</em></button>`;
    };
    const wrong = w && b[n] && b[n] !== w && ![x, y].includes(b[n]);
    return `<div class="nf-node r-${rd}"><div class="nf-nh"><b>${rd === "sb" ? "" : n[0] === "A" ? "AFC " : "NFC "}${ROUND[rd]}</b><span>${info}</span></div>${row(x, y, 0)}${row(y, x, 1)}${wrong ? `<small class="nf-wrong">You had ${esc(BY[b[n]].abbr)}</small>` : ""}</div>`;
  }
  function byeHtml(c) {
    const t = C.field[c][0];
    return `<div class="nf-node bye"><div class="nf-nh"><b>Bye</b><span>No. 1 seed</span></div><div class="nf-row ro on" style="--c:${col(t)[0]};--d:${col(t)[1]};--p:100%"><small>1</small>${logo(t)}<b>${esc(BY[t].abbr)}</b><em>Rests</em></div></div>`;
  }
  function champHtml(b) {
    const T = tree({}), real = T.won("SB"), t = real || b.SB;
    if (!t) return `<div class="nf-champ none"><span>Your champion</span><b>Pick the Super Bowl</b></div>`;
    return `<div class="nf-champ" style="--c:${col(t)[0]};--d:${col(t)[1]}"><span>${real ? "Super Bowl champions" : shared ? "Their champion" : "Your champion"}</span>${logo(t)}<b>${esc(BY[t].short)}</b></div>`;
  }
  function bracketHtml() {
    const b = shared || load(), n = (k) => nodeHtml(k, b), wide = window.matchMedia("(min-width: 1180px)").matches;
    const done = ORDER.filter((k) => b[k]).length, p = perfect(b), me = points(b);
    const usPick = {}; const T0 = tree({});
    ORDER.forEach((k) => { const [x, y] = T0[k] || []; const g = x && y && posted(RD(k), x, y); if (g && C.picks && C.picks[g.gid]) usPick[k] = C.picks[g.gid].pick; });
    const us = points(usPick);
    const grid = wide
      ? `<div class="nf-bk"><div class="nf-c c-wc l">${byeHtml("AFC")}${n("A27")}${n("A36")}${n("A45")}</div><div class="nf-c c-div l">${n("AD1")}${n("AD2")}</div><div class="nf-c c-conf l">${n("AC")}</div><div class="nf-c mid">${champHtml(b)}${n("SB")}</div><div class="nf-c c-conf r">${n("NC")}</div><div class="nf-c c-div r">${n("ND1")}${n("ND2")}</div><div class="nf-c c-wc r">${byeHtml("NFC")}${n("N27")}${n("N36")}${n("N45")}</div></div>`
      : `<div class="nf-stack">${["wc", "div", "conf", "sb"].map((r) => `<h3>${ROUND[r]}<small>${PTS[r]} point${PTS[r] === 1 ? "" : "s"} a game</small></h3><div class="nf-sg">${r === "wc" ? byeHtml("AFC") : ""}${ORDER.filter((k) => RD(k) === r).map((k, i) => (r === "wc" && i === 3 ? byeHtml("NFC") : "") + n(k)).join("")}</div>`).join("")}${champHtml(b)}</div>`;
    const any = ORDER.some((k) => { const [x, y] = T0[k] || []; return x && y && realWinner(RD(k), x, y); });
    const stat = [`<div><span>Picked</span><b>${done} of 13</b></div>`,
      any ? `<div><span>${shared ? "Their points" : "Your points"}</span><b>${me.got}</b></div><div><span>Our points</span><b>${us.got}</b></div>` : `<div><span>Points per game, by round</span><b>1, 2, 4, 8</b></div>`,
      p ? `<div><span>Every pick hits</span><b>1 in ${Math.round(1 / p) >= 1000 ? (Math.round(1 / p / 100) * 100).toLocaleString("en-US") : Math.max(1, Math.round(1 / p))}</b></div>` : ""].join("");
    return `<div class="nf-h"><h2>${shared ? "A shared bracket" : "Make your bracket"}</h2><p>${shared ? "Someone sent you this one. Yours is safe." : "Tap a team to send it through. The NFL reseeds after the Wild Card round, so the No. 1 seed always gets the lowest seed left. You can change any pick until that game kicks off. Saved on this device."}</p></div>
      <div class="nf-tools">${stat}<div class="nf-btns">${shared
        ? `<button type="button" class="nf-btn gold" data-nfdo="mine">Back to my bracket</button>`
        : `<button type="button" class="nf-btn gold" data-nfdo="copy"${done ? "" : " disabled"}>Share my bracket</button><button type="button" class="nf-btn" data-nfdo="fill">Use our picks</button><button type="button" class="nf-btn" data-nfdo="clear"${done ? "" : " disabled"}>Clear</button>`}</div></div>
      ${grid}<p class="nf-note" role="status">${esc(note)}</p>`;
  }
  function picksHtml() {
    const list = (C.games || []).slice().sort((a, b) => Number(a.final) - Number(b.final) || Date.parse(a.date) - Date.parse(b.date));
    if (!list.length) return `<div class="nf-h"><h2>Our picks</h2><p>Our winners show up here as soon as the Wild Card games are on the schedule.</p></div>`;
    const fin = list.filter((g) => C.picks[g.gid] && C.picks[g.gid].result), w = fin.filter((g) => C.picks[g.gid].result === "HIT").length;
    const cards = list.map((g) => {
      const h = g.home, a = g.away, b = board(g.gid), live = isLive(b), r = realWinner(g.round, h, a), ph = g.p[h];
      const saved = C.picks[g.gid], pick = saved ? saved.pick : ph >= 0.5 ? h : a, p = saved ? saved.p : Math.max(ph, 1 - ph);
      let side = null;
      try { if (b && typeof everySideFor === "function") side = everySideFor(b); } catch (e) {}
      const o = b && b.odds, fav = o && o.home_spread != null ? (o.home_spread <= 0 ? h : a) : null;
      return `<article class="nf-card" style="--a:${col(a)[0]};--ad:${col(a)[1]};--h:${col(h)[0]};--hd:${col(h)[1]}">
        <div class="nf-face"><div class="nf-side">${logo(a)}<b>${esc(BY[a].short)}</b><span>No. ${seedOf[a].seed} ${seedOf[a].conf}, ${rec(BY[a])}</span></div>
          <div class="nf-vs">${r || live ? `<strong>${esc(b ? b.away.score : g.score[a])} <i>–</i> ${esc(b ? b.home.score : g.score[h])}</strong><span>${r ? "Final" : esc(b.status_detail || "Live")}</span>` : `<strong>${g.round === "sb" ? "vs" : "at"}</strong><span>${when(g.date)}</span><span>${time(g.date)}${g.tv ? ", " + esc(g.tv) : ""}</span>`}</div>
          <div class="nf-side">${logo(h)}<b>${esc(BY[h].short)}</b><span>No. ${seedOf[h].seed} ${seedOf[h].conf}, ${rec(BY[h])}</span></div></div>
        <div class="nf-split" role="img" aria-label="${esc(BY[a].short)} ${whole(1 - ph)}, ${esc(BY[h].short)} ${whole(ph)}"><i style="width:${((1 - ph) * 100).toFixed(1)}%"></i><u></u><b>${whole(1 - ph)}</b><b>${whole(ph)}</b></div>
        <div class="nf-body">
          ${!saved && (r || live || g.state !== "pre") ? `<div class="nf-verdict"><span>${ROUND[g.round]}</span><em>No winner was saved before kickoff, so this one doesn't count.</em></div>` : `<div class="nf-verdict"><span>${ROUND[g.round]} · our winner</span><strong style="color:color-mix(in srgb, ${col(pick)[0]} 62%, #fff)">${esc(BY[pick].short)}</strong>${r ? `<em class="${r === pick ? "hit" : "miss"}">${r === pick ? "Hit" : "Miss"}</em>` : `<em>${whole(p)} to win</em>`}</div>`}
          <dl>${o && o.home_spread != null ? `<div><dt>Line</dt><dd>${esc(BY[fav].abbr)} ${o.home_spread === 0 ? "pick'em" : "−" + Math.abs(o.home_spread)}${o.total != null ? ", total " + o.total : ""}</dd></div>` : `<div><dt>Line</dt><dd>Not posted yet</dd></div>`}
            ${side ? `<div><dt>Side we lean</dt><dd>${esc(side.label)}${side.result ? ` <em class="${side.result === "HIT" ? "hit" : side.result === "MISS" ? "miss" : ""}">${side.result === "HIT" ? "Hit" : side.result === "MISS" ? "Miss" : "Push"}</em>` : ""}</dd></div>` : ""}</dl>
          ${b ? `<button type="button" class="nf-text" data-nfgame="${b.id}">Everything on this game</button>` : ""}
        </div></article>`;
    }).join("");
    return `<div class="nf-h"><h2>Our picks</h2><p>${fin.length ? `Playoff winners <b>${w}-${fin.length - w}</b>. ` : ""}Winners come from the same NFL model as the weekly board: our ratings with injuries, rest and weather. A winner is final at kickoff.</p></div><div class="nf-cards">${cards}</div>`;
  }

  // ---- odds and the lab ----------------------------------------------------------------------
  function spark(t) {
    const H = (C.history || []).map((h) => h.t[t] || 0);
    if (H.length < 2) return "";
    const d = H[H.length - 1] - H[H.length - 2];
    return Math.abs(d) >= 0.005 ? `<i class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d * 100).toFixed(1)}</i>` : "";
  }
  function oddsHtml() {
    let rows;
    if (race()) rows = C.teams.filter((t) => t.champ >= 0.0005 || t.playoff >= 0.05).sort((a, b) => b.champ - a.champ).map((t) => ({ t, a: t.playoff, b: t.divRound, c: t.confGame, d: t.sbGame, e: t.champ, out: false }));
    else { const o = bracketOdds(), T = tree({}); rows = CONFS.flatMap((c) => C.field[c]).map((id) => ({ t: BY[id], a: (o[id] || {}).div || 0, b: (o[id] || {}).conf || 0, c: (o[id] || {}).sb || 0, e: (o[id] || {}).champ || 0, out: out(id, T) })).sort((x, y) => y.e - x.e); }
    const max = Math.max(...rows.map((r) => r.e), 0.01), started = !race() && (C.games || []).some((g) => g.state !== "pre");
    const head = race() ? ["Playoffs", "Divisional", "Title game", "Super Bowl"] : ["Divisional", "Title game", "Super Bowl"];
    return `<div class="nf-h"><h2>Super Bowl odds</h2><p>Each team's chance to get that far${race() ? ", from every run of the season and the playoffs" : ", counting every way the bracket can go"}. The fair price is what our chance is worth, so a bigger price than that is a good one. ESPN's model is there to check us against.</p></div>
      <div class="nf-tw"><table class="nf-t"><thead><tr><th>Team</th>${head.map((h) => `<th>${h}</th>`).join("")}<th class="wide">Champion</th><th>Fair price</th><th>Best price</th><th>ESPN's model</th></tr></thead><tbody>${rows.map((x) => `<tr class="${x.out ? "out" : ""}" style="--c:${col(x.t.id)[0]}"><th scope="row">${!race() ? `<small>${seedOf[x.t.id].seed}</small>` : ""}${logo(x.t.id)}<span><b>${esc(x.t.short)}</b><em>${esc(x.t.conf)}, ${rec(x.t)}</em></span></th>${x.out ? `<td colspan="${head.length + 4}">Eliminated</td>` : `${(race() ? [x.a, x.b, x.c, x.d] : [x.a, x.b, x.c]).map((v) => `<td>${pct(v)}</td>`).join("")}<td class="wide"><div class="nf-meter"><u style="width:${(x.e * 100 / max).toFixed(1)}%"></u></div><b>${pct(x.e)}</b>${spark(x.t.id)}</td><td>${fair(x.e)}</td><td>${x.t.futures && !started ? `${pbAm(x.t.futures.price)} <em>${esc(x.t.futures.book)}</em>` : "–"}</td><td>${x.t.espn && x.t.espn.title != null ? pct(x.t.espn.title / 100) : "–"}</td>`}</tr>`).join("")}</tbody></table></div>`;
  }
  function labHtml() {
    if (!lab) { const s = [...C.teams].sort((a, b) => b.champ - a.champ); lab = s[0].conf === s[1].conf ? [s[0].id, s.find((t) => t.conf !== s[0].conf).id] : [s[0].id, s[1].id]; }
    const [x, y] = lab, X = BY[x], Y = BY[y];
    const sel = (i) => `<select data-nflab="${i}" aria-label="Team ${i + 1}">${CONFS.map((c) => `<optgroup label="${c}">${C.teams.filter((t) => t.conf === c).sort((a, b) => a.short.localeCompare(b.short)).map((t) => `<option value="${t.id}"${lab[i] === t.id ? " selected" : ""}${lab[1 - i] === t.id ? " disabled" : ""}>${esc(t.short)}</option>`).join("")}</optgroup>`).join("")}</select>`;
    const hx = labAt === "a" ? C.hfa : labAt === "b" ? -C.hfa : 0, m = X.rating - Y.rating + hx, p = cdf(m), half = Math.round(Math.abs(m) * 2) / 2, fav = m >= 0 ? X : Y;
    const where = [["n", "Neutral field"], ["a", `At ${X.short}`], ["b", `At ${Y.short}`]].map(([k, l]) => `<button type="button" data-nfat="${k}" aria-pressed="${labAt === k}">${esc(l)}</button>`).join("");
    const R = [["Record", (t) => rec(t), null], ["Rating (points better than average)", (t) => (t.rating > 0 ? "+" : "") + t.rating.toFixed(1), (t) => t.rating],
      ["Chance to make the playoffs", (t) => whole(t.playoff), (t) => t.playoff], ["Chance to win the Super Bowl", (t) => pct(t.champ), (t) => t.champ]];
    const rows = R.map(([l, f, v]) => { const w = v ? (v(X) > v(Y) ? 1 : v(Y) > v(X) ? 2 : 0) : 0; return `<tr><td class="${w === 1 ? "w" : ""}">${esc(f(X))}</td><th scope="row">${l}</th><td class="${w === 2 ? "w" : ""}">${esc(f(Y))}</td></tr>`; }).join("");
    return `<div class="nf-h"><h2>Matchup lab</h2><p>Put any two teams on the field and see who we'd favor. Our ratings, the same ones behind every number on this page.</p></div>
      <div class="nf-lab" style="--a:${col(x)[0]};--ad:${col(x)[1]};--h:${col(y)[0]};--hd:${col(y)[1]}">
        <div class="nf-face big"><div class="nf-side">${logo(x)}${sel(0)}<strong>${whole(p)}</strong></div><div class="nf-vs"><span>${half ? esc(fav.abbr) + " −" + half : "Pick'em"}</span><div class="nf-at">${where}</div></div><div class="nf-side">${logo(y)}${sel(1)}<strong>${whole(1 - p)}</strong></div></div>
        <div class="nf-split"><i style="width:${(p * 100).toFixed(1)}%;background:color-mix(in srgb, var(--a) 78%, #000)"></i><u style="background:color-mix(in srgb, var(--h) 78%, #000)"></u></div>
        <table class="nf-tape"><tbody>${rows}</tbody></table></div>`;
  }

  // ---- draw ----------------------------------------------------------------------------------
  function parts() { return race() ? { race: raceHtml, picture: pictureHtml, divs: divsHtml, team: teamHtml, matter: matterHtml, matchups: matchupsHtml, bracket: projectedHtml, odds: oddsHtml, lab: labHtml } : { bracket: bracketHtml, picks: picksHtml, odds: oddsHtml, lab: labHtml }; }
  function draw(which) {
    const P = parts(), ids = which ? [which] : Object.keys(P);
    ids.forEach((k) => {
      const el = $id("nf-" + k);
      if (!el || !P[k]) return;
      const act = document.activeElement, key = act && el.contains(act) && ["nfpick", "nfdo", "nflab", "nfwhat", "nfat"].map((d) => act.dataset[d] != null ? `[data-${d}="${act.dataset[d]}"]` : "").find(Boolean);
      const html = P[k]();
      if (el.__html !== html) { el.innerHTML = el.__html = html; if (key) { const f = el.querySelector(key); if (f) f.focus({ preventScroll: true }); } }
    });
  }
  function clock() {
    const el = $id("nfClock");
    if (!el || view !== "nflp") return;
    const s = Math.max(0, Math.floor((Number(el.dataset.to) - Date.now()) / 1000));
    const v = [[Math.floor(s / 86400), "days"], [Math.floor(s / 3600) % 24, "hrs"], [Math.floor(s / 60) % 60, "min"], [s % 60, "sec"]];
    el.innerHTML = v.map(([n, l]) => `<span><b>${String(n).padStart(2, "0")}</b>${l}</span>`).join("");
    if (!s && !el.__z) { el.__z = 1; setTimeout(render, 1500); }
  }
  function render() {
    const root = $id("nflpSection");
    if (!root || !C) return;
    if (window.__nflpLink && !race()) { shared = decode(window.__nflpLink); root.__want = "bracket"; }
    window.__nflpLink = null;
    const ids = Object.keys(parts());
    if (root.__phase !== C.phase) {
      root.__phase = C.phase;
      root.innerHTML = `<div class="nf"><div id="nf-hero"></div>${ids.map((k) => `<section id="nf-${k}"></section>`).join("")}<p class="nf-foot" id="nf-foot"></p></div>`;
      if (!root.__bound) { root.__bound = true; bind(root); }
    }
    const hero = $id("nf-hero"), hh = heroHtml();
    if (hero.__html !== hh) hero.innerHTML = hero.__html = hh;
    if (!entered) { entered = true; root.firstElementChild.classList.add("enter"); setTimeout(() => root.firstElementChild && root.firstElementChild.classList.remove("enter"), 1600); }
    draw();
    $id("nf-foot").textContent = `Odds updated ${when(C.updated)}, ${time(C.updated)}. For information and entertainment. No pick is a sure thing.`;
    clock();
    if (!tick) tick = setInterval(clock, 1000);
    if (root.__want) { const t = $id("nf-" + root.__want); root.__want = null; if (t) setTimeout(() => t.scrollIntoView({ block: "start" }), 60); }
  }
  function redrawWhatIf(key) {
    $id("nfSky").innerHTML = skyHtml();
    if (race()) { draw("race"); draw("matter"); } else draw("odds");
    const f = document.querySelector(`#nflpSection [data-nfwhat="${key}"]`); if (f) f.focus({ preventScroll: true });
  }
  function bind(root) {
    root.addEventListener("click", (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`);
      let b;
      if ((b = q("nfpick"))) { const [n, t] = b.dataset.nfpick.split(":"); choose(n, t); return; }
      if ((b = q("nfwhat"))) {
        const v = b.dataset.nfwhat;
        if (v === "clear") whatIf = {};
        else if (race()) { const [k, s] = v.split(":").map(Number); if (whatIf[k] === s) delete whatIf[k]; else whatIf[k] = s; }
        else { const [k, t] = v.split("|"); if (whatIf[k] === t) delete whatIf[k]; else whatIf[k] = t; }
        redrawWhatIf(v);
        return;
      }
      if ((b = q("nfmore"))) { allGames = !allGames; draw("matter"); return; }
      if ((b = q("nfteam"))) { pickTeam = b.dataset.nfteam; draw("team"); const t = $id("nf-team"); if (t) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
      if ((b = q("nflabteam"))) { lab = [b.dataset.nflabteam, lab && lab[0] !== b.dataset.nflabteam ? lab[0] : lab ? lab[1] : C.teams[0].id]; draw("lab"); $id("nf-lab").scrollIntoView({ block: "start" }); return; }
      if ((b = q("nfat"))) { labAt = b.dataset.nfat; draw("lab"); return; }
      if ((b = q("nfjump"))) { const t = $id("nf-" + b.dataset.nfjump); if (t) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
      if ((b = q("nfgame"))) { openGame(b.dataset.nfgame, { push: true }); return; }
      if ((b = q("nfexit"))) { e.preventDefault(); goView("nfl", { push: true }); return; }
      if ((b = q("nfdo"))) {
        const d = b.dataset.nfdo;
        if (d === "fill") fill();
        else if (d === "clear") { load(); const T = tree(mine); ORDER.forEach((n) => { const [x, y] = T[n] || []; if (!(x && y && kicked(RD(n), x, y))) delete mine[n]; }); clean(mine); note = ""; save(); draw("bracket"); }
        else if (d === "mine") { shared = null; note = ""; draw("bracket"); }
        else if (d === "copy") {
          const url = location.origin + "/#nflp?b=" + encode(load()), c = mine.SB ? BY[mine.SB].short : null;
          const text = c ? `My NFL playoff bracket: ${c} wins the Super Bowl. Make yours:` : "My NFL playoff bracket. Make yours:";
          const done = (m) => { note = m; draw("bracket"); };
          if (navigator.share && matchMedia("(pointer: coarse)").matches) navigator.share({ title: "My NFL playoff bracket", text, url }).catch(() => {});
          else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => done("Link copied. Anyone who opens it sees your bracket."), () => done("Copy this link: " + url));
          else done("Copy this link: " + url);
        }
      }
    });
    root.addEventListener("change", (e) => {
      const tp = e.target.closest("[data-nfpickteam]");
      if (tp) { pickTeam = tp.value; draw("team"); return; }
      const s = e.target.closest("[data-nflab]");
      if (s) { lab[Number(s.dataset.nflab)] = s.value; draw("lab"); }
    });
    matchMedia("(min-width: 1180px)").addEventListener("change", () => { if (!race()) draw("bracket"); });
  }

  const CSS = `
body[data-view="nflp"] { background: #04070e; }
body[data-view="nflp"] .appbar { background: rgba(4,7,14,.92); }
body[data-view="nflp"] .mainnav { background: #060a14; }
@media (min-width: 980px) { body[data-view="nflp"] .app { width: min(1520px, 100%); margin-inline: 0 auto; } }
.nf { --g: #f2b840; --red: #e2364a; --hair: rgba(255,255,255,.1); color: var(--ink); }
.nf h1, .nf h2, .nf h3, .nf h4 { font-family: var(--display); font-weight: 900; margin: 0; text-wrap: balance; }
.nf p { margin: 0; text-wrap: pretty; }
.nf button { font-family: var(--body); }
.nf button:focus-visible, .nf a:focus-visible, .nf select:focus-visible { outline: 2px solid var(--g); outline-offset: 2px; }
.nf section { padding-top: 60px; scroll-margin-top: 40px; }
.nf-hero { position: relative; isolation: isolate; border-radius: 20px; overflow: hidden; padding: clamp(20px, 3vw, 40px) clamp(16px, 3vw, 40px) 18px;
  background: radial-gradient(55% 70% at 10% 0%, rgba(226,54,74,.26), transparent 70%), radial-gradient(55% 70% at 92% 0%, rgba(47,107,234,.26), transparent 70%), linear-gradient(180deg, #121a2d, #070b15 70%); }
.nf-hero::before { content: ""; position: absolute; z-index: -1; left: -20%; right: -20%; bottom: 0; height: 46%; transform: perspective(420px) rotateX(52deg); transform-origin: 50% 100%;
  background: repeating-linear-gradient(90deg, rgba(255,255,255,.13) 0 2px, transparent 2px 10%), linear-gradient(180deg, transparent, rgba(36,110,66,.5)); -webkit-mask: linear-gradient(180deg, transparent, #000 60%); mask: linear-gradient(180deg, transparent, #000 60%); }
.nf-hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px 40px; flex-wrap: wrap; }
.nf-kicker { display: block; font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--g); margin-bottom: 8px; }
.nf-hero h1 { font-size: clamp(42px, 6.6vw, 96px); line-height: .88; color: #fff3d6; text-transform: uppercase; }
.nf-hero-top p { margin-top: 14px; font-size: clamp(16px, 1.4vw, 19px); line-height: 1.5; max-width: 56ch; color: var(--ink-soft); }
.nf-hero-top p b { color: var(--g); }
.nf-next { border: 0; background: rgba(0,0,0,.42); border-radius: 14px; padding: 14px 18px; text-align: left; color: var(--ink); }
.nf-next > span { display: block; font-size: 14px; font-weight: 600; color: var(--ink-soft); margin-bottom: 6px; }
.nf-next > b { font: 900 34px/1 var(--display); color: #fff3d6; }
.nf-next.live { cursor: pointer; box-shadow: inset 0 0 0 2px var(--rose); }
.nf-clock { display: flex; gap: 16px; min-height: 58px; }
.nf-clock span { font-size: 12px; font-weight: 600; color: var(--muted); min-width: 40px; }
.nf-clock b { display: block; font: 900 44px/.95 var(--display); color: var(--g); font-variant-numeric: tabular-nums; }
.nf-sky { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: clamp(4px, .7vw, 12px); height: clamp(280px, 30vw, 420px); margin-top: 4px; }
.nf-col { display: flex; flex-direction: column; min-width: 0; }
.nf-tower { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; min-height: 0; padding-top: 108px; position: relative; }
.nf-bar { flex: none; height: var(--h); min-height: 5px; border-radius: 6px 6px 0 0; background: linear-gradient(180deg, var(--c), color-mix(in srgb, var(--c) 38%, #070b14)); box-shadow: 0 0 46px -10px var(--c); transition: height .7s cubic-bezier(.2,.8,.2,1); }
.nf-cap { flex: none; display: grid; justify-items: center; gap: 2px; padding-bottom: 7px; position: relative; margin-top: -108px; }
.nf-cap img { width: clamp(24px, 3.6vw, 54px); aspect-ratio: 1; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,.7)); }
.nf-cap b { font: 900 clamp(16px, 2vw, 30px)/1 var(--display); font-variant-numeric: tabular-nums; }
.nf-cap i, .nf-t i { font: 700 12px var(--body); font-style: normal; } .nf .up { color: #58dd97; } .nf .dn { color: #ff8f84; }
.nf-col > span { border-top: 3px solid var(--c); padding: 6px 0 0; text-align: center; font-size: clamp(11px, 1vw, 14px); font-weight: 700; white-space: nowrap; }
.nf-col > span small { color: var(--muted); font-size: .85em; }
.nf-col.out { opacity: .38; filter: grayscale(1); }
.nf.enter .nf-bar { animation: nfRise .9s cubic-bezier(.16,.9,.25,1) both; } .nf.enter .nf-cap { animation: nfIn .5s .45s both; }
@keyframes nfRise { from { height: 5px; } } @keyframes nfIn { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .nf.enter .nf-bar, .nf.enter .nf-cap { animation: none; } .nf-bar { transition: none; } }
.nf-what { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-top: 18px; font-size: 14px; }
.nf-warn { flex-basis: 100%; color: var(--muted); }
.nf-wi { display: inline-flex; border-radius: 10px; overflow: hidden; background: rgba(0,0,0,.5); }
.nf-wi button { display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 4px 11px; border: 0; background: none; color: var(--ink-soft); font-weight: 700; cursor: pointer; }
.nf-wi button + button { border-left: 1px solid var(--hair); } .nf-wi img { width: 20px; height: 20px; object-fit: contain; }
.nf-wi button:hover { background: rgba(255,255,255,.07); } .nf-wi button[aria-pressed="true"] { background: color-mix(in srgb, var(--c) 68%, #000); color: #fff; }
.nf-jump { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
.nf-jump button, .nf-jump a, .nf-btn { min-height: 44px; display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 10px; border: 0; background: rgba(255,255,255,.1); color: var(--ink); font: 700 15px var(--body); cursor: pointer; text-decoration: none; }
.nf-jump button:hover, .nf-jump a:hover, .nf-btn:hover { background: rgba(255,255,255,.17); }
.nf-jump button:first-child, .nf-btn.gold { background: var(--g); color: #241602; } .nf-jump button:first-child:hover, .nf-btn.gold:hover { background: #ffd071; }
.nf-jump a { margin-left: auto; background: none; color: var(--muted); } .nf-btn[disabled] { opacity: .4; cursor: default; }
.nf-btn.nf-sm { min-height: 40px; padding: 6px 12px; font-size: 14px; } .nf-btn[aria-pressed="true"] { background: var(--g); color: #241602; }
.nf-text { border: 0; background: none; padding: 8px 0; min-height: 40px; color: var(--g); font-weight: 700; font-size: 14.5px; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(242,184,64,.4); }
.nf-h { margin-bottom: 18px; } .nf-h h2 { font-size: clamp(34px, 4vw, 54px); line-height: 1; color: #fff3d6; } .nf-h p { margin-top: 8px; color: var(--ink-soft); max-width: 76ch; line-height: 1.55; }
.nf-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 560px), 1fr)); gap: 24px; }
.nf-tw { overflow-x: auto; } .nf-t { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; min-width: 640px; }
.nf-t caption { text-align: left; font: 900 28px var(--display); color: #fff3d6; padding: 0 0 6px; }
.nf-t thead th { text-align: left; font-size: 13px; font-weight: 600; color: var(--muted); padding: 6px 10px; white-space: nowrap; } .nf-t tbody tr { border-top: 1px solid var(--hair); } .nf-t tbody th, .nf-t td { padding: 8px 10px; text-align: left; font-weight: 600; white-space: nowrap; }
.nf-t tbody th { display: flex; align-items: center; gap: 10px; box-shadow: inset 3px 0 0 var(--c); } .nf-t th small { width: 18px; color: var(--muted); text-align: right; } .nf-t th img { width: 32px; height: 32px; object-fit: contain; } .nf-t th span b { display: flex; align-items: center; gap: 6px; font: 800 19px/1.05 var(--display); } .nf-t em { font-style: normal; font-size: 12.5px; color: var(--muted); font-weight: 500; }
.nf-t td.wide { width: 30%; } .nf-t td.wide b, .nf-race td.big b { font: 900 21px var(--display); margin-right: 6px; } .nf-meter { display: inline-block; vertical-align: middle; width: calc(100% - 112px); min-width: 40px; height: 12px; margin-right: 10px; } .nf-meter u { display: block; height: 100%; min-width: 2px; border-radius: 3px; background: var(--c); } .nf-t tr.out { opacity: .45; }
.nf-race { min-width: 540px; } .nf-race .nf-meter { width: calc(100% - 78px); } .nf-race td.sd { width: 34px; font: 900 20px var(--display); color: var(--g); text-align: center; } .nf-race td.big { width: 30%; } .nf-race tr.cut { border-bottom: 2px dashed rgba(242,184,64,.55); }
.nf-cl { font: 800 10.5px/1 var(--body) !important; letter-spacing: .04em; text-transform: uppercase; padding: 3px 5px; border-radius: 4px; background: rgba(88,221,151,.18); color: #7cf0b2 !important; } .nf-cl.c-e { background: rgba(255,143,132,.16); color: #ffb1a8 !important; } .nf-cl.c-y, .nf-cl.c-z, .nf-cl.c-s { background: rgba(242,184,64,.2); color: var(--g) !important; }
.nf-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 32px; margin-bottom: 22px; }
.nf-tools > div > span { display: block; font-size: 13px; color: var(--muted); font-weight: 600; } .nf-tools > div > b { font: 900 25px/1.1 var(--display); font-variant-numeric: tabular-nums; }
.nf-btns { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.nf-note { min-height: 24px; margin-top: 12px !important; color: var(--g); font-weight: 600; overflow-wrap: anywhere; }
.nf-bk { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.2fr) repeat(3, minmax(0, 1fr)); min-height: 600px; column-gap: 22px; }
.nf-c { display: flex; flex-direction: column; justify-content: space-around; gap: 14px; position: relative; }
.nf-c.mid { justify-content: center; } .nf-c.mid .nf-champ { margin-bottom: 18px; }
.nf-c.l .nf-node, .nf-c.r .nf-node { position: relative; }
.nf-c.c-wc.l .nf-node:not(.bye)::after, .nf-c.c-div.l .nf-node::after, .nf-c.c-conf.l .nf-node::after { content: ""; position: absolute; left: 100%; top: calc(50% + 10px); width: 22px; border-top: 2px solid rgba(242,184,64,.38); }
.nf-c.c-wc.r .nf-node:not(.bye)::after, .nf-c.c-div.r .nf-node::after, .nf-c.c-conf.r .nf-node::after { content: ""; position: absolute; right: 100%; top: calc(50% + 10px); width: 22px; border-top: 2px solid rgba(242,184,64,.38); }
.nf-nh { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 8px; min-height: 20px; font-size: 12px; color: var(--muted); padding: 0 2px 4px; } .nf-nh b { color: var(--g); font-weight: 700; }
.nf-live { color: var(--rose); font-style: normal; font-weight: 700; }
.nf-row { position: relative; display: flex; align-items: center; gap: 7px; width: 100%; height: 46px; padding: 0 10px; border: 0; background: linear-gradient(90deg, color-mix(in srgb, var(--c) 30%, #0e1524) var(--p), #0e1524 var(--p)); color: var(--ink); cursor: pointer; text-align: left; overflow: hidden; }
.nf-nh + .nf-row { border-radius: 10px 10px 0 0; margin-bottom: 2px; } .nf-row + .nf-row { border-radius: 0 0 10px 10px; } .nf-node.bye .nf-row { border-radius: 10px; }
.nf-row small { width: 15px; text-align: center; font-size: 12px; font-weight: 700; color: rgba(233,237,243,.7); } .nf-row img { width: 27px; height: 27px; object-fit: contain; flex: none; } .nf-row b { font: 800 19px var(--display); letter-spacing: .01em; } .nf-row em { margin-left: auto; font-style: normal; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; color: rgba(233,237,243,.85); }
.nf-row.ro { cursor: default; }
.nf-row:not(:disabled):not(.ro):not(.empty):hover { filter: brightness(1.35); } .nf-row:disabled { cursor: default; }
.nf-row.on { background: linear-gradient(100deg, color-mix(in srgb, var(--c) 72%, #000), color-mix(in srgb, var(--c) 46%, #000)); color: #fff; box-shadow: inset 4px 0 0 var(--g); } .nf-row.on em, .nf-row.on small { color: #fff; }
.nf-row.lost { opacity: .5; } .nf-row.lost b { text-decoration: line-through; } .nf-row.hit em::after { content: " ✓"; color: #7cf0b2; } .nf-row.miss em::after { content: " ✕"; color: #ffb1a8; }
.nf-row.empty { background: #0b111d; cursor: default; color: var(--faint); font-size: 13px; } .nf-wrong { display: block; padding-top: 4px; color: #ff9b8f; font-size: 12px; }
.nf-champ { display: grid; justify-items: center; gap: 4px; text-align: center; background: radial-gradient(closest-side, color-mix(in srgb, var(--c) 50%, transparent), transparent); padding: 6px 0 10px; }
.nf-champ span { font-size: 13px; font-weight: 600; color: var(--ink-soft); } .nf-champ img { width: 112px; height: 112px; object-fit: contain; filter: drop-shadow(0 10px 24px rgba(0,0,0,.7)); } .nf-champ b { font: 900 34px/1 var(--display); color: #fff3d6; text-transform: uppercase; } .nf-champ.none { background: none; } .nf-champ.none b { font-size: 24px; color: var(--faint); text-transform: none; }
.nf-stack h3 { font-size: 25px; margin: 22px 0 10px; display: flex; justify-content: space-between; align-items: baseline; } .nf-stack h3 small { font: 600 13px var(--body); color: var(--muted); } .nf-sg { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 14px; } .nf-stack .nf-row { height: 50px; } .nf-stack .nf-champ { margin-top: 24px; }
.nf-proj { display: grid; gap: 14px; align-content: start; } .nf-proj h3 { font-size: 28px; color: #fff3d6; }
.nf-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr)); gap: 20px; }
.nf-card, .nf-lab { border-radius: 16px; overflow: hidden; background: #0e1524; display: flex; flex-direction: column; }
.nf-face { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; padding: 22px 14px 18px; background: radial-gradient(70% 110% at 0% 20%, color-mix(in srgb, var(--a) 62%, transparent), transparent 75%), radial-gradient(70% 110% at 100% 20%, color-mix(in srgb, var(--h) 62%, transparent), transparent 75%), linear-gradient(90deg, var(--ad), #0a0f1a 48% 52%, var(--hd)); }
.nf-side { display: grid; justify-items: center; text-align: center; gap: 3px; min-width: 0; } .nf-side img { width: clamp(64px, 18vw, 92px); height: clamp(64px, 18vw, 92px); object-fit: contain; filter: drop-shadow(0 8px 16px rgba(0,0,0,.6)); } .nf-side b { font: 900 26px/1 var(--display); color: #fff; margin-top: 6px; } .nf-side span { font-size: 13px; color: rgba(255,255,255,.82); }
.nf-vs { display: grid; justify-items: center; gap: 2px; padding: 0 6px; text-align: center; } .nf-vs strong { font: 900 30px/1 var(--display); color: #fff3d6; white-space: nowrap; font-variant-numeric: tabular-nums; } .nf-vs i { font-style: normal; opacity: .6; } .nf-vs > span { font-size: 13px; font-weight: 600; color: rgba(255,255,255,.88); white-space: nowrap; }
.nf-split { position: relative; display: flex; gap: 3px; height: 32px; background: #0e1524; } .nf-split i { background: color-mix(in srgb, var(--a) 78%, #000); } .nf-split u { flex: 1; background: color-mix(in srgb, var(--h) 78%, #000); } .nf-split b { position: absolute; top: 5px; left: 12px; font: 900 20px/1.1 var(--display); color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.8); } .nf-split b + b { left: auto; right: 12px; }
.nf-body { padding: 18px 18px 10px; display: flex; flex-direction: column; flex: 1; }
.nf-verdict { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; } .nf-verdict span { flex-basis: 100%; font-size: 13px; font-weight: 600; color: var(--muted); } .nf-verdict strong { font: 900 40px/1 var(--display); text-transform: uppercase; } .nf-verdict em { font-style: normal; font-weight: 700; color: var(--ink-soft); } .nf em.hit { color: #58dd97; font-style: normal; } .nf em.miss { color: #ff8f84; font-style: normal; }
.nf-body h4 { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--hair); font: 700 13px var(--body); color: var(--muted); }
.nf-swing { list-style: none; margin: 8px 0 10px; padding: 0; display: grid; gap: 8px; } .nf-swing li { display: flex; align-items: center; gap: 10px; font-size: 14.5px; line-height: 1.4; color: var(--ink-soft); } .nf-swing img { width: 26px; height: 26px; object-fit: contain; flex: none; } .nf-swing b { color: var(--ink); } .nf-swing i { margin-left: auto; font: 900 18px var(--display); font-style: normal; color: var(--g); white-space: nowrap; }
.nf-card-btns { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: auto; padding-top: 6px; } .nf-card-btns .nf-text { margin-left: auto; }
.nf-body dl { display: flex; flex-wrap: wrap; gap: 10px 26px; margin: 16px 0 8px; } .nf-body dt { font-size: 12.5px; color: var(--muted); font-weight: 600; } .nf-body dd { margin: 1px 0 0; font-weight: 700; font-size: 15px; } .nf-body > .nf-text { align-self: flex-start; margin-top: auto; }
.nf-lab { max-width: 860px; } .nf-face.big { padding-block: 28px; } .nf-lab select { width: min(100%, 210px); min-height: 44px; margin-top: 8px; padding: 6px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,.25); background: rgba(0,0,0,.6); color: #fff; font: 700 16px var(--body); } .nf-lab .nf-side strong { font: 900 60px/1 var(--display); color: #fff3d6; margin-top: 8px; }
.nf-vs .nf-at { display: grid; gap: 4px; margin-top: 8px; } .nf-at button { min-height: 34px; padding: 4px 10px; border-radius: 8px; border: 0; background: rgba(0,0,0,.45); color: var(--ink-soft); font: 700 13px var(--body); cursor: pointer; } .nf-at button[aria-pressed="true"] { background: var(--g); color: #241602; }
.nf-tape { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; } .nf-tape th { font-weight: 600; font-size: 14px; color: var(--ink-soft); padding: 10px 4px; } .nf-tape td { width: 27%; text-align: center; font: 800 20px var(--display); color: var(--muted); } .nf-tape td.w { color: var(--g); } .nf-tape tr + tr { border-top: 1px solid var(--hair); }
.nf-tl { border: 0; background: none; padding: 0; color: inherit; font: inherit; cursor: pointer; text-align: left; display: inline-flex; align-items: center; gap: 8px; }
.nf-tl:hover { color: var(--g); text-decoration: underline; text-underline-offset: 3px; }
.nf-grid { width: 100%; border-collapse: separate; border-spacing: 3px; font-variant-numeric: tabular-nums; min-width: 520px; }
.nf-grid caption { text-align: left; font: 900 28px var(--display); color: #fff3d6; padding: 0 0 6px; }
.nf-grid thead th { font-size: 13px; font-weight: 700; color: var(--muted); padding: 4px; } .nf-grid thead th:first-child { text-align: left; }
.nf-grid tbody th { text-align: left; padding: 4px 8px 4px 0; white-space: nowrap; } .nf-grid tbody th img { width: 26px; height: 26px; object-fit: contain; } .nf-grid tbody th span { font: 800 17px var(--display); } .nf-grid tbody th em { display: block; font: 500 11.5px var(--body); color: var(--muted); font-style: normal; margin-left: 34px; }
.nf-grid td { height: 44px; min-width: 46px; text-align: center; border-radius: 6px; background: #0e1524; font-weight: 700; font-size: 14px; color: rgba(255,255,255,.92); } .nf-grid td.hi { color: #fff; box-shadow: inset 0 0 0 2px rgba(255,255,255,.35); } .nf-grid td.o { color: var(--ink-soft); }
.nf-divs { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); gap: 16px; }
.nf-div { border-radius: 14px; background: #0e1524; padding: 14px 14px 10px; box-shadow: inset 0 3px 0 var(--c); }
.nf-div header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; } .nf-div h3 { font-size: 24px; color: #fff3d6; } .nf-div header span { font-size: 12.5px; font-weight: 700; color: var(--g); }
.nf-drow { display: grid; grid-template-columns: 26px 1fr auto 70px 46px; align-items: center; gap: 8px; width: 100%; min-height: 44px; border: 0; background: none; color: var(--ink); text-align: left; cursor: pointer; border-top: 1px solid var(--hair); padding: 4px 2px; font: inherit; }
.nf-drow:hover { background: rgba(255,255,255,.04); } .nf-drow img { width: 26px; height: 26px; object-fit: contain; } .nf-drow b { font: 800 18px var(--display); } .nf-drow em { font-style: normal; font-size: 13px; color: var(--muted); } .nf-drow strong { text-align: right; font: 900 19px var(--display); }
.nf-dbar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.07); overflow: hidden; } .nf-dbar u { display: block; height: 100%; background: var(--c); }
.nf-div footer { font-size: 12px; color: var(--muted); padding-top: 8px; border-top: 1px solid var(--hair); margin-top: 2px; }
.nf-team { border-radius: 18px; overflow: hidden; background: linear-gradient(180deg, color-mix(in srgb, var(--d) 70%, #0e1524), #0e1524 260px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); padding: 20px clamp(14px, 2vw, 26px) 22px; }
.nf-th { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; } .nf-th > img { width: 76px; height: 76px; object-fit: contain; filter: drop-shadow(0 8px 16px rgba(0,0,0,.6)); } .nf-th h3 { font-size: clamp(30px, 3.4vw, 44px); color: #fff; text-transform: uppercase; line-height: .95; } .nf-th p { margin-top: 4px; color: rgba(255,255,255,.82); font-size: 14.5px; }
.nf-th select { margin-left: auto; min-height: 44px; padding: 6px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,.25); background: rgba(0,0,0,.55); color: #fff; font: 700 16px var(--body); }
.nf-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 18px; } .nf-tile { background: rgba(0,0,0,.35); border-radius: 12px; padding: 12px 14px; } .nf-tile span { display: block; font-size: 13px; color: var(--ink-soft); font-weight: 600; } .nf-tile b { font: 900 34px/1.1 var(--display); color: #fff3d6; }
.nf-story { margin-top: 16px !important; font-size: 16px; line-height: 1.55; color: var(--ink); max-width: 90ch; }
.nf-tgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); gap: 22px 30px; margin-top: 18px; } .nf-tgrid section { padding: 0 !important; } .nf-tgrid h4 { font: 700 13px var(--body); color: var(--muted); margin: 4px 0 10px; text-transform: uppercase; letter-spacing: .06em; }
.nf-seeds { display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px; height: 150px; align-items: end; } .nf-seeds > div { display: flex; flex-direction: column; justify-content: flex-end; align-items: center; height: 100%; gap: 3px; } .nf-seeds i { width: 100%; border-radius: 4px 4px 0 0; background: var(--c); min-height: 2px; } .nf-seeds .o i { background: #4a5263; } .nf-seeds b { font: 800 13px var(--body); order: -1; } .nf-seeds span { font-size: 12px; color: var(--muted); font-weight: 700; }
.nf-path { display: grid; gap: 8px; margin-bottom: 4px; } .nf-path div { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; font-size: 14px; } .nf-path span { color: var(--ink-soft); } .nf-path b { font: 800 16px var(--body); } .nf-path i { grid-column: 1 / -1; height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; } .nf-path u { display: block; height: 100%; background: var(--g); }
.nf-mini { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 14.5px; } .nf-mini th, .nf-mini td { padding: 7px 6px; text-align: left; white-space: nowrap; } .nf-mini thead th { font-size: 12px; color: var(--muted); font-weight: 600; } .nf-mini tbody tr { border-top: 1px solid var(--hair); } .nf-mini tbody th { font: 800 17px var(--display); } .nf-mini tr.need { background: rgba(242,184,64,.12); } .nf-mini tr.need th::after { content: " ← the bar"; font: 700 11px var(--body); color: var(--g); }
.nf-pbar { display: inline-block; vertical-align: middle; width: 52px; height: 7px; border-radius: 3px; background: rgba(255,255,255,.08); margin-right: 8px; overflow: hidden; } .nf-pbar u { display: block; height: 100%; background: var(--c); }
.nf-left { list-style: none; margin: 0 0 8px; padding: 0; } .nf-left li { display: grid; grid-template-columns: 44px 78px 1fr 60px 42px; align-items: center; gap: 6px; padding: 8px 0; border-top: 1px solid var(--hair); font-size: 14px; } .nf-left .wk { color: var(--muted); font-weight: 700; font-size: 12.5px; } .nf-left .when { color: var(--ink-soft); font-size: 13px; } .nf-left .opp { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--muted); } .nf-left .opp img { width: 24px; height: 24px; object-fit: contain; } .nf-left .opp .nf-tl { font: 800 16px var(--display); color: var(--ink); } .nf-left .opp em { font-style: normal; font-size: 12px; }
.nf-left .pw { height: 7px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; } .nf-left .pw i { display: block; height: 100%; background: var(--c); } .nf-left b { text-align: right; font: 800 15px var(--body); } .nf-left b.w { color: #58dd97; grid-column: 4 / -1; } .nf-left b.l { color: #ff8f84; grid-column: 4 / -1; }
.nf-muted { color: var(--muted); } .nf-more { margin-top: 18px; }
.nf-mx { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 330px), 1fr)); gap: 18px; } .nf-mx article { background: #0e1524; border-radius: 14px; padding: 16px; } .nf-mx h3 { font-size: 26px; color: #fff3d6; } .nf-mx article > p { color: var(--muted); font-size: 13px; margin-top: 2px; }
.nf-ml { list-style: none; margin: 10px 0 0; padding: 0; counter-reset: m; } .nf-ml li { display: grid; grid-template-columns: 22px 1fr auto 1fr auto; align-items: center; gap: 8px; padding: 9px 0; border-top: 1px solid var(--hair); counter-increment: m; } .nf-ml li::before { content: counter(m); color: var(--muted); font-weight: 700; font-size: 13px; }
.nf-ml li:has(em) { grid-template-columns: 22px 1fr auto 1fr auto; } .nf-ml .t { display: flex; align-items: center; gap: 6px; } .nf-ml .t img { width: 28px; height: 28px; object-fit: contain; } .nf-ml .t b { font: 800 18px var(--display); } .nf-ml .v { color: var(--muted); font-size: 13px; } .nf-ml strong { font: 900 20px var(--display); color: var(--g); text-align: right; } .nf-ml em { grid-column: 2 / -1; font-style: normal; font-size: 12.5px; color: var(--muted); margin-top: -4px; }
.nf-foot { padding: 44px 0 10px; color: var(--muted); font-size: 13.5px; }
@media (max-width: 700px) {
  .nf-hero { margin-inline: -16px; border-radius: 0; } .nf-next { width: 100%; } .nf-jump a { margin-left: 0; } .nf-btns { margin-left: 0; width: 100%; }
  .nf-sky { display: grid; grid-template-columns: 1fr; height: auto; gap: 7px; margin-top: 22px; } .nf-col { flex-direction: row-reverse; align-items: center; gap: 10px; } .nf-col > span { width: 62px; flex: none; border: 0; padding: 0; text-align: left; font-size: 14px; }
  .nf-tower { flex-direction: row-reverse; justify-content: flex-end; align-items: center; padding: 0 92px 0 0; min-height: 30px; } .nf-cap { margin: 0 -92px 0 0; padding: 0 0 0 8px; display: flex; align-items: center; gap: 7px; width: 92px; flex: none; } .nf-cap img { width: 27px; } .nf-cap b { font-size: 20px; } .nf-bar { width: var(--h); min-width: 4px; height: 24px !important; min-height: 0; border-radius: 0 5px 5px 0; background: linear-gradient(270deg, var(--c), color-mix(in srgb, var(--c) 45%, #070b14)); transition: width .7s; }
  .nf.enter .nf-bar { animation-name: nfRiseW; } .nf-what > b { flex-basis: 100%; }
  .nf-race { min-width: 0; } .nf-race thead th:nth-child(4), .nf-race td:nth-child(4), .nf-race thead th:nth-child(5), .nf-race td:nth-child(5) { display: none; } .nf-race .nf-meter { display: none; } .nf-race td.big { width: auto; }
  .nf-grid { min-width: 0; border-spacing: 2px; } .nf-grid td { min-width: 0; height: 38px; font-size: 12px; } .nf-grid tbody th em { display: none; } .nf-grid tbody th img { width: 22px; height: 22px; } .nf-grid tbody th span { font-size: 15px; }
  .nf-left li { grid-template-columns: 38px 1fr 48px 40px; } .nf-left .when { display: none; } .nf-drow { grid-template-columns: 24px 1fr auto 46px; } .nf-drow .nf-dbar { display: none; } .nf-th select { margin-left: 0; width: 100%; }
  .nf-t:not(.nf-race) td:nth-child(n+7), .nf-t:not(.nf-race) thead th:nth-child(n+7) { display: none; } .nf-t:not(.nf-race) { min-width: 520px; }
}
@keyframes nfRiseW { from { width: 4px; } }`;

  window.renderNflp = function () {
    if (!$id("nflpCss")) { const s = document.createElement("style"); s.id = "nflpCss"; s.textContent = CSS; document.head.appendChild(s); }
    const root = $id("nflpSection");
    if (C) render();
    const stale = !window.__nflpAt || Date.now() - window.__nflpAt > 10 * 60000;
    if (!stale || window.__nflpBusy) return;
    window.__nflpBusy = true;
    fetch("/data/nflp.json?t=" + Math.floor(Date.now() / 300000)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
      const phaseChanged = C && C.phase !== d.phase;
      C = d; BY = {}; RUNS = null; BASE = null; C.teams.forEach((t) => { BY[t.id] = t; });
      for (const k in seedOf) delete seedOf[k];
      indexField();
      if (phaseChanged) whatIf = {};
      window.__nflpAt = Date.now();
      if (view === "nflp") render();
    }).catch((e) => { console.warn("nflp", e); if (!C && root) root.innerHTML = `<div class="empty">The playoff numbers didn't load. Check your connection and open this page again.</div>`; })
      .then(() => { window.__nflpBusy = false; });
  };
})();
