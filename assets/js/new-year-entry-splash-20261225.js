/* New Year 2027 homepage entry splash — isolated seasonal module. */
(function () {
  "use strict";
  var C = { start:new Date(2026,11,25).getTime(), end:new Date(2027,0,3).getTime(), key:"st_ny2027_entry_splash_closed", intent:"st_ny2027_entry_splash_intent", css:"assets/css/new-year-entry-splash-20261225.css", logo:"assets/logo.jpg", santa:"assets/seasons/new-year-2027/santa.png", sleigh:"assets/seasons/new-year-2027/sleigh-gifts.png" };
  function day(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function closed(){try{return localStorage.getItem(C.key)===day();}catch(e){return false;}}
  function mark(){try{localStorage.setItem(C.key,day());}catch(e){}}
  function home(){return location.pathname==="/"&&!new URLSearchParams(location.search).has("view");}
  function styles(done){if(document.querySelector("[data-ny-entry-css]")){done();return;}var l=document.createElement("link");l.rel="stylesheet";l.href=C.css;l.dataset.nyEntryCss="1";l.onload=done;l.onerror=function(){console.error("New Year splash CSS failed to load");};document.head.appendChild(l);}
  function mount(){
    if(!home()||closed()||document.querySelector(".st-ny-entry-overlay"))return;
    var o=document.createElement("div");o.className="st-ny-entry-overlay";o.dir="rtl";o.lang="ar";o.innerHTML=
      '<section class="st-ny-entry-card" role="dialog" aria-modal="true" aria-labelledby="stNyEntryTitle">'+
      '<button class="st-ny-entry-close" type="button" aria-label="إغلاق">×</button>'+
      '<img class="st-ny-entry-logo" src="'+C.logo+'" alt="سودانيز تاتش">'+
      '<p class="st-ny-entry-eyebrow">موسم رأس السنة ٢٠٢٧</p>'+
      '<h1 class="st-ny-entry-title" id="stNyEntryTitle" data-text="الحق عروض راس السنة">الحق عروض راس السنة</h1>'+
      '<div class="st-ny-entry-art" aria-hidden="true"><div class="st-ny-entry-art-item st-ny-entry-santa"><img src="'+C.santa+'" alt=""></div><div class="st-ny-entry-art-item st-ny-entry-sleigh"><img src="'+C.sleigh+'" alt=""></div></div>'+
      '<div class="st-ny-entry-actions"><button type="button" class="st-ny-entry-button st-ny-entry-primary" data-entry-action="offer">نزّل عرضك</button><button type="button" class="st-ny-entry-button st-ny-entry-secondary" data-entry-action="product">نزّل منتجاتك</button></div></section>';
    function key(e){if(e.key==="Escape")close();}
    function close(){mark();o.classList.add("st-ny-entry-closing");document.removeEventListener("keydown",key);setTimeout(function(){o.remove();},180);}
    o.addEventListener("click",function(e){if(e.target===o)close();});
    o.querySelector(".st-ny-entry-close").addEventListener("click",close);
    o.querySelectorAll("[data-entry-action]").forEach(function(b){b.addEventListener("click",function(){var a=b.dataset.entryAction;mark();try{sessionStorage.setItem(C.intent,a);}catch(e){}location.assign(a==="offer"?"/dashboard?view=add-ad":"/dashboard?view=add");});});
    document.addEventListener("keydown",key);
    o.querySelectorAll("img").forEach(function(img){img.addEventListener("error",function(){img.hidden=true;var p=img.closest(".st-ny-entry-art-item");if(p)p.classList.add("st-ny-entry-art-empty");},{once:true});});
    document.body.appendChild(o);o.querySelector(".st-ny-entry-close").focus({preventScroll:true});
  }
  function consume(){
    if(location.pathname!=="/dashboard")return;var a;try{a=sessionStorage.getItem(C.intent);}catch(e){return;}if(!a)return;
    var n=0,t=setInterval(function(){n++;var f=document.getElementById("merchantAddAdForm"),s=document.getElementById("mAdType");
      if(a==="offer"&&f&&s){s.value="general";sessionStorage.removeItem(C.intent);clearInterval(t);}
      else if(a==="product"&&document.getElementById("prodAddForm")){sessionStorage.removeItem(C.intent);clearInterval(t);}
      else if(n>=100)clearInterval(t);
    },250);
  }
  function init(){consume();if(!home())return;var now=Date.now();if(now<C.start||now>=C.end||closed())return;styles(mount);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();