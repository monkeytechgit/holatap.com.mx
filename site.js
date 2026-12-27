/* HolaTap · interacciones del sitio */

/* ===== CONFIGURA AQUÍ TUS CANALES DE CONTACTO =====
   whatsapp: número con lada de país, solo dígitos. Ej. "5215512345678"
   email:    correo que recibe las cotizaciones.
   Si dejas ambos vacíos, la cotización se prepara para copiar y pegar. */
const CONFIG = {
  whatsapp: "",
  email: "",
};

/* Base de datos de cotizaciones (Supabase compartido con TapLoop).
   Cada solicitud se guarda en quote_requests con platform = "holatap".
   La llave es la pública (publishable): solo permite INSERTAR cotizaciones, no leerlas. */
const DB = {
  url: "https://ejhkjyofrazyxtxkohfo.supabase.co",
  key: "sb_publishable_ribBhkoG7aMUFCYPdTz31A_771e34uJ",
};

/* Aviso por correo de cada cotización (EmailJS). La public key es pública por diseño:
   en el panel de EmailJS limita los dominios permitidos a www.holatap.com.mx. */
const EMAILJS = {
  service: "service_gshjpyg",
  template: "template_y4y0gl8",
  publicKey: "5vTFdcXJ0G3y7ZaPs",
};

const $ = (s, c = document) => c.querySelector(s);
const $$ = (s, c = document) => [...c.querySelectorAll(s)];
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
document.documentElement.classList.remove("no-js");

/* ---------- Navegación instantánea ----------
   Al pasar el cursor (o tocar) un enlace del sitio, el navegador prepara la página
   en segundo plano; al hacer clic aparece al instante. Las animaciones de esa página
   esperan a que el visitante llegue. */
if (document.prerendering) {
  document.documentElement.classList.add("prerendering");
  document.addEventListener(
    "prerenderingchange",
    () => document.documentElement.classList.remove("prerendering"),
    { once: true },
  );
}
if (HTMLScriptElement.supports?.("speculationrules") && location.protocol.startsWith("http")) {
  const rules = document.createElement("script");
  rules.type = "speculationrules";
  rules.textContent = JSON.stringify({
    prerender: [
      {
        where: {
          and: [
            { href_matches: "/*" },
            { not: { href_matches: "/*compra-exitosa*" } },
            { not: { href_matches: "/*\\?*" } },
            { not: { selector_matches: "[target], [download], [data-no-prerender]" } },
          ],
        },
        eagerness: "moderate",
      },
    ],
  });
  document.head.append(rules);
}
const whenVisible = (fn) =>
  document.prerendering
    ? document.addEventListener("prerenderingchange", fn, { once: true })
    : fn();

/* ---------- Header: estado, ocultar al bajar, progreso ---------- */
(() => {
  const header = $(".site-header");
  const bar = $(".progress");
  let last = 0;
  let ticking = false;
  const update = () => {
    const y = scrollY;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar && bar.style.setProperty("--p", max > 0 ? y / max : 0);
    header.classList.toggle("scrolled", y > 8);
    const menuOpen = document.body.classList.contains("menu-open");
    header.classList.toggle("away", !menuOpen && y > 420 && y > last + 4);
    if (y < last - 4) header.classList.remove("away");
    last = y;
    ticking = false;
  };
  addEventListener(
    "scroll",
    () => {
      if (!ticking) requestAnimationFrame(update), (ticking = true);
    },
    { passive: true },
  );
  update();

  const btn = $(".menu-btn");
  const nav = $("#nav");
  $$("a", nav).forEach((a, k) => a.style.setProperty("--k", k));
  const toggle = (open) => {
    document.body.classList.toggle("menu-open", open);
    btn.setAttribute("aria-expanded", open);
    btn.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
  };
  btn.addEventListener("click", () =>
    toggle(!document.body.classList.contains("menu-open")),
  );
  nav.addEventListener("click", (e) => e.target.closest("a") && toggle(false));
  $$(".nav-group").forEach((g) => {
    const t = $(".sub-toggle", g);
    const set = (v) => (g.classList.toggle("open", v), t.setAttribute("aria-expanded", v));
    t.addEventListener("click", () => set(!g.classList.contains("open")));
    g.addEventListener("mouseleave", () => set(false));
    g.addEventListener("focusout", (e) => !g.contains(e.relatedTarget) && set(false));
    addEventListener("keydown", (e) => e.key === "Escape" && set(false));
  });
  addEventListener("keydown", (e) => e.key === "Escape" && toggle(false));
})();

