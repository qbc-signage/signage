/* Service worker: lets the app open without signal (after one online visit).
   - our own files: network first (so updates apply as soon as there is signal), saved copy when offline
   - pinned libraries from jsdelivr: saved copy first
   - everything else (database, Google Apps Script, map tiles): not touched */
var VERSION = "signage-ui-bilingual-38e5f15cc799";
var CORE = [
  "./",
  "index.html",
  "config.js?v=bilingual-38e5f15cc799",
  "i18n.js?v=bilingual-38e5f15cc799",
  "i18n-ar.js?v=bilingual-38e5f15cc799",
  "i18n-catalogue.js?v=bilingual-38e5f15cc799",
  "import_logic.js?v=bilingual-38e5f15cc799",
  "export_logic.js?v=bilingual-38e5f15cc799",
  "pack_logic.js?v=bilingual-38e5f15cc799",
  "settings_logic.js?v=bilingual-38e5f15cc799",
  "report_logic.js?v=bilingual-38e5f15cc799",
  "cover_bg.js?v=bilingual-38e5f15cc799",
  "stamp.js?v=bilingual-38e5f15cc799",
  "photos.js?v=bilingual-38e5f15cc799",
  "photoviewer.js?v=bilingual-38e5f15cc799",
  "store-save-revision.js?v=bilingual-38e5f15cc799",
  "photoqueue.js?v=bilingual-38e5f15cc799",
  "app.js?v=bilingual-38e5f15cc799",
  "work-list.js?v=bilingual-38e5f15cc799",
  "form-cues.js?v=bilingual-38e5f15cc799",
  "pages.js?v=bilingual-38e5f15cc799",
  "wording.js?v=bilingual-38e5f15cc799",
  "route-order.js?v=bilingual-38e5f15cc799",
  "team-shifts.js?v=bilingual-38e5f15cc799",
  "signs.js?v=bilingual-38e5f15cc799",
  "survey.js?v=bilingual-38e5f15cc799",
  "asset-proximity.js?v=bilingual-38e5f15cc799",
  "unassigned-assets.js?v=bilingual-38e5f15cc799",
  "proposals.js?v=bilingual-38e5f15cc799",
  "surveyview.js?v=bilingual-38e5f15cc799",
  "exportproposal.js?v=bilingual-38e5f15cc799",
  "factory.js?v=bilingual-38e5f15cc799",
  "tracker.js?v=bilingual-38e5f15cc799",
  "users.js?v=bilingual-38e5f15cc799",
  "install-action-bar.js?v=bilingual-38e5f15cc799",
  "review.js?v=bilingual-38e5f15cc799",
  "lists.js?v=bilingual-38e5f15cc799",
  "photorules.js?v=bilingual-38e5f15cc799",
  "photostamp.js?v=bilingual-38e5f15cc799",
  "hoursettings.js?v=bilingual-38e5f15cc799",
  "audit.js?v=bilingual-38e5f15cc799",
  "cleanup.js?v=bilingual-38e5f15cc799",
  "closingpack.js?v=bilingual-38e5f15cc799",
  "reports.js?v=bilingual-38e5f15cc799",
  "object-export.js?v=bilingual-38e5f15cc799",
  "object-export-page.js?v=bilingual-38e5f15cc799",
  "workflow-excel-pilot.js?v=bilingual-38e5f15cc799",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png"
];
var LIBS = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.39.7/dist/umd/supabase.min.js", "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js", "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
  "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js", "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
  "https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    var requests=CORE.map(function(u){return new Request(u,{cache:"reload"});});
    return Promise.all(requests.map(function(u){return c.add(u);})).then(function(){
      return Promise.all(LIBS.map(function(u){return caches.match(u).then(function(old){return old?c.put(u,old):c.add(u);});}));
    });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(req).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) { return hit || (req.mode === "navigate" ? caches.match("index.html") : undefined); });
    }));
    return;
  }
  if (url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) { if (res && res.ok) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(req, copy); }); } return res; });
    }));
  }
});
