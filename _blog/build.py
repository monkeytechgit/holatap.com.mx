#!/usr/bin/env python3
"""Generador del blog de HolaTap.

Lee los artículos de _blog/posts/*.txt, las fotos de _blog/images.json y toma
el header, footer, selva y diálogo de cotización de tarjetas-ecologicas.html
para que el blog se vea igual que el resto del sitio.

Uso:  python3 _blog/build.py
Escribe: blog/index.html, blog/<slug>.html, blog/tema-<tema>.html,
         blog/feed.xml y actualiza sitemap.xml.

Formato de cada artículo (ver posts/*.txt):
  @@@ slug
  title: Título visible (H1)
  seo: Título para Google (≤ 60 caracteres, opcional)
  desc: Meta descripción (≈ 150 caracteres)
  cat: nfc | tarjetas | networking | sustentabilidad | negocios | guias
  product: pvc | metal | google | equipos | plataforma | eco
  img: búsqueda en Unsplash para la foto de portada
  alt: texto alternativo de la foto
  dek: entradilla
  tldr: punto 1 | punto 2 | punto 3
  ---
  cuerpo: ## h2, ### h3, párrafos, - listas, 1. listas, > nota,
  | tablas |, [[cta]] o [[cta:metal|Título|Texto]], ?? pregunta frecuente
  enlaces: [texto](@slug-de-otro-articulo) · [texto](/catalogo.html) ·
  [texto](https://...) · [texto](#cotizar)
"""
import html
import json
import math
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(__file__).resolve().parent
OUT = ROOT / "blog"
SITE = "https://holatap.com.mx"
TODAY = date(2026, 12, 22)
MESES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split()

CATS = {
    "nfc": ("NFC y tecnología", "Qué es NFC, cómo funciona un chip, compatibilidad, seguridad y todo lo técnico explicado sin rodeos."),
    "tarjetas": ("Tarjetas de presentación", "Diseño, medidas, etiqueta y la evolución de la tarjeta de presentación: del papel al perfil digital."),
    "networking": ("Networking y ventas", "Cómo presentarte, capturar contactos en eventos y convertir un saludo en una venta."),
    "sustentabilidad": ("Sustentabilidad", "Datos, debates y decisiones para hacer negocios con menos papel y sin greenwashing."),
    "negocios": ("Negocios y reseñas", "Reseñas de Google, marketing local y NFC aplicado a restaurantes, clínicas, hoteles y equipos."),
    "guias": ("Guías y comparativas", "Comparativas honestas y guías paso a paso para elegir, usar y aprovechar tu tarjeta NFC."),
}

ARCS = '<svg class="arcs" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 9.2a3.6 3.6 0 0 1 0 5.6"/><path d="M9.2 6a7.8 7.8 0 0 1 0 12"/><path d="M12.9 2.8a12 12 0 0 1 0 18.4"/></svg>'
ARROW = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6"/></svg>'

PRODUCTS = {
    "pvc": dict(name="Tarjeta digital NFC en PVC", quote="Tarjeta digital NFC (PVC)", page="tarjeta-nfc.html",
                img="producto1pvc.webp", w=1300, h=1000,
                head="Tu contacto, a un toque de distancia.",
                text="Tarjeta NFC impresa a color con tu logo, código QR de respaldo y perfil digital que editas cuando quieras. Funciona en iPhone y Android, sin apps."),
    "metal": dict(name="Tarjeta NFC metálica", quote="Tarjeta NFC metálica", page="tarjeta-metalica.html",
                  img="producto1metal.webp", w=1300, h=1000,
                  head="La tarjeta que nadie tira.",
                  text="Metal negro mate con tu logo grabado, chip NFC y QR. Peso y textura que se recuerdan, con un perfil digital siempre actualizado."),
    "google": dict(name="Tarjeta de reseñas de Google", quote="Tarjeta de reseñas de Google", page="tarjeta-resenas-google.html",
                   img="google-nfc.webp", w=1800, h=1800,
                   head="Más reseñas, sin pedirlas dos veces.",
                   text="Tu cliente acerca su celular y llega directo a calificar tu negocio en Google. Para caja, mesa, recepción o mostrador."),
    "equipos": dict(name="Tarjetas NFC para equipos", quote="Tarjeta digital NFC (PVC)", qty="10 o más", page="para-equipos.html",
                    img="tap-equipo.webp", w=1448, h=1086,
                    head="Todo tu equipo, con la misma gran impresión.",
                    text="Mismo diseño de empresa, cada quien con sus datos, y los leads de todo el equipo en un solo panel. Cotización especial desde 10 tarjetas."),
    "plataforma": dict(name="Plataforma web HolaTap", quote="Tarjeta digital NFC (PVC)", page="plataforma.html",
                       img="plataforma-analitica.webp", w=1300, h=1000,
                       head="Cada toque deja un dato.",
                       text="Visitas, taps, clics y leads en una plataforma web incluida con tu tarjeta. Deja de adivinar qué funciona y empieza a medirlo."),
    "eco": dict(name="Tarjetas ecológicas HolaTap", quote="Tarjeta digital NFC (PVC)", page="tarjetas-ecologicas.html",
                img="pvc-metal.webp", w=1000, h=1249,
                head="Una tarjeta en lugar de cajas de papel.",
                text="Una sola tarjeta HolaTap sustituye cientos de impresas y se actualiza sin reimprimir. Menos papel, más conexiones."),
}

