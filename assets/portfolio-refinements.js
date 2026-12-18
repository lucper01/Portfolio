/* Progressive enhancement. The original links remain usable without this script. */
(() => {
  "use strict";
  const fr = () => document.documentElement.lang !== "en";
  const t = (a,b) => fr() ? a : b;
  const root = new URL("./", location.href);
  const local = path => new URL(path, root).href;
  const isOfficial = /\/(?:index\.html)?$/.test(location.pathname) && !/\/(?:preview|backups)\//.test(location.pathname);
  const hiddenPreviews = () => {
    try { return !!loadAccessibilitySettings().hideDocumentPreviews; } catch { return false; }
  };
  const make = (markup) => {
    const template = document.createElement("template");
    template.innerHTML = markup.trim();
    return template.content.firstElementChild;
  };
  let modal, opener, model, task, loading, token = 0, renderSerial = 0, resizeTimer;
  let pdfModule;
  function pdfjs() {
    if (!pdfModule) pdfModule = import(local("assets/pdfjs/pdf.min.mjs")).then(m => {
      m.GlobalWorkerOptions.workerSrc = local("assets/pdfjs/pdf.worker.min.mjs");
      return m;
    }).catch(error => { pdfModule = null; throw error; });
    return pdfModule;
  }
  function ensureModal() {
    if (modal) return modal;
    modal = make('<dialog class="portfolio-viewer" aria-labelledby="portfolio-viewer-title"><div class="portfolio-viewer-inner"><div class="portfolio-viewer-head"><h2 id="portfolio-viewer-title"></h2><button type="button" data-view="close" autofocus></button></div><div class="portfolio-viewer-tools"><button type="button" data-view="prev">‹</button><span class="portfolio-viewer-page" aria-live="polite"></span><button type="button" data-view="next">›</button><button type="button" data-view="minus">−</button><button type="button" data-view="fit"></button><button type="button" data-view="plus">+</button><a data-view="open" target="_blank" rel="noopener noreferrer"></a><a data-view="download" download></a></div><p class="portfolio-viewer-status" role="status"></p><div class="portfolio-viewer-stage" tabindex="0"></div></div></dialog>');
    document.body.append(modal);
    modal.addEventListener("click", event => {
      if (event.target === modal) { modal.close(); return; }
      const action = event.target.closest("button[data-view]")?.dataset.view;
      if (action === "close") { modal.close(); return; }
      if (!model || !action || !model.ready) return;
      if (action === "prev" && model.page > 1) model.page--;
      else if (action === "next" && model.page < model.pages) model.page++;
      else if (action === "plus") model.zoom = Math.min(3, model.zoom + .25);
      else if (action === "minus") model.zoom = Math.max(.75, model.zoom - .25);
      else if (action === "fit") model.zoom = 1;
      else return;
      draw();
    });
    modal.addEventListener("close", () => {
      token++; renderSerial++;
      task?.cancel(); task = null;
      if (loading) void loading.destroy().catch(() => {});
      loading = null; model = null;
      const caller = opener; opener = null;
      stage().replaceChildren();
      caller?.focus({preventScroll: true});
    });
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      if (modal.open && model?.ready) resizeTimer = setTimeout(draw, 140);
    });
    return modal;
  }
  const control = key => modal.querySelector('[data-view="' + key + '"]');
  const stage = () => modal.querySelector(".portfolio-viewer-stage");
  const status = value => {
    const el = modal.querySelector(".portfolio-viewer-status");
    el.textContent = value; el.hidden = !value;
  };
  function labels() {
    for (const [k, label] of Object.entries({
      close:t("Fermer ×","Close ×"), prev:t("Page précédente","Previous page"),
      next:t("Page suivante","Next page"), minus:t("Réduire","Zoom out"),
      plus:t("Agrandir","Zoom in"), fit:t("Ajuster","Fit"),
      open:t("Ouvrir l’original","Open original"), download:t("Télécharger","Download")
    })) {
      const el = control(k); el.setAttribute("aria-label",label); el.title = label;
      if (["close","fit","open","download"].includes(k)) el.textContent = label;
    }
    stage().setAttribute("aria-label",t("Zone d’aperçu","Preview area"));
  }
  function updateControls() {
    const pdf = model.kind === "pdf";
    const pageLabel = modal.querySelector(".portfolio-viewer-page");
    control("prev").hidden = !pdf; control("next").hidden = !pdf;
    pageLabel.hidden = !pdf;
    pageLabel.textContent = model.ready && pdf ? model.page + " / " + model.pages : "";
    control("prev").disabled = !model.ready || model.page <= 1;
    control("next").disabled = !model.ready || model.page >= model.pages;
    control("plus").disabled = !model.ready || model.zoom >= 3;
    control("minus").disabled = !model.ready || model.zoom <= .75;
    control("fit").disabled = !model.ready;
  }
  async function draw() {
    if (!model?.ready || !modal.open) return;
    const m = model, serial = ++renderSerial;
    task?.cancel(); task = null;
    updateControls();
    const availableWidth = Math.max(100, stage().clientWidth - 12);
    try {
      if (m.kind === "image") {
        const heightLimit = Math.max(100, window.innerHeight - 240);
        const ratio = Math.min(availableWidth / m.image.naturalWidth, heightLimit / m.image.naturalHeight, 1);
        m.image.style.width = Math.round(m.image.naturalWidth * ratio * m.zoom) + "px";
        stage().replaceChildren(m.image);
        status("");
        return;
      }
      const page = await m.doc.getPage(m.page);
      if (serial !== renderSerial || model !== m) return;
      const base = page.getViewport({scale:1});
      const scale = availableWidth / base.width * m.zoom;
      const viewport = page.getViewport({scale});
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(8e6 / (viewport.width * viewport.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
      canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
      canvas.style.width = Math.ceil(viewport.width) + "px";
      canvas.style.height = Math.ceil(viewport.height) + "px";
      canvas.setAttribute("role","img");
      canvas.setAttribute("aria-label",t("Page ","Page ") + m.page + " / " + m.pages + " : " + m.title);
      status(t("Actualisation de l’aperçu…","Rendering preview…"));
      task = page.render({canvas, canvasContext:canvas.getContext("2d"), viewport, transform:[dpr,0,0,dpr,0,0]});
      await task.promise;
      if (serial !== renderSerial || model !== m) return;
      stage().replaceChildren(canvas);
      status("");
    } catch (error) {
      if (serial !== renderSerial || model !== m || error?.name === "RenderingCancelledException") return;
      status(t("Aperçu indisponible. Vous pouvez ouvrir ou télécharger le document original.","Preview unavailable. Open or download the original document."));
    }
  }
  async function openPreview(url, title, source) {
    if (!("HTMLDialogElement" in window)) { window.open(url,"_blank","noopener"); return; }
    ensureModal();
    if (modal.open) return;
    const id = ++token;
    opener = source;
    const kind = /\.pdf$/i.test(new URL(url, location.href).pathname) ? "pdf" : "image";
    model = {kind, title, page:1, pages:1, zoom:1, ready:false};
    labels();
    modal.querySelector("h2").textContent = title;
    control("open").href = url; control("download").href = url;
    stage().replaceChildren();
    status(t("Chargement de l’aperçu…","Loading preview…"));
    updateControls();
    modal.showModal();
    try {
      if (kind === "pdf") {
        const [pdf, response] = await Promise.all([pdfjs(),fetch(url)]);
        if (!response.ok) throw Error("PDF unavailable");
        const data = await response.arrayBuffer();
        if (id !== token) return;
        loading = pdf.getDocument({data:new Uint8Array(data),useSystemFonts:true,useWasm:false,isEvalSupported:false});
        const doc = await loading.promise;
        if (id !== token) return;
        model.doc = doc; model.pages = doc.numPages;
      } else {
        const image = new Image();
        image.alt = title; image.src = url;
        await image.decode();
        if (id !== token) return;
        model.image = image;
      }
      model.ready = true;
      await draw();
    } catch (error) {
      if (id !== token) return;
      status(t("Aperçu indisponible. Vous pouvez ouvrir ou télécharger l’original.","Preview unavailable. Open or download the original."));
    }
  }
  document.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const element = event.target.closest(".portrait-link, .supervision-photo[role=button], .portrait-button[href$='.pdf'], [data-portfolio-preview], [data-doc-autolink].is-available");
    if (!element) return;
    const url = element.dataset.portfolioPreview || element.href || element.currentSrc || element.src;
    if (!url || new URL(url,location.href).origin !== location.origin) return;
    const doc = /\.pdf$/i.test(new URL(url,location.href).pathname) || element.hasAttribute("data-portfolio-preview") || element.hasAttribute("data-doc-autolink");
    if (doc && hiddenPreviews()) return;
    event.preventDefault();
    openPreview(url,element.dataset.previewTitle || element.dataset.docTitle || element.alt || element.querySelector("img")?.alt || element.textContent.trim(),element);
  });
  document.addEventListener("keydown",event => {
    const photo = event.target.closest?.(".supervision-photo[role=button]");
    if (photo && ["Enter"," "].includes(event.key)) {
      event.preventDefault(); openPreview(photo.currentSrc || photo.src,photo.alt,photo);
    }
  });
  window.portfolioEnhanceResearchDialog = dialog => {
    const wrap = dialog.querySelector(".research-lightbox-image-wrap");
    const img = wrap.querySelector("img");
    let tools = dialog.querySelector(".portfolio-research-tools");
    if (!tools) {
      tools = make('<div class="portfolio-research-tools"><button type="button" data-zoom="minus">−</button><button type="button" data-zoom="fit"></button><button type="button" data-zoom="plus">+</button><a target="_blank" rel="noopener noreferrer"></a></div>');
      wrap.before(tools);
      let zoom = 1;
      function fit() {
        wrap.classList.remove("portfolio-zoomed"); img.style.width = "";
        zoom = 1;
        tools.querySelector('[data-zoom="minus"]').disabled = true;
        tools.querySelector('[data-zoom="plus"]').disabled = false;
      }
      tools.addEventListener("click", event => {
        const action = event.target.closest("button")?.dataset.zoom;
        if (!action) return;
        if (action === "fit") { fit(); return; }
        zoom = Math.max(1,Math.min(3,zoom + (action === "plus" ? .25 : -.25)));
        if (zoom === 1) fit();
        else {
          const base = Math.min(wrap.clientWidth, img.naturalWidth || wrap.clientWidth, Math.max(100,window.innerHeight - 225) * (img.naturalWidth / img.naturalHeight || 1));
          wrap.classList.add("portfolio-zoomed"); img.style.width = Math.round(base * zoom) + "px";
          tools.querySelector('[data-zoom="minus"]').disabled = false;
          tools.querySelector('[data-zoom="plus"]').disabled = zoom >= 3;
        }
      });
      dialog.addEventListener("close",fit);
      img.addEventListener("load",() => { tools.querySelector("a").href = img.currentSrc || img.src; });
      fit();
    }
    for (const [key,label] of [["minus",t("Réduire","Zoom out")],["plus",t("Agrandir","Zoom in")],["fit",t("Ajuster","Fit")]]) {
      const button = tools.querySelector('[data-zoom="'+key+'"]');
      button.title = label; button.setAttribute("aria-label",label);
      if (key === "fit") button.textContent = label;
    }
    const original = tools.querySelector("a");
    original.textContent = t("Ouvrir l’original","Open original");
    original.href = img.currentSrc || img.src;
  };
  let offlineReady = false, offlineFailed = false;
  const notice = make('<div class="portfolio-offline-notice" role="status" hidden></div>');
  document.body.append(notice);
  const refreshOffline = () => {
    const node = document.querySelector("[data-offline-status]");
    if (node) node.textContent = offlineReady ? t("Disponible hors connexion sur cet appareil.","Available offline on this device.") :
      offlineFailed ? t("Mode hors connexion indisponible sur cet appareil.","Offline mode unavailable on this device.") :
      t("Préparation du mode hors connexion…","Preparing offline access…");
    notice.hidden = navigator.onLine || !offlineReady;
    notice.textContent = t("Hors connexion · contenu enregistré","Offline · saved content");
  };
  window.portfolioEnhanceRender = () => {
    document.querySelectorAll(".supervision-photo").forEach(photo => {
      photo.tabIndex = 0; photo.setAttribute("role","button");
      photo.setAttribute("aria-label", t("Agrandir : ","Enlarge: ") + photo.alt);
      photo.title = t("Agrandir la photo","Enlarge photo");
    });
    refreshOffline();
  };
  window.portfolioEnhanceRender();
  window.addEventListener("online",refreshOffline);
  window.addEventListener("offline",refreshOffline);
  if ("serviceWorker" in navigator && isOfficial) {
    navigator.serviceWorker.register(local("sw.js")).then(() => navigator.serviceWorker.ready).then(() => {
      offlineReady = true; refreshOffline();
    }).catch(() => { offlineFailed = true; refreshOffline(); });
    setTimeout(() => { if (!offlineReady) { offlineFailed = true; refreshOffline(); } },45000);
  } else { offlineFailed = true; refreshOffline(); }
})();