/* ---------- Botones: el relleno nace donde está el cursor ---------- */
document.addEventListener("pointerover", (e) => {
  const b = e.target.closest(".btn");
  if (!b) return;
  const r = b.getBoundingClientRect();
  b.style.setProperty("--x", `${e.clientX - r.left}px`);
  b.style.setProperty("--y", `${e.clientY - r.top}px`);
});

/* ---------- Titulares palabra por palabra ---------- */
$$(".split").forEach((el) => {
  let i = 0;
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((part) => {
          if (!part) return;
          if (/^\s+$/.test(part)) return frag.append(" ");
          const w = document.createElement("span");
          w.className = "w";
          const s = document.createElement("span");
          s.style.setProperty("--i", i++);
          s.textContent = part;
          w.append(s);
          frag.append(w);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && !n.classList.contains("kicker") && n.tagName !== "BR") {
        walk(n);
      }
    });
  };
  walk(el);
});

/* ---------- Aparición al entrar en pantalla ---------- */
const io = new IntersectionObserver(
  (entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) {
        en.target.classList.add("in");
        en.target.dispatchEvent(new CustomEvent("enter"));
        io.unobserve(en.target);
      }
    });
  },
  { rootMargin: "0px 0px -12% 0px" },
);
whenVisible(() =>
  $$("[data-reveal], .split, .reveal-group, .timeline, .dash, .versus").forEach((el) =>
    io.observe(el),
  ),
);
$$("[data-stagger]").forEach((g) =>
  [...g.children].forEach((c, k) => c.style.setProperty("--k", k)),
);

/* Pausar la selva cuando no está a la vista */
const ambient = new IntersectionObserver((entries) =>
  entries.forEach((en) => en.target.classList.toggle("paused", !en.isIntersecting)),
);
$$(".jungle, .ambient").forEach((el) => ambient.observe(el));

/* ---------- Contadores ---------- */
const fmt = (n) => Math.round(n).toLocaleString("es-MX");
function countUp(el, to, dur = 1600) {
  if (reduce) return (el.textContent = fmt(to));
  const from = Number(el.dataset.from || 0);
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / dur);
    el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const countIO = new IntersectionObserver((entries) =>
  entries.forEach((en) => {
    if (!en.isIntersecting) return;
    countUp(en.target, Number(en.target.dataset.count));
    countIO.unobserve(en.target);
  }),
);
whenVisible(() => $$("[data-count]").forEach((el) => countIO.observe(el)));

