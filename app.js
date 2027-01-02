const WHEELS = ["dawg2_python-0.9.0-py3-none-any.whl", "pymorphy3-2.0.6-py3-none-any.whl", "pymorphy3_dicts_ru-2.4.417150.4580142-py2.py3-none-any.whl"];
"use strict";
const main = document.getElementById("main"), nav = document.getElementById("nav");
let py, app, page = "home", view = null, saving = null, syncing = false, syncText = "", query = "", offlineReady = false;

const $ = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return el;
};
const btn = (text, onclick, cls = "") => $("button", { class: cls, onclick }, text);
const card = (...kids) => $("div", { class: "card" }, kids);
const muted = t => $("p", { class: "muted pre" }, t);
const show = (...kids) => { main.className = ""; main.replaceChildren(...kids.flat().filter(Boolean)); };
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) || "" : localStorage.setItem(k, v); } catch { return ""; } };

function persist() {                       // écrit la base dans le téléphone
  clearTimeout(saving);
  saving = setTimeout(() => py.FS.syncfs(false, err => err && console.error(err)), 150);
}
function call(action, arg = null) {
  const out = JSON.parse(app.call(action, JSON.stringify(arg)));
  persist();
  return out;
}
// iPhone en mode silencieux : la synthèse vocale est muette sauf si la page se déclare « lecture de média »
// et joue un vrai son pendant le toucher. On le fait seulement le temps du mot.
function silence() {                       // un quart de seconde de silence, fabriqué ici (WAV 8 kHz)
  const n = 2000, b = new DataView(new ArrayBuffer(44 + n)), text = (at, s) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); b.setUint32(4, 36 + n, true); text(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true);
  b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true);
  b.setUint16(34, 8, true); text(36, "data"); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
const quiet = new Audio(silence());
quiet.loop = true;
let speaking = null, release = null;
function session(type) { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} }
function hush() { clearTimeout(release); quiet.pause(); session("auto"); }
if (window.speechSynthesis) speechSynthesis.getVoices();        // les voix se chargent en différé
function say(word) {
  if (!window.speechSynthesis) return;
  clearTimeout(release);
  session("playback");
  quiet.play().catch(() => {});
  const u = speaking = new SpeechSynthesisUtterance(word);
  u.lang = "ru-RU"; u.rate = .9;
  const voice = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").startsWith("ru"));
  if (voice) u.voice = voice;
  u.onend = u.onerror = () => { if (speaking === u) release = setTimeout(hush, 300); };
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  speechSynthesis.resume();
  speechSynthesis.speak(u);
  release = setTimeout(hush, 8000);        // au cas où la fin ne serait jamais annoncée
}

// ---------------- pages ----------------
function go(name) {
  wordOpen = false;
  if (name === "home") reloadWhenFree();
  page = name;
  for (const b of nav.children) b.classList.toggle("on", b.dataset.page === name);
  window.scrollTo(0, 0);
  if (name === "home" && view?.screen === "question") {       // retour à la leçon en cours
    const typed = parts?.input.value;
    render();
    if (parts && !view.answered) parts.input.value = typed;
    return;
  }
  ({ home, dict, stats, settings })[name]();
}
nav.addEventListener("click", e => {
  const b = e.target.closest("button");
  if (!b) return;
  go(b.dataset.page);
});

// ---------- glisser vers la droite : sortir de la fiche d'un mot
let wordOpen = false, listScroll = 0, drag = null;
const slideIn = from => main.animate([{ transform: `translateX(${from}px)`, opacity: .35 }, { transform: "none", opacity: 1 }],
  { duration: 160, easing: "ease-out" });
const back = () => { go("dict"); window.scrollTo(0, listScroll); };
document.addEventListener("touchstart", e => {
  drag = null;
  const wide = e.target.closest(".scroll");                 // un tableau qui défile garde son geste
  if (wordOpen && e.touches.length === 1 && !(wide?.scrollWidth > wide?.clientWidth + 4) && !e.target.closest("nav, button"))
    drag = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, locked: false };
}, { passive: true });
document.addEventListener("touchmove", e => {
  if (!drag) return;
  const dx = e.touches[0].clientX - drag.x, dy = e.touches[0].clientY - drag.y;
  if (!drag.locked) {
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    if (dx < 1.4 * Math.abs(dy)) { drag = null; return; }      // un défilement, ou vers la gauche
    drag.locked = true;
  }
  e.preventDefault();
  drag.dx = Math.max(0, dx);
  main.style.transform = `translateX(${drag.dx}px)`;
}, { passive: false });
function letGo(cancelled) {
  if (!drag?.locked) { drag = null; return; }
  const { dx, t } = drag, width = window.innerWidth;
  drag = null;
  const far = dx > width * .25 || (dx > 40 && dx / (Date.now() - t) > .45);
  const from = main.style.transform || "none";
  main.style.transform = "";
  if (cancelled || !far) {
    main.animate([{ transform: from }, { transform: "none" }], { duration: 140, easing: "ease-out" });
    return;
  }
  main.animate([{ transform: from }, { transform: `translateX(${width}px)` }], { duration: 110, easing: "ease-in" })
    .finished.then(() => { back(); slideIn(-width * .35); });
}
document.addEventListener("touchend", () => letGo(false));
document.addEventListener("touchcancel", () => letGo(true));

