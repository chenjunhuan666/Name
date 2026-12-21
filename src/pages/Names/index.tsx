import { useEffect, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { NamePairUsage } from '../../components/NamePairUsage';
import { NameUsageNotice } from '../../components/NameUsageNotice';
import { PageIntro } from '../../components/PageIntro';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { createFavoriteNameRecord } from '../../core/storage/namingPersistence';
import type { NameFilters } from '../../store/nameFilters';
import { useNaming } from '../../store/useNaming';
import { NameFiltersPanel } from './NameFiltersPanel';
import { useNameRecommendations } from './useNameRecommendations';

const sortOptions = [
  { label: '推荐顺序', value: 'recommended' },
  { label: '整名自然度', value: 'modern' },
  { label: '综合评分', value: 'score' },
  { label: '五行适配', value: 'element' },
  { label: '音律评分', value: 'phonetic' },
  { label: '常用程度', value: 'rarity' },
] as const;
type SortKey = NameFilters['sortBy'];

export function NamesPage() {
  const { state, dispatch } = useNaming();
  const gender = state.nameFilters.gender ?? state.gender;
  const location = useLocation();
  const { mode, classicPreference, sortBy, visibleLimit, favoritePreference, preferDistinct, scoreWeights } = state.nameFilters;
  const {
    isLoading, loadError, classicLoadWarning,
    libraryCharacters, filteredCharacters, visibleCharacters,
    source, matchedStyle, generatedNames, visibleNames, everydayOrder, bothSpecified, showGenderHint,
  } = useNameRecommendations();
  const favoriteIds = useMemo(() => new Set(state.favorites.map(({ name }) => name.id)), [state.favorites]);

  // Wait for the cards once on return. Later filter and sort changes should
  // leave the user at the control they are using.
  useEffect(() => {
    if (isLoading) return;
    const id: unknown = location.state?.returnNameId;
    const card = typeof id === 'string' && document.getElementById(`candidate-${id}`);
    if (card) {
      card.scrollIntoView({ block: 'center' });
      card.focus({ preventScroll: true });
    } else {
      window.scrollTo(0, 0);
    }
  }, [isLoading, location]);

  function updateFilters(payload: Partial<NameFilters>) {
    dispatch({ type: 'UPDATE_NAME_FILTERS', payload });
  }

  return (
    <div className="pageWidth innerPage namesPage">
      <PageIntro
        eyebrow="姓名推荐"
        title="连着姓氏读一读"
        description={
          mode === 'everyday'
            ? '默认推荐会连姓考虑自然度，尽量错开读音、用字和意象相近的名字。五行默认只作参考，选定后两个字都要符合。'
            : '从符合条件的字中尝试新搭配，先看字序、字义和全名读音，再按八项综合评分排序。'
        }
        aside={<span className="phaseTag">本地生成</span>}
      />

      <NameFiltersPanel libraryCharacters={libraryCharacters} bothSpecified={bothSpecified} />
      {import.meta.env.DEV && state.surname && <Link to="/dev/quality">查看本次推荐评测</Link>}

      <section className="generatedNamesPanel" aria-busy={isLoading}>
        <div className="generatedNamesHeading">
          <div>
            <p className="eyebrow">双字姓名</p>
            <h2>
              {!state.surname ? '等待姓氏信息' : bothSpecified ? '指定用字预览' : `为${state.surname}姓宝宝精选`}
            </h2>
            <p aria-live="polite">
              {isLoading
                ? '正在组合候选名…'
                : loadError
                  ? '姓名生成暂不可用'
                  : `共 ${generatedNames.length} 个候选名${scoreWeights ? ' · 自定义权重' : ''}`}
            </p>
          </div>
          <label className="nameSortControl">
            <span>排序方式</span>
            <select
              onChange={(event) => updateFilters({ sortBy: event.target.value as SortKey })}
              value={sortBy}
            >
              {sortOptions
                .filter(({ value }) => mode === 'everyday' || value !== 'recommended')
                .map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
            </select>
          </label>
          <label className="nameSortControl">
            <span>显示数量</span>
            <select
              onChange={(event) => updateFilters({
                visibleLimit: Number(event.target.value) as NameFilters['visibleLimit'],
              })}
              value={visibleLimit}
            >
              <option value={30}>前 30 个</option>
              <option value={60}>前 60 个</option>
            </select>
          </label>
        </div>

        {sortBy === 'modern' && visibleNames.length > 0 && (
          <p className="libraryMessage">
            按「现代审美」分重排当前候选，连姓考虑日常读法、用字搭配和年代感。分数相同时优先展示综合分高的名字。
          </p>
        )}
        {matchedStyle && visibleNames.length > 0 && (
          <p className="libraryMessage">
            「{matchedStyle}」按整名匹配。{matchedStyle === '温润' && state.nameFilters.warmPreview && gender === 'male'
              ? '结合真实男名的首尾搭配和字义判断，部分名字的单字没有温润标签。'
              : '至少一个字体现该风格，另一个字参考同类人名中首字和尾字的实际搭配。'}
          </p>
        )}
        {showGenderHint && state.surname && !isLoading && !loadError && (
          <p className="libraryMessage">
            指定一个字时，会避开样本中明显偏向另一性别的双字名。想看更多搭配，可将性别切换到“全部”。
          </p>
        )}

        {favoritePreference && source === 'everyday' && visibleNames.length > 0 && (
          <p className="favoriteReference" role="status">
            本轮参考{[...favoritePreference.names].slice(0, 3).map((name) => state.surname + name).join('、')}
            {favoritePreference.names.size > 3 && `等 ${favoritePreference.names.size} 个名字`}的用字、声调和风格。
            增减收藏不会自动改变当前顺序。
          </p>
        )}

        {mode === 'everyday' && source === 'combined' && generatedNames.length > 0 ? (
          <p className="libraryMessage libraryMessageWarning" role="status">
            这些条件下没有匹配的日常搭配。以下为按相同条件自由组合的名字。
            {favoritePreference && '自由组合暂不使用收藏偏好。'}
          </p>
        ) : null}

        {classicLoadWarning ? (
          <p className="libraryMessage libraryMessageWarning" role="status">
            {classicLoadWarning}
          </p>
        ) : null}

        {loadError ? (
          <p className="libraryMessage" role="alert">
            {loadError}
          </p>
        ) : visibleNames.length ? (
          <div className="nameResultGrid">
            {visibleNames.map((name) => (
              <article className="nameResultCard" id={`candidate-${name.id}`} key={name.id} tabIndex={-1}>
                <header>
                  <div>
                    <p>{name.pinyin}</p>
                    <h3>{name.fullName}</h3>
                  </div>
                  {sortBy === 'modern' ? (
                    <strong aria-label={`整名自然度 ${name.scoreBreakdown.modern} 分`}>
                      {name.scoreBreakdown.modern}
                      <small>自然度</small>
                    </strong>
                  ) : !everydayOrder && (
                    <strong aria-label={`综合评分 ${name.score} 分`}>
                      {name.score}
                      <small>综合分</small>
                    </strong>
                  )}
                </header>

                <p className="nameToneLine">
                  声调 {name.tones.join(' - ')}
                  {!everydayOrder && ` · 音律 ${name.scoreBreakdown.phonetic}`}
                  {sortBy === 'modern' && ` · 综合分 ${name.score}`}
                  {name.homophoneAssessment.matches.length > 0 && ' · 有近音提示，请查看详情'}
                </p>
                {(preferDistinct || bothSpecified) && <NamePairUsage given={name.givenName} compact />}
                <NameUsageNotice
                  name={name}
                  summary={sortBy === 'modern' ? 'modern' : source === 'combined' ? 'combined' : undefined}
                  onKeep={bothSpecified ? (keep, exclude) => updateFilters({
                    includeCharacters: keep,
                    excludeCharacters: state.nameFilters.excludeCharacters + exclude,
                  }) : undefined}
                />
                <div className="nameCharacterMeanings">
                  {name.characters.map((character) => {
                    const primaryElement = Array.isArray(character.element)
                      ? character.element[0]
                      : character.element;
                    return (
                      <div key={character.char}>
                        <strong data-element={primaryElement}>{character.char}</strong>
                        <span data-element={primaryElement}>
                          {Array.isArray(character.element)
                            ? character.element.join(' / ')
                            : character.element}
                        </span>
                        <p>{character.meaning}</p>
                      </div>
                    );
                  })}
                </div>
                {name.classic && (!everydayOrder || classicPreference !== 'none') && (
                  <p className="nameClassicReference hasSource">
                    <strong>
                      {name.classic.level === 'C' ? '意象化用' : name.classic.level === 'B' ? '同句用字' : '原文连用'}
                      {' · '}{name.classic.level ?? 'A'}级
                    </strong>
                    <span>{name.classic.display}</span>
                    <q>{name.classic.text}</q>
                  </p>
                )}
                {!everydayOrder && (
                  <div className="nameScoreSummary" aria-label="主要评分构成">
                    <span>五行 {name.scoreBreakdown.element}</span>
                    <span>字义 {name.scoreBreakdown.meaning}</span>
                    <span>谐音 {name.scoreBreakdown.homophone}</span>
                  </div>
                )}
                <footer>
                  <div className="nameStyleTags">
                    {(matchedStyle ? [matchedStyle, ...name.styleTags.filter((tag) => tag !== matchedStyle)]
                      : name.styleTags).slice(0, 3).map((tag) => (
                      <span key={tag}>{tag === matchedStyle && !name.styleTags.includes(tag) ? `整名${tag}` : tag}</span>
                    ))}
                  </div>
                  <div className="nameCardActions">
                    <button
                      aria-pressed={favoriteIds.has(name.id)}
                      className="favoriteButton"
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_FAVORITE',
                          payload: createFavoriteNameRecord(name),
                        })
                      }
                      type="button"
                    >
                      {favoriteIds.has(name.id) ? '已收藏' : '收藏'}
                    </button>
                    <Link className="textLink" to={`/names/${name.id}`}>
                      查看详情 →
                    </Link>
                  </div>
                </footer>
              </article>
            ))}
          </div>
        ) : isLoading ? (
          <p className="libraryMessage">正在读取本地字库与读音索引…</p>
        ) : (
          <p className="libraryMessage">
            {state.surname.trim()
              ? '当前条件下没有合适的搭配。可以少指定一个字，或放宽五行、风格和典籍限制。'
              : '请返回首页补充姓氏。'}
          </p>
        )}

        {generatedNames.length > visibleNames.length ? (
          <p className="libraryFootnote">
            当前展示前 {visibleNames.length} 名；切换排序方式可比较同一批候选。
          </p>
        ) : null}
      </section>

      <div className="namesLayout">
        <section className="characterLibraryPanel" aria-busy={isLoading}>
          <div className="libraryHeading">
            <div>
              <p className="eyebrow">候选汉字</p>
              <h2>{matchedStyle ? `「${matchedStyle}」风格用字` : '精选静态字库'}</h2>
            </div>
            <p aria-live="polite">
              {isLoading
                ? '正在加载…'
                : loadError
                  ? '加载失败'
                  : `${filteredCharacters.length} / ${libraryCharacters.length} 字`}
            </p>
          </div>

          {loadError ? (
            <p className="libraryMessage" role="alert">
              {loadError}
            </p>
          ) : visibleCharacters.length ? (
            <div className="characterGrid">
              {visibleCharacters.map((character) => {
                const primaryElement = Array.isArray(character.element)
                  ? character.element[0]
                  : character.element;
                return (
                  <article className="characterCard" key={character.char}>
                    <strong data-element={primaryElement}>{character.char}</strong>
                    <div>
                      <span>{character.pinyin}</span>
                      <em data-element={primaryElement}>
                        {Array.isArray(character.element)
                          ? character.element.join(' / ')
                          : character.element}
                      </em>
                    </div>
                    <p>{character.meaning}</p>
                    <footer>
                      {character.styleTags.slice(0, 2).map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </footer>
                  </article>
                );
              })}
            </div>
          ) : isLoading ? (
            <p className="libraryMessage">正在读取本地汉字数据…</p>
          ) : (
            <p className="libraryMessage">
              当前条件没有匹配字符，请放宽五行、风格或生僻度条件。
            </p>
          )}

          {filteredCharacters.length > visibleCharacters.length ? (
            <p className="libraryFootnote">
              这里只展示前 {visibleCharacters.length} 个字，推荐时会使用所有符合筛选条件的字。
            </p>
          ) : null}
        </section>

        <aside className="scoreLegend">
          <p className="eyebrow">评分说明</p>
          <h2>综合分不是吉凶分</h2>
          <p>
            每批推荐中，名的第一个字只出现一次，指定的包含字除外。「现代审美」会连姓考虑年代感、搭配习惯和日常用语。可在上方「评分权重」调整八项占比。
          </p>
          <ul>
            {NAMING_SCORE_DIMENSIONS.map((dimension) => (
              <li key={dimension.key}>
                <span>{dimension.label}</span>
                <strong>
                  {scoreWeights?.[dimension.key] ?? dimension.weight}%
                </strong>
              </li>
            ))}
          </ul>
          <a
            className="textLink"
            href="https://github.com/cicbyte/ai-chinese-naming"
            rel="noreferrer"
            target="_blank"
          >
            查看字典来源与许可 →
          </a>
        </aside>
      </div>

      <div className="pageActions">
        <Link className="secondaryButton" to="/analysis">
          返回八字分析
        </Link>
      </div>
    </div>
  );
}
