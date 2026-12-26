import { SIXTY_JIA_ZI } from '../../data/sixtyJiaZi';
import {
  getValidHourJiaZiList,
  getValidMonthJiaZiList,
  parseJiaZi,
} from '../../core/bazi/ganzhi';
import { PILLAR_LABELS } from '../../core/validators/baziValidator';
import type { BaziInputErrors } from '../../core/validators/baziValidator';
import type { BaziInputValues, PillarKey } from '../../types';

const PILLAR_KEYS: PillarKey[] = ['year', 'month', 'day', 'hour'];

interface BaziInputProps {
  values: BaziInputValues;
  errors?: BaziInputErrors;
  onChange: (key: PillarKey, value: string) => void;
}

function getOptionsForPillar(
  key: PillarKey,
  values: BaziInputValues,
): { value: string; label: string }[] {
  if (key === 'month') {
    const yearPillar = parseJiaZi(values.year);
    if (yearPillar) {
      const validMonths = getValidMonthJiaZiList(yearPillar.stem);
      if (
        values.month &&
        !validMonths.some((option) => option.value === values.month)
      ) {
        return [
          { value: values.month, label: `${values.month}（与年干五虎遁不符）` },
          ...validMonths,
        ];
      }
      return validMonths;
    }
  }

  if (key === 'hour') {
    const dayPillar = parseJiaZi(values.day);
    if (dayPillar) {
      const validHours = getValidHourJiaZiList(dayPillar.stem);
      if (
        values.hour &&
        !validHours.some((option) => option.value === values.hour)
      ) {
        return [
          { value: values.hour, label: `${values.hour}（与日干五鼠遁不符）` },
          ...validHours,
        ];
      }
      return validHours;
    }
  }

  return SIXTY_JIA_ZI.map((jiaZi, index) => ({
    value: jiaZi,
    label: `${String(index + 1).padStart(2, '0')} · ${jiaZi}`,
  }));
}

export function BaziInput({ values, errors = {}, onChange }: BaziInputProps) {
  return (
    <fieldset className="baziInputFieldset">
      <legend className="srOnly">选择年柱、月柱、日柱和时柱</legend>
      <div className="baziInputGrid">
        {PILLAR_KEYS.map((key) => {
          const errorId = `${key}-pillar-error`;
          const options = getOptionsForPillar(key, values);

          return (
            <label className="formField" key={key}>
              <span>{PILLAR_LABELS[key]}</span>
              <select
                aria-describedby={errors[key] ? errorId : undefined}
                aria-invalid={Boolean(errors[key])}
                name={key}
                onChange={(event) => onChange(key, event.target.value)}
                value={values[key]}
              >
                <option value="">请选择</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errors[key] ? (
                <small className="fieldError" id={errorId}>
                  {errors[key]}
                </small>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
