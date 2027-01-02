/* صفحات مركز الإدارة: كل قسم له رابط وصفحة خاصة: /admin/<id>
   يعمل قبل سكربت التطبيق (يوضع في أعلى الصفحة) فيحدد القسم المطلوب من الرابط،
   ثم يضيف شريط الصفحة (رجوع + عنوان + تبديل الأقسام) فوق لوحة الإدارة.
   لا يغيّر أي قسم من داخله، ولا يمسّ البيانات. */
(function (global) {
  "use strict";

  var SECTIONS = [
    { id: "dashboard", ar: "لوحة المؤشرات", tab: "summary" },
    { id: "users", ar: "إدارة المستخدمين", tab: "clients" },
    { id: "visitors", ar: "الزوار", tab: "visitors" },
    { id: "stores", ar: "المتاجر والتجار", tab: "stores" },
    { id: "products", ar: "المنتجات", tab: "product-review" },
    { id: "sales", ar: "المبيعات والطلبات", tab: "sales" },
    { id: "returns", ar: "المرتجعات", tab: "returns" },
    { id: "services", ar: "الخدمات والحجوزات", tab: "bookings" },
    { id: "support", ar: "خدمة العملاء والشكاوى", tab: "disputes" },
    { id: "conversations", ar: "المحادثات", tab: "conversations" },
    { id: "marketing", ar: "التسويق والإعلانات", tab: "ads" },
    { id: "notifications", ar: "الإشعارات", tab: "notifications" },
    { id: "revenue", ar: "الإيرادات والعمولات", tab: "revenue" },
    { id: "reports", ar: "التقارير والتحليلات", tab: "reports" },
    { id: "security", ar: "الأمن وإعدادات النظام", tab: "staff" }
  ];

  // روابط قديمة موجودة في الموقع تُفتح على قسمها
  var ALIASES = { ads: "marketing", disputes: "support", bookings: "services" };

  var byId = {};
  SECTIONS.forEach(function (s) { byId[s.id] = s; });

  function resolveSectionId(rawId) {
    var r = String(rawId || "");
    if (byId[r]) return r;
    if (ALIASES[r] && byId[ALIASES[r]]) return ALIASES[r];
    return "";
  }

  var match = /^\/admin\/([a-z0-9_-]+)\/?$/.exec(global.location.pathname || "");
  var raw = match ? match[1] : "";
  var pageId = resolveSectionId(raw);
  // رابط قسم غير معروف: رسالة واضحة بدل فتح التطبيق صامتاً بلا قسم
  var unknownId = raw && !pageId ? raw : "";

  // يُقرأ من index.html قبل بناء لوحة الإدارة
  global.__ST_ADMIN_PAGE = pageId;
  if (pageId) global.__ST_ADMIN_PAGE_TAB = byId[pageId].tab;
  global.__ST_ADMIN_PAGE_UNKNOWN = unknownId;

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function stripHtml() {
    var cur = byId[pageId];
    var links = SECTIONS.map(function (s) {
      var on = s.id === pageId;
      return '<a href="/admin/' + s.id + '" class="flex-none px-3 py-1.5 rounded-full text-[11px] font-extrabold border ' +
        (on ? "bg-[#4A332A] text-[#FBF7F2] border-[#4A332A]" : "bg-white text-[#735447] border-[#E8DACA] hover:border-[#C89D54]") +
        '">' + esc(s.ar) + "</a>";
    }).join("");
    return '<div dir="rtl" class="mb-3">' +
      '<div class="flex flex-wrap items-center justify-between gap-2 mb-2">' +
      '<a href="/dashboard" class="text-[11px] font-bold text-[#6D1A36] hover:underline">← لوحة التحكم</a>' +
      '<span class="text-[10px] text-[#735447]">مركز الإدارة · صفحة مستقلة</span></div>' +
      '<h1 class="text-lg font-extrabold text-[#4A332A] mb-1">' + esc(cur.ar) + "</h1>" +
      '<p class="text-[10px] text-[#735447] mb-2">هذه الصفحة لها رابطها الخاص: ' + esc("/admin/" + cur.id) + "</p>" +
      '<div class="flex gap-2 overflow-x-auto pb-2" style="scrollbar-width:none;-webkit-mask-image:linear-gradient(to left,#000 88%,transparent);mask-image:linear-gradient(to left,#000 88%,transparent)">' + links + "</div></div>";
  }

  function inject() {
    if (!pageId || document.getElementById("admPageStrip")) return true;
    var tabBtn = document.querySelector(".adm-ov-tab");
    if (!tabBtn) return false;
    var host = tabBtn.closest("section") || tabBtn.parentElement;
    if (!host || !host.parentElement) return false;
    var box = document.createElement("div");
    box.id = "admPageStrip";
    box.innerHTML = stripHtml();
    host.parentElement.insertBefore(box, host);
    try { document.title = byId[pageId].ar + " · مركز الإدارة"; } catch (e) {}
    return true;
  }

  function unknownHtml() {
    var links = SECTIONS.map(function (sec) {
      return '<a href="/admin/' + sec.id + '" style="display:inline-block;margin:2px;padding:6px 12px;border-radius:999px;border:1px solid #E8DACA;background:#fff;color:#735447;font-size:11px;font-weight:800;text-decoration:none">' + esc(sec.ar) + "</a>";
    }).join("");
    return '<div dir="rtl" style="max-width:720px;margin:16px auto;padding:20px;border-radius:20px;border:1px solid #C89D54;background:#FBF7F2;color:#4A332A;font-family:inherit;text-align:center">' +
      '<h1 style="font-size:18px;font-weight:800;margin:0 0 8px">هذا القسم غير موجود في مركز الإدارة</h1>' +
      '<p style="font-size:12px;color:#735447;margin:0 0 12px">الرابط <span dir="ltr" style="font-weight:800">/admin/' + esc(unknownId) + '</span> لا يطابق أي قسم معروف. اختاري قسماً من الأقسام التالية:</p>' +
      '<div>' + links + "</div></div>";
  }

  function injectUnknown() {
    if (!unknownId || document.getElementById("admUnknownSection")) return true;
    if (!document.body) return false;
    var box = document.createElement("div");
    box.id = "admUnknownSection";
    box.innerHTML = unknownHtml();
    document.body.insertBefore(box, document.body.firstChild);
    try { document.title = "قسم غير موجود · مركز الإدارة"; } catch (e) {}
    return true;
  }

  function start() {
    if (unknownId) { injectUnknown(); return; }
    if (!pageId) return;
    if (inject()) return;
    var tries = 0;
    var obs = new MutationObserver(function () {
      tries += 1;
      if (inject() || tries > 200) obs.disconnect();
    });
    try { obs.observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    setTimeout(function () { obs.disconnect(); }, 60000);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  global.LamsaAdminPages = {
    sections: SECTIONS,
    current: pageId,
    unknown: unknownId,
    resolveSectionId: resolveSectionId,
    urlFor: function (id) { return "/admin/" + id; }
  };
}(window));