/* ---------- La escena del toque (hero) ---------- */
$$(".stage[data-tap]").forEach((stage) => {
  const card = $(".card", stage);
  const phone = $(".phone", stage);
  const waves = $(".waves", stage);
  const feed = $$(".feed-row", stage);
  const mode = stage.dataset.tap; // "profile" | "review"
  let busy = false;
  let loopTimer;
  let visits = Number(stage.dataset.visits || 1284);

  const target = () => {
    const s = stage.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    const p = phone.getBoundingClientRect();
    // El borde derecho de la tarjeta toca la parte trasera superior del teléfono
    const tx = p.left + p.width * 0.42 - (c.left + c.width * 0.82);
    const ty = p.top + p.height * 0.3 - (c.top + c.height * 0.35);
    stage.style.setProperty("--tx", `${tx}px`);
    stage.style.setProperty("--ty", `${ty}px`);
    stage.style.setProperty("--wx", `${p.left - s.left + p.width * 0.4}px`);
    stage.style.setProperty("--wy", `${p.top - s.top + p.height * 0.3}px`);
  };

  const reset = () => {
    stage.classList.remove("tapping", "waving");
    phone.classList.remove("notify", "open", "saved", "rated");
    feed.forEach((f) => f.classList.remove("on"));
    const typed = $(".typed", phone);
    if (typed) typed.textContent = "";
  };

  const typeText = async (el, text) => {
    for (const ch of text) {
      el.textContent += ch;
      await sleep(38);
    }
  };

  async function play(fromDrag = false) {
    if (busy) return;
    busy = true;
    clearTimeout(loopTimer);
    stage.classList.add("played");
    if (!fromDrag) {
      card.style.translate = "";
      target();
      stage.classList.add("tapping");
      await sleep(950);
    }
    stage.classList.add("waving");
    await sleep(450);
    phone.classList.add("notify");
    await sleep(1100);
    phone.classList.add("open");
    stage.classList.remove("tapping");
    card.style.translate = "";
    await sleep(900);
    if (mode === "review") {
      phone.classList.add("rated");
      await sleep(900);
      const typed = $(".typed", phone);
      if (typed) await typeText(typed, typed.dataset.text);
    } else {
      phone.classList.add("saved");
    }
    for (const [k, row] of feed.entries()) {
      await sleep(k ? 420 : 200);
      row.classList.add("on");
      const n = $("[data-live]", row);
      if (n && n.dataset.live === "visits") n.textContent = fmt(++visits);
    }
    await sleep(3600);
    stage.classList.remove("waving");
    reset();
    busy = false;
    loopTimer = setTimeout(() => inView && play(), 2600);
  }

  if (reduce) {
    phone.classList.add("notify", "open", mode === "review" ? "rated" : "saved");
    feed.forEach((f) => f.classList.add("on"));
    const typed = $(".typed", phone);
    if (typed) typed.textContent = typed.dataset.text;
    return;
  }

  let inView = false;
  const stageIO = new IntersectionObserver(([e]) => {
    inView = e.isIntersecting;
    if (inView && !busy && !stage.dataset.started) {
      stage.dataset.started = 1;
      loopTimer = setTimeout(play, 1400);
    }
  }, { threshold: 0.4 });
  whenVisible(() => stageIO.observe(stage));

  addEventListener("resize", target);

  /* Arrastrar la tarjeta hasta el teléfono */
  let sx, sy, dragging = false, moved = false;
  const drop = $(".drop", stage);
  if (drop) phone.append(drop);
  card.addEventListener("pointerdown", (e) => {
    if (busy) return;
    clearTimeout(loopTimer);
    dragging = true;
    moved = false;
    sx = e.clientX;
    sy = e.clientY;
    card.setPointerCapture(e.pointerId);
    card.classList.add("dragging");
    stage.classList.add("played", "dragging");
  });
  const over = () => {
    const c = card.getBoundingClientRect();
    const p = phone.getBoundingClientRect();
    const cx = c.left + c.width / 2;
    const cy = c.top + c.height / 2;
    return cx > p.left - p.width * 0.1 && cx < p.right + p.width * 0.1 && cy > p.top && cy < p.bottom;
  };
  card.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    card.style.translate = `${dx}px ${dy}px`;
    stage.classList.toggle("near", moved && over());
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    card.classList.remove("dragging");
    stage.classList.remove("dragging", "near");
    if (!moved) return play();
    if (over()) play(true);
    else card.style.translate = "";
  };
  card.addEventListener("pointerup", end);
  card.addEventListener("pointercancel", end);
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") e.preventDefault(), play();
  });
});

