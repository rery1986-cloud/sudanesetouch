    // =========================================================================
    // 6. ROLE-BASED DASHBOARDS (CLIENT / PROVIDER / ADMIN)
    // =========================================================================
    function renderDashboard() {
      const user = currentUser();
      if (!user) return `<div class="p-10 text-center">يرجى تسجيل الدخول للوصول إلى لوحة التحكم.</div>`;
      if (user.role === "client") return renderClientDashboard(user);
      if (user.role === "provider") return renderProviderDashboard(user);
      if (user.role === "merchant") return renderMerchantDashboard(user);
      return renderAdminDashboard(user);
    }

    function realBookingsOnly() {
      return (db.bookings || []).filter(b => { const c = (db.users || []).find(u => u.id === b.client_id); return c && !c.is_demo; });
    }
    function renderDemandBars(list) {
      const counts = {}; let total = 0;
      (list || []).filter(b => b.status !== "cancelled" && b.status !== "rejected").forEach(b => {
        const sv = (db.services || []).find(x => x.id === b.service_id);
        const k = sv && sv.title ? sv.title : "خدمة";
        counts[k] = (counts[k] || 0) + 1; total++;
      });
      const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3);
      if (!rows.length) return '<p class="text-xs text-[#735447]">سيظهر التحليل هنا بعد وصول حجوزات حقيقية.</p>';
      const cols = ["#6D1A36", "#C89D54", "#C98E88"];
      return '<div class="space-y-2 text-xs">' + rows.map((r, i) => { const p = Math.round(r[1] * 100 / total); return '<div><div class="flex justify-between mb-1"><span>' + esc(r[0]) + '</span><span class="font-bold">' + p + '%</span></div><div class="h-2 rounded-full bg-[#F3EAE0] overflow-hidden"><div class="h-full" style="width:' + p + '%;background:' + cols[i] + '"></div></div></div>'; }).join("") + "</div>";
    }
    function prStars(n) { n = Math.max(0, Math.min(5, Number(n) || 0)); return "★".repeat(n) + "☆".repeat(5 - n); }
    async function loadPlatformReviews() {
      const el = document.getElementById("platformReviewsBody"); if (!el) return;
      if (!supabaseClient) { el.textContent = "لا توجد تقييمات بعد."; return; }
      const r = await supabaseClient.rpc("list_platform_reviews");
      const box = document.getElementById("platformReviewsBody"); if (!box) return;
      const d = r.data || { count: 0, items: [] };
      if (r.error || !d.items || !d.items.length) { box.innerHTML = '<div class="text-center py-8 glass-card rounded-3xl text-[#735447] font-semibold">لا توجد تقييمات بعد. كوني أول من يقيّم لمسة! ✨</div>'; return; }
      box.innerHTML = '<p class="text-sm font-bold text-[#4A332A] mb-3"><span class="text-[#C89D54]">' + prStars(Math.round(Number(d.avg) || 0)) + "</span> " + esc(String(d.avg)) + " من 5 • " + esc(String(d.count)) + " تقييم</p>"
        + '<div class="grid grid-cols-1 md:grid-cols-3 gap-4">' + d.items.map(x => '<div class="glass-card p-4 rounded-2xl"><div class="text-[#C89D54] text-sm">' + prStars(x.rating) + '</div><p class="text-sm text-[#4A332A] mt-1">' + esc(x.comment || "") + '</p><p class="text-[11px] text-[#735447] mt-2">' + esc(x.display_name) + " • " + esc(new Date(x.created_at).toLocaleDateString("ar")) + "</p></div>").join("") + "</div>";
    }
    async function openPlatformReviewModal() {
      const u = currentUser();
      if (!u || u.is_demo || !supabaseClient) { showToast("سجّل الدخول بحسابك أولاً لتقييم لمسة", "warn"); return showAuthModal(); }
      if (!["client", "provider", "merchant"].includes(u.role)) return showToast("التقييم متاح للعملاء ومقدمي الخدمات والبائعين", "warn");
      let rating = 0, comment = "", status = "";
      const mine = await supabaseClient.rpc("get_my_platform_review");
      if (mine.data) { rating = Number(mine.data.rating) || 0; comment = mine.data.comment || ""; status = mine.data.status || ""; }
      openModal('<h2 class="text-xl font-extrabold text-[#4A332A] mb-3">⭐ قيّمي منصة لمسة</h2>'
        + '<div id="prStarRow" class="flex gap-1 text-3xl text-[#C89D54] mb-3" dir="ltr"></div>'
        + '<textarea id="prComment" maxlength="500" rows="4" placeholder="رأيك في لمسة (اختياري)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm mb-2"></textarea>'
        + '<p class="text-[11px] text-[#735447] mb-3">يظهر اسمك الأول وتقييمك للجميع فوراً. لك تقييم واحد، ويمكنك تعديله. وللإدارة حق إخفاء أي تقييم مسيء.' + (status === "pending" ? " تقييمك الحالي بانتظار الاعتماد." : status === "hidden" ? " تقييمك الحالي غير ظاهر." : "") + "</p>"
        + '<button type="button" id="prSaveBtn" class="btn-primary w-full py-2.5 rounded-xl font-bold text-sm">حفظ التقييم</button>');
      const row = document.getElementById("prStarRow"), ta = document.getElementById("prComment"); ta.value = comment;
      const paint = () => { row.innerHTML = [1, 2, 3, 4, 5].map(n => '<button type="button" data-pr-star="' + n + '" class="px-0.5">' + (n <= rating ? "★" : "☆") + "</button>").join(""); };
      paint();
      row.onclick = ev => { const b = ev.target.closest("[data-pr-star]"); if (!b) return; rating = Number(b.dataset.prStar); paint(); };
      document.getElementById("prSaveBtn").onclick = async () => {
        if (!rating) return showToast("اختر عدد النجوم أولاً", "warn");
        const btn = document.getElementById("prSaveBtn"); btn.disabled = true;
        const r = await supabaseClient.rpc("save_platform_review", { p_rating: rating, p_comment: ta.value });
        if (r.error) { btn.disabled = false; return showToast("تعذر حفظ التقييم: " + r.error.message, "error"); }
        closeModal(); showToast("شكراً لك! ظهر تقييمك في الصفحة الرئيسية."); void loadPlatformReviews();
      };
    }
    async function loadAdminPlatformReviews() {
      const el = document.getElementById("adminPlatformReviewsBox"); if (!el) return;
      const r = await supabaseClient.rpc("admin_list_platform_reviews");
      const box = document.getElementById("adminPlatformReviewsBox"); if (!box) return;
      if (r.error) { box.classList.add("hidden"); return; }
      const ST = { pending: "بانتظار الاعتماد", approved: "ظاهر", hidden: "مخفي" };
      const rows = (r.data || []).map(x => '<div class="p-3 rounded-xl bg-white border border-[#E8DACA] space-y-1"><div class="flex justify-between gap-2"><strong>' + esc(x.display_name) + ' <span class="text-[#C89D54]">' + prStars(x.rating) + '</span></strong><span class="text-[11px]">' + esc(ST[x.status] || x.status) + "</span></div>"
        + (x.comment ? '<p class="text-xs">' + esc(x.comment) + "</p>" : "") + '<p class="text-[10px] text-[#735447]" dir="ltr">' + esc(x.email || "") + '</p><div class="flex gap-2">'
        + (x.status !== "approved" ? '<button type="button" data-pr-id="' + esc(x.id) + '" data-pr-s="approved" class="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold">اعتماد</button>' : "")
        + (x.status !== "hidden" ? '<button type="button" data-pr-id="' + esc(x.id) + '" data-pr-s="hidden" class="px-3 py-1 rounded-lg bg-rose-700 text-white text-[11px] font-bold">إخفاء</button>' : "") + "</div></div>").join("");
      box.innerHTML = '<strong class="text-sm text-[#4A332A]">⭐ تقييمات المنصة (' + (r.data || []).length + ")</strong>" + '<div class="space-y-2 mt-2">' + (rows || "لا توجد تقييمات بعد.") + "</div>";
      box.onclick = async ev => {
        const b = ev.target.closest("[data-pr-id]"); if (!b) return; b.disabled = true;
        const rr = await supabaseClient.rpc("admin_set_platform_review_status", { p_id: b.dataset.prId, p_status: b.dataset.prS });
        if (rr.error) { b.disabled = false; return showToast("تعذر التحديث: " + rr.error.message, "error"); }
        showToast("تم التحديث"); void loadAdminPlatformReviews();
      };
    }
    function showWelcomeSplash() {
      try {
        if (localStorage.getItem("lamsa_welcome_seen")) return;
        for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (k.indexOf("sb-") === 0 && k.indexOf("auth-token") > -1) return; }
      } catch (e) { return; }
      if (document.getElementById("welcomeSplash")) return;
      const el = document.createElement("div");
      el.id = "welcomeSplash";
      el.className = "fixed inset-0 z-[90] flex items-center justify-center p-4 bg-[#4A332A]/90 backdrop-blur-sm";
      el.innerHTML = '<div class="relative w-full max-w-md max-h-full overflow-y-auto rounded-3xl bg-[#FBF7F2] p-6 text-center shadow-2xl">'
        + '<button type="button" id="welcomeCloseBtn" aria-label="إغلاق" class="absolute top-3 left-3 w-9 h-9 rounded-full bg-white text-[#4A332A] font-bold">✕</button>'
        + '<img src="/assets/logo.jpg" alt="Sudanese Touch" class="w-40 h-40 mx-auto rounded-3xl object-cover shadow-md mb-4" />'
        + '<p class="text-xs font-extrabold tracking-[0.25em] text-[#B3746E] mb-1">SUDANESE TOUCH</p>'
        + '<h1 class="text-3xl font-extrabold text-[#4A332A] mb-3">سودانيز تاتش</h1>'
        + '<p class="text-lg font-extrabold text-[#6D1A36] mb-3">السودان واحد يجمعنا وين ما كنا، ولمتنا واحدة.</p>'
        + '<p class="text-sm text-[#735447] leading-relaxed mb-4">رجالاً ونساءً، في كل دول العالم.</p>'
        + '<button type="button" id="welcomeStartBtn" class="btn-primary w-full py-3 rounded-xl font-extrabold">ابدأ الآن</button>'
        + '<p class="text-[10px] text-[#735447] mt-3">اسحب للأعلى للدخول</p></div>';
      document.body.appendChild(el);
      const done = () => { try { localStorage.setItem("lamsa_welcome_seen", "1"); } catch (e) {} el.remove(); };
      document.getElementById("welcomeStartBtn").onclick = done;
      document.getElementById("welcomeCloseBtn").onclick = done;
      let y0 = null;
      el.addEventListener("touchstart", ev => { y0 = ev.touches[0].clientY; }, { passive: true });
      el.addEventListener("touchend", ev => { if (y0 !== null && y0 - ev.changedTouches[0].clientY > 60) done(); y0 = null; }, { passive: true });
    }
    let sessionCheckBusy = false;
    async function ensureLiveSession() {
      if (!supabaseClient || sessionCheckBusy) return true;
      const u = currentUser();
      if (!u || u.is_demo) return true;
      sessionCheckBusy = true;
      try {
        const r = await supabaseClient.auth.getSession();
        if (r.error || (r.data && r.data.session)) return true;
        db.currentUserId = null; verifiedAdminUserId = null; saveDB();
        renderHeader(); renderMain();
        showToast("انتهت جلستك. سجّل الدخول من جديد.", "warn");
        setTimeout(() => { try { showLoginModal(); } catch (e) {} }, 400);
        return false;
      } catch (e) { return true; } finally { sessionCheckBusy = false; }
    }
    function renderAccountSummary(user) {
      const roleNames = { client: "عميل", provider: "مقدم خدمة", merchant: "تاجر / صاحب بازار", moderator: "مشرف", admin: "الإدارة" };
      const roleName = roleNames[user.role] || user.role || "مستخدم";
      const __pp = user.role === "provider" ? db.providerProfiles.find(x => x.user_id === user.id) : null;
      const shownName = (__pp && __pp.display_name) || user.full_name;
      const countryName = user.country ? getCountryObj(user.country).name : "غير محددة";
      const __dist = String(user.district || (__pp && __pp.district) || "").trim(); const __cd = [user.city, __dist ? (/^حي\s/.test(__dist) ? __dist : "حي " + __dist) : ""].filter(Boolean).join("، "); const location = [user.country ? countryName : "", __cd].filter(Boolean).join(" • ") || "غير محدد";
      const extraLabel = user.role === "provider" ? "التخصص" : user.role === "merchant" ? "المتجر / البازار" : "نوع الحساب";
      const extraValue = user.role === "provider" ? (user.specialty || "لم يُحدد بعد") : user.role === "merchant" ? (user.store_name || "لم يُحدد بعد") : "حساب عميل";
      const status = user.is_active === false
        ? { text: "الحساب معطل", cls: "bg-rose-100 text-rose-800 border-rose-200" }
        : { text: "الحساب نشط", cls: "bg-emerald-100 text-emerald-800 border-emerald-200" };
      return `
        <div class="glass-card p-5 rounded-3xl border border-[#E8DACA] bg-gradient-to-l from-[#FFF9F1] to-white">
          <div class="flex flex-wrap items-start justify-between gap-4">
            <div class="flex items-center gap-3">
              <div class="w-14 h-14 rounded-2xl bg-[#6D1A36] text-white flex items-center justify-center text-2xl font-extrabold">${esc((shownName || "م").trim().charAt(0) || "م")}</div>
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h2 class="text-lg font-extrabold text-[#4A332A]">بيانات حسابك</h2>
                  <span class="px-2.5 py-1 rounded-full border text-[11px] font-bold ${status.cls}">${status.text}</span>
                </div>
                <p class="text-sm font-bold text-[#735447] mt-1">${esc(shownName || "مستخدم لمسة")} • ${esc(roleName)}</p>
              </div>
            </div>
            <span class="px-3 py-1.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-[11px] font-bold">${user.is_demo ? "حساب تجريبي" : "حساب مرتبط بـ Supabase"}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-5 text-xs">
            <div class="p-3 rounded-2xl bg-white border border-[#E8DACA]"><div class="text-[#735447] mb-1">البريد الإلكتروني</div><div class="font-bold text-[#4A332A] break-all" dir="ltr">${esc(user.email || "غير متوفر")}</div></div>
            <div class="p-3 rounded-2xl bg-white border border-[#E8DACA]"><div class="text-[#735447] mb-1">رقم الجوال</div><div class="font-bold text-[#4A332A]" dir="ltr">${esc(user.phone_private || "غير مضاف")}</div></div>
            <div class="p-3 rounded-2xl bg-white border border-[#E8DACA]"><div class="text-[#735447] mb-1">الموقع</div><div class="font-bold text-[#4A332A]">📍 ${esc(location)}</div></div>
            <div class="p-3 rounded-2xl bg-white border border-[#E8DACA]"><div class="text-[#735447] mb-1">${extraLabel}</div><div class="font-bold text-[#4A332A]">${esc(extraValue)}</div></div>
          </div>
          ${user.district ? `<p class="mt-3 text-xs text-[#735447]">الحي: <strong class="text-[#4A332A]">${esc(user.district)}</strong></p>` : ""}
          ${user.is_demo ? "" : '<div class="mt-4 pt-3 border-t border-[#E8DACA] flex flex-wrap gap-3"><button type="button" id="editMyProfileBtn" class="text-xs font-bold text-[#6D1A36] hover:underline">✏️ تعديل بياناتي</button><button type="button" id="deleteMyAccountBtn" class="text-xs font-bold text-rose-700 hover:underline">🗑️ حذف حسابي نهائياً</button></div>'}
        </div>
      `;
    }
    async function openMyProfileEditor() {
      const user = currentUser(); if (!user || !supabaseClient) return;
      openModal('<h2 class="text-xl font-extrabold text-[#4A332A] mb-3">✏️ تعديل بياناتي</h2><form id="myProfileEditForm" class="space-y-3"><input name="full_name" required maxlength="100" value="' + esc(user.full_name || "") + '" class="w-full px-3 py-2 rounded-xl bg-white border" placeholder="الاسم الكامل" /><input name="phone" required maxlength="30" value="' + esc(user.phone_private || "") + '" class="w-full px-3 py-2 rounded-xl bg-white border" dir="ltr" placeholder="الجوال" /><input name="country" maxlength="60" value="' + esc(user.country || "") + '" class="w-full px-3 py-2 rounded-xl bg-white border" placeholder="الدولة" /><input name="city" maxlength="80" value="' + esc(user.city || "") + '" class="w-full px-3 py-2 rounded-xl bg-white border" placeholder="المدينة" /><input name="district" maxlength="80" value="' + esc(user.district || "") + '" class="w-full px-3 py-2 rounded-xl bg-white border" placeholder="الحي (اختياري)" /><div id="myProfileEditError"></div><button type="submit" class="btn-primary w-full py-2.5 rounded-xl font-bold">حفظ البيانات</button></form>');
      const form = document.getElementById("myProfileEditForm"); if (!form) return;
      form.onsubmit = async e => {
        e.preventDefault(); const btn = form.querySelector("button[type=submit]"); if (btn.disabled) return; btn.disabled = true;
        const fd = new FormData(form); const payload = { p_full_name: String(fd.get("full_name") || ""), p_phone: String(fd.get("phone") || ""), p_country: String(fd.get("country") || ""), p_city: String(fd.get("city") || ""), p_district: String(fd.get("district") || "") };
        const r = await supabaseClient.rpc("update_my_profile", payload); const errBox = document.getElementById("myProfileEditError");
        if (r.error) { showFixedSaveError(r.error.message, () => form.requestSubmit()); if (errBox) errBox.textContent = ""; btn.disabled = false; return; }
        Object.assign(user, { full_name: payload.p_full_name.trim().slice(0, 100), phone_private: payload.p_phone.trim().slice(0, 30), country: payload.p_country.trim().slice(0, 60), city: payload.p_city.trim().slice(0, 80), district: payload.p_district.trim().slice(0, 80) });
        saveDB(); closeModal(); renderHeader(); renderMain(); showToast("تم تحديث بياناتك");
      };
    }
    function renderOperationsPanel(user) {
      const statusMap = {
        pending: { label: "قيد الانتظار", cls: "bg-amber-100 text-amber-800" },
        accepted: { label: "مقبول", cls: "bg-blue-100 text-blue-800" },
        confirmed: { label: "مؤكد", cls: "bg-indigo-100 text-indigo-800" },
        completed: { label: "مكتمل", cls: "bg-emerald-100 text-emerald-800" },
        cancelled: { label: "ملغي", cls: "bg-stone-200 text-stone-700" },
        rejected: { label: "مرفوض", cls: "bg-rose-100 text-rose-800" }
      };
      if (user.role === "client") {
        const bookings = db.bookings.filter(b => b.client_id === user.id).slice().reverse();
        return `
          <div class="glass-card p-5 rounded-3xl space-y-4 border border-[#E8DACA]">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div><h2 class="text-lg font-extrabold text-[#4A332A]">إدارة طلباتي وحجوزاتي</h2><p class="text-xs text-[#735447] mt-1">تابعي حالة طلبات الخدمات ومواعيدك الأخيرة.</p></div>
              <a href="/experts" data-nav="explore" class="nav-btn btn-rose px-3 py-2 rounded-xl text-xs font-bold">+ طلب خدمة جديدة</a>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
              <div class="p-3 rounded-2xl bg-[#FBF7F2]"><div class="text-lg font-extrabold text-[#4A332A]">${bookings.length}</div><div class="text-[#735447]">كل الطلبات</div></div>
              <div class="p-3 rounded-2xl bg-amber-50"><div class="text-lg font-extrabold text-amber-800">${bookings.filter(b => b.status === "pending").length}</div><div class="text-amber-900">قيد الانتظار</div></div>
              <div class="p-3 rounded-2xl bg-indigo-50"><div class="text-lg font-extrabold text-indigo-800">${bookings.filter(b => ["accepted", "confirmed"].includes(b.status)).length}</div><div class="text-indigo-900">قادمة</div></div>
              <div class="p-3 rounded-2xl bg-emerald-50"><div class="text-lg font-extrabold text-emerald-800">${bookings.filter(b => b.status === "completed").length}</div><div class="text-emerald-900">مكتملة</div></div>
            </div>
            <div class="space-y-2">
              ${bookings.slice(0, 3).map(b => {
                const svc = db.services.find(s => s.id === b.service_id);
                const prov = db.providerProfiles.find(p => p.id === b.provider_id);
                const st = statusMap[b.status] || statusMap.pending;
                return `<div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-2 text-xs"><div><div class="font-bold text-[#4A332A]">${esc(svc?.title || "طلب خدمة")}</div><div class="text-[#735447] mt-1">${esc(prov?.display_name || "مقدم خدمة")} • ${esc(b.booking_date || "موعد غير محدد")} ${esc(b.booking_time || "")}</div></div><span class="px-2.5 py-1 rounded-full font-bold ${st.cls}">${st.label}</span></div>`;
              }).join("") || `<p class="text-xs text-[#735447]">لا توجد طلبات بعد. ابدئي باختيار خدمة من الاستكشاف.</p>`}
            </div>
          </div>
        `;
      }
      if (user.role === "provider") {
        const profile = db.providerProfiles.find(p => p.user_id === user.id);
        const services = profile ? db.services.filter(s => s.provider_id === profile.id) : [];
        const bookings = profile ? db.bookings.filter(b => b.provider_id === profile.id).slice().reverse() : [];
        return `
          <div class="glass-card p-5 rounded-3xl space-y-4 border border-[#E8DACA]">
            <div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-lg font-extrabold text-[#4A332A]">إدارة خدماتي وطلبات العملاء</h2><p class="text-xs text-[#735447] mt-1">راجع الخدمات المنشورة والطلبات الواردة من العملاء.</p><button type="button" data-adreq class="px-3 py-2 rounded-xl bg-[#6D1A36] text-white text-xs font-bold">📢 طلب إعلان / إعلاناتي</button></div><span class="px-3 py-1.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">${services.length} خدمات • ${bookings.length} طلبات</span></div>
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div class="rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] p-4 space-y-2"><h3 class="font-bold text-sm text-[#4A332A]">الخدمات المنشورة</h3>${services.slice(0, 4).map(s => `<div class="flex items-center justify-between gap-2 text-xs"><span class="font-semibold">${esc(s.title)}</span><span class="text-[#B3746E] font-bold">${esc(String(s.price_sar || 0))} ${curOfProv(s.provider_id)}</span></div>`).join("") || `<p class="text-xs text-[#735447]">لم تضيفي خدمات بعد.</p>`}</div>
              <div class="rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] p-4 space-y-2"><h3 class="font-bold text-sm text-[#4A332A]">أحدث الطلبات</h3>${bookings.slice(0, 4).map(b => { const st = statusMap[b.status] || statusMap.pending; return `<div class="flex items-center justify-between gap-2 text-xs"><span class="font-semibold">${esc(b.booking_date || "طلب خدمة")} • ${esc(b.booking_time || "")}</span><span class="px-2 py-0.5 rounded-full font-bold ${st.cls}">${st.label}</span></div>`; }).join("") || `<p class="text-xs text-[#735447]">لا توجد طلبات واردة بعد.</p>`}</div>
            </div>
            <p class="text-[11px] text-[#735447]">يمكنك إدارة تفاصيل الخدمات والطلبات من الأقسام التفصيلية أسفل هذه البطاقة.</p>
          </div>
        `;
      }
      if (user.role === "merchant") {
        const ads = getVisualAds().filter(ad => Number(ad.owner_user_id) === Number(user.id));
        const activeAds = ads.filter(ad => ad.is_active !== false);
        return `
          <div class="glass-card p-5 rounded-3xl space-y-4 border border-[#E8DACA]">
            <div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-lg font-extrabold text-[#4A332A]">إدارة إعلاناتي وبازاراتي</h2><p class="text-xs text-[#735447] mt-1">راجع الإعلانات الخاصة بمتجرك وتابعي حالتها.</p></div><span class="px-3 py-1.5 rounded-full bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">${activeAds.length} نشطة من ${ads.length}</span></div>
            <div class="space-y-2">${ads.slice().reverse().slice(0, 4).map(ad => `<div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-2 text-xs"><div><div class="font-bold text-[#4A332A]">${esc(ad.title || "إعلان بدون عنوان")}</div><div class="text-[#735447] mt-1">${esc(ad.ad_type === "bazaar" ? "بازار / فعالية" : ad.ad_type === "product" ? "منتجات" : "إعلان عام")} • ${esc(ad.city || "كل المدن")}</div></div><span class="px-2.5 py-1 rounded-full font-bold ${ad.is_active === false ? "bg-stone-200 text-stone-700" : "bg-emerald-100 text-emerald-800"}">${ad.is_active === false ? "مخفي" : "نشط"}</span></div>`).join("") || `<p class="text-xs text-[#735447]">لم تنشري إعلانات أو بازارات بعد.</p>`}</div>
            <p class="text-[11px] text-[#735447]">يمكنك إضافة إعلان أو تعديل إعلاناتك من نموذج إدارة الإعلانات أسفل البطاقة.</p><button type="button" data-adreq class="px-3 py-2 rounded-xl bg-[#6D1A36] text-white text-xs font-bold">📢 طلب إعلان (يظهر بعد الاعتماد)</button>
          </div>
        `;
      }
      return "";
    }
    function renderClientLegacyDashboard(user) {
      const myBookings = db.bookings.filter(b => b.client_id === user.id).slice().reverse();
      const myFavs = db.providerProfiles.filter(p => db.favorites.includes(p.id));
      const myMsgs = db.messages.filter(m => m.sender_id === user.id || m.receiver_id === user.id);

      return `
        <section class="max-w-6xl mx-auto px-4 py-8 space-y-6">
          ${renderAccountSummary(user)}
          ${renderOperationsPanel(user)}
          <div class="glass-card p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 class="text-2xl font-extrabold text-[#4A332A]">مرحباً ${esc(user.full_name)} 🌷</h1>
              <p class="text-sm text-[#735447]">حساب عميل • ${esc(user.city)} • ${myBookings.length} حجوزات</p>
            </div>
            <a href="/experts" data-nav="explore" class="nav-btn btn-rose px-4 py-2 rounded-xl text-sm font-bold">+ حجز خدمة جديدة</a>
          </div>

          <div id="clientDiscountBox" class="glass-card p-6 rounded-3xl hidden"></div>

          <!-- Bookings -->
          <div class="glass-card p-6 rounded-3xl space-y-4">
            <h2 class="text-xl font-bold text-[#4A332A]">حجوزاتي</h2>
            <div class="space-y-3">
              ${myBookings.length ? myBookings.map(b => {
                const svc = db.services.find(s => s.id === b.service_id);
                const prov = db.providerProfiles.find(p => p.id === b.provider_id);
                const st = BOOKING_STATUS_MAP[b.status] || BOOKING_STATUS_MAP.pending;
                const alreadyReviewed = db.reviews.some(r => r.booking_id === b.id);
                return `
                  <div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-4">
                    <div class="space-y-1">
                      <div class="flex items-center gap-2">
                        <span class="font-bold text-[#4A332A]">${esc(svc ? svc.title : "خدمة")}</span>
                        <span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${st.cls}">${st.label}</span>
                      </div>
                      <p class="text-xs text-[#735447]">مقدم الخدمة: ${esc(prov ? prov.display_name : "")} • 📅 ${b.booking_date} الساعة ${b.booking_time}</p>
                      <p class="text-xs text-[#735447]">المكان: ${lamsaBookingPlace(b, prov)} • السعر: <strong>${b.total_price_sar} ${curOfProv(b.provider_id)}</strong></p>
                      ${(b.status === "confirmed" || b.status === "completed") ? `<p class="text-xs font-bold text-emerald-800" data-bk-phone="${b.id}">📞 جاري جلب رقم مقدم الخدمة...</p>` : (b.status === "pending" ? `<p class="text-[11px] text-[#735447]">🔒 يظهر رقم مقدم الخدمة بعد قبولها للحجز</p>` : "")}
                    </div>
                    <div class="flex flex-wrap gap-2">
                      <button data-msg-prov="${prov && prov.supabase_id ? prov.supabase_id : ""}" class="msg-prov-bk-btn px-3 py-1.5 rounded-xl border border-[#4A332A] text-xs font-bold">💬 مراسلة مقدم الخدمة</button>
                      ${(b.status === "pending" || b.status === "accepted" || b.status === "confirmed")
                        ? `<button data-cancel-bk="${b.id}" class="cancel-bk-btn px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold">إلغاء الحجز</button>` : ""}
                      ${b.status === "completed" && !alreadyReviewed
                        ? `<button data-review-bk="${b.id}" class="review-bk-btn btn-primary px-3 py-1.5 rounded-xl text-xs font-bold">⭐ تقييم الخدمة</button>` : ""}
                      ${alreadyReviewed ? `<span class="text-xs font-bold text-emerald-700">✓ تم التقييم</span>` : ""}
                      <button data-dispute-bk="${b.id}" class="dispute-bk-btn px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold">⚖️ شكوى / نزاع</button>
                    </div>
                  </div>
                `;
              }).join("") : `<p class="text-sm text-[#735447]">لا توجد حجوزات حتى الآن.</p>`}
            </div>
          </div>

          <!-- Smart Waitlist & Disputes -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div class="glass-card p-6 rounded-3xl space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="text-lg font-bold text-[#4A332A]">🔔 قائمة الانتظار الذكية</h2>
                <span class="text-[11px] px-2.5 py-0.5 rounded-full bg-[#EFE0C3] font-bold">إشعار فوري عند توفر موعد</span>
              </div>
              <div class="space-y-2">
                ${(db.waitlist || []).filter(w => w.client_id === user.id).map(w => {
                  const prov = db.providerProfiles.find(p => p.id === w.provider_id);
                  const svc = db.services.find(s => s.id === w.service_id);
                  return `
                    <div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div class="font-bold text-[#4A332A]">${esc(prov ? prov.display_name : "")} — ${esc(svc ? svc.title : "خدمة")}</div>
                        <div class="text-[#735447]">📅 ${w.preferred_date} • ${w.time_window}</div>
                      </div>
                      <span class="px-2.5 py-1 rounded-full font-bold ${w.status === "notified" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}">
                        ${w.status === "notified" ? "✓ تم إخطارك بتوفر موعد!" : "⏳ بانتظار التوفر"}
                      </span>
                    </div>
                  `;
                }).join("") || `<p class="text-xs text-[#735447]">لا توجد طلبات في قائمة الانتظار حالياً.</p>`}
              </div>
            </div>

            <div class="glass-card p-6 rounded-3xl space-y-3">
              <h2 class="text-lg font-bold text-[#4A332A]">⚖️ سجل الشكاوى والنزاعات</h2>
              <div id="myDisputesBox" class="space-y-2"></div>
              <div class="space-y-2">
                ${(db.disputes || []).filter(d => d.opened_by === user.id).map(d => {
                  const prov = db.providerProfiles.find(p => p.id === d.provider_id);
                  return `
                    <div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs space-y-1">
                      <div class="flex items-center justify-between">
                        <span class="font-bold text-[#4A332A]">#${d.booking_id} • ${esc(prov ? prov.display_name : "")} (${d.category})</span>
                        <span class="px-2 py-0.5 rounded-full font-bold ${d.status === "resolved" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">${d.status === "resolved" ? "تمت التسوية" : "قيد المراجعة"}</span>
                      </div>
                      <p class="text-[#735447]">${d.details}</p>
                      ${d.resolution ? `<p class="text-emerald-800 font-bold">رد الإدارة: ${d.resolution}</p>` : ""}
                    </div>
                  `;
                }).join("") || `<p class="text-xs text-[#735447]">لا توجد شكاوى أو نزاعات مفتوحة.</p>`}
              </div>
            </div>
          </div>

          <!-- Favorites & Messages -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div class="glass-card p-6 rounded-3xl space-y-3">
              <h2 class="text-lg font-bold">المفضلة (${myFavs.length})</h2>
              ${myFavs.map(p => `
                <div class="flex items-center justify-between p-3 rounded-xl bg-[#FBF7F2]">
                  <span class="font-bold text-sm">${esc(p.display_name)} (${esc(p.city)})</span>
                  <button data-provider="${p.id}" class="view-provider-btn text-xs font-bold text-[#B3746E]">عرض</button>
                </div>
              `).join("") || `<p class="text-xs text-[#735447]">لم تضيفي خبيرات للمفضلة بعد.</p>`}
            </div>
            <div class="glass-card p-6 rounded-3xl space-y-3">
              <h2 class="text-lg font-bold">المحادثات الأخيرة</h2>
              <div class="space-y-2 max-h-56 overflow-y-auto">
                ${myMsgs.slice(-6).map(m => {
                  const sender = db.users.find(u => u.id === m.sender_id);
                  return `<div class="p-2.5 rounded-xl bg-[#FBF7F2] text-xs"><strong>${esc(sender ? sender.full_name : "")}:</strong> ${esc(m.content)} <span class="text-[#735447]">(${m.created_at})</span></div>`;
                }).join("") || `<p class="text-xs text-[#735447]">لا توجد رسائل بعد.</p>`}
              </div>
            </div>
          </div>
        </section>
      `;
    }

    function clientDashboardView() {
      const q = new URLSearchParams(window.location.search);
      return String(appState.clientView || q.get("view") || "home");
    }
    function renderClientAccountHeader(user) {
      const name = String(user.full_name || "مستخدم لمسة").trim() || "مستخدم لمسة";
      const avatar = user.avatar_url || user.profile_image_url || "";
      const country = user.country ? getCountryObj(user.country).name : "الدولة غير محددة";
      const location = [user.city || "المدينة غير محددة", country].join(" • ");
      return `
        <section class="glass-card p-5 sm:p-6 rounded-3xl border border-[#E8DACA] bg-gradient-to-l from-[#FFF9F1] to-white">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-3 min-w-0">
              ${avatar ? `<img src="${esc(avatar)}" alt="" class="w-16 h-16 rounded-full object-cover border-2 border-[#C89D54] shrink-0" />` : `<div class="w-16 h-16 rounded-full bg-[#6D1A36] text-white flex items-center justify-center text-2xl font-extrabold shrink-0">${esc(name.charAt(0) || "م")}</div>`}
              <div class="min-w-0">
                <h1 class="text-xl sm:text-2xl font-extrabold text-[#4A332A] truncate">مرحباً ${esc(name)} 🌷</h1>
                <p class="text-sm font-bold text-[#735447] mt-1">عميل • ${esc(location)}</p>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="clientAccountDataBtn" class="px-3 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">تعديل بياناتي</button>
              <button type="button" id="clientLogoutBtn" class="px-3 py-2 rounded-xl border border-[#C98E88] text-[#A96B65] text-xs font-bold">تسجيل الخروج</button>
            </div>
          </div>
        </section>`;
    }
    function renderClientShortcut(key, icon, title, desc, href, nav) {
      return `<a href="${href}" ${nav ? `data-nav="${nav}"` : `data-client-view="${key}"`} class="${nav ? "nav-btn" : "client-shortcut"} group glass-card p-4 rounded-2xl border border-[#E8DACA] hover:border-[#C89D54] transition text-right">
        <span class="flex items-center justify-center w-11 h-11 rounded-2xl bg-[#F3EAE0] text-2xl mb-3">${icon}</span>
        <strong class="block text-sm text-[#4A332A]">${title}</strong><span class="block mt-1 text-[11px] leading-4 text-[#735447]">${desc}</span>
      </a>`;
    }
    function renderClientShortcuts() {
      return `<div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        ${renderClientShortcut("bookings", "📅", "طلباتي وحجوزاتي", "تابع الطلبات والمواعيد", "/dashboard?view=bookings")}
        ${renderClientShortcut("favorites", "♡", "المفضلة", "مقدمو الخدمة المحفوظون", "/dashboard?view=favorites")}
        ${renderClientShortcut("messages", "💬", "رسائلي", "المحادثات داخل المنصة", "/messages", "messages")}
        ${renderClientShortcut("complaints", "⚖️", "المرتجعات والشكاوى", "الشكاوى والنزاعات الحالية", "/dashboard?view=complaints")}
        ${renderClientShortcut("support", "🎫", "خدمة العملاء", "تذاكر الدعم والمساعدة", "/dashboard?view=support")}
        ${renderClientShortcut("settings", "⚙️", "الإعدادات", "الدولة واللغة", "/dashboard?view=settings")}
        ${renderClientShortcut("account", "👤", "بياناتي", "عرض بيانات الحساب", "/dashboard?view=account")}
      </div>`;
    }
    function renderClientBookingsView(user) {
      const bookings = db.bookings.filter(b => b.client_id === user.id).slice().reverse();
      return `<section class="glass-card p-5 rounded-3xl space-y-4"><div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-xl font-extrabold text-[#4A332A]">طلباتي وحجوزاتي</h2><p class="text-xs text-[#735447] mt-1">تابع حالة طلبات الخدمات ومواعيدك الأخيرة.</p></div><a href="/experts" data-nav="explore" class="nav-btn btn-rose px-3 py-2 rounded-xl text-xs font-bold">+ طلب خدمة جديدة</a></div><div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs"><div class="p-3 rounded-2xl bg-[#FBF7F2]"><div class="text-lg font-extrabold">${bookings.length}</div><div>كل الطلبات</div></div><div class="p-3 rounded-2xl bg-amber-50"><div class="text-lg font-extrabold">${bookings.filter(b => b.status === "pending").length}</div><div>قيد الانتظار</div></div><div class="p-3 rounded-2xl bg-indigo-50"><div class="text-lg font-extrabold">${bookings.filter(b => ["accepted", "confirmed"].includes(b.status)).length}</div><div>قادمة</div></div><div class="p-3 rounded-2xl bg-emerald-50"><div class="text-lg font-extrabold">${bookings.filter(b => b.status === "completed").length}</div><div>مكتملة</div></div></div><div class="space-y-3">${bookings.length ? bookings.map(b => { const svc = db.services.find(s => s.id === b.service_id); const prov = db.providerProfiles.find(p => p.id === b.provider_id); const st = BOOKING_STATUS_MAP[b.status] || BOOKING_STATUS_MAP.pending; const reviewed = db.reviews.some(r => r.booking_id === b.id); return `<div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-4"><div class="space-y-1"><div class="flex items-center gap-2"><span class="font-bold text-[#4A332A]">${esc(svc ? svc.title : "خدمة")}</span><span class="px-2.5 py-0.5 rounded-full text-xs font-bold ${st.cls}">${st.label}</span></div><p class="text-xs text-[#735447]">مقدم الخدمة: ${esc(prov ? prov.display_name : "")} • 📅 ${esc(b.booking_date)} الساعة ${esc(b.booking_time || "")}</p><p class="text-xs text-[#735447]">المكان: ${lamsaBookingPlace(b, prov)} • السعر: <strong>${esc(String(b.total_price_sar || 0))} ${curOfProv(b.provider_id)}</strong></p>${(b.status === "confirmed" || b.status === "completed") ? `<p class="text-xs font-bold text-emerald-800" data-bk-phone="${b.id}">📞 جاري جلب رقم مقدم الخدمة...</p>` : b.status === "pending" ? `<p class="text-[11px] text-[#735447]">🔒 يظهر رقم مقدم الخدمة بعد قبول الحجز</p>` : ""}</div><div class="flex flex-wrap gap-2"><button data-msg-prov="${prov && prov.supabase_id ? prov.supabase_id : ""}" class="msg-prov-bk-btn px-3 py-1.5 rounded-xl border border-[#4A332A] text-xs font-bold">💬 مراسلة مقدم الخدمة</button>${["pending", "accepted", "confirmed"].includes(b.status) ? `<button data-cancel-bk="${b.id}" class="cancel-bk-btn px-3 py-1.5 rounded-xl bg-rose-100 text-rose-800 text-xs font-bold">إلغاء الحجز</button>` : ""}${b.status === "completed" && !reviewed ? `<button data-review-bk="${b.id}" class="review-bk-btn btn-primary px-3 py-1.5 rounded-xl text-xs font-bold">⭐ تقييم الخدمة</button>` : ""}${reviewed ? `<span class="text-xs font-bold text-emerald-700">✓ تم التقييم</span>` : ""}<button data-dispute-bk="${b.id}" class="dispute-bk-btn px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold">⚖️ شكوى / نزاع</button></div></div>`; }).join("") : `<p class="text-sm text-[#735447]">لا توجد حجوزات حتى الآن.</p>`}</div></section>`;
    }
    function renderClientFavoritesView(user) {
      const favs = db.providerProfiles.filter(p => db.favorites.includes(p.id));
      return `<section class="glass-card p-5 rounded-3xl space-y-4"><h2 class="text-xl font-extrabold text-[#4A332A]">المفضلة</h2><p class="text-xs text-[#735447]">مقدمو الخدمة الذين حفظتهم للرجوع إليهم بسرعة.</p><div class="space-y-2">${favs.map(p => `<div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA]"><span class="font-bold text-sm">${esc(p.display_name)} (${esc(p.city)})</span><button data-provider="${p.id}" class="view-provider-btn text-xs font-bold text-[#B3746E]">عرض</button></div>`).join("") || `<p class="text-xs text-[#735447]">لا توجد عناصر محفوظة بعد.</p>`}</div></section>`;
    }
    function renderClientComplaintsView(user) {
      const disputes = (db.disputes || []).filter(d => d.opened_by === user.id);
      return `<section class="glass-card p-5 rounded-3xl space-y-4"><div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-xl font-extrabold text-[#4A332A]">المرتجعات والشكاوى</h2><p class="text-xs text-[#735447] mt-1">تظهر هنا الشكاوى والنزاعات التي يدعمها النظام حالياً.</p></div><button type="button" data-action="complaints" class="footer-action-btn btn-primary px-3 py-2 rounded-xl text-xs font-bold">فتح شكوى</button></div><div class="space-y-2">${disputes.map(d => { const prov = db.providerProfiles.find(p => p.id === d.provider_id); return `<div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs"><div class="flex items-center justify-between gap-2"><span class="font-bold">#${esc(String(d.booking_id))} • ${esc(prov ? prov.display_name : "")}</span><span class="px-2 py-0.5 rounded-full font-bold ${d.status === "resolved" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">${d.status === "resolved" ? "تمت التسوية" : "قيد المراجعة"}</span></div><p class="mt-1">${esc(d.details)}</p>${d.resolution ? `<p class="text-emerald-800 font-bold mt-1">رد الإدارة: ${esc(d.resolution)}</p>` : ""}</div>`; }).join("") || `<p class="text-xs text-[#735447]">لا توجد شكاوى أو نزاعات حالياً.</p>`}</div></section>`;
    }
    function renderClientSupportView() {
      return `<section class="glass-card p-5 rounded-3xl space-y-4"><h2 class="text-xl font-extrabold text-[#4A332A]">خدمة العملاء</h2><p class="text-sm text-[#735447]">افتح مركز الدعم لإنشاء تذكرة، أو متابعة التذاكر السابقة والردود.</p><button type="button" data-action="support" class="btn-primary px-4 py-2.5 rounded-xl text-sm font-bold">🎫 فتح مركز تذاكر الدعم</button></section>`;
    }
    function renderClientSettingsView() {
      return `<section class="glass-card p-5 rounded-3xl space-y-4"><h2 class="text-xl font-extrabold text-[#4A332A]">الإعدادات</h2><label class="block text-sm font-bold text-[#4A332A]">الدولة<select id="clientSettingsCountry" class="mt-1 w-full px-3 py-2.5 rounded-xl bg-[#FBF7F2] border border-[#E8DACA]"><option value="">اختر الدولة</option>${renderCountryOptions(db.selectedCountry || "SA", false)}</select></label><div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA]"><div class="text-xs text-[#735447]">اللغة</div><strong class="text-sm text-[#4A332A]">العربية</strong></div></section>`;
    }
    function renderClientDashboard(user) {
      const view = clientDashboardView();
      if (view === "bookings") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">طلباتي وحجوزاتي</h1>${renderClientBookingsView(user)}</section>`;
      if (view === "favorites") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">المفضلة</h1>${renderClientFavoritesView(user)}</section>`;
      if (view === "complaints") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">المرتجعات والشكاوى</h1>${renderClientComplaintsView(user)}</section>`;
      if (view === "support") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">خدمة العملاء</h1>${renderClientSupportView()}</section>`;
      if (view === "settings") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">الإعدادات</h1>${renderClientSettingsView()}</section>`;
      if (view === "account") return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5"><h1 class="text-2xl font-extrabold text-[#4A332A]">بياناتي</h1>${renderAccountSummary(user)}</section>`;
      const bookings = db.bookings.filter(b => b.client_id === user.id);
      const favs = db.providerProfiles.filter(p => db.favorites.includes(p.id));
      return `<section class="max-w-6xl mx-auto px-4 py-8 space-y-5">${renderClientAccountHeader(user)}${renderClientShortcuts()}<div class="grid grid-cols-1 md:grid-cols-2 gap-4"><div class="glass-card p-5 rounded-3xl space-y-3"><h2 class="text-lg font-extrabold text-[#4A332A]">ملخص حسابي</h2><div class="grid grid-cols-3 gap-2 text-center text-xs"><div class="p-3 rounded-2xl bg-[#FBF7F2]"><strong class="block text-lg">${bookings.length}</strong>طلباتي</div><div class="p-3 rounded-2xl bg-[#F3EAE0]"><strong class="block text-lg">${favs.length}</strong>المفضلة</div><div class="p-3 rounded-2xl bg-[#EFE0C3]"><strong class="block text-lg">${db.messages.filter(m => m.sender_id === user.id || m.receiver_id === user.id).length}</strong>الرسائل</div></div><a href="/experts" data-nav="explore" class="nav-btn inline-block btn-rose px-3 py-2 rounded-xl text-xs font-bold">+ حجز خدمة جديدة</a></div><div id="clientDiscountBox" class="glass-card p-5 rounded-3xl hidden"></div></div></section>`;
    }

    function renderReferralCard(user) {
      if (!user || !["provider", "service_provider", "merchant", "moderator"].includes(user.role) || !user.auth_user_id) return "";
      const link = user.role === "moderator" ? moderatorLink(user.auth_user_id) : SITE_URL.replace(/\/$/, "") + "/#ref=" + user.auth_user_id;
      const cardTitle = user.role === "moderator" ? "🔗 رابطك الشخصي" : "🔗 ادعي صديقاتك واكسبي";
      return `<section class="glass-card p-5 rounded-3xl space-y-3" id="referralCard">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-extrabold text-[#4A332A]">${cardTitle}</h2>
          <span id="referralStats" class="text-xs font-bold text-[#735447]">جاري تحميل الإحصاءات...</span>
        </div>
        <p class="text-xs text-[#735447]">شارك رابطك الشخصي مع صديقاتك لتسجيلهن عبرك:</p>
        <div class="flex flex-col sm:flex-row gap-2">
          <input id="referralLinkInput" readonly value="${esc(link)}" dir="ltr" class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white border border-[#E8DACA] text-xs font-bold" />
          <button type="button" id="copyReferralBtn" class="px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-xs font-extrabold">نسخ الرابط</button>
          <button type="button" id="waReferralBtn" class="px-4 py-2 rounded-xl bg-green-600 text-white text-xs font-extrabold">واتساب</button>
        </div>
        <p class="text-xs font-bold text-[#6D1A36]">عند وصولك إلى 100 مسجلة مؤكدة عبر رابطك تحصلين على خصم 30% على باقتك لمدة سنة كاملة.</p>
      </section>`;
    }
    async function loadReferralStats() {
      const box = document.getElementById("referralStats");
      if (!box || !supabaseClient) return;
      const r = await supabaseClient.rpc("my_referral_stats");
      if (r.error) {
        const missing = /my_referral_stats.*does not exist|function .*my_referral_stats.*does not exist|42883|PGRST202|Could not find the function/i.test((r.error.message || "") + " " + (r.error.code || ""));
        box.textContent = missing ? "إحصاءات الإحالة ستظهر قريباً" : "تعذر تحميل الإحصاءات";
        return;
      }
      const stats = r.data || {};
      box.textContent = `انضممن عبر رابطك: ${Number(stats.total || 0)} (منهن ${Number(stats.confirmed || 0)} مؤكدة)`;
    }

    function providerProfileCompletion(p, services, works) {
      const checks = [
        !!String(p.avatar_url || "").trim(),
        !!String(p.display_name || "").trim(),
        !!String(p.city || "").trim(),
        !!String(p.district || "").trim(),
        !!String(p.bio || "").trim(),
        Array.isArray(p.specialties) && p.specialties.length > 0,
        !!String(p.contact_phone || "").trim(),
        !!String(p.working_hours || "").trim(),
        Array.isArray(services) && services.length > 0,
        Array.isArray(works) && works.length > 0
      ];
      return Math.round(checks.filter(Boolean).length * 100 / 10);
    }

    function renderProviderDashboard(user) {
      const p = db.providerProfiles.find(x => x.user_id === user.id);
      if (!p) return `<div class="p-8 text-center">لا يوجد ملف مهني.</div>`;
      const mySvcs = db.services.filter(s => s.provider_id === p.id && !(user.auth_user_id && s.is_demo));
      const myWorks = db.portfolio.filter(w => w.provider_id === p.id);
      const myBookings = db.bookings.filter(b => b.provider_id === p.id).slice().reverse();
      const myRevs = db.reviews.filter(r => r.provider_id === p.id && !r.is_hidden);
      const approvalBadge = p.approval_status === "approved"
        ? `<span class="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold">✓ حساب معتمد</span>`
        : p.approval_status === "pending"
        ? `<span class="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">⏳ بانتظار اعتماد الإدارة</span>`
        : `<span class="px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-xs font-bold">✕ مرفوض</span>`;

      return `
        <section class="max-w-7xl mx-auto px-4 py-8 space-y-6">
<!-- Guided provider profile editor -->
          <section id="providerMyProfile" class="glass-card p-5 sm:p-6 rounded-3xl space-y-5 border-2 border-[#C89D54]/40">
            <div class="space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-2xl font-extrabold text-[#4A332A]">📋 ملفي</h2>
                ${p.supabase_id && p.approval_status === "approved" && p.subscription_paused !== true ? '<button type="button" data-copy-provider-link="'+esc(p.supabase_id)+'" class="px-3 py-2 rounded-xl bg-[#6D1A36] text-white text-xs font-bold">🔗 شاركي ملفك</button>' : '<span class="px-3 py-2 rounded-xl bg-[#F3EAE0] text-[#735447] text-xs font-bold">رابط المشاركة متاح بعد اعتماد الملف</span>'}
                <span class="text-sm font-bold text-[#735447]">ملفك مكتمل بنسبة <strong>${providerProfileCompletion(p, mySvcs, myWorks)}%</strong></span>
              </div>
              <div class="h-3 w-full rounded-full bg-[#F3EAE0] overflow-hidden" role="progressbar" aria-label="اكتمال الملف" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${providerProfileCompletion(p, mySvcs, myWorks)}">
                <div class="h-full rounded-full bg-[#6D1A36] transition-all" style="width:${providerProfileCompletion(p, mySvcs, myWorks)}%"></div>
              </div>
              <p class="text-xs text-[#735447]">أكمل الخطوات الثلاث ليظهر ملفك بصورة أوضح للعميلات.</p>
            </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form id="provProfileForm" class="glass-card p-5 rounded-3xl space-y-3">
              <h2 class="text-lg font-extrabold text-[#4A332A]">1. بياناتي</h2>
              <input name="display_name" value="${esc(p.display_name)}" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="الاسم المهني" required />
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select id="provProfileCountry" name="country" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm font-semibold">
                  ${renderCountryOptions(p.country || getCountryByCity(p.city), false)}
                </select>
                <select id="provProfileCity" name="city" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm">
                  ${renderCityOptions(p.country || getCountryByCity(p.city), p.city, false)}
                </select>
                <input name="district" list="dlDistricts" autocomplete="off" value="${esc(p.district)}" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="الحي (اختر أو اكتب)" />
              </div>
              <input name="contact_phone" value="${esc(p.contact_phone || user.phone_private || "")}" dir="ltr" inputmode="tel" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="رقم التواصل / واتساب بصيغة دولية" />
              <input name="working_hours" value="${esc(p.working_hours || "")}" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="أوقات العمل والمواعيد المتاحة" />
              <div class="space-y-2">
                <span class="text-xs font-bold text-[#735447]">التخصصات</span>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${db.categories.filter(c => c.is_active).map(c => `<label class="flex items-start gap-2 p-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-xs font-semibold"><input type="checkbox" name="service_category" value="${esc(c.name_ar)}" ${Array.isArray(p.specialties) && p.specialties.includes(c.name_ar) ? "checked" : ""} class="h-4 w-4 mt-0.5 shrink-0 accent-[#6D1A36]" /><span><span class="block">${esc(c.icon || "✨")} ${esc(c.name_ar)}</span>${c.desc_ar ? `<span class="block mt-0.5 text-[10px] leading-4 font-normal text-[#735447]">${esc(c.desc_ar)}</span>` : ""}</span></label>`).join("")}
                </div>
              </div>
              <textarea name="bio" rows="2" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="نبذة عن خبرتك">${esc(p.bio)}</textarea>
              <div class="flex items-center gap-3"><img id="provAvatarPreview" src="${esc(p.avatar_url || "")}" alt="" class="w-14 h-14 rounded-full object-cover border" /><label class="text-[11px] font-bold">صورة الملف الشخصي (اختر صورة لتغييرها)<input name="avatar_file" type="file" accept="image/jpeg,image/png,image/webp" class="block text-xs mt-1" /></label></div>
              <button type="submit" class="btn-primary w-full py-2.5 rounded-xl text-sm font-bold">حفظ بياناتي</button>
            </form>

            <form id="addServiceForm" class="glass-card p-5 rounded-3xl space-y-3">
              <h2 class="text-lg font-extrabold text-[#4A332A]">2. خدماتي وأسعاري</h2>
              <select name="category_id" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm">
                ${db.categories.filter(c => c.is_active).map(c => `<option value="${c.id}">${c.name_ar}</option>`).join("")}
              </select>
              <div id="addServiceCategoryDesc" class="text-[11px] leading-4 text-[#735447]" aria-live="polite"></div>
              <input name="title" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="اسم الخدمة" required />
              <div class="grid grid-cols-2 gap-2">
                <input name="price_sar" type="number" min="0" step="0.01" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="السعر (${currencyForProvider(p)})" required />
                <input name="duration_min" type="number" min="5" step="1" value="60" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="المدة (دقيقة)" required />
              </div>
              <input name="description" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="وصف مختصر للخدمة" />
              <label class="block text-xs font-bold text-[#735447]">صورة الخدمة (اختياري، مثل صورة الرموش أو الحنة)</label>
              <input name="service_image" type="file" accept="image/jpeg,image/png,image/webp" class="text-xs" />
              <button type="submit" class="btn-rose w-full py-2.5 rounded-xl text-sm font-bold">+ إضافة الخدمة</button>
            </form>
            <div id="mySvcSyncBox" class="glass-card p-4 rounded-3xl space-y-2 text-xs">
              <h3 class="font-bold text-sm text-[#4A332A]">خدماتي وحالة الحفظ</h3>
              ${mySvcs.length ? mySvcs.map(s => '<div class="flex items-center justify-between gap-2"><span class="font-semibold">' + esc(s.title) + " • " + esc(String(s.price_sar || 0)) + '</span>' + (s.supabase_id ? '<span class="flex items-center gap-2"><span class="text-emerald-700 font-bold">✓ محفوظة على الخادم</span><button type="button" data-svc-edit="' + s.id + '" class="svc-edit-btn px-2 py-1 rounded-lg bg-[#EFE0C3] font-bold">تعديل</button><button type="button" data-svc-del="' + s.id + '" class="svc-del-btn px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-bold">حذف</button></span>' : '<span class="flex items-center gap-2"><span class="text-rose-700 font-bold">⚠ غير محفوظة على الخادم</span><button type="button" data-svc-retry="' + s.id + '" class="svc-retry-btn px-2 py-1 rounded-lg bg-rose-600 text-white font-bold">إعادة المحاولة</button></span>') + "</div>").join("") : '<p class="text-[#735447]">لا توجد خدمات بعد.</p>'}
            </div>
          </div>

          <!-- Upload Portfolio -->
          <div class="glass-card p-6 rounded-3xl space-y-4">
            <h2 class="text-lg font-extrabold text-[#4A332A]">3. معرض أعمالي</h2><p class="text-xs text-[#735447]">ارفع صور أعمالك بصيغة JPG أو PNG أو WEBP حتى 5 ميغابايت.</p>
            <form id="addPortfolioForm" class="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <input name="title" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="عنوان العمل" required />
              <input name="caption" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="وصف مختصر" />
              <input name="media_file" type="file" accept="image/jpeg,image/png,image/webp" class="text-xs" required />
              <button type="submit" class="btn-primary py-2.5 px-4 rounded-xl text-sm font-bold">رفع ونشر</button>
            </form>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
              ${myWorks.map(w => `
                <div class="rounded-2xl overflow-hidden border bg-white">
                  ${w.media_type === "video" ? `<video src="${w.media_url}" class="w-full h-32 object-cover"></video>` : `<img src="${w.media_url}" class="w-full h-32 object-cover" />`}
                  <div class="p-2 text-xs font-bold flex justify-between items-center">
                    <span class="truncate">${esc(w.title)}</span>
                    <span class="flex items-center gap-2"><button data-chg-work="${w.id}" class="chg-work-btn text-[#6D1A36]">تغيير الصورة</button><button data-del-work="${w.id}" class="del-work-btn text-rose-600">حذف</button></span>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>

          </section>

          ${renderAccountSummary(user)}
          ${renderReferralCard(user)}
          ${renderOperationsPanel(user)}
          <div class="glass-card p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="flex items-center gap-2">
                <h1 class="text-2xl font-extrabold text-[#4A332A]">${esc(p.display_name)}</h1>
                ${approvalBadge}
              </div>
              <p class="text-xs text-[#735447]">📍 ${esc(p.city)} — ${esc(p.district)} • الباقة: ${String(p.subscription_tier || "free").toUpperCase()}</p>
            </div>
            <div class="grid grid-cols-3 gap-3 text-center">
              <div class="px-4 py-2 rounded-2xl bg-[#F3EAE0]"><div class="text-lg font-extrabold">${p.views_count || 0}</div><div class="text-[11px]">مشاهدة</div></div>
              <div class="px-4 py-2 rounded-2xl bg-[#F3EAE0]"><div class="text-lg font-extrabold">${myBookings.length}</div><div class="text-[11px]">حجز</div></div>
              <div class="px-4 py-2 rounded-2xl bg-[#EFE0C3]"><div class="text-lg font-extrabold">★ ${p.avg_rating || 0}</div><div class="text-[11px]">(${p.reviews_count || 0} تقييم)</div></div>
            </div>
          </div>

          <!-- Commercial Suite: Plan, Promoted Ad, Commission & Demand Analytics -->
          ${(() => {
            const isTrial = isTrialActiveFor(user);
            const plan = SUBSCRIPTION_PLANS[p.subscription_tier] || SUBSCRIPTION_PLANS.free;
            const effectiveCommission = 0;
            const completedBks = myBookings.filter(b => b.status === "completed");
            const grossTotal = completedBks.reduce((sum, b) => sum + (b.total_price_sar || 0), 0);
            const commissionAmt = Math.round(grossTotal * effectiveCommission);
            const netEarnings = grossTotal - commissionAmt;
            const waitingForMe = (db.waitlist || []).filter(w => w.provider_id === p.id);
            return `
              <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div class="glass-card p-5 rounded-3xl space-y-3">
                  <div class="flex items-center justify-between">
                    <h2 class="font-extrabold text-[#4A332A]">💰 أرباحك</h2>
                  </div>
                  <div class="grid grid-cols-2 gap-2 text-center text-xs">
                    <div class="p-2.5 rounded-2xl bg-[#FBF7F2]"><div class="font-extrabold text-sm">${grossTotal}</div><div class="text-[#735447]">الإجمالي (ر.س)</div></div>
                    <div class="p-2.5 rounded-2xl bg-emerald-50"><div class="font-extrabold text-sm text-emerald-700">${netEarnings}</div><div class="text-[#735447]">صافي ربحك</div></div>
                  </div>
                  <div class="pt-1 flex items-center justify-between border-t border-[#E8DACA]">
                    <span class="text-xs font-bold text-[#4A332A]">✨ إعلان مميز في المقدمة:</span>
                    <button id="togglePromotedBtn" class="px-3 py-1.5 rounded-xl text-xs font-bold ${p.is_promoted ? "bg-emerald-600 text-white" : "bg-[#EFE0C3] text-[#4A332A]"}">
                      ${p.is_promoted ? "مفعّل ✓ (إيقاف)" : "تفعيل الإعلان المميز"}
                    </button>
                  </div>
                </div>

                <div class="glass-card p-5 rounded-3xl space-y-3 lg:col-span-2">
                  <div class="flex items-center justify-between">
                    <h2 class="font-extrabold text-[#4A332A]">👑 باقات الاشتراك لمقدمي الخدمات</h2>
                    <span class="text-xs text-[#735447]">باقتك الحالية: <strong>${plan.name}</strong></span>
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    ${Object.values(SUBSCRIPTION_PLANS).map(pl => {
                      const active = p.subscription_tier === pl.id;
                      return `
                        <div class="p-3 rounded-2xl border ${active ? "border-[#6D1A36] bg-[#EFE0C3]/40" : "border-[#E8DACA] bg-[#FBF7F2]"} flex flex-col justify-between gap-2">
                          <div>
                            <div class="flex items-center justify-between">
                              <span class="font-extrabold text-xs text-[#4A332A]">${pl.name}</span>
                              <span class="text-xs font-bold text-[#6D1A36]">${pl.price === 0 ? "مجاناً" : (isTrial ? `<s class="text-[#735447] font-normal">${pl.price}</s> <span class="text-emerald-700">0 ر.س (3 أشهر مجاناً)</span>` : pl.price + " ر.س/ش")}</span>
                            </div>
                            <ul class="mt-2 space-y-1 text-[11px] text-[#735447]">
                              ${pl.features.map(ft => `<li>• ${ft}</li>`).join("")}
                            </ul>
                          </div>
                          <button data-sub-plan="${pl.id}" class="sub-plan-btn w-full py-1.5 rounded-xl text-xs font-bold ${active ? "bg-[#6D1A36] text-white" : "bg-white border border-[#C89D54] text-[#4A332A]"}">
                            ${active ? "الباقة الحالية ✓" : "ترقية / اختيار"}
                          </button>
                        </div>
                      `;
                    }).join("")}
                  </div>
                </div>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="glass-card p-5 rounded-3xl space-y-3">
                  <h2 class="font-extrabold text-[#4A332A]">📊 تحليل الطلب: الخدمات والأحياء الأكثر طلباً</h2>
                  ${renderDemandBars(myBookings)}
                </div>

                <div class="glass-card p-5 rounded-3xl space-y-3">
                  <h2 class="font-extrabold text-[#4A332A]">🔔 قائمة الانتظار الذكية (${waitingForMe.length})</h2>
                  <div class="space-y-2 max-h-40 overflow-y-auto">
                    ${waitingForMe.map(w => {
                      const cl = db.users.find(u => u.id === w.client_id);
                      const svc = db.services.find(s => s.id === w.service_id);
                      return `
                        <div class="p-2.5 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] flex items-center justify-between gap-2 text-xs">
                          <div><strong>${esc(cl ? cl.full_name : "عميلة")}</strong> • ${esc(svc ? svc.title : "")} (${w.preferred_date})</div>
                          <button data-notify-wait="${w.id}" class="notify-wait-btn px-2.5 py-1 rounded-lg font-bold ${w.status === "notified" ? "bg-emerald-100 text-emerald-800" : "bg-[#6D1A36] text-white"}">
                            ${w.status === "notified" ? "تم الإخطار ✓" : "إخطار بتوفر موعد"}
                          </button>
                        </div>
                      `;
                    }).join("") || `<p class="text-xs text-[#735447]">لا توجد عميلات في قائمة الانتظار حالياً.</p>`}
                  </div>
                </div>
              </div>
            `;
          })()}

          <!-- Incoming Bookings -->
          <div class="glass-card p-6 rounded-3xl space-y-4">
            <h2 class="text-xl font-bold">إدارة طلبات الحجز والعملاء</h2>
            <div class="space-y-3">
              ${myBookings.length ? myBookings.map(b => {
                const cl = db.users.find(u => u.id === b.client_id);
                const svc = db.services.find(s => s.id === b.service_id);
                const st = BOOKING_STATUS_MAP[b.status];
                return `
                  <div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div class="flex items-center gap-2">
                        <span class="font-bold text-sm">${esc(cl ? cl.full_name : "عميلة")} — ${esc(svc ? svc.title : "")}</span>
                        <span class="px-2 py-0.5 rounded-full text-xs font-bold ${st.cls}">${st.label}</span>
                      </div>
                      <p class="text-xs text-[#735447]">📅 ${b.booking_date} (${b.booking_time}) • ${b.location_type === "home" ? "🏠 منزل العميل" : "📍 مكان مقدم الخدمة"}: ${esc(b.address)} • ${b.total_price_sar} ${curOfProv(b.provider_id)}</p>
                    </div>
                    <div class="flex flex-wrap gap-2">
                      ${b.status === "pending" ? `
                        <button data-bk-id="${b.id}" data-bk-st="confirmed" class="prov-bk-btn px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold">قبول</button>
                        <button data-bk-id="${b.id}" data-bk-st="rejected" class="prov-bk-btn px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold">رفض</button>
                      ` : ""}
                      ${b.status === "accepted" ? `<button data-bk-id="${b.id}" data-bk-st="confirmed" class="prov-bk-btn px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold">تأكيد الموعد</button>` : ""}
                      ${b.status === "confirmed" ? `<button data-bk-id="${b.id}" data-bk-st="completed" class="prov-bk-btn px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold">إتمام الخدمة</button>` : ""}
                      ${["confirmed", "completed", "cancelled"].includes(b.status) ? `<button data-dispute-bk="${b.id}" class="dispute-bk-btn px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold">⚖️ نزاع</button>` : ""}
                    </div>
                  </div>
                `;
              }).join("") : `<p class="text-sm text-[#735447]">لا توجد طلبات حجز حالياً.</p>`}
            </div>
          </div>

          <div id="myDisputesBox" class="space-y-2"></div>
          <!-- Reviews & Subscriptions -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
            ${renderOfferBox(mySvcs)}
            <div class="glass-card p-6 rounded-3xl space-y-3">
              <h2 class="text-lg font-bold">تقييمات العملاء (${myRevs.length})</h2>
              ${myRevs.map(r => `<div class="p-3 rounded-xl bg-[#FBF7F2] text-xs"><strong>${"★".repeat(r.rating)}</strong> — ${esc(r.comment)}</div>`).join("") || `<p class="text-xs text-[#735447]">لا توجد تقييمات بعد.</p>`}
            </div>
            <div class="glass-card p-6 rounded-3xl space-y-4">
              <div class="flex items-center justify-between">
                <h2 class="text-lg font-bold">مصادر الدخل والباقات الاختيارية</h2>
                <span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">بدون دفع إلكتروني حالياً</span>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-right border-collapse">
                  <thead>
                    <tr class="border-b border-[#E8DACA] text-[#735447]">
                      <th class="py-2 font-bold">مصدر الدخل</th>
                      <th class="py-2 font-bold">طريقة العمل</th>
                      <th class="py-2 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-[#F3EAE0]">
                    <tr><td class="py-2 font-bold">اشتراك شهري</td><td>باقات اختيارية لمقدمي الخدمة</td><td>
                      <select id="provTierSelect" class="px-2 py-1 rounded-lg bg-[#FBF7F2] border text-xs font-bold">
                        ${db.monetization.plans.map(pl => `<option value="${pl.tier}" ${p.subscription_tier === pl.tier ? "selected" : ""}>${pl.name} (${pl.price} ر.س)</option>`).join("")}
                      </select>
                    </td></tr>
                    <tr><td class="py-2 font-bold">إعلانات مميزة</td><td>ظهور مقدم الخدمة في النتائج الأولى</td><td><button id="toggleProvAdBtn" class="px-2.5 py-1 rounded-lg ${p.is_promoted ? "bg-emerald-100 text-emerald-800" : "bg-[#F3EAE0] text-[#4A332A]"} font-bold">${p.is_promoted ? "مفعل ✓" : "طلب تفعيل"}</button></td></tr>
                    <tr><td class="py-2 font-bold">باقات الترويج</td><td>إبراز أعمالها في الصفحة الرئيسية</td><td><button id="promoteLatestWorkBtn" class="px-2.5 py-1 rounded-lg bg-[#EFE0C3] text-[#4A332A] font-bold">إبراز أحدث عمل</button></td></tr>
                  </tbody>
                </table>
              </div>
              <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                ⚠️ بوابة الدفع الإلكتروني غير مفعلة حالياً — لا توجد أي مدفوعات حقيقية قبل الربط ببوابة دفع معتمدة.
              </div>
            </div>
          </div>
        </section>
      `;
    }

function merchantDashboardView() {
      const q = new URLSearchParams(window.location.search);
      return String(appState.merchantView || q.get("view") || "home");
    }
    function merchantHeader(user) {
      const name = String(user.store_name || user.full_name || "متجري").trim();
      const status = user.is_active === false ? "الحساب معطل" : "الحساب نشط";
      return `<section class="glass-card p-5 sm:p-6 rounded-3xl border border-[#E8DACA] bg-gradient-to-l from-[#FFF9F1] to-white"><div class="flex flex-wrap items-center justify-between gap-4"><div class="flex items-center gap-3 min-w-0"><div class="w-16 h-16 rounded-full bg-[#6D1A36] text-white flex items-center justify-center text-2xl font-extrabold shrink-0">${esc(name.charAt(0) || "م")}</div><div><h1 class="text-xl sm:text-2xl font-extrabold text-[#4A332A]">${esc(name)}</h1><p class="text-sm font-bold text-[#735447] mt-1">متجر وتاجر • ${esc(status)}</p></div></div><button type="button" id="merchantLogoutBtn" class="px-3 py-2 rounded-xl border border-[#C98E88] text-[#A96B65] text-xs font-bold">تسجيل الخروج</button></div></section>`;
    }
    function merchantTile(key, icon, title, desc) { return `<a href="/dashboard?view=${key}" data-merchant-view="${key}" class="merchant-shortcut glass-card p-4 sm:p-5 rounded-2xl border border-[#E8DACA] hover:border-[#C89D54] transition text-right"><span class="flex items-center justify-center w-14 h-14 rounded-2xl bg-[#F3EAE0] text-3xl mb-3">${icon}</span><strong class="block text-sm text-[#4A332A]">${title}</strong><span class="block mt-1 text-[11px] leading-4 text-[#735447]">${desc}</span></a>`; }
    function renderMerchantTiles() { return `<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">${merchantTile("products", "🛍️", "منتجاتي", "إدارة الاسم والسعر والصورة والظهور")}${merchantTile("add", "➕", "إضافة منتج", "أضف منتجاً جديداً إلى متجرك")}${merchantTile("store", "🏪", "بيانات متجري", "الأساسيات والتواصل والإضافات")}${merchantTile("sales", "💰", "مبيعاتي", "المنتجات التي علّمتها مباعة")}${merchantTile("returns", "↩️", "المرتجعات", "حالة الطلبات والمرتجعات")}${merchantTile("top", "⭐", "الأكثر مبيعاً وطلباً", "ترتيب صادق وإحصاءات لاحقة")}${merchantTile("ads", "📣", "إعلاناتي وبازاراتي", "راجع إعلاناتك وحالتها")}${merchantTile("add-ad", "➕", "إضافة إعلان", "أرسل إعلاناً للمراجعة")}${merchantTile("messages", "💬", "رسائل الزبائن", "المحادثات داخل المنصة")}${merchantTile("referrals", "🎁", "الإحالات", "رابط الدعوات وإحصاءاتك")}${merchantTile("account", "👤", "بياناتي", "ملخص بيانات الحساب")}${merchantTile("support", "🎫", "الدعم", "افتح رسائل الدعم")}</div>`; }
    function renderMerchantAdPanel(user, addOnly = false) {
      const myAds = getVisualAds().filter(ad => Number(ad.owner_user_id) === Number(user.id));
      const form = `<div class="glass-card p-5 rounded-3xl space-y-4"><h2 class="text-lg font-extrabold text-[#4A332A]">+ إضافة إعلان / بازار جديد</h2><form id="merchantAddAdForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA] text-xs"><select id="mAdType" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border font-bold"><option value="bazaar">🎪 بازار / فعالية</option><option value="product">🛍️ منتجات</option><option value="general">✨ عرض / إعلان عام</option></select><input id="mAdTitle" class="sm:col-span-4 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="اسم البازار أو الإعلان" required /><input id="mAdSubtitle" class="sm:col-span-6 px-3 py-2 rounded-xl bg-white border" placeholder="وصف مختصر" required /><textarea id="mAdDetails" rows="2" class="sm:col-span-6 px-3 py-2 rounded-xl bg-white border" placeholder="تفاصيل الإعلان"></textarea><input id="mAdOwnerName" value="${esc(user.full_name)}" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="اسم صاحب البازار" required /><input id="mAdFile" type="file" accept="image/*" class="sm:col-span-2 text-[11px]" /><input id="mAdLogoFile" type="file" accept="image/*" class="sm:col-span-2 text-[11px]" /><input id="mAdOwnerAvatarFile" type="file" accept="image/*" class="sm:col-span-3 text-[11px]" /><input id="mAdCta" value="استكشفي البازار" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border font-bold" placeholder="نص زر الإعلان" /><button type="submit" class="sm:col-span-6 btn-primary py-2.5 rounded-xl font-extrabold">+ نشر الإعلان في الشريط المتحرك</button></form></div>`;
      if (addOnly) return form;
      return form + `<div class="glass-card p-5 rounded-3xl space-y-4"><h2 class="text-lg font-extrabold text-[#4A332A]">إعلاناتي وبازاراتي (${myAds.length})</h2><div class="space-y-3">${myAds.map(ad => `<div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-3 text-xs"><div class="flex items-center gap-3"><img src="${esc(ad.image_url || ASSETS.logo)}" class="w-14 h-14 rounded-2xl object-cover border bg-white" /><div><div class="font-extrabold text-sm text-[#4A332A]">${esc(ad.title || "إعلان بدون عنوان")}</div><div class="text-[11px] text-[#735447]">${esc(ad.subtitle || "")}</div></div></div><div class="flex flex-wrap gap-2"><button data-ad-id="${ad.id}" class="ad-strip-cta-btn px-3 py-2 rounded-xl bg-[#EFE0C3] font-bold">👁️ عرض الصفحة</button><button data-edit-ad-modal="${ad.id}" class="px-3 py-2 rounded-xl bg-[#C89D54] text-white font-bold">✏️ تعديل</button><button data-toggle-vis-ad="${ad.id}" class="toggle-vis-ad-btn px-3 py-2 rounded-xl font-bold ${ad.is_active !== false ? "bg-emerald-100 text-emerald-800" : "bg-stone-200 text-stone-700"}">${ad.is_active !== false ? "نشط ✓" : "مخفي"}</button></div></div>`).join("") || '<p class="text-xs text-[#735447]">لم تنشري إعلانات أو بازارات بعد.</p>'}</div></div>`;
    }
    function renderMerchantDashboard(user) {
      const view = merchantDashboardView();
      const shell = content => `<section class="max-w-7xl mx-auto px-4 py-8 space-y-6">${merchantHeader(user)}${content}</section>`;
      if (view === "home") return shell(`<div id="trialCountdown"></div>${appState.claimNotice ? '<div class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54] text-sm font-bold text-[#4A332A]">' + esc(appState.claimNotice) + '</div>' : ""}${renderMerchantTiles()}${renderReferralCard(user)}${renderOperationsPanel(user)}`);
      if (view === "products" || view === "add" || view === "store" || view === "sales" || view === "returns" || view === "top") return shell(`<div class="flex items-center justify-between gap-3"><h2 class="text-2xl font-extrabold text-[#4A332A]">لوحة التاجر</h2><a href="/dashboard" data-merchant-view="home" class="merchant-shortcut px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-sm font-bold">رجوع للوحة</a></div>${view === "store" && appState.claimNotice ? '<div class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54] text-sm font-bold text-[#4A332A]">' + esc(appState.claimNotice) + '</div>' : ""}<div id="myProductsBox" class="glass-card p-5 rounded-3xl space-y-4">جاري التحميل...</div>`);
      if (view === "ads" || view === "add-ad") return shell(`<div class="flex items-center justify-between gap-3"><h2 class="text-2xl font-extrabold text-[#4A332A]">${view === "ads" ? "إعلاناتي وبازاراتي" : "إضافة إعلان"}</h2><a href="/dashboard" data-merchant-view="home" class="merchant-shortcut px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-sm font-bold">رجوع للوحة</a></div>${renderMerchantAdPanel(user, view === "add-ad")}`);
      if (view === "referrals") return shell(`<div class="flex items-center justify-between"><h2 class="text-2xl font-extrabold text-[#4A332A]">🎁 الإحالات</h2><a href="/dashboard" data-merchant-view="home" class="merchant-shortcut px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-sm font-bold">رجوع للوحة</a></div>${renderReferralCard(user)}`);
      if (view === "account") return shell(`<div class="flex items-center justify-between"><h2 class="text-2xl font-extrabold text-[#4A332A]">👤 بياناتي</h2><a href="/dashboard" data-merchant-view="home" class="merchant-shortcut px-4 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-sm font-bold">رجوع للوحة</a></div>${renderAccountSummary(user)}`);
      if (view === "messages" || view === "support") return shell(`<div class="glass-card p-6 rounded-3xl text-center space-y-3"><h2 class="text-xl font-extrabold text-[#4A332A]">${view === "support" ? "🎫 الدعم" : "💬 رسائل الزبائن"}</h2><p class="text-sm text-[#735447]">تُفتح المحادثات والدعم في صفحة الرسائل الحالية.</p><a href="/messages" data-nav="messages" class="nav-btn inline-block px-5 py-3 rounded-xl bg-[#4A332A] text-white font-bold">فتح الرسائل</a><a href="/dashboard" data-merchant-view="home" class="merchant-shortcut block text-sm font-bold text-[#A96B65]">رجوع للوحة</a></div>`);
      return shell(renderMerchantTiles());
    }

    async function loadModeratorWorkCounts() {
      const boxes = Array.from(document.querySelectorAll("[data-mod-work]"));
      if (!boxes.length) return;
      if (!supabaseClient) { boxes.forEach(box => { box.textContent = "تعذر تحميل العدّاد"; }); return; }
      let r;
      try { r = await supabaseClient.rpc("admin_moderator_work"); }
      catch (e) { boxes.forEach(box => { box.textContent = "تعذر تحميل العدّاد"; }); return; }
      if (r.error || !Array.isArray(r.data)) { boxes.forEach(box => { box.textContent = "تعذر تحميل العدّاد"; }); return; }
      const byId = new Map(r.data.map(x => [String(x.id), x]));
      boxes.forEach(box => {
        const x = byId.get(String(box.dataset.modWork)) || {};
        const compact = box.dataset.modWorkCompact === "1";
        box.textContent = compact
          ? "المضافات عبر رابطها: " + Number(x.total || 0) + "، مقدمي خدمة: " + Number(x.providers || 0) + "، تاجرات: " + Number(x.merchants || 0) + "، عميلات: " + Number(x.clients || 0)
          : "المضافات عبر رابطها: " + Number(x.total || 0) + "، مقدمي خدمة: " + Number(x.providers || 0) + "، تاجرات: " + Number(x.merchants || 0) + "، عميلات: " + Number(x.clients || 0) + "، المؤكدات: " + Number(x.confirmed || 0) + "، آخر 30 يوماً: " + Number(x.last_30_days || 0);
      });
    }

