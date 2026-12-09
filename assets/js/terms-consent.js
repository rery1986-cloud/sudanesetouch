(() => {
  const VERSIONS = {
    terms: "2026-12-09-terms-v1",
    privacy: "2026-12-09-privacy-v1",
    returns: "2026-12-09-returns-v1",
    aup: "2026-12-09-aup-v1",
    complaints: "2026-12-09-complaints-v1",
    merchant: "2026-12-09-merchant-v1",
    provider: "2026-12-09-provider-v1"
  };
  const DOC_KEYS = Object.keys(VERSIONS);
  let checkedUserId = "";
  let checkingUserId = "";
  const safeEsc = value => typeof window.esc === "function" ? window.esc(value) : String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", [String.fromCharCode(34)]: "&quot;", "'": "&#39;" }[ch]));
  const legalOpen = key => { if (window.LAMSA_LEGAL && typeof window.LAMSA_LEGAL.open === "function") window.LAMSA_LEGAL.open(key); };
  const requiredDocsFor = role => ["terms", "privacy", "returns", "aup", "complaints", ...(role === "merchant" ? ["merchant"] : role === "provider" ? ["provider"] : [])];
  const docTitles = key => ({ terms: "شروط الاستخدام العامة", privacy: "سياسة الخصوصية وحماية البيانات", returns: "سياسة الاسترجاع والاسترداد والإلغاء", aup: "سياسة الاستخدام المقبول والمحتوى", complaints: "سياسة الشكاوى والنزاعات", merchant: "اتفاقية التجار والتاجرات", provider: "اتفاقية مقدمي ومقدمات الخدمات" }[key] || key);
  const hashDocument = async key => {
    const legal = window.LAMSA_LEGAL;
    if (!legal || typeof legal.html !== "function" || !window.crypto?.subtle || typeof TextEncoder === "undefined") throw new Error("Legal document fingerprinting is unavailable");
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(legal.html(key)));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  };
  const showGate = ({ userId, docs = [], errorMode = false, message = "" }) => {
    document.getElementById("lamsaConsentGate")?.remove();
    const gate = document.createElement("div");
    gate.id = "lamsaConsentGate";
    gate.className = "fixed inset-0 z-[100] overflow-y-auto bg-[#4A332A]/90 p-4 sm:p-8";
    gate.setAttribute("role", "dialog"); gate.setAttribute("aria-modal", "true");
    const rows = errorMode
      ? `<p class="rounded-xl bg-white p-4 text-sm leading-7 text-red-800">${safeEsc(message || "تعذر التحقق من الموافقات القانونية. لن نسمح بالمتابعة حتى ينجح التحقق.")}</p>`
      : `<div class="space-y-2 mb-5">${docs.map(key => `<label class="flex items-start gap-3 rounded-xl border border-[#E8DACA] bg-white/70 p-3 text-sm font-bold text-[#4A332A]"><input type="checkbox" class="lamsaConsentDoc mt-1 h-5 w-5 accent-[#6D1A36]" data-doc-key="${key}"><span class="flex-1">${safeEsc("أوافق على " + docTitles(key))}<span class="block text-[11px] font-normal text-[#735447]">الإصدار: ${safeEsc(VERSIONS[key])}</span></span><button type="button" data-consent-legal="${key}" class="shrink-0 font-bold text-[#7A4A3D] underline">${safeEsc("قراءة")}</button></label>`).join("")}</div>`;
    gate.innerHTML = `<div class="mx-auto max-w-xl rounded-3xl bg-[#F8F1E9] p-6 sm:p-8 shadow-2xl text-right" dir="rtl">
      <p class="text-xs font-bold text-[#B3746E] mb-2">Sudanese Touch – سودانيز تاتش</p>
      <h2 class="text-2xl font-extrabold text-[#4A332A] mb-2">${safeEsc(errorMode ? "التحقق من الموافقات مطلوب" : "الموافقة على الوثائق القانونية")}</h2>
      <p class="text-sm leading-7 text-[#735447] mb-4">${safeEsc(errorMode ? "بيانات الموافقة لم يتم التحقق منها. أعد المحاولة أو سجّل الخروج." : "اقرأ كل وثيقة مطلوبة، ثم ضع علامة الموافقة المنفصلة لكل وثيقة. الوثائق الحالية مسودات تنتظر المراجعة القانونية.")}</p>
      ${rows}
      <div class="flex flex-col sm:flex-row gap-2"><button type="button" id="lamsaConsentAccept" ${errorMode ? "" : "disabled"} class="flex-1 py-3 rounded-xl bg-[#6D1A36] text-white font-bold ${errorMode ? "" : "opacity-50"}">${safeEsc(errorMode ? "إعادة التحقق" : "أوافق ومتابعة")}</button><button type="button" id="lamsaConsentSignOut" class="flex-1 py-3 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold">${safeEsc("تسجيل الخروج")}</button></div>
    </div>`;
    document.body.appendChild(gate);
    gate.querySelectorAll("[data-consent-legal]").forEach(button => { button.onclick = () => legalOpen(button.dataset.consentLegal); });
    const checks = [...gate.querySelectorAll(".lamsaConsentDoc")];
    const accept = gate.querySelector("#lamsaConsentAccept");
    const refresh = () => { const ready = checks.length > 0 && checks.every(check => check.checked); accept.disabled = !ready; accept.classList.toggle("opacity-50", !ready); };
    checks.forEach(check => { check.onchange = refresh; });
    accept.onclick = async () => {
      if (!errorMode && (!checks.length || checks.some(check => !check.checked))) return;
      accept.disabled = true;
      try {
        if (errorMode) {
          checkedUserId = "";
          await checkConsentForUser(userId);
          return;
        }
        const { data, error: authError } = await supabaseClient.auth.getUser();
        const authUser = data?.user;
        if (authError || !authUser?.id || authUser.id !== userId) throw new Error("جلسة الدخول غير صالحة");
        const acceptedDocs = await Promise.all(checks.map(async check => {
          const key = check.dataset.docKey;
          return { user_id: authUser.id, doc_type: key, version: VERSIONS[key], source: "login_gate", document_title: docTitles(key), document_hash: await hashDocument(key) };
        }));
        const { error } = await supabaseClient.from("terms_acceptances").insert(acceptedDocs);
        if (error) throw error;
        checkedUserId = userId;
        gate.remove();
        if (typeof showToast === "function") showToast("تم حفظ الموافقات المنفصلة.");
      } catch (error) {
        console.warn("Legal consent save/check failed:", error);
        accept.disabled = false;
        if (typeof showToast === "function") showToast("تعذر حفظ الموافقات أو التحقق منها. حاول مجدداً.", "error");
      }
    };
    gate.querySelector("#lamsaConsentSignOut").onclick = async () => { try { await supabaseClient.auth.signOut(); } finally { window.location.reload(); } };
  };
  const checkConsentForUser = async userId => {
    const { data: authData, error: authError } = await supabaseClient.auth.getUser();
    if (authError || !authData?.user?.id || authData.user.id !== userId) throw new Error("Authentication session changed during consent check");
    let appUser = null;
    try { appUser = typeof currentUser === "function" ? currentUser() : null; } catch (e) {}
    if (!appUser && authData.user.email?.toLowerCase() === String(typeof ADMIN_EMAIL !== "undefined" ? ADMIN_EMAIL : "").toLowerCase()) appUser = { role: "admin" };
    if (!appUser) throw new Error("Application profile is not ready");
    const role = ["admin", "moderator", "provider", "merchant", "client"].includes(appUser.role) ? appUser.role : "client";
    const required = requiredDocsFor(role);
    const { data: rows, error } = await supabaseClient.from("terms_acceptances").select("doc_type,version,document_hash").eq("user_id", userId).in("doc_type", required).limit(100);
    if (error) throw error;
    const expectedHashes = Object.fromEntries(await Promise.all(required.map(async key => [key, await hashDocument(key)])));
    const accepted = new Set((rows || []).filter(row => row.version === VERSIONS[row.doc_type] && row.document_hash === expectedHashes[row.doc_type]).map(row => row.doc_type));
    const missing = required.filter(key => !accepted.has(key));
    if (missing.length) showGate({ userId, docs: missing });
    else { checkedUserId = userId; document.getElementById("lamsaConsentGate")?.remove(); }
  };
  const runCheck = async userId => {
    if (!userId || checkedUserId === userId || checkingUserId === userId || typeof supabaseClient === "undefined" || !supabaseClient) return;
    checkingUserId = userId;
    try { await checkConsentForUser(userId); }
    catch (error) {
      console.warn("Legal consent verification failed:", error);
      showGate({ userId, errorMode: true, message: "تعذر التحقق من الموافقات بسبب مشكلة اتصال أو إعداد. أعد المحاولة؛ لن يتم تجاوز التحقق." });
    } finally { checkingUserId = ""; }
  };
  const scheduleFromSession = async () => {
    if (typeof supabaseClient === "undefined" || !supabaseClient) return;
    try {
      const { data, error } = await supabaseClient.auth.getUser();
      if (error || !data?.user?.id) return;
      await runCheck(data.user.id);
    } catch (error) { console.warn("Legal consent session lookup failed:", error); }
  };
  if (typeof supabaseClient !== "undefined" && supabaseClient?.auth?.onAuthStateChange) {
    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") { checkedUserId = ""; checkingUserId = ""; document.getElementById("lamsaConsentGate")?.remove(); return; }
      if (event === "SIGNED_IN" && session?.user?.id) window.setTimeout(() => { void runCheck(session.user.id); }, 1100);
    });
  }
  window.setTimeout(() => { void scheduleFromSession(); }, 1400);
})();