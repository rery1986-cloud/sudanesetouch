(function (root) {
  "use strict";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function toast(message,type,notify) {
    if(typeof notify==="function") notify(message,type||"success");
    else if(typeof root.showToast==="function") root.showToast(message,type||"success");
  }
  function trustedCurrentOrigin() {
    try {
      const u=new URL(root.location.origin);
      return u.protocol==="https:" && !!u.hostname && u.origin===root.location.origin;
    } catch (_) { return false; }
  }
  function validate(url) {
    if(!trustedCurrentOrigin()) return null;
    let u;
    try { u=new URL(String(url||"")); } catch (_) { return null; }
    if(u.origin!==root.location.origin || u.search || u.username || u.password) return null;
    const rich=u.pathname.match(/^\/s\/([0-9a-f-]+)$/i);
    if(rich && UUID.test(rich[1]) && !u.hash) return u.href;
    if(u.pathname==="/" && /^#store=[0-9a-f-]+$/i.test(u.hash) && UUID.test(u.hash.slice(7))) return u.href;
    return null;
  }
  function manualField(button,url) {
    const host=button&&(button.parentElement||button.parentNode); if(!host) return;
    let input=host.querySelector("[data-store-share-manual]");
    if(!input) {
      input=document.createElement("input");input.type="url";input.readOnly=true;input.dir="ltr";
      input.setAttribute("data-store-share-manual","1");input.setAttribute("aria-label","رابط المتجر للنسخ اليدوي");
      input.className="w-full min-w-0 mt-2 px-3 py-2 rounded-xl border border-[#E8DACA] bg-white text-xs";
      host.appendChild(input);
    }
    input.value=url;input.focus();input.select();
  }
  async function copy(url,button,notify) {
    try {
      if(root.navigator&&root.navigator.clipboard&&typeof root.navigator.clipboard.writeText==="function") {
        await root.navigator.clipboard.writeText(url);toast("تم نسخ رابط المتجر","success",notify);return true;
      }
    } catch (_) {}
    manualField(button,url);toast("انسخي الرابط من الحقل الظاهر","success",notify);return false;
  }
  async function share(url,name,button,notify) {
    const safeUrl=validate(url);if(!safeUrl) {toast("رابط المتجر غير صالح","error",notify);return false;}
    const title=String(name||"متجر سودانيز تاتش");
    if(root.navigator&&typeof root.navigator.share==="function") {
      try { await root.navigator.share({title,text:title,url:safeUrl});return true; }
      catch(error) { if(error&&error.name==="AbortError") return false; }
    }
    return copy(safeUrl,button,notify);
  }
  root.StoreShare={share:share,validate:validate};
})(window);
