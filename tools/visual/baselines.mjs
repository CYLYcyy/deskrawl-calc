// 视觉基线映射（唯一清单）：视觉门禁与交付资产门禁共用，防止参考图被静默删除。
export const WEB_ROUTES = ['plan', 'diagnose/overview', 'diagnose/timeline', 'diagnose/states', 'diagnose/single', 'compare', 'allocate', 'optimize', 'verify'];
export const WEB_REF = {
  plan: 'web-方案中心-逐板块',
  'diagnose/overview': 'web-诊断台-总览',
  'diagnose/timeline': 'web-伤害答疑-2',
  'diagnose/states': 'web-伤害答疑-1',
  'diagnose/single': 'web-伤害答疑-3',
  compare: 'web-装备取舍-1',
  allocate: 'web-天赋节点-1',
  optimize: 'web-约束最优-1',
  verify: 'web-伤害答疑-4',
};
export const REF = { web: WEB_REF, wpf: WEB_REF };
export const WPF_ROUTES = WEB_ROUTES.slice();
