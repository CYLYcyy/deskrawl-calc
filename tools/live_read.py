# -*- coding: utf-8 -*-
"""只读内存探针（L0 证据工具）：定位 GameManager 单例 -> PlayerCombatController -> Player，
解码 7 个 StatType 聚合字典 + 关键 Character 字段。严格只读，不写游戏内存。

用法：<python> tools/live-read.py
依赖：C:\\Code\\Deskrawl-Reverse\\tools\\scripts\\mem_probe.py（只读 WinAPI）+ 该仓 data/schema/script.json。
首次运行会在本目录生成 methods_index.json（已 gitignore），构建类->方法索引约 10s。"""
import ctypes, json, os, struct, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
REV = r'C:\Code\Deskrawl-Reverse'
sys.path.insert(0, os.path.join(REV, 'tools', 'scripts'))
from mem_probe import (find_process, module_base, read_mem, u64, u32, i32, f32, valid_ptr,
                       klass_name, cstr, scan_usage_slots, stat_dict, obsc_int, obsc_long,
                       obsc_float, obsc_double, STAT_NAMES)

CACHE = os.path.join(HERE, 'methods_index.json')

def load_index(classes):
    if os.path.exists(CACHE):
        idx = json.load(open(CACHE, encoding='utf-8'))
        if all(c in idx for c in classes):
            return idx
    t0 = time.time()
    j = json.load(open(os.path.join(REV, 'data', 'schema', 'script.json'), encoding='utf-8'))
    ms = j['ScriptMethod']
    idx = {}
    for c in classes:
        pre = c + '$$'
        idx[c] = [[m['Name'], m['Address']] for m in ms if m['Name'].startswith(pre)]
    json.dump(idx, open(CACHE, 'w', encoding='utf-8'))
    print(f'# index built in {time.time()-t0:.1f}s: ' + ', '.join(f'{k}={len(v)}' for k, v in idx.items()))
    return idx

def class_ptr(h, base, methods, want):
    """在若干候选方法里找引用了 want 类元数据槽的方法 -> 返回 Il2CppClass*"""
    seen = set()
    for name, rva in methods:
        for slot in scan_usage_slots(h, base, rva, span=96):
            if slot in seen:
                continue
            seen.add(slot)
            kp = u64(h, slot)
            if not valid_ptr(kp):
                continue
            np = u64(h, kp + 0x10)
            nm = cstr(h, np) if valid_ptr(np) else None
            if nm == want:
                return kp, name
    return None, None

def static_instance(h, kp, want, span=0x100):
    sf = u64(h, kp + 0xB8)
    if not valid_ptr(sf):
        return None, None
    for off in range(0, span, 8):
        obj = u64(h, sf + off)
        if not valid_ptr(obj):
            continue
        nm, _ = klass_name(h, obj)
        if nm == want:
            return obj, off
    return None, None

def dump_fields(h, obj, label, span=0x140):
    print(f'  [{label}] @0x{obj:X} fields:')
    for off in range(0x10, span, 8):
        p = u64(h, obj + off)
        if not valid_ptr(p):
            continue
        nm, ns = klass_name(h, p)
        if nm:
            print(f'    +0x{off:03X} -> {nm}')

DICTS = [('pmu', 0x208), ('pmv', 0x210), ('pmy', 0x228), ('pmz', 0x230),
         ('pni', 0x278), ('pnj', 0x280), ('pnk', 0x288)]

def main():
    pid = find_process('Deskrawl.exe')
    if not pid:
        raise SystemExit('未找到 Deskrawl.exe')
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    h = k32.OpenProcess(0x0410, False, pid)
    if not h:
        raise SystemExit('OpenProcess 失败')
    base = module_base(h, 'GameAssembly.dll')
    print(f'pid={pid} base={base:#x}')

    idx = load_index(['GameManager', 'PlayerCombatController', 'Player'])
    kp, anchor = class_ptr(h, base, idx['GameManager'], 'GameManager')
    print(f'GameManager klass=0x{kp:X} (via {anchor})' if kp else 'GameManager klass: NOT FOUND')
    if not kp:
        return
    gm, off = static_instance(h, kp, 'GameManager')
    print(f'GameManager instance={gm} (static_fields+0x{off:X})' if gm else 'GameManager instance: NOT FOUND')
    if not gm:
        return
    pcc = u64(h, gm + 0x48)
    nm, _ = klass_name(h, pcc) if valid_ptr(pcc) else (None, None)
    print(f'GameManager+0x48 = 0x{pcc:X} klass={nm}')
    if not valid_ptr(pcc):
        dump_fields(h, gm, 'GameManager')
        return
    # 在 PCC 里找 Player
    player = None
    for o in range(0x18, 0x200, 8):
        p = u64(h, pcc + o)
        if not valid_ptr(p):
            continue
        n2, _ = klass_name(h, p)
        if n2 == 'Player':
            player = p
            print(f'Player via PCC+0x{o:X} = 0x{p:X}')
            break
    if not player:
        dump_fields(h, pcc, 'PlayerCombatController')
        return

    print('\n[Character 基础字段]')
    print(f'  _level(obsc_int +0x20)        = {obsc_int(h, player+0x20)}')
    print(f'  BaseMaxHealth(+0x30)          = {obsc_long(h, player+0x30)}')
    print(f'  BaseDamage(+0x50)             = {obsc_long(h, player+0x50)}')
    print(f'  BaseMoveSpeed(+0x70)          = {obsc_float(h, player+0x70)}')
    print(f'  BaseCritChance(+0x84)         = {obsc_float(h, player+0x84)}')
    print(f'  BaseCritDamage(+0x98)         = {obsc_float(h, player+0x98)}')
    print(f'  BaseAttackSpeed(+0xAC)        = {obsc_float(h, player+0xAC)}')
    print(f'  BaseDodgeChance(+0xC0)        = {obsc_float(h, player+0xC0)}')
    print(f'  BaseMaxMana(+0xD8)            = {obsc_long(h, player+0xD8)}')
    print(f'  CurrentXP(+0x170)             = {obsc_long(h, player+0x170)}')
    print(f'  BasePrimaryStat(+0x190)       = {obsc_float(h, player+0x190)}')
    print(f'  BaseLifeOnHit(+0x1A4)         = {obsc_float(h, player+0x1A4)}')

    print('\n[聚合字典 x7] Dictionary<StatType,ObscuredDouble>')
    for label, off_ in DICTS:
        d = u64(h, player + off_)
        kv, free, err = stat_dict(h, d)
        if err:
            print(f'  [{label} +0x{off_:X}] {err}')
            continue
        print(f'  [{label} +0x{off_:X}] {len(kv)} KV (free {free}) ptr=0x{d:X}')
        for k, v in sorted(kv):
            print(f'     {k:>3} {STAT_NAMES.get(k, "Stat"+str(k)):<16} = {v}')

if __name__ == "__main__":
    main()
