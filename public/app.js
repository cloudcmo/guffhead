// Guffhead: the page. The back room of a 1970s pub. Routes: #/  #/game/:id  #/replay/:id  #/league  #/logbook  #/record
import { needWords, rankOf, isMagic, describeRules, DEFAULTS, IDLE_CHOICES, MAX_PLAYERS, sortCards } from "./rules.js";
import { comment, describe, weight, room, say, cardName, pluralOf, aCard, helloLine, wearingLine } from "./lines.js";
import { pick as pickPaper } from "./wallpaper.js";
import { svg as boardSvg, png as boardPng } from "./poster.js";
import { at as replayAt, steps as replaySteps, canReplay } from "./replay.js";
import { reel } from "./highlights.js";

import { BUILD } from "./build.js";
export { BUILD };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const reduced = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const seedOf = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
const HOUSE = ["guffbot", "msguffbot"];
const isHouse = (p) => HOUSE.includes(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const XMAS = new Date().getMonth() === 11;      // every Guff game dresses up for the whole of December

const S = {
  token: store.get("gh:token"),
  me: store.get("gh:me"),
  looks: {}, opponents: [], house: [], games: [], push: false,
  theme: "clean",   // one look since 27 Nov 2026 (the calm one); the 70s pub and 90s Britpop looks are retired
  G: null,            // the game on screen (the latest view from the server)
  evs: [],            // every event of that game we know about
  here: [],           // who else is at the table right now
  sel: [],            // cards picked to play
  six: null,          // the swap: the three picked to go face up
  poll: 0, lastHere: 0, chatId: 0, chat: [],
  tips: store.get("gh:tips") === true,   // off unless you ask (Carl, 15 Nov 2026: stop giving tips away for free)
  talk: store.get("gh:talk") !== false,
  playing: false,     // the catch-up is running
  skip: false,
  busy: false,
  doing: {},          // what the others at the table are doing (looking, picking)
  tab: null,          // the open tab under your hand: chat | log | rules | table
};

/* ---------- small comforts: haptics, the app badge, the tab title ---------- */
const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch {} };   // Android only; iPhones ignore it
function badge(n) {
  document.title = n ? `(${n}) Your go · Guffhead` : "Guffhead";
  try { if (navigator.setAppBadge) { if (n) navigator.setAppBadge(n).catch(() => {}); else if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } } catch {}
  const t = document.querySelector('#bottomnav [data-tab="tables"]');
  if (t) { let c = t.querySelector(".count"); if (n) { if (!c) { c = document.createElement("span"); c.className = "count"; t.appendChild(c); } c.textContent = n; } else if (c) c.remove(); }
}
const waitingOnMe = (games) => (games || []).filter((g) => g.status === "playing" && g.myGo).length;

/* ---------- api ---------- */
async function api(path, opts = {}) {
  let r;
  try {
    r = await fetch(`/api${path}`, { method: opts.method || "GET", headers: { "Content-Type": "application/json", ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch { throw new Error("Couldn't reach the pub. Check your signal and try again."); }
  const b = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token) { logout(); throw new Error("Please log in again"); }
  if (!r.ok) { const e = new Error(b.error || `Error ${r.status}`); e.status = r.status; throw e; }
  if (b.looks) Object.assign(S.looks, b.looks);
  if (b.build && b.build !== BUILD) offerUpdate(b.build, b.note);
  return b;
}

/** The server is on a newer version than this page: a bar to tap, never a forced reload mid-go. */
function offerUpdate(build, note) {
  if ($("update")) return;
  const bar = document.createElement("button");
  bar.id = "update";
  bar.className = "update";
  bar.innerHTML = `<span class="pint">🍺</span><span><b>Fresh round poured</b><small>${esc(note || "A new version of Guffhead is ready.")} Tap to update.</small></span>`;
  bar.onclick = () => { bar.classList.add("going"); location.reload(); };
  document.body.appendChild(bar);
}
function toast(msg, ms = 2800) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms);
}
function logout() {
  S.token = null; S.me = null; store.del("gh:token"); store.del("gh:me");
  route();
}

/* ---------- faces ---------- */
/* The 70s back-room look (Carl, 10 Nov 2026): GuffBot in a tweed flat cap; Ms GuffBot in a knotted hanky with a
   cigarette on the go. In December the Santa hat takes over, as in every Guff game. Drawn over the 128px picture. */
const CAP = `<g class="cap"><defs><pattern id="tweed" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#7B6646"/><path d="M0 0 h6 M0 3 h6" stroke="#5E4C32" stroke-width="1.2"/></pattern></defs>
  <path d="M27 42 C26 22 50 12 72 12 C94 12 106 24 104 40 C92 44 40 46 27 42 Z" fill="url(#tweed)" stroke="#3E3121" stroke-width="2"/>
  <path d="M16 46 C24 36 66 34 86 40 C72 50 30 54 16 46 Z" fill="#5E4C32" stroke="#3E3121" stroke-width="2"/>
  <circle cx="66" cy="14" r="3" fill="#5E4C32"/></g>`;
const HANKY = `<g class="hanky"><path d="M24 42 C22 18 106 18 104 42 C88 46 40 46 24 42 Z" fill="#FFFFFF" stroke="#8F8775" stroke-width="2.4"/>
  <path d="M44 24 C52 32 76 32 84 24 M38 34 C56 40 72 40 90 34" stroke="#D8D1C2" stroke-width="2" fill="none"/>
  ${[[24, 42], [104, 42], [38, 22], [90, 22]].map(([x, y]) => `<g transform="translate(${x} ${y})"><circle r="5" fill="#F7F4EC" stroke="#B9B2A2" stroke-width="1.6"/><path d="M2 3 l6 7 M-2 3 l-4 8" stroke="#B9B2A2" stroke-width="2.4" stroke-linecap="round"/></g>`).join("")}</g>`;
const FAG = `<g class="fag"><g transform="rotate(16 86 95)"><rect x="84" y="92" width="30" height="5.5" rx="1.5" fill="#FBFAF6" stroke="#BDB6A6" stroke-width=".8"/><rect x="84" y="92" width="8" height="5.5" rx="1.5" fill="#D9A55A"/><rect x="111" y="92" width="4" height="5.5" rx="1" fill="#E5482B"/></g>
  <path class="smoke" d="M117 100 C111 92 121 86 115 78 C109 70 119 64 113 56" stroke="#D8D8D8" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".75"/></g>`;

/* The other looks (11 Nov 2026). The 90s: GuffBot in a bucket hat, Ms GuffBot in a bandana. 2030: GuffBot in a
   beanie, Ms GuffBot with her sunglasses pushed up. */
const BUCKET = `<g class="bucket"><path d="M34 40 C34 13 94 13 94 40 Z" fill="#23305A" stroke="#11182E" stroke-width="2"/><path d="M36 33 C56 30 72 30 92 33" stroke="#3A4A7C" stroke-width="2" fill="none"/>
  <path d="M12 45 C28 34 100 34 116 45 C104 54 24 54 12 45 Z" fill="#2C3A6A" stroke="#11182E" stroke-width="2"/></g>`;
const BANDANA = `<g class="bandana"><path d="M24 40 C22 15 106 15 104 40 C88 45 40 45 24 40 Z" fill="#D7263D" stroke="#8E1424" stroke-width="2"/>
  ${[[44, 28], [64, 22], [84, 28], [54, 36], [76, 36], [96, 34]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#fff"/>`).join("")}
  <path d="M102 37 l16 5 l-7 11 Z M102 37 l13 -6 l3 12 Z" fill="#D7263D" stroke="#8E1424" stroke-width="1.6"/></g>`;
const BEANIE = `<g class="beanie"><path d="M27 44 C25 8 103 8 101 44 Z" fill="#2F5D46"/>${[38, 50, 64, 78, 90].map((x) => `<path d="M${x} ${x === 64 ? 12 : 16} V36" stroke="#24493A" stroke-width="2.4"/>`).join("")}
  <rect x="23" y="34" width="82" height="15" rx="7" fill="#24493A"/>${[32, 44, 56, 68, 80, 92].map((x) => `<path d="M${x} 36 V47" stroke="#1C3A2E" stroke-width="2"/>`).join("")}</g>`;
const SHADES = `<g class="shades"><path d="M28 21 L18 28 M100 21 L110 28" stroke="#16171A" stroke-width="3" stroke-linecap="round"/><rect x="28" y="12" width="32" height="17" rx="8" fill="#16171A"/><rect x="68" y="12" width="32" height="17" rx="8" fill="#16171A"/>
  <path d="M60 19 H68" stroke="#16171A" stroke-width="3"/><path d="M33 16 l8 0 M73 16 l8 0" stroke="#5A5E6A" stroke-width="2" stroke-linecap="round"/></g>`;
const HATS = { pub: { gb: CAP, ms: HANKY + FAG }, britpop: { gb: BUCKET, ms: BANDANA }, clean: { gb: BEANIE, ms: SHADES } };
const hatFor = (pid) => (XMAS ? SANTA : (HATS[S.theme] || HATS.pub)[pid === "msguffbot" ? "ms" : "gb"]);
const SANTA = `<g transform="translate(64 6)"><path d="M-40 14 C-30 -24 26 -34 44 -6 L52 16 Z" fill="#C8252C"/><circle cx="50" cy="16" r="9" fill="#fff"/><rect x="-46" y="8" width="96" height="14" rx="7" fill="#fff"/></g>`;
const lookOf = (pid) => window.Avatar.lookOf(pid, S.looks[pid]);
/** A head, with the 💩 sitting on it if they're the reigning Guffhead. drop: it lands now (the moment they lose). */
function headOf(pid, size = 36, poo = false, drop = false) {
  const h = bareHead(pid, size);
  if (!poo) return h;
  return `<span class="hw" style="--s:${size}px">${h}<i class="pooh${drop ? " drop" : ""}" title="The reigning Guffhead">💩</i></span>`;
}
function bareHead(pid, size) {
  if (isHouse(pid)) {
    const ms = pid === "msguffbot";
    return `<svg class="avatar house${ms ? " ms" : ""}" viewBox="-4 -8 136 136" width="${size}" height="${size}" role="img" aria-label="${nameOf(pid)}"><image href="guffbot.webp" x="0" y="0" width="128" height="128"/>${hatFor(pid)}</svg>`;
  }
  return window.Avatar.svg(lookOf(pid), size, { label: nameOf(pid), xmas: XMAS });
}
function figureOf(seedKey, pid, size = 130, poo = false, drop = false) {
  const f = bareFigure(seedKey, pid, size);
  return poo ? `<span class="hw fig" style="--s:${size}px">${f}<i class="pooh${drop ? " drop" : ""}">💩</i></span>` : f;
}
/* Down the pub (Carl, 10 Nov 2026): wide collars, paisley, kipper ties, diamond jumpers and car coats with a pint;
   maxi dresses, jumpsuits and go-go boots with a cocktail and an umbrella. pubwear.js draws them; the outfit is
   seeded by the game, so it's the same on every phone and different next game. */
const HEADBOX = "translate(56 -6) translate(64 112) scale(1.12) translate(-64 -112)";
const dressOf = (pid) => (pid === "guffbot" ? "lads" : pid === "msguffbot" ? "ladies" : (S.looks[pid] && S.looks[pid].dress) || "any");
function skinOf(look) { const k = window.Avatar.PARTS.skin.find((x) => x.id === look.skin); return k ? k.hex : undefined; }
function dressed(pid, seed, size, o = {}) {
  if (!window.Pub) return null;
  if (pid === "guffbot") return window.Pub.guffbot(seed, size, { hat: hatFor(pid), era: S.theme });
  if (pid === "msguffbot") return window.Pub.ms(seed, size, { hat: hatFor(pid), era: S.theme });
  const look = lookOf(pid);
  return window.Pub.wear(seed, size, window.Avatar.head(look, { transform: HEADBOX, xmas: XMAS }), { pref: o.pref || dressOf(pid), era: S.theme, skin: skinOf(look), label: nameOf(pid) });
}
function bareFigure(seedKey, pid, size) {
  const seed = seedOf(`${seedKey}:${pid}`);
  const pub = dressed(pid, seed, size);
  if (pub) return pub;
  if (pid === "guffbot" && window.Jumper) return window.Jumper.svg(seed, size);
  if (pid === "msguffbot" && window.Jumper && window.Jumper.ms) return window.Jumper.ms(seed, size);
  return window.Avatar.figure(lookOf(pid), seed, size, { label: nameOf(pid), xmas: XMAS });
}
function nameOf(pid) {
  if (pid === "guffbot") return "GuffBot";
  if (pid === "msguffbot") return "Ms GuffBot";
  if (S.G && S.G.names && S.G.names[pid]) return S.G.names[pid];
  if (S.me && pid === S.me.id) return S.me.name;
  const o = S.opponents.find((x) => x.id === pid);
  return o ? o.name : pid;
}
const you = (pid) => (S.me && pid === S.me.id ? "You" : nameOf(pid));
const namesFor = (G) => ({ ...G.names, [S.me.id]: "You" });
const tonight = () => new Date().toISOString().slice(0, 10);

/* ---------- cards ---------- */
const SUIT = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RANK = { T: "10" };
const MAGIC_MARK = (c, s) => {
  const r = rankOf(c);
  if (!s || !isMagic(r, s)) return "";
  const m = r === 10 ? ["🔥", "Burns the pile"] : r === 2 ? ["↺", "Resets the pile"] : ["👻", "Invisible"];
  return `<u class="mark" title="${m[1]}">${m[0]}</u>`;
};
/** One card. o: { size: 'lg'|'md'|'sm'|'xs', sel, tap, dim, cls, s (house rules, for the magic marks) } */
function card(c, o = {}) {
  if (!c) return back(o);
  const r = RANK[c[0]] || c[0];
  const red = c[1] === "H" || c[1] === "D";
  const face = "JQK".includes(c[0]);
  const mid = face ? `<em class="face">${r}</em>` : c[0] === "A" ? `<em class="ace">${SUIT[c[1]]}</em>` : `<em>${SUIT[c[1]]}</em>`;
  return `<span class="card ${o.size || "md"}${red ? " red" : ""}${o.sel ? " sel" : ""}${o.dim ? " dim" : ""}${o.cls ? " " + o.cls : ""}"${o.tap ? ` data-card="${c}" role="button" tabindex="0"` : ""} aria-label="${r} of ${({ S: "spades", H: "hearts", D: "diamonds", C: "clubs" })[c[1]]}"><b>${r}<i>${SUIT[c[1]]}</i></b>${mid}${MAGIC_MARK(c, o.s)}</span>`;
}
function back(o = {}) {
  return `<span class="card back ${o.size || "md"}${o.cls ? " " + o.cls : ""}"${o.tap != null ? ` data-down="${o.tap}" role="button" tabindex="0"` : ""} aria-label="A face-down card"><img src="guffbot.webp" alt=""></span>`;
}

/* ---------- sound: cards on the table, and the burn ---------- */
let actx = null;
function noise(len, freq, q, gain, when = 0) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime + when;
    const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * len), actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / d.length, 3);
    const src = actx.createBufferSource(); src.buffer = buf;
    const f = actx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = actx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(actx.destination); src.start(t);
  } catch {}
}
const sound = { on: store.get("gh:sound") === true };   // off unless switched on (Carl, 10 Nov 2026)
const snap = (n = 1) => { if (sound.on) for (let i = 0; i < n; i++) noise(0.05, 2600 + Math.random() * 800, 1.2, 0.5, i * 0.07); };
const whoosh = () => { if (sound.on) { noise(0.6, 500, 0.6, 0.9); noise(0.4, 1400, 0.8, 0.4, 0.1); } };
const shuffleSound = () => { if (sound.on) for (let i = 0; i < 10; i++) noise(0.03, 3000, 1, 0.3, i * 0.035); };

/* ---------- the wallpaper: 70s flock or circles, the same for everyone at a table, a fresh one at the bar ---------- */
const BAR_SEED = Math.floor(Math.random() * 1e9);
function paper(seed) {
  S.paperSeed = seed;
  const p = pickPaper(seed, S.theme);
  // the calm look (27 Nov 2026) has no wallpaper: a plain oat page (deep slate-green in the evening)
  document.body.style.background = "var(--night)"; document.body.dataset.paper = "calm";
  if (true) return p;
  document.body.dataset.paper = p.id;
  // a calming wash over the 70s and 90s papers (Carl, 13 Nov 2026: "mute the severity of the wallpapers. They are too
  // distracting"): the pattern and the era still show through, as a quiet tone-on-tone texture
  const dim = { pub: "linear-gradient(rgba(26, 24, 30, .8), rgba(26, 24, 30, .8)), ",
    britpop: "linear-gradient(rgba(14, 22, 51, .8), rgba(14, 22, 51, .8)), ", clean: "" }[S.theme] ?? "";
  document.body.style.background = `${dim}${p.css}`;
  document.body.style.backgroundAttachment = "fixed";
  return p;
}

/* ---------- routing ---------- */
function route() {
  clearInterval(S.poll); S.poll = 0;
  document.body.classList.remove("fit"); S.sheet = false; S.autoMenu = false; { const cp = document.getElementById("chatpill"); if (cp) cp.remove(); if (S.chatObs) S.chatObs.disconnect(); S.chatSeen = false; S.chatAll = false; }
  const h = location.hash || "#/";
  // a fresh greeting each time you come back to your tables (but not on every refresh while you're there)
  if (h !== S.lastRoute) { if (h === "#/" || h === "") S.hello = null; S.lastRoute = h; }
  const gm = h.match(/^#\/(game|replay|highlights)\/([a-z0-9]{6})/);
  paper(gm ? seedOf(gm[2]) : BAR_SEED);
  nav(h);
  stopIdle();
  if (!gm || gm[1] !== "game") S.pubTried = null;   // a fresh chance of pub life next time you sit down
  const nt = $("nexttoast"); if (nt) nt.remove();
  let m;
  if ((m = h.match(/^#\/join\/([a-z0-9]{8})/))) return renderJoin(m[1]);
  if ((m = h.match(/^#\/highlights\/([a-z0-9]{6})/))) return renderHighlights(m[1]);   // no login needed: it's for sharing
  if (!S.token) return renderLogin();
  if ((m = h.match(/^#\/game\/([a-z0-9]{6})/))) return openGame(m[1]);
  if ((m = h.match(/^#\/replay\/([a-z0-9]{6})/))) return renderReplay(m[1]);
  if (h === "#/stats") { location.replace(`#/${S.me && S.me.guest ? "record" : store.get("gh:stats") || "league"}`); return; }
  if (h === "#/record") return renderRecord();
  if (h === "#/admin") return renderAdmin();
  if (h === "#/league") return renderLeague();
  if (h === "#/logbook") return renderLogbook();
  S.G = null;
  renderLobby();
}
window.addEventListener("hashchange", route);

/** The bottom tabs (as CountGuff and Words and Guff): Tables, the 💩 league, the Logbook, your record. Not on a
 *  game page, where the cards need the room; there a small "Tables" link sits in the header instead. */
function nav(h) {
  const inGame = /^#\/(game|replay|highlights)\//.test(h);
  const bn = $("bottomnav"), back = $("backlink");
  if (bn) {
    bn.hidden = !S.token || inGame;
    document.body.classList.toggle("tabs", !bn.hidden);
    // three tabs (Carl, 15 Nov 2026): Play (your games), the big + (invite or deal), Stats (recent, league, your numbers)
    const raw = h === "#/" || h === "" || h === "#" ? "tables" : h.replace("#/", "");
    const which = ["league", "logbook", "record", "stats"].includes(raw) ? "stats" : raw;
    bn.querySelectorAll("a").forEach((a) => a.classList.toggle("on", a.dataset.tab === which));
  }
  if (back) back.hidden = !S.token || !inGame;
  badge(waitingOnMe(S.games));
}

/* ---------- the door (open to anyone, Carl, 14 Nov 2026) ----------
   Strangers play straight away with a first name: GuffBot and Ms GuffBot are always in, and they can invite a
   friend. The regulars log in below as before. A free Cloudflare bot check sits in front when it's switched on. */
