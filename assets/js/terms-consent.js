(() => {
  const VERSION = "2026-12-08-v2";
  let pageCheckStarted = false;
  const safeEsc = value => typeof window.esc === "function" ? window.esc(value) : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", [String.fromCharCode(34)]: "&quot;", "'": "&#39;" }[ch]));
  const legalOpen = key => { if (window.LAMSA_LEGAL && typeof window.LAMSA_LEGAL.open === "function") window.LAMSA_LEGAL.open(key); };
  const requiredTypesFor = role => ["terms", "privacy", ...(role === "provider" || role === "merchant" ? ["merchant_terms"] : [])];
  const requiredDocsFor = role => ["terms", "privacy", "returns", "aup", "complaints", ...(role === "merchant" ? ["merchant"] : role === "provider" ? ["provider"] : [])];
  const docTitles = key => ({ terms: "شروط الاستخدام العامة", privacy: "سياسة الخصوصية وحماية البيانات", returns: "سياسة الاسترجاع والاسترداد والإلغاء", aup: "سياسة الاستخدام المقبول والمحتوى", complaints: "سياسة الشكاوى والنزاعات", merchant: "اتفاقية التجار والتاجرات", provider: "اتفاقية مقدمي ومقدمات الخدمات" }[key] || key);
  const showConsentGate = (missingTypes, role) => {
    document.getElementById("lamsaConsentGate")?.remove();
    const gate = document.createElement("div");
    gate.id = "lamsaConsentGate";
    gate.className = "fixed inset-0 z-[80] overflow-y-auto bg-[#4A332A]/80 p-4 sm:p-8";
    gate.setAttribute("role", "dialog"); gate.setAttribute("aria-modal", "true");
    const requiredDocs = requiredDocsFor(role);
    gate.innerHTML = `<div class="mx-auto max-w-xl rounded-3xl bg-[#F8F1E9] p-6 sm:p-8 shadow-2xl text-right" dir="rtl">
      <p class="text-xs font-bold text-[#B3746E] mb-2">${safeEsc("لمسة سودانية")}</p>
      <h2 class="text-2xl font-extrabold text-[#4A332A] mb-2">${safeEsc("الموافقة على الوثائق القانونية")}</h2>
      <p class="text-sm leading-7 text-[#735447] mb-4">${safeEsc("للمتابعة، اقرأ كل وثيقة مطلوبة، ثم أشّر على مربع الموافقة المنفصل لكل وثيقة. مسودة تنتظر المراجعة القانونية — الإصدار: " + VERSION)}</p>
      <div class="space-y-2 mb-5">${requiredDocs.map(key => `<label class="flex items-start gap-3 rounded-xl border border-[#E8DACA] bg-white/60 p-3 text-sm font-bold text-[#4A332A]"><input type="checkbox" class="lamsaConsentDoc mt-1 h-5 w-5 accent-[#6D1A36]" data-doc-key="${key}"><span class="flex-1">${safeEsc("أوافق على " + docTitles(key))}</span><button type="button" data-consent-legal="${key}" class="shrink-0 font-bold text-[#7A4A3D] underline underline-offset-2">${safeEsc("قراءة")}</button></label>`).join("")}</div>
      <div class="flex flex-col sm:flex-row gap-2"><button type="button" id="lamsaConsentAccept" disabled class="flex-1 py-3 rounded-xl bg-[#6D1A36] text-white font-bold opacity-50">${safeEsc("أوافق ومتابعة")}</button><button type="button" id="lamsaConsentSignOut" class="flex-1 py-3 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold">${safeEsc("تسجيل الخروج")}</button></div>
    </div>`;
    document.body.appendChild(gate);
    gate.querySelectorAll("[data-consent-legal]").forEach(button => { button.onclick = () => legalOpen(button.dataset.consentLegal); });
    const checks = [...gate.querySelectorAll(".lamsaConsentDoc")];
    const accept = gate.querySelector("#lamsaConsentAccept");
    const refresh = () => { const ready = checks.every(check => check.checked); accept.disabled = !ready; accept.classList.toggle("opacity-50", !ready); };
    checks.forEach(check => { check.onchange = refresh; });
    accept.onclick = async () => {
      if (checks.some(check => !check.checked)) return;
      accept.disabled = true;
      let authData;
      try { authData = (await supabaseClient.auth.getUser()).data; } catch (error) { accept.disabled = false; return showToast(safeEsc("تعذر التحقق من جلسة الدخول."), "error"); }
      if (!authData?.user?.id) { accept.disabled = false; return showToast(safeEsc("انتهت الجلسة. سجّل الدخول مجدداً."), "error"); }
      const { error } = await supabaseClient.from("terms_acceptances").insert(missingTypes.map(docType => ({ doc_type: docType, version: VERSION, source: "login_gate" })));
      if (error) { accept.disabled = false; return showToast(safeEsc("تعذر حفظ الموافقة. حاول مجدداً."), "error"); }
      gate.remove(); showToast(safeEsc("تم حفظ موافقتك ومتابعة الدخول"));
    };
    gate.querySelector("#lamsaConsentSignOut").onclick = async () => { try { await supabaseClient.auth.signOut(); } finally { window.location.reload(); } };
  };
  const checkConsent = async (appUser, authUser) => {
    if (!appUser || !authUser || typeof supabaseClient === "undefined" || !supabaseClient || !authUser.id) return;
    const role = ["admin", "moderator", "provider", "merchant", "client"].includes(appUser.role) ? appUser.role : "client";
    const required = requiredTypesFor(role);
    const { data: rows, error } = await supabaseClient.from("terms_acceptances").select("doc_type,version").eq("user_id", authUser.id).in("doc_type", required).limit(20);
    if (error) { console.warn("Terms consent check failed:", error.message); return showToast(safeEsc("تعذر التحقق من الموافقة على الشروط."), "error"); }
    const accepted = new Set((rows || []).filter(row => row.version === VERSION).map(row => row.doc_type));
    const missing = required.filter(docType => !accepted.has(docType));
    if (missing.length) showConsentGate(missing, role);
  };
  const schedule = (appUser, authUser) => { if (pageCheckStarted || !appUser || !authUser) return; pageCheckStarted = true; window.setTimeout(() => { void checkConsent(appUser, authUser); }, 600); };
  const originalActivate = window.activateSupabaseUser;
  if (typeof originalActivate === "function") window.activateSupabaseUser = function (...args) { const result = originalActivate.apply(this, args); Promise.resolve(result).then(appUser => { if (appUser && args[0]) schedule(appUser, args[0]); }).catch(error => console.warn("Terms consent scheduling failed:", error)); return result; };
  const scheduleFromSession = async () => {
    if (pageCheckStarted || typeof supabaseClient === "undefined" || !supabaseClient) return;
    try { const { data } = await supabaseClient.auth.getUser(); const authUser = data?.user; if (!authUser) return; let appUser = null; try { appUser = typeof currentUser === "function" ? currentUser() : null; } catch (e) {} if (!appUser && authUser.email?.toLowerCase() === String(typeof ADMIN_EMAIL !== "undefined" ? ADMIN_EMAIL : "").toLowerCase()) appUser = { role: "admin" }; if (appUser) schedule(appUser, authUser); } catch (error) { console.warn("Terms consent session check failed:", error); }
  };
  if (typeof supabaseClient !== "undefined" && supabaseClient?.auth?.onAuthStateChange) supabaseClient.auth.onAuthStateChange((event, session) => { if (event !== "SIGNED_IN" || !session?.user) return; window.setTimeout(() => { let appUser = null; try { appUser = typeof currentUser === "function" ? currentUser() : null; } catch (e) {} if (!appUser && session.user.email?.toLowerCase() === String(typeof ADMIN_EMAIL !== "undefined" ? ADMIN_EMAIL : "").toLowerCase()) appUser = { role: "admin" }; if (appUser) schedule(appUser, session.user); }, 900); });
  window.setTimeout(() => { void scheduleFromSession(); }, 1500);
})();
