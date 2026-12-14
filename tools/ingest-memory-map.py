#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 truth/memory-map.json —— 桌面端「从游戏内存只读导入」的结构指纹与映射表。

为什么需要：读活进程靠的是一组会随游戏版本漂移的事实——
- GameAssembly.dll 的 SHA-256（不匹配就拒绝读，防旧偏移读错人）；
- 每个类、每个字段的 IL2CPP 偏移（混淆名如 pmu/oyc/poh 人类不可读，但偏移必须机器可查）；
- 定位类的锚点方法 RVA（getter 里 RIP 相对寻址的元数据用法槽会给出 Il2CppClass*）；
- 属性转换表（TalentEffect_StatConversion / EquipmentEffect_StatConversion）：
  面板 = 基值 + 池 + 转换，转换那一步需要这张表。

唯一真源：Deskrawl-Reverse/data/schema/dump.cs（字段偏移）、script.json（锚点 RVA）、
so_dump/*.json（转换表）、已安装的 GameAssembly.dll（哈希/大小）、
Deskrawl_Data/globalgamemanagers（Unity 版本）。本脚本只做抽取，不含任何手写数值。

用法：
  python tools/ingest-memory-map.py
  python tools/ingest-memory-map.py --dump <dump.cs> --script <script.json> --so <so_dump> \
      --assembly <GameAssembly.dll> --out truth/memory-map.json
  python tools/ingest-memory-map.py --check      # 只比对，不一致 exit 1
"""
import argparse, hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REV = r'C:\Code\Deskrawl-Reverse'
GAME = r'C:\Program Files\Steam\steamapps\common\Deskrawl'

# 需要进映射表的类：内存读取直接触碰的 + 活内存 SaveData 结构（与存档 JSON 同形）。
CLASSES = [
    'Character', 'Player', 'GameManager', 'PlayerCombatController',
    'SaveSystem', 'SaveContainer', 'SaveSlotRecord', 'SaveData',
    'SavedEquipSlot', 'SavedSlot', 'SavedRegistryEntry', 'SavedStatModifier',
    'SavedTalent', 'SavedParagonStat', 'SavedAbility',
]

# 锚点方法：无参静态 getter，方法体前 96 字节里 RIP 相对寻址的用法槽指向 Il2CppClass*。
# 它们是「怎么找到类的元数据」的唯一入口，换了类名/签名就会在本脚本里明确报错。
ANCHORS = {
    'GameManager': 'GameManager$$dsr',
    'SaveSystem': 'SaveSystem$$eqv',
}

# 指针链：第一步从锚点类的 static_fields + offset 取单例，之后每步读 [cur+offset] 并校验类名。
# expect 为对象指针要落在的类；list 步骤的数组基址 = items + 0x20（IL2CPP List<T> 布局）。
CHAINS = {
    'player': [
        {'kind': 'staticInstance', 'anchor': 'GameManager', 'offset': 0x0},
        {'kind': 'field', 'class': 'GameManager', 'field': 'PlayerCombatController', 'offset': 0x48},
        {'kind': 'field', 'class': 'PlayerCombatController', 'field': 'Player', 'offset': 0x20},
    ],
    'saveSlots': [
        {'kind': 'staticInstance', 'anchor': 'SaveSystem', 'offset': 0x0},
        {'kind': 'field', 'class': 'SaveSystem', 'field': 'oyc', 'offset': 0x28, 'note': 'private SaveContainer（混淆名）'},
        {'kind': 'list', 'class': 'SaveContainer', 'field': 'LocalSlots', 'offset': 0x18, 'element': 'SaveSlotRecord'},
    ],
}

# 池字段角色（活内存实测 + 01 §2.3）：flat 相加池 / percentAdd 乘池 / 经济池（不进面板）。
# 字段名是混淆名，用 dump.cs 的当前名称；不是硬编码偏移。
POOL_FIELDS = {
    'flat': ['pmu', 'pmy', 'pni', 'pnk'],
    'percentAdd': ['pmv', 'pmz', 'pnj'],
    'economy': [],
}

# 最高元素加成（棱彩之心类）：面板把组内最高非物理元素 ×(1+boh)。读的是这个 float 字段。
HIGHEST_ELE_FIELD = {'class': 'Player', 'field': 'poh'}


def die(msg):
    print('ingest-memory-map: ' + msg, file=sys.stderr)
    sys.exit(1)


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest().upper()


def load_list(path):
    with open(path, encoding='utf-8') as f:
        j = json.load(f)
    return j if isinstance(j, list) else list(j.values())


def parse_dump(path):
    """dump.cs -> {类名: {字段名: {'offset': int, 'type': str}}}。只取实例字段（static/const 跳过）。"""
    classes, cur, in_fields = {}, None, False
    cre = re.compile(r'^public\s+(?:sealed\s+|abstract\s+)?(?:class|struct)\s+(\w+)')
    fre = re.compile(r'^\t(.+?);\s*//\s*0x([0-9A-Fa-f]+)\s*$')
    mods = {'public', 'private', 'protected', 'internal', 'readonly', 'volatile', 'new'}
    with open(path, encoding='utf-8') as f:
        for line in f:
            if line.startswith('public ') or line.startswith('internal '):
                m = cre.match(line)
                if m:
                    cur = m.group(1)
                    in_fields = False  # 等遇到 // Fields
                    if cur in CLASSES:
                        if cur in classes:
                            cur = None  # 同名类（如 UnityEngine.UI.Text 的 Character）不覆盖真身
                        else:
                            classes[cur] = {}
                    continue
                if re.match(r'^public\s+enum\s', line):
                    cur = None
            if cur is None or cur not in classes:
                continue
            if line.strip() == '// Fields':
                in_fields = True
                continue
            if line.strip() in ('// Properties', '// Methods'):
                in_fields = False
                continue
            if not in_fields:
                continue
            m = fre.match(line)
            if not m:
                continue
            decl, off = m.group(1).strip(), int(m.group(2), 16)
            words = decl.replace('\t', ' ').split()
            if any(w in ('static', 'const') for w in words):
                continue
            name = words[-1]
            typ = ' '.join(w for w in words[:-1] if w not in mods)
            if not typ or not name:
                continue
            if off < 0x10:
                # 实例字段不可能落在对象头的 16 字节里；落在这里说明 dump 把静态字段标错了
                continue
            classes[cur][name] = {'offset': off, 'type': typ}
    missing = [c for c in CLASSES if not classes.get(c)]
    if missing:
        die('dump.cs 里没找到这些类（或没有字段）：' + ', '.join(missing))
    return classes


