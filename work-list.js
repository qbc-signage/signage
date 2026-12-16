/* Shared work-list layout. Each page still owns filtering, selection, and actions. */
(function (A) {
  "use strict";
  var h = A.h,T=window.SignageLanguage.t;
  function control(text, el, css) {
    return h("label", { class: css || "wl-field" }, h("span", { text: T(text) }), el);
  }
  A.workList = function (o) {
    var panel = h("section", { class: "wl", "aria-label": window.SignageLanguage.t("Find work") });
    var bar = h("div", { class: "wl-bar" });
    var fields = h("div", { class: "wl-fields" });
    fields.appendChild(control(o.searchLabel || "Search", o.search, "wl-field wl-search"));
    (o.filters || []).forEach(function (f) { fields.appendChild(control(f[0], f[1])); });
    bar.appendChild(fields);
    if (o.controls) o.controls.forEach(function (c) { bar.appendChild(c); });
    var meta = h("div", { class: "wl-meta" });
    var caption = h("p", { class: "wl-count", role: "status" });
    meta.appendChild(caption);
    if (o.trailing) meta.appendChild(o.trailing);
    bar.appendChild(meta); panel.appendChild(bar);
    var drawer, body, start, opened, draw, latest;
    if (o.map) {
      var title = h("span", { class: "wl-map-title", text: T(o.mapLabel || "Map") });
      drawer = h("details", { class: "wl-map" }, h("summary", null, title,
        h("span", { class: "wl-map-hint wl-closed", text: window.SignageLanguage.t("Show map") }),
        h("span", { class: "wl-map-hint wl-open", text: window.SignageLanguage.t("Hide map") })));
      body = h("div", { class: "wl-map-body" }); drawer.appendChild(body); panel.appendChild(drawer);
      start = function () {
        if (!drawer.open || !drawer.isConnected) return;
        if (!opened) { opened = true; draw = o.map(body); }
        if (draw && latest !== undefined) draw(latest);
      };
      drawer.open = o.desktopMap !== false && matchMedia("(min-width: 850px)").matches;
      drawer.addEventListener("toggle", start);
    }
    o.list.classList.add("wl-results"); panel.appendChild(o.list);
    A.view.appendChild(panel);
    if (start) start();
    return {
      count: function (n, total, singular, plural) {
        var label = T(total === 1 ? singular : plural);
        var text = n === total ? T("{1} {2}",total,label) : T("{1} of {2} {3}",n,total,label);
        if (caption.textContent !== text) caption.textContent = text;
      },
      map: function (rows) { latest = rows; if (drawer && drawer.open && draw) draw(rows); },
      openMap: function () { if (drawer) { drawer.open = true; start(); } }
    };
  };
})(window.App);
