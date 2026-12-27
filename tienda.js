/* ===== Tienda HolaTap: carrito, compra con Stripe y regreso del pago =====
   El carrito vive en este navegador (localStorage) y los logos en IndexedDB, así que
   se conserva al cambiar de página. Al pagar, la función holatap-checkout de Supabase
   crea el pedido (platform = "holatap"), recibe los logos y abre Stripe Checkout.
   Los precios de aquí son solo para mostrar: lo que se cobra lo decide el servidor. */
(() => {
  const API = "https://ejhkjyofrazyxtxkohfo.supabase.co/functions/v1/holatap-checkout";
  const API_KEY = "sb_publishable_ribBhkoG7aMUFCYPdTz31A_771e34uJ";
  const CART_KEY = "holatapCart";
  const PENDING_KEY = "holatapPendingOrder";
  const MAX_FILE = 10 * 1024 * 1024;
  // Formatos que acepta la cubeta order-files de Supabase. El tipo se decide por la
  // extensión (los navegadores a veces lo mandan vacío o distinto, p. ej. en .ai).
  const FILE_TYPES = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    ai: "application/postscript",
    eps: "application/postscript",
  };
  const fileType = (name) => FILE_TYPES[String(name || "").split(".").pop().toLowerCase()] || null;
  const fileProblem = (f) =>
    !f ? null
    : !fileType(f.name) ? "Ese formato no lo podemos recibir. Usa PNG, JPG, SVG, PDF, AI o EPS (o envíalo después del pago)."
    : f.size > MAX_FILE ? "Ese archivo pesa más de 10 MB. Elige uno más ligero o envíalo después."
    : null;
  let busy = false; // pago en preparación

  // Raíz del sitio (funciona igual en / y en /blog/)
  const ROOT = (() => {
    const s = document.querySelector('script[src$="tienda.js"]');
    return s ? new URL(".", s.src).href : new URL("/", location.href).href;
  })();
  const url = (path) => ROOT + path;

  // Precio por pieza según el total de piezas de ese producto en el carrito.
  const PRODUCTS = {
    pvc: {
      name: "Tarjeta NFC en PVC",
      page: "tarjeta-nfc.html",
      img: "assets/producto1pvc.webp",
      quote: "Tarjeta digital NFC (PVC)",
      compare: 1149, // precio regular por pieza
      max: 999, // tope técnico por pedido; equipos grandes también pueden cotizar
      tiers: [
        [5, 549],
        [2, 649],
        [1, 799],
      ],
      logo: true,
    },
    metal: {
      name: "Tarjeta NFC metálica",
      page: "tarjeta-metalica.html",
      img: "assets/producto1metal.webp",
      quote: "Tarjeta NFC metálica",
      compare: 1599,
      max: 999, // tope técnico por pedido; equipos grandes también pueden cotizar
      tiers: [
        [5, 749],
        [2, 849],
        [1, 1099],
      ],
      logo: true,
    },
    google: {
      name: "Tarjeta NFC para reseñas de Google",
      page: "tarjeta-resenas-google.html",
      img: "assets/google-nfc.webp",
      quote: "Tarjeta de reseñas de Google",
      compare: 899,
      max: 999,
      tiers: [
        [10, 200],
        [5, 260],
        [2, 374],
        [1, 549],
      ],
      logo: false,
    },
  };

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const money = (n) => "$" + Number(n).toLocaleString("es-MX");
  const esc = (v) =>
    String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const unitPrice = (id, total) => PRODUCTS[id].tiers.find(([min]) => total >= min)[1];
  const nextTier = (id, total) => {
    const better = [...PRODUCTS[id].tiers].reverse().find(([min]) => min > total);
    return better && better[0] <= PRODUCTS[id].max ? better : null;
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const ICON = {
    bag: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/></svg>',
    x: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    lock: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    check: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  };

  /* ---------- Logos guardados en el navegador (IndexedDB) ---------- */
  let dbp;
  const db = () =>
    (dbp ||= new Promise((ok, ko) => {
      if (!("indexedDB" in window)) return ko(new Error("sin IndexedDB"));
      const r = indexedDB.open("holatapCartFiles", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("files");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    }));
  const store = async (mode, fn) => {
    const d = await db();
    return new Promise((ok, ko) => {
      const tx = d.transaction("files", mode);
      const req = fn(tx.objectStore("files"));
      tx.oncomplete = () => ok(req && req.result);
      tx.onerror = () => ko(tx.error);
    });
  };
  const saveFile = (id, f) => store("readwrite", (s) => s.put(f, id)).then(() => true, () => false);
  const loadFile = (id) => store("readonly", (s) => s.get(id)).catch(() => null);
  const dropFile = (id) => store("readwrite", (s) => s.delete(id)).catch(() => null);
  const clearFiles = () => store("readwrite", (s) => s.clear()).catch(() => null);

  /* ---------- Carrito ---------- */
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
      return Array.isArray(v) ? v.filter((i) => PRODUCTS[i.product] && i.qty > 0) : [];
    } catch {
      return [];
    }
  };
  const write = (items) => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
    } catch {
      /* sin almacenamiento: el carrito vive solo en esta página */
    }
    render();
  };
  const totalsOf = (items) =>
    items.reduce((t, i) => ((t[i.product] = (t[i.product] || 0) + i.qty), t), {});
  const summary = (items = read()) => {
    const totals = totalsOf(items);
    const lines = items.map((i) => {
      const unit = unitPrice(i.product, totals[i.product]);
      return { ...i, unit, line: unit * i.qty };
    });
    return {
      lines,
      totals,
      count: items.reduce((n, i) => n + i.qty, 0),
      total: lines.reduce((n, l) => n + l.line, 0),
      over: Object.entries(totals).filter(([id, n]) => n > PRODUCTS[id].max).map(([id]) => id),
    };
  };

  const add = async ({ product, qty, file = null, reviewLink = "", notes = "" }) => {
    const items = read();
    const logo = file ? { name: file.name, size: file.size, type: file.type } : null;
    const same = items.find(
      (i) =>
        i.product === product &&
        (i.logo?.name || "") === (logo?.name || "") &&
        (i.reviewLink || "") === reviewLink &&
        (i.notes || "") === notes
    );
    if (same) {
      same.qty += qty;
    } else {
      const id = newId();
      const stored = file ? await saveFile(id, file) : false;
      // Si el navegador no deja guardar el archivo, el logo se pide después.
      items.push({ id, product, qty, logo: stored ? logo : null, logoLost: Boolean(file && !stored), reviewLink, notes });
    }
    write(items);
  };
  const setQty = (id, qty) => {
    const items = read();
    const it = items.find((i) => i.id === id);
    if (!it) return;
    if (qty <= 0) return remove(id);
    it.qty = Math.min(qty, PRODUCTS[it.product].max);
    write(items);
  };
  const remove = (id) => {
    dropFile(id);
    write(read().filter((i) => i.id !== id));
  };

  /* ---------- Cajón del carrito ---------- */
  const drawer = document.createElement("dialog");
  drawer.className = "cart-drawer";
  drawer.setAttribute("aria-labelledby", "cart-title");
  drawer.innerHTML = `
    <div class="cart-head">
      <h2 id="cart-title">Tu carrito</h2>
      <button class="close" type="button" data-cart-close aria-label="Cerrar carrito">${ICON.x}</button>
    </div>
    <div class="cart-body" data-cart-body></div>
    <div class="cart-foot" data-cart-foot>
      <div class="cart-row"><span>Subtotal</span><b data-cart-subtotal></b></div>
      <div class="cart-row cart-save" data-cart-save-row><span>Ahorras</span><b data-cart-save></b></div>
      <div class="cart-row"><span>Envío</span><b>Gratis a todo México</b></div>
      <div class="cart-row cart-total"><span>Total</span><b data-cart-total></b></div>
      <p class="cart-notice" data-cart-notice role="alert" hidden></p>
      <button class="btn lg cart-pay" type="button" data-checkout>${ICON.lock} Pagar de forma segura</button>
      <p class="cart-fine">Pagas en Stripe con tarjeta de crédito o débito y los métodos que muestre la página de pago. Antes de producir te contactamos para confirmar tu diseño.</p>
    </div>`;
  document.body.append(drawer);

  const body = $("[data-cart-body]", drawer);
  const foot = $("[data-cart-foot]", drawer);
  const notice = $("[data-cart-notice]", drawer);

  const lineHtml = (l, s) => {
    const p = PRODUCTS[l.product];
    const total = s.totals[l.product];
    const next = nextTier(l.product, total);
    const details = [];
    if (p.logo) {
      details.push(
        l.logo
          ? `Logo: ${esc(l.logo.name)}`
          : l.logoLost
            ? "Logo: no se pudo guardar, te lo pedimos después"
            : "Logo: nos lo envías después del pago"
      );
    }
    if (l.product === "google") details.push(l.reviewLink ? `Enlace: ${esc(l.reviewLink)}` : "Enlace de reseñas: te lo pedimos después");
    if (l.notes) details.push(esc(l.notes).replace(/\n/g, " · "));
    return `
      <li class="cart-line" data-id="${esc(l.id)}">
        <a class="cart-img" href="${url(p.page)}" tabindex="-1" aria-hidden="true"><img src="${url(p.img)}" alt="" width="1300" height="1000" loading="lazy"></a>
        <div class="cart-info">
          <a class="cart-name" href="${url(p.page)}">${esc(p.name)}</a>
          <p class="cart-detail">${details.join("<br>")}</p>
          <div class="cart-ctrl">
            <div class="stepper sm">
              <button type="button" data-step="-1" aria-label="Quitar una pieza">−</button>
              <input type="number" inputmode="numeric" min="1" max="${p.max}" value="${l.qty}" aria-label="Cantidad de ${esc(p.name)}" data-line-qty>
              <button type="button" data-step="1" aria-label="Agregar una pieza" ${total >= p.max ? "disabled" : ""}>+</button>
            </div>
            <button class="cart-remove" type="button" data-remove>Quitar</button>
          </div>
          ${next ? `<p class="cart-tip">Con ${next[0] - total} más pagas ${money(next[1])} por pieza</p>` : ""}
        </div>
        <div class="cart-price"><b>${money(l.line)}</b><small><s>${money(p.compare)}</s> ${money(l.unit)} c/u</small></div>
      </li>`;
  };

  const render = () => {
    const s = summary();
    $$("[data-cart-count]").forEach((el) => {
      el.textContent = s.count;
      el.hidden = s.count === 0;
    });
    $$("[data-cart-open]").forEach((b) =>
      b.setAttribute("aria-label", s.count ? `Abrir carrito, ${s.count} ${s.count === 1 ? "pieza" : "piezas"}` : "Abrir carrito")
    );
    if (!s.lines.length) {
      body.innerHTML = `
        <div class="cart-empty">
          ${ICON.bag}
          <p>Tu carrito está vacío.</p>
          <a class="btn" href="${url("catalogo.html")}">Ver tarjetas</a>
        </div>`;
      foot.hidden = true;
      return;
    }
    foot.hidden = false;
    body.innerHTML = `<ul class="cart-lines">${s.lines.map((l) => lineHtml(l, s)).join("")}</ul>`;
    $("[data-cart-subtotal]", drawer).textContent = money(s.total) + " MXN";
    $("[data-cart-total]", drawer).textContent = money(s.total) + " MXN";
    const saved = s.lines.reduce((n, l) => n + (PRODUCTS[l.product].compare - l.unit) * l.qty, 0);
    $("[data-cart-save]", drawer).textContent = "−" + money(saved) + " MXN";
    $("[data-cart-save-row]", drawer).hidden = saved <= 0;
    const pay = $("[data-checkout]", drawer);
    if (s.over.length) {
      const id = s.over[0];
      const p = PRODUCTS[id];
      notice.innerHTML = `Para más de ${p.max} piezas de ${esc(p.name.toLowerCase())} te damos precio especial. <button class="link" type="button" data-quote="${esc(p.quote)}" data-qty="10 o más">Solicitar cotización</button>`;
      notice.hidden = false;
      pay.disabled = true;
    } else if (!busy) {
      if (notice.dataset.kind !== "error") notice.hidden = true;
      pay.disabled = false;
    }
  };

  const openCart = () => {
    render();
    if (!drawer.open) drawer.showModal();
  };
  const closeCart = () => drawer.open && drawer.close();

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-cart-open]")) {
      e.preventDefault();
      openCart();
    }
  });
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer || e.target.closest("[data-cart-close]")) return closeCart();
    // La cotización abre su propio diálogo: cerramos el carrito primero
    if (e.target.closest("[data-quote]")) return closeCart();
    const line = e.target.closest(".cart-line");
    if (!line) return;
    const it = read().find((i) => i.id === line.dataset.id);
    if (!it) return;
    const step = e.target.closest("[data-step]");
    if (step) setQty(it.id, it.qty + Number(step.dataset.step));
    if (e.target.closest("[data-remove]")) remove(it.id);
  });
  drawer.addEventListener("change", (e) => {
    const input = e.target.closest("[data-line-qty]");
    if (!input) return;
    const id = input.closest(".cart-line").dataset.id;
    setQty(id, Math.max(1, parseInt(input.value, 10) || 1));
  });
  // Otro tab cambió el carrito
  window.addEventListener("storage", (e) => e.key === CART_KEY && render());
  // Página precargada o restaurada desde el historial: el carrito pudo cambiar mientras tanto.
  const resync = () => window.dispatchEvent(new StorageEvent("storage", { key: CART_KEY }));
  document.addEventListener("prerenderingchange", resync);
  window.addEventListener("pageshow", (e) => e.persisted && resync());

  /* ---------- Pago ---------- */
  const utm = () => {
    const q = new URLSearchParams(location.search);
    const out = {};
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"].forEach((k) => {
      if (q.get(k)) out[k] = q.get(k).slice(0, 200);
    });
    try {
      const saved = JSON.parse(sessionStorage.getItem("holatapUtm") || "null");
      if (Object.keys(out).length) sessionStorage.setItem("holatapUtm", JSON.stringify(out));
      else if (saved) return saved;
    } catch {}
    return Object.keys(out).length ? out : null;
  };
  utm(); // guarda los UTM de la página de llegada

  const showError = (html) => {
    notice.innerHTML = html;
    notice.dataset.kind = "error";
    notice.hidden = false;
  };

  $("[data-checkout]", drawer).addEventListener("click", async (e) => {
    if (busy) return;
    const s = summary();
    if (!s.lines.length || s.over.length) return;
    const btn = e.currentTarget;
    const label = btn.innerHTML;
    busy = true;
    btn.disabled = true;
    notice.hidden = true;
    delete notice.dataset.kind;
    btn.innerHTML = '<span class="spin" aria-hidden="true"></span> Preparando tu pago seguro…';
    try {
      const items = read();
      const files = await Promise.all(items.map((i) => (i.logo ? loadFile(i.id) : null)));
      const payload = {
        items: items.map((i, n) => ({
          product: i.product,
          qty: i.qty,
          file: files[n] && fileType(i.logo.name) ? { name: i.logo.name, size: files[n].size, type: fileType(i.logo.name) } : null,
          reviewLink: i.reviewLink || null,
          notes: i.notes || null,
        })),
        context: { page: location.href.split("#")[0], referrer: document.referrer || null, utm: utm() },
      };
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: API_KEY },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.checkoutUrl) throw new Error(out.error || "No pudimos preparar el pago.");

      if (out.uploads?.length) {
        btn.innerHTML = '<span class="spin" aria-hidden="true"></span> Subiendo tu logo…';
        await Promise.all(
          out.uploads.map(async (u) => {
            const f = files[u.position - 1];
            if (!f) return;
            const type = fileType(items[u.position - 1].logo.name);
            // Hasta 3 intentos; si aun así falla, el pedido queda con "logo pendiente"
            // (el webhook lo revisa) y se lo pedimos al cliente.
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                const r = await fetch(u.signedUrl, {
                  method: "PUT",
                  headers: { "Content-Type": type, "x-upsert": "true" },
                  body: f,
                });
                if (r.ok) return;
                if (r.status < 500 && r.status !== 408 && r.status !== 429) return;
              } catch {}
              await new Promise((ok) => setTimeout(ok, 700 * (attempt + 1)));
            }
          })
        );
      }
      try {
        localStorage.setItem(PENDING_KEY, JSON.stringify({ orderNumber: out.orderNumber, at: Date.now() }));
      } catch {}
      btn.innerHTML = `${ICON.lock} Abriendo pago seguro…`;
      location.href = out.checkoutUrl;
    } catch (err) {
      busy = false;
      btn.disabled = false;
      btn.innerHTML = label;
      showError(
        `<b>${esc(err.message || "No pudimos preparar el pago.")}</b> Intenta de nuevo. Si sigue fallando, <button class="link" type="button" data-quote="">déjanos tus datos</button> y te ayudamos a completar tu compra.`
      );
    }
  });

  /* ---------- Caja de compra en las páginas de producto ---------- */
  $$("[data-buy]").forEach((box) => {
    const id = box.dataset.buy;
    const p = PRODUCTS[id];
    if (!p) return;
    const qtyIn = $("input[data-qty]", box);
    const priceEl = $("[data-price]", box);
    const noteEl = $("[data-price-note]", box);
    const totalEl = $("[data-total]", box);
    const saveEl = $("[data-save]", box);
    const fileIn = $("[data-logo]", box);
    const fileName = $("[data-logo-name]", box);
    const reviewIn = $("[data-review]", box);
    const addBtn = $("[data-add]", box);
    const tiers = $$('input[type="radio"]', box);

    const update = () => {
      const qty = Math.min(Math.max(parseInt(qtyIn.value, 10) || 1, 1), p.max);
      qtyIn.value = qty;
      // El precio considera lo que ya hay de este producto en el carrito
      const inCart = totalsOf(read())[id] || 0;
      const unit = unitPrice(id, Math.min(qty + inCart, p.max));
      priceEl.textContent = money(unit);
      noteEl.textContent = qty + inCart > 1 ? "MXN por pieza" : "MXN";
      if (saveEl) saveEl.textContent = `Ahorra ${Math.round((1 - unit / p.compare) * 100)}%`;
      totalEl.textContent = money(unit * qty);
      // El escalón marcado es el que se cobra (lo del carrito también cuenta)
      const active = [...tiers].reverse().find((r) => Math.min(qty + inCart, p.max) >= Number(r.value));
      tiers.forEach((r) => (r.checked = r === active));
      $$("[data-step]", box).forEach((b) => (b.disabled = Number(b.dataset.step) > 0 ? qty >= p.max : qty <= 1));
    };
    tiers.forEach((r) =>
      r.addEventListener("change", () => {
        const inCart = totalsOf(read())[id] || 0;
        qtyIn.value = Math.max(1, Number(r.value) - inCart);
        update();
      })
    );
    $$("[data-step]", box).forEach((b) =>
      b.addEventListener("click", () => {
        qtyIn.value = (parseInt(qtyIn.value, 10) || 1) + Number(b.dataset.step);
        update();
      })
    );
    qtyIn.addEventListener("change", update);
    qtyIn.addEventListener("input", () => qtyIn.value && update());

    if (fileIn) {
      fileIn.addEventListener("change", () => {
        const f = fileIn.files[0];
        const problem = fileProblem(f);
        if (problem) {
          fileIn.value = "";
          fileName.textContent = problem;
          box.classList.remove("has-logo");
          return;
        }
        fileName.textContent = f ? `Listo: ${f.name}` : "";
        box.classList.toggle("has-logo", Boolean(f));
      });
    }

    addBtn.addEventListener("click", async () => {
      let review = "";
      if (reviewIn && reviewIn.value.trim()) {
        if (!reviewIn.checkValidity()) {
          reviewIn.reportValidity();
          return;
        }
        review = reviewIn.value.trim();
      }
      const qty = parseInt(qtyIn.value, 10) || 1;
      const inCart = totalsOf(read())[id] || 0;
      if (qty + inCart > p.max) {
        openCart();
        return;
      }
      addBtn.disabled = true;
      await add({ product: id, qty, file: fileIn?.files[0] || null, reviewLink: review });
      addBtn.disabled = false;
      if (fileIn) {
        fileIn.value = "";
        fileName.textContent = "";
        box.classList.remove("has-logo");
      }
      if (reviewIn) reviewIn.value = "";
      qtyIn.value = 1;
      update();
      openCart();
    });
    window.addEventListener("storage", update);
    drawer.addEventListener("close", update);
    update();
  });

  /* ---------- Configurador: agregar el diseño al carrito ---------- */
  $$("[data-cfg-add]").forEach((btn) => {
    const cfg = btn.closest("[data-config]");
    if (!cfg) return;
    btn.addEventListener("click", async () => {
      const mat = $('[name="cfg-mat"]:checked', cfg)?.value || "pvc";
      const product = mat === "metal" ? "metal" : "pvc";
      if ((totalsOf(read())[product] || 0) + 1 > PRODUCTS[product].max) return openCart();
      const file = $('[name="cfg-logo"]', cfg)?.files[0] || null;
      const notes = typeof cfg.describe === "function" ? cfg.describe().replace(/\s*\(lo envío por este medio\)/, "") : "";
      btn.disabled = true;
      await add({ product, qty: 1, file: file && !fileProblem(file) ? file : null, notes });
      btn.disabled = false;
      openCart();
    });
  });

  /* ---------- Regreso de Stripe ---------- */
  const params = new URLSearchParams(location.search);

  // Página de compra exitosa: confirma el estado real del pago y vacía el carrito.
  const success = $("[data-order-success]");
  if (success) {
    const sessionId = params.get("session_id") || "";
    const order = params.get("pedido") || "";
    const setNumber = (n) => {
      if (!/^\d+$/.test(String(n))) return;
      $$("[data-order-number]", success).forEach((el) => (el.textContent = "#" + n));
      $$("[data-order-line]", success).forEach((el) => (el.hidden = false));
    };
    setNumber(order);
    const show = (state, name) => {
      $$("[data-state]", success).forEach((el) => (el.hidden = el.dataset.state !== state));
      if (name) $$("[data-name]", success).forEach((el) => (el.textContent = ", " + name));
    };
    const finish = () => {
      clearFiles();
      write([]);
      try {
        localStorage.removeItem(PENDING_KEY);
      } catch {}
    };
    if (/^cs_(test|live)_/.test(sessionId)) {
      fetch(`${API}?session_id=${encodeURIComponent(sessionId)}`, { headers: { apikey: API_KEY } })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((r) => {
          if (r.orderNumber) setNumber(r.orderNumber);
          if (r.status === "paid") {
            show("paid", r.name);
            finish();
          } else if (r.status === "pending") {
            show("pending", r.name);
            finish();
          } else {
            show("open");
          }
        })
        .catch(() => {
          // Sin respuesta: Stripe solo manda aquí después de completar el pago
          show("paid");
          finish();
        });
    } else {
      show("paid");
    }
  }

  // Pago cancelado: el carrito sigue ahí
  if (params.get("pago") === "cancelado" && read().length) {
    history.replaceState(null, "", location.pathname + location.hash);
    openCart();
    showError("Cancelaste el pago. Tu carrito sigue guardado para cuando quieras terminar.");
  }

  render();
})();