FINALS = {
    "nfc": "Pon el NFC a trabajar para ti.",
    "tarjetas": "Tu próxima tarjeta merece más que papel.",
    "networking": "Que tu próximo saludo termine en cliente.",
    "sustentabilidad": "Haz que tu próxima presentación no deje basura.",
    "negocios": "Tu negocio, a un toque de más clientes.",
    "guias": "¿Lista tu decisión? Cotiza tu tarjeta.",
}


# --------------------------------------------------------------- plantilla
def load_template():
    t = (ROOT / "tarjetas-ecologicas.html").read_text()
    s0 = t.find('<svg width="0"')
    s1 = t.find("</svg>", t.find("</defs>", s0)) + 6
    sprite = t[s0:s1]
    header = t[t.find('<div class="progress"'): t.find("</header>") + 9]
    header = header.replace(' aria-current="page"', "")
    hero = t[t.find('<section class="page-hero"'):]
    hero_jungle = re.search(r'<div class="jungle">.*?</svg>\n  </div>', hero, re.S).group(0)
    fin = t[t.find('<section class="final rule">'):]
    final_jungle = re.search(r'<div class="jungle">.*?</svg>\n  </div>', fin, re.S).group(0)
    footer = t[t.find("<footer"): t.find("</body>")]
    return sprite, header, hero_jungle, final_jungle, footer


SPRITE, HEADER, HERO_JUNGLE, FINAL_JUNGLE, FOOTER = load_template()
# Quitar la mariposa en el blog: el texto largo necesita calma.
HERO_JUNGLE = re.sub(r'\s*<svg class="butterfly".*?</svg>(?=\n  </div>)', "", HERO_JUNGLE, flags=re.S)


def rel(markup, prefix="../"):
    """Antepone ../ a rutas relativas del sitio (las páginas del blog viven en /blog/)."""
    return re.sub(
        r'(\b(?:href|src)=")(?!https?:|#|mailto:|tel:|data:|/|\.\./)([^"]+)"',
        lambda m: m.group(1) + prefix + m.group(2) + '"',
        markup,
    )


def site_header():
    h = HEADER.replace(' aria-current="page"', '').replace('<a href="blog/index.html">Blog</a>', '')
    h = h.replace(
        'href="tarjetas-ecologicas.html">Ecológica</a></nav>',
        'href="tarjetas-ecologicas.html">Ecológica</a><a href="blog/index.html" aria-current="page">Blog</a></nav>',
    )
    return rel(h)


def site_footer():
    f = re.sub(r'\n\s*<li><a href="blog/index.html">Blog</a></li>', '', FOOTER)
    f = f.replace(
        '<li><a href="tarjetas-ecologicas.html">Tarjetas ecológicas</a></li>',
        '<li><a href="tarjetas-ecologicas.html">Tarjetas ecológicas</a></li>\n          <li><a href="blog/index.html">Blog</a></li>',
    )
    return rel(f)


def esc(s):
    return html.escape(s, quote=True)


def fecha(d):
    return f"{d.day} de {MESES[d.month - 1]} de {d.year}"


def slugify(s):
    s = s.lower()
    for a, b in zip("áéíóúüñ¿?¡!", "aeiouun    "):
        s = s.replace(a, b)
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:60].strip("-")


