import { nameUsageWarning } from '../core/recommendation/nameUsage';
import type { GeneratedName } from '../types';

interface NameUsageNoticeProps {
  name: GeneratedName;
  onKeep?: (keep: string, exclude: string) => void;
}

export function NameUsageNotice({ name, onKeep }: NameUsageNoticeProps) {
  // Recheck older favorites, which may predate whole-name screening.
  const warning = nameUsageWarning(name.surname, name.givenName, name.characters);
  if (!warning) return null;
  return (
    <div className="nameUsageNotice">
      <strong>连读提醒</strong>
      {warning}综合分未计入这层联想。
      {onKeep && (
        <div className="nameUsageActions">
          {name.characters.map(({ char }, index) => {
            const other = name.characters[1 - index].char;
            return (
              <button key={char} type="button" onClick={() => onKeep(char, other)}>
                保留“{char}”，排除“{other}”
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
