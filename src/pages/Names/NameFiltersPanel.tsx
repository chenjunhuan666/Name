import { useMemo } from 'react';
import { NAMING_STYLE_OPTIONS } from '../../config/namingStyles';
import { collectFavoritePreference } from '../../core/recommendation/favoritePreference';
import { FIVE_ELEMENTS } from '../../data/fiveElements';
import type { NameFilters } from '../../store/nameFilters';
import { useNaming } from '../../store/useNaming';
import { ScoreWeightPanel } from './ScoreWeightPanel';
import type { Gender, NamingPreference } from '../../types';

const styleOptions = ['全部', ...NAMING_STYLE_OPTIONS] as const;
const rarityOptions = [
  { label: '常用优先', value: 'common' },
  { label: '均衡', value: 'balanced' },
  { label: '允许个性字', value: 'distinctive' },
] as const;
const classicOptions: Array<{
  label: string;
  value: NonNullable<NamingPreference['classicPreference']>;
}> = [
  { label: '不限典籍', value: 'none' },
  { label: '诗经', value: 'shijing' },
  { label: '楚辞', value: 'chuci' },
  { label: '儒家经典', value: 'confucian' },
  { label: '道家经典', value: 'taoist' },
  { label: '唐诗', value: 'tang' },
  { label: '宋词', value: 'song' },
];
const genderOptions: { label: string; value: Gender | 'all' }[] = [
  { label: '全部', value: 'all' },
  { label: '男宝', value: 'male' },
  { label: '女宝', value: 'female' },
];

function FavoriteFilter() {
  const { state, dispatch } = useNaming();
  const active = state.nameFilters.favoritePreference;
  const available = useMemo(
    () => collectFavoritePreference(state.surname, state.favorites),
    [state.surname, state.favorites],
  );
  const changed = active && available && (active.names.size !== available.names.size
    || [...available.names].some((name) => !active.names.has(name)));
  function apply(favoritePreference: NameFilters['favoritePreference']) {
    dispatch({
      type: 'UPDATE_NAME_FILTERS',
      payload: { favoritePreference, sortBy: 'recommended' },
    });
  }

  return (
    <div className="filterGroup favoriteFilter">
      <span>偏好</span>
      <div>
        {available && (!active || changed) && (
          <button onClick={() => apply(available)} type="button">
            {active ? '更新参考' : '参考收藏'} · {available.names.size}
          </button>
        )}
        {active && (
          <button className="isSelected" onClick={() => apply(undefined)} type="button">
            取消参考
          </button>
        )}
        {!active && (
          <small>{available ? '按用字、声调和风格推荐' : '收藏同姓的名字后，可按喜好推荐'}</small>
        )}
        {active && !changed && (
          <small>{available ? `本轮参考 ${active.names.size} 个名字` : '同姓收藏已清空，本轮仍保留参考'}</small>
        )}
      </div>
    </div>
  );
}