# --------------------------------------------------------------- lectura
def parse_posts():
    posts = []
    for f in sorted((SRC / "posts").glob("*.txt")):
        chunks = re.split(r"^@@@ ", f.read_text(), flags=re.M)
        for ch in chunks[1:]:
            head, _, body = ch.partition("\n---\n")
            lines = head.strip().split("\n")
            p = {"slug": lines[0].strip(), "body": body.strip(), "file": f.name}
            for ln in lines[1:]:
                k, _, v = ln.partition(":")
                p[k.strip()] = v.strip()
            for req in ("title", "desc", "cat", "product", "dek"):
                if not p.get(req):
                    sys.exit(f"Falta '{req}' en {p['slug']} ({f.name})")
            if p["cat"] not in CATS:
                sys.exit(f"Tema desconocido {p['cat']} en {p['slug']}")
            if p["product"] not in PRODUCTS:
                sys.exit(f"Producto desconocido {p['product']} en {p['slug']}")
            p["date"] = date.fromisoformat(p["date"]) if p.get("date") else TODAY
            posts.append(p)
    slugs = [p["slug"] for p in posts]
    dup = {s for s in slugs if slugs.count(s) > 1}
    if dup:
        sys.exit(f"Slugs repetidos: {dup}")
    # Ampliaciones: bloques "+++ slug" en extras/*.txt se insertan antes de las preguntas frecuentes.
    by = {p["slug"]: p for p in posts}
    for f in sorted((SRC / "extras").glob("*.txt")):
        for ch in re.split(r"^\+\+\+ ", f.read_text(), flags=re.M)[1:]:
            slug, _, extra = ch.partition("\n")
            p = by.get(slug.strip())
            if not p:
                sys.exit(f"Ampliación para artículo inexistente: {slug} ({f.name})")
            m = re.search(r"^\?\? ", p["body"], flags=re.M)
            cut = m.start() if m else len(p["body"])
            p["body"] = p["body"][:cut].rstrip() + "\n\n" + extra.strip() + "\n\n" + p["body"][cut:]
    return posts


# --------------------------------------------------------------- markup
def inline(s, known, warn):
    s = esc(s)

    def link(m):
        text, url = m.group(1), html.unescape(m.group(2))
        if url.startswith("@"):
            slug = url[1:]
            if slug not in known:
                warn.append(slug)
            return f'<a href="{slug}.html">{text}</a>'
        if url == "#cotizar":
            return f'<a href="#" data-quote="">{text}</a>'
        if url.startswith("/"):
            return f'<a href="..{esc(url)}">{text}</a>'
        return f'<a href="{esc(url)}" target="_blank" rel="noopener">{text}</a>'

    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", link, s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", s)
    return s


def cta_block(key, title=None, text=None):
    pr = PRODUCTS[key]
    qty = f' data-qty="{pr["qty"]}"' if pr.get("qty") else ""
    return (
        f'<aside class="post-cta" data-reveal>\n'
        f'  <a class="post-cta-img" href="../{pr["page"]}" tabindex="-1" aria-hidden="true"><img src="../assets/{pr["img"]}" alt="" loading="lazy" width="{pr["w"]}" height="{pr["h"]}"></a>\n'
        f'  <div>\n    <p class="post-cta-name">{esc(pr["name"])}</p>\n'
        f'    <h3>{esc(title or pr["head"])}</h3>\n    <p>{esc(text or pr["text"])}</p>\n'
        f'    <div class="actions"><button class="btn" type="button" data-quote="{esc(pr["quote"])}"{qty}>Solicitar cotización {ARCS}</button>'
        f'<a class="link" href="../{pr["page"]}">Conocer más {ARROW}</a></div>\n  </div>\n</aside>'
    )


