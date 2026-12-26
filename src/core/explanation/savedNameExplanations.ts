import type { ExplanationBundle, ExplanationItem } from '../../types';

function validItems(items: ExplanationItem[]) {
  return Array.isArray(items) && items.length > 0 && items.every((item) =>
    typeof item?.id === 'string' && typeof item.title === 'string' && typeof item.summary === 'string' &&
    (item.detail === undefined || typeof item.detail === 'string') &&
    (item.section === undefined || item.section === 'wholeName') &&
    (item.level === undefined || ['info', 'positive', 'warning'].includes(item.level)) &&
    [item.ruleIds, item.references].every((list) =>
      list === undefined || (Array.isArray(list) && list.every((text) => typeof text === 'string'))));
}

// Historical records may predate whole-name evidence. Validate only what the
// panel renders here so saved text remains readable without recommendation data.
export function savedNameExplanations(bundle: ExplanationBundle | undefined) {
  return bundle && validItems(bundle.ordinary) && validItems(bundle.professional) ? bundle : undefined;
}