const stepButton = (title, sub, onclick, cls = "", enabled = true) =>
  $("button", { class: "step " + cls, disabled: !enabled, onclick }, $("span", {}, $("b", {}, title), $("small", {}, sub)));
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
function home() {
  const h = call("home");
  const today = [h.waiting && plural(h.waiting, "mot") + " à revoir", h.grammar.due && plural(h.grammar.due, "sujet") + " à revoir"]
    .filter(Boolean).join(" · ");
  show(
    $("h1", {}, "Accueil"),
    $("div", { class: "group" }, $("h3", {}, "Aujourd'hui"),
      stepButton("Séance du jour", h.done ? "✓ faite · tu peux en refaire une" : today || "Mots, grammaire et phrases",
        () => start("daily"), h.done ? "" : "next"),
      stepButton("Continuer à pratiquer", "Sans fin : écrire, compléter, phrases", () => start("path"), "", h.has_done || h.active > 0),
      h.test ? stepButton("Bilan de la semaine", "Environ 30 exercices, sans aide", () => start("test")) : null),
    $("div", { class: "group" }, $("h3", {}, "Travailler un point"),
      stepButton("Vocabulaire", h.learn ? `${plural(h.learn, "mot")} à apprendre` : h.due ? `${plural(h.waiting, "mot")} à revoir` : "Apprendre et réviser", words),
      stepButton("Grammaire", `${h.grammar.title} · ${Math.min(h.grammar.good, h.grammar.needed)} sur ${h.grammar.needed}`, topics)),
    $("p", { class: "foot" }, syncText.startsWith("⚠") ? "⚠ Internet faible · rien n'est perdu"
      : [offlineReady ? "✓ Disponible hors ligne" : "Préparation hors ligne : garde l'app ouverte…", syncText].filter(Boolean).join(" · ")));
  main.className = "home";             // l'accueil remplit l'écran
}

function words() {
  const h = call("home");
  show(btn("← Accueil", () => go("home")), $("h1", {}, "Vocabulaire"),
    stepButton("Apprendre", h.learn ? `${plural(h.learn, "mot")} en attente` : "✓ liste pleine", () => start("learn"), h.learn ? "next" : "", h.learn > 0),
    stepButton("Réviser", h.due ? `${h.block} mots à écrire en russe` + (h.due > h.block ? ` · ${h.due} en attente` : "") : h.next,
      () => start("review"), "", h.due > 0),
    stepButton("Mots difficiles", "25 mots parmi tes plus durs", () => start("hard"), "", h.hard),
    stepButton("Dictionnaire", "Chercher un mot, voir ses formes", () => go("dict")));
  window.scrollTo(0, 0);
}
const STATE = { "nouveau": "", "en cours": "en cours", "acquis": "✓ acquis", "à revoir": "↻ à revoir" };
function topics() {
  show(btn("← Accueil", () => go("home")), $("h1", {}, "Grammaire"),
    call("topics").map(t => stepButton(t.title,
      [STATE[t.state], t.state === "en cours" ? `${Math.min(t.good, t.needed)} sur ${t.needed}` : "", t.short].filter(Boolean).join(" · "),
      () => start("grammar:" + t.id), t.current ? "next" : "")));
  window.scrollTo(0, 0);
}
const MEMO = `<div class="scroll"><table><tr><th>Cas</th><th>Quand</th><th>Masc. / neutre</th><th>Fém. -а / -я</th></tr>
<tr><td>Nominatif</td><td>sujet</td><td>base</td><td>-а / -я</td></tr>
<tr><td>Accusatif</td><td>ce qui subit ; où on va</td><td>inchangé (vivant : -а / -я)</td><td>-у / -ю</td></tr>
<tr><td>Génitif</td><td>de ; нет ; у, из, без</td><td>-а / -я</td><td>-ы / -и</td></tr>
<tr><td>Datif</td><td>à qui ; к</td><td>-у / -ю</td><td>-е</td></tr>
<tr><td>Instrumental</td><td>avec (с)</td><td>-ом / -ем</td><td>-ой / -ей</td></tr>
<tr><td>Prépositionnel</td><td>où on est (в, на) ; о</td><td>-е</td><td>-е</td></tr></table></div>
<p class="muted">Féminin en -ь : accusatif inchangé, génitif / datif / prépositionnel en -и.</p>`;
let memoOpen = false;
function start(kind) {
  view = call("start", kind);
  if (view.screen === "none") return go("home");
  render();
}

