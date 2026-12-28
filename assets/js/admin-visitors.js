/* الزوار (مرحلة 2) — جلسات مجهولة بمعرف عشوائي مؤقت (sessionStorage).
   لا اسم ولا رقم ولا بريد ولا مدينة ولا IP ولا ربط بحساب: فقط وقت الدخول
   وآخر نشاط (خروج تقريبي)، الصفحات/العناصر المفتوحة، نوع الجهاز، مصدر
   الوصول العام، ومسجّلة نعم/لا. الحذف تلقائي بعد 90 يوماً خادمياً.
   القراءة للإدارة العليا فقط عبر RPC ‏admin_visitors. */
(function (global) {
  "use strict";
  var PAGE_AR = {
    home: "الرئيسية", explore: "مقدمات الخدمات", offers: "صفحة العروض",
    shop: "المتجر السوداني", dashboard: "لوحة الحساب", messages: "الرسائل",
    privacy: "سياسة الخصوصية", terms: "الشروط", provider: "ملف مقدمة خدمة",
    admin_ads: "صفحة الإعلانات", product: "منتج", store: "متجر", other: "صفحة أخرى"
  };
  var DEVICE_AR = { iphone: "iPhone", android: "Android", desktop: "Desktop", tablet: "Tablet", unknown: "جهاز" };
  var SOURCE_AR = { direct: "مباشر", whatsapp: "رابط واتساب", search: "بحث", social: "تواصل اجتماعي", other: "رابط خارجي" };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function sessionId() {
    try {
      var id = sessionStorage.getItem("st_visitor_session");
      if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
        id = (global.crypto && crypto.randomUUID) ? crypto.randomUUID()
          : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
              var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
            });
        sessionStorage.setItem("st_visitor_session", id);
      }
      return id;
    } catch (e) { return null; }
  }
  function device() {
    var ua = (global.navigator && navigator.userAgent) || "";
    if (/iPhone|iPod/i.test(ua)) return "iphone";
    if (/iPad|Tablet/i.test(ua)) return "tablet";
    if (/Android/i.test(ua)) return "android";
    return "desktop";
  }
  function source() {
    try {
      var ref = document.referrer || "";
      if (!ref) return "direct";
      var host = new URL(ref).hostname;
      if (host === location.hostname) return "direct";
      if (/whatsapp|wa\.me/i.test(host)) return "whatsapp";
      if (/google|bing|duckduckgo|yandex/i.test(host)) return "search";
      if (/facebook|instagram|twitter|x\.com|tiktok|snapchat|telegram/i.test(host)) return "social";
      return "other";
    } catch (e) { return "direct"; }
  }
  var clientRef = null, registeredFn = null, started = false, lastPage = null, lastPageAt = 0;
  function send(page, label) {
    try {
      var now = Date.now();
      if (page !== "__heartbeat") {
        if (page === lastPage && now - lastPageAt < 2000) return;
        lastPage = page; lastPageAt = now;
      }
      var id = sessionId();
      if (!clientRef || !id) return;
      void clientRef.rpc("log_visitor_event", {
        p_session: id, p_page: page, p_label: label || PAGE_AR[page] || page,
        p_device: device(), p_source: source(),
        p_registered: !!(registeredFn && registeredFn())
      }).then(function () {}, function () {});
    } catch (e) {}
  }
  function start(client, isRegistered) {
    clientRef = client; registeredFn = isRegistered;
    if (started) return; started = true;
    setInterval(function () {
      if (document.visibilityState === "visible") send("__heartbeat", "");
    }, 60000);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") send("__heartbeat", "");
    });
  }
  function track(page, label) { if (page) send(page, label); }

  function fmtTime(iso) {
    var d = new Date(iso); if (isNaN(d)) return "-";
    return d.toLocaleTimeString("ar-SA-u-nu-latn", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ":" + String(s).padStart(2, "0");
  }
  function sessionState(s) {
    var last = new Date(s.last_seen_at).getTime();
    if (Date.now() - last < 5 * 60000) return ["مفتوحة", "bg-[#EFE0C3] text-[#735447]"];
    var dur = (last - new Date(s.started_at).getTime()) / 1000;
    if (s.page_count <= 1 && dur < 60) return ["مغادرة سريعة", "bg-amber-100 text-amber-800"];
    if (s.is_registered) return ["مسجّلة", "bg-emerald-100 text-emerald-800"];
    return ["انتهت", "bg-[#F3EAE0] text-[#735447]"];
  }

  var state = { days: 1, filter: "all", data: null, selected: null };
  function render(body, client, showToast) {
    body.innerHTML = '<p class="text-xs text-[#735447]">جاري تحميل الزوار…</p>';
    return load(body, client, showToast);
  }
  function load(body, client, showToast) {
    return client.rpc("admin_visitors", { p_days: state.days, p_filter: state.filter }).then(function (r) {
      if (r.error) {
        body.innerHTML = '<div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs space-y-2">' +
          '<strong class="text-sm text-[#4A332A]">الزوار غير متاحين بعد</strong>' +
          '<p>تظهر الجلسات المجهولة هنا بعد تطبيق تحديث قاعدة البيانات ونشر التتبع. لا أرقام وهمية قبل ذلك.</p>' +
          '<p class="text-[#735447]">' + esc(r.error.message) + "</p></div>";
        return;
      }
      state.data = r.data || {};
      if (!state.selected && state.data.sessions && state.data.sessions.length)
        state.selected = state.data.sessions[0].session_id;
      paint(body, client, showToast);
    });
  }
  function paint(body, client, showToast) {
    var d = state.data || {}, sum = d.summary || {}, sessions = d.sessions || [];
    var chip = function (days, label) {
      var on = state.days === days;
      return '<button type="button" data-vis-days="' + days + '" class="px-4 py-2 rounded-full text-xs font-extrabold border ' +
        (on ? "bg-[#6D1A36] text-white border-[#6D1A36]" : "bg-white text-[#4A332A] border-[#E8DACA]") + '">' + label + "</button>";
    };
    var fchip = function (f, label) {
      var on = state.filter === f;
      return '<button type="button" data-vis-filter="' + f + '" class="px-4 py-2 rounded-full text-xs font-extrabold border ' +
        (on ? "bg-[#6D1A36] text-white border-[#6D1A36]" : "bg-white text-[#4A332A] border-[#E8DACA]") + '">' + label + "</button>";
    };
    var card = function (t, v, sub) {
      return '<div class="p-4 rounded-3xl bg-white border border-[#E8DACA]"><div class="text-[11px] text-[#735447]">' + t +
        '</div><div class="text-2xl font-extrabold text-[#4A332A] mt-1">' + v + '</div>' +
        (sub ? '<div class="text-[11px] text-emerald-700 mt-1">' + sub + "</div>" : "") + "</div>";
    };
    var sel = sessions.filter(function (s) { return s.session_id === state.selected; })[0] || sessions[0];
    var rows = sessions.map(function (s) {
      var st = sessionState(s);
      var dur = (new Date(s.last_seen_at) - new Date(s.started_at)) / 1000;
      var lastEv = (s.events || [])[s.events.length - 1];
      return '<tr data-vis-session="' + esc(s.session_id) + '" class="border-t border-[#E8DACA] cursor-pointer hover:bg-[#FBF7F2] ' +
        (sel && s.session_id === sel.session_id ? "bg-[#FFF8E7]" : "") + '">' +
        '<td class="p-2 whitespace-nowrap">' + fmtTime(s.started_at) + '</td>' +
        '<td class="p-2 whitespace-nowrap">' + fmtTime(s.last_seen_at) + '</td>' +
        '<td class="p-2 whitespace-nowrap">' + fmtDur(dur) + '</td>' +
        '<td class="p-2">' + esc(s.page_count) + '</td>' +
        '<td class="p-2">' + esc(lastEv ? (lastEv.label || PAGE_AR[lastEv.page] || lastEv.page) : (PAGE_AR[s.last_page] || s.last_page)) + '</td>' +
        '<td class="p-2" dir="ltr">' + esc(DEVICE_AR[s.device] || s.device) + '</td>' +
        '<td class="p-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + st[1] + '">' + st[0] + "</span></td></tr>";
    }).join("");
    var journey = sel ? (function () {
      var dur = (new Date(sel.last_seen_at) - new Date(sel.started_at)) / 1000;
      var evs = (sel.events || []).map(function (e) {
        return '<div class="flex gap-3"><div class="flex flex-col items-center"><span class="w-2.5 h-2.5 rounded-full bg-[#C89D54] mt-1"></span><span class="flex-1 w-px bg-[#E8DACA]"></span></div>' +
          '<div class="pb-4"><div class="text-[11px] text-[#735447]">' + fmtTime(e.at) + '</div>' +
          '<div class="text-xs font-extrabold text-[#4A332A]">' + esc(e.label || PAGE_AR[e.page] || e.page) + "</div></div></div>";
      }).join("");
      return '<div class="p-4 rounded-3xl bg-white border border-[#E8DACA]">' +
        '<h4 class="text-sm font-extrabold text-[#4A332A]">جلسة ' + fmtTime(sel.started_at) + " · " +
        (sel.is_registered ? "زائرة مسجّلة" : "زائرة غير مسجّلة") + " · " + esc(DEVICE_AR[sel.device] || sel.device) + "</h4>" +
        '<p class="text-[11px] text-[#735447] mt-1">معرّف الجلسة: <span dir="ltr">' + esc(String(sel.session_id).slice(0, 8)) + "…</span></p>" +
        '<div class="grid grid-cols-2 gap-y-2 text-xs mt-3">' +
        "<span class=\"text-[#735447]\">الدخول</span><span>" + fmtTime(sel.started_at) + "</span>" +
        "<span class=\"text-[#735447]\">الخروج (تقريبي)</span><span>" + fmtTime(sel.last_seen_at) + "</span>" +
        "<span class=\"text-[#735447]\">المدة</span><span>" + fmtDur(dur) + "</span>" +
        "<span class=\"text-[#735447]\">الصفحات</span><span>" + esc(sel.page_count) + "</span>" +
        "<span class=\"text-[#735447]\">وصلت من</span><span>" + esc(SOURCE_AR[sel.source] || sel.source) + "</span></div>" +
        '<div class="text-[11px] font-extrabold text-[#735447] mt-4 mb-2">مسار الجلسة</div>' +
        (evs || '<p class="text-xs text-[#735447]">لا صفحات مسجلة.</p>') +
        '<p class="text-[10px] text-[#735447] bg-[#FFF8E7] border border-[#E8DACA] rounded-xl p-2 mt-2">لا تُحفظ أسماء ولا أرقام ولا عناوين IP. معرّف عشوائي للجلسة فقط، ويُحذف تلقائياً بعد 90 يوماً.</p></div>';
    })() : '<div class="p-4 rounded-3xl bg-white border border-[#E8DACA] text-xs text-[#735447]">لا جلسات بعد في هذه الفترة. تظهر أول جلسة عند أول زيارة بعد التفعيل.</div>';

    body.innerHTML =
      '<div class="flex flex-wrap items-center gap-2 mb-3">' +
        chip(1, "اليوم") + chip(7, "٧ أيام") + chip(30, "٣٠ يوماً") +
        '<span class="mx-1 text-[#E8DACA]">|</span>' + fchip("all", "الكل") + fchip("registered", "مسجّلون") + fchip("anon", "غير مسجّلين") +
        '<button type="button" data-vis-csv class="mr-auto px-4 py-2 rounded-full bg-white border border-[#E8DACA] text-xs font-extrabold text-[#4A332A]">تصدير CSV</button>' +
      "</div>" +
      '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">' +
        card("زوار الفترة", esc(sum.sessions || 0), esc(sum.anon_sessions || 0) + " غير مسجّل · " + esc(sum.online_now || 0) + " الآن") +
        card("متوسط مدة الجلسة", fmtDur(sum.avg_duration_sec), "دقيقة") +
        card("صفحات لكل جلسة", esc(sum.avg_pages || 0), "") +
        card("خرجوا بلا تفاعل", esc(sum.bounce_pct || 0) + "%", "صفحة واحدة") +
      "</div>" +
      '<div class="grid lg:grid-cols-5 gap-3 items-start">' +
        '<div class="lg:col-span-3 p-4 rounded-3xl bg-white border border-[#E8DACA] overflow-x-auto">' +
          '<h4 class="text-sm font-extrabold text-[#4A332A]">الجلسات</h4>' +
          '<p class="text-[11px] text-[#735447] mb-2">اضغطي على أي جلسة لعرض مسارها التفصيلي</p>' +
          (sessions.length
            ? '<table class="w-full text-[11px] text-right"><thead><tr class="text-[#735447]"><th class="p-2">الدخول</th><th class="p-2">الخروج</th><th class="p-2">المدة</th><th class="p-2">الصفحات</th><th class="p-2">آخر صفحة</th><th class="p-2">الجهاز</th><th class="p-2">الحالة</th></tr></thead><tbody>' + rows + "</tbody></table>"
            : '<p class="text-xs text-[#735447]">لا توجد جلسات في هذه الفترة بعد.</p>') +
        "</div>" +
        '<div class="lg:col-span-2">' + journey + "</div>" +
      "</div>";

    body.querySelectorAll("[data-vis-days]").forEach(function (b) {
      b.onclick = function () { state.days = Number(b.dataset.visDays); state.selected = null; void load(body, client, showToast); };
    });
    body.querySelectorAll("[data-vis-filter]").forEach(function (b) {
      b.onclick = function () { state.filter = b.dataset.visFilter; state.selected = null; void load(body, client, showToast); };
    });
    body.querySelectorAll("[data-vis-session]").forEach(function (row) {
      row.onclick = function () { state.selected = row.dataset.visSession; paint(body, client, showToast); };
    });
    var csvBtn = body.querySelector("[data-vis-csv]");
    if (csvBtn) csvBtn.onclick = function () { exportCsv(sessions); if (showToast) showToast("تم تصدير جلسات الزوار"); };
  }
  function exportCsv(sessions) {
    var lines = [["session", "started_at", "last_seen_at", "duration_sec", "pages", "device", "source", "registered", "last_page"]];
    sessions.forEach(function (s) {
      lines.push([s.session_id, s.started_at, s.last_seen_at,
        Math.round((new Date(s.last_seen_at) - new Date(s.started_at)) / 1000),
        s.page_count, s.device, s.source, s.is_registered ? "yes" : "no", s.last_page]);
    });
    var csv = lines.map(function (r) {
      return r.map(function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "visitors.csv"; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  // بطاقات لوحة المؤشرات كالرسمة (أرقام حقيقية من admin_dashboard_extras)
  function renderExtras(el, client, overview) {
    if (!el || !client) return Promise.resolve();
    return client.rpc("admin_dashboard_extras").then(function (r) {
      if (r.error || !r.data) { el.innerHTML = ""; return; }
      var x = r.data, o = overview || {};
      var card = function (t, v, sub, highlight) {
        return '<div class="p-4 rounded-3xl bg-white border ' + (highlight ? "border-[#C89D54]" : "border-[#E8DACA]") + '">' +
          '<div class="text-[11px] text-[#735447]">' + t + '</div><div class="text-2xl font-extrabold text-[#4A332A] mt-1">' + v + "</div>" +
          (sub ? '<div class="text-[11px] mt-1 ' + (highlight ? "text-amber-700" : "text-emerald-700") + '">' + sub + "</div>" : "") + "</div>";
      };
      var days = x.visits_7d || [], mx = Math.max(1, Math.max.apply(null, days.map(function (d) { return Number(d.sessions) || 0; }).concat([1])));
      var dow = function (s) { var d = new Date(s + "T00:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("ar-SA", { weekday: "long" }); };
      var chart = days.length ? '<div class="flex items-end gap-2 h-36 mt-3">' + days.map(function (d) {
        var h = Math.max(3, Math.round(110 * (Number(d.sessions) || 0) / mx));
        return '<div class="flex-1 text-center"><div class="text-[10px] font-bold text-[#735447]">' + esc(d.sessions) + '</div>' +
          '<div class="rounded-t-xl mx-auto w-full max-w-[52px]" style="height:' + h + 'px;background:linear-gradient(180deg,#C89D54,#6D1A36)"></div>' +
          '<div class="text-[10px] text-[#735447] mt-1">' + esc(dow(d.day)) + "</div></div>";
      }).join("") + "</div>" : '<p class="text-xs text-[#735447] mt-2">لا زيارات مسجلة بعد.</p>';
      var top = (x.top_today || []).length ? (x.top_today || []).map(function (t) {
        return '<div class="flex justify-between py-2 border-t border-[#E8DACA] text-xs"><span class="font-bold text-[#4A332A]">' + esc(t.label) + '</span><span class="text-[#735447]">' + esc(t.n) + " فتحة</span></div>";
      }).join("") : '<p class="text-xs text-[#735447] mt-2">لا صفحات مفتوحة اليوم بعد.</p>';
      var statusAr = { pending_confirmation: "بانتظار التاجر", confirmed: "مؤكد", completed: "مكتمل", recorded: "مسجل", cancelled: "ملغي", refunded: "مسترد" };
      var orders = (x.latest_orders || []).length ? '<div class="overflow-x-auto"><table class="w-full text-[11px] text-right"><thead><tr class="text-[#735447]"><th class="p-2">الطلب</th><th class="p-2">المتجر</th><th class="p-2">الحالة</th><th class="p-2">المبلغ</th><th class="p-2">الوقت</th></tr></thead><tbody>' +
        (x.latest_orders || []).map(function (ord) {
          return '<tr class="border-t border-[#E8DACA]"><td class="p-2">#' + esc(ord.sale_number) + '</td><td class="p-2 font-bold">' + esc(ord.store_name) +
            '</td><td class="p-2"><span class="px-2 py-0.5 rounded-full bg-[#FFF1C7] text-[#8A641E] font-extrabold">' + esc(statusAr[ord.status] || ord.status) + '</span></td>' +
            '<td class="p-2">' + esc(ord.total_amount) + " " + esc(ord.currency) + '</td><td class="p-2">' + fmtTime(ord.created_at) + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<p class="text-xs text-[#735447] mt-2">لا طلبات بعد.</p>';
      el.innerHTML =
        '<div class="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-3">' +
          card("زوار اليوم", esc(x.visitors_today || 0), esc(x.anon_today || 0) + " غير مسجّل") +
          card("جلسات الآن", esc(x.online_now || 0), "متوسط " + fmtDur(x.avg_duration_sec) + " د") +
          card("مستخدمون مسجّلون", esc(o.users_total || 0), "") +
          card("إعلانات بانتظار الاعتماد", esc((o.ads_by_status || {}).pending || 0), "تحتاج قرار", true) +
          card("طلبات اليوم", esc(x.orders_today || 0), esc(x.orders_need_followup || 0) + " بحاجة متابعة") +
        "</div>" +
        '<div class="grid lg:grid-cols-5 gap-3 mb-3 items-start">' +
          '<div class="lg:col-span-3 p-4 rounded-3xl bg-white border border-[#E8DACA]"><strong class="text-sm text-[#4A332A]">الزيارات آخر 7 أيام</strong><p class="text-[11px] text-[#735447]">جلسات فريدة في اليوم</p>' + chart + "</div>" +
          '<div class="lg:col-span-2 p-4 rounded-3xl bg-white border border-[#E8DACA]"><strong class="text-sm text-[#4A332A]">أكثر ما يُفتح اليوم</strong><p class="text-[11px] text-[#735447]">صفحات وعناصر</p>' + top + "</div>" +
        "</div>" +
        '<div class="p-4 rounded-3xl bg-white border border-[#E8DACA] mb-3"><strong class="text-sm text-[#4A332A]">آخر الطلبات</strong><p class="text-[11px] text-[#735447]">مصدر: دفتر المبيعات الخادمي</p>' + orders + "</div>";
    }).catch(function () { el.innerHTML = ""; });
  }

  var api = { start: start, track: track, render: render, renderExtras: renderExtras,
              PAGE_AR: PAGE_AR, sessionState: sessionState, fmtDur: fmtDur };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaVisitors = api;
})(typeof window !== "undefined" ? window : globalThis);
