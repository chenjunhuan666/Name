import { useState } from 'react';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { defaultSort } from '../../core/recommendation/filters';
import { defaultWeights, isDefaultWeights, normalizeWeights, weightTotal, type ScoreWeights } from '../../core/scoreWeights';
import { useNaming } from '../../store/useNaming';
import './ScoreWeightPanel.css';

export function ScoreWeightPanel() {
  const { state: { nameFilters, analysis }, dispatch } = useNaming();
  const hasTendencies = Boolean(analysis?.namingTendencies?.length);
  const applied = nameFilters.scoreWeights ?? defaultWeights;
  const [draftState, setDraftState] = useState<{
    source: ScoreWeights;
    values: ScoreWeights;
  }>({ source: applied, values: applied });
  const draft = draftState.source === applied ? draftState.values : applied;
  const setDraft = (updater: ScoreWeights | ((prev: ScoreWeights) => ScoreWeights)) => {
    setDraftState((current) => {
      const base = current.source === applied ? current.values : applied;
      const values = typeof updater === 'function' ? updater(base) : updater;
      return { source: applied, values };
    });
  };
  const total = weightTotal(draft);
  const validSteps = NAMING_SCORE_DIMENSIONS.every(({ key }) => Number.isInteger(draft[key] * 2));
  const normalized = validSteps ? normalizeWeights(draft) : undefined;
  const changed = NAMING_SCORE_DIMENSIONS.some(({ key }) => applied[key] !== draft[key]);

  function apply(weights: ScoreWeights) {
    const scoreWeights = isDefaultWeights(weights) ? undefined : weights;
    setDraft(weights);
    dispatch({
      type: 'UPDATE_NAME_FILTERS',
      payload: {
        scoreWeights,
        sortBy: defaultSort(nameFilters.mode, scoreWeights),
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
        <p>「现代审美」会连姓评估自然度，考虑姓名搭配、日常用语和年代倾向。{!hasTendencies && '当前未提供生辰四柱，五行方向统一按 70 基准分计入综合分。'}应用权重后按综合分排序，负面谐音等筛选仍然生效。</p>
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