// ---------------- séance ----------------
function act(action, arg) {
  view = call(action, arg);
  render();
}
let spoken = null;
function render() {
  const v = view;
  if (!v || v.screen === "none") { nav.hidden = false; return go("home"); }
  if (v.screen === "results") return results(v);
  page = "home";                      // les autres onglets restent accessibles pendant la leçon
  nav.hidden = false;
  for (const b of nav.children) b.classList.toggle("on", b.dataset.page === "home");
  const kids = [], after = [];
  kids.push($("div", { class: "row" },
    btn("✕", () => act("finish"), "fit"),
    v.n ? $("div", { class: "bar" }, $("i", { style: `width:${100 * v.i / v.n}%` })) : $("span"),
    $("span", { class: "muted fit" }, (v.n ? `${v.i + 1}/${v.n}` : `${v.total} fait${v.total > 1 ? "s" : ""}`) + (v.rate == null ? "" : ` · ${v.rate} %`))));
  kids.push($("p", { class: "muted" }, v.label.toUpperCase()), $("p", { class: "prompt" }, v.prompt));
  if (v.sub) kids.push(muted(v.sub));
  if (v.html) kids.push($("div", { class: "card html", html: v.html }));
  if (v.say) kids.push(btn("▶ Écouter", () => say(v.say)));
  if (v.kind === "intro" && !v.answered && v.say && spoken !== v) say(v.say), spoken = v;   // le mot est dit à la découverte

  const { head, form, input, tail } = shell();
  if (v.typed) {
    // Le même champ reste en place d'une question à l'autre : le clavier ne se referme pas.
    if (!(v.answered && !v.copying) && !(!v.answered && v.fb && !v.clear)) input.value = "";
    input.lang = v.lang;
    input.placeholder = v.copying ? "Recopie la bonne réponse" : v.lang === "ru" ? "En russe…" : "En anglais…";
  }
  const submit = e => { e.preventDefault(); act("answer", v.typed ? input.value : ""); focusAnswer(); };
  form.onsubmit = submit;
  form.style.display = v.typed ? "" : "none";

  if (v.kind === "choose" || v.kind === "gender" || v.kind === "pick")
    after.push($("div", { class: v.kind === "gender" ? "grid3" : "col" }, v.options.map((o, i) =>
      $("button", { class: v.states[i] || "", onclick: () => { if (!v.answered) act("choice", i); } }, o))));
  if (v.kind === "assoc") after.push(assoc(v));
  if (v.kind === "rule") after.push(btn("J'ai lu, on pratique", () => act("next"), "primary"));
  if (v.fb) after.push($("div", { class: "card " + v.fb[0] }, $("h2", {}, v.fb[1]), $("p", { class: "pre" }, v.fb[2])));
  if (v.trick_word) {
    const tip = $("input", { type: "text", placeholder: "💡 Ton truc pour t'en souvenir", value: v.trick || "" });
    tip.addEventListener("input", () => call("trick", [v.trick_word, tip.value]));
    after.push(tip);
  }
  const row = [];
  // « preventDefault » au toucher : le clavier reste ouvert
  const keep = b => { b.addEventListener("pointerdown", e => e.preventDefault()); return b; };
  if (v.typed && !v.answered) row.push(...(v.test ? [] : [keep(btn("Indice", () => act("hint")))]), keep(btn("Je ne sais pas", () => act("give_up"))));
  if (v.expression) row.push(keep(btn("C'est une expression", () => act("expression"))));
  if (v.override) row.push(keep(btn(v.override, () => act("override"))));
  if (row.length) after.push($("div", { class: "row" }, row));
  if (v.memo) after.push($("details", { class: "card fold", ...(memoOpen ? { open: "" } : {}),
    ontoggle: e => { memoOpen = e.target.open; } }, $("summary", {}, "Aide-mémoire des cas"), $("div", { class: "html", html: MEMO })));
  if (v.typed || v.answered)
    after.push(keep(btn(v.copying ? "Valider la copie" : v.answered ? "Continuer" : "Valider",
      e => (v.answered && !v.copying ? (act("next"), focusAnswer()) : submit(e)), "primary")));
  head.replaceChildren(...kids);
  tail.replaceChildren(...after);
  if (!v.typed) input.blur();
  if (!v.answered) window.scrollTo(0, 0);
  if (!v.answered || v.copying) focusAnswer();
}
// « preventDefault » au toucher : le clavier reste ouvert
function keepKeyboard(b) { b.addEventListener("pointerdown", e => e.preventDefault()); return b; }
function focusAnswer() {
  const el = document.getElementById("answer");
  if (el && el.parentNode.style.display !== "none") el.focus({ preventScroll: true });
}
let parts = null, order = "";  // aucun filtre au départ
const THEMES = [  // 6 sombres puis 2 clairs par rangée
  ["bleu", "Minuit", "#6d8bff"],
  ["rouge", "Grenat et or", "#ff4d6d"],
  ["gris", "Graphite et citron", "#d7ff3f"],
  ["mauve", "Orchidée", "#c084fc"],
  ["vert", "Jade et corail", "#2dd4bf"],
  ["orange", "Agrumes", "#ff8c1a"],
  ["jour", "Jour pop", "#4361ee"],
  ["papier", "Papier et encre", "#c1440e"],
  ["lagon", "Récif", "#22d3ee"],
  ["neon", "Synthwave", "#ff2bd6"],
  ["aurore", "Aurore boréale", "#34f5a5"],
  ["couchant", "Coucher de soleil", "#ffd93d"],
  ["ocean", "Bioluminescence", "#2563eb"],
  ["nuit", "Noir total", "#55555f"],
  ["menthe", "Menthe et pêche", "#0d8a80"],
  ["bonbon", "Barbe à papa", "#ff8fc7"],
  ["matriochka", "Matriochka", "#a4133c"],
  ["khokhloma", "Khokhloma", "#e8362a"],
  ["samovar", "Cuivre et vert-de-gris", "#a9643a"],
  ["spoutnik", "Spoutnik", "#f4f4ff"],
  ["taiga", "Mousse et écorce", "#8a9a4b"],
  ["minitel", "Terminal 1986", "#39ff14"],
  ["gjel", "Gjel (porcelaine)", "#1e3fae"],
  ["baikal", "Glace et lavande", "#8fd8e8"]];
