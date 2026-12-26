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
const show = (...kids) => main.replaceChildren(...kids.flat().filter(Boolean));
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
// iOS : « playback » demande à jouer le son même en mode silencieux (Safari 17 et plus).
try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
if (window.speechSynthesis) speechSynthesis.getVoices();        // les voix se chargent en différé
function say(word, rate = .9) {
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(word);
  u.lang = "ru-RU"; u.rate = rate;
  const voice = speechSynthesis.getVoices().find(v => v.lang.replace("_", "-").startsWith("ru"));
  if (voice) u.voice = voice;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

// ---------------- pages ----------------
function go(name) {
  page = name;
  for (const b of nav.children) b.classList.toggle("on", b.dataset.page === name);
  window.scrollTo(0, 0);
  ({ home, grammar, dict, stats, history: history_, settings })[name]();
}
nav.addEventListener("click", e => { const b = e.target.closest("button"); if (b) go(b.dataset.page); });

function home() {
  const h = call("home");
  const next = !h.done ? "daily" : h.due ? "review" : "path";
  const action = (text, kind) => btn(text, () => start(kind), next === kind ? "primary" : "");
  show(
    $("h1", {}, "Accueil"),
    muted([offlineReady ? "✓ Disponible hors ligne" : "Copie hors ligne en préparation : garde l'app ouverte…",
      syncText].filter(Boolean).join("\n")),
    card($("h2", {}, "1. Leçon du jour"), muted(h.done ? `✓ Faite pour aujourd'hui. Série : ${h.streak} jour(s).`
      : `Thème : ${h.theme}. ` + (h.streak ? `Garde ta série de ${h.streak} jour(s).` : "Commence ta série.")),
      !h.done && action("Faire la leçon du jour", "daily")),
    card($("h2", {}, "2. Révision"), muted(h.due ? `${h.due} mot(s) à revoir, par paquets de 20.` : "✓ Rien à revoir pour le moment."),
      h.due > 0 && action(`Réviser ${h.pack}`, "review")),
    card($("h2", {}, "3. Continuer le parcours"), action("Continuer", "path")),
    card($("h2", {}, "4. Nouveaux mots"), btn("Apprendre 5 mots", () => start("group")),
      muted(`En apprentissage : ${h.active} · à confirmer : ${h.learned} · acquis : ${h.solid}`)),
    (h.hard || h.heard || h.has_done) && card($("h2", {}, "En plus"),
      h.hard && btn("Mes mots difficiles", () => start("hard")),
      h.heard && btn("🔊 Écoute (dictée)", () => start("audio")),
      h.has_done && btn("Révision totale", () => start("review_all"))));
}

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
function render() {
  const v = view;
  if (!v || v.screen === "none") { nav.hidden = false; return go("home"); }
  if (v.screen === "results") return results(v);
  nav.hidden = true;
  const kids = [], after = [];
  kids.push($("div", { class: "row" },
    btn("✕", () => act("finish"), "fit"),
    v.n ? $("div", { class: "bar" }, $("i", { style: `width:${100 * v.i / v.n}%` })) : $("span"),
    $("span", { class: "muted fit" }, (v.n ? `${v.i + 1}/${v.n}` : `${v.total} faits`) + (v.rate == null ? "" : ` · ${v.rate} %`))));
  kids.push($("p", { class: "muted" }, v.label.toUpperCase()), $("p", { class: "prompt" }, v.prompt));
  if (v.sub) kids.push(muted(v.sub));
  if (v.say) kids.push(btn("▶ Écouter", () => say(v.say)));
  if (v.audio) {
    kids.push($("div", { class: "row" }, keepKeyboard(btn("▶ Réécouter", () => say(v.audio))),
      keepKeyboard(btn("Lentement", () => say(v.audio, .55)))));
    if (!v.answered) kids.push($("div", { class: "row" },
      btn("Passer", () => { act("skip", false); focusAnswer(); }),
      btn("Pas d'audio", () => { act("skip", true); focusAnswer(); })));
  }

  const { head, form, input, keys, tail } = shell();
  if (v.typed) {
    // Le même champ reste en place d'une question à l'autre : le clavier ne se referme pas.
    if (!(v.answered && !v.copying) && !(!v.answered && v.fb)) input.value = "";
    input.lang = v.lang;
    input.placeholder = v.copying ? "Recopie la bonne réponse" : v.lang === "ru" ? "En russe…" : "En anglais…";
  }
  // clavier russe intégré : le clavier de l'iPhone ne s'ouvre pas pour les réponses en russe
  const own = v.typed && v.lang === "ru" && store("keyboard") === "1";
  if (input.getAttribute("inputmode") !== (own ? "none" : "text")) {
    input.blur();
    input.setAttribute("inputmode", own ? "none" : "text");
  }
  keys.replaceChildren(...(own && !(v.answered && !v.copying) ? russianKeys(input) : []));
  const submit = e => { e.preventDefault(); act("answer", v.typed ? input.value : ""); focusAnswer(); };
  form.onsubmit = submit;
  form.style.display = v.typed ? "" : "none";

  if (v.kind === "choose" || v.kind === "gender")
    after.push($("div", { class: v.kind === "gender" ? "grid3" : "col" }, v.options.map((o, i) =>
      $("button", { class: v.states[i] || "", onclick: () => { if (!v.answered) act("choice", i); } }, o))));
  if (v.kind === "assoc") after.push(assoc(v));
  if (v.fb) after.push($("div", { class: "card " + v.fb[0] }, $("h2", {}, v.fb[1]), $("p", { class: "pre" }, v.fb[2])));
  if (v.trick_word) {
    const tip = $("input", { type: "text", placeholder: "💡 Ton truc pour t'en souvenir", value: v.trick || "" });
    tip.addEventListener("input", () => call("trick", [v.trick_word, tip.value]));
    after.push(tip);
  }
  const row = [];
  // « preventDefault » au toucher : le clavier reste ouvert
  const keep = b => { b.addEventListener("pointerdown", e => e.preventDefault()); return b; };
  if (v.typed && !v.answered) row.push(keep(btn("Indice", () => act("hint"))), keep(btn("Je ne sais pas", () => act("give_up"))));
  if (v.copying) row.push(keep(btn("Passer", () => { act("next"); focusAnswer(); })));
  if (v.override) row.push(keep(btn(v.override, () => act("override"))));
  if (row.length) after.push($("div", { class: "row" }, row));
  if (v.typed || v.answered)
    after.push(keep(btn(v.copying ? "Valider la copie" : v.answered ? "Continuer" : "Valider",
      e => (v.answered && !v.copying ? (act("next"), focusAnswer()) : submit(e)), "primary")));
  head.replaceChildren(...kids);
  tail.replaceChildren(...after);
  if (!v.typed) input.blur();
  if (!v.answered) window.scrollTo(0, 0);
  // l'audio part tout seul à l'arrivée d'une nouvelle question (dans le même geste que le toucher, exigé par iOS)
  const key = v.audio && `${v.i}/${v.total}/${v.audio}`;
  if (key && !v.answered && key !== spoken) { spoken = key; say(v.audio); }
  if (!v.answered || v.copying) focusAnswer();
}
// « preventDefault » au toucher : le clavier reste ouvert
function keepKeyboard(b) { b.addEventListener("pointerdown", e => e.preventDefault()); return b; }
function focusAnswer() {
  const el = document.getElementById("answer");
  if (el && el.parentNode.style.display !== "none") el.focus({ preventScroll: true });
}
let parts = null, order = "weak", spoken = null;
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
    const keys = $("div", { class: "keys" });
    parts = { head: $("div", { class: "col" }), form: $("form", { class: "col", novalidate: true }, input, keys), input, keys,
      tail: $("div", { class: "col" }) };
  }
  if (parts.form.parentNode !== main) show(parts.head, parts.form, parts.tail);
  return parts;
}
function russianKeys(input) {
  const type = (text, erase) => {
    let a = input.selectionStart ?? input.value.length, b = input.selectionEnd ?? a;
    if (erase && a === b) a = Math.max(0, a - 1);
    input.setRangeText(text, a, b, "end");
    input.focus({ preventScroll: true });
  };
  const key = (name, action, cls) => keepKeyboard($("button", { type: "button", class: cls || "", onclick: action }, name));
  const letters = row => [...row].map(c => key(c, () => type(c)));
  return [$("div", {}, letters("йцукенгшщзхъ")), $("div", {}, letters("фывапролджэ")),
    $("div", {}, [...letters("ячсмитьбю"), key("⌫", () => type("", true), "wide")]),
    $("div", {}, [...letters("ё-"), key("espace", () => type(" "), "space")])];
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
    card($("p", { class: "prompt" }, `${v.rate} % de réussite`),
      muted(`${v.points} point(s) sur ${v.total} · ${v.minutes} min ${v.seconds} s`)),
    v.missed.length ? card($("h2", {}, "À revoir"), $("p", { class: "pre" }, v.missed.join("\n"))) : null,
    $("div", { class: "row" }, btn("Accueil", () => go("home"), "primary"), btn("Recommencer", () => start(v.kind))));
  view = null;
  sync();
}