let TS = { key: null, token: null, id: null };
async function botCheck(el) {
  TS.token = null;
  if (!TS.key || !el) return;
  if (!window.turnstile) await new Promise((res) => { const sc = document.createElement("script"); sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
  if (!window.turnstile) return;
  try { TS.id = window.turnstile.render(el, { sitekey: TS.key, size: "flexible", appearance: "interaction-only", callback: (t) => { TS.token = t; }, "expired-callback": () => { TS.token = null; } }); } catch {}
}
const resetBotCheck = () => { try { if (window.turnstile && TS.id != null) window.turnstile.reset(TS.id); } catch {} TS.token = null; };
async function renderLogin() {
  $("app").innerHTML = `
    <section class="door">
      <div class="doorhero">
        <div class="doorman">${dressed("guffbot", seedOf(tonight()), 150) || headOf("guffbot", 110)}</div>
        <div><h1 class="doortitle logo" aria-label="Guffhead">Guff<i class="logopoo" aria-hidden="true">💩</i>Head</h1><p class="doorsub">S***head, the card game, on your phone. Play GuffBot now, then take on your mates at your own pace.</p></div>
      </div>
      <form id="walkinForm" class="card-panel form walkin" autocomplete="on">
        <h2>New here? Play now</h2>
        <label>Your first name <input id="wname" maxlength="20" autocomplete="given-name" autocapitalize="words" placeholder="First name" required></label>
        <div id="ts"></div>
        <button class="btn gold big" type="submit" id="walkinBtn">Deal me in ▸</button>
        <p class="small soft">No email, no password. You'll play GuffBot and Ms GuffBot first, and you can invite a friend from your games.</p>
        <p class="err" id="walkinErr" hidden></p>
      </form>
      <details class="card-panel regulars"${store.get("gh:was-regular") ? " open" : ""}><summary>Got a Guff login?</summary>
      <form id="loginForm" class="form" autocomplete="on">
        <label>Name <input id="name" name="username" autocomplete="username" autocapitalize="none" required></label>
        <label>PIN <input id="pin" name="password" type="password" inputmode="numeric" autocomplete="current-password" required></label>
        <details><summary>In a private league?</summary><label>League code <input id="league" autocapitalize="characters"></label></details>
        <button class="btn gold" type="submit">Pull up a stool</button>
        <p class="err" id="loginErr" hidden></p>
      </form></details>
      <details class="howto"><summary>How to play</summary><p>Everyone gets three cards face down, three face up and three in hand. Play a card the same or higher than the top of the pile, or pick the whole pile up. Get rid of all your cards. The last one holding cards is the Guffhead, and wears the 💩 until someone else loses.</p></details>
    </section>`;
  $("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("/login", { method: "POST", body: { name: $("name").value, pin: $("pin").value, league: ($("league") || {}).value || "" } });
      S.token = r.token; S.me = r.me; store.set("gh:token", r.token); store.set("gh:me", r.me); store.set("gh:was-regular", 1);
      route();
    } catch (er) { const x = $("loginErr"); x.textContent = er.message; x.hidden = false; }
  };
  $("walkinForm").onsubmit = async (e) => {
    e.preventDefault();
    const x = $("walkinErr"); x.hidden = true;
    if (TS.key && !TS.token) { x.textContent = "Just a second, checking you're not a robot…"; x.hidden = false; return; }
    $("walkinBtn").disabled = true;
    try {
      const r = await api("/walkin", { method: "POST", body: { name: $("wname").value, turnstile: TS.token } });
      S.token = r.token; S.me = r.me; store.set("gh:token", r.token); store.set("gh:me", r.me);
      location.hash = "#/"; route();
    } catch (er) { x.textContent = er.message; x.hidden = false; $("walkinBtn").disabled = false; resetBotCheck(); }
  };
  try {
    const d = await api("/door");
    TS.key = d.turnstile;
    if (!d.open) { $("walkinForm").innerHTML = `<h2>The back room's full</h2><p>We've got as many guests as the pub can hold right now. Try again in a few days, or ask a friend who plays to invite you.</p>`; return; }
    botCheck($("ts"));
  } catch {}
}

/* ---------- the lobby ---------- */
const NEW = { crew: [], rules: { ...DEFAULTS, ...(store.get("gh:rules") || {}) } };
async function renderLobby() {
  if (!S.lobbyLoaded) $("app").innerHTML = `<p class="loading">Pam is wiping down a table…</p>`;
  let r;
  try { r = await api("/me"); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  S.lobbyLoaded = true;
  S.me = r.me; S.opponents = r.opponents; S.house = r.house; S.games = r.games; S.push = r.push;
  badge(waitingOnMe(r.games));
  const hh = location.hash || "#/";
  if (hh !== "#/" && hh !== "#" && hh !== "#/new") return;
  const view = hh === "#/new" ? "new" : "play";
  const playing = r.games.filter((g) => g.status === "playing").sort((a, b) => (b.myGo - a.myGo) || (b.updated - a.updated));
  const done = r.games.filter((g) => g.status !== "playing").slice(0, 6);
  const n = NEW.crew.length;
  const R = NEW.rules;
  $("app").innerHTML = view === "new" ? `
    <section class="lobby newgame">
      <h2>Deal a game</h2>
      <div class="card-panel seat">
        <p class="small">Pick one to three to play with. GuffBot and Ms GuffBot play the moment it's their go.</p>
        <div class="chips people">
          ${S.house.map((h) => `<button class="chip person${NEW.crew.includes(h.id) ? " on" : ""}" data-crew="${h.id}" title="${esc(h.blurb)}">${headOf(h.id, 28)}${esc(h.name)}</button>`).join("")}
          ${S.opponents.map((o) => `<button class="chip person${NEW.crew.includes(o.id) ? " on" : ""}" data-crew="${esc(o.id)}">${headOf(o.id, 28)}${esc(o.name)}${o.guest ? ` <small class="guesttag">guest</small>` : ""}</button>`).join("")}
        </div>
        <details class="rules"${store.get("gh:rulesOpen") ? " open" : ""}>
          <summary>House rules <span class="soft">${esc(rulesShort(R))}</span></summary>
          <h4 class="rulehead">The cards</h4>
          <div class="rulegrid">
            ${toggle("twoReset", "2 goes on anything and resets the pile", R.twoReset)}
            ${toggle("tenBurn", "10 burns the pile (you go again)", R.tenBurn)}
            ${toggle("fourBurn", "Four of a kind burns the pile", R.fourBurn)}
            ${choice("seven", "7", [["off", "Just a 7"], ["reverse", "Reverses play"], ["lower", "Next plays 7 or lower"]], R.seven)}
            ${choice("eight", "8", [["off", "Just an 8"], ["skip", "Skips the next player"]], R.eight)}
            ${choice("three", "3", [["off", "Just a 3"], ["invisible", "Invisible"]], R.three)}
            ${toggle("pickUpAnyTime", "You may pick up the pile even when you could play", R.pickUpAnyTime)}
          </div>
          <h4 class="rulehead">The pace</h4>
          <div class="rulegrid">
            ${choice("idleHours", "If someone leaves their go", IDLE_CHOICES.map((h) => [String(h), h ? `GuffBot plays it after ${h} hours` : "Wait for ever"]), String(R.idleHours))}
          </div>
          <button class="linkish" id="rulesReset">Back to the usual rules</button>
        </details>
        <button class="btn gold" id="deal" ${n >= 1 && n <= MAX_PLAYERS - 1 ? "" : "disabled"}>${n < 1 ? "Pick who you're playing" : n > MAX_PLAYERS - 1 ? "Three at most with you" : `Deal for ${n + 1}`}</button>
      </div>

      ${`<h2>Invite a friend</h2>
      <div class="card-panel invite">
        <p class="small">Send a link to anyone, by WhatsApp or text. They type their name and they're straight into a game with you: no login, no PIN. ${NEW.crew.filter(isHouse).length ? `${esc(NEW.crew.filter(isHouse).map(nameOf).join(" and "))} will play too.` : "Pick GuffBot or Ms GuffBot above to seat them too."} Same house rules as above. ${S.me.guest ? "" : "Guest games don't count in the 💩 league."}</p>
        <button class="btn gold" id="invite">📨 Make an invite link</button>
        <div id="inviteOut"></div>
      </div>`}

      <h2>Tell people</h2>
      <div class="card-panel">
        <p class="small">Know someone who likes S***head? Send them Guffhead. They can play GuffBot and Ms GuffBot straight away with just a first name, then take on their friends.</p>
        <button class="btn" id="shareGh">📣 Share Guffhead</button>
      </div>
      <p class="foot"><a href="https://hub.carlosfandango.net/">All the Guff games</a> · <button class="linkish" type="button" data-guff-feedback>Tell GuffBot</button> · <button class="linkish" id="logout">Go home</button>${S.me.admin ? ` · <a href="#/admin">Admin</a>` : ""}<br><small class="soft">Version ${esc(BUILD)}</small></p>
    </section>` : `
    <section class="lobby">
      <div class="welcome">
        <div class="landlord">${headOf("guffbot", 74)}</div>
        <p class="patter">"${esc(S.hello || (S.hello = helloLine(S.me.name, S.me.guest && !r.games.length)))}"</p>
      </div>
      ${S.me.walkin ? `<p class="card-panel guestnote">Welcome, ${esc(S.me.name)}. Tap the big + to deal a game against GuffBot and Ms GuffBot, or to invite a friend: if they like S***head, they'll like this. This phone remembers you.</p>` : S.me.guest ? `<p class="card-panel guestnote">You're ${esc(S.me.hostName || "a friend")}'s guest. Tap the big + to deal them another game, or to invite someone of your own. This phone remembers you.</p>` : ""}
      ${/* the "7 burns this month" news line is gone (Carl, 15 Nov 2026: too busy, and it didn't mean much) */ ""}
      ${S.me.guest ? "" : leagueSnippet(r.league)}
      <h2>Your games</h2>
      <div class="tables">${playing.length ? playing.map(tableRow).join("") : `<p class="soft">No games on. <a href="#/new">Tap + to deal one</a>.</p>`}</div>
      ${done.length && Date.now() - (done[0].finished || done[0].updated) < 2 * 86400000 ? `<a class="card-panel hlpromo" href="#/highlights/${done[0].id}"><span class="hllogo"><b>GUFF</b><span>OF THE DAY</span></span><span>📺 ${esc(done[0].loser === S.me.id ? "Relive how you became the Guffhead" : `Watch ${done[0].names[done[0].loser] || "someone"} become the Guffhead`)} ▸</span></a>` : ""}

      ${wardrobeCard()}
      ${notifyCard()}
      <details class="howto"><summary>How to play</summary>${howTo(R)}</details>
      <p class="foot"><a href="https://hub.carlosfandango.net/">All the Guff games</a> · <button class="linkish" type="button" data-guff-feedback>Tell GuffBot</button> · <button class="linkish" id="logout">Go home</button>${S.me.admin ? ` · <a href="#/admin">Admin</a>` : ""}<br><small class="soft">Version ${esc(BUILD)}</small></p>
    </section>`;
  const app = $("app");
  app.querySelectorAll("[data-crew]").forEach((b) => (b.onclick = () => { const id = b.dataset.crew; NEW.crew = NEW.crew.includes(id) ? NEW.crew.filter((x) => x !== id) : [...NEW.crew, id]; renderLobby(); }));
  app.querySelectorAll("[data-rule]").forEach((el) => (el.onchange = () => {
    const k = el.dataset.rule;
    NEW.rules[k] = el.type === "checkbox" ? el.checked : k === "idleHours" ? Number(el.value) : el.value;
    store.set("gh:rules", NEW.rules);
    renderLobby();
  }));
  const rd = app.querySelector("details.rules");
  if (rd) rd.ontoggle = () => store.set("gh:rulesOpen", rd.open);
  if ($("shareGh")) $("shareGh").onclick = async () => {
    const d = { title: "Guffhead", text: "S***head on your phone, against your friends. Free, no app to install.", url: "https://guffhead.carlosfandango.net/" };
    try { if (navigator.share) { await navigator.share(d); return; } } catch { return; }
    try { await navigator.clipboard.writeText(d.url); toast("Link copied. Paste it anywhere."); } catch { toast(d.url, 6000); }
  };
  if ($("rulesReset")) $("rulesReset").onclick = () => { NEW.rules = { ...DEFAULTS }; store.set("gh:rules", NEW.rules); renderLobby(); };
  if ($("deal")) $("deal").onclick = () => start({ players: NEW.crew, settings: NEW.rules });
  if ($("invite")) $("invite").onclick = () => makeInvite();
  wireWardrobe();
  wireLooks();
  // a guest has no PIN, so leaving really is goodbye: ask twice
  $("logout").onclick = async () => {
    if (S.me.guest && !$("logout").dataset.sure) { $("logout").dataset.sure = 1; $("logout").textContent = `Sure? Tap again. Without a login you can't come back as ${S.me.name}`; return; }
    try { await api("/logout", { method: "POST" }); } catch {} logout();
  };
  app.querySelectorAll("[data-nudge]").forEach((b) => (b.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    try { await api(`/games/${b.dataset.nudge}/nudge`, { method: "POST" }); toast("Nudged. They'll get a tap on the shoulder."); buzz(20); renderLobby(); } catch (er) { toast(er.message); }
  }));
  const nx = $("newsX");
  if (nx) nx.onclick = () => { store.set("gh:newsOff", tonight()); nx.parentElement.remove(); };
  wireNotify();
  if (!maybeLook()) maybeWelcome();
  clearInterval(S.poll);
  S.poll = setInterval(() => { if ((location.hash || "#/") === "#/" && !document.hidden && !document.activeElement.matches("select") && !$("welcome") && !$("lookpick")) renderLobby(); }, 20000);
}

/* ---------- the look (Carl, 11 Nov 2026: "Can we offer some alternate themes. Maybe a 1990s britpop era and a modern
   clean 2030 look") ---------- */
const LOOKS = [["clean", "2030", "Clean and light"], ["britpop", "1990s", "Britpop"], ["pub", "1970s", "The pub"]];
function looksCard() {
  return `<h2>The look</h2><div class="looks">${LOOKS.map(([id, name, sub]) => `<button data-look="${id}" class="${S.theme === id ? "on" : ""}" aria-pressed="${S.theme === id}"><span class="swatch ${id}"></span>${name}<small>${sub}</small></button>`).join("")}</div>
    <p class="small soft lookfoot">Just for this phone. Change it whenever you like.</p>`;
}
function setTheme(t) {
  S.theme = t;
  try { localStorage.setItem("gh-theme", t); } catch {}
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = { pub: "#1C3A2C", britpop: "#0E1633", clean: "#FBE6C8" }[t];
  paper(S.paperSeed ?? BAR_SEED);
}
function wireLooks() {
  $("app").querySelectorAll("[data-look]").forEach((b) => (b.onclick = () => { if (b.dataset.look !== S.theme) { setTheme(b.dataset.look); buzz(10); renderLobby(); } }));
}

/* ---------- the wardrobe ---------- */
const DRINKS = { pub: ["and a pint", "and a cocktail"], britpop: ["and a pint of lager", "and an alcopop"], clean: ["and a craft beer", "and a spritz"] };
const dressChoices = () => { const d = DRINKS[S.theme] || DRINKS.pub; return [["lads", "👔 Lads' gear", d[0]], ["ladies", "👗 Ladies' gear", d[1]], ["any", "🎲 Surprise me", "either, every game"]]; };
function wardrobeCard() {
  return window.Pub ? `<h2>What you're wearing tonight</h2>${wardrobePanel()}` : "";
}
function wardrobePanel() {
  const mine = dressOf(S.me.id);
  const seed = seedOf(`${tonight()}:${S.me.id}:${S.tryOn || 0}`);
  return `<div class="card-panel wardrobe">
      <div class="tryon">${dressed(S.me.id, seed, 150)}</div>
      <div class="wardtext">
        <p class="small">${esc(window.Pub.caption("", seed, mine, S.theme))}</p>
        <div class="chips dress">${dressChoices().map(([id, label, sub]) => `<button class="chip${mine === id ? " on" : ""}" data-dress="${id}">${label}<small>${sub}</small></button>`).join("")}</div>
        <button class="linkish" id="tryOn">Try something else on</button>
        <p class="small soft">A different outfit every game, from the wardrobe you pick.</p>
      </div>
    </div>`;
}
function wireWardrobe() {
  const w = $("app").querySelector(".wardrobe");
  if (!w) return;
  const redraw = () => { const x = $("app").querySelector(".wardrobe"); if (x) { x.outerHTML = wardrobePanel(); wireWardrobe(); } };
  w.querySelectorAll("[data-dress]").forEach((b) => (b.onclick = async () => {
    const dress = b.dataset.dress;
    if (dress === dressOf(S.me.id)) return;
    try {
      await api("/dress", { method: "POST", body: { dress } });
      S.looks[S.me.id] = { ...(S.looks[S.me.id] || {}), dress };
      S.tryOn = 0; buzz(10); redraw();
    } catch (er) { toast(er.message); }
  }));
  $("tryOn").onclick = () => { S.tryOn = (S.tryOn || 0) + 1; redraw(); };
}

/** Always good news about you (Words and Guff's stat line): a different one each day, dismissible for the day. */
function newsLine(news) {
  if (!news || !news.length || store.get("gh:newsOff") === tonight()) return "";
  const line = news[seedOf(tonight() + S.me.id) % news.length];
  return `<p class="news card-panel">${esc(line)}<button class="x" id="newsX" aria-label="Hide for today">×</button></p>`;
}

/* ---------- pick your look, once (Carl, 13 Nov 2026: "Let people pick their own default. On first run (or as a one-off
   if they're already playing), present the options and let them choose... tell them they can change any time") ---------- */
const LOOK_ASKED = "gh:look-asked";
function maybeLook() {
  return false;   // only one look now (27 Nov 2026)
  if (store.get(LOOK_ASKED) || $("lookpick")) return !!$("lookpick");
  const sheet = document.createElement("div");
  sheet.id = "lookpick"; sheet.className = "sheet";
  const draw = () => {
    sheet.innerHTML = `<div class="sheetcard lookcard">
      <div class="sheethead">${headOf("guffbot", 56)}<h3>Pick your look</h3></div>
      <p>Guffhead comes in three. Tap one to try it on.</p>
      <div class="looks big">${LOOKS.map(([id, name, sub]) => `<button data-pick="${id}" class="${S.theme === id ? "on" : ""}" aria-pressed="${S.theme === id}"><span class="swatch ${id}"></span>${name}<small>${sub}</small></button>`).join("")}</div>
      <button class="btn gold big" id="lookDone">That's the one</button>
      <p class="small soft">You can change it any time: it's in the lobby, under The look.</p>
    </div>`;
    sheet.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { setTheme(b.dataset.pick); buzz(10); draw(); }));
    sheet.querySelector("#lookDone").onclick = () => { store.set(LOOK_ASKED, 1); sheet.remove(); renderLobby(); };
  };
  draw();
  document.body.appendChild(sheet);
  return true;
}

/* ---------- welcome: notifications and the Home Screen (borrowed from CountGuff) ----------
   If notifications aren't on for this phone, a sheet after login: at most three times, never twice in 20 hours. */
const WELCOME_KEY = "gh:welcome", WELCOME_MAX = 3, WELCOME_GAP = 20 * 3600000;
async function maybeWelcome() {
  if (!S.push || $("welcome") || $("lookpick")) return;
  const st = await pushState();
  if (st === "on" || st === "denied" || st === "unsupported") return;
  const w = store.get(WELCOME_KEY) || { n: 0, last: 0 };
  if (w.n >= WELCOME_MAX || Date.now() - w.last < WELCOME_GAP) return;
  store.set(WELCOME_KEY, { n: w.n + 1, last: Date.now() });
  const ios = isIOS() && !standalone();
  const sheet = document.createElement("div");
  sheet.id = "welcome"; sheet.className = "sheet";
  sheet.innerHTML = `<div class="sheetcard">
    <button class="x" id="welcomeX" aria-label="Close">×</button>
    <div class="sheethead">${headOf("guffbot", 56)}<h3>Want a shout when it's your go?</h3></div>
    ${ios ? `<p>On an iPhone, notifications need Guffhead on your Home Screen:</p><ol class="steps"><li>Tap the Share button <b>⎋</b> at the bottom of Safari</li><li>Choose <b>Add to Home Screen</b></li><li>Open Guffhead from your Home Screen and come back here</li></ol>`
          : `<p>Pam will tell you when it's your go (once, until you've looked) and when a game ends. Nothing else.</p><button class="btn gold" id="welcomeOn">Turn on notifications</button>`}
    <button class="linkish" id="welcomeNo">Not now</button>
  </div>`;
  document.body.appendChild(sheet);
  const close = () => sheet.remove();
  $("welcomeX").onclick = close; $("welcomeNo").onclick = close;
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  if ($("welcomeOn")) $("welcomeOn").onclick = async () => { close(); await turnOnPush(); };
}
const toggle = (k, label, on) => `<label class="tog"><input type="checkbox" data-rule="${k}"${on ? " checked" : ""}><span>${esc(label)}</span></label>`;
const choice = (k, label, opts, v) => `<label class="pickrow"><span>${esc(label)}</span><select data-rule="${k}">${opts.map(([val, t]) => `<option value="${val}"${val === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
function rulesShort(R) {
  const d = [];
  if (!R.twoReset) d.push("2 plain");
  if (!R.tenBurn) d.push("10 plain");
  if (!R.fourBurn) d.push("no four-burn");
  if (R.seven === "reverse") d.push("7 reverses");
  if (R.seven === "lower") d.push("7 lower");
  if (R.eight === "skip") d.push("8 skips");
  if (R.three === "invisible") d.push("3 invisible");
  if (R.pickUpAnyTime) d.push("pick up any time");
  return d.length ? d.join(", ") : "the usual";
}

const NUDGE_MS = 2 * 3600000;
function tableRow(g) {
  // humans first, robots after and in a lighter weight: you scan for which person you're playing (Carl, 15 Nov 2026)
  const opps = [...g.opps.filter((p) => !isHouse(p)), ...g.opps.filter(isHouse)];
  // faces of who you're playing in place of the chalkboard (Carl, 15 Nov 2026); people first, the 💩 on whoever wears it
  const fs = opps.length === 1 ? 62 : opps.length === 2 ? 42 : 36;
  const thumb = `<span class="faces n${Math.min(opps.length, 4)}">${opps.slice(0, 4).map((p) => headOf(p, fs, g.wearer === p)).join("")}</span>`;
  const looking = (g.looking || []).filter((p) => !isHouse(p));
  const humansWaiting = g.required.filter((p) => p !== S.me.id && !isHouse(p));
  const canNudge = g.status === "playing" && !g.myGo && humansWaiting.length && Date.now() - g.waitingSince >= NUDGE_MS && !(g.nudgedAt && Date.now() - g.nudgedAt < NUDGE_MS);
  const extra = looking.length ? `<small class="looking">${esc(looking.map((p) => g.names[p]).join(" and "))} ${looking.length > 1 ? "are" : "is"} looking 👀</small>`
    : canNudge ? `<button class="chip nudge" data-nudge="${g.id}">👉 Nudge ${esc(humansWaiting.map((p) => g.names[p]).join(" and "))}</button>`
    : g.nudgedAt && g.status === "playing" && Date.now() - g.nudgedAt < NUDGE_MS ? `<small class="soft">Nudged ${ago(g.nudgedAt)}</small>` : "";
  const who = `<span class="names">${opps.map((p) => `<span class="${isHouse(p) ? "bot" : "hum"}">${esc(g.names[p] || nameOf(p))}</span>`).join(", ")}</span>`;
  let what;
  if (g.status !== "playing") what = g.loser === S.me.id ? "💩 You were the Guffhead" : g.loser ? `${esc(g.names[g.loser])} was the Guffhead` : "Over";
  else if (g.myGo) what = g.phase === "swap" ? "<b>Pick your face-up cards</b>" : "<b>Your go</b>";
  else what = g.phase === "swap" ? `Waiting for ${g.required.map((p) => esc(g.names[p])).join(", ")} to sort their cards` : `Waiting for ${g.required.map((p) => esc(g.names[p])).join(", ")}`;
  const mine = g.left[S.me.id];
  // where you stand (casual player review, 14 Nov 2026: "Is 5 good? Is that nearly winning?")
  const liveLeft = Object.entries(g.left || {}).filter(([, n]) => n > 0);
  const place = mine > 0 ? 1 + liveLeft.filter(([p, n]) => p !== S.me.id && n < mine).length : 0;
  const worst = mine > 0 && liveLeft.length > 1 && liveLeft.every(([p, n]) => p === S.me.id || n < mine);
  const standing = g.status !== "playing" || g.phase !== "play" ? "" : mine === 0 ? `<small class="standing safe">You're out: safe</small>` : worst ? `<small class="standing danger"><i>💩</i> You're in danger</small>` : place === 1 ? `<small class="standing good">You're winning</small>` : "";
  return `<a class="tablerow${g.myGo ? " go" : ""}" href="#/game/${g.id}">${thumb}<span class="who">${who}<small>${what}</small>${g.last && g.status === "playing" ? `<small class="lastline">${esc(g.last)}</small>` : ""}${extra}${standing}</span><span class="sc">${g.status === "playing" ? `${mine}<small>${mine === 1 ? "card left" : "cards left"}</small>` : g.loser === S.me.id ? "💩" : "😅"}</span></a>`;
}

function ago(t) { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; }

/** Invite a friend from anywhere (Carl, 14 Nov 2026: "at any point they should be able to invite a friend"): a
 *  two-player game by default, a unique link, and you're told the moment they're in. */
function inviteSheet() {
  const box = document.createElement("div");
  box.className = "howsheet";
  let bots = [];
  const draw = (out = "") => {
    box.innerHTML = `<div class="howcard invcard" role="dialog" aria-label="Invite a friend"><h3>📨 Take on a friend</h3>
      <p>Send a link by WhatsApp or text. They type their first name and they're straight into a game of S***head with you. No login, no app.</p>
      <div class="chips"><button class="chip${bots.length ? "" : " on"}" data-who="two">Just the two of us</button><button class="chip${bots.length ? " on" : ""}" data-who="bots">Bring GuffBot and Ms GuffBot</button></div>
      <div id="invOut2">${out}</div>
      <div class="howbtns"><button class="linkish" data-x>Close</button>${out ? "" : `<button class="btn gold" id="invMake">Make the link</button>`}</div></div>`;
    box.querySelector("[data-x]").onclick = () => box.remove();
    box.querySelectorAll("[data-who]").forEach((b) => (b.onclick = () => { bots = b.dataset.who === "bots" ? ["guffbot", "msguffbot"] : []; draw(out); }));
    const mk = box.querySelector("#invMake");
    if (mk) mk.onclick = () => { mk.disabled = true; makeInvite({ bots, after: (html) => draw(html) }).finally(() => { mk.disabled = false; }); };
  };
  box.onclick = (e) => { if (e.target === box) box.remove(); };
  draw();
  document.body.appendChild(box);
}
/** Invites I've sent, watched until someone joins (the link is public, so this is just a quiet check every 15s). */
function watchInvite(code) {
  const list = (store.get("gh:invites-out") || []).filter((x) => Date.now() - x.t < 7 * 86400000);
  list.push({ code, t: Date.now() });
  store.set("gh:invites-out", list.slice(-10));
  checkInvites();
}
async function checkInvites() {
  clearTimeout(checkInvites.t);
  const list = (store.get("gh:invites-out") || []).filter((x) => Date.now() - x.t < 7 * 86400000);
  if (!list.length || !S.token) return;
  if (!document.hidden) {
    const keep = [];
    for (const x of list) {
      try {
        const inv = (await api(`/invites/${x.code}`)).invite;
        if (inv.status === "used" && inv.game) { joinedToast(inv); continue; }
        if (inv.status === "open") keep.push(x);
      } catch { /* gone */ }
    }
    store.set("gh:invites-out", keep);
    if (!keep.length) return;
  }
  checkInvites.t = setTimeout(checkInvites, 15000);
}
function joinedToast(inv) {
  buzz([40, 30, 40]);
  const t = document.createElement("div");
  t.className = "nexttoast joined";
  t.innerHTML = `<a href="#/game/${inv.game}"><b>🎉 ${esc(inv.joiner || "Your friend")} has joined your game!</b> <span class="arrow">Play ▸</span></a><button class="x" aria-label="Dismiss">×</button>`;
  document.body.appendChild(t);
  t.querySelector(".x").onclick = () => t.remove();
  t.querySelector("a").onclick = () => t.remove();
  setTimeout(() => t.remove(), 30000);
  if (location.hash === "#/" || location.hash === "" || location.hash === "#/new") renderLobby();
}

/** An invite link anyone can use, sent with the phone's Share sheet (or copied). */
async function makeInvite(o = {}) {
  try {
    const r = await api("/invites", { method: "POST", body: { players: o.bots || NEW.crew.filter(isHouse), settings: NEW.rules } });
    watchInvite(r.code);
    r.url = `${location.origin}/#/join/${r.code}`;
    const text = `Fancy a game of S***head with me? It's called Guffhead, it's on your phone and you play at your own pace. Tap to join, no login needed:`;
    const html = `<p class="linkbox"><span>${esc(r.url)}</span></p><div class="row2"><button class="btn small gold" id="invShare">📣 Share it</button><button class="btn small ghost" id="invCopy">Copy link</button></div><p class="small soft">Works once, for one person, for a week. We'll tell you the moment they join.</p>`;
    if (o.after) o.after(html); else $("inviteOut").innerHTML = html;
    $("invCopy").onclick = async () => { try { await navigator.clipboard.writeText(`${text} ${r.url}`); toast("Copied. Paste it into a message."); } catch { toast(r.url, 6000); } };
    $("invShare").onclick = async () => { try { if (navigator.share) await navigator.share({ text, url: r.url }); else { await navigator.clipboard.writeText(`${text} ${r.url}`); toast("Copied. Paste it into a message."); } } catch {} };
    if (navigator.share) { try { await navigator.share({ text, url: r.url }); } catch {} }
  } catch (e) { toast(e.message); }
}

/* ---------- the join page: someone's opened an invite link ---------- */
async function renderJoin(code) {
  $("app").innerHTML = `<p class="loading">Finding your seat…</p>`;
  let inv;
  try { inv = (await api(`/invites/${code}`)).invite; } catch (e) { $("app").innerHTML = `<section class="door"><p class="patter">${esc(e.message)}</p><p class="foot"><a href="#/">Guffhead</a></p></section>`; return; }
  const others = inv.bots.map((b) => (b === "guffbot" ? "GuffBot" : "Ms GuffBot"));
  const mine = S.token && S.me;
  const isHost = mine && S.me.id === inv.host;
  let action;
  if (inv.status === "expired") action = `<p class="patter">This invite has run out (they last a week). Ask ${esc(inv.hostName)} for a new one.</p>`;
  else if (inv.status === "used" && !mine) action = `<p class="patter">This invite's been used. Ask ${esc(inv.hostName)} for a new one.</p>`;
  else if (isHost && inv.status === "open") action = `<p class="patter">This is your own invite link. Send it to someone: whoever opens it first gets the seat.</p><p class="foot"><a href="#/">Back to your games</a></p>`;
  else if (mine) action = `<button class="btn gold big" id="joinMe">${inv.status === "used" ? "To the game ▸" : `Pull up a stool as ${esc(S.me.name)}`}</button>`;
  else action = `<form id="joinForm" class="card-panel form"><label>What's your name? <input id="gname" maxlength="20" autocomplete="given-name" autocapitalize="words" required placeholder="First name"></label><div id="ts"></div><button class="btn gold" type="submit">Pull up a stool</button><p class="err" id="joinErr" hidden></p></form>`;
  $("app").innerHTML = `
    <section class="door join">
      <div class="doorman">${dressed("guffbot", seedOf(code), 150) || headOf("guffbot", 110)}</div>
      <p class="patter"><b>${esc(inv.hostName)}</b> wants a game of S***head with you${others.length ? `, with ${esc(others.join(" and "))}` : ""}. We call it Guffhead. No app, no login: just your first name.</p>
      ${action}
      <details class="howto"><summary>How to play</summary>
        <p>Everyone gets three cards face down, three face up and three in hand. Play a card at least as high as the top of the pile, or pick the whole pile up. Get rid of all your cards. The last one holding cards is the Guffhead, and wears the 💩 until someone else loses.</p>
        <ul class="rulelist">${inv.rules.map(([k, v]) => `<li><b>${esc(k)}</b> ${esc(v)}</li>`).join("")}</ul>
        <p>It's played at your own pace: take your go whenever you like, and come back to this link on this phone to carry on.</p>
      </details>
    </section>`;
  if ($("joinForm")) { try { TS.key = (await api("/door")).turnstile; botCheck($("ts")); } catch {} }
  const go = async (name) => {
    const r = await api(`/invites/${code}/join`, { method: "POST", body: { name, turnstile: TS.token } });
    if (r.token) { S.token = r.token; S.me = r.me; store.set("gh:token", r.token); store.set("gh:me", r.me); }
    shuffleSound();
    location.hash = `#/game/${r.game}`;
  };
  if ($("joinMe")) $("joinMe").onclick = () => go().catch((e) => toast(e.message));
  if ($("joinForm")) $("joinForm").onsubmit = (e) => { e.preventDefault(); go($("gname").value).catch((er) => { const x = $("joinErr"); x.textContent = er.message; x.hidden = false; resetBotCheck(); }); };
}

async function start(body) {
  try {
    const r = await api("/games", { method: "POST", body });
    NEW.crew = [];
    shuffleSound();
    location.hash = `#/game/${r.game.id}`;
  } catch (e) { toast(e.message); }
}

function howTo(R) {
  return `
  <p>Everyone gets three cards face down, three face up on top of them, and three in hand. Before play starts, you can swap cards between your hand and your face-up three: put your strongest face up, because you'll need them later.</p>
  <p>On your go, play a card at least as high as the top of the pile (aces are high). Play several of the same rank at once if you like. If you can't play, you pick up the whole pile. While the pack lasts, you draw back up to three.</p>
  <p>When your hand runs out, play your face-up cards. When those are gone, flip your face-down cards blind: if one won't go, you pick up the pile with it. Get rid of everything and you're out. The last player holding cards is the Guffhead.</p>
  <p><b>This table's rules.</b></p>
  <ul class="rulelist">${describeRules(R).map(([k, v]) => `<li><b>${esc(k)}</b> ${esc(v)}</li>`).join("")}</ul>
  <p><b>At your own pace.</b> When there's only one thing you can do (pick up, or play the only card that goes, or flip blind), it's done for you so nobody waits. If two of you have the game open at once, it plays live. Leave your go too long and GuffBot plays it for you, as well as he can.</p>`;
}

/* ---------- notifications ---------- */
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const b64uToBytes = (s) => { const t = s.replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "=".repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0)); };
function notifyCard() {
  if (!S.push) return "";
  return `<details class="card-panel notify" id="notify"><summary>🔔 Notifications <span class="soft" id="notifyState"></span></summary><div id="notifyBody"></div></details>`;
}
async function pushState() {
  if (!pushSupported()) return isIOS() && !standalone() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg ? await reg.pushManager.getSubscription() : null; return sub ? "on" : "off"; } catch { return "off"; }
}
async function wireNotify() {
  const box = $("notifyBody");
  if (!box) return;
  const st = await pushState();
  $("notifyState").textContent = { on: "on", off: "off", denied: "blocked", install: "", unsupported: "" }[st];
  const html = {
    on: `<p class="small">On for this device. You'll hear when it's your go (once, until you've looked) and when a game ends.</p><button class="btn small" id="pushTest">Send a test</button> <button class="btn small ghost" id="pushOff">Turn off</button>`,
    off: `<p class="small">Find out when it's your go, without checking.</p><button class="btn small gold" id="pushOn">Turn on</button>`,
    denied: `<p class="small">Notifications are blocked for Guffhead in this browser's settings. Allow them there and come back.</p>`,
    install: `<p class="small">On an iPhone, notifications need the game on your Home Screen: tap Share, then Add to Home Screen, then open it from there.</p>`,
    unsupported: `<p class="small">This browser can't do notifications.</p>`,
  }[st];
  box.innerHTML = html;
  if ($("pushOn")) $("pushOn").onclick = () => turnOnPush();
  if ($("pushOff")) $("pushOff").onclick = async () => {
    try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg ? await reg.pushManager.getSubscription() : null; if (sub) { await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); } toast("Notifications off for this device."); wireNotify(); } catch (e) { toast(e.message); }
  };
  if ($("pushTest")) $("pushTest").onclick = async () => { try { const r = await api("/push/test", { method: "POST" }); toast(r.sent ? "Sent. It should arrive in a moment." : `Nothing sent. ${r.why || ""}`, 5000); } catch (e) { toast(e.message); } };
}

