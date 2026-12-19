"use strict";
(function () {
  var CFG = window.APP_CONFIG;
  var db = supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  var view = document.getElementById("view");
  var T=window.SignageLanguage.t;
  var reflectivityManager = false;
  var ME = null; // { email, name, role, team }

  // ---------- small helpers (text only, never innerHTML) ----------
  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k === "class") e.className = attrs[k];
      else if (k.slice(0, 2) === "on") e[k] = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.appendChild(arguments[i]);
    return e;
  }
  function clear() { view.replaceChildren(); }
  function row(label, value) { return h("div", { class: "row" }, h("span", { text: T(label) }), h("b", { text: value, dir:"auto" })); }
  function btn(text, onclick, cls) { return h("button", { text: text, onclick: onclick, class: cls || "" }); }
  function isOffice() { return ME && (ME.role === "office" || ME.role === "head_manager"); }
  function csvCell(v) { var s = String(v == null ? "" : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; }

  window.App = { db: db, h: h, clear: clear, row: row, btn: btn, view: view, routes: [],
    canEditReflectivityLimits: function () { return ME?.role==="head_manager" && reflectivityManager; },
    getMe: function () { return ME; }, isOffice: isOffice, backBtn: function () { return backBtn(); } };

  async function signOut() { await db.auth.signOut(); location.hash = ""; location.reload(); }

  // ---------- login ----------
  function showLogin() {
    clear();
    view.appendChild(h("p", { text: window.SignageLanguage.t("Sign in with your Google account.") }));
    view.appendChild(btn(window.SignageLanguage.t("Sign in with Google"), function () {
      db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    }));
  }

  // ---------- photo outbox status (home screen) ----------
  var unsubOutbox = null;
  function watchOutbox(box) {
    if (unsubOutbox) unsubOutbox();
    async function draw() {
      var items = await PhotoQueue.all();
      box.replaceChildren();
      if (!items.length) { box.style.display = "none"; return; }
      box.style.display = "";
      box.appendChild(h("b", { text: window.SignageLanguage.t("Photos waiting to upload: {1}",(items.length)) }));
      items.filter(function (it) { return it.status === "stuck"; }).forEach(function (it) {
        box.appendChild(h("div", { class: "note bad", text: it.meta.category + " (" + (it.meta.objectid || "") + "): " + it.lastError }));
        box.appendChild(btn(window.SignageLanguage.t("Retry"), function () { PhotoQueue.retry(it.id); }, "small"));
        box.appendChild(btn(window.SignageLanguage.t("Delete this photo"), function () { if (confirm(window.SignageLanguage.t("Delete this photo from the phone?"))) PhotoQueue.discard(it.id); }, "small grey"));
      });
    }
    unsubOutbox = PhotoQueue.onChange(draw);
    draw();
  }

  var chosenHomeTab=Object.create(null);
  function homeTabIcon(key){
    var paths={daily:'M3 4h7v7H3z M14 4h7v7h-7z M3 15h7v6H3z M14 15h7v6h-7z',teams:'M12 22s6-5.7 6-12a6 6 0 1 0-12 0c0 6.3 6 12 6 12z M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',reports:'M4 20h16 M5 17v-5 M12 17V8 M19 17V4',more:'M5 12h.1 M12 12h.1 M19 12h.1'};
    var svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    var p=document.createElementNS('http://www.w3.org/2000/svg','path');p.setAttribute('d',paths[key]);p.setAttribute('stroke-width',key==='more'?'3':'1.7');svg.appendChild(p);return svg;
  }
  function mountManagerTabs(dash,sections,me,footer){
    var groups=[['daily',T('Daily')],['teams',T('Teams')],['reports',T('Reports')],['more',T('More')]];
    var allowed=groups.filter(function(g){return g[0]==='more'||sections.some(function(s){return s.tab===g[0];});});
    var nav=h('div',{class:'home-tabbar',role:'tablist','aria-label':T('Home sections')});
    var panels={},buttons={},account=me.email||'';
    allowed.forEach(function(g){
      var k=g[0];var pane=h('div',{id:'home-panel-'+k,role:'tabpanel','aria-labelledby':'home-tab-'+k,class:'home-panel',tabindex:'0'});
      sections.filter(function(s){return s.tab===k;}).forEach(function(s){pane.appendChild(s.element);});
      if(k==='more')pane.appendChild(footer);
      panels[k]=pane;dash.appendChild(pane);
      var b=h('button',{type:'button',class:'home-tab',role:'tab',id:'home-tab-'+k,'aria-controls':'home-panel-'+k},homeTabIcon(k),h('span',{text:g[1]}));
      b.addEventListener('click',function(){choose(k,false);});
      b.addEventListener('keydown',function(e){
        var i=allowed.findIndex(function(x){return x[0]===k;}),rtl=document.documentElement.dir==='rtl';
        if(e.key==='ArrowLeft')i+=rtl?1:-1;else if(e.key==='ArrowRight')i+=rtl?-1:1;else if(e.key==='Home')i=0;else if(e.key==='End')i=allowed.length-1;else return;
        e.preventDefault();choose(allowed[(i+allowed.length)%allowed.length][0],true);
      });
      buttons[k]=b;nav.appendChild(b);
    });
    function choose(k,focus,initial){
      if(!panels[k])return;
      chosenHomeTab[account]=k;
      allowed.forEach(function(g){var active=g[0]===k;panels[g[0]].hidden=!active;buttons[g[0]].tabIndex=active?0:-1;buttons[g[0]].setAttribute('aria-selected',String(active));});
      if(!initial)window.scrollTo(0,0);
      if(focus)buttons[k].focus({preventScroll:true});
    }
    dash.classList.add('home-with-tabs');dash.appendChild(nav);
    choose(panels[chosenHomeTab[account]]?chosenHomeTab[account]:allowed[0][0],false,true);
  }

  // ---------- home ----------
  function showHome() {
    window.SignageLanguage.restoreHome();
    clear();
    var me=ME, roleNames={head_manager:"Head Manager",office:"Office",survey:"Survey",install:"Installer",factory:"Factory"};
    var dash=h("div",{class:"home-dashboard"});view.appendChild(dash);
    var connection=h("span",{class:"home-connection",role:"status"});
    function connected(){if(!dash.isConnected){window.removeEventListener("online",connected);window.removeEventListener("offline",connected);return;}var on=navigator.onLine!==false;connection.textContent=on?window.SignageLanguage.t("Online"):window.SignageLanguage.t("Offline");connection.dataset.online=String(on);}
    window.addEventListener("online",connected);window.addEventListener("offline",connected);connected();
    var identity=h("div",{class:"home-identity"},h("div",null,h("h2",{text:window.SignageLanguage.t("Home")}),h("p",{text:[me.name,T(roleNames[me.role]||me.role),me.team?"\u2066"+me.team+"\u2069":""].filter(Boolean).join(" · ")})),connection);
    dash.appendChild(identity);
    var outbox=h("div",{class:"card2 home-outbox",style:"display:none"});dash.appendChild(outbox);watchOutbox(outbox);
    var teamHome=window.App.teamShifts?.mountHome(dash,outbox);
    var items=window.App.pages.menu();
    if(teamHome)items=items.filter(it=>it.key!==me.role);
    // Combine the destinations in the UI, not the two independent user grants.
    var awaiting=items.find(it=>it.key==="awaiting"), proposal=items.find(it=>it.key==="proposals");
    if (awaiting && proposal) items=items.filter(it=>it.key!=="awaiting");
    else if (awaiting) items=items.map(it=>it===awaiting?Object.assign({},it,{label:"Proposals"}):it);
    var sections=me.role==="factory"?[
      {title:T("Production work"),keys:["factory","review","tracker"],tab:"daily"},
      {title:T("Teams and locations"),keys:["team_locations"],tab:"teams"},
      {title:T("Other tools"),rest:true,fold:true,tab:"more"}
    ]:[
      {title:T("Daily work"),keys:["survey","awaiting","proposals","factory","install","installation_entry","review"],tab:"daily"},
      {title:T("Teams and locations"),keys:["team_locations","tracker","work_map"],tab:"teams"},
      {title:T("Reports and closeout"),keys:["reports","packs","object_export"],tab:"reports"},
      {title:T("Catalogue and imports"),keys:["import_assets","import_signs","workflow_import","sign_pics","sign_admin","lists"],fold:true,tab:"more"},
      {title:T("Administration"),keys:["users","audit","cleanup","photo_rules","photo_stamp","survey_photo_import","reflectivity_limits","work_hours","photo_test","wording"],fold:true,tab:"more"},
      {title:T("Other tools"),rest:true,fold:true,tab:"more"}
    ];
    var summaries={survey:T("Open surveys and record what you find"),awaiting:T("Surveyed objects waiting for a proposal"),proposals:awaiting?T("Start drafts, edit proposals and record decisions"):T("Edit proposals and record decisions"),factory:T("Production records and handovers"),install:T("Assigned jobs, photos and drafts"),installation_entry:T("Enter installation work and send it for review"),review:T("Check submitted and returned installations"),tracker:T("Look up a CM and follow its progress"),work_map:T("See work locations by stage"),packs:T("Download completed job PDFs and photos"),reports:T("Build daily and weekly reports"),team_locations:T("See team locations and choose a team route")};
    var names={survey:me.role==="survey"?T("To survey"):T("Survey list"),installation_entry:T("Installation list"),packs:T("Closing packs"),reports:T("Daily / weekly reports"),team_locations:T("Teams and routes")};
    var used=new Set(sections.flatMap(s=>s.keys||[])),sectionViews=[];
    sections.forEach(function(s){
      var rows=s.rest?items.filter(it=>!used.has(it.key)):(s.keys||[]).map(k=>items.find(it=>it.key===k)).filter(Boolean);
      if(!rows.length)return;
      var grid=h("div",{class:"home-grid"});
      var shell;
      if(s.fold){shell=h("details",{class:"home-tools"},h("summary",{text:s.title}));shell.appendChild(grid);}
      else {shell=h("section",{class:"home-section","aria-label":s.title},h("h3",{text:s.title}),grid);}
      sectionViews.push({tab:s.tab,element:shell});
      rows.forEach(function(it){
        var text=names[it.key]||T(it.label), badge=h("span",{class:"home-count"});badge.hidden=true;
        var link=h("a",{class:"home-tile",href:it.hash},h("span",{class:"home-tile-head"},h("b",{text:text}),badge,h("span",{class:"home-arrow","aria-hidden":"true",text:"›"})),summaries[it.key]?h("span",{class:"home-tile-note",text:summaries[it.key]}):null);
        grid.appendChild(link);
        if(it.count && navigator.onLine!==false)it.count().then(function(t){if(t&&badge.isConnected){badge.textContent=t.trim().replace(/^\(|\)$/g,"");badge.hidden=false;}},function(){});
      });
    });
    if(!items.length&&!teamHome)dash.appendChild(h("p",{text:window.SignageLanguage.t("No pages are switched on for you yet. Ask the Head Manager or Office."),class:"note"}));
    var footer=h("div",{class:"home-footer"},btn(window.SignageLanguage.t("Sign out"),signOut,"grey small"));
    if(["head_manager","office","factory"].includes(me.role))mountManagerTabs(dash,sectionViews,me,footer);
    else {sectionViews.forEach(function(v){dash.appendChild(v.element);});dash.appendChild(footer);}
    var monitor=new MutationObserver(function(){if(!dash.isConnected){monitor.disconnect();window.removeEventListener("online",connected);window.removeEventListener("offline",connected);}});
    monitor.observe(view,{childList:true});
  }

  // ---------- import (generic: assets and sign catalogue) ----------
  async function fetchAllRows(table, cols, orderCol) {
    var all = [], from = 0, size = 1000;
    for (;;) {
      var r = await db.from(table).select(cols).order(orderCol).range(from, from + size - 1);
      if (r.error) throw r.error;
      all = all.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return all;
  }

  var IMPORTS = {
    assets: {
      help: window.SignageLanguage.t("Choose an Excel file (.xlsx), then match the worksheet columns to the required fields. Leave Team unmapped or blank to add unassigned objects. Existing Object IDs are never overwritten."),
      noun: "objects", singular: "object", idLabel: "OBJECTID", table: "assets",
      parse: function (buf) { return ImportLogic.parseWorkbook(ExcelJS, buf); },
      load: async function () {
        var res = await Promise.all([fetchAllRows("assets", "objectid", "objectid"), db.from("teams").select("code,name,type,active")]);
        if (res[1].error) throw res[1].error;
        return { ids: new Set(res[0].map(function (x) { return x.objectid; })), teams: res[1].data };
      },
      classify: function (rows, ctx) { return ImportLogic.classify(rows, ctx.ids, ctx.teams); },
      note: function (parsed) { return parsed.hasStatus ? "The Status column is ignored. New objects start as Registered." : null; },
      toRecord: function (r) { return { objectid: r.objectid, sub_category: r.sub_category, defect_type: r.defect_type, pwa_eng_app: r.pwa_eng_app, zone: r.zone, lat: r.lat, lng: r.lng, team: r.team }; },
      logId: function (r) { return r.objectid; }
    },
    catalogue: {
      help: window.SignageLanguage.t("Choose the sign catalogue Excel file (.xlsx) with columns Ref ID, Name and Photo. Ref ID + Name together must be unique. Existing signs are skipped, never overwritten. A bad picture does not stop a sign: it is added without a picture and listed."),
      noun: "signs", singular: "sign", idLabel: "Ref ID / Name", table: "sign_catalogue",
      parse: function (buf) { return ImportLogic.parseCatalogue(ExcelJS, buf); },
      load: async function () {
        var rows = await fetchAllRows("sign_catalogue", "code,name", "code");
        return new Set(rows.map(function (x) { return (x.code || "").toLowerCase() + "||" + (x.name || "").toLowerCase(); }));
      },
      classify: function (rows, ctx) { return ImportLogic.classifyCatalogue(rows, ctx); },
      note: function (parsed) { return parsed.hasPhoto ? "The Photo URL column is ignored. Pictures come from the Photo column." : "No Photo column found. Signs will be added without pictures."; },
      toRecord: function (r) { return { code: r.code, name: r.name, photo_data: r.photo_data }; },
      logId: function (r) { return "SIGN " + r.code; }
    }
  };

  function addAssetAssignmentLink(target) {
    // This shortcut is optional. It must not stop the import or its receipt.
    try { window.App.unassignedAssets?.addLink?.(target); }
    catch (e) { console.warn(window.SignageLanguage.t("Assign survey teams shortcut unavailable.")); }
  }

  function showImport(kind) {
    var cfg = IMPORTS[kind];
    clear();
    if (!isOffice()) { view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); view.appendChild(backBtn()); return; }
    var assetsImport=kind==="assets", inspection=null, revision=0, importing=false;
    var status = h("div", { class: "msg", role:"status" });
    var mapper = h("div"), out = h("div");
    var file = h("input", { type: "file", accept: ".xlsx", class: "import-file", "aria-label": window.SignageLanguage.t("Choose an Excel file") });
    view.appendChild(h("h2",{text:assetsImport?window.SignageLanguage.t("Import assets (Excel)"):window.SignageLanguage.t("Import sign catalogue (Excel)")}));
    view.appendChild(h("p", { text: T(cfg.help) }));
    view.appendChild(file);
    var read=btn(assetsImport?window.SignageLanguage.t("Map columns"):window.SignageLanguage.t("Check file"), function () { if(assetsImport) inspect(); else check(); });
    view.append(read,status,mapper,out);
    if (assetsImport) {
      view.appendChild(btn(window.SignageLanguage.t("Add object manually"),function(){location.hash="#add-asset";},"grey"));
      addAssetAssignmentLink(view);
    }
    view.appendChild(backBtn());
    file.onchange=function(){revision++;inspection=null;mapper.replaceChildren();out.replaceChildren();status.textContent="";if(assetsImport&&file.files?.length)inspect();};

    async function inspect(){
      if(importing)return;
      var current=++revision, chosen=file.files[0];
      inspection=null; out.replaceChildren(); mapper.replaceChildren();
      if(!chosen){status.className="msg bad";status.textContent=window.SignageLanguage.t("Choose an Excel file first.");return;}
      status.className="msg";status.textContent=window.SignageLanguage.t("Reading worksheet…");
      try{
        var result=await ImportLogic.inspectAssetWorkbook(ExcelJS,await chosen.arrayBuffer());
        if(current!==revision||!status.isConnected)return;
        if(result.error)throw new Error(result.error);
        inspection=result;status.textContent=""; renderMapping(result);
      }catch(e){if(current===revision&&status.isConnected){status.className="msg bad";status.textContent=T(e.message)||window.SignageLanguage.t("Could not read this workbook.");}}
    }

    function renderMapping(info){
      var area=h("section",{class:"card2 import-mapping","aria-label":window.SignageLanguage.t("Map workbook columns")},
        h("h3",{text:window.SignageLanguage.t("Match the columns")}),h("p",{class:"note",text:window.SignageLanguage.t("Worksheet: {1}. The first row is treated as headings. Review the suggested matches.",(info.sheetName))}));
      var optional=h("details",null,h("summary",{text:window.SignageLanguage.t("Other optional fields")}));
      var mapping=Object.create(null);
      ImportLogic.assetFields.forEach(function(f,i){
        var dest=i<6?area:optional;
        var select=h("select",{"aria-label":T(f[1])});
        select.appendChild(h("option",{value:"",text:i<5?window.SignageLanguage.t("Choose a column"):window.SignageLanguage.t("Not mapped")}));
        info.columns.forEach(function(col){select.appendChild(h("option",{value:String(col.index),text:col.letter+" · "+(col.header||T("No header"))}));});
        select.value=String(info.guesses[f[0]]||""); mapping[f[0]]=select;
        var sample=h("p",{class:"note import-map-sample"});
        function update(){var c=info.columns.find(function(x){return x.index===Number(select.value);});sample.textContent=c&&c.samples.length?window.SignageLanguage.t("Examples: {1}",(c.samples.join(" | "))):c?window.SignageLanguage.t("No sample values."):"";}
        update();
        select.onchange=function(){revision++; out.replaceChildren();status.textContent="";update();};
        dest.append(h("label",{class:"fld"},h("span",{text:T(i<5?"{1} (required)":"{1} (optional)",T(f[1]))}),select), sample);
      });
      area.append(optional,h("p",{class:"note",text:window.SignageLanguage.t("Confirm latitude and longitude using the sample values. Blank Team means unassigned.")}),
        btn(window.SignageLanguage.t("Check file"),function(){var selected={};Object.keys(mapping).forEach(function(k){selected[k]=mapping[k].value;});check(selected);}));
      mapper.appendChild(area);
    }

    async function check(mapping) {
      if(importing)return;
      out.replaceChildren(); status.textContent = "";
      var chosen=file.files[0], current=++revision;
      if (!chosen) { status.textContent = window.SignageLanguage.t("Choose a file first."); status.className = "msg bad"; return; }
      try {
        status.className = "msg"; status.textContent = window.SignageLanguage.t("Reading file…");
        var parsed = assetsImport ? (inspection?inspection.read(mapping):{error:"Map the workbook columns first."}) : await cfg.parse(await chosen.arrayBuffer());
        if(current!==revision||!status.isConnected)return;
        if (parsed.error) { status.className = "msg bad"; status.textContent = T(parsed.error); return; }
        status.textContent = window.SignageLanguage.t("Checking against the database…");
        var c = cfg.classify(parsed.rows, await cfg.load());
        if(current!==revision||!status.isConnected)return;
        showPreview(chosen.name, parsed, c);
      } catch (e) { if(current===revision&&status.isConnected){status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e));} }
    }

    function showPreview(fileName, parsed, c) {
      out.replaceChildren(); status.textContent = "";
      out.appendChild(row(window.SignageLanguage.t("Rows read"), String(parsed.rows.length)));
      out.appendChild(row(window.SignageLanguage.t("Will be added"), String(c.toAdd.length)));
      out.appendChild(row(window.SignageLanguage.t("Will be skipped"), String(c.skipped.length)));
      if (kind === "assets") out.appendChild(row(window.SignageLanguage.t("Will be added without a survey team"), String(c.toAdd.filter(function (r) { return r.team === null; }).length)));
      if (kind === "assets" && c.toAdd.length) {
        var examples=h("section",{class:"card2 import-examples"},h("h3",{text:window.SignageLanguage.t("Check mapped values")}),h("p",{class:"note",text:window.SignageLanguage.t("First {1} of {2} objects ready to add.",(Math.min(c.toAdd.length,3)),(c.toAdd.length))}));
        c.toAdd.slice(0,3).forEach(function(r){examples.appendChild(h("div",{class:"import-example"},
          h("strong",{text:r.objectid}),h("p",{class:"note",text:window.SignageLanguage.t("Row {1} · {2} · Zone {3}",(r.rowNo),(r.sub_category),(r.zone))}),
          h("p",{class:"note",text:window.SignageLanguage.t("Lat {1} · Long {2} · {3}",(r.lat),(r.lng),(r.team||"Unassigned"))})));});
        out.appendChild(examples);
      }
      var n = cfg.note(parsed);
      if (n) out.appendChild(h("p", { text: n, class: "note" }));
      if (c.warnings && c.warnings.length) {
        out.appendChild(row(window.SignageLanguage.t("Added without picture"), String(c.warnings.length)));
        out.appendChild(skippedTable(c.warnings, cfg.idLabel));
      }
      if (c.skipped.length) {
        out.appendChild(skippedTable(c.skipped, cfg.idLabel));
        out.appendChild(btn(window.SignageLanguage.t("Download skipped rows (CSV)"), function () { downloadSkipped(fileName, c.skipped, cfg.idLabel); }, "grey"));
      }
      if (c.toAdd.length) out.appendChild(btn(window.SignageLanguage.t("Import {1} {2}",(c.toAdd.length),(c.toAdd.length === 1 ? cfg.singular : cfg.noun)), function () { runImport(fileName, c); }));
      else out.appendChild(h("p", { text: window.SignageLanguage.t("Nothing to import."), class: "bad" }));
    }

    async function runImport(fileName, c) {
      if(importing)return; importing=true; file.disabled=true; read.disabled=true;
      mapper.querySelectorAll("select,button").forEach(function(x){x.disabled=true;});
      out.replaceChildren(); status.className = "msg";
      var added = [], failed = [];
      try {
        for (var i = 0; i < c.toAdd.length; i += 200) {
          var batch = c.toAdd.slice(i, i + 200);
          status.textContent = window.SignageLanguage.t("Importing {1} of {2}...",(Math.min(i + 200, c.toAdd.length)),(c.toAdd.length));
          var recs = batch.map(cfg.toRecord);
          var ins = await db.from(cfg.table).insert(recs);
          if (!ins.error) { added = added.concat(batch); continue; }
          // batch failed (e.g. same item added a moment ago): retry row by row
          for (var j = 0; j < recs.length; j++) {
            var one = await db.from(cfg.table).insert(recs[j]);
            if (one.error) failed.push({ rowNo: batch[j].rowNo, objectid: cfg.logId(batch[j]), reason: "Not added: " + one.error.message });
            else added.push(batch[j]);
          }
        }
        var skipped = c.skipped.concat(failed);
        status.textContent = window.SignageLanguage.t("Saving the import log...");
        var log = added.map(function (r) { return { file_name: fileName, row_no: r.rowNo, objectid: cfg.logId(r), result: "added", reason: r.warning || (kind === "assets" && r.team === null ? "Imported without a survey team" : null) }; })
          .concat(skipped.map(function (s) { return { file_name: fileName, row_no: s.rowNo, objectid: s.objectid || null, result: "skipped", reason: s.reason }; }));
        for (var k = 0; k < log.length; k += 500) {
          var lr = await db.from("import_log").insert(log.slice(k, k + 500));
          if (lr.error) throw new Error("Items were added but the log failed: " + lr.error.message);
        }
        status.className = "msg ok"; status.textContent = window.SignageLanguage.t("Done.");
        out.appendChild(row(window.SignageLanguage.t("Added"), String(added.length)));
        out.appendChild(row(window.SignageLanguage.t("Skipped"), String(skipped.length)));
        if (kind === "assets") {
          out.appendChild(row(window.SignageLanguage.t("Added without a survey team"), String(added.filter(function (r) { return r.team === null; }).length)));
          addAssetAssignmentLink(out);
        }
        var warned = added.filter(function (r) { return r.warning; });
        if (warned.length) {
          out.appendChild(row(window.SignageLanguage.t("Added without picture"), String(warned.length)));
          out.appendChild(skippedTable(warned.map(function (r) { return { rowNo: r.rowNo, objectid: cfg.logId(r).replace(/^SIGN /, ""), reason: r.warning }; }), cfg.idLabel));
        }
        if (skipped.length) {
          out.appendChild(skippedTable(skipped, cfg.idLabel));
          out.appendChild(btn(window.SignageLanguage.t("Download skipped rows (CSV)"), function () { downloadSkipped(fileName, skipped, cfg.idLabel); }, "grey"));
        }
      } catch (e) {
        status.className = "msg bad";
        status.textContent = window.SignageLanguage.t("Stopped: {1} ({2} items were added before this error. Run Check file again to see what is left.)",(e.message || e),(added.length));
      } finally { importing=false; file.disabled=false; read.disabled=false; mapper.querySelectorAll("select,button").forEach(function(x){x.disabled=false;}); }
    }
  }

  async function showAddAsset(){
    clear();
    if(!isOffice()||!window.App.pages.canSee("import_assets")){notAllowed();return;}
    var status=h("p",{class:"note",role:"status",text:window.SignageLanguage.t("Loading survey teams…")});
    var form=h("form",{class:"manual-asset-form"});
    var fields={};
    [["objectid","Object ID"],["sub_category","Asset Sub Category"],["zone","Zone"],["lat","Latitude"],["lng","Longitude"]].forEach(function(f,i){
      var input=h("input",i>=3?{type:"number",step:"any",inputmode:"decimal",required:"",min:i===3?"-90":"-180",max:i===3?"90":"180","aria-label":T(f[1])}:{type:"text",required:"",autocomplete:"off","aria-label":T(f[1])});
      fields[f[0]]=input;form.appendChild(h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("{1} (required)",(f[1]))}),input));
    });
    var team=h("select",{"aria-label":window.SignageLanguage.t("Survey team")},h("option",{value:"",text:window.SignageLanguage.t("Leave unassigned")}));
    form.append(h("label",{class:"fld"},h("span",{text:window.SignageLanguage.t("Survey team (optional)")}),team));
    var save=h("button",{type:"submit",text:window.SignageLanguage.t("Add object")}); save.disabled=true;
    form.append(status,save);
    view.append(h("h2",{text:window.SignageLanguage.t("Add object manually")}),h("p",{class:"note",text:window.SignageLanguage.t("Adds one Registered object. An existing Object ID is never overwritten.")}),form,
      btn(window.SignageLanguage.t("Back to Excel import"),function(){location.hash="#import";},"grey"));
    try{
      var r=await db.from("teams").select("code,name,type,active").eq("type","survey").eq("active",true).order("code");
      if(r.error)throw r.error;if(!form.isConnected)return;
      (r.data||[]).forEach(function(t){team.appendChild(h("option",{value:t.code,text:t.name+" ("+t.code+")"}));});
      save.disabled=false;status.textContent="";
    }catch(e){if(form.isConnected){status.className="bad";status.textContent=window.SignageLanguage.t("Could not load survey teams. Reopen this page and try again.");}return;}
    form.onsubmit=async function(event){
      event.preventDefault();if(save.disabled)return;
      var args={p_objectid:fields.objectid.value.trim(),p_sub_category:fields.sub_category.value.trim(),p_zone:fields.zone.value.trim(),p_lat:fields.lat.valueAsNumber,p_lng:fields.lng.valueAsNumber,p_team:team.value||null};
      if(!args.p_objectid||!args.p_sub_category||!args.p_zone||!Number.isFinite(args.p_lat)||!Number.isFinite(args.p_lng)||args.p_lat< -90||args.p_lat>90||args.p_lng< -180||args.p_lng>180){status.className="bad";status.textContent=window.SignageLanguage.t("Fill all five required fields with valid coordinates.");return;}
      save.disabled=true;status.className="note";status.textContent=window.SignageLanguage.t("Adding object…");
      try{
        var q=await db.rpc("add_manual_asset",args);
        if(q.error)throw q.error;
        if(q.data?.objectid!==args.p_objectid||q.data?.team!==args.p_team||q.data?.stage!=="registered")throw new Error("Save not confirmed. Check the object list before retrying.");
        if(!form.isConnected)return;
        form.reset();status.className="ok";status.textContent=window.SignageLanguage.t("{1} added as Registered. {2}",(args.p_objectid),(q.data.team?"Assigned to "+q.data.team+".":"Unassigned."));
      }catch(e){if(form.isConnected){status.className="bad";status.textContent=e.message||window.SignageLanguage.t("Save not confirmed. Check the object list before retrying.");}}
      finally{if(form.isConnected)save.disabled=false;}
    };
  }

  function skippedTable(list, idLabel) {
    var t = h("table"), head = h("tr", null, h("th", { text: window.SignageLanguage.t("Row") }), h("th", { text: idLabel || window.SignageLanguage.t("OBJECTID") }), h("th", { text: window.SignageLanguage.t("Reason") }));
    t.appendChild(head);
    list.slice(0, 200).forEach(function (s) { t.appendChild(h("tr", null, h("td", { text: String(s.rowNo) }), h("td", { text: s.objectid }), h("td", { text: s.reason }))); });
    var wrap = h("div", { class: "scroll" }, t);
    if (list.length > 200) wrap.appendChild(h("p", { text: window.SignageLanguage.t("Showing the first 200. Download the CSV for all."), class: "note" }));
    return wrap;
  }
  function downloadSkipped(fileName, list, idLabel) {
    var lines = ["Row," + csvCell(idLabel || "OBJECTID") + ",Reason"].concat(list.map(function (s) { return [s.rowNo, s.objectid, s.reason].map(csvCell).join(","); }));
    var blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv" });
    var a = h("a", { href: URL.createObjectURL(blob), download: "skipped_" + fileName.replace(/\.xlsx$/i, "") + ".csv" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  // ---------- photo test (Office / Head Manager) ----------
  function showPhotoTest() {
    clear();
    if (!isOffice()) { view.appendChild(h("p", { text: window.SignageLanguage.t("Office and Head Manager only."), class: "bad" })); view.appendChild(backBtn()); return; }
    var status = h("div", { class: "msg" }), img = h("img", { style: "max-width:100%;margin-top:12px" });
    var file = h("input", { type: "file", accept: "image/*", capture: "environment" });
    view.appendChild(h("p", { text: window.SignageLanguage.t("Take or choose a photo. It is shrunk, saved to Google Drive, then read back.") }));
    view.appendChild(file);
    view.appendChild(btn(window.SignageLanguage.t("Run photo test"), async function () {
      if (!file.files[0]) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Choose a photo first."); return; }
      try {
        status.className = "msg"; img.removeAttribute("src");
        var t0 = Date.now();
        status.textContent = window.SignageLanguage.t("Shrinking...");
        var blob = await Photos.compress(file.files[0]);
        status.textContent = window.SignageLanguage.t("Shrunk to {1} KB. Uploading...",(Math.round(blob.size / 1024)));
        var up = await Photos.uploadTest(db, blob, "test_" + Date.now() + ".jpg");
        status.textContent = window.SignageLanguage.t("Saved. Reading it back...");
        img.src = await Photos.dataUrl(db, up.file_id);
        status.className = "msg ok";
        status.textContent = window.SignageLanguage.t("Works. {1} KB, {2} s in total.",(Math.round(blob.size / 1024)),(((Date.now() - t0) / 1000).toFixed(1)));
      } catch (e) { status.className = "msg bad"; status.textContent = window.SignageLanguage.t("Error: {1}",(e.message || e)); }
    }));
    view.appendChild(status); view.appendChild(img); view.appendChild(backBtn());
  }

  function backBtn() { return btn(window.SignageLanguage.t("Back"), function () { location.hash = ""; }, "grey"); }

  // ---------- start ----------
  function notAllowed() {
    clear();
    view.appendChild(h("p", { text: window.SignageLanguage.t("This page is not available to you."), class: "bad" }));
    view.appendChild(backBtn());
  }

  function startWording() {window.App.wording?.start(function(){
    // Refresh the Home text without disturbing another screen or a focused control.
    if(['head_manager','office','factory'].includes(ME?.role)&&(!location.hash||location.hash==='#home')&&view.contains(document.querySelector('.home-dashboard'))&&
      !view.contains(document.activeElement)&&window.SignageLanguage.language()==='ar')showHome();
  });}
  function route() {
    if (!ME) return;
    void window.App.wording?.refresh(false);
    var hash = location.hash;
    if(hash==="#team-shift" && window.App.pages.canSee("team_shift")){history.replaceState(null,"",location.pathname+location.search);showHome();window.scrollTo(0,0);return;}
    for (var i = 0; i < window.App.routes.length; i++) {
      var rt = window.App.routes[i];
      if ((rt.hash && hash === rt.hash) || (rt.prefix && hash.indexOf(rt.prefix) === 0)) {
        if (rt.page && !window.App.pages.canSee(rt.page)) { notAllowed(); return; }
        rt.fn(hash); return;
      }
    }
    if (hash === "#add-asset") { showAddAsset(); return; }
    if (hash === "#import" || hash === "#importsigns" || hash === "#phototest") {
      var key = hash === "#import" ? "import_assets" : hash === "#importsigns" ? "import_signs" : "photo_test";
      if (!window.App.pages.canSee(key)) { notAllowed(); return; }
      if (hash === "#import") showImport("assets"); else if (hash === "#importsigns") showImport("catalogue"); else showPhotoTest();
    } else showHome();
  }
  window.addEventListener("hashchange", route);
  window.SignageLanguage.onChange(function(){if(ME)showHome();else showLogin();});

  // Offline start: if there is no signal, use the profile saved on this phone so the field screens still open
  async function startOffline() {
    var cached = null; try { cached = await Store.kvGet("profile"); } catch (e) { /* ignore */ }
    if (!cached) return false;
    ME = cached; window.SignageLanguage.bindAccount(ME.email); clear(); PhotoQueue.init(db); window.App.teamShifts?.boot(); startWording(); route(); return true;
  }
  (async function () {
    if (document.readyState === "loading") await new Promise(function(resolve){document.addEventListener("DOMContentLoaded",resolve,{once:true});});
    var s = { data: { session: null } };
    try { s = await db.auth.getSession(); } catch (e) { /* offline */ }
    if (!s.data.session) { if (navigator.onLine === false && await startOffline()) return; showLogin(); return; }
    var email = (s.data.session.user.email || "").toLowerCase();
    var r = await db.from("app_users").select("name, role, team, active, pages").eq("email", email).maybeSingle();
    if (r.error && navigator.onLine === false && await startOffline()) return;
    clear();
    if (r.error) { view.appendChild(h("p", { text: window.SignageLanguage.t("Error: {1}",(r.error.message)), class: "bad" })); view.appendChild(btn(window.SignageLanguage.t("Sign out"), signOut, "grey")); return; }
    if (!r.data || !r.data.active) {
      view.appendChild(h("p", { text: window.SignageLanguage.t("No access for {1}. Ask the system owner to add or activate your email.",(email)), class: "bad" }));
      view.appendChild(btn(window.SignageLanguage.t("Sign out"), signOut, "grey")); return;
    }
    ME = { email: email, name: r.data.name, role: r.data.role, team: r.data.team, pages: r.data.pages || null };
    window.SignageLanguage.bindAccount(ME.email);
    if (ME.role==="head_manager" && navigator.onLine!==false) {
      try { var reflectivityAccess=await db.rpc("signage_reflectivity_preview_access"); reflectivityManager=!reflectivityAccess.error&&reflectivityAccess.data==="head_manager"; } catch(e) { /* no pilot UI if access cannot be verified */ }
    }
    try { await Store.kvSet("profile", ME); } catch (e) { /* ignore */ }
    PhotoQueue.init(db);
    if (window.Stamp) { window.Stamp.load(db); } // cache the photo-stamp settings on this phone (offline stamping)
    window.App.teamShifts?.boot();
    startWording();
    route();
  })();
})();
