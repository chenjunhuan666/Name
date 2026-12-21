import { digest } from './recommendation-scenarios.mjs';

export const protocol = {
  surnames: '黎 霍 费 庞 房 申 卓 舒 娄 邝 公冶 公羊'.split(' '),
  styles: ['清雅', '书卷', '儒雅', '温润'], head: 5, count: 60,
  reviewer: 'single-ai', grades: ['生硬或常用表达', '可用但局限明显', '自然可用', '自然耐听且有辨识度'],
  mismatch: '只标明显偏女性的称呼，中性不计',
  literary: '前三种合看。首五满额，良好数和均分不降，最低档和明显性别冲突不增，去重良好数增加，同姓跨风格重复位置减少，前十重复率不升。',
  warm: '对照同时记录原版和上一篇温润实验。首五满额，良好至少三分之二，均分至少二，无最低档和明显性别冲突。良好数及均分不低于有结果的对照。',
};

const head = (row) => row.order.slice(0, protocol.head).map((n) => row.surname + n);

export const expandedProtocol = {
  ...protocol, surnames: '颜 骆 郁 祁 冉 麦 巩 迟 巫 芦 轩辕 公良'.split(' '),
  extra: '新分区额外引入三至四姓的小样本男名，控制组仍使用原索引。评阅标准不变。',
};

export const cadenceProtocol = {
  ...protocol, surnames: '鲍 靳 穆 桑 狄 池 邬 苑 盛 詹 鲜于 宗政'.split(' '),
  literary: '清雅、书卷、儒雅前20逐项不变，逐组不减量。合计前30重复不增，前60重复减少。每组各取中间一条退出及新增项盲评，良好数和总分不降，最低档与性别冲突不增。',
  warm: '与上一版试用比较。首五满额，良好数和总分不降，最低档和明显性别冲突为零，去重双字名增加，逐组不减量。均分至少二且良好至少三分之二才有资格考虑默认启用。',
};

export const supportProtocol = {
  ...cadenceProtocol, surnames: '寇 毕 郎 牟 杭 卜 饶 戎 柯 桂 太史 淳于'.split(' '),
};

function changes(rows, other) {
  return rows.flatMap((r, i) => {
    if (r.style === '温润') return [];
    const changed = r.order.slice(20).filter((n) => !other[i].order.includes(n));
    return changed.length ? [r.surname + changed[Math.floor(changed.length / 2)]] : [];
  });
}

export function queueFor(before, after, settings = protocol) {
  if (after.before !== digest(before) || before.split !== after.split || before.data !== after.data) {
    throw new Error('分区、语料或对照不一致');
  }
  const names = settings === cadenceProtocol || settings === supportProtocol
    ? [before, after].flatMap((snapshot, i) => [
      ...snapshot.cases.filter((r) => r.style === '温润').flatMap(head),
      ...changes(snapshot.cases, i ? before.cases : after.cases),
    ])
    : [...before.cases, ...before.shadow, ...after.cases].flatMap(head);
  return [...new Set(names)].sort((a, b) => digest(a).localeCompare(digest(b), 'en'));
}

// Repetitions count once per extra appearance within a family. A spelling
// shared by two different families is tracked separately, never a collision.
export function exposure(rows, depth) {
  const items = rows.flatMap((r) => r.order.slice(0, depth).map((given) => [r.surname, given]));
  const full = new Set(items.map(([surname, given]) => surname + given));
  return { positions: items.length, repeated: items.length - full.size, uniqueFull: full.size,
    uniqueGiven: new Set(items.map(([, given]) => given)).size };
}

