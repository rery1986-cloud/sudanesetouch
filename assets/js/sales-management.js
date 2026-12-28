(() => {
  'use strict';
  const statusLabels = {recorded:'مسجلة',pending_confirmation:'بانتظار التأكيد',confirmed:'مؤكدة',completed:'مكتملة',rejected:'مرفوضة',cancelled:'ملغاة',refunded:'مستردة'};
  const fmt = new Intl.NumberFormat('ar-SA',{maximumFractionDigits:2});
  const safe = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = value => value !== null && value !== undefined && Number.isFinite(Number(value)) ? fmt.format(Number(value)) : 'غير متاح';
  const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('ar-SA-u-nu-latn',{dateStyle:'medium',timeStyle:'short'}) : 'غير متاح';
  const money = (value,currency) => `<bdi dir="ltr">${number(value)} ${safe(currency)}</bdi>`;
  const field = 'block w-full mt-1 rounded-xl border bg-white px-3 py-2';
  const btn = 'btn-primary rounded-xl px-4 py-2 font-bold';
  async function rpc(client, name, args) {
    const {data,error} = await client.rpc(name,args);
    if (error) throw error;
    return data;
  }
  function saleCard(r, actions='') {
    const items=(r.items||[]).map(i=>`<li>${safe(i.description)} · ${number(i.quantity)} قطعة × ${money(i.unit_price,r.currency)} = ${money(i.line_total,r.currency)}</li>`).join('');
    return `<article class="rounded-2xl border bg-white p-4 space-y-2"><h3 class="font-bold">عملية <bdi>${safe(r.sale_number)}</bdi> · ${safe(r.store_name||r.provider_name||'جهة غير مسمّاة')}</h3><p class="text-sm">${safe(statusLabels[r.status]||r.status)} · ${safe(date(r.sale_at))}</p><ul class="text-sm">${items||'<li>لا توجد بنود في هذا السجل.</li>'}</ul><p class="font-bold">الإجمالي: ${money(r.total_amount,r.currency)}</p>${actions}</article>`;
  }
  function mountHistory(body,client){
    const h=document.createElement('section'); h.className='mt-5 space-y-3';
    h.innerHTML='<h2 class="text-lg font-extrabold">سجل مبيعات متجري</h2><p data-history-note role="status" class="text-sm"></p><div data-history-rows class="space-y-2"></div><div class="flex gap-2"><button data-hprev class="rounded-xl border px-3 py-2">السابق</button><button data-hnext class="rounded-xl border px-3 py-2">التالي</button></div>';
    body.append(h);const prev=h.querySelector('[data-hprev]'),next=h.querySelector('[data-hnext]'),note=h.querySelector('[data-history-note]'),rows=h.querySelector('[data-history-rows]');let offset=0,rev=0;const limit=20;
    async function load(reset=false){const seq=++rev;if(reset)offset=0;prev.disabled=true;next.disabled=true;note.textContent='جاري تحميل السجل…';rows.replaceChildren();
      try{const data=await rpc(client,'merchant_sales_history',{p_limit:limit,p_offset:offset});if(seq!==rev||!h.isConnected)return;note.textContent=`إجمالي سجلات متجرك: ${number(data.total_count)}`;
        rows.innerHTML=(data.rows||[]).map(r=>{
          let actions='';
          if(r.is_client_order){
            const btns=[];
            if(r.status==='pending_confirmation')btns.push(['confirmed','✅ تأكيد الطلب'],['completed','تم البيع / إكمال'],['cancelled','إلغاء الطلب']);
            else if(r.status==='confirmed')btns.push(['completed','تم البيع / إكمال'],['cancelled','إلغاء الطلب']);
            if(btns.length)actions='<p class="text-xs font-bold">طلب زبونة مسجل في المنصة — أكّديه بعد اتفاق واتساب:</p><div class="flex flex-wrap gap-2">'+btns.map(([k,label])=>'<button type="button" data-order-action="'+k+'" data-order-id="'+safe(r.id)+'" class="'+(k==='confirmed'?btn:'rounded-xl border px-3 py-2 text-sm')+'">'+label+'</button>').join('')+'</div>';
          }else if(r.status==='pending_confirmation'){
            actions='<p class="text-xs">تسجيل يدوي منك، بانتظار مراجعة الإدارة.</p>';
          }
          return saleCard(r,actions);
        }).join('')||'<p>لا مبيعات مسجلة حتى الآن.</p>';
        rows.querySelectorAll('[data-order-action]').forEach(b=>{b.onclick=async()=>{
          const action=b.dataset.orderAction;
          if(!window.confirm('تغيير حالة هذا الطلب؟ التأكيد إقرار بالبيع ولا يحصّل أي مبلغ.'))return;
          let reason=null;
          if(action==='cancelled'){reason=window.prompt('سبب الإلغاء (اختياري، بدون بيانات شخصية):')?.trim()||null;}
          b.disabled=true;
          try{await rpc(client,'merchant_order_action',{p_order:b.dataset.orderId,p_action:action,p_reason:reason});await load();}
          catch{b.disabled=false;note.textContent='تعذّر تحديث حالة الطلب. حدّثي السجل قبل إعادة المحاولة.';}
        };});
        prev.disabled=offset===0;next.disabled=offset+limit>=data.total_count;
      }catch{if(seq===rev&&h.isConnected)note.textContent='تعذّر تحميل سجل متجرك.';}}
    prev.onclick=()=>{offset=Math.max(0,offset-limit);return load();};next.onclick=()=>{offset+=limit;return load();};void load();return load;
  }
  function mountMerchantSales(body, client, products, preselected) {
    const available = products.filter(p=>['published','sold'].includes(p.status));
    const tile = document.createElement('section');
    tile.className = 'glass-card rounded-2xl p-4 mb-4 space-y-2';
    tile.innerHTML = '<h2 class="text-xl font-extrabold">سجّل بيع واتساب</h2><p class="text-sm">التسجيل لا يغيّر حالة عرض المنتج ولا يعني أن المنصة استلمت المبلغ.</p>';
    body.prepend(tile);
    const reloadHistory=mountHistory(body,client);
    if (!available.length) { tile.insertAdjacentHTML('beforeend','<p>ما فيه منتج منشور أو معلّم كمباع لتسجيل بيعة.</p>'); return; }
    tile.insertAdjacentHTML('beforeend',`<form data-sale-form class="space-y-3"><div data-sale-lines class="space-y-3"></div><div class="flex flex-wrap gap-2"><button type="button" data-add-line class="rounded-xl border px-3 py-2">أضيفي منتجًا</button><button type="submit" class="${btn}">حفظ البيع</button></div></form><p role="status" aria-live="polite" data-sale-note class="text-sm font-bold"></p>`);
    const form=tile.querySelector('form'), list=form.querySelector('[data-sale-lines]'), add=form.querySelector('[data-add-line]'), submit=form.querySelector('[type=submit]'), note=tile.querySelector('[data-sale-note]');
    const lineNodes=()=>[...list.querySelectorAll('[data-sale-line]')];
    function updateControls(){const all=lineNodes();add.disabled=all.length>=Math.min(20,available.length);all.forEach(r=>{r.querySelector('[data-remove-line]').hidden=all.length===1;});}
    function appendLine(selected){
      const box=document.createElement('fieldset');box.dataset.saleLine='';box.className='rounded-xl border p-3 space-y-2';
      box.innerHTML=`<label class="block text-sm font-bold">المنتج<select required name="product" class="${field}">${available.map(p=>`<option value="${safe(p.id)}">${safe(p.name)}</option>`).join('')}</select></label><div class="grid grid-cols-2 gap-2"><label class="block text-sm font-bold">الكمية<input required name="quantity" type="number" min="1" max="9999" step="1" value="1" class="${field}"></label><label class="block text-sm font-bold">سعر الوحدة الفعلي <span data-sale-currency></span><input required name="unit_price" type="number" min="0" max="99999999.99" step="0.01" class="${field}"></label></div><button type="button" data-remove-line class="text-sm underline">إزالة البند</button>`;
      const select=box.querySelector('[name=product]');if(available.some(p=>String(p.id)===String(selected)))select.value=selected;
      const currency=()=>{box.querySelector('[data-sale-currency]').textContent=available.find(p=>String(p.id)===select.value)?.currency||'';};
      select.onchange=currency;currency();box.querySelector('[data-remove-line]').onclick=()=>{if(lineNodes().length>1){box.remove();updateControls();}};list.append(box);updateControls();
    }
    add.onclick=()=>{const current=new Set(lineNodes().map(r=>r.querySelector('[name=product]').value));const next=available.find(p=>!current.has(String(p.id)));if(next)appendLine(next.id);};
    let pending=null;appendLine(preselected);
    form.onsubmit=async e=>{
      e.preventDefault(); if (submit.disabled || !form.reportValidity()) return;
      const items=lineNodes().map(row=>({product_id:row.querySelector('[name=product]').value,quantity:Number(row.querySelector('[name=quantity]').value),unit_price:row.querySelector('[name=unit_price]').value}));
      if(new Set(items.map(i=>i.product_id)).size!==items.length){note.textContent='ادمجي الكمية للمنتج نفسه في بند واحد.';return;}
      const currencies=new Set(items.map(i=>available.find(p=>String(p.id)===i.product_id)?.currency));
      if(currencies.size!==1 || currencies.has(undefined)){note.textContent='سجّلي كل عملة في بيعة منفصلة.';return;}
      const signature=JSON.stringify(items.slice().sort((a,b)=>a.product_id.localeCompare(b.product_id)));
      if (pending && pending.signature!==signature) { note.textContent='في محاولة سابقة ما تأكدت. أعدي إرسال نفس البيانات أولًا حتى لا يتكرر التسجيل.'; return; }
      if (!pending) { if (!globalThis.crypto?.randomUUID) {note.textContent='التسجيل يحتاج اتصالًا آمنًا.';return;} pending={signature,key:crypto.randomUUID()}; }
      submit.disabled=true; note.textContent='جاري تسجيل البيع…';
      try {
        const sale=await rpc(client,'record_merchant_sale',{p_items:items,p_key:pending.key});
        if (!sale?.id || !sale.sale_number) throw Error('Missing receipt');
        pending=null; list.replaceChildren(); appendLine(); note.textContent=`تم تسجيل البيع رقم ${sale.sale_number}، بانتظار تأكيد الإدارة.`; void reloadHistory(true);
      } catch(e) {
        if (['22023','42501'].includes(e?.code)) { pending=null; note.textContent='لم يتم حفظ البيع. راجعي المنتج والكمية والسعر.'; }
        else note.textContent='لم أتأكد من الحفظ. أعيدي المحاولة بنفس البيانات، بدون تسجيل بيعة جديدة.';
      } finally { submit.disabled=false; }
    };
  }
  function exportRows(rows) {
    const cols=['sale_number','sale_type','source','status','store_name','provider_name','currency','total_amount','sale_at','item','quantity','unit_price','line_total'];
    const cell=value=>{const text=String(value??'');const guarded=/^\s*[=+@-]/.test(text)?"'"+text:text;return '"'+guarded.replace(/"/g,'""')+'"';};
    const data=rows.flatMap(r=>(r.items?.length?r.items:[{}]).map((i,index)=>({...r,item:i.description,quantity:i.quantity,unit_price:i.unit_price,line_total:i.line_total,total_amount:index===0?r.total_amount:''})));
    const payload='\uFEFF'+[cols.join(','),...data.map(r=>cols.map(k=>cell(r[k])).join(','))].join('\r\n');
    const url=URL.createObjectURL(new Blob([payload],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='sales-filtered.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function readOnlyCatalogFallback(client,kind,args){
    const limit=Math.max(1,Math.min(Number(args.p_limit)||20,100)),offset=Math.max(0,Number(args.p_offset)||0),search=String(args.p_search||'').trim();
    let query;
    if(kind==='stores'){
      query=client.from('merchants').select('id,business_name,verification_status,is_available,products(count)',{count:'exact'}).order('business_name',{ascending:true});
      if(search)query=query.ilike('business_name',`%${search}%`);
    }else{
      query=client.from('products').select('id,name,merchant_id,currency,merchants(business_name)',{count:'exact'}).order('name',{ascending:true});
      if(args.p_currency)query=query.eq('currency',args.p_currency);
      if(search)query=query.ilike('name',`%${search}%`);
    }
    const {data,error,count}=await query.range(offset,offset+limit-1);
    if(error)throw error;
    const rows=(data||[]).map(x=>kind==='stores'
      ? {id:x.id,name:x.business_name,product_count:Number(x.products?.[0]?.count||0),verification_status:x.verification_status,is_available:x.is_available,orders:0,units:0,currencies:[],last_sale:null}
      : {id:x.id,name:x.name,store_name:x.merchants?.business_name||'',product_count:null,orders:0,units:0,currencies:[],last_sale:null});
    return {total_count:Number(count??rows.length),rows,read_only_fallback:true};
  }
  function mountCatalog(container,client,filters){
    container.innerHTML=`<h2 class="text-lg font-extrabold">أداء المتاجر والمنتجات</h2><p class="text-xs">الأرقام تعتمد على عمليات البيع المسجّلة والمؤكدة أو المكتملة فقط. الضغط على واتساب وحده لا يُنشئ عملية بيع. المتجر أو المنتج بلا سجل مؤكد يظهر بصفر.</p><div class="grid grid-cols-2 sm:grid-cols-3 gap-2"><label class="text-sm">القائمة<select data-kind class="${field}"><option value="stores">المتاجر</option><option value="products">المنتجات</option></select></label><label class="text-sm">الترتيب<select data-sort class="${field}"><option value="units">الأكثر قطعًا</option><option value="orders">الأكثر عمليات</option><option value="value">الأعلى قيمة (عملة محددة)</option><option value="lowest">الأقل عمليات</option><option value="zero">صفر مبيعات مؤكدة</option></select></label><label class="text-sm">بحث في القائمة<input data-catalog-search maxlength="120" class="${field}"></label></div><button data-catalog-refresh class="${btn}">تحديث القائمة</button><p data-catalog-note role="status" class="text-sm"></p><section data-store-details class="mt-2 rounded-2xl border bg-white p-4 space-y-3" aria-live="polite"><p class="text-sm text-slate-600">اختاري متجراً لعرض بيانات التاجر وسجل عملياته ومنتجاته المباعة.</p></section><div data-catalog-rows class="space-y-2"></div><div class="flex gap-2"><button data-cprev class="rounded-xl border px-3 py-2">السابق</button><button data-cnext class="rounded-xl border px-3 py-2">التالي</button></div>`;
    const at=s=>container.querySelector(s),note=at('[data-catalog-note]'),rows=at('[data-catalog-rows]'),prev=at('[data-cprev]'),next=at('[data-cnext]');let seq=0,offset=0;const limit=20;
    async function load(reset=false){if(reset)offset=0;const ticket=++seq;prev.disabled=true;next.disabled=true;rows.replaceChildren();const f=filters()||{},sort=at('[data-sort]').value,kind=at('[data-kind]').value;
      if(sort==='value'&&!f.p_currency){note.textContent='حدّدي عملة واحدة في فلاتر المبيعات لعرض ترتيب القيمة.';return;}
      note.textContent='جاري تحميل القائمة…';
      try{
      let data;const catalogArgs={p_kind:kind,p_from:f.p_from??null,p_to:f.p_to??null,p_currency:f.p_currency??null,p_search:at('[data-catalog-search]').value.trim()||null,p_sort:sort,p_limit:limit,p_offset:offset};try{data=await rpc(client,'admin_sales_catalog',catalogArgs);}catch(error){const missing=error?.code==='PGRST202'||/could not find the function|schema cache/i.test(error?.message||'');if(!missing)throw error;data=await readOnlyCatalogFallback(client,kind,catalogArgs);}
        if(seq!==ticket||!container.isConnected)return;note.textContent=data.read_only_fallback?`عدد النتائج: ${number(data.total_count)} · قراءة فقط؛ دفتر المبيعات غير مفعّل على قاعدة البيانات الحالية.`:`عدد النتائج: ${number(data.total_count)}`;
        rows.innerHTML=(data.rows||[]).map(r=>`<article class="rounded-xl border bg-white p-3"><div class="flex flex-wrap items-start justify-between gap-2"><div><h3 class="font-bold">${safe(r.name)}${r.store_name?' · '+safe(r.store_name):''}</h3><p class="text-sm">${kind==='stores'?`${number(r.product_count)} منتج · ${safe(r.verification_status==='approved'?'معتمد':r.verification_status==='pending'?'قيد المراجعة':r.verification_status==='rejected'?'مرفوض':'اعتماد غير محدد')} / ${r.is_available?'متاح تقنيًا':'غير متاح تقنيًا'}`:''}</p><p class="text-sm">${data.read_only_fallback?'إحصاءات البيع غير متاحة قبل تفعيل دفتر المبيعات.':number(r.orders)+' عملية مؤكدة · '+number(r.units)+' قطعة · آخر بيع: '+safe(date(r.last_sale))}</p><p class="text-sm">${data.read_only_fallback?'لا تتوفر أرقام إيرادات في وضع القراءة فقط.':(r.currencies||[]).map(c=>money(c.gross_sales,c.currency)).join(' · ')||'صفر مبيعات مؤكدة ضمن الفلاتر.'}</p></div>${kind==='stores'?'<button type="button" data-store-detail="'+safe(r.id)+'" class="rounded-xl border px-3 py-2 text-sm font-bold">تفاصيل المتجر</button>':''}</div></article>`).join('')||'<p>لا توجد نتائج.</p>';rows.querySelectorAll('[data-store-detail]').forEach(b=>{b.onclick=()=>{const store=(data.rows||[]).find(x=>String(x.id)===b.dataset.storeDetail);if(store){if(data.read_only_fallback){const panel=at('[data-store-details]');panel.scrollIntoView({behavior:'smooth',block:'start'});panel.innerHTML=`<h3 class="font-bold">${safe(store.name)}</h3><p class="text-sm">${number(store.product_count)} منتج مسجل.</p><p class="text-sm">سجل المبيعات غير متاح حتى تفعيل دفتر المبيعات؛ لم تُجرَ أي كتابة على البيانات.</p>`;}else void loadStoreDetails(store);}};});prev.disabled=offset===0;next.disabled=offset+limit>=data.total_count;
      }catch{if(seq===ticket&&container.isConnected)note.textContent='تعذّر تحميل أداء المتاجر والمنتجات.';}}
    async function loadStoreDetails(store){
      const panel=at('[data-store-details]');if(!panel)return;panel.innerHTML='<p class="text-sm">جاري تحميل تفاصيل المتجر وسجل المبيعات…</p>';panel.scrollIntoView({behavior:'smooth',block:'start'});
      try{
        const [merchantResult,first]=await Promise.all([
          rpc(client,'admin_list_users',{p_type:'merchant'}).catch(()=>[]),
          client.from('sales_orders').select('id,sale_number,status,source,currency,total_amount,sale_at,sales_order_items(description,quantity,unit_price,line_total)',{count:'exact'}).eq('merchant_id',store.id).eq('sale_type','product').order('sale_at',{ascending:false}).range(0,199)
        ]);
        if(first.error)throw first.error;
        const orders=[...(first.data||[])];const total=Number(first.count||orders.length);
        for(let offset=200;offset<total;offset+=200){const page=await client.from('sales_orders').select('id,sale_number,status,source,currency,total_amount,sale_at,sales_order_items(description,quantity,unit_price,line_total)').eq('merchant_id',store.id).eq('sale_type','product').order('sale_at',{ascending:false}).range(offset,Math.min(offset+199,total-1));if(page.error)throw page.error;orders.push(...(page.data||[]));}
        const users=Array.isArray(merchantResult)?merchantResult:(merchantResult?.data||[]);const merchant=users.find(x=>String(x.merchant_id||'')===String(store.id));
        const confirmed=orders.filter(o=>['confirmed','completed'].includes(o.status));
        const pending=orders.filter(o=>['recorded','pending_confirmation'].includes(o.status));
        const rejected=orders.filter(o=>o.status==='rejected');const cancelled=orders.filter(o=>o.status==='cancelled');const refunded=orders.filter(o=>o.status==='refunded');
        const products=new Map();for(const o of confirmed)for(const item of (o.sales_order_items||[])){const key=String(item.description||'منتج')+'|'+String(o.currency||item.currency||'');const p=products.get(key)||{name:item.description||'منتج',currency:o.currency||item.currency||'',units:0,value:0};p.units+=Number(item.quantity||0);p.value+=Number(item.line_total||0);products.set(key,p);}
        const byCurrency=list=>{const m=new Map();for(const o of list){const c=o.currency||'—';m.set(c,(m.get(c)||0)+Number(o.total_amount||0));}return [...m].map(([currency,value])=>money(value,currency)).join(' · ')||'0';};
        const statusText=o=>({recorded:'مسجلة',pending_confirmation:'بانتظار التأكيد',confirmed:'مؤكدة',completed:'مكتملة',rejected:'مرفوضة',cancelled:'ملغاة',refunded:'مستردة'}[o.status]||safe(o.status));
        panel.innerHTML=`<div class="flex flex-wrap justify-between gap-2"><div><h3 class="text-lg font-extrabold">${safe(store.name)}</h3><p class="text-xs text-slate-600">معرّف المتجر: <bdi>${safe(store.id)}</bdi> · ${number(store.product_count)} منتج</p><p class="text-xs text-slate-600">حالة المتجر: ${safe(store.verification_status||'غير محددة')} · ${store.is_available?'متاح':'غير متاح'}</p></div><button type="button" data-close-store class="rounded-xl border px-3 py-2 text-sm">إغلاق التفاصيل</button></div><div class="grid grid-cols-2 sm:grid-cols-5 gap-2"><div class="rounded-xl border p-3"><b>${number(confirmed.length)}</b><p class="text-xs">عمليات مؤكدة/مكتملة</p><p class="text-xs">${byCurrency(confirmed)}</p></div><div class="rounded-xl border p-3"><b>${number(pending.length)}</b><p class="text-xs">معلقة</p><p class="text-xs">${byCurrency(pending)}</p></div><div class="rounded-xl border p-3"><b>${number(rejected.length)}</b><p class="text-xs">مرفوضة</p></div><div class="rounded-xl border p-3"><b>${number(cancelled.length)}</b><p class="text-xs">ملغاة</p></div><div class="rounded-xl border p-3"><b>${number(refunded.length)}</b><p class="text-xs">مستردة</p><p class="text-xs">${byCurrency(refunded)}</p></div></div><section class="rounded-xl bg-slate-50 p-3"><h4 class="font-bold">بيانات حساب التاجر</h4><p class="text-sm">${safe(merchant?.full_name||merchant?.merchant_name||store.name)}</p><p class="text-sm" dir="ltr">${safe(merchant?.email||'البريد غير متاح من مصدر الإدارة')}</p><p class="text-sm" dir="ltr">${safe(merchant?.phone||'الهاتف غير متاح من مصدر الإدارة')}</p></section><section><h4 class="font-bold">المنتجات التي باعت — المؤكدة والمكتملة فقط</h4><div class="space-y-2">${[...products.values()].sort((a,b)=>b.units-a.units).map(p=>`<div class="rounded-lg border p-2 text-sm flex flex-wrap justify-between gap-2"><b>${safe(p.name)}</b><span>${number(p.units)} قطعة · ${money(p.value,p.currency)}</span></div>`).join('')||'<p class="text-sm">لا توجد منتجات ذات مبيعات مؤكدة أو مكتملة.</p>'}</div></section><section><h4 class="font-bold">سجل عمليات البيع (${number(total)})</h4><div class="space-y-2">${orders.map(o=>`<article class="rounded-xl border p-3 text-sm"><div class="flex flex-wrap justify-between gap-2"><b>عملية <bdi>${safe(o.sale_number||o.id)}</bdi></b><span>${statusText(o)}</span></div><p class="text-xs text-slate-600">${safe(date(o.sale_at))} · مصدر التسجيل: ${safe(o.source==='whatsapp'?'تسجيل بيع تم عبر واتساب خارج المنصة':o.source||'غير محدد')}</p><ul class="mt-2 list-disc pr-5">${(o.sales_order_items||[]).map(i=>`<li>${safe(i.description)} — ${number(i.quantity)} × ${money(i.unit_price,o.currency)} = ${money(i.line_total,o.currency)}</li>`).join('')||'<li>لا توجد بنود مسجلة.</li>'}</ul><p class="mt-2 font-bold">الإجمالي: ${money(o.total_amount,o.currency)}</p></article>`).join('')||'<p class="text-sm">لا توجد عمليات بيع مسجلة لهذا المتجر.</p>'}</div></section>`;
        at('[data-close-store]').onclick=()=>{panel.innerHTML='<p class="text-sm text-slate-600">اختاري متجراً لعرض بيانات التاجر وسجل عملياته ومنتجاته المباعة.</p>';};
      }catch(e){panel.innerHTML='<p class="text-sm font-bold text-rose-700">تعذّر تحميل تفاصيل المتجر. تحققي من صلاحيات الإدارة واتصال قاعدة البيانات.</p>';}
    }
    prev.onclick=()=>{offset=Math.max(0,offset-limit);return load();};next.onclick=()=>{offset+=limit;return load();};at('[data-catalog-refresh]').onclick=()=>load(true);at('[data-kind]').onchange=()=>load(true);at('[data-sort]').onchange=()=>load(true);at('[data-catalog-search]').oninput=()=>load(true);
    return load;
  }
  async function renderAdminSales(body,client) {
    body.innerHTML=`<section class="space-y-4"><h2 class="text-xl font-extrabold">لوحة المبيعات</h2><p class="text-sm">تُحتسب المبيعات المؤكدة والمكتملة فقط في إجمالي المبيعات. الطلب عبر واتساب لا يُعد عملية بيع إلا بعد تسجيلها ومراجعتها. المبالغ مفصولة حسب العملة.</p><div data-sales-overview class="grid grid-cols-2 sm:grid-cols-4 gap-2"></div><div class="flex flex-wrap gap-2 items-end"><label class="text-sm">من<input data-start type="date" class="${field}"></label><label class="text-sm">إلى<input data-end type="date" class="${field}"></label></div><div class="grid grid-cols-2 sm:grid-cols-4 gap-2"><label class="text-sm">بحث<input data-search maxlength="120" placeholder="متجر، منتج، رقم بيع" class="${field}"></label><label class="text-sm">النوع<select data-type class="${field}"><option value="">الكل</option><option value="product">منتج</option><option value="service">خدمة</option></select></label><label class="text-sm">الحالة<select data-status class="${field}"><option value="">الكل</option>${Object.entries(statusLabels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label><label class="text-sm">العملة<input data-currency placeholder="SAR" maxlength="3" class="${field}"></label></div><div class="flex gap-2"><button data-refresh class="${btn}">تحديث</button><button data-export class="rounded-xl border px-3 py-2">تصدير النتائج</button></div><p data-alert role="status" aria-live="polite" class="text-sm font-bold"></p><div data-sales-summary class="flex gap-2 flex-wrap"></div><div data-sales-rows class="space-y-3"></div><div class="flex gap-3 items-center"><button data-prev class="rounded-xl border px-3 py-2">السابق</button><button data-next class="rounded-xl border px-3 py-2">التالي</button></div><section data-catalog class="rounded-2xl border p-4 space-y-3"></section></section>`;
    const root=body.firstElementChild,at=s=>root.querySelector(s),alert=at('[data-alert]'),limit=25;
    let offset=0,revision=0,filters=null,total=0;const refreshCatalog=mountCatalog(at('[data-catalog]'),client,()=>filters);
    function setFilters(){const a=at('[data-start]').value,b=at('[data-end]').value;const from=a?new Date(`${a}T00:00:00`):null,to=b?new Date(`${b}T00:00:00`):null;if(to)to.setDate(to.getDate()+1);if(from&&to&&from>=to)throw Error('range');const currency=at('[data-currency]').value.trim().toUpperCase();if(currency&&!/^[A-Z]{3}$/.test(currency))throw Error('currency');return{p_from:from?.toISOString()??null,p_to:to?.toISOString()??null,p_search:at('[data-search]').value.trim()||null,p_type:at('[data-type]').value||null,p_status:at('[data-status]').value||null,p_currency:currency||null};}
    async function loadOverview(base){
      const box=at('[data-sales-overview]');box.innerHTML='<p class="col-span-full text-sm">جاري تحميل ملخص المتاجر والمنتجات…</p>';
      try{
        const catalogArgs={p_from:base.p_from,p_to:base.p_to,p_currency:base.p_currency,p_search:null,p_limit:1,p_offset:0};
        const statusArgs={p_from:base.p_from,p_to:base.p_to,p_type:'product',p_currency:base.p_currency,p_search:null,p_limit:1,p_offset:0};
        const [stores,products,noStores,noProducts,recorded,pending,rejected,cancelled,refunded]=await Promise.all([
          rpc(client,'admin_sales_catalog',{...catalogArgs,p_kind:'stores',p_sort:'units'}),
          rpc(client,'admin_sales_catalog',{...catalogArgs,p_kind:'products',p_sort:'units'}),
          rpc(client,'admin_sales_catalog',{...catalogArgs,p_kind:'stores',p_sort:'zero'}),
          rpc(client,'admin_sales_catalog',{...catalogArgs,p_kind:'products',p_sort:'zero'}),
          rpc(client,'admin_sales_reports',{...statusArgs,p_status:'recorded'}),
          rpc(client,'admin_sales_reports',{...statusArgs,p_status:'pending_confirmation'}),
          rpc(client,'admin_sales_reports',{...statusArgs,p_status:'rejected'}),
          rpc(client,'admin_sales_reports',{...statusArgs,p_status:'cancelled'}),
          rpc(client,'admin_sales_reports',{...statusArgs,p_status:'refunded'})
        ]);
        const bestStore=(stores.rows||[]).find(x=>Number(x.units)>0),bestProduct=(products.rows||[]).find(x=>Number(x.units)>0);
        const confirmed=base.by_currency||[];const confirmedOps=confirmed.reduce((n,x)=>n+Number(x.operations||0),0),confirmedUnits=confirmed.reduce((n,x)=>n+Number(x.units||0),0);
        const confirmedValue=confirmed.map(x=>money(x.gross_sales,x.currency)).join(' · ')||'0';
        const cards=[
          ['إجمالي المبيعات المؤكدة',confirmedValue,`${number(confirmedOps)} عملية · ${number(confirmedUnits)} قطعة`],
          ['المتاجر',number(stores.total_count),'إجمالي المتاجر المسجلة'],
          ['أفضل متجر',bestStore?safe(bestStore.name):'لا توجد مبيعات مؤكدة',bestStore?`${number(bestStore.units)} قطعة مؤكدة`:'—'],
          ['الأكثر مبيعاً',bestProduct?safe(bestProduct.name):'لا توجد مبيعات مؤكدة',bestProduct?`${number(bestProduct.units)} قطعة مؤكدة`:'—'],
          ['المنتجات',number(products.total_count),'إجمالي المنتجات المسجلة'],
          ['متاجر بلا مبيعات مؤكدة',number(noStores.total_count),'ضمن الفترة والعملة المحددتين'],
          ['منتجات بلا مبيعات مؤكدة',number(noProducts.total_count),'ضمن الفترة والعملة المحددتين'],
          ['مبيعات معلقة',number(Number(recorded.total_count||0)+Number(pending.total_count||0)),'مسجلة أو بانتظار تأكيد الإدارة'],
          ['مرفوضة',number(rejected.total_count||0),'مرفوضة من الإدارة ولا تدخل في الإجمالي'],
          ['ملغاة',number(cancelled.total_count||0),'لا تدخل في إجمالي المبيعات'],
          ['مستردة',number(refunded.total_count||0),'لا تُحسب كمبيعات صافية مؤكدة']
        ];
        box.innerHTML=cards.map(c=>`<article class="rounded-xl border bg-white p-3"><p class="text-xs text-slate-600">${c[0]}</p><strong class="mt-1 block text-base">${c[1]}</strong><p class="mt-1 text-xs text-slate-500">${c[2]}</p></article>`).join('');
        try {
          const now=new Date(),monthStart=new Date(now.getFullYear(),now.getMonth(),1),nextMonth=new Date(now.getFullYear(),now.getMonth()+1,1),previousStart=new Date(now.getFullYear(),now.getMonth()-1,1);
          const monthArgs=(from,to)=>({p_from:from.toISOString(),p_to:to.toISOString(),p_type:null,p_status:null,p_currency:base.p_currency??null,p_search:null,p_limit:1,p_offset:0,p_export:false});
          const [thisMonth,lastMonth]=await Promise.all([
            rpc(client,'admin_sales_reports',monthArgs(monthStart,nextMonth)),
            rpc(client,'admin_sales_reports',monthArgs(previousStart,monthStart))
          ]);
          const indexByCurrency=data=>new Map((data.by_currency||[]).map(x=>[x.currency,x]));
          const currentMap=indexByCurrency(thisMonth),previousMap=indexByCurrency(lastMonth);
          const currencies=[...new Set([...currentMap.keys(),...previousMap.keys()])].sort();
          const monthRows=currencies.map(currency=>{
            const current=currentMap.get(currency)||{},previous=previousMap.get(currency)||{};
            const currentValue=Number(current.gross_sales||0),previousValue=Number(previous.gross_sales||0);
            const percent=previousValue>0?(currentValue-previousValue)/previousValue*100:null;
            const delta=percent!==null?((percent>=0?'+':'')+percent.toFixed(1)+'% مقارنة بالشهر السابق'):currentValue>0?'بدأت مبيعات هذا الشهر':'لا توجد مبيعات مؤكدة';
            return '<div class="rounded-xl border bg-white p-3"><p class="font-bold">'+safe(currency)+'</p><div class="mt-2 grid grid-cols-2 gap-2 text-sm"><div><span class="text-xs text-slate-500">هذا الشهر</span><p class="font-extrabold">'+money(currentValue,currency)+'</p><p class="text-xs text-slate-500">'+number(current.operations||0)+' عملية · '+number(current.units||0)+' قطعة</p></div><div><span class="text-xs text-slate-500">الشهر السابق</span><p class="font-bold">'+money(previousValue,currency)+'</p><p class="text-xs text-slate-500">'+number(previous.operations||0)+' عملية · '+number(previous.units||0)+' قطعة</p></div></div><p class="mt-2 text-xs font-bold">'+safe(delta)+'</p></div>';
          }).join('');
          box.insertAdjacentHTML('beforeend','<section class="col-span-full space-y-2"><h3 class="font-extrabold">مقارنة مبيعات الشهر الحالي بالشهر السابق</h3><div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">'+(monthRows||'<p class="text-sm">لا توجد مبيعات مؤكدة خلال الشهرين.</p>')+'</div></section>');
        } catch { box.insertAdjacentHTML('beforeend','<p class="col-span-full text-sm text-slate-500">تعذّر تحميل مقارنة الشهرين حالياً؛ بقية تقارير المبيعات متاحة.</p>'); }

      }catch{box.innerHTML='<p class="col-span-full text-sm font-bold text-rose-700">تعذّر تحميل ملخص المتاجر والمنتجات من قاعدة البيانات.</p>';}
    }
    async function refresh(reset=false){
      const ticket=++revision,rows=at('[data-sales-rows]'),summary=at('[data-sales-summary]');at('[data-prev]').disabled=true;at('[data-next]').disabled=true;at('[data-export]').disabled=true;total=0;
      if(reset){offset=0;try{filters=setFilters();}catch{alert.textContent='تحقّقي من الفترة أو رمز العملة.';rows.replaceChildren();summary.replaceChildren();return;}void refreshCatalog(true);}
      alert.textContent='جاري تحميل سجل المبيعات…';rows.replaceChildren();summary.replaceChildren();
      try{
        const data=await rpc(client,'admin_sales_reports',{...filters,p_limit:limit,p_offset:offset});
        if(ticket!==revision||!root.isConnected)return;
        void loadOverview(data);
        summary.innerHTML=(data.by_currency||[]).map(g=>`<div class="rounded-xl border p-3"><strong>قيمة مؤكدة أو مكتملة: ${money(g.gross_sales,g.currency)}</strong><p class="mt-1 text-xs">${number(g.operations)} عملية · ${number(g.units)} قطعة · ${number(g.cancelled)} ملغاة · ${number(g.refunded)} مستردة مسجّلة${g.refunded?` (${money(g.recorded_refund_total,g.currency)})`:''}</p></div>`).join('')||'<p class="text-sm">لا توجد مبيعات مؤكدة ضمن الفلاتر الحالية.</p>';
        alert.textContent=`إجمالي سجلات البيع: ${number(data.total_count)}`;total=data.total_count;at('[data-export]').disabled=total===0;
        rows.innerHTML=(data.rows||[]).map(r=>{const allowed=r.status==='completed'?['refunded']:r.status==='confirmed'?['completed','cancelled']:['recorded','pending_confirmation'].includes(r.status)&&r.items?.length?['confirmed','rejected','cancelled']:[];const labels={confirmed:'تأكيد تسجيل البيع',completed:'تسجيل اكتمال البيع',rejected:'رفض عملية البيع',cancelled:'تسجيل إلغاء البيع',refunded:'تسجيل استرداد تم خارج المنصة'};const actions=allowed.map(k=>`<button data-review="${k}" data-sale-id="${safe(r.id)}" class="${k==='confirmed'?btn:'rounded-xl border px-3 py-2 text-sm'}">${labels[k]}</button>`).join(' ');return saleCard(r,actions?`<div class="flex flex-wrap gap-2">${actions}</div>`:'');}).join('')||'<p>لا توجد عمليات بيع تطابق الفلاتر.</p>';
        at('[data-prev]').disabled=offset===0;at('[data-next]').disabled=offset+limit>=total;
        rows.querySelectorAll('[data-review]').forEach(b=>{b.onclick=async()=>{const action=b.dataset.review,id=b.dataset.saleId;if(!window.confirm('تغيير حالة هذا السجل؟ هذه الخطوة لا تحصّل أو ترد أي مبلغ.'))return;let reason=null;if(['rejected','cancelled','refunded'].includes(action)){reason=window.prompt('سبب التغيير، بدون بيانات شخصية:')?.trim()||null;if(!reason)return;}b.disabled=true;try{await rpc(client,'review_logged_sale',{p_order:id,p_action:action,p_reason:reason});await refresh();if(root.isConnected)alert.textContent+=' · تم تحديث حالة العملية.';}catch{b.disabled=false;if(root.isConnected)alert.textContent='تعذّر تحديث الحالة. لا تعيدي التسجيل قبل تحديث السجل.';}};});
      }catch{if(ticket===revision&&root.isConnected){alert.textContent='دفتر المبيعات غير مفعّل على قاعدة البيانات الحالية؛ يعرض القسم أدناه بيانات المتاجر والمنتجات قراءةً فقط.';const box=at('[data-sales-overview]');try{const [stores,products]=await Promise.all([client.from('merchants').select('id',{count:'exact',head:true}),client.from('products').select('id',{count:'exact',head:true})]);if(stores.error||products.error)throw(stores.error||products.error);box.innerHTML=`<article class="rounded-xl border p-3"><p class="text-xs">المتاجر المسجلة — قراءة فقط</p><strong class="text-xl">${number(stores.count||0)}</strong></article><article class="rounded-xl border p-3"><p class="text-xs">المنتجات المسجلة — قراءة فقط</p><strong class="text-xl">${number(products.count||0)}</strong></article><p class="col-span-full text-xs text-slate-500">لا تُعرض أرقام إيرادات أو مبيعات قبل تفعيل دفتر المبيعات.</p>`;}catch{box.innerHTML='<p class="col-span-full text-sm">تعذّر قراءة أعداد المتاجر والمنتجات.</p>';}}}
    }
    at('[data-refresh]').onclick=()=>refresh(true);at('[data-start]').onchange=()=>refresh(true);at('[data-end]').onchange=()=>refresh(true);at('[data-search]').onchange=()=>refresh(true);at('[data-type]').onchange=()=>refresh(true);at('[data-status]').onchange=()=>refresh(true);at('[data-currency]').onchange=()=>refresh(true);
    at('[data-export]').onclick=async()=>{at('[data-export]').disabled=true;const ticket=revision;try{const data=await rpc(client,'admin_sales_reports',{...filters,p_export:true});if(ticket!==revision||!root.isConnected)return;if(data.too_many){alert.textContent=`النتائج أكثر من ${number(data.limit)} عملية. ضيّقي الفترة أو أضيفي فلترًا للتصدير الكامل.`;return;}exportRows(data.rows||[]);}catch{if(ticket===revision&&root.isConnected)alert.textContent='تعذّر تصدير النتائج.';}finally{if(ticket===revision&&root.isConnected)at('[data-export]').disabled=total===0;}};
    at('[data-prev]').onclick=()=>{offset=Math.max(0,offset-limit);return refresh();};at('[data-next]').onclick=()=>{offset+=limit;return refresh();};
    await refresh(true);
  }
  window.LamsaSalesManagement={mountMerchantSales,renderAdminSales};
})();
