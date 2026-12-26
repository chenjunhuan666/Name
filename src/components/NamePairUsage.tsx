import type { usageProfile } from '../core/recommendation/usageProfile';

export function NameLookupLink() {
  return (
    <small>
      <a href="https://ywtb.mps.gov.cn/" target="_blank" rel="noopener noreferrer">前往公安部政务服务平台 ↗</a>
      ，选择「查询同名人数」，手动输入完整姓名。本站不会向该平台发送姓名。
    </small>
  );
}

export function NamePairUsage({ given, compact = false, usage, minimumPairSamples }: {
  given: string; compact?: boolean; usage?: ReturnType<typeof usageProfile>; minimumPairSamples?: number;
}) {
  if (!usage) return null;
  const { surnames, alternatives, supplemental, firstPartners, lastPartners, pattern, hint, coverage } = usage;
  const examples = alternatives.slice(0, compact ? 1 : 3);
  const others = examples.map((item) => compact
    ? `“${item.given}”`
    : `“${item.given}”（${item.surnames} 个姓氏）`).join('、');
  const more = alternatives.length > examples.length ? '等' : '';

  if (compact) {
    return (
      <p className="namePairUsage">
        {coverage}
        {hint ? ' · ' + hint : pattern >= 1 && ' · 两字在各自位置都常用'}
        {others && ` · 同音写法有${others}${more}`}
      </p>
    );
  }

  return (
    <p className="namePairUsage">
      {supplemental ? `“${given}”的${coverage}，样本较少，无法判断常见程度。` : surnames === undefined
        ? `“${given}”未收录在搭配样本中，无法判断常见程度。`
        : `“${given}”在姓名样本中搭配过 ${surnames} 个不同的姓氏。`}
      {others ? `同音同调的写法还有${others}${more}。` : '样本中暂未收录其他同音同调的写法。'}
      {surnames !== undefined && (
        <small>除本名外，“{[...given][0]}”作首字还搭配过 {firstPartners} 个尾字，“{[...given][1]}”作尾字还搭配过 {lastPartners} 个首字。
          {!hint && pattern >= 1 && '两字在各自位置都常用，读起来可能比较熟悉。'}</small>
      )}
      {hint && <small>{hint}。流行程度参考全国分期统计和部分地区的新生儿数据，读音按普通话标注。</small>}
      <small>主库跨姓统计仅比较样本中出现至少 {minimumPairSamples} 次、两字均在字库内的非叠字双字名。补充样本单独标注。无法据此推算实际重名率。</small>
      <NameLookupLink />
    </p>
  );
}