export function reviewStyles(before, after, review, settings = protocol) {
  const queue = queueFor(before, after, settings);
  if (review.frozen !== digest(after) || review.queue !== digest(queue) ||
      review.grades.length !== Math.ceil(queue.length / 10) ||
      review.grades.some((line, i) => typeof line !== 'string' || /[^0-3]/u.test(line) ||
        line.length !== Math.min(10, queue.length - i * 10)) ||
      new Set(review.mismatch).size !== review.mismatch.length || review.mismatch.some((n) => !queue.includes(n))) {
    throw new Error('盲评记录不完整');
  }
  const marks = review.grades.join('');
  const grade = new Map(queue.map((n, i) => [n, Number(marks[i])]));
  function grades(names) {
    const unique = [...new Set(names)];
    const good = (n) => grade.get(n) >= 2;
    return {
      good: names.filter(good).length, excellent: names.filter((n) => grade.get(n) === 3).length,
      uniqueGood: unique.filter(good).length, uniqueExcellent: unique.filter((n) => grade.get(n) === 3).length,
      poor: names.filter((n) => grade.get(n) === 0).length, mismatch: names.filter((n) => review.mismatch.includes(n)).length,
      total: names.reduce((sum, n) => sum + grade.get(n), 0),
    };
  }
  function summarize(rows) {
    return { ...exposure(rows, protocol.head), top10: exposure(rows, 10), top60: exposure(rows, protocol.count),
      ...grades(rows.flatMap(head)) };
  }
  if (settings === cadenceProtocol || settings === supportProtocol) {
    const groups = settings.surnames.flatMap((s) => settings.styles.map((style) => s + style));
    for (const { cases } of [before, after]) {
      if (cases.length !== groups.length || cases.some((r, i) => r.surname + r.style !== groups[i] ||
          !r.order.length || new Set(r.order).size !== r.order.length)) throw new Error('对照组缺失或重复');
    }
    function measure(rows, other) {
      const literary = rows.filter((r) => r.style !== '温润');
      const sample = changes(rows, other);
      const counts = (group) => Object.fromEntries([5, 20, 30, 60].map((k) => [k, exposure(group, k)]));
      const warm = rows.filter((r) => r.style === '温润');
      return { literary: counts(literary), sample: { size: sample.length, ...grades(sample) },
        warm: { ...exposure(warm, settings.head), ...grades(warm.flatMap(head)), top60: exposure(warm, 60) },
        all: counts(rows) };
    }
    const prior = measure(before.cases, after.cases), next = measure(after.cases, before.cases);
    const preserved = (a, b) => b.good >= a.good && b.total >= a.total && b.poor <= a.poor && b.mismatch <= a.mismatch;
    const enough = (warm) => after.cases.every((r, i) => (r.style === '温润') !== warm ||
      r.order.length >= before.cases[i].order.length);
    const unchanged = after.cases.every((r, i) => r.style === '温润' ||
      digest(r.order.slice(0, 20)) === digest(before.cases[i].order.slice(0, 20)));
    const literary = unchanged && enough(false) && next.sample.size === prior.sample.size &&
      next.sample.size > 0 && preserved(prior.sample, next.sample) &&
      next.literary[30].repeated <= prior.literary[30].repeated && next.literary[60].repeated < prior.literary[60].repeated;
    const w = next.warm;
    const warm = enough(true) && w.positions === settings.head * settings.surnames.length &&
      !w.poor && !w.mismatch && preserved(prior.warm, w) && w.uniqueGiven > prior.warm.uniqueGiven;
    return { protocol: settings, frozen: digest(after), review: digest(review), unique: queue.length, prior, next,
      pass: { literary, warm, eligible: warm && w.total >= 2 * w.positions && w.good * 3 >= 2 * w.positions } };
  }
  const summary = (rows) => ({
    literary: summarize(rows.filter((r) => r.style !== '温润')),
    all: summarize(rows),
    ...Object.fromEntries(protocol.styles.map((style) => [style, summarize(rows.filter((r) => r.style === style))])),
  });
  const prior = summary(before.cases), next = summary(after.cases);
  const shadow = summarize(before.shadow);
  const a = prior.literary, b = next.literary, w = next.温润;
  const size = settings.head * settings.surnames.length;
  const holds = (x, y) => y.good >= x.good && y.total * x.positions >= x.total * y.positions &&
    y.poor <= x.poor && y.mismatch <= x.mismatch;
  const literary = b.positions === 3 * size && holds(a, b) && b.uniqueGood > a.uniqueGood &&
    b.repeated < a.repeated && b.top10.repeated * a.top10.positions <= a.top10.repeated * b.top10.positions;
  const warm = w.positions === size && w.good * 3 >= 2 * size && w.total >= 2 * size &&
    !w.poor && !w.mismatch && holds(prior.温润, w) && holds(shadow, w);
  const selected = after.cases.map((r, i) => (r.style === '温润' ? warm : literary) ? r : before.cases[i]);
  return { protocol: settings, frozen: digest(after), review: digest(review), unique: queue.length, prior, shadow, next,
    pass: { literary, warm }, selected: summary(selected) };
}
