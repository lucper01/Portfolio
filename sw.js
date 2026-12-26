/* Offline support for the official portfolio only. */
"use strict";
const PREFIX = "portfolio-lucper01-offline-";
const CACHE = PREFIX + "20261226-2";
const ROOT = new URL("./", self.registration.scope);
const absolute = path => new URL(path, ROOT).href;
const INDEX = absolute("index.html");
const ASSETS = [
  "assets/CV_PerroquinLuc_en.pdf",
  "assets/CV_PerroquinLuc_fr.pdf",
  "assets/arnaud.jpg",
  "assets/favicon.ico",
  "assets/favicon.png",
  "assets/photo-profil.jpg",
  "assets/photo-profil.png",
  "assets/renaud.jpg",
  "assets/research-visuals/biopac-detail.webp",
  "assets/research-visuals/biopac.webp",
  "assets/research-visuals/cabine-eeg-detail.webp",
  "assets/research-visuals/cabine-eeg.webp",
  "assets/research-visuals/nuit-chercheurs-detail.webp",
  "assets/research-visuals/nuit-chercheurs.webp",
  "assets/research-visuals/respiration-detail.webp",
  "assets/research-visuals/respiration.webp",
  "assets/research-visuals/sniff-0-detail.webp",
  "assets/research-visuals/sniff-0.webp",
  "assets/research-visuals/spir-0-detail.webp",
  "assets/research-visuals/spir-0.webp",
  "assets/videos/lab-inventory.en.vtt",
  "assets/videos/lab-inventory.fr.vtt",
  "assets/videos/lab-inventory.jpg",
  "assets/videos/lab-inventory.mp4",
  "assets/videos/neurocanvas.en.vtt",
  "assets/videos/neurocanvas.fr.vtt",
  "assets/videos/neurocanvas.jpg",
  "assets/videos/neurocanvas.mp4",
  "assets/videos/phd-commons.en.vtt",
  "assets/videos/phd-commons.fr.vtt",
  "assets/videos/phd-commons.jpg",
  "assets/videos/phd-commons.mp4",
  "assets/videos/senseatlas.en.vtt",
  "assets/videos/senseatlas.fr.vtt",
  "assets/videos/senseatlas.jpg",
  "assets/videos/senseatlas.mp4",
  "favicon.ico",
  "assets/portfolio-refinements.css",
  "assets/portfolio-refinements.js",
  "assets/pdfjs/pdf.min.mjs",
  "assets/pdfjs/pdf.worker.min.mjs",
  "assets/pdfjs/LICENSE"
];
const STATIC = new Set(ASSETS.map(absolute));
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([INDEX,...STATIC].map(url => new Request(url,{cache:"reload"})));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
function offline() { return new Response("Offline",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}}); }
async function fullAsset(request,key) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.status === 200) await cache.put(key,response.clone());
    return response;
  } catch {
    return await cache.match(key) || offline();
  }
}
async function headAsset(request,key) {
  const cache = await caches.open(CACHE);
  try {
    // Cache the body when a newly available recruitment document is discovered.
    const response = await fetch(request);
    if (response.ok && !(await cache.match(key))) {
      try {
        const body = await fetch(key);
        if (body.ok && body.status === 200) await cache.put(key,body);
      } catch {}
    }
    return response;
  } catch {
    const saved = await cache.match(key);
    return saved ? new Response(null,{status:200,headers:saved.headers}) : offline();
  }
}
async function rangeAsset(request,key) {
  const saved = await (await caches.open(CACHE)).match(key);
  if (!saved) { try { return await fetch(request); } catch { return offline(); } }
  const bytes = await saved.arrayBuffer(), total = bytes.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") || "");
  if (!match || (!match[1] && !match[2])) return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+total}});
  const start = match[1] ? Number(match[1]) : Math.max(0,total-Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]),total-1) : total-1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= total || start > end) return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+total}});
  const headers = new Headers(saved.headers);
  headers.delete("Content-Encoding");
  headers.set("Content-Range","bytes "+start+"-"+end+"/"+total);
  headers.set("Content-Length",String(end-start+1));
  headers.set("Accept-Ranges","bytes");
  return new Response(bytes.slice(start,end+1),{status:206,headers});
}
async function page(request) {
  const cache = await caches.open(CACHE);
  // A slow connection must not indefinitely block the saved portfolio.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),4000);
  try {
    const response = await fetch(request,{signal:controller.signal});
    if (response.ok && response.status === 200) {
      // Only replace the coherent offline snapshot when the service worker updates.
      return response;
    }
    return response.status >= 500 ? await cache.match(INDEX) || response : response;
  } catch { return await cache.match(INDEX) || offline(); }
  finally { clearTimeout(timer); }
}
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  const path = url.pathname.slice(ROOT.pathname.length);
  if (request.method === "GET" && request.mode === "navigate" && (path === "" || path === "index.html")) {
    event.respondWith(page(request)); return;
  }
  url.search = ""; url.hash = "";
  const key = url.href;
  const documentAsset = path.startsWith("assets/participer/") && /\.(pdf|png|jpe?g|webp)$/i.test(path);
  if (!STATIC.has(key) && !documentAsset) return;
  if (request.method === "HEAD") { event.respondWith(headAsset(request,key)); return; }
  if (request.method !== "GET") return;
  if (request.headers.has("Range")) { event.respondWith(rangeAsset(request,key)); return; }
  event.respondWith(fullAsset(request,key));
});