/* Keep the original navigation and listeners; relocate it outside the clipped hero on mobile. */
(() => {
  "use strict";
  const media = window.matchMedia("(max-width: 850px)");
  let nav, marker, toggle, links, backdrop;
  const isFr = () => document.documentElement.lang !== "en";
  const modalOpen = () => !!document.querySelector("dialog[open]");
  function closeCustomization() {
    const panel = document.querySelector("[data-accessibility-panel]");
    if (panel && !panel.hidden) {
      panel.hidden = true;
      document.querySelector("[data-accessibility-toggle]")?.setAttribute("aria-expanded", "false");
    }
  }
  function closeSearch() {
    if (document.querySelector("[data-search-panel].is-open") && typeof setSearchExpanded === "function") setSearchExpanded(false);
  }
  function setOpen(open, restoreFocus = false) {
    if (!nav?.classList.contains("mobile-nav-dock")) return;
    if (open) { closeCustomization(); closeSearch(); }
    nav.classList.toggle("open", open);
    document.body.classList.toggle("mobile-navigation-open", open);
    links.inert = !open; links.setAttribute("aria-hidden", String(!open));
    toggle.setAttribute("aria-expanded", String(open));
    const label = isFr() ? (open ? "Fermer le menu" : "Ouvrir le menu") : (open ? "Close menu" : "Open menu");
    toggle.setAttribute("aria-label",label);
    toggle.querySelector(".mobile-nav-label").textContent = open ? (isFr() ? "Fermer" : "Close") : "Menu";
    if (open) {
      const current = links.querySelector("a.active");
      if (current) {
        const offset = current.offsetTop - links.clientHeight / 2 + current.offsetHeight / 2;
        links.scrollTop = Math.max(0, offset);
      }
      toggle.focus({preventScroll:true});
    } else if (restoreFocus) toggle.focus({preventScroll:true});
  }
  function prepare() {
    const candidate = document.querySelector("nav.site-nav");
    if (!candidate) return;
    if (candidate !== nav) {
      document.body.classList.remove("mobile-navigation-open");
      nav = candidate; toggle = nav.querySelector("[data-nav-toggle]"); links = nav.querySelector(".nav-links");
      if (!toggle || !links) return;
      marker = document.createComment("Original desktop navigation position");
      nav.before(marker);
      links.id = "portfolio-mobile-nav-links";
      toggle.setAttribute("aria-controls",links.id);
      toggle.innerHTML = '<svg class="mobile-nav-open-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg><svg class="mobile-nav-close-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg><span class="mobile-nav-label">Menu</span>';
      backdrop = document.createElement("div");
      backdrop.className = "mobile-nav-backdrop"; backdrop.setAttribute("aria-hidden","true");
      nav.prepend(backdrop);
      backdrop.addEventListener("click",() => setOpen(false,true));
      toggle.addEventListener("click",event => {
        if (!media.matches) return;
        event.preventDefault(); event.stopImmediatePropagation();
        setOpen(!nav.classList.contains("open"),true);
      },true);
      links.addEventListener("click",event => {
        if (!media.matches || !event.target.closest("a")) return;
        setOpen(false,true);
      }, true);
    }
    if (media.matches) {
      if (!nav.classList.contains("mobile-nav-dock")) {
        nav.classList.add("mobile-nav-dock");
        document.getElementById("app").append(nav);
        setOpen(false);
      }
    } else if (nav.classList.contains("mobile-nav-dock")) {
      setOpen(false);
      nav.classList.remove("mobile-nav-dock"); marker.after(nav);
      links.inert = false; links.removeAttribute("aria-hidden");
      toggle.removeAttribute("aria-expanded");
    }
  }
  const previous = window.portfolioEnhanceRender;
  window.portfolioEnhanceRender = () => { previous?.(); prepare(); };
  prepare();
  media.addEventListener("change",prepare);
  document.addEventListener("click",event => {
    if (!media.matches) return;
    if (event.target.closest("[data-accessibility-toggle]")) { setOpen(false); closeSearch(); }
    else if (event.target.closest("[data-search-toggle]")) { setOpen(false); closeCustomization(); }
    else if (event.target.closest("[data-recruitment-mode-toggle], [data-open-recruitment], [data-back-to-top]")) setOpen(false);
  },true);
  document.addEventListener("keydown",event => {
    if (!media.matches || !nav?.classList.contains("open") || modalOpen()) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false,true); }
    else if (event.key === "Tab") {
      const focusable = [toggle, ...links.querySelectorAll("a[href]")];
      if (event.shiftKey && document.activeElement === focusable[0]) { event.preventDefault(); focusable.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); toggle.focus(); }
    }
  },true);
  // Recruitment can also be activated by deep links and other controls.
  new MutationObserver(() => {
    if (document.body.classList.contains("recruitment-mode") && nav?.classList.contains("open")) setOpen(false);
  }).observe(document.body,{attributes:true,attributeFilter:["class"]});
})();
