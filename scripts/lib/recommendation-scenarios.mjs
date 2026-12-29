import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadNamingRuntime } from './naming-runtime.mjs';

export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Continue checking the release defaults while replaying the exact
// earlier configuration. Never run a new generator on a frozen subset.
export function version35Config({ distinguishStyles, ...prior }) {
  if (distinguishStyles !== true) throw new Error('风格复核配置漂移');
  return prior;
}

export function version34Config(config) {
  const { enrichStyles, ...prior } = version35Config(config);
  if (enrichStyles !== true) throw new Error('整名候补配置漂移');
  return prior;
}

export function version33Config(config) {
  const { reviewChoices, ...prior } = version34Config(config);
  if (reviewChoices !== true) throw new Error('候选质量复核配置漂移');
  return prior;
}

export function version32Config(config) {
  const { structureOrder, ...prior } = version33Config(config);
  if (structureOrder !== true) throw new Error('单字与搭配结构配置漂移');
  return prior;
}

export function version31Config(config) {
  const { styleDiversity, ...prior } = version32Config(config);
  if (styleDiversity !== true) throw new Error('推荐集中度与候补搭配配置漂移');
  return prior;
}

export function version30Config(config) {
  const { classicalAssociations, ...prior } = version31Config(config);
  if (classicalAssociations !== true) throw new Error('古典原句与联想配置漂移');
  return prior;
}

export function version29Config(config) {
  const { classicalReading, ...prior } = version30Config(config);
  if (classicalReading !== true) throw new Error('古典搭配及试读配置漂移');
  return prior;
}

export function version28Config(config) {
  const { styleOrder, ...prior } = version29Config(config);
  if (styleOrder !== true) throw new Error('风格复排配置漂移');
  return prior;
}

export function version27Config(config) {
  const { styleImagery, ...prior } = version28Config(config);
  if (styleImagery !== true) throw new Error('风格意象与首位比较配置漂移');
  return prior;
}

export function version26Config(config) {
  const { firstChoices, ...prior } = version27Config(config);
  if (firstChoices !== true) throw new Error('整名审美与姓氏搭配配置漂移');
  return prior;
}

export function version25Config(config) {
  const { styleQuality, ...prior } = version26Config(config);
  if (styleQuality !== true) throw new Error('风格与日常语感配置漂移');
  return prior;
}

export function version24Config(config) {
  const { wholeMeaning, surnameOrder, ...prior } = version25Config(config);
  if (wholeMeaning !== true || surnameOrder !== true) throw new Error('整名语义或连姓排序配置漂移');
  return prior;
}

export function version23Config(config) {
  const { balancedStyles, ...prior } = version24Config(config);
  if (balancedStyles !== true) throw new Error('整名风格与性别配置漂移');
  return prior;
}

export function version22Config(config) {
  const { synergyOrder, ...prior } = version23Config(config);
  if (synergyOrder !== true) throw new Error('协同排序默认配置漂移');
  return prior;
}

export function version21Config(config) {
  const { literary, ...prior } = version22Config(config);
  if (literary !== 'matched') throw new Error('儒雅男名搭配配置漂移');
  return prior;
}

export function version20Config(config) {
  const { partnerModel, ...prior } = version21Config(config);
  if (partnerModel !== 'contrast') throw new Error('男名同位搭配配置漂移');
  return prior;
}

export function version19Config(config) {
  const { maleCohort, ...prior } = version20Config(config);
  if (maleCohort !== 'balanced') throw new Error('整名风格配置漂移');
  return prior;
}

export function version18Config(config) {
  const { familyFit, ...prior } = version19Config(config);
  if (familyFit !== 'guarded') throw new Error('整名匹配默认配置漂移');
  return prior;
}

export function version17Config(config) {
  const { warmPeers, ...prior } = version18Config(config);
  if (warmPeers !== true) throw new Error('温润男名默认配置漂移');
  return prior;
}