async function turnOnPush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("Notifications weren't allowed"); return; }
    const { key } = await api("/push/key");
    if (!key) { toast("Notifications aren't set up on the server yet"); return; }
    const reg = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
    await api("/push/subscribe", { method: "POST", body: { subscription: sub.toJSON(), ua: navigator.userAgent.slice(0, 200) } });
    toast("Notifications on. Pam will shout when it's your go.");
    wireNotify();
  } catch (e) { toast(e.message || "Couldn't turn them on"); }
}

/* ---------- a game ---------- */
const seenKey = (id) => `gh:seen:${id}`;
const maxSeq = () => (S.evs.length ? S.evs[S.evs.length - 1].seq : 0);
function mergeEvents(evs) {
  if (!evs || !evs.length) return;
  const have = maxSeq();
  for (const e of evs) if (e.seq > have) S.evs.push(e);
  if (S.evs.length > 400) S.evs.splice(0, S.evs.length - 400);
}

async function openGame(id, quiet) {
  if (!quiet) { $("app").innerHTML = `<p class="loading">Shuffling…</p>`; S.evs = []; S.sel = []; S.six = null; S.chat = []; S.chatId = 0; }
  let r;
  try { r = await api(`/games/${id}?since=0&here=1&doing=looking&chat=0`); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p><p><a href="#/">Back to the bar</a></p>`; return; }
  S.lastHere = Date.now();
  S.evs = r.game.g.events.slice();
  S.here = r.here || [];
  S.doing = r.doing || {};
  S.tab = null;
  S.chat = r.chat || []; S.chatId = S.chat.length ? S.chat[S.chat.length - 1].id : 0;
  // catch up from whichever is later: what this phone last saw, or your own last move (so a new phone, or a
  // different one, doesn't replay the whole game); never more than the last 20 goes
  const mineAt = [...S.evs].reverse().find((e) => e.p === S.me.id && !e.auto && !e.autopilot && ["play", "pickup", "flip", "ready"].includes(e.k));
  const last = Math.max(Number(store.get(seenKey(id)) || 0), mineAt ? mineAt.seq : 0, r.game.g.seq - 20);
  show(r.game, last);
  if (r.autoBack != null) toast(r.autoBack ? `Welcome back. GuffBot played ${r.autoBack === 1 ? "one go" : `${r.autoBack} goes`} for you, and AutoPlay is off.` : "Welcome back. AutoPlay is off.");
  schedulePoll();
}
function schedulePoll() {
  clearInterval(S.poll);
  const live = S.here.length > 0 && S.G && S.G.status === "playing";
  S.poll = setInterval(pollGame, live ? 1500 : 4000);
  S.pollLive = live;
}
async function pollGame() {
  if (!S.G || document.hidden || S.playing || S.busy) return;
  const G = S.G;
  const here = Date.now() - S.lastHere > 7000 || S.doingDirty;
  const what = S.sel.length ? "picking" : "looking";
  try {
    const r = await api(`/games/${G.id}?since=${maxSeq()}&chat=${S.chatId}${here ? `&here=1&doing=${what}` : ""}`);
    S.doingDirty = false;
    const prevDoing = JSON.stringify(S.doing);
    S.doing = r.doing || {};
    if (here) S.lastHere = Date.now();
    if (!S.G || S.G.id !== G.id) return;
    if (r.chat && r.chat.length) { S.chat = [...S.chat, ...r.chat].slice(-80); S.chatId = r.chat[r.chat.length - 1].id; renderChat(); }
    const wasLive = S.here.length > 0;
    S.here = r.here || [];
    // never repaint the table under someone typing: the move waits until the box loses focus (CountGuff)
    if (typingChat()) { S.pendingPoll = true; return; }
    if (r.game.g.seq !== G.g.seq || r.game.status !== G.status) { const last = maxSeq(); mergeEvents(r.game.g.events); show(r.game, last); }
    else if (wasLive !== S.here.length > 0 || prevDoing !== JSON.stringify(S.doing)) { if (!S.sel.length || !G.myGo) renderGame(); else renderPresence(); }
    if ((S.here.length > 0) !== !!S.pollLive) schedulePoll();
  } catch {}
}

async function doAct(body, theatre = null) {
  const G = S.G;
  if (S.busy) return;
  S.busy = true;
  try {
    const before = maxSeq();
    const r = await api(`/games/${G.id}/act`, { method: "POST", body: { ...body, seq: G.g.seq, since: before } });
    if (theatre) { try { await theatre(r.game.g.events.filter((e) => e.seq > before)); } catch {} }
    S.sel = []; S.warn = null; S.warnOk = false;
    mergeEvents(r.game.g.events);
    if (body.act === "play" || body.act === "flip") { snap(body.cards ? body.cards.length : 1); buzz(12); }
    S.moment = rareMoment(S.evs.filter((e) => e.seq > before));
    S.busy = false;
    show(r.game, before, true);
    if (body.act !== "setup" && body.act !== "autoplay") offerNext(G.id);
  } catch (e) {
    S.busy = false;
    toast(e.message);
    if (e.status === 409) openGame(G.id, true); else if (S.G === G) renderGame();
  }
}

/** A new view of the game: catch up on what happened since `since`, then draw it. */
function show(G, since, mine = false) {
  // the pile as this phone last showed it, so the catch-up can replay it card by card
  const prevPile = S.G && S.G.id === G.id ? S.G.g.pile.slice() : null;
  S.G = G;
  if (location.hash !== `#/game/${G.id}`) return;
  // what to replay: everything after `since`, except the moves I made myself just now (I saw myself make them)
  const all = S.evs.filter((e) => e.seq > since);
  const fresh = all.filter((e) => !(mine && e.p === S.me.id && !e.auto && !e.autopilot && e.k !== "out" && e.k !== "over"));
  let toPlay = fresh.filter((e) => weight(e) !== "small");
  // once you're out and the game's over, don't replay the rest move by move (Carl, 14 Nov 2026: the table already
  // shows the end, so it looked like the last player "carried on playing" on her own). Just who went out, and the 💩.
  const myOut = G.status === "finished" ? S.evs.find((e) => e.k === "out" && e.p === S.me.id) : null;
  if (myOut) toPlay = toPlay.filter((e, i, a) => e.seq <= myOut.seq || e.k === "out" || e.k === "over" || (a[i + 1] && a[i + 1].k === "out"));
  store.set(seenKey(G.id), G.g.seq);
  // what GuffBot did on your behalf, in one line (casual player review, 14 Nov 2026)
  const mineAuto = all.filter((e) => e.p === S.me.id && e.autopilot && ["play", "pickup", "flip"].includes(e.k));
  S.autoSummary = mineAuto.length ? `🤖 GuffBot played ${mineAuto.length === 1 ? "a go" : `${mineAuto.length} goes`} for you: ${mineAuto.slice(-4).map((e) => e.k === "pickup" ? `picked up ${e.n}` : e.k === "flip" ? `flipped ${aCard(e.card)}` : e.cards.length === 1 ? aCard(e.cards[0]) : `${["", "", "a pair of", "three", "four"][e.cards.length]} ${pluralOf(e.cards[0])}`).join(", ")}${mineAuto.length > 4 ? " and more" : ""}.` : null;
  if (!toPlay.length || reduced()) { renderGame(); autoSummaryToast(); return; }
  catchUp(toPlay, since > 0 && !mine && toPlay.length > 2, prevPile ? { all, pile: prevPile } : null);
}

/* ---------- the catch-up: what happened while you were away (or just now, live) ----------
   It plays over the table, so nothing below moves while you're about to tap (the usability review). Tap it to
   jump to the next go; Skip ends it. A long queue goes faster. */
async function catchUp(evs, away, track = null) {
  S.playing = true; S.skip = false;
  renderGame(true);
  const stage = $("stage");
  if (!stage) { S.playing = false; return; }
  const names = namesFor(S.G);
  // slow enough to follow (Carl, 10 Nov 2026: against the house it went too fast); a long queue still speeds up
  const per = evs.length > 10 ? 650 : evs.length > 5 ? 1000 : 1300;
  // with the pile as it was, each play lands on the real pile, burns burn it and pick-ups clear it
  let pile = track ? track.pile.slice() : null;
  S.stagePile = !!track;
  stage.classList.toggle("strip", !!track);
  const showPile = (cls) => {
    if (!pile) return;
    const el = $("pile");
    if (el) el.innerHTML = `${pileHtml({ pile }, S.G.settings)}<small>${pile.length ? `${pile.length} on the pile` : "Empty"}</small>`;
    if (cls && el) { const f = el.querySelector(".fan"); if (f) f.classList.add(cls); }
    const nd = document.querySelector(".table .need");
    if (nd) { nd.textContent = needWords(pile, S.G.settings); nd.className = `need${needClass({ pile }, S.G.settings)}`; }
  };
  const apply = (e) => {
    if (!pile) return null;
    if (e.k === "play") { pile.push(...e.cards); if (e.burn) return "burn"; }
    else if (e.k === "flip" && !e.ok) pile.push(e.card);
    else if (e.k === "pickup") return "pickup";
    return null;
  };
  showPile();
  const shown = new Set(evs.map((e) => e.seq));
  const queue = track ? track.all : evs;
  stage.hidden = false;
  stage.innerHTML = `<div class="stagehead">${away ? "While you were away" : track ? "Just now" : ""}<span class="stagecount" id="stagecount"></span><button class="linkish" id="skip">Skip ▸▸</button></div><div class="stagebody" id="stagebody"></div>`;
  $("skip").onclick = (e) => { e.stopPropagation(); S.skip = true; if (S.wake) S.wake(); };
  stage.onclick = () => { if (S.wake) S.wake(); };
  // bad news first, landed with a bit of humour (Words and Guff's "they bingo'd against me")
  if (away) {
    const ouch = evs.find((e) => (e.k === "pickup" && e.p === S.me.id && e.n >= 6) || (e.k === "play" && e.burn && e.p !== S.me.id && e.pile >= 8));
    if (ouch) {
      const body = $("stagebody");
      body.innerHTML = `<div class="ouch">${ouch.k === "pickup" ? ["🫠", "😵‍💫", "🙈", "🤦"][ouch.seq % 4] : ["🔥", "🧯", "🚒"][ouch.seq % 3]}<small>${ouch.k === "pickup" ? `You picked up ${ouch.n}` : `${esc(names[ouch.p])} burned ${ouch.pile} cards`}</small></div>`;
      buzz([60, 40, 60]);
      await wait(1300);
    }
  }
  let i = 0;
  for (const e of queue) {
    if (S.skip || !S.G) break;
    const after = apply(e);
    if (!shown.has(e.seq)) { if (after) { pile = []; } showPile(); continue; }   // my own move: already seen, just keep the pile right
    const body = $("stagebody");
    if (!body) break;
    i++;
    const c = $("stagecount"); if (c && evs.length > 1) c.textContent = `${i} of ${evs.length}`;
    const big = weight(e) === "big";
    if (S.stagePile) {
      // a running list, newest at the bottom, like a WhatsApp (casual player review, 14 Nov 2026: "I can't read who
      // played what"); the cards themselves land on the real pile above
      body.querySelectorAll(".cline.now").forEach((x) => x.classList.remove("now"));
      body.insertAdjacentHTML("beforeend", catchLine(e, names));
      while (body.children.length > (document.body.classList.contains("fit") ? 2 : 3)) body.firstElementChild.remove();
    } else {
      body.innerHTML = stageCard(e, names);
      body.firstElementChild.classList.add(big ? "pop" : "slide");
    }
    if (pile && (e.k === "play" || (e.k === "flip" && !e.ok))) {
      const from = document.querySelector(`.pod[data-pid="${e.p}"]`) || (e.p === S.me.id ? document.querySelector(".mine") : null);
      const cs = e.k === "play" ? e.cards : [e.card];
      const pl = pile.length;
      pile.splice(pl - cs.length, cs.length);   // not on the pile until it lands
      showPile();
      await slideIn(from, cs, pl);
      pile.push(...cs);
    }
    showPile();
    if (e.k === "play" && e.burn) { whoosh(); buzz([40, 30, 40]); body.querySelector(".stagecards") && body.querySelector(".stagecards").classList.add("burning"); }
    else if (e.k === "play" || e.k === "flip") snap(e.cards ? e.cards.length : 1);
    if (e.k === "over") buzz([80, 40, 120]);
    if (after === "burn") { showPile("burning"); await wait(per * 0.9); pile = []; showPile(); await wait(per * 0.8); continue; }
    if (after === "pickup") {
      const to = document.querySelector(`.pod[data-pid="${e.p}"]`) || (e.p === S.me.id ? document.querySelector(".mine .hand") || document.querySelector(".mine") : null);
      const went = pile.slice();
      await wait(per * 0.3);
      pile = []; showPile();
      await slideAway(to, went);
      await wait(per * 0.5); continue;
    }
    await wait(big ? per * 1.5 : per);
  }
  S.stagePile = false;
  S.playing = false; S.wake = null;
  if (S.G) { renderGame(); autoSummaryToast(); }
}
function autoSummaryToast() { if (S.autoSummary) { toast(S.autoSummary, 7000); S.autoSummary = null; } }
/** One line of the catch-up list: whose face, what they did, GuffBot's word on it if he's on. */
function catchLine(e, names) {
  const who = e.k === "over" ? e.loser : e.p;
  const talk = S.talk ? comment(e, Object.fromEntries(S.G.players.map((p) => [p, nameOf(p)])), S.me.id) : null;
  const tag = e.autopilot ? " (GuffBot played it)" : e.auto ? " (no choice)" : "";
  return `<p class="cline now${weight(e) === "big" ? " big" : ""}">${who ? headOf(who, 26) : ""}<span>${esc((describe(e, names, S.me.id) || "") + tag)}${talk ? ` <i>${esc(talk)}</i>` : ""}</span></p>`;
}
/** A pause the player can cut short by tapping the stage. */
function wait(ms) { return new Promise((r) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); S.wake = null; r(); } S.wake = done; }); }
/** GuffBot's pose for a big moment (CountGuff's poses): cheer, wince, clap, gloat or sulk, or nothing. */
function poseFor(e) {
  const me = S.me.id;
  if (e.k === "play" && e.burn) return e.p === me ? "cheer" : isHouse(e.p) ? "gloat" : "clap";
  if (e.k === "pickup" && e.n >= 6) return e.p === me ? "wince" : isHouse(e.p) ? "sulk" : "shrug";
  if (e.k === "out") return e.p === me ? "clap" : null;
  if (e.k === "over" && e.loser) return e.loser === me ? "gloat" : isHouse(e.loser) ? "sulk" : "cheer";
  return null;
}
function stageCard(e, names) {
  const who = e.p ? `<span class="stagewho">${headOf(e.p, 34)}</span>` : "";
  let cards = "";
  if (e.k === "play") cards = S.stagePile ? "" : e.cards.map((c) => card(c, { size: "md", s: S.G.settings })).join("");
  if (e.k === "flip") cards = card(e.card, { size: S.stagePile ? "sm" : "md", cls: e.ok ? "" : "nogo", s: S.G.settings });
  if (e.k === "pickup") cards = S.stagePile ? "" : `<span class="pickfan">${Array.from({ length: Math.min(e.n, 7) }, (_, i) => `<span style="--i:${i}">${back({ size: "sm" })}</span>`).join("")}</span>`;
  if (e.k === "over") cards = e.loser ? headOf(e.loser, 56, true, true) : "";
  const tag = e.autopilot ? `<small class="tag">GuffBot played this for ${esc(names[e.p] === "You" ? "you" : names[e.p])}</small>` : e.auto ? `<small class="tag">no choice, played for ${esc(names[e.p] === "You" ? "you" : names[e.p])}</small>` : "";
  const talk = S.talk ? comment(e, names, S.me.id) : null;
  const pose = S.talk && window.Jumper && window.Jumper.pose ? poseFor(e) : null;
  return `<div class="stagecard ${e.k}${e.burn ? " burn" : ""}">${who}<span class="stagecards">${cards}</span><span class="stagetext">${esc(describe(e, names, S.me.id) || "")}${tag}${talk ? `<i class="talk">${esc(talk)}</i>` : ""}</span>${pose ? `<span class="pose">${window.Jumper.pose(seedOf(`${S.G.id}:${e.seq}`), 64, pose)}</span>` : ""}</div>`;
}

/** Who wears the 💩 here, and whether it should land now (the first time this phone sees the game finished). */
const wears = (G, pid) => G.wearer === pid;
function dropNow(G) {
  if (G.status !== "finished" || !G.loser || S.playing) return false;
  const k = `gh:drop:${G.id}`;
  if (store.get(k)) return false;
  store.set(k, 1);
  return true;
}

