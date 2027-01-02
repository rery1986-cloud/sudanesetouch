    // =========================================================================
    // 3. HOME VIEW
    // =========================================================================
    function renderHome() {
      const approvedProviders = db.providerProfiles.filter(p => {
        const u = db.users.find(x => x.id === p.user_id);
        const services = db.services.filter(s => s.provider_id === p.id && s.supabase_id);
        return p.approval_status === "approved" && (p.is_demo || (u ? u.is_active : !!p.supabase_id)) &&
          !p.subscription_paused && !providerIsWomenOnly(p);
      });
      const HIDE_DEMO = [2, 4, 7, 8, 10]; const topProviders = [...approvedProviders].filter(p => !(p.is_demo && HIDE_DEMO.includes(p.id))).sort((a, b) => ((b.supabase_id ? 1 : 0) - (a.supabase_id ? 1 : 0)) || (b.is_promoted - a.is_promoted) || (b.avg_rating - a.avg_rating)).slice(0, 8);
      const nearbyProviders = approvedProviders.filter(p => p.city === db.selectedCity);
      const latestWorks = [...db.portfolio].filter(w => {
        const pv = db.providerProfiles.find(p => p.id === w.provider_id);
        const services = db.services.filter(s => s.provider_id === w.provider_id && s.supabase_id);
        return !!pv && pv.approval_status === "approved" && !providerIsWomenOnly(pv);
      }).reverse().slice(0, 4);
      const activeCats = db.categories.filter(c => c.is_active && serviceTabForSlug(c.slug) !== "women");
      const activePromos = db.promotions.filter(p => {
        if (!p.is_active || !p.provider_id) return !!p.is_active;
        const provider = db.providerProfiles.find(x => x.id === p.provider_id);
        const services = db.services.filter(x => x.provider_id === p.provider_id && x.supabase_id);
        return !provider || !providerIsWomenOnly(provider, services);
      });

      return `
        <!-- G128: Community hero, search, audience and entry cards -->
        <section class="max-w-7xl mx-auto px-4 pt-5 pb-3">
          <div class="community-panel rounded-3xl p-5 sm:p-7 text-white flex flex-col sm:flex-row items-center justify-between gap-4 overflow-hidden" dir="rtl">
            <div class="text-right flex-1 min-w-0">
              <h1 class="text-xl sm:text-2xl font-extrabold leading-relaxed" style="font-family: Amiri, serif;">السودان واحد يجمعنا وين ما كنا، ولمتنا واحدة</h1>
              <p class="mt-2 text-sm sm:text-base text-white/90 leading-relaxed">سوق إلكتروني يجمع كل السودانيين من كل دول العالم: متاجر، أسر منتجة، خدمات وبازارات.</p>
            </div>
            <img src="/assets/community.png" alt="مجتمع السودانيين" width="946" height="532" loading="eager" />
          </div>

          <div class="glass-card mt-4 p-3 rounded-2xl grid grid-cols-1 sm:grid-cols-12 gap-2" dir="rtl">
            <input id="heroSearchInput" type="text" placeholder="ابحث عن منتج أو مقدم خدمة" class="sm:col-span-4 px-4 py-2.5 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-sm focus:outline-none focus:border-[#C98E88]" />
            <select id="heroCountrySelect" class="sm:col-span-2 px-3 py-2.5 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-sm font-semibold">
              ${renderCountryOptions(db.selectedCountry || "SA", true, true)}
            </select>
            <select id="heroCitySelect" class="sm:col-span-2 px-3 py-2.5 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-sm font-semibold">
              ${renderCityOptions(db.selectedCountry || "SA", db.selectedCity, false)}
            </select>
            <select id="heroTypeSelect" class="sm:col-span-2 px-3 py-2.5 rounded-xl bg-[#FBF7F2] border border-[#E2D3C1] text-sm font-semibold">
              <option value="">كل الأنواع</option>
              ${activeCats.map(c => `<option value="${esc(c.id)}">${esc(c.name_ar)}</option>`).join("")}
            </select>
            <button id="heroSearchBtn" class="sm:col-span-2 btn-rose py-2.5 px-4 rounded-xl font-bold text-sm">ابحث</button>
          </div>

          <div id="homeAudienceChips" class="audience-chips flex flex-wrap items-center gap-2 mt-4" aria-label="تصفية الجمهور"></div>

          <div class="mt-4 grid grid-cols-3 sm:grid-cols-5 gap-2 sm:gap-3" dir="rtl">
            <a href="/store" data-nav="shop" class="glass-card rounded-2xl p-3 sm:p-4 text-center hover:border-[#C98E88] transition">
              <span class="text-xl sm:text-2xl" aria-hidden="true">🛍️</span>
              <strong class="mt-1 block text-xs sm:text-sm text-[#4A332A]">المتجر والمنتجات</strong>
              <span class="mt-1 block text-[10px] sm:text-xs text-[#735447]">تسوّق من المتاجر</span>
            </a>
            <a href="/experts" data-nav="explore" class="glass-card rounded-2xl p-3 sm:p-4 text-center hover:border-[#C98E88] transition">
              <span class="text-xl sm:text-2xl" aria-hidden="true">✨</span>
              <strong class="mt-1 block text-xs sm:text-sm text-[#4A332A]">الخدمات</strong>
              <span class="mt-1 block text-[10px] sm:text-xs text-[#735447]">اعثر على خدمة</span>
            </a>
            <a href="/offers" data-nav="offers" class="glass-card rounded-2xl p-3 sm:p-4 text-center hover:border-[#C98E88] transition">
              <span class="text-xl sm:text-2xl" aria-hidden="true">🎪</span>
              <strong class="mt-1 block text-xs sm:text-sm text-[#4A332A]">البازارات والعروض</strong>
              <span class="mt-1 block text-[10px] sm:text-xs text-[#735447]">اكتشف الجديد</span>
            </a>
          </div>
        </section>

        <div id="homeMarket"></div>

        <!-- Categories Section -->
        <section class="max-w-7xl mx-auto px-4 py-10">
          <div class="flex items-center justify-between mb-6">
            <h2 class="text-2xl font-extrabold text-[#4A332A]">أقسام الخدمات</h2>
            <a href="/experts" data-nav="explore" class="nav-btn text-sm font-bold text-[#B3746E] hover:underline">عرض الكل ←</a>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <a href="/store" data-nav="shop" class="nav-btn glass-card p-4 rounded-2xl text-right hover:border-[#C98E88] hover:-translate-y-0.5 transition flex flex-col gap-2 border-[#C89D54]">
              <span class="text-2xl">🛍️</span>
              <span class="font-bold text-sm text-[#4A332A] leading-snug">المتجر</span>
            </a>
            ${activeCats.map(c => `
              <button data-cat="${c.id}" class="cat-card glass-card p-4 rounded-2xl text-right hover:border-[#C98E88] hover:-translate-y-0.5 transition flex flex-col gap-2">
                <span class="text-2xl">${c.icon}</span>
                <span class="font-bold text-sm text-[#4A332A] leading-snug">${c.name_ar}</span>
              </button>
            `).join("")}
          </div>
        </section>

        <!-- Brands -->
        <section id="homeBrandsSec" class="max-w-7xl mx-auto px-4 py-8">
          ${(setTimeout(drawHomeBrands, 0), "")}
          <div class="flex items-center justify-between mb-5">
            <h2 class="text-2xl font-extrabold text-[#4A332A]">🏷️ براندات</h2>
          </div>
          <div id="homeBrandsGrid" class="flex gap-4 overflow-x-auto pb-2"></div>
        </section>

        <!-- Shop products -->
        <section id="homeShopSec" class="max-w-7xl mx-auto px-4 py-8">
          ${(setTimeout(() => { drawHomeShop(); window.homeMarketInit(); }, 0), "")}
          <div class="flex items-center justify-between mb-5">
            <h2 class="text-2xl font-extrabold text-[#4A332A]">🛍️ من متجر لمسة</h2>
            <a href="/store" data-nav="shop" class="nav-btn text-sm font-bold text-[#B3746E] hover:underline">عرض كل المنتجات ←</a>
          </div>
          <div id="homeShopGrid" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"></div>
        </section>

        <!-- Offers & Ads -->
        <section id="homeOffersSec" class="max-w-7xl mx-auto px-4 py-6 ${activePromos.length ? "" : "hidden"}">
          ${(setTimeout(drawHomeBig, 0), "")}
          <h2 class="text-2xl font-extrabold text-[#4A332A] mb-5">العروض والإعلانات</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div id="homeBigAds" class="contents"></div>
            ${activePromos.map(pr => `
              <div class="rounded-3xl p-6 bg-gradient-to-l from-[#4A332A] to-[#6E4E42] text-[#FBF7F2] flex flex-col justify-between gap-3 shadow-lg border border-[#C89D54]/40">
                <div class="flex items-center justify-between">
                  <span class="px-3 py-1 rounded-full bg-[#C98E88] text-white text-xs font-bold">${pr.banner_type === "ad" ? "إعلان ممول" : `خصم ${pr.discount_percent}%`}</span>

                </div>
                <div>
                  <h3 class="text-xl font-bold text-[#E6C98A]">${esc(pr.title)}</h3>
                  <p class="text-sm text-[#F3EAE0] mt-1">${pr.subtitle}</p>
                </div>
                <div class="flex items-center justify-between text-xs text-[#E8DACA]">
                  <span>ساري حتى: ${pr.expires_at || "نهاية الشهر"}</span>
                  ${pr.provider_id ? `<button data-provider="${pr.provider_id}" class="view-provider-btn px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 font-bold">عرض مقدم الخدمة</button>` : ""}
                </div>
              </div>
            `).join("")}
          </div>
        </section>

        <!-- Top Rated Providers -->
        <section class="max-w-7xl mx-auto px-4 py-8">
          <div class="flex items-center justify-between mb-6">
            <h2 class="text-2xl font-extrabold text-[#4A332A]">مقدمي الخدمات الأعلى تقييماً</h2>
            <a href="/experts" data-nav="explore" class="nav-btn text-sm font-bold text-[#B3746E] hover:underline">تصفح الجميع ←</a>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            ${topProviders.map(renderProviderCard).join("")}
          </div>
        </section>

        <!-- Nearby Providers -->
        <section class="max-w-7xl mx-auto px-4 py-8 bg-[#F3EAE0]/60 rounded-3xl my-4">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
            <div>
              <h2 class="text-2xl font-extrabold text-[#4A332A]">مقدمي الخدمات في ${getCountryObj(db.selectedCountry || "SA").flag} ${getCountryObj(db.selectedCountry || "SA").name} — ${db.selectedCity}</h2>
              <p class="text-xs text-[#735447]">اختر الدولة والمدينة الرئيسية لعرض مقدمي الخدمات القريبين منك</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <select id="nearbyCountrySwitch" class="px-3 py-2 rounded-xl bg-white border border-[#C89D54]/40 text-sm font-bold">
                ${renderCountryOptions(db.selectedCountry || "SA", false)}
              </select>
              <select id="nearbyCitySwitch" class="px-3 py-2 rounded-xl bg-white border border-[#C89D54]/40 text-sm font-bold">
                ${renderCityOptions(db.selectedCountry || "SA", db.selectedCity, false)}
              </select>
            </div>
          </div>
          ${nearbyProviders.length ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              ${nearbyProviders.map(renderProviderCard).join("")}
            </div>
          ` : `<p class="text-center py-8 text-[#735447] font-semibold">نضيف المزيد من مقدمي الخدمات قريباً. تصفح المتجر والعروض في الأثناء. <span class="block mt-3"><a href="/store" data-nav="shop" class="nav-btn inline-block px-4 py-2 rounded-xl bg-[#6D1A36] text-white font-bold ml-2">المتجر</a><a href="/offers" data-nav="offers" class="nav-btn inline-block px-4 py-2 rounded-xl border border-[#6D1A36] text-[#6D1A36] font-bold">العروض</a></span></p>`}
        </section>

        <!-- Latest Works Portfolio -->
        <section class="max-w-7xl mx-auto px-4 py-10 ${latestWorks.length ? "" : "hidden"}">
          <h2 class="text-2xl font-extrabold text-[#4A332A] mb-6">أحدث الأعمال المنشورة المنشورة</h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            ${latestWorks.map(w => {
              const prov = db.providerProfiles.find(p => p.id === w.provider_id);
              return `
                <div class="glass-card rounded-2xl overflow-hidden flex flex-col">
                  ${w.media_type === "video"
                    ? `<video src="${w.media_url}" controls class="w-full h-48 object-cover bg-black"></video>`
                    : `<img src="${w.media_url}" alt="${esc(w.title)}" class="w-full h-48 object-cover" />`}
                  <div class="p-4 flex-1 flex flex-col justify-between gap-2">
                    <div>
                      <h3 class="font-bold text-sm text-[#4A332A]">${esc(w.title)}</h3>
                      <p class="text-xs text-[#735447] mt-1">${w.caption}</p>
                    </div>
                    <button data-provider="${w.provider_id}" class="view-provider-btn text-xs font-bold text-[#B3746E] text-right hover:underline">
                      بواسطة: ${esc(prov ? prov.display_name : "مقدم خدمة لمسة")} ←
                    </button>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </section>

        <!-- Platform reviews -->
        <section class="max-w-7xl mx-auto px-4 py-10">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 class="text-2xl font-extrabold text-[#4A332A]">⭐ آراء المستخدمين عن لمسة</h2>
            <button type="button" id="writePlatformReviewBtn" class="btn-primary px-4 py-2 rounded-xl text-sm font-bold">✍️ اكتب تقييمك</button>
          </div>
          <div id="platformReviewsBody" class="text-sm text-[#735447]">جاري التحميل...</div>
        </section>
      `;
    }

    function providerAvatarMarkup(p, classes) {
      if (providerHasPhoto(p)) return `<img src="${esc(p.avatar_url)}" alt="${esc(p.display_name)}" class="${classes} object-cover" />`;
      const initial = String(p && p.display_name || "م").trim().charAt(0) || "م";
      return `<div class="${classes} bg-gradient-to-br from-[#6D1A36] via-[#B3746E] to-[#E6C98A] flex items-center justify-center text-white text-5xl font-extrabold" aria-label="${esc(p.display_name)}">${esc(initial)}</div>`;
    }
    function renderProviderCard(p) {
      const providerServices = db.services.filter(s => s.provider_id === p.id && s.supabase_id);
      const womenProvider = providerIsWomenOnly(p);
      const inWomenSection = appState.route === "explore" && appState.serviceTab === "women";
      const svcs = providerServices.filter(s => womenProvider || (inWomenSection ? serviceIsWomenOnly(s) : !serviceIsWomenOnly(s)))
        .filter(s => !window.audienceMatches || window.audienceMatches(s));
      const minPrice = svcs.length ? Math.min(...svcs.map(s => s.price_sar)) : null;
      const isFav = db.favorites.includes(p.id);
      const isOwner = !!(currentUser() && currentUser().auth_user_id && p.auth_user_id === currentUser().auth_user_id);
      const bioEmpty = !String(p.bio || "").trim();
      return `
        <div class="glass-card rounded-3xl overflow-hidden flex flex-col justify-between hover:shadow-xl transition">
          <div>
            <div class="relative h-44">
              ${providerAvatarMarkup(p, 'w-full h-full')}
              ${p.is_promoted ? `<span class="absolute top-3 right-3 px-2.5 py-1 rounded-full badge-gold text-[11px] font-bold shadow">✨ إعلان مميز</span>` : ""}
              <button data-fav="${p.id}" class="fav-btn absolute top-3 left-3 w-8 h-8 rounded-full bg-white/90 flex items-center justify-center shadow text-sm">${isFav ? "❤️" : "🤍"}</button>
            </div>
            <div class="p-4 space-y-2">
              <div class="flex items-start justify-between gap-2">
                <h3 class="font-extrabold text-base text-[#4A332A] leading-snug">${esc(p.display_name)} ${p.is_demo ? '<span class="mr-1 px-2 py-0.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-[10px] font-bold">نموذج</span>' : ""}</h3>
                <span class="shrink-0 text-xs font-bold bg-[#EFE0C3] px-2 py-0.5 rounded-lg">★ ${p.avg_rating || "جديد"}</span>
              </div>
              <p class="text-xs text-[#735447]">${getCountryObj(p.country || getCountryByCity(p.city)).flag} ${esc(p.city)} · ${p.reviews_count || 0} تقييمًا · ${p.completed_bookings_count || 0} حجزاً</p>
              ${bioEmpty ? '<p class="text-xs font-bold text-[#6D1A36]">الملف قيد الاستكمال</p><p class="text-[11px] text-[#735447]">ستضيف صاحبة الملف نبذتها وخدماتها قريباً</p>' : ''}
              <div class="flex flex-wrap gap-1">
                ${(Array.isArray(p.specialties) ? p.specialties : []).slice(0, 2).map(sp => `<span class="px-2 py-0.5 rounded-md bg-[#F3EAE0] text-[11px] text-[#4A332A]">${esc(sp)}</span>`).join("")}
              </div>
            </div>
          </div>
          <div class="px-4 pb-4 pt-2 border-t border-[#F3EAE0] flex items-center justify-between">
            <span class="text-xs font-bold text-[#B3746E]">${minPrice !== null ? `تبدأ من ${minPrice} ${currencyForProvider(p)}` : "تواصل للاستفسار"}</span>
            <div class="flex flex-wrap justify-end gap-2">
              ${isOwner ? '<a href="/dashboard" data-nav="dashboard" class="px-3 py-1.5 rounded-xl border border-[#C89D54] text-[#4A332A] text-xs font-bold">إكمال/تعديل ملفي</a>' : ''}
              <button data-provider="${p.id}" class="view-provider-btn btn-primary px-3 py-1.5 rounded-xl text-xs font-bold">${minPrice !== null ? "عرض الملف والحجز" : "عرض الملف"}</button>
            </div>
          </div>
        </div>
      `;
    }

