import { minimumPairSamples, pairUsage } from '../core/recommendation/pairCatalog';

export function NamePairUsage({ given, compact = false }: { given: string; compact?: boolean }) {
  const { surnames, alternatives } = pairUsage().describe(given);
  const examples = alternatives.slice(0, compact ? 1 : 3);
  const others = examples.map((item) => compact
    ? `“${item.given}”`
    : `“${item.given}”（${item.surnames} 个姓氏）`).join('、');
  const more = alternatives.length > examples.length ? '等' : '';

  if (compact) {
    return (
      <p className="namePairUsage">
        {surnames === undefined ? '搭配样本不足，常见程度未知' : `样本中搭配过 ${surnames} 个姓氏`}
        {others && ` · 同音写法有${others}${more}`}
      </p>
    );
  }

  return (
    <p className="namePairUsage">
      {surnames === undefined
        ? `“${given}”未收录在搭配样本中，无法判断常见程度。`
        : `“${given}”在姓名样本中搭配过 ${surnames} 个不同的姓氏。`}
      {others ? `同音同调的写法还有${others}${more}。` : '样本中暂未收录其他同音同调的写法。'}
      <small>仅比较样本中出现至少 {minimumPairSamples} 次、两字均在字库内的非叠字双字名。读音按普通话标注，姓氏数量无法推算实际重名率。</small>
    </p>
  );
}
