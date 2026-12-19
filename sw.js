/* Service worker: lets the app open without signal (after one online visit).
   - our own files: network first (so updates apply as soon as there is signal), saved copy when offline
   - pinned libraries from jsdelivr: saved copy first
   - everything else (database, Google Apps Script, map tiles): not touched */
var VERSION = "signage-improve-20261219-finder-framing-swatch";
var OCR_CACHE = "signage-reflective-ocr-v1";
var OCR_FILES = new Set(["tesseract.min.js","worker.min.js","tesseract-core-lstm.wasm.js","eng.traineddata.gz"].map(function(f){return new URL("reflective-ocr-v1/"+f,self.registration.scope).href;}));
var CORE = [
  "./",
  "reflectivity-limits.css?v=reflectivity-pass-fail-review-1",
  "reflectivity-limits.js?v=reflectivity-pass-fail-review-1",
  "reflectivity-grade.js?v=reflectivity-pass-fail-review-1",
  "reflective-test.css?v=meter-framing-20261219-1",
  "meter-screen-frame.js?v=meter-framing-20261219-1",
  "reflective-test.js?v=meter-framing-20261219-1",
  "chromaticity-ocr.js?v=meter-swatch-20261219-1",
  "chromaticity-test.js?v=signage-improve-20261219-finder-framing-swatch",
  "chromaticity-test.css?v=chromaticity-swatch-review-2",
  "index.html",
  "survey-sign-photo.css?v=finder-focus-20261219-1",
  "survey-sign-photo.js?v=finder-focus-20261219-1",
  "survey-sign-hybrid.js?v=finder-focus-20261219-1",
  "survey-sign-locate.js?v=finder-focus-20261219-1",
  "survey-photo-trial.js?v=survey-full-photo-chevron-review-1",
  "config.js?v=bilingual-38e5f15cc799-map-priority-1",
  "i18n.js?v=bilingual-38e5f15cc799-map-priority-1",
  "i18n-ar.js?v=signage-improve-20261219-finder-framing-swatch",
  "i18n-catalogue.js?v=bilingual-38e5f15cc799-map-priority-1",
  "import_logic.js?v=bilingual-38e5f15cc799-map-priority-1",
  "export_logic.js?v=bilingual-38e5f15cc799-map-priority-1",
  "pack_logic.js?v=phone-evidence-review-2",
  "settings_logic.js?v=bilingual-38e5f15cc799-map-priority-1",
  "report_logic.js?v=phone-evidence-review-2",
  "cover_bg.js?v=bilingual-38e5f15cc799-map-priority-1",
  "stamp.js?v=bilingual-38e5f15cc799-map-priority-1",
  "photos.js?v=phone-evidence-review-2",
  "photoviewer.js?v=bilingual-38e5f15cc799-map-priority-1",
  "store-save-revision.js?v=bilingual-38e5f15cc799-map-priority-1",
  "photoqueue.js?v=meter-pilot-20261219-1",
  "app.js?v=reflectivity-draft-1",
  "work-list.js?v=bilingual-38e5f15cc799-map-priority-1",
  "form-cues.js?v=bilingual-38e5f15cc799-map-priority-1",
  "pages.js?v=reflectivity-draft-1",
  "wording.js?v=bilingual-38e5f15cc799-map-priority-1",
  "route-order.js?v=bilingual-38e5f15cc799-map-priority-1",
  "team-shifts.js?v=bilingual-38e5f15cc799-map-priority-1",
  "signs.js?v=survey-closest-20261219-1",
  "survey-phone-import.js?v=reflectivity-gallery-1",
  "survey.js?v=team-form-controls-20261219-1",
  "asset-proximity.js?v=bilingual-38e5f15cc799-map-priority-1",
  "unassigned-assets.js?v=bilingual-38e5f15cc799-map-priority-1",
  "proposals.js?v=phone-evidence-review-2",
  "surveyview.js?v=phone-evidence-review-2",
  "exportproposal.js?v=phone-evidence-review-2",
  "factory.js?v=team-form-controls-20261219-1",
  "tracker.js?v=bilingual-38e5f15cc799-map-priority-1",
  "users.js?v=bilingual-38e5f15cc799-map-priority-1",
  "install-action-bar.js?v=team-form-controls-20261219-1",
  "review.js?v=meter-pilot-20261219-1",
  "lists.js?v=bilingual-38e5f15cc799-map-priority-1",
  "form-contract.js?v=team-form-controls-20261219-1",
  "form-contract-source.js?v=team-form-controls-20261219-1",
  "form-control-catalogue.js?v=team-form-controls-20261219-1",
  "form-controls-preview.js?v=team-form-controls-20261219-1",
  "form-controls-preview.css?v=team-form-controls-20261219-2",
  "photorules.js?v=team-form-controls-20261219-1",
  "photostamp.js?v=bilingual-38e5f15cc799-map-priority-1",
  "hoursettings.js?v=bilingual-38e5f15cc799-map-priority-1",
  "audit.js?v=bilingual-38e5f15cc799-map-priority-1",
  "cleanup.js?v=bilingual-38e5f15cc799-map-priority-1",
  "closingpack.js?v=phone-evidence-review-2",
  "reports.js?v=phone-evidence-review-2",
  "object-export.js?v=bilingual-38e5f15cc799-map-priority-1",
  "object-export-page.js?v=bilingual-38e5f15cc799-map-priority-1",
  "workflow-excel-pilot.js?v=bilingual-38e5f15cc799-map-priority-1",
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
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== OCR_CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (OCR_FILES.has(url.href)) {e.respondWith(caches.open(OCR_CACHE).then(function(c){return c.match(req).then(function(hit){return hit||fetch(req);});}));return;}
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
