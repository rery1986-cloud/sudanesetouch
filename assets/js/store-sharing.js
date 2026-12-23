(function (root) {
  "use strict";
  function toast(message, type, notify) {
    if (typeof notify === "function") notify(message, type || "success");
    else if (typeof root.showToast === "function") root.showToast(message, type || "success");
  }
  function manualField(button, url) {
    const host = button.parentElement || button.parentNode;
    if (!host) return;
    let input = host.querySelector("[data-store-share-manual]");
    if (!input) {
      input = document.createElement("input");
      input.type = "url";
      input.readOnly = true;
      input.dir = "ltr";
      input.setAttribute("data-store-share-manual", "1");
      input.setAttribute("aria-label", "رابط المتجر للنسخ اليدوي");
      input.className = "w-full min-w-0 mt-2 px-3 py-2 rounded-xl border border-[#E8DACA] bg-white text-xs";
      host.appendChild(input);
    }
    input.value = url;
    input.focus();
    input.select();
  }
  async function copy(url, button, notify) {
    try {
      if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === "function") {
        await root.navigator.clipboard.writeText(url);
        toast("تم نسخ رابط المتجر", "success", notify);
        return true;
      }
    } catch (e) {}
    manualField(button, url);
    return false;
  }
  async function share(url, name, button, notify) {
    const safeUrl = String(url || "");
    if (!/^https:\/\/www\.sudanesetouch\.com\/s\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(safeUrl)) return;
    const title = String(name || "متجر سودانيز تاتش");
    const payload = { title: title, text: title, url: safeUrl };
    if (root.navigator && typeof root.navigator.share === "function") {
      try {
        await root.navigator.share(payload);
        return true;
      } catch (error) {
        if (error && error.name === "AbortError") return false;
      }
    }
    return copy(safeUrl, button, notify);
  }
  root.StoreShare = { share: share };
})(window);