/* ---------- drawing the table ---------- */
function renderGame(staging = false) {
  const G = S.G, g = G.g, s = G.settings;
  const app = $("app");
  const meSeat = g.seats.find((p) => p.id === S.me.id);
  const opps = rotate(g.seats, S.me.id).filter((p) => p.id !== S.me.id);
  const turnId = g.phase === "play" ? g.seats[g.turn].id : null;
  if (G.status === "playing" && g.phase === "swap" && G.myGo) return renderSwap(G);
  S.drop = dropNow(G);
  const nextId = g.phase === "play" && G.status === "playing" ? nextAfter(g, g.turn) : null;
  const humans = G.players.filter((p) => !isHouse(p));
  const chatty = !G.watching && humans.length > 1;
  const keep = window.scrollY;
  const chatKeep = keepChat();
  // 27 Nov 2026 (Carl: "the whole interface is so old-fashioned... we need the Chat to be directly below the game
  // area and open, otherwise people don't want to chat"). CountGuff's way: no bottom bar, no sheet, no tabs. The page
  // scrolls like a page; the game sits at the top, the chat sits open right under it, and the log, rules and the
  // table fold away below that. (The one-screen "fit" layout of 11 Nov is gone; your go still scrolls your cards and
  // the Play button into view, so they never fall off the bottom.)
  document.body.classList.remove("fit");
  S.sheet = false;
  const live = G.status === "playing" && g.phase === "play";
  S.danger = dangerOf(G);
  app.innerHTML = `
    <section class="game modern${staging ? " staging" : ""}">
      ${live ? "" : `<div class="status">${statusLine(G)}</div>`}
      <div class="opps n${opps.length}">${opps.map((p) => oppPod(G, p, turnId, nextId)).join("")}</div>
      <div class="table" id="table">
        <div class="pack">${g.draw ? `<span class="stack">${back({ size: "sm" })}${g.draw > 1 ? back({ size: "sm", cls: "under" }) : ""}</span><small>Pack ${g.draw}</small>` : `<span class="stack empty"></span><small>Pack gone</small>`}</div>
        <div class="pile" id="pile">${pileHtml(g, s)}<small>${g.pile.length ? `${g.pile.length} on the pile` : "Empty"}</small></div>
        <div class="burnt">${g.burned ? `<span class="ash">🔥</span><small>${g.burned} burned</small>` : `<span class="ash dim">🔥</span><small>None burned</small>`}</div>
        ${g.phase === "play" ? `<div class="need${needClass(g, s)}">${esc(needWords(g.pile, s))}</div>` : ""}
        ${s.seven === "reverse" && g.phase === "play" && g.seats.filter((p) => !p.out).length > 2 ? `<div class="dir${S.lastDir && S.lastDir !== g.dir ? " flipped" : ""}" title="Direction of play">${g.dir === 1 ? "↻" : "↺"}</div>` : ""}
      </div>
      <div class="stage below" id="stage" hidden></div>
      ${live && !S.playing ? turnBanner(G, turnId) : S.playing ? turnBanner(G, turnId) : ""}
      ${meSeat ? myArea(G, meSeat, turnId) : `<p class="watching card-panel">👀 You're watching this one. <a href="#/replay/${G.id}">Watch the replay ▸</a></p>`}
      <div class="actions" id="actions">${actionsHtml(G)}</div>
      ${momentChip(G)}
      ${G.status === "finished" && !staging ? finalCard(G) : ""}
      ${G.watching ? "" : chatCardHtml(G, chatty)}
      ${foldsHtml(G)}
      <p class="foot"><a href="https://hub.carlosfandango.net/">All the Guff games</a></p>
    </section>`;
  S.lastDir = g.dir;
  if (live && G.myGo) { const nt = $("nexttoast"); if (nt) nt.remove(); }
  if (live && !staging && !G.watching && !store.get("gh:how-seen") && !document.querySelector(".howsheet")) { store.set("gh:how-seen", 1); howItWorks(G); }
  if (staging || !live || !G.myGo) window.scrollTo(0, keep);
  wireGame();
  renderChat(chatKeep);
  fitHand();
  if (!staging) { bringMyGoIntoView(G); startIdle(G); pubLife(G); }
  // (the "Ooh, a pair of 10s!" bubbles when play starts are gone: they read as comments on a play that hadn't
  // happened. Casual player review, 14 Nov 2026. The deal keeps its ooh and lol.)
}
/** Below the chat: the log, the rules and who's at the table, each folded away until you want it, and the
 *  GuffBot, tips and sound switches. Each fold remembers whether you left it open. */
function foldsHtml(G) {
  S.folds = S.folds || {};
  const fold = (k, title, body) => `<details class="fold" data-fold="${k}"${S.folds[k] ? " open" : ""}><summary>${title}</summary><div class="foldbody">${body}</div></details>`;
  const extras = `<div class="toggles"><button class="chip${S.tips ? " on" : ""}" data-toggle="tips" aria-pressed="${S.tips}">🎓 Tips ${S.tips ? "on" : "off"}</button><button class="chip${S.talk ? " on" : ""}" data-toggle="talk" aria-pressed="${S.talk}">🎙️ GuffBot ${S.talk ? "on" : "off"}</button><button class="chip${sound.on ? " on" : ""}" data-toggle="sound" aria-pressed="${sound.on}">${sound.on ? "🔊" : "🔇"}</button></div>`;
  return `<div class="folds">
    ${fold("log", "What's happened", logHtml(G))}
    ${fold("rules", "Rules for this game", rulesHtml(G))}
    ${fold("table", "Who's at the table", tableHtml(G))}
    ${extras}
  </div>`;
}
/** Who's wearing what tonight, in the pub's own words. */
function clobber(G) {
  if (!window.Pub) return "";
  return `<ul class="clobber">${G.players.filter((p) => !isHouse(p)).map((p) => `<li>${esc(window.Pub.caption(p === S.me.id ? "" : nameOf(p), seedOf(`${G.id}:${p}`), dressOf(p), S.theme))}</li>`).join("")}</ul>`;
}
function rulesHtml(G) {
  const s = G.settings;
  return `<button class="btn ghost howbtn" id="howItWorks">👀 How it works, in 4 steps</button><p class="basic"><b>The basics</b> Play the same or higher than the top card. Can't? Pick up the pile. Your hand first, then your face-up cards, then the blind ones. Last one holding cards is the Guffhead.</p><ul class="rulelist">${describeRules(s).map(([k, v]) => `<li><b>${esc(k)}</b> ${esc(v)}</li>`).join("")}<li><b>Idle timer</b> ${s.idleHours ? `GuffBot plays anyone's go after ${s.idleHours} hours.` : "Off: we wait."}</li></ul><details class="howto"><summary>How to play</summary>${howTo(s)}</details>`;
}
function tableHtml(G) {
  return `<div class="cast">${G.players.map((p) => `<figure class="${p === S.me.id ? "me" : ""}${p === G.loser ? " loser" : ""}">${figureOf(G.id, p, 110, wears(G, p), S.drop && wears(G, p))}<figcaption>${esc(you(p))}${wears(G, p) ? " 💩" : ""}</figcaption></figure>`).join("")}</div>${clobber(G)}
    ${G.status === "playing" && G.players.includes(S.me.id) ? `<button class="btn ghost" id="resign">Leave the table (you'll be the Guffhead)</button>` : ""}`;
}
/** Who plays after seat i, in the direction of play, skipping anyone who's out. */
function nextAfter(g, i) {
  const n = g.seats.length;
  for (let k = 1; k <= n; k++) { const j = (((i + g.dir * k) % n) + n) % n; if (!g.seats[j].out) return g.seats[j].id; }
  return null;
}
/** Everyone's cards left as a bar, so you can see who's close to safe (CountGuff's progress bar, for a race). */
function raceStrip(G) {
  if (G.g.phase !== "play" && G.status !== "finished") return "";
  const left = (p) => (Array.isArray(p.hand) ? p.hand.length : p.hand) + p.up.length + p.down;
  const max = Math.max(9, ...G.g.seats.map(left));
  return `<div class="race" aria-label="Cards left">${G.g.seats.map((p) => { const n = left(p); return `<span class="lane${p.out ? " safe" : ""}${p.id === S.me.id ? " me" : ""}" title="${esc(you(p.id))}: ${n} cards"><i style="width:${Math.max(4, (100 * n) / max)}%"></i><b>${esc(p.id === S.me.id ? "You" : nameOf(p.id).replace(/^Ms /, "Ms "))}</b><em>${p.out ? "safe" : n}</em></span>`; }).join("")}</div>`;
}
/** A big hand overlaps like a fanned hand in real life, so it stays on one row (and never runs off the page). */
function fitHand() {
  const h = $("hand");
  if (!h) return;
  const cards = h.querySelectorAll(".card");
  h.classList.remove("two");
  if (cards.length < 2) return;
  const w = cards[0].getBoundingClientRect().width;
  const room = h.clientWidth - 4;
  const fit = (n) => (n * w + (n - 1) * 6 <= room ? 6 : (room - n * w) / (n - 1));
  let ov = fit(cards.length);
  // never cover more than half a card (it must stay readable and tappable): a really big hand goes onto two rows
  if (ov < -w * 0.5) { h.classList.add("two"); ov = Math.max(-w * 0.5, fit(Math.ceil(cards.length / 2))); }
  h.style.setProperty("--ov", `${ov}px`);
}
window.addEventListener("resize", () => fitHand());
/** When it becomes your go, scroll so your cards and the Play button are on screen (once per go, never mid-chat). */
/** If a busy table still won't fit the phone, drop the extras so the buttons never fall off the bottom. */
function squeeze() {
  const gm = document.querySelector(".game.fit");
  if (!gm) return;
  gm.classList.remove("tight", "tighter");
  const over = () => gm.scrollHeight > gm.clientHeight + 2;
  if (over()) gm.classList.add("tight");
  if (over()) gm.classList.add("tighter");
}
function bringMyGoIntoView(G) {
  if (!G.myGo || G.status !== "playing") return;
  const key = `${G.id}:${G.g.seq}`;
  if (S.goSeen === key) return;
  S.goSeen = key;
  const a = document.activeElement;
  if (a && (a.id === "chatText" || a.tagName === "SELECT")) return;
  const target = $("actions") && $("actions").children.length ? $("actions") : document.querySelector(".mine");
  if (!target) return;
  // a live game is one screen, so there's nothing to scroll to: just make sure we're at the top
  if (document.body.classList.contains("fit")) { if (window.scrollY) window.scrollTo(0, 0); return; }
  const r = target.getBoundingClientRect();
  if (r.bottom <= window.innerHeight - 8 && r.top >= 0) return;
  target.scrollIntoView({ block: "end", behavior: reduced() ? "auto" : "smooth" });
}
/** Seats from my point of view: the player after me first, so the table reads in the direction of play. */
function rotate(seats, me) {
  const i = seats.findIndex((p) => p.id === me);
  if (i < 0) return seats;
  return [...seats.slice(i), ...seats.slice(0, i)];
}
function needClass(g, s) { const w = needWords(g.pile, s); return /anything/i.test(w) ? " easy" : /aces|king|queen|or lower/i.test(w) ? " tough" : ""; }

/** A card sliding from whoever played it onto the pile, spinning as it goes, a different amount each time, like a
 *  real card skimmed across a table (Carl, 15 Nov 2026). It lands at the same angle the pile then draws it. */
function slideIn(fromEl, cards, pileLen) {
  const to = document.querySelector("#pile .fan") || $("pile");
  if (!fromEl || !to || !cards || !cards.length || reduced()) return Promise.resolve();
  const a = fromEl.getBoundingClientRect(), b = to.getBoundingClientRect();
  if (!a.width || !b.width) return Promise.resolve();
  const last = cards[cards.length - 1];
  const seed = seedOf(last + pileLen + S.G.id);
  const end = (seedOf(last + (pileLen - 1)) % 21) - 10;   // the angle pileHtml gives the top card
  const spin = (seed % 2 ? 1 : -1) * (30 + (seed % 330));  // anything from a nudge to a full turn
  const f = document.createElement("div");
  f.className = "slidecard";
  f.innerHTML = cards.map((c, i) => `<span style="--i:${i}">${card(c, { size: "md", s: S.G.settings })}</span>`).join("");
  document.body.appendChild(f);
  const w = f.getBoundingClientRect();
  const one = f.querySelector(".card").getBoundingClientRect().width || w.width;
  // start the size of the card it left, finish the size of the cards on the pile
  const pw = parseFloat(getComputedStyle($("pile") || to).getPropertyValue("--pw")) || one;
  const s0 = Math.max(.5, Math.min(1.4, a.width / one)), s1 = pw / one;
  const x0 = a.left + a.width / 2 - w.width / 2, y0 = a.top + a.height / 2 - w.height / 2;
  const x1 = b.left + b.width / 2 - w.width / 2, y1 = b.top + b.height / 2 - w.height / 2;
  const anim = f.animate([
    { transform: `translate(${x0}px, ${y0}px) rotate(${end - spin}deg) scale(${fromEl.classList.contains("card") ? s0 : .6})` },
    { transform: `translate(${x1}px, ${y1}px) rotate(${end}deg) scale(${s1})` },
  ], { duration: 480 + (seed % 220), easing: "cubic-bezier(.15, .75, .3, 1)", fill: "forwards" });
  return anim.finished.then(() => f.remove(), () => f.remove());
}
/** Turning over a blind card is the most dramatic moment in the game (Carl, 15 Nov 2026: "too instant and too
 *  unsatisfying... there should be some theatre"). A drumroll, the card grows to the middle of the screen and turns
 *  over, you cheer or groan, the table laughs or calls you jammy, then it goes on the pile, or the pile comes to you. */
const YAY = ["Woo hoo!", "Get in!", "Yes! Yes! YES!", "Never in doubt.", "Skill. Pure skill.", "Oh, you beauty!"];
const NOO = ["Noooo.", "Oh, come ON.", "Of course it was.", "Why is it always me?", "Brilliant. Just brilliant.", "I'd like a recount."];
async function flipTheatre(el, t0, evs) {
  const e = evs.find((x) => x.k === "flip" && x.p === S.me.id);
  if (!e || reduced() || !S.G) return;
  const left = 1300 - (Date.now() - t0);
  if (left > 0) await sleep(left);
  const r = el.getBoundingClientRect();
  const o = document.createElement("div");
  o.className = "reveal";
  o.innerHTML = `<span class="rv-in"><span class="rv-back">${back({ size: "lg" })}</span><span class="rv-face">${card(e.card, { size: "lg", s: S.G.settings })}</span></span>`;
  document.body.appendChild(o);
  el.style.visibility = "hidden";
  const cx = innerWidth / 2, cy = innerHeight * 0.42;
  const at = (x, y, sc, rot = 0) => `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sc}) rotate(${rot}deg)`;
  await o.animate([{ transform: at(r.left + r.width / 2, r.top + r.height / 2, 0.6) }, { transform: at(cx, cy, 1.6) }], { duration: 500, easing: "cubic-bezier(.2, .8, .3, 1)", fill: "forwards" }).finished;
  await sleep(250);
  o.classList.add("flipped"); snap();
  await sleep(600);
  o.classList.add(e.ok ? "good" : "bad");
  const others = S.G.g.seats.map((p) => p.id).filter((p) => p !== S.me.id);
  if (e.ok) {
    bubble(seatEl(S.me.id), anyOf(YAY), "good", 2200); buzz([20, 30, 20]);
    setTimeout(() => bubble(seatEl(anyOf(others)), anyOf(["Jammy.", "Typical.", "Lucky so-and-so.", "Oh, give over.", "Flukey."]), "", 2000), 600);
  } else {
    bubble(seatEl(S.me.id), anyOf(NOO), "bad", 2400); buzz([60, 40, 60]);
    others.forEach((p, i) => setTimeout(() => bubble(seatEl(p), anyOf(["Hahaha!", "lol", "Unlucky! (Not really.)", "Oh dear, oh dear.", "Pick 'em up!", `A ${cardName(e.card)}. Bless.`, "😂"]), "", 2000), 500 + i * 380));
  }
  await sleep(1500);
  const pf = document.querySelector("#pile .fan") || $("pile");
  const b = pf ? pf.getBoundingClientRect() : { left: cx, top: cy, width: 0, height: 0 };
  await o.animate([{ transform: at(cx, cy, 1.6) }, { transform: at(b.left + b.width / 2, b.top + b.height / 2, 0.9, (seedOf(e.card) % 21) - 10) }], { duration: 420, easing: "cubic-bezier(.5, 0, .7, .4)", fill: "forwards" }).finished;
  o.remove();
  if (!e.ok) {
    await sleep(250);
    const went = [...S.G.g.pile, e.card];
    const sweep = slideAway(document.querySelector(".mine .hand") || document.querySelector(".mine"), went);
    const fan = document.querySelector("#pile .fan"); if (fan) fan.style.visibility = "hidden";
    await sweep;
  }
}

/** A pick-up: the pile sweeps off the table to whoever's taking it, the cards spreading as they go (Carl, 15 Nov
 *  2026: "slide from the centre of the table to where the player is... more realistic and obvious"). */
function slideAway(toEl, cards) {
  const from = document.querySelector("#pile .fan") || $("pile");
  if (!toEl || !from || !cards || !cards.length || reduced()) return Promise.resolve();
  const a = from.getBoundingClientRect(), b = toEl.getBoundingClientRect();
  if (!a.width || !b.width) return Promise.resolve();
  const top = cards.slice(-6);
  const pw = parseFloat(getComputedStyle($("pile") || from).getPropertyValue("--pw")) || 60;
  const runs = top.map((c, i) => {
    const f = document.createElement("div");
    f.className = "slidecard";
    f.innerHTML = card(c, { size: "md", s: S.G.settings });
    document.body.appendChild(f);
    const w = f.getBoundingClientRect();
    const sc = pw / (w.width || pw);
    const seed = seedOf(c + i + S.G.id);
    const r0 = (seedOf(c + i) % 21) - 10;
    const x0 = a.left + a.width / 2 - w.width / 2 + i * 3, y0 = a.top + a.height / 2 - w.height / 2;
    const x1 = b.left + b.width / 2 - w.width / 2 + (i - (top.length - 1) / 2) * 14, y1 = b.top + b.height / 2 - w.height / 2;
    const anim = f.animate([
      { transform: `translate(${x0}px, ${y0}px) rotate(${r0}deg) scale(${sc})`, opacity: 1 },
      { transform: `translate(${(x0 + x1) / 2 + (i - top.length / 2) * 10}px, ${(y0 + y1) / 2}px) rotate(${r0 + (seed % 2 ? 1 : -1) * (40 + (seed % 90))}deg) scale(${sc * 0.85})`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x1}px, ${y1}px) rotate(${(i - (top.length - 1) / 2) * 8}deg) scale(.45)`, opacity: 0.2 },
    ], { duration: 700, delay: i * 70, easing: "cubic-bezier(.3, .1, .3, 1)", fill: "forwards" });
    return anim.finished.then(() => f.remove(), () => f.remove());
  });
  return Promise.all(runs);
}
/** Once the pile's more than three deep, say how many, getting smellier as it grows (Carl, 15 Nov 2026: "imply
 *  that's a lot of poo to pick up as the amount increases"). Stink lines from 9, flies from 13. */
function heapTag(n) {
  if (n <= 3) return "";
  const [cls, words] = n <= 5 ? ["h1", `${n} cards`] : n <= 8 ? ["h2", `${n}. A fair old heap 💩`] : n <= 12 ? ["h3", `${n}. Getting whiffy 💩💩`] : n <= 17 ? ["h4", `${n}! Hold your nose 💩💩💩`] : ["h5", `${n}!! Call the council 💩💩💩`];
  const stink = n >= 9 ? `<span class="stink"><i>〰</i><i>〰</i><i>〰</i></span>` : "";
  const flies = n >= 13 ? `<span class="flies"><i>🪰</i>${n >= 18 ? "<i>🪰</i>" : ""}</span>` : "";
  return `${stink}${flies}<span class="heap ${cls}">${words}</span>`;
}
function pileHtml(g, s) {
  if (!g.pile.length) return `<span class="mat"></span><span class="fan"></span>`;
  const top = g.pile.slice(-4);
  return `<span class="mat"></span><span class="fan">${top.map((c, i) => `<span class="pc" style="--i:${i};--r:${((seedOf(c + g.pile.length - top.length + i) % 21) - 10)}deg">${card(c, { size: "md", s })}</span>`).join("")}${heapTag(g.pile.length)}</span>`;
}

function oppPod(G, p, turnId, nextId) {
  const g = G.g;
  const hand = typeof p.hand === "number" ? p.hand : p.hand.length;
  const here = S.here.includes(p.id);
  const busy = S.doing[p.id];
  const status = p.out ? "" : G.auto && G.auto[p.id] ? `<small class="podstatus auto">🤖 AutoPlay</small>` : p.id === turnId ? `<small class="podstatus go">${here && busy === "picking" ? "Picking…" : "Their go"}</small>` : here ? `<small class="podstatus">looking 👀</small>` : "";
  const turn = p.id === turnId;
  const known = (p.known || []).slice();
  const out = p.out ? `<span class="outbadge">${p.out === 1 ? "Out first" : "Out"}</span>` : "";
  return `<div class="pod${turn ? " turn" : ""}${p.out ? " isout" : ""}${G.loser === p.id ? " guffhead" : ""}" data-pid="${p.id}">
    <div class="podhead"><span class="podav">${headOf(p.id, 34, wears(G, p.id), S.drop && wears(G, p.id))}</span><span class="podname">${esc(nameOf(p.id))}${here ? `<i class="dot" title="At the table now"></i>` : ""}${status}${p.out ? "" : podCount(p, hand)}${dangerTag(p.id)}</span>${out}</div>
    <div class="podcards">
      <span class="tablecards">${tableStack(p, "op", G.settings)}</span>
    </div>
    ${known.length ? `<div class="known" title="Cards everyone saw them pick up"><span class="kl">Picked up</span>${sortCards(known, G.settings).slice(-5).reverse().map((c) => `<span class="kc${c[1] === "H" || c[1] === "D" ? " red" : ""}">${RANK[c[0]] || c[0]}${SUIT[c[1]]}</span>`).join("")}${known.length > 5 ? `<span class="kmore">+${known.length - 5}</span>` : ""}</div>` : ""}
  </div>`;
}
/** The Guffhead danger meter (casual player review, 14 Nov 2026): a wobbling 💩 over whoever has the most cards left,
 *  so you can see who's winning without counting. Nobody when it's a tie, or before anyone's had a go. */
function dangerOf(G) {
  const g = G.g;
  if (G.status !== "playing" || g.phase !== "play" || g.turns < 2) return null;
  const left = (p) => (Array.isArray(p.hand) ? p.hand.length : p.hand) + p.up.length + (typeof p.down === "number" ? p.down : 0);
  const live = g.seats.filter((p) => !p.out).map((p) => ({ id: p.id, n: left(p) })).sort((a, b) => b.n - a.n);
  if (live.length < 2 || live[0].n === live[1].n) return null;
  return live[0].id;
}
const dangerTag = (pid) => (S.danger === pid ? `<small class="danger" title="Most cards left: heading for the 💩"><i>💩</i> in danger</small>` : "");
/** Face-down cards with the face-up ones sitting on them. */
/** "Play these now" over your face-up cards: a quick pointer the first time they're yours to play, then it fades
 *  (Carl, 15 Nov 2026: it stayed too long). Re-renders carry on the same fade rather than starting it again. */
function upTag(G) {
  S.upTag = S.upTag || {};
  const t0 = S.upTag[G.id] || (S.upTag[G.id] = Date.now());
  const age = Date.now() - t0;
  return age > 2600 ? "" : `<span class="locktag go fading" style="animation-delay:-${age}ms">▾ play these now</span>`;
}
/** How many cards they hold, as a little fan you can count at a glance, and once their face-up cards are gone, how
 *  many blind ones are left (Carl, 15 Nov 2026: "important to be clear how many cards they have in their hand as
 *  well as how many they have left in the blind pile"). */
function podCount(p, hand) {
  const downs = typeof p.down === "number" ? p.down : 0;
  const fan = hand ? `<span class="minifan" style="--n:${Math.min(hand, 8)}">${Array.from({ length: Math.min(hand, 8) }, (_, i) => `<i style="--i:${i}"></i>`).join("")}</span>` : "";
  const blind = !p.up.length && downs ? `<span class="blindn">${downs} face down</span>` : "";
  return `<small class="podcount">${fan}<span>${hand ? `${hand} in hand` : "Hand empty"}</span>${blind}</small>`;
}
function tableStack(p, size, s, o = {}) {
  const downs = typeof p.down === "number" ? p.down : 0;
  const n = Math.max(downs, p.up.length, 0);
  const slots = [];
  for (let i = 0; i < Math.max(n, 3); i++) {
    const hasDown = i < downs;
    const up = p.up[i];
    if (!hasDown && !up) { slots.push(`<span class="slot empty ${size}"></span>`); continue; }
    slots.push(`<span class="slot ${size}">${hasDown ? back({ size, tap: o.tapDown && !p.up.length ? i : null }) : ""}${up ? card(up, { size, cls: "onup", s, tap: o.tapUp, sel: S.sel.includes(up), dim: o.dimUp }) : ""}</span>`);
  }
  return slots.join("");
}

function myArea(G, me, turnId) {
  const s = G.settings;
  const zone = me.hand.length ? "hand" : me.up.length ? "up" : me.down ? "down" : null;
  const myGo = G.myGo && G.g.phase === "play" && !S.playing;
  const playable = new Set(myGo && G.options ? G.options.plays.flatMap((p) => p.cards) : []);
  const hand = Array.isArray(me.hand) ? me.hand : [];
  // while you wait you can pick the cards you mean to play (Words and Guff lets you play with the board off-turn)
  const prepick = G.status === "playing" && G.g.phase === "play" && !me.out && !G.myGo && zone === "hand";
  if (myGo) S.sel = S.sel.filter((c) => playable.has(c));
  const waiting = G.status === "playing" && G.g.phase === "play" && !me.out && !myGo;
  const ap = G.auto && G.auto[me.id];
  const canAuto = G.status === "playing" && G.g.phase === "play" && !me.out && !G.watching;
  return `<div class="mine${myGo ? " turn" : ""}${waiting ? " waiting" : ""}${me.out ? " isout" : ""}">
    <div class="myhead">${headOf(me.id, 34, wears(G, me.id), S.drop && wears(G, me.id))}<b>You${S.danger === me.id ? ` <small class="danger me" title="You've got the most cards left: heading for the 💩"><i>💩</i> danger</small>` : ""}</b>${me.out ? `<span class="outbadge">${me.out === 1 ? "Out first" : "Out"}</span>` : ""}${wears(G, me.id) && G.status === "playing" ? `<small class="soft">💩 from last time</small>` : ""}${canAuto ? `<button class="chip autobtn${ap ? " on" : ""}" id="autoBtn" aria-expanded="${!!S.autoMenu}">🤖 ${ap ? "On" : "Auto"}</button>` : ""}</div>
    ${canAuto && S.autoMenu && !ap ? autoMenu() : ""}
    ${canAuto && ap ? `<p class="autoline">🤖 ${ap.left == null ? "GuffBot's playing for you until you're back." : ap.left === 1 ? "GuffBot's got your next go." : `GuffBot's got your next ${ap.left} goes.`} <button class="linkish" data-auto="off">Stop</button></p>` : ""}
    <div class="mytable${zone === "hand" ? " locked" : ""}">${tableStack(me, "sm", s, { tapUp: myGo && zone === "up", tapDown: myGo && zone === "down", dimUp: zone === "hand" })}${zone === "hand" && (me.up.length || me.down) ? `<span class="locktag">🔒 after your hand</span>` : zone === "up" && myGo ? upTag(G) : ""}</div>
    ${prepick && S.sel.length ? `<p class="prepicked">Picked for your go. It'll be played only if it still goes, and only when you tap Play.</p>` : ""}
    <div class="hand" id="hand">${hand.length ? hand.map((c) => card(c, { size: "md", tap: myGo || prepick, sel: S.sel.includes(c), dim: myGo && !playable.has(c), s })).join("") : me.out ? `<p class="soft">You're out. ${G.status === "playing" ? "Sit back and enjoy the show." : ""}</p>` : `<p class="soft small">${zone === "up" ? "Hand's empty: play from your face-up cards." : zone === "down" ? "Blind now: tap a face-down card." : ""}</p>`}</div>
  </div>`;
}

/** AutoPlay (Carl, 13 Nov 2026): let GuffBot play for you for a go, three goes, or until you open the game again. */
function autoMenu() {
  return `<div class="automenu" role="menu"><b>Let GuffBot play for you</b>
    <button class="btn gold" data-auto="1">Just my next go</button>
    <button class="btn gold" data-auto="3">My next 3 goes</button>
    <button class="btn gold" data-auto="back">Until I'm back</button>
    <small>He plays with Ms GuffBot's brain, and stops the moment you play a card yourself.</small>
    <button class="linkish" id="autoCancel">Cancel</button></div>`;
}

/** Whose go it is, big, in one place, right above your cards (Carl, 11 Nov 2026: "Sometimes I think it's my go but it
 *  isn't"). Gold and pulsing when it's yours; dark, with their face, when it isn't, and how many goes until yours. */
function turnBanner(G, turnId) {
  const g = G.g, me = g.seats.find((p) => p.id === S.me.id);
  if (S.playing) return `<div class="turnbar catching"><span class="tb-main">Catching up…</span><small>Tap the table to skip ahead</small></div>`;
  if (!turnId) return "";
  if (G.myGo) {
    // just "Your go" (Carl, 15 Nov 2026: "all you need to see at a glance is that it's your go"); what to play is on
    // the pill on the table and the button below, and the full wording stays for screen readers
    return `<div class="turnbar yours slim" role="status" aria-label="Your go. ${esc(whatToDo(G))}">${headOf(S.me.id, 26, wears(G, S.me.id))}<span class="tb-main">Your go</span></div>`;
  }
  // how many goes until mine
  let wait = "";
  if (me && !me.out) {
    const between = [];
    let i = g.turn;
    for (let k = 0; k < g.seats.length; k++) {
      const id = nextAfter(g, i);
      if (!id || id === S.me.id) break;
      between.push(id);
      i = g.seats.findIndex((p) => p.id === id);
    }
    wait = between.length === 0 ? "You're next" : `Then ${between.map((id) => esc(nameOf(id))).join(", then ")}, then you`;
  } else if (me && me.out) wait = "You're out: sit back and enjoy it";
  const soon = wait === "You're next";
  const who = `${esc(nameOf(turnId))}'s go`;
  // a friend who isn't at the table: say so, and that we'll tell you (casual player review, 14 Nov 2026: "I don't
  // know what I'm waiting for")
  if (me && !me.out && !isHouse(turnId) && !S.here.includes(turnId)) wait += ". We'll ping you when it's your go";
  if (G.auto && G.auto[turnId]) wait = `GuffBot's playing for ${esc(nameOf(turnId))} · ${wait}`;
  const here = S.here.includes(turnId) && !isHouse(turnId);
  const busy = here && S.doing && S.doing[turnId] === "picking";
  // one line: whose go and how long till yours. What just happened lives at the top of the chat now (27 Nov 2026)
  return `<div class="turnbar theirs${soon ? " soon" : ""}" role="status">${headOf(turnId, 28, wears(G, turnId))}<span class="tb-main">${who}${here ? ` <i class="dot" title="At the table now"></i>` : ""}</span><small class="tb-wait">${busy ? "Picking cards… · " : ""}${wait}</small></div>`;
}

/** What to do on your go, in plain words (casual player review, 14 Nov 2026: one line that says it all). */
function whatToDo(G) {
  const o = G.options;
  if (!o) return "";
  const s = G.settings;
  if (o.zone === "down") return "Hand and face-up cards gone: flip one of your face-down cards. Pot luck!";
  const n = G.g.pile.length;
  const nxt = nameOf(nextAfter(G.g, G.g.turn) || "");
  if (!o.plays.length) return "Nothing you've got will go, so pick up the pile.";
  const w = needWords(G.g.pile, s);
  const an = (x) => (/^(8|ace|Ace)/.test(x) ? "an" : "a");
  let need = /anything/i.test(w) ? "Play any card" : /^Aces only/.test(w) ? "Play an ace" : `Play ${an(w)} ${w.replace(/^(Jack|Queen|King|Ace)/, (m) => m.toLowerCase())}`;
  const magic = [s.twoReset && "2", s.tenBurn && "10"].filter(Boolean);
  if (!/anything/i.test(w) && magic.length) need += ` (or a ${magic.join(" or ")})`;
  const from = o.zone === "up" ? " from your face-up cards" : "";
  return `${need}${from}.${o.pickUp && o.plays.length && s.pickUpAnyTime ? " Or pick up the pile." : ""}`;
}

function actionsHtml(G) {
  if (G.status !== "playing" || !G.myGo || G.g.phase !== "play" || S.playing) return "";
  const o = G.options;
  if (!o) return "";
  if (o.zone === "down") return `<p class="prompt">Tap one of your face-down cards to flip it.</p>`;
  const sel = S.sel;
  // nothing will go: one big button, the one you need, not a greyed-out one above it (Carl, 15 Nov 2026)
  if (!o.plays.length && o.pickUp) return `<button class="btn gold big pickonly" id="pickBtn">Pick up the pile (${G.g.pile.length})<small>then it's ${esc(nameOf(nextAfter(G.g, G.g.turn) || ""))}'s go</small></button>`;
  const label = S.warn ? S.warn : sel.length ? `Play ${sel.length === 1 ? `the ${cardName(sel[0])}` : `${["", "", "two", "three", "four"][sel.length] || sel.length} ${pluralOf(sel[0])}`}` : o.plays.length ? "Pick a card (double-tap to play)" : "Nothing will go";
  return `<button class="btn gold big${S.warn ? " armed" : ""}" id="playBtn"${sel.length ? "" : " disabled"}>${esc(label)}</button>${o.pickUp ? `<button class="btn ghost pickbtn" id="pickBtn">Pick up ${G.g.pile.length}<small>then it's ${esc(nameOf(nextAfter(G.g, G.g.turn) || ""))}'s go</small></button>` : ""}`;
}

function statusLine(G) {
  const g = G.g;
  const seed = seedOf(`${G.id}:${g.seq}`);
  const names = namesFor(G);
  if (G.status === "finished" && S.playing) return `<p class="patter">The last few goes…</p>`;
  if (G.status === "finished") return `<p class="patter">${G.loser === S.me.id ? "💩 You're the Guffhead." : `${esc(names[G.loser] || "Someone")} is the Guffhead.`}</p>`;
  if (g.phase === "swap") return `<p class="patter">Waiting for ${esc(G.required.map((p) => names[p]).join(" and "))} to pick their face-up cards.</p>`;
  if (G.myGo) return `<p class="patter loud">${esc(say("yourGo", seed, { name: S.me.name }))}</p>`;
  return `<p class="patter">${esc(say("waiting", seed, { name: G.required.map((p) => nameOf(p)).join(" and ") }))}</p>`;
}
function presenceHtml() {
  if (!S.G || S.G.status !== "playing") return "";
  const others = S.here.filter((p) => !isHouse(p));
  if (!others.length) return "";
  return `<p class="live">🍺 <b>Live</b>: ${esc(others.map(nameOf).join(" and "))} ${others.length > 1 ? "are" : "is"} at the table</p>`;
}
function renderPresence() { const el = $("presence"); if (el) el.innerHTML = presenceHtml(); }

function momentChip(G) {
  return S.moment && !G.watching && !S.playing ? `<div class="talkbox"><button class="chip share" id="shareMoment" data-what="${S.moment.what}">📣 ${esc(S.moment.text)} Share it</button></div>` : "";
}
/** What just happened, in one line, for the banner: the last move, then GuffBot's quip on it if he's on. */
function lastLine(G) {
  if (S.playing) return null;
  const names = namesFor(G);
  const recent = S.evs.slice(-12).reverse();
  const lastMove = recent.find((e) => ["play", "pickup", "flip", "skip", "out", "over"].includes(e.k));
  if (!lastMove) return null;
  // GuffBot talks about the move shown, and calls you by your name ("Carl picks up 7", not "You picks up 7")
  const real = Object.fromEntries(G.players.map((p) => [p, nameOf(p)]));
  const quip = S.talk ? comment(lastMove, real, S.me.id) : null;
  const chatty = !G.watching && G.players.filter((p) => !isHouse(p)).length > 1;
  const throwable = chatty && lastMove.p && lastMove.p !== S.me.id && !isHouse(lastMove.p);
  return {
    html: `<span class="tb-move">${esc(describe(lastMove, names, S.me.id))}${lastMove.autopilot ? " (GuffBot played it)" : ""}</span>${quip ? ` <span class="tb-quip">${esc(quip)}</span>` : ""}`,
    throws: throwable ? `<span class="throw tb-throw">${["😂", "😱", "👏"].map((e) => `<button data-throw="${e}" data-seq="${lastMove.seq}" aria-label="Throw ${e}">${e}</button>`).join("")}</span>` : "",
  };
}
function lastTalk(G) {
  if (S.playing) return "";
  const names = namesFor(G);
  const recent = S.evs.slice(-12).reverse();
  const roomLine = recent.map(room).find(Boolean);
  const real = Object.fromEntries(G.players.map((p) => [p, nameOf(p)]));
  const line = S.talk ? recent.slice(0, 6).map((e) => comment(e, real, S.me.id)).find(Boolean) : null;
  const lastMove = recent.find((e) => ["play", "pickup", "flip", "skip", "out", "over"].includes(e.k));
  const chatty = !G.watching && G.players.filter((p) => !isHouse(p)).length > 1;
  const throwable = chatty && lastMove && lastMove.p && lastMove.p !== S.me.id && !isHouse(lastMove.p);
  const moment = S.moment && !G.watching ? `<button class="chip share" id="shareMoment" data-what="${S.moment.what}">📣 ${esc(S.moment.text)} Share it</button>` : "";
  return `<div class="talkbox">${moment}${lastMove ? `<p class="lastmove">${headOf(lastMove.p || lastMove.loser, 22)} <span>${esc(describe(lastMove, names, S.me.id))}${lastMove.autopilot ? ` <small class="tag">(GuffBot played it)</small>` : ""}</span>${throwable ? `<span class="throw">${["😂", "😱", "👏"].map((e) => `<button data-throw="${e}" data-seq="${lastMove.seq}" aria-label="Throw ${e}">${e}</button>`).join("")}</span>` : ""}</p>` : ""}${line ? `<p class="guffbot">${headOf("guffbot", 22)} ${esc(line)}</p>` : ""}${roomLine && S.talk ? `<p class="room">${esc(roomLine)}</p>` : ""}</div>`;
}

function finalCard(G) {
  const names = namesFor(G);
  const order = G.g.finished;
  const lost = G.loser === S.me.id;
  const human = G.players.filter((p) => !isHouse(p));
  const fuss = (G.fuss || []).map((f) => `<p class="fussline ${f.kind}"><span class="trophy">${f.emoji}</span> <b>${esc(f.pid === S.me.id ? "You" : names[f.pid])}</b> ${esc(f.pid === S.me.id ? f.text.replace(/^burned/, "burned") : f.text)}</p>`).join("");
  const loserName = G.loser ? (G.loser === S.me.id ? S.me.name : G.names[G.loser]) : null;
  return `<div class="final${lost ? " lost" : ""}">
    <div class="board">${boardSvg({ id: G.id, names: G.players.map((p) => (p === S.me.id ? S.me.name : G.names[p])), loser: loserName, order: order.map((p) => (p === S.me.id ? S.me.name : G.names[p])), size: 280 })}</div>
    ${lost ? "" : `<div class="bigemoji">${["🍺", "🎉", "🥳", "🕺🏻", "😅", "🙌", "🍻", "😎", "🫡", "🎊"][seedOf(G.id) % 10]}</div>`}
    ${G.loser ? `<div class="crowning">${headOf(G.loser, 84, true, S.drop)}</div>` : ""}
    <h3>${lost ? "You're the Guffhead" : `${esc(names[G.loser] || "Someone")} is the Guffhead`}</h3>
    ${fuss ? `<div class="fusses">${fuss}</div>` : ""}
    <ol class="order" aria-label="Finishing order">${order.map((p) => `<li>${headOf(p, 24)} ${esc(names[p])}</li>`).join("")}${G.loser ? `<li class="last">${headOf(G.loser, 24)} ${esc(names[G.loser])} 💩</li>` : ""}</ol>
    <div class="endbtns">
      ${G.watching ? "" : G.next ? `<a class="btn gold" href="#/game/${G.next}">To the next game ▸</a>` : `<button class="btn gold" id="again">Deal again${G.loser && !isHouse(G.loser) && G.loser !== S.me.id ? ` (${esc(names[G.loser])} deals)` : ""}</button>`}
      <a class="btn tvbtn" href="#/highlights/${G.id}">📺 Watch the highlights</a>
      ${G.watching ? "" : `<button class="btn ghost" id="inviteEnd">📨 Take on a friend: send an invite</button>`}
      <div class="row2"><a class="btn ghost" href="#/replay/${G.id}">📼 Watch the replay</a>${G.watching ? "" : `<button class="btn ghost" id="shareGame">📣 Share</button>`}</div>
    </div>
    <p class="small soft">${human.length > 1 ? (G.reigning && G.reigning !== G.loser ? `The 💩 passes from ${esc(names[G.reigning])} to ${esc(names[G.loser])}.` : G.reigning === G.loser ? `${esc(names[G.loser])} keeps the 💩. Again.` : `${esc(names[G.loser])} wears the 💩 until someone else loses.`) : "Practice against the house: it's in your record, not the league."}</p>
    ${S.me.guest ? `<p class="guestnote">Enjoyed that? Deal again, or invite a friend from your games: anyone who likes S***head will like this.</p>` : ""}
    ${crackerHtml(G)}
  </div>`;
}

/* ---------- the cracker (Christmas, from CountGuff): pull it once on the end card in December ---------- */
const CRACKER_JOKES = [
  ["Why did the 10 go to the bonfire?", "It was asked to burn the pile. It took it personally."],
  ["What's Ms GuffBot's favourite carol?", "Deck the Halls. She counted every card in it."],
  ["Why did GuffBot bring a ladder to the card game?", "He heard the stakes were high. They were a pickled egg."],
  ["What do you call a four of a kind on Christmas Day?", "A miracle. Also, a bonfire."],
  ["Why was the 2 so popular at the party?", "It goes with anything."],
  ["What did the Guffhead get for Christmas?", "The 💩. Again. Wrapped this time."],
  ["Why did Biscuit sit under the card table?", "Someone said there'd be a pile."],
  ["What's Pam's favourite card game?", "Last orders. Everybody loses."],
  ["Why did the ace refuse the 7?", "It didn't do small talk."],
  ["How does GuffBot keep his flat cap on in the snow?", "He doesn't. That's why it's a Santa hat this month."],
];
const CRACKER_GIFTS = ["a tiny pack of cards, no 10s", "a plastic moustache", "a fortune-telling fish, already curling", "a single die", "a keyring with no keys", "a bottle opener shaped like a pint", "a beer mat with a hole in it", "a whistle, confiscated by Pam"];
function crackerHtml(G) {
  if (!XMAS) return "";
  const r = Math.imul(seedOf(`${G.id}:cracker`), 2654435761) >>> 0;
  const joke = CRACKER_JOKES[r % CRACKER_JOKES.length], gift = CRACKER_GIFTS[(r >>> 8) % CRACKER_GIFTS.length];
  if (store.get(`gh:cracker:${G.id}`)) return `<div class="cracker done"><p class="small"><b>Cracker joke:</b> ${esc(joke[0])} <i>${esc(joke[1])}</i></p></div>`;
  return `<button class="cracker" id="cracker" data-q="${esc(joke[0])}" data-a="${esc(joke[1])}" data-gift="${esc(gift)}"><span class="crackersvg">🎉</span><span class="small">🎄 Pull the cracker</span></button>`;
}
function wireCracker(G) {
  const el = $("cracker");
  if (!el) return;
  el.onclick = () => {
    if (el.classList.contains("pulled")) return;
    el.classList.add("pulled");
    store.set(`gh:cracker:${G.id}`, 1);
    buzz([30, 30, 60]);
    el.innerHTML = `<span class="bang">BANG!</span><p class="joke"><b>${esc(el.dataset.q)}</b></p><p class="punch">${esc(el.dataset.a)}</p><p class="small soft">Inside: a paper hat and ${esc(el.dataset.gift)}.</p>`;
  };
}

function logHtml(G) {
  const names = namesFor(G);
  const rows = S.evs.slice(-80).map((e) => { const t = describe(e, names, S.me.id); return t ? `<li class="${e.k}${e.burn ? " burn" : ""}">${esc(t)}${e.autopilot ? " <small>(GuffBot played it)</small>" : e.auto ? " <small>(no choice)</small>" : ""}</li>` : ""; }).filter(Boolean).reverse();
  return `<ol class="evlog">${rows.join("")}</ol>`;
}

/* ---------- the chat card (27 Nov 2026, CountGuff's way) ----------
   Open, right under the game. On top, what just happened and GuffBot's nudge to say something about it (a big
   pick-up, a burn, someone going out); then the conversation as phone-style bubbles; then the box and your emoji.
   Polls only patch the messages, and nothing repaints while you're typing. */
const typingChat = () => document.activeElement && document.activeElement.id === "chatText";
function keepChat() {
  const ta = $("chatText");
  return { text: ta ? ta.value : "", focused: typingChat() };
}
const SHOW_N = 12;
function chatCardHtml(G, chatty) {
  const humans = G.players.filter((p) => p !== S.me.id && !isHouse(p));
  const them = humans.length ? humans.map(nameOf).join(" and ") : "";
  const n = unread();
  const head = `<div class="chathead"><h2>${chatty ? `Chat with ${esc(them)}` : "The table"}${n ? ` <span class="count">${n}</span>` : ""}</h2>${G.status === "playing" || !chatty ? `<button class="chip invchip" id="inviteGame">📨 Invite</button>` : ""}</div>`;
  const body = chatty
    ? `<div class="chat" id="chat"></div>
       <form id="chatForm" class="chatform"><textarea id="chatText" rows="1" maxlength="280" placeholder="Say something to ${esc(them)}…" autocomplete="off" enterkeyhint="send"></textarea><button class="btn small sendbtn">Send</button></form>
       ${quickEmojiRow()}`
    : `<p class="soloinvite">It's just you and the house. <b>Invite a friend</b> and you can chat while you play (they can join mid-game).</p>`;
  return `<section class="chatcard" id="chatCard">${head}${natterHtml(G, chatty)}${body}</section>`;
}
/** The last move, GuffBot's line about it, and (for a big moment) a nudge to say something, with emoji to throw. */
function natterHtml(G, chatty) {
  if (S.playing) return "";
  const names = namesFor(G);
  const recent = S.evs.slice(-12).reverse();
  const lastMove = recent.find((e) => ["play", "pickup", "flip", "skip", "out", "over"].includes(e.k));
  if (!lastMove) return "";
  const real = Object.fromEntries(G.players.map((p) => [p, nameOf(p)]));
  const quip = S.talk ? comment(lastMove, real, S.me.id) : null;
  const nudge = chatty ? nudgeLine(G, lastMove) : null;
  const throwable = chatty && lastMove.p && lastMove.p !== S.me.id && !isHouse(lastMove.p);
  const throws = throwable ? `<span class="throw">${["😂", "😱", "👏", "💩"].map((e) => `<button data-throw="${e}" data-seq="${lastMove.seq}" aria-label="Throw ${e}">${e}</button>`).join("")}</span>` : "";
  return `<div class="natter${nudge ? " loud" : ""}">
    <p class="nat-move">${headOf(lastMove.p || lastMove.loser, 24)}<span>${esc(describe(lastMove, names, S.me.id))}${lastMove.autopilot ? ` <small class="soft">(GuffBot played it)</small>` : ""}</span></p>
    ${nudge || quip ? `<p class="nat-bot">${headOf("guffbot", 24)}<span>${esc(nudge || quip)}</span></p>` : ""}
    ${throws}
  </div>`;
}
function nudgeLine(G, e) {
  const pick = (xs) => xs[seedOf(`${G.id}:${e.seq}`) % xs.length];
  const me = e.p === S.me.id, who = nameOf(e.p);
  if (e.k === "over" && e.loser) return e.loser === S.me.id ? pick(["You're the Guffhead. Say something before they do.", "💩 on your head. Gracious loser, or demand a rematch?"]) : pick([`${nameOf(e.loser)} is the Guffhead. Be gracious. Or don't.`, `The 💩 goes to ${nameOf(e.loser)}. Anything to say?`]);
  if (e.k === "out") return me ? pick(["You're out and safe. A little wave, perhaps?", "Safe! Modesty is optional."]) : pick([`${who} is out and safe. Congratulations, through gritted teeth?`, `${who} has escaped. Say well played?`]);
  if (e.k === "pickup" && e.n >= 6) return me ? pick([`You picked up ${e.n}. Get your excuse in first.`, `${e.n} cards. Blame the dealer?`]) : pick([`${who} just picked up ${e.n}. That deserves a word.`, `${e.n} cards for ${who}. Commiserate, or gloat?`]);
  if (e.k === "play" && e.burn) return me ? pick(["You burned it. Smug is allowed.", "Up in smoke, thanks to you. Say something."]) : pick([`${who} burned the pile. Lucky, or genius? Discuss.`, `${who} sent it up in smoke. Comment?`]);
  if (e.k === "flip" && !e.ok) return me ? "Blind flip, no luck. Have a moan." : `${who}'s blind flip didn't go. Sympathy, or a 😂?`;
  return null;
}
function renderChat(keep) {
  const el = $("chat");
  if (!el) return;
  const all = S.chat;
  const shown = S.chatAll ? all : all.slice(-SHOW_N);
  el.innerHTML = (all.length > shown.length ? `<button class="linkish earlier" id="chatEarlier">Earlier messages (${all.length - shown.length})</button>` : "")
    + (all.length ? shown.map(chatLine).join("") : `<p class="soft small empty">Nothing said yet. ${S.G && S.G.status === "playing" ? "A word before their go can work wonders." : "Say good game?"}</p>`);
  const e = $("chatEarlier"); if (e) e.onclick = () => { S.chatAll = true; renderChat(); };
  const ta = $("chatText");
  if (ta && keep) { if (keep.text) ta.value = keep.text; growChat(ta); if (keep.focused) ta.focus({ preventScroll: true }); }
  watchChat();
  refreshPeek();
}
/** One chat line as a bubble. "[e:123] 😂" is an emoji thrown at a go: shown with what it was thrown at. */
function chatLine(m) {
  const mine = m.player_id === S.me.id;
  let text = m.text, at = "";
  const t = /^\[e:(\d+)\] (.+)$/.exec(text);
  if (t) {
    text = t[2];
    const e = S.evs.find((x) => x.seq === Number(t[1]));
    const d = e ? describe(e, namesFor(S.G), S.me.id) : null;
    at = d ? `<small class="at">at “${esc(d.replace(/\.$/, ""))}”</small>` : "";
  }
  const big = emojiOnly(text);
  return `<div class="msg${mine ? " me" : ""}"><span class="who">${headOf(m.player_id, 18)}${esc(you(m.player_id))}</span><span class="txt${big ? " emoonly" : ""}">${esc(text).replace(/\n/g, "<br>")}</span>${at}</div>`;
}
function growChat(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; }
/** Read when you can see it: the chat counts as read once it's on screen. Until then a pill floats at the bottom. */
function watchChat() {
  const card = $("chatCard");
  if (S.chatObs) S.chatObs.disconnect();
  if (!card || !("IntersectionObserver" in window)) { S.chatSeen = true; return; }
  S.chatObs = new IntersectionObserver(([en]) => { S.chatSeen = en.isIntersecting; if (S.chatSeen) markRead(); refreshPeek(); }, { threshold: 0.15 });
  S.chatObs.observe(card);
}
/* Emoji in chat (CountGuff): your five most recent on a quick row; one to three emoji on their own are shown big. */
const START_EMOJI = ["😂", "💩", "🔥", "😱", "🍺"];
const EMOJI_RE = /\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)*/gu;
const emojiIn = (t) => String(t || "").match(EMOJI_RE) || [];
const emojiOnly = (t) => { const x = String(t || "").trim(), m = emojiIn(x); return m.length > 0 && m.length <= 3 && !x.replace(EMOJI_RE, "").trim(); };
const quickEmoji = () => { const r = store.get("gh:emoji") || []; return [...r, ...START_EMOJI.filter((x) => !r.includes(x))].slice(0, 5); };
function noteEmoji(text) { let r = store.get("gh:emoji") || []; for (const e of emojiIn(text)) r = [e, ...r.filter((x) => x !== e)]; store.set("gh:emoji", r.slice(0, 24)); }
const quickEmojiRow = () => `<div class="emojirow">${quickEmoji().map((e) => `<button class="emo" data-emoji="${e}" aria-label="Send ${e}">${e}</button>`).join("")}</div>`;
async function sendChat(text) {
  try {
    await api(`/games/${S.G.id}/chat`, { method: "POST", body: { text } });
    noteEmoji(text.replace(/^\[e:\d+\] /, ""));
    await pollGame(true);
    markRead();
    const q = document.querySelector(".chatcard .emojirow");
    if (q) { q.outerHTML = quickEmojiRow(); wireEmoji(); }
    return true;
  } catch (er) { toast(er.message); return false; }
}
function wireEmoji() { document.querySelectorAll("[data-emoji]").forEach((b) => (b.onclick = () => sendChat(b.dataset.emoji))); }
/* the chat peek under the table, with a red count of what you haven't read (Words and Guff) */
const readKey = () => `gh:read:${S.G.id}`;
const unread = () => { const r = Number(store.get(readKey()) || 0); return S.chat.filter((m) => m.id > r && m.player_id !== S.me.id).length; };
function markRead() { if (S.chat.length) store.set(readKey(), S.chat[S.chat.length - 1].id); }
/** A pill at the bottom when someone's said something and the chat's off screen. Tap it to go to the chat. */
function refreshPeek() {
  const n = unread();
  let p = $("chatpill");
  const head = document.querySelector(".chathead .count");
  if (head) { if (n) head.textContent = n; else head.remove(); }
  else if (n) { const h2 = document.querySelector(".chathead h2"); if (h2) h2.insertAdjacentHTML("beforeend", ` <span class="count">${n}</span>`); }
  if (!n || S.chatSeen || !$("chatCard")) { if (p) p.remove(); return; }
  const last = S.chat.filter((m) => m.player_id !== S.me.id).slice(-1)[0];
  if (!p) { p = Object.assign(document.createElement("button"), { id: "chatpill", className: "chatpill" }); document.body.appendChild(p); }
  p.innerHTML = `${headOf(last.player_id, 22)}<span class="peektext"><b>${esc(you(last.player_id))}</b> ${esc(last.text.replace(/^\[e:\d+\] /, ""))}</span>${n > 1 ? `<span class="count">${n}</span>` : ""}<span class="arrow">▾</span>`;
  p.onclick = () => { const c = $("chatCard"); if (c) c.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); };
}

/* ---------- after your go: is another game waiting for you? (CountGuff's next-game toast) ---------- */
async function offerNext(fromId) {
  // against just the house your go comes straight back, so no nudge to go elsewhere (it sat over the catch-up)
  if (S.G && S.G.id === fromId && S.G.players.every((p) => p === S.me.id || isHouse(p))) return;
  let games;
  try { games = (await api("/games")).games; } catch { return; }
  S.games = games;
  badge(waitingOnMe(games));
  const next = games.filter((g) => g.status === "playing" && g.myGo && g.id !== fromId);
  if (!next.length || !S.G || S.G.id !== fromId) return;
  const g = next[0];
  const t = $("nexttoast") || Object.assign(document.createElement("div"), { id: "nexttoast", className: "nexttoast" });
  t.innerHTML = `<a href="#/game/${g.id}"><b>Your go v ${esc(g.opps.map((p) => g.names[p]).join(", "))}</b>${next.length > 1 ? ` <small>+${next.length - 1} more</small>` : ""} <span class="arrow">▸</span></a><button class="x" aria-label="Dismiss">×</button>`;
  document.body.appendChild(t);
  t.querySelector(".x").onclick = () => t.remove();
  t.querySelector("a").onclick = () => t.remove();
  clearTimeout(offerNext.t);
  offerNext.t = setTimeout(() => t.remove(), 15000);
}

/* ---------- rare moments worth sharing (Words and Guff's Share this move, rare so it never nags) ---------- */
function rareMoment(evs) {
  const me = S.me.id;
  const four = evs.find((e) => e.k === "play" && e.p === me && e.burn === "four");
  if (four) return { what: "four", text: `Four ${pluralOf(four.cards[0])}. Burned. 🔥` };
  const flip = evs.findIndex((e) => e.k === "flip" && e.p === me && e.ok);
  if (flip >= 0 && evs.slice(flip).some((e) => e.k === "out" && e.p === me)) return { what: "blind", text: "Went out on a blind flip. Didn't even look. 😎" };
  const big = evs.find((e) => e.k === "play" && e.p === me && e.burn === "ten" && e.pile >= 12);
  if (big) return { what: "bonfire", text: `Burned ${big.pile} cards with one 10. 🚒` };
  return null;
}
async function shareMoment(G, what) {
  const m = S.moment && S.moment.what === what ? S.moment : null;
  const others = G.players.filter((p) => p !== S.me.id).map((p) => G.names[p]).join(", ");
  await shareIt(G, `${m ? m.text : "Guffhead"} Guffhead v ${others}.`);
  S.moment = null;
}
async function shareBoard(G) {
  const names = namesFor(G);
  const text = G.loser === S.me.id ? `I'm the Guffhead. 💩 Wearing it until one of you loses.` : `${names[G.loser]} is the Guffhead. 💩 I got away with it.`;
  await shareIt(G, text, true);
}
/** Share a line, with the game's chalkboard as a picture where the phone allows it. */
async function shareIt(G, text, withBoard = false) {
  const url = `${location.origin}/`;
  try {
    let files;
    if (withBoard && navigator.canShare) {
      const blob = await boardPng({ id: G.id, names: G.players.map((p) => G.names[p]), loser: G.loser ? G.names[G.loser] : null, order: G.g.finished.map((p) => G.names[p]) });
      const f = new File([blob], "guffhead.png", { type: "image/png" });
      if (navigator.canShare({ files: [f] })) files = [f];
    }
    if (navigator.share) { await navigator.share(files ? { text: `${text} ${url}`, files } : { text, url }); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast("Copied. Paste it into the WhatsApp group."); } catch { toast(text, 5000); }
}

/* ---------- Biscuit pays a visit if you stare at your go for a minute (Words and Guff's idle animation) ---------- */
function stopIdle() { clearTimeout(S.idleT); clearTimeout(S.pubT); const d = $("biscuit"); if (d) d.remove(); document.querySelectorAll(".pubbit").forEach((x) => x.remove()); }
function startIdle(G) {
  stopIdle();
  if (!G.myGo || G.status !== "playing" || G.g.phase !== "play" || reduced()) return;
  const key = `${G.id}:${G.g.seq}`;
  if (S.idleSeen === key) return;
  S.idleT = setTimeout(() => {
    if (!S.G || S.G.id !== G.id || S.G.g.seq !== G.g.seq) return;
    S.idleSeen = key;
    const d = document.createElement("div");
    d.id = "biscuit"; d.className = "biscuit";
    d.innerHTML = `<span class="dog">🐕</span><span class="bubble">${["Biscuit sits at your feet and whines.", "Biscuit has seen enough. Play something.", "Biscuit yawns. Loudly.", "Biscuit nudges your hand. The low ones, he reckons."][G.g.seq % 4]}</span>`;
    document.body.appendChild(d);
    setTimeout(() => d.classList.add("leave"), 6500);
    setTimeout(() => d.remove(), 8000);
  }, 60000);
}

/* ---------- pub life (Carl, 15 Nov 2026): now and then, something happens in the pub. A packet of crisps lands on the
   table, someone's told it's their round, a tray of drinks comes over (and somebody gets a cocktail with an umbrella),
   Wonderwall goes on the jukebox. Rare on purpose: at most one roll each time you open a game, about a one in three
   chance, and no more than two in a game per day, so it stays a surprise. ---------- */
const PUB = ["crisps", "round", "tray", "scratchings", "jukebox", "darts", "bell", "biscuit"];
function pubLife(G) {
  if (G.status !== "playing" || G.g.phase !== "play" || reduced() || S.pubTried === G.id) return;
  S.pubTried = G.id;
  const force = new URLSearchParams(location.search).get("pub");   // ?pub=tray to see one straight away
  if (force && PUB.includes(force)) { setTimeout(() => S.G && pubMoment(S.G, force), 1500); return; }
  const k = `gh:pub:${G.id}:${tonight()}`, n = store.get(k) || 0;
  if (n >= 2 || Math.random() > 0.35) return;
  clearTimeout(S.pubT);
  S.pubT = setTimeout(() => {
    if (!S.G || S.G.id !== G.id || S.playing || S.sheet || location.hash !== `#/game/${G.id}`) return;
    const late = new Date().getHours() >= 22;
    const last = store.get("gh:pub:last");
    const pool = PUB.filter((m) => m !== last && (m !== "bell" || late));
    const m = pool[Math.floor(Math.random() * pool.length)];
    store.set(k, n + 1); store.set("gh:pub:last", m);
    pubMoment(S.G, m);
  }, 7000 + Math.random() * 16000);
}
const anyOf = (a) => a[Math.floor(Math.random() * a.length)];
function seatEl(pid) {
  if (pid === S.me.id) return document.querySelector(".mine .avatar") || document.querySelector(".mine");
  const pod = document.querySelector(`.pod[data-pid="${pid}"]`);
  return pod ? pod.querySelector(".podav") || pod : null;
}
function pubProp(html, cls, ms = 7000) {
  const t = $("table");
  if (!t) return null;
  const el = document.createElement("div");
  el.className = `pubbit pubprop ${cls}`;
  el.innerHTML = html;
  t.appendChild(el);
  setTimeout(() => el.classList.add("gone"), ms);
  setTimeout(() => el.remove(), ms + 600);
  return el;
}
function pubMoment(G, m) {
  const seats = G.g.seats.map((p) => p.id);
  const others = seats.filter((p) => p !== S.me.id);
  const who = anyOf(others);
  const nm = (p) => (p === S.me.id ? S.me.name : nameOf(p));
  const say = (p, text, at = 900) => setTimeout(() => bubble(seatEl(p), text, "", 3400), at);
  if (m === "crisps") {
    const f = anyOf([["DRY ROASTED", "dry", "Anyone want some dry roasted?"], ["SALT & VINEGAR", "sv", "Crisps! Salt and vinegar, I'm afraid."], ["PRAWN COCKTAIL", "prawn", "Who opened the prawn cocktail? It's everywhere."], ["CHEESE & ONION", "co", "Cheese and onion. Breathe the other way, please."]]);
    pubProp(`<span class="packet ${f[1]}"><b>${f[0]}</b></span>`, "crisps");
    say(who, f[2]);
  } else if (m === "round") {
    const to = anyOf(seats.filter((p) => p !== who));
    say(who, anyOf([`${nm(to)}, it's your round. Get them in.`, `Whose round is it? ${nm(to)}'s, I reckon.`, `${nm(to)}'s been nursing that half for an hour.`, `Same again, ${nm(to)}? Lovely, ta.`]), 300);
  } else if (m === "tray") {
    pubProp(`<span class="tray">🍺🍺🍹🍺</span>`, "traycross", 2600);
    const fancy = anyOf(seats);
    seats.forEach((p, i) => setTimeout(() => {
      const el = seatEl(p); if (!el) return;
      const r = el.getBoundingClientRect();
      const d = document.createElement("div");
      d.className = "pubbit drink"; d.textContent = p === fancy ? anyOf(["🍹", "🍸"]) : Math.random() < 0.15 ? "🥤" : "🍺";
      d.style.left = `${r.right - 6}px`; d.style.top = `${r.bottom - 22}px`;
      document.body.appendChild(d);
      setTimeout(() => d.classList.add("gone"), 11000); setTimeout(() => d.remove(), 11600);
    }, 1400 + i * 260));
    const teaser = anyOf(seats.filter((p) => p !== fancy)) || who;
    say(teaser, anyOf([`Nice umbrella, ${nm(fancy)}.`, `${nm(fancy)}, who orders a cocktail in here?`, `Pint for everyone. And whatever ${nm(fancy)}'s got.`]), 2600 + seats.length * 260);
  } else if (m === "scratchings") {
    pubProp(`<span class="packet pork"><b>PORK SCRATCHINGS</b></span>`, "crisps");
    say(who, anyOf(["Pork scratching? No? More for me.", "Mind your fillings on these.", "Proper pub food, this."]));
  } else if (m === "jukebox") {
    const b = document.createElement("div");
    b.className = "pubbit notes"; b.innerHTML = "<span>🎵</span><span>🎶</span><span>🎵</span>";
    document.body.appendChild(b); setTimeout(() => b.remove(), 6500);
    say(who, anyOf(["Who's put Wonderwall on again?", "Not Mr Brightside. Not again.", "Come On Eileen. Brace yourselves.", "Someone's put Sweet Caroline on. Here we go."]), 1200);
  } else if (m === "darts") {
    const d = document.createElement("div");
    d.className = "pubbit dart"; d.textContent = "🎯";
    document.body.appendChild(d); setTimeout(() => d.remove(), 2000);
    say(who, anyOf(["That nearly had my eye out!", "Sorry! Sorry. The darts lot.", "Treble twenty, my foot."]), 1300);
  } else if (m === "bell") {
    const b = document.createElement("div");
    b.className = "pubbit bell"; b.textContent = "🔔";
    document.body.appendChild(b); setTimeout(() => b.remove(), 4000);
    say(who, anyOf(["Last orders! Quick, play something.", "Last orders. One more hand?", "That's the bell. Same again?"]), 900);
  } else if (m === "biscuit") {
    const d = document.createElement("div");
    d.id = "biscuit"; d.className = "biscuit pubbit";
    d.innerHTML = `<span class="dog">🐕</span><span class="bubble">${anyOf(["Biscuit wanders through, looking for dropped crisps.", "Biscuit has found a chip. Biscuit is happy.", "Biscuit sniffs the table. Nothing. Moves on."])}</span>`;
    document.body.appendChild(d);
    setTimeout(() => d.classList.add("leave"), 5500); setTimeout(() => d.remove(), 7000);
  }
}

// the How it works card can be reopened from the Rules tab
document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#howItWorks") && S.G) howItWorks(S.G); });
function wireGame() {
  const G = S.G;
  const app = $("app");
  app.querySelectorAll("[data-card]").forEach((el) => {
    const go = () => { if (S.ignoreTap && Date.now() - S.ignoreTap < 300) return; tapCard(el.dataset.card); };
    el.onclick = go;
    el.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
  });
  app.querySelectorAll("[data-down]").forEach((el) => { el.onclick = () => {
    if (!G.myGo || !G.options || G.options.zone !== "down" || S.busy) return;
    el.classList.add("flipping");
    const t0 = Date.now();
    if (!reduced()) bubble(seatEl(S.me.id), anyOf(["🥁 Here goes…", "🥁 Come on…", "🤞 Please be good…", "🥁 Moment of truth…"]), "", 1100);
    doAct({ act: "flip", index: Number(el.dataset.down) }, (evs) => flipTheatre(el, t0, evs));
  }; });
  if ($("playBtn")) $("playBtn").onclick = () => playSelected();
  wireDrag();
  if ($("autoBtn")) $("autoBtn").onclick = () => {
    const G = S.G;
    if (G.auto && G.auto[S.me.id]) { doAct({ act: "autoplay", off: true }); return; }
    S.autoMenu = !S.autoMenu; renderGame();
  };
  if ($("autoCancel")) $("autoCancel").onclick = () => { S.autoMenu = false; renderGame(); };
  app.querySelectorAll("[data-auto]").forEach((b) => (b.onclick = () => {
    S.autoMenu = false;
    const v = b.dataset.auto;
    doAct(v === "off" ? { act: "autoplay", off: true } : { act: "autoplay", n: v === "back" ? "back" : Number(v) });
    if (v !== "off") toast(v === "back" ? "GuffBot's got it until you're back." : v === "1" ? "GuffBot's got your next go." : "GuffBot's got your next 3 goes.");
  }));
  if ($("inviteGame")) $("inviteGame").onclick = () => inviteSheet();
  wireEmoji();
  app.querySelectorAll("[data-throw]").forEach((b) => (b.onclick = () => sendChat(`[e:${b.dataset.seq}] ${b.dataset.throw}`)));
  if ($("shareGame")) $("shareGame").onclick = () => shareBoard(G);
  if ($("inviteEnd")) $("inviteEnd").onclick = () => inviteSheet();
  if ($("shareMoment")) $("shareMoment").onclick = () => shareMoment(G, $("shareMoment").dataset.what);
  wireCracker(G);
  if ($("pickBtn")) $("pickBtn").onclick = () => {
    if (S.busy) return;
    const went = G.g.pile.slice();
    const fan = document.querySelector("#pile .fan");
    const sweep = slideAway(document.querySelector(".mine .hand") || document.querySelector(".mine"), went);
    if (fan) fan.style.visibility = "hidden";
    sweep.then(() => doAct({ act: "pickup" }));
  };
  if ($("again")) $("again").onclick = async () => { try { const r = await api(`/games/${G.id}/again`, { method: "POST" }); shuffleSound(); location.hash = `#/game/${r.id}`; } catch (e) { toast(e.message); } };
  if ($("resign")) $("resign").onclick = () => { if (confirmTwice("resign")) doAct({ act: "resign" }); };
  app.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = () => {
    const k = b.dataset.toggle;
    if (k === "sound") { sound.on = !sound.on; store.set("gh:sound", sound.on); }
    else { S[k] = !S[k]; store.set(`gh:${k}`, S[k]); }
    renderGame();
  }));
  const f = $("chatForm");
  if (f) {
    const ta = $("chatText");
    f.onsubmit = async (e) => {
      e.preventDefault();
      const t = ta.value.trim();
      if (!t) return;
      ta.value = ""; growChat(ta);
      if (!(await sendChat(t))) ta.value = t;
    };
    ta.addEventListener("input", () => growChat(ta));
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } });
    ta.addEventListener("blur", () => setTimeout(() => { if (S.pendingPoll && !typingChat()) { S.pendingPoll = false; pollGame(); } }, 300));
  }
  app.querySelectorAll("details.fold").forEach((d) => d.addEventListener("toggle", () => { S.folds = S.folds || {}; S.folds[d.dataset.fold] = d.open; }));
}

