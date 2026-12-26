// Visit the full candidate set for a fixed male style benchmark. The
// page normally stops as soon as the best remaining bound loses. Audit
// in a separate scorer so verification cannot affect the frozen order.
export async function auditStyleSupply(runtime, load, model, subset, depth, target) {
  const { createRecommendationEngine } = await load('index');
  const { prepareEverydayPairs } = await load('everydayPairs');
  const { selectStyleSource, gentleContext } = await load('gentleStyle');
  const { createCandidateScorer } = await load('scoring');
  const { supportedPairs } = await load('stylePairs');
  const { config } = model;
  const engine = createRecommendationEngine({ ...config, candidateSubset: subset });
  const counts = () => ({ candidates: 0, rejected: {}, bestBelowMinimum: null, onePointShort: 0, eligible: 0,
    returned: 0, head: 0, unique: new Set() });
  const all = counts(), added = counts(), byBasis = {};
  const filters = { ...runtime.initialNameFilters, gender: 'male', style: target };
  for (const { surname, gender, style, order, candidates } of model.rows) {
    if (gender !== filters.gender || style !== filters.style) continue;
    const request = runtime.prepareRecommendation(runtime.library, surname, undefined, filters);
    const actual = engine.inspect(request);
    if (actual.source !== 'everyday' || actual.names.length !== order.length ||
        actual.names.some((n, i) => n.givenName !== order[i])) throw new Error('诊断名单与引擎不符');
    const scope = selectStyleSource(request.styleSource, request.preference, config);
    const pronunciations = request.pronunciations.filter((c) => surname.includes(c.char));
    const ending = pronunciations.find((c) => c.char === surname.at(-1));
    const gentle = gentleContext(scope.library, style, config, ending, scope.gender);
    const scorer = createCandidateScorer({ ...request, pronunciations, scoreWeights: undefined },
      config.rankingModel, config.conversationScoring, !!config.dailyOrder);
    const pool = prepareEverydayPairs({ ...request, characters: scope.eligible, pronunciations, gentle,
      scoreWeights: undefined }, undefined, scorer, config.masculineAdmission, subset);
    if (pool.candidates.length !== candidates) throw new Error('诊断候选数与冻结结果不符');
    const selected = new Map(order.map((g, i) => [g, i]));
    const traces = new Map(actual.diagnostics.rows.map((row) => [row.givenName, row.gentle]));
    for (const pair of pool.candidates) {
      const { first, last } = pair;
      const a = first.char, b = last.char;
      const extra = gentle.isExtra(a, b) && !supportedPairs.masculine.get(a)?.includes(b);
      const assessment = pool.assess(pair);
      const trace = typeof assessment === 'string' ? gentle.assess(surname, a, b) : assessment.gentle;
      const basis = trace.basis ?? 'legacy';
      if (selected.has(a + b) && traces.get(a + b)?.basis !== trace.basis) throw new Error('准入依据无法复算');
      const group = byBasis[basis] ??= counts();
      const result = typeof assessment === 'string' ? undefined : scorer.verify(first, last);
      const score = result?.naturalness.score;
      const minimum = result && gentle.minimum(a, b);
      const reason = typeof assessment === 'string' ? assessment : !result ? 'verification'
        : score < minimum ? 'naturalness' : undefined;
      for (const stats of extra ? [all, added, group] : [all, group]) {
        stats.candidates++;
        if (reason) {
          stats.rejected[reason] = (stats.rejected[reason] ?? 0) + 1;
          if (reason === 'naturalness') {
            stats.bestBelowMinimum = Math.max(stats.bestBelowMinimum ?? 0, score);
            if (score === minimum - 1) stats.onePointShort++;
          }
          continue;
        }
        stats.eligible++;
        stats.unique.add(a + b);
        const i = selected.get(a + b);
        if (i !== undefined) {
          stats.returned++;
          if (i < depth) stats.head++;
        }
      }
    }
  }
  if (!all.candidates || all.returned !== model.rows.filter((r) => r.gender === filters.gender && r.style === filters.style)
      .reduce((sum, r) => sum + r.order.length, 0)) throw new Error('诊断未覆盖全部入选项');
  const summarize = (stats) => ({ ...stats, unique: stats.unique.size });
  return { all: summarize(all), added: summarize(added),
    byBasis: Object.fromEntries(Object.entries(byBasis).map(([key, stats]) => [key, summarize(stats)])) };
}