def render_body(p, known):
    warn = []
    out, toc, faqs = [], [], []
    lines = p["body"].split("\n")
    i = 0
    para = []

    def flush():
        if para:
            out.append(f"<p>{inline(' '.join(para), known, warn)}</p>")
            para.clear()

    while i < len(lines):
        ln = lines[i].rstrip()
        st = ln.strip()
        if not st:
            flush(); i += 1; continue
        if st.startswith("?? "):
            flush()
            q = st[3:].strip()
            ans = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("?? "):
                if lines[i].strip():
                    ans.append(lines[i].strip())
                i += 1
            faqs.append((q, " ".join(ans)))
            continue
        if st.startswith("## "):
            flush()
            t = st[3:].strip()
            hid = slugify(t)
            toc.append((hid, t))
            out.append(f'<h2 id="{hid}">{inline(t, known, warn)}</h2>')
        elif st.startswith("### "):
            flush()
            out.append(f"<h3>{inline(st[4:].strip(), known, warn)}</h3>")
        elif st.startswith("[[cta"):
            flush()
            m = re.match(r"\[\[cta(?::([^|\]]+))?(?:\|([^|\]]*))?(?:\|([^\]]*))?\]\]", st)
            out.append(cta_block((m.group(1) or p["product"]).strip(), m.group(2), m.group(3)))
        elif st.startswith("> "):
            flush()
            buf = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                buf.append(lines[i].strip()[1:].strip())
                i += 1
            out.append(f'<aside class="callout"><p>{inline(" ".join(buf), known, warn)}</p></aside>')
            continue
        elif st.startswith("|"):
            flush()
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                r = lines[i].strip()
                if not re.match(r"^\|[\s:|-]+\|$", r):
                    rows.append([c.strip() for c in r.strip("|").split("|")])
                i += 1
            th = "".join(f"<th scope=\"col\">{inline(c, known, warn)}</th>" for c in rows[0])
            tb = "".join(
                "<tr>" + "".join(
                    (f'<th scope="row">{inline(c, known, warn)}</th>' if k == 0 else f"<td>{inline(c, known, warn)}</td>")
                    for k, c in enumerate(r)) + "</tr>"
                for r in rows[1:])
            out.append(f'<div class="table"><table><thead><tr>{th}</tr></thead><tbody>{tb}</tbody></table></div>')
            continue
        elif re.match(r"^- ", st) or re.match(r"^\d+\. ", st):
            flush()
            ordered = bool(re.match(r"^\d+\. ", st))
            items = []
            while i < len(lines):
                s2 = lines[i].strip()
                m = re.match(r"^(?:- |\d+\. )(.*)", s2)
                if m and (bool(re.match(r"^\d+\. ", s2)) == ordered):
                    items.append(m.group(1))
                    i += 1
                elif s2 and not m and items and lines[i].startswith("  "):
                    items[-1] += " " + s2
                    i += 1
                else:
                    break
            tag = "ol" if ordered else "ul"
            if items and all(x.startswith("[ ] ") for x in items):
                out.append('<ul class="checklist">' + "".join(
                    f"<li>{inline(x[4:], known, warn)}</li>" for x in items) + "</ul>")
            else:
                out.append(f"<{tag}>" + "".join(f"<li>{inline(x, known, warn)}</li>" for x in items) + f"</{tag}>")
            continue
        else:
            para.append(st)
        i += 1
    flush()
    if warn:
        print(f"  ! {p['slug']}: enlaces a artículos inexistentes: {sorted(set(warn))}")
    return "\n".join(out), toc, faqs, warn


def strip_markup(s):
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"[*#>|]|\[\[.*?\]\]|\?\? ", " ", s)
    return re.sub(r"\s+", " ", s).strip()


# --------------------------------------------------------------- piezas
def head(title, desc, canonical, image, og_type="article", extra_ld=None, prefix="../"):
    ld = json.dumps({"@context": "https://schema.org", "@graph": extra_ld or []}, ensure_ascii=False)
    return f"""<!doctype html>
<html lang="es-MX" class="no-js">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{canonical}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#ffffff">
<link rel="icon" type="image/png" sizes="512x512" href="{prefix}assets/HolaTap-favicon-512.png">
<link rel="apple-touch-icon" href="{prefix}assets/HolaTap-favicon-512.png">
<link rel="alternate" type="application/rss+xml" title="Blog HolaTap" href="{SITE}/blog/feed.xml">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="HolaTap">
<meta property="og:locale" content="es_MX">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{image}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{image}">
<link rel="preload" as="font" type="font/woff2" href="{prefix}assets/manrope-latin-wght-normal.woff2" crossorigin>
<link rel="stylesheet" href="{prefix}style.css">
<link rel="stylesheet" href="{prefix}blog.css">
<script defer src="{prefix}site.js"></script>
<script defer src="{prefix}blog.js"></script>
<script type="application/ld+json">{ld}</script>
</head>
<body class="blog">
<a class="skip" href="#main">Saltar al contenido</a>
{SPRITE}
{site_header()}
<main id="main">
"""