/** Drag a card from your hand onto the pile to play it (and the cards picked with it). Taps still work as taps. */
function wireDrag() {
  const G = S.G;
  if (!G.myGo || !G.options || S.playing) return;
  const pile = $("pile");
  document.querySelectorAll("#hand [data-card]").forEach((el) => {
    el.onpointerdown = (e) => {
      if (e.button) return;
      const c = el.dataset.card;
      const play = G.options.plays.find((p) => p.cards.includes(c));
      if (!play) return;
      const x0 = e.clientX, y0 = e.clientY;
      let ghost = null;
      const move = (m) => {
        const dx = m.clientX - x0, dy = m.clientY - y0;
        if (!ghost && Math.hypot(dx, dy) < 14) return;
        if (!ghost) { ghost = el.cloneNode(true); ghost.classList.add("ghost"); document.body.appendChild(ghost); el.classList.add("lifting"); }
        ghost.style.left = `${m.clientX - 28}px`; ghost.style.top = `${m.clientY - 40}px`;
        const r = pile.getBoundingClientRect();
        pile.classList.toggle("target", m.clientX > r.left - 20 && m.clientX < r.right + 20 && m.clientY > r.top - 20 && m.clientY < r.bottom + 20);
      };
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
        if (!ghost) return;
        ghost.remove(); el.classList.remove("lifting");
        const hit = pile.classList.contains("target");
        pile.classList.remove("target");
        S.ignoreTap = Date.now();
        if (hit) { S.sel = S.sel.length && rankOf(S.sel[0]) === rankOf(c) ? S.sel : play.cards.slice(); S.warnOk = true; playSelected(); }
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    };
  });
}
/** Leaving the table is a two-tap job, so nobody does it by accident. */
function confirmTwice(k) {
  const b = $(k);
  if (b.dataset.armed) return true;
  b.dataset.armed = "1"; b.textContent = "Tap again to leave. You'll be the Guffhead."; b.classList.add("armed");
  setTimeout(() => { if (b) { delete b.dataset.armed; b.classList.remove("armed"); b.textContent = "Leave the table (you'll be the Guffhead)"; } }, 4000);
  return false;
}

