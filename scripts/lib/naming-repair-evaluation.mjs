import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { loadNamingRuntime } from './naming-runtime.mjs';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function modelHashes(root) {
  async function walk(relative) {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    return (await Promise.all(entries.map((entry) => {
      const file = `${relative}/${entry.name}`;
      return entry.isDirectory() ? walk(file) : entry.name.includes('.test.') ? [] : [file];
    }))).flat();
  }
  const files = (await Promise.all(['src/core/naming', 'src/core/classics', 'src/config', 'src/data', 'src/types', 'public/data'].map(walk))).flat();
  files.push('pnpm-lock.yaml', 'scripts/lib/naming-runtime.mjs', 'scripts/lib/naming-repair-evaluation.mjs',
    'scripts/calibrate-naming-repair.mjs');
  return Object.fromEntries(await Promise.all(files.sort().map(async (file) => [file, sha256(await readFile(path.join(root, file)))])));
}

export function gate(current, baseline, thresholds) {
  const regressions = thresholds.noRegressionMetrics.filter((key) => current[key] < baseline[key]);
  const improvements = thresholds.mustImproveOneOf.filter((key) => current[key] - baseline[key] >= thresholds.strictImprovementDelta);
  return { passed: !regressions.length && improvements.length > 0, regressions, improvements };
}

export async function createRepairEvaluator(root, server) {
  const runtime = await loadNamingRuntime(root, server);
  const [{ calculateNamingBenchmarkMetrics }, { assessSemanticPair, assessSemanticPairRepair }, { scoreName },
    { assessHomophone }, { assessPhonetics }, { passesPairFilter }, { filterCharacterPool },
    { rankNamingCharacters }, { selectRetrievalCandidates }, { createClassicPhraseIndex }] = await Promise.all([
    '/src/core/naming/benchmark.ts', '/src/core/naming/semanticPair.ts', '/src/core/naming/scorer.ts',
    '/src/core/naming/homophone.ts', '/src/core/naming/phonetic.ts', '/src/core/naming/filters/pairFilter.ts',
    '/src/core/naming/filters/characterFilter.ts', '/src/core/naming/retrieval/buckets.ts',
    '/src/core/naming/retrieval/candidateSelector.ts', '/src/core/classics/classicRepository.ts',
  ].map((file) => server.ssrLoadModule(file)));
  const byChar = new Map(runtime.characters.map((character) => [character.char, character]));
  const classicIndex = createClassicPhraseIndex(runtime.classicWorks);
  const classicCharacters = new Set(runtime.classicWorks.flatMap((work) => [
    ...work.lines.flatMap((line) => [...line]), ...(work.imageryNames ?? []).flatMap(({ givenName }) => [...givenName]),
  ]));
  function evaluate(dataset, model) {
    const results = [];
    for (const scenario of dataset.scenarios) {
      const surname = [...scenario.surname].map((char) => runtime.pronunciations.find((entry) => entry.char === char)).filter(Boolean);
      const eligible = filterCharacterPool(runtime.characters, scenario.preference);
      const pool = model === 'v2' ? rankNamingCharacters(eligible, scenario.fixedTendencies, scenario.preference).slice(0, 240)
        : selectRetrievalCandidates({ characters: runtime.characters, tendencies: scenario.fixedTendencies,
          preference: scenario.preference, classicCharacters }).candidates;
      const selected = new Set(pool.map(({ char }) => char));
      for (const judgement of scenario.candidates) {
        const [first, second] = [...judgement.givenName].map((char) => byChar.get(char));
        if (!first || !second) throw new Error('Benchmark character missing from runtime');
        const legacy = assessSemanticPair(first, second);
        const semantic = model === 'v2' ? legacy : assessSemanticPairRepair(first, second);
        const homophone = assessHomophone(surname.map(({ pinyin }) => pinyin), [first.pinyin, second.pinyin]);
        const phonetic = assessPhonetics([...surname, first, second]);
        const passedHardFilter = passesPairFilter(first, second, legacy) && homophone.safe;
        const retrieved = passedHardFilter && selected.has(first.char) && selected.has(second.char)
          && passesPairFilter(first, second, legacy, scenario.preference);
        const score = scoreName({ characters: [first, second], tendencies: scenario.fixedTendencies,
          phonetic, homophone, surnameStrokes: surname.map(({ strokes }) => strokes).filter(Number.isFinite),
          classic: classicIndex.get(judgement.givenName), semantic }).score;
        results.push({ scenarioId: scenario.id, givenName: judgement.givenName, score, passedHardFilter, retrieved });
      }
    }
    return { metrics: calculateNamingBenchmarkMetrics(dataset.scenarios, results), outputHash: sha256(JSON.stringify(results)), results };
  }
  return { evaluate, runtime };
}
