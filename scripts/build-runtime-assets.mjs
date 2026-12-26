import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const recommendedPath = resolve(root, 'public/data/characters/recommended-v2.json');
const runtimeCharactersPath = resolve(root, 'public/runtime/recommended-characters.json');
const styleConfigPath = resolve(root, 'src/config/namingStyles.json');

const { sourceToV2 } = JSON.parse(readFileSync(styleConfigPath, 'utf8'));

export function normalizeNamingStyles(sourceStyles = []) {
  const normalized = sourceStyles.map((style) => sourceToV2[style] ?? '中性');
  return [...new Set(normalized)];
}

export function buildCompactRuntimeCharacters(raw) {
  return raw
    .filter((item) => item.naming?.suitable)
    .map((item) => {
      const entry = {
        char: item.char,
        pinyin: item.pinyin,
        tone: item.tone,
        element: item.elements.alternatives?.length
          ? [item.elements.primary, ...item.elements.alternatives]
          : item.elements.primary,
        elementConfidence: item.elements.confidence,
        elementBasis: item.elements.basis,
        radical: item.radical,
        strokes: item.strokes,
        meaning: item.meanings.modern ?? item.meanings.classical ?? '释义待补充',
        gender: item.naming.gender,
        rarity: item.naming.rarity,
        recommendationTier: item.naming.tier,
        styleTags: normalizeNamingStyles(item.naming.styleTags ?? []),
      };
      if (item.traditionalStrokes !== undefined) {
        entry.traditionalStrokes = item.traditionalStrokes;
      }
      return entry;
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raw = JSON.parse(readFileSync(recommendedPath, 'utf8'));
  const compact = buildCompactRuntimeCharacters(raw);
  const serialized = JSON.stringify(compact);

  if (process.argv.includes('--check')) {
    if (!existsSync(runtimeCharactersPath)) {
      throw new Error('缺少紧凑运行时字库 public/runtime/recommended-characters.json');
    }
    const existing = readFileSync(runtimeCharactersPath, 'utf8');
    if (existing !== serialized) {
      throw new Error('public/runtime/recommended-characters.json 与 recommended-v2.json 或风格映射不一致，请重新运行 node scripts/build-runtime-assets.mjs');
    }
    console.log(`Verified public/runtime/recommended-characters.json: ${compact.length} characters.`);
  } else {
    mkdirSync(dirname(runtimeCharactersPath), { recursive: true });
    writeFileSync(runtimeCharactersPath, serialized);
    console.log(`Built public/runtime/recommended-characters.json: ${compact.length} characters.`);
  }
}