function grammar() {
  show($("h1", {}, "Grammaire"), muted("Pour consulter. Les exercices de phrases et de cas sont sur le PC."),
    $("div", { class: "list" }, call("grammar").map(l => $("button", { class: "line", onclick: () => lesson(l.id) },
      $("span", {}, $("b", {}, l.title), $("small", {}, l.short)), $("i", {}, "›")))));
}
function lesson(id) {
  const l = call("lesson", id);
  window.scrollTo(0, 0);
  show(btn("← Grammaire", () => go("grammar")), $("h1", {}, l.title), $("div", { class: "card html scroll", html: l.html }));
}

function dict() {
  const list = $("div", { class: "list" }), title = muted("");
  let timer;
  const fill = () => {
    const found = call("search", [query, order]);
    tabs.hidden = !!query;
    title.textContent = query ? (found.length ? `${found.length} résultat(s)` : "Aucun mot trouvé.") : `${found.length} mot(s) pratiqué(s)`;
    list.hidden = !found.length;
    list.replaceChildren(...found.map(w => $("button", { class: "line", onclick: () => word(w.word) },
      $("span", {}, $("b", {}, w.text), $("small", {}, w.tail)),
      $("i", { class: w.mastery == null ? "" : w.mastery >= 75 ? "hi" : w.mastery >= 40 ? "mid" : "lo" },
        w.mastery == null ? "›" : `${w.mastery} %`))));
  };
  const box = $("input", { type: "search", placeholder: "Russe, latin (obuv) ou anglais", value: query,
    autocorrect: "off", autocapitalize: "off", spellcheck: "false" });
  box.addEventListener("input", () => { query = box.value; clearTimeout(timer); timer = setTimeout(fill, 250); });
  const tabs = $("div", { class: "row tabs" }, [["weak", "Fragiles"], ["strong", "Maîtrisés"], ["az", "A → Я"]].map(([id, name]) =>
    btn(name, e => { order = id; for (const b of tabs.children) b.classList.toggle("sel", b === e.currentTarget); fill(); },
      order === id ? "sel" : "")));
  show($("h1", {}, "Dictionnaire"), box, tabs, title, list);
  fill();
}
function word(w) {
  const d = call("word", w);
  window.scrollTo(0, 0);
  show(btn("← Recherche", () => go("dict")), btn("▶ Écouter", () => say(d.say)), $("div", { class: "card html", html: d.html }));
}

