    function setShopCountry(code, fromDirectory) {
      shopCountrySel = COUNTRIES_DATA[code] ? code : "";
      try { if (shopCountrySel) localStorage.setItem("st_shop_country", shopCountrySel); else localStorage.removeItem("st_shop_country"); } catch (e) {}
      try { const u = new URL(window.location.href); if (shopCountrySel) u.searchParams.set("country", shopCountrySel); else u.searchParams.delete("country"); history.replaceState(history.state, "", u.pathname + u.search + u.hash); } catch (e) {}
      const sel = document.getElementById("shopCountry"); if (sel) sel.value = shopCountrySel;
      const icon = document.getElementById("shopCountryTrigger"); if (icon) icon.textContent = shopCountrySel ? getCountryObj(shopCountrySel).flag : "🌍";
      if (!fromDirectory) { try { window.dispatchEvent(new CustomEvent("st:country-filter", { detail: { code: shopCountrySel } })); } catch (e) {} }
      drawShop();
    }
    const SHOP_CATS = ["أزياء وعبايات", "الثوب السوداني", "باقات العروس والجرتق", "مكياج", "براندات", "عطور وبخور", "عناية بالبشرة والجسم", "شعر", "أكل وأسر منتجة", "هدايا ومناسبات", "هاند ميد", "أواني منزلية", "ثوب وعمة ومركوب", "حلاقة ولحية", "عطور وعود رجالي", "تجهيز العريس", "ساعات وإكسسوارات", "عناية رجالية بالبشرة", "إلكترونيات", "جوالات", "ملابس نسائية", "فساتين", "عبايات", "مقاسات كبيرة", "ملابس نوم وداخلي", "ملابس رجالية", "أطفال", "أحذية", "حقائب", "مجوهرات وإكسسوارات", "منزل ومعيشة", "مفروشات", "منزل ومطبخ", "أجهزة منزلية", "أطعمة سودانية", "أقمشة وتقليدي", "مستلزمات سيارات", "رياضة ولياقة", "ألعاب", "أدوات مكتبية", "مستلزمات حيوانات أليفة", "منتجات رمضانية", "أخرى"];
    const SHOP_CAT_ICON = { "أزياء وعبايات": "👗", "الثوب السوداني": "👘", "باقات العروس والجرتق": "👑", "مكياج": "💄", "براندات": "🏷️", "عطور وبخور": "🌸", "عناية بالبشرة والجسم": "🧴", "شعر": "💇", "أكل وأسر منتجة": "🍲", "هدايا ومناسبات": "🎁", "هاند ميد": "🧶", "أواني منزلية": "🍽️", "ثوب وعمة ومركوب": "👘", "حلاقة ولحية": "💈", "عطور وعود رجالي": "🪔", "تجهيز العريس": "🤵", "ساعات وإكسسوارات": "⌚", "عناية رجالية بالبشرة": "🧴", "إلكترونيات": "🔌", "جوالات": "📱", "ملابس نسائية": "👚", "فساتين": "👗", "عبايات": "🧥", "مقاسات كبيرة": "📏", "ملابس نوم وداخلي": "🛌", "ملابس رجالية": "👔", "أطفال": "🧒", "أحذية": "👟", "حقائب": "👜", "مجوهرات وإكسسوارات": "💍", "منزل ومعيشة": "🏠", "مفروشات": "🛋️", "منزل ومطبخ": "🍳", "أجهزة منزلية": "📺", "أطعمة سودانية": "🍲", "أقمشة وتقليدي": "🧵", "مستلزمات سيارات": "🚗", "رياضة ولياقة": "🏋️", "ألعاب": "🧸", "أدوات مكتبية": "✏️", "مستلزمات حيوانات أليفة": "🐾", "أخرى": "✨" };
    const catLbl = c => (SHOP_CAT_ICON[c] ? SHOP_CAT_ICON[c] + " " : "") + c;
    const shopCatOf = p => (SHOP_CATS.includes(p && p.category) ? p.category : "أخرى");
    // تصنيف العرض: المنتج المصنّف «أخرى» لكن اسمه ثوب/توب يُعرض ضمن «الثوب السوداني».
    // لا يغيّر بيانات المنتج نفسه، فقط مكان ظهوره وعدّ الأقسام والفلترة.
    const SHOP_THOBE_RE = /(^|[\s،,.\-()\/])(?:ال)?(?:ثوب|توب)(?=$|[\s،,.\-()\/])/;
    const shopCatShow = p => {
      const c = shopCatOf(p);
      if (c !== "أخرى") return c;
      const n = String((p && p.name) || "").replace(/[\u064B-\u0652\u0670\u0640]/g, "");
      return SHOP_THOBE_RE.test(n) ? "الثوب السوداني" : c;
    };
    // أقسام المتجر: قسم لكل تصنيف من قائمة التصنيفات نفسها، بالترتيب نفسه،
    // والقسم لا يظهر إلا إذا كان فيه منتجات. لا دمج، و«وصل حديثاً» في الرئيسية فقط.
    let shopExpandedSec = {};
    // ترتيب أقسام المتجر: العطور أولاً، ثم الأزياء والعبايات، ثم الثوب السوداني،
    // ثم بقية التصنيفات، والأسر المنتجة آخراً.
    const SHOP_SECTION_LAST = ["أكل وأسر منتجة", "أطعمة سودانية", "هاند ميد"];
    const SHOP_SECTION_ORDER = ["عطور وبخور", "أزياء وعبايات", "الثوب السوداني"]
      .concat(SHOP_CATS.filter(c => ["عطور وبخور", "أزياء وعبايات", "الثوب السوداني"].indexOf(c) < 0 && SHOP_SECTION_LAST.indexOf(c) < 0))
      .concat(SHOP_SECTION_LAST);
    function shopCountAr(n) {
      if (n === 1) return "منتج واحد";
      if (n === 2) return "منتجان";
      if (n <= 10) return n + " منتجات";
      return n + " منتجاً";
    }
    function shopSectionsHtml(list, emptyHtml, cardHtml) {
      const groups = {};
      list.forEach(p => { const c = shopCatShow(p); (groups[c] = groups[c] || []).push(p); });
      const blocks = [];
      SHOP_SECTION_ORDER.forEach(cat => {
        const items = groups[cat] || [];
        if (!items.length) return;
        const shown = shopExpandedSec[cat] ? items : items.slice(0, 4);
        blocks.push('<section class="shop-sec" data-shop-sec="' + esc(cat) + '">' +
          '<div class="flex items-center justify-between mb-2">' +
          '<button type="button" data-shop-sec-open="' + esc(cat) + '" class="text-base font-extrabold text-[#4A332A] text-right">' + esc(catLbl(cat)) +
          ' <span class="text-[11px] font-bold text-[#735447]">' + shopCountAr(items.length) + "</span></button>" +
          (items.length > 4 ? '<button type="button" data-shop-sec-more="' + esc(cat) + '" class="text-[11px] font-extrabold text-[#6D1A36]">' + (shopExpandedSec[cat] ? "أقل ←" : "عرض المزيد ←") + "</button>" : "") +
          "</div>" +
          '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">' + shown.map(p => cardHtml(p)).join("") + "</div></section>");
      });
      return blocks.join("") || emptyHtml;
    }

    async function loadMyProducts(view = "products") {
      const box = document.getElementById("myProductsBox"); const user = currentUser();
      if (!box) return;
      const supportError = msg => { box.innerHTML = '<div class="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm font-bold text-rose-800">' + esc(msg) + '<p class="mt-2 text-xs font-normal">إن استمرت المشكلة تواصلي مع الدعم.</p><button type="button" data-merchant-support class="mt-3 px-4 py-2 rounded-xl bg-[#4A332A] text-white text-xs font-bold">فتح الدعم</button></div>'; const b = box.querySelector('[data-merchant-support]'); if (b) b.onclick = () => navigate("messages"); };
      if (!supabaseClient || !user?.auth_user_id) return supportError("سجّل الدخول بحسابك الحقيقي لإدارة منتجاتك.");
      let mr = await supabaseClient.from("merchants").select("id, business_name").eq("user_id", user.auth_user_id).maybeSingle();
      if (!mr.data) mr = await supabaseClient.rpc("ensure_my_merchant", { p_business_name: user.store_name || user.full_name || "", p_city: user.city || "" });
      const m = Array.isArray(mr.data) ? mr.data[0] : mr.data;
      if (mr.error || !m) return supportError("تعذر تجهيز حساب التاجر: " + (mr.error ? mr.error.message : ""));
      const [pr, profRead, profPhone] = await Promise.all([
        supabaseClient.from("products").select("id, name, description, category, audience, price, currency, image_url, status, created_at").eq("merchant_id", m.id).order("created_at", { ascending: false }).limit(200),
        supabaseClient.from("merchants").select("business_name, description, city, district, avatar_url, cover_url, store_email, social_links, qr_url, verification_status").eq("id", m.id).maybeSingle(),
        supabaseClient.rpc("get_merchant_contact", { p_merchant_id: m.id })
      ]);
      if (pr.error) return supportError("تعذر تحميل المنتجات: " + pr.error.message);
      const rows = pr.data || [];
      const lr = rows.length ? await supabaseClient.from("product_moderation_log").select("product_id, decision, reason, note, created_at").in("product_id", rows.map(x => x.id)).order("created_at", { ascending: false }).limit(500) : { data: [], error: null };
      const moderationLatest = {};
      (lr.data || []).forEach(x => { if (!moderationLatest[x.product_id]) moderationLatest[x.product_id] = x; });
      const curs = Array.from(new Set(Object.values(CURRENCY_BY_COUNTRY))), defCur = CURRENCY_BY_COUNTRY[user.country] || "SAR";
      const prof = profRead.data || {};
      if (merchantNotice.view !== view) merchantNotice = { view, message: "", type: "" };
      const setMerchantNotice = (message, type = "success") => { merchantNotice = { view, message: String(message || ""), type }; };
      const imageError = "تعذّر رفع الصورة. الصيغ المدعومة: JPG وPNG وWEBP. إن كانت الصورة بصيغة HEIC حوّليها إلى JPG ثم أعيدي المحاولة";
      const noticeHtml = merchantNotice.message ? '<div id="merchantFormNotice" class="p-3 rounded-xl text-sm font-bold ' + (merchantNotice.type === "error" ? 'bg-rose-50 border border-rose-200 text-rose-800' : 'bg-emerald-50 border border-emerald-200 text-emerald-800') + '">' + esc(merchantNotice.message) + '</div>' : '';
      const inlineImageError = '<div data-image-error class="hidden mt-1 p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800"></div>';
      if (!profPhone.error) prof.contact_phone = profPhone.data || "";
      const sold = rows.filter(x => x.status === "sold");
      const totals = sold.reduce((a, x) => { const k = x.currency || "SAR"; a[k] = (a[k] || 0) + Number(x.price || 0); return a; }, {});
      const productCards = rows.map(p => { const ml = moderationLatest[p.id]; const statusBadge = p.status === "pending_review" ? ' <span class="inline-block px-2 py-0.5 rounded-full bg-[#FFF1C7] text-[#8A641E] text-[11px]">قيد المراجعة</span>' : p.status === "rejected" ? ' <span class="inline-block px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[11px]">يحتاج تعديلاً</span>' : p.status === "sold" ? ' <span class="text-[11px] text-emerald-700">✅ تم البيع</span>' : ""; const moderationNote = p.status === "rejected" && ml ? '<div class="p-2 rounded-xl bg-rose-50 text-rose-800 text-[11px]">' + (ml.reason ? '<strong>سبب الرفض: ' + esc(ml.reason) + '</strong>' : '') + (ml.note ? '<div class="mt-1">ملاحظة الإدارة: ' + esc(ml.note) + '</div>' : '') + '</div>' : ""; return `<div class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-3 ${p.status !== "published" ? "opacity-70" : ""}">
        ${p.image_url ? `<img src="${esc(p.image_url)}" class="w-full h-40 object-cover rounded-xl" />` : ""}
        <div class="font-extrabold text-sm text-[#4A332A]">${esc(p.name)} ${window.audienceBadgeHtml ? window.audienceBadgeHtml(p) : ""}${statusBadge}</div>
        ${moderationNote}
        <select data-prod-cat="${esc(p.id)}" class="prod-cat-sel w-full text-xs px-2 py-2 rounded-lg bg-white border">${SHOP_CATS.map(c => `<option value="${c}"${c === shopCatOf(p) ? " selected" : ""}>${catLbl(c)}</option>`).join("")}</select>
        <div class="text-sm font-bold text-[#6D1A36]">${esc(p.price)} ${esc(p.currency)}</div>
        <div class="grid grid-cols-2 gap-2 text-xs font-bold">
          <button data-prod-edit="${esc(p.id)}" class="prod-edit-btn px-3 py-2 rounded-lg bg-[#EFE0C3]">${p.status === "rejected" ? "تعديل وإعادة إرسال" : "تعديل السعر والصورة"}</button>
          ${p.status === "pending_review" || p.status === "rejected" ? "" : `<button data-prod-toggle="${esc(p.id)}" data-prod-st="${p.status === "published" ? "draft" : "published"}" class="prod-toggle-btn px-3 py-2 rounded-lg bg-[#EFE0C3]">${p.status === "published" ? "إخفاء" : p.status === "sold" ? "إعادة عرض" : "إظهار"}</button>`}
          ${p.status === "sold" ? "" : `<button data-prod-toggle="${esc(p.id)}" data-prod-st="sold" class="prod-toggle-btn px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700">تم البيع</button>`}
          <button data-prod-del="${esc(p.id)}" class="prod-del-btn px-3 py-2 rounded-lg bg-rose-50 text-rose-700">حذف</button>
        </div></div>`; }).join("");
      const completion = [
        ["اسم المتجر", prof.business_name], ["المدينة", prof.city], ["النبذة", prof.description],
        ["الشعار", prof.avatar_url], ["رقم التواصل", prof.contact_phone]
      ];
      const missing = completion.filter(x => !String(x[1] || "").trim()).map(x => x[0]);
      const completionPct = Math.round(((completion.length - missing.length) / completion.length) * 100);
      const completionCard = missing.length ? `<div class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/60 text-sm"><div class="flex items-center justify-between gap-3"><strong class="text-[#4A332A]">أكملي بيانات متجرك</strong><span class="font-extrabold text-[#6D1A36]">${completionPct}%</span></div><div class="h-2 mt-2 rounded-full bg-[#EFE0C3] overflow-hidden"><div class="h-full bg-[#C89D54]" style="width:${completionPct}%"></div></div><p class="mt-2 text-xs text-[#735447]">ينقصك: ${esc(missing.join("، "))}</p></div>` : "";
      const statusBanner = prof.verification_status === "pending" ? '<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm font-bold">متجرك قيد المراجعة، لن يظهر للزوار حتى تعتمده الإدارة، ويمكنك تجهيز بياناتك ومنتجاتك الآن</div>' : prof.verification_status === "rejected" ? '<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-bold">لم يُعتمد متجرك، عدّلي بياناتك ثم أعيدي الإرسال</div>' : "";
      const storeHtml = `${statusBanner}${noticeHtml}${completionCard}${prof.verification_status === "approved" ? '<div class="p-4 rounded-2xl bg-[#FFF9F1] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-3"><div><strong class="block text-sm text-[#4A332A]">مشاركة رابط متجري</strong><span class="text-xs text-[#735447]">شاركي رابط متجرك العام مع عميلاتك</span></div><button type="button" id="shareOwnedStoreBtn" class="px-4 py-2 rounded-xl bg-[#6D1A36] text-white text-xs font-extrabold">↗ مشاركة رابط متجري</button></div>' : ''}<div class="bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA]"><form id="storeProfileForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 text-xs">
        <input name="business_name" required maxlength="100" value="${esc(prof.business_name || "")}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="اسم المتجر" />
        <input name="city" maxlength="80" value="${esc(prof.city || "")}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border" placeholder="المدينة" />
        <input name="district" maxlength="80" value="${esc(prof.district || "")}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border" placeholder="الحي (اختياري)" />
        <input name="contact_phone" maxlength="30" value="${esc(prof.contact_phone || "")}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="رقم التواصل" />
        <textarea name="description" rows="3" maxlength="600" class="sm:col-span-6 px-3 py-2 rounded-xl bg-white border" placeholder="نبذة عن المتجر">${esc(prof.description || "")}</textarea>
        <label class="sm:col-span-3 text-[11px] font-bold">الشعار${prof.avatar_url ? '<button type="button" data-remove-store-image="avatar_url" class="mr-2 text-rose-700 underline">إزالة الصورة</button>' : ""}<input name="logo" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1 text-[11px]" />${inlineImageError}</label>
        <label class="sm:col-span-3 text-[11px] font-bold">الغلاف${prof.cover_url ? '<button type="button" data-remove-store-image="cover_url" class="mr-2 text-rose-700 underline">إزالة الصورة</button>' : ""}<input name="cover" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1 text-[11px]" />${inlineImageError}</label>
        <input name="tiktok" maxlength="200" value="${esc((prof.social_links || {}).tiktok || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="TikTok" />
        <input name="instagram" maxlength="200" value="${esc((prof.social_links || {}).instagram || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="Instagram" />
        <input name="snapchat" maxlength="200" value="${esc((prof.social_links || {}).snapchat || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="Snapchat" />
        <input name="facebook" maxlength="200" value="${esc((prof.social_links || {}).facebook || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="Facebook" />
        <input name="x" maxlength="200" value="${esc((prof.social_links || {}).x || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="X" />
        <input name="website" maxlength="200" value="${esc((prof.social_links || {}).website || "")}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="الموقع" />
        <input name="store_email" value="${esc(prof.store_email || "")}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="بريد المتجر" />
        <label class="sm:col-span-3 text-[11px] font-bold">QR<input name="qr" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>
        <button type="submit" class="sm:col-span-6 btn-primary py-2 rounded-xl text-xs font-extrabold">حفظ بيانات المتجر</button></form></div>`;
      const addHtml = `${statusBanner}${noticeHtml}<form id="prodAddForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA] text-xs">
        <input name="name" required maxlength="150" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="اسم المنتج" /><select name="category" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border">${SHOP_CATS.map(c => `<option value="${c}"${c === "أخرى" ? " selected" : ""}>${catLbl(c)}</option>`).join("")}</select>
        <select name="audience" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border"><option value="all">موجّه إلى: الكل</option><option value="women">موجّه إلى: نساء</option><option value="men">موجّه إلى: رجال</option></select><input name="price" type="number" min="0" step="0.01" required class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="السعر" /><select name="currency" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border">${curs.map(c => `<option value="${c}"${c === defCur ? " selected" : ""}>${c}</option>`).join("")}</select><label class="sm:col-span-2 text-[11px] font-bold">الصورة<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" class="block text-[11px]" />${inlineImageError}</label><p class="sm:col-span-6 text-[11px] text-[#735447]">المخزون والوزن: الحقلان موقوفان مؤقتاً لحد ما تُضاف صلاحيتهما في قاعدة البيانات، وباقي بيانات المنتج تُحفظ عادي.</p><textarea name="description" rows="2" maxlength="1000" class="sm:col-span-6 px-3 py-2 rounded-xl bg-white border" placeholder="وصف المنتج"></textarea><button type="submit" class="sm:col-span-6 btn-primary py-2 rounded-xl text-xs font-extrabold">+ إضافة المنتج</button></form>`;
      const empty = '<p class="text-sm text-[#735447]">لا توجد منتجات بعد.</p>';
      let body = view === "store" ? storeHtml : view === "add" ? addHtml : view === "sales" ? `<h2 class="text-xl font-extrabold text-[#4A332A]">💰 مبيعاتي</h2><p class="text-xs text-[#735447]">طلبات الشراء المسجلة وسجل مبيعاتك المؤكدة من دفتر المبيعات. تأكيدك للطلب إقرار بالبيع، والمنصة لا تحصّل الدفع.</p>${sold.length ? `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">${Object.entries(totals).map(([c,n]) => `<div class="p-3 rounded-xl bg-[#FBF7F2] border"><strong>${n}</strong><div class="text-xs">${esc(c)}</div></div>`).join("")}</div><div class="space-y-2">${sold.map(x => `<div class="p-3 rounded-xl bg-white border flex justify-between gap-2 text-sm"><span>${esc(x.name)}</span><strong>${esc(x.price)} ${esc(x.currency)}</strong></div>`).join("")}</div>` : '<p class="text-sm text-[#735447]">لم تعلّمي أي منتج كمباع بعد.</p>'}<div id="merchantCommerceMount" class="mt-4 space-y-4"></div><div id="merchantSalesMount" class="mt-4 space-y-4"></div>` : view === "returns" ? '<h2 class="text-xl font-extrabold text-[#4A332A]">↩️ المرتجعات</h2><p class="text-sm text-[#735447]">طلبات السلة وإتمام الشراء والشحن والتسليم تُدار من «مبيعاتي» أعلاه. للمرتجع سجّلي حالة «تم الإرجاع» على الشحنة، وإن واجهتِ مشكلة مع زبونة فتواصلي مع الدعم.</p><button type="button" data-merchant-support class="px-4 py-2 rounded-xl bg-[#4A332A] text-white text-xs font-bold">فتح الدعم</button>' : view === "top" ? `<h2 class="text-xl font-extrabold text-[#4A332A]">⭐ الأكثر مبيعاً وطلباً</h2><p class="text-sm text-[#735447]">الأكثر مبيعاً: ترتيب المنتجات المعلّمة مباعة فقط، دون ادعاء كميات.</p>${sold.length ? `<div class="space-y-2">${sold.slice().sort((a,b) => Number(b.price||0)-Number(a.price||0)).map(x => `<div class="p-3 rounded-xl bg-white border flex justify-between"><span>${esc(x.name)}</span><strong>${esc(x.price)} ${esc(x.currency)}</strong></div>`).join("")}</div>` : '<p class="text-sm text-[#735447]">لا توجد منتجات معلّمة مباعة بعد.</p>'}<p class="mt-4 text-sm text-[#735447]">إحصاءات الطلب والزيارات ستظهر هنا قريباً.</p>` : `<h2 class="text-xl font-extrabold text-[#4A332A]">🛍️ منتجاتي (${rows.length})</h2><a href="/dashboard?view=add" data-merchant-view="add" class="merchant-shortcut btn-primary inline-block px-4 py-2 rounded-xl text-xs font-bold">➕ إضافة منتج</a>${rows.length ? `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">${productCards}</div>` : empty}`;
      box.innerHTML = body;
      if (view === "sales" && window.LamsaSalesManagement && typeof window.LamsaSalesManagement.mountMerchantSales === "function") {
        const mount = document.getElementById("merchantSalesMount");
        if (mount) window.LamsaSalesManagement.mountMerchantSales(mount, supabaseClient, rows);
        const cmount = document.getElementById("merchantCommerceMount");
        if (cmount && window.LamsaCommerce && window.LamsaCommerce.mountMerchantCommerce) window.LamsaCommerce.mountMerchantCommerce(cmount);
      }
      if (view === "store" && prof.verification_status === "approved") {
        const shareButton = document.getElementById("shareOwnedStoreBtn");
        if (shareButton) shareButton.onclick = () => {
          if (window.StoreShare) void window.StoreShare.share(storeShareLink(m.id), prof.business_name || m.business_name || "متجري", shareButton, showToast);
        };
      }
      const setInlineImageError = (scope, message) => { const el = scope && scope.querySelector("[data-image-error]"); if (el) { el.textContent = message || ""; el.classList.toggle("hidden", !message); } };
      box.querySelectorAll('[data-merchant-support]').forEach(b => b.onclick = () => navigate("messages"));
      bindEmailInput(document.querySelector('#storeProfileForm input[name="store_email"]'));
      const add = document.getElementById("prodAddForm");
      if (add) add.onsubmit = async e => { e.preventDefault(); const fd = new FormData(e.target), btn = e.target.querySelector("button[type=submit]"), oldBtnText = btn.textContent; btn.disabled = true; btn.textContent = "جارٍ الحفظ..."; let imageUrl = null; const file = fd.get("photo"); if (file && file.size) { if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { btn.disabled = false; setInlineImageError(e.target, imageError); return; } if (file.size > 25 * 1024 * 1024) { btn.disabled = false; return showToast("حجم الصورة أكبر من 25 ميغابايت", "error"); } const ext = file.type === "image/png" ? "png" : (file.type === "image/webp" ? "webp" : "jpg"); const path = user.auth_user_id + "/p" + Date.now() + "." + ext; const up = await supabaseClient.storage.from("media").upload(path, file, { contentType: file.type, upsert: false }); if (up.error) { btn.disabled = false; btn.textContent = oldBtnText; setInlineImageError(e.target, imageError); return; } imageUrl = supabaseClient.storage.from("media").getPublicUrl(path).data.publicUrl; } const ins = await supabaseClient.from("products").insert({ merchant_id: m.id, name: String(fd.get("name")).trim(), description: String(fd.get("description") || ""), category: String(fd.get("category") || ""), price: Number(fd.get("price")), currency: fd.get("currency"), image_url: imageUrl, status: "published", audience: String(fd.get("audience") || "all") }); btn.disabled = false; if (ins.error) { btn.textContent = oldBtnText; setMerchantNotice("تعذر حفظ المنتج: " + ins.error.message, "error"); return void loadMyProducts("products"); } setMerchantNotice("تم الحفظ", "success"); void loadMyProducts("products"); };
      const saveProfile = async form => {
        const fd = new FormData(form), btn = form.querySelector("button[type=submit]"), oldBtnText = btn.textContent;
        btn.disabled = true; btn.textContent = "جارٍ الحفظ...";
        try {
          const upd = {
            business_name: String(fd.get("business_name") || "").trim(),
            city: String(fd.get("city") || "").trim(), district: String(fd.get("district") || "").trim(),
            description: String(fd.get("description") || "").trim(), contact_phone: String(fd.get("contact_phone") || "").trim(),
            store_email: cleanEmail(fd.get("store_email"))
          };
          if (!upd.business_name) throw new Error("اسم المتجر مطلوب");
          const sl = {}; ["tiktok","instagram","snapchat","facebook","x","website"].forEach(k => { const v = String(fd.get(k) || "").trim(); if (v) sl[k] = v; }); upd.social_links = sl;
          const upImg = async (file, tag) => { if (!file || !file.size) return null; if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { const err = new Error(imageError); err.imageError = true; throw err; } if (file.size > 25 * 1024 * 1024) { const err = new Error(imageError); err.imageError = true; throw err; } const ext = file.type === "image/png" ? "png" : (file.type === "image/webp" ? "webp" : "jpg"); const path = user.auth_user_id + "/" + tag + Date.now() + "." + ext; const up = await supabaseClient.storage.from("media").upload(path, file, { contentType: file.type, upsert: false }); if (up.error) { const err = new Error(imageError); err.imageError = true; throw err; } return supabaseClient.storage.from("media").getPublicUrl(path).data.publicUrl; };
          const lg = await upImg(fd.get("logo"), "logo"); if (lg) upd.avatar_url = lg;
          const cv = await upImg(fd.get("cover"), "cover"); if (cv) upd.cover_url = cv;
          const qr = await upImg(fd.get("qr"), "qr"); if (qr) upd.qr_url = qr;
          const r = await supabaseClient.from("merchants").update(upd).eq("user_id", user.auth_user_id);
          if (r.error) throw r.error;
          setMerchantNotice("تم الحفظ", "success");
          void loadMyProducts("store");
        } catch (err) { setMerchantNotice(err && err.imageError ? imageError : "تعذر الحفظ: " + (err && err.message ? err.message : String(err)), "error"); void loadMyProducts("store"); }
        finally { btn.disabled = false; btn.textContent = oldBtnText; }
      };
      const sf = document.getElementById("storeProfileForm");
      if (sf) {
        sf.onsubmit = e => { e.preventDefault(); void saveProfile(e.target); };
        sf.querySelectorAll("[data-remove-store-image]").forEach(b => b.onclick = async () => { if (!confirm("إزالة الصورة؟")) return; b.disabled = true; const field = b.dataset.removeStoreImage; const r = await supabaseClient.from("merchants").update({ [field]: null }).eq("user_id", user.auth_user_id); if (r.error) { setMerchantNotice("تعذر الحفظ: " + r.error.message, "error"); b.disabled = false; return; } setMerchantNotice("تم الحفظ", "success"); void loadMyProducts("store"); });
      }
      box.querySelectorAll(".prod-cat-sel").forEach(sel => sel.onchange = async () => { const r = await supabaseClient.from("products").update({ category: sel.value }).eq("id", sel.dataset.prodCat); if (r.error) return showToast("تعذر تحديث القسم: " + r.error.message, "error"); showToast("أُرسل منتجك للمراجعة وسيظهر للجميع بعد موافقة الإدارة"); void loadMyProducts("products"); });
      box.querySelectorAll(".prod-toggle-btn").forEach(b => b.onclick = async () => { const r = await supabaseClient.from("products").update({ status: b.dataset.prodSt }).eq("id", b.dataset.prodToggle); if (r.error) return showToast("تعذر التحديث: " + r.error.message, "error"); if (b.dataset.prodSt === "published") showToast("أُرسل منتجك للمراجعة وسيظهر للجميع بعد موافقة الإدارة"); void loadMyProducts("products"); });
      box.querySelectorAll(".prod-del-btn").forEach(b => b.onclick = async () => { if (!confirm("حذف هذا المنتج؟")) return; const r = await supabaseClient.from("products").delete().eq("id", b.dataset.prodDel); if (r.error) return showToast("تعذر الحذف: " + r.error.message, "error"); void loadMyProducts("products"); });
      box.querySelectorAll(".prod-edit-btn").forEach(b => { b.onclick = () => { const p = rows.find(x => String(x.id) === String(b.dataset.prodEdit)); if (!p) return; const curOpts = curs.map(c => '<option value="' + esc(c) + '"' + (c === (p.currency || "") ? " selected" : "") + '>' + esc(c) + '</option>').join(""); const ov = document.createElement("div"); ov.className = "fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4"; ov.innerHTML = '<form class="bg-white rounded-3xl p-5 w-full max-w-md space-y-3 text-sm"><h3 class="font-extrabold text-base">تعديل السعر والصورة</h3><input name="p_name" required class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border" placeholder="اسم المنتج" /><input name="p_price" type="number" min="0" step="0.01" required class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border" placeholder="السعر" /><select name="p_cur" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border">' + curOpts + '</select><textarea name="p_desc" rows="3" maxlength="1000" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border" placeholder="الوصف"></textarea><select name="p_audience" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border"><option value="all">موجّه إلى: الكل</option><option value="women">موجّه إلى: نساء</option><option value="men">موجّه إلى: رجال</option></select><div class="text-[11px]">' + (p.image_url ? '<button type="button" class="p-remove-image text-rose-700 underline">إزالة الصورة</button>' : '') + '<input name="p_img" type="file" accept="image/jpeg,image/png,image/webp" />' + inlineImageError + '</div><div class="flex gap-2"><button type="submit" class="btn-primary flex-1 py-2 rounded-xl font-bold">حفظ</button><button type="button" class="p-edit-cancel flex-1 py-2 rounded-xl bg-gray-100 font-bold">إلغاء</button></div></form>'; document.body.appendChild(ov); const fm = ov.querySelector("form"); fm.elements.p_name.value = p.name || ""; fm.elements.p_price.value = p.price; fm.elements.p_cur.value = p.currency || "SAR"; fm.elements.p_desc.value = p.description || ""; fm.elements.p_audience.value = p.audience || "all"; let removeImage = false; ov.querySelector(".p-remove-image")?.addEventListener("click", () => { if (confirm("إزالة الصورة؟")) removeImage = true; }); ov.querySelector(".p-edit-cancel").onclick = () => ov.remove(); fm.onsubmit = async e => { e.preventDefault(); const fd = new FormData(fm), editBtn = fm.querySelector("button[type=submit]"), oldEditBtnText = editBtn.textContent; editBtn.disabled = true; editBtn.textContent = "جارٍ الحفظ..."; const upd = { name: String(fd.get("p_name") || "").trim(), price: Number(fd.get("p_price")), currency: fd.get("p_cur"), description: String(fd.get("p_desc") || ""), audience: String(fd.get("p_audience") || "all") }; const file = fd.get("p_img"); if (file && file.size) { if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { editBtn.disabled = false; editBtn.textContent = oldEditBtnText; setInlineImageError(ov, imageError); return; } if (file.size > 25 * 1024 * 1024) return showToast("حجم الصورة أكبر من 25 ميغابايت", "error"); const ext = file.type === "image/png" ? "png" : (file.type === "image/webp" ? "webp" : "jpg"); const path = user.auth_user_id + "/p" + Date.now() + "." + ext; const up = await supabaseClient.storage.from("media").upload(path, file, { contentType: file.type, upsert: false }); if (up.error) { editBtn.disabled = false; editBtn.textContent = oldEditBtnText; setInlineImageError(ov, imageError); return; } upd.image_url = supabaseClient.storage.from("media").getPublicUrl(path).data.publicUrl; } if (removeImage) upd.image_url = null; const r = await supabaseClient.from("products").update(upd).eq("id", p.id); if (r.error) { editBtn.disabled = false; editBtn.textContent = oldEditBtnText; setMerchantNotice("تعذر حفظ التعديل: " + r.error.message, "error"); ov.remove(); return void loadMyProducts("products"); } ov.remove(); setMerchantNotice("تم الحفظ", "success"); showToast((p.status === "rejected" || p.status === "pending_review" || p.status === "published" && (upd.name !== p.name || upd.description !== (p.description || "") || !!upd.image_url)) ? "أُرسل منتجك للمراجعة وسيظهر للجميع بعد موافقة الإدارة" : "تم حفظ التعديل"); void loadMyProducts("products"); }; }; });
    }
    function renderShop() {
      return `
        <section class="shop-page-shell max-w-6xl mx-auto px-4 py-8 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h1 class="shop-page-title text-2xl font-extrabold text-[#4A332A]">🛍️ المتجر</h1>
            <div class="shop-search-shell order-3 sm:order-none">
              <input id="shopSearch" placeholder="ابحث: منتج، متجر، دولة، مدينة..." enterkeyhint="search" class="px-3 py-2 rounded-xl bg-white border text-sm w-full" />
              <button id="shopCountryTrigger" type="button" class="shop-country-trigger" title="اختيار الدولة" aria-label="اختيار الدولة">🌍</button>
              <select id="shopCountry" class="shop-country-native" aria-label="اختيار الدولة"><option value="">🌍 كل الدول</option>${COUNTRY_LIST.map(c => `<option value="${c.code}"${c.code === shopCountrySel ? " selected" : ""}>${c.flag} ${c.name}</option>`).join("")}</select>
              <button id="shopSearchBtn" type="button" title="ابحث" aria-label="ابحث">🔍</button>
            </div>
            <div class="shop-filter-strip order-4 w-full">
              <div id="shopCountryChips" role="group" aria-label="تصفية حسب الدولة"></div>
              <div id="shopAudienceChips"></div>
              <div id="shopCatChips"></div>
            </div>
          </div>
          <div id="shopCatIcons" class="shop-category-icons" aria-label="تصنيفات المتجر"></div>
          <div id="shopStoreHead"></div><div id="shopStoreAds" class="space-y-3"></div><p id="shopCount" class="text-xs font-bold text-[#735447]" aria-live="polite"></p><div id="shopGrid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"><p class="text-sm text-[#735447]">جاري التحميل...</p></div>
        </section>`;
    }
    function storeQrHtml(m) { return m.merchantQr ? '<div class="mt-2 inline-block text-center"><img src="' + esc(m.merchantQr) + '" alt="QR" class="w-24 h-24 rounded-xl border border-[#E8DACA] bg-white object-contain" /><div class="text-[10px] text-[#735447] mt-1">امسحي الرمز لزيارة حسابنا</div></div>' : ""; }
    function storeLinksHtml(m) {
      const L = m.merchantLinks || {}; const parts = [];
      const NAMES = { tiktok: "TikTok", instagram: "Instagram", snapchat: "Snapchat", facebook: "Facebook", x: "X", website: "الموقع" };
      const BASE = { tiktok: "https://www.tiktok.com/@", instagram: "https://www.instagram.com/", snapchat: "https://www.snapchat.com/add/", x: "https://x.com/" };
      Object.keys(NAMES).forEach(k => {
        let v = String(L[k] || "").trim(); if (!v) return;
        let url = "";
        if (/^https:\/\//i.test(v)) url = v;
        else if (BASE[k] && /^@?[A-Za-z0-9._]{1,40}$/.test(v)) url = BASE[k] + v.replace(/^@/, "");
        if (url) parts.push('<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" class="px-3 py-1 rounded-full bg-white border border-[#E8DACA] text-[11px] font-bold text-[#4A332A]">' + NAMES[k] + "</a>");
      });
      if (m.merchantEmail && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m.merchantEmail)) parts.push('<a href="mailto:' + esc(m.merchantEmail) + '" class="px-3 py-1 rounded-full bg-white border border-[#E8DACA] text-[11px] font-bold text-[#4A332A]" dir="ltr">✉️ ' + esc(m.merchantEmail) + "</a>");
      return parts.length ? '<div class="flex flex-wrap gap-2 mt-2">' + parts.join("") + "</div>" : "";
    }
    function drawShopHead() {
      const h = document.getElementById("shopStoreHead"); if (!h) return;
      const sel = appState.shopMerchant;
      const bind = () => {
        h.querySelectorAll("[data-shop-store]").forEach(b => { b.onclick = () => { navigate("shop", { shopMerchant: b.dataset.shopStore }); window.scrollTo(0, 0); }; });
        h.querySelectorAll("[data-shop-all]").forEach(b => { b.onclick = () => { navigate("shop", { shopMerchant: null }); window.scrollTo(0, 0); }; });
        h.querySelectorAll(".shop-head-contact").forEach(b => { b.onclick = () => showMerchantContact(b.dataset.shopMid, b.dataset.shopName); });
        h.querySelectorAll("[data-store-share]").forEach(b => { b.onclick = () => { const mid = b.dataset.storeShareId; const m = merchantRecord(mid); if (m && window.StoreShare) void window.StoreShare.share(storeShareLink(mid), m.business_name || m.display_name || "متجر سودانيز تاتش", b, showToast); }; });
        h.querySelectorAll("[data-my-store]").forEach(b => { b.onclick = () => navigate("dashboard", { merchantView: "store" }); });
        h.querySelectorAll("[data-my-store-add]").forEach(b => { b.onclick = () => navigate("dashboard", { merchantView: "add" }); });
      };
      if (!sel) {
        const headMerchants = shopCountrySel ? shopMerchants.filter(m => shopCountryCode(m) === shopCountrySel) : shopMerchants;
        h.innerHTML = headMerchants.length ? '<div class="flex flex-wrap items-center gap-2"><span class="text-xs font-bold text-[#735447]">المتاجر:</span>' + headMerchants.map(m => '<button type="button" data-shop-store="' + esc(m.id) + '" class="px-3 py-1.5 rounded-full bg-white border border-[#E8DACA] text-xs font-bold text-[#4A332A]">' + esc(m.business_name || m.display_name || "متجر") + '</button>').join("") + "</div>" : "";
        return bind();
      }
      const m = merchantRecord(sel);
      if (m) logStoreView(sel);
      if (!m) { h.innerHTML = '<button type="button" data-shop-all="1" class="text-xs font-bold underline">← كل المتاجر</button>'; return bind(); }
      const cu = currentUser();
      const ownerPromise = cu && cu.auth_user_id && supabaseClient
        ? supabaseClient.from("merchants").select("id").eq("id", sel).eq("user_id", cu.auth_user_id).maybeSingle().then(r => r.error ? { data: null } : r)
        : Promise.resolve({ data: null });
      ownerPromise.then(owner => {
        const isOwner = !!owner.data;
        const products = shopData.filter(x => String(x.merchant_id) === String(sel));
        const emptyMessage = isOwner ? "لا توجد منتجات بعد. أضف أول منتج إلى متجرك." : "هذا المتجر يجهّز منتجاته، عودوا قريباً.";
        h.innerHTML = '<div class="glass-card rounded-2xl overflow-hidden">' + (m.cover_url ? '<img src="' + esc(m.cover_url) + '" class="w-full h-32 sm:h-44 object-cover" />' : '<div class="w-full h-20 bg-gradient-to-r from-[#EFE0C3] to-[#D9B87C]"></div>') + '<div class="p-5 flex flex-wrap items-center gap-4">' + merchantAvatarHtml(m) + '<div class="flex-1 min-w-[200px]"><div class="text-xl font-extrabold text-[#4A332A]">' + esc(m.business_name || m.display_name || "متجر") + '</div>' + ((m.country_code || m.city) ? '<div class="text-xs text-[#735447]">📍 ' + (shopCountryCode(m) ? getCountryObj(shopCountryCode(m)).flag + " " + esc(m.country_name || getCountryObj(shopCountryCode(m)).name) + (m.city ? " · " : "") : "") + esc(m.city || "") + (m.district ? " - " + esc(m.district) : "") + "</div>" : "") + (m.description ? '<div class="text-xs leading-relaxed text-[#4A332A] mt-1">' + esc(m.description) + "</div>" : "") + storeLinksHtml(m) + storeQrHtml(m) + '</div><div class="flex flex-wrap gap-2">' + '<button type="button" data-store-share="1" data-store-share-id="' + esc(sel) + '" class="px-4 py-2 rounded-xl border border-[#C89D54] bg-[#FFF9F1] text-[#6D1A36] text-xs font-extrabold" title="مشاركة رابط المتجر">↗ مشاركة</button>' + (isOwner ? '<button type="button" data-my-store="1" class="btn-primary px-4 py-2 rounded-xl text-xs font-bold">أكملي بيانات متجرك</button><button type="button" data-my-store-add="1" class="px-4 py-2 rounded-xl border border-[#4A332A] text-xs font-bold">إضافة منتج</button>' : '') + '<button type="button" data-shop-mid="' + esc(sel) + '" data-shop-name="' + esc(m.business_name || m.display_name || "متجر") + '" class="shop-head-contact btn-primary px-4 py-2 rounded-xl text-xs font-bold">📞 تواصل مع البائع</button><button type="button" data-shop-all="1" class="px-4 py-2 rounded-xl border border-[#4A332A] text-xs font-bold">← كل المتاجر</button></div></div>' + (products.length ? '' : '<div class="px-5 pb-5 text-sm text-[#735447]">' + emptyMessage + '</div>') + '</div>';
        bind();
      });
    }
    const normAr = s => String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
    function merchantInitial(m) {
      const name = String((m && (m.business_name || m.display_name)) || "م").trim();
      return esc(name.charAt(0) || "م");
    }
    function merchantAvatarHtml(m, cls = "w-16 h-16") {
      const name = m && (m.business_name || m.display_name) || "متجر";
      return m && m.avatar_url
        ? '<img src="' + esc(m.avatar_url) + '" alt="" loading="lazy" class="' + cls + ' rounded-full object-cover border-2 border-[#D9B87C] bg-white" />'
        : '<div class="' + cls + ' rounded-full bg-gradient-to-br from-[#EFE0C3] to-[#D9B87C] flex items-center justify-center text-2xl font-extrabold text-[#4A332A]" aria-label="' + esc(name) + '">' + merchantInitial(m) + '</div>';
    }
    function merchantRecord(id) {
      return shopMerchants.find(m => String(m.id) === String(id)) || shopData.find(p => String(p.merchant_id) === String(id)) || null;
    }
    function shopCountryCode(p) {
      const stored = String((p && (p.merchantCountry || p.country_code)) || "").trim().toUpperCase();
      if (stored && COUNTRIES_DATA[stored]) return stored;
      const city = String((p && (p.merchantCity || p.city)) || "").trim(); if (!city) return "";
      const c = COUNTRY_LIST.find(x => x.name === city || (x.cities || []).includes(city));
      return c ? c.code : "";
    }
    function drawShopCountryChips() {
      const box = document.getElementById("shopCountryChips"); if (!box) return;
      const counts = {};
      shopMerchants.forEach(m => { const code = shopCountryCode(m); if (code) counts[code] = (counts[code] || 0) + 1; });
      const codes = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || getCountryObj(a).name.localeCompare(getCountryObj(b).name, "ar"));
      if (shopCountrySel && !counts[shopCountrySel]) codes.push(shopCountrySel);
      box.innerHTML = '<button type="button" data-shop-country="" aria-pressed="' + (!shopCountrySel) + '">🌍 كل الدول (' + shopMerchants.length + ')</button>' +
        codes.map(code => '<button type="button" data-shop-country="' + code + '" aria-pressed="' + (shopCountrySel === code) + '">' + getCountryObj(code).flag + " " + esc(getCountryObj(code).name) + " (" + (counts[code] || 0) + ")</button>").join("");
      box.querySelectorAll("[data-shop-country]").forEach(b => { b.onclick = () => setShopCountry(b.dataset.shopCountry); });
    }
    function shopCountrySort(list) {
      const mine = db.selectedCountry || "SA";
      return list.map((p, i) => [p, i]).sort((a, b) => ((shopCountryCode(a[0]) === mine ? 0 : 1) - (shopCountryCode(b[0]) === mine ? 0 : 1)) || (a[1] - b[1])).map(x => x[0]);
    }
    async function drawShopBrands(grid) {
      const h = document.getElementById("shopStoreHead"); if (h) h.innerHTML = "";
      grid.innerHTML = '<p class="text-sm text-[#735447]">جاري التحميل...</p>';
      const list = shopCountrySel ? shopMerchants.filter(m => shopCountryCode(m) === shopCountrySel) : shopMerchants;
      if (shopCat !== "براندات" || appState.shopMerchant) return;
      grid.innerHTML = list.length ? list.map(m => '<button type="button" data-brand-id="' + esc(m.id) + '" class="flex flex-col items-center gap-2 p-3 glass-card rounded-2xl hover:-translate-y-0.5 transition">' + merchantAvatarHtml(m, "w-24 h-24") + '<span class="text-xs font-extrabold text-[#4A332A] text-center leading-tight">' + esc(m.business_name || m.display_name || "متجر") + "</span></button>").join("") : '<p class="text-sm text-[#735447]">لا توجد براندات بعد</p>';
      grid.querySelectorAll("[data-brand-id]").forEach(b => { b.onclick = () => { shopCat = ""; navigate("shop", { shopMerchant: b.dataset.brandId }); window.scrollTo(0, 0); }; });
    }
    function drawShop() {
      const grid = document.getElementById("shopGrid"); if (!grid) return;
      drawShopCountryChips();
      const chips = document.getElementById("shopCatChips");
      if (chips) { chips.innerHTML = ["", ...SHOP_CATS].map(c => '<button type="button" data-shop-cat="' + esc(c) + '" class="text-sm font-extrabold ' + (c === shopCat ? "bg-[#4A332A]" : "") + '">' + (c ? catLbl(c) : "الكل") + "</button>").join("");
        chips.querySelectorAll("[data-shop-cat]").forEach(b => { b.onclick = () => { shopCat = b.dataset.shopCat; drawShop(); }; }); }
      const icons = document.getElementById("shopCatIcons");
      if (icons) { icons.innerHTML = ["", ...SHOP_CATS].map(c => '<button type="button" data-shop-cat-icon="' + esc(c) + '" data-selected="' + (c === shopCat ? "1" : "0") + '" aria-label="' + esc(c ? catLbl(c) : "الكل") + '"><span class="shop-cat-icon-circle">' + (c ? (SHOP_CAT_ICON[c] || "✨") : "🛍️") + '</span><span class="shop-cat-name">' + (c ? catLbl(c) : "الكل") + "</span></button>").join("");
        icons.querySelectorAll("[data-shop-cat-icon]").forEach(b => { b.onclick = () => { shopCat = b.dataset.shopCatIcon; drawShop(); }; });
      }
      if (shopCat === "براندات" && !appState.shopMerchant && supabaseClient) { drawShopBrands(grid); return; }
      const q = (document.getElementById("shopSearch")?.value || "").trim().toLowerCase();
      const qt = normAr(q).split(/\s+/).filter(Boolean); const cSel = shopCountrySel;
      const list = shopData.filter(p => (!appState.shopMerchant || p.merchant_id === appState.shopMerchant) && (!shopCat || shopCatShow(p) === shopCat) && (!cSel || shopCountryCode(p) === cSel) && (!qt.length || (hay => qt.every(t => hay.includes(t)))(normAr([p.name, p.category, p.description, p.merchantName, p.merchantCity, p.merchantDistrict, (COUNTRIES_DATA[shopCountryCode(p)] || {}).name].join(" ")))));
      drawShopHead();
      const countEl = document.getElementById("shopCount");
      if (countEl) countEl.textContent = shopData.length ? "عرض " + list.length + " من " + shopData.length + " منتج" + (cSel ? " في " + getCountryObj(cSel).flag + " " + getCountryObj(cSel).name : " في كل الدول") : "";
      const shopCardHtml = p => `
        <div class="glass-card rounded-2xl overflow-hidden flex flex-col${p.status === "sold" ? " opacity-60" : ""}">
          ${p.image_url ? `<button type="button" data-product-id="${esc(p.id)}" class="block w-full"><img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" class="w-full h-48 object-cover" /></button>` : `<button type="button" data-product-id="${esc(p.id)}" class="block w-full"><div class="w-full h-48 bg-gradient-to-br from-[#EFE0C3] to-[#D9B87C] flex items-center justify-center text-4xl">🛍️</div></button>`}
          <div class="p-4 space-y-1.5 flex-1 flex flex-col">
            <button type="button" data-product-id="${esc(p.id)}" class="font-extrabold text-[#4A332A] text-right">${esc(p.name)}${p.status === "sold" ? ' <span class="text-xs text-emerald-700">✅ تم البيع</span>' : ""}</button>
            <div class="text-xs text-[#735447]"><button type="button" data-shop-store="${esc(p.merchant_id)}" class="font-bold underline">${esc(p.merchantName || "البائع")}</button>${shopCountryCode(p) ? " · " + getCountryObj(shopCountryCode(p)).flag + " " + esc(p.merchantCountryName || getCountryObj(shopCountryCode(p)).name) : ""}${p.merchantCity ? " · " + esc(p.merchantCity) : ""}${" · " + esc(catLbl(shopCatShow(p)))}</div>
            <div class="text-xs leading-relaxed text-[#4A332A] flex-1">${esc(p.description || "")}</div>
            <div class="text-base font-extrabold text-[#6D1A36]">${esc(p.price)} ${esc(p.currency)}</div>
            ${p.status === "sold" ? '<div class="py-2 rounded-xl text-xs font-bold text-center bg-[#EFE0C3] text-[#735447]">تم البيع</div>' : `<div class="grid grid-cols-2 gap-2"><button type="button" data-add-cart="1" data-pid="${esc(p.id)}" data-name="${esc(p.name)}" data-price="${esc(p.price)}" data-currency="${esc(p.currency)}" data-mid="${esc(p.merchant_id)}" data-store="${esc(p.merchantName || "البائع")}" data-image="${esc(p.image_url || "")}" class="py-2 rounded-xl text-xs font-bold border border-[#4A332A] bg-white">🛒 أضف للسلة</button><button data-shop-mid="${esc(p.merchant_id)}" data-shop-pid="${esc(p.id)}" data-shop-name="${esc(p.merchantName || "البائع")}" class="shop-contact-btn btn-primary py-2 rounded-xl text-xs font-bold">📞 تواصل مع البائع</button></div>`}
          </div>
        </div>`;
      const shopEmptyHtml = '<div class="text-sm text-[#735447] space-y-2"><p>' + (cSel ? "لا توجد منتجات من " + getCountryObj(cSel).flag + " " + esc(getCountryObj(cSel).name) + " تطابق اختيارك حالياً." : "لا توجد منتجات تطابق اختيارك حالياً.") + '</p>' + (cSel ? '<button type="button" data-clear-country="1" class="px-4 py-2 rounded-xl border border-[#4A332A] text-xs font-bold">عرض كل الدول</button>' : "") + "</div>";
      const shopOrdered = soldLast(featSort(shopCountrySort(list)));
      const shopSectionsMode = !shopCat && !String(q || "").trim() && !appState.shopMerchant;
      if (shopSectionsMode) {
        grid.className = "space-y-6";
        grid.innerHTML = shopSectionsHtml(shopOrdered, shopEmptyHtml, shopCardHtml);
      } else {
        grid.className = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4";
        grid.innerHTML = shopOrdered.map(p => shopCardHtml(p)).join("") || shopEmptyHtml;
      }
      grid.querySelectorAll(".shop-contact-btn").forEach(b => { b.onclick = () => { const pp = shopData.find(x => x.id === b.dataset.shopPid); showMerchantContact(b.dataset.shopMid, b.dataset.shopName, pp ? { id: pp.id, name: pp.name, price: pp.price, currency: pp.currency } : null); }; });
      grid.querySelectorAll("[data-shop-store]").forEach(b => { b.onclick = () => { navigate("shop", { shopMerchant: b.dataset.shopStore }); window.scrollTo(0, 0); }; });
      grid.querySelectorAll("[data-clear-country]").forEach(b => { b.onclick = () => setShopCountry(""); });
      grid.querySelectorAll("[data-shop-sec-more]").forEach(b => { b.onclick = () => { const id = b.dataset.shopSecMore; if (id === "new") return; shopExpandedSec[id] = !shopExpandedSec[id]; void drawShop(); }; });
      grid.querySelectorAll("[data-shop-sec-open]").forEach(b => { b.onclick = () => { shopCat = b.dataset.shopSecOpen; void drawShop(); const c = document.getElementById("shopCount"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); }; });
      if (window.productPageBindCards) window.productPageBindCards(grid);
    }
const rtSt = { sum: {}, psum: {}, my: null, pick: 0 };
const rtMsgs = [["only customer accounts", "التقييم لحسابات العملاء فقط"], ["your own", "لا يمكنك تقييم متجرك أو منتجك"], ["new accounts", "الحسابات الجديدة تعطي نجوماً فقط، والتعليق يُفتح بعد 24 ساعة"], ["links are not", "ممنوع وضع روابط في التعليق"], ["phone numbers", "ممنوع وضع أرقام جوال في التعليق"], ["too long", "التعليق طويل، الحد 500 حرف"], ["daily rating limit", "وصلتِ للحد اليومي للتقييم، جرّب غداً"], ["not found", "غير موجود"], ["not allowed", "غير مسموح"]];
const rtErr = e => { const m = String((e && e.message) || e || "").toLowerCase(); const h = rtMsgs.find(x => m.indexOf(x[0]) >= 0); return h ? h[1] : "تعذر الحفظ، حاولي لاحقاً"; };
const rtStars = v => { const r = Math.round(Number(v) || 0); return '<span style="color:#C8962E;letter-spacing:1px">' + "★".repeat(r) + '<span style="color:#D9CFC4">' + "★".repeat(5 - r) + "</span></span>"; };
const rtLine = s => (s && Number(s.count)) ? rtStars(s.avg) + ' <span class="text-[11px] font-bold text-[#4A332A]">' + Number(s.avg).toFixed(1) + '</span> <span class="text-[11px] text-[#735447]">(' + s.count + ")</span>" : rtStars(0) + ' <span class="text-[11px] text-[#735447]">(0)</span>';
const rtChip = s => (s && Number(s.count)) ? '<span style="color:#C8962E">★</span> <span class="text-[11px] font-bold text-[#4A332A]">' + Number(s.avg).toFixed(1) + '</span> <span class="text-[11px] text-[#735447]">(' + s.count + ' تقييم)</span>' : '<span style="color:#C9BDB0">☆</span> <span class="text-[11px] text-[#735447]">0</span>';
const rtUser = () => { const u = currentUser(); return (u && supabaseClient && u.auth_user_id) ? u : null; };
const rtIsClient = () => { const u = rtUser(); return !!(u && u.role === "client"); };
const rtIsMod = () => { const u = rtUser(); return !!(u && (u.role === "admin" || u.role === "moderator")); };
const rtIsMerchant = () => { const u = rtUser(); return !!(u && u.role === "merchant"); };
const rtDate = d => { try { return new Date(d).toLocaleDateString("ar-SA-u-nu-latn"); } catch (e) { return ""; } };
