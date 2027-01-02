import json, struct, sys
sys.path.insert(0, r"C:\Code\Deskrawl-Reverse\tools\scripts")
from disasm import load, rva2off, read_float_at_va, read_double_at_va
from capstone import *
from capstone.x86 import *
VA=0x180000000
data=load()
sm={}
sj=json.load(open(r"C:\Code\Deskrawl-Reverse\data\schema\script.json", encoding="utf-8"))
for m in sj.get("ScriptMethod", []):
    sm[m["Address"]]=m["Name"]
def name_of(va):
    rva=va-VA
    n=sm.get(rva)
    if n: return n
    # nearest method <= rva within 0x4000
    best=None
    for a in sm:
        if a<=rva and (best is None or a>best): best=a
    if best is not None and rva-best<0x4000:
        return sm[best]+"+0x%x"%(rva-best)
    return None
def read_cstr(va):
    off=rva2off(va-VA)
    if off is None or off<0 or off>=len(data): return None
    end=data.find(b"\x00", off)
    if end<0: return None
    b=data[off:end]
    if 2<=len(b)<=80 and all(32<=c<127 for c in b):
        return b.decode()
    return None
def main(rva,size):
    off=rva2off(rva)
    code=data[off:off+size]
    md=Cs(CS_ARCH_X86, CS_MODE_64); md.detail=True
    for ins in md.disasm(code, VA+rva):
        line=f"{ins.address:#x}: {ins.mnemonic:10s} {ins.op_str}"
        extra=""
        for op in ins.operands:
            if op.type==CS_OP_MEM and op.mem.base==X86_REG_RIP:
                target=ins.address+ins.size+op.mem.disp
                n=name_of(target)
                s=read_cstr(target)
                extra+=f"  ; -> {target:#x}"
                if s: extra+=f' "{s}"'
                elif n: extra+=f" [{n}]"
                elif target<VA:
                    try:
                        if ins.mnemonic in ('movsd','movaps','comisd'):
                            extra+=f" double={read_double_at_va(target)}"
                        elif ins.mnemonic in ('movss','comiss','addss','mulss','subss','ucomiss'):
                            extra+=f" float={read_float_at_va(target):.6g}"
                    except Exception: pass
            if op.type==CS_OP_IMM and ins.mnemonic in ('call','jmp'):
                target=op.imm
                n=name_of(target)
                if n: extra+=f"  ; -> {n}"
        print(line+extra)
if __name__=="__main__":
    main(int(sys.argv[1],16), int(sys.argv[2],16) if len(sys.argv)>2 else 0x400)