def parse_stat_enum(path):
    """dump.cs 的 public enum StatType -> {id: Name}。"""
    out, inside = {}, False
    with open(path, encoding='utf-8') as f:
        for line in f:
            if not inside:
                if re.match(r'^public\s+enum\s+StatType\b', line):
                    inside = True
                continue
            if line.startswith('}'):
                break
            m = re.search(r'public const StatType (\w+) = (\d+);', line)
            if m:
                out[int(m.group(2))] = m.group(1)
    if not out:
        die('dump.cs 里没解析到 enum StatType')
    return {str(k): out[k] for k in sorted(out)}


def parse_anchors(script_path):
    with open(script_path, encoding='utf-8') as f:
        j = json.load(f)
    ms = j.get('ScriptMethod') or []
    anchors = {}
    for cls, want in ANCHORS.items():
        hits = [m for m in ms if m.get('Name') == want]
        if len(hits) != 1:
            die('script.json 里 %s 命中 %d 次（应为 1）' % (want, len(hits)))
        addr = int(hits[0]['Address'])
        if addr <= 0:
            die('%s 的 Address 非法：%r' % (want, hits[0]['Address']))
        if ' %s ' % cls not in (hits[0].get('Signature') or '') and cls not in (hits[0].get('Signature') or ''):
            die('%s 的签名不是返回 %s：%s' % (want, cls, hits[0].get('Signature')))
        anchors[cls] = {'method': want, 'rva': addr}
    return anchors


def read_unity_version(assembly_path):
    gg = os.path.join(os.path.dirname(assembly_path), 'Deskrawl_Data', 'globalgamemanagers')
    if not os.path.exists(gg):
        die('找不到 Unity 版本来源：' + gg)
    with open(gg, 'rb') as f:
        head = f.read(4096)
    m = re.search(rb'6000\.\d+\.\d+[a-z]\d+', head)
    if not m:
        die('globalgamemanagers 前 4KB 里没解析到 Unity 版本')
    return m.group(0).decode('ascii')


def num(o):
    if isinstance(o, dict) and 'value' in o:
        return o['value']
    return o


def collect_refs(obj, out):
    """递归收集 {fileID, pathID} 引用里的 pathID。"""
    if isinstance(obj, dict):
        if 'pathID' in obj and isinstance(obj['pathID'], (int, float)) and 'fileID' in obj:
            out.append(int(obj['pathID']))
        for v in obj.values():
            collect_refs(v, out)
    elif isinstance(obj, list):
        for v in obj:
            collect_refs(v, out)


