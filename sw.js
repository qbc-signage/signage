/* Service worker: lets the app open without signal (after one online visit).
   - our own files: network first (so updates apply as soon as there is signal), saved copy when offline
   - pinned libraries from jsdelivr: saved copy first
   - everything else (database, Google Apps Script, map tiles): not touched */
var VERSION = "signage-ui-bilingual-38e5f15cc799-install-factory-review-2";
var CORE = [
  "./",
  "index.html",
  "config.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "i18n.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "i18n-ar.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "i18n-catalogue.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "import_logic.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "export_logic.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "pack_logic.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "settings_logic.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "report_logic.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "cover_bg.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "stamp.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "photos.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "photoviewer.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "store-save-revision.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "photoqueue.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "app.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "work-list.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "form-cues.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "pages.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "wording.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "route-order.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "team-shifts.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "signs.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "survey.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "asset-proximity.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "unassigned-assets.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "proposals.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "surveyview.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "exportproposal.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "factory.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "tracker.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "users.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "install-action-bar.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "review.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "lists.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "photorules.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "photostamp.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "hoursettings.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "audit.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "cleanup.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "closingpack.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "reports.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "object-export.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "object-export-page.js?v=bilingual-38e5f15cc799-install-factory-review-2",
  "workflow-excel-pilot.js?v=bilingual-38e5f15cc799-install-factory-review-2",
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
