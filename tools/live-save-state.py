# -*- coding: utf-8 -*-
"""只读内存探针（L0 证据工具）：SaveSystem 静态单例 -> SaveContainer -> LocalSlots[i].Data
输出当前角色的巅峰分配、装备槽、天赋、技能等级（活进程实时态，可与磁盘存档互验）。

用法：<python> tools/live-save-state.py
"""
import ctypes, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from live_read import load_index, class_ptr, static_instance
from mem_probe import (find_process, module_base, read_mem, u64, u32, i32, i64, valid_ptr,
                       klass_name, cstr, wstr)

def list_of(h, lp):
    if not valid_ptr(lp): return 0, 0
    items = u64(h, lp + 0x10); size = i32(h, lp + 0x18)
    if not valid_ptr(items) or size is None or size < 0 or size > 5000: return 0, 0
    return items + 0x20, size

def elem(h, first, i): return u64(h, first + 8 * i)

def wstr_or(h, p, cap=120):
    return wstr(h, p, cap) if valid_ptr(p) else None

def main():
    pid = find_process('Deskrawl.exe')
    k32 = ctypes.WinDLL('kernel32', use_last_error=True)
    h = k32.OpenProcess(0x0410, False, pid)
    base = module_base(h, 'GameAssembly.dll')
    print(f'pid={pid} base={base:#x}')
    idx = load_index(['SaveSystem'])
    kp, anchor = class_ptr(h, base, idx['SaveSystem'], 'SaveSystem')
    print(f'SaveSystem klass={kp and hex(kp)} via {anchor}')
    dict_sf = {}
    # static instance may be SaveContainer (backing field at +0)
    ss, off = static_instance(h, kp, 'SaveSystem')
    print(f'SaveSystem instance={ss and hex(ss)} static+0x{off:X}')
    if not ss:
        return
    inst = u64(h, ss + 0x28)
    print(f'SaveContainer @0x{inst:X} klass={klass_name(h, inst)[0]}')
    if not valid_ptr(inst):
        return
    ver = i32(h, inst + 0x10)
    print(f'Version={ver}')
    first, n = list_of(h, u64(h, inst + 0x18))
    print(f'LocalSlots n={n}')
    for i in range(n):
        rec = elem(h, first, i)
        if not valid_ptr(rec): continue
        mode = i32(h, rec + 0x10)
        name = wstr_or(h, u64(h, rec + 0x20))
        lvl = i32(h, rec + 0x28)
        hero = wstr_or(h, u64(h, rec + 0x30))
        data = u64(h, rec + 0x38)
        print(f'\n== LocalSlot[{i}] mode={mode} name={name!r} level={lvl} hero={hero} data=0x{data:X}')
        if not valid_ptr(data): continue
        print(f'   ActiveMap={wstr_or(h, u64(h, data+0x70))} area={wstr_or(h, u64(h, data+0x78))} '
              f'slave={wstr_or(h, u64(h, data+0x88))}')
        # ParagonStats
        pf, pn = list_of(h, u64(h, data + 0xC0))
        print(f'   ParagonStats n={pn}')
        for k in range(pn):
            ps = elem(h, pf, k)
            if not valid_ptr(ps): continue
            st = wstr_or(h, u64(h, ps + 0x10))
            pts = i32(h, ps + 0x18)
            print(f'     {st} = {pts}')
        # EquipmentSlots
        ef, en = list_of(h, u64(h, data + 0x58))
        print(f'   EquipmentSlots n={en}')
        for k in range(en):
            sl = elem(h, ef, k)
            if not valid_ptr(sl): continue
            sid = wstr_or(h, u64(h, sl + 0x10))
            iname = wstr_or(h, u64(h, sl + 0x18))
            uid = wstr_or(h, u64(h, sl + 0x20))
            print(f'     {sid}: {iname} uid={uid}')
        # Talents
        tf, tn = list_of(h, u64(h, data + 0xA8))
        print(f'   AllocatedTalents n={tn}')
        for k in range(tn):
            t = elem(h, tf, k)
            if not valid_ptr(t): continue
            nm = wstr_or(h, u64(h, t + 0x10)); pts = i32(h, t + 0x18)
            print(f'     {nm} = {pts}')
        # Abilities
        af, an = list_of(h, u64(h, data + 0x100))
        print(f'   LearnedAbilities n={an}')
        for k in range(an):
            a = elem(h, af, k)
            if not valid_ptr(a): continue
            nm = wstr_or(h, u64(h, a + 0x10)); lv = i32(h, a + 0x18); xp = i64(h, a + 0x20)
            print(f'     {nm} L{lv} xp={xp}')
        print(f'   Equipped: {wstr_or(h,u64(h,data+0x108))} | {wstr_or(h,u64(h,data+0x110))} | '
              f'{wstr_or(h,u64(h,data+0x118))} | {wstr_or(h,u64(h,data+0x120))}')
    # stash paragon
    stash = u64(h, inst + 0x28)
    if valid_ptr(stash):
        par = u64(h, stash + 0x58)
        print(f'\nLocalStash @0x{stash:X} Gold={i64(h, stash+0x20)}')
        if valid_ptr(par):
            print(f'  Paragon Unlocked={u32(h, par+0x10)} Level={i32(h, par+0x14)} XP={i64(h, par+0x18)}')
        gold = i64(h, stash + 0x20)

main()