/* ---------- Configurador de tarjeta ---------- */
$$("[data-config]").forEach((root) => {
  const card = $(".card", root);
  const inner = $(".card-in", card);
  const name = $('[name="cfg-name"]', root);
  const role = $('[name="cfg-role"]', root);
  const logoIn = $('[name="cfg-logo"]', root);
  const color = $('[name="cfg-color"]', root);
  const logos = $$(".c-logo", card);
  const stage = $(".config-stage", root);
  let flipped = false;

  const luminance = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const apply = () => {
    $$(".c-name", card).forEach((el) => (el.textContent = name.value.trim() || "Tu nombre"));
    $$(".c-role", card).forEach((el) => (el.textContent = role.value.trim() || "Tu puesto"));
    const mat = $('[name="cfg-mat"]:checked', root).value;
    card.classList.toggle("metal", mat === "metal");
    card.classList.toggle("color", mat === "color");
    color.closest(".choice").hidden = false;
    if (mat === "color") {
      const dark = luminance(color.value) < 0.35;
      card.style.setProperty("--cc", color.value);
      card.style.setProperty("--cf", dark ? "#fff" : "#141414");
      card.classList.toggle("dark", dark && !root.dataset.customLogo);
    } else card.classList.remove("dark");
    root.dispatchEvent(new CustomEvent("change-design"));
  };
  root.addEventListener("input", apply);
  color.addEventListener("input", () => {
    $('[name="cfg-mat"][value="color"]', root).checked = true;
    apply();
  });

  logoIn.addEventListener("change", () => {
    const f = logoIn.files[0];
    if (!f || !f.type.startsWith("image/")) return;
    const url = URL.createObjectURL(f);
    logos.forEach((l) => (l.src = url));
    root.dataset.customLogo = f.name;
    $(".upload b", root).textContent = f.name.length > 26 ? f.name.slice(0, 24) + "…" : f.name;
    apply();
  });

  card.addEventListener("click", () => {
    flipped = !flipped;
    card.style.setProperty("--flip", flipped ? "180deg" : "0deg");
  });
  card.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") e.preventDefault(), card.click();
  });
  if (!reduce && matchMedia("(hover: hover)").matches) {
    stage.addEventListener("pointermove", (e) => {
      const r = stage.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      inner.style.transition = "transform .15s linear";
      card.style.setProperty("--ry", `${px * 22}deg`);
      card.style.setProperty("--rx", `${-py * 18}deg`);
      card.style.setProperty("--sheen", `${px * 140}`);
    });
    stage.addEventListener("pointerleave", () => {
      inner.style.transition = "";
      card.style.setProperty("--ry", "0deg");
      card.style.setProperty("--rx", "0deg");
      card.style.setProperty("--sheen", "-60");
    });
  }

  root.describe = () => {
    const mat = $('[name="cfg-mat"]:checked', root);
    const matLabel = mat.closest("label").textContent.trim();
    return [
      `Diseño: ${matLabel}${mat.value === "color" ? ` (${color.value})` : ""}`,
      `Nombre en tarjeta: ${name.value.trim() || "—"}`,
      `Puesto: ${role.value.trim() || "—"}`,
      root.dataset.customLogo ? `Logo: ${root.dataset.customLogo} (lo envío por este medio)` : "",
    ]
      .filter(Boolean)
      .join("\n");
  };
  root.product = () => {
    const v = $('[name="cfg-mat"]:checked', root).value;
    return v === "metal" ? "Tarjeta NFC metálica" : "Tarjeta digital NFC (PVC)";
  };
  apply();
});

/* ---------- Pasos con escena fija ---------- */
$$("[data-steps]").forEach((root) => {
  const steps = $$(".step", root);
  const figs = $$(".steps-visual figure", root);
  const set = (k) => {
    steps.forEach((s, i) => s.classList.toggle("on", i === k));
    figs.forEach((f, i) => f.classList.toggle("on", i === k));
  };
  set(0);
  const obs = new IntersectionObserver(
    (entries) =>
      entries.forEach((en) => en.isIntersecting && set(steps.indexOf(en.target))),
    { rootMargin: "-45% 0px -45% 0px" },
  );
  steps.forEach((s) => obs.observe(s));
});

