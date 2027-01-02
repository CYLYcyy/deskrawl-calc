"""Read-only IL2CPP static audit helper for forward damage research.

The game binary and Il2CppDumper schema are inputs; this script never attaches
to or modifies the game. Addresses in output are RVAs relative to GameAssembly.

Examples:
  python il2cpp_audit.py disasm "DamageEffect$$wl" --max-bytes 0x1800
  python il2cpp_audit.py constants "DamageEffect$$wl" --max-bytes 0x1800
  python il2cpp_audit.py rva 0x4a57b0 --max-bytes 0x1800 --out trace.asm
  python il2cpp_audit.py callers 0x49ff50
  python il2cpp_audit.py resolve 0x49ff50 0x697fa0
"""
from __future__ import annotations

import argparse
import bisect
import json
import struct
import sys
from pathlib import Path

from capstone import Cs, CS_ARCH_X86, CS_GRP_CALL, CS_GRP_JUMP, CS_MODE_64
from capstone.x86 import X86_OP_IMM, X86_OP_MEM, X86_REG_RIP

DEFAULT_BINARY = Path(r"C:\Program Files\Steam\steamapps\common\Deskrawl\GameAssembly.dll")
DEFAULT_SCHEMA = Path(r"C:\Code\Deskrawl-Reverse\data\schema")


class Binary:
    def __init__(self, path: Path):
        self.path = path
        self.data = path.read_bytes()
        if self.data[:2] != b"MZ":
            raise ValueError("not a PE image")
        pe = struct.unpack_from("<I", self.data, 0x3C)[0]
        self.image_base = struct.unpack_from("<Q", self.data, pe + 24 + 24)[0]
        nsec = struct.unpack_from("<H", self.data, pe + 6)[0]
        optsz = struct.unpack_from("<H", self.data, pe + 20)[0]
        secoff = pe + 24 + optsz
        self.sections = []
        for i in range(nsec):
            o = secoff + i * 40
            name = self.data[o:o + 8].rstrip(b"\0").decode(errors="replace")
            vs, va, rs, rp = struct.unpack_from("<IIII", self.data, o + 8)
            self.sections.append((name, va, vs, rp, rs))

    def offset(self, rva: int) -> int:
        for _, va, vs, rp, rs in self.sections:
            if va <= rva < va + max(vs, rs):
                o = rva - va + rp
                if o >= rp + rs:
                    break
                return o
        raise ValueError(f"{rva:#x} is outside file-backed image data")

    def read(self, rva: int, n: int) -> bytes:
        o = self.offset(rva)
        return self.data[o:o + n]


class Symbols:
    def __init__(self, schema: Path, image_base: int):
        script = json.loads((schema / "script.json").read_text(encoding="utf-8-sig"))
        self.methods = {}
        aliases = {}
        def normalize(a: int) -> int:
            u = a & 0xFFFFFFFFFFFFFFFF
            return u - image_base if u >= image_base else u
        for m in script["ScriptMethod"]:
            a = normalize(m["Address"])
            aliases.setdefault(a, []).append((m["Name"], m.get("Signature", "")))
        for a, names in aliases.items():
            # Aliases share an RVA. Keep all unique names so a generic name does
            # not hide a more useful one.
            unique = []
            for item in names:
                if item not in unique:
                    unique.append(item)
            self.methods[a] = unique
        self.strings = {}
        for s in script.get("ScriptString", []):
            a = normalize(s["Address"])
            self.strings[a] = s["Value"]
        self.addrs = sorted(self.methods)

    def label(self, rva: int) -> str:
        names = self.methods.get(rva)
        if names:
            return " | ".join(f"{n}  {sig}".rstrip() for n, sig in names[:2])
        return ""


def resolve_rva(token: str, syms: Symbols, image_base: int) -> int:
    if token.lower().startswith("0x"):
        n = int(token, 16)
        return n - image_base if n & 0xFF000000 else n
    for rva, names in sorted(syms.methods.items()):
        if any(name == token for name, _ in names):
            return rva
    raise SystemExit(f"method not found: {token}")


def disasm(binary: Binary, syms: Symbols, rva: int, max_bytes: int) -> list[str]:
    md = Cs(CS_ARCH_X86, CS_MODE_64)
    md.detail = True
    out = []
    for ins in md.disasm(binary.read(rva, max_bytes), rva):
        if ins.mnemonic == "int3":
            break
        line = f"{ins.address:08x}  {ins.mnemonic:<8} {ins.op_str}"
        annotations = []
        for op in ins.operands:
            if op.type == X86_OP_IMM and (ins.group(CS_GRP_CALL) or ins.group(CS_GRP_JUMP)):
                imm = op.imm & 0xFFFFFFFFFFFFFFFF
                tgt = imm - binary.image_base if imm >= binary.image_base else imm
                label = syms.label(tgt)
                if label:
                    annotations.append(f"-> {tgt:#x} {label}")
            if op.type == X86_OP_MEM and op.mem.base == X86_REG_RIP:
                tgt = ins.address + ins.size + op.mem.disp
                if tgt in syms.methods:
                    annotations.append(f"ref {tgt:#x} {syms.label(tgt)}")
                elif tgt in syms.strings:
                    annotations.append(f"str {syms.strings[tgt]!r}")
        if annotations:
            line += "  ; " + "; ".join(annotations)
        out.append(line)
    return out


