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
    'Character', 'Player', 'GameManager', 'PlayerCombatController', 'HeroData', 'AbilityData',
    'Inventory', 'InventorySlot', 'Storage', 'EquipmentManager',
    'RuneManager', 'RuneData', 'ItemData', 'GeneratedItemData', 'StatModifier',
    'SaveSystem', 'SaveContainer', 'SaveSlotRecord', 'SaveData',
    'SavedEquipSlot', 'SavedSlot', 'SavedRegistryEntry', 'SavedStatModifier',
    'SavedTalent', 'SavedParagonStat', 'SavedAbility',
    'SlaveManager', 'SlaveManager.jz', 'SlaveData',
    'SavedSlaveProgress', 'SavedSlaveEquip',
]

# 锚点方法：无参静态 getter，方法体前 96 字节里 RIP 相对寻址的用法槽指向 Il2CppClass*。
# 它们是「怎么找到类的元数据」的唯一入口，换了类名/签名就会在本脚本里明确报错。
ANCHORS = {
    'GameManager': 'GameManager$$dtn',
    'SaveSystem': 'SaveSystem$$euk',
    'Inventory': 'Inventory$$fxu',
    'Storage': 'Storage$$gnw',
    'EquipmentManager': 'EquipmentManager$$dmk',
    'RuneManager': 'RuneManager$$eqg',
    'SlaveManager': 'SlaveManager$$fez',
}

# 静态类锚点：类名混淆（gw/ij），按 script.json 方法名唯一命中；读取时用「类名 + 形状/值域」双重校验。
STATIC_ANCHORS = {
    'GeneratedItems': {'klass': 'gx', 'method': 'gx$$dzj'},
    'Paragon': {
        'klass': 'iq',
        'methods': ['iq$$eoj', 'iq$$eoi', 'iq$$eog'],
        # 从 usage slot 找到 Il2CppClass* 后：static_fields + 0x40 = Dictionary<StatType,int>
        'layout': {'staticDict': 0x40, 'entries': 0x18, 'count': 0x20, 'data': 0x20,
                   'stride': 0x10, 'key': 0x8, 'value': 0xC},
        'statRange': [0, 66], 'maxCount': 80, 'maxPoints': 999,
    },
}

# 字典 / 数组 / 字符串 / 结构体布局。字段偏移不在这里重写，由 classes 提供；
# 这里只放「类/结构体之外」的 IL2CPP 与游戏结构事实。
LAYOUT = {
    'il2cpp': {
        'staticFields': 0xB8, 'klassName': 0x10,
        'stringLength': 0x10, 'stringChars': 0x14,
        'arrayLength': 0x18, 'arrayData': 0x20,
        'listItems': 0x10, 'listSize': 0x18,
        'dictEntries': 0x18, 'dictCount': 0x20,
        'entryKey': 0x8, 'entryValue': 0x10, 'entryStridePtr': 0x18,
    },
    'statModifier': {'size': 0x1C, 'stat': 0, 'type': 4, 'value': 8},
    'generatedItems': {'staticOffset': 0x0},
    'saveSystem': {'itemNameCacheField': 'pgw', 'talentNameCacheField': 'pgy'},
    'minions': {
        'singleton': 'SlaveManager',
        'progressByNameField': 'pld',
        'progressByNameUnlockedField': 'ple',
        'unlockedField': 'pky',
        'activeField': 'pli',
        'recordLevelField': 'pke',
        'recordXpField': 'pkf',
        'recordPassiveLevelsField': 'pkg',
        'recordAbilityLevelsField': 'pkh',
        'passiveArrayOffset': 0x20,
        'abilityArrayOffset': 0x28,
        'passiveKind': 0,
        'abilityKind': 1,
        'borrowedSaveFields': ['BorrowedSlave', 'BorrowedKind', 'BorrowedIndex'],
    },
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
        {'kind': 'field', 'class': 'SaveSystem', 'field': 'pgb', 'offset': 0x28, 'note': 'private SaveContainer（混淆名）'},
        {'kind': 'list', 'class': 'SaveContainer', 'field': 'LocalSlots', 'offset': 0x18, 'element': 'SaveSlotRecord'},
    ],
}

# 池字段角色（活内存实测 + 01《属性与面板》「面板值：八池 + 三条附加规则」）：flat 相加池 / percentAdd 乘池 / 经济池（不进面板）。
# 字段名是混淆名，用 dump.cs 的当前名称；不是硬编码偏移。
# 覆盖范围守死：Player 里所有 Dictionary<StatType, ObscuredDouble> 字段都必须落在上面三类之一（缺一类即 die）。
POOL_FIELDS = {
    'flat': ['pvh', 'pvl', 'pvv', 'pvx', 'pvy'],
    'percentAdd': ['pvi', 'pvm', 'pvw'],
    'economy': [],
}

