/* المحادثات — شاشة إدارية للقراءة فقط: من أرسل، إلى من، وماذا قال.
   تعتمد على دالتين خادميتين تقرآن فقط ولا تكتبان شيئاً:
   admin_list_conversations و admin_conversation_messages، وكلتاهما ترفض
   من ليس إدارة رئيسية. لا أرقام هواتف ولا بريد ولا إرسال من هذه الشاشة. */
(function (global) {
  "use strict";

  var ROLE_AR = { customer: "عميل", provider: "مقدمة خدمة", merchant: "تاجر", admin: "الإدارة", service_provider: "مقدمة خدمة", client: "عميل" };
  var KIND_AR = { direct: "محادثة مباشرة", staff: "محادثة فريق" };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dt(v) {
    if (!v) return "—";
    try { return new Date(v).toLocaleString("ar", { dateStyle: "short", timeStyle: "short" }); }
    catch (e) { return String(v); }
  }
  function num(v) { var x = Number(v); return isFinite(x) ? String(x) : "0"; }

  function render(body, client, toast, isAdmin) {
    if (!isAdmin) {
      body.innerHTML = '<p class="p-4 rounded-2xl bg-[#FFF8E7] border border-[#C89D54]/40 text-xs font-bold">هذه الشاشة للإدارة الرئيسية فقط.</p>';
      return Promise.resolve({ ok: false });
    }
    var say = typeof toast === "function" ? toast : function () {};
    var state = { q: "", rows: null, err: "", conv: null, msgs: null, msgErr: "", loading: false };

    function loadList() {
      state.loading = true;
      return Promise.resolve(client.rpc("admin_list_conversations", { p_limit: 300, p_search: state.q || null })).then(function (r) {
        state.loading = false;
        if (r && r.error) {
          var m = String(r.error.message || "");
          state.err = /PGRST202|does not exist|schema cache/i.test(m)
            ? "هذه الشاشة تحتاج تحديث قاعدة البيانات أولاً (دالتا admin_list_conversations و admin_conversation_messages)."
            : "تعذر تحميل المحادثات: " + m;
          state.rows = [];
          return;
        }
        state.err = "";
        state.rows = Array.isArray(r && r.data) ? r.data : [];
      }, function () { state.loading = false; state.err = "تعذر تحميل المحادثات."; state.rows = []; });
    }

    function openThread(id) {
      var row = (state.rows || []).filter(function (x) { return String(x.id) === String(id); })[0] || null;
      state.conv = row; state.msgs = null; state.msgErr = ""; paint();
      return Promise.resolve(client.rpc("admin_conversation_messages", { p_conversation_id: id, p_limit: 300 })).then(function (r) {
        if (r && r.error) { state.msgErr = "تعذر تحميل الرسائل: " + (r.error.message || ""); state.msgs = []; }
        else state.msgs = Array.isArray(r && r.data) ? r.data : [];
        paint();
      }, function () { state.msgErr = "تعذر تحميل الرسائل."; state.msgs = []; paint(); });
    }

    function pairLabel(x) {
      var a = x.customer_name || "حساب";
      var b = x.provider_name || "حساب";
      return a + " ↔ " + b;
    }

    function listHtml() {
      if (state.loading && !state.rows) return '<p class="text-[11px] text-[#735447]">جاري التحميل…</p>';
      if (state.err) return '<p class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">' + esc(state.err) + "</p>";
      var rows = state.rows || [];
      if (!rows.length) return '<p class="p-3 rounded-2xl bg-white border border-[#E8DACA] text-[11px] text-[#735447]">لا محادثات مطابقة.</p>';
      return '<div class="space-y-2">' + rows.map(function (x) {
        return '<article class="p-3 rounded-2xl bg-white border border-[#E8DACA] cursor-pointer" data-conv="' + esc(x.id) + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<span class="text-xs font-extrabold text-[#4A332A]">' + esc(pairLabel(x)) + "</span>" +
          '<span class="text-[10px] text-[#735447]">' + esc(dt(x.last_message_at)) + "</span></div>" +
          '<div class="text-[10px] text-[#735447] mt-1">' + esc(ROLE_AR[x.customer_type] || x.customer_type || "حساب") +
          (x.customer_city ? " · " + esc(x.customer_city) : "") + " ↔ " + esc(ROLE_AR[x.provider_type] || x.provider_type || "حساب") +
          (x.provider_city ? " · " + esc(x.provider_city) : "") + " · " + num(x.message_count) + " رسالة · " + esc(KIND_AR[x.kind] || x.kind || "") + "</div>" +
          '<div class="text-[11px] text-[#4A332A] mt-1 truncate">' + esc(x.last_body || "لا رسائل") + "</div>" +
          "</article>";
      }).join("") + "</div>";
    }

    function threadHtml() {
      var c = state.conv || {};
      var head = '<div class="flex flex-wrap items-center justify-between gap-2 mb-2">' +
        '<button type="button" data-conv-back class="px-3 py-1.5 rounded-xl bg-[#EFE0C3] text-[11px] font-bold">← كل المحادثات</button>' +
        '<span class="text-xs font-extrabold text-[#4A332A]">' + esc(pairLabel(c)) + "</span></div>";
      var note = '<p class="text-[10px] text-[#735447] bg-[#FFF8E7] border border-[#E8DACA] rounded-xl p-2 mb-2">هذه الشاشة تعرض المحادثة، ويمكنك التدخل بردّ يظهر للطرفين بشارة «الإدارة». لا تُظهر أرقام هواتف ولا بريداً.</p>';
      if (state.msgs === null) return head + note + '<p class="text-[11px] text-[#735447]">جاري تحميل الرسائل…</p>';
      if (state.msgErr) return head + note + '<p class="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-[11px] font-bold text-rose-800">' + esc(state.msgErr) + "</p>";
      if (!state.msgs.length) return head + note + '<p class="text-[11px] text-[#735447]">لا رسائل في هذه المحادثة.</p>';
      var replyForm = '<form data-conv-reply class="mt-3 p-3 rounded-2xl bg-white border border-[#E8DACA] space-y-2">' +
        '<div class="text-[10px] text-[#735447]">الرد يظهر للطرفين داخل المحادثة بشارة «الإدارة»، ولا يُرسل إلا بضغطك.</div>' +
        '<textarea name="body" rows="3" maxlength="2000" placeholder="اكتبي رد الإدارة…" class="w-full px-3 py-2 rounded-xl bg-[#FBF7F2] border border-[#E8DACA] text-xs"></textarea>' +
        '<div class="flex items-center gap-2"><button type="submit" class="px-4 py-2 rounded-xl bg-[#4A332A] text-white text-[11px] font-bold">إرسال باسم الإدارة</button><span data-conv-sent class="text-[10px] text-[#735447]"></span></div></form>';
      return head + note + '<div class="space-y-2">' + state.msgs.map(function (m) {
        var who = m.sender_is_admin ? "الإدارة" : (m.sender_name || "حساب");
        var side = m.sender_role === "customer" ? "bg-white" : "bg-[#FBF7F2]";
        return '<div class="p-3 rounded-2xl border border-[#E8DACA] ' + side + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2"><span class="text-[11px] font-extrabold text-[#4A332A]">' + esc(who) +
          ' <span class="text-[10px] font-normal text-[#735447]">' + esc(ROLE_AR[m.sender_role] || m.sender_role || "") + "</span></span>" +
          '<span class="text-[10px] text-[#735447]">' + esc(dt(m.created_at)) + "</span></div>" +
          '<p class="text-[12px] text-[#4A332A] whitespace-pre-wrap break-words mt-1">' + esc(m.body) + "</p></div>";
      }).join("") + "</div>" + replyForm;
    }

    function paint() {
      var head = '<div class="flex flex-wrap items-center gap-2 mb-3">' +
        '<input data-conv-q value="' + esc(state.q) + '" placeholder="ابحث باسم أو مدينة…" class="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-white border border-[#E8DACA] text-xs" />' +
        '<button type="button" data-conv-refresh class="px-3 py-2 rounded-xl bg-[#4A332A] text-white text-[11px] font-bold">تحديث</button></div>';
      body.innerHTML = '<div class="space-y-2 text-xs">' + (state.conv ? threadHtml() : head + listHtml()) + "</div>";
      var q = body.querySelector("[data-conv-q]");
      if (q) {
        q.oninput = function () { state.q = q.value; };
        q.onkeydown = function (ev) { if (ev.key === "Enter") { state.q = q.value; state.rows = null; void loadList().then(paint); } };
      }
      var rf = body.querySelector("[data-conv-refresh]");
      if (rf) rf.onclick = function () { state.rows = null; paint(); void loadList().then(paint); };
      body.querySelectorAll("[data-conv]").forEach(function (b) {
        b.onclick = function () { void openThread(b.dataset.conv); };
      });
      var back = body.querySelector("[data-conv-back]");
      if (back) back.onclick = function () { state.conv = null; state.msgs = null; paint(); };

      var rf = body.querySelector("[data-conv-reply]");
      if (rf && state.conv) {
        rf.onsubmit = function (ev) {
          ev.preventDefault();
          if (state.sending) return;
          var text = String(rf.elements.body.value || "").trim();
          if (!text) return say("اكتبي نص الرد أولاً", "error");
          if (text.length > 2000) return say("الرد أطول من ٢٠٠٠ حرف", "error");
          if (!global.confirm("سيوصل هذا الرد للطرفين داخل المحادثة بشارة «الإدارة». متابعة؟")) return;
          state.sending = true;
          Promise.resolve(client.from("messages").insert({ conversation_id: state.conv.id, body: text })).then(function (r) {
            state.sending = false;
            if (r && r.error) return say("تعذر الإرسال: " + (r.error.message || ""), "error");
            var f = body.querySelector("[data-conv-reply]");
            if (f) { f.elements.body.value = ""; var s2 = f.querySelector("[data-conv-sent]"); if (s2) s2.textContent = "أُرسل الرد."; }
            say("أُرسل الرد باسم الإدارة");
            void openThread(state.conv.id);
          }, function () { state.sending = false; say("تعذر الإرسال", "error"); });
        };
      }
    }

    paint();
    return loadList().then(function () { paint(); return { ok: !state.err }; });
  }

  var api = { render: render };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.LamsaAdminConversations = api;
})(typeof window !== "undefined" ? window : globalThis);
