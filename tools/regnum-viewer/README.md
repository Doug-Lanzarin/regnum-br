# Provador 3D (/3dViewer)

A página `public/3dViewer/index.html` monta personagens do Champions of Regnum
(reino, classe, raça/sexo, trajes, armaduras, elmos, armas, escudos e aljavas)
com os dados extraídos do app **RegnumViewer.apk**. Os modelos, texturas e animações
são da NGD Studios.

## Regerar os dados

Requer Python 3.10+ com `UnityPy`, `numpy` e `Pillow` (WebP).

```bash
unzip RegnumViewer.apk 'assets/bin/Data/*' -d apk_x
python build_provador.py apk_x/assets/bin/Data public/3dViewer/data
```

Gera em `public/3dViewer/data/`:

- `catalog.json`: catálogo do próprio app (avatares, armaduras por categoria, armas, elmos, aljavas, reinos)
- `mesh/*.bin`: malhas com esqueleto (formato descrito no topo do script)
- `anim/*.json`: poses paradas (as chaves são deltas sobre a pose base de cada osso)
- `tex/*.webp`: texturas já tingidas pelo app

`extract_regnum_assets.py` é o extrator antigo do kit (malhas estáticas); não é mais usado pela página.
