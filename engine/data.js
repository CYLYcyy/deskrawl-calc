/* ==========================================================================
   桌面破坏神 · 伤害计算专家  —  数据集
   游戏版本: 1.2.0 (2026-12-31 Steam 补丁)   数据校对: 2026-12-31
   数据来源: Deskrawl-Reverse 3c5d4c2（SO dump，Steam buildid 27797180）+ 官方补丁公告
   说明: 技能数值为技能等级 10/10、角色 70 级。2026-12-31 对齐新版真源：
         该次 Steam 补丁没有可靠公开的内部版本号，以构建号和程序集指纹标识。
         标注 approx 的为社区推算值（真源未覆盖部分）。
   更新方式: 表数据（技能/传奇/仆从/敌人）改本文件；机制标量见下方真源边界。
   真源边界: 机制标量（caps/状态/等级/周期/浮动/巅峰，项数看 truth/mechanics.json）的唯一可编辑定义是
             truth/mechanics.json；本文件的 GENERATED:mechanics 块是它的投影产物，
             由 tools/build-mechanics.mjs 生成、--check 守护。改标量请改 truth 后跑
             node tools/build-mechanics.mjs（或 flow build），勿手改生成块。
             表数据由各自门禁对拍 SO 真源。
   ========================================================================== */
window.DESKRAWL_DATA = (function () {
  const VERSION = {
    game: '1.2.0',
    gameDate: '2026-12-31',
    dataDate: '2026-12-31',
    patch: '2026-12-31 补丁',
    buildId: '27797180',
    assemblySha256: 'ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b',
    trueSource: 'Deskrawl-Reverse 3c5d4c2（Steam buildid 27797180；GameAssembly SHA-256 ac597e3569650fb4c7f5a00dcdd78c92feefe3c66bacec8981326fc60c24cd2b）',
    note: '技能 10/10、等级 70、物品等级 700 基准；2026-12-31 对齐新版 Steam 补丁 SO 真源；内部版本号未证实，以构建号与程序集指纹标识'
  };

  const ELEMENTS = {
    physical: { name: '物理', color: '#d8cfc0' },
    fire: { name: '火焰', color: '#e2603c' },
    cold: { name: '冰霜', color: '#5fa8d3' },
    lightning: { name: '闪电', color: '#e6c34a' },
    poison: { name: '毒素', color: '#7fa650' },
    arcane: { name: '奥术', color: '#a97bd4' }
  };

  /* ================================================================
     宝石镶嵌系统（1.0.4 SO 真源 GemData.json，42 条 = 6 家族 × 7 品级）
     ----------------------------------------------------------------
     真源字段：每颗宝石按"镶嵌部位类型"给三套完全不同的加成：
       WeaponBonuses    → 武器槽：元素伤害%（Stat 23-28），进元素加算池
       ArmorBonuses     → 护甲槽：主属性/CDR/生命%/荆棘
       AccessoryBonuses → 饰品槽：对应元素减伤%（生存向，不进 DPS）
     宝石加成是固定值、不随等级成长（docs/04 §GemData）。
     数值直接从 SO 浮点字段读出，未做外推。
     ================================================================ */
  const GEM_GRADES = [
    { lv: 1, prefix: '粗糙的', shape: '球',     weapon: 0.10 },
    { lv: 2, prefix: '碎裂的', shape: '泪滴',   weapon: 0.15 },
    { lv: 3, prefix: '粗砺的', shape: '方块',   weapon: 0.20 },
    { lv: 4, prefix: '抛光的', shape: '菱形',   weapon: 0.25 },
    { lv: 5, prefix: '无瑕的', shape: '六边形', weapon: 0.35 },
    { lv: 6, prefix: '璀璨的', shape: '八边形', weapon: 0.50 },
    { lv: 7, prefix: '完美的', shape: '星形',   weapon: 0.70 }
  ];

  const GEM_FAMILIES = {
    diamond: {
      name: '钻石', color: '#d8cfc0', element: 'physical', pathBase: 64340,
      armor: { stat: 'cdr', name: '冷却缩减', isPct: true, values: [0.01, 0.015, 0.02, 0.025, 0.03, 0.04, 0.05] },
      accessory: { stat: 'physicalDR', name: '物理减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    },
    ruby: {
      name: '红宝石', color: '#e2603c', element: 'fire', pathBase: 64354,
      armor: { stat: 'str', name: '力量', isPct: false, values: [5, 10, 15, 20, 25, 30, 35] },
      accessory: { stat: 'fireDR', name: '火焰减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    },
    sapphire: {
      name: '蓝宝石', color: '#5fa8d3', element: 'cold', pathBase: 64361,
      armor: { stat: 'hpPct', name: '最大生命%', isPct: true, values: [0.05, 0.08, 0.10, 0.12, 0.15, 0.18, 0.21] },
      accessory: { stat: 'coldDR', name: '冰霜减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    },
    topaz: {
      name: '黄玉', color: '#e6c34a', element: 'lightning', pathBase: 64368,
      armor: { stat: 'dex', name: '敏捷', isPct: false, values: [5, 10, 15, 20, 25, 30, 35] },
      accessory: { stat: 'lightningDR', name: '闪电减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    },
    emerald: {
      name: '绿宝石', color: '#7fa650', element: 'poison', pathBase: 64347,
      armor: { stat: 'thorns', name: '荆棘', isPct: false, values: [10, 20, 40, 80, 105, 130, 160] },
      accessory: { stat: 'poisonDR', name: '毒素减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    },
    amethyst: {
      name: '紫水晶', color: '#a97bd4', element: 'arcane', pathBase: 64333,
      armor: { stat: 'int', name: '智力', isPct: false, values: [5, 10, 15, 20, 25, 30, 35] },
      accessory: { stat: 'arcaneDR', name: '奥术减伤', isPct: true, values: [0.05, 0.07, 0.09, 0.11, 0.13, 0.15, 0.17] }
    }
  };

  /* 槽位类型判定：决定一颗宝石镶上去读哪套加成字段 */
  const GEM_SLOT_TYPE = {
    1: 'weapon', 2: 'armor', 3: 'armor', 4: 'armor', 5: 'armor', 6: 'armor',
    7: 'accessory', 8: 'accessory', 9: 'armor', 10: 'armor', 11: 'armor'
  };
  /* 孔位上限，与 affix.js SLOT_POOLS[k].sockets 一致（真源 ItemizationConfig） */
  const GEM_SLOT_CAP = {
    1: 3, 2: 1, 3: 2, 4: 2, 5: 0, 6: 0, 7: 1, 8: 1, 9: 0, 10: 0, 11: 0
  };
  const GEM_CONFIG = {
    minLevel: 30,          // MinLevelForSockets，镶嵌开放等级
    socketMaterialAmount: 100,
    socketGoldPerItemLevel: 400,
    note: '武器槽元素伤%直接进 1+元素%+全伤% 加算池；护甲槽主属性吃 1+主属性/100；饰品槽减伤仅生存向不进 DPS。'
  };
  /* app.js 的部位字符串键 → 引擎/真源数字槽位（对应 affix.js SLOT_POOLS 的 key） */
  const GEM_KEY_TO_SLOT = {
    weapon: 1, helm: 2, chest: 3, pants: 4, boots: 5, belt: 6,
    ring: 7, neck: 8, gloves: 9, shoulder: 10, back: 11
  };
  /* 便捷查询：取某家族某品级的中文名 */
  function gemName(fam, lv) {
    const f = GEM_FAMILIES[fam], g = GEM_GRADES[lv - 1];
    return f && g ? (g.prefix + f.name + g.shape) : '—';
  }

  /* ---------------------------------------------------------------- 战士 */
  const warrior = {
    key: 'warrior', name: '战士', en: 'Warrior', stat: 'str', statName: '力量',
    color: '#b7433a', crest: 'sword',
    tagline: '近战爆发 · 流血引擎',
    weapon: { name: '处刑巨斧', dps: 230, speed: 1.0 },
    basics: [
      { id: 'w_val', name: '英勇打击', ele: 'physical', pct: 107, perLevel: 3.0, mana: 8, vuln: { chance: 20, dur: 3 }, tags: ['single'], text: '单体重击，20% 概率施加易伤。' },
      { id: 'w_cleave', name: '横扫', ele: 'physical', pct: 97, perLevel: 3.0, mana: 6, tags: ['aoe'], text: '横扫前方所有敌人。1.1.11 基础值 70%，每级 +3%（基准 pct=97 为 10 级值，待游戏面板实测 97/100/75 定稿）。' },
      { id: 'w_blood', name: '血刃', ele: 'physical', pct: 72, perLevel: 2.5, mana: 7, dot: { pct: 250, dur: 5, ele: 'physical', canCrit: false, st: 'bleed', so: 'Bleeding 66326' }, tags: ['single', 'bleed'], text: '直伤 + 5 秒流血 250%（真源 Bleeding：0.5 倍武器伤害/秒 × 5 秒，不暴击）。' },
      { id: 'w_steady', name: '稳固打击', ele: 'physical', pct: 82, perLevel: 2.5, mana: 6, tags: ['single'], text: '叠加壁垒，偏防御。' }
    ],
    strongs: [
      { id: 'w_flame', name: '烈焰斩', ele: 'fire', pct: 340, perLevel: 10.0, mana: 35, tags: ['single'], text: '单体火焰爆发，战士最高单发。' },
      { id: 'w_half', name: '半月斩', ele: 'physical', pct: 213, perLevel: 7.0, mana: 55, tags: ['aoe', 'pierce'], text: '穿透所有敌人。' },
      { id: 'w_whirl', name: '旋风斩', ele: 'physical', pct: 145, perLevel: 5.0, mana: 85, channel: { dur: 3, interval: 0.4 }, tags: ['aoe', 'channel'], text: '持续旋转，每 0.4 秒一跳。' },
      { id: 'w_rend', name: '裂血连击', ele: 'physical', pct: 127, perLevel: 3.0, hits: 3, mana: 28, dot: { pct: 250, dur: 5, ele: 'physical', canCrit: false, st: 'bleed', so: 'Bleeding 66326' }, tags: ['aoe', 'bleed'], text: '三段斩击，每段附带流血（真源 WarriorHeavyAttack4 / Bleeding：0.5 倍/跳、TickRate 1、5 秒，不暴击）；旧称「撕裂猛击」。' }
    ],
    specials: [
      { id: 'w_shout', name: '狂暴怒吼', perLevel: 1, cd: 25, buff: { as: 35, dur: 4 }, tags: ['warcry'], text: '攻速 +35%，持续 4 秒。' },
      { id: 'w_shield', name: '狂怒护盾', perLevel: 1.5, cd: 28, tags: ['warcry', 'def'], text: '吸收 55% 最大生命的护盾，持续 9 秒。' },
      { id: 'w_hook', name: '夺命钩爪', ele: 'physical', pct: 88, perLevel: 1.5, cd: 10, vuln: { chance: 100, dur: 4 }, tags: ['aoe'], text: '拉怪并施加易伤。' },
      { id: 'w_earth', name: '裂地击', ele: 'physical', pct: 408, perLevel: 12.0, cd: 16, tags: ['aoe', 'stun'], text: '高伤 AOE 并眩晕。' },
      { id: 'w_thorn', name: '铁荆棘', perLevel: 10, cd: 25, thorns: { mult: 1.0, dur: 8, interval: 1 }, tags: ['aoe'], text: '8 秒内每秒对周围造成 100% 荆棘值的物理伤害。' },
      { id: 'w_molten', name: '熔火之力', perLevel: 3, cd: 10, buff: { strong: 55, costRed: 50, manaRestore: 50, dur: 11 }, tags: ['warcry'], text: '回复 50% 法力，11 秒内强力攻击 +55% 且耗蓝 -50%。' }
    ],
  };

  /* ---------------------------------------------------------------- 法师 */
  const sorcerer = {
    key: 'sorcerer', name: '法师', en: 'Sorcerer', stat: 'int', statName: '智力',
    color: '#4f7fc4', crest: 'staff',
    tagline: '远程元素 · 闪电风暴',
    weapon: { name: '琥珀骷髅杖', dps: 230, speed: 1.0 },
    basics: [
      { id: 's_fireball', name: '火球', ele: 'fire', pct: 102, perLevel: 3.0, mana: 9, tags: ['aoe'], text: '小范围爆炸。' },
      { id: 's_ice', name: '冰碎片', ele: 'cold', pct: 170, perLevel: 5.0, mana: 9, tags: ['single'], text: '单发最高基础倍率。' },
      { id: 's_electro', name: '电击', ele: 'lightning', pct: 92, perLevel: 2.5, mana: 9, tags: ['aoe'], text: '扇形命中前方全部敌人。' },
      { id: 's_flamelight', name: '烈焰雷电', ele: 'lightning', pct: 87.5, perLevel: 2.5, mana: 9, tags: ['single'],
        parts: [{ ele: 'lightning', pct: 87.5, perLevel: 2.5 }, { ele: 'fire', pct: 78, perLevel: 2.0 }],
        text: '一次施放两个独立伤害实例：闪电 87.5% + 火焰 78%（各吃自己的元素乘区、各自暴击/浮动/截断/跳字）。真源 SorcererBasicAttack4 挂两个 DamageEffect（0.65+0.025/级 雷、0.60+0.02/级 火）。' }
    ],
    strongs: [
      { id: 's_breath', name: '烈焰吐息', ele: 'fire', pct: 234, perLevel: 6.0, mana: 65, cd: 1.5, dot: { pct: 240, dur: 4, ele: 'fire', canCrit: false, st: 'burn', so: 'Burn 66328' }, tags: ['aoe'], text: '直线火焰并点燃（真源 Burn：0.3 倍/跳、TickRate 0.5、4 秒共 8 跳 = 240%，不暴击）。' },
      { id: 's_icemeteor', name: '冰陨石', ele: 'cold', pct: 83, perLevel: 2.0, mana: 80, cd: 4, channel: { dur: 3, interval: 0.5 }, tags: ['aoe', 'field'], text: '留下 3 秒冰霜领域，每 0.5 秒一跳。' },
      { id: 's_storm', name: '闪电风暴', ele: 'lightning', pct: 217.5, perLevel: 7.5, hits: 3, spread: true, mana: 50, tags: ['aoe'], text: '随机打击 3 个敌人。3 下随机分布：对单集中 3 下，对多分散到不同目标，总伤害不随目标数放大（用户 2026-11-30 实测裁定）。' },
      { id: 's_frostbeam', name: '冰霜光束', ele: 'cold', pct: 78, perLevel: 2.0, mana: 45, cd: 3.3, channel: { dur: 3, interval: 0.5 }, tags: ['aoe', 'channel'], text: '引导 3 秒，每 0.5 秒一跳。' }
    ],
    specials: [
      { id: 's_nova', name: '冰霜新星', ele: 'cold', pct: 39, perLevel: 1.0, cd: 22, tags: ['aoe', 'freeze'], text: '冻结周围敌人。' },
      { id: 's_elemental', name: '火焰元素', perLevel: 3, cd: 30, summon: { pct: 110, dur: 15, interval: 1 }, tags: ['summon'], text: '召唤火元素持续攻击（新版 SO：SpawnTransientCharacterEffect.Lifetime=15 秒，每秒 1 跳）。' },
      { id: 's_iceblock', name: '寒冰屏障', perLevel: 10, cd: 30, tags: ['def'], text: '5 秒无敌但无法行动。' },
      { id: 's_meteor', name: '火陨石', ele: 'fire', pct: 535, perLevel: 15.0, cd: 24, dot: { pct: 240, dur: 4, ele: 'fire', canCrit: false, st: 'burn', so: 'Burn 66328' }, tags: ['aoe', 'burn'], text: '大范围爆发并点燃（真源 Burn：240% 火伤、4 秒、不暴击）。' },
  { id: 's_aura', name: '烈焰光环', perLevel: 10, cd: 21, buff: { cc: 10, cdBase: 50, cdPerLevel: 10, dur: 5 }, tags: ['buff'], text: '5 秒内暴击率 +10%、暴伤 +50%+10%×(等级−1)（10 级 +140%）；真源 truth/flame-aura.json。' },
      { id: 's_cloud', name: '雷云', ele: 'lightning', pct: 68, perLevel: 2.0, hits: 8, cd: 24, tags: ['aoe', 'field'], text: '4 秒内 8 道闪电。' }
    ],
  };

  /* ---------------------------------------------------------------- 猎人 */
  const hunter = {
    key: 'hunter', name: '猎人', en: 'Hunter', stat: 'dex', statName: '敏捷',
    color: '#5f8f5a', crest: 'bow',
    tagline: '远程物理 · 速射与陷阱',
    weapon: { name: '黑鸦反曲弓', dps: 230, speed: 1.0 },
    basics: [
      { id: 'h_poison', name: '毒箭', ele: 'poison', pct: 132, perLevel: 3.5, mana: 8, dot: { pct: 300, dur: 6, ele: 'poison', canCrit: false, stacks: 1, st: 'poison', so: 'HunterPoison 66367' }, tags: ['single', 'poison'], text: '每 2 秒 100% 武器伤害，持续 6 秒（共 300%）。真源 HunterPoison：1.0 倍/跳、TickRate 2、持续 6 秒、不暴击；命中后 30% 几率挂上（10 级）。' },
      { id: 'h_bomb', name: '奥术炸弹', ele: 'arcane', pct: 88, perLevel: 2.0, mana: 10, tags: ['aoe'], text: '小范围爆炸。' },
      { id: 'h_knife', name: '飞刀连击', ele: 'physical', pct: 117, perLevel: 3.0, hits: 3, mana: 7, tags: ['aoe'], text: '同时打 3 个目标，单体时集中。' },
      { id: 'h_twin', name: '二连矢', ele: 'physical', pct: 88, perLevel: 2.0, hits: 2, mana: 9, tags: ['single'], text: '单体时两箭都命中同一目标。' }
    ],
    strongs: [
      { id: 'h_steady', name: '稳固射击', ele: 'physical', pct: 322, perLevel: 8.0, mana: 55, cd: 0.8, tags: ['pierce'], text: '穿透直线。' },
      { id: 'h_multi', name: '多重射击', ele: 'arcane', pct: 258, perLevel: 6.5, mana: 65, cd: 0.6, tags: ['aoe'], text: '宽锥形 AOE。' },
      { id: 'h_rapid', name: '急速射击', ele: 'physical', pct: 59, perLevel: 1.6, mana: 70, cd: 2.5, channel: { dur: 2, interval: 0.25 }, tags: ['channel'], text: '引导 2 秒，每 0.25 秒一箭。' },
      { id: 'h_venom', name: '剧毒弹', ele: 'poison', pct: 205, perLevel: 5.0, mana: 80, cd: 0.8, dot: { pct: 300, dur: 6, ele: 'poison', canCrit: false, stacks: 2, st: 'poison', so: 'HunterPoison 66367' }, tags: ['aoe', 'poison'], text: '范围爆发并叠 2 层中毒（真源 Stacks=2：2 × 300% = 600%）。10 级命中必挂。' }
    ],
    specials: [
      { id: 'h_trap', name: '毒陷阱', ele: 'poison', pct: 340, perLevel: 10.0, cd: 30, tags: ['aoe', 'trap'], dot: { pct: 300, dur: 6, ele: 'poison', canCrit: false, stacks: 3, st: 'poison', so: 'HunterPoison 66367' }, text: '3 层中毒（真源 Stacks=3）：每层 2 秒 100%、持续 6 秒，合计 3 × 300% = 900%。命中必挂。' },
      { id: 'h_shock', name: '冲击波', ele: 'physical', pct: 127, perLevel: 3.0, cd: 20, tags: ['aoe'] },
      { id: 'h_flare', name: '照明弹', perLevel: 0, cd: 25, vuln: { chance: 100, dur: 3 }, tags: ['aoe'], text: '施加易伤与眩晕 3 秒。' },
      { id: 'h_arrowstorm', name: '奥术箭雨', ele: 'arcane', pct: 205, perLevel: 5.0, hits: 6, cd: 24, tags: ['aoe', 'field'] },
      { id: 'h_phantom', name: '幻影形态', perLevel: 0, cd: 24, buff: { as: 50, dur: 6 }, tags: ['buff'] },
      { id: 'h_arctrap', name: '奥术陷阱', ele: 'arcane', pct: 535, perLevel: 15.0, cd: 30, tags: ['aoe', 'trap'] }
    ],
  };

  /* ---------------------------------------------------------------- 武僧 */
  const monk = {
    key: 'monk', name: '武僧', en: 'Monk', stat: 'dex', statName: '敏捷',
    color: '#c9a227', crest: 'fist',
    tagline: '近战连击 · 圣光闪电',
    weapon: { name: '缠皮长棍', dps: 230, speed: 1.0 },
    basics: [
      { id: 'm_three', name: '三重击', ele: 'physical', pct: 122.5, perLevel: 2.5, mana: 9, tags: ['single'],
        cycle: { every: 3, mode: 'replace', parts: [{ ele: 'physical', pct: 380, perLevel: 20 }] },
        text: '普通 122.5%，每第 3 次施放**替换**为强化终结技 380%（MonkBasicAttack1：100+2.5/级；强化段 200+20/级，EveryNthCastEffect CastInterval=3、ReplacesOtherEffects=true）。' },
      { id: 'm_fist', name: '怒拳', ele: 'physical', pct: 107, perLevel: 3.0, mana: 5, selfBuff: { as: 5, max: 20, dur: 4 }, tags: ['single'], text: '每层 +5% 攻速，最多 20 层。' },
      { id: 'm_seismic', name: '震地击', ele: 'physical', pct: 107.5, perLevel: 2.5, mana: 7, tags: ['aoe'],
        cycle: { every: 3, mode: 'replace', parts: [{ ele: 'physical', pct: 174, perLevel: 6 }], splash: [{ ele: 'physical', pct: 174, perLevel: 6 }] },
        text: '普通 107.5%；每第 3 次替换为冲击波 174%，对主目标及其附近敌人都是 174%（MonkBasicAttack3：85+2.5/级；强化段 120+6/级，粒子 OnHitEffects）。' },
      { id: 'm_chi', name: '气弹', ele: 'physical', pct: 117, perLevel: 3.0, mana: 7, tags: ['single'],
        cycle: { every: 3, mode: 'replace', parts: [{ ele: 'physical', pct: 117, perLevel: 3 }] },
        text: '每发都是 117%（MonkBasicAttack4：90+3/级）；每第 3 发**不翻倍**，只额外恢复 5%+0.2%/级最大生命（HealEffect）。' }
    ],
    strongs: [
      { id: 'm_judgment', name: '圣裁之击', ele: 'lightning', pct: 508, perLevel: 12.0, splash: { ele: 'lightning', pct: 136, perLevel: 4 }, mana: 45, tags: ['single'], text: '主目标 508%，周围敌人另吃 136%（MonkHeavyAttack1：400+12/级；粒子段 100+4/级）。周围伤害只打周围、主目标不吃。' },
      { id: 'm_lunge', name: '穿刺突进', ele: 'physical', pct: 234, perLevel: 6.0, mana: 32, tags: ['aoe'], text: '直线穿透。' },
      { id: 'm_staff', name: '旋风棍式', ele: 'physical', pct: 92.5, perLevel: 2.5, hits: 2, mana: 75, cd: 1, tags: ['aoe'], text: '两道龙卷，各 95%。' },
      { id: 'm_palms', name: '双金掌', ele: 'physical', pct: 223, perLevel: 7.0, mana: 40, cd: 1, tags: ['aoe'], text: '双掌穿透并击退。' }
    ],
    specials: [
      { id: 'm_orbs', name: '神圣法球', ele: 'lightning', pct: 100, perLevel: 1.5, hits: 4, cd: 18, tags: ['aoe'], text: '环绕 6 秒，多次命中。' },
      { id: 'm_stream', name: '灵流', perLevel: 1, cd: 16, tags: ['def'], text: '每秒回复 21% 最大生命，持续 4 秒。' },
      { id: 'm_charge', name: '冲锋', ele: 'physical', pct: 252, perLevel: 8.0, cd: 12, tags: ['aoe', 'stun'] },
      { id: 'm_twin', name: '灵魂双子', perLevel: 20, cd: 28, buff: { mirror: 1, dur: 10 }, tags: ['summon'], text: '10 秒内复制你的基础与强力攻击。' },
      { id: 'm_wind', name: '踏风', perLevel: 0, cd: 16, buff: { dodge: 30, dur: 5 }, tags: ['def'] },
      { id: 'm_thunder', name: '神圣雷霆', ele: 'lightning', pct: 370, perLevel: 10.0, cd: 18, tags: ['aoe'] }
    ],
  };

  /* ---------------------------------------------------------------- 天赋
     162 节点天赋树：唯一真源 truth/talents.json；本块是投影，勿手改。
     so = TalentData._name（身份，内存导入的 talentList 用它来对节点）；mods 键位见 engine.js applyTalent()。 */
  /* === GENERATED:talents-start — 由 tools/build-talents.mjs 从 truth/talents.json 生成，勿手改 === */
  warrior.talents = [
    { at: 0, items: [
      { id: 'str', so: 'WarriorTalent0', name: '力量', max: 10, text: '+5 力量/点', mods: { stat: { str: 5 } } },
      { id: 'vit', so: 'WarriorTalent1', name: '活力', max: 6, text: '+50 最大生命/点', mods: { def: 1 } },
      { id: 'armor', so: 'WarriorTalent2', name: '护甲', max: 5, text: '+40 护甲/魔抗', mods: { def: 1 } },
      { id: 'cc', so: 'WarriorTalent4', name: '暴击几率', max: 5, text: '+2% 暴击率/点', mods: { stat: { cc: 2 } } },
      { id: 'thorn', so: 'WarriorTalent6', name: '荆棘', max: 8, text: '+8 荆棘/点', mods: { def: 1 } }
    ] },
    { at: 5, items: [
      { id: 'cd', so: 'WarriorTalent5', name: '暴击伤害', max: 8, text: '+10% 暴伤/点', mods: { stat: { cd: 10 } } },
      { id: 'cleaving', so: 'WarriorTalent10', name: '劈砍狂怒', max: 6, text: '基础攻击命中 +6% 攻速/层，10 层（按 60% 平均覆盖）', mods: { stat: { as: 10 } } },
      { id: 'hold', so: 'WarriorTalent3', name: '迎击', max: 5, text: '3 名敌人近身时减伤', mods: { def: 1 } },
      { id: 'valvuln', so: 'WarriorTalent43', name: '强化英勇打击：易伤几率', max: 5, text: '英勇打击额外 +10% 易伤概率/点', mods: { flag: 'val_vuln' } },
      { id: 'thornboost', so: 'WarriorTalent13', name: '荆棘强化', max: 10, text: '+10% 荆棘/点', mods: { def: 1 } }
    ] },
    { at: 10, items: [
      { id: 'heavy', so: 'WarriorTalent12', name: '重击', max: 1, text: '强力攻击暴击施加 3 秒易伤', mods: { flag: 'heavy_blow' } },
      { id: 'vicious', so: 'WarriorTalent28', name: '凶狠荆棘', max: 1, text: '荆棘可暴击', mods: { def: 1 } },
      { id: 'focused', so: 'WarriorTalent46', name: '专注武技', max: 1, text: '基础攻击 +100%，但基础回蓝 -50%', mods: { dmg: { basic: 100 }, mana: { genPct: -50 } } }
    ] },
    { at: 15, items: [
      { id: 'defstance', so: 'WarriorTalent20', name: '防御姿态', max: 10, text: '+10% 护甲/点', mods: { def: 1 } },
      { id: 'ragechannel', so: 'WarriorTalent17', name: '怒火导引', max: 8, text: '开护盾回蓝', mods: { def: 1 } },
      { id: 'shoutplus', so: 'WarriorTalent33', name: '怒吼强化', max: 5, text: '怒吼攻速 +15%/点，持续 +0.5 秒/点', mods: { flag: 'shout_plus' } },
      { id: 'valmana', so: 'WarriorTalent26', name: '强化英勇打击：法力获取', max: 8, text: '+2 回蓝/点', mods: { mana: { genFlat: 2 } } },
      { id: 'strongmana', so: 'WarriorTalent14', name: '强化强力攻击：法力', max: 5, text: '-5% 强力耗蓝/点', mods: { mana: { costRed: 5 } } }
    ] },
    { at: 20, items: [
      { id: 'warcrycd', so: 'WarriorTalent16', name: '强化战吼：冷却', max: 6, text: '-5% 战吼冷却/点', mods: { stat: { cdr: 5 } } },
      { id: 'concuss', so: 'WarriorTalent23', name: '震荡打击', max: 5, text: '基础攻击 3%/点 眩晕', mods: { def: 1 } },
      { id: 'spread', so: 'WarriorTalent25', name: '蔓延烈焰', max: 10, text: '烈焰斩对周围溅射 20% 武器伤害/点（单体 Boss 无收益）', mods: { flag: 'spread_flame' } },
      { id: 'weakness', so: 'WarriorTalent9', name: '弱点掌握', max: 8, text: '对易伤目标 +10%/点', mods: { vs: { vulnerable: 10 } } },
      { id: 'crescent', so: 'WarriorTalent34', name: '弦月收割', max: 10, text: '半月斩 +10%/点', mods: { ability: { w_half: 10 } } }
    ] },
    { at: 30, items: [
      { id: 'charged', so: 'WarriorTalent37', name: '蓄势待发', max: 1, text: '10 层后全伤害 +80%（1.1.11 上调）', mods: { flag: 'charged_ready' } },
      { id: 'inspiration', so: 'WarriorTalent11', name: '战斗激励', max: 1, text: '战吼减少另一特殊技冷却 1 秒', mods: { flag: 'inspiration' } },
      { id: 'returning', so: 'WarriorTalent44', name: '怒火回流', max: 1, text: '每次直接命中回 1% 法力', mods: { flag: 'returning_fury' } }
    ] },
    { at: 40, items: [
      { id: 'press', so: 'WarriorTalent24', name: '乘胜追击', max: 8, text: '对眩晕目标 +20%/点', mods: { vs: { immobilized: 20 } } },
      { id: 'hemorrhage', so: 'WarriorTalent30', name: '溢血', max: 10, text: '流血伤害 +10%/点（1.1.11 重做）', mods: { dmg: { dot: 10 } } },
      { id: 'peak', so: 'WarriorTalent39', name: '巅峰状态', max: 5, text: '生命 >80% 时全伤害 +15%/点', mods: { vs: { healthy: 15 } } },
      { id: 'demoral', so: 'WarriorTalent8', name: '挫志怒吼', max: 6, text: '战吼降低敌人伤害', mods: { def: 1 } },
      { id: 'reapers', so: 'WarriorTalent61', name: '死神之刃', max: 10, text: '旋风斩速度 +10%/点', mods: { ability: { w_whirl: 10 } } }
    ] },
    { at: 50, items: [
      { id: 'rageinf', so: 'WarriorTalent15', name: '怒火注入', max: 10, text: '强力攻击 +15%/点，耗蓝 +10%/点', mods: { dmg: { strong: 15 }, mana: { costAdd: 10 } } },
      { id: 'deep', so: 'WarriorTalent42', name: '深化创伤', max: 6, text: '流血击杀处决', mods: { def: 1 } },
      { id: 'butcher', so: 'WarriorTalent45', name: '屠夫韵律', max: 3, text: '撕裂猛击 +1 段/点', mods: { flag: 'butcher' } },
      { id: 'secondwind', so: 'WarriorTalent22', name: '重整旗鼓', max: 5, text: '低血回复', mods: { def: 1 } },
      { id: 'ironblood', so: 'WarriorTalent60', name: '铁血', max: 10, text: '30% 最大生命计入荆棘', mods: { def: 1 } }
    ] },
    { at: 60, items: [
      { id: 'forge', so: 'WarriorTalent47', name: '内焰熔炉', max: 1, text: '每秒耗 1% 法力，换 +75% 强力伤害、-20% 耗蓝', mods: { flag: 'forge' } },
      { id: 'bloodlust', so: 'WarriorTalent48', name: '嗜血', max: 1, text: '流血死亡叠层，每层 +50% 伤害，10 层（仅流血流派计入 2 层）', mods: { flag: 'bloodlust' } },
      { id: 'ironward', so: 'WarriorTalent38', name: '铁壁护盾', max: 1, text: '基础攻击获得 5% 最大生命护盾', mods: { def: 1 } },
      { id: 'counter', so: 'WarriorTalent49', name: '反攻风暴', max: 1, text: '每受击 5 次反击一次 250% 物理伤害（结构型：受击计数触发，不是常驻增伤）', mods: { flag: 'counter' } }
    ] }
  ];
  sorcerer.talents = [
    { at: 0, items: [
      { id: 'int', so: 'SorcererTalent0', name: '奥术洞察', max: 10, text: '+5 智力/点', mods: { stat: { int: 5 } } },
      { id: 'searing', so: 'SorcererTalent4', name: '灼热之刃', max: 6, text: '基础攻击暴击率 +3%/点', mods: { flag: 'basic_cc_only' } },
      { id: 'frostarmor', so: 'SorcererTalent2', name: '冰霜护甲', max: 8, text: '护甲', mods: { def: 1 } },
      { id: 'reach', so: 'SorcererTalent3', name: '奥术延伸', max: 6, text: '基础攻击射程', mods: { def: 1 } },
      { id: 'manaflow', so: 'SorcererTalent1', name: '法力涌流', max: 8, text: '+4 最大法力/点', mods: { stat: { manaMax: 4 } } }
    ] },
    { at: 5, items: [
      { id: 'flameward', so: 'SorcererTalent21', name: '烈焰守护', max: 8, text: '火焰伤害 +5%/点', mods: { dmg: { fire: 5 } } },
      { id: 'conduit', so: 'SorcererTalent18', name: '法力导流', max: 6, text: '基础攻击 +1 回蓝/点', mods: { mana: { genFlat: 1 } } },
      { id: 'frostmastery', so: 'SorcererTalent9', name: '寒霜精通', max: 10, text: '冰霜伤害 +7%/点', mods: { dmg: { cold: 7 } } },
      { id: 'stormexec', so: 'SorcererTalent20', name: '风暴处决者', max: 10, text: '闪电 +4%/点，对精英 +3%/点', mods: { dmg: { lightning: 4 }, vs: { elite: 3 } } },
      { id: 'manaregen', so: 'SorcererTalent11', name: '法力恢复', max: 6, text: '+1 回蓝/点', mods: { mana: { regen: 1 } } }
    ] },
    { at: 10, items: [
      { id: 'momentum', so: 'SorcererTalent40', name: '奥术动能', max: 1, text: '放特殊技后基础攻击 +40%，5 秒', mods: { flag: 'arcane_momentum' } },
      { id: 'immolation', so: 'SorcererTalent8', name: '焚烧', max: 1, text: '火球 15% 点燃', mods: { flag: 'ignite_basic' } },
      { id: 'coldret', so: 'SorcererTalent6', name: '冰寒惩戒', max: 1, text: '护甲 +10%，近战者被冰缓', mods: { def: 1 } },
      { id: 'thunderstruck', so: 'SorcererTalent17', name: '雷霆震慑', max: 1, text: '闪电风暴 15% 短眩晕', mods: { flag: 'storm_stun' } }
    ] },
    { at: 15, items: [
      { id: 'breathcrit', so: 'SorcererTalent25', name: '强化烈焰吐息：暴击伤害', max: 6, text: '烈焰吐息暴伤 +20%/点', mods: { ability: { s_breath: 20 }, flag: 'ability_cd_only' } },
      { id: 'elemfury', so: 'SorcererTalent32', name: '元素狂怒', max: 6, text: '火元素攻速 +15%/点', mods: { flag: 'elemental_fury' } },
      { id: 'frostalac', so: 'SorcererTalent28', name: '寒霜迅捷', max: 6, text: '冰霜技能冷却 -4%/点', mods: { stat: { cdr: 4 } } },
      { id: 'deepchill', so: 'SorcererTalent16', name: '严寒', max: 8, text: '冰缓更强', mods: { def: 1 } },
      { id: 'elecshield', so: 'SorcererTalent19', name: '电能护盾', max: 8, text: '护甲 + 回蓝', mods: { def: 1 } }
    ] },
    { at: 20, items: [
      { id: 'reservoir', so: 'SorcererTalent39', name: '奥术储能', max: 8, text: '法力 5%/点 计入智力', mods: { flag: 'mana_to_int' } },
      { id: 'conflag', so: 'SorcererTalent10', name: '燎原之火', max: 8, text: '对燃烧 +12%/点', mods: { vs: { burning: 12 } } },
      { id: 'icemana', so: 'SorcererTalent24', name: '强化冰陨石：法力消耗', max: 8, text: '-4% 耗蓝/点', mods: { mana: { costRed: 4 } } },
      { id: 'iceshards', so: 'SorcererTalent22', name: '强化冰碎片：伤害', max: 8, text: '+10%/点', mods: { ability: { s_ice: 10 } } },
      { id: 'stormmastery', so: 'SorcererTalent42', name: '风暴精通', max: 8, text: '闪电暴伤 +12%/点', mods: { flag: 'lightning_cd_only' } }
    ] },
    { at: 30, items: [
      { id: 'ignite', so: 'SorcererTalent5', name: '点燃', max: 1, text: '暴击必定点燃', mods: { flag: 'crit_burn' } },
      { id: 'flashfreeze', so: 'SorcererTalent12', name: '速冻', max: 1, text: '冰缓 15% 概率冻结', mods: { flag: 'freeze' } },
      { id: 'static', so: 'SorcererTalent27', name: '静电充能', max: 1, text: '闪电技能必定叠静电', mods: { flag: 'static' } }
    ] },
    { at: 40, items: [
      { id: 'cataclysm', so: 'SorcererTalent34', name: '天灾', max: 8, text: '陨石 +15%/点，冷却 +2%/点', mods: { ability: { s_meteor: 15 } } },
      { id: 'frozenres', so: 'SorcererTalent31', name: '冰霜蓄能', max: 8, text: '冰霜新星回蓝', mods: { flag: 'nova_mana' } },
      { id: 'permafrost', so: 'SorcererTalent37', name: '永冻', max: 6, text: '冻结更久', mods: { def: 1 } },
      { id: 'frozenrenew', so: 'SorcererTalent33', name: '寒冰复苏', max: 5, text: '冰障回血', mods: { def: 1 } },
      { id: 'electromana', so: 'SorcererTalent23', name: '强化电击：法力获取', max: 6, text: '+2 回蓝/点', mods: { mana: { genFlat: 2 } } }
    ] },
    { at: 50, items: [
      { id: 'plasma', so: 'SorcererTalent29', name: '等离子传导', max: 8, text: '烈焰雷电对燃烧/静电目标 +6%/点', mods: { ability: { s_flamelight: 6 } } },
      { id: 'flameward2', so: 'SorcererTalent35', name: '烈焰守护 II', max: 8, text: '光环期间护甲魔抗', mods: { def: 1 } },
      { id: 'beamexp', so: 'SorcererTalent30', name: '冰霜光束扩展', max: 5, text: '射线范围', mods: { def: 1 } },
      { id: 'current', so: 'SorcererTalent41', name: '电流传导', max: 5, text: '静电传播', mods: { def: 1 } },
      { id: 'lingering', so: 'SorcererTalent36', name: '持久雷云', max: 8, text: '雷云持续 +10%/点', mods: { ability: { s_cloud: 10 } } }
    ] },
    { at: 60, items: [
      { id: 'exposure', so: 'SorcererTalent38', name: '奥术暴露', max: 1, text: '每 4 次强力攻击施易伤，对易伤 +150%', mods: { flag: 'arcane_exposure' } },
      { id: 'detonate', so: 'SorcererTalent15', name: '爆燃', max: 1, text: '技能命中灼烧目标时 35% 引发烈焰爆炸：半径 2.5、900% 武器伤害（火，可暴击）', mods: { flag: 'detonate' } },
      { id: 'shatter', so: 'SorcererTalent7', name: '碎冰', max: 1, text: '对冻结目标 +50% 暴击率、+250% 暴伤', mods: { flag: 'shatter' } },
      { id: 'stormconduit', so: 'SorcererTalent26', name: '风暴导体', max: 1, text: '电击/烈焰雷电 30% 概率追加一次闪电风暴（伤害取风暴自身倍率）', mods: { flag: 'storm_conduit' } }
    ] }
  ];
  hunter.talents = [
    { at: 0, items: [
      { id: 'dex', so: 'HunterTalent0', name: '敏捷', max: 10, text: '+5 敏捷/点', mods: { stat: { dex: 5 } } },
      { id: 'as', so: 'HunterTalent2', name: '攻击速度', max: 10, text: '+3% 攻速 +0.5 伤害/点', mods: { stat: { as: 3 }, flatDmg: 0.5 } },
      { id: 'longshot', so: 'HunterTalent3', name: '远射', max: 8, text: '对远处 +15%/点', mods: { vs: { distant: 15 } } },
      { id: 'dodge', so: 'HunterTalent1', name: '闪避几率', max: 8, text: '+1.5% 闪避/点', mods: { def: 1 } },
      { id: 'fleet', so: 'HunterTalent4', name: '疾行', max: 6, text: '移速', mods: { def: 1 } }
    ] },
    { at: 5, items: [
      { id: 'steadyaim', so: 'HunterTalent5', name: '稳固瞄准', max: 6, text: '射程', mods: { def: 1 } },
      { id: 'sharpshooter', so: 'HunterTalent6', name: '神射手', max: 6, text: '对远处 +3% 暴击率/点', mods: { vs: { distant: 3 } } },
      { id: 'arcane', so: 'HunterTalent13', name: '奥术知识', max: 10, text: '奥术 +5%/点', mods: { dmg: { arcane: 5 } } },
      { id: 'venomlore', so: 'HunterTalent7', name: '毒物学识', max: 8, text: '对中毒 +8%/点', mods: { vs: { poisoned: 8 } } },
      { id: 'deadlytoxin', so: 'HunterTalent11', name: '致命毒素', max: 8, text: '中毒伤害 +6%/点', mods: { dmg: { dot: 6 } } }
    ] },
    { at: 10, items: [
      { id: 'efficient', so: 'HunterTalent22', name: '高效强攻', max: 1, text: '强力攻击耗蓝 -25%', mods: { mana: { costRed: 25 } } },
      { id: 'rapidreset', so: 'HunterTalent21', name: '迅速重置', max: 1, text: '强力攻击减少陷阱冷却 2 秒', mods: { flag: 'rapid_reset' } },
      { id: 'cornered', so: 'HunterTalent40', name: '困兽反击', max: 1, text: '低血眩晕', mods: { def: 1 } }
    ] },
    { at: 15, items: [
      { id: 'brutality', so: 'HunterTalent35', name: '物理残暴', max: 8, text: '物理暴伤 +15%/点', mods: { flag: 'physical_cd_only' } },
      { id: 'bombsplash', so: 'HunterTalent27', name: '强化奥术炸弹', max: 6, text: '炸弹范围', mods: { def: 1 } },
      { id: 'concussive', so: 'HunterTalent16', name: '震荡冲击', max: 5, text: '击退', mods: { def: 1 } },
      { id: 'lethaltraps', so: 'HunterTalent24', name: '致命陷阱', max: 6, text: '陷阱伤害 +10%/点', mods: { ability: { h_trap: 10, h_arctrap: 10 } } },
      { id: 'secondwind', so: 'HunterTalent23', name: '喘息之机', max: 8, text: '脱战回蓝', mods: { mana: { regen: 3 } } }
    ] },
    { at: 20, items: [
      { id: 'impsteady', so: 'HunterTalent33', name: '强化稳固射击', max: 8, text: '每穿透 +3%/点', mods: { ability: { h_steady: 3 } } },
      { id: 'forceful', so: 'HunterTalent10', name: '强力齐射', max: 6, text: '多重击退', mods: { def: 1 } },
      { id: 'imppoison', so: 'HunterTalent26', name: '强化毒箭', max: 6, text: '毒射 +5% 施加概率/点', mods: { flag: 'poison_chance' } },
      { id: 'quicktraps', so: 'HunterTalent12', name: '快速陷阱', max: 6, text: '陷阱冷却 -5%/点', mods: { stat: { cdr: 5 } } },
      { id: 'survival', so: 'HunterTalent9', name: '求生本能', max: 8, text: '闪避', mods: { def: 1 } }
    ] },
    { at: 30, items: [
      { id: 'doubletap', so: 'HunterTalent18', name: '双重射击', max: 1, text: '基础攻击命中后 35% 概率立刻再打一次（同倍率、独立掷骰与暴击）', mods: { flag: 'double_tap' } },
      { id: 'arcancharge', so: 'HunterTalent43', name: '奥术充能', max: 1, text: '奥术伤害每层 +8%，50 层', mods: { flag: 'arcane_charge' } },
      { id: 'leech', so: 'HunterTalent36', name: '毒液汲取', max: 1, text: '中毒触发击中回复', mods: { def: 1 } }
    ] },
    { at: 40, items: [
      { id: 'sustained', so: 'HunterTalent37', name: '持续火力', max: 8, text: '急速射击持续 +6%/点', mods: { ability: { h_rapid: 6 } } },
      { id: 'deadlyknife', so: 'HunterTalent30', name: '致命飞刀连击', max: 6, text: '飞刀 +4% 暴击率/点', mods: { ability: { h_knife: 4 } } },
      { id: 'hardened', so: 'HunterTalent8', name: '硬化兽皮', max: 8, text: '暴伤减免', mods: { def: 1 } },
      { id: 'rapidflare', so: 'HunterTalent42', name: '急速照明弹', max: 5, text: '照明弹冷却 -6%/点', mods: { stat: { cdr: 6 } } },
      { id: 'marked', so: 'HunterTalent28', name: '死亡标记', max: 6, text: '易伤延长', mods: { def: 1 } }
    ] },
    { at: 50, items: [
      { id: 'knifestorm', so: 'HunterTalent31', name: '飞刀风暴', max: 3, text: '飞刀 +1 目标/点', mods: { flag: 'knife_storm' } },
      { id: 'imptwin', so: 'HunterTalent32', name: '强化二连矢', max: 6, text: '二连矢 +5% 伤害/点并弹射', mods: { ability: { h_twin: 5 } } },
      { id: 'deadlytraps', so: 'HunterTalent29', name: '致命陷阱 II', max: 8, text: '陷阱 +4% 暴击/点', mods: { ability: { h_trap: 4, h_arctrap: 4 } } },
      { id: 'dazzling', so: 'HunterTalent41', name: '炫光回能', max: 8, text: '照明弹回蓝 10/点', mods: { flag: 'dazzling' } },
      { id: 'phantom', so: 'HunterTalent34', name: '强化幻影形态', max: 8, text: '幻影形态 +8%/点', mods: { flag: 'phantom_plus' } }
    ] },
    { at: 60, items: [
      { id: 'lone', so: 'HunterTalent20', name: '独行猎手', max: 1, text: '周围 ≤1 敌人时 +80% 攻速、+120% 全伤、+150% 强力', mods: { flag: 'lone_hunter' } },
      { id: 'corrosion', so: 'HunterTalent39', name: '奥术侵蚀', max: 1, text: '箭雨叠腐蚀，炸弹引爆 400/700%', mods: { flag: 'corrosion' } },
      { id: 'injection', so: 'HunterTalent38', name: '暴击注毒', max: 1, text: '毒暴击额外 3 层', mods: { flag: 'injection' } },
      { id: 'exposing', so: 'HunterTalent17', name: '破绽陷阱', max: 1, text: '陷阱施加易伤，陷阱暴伤 +300%', mods: { flag: 'exposing_traps' } }
    ] }
  ];
  monk.talents = [
    { at: 0, items: [
      { id: 'dodge', so: 'MonkTalent1', name: '闪避几率', max: 8, text: '+1.5% 闪避/点', mods: { def: 1 } },
      { id: 'vit', so: 'MonkTalent3', name: '活力', max: 8, text: '+75 生命/点', mods: { def: 1 } },
      { id: 'dex', so: 'MonkTalent0', name: '敏捷', max: 10, text: '+5 敏捷/点', mods: { stat: { dex: 5 } } },
      { id: 'phys', so: 'MonkTalent6', name: '物理伤害', max: 10, text: '+8% 物理/点', mods: { dmg: { physical: 8 } } },
      { id: 'mana', so: 'MonkTalent4', name: '最大法力值', max: 5, text: '+6 法力/点', mods: { stat: { manaMax: 6 } } }
    ] },
    { at: 5, items: [
      { id: 'move', so: 'MonkTalent2', name: '移动速度', max: 5, text: '移速', mods: { def: 1 } },
      { id: 'healing', so: 'MonkTalent7', name: '治疗与魔法抗性', max: 8, text: '治疗/魔抗', mods: { def: 1 } },
      { id: 'as', so: 'MonkTalent5', name: '攻击速度', max: 6, text: '+4% 攻速/点', mods: { stat: { as: 4 } } },
      { id: 'manakill', so: 'MonkTalent8', name: '击杀恢复法力', max: 5, text: '+2 击杀回蓝/点', mods: { flag: 'mana_on_kill' } },
      { id: 'lightning', so: 'MonkTalent11', name: '闪电伤害', max: 10, text: '+8% 闪电/点', mods: { dmg: { lightning: 8 } } }
    ] },
    { at: 10, items: [
      { id: 'mirror', so: 'MonkTalent43', name: '镜影步', max: 1, text: '闪避后 +60% 物理 4 秒', mods: { flag: 'mirror_steps' } },
      { id: 'chain', so: 'MonkTalent12', name: '连环劲', max: 1, text: '每第 3 次基础攻击那一发 +100%（乘区，不是每次都加）', mods: { flag: 'chain_force' } },
      { id: 'exposing', so: 'MonkTalent47', name: '破绽连击', max: 1, text: '技能施加破绽，5 层变易伤', mods: { flag: 'exposed_strikes' } },
      { id: 'illum', so: 'MonkTalent16', name: '启明', max: 1, text: '闪电暴击 30% 触发击杀回蓝', mods: { flag: 'illumination' } }
    ] },
    { at: 15, items: [
      { id: 'zephyr', so: 'MonkTalent21', name: '微风之流', max: 5, text: '闪避回蓝', mods: { def: 1 } },
      { id: 'vigor', so: 'MonkTalent32', name: '强劲', max: 8, text: '物理暴击率 +2.5%/点', mods: { flag: 'physical_cc_only' } },
      { id: 'thunderclap', so: 'MonkTalent17', name: '雷鸣', max: 5, text: '裁决眩晕', mods: { def: 1 } },
      { id: 'fundamentals', so: 'MonkTalent26', name: '基本功', max: 10, text: '基础攻击 +10%/点', mods: { dmg: { basic: 10 } } },
      { id: 'lightcc', so: 'MonkTalent10', name: '强化闪电技能：暴击几率', max: 8, text: '闪电暴击 +2.5%/点', mods: { flag: 'lightning_cc_only' } }
    ] },
    { at: 20, items: [
      { id: 'shelter', so: 'MonkTalent23', name: '护持之息', max: 5, text: '灵流减伤', mods: { def: 1 } },
      { id: 'precise', so: 'MonkTalent20', name: '精准打击', max: 8, text: '基础攻击暴伤 +20%/点', mods: { flag: 'basic_cd_only' } },
      { id: 'heavy', so: 'MonkTalent29', name: '沉重之手', max: 8, text: '强力攻击暴伤 +20%/点', mods: { flag: 'strong_cd_only' } },
      { id: 'lunge', so: 'MonkTalent25', name: '强化穿刺突进：伤害', max: 8, text: '+20%/点', mods: { ability: { m_lunge: 20 } } },
      { id: 'orbspeed', so: 'MonkTalent33', name: '强化神圣法球：速度', max: 10, text: '转速 +20%/点', mods: { ability: { m_orbs: 20 } } }
    ] },
    { at: 30, items: [
      { id: 'gathered', so: 'MonkTalent28', name: '贯劲', max: 1, text: '每 2 次特殊技蓄 1 层，强力 +80%', mods: { flag: 'gathered_force' } },
      { id: 'aftershock', so: 'MonkTalent39', name: '余震', max: 1, text: '每 3 次基础攻击 80% 眩晕', mods: { flag: 'aftershock' } },
      { id: 'chiward', so: 'MonkTalent45', name: '护体真气', max: 1, text: '每 3 秒护盾 = 500% 法力', mods: { def: 1 } }
    ] },
    { at: 40, items: [
      { id: 'slipstream', so: 'MonkTalent30', name: '疾风尾流', max: 6, text: '冲锋 +5% 闪避/点', mods: { def: 1 } },
      { id: 'twin', so: 'MonkTalent31', name: '强化灵体分身：持续时间', max: 6, text: '双子 +5% 持续/点', mods: { ability: { m_twin: 5 } } },
      { id: 'sharedchi', so: 'MonkTalent13', name: '气脉相同', max: 8, text: '切换真气技能回蓝', mods: { flag: 'shared_chi' } },
      { id: 'sweeping', so: 'MonkTalent9', name: '横扫修行', max: 10, text: 'AOE 伤害 +10%/点', mods: { dmg: { special: 0 }, flag: 'aoe_dmg' } },
      { id: 'chargedorb', so: 'MonkTalent41', name: '蓄电法球', max: 8, text: '法球叠静电', mods: { flag: 'charged_orb' } }
    ] },
    { at: 50, items: [
      { id: 'chibolt', so: 'MonkTalent37', name: '强化气弹：治疗', max: 6, text: '治疗', mods: { def: 1 } },
      { id: 'palms', so: 'MonkTalent34', name: '强化双金掌：伤害与法力消耗', max: 8, text: '双金掌 +10% 伤害/点，-5% 耗蓝/点', mods: { ability: { m_palms: 10 }, mana: { costRed: 5 } } },
      { id: 'cyclone', so: 'MonkTalent18', name: '旋风震退', max: 5, text: '击退', mods: { def: 1 } },
      { id: 'thunder', so: 'MonkTalent38', name: '强化神圣雷霆：伤害', max: 5, text: '神圣雷霆 +40%/点', mods: { ability: { m_thunder: 40 } } },
      { id: 'exploit', so: 'MonkTalent22', name: '乘隙而击', max: 10, text: '对眩晕 +15%/点', mods: { vs: { immobilized: 15 } } }
    ] },
    { at: 60, items: [
      { id: 'thundering', so: 'MonkTalent42', name: '雷霆降临', max: 1, text: '暴击时 50% 消耗 1 层静电，造成该次命中伤害 ×3 的闪电伤害（不可暴击）', mods: { flag: 'thundering' } },
      { id: 'formless', so: 'MonkTalent36', name: '无相', max: 1, text: '暴伤 += 200% 闪避率', mods: { flag: 'formless' } },
      { id: 'iron', so: 'MonkTalent44', name: '铁血体魄', max: 1, text: '免死一次', mods: { def: 1 } },
      { id: 'expenditure', so: 'MonkTalent46', name: '倾气', max: 1, text: '强力攻击耗尽法力，每点 +1% 伤害', mods: { flag: 'chi_expenditure' } }
    ] }
  ];
  /* === GENERATED:talents-end === */

  const CLASSES = { warrior, sorcerer, hunter, monk };

  /* ================================================================ 机制层
     这里放"规则本身"，而不是某个职业的数值。改版本时若官方改了乘区口径，
     只改这一块，引擎与 UI 会一起跟着变。
      source 字段记录每条规则的依据，UI 会原样显示，避免把推测当结论。
     ================================================================= */

  /* 机制标量由 truth/mechanics.json 投影生成（单一可编辑真源）。
     本块是生成物，手改无效——重跑 node tools/build-mechanics.mjs 覆盖。
     语义字段（note/source/zh/aliases/field/factor/zones）不在此块，仍随 MECHANICS 手写。 */
  /* === GENERATED:mechanics-start — 由 tools/build-mechanics.mjs 从 truth/mechanics.json 生成，勿手改 === */
  const MV = {
    caps: { cc: 85, cdr: 80, dr: 90, costRed: 85, dodge: 85 },
    status: {
      vulnerable: { taken: 30, dur: 3 },
      electrostatic: { perStack: 10, max: 10, dur: 4 },
      brittle: { perStackCD: 5, max: 100 }
    },
    playerLevel: 70,
    rotation: { gcdBase: 0.75, basicInterval: '1/aps' },
    spread: { min: 0.9, max: 1.1 },
    paragonStats: [
      { stat: 0, per: 1, max: 0 },
      { stat: 1, per: 1, max: 0 },
      { stat: 2, per: 1, max: 0 },
      { stat: 4, per: 0.001, max: 50 },
      { stat: 5, per: 0.02, max: 50 },
      { stat: 6, per: 0.004, max: 50 },
      { stat: 11, per: 5, max: 25 },
      { stat: 13, per: 0.002, max: 50 },
      { stat: 14, per: 2, max: 50 },
      { stat: 17, per: 0.05, max: 0 },
      { stat: 36, per: 4, max: 50 },
      { stat: 42, per: 0.005, max: 50 },
      { stat: 44, per: 0.01, max: 50 },
      { stat: 57, per: 0.005, max: 50 },
      { stat: 59, per: 0.01, max: 50 }
    ]
  };
  /* === GENERATED:mechanics-end === */
  /* === GENERATED:rarity-start — 由 tools/build-rarity.mjs 从 truth/rarity.json 生成，勿手改 === */
  const RARITY = {
    aliases: {"ancient":"ancientLegendary"},
    maxRoll: 1.15,
    minAffix: 4,
    maxSecondary: 1,
    equipment: {
      order: ["common","uncommon","rare","legendary","ancientLegendary","blackMist","divine","ancientDivine"],
      tiers: {
        common: {"order":1,"name":"普通","itemRarity":"Common","bonus":0.2,"main":1,"secondary":0,"roll":"normal","state":null,"fixed":false,"supported":true,"note":"1 主 + 0 副；基础系数 +20%"},
        uncommon: {"order":2,"name":"优秀","itemRarity":"Uncommon","bonus":0.4,"main":2,"secondary":0,"roll":"normal","state":null,"fixed":false,"supported":true,"note":"2 主 + 0 副；基础系数 +40%"},
        rare: {"order":3,"name":"稀有","itemRarity":"Rare","bonus":0.5,"main":3,"secondary":1,"roll":"normal","state":null,"fixed":false,"supported":true,"note":"3 主 + 1 副；基础系数 +50%"},
        legendary: {"order":4,"name":"传奇","itemRarity":"Legendary","bonus":0.6,"main":4,"secondary":1,"roll":"normal","state":null,"fixed":false,"supported":true,"note":"4 主 + 1 副；基础系数 +60%"},
        ancientLegendary: {"order":5,"name":"远古传奇","itemRarity":"Legendary","bonus":0.6,"main":4,"secondary":1,"roll":"max","state":"IsAncient","fixed":false,"supported":true,"note":"传奇基底 + IsAncient 实例旗标；词条满掷（1.15）；与黑雾互斥；披风不参与"},
        blackMist: {"order":6,"name":"黑雾","itemRarity":"Legendary","bonus":0.6,"main":4,"secondary":1,"roll":"max","state":"IsBlackMist","fixed":false,"supported":true,"revealSlots":5,"note":"传奇基底 + IsBlackMist；未揭示时只有固有词条，完全揭示后 4 主 + 1 副、满掷（1.15）；仆从装备为合并池 3 槽；与远古互斥；披风不参与"},
        divine: {"order":7,"name":"神圣","itemRarity":"Divine","bonus":0,"main":4,"secondary":1,"roll":"none","state":null,"fixed":true,"supported":true,"note":"固定词条表（dyo / FixedStats），不是 4+1 随机；实例物品等级 990"},
        ancientDivine: {"order":8,"name":"远古神圣","itemRarity":"Divine","bonus":0,"main":4,"secondary":1,"roll":"none","state":"AncientOf","fixed":true,"supported":true,"note":"独立 ItemData 资产（AncientOf 指向神圣基底，资产 Rarity=4、ExcludeFromRandomDrops=true）；固定词条走同族神圣表；获得时实例稀有度仍记 Divine"}
      }
    },
    minionGear: {
      order: ["rare","legendary","ancientLegendary","blackMist"],
      single: true,
      mainAffix: false,
      tiers: {
        rare: {"order":1,"name":"稀有","itemRarity":"Rare","bonus":0.5,"affixes":2,"roll":"normal","state":null,"support":true,"note":"合并池 2 条（无主副之分）"},
        legendary: {"order":2,"name":"传奇","itemRarity":"Legendary","bonus":0.6,"affixes":3,"roll":"normal","state":null,"support":true,"note":"合并池 3 条"},
        ancientLegendary: {"order":3,"name":"远古传奇","itemRarity":"Legendary","bonus":0.6,"affixes":3,"roll":"max","state":"IsAncient","support":true,"note":"传奇基底 + IsAncient；3 条满掷（1.15）"},
        blackMist: {"order":4,"name":"黑雾","itemRarity":"Legendary","bonus":0.6,"affixes":3,"roll":"max","state":"IsBlackMist","support":true,"revealSlots":3,"note":"传奇基底 + IsBlackMist；合并池 3 个揭示槽，完全揭示后 3 条满掷（1.15）；代码证据 3 槽，尚无实机样本"}
      }
    },
    runes: {
      order: ["set","grand","gold","blue"],
      tiers: {
        blue: {"rank":1,"label":"优秀","groupLabel":"优秀符文","type":"blue","runeRarity":1,"itemRarity":"Uncommon","suffix":"","note":"SO UncommonRune_*；实机标签「优秀 符文」"},
        gold: {"rank":2,"label":"稀有","groupLabel":"稀有符文","type":"gold","runeRarity":2,"itemRarity":"Rare","suffix":"","note":"SO RareRune_*；实机标签「稀有 符文」"},
        grand: {"rank":3,"label":"传奇","groupLabel":"传奇符文","type":"grand","runeRarity":3,"itemRarity":"Legendary","suffix":" (宏伟)","note":"SO LegendaryRune_*；物名后缀「 (宏伟)」是传奇符文的命名，不是独立档位；实机标签「传奇 符文」"},
        set: {"rank":4,"label":"符文套装","groupLabel":"符文套装","type":"set","runeRarity":5,"itemRarity":"RuneSet","suffix":"","note":"SO RuneSet 档；物名带罗马数字 I–VI；实机标签「符文套装 符文」"}
      }
    },
    itemRarity: {
      order: ["Common","Uncommon","Rare","Legendary","Divine","RuneSet"],
      values: {
        Common: {"code":0,"key":"common","label":"普通"},
        Uncommon: {"code":1,"key":"uncommon","label":"优秀"},
        Rare: {"code":2,"key":"rare","label":"稀有"},
        Legendary: {"code":3,"key":"legendary","label":"传奇"},
        Divine: {"code":4,"key":"divine","label":"神圣"},
        RuneSet: {"code":5,"key":"set","label":"符文套装"}
      }
    },
    rules: [
      {"id":"R1","text":"玩家装备按单件记录 12 槽（武器/头盔/肩甲/胸甲/手套/腰带/护腿/靴子/项链/戒指×2/披风），每件有独立稀有度；仆从装备为第 13 槽、独立单槽。"},
      {"id":"R2","text":"普通/优秀/稀有/传奇/神圣由 ItemRarity 基础枚举决定；远古传奇=传奇基底+IsAncient；黑雾=传奇基底+IsBlackMist；远古神圣=独立 AncientOf 资产。"},
      {"id":"R3","text":"黑雾与远古互斥（ejj 先判黑雾，命中则 IsAncient=false；否则再判远古）；两者都仅对基础 Rarity=Legendary 且非披风的装备生效。"},
      {"id":"R4","text":"神圣/远古神圣不走随机词条生成，走固定词条表；实例物品等级 990。"},
      {"id":"R5","text":"仆从装备只到黑雾：稀有/传奇/远古传奇/黑雾；没有普通与优秀基底，也没有神圣。"},
      {"id":"R6","text":"符文四档为优秀/稀有/传奇/符文套装；「宏伟」是传奇符文物名后缀而非档位；不存在普通符文。"},
      {"id":"R7","text":"黑雾揭示槽数：非仆从 4 主 + 1 次 = 5 槽；仆从装备合并池 3 槽。UI 文案「7 条隐藏属性」与实现不符，以 5/3 槽为准（实机与代码一致）。"}
    ]
  };
  /* === GENERATED:rarity-end === */
  /* === GENERATED:itemization-start — 由 tools/build-itemization.mjs 从 truth/itemization.json 生成，勿手改 === */
  const ITEMIZATION = {
    "itemLevel": {
      "field": "ItemLevel",
      "displayName": "物品等级",
      "playerAlias": "装分",
      "normalDrop": {
        "step": 10,
        "mapMin": 1,
        "lowOffset": -1,
        "highOffset": 9,
        "formula": "Random.RangeInt(10*max(1,mapLevel-1), 10*mapLevel+9)",
        "note": "地图等级为入参；普通掉落不另加难度每级加成（dye 的 j<0 分支）。"
      },
      "blackMist": {
        "perPlayerLevel": 10,
        "playerLevelOffset": 15,
        "formula": "10*(playerLevel+15)",
        "playerLevelFrom": "truth/mechanics.json MV.playerLevel"
      },
      "divine": 990,
      "cubeAncient": 845,
      "tierPerMapLevel": {
        "normal": 0,
        "nightmare": 1,
        "inferno": 2,
        "note": "fk.dlo 的难度每级加成只在 includeMythicBonus 分支生效；普通掉落 dye(-1,false) 不叠加。"
      }
    },
    "roll": {
      "min": 0.85,
      "max": 1.15,
      "maxFrom": "truth/rarity.json equipment.maxRoll",
      "note": "普通/稀有/传奇与普通仆从装备每条基础数值、每一条词条各自独立 Random.Range(0.85,1.15)；远古传奇/黑雾固定取 1.15。"
    },
    "base": {
      "weapon": {
        "slots": [
          1
        ],
        "stats": {
          "speed": 21,
          "damage": 20
        },
        "speedMin": 0.8,
        "speedMax": 1.15,
        "speedDecimals": 2,
        "damagePerLevel": 0.2,
        "damageFlat": 5,
        "minDamage": 1,
        "formula": "speed = round(Random.Range(0.8,1.15)*100)/100; damage = max(1, round((1+bonus)*(ilvl*0.2+5)*roll/speed))"
      },
      "armor": {
        "slots": [
          2,
          3,
          4,
          5,
          9,
          10
        ],
        "stat": 8,
        "perLevel": 0.5,
        "min": 1,
        "formula": "armor = max(1, round((1+bonus)*(ilvl*0.5)*roll))"
      },
      "noBaseSlots": [
        6,
        7,
        8,
        11,
        12
      ],
      "note": "部位基础数值走与词条相同的稀有度系数 (1+bonus) 与掷骰；武器速度独立随机且不被满掷改变。"
    },
    "affix": {
      "formula": "(1+rarityBonus) * (ilvl*PerLevel[stat] + (stat==20 ? 5 : 0)) * roll; percent = round(v*1000)/1000 (min 0.001, display ×100); flat = max(1, round(v))",
      "perLevel": {
        "0": 0.05,
        "1": 0.05,
        "2": 0.05,
        "3": 0.03,
        "4": 0.00008,
        "5": 0.0006,
        "6": 0.00015,
        "7": 0.45,
        "8": 0.5,
        "9": 0.5,
        "11": 0.02,
        "12": 0.06,
        "13": 0.0001,
        "14": 0.05,
        "15": 0.0002,
        "16": 0.0002,
        "17": 0.0002,
        "20": 0.2,
        "22": 0.00005,
        "23": 0.0008,
        "24": 0.0008,
        "25": 0.0008,
        "26": 0.0008,
        "27": 0.0008,
        "28": 0.0008,
        "29": 0.001,
        "30": 0.001,
        "31": 0.001,
        "32": 0.001,
        "33": 0.0007,
        "34": 0.0007,
        "35": 0.01,
        "36": 0.02,
        "37": 0.0001,
        "39": 0.1,
        "40": 0.001,
        "41": 0.0002,
        "42": 0.0002,
        "43": 0.001,
        "44": 0.0002,
        "45": 0.001,
        "46": 0.001,
        "49": 0.0001,
        "51": 0.0001,
        "52": 0.0001,
        "53": 0.0001,
        "54": 0.0001,
        "55": 0.0001,
        "57": 0.0001,
        "58": 0.001,
        "60": 0.0002,
        "61": 0.0008,
        "62": 0.001,
        "63": 0.001,
        "65": 0.0004
      },
      "percentStats": [
        4,
        5,
        6,
        13,
        15,
        16,
        17,
        19,
        22,
        23,
        24,
        25,
        26,
        27,
        28,
        29,
        30,
        31,
        32,
        33,
        34,
        37,
        40,
        41,
        42,
        43,
        44,
        45,
        46,
        48,
        49,
        51,
        52,
        53,
        54,
        55,
        56,
        57,
        58,
        59,
        60,
        61,
        62,
        63,
        64,
        65
      ],
      "special": {
        "38": 1
      },
      "flatMin": 1,
      "percentMin": 0.001,
      "percentScale": 1000,
      "percentDisplayUnit": 100,
      "classExclude": {
        "0": 14,
        "1": 3,
        "2": 13,
        "23": 2,
        "24": 12,
        "25": 13,
        "26": 5,
        "27": 11,
        "28": 11,
        "45": 14,
        "46": 11,
        "58": 9,
        "62": 8,
        "63": 13
      },
      "classBits": {
        "barbarian": 1,
        "mage": 2,
        "hunter": 4,
        "monk": 8,
        "all": 15
      },
      "note": "PotionCharges(38) 固定 1.0；词条 20 的 +5 在稀有度乘区之内。职业过滤只作用于主池，副池不过滤。防具护甲槽会把 8 从主池移除（护甲已作基础数值）。"
    },
    "pools": {
      "slots": {
        "1": {
          "primary": [
            0,
            1,
            2,
            3,
            5,
            6,
            33,
            34,
            61,
            23,
            24,
            25,
            26,
            27,
            28,
            29,
            30,
            31,
            43,
            32,
            45,
            58,
            46,
            62,
            63,
            40
          ],
          "secondary": [
            11,
            12,
            35
          ]
        },
        "2": {
          "primary": [
            0,
            1,
            2,
            7,
            14,
            13,
            8,
            9,
            22,
            44,
            54,
            55
          ],
          "secondary": [
            36,
            16,
            15,
            17,
            41
          ]
        },
        "3": {
          "primary": [
            0,
            1,
            2,
            7,
            8,
            9,
            22,
            39,
            44,
            42,
            61,
            29,
            30,
            51,
            53
          ],
          "secondary": [
            36,
            11,
            15,
            16,
            41
          ]
        },
        "4": {
          "primary": [
            0,
            1,
            2,
            7,
            8,
            9,
            22,
            39,
            44,
            42,
            49,
            51
          ],
          "secondary": [
            36,
            11,
            15,
            16,
            41
          ]
        },
        "5": {
          "primary": [
            0,
            1,
            2,
            7,
            8,
            9,
            22,
            37,
            53,
            52,
            60
          ],
          "secondary": [
            17,
            57,
            11,
            16,
            15
          ]
        },
        "6": {
          "primary": [
            0,
            1,
            2,
            7,
            22,
            9,
            37,
            38,
            13,
            6,
            39
          ],
          "secondary": [
            17,
            36,
            35,
            41
          ]
        },
        "7": {
          "primary": [
            0,
            1,
            2,
            4,
            5,
            6,
            14,
            9,
            40,
            23,
            24,
            25,
            26,
            27,
            28,
            65
          ],
          "secondary": [
            11,
            12,
            41,
            16,
            15
          ]
        },
        "8": {
          "primary": [
            0,
            1,
            2,
            4,
            5,
            6,
            13,
            9,
            33,
            34,
            23,
            24,
            25,
            26,
            27,
            28,
            29,
            30,
            31,
            32,
            40,
            44,
            65,
            46
          ],
          "secondary": [
            57,
            11,
            16,
            41
          ]
        },
        "9": {
          "primary": [
            0,
            1,
            2,
            13,
            37,
            14,
            4,
            3,
            5,
            6,
            60,
            9
          ],
          "secondary": [
            15,
            16,
            17,
            35,
            41
          ]
        },
        "10": {
          "primary": [
            0,
            1,
            2,
            7,
            8,
            9,
            22,
            13,
            49,
            52,
            60,
            39
          ],
          "secondary": [
            36,
            57
          ]
        },
        "11": {
          "primary": [],
          "secondary": []
        },
        "12": {
          "primary": [
            0,
            1,
            2,
            3,
            5,
            6,
            33,
            34,
            61,
            23,
            24,
            25,
            26,
            27,
            28,
            29,
            30,
            31,
            43,
            32,
            45,
            58,
            46,
            62,
            63,
            40,
            7,
            14,
            13,
            8,
            9,
            22,
            44,
            54,
            55,
            39,
            42,
            51,
            53,
            49,
            37,
            52,
            60,
            38,
            4,
            65
          ],
          "secondary": [
            11,
            12,
            35,
            36,
            16,
            15,
            17,
            41,
            57
          ]
        }
      },
      "minionSlot": 12,
      "note": "来自 ItemizationConfig.SlotPools，slot 1–11 为玩家装备、12 为仆从装备（主副合并为一组）。"
    },
    "sockets": {
      "minLevelForSockets": 30,
      "levelDivisor": 10,
      "minSocketLevel": 1,
      "bySlot": {
        "1": 3,
        "2": 1,
        "3": 2,
        "4": 2,
        "5": 0,
        "6": 0,
        "7": 1,
        "8": 1,
        "9": 0,
        "10": 0,
        "11": 0,
        "12": 0
      },
      "fullRollTakesMax": true,
      "randomIncludesMax": true,
      "note": "ilvl>=300 时：远古传奇/黑雾直接取上限；其余 Random.RangeInt(0, maxSockets+1)（含上限）。ilvl<300 为 0 孔。"
    },
    "divine": {
      "fixed": [
        {
          "id": "DivineBow1",
          "name": "紫霄之弓",
          "slot": 1,
          "slotName": "武器",
          "pathId": 5507,
          "stats": {
            "5": 100,
            "6": 25,
            "11": 34,
            "15": 35,
            "20": 345,
            "21": 1.100000023841858,
            "32": 170,
            "58": 170
          }
        },
        {
          "id": "DivineBow2",
          "name": "祖母的弓",
          "slot": 1,
          "slotName": "武器",
          "pathId": 5508,
          "stats": {
            "3": 50,
            "7": 850,
            "11": 34,
            "20": 430,
            "21": 0.800000011920929,
            "29": 170,
            "34": 120,
            "35": 17
          }
        },
        {
          "id": "DivineMace1",
          "name": "祖母之锤",
          "slot": 1,
          "slotName": "武器",
          "pathId": 5509,
          "stats": {
            "3": 50,
            "7": 850,
            "11": 34,
            "20": 430,
            "21": 0.800000011920929,
            "29": 170,
            "34": 120,
            "35": 17
          }
        },
        {
          "id": "DivineMace2",
          "name": "魔翼之锤",
          "slot": 1,
          "slotName": "武器",
          "pathId": 5510,
          "stats": {
            "3": 50,
            "7": 850,
            "11": 34,
            "20": 430,
            "21": 0.800000011920929,
            "32": 170,
            "34": 120,
            "35": 17
          }
        },
        {
          "id": "DivineSword1",
          "name": "裂魂之刃",
          "slot": 1,
          "slotName": "武器",
          "pathId": 5511,
          "stats": {
            "11": 34,
            "12": 100,
            "20": 360,
            "21": 1.100000023841858,
            "31": 170,
            "33": 120,
            "42": 35,
            "64": 10
          }
        },
        {
          "id": "DivineHelm1",
          "name": "荣耀角斗士头盔",
          "slot": 2,
          "slotName": "头盔",
          "pathId": 5390,
          "stats": {
            "7": 850,
            "8": 840,
            "14": 80,
            "16": 35,
            "36": 35,
            "37": 17,
            "44": 35
          }
        },
        {
          "id": "DivineHelm2",
          "name": "不朽者的面容",
          "slot": 2,
          "slotName": "头盔",
          "pathId": 5391,
          "stats": {
            "7": 850,
            "8": 840,
            "13": 17,
            "17": 35,
            "42": 35,
            "61": 135
          }
        },
        {
          "id": "DivineHelm3",
          "name": "铁面暴君之盔",
          "slot": 2,
          "slotName": "头盔",
          "pathId": 5392,
          "stats": {
            "7": 850,
            "8": 840,
            "13": 17,
            "15": 35,
            "57": 15,
            "60": 35,
            "65": 70
          }
        },
        {
          "id": "DivineHelm4",
          "name": "亡圣法冠",
          "slot": 2,
          "slotName": "头盔",
          "pathId": 67559,
          "stats": {
            "7": 850,
            "8": 840,
            "13": 17,
            "15": 35,
            "16": 35,
            "42": 35,
            "57": 15
          }
        },
        {
          "id": "DivineRing1",
          "name": "古贤遗骨",
          "slot": 7,
          "slotName": "戒指",
          "pathId": 5460,
          "stats": {
            "4": 13.5,
            "5": 100,
            "13": 17,
            "15": 35,
            "16": 35,
            "37": 17
          }
        },
        {
          "id": "DivineRing2",
          "name": "薛定谔之戒",
          "slot": 7,
          "slotName": "戒指",
          "pathId": 5461,
          "stats": {
            "4": 13.5,
            "5": 100,
            "6": 25,
            "9": 850,
            "15": 35,
            "16": 35
          }
        },
        {
          "id": "DivineRing3",
          "name": "蓄势之戒",
          "slot": 7,
          "slotName": "戒指",
          "pathId": 5462,
          "stats": {
            "4": 13.5,
            "6": 25,
            "9": 850,
            "15": 35,
            "16": 35,
            "65": 50
          }
        },
        {
          "id": "DivineRing4",
          "name": "典狱长之戒",
          "slot": 7,
          "slotName": "戒指",
          "pathId": 67576,
          "stats": {
            "4": 13.5,
            "7": 850,
            "13": 17,
            "15": 35,
            "16": 35,
            "65": 50
          }
        }
      ],
      "cosmeticBacks": [
        {
          "id": "DivineBack1",
          "name": "圣光之翼",
          "slot": 11
        },
        {
          "id": "DivineBack2",
          "name": "灰烬领主之翼",
          "slot": 11
        },
        {
          "id": "DivineBack4",
          "name": "血沼之脊",
          "slot": 11
        }
      ],
      "ancientMap": {
        "AncientDivineHelm1": "DivineHelm1",
        "AncientDivineHelm2": "DivineHelm2",
        "AncientDivineHelm3": "DivineHelm3",
        "AncientDivineHelm4": "DivineHelm4",
        "AncientDivineRing1": "DivineRing1",
        "AncientDivineRing2": "DivineRing2",
        "AncientDivineRing3": "DivineRing3",
        "AncientDivineRing4": "DivineRing4",
        "AncientDivineBow1": "DivineBow1",
        "AncientDivineBow2": "DivineBow2",
        "AncientDivineMace1": "DivineMace1",
        "AncientDivineMace2": "DivineMace2",
        "AncientDivineSword1": "DivineSword1"
      },
      "legacyAliases": {
        "TheGrandmother": "DivineMace1",
        "GrandmothersBow": "DivineBow2",
        "VioletSkybow": "DivineBow1",
        "Soulrender": "DivineSword1",
        "GloriousGladiatorHelmet": "DivineHelm1",
        "VisageOfTheUndying": "DivineHelm2",
        "IronTyrantsHelm": "DivineHelm3",
        "RemnantOfTheElderSage": "DivineRing1",
        "SchrodingersRing": "DivineRing2",
        "RingOfMomentum": "DivineRing3"
      },
      "note": "固定词条表；cosmeticBacks 为无词条纯外观披风，不参与随机掉落与固定词条；legacyAliases 为旧版前端 divineId 到 SO ItemData 名称的迁移映射。"
    }
  };
  /* === GENERATED:itemization-end === */
  /* === GENERATED:talent-structure-start — 由 tools/build-talent-structure.mjs 从 truth/talent-structure.json + tools/talent-map.mjs 生成，勿手改 === */
  const TALENT_STRUCT = {
    double_tap: { so: 'HunterTalent18', name: '双重射击', kind: 'repeatCast', chance: 0.35, delay: 0.1 },
    chain_force: { so: 'MonkTalent12', name: '连环劲', kind: 'castSequence', castsRequired: 3, bonusPct: 100, directOnly: true },
    thundering: { so: 'MonkTalent42', name: '雷霆降临', kind: 'statusStacks', status: 'StaticElectricity', stacks: 1, chance: 0.5, critsOnly: true, stacksConsumed: 1, parts: [{ ele: 'lightning', pct: 0, perLevel: 0, crit: false, direct: true, shf: 3 }] },
    storm_conduit: { so: 'SorcererTalent26', name: '风暴导体', kind: 'abilityCast', chance: 0.3, abilities: ['s_electro', 's_flamelight'], triggerSkill: 's_storm' },
    counter: { so: 'WarriorTalent49', name: '反攻风暴', kind: 'hitsTaken', hitInterval: 5, parts: [{ ele: 'physical', pct: 250, perLevel: 0, crit: true, direct: true, shf: 0 }] }
  };
  /* === GENERATED:talent-structure-end === */
  // 巅峰数值走投影块，语义字段（zh/aliases/field/factor）仍在本文件手写
  const mvStat = (n) => { const s = MV.paragonStats.find((x) => x.stat === n); return { per: s.per, max: s.max }; };

  const MECHANICS = {
    /* 单跳伤害的乘区顺序（wikily.gg 逐步表 + 社区实测交叉验证） */
    zones: {
      order: ['base', 'ability', 'attr', 'element', 'crit', 'vs', 'type', 'abilityMod', 'taken', 'mitigation'],
      // 全伤害与元素伤害同一乘区加算：官方逐步表 (1 + 元素伤 + Bonus All Damage)，已拍板，无独立乘区分支
      allDamage: 'additive',
      // 条件伤（vs 精英/健康/减速…）内部加算，整体作为独立乘区
      vs: 'additive-then-multiply',
      // 类型伤（普通/强力/特殊）独立乘区
      type: 'separate',
      // 目标"受到伤害增加"通道：默认相乘（易伤、静电各归独立乘区——用户 2026-11-21 木桩实测裁决，
      // 对应 truth/claims.json V03）；takenMode:'additive' 只作敏感性对照。
      taken: 'multiplicative',
      source: 'truth/claims.json V03/E01（逆向 SO 1.0.5 + 实测裁决）；口径见 01《伤害、承伤与状态》「DoT 口径」'
    },

    /* 状态效果（真源 = truth/claims.json；口径见 01《伤害、承伤与状态》「DoT 口径」）
       - 静电 StaticElectricity = DamageAmplificationBehavior：AmplificationPercent=0.10、
         MaxStacks=10、Duration=4 → 每层 10%（仅闪电、层内线性加算）；claims E01。
       - 易伤 VulnerableBehavior：固定 +30%（×1.3）、dur=3s；claims V02/V03。
       - 脆裂 Brittle：SO Behaviors 无数值，5%/层来自本地化文案；乘区归属无实证（文案方向=暴击区）。 */
    /* DoT 叠层语义（D03，真源 01《伤害、承伤与状态》「DoT 口径」 / 反汇编 DamageOverTimeBehavior.bbs 0x4BB7F0）：
       - poison（HunterPoison 66367）：Stackable=true、MaxStacks=200（敌人版 100），每命中 +1 层并刷新时长，
         **每跳 × 层数** —— 稳态层数 = min(MaxStacks, 施放频率 × 持续)。
       - bleed（Bleeding 66326）：Pooling，**不叠层**，多次命中把伤害池化合并，每跳随命中次数上升。
       - burn（Burn 66328）：HighestDamageOverwrite，不叠层，取伤害最高的一次并刷新时长。 */
    dotStack: {
      poison: { mode: 'stack', max: 200, perHit: 1, note: 'HunterPoison 66367 Stackable=true / MaxStacks=200（敌人 66357 与蝎尾 66382 是 100）；每命中 +1 层、刷新时长、每跳 × 层数' },
      bleed:  { mode: 'pool',  max: 100, note: 'Bleeding 66326 非 Stackable（MaxStacks=100 无效），Pooling：多次命中伤害池化合并' },
      burn:   { mode: 'overwrite', note: 'Burn 66328 HighestDamageOverwrite：不叠层，最高伤害覆盖并刷新时长' }
    },
    status: {
      // 数值（taken/dur/perStack/max/perStackCD）由 MV 投影；ele/linear/source/note 是语义字段，手写
      vulnerable:      { ...MV.status.vulnerable, note: 'Take 30% more damage；真源 ×1.3 硬编码实证；2026-12-31 SO 对齐 dur=3s' },
      electrostatic:   { ...MV.status.electrostatic, ele: 'lightning', linear: true, note: '真源 StaticElectricity DamageAmplificationBehavior.AmplificationPercent=0.10：每层 +10%、仅闪电、最多 10 层、层内线性加算（1 + 0.10×层数，不是 1.1^层数）' },
      brittle:         { ...MV.status.brittle, source: 'LegendaryRing8CritDamage', note: '1.0.4 真源实锤：脆裂本身无伤害行为（Brittle SO Behaviors=[]，MaxStacks=100）；+5%/层来自传奇戒指 LegendaryRing8CritDamage 的 ConditionalCritDamage（进暴伤池：暴伤 += 0.05×层数）。1.0.5 起 max 按真源 MaxStacks=100' },
      exposed:         { stacks: 5, note: '5 层破绽 → 易伤' },
      chill:           { as: -25, ms: -35 },
      numbingCold:     { dealt: -30 },
      bleeding:        { tick: 1, ele: 'physical' },
      poisoned:        { tick: 2, ele: 'poison', weaponPct: 75 }
    },

    /* 仆从养成（1.1.11 官方补丁 + 用户游戏内实测 2026-11-30 纠正） */
    minion: {
      levelMin: 1,
      levelMax: 10,          // 训练星级上限（需同副本堆叠）
      reinsBonus: 5,         // 传奇缰绳强化：自身技能 +5 级，可超上限（48h）
      gearStar: 5,           // 5 星解锁仆从装备
      synergyStar: 10,       // 10 星解锁协同被动槽
      /* 关键机制：缰绳只加技能/被动数值，**不解锁**装备与协同槽（用户实测）。
         解锁判定一律用训练星级 trainLv，禁止用 eff（含缰绳）判定。 */
      reinsNoUnlock: true,
      /* 仆从装备是独立单槽：不分部位、没有主/副词条之分，词条从合并池随机。
         游戏里稀有度 5 档（普通/稀有/传奇/远古传奇/黑雾，用户 2026-12-11 实机）；SO 侧 ItemData 只有
  RareMinionGear1–3 与 LegendaryMinionGear1 四件资产（rarity 2/3）——远古传奇是实例上的 IsAncient
  布尔，黑雾是未显现态（BlackMistReveal*），都不是新的 rarity 值。词条数按 rarity：稀有 2 / 传奇 3。
         传奇 3 条、稀有 2 条均为用户游戏内实测。 */
      gear: {
        single: true,
        mainAffix: false,
        rarities: { rare: 2, legendary: 3 },
        note: '单槽 · 无主词条 · 传奇 3 条 / 稀有 2 条'
      },
      // 主动技能见 minion-data.js ABILITIES（真源 16 只有 Abilities，倍率未展开，不计 DPS）
      source: 'Deskrawl-Reverse 1.0.4 SlaveData/ItemData + 用户实测 2026-11-30'
    },

    caps: MV.caps,
  // 周期口径（truth/mechanics.json RO.*，S5/S6 定论）：公共冷却与普攻间隔；gcdScope 引擎语义，手写
  rotation: { ...MV.rotation, gcdScope: 'all4' },
  // 真气层数（truth/claims.json S15，G-14 定论）：每 2 次 Special +1 层、Strong 消耗 1 层并 +80%
  chi: { stacksPerGrant: 1, castsRequired: 2, strongBonus: 0.8, chargeStatus: 66392 },

    /* 巅峰点数（truth/mechanics.json PA.*；真源 GameConfig.ParagonStats，15 条）。
       点数 = 巅峰等级 × 1，每项独立上限（MaxPoints=0 表示不封顶）；重置免费。
       `field`/`factor` 是引擎侧落点与单位换算：引擎的暴击/攻速/冷却都用「百分点」，
       所以 SO 的 0.001/点 在这里记 factor:100；没有 field 的项不进伤害链，只作界面展示。 */
    paragon: {
      pointsPerLevel: 1,
      source: 'GameConfig.ParagonStats（IsDemo=false 那份；demo 那份 15 条逐位相同）',
      // per/max 由 MV.paragonStats 投影（mvStat 查表）；zh/aliases/field/factor 是引擎落点语义，手写
      stats: [
        { stat: 0,  zh: '力量',     ...mvStat(0),  aliases: ['str'], field: 'str' },
        { stat: 1,  zh: '敏捷',     ...mvStat(1),  aliases: ['dex'], field: 'dex' },
        { stat: 2,  zh: '智力',     ...mvStat(2),  aliases: ['int'], field: 'int' },
        { stat: 57, zh: '移动速度', ...mvStat(57), aliases: ['moveSpeed'] },
        { stat: 14, zh: '最大法力', ...mvStat(14), aliases: ['manaMax'], field: 'manaMax' },
        { stat: 4,  zh: '暴击几率', ...mvStat(4),  aliases: ['cc'], field: 'cc', factor: 100 },
        { stat: 5,  zh: '暴击伤害', ...mvStat(5),  aliases: ['cd'], field: 'cd', factor: 100 },
        { stat: 6,  zh: '攻击速度', ...mvStat(6),  aliases: ['as'], field: 'as', factor: 100 },
        { stat: 13, zh: '冷却缩减', ...mvStat(13), aliases: ['cdr'], field: 'cdr', factor: 100 },
        { stat: 44, zh: '护甲',     ...mvStat(44) },
        { stat: 59, zh: '魔法抗性', ...mvStat(59) },
        { stat: 42, zh: '最大生命', ...mvStat(42) },
        { stat: 36, zh: '生命回复', ...mvStat(36) },
        { stat: 11, zh: '击中回复', ...mvStat(11), aliases: ['lifeOnHit'] },
        { stat: 17, zh: '药水发现', ...mvStat(17) }
      ]
    },

    /* 角色等级：护甲/魔抗曲线的分母用 **攻击方** 等级（真源 docs/04 §6.2.4：
       armorResist = resist / (resist + 50 × max(1, attackerLevel))），不是受击方等级。
       计算器里玩家恒为满级，故此值只影响减伤曲线的陡峭度。 */
    playerLevel: MV.playerLevel,
    spread: { ...MV.spread, note: '直伤有 ±10% 随机浮动，DoT 没有' }
  };

  /* ---------------------------------------------------------------- 仆从 */
  const MINIONS = [
    { id: 'raptor', name: '迅猛龙', rarity: '传说', bonus: { dmg: { dot: 30 }, stat: { cc: 3, cd: 25 } }, cap: 35, bonusPerLevel: 0.1  },
    { id: 'emberfang', name: '烬牙', rarity: '传说', bonus: { vs: { elite: 30 } }, cap: 30, bonusPerLevel: 0.1  },
    { id: 'lordcinder', name: '灰烬领主', rarity: '传说', bonus: { stat: { cdr: 12 } }, cap: 35, bonusPerLevel: 0.0667  },
    { id: 'icehound', name: '冰霜猎犬', rarity: '传说', bonus: { dmg: { lightning: 30, cold: 30 } }, cap: 35, note: '1.0.4 真源补冰霜伤害 +30%', bonusPerLevel: 0.1  },
    { id: 'bonereaper', name: '白骨收割者', rarity: '传说', bonus: { dmg: { lightning: 30 } }, cap: 30, bonusPerLevel: 0.1  },
    { id: 'tidewrath', name: '怒潮蟹王', rarity: '传说', bonus: { stat: { cd: 40 }, def: 1 }, cap: 32, bonusPerLevel: 0.1  },
    { id: 'redrocklord', name: '赤岩领主', rarity: '传说', bonus: { dmg: { strong: 30 } }, cap: 25, bonusPerLevel: 0.1  },
    { id: 'lordcrimson', name: '绯红谷领主', rarity: '传说', bonus: { vs: { vulnerable: 30 } }, cap: 30, bonusPerLevel: 0.1  },
    { id: 'frostdragon', name: '霜龙', rarity: '传说', bonus: { vs: { distant: 40 } }, cap: 35, note: '1.0.4 真源 远处 30→40%', bonusPerLevel: 0.1  },
    { id: 'harpy', name: '沙暴鹰身女王', rarity: '传说', bonus: { vs: { slowed: 30 } }, cap: 27, bonusPerLevel: 0.1  },
    { id: 'serparmat', name: '吞噬者瑟帕玛特', rarity: '传说', bonus: { vs: { bleeding: 40 } }, cap: 30, note: '1.0.4 真源 流血 30→40%', bonusPerLevel: 0.1  },
    { id: 'dreadmanticore', name: '沙丘蝎狮', rarity: '传说', bonus: { dmg: { poison: 30 } }, cap: 35, bonusPerLevel: 0.1  },
    { id: 'darkelf', name: '暗精灵法师', rarity: '传说', bonus: { stat: { manaMax: 50 }, dmg: { fire: 30, arcane: 30 } }, cap: 25, note: '1.0.4 真源补奥术伤害 +30%', bonusPerLevel: 0.1  },
    { id: 'defiledwyrm', name: '污秽古龙', rarity: '传说', bonus: { def: 1 }, cap: 34 },
    { id: 'ancientoak', name: '远古橡木树精', rarity: '传说', bonus: { def: 1 }, cap: 30 },
    { id: 'bloodmoon', name: '血月狼人', rarity: '传说', bonus: { def: 1 }, cap: 25 },
    { id: 'undeadaxe', name: '亡灵斧手', rarity: '稀有', bonus: { dmg: { physical: 25 } }, cap: 27, note: '1.0.4 真源 物理 20→25%', bonusPerLevel: 0.1  },
    { id: 'cinderlash', name: '烬鞭', rarity: '稀有', bonus: { dmg: { fire: 25 } }, cap: 28, bonusPerLevel: 0.1  },
    { id: 'faedragon', name: '妖精龙', rarity: '稀有', bonus: { dmg: { arcane: 25 } }, cap: 25, bonusPerLevel: 0.1  },
    { id: 'brinescale', name: '盐鳞蛇', rarity: '稀有', bonus: { dmg: { cold: 25 } }, cap: 25, note: '1.0.4 真源 冰霜 20→25%', bonusPerLevel: 0.1  },
    { id: 'skeleton', name: '骷髅弓手', rarity: '罕见', bonus: { stat: { cc: 3 } }, cap: 25, bonusPerLevel: 0.1  },
    { id: 'greywolf', name: '灰森林狼', rarity: '罕见', bonus: { stat: { as: 10 } }, cap: 15, note: '1.0.4 真源 攻速 5→10%' },
    { id: 'mutatingwolf', name: '变异狼', rarity: '稀有', bonus: { stat: { cc: 0 } , def: 1 }, cap: 20 },
    { id: 'orc', name: '兽人战士', rarity: '稀有', bonus: { statPct: { str: 10 } }, cap: 30, note: '1.0.4 真源仅力量+10%（旧版多记的敏捷+10% 已删）' },
    { id: 'scorched', name: '焦灼小鬼', rarity: '罕见', bonus: { dmg: { fire: 20 } }, cap: 25, bonusPerLevel: 0.1  },
    { id: 'mountain', name: '山虎', rarity: '罕见', bonus: { vs: { healthy: 25 } }, cap: 25, note: '1.0.4 真源 健康目标 15→25%', bonusPerLevel: 0.1  },
    { id: 'sandwasp', name: '沙蜂', rarity: '罕见', bonus: { vs: { poisoned: 20 } }, cap: 20, note: '1.0.4 真源 中毒目标 15→20%', bonusPerLevel: 0.1  },
    { id: 'koboldthief', name: '沙狗头窃贼', rarity: '罕见', bonus: { vs: { bleeding: 20 } }, cap: 20, bonusPerLevel: 0.1  },
    { id: 'frozen', name: '冰霜僵尸战士', rarity: '罕见', bonus: { dmg: { all: 5 } }, cap: 25, note: '1.0.4 真源 全伤 3→5%', bonusPerLevel: 0.1  },
    { id: 'flyingfish', name: '飞鱼王', rarity: '传说', bonus: { mana: { costRed: 10 } }, cap: 30 },
    { id: 'bluewhale', name: '蓝猛犸', rarity: '传说', bonus: { def: 1 }, cap: 35 },

    /* ---- 1.0.4 新增仆从：仅收录带明确 DPS 被动者（真源 SlaveData.json statId 实证）。
         其余 29 个新增为坐骑/防御/资源类（移速、减伤、找金、回蓝等），对玩家 DPS 无贡献，不收录。
         base 取真源 1 级值（×100 为百分点）；成长走引擎 bonusPerLevel 路径，本批不静默外推。 ---- */
    { id: 'defiledsuccubus', name: '腐化魅魔', rarity: '稀有', bonus: { vs: { distant: 30 } }, cap: 27, note: '1.0.4 真源 DefiledKeepSuccubus Beguiling Whisper statId=58 远处目标 +30%（1级 base 0.3）', bonusPerLevel: 0.1  },
    { id: 'ogre', name: '食人魔', rarity: '传说', bonus: { vs: { immobilized: 40 } }, cap: 30, note: '1.0.4 真源 Ogre Damage to Stunned III statId=43 定身目标 +40%；另有物理减伤15%（生存向不进DPS）', bonusPerLevel: 0.1  },
    { id: 'redcroc', name: '赤沙鳄鱼', rarity: '罕见', bonus: { vs: { injured: 25 } }, cap: 25, note: '1.0.4 真源 RedDesertCrocodile statId=30 受伤目标 +25%', bonusPerLevel: 0.1  },
    { id: 'redsatyr', name: '赤沙萨提尔', rarity: '罕见', bonus: { dmg: { basic: 20 } }, cap: 25, note: '1.0.4 真源 RedDesertSatyr statId=33 基础攻击伤害 +20%', bonusPerLevel: 0.1  },
    { id: 'skeletonwarrior', name: '骷髅战士', rarity: '罕见', bonus: { dmg: { physical: 15 } }, cap: 30, note: '1.0.4 真源 SkeletonWarrior Physical Damage I statId=23 物理伤害 +15%', bonusPerLevel: 0.1  },
    { id: 'snowwhelp', name: '雪山幼龙', rarity: '稀有', bonus: { dmg: { special: 25 } }, cap: 25, note: '1.0.4 真源 SnowHillWhelp Budding Sorcery statId=61 特殊技能伤害 +25%', bonusPerLevel: 0.1  },
    { id: 'spider', name: '蜘蛛', rarity: '罕见', bonus: { dmg: { poison: 15 } }, cap: 15, note: '1.0.4 真源 Spider Poison Damage I statId=27 毒素伤害 +15%', bonusPerLevel: 0.1  },
    { id: 'pumpkin', name: '世界首领·南瓜王', rarity: '传说', bonus: { vs: { injured: 50 } }, cap: 35, bonusPerLevel: 0.1, note: '1.0.4 真源 WorldBossPumpkin Damage to Injured III statId=30 受伤目标 +50%' }
  ];

  /* ---------------------------------------------------------------- 传奇装备
     共 75 件（含 1.0.4 新增的 6 件、1.2.0 新增的 5 件）。披风为纯外观，无属性、无被动。
     fx 是"给引擎的声明式增量"，text 是官方原文，conf 标注数值可信度：
       official = 官方数字可直接用
       modeled  = 官方文本可用，但需要覆盖率/折算假设
       none     = 该基底没有传奇被动（只有 4 主 1 副）
     ========================================================================= */
  const LEGENDARIES = [
    /* ---- 武器 8 ---- */
    { id: 'blackcrow', name: '黑鸦反曲弓', slot: '武器', lvl: 1, cls: ['hunter'], conf: 'modeled',
      text: '毒素技能命中 15% 概率召唤鸦群，3 秒内共造成 720% 武器伤害（毒素）。',
      fx: { ability: { h_venom: 108 }, note: '720% × 15% 折算进毒技能' } },
    { id: 'giantaxe', name: '北境巨人之斧', slot: '武器', lvl: 10, cls: ['warrior', 'monk'], conf: 'official',
      text: '每次基础攻击额外造成 50% 武器伤害（冰霜），并有 3% 概率冻结目标。',
      fx: { basicExtra: { ele: 'cold', pct: 50 } } },
    { id: 'frostwyrm', name: '霜龙法杖', slot: '武器', lvl: 15, cls: ['sorcerer'], conf: 'modeled',
      text: '寒冰碎片命中后弹射至额外 2 个敌人。',
      fx: { multiTarget: { s_ice: 3 } } },
    { id: 'hellstorm', name: '地狱风暴钉锤', slot: '武器', lvl: 20, cls: ['warrior', 'sorcerer', 'monk'], conf: 'official',
      text: '每使用 10 次基础攻击，召唤 1000% 武器伤害的闪电打击。',
      fx: { proc: { everyBasic: 10, pct: 1000, ele: 'lightning' } } },
    { id: 'amberskull', name: '琥珀骷髅杖', slot: '武器', lvl: 30, cls: ['warrior', 'sorcerer', 'monk'], conf: 'official',
      text: '对定身或减速目标 +100% 暴击伤害。',
      fx: { cdVs: { states: ['immobilized', 'slowed'], value: 100 } } },
    { id: 'raincaller', name: '唤雨者长弓', slot: '武器', lvl: 30, cls: ['hunter'], conf: 'modeled',
      text: '施放基础攻击有 10% 概率免费施放一次奥术箭雨。',
      fx: { ability: { h_shot: 45 }, note: '免费箭雨按 10% × 450% 折算' } },
    { id: 'serrated', name: '痛苦锯齿巨剑', slot: '武器', lvl: 40, cls: ['warrior', 'sorcerer', 'monk'], conf: 'official',
      text: '对易伤目标额外 +30% 暴击率。',
      fx: { ccVs: { states: ['vulnerable'], value: 30 } } },
    { id: 'deadeyes', name: '神射之赌', slot: '武器', lvl: 65, cls: ['hunter'], conf: 'modeled',
      text: '施放物理强力攻击有概率获得 +300% 物理伤害，持续 3 秒。',
      fx: { dmg: { physical: 300 }, uptime: 0.4 } },

    /* ---- 头盔 5 ---- */
    { id: 'fallenking', name: '堕落之王冠', slot: '头盔', lvl: 1, conf: 'modeled',
      text: '击杀后 +30% 攻击速度，持续 3 秒。',
      fx: { stat: { as: 30 }, uptime: 0.6 } },
    { id: 'wanderinggale', name: '游风之冠', slot: '头盔', lvl: 35, cls: ['monk'], conf: 'modeled',
      text: '旋风棍式召唤 4 道龙卷，每道体积 -25%、游走时长 -40%（1.0.4 真源 SizeIncrease=-0.25 / LifetimeIncrease=-0.4）。',
      fx: { ability: { m_whirl: 50 }, note: '4×0.75 / 2 = 1.5 倍' } },
    { id: 'kabuto', name: '绯红风暴兜', slot: '头盔', lvl: 35, cls: ['warrior'], conf: 'modeled',
      text: '旋风斩每击 30% 概率施加流血。',
      fx: { dot: 25, note: '按 30% 触发折算' } },
    { id: 'phantommask', name: '幻影面具', slot: '头盔', lvl: 40, cls: ['hunter'], conf: 'modeled',
      text: '幻影形态期间 +100% 奥术伤害与 +100% 毒素伤害。',
      fx: { dmg: { arcane: 100, poison: 100 }, uptime: 0.6 } },
    { id: 'focus', name: '专注头环', slot: '头盔', lvl: 65, conf: 'modeled',
      text: '每次基础攻击获得 1 层专注（10 秒，5 层上限）；下次强力攻击消耗全部层数，每层 +20% 伤害。',
      fx: { type: { strong: 100 }, uptime: 0.6, note: '满层一次 +100%，按 60% 覆盖率折算' } },

    /* ---- 肩甲 5 ---- */
    { id: 'reapers', name: '收割者肩甲', slot: '肩甲', lvl: 1, conf: 'none',
      text: '该基底没有传奇被动，词条就是 4+1 条随机词缀。', fx: {} },
    { id: 'reaperpauldrons', name: '收割者护肩', slot: '肩甲', lvl: 70, conf: 'mechanism',
      base: 'LegendaryShoulder3',
      text: '直接命中敌人有 10% 概率触发一次「击杀效果」，每秒最多 5 次。',
      fx: { killEffectsOnHit: { chance: 0.1, cooldown: 0.2 } },
      note: 'ItemData LegendaryShoulder3 pathid 65775 → 5174 TriggerKillEffectsOnHit(Chance=0.1,Cooldown=0.2) → EquipmentEffect_TriggerKillEffectsOnHit.cdz 0x799D00 把概率/冷却累加进玩家字段；不是「击杀时」触发，也不自带伤害。必须结合具体击杀效果（如炼血者之履掉药）求联立期望，不摊固定 uptime。' },
    { id: 'shellspike', name: '甲壳尖刺肩甲', slot: '肩甲', lvl: 30, conf: 'official',
      text: '你 10% 的护甲同时计入荆棘。', fx: { thornsFromArmor: 0.1 } },
    { id: 'spiritbound', name: '缚灵肩甲', slot: '肩甲', lvl: 40, cls: ['monk'], conf: 'official',
      text: '每个在场的灵魂双子使你的伤害 +25%。', fx: { perSummon: { m_twin: 25 } } },
    { id: 'elementalburst', name: '元素爆发肩甲', slot: '肩甲', lvl: 45, conf: 'modeled',
      text: '施放强力攻击后，+20% 火焰/闪电/奥术伤害 6 秒，可叠 5 层。',
      fx: { dmg: { fire: 100, lightning: 100, arcane: 100 }, note: '按满 5 层折算' } },
    { id: 'venomfrost', name: '毒霜肩甲', slot: '肩甲', lvl: 55, cls: ['sorcerer', 'hunter'], conf: 'official',
      text: '对精英与首领敌人 +90% 冰霜伤害与 +90% 毒素伤害。',
      fx: { dmg: { cold: 90, poison: 90 }, cond: 'elite' } },

    /* ---- 胸甲 6 ---- */
    { id: 'thornheart', name: '棘心胸甲', slot: '胸甲', lvl: 1, conf: 'official',
      text: '荆棘伤害 +500%，但最大生命 -15%。', fx: { thornsPct: 500, hpPct: -15 } },
    { id: 'runeward', name: '符文守护法衣', slot: '胸甲', lvl: 25, cls: ['sorcerer', 'hunter'], conf: 'modeled', base: 'LegendaryChestArmor3',
      text: '受到暴击时获得基于最大生命的灵盾（8 秒冷却）。', fx: { takenDR: 8, note: '护盾折算为等效减伤' } },
    { id: 'evasive', name: '闪避胸甲', slot: '胸甲', lvl: 30, cls: ['hunter', 'monk'], conf: 'official',
      text: '获得等于闪避率 50% 的额外物理减伤。', fx: { physDRFromDodge: 0.5 } },
    { id: 'bulwark', name: '愤怒壁垒', slot: '胸甲', lvl: 35, cls: ['warrior'], conf: 'official',
      text: '怒气盾激活期间，每 3 秒对周围敌人造成 210% 武器伤害（物理）。',
      fx: { procDps: { pct: 70, ele: 'physical', uptime: 0.8 } } },
    { id: 'unyielding', name: '不屈胸甲', slot: '胸甲', lvl: 35, conf: 'official',
      text: '生命低于 30% 时受伤会获得 4 秒无敌（25 秒冷却）。', fx: {} },
    { id: 'vessel', name: '无尽流之器', slot: '胸甲', lvl: 35, cls: ['monk'], conf: 'mechanism',
      text: '1.0.4 真源：特效为 DamagePerStatusStack（每层真气/Chi 伤害 +2.2，Tag=12），不再是旧的「160%/s×4s 闪电 AOE」。',
      fx: {}, note: '真源 pathid 5141：DamagePerStack=2.2、Tag=12(Chi)。已接「现场计数」通道：单跳页填真气层数，每层 +2.2 平伤（engine.js applyLegendary），不摊覆盖率' },

    /* ---- 手套 8 ---- */
    { id: 'unstoppable', name: '不可阻挡护手', slot: '手套', lvl: 1, conf: 'official',
      text: '每次技能命中获得 1% 护甲，持续 5 秒，最多 100 层。', fx: {} },
    { id: 'ragefire', name: '怒火护手', slot: '手套', lvl: 30, cls: ['warrior'], conf: 'modeled',
      text: '烈焰打击有 30% 概率不消耗法力。', fx: { manaFree: { w_flame: 0.3 } } },
    { id: 'stormcaller', name: '唤雷护手', slot: '手套', lvl: 35, cls: ['sorcerer'], conf: 'official', base: 'LegendaryGloves3',
      text: '闪电风暴 +150% 暴击伤害。', fx: { cdAbility: { s_storm: 150 } } },
    { id: 'deflecting', name: '卸力缠手', slot: '手套', lvl: 40, cls: ['monk'], conf: 'official',
      text: '每层怒拳额外 +1% 闪避。', fx: {} },
    { id: 'festering', name: '溃烂护手', slot: '手套', lvl: 40, cls: ['warrior', 'sorcerer', 'hunter'], conf: 'official',
      text: '持续伤害 +80%。', fx: { dot: 80 } },
    { id: 'wayfarers', name: '旅者之握', slot: '手套', lvl: 40, cls: ['monk'], conf: 'modeled',
      text: '冲锋每命中一名敌人获得 1 层（5 秒），每层 +8% 伤害，最多 20 层。',
      fx: { dmg: { all: 40 }, note: '群怪 5 层均值' } },
    { id: 'deadeyegrips', name: '神射之握', slot: '手套', lvl: 45, cls: ['hunter'], conf: 'modeled',
      text: '飞刀弹幕与双箭可穿透 1 个目标。', fx: { ability: { h_rapid: 30 } } },
    { id: 'thirdbeat', name: '第三拍护手', slot: '手套', lvl: 50, conf: 'official',
      text: '每第 3 次基础攻击造成 100% 额外直伤。', fx: { type: { basic: 33 } } },

    /* ---- 腰带 4 ---- */
    { id: 'endlessmana', name: '无尽法力腰带', slot: '腰带', lvl: 1, conf: 'official',
      text: '饮用药水时立即恢复 40% 最大法力。', fx: { manaOnPotion: 40 } },
    { id: 'bottomless', name: '无尽药剂腰带', slot: '腰带', lvl: 34, conf: 'official',
      text: '药水充能 +4。', fx: {} },
    { id: 'draught', name: '战饮腰带', slot: '腰带', lvl: 50, conf: 'mechanism', base: 'LegendaryBelt3',
      text: '饮用生命药水后，+35% 全伤害，持续 6 秒。',
      fx: { potionDamageBuff: { all: 35, duration: 6 } },
      note: 'ItemData LegendaryBelt3 pathid 5284 → 5194 TriggerEffectsOnPotionUse → EquipmentEffect_TriggerEffectsOnPotionUse。喝药才触发，不自动按 50% 覆盖；与炼血者之履的自动喝药、收割者护肩的命中触发独立，只有真实喝药事件才续 6 秒。' },
    { id: 'ironthorn', name: '铁棘战腰带', slot: '腰带', lvl: 60, cls: ['warrior'], conf: 'modeled',
      text: '铁棘激活期间，每 2 次受击额外触发一次铁棘脉冲（0.2 秒一次上限）。',
      fx: { thornsPct: 100 } },

    /* ---- 护腿 5 ---- */
    { id: 'stalwart', name: '坚毅药汤护胫', slot: '护腿', lvl: 1, conf: 'modeled',
      text: '饮用生命药水后获得 30% 减伤，持续 5 秒。', fx: { takenDR: 15 } },
    { id: 'manaflowgreaves', name: '法力涌流护胫', slot: '护腿', lvl: 25, conf: 'modeled',
      text: '击杀敌人后获得 15 点法力回复，持续 4 秒。', fx: { manaRegen: 7 } },
    { id: 'manapants', name: '魔能护腿', slot: '护腿', lvl: 70, conf: 'mechanism', base: 'LegendaryPants3',
      text: '击杀敌人后，获得 15 点法力恢复，持续 4 秒。',
      fx: { killEffectHot: { manaRegen: 15, dur: 4 } },
      note: 'ItemData LegendaryPants3 → EquipmentEffects 5241 EquipmentEffect_StatusOnKill → StatusEffect 5849：Stat 47 ManaRegen Flat 15.0 / Duration 4.0s / MaxStacks 1 / 不可叠层（刷新时长）。击杀或「击杀效果」（收割者护肩）触发时给 4 秒 +15/s 回蓝；只影响回蓝→法力充盈，没有直接伤害乘区。由 simulate 消费（hotUntil）。' },
    { id: 'arcaneedge', name: '奥术之刃护胫', slot: '护腿', lvl: 50, conf: 'official',
      text: '火焰、闪电、奥术技能 +150% 暴击伤害。',
      fx: { cdEle: { fire: 150, lightning: 150, arcane: 150 } } },
    { id: 'stoneguard', name: '石卫护胫', slot: '护腿', lvl: 65, conf: 'official',
      text: '在所有其他减伤之后，再减少 300 点受到的伤害（最低 1 点）。', fx: {} },

    /* ---- 靴子 5 ---- */
    { id: 'mendingstride', name: '治愈之步', slot: '靴子', lvl: 1, conf: 'official',
      text: '移动时每秒恢复 3% 最大生命。', fx: {} },
    { id: 'windcaller', name: '唤风者之靴', slot: '靴子', lvl: 25, conf: 'official',
      text: '击杀后 +50% 移动速度，持续 4 秒。', fx: {} },
    { id: 'fallingleaf', name: '落叶之踏', slot: '靴子', lvl: 40, cls: ['monk'], conf: 'modeled',
      text: '风步激活期间额外获得 30% 攻击速度。', fx: { stat: { as: 30 }, uptime: 0.5 } },
    { id: 'blooddistiller', name: '炼血者之履', slot: '靴子', lvl: 50, conf: 'mechanism', base: 'LegendaryBoots4',
      text: '击杀敌人有 10% 概率掉落生命药水（每秒最多一次，立即拾取）。若药水层数已满则立即喝掉。',
      fx: { potionDropOnKill: { chance: 0.1, cooldown: 1 } },
      note: 'ItemData LegendaryBoots4 pathid 5301 → 5199 PotionDrops(Chance=0.1,Cooldown=1) → EquipmentEffect_PotionDrops.cdz 0x78A460 把概率/冷却累加进玩家字段。任何击杀效果触发都可走此掉率；掉药只补充药水层数，满层自动喝才算一次喝药事件，不能直接当全伤常驻。' },
    { id: 'rimeguard', name: '霜卫之踏', slot: '靴子', lvl: 65, cls: ['sorcerer'], conf: 'official',
      text: '施加冻结时同时施加麻木之寒（目标伤害 -30%）。', fx: {} },

    /* ---- 项链 7 ---- */
    { id: 'surgingmind', name: '涌动心智吊坠', slot: '项链', lvl: 1, conf: 'modeled',
      text: '每消耗 100 点法力，+20% 暴击率，持续 4 秒。', fx: { stat: { cc: 20 }, uptime: 0.7 } },
    { id: 'firelord', name: '火焰领主项链', slot: '项链', lvl: 30, cls: ['sorcerer'], conf: 'official',
      text: '火焰元素额外召唤 1 个。', fx: { ability: { s_elemental: 100 } } },
    { id: 'bellow', name: '裂伤之吼', slot: '项链', lvl: 40, cls: ['warrior'], conf: 'modeled',
      text: '战吼立即引爆周围敌人剩余的流血伤害（可暴击）。', fx: { dot: 50 } },
    { id: 'stormguard', name: '风暴守卫项链', slot: '项链', lvl: 45, cls: ['sorcerer'], conf: 'modeled',
      text: '受到攻击有 30% 概率对攻击者回敬一道烈焰闪电。', fx: { procDps: { pct: 20, ele: 'lightning', uptime: 1 } } },
    { id: 'vigor', name: '活力吊坠', slot: '项链', lvl: 55, conf: 'modeled',
      text: '生命高于 80% 时 +75% 全伤害。', fx: { dmg: { all: 75 }, cond: 'healthy', uptime: 0.6 } },
    { id: 'wolfhunger', name: '狼之饥渴', slot: '项链', lvl: 55, cls: ['hunter'], conf: 'modeled',
      text: '多重射击打击两次。', fx: { ability: { h_multi: 100 } },
      note: '按「多重射击技能伤害 +100%」折算第二次打击；旧数据误挂不存在的 h_barrage，2026-12-31 改为实际技能 id h_multi。' },
    { id: 'bonebreaker', name: '碎骨吊坠', slot: '项链', lvl: 60, cls: ['warrior'], conf: 'modeled',
      text: '横扫 +150% 伤害，且目标每有一种独特减益额外 +70%。',
      fx: { ability: { w_cleave: 150 }, note: '另按 1 种减益 +70% 折算' } },

    /* ---- 戒指 8 ---- */
    { id: 'dragonslayer', name: '屠龙者之戒', slot: '戒指', lvl: 1, conf: 'official',
      text: '场上只剩 1 个敌人时 +35% 攻击速度。', fx: { stat: { as: 35 }, cond: 'single' } },
    { id: 'arcaneprecision', name: '奥术精准之戒', slot: '戒指', lvl: 15, cls: ['hunter'], conf: 'official',
      text: '奥术技能 +9% 暴击率。', fx: { ccEle: { arcane: 9 } } },
    { id: 'bloodfang', name: '血牙印记', slot: '戒指', lvl: 25, cls: ['warrior'], conf: 'modeled',
      text: '半月斩额外掷出 2 道月刃。', fx: { ability: { w_halfmoon: 100 } } },
    { id: 'thirdeye', name: '第三只眼之戒', slot: '戒指', lvl: 25, cls: ['monk'], conf: 'official',
      text: '圣球额外召唤 1 个。', fx: { ability: { m_orbs: 100 } } },
    { id: 'fourthflame', name: '第四焰之戒', slot: '戒指', lvl: 40, cls: ['sorcerer'], conf: 'modeled',
      text: '每第 4 次火球变成追踪的炎爆，爆炸伤害周围敌人。', fx: { ability: { s_fireball: 60 } } },
  { id: 'charged', name: '充能指环', slot: '戒指', lvl: 45, conf: 'modeled', base: 'LegendaryRing5',
      text: '技能伤害随当前法力最多 +50%：落点是 Player.bpz 的法力项 bpz += 0.5 × 法力充盈度，进 bpy = 1 + 类型伤 + bpz 的括号（与强击 152% 同池加算），不是全伤池（S29 修订）。周期口径默认 0.7 充盈，单跳默认 1（上限参照），可用 manaFill（0–1）显式指定。',
      fx: { bpzMana: 50, manaFill: true } },
    { id: 'cryofracture', name: '霜裂之戒', slot: '戒指', lvl: 60, cls: ['sorcerer'], conf: 'modeled',
      text: '冰霜强力攻击每击施加 1 层脆裂（每层 +5% 受到暴击伤害）。',
      fx: { cdEle: { cold: 30 }, note: '按 6 层均值' } },
    { id: 'revelation', name: '启示之戒', slot: '戒指', lvl: 60, conf: 'modeled',
      text: '站定时每秒 +10% 基础攻击伤害，最多 20 层。', fx: { type: { basic: 100 }, uptime: 0.5 } },
    { id: 'divinering', name: '典狱长之戒', slot: '戒指', lvl: 1, conf: 'modeled', base: 'DivineRing4',
      text: '对[眩晕]或[定身]的敌人造成的伤害额外提高 70%，对[减速]的敌人额外提高 35%。',
      fx: { vs: { immobilized: 70, slowed: 35 } },
      note: '2026-12-31 新版 SO：EquipmentEffect_DivineRing4 pathid67437，ControlledBonus0.7、SlowedBonus0.35。眩晕/定身映射既有 immobilized、减速映射 slowed，按对应状态覆盖率进入条件增伤加算池；两类条件分别判定，不把冻结等未列状态自动并入。' },
    { id: 'ancientdivinering', name: '远古·典狱长之戒', slot: '戒指', lvl: 1, conf: 'modeled', base: 'AncientDivineRing4',
      text: '对[眩晕]或[定身]的敌人造成的伤害额外提高 100%，对[减速]的敌人额外提高 50%。',
      fx: { vs: { immobilized: 100, slowed: 50 } },
      note: '2026-12-31 新版 SO：AncientDivineRing4_ControlDamage pathid5206，ControlledBonus1.0、SlowedBonus0.5。与普通典狱长之戒同接线；按对应状态覆盖率进入条件增伤加算池，不把冻结等未列状态自动并入。' },

    /* ---- 披风 4：纯外观 ---- */
    { id: 'emberdusk', name: '余烬暮色披风', slot: '披风', lvl: 30, conf: 'none', text: '纯外观，无基础属性、无词条、无被动。', fx: {} },
    { id: 'rimeshard', name: '霜片裹尸布', slot: '披风', lvl: 30, conf: 'none', text: '纯外观，无基础属性、无词条、无被动。', fx: {} },
    { id: 'snowpelt', name: '雪皮披风', slot: '披风', lvl: 30, conf: 'none', text: '纯外观，无基础属性、无词条、无被动。', fx: {} },
    { id: 'duskfeather', name: '暮羽之翼', slot: '披风', lvl: 9999, conf: 'none', text: '纯外观（DLC / 成就），无战斗属性。', fx: {} },

    /* ---- 1.0.4 新增传奇（真源 pathid 实证；机制依赖覆盖率/敌人数，暂不折算固定 fx） ---- */
    { id: 'prismheart', name: '棱彩之心', slot: '项链', lvl: 60, conf: 'modeled', base: 'LegendaryNeck8',
      text: '1.0.4 真源：HighestElementalDamageBonus BonusIncrease=0.25——玩家最高元素伤害加成 +25 个百分点。',
      note: 'pathid 64193 / effect 65648（EquipmentEffect_HighestElementalDamageBonus BonusIncrease=0.25，拥有者 ItemData 65758 LegendaryNeck8 棱彩之心，文案「你最高的元素伤害加成提高{bonus}」）。语义 = 对同组最高的那项元素伤 ×(1+0.25)：面板 157.3% → 196.6% 即 ×1.25。×1.25 已由面板/读数池施加（bridge.mjs gearFromRawModel 按 Player.boh 乘进 eleBonus）；引擎只吃面板值、不再二次相乘（claims S17/S19；断言见 tools/invariants.mjs 第 26 组）' },
    { id: 'finalverdict', name: '终斩印戒', slot: '戒指', lvl: 50, cls: ['warrior'], conf: 'modeled',
      text: '真源：AbilityStatusDamage DamageBonus=2.5——裂血连击（WarriorHeavyAttack4）打已带 Bleeding 的目标，该段伤害 ×3.5。',
      fx: { abVs: { w_rend: { status: 'bleeding', bonus: 2.5 } } },
      note: 'pathid 5440 LegendaryRing9 → 效果 5251（DamageBonus 2.5，Ability 65708 WarriorHeavyAttack4 裂血连击 / Status 66326 Bleeding）→ ApplyStatusEffectEffect.wl 0x4A4740 在命中上下文 addss 1.0 后 mulss（0x1804A4A90/0x1804A4AFD），条件 = 目标带该状态。文案里的 64251/64857 是上一代发号，1.0.5 全 dump 不存在，禁止再引用数字' },
    { id: 'souldevour', name: '噬魂肩甲', slot: '肩甲', lvl: 40, conf: 'mechanism',
      text: '1.0.4 真源：DamagePerNearbyEnemy 半径 3 内每敌 +3%（DamagePerEnemy=0.03, BossWeight=5）。',
      fx: {}, note: 'pathid 64198，Radius=3.0。手动估算：全伤加成 = 3% × 半径3内敌人数（Boss 单体按 5 敌 = +15%），进元素/全伤加算池；依赖战场敌人数，不折算固定值' },
    { id: 'minionsaddle', name: '黄金可汗之鞍', slot: '仆从装备', lvl: 70, conf: 'mechanism',
      text: '1.0.4 新增仆从装备槽（槽位 12），无直接玩家 DPS 特效。',
      fx: {}, note: 'pathid 5308，对应 Slot 12 仆从装备' },

    /* ---- 清算锤：1.0.4 真源 PercentMult(Type:2) 武器伤害乘算层，层数用户录入 ---- */
    { id: 'divinemace2', name: '魔翼之锤', slot: '武器', lvl: 1, cls: ['warrior', 'sorcerer', 'monk'], conf: 'modeled',
      text: '1.0.4 真源：直接暴击时获得 1 层「武器伤害 +1%」，最多 50 层、持续 3 秒（Reckoning pathid 5773）。每层线性加算：武器伤害 ×(1 + 0.01×层数)，平伤不乘（2026-12-30 读数实测）。',
      fx: { weaponDamageMult: { perStack: 0.01, maxStacks: 50 } },
      note: '真源 EquipmentEffect_StatusOnCriticalCast pathid 5120 → Reckoning(5773) Stat20 Type:2 Value=0.01。层数由配置 reckoningStacks 录入（暴击触发动态叠层，不自动推算），0 层时无效果。2026-12-30 读数实测：bpz = value×层数 加性、只乘武器白字（bpy = 1 + 类型伤 + bpz），不是 (1+value)^层' },
    { id: 'ancientdivinemace2', name: '远古·魔翼之锤', slot: '武器', lvl: 1, cls: ['warrior', 'sorcerer', 'monk'], conf: 'modeled', base: 'AncientDivineMace2',
      text: '1.0.4 真源：直接暴击时获得 1 层「武器伤害 +1.25%」，最多 50 层、持续 3 秒（AncientReckoning pathid 5757）。每层线性加算：武器伤害 ×(1 + 0.0125×层数)，平伤不乘（2026-12-30 读数实测）。',
      fx: { weaponDamageMult: { perStack: 0.0125, maxStacks: 50 } },
      note: '真源 pathid 5110 → AncientReckoning(5757) Stat20 Type:2 Value=0.0125。层数由 reckoningStacks 录入，0 层时无效果。2026-12-30 读数实测：bpz = 0.0125×层数 加性、只乘武器白字（bpy = 1 + 类型伤 + bpz），不是 (1+value)^层' },

    /* ---- 配置 A 全装备法师的补入传奇 ---- */
    { id: 'ancientdivinehelm3', name: '铁面暴君之盔', slot: '头盔', lvl: 70, conf: 'modeled', base: 'AncientDivineHelm3',
      text: '伤害额外提高 30%，对精英和首领提高至 60%（S27 修订）：独立乘区 ×1.3 / ×1.6（精英/首领），乘在条件伤区末尾；面板 80.5 全伤是普通词条，专属词条不在面板。',
      fx: { enemyDmg: { normal: 30, elite: 60 } },
      note: 'S27 修订（2026-12-30 读数实测 005322881Z/005441804Z native-operands）：pb = (cb + 0.96·燃烧) × 1.6（精英）；+60 是独立乘区，不塞进全伤加算池。SO ItemData AncientDivineHelm3（EquipSlot 2）。单跳口径档位由 states.elite 决定，周期口径由 cfg.enemy.elite 决定' },
    { id: 'schrodinger', name: '薛定谔之戒', slot: '戒指', lvl: 70, conf: 'modeled', base: 'AncientDivineRing2',
      text: '对健康目标 +50%、对受伤目标 +50%（已含在面板 对健康 409.7 / 对受伤 429.7 里）；攻击始终同时视为健康与受伤目标（S30）：healthy 与 injured 两个条件永远同时命中，两份词条一起进 vs 加算。',
      fx: { dualHealthyInjured: true },
      note: 'S30：面板 对健康 409.7 / 对受伤 429.7；healthy 与 injured 同时为 1（对健康+对受伤两份 100% 条件伤同时生效）。SO ItemData AncientDivineRing2。引擎置 flags.dualHealthyInjured，vs 与条件词条均按双计；+50/+50 词条值已读进面板，这里不再加一次（避免双计）' },

    /* ---- 1.2.0（内部 1.0.5）新增传奇：赛季 3 / 深渊利维坦掉落 ----
       来源：官方 2026-12-01 公告。特效文本按公告原文落库；
       fx 只在能折算成固定增量时才填，做不到就留机制说明（conf:'mechanism'），不硬编数字。 */
    { id: 'calderasignet', name: '火山口印戒', slot: '戒指', lvl: 70, cls: ['warrior'], conf: 'modeled',
      text: '烈焰斩暴击时额外造成 +200% 伤害。',
      fx: { cdAbility: { w_flame: 200 } },
      note: '1.2.0 公告原文。按「该技能暴伤 +200 个百分点」进暴伤池处理；仅在烈焰斩为当前技能时生效。' },
    { id: 'cinderheart', name: '烬心束带', slot: '腰带', lvl: 70, cls: ['warrior'], conf: 'mechanism',
      text: '烈焰斩暴击时 60% 几率（1.2.0 起，旧 50%）点燃地面 3 秒（旧 2 秒），每秒造成该次暴击伤害的 75%（旧为 300% 武器伤害）。',
      fx: {},
      note: '1.2.0 把「固定 300% 武器伤害」改成「该次暴击伤害的 75% × 3 跳」，伤害随暴击实际数值浮动、不是武器伤害的固定倍数，无法折算成常量 fx。手动估算：约等于 0.6 × 0.75 × 3 = 每次暴击再乘 1.35 倍（不含暴击本体的重复计）。' },
    { id: 'shatterfrost', name: '碎霜护手', slot: '手套', lvl: 70, cls: ['sorcerer'], conf: 'mechanism',
      text: '冰霜新星命中时施加[碎霜]，使目标受到的冰霜伤害 +25%，持续 3 秒。',
      fx: {},
      note: '1.2.0 新增。属于「目标受到冰霜伤害 +25%」的易伤型 debuff，进的是受击方乘区，不是自身增伤；本计算器没有按元素拆分的受击乘区，故不折算。' },
    { id: 'thunderbrand', name: '雷印手套', slot: '手套', lvl: 70, cls: ['monk'], conf: 'mechanism',
      text: '神圣法球暴击时必定施加[易伤]。',
      fx: {},
      note: '1.2.0 新增。效果是稳定挂易伤状态，进的是「目标受伤」乘区；是否吃到取决于技能轴里神圣法球的暴击频率，属状态覆盖率问题，单跳口径下应由用户手动勾选易伤。' },
    { id: 'trueflight', name: '神射肩甲', slot: '肩甲', lvl: 70, cls: ['hunter'], conf: 'modeled',
      text: '多重射击沿中轴线额外造成 +170% 伤害。',
      fx: { ability: { h_multi: 170 } },
      note: '2026-12-31 新版 SO：LegendaryShoulder8_CenterDamage（EquipmentEffect_AbilityCenterDamage）Ability=HunterHeavyAttack2(67461)、HalfAngle=5、DamageBonus=1.7。按「多重射击技能伤害 +170%」汇总；旧数据 +60% 且误挂不存在的 h_barrage，不能命中 h_multi。' }
  ];

  /* ---------------------------------------------------------------- 词缀表 (ilvl 700 传奇) */
  const AFFIXES = {
    stat: {
      str: { name: '力量', v: 56, slots: 'all', class: ['warrior'] },
      dex: { name: '敏捷', v: 56, slots: 'all', class: ['hunter', 'monk'] },
      int: { name: '智力', v: 56, slots: 'all', class: ['sorcerer'] },
      cc: { name: '暴击率', v: 8.9, slots: ['ring', 'neck', 'gloves'], pct: 1 },
      cd: { name: '暴击伤害', v: 67.2, slots: ['weapon', 'ring', 'neck', 'gloves'], pct: 1 },
      as: { name: '攻击速度', v: 16.8, slots: ['weapon', 'belt', 'ring', 'neck', 'gloves'], pct: 1 },
      maxHealth: { name: '最大生命', v: 504, slots: ['helm', 'chest', 'pants', 'boots', 'belt', 'shoulder'] },
      manaMax: { name: '最大法力', v: 56, slots: ['helm', 'ring', 'gloves'] }
    },
    dmg: {
      damage: { name: '伤害', v: 34, slots: ['weapon', 'gloves'], flat: 1 },
      all: { name: '全伤害', v: 44.8, slots: ['ring', 'neck'], pct: 1 },
      physical: { name: '物理伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'physical' },
      fire: { name: '火焰伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'fire' },
      cold: { name: '冰霜伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'cold' },
      lightning: { name: '闪电伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'lightning' },
      poison: { name: '毒素伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'poison' },
      arcane: { name: '奥术伤害', v: 89.6, slots: ['weapon', 'ring', 'neck'], pct: 1, ele: 'arcane' },
      basic: { name: '基础攻击伤害', v: 78.4, slots: ['weapon', 'neck'], pct: 1, type: 'basic' },
      strong: { name: '强力攻击伤害', v: 78.4, slots: ['weapon', 'neck'], pct: 1, type: 'strong' },
      special: { name: '特殊技能伤害', v: 89.6, slots: ['weapon', 'chest'], pct: 1, type: 'special' },
      dot: { name: '持续伤害', v: 112, slots: ['weapon'], pct: 1, dot: 1 },
      vsHealthy: { name: '对健康目标', v: 112, slots: ['weapon', 'chest', 'neck'], pct: 1, vs: 'healthy' },
      vsInjured: { name: '对受伤目标', v: 112, slots: ['weapon', 'chest', 'neck'], pct: 1, vs: 'injured' },
      vsSlowed: { name: '对减速目标', v: 112, slots: ['weapon', 'neck'], pct: 1, vs: 'slowed' },
      vsImmobilized: { name: '对定身目标', v: 112, slots: ['weapon'], pct: 1, vs: 'immobilized' },
      vsElite: { name: '对精英/Boss', v: 112, slots: ['weapon', 'neck'], pct: 1, vs: 'elite' },
      vsVulnerable: { name: '对易伤目标', v: 112, slots: ['weapon', 'ring', 'neck'], pct: 1, vs: 'vulnerable' },
      vsBleeding: { name: '对流血目标', v: 112, slots: ['weapon'], pct: 1, vs: 'bleeding' },
      vsPoisoned: { name: '对中毒目标', v: 112, slots: ['weapon'], pct: 1, vs: 'poisoned' },
      vsBurning: { name: '对燃烧目标', v: 112, slots: ['weapon'], pct: 1, vs: 'burning' },
      vsDistant: { name: '对远处目标', v: 112, slots: ['weapon'], pct: 1, vs: 'distant' }
    },
    util: {
      cdr: { name: '冷却缩减', v: 11.2, slots: ['helm', 'belt', 'neck', 'gloves', 'shoulder'], pct: 1 },
      costRed: { name: '法力消耗降低', v: 11.2, slots: ['boots', 'belt', 'gloves'], pct: 1 }
    }
  };

  /* ---------------------------------------------------------------- 敌人预设 */
  /* ---------------------------------------------------------------- 遭遇模型
     覆盖率不是"触发概率"，是"目标处于该状态的时间占比"。
     数值按击杀节奏推导：击杀越短，健康段越接近 100%、受伤段越接近 0；
     远程职业在目标来不及贴脸时能吃到"远处"，近战基本为 0。
     只用于周期期望与秒伤；单跳伤害按"这一发命中时的瞬时状态"直接取 0/1，不要用这里的覆盖率。
  */
  const CLASS_RANGE = { warrior: 'melee', sorcerer: 'ranged', hunter: 'ranged', monk: 'melee' };

  const ENCOUNTERS = [
    {
      id: 'trash', name: '单个小怪', tag: '秒杀 · 1–2 秒',
      hp: 55000, elite: false, count: 1, diff: 1,
      melee:  { distant: 0,   healthy: 100, injured: 0,  vuln: 35, slow: 0,  immob: 0 },
      ranged: { distant: 100, healthy: 100, injured: 0,  vuln: 35, slow: 0,  immob: 0 },
      why: {
        distant: '落地即死，远程来不及被贴脸 → 全程算远处；近战本就贴身，吃不到',
        healthy: '满血开打、一两下带走，伤害全落在健康段',
        injured: '没有残血阶段',
        vuln: '易伤要预铺，秒杀只吃到一次窗口，按 1/3 估'
      },
      note: '刷小怪口径。击杀短于易伤持续时间（3s）时，覆盖率由“是否先手上易伤”决定，不由持续时间决定。'
    },
    {
      id: 'elite', name: '精英怪', tag: '持续 · 5–10 秒',
      hp: 165000, elite: true, count: 1, diff: 6,
      melee:  { distant: 0, healthy: 20, injured: 25, vuln: 30, slow: 15, immob: 0 },
      ranged: { distant: 5, healthy: 20, injured: 25, vuln: 30, slow: 15, immob: 0 },
      why: {
        distant: '精英会快速贴近，只有开场几秒算远处 → 5%；近战 0',
        healthy: '血量够厚、DPS 平稳，前 30% 血约占总时长 1/4，取 20%',
        injured: '后 30% 血同理，取 25%',
        vuln: '3 秒易伤对上 5~10 秒击杀，可控覆盖约 1/3',
        slow: '减速技能有 CD，非全程；定身对精英多数抵抗，记 0'
      },
      note: '精英默认带 ×3 生命 / ×1.5 伤害；若要按噩梦难度算，把难度切到噩梦。'
    },
    {
      id: 'boss', name: '区域首领', tag: '长战 · 20 秒以上',
      hp: 2400000, elite: true, count: 1, diff: 6,
      melee:  { distant: 0, healthy: 15, injured: 25, vuln: 45, slow: 20, immob: 0 },
      ranged: { distant: 5, healthy: 15, injured: 25, vuln: 45, slow: 20, immob: 0 },
      why: {
        distant: '首领有位移与突进，远程也只有开场一小段算远处 → 5%',
        healthy: '长战里血量线性下降，健康段≈15%（爆发前置会更高）',
        injured: '收尾阶段同理 ≈25%',
        vuln: '长战里易伤能稳定续，按 45% 估',
        slow: '减速常驻但被抗性削减；定身免疫，记 0'
      },
      note: '长战口径。若你的构筑靠爆发秒阶段，健康段会显著高于 15%，手动调高。'
    },
    {
      id: 'pack', name: '群怪 6 只', tag: 'AOE · 同屏',
      hp: 55000, elite: false, count: 6, diff: 1,
      melee:  { distant: 0,  healthy: 50, injured: 20, vuln: 50, slow: 25, immob: 10 },
      ranged: { distant: 60, healthy: 50, injured: 20, vuln: 50, slow: 25, immob: 10 },
      why: {
        distant: '远程站在外圈能覆盖大半目标 → 60%；近战被围住，基本 0',
        healthy: '一群怪先被 AOE 磨血，健康段/受伤段各半',
        injured: '先死的几只走完受伤段，取 20%',
        vuln: '多目标时易伤技能命中率更高 → 50%',
        slow: '寒冰/减速类 AOE 覆盖较高；定身靠控制链，取 10%'
      },
      note: '群怪口径。AOE 技能按最多 6 个目标结算，单体技能仍只打 1 个。'
    },
    {
      id: 'dummy', name: '木桩', tag: '无限血 · 不动',
      hp: 50000000, elite: true, count: 1, diff: 1,
      melee:  { distant: 0,   healthy: 100, injured: 0, vuln: 60, slow: 0, immob: 0 },
      ranged: { distant: 100, healthy: 100, injured: 0, vuln: 60, slow: 0, immob: 0 },
      why: {
        distant: '木桩不移动：远程全程保持最远距离 → 100%；近战贴脸打，吃不到',
        healthy: '木桩血量视为无限，永远处于健康段',
        injured: '永远打不到 70% 以下，记 0',
        vuln: '站桩可以稳定续易伤，按 60% 估'
      },
      note: '标准站桩口径，用来横向比构筑，不代表任何实战场景的绝对秒伤。'
    }
  ];

  const ENEMIES = [
    { id: 'mob', name: '普通怪群 (L70)', hp: 55000, elite: false, count: 6, note: '成堆小怪，AOE 收益最高' },
    { id: 'elite', name: '精英怪 (L70)', hp: 165000, elite: true, count: 1,
      note: '真源 EliteHealthMultiplier=3.0，与 55000×3 吻合（证据：逆向 SO 直出）' },
    { id: 'boss', name: '区域首领 (L70)', hp: 2399220, elite: true, count: 1,
      note: '远古橡木树精 BigTreant：新版 Enemy.json pathid 69356 BaseMaxHealth=6000（SO 直出），× Lv70 系数 399.87 = 2,399,220。' +
        '身份与血量来自 truth/map-enemies.json 的 CorruptForest7 首领槽位，数值与 truth/bosses.json、truth/enemies.json 对拍。证据等级：逆向 SO 直出' },
    { id: 'world_hydra', name: '世界首领 · 许德拉', hp: 35988300, elite: true, count: 1,
      note: '2026-12-31 补丁世界首领（普通难度）。= 150,000 × 399.87（Lv70 系数）× 0.6（MapData 生命倍率 0.6/3.6/24）。' +
        '新版 Enemy.json pathid 69337，Abilities 反查确认 WorldBossHydra；证据等级：基数、等级系数、难度系数均来自真源（claims E03）' },
    { id: 'world', name: '世界首领 · 南瓜王', hp: 59980500, elite: true, count: 1,
      note: '过往世界首领回放（普通难度）。新版真源 = 150,000 × 399.87（Lv70 系数）× 1.0（2026-12-31 MapData 生命倍率 1/6/40）。' +
        '基数 150,000 是 SO 直出（新版 Enemy.json pid69353，Abilities 反查 WorldBossPumpkin）。' +
        '证据等级：基数与难度系数均逆向 SO 直出（claims E06）' },
    { id: 'world_leviathan', name: '世界首领 · 深渊利维坦', hp: 65978550, elite: true, count: 1,
      note: '过往世界首领回放（普通难度）。新版真源 = 150,000 × 399.87 × 1.1（2026-12-31 MapData 生命倍率 1.1/6.6/44）。' +
        '基数 150,000 是 SO 直出（新版 Enemy.json pid69304，技能反查确认 WorldBossLeviathan）。' +
        '证据等级：基数与难度系数均逆向 SO 直出（claims E06）' },
    { id: 'rift', name: '秘境首领 (高层)', hp: 15994800, elite: true, count: 1,
      note: '= 40,000 × 399.87（Lv70 系数 = 1.12²⁹×1.08²⁰×1.06²⁰）≈ 16.0M；秘境出生时该值会被 MythicBossBaseHP 5000 覆盖，此处仅为无 run plan 兜底（G-08）' }
  ];

  /* 药水 / 附魔（1.2.0）。真源：ItemData.json 里 Type=2 且 BuffCategory=1 的 14 条，
     BuffEffect.pathID 指向 StatusEffectData，其 _managedRefs 内 StatModifierBehavior
     .Modifiers[]{ Stat, Type:0(加法), Value.Base }，Stat 编号见 docs/02-属性系统与枚举。
     附魔 = 48 小时长时增益（Duration 172800s），占战斗/辅助药水位；药剂 = 60 分钟（3600s）。
     1.2.0 起两者都 PersistAcrossSessions=true，死亡不再掉增益。
     ★ 只有影响伤害/出手的 10 条进模型；纯收益类（经验/金币/掉率附魔）不进 DPS。 */
  const CONSUMABLES = [
    // ── 战斗位 · 附魔（1.2.0 新增，魔方制造）──
    { id: 'ench_hunt', name: '附魔 · 狩猎', slot: 'combat', kind: 'enchant', dur: 172800,
      so: 'EliteDamagePotion1 5265 · Stat 32 DamageVsElite',
      text: '对精英与首领伤害 +70%', stats: { 'vs.elite': 70 } },
    { id: 'ench_might', name: '附魔 · 威能', slot: 'combat', kind: 'enchant', dur: 172800,
      so: 'StrongAttackPotion1 5269 · Stat 34 StrongAttackDamage',
      text: '强力攻击伤害 +80%', stats: { strong: 80 } },
    { id: 'ench_smash', name: '附魔 · 猛击', slot: 'combat', kind: 'enchant', dur: 172800,
      so: 'BasicAttackPotion1 5264 · Stat 6 AttackSpeed',
      text: '攻击速度 +35%', stats: { as: 35 } },
    // ── 战斗位 · 药剂 ──
    { id: 'pot_crit1', name: '药剂 · 暴击率 +5%', slot: 'combat', kind: 'potion', dur: 3600,
      so: 'CritPotion1 65727 · Stat 4 CritChance', text: '暴击率 +5 个百分点', stats: { cc: 5 } },
    { id: 'pot_crit2', name: '药剂 · 暴击率 +10%', slot: 'combat', kind: 'potion', dur: 3600,
      so: 'CritPotion2 65728 · Stat 4 CritChance', text: '暴击率 +10 个百分点', stats: { cc: 10 } },
    { id: 'pot_as1', name: '药剂 · 攻速 +10%', slot: 'combat', kind: 'potion', dur: 3600,
      so: 'AttackSpeedPotion1 65723 · Stat 6 AttackSpeed', text: '攻击速度 +10%', stats: { as: 10 } },
    { id: 'pot_as2', name: '药剂 · 攻速 +20%', slot: 'combat', kind: 'potion', dur: 3600,
      so: 'AttackSpeedPotion2 65724 · Stat 6 AttackSpeed', text: '攻击速度 +20%', stats: { as: 20 } },
    { id: 'pot_hunt', name: '药剂 · 对精英 +20%', slot: 'combat', kind: 'potion', dur: 3600,
      so: 'CrimsonHuntPotion 65726 · Stat 32 DamageVsElite', text: '对精英敌人伤害 +20%', stats: { 'vs.elite': 20 } },
    // ── 辅助位 · 药剂（只影响生存/循环，不影响单跳伤害）──
    { id: 'pot_cdr', name: '药剂 · 冷却 −10%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'FrostmindPotion 65731 · Stat 13 CooldownReduction', text: '冷却缩减 +10%', stats: { cdr: 10 } },
    { id: 'pot_mana', name: '药剂 · 蓝耗 −10%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'StormheartPotion 65737 · Stat 37 ManaCostReduction', text: '法力消耗缩减 +10%', stats: { costRed: 10 } },
    { id: 'pot_dodge', name: '药剂 · 闪避 +5%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'DodgePotion1 65729 · Stat 22 Dodge', text: '闪避率 +5 个百分点', stats: { dodge: 5 } },
    { id: 'pot_armor', name: '药剂 · 护甲 +20%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'ArmorPotion1 65722 · Stat 44 ArmorPercent', text: '护甲 +20%', stats: {} },
    { id: 'pot_health', name: '药剂 · 生命 +15%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'CinderbloodPotion 65725 · Stat 42 MaxHealthPercent', text: '最大生命 +15%', stats: {} },
    { id: 'pot_mres', name: '药剂 · 魔抗 +20%', slot: 'util', kind: 'potion', dur: 3600,
      so: 'WyrmwardPotion 65747 · Stat 59 MagicResistPercent', text: '魔法抗性 +20%', stats: {} }
  ];

  const PATCHES = [
    { v: '2026-12-31 补丁', d: '2026-12-31', items: [
      'SO 真源随 Steam buildid 27797180 重抽：新增精通账号系统、14 条 ItemData 和 7 张地图；角色面板伤害计算暂不纳入尚未证实注入点的账号级加成',
      '世界首领许德拉上线：普通难度血量 150,000×399.87×0.6=35,988,300；南瓜王、利维坦倍率同步为新版 MapData（1/6/40、1.1/6.6/44），作为过往世界首领回放',
      '新传奇典狱长之戒/远古·典狱长之戒按控制（眩晕/定身）与减速条件接入：控制 +70%/+100%、减速 +35%/+50%，与既有条件增伤同池加权；猎人毒牙/星界箭袋、术士炼狱盟约新增真实效果，已确定的数值与描述进入真源，未证实的触发行为不编造公式',
      '修正多项手写旧接线：火元素寿命 12→15 秒（15 跳）；神射肩甲 +60%→新版 SO +170%，与狼之饥渴均改挂实际多重射击 h_multi。套装新版减伤只记录为承伤属性 takenDR，本伤害引擎不消费，不能当作已计入输出',
      '掉落池、英雄图（含 SnowHillHeroic）、烈焰光环与敌人/首领身份随新版 SO 重生成；旧指纹、旧 pathID 和旧 RNG 偏移只保留作历史证据'
    ] },
    { v: '1.2.0', d: '2026-12-01', items: [
      '赛季 3：深渊利维坦世界首领（普通/噩梦/地狱难度，至 12-15）+ 4 件新传奇（每职业 1 件）+ 新仆从',
      '新英雄图「塔赞荒漠」（精英 L70 波次 + 沙暴鹰后与恐惧沙曼提科拉 2 BOSS），取代王者之林',
      '魔方新增附魔（48 小时长时增益，占战斗/辅助药水位）：狩猎 +70% 精英与 BOSS 伤害、威能 +80% 强力攻击伤害、猛击 +35% 攻速、洞察 +40% 经验、财富 +50% 金币、发现 +50% 物品掉落',
      '魔方新配方：3 件远古神圣合成 1 件远古神圣；符文套装转化 9→6 件；转化金币 10 万→8 万 / 20 万→15 万 / 50 万→45 万',
      '神器：火山口印戒（烈焰斩暴击 +200% 伤害）、烬心束带（触发率 60%、地面燃烧 3 秒、每秒 75% 该次暴击伤害）、碎霜护手（冰霜新星叠碎霜，目标受冰霜伤 +25%/3s）、雷印手套（神圣法球暴击必挂易伤）、神射肩甲（多重射击中轴线 +60%）',
      '战士：火山之怒 2 件强力攻击 +100%→+50%；4 件灼烧目标 +100%→+250% 更多伤害；6 件怒气护盾暴伤 +50%→+250%；山岳之重 4 件裂地击 CD -0.8s→-1s；6 件碎骨暴伤 +250%→+350%；熔岩之力强力加成改独立乘区（+25%，每级 +4.67%）',
      '猎人：星界箭袋 6 件每第 3 次多重射击发射星界箭矢（暴击伤害 3 倍→4 倍）；毒伤重复施加改取最强一次',
      '法师：冰陨浩劫 6 件冰陨石 2 倍→2.5 倍伤害；秘法冰霜新星施加碎霜',
      '武僧：九天轮 6 件神圣法球爆发 300%→450% 武器伤害并施加[恍惚]；天穹汇聚 4 件引导减伤 25%→35%、6 件每脉冲耗蓝 65→30、每 1% 剩余法力伤害 +2%→+4%；玉脉 6 件气功弹 +400%→+550% 伤害',
      '狂暴：闪电暴击 50% 几率叠 1 层静电，或 50% 几率消耗 1 层引落落雷（造成该次暴击伤害 300% 的闪电伤害）',
      '旋风：引导类技能每跳可获得 1 层清算'
    ] },
    { v: '1.1.11a', d: '2026-11-12', items: ['修复材料/统计页签与祖母之弓描述'] },
    { v: '1.1.11', d: '2026-11-12', items: ['蓄势待发 +30%→+80%', '横扫基础 50%→70%，每级 2.5%→3%', '出血重做：每点 +10% 流血伤害', '毒伤每跳 75%→100%', '新增 7 套符文、8 件传奇、3 件神圣', '仆从强化：+5 技能等级（48 小时）'] },
    { v: '1.1.0', d: '2026-10-29', items: ['世界首领系统', '仆从养成', '护体真气重做：每 3 秒 500% 法力护盾', '破绽连击：5 层破绽→易伤'] },
    { v: '1.0.3', d: '2026-10-15', items: ['12 件传奇与黑雾版本', '符文套装掉率提升', '优秀→稀有符文转化率 100%'] },
    { v: '1.0.2b', d: '2026-10-13', items: ['减伤与元素抗性上限 90%', '冷却缩减上限 85%→80%'] }
  ];

  /* === GENERATED:skill-geom-start — 由 tools/build-skill-cycles.mjs 从 truth/skill-cycles.json 生成，勿手改 === */
  const SKILL_GEOM = {
    w_val: { targeting: 0, range: 1, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_flame: { targeting: 0, range: 1, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.8, standingUponCast: true },
    w_shout: { targeting: 1, range: 5, aoe: 5, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_cleave: { targeting: 3, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_shield: { targeting: 1, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_half: { targeting: 0, range: 7, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 1, standingUponCast: true },
    w_hook: { targeting: 0, range: 8, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.9, standingUponCast: true },
    w_blood: { targeting: 0, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_earth: { targeting: 3, range: 3, aoe: 4, cone: 60, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    w_whirl: { targeting: 4, range: 2.5, aoe: 3, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_thorn: { targeting: 1, range: 1, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_steady: { targeting: 0, range: 1, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    w_molten: { targeting: 1, range: 1, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    w_rend: { targeting: 4, range: 1.5, aoe: 2.5, cone: 0, lineW: 0, targetCount: 1, standing: 1, standingUponCast: true },
    s_fireball: { targeting: 0, range: 8.5, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.4, standingUponCast: true },
    s_breath: { targeting: 9, range: 8.5, aoe: 0, cone: 50, lineW: 0.7, targetCount: 1, standing: 0.5, standingUponCast: true },
    s_nova: { targeting: 2, range: 4.5, aoe: 6, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    s_ice: { targeting: 0, range: 8.5, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.4, standingUponCast: true },
    s_elemental: { targeting: 1, range: 4, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    s_icemeteor: { targeting: 0, range: 11.5, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 1, standingUponCast: true },
    s_iceblock: { targeting: 0, range: 2, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    s_electro: { targeting: 3, range: 3.5, aoe: 0, cone: 50, lineW: 0, targetCount: 1, standing: 0.4, standingUponCast: true },
    s_meteor: { targeting: 0, range: 11.5, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    s_storm: { targeting: 4, range: 10, aoe: 14, cone: 60, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    s_aura: { targeting: 1, range: 13, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    s_flamelight: { targeting: 5, range: 8, aoe: 0, cone: 50, lineW: 0, targetCount: 1, standing: 0.4, standingUponCast: true },
    s_cloud: { targeting: 0, range: 11, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    s_frostbeam: { targeting: 0, range: 10, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 3.25, standingUponCast: true },
    h_poison: { targeting: 0, range: 10, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_steady: { targeting: 0, range: 11, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.7, standingUponCast: true },
    h_trap: { targeting: 0, range: 12, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_bomb: { targeting: 5, range: 9, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_shock: { targeting: 2, range: 4.5, aoe: 8, cone: 160, lineW: 0, targetCount: 1, standing: 1, standingUponCast: true },
    h_multi: { targeting: 3, range: 10, aoe: 0, cone: 45, lineW: 0, targetCount: 1, standing: 0.6, standingUponCast: true },
    h_flare: { targeting: 0, range: 11, aoe: 5, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    h_knife: { targeting: 4, range: 8, aoe: 30, cone: 160, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_arrowstorm: { targeting: 0, range: 11.5, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 1, standingUponCast: true },
    h_rapid: { targeting: 0, range: 10, aoe: 0, cone: 45, lineW: 0, targetCount: 1, standing: 2, standingUponCast: true },
    h_phantom: { targeting: 1, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    h_twin: { targeting: 4, range: 10, aoe: 30, cone: 160, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_arctrap: { targeting: 0, range: 12, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.3, standingUponCast: true },
    h_venom: { targeting: 0, range: 10, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    m_three: { targeting: 0, range: 1.8, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    m_judgment: { targeting: 0, range: 1.8, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 1.2, standingUponCast: true },
    m_orbs: { targeting: 1, range: 2.5, aoe: 2, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    m_fist: { targeting: 0, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    m_stream: { targeting: 1, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    m_lunge: { targeting: 9, range: 4, aoe: 0, cone: 0, lineW: 1.6, targetCount: 1, standing: 0.8, standingUponCast: true },
    m_charge: { targeting: 0, range: 8, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    m_seismic: { targeting: 0, range: 1.8, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    m_twin: { targeting: 1, range: 4, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: true },
    m_staff: { targeting: 5, range: 2.5, aoe: 2.5, cone: 0, lineW: 0, targetCount: 1, standing: 0.75, standingUponCast: true },
    m_wind: { targeting: 1, range: 1, aoe: 0, cone: 160, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    m_chi: { targeting: 0, range: 4, aoe: 0, cone: 0, lineW: 0, targetCount: 1, standing: 0.5, standingUponCast: false },
    m_thunder: { targeting: 4, range: 2.8, aoe: 1.8, cone: 0, lineW: 0, targetCount: 1, standing: 3, standingUponCast: true },
    m_palms: { targeting: 3, range: 2.4, aoe: 0, cone: 190, lineW: 0, targetCount: 1, standing: 0.8, standingUponCast: true }
  };
  /* === GENERATED:skill-geom-end === */

  return { VERSION, ELEMENTS, CLASSES, MINIONS, LEGENDARIES, AFFIXES, ENEMIES, ENCOUNTERS, CLASS_RANGE, PATCHES, MECHANICS, TALENT_STRUCT, SKILL_GEOM, CONSUMABLES, RARITY, ITEMIZATION,
    GEMS: { GRADES: GEM_GRADES, FAMILIES: GEM_FAMILIES, SLOT_TYPE: GEM_SLOT_TYPE, SLOT_CAP: GEM_SLOT_CAP, CONFIG: GEM_CONFIG, KEY_TO_SLOT: GEM_KEY_TO_SLOT, name: gemName } };
})();