/** Tapping cards: pick one, and the rest of that rank come with it; tap again to put one back. */
function tapCard(c) {
  const G = S.G;
  const me = G.g.seats.find((p) => p.id === S.me.id);
  if (!me) return;
  const now = Date.now();
  const dbl = S.lastTap && S.lastTap.c === c && now - S.lastTap.t < 380;
  S.lastTap = { c, t: now };
  S.warn = null;
  if (!G.myGo || !G.options) {
    // picking ahead while you wait: any rank, all of it, nothing is sent until it's your go and you tap Play
    const same = me.hand.filter((x) => rankOf(x) === rankOf(c));
    if (S.sel.length && rankOf(S.sel[0]) !== rankOf(c)) S.sel = [];
    S.sel = S.sel.includes(c) && S.sel.length === same.length ? [] : S.sel.includes(c) ? S.sel.filter((x) => x !== c) : S.sel.length ? [...S.sel, c] : same;
    tellDoing();
    renderGame();
    return;
  }
  const play = G.options.plays.find((p) => p.cards.includes(c));
  if (!play) { toast(`That won't go: ${needWords(G.g.pile, G.settings).toLowerCase()}`); return; }
  if (dbl) { S.sel = play.cards.slice(); return playSelected(true); }   // double-tap: play it and its matching cards
  if (S.sel.length && rankOf(S.sel[0]) !== rankOf(c)) S.sel = [];
  if (S.sel.includes(c)) S.sel = S.sel.filter((x) => x !== c);
  else if (!S.sel.length) S.sel = play.cards.slice();       // all of the rank, the usual play
  else S.sel = [...S.sel, c];
  tellDoing();
  renderGame();
}

/**
 * Play what's picked. The first few times someone's about to spend a 10 or a 2 when an ordinary card would go,
 * the button asks once ("Sure? A 5 would go"); a second tap plays it.
 */
function playSelected(quick = false) {
  const G = S.G;
  if (!S.sel.length || !G.options) return;
  const s = G.settings;
  const r = rankOf(S.sel[0]);
  const plain = G.options.plays.filter((p) => !isMagic(p.rank, s));
  // a "Sure?" once a game at most, not every time: it shouldn't play the game for you (Carl, 15 Nov 2026)
  const wk = `gh:magicWarned:${G.id}`;
  if (isMagic(r, s) && plain.length && !S.warnOk && !store.get(wk) && !(r === 10 && G.g.pile.length >= 6)) {
    store.set(wk, 1);
    S.warn = `Sure? ${({ 10: "That's your 10", 2: "That's your 2", 3: "That's your 3" })[r]}. ${cap(aCardName(plain[0].cards[0]))} would go.`;
    S.warnOk = true;
    renderGame();
    return;
  }
  S.warn = null; S.warnOk = false;
  const cards = S.sel.slice();
  const from = document.querySelector(`.mine [data-card="${cards[0]}"]`);
  if (from && !S.busy) {
    document.querySelectorAll(cards.map((c) => `.mine [data-card="${c}"]`).join(",")).forEach((el) => (el.style.visibility = "hidden"));
    slideIn(from, cards, G.g.pile.length + cards.length).then(() => doAct({ act: "play", cards }));
    return;
  }
  doAct({ act: "play", cards });
}
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const aCardName = (c) => `${c[0] === "A" || c[0] === "8" ? "an" : "a"} ${cardName(c)}`;

/** Tell the table what you're up to: picking cards (shown to the others as "picking cards…"). */
function tellDoing() { S.doingDirty = true; }

