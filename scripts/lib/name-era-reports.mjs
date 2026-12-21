import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Pin just the numeric and name fields used below. Changes to page furniture
// do not change the snapshot. Do not redistribute HTML, rankings or counts.
const reports = [
  {
    file: 'national-2020.html', url: 'https://www.cemingzi.com/article/view/162.html',
    sha256: '6596ede64efecc3594eb050d6f717914457cfcd34690405ef402a5babf11d411',
  },
  {
    file: 'national-2021.html', url: 'https://www.cemingzi.com/article/view/163.html',
    sha256: '2149e9f1fcd606e301a309a4c431d43ac14fcaab1bec1b260cea3984b851f4cd',
  },
  {
    file: 'jinjiang-2025.html', url: 'https://www.ijjnews.com/zygl/rdxw/2026-02-03/474073.shtml',
    sha256: '75d928c860a74cb50cf5a82b5d375d38b6fec3dd7defefd80116c722a7ac3bda',
  },
  {
    file: 'yibin-2025.html', url: 'https://sichuan.scol.com.cn/xwtg/202601/83193168.html',
    sha256: 'cf912b10bce2874ebb6c192968a340bbb240de50eaf2af166bc2a70a0580f989',
  },
];

export const reportHashes = reports.map(({ sha256 }) => sha256);

export function reportFields(html, index) {
  if (index < 2) {
    const tables = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gu)].map(([, table]) =>
      [...table.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gu)].map(([, value]) => value.replace(/<[^>]*>/gu, '').trim()));
    // 2020 tables 4–7 and 2021 tables 1–3.
    return index === 0 ? tables.slice(3, 7) : tables.slice(0, 3);
  }
  const text = html.replace(/<[^>]*>/gu, '').replace(/&nbsp;|\s/gu, '');
  return text.match(/最高的20个(?:单字按热度排序依次为：|字，)([\p{Script=Han}、]+)。/u)?.[1].split('、') ?? [];
}

async function readReport(folder, report, index) {
  let html;
  if (folder === '--download') {
    const response = await fetch(report.url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(report.file + ' HTTP ' + response.status);
    html = await response.text();
  } else {
    html = await readFile(path.join(folder, report.file), 'utf8');
  }
  const fields = reportFields(html, index);
  if (createHash('sha256').update(JSON.stringify(fields)).digest('hex') !== report.sha256) {
    throw new Error(report.file + ' 统计字段与登记版本不一致');
  }
  return { fields, html };
}

export async function loadEraReports(folder, withExamples = false) {
  const pages = await Promise.all(reports.map((report, i) => readReport(folder, report, i)));
  const [first, second, ...cities] = pages.map(({ fields }) => fields);
  // Each row contains seven birth cohorts, two columns per cohort.
  const periods = Array.from({ length: 7 }, (_, i) => first[0].filter((_, j) => Math.floor(j % 14 / 2) === i));
  const national = [first, second].map((tables) => [
    ...tables.at(-3).filter((_, i) => i % 2 === 1),
    ...tables.slice(-2).flatMap((table) => table.filter((_, i) => i % 3 === 1)),
  ]);
  const recentPeriods = [periods[6], ...national];
  const data = { earlier: periods.slice(0, 3).flat(), recent: recentPeriods.flat(), recentPeriods, cities };
  if (withExamples) data.examples = cityExamples(pages[2].html, pages[3].html);
  return data;
}

// Diagnostic only. Use all named examples in the two Jinjiang paragraphs
// and both complete groups that remained in the top 15 in Yibin.
function cityExamples(jinjiang, yibin) {
  const clean = (html) => html.replace(/<[^>]*>/gu, '').replace(/&nbsp;|\s/gu, '');
  const a = [...clean(jinjiang).matchAll(/(女孩名|男孩名)榜单中，([^。]+。[^。]+。)/gu)].map(([, label, text]) =>
    [Number(label === '女孩名'), [...text.matchAll(/“(\p{Script=Han}{2})”/gu)].map((match) => match[1])]);
  const b = [...clean(yibin).matchAll(/相比，([\p{Script=Han}、]+)等\d+个名字继续位列(男|女)性/gu)]
    .map(([, names, label]) => [Number(label === '女'), names.split('、')]);
  const digest = (groups) => createHash('sha256').update(JSON.stringify(groups.flatMap(([, names]) => names))).digest('hex');
  if (digest(a) !== '3bca03646737d31fc8d2a03a7a6a7aecbbe1379b53c056d8fff5c44fa1bcabfa'
    || digest(b) !== '2ccd0e3966f2ff31ff280d5b504d1593b04a2364ad75664790ebb700caf3c0bf') {
    throw new Error('城市对照样本有变化');
  }
  return [...a, ...b].flatMap(([gender, names]) => names.map((name) => [name, gender]));
}
