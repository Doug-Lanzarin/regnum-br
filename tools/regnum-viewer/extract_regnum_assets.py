#!/usr/bin/env python3
"""
extract_regnum_assets.py
------------------------
Extrai os assets de personagem/armadura de um APK Unity (IL2CPP) do tipo
"Regnum Viewer" para formatos web (GLB + PNG) + um catalogo JSON.

Como funciona o app original (descoberto por engenharia reversa):
- cada item tem um TextAsset JSON ("receita"): id, parts[], bones[], offsets.
  parts[] = {name, shader, tex, mat, alpha} -> uma submalha por regiao do corpo.
- a geometria vem como Mesh serializada Unity; texturas como Texture2D.
- os ids (ex. 54743) sao os IDs de item do proprio Champions of Regnum.

Saida (em --out):
  catalog.json                 -> lista de todas as receitas (id, parts, bones)
  glb/model_<id>.glb           -> malha convertida p/ glTF binario (web)
  tex/tex_<id>.png             -> texturas
  recipes/<id>.json            -> receita individual (p/ montar/tingir no viewer)

Uso:
  python3 extract_regnum_assets.py --apk RegnumViewer.apk --out ./out
  python3 extract_regnum_assets.py --data /caminho/para/assets/bin/Data --out ./out
  # filtros opcionais:
  python3 extract_regnum_assets.py --apk app.apk --out ./out --only m54743,c53114
  python3 extract_regnum_assets.py --apk app.apk --out ./out --prefix m   # so armaduras/corpos

Requer: pip install UnityPy trimesh pillow
Obs: a conversao aqui preserva geometria + UV + textura. O rig/esqueleto e
as animacoes completas (skinning) NAO sao reexportados por este script simples;
para isso use AssetRipper (exporta FBX/glTF com bones e AnimationClips) e so
reaproveite este script para o catalogo + texturas.
"""
import argparse, os, json, sys, zipfile, tempfile, shutil

def log(*a): print(*a, file=sys.stderr)

def load_env(apk, data):
    import UnityPy
    if data:
        return UnityPy.load(data), None
    # APK: extrai so a pasta Data para um tmp e carrega
    tmp = tempfile.mkdtemp(prefix="regnum_")
    with zipfile.ZipFile(apk) as z:
        members = [m for m in z.namelist() if m.startswith("assets/bin/Data/")]
        if not members:
            raise SystemExit("Nao achei assets/bin/Data/ no APK (e um build Unity?)")
        z.extractall(tmp, members)
    return UnityPy.load(os.path.join(tmp, "assets", "bin", "Data")), tmp

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk")
    ap.add_argument("--data")
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", help="lista de keys separada por virgula (ex: m54743,c53114)")
    ap.add_argument("--prefix", help="so keys que comecam com este prefixo (m/c/h/q)")
    ap.add_argument("--limit", type=int, default=0, help="limite de GLBs exportados (0 = todos)")
    args = ap.parse_args()
    if not args.apk and not args.data:
        raise SystemExit("informe --apk OU --data")

    import trimesh
    env, tmp = load_env(args.apk, args.data)

    os.makedirs(os.path.join(args.out, "glb"), exist_ok=True)
    os.makedirs(os.path.join(args.out, "tex"), exist_ok=True)
    os.makedirs(os.path.join(args.out, "recipes"), exist_ok=True)

    meshes, textures, recipes = {}, {}, {}
    for obj in env.objects:
        t = obj.type.name
        try:
            if t == "Mesh":
                d = obj.read(); meshes[d.m_Name] = obj
            elif t == "Texture2D":
                d = obj.read(); textures[d.m_Name] = obj
            elif t == "TextAsset":
                d = obj.read(); nm = d.m_Name
                raw = d.m_Script
                b = raw.encode("utf-8", "surrogateescape") if isinstance(raw, str) else bytes(raw)
                s = b.decode("utf-8", "replace").strip()
                if s.startswith("{"):
                    try: recipes[nm] = json.loads(s)
                    except Exception: pass
        except Exception:
            pass

    log(f"meshes={len(meshes)} textures={len(textures)} recipes={len(recipes)}")

    # catalogo
    catalog = []
    for nm, j in recipes.items():
        if "parts" not in j: continue
        catalog.append({"key": nm, "id": j.get("id"), "nv": j.get("nv"),
                        "bones": len(j.get("bones", [])),
                        "parts": [{"name": p.get("name"), "shader": p.get("shader"),
                                   "tex": p.get("tex"), "mat": p.get("mat"),
                                   "alpha": p.get("alpha")} for p in j.get("parts", [])]})
        json.dump(j, open(os.path.join(args.out, "recipes", f"{nm}.json"), "w"),
                  ensure_ascii=False, indent=1)
    json.dump(catalog, open(os.path.join(args.out, "catalog.json"), "w"),
              ensure_ascii=False, indent=1)
    log(f"catalogo: {len(catalog)} itens -> catalog.json")

    def tex_name(tid):
        for c in (f"t{tid}", str(tid), f"m{tid}", f"c{tid}"):
            if c in textures: return c
        return None

    # seleciona keys a exportar
    keys = list(meshes.keys())
    if args.only:
        want = set(args.only.split(","))
        keys = [k for k in keys if k in want]
    elif args.prefix:
        keys = [k for k in keys if k.startswith(args.prefix)]
    if args.limit:
        keys = keys[:args.limit]

    exported = 0
    for key in keys:
        try:
            m = meshes[key].read()
            obj_txt = m.export()  # OBJ (pos/uv/normais)
        except Exception as e:
            log(f"  [skip] {key}: mesh read {e}"); continue
        # OBJ -> trimesh -> GLB
        try:
            import io
            tm = trimesh.load(io.StringIO(obj_txt), file_type="obj", force="mesh")
        except Exception as e:
            log(f"  [skip] {key}: trimesh {e}"); continue
        # anexa textura base da 1a parte, se houver receita
        png_rel = None
        if key in recipes:
            for p in recipes[key].get("parts", []):
                tn = tex_name(p.get("tex"))
                if tn:
                    try:
                        img = textures[tn].read().image
                        png = os.path.join(args.out, "tex", f"{tn}.png")
                        if not os.path.exists(png): img.save(png)
                        png_rel = f"tex/{tn}.png"
                        try:
                            from PIL import Image
                            tm.visual = trimesh.visual.TextureVisuals(
                                uv=tm.visual.uv if hasattr(tm.visual, "uv") else None,
                                image=Image.open(png))
                        except Exception:
                            pass
                    except Exception as e:
                        log(f"    tex {tn} falhou: {e}")
                    break
        glb = os.path.join(args.out, "glb", f"model_{key}.glb")
        try:
            tm.export(glb)
            exported += 1
        except Exception as e:
            log(f"  [skip] {key}: glb export {e}")

    log(f"GLBs exportados: {exported} -> {os.path.join(args.out,'glb')}")
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    print(json.dumps({"catalog": len(catalog), "glb": exported,
                      "out": os.path.abspath(args.out)}))

if __name__ == "__main__":
    main()
