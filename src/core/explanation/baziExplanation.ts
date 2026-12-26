import { findBaziRule } from '../../data/baziRules';
import type {
  BaziAnalysis,
  ExplanationBundle,
  ExplanationItem,
  HiddenStemRole,
  PillarKey,
} from '../../types';
import { summarizeTenGodsByPillar } from '../bazi/tenGods';

const PILLAR_LABELS: Record<PillarKey, string> = {
  year: '年柱',
  month: '月柱',
  day: '日柱',
  hour: '时柱',
};

const HIDDEN_ROLE_LABELS: Record<HiddenStemRole, string> = {
  main: '主气',
  middle: '中气',
  residual: '余气',
};

function unique(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function referencesFor(ruleIds: readonly string[]): string[] {
  return unique(ruleIds.flatMap((ruleId) =>
    findBaziRule(ruleId)?.references.map(({ work, chapter }) =>
      chapter ? `${work} · ${chapter}` : work) ?? []));
}

function withRuleContext(item: ExplanationItem): ExplanationItem {
  const ruleIds = unique(item.ruleIds ?? []);
  const references = referencesFor(ruleIds);
  return {
    ...item,
    ...(ruleIds.length ? { ruleIds } : {}),
    ...(references.length ? { references } : {}),
  };
}

function hiddenStemDetail(analysis: BaziAnalysis): string {
  return (Object.entries(analysis.pillars) as [PillarKey, BaziAnalysis['pillars'][PillarKey]][])
    .map(([pillar, detail]) =>
      `${PILLAR_LABELS[pillar]}：${detail.hiddenStems.map(({ stem, element, role }) =>
        `${stem}${element}（${HIDDEN_ROLE_LABELS[role]}）`).join('、')}`)
    .join('\n');
}

export function createBaziExplanationBundle(
  analysis: BaziAnalysis,
): ExplanationBundle {
  const tendencies = analysis.namingTendencies ?? [];
  const topTendencies = tendencies.slice(0, 2);
  const strengthRuleIds = unique([
    ...(analysis.strengthRuleIds ?? []),
    ...(analysis.strengthBreakdown?.evidence.flatMap(({ ruleIds }) => ruleIds) ?? []),
  ]);
  const tendencyRuleIds = unique(tendencies.flatMap(({ ruleIds = [] }) => ruleIds));
  const ordinary: ExplanationItem[] = [
    withRuleContext({
      id: 'bazi-structure-overview',
      title: '结构概览',
      summary: analysis.strength
        ? `日主为${analysis.dayMaster.stem}${analysis.dayMaster.element}（${analysis.dayMaster.yinYang}），生于${analysis.monthCommand}月，综合月令、通根与生克气势判为「${analysis.strength}」。`
        : `日主为${analysis.dayMaster.stem}${analysis.dayMaster.element}，月令为${analysis.monthCommand}。`,
      detail: analysis.strengthReason,
      ruleIds: strengthRuleIds,
      level: 'info',
    }),
    ...(analysis.specialPattern
      ? [
          withRuleContext({
            id: 'bazi-special-pattern-notice',
            title: `特殊格局提示 · ${analysis.specialPattern.name}`,
            summary: analysis.specialPattern.summary,
            detail: analysis.specialPattern.detail,
            ruleIds: analysis.specialPattern.ruleIds,
            level: 'warning' as const,
          }),
        ]
      : []),
    withRuleContext({
      id: 'bazi-climate-overview',
      title: '寒暖燥湿调候',
      summary: analysis.tiaohou
        ? analysis.tiaohou.suppressedByStructure
          ? `全局节候气势${analysis.tiaohou.climate}；虽节候本宜见${analysis.tiaohou.favoredElements.join('、')}，但受扶抑或特殊格局大势所限，起名不强行逆势拉高该行。`
          : `全局节候气势${analysis.tiaohou.climate}；${analysis.tiaohou.favoredElements.length
            ? `起名可兼顾${analysis.tiaohou.favoredElements.join('、')}以润局调候`
            : '寒暖燥湿适中，无需额外调候加权'}。`
        : '当前未生成调候结论。',
      detail: analysis.tiaohou?.reason,
      ruleIds: analysis.tiaohou?.ruleIds,
      level: 'info',
    }),
    withRuleContext({
      id: 'bazi-element-direction',
      title: '五行调节方向',
      summary: topTendencies.length
        ? `起名可优先关注${topTendencies.map(({ element, level }) => `${element}（${level}星）`).join('、')}，兼顾音形义与全名自然度综合择字。`
        : '尚未生成起名五行方向。',
      detail: topTendencies.map(({ element, relation, reason }) => `${element}（${relation}）：${reason}`).join('\n') || undefined,
      ruleIds: tendencyRuleIds,
      level: 'positive',
    }),
    {
      id: 'bazi-explanation-boundary',
      title: '解释边界',
      summary: '本分析立足子平传统干支结构与起名平衡参考，不推断个人性格、人生际遇或吉凶祸福。',
      detail: '五行倾向用于辅助汉字筛选，不等同于唯一喜用神定论，也不会将表层“缺某一行”机械等同于名字必须硬补。',
      level: 'warning',
    },
  ];

  const professional: ExplanationItem[] = [
    {
      id: 'bazi-day-master',
      title: '日主（元神）',
      summary: `${analysis.dayMaster.stem}${analysis.dayMaster.element}（${analysis.dayMaster.yinYang}${analysis.dayMaster.element}）。`,
      detail: '子平法以日柱天干代表命主自身，四柱十神、生扶与克泄耗均以日主为基准推演。',
      level: 'info',
    },
    withRuleContext({
      id: 'bazi-month-command',
      title: '月令提纲',
      summary: `${analysis.monthCommand}月令，月支本气五行为${analysis.pillars.month.branchElement}。`,
      detail: '月令司四时休旺之权，为判断强弱与寒暖的首要提纲，同时须合参通根、透干、邻冲与燥湿实况。',
      ruleIds: ['bazi.month-command.priority'],
      level: 'info',
    }),
    withRuleContext({
      id: 'bazi-hidden-stems',
      title: '地支藏干（本气 / 中气 / 余气）',
      summary: '四柱地支所藏人元按主气、中气、余气分层保留，用作通根与支藏十神依据。',
      detail: hiddenStemDetail(analysis),
      ruleIds: ['bazi.hidden-stems.roles'],
      level: 'info',
    }),
    withRuleContext({
      id: 'bazi-strength-evidence',
      title: '旺衰证据明细',
      summary: analysis.strengthBreakdown
        ? `生扶力量 ${analysis.strengthBreakdown.supportScore}，克泄耗力量 ${analysis.strengthBreakdown.weakenScore}，净差 ${analysis.strengthBreakdown.netScore}（判为${analysis.strength ?? '待定'}）。`
        : '当前没有完整旺衰证据。',
      detail: analysis.strengthBreakdown?.evidence
        .map(
          ({ effect, level, reason }) =>
            `[${effect === 'support' ? `生扶 +${level}` : effect === 'weaken' ? `克泄 -${level}` : `中性 ${level}`}] ${reason}`,
        )
        .join('\n'),
      ruleIds: strengthRuleIds,
      level: 'info',
    }),
    ...(analysis.specialPattern
      ? [
          withRuleContext({
            id: 'bazi-special-pattern',
            title: `特殊格局研判 · ${analysis.specialPattern.name}`,
            summary: analysis.specialPattern.summary,
            detail: analysis.specialPattern.detail,
            ruleIds: analysis.specialPattern.ruleIds,
            level: 'warning' as const,
          }),
        ]
      : []),
    withRuleContext({
      id: 'bazi-tiaohou',
      title: '寒暖燥湿调候',
      summary: analysis.tiaohou
        ? analysis.tiaohou.suppressedByStructure
          ? `节候气势「${analysis.tiaohou.climate}」（受扶抑/格局大势制约，起名不强行逆势拉高${analysis.tiaohou.favoredElements.join('、')}行）。`
          : `节候与全局寒暖判为「${analysis.tiaohou.climate}」，对起名五行倾向最多微调 ${analysis.tiaohou.adjustment} 档。`
        : '当前未生成调候结论。',
      detail: analysis.tiaohou?.reason,
      ruleIds: analysis.tiaohou?.ruleIds,
      level: 'info',
    }),
  ];

  if (analysis.tenGods?.length) {
    professional.push(withRuleContext({
      id: 'bazi-ten-gods',
      title: '十神结构',
      summary: `共识别 ${analysis.tenGods.length} 项天干与藏干十神关系（仅作传统生克结构说明，不作现实吉凶推断）。`,
      detail: summarizeTenGodsByPillar(analysis.tenGods, analysis.dayMaster.stem).join('\n'),
      ruleIds: analysis.tenGods.flatMap(({ ruleIds }) => ruleIds),
      level: 'info',
    }));
  }
  if (analysis.relations?.length) {
    professional.push(withRuleContext({
      id: 'bazi-relations',
      title: '干支合冲刑害结构',
      summary: `共识别 ${analysis.relations.length} 项四柱可见干支关系（仅作盘面结构记录，不妄断合化真假或吉凶）。`,
      detail: analysis.relations
        .map(({ explanation }) => explanation.replace(/。仅记录结构.*$/, '。'))
        .join('\n'),
      ruleIds: analysis.relations.map(({ ruleId }) => ruleId),
      level: 'info',
    }));
  }
  professional.push(withRuleContext({
    id: 'bazi-naming-tendencies',
    title: '五行调节方向',
    summary: tendencies.map(({ element, level, relation }) =>
      `${element}${level}星（${relation}）`).join(' · ') || '尚未生成起名五行方向。',
    detail: tendencies
      .map(({ element, level, relation, evidenceScore, reason }) =>
        `${element}（${level}/5星 · ${relation} · 局中强度 ${evidenceScore ?? 0}）：${reason}`)
      .join('\n') || undefined,
    ruleIds: tendencyRuleIds,
    level: 'positive',
  }));

  return { ordinary, professional };
}
