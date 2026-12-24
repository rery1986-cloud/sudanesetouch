(function () {
  "use strict";
  function linkFor(id) { return window.location.origin + "/p/" + encodeURIComponent(String(id || "")); }
  async function copyText(value) {
    try { await navigator.clipboard.writeText(value); }
    catch (_) {
      var field = document.createElement("textarea"); field.value = value; field.style.position = "fixed"; field.style.opacity = "0";
      document.body.appendChild(field); field.select(); document.execCommand("copy"); field.remove();
    }
  }
  async function copyProvider(id) {
    if (!id) { if (typeof showToast === "function") showToast("رابط الملف غير متاح حتى الآن", "warn"); return; }
    await copyText(linkFor(id));
    if (typeof showToast === "function") showToast("تم نسخ رابط الملف العام");
  }
  document.addEventListener("click", function (event) {
    var copy = event.target.closest("[data-provider-copy], [data-provider-dashboard-share], [data-provider-admin-copy]");
    if (copy) { event.preventDefault(); void copyProvider(copy.dataset.providerCopy || copy.dataset.providerDashboardShare || copy.dataset.providerAdminCopy); return; }
    var wa = event.target.closest("[data-provider-wa]");
    if (wa) {
      var url = linkFor(wa.dataset.providerWa), name = wa.dataset.providerName || "مقدمة الخدمة";
      window.open("https://wa.me/?text=" + encodeURIComponent("شاهدي ملف " + name + " على سودانيز تاتش: " + url), "_blank", "noopener");
    }
  });
  var params = new URLSearchParams(window.location.search);
  var pendingId = params.get("provider");
  if (pendingId && /^[0-9a-f-]{36}$/i.test(pendingId)) {
    var attempts = 0;
    var timer = setInterval(function () {
      attempts++;
      try {
        var profile = db.providerProfiles.find(function (p) { return String(p.supabase_id || "").toLowerCase() === pendingId.toLowerCase(); });
        if (profile) {
          clearInterval(timer);
          history.replaceState(history.state, "", window.location.pathname);
          navigate("provider", { selectedProviderId: profile.id });
          return;
        }
        if (attempts === 2 && typeof syncCoreDataFromSupabase === "function") void syncCoreDataFromSupabase();
      } catch (_) {}
      if (attempts >= 120) { clearInterval(timer); if (typeof showToast === "function") showToast("تعذر تحميل الملف العام، حاولي تحديث الصفحة", "error"); }
    }, 500);
  }
})();