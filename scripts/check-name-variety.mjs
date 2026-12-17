// Measure the visible top ten. Include surname-to-surname overlap and
// sample coverage alongside the glosses used by the style window.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import profile from '../src/core/recommendation/era-profile.json' with { type: 'json' };
import { indexProfile } from '../src/core/recommendation/profileIndex.ts';
import { loadNamingRuntime } from './lib/naming-runtime.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const expanded = process.argv.includes('--expanded');
if (process.argv.length !== (expanded ? 3 : 2)) throw new Error('可选参数为 --expanded');
const surnames = expanded
  ? [...'赵钱孙周吴郑冯褚卫蒋沈韩杨朱秦许何吕施孔曹严华谢邹苏潘陶范彭魏任袁柳唐薛罗郭程宋董徐黄马胡', '司马', '南宫']
  : [...'陈王李张刘林方高夏江金', '欧阳'];

// Use the original position levels, independent of the new partner adjustment.
const starts = indexProfile(profile.first, 1);
const ends = indexProfile(profile.last, 1);

function measure(names) {
  const prior = [];
  const counts = new Map();
  let pairs = 0;
  for (const name of names) {
    const terms = new Set(name.characters.flatMap(({ meaning }) => meaning.match(/\p{Script=Han}{2,}/gu) ?? []));
    for (const other of prior) {
      if (other.some((term) => terms.has(term))) pairs++;
    }
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    prior.push([...terms]);
  }
  return { pairs, clusters: [...counts.values()].filter((n) => n >= 3).length };
}

const server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true } });
try {
  const { pairContext, minimumPairSamples } = await server.ssrLoadModule('/src/core/recommendation/pairCatalog.ts');
  const [{ recommendNames }, { filterCharacters }, { analyzeBazi }, { BAZI_GOLDEN_CASES }, runtime] =
    await Promise.all([
      server.ssrLoadModule('/src/core/recommendation/index.ts'),
      server.ssrLoadModule('/src/core/characters/characterRepository.ts'),
      server.ssrLoadModule('/src/core/bazi/strengthAnalysis.ts'),
      server.ssrLoadModule('/src/core/bazi/goldenCases.ts'),
      loadNamingRuntime(root, server),
    ]);
  const unique = new Set();
  const result = {
    lists: 0, listsWithOverlap: 0, sharedTermPairs: 0, termsInThreeOrMore: 0,
    levelSumAtMostMinusTwo: 0, bothAtMaxLevel: 0, sparsePairs: 0, sharedAcrossSurnames: 0,
  };
  for (const { bazi } of BAZI_GOLDEN_CASES.slice(0, expanded ? 3 : 1)) {
    const tendencies = analyzeBazi(bazi).namingTendencies;
    for (const gender of ['male', 'female']) {
      // Compare different surnames only within the same birth chart and gender.
      const seen = new Map();
      const characters = filterCharacters(runtime.characters, { gender, maxRarity: 0.5 });
      const genderExpression = gender === 'male' ? 'masculine' : 'feminine';
      for (const surname of surnames) {
        const { names, source } = recommendNames({
          ...runtime, characters, surname, tendencies, limit: 10,
          surnameChar: runtime.characters.find(({ char }) => char === surname),
          preference: { styles: [], rarityPreference: 'balanced', genderExpression },
        });
        if (source !== 'everyday' || names.length !== 10) {
          throw new Error(surname + ' ' + gender + ' 缺少日常搭配，不能按前十比较');
        }
        for (const { givenName } of names) {
          unique.add(givenName);
          const [a, b] = givenName;
          const evidence = pairContext.evidence(a, b);
          if (!evidence) throw new Error('日常搭配缺少语料记录');
          result.sparsePairs += Number(evidence.surnames < 2 * minimumPairSamples);
          const prior = seen.get(givenName) ?? 0;
          result.sharedAcrossSurnames += prior;
          seen.set(givenName, prior + 1);
          const total = (starts.get(a)?.level ?? 0) + (ends.get(b)?.level ?? 0);
          result.levelSumAtMostMinusTwo += Number(total <= -2);
          result.bothAtMaxLevel += Number(total === 16);
        }
        const { pairs, clusters } = measure(names);
        result.lists++;
        result.listsWithOverlap += Number(pairs > 0);
        result.sharedTermPairs += pairs;
        result.termsInThreeOrMore += clusters;
      }
    }
  }
  console.log({ ...result, distinctGivenNames: unique.size });
} finally {
  await server.close();
}
