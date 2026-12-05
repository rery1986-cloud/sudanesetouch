(() => {
  const VERSION = "2026-12-06-v1";
  let pageCheckStarted = false;

  const legalOpen = key => {
    if (window.LAMSA_LEGAL && typeof window.LAMSA_LEGAL.open === "function") window.LAMSA_LEGAL.open(key);
  };

  const requiredTypesFor = role => [
    "terms",
    "privacy",
    ...(role === "provider" || role === "merchant" ? ["merchant_terms"] : [])
  ];

  const showConsentGate = (missing, role) => {
    document.getElementById("lamsaConsentGate")?.remove();
    const gate = document.createElement("div");
    gate.id = "lamsaConsentGate";
    gate.className = "fixed inset-0 z-[80] overflow-y-auto bg-[#4A332A]/80 p-4 sm:p-8";
    gate.setAttribute("role", "dialog");
    gate.setAttribute("aria-modal", "true");
    const merchantLink = role === "provider" || role === "merchant"
      ? `<button type="button" data-consent-legal="merchant" class="font-bold text-[#7A4A3D] underline underline-offset-2">${window.esc("الشروط الإضافية للتجار ومقدمي الخدمات")}</button>`
      : "";
    gate.innerHTML = `<div class="mx-auto max-w-xl rounded-3xl bg-[#F8F1E9] p-6 sm:p-8 shadow-2xl text-right" dir="rtl">
      <p class="text-xs font-bold text-[#B3746E] mb-2">${window.esc("لمسة سودانية")}</p>
      <h2 class="text-2xl font-extrabold text-[#4A332A] mb-3">${window.esc("الموافقة على الشروط")}</h2>
      <p class="text-sm leading-7 text-[#735447] mb-4">${window.esc("للمتابعة، راجع النصوص المختصرة ووافق عليها. هذه النصوص مسودة تنتظر المراجعة القانونية.")}</p>
      <div class="flex flex-wrap gap-3 text-sm mb-5">
        <button type="button" data-consent-legal="terms" class="font-bold text-[#7A4A3D] underline underline-offset-2">${window.esc("الشروط")}</button>
        <button type="button" data-consent-legal="privacy" class="font-bold text-[#7A4A3D] underline underline-offset-2">${window.esc("الخصوصية")}</button>
        ${merchantLink}
      </div>
      <label class="flex items-start gap-3 text-sm font-bold text-[#4A332A] mb-5">
        <input id="lamsaConsentCheck" type="checkbox" class="mt-1 h-5 w-5 accent-[#6D1A36]" />
        <span>${window.esc("أوافق على الشروط والاستخدام المقبول وسياسة الخصوصية")}${role === "provider" || role === "merchant" ? ` ${window.esc("والشروط الإضافية المنطبقة على التجار ومقدمي الخدمات")}` : ""}</span>
      </label>
      <div class="flex flex-col sm:flex-row gap-2">
        <button type="button" id="lamsaConsentAccept" disabled class="flex-1 py-3 rounded-xl bg-[#6D1A36] text-white font-bold opacity-50">${window.esc("أوافق ومتابعة")}</button>
        <button type="button" id="lamsaConsentSignOut" class="flex-1 py-3 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold">${window.esc("تسجيل الخروج")}</button>
      </div>
    </div>`;
    document.body.appendChild(gate);
    gate.querySelectorAll("[data-consent-legal]").forEach(button => {
      button.onclick = () => legalOpen(button.dataset.consentLegal);
    });
    const check = gate.querySelector("#lamsaConsentCheck");
    const accept = gate.querySelector("#lamsaConsentAccept");
    check.onchange = () => {
      accept.disabled = !check.checked;
      accept.classList.toggle("opacity-50", !check.checked);
    };
    accept.onclick = async () => {
      if (!check.checked) return;
      accept.disabled = true;
      const { data: authData } = await supabaseClient.auth.getUser();
      const userId = authData?.user?.id;
      if (!userId) {
        accept.disabled = false;
        return showToast(window.esc("انتهت الجلسة. سجّلي الدخول مجدداً."), "error");
      }
      const { error } = await supabaseClient.from("terms_acceptances").insert(
        missing.map(docType => ({ doc_type: docType, version: VERSION, source: "login_gate" }))
      );
      if (error) {
        accept.disabled = false;
        return showToast(window.esc("تعذر حفظ الموافقة. حاولي مجدداً."), "error");
      }
      gate.remove();
      showToast(window.esc("تم حفظ موافقتك ومتابعة الدخول"));
    };
    gate.querySelector("#lamsaConsentSignOut").onclick = async () => {
      try { await supabaseClient.auth.signOut(); } finally { window.location.reload(); }
    };
  };

  const checkConsent = async (appUser, authUser) => {
    if (!appUser || !authUser || typeof supabaseClient === "undefined" || !supabaseClient || !authUser.id) return;
    const role = ["admin", "moderator", "provider", "merchant", "client"].includes(appUser.role) ? appUser.role : "client";
    const required = requiredTypesFor(role);
    const { data: rows, error } = await supabaseClient
      .from("terms_acceptances")
      .select("doc_type,version")
      .eq("user_id", authUser.id)
      .in("doc_type", required)
      .limit(20);
    if (error) {
      console.warn("Terms consent check failed:", error.message);
      return showToast(window.esc("تعذر التحقق من الموافقة على الشروط."), "error");
    }
    const accepted = new Set((rows || []).filter(row => row.version === VERSION).map(row => row.doc_type));
    const missing = required.filter(docType => !accepted.has(docType));
    if (!missing.length) return;
    if (authUser.user_metadata?.terms_version === VERSION) {
      const { error: insertError } = await supabaseClient.from("terms_acceptances").insert(
        missing.map(docType => ({ doc_type: docType, version: VERSION, source: "signup" }))
      );
      if (insertError) {
        console.warn("Terms signup acceptance backfill failed:", insertError.message);
        showToast(window.esc("تعذر حفظ سجل الموافقة تلقائياً."), "error");
      }
      return;
    }
    showConsentGate(missing, role);
  };

  const schedule = (appUser, authUser) => {
    if (pageCheckStarted || !appUser || !authUser) return;
    pageCheckStarted = true;
    window.setTimeout(() => { void checkConsent(appUser, authUser); }, 600);
  };

  const originalActivate = window.activateSupabaseUser;
  if (typeof originalActivate === "function") {
    window.activateSupabaseUser = function (...args) {
      let result;
      try {
        result = originalActivate.apply(this, args);
      } catch (error) {
        throw error;
      }
      Promise.resolve(result).then(appUser => {
        if (appUser && args[0]) schedule(appUser, args[0]);
      }).catch(error => console.warn("Terms consent scheduling failed:", error));
      return result;
    };
  }

  const scheduleFromSession = async () => {
    if (pageCheckStarted || typeof supabaseClient === "undefined" || !supabaseClient) return;
    try {
      const { data } = await supabaseClient.auth.getUser();
      const authUser = data?.user;
      if (!authUser) return;
      let appUser = null;
      try { appUser = typeof currentUser === "function" ? currentUser() : null; } catch (e) {}
      if (!appUser && authUser.email?.toLowerCase() === String(typeof ADMIN_EMAIL !== "undefined" ? ADMIN_EMAIL : "").toLowerCase()) appUser = { role: "admin" };
      if (appUser) schedule(appUser, authUser);
    } catch (error) {
      console.warn("Terms consent session check failed:", error);
    }
  };

  if (typeof supabaseClient !== "undefined" && supabaseClient?.auth?.onAuthStateChange) {
    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" || !session?.user) return;
      window.setTimeout(() => {
        let appUser = null;
        try { appUser = typeof currentUser === "function" ? currentUser() : null; } catch (e) {}
        if (!appUser && session.user.email?.toLowerCase() === String(typeof ADMIN_EMAIL !== "undefined" ? ADMIN_EMAIL : "").toLowerCase()) appUser = { role: "admin" };
        if (appUser) schedule(appUser, session.user);
      }, 900);
    });
  }
  window.setTimeout(() => { void scheduleFromSession(); }, 1500);
})();
