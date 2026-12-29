import { readFile } from 'node:fs/promises';
import { digest } from './recommendation-scenarios.mjs';

const directory = new URL('../../docs/naming-benchmark/', import.meta.url);
const read = async (path) => JSON.parse(await readFile(new URL(path, directory), 'utf8'));
const ratio = (value, count) => count ? Number((value / count).toFixed(4)) : null;

// Only compare different grades within the same request. Repeated pairs in
// an overlapping panel (e.g. display order vs custom weights) count once.
export function compareModernScores(panels, grades) {
  let pairs = 0;
  const before = { correct: 0, tied: 0 };
  const after = { correct: 0, tied: 0 };
  const seen = new Set();
  for (const panel of panels) {
    panel.forEach((a, i) => {
      for (const b of panel.slice(i + 1)) {
        const key = [a.name, b.name].sort().join('|');
        const expected = grades.get(a.name) - grades.get(b.name);
        if (!expected || seen.has(key)) continue;
        seen.add(key);
        pairs++;
        for (const [field, totals] of [['before', before], ['after', after]]) {
          const margin = expected * (a[field] - b[field]);
          if (!margin) totals.tied++;
          else if (margin > 0) totals.correct++;
        }
      }
    });
  }
  const metric = (row) => ({ ...row, agreement: ratio(row.correct + row.tied / 2, pairs) });
  return { pairs, before: metric(before), after: metric(after) };
}

