/* Page catalogue: which pages exist, which roles may use them, and per-user page choices. */
(function (root) {
  "use strict";
  var A = root.App,T=root.SignageLanguage.t;

  // roles: who may ever use the page. fixed: always on for those roles (cannot be switched off).
  var CATALOG = [
    { key: "team_shift", label: "My shift and route", hash: "#team-shift", roles: ["survey", "install"], fixed: true, hidden: true },
    { key: "team_locations", label: "Team locations and priorities", hash: "#team-locations", roles: ["office", "head_manager", "factory"] },
    { key: "survey", label: function (r) { return r === "survey" ? "To survey" : "Survey list (enter a survey on PC)"; }, hash: "#survey", roles: ["survey", "office", "head_manager"] },
    { key: "awaiting", label: "Awaiting proposal", hash: "#awaiting", roles: ["office", "head_manager"] },
    { key: "proposals", label: "Proposals", hash: "#proposals", roles: ["office", "head_manager"] },
    { key: "tracker", label: "CM tracker", hash: "#tracker", roles: ["office", "head_manager", "factory"] },
    { key: "install", label: "My jobs", hash: "#install", roles: ["install"] },
    { key: "work_map", label: "All work map", hash: "#work-map", roles: ["head_manager"] },
    { key: "installation_entry", label: "Installation list (enter installation work)", hash: "#installation-entry", roles: ["head_manager"] },
    { key: "review", label: "Review installations", hash: "#review", roles: ["office", "head_manager", "factory"] },
    { key: "packs", label: "Closing packs (PDF + photos)", hash: "#packs", roles: ["office", "head_manager"] },
    { key: "reports", label: "Daily / weekly report (PowerPoint)", hash: "#reports", roles: ["office", "head_manager"] },
    { key: "factory", label: "Factory", hash: "#factory", roles: ["factory", "office", "head_manager"] },
    { key: "import_assets", label: "Import assets (Excel)", hash: "#import", roles: ["office", "head_manager"] },
    { key: "import_signs", label: "Import sign catalogue (Excel)", hash: "#importsigns", roles: ["office", "head_manager"] },
    { key: "sign_pics", label: "Sign pictures (add / change)", hash: "#signpics", roles: ["office", "head_manager"], grey: true },
    { key: "sign_admin", label: "Signs (add / edit / remove)", hash: "#signs", roles: ["office", "head_manager"], grey: true, group: "Settings" },
    { key: "lists", label: "Dropdown lists", hash: "#lists", roles: ["office", "head_manager"], grey: true, group: "Settings" },
    { key: "audit", label: "Audit log", hash: "#audit", roles: ["office", "head_manager"], grey: true },
    { key: "object_export", label: "Object backup export (Excel + photos)", hash: "#object-export", roles: ["head_manager"], grey: true },
    { key: "cleanup", label: "Photo clean-up", hash: "#cleanup", roles: ["office", "head_manager"], grey: true },
    { key: "photo_test", label: "Photo test", hash: "#phototest", roles: ["office", "head_manager"], grey: true },
    { key: "photo_rules", label: "Photo rules (types + minimum)", hash: "#photorules", roles: ["office", "head_manager"], grey: true, group: "Settings" },
    { key: "photo_stamp", label: "Photo stamp (time, place, logo)", hash: "#photostamp", roles: ["head_manager"], grey: true, group: "Settings" },
    { key: "work_hours", label: "Working hours", hash: "#hoursettings", roles: ["office", "head_manager"], grey: true, group: "Settings" },
    { key: "survey_photo_import", label: "Phone photo access", hash: "#survey-photo-import", roles: ["head_manager"], fixed: true, grey: true, group: "Settings" },
    { key: "reflectivity_limits", label: "Reflectivity limits", hash: "#reflectivity-limits", roles: ["head_manager"], fixed: true, grey: true, group: "Settings" },
    { key: "wording", label: "Wording", hash: "#wording", roles: ["head_manager"], fixed: true, grey: true, group: "Settings" },
    { key: "users", label: "Users", hash: "#users", roles: ["office", "head_manager"], fixed: true }
  ];
  // small counters on the home buttons (each returns a text like " (3 to do)" or ""; failures are ignored)
  function head(table, apply) { var q = A.db.from(table).select("*", { count: "exact", head: true }); return Promise.resolve(apply(q)).then(function (r) { return r && !r.error ? r.count : null; }); }
  var COUNTS = {
    survey: function () { return head("assets", function (q) { return q.eq("stage", "registered").not("team", "is", null); }).then(function (n) { return n ? T(" ({1} to survey)",n) : ""; }); },
    awaiting: function () { return head("awaiting_list", function (q) { return q; }).then(function (n) { return n ? " (" + n + ")" : ""; }); },
    proposals: function () { return head("proposals", function (q) { return q.eq("status", "submitted"); }).then(function (n) { return n ? T(" ({1} to approve)",n) : ""; }); },
    factory: function () { return head("proposals", function (q) { return q.eq("stage", "ready_for_factory"); }).then(function (n) { return n ? T(" ({1} ready)",n) : ""; }); },
    install: function () { return Promise.all([head("install_jobs", function (q) { return q.in("status", ["not_started", "in_progress"]); }), head("install_jobs", function (q) { return q.eq("status", "in_progress").not("return_reason", "is", null); })]).then(function (v) { return v[0] ? (v[1]?T(" ({1} to do, {2} returned)",v[0],v[1]):T(" ({1} to do)",v[0])) : ""; }); },
    review: function () { return head("install_jobs", function (q) { return q.eq("status", "pending_review"); }).then(function (n) { return n ? T(" ({1} to review)",n) : ""; }); }
  };
  function labelOf(p, role) { return root.SignageLanguage.t(typeof p.label === "function" ? p.label(role) : p.label); }
  function isOfficeRole(role) { return role === "office" || role === "head_manager"; }

  var Pages = {
    catalog: CATALOG,
    labelOf: labelOf,
    // pages a ROLE can ever use (the choices offered on the Users page); the Users page itself is not a choice
    forRole: function (role) { return CATALOG.filter(function (p) { return !p.fixed && p.roles.indexOf(role) >= 0; }); },
    // can the signed-in person open this page? (key may be a list: any of them)
    canSee: function (key) {
      var me = A.getMe(); if (!me) return false;
      var keys = [].concat(key);
      return keys.some(function (k) {
        var p = CATALOG.filter(function (x) { return x.key === k; })[0];
        if (!p || p.roles.indexOf(me.role) < 0) return false;
        if (k === "reflectivity_limits") return A.canEditReflectivityLimits();
        if (k === "team_shift") return !me.pages || me.pages.indexOf(me.role) >= 0;
        if (p.fixed && isOfficeRole(me.role)) return true;
        if(k==="review" && me.role==="factory" && me.pages?.includes("factory"))return true;
        return !me.pages || me.pages.indexOf(k) >= 0;
      });
    },
    // menu entries for the home screen
    menu: function () {
      var me = A.getMe();
      return CATALOG.filter(function (p) { return !p.hidden && Pages.canSee(p.key); }).map(function (p) { return { key: p.key, label: labelOf(p, me.role), hash: p.hash, grey: !!p.grey, group: p.group || null, count: COUNTS[p.key] || null }; });
    }
  };
  A.pages = Pages;
})(window);