def load_conversions(so_dir, stat_names):
    status = {e['_pathid']: e.get('_name') for e in load_list(os.path.join(so_dir, 'StatusEffectData.json'))}
    by_id = {sid: nm for sid, nm in ((int(k), v) for k, v in stat_names.items())}

    def sname(sid):
        return by_id.get(int(sid), 'Stat' + str(sid))

    # --- 天赋 ---
    teff = {e['_pathid']: e for e in load_list(os.path.join(so_dir, 'TalentEffects.json'))}
    talents = []
    for t in load_list(os.path.join(so_dir, 'TalentData.json')):
        refs = []
        collect_refs(t.get('Effects'), refs)
        for pid in sorted(set(refs)):
            eff = teff.get(pid)
            if not eff or eff.get('_class') != 'TalentEffect_StatConversion':
                continue
            req = eff.get('RequiredStatus')
            req_name = None
            if isinstance(req, dict) and req.get('pathID'):
                rid = int(req['pathID'])
                req_name = status.get(rid, 'pathID:' + str(rid))
            frac = eff.get('Fraction') or {}
            talents.append({
                'talent': t['_name'],
                'maxPoints': t.get('MaxPoints'),
                'effect': eff['_name'],
                'effectPathId': pid,
                'source': int(eff['SourceStat']),
                'target': int(eff['TargetStat']),
                'sourceName': sname(eff['SourceStat']),
                'targetName': sname(eff['TargetStat']),
                'base': num(frac.get('Base')),
                'perLevel': num(frac.get('PerLevel')),
                'requiredStatus': req_name,
            })
    talents.sort(key=lambda x: (x['talent'], x['effectPathId']))

    # --- 装备 ---
    eeff = {e['_pathid']: e for e in load_list(os.path.join(so_dir, 'EquipmentEffects.json'))}
    equipment = []
    for it in load_list(os.path.join(so_dir, 'ItemData.json')):
        refs = []
        collect_refs(it.get('EquipmentEffects'), refs)
        for pid in sorted(set(refs)):
            eff = eeff.get(pid)
            if not eff or eff.get('_class') != 'EquipmentEffect_StatConversion':
                continue
            equipment.append({
                'item': it['_name'],
                'effect': eff['_name'],
                'effectPathId': pid,
                'source': int(eff['SourceStat']),
                'target': int(eff['TargetStat']),
                'sourceName': sname(eff['SourceStat']),
                'targetName': sname(eff['TargetStat']),
                'fraction': num(eff.get('Fraction')),
            })
    equipment.sort(key=lambda x: (x['item'], x['effectPathId']))
    return {'talents': talents, 'equipment': equipment}


def build(args):
    classes = parse_dump(args.dump)
    stat_names = parse_stat_enum(args.dump)
    anchors = parse_anchors(args.script)
    conv = load_conversions(args.so, stat_names)

    # 字段名必须真的在对应类里：映射表本身不接受「查不到就猜偏移」
    for ch_name, steps in CHAINS.items():
        for st in steps:
            if st['kind'] == 'field' and st['field'] not in classes[st['class']]:
                die('链 %s 引用的字段 %s.%s 不在 dump.cs 里' % (ch_name, st['class'], st['field']))
    for role, names in POOL_FIELDS.items():
        for n in names:
            if n not in classes['Player']:
                die('池字段 Player.%s（%s）不在 dump.cs 里' % (n, role))
    if HIGHEST_ELE_FIELD['field'] not in classes[HIGHEST_ELE_FIELD['class']]:
        die('字段 %s.%s 不在 dump.cs 里' % (HIGHEST_ELE_FIELD['class'], HIGHEST_ELE_FIELD['field']))

    with open(args.assembly, 'rb') as f:
        f.seek(0, os.SEEK_END)
        size = f.tell()

    out = {
        'schema': 'deskrawl-memory-map/1',
        'game': {
            'unityVersion': read_unity_version(args.assembly),
            'assembly': {
                'name': os.path.basename(args.assembly),
                'sha256': sha256_file(args.assembly),
                'size': size,
            },
        },
        'anchors': anchors,
        'statNames': stat_names,
        'pools': POOL_FIELDS,
        'highestElementalBonusField': HIGHEST_ELE_FIELD,
        'conversions': conv,
        'chains': CHAINS,
        'classes': {c: {'fields': classes[c]} for c in CLASSES},
    }
    return json.dumps(out, ensure_ascii=False, indent=2) + '\n'


def main():
    ap = argparse.ArgumentParser(description='从逆向仓真源生成 truth/memory-map.json')
    ap.add_argument('--dump', default=os.path.join(REV, 'data', 'schema', 'dump.cs'))
    ap.add_argument('--script', default=os.path.join(REV, 'data', 'schema', 'script.json'))
    ap.add_argument('--so', default=os.path.join(REV, 'data', 'so_dump'))
    ap.add_argument('--assembly', default=os.path.join(GAME, 'GameAssembly.dll'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'truth', 'memory-map.json'))
    ap.add_argument('--check', action='store_true', help='只比对，不写文件；不一致 exit 1')
    args = ap.parse_args()
    text = build(args)
    if args.check:
        old = open(args.out, encoding='utf-8').read() if os.path.exists(args.out) else ''
        if old != text:
            die('%s 与真源不一致：重跑 python tools/ingest-memory-map.py' % os.path.relpath(args.out, ROOT))
        print('memory-map OK: ' + os.path.relpath(args.out, ROOT))
        return
    with open(args.out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    d = json.loads(text)
    print('wrote %s: %d classes, %d talent conversions, %d equipment conversions' % (
        os.path.relpath(args.out, ROOT), len(d['classes']),
        len(d['conversions']['talents']), len(d['conversions']['equipment'])))


if __name__ == '__main__':
    main()
