(function () {
  "use strict";
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }
  async function loadPlans(client) {
    const result = await client.rpc("get_subscription_plans");
    if (result.error) throw result.error;
    return result.data || {};
  }
  function enhancePanel(panel, client) {
    if (!panel || panel.dataset.referralEnhancing === "1" || !client) return;
    panel.dataset.referralEnhancing = "1";
    loadPlans(client).then(function (data) {
      if (!panel.isConnected) return;
      const isMerchant = (data.plans || []).some(function (p) { return p.audience === "merchant"; });
      if (!isMerchant) return;
      const referral = data.referral || {};
      const count = Number(referral.count || 0);
      const pct = Number(referral.discount_percent || 0);
      const yearly = (data.plans || []).find(function (p) { return p.audience === "merchant" && p.code === "yearly"; });
      const summary = document.createElement("div");
      summary.className = "st-referral-sub-summary p-3 mb-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 text-xs font-bold text-[#4A332A]";
      summary.textContent = "دعواتك المسجلة: " + count + " • خصمك الحالي على الاشتراك السنوي: " + pct + "%" +
        (yearly ? " • السعر بعد الخصم: " + Number(yearly.final_price == null ? yearly.price : yearly.final_price) + " " + yearly.currency : "");
      const old = panel.querySelector(".st-referral-sub-summary");
      if (old) old.remove();
      panel.prepend(summary);
      (data.plans || []).forEach(function (plan) {
        const button = Array.from(panel.querySelectorAll(".sub-choose")).find(function (b) { return b.dataset.plan === plan.id; });
        if (!button) return;
        const card = button.closest(".relative");
        const price = card && card.querySelector(".text-3xl");
        if (!price) return;
        const finalPrice = Number(plan.final_price == null ? plan.price : plan.final_price);
        price.textContent = String(finalPrice);
        const priceLine = price.parentElement;
        if (priceLine && Number(plan.referral_discount_percent || 0) > 0) {
          let oldPrice = priceLine.querySelector(".st-referral-original-price");
          if (!oldPrice) {
            oldPrice = document.createElement("del");
            oldPrice.className = "st-referral-original-price text-xs text-[#735447] mr-2";
            priceLine.appendChild(oldPrice);
          }
          oldPrice.textContent = String(Number(plan.base_price || plan.price)) + " " + String(plan.currency || "");
        }
      });
    }).catch(function () {
      const old = panel.querySelector(".st-referral-sub-summary");
      if (old) old.remove();
    }).finally(function () { delete panel.dataset.referralEnhancing; });
  }
  function renderAdminSettings(body, client, toast) {
    if (!body || !client || body.querySelector("#stReferralTierSettings")) return;
    const block = document.createElement("section");
    block.id = "stReferralTierSettings";
    block.className = "p-3 mb-3 rounded-2xl bg-white border border-[#E8DACA] text-[11px] space-y-3";
    block.innerHTML = '<div class="flex flex-wrap items-center justify-between gap-2"><strong class="text-sm">🎁 شرائح خصم إحالات التاجرات</strong><button type="button" id="stAddReferralTier" class="px-3 py-1 rounded-lg bg-[#EFE0C3] font-bold">إضافة شريحة</button></div><p class="text-[#735447]">يُطبّق أعلى خصم فعّال وصلت إليه التاجرة، على الباقة السنوية فقط. التعديل يسري على الطلبات الجديدة ولا يغيّر إيصالات سابقة.</p><div id="stReferralTierRows" class="space-y-2">جاري تحميل الشرائح...</div><button type="button" id="stSaveReferralTiers" class="px-3 py-2 rounded-lg bg-[#4A332A] text-white font-bold">حفظ شرائح الخصم</button>';
    body.prepend(block);
    const rows = block.querySelector("#stReferralTierRows");
    function addRow(item) {
      const row = document.createElement("div");
      row.className = "st-referral-tier flex flex-wrap items-center gap-2 border-t border-[#E8DACA] pt-2";
      row.innerHTML = '<label>عدد الدعوات <input type="number" min="1" step="1" class="st-tier-count w-20 px-2 py-1 rounded border" value="' + escapeHtml(item && item.min_referrals || "") + '"></label>' +
        '<label>الخصم % <input type="number" min="0" max="100" step="0.01" class="st-tier-percent w-20 px-2 py-1 rounded border" value="' + escapeHtml(item && item.discount_percent != null ? item.discount_percent : "") + '"></label>' +
        '<label class="flex items-center gap-1"><input type="checkbox" class="st-tier-active" ' + (!item || item.is_active !== false ? "checked" : "") + '> فعّالة</label>' +
        '<button type="button" class="st-tier-remove px-2 py-1 rounded bg-rose-50 text-rose-700 font-bold">حذف</button>';
      row.querySelector(".st-tier-remove").onclick = function () { row.remove(); };
      rows.appendChild(row);
    }
    client.rpc("admin_get_referral_discount_tiers").then(function (r) {
      if (r.error) { rows.textContent = "تعذر تحميل الشرائح: " + r.error.message; return; }
      rows.textContent = "";
      (r.data || []).forEach(addRow);
      if (!rows.children.length) addRow({ min_referrals: 100, discount_percent: 30, is_active: true });
    });
    block.querySelector("#stAddReferralTier").onclick = function () { addRow(null); };
    block.querySelector("#stSaveReferralTiers").onclick = async function () {
      const tiers = Array.from(rows.querySelectorAll(".st-referral-tier")).map(function (row) {
        return {
          min_referrals: Number(row.querySelector(".st-tier-count").value),
          discount_percent: Number(row.querySelector(".st-tier-percent").value),
          is_active: row.querySelector(".st-tier-active").checked
        };
      });
      if (tiers.some(function (t) { return !Number.isInteger(t.min_referrals) || t.min_referrals < 1 || !Number.isFinite(t.discount_percent) || t.discount_percent < 0 || t.discount_percent > 100; })) {
        if (toast) toast("تحققي من عدد الدعوات ونسبة الخصم في كل شريحة", "error");
        return;
      }
      const button = block.querySelector("#stSaveReferralTiers");
      button.disabled = true;
      const result = await client.rpc("admin_save_referral_discount_tiers", { p_tiers: tiers });
      button.disabled = false;
      if (result.error) { if (toast) toast("تعذر حفظ الشرائح: " + result.error.message, "error"); return; }
      if (toast) toast("تم حفظ شرائح خصم الإحالات");
    };
  }
  function init(clientOverride) {
    const client = clientOverride || window.supabaseClient;
    if (!client || !document.body) return;
    const observer = new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(function (node) {
          if (!node || node.nodeType !== 1) return;
          if (node.id === "subPanel" || node.id === "pausedPanel") enhancePanel(node, client);
          node.querySelectorAll && node.querySelectorAll("#subPanel,#pausedPanel").forEach(function (panel) { enhancePanel(panel, client); });
        });
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    ["subPanel", "pausedPanel"].forEach(function (id) { const panel = document.getElementById(id); if (panel) enhancePanel(panel, client); });
  }
  window.STMerchantReferrals = { renderAdminSettings: renderAdminSettings, enhancePanel: enhancePanel, init: init };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();