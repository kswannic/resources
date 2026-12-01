/* KSWAN Calendar 2027 — notes & schedules, reminders, export/import, install (PWA).
   Data stays on this device in localStorage. Shared by index.html and 2027.html. */
(function () {
  "use strict";
  var APP = "KSWAN Calendar 2027";
  var KEY = "kswan2027.notes.v1";
  var MN = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var MS = MN.map(function (m) { return m.slice(0, 3); });
  var WD = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  var WDL = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
  var COLORS = { blue:"#2563eb", violet:"#7c3aed", teal:"#0d9488", pink:"#db2777", amber:"#d97706", slate:"#475569" };
  var opts = { onShowDay: null };

  /* ---------- helpers ---------- */
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function esc(t) { return String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function fmtTime(t) { if (!t) return ""; var p = t.split(":").map(Number), h = p[0], m = p[1]; var ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return h + ":" + pad(m) + " " + ap; }
  function fmtDate(s, long) { var d = parse(s); return long ? WDL[d.getDay()] + ", " + d.getDate() + " " + MN[d.getMonth()] + " " + d.getFullYear() : WD[d.getDay()] + ", " + d.getDate() + " " + MS[d.getMonth()]; }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function defaultDate() { var t = today(); return t.getFullYear() < 2027 ? "2027-01-01" : ymd(t); }
  function isStandalone() { return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true; }
  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);
  var isMac = /Macintosh/.test(ua) && !isIOS;
  function inClaude() { return !!(window.claude && typeof window.claude.use === "function"); }

  /* ---------- storage ---------- */
  var mem = null, listeners = [];
  function load() {
    try { var r = localStorage.getItem(KEY); var a = r ? JSON.parse(r) : []; return Array.isArray(a) ? a : []; }
    catch (e) { return mem || []; }
  }
  function persist(list, quiet) {
    mem = list;
    try { localStorage.setItem(KEY, JSON.stringify(list)); }
    catch (e) { toast("Couldn't save on this device — browser storage is full or blocked."); }
    if (!quiet) emit();
  }
  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  window.addEventListener("storage", function (e) { if (e.key === KEY) emit(); });
  function sorted(list) {
    return list.slice().sort(function (a, b) { return (a.date + (a.time || "99:99")).localeCompare(b.date + (b.time || "99:99")) || (a.created || 0) - (b.created || 0); });
  }
  function all() { return sorted(load()); }
  function byDate(s) { return all().filter(function (n) { return n.date === s; }); }
  function clean(n) {
    var o = {
      id: String(n.id || uid()).slice(0, 40),
      title: String(n.title || "").trim().slice(0, 140),
      date: /^\d{4}-\d{2}-\d{2}$/.test(n.date) ? n.date : "",
      time: /^\d{2}:\d{2}$/.test(n.time || "") ? n.time : "",
      type: n.type === "schedule" ? "schedule" : "note",
      remind: String(n.remind || "none"),
      color: COLORS[n.color] ? n.color : "blue",
      notes: String(n.notes || "").slice(0, 4000),
      created: +n.created || Date.now(),
      updated: +n.updated || Date.now(),
      notifiedAt: +n.notifiedAt || 0
    };
    if (o.type === "note") o.time = "";
    return o;
  }
  function upsert(n) {
    var list = load(), i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === n.id) i = k;
    n = clean(n);
    if (i >= 0) list[i] = n; else list.push(n);
    persist(list);
    return n;
  }
  function remove(id) {
    var list = load(), gone = null;
    list = list.filter(function (n) { if (n.id === id) { gone = n; return false; } return true; });
    persist(list);
    return gone;
  }

  /* ---------- reminders ---------- */
  var REM_TIMED = [["none","No reminder"],["at","At the time"],["15","15 minutes before"],["60","1 hour before"],["1440","1 day before"]];
  var REM_DAY = [["none","No reminder"],["day","On the day, 9:00 AM"],["eve","Day before, 9:00 AM"]];
  function remindAt(n) {
    if (!n.remind || n.remind === "none" || !n.date) return 0;
    var b = parse(n.date);
    if (n.time) {
      var p = n.time.split(":").map(Number); b.setHours(p[0], p[1], 0, 0);
      if (n.remind === "at") return b.getTime();
      var off = +n.remind; return isNaN(off) ? 0 : b.getTime() - off * 60000;
    }
    b.setHours(9, 0, 0, 0);
    if (n.remind === "day") return b.getTime();
    if (n.remind === "eve") return b.getTime() - 86400000;
    return 0;
  }
  function remLabel(n) {
    var src = n.time ? REM_TIMED : REM_DAY;
    for (var i = 0; i < src.length; i++) if (src[i][0] === n.remind) return src[i][1];
    return "";
  }
  function notifPerm() { return ("Notification" in window) ? Notification.permission : "unsupported"; }
  function sysNotify(n) {
    if (notifPerm() !== "granted") return;
    var body = fmtDate(n.date, true) + (n.time ? " · " + fmtTime(n.time) : "") + (n.notes ? "\n" + n.notes.slice(0, 120) : "");
    var o = { body: body, tag: "kswan-" + n.id, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url: "2027.html#notes" } };
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.showNotification) reg.showNotification(n.title, o);
          else try { new Notification(n.title, o); } catch (e) {}
        }).catch(function () { try { new Notification(n.title, o); } catch (e) {} });
      } else { new Notification(n.title, o); }
    } catch (e) {}
  }
  function checkReminders(firstRun) {
    var list = load(), now = Date.now(), changed = false, missed = 0;
    list.forEach(function (n) {
      var at = remindAt(n);
      if (!at || n.notifiedAt === at || at > now) return;
      var age = now - at;
      if (age < 3 * 86400000) {
        if (firstRun && age > 120000) missed++;
        else { sysNotify(n); toast("⏰ <b>" + esc(n.title) + "</b> · " + esc(fmtDate(n.date)) + (n.time ? " " + fmtTime(n.time) : ""), { cls: "rem", ms: 12000, action: "View", onAction: function () { openList(); } }); try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch (e) {} }
      }
      n.notifiedAt = at; changed = true;
    });
    if (changed) persist(list, true);
    if (missed) toast("You have <b>" + missed + "</b> reminder" + (missed > 1 ? "s" : "") + " from while the calendar was closed.", { ms: 9000, action: "View", onAction: function () { openList(); } });
  }
  function enableReminders() {
    if (!("Notification" in window)) { toast("This browser doesn't support notifications. Reminders will show inside the app instead."); return Promise.resolve("unsupported"); }
    if (Notification.permission === "granted") { toast("Reminders are on for this device."); return Promise.resolve("granted"); }
    if (Notification.permission === "denied") { toast("Notifications are blocked. Allow them for this site in your browser settings."); return Promise.resolve("denied"); }
    var r;
    try { r = Notification.requestPermission(); } catch (e) { r = null; }
    return Promise.resolve(r).then(function (p) {
      p = p || Notification.permission;
      toast(p === "granted" ? "Reminders are on. You'll be notified on this device." : "Notifications weren't allowed. Reminders will show inside the app.");
      emit(); return p;
    });
  }

  /* ---------- UI shell ---------- */
  var root, scrim, modal, toasts, fab, lastFocus = null, backFn = null;
  function el(html) { var d = document.createElement("div"); d.innerHTML = html.trim(); return d.firstChild; }
  function ensureRoot() {
    if (root) return;
    root = el('<div class="ksn" id="ksn-root"></div>');
    scrim = el('<div class="ksn-scrim" role="dialog" aria-modal="true"><div class="ksn-modal" tabindex="-1"></div></div>');
    modal = scrim.firstChild;
    toasts = el('<div class="ksn-toasts" aria-live="polite"></div>');
    root.appendChild(scrim); root.appendChild(toasts);
    document.body.appendChild(root);
    scrim.addEventListener("click", function (e) { if (e.target === scrim) closeModal(); });
    document.addEventListener("keydown", function (e) {
      if (!scrim.classList.contains("on")) return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); closeModal(); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") e.stopImmediatePropagation();
    }, true);
  }
  function openModal(html, wide) {
    ensureRoot();
    lastFocus = document.activeElement;
    modal.className = "ksn-modal" + (wide ? " wide" : "");
    modal.innerHTML = html;
    scrim.classList.add("on");
    document.documentElement.style.overflow = "hidden";
    setTimeout(function () { var f = modal.querySelector("[autofocus]") || modal; try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }, 30);
    modal.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", closeModal); });
    return modal;
  }
  function closeModal() {
    if (!scrim) return;
    scrim.classList.remove("on"); modal.innerHTML = "";
    document.documentElement.style.overflow = "";
    if (backFn) { var b = backFn; backFn = null; b(); return; }
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
  }
  function toast(html, o) {
    ensureRoot(); o = o || {};
    var t = el('<div class="ksn-toast' + (o.cls ? " " + o.cls : "") + '"><span>' + html + "</span></div>");
    if (o.action) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = o.action;
      b.addEventListener("click", function () { t.remove(); o.onAction && o.onAction(); });
      t.appendChild(b);
    }
    toasts.appendChild(t);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    setTimeout(function () { t.remove(); }, o.ms || 4000);
  }

  var ICON = {
    plus: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    edit: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    del: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>',
    cal: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg>',
    bell: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    clock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    note: '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>'
  };

  /* ---------- editor ---------- */
  function openEditor(o) {
    o = o || {};
    var ex = o.id ? load().filter(function (n) { return n.id === o.id; })[0] : null;
    var n = ex ? clean(ex) : clean({ date: o.date || defaultDate(), type: o.type || "note", remind: "none", color: "blue" });
    if (!ex) n.id = "";
    var html =
      '<div class="ksn-mh"><div style="flex:1;min-width:0"><h2>' + (ex ? "Edit" : "New") + ' note or schedule</h2><p>Saved on this device only</p></div><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div>' +
      '<form class="ksn-mb" novalidate>' +
      '<div class="ksn-f"><span class="ksn-lbl">Type</span><div class="ksn-seg" role="group">' +
        '<button type="button" data-type="note">Note</button><button type="button" data-type="schedule">Schedule</button></div></div>' +
      '<div class="ksn-f"><label for="ksn-title">Title</label><input class="ksn-in" id="ksn-title" maxlength="140" autocomplete="off" placeholder="e.g. Team meeting, Pay electricity bill" value="' + esc(n.title) + '" autofocus><div class="ksn-err" id="ksn-terr" hidden>Please enter a title.</div></div>' +
      '<div class="ksn-exist" id="ksn-exist" hidden></div>' +
      '<div class="ksn-row"><div class="ksn-f"><label for="ksn-date">Date</label><input class="ksn-in" type="date" id="ksn-date" value="' + esc(n.date) + '"></div>' +
      '<div class="ksn-f" id="ksn-tbox"><label for="ksn-time">Time</label><input class="ksn-in" type="time" id="ksn-time" value="' + esc(n.time || "10:00") + '"></div></div>' +
      '<div class="ksn-f"><label for="ksn-rem">Reminder</label><select class="ksn-in" id="ksn-rem"></select><div class="ksn-hint" id="ksn-rhint"></div></div>' +
      '<div class="ksn-f"><span class="ksn-lbl">Colour</span><div class="ksn-colors">' +
        Object.keys(COLORS).map(function (c) { return '<button type="button" data-color="' + c + '" style="background:' + COLORS[c] + '" aria-label="' + c + '"></button>'; }).join("") + "</div></div>" +
      '<div class="ksn-f" style="margin-bottom:0"><label for="ksn-notes">Details <span style="font-weight:500;color:#98a2b3">(optional)</span></label><textarea class="ksn-in" id="ksn-notes" maxlength="4000" placeholder="Agenda, location, people, anything to remember">' + esc(n.notes) + "</textarea></div>" +
      "</form>" +
      '<div class="ksn-mf">' + (ex ? '<button type="button" class="ksn-btn dan" id="ksn-del">' + ICON.del + " Delete</button>" : "") +
      '<span class="sp"></span><button type="button" class="ksn-btn sec" data-close>Cancel</button><button type="button" class="ksn-btn pri" id="ksn-save">Save</button></div>';
    var m = openModal(html);
    backFn = o.back || null;
    var type = n.type, color = n.color;
    var tbox = m.querySelector("#ksn-tbox"), rem = m.querySelector("#ksn-rem"), hint = m.querySelector("#ksn-rhint");
    function syncType() {
      m.querySelectorAll("[data-type]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.type === type)); });
      tbox.style.visibility = type === "schedule" ? "visible" : "hidden";
      var src = type === "schedule" ? REM_TIMED : REM_DAY, cur = rem.value || n.remind;
      rem.innerHTML = src.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + "</option>"; }).join("");
      rem.value = src.some(function (r) { return r[0] === cur; }) ? cur : "none";
      syncHint();
    }
    function syncHint() {
      var p = notifPerm();
      hint.innerHTML = rem.value === "none" ? "" :
        p === "granted" ? "You'll get a notification on this device while the app or browser is running." :
        p === "denied" ? "Notifications are blocked for this site, so the reminder will show inside the app." :
        p === "unsupported" ? "This browser can't show notifications; the reminder will show inside the app." :
        'You\'ll be asked to allow notifications when you save.';
    }
    function syncColor() { m.querySelectorAll("[data-color]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.color === color)); }); }
    m.querySelectorAll("[data-type]").forEach(function (b) { b.addEventListener("click", function () { type = b.dataset.type; syncType(); }); });
    m.querySelectorAll("[data-color]").forEach(function (b) { b.addEventListener("click", function () { color = b.dataset.color; syncColor(); }); });
    rem.addEventListener("change", syncHint);
    var exBox = m.querySelector("#ksn-exist"), dateIn = m.querySelector("#ksn-date");
    function syncExisting() {
      var d = dateIn.value, others = /^\d{4}-\d{2}-\d{2}$/.test(d) ? byDate(d).filter(function (x) { return !ex || x.id !== ex.id; }) : [];
      if (!others.length) { exBox.hidden = true; exBox.innerHTML = ""; return; }
      exBox.hidden = false;
      exBox.innerHTML = '<div class="h">' + ICON.note.replace('width="40" height="40"', 'width="16" height="16"') + " Already on " + esc(fmtDate(d)) + " (" + others.length + ")</div>" +
        others.map(function (x) {
          return '<button type="button" class="ksn-ex" data-open="' + esc(x.id) + '" style="--c:' + COLORS[x.color] + '"><span class="t">' + esc(x.title) + "</span>" +
            '<span class="m">' + (x.time ? fmtTime(x.time) + " · " : "") + (x.type === "schedule" ? "Schedule" : "Note") + '</span><span class="go">View / edit ›</span></button>';
        }).join("");
      exBox.querySelectorAll("[data-open]").forEach(function (b) {
        b.addEventListener("click", function () { var back = backFn; backFn = null; openEditor({ id: b.dataset.open, back: back }); });
      });
    }
    dateIn.addEventListener("change", syncExisting); dateIn.addEventListener("input", syncExisting);
    syncType(); syncColor(); syncExisting();
    function save() {
      var title = m.querySelector("#ksn-title").value.trim(), date = m.querySelector("#ksn-date").value;
      var err = m.querySelector("#ksn-terr");
      if (!title) { err.hidden = false; m.querySelector("#ksn-title").focus(); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast("Please choose a date."); return; }
      var rec = {
        id: ex ? ex.id : uid(), title: title, date: date, type: type,
        time: type === "schedule" ? (m.querySelector("#ksn-time").value || "10:00") : "",
        remind: rem.value, color: color, notes: m.querySelector("#ksn-notes").value,
        created: ex ? ex.created : Date.now(), updated: Date.now(), notifiedAt: 0
      };
      // keep "already notified" only if the reminder moment didn't change
      if (ex && remindAt(ex) === remindAt(rec)) rec.notifiedAt = ex.notifiedAt || 0;
      if (remindAt(rec) && remindAt(rec) < Date.now()) rec.notifiedAt = remindAt(rec);
      upsert(rec);
      closeModal();
      var saved = rec;
      toast(ex ? "Saved changes." : "Added to " + esc(fmtDate(date)) + ".", { action: "Add to phone calendar", ms: 7000, onAction: function () { openAddToCal([saved]); } });
      if (rec.remind !== "none" && notifPerm() === "default") setTimeout(enableReminders, 400);
    }
    m.querySelector("#ksn-save").addEventListener("click", save);
    m.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); save(); });
    m.querySelector("#ksn-title").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); save(); } });
    var del = m.querySelector("#ksn-del");
    if (del) del.addEventListener("click", function () { deleteWithUndo(ex.id); closeModal(); });
  }
  function deleteWithUndo(id) {
    var gone = remove(id);
    if (gone) toast("Deleted “" + esc(gone.title) + "”.", { action: "Undo", ms: 7000, onAction: function () { upsert(gone); toast("Restored."); } });
  }

  /* ---------- list rendering ---------- */
  function itemHTML(n, showDate) {
    var d = parse(n.date), past = d < today();
    var meta = [];
    meta.push('<span class="ksn-badge' + (n.type === "note" ? " ksn-nb" : "") + '">' + (n.type === "schedule" ? "Schedule" : "Note") + "</span>");
    if (n.time) meta.push("<span>" + ICON.clock + fmtTime(n.time) + "</span>");
    if (n.remind && n.remind !== "none") meta.push("<span>" + ICON.bell + esc(remLabel(n)) + "</span>");
    if (!showDate) meta.unshift("<span>" + esc(fmtDate(n.date)) + "</span>");
    return '<div class="ksn-item' + (past ? " past" : "") + '" style="--c:' + COLORS[n.color] + '" data-id="' + esc(n.id) + '">' +
      (showDate ? '<div class="dt"><b>' + d.getDate() + "</b><i>" + WD[d.getDay()] + "</i></div>" : "") +
      '<div class="bd"><div class="tt">' + esc(n.title) + '</div><div class="meta">' + meta.join("") + "</div>" + (n.notes ? '<div class="tx">' + esc(n.notes) + "</div>" : "") + "</div>" +
      '<div class="acts"><button class="ksn-ib" type="button" data-act="edit" aria-label="Edit" title="Edit">' + ICON.edit + '</button>' +
      '<button class="ksn-ib" type="button" data-act="ics" aria-label="Add to phone calendar" title="Add to phone calendar">' + ICON.cal + '</button>' +
      '<button class="ksn-ib del" type="button" data-act="del" aria-label="Delete" title="Delete">' + ICON.del + "</button></div></div>";
  }
  function bindActions(container) {
    if (container.__ksnBound) return; container.__ksnBound = true;
    container.addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"); if (!b || !container.contains(b)) return;
      e.stopPropagation();
      var it = b.closest("[data-id]"), id = it && it.dataset.id, act = b.dataset.act;
      var inModal = !!container.closest(".ksn-modal");
      if (act === "edit") openEditor({ id: id, back: inModal ? openList : null });
      else if (act === "del") deleteWithUndo(id);
      else if (act === "ics") { var n = load().filter(function (x) { return x.id === id; })[0]; if (n) openAddToCal([n], inModal ? openList : null); }
      else if (act === "add") openEditor({ date: b.dataset.date, back: inModal ? openList : null });
      else if (act === "all") openList();
    });
  }
  function emptyHTML(msg, date) {
    return '<div class="ksn-empty">' + ICON.note + esc(msg) + '<div style="margin-top:12px"><button type="button" class="ksn-btn pri sm" data-act="add"' + (date ? ' data-date="' + date + '"' : "") + ">" + ICON.plus + " Add note</button></div></div>";
  }
  /* renderList(container, {month:1-12, year:2027, compact:true, filter:'upcoming'|'past'|'all', query:''}) */
  function renderList(container, o) {
    o = o || {};
    var list = all();
    if (o.month) { var pre = (o.year || 2027) + "-" + pad(o.month) + "-"; list = list.filter(function (n) { return n.date.indexOf(pre) === 0; }); }
    var t = ymd(today());
    if (o.filter === "upcoming") list = list.filter(function (n) { return n.date >= t; });
    else if (o.filter === "past") list = list.filter(function (n) { return n.date < t; }).reverse();
    if (o.query) { var q = o.query.toLowerCase(); list = list.filter(function (n) { return (n.title + " " + n.notes).toLowerCase().indexOf(q) >= 0; }); }
    container.classList.toggle("ksn-compact", !!o.compact);
    if (!list.length) {
      container.innerHTML = o.query ? '<div class="ksn-empty">No notes match “' + esc(o.query) + "”.</div>" :
        emptyHTML(o.empty || (o.month ? "No notes or schedules for " + MN[o.month - 1] + " yet." : "No notes or schedules yet."), o.month ? (o.year || 2027) + "-" + pad(o.month) + "-01" : "");
    } else if (o.compact) {
      container.innerHTML = list.map(function (n) { return itemHTML(n, true); }).join("");
    } else {
      var h = "", g = "";
      list.forEach(function (n) { var d = parse(n.date), k = MN[d.getMonth()] + " " + d.getFullYear(); if (k !== g) { g = k; h += '<div class="ksn-grp">' + k + "</div>"; } h += itemHTML(n, true); });
      container.innerHTML = h;
    }
    bindActions(container);
    return list.length;
  }

  /* full list: modal, or embedded (panel) */
  function listShell(embedded) {
    return '<div class="ksn-tools"><div class="ksn-search">' + ICON.search + '<input class="ksn-in" type="search" placeholder="Search your notes" aria-label="Search your notes" data-q></div>' +
      '<div class="ksn-filt" role="group"><button type="button" data-f="upcoming">Upcoming</button><button type="button" data-f="past">Past</button><button type="button" data-f="all">All</button></div></div>' +
      '<div data-list></div>';
  }
  function mountList(box) {
    var st = { filter: "upcoming", query: "" };
    var lst = box.querySelector("[data-list]"), q = box.querySelector("[data-q]");
    function draw() {
      box.querySelectorAll("[data-f]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.f === st.filter)); });
      renderList(lst, { filter: st.filter, query: st.query, empty: st.filter === "past" ? "No past notes." : "No upcoming notes or schedules." });
    }
    box.querySelectorAll("[data-f]").forEach(function (b) { b.addEventListener("click", function () { st.filter = b.dataset.f; draw(); }); });
    q.addEventListener("input", function () { st.query = q.value.trim(); draw(); });
    draw();
    return draw;
  }
  var modalDraw = null;
  function openList() {
    var m = openModal('<div class="ksn-mh"><div style="flex:1;min-width:0"><h2>My notes &amp; schedules</h2><p>' + load().length + ' saved on this device</p></div><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div>' +
      '<div class="ksn-mb">' + listShell() + "</div>" +
      '<div class="ksn-mf"><button type="button" class="ksn-btn sec sm" data-x="exp">Export</button><button type="button" class="ksn-btn sec sm" data-x="imp">Import</button><span class="sp"></span><button type="button" class="ksn-btn pri" data-x="add">' + ICON.plus + " Add</button></div>", true);
    modalDraw = mountList(m);
    m.querySelector('[data-x="exp"]').addEventListener("click", exportNotes);
    m.querySelector('[data-x="imp"]').addEventListener("click", importNotes);
    m.querySelector('[data-x="add"]').addEventListener("click", function () { openEditor({ back: openList }); });
  }
  function mountPanel(container) { container.innerHTML = listShell(true); var d = mountList(container); listeners.push(d); return d; }

  /* day block (used in the calendar's day popup) */
  function renderDay(dateStr, container) {
    var list = byDate(dateStr);
    container.className = "ksn ksn-day";
    container.innerHTML = '<h4>My notes &amp; schedules <button type="button" class="ksn-btn sec sm" data-act="add" data-date="' + dateStr + '">' + ICON.plus + " Add</button></h4>" +
      (list.length ? '<div class="ksn-compact" data-l>' + list.map(function (n) { return itemHTML(n, false); }).join("") + "</div>" : '<div style="font-size:13.5px;color:#667085">Nothing saved for this day.</div>');
    bindActions(container);
  }

  /* ---------- export / import ---------- */
  function saveFile(name, data, mime) {
    if (inClaude()) {
      return window.claude.use("downloads").then(function (dl) {
        if (!dl) throw new Error("unavailable");
        return dl.save({ filename: name, data: data }).then(function () { toast("Saved " + esc(name) + "."); });
      }).catch(function (e) {
        var c = e && e.code;
        if (c === "declined") return;
        toast(c === "rejected_extension" ? "This file type can't be downloaded inside Claude. Open the calendar from its own folder or website." : "Downloads aren't available in this view.");
      });
    }
    try {
      var blob = new Blob([data], { type: mime });
      if (navigator.msSaveOrOpenBlob) { navigator.msSaveOrOpenBlob(blob, name); return Promise.resolve(); }
      var url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = name; a.rel = "noopener"; a.style.display = "none";
      document.body.appendChild(a); a.click();
      setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 8000);
      return Promise.resolve();
    } catch (e) { toast("Couldn't start the download."); return Promise.resolve(); }
  }
  function exportNotes() {
    var list = all();
    if (!list.length) { toast("There are no notes to export yet."); return; }
    var payload = JSON.stringify({ app: APP, format: "kswan-notes", version: 1, exported: new Date().toISOString(), count: list.length, notes: list }, null, 2);
    var name = "KSWAN_Calendar_2027_notes_" + ymd(new Date()) + ".json";
    var file = null;
    try { file = new File([payload], name, { type: "application/json" }); } catch (e) {}
    if (!inClaude() && file && navigator.canShare && /Android|iPhone|iPad|iPod/i.test(ua) && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: APP + " notes" }).then(function () { toast("Exported " + list.length + " notes."); })
        .catch(function (e) { if (e && e.name === "AbortError") return; saveFile(name, payload, "application/json"); });
      return;
    }
    saveFile(name, payload, "application/json").then(function () { if (!inClaude()) toast("Exported " + list.length + " note" + (list.length > 1 ? "s" : "") + " to " + esc(name) + "."); });
  }
  function importNotes() {
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".json,application/json"; inp.style.display = "none";
    document.body.appendChild(inp);
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0]; inp.remove();
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var data; try { data = JSON.parse(r.result); } catch (e) { toast("That file isn't a valid KSWAN notes export."); return; }
        var arr = Array.isArray(data) ? data : (data && Array.isArray(data.notes) ? data.notes : null);
        if (!arr) { toast("That file isn't a valid KSWAN notes export."); return; }
        var incoming = arr.map(clean).filter(function (n) { return n.title && n.date; });
        if (!incoming.length) { toast("No notes found in that file."); return; }
        confirmImport(incoming);
      };
      r.onerror = function () { toast("Couldn't read that file."); };
      r.readAsText(f);
    });
    inp.click();
  }
  function confirmImport(incoming) {
    var mine = load().length;
    var m = openModal('<div class="ksn-mh"><h2>Import notes</h2><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div>' +
      '<div class="ksn-mb ksn-confirm"><p>Found <b>' + incoming.length + "</b> note" + (incoming.length > 1 ? "s" : "") + " in the file. You have <b>" + mine + "</b> on this device.</p>" +
      '<p style="color:#667085;font-size:14px"><b>Merge</b> adds new notes and keeps the newer copy of any duplicate. <b>Replace</b> deletes this device’s notes first.</p></div>' +
      '<div class="ksn-mf"><button type="button" class="ksn-btn dan" data-m="replace"' + (mine ? "" : " hidden") + '>Replace</button><span class="sp"></span><button type="button" class="ksn-btn sec" data-close>Cancel</button><button type="button" class="ksn-btn pri" data-m="merge" autofocus>Merge</button></div>');
    m.querySelectorAll("[data-m]").forEach(function (b) {
      b.addEventListener("click", function () {
        var list = b.dataset.m === "replace" ? [] : load(), added = 0, updated = 0;
        incoming.forEach(function (n) {
          var i = -1; for (var k = 0; k < list.length; k++) if (list[k].id === n.id) i = k;
          if (i < 0) { list.push(n); added++; } else if ((n.updated || 0) > (list[i].updated || 0)) { list[i] = n; updated++; }
        });
        // don't re-fire reminders that are already in the past
        var now = Date.now(); list.forEach(function (n) { var at = remindAt(n); if (at && at < now) n.notifiedAt = at; });
        persist(list); closeModal();
        toast("Imported: " + added + " added" + (updated ? ", " + updated + " updated" : "") + ".");
      });
    });
  }

  /* ---------- .ics for device calendars (true OS reminders) ---------- */
  function icsEsc(t) { return String(t).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
  function fold(l) { var o = "", c = ""; for (var i = 0; i < l.length; i++) { if ((c + l[i]).length > (o ? 73 : 74)) { o += (o ? "\r\n " : "") + c; c = l[i]; } else c += l[i]; } return o ? o + "\r\n " + c : c; }
  function buildICS(list) {
    var now = new Date(), st = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    var L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//KSWAN//Calendar 2027 Notes//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:" + APP];
    list.forEach(function (n) {
      var d = n.date.replace(/-/g, "");
      L.push("BEGIN:VEVENT", "UID:" + n.id + "@kswan-calendar-2027", "DTSTAMP:" + st);
      if (n.time) {
        var s = d + "T" + n.time.replace(":", "") + "00", e = new Date(parse(n.date).getTime()); var p = n.time.split(":").map(Number); e.setHours(p[0] + 1, p[1]);
        L.push("DTSTART:" + s, "DTEND:" + ymd(e).replace(/-/g, "") + "T" + pad(e.getHours()) + pad(e.getMinutes()) + "00");
      } else {
        var nx = parse(n.date); nx.setDate(nx.getDate() + 1);
        L.push("DTSTART;VALUE=DATE:" + d, "DTEND;VALUE=DATE:" + ymd(nx).replace(/-/g, ""));
      }
      L.push("SUMMARY:" + icsEsc(n.title));
      if (n.notes) L.push("DESCRIPTION:" + icsEsc(n.notes));
      var trig = null;
      if (n.time) trig = n.remind === "at" ? "PT0M" : (+n.remind ? "-PT" + (+n.remind) + "M" : null);
      else trig = n.remind === "day" ? "PT9H" : n.remind === "eve" ? "-PT15H" : null;
      if (trig) L.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(n.title), "TRIGGER:" + trig, "END:VALARM");
      L.push("END:VEVENT");
    });
    L.push("END:VCALENDAR");
    return L.map(fold).join("\r\n") + "\r\n";
  }
  function downloadICS(list, name) {
    if (!list.length) { toast("There are no notes to add."); return; }
    if (inClaude()) { toast("Calendar files can't be downloaded inside Claude. Open the KSWAN Calendar app or its website."); return; }
    saveFile(name || "KSWAN_Calendar_2027_notes.ics", buildICS(list), "text/calendar;charset=utf-8").then(function () {
      toast(isIOS ? "Open the downloaded file and tap “Add All”." : "Downloaded — open it to add to your device calendar.", { ms: 6000 });
    });
  }

  /* ---------- add to device calendars (Apple, Google, Samsung, Outlook, any .ics) ---------- */
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"; } catch (e) { return "Asia/Kolkata"; } }
  function span(n) { // returns {allDay, s, e} as compact strings
    if (n.time) {
      var p = n.time.split(":").map(Number), st = parse(n.date); st.setHours(p[0], p[1], 0, 0);
      var en = new Date(st.getTime() + 3600000);
      function f(d) { return ymd(d).replace(/-/g, "") + "T" + pad(d.getHours()) + pad(d.getMinutes()) + "00"; }
      function iso(d) { return ymd(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":00"; }
      return { allDay: false, s: f(st), e: f(en), si: iso(st), ei: iso(en) };
    }
    var nx = parse(n.date); nx.setDate(nx.getDate() + 1);
    return { allDay: true, s: n.date.replace(/-/g, ""), e: ymd(nx).replace(/-/g, ""), si: n.date, ei: ymd(nx) };
  }
  function descOf(n) {
    var d = n.notes ? n.notes + "\n\n" : "";
    if (n.remind && n.remind !== "none") d += "Reminder: " + remLabel(n) + "\n";
    return d + "Added from " + APP;
  }
  function googleURL(n) {
    var t = span(n);
    return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent(n.title) +
      "&dates=" + t.s + "/" + t.e + (t.allDay ? "" : "&ctz=" + encodeURIComponent(tz())) + "&details=" + encodeURIComponent(descOf(n));
  }
  function outlookURL(n, work) {
    var t = span(n), base = work ? "https://outlook.office.com" : "https://outlook.live.com";
    return base + "/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=" + encodeURIComponent(n.title) +
      "&startdt=" + encodeURIComponent(t.si) + "&enddt=" + encodeURIComponent(t.ei) + "&allday=" + t.allDay + "&body=" + encodeURIComponent(descOf(n));
  }
  function icsName(list) {
    return list.length === 1 ? "KSWAN_" + list[0].date + "_" + list[0].title.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").slice(0, 30) + ".ics" : "KSWAN_Calendar_2027_my_notes.ics";
  }
  function openICS(list, how) {
    if (inClaude()) { toast("Calendar files can't be opened inside Claude. Use Google or Outlook here, or open the KSWAN Calendar app."); return; }
    var ics = buildICS(list);
    if (how === "apple" && isIOS) {
      // iOS Safari shows its own "Add to Calendar" screen for calendar data
      try { location.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(ics); return; } catch (e) {}
    }
    saveFile(icsName(list), ics, "text/calendar;charset=utf-8").then(function () {
      toast(how === "apple" ? (isMac ? "Open the downloaded file to add it to Calendar." : "Open the downloaded file, then tap “Add All”.") :
        how === "android" ? "Downloaded. Open it from notifications or Files and choose Samsung Calendar (or your calendar app)." :
        how === "outlook" ? "Downloaded. Open it with Outlook to add it." :
        "Downloaded " + esc(icsName(list)) + ". Open it with your calendar app.", { ms: 8000 });
    });
  }
  var CI = {
    apple: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    phone: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
    web: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    mail: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    file: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15l3 3 3-3"/></svg>'
  };
  function openAddToCal(list, back) {
    if (!list || !list.length) { toast("There are no notes to add yet."); return; }
    var one = list.length === 1, n = list[0];
    var opts = [];
    var apple = { k: "apple", ic: CI.apple, c: "#ef4444", t: "Apple Calendar", d: "iPhone, iPad and Mac" + (one ? "" : " · adds all " + list.length) };
    var google = one ? { k: "google", ic: CI.web, c: "#2563eb", t: "Google Calendar", d: "Android phones and any browser", href: googleURL(n) }
                     : { k: "googleall", ic: CI.web, c: "#2563eb", t: "Google Calendar", d: "Download the file, then import it at calendar.google.com" };
    var samsung = { k: "android", ic: CI.phone, c: "#0d9488", t: "Samsung Calendar & other Android apps", d: "Opens the file in your phone’s calendar app" };
    var outlook = one ? { k: "outlook", ic: CI.mail, c: "#0f6cbd", t: "Outlook.com", d: "Personal Microsoft account", href: outlookURL(n, false) }
                      : { k: "outlookall", ic: CI.mail, c: "#0f6cbd", t: "Outlook", d: "Download the file and open it with Outlook" };
    var o365 = one ? { k: "o365", ic: CI.mail, c: "#5b5fc7", t: "Microsoft 365 (work or school)", d: "Office / organisation Outlook", href: outlookURL(n, true) } : null;
    var file = { k: "file", ic: CI.file, c: "#475569", t: "Download .ics file", d: "Works with almost every calendar app" };
    if (isIOS || isMac) opts = [apple, google, outlook, o365, file];
    else if (isAndroid) opts = [google, samsung, outlook, o365, file];
    else opts = [google, outlook, o365, apple, file];
    opts = opts.filter(Boolean);
    var hasRem = list.some(function (x) { return x.remind && x.remind !== "none"; });
    var html = '<div class="ksn-mh"><div style="flex:1;min-width:0"><h2>Add to your calendar</h2><p>' +
      (one ? esc(n.title) + " · " + esc(fmtDate(n.date)) + (n.time ? " " + fmtTime(n.time) : "") : list.length + " notes and schedules") +
      '</p></div><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div><div class="ksn-mb"><div class="ksn-cal">' +
      opts.map(function (o, i) {
        var tag = i === 0 ? '<span class="ksn-rec">Recommended</span>' : "";
        var inner = '<span class="ic" style="background:' + o.c + '1a;color:' + o.c + '">' + o.ic + '</span><span class="tx"><b>' + o.t + tag + "</b><small>" + o.d + '</small></span><svg class="ch" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
        return o.href ? '<a class="ksn-opt" href="' + esc(o.href) + '" target="_blank" rel="noopener" data-k="' + o.k + '">' + inner + "</a>"
                      : '<button type="button" class="ksn-opt" data-k="' + o.k + '">' + inner + "</button>";
      }).join("") + "</div>" +
      (hasRem ? '<div class="ksn-hint" style="margin-top:12px">Your reminder times are included for Apple, Samsung, Outlook files and other .ics apps. Google Calendar uses its own default notification, which you can change after adding.</div>' : "") +
      "</div>";
    var m = openModal(html);
    backFn = back || null;
    m.querySelectorAll(".ksn-opt").forEach(function (b) {
      b.addEventListener("click", function (e) {
        var k = b.dataset.k;
        if (b.tagName === "A") { setTimeout(closeModal, 300); return; }
        e.preventDefault();
        if (k === "googleall") {
          openICS(list, "file");
          setTimeout(function () {
            openModal('<div class="ksn-mh"><h2>Import into Google Calendar</h2><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div><div class="ksn-mb"><ol class="ksn-steps"><li>Open <b>calendar.google.com</b> in a browser (on a phone, switch to <b>Desktop site</b>).</li><li>Go to <b>Settings ⚙ → Import &amp; export</b>.</li><li>Choose the downloaded <b>' + esc(icsName(list)) + "</b> and pick a calendar, then <b>Import</b>.</li></ol><p class=\"ksn-hint\">Events then appear on every phone signed in to that Google account.</p></div><div class=\"ksn-mf\"><a class=\"ksn-btn sec\" href=\"https://calendar.google.com/calendar/r/settings/export\" target=\"_blank\" rel=\"noopener\">Open Google Calendar</a><span class=\"sp\"></span><button type=\"button\" class=\"ksn-btn pri\" data-close>Done</button></div>");
          }, 200);
          return;
        }
        closeModal();
        openICS(list, k === "apple" ? "apple" : k === "android" ? "android" : (k === "outlookall") ? "outlook" : "file");
      });
    });
  }

  /* ---------- install (PWA) ---------- */
  var deferred = null, installCbs = [];
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; installCbs.forEach(function (f) { try { f(); } catch (x) {} }); });
  window.addEventListener("appinstalled", function () { deferred = null; toast("KSWAN Calendar 2027 is installed."); installCbs.forEach(function (f) { try { f(); } catch (x) {} }); });
  function installState() {
    if (isStandalone()) return "installed";
    if (deferred) return "prompt";
    if (isIOS) return "ios";
    if (location.protocol === "file:") return "file";
    return "manual";
  }
  function install() {
    var s = installState();
    if (s === "prompt") { deferred.prompt(); deferred.userChoice.then(function () { deferred = null; installCbs.forEach(function (f) { try { f(); } catch (x) {} }); }); return; }
    if (s === "installed") { toast("You're already using the installed app."); return; }
    var steps = s === "ios" ?
      '<ol class="ksn-steps"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button <span aria-hidden="true">(□↑)</span>.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>' :
      s === "file" ?
      '<p style="margin:0 0 10px;color:#344054">Apps can only be installed from a website, not from a file opened on this computer.</p><ol class="ksn-steps"><li>Upload the <b>KSWAN_Calendar_2027</b> folder to an <b>https</b> website (for example your office web server).</li><li>Open that address in Chrome, Edge, Samsung Internet or Safari.</li><li>Use <b>Install app</b> again.</li></ol>' :
      '<ol class="ksn-steps"><li><b>Chrome / Edge (computer):</b> click the install icon in the address bar, or menu ⋮ → <b>Install KSWAN Calendar 2027</b>.</li><li><b>Android (Chrome / Samsung Internet):</b> menu ⋮ → <b>Add to Home screen</b> or <b>Install app</b>.</li><li><b>Firefox (Android):</b> menu → <b>Install</b>.</li></ol>';
    openModal('<div class="ksn-mh"><div style="flex:1"><h2>Install KSWAN Calendar 2027</h2><p>Use it like an app, even offline</p></div><button class="ksn-x" type="button" data-close aria-label="Close">×</button></div><div class="ksn-mb">' + steps + '</div><div class="ksn-mf"><span class="sp"></span><button type="button" class="ksn-btn pri" data-close>Got it</button></div>');
  }
  function onInstallChange(f) { installCbs.push(f); }

  /* ---------- service worker ---------- */
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1") && !inClaude()) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  /* ---------- floating add button ---------- */
  function addFab() {
    ensureRoot();
    if (fab) return;
    fab = el('<button type="button" class="ksn-fab" aria-label="Add note or schedule">' + ICON.plus + "<span>Add note</span></button>");
    fab.addEventListener("click", function () { openEditor({ date: opts.fabDate ? opts.fabDate() : defaultDate() }); });
    root.appendChild(fab);
  }

  /* ---------- init ---------- */
  function init(o) {
    opts = o || {};
    ensureRoot();
    if (opts.fab !== false) addFab();
    listeners.push(function () { if (modalDraw && scrim.classList.contains("on") && modal.querySelector("[data-list]")) modalDraw(); });
    checkReminders(true);
    setInterval(function () { checkReminders(false); }, 20000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) checkReminders(false); });
    if (location.hash === "#add-note") {
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
      setTimeout(function () { openEditor({}); }, 200);
    }
  }

  window.KSN = {
    init: init, all: all, byDate: byDate, add: upsert, remove: remove,
    openEditor: openEditor, openList: openList, renderList: renderList, mountPanel: mountPanel, renderDay: renderDay,
    exportNotes: exportNotes, importNotes: importNotes, exportICS: function () { openAddToCal(all().filter(function (n) { return n.date >= ymd(today()); }).length ? all().filter(function (n) { return n.date >= ymd(today()); }) : all()); }, addToCalendar: function (id) { var n = load().filter(function (x) { return x.id === id; })[0]; if (n) openAddToCal([n]); },
    enableReminders: enableReminders, notifPerm: notifPerm,
    install: install, installState: installState, onInstallChange: onInstallChange,
    onChange: function (f) { listeners.push(f); }, toast: toast, fmtDate: fmtDate, COLORS: COLORS
  };
})();
