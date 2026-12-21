import { digest } from './recommendation-scenarios.mjs';
import { sumVariety } from './recommendation-variety.mjs';
import { pairedQueue, pairedReport } from './recommendation-pairs.mjs';

// These surnames never appear in the development requests. Only default
// everyday lists are in scope. Hold the entire surname out for both genders.
const samples = {
  'masculine-v3': ['季', '焦', '艾', '祝', '包', '左', '樊', '辛', '蒲', '鲁', '阎', '莫', '百里', '仲孙'],
  'masculine-v2': ['邢', '裴', '苗', '武', '闵', '龙', '向', '滕', '殷', '童', '闻人', '司寇'],
  'masculine-v1': ['严', '韦', '雷', '贾', '施', '葛', '易', '章', '常', '乔', '汤', '倪', '司空', '令狐'],
  'unseen-v1': ['钱', '孟', '康', '卢', '石', '陶', '齐', '侯', '温', '柳', '皇甫', '长孙'],
  'paired-v1': ['潘', '田', '蔡', '范', '余', '龚', '廖', '丁', '钟', '毛', '熊', '孔', '尹', '贺', '赖', '谭', '姜', '洪', '尉迟', '宇文'],
  'conversation-v1': ['阮', '邱', '郝', '戴', '汪', '邵', '傅', '崔', '端木', '公孙'],
  'everyday-v1': ['周', '吴', '徐', '许', '何', '沈', '苏', '梁', '司马', '南宫'],
  'everyday-v2': ['赵', '孙', '郑', '刘', '杨', '黄', '胡', '谢', '郭', '唐', '上官', '夏侯'],
  'everyday-v3': ['冯', '朱', '蒋', '秦', '韩', '宋', '曹', '袁', '彭', '程', '罗', '邓', '萧', '魏', '吕', '姚', '陆', '邹', '慕容', '诸葛'],
};

export function acceptanceProtocol(version) {
  const surnames = samples[version];
  if (!Array.isArray(surnames) || new Set(Object.values(samples).flat()).size !== Object.values(samples).flat().length) {
    throw new Error('验收批次无效或姓氏重复');
  }
  if (version.startsWith('masculine-')) {
    return {
      version, reviewer: 'single-ai', count: 60, top: 20, head: 5, group: 10, pairsPerList: 4,
      lists: surnames.map((surname, i) => ({ surname, gender: 'male', chart: i % 3 === 0 ? null : 1 + i % 2 })),
      grades: ['日常表达或生硬', '可用但局限明显', '自然可用', '自然耐听有辨识度'],
      mismatch: '单独标注明显偏女性的称呼，中性不记为冲突',
      pairing: '每姓从同组的良好或优秀男宝候选中优先抽取次序改变的姓名对，独立比较称呼是否自然耐听，允许打平',
      split: 'Only previously unreturned reserve spellings. Exclude development and all prior snapshots.',
      fit: '默认无四柱陈姓问题回归通过，前二十性别冲突不增，首五最低档不增，前二十良好及总分不降',
      generation: '至少换入十二名，前二十良好及总分不降，性别冲突、最低档不增，至少一项改善',
      protection: '同一候选、分数及组别，首五良好和总分不减，最低档及性别冲突不增，至少一项改善，偏好比较至少二十对且胜不少于负',
    };
  }
  if (version === 'unseen-v1') {
    return {
      version, reviewer: 'single-ai', count: 60, top: 20, group: 10, head: 5,
      lists: surnames.map((surname, i) => ({ surname, gender: 'male', chart: 1 + i % 2 })),
      grades: ['日常词或明显生硬', '可用但有明显局限', '自然可用', '自然、耐听且有辨识度'],
      split: 'Exclude development and prior reviews. Reserve SHA256 JSON [version,given] starting 0-7.',
      admission: ['sameInputs', 'safe', 'changedAtLeast20', 'goodNondecreasing', 'meanImproved', 'excellentNondecreasing'],
      ordering: ['sameMembersAndScores', 'sameBands', 'safe', 'changedStrongPairsAtLeast12',
        'moreExcellentBeforeGood', 'topFiveExcellentNondecreasing', 'topFiveGoodNondecreasing'],
    };
  }
  const lists = surnames.flatMap((surname, i) => ['male', 'female'].map((gender) => ({
    id: surname + '-' + gender, surname, gender, chart: 1 + i % 2,
  })));

  if (version === 'paired-v1') {
    return {
      version, lists, top: 30, reviewer: 'single-ai', paired: true, minimumPairs: 20, minimumSurnames: 10,
      dimensions: ['overall', 'introduction', 'rollCall', 'family', 'work'],
      rubric: '左右匿名，按整体自然耐听、像真实人名且有辨识度判断，再分别比较自我介绍、点名、单叫名、工作交流。没有明显优势记平。',
      criteria: ['sameInputs', 'sameCandidates', 'noViolations', 'enoughComparisons', 'moreWins',
        'noContextLoss', 'noGenderLoss', 'noBandLoss', 'noVarietyLoss'],
    };
  }

  if (version === 'conversation-v1') {
    return {
      version, lists, top: 20, reviewer: 'single-ai', grades: ['poor', 'acceptable', 'good', 'excellent'],
      // Review the same spelling once. The reviewer sees no rank, source
      // version, model output or score. Use four independent 0–3 judgments.
      contexts: {
        introduction: '你好，我叫{full}。', rollCall: '请{full}同学回答。',
        family: '{given}，回来吃饭了。', work: '麻烦{full}确认一下。',
      },
      criteria: ['sameInputs', 'noViolations', 'allContextsGoodNondecreasing', 'noContextMeanDrop', 'meanImproved'],
    };
  }

  return {
    version, lists, top: 10, reviewer: 'single-ai',
    // Reuse exactly the same criteria for the next untouched cohort.
    grades: ['poor', 'acceptable', 'good', 'excellent'],
    criteria: ['sameCandidates', 'noViolations', 'goodCountNondecreasing', 'meanGradeNondecreasing',
      'fewerTonePairs', 'fewerRhymePairs', 'meaningPairsNonincreasing', 'reusedLettersNonincreasing'],
  };
}

