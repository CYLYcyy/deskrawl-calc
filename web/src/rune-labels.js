/* Deskrawl Lab Web 2.0 · rune-labels.js
 * 符文属性键 → 中文标签（唯一映射表）。数据来自 engine/runes.js 的 RUNES[*].stat。
 * 只做展示标签，不做任何数值计算；数值口径仍只认 engine/runes.js 的 runeEffects。
 */
(function () {
  'use strict';
  var DL = (window.DL = window.DL || {});

  var RUNE_STAT_LABEL = {
    str: '力量', dex: '敏捷', int: '智力', cc: '暴击率', cd: '暴伤', as: '攻速',
    all: '全伤', physical: '物理伤', fire: '火伤', cold: '冰伤', lightning: '雷伤', poison: '毒伤', arcane: '奥术伤',
    cdr: '冷却', manaMax: '法力上限', manaRegen: '回蓝', flatDmg: '平伤', dot: '持续伤害',
    basic: '普攻伤害', strong: '强力伤害', special: '特殊伤害', aoe: '范围伤害',
    maxHealth: '生命上限', hpPct: '生命 %', armor: '护甲', armorPct: '护甲 %',
    magicResist: '魔抗', magicResistPct: '魔抗 %', moveSpeed: '移速', potionFind: '药水掉落',
    lifeOnHit: '击中回复', healingReceived: '受疗效果', thorns: '荆棘', dodge: '闪避',
    critDR: '暴击减免', goldFind: '金币获取', magicFind: '魔法装备'
  };
  var RUNE_VS_LABEL = {
    elite: '精英', vulnerable: '易伤', healthy: '健康', injured: '受伤', slowed: '减速',
    immobilized: '定身', bleeding: '流血', poisoned: '中毒', burning: '燃烧', distant: '远处'
  };

  function runeStatLabel(k) {
    if (RUNE_STAT_LABEL[k]) return RUNE_STAT_LABEL[k];
    if (k && k.indexOf('vs.') === 0) return '对' + (RUNE_VS_LABEL[k.slice(3)] || k.slice(3));
    // 数据里偶尔会漏出 StatType 数字键（如 stat22）：用真源词条名兜底，绝不把机器键甩给用户。
    var m = /^stat(\d+)$/.exec(k || '');
    if (m) {
      var names = (window.AffixMath && window.AffixMath.STAT_NAMES) || {};
      if (names[m[1]]) return names[m[1]];
    }
    return k; // 仍未收录的保留原键，不猜含义
  }

  DL.runeLabels = { stat: RUNE_STAT_LABEL, vs: RUNE_VS_LABEL, label: runeStatLabel };
})();
