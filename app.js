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
function say(word) {
  if (!window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(word);
  u.lang = "ru-RU"; u.rate = .9;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

// ---------------- pages ----------------
function go(name) {
  page = name;
  for (const b of nav.children) b.classList.toggle("on", b.dataset.page === name);
  window.scrollTo(0, 0);
  ({ home, grammar, dict, stats, settings })[name]();
}
nav.addEventListener("click", e => { const b = e.target.closest("button"); if (b) go(b.dataset.page); });

function home() {
  const h = call("home");
  const next = !h.done ? "daily" : h.due ? "review" : "group";
  const step = (title, text, kind, label) => card($("h2", {}, title), muted(text),
    label && btn(label, () => start(kind), next === kind ? "primary" : ""));
  show(
    $("h1", {}, "Accueil"),
    muted([offlineReady ? "✓ Disponible hors ligne" : "Copie hors ligne en préparation : garde l'app ouverte…",
      syncText].filter(Boolean).join("\n")),
    step("1.  Leçon du jour", h.done ? `✓ Faite pour aujourd'hui. Série : ${h.streak} jour(s).`
      : `Thème : ${h.theme}. ` + (h.streak ? `Garde ta série de ${h.streak} jour(s).` : "Commence ta série."),
      "daily", h.done ? "" : "Faire la leçon du jour"),
    step("2.  Révision", h.due ? `${h.due} mot(s) ou phrase(s) à revoir, par paquets de 20.` : "✓ Rien à revoir pour le moment.",
      "review", h.due ? `Réviser ${h.pack}` : ""),
    step("3.  Nouveaux mots", "Voir, reconnaître, reconstruire, puis écrire.", "group", "Apprendre 5 mots"),
    card($("h2", {}, "Aller plus loin"),
      btn("Continuer le parcours (sans fin)", () => start("path")),
      h.has_done && btn("Vérifier tous mes mots", () => start("review_all")),
      btn("Test de placement", () => start("placement")),
      muted(`En apprentissage : ${h.active} · à confirmer : ${h.learned} · acquis : ${h.solid}`)));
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

  const { head, form, input, tail } = shell();
  if (v.typed) {
    // Le même champ reste en place d'une question à l'autre : le clavier ne se referme pas.
    if (!(v.answered && !v.copying) && !(!v.answered && v.fb)) input.value = "";
    input.lang = v.lang;
    input.placeholder = v.copying ? "Recopie la bonne réponse" : v.lang === "ru" ? "En russe…" : "En anglais…";
  }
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
  if (!v.answered || v.copying) focusAnswer();
}
function focusAnswer() {
  const el = document.getElementById("answer");
  if (el && el.parentNode.style.display !== "none") el.focus({ preventScroll: true });
}
let parts = null;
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
    card($("p", { class: "prompt" }, `${v.rate} % de réussite`),
      muted(`${v.points} point(s) sur ${v.total} · ${v.minutes} min ${v.seconds} s`)),
    v.missed.length ? card($("h2", {}, "À revoir"), $("p", { class: "pre" }, v.missed.join("\n"))) : null,
    $("div", { class: "row" }, btn("Accueil", () => go("home"), "primary"), btn("Recommencer", () => start(v.kind))));
  view = null;
  sync();
}

function grammar() {
  const g = call("grammar");
  show($("h1", {}, "Grammaire"),
    g.weak.length ? card($("h2", {}, "Points faibles"), muted(g.weak.join("\n")),
      btn("Travailler mes points faibles", () => start("grammar:"), "primary")) : null,
    g.lessons.map((l, i) => $("button", { class: "item" + (l.next ? " sel" : ""), onclick: () => lesson(l.id) },
      $("b", {}, `${i + 1}. ${l.title}${l.best >= .8 ? "  ✓" : ""}`),
      $("div", { class: "muted" }, l.short + (l.best == null ? "" : ` · ${Math.round(100 * l.best)} %`)))));
}
function lesson(id) {
  const l = call("lesson", id);
  window.scrollTo(0, 0);
  show(btn("← Leçons", () => go("grammar")), $("h1", {}, l.title), $("div", { class: "card html scroll", html: l.html }),
    btn("Faire les exercices", () => start("grammar:" + id), "primary"));
}

