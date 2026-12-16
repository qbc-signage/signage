/* Users page (Office and Head Manager): add users, edit name / role / team / pages, switch on or off. */
(function (root) {
  "use strict";
  var A = root.App, h = A.h, db = A.db;

  var ROLES = [["head_manager", "Head Manager"], ["office", "Office"], ["survey", "Survey team"], ["install", "Installation team"], ["factory", "Factory Manager"]];
  function roleLabel(r) { var x = ROLES.filter(function (q) { return q[0] === r; })[0]; return x ? x[1] : r; }
  function teamType(role) { return role === "survey" ? "survey" : role === "install" ? "install" : null; }
  function friendly(e) {
    var m = (e && e.message) || String(e);
    if (/app_users_username_key/.test(m)) return "That username is already used. Choose another.";
    if (/app_users_pkey/.test(m)) return "This email is already a user.";
    if (/app_users_check/.test(m)) return "Survey and Installation users need a team. Other roles must have no team.";
    return m;
  }
  function fld(label, input) { return h("label", { class: "fld" }, h("span", { text: label }), input); }
  function sel(options, value, blank) {
    var s = h("select"); if (blank) s.appendChild(h("option", { value: "", text: blank }));
    options.forEach(function (o) { var op = h("option", { value: o[0], text: o[1] }); if (o[0] === value) op.selected = true; s.appendChild(op); });
    return s;
  }
  function pagesLabel(u) { if (!u.pages) return "all pages for the role"; return u.pages.length + " page(s)"; }

  async function show(success) {
    A.clear();
    var me = A.getMe(), isHM = me.role === "head_manager";
    var status = h("div", { class: "msg", text: "Loading..." });
    A.view.appendChild(h("h2", { text: "Users" })); A.view.appendChild(status);
    var users = [], teams = [];
    try {
      var r = await db.from("app_users").select("email,name,role,team,username,active,pages,created_at").order("name").range(0, 999);
      if (r.error) throw r.error; users = r.data;
      var t = await db.from("teams").select("code,name,type,active").order("code");
      if (t.error) throw t.error; teams = t.data.filter(function (x) { return x.active !== false; });
    } catch (e) { status.className = "msg bad"; status.textContent = "Error: " + (e.message || e); A.view.appendChild(A.backBtn()); return; }
    status.textContent = users.length + " user(s)";
    var msg = h("div", { class: success ? "msg ok" : "msg", text:typeof success==="string"?success:"",role:"status" });
    // roles this person may hand out
    var myRoles = isHM ? ROLES : ROLES.filter(function (x) { return x[0] === "survey" || x[0] === "install" || x[0] === "factory"; });

    function lifecycle(u, box) {
      var intro=h("p",{class:"note",text:"Checking whether this login has history…",role:"status"}), actions=h("div"), panel=h("section",{class:"card2 user-lifecycle"},h("h3",{text:"Delete or change email"}),h("p",{class:"note",text:u.email}),intro,actions);
      box.appendChild(panel);
      var reason={sign_in:"This email has a sign-in record. Switch the user off to keep its history.",work:"This account has linked work or activity. Switch it off to keep the records.",team_work:"This team's assignments are not tracked by individual user. Signage cannot confirm this account is unused. Switch it off instead.",audit:"This account has audit history beyond its initial setup. Switch it off to keep the records.",history_unknown:"Signage cannot verify the full history. Switch the user off instead.",protected:"This is the last active Head Manager. It cannot be removed.",busy:"Another change is in progress. Nothing was changed. Check again in a moment.",changed:"This user changed. Close this form and reopen it before retrying.",email_in_use:"That email already has a Signage entry, sign-in, or linked records. Nothing was changed."};
      async function call(p){var r=await db.rpc("signage_unused_user",p);if(r.error)throw r.error;if(!r.data||r.data.email!==u.email||typeof r.data.allowed!=="boolean")throw Error("Unconfirmed user status");return r.data;}
      function message(text,err){intro.textContent=text;intro.className=err?"msg bad":"note";}
      async function check(){
        actions.replaceChildren();message("Checking whether this login has history…",false);
        try{
          var r=await call({p_action:"check",p_email:u.email,p_created_at:u.created_at});if(!panel.isConnected)return;
          if(!r.allowed){message(reason[r.reason]||"History could not be verified. Switch the user off instead.",false);return;}
          if(!r.created_at)throw Error("Unconfirmed account version");
          message("No sign-in or linked work found. The original setup audit entry will be kept.",false);
          actions.append(A.btn("Change Google email",function(){emailForm(r.created_at);},"small grey"),A.btn("Delete user",function(){deleteForm(r.created_at);},"small user-delete"));
        }catch(_e){if(panel.isConnected){message("Could not check history. Delete and email change are unavailable.",true);actions.replaceChildren(A.btn("Check again",check,"small grey"));}}
      }
      var cancel=function(){void check();};
      function deleteForm(stamp){
        message("Remove only this Signage login: "+u.email+". This does not remove a Google account, a team or any work. This cannot be undone.",false);
        var typed=h("input",{type:"email",autocomplete:"off"}), commit=A.btn("Permanently delete user",function(){void apply("delete",stamp,typed.value.trim().toLowerCase(),null,commit);},"small user-delete");
        commit.disabled=true;typed.oninput=function(){commit.disabled=typed.value.trim().toLowerCase()!==u.email;};actions.replaceChildren(fld("Type the current email to confirm",typed),commit,A.btn("Cancel",cancel,"small grey"));
      }
      function emailForm(stamp){
        message("Replace the Signage login for "+u.email+". The replacement keeps the same role, team and pages, and starts switched off. Google itself is not changed.",false);
        var email=h("input",{type:"email",autocomplete:"off",placeholder:"new@example.com"}), next=A.btn("Review email change",function(){
          var v=email.value.trim().toLowerCase();if(!email.validity.valid||!v||v===u.email){message("Enter a different valid Google email.",true);return;}
          message("Change "+u.email+" to "+v+"? The old Signage login is removed. The replacement starts switched off.",false);
          var commit=A.btn("Confirm email change",function(){void apply("change_email",stamp,u.email,v,commit);},"small user-delete");actions.replaceChildren(commit,A.btn("Cancel",cancel,"small grey"));
        },"small");actions.replaceChildren(fld("New Google email",email),next,A.btn("Cancel",cancel,"small grey"));
      }
      async function apply(action,stamp,confirmEmail,newEmail,button){
        if(button.disabled||!panel.isConnected)return;
        actions.querySelectorAll("button,input").forEach(function(x){x.disabled=true;});message("Rechecking history and saving…",false);
        try{
          var r=await call({p_action:action,p_email:u.email,p_created_at:stamp,p_new_email:newEmail,p_confirm:confirmEmail});if(!panel.isConnected)return;
          if(!r.allowed){message(reason[r.reason]||"Nothing was changed. Check history again.",true);actions.replaceChildren(A.btn("Check again",check,"small grey"));return;}
          if((action==="delete"&&r.deleted!==true)||(action==="change_email"&&r.new_email!==newEmail))throw Error("Unconfirmed result");
          await show(action==="delete"?"Unused Signage login deleted.":"Signage email changed to "+newEmail+". The replacement is switched off.");
        }catch(_e){if(panel.isConnected){message("The result could not be confirmed. Reload Users and check before trying again.",true);actions.replaceChildren(A.btn("Reload Users",function(){show();},"small grey"));}}
      }
      void check();
    }

    // ---- the form used for both Add and Edit
    function pageChoices(role, current) {
      var wrap = h("div"), list = h("div"), all = h("input", { type: "checkbox" });
      all.checked = !current;
      var boxes = {};
      A.pages.forRole(role).forEach(function (p) {
        var cb = h("input", { type: "checkbox" }); cb.checked = !current || current.indexOf(p.key) >= 0; cb.disabled = all.checked; boxes[p.key] = cb;
        list.appendChild(h("label", { style: "display:block;margin:4px 0" }, cb, h("span", { text: " " + A.pages.labelOf(p, role) })));
      });
      all.onchange = function () { Object.keys(boxes).forEach(function (k) { boxes[k].disabled = all.checked; if (all.checked) boxes[k].checked = true; }); };
      wrap.appendChild(h("label", null, all, h("span", { text: " All pages this role can use (default)" }))); wrap.appendChild(list);
      wrap.get = function () { return all.checked ? null : Object.keys(boxes).filter(function (k) { return boxes[k].checked; }); };
      return wrap;
    }
    function form(u) {   // u = existing user or null (add)
      var box = h("div", { class: "card2" });
      var email = h("input", { type: "email" }); email.value = u ? u.email : ""; if (u) email.disabled = true;
      var name = h("input", { type: "text" }); name.value = u ? u.name : "";
      var role = sel(myRoles, u ? u.role : "survey"); if (u && myRoles.every(function (x) { return x[0] !== u.role; })) { role.disabled = true; role.appendChild(h("option", { value: u.role, text: roleLabel(u.role), selected: "selected" })); role.value = u.role; }
      var team = h("select"), teamFld = fld("Team", team), pagesBox = h("div"), uname = h("input", { type: "text" }); uname.value = u ? (u.username || "") : "";
      var isSelf = u && u.email === me.email;
      function drawTeam() {
        var type = teamType(role.value); team.replaceChildren();
        teamFld.style.display = type ? "" : "none";
        if (type) { team.appendChild(h("option", { value: "", text: "-- choose team --" })); teams.filter(function (x) { return x.type === type; }).forEach(function (x) { var o = h("option", { value: x.code, text: x.name + " (" + x.code + ")" }); if (u && u.team === x.code) o.selected = true; team.appendChild(o); }); }
      }
      function drawPages() { pagesBox.replaceChildren(); pagesBox.appendChild(h("b", { text: "Pages this user can open" })); var pc = pageChoices(role.value, u && u.role === role.value ? u.pages : null); pagesBox.appendChild(pc); pagesBox.pc = pc; }
      role.onchange = function () { drawTeam(); drawPages(); };
      drawTeam(); drawPages();
      if (isSelf) { role.disabled = true; team.disabled = true; }
      box.appendChild(h("b", { text: u ? "Edit " + u.email : "Add a user" }));
      box.appendChild(fld("Google email (the account they sign in with)", email)); box.appendChild(fld("Name", name)); box.appendChild(fld("Role", role)); box.appendChild(teamFld);
      box.appendChild(fld("Username (optional)", uname));
      if (isSelf) box.appendChild(h("p", { class: "note", text: "You cannot change your own role, team or pages." })); else box.appendChild(pagesBox);
      if (!u) box.appendChild(h("p", { class: "note", text: "A Factory user is created OFF. Only the Head Manager can switch it on." }));
      if (u && (!isHM || isSelf)) box.appendChild(h("p", { class: "note", text: isSelf ? "You cannot delete your own sign-in or change its email here." : "Only the Head Manager can delete an unused login or change its Google email." }));
      var out = h("div", { class: "msg" });
      box.appendChild(A.btn(u ? "Save changes" : "Add user", async function () {
        out.className = "msg"; out.textContent = "Saving...";
        var em = email.value.trim().toLowerCase(), nm = name.value.trim();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { out.className = "msg bad"; out.textContent = "Enter a valid email."; return; }
        if (!nm) { out.className = "msg bad"; out.textContent = "Enter a name."; return; }
        var type = teamType(role.value);
        if (type && !team.value) { out.className = "msg bad"; out.textContent = "Choose a team."; return; }
        var un = uname.value.trim().toLowerCase() || em.split("@")[0].replace(/[^a-z0-9._-]/g, "");
        var res;
        if (u) {
          var patch = { name: nm, username: un };
          if (!isSelf) { patch.role = role.value; patch.team = type ? team.value : null; patch.pages = pagesBox.pc.get(); }
          res = await db.from("app_users").update(patch).eq("email", u.email);
        } else {
          res = await db.from("app_users").insert({ email: em, name: nm, role: role.value, team: type ? team.value : null, username: un, pages: pagesBox.pc.get() });
        }
        if (res.error) { out.className = "msg bad"; out.textContent = friendly(res.error); return; }
        msg.className = "msg ok"; msg.textContent = u ? "Saved." : "User added." + (role.value === "factory" ? " It is OFF until the Head Manager switches it on." : "");
        show();
      }));
      box.appendChild(A.btn("Cancel", function () { box.remove(); }, "grey")); box.appendChild(out);
      if(u && isHM && !isSelf) lifecycle(u,box);
      return box;
    }

    // ---- list
    var holder = h("div"), search = h("input", { type: "search", placeholder: "Search name or email", class: "full" });
    var roleFilter = sel(ROLES, "", "All roles"), showOff = h("input", { type: "checkbox" }); showOff.checked = true;
    var list = h("div");
    function render() {
      var q = search.value.trim().toLowerCase();
      list.replaceChildren();
      users.filter(function (u) { return (!roleFilter.value || u.role === roleFilter.value) && (showOff.checked || u.active) && (!q || (u.name + " " + u.email).toLowerCase().indexOf(q) >= 0); })
        .sort(function (a, b) { return (a.active === b.active ? 0 : a.active ? -1 : 1) || a.name.localeCompare(b.name); })
        .forEach(function (u) {
          var isSelf = u.email === me.email;
          var protectedRow = !isHM && (u.role === "head_manager" || u.role === "office");
          var card = h("div", { class: "card2" }, h("div", null, h("b", { text: u.name + (isSelf ? " (you)" : "") }),
            h("span", { class: "badge", text: roleLabel(u.role) }), h("span", { class: "badge", style: "background:" + (u.active ? "#bbf7d0" : "#fecaca"), text: u.active ? "on" : "OFF" })),
            h("div", { class: "note", text: u.email + (u.team ? " | team " + u.team : "") + " | " + pagesLabel(u) }));
          if (!protectedRow) card.appendChild(A.btn("Edit", function () { holder.replaceChildren(form(u)); if (holder.scrollIntoView) holder.scrollIntoView(); }, "small"));
          if (!protectedRow && !isSelf) {
            card.appendChild(A.btn(u.active ? "Switch off" : "Switch on", async function () {
              if (!confirm((u.active ? "Switch OFF " : "Switch ON ") + u.name + "?")) return;
              var r2 = await db.from("app_users").update({ active: !u.active }).eq("email", u.email);
              if (r2.error) { msg.className = "msg bad"; msg.textContent = friendly(r2.error); return; }
              u.active = !u.active; msg.className = "msg ok"; msg.textContent = u.name + " is now " + (u.active ? "on" : "off") + "."; render();
            }, u.active ? "small grey" : "small"));
          }
          if (protectedRow) card.appendChild(h("p", { class: "note", text: "Only the Head Manager can change this user." }));
          list.appendChild(card);
        });
      if (!list.childNodes.length) list.appendChild(h("p", { class: "note", text: "No users match." }));
    }
    search.oninput = render; roleFilter.onchange = render; showOff.onchange = render;
    A.view.appendChild(A.btn("Add a user", function () { holder.replaceChildren(form(null)); if (holder.scrollIntoView) holder.scrollIntoView(); }));
    A.view.appendChild(holder); A.view.appendChild(msg);
    A.view.appendChild(search); A.view.appendChild(roleFilter);
    A.view.appendChild(h("label", { style: "display:block;margin-top:8px" }, showOff, h("span", { text: " Show users that are off" })));
    A.view.appendChild(list);
    A.view.appendChild(h("p", { class: "note", text: "Pages control what each person sees in the app. The data itself is protected by role and team rules in the database. The Head Manager can delete or change only verified unused sign-ins. For accounts with history, use Switch off." }));
    A.view.appendChild(A.backBtn());
    render();
  }
  A.routes.push({ hash: "#users", page: "users", fn: show });
})(window);
