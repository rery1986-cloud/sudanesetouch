(() => {
  'use strict';
  const statusLabels = {recorded:'مسجلة',pending_confirmation:'بانتظار التأكيد',confirmed:'مؤكدة',completed:'مكتملة',cancelled:'ملغاة',refunded:'مستردة'};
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
        rows.innerHTML=(data.rows||[]).map(r=>saleCard(r)).join('')||'<p>لا مبيعات مسجلة حتى الآن.</p>';prev.disabled=offset===0;next.disabled=offset+limit>=data.total_count;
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
  function mountCatalog(container,client,filters){
    container.innerHTML=`<h2 class="text-lg font-extrabold">أداء المتاجر والمنتجات</h2><p class="text-xs">الترتيب حسب البيع المسجّل والمؤكد أو المكتمل فقط، وليس المشاهدات. عدم وجود سجل لا يثبت أن المتجر لم يبع. الفترة والعملة من فلاتر المبيعات.</p><div class="grid grid-cols-2 sm:grid-cols-3 gap-2"><label class="text-sm">القائمة<select data-kind class="${field}"><option value="stores">المتاجر</option><option value="products">المنتجات</option></select></label><label class="text-sm">الترتيب<select data-sort class="${field}"><option value="units">الأكثر قطعًا</option><option value="orders">الأكثر عمليات</option><option value="value">الأعلى قيمة (عملة محددة)</option><option value="lowest">الأقل عمليات</option><option value="zero">صفر مبيعات مسجّلة</option></select></label><label class="text-sm">بحث في القائمة<input data-catalog-search maxlength="120" class="${field}"></label></div><button data-catalog-refresh class="${btn}">تحديث القائمة</button><p data-catalog-note role="status" class="text-sm"></p><div data-catalog-rows class="space-y-2"></div><div class="flex gap-2"><button data-cprev class="rounded-xl border px-3 py-2">السابق</button><button data-cnext class="rounded-xl border px-3 py-2">التالي</button></div>`;
    const at=s=>container.querySelector(s),note=at('[data-catalog-note]'),rows=at('[data-catalog-rows]'),prev=at('[data-cprev]'),next=at('[data-cnext]');let seq=0,offset=0;const limit=20;
    async function load(reset=false){if(reset)offset=0;const ticket=++seq;prev.disabled=true;next.disabled=true;rows.replaceChildren();const f=filters()||{},sort=at('[data-sort]').value,kind=at('[data-kind]').value;
      if(sort==='value'&&!f.p_currency){note.textContent='حدّدي عملة واحدة في فلاتر المبيعات لعرض ترتيب القيمة.';return;}
      note.textContent='جاري تحميل القائمة…';
      try{const data=await rpc(client,'admin_sales_catalog',{p_kind:kind,p_from:f.p_from??null,p_to:f.p_to??null,p_currency:f.p_currency??null,p_search:at('[data-catalog-search]').value.trim()||null,p_sort:sort,p_limit:limit,p_offset:offset});
        if(seq!==ticket||!container.isConnected)return;note.textContent=`عدد النتائج: ${number(data.total_count)}`;
        rows.innerHTML=(data.rows||[]).map(r=>`<article class="rounded-xl border bg-white p-3"><h3 class="font-bold">${safe(r.name)}${r.store_name?' · '+safe(r.store_name):''}</h3><p class="text-sm">${kind==='stores'?`${number(r.product_count)} منتج · ${safe(r.verification_status==='approved'?'معتمد':r.verification_status==='pending'?'قيد المراجعة':r.verification_status==='rejected'?'مرفوض':'اعتماد غير محدد')} / ${r.is_available?'متاح تقنيًا':'غير متاح تقنيًا'}`:''}</p><p class="text-sm">${number(r.orders)} عملية · ${number(r.units)} قطعة · آخر بيع مسجّل: ${safe(date(r.last_sale))}</p><p class="text-sm">${(r.currencies||[]).map(c=>money(c.gross_sales,c.currency)).join(' · ')||'لا مبيعات مسجّلة ضمن الفلاتر.'}</p></article>`).join('')||'<p>لا توجد نتائج.</p>';prev.disabled=offset===0;next.disabled=offset+limit>=data.total_count;
      }catch{if(seq===ticket&&container.isConnected)note.textContent='تعذّر تحميل أداء المتاجر والمنتجات.';}}
    prev.onclick=()=>{offset=Math.max(0,offset-limit);return load();};next.onclick=()=>{offset+=limit;return load();};at('[data-catalog-refresh]').onclick=()=>load(true);at('[data-kind]').onchange=()=>load(true);at('[data-sort]').onchange=()=>load(true);
    return load;
  }
  async function renderAdminSales(body,client) {
    body.innerHTML=`<section class="space-y-4"><h2 class="text-xl font-extrabold">المبيعات المسجلة</h2><p class="text-sm">التأكيد مراجعة للسجل وليس تحصيلًا للدفع. المبالغ معروضة لكل عملة على حدة.</p><div class="flex flex-wrap gap-2 items-end"><label class="text-sm">من<input data-start type="date" class="${field}"></label><label class="text-sm">إلى<input data-end type="date" class="${field}"></label></div><div class="grid grid-cols-2 sm:grid-cols-4 gap-2"><label class="text-sm">بحث<input data-search maxlength="120" placeholder="متجر، منتج، رقم بيع" class="${field}"></label><label class="text-sm">النوع<select data-type class="${field}"><option value="">الكل</option><option value="product">منتج</option><option value="service">خدمة</option></select></label><label class="text-sm">الحالة<select data-status class="${field}"><option value="">الكل</option>${Object.entries(statusLabels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label><label class="text-sm">العملة<input data-currency placeholder="SAR" maxlength="3" class="${field}"></label></div><div class="flex gap-2"><button data-refresh class="${btn}">تحديث</button><button data-export class="rounded-xl border px-3 py-2">تصدير النتائج</button></div><p data-alert role="status" aria-live="polite" class="text-sm font-bold"></p><div data-sales-summary class="flex gap-2 flex-wrap"></div><div data-sales-rows class="space-y-3"></div><div class="flex gap-3 items-center"><button data-prev class="rounded-xl border px-3 py-2">السابق</button><button data-next class="rounded-xl border px-3 py-2">التالي</button></div><section data-catalog class="rounded-2xl border p-4 space-y-3"></section></section>`;
    const root=body.firstElementChild, at=s=>root.querySelector(s), alert=at('[data-alert]');
    const limit=25; let offset=0, revision=0, filters=null, total=0; const refreshCatalog=mountCatalog(at('[data-catalog]'),client,()=>filters);
    function setFilters(){
      const a=at('[data-start]').value,b=at('[data-end]').value;
      const start=a ? new Date(`${a}T00:00:00`) : null, end=b ? new Date(`${b}T00:00:00`) : null;
      if(end)end.setDate(end.getDate()+1);
      if(start&&end&&start>=end)throw Error('range');
      const currency=at('[data-currency]').value.trim().toUpperCase(); if(currency&&!/^[A-Z]{3}$/.test(currency))throw Error('currency');
      return {p_from:start?.toISOString()??null,p_to:end?.toISOString()??null,p_search:at('[data-search]').value.trim()||null,p_type:at('[data-type]').value||null,p_status:at('[data-status]').value||null,p_currency:currency||null};
    }
    async function refresh(reset=false){
      const ticket=++revision, rows=at('[data-sales-rows]'), summary=at('[data-sales-summary]');
      at('[data-prev]').disabled=true; at('[data-next]').disabled=true; at('[data-export]').disabled=true; total=0;
      if(reset){offset=0;try{filters=setFilters();}catch{alert.textContent='تحقّقي من الفترة أو رمز العملة.';rows.replaceChildren();summary.replaceChildren();return;}void refreshCatalog(true);}
      alert.textContent='جاري تحميل سجل المبيعات…'; rows.replaceChildren(); summary.replaceChildren();
      try{
        const data=await rpc(client,'admin_sales_reports',{...filters,p_limit:limit,p_offset:offset});
        if(ticket!==revision||!root.isConnected)return;
        summary.innerHTML=(data.by_currency||[]).map(g=>`<div class="rounded-xl border p-3"><strong>قيمة مؤكدة أو مكتملة: ${money(g.gross_sales,g.currency)}</strong><p class="mt-1 text-xs">${number(g.operations)} عملية · ${number(g.units)} قطعة · ${number(g.cancelled)} ملغاة · ${number(g.refunded)} مستردة مسجّلة${g.refunded ? ` (${money(g.recorded_refund_total,g.currency)})` : ''}</p></div>`).join('');
        alert.textContent=`إجمالي السجلات: ${number(data.total_count)}`;
        total=data.total_count;at('[data-export]').disabled=total===0;
        rows.innerHTML=(data.rows||[]).map(r=>{
          const allowed=r.status==='completed'?['refunded']:r.status==='confirmed'?['completed','cancelled']:['recorded','pending_confirmation'].includes(r.status)&&r.items?.length?['confirmed','cancelled']:[];
          const labels={confirmed:'تأكيد تسجيل البيع',completed:'تسجيل اكتمال البيع',cancelled:'تسجيل إلغاء البيع',refunded:'تسجيل استرداد تم خارج المنصة'};
          const actions=allowed.map(k=>`<button data-review="${k}" data-sale-id="${safe(r.id)}" class="${k==='confirmed'?btn:'rounded-xl border px-3 py-2 text-sm'}">${labels[k]}</button>`).join(' ');
          return saleCard(r,actions ? `<div class="flex flex-wrap gap-2">${actions}</div>`:'');
        }).join('')||'<p>لا مبيعات مسجلة تطابق الفلاتر.</p>';
        at('[data-prev]').disabled=offset===0; at('[data-next]').disabled=offset+limit>=total;
        rows.querySelectorAll('[data-review]').forEach(b=>{b.onclick=async()=>{
          const action=b.dataset.review,id=b.dataset.saleId;
          if(!window.confirm('تغيير حالة هذا السجل؟ هذه الخطوة لا تحصّل أو ترد أي مبلغ.'))return;
          let reason=null;if(['cancelled','refunded'].includes(action)){reason=window.prompt('سبب التغيير، بدون بيانات شخصية:')?.trim()||null;if(!reason)return;}
          b.disabled=true;
          try{await rpc(client,'review_logged_sale',{p_order:id,p_action:action,p_reason:reason}); await refresh(); if(ticket+1===revision&&root.isConnected)alert.textContent+=action==='confirmed'?' · تم تأكيد العملية.':' · تم تحديث حالة العملية.';}
          catch{b.disabled=false;if(root.isConnected)alert.textContent='تعذّر تحديث الحالة. لا تعيدي التسجيل قبل تحديث السجل.';}
        };});
      }catch{if(ticket===revision&&root.isConnected)alert.textContent='تعذّر تحميل سجل المبيعات.';}
    }
    at('[data-refresh]').onclick=()=>refresh(true);
    at('[data-export]').onclick=async()=>{
      at('[data-export]').disabled=true;const ticket=revision;
      try{const data=await rpc(client,'admin_sales_reports',{...filters,p_export:true});if(ticket!==revision||!root.isConnected)return;
        if(data.too_many){alert.textContent=`النتائج أكثر من ${number(data.limit)} عملية. ضيّقي الفترة أو أضيفي فلترًا للتصدير الكامل.`;return;}
        exportRows(data.rows||[]);
      }catch{if(ticket===revision&&root.isConnected)alert.textContent='تعذّر تصدير النتائج.';}
      finally{if(ticket===revision&&root.isConnected)at('[data-export]').disabled=total===0;}
    };
    at('[data-prev]').onclick=()=>{offset=Math.max(0,offset-limit);return refresh();};
    at('[data-next]').onclick=()=>{offset+=limit;return refresh();};
    await refresh(true);
  }
  window.LamsaSalesManagement={mountMerchantSales,renderAdminSales};
})();