function dict() {
  const list = $("div", { class: "col" });
  let timer;
  const fill = () => {
    const found = call("search", query);
    list.replaceChildren(...(query ? [] : [muted("Tes mots, les plus fragiles d'abord.")]),
      ...found.map(w => $("button", { class: "item", onclick: () => word(w.word) },
        $("b", {}, w.text), $("span", { class: "muted" }, `   ${w.tail}${w.mastery == null ? "" : ` · ${w.mastery} %`}`))));
    if (query && !found.length) list.append(muted("Aucun mot trouvé."));
  };
  const box = $("input", { type: "search", placeholder: "Russe, latin (obuv) ou anglais", value: query,
    autocorrect: "off", autocapitalize: "off", spellcheck: "false" });
  box.addEventListener("input", () => { query = box.value; clearTimeout(timer); timer = setTimeout(fill, 250); });
  show($("h1", {}, "Dictionnaire"), box, list);
  fill();
}
function word(w) {
  const d = call("word", w);
  window.scrollTo(0, 0);
  show(btn("← Recherche", () => go("dict")), btn("▶ Écouter", () => say(d.say)), $("div", { class: "card html", html: d.html }));
}

function stats() {
  const s = call("stats");
  show($("h1", {}, "Statistiques"),
    $("div", { class: "grid3" }, s.kpis.map(([name, value]) => $("div", { class: "kpi" }, $("b", {}, String(value)), $("span", { class: "muted" }, name)))),
    s.charts.filter(c => c[1].length).map(([title, rows]) => card($("h2", {}, title), rows.map(([label, ratio, text]) =>
      $("div", { class: "hbar" }, $("span", {}, label), $("div", { class: "bar" }, $("i", { style: `width:${100 * ratio}%` })), $("span", {}, text))))),
    s.lists.filter(l => l[1].length).map(([title, rows]) => card($("h2", {}, title), $("p", { class: "pre" }, rows.join("\n")))));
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
    card($("h2", {}, "Préférences"), check("accents", "Montrer les accents toniques"),
      check("recopier", "Recopier la réponse après une erreur"), check("decortiquer", "Décortiquer les phrases")),
    card($("h2", {}, "Importer une progression du PC"), muted("Sans synchronisation : choisis un fichier progression.db. Il est fusionné, rien n'est effacé."), file),
    muted("Dictionnaire : OpenRussian (CC BY-SA 4.0). Phrases : Tatoeba (CC BY 2.0 FR)."));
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
    const assets = ["engine.zip", ...WHEELS.map(n => "wheels/" + n), "data/dictionnaire.db.gz", "data/index.db.gz"];
    const files = Object.fromEntries(assets.map(u => [u, fetch(u)]));        // en parallèle de Python
    step("Démarrage de Python…");
    py = await loadPyodide({ indexURL: "pyodide/" });
    step("Chargement du dictionnaire…");
    const engine = await (await files["engine.zip"]).arrayBuffer();
    py.unpackArchive(engine, "zip", { extractDir: "/app" });
    for (const name of WHEELS) py.unpackArchive(await (await files["wheels/" + name]).arrayBuffer(), "zip", { extractDir: "/app" });
    await unpack(await files["data/dictionnaire.db.gz"], "/app/russe/data/dictionnaire.db");
    await unpack(await files["data/index.db.gz"], "/app/index.db");
    py.FS.mkdirTree("/data");
    py.FS.mount(py.FS.filesystems.IDBFS, {}, "/data");
    await new Promise((ok, ko) => py.FS.syncfs(true, e => e ? ko(e) : ok()));
    step("Préparation de tes mots…");
    await new Promise(r => setTimeout(r, 30));
    app = py.runPython(`import sys; sys.path.insert(0, "/app")\nfrom session import App\nApp("/data", "/app/index.db")`);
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