export function NameFiltersPanel() {
  const { state, dispatch } = useNaming();
  const {
    mode, element, gender = state.gender, style, excludedStyles, query,
    rarityPreference, classicPreference, includeCharacters, excludeCharacters, preferDistinct,
  } = state.nameFilters;
  function updateFilters(payload: Partial<NameFilters>) {
    dispatch({ type: 'UPDATE_NAME_FILTERS', payload });
  }

  return (
    <section className="characterFilters" aria-label="起名汉字筛选">
      <div className="filterGroup">
        <span>取名方式</span>
        <div>
          {(['everyday', 'combined'] as const).map((value) => (
            <button
              aria-pressed={mode === value}
              className={mode === value ? 'isSelected' : ''}
              key={value}
              onClick={() => updateFilters({
                mode: value,
                sortBy: value === 'everyday' && !state.nameFilters.scoreWeights ? 'recommended' : 'score',
              })}
              type="button"
            >
              {value === 'everyday' ? '日常搭配' : '自由组合'}
            </button>
          ))}
        </div>
      </div>

      <div className="filterGroup">
        <span>五行</span>
        <div>
          <button
            aria-pressed={element === 'all'}
            className={element === 'all' ? 'isSelected' : ''}
            onClick={() => updateFilters({ element: 'all' })}
            type="button"
          >
            全部
          </button>
          {FIVE_ELEMENTS.map((item) => (
            <button
              aria-pressed={element === item}
              className={element === item ? 'isSelected' : ''}
              data-element={item}
              key={item}
              onClick={() => updateFilters({ element: item })}
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="filterGroup">
        <span>性别</span>
        <div>
          {genderOptions.map((item) => (
            <button
              aria-pressed={gender === item.value}
              className={gender === item.value ? 'isSelected' : ''}
              key={item.value}
              onClick={() => updateFilters({ gender: item.value })}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="filterGroup filterGroup--styles pairUsageFilter">
        <span>搭配偏好</span>
        <div>
          <button
            aria-pressed={!preferDistinct}
            className={!preferDistinct ? 'isSelected' : ''}
            onClick={() => updateFilters({ preferDistinct: false })}
            type="button"
          >
            常规推荐
          </button>
          <button
            aria-pressed={preferDistinct}
            className={preferDistinct ? 'isSelected' : ''}
            onClick={() => updateFilters({ preferDistinct: true })}
            type="button"
          >
            少见搭配优先
          </button>
          <small>参考样本中搭配过的姓氏数量和同音写法，无法推算实际重名率。</small>
        </div>
      </div>

      <div className="filterGroup filterGroup--styles">
        <span>风格</span>
        <div>
          {styleOptions.map((item) => (
            <button
              aria-pressed={style === item}
              className={style === item ? 'isSelected' : ''}
              key={item}
              onClick={() => updateFilters({
                style: item,
                excludedStyles: excludedStyles.filter((excluded) => excluded !== item),
              })}
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="filterGroup filterGroup--styles">
        <span>排除风格</span>
        <div>
          {NAMING_STYLE_OPTIONS.map((item) => {
            const isExcluded = excludedStyles.includes(item);
            return (
              <button
                aria-pressed={isExcluded}
                className={isExcluded ? 'isSelected' : ''}
                key={item}
                onClick={() => updateFilters({
                  excludedStyles: isExcluded
                    ? excludedStyles.filter((styleName) => styleName !== item)
                    : [...excludedStyles, item],
                  style: style === item ? '全部' : style,
                })}
                type="button"
              >
                {item}
              </button>
            );
          })}
        </div>
      </div>

      <div className="characterSearchRow">
        <label>
          <span>关键词</span>
          <input
            onChange={(event) => updateFilters({ query: event.target.value })}
            placeholder="汉字、拼音或字义"
            type="search"
            value={query}
          />
        </label>
        <label>
          <span>生僻度</span>
          <select
            onChange={(event) => updateFilters({
              rarityPreference: event.target.value as NameFilters['rarityPreference'],
            })}
            value={rarityPreference}
          >
            {rarityOptions.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>包含字</span>
          <input
            maxLength={8}
            onChange={(event) => updateFilters({ includeCharacters: event.target.value })}
            placeholder="例如：清、宁"
            value={includeCharacters}
          />
        </label>
        <label>
          <span>排除字</span>
          <input
            maxLength={16}
            onChange={(event) => updateFilters({ excludeCharacters: event.target.value })}
            placeholder="例如：梓、沐"
            value={excludeCharacters}
          />
        </label>
        <label>
          <span>典籍</span>
          <select
            onChange={(event) => updateFilters({
              classicPreference: event.target.value as NameFilters['classicPreference'],
            })}
            value={classicPreference}
          >
            {classicOptions.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {mode === 'everyday' && <FavoriteFilter />}
      </div>
      <ScoreWeightPanel />
    </section>
  );
}