function theme(name) {
  if (name !== undefined) store("theme", name);
  document.documentElement.dataset.theme = store("theme") || "bleu";
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
}
theme();
function shell() {
  if (!parts) {
    const input = $("input", { type: "text", class: "answer", id: "answer", autocomplete: "off", autocorrect: "off",
      autocapitalize: "off", spellcheck: "false", enterkeyhint: "done" });
    parts = { head: $("div", { class: "col" }), form: $("form", { class: "col", novalidate: true }, input), input,
      tail: $("div", { class: "col" }) };
  }
  if (parts.form.parentNode !== main) show(parts.head, parts.form, parts.tail);
  return parts;
}
function assoc(v) {
  let picked = null;
  const column = (items, side) => $("div", { class: "col" }, items.map(it => {
    const b = $("button", { class: it.done ? "good" : "", disabled: it.done }, it.text);
    b.addEventListener("click", () => {
      if (v.answered) return;
      if (!picked || picked.side === side) {
        picked?.b.classList.remove("sel");
        picked = { side, b, id: it.id };
        b.classList.add("sel");
        return;
      }
      const pair = side ? [picked.id, it.id] : [it.id, picked.id];
      const out = call("assoc", pair), other = picked.b;
      picked = null;
      if (out.miss) {
        other.classList.remove("sel");
        for (const x of [b, other]) { x.classList.add("bad"); setTimeout(() => x.classList.remove("bad"), 450); }
      } else { view = out; render(); }
    });
    return b;
  }));
  return $("div", { class: "grid2" }, column(v.left, 0), column(v.right, 1));
}
function results(v) {
  nav.hidden = false;
  document.activeElement?.blur();
  show($("h1", {}, "Séance terminée"),
    card($("p", { class: "big" }, `${v.rate} % de réussite`),
      muted(`${v.total} exercice${v.total > 1 ? "s" : ""} · ${v.minutes} min ${v.seconds} s`)),
    v.missed.length ? card($("h2", {}, "À revoir"), $("p", { class: "pre" }, v.missed.join("\n"))) : null,
    $("div", { class: "row" }, btn("Accueil", () => go("home"), "primary"), btn("Recommencer", () => start(v.kind))));
  view = null;
  sync();
}

