import type { NamingStyle } from '../types';
import styleConfig from './namingStyles.json';

export const NAMING_STYLE_OPTIONS =
  styleConfig.options as readonly NamingStyle[];

const SOURCE_STYLE_TO_V2 =
  styleConfig.sourceToV2 as Readonly<Record<string, NamingStyle>>;

/** 将来源标签归一到 V2 对外九类；未知标签保守归入中性。 */
export function normalizeNamingStyles(
  sourceStyles: readonly string[],
): NamingStyle[] {
  const normalized = sourceStyles.map(
    (style) => SOURCE_STYLE_TO_V2[style] ?? '中性',
  );
  return [...new Set(normalized)];
}
