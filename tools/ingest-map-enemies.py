#!/usr/bin/env python3
"""ingest-map-enemies.py — 从游戏资源解出「哪张图刷哪只怪」，生成 truth/map-enemies.json

背景（G-11）：MapData 的怪位只给 prefab pathID（sharedassets0 里的 GameObject），
Enemy.json 是挂在这些 prefab 上的 MonoBehaviour 组件，两侧没有 SO 级连接键。
本脚本用 UnityPy 打开 sharedassets0.assets，把每个 prefab GameObject 的
Enemy 组件找出来，于是得到 prefab(pathID, 名字) ↔ Enemy 组件(pathID) 的直接映射。

用法：
  py tools/ingest-map-enemies.py --dump <so_dump 目录> --sharedassets <sharedassets0.assets> [--check]
依赖：UnityPy（Deskrawl-Reverse 的 .venv 里有）；只在 ingest 时需要游戏本体，CI 不需要。
输出确定性：按地图名、prefab pathID 排序；不写时间戳。
"""
import UnityPy, json, argparse, os, sys

def load_json(p):
    with open(p, encoding='utf-8') as f: return json.load(f)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dump', required=True)
    ap.add_argument('--sharedassets', required=True)
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out_path = os.path.join(root, 'truth', 'map-enemies.json')
    maps = load_json(os.path.join(a.dump, 'MapData.json'))
    enemies = load_json(os.path.join(a.dump, 'Enemy.json'))
    by_pid = {e['_pathid']: e for e in enemies}
    env = UnityPy.load(a.sharedassets)
    objs = {o.path_id: o for o in env.objects}
    go_names = {}
    go_comp = {}
    for pid, o in objs.items():
        if o.type.name != 'GameObject': continue
        try:
            go = o.read()
        except Exception:
            continue
        go_names[pid] = go.m_Name
        comps = []
        for c in go.m_Component:
            cp = c.component if hasattr(c, 'component') else c
            comps.append(cp.path_id)
        go_comp[pid] = comps

    def num(f):
        v = f
        if isinstance(v, dict): v = v.get('value')
        return v

    def ent(pref, count=None, row=None):
        if isinstance(pref, dict): pref = pref.get('pathID')
        pid = go_comp.get(pref) or []
        ep = next((c for c in pid if c in by_pid), None)
        if ep is None: return None
        e = by_pid[ep]
        d = {'prefab': pref, 'name': go_names.get(pref, ''), 'enemyPid': ep,
             'encounterType': e.get('EncounterType'), 'boss': bool(e.get('IsEncounterBoss')),
             'hp': num(e.get('BaseMaxHealth')), 'dmg': num(e.get('BaseDamage'))}
        if count is not None: d['count'] = count
        if row is not None: d['row'] = row
        return d

    def pool(p):
        if not isinstance(p, dict): return None
        out = {'weight': p.get('Weight')}
        es = []
        missing = []
        for x in p.get('Enemies') or []:
            pref = (x.get('EnemyPrefab') or {}).get('pathID')
            if pref is None: continue
            d = ent(pref, x.get('Count'), x.get('Row'))
            if d: es.append(d)
            else: missing.append(pref)
        out['enemies'] = sorted(es, key=lambda d: d['prefab'])
        if missing: out['unresolvedPrefabs'] = sorted(missing)
        return out

    out_maps = {}
    unresolved = set()
    for m in maps:
        name = m.get('_name') or ''
        rec = {'pathid': m.get('_pathid'), 'mapType': m.get('MapType'),
               'levelMin': m.get('EnemyMinLevel'), 'levelMax': m.get('EnemyMaxLevel'),
               'lockedInDemo': bool(m.get('IsLockedInDemo')), 'locked': bool(m.get('IsUnavailable'))}
        normals = [x for x in (pool(p) for p in (m.get('NormalEncounterPool') or [])) if x]
        if normals: rec['normal'] = normals
        for key, label in (('BossEncounter', 'boss'), ('SecondBossEncounter', 'boss2')):
            p = pool(m.get(key))
            if p and p['enemies']: rec[label] = p
        mn = [ent(pf) for pf in (m.get('MythicNormalEnemies') or [])]
        mb = [ent(pf) for pf in (m.get('MythicBossEnemies') or [])]
        if any(mn): rec['mythicNormal'] = sorted([d for d in mn if d], key=lambda d: d['prefab'])
        if any(mb): rec['mythicBoss'] = sorted([d for d in mb if d], key=lambda d: d['prefab'])
        for r in [rec] + normals + ([rec['boss']] if 'boss' in rec else []) + ([rec['boss2']] if 'boss2' in rec else []):
            for pf in r.get('unresolvedPrefabs', []): unresolved.add(pf)
        out_maps[name] = rec

    prefabs = []
    seen = set()
    for name in sorted(out_maps):
        rec = out_maps[name]
        for x in (rec.get('normal') or []):
            for d in x['enemies']:
                if d['prefab'] not in seen:
                    seen.add(d['prefab']); prefabs.append({k: d[k] for k in ('prefab', 'name', 'enemyPid', 'encounterType', 'boss', 'hp', 'dmg')})
        for k in ('boss', 'boss2'):
            if k in rec:
                for d in rec[k]['enemies']:
                    if d['prefab'] not in seen:
                        seen.add(d['prefab']); prefabs.append({kk: d[kk] for kk in ('prefab','name','enemyPid','encounterType','boss','hp','dmg')})
    prefabs.sort(key=lambda d: d['prefab'])

    out = {'meta': {'layer': 'L0',
        'role': '「哪张图刷哪只怪」的机器定义：MapData 的怪位 prefab → sharedassets0 的 GameObject 名 → 挂在它上面的 Enemy 组件（= so_dump/Enemy.json 条目）。01《敌人与关卡》「地图结构」只给口径与算例。',
        'source': 'so_dump/MapData.json + Deskrawl_Data/sharedassets0.assets（UnityPy 解包）',
        'generatedBy': 'python tools/ingest-map-enemies.py',
        'updated': '2026-12-31',
        'consumedBy': ['项目手册/01-游戏机制/敌人与关卡.md「地图结构」', 'tools/check-truth-schema.mjs']},
        'prefabs': prefabs,
        'maps': {k: out_maps[k] for k in sorted(out_maps)}}
    text = json.dumps(out, ensure_ascii=False, indent=2) + chr(10)
    if a.check:
        old = open(out_path, encoding='utf-8').read() if os.path.exists(out_path) else ''
        if old != text:
            print('FAIL: truth/map-enemies.json 与本次解包不一致（重新跑 ingest 并提交）'); sys.exit(1)
        print('OK: truth/map-enemies.json 与资源解包一致'); return
    with open(out_path, 'w', encoding='utf-8', newline=chr(10)) as f: f.write(text)
    print('wrote', out_path)
    print('maps', len(out_maps), 'prefabs', len(prefabs), 'unresolved', len(unresolved), sorted(unresolved)[:10])
    print('maps without normal pool', sum(1 for r in out_maps.values() if not r.get('normal')))

if __name__ == '__main__': main()