def rip_constants(binary: Binary, rva: int, max_bytes: int) -> list[str]:
    """Decode RIP-relative XMM operands as their actual IEEE float/double values."""
    md = Cs(CS_ARCH_X86, CS_MODE_64)
    md.detail = True
    out = []
    float_ops = {
        "movss", "movsd", "addss", "addsd", "subss", "subsd", "mulss", "mulsd",
        "divss", "divsd", "maxss", "maxsd", "minss", "minsd", "comiss", "comisd",
        "ucomiss", "ucomisd", "sqrtss", "sqrtsd", "cvtss2sd", "cvtsd2ss",
    }
    for ins in md.disasm(binary.read(rva, max_bytes), rva):
        if ins.mnemonic == "int3":
            break
        if ins.mnemonic not in float_ops:
            continue
        for op in ins.operands:
            if not (op.type == X86_OP_MEM and op.mem.base == X86_REG_RIP):
                continue
            is_single = ins.mnemonic.endswith("ss")
            fmt = "<f" if is_single else "<d"
            target = ins.address + ins.size + op.mem.disp
            try:
                raw = binary.read(target, struct.calcsize(fmt))
                value = struct.unpack(fmt, raw)[0]
                shown = f"{value:.9g} ({raw.hex()})"
            except ValueError as exc:
                shown = f"unreadable: {exc}"
            out.append(f"{ins.address:08x}  {ins.mnemonic:<8} target={target:#x} value={shown}  ; {ins.op_str}")
    return out


def method_owner(site: int, addrs: list[int], syms: Symbols) -> tuple[int, str]:
    i = bisect.bisect_right(addrs, site) - 1
    if i < 0:
        return -1, "?"
    rva = addrs[i]
    names = syms.methods[rva]
    return rva, names[0][0]


def callers(binary: Binary, syms: Symbols, target: int) -> list[tuple[int, int, str, int]]:
    hits = []
    for name, va, vs, _, rs in binary.sections:
        if name not in (".text", "il2cpp"):
            continue
        blob = binary.data[binary.offset(va):binary.offset(va) + rs]
        pos = 0
        while True:
            i = blob.find(b"\xe8", pos)
            if i < 0 or i + 5 > len(blob):
                break
            site_va = va + i
            rel = struct.unpack_from("<i", blob, i + 1)[0]
            if (site_va + 5 + rel) & 0xFFFFFFFFFFFFFFFF == target:
                owner_rva, owner_name = method_owner(site_va, syms.addrs, syms)
                hits.append((site_va, owner_rva, owner_name, site_va - owner_rva))
            pos = i + 1
    # Raw E8 bytes in immediates can produce false positives. Keep the count
    # explicit and treat hits as candidates to verify in disassembly.
    return hits


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--binary", type=Path, default=DEFAULT_BINARY)
    ap.add_argument("--schema", type=Path, default=DEFAULT_SCHEMA)
    sub = ap.add_subparsers(dest="cmd", required=True)
    d = sub.add_parser("disasm")
    d.add_argument("target")
    d.add_argument("--max-bytes", type=lambda s: int(s, 0), default=0x1000)
    d.add_argument("--out", type=Path)
    r = sub.add_parser("rva")
    r.add_argument("rva", type=lambda s: int(s, 0))
    r.add_argument("--max-bytes", type=lambda s: int(s, 0), default=0x1000)
    r.add_argument("--out", type=Path)
    k = sub.add_parser("constants")
    k.add_argument("target")
    k.add_argument("--max-bytes", type=lambda s: int(s, 0), default=0x1000)
    c = sub.add_parser("callers")
    c.add_argument("target")
    c.add_argument("--limit", type=int, default=200)
    q = sub.add_parser("resolve")
    q.add_argument("targets", nargs="+")
    a = ap.parse_args()

    binary = Binary(a.binary)
    syms = Symbols(a.schema, binary.image_base)
    if a.cmd in ("disasm", "rva"):
        rva = resolve_rva(a.target, syms, binary.image_base) if a.cmd == "disasm" else a.rva
        lines = disasm(binary, syms, rva, a.max_bytes)
        header = f"; {a.cmd} RVA={rva:#x} VA={binary.image_base + rva:#x}; bytes={a.max_bytes:#x}; binary_sha256={__import__('hashlib').sha256(binary.data).hexdigest()}"
        text = header + "\n" + "\n".join(lines) + "\n"
        if a.out:
            a.out.parent.mkdir(parents=True, exist_ok=True)
            a.out.write_text(text, encoding="utf-8", newline="\n")
            print(f"{len(lines)} instructions -> {a.out}")
        else:
            sys.stdout.write(text)
    elif a.cmd == "constants":
        rva = resolve_rva(a.target, syms, binary.image_base)
        print(f"; constants RVA={rva:#x}; bytes={a.max_bytes:#x}; binary_sha256={__import__('hashlib').sha256(binary.data).hexdigest()}")
        for line in rip_constants(binary, rva, a.max_bytes):
            print(line)
    elif a.cmd == "callers":
        target = resolve_rva(a.target, syms, binary.image_base)
        hits = callers(binary, syms, target)
        print(f"target {target:#x} {syms.label(target)} | candidate direct-call sites: {len(hits)}")
        for site, owner, name, off in hits[:a.limit]:
            print(f"  {site:#x} in {name} + {off:#x} (method RVA {owner:#x})")
        if len(hits) > a.limit:
            print(f"  ... {len(hits) - a.limit} more")
    elif a.cmd == "resolve":
        for token in a.targets:
            rva = resolve_rva(token, syms, binary.image_base)
            print(f"{rva:#x} VA={binary.image_base + rva:#x} {syms.label(rva)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
