# Visualizador 3D (/3dViewer)

Página estática em `public/3dViewer/` (three.js r170 via CDN): modelo GLB, partes da receita
e tingimento pela cor do reino (recolor em HSV preservando o sombreamento).

## Adicionar modelos
1. Extrair do APK (no seu PC): `pip install UnityPy trimesh pillow` e
   `python3 extract_regnum_assets.py --apk RegnumViewer.apk --out ./out --prefix m`
2. Copiar `out/glb/model_<key>.glb` para `public/3dViewer/assets/glb/<key>.glb`
   e a receita para `public/3dViewer/assets/recipes/<key>.json`.
3. Incluir a key em `READY` no `public/3dViewer/index.html`.

Os modelos são da NGD Studios (Champions of Regnum): confirme a permissão antes de publicar mais itens.

## Modelos com partes separadas (formato atual)
Os GLBs gerados pelo extrator trazem uma submalha por parte, com o nó nomeado
`parte|shader|tex` — não precisam de receita. Copie `model_<key>.glb` para
`public/3dViewer/assets/glb/<key>.glb` e acrescente `{"key","parts"}` em
`public/3dViewer/assets/models.json`; o viewer lê essa lista (navegação ‹ › e setas).
