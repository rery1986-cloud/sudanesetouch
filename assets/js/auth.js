    // 7. MODALS (AUTH, BOOKING, REVIEW, REPORT, NOTIFICATIONS, CHAT)
    // =========================================================================
    async function startGoogleOAuth() {
      rememberReturnPath();
      try {
        localStorage.setItem("st_google_flow", "1");
        const { error } = await supabaseClient.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin + "/" } });
        if (error) throw error;
      } catch (error) {
        localStorage.removeItem("st_google_flow");
        console.error("Google OAuth start failed:", error);
        showToast("تعذر الدخول بحساب Google، جرّب البريد وكلمة المرور", "error");
      }
    }

    function rememberReturnPath() {
      try {
        const path = window.location.pathname + window.location.search;
        if (path && path !== "/" && path !== "/index.html") localStorage.setItem("st_return_path", path);
      } catch (e) {}
    }

    function returnToSavedPath() {
      let saved = "";
      try { saved = localStorage.getItem("st_return_path") || ""; localStorage.removeItem("st_return_path"); } catch (e) { return false; }
      if (!saved) return false;
      if (saved === window.location.pathname + window.location.search) return false;
      const clean = saved.split("#")[0].split("?")[0];
      if (!routeFromPath(clean)) return false;
      try { history.replaceState(null, "", saved); } catch (e) { return false; }
      applyInitialPathRoute();
      renderMain();
      showToast("عدت إلى نفس الصفحة");
      return true;
    }

    // بوابة الحساب: التسجيل أولاً، والدخول متاح من أسفلها
    function showAuthModal() {
      rememberReturnPath();
      return showRegisterModal();
    }

    function showLoginModal() {
      openModal(`
        <h2 class="text-xl font-extrabold text-[#4A332A] mb-1">تسجيل الدخول إلى سودانيز تاتش</h2>
        <p class="text-[11px] leading-5 text-[#735447] mb-3">إن سجّلت بحساب جوجل فاضغط المتابعة بجوجل. نسيت كلمة المرور؟ اضغط نسيت كلمة المرور وستصلك رسالة على بريدك.</p>
        <button type="button" id="googleLoginBtn" class="w-full py-3 rounded-xl border border-[#C89D54] bg-white text-[#4A332A] font-extrabold text-sm">المتابعة بحساب Google</button>
<div class="flex items-center gap-2 my-3 text-[11px] text-[#735447]"><span class="h-px bg-[#E8DACA] flex-1"></span><span>أو بالبريد</span><span class="h-px bg-[#E8DACA] flex-1"></span></div>
        <form id="loginForm" class="space-y-3">
          <input name="email" type="text" inputmode="email" autocomplete="email" dir="ltr" required placeholder="البريد الإلكتروني" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <input name="password" type="password" autocomplete="current-password" required placeholder="كلمة المرور" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <button type="submit" class="btn-primary w-full py-3 rounded-xl font-extrabold text-sm">دخول</button>
          <button type="button" id="adminForgotPasswordBtn" class="hidden w-full text-xs font-bold text-[#A96B65] hover:underline">نسيت كلمة المرور؟ إرسال رابط إعادة التعيين</button>
          <button type="button" id="publicForgotPasswordBtn" class="w-full text-xs font-bold text-[#A96B65] hover:underline">نسيت كلمة المرور؟</button>
          <button type="button" id="publicResendConfirmationBtn" class="hidden w-full text-xs font-bold text-[#735447] hover:underline">إعادة إرسال رسالة تأكيد البريد الإلكتروني</button>
          <button type="button" id="adminResendConfirmationBtn" class="hidden w-full text-xs font-bold text-[#735447] hover:underline">إعادة إرسال رسالة تأكيد البريد الإلكتروني</button>
          <a id="adminCredentialsLink" href="admin-credentials.html" target="_blank" rel="noopener noreferrer" class="hidden block w-full rounded-xl border border-[#C89D54]/60 bg-[#EFE0C3]/60 px-3 py-2.5 text-center text-xs font-extrabold text-[#4A332A] hover:bg-[#EFE0C3]">تهيئة حساب الإدارة بالبريد</a>
        </form>
        <button type="button" id="loginToRegisterBtn" class="mt-4 w-full py-2.5 rounded-xl border border-[#6D1A36] bg-white text-sm font-extrabold text-[#6D1A36]">ليس لديك حساب؟ إنشاء حساب</button>
      `);
      const emailInput = document.querySelector('#loginForm input[name="email"]');
      const syncAuthControls = () => {
        const isAdmin = readEmail(emailInput ? emailInput.value : "") === ADMIN_EMAIL;
        document.getElementById("adminForgotPasswordBtn").classList.toggle("hidden", !isAdmin);
        document.getElementById("adminResendConfirmationBtn").classList.toggle("hidden", !isAdmin);
        document.getElementById("adminCredentialsLink").classList.toggle("hidden", !isAdmin);
        document.getElementById("publicForgotPasswordBtn").classList.toggle("hidden", isAdmin);
        document.getElementById("googleLoginBtn").classList.toggle("hidden", isAdmin);
        if (isAdmin) document.getElementById("publicResendConfirmationBtn").classList.add("hidden");
      };
      bindEmailInput(emailInput);
      emailInput?.addEventListener("input", syncAuthControls);
      emailInput?.addEventListener("blur", syncAuthControls);
      syncAuthControls();
      document.getElementById("loginToRegisterBtn").onclick = () => { closeModal(); showRegisterModal(); };
      document.getElementById("googleLoginBtn").onclick = () => startGoogleOAuth();
      document.getElementById("publicForgotPasswordBtn").onclick = async () => {
        if (!supabaseClient) return showToast("خدمة إعادة تعيين كلمة المرور غير متاحة حالياً", "error");
        const email = readEmail(emailInput ? emailInput.value : "");
        if (!email) return showToast("تأكد من صيغة البريد الإلكتروني", "error");
        const button = document.getElementById("publicForgotPasswordBtn");
        button.disabled = true;
        try {
          const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: getAuthRedirectURL() });
          if (error) return showToast(`تعذر إرسال رابط الاستعادة: ${error.message}`, "error");
          showToast("إذا كان البريد مسجلاً لدينا فستصلك رسالة إعادة التعيين. تحققي من البريد وغير المرغوب فيه.");
        } catch (error) {
          console.error("Password reset request failed:", error);
          showToast(error.message || "تعذر الاتصال بخدمة إرسال رابط الاستعادة.", "error");
        } finally { button.disabled = false; }
      };
      const resendConfirmation = async (button, isAdmin = false) => {
        const email = isAdmin ? ADMIN_EMAIL : readEmail(emailInput ? emailInput.value : "");
        if (!email) return showToast("تأكد من صيغة البريد الإلكتروني", "error");
        if (!supabaseClient) return showToast("خدمة تأكيد البريد غير متاحة حالياً", "error");
        button.disabled = true;
        let remaining = 60;
        const label = "إعادة إرسال رسالة تأكيد البريد الإلكتروني";
        const timer = setInterval(() => {
          remaining -= 1;
          button.textContent = remaining > 0 ? `${label} (${remaining})` : label;
          if (remaining <= 0) { clearInterval(timer); button.disabled = false; }
        }, 1000);
        try {
          const { error } = await supabaseClient.auth.resend({ type: "signup", email, options: { emailRedirectTo: getAuthRedirectURL() } });
          if (error) return showToast(`تعذر إعادة إرسال رسالة التأكيد: ${error.message}`, "error");
          showToast("تمت محاولة إعادة إرسال رسالة التأكيد. تحققي من بريدك.");
        } catch (error) {
          console.error("Confirmation resend failed:", error);
          showToast(error.message || "تعذر الاتصال بخدمة تأكيد البريد.", "error");
        }
      };
      document.getElementById("publicResendConfirmationBtn").onclick = e => resendConfirmation(e.currentTarget);
      document.getElementById("adminResendConfirmationBtn").onclick = e => resendConfirmation(e.currentTarget, true);
      document.getElementById("adminForgotPasswordBtn").onclick = async () => {
        if (!supabaseClient) return showToast("خدمة إعادة تعيين كلمة المرور غير متاحة حالياً", "error");
        const button = document.getElementById("adminForgotPasswordBtn");
        button.disabled = true;
        try {
          const { error } = await supabaseClient.auth.resetPasswordForEmail(ADMIN_EMAIL, { redirectTo: getAuthRedirectURL() });
          if (error) return showToast(`تعذر إرسال رابط الاستعادة: ${error.message}. تحققي من السماح بعنوان العودة في إعدادات Supabase Auth.`, "error");
          showToast("إذا كان الحساب موجوداً ومفعلاً، فسيصل رابط الاستعادة إلى البريد المسجل.");
        } catch (error) {
          console.error("Administrator password reset request failed:", error);
          showToast(error.message || "تعذر الاتصال بخدمة إرسال رابط الاستعادة.", "error");
        } finally { button.disabled = false; }
      };
      document.getElementById("loginForm").onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const email = readEmail(fd.get("email"));
        const pwd = String(fd.get("password") || "");
        if (!email) return showToast("تأكد من صيغة البريد الإلكتروني", "error");
        if (email === ADMIN_EMAIL) {
          if (!supabaseClient) return showToast("خدمة تسجيل الدخول غير متاحة حالياً", "error");
          const { error } = await supabaseClient.auth.signInWithPassword({ email: ADMIN_EMAIL, password: pwd });
          if (error) {
            console.error("Admin password sign-in failed:", error.message);
            return showToast(/email not confirmed/i.test(error.message || "") ? "بريدك غير مؤكد بعد. افتح رسالة التأكيد في بريدك" : "تعذر تسجيل الدخول. تحققي من كلمة المرور وتأكيد البريد؛ ويمكنك إعادة إرسال التأكيد أو طلب رابط استعادة.", "error");
          }
          return;
        }
        const publicResult = await signInPublicUser(email, pwd);
        if (!publicResult.error) {
          closeModal();
          await routePublicUser(publicResult.data);
          returnToSavedPath();
          return;
        }
        if (publicResult.code === "email_not_confirmed") {
          showToast("بريدك غير مؤكد بعد. افتح رسالة التأكيد في بريدك", "error");
          document.getElementById("publicResendConfirmationBtn").classList.remove("hidden");
        } else if (publicResult.code === "profile_missing") {
          openModal(`<div class="text-center space-y-4"><p class="text-sm font-bold text-[#4A332A]">تم تسجيل دخولك لكن ملفك غير مكتمل. تواصل مع الدعم</p><button type="button" id="missingProfileSupportBtn" class="px-4 py-2.5 rounded-xl bg-[#4A332A] text-white font-bold text-sm">التواصل مع الدعم</button></div>`);
          document.getElementById("missingProfileSupportBtn").onclick = () => { closeModal(); document.querySelector('[data-action="support"]')?.click(); };
        } else if (publicResult.code === "mfa_cancelled") showToast(publicResult.error.message, "error");
        else if (publicResult.error?.message === "هذا الحساب معطل من الإدارة") showToast("هذا الحساب معطل من الإدارة", "error");
        else showToast("بيانات الدخول غير صحيحة", "error");
      };
      document.querySelectorAll(".demo-login-btn").forEach(btn => {
        btn.onclick = () => {
          const u = db.users.find(x => x.email === btn.dataset.demoEmail);
          if (!u || u.role === "admin") return showToast("حسابات الإدارة تتطلب التحقق من البريد", "error");
          db.currentUserId = u.id;
          saveDB();
          closeModal();
          navigate("dashboard");
          showToast(`تم تسجيل الدخول بالحساب التجريبي: ${u.full_name}`);
        };
      });
    }

    function showRegisterModal(presetRole = "") {
      openModal(`
        <h2 class="text-xl font-extrabold text-[#4A332A] mb-1">إنشاء حساب في سودانيز تاتش</h2>
        <div class="mb-3 rounded-xl border border-[#C89D54] bg-[#FBF3E4] px-3 py-2 text-[11px] font-bold text-[#6D1A36] text-center">فترة تجريبية مجانية ٣ أشهر من تاريخ التسجيل — الباقة الماسية والإعلانات المميزة</div>
        <button type="button" id="googleSignupBtn" class="w-full py-3 rounded-xl border border-[#C89D54] bg-white text-[#4A332A] font-extrabold text-sm mb-1">المتابعة بحساب Google</button>
        <div class="flex items-center gap-2 my-3 text-[11px] text-[#735447]"><span class="h-px bg-[#E8DACA] flex-1"></span><span>أو بالبريد</span><span class="h-px bg-[#E8DACA] flex-1"></span></div>
        <form id="regForm" novalidate class="space-y-3">
          <select name="role" id="regRoleSelect" required class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm font-bold">
            <option value="" disabled selected>اختر نوع الحساب</option>
            <option value="client">حساب عميل  </option>
            <option value="provider">حساب لتقديم الخدمات</option>
            <option value="merchant">حساب تاجر أو صاحب بازار</option>
          </select>
          <input name="full_name" required placeholder="الاسم الكامل" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <input name="email" type="text" inputmode="email" autocomplete="email" dir="ltr" required placeholder="البريد الإلكتروني" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <input name="phone" required placeholder="رقم الجوال (محفوظ بسرية ولا يظهر للعامة)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <div class="grid grid-cols-2 gap-2">
            <select id="regCountrySelect" name="country" required class="w-full px-3 py-2.5 rounded-xl bg-white border text-sm font-semibold">
              ${renderCountryOptions(db.selectedCountry || "SA", false)}
            </select>
            <select id="regCitySelect" name="city" required class="w-full px-3 py-2.5 rounded-xl bg-white border text-sm">
              ${renderCityOptions(db.selectedCountry || "SA", db.selectedCity, false)}
            </select>
          </div>
          <div id="regProviderFields" class="hidden space-y-2">
            <input name="district" list="dlDistricts" autocomplete="off" placeholder="الحي (اختر من القائمة أو اكتبه)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
            <input name="specialty" placeholder="التخصص الرئيسي (مثلاً: الحنة السودانية)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          </div>
          <div id="regMerchantFields" class="hidden space-y-2">
            <input name="store_name" placeholder="اسم المتجر أو البازار (مثال: متجر عبق للبخور والثياب)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          </div>
          <input name="password" type="password" minlength="6" required placeholder="كلمة المرور (6 أحرف فأكثر)" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <input name="confirm_password" type="password" minlength="6" required placeholder="تأكيد كلمة المرور" class="w-full px-4 py-2.5 rounded-xl bg-white border text-sm" />
          <label class="flex items-start gap-2 text-xs leading-6 text-[#4A332A]">
            <input name="accept_terms" type="checkbox" value="1" required class="mt-1 h-4 w-4 accent-[#6D1A36]" />
            <span>أوافق على <button type="button" data-legal-open="terms" class="font-bold underline underline-offset-2">شروط الاستخدام العامة</button>، <button type="button" data-legal-open="privacy" class="font-bold underline underline-offset-2">سياسة الخصوصية وحماية البيانات</button>، <button type="button" data-legal-open="returns" class="font-bold underline underline-offset-2">سياسة الاسترجاع والاسترداد والإلغاء</button>، <button type="button" data-legal-open="aup" class="font-bold underline underline-offset-2">سياسة الاستخدام المقبول والمحتوى</button>، و<button type="button" data-legal-open="complaints" class="font-bold underline underline-offset-2">سياسة الشكاوى والنزاعات</button></span>
          </label>
          <label id="regMerchantConsentWrap" class="hidden items-start gap-2 text-xs leading-6 text-[#4A332A]">
            <input name="accept_merchant_terms" type="checkbox" value="1" class="mt-1 h-4 w-4 accent-[#6D1A36]" />
            <span>أوافق على <button type="button" data-legal-open="merchant" class="font-bold underline underline-offset-2">اتفاقية التجار والتاجرات</button> أو <button type="button" data-legal-open="provider" class="font-bold underline underline-offset-2">اتفاقية مقدمي ومقدمات الخدمات</button> بحسب نوع الحساب</span>
          </label>
                    <button type="submit" class="btn-primary w-full py-3 rounded-xl font-extrabold text-sm">سجل مجاناً</button>
        </form>
        <button type="button" id="registerToLoginBtn" class="mt-4 w-full py-2.5 rounded-xl border border-[#4A332A] bg-white text-sm font-extrabold text-[#4A332A]">لديك حساب؟ تسجيل الدخول</button>
      `);
      bindEmailInput(document.querySelector("#regForm input[name=\"email\"]"));
      window.STSignupValidation?.bind(document.getElementById("regForm"), value => !!readEmail(value));
      document.getElementById("googleSignupBtn").onclick = () => startGoogleOAuth();
      document.getElementById("registerToLoginBtn").onclick = () => { closeModal(); showLoginModal(); };
      document.querySelectorAll("#regForm [data-legal-open]").forEach(button => {
        button.onclick = event => { event.preventDefault(); window.LAMSA_LEGAL?.open(button.dataset.legalOpen); };
      });
      document.getElementById("regCountrySelect").onchange = e => {
        document.getElementById("regCitySelect").innerHTML = renderCityOptions(e.target.value, "", false);
      };
      document.getElementById("regRoleSelect").onchange = e => {
        const isProvider = e.target.value === "provider";
        const isMerchant = e.target.value === "merchant";
        document.getElementById("regProviderFields").classList.toggle("hidden", !isProvider);
        document.getElementById("regMerchantFields").classList.toggle("hidden", !isMerchant);
        const merchantConsent = document.getElementById("regMerchantConsentWrap");
        merchantConsent.classList.toggle("hidden", !isProvider && !isMerchant);
        merchantConsent.classList.toggle("flex", isProvider || isMerchant);
        merchantConsent.querySelector('input[name="accept_merchant_terms"]').required = isProvider || isMerchant;
      };
      { // اختيار نوع الحساب مسبقاً (مثلاً عند القدوم من شاشة الدخول)
        const regRoleSel = document.getElementById("regRoleSelect");
        if (["client", "provider", "merchant"].includes(presetRole)) {
          regRoleSel.value = presetRole;
          regRoleSel.onchange({ target: regRoleSel });
        }
      }
      document.getElementById("regForm").onsubmit = async e => {
        e.preventDefault();
        const form = e.target;
        const fd = new FormData(form);
        const role = String(fd.get("role") || "");
        // خانة إلزامية فاضية أو غير صالحة: علامة حمراء ورسالة جنبها،
        // والتركيز على أول خانة ناقصة، والتسجيل ما يكتمل.
        const regErrors = window.STSignupValidation
          ? window.STSignupValidation.validateForm(form, value => !!readEmail(value))
          : {};
        const firstRegError = window.STSignupValidation?.ORDER.map(name => regErrors[name]).find(Boolean);
        if (firstRegError) return showToast(firstRegError, "error");
        const email = readEmail(fd.get("email"));
        const password = String(fd.get("password") || "");
        if (!email) return showToast("تأكد من صيغة البريد الإلكتروني", "error");
        const referredBy = localStorage.getItem("st_referrer") || null;
        const registrationSource = referredBy ? "referral" : "direct";
        if (!["client", "provider", "merchant"].includes(role)) return showToast("نوع الحساب غير مسموح", "error");
        if (!supabaseClient) return showToast("خدمة التسجيل غير متاحة حالياً", "error");
        if (db.users.some(u => u.email === email && u.is_demo)) return showToast("استخدمي بريداً إلكترونياً مختلفاً عن الحساب التجريبي", "error");
        const submitButton = form.querySelector('button[type="submit"]');
        submitButton.disabled = true;
        try {
          const { data, error } = await supabaseClient.auth.signUp({
            email, password,
            options: {
              emailRedirectTo: getAuthRedirectURL(),
              data: {
                role, full_name: String(fd.get("full_name") || "").trim(),
                phone: String(fd.get("phone") || "").trim(), country: String(fd.get("country") || ""),
                city: String(fd.get("city") || ""), district: String(fd.get("district") || "").trim(),
                specialty: String(fd.get("specialty") || "").trim(), store_name: String(fd.get("store_name") || "").trim(),
                referred_by: referredBy, registration_source: registrationSource,
                terms_version: window.LAMSA_LEGAL?.version || "2026-12-08-v2", terms_accepted: true
              }
            }
          });
          if (error) return showToast(`تعذر إنشاء الحساب: ${error.message}`, "error");
          try { localStorage.removeItem("st_referrer"); } catch (e) {}
          if (data.session && data.user) {
            const appUser = await activateSupabaseUser(data.user);
            if (!appUser) { try { await supabaseClient.auth.signOut(); } catch (e) {} clearLocalSession(); return showToast("تم إنشاء الحساب لكن تعذر تحميل ملفه. طبّقي migration profiles ثم حاولي الدخول.", "error"); }
            if (await rejectInactiveAccount(appUser)) return;
            await claimMerchantStoreOnce(appUser);
            closeModal();
            navigate("dashboard");
            returnToSavedPath();
            showToast(role === "provider" ? "تم تسجيلك! حسابك بانتظار اعتماد الإدارة" : "تم إنشاء حسابك بنجاح");
          } else {
            closeModal();
            showToast("تم إنشاء الحساب. تحقق من بريدك الإلكتروني ثم سجّل الدخول.");
          }
        } catch (error) {
          console.error("Public Supabase sign-up failed:", error);
          showToast("تعذر الاتصال بخدمة التسجيل. حاول مجدداً.", "error");
        } finally {
          submitButton.disabled = false;
        }
      };
    }

