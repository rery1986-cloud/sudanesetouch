(function () {
  "use strict";
  function businessPhone(profile) {
    return String(profile && profile.contact_phone || "").trim();
  }
  function payloadFromForm(form) {
    const data = new FormData(form);
    return { contact_phone: String(data.get("contact_phone") || "").trim() };
  }
  window.SudanesetouchProviderContact = Object.freeze({ businessPhone, payloadFromForm });
})();
