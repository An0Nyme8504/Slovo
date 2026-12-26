// Garde toute l'application dans le téléphone pour qu'elle marche hors ligne.
const CACHE = "slovo-cc03f89a94";
const FILES = ["./", "app.js", "data/courtes.json.gz", "data/dictionnaire.db.gz", "engine.zip", "icon.png", "index.html", "manifest.webmanifest", "pyodide/pyodide-lock.json", "pyodide/pyodide.asm.mjs", "pyodide/pyodide.asm.wasm", "pyodide/pyodide.js", "pyodide/python_stdlib.zip", "style.css", "wheels/dawg2_python-0.9.0-py3-none-any.whl", "wheels/pymorphy3-2.0.6-py3-none-any.whl", "wheels/pymorphy3_dicts_ru-2.4.417150.4580142-py2.py3-none-any.whl"];
self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "no-cache" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (new URL(e.request.url).origin !== location.origin) return;          // GitHub : toujours le réseau
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
