import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { COMPOUND_SURNAMES, parseNameCorpus, SOURCE } from './audit-second-source-name-corpus.mjs';
import { loadPairSources } from './build-name-pair-index.mjs';
import { readPeople, recentRows } from './build-recent-names.mjs';

const query = `SELECT DISTINCT ?p ?name ?sex WHERE {
  VALUES ?sex { wd:Q6581097 wd:Q6581072 }
  ?p wdt:P27 wd:Q148; wdt:P21 ?sex; wdt:P569 ?dob.
  FILTER (?dob >= "1985-01-01T00:00:00Z"^^xsd:dateTime && ?dob < "2010-01-01T00:00:00Z"^^xsd:dateTime)
  ?p rdfs:label ?name.
  FILTER(LANG(?name) IN ("zh", "zh-hans", "zh-cn"))
}`;
const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const languages = ['zh-hans', 'zh-cn', 'zh'];

// Only keep the best Chinese label for each entity. An entity with
// conflicting sex statements cannot be used as male usage evidence.
export function maleCohort(rows, allowed, visitBase, visitWca) {
  const people = new Map();
  for (const { p, name, sex } of rows) {
    const priority = languages.indexOf(name['xml:lang']);
    if (priority < 0) continue;
    const item = people.get(p.value) ?? { priority: Infinity, male: true };
    if (!sex.value.endsWith('/Q6581097')) item.male = false;
    if (priority < item.priority || (priority === item.priority && name.value < item.label)) {
      item.label = name.value;
      item.priority = priority;
    }
    people.set(p.value, item);
  }
  const names = new Map();
  let count = 0;
  for (const { label, male } of people.values()) {
    if (!male || !/^[\u3400-\u9fff]{3,4}$/u.test(label)) continue;
    const width = COMPOUND_SURNAMES.has(label.slice(0, 2)) ? 2 : 1;
    const given = label.slice(width);
    if (given.length !== 2 || given[0] === given[1] || ![...given].every((c) => allowed.has(c))) continue;
    const row = names.get(given) ?? { families: new Set(), male: true };
    row.families.add(label.slice(0, width));
    names.set(given, row);
    count++;
  }
  const confirm = (g, male, s) => {
    const row = names.get(g);
    if (!row) return;
    if (!male) row.male = false;
    row.families.add(s);
  };
  visitBase((g, gender, s) => confirm(g, gender === '男', s));
  visitWca((g, gender, s) => confirm(g, gender === 'm', s));
  const pairs = {}, positions = [{}, {}];
  for (const g of [...names.keys()].sort()) {
    const [a, b] = g;
    const { families, male } = names.get(g);
    if (male && families.size >= 2) pairs[a] = (pairs[a] ?? '') + b;
    // Count distinct partners, not Chinese aliases or the prominence
    // of a person. The candidate itself can contribute at most one.
    positions.forEach((slot, i) => { slot[g[i]] = (slot[g[i]] ?? 0) + 1; });
  }
  const slots = positions.map((slot) => Object.fromEntries(Object.entries(slot).filter(([, n]) => n >= 4)));
  return { people: people.size, count, spellings: names.size, pairs, slots };
}

async function main() {
  const [source, base, wca] = process.argv.slice(2);
  if (!source || !base || !wca) throw new Error('需要 Wikidata 查询 JSON、中文姓名语料、WCA 人员表路径，或用 --download 替代');
  const output = new URL('../src/core/recommendation/male-cohort.json', import.meta.url);
  const download = async () => {
    const response = await fetch('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query),
      { headers: { 'User-Agent': 'NameAnalysis/1.0 (Chinese name corpus research)' } });
    if (!response.ok) throw new Error('Wikidata HTTP ' + response.status);
    return response.json();
  };
  const [json, { text, allowed }, tsv] = await Promise.all([
    source === '--download' ? download() : JSON.parse(await readFile(source, 'utf8')),
    loadPairSources(base), readPeople(wca),
  ]);
  const rows = json.results.bindings;
  const input = hash(rows.map(({ p, sex, name }) => [p.value, sex.value, name['xml:lang'], name.value]).sort());
  const stats = maleCohort(rows, allowed, (visit) => parseNameCorpus(text, visit), (visit) => recentRows(tsv, allowed, visit));
  const recent = JSON.parse(await readFile(new URL('recent-names.json', output), 'utf8'));
  const content = JSON.stringify({ query: hash(query), input, corpus: SOURCE.corpusSha256,
    wca: recent.snapshot.sha256, ...stats }) + '\n';
  if (process.argv.includes('--check')) {
    if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== content) throw new Error('输入或聚合结果变化，请核对快照');
  } else await writeFile(output, content, { flag: 'wx' });
  console.log(stats.people, stats.count, stats.spellings, Object.values(stats.pairs).join('').length);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