def tail():
    return f"</main>\n{site_footer()}</body>\n</html>\n"


ORG = {"@type": "Organization", "@id": f"{SITE}/#org", "name": "HolaTap", "url": f"{SITE}/",
       "logo": f"{SITE}/assets/HolaTap-favicon-512.png"}


def crumbs_ld(items):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": k + 1, "name": n, "item": u} for k, (n, u) in enumerate(items)]}


def final_section(title, lead="Cuéntanos qué necesitas y te enviamos precio, tiempos y una propuesta de diseño, sin compromiso."):
    return f"""<section class="final rule">
  {rel(FINAL_JUNGLE)}
  <div class="wrap">
    <h2 class="display split">{esc(title)}</h2>
    <p class="lead" data-reveal>{esc(lead)}</p>
    <div class="actions" data-reveal style="--k:1">
      <button class="btn lg" type="button" data-quote="">Solicitar cotización {ARCS}</button>
      <a class="link" href="../catalogo.html">Ver catálogo {ARROW}</a>
    </div>
  </div>
</section>
"""


def img_for(p, images):
    im = images.get(p["slug"])
    if im:
        return im
    return {"file": "../assets/tarjeta-sola.webp", "sm": "../assets/tarjeta-sola.webp", "w": 1400, "h": 904,
            "abs": f"{SITE}/assets/tarjeta-sola.webp"}


def card(p, images, big=False, lazy=True):
    im = img_for(p, images)
    cat = CATS[p["cat"]][0]
    src = im["file"] if big else im["sm"]
    w, h = (1600, 900) if im.get("author") else (im["w"], im["h"])
    if not big and im.get("author"):
        w, h = 800, 450
    text = esc((p["title"] + " " + p["desc"] + " " + cat).lower())
    loading = ' loading="lazy"' if lazy else ' fetchpriority="high"'
    return (
        f'<article class="post-card{" big" if big else ""}" data-cat="{p["cat"]}" data-text="{text}">\n'
        f'  <a class="post-card-img" href="{p["slug"]}.html" tabindex="-1" aria-hidden="true"><img src="{src}" alt="" width="{w}" height="{h}"{loading}></a>\n'
        f'  <div class="post-card-body">\n'
        f'    <p class="post-meta"><a href="tema-{p["cat"]}.html">{esc(cat)}</a><span aria-hidden="true">·</span>{p["mins"]} min</p>\n'
        f'    <h3><a href="{p["slug"]}.html">{esc(p["title"])}</a></h3>\n'
        f'    <p>{esc(p["desc"])}</p>\n'
        f'  </div>\n</article>'
    )


def topic_nav(current=None, filtering=False):
    cur0 = ' aria-current="page"' if current is None else ""
    fil0 = ' data-filter="all"' if filtering else ""
    items = [f'<a href="index.html"{cur0}{fil0}>Todos</a>']
    for k, (n, _) in CATS.items():
        cur = ' aria-current="page"' if current == k else ""
        fil = f' data-filter="{k}"' if filtering else ""
        items.append(f'<a href="tema-{k}.html"{cur}{fil}>{esc(n)}</a>')
    return '<nav class="topics" aria-label="Temas del blog">' + "".join(items) + "</nav>"


