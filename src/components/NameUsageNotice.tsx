import { buildKeepFilters, type NameFilters } from '../core/recommendation/filters';
import type { GeneratedName } from '../types';

interface NameUsageNoticeProps {
  name: GeneratedName;
  usage?: string;
  summary?: 'modern' | 'combined';
  excludeCharacters?: string;
  onKeep?: (filters: Pick<NameFilters, 'includeCharacters' | 'excludeCharacters'>) => void;
}

export function NameUsageNotice({ name, usage, summary, excludeCharacters = '', onKeep }: NameUsageNoticeProps) {
  const reading = name.explanations?.ordinary?.find((item) => item.id === 'name-naturalness');
  const warning = usage || (reading?.level === 'warning' && reading.summary);
  if (!warning) {
    if (!summary) return null;
    const fallback = summary === 'modern' ? name.scoreExplanations.modern : name.recommendation;
    return <p className="nameRecommendation">{reading?.summary ?? fallback}</p>;
  }
  const actions = onKeep && name.characters.map(({ char }, index) => {
    const other = name.characters[1 - index]?.char;
    if (!other || char === other) return null;
    const next = buildKeepFilters(excludeCharacters, char, other);
    return next && (
      <button key={char} type="button" onClick={() => onKeep(next)}>
        保留“{char}”，排除“{other}”
      </button>
    );
  });
  return (
    <div className="nameUsageNotice">
      <strong>{usage ? '连读提醒' : '整名提醒'}</strong>
      {warning}
      {actions && (
        <div className="nameUsageActions">
          {actions.some(Boolean) ? actions : <span role="status">排除字已达上限，请先减少排除字再试。</span>}
        </div>
      )}
    </div>
  );
}
