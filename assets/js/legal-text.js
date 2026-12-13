(() => {
  const esc = value => typeof window.esc === "function" ? window.esc(value) : String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const render = (key, source) => {
    const safeKey = source.DOCUMENT_KEYS.includes(key) ? key : "terms";
    const sections = source.DOCUMENT_SECTIONS[safeKey].map(section =>
      `<section><h2 class="text-xl font-extrabold mb-2">${esc(section.title)}</h2><ol class="list-decimal pr-6 space-y-2">${section.points.map(point => `<li>${esc(point).replace(/(\\[[^\\]]+\\])/g, '<mark style="background:#FFF3B0;color:#4A332A;font-weight:800;padding:0 .2em;border-radius:.25em">$1</mark>')}</li>`).join("")}</ol></section>`
    ).join("");
    const related = safeKey === "terms" ? source.DOCUMENT_KEYS.filter(k => k !== "terms") : safeKey === "privacy" ? ["returns"] : [];
    const relatedHtml = related.length ? `<nav aria-label="الوثائق القانونية الأخرى" style="display:flex;flex-wrap:wrap;gap:.6rem;margin-top:2rem;padding-top:1rem;border-top:1px solid #E8DACA">${related.map(k => `<button type="button" data-legal-related="${k}" style="color:#7A4A3D;font-weight:800;text-decoration:underline;cursor:pointer;background:none;border:0;padding:0">${esc(source.DOCUMENT_TITLES[k])}</button>`).join("")}</nav>` : "";
    return `<article class="max-w-4xl mx-auto px-4 py-8 md:py-12 text-right" dir="rtl" data-legal-document="${safeKey}"><div class="glass-card rounded-3xl p-6 md:p-10 border border-[#E8DACA]"><p class="text-xs font-bold text-[#B3746E] mb-2">Sudanese Touch – سودانيز تاتش</p><h1 class="text-3xl md:text-4xl font-extrabold text-[#4A332A] mb-3">${esc(source.DOCUMENT_TITLES[safeKey])}</h1><p class="text-sm font-bold text-[#735447] mb-2">${esc(source.DRAFT_NOTE)}</p><p class="text-xs font-bold text-[#735447] mb-4">الإصدار: ${esc(source.DOCUMENT_VERSIONS[safeKey])}</p><p class="text-sm leading-8 text-[#4A332A] mb-6">${esc(source.DOCUMENT_INTRODUCTIONS[safeKey])}</p>${source.ENGLISH_SUMMARIES[safeKey] ? `<section class="english" lang="en" dir="ltr" style="background:#EFE0C3;border:1px solid rgba(200,157,84,.65);border-radius:16px;padding:14px 16px;text-align:left;color:#4A332A;line-height:1.65;font-family:Arial,sans-serif;white-space:pre-line"><strong>English summary</strong><p>${esc(source.ENGLISH_SUMMARIES[safeKey])}</p></section>` : ""}<div class="space-y-7 text-sm leading-8 text-[#4A332A]">${sections}</div>${relatedHtml}</div></article>`;
  };
  import("./legal-documents.js").then(source => {
    const html = key => render(key, source);
    const open = key => {
      document.getElementById("lamsaLegalOverlay")?.remove();
      const overlay = document.createElement("div");
      overlay.id = "lamsaLegalOverlay";
      overlay.className = "fixed inset-0 z-[90] overflow-y-auto bg-[#4A332A]/60 p-3 sm:p-6";
      overlay.setAttribute("role", "dialog"); overlay.setAttribute("aria-modal", "true");
      overlay.innerHTML = `<div class="relative mx-auto max-w-5xl rounded-3xl bg-[#F8F1E9] shadow-2xl"><button type="button" id="lamsaLegalClose" class="absolute top-4 left-4 z-10 w-9 h-9 rounded-full bg-[#EFE0C3] text-[#4A332A] font-bold" aria-label="إغلاق النص">✕</button>${html(key)}</div>`;
      document.body.appendChild(overlay);
      document.getElementById("lamsaLegalClose").onclick = () => overlay.remove();
    };
    document.addEventListener("click", event => {
      const button = event.target.closest?.("[data-legal-related]");
      if (button) open(button.dataset.legalRelated);
    });
    window.LAMSA_LEGAL = { version: source.DOCUMENT_VERSIONS, draftNote: source.DRAFT_NOTE, sections: source.DOCUMENT_SECTIONS, titles: source.DOCUMENT_TITLES, keys: source.DOCUMENT_KEYS, html, open, documents: source.LEGAL_DOCUMENTS };
    document.dispatchEvent(new CustomEvent("lamsa-legal-ready"));
    if (typeof appState !== "undefined" && typeof renderMain === "function" && ["terms", "privacy"].includes(appState.route)) renderMain();
  }).catch(error => {
    console.error("Legal document source failed to load", error);
    window.LAMSA_LEGAL = null;
    document.dispatchEvent(new CustomEvent("lamsa-legal-error"));
  });
})();