/* ---------- the deal and the swap (Carl, 13 Nov 2026: "we are missing a bit of theatre at the start of a game. I think we
   should see the dealing of cards... speech bubbles saying ooh and ah... lol and snigger... you should manually
   choose which three cards are going to go onto your blind pile") ---------- */
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const calm = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const dealtKey = (id) => `gh-dealt-${id}`;
/** Is this card good news, bad news or neither, under this table's rules? */
function cardMood(c, s) {
  const r = c[0];
  if (r === "3" && s.three === "invisible") return "good";
  if (["A", "K", "Q", "J", "T"].includes(r)) return "good";
  if (r === "2") return s.twoReset ? "good" : "bad";
  if (["3", "4", "5"].includes(r)) return "bad";
  return "";
}
const OOH = { A: ["Ooh, an ace!", "Aah, an ace.", "An ace! Lovely."], K: ["Ooh, a king.", "Aah!", "Get in!"], Q: ["Ooh!", "A queen. Lovely.", "Aah!"],
  J: ["Ooh, a jack.", "Not bad!", "Aah!"], T: ["A 10! Burner.", "Ooh, a 10.", "Lovely, a 10."], 2: ["A 2! Handy.", "Ooh, a 2.", "Aah, a 2."], 3: ["Ooh, a sneaky 3."] };
const LOL = ["lol", "Snigger.", "Hehe.", "Unlucky!", "Bless.", "Ha!", "Oh dear.", "lol, a {c}", "A {c}. Bless."];
const JAMMY = ["Jammy.", "Typical.", "Lucky so-and-so."];
function bubble(el, text, kind = "", ms = 1250) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const b = document.createElement("div");
  b.className = `bubble ${kind}`;
  b.textContent = text;
  document.body.appendChild(b);
  const w = b.offsetWidth;
  b.style.left = `${Math.max(6, Math.min(window.innerWidth - w - 6, r.left + r.width / 2 - w / 2))}px`;
  b.style.top = `${Math.max(6, r.top - b.offsetHeight - 6)}px`;
  setTimeout(() => b.classList.add("gone"), ms);
  setTimeout(() => b.remove(), ms + 350);
}

/** The deal, played out: three face-down each, then six each; yours land face up, and the table reacts. */
async function renderDeal(G) {
  const s = G.settings;
  const six = (G.six || []).slice();
  const seats = G.g.seats;
  const meAt = seats.findIndex((p) => p.id === S.me.id);
  const order = seats.map((_, i) => seats[(meAt + 1 + i) % seats.length].id);   // start on my left, finish with me
  const others = order.filter((id) => id !== S.me.id);
  S.dealing = G.id;
  $("app").innerHTML = `
    <section class="deal">
      <p class="patter loud">Dealing…</p>
      <div class="dopps">${others.map((id) => `<div class="dseat" data-pid="${id}">${headOf(id, 40, wears(G, id))}<b>${esc(nameOf(id))}</b><div class="dstack"><span class="dcount">0</span></div></div>`).join("")}</div>
      <div class="dtable"><div class="ddeck">${back({ size: "md" })}${back({ size: "md" })}${back({ size: "md" })}</div></div>
      <div class="dme" data-pid="${S.me.id}">
        <div class="dmehead">${headOf(S.me.id, 40, wears(G, S.me.id))}<b>You</b></div>
        <p class="small soft">Your blind cards</p>
        <div class="ddown">${[0, 1, 2].map((i) => `<span class="dslot md" data-dd="${i}"></span>`).join("")}</div>
        <p class="small soft">Your six</p>
        <div class="dsix">${six.map((_, i) => `<span class="dslot md" data-ds="${i}"></span>`).join("")}</div>
      </div>
      <button class="btn ghost" id="skipDeal">Skip the deal</button>
    </section>`;
  let stop = false;
  const done = () => { if (S.dealing !== G.id) return; S.dealing = null; store.set(dealtKey(G.id), 1); if (S.G && S.G.id === G.id && location.hash === `#/game/${G.id}`) renderGame(); };
  $("skipDeal").onclick = () => { stop = true; done(); };
  const deck = document.querySelector(".ddeck");
  const fly = (target, onLand) => {
    if (!target || !deck) { onLand && onLand(); return; }
    const a = deck.getBoundingClientRect(), b = target.getBoundingClientRect();
    const f = document.createElement("span");
    f.className = "flyer";
    f.innerHTML = back({ size: "md" });
    f.style.left = `${a.left}px`; f.style.top = `${a.top}px`;
    document.body.appendChild(f);
    const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const k = Math.min(1.2, b.width / a.width || 1);
    const anim = f.animate([{ transform: "translate(0,0) rotate(0deg) scale(1)" }, { transform: `translate(${dx}px, ${dy}px) rotate(${(Math.random() * 16 - 8).toFixed(1)}deg) scale(${k})` }], { duration: 340, easing: "cubic-bezier(.3,.7,.3,1)" });
    anim.onfinish = () => { f.remove(); onLand && onLand(); };
  };
  const seatEl = (id) => document.querySelector(`.dseat[data-pid="${id}"]`);
  const addTo = (id) => { const el = seatEl(id); if (!el) return; const n = el.querySelector(".dcount"); n.textContent = Number(n.textContent) + 1; el.querySelector(".dstack").classList.add("has"); };
  let lastBubble = 0;
  const react = (c, slot) => {
    const mood = cardMood(c, s);
    if (!mood || Date.now() - lastBubble < 380) return;
    lastBubble = Date.now();
    const r = c[0] === "T" ? "T" : c[0];
    if (mood === "good") {
      bubble(document.querySelector(".dmehead"), pickOne(OOH[r] || OOH.K), "good");
      if (others.length && Math.random() < 0.25) setTimeout(() => bubble(seatEl(pickOne(others)), pickOne(JAMMY)), 450);
    } else if (others.length) {
      bubble(seatEl(pickOne(others)), pickOne(LOL).replace("{c}", RANK[c[0]] || c[0]), "bad");
    }
    if (slot) slot.classList.add(mood);
  };
  const gap = 150;
  // three face-down each
  for (let round = 0; round < 3 && !stop; round++) {
    for (const id of order) {
      if (stop) break;
      if (id === S.me.id) { const slot = document.querySelector(`[data-dd="${round}"]`); fly(slot, () => { if (slot) slot.innerHTML = back({ size: "md" }); snap(); }); }
      else fly(seatEl(id) && seatEl(id).querySelector(".dstack"), () => addTo(id));
      await sleep(gap);
    }
  }
  // then six each: mine land face up
  for (let round = 0; round < 6 && !stop; round++) {
    for (const id of order) {
      if (stop) break;
      if (id === S.me.id) {
        const c = six[round], slot = document.querySelector(`[data-ds="${round}"]`);
        if (c) fly(slot, () => { if (!slot) return; slot.innerHTML = card(c, { size: "md", s }); slot.classList.add("flipin"); snap(); react(c, slot); });
      } else fly(seatEl(id) && seatEl(id).querySelector(".dstack"), () => addTo(id));
      await sleep(gap);
    }
  }
  if (stop) return;
  await sleep(1300);
  done();
}

/** Pick your face-up three: they go on top of your blind cards, and the other three are your starting hand. */
function renderSwap(G) {
  if (S.dealing === G.id) return;   // the deal's still going: leave it be
  if (!store.get(dealtKey(G.id)) && !calm() && (G.six || []).length === 6) { renderDeal(G); return; }
  const s = G.settings;
  const six = G.six || [];
  if (!S.six || S.six.key !== G.id) S.six = { key: G.id, up: [] };
  const up = S.six.up.filter((c) => six.includes(c));
  S.six.up = up;
  const hand = sortCards(six.filter((c) => !up.includes(c)), s);
  const names = namesFor(G);
  const others = G.g.seats.filter((p) => p.id !== S.me.id);
  const waiting = G.required.filter((p) => p !== S.me.id);
  const fresh = S.six.fresh; S.six.fresh = null;
  $("app").innerHTML = `
    <section class="game swap choose">
      <div class="sorting">${others.map((p) => `<span class="sorter">${headOf(p.id, 28, wears(G, p.id))}<b>${esc(nameOf(p.id))}</b><small>${waiting.includes(p.id) ? "choosing…" : "ready ✓"}</small></span>`).join("")}</div>
      <div class="card-panel blindbox">
        <h3>Your blind cards</h3>
        <p class="small">Nobody sees these, not even you. Your three face-up cards sit on top.</p>
        <div class="blinds">${[0, 1, 2].map((i) => `<div class="bslot">${back({ size: "lg" })}${up[i] ? `<span class="ontop${fresh === up[i] ? " landed" : ""}" data-take="${up[i]}" role="button" tabindex="0" aria-label="Take back ${cardName(up[i])}">${card(up[i], { size: "lg", s })}</span>` : `<span class="hole">${i + 1}</span>`}</div>`).join("")}</div>
      </div>
      <div class="card-panel handbox">
        <h3>${up.length < 3 ? `Tap ${up.length ? `${3 - up.length} more` : "three cards"} to put face up` : "Your starting hand"}</h3>
        <div class="sixcards">${hand.map((c) => `<span data-put="${c}" role="button" tabindex="0" aria-label="Put ${cardName(c)} face up">${card(c, { size: "lg", s, cls: up.length < 3 ? "" : "kept" })}</span>`).join("")}</div>
        ${up.length ? `<p class="small soft">Tap a face-up card to take it back.</p>` : ""}
      </div>
      ${S.tips || S.swapHelp === G.id ? `<p class="hint">🎓 Most people put their highest cards${s.tenBurn ? ", 10s" : ""}${s.twoReset ? " and 2s" : ""} face up, and keep low cards in hand to get rid of early.</p>` : ""}
      <div class="actions">
        <button class="btn gold big" id="readyBtn"${up.length === 3 ? "" : " disabled"}>${up.length === 3 ? "Ready" : `Pick ${3 - up.length} more`}</button>
        ${G.suggest && G.suggest.length === 3 && !sameSet(up, G.suggest) ? `<button class="btn ghost" id="botPick">Let GuffBot pick</button>` : ""}
        ${S.tips || S.swapHelp === G.id ? "" : `<button class="linkish" id="swapHelp">🎓 Any tips?</button>`}
      </div>
      <p class="small soft">${waiting.length ? `Still choosing: ${esc(waiting.map((p) => names[p]).join(", "))}.` : "Everyone else is ready."}</p>
      <details class="log"><summary>This table's house rules</summary><ul class="rulelist">${describeRules(s).map(([k, v]) => `<li><b>${esc(k)}</b> ${esc(v)}</li>`).join("")}</ul></details>
      <p class="foot"><a href="#/">Back to the bar</a> · <button class="linkish" id="redeal">Watch the deal again</button></p>
    </section>`;
  const app = $("app");
  app.querySelectorAll("[data-put]").forEach((el) => (el.onclick = () => {
    if (S.six.up.length >= 3) return;
    S.six.up = [...S.six.up, el.dataset.put]; S.six.fresh = el.dataset.put; snap(); buzz(8); tellDoing(); renderSwap(G);
  }));
  app.querySelectorAll("[data-take]").forEach((el) => (el.onclick = () => { S.six.up = S.six.up.filter((x) => x !== el.dataset.take); tellDoing(); renderSwap(G); }));
  if ($("swapHelp")) $("swapHelp").onclick = () => { S.swapHelp = G.id; renderSwap(G); };
  if ($("botPick")) $("botPick").onclick = () => { S.six.up = G.suggest.slice(); renderSwap(G); };
  $("redeal").onclick = () => { store.del(dealtKey(G.id)); renderSwap(G); };
  $("readyBtn").onclick = () => { if (S.six.up.length === 3) doAct({ act: "ready", up: S.six.up.slice() }); };
}

