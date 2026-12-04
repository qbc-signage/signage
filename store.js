/* Tiny IndexedDB helper: key/value cache + the photo outbox. */
(function (root) {
  "use strict";
  var dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      var r = indexedDB.open("signage", 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
        if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "id" });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return dbp;
  }
  function run(store, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(store, mode), req = fn(t.objectStore(store));
        t.oncomplete = function () { res(req ? req.result : undefined); };
        t.onerror = t.onabort = function () { rej(t.error); };
      });
    });
  }
  root.Store = {
    kvGet: function (k) { return run("kv", "readonly", function (s) { return s.get(k); }); },
    kvSet: function (k, v) { return run("kv", "readwrite", function (s) { return s.put(v, k); }); },
    kvDel: function (k) { return run("kv", "readwrite", function (s) { return s.delete(k); }); },
    obAll: function () { return run("outbox", "readonly", function (s) { return s.getAll(); }); },
    obPut: function (item) { return run("outbox", "readwrite", function (s) { return s.put(item); }); },
    obDel: function (id) { return run("outbox", "readwrite", function (s) { return s.delete(id); }); }
  };
})(typeof window !== "undefined" ? window : globalThis);
