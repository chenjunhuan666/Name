import type { PillarKey, TenGodOccurrence } from '../../../types';

const PILLAR_LABELS: Record<PillarKey, string> = {
  year: '年柱',
  month: '月柱',
  day: '日柱',
  hour: '时柱',
};

const HIDDEN_ROLE_LABELS = {
  main: '主气',
  middle: '中气',
  residual: '余气',
} as const;

export function explainTenGodOccurrence(
  occurrence: TenGodOccurrence,
): string {
  const position =
    occurrence.location === 'stem'
      ? `${PILLAR_LABELS[occurrence.pillar]}天干`
      : `${PILLAR_LABELS[occurrence.pillar]}地支${HIDDEN_ROLE_LABELS[occurrence.hiddenRole ?? 'main']}`;

  return `${position}${occurrence.stem}相对日主映射为${occurrence.tenGod}。这里只记录五行生克与阴阳同异形成的传统结构，不作吉凶或现实命运判断。`;
}

/** 按四柱分组输出精炼十神明细（避免逐条重复相同边界声明）。 */
export function summarizeTenGodsByPillar(
  occurrences: readonly TenGodOccurrence[],
  dayMasterStem: string,
): string[] {
  const pillars: PillarKey[] = ['year', 'month', 'day', 'hour'];
  return pillars.map((pillar) => {
    const items = occurrences.filter((item) => item.pillar === pillar);
    const stemItem = items.find((item) => item.location === 'stem');
    const hiddenItems = items.filter((item) => item.location === 'hidden-stem');
    const stemLabel =
      pillar === 'day'
        ? `天干${dayMasterStem}（日主基准）`
        : stemItem
          ? `天干${stemItem.stem}（${stemItem.tenGod}）`
          : '天干未计';
    const hiddenLabel = hiddenItems
      .map(
        (item) =>
          `${item.stem}·${item.tenGod}（${HIDDEN_ROLE_LABELS[item.hiddenRole ?? 'main']}）`,
      )
      .join('、');
    return `${PILLAR_LABELS[pillar]}：${stemLabel} ｜ 支藏 ${hiddenLabel || '无'}`;
  });
}
