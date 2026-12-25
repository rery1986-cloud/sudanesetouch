(function () {
  "use strict";
  const LIB_URL = "https://cdn.jsdelivr.net/npm/libphonenumber-js@1.11.20/bundle/libphonenumber-js.min.js";
  let phoneLibPromise;
  const digits = value => String(value || "").replace(/[٠-٩۰-۹]/g, ch => {
    const arabic = "٠١٢٣٤٥٦٧٨٩";
    const persian = "۰۱۲۳۴۵۶۷۸۹";
    const a = arabic.indexOf(ch);
    return String(a >= 0 ? a : persian.indexOf(ch));
  });
  function ensurePhoneLib() {
    if (window.libphonenumber?.parsePhoneNumberFromString) return Promise.resolve(window.libphonenumber);
    if (!phoneLibPromise) phoneLibPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = LIB_URL;
      script.async = true;
      script.onload = () => window.libphonenumber?.parsePhoneNumberFromString ? resolve(window.libphonenumber) : reject(new Error("phone library unavailable"));
      script.onerror = () => reject(new Error("phone library unavailable"));
      document.head.appendChild(script);
    });
    return phoneLibPromise;
  }
  async function parseMobile(value) {
    const lib = await ensurePhoneLib();
    let raw = digits(value).trim().replace(/[\s().-]/g, "");
    if (raw.startsWith("00")) raw = "+" + raw.slice(2);
    const parsed = lib.parsePhoneNumberFromString(raw, { extract: false });
    if (!parsed || !parsed.isValid() || !/^\+[1-9][0-9]{7,14}$/.test(parsed.number)) return null;
    const type = parsed.getType && parsed.getType();
    if (type === "FIXED_LINE") return null;
    return parsed.number;
  }
  function fieldError(field, message) {
    if (!field) return;
    field.classList.add("st-contact-invalid");
    field.setAttribute("aria-invalid", "true");
    const id = field.dataset.stErrorId || ("st-contact-error-" + Math.random().toString(36).slice(2));
    field.dataset.stErrorId = id;
    let error = document.getElementById(id);
    if (!error) {
      error = document.createElement("p");
      error.id = id;
      error.className = "st-contact-error";
      error.setAttribute("role", "alert");
      if (field.type === "checkbox" && field.closest("label")) field.closest("label").insertAdjacentElement("afterend", error);
      else field.insertAdjacentElement("afterend", error);
    }
    error.textContent = message;
    const ids = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).filter(x => x !== id);
    ids.push(id);
    field.setAttribute("aria-describedby", ids.join(" "));
  }
  function clearError(field) {
    if (!field) return;
    field.classList.remove("st-contact-invalid");
    field.removeAttribute("aria-invalid");
    const id = field.dataset.stErrorId;
    if (id) document.getElementById(id)?.remove();
    const ids = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(x => x && x !== id);
    if (ids.length) field.setAttribute("aria-describedby", ids.join(" "));
    else field.removeAttribute("aria-describedby");
  }
  function wrapField(field, labelText) {
    if (!field || field.dataset.stContactPrepared) return;
    field.dataset.stContactPrepared = "1";
    if (labelText) {
      if (!field.id) field.id = "st-contact-field-" + Math.random().toString(36).slice(2);
      const label = document.createElement("label");
      label.className = "st-contact-label";
      label.textContent = labelText;
      label.htmlFor = field.id;
      if (field.name === "country" || field.name === "city") {
        const group = document.createElement("div");
        group.className = "st-contact-field";
        field.parentNode.insertBefore(group, field);
        group.append(label, field);
      } else {
        field.insertAdjacentElement("beforebegin", label);
      }
    }
  }
  function countryName(select) {
    const option = select?.selectedOptions?.[0];
    return option ? option.textContent.replace(/^[^\p{L}\p{N}]+/u, "").trim() : "";
  }
  function prepareRegisterForm(form) {
    if (!form || form.dataset.stContactReady) return;
    form.dataset.stContactReady = "1";
    const role = form.querySelector('[name="role"]');
    const fullName = form.querySelector('[name="full_name"]');
    const email = form.querySelector('[name="email"]');
    const phone = form.querySelector('[name="phone"]');
    const country = form.querySelector('[name="country"]');
    const citySelect = form.querySelector("#regCitySelect");
    const password = form.querySelector('[name="password"]');
    const confirm = form.querySelector('[name="confirm_password"]');
    const terms = form.querySelector('[name="accept_terms"]');
    const merchantTerms = form.querySelector('[name="accept_merchant_terms"]');
    if (!role || !phone || !country || !citySelect) return;

    country.required = true;
    if (!country.querySelector('option[value=""]')) country.insertAdjacentHTML("afterbegin", '<option value="">اختر الدولة</option>');
    country.value = "";
    country.setAttribute("aria-label", "الدولة");

    // Preserve the original visual classes before hiding the legacy select.
    // The old select receives hidden only after its classes have been captured.
    const cityVisualClass = Array.from(citySelect.classList).filter(name => name !== "hidden").join(" ");
    citySelect.removeAttribute("name");
    citySelect.required = false;
    citySelect.classList.add("hidden");
    citySelect.setAttribute("aria-hidden", "true");
    citySelect.tabIndex = -1;

    const cityInput = document.createElement("input");
    cityInput.id = "regCityInput";
    cityInput.name = "city";
    cityInput.type = "text";
    cityInput.required = true;
    cityInput.autocomplete = "address-level2";
    cityInput.placeholder = "اكتب اسم المدينة";
    cityInput.setAttribute("aria-label", "المدينة");
    cityInput.setAttribute("list", "regCitySuggestions");
    cityInput.className = cityVisualClass;
    cityInput.classList.remove("hidden");
    cityInput.removeAttribute("hidden");
    cityInput.removeAttribute("aria-hidden");
    cityInput.tabIndex = 0;
    citySelect.insertAdjacentElement("beforebegin", cityInput);
    const datalist = document.createElement("datalist");
    datalist.id = "regCitySuggestions";
    cityInput.insertAdjacentElement("afterend", datalist);

    const countryCode = document.createElement("input");
    countryCode.type = "hidden";
    countryCode.name = "country_code";
    const countryNameInput = document.createElement("input");
    countryNameInput.type = "hidden";
    countryNameInput.name = "country_name";
    form.append(countryCode, countryNameInput);

    const privacyNote = document.createElement("p");
    privacyNote.className = "st-contact-note";
    privacyNote.textContent = "رقم الجوال خاص، تستخدمه الإدارة للتواصل معك عند الحاجة";
    phone.insertAdjacentElement("afterend", privacyNote);
    phone.type = "tel";
    phone.inputMode = "tel";
    phone.autocomplete = "tel";
    phone.dir = "ltr";
    phone.placeholder = "رقم الجوال بصيغة دولية (+...)";
    phone.setAttribute("aria-label", "رقم الجوال");

    wrapField(role, "نوع الحساب");
    wrapField(fullName, "الاسم الكامل");
    wrapField(email, "البريد الإلكتروني");
    wrapField(phone, "رقم الجوال");
    wrapField(country, "الدولة");
    wrapField(cityInput, "المدينة");
    wrapField(password, "كلمة المرور");
    wrapField(confirm, "تأكيد كلمة المرور");

    function syncCityList() {
      datalist.innerHTML = "";
      Array.from(citySelect.querySelectorAll("option")).forEach(option => {
        const value = (option.value || "").trim();
        if (!value || value === "كل المدن") return;
        const item = document.createElement("option");
        item.value = value;
        datalist.appendChild(item);
      });
    }
    const cityObserver = new MutationObserver(syncCityList);
    cityObserver.observe(citySelect, { childList: true, subtree: true });
    syncCityList();

    country.addEventListener("change", () => {
      cityInput.value = "";
      countryCode.value = country.value;
      countryNameInput.value = countryName(country);
      clearError(country);
      clearError(cityInput);
      syncCityList();
    });
    cityInput.addEventListener("input", () => clearError(cityInput));
    cityInput.addEventListener("change", () => clearError(cityInput));
    [role, fullName, email, phone, password, confirm, terms, merchantTerms].forEach(field => {
      if (!field) return;
      field.addEventListener(field.type === "checkbox" || field.tagName === "SELECT" ? "change" : "input", () => clearError(field));
    });
    form.dataset.stContactFields = "1";
  }
  function visibleRequiredFields(form) {
    return Array.from(form.querySelectorAll("[required]")).filter(field => {
      if (field.disabled) return false;
      return !field.closest(".hidden,[hidden]");
    });
  }
  function messageFor(field) {
    const name = field.name;
    if (name === "role") return "اختر نوع الحساب";
    if (name === "full_name") return "اكتب اسمك الكامل";
    if (name === "email") return "أدخل بريدك الإلكتروني";
    if (name === "phone") return "أدخل رقم جوالك بصيغة دولية صحيحة";
    if (name === "country") return "اختر الدولة";
    if (name === "city") return "اكتب اسم المدينة";
    if (name === "password") return "أدخل كلمة المرور";
    if (name === "confirm_password") return "أكّد كلمة المرور";
    if (name === "accept_terms") return "يجب الموافقة على الشروط لإكمال التسجيل";
    if (name === "accept_merchant_terms") return "يجب الموافقة على اتفاقية الحساب";
    return "هذا الحقل مطلوب";
  }
  async function validateForm(form, options = {}) {
    const invalid = [];
    const required = visibleRequiredFields(form);
    for (const field of required) {
      const value = field.type === "checkbox" ? field.checked : String(field.value || "").trim();
      let message = "";
      if (field.type === "checkbox" && !field.checked) message = messageFor(field);
      else if (!value) message = messageFor(field);
      else if (field.name === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) message = "أدخل بريداً إلكترونياً صحيحاً";
      else if (field.name === "password" && value.length < 6) message = "كلمة المرور يجب ألا تقل عن 6 أحرف";
      else if (field.name === "confirm_password" && value !== String(form.querySelector('[name="password"]')?.value || "")) message = "كلمتا المرور غير متطابقتين";
      else if (field.name === "city" && value.toLowerCase() === "كل المدن") message = "اكتب اسم المدينة، وليس خيار كل المدن";
      if (message) {
        fieldError(field, message);
        invalid.push(field);
      } else clearError(field);
    }
    const phone = form.querySelector('[name="phone"]');
    if (phone && phone.value.trim()) {
      try {
        const normalized = await parseMobile(phone.value);
        if (!normalized) {
          fieldError(phone, "أدخل رقم جوال دولياً صحيحاً يتضمن رمز الدولة");
          if (!invalid.includes(phone)) invalid.push(phone);
        } else {
          phone.value = normalized;
          clearError(phone);
        }
      } catch (_) {
        fieldError(phone, "تعذر التحقق من رقم الجوال الآن. تحقق من اتصالك ثم حاول مجدداً");
        if (!invalid.includes(phone)) invalid.push(phone);
      }
    }
    const country = form.querySelector('[name="country"]');
    const code = form.querySelector('[name="country_code"]');
    const name = form.querySelector('[name="country_name"]');
    if (country && country.value) {
      if (code) code.value = country.value;
      if (name) name.value = countryName(country);
    }
    if (invalid.length) {
      const first = invalid.sort((a, b) => {
        const p = a.compareDocumentPosition(b);
        return p & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
      })[0];
      first.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(() => {
        first.focus({ preventScroll: true });
        first.scrollIntoView({ block: "center", behavior: "smooth" });
      }, 180);
      return false;
    }
    return true;
  }
  function installRegistrationHooks() {
    if (!document.body) return;
    const observer = new MutationObserver(() => {
      const form = document.getElementById("regForm");
      if (form) prepareRegisterForm(form);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.dispatchEvent(new Event("st-registration-observer-ready"));
    document.addEventListener("submit", event => {
      const form = event.target;
      if (!form || form.id !== "regForm" || form.dataset.stContactResubmit === "1") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      validateForm(form).then(valid => {
        if (!valid) return;
        form.dataset.stContactResubmit = "1";
        form.requestSubmit();
        form.dataset.stContactResubmit = "";
      }).catch(() => {
        const phone = form.querySelector('[name="phone"]');
        if (phone) fieldError(phone, "تعذر التحقق من رقم الجوال الآن. حاول مجدداً");
      });
    }, true);
  }
  function renderGoogleCompletion({ countries, appUser, allowRoleSelection, openModal, closeModal, supabaseClient, onComplete }) {
    if (document.getElementById("stGoogleCompletion")) return;
    const roleButtons = allowRoleSelection ? `
      <div class="st-google-role-group" role="group" aria-label="نوع الحساب" aria-describedby="stGoogleRoleError">
        <p class="st-contact-label">نوع الحساب</p>
        <div class="grid grid-cols-3 gap-2">
          <button type="button" data-st-role="client" aria-pressed="false" class="px-2 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold text-sm">عميل</button>
          <button type="button" data-st-role="provider" aria-pressed="false" class="px-2 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold text-sm">مقدم خدمة</button>
          <button type="button" data-st-role="merchant" aria-pressed="false" class="px-2 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] font-bold text-sm">تاجر</button>
        </div>
        <p id="stGoogleRoleError" class="st-contact-error" role="alert" hidden>اختر نوع الحساب</p>
      </div>` : `<p class="text-sm font-bold text-[#4A332A]">نوع الحساب: ${appUser.account_type === "service_provider" || appUser.role === "provider" ? "مقدم خدمة" : appUser.account_type === "merchant" || appUser.role === "merchant" ? "تاجر" : "عميل"}</p>`;
    const countryOptions = (countries || []).map(country => `<option value="${country.code}">${country.flag || ""} ${country.name}</option>`).join("");
    const html = `
      <div class="space-y-3" id="stGoogleCompletion">
        <h2 class="text-xl font-extrabold text-[#4A332A] mb-1">أكمل بيانات حسابك</h2>
        <p class="text-sm text-[#735447]">يلزم حفظ رقم الجوال والدولة والمدينة قبل دخول لوحة الحساب.</p>
        ${roleButtons}
        <form id="stGoogleCompletionForm" class="space-y-3" novalidate>
          <div><label class="st-contact-label" for="stGooglePhone">رقم الجوال</label><input id="stGooglePhone" name="phone" type="tel" inputmode="tel" autocomplete="tel" dir="ltr" required placeholder="رقم الجوال بصيغة دولية (+...)" class="w-full px-3 py-2.5 rounded-xl bg-white border text-sm" /><p class="st-contact-note">رقم الجوال خاص، تستخدمه الإدارة للتواصل معك عند الحاجة</p></div>
          <div><label class="st-contact-label" for="stGoogleCountry">الدولة</label><select id="stGoogleCountry" name="country" required class="w-full px-3 py-2.5 rounded-xl bg-white border text-sm"><option value="">اختر الدولة</option>${countryOptions}</select></div>
          <div><label class="st-contact-label" for="stGoogleCity">المدينة</label><input id="stGoogleCity" name="city" required autocomplete="address-level2" list="stGoogleCityOptions" placeholder="اكتب اسم المدينة" class="w-full px-3 py-2.5 rounded-xl bg-white border text-sm" /><datalist id="stGoogleCityOptions"></datalist></div>
          <p id="stGoogleSaveError" class="st-contact-error" role="alert" hidden></p>
          <button type="submit" class="btn-primary w-full py-2.5 rounded-xl font-bold text-sm">حفظ البيانات وإكمال التسجيل</button>
        </form>
        <div class="flex gap-2">
          <button type="button" id="stGoogleSupport" class="flex-1 py-2 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-sm font-bold">التواصل مع الدعم</button>
          <button type="button" id="stGoogleSignOut" class="flex-1 py-2 rounded-xl border border-[#C89D54] text-[#4A332A] text-sm font-bold">تسجيل الخروج</button>
        </div>
      </div>`;
    openModal(html);
    const form = document.getElementById("stGoogleCompletionForm");
    const phone = form.querySelector('[name="phone"]');
    const country = form.querySelector('[name="country"]');
    const city = form.querySelector('[name="city"]');
    const roleError = document.getElementById("stGoogleRoleError");
    const saveError = document.getElementById("stGoogleSaveError");
    let selectedRole = allowRoleSelection ? "" : (appUser.role === "provider" ? "provider" : appUser.role === "merchant" ? "merchant" : "client");
    document.querySelectorAll("[data-st-role]").forEach(button => {
      button.onclick = () => {
        selectedRole = button.dataset.stRole;
        document.querySelectorAll("[data-st-role]").forEach(other => {
          other.setAttribute("aria-pressed", other === button ? "true" : "false");
          other.classList.toggle("btn-primary", other === button);
        });
        if (roleError) roleError.hidden = true;
      };
    });
    const cityList = document.getElementById("stGoogleCityOptions");
    const updateCities = () => {
      cityList.innerHTML = "";
      const selected = (countries || []).find(item => item.code === country.value);
      const cities = selected ? (selected.cities || []).concat(...Object.values(selected.regions || {})) : [];
      Array.from(new Set(cities)).forEach(value => {
        const option = document.createElement("option"); option.value = value; cityList.appendChild(option);
      });
      city.value = "";
      clearError(country); clearError(city);
    };
    country.addEventListener("change", updateCities);
    [phone, country, city].forEach(field => field.addEventListener(field.tagName === "SELECT" ? "change" : "input", () => { clearError(field); if (saveError) saveError.hidden = true; }));
    document.getElementById("stGoogleSupport").onclick = () => {
      closeModal();
      document.querySelector('[data-action="support"]')?.click();
    };
    document.getElementById("stGoogleSignOut").onclick = async () => {
      const result = await supabaseClient.auth.signOut();
      if (result.error) {
        saveError.hidden = false; saveError.textContent = "تعذر تسجيل الخروج. حاول مجدداً.";
      } else closeModal();
    };
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const valid = await validateForm(form);
      if (allowRoleSelection && !selectedRole) {
        roleError.hidden = false;
        const group = document.querySelector(".st-google-role-group");
        group?.setAttribute("aria-invalid", "true");
        group?.scrollIntoView({ block: "center", behavior: "smooth" });
        group?.querySelector("button")?.focus({ preventScroll: true });
        return;
      }
      if (!valid) return;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      saveError.hidden = true;
      const selectedCountry = countries.find(item => item.code === country.value);
      let serverSaved = false;
      try {
        const result = await supabaseClient.rpc("complete_my_registration", {
          p_phone: phone.value,
          p_country_code: country.value,
          p_country_name: selectedCountry?.name || "",
          p_city: city.value.trim(),
          p_account_type: allowRoleSelection ? selectedRole : null
        });
        if (result.error) throw result.error;
        serverSaved = true;
        const { data: userResult, error: userError } = await supabaseClient.auth.getUser();
        if (userError || !userResult?.user) throw userError || new Error("تعذر تحميل الحساب بعد الحفظ");
        await onComplete(userResult.user);
      } catch (error) {
        saveError.hidden = false;
        const message = String(error?.message || "");
        saveError.textContent = serverSaved
          ? "تم حفظ بياناتك على الخادم، لكن تعذر فتح لوحة الحساب. حدّث الصفحة للمتابعة."
          : /invalid international mobile/i.test(message) ? "رقم الجوال غير صحيح، أدخل رقماً دولياً صالحاً."
          : /country is required/i.test(message) ? "اختر الدولة."
          : /city is required/i.test(message) ? "اكتب اسم المدينة."
          : "تعذر حفظ البيانات على الخادم. راجع الحقول وحاول مجدداً.";
        button.disabled = false;
      }
    });
  }
  window.SudanesetouchRegistration = {
    openGoogleCompletion: renderGoogleCompletion,
    normalizeArabicDigits: digits,
    parseMobile
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", installRegistrationHooks);
  else installRegistrationHooks();
})();