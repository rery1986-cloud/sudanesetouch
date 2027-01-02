    const SERVICE_TAB_CATEGORIES = {
      women: new Set(["henna", "makeup", "hair", "lashes", "brows", "nails", "waxing", "skincare", "bridal", "salons", "spa-relax", "women-photography"]),
      men: new Set(["mens-hair-beard", "grooming", "mens-skincare", "massage", "men-moroccan-bath", "men-nails", "men-personal-care", "men-photography"]),
      general: new Set(["delivery", "shipping", "photography", "events", "medical", "transport-moving", "home-maintenance", "cars", "professional", "education", "commercial", "care-help", "cleaning"])
    };
    const SERVICE_TAB_LABELS = { general: "خدمات عامة", men: "خدمات رجال", women: "خدمات نساء" };
    function serviceTabForSlug(slug) {
      if (SERVICE_TAB_CATEGORIES.women.has(slug)) return "women";
      if (SERVICE_TAB_CATEGORIES.men.has(slug)) return "men";
      if (SERVICE_TAB_CATEGORIES.general.has(slug)) return "general";
      return "general";
    }
    function isWomenSpecialtyName(value) {
      const v = String(value || "").trim().replace(/[أإآٱ]/g, "ا");
      if (/(رجالي|رجال|للعريس|العريس|حلاقة|لحية)/.test(v)) return false;
      return /(نسائي|نساء|سيدات|للمرأة|للنساء|عروس|عرائس|حناء|حنه|حنة|نقش|مكياج|ميكب|رموش|حواجب|ضفائر|مشاط|اظافر|أظافر|مانيكير|بديكير|ازالة الشعر|إزالة الشعر|شيل جسم|صالونات التجميل|عناية بالبشرة|عنايه بالبشره)/.test(v);
    }
    function serviceTabForService(service) {
      if (service && service.audience === "women") return "women";
      if (service && service.audience === "men") return "men";
      const rawCategory = service && service.category ? String(service.category).trim() : "";
      if (isWomenSpecialtyName(rawCategory)) return "women";
      const cat = db.categories.find(c => Number(c.id) === Number(service && service.category_id));
      const rawSlug = service && service.category ? String(service.category).trim() : "";
      const knownSlug = SERVICE_TAB_CATEGORIES.women.has(rawSlug) || SERVICE_TAB_CATEGORIES.men.has(rawSlug) || SERVICE_TAB_CATEGORIES.general.has(rawSlug);
      return serviceTabForSlug(knownSlug ? rawSlug : ((cat && cat.slug) || rawSlug));
    }
    function serviceIsWomenOnly(service) {
      return !!service && (service.audience === "women" || serviceTabForService(service) === "women");
    }
    function providerIsWomenOnly(provider) {
      if (!provider) return false;
      if (provider.audience === "women" || provider.service_audience === "women") return true;
      const specialties = Array.isArray(provider.specialties) ? provider.specialties : [];
      const womenSpecialty = specialties.some(name => {
        const value = String(name || "").trim();
        const cat = db.categories.find(c => String(c.name_ar || "") === value);
        return isWomenSpecialtyName(value) || SERVICE_TAB_CATEGORIES.women.has(value) || (!!cat && serviceTabForSlug(cat.slug) === "women");
      });
      if (womenSpecialty) return true;
      const ownServices = db.services.filter(s => s.provider_id === provider.id && s.supabase_id);
      return ownServices.length > 0 && ownServices.every(serviceIsWomenOnly);
    }
    // حماية خصوصية النساء: إعلان الشريط العام لا يستهدف ملف مقدمة نسائية أبداً.
    function adTargetsWomenProvider(targetType, targetValue) {
      if (targetType !== "provider" || !String(targetValue || "").trim()) return false;
      const target = db.providerProfiles.find(x => String(x.id) === String(targetValue).trim() || String(x.supabase_id || "") === String(targetValue).trim());
      // Fail-closed: an unknown provider target is blocked until verified.
      return !target || providerIsWomenOnly(target);
    }
    function adMetaTargetsWomenProvider(meta) {
      const m = meta || {};
      if (adTargetsWomenProvider(m.target_type, m.target_value)) return true;
      if (m.owner_kind === "provider" && String(m.owner_ref || "").trim()) return adTargetsWomenProvider("provider", m.owner_ref);
      return false;
    }
    function servicesVisibleInExploreTab(provider, services, tab) {
      const owned = (services || []).filter(s => s.provider_id === provider.id && s.supabase_id);
      const womenProvider = providerIsWomenOnly(provider);
      if (womenProvider && tab !== "women") return [];
      return owned.filter(s => {
        if (tab === "women") return womenProvider ? s.audience !== "men" : serviceIsWomenOnly(s);
        if (serviceIsWomenOnly(s)) return false;
        if (tab === "all") return serviceTabForService(s) === "men" || serviceTabForService(s) === "general";
        return serviceTabForService(s) === tab;
      });
    }
    function normalizeProviderName(value) {
      return String(value || "").trim().toLowerCase().replace(/[أإآٱ]/g, "ا").replace(/[ؤ]/g, "و").replace(/[ئ]/g, "ي").replace(/\s+/g, " ");
    }
    function providerHasPhoto(p) {
      const src = String(p && p.avatar_url || "").trim();
      return !!src && !/assets\/hero\.jpg$/.test(src);
    }
    function providerTabsAndCategories(p, services) {
      const tabs = new Set();
      const categoryIds = new Set();
      if (providerIsWomenOnly(p)) tabs.add("women");
      (services || []).forEach(s => {
        const tab = serviceTabForService(s);
        tabs.add(tab);
        if (s.category_id != null) categoryIds.add(Number(s.category_id));
      });
      (Array.isArray(p && p.specialties) ? p.specialties : []).forEach(name => {
        const cat = db.categories.find(c => String(c.name_ar || "") === String(name || ""));
        if (cat) { tabs.add(serviceTabForSlug(cat.slug)); categoryIds.add(Number(cat.id)); }
      });
      if (!tabs.size) tabs.add("general");
      return { tabs, categoryIds };
    }
    function bindServiceCategoryGroups() {
      document.querySelectorAll('form [name="service_category"]').forEach(function (el) {
        const form = el.closest("form");
        const grid = el.closest(".grid");
        if (!form || !grid || grid.dataset.serviceGroupsBound === "1") return;
        const labels = Array.from(grid.querySelectorAll("label")).filter(label => label.querySelector('[name="service_category"]'));
        if (!labels.length) return;
        const groups = { women: [], men: [], general: [] };
        labels.forEach(function (label) {
          const input = label.querySelector('[name="service_category"]');
          const cat = db.categories.find(c => String(c.name_ar) === String(input && input.value));
          groups[serviceTabForSlug(cat && cat.slug)].push(label);
        });
        grid.innerHTML = "";
        ["women", "men", "general"].forEach(function (key) {
          if (!groups[key].length) return;
          const heading = document.createElement("div");
          heading.className = "col-span-full pt-2 text-sm font-extrabold text-[#4A332A] border-b border-[#E8DACA] pb-1";
          heading.textContent = SERVICE_TAB_LABELS[key];
          grid.appendChild(heading);
          groups[key].forEach(label => grid.appendChild(label));
        });
        grid.dataset.serviceGroupsBound = "1";
      });
    }


    // =========================================================================
    // 4. EXPLORE / SEARCH VIEW
    // =========================================================================
    function renderExplore() {
      const f = appState.filters;
      const dr = (appState.fdraft && appState.fdraft.base === JSON.stringify(f)) ? appState.fdraft.v : f;
      const results = db.providerProfiles.filter(p => {
        const u = db.users.find(x => x.id === p.user_id);
        if (p.approval_status !== "approved" || !(coreSyncSucceeded ? p.supabase_id : (p.is_demo || (u ? u.is_active : !!p.supabase_id))) || p.subscription_paused || p.is_store_provider) return false;
        const pCountry = p.country || getCountryByCity(p.city);
        if (f.country && pCountry !== f.country) return false;
        if (f.city && p.city !== f.city) return false;
        if (f.district && normDistrict(p.district) !== f.district) return false;
        if (f.minRating && p.avg_rating < Number(f.minRating)) return false;
        const allProviderServices = db.services.filter(s => s.provider_id === p.id && s.supabase_id);
        const liveSvcs = servicesVisibleInExploreTab(p, allProviderServices, appState.serviceTab)
          .filter(s => !window.audienceMatches || window.audienceMatches(s));
        if (appState.serviceTab !== "women" && providerIsWomenOnly(p)) return false;
        const { tabs, categoryIds } = providerTabsAndCategories(p, liveSvcs);
        if (appState.serviceTab === "all" ? !(tabs.has("men") || tabs.has("general")) : !tabs.has(appState.serviceTab)) return false;
        if (f.categoryId && !categoryIds.has(Number(f.categoryId))) return false;
        if (f.maxPrice && !liveSvcs.some(s => s.price_sar <= Number(f.maxPrice))) return false;
        if (f.q) {
          const q = f.q.toLowerCase();
          const inProfile = String(p.display_name || "").toLowerCase().includes(q) || String(p.bio || "").toLowerCase().includes(q);
          const inSvcs = liveSvcs.some(s => String(s.title || "").toLowerCase().includes(q));
          if (!inProfile && !inSvcs) return false;
        }
        return true;
      }).sort((a, b) => (b.is_promoted ? 1 : 0) - (a.is_promoted ? 1 : 0));
      const activeServiceCategories = db.categories.filter(c => c.is_active && (appState.serviceTab === "all" ? serviceTabForSlug(c.slug) !== "women" : serviceTabForSlug(c.slug) === appState.serviceTab));

      return `
        <style>
          .service-category-strip,.service-filter-scroll{overflow-x:auto;scrollbar-width:none;-ms-overflow-style:none}
          .service-category-strip::-webkit-scrollbar,.service-filter-scroll::-webkit-scrollbar{display:none}
          .service-category-strip{display:flex;flex-wrap:nowrap;gap:.5rem;scroll-snap-type:x mandatory;padding:.25rem 0}
          .service-filter-scroll{min-width:0;scroll-snap-type:x mandatory}
          .service-filter-row{display:flex;flex-wrap:nowrap;align-items:center;gap:.5rem;min-width:max-content}
          .service-filter-field{width:130px;min-width:130px;height:40px;scroll-snap-align:start}
          .service-filter-name{width:180px;min-width:180px}
          .service-filter-action,.service-filter-clear{scroll-snap-align:start;white-space:nowrap}
          @media (min-width:1024px){.service-filter-scroll{overflow:visible}.service-filter-row{min-width:0;width:100%}.service-filter-field{width:auto;min-width:0;flex:1}.service-filter-name{min-width:130px;flex:1.5}.service-filter-action,.service-filter-clear{flex:0 0 auto}}
        </style>
        <section class="max-w-7xl mx-auto px-4 py-8 space-y-6">
          <div class="glass-card p-5 rounded-3xl space-y-4">
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3" role="tablist" aria-label="تبويبات الخدمات">
              ${[
                { key: "all", icon: "🌍", title: "الكل", desc: "الخدمات الرجالية والعامة" },
                { key: "women", icon: "🌸", title: "خدمات نسائية", desc: "حناء ونقش وشعر ومكياج وعناية بالبشرة" },
                { key: "men", icon: "💈", title: "خدمات رجالية", desc: "حلاقة ومساج وتجهيز عريس" },
                { key: "general", icon: "🌍", title: "خدمات عامة", desc: "توصيل وشحن وتصوير وتجهيز مناسبات وطب وتجميل" }
              ].map(tab => `<button type="button" role="tab" data-service-tab="${tab.key}" class="glass-card min-w-0 rounded-2xl p-2.5 sm:p-4 text-right transition border-2 ${appState.serviceTab === tab.key ? "border-[#C89D54] bg-[#F8E8E5]" : "border-transparent"}" aria-selected="${appState.serviceTab === tab.key ? "true" : "false"}"><span class="block text-lg sm:text-2xl mb-1">${tab.icon}</span><strong class="block text-[11px] sm:text-sm font-extrabold text-[#4A332A]">${tab.title}</strong><span class="block mt-1 text-[9px] sm:text-xs leading-4 text-[#735447]" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${tab.desc}</span></button>`).join("")}
            </div>
            <div class="service-category-strip" dir="rtl" aria-label="تصنيفات هذا القسم">
              ${activeServiceCategories.length ? activeServiceCategories.map(c => `<button type="button" data-service-category="${c.id}" aria-pressed="${Number(dr.categoryId) === Number(c.id) ? "true" : "false"}" class="service-category-chip snap-start shrink-0 w-[102px] rounded-2xl p-2 text-center border-2 transition ${Number(dr.categoryId) === Number(c.id) ? "border-[#C89D54] bg-[#F8E8E5]" : "border-transparent bg-[#FBF7F2]"}"><span class="flex items-center justify-center w-full aspect-square rounded-xl bg-[#F3EAE0] text-3xl" aria-hidden="true">${esc(c.icon || "✨")}</span><span class="block mt-1 text-[11px] leading-4 font-bold text-[#4A332A]" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(c.name_ar)}</span></button>`).join("") : '<span class="text-xs text-[#735447]">لا توجد تصنيفات مضافة لهذا القسم بعد.</span>'}
            </div>
            <div class="service-filter-card-title text-sm font-bold text-[#735447]">البحث وتصفية مقدمي الخدمات</div>
            <div class="service-filter-scroll" dir="rtl">
              <div class="service-filter-row">
              <select id="fltCountry" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs font-semibold">
                ${renderCountryOptions(dr.country, true)}
              </select>
              <select id="fltCity" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs">
                ${renderCityOptions(dr.country || "", dr.city, true)}
              </select>
              <select id="fltDistrict" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs">
            <option value="">كل الأحياء</option>
            ${(dr.city ? districtOptionsFor(dr.city) : Array.from(new Set(db.providerProfiles.filter(x => x.approval_status === "approved" && x.district).map(x => normDistrict(x.district)))).sort()).map(d => `<option value="${esc(d)}" ${dr.district === d ? "selected" : ""}>${esc(d)}</option>`).join("")}
          </select>
          <select id="fltCat" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs">
                <option value="">كل التصنيفات</option>
                ${db.categories.filter(c => c.is_active && (appState.serviceTab === "all" ? serviceTabForSlug(c.slug) !== "women" : serviceTabForSlug(c.slug) === appState.serviceTab)).map(c => `<option value="${c.id}" ${Number(dr.categoryId) === c.id ? "selected" : ""}>${c.name_ar}</option>`).join("")}
              </select>
              <select id="fltRating" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs">
                <option value="">كل التقييمات</option>
                <option value="4.5" ${dr.minRating === "4.5" ? "selected" : ""}>4.5 نجوم فأعلى</option>
                <option value="4" ${dr.minRating === "4" ? "selected" : ""}>4.0 نجوم فأعلى</option>
              </select>
              <input id="fltQ" type="text" value="${esc(dr.q)}" placeholder="اسم مقدم الخدمة أو الخدمة..." class="service-filter-field service-filter-name px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs" />
              <input id="fltPrice" type="number" value="${dr.maxPrice}" placeholder="أقصى سعر (${getCountryObj(db.selectedCountry || "SA").currency})" class="service-filter-field px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-xs" />
              <button id="searchNowBtn" aria-label="بحث في مقدمي الخدمات" class="btn-primary service-filter-action px-4 py-2 rounded-xl text-xs font-bold">🔍</button>
              <button id="clearFiltersBtn" class="service-filter-clear text-[#B3746E] font-bold text-xs hover:underline">مسح</button>
              </div>
            </div>
            <div class="flex items-center justify-between text-xs text-[#735447]">
              <span>النتائج المطابقة: <strong>${results.length}</strong> مقدم خدمة معتمد</span>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            ${results.length ? results.map(renderProviderCard).join("") : `<div class="col-span-full text-center py-12 glass-card rounded-3xl text-[#735447]"><p class="font-bold">لا يوجد مقدمو خدمة في هذا القسم بعد، وسنضيفهم قريباً.</p><span class="block mt-2 text-xs">جرّب تبويباً آخر أو عد لاحقاً.</span></div>`}
          </div>
        </section>
      `;
    }

    // =========================================================================
    function providerPhoto(p) {
      const own = p && p.avatar_url ? String(p.avatar_url) : "";
      if (own && !/assets\/hero\.jpg$/.test(own)) return own;
      const svcT = (db.services || []).filter(s => p && s.provider_id === p.id).map(s => (s.title || "") + " " + (((db.categories || []).find(c => c.id === s.category_id) || {}).slug || "")).join(" ");
      const t = ((p && p.specialties) || []).join(" ") + " " + (p ? (p.specialty_title || "") + " " + (p.display_name || "") + " " + (p.bio || "") : "") + " " + svcT;
      if (/رموش|حواجب|مكياج|عرائس|lashes|brows|makeup|bridal/i.test(t)) return ASSETS.makeup;
      if (/حنة|حنه|نقش|حناء|henna|تاتو/i.test(t)) return ASSETS.henna;
      if (/شعر|ضفائر|ضفير|جدائل|تسريح|hair/i.test(t)) return ASSETS.hair;
      if (/أظافر|اظافر|مانيكير|بديكير|nails/i.test(t)) return ASSETS.nails;
      return ASSETS.logo;
    }
    function providerPhotoCls(p, base) { return providerPhoto(p) === ASSETS.logo ? base.replace("object-cover", "object-contain bg-[#FBF7F2] p-2") : base; }
    function serviceVisual(s) {
      if (!s || !s.image_url) return "";
      return '<img src="' + esc(s.image_url) + '" alt="' + esc(s.title) + '" loading="lazy" class="w-full h-44 object-cover" />';
    }
    function servicePriceHtml(s, p) {
      const cur = esc(currencyForProvider(p)); const base = Number(s.price_sar) || 0; const d = Number(s.discount_percent) || 0;
      const live = d > 0 && (!s.offer_ends_at || new Date(s.offer_ends_at) > new Date());
      if (!live) return base + " " + cur;
      return '<span class="text-xs text-[#735447] line-through ml-1">' + base + "</span>" + Math.round(base * (100 - d)) / 100 + " " + cur + ' <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">-' + d + "%</span>";
    }
    function renderProviderDetail() {
      const p = db.providerProfiles.find(x => x.id === appState.selectedProviderId);
      if (!p) return `<div class="p-8 text-center">لم يتم العثور على مقدم الخدمة.</div>`;
      if (providerIsWomenOnly(p) && (appState.serviceTab !== "women" || !appState.womenSectionEntered)) {
        return `<section class="max-w-3xl mx-auto px-4 py-12"><div class="glass-card rounded-3xl p-8 text-center space-y-4"><div class="text-4xl">🌸</div><h1 class="text-xl font-extrabold text-[#4A332A]">هذا الملف متاح داخل قسم خدمات النساء</h1><p class="text-sm text-[#735447]">للوصول إلى مقدمات الخدمة النسائية، افتحي قسم خدمات نساء أولاً.</p><button type="button" data-service-tab="women" class="btn-primary px-5 py-3 rounded-xl text-sm font-bold">الدخول إلى خدمات النساء</button></div></section>`;
      }
      const svcs = db.services.filter(s => s.provider_id === p.id && s.supabase_id &&
        (providerIsWomenOnly(p) ? s.audience !== "men" : appState.serviceTab === "women" ? serviceIsWomenOnly(s) : !serviceIsWomenOnly(s)));
      const works = db.portfolio.filter(w => w.provider_id === p.id);
      const revs = db.reviews.filter(r => r.provider_id === p.id && !r.is_hidden);
      const isOwner = !!(currentUser() && currentUser().auth_user_id && p.auth_user_id === currentUser().auth_user_id);
      const bioEmpty = !String(p.bio || "").trim();

      return `
        <section class="max-w-6xl mx-auto px-4 py-8 space-y-8">
          <a href="/experts" data-nav="explore" class="nav-btn text-sm font-bold text-[#735447] hover:text-[#4A332A]">→ العودة لقائمة مقدمي الخدمات</a>

          <!-- Profile Header -->
          <div class="glass-card rounded-3xl p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            ${providerAvatarMarkup(p, 'md:col-span-4 w-full h-64 rounded-2xl shadow')}
            <div class="md:col-span-8 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h1 class="text-2xl sm:text-3xl font-extrabold text-[#4A332A]">${esc(p.display_name)} ${p.is_demo ? '<span class="mr-1 px-2 py-0.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-[10px] font-bold">نموذج</span>' : ""}</h1>
                <div class="flex items-center gap-2">
                  <span class="px-3 py-1 rounded-full badge-gold text-xs font-bold">${p.avg_rating || "جديد"} ★★★★★</span>
                  <button data-report-type="provider" data-report-id="${p.id}" class="report-btn px-3 py-1 rounded-full bg-rose-50 text-rose-700 text-xs font-bold hover:bg-rose-100">🚩 إبلاغ</button>
                </div>
              </div>
              <p class="text-sm font-semibold text-[#735447]">📍 ${esc(p.city)} · ${p.reviews_count || 0} تقييمًا · ${p.completed_bookings_count || 0} حجزاً • 🕒 ${esc(p.working_hours || "حسب الاتفاق")}</p>
              ${svcs.length ? `<p class="text-sm font-extrabold text-[#6D1A36]">تبدأ الخدمات من ${Math.min(...svcs.map(x => Number(x.price_sar) || 0))} ${currencyForProvider(p)}</p>` : ""}
              ${bioEmpty ? '<div class="text-sm leading-relaxed text-[#6D1A36] font-bold">الملف قيد الاستكمال</div><p class="text-xs text-[#735447]">ستضيف صاحبة الملف نبذتها وخدماتها قريباً</p>' : `<p class="text-sm leading-relaxed text-[#4A332A]">${esc(p.bio)}</p>`}
              <div class="flex flex-wrap gap-2">
                ${(Array.isArray(p.specialties) ? p.specialties : []).map(sp => `<span class="px-3 py-1 rounded-xl bg-[#F3EAE0] text-xs font-bold text-[#4A332A]">${esc(sp)}</span>`).join("")}
              </div>
              <div class="pt-2 flex flex-wrap gap-3">
                ${svcs.length ? '<button type="button" id="provBookScroll" class="btn-rose px-4 py-2 rounded-xl text-sm font-bold">🗓️ احجزي الآن</button>' : '<span class="px-4 py-2 rounded-xl bg-[#F3EAE0] text-[#735447] text-sm font-bold">الحجز متاح بعد إضافة الخدمات</span>'}
                ${isOwner ? '<a href="/dashboard" data-nav="dashboard" class="px-4 py-2 rounded-xl border border-[#C89D54] text-[#4A332A] text-sm font-bold">إكمال/تعديل ملفي</a>' : ''}
                <button type="button" data-share-provider-profile="${p.supabase_id || ""}" class="px-4 py-2 rounded-xl bg-[#6D1A36] text-white text-sm font-bold">واتساب</button>
                <button type="button" data-copy-public-provider="${p.supabase_id || ""}" class="px-4 py-2 rounded-xl border border-[#6D1A36] text-[#6D1A36] text-sm font-bold" aria-live="polite">نسخ الرابط</button>
                <button id="msgProviderBtn" data-sbid="${p.supabase_id || ""}" data-uid="${p.auth_user_id || ""}" class="px-4 py-2 rounded-xl border border-[#4A332A] text-sm font-bold hover:bg-[#F3EAE0]">💬 مراسلة مقدم الخدمة</button>
                <button data-waitlist-prov="${p.id}" class="waitlist-prov-btn px-4 py-2 rounded-xl bg-[#EFE0C3] text-sm font-bold text-[#4A332A] hover:bg-[#E6C98A]">🔔 قائمة الانتظار الذكية</button>
                <span class="text-xs text-[#735447] self-center">🔒 رقم الهاتف محمي ولا يُعرض للعامة</span>
              </div>
            </div>
          </div>

          <!-- Services -->
          <div class="space-y-4">
            <h2 id="provServices" class="text-xl font-extrabold text-[#4A332A]">قائمة الخدمات والأسعار</h2>${svcs.length ? "" : '<p class="text-sm text-[#735447]">لم تُضف الخدمات بعد</p><p class="text-xs text-[#735447]">الحجز متاح بعد إضافة الخدمات</p>'}
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              ${svcs.map(s => `
                <div class="glass-card rounded-2xl overflow-hidden flex flex-col">
                  ${serviceVisual(s, p)}
                  <div class="p-4 space-y-2 flex-1 flex flex-col">
                    <h3 class="font-extrabold text-base text-[#4A332A]">${esc(s.title)}</h3>
                    <p class="text-xs text-[#735447] leading-relaxed flex-1">${esc(s.description || "")}</p>
                    <p class="text-[11px] text-[#B3746E] font-semibold">⏱ ${s.duration_min || 60} دقيقة</p>
                    <div class="flex items-center justify-between gap-2">
                      <div class="text-lg font-extrabold text-[#6D1A36]">${servicePriceHtml(s, p)}</div>
                      <button data-book-svc="${s.id}" class="book-svc-btn btn-rose px-4 py-2 rounded-xl text-xs font-bold">احجزي الآن</button>
                    </div>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>

          <!-- Portfolio -->
          <div class="space-y-4">
            <h2 class="text-xl font-extrabold text-[#4A332A]">معرض الأعمال (Portfolio)</h2>
            <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              ${works.length ? works.map(w => `
                <div class="glass-card rounded-2xl overflow-hidden">
                  ${w.media_type === "video"
                    ? `<video src="${w.media_url}" controls class="w-full h-52 object-cover bg-black"></video>`
                    : `<img src="${w.media_url}" class="w-full h-52 object-cover" />`}
                  <div class="p-3">
                    <div class="font-bold text-sm">${esc(w.title)}</div>
                    <div class="text-xs text-[#735447]">${w.caption}</div>
                  </div>
                </div>
              `).join("") : `<p class="text-sm text-[#735447]">لم تضف مقدم الخدمة أعمالاً بعد.</p>`}
            </div>
          </div>

          <!-- Reviews -->
          <div class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-xl font-extrabold text-[#4A332A]">نماذج من تقييمات العملاء (${p.reviews_count || 0} تقييمًا)</h2>
              <span class="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">✓ التقييم متاح فقط بعد إتمام حجز حقيقي</span>
            </div>
            <div class="glass-card p-4 rounded-2xl grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs">
              <div><div class="font-bold text-[#4A332A]">جودة الشغل</div><div class="text-amber-600 font-extrabold mt-0.5">★ ${revs.length ? (revs.reduce((a,b)=>a+(b.quality||b.rating),0)/revs.length).toFixed(1) : "—"}</div></div>
              <div><div class="font-bold text-[#4A332A]">الالتزام بالمواعيد</div><div class="text-amber-600 font-extrabold mt-0.5">★ ${revs.length ? (revs.reduce((a,b)=>a+(b.punctuality||b.rating),0)/revs.length).toFixed(1) : "—"}</div></div>
              <div><div class="font-bold text-[#4A332A]">النظافة والاحترافية</div><div class="text-amber-600 font-extrabold mt-0.5">★ ${revs.length ? (revs.reduce((a,b)=>a+(b.cleanliness||b.rating),0)/revs.length).toFixed(1) : "—"}</div></div>
              <div><div class="font-bold text-[#4A332A]">التعامل</div><div class="text-amber-600 font-extrabold mt-0.5">★ ${revs.length ? (revs.reduce((a,b)=>a+(b.attitude||b.rating),0)/revs.length).toFixed(1) : "—"}</div></div>
              <div><div class="font-bold text-[#4A332A]">مطابقة الصور للواقع</div><div class="text-amber-600 font-extrabold mt-0.5">★ ${revs.length ? (revs.reduce((a,b)=>a+(b.photo_accuracy||b.rating),0)/revs.length).toFixed(1) : "—"}</div></div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              ${revs.length ? revs.map(r => {
                const cl = db.users.find(u => u.id === r.client_id);
                const stars = Math.round(r.rating);
                return `
                  <div class="glass-card p-4 rounded-2xl space-y-2">
                    <div class="flex items-center justify-between">
                      <span class="font-bold text-sm">${esc(cl ? cl.full_name : (r.reviewer_name || "عميل لمسة"))}</span>
                      <span class="text-amber-500 text-sm font-bold">${r.rating} ${"★".repeat(stars)}${"☆".repeat(5 - stars)}</span>
                    </div>
                    <p class="text-sm text-[#4A332A] font-medium">«${esc(r.comment)}»</p>
                    <div class="flex items-center justify-between text-[11px] text-[#735447]">
                      <span>${r.created_at}</span>
                      <button data-report-type="review" data-report-id="${r.id}" class="report-btn text-rose-700 hover:underline">إبلاغ عن التقييم</button>
                    </div>
                  </div>
                `;
              }).join("") : `<p class="text-sm text-[#735447]">لا توجد تقييمات بعد.</p>`}
            </div>
          </div>
        </section>
      `;
    }

