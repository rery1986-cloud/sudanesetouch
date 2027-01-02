    function renderAdminDashboard() {
      const me = currentUser();
      const isSuperAdmin = me && me.role === "admin";
      const myPerms = isSuperAdmin ? ["manage_ads", "manage_providers", "manage_reports", "manage_categories"] : (me && me.permissions ? me.permissions : []);
      const hasPerm = (p) => isSuperAdmin || myPerms.includes(p);
      const PERM_LABELS = {
        manage_ads: "إدارة الإعلانات والبازارات",
        manage_providers: "إدارة ومراجعة مقدمي الخدمة",
        manage_merchants: "مراجعة التجار والمتاجر",
        manage_reports: "معالجة البلاغات والنزاعات",
        manage_categories: "إدارة التصنيفات (غير مفعّلة خادمياً بعد)",
        approve_registrations: "اعتماد التسجيلات الجديدة"
      };
      const moderators = db.users.filter(u => u.role === "moderator");

      const clientsCount = db.users.filter(u => u.role === "client").length;
      const providersCount = db.users.filter(u => u.role === "provider").length;
      const completedCount = db.bookings.filter(b => b.status === "completed").length;
      const cancelledCount = db.bookings.filter(b => b.status === "cancelled").length;

      return `
        <section class="max-w-7xl mx-auto px-4 py-8 space-y-6">
          <div class="glass-card p-6 rounded-3xl flex flex-wrap items-center justify-between gap-4">
            <div>
              <div class="flex flex-wrap items-center gap-2 mb-1">
                <h1 class="text-2xl font-extrabold text-[#4A332A]">${isSuperAdmin ? "لوحة تحكم الإدارة" : "لوحة تحكم الأدمن (المشرف)"}</h1>
                <span class="px-3 py-1 rounded-full text-xs font-extrabold ${isSuperAdmin ? "bg-[#6D1A36] text-[#EFE0C3]" : "bg-[#EFE0C3] text-[#4A332A] border border-[#C89D54]"}">
                  ${isSuperAdmin ? "👑 صلاحيات كاملة" : "🛡️ مشرف إقليمية • " + esc(me.country ? getCountryObj(me.country).name : "الدولة غير محددة") + " • " + esc(me.region || getRegionByCity(me.city) || "المنطقة غير محددة") + " • " + esc(me.city || "عام")}
                </span>
              </div>
              <p class="text-xs text-[#735447]">
                ${isSuperAdmin
                  ? "التحكم الكامل بالمنصة، تعيين فريق الأدمنز بصلاحيات محددة، إدارة مقدمي الخدمة، الإعلانات، ونموذج الدخل"
                  : "صلاحياتك الممنوحة من الإدارة: " + (myPerms.map(p => PERM_LABELS[p] || p).join(" • ") || "عرض فقط")}
              </p>
            </div>
          </div>

          ${isSuperAdmin ? '<div class="flex flex-wrap gap-2"><a href="/admin/ads" data-nav="admin_ads" class="nav-btn px-4 py-2 rounded-xl bg-[#6D1A36] text-white text-xs font-extrabold">📢 صفحة الإعلانات</a></div>' : ""}

          ${me && me.role === "moderator" ? renderReferralCard(me) : ""}

          <div id="adminOverviewBox" class="glass-card p-5 rounded-3xl border border-[#C89D54]/50 text-xs text-[#735447]">جاري تحميل لوحة الإحصائيات...</div>

          <!-- Edit My Profile & Password Confirmation (Super Admin & Moderators) -->
          <div class="glass-card p-6 rounded-3xl space-y-4 border border-[#C89D54]/50">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-xl font-extrabold text-[#4A332A]">⚙️ تعديل بياناتي وتأكيد الهوية</h2>
                <p class="text-xs text-[#735447]">${isSuperAdmin ? "عدّلي بياناتك وكلمة مرور الإدارة؛ يلزم تأكيد كلمة المرور الحالية قبل الحفظ. يمكنك استعادتها من شاشة الدخول إذا تعذّر تذكرها." : "عدّلي بياناتك الشخصية وكلمة المرور؛ يلزم إدخال كلمة المرور الحالية لتأكيد هويتك."}</p>
              </div>
              <span class="px-3 py-1 rounded-full bg-[#F3EAE0] text-[#4A332A] text-xs font-bold">📧 ${esc(me.email)}</span>
            </div>
            <div class="flex flex-wrap items-center gap-2"><button type="button" id="myProfToggleBtn" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white text-xs font-bold">${window.__myProfOpen ? "إغلاق" : "✏️ تعديل بياناتي"}</button><span id="myProfSavedLine" class="text-xs font-bold text-green-700">${localStorage.getItem("lamsa_prof_saved_" + me.id) ? "✅ آخر حفظ: " + esc(localStorage.getItem("lamsa_prof_saved_" + me.id)) : ""}</span></div><form id="adminMyProfileForm" class="${window.__myProfOpen ? "" : "hidden "}grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA]">
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">الاسم الكامل</label>
                <input id="myProfName" value="${esc(me.full_name)}" class="w-full px-3 py-2 rounded-xl bg-white border text-xs font-bold" required />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">البريد الإلكتروني</label>
                <input id="myProfEmail" type="text" inputmode="email" autocomplete="email" dir="ltr" value="${esc(me.email)}" class="w-full px-3 py-2 rounded-xl bg-white border text-xs" required />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">رقم الجوال</label>
                <input id="myProfPhone" value="${esc(me.phone_private || "")}" class="w-full px-3 py-2 rounded-xl bg-white border text-xs" placeholder="+9665..." />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">الدولة</label>
                <select id="myProfCountry" class="w-full px-3 py-2 rounded-xl bg-white border text-xs font-semibold">
                  ${renderCountryOptions(me.country || getCountryByCity(me.city || "الرياض"), false)}
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">المدينة الرئيسية</label>
                <select id="myProfCity" class="w-full px-3 py-2 rounded-xl bg-white border text-xs">
                  ${renderCityOptions(me.country || getCountryByCity(me.city || "الرياض"), me.city || "الرياض", false)}
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">الحي</label>
                <input id="myProfDistrict" value="${esc(me.district || "")}" maxlength="60" class="w-full px-3 py-2 rounded-xl bg-white border text-xs" placeholder="مثال: حي البوادي" />
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-[#6D1A36] mb-1">تأكيد كلمة المرور الحالية (إلزامي) *</label>
                <input id="myProfCurrentPwd" type="password" required class="w-full px-3 py-2 rounded-xl bg-white border border-[#C98E88] text-xs" placeholder="أدخل كلمة المرور الحالية للتحقق" />
              </div>
              <div class="sm:col-span-3">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">كلمة المرور الجديدة (اختياري — اتركيها فارغة للإبقاء عليها)</label>
                <input id="myProfNewPwd" type="password" minlength="6" class="w-full px-3 py-2 rounded-xl bg-white border text-xs" placeholder="6 أحرف فأكثر" />
              </div>
              <div class="sm:col-span-3">
                <label class="block text-[11px] font-bold text-[#4A332A] mb-1">تأكيد كلمة المرور الجديدة</label>
                <input id="myProfConfirmPwd" type="password" minlength="6" class="w-full px-3 py-2 rounded-xl bg-white border text-xs" placeholder="أعيدي إدخال كلمة المرور الجديدة" />
              </div>
              <button type="submit" class="sm:col-span-6 btn-primary py-2.5 rounded-xl text-xs font-extrabold">💾 حفظ بياناتي وتحديث الحساب</button>
            </form>
          </div>

          ${isSuperAdmin ? `
          <!-- Super Admin Only: Manage Moderators / Scoped Admins -->
          <div class="glass-card p-6 rounded-3xl space-y-4 border-2 border-[#C89D54]/50">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-xl font-extrabold text-[#4A332A]">🛡️ إدارة فريق الأدمنز / المشرفين (صلاحية حصرية للإدارة)</h2>
                <p class="text-xs text-[#735447]">الإدارة هي الوحيدة التي تملك صلاحية إضافة وحذف الأدمنز بإيميلاتهن وأرقام هواتفهن، أو إرسال رابط دعوة مباشر لهن للانضمام.</p>
              </div>
            </div>

            <form id="adminAddModForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA]">
              <input id="modNameInput" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs font-bold" placeholder="اسم الأدمن / المشرف الكامل" required />
              <input id="modEmailInput" type="text" inputmode="email" autocomplete="email" dir="ltr" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs" placeholder="البريد الإلكتروني (مثال: mod@lamsa.sa)" required />
              <input id="modPhoneInput" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs" placeholder="رقم الجوال (مثال: +9665...)" required />
              <select id="modCountryInput" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs font-semibold">
                ${renderCountryOptions(db.selectedCountry || "SA", false)}
              </select>
              <select id="modCityInput" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs">
                ${renderCityOptions(db.selectedCountry || "SA", db.selectedCity || "الرياض", false)}
              </select>
              <input id="modRegionInput" readonly class="sm:col-span-6 px-3 py-2 rounded-xl bg-[#F3EAE0] border text-xs font-bold" placeholder="المنطقة تُحدد تلقائياً من المدينة" />
              <div class="sm:col-span-6 flex flex-wrap items-center gap-3 pt-1">
                <span class="text-xs font-bold text-[#4A332A]">الصلاحيات الممنوحة:</span>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="manage_ads" checked class="accent-[#6D1A36]" /> إدارة الإعلانات والبازارات</label>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="manage_providers" checked class="accent-[#6D1A36]" /> مراجعة وتعديل مقدمي الخدمة</label>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="manage_reports" checked class="accent-[#6D1A36]" /> معالجة البلاغات</label>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="manage_merchants" class="accent-[#6D1A36]" /> مراجعة التجار والمتاجر</label>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="approve_registrations" class="accent-[#6D1A36]" /> اعتماد التسجيلات الجديدة</label>
                <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" name="mod_perm" value="manage_categories" class="accent-[#6D1A36]" /> إدارة التصنيفات (غير مفعّلة خادمياً بعد)</label>
                <span class="text-[11px] text-[#735447]">ملاحظة: صلاحيتا التجار واعتماد التسجيلات تعملان عبر دعوة البريد؛ منحهما عبر الرابط المفتوح يحتاج تطبيق migration قائمة الصلاحيات على الخادم أولاً.</span>
              </div>
              <button type="submit" class="sm:col-span-6 btn-primary py-2.5 rounded-xl text-xs font-extrabold">+ إضافة أدمن وتوليد رابط دعوة مباشر</button>
            </form>

            <div class="p-4 rounded-2xl bg-white border border-[#E8DACA] space-y-2">
              <div class="text-xs font-extrabold text-[#4A332A]">🔗 رابط دعوة مفتوح (بدون بريد أو بيانات): يستخدم لمرة واحدة وصالح 7 أيام</div>
              <p class="text-[11px] text-[#735447]">اختر الصلاحيات في الأعلى، ثم اضغط الزر وأرسل الرابط عبر واتساب. صاحب الرابط تُدخل اسمها وبريدها وجوالها وكلمة مرورها بنفسها.</p>
              <label class="inline-flex items-center gap-1.5 text-xs cursor-pointer"><input type="checkbox" id="modOpenScope" class="accent-[#6D1A36]" /> تقييدها بالدولة والمنطقة المختارتين أعلاه</label>
              <button type="button" id="createOpenInviteBtn" class="block w-full btn-primary py-2.5 rounded-xl text-xs font-extrabold">🔗 توليد رابط دعوة مفتوح</button>
              <div id="adminOpenInvBox" class="text-[11px] text-[#735447]"></div>
            </div>

            ${appState.lastModInvite ? `
              <div class="p-4 rounded-2xl bg-[#EFE0C3]/60 border border-[#C89D54] space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-xs font-extrabold text-[#4A332A]">🔗 رابط دعوة الانضمام للأدمن (${esc(appState.lastModInvite.name)}) جاهز للإرسال:</span>
                  <button type="button" id="copyLastInviteBtn" class="px-3 py-1 rounded-xl bg-[#4A332A] text-white text-xs font-bold">نسخ الرابط</button>
                </div>
                <input id="lastInviteUrlInput" readonly value="${esc(appState.lastModInvite.url)}" class="w-full px-3 py-1.5 rounded-xl bg-white border text-[11px] font-mono text-[#4A332A]" />
              </div>
            ` : ""}

            <div class="space-y-2.5">
              ${moderators.length ? moderators.map(m => {
                const tok = m.invite_token || ("inv_" + m.id);
                const invUrl = getInviteUrl(tok);
                return `
                <div class="p-3.5 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] flex flex-wrap items-center justify-between gap-3">
                  <div class="space-y-1">
                    <div class="font-bold text-sm text-[#4A332A]">${esc(m.full_name)} <span class="text-xs font-normal text-[#735447]">(${getCountryObj(m.country || getCountryByCity(m.city)).flag} ${esc(m.city || "عام")} • ${esc(m.region || getRegionByCity(m.city) || "عام")})</span></div>
                    <div class="text-xs text-[#735447]">📧 ${esc(m.email)}${m.phone_private ? ` • 📱 ${esc(m.phone_private)}` : ""} • الحالة: <strong class="${m.is_active ? 'text-emerald-700' : 'text-rose-700'}">${m.is_active ? "نشطة" : "معطلة"}</strong></div>
                    <div data-mod-work="${esc(m.id)}" class="text-[11px] text-[#735447]">جاري تحميل العدّاد...</div>
                    <div class="flex flex-wrap gap-1">
                      ${(m.permissions || []).map(p => `<span class="px-2 py-0.5 rounded-full bg-white border border-[#E8DACA] text-[10px] font-bold text-[#4A332A]">${PERM_LABELS[p] || p}</span>`).join("")}
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    ${m.phone_private ? (() => { const mw = moderatorWelcomePayload(m.phone_private, m.full_name, moderatorLink(m.id)); return '<a data-mod-wa="' + esc(mw.href) + '" data-mod-name="' + esc(m.full_name) + '" data-mod-link="' + esc(moderatorLink(m.id)) + '" data-mod-long="' + (mw.isLong ? '1' : '0') + '" href="' + esc(mw.href) + '" target="_blank" rel="noopener" class="px-2.5 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold">واتساب</a><a href="tel:' + esc(m.phone_private) + '" class="px-2.5 py-1 rounded-xl bg-[#4A332A] text-white text-xs font-bold">اتصال</a><button type="button" data-mod-copy="' + esc(m.full_name) + '" data-mod-link="' + esc(moderatorLink(m.id)) + '" class="mod-copy-wa-btn px-2.5 py-1 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">نسخ النص</button>'; })() : ""}
                    <button data-copy-invite="${esc(invUrl)}" class="copy-invite-btn px-2.5 py-1 rounded-xl bg-[#EFE0C3] text-[#4A332A] border border-[#C89D54]/50 text-xs font-bold">🔗 نسخ رابط الدعوة</button>
                    <button data-open-invite="${esc(tok)}" class="open-invite-btn px-2.5 py-1 rounded-xl bg-white border border-[#E8DACA] text-[#4A332A] text-xs font-bold">✉️ فتح الدعوة</button>
                    <button data-toggle-user="${m.id}" class="toggle-user-btn px-3 py-1 rounded-xl bg-stone-700 text-white text-xs font-bold">${m.is_active ? "تعطيل" : "تفعيل"}</button>
                    <button data-del-mod="${m.id}" class="del-mod-btn px-3 py-1 rounded-xl bg-rose-600 text-white text-xs font-bold">حذف</button>
                  </div>
                </div>
              `;
              }).join("") : `<p class="text-xs text-[#735447]">لا توجد أدمنز مضافات حالياً.</p>`}
            </div>
          </div>
          ` : ""}

          ${isSuperAdmin ? "" : '<div id="disputesStaffBox" class="glass-card p-6 rounded-3xl text-xs">جاري التحميل...</div>'}
          ${isSuperAdmin ? "" : '<div id="staffChatBox" class="glass-card p-6 rounded-3xl text-xs">جاري التحميل...</div>'}
          <!-- Commercial Revenue, Demand Analytics & Disputes -->
          ${!isSuperAdmin ? "" : (() => {
            const isTrial = db.trialConfig && db.trialConfig.is_active;
            const completedBks = realBookingsOnly().filter(b => b.status === "completed");
            const totalGMV = completedBks.reduce((s, b) => s + (b.total_price_sar || 0), 0);
            const totalCommission = isTrial ? 0 : completedBks.reduce((s, b) => {
              const pr = db.providerProfiles.find(x => x.id === b.provider_id);
              const pl = SUBSCRIPTION_PLANS[pr ? pr.subscription_tier : "free"] || SUBSCRIPTION_PLANS.free;
              return s + Math.round((b.total_price_sar || 0) * pl.commission);
            }, 0);
            const openDisputes = (db.disputes || []).filter(d => d.status === "open");
            return `
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div class="glass-card p-6 rounded-3xl space-y-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="text-lg font-bold text-[#4A332A]">💰 إيرادات العمولات والفترة التجريبية</h2>
                    <button id="toggleTrialBtn" class="px-3 py-1 rounded-xl text-xs font-bold ${isTrial ? "bg-emerald-600 text-white" : "bg-stone-200 text-[#4A332A]"}">
                      ${isTrial ? "🎁 الفترة التجريبية (3 أشهر مجاناً) مفعّلة ✓" : "تفعيل الفترة التجريبية (3 أشهر)"}
                    </button>
                  </div>
                  <div class="grid grid-cols-3 gap-3 text-center text-xs">
                    <div class="p-3 rounded-2xl bg-[#FBF7F2]"><div class="text-lg font-extrabold">${totalGMV}</div><div>قيمة المكتمل (ر.س)</div></div>
                    <div class="p-3 rounded-2xl bg-emerald-50"><div class="text-lg font-extrabold text-emerald-700">${totalCommission}</div><div>عمولة المنصة</div></div>
                    <div class="p-3 rounded-2xl bg-[#EFE0C3]"><div class="text-lg font-extrabold">${db.providerProfiles.filter(x=>x.is_promoted).length}</div><div>إعلانات مميزة نشطة</div></div>
                  </div>
                  <div class="text-xs space-y-1.5 pt-2">
                    <div class="font-bold text-[#4A332A]">الأحياء والخدمات الأعلى طلباً:</div>${renderDemandBars(realBookingsOnly())}
                  </div>
                </div>

                <div class="glass-card p-6 rounded-3xl space-y-3">
                  <h2 class="text-lg font-bold text-[#4A332A]">⚖️ إدارة الشكاوى والنزاعات (${openDisputes.length} مفتوح)</h2>
                  <div class="space-y-2 max-h-52 overflow-y-auto">
                    ${(db.disputes || []).map(d => `
                      <div data-legacy-dispute="${d.id}" class="legacy-dsp p-3 rounded-2xl bg-[#FBF7F2] border text-xs space-y-1.5 cursor-pointer">
                        <div class="flex items-center justify-between">
                          <span class="font-bold">حجز #${d.booking_id} • ${d.category}</span>
                          <span class="px-2 py-0.5 rounded-full font-bold ${d.status === "resolved" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}">${d.status === "resolved" ? "تم الحل" : "مفتوح"}</span>
                        </div>
                        <p class="text-[#735447]">${d.details}</p>
                        ${d.status === "open" ? `<div class="text-[10px] text-[#B3746E]">اضغط لعرض التفاصيل ثم التسوية</div>` : `<div class="text-emerald-700 font-bold">التسوية: ${d.resolution}</div>`}
                      </div>
                    `).join("") || `<p class="text-xs text-[#735447]">لا توجد نزاعات حالياً.</p>`}
                  </div>
                </div>
              </div>
            `;
          })()}

          ${hasPerm("manage_providers") ? `
          <!-- Provider Approvals, Name/Photo Editor & Account Control -->
          <div class="glass-card p-6 rounded-3xl space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-xl font-bold">إدارة مقدمي الخدمة (إضافة، تعديل الأسماء والصور، اعتماد، وحذف)</h2>
                <p class="text-xs text-[#735447]">يمكنك استبدال أي صورة ذكاء اصطناعي بصورة حقيقية من جهازك، تعديل الاسم والتخصص، إضافة مقدم خدمة جديدة، أو حذفها.</p>
              </div>
            </div>

            <!-- Add New Provider Form -->
            <form id="adminAddProviderForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-[#FBF7F2] p-4 rounded-2xl border border-[#E8DACA]">
              <input id="admNewProvName" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs font-bold" placeholder="اسم مقدم الخدمة أو الصالون" required />
              <input id="admNewProvSpec" class="sm:col-span-2 px-3 py-2 rounded-xl bg-white border text-xs" placeholder="التخصص (مثال: حناء، دلكة، مكياج)" required />
              <select id="admNewProvCountry" class="sm:col-span-1 px-2 py-2 rounded-xl bg-white border text-xs font-semibold">
                ${renderCountryOptions(db.selectedCountry || "SA", false)}
              </select>
              <select id="admNewProvCity" class="sm:col-span-1 px-2 py-2 rounded-xl bg-white border text-xs">
                ${renderCityOptions(db.selectedCountry || "SA", db.selectedCity || "الرياض", false)}
              </select>
              <input id="admNewProvBio" class="sm:col-span-4 px-3 py-2 rounded-xl bg-white border text-xs" placeholder="نبذة مختصرة عن خدماتها وخبرتها..." />
              <select id="admNewProvAudience" required class="sm:col-span-2 px-2 py-2 rounded-xl bg-white border text-xs font-bold">
                <option value="">جمهور الخدمة (إلزامي)</option>
                <option value="women">خدمات نسائية — قسم النساء فقط</option>
                <option value="men">خدمات رجالية</option>
                <option value="all">خدمات عامة — للجميع</option>
              </select>
              <p class="sm:col-span-6 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">⚠️ قسم قديم: الإضافة هنا مسودة في لوحة الإدارة فقط — لا تظهر للزوار ولا تُنشئ حساباً خادمياً. إنشاء مقدمة حقيقية يكون بتسجيلها حساباً ثم اعتمادها من تبويب مقدمي الخدمة.</p>
              <div class="sm:col-span-3 flex flex-col gap-1">
                <label class="text-[11px] font-bold text-[#4A332A]">رفع صورة من الجهاز:</label>
                <input id="admNewProvFile" type="file" accept="image/*" class="text-[11px] file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-[#EFE0C3] file:text-[#4A332A] file:font-bold" />
              </div>
              <div class="sm:col-span-3 flex flex-col gap-1">
                <label class="text-[11px] font-bold text-[#4A332A]">أو رابط صورة (اختياري):</label>
                <input id="admNewProvUrl" class="px-3 py-2 rounded-xl bg-white border text-xs" placeholder="https://..." />
              </div>
              <button type="submit" class="sm:col-span-6 btn-primary py-2 rounded-xl text-xs font-extrabold">+ حفظ مسودة محلية لمقدم خدمة</button>
            </form>

            <div id="adminNotifBox" class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 text-xs text-[#735447]">جاري تحميل إشعارات التسجيل...</div>
            <div id="adminPlatformReviewsBox" class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs text-[#735447]">جاري تحميل تقييمات المنصة...</div>
            <div id="adminMerchantsBox" class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs text-[#735447]">جاري تحميل التجار...</div>
            <div id="adminPendingAdsBox" class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] text-xs text-[#735447]">جاري تحميل الإعلانات المعلقة...</div>
            <div class="space-y-3">
              ${db.providerProfiles.map(p => {
                const u = db.users.find(x => x.id === p.user_id);
                const thumb = p.avatar_url || p.profile_image_url || "data:image/jpeg;base64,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";
                return `
                  <div class="p-4 rounded-2xl bg-[#FBF7F2] border border-[#E8DACA] space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <div class="flex items-center gap-3 min-w-0">
                        <img src="${esc(thumb)}" alt="${esc(p.display_name)}" class="w-14 h-14 rounded-2xl object-cover border border-[#C89D54]/50 bg-white shrink-0" />
                        <div class="min-w-0">
                          <div class="font-bold text-sm text-[#4A332A]">${esc(p.display_name)} <span class="text-xs font-normal text-[#735447]">(${esc(p.city)})</span></div>
                          ${p.approval_status === "approved" && p.subscription_paused !== true && p.supabase_id ? '<button type="button" data-copy-provider-link="'+esc(p.supabase_id)+'" class="mt-1 px-2 py-1 rounded-lg bg-[#6D1A36] text-white text-[11px] font-bold">نسخ رابط الملف</button>' : '<span class="mt-1 inline-block text-[11px] text-[#735447]">غير متاح بعد</span>'}
                          <div class="text-xs text-[#735447]">${esc(p.specialty_title || '')} ${u ? `• ${esc(u.email)}` : ""}</div>
                          <div class="text-[11px] text-[#735447]">الحالة: <strong>${p.approval_status}</strong> • الحساب: <strong ${!u && p.auth_user_id ? 'data-prov-auth="' + esc(p.auth_user_id) + '"' : ""}>${u ? (u.is_active ? "نشط" : "معطل") : (p.auth_user_id ? "..." : "غير مربوط")}</strong></div>
                        </div>
                      </div>
                      <div class="flex flex-wrap gap-1.5">
                        <button data-edit-prov-toggle="${p.id}" class="edit-prov-toggle-btn px-3 py-1 rounded-xl bg-[#C89D54] text-white text-xs font-bold">✏️ تعديل الاسم والصورة</button>
                        <button data-adm-prov="${p.id}" data-adm-st="approved" class="adm-prov-btn px-3 py-1 rounded-xl bg-emerald-600 text-white text-xs font-bold">اعتماد</button>
                        <button data-adm-prov="${p.id}" data-adm-st="rejected" class="adm-prov-btn px-3 py-1 rounded-xl bg-amber-600 text-white text-xs font-bold">رفض</button>
                        ${u ? `<button data-toggle-user="${u.id}" class="toggle-user-btn px-3 py-1 rounded-xl bg-stone-700 text-white text-xs font-bold">${u.is_active ? "تعطيل" : "تفعيل"}</button>` : ""}
                        <button data-del-prov="${p.id}" class="del-prov-btn px-3 py-1 rounded-xl bg-rose-600 text-white text-xs font-bold">حذف</button>
                      </div>
                    </div>

                    <!-- Inline Edit Provider Panel -->
                    <form id="editProvForm-${p.id}" data-edit-prov-form="${p.id}" class="edit-prov-form hidden grid grid-cols-1 sm:grid-cols-6 gap-2 bg-white p-3 rounded-2xl border border-[#E8DACA]">
                      <input name="display_name" value="${esc(p.display_name)}" class="sm:col-span-2 px-3 py-1.5 rounded-xl bg-[#FBF7F2] border text-xs font-bold" placeholder="الاسم" required />
                      <input name="specialty_title" value="${esc(p.specialty_title || '')}" class="sm:col-span-2 px-3 py-1.5 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="التخصص" />
                      <input name="city" value="${esc(p.city || '')}" class="sm:col-span-2 px-3 py-1.5 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="المدينة" />
                      <input name="bio" value="${esc(p.bio || '')}" class="sm:col-span-6 px-3 py-1.5 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="النبذة التعريفية" />
                      <div class="sm:col-span-3 flex flex-col gap-1">
                        <label class="text-[11px] font-bold text-[#4A332A]">تغيير الصورة من الجهاز:</label>
                        <input name="image_file" type="file" accept="image/*" class="text-[11px] file:mr-2 file:py-1 file:px-2 file:rounded-lg file:border-0 file:bg-[#EFE0C3] file:text-[#4A332A] file:font-bold" />
                      </div>
                      <div class="sm:col-span-3 flex flex-col gap-1">
                        <label class="text-[11px] font-bold text-[#4A332A]">أو رابط صورة جديد:</label>
                        <input name="image_url" value="${esc((p.avatar_url || p.profile_image_url) && !(p.avatar_url || p.profile_image_url).startsWith('data:') ? (p.avatar_url || p.profile_image_url) : '')}" class="px-3 py-1.5 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="اتركيه فارغاً للاحتفاظ بالصورة الحالية" />
                      </div>
                      <div class="sm:col-span-6 flex justify-end gap-2">
                        <button type="button" data-edit-prov-toggle="${p.id}" class="edit-prov-toggle-btn px-3 py-1.5 rounded-xl bg-stone-200 text-stone-800 text-xs font-bold">إلغاء</button>
                        <button type="submit" class="btn-primary px-4 py-1.5 rounded-xl text-xs font-bold">حفظ التعديلات</button>
                      </div>
                    </form>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          ` : ""}

          <!-- Categories + Reports + Offers -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6" style="${isSuperAdmin ? "" : "display:none"}">
            <div class="glass-card p-6 rounded-3xl space-y-4">
              <h2 class="text-lg font-bold">إدارة التصنيفات والخدمات</h2>
              <form id="adminAddCatForm" class="flex gap-2">
                <input name="name_ar" class="flex-1 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="اسم التصنيف الجديد" required />
                <input name="icon" value="✨" class="w-14 px-2 py-2 rounded-xl bg-[#FBF7F2] border text-center text-sm" />
                <button type="submit" class="btn-primary px-4 py-2 rounded-xl text-xs font-bold">إضافة</button>
              </form>
              <div class="space-y-2 max-h-60 overflow-y-auto">
                ${db.categories.map(c => `
                  <div class="flex items-center justify-between p-2.5 rounded-xl bg-[#FBF7F2] text-sm">
                    <span>${c.icon} ${c.name_ar}</span>
                    <button data-toggle-cat="${c.id}" class="toggle-cat-btn text-xs font-bold ${c.is_active ? "text-emerald-700" : "text-rose-700"}">${c.is_active ? "مفعّل" : "معطل"}</button>
                  </div>
                `).join("")}
              </div>
            </div>

            <div class="glass-card p-6 rounded-3xl space-y-4">
              <h2 class="text-lg font-bold">البلاغات والتقييمات المخالفة</h2>
              <div class="space-y-2 max-h-72 overflow-y-auto">
                ${db.reports.map(r => `
                  <div class="p-3 rounded-xl bg-[#FBF7F2] border text-xs space-y-2">
                    <div class="flex justify-between font-bold">
                      <span>بلاغ على (${r.target_type} #${r.target_id})</span>
                      <span>${r.status === "open" ? "مفتوح" : "تمت المعالجة"}</span>
                    </div>
                    <p>${r.reason}</p>
                    ${r.status === "open" ? `
                      <div class="flex gap-2">
                        <button data-resolve-rep="${r.id}" class="resolve-rep-btn px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">معالجة وإغلاق</button>
                      </div>
                    ` : ""}
                  </div>
                `).join("")}
              </div>
            </div>
          </div>

          <!-- Promotions & Monetization -->
          <div class="glass-card p-6 rounded-3xl space-y-4" style="${isSuperAdmin ? "" : "display:none"}">
            <h2 class="text-lg font-bold">إدارة العروض والإعلانات ونموذج الدخل</h2>
            <div class="overflow-x-auto">
              <table class="w-full text-xs text-right border-collapse mb-3">
                <thead>
                  <tr class="border-b border-[#E8DACA] text-[#735447]">
                    <th class="py-2 font-bold">مصدر الدخل</th>
                    <th class="py-2 font-bold">طريقة العمل</th>
                    <th class="py-2 font-bold">التحكم الإداري</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[#F3EAE0]">
                  <tr>
                    <td class="py-2 font-bold">عمولة الحجوزات</td>
                    <td>نسبة من كل حجز مكتمل</td>
                    <td class="flex items-center gap-2 py-2">
                      <input id="admCommInput" type="number" min="0" max="50" value="${db.monetization.commission_rate}" class="w-16 px-2 py-1 rounded-lg bg-[#FBF7F2] border text-xs font-bold" />
                      <span>%</span>
                      <button id="saveCommBtn" class="px-2.5 py-1 rounded-lg btn-primary text-[11px] font-bold">حفظ النسبة</button>
                    </td>
                  </tr>
                  <tr><td class="py-2 font-bold">اشتراك شهري</td><td>باقات اختيارية لمقدمي الخدمة (أساسية / برو 149 ر.س / VIP 299 ر.س)</td><td class="text-[#735447]">بانتظار بوابة الدفع</td></tr>
                  <tr><td class="py-2 font-bold">إعلانات مميزة</td><td>ظهور مقدم الخدمة في النتائج الأولى</td><td class="text-[#735447]">تُدار من قائمة مقدمي الخدمة</td></tr>
                  <tr><td class="py-2 font-bold">باقات الترويج</td><td>إبراز أعمالها في الصفحة الرئيسية</td><td class="text-[#735447]">مفعّلة ضمن أحدث الأعمال المنشورة</td></tr>
                </tbody>
              </table>
            </div>
            
            <div class="bg-[#FBF7F2] rounded-2xl p-4 border border-[#E8DACA] space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 class="font-extrabold text-[#4A332A] text-sm">إدارة الشريط الإعلاني العلوي</h4>
                  <p class="text-xs text-[#735447]">تحكمي في نص الشريط الإعلاني ولونه وظهوره أعلى المنصة.</p>
                </div>
                <label class="inline-flex items-center gap-2 text-xs font-bold text-[#4A332A] cursor-pointer">
                  <input id="admBarEnabled" type="checkbox" ${ (db.announcementBar?.enabled !== false) ? "checked" : "" } class="accent-[#C89D54] w-4 h-4" />
                  تفعيل الشريط الإعلاني
                </label>
              </div>
              <form id="adminAnnouncementForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <input id="admBarBadge" value="${esc(db.announcementBar?.badge || 'عروض الموسم ✨')}" class="sm:col-span-1 px-3 py-2 rounded-xl bg-white border text-xs font-bold" placeholder="الشارة" required />
                <input id="admBarText" value="${esc(db.announcementBar?.text || '')}" class="sm:col-span-3 px-3 py-2 rounded-xl bg-white border text-xs" placeholder="نص الشريط الإعلاني المتحرك..." required />
                <select id="admBarTheme" class="sm:col-span-1 px-3 py-2 rounded-xl bg-white border text-xs font-semibold">
                  <option value="gold" ${db.announcementBar?.theme === 'gold' ? 'selected' : ''}>ذهبي فاخر</option>
                  <option value="plum" ${db.announcementBar?.theme === 'plum' ? 'selected' : ''}>عنابي دافئ</option>
                  <option value="rose" ${db.announcementBar?.theme === 'rose' ? 'selected' : ''}>وردي ناعم</option>
                </select>
                <button type="submit" class="sm:col-span-1 btn-gold py-2 px-3 rounded-xl text-xs font-bold">تحديث الشريط</button>
              </form>
            </div>

            <!-- Visual Ad Strip Management (Products, Providers, Bazaars, Any Ad with Images) -->
            <div class="bg-[#FBF7F2] rounded-2xl p-4 border border-[#E8DACA] space-y-4">
              <div>
                <h4 class="font-extrabold text-[#4A332A] text-sm">📢 إدارة الشريط الإعلاني البصري بالصور (منتجات، مقدمي خدمة، بازارات، أي إعلان)</h4>
                <p class="text-xs text-[#735447]">أضف إعلانات واضحة بالصور تظهر مباشرة في الشريط الإعلاني للمنصة، مع إمكانية رفع صورة من جهازك أو وضع رابط صورة.</p>
              </div>
              <form id="adminAddVisualAdForm" class="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-white p-3.5 rounded-2xl border border-[#E8DACA]">
                <select id="visAdType" class="sm:col-span-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs font-bold">
                  <option value="product">🛍️ منتج</option>
                  <option value="provider">👑 مقدم خدمة</option>
                  <option value="bazaar">🎪 بازار / فعالية</option>
                  <option value="general">✨ عرض / إعلان عام</option>
                </select>
                <input id="visAdTitle" class="sm:col-span-4 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs font-bold" placeholder="عنوان الإعلان (مثال: بازار جدة النسائي / زيت الكركار الأصلي)" required />
                <input id="visAdSubtitle" class="sm:col-span-6 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="التفاصيل (السعر، الموقع، الموعد، أو وصف مختصر)" required />
                <div class="sm:col-span-3 flex flex-col gap-1">
                  <label class="text-[11px] font-bold text-[#4A332A]">رفع صورة من الجهاز:</label>
                  <input id="visAdFile" type="file" accept="image/*" class="text-[11px] file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-[#EFE0C3] file:text-[#4A332A] file:font-bold" />
                </div>
                <div class="sm:col-span-3 flex flex-col gap-1">
                  <label class="text-[11px] font-bold text-[#4A332A]">أو رابط صورة (اختياري):</label>
                  <input id="visAdImageUrl" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="https://... أو اتركيه فارغاً إذا رفعتِ صورة" />
                </div>
                <input id="visAdCta" value="التفاصيل ←" class="sm:col-span-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs font-bold" placeholder="نص الزر" />
                <select id="visAdTargetType" class="sm:col-span-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs font-semibold">
                  <option value="explore">الانتقال إلى صفحة الاستكشاف</option>
                  <option value="provider">الانتقال إلى ملف مقدم خدمة</option>
                  <option value="url">فتح رابط خارجي</option>
                  <option value="none">عرض تفاصيل الإعلان فقط</option>
                </select>
                <input id="visAdTargetVal" class="sm:col-span-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-xs" placeholder="رقم المزودة أو الرابط (عند الحاجة)" />
                <button type="submit" class="sm:col-span-6 btn-primary py-2.5 rounded-xl text-xs font-extrabold">+ نشر الإعلان في الشريط الإعلاني</button>
              </form>

              <div class="space-y-2 max-h-64 overflow-y-auto">
                ${getVisualAds().map(ad => {
                  const meta = AD_TYPE_META[ad.ad_type] || AD_TYPE_META.general;
                  return `
                    <div class="p-3 rounded-2xl bg-white border border-[#E8DACA] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div class="flex items-center gap-3 min-w-0 flex-1">
                        ${ad.image_url ? `<img src="${esc(ad.image_url)}" class="w-12 h-12 rounded-xl object-cover border shrink-0" />` : `<div class="w-12 h-12 rounded-xl bg-[#EFE0C3] flex items-center justify-center text-lg shrink-0">✨</div>`}
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badgeCls}">${meta.label}</span>
                            <span class="font-extrabold text-[#4A332A] truncate">${esc(ad.title)}</span>
                          </div>
                          <div class="text-[11px] text-[#735447] truncate">${esc(ad.subtitle)}</div>
                        </div>
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        ${canEditAd(ad, me) ? `<button data-edit-ad-modal="${ad.id}" class="px-2.5 py-1 rounded-lg bg-[#C89D54] text-white font-bold">✏️ تعديل الصورة والتفاصيل</button>` : `<span class="px-2 py-1 rounded-lg bg-stone-100 text-stone-500 text-[10px] font-bold">عرض فقط (تعديل التاجر/الإدارة)</span>`}
                        <button data-toggle-vis-ad="${ad.id}" class="toggle-vis-ad-btn px-2.5 py-1 rounded-lg font-bold ${ad.is_active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'}">${ad.is_active !== false ? 'نشط ✓' : 'مخفي'}</button>
                        <button data-del-vis-ad="${ad.id}" class="del-vis-ad-btn px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold">حذف</button>
                      </div>
                      <form id="editVisAdForm-${ad.id}" data-edit-vis-ad-form="${ad.id}" class="edit-vis-ad-form hidden w-full grid grid-cols-1 sm:grid-cols-6 gap-2 bg-[#FBF7F2] p-3 rounded-xl border border-[#E8DACA] mt-1">
                        <select name="ad_type" class="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border text-xs font-bold">
                          <option value="product" ${ad.ad_type === 'product' ? 'selected' : ''}>🛍️ منتج</option>
                          <option value="provider" ${ad.ad_type === 'provider' ? 'selected' : ''}>👑 مقدم خدمة</option>
                          <option value="bazaar" ${ad.ad_type === 'bazaar' ? 'selected' : ''}>🎪 بازار / فعالية</option>
                          <option value="general" ${ad.ad_type === 'general' ? 'selected' : ''}>✨ عرض / إعلان عام</option>
                        </select>
                        <input name="title" value="${esc(ad.title)}" class="sm:col-span-4 px-2.5 py-1.5 rounded-lg bg-white border text-xs font-bold" required />
                        <input name="subtitle" value="${esc(ad.subtitle)}" class="sm:col-span-6 px-2.5 py-1.5 rounded-lg bg-white border text-xs" required />
                        <div class="sm:col-span-3 flex flex-col gap-1">
                          <label class="text-[10px] font-bold text-[#4A332A]">تغيير صورة الإعلان من الجهاز:</label>
                          <input name="image_file" type="file" accept="image/*" class="text-[10px]" />
                        </div>
                        <div class="sm:col-span-3 flex flex-col gap-1">
                          <label class="text-[10px] font-bold text-[#4A332A]">أو رابط صورة جديد:</label>
                          <input name="image_url" value="${esc(ad.image_url && !ad.image_url.startsWith('data:') ? ad.image_url : '')}" class="px-2.5 py-1.5 rounded-lg bg-white border text-xs" placeholder="اتركيه فارغاً للاحتفاظ بالصورة الحالية" />
                        </div>
                        <input name="cta_text" value="${esc(ad.cta_text || '')}" class="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border text-xs font-bold" placeholder="نص الزر" />
                        <select name="target_type" class="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border text-xs">
                          <option value="explore" ${ad.target_type === 'explore' ? 'selected' : ''}>صفحة الاستكشاف</option>
                          <option value="provider" ${ad.target_type === 'provider' ? 'selected' : ''}>ملف مقدم خدمة</option>
                          <option value="url" ${ad.target_type === 'url' ? 'selected' : ''}>رابط خارجي</option>
                          <option value="none" ${ad.target_type === 'none' ? 'selected' : ''}>تفاصيل فقط</option>
                        </select>
                        <input name="target_value" value="${esc(ad.target_value || '')}" class="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white border text-xs" placeholder="رقم المزودة أو الرابط" />
                        <div class="sm:col-span-6 flex justify-end gap-2">
                          <button type="button" data-edit-vis-ad-toggle="${ad.id}" class="edit-vis-ad-toggle-btn px-3 py-1 rounded-lg bg-stone-200 text-stone-800 text-xs font-bold">إلغاء</button>
                          <button type="submit" class="btn-primary px-4 py-1 rounded-lg text-xs font-bold">حفظ التعديلات</button>
                        </div>
                      </form>
                      <div class="w-full bg-[#FBF7F2] p-2.5 rounded-xl border border-[#E8DACA] text-[11px] space-y-1.5">
                        <div class="flex items-center justify-between font-bold text-[#4A332A]">
                          <span>🛍️ المنتجات والمشاركات داخل هذا الإعلان (${(ad.items || []).length})</span>
                        </div>
                        <div class="flex flex-wrap gap-1.5">
                          ${(ad.items || []).map(it => `<span class="px-2 py-0.5 rounded-lg bg-white border border-[#E8DACA]">${esc(it.name)} (${it.price_sar} ر.س)</span>`).join("") || `<span class="text-[#735447]">لا توجد منتجات مضافة بعد</span>`}
                        </div>
                        <form data-add-ad-item-form="${ad.id}" class="add-ad-item-form grid grid-cols-1 sm:grid-cols-5 gap-1.5 pt-1">
                          <input name="item_name" class="px-2 py-1 rounded-lg bg-white border text-[11px]" placeholder="اسم المنتج / الخدمة" required />
                          <input name="vendor_name" class="px-2 py-1 rounded-lg bg-white border text-[11px]" placeholder="اسم المشتركة" required />
                          <input name="price_sar" type="number" min="1" class="px-2 py-1 rounded-lg bg-white border text-[11px]" placeholder="السعر (ر.س)" required />
                          <input name="item_file" type="file" accept="image/*" class="text-[10px]" />
                          <button type="submit" class="px-2 py-1 rounded-lg bg-[#6D1A36] text-white font-bold text-[11px]">+ إضافة منتج للإعلان</button>
                        </form>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </div>

            <form id="adminAddPromoForm" class="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input name="title" class="sm:col-span-2 px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="عنوان العرض أو الإعلان" required />
              <input name="promo_code" disabled class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm opacity-60" placeholder="أكواد الخصم قريباً" />
              <input name="discount_percent" type="number" value="15" class="px-3 py-2 rounded-xl bg-[#FBF7F2] border text-sm" placeholder="%" />
              <button type="submit" class="btn-rose py-2 px-4 rounded-xl text-xs font-bold">+ نشر عرض</button>
            </form>
            <p class="text-xs text-[#735447]">بوابة الدفع الإلكتروني: <strong>غير مفعلة</strong> حتى الربط ببوابة دفع معتمدة (مدى / Apple Pay / HyperPay).</p>
          </div>
        </section>
      `;
    }

    // =========================================================================
    async function admUpImg(file, tag) {
      if (!file || !file.size) return null;
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("الصيغ المسموحة: JPG أو PNG أو WEBP فقط");
      if (file.size > 25 * 1024 * 1024) throw new Error("حجم الصورة أكبر من 25 ميغابايت");
      const me = currentUser(); if (!me || !me.auth_user_id) throw new Error("سجّل الدخول بحساب الإدارة");
      const ext = file.type === "image/png" ? "png" : (file.type === "image/webp" ? "webp" : "jpg");
      const path = me.auth_user_id + "/adm-" + tag + Date.now() + "." + ext;
      const up = await supabaseClient.storage.from("media").upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) throw new Error("تعذر رفع الصورة: " + up.error.message);
      return supabaseClient.storage.from("media").getPublicUrl(path).data.publicUrl;
    }
    function admActLine(a, hasUser) {
      if (!a) return "";
      const d = v => (v ? String(v).slice(0, 10) : "-");
      return '<div class="text-[11px] text-[#735447] mt-0.5">👁 مشاهدات: ' + (a.views || 0) + " · 📞 تواصل: " + (a.contacts || 0) + " (اليوم: " + (a.contacts_today || 0) + " · 7 أيام: " + (a.contacts_7d || 0) + " · 30 يوم: " + (a.contacts_30d || 0) + ") · 💬 واتساب: " + (a.whatsapp || 0) + " (7 أيام: " + (a.whatsapp_7d || 0) + ") · آخر تواصل: " + d(a.last_contact_at) + " · آخر دخول للتاجر: " + (hasUser ? (a.last_login_at ? d(a.last_login_at) : "لم تدخل بعد") : "بدون حساب") + "</div>";
    }
    async function renderAdmStores(body) {
      if (!body || !supabaseClient) return;
      body.textContent = "جاري التحميل...";
      const r = await supabaseClient.rpc("admin_list_merchants", { p_status: null });
      if (r.error) { body.textContent = "تعذر التحميل: " + r.error.message; return; }
      const pc = await supabaseClient.from("products").select("merchant_id").limit(5000);
      const cnt = {}; (pc.data || []).forEach(p => { cnt[p.merchant_id] = (cnt[p.merchant_id] || 0) + 1; });
      const ar = await supabaseClient.rpc("admin_store_activity"); const act = {}; (ar.data || []).forEach(a => { act[a.merchant_id] = a; });
      const trialRows = r.data.map(x => ({ x, t: trialInfo(x.created_at) })).filter(o => o.t);
      const expiredN = trialRows.filter(o => o.t.expired).length;
      const soonN = trialRows.filter(o => !o.t.expired && o.t.daysLeft <= 30).length;
      const nearest = trialRows.filter(o => !o.t.expired).sort((a, b) => a.t.daysLeft - b.t.daysLeft)[0];
      const trialSummary = '<div class="mb-3 p-3 rounded-2xl bg-[#FFF8E7] border border-[#C89D54] text-xs font-bold text-[#4A332A]">⏳ عداد الفترة التجريبية (3 شهور من دخول كل متجر): انتهت مدة ' + expiredN + ' متجر، وتنتهي خلال 30 يومًا مدة ' + soonN + ' متجر' + (nearest ? '، وأقرب انتهاء: ' + esc(nearest.x.business_name || nearest.x.display_name || "-") + ' فضل له ' + nearest.t.daysLeft + ' يوم (' + esc(trialDateText(nearest.t.end)) + ')' : '') + '</div>';
      body.innerHTML = '<button type="button" id="admStoreNew" class="mb-3 px-3 py-2 rounded-xl btn-primary text-xs font-extrabold">➕ إضافة متجر</button>' + trialSummary + '<p class="mb-2 text-[11px] font-bold">عدد المتاجر: ' + r.data.length + '</p>' + (r.data.map(x =>
        '<div class="flex flex-wrap items-center justify-between gap-2 py-2 border-t border-[#E8DACA]">' +
        '<div><span class="font-bold">' + esc(x.business_name || x.display_name || "-") + '</span> <span class="text-[11px]">' + esc(x.city || "") + " · " + esc(MERCHANT_STATUS[x.verification_status] || x.verification_status) + " · منتجات: " + (cnt[x.id] || 0) + (x.user_id ? "" : " · بدون حساب") + "</span>" + '<div class="text-[11px] font-bold ' + ((trialInfo(x.created_at) || {}).expired ? "text-rose-700" : "text-[#735447]") + '">' + esc(trialLine(x.created_at)) + "</div>" + admActLine(act[x.id], !!x.user_id) + "</div>" +
        '<button type="button" data-store-edit="' + esc(x.id) + '" class="adm-store-edit px-3 py-1 rounded-lg bg-[#4A332A] text-white text-[11px] font-bold">فتح وتعديل</button></div>').join("") || '<p class="mt-2 text-xs">لا توجد متاجر بعد.</p>');
      const nsb = document.getElementById("admStoreNew"); if (nsb) nsb.onclick = () => { void openAdmStoreNew(body); };
      body.querySelectorAll(".adm-store-edit").forEach(b => { b.onclick = () => { void openAdmStore(b.dataset.storeEdit); }; });
    }
    async function openAdmStoreNew(listBody) {
      openModal('<div class="text-xs"><h2 class="text-lg font-extrabold text-[#4A332A] mb-2">➕ إضافة متجر</h2><form id="admNewStore" class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
        '<input name="business_name" required maxlength="100" placeholder="اسم المتجر" class="px-2 py-1.5 rounded-lg bg-white border" />' +
        '<input name="city" maxlength="80" placeholder="الموقع: الدولة أو المدينة" class="px-2 py-1.5 rounded-lg bg-white border" />' +
        '<input name="contact_phone" maxlength="30" dir="ltr" placeholder="رقم التواصل (يظهر فقط بزر التواصل بعد الدخول)" class="px-2 py-1.5 rounded-lg bg-white border" />' +
        '<input name="store_email" type="text" inputmode="email" autocomplete="email" maxlength="120" dir="ltr" placeholder="بريد المتجر" class="px-2 py-1.5 rounded-lg bg-white border" />' +
        '<textarea name="description" rows="3" maxlength="600" placeholder="نبذة عن المتجر" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border"></textarea>' +
        '<label class="font-bold">الشعار<input name="logo" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<label class="font-bold">الغلاف<input name="cover" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<label class="sm:col-span-2 text-[11px] font-bold"><input name="hidden" type="checkbox" /> إخفاء المتجر حتى أوافق عليه</label>' +
        '<button type="submit" class="sm:col-span-2 btn-primary py-2 rounded-xl font-extrabold">إنشاء المتجر</button></form></div>');
      const fm = document.getElementById("admNewStore"); if (!fm) return;
      bindEmailInput(fm.querySelector('input[name="store_email"]'));
      fm.onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(fm); const btn = fm.querySelector("button[type=submit]"); btn.disabled = true;
        try {
          const storeEmail = cleanEmail(fd.get("store_email"));
          if (storeEmail && !isValidEmail(storeEmail)) { btn.disabled = false; return showToast("تأكد من صيغة البريد الإلكتروني", "error"); }
          const f = { business_name: String(fd.get("business_name") || "").trim(), city: String(fd.get("city") || "").trim(), contact_phone: String(fd.get("contact_phone") || "").trim(), store_email: storeEmail, description: String(fd.get("description") || "").trim() };
          if (!f.business_name) throw new Error("اسم المتجر مطلوب");
          if (fd.get("hidden")) f.verification_status = "pending";
          const lg = await admUpImg(fd.get("logo"), "logo"); if (lg) f.avatar_url = lg;
          const cv = await admUpImg(fd.get("cover"), "cover"); if (cv) f.cover_url = cv;
          const r = await supabaseClient.rpc("admin_create_store", { p_fields: f });
          if (r.error) throw new Error(r.error.message);
          showToast("تم إنشاء المتجر"); void renderAdmStores(listBody); void openAdmStore(r.data);
        } catch (err) { showToast("تعذر الإنشاء: " + err.message, "error"); btn.disabled = false; }
      };
    }
    async function openAdmStore(mid) {
      openModal('<div id="admStoreBox" class="text-xs">جاري التحميل...</div>');
      const box = document.getElementById("admStoreBox"); if (!box) return;
      const mr = await supabaseClient.from("merchants").select("id, business_name, display_name, description, city, district, avatar_url, cover_url, store_email, social_links, qr_url, verification_status, user_id, is_featured, featured_until").eq("id", mid).maybeSingle();
      if (mr.error || !mr.data) { box.textContent = "تعذر التحميل: " + (mr.error ? mr.error.message : "المتجر غير موجود"); return; }
      const pr = await supabaseClient.from("products").select("id, name, description, category, audience, price, currency, image_url, status").eq("merchant_id", mid).order("created_at", { ascending: false }).limit(300);
      const m = mr.data, sl = m.social_links || {}, prods = pr.data || [];
      const phr = await supabaseClient.rpc("get_merchant_contact", { p_merchant_id: mid }); const phone = phr.data || "";
      const pa = await supabaseClient.rpc("admin_product_activity", { p_merchant_id: mid }); const pact = {}; (pa.data || []).forEach(a => { pact[a.product_id] = a.contacts; });
      const inp = (n, v, ph, ltr) => '<input name="' + n + '" value="' + esc(v || "") + '" placeholder="' + ph + '" maxlength="300" class="px-2 py-1.5 rounded-lg bg-white border w-full"' + (n === "store_email" ? ' type="text" inputmode="email" autocomplete="email"' : "") + (ltr ? ' dir="ltr"' : "") + " />";
      const img = (u, c) => (u ? '<img src="' + esc(u) + '" class="' + c + ' object-cover rounded-lg border" />' : "");
      box.innerHTML = '<div class="max-h-[75vh] overflow-y-auto space-y-3 pr-1">' +
        '<h2 class="text-lg font-extrabold text-[#4A332A]">🏪 ' + esc(m.business_name || m.display_name || "") + "</h2>" +
                '<form id="admFeat" class="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA]"><label class="font-extrabold"><input type="checkbox" name="feat"' + (m.is_featured ? " checked" : "") + ' /> ⭐ مميز على الصفحة الرئيسية</label><label class="text-[11px] font-bold">حتى تاريخ (اختياري) <input type="date" name="until" value="' + esc(m.featured_until || "") + '" class="px-2 py-1 rounded-lg bg-white border" /></label><button type="submit" class="btn-primary px-3 py-1.5 rounded-lg font-bold">حفظ</button></form>' +
        '<form id="admStoreForm" class="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA]">' +
        inp("business_name", m.business_name, "اسم المتجر") + inp("city", m.city, "الموقع: الدولة أو المدينة") + inp("district", m.district, "الحي") + inp("store_email", m.store_email, "بريد المتجر", true) + inp("contact_phone", phone, "رقم التواصل (يظهر فقط بزر التواصل بعد الدخول)", true) +
        inp("tiktok", sl.tiktok, "TikTok", true) + inp("instagram", sl.instagram, "Instagram", true) + inp("snapchat", sl.snapchat, "Snapchat", true) +
        inp("facebook", sl.facebook, "Facebook", true) + inp("x", sl.x, "X", true) + inp("website", sl.website, "الموقع", true) +
        '<textarea name="description" rows="3" maxlength="600" placeholder="نبذة عن المتجر" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border">' + esc(m.description || "") + "</textarea>" +
        '<label class="font-bold">الشعار ' + img(m.avatar_url, "w-12 h-12") + '<input name="logo" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<label class="font-bold">الغلاف ' + img(m.cover_url, "w-24 h-12") + '<input name="cover" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<label class="font-bold sm:col-span-2">رمز QR ' + img(m.qr_url, "w-12 h-12") + '<input name="qr" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<button type="submit" class="sm:col-span-2 btn-primary py-2 rounded-xl font-extrabold">حفظ ملف المتجر</button></form>' +
                (m.user_id ? '<div class="p-3 rounded-xl bg-[#FFF8E7] border border-[#C89D54] space-y-2"><p class="font-bold">المتجر مربوط بحساب</p><p class="text-[11px]" dir="ltr">' + esc(m.claimed_by_email || "") + '</p><button type="button" id="admUnlinkBtn" class="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold">فك الربط</button></div>' : '<div class="p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] space-y-2"><p class="font-bold">متجر بدون حساب تاجر</p><div class="flex flex-wrap gap-2"><input id="admLinkEmail" value="' + esc(m.claim_email || "") + '" dir="ltr" placeholder="بريد الربط" class="px-2 py-1.5 rounded-lg bg-white border flex-1" /><button type="button" id="admLinkBtn" class="px-3 py-1.5 rounded-lg bg-[#4A332A] text-white font-bold">حفظ بريد الربط</button></div><button type="button" id="admDelStore" class="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold">حذف المتجر بمنتجاته</button></div>') +
        '<form id="admProdNew" class="grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-[#FBF7F2] border border-[#E8DACA]"><p class="sm:col-span-6 font-extrabold">➕ إضافة منتج</p>' +
        '<input name="name" required maxlength="150" placeholder="اسم المنتج" class="sm:col-span-3 px-2 py-1.5 rounded-lg bg-white border" />' +
        '<input name="price" type="number" min="0" step="0.01" required placeholder="السعر" class="sm:col-span-1 px-2 py-1.5 rounded-lg bg-white border" />' +
        '<select name="category" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border">' + SHOP_CATS.map(c => '<option value="' + c + '">' + catLbl(c) + "</option>").join("") + "</select>" + '<select name="audience" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border"><option value="all">موجّه إلى: الكل</option><option value="women">موجّه إلى: نساء</option><option value="men">موجّه إلى: رجال</option></select>' +
        '<textarea name="description" rows="2" maxlength="1000" placeholder="وصف المنتج" class="sm:col-span-6 px-2 py-1.5 rounded-lg bg-white border"></textarea>' +
        '<label class="sm:col-span-4 text-[11px] font-bold">صورة المنتج<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
        '<button type="submit" class="sm:col-span-2 btn-primary py-1.5 rounded-lg font-bold">إضافة</button></form>' +
        '<h3 class="font-extrabold text-sm text-[#4A332A]">🛍️ المنتجات (' + prods.length + ")</h3>" +
        (prods.map(p => '<form data-prod-form="' + esc(p.id) + '" class="adm-prod-form grid grid-cols-1 sm:grid-cols-6 gap-2 p-3 rounded-xl bg-white border border-[#E8DACA]">' +
          '<div class="sm:col-span-6 flex items-center gap-2">' + img(p.image_url, "w-14 h-14") + '<span class="text-[11px]">' + (p.status === "published" ? "ظاهر" : p.status === "sold" ? "تم البيع" : "مخفي") + " · 📞 تواصل: " + (pact[p.id] || 0) + "</span></div>" +
          '<input name="name" required maxlength="150" value="' + esc(p.name) + '" class="sm:col-span-3 px-2 py-1.5 rounded-lg bg-white border font-bold" />' +
          '<input name="price" type="number" min="0" step="0.01" required value="' + esc(p.price) + '" class="sm:col-span-1 px-2 py-1.5 rounded-lg bg-white border" />' +
          '<select name="category" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border">' + SHOP_CATS.map(c => '<option value="' + c + '"' + (c === shopCatOf(p) ? " selected" : "") + ">" + catLbl(c) + "</option>").join("") + "</select>" +
          '<select name="audience" class="sm:col-span-2 px-2 py-1.5 rounded-lg bg-white border"><option value="all"' + (!p.audience || p.audience === "all" ? " selected" : "") + '>موجّه إلى: الكل</option><option value="women"' + (p.audience === "women" ? " selected" : "") + '>موجّه إلى: نساء</option><option value="men"' + (p.audience === "men" ? " selected" : "") + '>موجّه إلى: رجال</option></select>' +
          '<textarea name="description" rows="2" maxlength="1000" class="sm:col-span-6 px-2 py-1.5 rounded-lg bg-white border">' + esc(p.description || "") + "</textarea>" +
          '<label class="sm:col-span-3 text-[11px] font-bold">صورة جديدة (اختياري)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" class="block mt-1" /></label>' +
          '<button type="submit" class="sm:col-span-2 btn-primary py-1.5 rounded-lg font-bold">حفظ المنتج</button>' +
          '<button type="button" data-prod-del-adm="' + esc(p.id) + '" class="sm:col-span-1 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold">حذف</button></form>').join("") || '<p class="text-[11px]">لا توجد منتجات.</p>') + "</div>";
      bindEmailInput(document.querySelector('#admStoreForm input[name="store_email"]'));
      bindEmailInput(document.getElementById("admLinkEmail"));
      document.getElementById("admStoreForm").onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(e.target); const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
        try {
          const storeEmail = cleanEmail(fd.get("store_email"));
          if (storeEmail && !isValidEmail(storeEmail)) { btn.disabled = false; return showToast("تأكد من صيغة البريد الإلكتروني", "error"); }
          const f = { business_name: String(fd.get("business_name") || "").trim(), city: String(fd.get("city") || "").trim(), district: String(fd.get("district") || "").trim(), description: String(fd.get("description") || "").trim(), store_email: storeEmail };
          if (!f.business_name) throw new Error("اسم المتجر مطلوب");
          const ph0 = String(fd.get("contact_phone") || "").trim(); if (ph0) f.contact_phone = ph0;
          const sl2 = {}; ["tiktok", "instagram", "snapchat", "facebook", "x", "website"].forEach(k => { const v = String(fd.get(k) || "").trim(); if (v) sl2[k] = v; }); f.social_links = sl2;
          const lg = await admUpImg(fd.get("logo"), "logo"); if (lg) f.avatar_url = lg;
          const cv = await admUpImg(fd.get("cover"), "cover"); if (cv) f.cover_url = cv;
          const qr = await admUpImg(fd.get("qr"), "qr"); if (qr) f.qr_url = qr;
          const r = await supabaseClient.rpc("admin_update_merchant", { p_merchant_id: mid, p_fields: f });
          if (r.error) throw new Error(r.error.message);
          showToast("تم حفظ ملف المتجر"); void openAdmStore(mid);
        } catch (err) { showToast("تعذر الحفظ: " + err.message, "error"); btn.disabled = false; }
      };
      document.getElementById("admFeat").onsubmit = async e => {
        e.preventDefault(); const fd = new FormData(e.target);
        const r = await supabaseClient.rpc("admin_set_store_featured", { p_merchant_id: mid, p_featured: fd.get("feat") === "on", p_until: String(fd.get("until") || "") || null });
        if (r.error) return showToast("تعذر الحفظ: " + r.error.message, "error");
        showToast("تم حفظ التمييز");
      };
      const lb = document.getElementById("admLinkBtn");
      if (lb) lb.onclick = async () => {
        const em = readEmail((document.getElementById("admLinkEmail") || {}).value || "");
        if (!em) return showToast("تأكد من صيغة البريد الإلكتروني", "error");
        const r = await supabaseClient.rpc("admin_set_claim_email", { p_merchant_id: mid, p_email: em });
        if (r.error) return showToast("تعذر الربط: " + r.error.message, "error");
        showToast("تم حفظ بريد الربط"); void openAdmStore(mid);
      };
      const ub = document.getElementById("admUnlinkBtn");
      if (ub) ub.onclick = async () => { if (!confirm("فك ربط هذا المتجر؟")) return; ub.disabled = true; const r = await supabaseClient.rpc("admin_unlink_store", { p_merchant_id: mid }); if (r.error) { ub.disabled = false; return showToast("تعذر فك الربط: " + r.error.message, "error"); } showToast("تم فك ربط المتجر"); void openAdmStore(mid); };
      const dsb = document.getElementById("admDelStore");
      if (dsb) dsb.onclick = async () => {
        if (!confirm("حذف المتجر ومنتجاته نهائياً؟")) return;
        const r = await supabaseClient.rpc("admin_delete_store", { p_merchant_id: mid });
        if (r.error) return showToast("تعذر الحذف: " + r.error.message, "error");
        showToast("تم حذف المتجر"); closeModal(); const lbd = document.getElementById("admOvBody"); if (lbd) void renderAdmStores(lbd);
      };
      const pn = document.getElementById("admProdNew");
      if (pn) pn.onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(pn); const btn = pn.querySelector("button[type=submit]"); btn.disabled = true;
        try {
          const u = { name: String(fd.get("name") || "").trim(), price: Number(fd.get("price")), category: String(fd.get("category") || ""), description: String(fd.get("description") || ""), audience: String(fd.get("audience") || "all") };
          if (!u.name || !(u.price >= 0)) throw new Error("الاسم والسعر مطلوبان");
          const ph = await admUpImg(fd.get("photo"), "p"); if (ph) u.image_url = ph;
          const r = await supabaseClient.rpc("admin_add_product", { p_merchant_id: mid, p_fields: u });
          if (r.error) throw new Error(r.error.message);
          showToast("تمت إضافة المنتج"); void openAdmStore(mid);
        } catch (err) { showToast("تعذر الإضافة: " + err.message, "error"); btn.disabled = false; }
      };
      box.querySelectorAll(".adm-prod-form").forEach(pf => { pf.onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(pf); const btn = pf.querySelector("button[type=submit]"); btn.disabled = true;
        try {
          const u = { name: String(fd.get("name") || "").trim(), price: Number(fd.get("price")), category: String(fd.get("category") || ""), description: String(fd.get("description") || ""), audience: String(fd.get("audience") || "all") };
          if (!u.name || !(u.price >= 0)) throw new Error("الاسم والسعر مطلوبان");
          const ph = await admUpImg(fd.get("photo"), "p"); if (ph) u.image_url = ph;
          const r = await supabaseClient.from("products").update(u).eq("id", pf.dataset.prodForm).select("id");
          if (r.error) throw new Error(r.error.message);
          if (!r.data || !r.data.length) throw new Error("لم يتم الحفظ (لا صلاحية)");
          showToast("تم حفظ المنتج"); void openAdmStore(mid);
        } catch (err) { showToast("تعذر الحفظ: " + err.message, "error"); btn.disabled = false; }
      }; });
      box.querySelectorAll("[data-prod-del-adm]").forEach(b => { b.onclick = async () => {
        if (!confirm("حذف هذا المنتج نهائياً؟")) return;
        const r = await supabaseClient.from("products").delete().eq("id", b.dataset.prodDelAdm).select("id");
        if (r.error) return showToast("تعذر الحذف: " + r.error.message, "error");
        if (!r.data || !r.data.length) return showToast("لم يتم الحذف (لا صلاحية)", "error");
        showToast("تم حذف المنتج"); void openAdmStore(mid); }; });
    }
    async function renderStaffChat(box) {
      if (!box || !supabaseClient) return;
      const [d, c] = await Promise.all([supabaseClient.rpc("staff_directory"), supabaseClient.rpc("my_staff_chats")]);
      if (d.error) { box.textContent = "تعذر التحميل: " + d.error.message; return; }
      const people = d.data || [], chats = c.data || [];
      box.innerHTML = '<h2 class="text-lg font-bold text-[#4A332A] mb-2">💬 مراسلة فريق العمل</h2><div class="space-y-1.5">'
        + (people.map(p => {
          const ch = chats.find(x => x.other_id === p.id); const un = ch ? Number(ch.unread) : 0;
          return '<div class="p-2.5 rounded-xl bg-white border border-[#E8DACA] flex items-center justify-between gap-2 text-xs"><span class="font-bold">' + (p.role === "admin" ? "👑 " : "🛡️ ") + esc(p.name) + (un ? ' <span class="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px]">' + un + " جديد</span>" : "") + '</span><button type="button" class="staff-chat-btn px-3 py-1 rounded-lg bg-[#4A332A] text-white font-bold" data-id="' + esc(p.id) + '" data-name="' + esc(p.name) + '">' + (ch ? "فتح المحادثة" : "ابدئي المحادثة") + "</button></div>";
        }).join("") || '<p class="text-xs text-[#735447]">لا يوجد أحد متاح للمراسلة حالياً.</p>') + "</div>";
      box.onclick = ev => { const b = ev.target.closest(".staff-chat-btn"); if (b) void openStaffChat(b.dataset.id, b.dataset.name); };
    }