/** When play starts, the table has a look at everyone's face-up cards (once per game, per phone). */
function revealReactions(G) {
  const key = `gh-rev-${G.id}`;
  if (store.get(key)) return;
  store.set(key, 1);
  const s = G.settings;
  let t = 500;
  for (const p of G.g.seats) {
    if (p.id === S.me.id || !Array.isArray(p.up) || !p.up.length) continue;
    const good = p.up.filter((c) => cardMood(c, s) === "good");
    const bad = p.up.filter((c) => cardMood(c, s) === "bad");
    const el = document.querySelector(`.pod[data-pid="${p.id}"]`);
    let text = "", kind = "";
    const POWER = "A2TKQJ3";
    good.sort((a, b) => POWER.indexOf(a[0]) - POWER.indexOf(b[0]));
    const pair = good.find((c) => good.filter((x) => x[0] === c[0]).length >= 2);
    if (pair) { text = `Ooh, ${good.filter((x) => x[0] === pair[0]).length === 3 ? "three" : "a pair of"} ${pluralOf(pair)}!`; kind = "good"; }
    else if (good.length) { text = `Ooh, ${aCardName(good[0])}${good.length > 1 ? " and more" : ""}!`; kind = "good"; }
    else if (bad.length >= 2) { text = `lol, look at ${nameOf(p.id)}'s.`; kind = "bad"; }
    if (!text) continue;
    setTimeout(() => bubble(el, text, kind), t);
    t += 900;
  }
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/* ---------- the replay: step through a finished game, every hand face up (Words and Guff's Guff Replay) ---------- */
async function renderReplay(id) {
  $("app").innerHTML = `<p class="loading">Rewinding the tape…</p>`;
  let r;
  try { r = await api(`/games/${id}?since=0`); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p><p><a href="#/">Back to the bar</a></p>`; return; }
  const G = r.game;
  S.G = G;
  if (G.status !== "finished") { location.hash = `#/game/${id}`; return; }
  const evs = G.g.events;
  if (!canReplay(evs)) { $("app").innerHTML = `<section class="replay"><h2>No replay for this one</h2><p class="soft">Games finished before 10 November weren't recorded go by go. Every game from now on is.</p><p><a href="#/game/${id}">Back to the game</a></p></section>`; return; }
  const all = replaySteps(evs);
  const R = { n: 0, playing: false, t: 0 };
  const names = namesFor(G);
  const draw = () => {
    const st = replayAt(evs, R.n, G.settings);
    const last = st.last;
    const lastId = last ? last.p : null;
    $("app").innerHTML = `
      <section class="replay">
        <div class="replaylogo"><span>GUFF</span><b>REPLAY</b></div>
        <div class="table small">
          <div class="pack">${st.draw ? `<span class="stack">${back({ size: "sm" })}</span><small>Pack ${st.draw}</small>` : `<span class="stack empty"></span><small>Pack gone</small>`}</div>
          <div class="pile">${pileHtml({ pile: st.pile }, G.settings)}<small>${st.pile.length ? `${st.pile.length} on the pile` : "Empty"}</small></div>
          <div class="burnt"><span class="ash${st.burned ? "" : " dim"}">🔥</span><small>${st.burned} burned</small></div>
        </div>
        <div class="vcr">
          <button class="btn small" data-vcr="start" aria-label="To the start">⏮</button>
          <button class="btn small" data-vcr="back" aria-label="Back one">◀</button>
          <button class="btn small gold" data-vcr="play" aria-label="${R.playing ? "Pause" : "Play"}">${R.playing ? "⏸" : "▶"}</button>
          <button class="btn small" data-vcr="fwd" aria-label="Forward one">▶▶</button>
          <button class="btn small" data-vcr="end" aria-label="To the end">⏭</button>
          <span class="vcrcount">${R.n} / ${all.length}</span>
        </div>
        <p class="vcrline">${last ? `${headOf(last.p, 22)} ${esc(describe(last, names, S.me.id))}` : "The deal. Everyone's cards, face up."}</p>
        <div class="replayhands">${st.seats.map((p) => `<div class="rhand${p.id === lastId ? " turn" : ""}${p.out ? " isout" : ""}">
          <div class="rname">${headOf(p.id, 26, G.loser === p.id && R.n === all.length)} <b>${esc(you(p.id))}</b>${p.out ? `<span class="outbadge">${p.out === 1 ? "Out first" : "Out"}</span>` : ""}</div>
          <div class="rcards">${p.hand.map((c) => card(c, { size: "sm", s: G.settings })).join("")}${p.up.length ? `<span class="sep">up</span>${p.up.map((c) => card(c, { size: "sm", s: G.settings })).join("")}` : ""}${p.down.length ? `<span class="sep">down</span>${p.down.map((c) => card(c, { size: "sm", s: G.settings, cls: "peek" })).join("")}` : ""}</div>
        </div>`).join("")}</div>
        <p class="foot"><a href="#/highlights/${id}">📺 The highlights</a> · <a href="#/game/${id}">Back to the game</a> · <a href="#/logbook">Recent games</a></p>
      </section>`;
    $("app").querySelectorAll("[data-vcr]").forEach((b) => (b.onclick = () => {
      const k = b.dataset.vcr;
      if (k === "play") { R.playing = !R.playing; if (R.playing && R.n >= all.length) R.n = 0; tick(); }
      else { R.playing = false; R.n = k === "start" ? 0 : k === "end" ? all.length : Math.max(0, Math.min(all.length, R.n + (k === "fwd" ? 1 : -1))); }
      draw();
    }));
  };
  const tick = () => {
    clearTimeout(R.t);
    if (!R.playing || location.hash !== `#/replay/${id}`) return;
    R.t = setTimeout(() => { if (!R.playing) return; if (R.n >= all.length) { R.playing = false; draw(); return; } R.n++; snap(); draw(); tick(); }, 650);
  };
  draw();
}

/* ---------- How it works: four steps, once, on your first game (casual player review, 14 Nov 2026) ---------- */
function howItWorks(G) {
  const s = G.settings;
  const steps = [
    ["Beat the top card", `Play a card the same or higher than the one on top of the pile. The pill under the pile says what you need.`, `${card("6C", { size: "md" })}<span class="arrow">→</span>${card("9H", { size: "md" })}`],
    ["Can't? Pick it up", `If nothing you've got will go, you pick up the whole pile. Then it's the next player's go.`, `<span class="pickfan">${[0, 1, 2, 3].map((i) => `<span style="--i:${i}">${back({ size: "sm" })}</span>`).join("")}</span>`],
    ["Hand, then face up, then blind", `Play from your hand first. When it's empty, play your face-up cards. Last of all, flip the face-down ones: pot luck!`, `<span class="zones"><b>Hand</b> → <b>Face up</b> → <b>Blind</b></span>`],
    ["Magic cards, and the 💩", `${s.twoReset ? "A 2 goes on anything and starts again. " : ""}${s.tenBurn ? "A 10 burns the pile and you go again. " : ""}Get rid of all your cards. Last one still holding cards is the Guffhead.`, `${s.twoReset ? card("2S", { size: "md", s }) : ""}${s.tenBurn ? card("TD", { size: "md", s }) : ""}<span class="bigpoo">💩</span>`],
  ];
  let i = 0;
  const box = document.createElement("div");
  box.className = "howsheet";
  const draw = () => {
    const [t, d, pic] = steps[i];
    box.innerHTML = `<div class="howcard" role="dialog" aria-label="How it works"><small class="howstep">${i + 1} of ${steps.length}</small><div class="howpic">${pic}</div><h3>${esc(t)}</h3><p>${esc(d)}</p>
      <div class="howbtns">${i ? `<button class="btn ghost" data-how="back">Back</button>` : `<button class="linkish" data-how="done">Skip</button>`}<button class="btn gold" data-how="${i < steps.length - 1 ? "next" : "done"}">${i < steps.length - 1 ? "Next" : "Got it, let's play"}</button></div></div>`;
    box.querySelectorAll("[data-how]").forEach((b) => (b.onclick = () => { const k = b.dataset.how; if (k === "done") { box.remove(); store.set("gh:how-seen", 1); } else { i += k === "next" ? 1 : -1; draw(); } }));
  };
  draw();
  document.body.appendChild(box);
}

/* ---------- the highlights: Guff of the Day (Carl, 14 Nov 2026) ----------
   The key moments of a finished game, slowed right down, like the football highlights on a Saturday night: the big
   pick-ups and whose card caused them, the bonfires, the blind flips that went wrong, everyone going out, and the 💩
   landing. Works without a login, so the link can go straight into the WhatsApp group. Tap to skip on. */
async function renderHighlights(id) {
  const app = $("app");
  app.innerHTML = `<p class="loading">Cueing up the tape…</p>`;
  let r;
  try { r = await api(`/highlights/${id}`); } catch (e) { app.innerHTML = `<section class="hl"><p class="err">${esc(e.message)}</p><p><a href="#/">Guffhead</a></p></section>`; return; }
  const H = r.highlights;
  const evs = H.events;
  const names = { ...H.names, guffbot: "GuffBot", msguffbot: "Ms GuffBot" };
  const nm = (p) => names[p] || p;
  S.G = { id: H.id, names, settings: H.settings, players: H.players };
  if (!canReplay(evs)) { app.innerHTML = `<section class="hl"><h2>No highlights for this one</h2><p class="soft">Only games played since 10 November were recorded go by go.</p><p><a href="#/">Guffhead</a></p></section>`; return; }
  const clips = reel(evs, names);
  const all = replaySteps(evs);
  const slow = reduced() ? 0.15 : 1;
  const V = { i: -1, gen: 0 };
  app.innerHTML = `<section class="hl">
    <div class="tv" id="tv">
      <div class="tvtop"><span class="hllogo"><b>GUFF</b><span>OF THE DAY</span></span><span class="replaytag" id="rtag" hidden><i></i>REPLAY</span></div>
      <div class="screen" id="screen"></div>
      <div class="third" id="third"></div>
      <div class="tvbar"><span class="hlcount" id="hlcount"></span><button class="linkish" id="hlnext">Next ▸</button><button class="linkish" id="hlend">To the 💩 ▸▸</button></div>
    </div>
    <div class="hlbtns" id="hlbtns"></div>
  </section>`;
  const screen = $("screen"), third = $("third");
  const pause = (ms, gen) => new Promise((res) => { const t = setTimeout(() => { S.wake = null; res(gen === V.gen); }, ms * slow); S.wake = () => { clearTimeout(t); S.wake = null; res(false); }; });
  const live = (gen) => gen === V.gen && location.hash === `#/highlights/${id}`;
  const left = (p) => p.hand.length + p.up.length + p.down.length;
  const seatsHtml = (st, focus) => `<div class="hlseats">${st.seats.map((p) => `<div class="hlseat${p.id === focus ? " focus" : ""}${p.out ? " safe" : ""}" data-seat="${p.id}">${headOf(p.id, 46)}<b>${esc(nm(p.id))}</b><small>${p.out ? "safe" : `${left(p)} card${left(p) === 1 ? "" : "s"}`}</small></div>`).join("")}</div>`;
  const tableHtml = (st) => `<div class="hltable"><div class="pile" id="hlpile">${pileHtml({ pile: st.pile }, H.settings)}<small>${st.pile.length ? `${st.pile.length} on the pile` : "Empty"}</small></div></div>`;
  const draw = (n, focus) => { const st = replayAt(evs, n, H.settings); screen.innerHTML = `${seatsHtml(st, focus)}${tableHtml(st)}<span class="slomo" id="slomo" hidden>SLO-MO</span>`; return st; };
  const chyron = (m, i) => {
    const presenter = i % 2 ? "msguffbot" : "guffbot";
    third.innerHTML = `<div class="chy ${m.kind}"><span class="chytitle">${esc(m.title)}</span><p>${headOf(presenter, 30)}<span>${esc(m.line)}</span></p></div>`;
  };
  const rect = (el) => el.getBoundingClientRect();
  // cards travel, slowly, from a seat to the pile (or the pile to a seat)
  async function fly(fromEl, toEl, html, ms, gen) {
    if (!fromEl || !toEl || slow < 1) return;
    const a = rect(fromEl), b = rect(toEl);
    const f = document.createElement("div");
    f.className = "hlfly"; f.innerHTML = html;
    document.body.appendChild(f);
    const fw = rect(f);
    const x0 = a.left + a.width / 2 - fw.width / 2, y0 = a.top + a.height / 2 - fw.height / 2;
    const x1 = b.left + b.width / 2 - fw.width / 2, y1 = b.top + b.height / 2 - fw.height / 2;
    const anim = f.animate([{ transform: `translate(${x0}px, ${y0}px) scale(.5) rotate(-12deg)`, opacity: 0.4 }, { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 40}px) scale(1.15) rotate(4deg)`, opacity: 1, offset: 0.55 }, { transform: `translate(${x1}px, ${y1}px) scale(1) rotate(0deg)`, opacity: 1 }], { duration: ms, easing: "cubic-bezier(.25, .1, .25, 1)", fill: "forwards" });
    await Promise.race([anim.finished, pause(ms + 50, gen)]);
    f.remove();
  }
  const seatEl = (p) => screen.querySelector(`[data-seat="${p}"]`);
  // one step of the game, in slow motion
  async function act(e, n, gen) {
    if (!live(gen)) return;
    if (e.k === "play") {
      await fly(seatEl(e.p), $("hlpile"), `<span class="hlcards">${e.cards.map((c) => card(c, { size: "lg", s: H.settings })).join("")}</span>`, 1600, gen);
      if (!live(gen)) return;
      if (e.burn) {
        const st = replayAt(evs, n, H.settings);
        const pile = [...st.pile, ...e.cards];
        $("hlpile").innerHTML = `${pileHtml({ pile }, H.settings)}<small>${pile.length} on the pile</small>`;
        await pause(600, gen); if (!live(gen)) return;
        const fan = $("hlpile").querySelector(".fan"); if (fan) fan.classList.add("burning");
        screen.insertAdjacentHTML("beforeend", `<span class="hlfire">🔥</span>`); whoosh();
        await pause(1500, gen);
      } else snap(e.cards.length);
    } else if (e.k === "flip") {
      await fly(seatEl(e.p), $("hlpile"), `<span class="hlcards flipcard">${card(e.card, { size: "lg", s: H.settings })}</span>`, 1600, gen);
      if (!live(gen)) return;
      if (!e.ok) { screen.insertAdjacentHTML("beforeend", `<span class="hlstamp nope">WON'T GO</span>`); await pause(1100, gen); }
    } else if (e.k === "pickup") {
      const before = replayAt(evs, n, H.settings);
      $("hlpile").innerHTML = `<small>&nbsp;</small>`;
      await fly($("hlpile"), seatEl(e.p), `<span class="hlscoop">${before.pile.slice(-7).map(() => back({ size: "md" })).join("")}<b>+${e.n}</b></span>`, 1700, gen);
    }
    if (!live(gen)) return;
    const st = draw(n + 1, e.p);
    $("slomo").hidden = false;
    return st;
  }
  async function clip(i, gen) {
    const m = clips[i];
    $("hlcount").textContent = `${i + 1} of ${clips.length}`;
    $("rtag").hidden = false;
    third.innerHTML = `<div class="chy ${m.kind}"><span class="chytitle">${esc(m.title)}</span></div>`;
    // the steps to show: the culprit's card and the pick-up, the flip and the pick-up, or the one move
    const n0 = Math.max(0, m.step);
    const run = m.kind === "pickup" && m.by ? [n0, n0 + 1] : m.kind === "flip" ? [n0, n0 + 1] : m.kind === "out" || m.kind === "first" || m.kind === "over" ? (m.step >= 0 ? [m.step] : []) : [n0];
    draw(run.length ? run[0] : all.length, m.who);
    $("slomo").hidden = false;
    if (!(await pause(700, gen))) return;
    for (const n of run) { if (!live(gen)) return; if (all[n]) await act(all[n], n, gen); if (!(await pause(350, gen))) return; }
    if (!live(gen)) return;
    if (m.kind === "out" || m.kind === "first") {
      const el = seatEl(m.who); if (el) el.insertAdjacentHTML("beforeend", `<span class="hlstamp safe">SAFE</span>`);
      buzz(30);
    }
    if (m.kind === "over") {
      screen.innerHTML = `<div class="hlcrown">${headOf(m.who, 120, true, true)}<b>${esc(nm(m.who))}</b><small>is the Guffhead</small></div>`;
      buzz([80, 40, 120]);
    }
    chyron(m, i);
    await pause(m.kind === "over" ? 4800 : 3600, gen);
  }
  function fullTime() {
    V.gen++;
    $("rtag").hidden = true;
    $("hlcount").textContent = "Full time";
    $("hlnext").hidden = true; $("hlend").hidden = true;
    const order = H.order || [];
    screen.innerHTML = `<div class="hlft"><span class="ftlabel">FULL TIME</span>${H.loser ? `<div class="hlcrown small">${headOf(H.loser, 84, true, false)}<b>${esc(nm(H.loser))}</b><small>wears the 💩</small></div>` : ""}
      <ol class="order">${order.map((p, k) => `<li>${headOf(p, 24)} ${esc(nm(p))}${k === 0 ? " 🥇" : ""}</li>`).join("")}${H.loser ? `<li class="last">${headOf(H.loser, 24)} ${esc(nm(H.loser))} 💩</li>` : ""}</ol></div>`;
    third.innerHTML = `<div class="chy over"><p>${headOf("guffbot", 30)}<span>${esc(H.loser ? `That's all from the back room. ${nm(H.loser)}, we'll see you next week. Bring a hat.` : "That's all from the back room.")}</span></p></div>`;
    const mine = S.token && S.me && H.players.includes(S.me.id);
    $("hlbtns").innerHTML = `<button class="btn gold" id="hlshare">📣 Share the highlights</button>
      <div class="row2"><button class="btn ghost" id="hlagain">↺ Watch again</button>${mine ? `<a class="btn ghost" href="#/game/${id}">Back to the game</a>` : S.token ? `<a class="btn ghost" href="#/">Guffhead</a>` : `<a class="btn ghost" href="https://hub.carlosfandango.net/">More Guff games</a>`}</div>`;
    $("hlshare").onclick = () => shareHighlights(H, names);
    $("hlagain").onclick = () => { $("hlbtns").innerHTML = ""; $("hlnext").hidden = false; $("hlend").hidden = false; play(); };
  }
  async function intro(gen) {
    $("hlcount").textContent = "";
    $("rtag").hidden = true;
    screen.innerHTML = `<div class="hlintro"><span class="hllogo big"><b>GUFF</b><span>OF THE DAY</span></span><div class="vs">${H.players.map((p) => `<span>${headOf(p, 52)}<b>${esc(nm(p))}</b></span>`).join("")}</div><small>All the action from the back room, presented by GuffBot and Ms GuffBot.</small></div>`;
    third.innerHTML = "";
    await pause(2800, gen);
  }
  // -1 is the intro; a tap cuts to the next clip, Skip goes straight to full time
  async function run(start) {
    const gen = ++V.gen;
    for (let i = start; i < clips.length; i++) {
      if (!live(gen)) return;
      if (i < 0) await intro(gen); else await clip(i, gen);
      if (gen !== V.gen) { if (V.jump === "next") { V.jump = null; return run(i + 1); } return; }
    }
    if (live(gen)) fullTime();
  }
  const play = () => run(-1);
  // tapping the screen or Next cuts to the next clip; Skip goes to the result
  const next = () => { if ($("hlcount").textContent === "Full time") return; V.jump = "next"; V.gen++; document.querySelectorAll(".hlfly").forEach((f) => f.remove()); if (S.wake) S.wake(); };
  $("hlnext").onclick = (e) => { e.stopPropagation(); next(); };
  screen.onclick = next;
  $("hlend").onclick = (e) => { e.stopPropagation(); document.querySelectorAll(".hlfly").forEach((f) => f.remove()); if (S.wake) S.wake(); fullTime(); };
  play();
}
async function shareHighlights(H, names) {
  const url = `${location.origin}/h/${H.id}`;
  const text = H.loser ? `📺 Guffhead highlights: watch ${S.me && H.loser === S.me.id ? "me" : names[H.loser] || "someone"} become the Guffhead 💩` : "📺 Guffhead highlights";
  try { if (navigator.share) { await navigator.share({ text, url }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast("Copied. Paste it into the WhatsApp group."); } catch { toast(url, 6000); }
}

/* ---------- admin (Carl only, 14 Nov 2026) ----------
   Who's playing and who isn't, what the nightly clear-out is about to let go, and rename / keep / delete.
   Destructive buttons ask twice (tap, then "Sure?"), never a browser pop-up. */
async function renderAdmin() {
  const app = $("app");
  app.innerHTML = `<p class="loading">Pam is fetching the books…</p>`;
  let d;
  try { d = await api("/admin/overview"); } catch (e) { app.innerHTML = `<section class="admin"><p class="err">${esc(e.message)}</p><p><a href="#/">Back to your games</a></p></section>`; return; }
  const A = S.admin = S.admin || { tab: "soon", q: "" };
  const day = 86400000, now = d.now;
  const when = (t) => { if (!t) return "never"; const n = Math.round((now - t) / day); return n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`; };
  const until = (t) => { if (!t) return ""; const n = Math.ceil((t - now) / day); return n <= 0 ? "tonight" : n === 1 ? "in 1 day" : `in ${n} days`; };
  const soon = (t) => t && t - now < 7 * day;
  const live = d.games.filter((g) => g.status === "playing");
  const leaving = d.guests.filter((g) => soon(g.due)).length + d.games.filter((g) => soon(g.due)).length;
  const match = (txt) => !A.q || txt.toLowerCase().includes(A.q.toLowerCase());
  const guestCard = (g) => `<div class="arow${soon(g.due) ? " leaving" : ""}${g.keep ? " kept" : ""}">
      <div class="amain" data-deal="${g.id}" data-dname="${esc(g.name)}" role="button" tabindex="0"><b>${esc(g.name)}</b> <small class="atag">${g.kind}${g.by ? ` by ${esc(g.by)}` : ""}</small>${g.keep ? ` <small class="atag keep">kept</small>` : ""}
        <small>Joined ${when(g.created)} · seen ${when(g.seen)} · ${g.games} game${g.games === 1 ? "" : "s"}${g.live ? ` (${g.live} live)` : ""}${g.invitesOut ? ` · ${g.invitesOut} invite${g.invitesOut === 1 ? "" : "s"} out` : ""}</small>
        <small class="adue">${g.keep ? "Kept: never cleared" : g.due ? `Cleared ${until(g.due)} unless they play` : "Safe while they have a live game"}</small></div>
      <div class="abtns"><button class="chip play" data-deal="${g.id}" data-dname="${esc(g.name)}">🃏 Play</button><button class="chip" data-g="rename" data-id="${g.id}" data-name="${esc(g.name)}">Rename</button><button class="chip" data-g="${g.keep ? "unkeep" : "keep"}" data-id="${g.id}">${g.keep ? "Unkeep" : "Keep"}</button><button class="chip danger" data-g="delete" data-id="${g.id}">Delete</button></div></div>`;
  const gameCard = (g) => `<div class="arow${soon(g.due) ? " leaving" : ""}">
      <div class="amain"><b>${g.players.map((p) => esc(p.name)).join(", ")}</b> <small class="atag ${g.status === "playing" ? "live" : ""}">${g.status === "playing" ? "live" : "finished"}</small>
        <small>Started ${when(g.created)} · last move ${when(g.updated)}${g.loser ? ` · 💩 ${esc(g.loser)}` : ""}</small>
        <small class="adue">${g.due ? `Cleared ${until(g.due)}${g.status === "playing" ? " unless someone moves" : ""}` : "Has a regular in it: never cleared"}</small></div>
      <div class="abtns">${g.status === "playing" ? `<a class="chip" href="#/game/${g.id}">Look</a>` : `<a class="chip" href="#/highlights/${g.id}">📺</a>`}<button class="chip danger" data-gm="delete" data-id="${g.id}">Delete</button></div></div>`;
  const regCard = (r) => `<div class="arow"><div class="amain" data-deal="${r.id}" data-dname="${esc(r.name)}" role="button" tabindex="0"><b>${esc(r.name)}</b> <small class="atag">regular</small><small>${r.games} game${r.games === 1 ? "" : "s"}${r.live ? ` (${r.live} live)` : ""} · last played ${when(r.seen)}</small><small class="adue">Shared Guff login: change it in Words and Guff, not here</small></div><div class="abtns"><button class="chip play" data-deal="${r.id}" data-dname="${esc(r.name)}">🃏 Play</button></div></div>`;
  let body = "";
  if (A.tab === "soon") {
    const gs = d.guests.filter((g) => soon(g.due)).sort((a, b) => a.due - b.due), gm = d.games.filter((g) => soon(g.due)).sort((a, b) => a.due - b.due);
    body = gs.length || gm.length ? `${gs.length ? `<h3>Guests</h3>${gs.map(guestCard).join("")}` : ""}${gm.length ? `<h3>Games</h3>${gm.map(gameCard).join("")}` : ""}` : `<p class="soft">Nothing is due to be cleared in the next week.</p>`;
  } else if (A.tab === "players") {
    const gs = d.guests.filter((g) => match(g.name)), rs = d.regulars.filter((r) => r.id !== S.me.id && match(r.name));
    body = `<h3>Guests (${d.guests.length} of ${d.cap})</h3>${gs.map(guestCard).join("") || `<p class="soft">No guests yet.</p>`}<h3>Regulars</h3>${rs.map(regCard).join("") || `<p class="soft">None.</p>`}`;
  } else {
    const gm = d.games.filter((g) => match(g.players.map((p) => p.name).join(" ")));
    body = gm.map(gameCard).join("") || `<p class="soft">No games.</p>`;
  }
  app.innerHTML = `<section class="admin">
    <h2>Admin</h2>
    <div class="atiles"><div><b>${d.seats}</b><small>of ${d.cap} guest seats</small></div><div><b>${live.length}</b><small>live games</small></div><div><b>${d.guests.filter((g) => now - g.seen < 7 * day).length}</b><small>guests this week</small></div><div class="${leaving ? "warn" : ""}"><b>${leaving}</b><small>leaving this week</small></div></div>
    <nav class="tabs4 atabs">${[["soon", "Leaving soon"], ["players", "Players"], ["games", "Games"]].map(([k, l]) => `<button class="tabbtn${A.tab === k ? " on" : ""}" data-atab="${k}">${l}</button>`).join("")}</nav>
    ${A.tab === "soon" ? "" : `<input class="asearch" id="aq" placeholder="Search by name" value="${esc(A.q)}">`}
    <div class="alist">${body}</div>
    <p class="small soft">Each night at 3am the clear-out lets go of guests not seen for 30 days (unless kept or in a live game), guest-only games 14 days after the last move, and finished guest-only games after 90 days. Your regulars and their games are never touched.</p>
    <p class="foot"><a href="#/">Back to your games</a></p>
  </section>`;
  app.querySelectorAll("[data-atab]").forEach((b) => (b.onclick = () => { A.tab = b.dataset.atab; renderAdmin(); }));
  const q = $("aq"); if (q) q.oninput = () => { A.q = q.value; clearTimeout(A.t); A.t = setTimeout(() => { renderAdmin().then(() => { const x = $("aq"); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }); }, 250); };
  const sure = (b) => { if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = "Sure?"; b.classList.add("armed"); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete"; b.classList.remove("armed"); } }, 4000); return false; };
  app.querySelectorAll("[data-g]").forEach((b) => (b.onclick = async () => {
    const action = b.dataset.g, id = b.dataset.id;
    let name;
    if (action === "rename") { name = await askName(b.dataset.name); if (!name) return; }
    if (action === "delete" && !sure(b)) return;
    try { const r = await api("/admin/guest", { method: "POST", body: { id, action, name } }); toast(action === "delete" ? `Deleted${r.games ? `, with ${r.games} game${r.games === 1 ? "" : "s"} only they were in` : ""}.` : action === "rename" ? `Renamed to ${r.name}.` : action === "keep" ? "Kept: the clear-out will leave them alone." : "Back to normal: cleared after 30 quiet days."); renderAdmin(); }
    catch (e) { toast(e.message); }
  }));
  // tap anyone to deal them a game (Carl, 14 Nov 2026)
  app.querySelectorAll("[data-deal]").forEach((b) => (b.onclick = () => dealWith(b.dataset.deal, b.dataset.dname)));
  app.querySelectorAll("[data-gm]").forEach((b) => (b.onclick = async () => {
    if (!sure(b)) return;
    try { await api("/admin/game", { method: "POST", body: { id: b.dataset.id, action: "delete" } }); toast("Game deleted."); renderAdmin(); } catch (e) { toast(e.message); }
  }));
}
/** Deal a game with anyone from the admin page: just the two of you, or with the house. They're straight in. */
function dealWith(id, name) {
  const box = document.createElement("div");
  box.className = "howsheet";
  let bots = [];
  const draw = () => {
    box.innerHTML = `<div class="howcard invcard" role="dialog" aria-label="Deal a game"><h3>🃏 Deal ${esc(name)} in</h3>
      <p>A new game starts now with ${esc(name)} in it. It's in their games straight away, with a ping if they've switched those on.</p>
      <div class="chips"><button class="chip${bots.length ? "" : " on"}" data-who="two">Just the two of us</button><button class="chip${bots.length ? " on" : ""}" data-who="bots">Bring GuffBot and Ms GuffBot</button></div>
      <div class="howbtns"><button class="linkish" data-x>Cancel</button><button class="btn gold" id="dealGo">Deal ▸</button></div></div>`;
    box.querySelector("[data-x]").onclick = () => box.remove();
    box.querySelectorAll("[data-who]").forEach((b) => (b.onclick = () => { bots = b.dataset.who === "bots" ? ["guffbot", "msguffbot"] : []; draw(); }));
    const go = box.querySelector("#dealGo");
    go.onclick = async () => {
      go.disabled = true;
      try { const r = await api("/admin/deal", { method: "POST", body: { id, bots } }); box.remove(); toast(`Dealt. ${name} is in.`); location.hash = `#/game/${r.game.id}`; }
      catch (e) { toast(e.message); go.disabled = false; }
    };
  };
  box.onclick = (e) => { if (e.target === box) box.remove(); };
  draw();
  document.body.appendChild(box);
}
/** A little in-page box for a new name (no browser pop-ups). */
function askName(current) {
  return new Promise((res) => {
    const box = document.createElement("div");
    box.className = "howsheet";
    box.innerHTML = `<form class="howcard"><h3>Rename ${esc(current)}</h3><p>First name only. It changes in their games too.</p><input id="newName" maxlength="20" value="${esc(current)}" style="width:100%;font:700 1.1rem var(--body);padding:10px;border-radius:10px;border:1px solid #DADFE7;margin-bottom:12px"><div class="howbtns"><button type="button" class="linkish" data-x>Cancel</button><button class="btn gold">Rename</button></div></form>`;
    document.body.appendChild(box);
    const done = (v) => { box.remove(); res(v); };
    box.querySelector("[data-x]").onclick = () => done(null);
    box.querySelector("form").onsubmit = (e) => { e.preventDefault(); done($("newName").value.trim()); };
    $("newName").focus(); $("newName").select();
  });
}

/** Stats is three pages under one tab (Carl, 15 Nov 2026): recent games, the 💩 league, your own numbers. */
function statsTabs(on) {
  store.set("gh:stats", on);
  if (S.me && S.me.guest) return "";
  const t = (k, label) => `<a class="seg${on === k ? " on" : ""}" href="#/${k}">${label}</a>`;
  return `<nav class="segs" aria-label="Stats">${t("logbook", "Recent games")}${t("league", "League")}${t("record", "Your numbers")}</nav>`;
}
/* ---------- the Logbook: finished games between you and your friends (CountGuff's Logbook) ---------- */
async function renderLogbook() {
  $("app").innerHTML = `<p class="loading">Pam is dusting off the logbook…</p>`;
  let r;
  try { r = await api("/logbook"); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const f = S.logFilter || "all";
  const nm = (p) => (p === S.me.id ? "You" : r.names[p] || p);
  const rows = r.games.filter((g) => (f === "all" ? true : f === "mine" ? g.players.includes(S.me.id) : g.players.includes(S.me.id) && g.players.includes(f)));
  const people = [...new Set(r.games.flatMap((g) => g.players))].filter((p) => p !== S.me.id && !isHouse(p));
  $("app").innerHTML = `
    <section class="logbook">
      ${statsTabs("logbook")}
      <h2>Recent games</h2>
      <div class="chips wrap">
        <button class="chip${f === "all" ? " on" : ""}" data-lf="all">Everyone's</button>
        <button class="chip${f === "mine" ? " on" : ""}" data-lf="mine">Yours</button>
        ${people.map((p) => `<button class="chip person${f === p ? " on" : ""}" data-lf="${esc(p)}">${headOf(p, 22)}You v ${esc(nm(p))}</button>`).join("")}
      </div>
      <div class="tables">${rows.length ? rows.map((g) => `<a class="tablerow" href="#/replay/${g.id}">
        ${(() => { const ps = [...g.players.filter((p) => !isHouse(p)), ...g.players.filter(isHouse)].slice(0, 4); const fs = ps.length === 1 ? 62 : ps.length === 2 ? 46 : 38; return `<span class="faces n${ps.length}">${ps.map((p) => headOf(p, fs, p === g.loser)).join("")}</span>`; })()}
        <span class="who">${esc(g.players.map(nm).join(", "))}
          <small>${g.loser ? `💩 ${esc(nm(g.loser))}` : "Over"}${g.order.length ? ` · out first: ${esc(nm(g.order[0]))}` : ""}${g.practice ? " · practice" : ""}</small>
          <small class="soft">${new Date(g.finished).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</small></span>
        <span class="sc">📼</span></a>`).join("") : `<p class="soft">Nothing in the logbook yet.</p>`}</div>
    </section>`;
  $("app").querySelectorAll("[data-lf]").forEach((b) => (b.onclick = () => { S.logFilter = b.dataset.lf; renderLogbook(); }));
}

/* ---------- the league: only losing scores, and the score is 💩 ---------- */
const poos = (n) => (n ? (n <= 12 ? "💩".repeat(n) : `💩 × ${n}`) : `<span class="soft">clean</span>`);
function leagueSnippet(lg) {
  // one slim line (Carl, 15 Nov 2026: the big card took a lot of room at the top). There's only ever one wearer:
  // whoever lost the latest game with friends; the full table is a tap away.
  if (!lg || !lg.table || !lg.table.length) return "";
  // a new way of saying it each time you come back, like the greeting (Carl, 15 Nov 2026)
  const who = lg.current ? esc(wearingLine(nameOf(lg.current), lg.current === S.me.id, seedOf((S.hello || tonight()) + lg.current))) : null;
  return `<a class="leaguesnip slim" href="#/league">${lg.current ? `${headOf(lg.current, 30, true)}<span class="lsw"><b>${who}</b></span>` : `<span class="lsw"><b>Nobody's wearing the 💩 yet</b></span>`}<em>League ▸</em></a>`;
}
async function renderLeague() {
  $("app").innerHTML = `<p class="loading">Pam is counting the 💩…</p>`;
  let r;
  try { r = await api("/league"); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  $("app").innerHTML = `
    <section class="league">
      ${statsTabs("league")}
      <h2>The 💩 league</h2>
      <p class="small">Only losing scores. Every time you're the Guffhead in a game with friends, you get a 💩. Going out first, second or whatever is fine. Games against just the house don't count.</p>
      ${r.current ? `<div class="card-panel wearing big">${headOf(r.current, 70, true)}<span><b>${esc(r.current === S.me.id ? "You're" : `${nameOf(r.current)} is`)} wearing it</b><small>until someone else loses</small></span></div>` : ""}
      <div class="card-panel">${r.table.length ? `<table class="lgtable"><tr><th></th><th>All time</th><th>This month</th><th>Games</th></tr>${r.table.map((x) => `<tr class="${x.id === S.me.id ? "me" : ""}"><td>${headOf(x.id, 28, x.id === r.current)} ${esc(x.id === S.me.id ? "You" : x.name)}</td><td class="pp">${poos(x.poos)}</td><td>${x.month || ""}</td><td>${x.played}</td></tr>`).join("")}</table>` : `<p class="soft">No games with friends finished yet. Somebody has to be first.</p>`}</div>
    </section>`;
}

/* ---------- the record ---------- */
async function renderRecord() {
  $("app").innerHTML = `<p class="loading">Pam is finding the slate…</p>`;
  let r;
  try { r = await api("/record"); } catch (e) { $("app").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const me = S.me.id;
  const games = r.record;
  const lost = games.filter((g) => g.loser === me).length;
  const vs = {};
  for (const g of games) for (const p of g.players) {
    if (p === me) continue;
    vs[p] = vs[p] || { played: 0, me: 0, them: 0 };
    vs[p].played++;
    if (g.loser === me) vs[p].me++;
    if (g.loser === p) vs[p].them++;
  }
  const names = Object.fromEntries(games.flatMap((g) => g.players.map((p) => [p, p])));
  $("app").innerHTML = `
    <section class="record">
      ${statsTabs("record")}
      <h2>Your numbers</h2>
      <div class="card-panel bigstats">
        <div><b>${games.length}</b><small>games</small></div>
        <div><b>${lost}</b><small>times the Guffhead</small></div>
        <div><b>${games.length ? Math.round((100 * (games.length - lost)) / games.length) : 0}%</b><small>got away with it</small></div>
      </div>
      <h2>Head to head</h2>
      <div class="card-panel">${Object.keys(vs).length ? `<table class="h2h"><tr><th></th><th>Games</th><th>You 💩</th><th>Them 💩</th></tr>${Object.entries(vs).sort((a, b) => b[1].played - a[1].played).map(([p, v]) => `<tr><td>${headOf(p, 24)} ${esc(nameOf(p) === p ? names[p] : nameOf(p))}</td><td>${v.played}</td><td>${v.me}</td><td>${v.them}</td></tr>`).join("")}</table>` : `<p class="soft">No finished games yet.</p>`}</div>
      <p class="foot"><a href="#/">Back to the bar</a> · <button class="linkish" type="button" data-guff-feedback>Bugs or ideas? Tell GuffBot</button></p>
    </section>`;
}

/* ---------- go ---------- */
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.type === "open" && e.data.url) location.href = e.data.url; });
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.G && location.hash.startsWith("#/game/")) pollGame(); });
if (XMAS) {
  document.body.classList.add("xmas");
  if (!reduced()) {
    const snow = document.createElement("div");
    snow.className = "snowfall"; snow.setAttribute("aria-hidden", "true");
    snow.innerHTML = Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 37) % 100}%;font-size:${8 + (i % 4) * 3}px;animation-duration:${9 + (i % 5) * 2}s;animation-delay:-${(i * 1.7) % 9}s">❄</i>`).join("");
    document.body.appendChild(snow);
  }
}
route();
checkInvites();
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkInvites(); });
