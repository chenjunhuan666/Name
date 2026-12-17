import { useState } from 'react';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { defaultWeights, isDefaultWeights, normalizeWeights, weightTotal, type ScoreWeights } from '../../core/scoreWeights';
import { useNaming } from '../../store/useNaming';
import './ScoreWeightPanel.css';

export function ScoreWeightPanel() {
  const { state: { nameFilters }, dispatch } = useNaming();
  const applied = nameFilters.scoreWeights ?? defaultWeights;
  const [draft, setDraft] = useState<ScoreWeights>(applied);
  const total = weightTotal(draft);
  const validSteps = NAMING_SCORE_DIMENSIONS.every(({ key }) => Number.isInteger(draft[key] * 2));
  const normalized = validSteps ? normalizeWeights(draft) : undefined;
  const changed = NAMING_SCORE_DIMENSIONS.some(({ key }) => applied[key] !== draft[key]);

  function apply(weights: ScoreWeights) {
    const reset = isDefaultWeights(weights);
    setDraft(weights);
    dispatch({
      type: 'UPDATE_NAME_FILTERS',
      payload: {
        scoreWeights: reset ? undefined : weights,
        sortBy: reset && nameFilters.mode === 'everyday' ? 'recommended' : 'score',
      },
    });
  }

  return (
    <details className="scoreWeights">
      <summary>
        <span>评分权重</span>
        <small>{nameFilters.scoreWeights ? '自定义' : '默认'} · {changed ? '调整待应用' : '可调整八项占比'}</small>
      </summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (normalized) apply(normalized);
      }}>
        <p>提高某项权重，会优先考虑该项表现好的名字。应用后按综合分排序，负面谐音等筛选仍然生效。</p>
        <div className="scoreWeightGrid">
          {NAMING_SCORE_DIMENSIONS.map(({ key, label }) => {
            const value = draft[key];
            const update = (next: number) => setDraft((prev) => ({ ...prev, [key]: next }));
            return (
              <div className="scoreWeightItem" key={key}>
                <label htmlFor={`weight-${key}`}>{label}</label>
                <input
                  type="range" min="0" max="100" step="0.5"
                  aria-label={`${label}权重滑块`}
                  value={Number.isFinite(value) ? value : 0}
                  onChange={(event) => update(event.target.valueAsNumber)}
                />
                <span>
                  <input
                    id={`weight-${key}`} type="number" min="0" max="100" step="0.5" required
                    aria-label={`${label}权重`} inputMode="decimal"
                    value={Number.isFinite(value) ? value : ''}
                    onChange={(event) => update(event.target.valueAsNumber)}
                  />%
                </span>
              </div>
            );
          })}
        </div>
        <div className="scoreWeightActions">
          <span role="status">
            {!normalized ? total === 0 ? '至少保留一项大于 0 的权重' : '请输入 0 到 100 之间的数字，每次调整 0.5%'
              : total === 100 ? '合计 100%' : `合计 ${total}% · 应用时按比例折算为 100%`}
          </span>
          <button type="button" onClick={() => apply(defaultWeights)}>恢复默认</button>
          <button type="submit" disabled={!normalized || !changed}>应用权重</button>
        </div>
      </form>
    </details>
  );
}
