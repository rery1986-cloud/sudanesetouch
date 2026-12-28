/* G118: واجهة القسم الخاص بمقدمي الخدمة. يعتمد على RLS ودوال Supabase ولا يعلن عن الرابط في الواجهة العامة. */
(function () {
  "use strict";

  var layer = null;
  var previousRobots = null;
  var esc = window.esc || function (value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  function user() {
    try { return typeof window.currentUser === "function" ? window.currentUser() : null; } catch (e) { return null; }
  }
  function supabase() { try { return typeof supabaseClient !== "undefined" ? supabaseClient : null; } catch (e) { return null; } }
  function toast(message, type) {
    try { if (typeof window.showToast === "function") window.showToast(message, type || "error"); } catch (e) {}
  }
  function setNoindex(active) {
    var meta = document.querySelector('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "robots";
      document.head.appendChild(meta);
    }
    if (active) {
      if (previousRobots === null) previousRobots = meta.content || "";
      meta.content = "noindex,nofollow";
    } else if (previousRobots !== null) {
      meta.content = previousRobots;
      previousRobots = null;
    }
  }
  function close() {
    if (layer) layer.remove();
    layer = null;
    setNoindex(false);
    try { history.pushState(history.state || {}, "", window.location.pathname || "/"); } catch (e) {}
  }
  function shell(content) {
    return '<div class="fixed inset-0 z-[70] overflow-y-auto bg-[#FBF7F2] text-[#4A332A]" dir="rtl">'
      + '<div class="min-h-screen max-w-7xl mx-auto px-4 py-5 sm:py-8">'
      + '<div class="flex items-center justify-between gap-3 mb-6"><h1 class="text-2xl sm:text-3xl font-extrabold">قسم خاص</h1>'
      + '<button type="button" data-private-close class="px-4 py-2 rounded-xl border border-[#6D1A36] text-[#6D1A36] font-bold">إغلاق</button></div>'
      + content + '</div></div>';
  }
  function emptyState(title, text, actions) {
    return '<section class="glass-card rounded-3xl p-6 sm:p-10 max-w-2xl mx-auto text-center space-y-4">'
      + '<h2 class="text-xl font-extrabold">' + esc(title) + '</h2><p class="text-sm leading-7 text-[#735447]">' + esc(text) + '</p>'
      + '<div class="flex flex-wrap justify-center gap-2">' + actions + '</div></section>';
  }
  function bindCommon() {
    if (!layer) return;
    var closeBtn = layer.querySelector("[data-private-close]");
    if (closeBtn) closeBtn.onclick = close;
    var login = layer.querySelector("[data-private-login]");
    if (login) login.onclick = function () { try { window.showLoginModal(); } catch (e) { toast("تعذر فتح تسجيل الدخول"); } };
    var register = layer.querySelector("[data-private-register]");
    if (register) register.onclick = function () { try { window.showRegisterModal(); } catch (e) { toast("تعذر فتح إنشاء الحساب"); } };
    var support = layer.querySelector('[data-action="support"]');
    if (support) support.onclick = function () { var button = document.querySelector('[data-action="support"]'); if (button && button !== support) button.click(); };
  }
  function setContent(html) {
    if (!layer) return;
    layer.innerHTML = shell(html);
    bindCommon();
  }
  function navigateProvider(providerId) {
    var local = null;
    try {
      var dbRef = null; try { dbRef = db; } catch (e) {}
      if (dbRef && Array.isArray(dbRef.providerProfiles)) local = dbRef.providerProfiles.find(function (p) { return String(p.supabase_id) === String(providerId); });
    } catch (e) {}
    if (!local) {
      toast("تعذر فتح ملف مقدم الخدمة حالياً");
      return;
    }
    close();
    try { window.navigate("provider", { selectedProviderId: local.id }); window.scrollTo(0, 0); } catch (e) { toast("تعذر فتح الملف حالياً"); }
  }
  function providerCard(row) {
    var cats = Array.isArray(row.service_categories) ? row.service_categories.join("، ") : (row.service_categories || "");
    var rating = row.average_rating == null ? "جديد" : String(row.average_rating);
    var localId = "";
    try {
      var dbRef = null; try { dbRef = db; } catch (e) {}
      var local = dbRef && Array.isArray(dbRef.providerProfiles) ? dbRef.providerProfiles.find(function (p) { return String(p.supabase_id) === String(row.id); }) : null;
      localId = local ? String(local.id) : "";
    } catch (e) {}
    return '<article class="glass-card rounded-3xl overflow-hidden flex flex-col">'
      + '<img src="' + esc(row.avatar_url || "") + '" alt="' + esc(row.display_name || "مقدم خدمة") + '" class="w-full h-48 object-cover bg-[#F3EAE0]" onerror="this.style.display=\'none\'">'
      + '<div class="p-4 space-y-2 flex-1"><h3 class="font-extrabold text-lg">' + esc(row.display_name || "مقدم خدمة") + '</h3>'
      + '<p class="text-sm text-[#735447]">' + esc(cats || "خدمات متنوعة") + '</p>'
      + '<p class="text-sm text-[#735447]">' + esc([row.city, row.district].filter(Boolean).join(" · ") || "الموقع غير محدد") + ' · ★ ' + esc(rating) + '</p></div>'
      + (localId ? '<button type="button" data-private-provider="' + esc(row.id) + '" class="m-4 mt-0 btn-primary px-3 py-2 rounded-xl text-sm font-bold">عرض ملف مقدمة الخدمة</button>' : '')
      + '</article>';
  }
  async function loadDirectory() {
    var sb = supabase();
    if (!sb) { setContent(emptyState("قسم خاص", "تعذر الاتصال بالخدمة حالياً. حاول لاحقاً.", "")); return; }
    // عمود visibility بلا منح SELECT؛ الحماية من RLS (الخاص لا يصل إلا لصاحبة الوصول/الإدارة).
    // نطلب أعمدة ممنوحة فقط ونبقي الدليل لمقدمات النساء حصراً.
    var result = await sb.from("service_providers").select("id, display_name, bio, service_categories, city, district, avatar_url, average_rating, is_available, audience").order("display_name", { ascending: true });
    if (result.error) { setContent(emptyState("قسم خاص", "تعذر تحميل الدليل حالياً. حاول لاحقاً.", "")); return; }
    var rows = (Array.isArray(result.data) ? result.data : []).filter(function (row) { return row.audience === "women"; });
    setContent('<section class="space-y-5"><div><h2 class="text-xl font-extrabold">دليل مقدمات الخدمة</h2><p class="text-sm text-[#735447] mt-1">ملفات مقدّمات الخدمة المتاحة داخل القسم الخاص.</p></div>'
      + (rows.length ? '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">' + rows.map(providerCard).join("") + '</div>' : emptyState("لا توجد ملفات متاحة حالياً", "سيظهر الدليل عند توفر ملفات مقدّمات الخدمة.", ""))
      + '<button type="button" data-private-refresh class="px-4 py-2 rounded-xl border border-[#6D1A36] text-[#6D1A36] font-bold">تحديث</button></section>');
    layer.querySelectorAll("[data-private-provider]").forEach(function (button) { button.onclick = function () { navigateProvider(button.dataset.privateProvider); }; });
    var refresh = layer.querySelector("[data-private-refresh]");
    if (refresh) refresh.onclick = function () { window.location.reload(); };
  }
  async function renderAdmin() {
    var sb = supabase();
    if (!sb) return;
    var requests = await sb.rpc("admin_list_private_requests");
    var providers = await sb.from("service_providers").select("id, display_name, audience, service_categories").order("display_name", { ascending: true });
    var requestRows = requests.error ? [] : (requests.data || []);
    var providerRows = providers.error ? [] : (providers.data || []);
    var requestHtml = requestRows.length ? '<div class="overflow-x-auto"><table class="w-full text-sm"><thead><tr><th class="p-2 text-right">الاسم</th><th class="p-2 text-right">المدينة</th><th class="p-2 text-right">نوع الحساب</th><th class="p-2 text-right">الحالة</th><th class="p-2 text-right">التاريخ</th><th class="p-2"></th></tr></thead><tbody>'
      + requestRows.map(function (row) { return '<tr class="border-t border-[#E8DACA]"><td class="p-2">' + esc(row.full_name || "-") + '</td><td class="p-2">' + esc(row.city || "-") + '</td><td class="p-2">' + esc(row.account_type || "-") + '</td><td class="p-2">' + esc(row.status || "-") + '</td><td class="p-2">' + esc(row.requested_at ? new Date(row.requested_at).toLocaleDateString("ar-SA") : "-") + '</td><td class="p-2 whitespace-nowrap"><button type="button" data-private-decision="approved" data-private-user="' + esc(row.user_id) + '" class="text-emerald-700 font-bold ml-2">قبول</button><button type="button" data-private-decision="denied" data-private-user="' + esc(row.user_id) + '" class="text-rose-700 font-bold">رفض</button></td></tr>'; }).join("") + '</tbody></table></div>' : '<p class="text-sm text-[#735447]">لا توجد طلبات دخول حالياً.</p>';
    var AUD = { women: "خدمات نسائية — قسم النساء فقط", men: "خدمات رجالية", all: "خدمات عامة" };
    var providerHtml = providerRows.length ? '<p class="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">⚠️ الحالة الحالية للرؤية لا تُقرأ مباشرة (عمود visibility بلا منح قراءة)؛ الأزرار تضبطها صراحة عبر الخادم. «خاص/ظاهر للجميع» هنا يخص دليل القسم الخاص فقط. ظهور المقدمة في «الكل» أو الخدمات العامة يحكمه جمهور خدماتها، ومقدمات النساء لا يظهرن خارج قسم النساء. جعل ملف نسائي «ظاهراً للجميع» يُخرجه من الدليل الخاص.</p><div class="space-y-2">' + providerRows.map(function (row) {
      var cats = Array.isArray(row.service_categories) ? row.service_categories.join("، ") : (row.service_categories || "");
      var womenCats = ["henna", "makeup", "hair", "lashes", "brows", "nails", "waxing", "skincare", "bridal", "salons", "spa-relax", "women-photography"];
      var catList = Array.isArray(row.service_categories) ? row.service_categories : [row.service_categories || ""];
      var womenSpecialty = catList.some(function (c) { var v = String(c || "").trim(); return womenCats.indexOf(v) !== -1 || /(نسائي|نساء|سيدات|عروس|حناء|حنة|نقش|مكياج|رموش|حواجب|أظافر|صالونات التجميل)/.test(v); });
      var audienceKnown = row.audience === "women" || row.audience === "men" || row.audience === "all";
      // Fail-closed: unknown audience or a women specialty blocks "public".
      var isWomen = row.audience === "women" || womenSpecialty || !audienceKnown;
      return '<div class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white border border-[#E8DACA]"><span class="font-bold">' + esc(row.display_name || "مقدم خدمة")
        + ' <span class="px-2 py-0.5 rounded-full text-[11px] font-bold ' + (isWomen ? "bg-rose-100 text-rose-800" : "bg-[#F3EAE0] text-[#735447]") + '">' + esc(AUD[row.audience] || "الجمهور غير محدد") + '</span>'
        + (cats ? ' <span class="text-xs text-[#735447]">' + esc(cats) + '</span>' : '') + '</span>'
        + '<span class="flex gap-2"><button type="button" data-private-visibility="' + esc(row.id) + '" data-visibility-value="private" data-audience="' + esc(row.audience || "") + '" data-women="' + (isWomen ? "1" : "") + '" data-name="' + esc(row.display_name || "") + '" class="px-3 py-2 rounded-xl border font-bold">جعله خاصاً</button>'
        + '<button type="button" data-private-visibility="' + esc(row.id) + '" data-visibility-value="public" data-audience="' + esc(row.audience || "") + '" data-women="' + (isWomen ? "1" : "") + '" data-name="' + esc(row.display_name || "") + '" class="px-3 py-2 rounded-xl border font-bold"' + (isWomen ? " disabled" : "") + '>ظاهر للجميع' + (isWomen ? " (ممنوع للنسائي/غير محدد الجمهور)" : "") + '</button></span></div>';
    }).join("") + '</div>' : '<p class="text-sm text-[#735447]">تعذر تحميل قائمة مقدمي الخدمة.</p>';
    setContent('<div class="space-y-6"><section class="glass-card rounded-3xl p-5 space-y-4"><h2 class="text-xl font-extrabold">طلبات الدخول</h2>' + requestHtml + '</section><section class="glass-card rounded-3xl p-5 space-y-4"><h2 class="text-xl font-extrabold">رؤية مقدمات الخدمة</h2>' + providerHtml + '</section></div>');
    layer.querySelectorAll("[data-private-decision]").forEach(function (button) { button.onclick = async function () { if (!window.confirm(button.dataset.privateDecision === "approved" ? "هل تريد قبول طلب الدخول؟" : "هل تريد رفض طلب الدخول؟")) return; var r = await sb.rpc("admin_set_private_access", { p_user: button.dataset.privateUser, p_status: button.dataset.privateDecision }); if (r.error) toast("تعذر تحديث طلب الدخول"); else renderAdmin(); }; });
    layer.querySelectorAll("[data-private-visibility]").forEach(function (select) { select.onclick = async function () {
      var value = select.dataset.visibilityValue;
      if (value === "public" && (select.dataset.women === "1" || select.dataset.audience === "women" || !select.dataset.audience)) { toast("ممنوع: ملف خدمات نسائية أو غير محدد الجمهور لا يُجعل ظاهراً للجميع حفاظاً على خصوصية النساء"); renderAdmin(); return; }
      var msg = value === "public"
        ? "جعل ملف «" + (select.dataset.name || "") + "» ظاهراً للجميع يُخرجه من دليل القسم الخاص. ظهوره في «الكل»/الخدمات العامة يحكمه جمهور خدماته. متابعة؟"
        : "جعل ملف «" + (select.dataset.name || "") + "» خاصاً يُبقيه داخل دليل القسم الخاص فقط. متابعة؟";
      if (!window.confirm(msg)) { renderAdmin(); return; }
      var r = await sb.rpc("admin_set_provider_visibility", { p_provider: select.dataset.privateVisibility, p_visibility: value });
      if (r.error) { toast("تعذر تحديث رؤية الملف"); renderAdmin(); } else toast("تم تحديث رؤية الملف", "success");
    }; });
  }
  async function render() {
    var u = user();
    if (!u) {
      setContent(emptyState("قسم خاص", "هذا القسم خاص ويتطلب حساباً وموافقة الإدارة", '<button type="button" data-private-login class="btn-primary px-4 py-2 rounded-xl font-bold">تسجيل الدخول</button><button type="button" data-private-register class="px-4 py-2 rounded-xl border border-[#6D1A36] text-[#6D1A36] font-bold">إنشاء حساب</button>'));
      return;
    }
    if (u.role === "admin") { await renderAdmin(); return; }
    var sb = supabase();
    if (!sb) { setContent(emptyState("قسم خاص", "تعذر الاتصال بالخدمة حالياً. حاول لاحقاً.", "")); return; }
    var access = await sb.from("private_section_access").select("status").maybeSingle();
    if (access.error) { setContent(emptyState("قسم خاص", "تعذر قراءة حالة طلب الدخول حالياً.", "")); return; }
    var status = access.data && access.data.status;
    if (status === "approved" || u.role === "provider") { await loadDirectory(); return; }
    if (status === "pending") {
      setContent(emptyState("قسم خاص", "طلبك قيد المراجعة", '<button type="button" data-private-refresh-status class="btn-primary px-4 py-2 rounded-xl font-bold">تحديث الحالة</button>'));
      layer.querySelector("[data-private-refresh-status]").onclick = render;
      return;
    }
    if (status === "denied") {
      setContent(emptyState("قسم خاص", "لم يُقبل طلبك. تواصل مع الدعم", '<button type="button" data-action="support" class="btn-primary px-4 py-2 rounded-xl font-bold">تواصل مع الدعم</button>'));
      return;
    }
    setContent(emptyState("قسم خاص", "الدخول بموافقة الإدارة حفاظاً على الخصوصية.", '<button type="button" data-private-request class="btn-primary px-4 py-2 rounded-xl font-bold">طلب الدخول</button>'));
    layer.querySelector("[data-private-request]").onclick = async function () {
      var button = this; button.disabled = true; button.textContent = "جارٍ إرسال الطلب...";
      var result = await sb.rpc("request_private_access");
      if (result.error) { button.disabled = false; button.textContent = "طلب الدخول"; toast("تعذر إرسال طلب الدخول"); return; }
      setContent(emptyState("قسم خاص", "طلبك قيد المراجعة", '<button type="button" data-private-refresh-status class="btn-primary px-4 py-2 rounded-xl font-bold">تحديث الحالة</button>'));
      layer.querySelector("[data-private-refresh-status]").onclick = render;
    };
  }
  function open() {
    if (layer) return;
    setNoindex(true);
    layer = document.createElement("div");
    document.body.appendChild(layer);
    setContent('<div class="text-center text-sm text-[#735447]">جارٍ تحميل القسم...</div>');
    render().catch(function () { setContent(emptyState("قسم خاص", "تعذر تحميل القسم حالياً. حاول لاحقاً.", "")); });
  }
  function check() {
    try { if (new URLSearchParams(window.location.search).get("section") === "women") open(); else if (layer) close(); } catch (e) {}
  }
  window.addEventListener("popstate", check);
  document.addEventListener("DOMContentLoaded", function () { setTimeout(check, 0); });
  setTimeout(check, 0);
})();