/* ---------- Gráfica del panel (con lectura al pasar el cursor) ---------- */
$$(".chart[data-series]").forEach((chart) => {
  const data = chart.dataset.series.split(",").map(Number);
  const labels = (chart.dataset.labels || "").split(",");
  const W = 600, H = 220, P = { l: 34, r: 8, t: 10, b: 26 };
  const max = Math.ceil(Math.max(...data) / 20) * 20;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / (data.length - 1);
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const pts = data.map((v, i) => [x(i), y(v)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  const ticks = [0, max / 2, max];
  const svgNS = "http://www.w3.org/2000/svg";
  chart.insertAdjacentHTML(
    "beforeend",
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${chart.dataset.aria || "Gráfica"}">
      <g class="grid">${ticks.map((t) => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(t)}" y2="${y(t)}"/>`).join("")}</g>
      <g class="axis">${ticks.map((t) => `<text x="0" y="${y(t) + 4}">${t}</text>`).join("")}
      ${labels.map((l, i) => (l ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${l}</text>` : "")).join("")}</g>
      <path class="area" d="${d}L${x(data.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z"/>
      <path class="line" d="${d}"/>
      <line class="cross" y1="${P.t}" y2="${H - P.b}"/>
      <circle class="dot" r="5"/>
    </svg><div class="tip"></div>`,
  );
  const svg = $("svg", chart);
  const line = $(".line", svg);
  const len = line.getTotalLength();
  line.style.setProperty("--len", len);
  const cross = $(".cross", svg), dot = $(".dot", svg), tip = $(".tip", chart);
  const days = (chart.dataset.days || "").split(",");
  const move = (e) => {
    const r = svg.getBoundingClientRect();
    const sx = ((e.clientX - r.left) / r.width) * W;
    let i = Math.round(((sx - P.l) / (W - P.l - P.r)) * (data.length - 1));
    i = Math.max(0, Math.min(data.length - 1, i));
    const [px, py] = pts[i];
    cross.setAttribute("x1", px);
    cross.setAttribute("x2", px);
    dot.setAttribute("cx", px);
    dot.setAttribute("cy", py);
    tip.textContent = `${days[i] || "Día " + (i + 1)} · ${data[i]} visitas`;
    tip.style.left = `${(px / W) * 100}%`;
    chart.classList.add("hovering");
  };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerleave", () => chart.classList.remove("hovering"));
});

/* ---------- Calculadora ecológica + planta que crece ---------- */
$$("[data-eco]").forEach((root) => {
  const people = $('[name="eco-people"]', root);
  const meets = $('[name="eco-meets"]', root);
  const outCards = $('[data-out="cards"]', root);
  const outKg = $('[data-out="kg"]', root);
  const sprout = $(".sprout", root);
  const leaves = sprout ? $$(".lf", sprout) : [];
  const GRAMS = 1.35; // tarjeta 9 × 5 cm en cartulina de 300 g/m²
  const fill = (r) =>
    r.style.setProperty("--fill", `${((r.value - r.min) / (r.max - r.min)) * 100}%`);
  const calc = () => {
    const cards = people.value * meets.value * 12;
    $('[data-val="people"]', root).textContent = people.value;
    $('[data-val="meets"]', root).textContent = meets.value;
    outCards.textContent = fmt(cards);
    const kg = (cards * GRAMS) / 1000;
    outKg.textContent = kg < 10 ? kg.toFixed(1).replace(".", ",") : fmt(kg);
    fill(people);
    fill(meets);
    if (sprout) {
      const g = Math.min(1, Math.log10(cards + 1) / 5.2);
      sprout.style.setProperty("--grow", Math.max(0.12, g));
      leaves.forEach((l, i) => l.classList.toggle("on", i / leaves.length < g - 0.04));
    }
  };
  root.addEventListener("input", calc);
  calc();
});

/* ---------- Enredadera que crece con el scroll ---------- */
const vines = $$(".vine");
if (vines.length) {
  vines.forEach((v) => {
    const p = $(".v-stem", v);
    const len = p.getTotalLength();
    p.style.strokeDasharray = len;
    p.style.strokeDashoffset = len;
    v._len = len;
    v._leaves = $$(".lf", v);
  });
  const draw = () => {
    vines.forEach((v) => {
      const r = v.getBoundingClientRect();
      const prog = reduce ? 1 : Math.max(0, Math.min(1, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.2)));
      $(".v-stem", v).style.strokeDashoffset = v._len * (1 - prog);
      v._leaves.forEach((l) => l.classList.toggle("on", prog >= Number(l.dataset.at)));
    });
  };
  let vTick = false;
  addEventListener(
    "scroll",
    () => {
      if (!vTick) (vTick = true), requestAnimationFrame(() => (draw(), (vTick = false)));
    },
    { passive: true },
  );
  draw();
}

/* ---------- Galería de producto ---------- */
$$(".gallery").forEach((g) => {
  const main = $(".gallery-main", g);
  const img = $("img", main);
  const thumbs = $$(".thumbs button", g);
  thumbs.forEach((b) =>
    b.addEventListener("click", () => {
      const t = $("img", b);
      main.classList.remove("zoom");
      img.style.opacity = 0;
      setTimeout(() => {
        img.src = t.src;
        img.alt = t.alt;
        img.style.opacity = 1;
      }, 180);
      thumbs.forEach((x) => x.setAttribute("aria-pressed", x === b));
    }),
  );
  main.addEventListener("click", (e) => {
    const r = main.getBoundingClientRect();
    img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
    main.classList.toggle("zoom");
  });
});

/* ---------- FAQ con apertura suave ---------- */
$$(".faq-list details").forEach((d) => {
  const s = $("summary", d);
  const a = $(".faq-a", d);
  s.addEventListener("click", (e) => {
    if (reduce) return;
    e.preventDefault();
    if (d.open) {
      const h = a.offsetHeight;
      a.animate([{ height: h + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 380, easing: "cubic-bezier(.2,.7,.1,1)" }).onfinish = () => (d.open = false);
    } else {
      d.open = true;
      const h = a.offsetHeight;
      a.animate([{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }], { duration: 480, easing: "cubic-bezier(.2,.7,.1,1)" });
    }
  });
});

/* ---------- Quiz: ¿qué tarjeta elijo? ---------- */
$$("[data-quiz]").forEach((q) => {
  const show = (id) => {
    $$(".quiz-step", q).forEach((s) => s.classList.toggle("on", s.dataset.step === id));
  };
  q.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (b) show(b.dataset.go);
  });
});

/* ---------- Cotización ---------- */
(() => {
  const dlg = $("dialog.quote");
  if (!dlg) return;
  const form = $("form", dlg);
  const done = $(".quote-done", dlg);
  const extra = $('[name="nota"]', form);

  // 10 o más: solicitud de precio especial para equipos
  const qtyField = $('[name="cantidad"]', form)?.closest("fieldset");
  const teamNote = document.createElement("p");
  teamNote.className = "quote-team";
  teamNote.hidden = true;
  teamNote.innerHTML = "<b>Precio especial para equipos.</b> Con 10 tarjetas o más te enviamos una propuesta con precio por volumen, diseño unificado y alta de todo tu equipo en la plataforma.";
  if (qtyField) qtyField.after(teamNote);
  const syncTeam = () => {
    teamNote.hidden = $('[name="cantidad"]:checked', form)?.value !== "10 o más";
  };
  form.addEventListener("change", (e) => e.target.name === "cantidad" && syncTeam());

  const open = (product, note = "", qty) => {
    form.hidden = false;
    done.hidden = true;
    if (product) {
      const r = $$('[name="producto"]', form).find((x) => x.value === product);
      if (r) r.checked = true;
    }
    if (qty) {
      const r = $$('[name="cantidad"]', form).find((x) => x.value === qty);
      if (r) r.checked = true;
    }
    if (note) extra.value = note;
    syncTeam();
    dlg.showModal();
    setTimeout(() => $('[name="nombre"]', form).focus(), 300);
  };

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-quote]");
    if (!t) return;
    e.preventDefault();
    const cfg = t.dataset.from ? $(t.dataset.from) : null;
    if (cfg && cfg.describe) return open(cfg.product(), cfg.describe());
    open(t.dataset.quote, "", t.dataset.qty);
  });
  $(".close", dlg).addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => e.target === dlg && dlg.close());

  // Valores que entiende quote_requests (los mismos que usa TapLoop)
  const SOLUTION = {
    "Tarjeta digital NFC (PVC)": "pvc",
    "Tarjeta NFC metálica": "metalica",
    "Tarjeta de reseñas de Google": "google",
  };
  const QTY = { 1: 1, "2 a 4": 2, "5 a 9": 5, "10 o más": 10 };

  const saveQuote = (f) => {
    const clean = (v) => (v || "").trim() || null;
    const team = f.cantidad === "10 o más";
    const message = [
      team ? "SOLICITUD DE PRECIO ESPECIAL PARA EQUIPO (10 o más tarjetas)" : null,
      clean(f.nota),
      `Producto: ${f.producto}`,
      `Cantidad elegida: ${f.cantidad}`,
      `Página: ${location.pathname}`,
    ]
      .filter(Boolean)
      .join("\n");
    // WhatsApp abre en otra pestaña y mailto: no descarga la página: el envío termina solo
    return fetch(`${DB.url}/rest/v1/quote_requests`, {
      method: "POST",
      headers: { apikey: DB.key, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({
        platform: "holatap",
        solution_type: SOLUTION[f.producto] || f.producto,
        approximate_quantity: QTY[f.cantidad] || parseInt(f.cantidad, 10) || 1,
        full_name: f.nombre.trim(),
        company: clean(f.empresa),
        phone: clean(f.telefono),
        email: f.correo.trim(),
        message,
      }),
    })
      .then((r) => r.ok)
      .catch(() => false);
  };

  // Correo al equipo con la misma solicitud (plantilla de EmailJS)
  const emailQuote = (f) => {
    const team = f.cantidad === "10 o más";
    const descripcion = [
      team ? "SOLICITUD DE PRECIO ESPECIAL PARA EQUIPO (10 o más tarjetas)." : null,
      (f.nota || "").trim() || "Sin comentarios adicionales.",
      `Enviada desde: ${location.href.split("#")[0]}`,
    ]
      .filter(Boolean)
      .join(" · ");
    return fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: EMAILJS.service,
        template_id: EMAILJS.template,
        user_id: EMAILJS.publicKey,
        template_params: {
          title: `HolaTap · ${team ? "Precio especial para equipo" : "Nueva solicitud de cotización"} · ${f.producto}`,
          nombre: f.nombre.trim(),
          empresa: (f.empresa || "").trim() || "Sin empresa",
          correo: f.correo.trim(),
          telefono: f.telefono.trim(),
          producto: f.producto,
          cantidad: f.cantidad,
          entrega: "No especificada",
          descripcion,
          reply_to: f.correo.trim(),
        },
      }),
    })
      .then((r) => r.ok)
      .catch(() => false);
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const db = saveQuote(f);
    const mail = emailQuote(f);
    // Basta con que llegue por uno de los dos canales
    const saved = Promise.all([db, mail]).then(([a, b]) => a || b);
    const msg = [
      f.cantidad === "10 o más"
        ? "Hola HolaTap, quiero precio especial para mi equipo (10 o más tarjetas)."
        : "Hola HolaTap, quiero una cotización.",
      "",
      `Producto: ${f.producto}`,
      `Cantidad: ${f.cantidad}`,
      `Nombre: ${f.nombre.trim()}`,
      f.empresa?.trim() ? `Empresa: ${f.empresa.trim()}` : "",
      `Teléfono: ${f.telefono.trim()}`,
      f.correo?.trim() ? `Correo: ${f.correo.trim()}` : "",
      f.nota?.trim() ? `\n${f.nota.trim()}` : "",
    ]
      .filter((l) => l !== "")
      .join("\n");

    form.hidden = true;
    done.hidden = false;
    const title = $("h3", done);
    const p = $("p", done);
    const ta = $("textarea", done);
    const copy = $(".copy", done);
    ta.value = msg;

    if (CONFIG.whatsapp) {
      title.textContent = "¡Listo! Abrimos WhatsApp";
      p.textContent = "Tu solicitud ya va escrita. Solo presiona enviar y te respondemos con tu cotización.";
      ta.hidden = true;
      copy.hidden = true;
      window.open(`https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    } else if (CONFIG.email) {
      title.textContent = "¡Listo! Abrimos tu correo";
      p.textContent = "Tu solicitud ya va escrita. Solo presiona enviar.";
      ta.hidden = true;
      copy.hidden = true;
      location.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent("Cotización HolaTap · " + f.producto)}&body=${encodeURIComponent(msg)}`;
    } else {
      // Sin WhatsApp ni correo configurados: la base de datos es el canal
      title.textContent = "Enviando tu solicitud…";
      p.textContent = "";
      ta.hidden = true;
      copy.hidden = true;
      $(".again", done).hidden = true;
      const ok = await saved;
      $(".again", done).hidden = false;
      if (ok) {
        title.textContent = "¡Recibimos tu solicitud!";
        p.textContent = `Te contactamos pronto al ${f.telefono.trim()} o a ${f.correo.trim()} con tu cotización.`;
        ta.hidden = true;
        copy.hidden = true;
      } else {
        title.textContent = "No pudimos enviarla";
        p.textContent = "Revisa tu conexión e inténtalo de nuevo, o copia tu solicitud y envíanosla por el canal que prefieras.";
        ta.hidden = false;
        copy.hidden = false;
      }
    }
  });
  $(".copy", done).addEventListener("click", async (e) => {
    const ta = $("textarea", done);
    try {
      await navigator.clipboard.writeText(ta.value);
      e.currentTarget.lastChild.textContent = " Copiada";
    } catch {
      ta.select();
    }
  });
  $(".again", done).addEventListener("click", () => {
    form.hidden = false;
    done.hidden = true;
  });

  if (CONFIG.whatsapp) {
    const wa = $(".float-wa");
    if (wa) {
      wa.href = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent("Hola HolaTap, me interesan sus tarjetas de presentación digital NFC.")}`;
      wa.classList.add("ready");
    }
  }
})();

/* Año del pie de página */
$$("[data-year]").forEach((el) => (el.textContent = new Date().getFullYear()));