export function reviewQueue(before, after, protocol) {
  const acceptanceCases = protocol.lists;
  const names = new Set();
  for (const snapshot of [before, after]) {
    if (snapshot.protocol !== digest(protocol) || Object.keys(snapshot.cases).length !== acceptanceCases.length) {
      throw new Error('验收协议或场景数量不一致');
    }
    for (const { id, surname } of acceptanceCases) {
      const row = snapshot.cases[id];
      if (row?.order.length !== protocol.top || new Set(row.order).size !== protocol.top ||
          row.order.some((name) => !name.startsWith(surname) || [...name].length !== [...surname].length + 2)) {
        throw new Error('验收名单有误 ' + id);
      }
      for (const name of row.order) names.add(name);
    }
  }
  if (protocol.paired) return pairedQueue(before, after, protocol);
  return [...names].sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
}

export function acceptanceReport(before, after, review, development, protocol) {
  const acceptanceCases = protocol.lists;
  const queue = reviewQueue(before, after, protocol);
  if (review.queue !== digest(queue) || review.frozen !== digest(after) || after.baseline !== digest(before)) {
    throw new Error('验收样本与评阅队列不一致');
  }
  if (protocol.paired) return pairedReport(before, after, review, development, protocol, queue);
  if (protocol.contexts) return conversationReport(before, after, review, development, protocol, queue);
  const ratings = new Map();
  for (const [grade, names] of Object.entries(review.groups)) {
    const score = protocol.grades.indexOf(grade);
    if (score < 0 || !Array.isArray(names)) throw new Error('未知评阅等级');
    for (const name of names) {
      if (ratings.has(name)) throw new Error('重复评阅 ' + name);
      ratings.set(name, score);
    }
  }
  if (ratings.size !== queue.length || queue.some((name) => !ratings.has(name) || development.has(name))) {
    throw new Error('漏评、额外姓名或验收整名与开发样本重叠');
  }
  // A new surname can still reuse a two-character given name. Report
  // results for the unseen spellings separately, with their denominators.
  const seen = new Set([...development].map((name) => name.slice(-2)));
  function summarize(cases) {
    const orders = Object.values(cases).flatMap(({ order }) => order);
    function judged(names) {
      const total = names.reduce((sum, name) => sum + ratings.get(name), 0);
      return { count: names.length, good: names.filter((name) => ratings.get(name) >= 2).length,
        mean: names.length ? total / names.length : null };
    }
    return { ...judged(orders), unseenGiven: judged(orders.filter((name) => !seen.has(name.slice(-2)))),
      variety: sumVariety(cases) };
  }
  const base = summarize(before.cases);
  const current = summarize(after.cases);
  const criteria = {
    sameCandidates: acceptanceCases.every(({ id }) => before.cases[id].pool === after.cases[id].pool),
    noViolations: [before, after].every(({ cases }) => Object.values(cases).every(({ violations }) => violations === 0)),
    goodCountNondecreasing: current.good >= base.good,
    meanGradeNondecreasing: current.mean >= base.mean,
    fewerTonePairs: current.variety.tonePairs10 < base.variety.tonePairs10,
    fewerRhymePairs: current.variety.rhymePairs10 < base.variety.rhymePairs10,
    meaningPairsNonincreasing: current.variety.meaningPairs10 <= base.variety.meaningPairs10,
    reusedLettersNonincreasing: current.variety.reusedLetters20 <= base.variety.reusedLetters20,
  };
  if (digest(Object.keys(criteria)) !== digest(protocol.criteria)) throw new Error('验收指标已变化');
  return { protocol, unique: queue.length, baseline: digest(before), frozen: digest(after), review: digest(review),
    development: digest([...development].sort()), base, current, criteria, passed: Object.values(criteria).every(Boolean) };
}

