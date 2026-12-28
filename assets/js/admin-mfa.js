/* سودانيز تاتش — التحقق بخطوتين (TOTP MFA) لحسابات الإدارة والمشرفات فقط.
   سياسة سماح (grace) بلا قفل مفاجئ:
   - لا عامل TOTP موثّق: دعوة تسجيل قابلة للتأجيل، وتتكرر كل تسجيل دخول إداري.
   - عامل موثّق وجلسة aal1: رمز من 6 أرقام إلزامي قبل لوحة الإدارة؛
     الإلغاء = تسجيل خروج وبلا وصول إداري. الإنفاذ يبدأ تلقائياً بعد التسجيل.
   - جلسة aal2: دخول مباشر، مع خيار إلغاء التسجيل من قسم الأمن.
   السرّ ورمز QR يظهران فقط داخل جلسة صاحبة الحساب أثناء التسجيل؛
   لا يُحفظان ولا يُسجَّلان في أي مكان من هذه الوحدة.
   ملاحظة صدق: هذه بوابة عميل (client gate)؛ سياسات RLS الخادمية لا تشترط
   aal2 بعد، فمن يملك جلسة aal1 ويتجاوز الواجهة يصل لما تسمح به RLS حالياً. */
(function (global) {
  "use strict";

  /* ---------- منطق نقي قابل للاختبار ---------- */

  // يقبل مصفوفة عوامل أو كائن listFactors ‏{all, totp, ...}.
  function allFactors(factors) {
    if (Array.isArray(factors)) return factors;
    if (factors && Array.isArray(factors.all)) return factors.all;
    if (factors && Array.isArray(factors.totp)) return factors.totp;
    return [];
  }

  function verifiedTotpFactors(factors) {
    return allFactors(factors).filter(function (f) {
      return f && f.factor_type === "totp" && f.status === "verified";
    });
  }

  function unverifiedTotpFactors(factors) {
    return allFactors(factors).filter(function (f) {
      return f && f.factor_type === "totp" && f.status !== "verified";
    });
  }

  // قرار البوابة: "allow" | "challenge" | "prompt"
  function decideMfaGate(input) {
    var currentLevel = input && input.currentLevel;
    var verified = verifiedTotpFactors(input && input.factors);
    if (verified.length && currentLevel !== "aal2") return "challenge";
    if (!verified.length) return "prompt";
    return "allow";
  }

  // تطبيع الرمز: أرقام عربية مشرقية/فارسية -> لاتينية، وحذف المسافات.
  function normalizeCode(code) {
    return String(code == null ? "" : code)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06f0); })
      .replace(/\s+/g, "");
  }

  // اختيار عامل التحدي: المطلوب إن كان موثّقاً، وإلا الأول الموثّق.
  function selectChallengeFactor(factors, factorId) {
    var verified = verifiedTotpFactors(factors);
    for (var i = 0; i < verified.length; i++) {
      if (verified[i].id === factorId) return verified[i];
    }
    return verified[0] || null;
  }

  function factorLabel(factor, index) {
    var name = factor && factor.friendly_name ? String(factor.friendly_name) : "";
    if (/backup/i.test(name)) return "النسخة الاحتياطية";
    return index === 0 ? "الجهاز الأساسي" : "جهاز إضافي " + (index + 1);
  }

  function isValidTotpCode(code) {
    return /^\d{6}$/.test(normalizeCode(code));
  }

  /* ---------- حالة الصفحة (ذاكرة فقط) ---------- */
  var promptedUsers = {};   // أُجّلت الدعوة في هذه الصفحة؛ تُصفَّر عند تسجيل الخروج
  var cancelledUsers = {};  // أُلغي التحدي؛ لرسالة صادقة عند المستدعي
  var pendingByUser = {};   // منع ازدواج التفعيل المتزامن (SIGNED_IN + استعادة جلسة)

  function resetPrompt(userId) {
    if (userId) delete promptedUsers[userId];
    else promptedUsers = {};
  }
  function consumeCancelled(userId) {
    var was = !!(userId && cancelledUsers[userId]);
    if (userId) delete cancelledUsers[userId];
    return was;
  }

  /* ---------- أدوات واجهة ---------- */
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var RECOVERY_NOTE =
    "فقدتِ جوالك؟ إن أضفتِ نسخة احتياطية على جهاز ثانٍ، اختاريها هنا وأدخلي رمزها. " +
    "وإن لم توجد نسخة احتياطية، فلا يوجد رمز بديل ولا باب خلفي هنا: مالكة المشروع تدخل لوحة Supabase " +
    "وتزيل عامل التحقق من حسابها، ثم تسجّل الدخول بكلمة المرور وتفعّل التحقق من جديد على جهازها الجديد.";

  function codeInputHtml(id) {
    return '<input id="' + id + '" name="mfa_code" type="text" inputmode="numeric" ' +
      'autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="000000" ' +
      'class="w-full px-4 py-3 rounded-xl bg-white border text-center text-xl font-extrabold tracking-[0.4em]" />';
  }

  // يعيد ربط زر إغلاق المودال (✕) بمسار الإلغاء بدل الإغلاق الصامت.
  function bindCloseAsCancel(onCancel) {
    var btn = typeof document !== "undefined" && document.getElementById("closeModalBtn");
    if (btn) btn.onclick = onCancel;
  }

  function verifyCode(client, factorId, code) {
    return client.auth.mfa.challenge({ factorId: factorId }).then(function (ch) {
      if (ch.error) throw ch.error;
      return client.auth.mfa.verify({ factorId: factorId, challengeId: ch.data.id, code: normalizeCode(code) });
    }).then(function (res) {
      if (res.error) throw res.error;
      return res.data;
    });
  }

  /* ---------- شاشات ---------- */

  // تحدي إلزامي: يعد بـ true عند نجاح الرمز، وfalse عند الإلغاء (بعد تسجيل الخروج).
  function showChallenge(deps, factorOrList) {
    var factorList = Array.isArray(factorOrList) ? verifiedTotpFactors(factorOrList) : [factorOrList];
    var factor = factorList[0];
    var client = deps.client;
    return new Promise(function (resolve) {
      var settled = false;
      function finish(ok) { if (!settled) { settled = true; resolve(ok); } }
      function cancel() {
        if (settled) return;
        cancelledUsers[deps.userId] = true;
        deps.closeModal();
        Promise.resolve(client.auth.signOut()).catch(function () {}).then(function () { finish(false); });
      }
      deps.openModal(
        '<div dir="rtl" class="text-right space-y-3">' +
        '<h2 class="text-xl font-extrabold text-[#4A332A]">🔐 التحقق بخطوتين</h2>' +
        '<p class="text-sm text-[#735447]">هذا الحساب محمي بتطبيق تحقق. أدخلي الرمز المكوّن من 6 أرقام ' +
        'من تطبيق التحقق (مثل Google Authenticator) لإكمال دخول الإدارة.</p>' +
        '<form id="mfaChallengeForm" class="space-y-3">' +
        (factorList.length > 1
          ? '<label class="block text-sm font-bold text-[#4A332A]">من أي جهاز ستأخذين الرمز؟</label>' +
            '<select id="mfaChallengeFactor" class="w-full px-4 py-3 rounded-xl bg-white border font-bold">' +
            factorList.map(function (f, i) {
              return '<option value="' + esc(f.id) + '">' + esc(factorLabel(f, i)) + "</option>";
            }).join("") + "</select>"
          : "") +
        codeInputHtml("mfaChallengeCode") +
        '<p id="mfaChallengeError" class="hidden text-sm font-bold text-rose-700"></p>' +
        '<button type="submit" class="btn-primary w-full py-3 rounded-xl font-bold text-sm">تأكيد الرمز</button>' +
        '<button type="button" id="mfaChallengeCancel" class="w-full py-2 text-sm font-bold text-[#A96B65] hover:underline">إلغاء وتسجيل الخروج</button>' +
        "</form>" +
        '<p class="text-[11px] leading-5 text-[#735447]">' + esc(RECOVERY_NOTE) + "</p></div>"
      );
      bindCloseAsCancel(cancel);
      var input = document.getElementById("mfaChallengeCode");
      if (input) input.focus();
      document.getElementById("mfaChallengeCancel").onclick = cancel;
      document.getElementById("mfaChallengeForm").onsubmit = function (e) {
        e.preventDefault();
        var errEl = document.getElementById("mfaChallengeError");
        var submit = e.target.querySelector('button[type="submit"]');
        if (!isValidTotpCode(input.value)) {
          errEl.textContent = "الرمز يجب أن يكون 6 أرقام.";
          errEl.classList.remove("hidden");
          return;
        }
        submit.disabled = true;
        var sel = document.getElementById("mfaChallengeFactor");
        var chosen = selectChallengeFactor(factorList, sel && sel.value) || factor;
        verifyCode(client, chosen.id, input.value).then(function () {
          deps.closeModal();
          deps.showToast("تم التحقق بخطوتين بنجاح 🔐");
          finish(true);
        }).catch(function () {
          // رمز خاطئ/منتهٍ: رفض مع إعادة محاولة، بلا وصول إداري.
          errEl.textContent = "الرمز غير صحيح أو انتهت صلاحيته. انتظري رمزاً جديداً من التطبيق وحاولي مجدداً.";
          errEl.classList.remove("hidden");
          input.value = "";
          input.focus();
          submit.disabled = false;
        });
      };
    });
  }

  // دعوة التسجيل (grace): التأجيل مسموح ويعيد الدعوة في الدخول التالي.
  // يعد بـ true دائماً (وصول مسموح) ما لم يحدث إلغاء صريح من شاشة تحدي.
  function showEnrollmentPrompt(deps, opts) {
    var backup = !!(opts && opts.backup);
    var client = deps.client;
    return new Promise(function (resolve) {
      var settled = false;
      var pendingFactorId = null; // عامل غير موثّق أنشأناه الآن؛ يُنظَّف عند الإلغاء
      function finish() { if (!settled) { settled = true; resolve(true); } }
      function dismiss() {
        promptedUsers[deps.userId] = true;
        var cleanup = pendingFactorId
          ? Promise.resolve(client.auth.mfa.unenroll({ factorId: pendingFactorId })).catch(function () {})
          : Promise.resolve();
        pendingFactorId = null;
        deps.closeModal();
        cleanup.then(finish);
      }

      function showInvite() {
        pendingFactorId = null;
        deps.openModal(
          '<div dir="rtl" class="text-right space-y-3">' +
          '<h2 class="text-xl font-extrabold text-[#4A332A]">' +
          (backup ? "🛡️ أضيفي نسخة احتياطية" : "🛡️ فعّلي التحقق بخطوتين") + "</h2>" +
          '<p class="text-sm leading-6 text-[#735447]">حساب الإدارة يتحكم بالمنصة كلها. التحقق بخطوتين يعني أن ' +
          'الدخول يحتاج كلمة المرور <b>ورمزاً من تطبيق تحقق على جوالك</b>، فلا تكفي كلمة مرور مسرّبة وحدها.</p>' +
          '<p class="text-sm leading-6 text-[#735447]">' +
          (backup
            ? "امسحي الرمز الجديد بتطبيق تحقق على جهاز ثانٍ تملكينه وحدك (جوال آخر أو جهاز لوحي)، " +
              "حتى تدخلي به إن فقدتِ جوالك الأساسي. لا تضعي النسختين على الجهاز نفسه."
            : "قبل البدء تأكدي أنك تستطيعين فتح لوحة Supabase بحسابك، فهي طريق الاستعادة الأخير إن فقدتِ جوالك. " +
              "التفعيل يستغرق دقيقة: امسحي رمز QR بتطبيق تحقق (Google Authenticator أو ما يشبهه) ثم أدخلي الرمز الظاهر فيه. " +
              "بعد التفعيل سيُطلب الرمز في كل دخول إداري، وسنعرض عليك إضافة نسخة احتياطية على جهاز ثانٍ.") +
          "</p>" +
          '<button type="button" id="mfaEnrollStart" class="btn-primary w-full py-3 rounded-xl font-bold text-sm">' +
          (backup ? "أضيفي النسخة الاحتياطية" : "فعّلي التحقق بخطوتين") + "</button>" +
          '<button type="button" id="mfaEnrollLater" class="w-full py-2 text-sm font-bold text-[#A96B65] hover:underline">لاحقاً (سنذكّرك في الدخول التالي)</button>' +
          "</div>"
        );
        bindCloseAsCancel(dismiss);
        document.getElementById("mfaEnrollLater").onclick = dismiss;
        document.getElementById("mfaEnrollStart").onclick = startEnroll;
      }

      function startEnroll() {
        var btn = document.getElementById("mfaEnrollStart");
        if (btn) btn.disabled = true;
        // تنظيف عوامل غير موثّقة متبقية من محاولات سابقة قبل إنشاء عامل جديد.
        client.auth.mfa.listFactors().then(function (res) {
          var stale = res && !res.error ? unverifiedTotpFactors(res.data) : [];
          return Promise.all(stale.map(function (f) {
            return Promise.resolve(client.auth.mfa.unenroll({ factorId: f.id })).catch(function () {});
          }));
        }).then(function () {
          return client.auth.mfa.enroll({
            factorType: "totp",
            friendlyName: backup ? "Sudanese Touch Admin (backup)" : "Sudanese Touch Admin"
          });
        }).then(function (res) {
          if (res.error) throw res.error;
          pendingFactorId = res.data.id;
          showQr(res.data);
        }).catch(function (err) {
          deps.showToast("تعذر بدء تفعيل التحقق بخطوتين: " + (err && err.message ? err.message : "خطأ غير معروف"), "error");
          if (btn) btn.disabled = false;
        });
      }

      function showQr(enrollment) {
        var totp = enrollment.totp || {};
        deps.openModal(
          '<div dir="rtl" class="text-right space-y-3">' +
          '<h2 class="text-xl font-extrabold text-[#4A332A]">امسحي الرمز بتطبيق التحقق</h2>' +
          '<p class="text-sm text-[#735447]">افتحي تطبيق التحقق على جوالك، اختاري إضافة حساب، وامسحي هذا الرمز. ' +
          'لا تشاركيه مع أي أحد.</p>' +
          '<div id="mfaQrBox" class="mx-auto w-52 h-52 bg-white border rounded-2xl flex items-center justify-center overflow-hidden"></div>' +
          '<p class="text-[11px] text-[#735447]">تعذّر المسح؟ أدخلي هذا المفتاح يدوياً في التطبيق (يظهر هنا فقط في جلستك):</p>' +
          '<p dir="ltr" class="text-center text-sm font-extrabold tracking-widest bg-white border rounded-xl px-3 py-2 select-all break-all">' +
          esc(totp.secret || "") + "</p>" +
          '<form id="mfaEnrollForm" class="space-y-3">' +
          '<label class="block text-sm font-bold text-[#4A332A]">أدخلي الرمز الظاهر في التطبيق للتأكيد</label>' +
          codeInputHtml("mfaEnrollCode") +
          '<p id="mfaEnrollError" class="hidden text-sm font-bold text-rose-700"></p>' +
          '<button type="submit" class="btn-primary w-full py-3 rounded-xl font-bold text-sm">تأكيد وتفعيل</button>' +
          '<button type="button" id="mfaEnrollCancel" class="w-full py-2 text-sm font-bold text-[#A96B65] hover:underline">إلغاء التفعيل الآن</button>' +
          "</form></div>"
        );
        bindCloseAsCancel(dismiss);
        var box = document.getElementById("mfaQrBox");
        var qr = String(totp.qr_code || "");
        if (box && qr) {
          if (/^data:image\//.test(qr) || /^https:\/\//.test(qr)) {
            var img = document.createElement("img");
            img.src = qr;
            img.alt = "رمز QR لتفعيل التحقق بخطوتين";
            img.className = "w-full h-full";
            box.appendChild(img);
          } else {
            // SVG قادم من خادم Supabase Auth نفسه ضمن جلسة صاحبة الحساب.
            box.innerHTML = qr;
            var svg = box.querySelector("svg");
            if (svg) { svg.setAttribute("width", "100%"); svg.setAttribute("height", "100%"); }
          }
        }
        var input = document.getElementById("mfaEnrollCode");
        if (input) input.focus();
        document.getElementById("mfaEnrollCancel").onclick = dismiss;
        document.getElementById("mfaEnrollForm").onsubmit = function (e) {
          e.preventDefault();
          var errEl = document.getElementById("mfaEnrollError");
          var submit = e.target.querySelector('button[type="submit"]');
          if (!isValidTotpCode(input.value)) {
            errEl.textContent = "الرمز يجب أن يكون 6 أرقام.";
            errEl.classList.remove("hidden");
            return;
          }
          submit.disabled = true;
          verifyCode(client, enrollment.id, input.value).then(function () {
            pendingFactorId = null; // صار موثّقاً؛ لا تنظيف
            promptedUsers[deps.userId] = true;
            deps.openModal(
              '<div dir="rtl" class="text-right space-y-3">' +
              '<h2 class="text-xl font-extrabold text-[#4A332A]">✅ تم تفعيل التحقق بخطوتين</h2>' +
              '<p class="text-sm leading-6 text-[#735447]">' +
              (backup
                ? "صارت عندك نسخة احتياطية على جهاز ثانٍ. إن فقدتِ جوالك الأساسي اختاري «النسخة الاحتياطية» عند الدخول وأدخلي رمزها."
                : "من الآن سيُطلب رمز تطبيق التحقق في كل دخول إداري، إضافة إلى كلمة المرور. " +
                  "ننصحك الآن بإضافة نسخة احتياطية على جهاز ثانٍ تملكينه وحدك، حتى لا تُقفلي خارج الإدارة إن فقدتِ جوالك.") +
              "</p>" +
              '<p class="text-[11px] leading-5 text-[#735447]">' + esc(RECOVERY_NOTE) + "</p>" +
              (backup ? "" :
                '<button type="button" id="mfaAddBackup" class="btn-primary w-full py-3 rounded-xl font-bold text-sm">أضيفي نسخة احتياطية الآن</button>') +
              '<button type="button" id="mfaEnrollDone" class="w-full py-3 rounded-xl font-bold text-sm border">دخول لوحة الإدارة</button></div>'
            );
            bindCloseAsCancel(function () { deps.closeModal(); finish(); });
            document.getElementById("mfaEnrollDone").onclick = function () { deps.closeModal(); finish(); };
            var addBackupBtn = document.getElementById("mfaAddBackup");
            if (addBackupBtn) addBackupBtn.onclick = function () {
              // عامل ثانٍ مستقل على جهاز آخر؛ جلستنا الآن aal2 بعد التحقق.
              showEnrollmentPrompt(deps, { backup: true }).then(finish);
            };
          }).catch(function () {
            errEl.textContent = "الرمز غير صحيح أو انتهت صلاحيته. تأكدي أن ساعة الجوال مضبوطة تلقائياً وحاولي بالرمز الجديد.";
            errEl.classList.remove("hidden");
            input.value = "";
            input.focus();
            submit.disabled = false;
          });
        };
      }

      showInvite();
    });
  }

  /* ---------- البوابة الرئيسية ---------- */

  // deps: {client, userId, role, openModal, closeModal, showToast}
  // يعد بـ true إذا سُمح بالوصول الإداري، وfalse إذا أُلغي التحدي (تم تسجيل الخروج).
  function ensureAdminMfa(deps) {
    if (!deps || !deps.client || !deps.client.auth || !deps.client.auth.mfa) {
      // مكتبة/وحدة غير متاحة: سماح بلا قفل (grace) مع تحذير، لا حبس للإدارة.
      if (typeof console !== "undefined") console.warn("[MFA] auth.mfa unavailable; allowing (grace).");
      return Promise.resolve(true);
    }
    var key = deps.userId || "staff";
    if (pendingByUser[key]) return pendingByUser[key];
    var promise = runGate(deps).then(function (ok) {
      delete pendingByUser[key];
      return ok;
    }, function () {
      delete pendingByUser[key];
      return true; // أي خطأ غير متوقع: سماح grace بدل قفل الإدارة
    });
    pendingByUser[key] = promise;
    return promise;
  }

  function runGate(deps) {
    var client = deps.client;
    return client.auth.getSession().then(function (sessionRes) {
      var session = sessionRes && sessionRes.data && sessionRes.data.session;
      if (!session || (deps.userId && session.user && session.user.id !== deps.userId)) {
        return false; // لا جلسة حية لهذا الحساب: لا وصول إداري
      }
      return Promise.all([
        client.auth.mfa.getAuthenticatorAssuranceLevel(),
        client.auth.mfa.listFactors()
      ]).then(function (results) {
        var aal = results[0], factors = results[1];
        if ((aal && aal.error) || (factors && factors.error)) {
          if (typeof console !== "undefined") console.warn("[MFA] status check failed; allowing (grace).");
          deps.showToast("تعذر فحص حالة التحقق بخطوتين الآن؛ تابعي بحذر وحاولي مجدداً لاحقاً.", "warn");
          return true;
        }
        var decision = decideMfaGate({
          currentLevel: aal && aal.data && aal.data.currentLevel,
          factors: factors && factors.data
        });
        if (decision === "allow") return true;
        if (decision === "challenge") {
          return showChallenge(deps, verifiedTotpFactors(factors.data));
        }
        // prompt: مرة واحدة في هذه الصفحة؛ تتكرر بعد تسجيل خروج/دخول جديد.
        if (promptedUsers[deps.userId]) return true;
        return showEnrollmentPrompt(deps);
      });
    });
  }

  /* ---------- إدارة/إلغاء من قسم الأمن ---------- */

  // deps مثل ensureAdminMfa. الإلغاء يشترط جلسة aal2 وتأكيداً صريحاً بخطوتين.
  function openManage(deps) {
    var client = deps.client;
    if (!client || !client.auth || !client.auth.mfa) {
      deps.showToast("التحقق بخطوتين غير متاح في هذه الجلسة.", "error");
      return Promise.resolve(false);
    }
    return Promise.all([
      client.auth.mfa.getAuthenticatorAssuranceLevel(),
      client.auth.mfa.listFactors()
    ]).then(function (results) {
      var aal = results[0], factors = results[1];
      if ((aal && aal.error) || (factors && factors.error)) {
        deps.showToast("تعذر قراءة حالة التحقق بخطوتين.", "error");
        return false;
      }
      var verified = verifiedTotpFactors(factors.data);
      var currentLevel = aal && aal.data && aal.data.currentLevel;
      if (!verified.length) return showEnrollmentPrompt(deps);
      if (currentLevel !== "aal2") {
        // إثبات الرمز أولاً، ثم إعادة فتح الإدارة بجلسة aal2.
        return showChallenge(deps, verified).then(function (ok) {
          return ok ? openManage(deps) : false;
        });
      }
      return new Promise(function (resolve) {
        deps.openModal(
          '<div dir="rtl" class="text-right space-y-3">' +
          '<h2 class="text-xl font-extrabold text-[#4A332A]">🔐 التحقق بخطوتين مفعّل</h2>' +
          '<p class="text-sm leading-6 text-[#735447]">هذا الحساب محمي بتطبيق تحقق على ' +
          verified.length + (verified.length === 1 ? " جهاز واحد فقط. " : " أجهزة. ") +
          (verified.length === 1
            ? "ننصحك بإضافة نسخة احتياطية على جهاز ثانٍ تملكينه وحدك، حتى تدخلي إن فقدتِ جوالك. "
            : "عند الدخول يمكنك اختيار أي جهاز منها لأخذ الرمز. ") +
          'إلغاء التفعيل يزيل هذه الحماية كلها ويعيد الدخول بكلمة المرور وحدها.</p>' +
          '<button type="button" id="mfaManageAddBackup" class="btn-primary w-full py-3 rounded-xl font-bold text-sm">أضيفي نسخة احتياطية على جهاز ثانٍ</button>' +
          '<p class="text-[11px] leading-5 text-[#735447]">' + esc(RECOVERY_NOTE) + "</p>" +
          '<button type="button" id="mfaUnenrollBtn" class="w-full py-3 rounded-xl font-bold text-sm bg-rose-700 text-white">إلغاء تفعيل التحقق بخطوتين</button>' +
          '<button type="button" id="mfaManageClose" class="w-full py-2 text-sm font-bold text-[#A96B65] hover:underline">إغلاق</button></div>'
        );
        bindCloseAsCancel(function () { deps.closeModal(); resolve(false); });
        document.getElementById("mfaManageClose").onclick = function () { deps.closeModal(); resolve(false); };
        document.getElementById("mfaManageAddBackup").onclick = function () {
          showEnrollmentPrompt(deps, { backup: true }).then(function () { resolve(true); });
        };
        var btn = document.getElementById("mfaUnenrollBtn");
        var armed = false;
        btn.onclick = function () {
          if (!armed) {
            armed = true;
            btn.textContent = "متأكدة؟ اضغطي مجدداً لإلغاء الحماية نهائياً";
            return;
          }
          btn.disabled = true;
          Promise.all(verified.map(function (f) {
            return client.auth.mfa.unenroll({ factorId: f.id }).then(function (res) {
              if (res.error) throw res.error;
            });
          })).then(function () {
            delete promptedUsers[deps.userId]; // ستعود دعوة التفعيل في الدخول التالي
            deps.closeModal();
            deps.showToast("تم إلغاء التحقق بخطوتين. ستظهر دعوة التفعيل في دخولك الإداري التالي.", "warn");
            resolve(true);
          }).catch(function (err) {
            deps.showToast("تعذر إلغاء التفعيل: " + (err && err.message ? err.message : "خطأ غير معروف"), "error");
            btn.disabled = false;
            armed = false;
            btn.textContent = "إلغاء تفعيل التحقق بخطوتين";
          });
        };
      });
    });
  }

  // مدخل قسم الأمن في مركز الإدارة: يلتقط دوال index.html العامة وقت الاستدعاء.
  function openManageFromGlobals() {
    var client = null, userId = null;
    try { client = supabaseClient; } catch (e) {}
    try {
      var u = typeof currentUser === "function" ? currentUser() : null;
      userId = u && u.auth_user_id;
    } catch (e) {}
    return openManage({
      client: client,
      userId: userId,
      openModal: function (html) { openModal(html); },
      closeModal: function () { closeModal(); },
      showToast: function (msg, type) { showToast(msg, type); }
    });
  }

  var api = {
    decideMfaGate: decideMfaGate,
    verifiedTotpFactors: verifiedTotpFactors,
    selectChallengeFactor: selectChallengeFactor,
    factorLabel: factorLabel,
    unverifiedTotpFactors: unverifiedTotpFactors,
    normalizeCode: normalizeCode,
    isValidTotpCode: isValidTotpCode,
    ensureAdminMfa: ensureAdminMfa,
    openManage: openManage,
    openManageFromGlobals: openManageFromGlobals,
    resetPrompt: resetPrompt,
    consumeCancelled: consumeCancelled,
    RECOVERY_NOTE: RECOVERY_NOTE
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminMfa = api;
})(typeof window !== "undefined" ? window : globalThis);