function dict() {
  const list = $("div", { class: "list" }), title = muted("");
  let timer;
  const fill = () => {
    const found = call("search", [query, order]);
    title.textContent = !found.length ? (order ? "Aucun mot trouvé parmi tes mots vus. Retouche le filtre pour chercher partout." : "Aucun mot trouvé.")
      : query ? `${found.length} résultat(s)${order ? " parmi tes mots vus" : ""}`
      : order ? `${found.length} mot(s) vu(s)` : "Tout le dictionnaire : mots les plus fréquents";
    list.hidden = !found.length;
    list.replaceChildren(...found.map(w => $("div", { class: "entry" },
      $("button", { class: "line", onclick: () => word(w.word) },
        $("span", {}, $("b", {}, w.text), $("small", {}, w.tail)),
        $("i", { class: w.mastery == null ? "" : w.mastery >= 85 ? "hi" : w.mastery >= 60 ? "mid" : "lo" },
          w.mastery == null ? "›" : `${w.mastery} %`)),
      $("button", { class: "speak", "aria-label": "Écouter", onclick: () => say(w.word) }, "🔊"))));
  };
  const box = $("input", { type: "search", placeholder: "Russe, latin (obuv) ou anglais", value: query,
    autocorrect: "off", autocapitalize: "off", spellcheck: "false" });
  const clear = $("button", { class: "clear", "aria-label": "Effacer", onclick: () => {
    query = box.value = ""; clear.hidden = true; clearTimeout(timer); fill(); box.focus(); } }, "×");
  clear.hidden = !query;
  box.addEventListener("input", () => { query = box.value; clear.hidden = !query; clearTimeout(timer); timer = setTimeout(fill, 250); });
  const tabs = $("div", { class: "row tabs" }, [["freq", "Fréquents"], ["weak", "Fragiles"], ["strong", "Maîtrisés"], ["az", "A → Я"]].map(([id, name]) =>
    btn(name, e => { order = order === id ? "" : id; for (const b of tabs.children) b.classList.toggle("sel", order === id && b === e.currentTarget); fill(); },
      order === id ? "sel" : "")));
  show($("h1", {}, "Dictionnaire"), $("div", { class: "searchbar" }, box, clear), tabs, title, list);
  fill();
}
function word(w) {
  const d = call("word", w);
  listScroll = window.scrollY;
  wordOpen = true;
  window.scrollTo(0, 0);
  show(btn("← Recherche", back), btn("▶ Écouter", () => say(d.say)), $("div", { class: "card html", html: d.html }));
  slideIn(40);
}

