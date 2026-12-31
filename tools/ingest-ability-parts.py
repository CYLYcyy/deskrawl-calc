#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 truth/ability-parts.json —— 每个技能的伤害实例分解（真源：AbilityData.json）。

为什么需要：引擎的 pct 是「一次施放对主目标的总倍率」，但真源里一个技能可以是
多段（多个 DamageEffect）、按施放次序替换（EveryNthCastEffect）、或主目标 + 粒子溅射。
把结构抄进 data.js 之前，先有一份机器可读的真源，避免「只取一个数」的老错误。

用法：
  python tools/ingest-ability-parts.py --dump C:/Code/Deskrawl-Reverse/data/so_dump \
      --loc C:/Code/Deskrawl-Reverse/data/loc --out truth/ability-parts.json
  python tools/ingest-ability-parts.py ... --check   # 只比对，不写
"""
import argparse, json, os, sys

ELE = {0: 'physical', 1: 'fire', 2: 'cold', 3: 'lightning', 4: 'poison', 5: 'arcane'}
CLASSES = ('Warrior', 'Hunter', 'Monk', 'Sorcerer')


def num(o):
    if isinstance(o, dict) and 'value' in o:
        return o['value']
    return o


def damage(e, via):
    base = num((e.get('AttackScaling') or {}).get('Base')) or 0.0
    per = num((e.get('AttackScaling') or {}).get('PerLevel')) or 0.0
    d = {
        'pct': round(base * 100, 4),
        'perLevel': round(per * 100, 4),
        'ele': ELE.get(e.get('DamageType', 0), 'physical'),
        'crit': bool(e.get('CanCrit')),
        'direct': bool(e.get('IsDirect')),
        'shf': round(float(num(e.get('SourceHitFraction')) or 0.0), 4),
        'via': via,
        'pct10': round((base + 9 * per) * 100, 4),
    }
    tok = ((e.get('AttackScalingToken') or {}).get('Name') or '').strip()
    if tok:
        d['token'] = tok
    return d


def walk(items, refs, via):
    """返回 {parts, splash, heal, cycle, other}；parts=主目标伤害实例。"""
    out = {'parts': [], 'splash': [], 'heal': [], 'cycle': None, 'other': []}
    for r in refs or []:
        h = r.get('__managed_ref_hash__') if isinstance(r, dict) else None
        e = items.get(h) if h else None
        if not e:
            continue
        cls = e.get('__type__')
        if cls == 'DamageEffect':
            out['parts'].append(damage(e, via))
        elif cls == 'HealEffect':
            ph = e.get('PercentHeal') or {}
            out['heal'].append({
                'percent': round(float(num(ph.get('Base')) or 0.0) * 100, 4),
                'perLevel': round(float(num(ph.get('PerLevel')) or 0.0) * 100, 4),
            })
        elif cls == 'EveryNthCastEffect':
            sub = walk(items, e.get('TriggeredEffects'), 'every')
            # 强化施放：ReplacesOtherEffects=true 表示这一次替换掉普通施放，不是叠加
            out['cycle'] = {
                'every': e.get('CastInterval'),
                'mode': 'replace' if e.get('ReplacesOtherEffects') else 'add',
                'parts': sub['parts'],
                'splash': sub['splash'],
            }
            out['heal'] += sub['heal']
            out['other'] += sub['other']
        elif cls == 'SpawnProjectileEffect':
            sub = walk(items, e.get('OnHitEffects'), 'projectile')
            out['parts'] += sub['parts']
            out['splash'] += sub['splash']
            out['heal'] += sub['heal']
            out['other'] += sub['other']
        elif cls == 'SpawnParticleAoEEffect':
            sub = walk(items, e.get('OnHitEffects'), 'particle')
            # 粒子区域伤害：在主目标之外另算，记为溅射；若本次没有主目标伤害，则它就是主伤害（含主目标）
            out['splash'] += sub['parts']
            out['heal'] += sub['heal']
            out['other'] += sub['other']
        else:
            out['other'].append(cls)
    return out


def build(dump, loc):
    with open(os.path.join(dump, 'AbilityData.json'), encoding='utf-8') as f:
        arr = json.load(f)
    zh = {}
    p = os.path.join(loc, 'abilities_zh.json')
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f:
            zh = json.load(f)
    rows = []
    for a in arr:
        items = {}
        for it in ((a.get('_managedRefs') or {}).get('__items__') or []):
            if it.get('__hash__'):
                items[it['__hash__']] = it
        got = walk(items, a.get('Effects'), 'direct')
        parts, splash = got['parts'], got['splash']
        # 纯粒子 AOE（没有直击段）：区域伤害就是主伤害，主目标也吃
        if not parts and splash:
            parts, splash = splash, []
        name = zh.get(a.get('_name')) or a.get('AbilityName') or a.get('_name')
        row = {
            'so': a.get('_name'),
            'pathid': a.get('_pathid'),
            'name': name,
            'level': a.get('LevelRequirement'),
            'mana': round(float(num((a.get('ManaCost') or {}).get('Base')) or 0.0), 4),
            'cooldown': round(float(num((a.get('Cooldown') or {}).get('Base')) or 0.0), 4),
            'normal': parts,
        }
        if splash:
            row['splash'] = splash
        if got['cycle']:
            c = got['cycle']
            # 强化施放里的粒子伤害既是主目标伤害也是范围伤害
            if not c['parts'] and c['splash']:
                c['parts'] = c['splash']
            row['cycle'] = c
        if got['heal']:
            row['heal'] = got['heal']
        if got['other']:
            row['other'] = sorted(set(got['other']))
        rows.append(row)
    rows.sort(key=lambda r: (r['so'] or ''))
    return {
        'meta': {
            'generatedBy': 'tools/ingest-ability-parts.py',
            'source': 'AbilityData.json（2026-12-31 补丁 SO dump，buildid 27797180）',
            'count': len(rows),
            'note': 'pct/perLevel 已乘 100；cycle=EveryNthCastEffect；splash=粒子区域伤害（主目标不吃）',
        },
        'abilities': rows,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dump', default='')
    ap.add_argument('--loc', default='')
    ap.add_argument('--out', required=True)
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    # 默认路径与 flow 的 findDump 同口径：环境变量优先，其次同级 Deskrawl-Reverse
    if not a.dump:
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        a.dump = os.environ.get('REVERSE_DUMP') or os.path.join(os.path.dirname(here), 'Deskrawl-Reverse', 'data', 'so_dump')
    if not a.loc:
        a.loc = os.path.join(os.path.dirname(a.dump.rstrip('/\\')), 'loc')
    data = build(a.dump, a.loc)
    text = json.dumps(data, ensure_ascii=False, indent=1) + '\n'
    if a.check:
        old = open(a.out, encoding='utf-8').read() if os.path.exists(a.out) else ''
        if old != text:
            print('FAIL: %s 与真源不一致，重跑 ingest' % a.out)
            sys.exit(1)
        print('OK: %s 与真源一致（%d 条能力）' % (a.out, data['meta']['count']))
        return
    with open(a.out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    multi = [r['so'] for r in data['abilities'] if len(r['normal']) > 1 or r.get('splash') or r.get('cycle')]
    print('写入 %s：%d 条能力，%d 条带多段/周期/溅射' % (a.out, data['meta']['count'], len(multi)))
    print('结构型：' + ', '.join(multi))


if __name__ == '__main__':
    main()