# 最高元素加成（棱彩之心类）：面板把组内最高非物理元素 ×(1+boh)。读的是这个 float 字段。
HIGHEST_ELE_FIELD = {'class': 'Player', 'field': 'pwv'}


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
    classes, cur, in_fields, cur_struct = {}, None, False, False
    # 任何类/结构体声明（含 private 嵌套类）都要切换当前类；否则嵌套类的字段会漏进外层类
    cre = re.compile(r'^(?:(?:public|private|protected|internal)\s+)?(?:static\s+|sealed\s+|abstract\s+)*(?:class|struct)\s+([\w.]+)')
    fre = re.compile(r'^\t(.+?);\s*//\s*0x([0-9A-Fa-f]+)\s*$')
    mods = {'public', 'private', 'protected', 'internal', 'readonly', 'volatile', 'new'}
    with open(path, encoding='utf-8') as f:
        for line in f:
            m = cre.match(line)
            if m:
                name = m.group(1)
                cur_struct = ' struct ' in line
                in_fields = False  # 等遇到 // Fields
                cur = None
                if name in CLASSES:
                    if name in classes:
                        cur = None  # 同名类（如 UnityEngine.UI.Text 的 Character）不覆盖真身
                    else:
                        classes[name] = {}
                        cur = name
                continue
            if re.match(r'^(?:public\s+)?enum\s', line):
                cur = None
                continue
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
            # 自动属性后备字段统一成属性名（<pms>k__BackingField -> pms），读取端只认语义名
            bm = re.match(r'^<(\w+)>k__BackingField$', name)
            if bm:
                name = bm.group(1)
            typ = ' '.join(w for w in words[:-1] if w not in mods)
            if not typ or not name:
                continue
            if off < 0x10 and not cur_struct:
                # 类实例字段不可能落在对象头的 16 字节里；落在这里说明 dump 把静态字段标错了。
                # 结构体（StatModifier）本身没有对象头，字段从 0 开始。
                continue
            classes[cur][name] = {'offset': off, 'type': typ}
    missing = [c for c in CLASSES if not classes.get(c)]
    if missing:
        die('dump.cs 里没找到这些类（或没有字段）：' + ', '.join(missing))
    return classes


def parse_obscured_float_size(path):
    """从 LeveledFloat.PerLevel 的偏移推出 ObscuredFloat 的宽度（内存里实际占多少字节）。"""
    with open(path, encoding='utf-8') as f:
        lines = f.readlines()
    inside = False
    for line in lines:
        if re.match(r'^public\s+struct\s+LeveledFloat\b', line):
            inside = True
            continue
        if inside:
            if line.startswith('}'):
                break
            m = re.match(r'^\tpublic ObscuredFloat PerLevel; // 0x([0-9A-Fa-f]+)', line)
            if m:
                return int(m.group(1), 16)
    die('dump.cs 里没解析到 LeveledFloat.PerLevel')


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


def parse_anchors(script_path, ms):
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


def method_rva(ms, want):
    hits = [m for m in ms if m.get('Name') == want]
    if len(hits) != 1:
        die('script.json 里 %s 命中 %d 次（应为 1）' % (want, len(hits)))
    addr = int(hits[0]['Address'])
    if addr <= 0:
        die('%s 的 Address 非法：%r' % (want, hits[0]['Address']))
    return addr


def parse_static_anchors(script_path, ms):
    out = {}
    for key, spec in STATIC_ANCHORS.items():
        if 'methods' in spec:
            rec = dict(spec)
            rec['methods'] = [{'method': m, 'rva': method_rva(ms, m)} for m in spec['methods']]
        else:
            rec = dict(spec)
            rec['rva'] = method_rva(ms, spec['method'])
        out[key] = rec
    return out


def parse_enum(path, enum_name):
    out, inside = {}, False
    with open(path, encoding='utf-8') as f:
        for line in f:
            if not inside:
                if re.match(r'^public\s+enum\s+%s\b' % re.escape(enum_name), line):
                    inside = True
                continue
            if line.startswith('}'):
                break
            m = re.search(r'public const \w+ (\w+) = (\d+);', line)
            if m:
                out[int(m.group(2))] = m.group(1)
    if not out:
        die('dump.cs 里没解析到 enum ' + enum_name)
    return out


