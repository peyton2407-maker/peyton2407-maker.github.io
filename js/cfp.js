// Playoff mode (#cfp): the College Football Playoff bracket, our winners, title odds and the
// matchup lab. Loaded the first time the page opens. Numbers come from data/cfp.json
// (scripts/cfp.py, hourly); scores come from the board's own games. A visitor's bracket is kept
// in their browser and in the link they copy, nowhere else.
(function () {
  const $id = (x) => document.getElementById(x);
  const esc = (s) => pbEsc(s);
  const ORDER = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
  const NEXT = { A: "E", B: "F", C: "G", D: "H", E: "I", F: "I", G: "J", H: "J", I: "K", J: "K" };
  const NAME = { E: "Peach Bowl", F: "Rose Bowl", G: "Fiesta Bowl", H: "Cotton Bowl", I: "Semifinal", J: "Semifinal", K: "Championship" };
  const ROUND = { 1: "First round", 2: "Quarterfinals", 3: "Semifinals", 4: "National championship" };
  const PTS = { 1: 1, 2: 2, 3: 4, 4: 8 };
  // team colors that read on a dark page: [main, deep]
  const COL = { 61: ["#d3143a", "#4d0713"], 254: ["#e02424", "#4a0808"], 87: ["#d0a53f", "#0c2746"], 154: ["#b8964f", "#2c2310"], 251: ["#d56a1c", "#4c2105"], 2633: ["#ff8f1f", "#5a2c00"],
    2390: ["#1c9a63", "#07321f"], 252: ["#2f74ea", "#071f4d"], 84: ["#b81e36", "#420811"], 2641: ["#e3342f", "#1c1c1f"], 2294: ["#f7cf1d", "#2b2506"], 68: ["#3b6df0", "#6b2706"] };
  // how often the side given each chance really won: 3,857 FBS games, 2021-2025 closing spreads
  const PROOF = [[0.5, 0.6, 1015, 0.545], [0.6, 0.7, 940, 0.668], [0.7, 0.8, 601, 0.747], [0.8, 0.9, 678, 0.864], [0.9, 1.01, 623, 0.944]];
  const KEY = "gg-cfp-2026";
  let C = null, BY = {}, shared = null, whatIf = {}, lab = ["61", "87"], entered = false, tick = 0, note = "";

  const col = (t) => (COL[t] || ["#8aa0c8", "#16223a"]);
  const logo = (t, cls) => `<img class="${cls || ""}" src="/assets/logos/cfb/${t}.webp" alt="" loading="lazy">`;
  const pct = (p) => p >= 0.995 ? (p === 1 ? "100%" : "99%") : p < 0.005 ? (p === 0 ? "0%" : "<1%") : p < 0.0995 && p * 100 % 1 ? (p * 100).toFixed(1) + "%" : Math.round(p * 100) + "%";
  const whole = (p) => p > 0 && p < 0.005 ? "<1%" : Math.round(p * 100) + "%";
  const cdf = (m) => { const x = m / C.sigma / Math.SQRT2, t = 1 / (1 + 0.3275911 * Math.abs(x)); const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return 0.5 * (1 + (x >= 0 ? e : -e)); };
  const fair = (p) => p <= 0.002 ? "n/a" : p >= 0.5 ? "-" + Math.round(100 * p / (1 - p)) : "+" + (Math.round(100 * (1 - p) / p / 5) * 5).toLocaleString("en-US");
  const when = (iso) => new Intl.DateTimeFormat([], { weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
  const time = (iso) => new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  const game = (n) => { const id = C.nodes[n].gid; return id ? (DATA.games || []).find((g) => String(g.id) === id) : null; };
  const started = (n) => !!C.nodes[n].date && Date.parse(C.nodes[n].date) <= Date.now();

  // finals come from the live board first (minutes), then the hourly file
  function winner(n) {
    const g = game(n);
    if (g && g.completed && BY[g.home.id] && BY[g.away.id]) {
      const h = Number(g.home.score), a = Number(g.away.score);
      if (h !== a && h + a > 0) return String(h > a ? g.home.id : g.away.id);
    }
    return C.done[n] || null;
  }
  // chance x beats y in game n: the books' consensus when the game has a line, our ratings when not
  function prob(n, x, y) {
    const m = n && C.nodes[n].market;
    if (m) {
      const ids = sides(n);
      if (ids.includes(x) && ids.includes(y)) return x === m.home ? m.p : 1 - m.p;
    }
    return cdf(BY[x].rating - BY[y].rating);
  }
  function slot(s) { return BY[s] ? s : winner(s); }
  function sides(n) { return [slot(C.nodes[n].a), slot(C.nodes[n].b)]; }
  // every team's chance to come out of every game, over every possible bracket
  function walk(force) {
    const out = {};
    ORDER.forEach((n) => {
      const N = C.nodes[n], A = out[N.a] || { [N.a]: 1 }, B = out[N.b] || { [N.b]: 1 }, r = {}, w = winner(n), f = force && force[n];
      Object.keys(A).forEach((x) => Object.keys(B).forEach((y) => {
        const p = w ? (w === x ? 1 : 0) : f === x ? 1 : f === y ? 0 : prob(n, x, y), j = A[x] * B[y];
        r[x] = (r[x] || 0) + j * p; r[y] = (r[y] || 0) + j * (1 - p);
      }));
      out[n] = r;
    });
    return out;
  }
  function odds(force) {
    const w = walk(force), get = (ns, t) => ns.reduce((s, n) => s + ((w[n] || {})[t] || 0), 0);
    return C.teams.map((t) => ({ t, semi: get(["E", "F", "G", "H"], t.id), fin: get(["I", "J"], t.id), title: get(["K"], t.id), out: !get(["K"], t.id) && ORDER.some((n) => winner(n) && sides(n).includes(t.id) && winner(n) !== t.id) }))
      .sort((a, b) => b.title - a.title || a.t.seed - b.t.seed);
  }

  // ---- a visitor's bracket -------------------------------------------------------------
  let mine = null;
  function load() {
    if (mine) return mine;
    try { mine = decode(localStorage.getItem(KEY) || ""); } catch (e) { mine = {}; }
    return mine;
  }
  function save() { try { localStorage.setItem(KEY, encode(mine)); } catch (e) {} }
  function encode(b) { return ORDER.map((n) => b[n] ? BY[b[n]].seed.toString(13) : "0").join(""); }
  function decode(s) {
    const b = {};
    if (/^[0-9a-c]{11}$/.test(s)) ORDER.forEach((n, i) => { const t = C.teams.find((x) => x.seed === parseInt(s[i], 13)); if (t) b[n] = t.id; });
    ORDER.forEach((n) => { if (b[n] && !options(b, n).includes(b[n]) && !winner(n)) delete b[n]; });
    return b;
  }
  // who can be picked in a game: the real winner of the game before it, or your pick of it
  function feed(b, s) { return BY[s] ? s : (winner(s) || b[s] || null); }
  function options(b, n) { return [feed(b, C.nodes[n].a), feed(b, C.nodes[n].b)]; }
  function choose(n, t) {
    if (shared || started(n) || winner(n)) return;
    load();
    if (mine[n] === t) delete mine[n]; else mine[n] = t;
    for (let m = NEXT[n]; m; m = NEXT[m]) if (mine[m] && !options(mine, m).includes(mine[m])) delete mine[m];
    note = "";
    save(); draw("bracket");
  }
  function ours() {
    const b = {};
    ORDER.forEach((n) => {
      if (C.picks[n]) { b[n] = C.picks[n].pick; return; }
      const [x, y] = options(b, n);
      b[n] = prob(n, x, y) >= 0.5 ? x : y;
    });
    return b;
  }
  function fill() {
    load();
    ORDER.forEach((n) => {
      if (started(n)) return;
      const [x, y] = options(mine, n);
      if (!x || !y) return;
      const p = C.picks[n] && [x, y].includes(C.picks[n].pick) ? C.picks[n].pick : prob(n, x, y) >= 0.5 ? x : y;
      mine[n] = p;
    });
    note = "That's our bracket. Change whatever you don't believe.";
    save(); draw("bracket");
  }
  function points(b) {
    let got = 0, of = 0, w = 0, l = 0;
    ORDER.forEach((n) => { const r = winner(n); if (!r || !b[n]) return; const v = PTS[C.nodes[n].round]; of += v; if (b[n] === r) { got += v; w++; } else l++; });
    return { got, of, w, l };
  }
  // Chance every pick still open comes through
  function perfect(b) {
    let p = 1;
    for (const n of ORDER) {
      if (!b[n]) return null;
      const r = winner(n);
      if (r) { if (r !== b[n]) return 0; continue; }
      const [x, y] = options(b, n);
      if (!x || !y) return null;
      p *= prob(n, b[n], b[n] === x ? y : x);
    }
    return p;
  }

  // ---- pieces --------------------------------------------------------------------------
  function heroHtml() {
    const o = odds(), top = o[0], left = ORDER.filter((n) => !winner(n)).length, champ = winner("K");
    const live = ORDER.find((n) => { const g = game(n); return g && typeof isLiveGame === "function" && isLiveGame(g); });
    const nx = ORDER.filter((n) => !winner(n) && C.nodes[n].date && !started(n)).sort((a, b) => Date.parse(C.nodes[a].date) - Date.parse(C.nodes[b].date))[0];
    const label = (n) => { const [x, y] = sides(n); return x && y ? (C.nodes[n].round === 1 ? `${BY[y].short} at ${BY[x].short}` : `${BY[x].short} vs. ${BY[y].short}`) : NAME[n] || ROUND[C.nodes[n].round]; };
    let clock = "";
    if (champ) clock = `<div class="cf-next"><span>National champions</span><b>${esc(BY[champ].short)}</b></div>`;
    else if (live) { const g = game(live); clock = `<button type="button" class="cf-next live" data-cfgame="${g.id}"><span>Live now, ${esc(g.status_detail || "")}</span><b>${esc(g.away.abbr)} ${esc(g.away.score)}, ${esc(g.home.abbr)} ${esc(g.home.score)}</b></button>`; }
    else if (nx) clock = `<div class="cf-next"><span>${esc(label(nx))}, ${when(C.nodes[nx].date)} ${time(C.nodes[nx].date)}</span><div class="cf-clock" id="cfClock" data-to="${Date.parse(C.nodes[nx].date)}" role="timer" aria-label="Time to kickoff"></div></div>`;
    const lead = champ ? `${esc(BY[champ].short)} won it all.` : `${esc(top.t.short)} is the team to beat at <b>${whole(top.title)}</b>. ${left} game${left === 1 ? "" : "s"} left. Fill out a bracket and try to beat ours.`;
    return `<header class="cf-hero">
      <div class="cf-hero-top">
        <div><h1>Road to Las&nbsp;Vegas</h1><p>${lead}</p></div>
        ${clock}
      </div>
      <div id="cfSky">${skyHtml()}</div>
      <nav class="cf-jump" aria-label="Playoff mode">
        <button type="button" data-cfjump="bracket">Make your bracket</button><button type="button" data-cfjump="picks">Our picks</button><button type="button" data-cfjump="odds">Title odds</button><button type="button" data-cfjump="lab">Matchup lab</button><a href="#cfb" data-cfexit>Exit Playoff mode</a>
      </nav>
    </header>`;
  }
  function skyHtml() {
    const o = odds(whatIf), now = odds(), max = Math.max(...o.map((x) => x.title), 0.01);
    const open = ORDER.filter((n) => !winner(n) && !started(n) && sides(n).every(Boolean));
    const rd = open.length ? Math.min(...open.map((n) => C.nodes[n].round)) : 0;
    const on = Object.keys(whatIf).length;
    const chips = open.filter((n) => C.nodes[n].round === rd).map((n) => { const [x, y] = sides(n); return `<span class="cf-wi">${[y, x].map((t) => `<button type="button" data-cfwhat="${n}:${t}" aria-pressed="${whatIf[n] === t}" aria-label="What if ${esc(BY[t].short)} beats ${esc(BY[t === x ? y : x].short)}" style="--c:${col(t)[0]}">${logo(t)}${esc(BY[t].abbr)}</button>`).join("")}</span>`; }).join("");
    return `<div class="cf-sky" role="list" aria-label="Chance to win the national title">${o.map((x) => {
      const was = (now.find((z) => z.t.id === x.t.id) || x).title, d = x.title - was;
      return `<div class="cf-col${x.out ? " out" : ""}" role="listitem" style="--c:${col(x.t.id)[0]};--d:${col(x.t.id)[1]};--h:${(x.title / max * 100).toFixed(1)}%">
        <div class="cf-tower"><div class="cf-cap">${logo(x.t.id)}<b>${x.out ? "Out" : whole(x.title)}</b>${on && Math.abs(d) >= 0.005 ? `<i class="${d > 0 ? "up" : "dn"}">${d > 0 ? "+" : "−"}${Math.abs(d * 100).toFixed(0) === "0" ? "<1" : Math.abs(d * 100).toFixed(0)}</i>` : ""}</div><div class="cf-bar"></div></div>
        <span><small>${x.t.seed}</small> ${esc(x.t.abbr)}</span>
      </div>`; }).join("")}</div>
      ${chips ? `<div class="cf-what"><b>What if they win?</b>${chips}${on ? `<button type="button" class="cf-text" data-cfwhat="clear">Reset</button>` : ""}</div>` : ""}`;
  }

  function nodeHtml(n, b) {
    const N = C.nodes[n], [x, y] = options(b, n), w = winner(n), lock = !!shared || started(n) || !!w, g = game(n);
    const live = g && typeof isLiveGame === "function" && isLiveGame(g);
    const head = N.round === 1 || !N.date ? (NAME[n] || "") : NAME[n];
    const info = live ? `<em class="cf-live">${esc(g.status_detail || "Live")}</em>` : w ? "Final" : N.date ? `${when(N.date)}, ${time(N.date)}` : "Jan 14 or 15";
    const row = (t, o, s) => {
      if (!t) return `<div class="cf-row empty"><span>${BY[s] ? "" : "Winner, " + esc(NAME[s] || BY[C.nodes[s].a].abbr + "/" + BY[C.nodes[s].b].abbr)}</span></div>`;
      const p = o ? prob(n, t, o) : null, picked = b[n] === t;
      const sc = g && (live || w) && [String(g.home.id), String(g.away.id)].includes(t) ? (String(g.home.id) === t ? g.home.score : g.away.score) : null;
      const st = w && picked ? (w === t ? " hit" : " miss") : "";
      return `<button type="button" class="cf-row${picked ? " on" : ""}${w && w !== t ? " lost" : ""}${st}" data-cfpick="${n}:${t}"${lock ? " disabled" : ""} aria-pressed="${picked}" aria-label="${esc(BY[t].short)} wins${p != null && !w ? ", " + whole(p) + " chance" : ""}" style="--c:${col(t)[0]};--d:${col(t)[1]};--p:${p != null ? Math.round(p * 100) : 50}%"><small>${BY[t].seed}</small>${logo(t)}<b>${esc(BY[t].abbr)}</b><em>${sc != null ? esc(sc) : st ? "" : p != null ? whole(p) : ""}</em></button>`;
    };
    const wrong = w && b[n] && b[n] !== w && ![x, y].includes(b[n]);
    return `<div class="cf-node r${N.round}"><div class="cf-nh">${head ? `<b>${esc(head)}</b>` : ""}<span>${info}</span></div>${row(x, y, N.a)}${row(y, x, N.b)}${wrong ? `<small class="cf-wrong">You had ${esc(BY[b[n]].abbr)}</small>` : ""}</div>`;
  }
  function champHtml(b) {
    const t = winner("K") || b.K;
    if (!t) return `<div class="cf-champ none"><span>Your champion</span><b>Pick the final</b></div>`;
    return `<div class="cf-champ" style="--c:${col(t)[0]};--d:${col(t)[1]}"><span>${winner("K") ? "National champions" : shared ? "Their champion" : "Your champion"}</span>${logo(t)}<b>${esc(BY[t].short)}</b></div>`;
  }
  function bracketHtml() {
    const b = shared || load(), n = (k) => nodeHtml(k, b), wide = window.matchMedia("(min-width: 1180px)").matches;
    const done = ORDER.filter((k) => b[k]).length, p = perfect(b), me = points(b), us = points(C.picks ? Object.fromEntries(Object.entries(C.picks).map(([k, v]) => [k, v.pick])) : {});
    const grid = wide
      ? `<div class="cf-bk"><div class="cf-c r1 l">${n("A")}${n("B")}</div><div class="cf-c qf l">${n("E")}${n("F")}</div><div class="cf-c sf l">${n("I")}</div><div class="cf-c mid">${champHtml(b)}${n("K")}</div><div class="cf-c sf r">${n("J")}</div><div class="cf-c qf r">${n("G")}${n("H")}</div><div class="cf-c r1 r">${n("C")}${n("D")}</div></div>`
      : `<div class="cf-stack">${[1, 2, 3, 4].map((r) => `<h3>${ROUND[r]}<small>${PTS[r]} point${PTS[r] === 1 ? "" : "s"} a game</small></h3><div class="cf-sg">${ORDER.filter((k) => C.nodes[k].round === r).map(n).join("")}</div>`).join("")}${champHtml(b)}</div>`;
    const any = ORDER.some(winner);
    const stat = [`<div><span>Picked</span><b>${done} of 11</b></div>`,
      any ? `<div><span>${shared ? "Their points" : "Your points"}</span><b>${me.got}</b></div><div><span>Our points</span><b>${us.got}</b></div>` : `<div><span>Points per game, by round</span><b>1, 2, 4, 8</b></div>`,
      p ? `<div><span>Every pick hits</span><b>1 in ${Math.round(1 / p) >= 1000 ? (Math.round(1 / p / 100) * 100).toLocaleString("en-US") : Math.max(1, Math.round(1 / p))}</b></div>` : ""].join("");
    return `<div class="cf-h"><h2>${shared ? "A shared bracket" : "Make your bracket"}</h2><p>${shared ? "Someone sent you this one. Yours is safe." : "Tap a team to send it through. You can change any pick until that game kicks off. Saved on this device."}</p></div>
      <div class="cf-tools">${stat}<div class="cf-btns">${shared
        ? `<button type="button" class="cf-btn gold" data-cfdo="mine">Back to my bracket</button>`
        : `<button type="button" class="cf-btn gold" data-cfdo="copy"${done ? "" : " disabled"}>Share my bracket</button><button type="button" class="cf-btn" data-cfdo="fill">Use our picks</button><button type="button" class="cf-btn" data-cfdo="clear"${done ? "" : " disabled"}>Clear</button>`}</div></div>
      ${grid}<p class="cf-note" role="status">${esc(note)}</p>`;
  }

  const ORD = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  // the biggest gaps between one team's unit and the one it faces
  function edges(x, y) {
    const X = BY[x], Y = BY[y], out = [];
    [["ppd", "def_ppd", "in points per drive", "in points allowed per drive"], ["success", "def_success", "in how often its plays work", "in stopping plays"]].forEach(([o, d, to, td]) => [[X, Y], [Y, X]].forEach(([P, Q]) => {
      const a = P.ranks[o], b = Q.ranks[d];
      if (!a || !b || Math.abs(a - b) < 12) return;
      out.push({ gap: Math.abs(a - b), t: a < b ? `${P.short}'s offense is ${ORD(a)} ${to}; ${Q.short}'s defense is ${ORD(b)} ${td}.` : `${Q.short}'s defense is ${ORD(b)} ${td}; ${P.short}'s offense is ${a > 40 ? "only " : ""}${ORD(a)} ${to}.` });
    }));
    const a = X.ranks.talent_grade, b = Y.ranks.talent_grade;
    if (a && b && Math.abs(a - b) >= 15) { const [P, Q, r, s] = a < b ? [X, Y, a, b] : [Y, X, b, a]; out.push({ gap: Math.abs(a - b) * 0.9, t: `${P.short} has the ${ORD(r)}-ranked roster for talent, ${Q.short} the ${ORD(s)}.` }); }
    return out.sort((p, q) => q.gap - p.gap).slice(0, 3).map((e) => e.t);
  }
  function score(x, y, spreadX, total) { // x's line; whole points, never a tie
    let a = Math.round((total - spreadX) / 2), b = Math.round((total + spreadX) / 2);
    if (a === b) { if (spreadX <= 0) a++; else b++; }
    return [Math.max(0, a), Math.max(0, b)];
  }
  function estTotal(x, y) { // fit to this season's 41 posted bowl totals, 2.7 points off on average
    const X = BY[x], Y = BY[y];
    if (X.pf == null || Y.pf == null) return 50;
    return 50.5 + 1.02 * ((X.pf + Y.pa) / 2 + (Y.pf + X.pa) / 2 - 52.8);
  }
  const line = (z, v = Math.round(z * 2) / 2) => v === 0 ? "pick'em" : (v > 0 ? "+" : "−") + Math.abs(v);
  function picksHtml() {
    const ns = ORDER.filter((n) => sides(n).every(Boolean) && game(n)).sort((a, b) => Number(!!winner(a)) - Number(!!winner(b)) || Date.parse(C.nodes[a].date) - Date.parse(C.nodes[b].date));
    const fin = ns.filter((n) => winner(n) && C.picks[n]), w = fin.filter((n) => C.picks[n].pick === winner(n)).length;
    const sideRec = (((window.GG_LOCKS || {}).sides) || []).filter((r) => r && r.result && ORDER.some((n) => C.nodes[n].gid === String(r.id)));
    const sw = sideRec.filter((r) => r.result === "HIT").length, sl = sideRec.filter((r) => r.result === "MISS").length;
    const cards = ns.map((n) => {
      const N = C.nodes[n], g = game(n), h = String(g.home.id), a = String(g.away.id), m = N.market, r = winner(n), live = typeof isLiveGame === "function" && isLiveGame(g);
      const ph = prob(n, h, a), saved = started(n) && C.picks[n], pick = saved ? saved.pick : ph >= 0.5 ? h : a, p = saved ? saved.p : Math.max(ph, 1 - ph), other = pick === h ? a : h;
      const tot = m && m.total != null ? m.total : estTotal(h, a), sp = m ? m.spread : -(BY[h].rating - BY[a].rating);
      const [hs, as] = score(h, a, sp, tot);
      let side = null, play = null;
      try { side = everySideFor(g); } catch (e) {}
      try { const A = cfbAngleFor(g); play = A && A.play; } catch (e) {}
      const proof = PROOF.find((z) => p >= z[0] && p < z[1]);
      const fav = sp <= 0 ? h : a;
      return `<article class="cf-card" style="--a:${col(a)[0]};--ad:${col(a)[1]};--h:${col(h)[0]};--hd:${col(h)[1]}">
        <div class="cf-face"><div class="cf-side">${logo(a)}<b>${esc(BY[a].short)}</b><span>No. ${BY[a].seed}, ${esc(BY[a].record)}</span></div>
          <div class="cf-vs">${r || live ? `<strong>${esc(g.away.score)} <i>–</i> ${esc(g.home.score)}</strong><span>${r ? "Final" : esc(g.status_detail || "Live")}</span>` : `<strong>${N.round === 1 ? "at" : "vs"}</strong><span>${when(N.date)}</span><span>${time(N.date)}${N.tv ? ", " + esc(N.tv) : ""}</span>`}</div>
          <div class="cf-side">${logo(h)}<b>${esc(BY[h].short)}</b><span>No. ${BY[h].seed}, ${esc(BY[h].record)}</span></div></div>
        <div class="cf-split" role="img" aria-label="${esc(BY[a].short)} ${whole(1 - ph)}, ${esc(BY[h].short)} ${whole(ph)}"><i style="width:${((1 - ph) * 100).toFixed(1)}%"></i><u></u><b>${whole(1 - ph)}</b><b>${whole(ph)}</b></div>
        <div class="cf-body">
          <div class="cf-verdict"><span>Our winner</span><strong style="color:color-mix(in srgb, ${col(pick)[0]} 62%, #fff)">${esc(BY[pick].short)}</strong>${r ? `<em class="${r === pick ? "hit" : "miss"}">${r === pick ? "Hit" : "Miss"}</em>` : `<em>${whole(p)} to win</em>`}</div>
          <dl><div><dt>Likely score</dt><dd>${esc(BY[a].abbr)} ${as}, ${esc(BY[h].abbr)} ${hs}</dd></div>
            <div><dt>${m && m.n > 1 ? m.n + " books' line" : "Line"}</dt><dd>${m ? esc(BY[fav].abbr) + " " + line(-Math.abs(m.spread)) + (m.total != null ? ", total " + m.total : "") : "Not posted yet"}</dd></div>
            ${side ? `<div><dt>Side we lean</dt><dd>${esc(side.label)}${side.result ? ` <em class="${side.result === "HIT" ? "hit" : side.result === "MISS" ? "miss" : ""}">${side.result === "HIT" ? "Hit" : side.result === "MISS" ? "Miss" : "Push"}</em>` : ""}</dd></div>` : ""}</dl>
          ${play && !r ? `<div class="cf-play"><span>The bet</span><b>${esc(play.line)} ${pbAm(play.price)}${play.book ? " at " + esc(play.book) : ""}</b></div>` : ""}
          <ul>${edges(a, h).map((t) => `<li>${esc(t)}</li>`).join("")}${proof ? `<li>Teams given ${Math.round(proof[0] * 100)} to ${Math.min(100, Math.round(proof[1] * 100))}% this way won ${(proof[3] * 100).toFixed(1)}% of ${proof[2].toLocaleString("en-US")} games from 2021 to 2025.</li>` : ""}</ul>
          <button type="button" class="cf-text" data-cfgame="${g.id}">Everything on this game</button>
        </div></article>`;
    }).join("");
    return `<div class="cf-h"><h2>Our picks</h2><p>${fin.length ? `Playoff winners <b>${w}-${fin.length - w}</b>${sw + sl ? `, sides <b>${sw}-${sl}</b>` : ""}. ` : ""}Win chances are the average of the big sportsbooks with their cut taken out. That has been more accurate than any college rating, ours included. A winner is final at kickoff.</p></div><div class="cf-cards">${cards}</div>`;
  }

  function spark(t) {
    const H = (C.history || []).map((h) => h.t[t] || 0);
    if (H.length < 2) return "";
    const d = H[H.length - 1] - H[H.length - 2];
    return Math.abs(d) >= 0.005 ? `<i class="${d > 0 ? "up" : "dn"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d * 100).toFixed(1)}</i>` : "";
  }
  function oddsHtml() {
    const o = odds();
    return `<div class="cf-h"><h2>Title odds</h2><p>Each team's chance to get that far, counting every way the bracket can go. The fair price is what our chance is worth, so a bigger price than that is a good one.</p></div>
      <div class="cf-tw"><table class="cf-t"><thead><tr><th>Team</th><th>Semifinal</th><th>Final</th><th class="wide">Champion</th><th>Fair price</th><th>Best price</th></tr></thead><tbody>${o.map((x) => `<tr class="${x.out ? "out" : ""}" style="--c:${col(x.t.id)[0]}"><th scope="row"><small>${x.t.seed}</small>${logo(x.t.id)}<span><b>${esc(x.t.short)}</b><em>${esc(x.t.conf)}, ${esc(x.t.record)}</em></span></th>${x.out ? `<td colspan="5">Eliminated</td>` : `<td>${pct(x.semi)}</td><td>${pct(x.fin)}</td><td class="wide"><div class="cf-meter"><u style="width:${(x.title * 100 / Math.max(o[0].title, 0.01)).toFixed(1)}%"></u></div><b>${pct(x.title)}</b>${spark(x.t.id)}</td><td>${fair(x.title)}</td><td>${x.t.futures && !ORDER.some(winner) ? `${pbAm(x.t.futures.price)} <em>${esc(x.t.futures.book)}</em>` : "–"}</td>`}</tr>`).join("")}</tbody></table></div>`;
  }

  function labHtml() {
    const [x, y] = lab, X = BY[x], Y = BY[y];
    const sel = (i) => `<select data-cflab="${i}" aria-label="Team ${i + 1}">${C.teams.map((t) => `<option value="${t.id}"${lab[i] === t.id ? " selected" : ""}${lab[1 - i] === t.id ? " disabled" : ""}>${t.seed}. ${esc(t.short)}</option>`).join("")}</select>`;
    const p = cdf(X.rating - Y.rating), sp = -(X.rating - Y.rating), tot = estTotal(x, y), [a, b] = score(x, y, sp, tot);
    const half = Math.round(Math.abs(sp) * 2) / 2, fav = p >= 0.5 ? X : Y;
    const R = [["Points scored a game", "pf", 1, 1], ["Points allowed a game", "pa", -1, 1], ["Points per drive", "ppd", 1, 2], ["Allowed per drive", "def_ppd", -1, 2], ["Plays that work", "success", 1, 0, 1], ["Opponent plays that work", "def_success", -1, 0, 1], ["Red zone trips ending in a TD", "rz_td", 1, 0, 1]];
    const rows = R.map(([l, k, dir, dp, pc]) => {
      const u = k in X ? X[k] : X.stats[k], v = k in Y ? Y[k] : Y.stats[k];
      if (u == null || v == null) return "";
      const f = (z) => pc ? Math.round(z * 100) + "%" : z.toFixed(dp), eq = f(u) === f(v), win = eq ? 0 : (u - v) * dir > 0 ? 1 : 2;
      return `<tr><td class="${win === 1 ? "w" : ""}">${f(u)}</td><th scope="row">${l}</th><td class="${win === 2 ? "w" : ""}">${f(v)}</td></tr>`;
    }).join("");
    return `<div class="cf-h"><h2>Matchup lab</h2><p>Put any two playoff teams on a neutral field and see who we'd favor.</p></div>
      <div class="cf-lab" style="--a:${col(x)[0]};--ad:${col(x)[1]};--h:${col(y)[0]};--hd:${col(y)[1]}">
        <div class="cf-face big"><div class="cf-side">${logo(x)}${sel(0)}<strong>${a}</strong></div><div class="cf-vs"><span>${half ? esc(fav.abbr) + " " + line(-half) : "Pick'em"}</span><span>Total ${Math.round(tot * 2) / 2}</span></div><div class="cf-side">${logo(y)}${sel(1)}<strong>${b}</strong></div></div>
        <div class="cf-split"><i style="width:${(p * 100).toFixed(1)}%"></i><u></u><b>${whole(p)}</b><b>${whole(1 - p)}</b></div>
        <table class="cf-tape"><tbody>${rows}</tbody></table></div>`;
  }

  // ---- draw ----------------------------------------------------------------------------
  const PART = { bracket: bracketHtml, picks: picksHtml, odds: oddsHtml, lab: labHtml };
  function draw(which) {
    const ids = which ? [which] : Object.keys(PART);
    ids.forEach((k) => {
      const el = $id("cf-" + k);
      if (!el) return;
      const act = document.activeElement, key = act && el.contains(act) && ["cfpick", "cfdo", "cflab"].map((d) => act.dataset[d] != null ? `[data-${d}="${act.dataset[d]}"]` : "").find(Boolean);
      const html = PART[k]();
      if (el.__html !== html) { el.innerHTML = el.__html = html; if (key) { const f = el.querySelector(key); if (f) f.focus({ preventScroll: true }); } }
    });
  }
  function clock() {
    const el = $id("cfClock");
    if (!el || view !== "cfp") return;
    const s = Math.max(0, Math.floor((Number(el.dataset.to) - Date.now()) / 1000));
    const v = [[Math.floor(s / 86400), "days"], [Math.floor(s / 3600) % 24, "hrs"], [Math.floor(s / 60) % 60, "min"], [s % 60, "sec"]];
    el.innerHTML = v.map(([n, l]) => `<span><b>${String(n).padStart(2, "0")}</b>${l}</span>`).join("");
    if (!s && !el.__z) { el.__z = 1; setTimeout(render, 1500); }
  }
  function render() {
    const root = $id("cfpSection");
    if (!root || !C) return;
    if (window.__cfpLink) { shared = decode(window.__cfpLink); window.__cfpLink = null; root.__want = "bracket"; }
    if (!root.__built) {
      root.__built = true;
      root.innerHTML = `<div class="cf"><div id="cf-hero"></div><section id="cf-bracket"></section><section id="cf-picks"></section><section id="cf-odds"></section><section id="cf-lab"></section><p class="cf-foot" id="cf-foot"></p></div>`;
      bind(root);
    }
    const hero = $id("cf-hero"), hh = heroHtml();
    if (hero.__html !== hh) { hero.innerHTML = hero.__html = hh; }
    if (!entered) { entered = true; root.firstElementChild.classList.add("enter"); setTimeout(() => root.firstElementChild.classList.remove("enter"), 1600); }
    draw();
    $id("cf-foot").textContent = `Odds updated ${when(C.updated)}, ${time(C.updated)}. For information and entertainment. No pick is a sure thing.`;
    clock();
    if (!tick) tick = setInterval(clock, 1000);
    if (root.__want) { const t = $id("cf-" + root.__want); root.__want = null; if (t) setTimeout(() => t.scrollIntoView({ block: "start" }), 60); }
  }
  function bind(root) {
    root.addEventListener("click", (e) => {
      const q = (a) => e.target.closest(`[data-${a}]`);
      let b;
      if ((b = q("cfpick"))) { const [n, t] = b.dataset.cfpick.split(":"); choose(n, t); return; }
      if ((b = q("cfwhat"))) {
        if (b.dataset.cfwhat === "clear") whatIf = {};
        else { const [n, t] = b.dataset.cfwhat.split(":"); if (whatIf[n] === t) delete whatIf[n]; else whatIf[n] = t; }
        const key = b.dataset.cfwhat;
        $id("cfSky").innerHTML = skyHtml();
        const f = root.querySelector(`[data-cfwhat="${key}"]`); if (f) f.focus({ preventScroll: true });
        return;
      }
      if ((b = q("cfjump"))) { $id("cf-" + b.dataset.cfjump).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); return; }
      if ((b = q("cfgame"))) { openGame(b.dataset.cfgame, { push: true }); return; }
      if ((b = q("cfexit"))) { e.preventDefault(); goView("cfb", { push: true }); return; }
      if ((b = q("cfdo"))) {
        const d = b.dataset.cfdo;
        if (d === "fill") fill();
        else if (d === "clear") { load(); ORDER.forEach((n) => { if (!started(n)) delete mine[n]; }); note = ""; save(); draw("bracket"); }
        else if (d === "mine") { shared = null; note = ""; draw("bracket"); }
        else if (d === "copy") {
          const url = location.origin + "/#cfp?b=" + encode(load()), c = mine.K ? BY[mine.K].short : null;
          const text = c ? `My Playoff bracket: ${c} wins it all. Make yours:` : "My Playoff bracket. Make yours:";
          const done = (m) => { note = m; draw("bracket"); };
          if (navigator.share && matchMedia("(pointer: coarse)").matches) navigator.share({ title: "My Playoff bracket", text, url }).catch(() => {});
          else if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => done("Link copied. Anyone who opens it sees your bracket."), () => done("Copy this link: " + url));
          else done("Copy this link: " + url);
        }
      }
    });
    root.addEventListener("change", (e) => {
      const s = e.target.closest("[data-cflab]");
      if (s) { lab[Number(s.dataset.cflab)] = s.value; draw("lab"); }
    });
    matchMedia("(min-width: 1180px)").addEventListener("change", () => draw("bracket"));
  }

  const CSS = `
body[data-view="cfp"] { background: #05070d; }
body[data-view="cfp"] .appbar { background: rgba(5,7,13,.92); }
body[data-view="cfp"] .mainnav { background: #070a13; }
@media (min-width: 980px) { body[data-view="cfp"] .app { width: min(1520px, 100%); margin-inline: 0 auto; } }
.cf { --g: #f2b840; --hair: rgba(255,255,255,.1); color: var(--ink); }
.cf h1, .cf h2, .cf h3 { font-family: var(--display); font-weight: 900; margin: 0; text-wrap: balance; }
.cf p { margin: 0; text-wrap: pretty; }
.cf button { font-family: var(--body); }
.cf button:focus-visible, .cf a:focus-visible, .cf select:focus-visible { outline: 2px solid var(--g); outline-offset: 2px; }
.cf section { padding-top: 60px; scroll-margin-top: 40px; }
.cf-hero { position: relative; isolation: isolate; border-radius: 20px; overflow: hidden; padding: clamp(20px, 3vw, 40px) clamp(16px, 3vw, 40px) 18px;
  background: radial-gradient(60% 70% at 12% 0%, rgba(255,214,130,.22), transparent 70%), radial-gradient(50% 60% at 92% 0%, rgba(255,214,130,.14), transparent 70%), linear-gradient(180deg, #131a2b, #080c16 70%); }
.cf-hero::before { content: ""; position: absolute; z-index: -1; left: -20%; right: -20%; bottom: 0; height: 46%; transform: perspective(420px) rotateX(52deg); transform-origin: 50% 100%;
  background: repeating-linear-gradient(90deg, rgba(255,255,255,.13) 0 2px, transparent 2px 8.333%), linear-gradient(180deg, transparent, rgba(36,110,66,.5)); -webkit-mask: linear-gradient(180deg, transparent, #000 60%); mask: linear-gradient(180deg, transparent, #000 60%); }
.cf-hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px 40px; flex-wrap: wrap; }
.cf-hero h1 { font-size: clamp(46px, 7.2vw, 104px); line-height: .88; color: #fff3d6; text-transform: uppercase; }
.cf-hero-top p { margin-top: 14px; font-size: clamp(16px, 1.4vw, 19px); line-height: 1.5; max-width: 52ch; color: var(--ink-soft); }
.cf-hero-top p b { color: var(--g); }
.cf-next { border: 0; background: rgba(0,0,0,.42); border-radius: 14px; padding: 14px 18px; text-align: left; color: var(--ink); }
.cf-next > span { display: block; font-size: 14px; font-weight: 600; color: var(--ink-soft); margin-bottom: 6px; }
.cf-next > b { font: 900 34px/1 var(--display); color: #fff3d6; }
.cf-next.live { cursor: pointer; box-shadow: inset 0 0 0 2px var(--rose); }
.cf-clock { display: flex; gap: 16px; min-height: 58px; }
.cf-clock span { font-size: 12px; font-weight: 600; color: var(--muted); min-width: 40px; }
.cf-clock b { display: block; font: 900 44px/.95 var(--display); color: var(--g); font-variant-numeric: tabular-nums; }
.cf-sky { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: clamp(4px, .8vw, 12px); height: clamp(280px, 32vw, 430px); margin-top: 4px; }
.cf-col { display: flex; flex-direction: column; min-width: 0; }
.cf-tower { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; min-height: 0; padding-top: 108px; position: relative; }
.cf-bar { flex: none; height: var(--h); min-height: 5px; border-radius: 6px 6px 0 0; background: linear-gradient(180deg, var(--c), color-mix(in srgb, var(--c) 38%, #070b14)); box-shadow: 0 0 46px -10px var(--c); transition: height .7s cubic-bezier(.2,.8,.2,1); }
.cf-cap { flex: none; display: grid; justify-items: center; gap: 2px; padding-bottom: 7px; position: relative; margin-top: -108px; }
.cf-cap img { width: clamp(24px, 4vw, 58px); aspect-ratio: 1; object-fit: contain; filter: drop-shadow(0 4px 10px rgba(0,0,0,.7)); }
.cf-cap b { font: 900 clamp(17px, 2.1vw, 32px)/1 var(--display); font-variant-numeric: tabular-nums; }
.cf-cap i, .cf-t i { font: 700 12px var(--body); font-style: normal; } .cf .up { color: #58dd97; } .cf .dn { color: #ff8f84; }
.cf-col > span { border-top: 3px solid var(--c); padding: 6px 0 0; text-align: center; font-size: clamp(11px, 1vw, 14px); font-weight: 700; white-space: nowrap; }
.cf-col > span small { color: var(--muted); font-size: .85em; }
.cf-col.out { opacity: .38; filter: grayscale(1); }
.cf.enter .cf-bar { animation: cfRise .9s cubic-bezier(.16,.9,.25,1) both; } .cf.enter .cf-cap { animation: cfIn .5s .45s both; }
@keyframes cfRise { from { height: 5px; } } @keyframes cfIn { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .cf.enter .cf-bar, .cf.enter .cf-cap { animation: none; } .cf-bar { transition: none; } }
.cf-what { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-top: 18px; font-size: 14px; }
.cf-wi { display: inline-flex; border-radius: 10px; overflow: hidden; background: rgba(0,0,0,.5); }
.cf-wi button { display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 4px 11px; border: 0; background: none; color: var(--ink-soft); font-weight: 700; cursor: pointer; }
.cf-wi button + button { border-left: 1px solid var(--hair); } .cf-wi img { width: 20px; height: 20px; object-fit: contain; }
.cf-wi button:hover { background: rgba(255,255,255,.07); } .cf-wi button[aria-pressed="true"] { background: color-mix(in srgb, var(--c) 68%, #000); color: #fff; }
.cf-jump { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
.cf-jump button, .cf-jump a, .cf-btn { min-height: 44px; display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 10px; border: 0; background: rgba(255,255,255,.1); color: var(--ink); font: 700 15px var(--body); cursor: pointer; text-decoration: none; }
.cf-jump button:hover, .cf-jump a:hover, .cf-btn:hover { background: rgba(255,255,255,.17); }
.cf-jump button:first-child, .cf-btn.gold { background: var(--g); color: #241602; } .cf-jump button:first-child:hover, .cf-btn.gold:hover { background: #ffd071; }
.cf-jump a { margin-left: auto; background: none; color: var(--muted); } .cf-btn[disabled] { opacity: .4; cursor: default; }
.cf-text { border: 0; background: none; padding: 8px 0; min-height: 40px; color: var(--g); font-weight: 700; font-size: 14.5px; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(242,184,64,.4); }
.cf-h { margin-bottom: 18px; } .cf-h h2 { font-size: clamp(34px, 4vw, 54px); line-height: 1; color: #fff3d6; } .cf-h p { margin-top: 8px; color: var(--ink-soft); max-width: 72ch; line-height: 1.55; }
.cf-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 32px; margin-bottom: 22px; }
.cf-tools > div > span { display: block; font-size: 13px; color: var(--muted); font-weight: 600; } .cf-tools > div > b { font: 900 25px/1.1 var(--display); font-variant-numeric: tabular-nums; }
.cf-btns { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.cf-note { min-height: 24px; margin-top: 12px !important; color: var(--g); font-weight: 600; overflow-wrap: anywhere; }
.cf-bk { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.18fr) repeat(3, minmax(0, 1fr)); min-height: 520px; --gap: 22px; column-gap: var(--gap); }
.cf-c { display: flex; flex-direction: column; justify-content: space-around; position: relative; }
.cf-c .cf-node { position: relative; } .cf-c.l .cf-node::after, .cf-c.r .cf-node::after { content: ""; position: absolute; top: calc(50% + 10px); width: var(--gap); border-top: 2px solid rgba(242,184,64,.38); }
.cf-c.l .cf-node::after { left: 100%; } .cf-c.r .cf-node::after { right: 100%; }
.cf-c.qf .cf-node::after { width: calc(var(--gap) / 2); }
.cf-c.qf::after { content: ""; position: absolute; top: calc(25% + 10px); bottom: calc(25% - 10px); border-left: 2px solid rgba(242,184,64,.38); }
.cf-c.qf.l::after { left: calc(100% + var(--gap) / 2 - 1px); } .cf-c.qf.r::after { right: calc(100% + var(--gap) / 2 - 1px); }
.cf-c.sf .cf-node::before { content: ""; position: absolute; top: calc(50% + 10px); width: calc(var(--gap) / 2); border-top: 2px solid rgba(242,184,64,.38); } .cf-c.sf.l .cf-node::before { right: 100%; } .cf-c.sf.r .cf-node::before { left: 100%; }
.cf-c.mid { justify-content: center; } .cf-c.mid .cf-node { margin-bottom: 0; } .cf-c.mid .cf-champ { position: absolute; left: 0; right: 0; bottom: calc(50% + 74px); }
.cf-nh { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 8px; min-height: 20px; font-size: 12px; color: var(--muted); padding: 0 2px 4px; } .cf-nh b { color: var(--g); font-weight: 700; }
.cf-live { color: var(--rose); font-style: normal; font-weight: 700; }
.cf-row { position: relative; display: flex; align-items: center; gap: 7px; width: 100%; height: 46px; padding: 0 10px; border: 0; background: linear-gradient(90deg, color-mix(in srgb, var(--c) 30%, #0e1524) var(--p), #0e1524 var(--p)); color: var(--ink); cursor: pointer; text-align: left; overflow: hidden; }
.cf-nh + .cf-row { border-radius: 10px 10px 0 0; margin-bottom: 2px; } .cf-row + .cf-row { border-radius: 0 0 10px 10px; }
.cf-row small { width: 15px; text-align: center; font-size: 12px; font-weight: 700; color: rgba(233,237,243,.7); } .cf-row img { width: 27px; height: 27px; object-fit: contain; flex: none; } .cf-row b { font: 800 19px var(--display); letter-spacing: .01em; } .cf-row em { margin-left: auto; font-style: normal; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; color: rgba(233,237,243,.85); }
.cf-row:not(:disabled):hover { filter: brightness(1.35); } .cf-row:disabled { cursor: default; }
.cf-row.on { background: linear-gradient(100deg, color-mix(in srgb, var(--c) 72%, #000), color-mix(in srgb, var(--c) 46%, #000)); color: #fff; box-shadow: inset 4px 0 0 var(--g); } .cf-row.on em, .cf-row.on small { color: #fff; }
.cf-row.lost { opacity: .5; } .cf-row.lost b { text-decoration: line-through; } .cf-row.hit em::after { content: " ✓"; color: #7cf0b2; } .cf-row.miss em::after { content: " ✕"; color: #ffb1a8; }
.cf-row.empty { background: #0b111d; cursor: default; color: var(--faint); font-size: 13px; } .cf-wrong { display: block; padding-top: 4px; color: #ff9b8f; font-size: 12px; }
.cf-champ { display: grid; justify-items: center; gap: 4px; text-align: center; background: radial-gradient(closest-side, color-mix(in srgb, var(--c) 50%, transparent), transparent); padding: 6px 0 10px; }
.cf-champ span { font-size: 13px; font-weight: 600; color: var(--ink-soft); } .cf-champ img { width: 112px; height: 112px; object-fit: contain; filter: drop-shadow(0 10px 24px rgba(0,0,0,.7)); } .cf-champ b { font: 900 34px/1 var(--display); color: #fff3d6; text-transform: uppercase; } .cf-champ.none { background: none; } .cf-champ.none b { font-size: 24px; color: var(--faint); text-transform: none; }
.cf-stack h3 { font-size: 25px; margin: 22px 0 10px; display: flex; justify-content: space-between; align-items: baseline; } .cf-stack h3 small { font: 600 13px var(--body); color: var(--muted); } .cf-sg { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 14px; } .cf-stack .cf-row { height: 50px; } .cf-stack .cf-champ { margin-top: 24px; }
.cf-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr)); gap: 20px; }
.cf-card, .cf-lab { border-radius: 16px; overflow: hidden; background: #0e1524; display: flex; flex-direction: column; }
.cf-face { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; padding: 22px 14px 18px; background: radial-gradient(70% 110% at 0% 20%, color-mix(in srgb, var(--a) 62%, transparent), transparent 75%), radial-gradient(70% 110% at 100% 20%, color-mix(in srgb, var(--h) 62%, transparent), transparent 75%), linear-gradient(90deg, var(--ad), #0a0f1a 48% 52%, var(--hd)); }
.cf-side { display: grid; justify-items: center; text-align: center; gap: 3px; min-width: 0; } .cf-side img { width: clamp(64px, 18vw, 92px); height: clamp(64px, 18vw, 92px); object-fit: contain; filter: drop-shadow(0 8px 16px rgba(0,0,0,.6)); } .cf-side b { font: 900 26px/1 var(--display); color: #fff; margin-top: 6px; } .cf-side span { font-size: 13px; color: rgba(255,255,255,.82); }
.cf-vs { display: grid; justify-items: center; gap: 2px; padding: 0 6px; text-align: center; } .cf-vs strong { font: 900 30px/1 var(--display); color: #fff3d6; white-space: nowrap; font-variant-numeric: tabular-nums; } .cf-vs i { font-style: normal; opacity: .6; } .cf-vs span { font-size: 13px; font-weight: 600; color: rgba(255,255,255,.88); white-space: nowrap; }
.cf-split { position: relative; display: flex; gap: 3px; height: 32px; background: #0e1524; } .cf-split i { background: color-mix(in srgb, var(--a) 78%, #000); } .cf-split u { flex: 1; background: color-mix(in srgb, var(--h) 78%, #000); } .cf-split b { position: absolute; top: 5px; left: 12px; font: 900 20px/1.1 var(--display); color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.8); } .cf-split b + b { left: auto; right: 12px; }
.cf-body { padding: 18px 18px 10px; display: flex; flex-direction: column; flex: 1; }
.cf-verdict { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 12px; } .cf-verdict span { flex-basis: 100%; font-size: 13px; font-weight: 600; color: var(--muted); } .cf-verdict strong { font: 900 40px/1 var(--display); text-transform: uppercase; } .cf-verdict em { font-style: normal; font-weight: 700; color: var(--ink-soft); } .cf em.hit { color: #58dd97; font-style: normal; } .cf em.miss { color: #ff8f84; font-style: normal; }
.cf-body dl { display: flex; flex-wrap: wrap; gap: 10px 26px; margin: 16px 0 0; } .cf-body dt { font-size: 12.5px; color: var(--muted); font-weight: 600; } .cf-body dd { margin: 1px 0 0; font-weight: 700; font-size: 15px; }
.cf-body .cf-play { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin-top: 16px; padding: 10px 14px; border-radius: 10px; background: var(--g); color: #241602; } .cf-play span { font-size: 13px; font-weight: 600; } .cf-play b { font-size: 16px; }
.cf-body ul { margin: 16px 0 8px; padding: 14px 0 0 18px; border-top: 1px solid var(--hair); color: var(--ink-soft); font-size: 14.5px; line-height: 1.5; } .cf-body li + li { margin-top: 5px; } .cf-body .cf-text { align-self: flex-start; margin-top: auto; }
.cf-tw { overflow-x: auto; } .cf-t { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; min-width: 640px; } .cf-t thead th { text-align: left; font-size: 13px; font-weight: 600; color: var(--muted); padding: 6px 12px; } .cf-t tbody tr { border-top: 1px solid var(--hair); } .cf-t tbody th, .cf-t td { padding: 9px 12px; text-align: left; font-weight: 600; white-space: nowrap; }
.cf-t tbody th { display: flex; align-items: center; gap: 10px; box-shadow: inset 3px 0 0 var(--c); } .cf-t th small { width: 18px; color: var(--muted); text-align: right; } .cf-t th img { width: 32px; height: 32px; object-fit: contain; } .cf-t th span b { display: block; font: 800 20px/1.05 var(--display); } .cf-t em { font-style: normal; font-size: 12.5px; color: var(--muted); font-weight: 500; }
.cf-t td.wide { width: 32%; } .cf-t td.wide b { font: 900 22px var(--display); margin-right: 8px; } .cf-meter { display: inline-block; vertical-align: middle; width: calc(100% - 112px); height: 14px; margin-right: 12px; } .cf-meter u { display: block; height: 100%; min-width: 2px; border-radius: 3px; background: var(--c); } .cf-t tr.out { opacity: .45; }
.cf-lab { max-width: 860px; } .cf-face.big { padding-block: 28px; } .cf-lab select { width: min(100%, 210px); min-height: 44px; margin-top: 8px; padding: 6px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,.25); background: rgba(0,0,0,.6); color: #fff; font: 700 16px var(--body); } .cf-lab .cf-side strong { font: 900 64px/1 var(--display); color: #fff3d6; margin-top: 8px; }
.cf-tape { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; } .cf-tape th { font-weight: 600; font-size: 14px; color: var(--ink-soft); padding: 10px 4px; } .cf-tape td { width: 27%; text-align: center; font: 800 20px var(--display); color: var(--muted); } .cf-tape td.w { color: var(--g); } .cf-tape tr + tr { border-top: 1px solid var(--hair); }
.cf-foot { padding: 44px 0 10px; color: var(--muted); font-size: 13.5px; }
@media (max-width: 700px) {
  .cf-hero { margin-inline: -16px; border-radius: 0; } .cf-next { width: 100%; } .cf-jump a { margin-left: 0; } .cf-btns { margin-left: 0; width: 100%; }
  .cf-sky { display: grid; grid-template-columns: 1fr; height: auto; gap: 7px; margin-top: 22px; } .cf-col { flex-direction: row-reverse; align-items: center; gap: 10px; } .cf-col > span { width: 62px; flex: none; border: 0; padding: 0; text-align: left; font-size: 14px; }
  .cf-tower { flex-direction: row-reverse; justify-content: flex-end; align-items: center; padding: 0 92px 0 0; min-height: 30px; } .cf-cap { margin: 0 -92px 0 0; padding: 0 0 0 8px; display: flex; align-items: center; gap: 7px; width: 92px; flex: none; } .cf-cap img { width: 27px; } .cf-cap b { font-size: 20px; } .cf-bar { width: var(--h); min-width: 4px; height: 24px !important; min-height: 0; border-radius: 0 5px 5px 0; background: linear-gradient(270deg, var(--c), color-mix(in srgb, var(--c) 45%, #070b14)); transition: width .7s; }
  .cf.enter .cf-bar { animation-name: cfRiseW; } .cf-what > b { flex-basis: 100%; } .cf-t td:nth-child(5), .cf-t thead th:nth-child(5) { display: none; } .cf-t { min-width: 560px; }
}
@keyframes cfRiseW { from { width: 4px; } }`;

  window.renderCfp = function () {
    if (!$id("cfpCss")) { const s = document.createElement("style"); s.id = "cfpCss"; s.textContent = CSS; document.head.appendChild(s); }
    const root = $id("cfpSection");
    if (C) render();
    const stale = !window.__cfpAt || Date.now() - window.__cfpAt > 10 * 60000;
    if (!stale || window.__cfpBusy) return;
    window.__cfpBusy = true;
    fetch("/data/cfp.json?t=" + Math.floor(Date.now() / 300000)).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
      C = d; BY = {}; C.teams.forEach((t) => { BY[t.id] = t; });
      window.__cfpAt = Date.now();
      if (view === "cfp") render();
    }).catch((e) => { console.warn("cfp", e); if (!C && root) root.innerHTML = `<div class="empty">The playoff numbers didn't load. Check your connection and open this page again.</div>`; })
      .then(() => { window.__cfpBusy = false; });
  };
})();
