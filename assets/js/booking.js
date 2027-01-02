    function showBookingModal(serviceId) {
      const user = currentUser();
      if (!user) { showToast("يرجى تسجيل الدخول كعميل لإتمام الحجز", "warn"); return showAuthModal(); }
      if (user.role !== "client") return showToast("الحجز متاح لحسابات العملاء فقط", "error");
      const svc = db.services.find(s => s.id === serviceId);
      const prov = db.providerProfiles.find(p => p.id === svc.provider_id);
      if (prov && prov.is_demo) return showToast("هذا حساب نموذجي للعرض فقط ولا يقبل حجوزات", "warn");
      if (!svc.supabase_id) return showToast("هذه الخدمة لم تُحفظ على المنصة بعد، لا يمكن حجزها الآن. راسل مقدم الخدمة وستكمل حفظها.", "warn");
      openModal(`
        <h2 class="text-xl font-extrabold text-[#4A332A] mb-2">حجز خدمة: ${esc(svc.title)}</h2>
        <p class="text-xs text-[#735447] mb-4">مع ${esc(prov.display_name)} • السعر: <strong>${svc.price_sar} ${currencyForProvider(prov)}</strong></p>
        <div id="bkSummary" class="hidden space-y-3"></div>
        <form id="bookingForm" class="space-y-3">
          <div class="grid grid-cols-2 gap-2">
            <div><label class="text-xs font-bold">التاريخ</label><input name="booking_date" type="date" required value="${new Date(Date.now() + 86400000).toISOString().slice(0, 10)}" class="w-full px-3 py-2 rounded-xl bg-white border text-sm" /></div>
            <div><label class="text-xs font-bold">الوقت</label><input name="booking_time" type="time" required value="17:00" class="w-full px-3 py-2 rounded-xl bg-white border text-sm" /></div>
          </div>
          <select name="location_type" class="w-full px-3 py-2 rounded-xl bg-white border text-sm">
            <option value="home">في منزلي (خدمة منزلية)</option>
            <option value="provider_place">في مكان مقدم الخدمة</option>
          </select>
          <input name="district" maxlength="60" placeholder="الحي (مثال: حي البوادي)" value="${esc(user.district || "")}" class="w-full px-3 py-2 rounded-xl bg-white border text-sm" />
          <input name="address" required placeholder="المدينة والحي / العنوان" value="${esc(user.city)} - " class="w-full px-3 py-2 rounded-xl bg-white border text-sm" />
          <input name="discount_code" dir="ltr" placeholder="كود الخصم (إن وُجد)" class="w-full px-3 py-2 rounded-xl bg-white border text-sm" />
          <textarea name="notes" rows="2" placeholder="ملاحظات إضافية (اختياري)" class="w-full px-3 py-2 rounded-xl bg-white border text-sm"></textarea>
          <button type="submit" class="btn-rose w-full py-2.5 rounded-xl font-bold text-sm">مراجعة الحجز</button>
        </form>
      `);
      const doBook = async fd => {
        const serverRes = await createBookingOnServer(svc, fd); if (!serverRes) return;
        const bid = Math.max(0, ...db.bookings.map(b => b.id)) + 1;
        db.bookings.push({
          id: bid, client_id: user.id, provider_id: prov.id, service_id: svc.id,
          booking_date: fd.get("booking_date"), booking_time: fd.get("booking_time"),
          location_type: fd.get("location_type"), address: fd.get("address"),
          notes: fd.get("notes"), supabase_id: serverRes ? serverRes.id : undefined, booking_number: serverRes ? serverRes.booking_number : undefined, total_price_sar: serverRes ? Number(serverRes.total_amount) : svc.price_sar,
          commission_sar: Number((svc.price_sar * db.monetization.commission_rate / 100).toFixed(2)),
          status: "pending", is_demo: false
        });
        db.notifications.push({
          id: Date.now(), user_id: prov.user_id,
          title: "طلب حجز جديد", body: `لديك طلب حجز جديد على ${svc.title} من ${user.full_name}`, is_read: false
        });
        saveDB();
        let waPhone = String(prov.contact_phone || "").trim();
        if (supabaseClient && serverRes.id) { try { const br = await supabaseClient.rpc("get_booking_provider_contact", { p_booking_id: serverRes.id }); if (br && br.data) waPhone = String(br.data).trim(); } catch (e) {} }
        if (!waPhone && supabaseClient && prov.supabase_id) { try { const cr = await supabaseClient.rpc("get_provider_contact", { p_provider_id: prov.supabase_id }); if (cr && cr.data) waPhone = String(cr.data).trim(); } catch (e) {} }
        const bookingInfo = {
          providerName: prov.display_name, clientName: user.full_name, bookingNumber: serverRes.booking_number,
          serviceTitle: svc.title, date: fd.get("booking_date"), time: fd.get("booking_time"),
          location: (fd.get("location_type") === "home" ? "في منزلي" : "عند مقدم الخدمة") + (fd.get("address") ? " (" + fd.get("address") + ")" : ""),
          price: (serverRes.total_amount != null ? serverRes.total_amount : svc.price_sar) + " " + (serverRes.currency || currencyForProvider(prov)),
          statusLabel: (BOOKING_STATUS_MAP[serverRes.status || "pending"] || BOOKING_STATUS_MAP.pending).label,
          notes: String(fd.get("notes") || "").trim()
        };
        const waUrl = buildBookingWhatsAppUrl(waPhone, prov.city, prov.country, bookingInfo);
        openModal(bookingWhatsAppPanelHtml(bookingInfo, waUrl));
        const bkRoot = document.getElementById("modalRoot");
        const closeBkPanel = () => { document.removeEventListener("keydown", bkEsc); bkRoot.onclick = null; closeModal(); };
        const bkEsc = e => { if (e.key === "Escape") closeBkPanel(); };
        document.addEventListener("keydown", bkEsc);
        bkRoot.onclick = e => { if (e.target === bkRoot) closeBkPanel(); };
        document.getElementById("closeModalBtn").onclick = closeBkPanel;
        document.getElementById("bkDoneClose").onclick = closeBkPanel;
        document.getElementById("bkDoneMsg").onclick = () => { closeBkPanel(); void openChatWithProvider(prov.supabase_id); };
        document.getElementById("bkDoneList").onclick = () => { closeBkPanel(); navigate("dashboard"); };
        const bkFocus = document.getElementById("bkDoneWa") || document.getElementById("bkWaTitle");
        if (bkFocus) bkFocus.focus({ preventScroll: true });
      };
      document.getElementById("bookingForm").onsubmit = e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        { const __d = String(fd.get("district") || "").trim(), __a = String(fd.get("address") || "").trim(); if (__d && __a.indexOf(__d) < 0) fd.set("address", __a.replace(/[\s\-–،]+$/, "") + "، " + (/^حي\s/.test(__d) ? __d : "حي " + __d)); }
        const form = e.target; const sm = document.getElementById("bkSummary");
        const loc = fd.get("location_type") === "home" ? "في منزلي" : "عند مقدم الخدمة";
        const code = String(fd.get("discount_code") || "").trim().toUpperCase();
        const nt = String(fd.get("notes") || "").trim();
        sm.innerHTML = `
          <h3 class="text-lg font-extrabold text-[#4A332A]">مراجعة تفاصيل الحجز</h3>
          <div class="p-3 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs space-y-1.5">
            <div>👤 الاسم: <strong>${esc(user.full_name)}</strong></div>
            <div>💼 الخدمة: <strong>${esc(svc.title)}</strong></div>
            <div>👑 مقدم الخدمة: <strong>${esc(prov.display_name)}</strong></div>
            <div>📅 الموعد: <strong>${esc(fd.get("booking_date"))} • ${esc(fd.get("booking_time"))}</strong></div>
            <div>📍 المكان: <strong>${loc}</strong> (${esc(fd.get("address"))})</div>
            ${nt ? `<div>📝 ملاحظات: ${esc(nt)}</div>` : ""}
            ${code ? `<div>🎁 كود الخصم: <strong>${esc(code)}</strong> (يُحتسب عند التأكيد)</div>` : ""}
            <div>💰 السعر: <strong>${esc(svc.price_sar + " " + currencyForProvider(prov))}</strong></div>
          </div>
          <p class="text-[11px] text-[#735447]">بعد إرسال الحجز يظهر زر واتساب لإرسال تفاصيله لمقدم الخدمة إن توفر رقمها، وتقدرين تراسلها داخل المنصة في أي وقت.</p>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" id="bkBack" class="py-2.5 rounded-xl border border-[#4A332A] text-sm font-bold">رجوع وتعديل</button>
            <button type="button" id="bkConfirm" class="btn-rose py-2.5 rounded-xl text-sm font-bold">✓ تأكيد الحجز</button>
          </div>`;
        form.classList.add("hidden"); sm.classList.remove("hidden");
        document.getElementById("bkBack").onclick = () => { sm.classList.add("hidden"); form.classList.remove("hidden"); };
        const cb = document.getElementById("bkConfirm");
        cb.onclick = async () => { cb.disabled = true; await doBook(fd); cb.disabled = false; };
      };
    }