const svg = (w, h, body) => $("div", { html: `<svg viewBox="0 0 ${w} ${h}" width="100%">${body}</svg>` });
const label = (x, y, t, anchor = "middle", size = 11, color = "var(--muted)") =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="${color}">${t}</text>`;

function donut(levels, change, since) {
  const colors = ["var(--bad)", "var(--warn)", "var(--accent)", "var(--good)"];
  const total = levels.reduce((n, [, v]) => n + v, 0) || 1;
  let at = 25, body = "";
  levels.forEach(([name, v], i) => {
    const part = 100 * v / total;
    body += `<circle cx="70" cy="70" r="52" fill="none" stroke="${colors[i]}" stroke-width="18" pathLength="100"
      stroke-dasharray="${part} ${100 - part}" stroke-dashoffset="${at}"/>`;
    at -= part;
    body += `<rect x="165" y="${14 + i * 34}" width="11" height="11" rx="3" fill="${colors[i]}"/>` +
      label(184, 24 + i * 34, `${name} : ${v}`, "start", 13, "var(--text)") +
      label(184, 38 + i * 34, `${change[i] > 0 ? "+" : change[i] ? "" : "±"}${change[i]} ${since}`, "start", 11);
  });
  return svg(320, 148, body + label(70, 75, total, "middle", 22, "var(--text)"));
}
function curve(points) {
  const x = i => 44 + (points.length > 1 ? i * 250 / (points.length - 1) : 125), y = v => 112 - v;
  let body = [0, 50, 100].map(v => `<line x1="30" x2="314" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>` + label(24, y(v) + 4, v, "end")).join("");
  body += `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${points.map((p, i) => `${x(i)},${y(p[1])}`).join(" ")}"/>`;
  body += points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p[1])}" r="3.5" fill="var(--accent)"/>`).join("");
  body += label(x(0), 130, points[0][0]) + (points.length > 1 ? label(x(points.length - 1), 130, points.at(-1)[0]) : "");
  return svg(320, 136, body);
}
function columns(rows) {
  const top = Math.max(1, ...rows.map(r => r[1]));
  return svg(320, 140, rows.map(([name, v], i) => {
    const h = 90 * v / top, x = 8 + i * 44;
    return `<rect x="${x + 6}" y="${112 - h}" width="28" height="${h}" rx="5" fill="var(--accent)"/>` +
      label(x + 20, 106 - h, v) + label(x + 20, 130, name);
  }).join(""));
}
const LEVEL_COLORS = ["var(--bad)", "var(--warn)", "var(--accent)", "var(--good)"];
function trend(days) {                       // une ligne par niveau, un point par jour
  const names = ["Fragile", "En progrès", "Solide", "Maîtrisé"];
  const top = Math.max(4, Math.ceil(Math.max(...days.flatMap(d => d[1])) / 4) * 4);
  const x = i => 34 + (days.length > 1 ? i * 276 / (days.length - 1) : 138), y = v => 112 - 100 * v / top;
  let body = [0, top / 2, top].map(v => `<line x1="30" x2="314" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/>` + label(24, y(v) + 4, v, "end")).join("");
  LEVEL_COLORS.forEach((color, k) => {
    body += `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${days.map((d, i) => `${x(i)},${y(d[1][k])}`).join(" ")}"/>`;
    body += `<circle cx="${x(days.length - 1)}" cy="${y(days.at(-1)[1][k])}" r="3.5" fill="${color}"/>`;
    const lx = 8 + (k % 2) * 160, ly = 146 + Math.floor(k / 2) * 18;
    body += `<rect x="${lx}" y="${ly - 9}" width="11" height="11" rx="3" fill="${color}"/>` +
      label(lx + 17, ly, `${names[k]} : ${days.at(-1)[1][k]}`, "start", 12, "var(--text)");
  });
  body += label(x(0), 128, days[0][0], days.length > 1 ? "start" : "middle") + (days.length > 1 ? label(x(days.length - 1), 128, days.at(-1)[0], "end") : "");
  return svg(320, 170, body);
}
function stats() {
  const s = call("stats");
  const bars = (title, rows, note) => rows.length ? card($("h2", {}, title), muted(note), rows.map(([name, rate, n]) =>
    $("div", { class: "rate " + (rate >= 85 ? "hi" : rate >= 60 ? "mid" : "lo") },
      $("div", { class: "row" }, $("span", {}, name), $("b", { class: "fit" }, `${rate} %`), $("small", { class: "muted fit" }, `${n} essais`)),
      $("div", { class: "bar" }, $("i", { style: `width:${rate}%` }))))) : null;
  const meter = (name, rate, note) => $("div", { class: "rate " + (rate >= 85 ? "hi" : rate >= 60 ? "mid" : "lo") },
    $("div", { class: "row" }, $("span", {}, name), $("b", { class: "fit" }, note)),
    $("div", { class: "bar" }, $("i", { style: `width:${rate}%` })));
  const pct = v => v == null ? "—" : `${v} %`;
  show($("h1", {}, "Progrès"),
    card($("h2", {}, "Tes mots : ce que tu sais faire"), muted("Dernier essai de chaque mot étudié."),
      s.words.map(([name, n, total]) => meter(name[0].toUpperCase() + name.slice(1), total ? Math.round(100 * n / total) : 0, `${n} sur ${total}`))),
    s.topics.length ? card($("h2", {}, "Grammaire"), muted("Reconnaître la règle, puis l'appliquer (20 dernières réponses)."),
      s.topics.map(t => $("div", { class: "pair" }, $("span", {}, t.title, $("small", { class: "muted" }, ` ${STATE[t.state] || ""}`)),
        $("b", {}, `${pct(t.recognise)} · ${pct(t.apply)}`)))) : null,
    card($("h2", {}, "Bilans"), s.tests.length ? s.tests.map(([day, rate, total]) => meter(day, rate, `${rate} % · ${total} exercices`))
      : muted("Aucun bilan pour l'instant."), btn("Faire un bilan maintenant", () => start("test"))),
    $("div", { class: "grid2" }, s.kpis.map(([name, value]) => $("div", { class: "kpi" }, $("b", {}, String(value)), $("span", { class: "muted" }, name)))),
    card($("h2", {}, "Maîtrise de tes mots"), donut(s.levels, s.change, s.since)),
    s.trend.length ? card($("h2", {}, "Évolution jour par jour"), trend(s.trend)) : null,
    card($("h2", {}, "Minutes par jour"), columns(s.minutes)),
    bars("Ce que tu retiens", s.kept, "Écrire en russe, selon le temps depuis ton dernier essai du mot."),
    bars("Reconnaître ou écrire", s.ways, "Ta réussite dans chaque sens, sur 14 jours."),
    btn("Historique des séances", history_));
}

let shownHistory = 14;
const openDays = new Set();
function history_() {
  const h = call("history", shownHistory);
  const days = h.days.map(d => $("details", { class: "day", ...(openDays.has(d.day) ? { open: "" } : {}),
    ontoggle: e => openDays[e.target.open ? "add" : "delete"](d.day) },
    $("summary", {}, $("b", {}, d.day), $("span", {}, d.summary)),
    d.rows.map(([time, label, device, n, errors, duration]) => $("div", { class: "visit" },
      $("span", {}, time), $("span", {}, label, device && $("small", {}, device)),
      $("span", {}, n), $("span", { class: errors >= 40 ? "lo" : errors >= 20 ? "mid" : "hi" }, `${errors} %`),
      $("span", {}, duration)))));
  const u = h.habits;
  const habits = u.title ? folding("fold_habits", true, u.title,
    u.rows.map(([name, value]) => $("div", { class: "pair" }, $("span", {}, name), $("b", {}, value))),
    u.groups.map(([title, shares]) => shares.length > 0 && [$("h3", {}, title), shares.map(([name, percent, note]) =>
      $("div", { class: "share" }, $("div", { class: "pair" }, $("span", {}, name), $("b", {}, `${percent} %${note ? " · " + note : ""}`)),
        $("div", { class: "bar" }, $("i", { style: `width:${percent}%` }))))])) : null;
  show(btn("← Progrès", () => go("stats")), $("h1", {}, "Historique"), habits,
    h.days.length ? folding("fold_days", true, "Séances", days,
      h.more && btn("Voir plus", () => { shownHistory += 30; history_(); })) : muted("Aucune séance pour l'instant."));
}

