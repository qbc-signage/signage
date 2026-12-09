/* Working-hours settings, shared by the install page, Office review, reports and closing packs.
   The window (start hour to end hour, Qatar time) defines the WORK DAY: everything from the start
   hour up to the same hour the next day counts for the day the start falls on, and work outside
   the window gets a warning (never a block). Pure functions work in the browser and in Node. */
(function (root) {
  "use strict";
  var DEFAULTS = { start: 18, end: 10 };   // 6 PM - 10 AM

  function norm(v, dflt) { var n = Number(v); return (isFinite(n) && n >= 0 && n <= 23 && Math.floor(n) === n) ? n : dflt; }
  function hours(obj) { obj = obj || {}; return { start: norm(obj.start, DEFAULTS.start), end: norm(obj.end, DEFAULTS.end) }; }

  // The work day of a timestamp = Qatar calendar day of (timestamp minus the start hour).
  // Work day D runs from D at the start hour until the next day at the start hour.
  function workDay(iso, h) {
    if (!iso) return "";
    var t = Date.parse(iso); if (isNaN(t)) return String(iso).slice(0, 10);
    var start = hours(h).start;
    return new Date(t + (3 - start) * 3600 * 1000).toISOString().slice(0, 10);
  }
  // Is the Qatar time of day inside the window [start, end)? The window may cross midnight.
  function inWindow(iso, h) {
    var t = Date.parse(iso); if (isNaN(t)) return true;
    var q = new Date(t + 3 * 3600 * 1000), m = q.getUTCHours() * 60 + q.getUTCMinutes();
    var hh = hours(h), s = hh.start * 60, e = hh.end * 60;
    if (s === e) return true;
    return s < e ? (m >= s && m < e) : (m >= s || m < e);
  }
  function fmtHour(h) { h = norm(h, 0); var v = h % 12 || 12; return v + " " + (h < 12 ? "AM" : "PM"); }
  function windowText(h) { var hh = hours(h); return fmtHour(hh.start) + " - " + fmtHour(hh.end); }

  async function load(db) {
    try {
      var r = await db.from("app_settings").select("key,value").in("key", ["work_start_hour", "work_end_hour"]);
      if (r.error) return hours(null);
      var m = {}; (r.data || []).forEach(function (x) { m[x.key] = x.value; });
      return hours({ start: m.work_start_hour, end: m.work_end_hour });
    } catch (e) { return hours(null); }
  }
  async function save(db, h) {
    var hh = hours(h);
    var r = await db.from("app_settings").upsert([{ key: "work_start_hour", value: String(hh.start) }, { key: "work_end_hour", value: String(hh.end) }]);
    if (r.error) throw r.error;
    return hh;
  }

  var api = { DEFAULTS: DEFAULTS, hours: hours, workDay: workDay, inWindow: inWindow, fmtHour: fmtHour, windowText: windowText, load: load, save: save };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.SettingsLogic = api;
})(typeof window !== "undefined" ? window : globalThis);
