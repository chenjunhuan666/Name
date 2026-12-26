import { pairUsage } from './pairCatalog';
import { hasSparsePair, hasStylePair } from './stylePairs';
import { recentPair } from './familyFit';
import { cohortPair } from './maleCohort';

// Use the ordinary population even for a requested spelling. An admission
// exception or the user's rarity preference does not change the sample.
export function usageProfile(given: string) {
  const usage = pairUsage();
  const { surnames, alternatives } = usage.describe(given);
  const sparse = given.length === 2 && hasSparsePair(given[0], given[1]);
  const recent = given.length === 2 && (recentPair(given[0], given[1]) || cohortPair(given[0], given[1]));
  const supplemental = surnames === undefined && (hasStylePair(given) || sparse || recent);
  const { firstPartners, lastPartners, pattern } = usage.familiarity(given);
  const { reason, recorded, joint } = usage.popularity(given);
  const hint = reason === 'reported' ? '这一读音曾在全国统计或多期地方统计中上榜'
    : reason === 'widespread' ? '这组字在样本中使用很广'
    : reason === 'homophone' ? '同音同调的其他写法使用很广'
    : reason === 'formulaic' ? '首尾两字的搭配都很广，合在一起容易让人觉得熟悉'
    : reason === 'trend' ? '首尾用字或读音都较流行'
    : recorded ? '这一读音曾在地方统计中上榜'
    : joint >= 2 ? '首尾用字或读音都较流行' : '';
  const coverage = supplemental && recent ? '当代补充样本与原语料合计见于至少两个姓氏'
    : supplemental ? (sparse ? '补充样本见于 2 至 4 个姓氏' : '补充样本见于 3 至 4 个姓氏')
    : surnames === undefined ? '搭配样本不足，常见程度未知' : `样本中搭配过 ${surnames} 个姓氏`;
  return { surnames, supplemental, alternatives, firstPartners, lastPartners, pattern, reason, hint, coverage };
}