function folding(key, opened, title, ...kids) {       // bloc repliable qui garde son état
  const saved = store(key);
  return $("details", { class: "card fold", ...((saved ? saved === "1" : opened) ? { open: "" } : {}),
    ontoggle: e => store(key, e.target.open ? "1" : "0") }, $("summary", {}, title), $("div", {}, kids));
}

function settings() {
  const s = call("settings");
  const check = (key, text) => $("label", { class: "row" },
    $("input", { type: "checkbox", class: "fit", ...(s[key] ? { checked: true } : {}),
      onchange: e => call("settings", [key, e.target.checked]) }), $("span", {}, text));
  const repo = $("input", { type: "text", placeholder: "ton-nom/slovo-data", value: store("repo"), autocapitalize: "off", autocorrect: "off" });
  const token = $("input", { type: "password", placeholder: "Jeton (github_pat_…)", value: store("token") });
  const status = muted(syncText);
  show($("h1", {}, "Réglages"),
    folding("fold_sync", !store("repo") || !store("token"), "Synchronisation PC ↔ téléphone", repo, token,
      btn("Enregistrer et synchroniser", async e => {
        const button = e.currentTarget;
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = "Synchronisation…";
        store("repo", repo.value.trim().replace("https://github.com/", "").replace(/^\/+|\/+$/g, ""));
        store("token", token.value.trim());
        status.textContent = "Synchronisation…";
        await sync();
        if (page === "settings") settings();        // affiche ce qui vient du PC
      }, "primary"), status),
    card($("h2", {}, "Couleurs"), $("div", { class: "dots" }, THEMES.map(([id, name, color]) =>
      $("button", { "aria-label": name, class: (store("theme") || "bleu") === id ? "on" : "", style: `background:${color}`,
        onclick: () => { theme(id); settings(); } }))),
      muted(THEMES.find(t => t[0] === (store("theme") || "bleu"))?.[1] || "")),
    card($("h2", {}, "Mots en apprentissage en même temps"), stepper(s.limit),
      muted("Moins il y en a, mieux chacun rentre.")),
    card($("details", {}, $("summary", {}, "Comment ça marche"),
      s.help.map(([title, text]) => [$("h3", {}, title), muted(text)]),
      muted("Dictionnaire : OpenRussian (CC BY-SA 4.0)."))),
    muted(`Version ${s.version}`),
    ...(() => { const line = muted(""); return [btn("Chercher une mise à jour", () => checkUpdate(line)), line]; })());
}

function stepper(value) {
  const shown = $("b", { class: "count" }, String(value));
  const move = d => {
    value = Math.min(60, Math.max(3, value + d));
    shown.textContent = value;
    call("settings", ["limit", value]);
    clearTimeout(stepper.send);
    stepper.send = setTimeout(sync, 1500);        // le nouveau nombre part tout de suite vers le PC
  };
  return $("div", { class: "row" }, btn("−", () => move(-1)), shown, btn("+", () => move(1)));
}

