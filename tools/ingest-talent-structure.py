#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 truth/talent-structure.json —— 会改变伤害结构的天赋（真源：TalentData.json + TalentEffects.json）。

为什么需要：有些天赋不改乘区，而是让伤害链多出一块（触发额外伤害）、多打一次（重复施放）、
或只在第 N 次施放/某状态下加伤。它们的数值埋在 TalentEffect 的嵌套效果里（__managedRefs），
只读天赋文案会漏掉一半。把结构抄进 data.js 之前先有一份机器可读的真源。

用法：
  python tools/ingest-talent-structure.py --dump C:/Code/Deskrawl-Reverse/data/so_dump \
      --loc C:/Code/Deskrawl-Reverse/data/loc --out truth/talent-structure.json
  python tools/ingest-talent-structure.py ... --check   # 只比对，不写
"""
import argparse, json, os, sys

ELE = {0: 'physical', 1: 'fire', 2: 'cold', 3: 'lightning', 4: 'poison', 5: 'arcane'}
STRUCT = (
    'TalentEffect_OnKillTriggerEffect',
    'TalentEffect_HitsTakenTriggerEffect',
    'TalentEffect_AbilityTriggerAbility',
    'TalentEffect_CastSequenceDamage',
    'TalentEffect_TriggerAbilityTwice',
    'TalentEffect_ConditionalBonusDamage',
    'TalentEffect_ConditionalCritDamage',
    'TalentEffect_StatusStackTriggerEffect',
    'TalentEffect_AbilityExecute',
    'TalentEffect_RemainingManaDamage',
)
TRIGGER_ON = {
    'TalentEffect_OnKillTriggerEffect': 'killOrHit',
    'TalentEffect_HitsTakenTriggerEffect': 'hitsTaken',
    'TalentEffect_AbilityTriggerAbility': 'abilityCast',
    'TalentEffect_CastSequenceDamage': 'castSequence',
    'TalentEffect_TriggerAbilityTwice': 'repeatCast',
    'TalentEffect_ConditionalBonusDamage': 'conditional',
    'TalentEffect_ConditionalCritDamage': 'conditional',
    'TalentEffect_StatusStackTriggerEffect': 'statusStacks',
    'TalentEffect_AbilityExecute': 'execute',
    'TalentEffect_RemainingManaDamage': 'remainingMana',
}


def num(o):
    if isinstance(o, dict) and 'value' in o:
        return o['value']
    return o


def scal(x):
    """ObscuredFloat 可能是 {Base:{value}}（带 PerLevel）或直接 {value} 或标量。"""
    if isinstance(x, dict) and 'Base' in x:
        return num(x['Base'])
    return num(x)


def pct(x):
    return round(float(scal(x) or 0.0) * 100, 4)


def damage(e):
    base = num((e.get('AttackScaling') or {}).get('Base')) or 0.0
    per = num((e.get('AttackScaling') or {}).get('PerLevel')) or 0.0
    return {
        'pct': round(float(base) * 100, 4),
        'perLevel': round(float(per) * 100, 4),
        'ele': ELE.get(e.get('DamageType', 0), 'physical'),
        'crit': bool(e.get('CanCrit')),
        'direct': bool(e.get('IsDirect')),
        'shf': round(float(num(e.get('SourceHitFraction')) or 0.0), 4),
    }


def refs_items(obj):
    items = {}
    for it in ((obj.get('_managedRefs') or {}).get('__items__') or []):
        if it.get('__hash__'):
            items[it['__hash__']] = it
    return items


def nested_damage(obj):
    """TalentEffect 的 TriggeredEffects 里挂的伤害（可能是 DamageEffect 或 Spawn* 包裹）。"""
    items = refs_items(obj)
    out = []

    def walk(refs):
        for r in refs or []:
            h = r.get('__managed_ref_hash__') if isinstance(r, dict) else None
            e = items.get(h) if h else None
            if not e:
                continue
            cls = e.get('__type__')
            if cls == 'DamageEffect':
                out.append(damage(e))
            elif cls in ('SpawnProjectileEffect', 'SpawnParticleAoEEffect', 'SpawnAoEEffect'):
                walk(e.get('OnHitEffects') or e.get('TriggeredEffects'))

    walk(obj.get('TriggeredEffects'))
    return out


def build(dump, loc):
    with open(os.path.join(dump, 'TalentEffects.json'), encoding='utf-8') as f:
        effects = json.load(f)
    with open(os.path.join(dump, 'TalentData.json'), encoding='utf-8') as f:
        talents = json.load(f)
    with open(os.path.join(dump, 'StatusEffectData.json'), encoding='utf-8') as f:
        statuses = json.load(f)
    with open(os.path.join(dump, 'AbilityData.json'), encoding='utf-8') as f:
        abilities = json.load(f)
    zh = {}
    p = os.path.join(loc, 'talents_zh.json')
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f:
            zh = json.load(f)
    st_name = {s.get('_pathid'): s.get('_name') for s in statuses}
    ab_name = {a.get('_pathid'): a.get('_name') for a in abilities}
    byid = {e.get('_pathid'): e for e in effects}
    rows = []
    for t in talents:
        ids = []
        for x in (t.get('Effects') or []):
            if isinstance(x, dict) and x.get('pathID'):
                ids.append(x['pathID'])
        hit = [i for i in ids if i in byid and byid[i].get('_class') in STRUCT]
        if not hit:
            continue
        so = t.get('_name') or ''
        cls = 'warrior'
        for k, v in (('Warrior', 'warrior'), ('Hunter', 'hunter'), ('Monk', 'monk'), ('Sorcerer', 'sorcerer')):
            if so.startswith(k):
                cls = v
        row = {
            'so': so,
            'name': zh.get(so) or so,
            'class': cls,
            'level': t.get('LevelRequirement'),
            'maxPoints': t.get('MaxPoints'),
            'exclusiveGroup': t.get('ExclusiveGroup') or '',
            'isLockedInDemo': bool(t.get('IsLockedInDemo')),
            'effects': [],
        }
        for i in hit:
            e = byid[i]
            kind = e.get('_class')
            eff = {
                'pathid': i,
                'soName': e.get('_name'),
                'class': kind,
                'on': TRIGGER_ON.get(kind),
            }
            st = (e.get('RequiredStatus') or e.get('RequiredVictimStatus') or {}).get('pathID')
            if st:
                eff['status'] = st_name.get(st) or str(st)
            if e.get('RequiredStacks') is not None:
                eff['stacks'] = e.get('RequiredStacks')
            if e.get('Chance') is not None:
                eff['chance'] = round(float(scal(e.get('Chance')) or 0.0), 4)
            if e.get('ApplyChance') is not None:
                eff['applyChance'] = round(float(scal(e.get('ApplyChance')) or 0.0), 4)
            if e.get('Radius') is not None:
                eff['radius'] = round(float(scal(e.get('Radius')) or 0.0), 4)
            if e.get('HitInterval') is not None:
                eff['hitInterval'] = e.get('HitInterval')
            if e.get('MeleeOnly'):
                eff['meleeOnly'] = True
            if e.get('CritsOnly'):
                eff['critsOnly'] = True
            if e.get('StacksConsumed') is not None:
                eff['stacksConsumed'] = e.get('StacksConsumed')
            if e.get('CastsRequired') is not None:
                eff['castsRequired'] = e.get('CastsRequired')
            if e.get('CountTag') is not None:
                eff['countTag'] = e.get('CountTag')
            if e.get('EmpowerTag') is not None:
                eff['empowerTag'] = e.get('EmpowerTag')
            if e.get('BankCharges'):
                eff['bankCharges'] = True
            if e.get('DirectDamageOnly'):
                eff['directOnly'] = True
            if e.get('UseTalentLevel'):
                eff['useTalentLevel'] = True
            if e.get('HealthThreshold') is not None:
                eff['healthThreshold'] = round(float(scal(e.get('HealthThreshold')) or 0.0), 4)
            if e.get('RequireOnSelf'):
                eff['requireOnSelf'] = True
            if e.get('Source') is not None:
                eff['source'] = e.get('Source')
            if e.get('Tag') is not None:
                eff['tag'] = e.get('Tag')
            if e.get('Delay') is not None:
                eff['delay'] = round(float(scal(e.get('Delay')) or 0.0), 4)
            ab = (e.get('Ability') or {}).get('pathID')
            if ab:
                eff['ability'] = ab_name.get(ab) or str(ab)
            ta = (e.get('TriggeredAbility') or {}).get('pathID')
            if ta:
                eff['triggeredAbility'] = ab_name.get(ta) or str(ta)
            cs = (e.get('ChargeStatus') or {}).get('pathID')
            if cs:
                eff['chargeStatus'] = st_name.get(cs) or str(cs)
            bd = e.get('BonusDamage')
            if bd is None:
                bd = e.get('DamageBonus')
            if bd is not None:
                eff['bonusPct'] = pct(bd)
            parts = nested_damage(e)
            if parts:
                eff['parts'] = parts
            row['effects'].append(eff)
        rows.append(row)
    rows.sort(key=lambda r: (r['class'], r['level'], r['so']))
    counts = {}
    for r in rows:
        for e in r['effects']:
            counts[e['class']] = counts.get(e['class'], 0) + 1
    # 互斥组（2026-12-25 补）：`talents` 只收有 Effects 的结构型天赋（23 条），会漏掉
    # 只带 StatModifiers 的 Lv60 卡（如法师「奥术暴露」SorcererTalent38，Capstone60）。
    # 「同一互斥组只能选一张」是构筑合法性硬约束，与有没有结构效果无关 —— 所以按
    # TalentData.ExclusiveGroup 全量导出（含是否结构型 hasEffects）。
    groups = {}
    for t in talents:
        eg = t.get('ExclusiveGroup') or ''
        if not eg:
            continue
        so = t.get('_name') or ''
        cls = 'warrior'
        for k, v in (('Warrior', 'warrior'), ('Hunter', 'hunter'), ('Monk', 'monk'), ('Sorcerer', 'sorcerer')):
            if so.startswith(k):
                cls = v
        groups.setdefault(str(eg), []).append({
            'so': so,
            'name': zh.get(so) or so,
            'class': cls,
            'level': t.get('LevelRequirement'),
            'maxPoints': t.get('MaxPoints'),
            'isLockedInDemo': bool(t.get('IsLockedInDemo')),
            'hasEffects': any(r['so'] == so for r in rows),
        })
    for k in groups:
        groups[k].sort(key=lambda r: (r['class'], r['so']))
    return {
        'meta': {
            'generatedBy': 'tools/ingest-talent-structure.py',
            'source': 'TalentData.json + TalentEffects.json（2026-12-31 补丁 SO dump，buildid 27797180）',
            'count': len(rows),
            'effectCounts': dict(sorted(counts.items())),
            'note': 'pct/perLevel/bonusPct 已乘 100；on=触发时机；parts=触发出来的伤害实例；shf>0 表示按本次命中伤害的倍数结算',
            'groupsNote': 'exclusiveGroups = TalentData.ExclusiveGroup 全量成员（含无 Effects 的 StatModifiers 卡，如 Capstone60 的 SorcererTalent38 奥术暴露）；同组只能点一张',
        },
        'talents': rows,
        'exclusiveGroups': groups,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dump', default='')
    ap.add_argument('--loc', default='')
    ap.add_argument('--out', required=True)
    ap.add_argument('--check', action='store_true')
    a = ap.parse_args()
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
        print('OK: %s 与真源一致（%d 条天赋）' % (a.out, data['meta']['count']))
        return
    with open(a.out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    print('写入 %s：%d 条天赋' % (a.out, data['meta']['count']))


if __name__ == '__main__':
    main()
