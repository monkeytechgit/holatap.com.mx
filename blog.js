/* HolaTap · Blog: buscador, filtros por tema, índice activo y copiar enlace */
(() => {
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];

  /* ---------- Índice: filtros + búsqueda ---------- */
  const grid = $("[data-grid]");
  if (grid) {
    const cards = $$(".post-card", grid);
    const input = $("#q");
    const topics = $(".topics");
    const count = $("[data-total]");
    const empty = $(".blog-empty");
    let cat = "all";
    const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    cards.forEach((c) => (c.dataset.norm = norm(c.dataset.text)));

    const apply = () => {
      const words = norm(input.value.trim()).split(/\s+/).filter(Boolean);
      let n = 0;
      cards.forEach((c) => {
        const ok = (cat === "all" || c.dataset.cat === cat) && words.every((w) => c.dataset.norm.includes(w));
        c.hidden = !ok;
        if (ok) n++;
      });
      count.textContent = n;
      empty.hidden = n > 0;
      $$("a", topics).forEach((a) => a.classList.toggle("on", a.dataset.filter === cat));
    };

    topics.classList.add("filtering");
    topics.addEventListener("click", (e) => {
      const a = e.target.closest("[data-filter]");
      if (!a) return;
      e.preventDefault();
      cat = a.dataset.filter;
      history.replaceState(null, "", cat === "all" ? location.pathname : `#${cat}`);
      apply();
    });
    input.addEventListener("input", () => {
      apply();
      if (input.value && scrollY < grid.offsetTop - innerHeight) {
        $("#articulos").scrollIntoView({ behavior: "smooth" });
      }
    });
    const fromHash = location.hash.slice(1);
    if (fromHash && $(`[data-filter="${fromHash}"]`, topics)) cat = fromHash;
    const fromQuery = new URLSearchParams(location.search).get("q");
    if (fromQuery) input.value = fromQuery;
    apply();
  }

  /* ---------- Artículo: sección activa en el índice lateral ---------- */
  const toc = $(".toc");
  if (toc) {
    const links = $$("a", toc);
    const map = new Map(links.map((a) => [a.getAttribute("href").slice(1), a]));
    const heads = [...map.keys()].map((id) => document.getElementById(id)).filter(Boolean);
    const setOn = (id) => links.forEach((a) => a.classList.toggle("on", a === map.get(id)));
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting);
        if (vis.length) setOn(vis[0].target.id);
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    heads.forEach((h) => io.observe(h));
  }

  /* ---------- Copiar enlace ---------- */
  $$(".copy-link").forEach((b) =>
    b.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.url);
        b.textContent = "Enlace copiado";
        setTimeout(() => (b.textContent = "Copiar enlace"), 2200);
      } catch {
        prompt("Copia el enlace:", b.dataset.url);
      }
    }),
  );
})();
