/* Service worker: lets the app open without signal (after one online visit).
   - our own files: network first (so updates apply as soon as there is signal), saved copy when offline
   - pinned libraries from jsdelivr: saved copy first
   - everything else (database, Google Apps Script, map tiles): not touched */
var VERSION = "survey-return-office-review-1-signage-v58-unused-users-1";
var CORE = ["route-order.js?v=shift-route-2", "team-shifts.js?v=shift-route-2", "asset-proximity.js?v=group-scale-1", "import_logic.js?v=flex-asset-intake-1", "app.js?v=shift-route-2", "survey.js?v=return-form-size-1", "pages.js?v=shift-route-2", "unassigned-assets.js?v=hm-survey-return-1", "app.js?v=proposals-workspace-1", "proposals.js?v=proposals-workspace-1", "install-action-bar.js?v=proposals-workspace-1", "form-cues.js?v=interface-review-2", "survey.js?v=interface-review-2", "proposals.js?v=interface-review-2", "factory.js?v=interface-review-2", "review.js?v=interface-review-2", "app.js?v=interface-review-1", "work-list.js?v=interface-review-1", "survey.js?v=interface-review-1", "proposals.js?v=interface-review-1", "factory.js?v=interface-review-1", "review.js?v=interface-review-1", "tracker.js?v=interface-review-1", "install-action-bar.js?v=interface-review-1", "./", "index.html", "config.js", "import_logic.js", "export_logic.js", "export_logic.js?v=34", "photos.js", "store.js", "store-save-revision.js", "photoqueue.js", "photoqueue.js?v=survey-office-review-1", "app.js", "pages.js", "pages.js?v=export-1", "workflow-excel-pilot.js?v=1",  "signs.js", "signs.js?v=group-filter-1", "survey.js", "survey.js?v=36",
  "object-export.js?v=1", "object-export-page.js?v=search-1", "proposals.js", "proposals.js?v=40", "surveyview.js", "surveyview.js?v=36", "exportproposal.js", "exportproposal.js?v=34", "factory.js", "factory.js?v=41", "tracker.js", "users.js?v=unused-users-1", "install.js", "install-save-revision.js", "install-action-bar.js", "review.js", "lists.js", "photorules.js", "hoursettings.js", "settings_logic.js", "audit.js", "cleanup.js", "pack_logic.js", "closingpack.js", "report_logic.js", "reports.js", "cover_bg.js", "stamp.js", "photostamp.js", "photoviewer.js",
  "pages.js?v=work-maps-1", "survey.js?v=work-maps-1", "proposals.js?v=plate-sizes-1", "surveyview.js?v=work-maps-1", "factory.js?v=plate-sizes-1", "tracker.js?v=work-maps-1", "install-action-bar.js?v=work-maps-1", "review.js?v=work-maps-1", "closingpack.js?v=work-maps-1",
  "manifest.webmanifest", "icon-192.png", "icon-512.png"];
var LIBS = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.39.7/dist/umd/supabase.min.js", "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js",
  "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js", "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css",
  "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js", "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
  "https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    // one by one, so a single failed file does not stop the others
    return Promise.all(CORE.map(function (u) { return new Request(u, { cache: "reload" }); }).concat(LIBS).map(function (u) { return c.add(u).catch(function () { /* ignore */ }); }));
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
