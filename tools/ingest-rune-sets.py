#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 truth/rune-sets.json —— 20 套符文套装的档位与效果清单。

为什么需要：一个档位可以有 2–3 个 EquipmentEffect（例 HunterSetRune1 4 件 =
死亡印记 + 条件暴伤），只读档位文案会把多效果当成一条。引擎目前只建模其中
一部分，这份文件是「SO 到底给了几条效果」的机器真源，门禁与界面都对着它数。

用法：
  python tools/ingest-rune-sets.py --dump C:/Code/Deskrawl-Reverse/data/so_dump --out truth/rune-sets.json
  python tools/ingest-rune-sets.py ... --check
"""
import argparse, json, os, sys


def num(o):
    if isinstance(o, dict) and 'value' in o:
        return o['value']
    return o


def scal(x):
    if isinstance(x, dict) and 'Base' in x:
        return num(x['Base'])
    return num(x)


def load(path):
    with open(path, 'r', encoding='utf-8') as f:
        d = json.load(f)
    return d if isinstance(d, list) else list(d.values())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dump', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
    sets = load(os.path.join(a.dump, 'RuneSetData.json'))
    effects = {e.get('_pathid'): e for e in load(os.path.join(a.dump, 'EquipmentEffects.json'))}
    runes = load(os.path.join(a.dump, 'RuneData.json'))
    cls_of = {}
    for r in runes:
        s = r.get('Set') or {}
        pid = s.get('pathID') if isinstance(s, dict) else None
        if pid:
            cls_of[pid] = r.get('UsableClasses')
    out = {
        'meta': {'source': 'RuneSetData.json + EquipmentEffects.json + RuneData.json', 'count': len(sets)},
        'sets': {},
    }
    for s in sorted(sets, key=lambda x: x.get("_name") or ""):
        name = s.get('_name')
        tiers = []
        for t in (s.get('Bonuses') or []):
            mods = []
            for m in (t.get('Modifiers') or []):
                v = m.get('Value') or {}
                mods.append({
                    'stat': m.get('Stat'),
                    'modifier': m.get('Modifier'),
                    'base': scal(v),
                    'perLevel': num(v.get('PerLevel')) if isinstance(v, dict) else 0,
                })
            effs = []
            for ref in (t.get('Effects') or []):
                pid = ref.get('pathID')
                e = effects.get(pid)
                effs.append({'pathid': pid, 'cls': (e or {}).get('_class'), 'name': (e or {}).get('_name')})
            abil = []
            for al in (t.get('AbilityLevels') or []):
                ab = (al.get('Ability') or {}).get('pathID')
                abil.append({'ability': ab, 'levels': al.get('Levels'), 'everyN': al.get('EveryNRuneLevels')})
            tiers.append({'count': t.get('RequiredCount'), 'modifiers': mods, 'effects': effs, 'abilities': abil})
        out['sets'][name] = {'class': cls_of.get(s.get('_pathid')), 'tiers': tiers}
    text = json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + chr(10)
    if a.check:
        try:
            old = open(a.out, 'r', encoding='utf-8').read()
        except FileNotFoundError:
            print('FAIL: ' + a.out + ' 不存在'); sys.exit(1)
        if old != text:
            print('FAIL: ' + a.out + ' 与 SO dump 不一致，重跑 ingest'); sys.exit(1)
        print('OK: rune-sets 与 SO dump 一致（' + str(len(out['sets'])) + ' 套）')
        return
    with open(a.out, 'w', encoding='utf-8', newline=chr(10)) as f:
        f.write(text)
    n = sum(len(v['tiers']) for v in out['sets'].values())
    multi = sum(1 for v in out['sets'].values() for t in v['tiers'] if len(t['effects']) >= 2)
    print('wrote ' + a.out + '：' + str(len(out['sets'])) + ' 套 / ' + str(n) + ' 档 / 多效果档 ' + str(multi))


if __name__ == '__main__':
    main()