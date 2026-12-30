// SO 能力名 → data.js 技能 id 的唯一对应表。
// 放在 engine/ 是因为 engine/probe.mjs（按运行时来源名定位到引擎技能）和 tools/ 下的
// ability-pct / check-ability-parts / build-skill-cycles / build-talent-structure 都读它；
// 只写确认过的对应关系，新增技能时先在这里登记。
export const ABILITY_MAP = {
  WarriorBasicAttack: 'w_val', WarriorBasicAttack2: 'w_cleave', WarriorBasicAttack3: 'w_blood',
  WarriorBasicAttack4: 'w_steady', WarriorHeavyAttack1: 'w_flame', WarriorHeavyAttack2: 'w_half',
  WarriorHeavyAttack3: 'w_whirl', WarriorHeavyAttack4: 'w_rend', WarriorSpecial3: 'w_hook',
  WarriorSpecial4: 'w_earth',
  SorcererBasicAttack1: 's_fireball', SorcererBasicAttack2: 's_ice', SorcererBasicAttack3: 's_electro',
  SorcererBasicAttack4: 's_flamelight', SorcererStrongAttack1: 's_breath', SorcererStrongAttack2: 's_icemeteor',
  SorcererStrongAttack3: 's_storm', SorcererStrongAttack4: 's_frostbeam', SorcererSpecial1: 's_nova',
  SorcererSpecial4: 's_meteor', SorcererSpecial6: 's_cloud',
  HunterBasicAttack1: 'h_poison', HunterBasicAttack2: 'h_bomb', HunterBasicAttack3: 'h_knife',
  HunterBasicAttack4: 'h_twin', HunterHeavyAttack1: 'h_steady', HunterHeavyAttack2: 'h_multi',
  HunterHeavyAttack3: 'h_rapid', HunterHeavyAttack4: 'h_venom', HunterSpecial1: 'h_trap',
  HunterSpecial2: 'h_shock', HunterSpecial3: 'h_arctrap', HunterSpecial4: 'h_arrowstorm',
  MonkBasicAttack1: 'm_three', MonkBasicAttack2: 'm_fist', MonkBasicAttack3: 'm_seismic',
  MonkBasicAttack4: 'm_chi', MonkHeavyAttack1: 'm_judgment', MonkHeavyAttack2: 'm_lunge',
  MonkHeavyAttack3: 'm_staff', MonkHeavyAttack4: 'm_palms', MonkSpecial1: 'm_orbs',
  MonkSpecial3: 'm_charge', MonkSpecial6: 'm_thunder',
};
