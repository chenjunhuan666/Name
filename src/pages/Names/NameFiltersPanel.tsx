import { useEffect, useMemo, useRef, useState } from 'react';
import { NAMING_STYLE_OPTIONS } from '../../config/namingStyles';
import { collectFavoritePreference, collectStyleInput, parseStyleExamples } from '../../core/recommendation/preferenceInput';
import { canPreviewWarm, defaultSort, EXCLUDE_INPUT_MAX_LENGTH } from '../../core/recommendation/filters';
import { FIVE_ELEMENTS } from '../../data/fiveElements';
import type { NameFilters } from '../../store/nameFilters';
import { useNaming } from '../../store/useNaming';
import { ScoreWeightPanel } from './ScoreWeightPanel';
import type { Gender, NamingCharacter, NamingPreference } from '../../types';

const FILTER_INPUT_DEBOUNCE_MS = 220;

interface DebouncedFilterInputProps {
  value: string;
  onCommit: (nextValue: string) => void;
  placeholder: string;
  type?: 'text' | 'search';
  maxLength?: number;
}

function DebouncedFilterInput({
  value,
  onCommit,
  placeholder,
  type = 'text',
  maxLength,
}: DebouncedFilterInputProps) {
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const composingRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const latestCommittedRef = useRef(value);

  useEffect(() => {
    latestCommittedRef.current = value;
  }, [value]);

  if (value !== prevValue) {
    setPrevValue(value);
    setDraft(value);
  }

  const cancelTimer = () => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  };

  useEffect(() => () => cancelTimer(), []);

  const commitNow = (next: string) => {
    cancelTimer();
    if (next !== latestCommittedRef.current) {
      onCommit(next);
    }
  };

  const scheduleCommit = (next: string) => {
    cancelTimer();
    if (next === '') {
      commitNow(next);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = undefined;
      if (!composingRef.current && next !== latestCommittedRef.current) {
        onCommit(next);
      }
    }, FILTER_INPUT_DEBOUNCE_MS);
  };

  return (
    <input
      maxLength={maxLength}
      onBlur={() => {
        if (!composingRef.current) commitNow(draft);
      }}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        if (!composingRef.current) {
          scheduleCommit(next);
        }
      }}
      onCompositionEnd={(event) => {
        composingRef.current = false;
        const next = event.currentTarget.value;
        setDraft(next);
        scheduleCommit(next);
      }}
      onCompositionStart={() => {
        composingRef.current = true;
        cancelTimer();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !composingRef.current) {
          commitNow(event.currentTarget.value);
        }
      }}
      placeholder={placeholder}
      type={type}
      value={draft}
    />
  );
}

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

function FavoriteFilter({ libraryCharacters }: Pick<FilterProps, 'libraryCharacters'>) {
  const { state, dispatch } = useNaming();
  const active = state.nameFilters.favoritePreference;
  const available = useMemo(
    () => collectFavoritePreference(state.surname, state.favorites, libraryCharacters),
    [state.surname, state.favorites, libraryCharacters],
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
          <button disabled={!libraryCharacters.length} onClick={() => apply(available)} type="button">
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

interface FilterProps {
  libraryCharacters: readonly NamingCharacter[];
  bothSpecified: boolean;
}

function StyleExampleFilter({ libraryCharacters, bothSpecified }: FilterProps) {
  const { state, dispatch } = useNaming();
  const applied = state.nameFilters.styleExamples?.join('、');
  const [value, setValue] = useState(applied ?? '');
  const [error, setError] = useState('');
  function apply(text: string) {
    const names = parseStyleExamples(text, state.surname);
    if (!names) return setError('请输入双字名或带当前姓氏的全名，多个用空格或顿号隔开。');
    if (names.length && !collectStyleInput(state.surname, names, libraryCharacters)) {
      return setError('参考名含字库外用字，请换一个名字。');
    }
    setError('');
    setValue(names.join('、'));
    dispatch({ type: 'UPDATE_NAME_FILTERS', payload: { styleExamples: names.length ? names : undefined } });
  }
  return (
    <form className="filterGroup filterGroup--styles pairUsageFilter styleExampleFilter"
      onSubmit={(event) => { event.preventDefault(); apply(value); }}>
      <span>风格参考</span>
      <div>
        <input aria-label="风格参考" placeholder="喜欢但觉得常见的双字名" value={value}
          onChange={(event) => { setValue(event.target.value); setError(''); }} />
        <button type="submit" disabled={!state.surname || !libraryCharacters.length || !value.trim()}>参考并换名</button>
        {(applied || value) && <button type="button" onClick={() => apply('')}>清除参考</button>}
        <small role="status">
          {error && <strong>{error} </strong>}
          {!state.surname ? '请先填写姓氏。' : applied
            ? `本轮参考${applied}的风格和声调，${bothSpecified ? '指定双字时优先预览指定名字。' : '避开原名及同音同调的写法。'}`
            : '多个名字用顿号或空格隔开。仅本轮参考风格和声调，避开原名及同音同调的写法。'}
        </small>
      </div>
    </form>
  );
}

export function NameFiltersPanel(props: FilterProps) {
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
                sortBy: defaultSort(value, state.nameFilters.scoreWeights),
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
          <small>默认避开高频搭配和热门读音。少见搭配优先会进一步收紧范围，保留常用字的自然组合。</small>
        </div>
      </div>

      {preferDistinct && (
        <StyleExampleFilter
          key={`${state.surname}-${gender}-${state.nameFilters.styleExamples?.join(',') ?? ''}`}
          {...props}
        />
      )}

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

      {canPreviewWarm(state.nameFilters, gender) && (
        <div className="filterGroup filterGroup--styles pairUsageFilter">
          <span>温润搭配</span>
          <div>
            <button type="button" aria-pressed={!!state.nameFilters.warmPreview}
              className={state.nameFilters.warmPreview ? 'isSelected' : ''}
              onClick={() => updateFilters({ warmPreview: !state.nameFilters.warmPreview })}>
              {state.nameFilters.warmPreview ? '恢复默认匹配' : '放宽温润用字'}
            </button>
            <small>默认会结合当代男名的搭配判断整名风格。放宽后，也会考虑当代用法证据较少的搭配。</small>
          </div>
        </div>
      )}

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
          <DebouncedFilterInput
            onCommit={(next) => updateFilters({ query: next })}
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
          <DebouncedFilterInput
            maxLength={8}
            onCommit={(next) => updateFilters({ includeCharacters: next })}
            placeholder="例如：清、宁"
            value={includeCharacters}
          />
        </label>
        <label>
          <span>排除字</span>
          <DebouncedFilterInput
            maxLength={EXCLUDE_INPUT_MAX_LENGTH}
            onCommit={(next) => updateFilters({ excludeCharacters: next })}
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
        {mode === 'everyday' && <FavoriteFilter libraryCharacters={props.libraryCharacters} />}
      </div>
      <ScoreWeightPanel />
    </section>
  );
}
