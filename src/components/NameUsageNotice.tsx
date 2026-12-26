import type { GeneratedName } from '../types';

interface NameUsageNoticeProps {
  name: GeneratedName;
  usage?: string;
  summary?: 'modern' | 'combined';
  onKeep?: (keep: string, exclude: string) => void;
}

export function NameUsageNotice({ name, usage, summary, onKeep }: NameUsageNoticeProps) {
  const reading = name.explanations?.ordinary?.find((item) => item.id === 'name-naturalness');
  const warning = usage || (reading?.level === 'warning' && reading.summary);
  if (!warning) {
    if (!summary) return null;
    const fallback = summary === 'modern' ? name.scoreExplanations.modern : name.recommendation;
    return <p className="nameRecommendation">{reading?.summary ?? fallback}</p>;
  }
  return (
    <div className="nameUsageNotice">
      <strong>{usage ? '连读提醒' : '整名提醒'}</strong>
      {warning}
      {onKeep && (
        <div className="nameUsageActions">
          {name.characters.map(({ char }, index) => {
            const other = name.characters[1 - index]?.char;
            if (!other || char === other) return null;
            return (
              <button key={`${char}-${index}`} type="button" onClick={() => onKeep(char, other)}>
                保留“{char}”，排除“{other}”
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