function conversationReport(before, after, review, development, protocol, queue) {
  const contexts = Object.keys(protocol.contexts);
  const ratings = new Map();
  const shortCalls = new Map();
  for (const [name, grades] of review.ratings) {
    if (ratings.has(name) || typeof grades !== 'string' || grades.length !== contexts.length || /[^0-3]/u.test(grades)) {
      throw new Error('整名重复或场景等级无效');
    }
    const given = name.slice(-2);
    const family = grades[contexts.indexOf('family')];
    if (shortCalls.has(given) && shortCalls.get(given) !== family) throw new Error('相同的家人称呼存在不同评阅');
    shortCalls.set(given, family);
    ratings.set(name, [...grades].map(Number));
  }
  const seen = new Set([...development].map((name) => name.slice(0, -2)));
  if (ratings.size !== queue.length || queue.some((name) => !ratings.has(name) || seen.has(name.slice(0, -2)))) {
    throw new Error('漏评、额外姓名或开发姓氏重叠');
  }

  function summarize(names) {
    const values = names.map((name) => ratings.get(name));
    const sums = contexts.map((_, i) => values.reduce((total, row) => total + row[i], 0));
    const total = sums.reduce((a, b) => a + b, 0);
    return {
      count: names.length, good: values.filter((row) => row.every((value) => value >= 2)).length,
      mean: names.length ? total / (names.length * contexts.length) : null,
      contexts: Object.fromEntries(contexts.map((context, i) => [context, {
        good: values.filter((row) => row[i] >= 2).length, mean: names.length ? sums[i] / names.length : null,
      }])),
    };
  }
  const entries = (sample) => protocol.lists.flatMap(({ id }) => sample.cases[id].order);
  const given = new Set([...development].map((name) => name.slice(-2)));
  function panel(sample, other) {
    const names = entries(sample);
    const changed = protocol.lists.flatMap(({ id }) =>
      sample.cases[id].order.filter((name) => !other.cases[id].order.includes(name)));
    return {
      ...summarize(names), changed: summarize(changed), unseenGiven: summarize(names.filter((name) => !given.has(name.slice(-2)))),
      top10: summarize(names.filter((_, i) => i % protocol.top < 10)),
      next10: summarize(names.filter((_, i) => i % protocol.top >= 10)),
      byGender: Object.fromEntries(['male', 'female'].map((gender) => [gender, summarize(protocol.lists
        .filter((list) => list.gender === gender).flatMap(({ id }) => sample.cases[id].order))])),
      variety: sumVariety(sample.cases),
    };
  }
  const base = panel(before, after);
  const current = panel(after, before);
  const criteria = {
    sameInputs: protocol.lists.every(({ id }) => Boolean(before.cases[id].input) && before.cases[id].input === after.cases[id].input),
    noViolations: [before, after].every(({ cases }) => Object.values(cases).every(({ violations }) => violations === 0)),
    allContextsGoodNondecreasing: current.good >= base.good,
    noContextMeanDrop: contexts.every((key) => current.contexts[key].mean >= base.contexts[key].mean),
    meanImproved: current.mean > base.mean,
  };
  if (digest(Object.keys(criteria)) !== digest(protocol.criteria)) throw new Error('验收指标已变化');
  return { protocol, unique: queue.length, shortCalls: shortCalls.size, baseline: digest(before),
    frozen: digest(after), review: digest(review), development: digest([...development].sort()),
    base, current, criteria, passed: Object.values(criteria).every(Boolean) };
}
