// Admins see every conversation (RLS), but my_chat_names only names chats the
// admin takes part in. For the rest, admin_list_conversations (server-guarded,
// platform-admin only) supplies both parties' names; non-admins get an error
// and an empty map, so nothing extra is exposed.
async function adminChatNameMap(convs, nameMap) {
  const missing = (convs || []).filter(c => c.kind !== "staff" && !(nameMap[c.id] && nameMap[c.id].other_name));
  if (!missing.length) return {};
  try {
    const r = await supabaseClient.rpc("admin_list_conversations", { p_limit: 300, p_search: null });
    if (r.error || !Array.isArray(r.data)) return {};
    const m = {};
    r.data.forEach(x => { m[x.id] = (x.customer_name || "حساب") + " ↔ " + (x.provider_name || "حساب"); });
    return m;
  } catch (e) { return {}; }
}
async function renderMessagesPage() {
  const root = document.getElementById("msgPage"); if (!root) return;
  const me = chatMe();
  if (!currentUser()) { root.innerHTML = '<p class="p-6 text-sm text-[#735447]">سجّل الدخول لرؤية رسائلك.</p>'; return; }
  if (!supabaseClient || !me) { root.innerHTML = '<p class="p-6 text-sm text-[#735447]">سجّل الدخول بحسابك الحقيقي لرؤية الرسائل.</p>'; return; }
  if (appState.msgCid) return openMsgThread(root, me, appState.msgCid, appState.msgTitle || "المحادثة");
  root.innerHTML = '<div class="glass-card rounded-3xl p-5 space-y-3"><h2 class="text-xl font-extrabold text-[#4A332A]">💬 رسائلي</h2><div id="msgList" class="space-y-2"><p class="text-sm text-[#735447]">جارٍ التحميل...</p></div></div>';
  const [cv, ms, nm, sc] = await Promise.all([
    supabaseClient.from("conversations").select("id, customer_user_id, provider_user_id, provider_id, last_message_at, kind").order("last_message_at", { ascending: false }).limit(50),
    supabaseClient.from("messages").select("id, conversation_id, sender_id, body, created_at, read_at").order("created_at", { ascending: false }).limit(300),
    supabaseClient.rpc("my_chat_names"), supabaseClient.rpc("my_staff_chats")
  ]);
  if (document.getElementById("msgPage") !== root || appState.msgCid) return;
  const list = document.getElementById("msgList"); if (!list) return;
  if (cv.error) { list.textContent = "تعذر التحميل: " + cv.error.message; return; }
  if (!cv.data.length) { list.innerHTML = '<p class="text-sm text-[#735447]">لا توجد محادثات بعد. افتح صفحة خبيرة واضغط مراسلة.</p>'; return; }
  const nameMap = {}; (Array.isArray(nm.data) ? nm.data : []).forEach(x => { nameMap[x.id] = x; });
  const staffMap = {}; (Array.isArray(sc.data) ? sc.data : []).forEach(x => { staffMap[x.id] = x.other_name; });
  const adminNames = await adminChatNameMap(cv.data, nameMap);
  if (document.getElementById("msgPage") !== root || appState.msgCid) return;
  const last = {}, unread = {};
  (ms.data || []).forEach(m => { if (!last[m.conversation_id]) last[m.conversation_id] = m; if (!m.read_at && m.sender_id !== me) unread[m.conversation_id] = (unread[m.conversation_id] || 0) + 1; });
  list.innerHTML = "";
  cv.data.forEach(c => {
    const nmx = nameMap[c.id];
    const name = c.kind === "staff" ? "💼 " + (staffMap[c.id] || "فريق العمل") : (nmx && nmx.other_name ? nmx.other_name + (nmx.other_city ? " (" + nmx.other_city + ")" : "") : (adminNames[c.id] || "محادثة بدون اسم ظاهر"));
    const lm = last[c.id]; const un = unread[c.id] || 0;
    const b = document.createElement("button"); b.type = "button";
    b.className = "w-full text-right p-3 rounded-2xl bg-white border border-[#E8DACA] hover:bg-[#F3EAE0] flex items-center gap-3";
    const av = document.createElement("div"); av.className = "w-10 h-10 shrink-0 rounded-full bg-[#EFE0C3] text-[#4A332A] font-extrabold flex items-center justify-center"; av.textContent = (name.replace(/^[^\p{L}]+/u, "")[0] || "💬");
    const mid = document.createElement("div"); mid.className = "min-w-0 flex-1";
    const t1 = document.createElement("div"); t1.className = "font-bold text-sm text-[#4A332A] truncate"; t1.textContent = name;
    const t2 = document.createElement("div"); t2.className = "text-xs text-[#735447] truncate"; t2.textContent = lm ? (lm.sender_id === me ? "أنتِ: " : "") + (lm.body || "📷 صورة") : "ابدئي المحادثة";
    mid.appendChild(t1); mid.appendChild(t2);
    const side = document.createElement("div"); side.className = "shrink-0 text-[10px] text-[#735447] flex flex-col items-end gap-1";
    const tm = document.createElement("span"); tm.textContent = chatTime(c.last_message_at); side.appendChild(tm);
    if (un) { const bd = document.createElement("span"); bd.className = "min-w-5 h-5 px-1 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center"; bd.textContent = un; side.appendChild(bd); }
    b.appendChild(av); b.appendChild(mid); b.appendChild(side);
    b.onclick = () => { appState.msgCid = c.id; appState.msgTitle = name; void renderMessagesPage(); };
    list.appendChild(b);
  });
}
async function shrinkChatImage(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(bmp.width * k)); cv.height = Math.max(1, Math.round(bmp.height * k));
    const cx = cv.getContext("2d"); cx.fillStyle = "#ffffff"; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise(function (res) { cv.toBlob(res, "image/jpeg", 0.82); });
    return blob && (blob.size < file.size || file.size > 3145728) ? blob : file;
  } catch (e) { return file; }
}
async function openMsgThread(root, me, cid, title) {
  root.innerHTML = '<div class="glass-card rounded-3xl overflow-hidden flex flex-col"><div class="flex items-center gap-3 p-4 border-b border-[#E8DACA]"><button type="button" id="msgBackBtn" class="px-3 py-1.5 rounded-xl bg-[#EFE0C3] text-[#4A332A] text-xs font-bold">← الرسائل</button><h2 class="font-extrabold text-[#4A332A] text-base truncate">' + esc(title) + '</h2></div><div id="msgWho" class="hidden"></div><div id="chatMsgs" data-cid="' + esc(cid) + '" class="space-y-2 p-4 overflow-y-auto bg-white" style="height:60vh"><p class="text-xs text-[#735447] text-center">جارٍ التحميل...</p></div><form id="msgPageForm" class="hidden gap-2 p-3 border-t border-[#E8DACA]" style="display:none"><button type="button" id="msgImgBtn" class="px-3 py-2 rounded-xl bg-[#EFE0C3] text-sm" title="إرفاق صورة">📷</button><input type="file" id="msgImgIn" accept="image/jpeg,image/png,image/webp" class="hidden" /><input name="content" required maxlength="2000" autocomplete="off" placeholder="اكتب رسالتك..." class="flex-1 px-3 py-2 rounded-xl bg-white border text-sm" /><button type="submit" class="btn-primary px-4 py-2 rounded-xl text-xs font-bold">إرسال</button></form></div>';
  document.getElementById("msgBackBtn").onclick = () => { appState.msgCid = null; appState.msgTitle = null; void renderMessagesPage(); void refreshChatUnread(); };
  supabaseClient.rpc("my_chat_names").then(function (w) {
    const row = (Array.isArray(w.data) ? w.data : []).find(function (x) { return x.id === cid; });
    const el = document.getElementById("msgWho"); if (!row || !el) return;
    const bits = []; if (row.other_city) bits.push("📍 " + row.other_city); if (row.other_district) bits.push(row.other_district);
    if (row.other_phone) bits.push("📞 " + row.other_phone);
    const av = row.other_avatar ? '<img src="' + esc(row.other_avatar) + '" alt="" class="w-12 h-12 rounded-full object-cover shrink-0" />' : '<div class="w-12 h-12 shrink-0 rounded-full bg-[#EFE0C3] text-[#4A332A] font-extrabold flex items-center justify-center">' + esc(String(row.other_name || "؟").charAt(0)) + '</div>';
    el.className = "flex items-center gap-3 px-4 py-3 bg-[#FBF5EA] border-b border-[#E8DACA]";
    el.innerHTML = av + '<div class="min-w-0"><div class="font-extrabold text-[#4A332A] text-sm truncate">' + esc(row.other_name || "") + '</div><div class="text-xs text-[#735447]">' + (bits.length ? esc(bits.join(" · ")) : "") + '</div>' + (row.other_phone ? "" : '<div class="text-[11px] text-[#735447]">الجوال لا يظهر للعامة</div>') + '</div>';
  });
  const box = document.getElementById("chatMsgs");
  const sendForm = document.getElementById("msgPageForm");
  const [cvr, adminResult] = await Promise.all([
    supabaseClient.from("conversations").select("customer_user_id, provider_user_id").eq("id", cid).maybeSingle(),
    verifiedAdminUserId === me
      ? Promise.resolve({ data: { user_id: me }, error: null })
      : supabaseClient.from("platform_admins").select("user_id").eq("user_id", me).maybeSingle()
  ]);
  if (document.getElementById("chatMsgs") !== box) return;
  const isParticipant = !!(cvr.data && (cvr.data.customer_user_id === me || cvr.data.provider_user_id === me));
  const isPlatformAdmin = !!(adminResult && !adminResult.error && adminResult.data && adminResult.data.user_id === me);
  if (!isParticipant && !isPlatformAdmin) {
    if (box) box.textContent = "أنتِ تشاهدين هذه المحادثة فقط، لا يمكنك الإرسال فيها.";
    if (sendForm) { sendForm.style.display = "none"; sendForm.classList.add("hidden"); }
    return;
  }
  const r = await loadChatMessages(cid, true);
  if (document.getElementById("chatMsgs") !== box) return;
  if (r.error) {
    box.textContent = "تعذر تحميل الرسائل: " + r.error.message;
    if (sendForm) { sendForm.style.display = "none"; sendForm.classList.add("hidden"); }
    return;
  }
  box.innerHTML = "";
  if (!r.data.length) { box.dataset.empty = "1"; box.innerHTML = '<p class="text-xs text-[#735447] text-center">ابدئي المحادثة الآن</p>'; }
  let prevDay = "";
  r.data.forEach(m => {
    const day = new Date(m.created_at).toLocaleDateString("ar-SA", { dateStyle: "medium" });
    if (day !== prevDay) { prevDay = day; const dc = document.createElement("div"); dc.className = "text-center text-[10px] text-[#735447] py-1"; dc.textContent = day; box.appendChild(dc); }
    chatAppend(box, m, me);
  });
  box.scrollTop = box.scrollHeight;
  if (isParticipant) supabaseClient.rpc("mark_conversation_read", { p_conversation_id: cid }).then(refreshChatUnread);
  if (sendForm) { sendForm.style.display = "flex"; sendForm.classList.remove("hidden"); }
  const pick = document.getElementById("msgImgIn"), ibtn = document.getElementById("msgImgBtn");
  ibtn.onclick = () => pick.click();
  pick.onchange = async () => {
    const file = pick.files && pick.files[0]; pick.value = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { showToast("الصور المسموحة: JPG أو PNG أو WEBP", "error"); return; }
    ibtn.disabled = true; ibtn.textContent = "...";
    const sh = await shrinkChatImage(file);
    if (sh.size > 3145728) { ibtn.disabled = false; ibtn.textContent = "📷"; showToast("الصورة كبيرة جداً حتى بعد التصغير، جربي صورة أصغر", "error"); return; }
    const ext = sh.type === "image/png" ? "png" : sh.type === "image/webp" ? "webp" : "jpg";
    const path = cid + "/" + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now())) + "." + ext;
    const up = await supabaseClient.storage.from("chat-images").upload(path, sh, { contentType: sh.type || file.type, upsert: false });
    if (up.error) { ibtn.disabled = false; ibtn.textContent = "📷"; showToast(/row-level security|not authorized|policy/i.test(String(up.error.message)) ? "لا يمكنك إرسال صور في هذه المحادثة لأنك لست طرفاً فيها" : (/jwt|expired|token/i.test(String(up.error.message)) ? "انتهت الجلسة، سجّل الدخول من جديد ثم أعيدي المحاولة" : "تعذر رفع الصورة: " + up.error.message), "error"); return; }
    const cap = document.querySelector("#msgPageForm input[name=content]"); const cbody = cap ? cap.value.trim() : "";
    const ins2 = await supabaseClient.from("messages").insert({ conversation_id: cid, body: cbody, image_path: path }).select("id, conversation_id, sender_id, body, image_path, created_at").single();
    ibtn.disabled = false; ibtn.textContent = "📷";
    if (ins2.error) { showToast("تعذر إرسال الصورة: " + ins2.error.message, "error"); return; }
    ins2.data.sender_is_admin = verifiedAdminUserId === me;
    if (box.dataset.empty) { box.innerHTML = ""; delete box.dataset.empty; }
    chatAppend(box, ins2.data, me); if (cap) cap.value = "";
  };
  document.getElementById("msgPageForm").onsubmit = async e => {
    e.preventDefault();
    const inp = e.target.elements.content; const body = inp.value.trim(); if (!body) return;
    inp.disabled = true;
    const ins = await supabaseClient.from("messages").insert({ conversation_id: cid, body }).select("id, conversation_id, sender_id, body, image_path, created_at").single();
    inp.disabled = false;
    if (ins.error) { showToast("تعذر إرسال الرسالة: " + ins.error.message, "error"); return; }
    ins.data.sender_is_admin = verifiedAdminUserId === me;
    if (box.dataset.empty) { box.innerHTML = ""; delete box.dataset.empty; }
    chatAppend(box, ins.data, me); inp.value = ""; inp.focus();
  };
}
async function showChatInbox() {
  const me = chatMe();
  if (!currentUser()) return showAuthModal();
  if (!supabaseClient || !me) { showToast("سجّل الدخول بحسابك الحقيقي لرؤية الرسائل", "warn"); return; }
  openModal('<h2 class="text-xl font-extrabold text-[#4A332A] mb-4">رسائلي</h2><div id="chatInboxList" class="space-y-2"><p class="text-sm text-[#735447]">جارٍ التحميل...</p></div>');
  const r = await supabaseClient.from("conversations").select("id, customer_user_id, provider_user_id, provider_id, last_message_at, kind").order("last_message_at", { ascending: false }).limit(50);
  const list = document.getElementById("chatInboxList"); if (!list) return;
  if (r.error) { list.textContent = "تعذر التحميل: " + r.error.message; return; }
  if (!r.data.length) { list.innerHTML = '<p class="text-sm text-[#735447]">لا توجد محادثات بعد. افتح صفحة خبيرة واضغط مراسلة.</p>'; return; }
  const nm = await supabaseClient.rpc("my_chat_names"); const nameMap = {}; (Array.isArray(nm.data) ? nm.data : []).forEach(x => { nameMap[x.id] = x; });
    const sc = await supabaseClient.rpc("my_staff_chats"); const staffMap = {}; (sc.data || []).forEach(x => { staffMap[x.id] = x.other_name; });
  const adminNames = await adminChatNameMap(r.data, nameMap);
  list.innerHTML = "";
  r.data.forEach(c => {
    const mineAsCustomer = c.customer_user_id === me;
    const other = mineAsCustomer ? db.providerProfiles.find(x => x.supabase_id === c.provider_id || x.auth_user_id === c.provider_user_id) : db.users.find(x => x.auth_user_id === c.customer_user_id);
    const nmx = nameMap[c.id]; const name = c.kind === "staff" ? "💼 " + (staffMap[c.id] || "فريق العمل") : (nmx && nmx.other_name ? nmx.other_name + (nmx.other_city ? " (" + nmx.other_city + ")" : "") : adminNames[c.id] ? adminNames[c.id] : other ? (other.display_name || other.full_name) : (mineAsCustomer ? "مقدم الخدمة" : "عميل"));
    const b = document.createElement("button");
    b.className = "w-full text-right p-3 rounded-xl bg-white border text-sm hover:bg-[#F3EAE0]";
    b.textContent = "💬 " + name + " · " + chatTime(c.last_message_at);
    b.onclick = () => openConversation(c.id, name, c.kind === "staff");
    list.appendChild(b);
  });
}
