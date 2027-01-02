import fs from 'node:fs';
import crypto from 'node:crypto';
const data = fs.readFileSync('C:/Program Files/Steam/steamapps/common/Deskrawl/Data/save.json');
const PW=Buffer.from('desktop-diablo-save-v1-CHANGE-ME');
const key=crypto.createHash('sha256').update(PW).digest();
const iv=data.subarray(36,52), ct=data.subarray(52);
const d=crypto.createDecipheriv('aes-256-cbc',key,iv); let plain=Buffer.concat([d.update(ct),d.final()]);
const n=plain[plain.length-1]; if(n>=1&&n<=16&&plain.subarray(plain.length-n).equals(Buffer.alloc(n,n))) plain=plain.subarray(0,plain.length-n);
const obj=JSON.parse(plain.toString('utf8')); const all=[];
for(const [L,slots] of [['Local',obj.LocalSlots],['Online',obj.OnlineSlots]]) for(const rec of slots||[]) for(const e of (rec.Data?.ItemRegistryEntries||[])) all.push({L,rec,e});
for(const e of (obj.LocalStash?.Registry||[])) all.push({L:'Stash',e});
const groups={};
for(const {L,e} of all){ if(!e.IsBlackMist && !e.IsAncient && e.Rarity!=='Divine') continue; const k=[e.Rarity,e.IsAncient?'A':'',e.IsBlackMist?'B':'', 'ilvl='+e.ItemLevel].join(' '); groups[k]=(groups[k]||0)+1; }
console.log(groups);
console.log('--- blackmist detail ---');
for(const {L,e} of all){ if(e.IsBlackMist) console.log(L, e.Uid, e.Rarity, 'ilvl='+e.ItemLevel, 'revealed='+(e.BlackMistReveal?.Finalized), 'slots='+(e.BlackMistReveal?.Slots?.length||0), 'mods='+(e.Modifiers?.length||0)); }
console.log('--- divine detail ---');
for(const {L,e} of all){ if(e.Rarity==='Divine') console.log(L, e.Uid, 'ilvl='+e.ItemLevel, 'ancient='+!!e.IsAncient, 'mods='+(e.Modifiers?.length||0)); }