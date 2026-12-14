import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function loadNamingRuntime(root, server) {
  const readJson = async (file) => JSON.parse(await readFile(path.join(root, file), 'utf8'));
  const [{ normalizeNamingStyles }, { mergeClassicImageryRegistry }] = await Promise.all([
    server.ssrLoadModule('/src/config/namingStyles.ts'),
    server.ssrLoadModule('/src/core/classics/classicRepository.ts'),
  ]);
  const [source, pronunciations, index] = await Promise.all([
    readJson('public/data/characters/recommended-v2.json'),
    readJson('public/data/characters/pronunciations.json'), readJson('public/data/classics/index.json'),
  ]);
  const characters = source.filter(({ naming }) => naming.suitable).map((entry) => ({
    char: entry.char, pinyin: entry.pinyin, tone: entry.tone,
    element: entry.elements.alternatives?.length ? [entry.elements.primary, ...entry.elements.alternatives] : entry.elements.primary,
    elementConfidence: entry.elements.confidence, elementBasis: entry.elements.basis,
    radical: entry.radical, strokes: entry.strokes, traditionalStrokes: entry.traditionalStrokes,
    meaning: entry.meanings.modern ?? entry.meanings.classical ?? '释义待补充',
    gender: entry.naming.gender, rarity: entry.naming.rarity, recommendationTier: entry.naming.tier,
    styleTags: normalizeNamingStyles(entry.naming.styleTags), negative: false,
  }));
  const packages = await Promise.all(index.packages.filter(({ available }) => available)
    .map(({ path: file }) => readJson(`public/data/classics/${file}`)));
  const registry = await readJson(`public/data/classics/${index.imageryRegistry.path}`);
  return { characters, pronunciations, classicWorks: mergeClassicImageryRegistry(packages.flat(), registry) };
}
