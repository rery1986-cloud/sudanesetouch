/* مركز الإدارة Super Admin (P2) — هيكل تنقّل موحّد فوق الوظائف الخادمية الموجودة.
   لا بيانات وهمية: كل قسم مربوط بتبويبات/دوال موجودة أصلاً في index.html،
   والقسم بلا مصدر بيانات (المرتجعات) يظهر كغير متاح بصدق.
   لا اتصال بقاعدة الإنتاج من هذه الوحدة؛ التنقّل والبحث والصلاحيات فقط. */
(function (global) {
  "use strict";

  // status: working = يعمل بمصدر خادمي موجود | partial = جزء يعمل وجزء ناقص | unavailable = واجهة صادقة بلا مصدر
  // perm: صلاحية المشرفة المطلوبة لظهور القسم؛ null = الإدارة الرئيسية فقط؛ "staff" = أي مشرفة
  var SECTIONS = [
    { id: "dashboard", group: "نظرة عامة", ar: "لوحة المؤشرات", en: "Dashboard", icon: "📊", tabs: ["summary"], perm: null, status: "working",
      source: "RPC ‏admin_overview", note: "كل رقم من الخادم؛ لا أرقام محلية أو وهمية." },
    { id: "users", group: "المستخدمون", ar: "إدارة المستخدمين", en: "Users", icon: "👥", tabs: ["clients", "providers", "merchants", "incomplete"], subs: [["clients","العملاء"],["providers","مقدمات الخدمات"],["merchants","التجار"],["incomplete","حسابات ناقصة"]], perm: "manage_providers", status: "partial",
      source: "RPC ‏admin_list_users / admin_list_incomplete", note: "اعتماد/رفض مقدمات وتجار يعمل خادمياً؛ إيقاف/تفعيل الحساب خادمياً بسبب وسجل تدقيق جاهز ومختبَر على بيئة الاختبار، ويظهر حياً بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي." },
    { id: "visitors", group: "المستخدمون", ar: "الزوار", en: "Visitors", icon: "◎", tabs: ["visitors"], perm: null, status: "working", badge: "جديد",
      source: "جلسات مجهولة بمعرف عشوائي (RPC ‏admin_visitors)", note: "دخول وخروج تقريبي وصفحات مفتوحة فقط — بلا أسماء ولا أرقام ولا مدينة ولا IP ولا ربط بحساب، ويُحذف تلقائياً بعد 90 يوماً. للإدارة العليا فقط، لا للمشرفات." },
    { id: "stores", group: "السوق", ar: "المتاجر والتجار", en: "Stores & Merchants", icon: "🏪", tabs: ["stores", "merchants"], perm: "manage_merchants", status: "working",
      source: "RPC ‏admin_list_merchants وإجراءات المتاجر الموجودة", note: "إنشاء/تعديل/اعتماد/ربط حساب من نفس الوظائف الحالية." },
    { id: "products", group: "السوق", ar: "المنتجات", en: "Products", icon: "🛍️", tabs: ["product-review", "all-products"], perm: null, status: "partial",
      source: "RPC ‏admin_list_pending_products / admin_review_product", note: "مراجعة المعلّقة تعمل؛ قائمة كل المنتجات بفلاتر وترقيم وسجل قرارات المراجعة (المراجِعة والسبب والوقت) جاهزة ومختبَرة على بيئة الاختبار، وتظهر حية بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي." },
    { id: "sales", group: "السوق", ar: "المبيعات والطلبات", en: "Sales & Orders", icon: "💰", tabs: ["sales"], perm: null, status: "working",
      source: "دفتر المبيعات الخادمي ووحدة التجارة", note: "تواصل واتساب ليس عملية بيع مؤكدة؛ المؤكد إقرار التاجر فقط." },
    { id: "returns", group: "السوق", ar: "المرتجعات", en: "Returns", icon: "↩️", tabs: ["returns"], perm: null, status: "working",
      source: "جداول المرتجعات ودوالها: admin_list_returns / admin_return_detail / admin_decide_return / admin_record_refund / admin_escalate_return",
      note: "طلب الإرجاع يبدأ من العميل، يقرر التاجر، ثم تقرر الإدارة ويُسجَّل الاسترداد يدوياً برقم مرجعي. لا تُحرَّك أموال من المنصة، ولا أرقام هواتف في أي شاشة، ولو سكت التاجر ٣ أيام يُرفع الطلب للإدارة." },
    { id: "services", group: "السوق", ar: "الخدمات والحجوزات", en: "Services & Bookings", icon: "📅", tabs: ["bookings", "providers"], perm: "manage_providers", status: "partial",
      source: "RPC ‏admin_list_bookings / admin_booking_stats", note: "الحجوزات عرض وإحصاء؛ إلغاء/إعادة جدولة إدارياً بسبب وسجل وإشعار للطرفين جاهز ومختبَر على بيئة الاختبار، ويظهر حياً بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي. مقدمات النساء لا يظهرن خارج قسمهن." },
    { id: "support", group: "التشغيل", ar: "خدمة العملاء والشكاوى", en: "Support & Complaints", icon: "🎫", tabs: ["disputes", "complaints", "reviews"], perm: "manage_reports", status: "partial",
      source: "نزاعات staff_list_disputes + شكاوى عبر تذاكر الدعم support_tickets + تقييمات", note: "إسناد التذكرة لمشرفة وأولوية وموعد SLA وشارة تأخر وعرض المتأخرات وسجل معالجة كامل جاهزة ومختبَرة على بيئة الاختبار، وتظهر حية بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي؛ قبل ذلك يبقى عرض الشكاوى الحالي كما هو." },
    { id: "marketing", group: "التشغيل", ar: "التسويق والإعلانات", en: "Marketing & Ads", icon: "📣", tabs: ["ads", "bazaars", "discounts", "coupons", "announcements", "subs"], perm: "manage_ads", status: "partial",
      source: "RPCs الإعلانات والبازارات والخصومات والاشتراكات", note: "اعتماد الإعلانات والبازارات والخصومات يعمل؛ كوبونات الحملات (إدارة وتحقق واستبدال وتتبع استخدام) والإعلانات الداخلية باستهداف العملاء/التجار/مقدمي الخدمة جاهزة ومختبَرة على بيئة الاختبار وتظهر حية بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي. الكوبون غير مربوط بإتمام الشراء بعد، والإعلان داخل المنصة فقط بلا واتساب أو SMS." },
    { id: "notifications", group: "التشغيل", ar: "الإشعارات", en: "Notifications", icon: "🔔", tabs: ["notifications"], perm: "manage_ads", status: "working",
      source: "RPC ‏admin_list_announcements / admin_create_announcement / admin_send_announcement + جدول admin_notifications + admin_get_user_detail",
      note: "إرسال إشعار داخلي لجمهور أو حفظه مسودة، وسجل ما أُرسل وعدد المستلمين، ووارد إدارة التسجيلات، وقائمة الإشعارات التلقائية. داخل المنصة فقط: لا واتساب ولا SMS ولا بريد." },
    { id: "conversations", group: "التشغيل", ar: "المحادثات", en: "Conversations", icon: "💬", tabs: ["conversations"], perm: null, status: "working",
      source: "RPC ‏admin_list_conversations و admin_conversation_messages (قراءة) + إرسال ردّ باسم الإدارة",
      note: "كل محادثات المنصة: من أرسل، إلى من، وماذا قال — بلا أرقام هواتف ولا بريد. يمكن للإدارة التدخل بردّ يظهر للطرفين بشارة «الإدارة» ولا يُرسل إلا بضغط صريح. تحتاج دالتين للقراءة في قاعدة البيانات قبل أن تعمل." },
    { id: "revenue", group: "التشغيل", ar: "الإيرادات والعمولات", en: "Revenue & Commissions", icon: "🧾", tabs: ["revenue", "settlements", "subs"], perm: null, status: "partial",
      source: "RPC ‏admin_list_revenues واشتراكات + أرصدة/تسويات التجار", note: "العمولة 0٪ حالياً؛ أرصدة التجار من الطلبات المؤكدة/المكتملة منفصلة بالعملة وتسويات مسودة/معتمدة/سُجّل دفعها يدوياً خارج المنصة مع سجل تدقيق جاهزة ومختبَرة على بيئة الاختبار وتظهر حية بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي. إقرار/تسجيل لا تحصيل: المنصة لا تنفّذ دفعاً ولا تحويلاً." },
    { id: "reports", group: "التشغيل", ar: "التقارير والتحليلات", en: "Reports & Analytics", icon: "📈", tabs: ["activity", "reports", "summary"], perm: null, status: "partial",
      source: "RPCs النشاط والملخص + تقارير مجدولة داخل المنصة وتصدير CSV بفلاتر", note: "تقارير يومية/أسبوعية تُولّد وتُحفظ داخل المنصة (cron-ready؛ تفعيل الجدولة على الإنتاج بموافقة رؤي) وتصدير CSV بفلاتر تاريخ/متجر/عملة/حالة وإجماليات منفصلة بالعملة جاهزان ومختبَران على بيئة الاختبار ويظهران حيين بعد تطبيق تحديث قاعدة الإنتاج بموافقة رؤي. لا بريد ولا واتساب؛ قمع التحويل غير موجود بعد." },
    { id: "security", group: "التشغيل", ar: "الأمن وإعدادات النظام", en: "Security & System", icon: "🛡️", tabs: ["staff"], perm: "staff", status: "partial",
      source: "دعوات/تفاصيل المشرفات الموجودة", note: "التحقق بخطوتين (MFA) متاح للإدارة والمشرفات ويُفرض تلقائياً على كل حساب بعد تسجيله فيه (دعوة قابلة للتأجيل قبل التسجيل، ورمز إلزامي بعده)؛ حماية كشف أرقام التجار حية على الإنتاج (حدّ كشف وسجل تدقيق بلا أرقام)؛ لا أرقام تجار في سجلات التدقيق." }
  ];

  var STATUS_LABEL = { working: "يعمل فعلياً", partial: "يعمل جزئياً", unavailable: "غير متاح بعد" };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function normalize(q) {
    return String(q || "").toLowerCase().replace(/[ً-ٰٟ]/g, "").replace(/ـ/g, "").trim();
  }

  function searchSections(query, sections) {
    var q = normalize(query);
    var list = sections || SECTIONS;
    if (!q) return list.slice();
    return list.filter(function (s) {
      return normalize(s.ar).indexOf(q) !== -1 || normalize(s.en).indexOf(q) !== -1 || normalize(s.id).indexOf(q) !== -1;
    });
  }

  // ظهور الأقسام: الإدارة الرئيسية ترى الكل؛ المشرفة ترى فقط ما تسمح به صلاحياتها
  // وتبويباتها المرئية فعلياً (fail-closed: دور غير معروف = لا شيء).
  function visibleSections(user, visibleTabIds) {
    if (!user) return [];
    if (user.role === "admin") return SECTIONS.slice();
    if (user.role !== "moderator") return [];
    var perms = Array.isArray(user.permissions) ? user.permissions : [];
    var tabs = Array.isArray(visibleTabIds) ? visibleTabIds : null;
    return SECTIONS.filter(function (s) {
      if (s.perm === null) return false;
      // الخادم يشترط manage_providers/manage_merchants لقوائم الاعتماد،
      // وapprove_registrations وحدها لا تفتح قسماً (وإلا ظهرت تبويبات ترد
      // «not allowed»). الاعتماد نفسه يشترط manage+approve معاً.
      if (s.perm !== "staff" && perms.indexOf(s.perm) === -1) return false;
      if (tabs && s.tabs.length && !s.tabs.some(function (t) { return tabs.indexOf(t) !== -1; })) return false;
      return true;
    });
  }

  // ملاحظة صادقة لمشرفة الاعتماد بلا صلاحية إدارة مرافقة: لا تبويبات مكسورة،
  // بل شرح أن الخادم يشترط منح manage مع approve معاً.
  function approveOnlyNote(user) {
    if (!user || user.role !== "moderator") return "";
    var perms = Array.isArray(user.permissions) ? user.permissions : [];
    if (perms.indexOf("approve_registrations") === -1) return "";
    var missing = [];
    if (perms.indexOf("manage_providers") === -1) missing.push("«مراجعة مقدمي الخدمة» (manage_providers) لاعتماد مقدمي الخدمة");
    if (perms.indexOf("manage_merchants") === -1) missing.push("«مراجعة التجار والمتاجر» (manage_merchants) لاعتماد التجار");
    if (!missing.length) return "";
    return "صلاحية «اعتماد التسجيلات» وحدها لا تكفي لفتح قوائم الاعتماد: الخادم يشترط أيضاً " +
      missing.join("، و") + ". اطلبي من الإدارة منح صلاحية الإدارة مع الاعتماد معاً.";
  }

  function sectionTabs(section, visibleTabIds) {
    if (!section) return [];
    if (!Array.isArray(visibleTabIds)) return section.tabs.slice();
    return section.tabs.filter(function (t) { return visibleTabIds.indexOf(t) !== -1; });
  }

  // كلمة البحث التي تُمرَّر لبحث جدول القسم: اسم القسم نفسه (عربي/إنجليزي/معرّف)
  // ليس كلمة بحث في الصفوف، وتمريره يفرّغ الجدول بلا سبب.
  function tableQueryFor(section, query) {
    var q = normalize(query);
    if (!section || !q) return "";
    if (q === normalize(section.ar) || q === normalize(section.en) || q === normalize(section.id)) return "";
    return String(query || "").trim();
  }

  function sectionById(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].id === id) return SECTIONS[i];
    return null;
  }

  function sectionForTab(tabId) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].tabs.indexOf(tabId) !== -1) return SECTIONS[i];
    return null;
  }

  // خصوصية النساء fail-closed: النشر العام مسموح فقط لجمهور معروف غير نسائي ورؤية عامة صريحة.
  function canPublishPublicly(provider) {
    if (!provider) return false;
    var audience = provider.audience;
    if (audience !== "men" && audience !== "all" && audience !== "general") return false;
    return provider.visibility === "public";
  }

  function statusBadge(section) {
    var cls = section.status === "working" ? "bg-emerald-100 text-emerald-800"
      : section.status === "partial" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800";
    return '<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ' + cls + '">' + esc(STATUS_LABEL[section.status] || section.status) + "</span>";
  }

  // يرسم هيكل المركز: بحث موحّد + قائمة تنقّل (جانبية على الشاشات الواسعة، أفقية قابلة للتمرير على الجوال)
  // + ترويسة القسم الحالي بحالته ومصدر بياناته بصدق. المحتوى نفسه ترسمه الوظائف الموجودة.
  function renderShell(el, opts) {
    if (!el) return null;
    opts = opts || {};
    var sections = opts.sections || SECTIONS;
    var activeId = opts.activeId || (sections[0] && sections[0].id);
    el.innerHTML =
      '<div class="glass-card p-4 sm:p-5 rounded-3xl border border-[#C89D54]/50" dir="rtl">' +
        '<div class="flex flex-wrap items-center justify-between gap-3 mb-3">' +
          '<div><h2 class="text-lg font-extrabold text-[#4A332A]">مركز الإدارة <span class="text-xs text-[#735447]" dir="ltr">Super Admin</span></h2>' +
          '<p class="text-[11px] text-[#735447]">أقسام منظمة فوق الوظائف الخادمية الحالية — بلا أرقام وهمية.</p></div>' +
          '<input type="search" data-sa-search class="w-full sm:w-72 px-3 py-2 rounded-xl bg-white border border-[#E8DACA] text-xs" placeholder="بحث إداري: قسم أو كلمة (مثال: منتجات / sales)…" aria-label="بحث إداري موحّد" />' +
        "</div>" +
        '<div class="sa-shell flex flex-col md:flex-row gap-4">' +
          '<nav data-sa-nav class="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-visible md:w-60 shrink-0 pb-1 md:pb-0 md:border-l md:border-[#E8DACA] md:pl-3" aria-label="أقسام مركز الإدارة">' +
            (function () {
              var html = "", lastGroup = null;
              sections.forEach(function (s) {
                if (s.group && s.group !== lastGroup) {
                  lastGroup = s.group;
                  html += '<div class="sa-group-label hidden md:block text-[10px] font-extrabold text-[#A08B7A] mt-3 mb-1 first:mt-0">' + esc(s.group) + "</div>";
                }
                html += '<button type="button" data-sa-section="' + esc(s.id) + '" class="sa-nav-btn whitespace-nowrap md:whitespace-normal text-right px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2">' +
                  '<span>' + esc(s.icon) + "</span><span class=\"flex-1\">" + esc(s.ar) + "</span>" +
                  (s.badge ? '<span class="px-2 py-0.5 rounded-full bg-[#F5D67B] text-[#6D5410] text-[9px] font-extrabold">' + esc(s.badge) + "</span>" : "") +
                  '<span data-sa-badge="' + esc(s.id) + '" class="hidden px-1.5 py-0.5 rounded-full bg-[#F5D67B] text-[#6D5410] text-[10px] font-extrabold"></span>' +
                  '<span class="sa-nav-id hidden md:inline text-[9px] font-normal opacity-60" dir="ltr">' + esc(s.id) + "</span></button>";
                if (Array.isArray(s.subs)) {
                  html += '<div data-sa-subs="' + esc(s.id) + '" class="hidden md:flex-col gap-0.5 pr-4">' +
                    s.subs.map(function (sub) {
                      return '<button type="button" data-sa-sub="' + esc(sub[0]) + '" data-sa-sub-section="' + esc(s.id) + '" class="text-right px-2 py-1 rounded-lg text-[11px] text-[#735447] hover:bg-[#FBF7F2]">' + esc(sub[1]) + "</button>";
                    }).join("") + "</div>";
                }
              });
              return html;
            })() +
          "</nav>" +
          '<div class="flex-1 min-w-0"><div data-sa-head></div><div data-sa-body></div></div>' +
        "</div>" +
      "</div>";

    var navBtns = Array.prototype.slice.call(el.querySelectorAll("[data-sa-section]"));
    var head = el.querySelector("[data-sa-head]");
    var body = el.querySelector("[data-sa-body]");
    var search = el.querySelector("[data-sa-search]");

    function paint() {
      navBtns.forEach(function (b) {
        var on = b.dataset.saSection === activeId;
        b.className = "sa-nav-btn whitespace-nowrap md:whitespace-normal text-right px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-2 " +
          (on ? "bg-[#6D1A36] text-white border-[#6D1A36]" : "bg-transparent text-[#4A332A] border-transparent hover:bg-[#FBF7F2]");
        if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      });
      var s = null;
      sections.forEach(function (x) { if (x.id === activeId) s = x; });
      if (!sections.length && head) {
        head.innerHTML = '<p class="text-xs text-[#735447]">لا أقسام متاحة لهذا الحساب بصلاحياته الحالية.</p>';
      } else if (s && head) {
        head.innerHTML = '<div class="flex flex-wrap items-center gap-2 mb-1"><h3 class="text-base font-extrabold text-[#4A332A]">' + esc(s.icon) + " " + esc(s.ar) +
          '</h3>' + statusBadge(s) + '<span class="text-[10px] text-[#735447]">المصدر: ' + esc(s.source) + "</span></div>" +
          '<p class="text-[11px] text-[#735447] mb-3">' + esc(s.note) + "</p>" +
          (s.id === "security"
            ? '<button type="button" data-sa-mfa class="mb-3 px-4 py-2 rounded-xl bg-[#4A332A] text-white text-xs font-extrabold">🔐 التحقق بخطوتين (MFA) لحسابي</button>'
            : "");
      }
      Array.prototype.forEach.call(el.querySelectorAll("[data-sa-subs]"), function (box) {
        var show = box.dataset.saSubs === activeId;
        box.className = (show ? "hidden md:flex" : "hidden") + " md:flex-col gap-0.5 pr-4";
      });
      var mfaBtn = head ? head.querySelector("[data-sa-mfa]") : null;
      if (mfaBtn) mfaBtn.onclick = function () {
        if (global.LamsaAdminMfa && global.LamsaAdminMfa.openManageFromGlobals) global.LamsaAdminMfa.openManageFromGlobals();
      };
    }

    function activate(id, query) {
      var s = null;
      sections.forEach(function (x) { if (x.id === id) s = x; });
      if (!s) return false;
      activeId = id;
      paint();
      if (typeof opts.onSection === "function") opts.onSection(s, body, query || "");
      return true;
    }

    navBtns.forEach(function (b) {
      b.onclick = function () { activate(b.dataset.saSection, ""); };
    });
    Array.prototype.forEach.call(el.querySelectorAll("[data-sa-sub]"), function (b) {
      b.onclick = function () {
        if (typeof opts.onSub === "function") opts.onSub(b.dataset.saSubSection, b.dataset.saSub);
        else activate(b.dataset.saSubSection, "");
      };
    });
    function setBadges(badges) {
      badges = badges || {};
      Array.prototype.forEach.call(el.querySelectorAll("[data-sa-badge]"), function (el2) {
        var n = Number(badges[el2.dataset.saBadge] || 0);
        el2.textContent = n > 0 ? String(n) : "";
        el2.className = (n > 0 ? "" : "hidden ") + "px-1.5 py-0.5 rounded-full bg-[#F5D67B] text-[#6D5410] text-[10px] font-extrabold";
      });
    }
    if (opts.badges) setBadges(opts.badges);

    if (search) {
      search.oninput = function () {
        var matches = searchSections(search.value, sections);
        var ids = matches.map(function (s) { return s.id; });
        navBtns.forEach(function (b) { b.style.display = ids.indexOf(b.dataset.saSection) !== -1 ? "" : "none"; });
      };
      search.onkeydown = function (ev) {
        if (ev.key !== "Enter") return;
        ev.preventDefault();
        var matches = searchSections(search.value, sections);
        if (matches.length) activate(matches[0].id, tableQueryFor(matches[0], search.value));
      };
    }

    paint();
    return { activate: activate, body: body, setBadges: setBadges, activeId: function () { return activeId; } };
  }

  var api = {
    SECTIONS: SECTIONS,
    STATUS_LABEL: STATUS_LABEL,
    esc: esc,
    normalize: normalize,
    searchSections: searchSections,
    visibleSections: visibleSections,
    approveOnlyNote: approveOnlyNote,
    sectionTabs: sectionTabs,
    tableQueryFor: tableQueryFor,
    sectionById: sectionById,
    sectionForTab: sectionForTab,
    canPublishPublicly: canPublishPublicly,
    statusBadge: statusBadge,
    renderShell: renderShell
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaSuperAdmin = api;
})(typeof window !== "undefined" ? window : globalThis);
