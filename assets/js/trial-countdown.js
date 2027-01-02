    // Trial countdown (owner decision 2027-01-02): every store gets
    // 3 months from the day it joined (merchants.created_at). The merchant
    // sees the remaining days in their dashboard; admin sees every store's
    // remaining days and who expired. No commission/payment activation here.
    function trialInfo(createdAt, now) {
      const start = new Date(createdAt);
      if (isNaN(start.getTime())) return null;
      const end = new Date(start.getTime());
      end.setMonth(end.getMonth() + 3);
      const at = now ? new Date(now) : new Date();
      const msDay = 86400000;
      const daysLeft = Math.ceil((end.getTime() - at.getTime()) / msDay);
      return { start, end, daysLeft, expired: daysLeft <= 0 };
    }
    function trialDateText(d) {
      try { return d.toLocaleDateString("ar", { year: "numeric", month: "long", day: "numeric" }); }
      catch (e) { return d.toISOString().slice(0, 10); }
    }
    function trialLine(createdAt) {
      const t = trialInfo(createdAt);
      if (!t) return "";
      if (t.expired) return "⏳ الفترة التجريبية: انتهت في " + trialDateText(t.end);
      return "⏳ الفترة التجريبية: فضل " + t.daysLeft + " يوم، تنتهي في " + trialDateText(t.end);
    }
    async function loadTrialCountdown() {
      const box = document.getElementById("trialCountdown");
      if (!box || !supabaseClient) return;
      const user = currentUser();
      if (!user || !user.auth_user_id) { box.remove(); return; }
      const r = await supabaseClient.from("merchants").select("business_name, created_at").eq("user_id", user.auth_user_id).maybeSingle();
      if (r.error || !r.data) { box.remove(); return; }
      const t = trialInfo(r.data.created_at);
      if (!t) { box.remove(); return; }
      const urgent = !t.expired && t.daysLeft <= 30;
      box.className = "glass-card p-5 rounded-3xl border " + (t.expired ? "border-rose-300 bg-rose-50" : urgent ? "border-[#C89D54] bg-[#FFF8E7]" : "border-[#E8DACA] bg-[#FBF7F2]");
      box.innerHTML = '<h2 class="text-lg font-extrabold text-[#4A332A]">⏳ الفترة التجريبية لمتجرك</h2>' +
        (t.expired
          ? '<p class="text-sm font-bold text-rose-700 mt-1">انتهت فترتك التجريبية في ' + esc(trialDateText(t.end)) + '. تواصلي مع الإدارة لاختيار باقتك ومتابعة البيع.</p>'
          : '<p class="text-sm font-bold text-[#4A332A] mt-1">فضل لك <span class="text-xl font-extrabold text-[#6D1A36]">' + t.daysLeft + ' يوم</span> من المدة التجريبية</p>' +
            '<p class="text-xs text-[#735447] mt-1">بدأت في ' + esc(trialDateText(t.start)) + ' وتنتهي في ' + esc(trialDateText(t.end)) + '، وبعدها تختارين باقتك. حنذكّرك قبل الانتهاء.</p>');
    }