def build_equip_slots(dump_path):
    slot_ids = parse_enum(dump_path, 'EquipSlotId')
    slot_types = parse_enum(dump_path, 'EquipSlotType')
    type_by_name = {v: k for k, v in slot_types.items()}
    type_by_id = {}
    for sid, name in slot_ids.items():
        if name == 'Minion':
            continue
        type_name = 'Ring' if name in ('Ring1', 'Ring2') else name
        if type_name not in type_by_name:
            die('EquipSlotId.%s 在 EquipSlotType 里找不到对应项' % name)
        type_by_id[str(sid)] = type_by_name[type_name]
    return {'typeById': type_by_id, 'names': {str(k): v for k, v in sorted(slot_ids.items())}}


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
    with open(args.script, encoding='utf-8') as f:
        ms = (json.load(f).get('ScriptMethod') or [])
    anchors = parse_anchors(args.script, ms)
    static_anchors = parse_static_anchors(args.script, ms)
    equip_slots = build_equip_slots(args.dump)
    conv = load_conversions(args.so, stat_names)

    # 字段名必须真的在对应类里：映射表本身不接受「查不到就猜偏移」
    for ch_name, steps in CHAINS.items():
        for st in steps:
            if st['kind'] == 'field' and st['field'] not in classes[st['class']]:
                die('链 %s 引用的字段 %s.%s 不在 dump.cs 里' % (ch_name, st['class'], st['field']))
    listed_pools = set()
    for role, names in POOL_FIELDS.items():
        for n in names:
            if n not in classes['Player']:
                die('池字段 Player.%s（%s）不在 dump.cs 里' % (n, role))
            if n in listed_pools:
                die('池字段 Player.%s 在 POOL_FIELDS 里重复归类' % n)
            listed_pools.add(n)
    for n, f in classes['Player'].items():
        if 'Dictionary<StatType' in f.get('type', '') and 'ObscuredDouble' in f.get('type', '') and n not in listed_pools:
            die('Player.%s 是属性池（%s）但未列入 POOL_FIELDS：新版本可能新增了池，先定其角色再 ingest' % (n, f.get('type')))
    if HIGHEST_ELE_FIELD['field'] not in classes[HIGHEST_ELE_FIELD['class']]:
        die('字段 %s.%s 不在 dump.cs 里' % (HIGHEST_ELE_FIELD['class'], HIGHEST_ELE_FIELD['field']))
    for cls, field in (('SaveSystem', LAYOUT['saveSystem']['itemNameCacheField']),
                       ('SaveSystem', LAYOUT['saveSystem']['talentNameCacheField'])):
        if field not in classes[cls]:
            die('字段 %s.%s 不在 dump.cs 里' % (cls, field))
    for cls, fields in (
        ('Inventory', ['pvf']), ('Storage', ['qcj']), ('EquipmentManager', ['okl', 'okm']),
        ('RuneManager', ['pcc', 'pcd']), ('InventorySlot', ['Item', 'Count', 'ItemUid']),
        ('ItemData', ['Type', 'EquipSlot']), ('GeneratedItemData', ['ItemLevel', 'Rarity', 'Modifiers',
            'UpgradeLevel', 'RuneLevel', 'SocketCount', 'SocketedGemBaseIds', 'IsAncient', 'InstanceId']),
        ('HeroData', ['PrimaryStat', 'Class', 'Abilities']), ('AbilityData', ['AbilityName']),
        ('SlaveManager', ['pld', 'ple', 'pky', 'pli']),
        ('SlaveManager.jz', ['pke', 'pkf', 'pkg', 'pkh']),
        ('SlaveData', ['Abilities', 'Passives']),
        ('SavedSlaveProgress', ['Slave', 'Level', 'XP', 'Passives', 'Abilities']),
        ('SavedSlaveEquip', ['BorrowedSlave', 'BorrowedKind', 'BorrowedIndex']),
    ):
        for field in fields:
            if field not in classes[cls]:
                die('字段 %s.%s 不在 dump.cs 里' % (cls, field))
    # StatModifier 是内联结构体数组：步长由 ObscuredFloat 宽度决定（LeveledFloat.PerLevel 给出它）
    lf = classes.get('LeveledFloat') or {}
    # LeveledFloat 不在 CLASSES 里时用 dump 文本直接核对
    _obsf = parse_obscured_float_size(args.dump)
    if LAYOUT['statModifier']['size'] != 8 + _obsf:
        die('layout.statModifier.size 与 dump 的 ObscuredFloat 宽度不符：%d vs 8+%d' % (
            LAYOUT['statModifier']['size'], _obsf))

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
        'staticAnchors': static_anchors,
        'statNames': stat_names,
        'pools': POOL_FIELDS,
        'highestElementalBonusField': HIGHEST_ELE_FIELD,
        'conversions': conv,
        'layout': dict(LAYOUT, equipSlots=equip_slots),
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