const svg = (w, h, body) => $("div", { html: `<svg viewBox="0 0 ${w} ${h}" width="100%">${body}</svg>` });
const label = (x, y, t, anchor = "middle", size = 11, color = "var(--muted)") =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="${color}">${t}</text>`;

function donut(levels) {
  const colors = ["var(--bad)", "var(--warn)", "var(--accent)", "var(--good)"];
  const total = levels.reduce((n, [, v]) => n + v, 0) || 1;
  let at = 25, body = "";
  levels.forEach(([name, v], i) => {
    const part = 100 * v / total;
    body += `<circle cx="70" cy="70" r="52" fill="none" stroke="${colors[i]}" stroke-width="18" pathLength="100"
      stroke-dasharray="${part} ${100 - part}" stroke-dashoffset="${at}"/>`;
    at -= part;
    body += `<rect x="165" y="${27 + i * 24}" width="11" height="11" rx="3" fill="${colors[i]}"/>` +
      label(184, 37 + i * 24, `${name} : ${v}`, "start", 13, "var(--text)");
  });
  return svg(320, 140, body + label(70, 75, total, "middle", 22, "var(--text)"));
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
function stats() {
  const s = call("stats");
  const list = (title, rows, note) => rows.length ? card($("h2", {}, title), note && muted(note), rows.map(([w, value]) =>
    $("div", { class: "row" }, $("span", {}, w), $("span", { class: "muted fit" }, value)))) : null;
  show($("h1", {}, "Statistiques"),
    $("div", { class: "grid2" }, s.kpis.map(([name, value]) => $("div", { class: "kpi" }, $("b", {}, String(value)), $("span", { class: "muted" }, name)))),
    card($("h2", {}, "Maîtrise de tes mots"), donut(s.levels)),
    card($("h2", {}, "Réponses par jour"), columns(s.answers)),
    card($("h2", {}, "Minutes par jour"), columns(s.minutes)),
    list("Mots ratés récemment", s.missed.map(([w, bad, n]) => [w, `${bad} sur ${n}`]), "Ratés ou presque, depuis 14 jours."),
    list("Les moins agiles", s.slow.map(([w, t]) => [w, `${t} s`]), "Tu les réussis, mais lentement."));
}

let shownHistory = 30;
function history_() {
  const h = call("history", shownHistory);
  const cards = h.entries.flatMap(e => [
    e.day && $("h3", {}, e.day),
    card($("div", { class: "row" }, $("h2", {}, e.label),
      $("span", { class: "muted fit" }, [e.device, e.time].filter(Boolean).join(" · "))),
      muted(`${e.total} exercice(s) · ${e.duration} · ${e.rate} %`),
      $("div", { class: "bar" }, $("i", { style: `width:${e.rate}%` })),
      e.types.length ? $("div", { class: "chips" }, e.types.map(t => $("span", {}, t))) : null,
      e.missed.length ? $("details", {}, $("summary", {}, `À revoir (${e.missed.length})`), muted(e.missed.join(", "))) : null)]);
  show($("h1", {}, "Historique"), h.entries.length ? cards : muted("Aucune séance pour l'instant."),
    h.more && btn("Voir plus", () => { shownHistory += 30; history_(); }));
}

function settings() {
  const s = call("settings");
  const check = (key, text) => $("label", { class: "row" },
    $("input", { type: "checkbox", class: "fit", ...(s[key] ? { checked: true } : {}),
      onchange: e => call("settings", [key, e.target.checked]) }), $("span", {}, text));
  const repo = $("input", { type: "text", placeholder: "ton-nom/slovo-data", value: store("repo"), autocapitalize: "off", autocorrect: "off" });
  const token = $("input", { type: "password", placeholder: "Jeton (github_pat_…)", value: store("token") });
  const status = muted(syncText);
  const file = $("input", { type: "file" });
  file.addEventListener("change", async () => {
    if (!file.files.length) return;
    try {
      const bytes = new Uint8Array(await file.files[0].arrayBuffer());
      py.FS.mkdirTree("/tmp/import");
      py.FS.writeFile("/tmp/import/progression.db", bytes);
      const out = call("import", "/tmp/import");
      alert(`Fusion terminée : ${out.added} réponse(s) ajoutée(s).`);
      sync();
    } catch (e) { alert("Ce fichier n'est pas une progression Слово."); console.error(e); }
  });
  show($("h1", {}, "Réglages"),
    card($("h2", {}, "Synchronisation PC ↔ téléphone"), repo, token,
      btn("Enregistrer et synchroniser", async () => {
        store("repo", repo.value.trim().replace("https://github.com/", "").replace(/^\/+|\/+$/g, ""));
        store("token", token.value.trim());
        status.textContent = "Synchronisation…";
        await sync();
        status.textContent = syncText;
      }, "primary"), status),
    card($("h2", {}, "Couleurs"), $("div", { class: "swatches" }, [["bleu", "Bleuté", "#7c8cff"], ["rouge", "Rouge", "#ee7f88"], ["gris", "Gris", "#e6e6e6"], ["mauve", "Mauve", "#b98cff"], ["vert", "Forêt", "#7fd6a0"], ["orange", "Orange", "#ffa14a"], ["lagon", "Lagon ✦", "#2fd3e0"], ["neon", "Néon ✦", "#ff5fd6"]].map(([id, name, color]) => {
      const b = btn(name, () => { theme(id); settings(); }, (store("theme") || "bleu") === id ? "sel" : "");
      b.prepend($("i", { style: `background:${color}` }));
      return b;
    }))),
    card($("h2", {}, "Mots en apprentissage en même temps"), stepper(s.limit),
      muted("Moins il y en a, mieux chacun rentre.")),
    card($("h2", {}, "Clavier russe intégré"),
      btn(store("keyboard") === "1" ? "✓ Activé" : "Activer",
        () => { store("keyboard", store("keyboard") === "1" ? "0" : "1"); settings(); }, store("keyboard") === "1" ? "sel" : ""),
      muted("Pour les réponses en russe, les lettres s'affichent dans l'app : plus besoin de changer le clavier de l'iPhone.")),
    card($("h2", {}, "Préférences"), check("accents_web", "Montrer les accents toniques"),
      check("recopier", "Recopier la réponse après une erreur")),
    card($("h2", {}, "Importer une progression du PC"), muted("Sans synchronisation : choisis un fichier progression.db. Il est fusionné, rien n'est effacé."), file),
    muted("Dictionnaire : OpenRussian (CC BY-SA 4.0)."));
}

function stepper(value) {
  const shown = $("b", { class: "count" }, String(value));
  const move = d => { value = Math.min(60, Math.max(3, value + d)); shown.textContent = value; call("settings", ["limit", value]); };
  return $("div", { class: "row" }, btn("−", () => move(-1)), shown, btn("+", () => move(1)));
}

// ---------------- synchronisation ----------------
async function github(path, options = {}) {
  const r = await fetch("https://api.github.com" + path, {
    cache: "no-store", ...options,
    headers: { Authorization: "Bearer " + store("token"), Accept: "application/vnd.github.object+json" },
  });
  if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
  return r.json();
}
async function sync() {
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
    syncText = "✓ Synchronisé à " + new Date().toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    syncText = e.status === 401 ? "Jeton refusé (expiré ou mal copié)." :
      e.status === 403 || e.status === 404 ? "Dépôt introuvable ou jeton sans accès." :
      e instanceof TypeError ? "Hors ligne : ce sera synchronisé plus tard." : e.message;
  } finally {
    syncing = false;
    if (app && page === "home" && !view && !nav.hidden && main.querySelector("h1")?.textContent === "Accueil") home();
  }
}
document.addEventListener("visibilitychange", () => {
  if (!app) return;
  if (document.visibilityState === "visible") sync(); else py.FS.syncfs(false, () => {});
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
    const assets = ["engine.zip", "data/courtes.json.gz", ...WHEELS.map(n => "wheels/" + n), "data/dictionnaire.db.gz"];
    const files = Object.fromEntries(assets.map(u => [u, fetch(u)]));        // en parallèle de Python
    step("Démarrage de Python…");
    py = await loadPyodide({ indexURL: "pyodide/" });
    step("Chargement du dictionnaire…");
    const engine = await (await files["engine.zip"]).arrayBuffer();
    py.unpackArchive(engine, "zip", { extractDir: "/app" });
    for (const name of WHEELS) py.unpackArchive(await (await files["wheels/" + name]).arrayBuffer(), "zip", { extractDir: "/app" });
    await unpack(await files["data/dictionnaire.db.gz"], "/app/russe/data/dictionnaire.db");
    await unpack(await files["data/courtes.json.gz"], "/app/courtes.json");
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
      navigator.serviceWorker.register("sw.js");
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