export async function loadRecommendationReview(server, scenarios, evaluateJudgments, conversation = false,
  generation = false, family = false, synergy = false, wholeStyles = false, wholeMeaning = false, styleQuality = false,
  firstChoices = false, reviewChoices = false, enrichment = false) {
  const [sample, review, supplement, rankingReview, distinctReview, popularityReview, refillReview, conversationReview,
    previous, config, { createCandidateScorer }] = await Promise.all([
    read('recommendation-sample-v1.json'), read('recommendation-review-v1.json'),
    read('recommendation-review-extra-v1.json'), read('recommendation-review-ranking-v1.json'),
    read('recommendation-review-distinct-v1.json'),
    read('recommendation-review-popularity-v1.json'),
    read('recommendation-review-refill-v1.json'),
    conversation ? read('recommendation-review-conversation-v1.json') : undefined,
    read('reports/recommendation-quality.json'),
    server.ssrLoadModule('/src/config/namingBenchmark.ts'),
    server.ssrLoadModule('/src/core/recommendation/scoring.ts'),
  ]);
  const grades = new Map();
  const labels = new Map();
  const panels = [];
  function addReview(batch) {
    if (batch.review !== review.review || batch.target !== review.target) throw new Error('评阅口径不一致');
    for (const { grade, names, reason } of batch.groups) {
      if (!reason || !['excellent', 'good', 'acceptable', 'poor'].includes(grade)) throw new Error('评阅等级或理由无效');
      for (const name of names) {
        if (grades.has(name)) throw new Error('整名重复评阅 ' + name);
        grades.set(name, config.NAMING_BENCHMARK_CLASS_GAIN[grade]);
        labels.set(name, grade);
      }
    }
  }
  addReview(review);

  const unique = new Set();
  if (Object.keys(sample.cases).length !== scenarios.length) throw new Error('场景数量与快照不同');
  for (const { id, request, filters } of scenarios) {
    const frozen = sample.cases[id];
    if (!frozen || frozen.surname !== request.surname || frozen.sortBy !== filters.sortBy ||
        frozen.sha256 !== previous.cases[id]?.sha256 || frozen.order.length !== previous.cases[id].visible ||
        frozen.order.length !== frozen.modern.length || new Set(frozen.order).size !== frozen.order.length ||
        frozen.preview !== (request.preference.includeCharacters.length === 2)) {
      throw new Error('请核对原始采样 ' + id);
    }
    if (frozen.preview || !frozen.order.length) continue;
    const chars = new Map(request.characters.map((entry) => [entry.char, entry]));
    // Run the actual scorer on the old candidates before any new shortlist
    // can exclude them. Ratings never enter the scorer or its request.
    const scorer = createCandidateScorer({
      ...request, pronunciations: request.pronunciations.filter(({ char }) => request.surname.includes(char)),
    }, 'v2', conversation);
    panels.push(frozen.order.map((name, i) => {
      const pair = [...name.slice(frozen.surname.length)].map((char) => chars.get(char));
      if (!name.startsWith(frozen.surname) || pair.length !== 2 || !pair.every(Boolean) || !grades.has(name)) {
        throw new Error('缺少原样本或评阅 ' + name);
      }
      const after = scorer.verify(pair[0], pair[1])?.name.scoreBreakdown.modern;
      if (!Number.isFinite(after) || !Number.isFinite(frozen.modern[i])) throw new Error('固定样本无法计分 ' + name);
      unique.add(name);
      return { name, before: frozen.modern[i], after };
    }));
  }
  if (unique.size !== grades.size) throw new Error('存在非本轮采样的评阅');
  const fixed = compareModernScores(panels, grades);

  // Join by full spelling, not given name. The same pair can read as an
  // everyday expression with one surname but as a name with another.
  function summarize(orders) {
    const totals = { scenarios: 0, returned: 0, judged: 0, good: 0, pairs: 0, correct: 0 };
    const ndcg = [];
    for (const [id, order] of Object.entries(orders)) {
      if (sample.cases[id].preview || !order.length) continue;
      const names = order.map((fullName) => ({ givenName: fullName }));
      const rated = order.filter((name) => labels.has(name)).map((name) => ({
        givenName: name, expectedClass: labels.get(name), shouldPassHardFilter: true,
      }));
      const row = evaluateJudgments(names, rated);
      totals.scenarios++;
      totals.returned += row.returned;
      totals.judged += row.judged;
      totals.good += row.hits;
      totals.pairs += row.pairs;
      totals.correct += row.correct;
      if (row.judgedNdcg !== null) ndcg.push(row.judgedNdcg);
    }
    return { ...totals, coverage: ratio(totals.judged, totals.returned),
      precision: ratio(totals.good, totals.judged), agreement: ratio(totals.correct, totals.pairs),
      meanNdcg: ratio(ndcg.reduce((sum, value) => sum + value, 0), ndcg.length) };
  }
  const original = Object.fromEntries(Object.entries(sample.cases).map(([id, row]) => [id, row.order]));
  const before = summarize(original);
  // Supplementary ratings are collected only after scoring. They cannot
  // repair a missing original grade or enter the fixed-pair comparison.
  addReview(supplement);
  addReview(rankingReview);
  addReview(distinctReview);
  addReview(popularityReview);
  addReview(refillReview);
  if (conversation) addReview(conversationReview);
  const generationReview = generation && await read('recommendation-review-generation-v1.json');
  if (generationReview) addReview(generationReview);
  const familyReview = family && await read('recommendation-review-family-v1.json');
  if (familyReview) addReview(familyReview);
  const synergyReview = synergy && await read('recommendation-review-synergy-v1.json');
  if (synergyReview) addReview(synergyReview);
  const wholeStyleReview = wholeStyles && await read('recommendation-review-whole-styles-v1.json');
  if (wholeStyleReview) addReview(wholeStyleReview);
  const meaningReview = wholeMeaning && await read('recommendation-review-whole-meaning-v1.json');
  if (meaningReview) addReview(meaningReview);
  const qualityReview = styleQuality && await read('recommendation-review-style-quality-v1.json');
  if (qualityReview) addReview(qualityReview);
  const choices = firstChoices && await read('recommendation-review-first-choices-v1.json');
  if (choices) addReview(choices);
  const reviewed = reviewChoices && await read('recommendation-review-choices-v1.json');
  if (reviewed) addReview(reviewed);
  const calibration = enrichment && await read('recommendation-review-calibration-v1.json');
  if (calibration) addReview(calibration);
  return {
    summary: { protocol: review.review, sha256: digest([sample, review]), unique: unique.size, fixed, before,
      supplemental: grades.size - unique.size, supplementSha256: digest(supplement),
      rankingSha256: digest(rankingReview), distinctSha256: digest(distinctReview), popularitySha256: digest(popularityReview),
      refillSha256: digest(refillReview), ...(conversation && { conversationSha256: digest(conversationReview) }),
      ...(generationReview && { generationSha256: digest(generationReview) }),
      ...(familyReview && { familySha256: digest(familyReview) }),
      ...(synergyReview && { synergySha256: digest(synergyReview) }),
      ...(wholeStyleReview && { wholeStyleSha256: digest(wholeStyleReview) }),
      ...(meaningReview && { wholeMeaningSha256: digest(meaningReview) }),
      ...(qualityReview && { styleQualitySha256: digest(qualityReview) }),
      ...(choices && { firstChoicesSha256: digest(choices) }),
      ...(reviewed && { reviewChoicesSha256: digest(reviewed) }),
      ...(calibration && { calibrationSha256: digest(calibration) }) },
    summarize,
    unreviewed: (orders) => [...new Set(Object.entries(orders).flatMap(([id, order]) =>
      sample.cases[id].preview ? [] : order.filter((name) => !labels.has(name))))].sort((a, b) => digest(a).localeCompare(digest(b), 'en')),
  };
}