# --------------------------------------------------------------- páginas
def build_post(p, posts, images, known):
    body, toc, faqs, warn = render_body(p, known)
    im = img_for(p, images)
    cat_name = CATS[p["cat"]][0]
    url = f"{SITE}/blog/{p['slug']}.html"
    title = p.get("seo") or f"{p['title']} | HolaTap"
    if len(title) > 70 and not p.get("seo"):
        title = p["title"]
    pr = PRODUCTS[p["product"]]

    # Relacionados: mismo tema primero, en orden circular; luego otros temas.
    same = [q for q in posts if q["cat"] == p["cat"] and q is not p]
    k = same.index(next((q for q in same if posts.index(q) > posts.index(p)), same[0])) if same else 0
    related = (same[k:] + same[:k])[:3]
    if len(related) < 3:
        related += [q for q in posts if q is not p and q not in related][: 3 - len(related)]

    ld = [
        ORG,
        {"@type": "BlogPosting", "@id": url + "#post", "headline": p["title"][:110], "description": p["desc"],
         "image": im["abs"], "datePublished": p["date"].isoformat(), "dateModified": p["date"].isoformat(),
         "author": {"@id": f"{SITE}/#org"}, "publisher": {"@id": f"{SITE}/#org"},
         "mainEntityOfPage": url, "articleSection": cat_name, "inLanguage": "es-MX", "wordCount": p["words"]},
        crumbs_ld([("Inicio", f"{SITE}/"), ("Blog", f"{SITE}/blog/"), (cat_name, f"{SITE}/blog/tema-{p['cat']}.html"), (p["title"], url)]),
    ]
    if faqs:
        ld.append({"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_markup(a)}} for q, a in faqs]})

    tldr = [x.strip() for x in p.get("tldr", "").split("|") if x.strip()]
    tldr_html = ""
    if tldr:
        tldr_html = '<div class="tldr"><h2>En resumen</h2><ul>' + "".join(
            f"<li>{inline(x, known, warn)}</li>" for x in tldr) + "</ul></div>"

    faq_html = ""
    if faqs:
        toc.append(("preguntas-frecuentes", "Preguntas frecuentes"))
        faq_html = '<section class="post-faq"><h2 id="preguntas-frecuentes">Preguntas frecuentes</h2>' + "".join(
            f'<details><summary>{inline(q, known, warn)}<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></summary><p>{inline(a, known, warn)}</p></details>'
            for q, a in faqs) + "</section>"

    toc_html = '<nav class="toc" aria-label="En este artículo"><h2>En este artículo</h2><ol>' + "".join(
        f'<li><a href="#{h}">{esc(t)}</a></li>' for h, t in toc) + "</ol></nav>"

    credit = ""
    if im.get("author"):
        credit = (f'<figcaption>Foto: <a href="{esc(im["author_url"])}" target="_blank" rel="noopener">{esc(im["author"])}</a> en '
                  f'<a href="{esc(im["photo_url"])}" target="_blank" rel="noopener">Unsplash</a></figcaption>')

    qty = f' data-qty="{pr["qty"]}"' if pr.get("qty") else ""
    share_text = esc(p["title"])
    from urllib.parse import quote as q_
    share = (
        '<div class="share"><span>Comparte este artículo</span>'
        f'<a href="https://wa.me/?text={q_(p["title"] + " " + url)}" target="_blank" rel="noopener">WhatsApp</a>'
        f'<a href="https://www.linkedin.com/sharing/share-offsite/?url={q_(url)}" target="_blank" rel="noopener">LinkedIn</a>'
        f'<a href="https://x.com/intent/post?url={q_(url)}&amp;text={q_(p["title"])}" target="_blank" rel="noopener">X</a>'
        f'<a href="https://www.facebook.com/sharer/sharer.php?u={q_(url)}" target="_blank" rel="noopener">Facebook</a>'
        f'<button type="button" class="copy-link" data-url="{url}">Copiar enlace</button></div>'
    )

    w, h = (1600, 900) if im.get("author") else (im["w"], im["h"])
    page = head(title, p["desc"], url, im["abs"], "article", ld)
    page += f"""
<section class="page-hero post-hero">
  {rel(HERO_JUNGLE)}
  <div class="wrap">
    <nav class="crumbs" aria-label="Migas de pan"><ol><li><a href="../index.html">Inicio</a></li><li><a href="index.html">Blog</a></li><li><a href="tema-{p['cat']}.html">{esc(cat_name)}</a></li></ol></nav>
    <h1 class="post-title split">{esc(p['title'])}</h1>
    <p class="lead" data-reveal>{inline(p['dek'], known, warn)}</p>
    <p class="post-meta" data-reveal style="--k:1"><a href="tema-{p['cat']}.html">{esc(cat_name)}</a><span aria-hidden="true">·</span>{p['mins']} min de lectura<span aria-hidden="true">·</span><time datetime="{p['date'].isoformat()}">{fecha(p['date'])}</time><span aria-hidden="true">·</span>Equipo HolaTap</p>
  </div>
</section>
<figure class="post-cover wrap">
  <img src="{im['file']}" alt="{esc(p.get('alt', p['title']))}" width="{w}" height="{h}" fetchpriority="high">
  {credit}
</figure>
<div class="wrap post-layout">
  <article class="prose">
    {tldr_html}
    {body}
    {faq_html}
    {share}
  </article>
  <aside class="post-aside">
    {toc_html}
    <div class="aside-cta">
      <img src="../assets/{pr['img']}" alt="{esc(pr['name'])}" width="{pr['w']}" height="{pr['h']}" loading="lazy">
      <p class="post-cta-name">{esc(pr['name'])}</p>
      <p>{esc(pr['head'])}</p>
      <button class="btn" type="button" data-quote="{esc(pr['quote'])}"{qty}>Solicitar cotización {ARCS}</button>
      <a class="link" href="../{pr['page']}">Ver detalles {ARROW}</a>
    </div>
  </aside>
</div>
<section class="section rule related">
  <div class="wrap">
    <div class="related-head"><h2 class="h2 split">Sigue leyendo.</h2><a class="link" href="tema-{p['cat']}.html">Más de {esc(cat_name.lower())} {ARROW}</a></div>
    <div class="post-grid three">
      {"".join(card(q, images) for q in related)}
    </div>
  </div>
</section>
{final_section(FINALS[p['cat']])}"""
    page += tail()
    (OUT / f"{p['slug']}.html").write_text(page)
    return warn


def build_index(posts, images):
    url = f"{SITE}/blog/"
    title = "Blog de tarjetas NFC, networking y negocios | HolaTap"
    desc = (f"{len(posts)} guías y artículos sobre NFC, chips y tarjetas de presentación digitales, networking, "
            "reseñas de Google y sustentabilidad. Aprende y elige mejor.")
    feat = posts[0]
    ld = [ORG, {"@type": "Blog", "@id": url + "#blog", "name": "Blog HolaTap", "url": url, "inLanguage": "es-MX",
                "publisher": {"@id": f"{SITE}/#org"},
                "blogPost": [{"@type": "BlogPosting", "headline": p["title"][:110], "url": f"{SITE}/blog/{p['slug']}.html",
                              "datePublished": p["date"].isoformat()} for p in posts]},
          crumbs_ld([("Inicio", f"{SITE}/"), ("Blog", url)])]
    page = head(title, desc, url, f"{SITE}/assets/og-holatap.jpg", "website", ld)
    page += f"""
<section class="page-hero blog-hero">
  {rel(HERO_JUNGLE)}
  <div class="wrap">
    <nav class="crumbs" aria-label="Migas de pan"><ol><li><a href="../index.html">Inicio</a></li><li aria-current="page">Blog</li></ol></nav>
    <div class="blog-hero-grid">
      <h1 class="h1 split">Todo lo que querías saber del NFC. Y de cerrar más ventas.</h1>
      <div data-reveal>
        <p class="lead">{len(posts)} artículos escritos para que entiendas la tecnología, te presentes mejor y conviertas cada saludo en un cliente. Sin tecnicismos de más ni promesas de menos.</p>
        <form class="blog-search" role="search" action="index.html" onsubmit="return false">
          <label for="q" class="sr">Buscar en el blog</label>
          <svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="q" name="q" type="search" placeholder="Busca: chip NFC, iPhone, reseñas, ecológico…" autocomplete="off">
        </form>
      </div>
    </div>
  </div>
</section>
<section class="blog-feature wrap">
  {card(feat, images, big=True, lazy=False)}
</section>
<section class="section tight blog-list" id="articulos">
  <div class="wrap">
    {topic_nav(None, filtering=True)}
    <p class="blog-count" aria-live="polite"><span data-total>{len(posts) - 1}</span> artículos</p>
    <div class="post-grid" data-grid>
      {"".join(card(p, images) for p in posts[1:])}
    </div>
    <p class="blog-empty" hidden>No encontramos artículos con esa búsqueda. Prueba con otra palabra o <a href="#" data-quote="">pregúntanos directamente</a>.</p>
  </div>
</section>
{final_section("¿Prefieres que te lo expliquemos en persona?", "Cuéntanos qué necesitas y te respondemos con precio, tiempos y una propuesta de diseño para tu tarjeta NFC.")}"""
    page += tail()
    (OUT / "index.html").write_text(page)


def build_topic(cat, posts, images):
    name, intro = CATS[cat]
    items = [p for p in posts if p["cat"] == cat]
    url = f"{SITE}/blog/tema-{cat}.html"
    title = f"{name}: artículos y guías | Blog HolaTap"
    ld = [ORG, {"@type": "CollectionPage", "name": name, "url": url, "description": intro, "inLanguage": "es-MX",
                "isPartOf": {"@id": f"{SITE}/blog/#blog"}},
          crumbs_ld([("Inicio", f"{SITE}/"), ("Blog", f"{SITE}/blog/"), (name, url)])]
    page = head(title, f"{intro} {len(items)} artículos del blog de HolaTap.", url, f"{SITE}/assets/og-holatap.jpg", "website", ld)
    page += f"""
<section class="page-hero blog-hero">
  {rel(HERO_JUNGLE)}
  <div class="wrap">
    <nav class="crumbs" aria-label="Migas de pan"><ol><li><a href="../index.html">Inicio</a></li><li><a href="index.html">Blog</a></li><li aria-current="page">{esc(name)}</li></ol></nav>
    <h1 class="h1 split" style="max-width:16ch">{esc(name)}.</h1>
    <p class="lead" data-reveal style="margin-top:26px">{esc(intro)}</p>
  </div>
</section>
<section class="section tight blog-list">
  <div class="wrap">
    {topic_nav(cat)}
    <p class="blog-count">{len(items)} artículos</p>
    <div class="post-grid">
      {"".join(card(p, images, lazy=k > 2) for k, p in enumerate(items))}
    </div>
  </div>
</section>
{final_section(FINALS[cat])}"""
    page += tail()
    (OUT / f"tema-{cat}.html").write_text(page)


def build_feed(posts):
    items = "".join(
        f"<item><title>{esc(p['title'])}</title><link>{SITE}/blog/{p['slug']}.html</link>"
        f"<guid>{SITE}/blog/{p['slug']}.html</guid><description>{esc(p['desc'])}</description>"
        f"<category>{esc(CATS[p['cat']][0])}</category>"
        f"<pubDate>{p['date'].strftime('%a, %d %b %Y')} 09:00:00 -0600</pubDate></item>\n"
        for p in posts)
    (OUT / "feed.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>'
        f"<title>Blog HolaTap</title><link>{SITE}/blog/</link><language>es-MX</language>"
        "<description>NFC, tarjetas de presentación digitales, networking y negocios.</description>\n"
        f"{items}</channel></rss>\n")


def build_sitemap(posts):
    sm = (ROOT / "sitemap.xml").read_text()
    sm = re.sub(r"<url><loc>https://holatap\.com\.mx/blog/[^<]*</loc>.*?</url>\n?", "", sm)
    add = [f"<url><loc>{SITE}/blog/</loc><lastmod>{TODAY}</lastmod><priority>0.8</priority></url>"]
    add += [f"<url><loc>{SITE}/blog/tema-{c}.html</loc><lastmod>{TODAY}</lastmod><priority>0.6</priority></url>" for c in CATS]
    add += [f"<url><loc>{SITE}/blog/{p['slug']}.html</loc><lastmod>{p['date']}</lastmod><priority>0.6</priority></url>" for p in posts]
    sm = sm.replace("</urlset>", "\n".join(add) + "\n</urlset>")
    (ROOT / "sitemap.xml").write_text(sm)


def main():
    posts = parse_posts()
    imgs_path = SRC / "images.json"
    images = json.loads(imgs_path.read_text()) if imgs_path.exists() else {}
    known = {p["slug"] for p in posts}
    for p in posts:
        text = strip_markup(p["body"])
        p["words"] = len(text.split())
        p["mins"] = max(3, math.ceil(p["words"] / 220))
    OUT.mkdir(exist_ok=True)
    bad = []
    for p in posts:
        bad += build_post(p, posts, images, known)
    build_index(posts, images)
    for c in CATS:
        build_topic(c, posts, images)
    build_feed(posts)
    build_sitemap(posts)
    words = sum(p["words"] for p in posts)
    print(f"{len(posts)} artículos · {words:,} palabras · promedio {words // max(1, len(posts))} · sin foto: "
          f"{[p['slug'] for p in posts if p['slug'] not in images]}")
    for c in CATS:
        print(f"  {c}: {sum(1 for p in posts if p['cat'] == c)}")
    if bad:
        print("Enlaces rotos:", sorted(set(bad)))


if __name__ == "__main__":
    main()
