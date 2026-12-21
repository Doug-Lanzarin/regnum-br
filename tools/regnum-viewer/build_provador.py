#!/usr/bin/env python3
"""
Gera os dados do provador 3D (/3dViewer) a partir do RegnumViewer.apk.

Uso (Python 3.10+, com UnityPy, numpy e Pillow):
    unzip RegnumViewer.apk 'assets/bin/Data/*' -d apk_x
    python build_provador.py apk_x/assets/bin/Data public/3dViewer/data

Saída:
    catalog.json         avatares, armaduras, armas, elmos, aljavas, reinos (do próprio app)
    mesh/<nome>.bin      malha com esqueleto (formato abaixo)
    anim/<id>.json       animações de pose parada
    tex/<nome>.webp      texturas (já vêm tingidas/assadas do app)

Formato .bin: u32 tamanho do JSON, JSON (utf-8) com {nv, ni, parts, bones, bind}, padding até 4,
depois por vértice: pos f32x3, normal i8x4, uv f32x2, ossos u8x4, pesos u8x4 (32 bytes);
e os índices (u16 ou u32, ver JSON "i32").

Tudo é convertido do espaço do Unity (mão esquerda) para o do three.js (mão direita) negando X.
"""
import json, os, re, struct, sys
import numpy as np
import UnityPy
from UnityPy.helpers.MeshHelper import MeshHandler

SRC, OUT = sys.argv[1], sys.argv[2]
for d in ('mesh', 'anim', 'tex'):
    os.makedirs(os.path.join(OUT, d), exist_ok=True)

env = UnityPy.load(SRC)
by = {'Mesh': {}, 'TextAsset': {}, 'Texture2D': {}, 'GameObject': {}}
objs = {}
for obj in env.objects:
    t = obj.type.name
    if t in by:
        try:
            by[t].setdefault(obj.peek_name(), obj)
        except Exception:
            pass

def text(name):
    d = by['TextAsset'][name].read()
    s = d.m_Script
    return s if isinstance(s, str) else bytes(s).decode('utf-8')

cat = json.loads(text('catalog'))

S = np.diag([-1.0, 1.0, 1.0, 1.0])
def conv_q(q):
    x, y, z, w = q
    return [x, -y, -z, w]
def conv_t(t):
    return [-t[0], t[1], t[2]]
def r(v, n=5):
    return [round(float(x), n) for x in v]

def mat(m):
    return np.array([[m.e00, m.e01, m.e02, m.e03], [m.e10, m.e11, m.e12, m.e13],
                     [m.e20, m.e21, m.e22, m.e23], [m.e30, m.e31, m.e32, m.e33]])

