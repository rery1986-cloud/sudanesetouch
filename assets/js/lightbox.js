(function(){
  if (window.__lamsaLightbox) return; window.__lamsaLightbox = true;
  var box = null, prevOverflow = "";
  function close() {
    if (!box) return;
    box.remove(); box = null; document.body.style.overflow = prevOverflow;
    document.removeEventListener("keydown", onKey, true);
  }
  function onKey(e) { if (e.key === "Escape") close(); }
  function open(src, alt) {
    close();
    prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box = document.createElement("div");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "عرض الصورة كاملة");
    box.style.cssText = "position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483000;background:#140C09;display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center;-webkit-justify-content:center;justify-content:center;padding:16px;box-sizing:border-box;cursor:zoom-out;-webkit-tap-highlight-color:transparent";
    var im = document.createElement("div"); im.setAttribute("role", "img");
    im.setAttribute("aria-label", alt || "صورة"); 
    im.style.cssText = "width:100%;height:80%;background-repeat:no-repeat;background-position:center;background-size:contain;-webkit-background-size:contain;border-radius:12px;cursor:zoom-out"; im.style.backgroundImage = "url(\"" + String(src).replace(/"/g, "%22") + "\")";
    var x = document.createElement("button");
    x.type = "button"; x.textContent = "✕ إغلاق";
    x.style.cssText = "position:absolute;top:14px;left:14px;padding:10px 18px;border-radius:999px;background:#FBF7F2;color:#4A332A;font-weight:700;font-size:15px;border:0;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4)";
    box.appendChild(im); box.appendChild(x);
    box.addEventListener("click", function (e) { if (e.target !== im) close(); });
    im.addEventListener("click", close);
    document.body.appendChild(box);
    document.addEventListener("keydown", onKey, true);
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || t.tagName !== "IMG" || !t.src || box) return;
    if (t.closest("button, a, [role=dialog]")) return;
    var card = t.closest(".glass-card");
    if (!card) return;
    var sec = card.closest(".space-y-4");
    if (!sec) return;
    var h = sec.querySelector("h2");
    if (!h) return;
    var tx = h.textContent || "";
    if (h.id !== "provServices" && tx.indexOf("معرض الأعمال") < 0) return;
    e.preventDefault(); e.stopPropagation();
    open(t.currentSrc || t.src, t.alt);
  }, true);
})();