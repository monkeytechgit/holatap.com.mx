#!/usr/bin/env python3
"""Descarga una foto de portada de Unsplash por artículo (licencia Unsplash, uso libre).

Uso: python3 _blog/fetch_images.py [slug ...]
- Lee la búsqueda del campo `img:` de cada artículo.
- Descarta fotos Unsplash+ (de pago) y repetidas.
- Guarda assets/blog/<slug>.webp (1600×900) y <slug>-sm.webp (800×450).
- Registra fotógrafo y enlace en _blog/images.json para el crédito.
Para cambiar una foto: borra su entrada de images.json, ajusta `img:` y vuelve a correr.
"""
import io
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

ROOT = build.ROOT
OUT = ROOT / "assets" / "blog"
DB = build.SRC / "images.json"
UA = {"User-Agent": "curl/8.7.1", "Accept": "*/*"}


def get(url, tries=6):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or k == tries - 1:
                raise
            wait = 60 * (k + 1)
            print(f"  … límite de Unsplash, espero {wait}s", flush=True)
            time.sleep(wait)


def search(q):
    url = "https://unsplash.com/napi/search/photos?" + urllib.parse.urlencode(
        {"query": q, "per_page": 30, "orientation": "landscape"})
    return json.loads(get(url))["results"]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    db = json.loads(DB.read_text()) if DB.exists() else {}
    used = {v["id"] for v in db.values()}
    only = set(sys.argv[1:])
    for p in build.parse_posts():
        s = p["slug"]
        if (only and s not in only) or (not only and s in db):
            continue
        q = p.get("img") or p["title"]
        try:
            res = search(q)
        except Exception as e:
            print("x", s, e); continue
        pick = None
        for r in res:
            if r.get("premium") or r.get("plus") or "plus.unsplash" in r["urls"]["raw"]:
                continue
            if r["id"] in used or r["width"] < r["height"]:
                continue
            pick = r
            break
        if not pick:
            print("· sin resultado", s, q); continue
        raw = pick["urls"]["raw"]
        data = get(raw + ("&" if "?" in raw else "?") + "w=1800&h=1013&fit=crop&crop=entropy&q=82&fm=jpg")
        im = Image.open(io.BytesIO(data)).convert("RGB")
        # recorte exacto 16:9
        w, h = im.size
        th = round(w * 9 / 16)
        if th <= h:
            top = (h - th) // 2
            im = im.crop((0, top, w, top + th))
        else:
            tw = round(h * 16 / 9)
            left = (w - tw) // 2
            im = im.crop((left, 0, left + tw, h))
        im.resize((1600, 900), Image.LANCZOS).save(OUT / f"{s}.webp", "WEBP", quality=72, method=6)
        im.resize((800, 450), Image.LANCZOS).save(OUT / f"{s}-sm.webp", "WEBP", quality=70, method=6)
        u = pick["user"]
        ref = "?utm_source=holatap&utm_medium=referral"
        db[s] = {
            "id": pick["id"],
            "file": f"../assets/blog/{s}.webp",
            "sm": f"../assets/blog/{s}-sm.webp",
            "abs": f"{build.SITE}/assets/blog/{s}.webp",
            "w": 1600, "h": 900,
            "author": u["name"],
            "author_url": f"https://unsplash.com/@{u['username']}{ref}",
            "photo_url": pick["links"]["html"] + ref,
            "query": q,
            "desc": pick.get("alt_description") or "",
        }
        used.add(pick["id"])
        DB.write_text(json.dumps(db, ensure_ascii=False, indent=1))
        print("✓", s, "←", u["name"], "|", (pick.get("alt_description") or "")[:70])
        time.sleep(6)


if __name__ == "__main__":
    main()