def export_mesh(name, out_name=None, bones=None, parts=None):
    """bones: lista [{n,p,q,t}] (receita) ; parts: [{name,start,count}]"""
    out = os.path.join(OUT, 'mesh', (out_name or name) + '.bin')
    if os.path.exists(out):
        return True
    if name not in by['Mesh']:
        return False
    m = by['Mesh'][name].read()
    rec = None
    if bones is None:
        rec = json.loads(text(name)) if name in by['TextAsset'] else {}
        bones = rec.get('bones', [])
        parts = rec.get('parts', [])
    h = MeshHandler(m); h.process()
    nv = len(h.m_Vertices)
    pos = np.array(h.m_Vertices, dtype=np.float32).reshape(nv, 3); pos[:, 0] *= -1
    nrm = np.array(h.m_Normals or [(0, 1, 0)] * nv, dtype=np.float32).reshape(nv, 3); nrm[:, 0] *= -1
    uv = np.array(h.m_UV0 or [(0, 0)] * nv, dtype=np.float32).reshape(nv, 2)
    uv[:, 1] = 1.0 - uv[:, 1]  # Unity: origem embaixo; three (flipY=false): origem em cima
    if h.m_BoneIndices:
        def four(a, dt):
            a = np.array(a, dtype=dt).reshape(nv, -1)  # algumas malhas têm 1 osso por vértice
            out = np.zeros((nv, 4), dt); out[:, :min(4, a.shape[1])] = a[:, :4]
            return out
        bi = four(h.m_BoneIndices, np.int32)
        bw = four(h.m_BoneWeights, np.float32) if h.m_BoneWeights else None
        if bw is None or not bw.any():
            bw = np.zeros((nv, 4), np.float32); bw[:, 0] = 1
    else:
        bi = np.zeros((nv, 4), np.int32); bw = np.zeros((nv, 4), np.float32); bw[:, 0] = 1
    s = bw.sum(1, keepdims=True); s[s == 0] = 1
    bw8 = np.round(bw / s * 255).astype(np.int32)
    bw8[:, 0] += 255 - bw8.sum(1)
    idx = np.array(h.m_IndexBuffer, dtype=np.uint32)
    tri = idx[: len(idx) // 3 * 3].reshape(-1, 3)[:, [0, 2, 1]].reshape(-1)  # inverte o sentido (X negado)
    i32 = int(nv > 65535)
    bind = [r((S @ mat(b) @ S).T.reshape(-1), 6) for b in m.m_BindPose]  # coluna-maior (three)
    meta = {
        'nv': nv, 'ni': int(len(tri)), 'i32': i32,
        'parts': [{'name': p.get('name'), 'start': p.get('start', 0), 'count': p.get('count', len(tri))} for p in (parts or [])],
        'bones': [{'n': b['n'].lower(), 'p': b['p'], 'q': r(conv_q(b['q']), 6), 't': r(conv_t(b['t']), 6)} for b in bones],
        'bind': bind,
    }
    js = json.dumps(meta, separators=(',', ':')).encode()
    head = struct.pack('<I', len(js)) + js
    head += b'\0' * ((4 - len(head) % 4) % 4)
    vb = bytearray(nv * 32)
    arr = np.frombuffer(vb, dtype=np.uint8).reshape(nv, 32)
    arr[:, 0:12] = pos.view(np.uint8).reshape(nv, 12)
    n8 = np.clip(np.round(nrm * 127), -127, 127).astype(np.int8)
    arr[:, 12:15] = n8.view(np.uint8)
    arr[:, 16:24] = uv.view(np.uint8).reshape(nv, 8)
    arr[:, 24:28] = np.clip(bi, 0, 255).astype(np.uint8)
    arr[:, 28:32] = np.clip(bw8, 0, 255).astype(np.uint8)
    ib = tri.astype(np.uint32 if i32 else np.uint16).tobytes()
    with open(out, 'wb') as f:
        f.write(head + bytes(vb) + ib)
    return True

def export_tex(name):
    if not name or name in ('t0', '0'):
        return None
    out = os.path.join(OUT, 'tex', name + '.webp')
    if os.path.exists(out):
        return name
    if name not in by['Texture2D']:
        return None
    img = by['Texture2D'][name].read().image
    img.save(out, 'WEBP', quality=82, method=4)
    return name

def export_anim(aid):
    out = os.path.join(OUT, 'anim', f'{aid}.json')
    if os.path.exists(out):
        return True
    name = f'a{aid}'
    if name not in by['TextAsset']:
        return False
    a = json.loads(text(name))
    tracks = []
    for t in a['tracks']:
        q = t.get('rq') or []
        p = t.get('tp') or []
        tracks.append({
            'n': t['n'].lower(),
            'rt': [round(x / 1000, 4) for x in t.get('rt', [])],
            'rq': [round(v, 5) for i in range(0, len(q), 4) for v in conv_q(q[i:i + 4])],
            'tt': [round(x / 1000, 4) for x in t.get('tt', [])],
            'tp': [round(v, 5) for i in range(0, len(p), 3) for v in conv_t(p[i:i + 3])],
        })
    json.dump({'id': aid, 'dur': a['dur'] / 1000, 'tracks': tracks}, open(out, 'w'), separators=(',', ':'))
    return True

def export_quiver(q):
    """aljavas são prefabs: GameObject q<id> -> SkinnedMeshRenderer(Standard_n) com ossos próprios"""
    go = by['GameObject'].get(f"q{q['id']}")
    if not go:
        return False
    root = go.read()
    def comps(g):
        for c in g.m_Component:
            ptr = c.component if hasattr(c, 'component') else c[1]
            yield ptr.deref()
    def transform_of(g):
        for o in comps(g):
            if o.type.name == 'Transform':
                return o.read()
    ok = False
    stack = [root]
    while stack:
        g = stack.pop()
        for o in comps(g):
            if o.type.name == 'SkinnedMeshRenderer':
                smr = o.read()
                mesh = smr.m_Mesh.deref().read()
                bt = [b.deref().read() for b in smr.m_Bones]
                names = [bb.m_GameObject.deref().peek_name().lower() for bb in bt]
                bones = []
                for bb, nm in zip(bt, names):
                    par = bb.m_Father.deref().read() if bb.m_Father and bb.m_Father.path_id else None
                    pn = par.m_GameObject.deref().peek_name().lower() if par else None
                    q_ = bb.m_LocalRotation; t_ = bb.m_LocalPosition
                    bones.append({'n': nm, 'p': names.index(pn) if pn in names else -1,
                                  'q': [q_.x, q_.y, q_.z, q_.w], 't': [t_.x, t_.y, t_.z]})
                pname = g.m_Name
                by['Mesh'].setdefault(f"__q{q['id']}_{pname}", smr.m_Mesh.deref())
                ok = export_mesh(f"__q{q['id']}_{pname}", f"q{q['id']}_{pname}", bones,
                                 [{'name': pname, 'start': 0, 'count': 0}]) or ok
        tr = transform_of(g)
        if tr:
            for ch in tr.m_Children:
                stack.append(ch.deref().read().m_GameObject.deref().read())
    return ok

# ---------- exporta ----------
miss = []
out_cat = {'kingdoms': cat['kingdoms'], 'avatars': [], 'armor': [], 'weapons': [], 'helmets': [], 'quivers': []}
for a in cat['avatars']:
    if not export_mesh(f"m{a['id']}"):
        miss.append(('body', a['id'])); continue
    a = dict(a)
    a['hair_mesh'] = f"c{a['hair']}" if a['hair'] and export_mesh(f"c{a['hair']}") else None
    for k in ('face_tex', 'body_tex', 'hair_tex', 'beard_tex'):
        a[k] = export_tex(f"t{a[k]}") if a[k] else None
    for k in ('idle', 'idle_shield', 'idle_bow', 'idle_staff'):
        if a.get(k) and not export_anim(a[k]):
            a[k] = a['idle']
    out_cat['avatars'].append(a)
for k in cat['kingdoms']:
    k['shield_tex'] = export_tex(f"t{k['shield_tex']}")

def slim_pieces(ps):
    res = []
    for p in ps:
        if export_tex(p['tex']):
            res.append({'part': p['part'], 'tex': p['tex'], 'cutout': bool(p.get('cutout')),
                        'blend': p.get('blend'), 'spec': p.get('spec_bright'), 'pow': p.get('spec_power'),
                        **({'index': p['index']} if 'index' in p else {})})
    return res

for x in cat['armor']:
    ps = slim_pieces(x['pieces'])
    if ps:
        out_cat['armor'].append({k: x[k] for k in ('nome', 'set', 'slot', 'sexo', 'classes', 'lamai') if k in x} | {'pieces': ps, **({'share': x['share']} if x.get('share') else {})})
for sec in ('weapons', 'helmets'):
    for x in cat[sec]:
        if not export_mesh(f"m{x['id']}"):
            miss.append((sec, x['id'])); continue
        ps = slim_pieces(x['pieces'])
        out_cat[sec].append({k: x[k] for k in ('id', 'nome', 'tipo', 'classes', 'bone') if k in x} | {'mesh': f"m{x['id']}", 'pieces': ps})
for q in cat['quivers']:
    try:
        ok = export_quiver(q)
    except Exception as e:
        print('quiver', q['id'], e, file=sys.stderr); ok = False
    if ok:
        out_cat['quivers'].append({'id': q['id'], 'nome': q['nome'], 'bone': q['bone'], 'pieces': slim_pieces(q['pieces'])})
    else:
        miss.append(('quiver', q['id']))

json.dump(out_cat, open(os.path.join(OUT, 'catalog.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps({k: len(v) for k, v in out_cat.items()}), 'faltando:', miss[:20], len(miss))