// ---------------- synchronisation ----------------
async function github(path, options = {}) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 20000);
  const r = await fetch("https://api.github.com" + path, {
    cache: "no-store", ...options, signal: stop.signal,
    headers: { Authorization: "Bearer " + store("token"), Accept: "application/vnd.github.object+json" },
  });
  if (!r.ok) { clearTimeout(timer); throw Object.assign(new Error("HTTP " + r.status), { status: r.status }); }
  try { return await r.json(); } finally { clearTimeout(timer); }
}
const clock = () => new Date().toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" });
let running = null;
function sync() {          // un appui pendant une synchro attend celle qui est en cours
  return running ||= synchronize().finally(() => { running = null; });
}
async function synchronize() {
  const repo = store("repo");
  if (!repo || !store("token") || syncing || view?.screen === "question") return;
  syncing = true;
  try {
    const info = await github(`/repos/${repo}`);
    if (!info.private) throw new Error("Ce dépôt est public : utilise un dépôt privé.");
    for (let attempt = 0; ; attempt++) {
      let content = "", sha;
      try {
        const found = await github(`/repos/${repo}/contents/slovo.json.gz`);
        sha = found.sha;
        content = (found.content || (await github(`/repos/${repo}/git/blobs/${sha}`)).content).replace(/\n/g, "");
      } catch (e) { if (e.status !== 404) throw e; }
      if (view?.screen === "question") return;                 // jamais au milieu d'une séance
      const out = call("merge", content);
      if (out.busy) return;
      try {
        if (out.push) await github(`/repos/${repo}/contents/slovo.json.gz`,
          { method: "PUT", body: JSON.stringify({ message: "progression", content: out.push, sha }) });
        break;
      } catch (e) { if (![409, 422].includes(e.status) || attempt >= 3) throw e; }
    }
    syncText = "✓ Synchronisé à " + clock();
  } catch (e) {
    syncText = e.status === 401 ? "Jeton refusé (expiré ou mal copié)." :
      e.status === 403 || e.status === 404 ? "Dépôt introuvable ou jeton sans accès." :
      e instanceof TypeError || e.name === "AbortError" ?
        `⚠ Internet absent ou trop faible (essai à ${clock()}). Rien n'est perdu : réessaie plus tard.` : e.message;
  } finally {
    syncing = false;
    const typing = ["text", "password"].includes(document.activeElement?.type);
    if (app && !view && !nav.hidden && !typing) {       // ce qui vient de l'autre appareil s'affiche tout de suite
      if (page === "home" && main.querySelector("h1")?.textContent === "Accueil") home();
      else if (page === "settings") settings();
    }
  }
}
let worker = null, stale = false;
function reloadWhenFree() {                  // jamais au milieu d'une série
  if (!stale || view?.screen === "question") return;
  stale = false;
  clearTimeout(saving);
  py.FS.syncfs(false, () => location.reload());
}
async function watchUpdates() {
  let installed = !!navigator.serviceWorker.controller;         // première visite : rien à recharger
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (installed) { stale = true; reloadWhenFree(); }
    installed = true;
  });
  worker = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  worker.update().catch(() => {});
}
async function checkUpdate(line) {
  line.textContent = "Recherche…";
  try {
    await worker.update();
    line.textContent = worker.installing || worker.waiting
      ? "Nouvelle version : téléchargement, l'app va se recharger seule…" : "✓ Tu as la dernière version.";
  } catch { line.textContent = "Impossible de vérifier (pas d'Internet ?)."; }
}
document.addEventListener("visibilitychange", () => {
  if (!app) return;
  if (document.visibilityState === "visible") { worker?.update().catch(() => {}); reloadWhenFree(); sync(); }
  else py.FS.syncfs(false, () => {});
});
window.addEventListener("online", () => app && sync());

// ---------------- démarrage ----------------
async function unpack(r, path) {
  if (!r.ok) throw new Error(r.url + " : " + r.status);
  const stream = r.body.pipeThrough(new DecompressionStream("gzip"));
  py.FS.writeFile(path, new Uint8Array(await new Response(stream).arrayBuffer()));
}
async function boot() {
  const step = t => { document.getElementById("load").textContent = t; };
  try {
    navigator.storage?.persist?.();
    const assets = ["engine.zip", ...WHEELS.map(n => "wheels/" + n), "data/dictionnaire.db.gz", "data/phrases.db.gz"];
    const files = Object.fromEntries(assets.map(u => [u, fetch(u)]));        // en parallèle de Python
    step("Démarrage de Python…");
    py = await loadPyodide({ indexURL: "pyodide/" });
    step("Chargement du dictionnaire…");
    const engine = await (await files["engine.zip"]).arrayBuffer();
    py.unpackArchive(engine, "zip", { extractDir: "/app" });
    for (const name of WHEELS) py.unpackArchive(await (await files["wheels/" + name]).arrayBuffer(), "zip", { extractDir: "/app" });
    await unpack(await files["data/dictionnaire.db.gz"], "/app/russe/data/dictionnaire.db");
    await unpack(await files["data/phrases.db.gz"], "/app/russe/data/index_phrases.db");
    py.FS.mkdirTree("/data");
    py.FS.mount(py.FS.filesystems.IDBFS, {}, "/data");
    await new Promise((ok, ko) => py.FS.syncfs(true, e => e ? ko(e) : ok()));
    step("Préparation de tes mots…");
    await new Promise(r => setTimeout(r, 30));
    app = py.runPython(`import sys; sys.path.insert(0, "/app")\nfrom session import App\nApp("/data")`);
    nav.hidden = false;
    go("home");
    sync();
    if ("serviceWorker" in navigator) {          // après le chargement, pour ne pas tout télécharger deux fois
      watchUpdates();
      navigator.serviceWorker.ready.then(() => {
        offlineReady = true;
        if (page === "home" && !view && main.querySelector("h1")?.textContent === "Accueil") home();
      });
    }
  } catch (e) {
    console.error(e);
    step("Échec du chargement. Vérifie ta connexion puis rouvre l'app.\n" + e.message);
  }
}
boot();
