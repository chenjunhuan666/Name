import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const recommendedPath = resolve(root, 'public/data/characters/recommended-v2.json');
const runtimeCharactersPath = resolve(root, 'public/runtime/recommended-characters.json');

const NAMING_STYLES = ['清雅', '明朗', '书卷', '灵动', '沉稳', '大气', '温润', '儒雅', '古风'];
const LEGACY_STYLE_ALIASES = { 雅致: '清雅', 端庄: '沉稳', 文雅: '儒雅', 温婉: '温润' };

function normalizeNamingStyles(styles = []) {
  const result = [];
  for (const style of styles) {
    const mapped = LEGACY_STYLE_ALIASES[style] ?? style;
    if (NAMING_STYLES.includes(mapped) && !result.includes(mapped)) {
      result.push(mapped);
    }
  }
  return result;
}

const raw = JSON.parse(readFileSync(recommendedPath, 'utf8'));
const compact = raw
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
      styleTags: normalizeNamingStyles(item.naming.styleTags),
    };
    if (item.traditionalStrokes !== undefined) {
      entry.traditionalStrokes = item.traditionalStrokes;
    }
    return entry;
  });

mkdirSync(dirname(runtimeCharactersPath), { recursive: true });
writeFileSync(runtimeCharactersPath, JSON.stringify(compact));
console.log(`Built public/runtime/recommended-characters.json: ${compact.length} characters.`);
