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
  function kvChange(k, fn) {
    return open().then(function (d) { return new Promise(function (res, rej) {
      var tx=d.transaction('kv','readwrite'), st=tx.objectStore('kv'), g=st.get(k), value, failure;
      g.onsuccess=function(){try{value=fn(g.result);if(value===undefined)st.delete(k);else st.put(value,k);}catch(e){failure=e;tx.abort();}};
      tx.oncomplete=function(){res(value);};tx.onabort=tx.onerror=function(){rej(failure||tx.error);};
    }); });
  }
  root.Store = {
    kvChange: kvChange,
    kvGet: function (k) { return run("kv", "readonly", function (s) { return s.get(k); }); },
    kvSet: function (k, v) { return run("kv", "readwrite", function (s) { return s.put(v, k); }); },
    kvDel: function (k) { return run("kv", "readwrite", function (s) { return s.delete(k); }); },
    obAll: function () { return run("outbox", "readonly", function (s) { return s.getAll(); }); },
    obPut: function (item) { return run("outbox", "readwrite", function (s) { return s.put(item); }); },
    obDel: function (id) { return run("outbox", "readwrite", function (s) { return s.delete(id); }); }
  };
})(typeof window !== "undefined" ? window : globalThis);