// Never read the sealed evaluation sets. The validation labels are joined
// after ranking, not supplied to the generators.
export async function loadScenarios(root, server) {
  const load = (file) => server.ssrLoadModule('/src/core/' + file + '.ts');
  const [runtime, { BAZI_GOLDEN_CASES }, { analyzeBazi }, presentation, { defaultWeights }] = await Promise.all([
    loadNamingRuntime(root, server), load('bazi/goldenCases'), load('bazi/strengthAnalysis'),
    load('recommendation/presentation'), load('scoreWeights'),
  ]);
  const validation = JSON.parse(await readFile(new URL('../../docs/naming-benchmark/benchmark-v1.validation.json', import.meta.url), 'utf8'));
  const primary = analyzeBazi(BAZI_GOLDEN_CASES[0].bazi).namingTendencies;
  const scenarios = [];
  function add(id, surname, gender, overrides = {}, tendencies = primary, labels = []) {
    const filters = { ...presentation.initialNameFilters, gender, ...overrides };
    filters.sortBy = overrides.sortBy ?? presentation.defaultSort(filters.mode, filters.scoreWeights);
    const request = presentation.prepareRecommendation(runtime, surname, tendencies, filters);
    scenarios.push({ id, filters, request, labels });
  }
  for (const surname of ['陈', '王', '李', '欧阳']) {
    for (const gender of ['male', 'female']) add(surname + '-' + gender, surname, gender);
  }
  const defaultScenarios = scenarios.slice();
  add('combined', '陈', 'male', { mode: 'combined' });
  add('weighted', '陈', 'male', { scoreWeights: { ...defaultWeights, element: 10, meaning: 35 }, visibleLimit: 60 });
  add('combined-weighted', '陈', 'female', { mode: 'combined', scoreWeights: { ...defaultWeights, classic: 35, meaning: 0 } });
  add('rare', '林', 'female', { preferDistinct: true, sortBy: 'rarity' });
  add('single', '陈', 'male', { includeCharacters: '冠', excludeCharacters: '豪' });
  add('preview', '陈', 'male', { includeCharacters: '冠雄' });
  add('phrase-preview', '陈', 'female', { includeCharacters: '清洁' });
  add('classic', '张', 'all', { mode: 'combined', classicPreference: 'shijing' });
  add('conflict', '陈', 'all', { includeCharacters: '思', excludeCharacters: '思' });
  for (const { id, surname, preference, fixedTendencies, candidates } of validation.scenarios) {
    const gender = { masculine: 'male', feminine: 'female', neutral: 'all' }[preference.genderExpression];
    add(id, surname, gender, { style: preference.styles[0], rarityPreference: preference.rarityPreference },
      fixedTendencies, candidates);
  }
  return { scenarios, defaultScenarios, library: runtime, ...presentation };
}

export function signature({ source, names }, visible) {
  const encode = (name) => [name.fullName, name.score, name.scoreBreakdown, name.classic?.level ?? null];
  return { source, count: names.length, visible: visible.length,
    sha256: digest([names.map(encode), visible.map(encode)]) };
}

// Small product regressions. These are examples, never a training corpus
// or a claim about the aesthetic precision of the full recommendation list.
export function checkExamples(library, replay) {
  const examples = [
    ['陈', ['清洁', '洁清', '清宁'], ['清宁']],
    ['陈', ['冠雄', '冠宇', '冠华'], ['冠宇', '冠华']],
    ['金', ['银花'], []], ['陈', ['银花'], []],
    ['陈', ['逸轩', '梓铭', '皓然', '思远', '景初'], ['景初']],
    ['陈', ['梓涵', '雨桐', '思瑶', '舒然'], ['舒然']],
    ['杜', ['鹃花'], []], ['陈', ['鹃花'], ['鹃花']],
    ['史', ['珍香'], []],
  ];
  return examples.map(([surname, candidates, acceptable]) => {
    const { names } = replay({ ...library, surname }, candidates);
    const selected = names.map(({ givenName }) => givenName);
    const pass = acceptable.length ? selected.length === 1 && acceptable.includes(selected[0]) : !selected.length;
    return { surname, candidates, selected, pass };
  });
}
