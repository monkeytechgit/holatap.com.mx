#!/usr/bin/env python3
"""Genera los sitemaps de www.holatap.com.mx a partir de las páginas reales.

Salida (en la raíz del sitio):
  sitemap.xml          índice de sitemaps (el que declara robots.txt)
  sitemap-paginas.xml  páginas del sitio + portada y temas del blog
  sitemap-blog.xml     artículos del blog

Reglas:
  - La URL de cada entrada es el <link rel="canonical"> de la página; se omiten páginas
    sin canonical, con noindex o cuyo canonical apunta a otra página.
  - lastmod solo cambia cuando cambia el contenido de <main> (huella guardada en
    _blog/sitemap-state.json); cambiar el menú o el pie no "refresca" todo el sitio.
  - Cada URL lista sus imágenes de contenido (extensión image de Google), sin logos.
  - Sin priority ni changefreq: Google los ignora.

Uso: python3 _blog/sitemap.py   (build.py lo llama al final)
"""
import hashlib
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urljoin
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
STATE = Path(__file__).resolve().parent / "sitemap-state.json"
SITE = "https://www.holatap.com.mx"
TODAY = date.today().isoformat()

# Orden de las páginas del sitio (lo demás va después, alfabético)
ORDER = [
    "index.html", "catalogo.html", "tarjeta-nfc.html", "tarjeta-metalica.html",
    "tarjeta-resenas-google.html", "para-equipos.html", "plataforma.html",
    "tarjetas-ecologicas.html", "como-funciona.html", "resenas.html",
    "preguntas-frecuentes.html", "blog/index.html",
]
SKIP_IMG = re.compile(r"(logo|favicon|avatar|icon|sprite)", re.I)


def read_page(path):
    html = path.read_text(encoding="utf-8")
    m = re.search(r'<link rel="canonical" href="([^"]+)"', html)
    if not m:
        return None
    if re.search(r'<meta name="robots" content="[^"]*noindex', html, re.I):
        return None
    loc = m.group(1)
    page_url = SITE + "/" + path.relative_to(ROOT).as_posix()
    own = {page_url, page_url.replace("/index.html", "/")}
    if loc not in own:
        return None  # el canonical apunta a otra página
    main = re.search(r"<main\b.*?</main>", html, re.S)
    body = main.group(0) if main else html
    # quita atributos que cambian sin cambiar el contenido (p. ej. ids de animación)
    digest = hashlib.sha256(re.sub(r"\s+", " ", body).encode()).hexdigest()[:16]
    imgs = []
    og = re.search(r'<meta property="og:image" content="([^"]+)"', html)
    if og and "og-holatap" not in og.group(1):
        imgs.append(og.group(1))
    for src in re.findall(r'<img\b[^>]*?\bsrc="([^"]+)"', body):
        if src.startswith("data:") or SKIP_IMG.search(src):
            continue
        absu = urljoin(page_url, src)
        local = ROOT / absu.replace(SITE + "/", "", 1)
        if absu.startswith(SITE) and local.exists() and absu not in imgs:
            imgs.append(absu)
    # las miniaturas -sm son portadas de OTROS artículos (relacionados, listados):
    # cada foto se declara solo en su propio artículo
    imgs = [u for u in imgs if not u.endswith("-sm.webp")]
    return {"loc": loc, "hash": digest, "images": imgs[:1000]}


def url_xml(e):
    parts = [f"  <url>\n    <loc>{escape(e['loc'])}</loc>\n    <lastmod>{e['lastmod']}</lastmod>"]
    for img in e["images"]:
        parts.append(f"    <image:image><image:loc>{escape(img)}</image:loc></image:image>")
    parts.append("  </url>")
    return "\n".join(parts)


def write_urlset(name, entries):
    body = "\n".join(url_xml(e) for e in entries)
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n'
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
        f"{body}\n</urlset>\n"
    )
    (ROOT / name).write_text(xml, encoding="utf-8")


def write_index(parts):
    items = "\n".join(
        f"  <sitemap>\n    <loc>{SITE}/{name}</loc>\n    <lastmod>{lm}</lastmod>\n  </sitemap>"
        for name, lm in parts
    )
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{items}\n</sitemapindex>\n"
    )
    (ROOT / "sitemap.xml").write_text(xml, encoding="utf-8")


def main():
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    pages, posts = [], []
    files = sorted(ROOT.glob("*.html")) + sorted((ROOT / "blog").glob("*.html"))
    rank = {name: i for i, name in enumerate(ORDER)}
    seen = set()
    for f in files:
        rel = f.relative_to(ROOT).as_posix()
        if f.name.startswith("_"):
            continue
        e = read_page(f)
        if not e or e["loc"] in seen:
            continue
        seen.add(e["loc"])
        prev = state.get(e["loc"])
        e["lastmod"] = prev["lastmod"] if prev and prev["hash"] == e["hash"] else TODAY
        state[e["loc"]] = {"hash": e["hash"], "lastmod": e["lastmod"]}
        is_post = rel.startswith("blog/") and rel != "blog/index.html" and not f.name.startswith("tema-")
        e["key"] = (rank.get(rel, len(ORDER)), rel)
        (posts if is_post else pages).append(e)
    # olvida páginas que ya no existen
    state = {k: v for k, v in state.items() if k in seen}
    pages.sort(key=lambda e: e["key"])
    posts.sort(key=lambda e: (e["lastmod"], e["loc"]), reverse=True)

    write_urlset("sitemap-paginas.xml", pages)
    write_urlset("sitemap-blog.xml", posts)
    write_index([
        ("sitemap-paginas.xml", max(e["lastmod"] for e in pages)),
        ("sitemap-blog.xml", max(e["lastmod"] for e in posts)),
    ])
    STATE.write_text(json.dumps(state, indent=1, ensure_ascii=False, sort_keys=True) + "\n")
    n_img = sum(len(e["images"]) for e in pages + posts)
    print(f"sitemap: {len(pages)} páginas + {len(posts)} artículos · {n_img} imágenes")


if __name__ == "__main__":
    main()
