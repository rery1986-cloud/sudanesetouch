/* New Year 2027 homepage entry splash — isolated seasonal module. */
(function () {
  "use strict";
  var C = { start:new Date(2026,11,25).getTime(), end:new Date(2027,0,3).getTime(), key:"st_ny2027_entry_splash_closed", intent:"st_ny2027_entry_splash_intent", css:"assets/css/new-year-entry-splash-20261225.css", logo:"assets/logo.jpg", santa:"assets/seasons/new-year-2027/santa.png", sleigh:"assets/seasons/new-year-2027/sleigh-gifts.png" };
  function day(){var d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function closed(){try{return localStorage.getItem(C.key)===day();}catch(e){return false;}}
  function mark(){try{localStorage.setItem(C.key,day());}catch(e){}}
  function home(){return location.pathname==="/"&&!new URLSearchParams(location.search).has("view");}
  function styles(done,failed){if(document.querySelector("[data-ny-entry-css]")){done();return;}var l=document.createElement("link");l.rel="stylesheet";l.href=C.css;l.dataset.nyEntryCss="1";l.onload=done;l.onerror=function(){console.error("New Year splash CSS failed to load");if(failed)failed();};document.head.appendChild(l);}
  var welcomeGate=null;
  function gateWelcome(){
    if(!home()||Date.now()<C.start||Date.now()>=C.end||closed())return null;
    var pending=null,released=false,observer=null;
    function release(){
      if(released)return;released=true;
      if(observer)observer.disconnect();
      if(pending&&pending.isConnected===false)document.body.appendChild(pending);
      pending=null;
    }
    function capture(){
      if(released)return;
      var welcome=document.getElementById("welcomeSplash");
      if(welcome){pending=welcome;welcome.remove();}
    }
    observer=new MutationObserver(capture);
    observer.observe(document.body,{childList:true,subtree:true});
    capture();
    return release;
  }
  // Install before DOMContentLoaded so the legacy welcome handler cannot paint over the seasonal splash.
  if(home()&&Date.now()>=C.start&&Date.now()<C.end&&!closed())welcomeGate=gateWelcome();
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
    function close(){mark();o.classList.add("st-ny-entry-closing");document.removeEventListener("keydown",key);setTimeout(function(){o.remove();if(welcomeGate){welcomeGate();welcomeGate=null;}},180);}
    o.addEventListener("click",function(e){if(e.target===o)close();});
    o.querySelector(".st-ny-entry-close").addEventListener("click",close);
    o.querySelectorAll("[data-entry-action]").forEach(function(b){b.addEventListener("click",function(){var a=b.dataset.entryAction;mark();try{sessionStorage.setItem(C.intent,a);}catch(e){}location.assign(a==="offer"?"/dashboard?view=add-ad":"/dashboard?view=add");});});
    document.addEventListener("keydown",key);
    o.querySelectorAll("img").forEach(function(img){img.addEventListener("error",function(){img.hidden=true;var p=img.closest(".st-ny-entry-art-item");if(p)p.classList.add("st-ny-entry-art-empty");},{once:true});});
    document.body.appendChild(o);o.querySelector(".st-ny-entry-close").focus({preventScroll:true});
  }
  function consume(){
    var a;try{a=sessionStorage.getItem(C.intent);}catch(e){return;}if(!a)return;
    var done=false,observer=null,authSubscription=null;
    function cleanup(){
      if(observer)observer.disconnect();
      window.removeEventListener("pageshow",apply);
      window.removeEventListener("popstate",apply);
      window.removeEventListener("hashchange",apply);
      if(authSubscription&&authSubscription.unsubscribe)authSubscription.unsubscribe();
    }
    function apply(){
      if(done||location.pathname!=="/dashboard")return false;
      // A successful auth/claim flow can land on the dashboard home or store view.
      // Route to the requested dashboard view first; keep the intent until its form is ready.
      var targetView=a==="offer"?"add-ad":"add";
      var currentUrl=new URL(location.href);
      if(currentUrl.searchParams.get("view")!==targetView){
        currentUrl.searchParams.set("view",targetView);
        location.replace(currentUrl.pathname+currentUrl.search+currentUrl.hash);
        return false;
      }
      var ad=document.getElementById("merchantAddAdForm"),type=document.getElementById("mAdType"),product=document.getElementById("prodAddForm");
      if(a==="offer"&&ad&&type){type.value="general";type.dispatchEvent(new Event("change",{bubbles:true}));}
      else if(a==="product"&&product){var name=product.querySelector('input[name="name"]');if(name)name.focus({preventScroll:true});}
      else return false;
      done=true;try{sessionStorage.removeItem(C.intent);}catch(e){}
      cleanup();return true;
    }
    if(apply())return;
    if(typeof MutationObserver!=="undefined"){
      observer=new MutationObserver(apply);
      observer.observe(document.body,{childList:true,subtree:true});
    }
    window.addEventListener("pageshow",apply);
    window.addEventListener("popstate",apply);
    window.addEventListener("hashchange",apply);
    try{
      if(typeof supabaseClient!=="undefined"&&supabaseClient.auth&&supabaseClient.auth.onAuthStateChange){
        var subscription=supabaseClient.auth.onAuthStateChange(function(){apply();});
        authSubscription=subscription&&subscription.data&&subscription.data.subscription;
        if(done&&authSubscription&&authSubscription.unsubscribe)authSubscription.unsubscribe();
      }
    }catch(e){}
    // No expiry timer: the session intent remains until its matching form is actually ready.
  }
  function init(){consume();if(!home())return;var now=Date.now();if(now<C.start||now>=C.end||closed())return;styles(function(){mount();if(!document.querySelector(".st-ny-entry-overlay")&&welcomeGate){welcomeGate();welcomeGate=null;}},function(){if(welcomeGate){welcomeGate();welcomeGate=null;}});}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();