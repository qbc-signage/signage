/* Page catalogue: which pages exist, which roles may use them, and per-user page choices. */
(function (root) {
  "use strict";
  var A = root.App;

  // roles: who may ever use the page. fixed: always on for those roles (cannot be switched off).
  var CATALOG = [
    { key: "survey", label: function (r) { return r === "survey" ? "To survey" : "Survey list (enter a survey on PC)"; }, hash: "#survey", roles: ["survey", "office", "head_manager"] },
    { key: "awaiting", label: "Awaiting proposal", hash: "#awaiting", roles: ["office", "head_manager"] },
    { key: "proposals", label: "Proposals", hash: "#proposals", roles: ["office", "head_manager"] },
    { key: "tracker", label: "CM tracker", hash: "#tracker", roles: ["office", "head_manager", "factory"] },
    { key: "factory", label: "Factory", hash: "#factory", roles: ["factory", "office", "head_manager"] },
    { key: "import_assets", label: "Import assets (Excel)", hash: "#import", roles: ["office", "head_manager"] },
    { key: "import_signs", label: "Import sign catalogue (Excel)", hash: "#importsigns", roles: ["office", "head_manager"] },
    { key: "sign_pics", label: "Sign pictures (add / change)", hash: "#signpics", roles: ["office", "head_manager"], grey: true },
    { key: "photo_test", label: "Photo test", hash: "#phototest", roles: ["office", "head_manager"], grey: true },
    { key: "users", label: "Users", hash: "#users", roles: ["office", "head_manager"], fixed: true }
  ];
  function labelOf(p, role) { return typeof p.label === "function" ? p.label(role) : p.label; }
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
        if (p.fixed && isOfficeRole(me.role)) return true;
        return !me.pages || me.pages.indexOf(k) >= 0;
      });
    },
    // menu entries for the home screen
    menu: function () {
      var me = A.getMe();
      return CATALOG.filter(function (p) { return Pages.canSee(p.key); }).map(function (p) { return { key: p.key, label: labelOf(p, me.role), hash: p.hash, grey: !!p.grey }; });
    }
  };
  A.pages = Pages;
})(window);
