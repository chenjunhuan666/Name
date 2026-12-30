import { useEffect, useMemo, useRef, useState } from 'react';
import type { Response as ReviewResponse } from '../../core/recommendation/preferenceCalibration';
import { Link, useLocation } from 'react-router-dom';
import { NamePairUsage } from '../../components/NamePairUsage';
import { NameUsageNotice } from '../../components/NameUsageNotice';
import { PageIntro } from '../../components/PageIntro';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { createFavoriteNameRecord } from '../../core/storage/namingPersistenceCore';
import { isValidSurname, surnameError } from '../../core/validators/surnameValidator';
import { defaultSort } from '../../core/recommendation/filters';
import type { NameFilters } from '../../store/nameFilters';
import { useNaming } from '../../store/useNaming';
import { NameFiltersPanel } from './NameFiltersPanel';
import { PersonalReview } from './PersonalReview';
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
// Back and Forward may revisit the same list entry more than once.
const openedCards = new Map<string, string>();
const MAX_LIST_ENTRIES = 32;

function rememberCard(key: string, id: string) {
  openedCards.delete(key);
  openedCards.set(key, id);
  if (openedCards.size > MAX_LIST_ENTRIES) {
    const oldest = openedCards.keys().next().value;
    if (oldest !== undefined) openedCards.delete(oldest);
  }
}

export function NamesPage() {
  const { state, loadingRecords } = useNaming();
  if (isValidSurname(state.surname)) return <Recommendations />;
  return (
    <div className="pageWidth innerPage">
      <PageIntro eyebrow="姓名推荐" title="请先填写姓氏"
        description={loadingRecords && !state.surname ? '正在读取本地起名记录…' : surnameError + '，也可以只填姓氏直接查看推荐。'}
        aside={<Link to="/" className="secondaryButton">返回首页填写</Link>} />
    </div>
  );
}

function Recommendations() {
  const [responses, setResponses] = useState<ReviewResponse[]>([]);
  const { state, dispatch, recordsReady } = useNaming();
  const gender = state.nameFilters.gender ?? state.gender;
  const location = useLocation();
  const returnNameId: unknown = openedCards.get(location.key) ?? location.state?.returnNameId;
  const { mode, classicPreference, sortBy, visibleLimit, favoritePreference, preferDistinct, scoreWeights } = state.nameFilters;
  const {
    isLoading, isUpdatingView, displayedSort, provisional, loadError, classicLoadWarning, retry, retryClassics, refreshing,
    classicProgress, classicUnavailable, waitingForSelectedClassic,
    libraryCharacters, filteredCharacterCount, visibleCharacters,
    source, matchedStyle, wholeStyleNote, generatedNames, visibleNames, alternatives, notices, everydayOrder, bothSpecified, showGenderHint,
  } = useNameRecommendations();
  const favoriteIds = useMemo(() => new Set(state.favorites.map(({ name }) => name.id)), [state.favorites]);
  const reviewKey = useMemo(() => {
    const headSignature = visibleNames
      .slice(0, 10)
      .map((name) => `${name.id}:${name.scoreBreakdown.modern ?? ''}`)
      .join(',');
    const {
      element, style, excludedStyles, query, warmPreview, rarityPreference,
      includeCharacters, excludeCharacters, styleExamples,
    } = state.nameFilters;
    return [
      state.surname,
      gender,
      mode,
      element,
      style,
      excludedStyles.join(','),
      query,
      Number(Boolean(warmPreview)),
      rarityPreference,
      classicPreference,
      includeCharacters,
      excludeCharacters,
      styleExamples?.join(',') ?? '',
      displayedSort,
      visibleLimit,
      Number(Boolean(preferDistinct)),
      Number(Boolean(favoritePreference)),
      Number(Boolean(scoreWeights)),
      headSignature,
    ].join('|');
  }, [
    state.surname, gender, mode, state.nameFilters, classicPreference,
    displayedSort, visibleLimit, preferDistinct, favoritePreference, scoreWeights, visibleNames,
  ]);
  const hasTendencies = Boolean(state.analysis?.namingTendencies?.length);
  const activeSortBy = !hasTendencies && sortBy === 'element' ? defaultSort(mode, scoreWeights) : sortBy;
  const positionedLocation = useRef<string | undefined>(undefined);

  // A target missing from the ordinary batch can still appear after enrichment.
  // Once the user takes control, a delayed response must not move the page.
  useEffect(() => {
    if (positionedLocation.current === location.key) return;
    const id = returnNameId;
    const done = () => { positionedLocation.current = location.key; };
    if (typeof id !== 'string') {
      done();
      window.scrollTo(0, 0);
      return;
    }
    const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
    const stop = () => events.forEach((event) => window.removeEventListener(event, cancel));
    function cancel() {
      done();
      stop();
    }
    events.forEach((event) => window.addEventListener(event, cancel, { passive: true }));
    const frame = requestAnimationFrame(() => {
      if (positionedLocation.current === location.key || isLoading || isUpdatingView) return;
      const card = document.getElementById(`candidate-${id}`);
      if (!card && provisional) return;
      cancel();
      if (card) {
        card.scrollIntoView({ block: 'center' });
        card.focus({ preventScroll: true });
      } else window.scrollTo(0, 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [isLoading, isUpdatingView, provisional, location, visibleNames, returnNameId]);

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

      <section className="generatedNamesPanel" aria-busy={isLoading || isUpdatingView}>
        <div className="generatedNamesHeading">
          <div>
            <p className="eyebrow">双字姓名</p>
            <h2>
              {!state.surname ? '等待姓氏信息' : bothSpecified ? '指定用字预览' : `为${state.surname}姓宝宝精选`}
            </h2>
            <p aria-live="polite">
              {isUpdatingView ? '正在更新排序和显示数量，暂时显示上次结果。' : isLoading
                ? waitingForSelectedClassic ? '正在加载所选典籍…' : '正在组合候选名…'
                : loadError
                  ? '姓名生成暂不可用'
                  : `共 ${generatedNames.length} 个候选名${scoreWeights ? ' · 自定义权重' : ''}`}
            </p>
          </div>
          <label className="nameSortControl">
            <span>排序方式</span>
            <select
              onChange={(event) => updateFilters({ sortBy: event.target.value as SortKey })}
              value={activeSortBy}
            >
              {sortOptions
                .filter(({ value }) => mode === 'everyday' || value !== 'recommended')
                .map((option) => (
                  <option key={option.value} value={option.value}
                    disabled={option.value === 'element' && !hasTendencies}>
                    {option.value === 'element' && !hasTendencies ? '五行适配（未评估）' : option.label}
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

        {displayedSort === 'modern' && visibleNames.length > 0 && (
          <p className="libraryMessage">
            按「现代审美」分重排当前候选，连姓考虑日常读法、用字搭配和年代感。分数相同时优先展示综合分高的名字。
          </p>
        )}
        {matchedStyle && visibleNames.length > 0 && (
          <p className="libraryMessage">
              「{matchedStyle}」按整名匹配。{wholeStyleNote ?? (gender === 'male' &&
              visibleNames.some((name) => !name.characters.some((c) => c.styleTags.includes(matchedStyle)))
              ? '部分名字的两个字都没有该风格标签。推荐时参考了真实男名中的搭配习惯、字义和连姓读音。'
              : '至少一个字体现该风格，另一个字参考同类人名中首字和尾字的实际搭配。')}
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
            <button className="quietButton" type="button" onClick={retryClassics} disabled={refreshing}>
              {refreshing ? '正在重试典籍…' : '重试典籍'}
            </button>
          </p>
        ) : null}
        {classicProgress && <p className="libraryMessage" role="status">{classicProgress}</p>}

        {loadError ? (
          <p className="libraryMessage" role="alert">
            {loadError}
            <button className="quietButton" type="button" onClick={retry}>重新生成</button>
          </p>
        ) : visibleNames.length ? (
          <PersonalReview names={visibleNames} alternatives={alternatives} characters={libraryCharacters}
            returningToAlternative={alternatives.some((name) => name.id === returnNameId)}
            scope={{ surname: state.surname.trim(), gender, style: state.nameFilters.style }}
            responses={responses} onChange={setResponses}
            key={reviewKey}
            enabled={everydayOrder && !scoreWeights && !favoritePreference && !preferDistinct && !provisional &&
              !state.nameFilters.includeCharacters.trim() && !isLoading && !isUpdatingView}>
          {(ordered) => <div className="nameResultGrid" inert={isUpdatingView}>
            {ordered.map((name) => (
              <article className="nameResultCard" id={`candidate-${name.id}`} key={name.id} tabIndex={-1}>
                <header>
                  <div>
                    <p>{name.pinyin}</p>
                    <h3>{name.fullName}</h3>
                  </div>
                  {displayedSort === 'modern' ? (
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
                  {displayedSort === 'modern' && ` · 综合分 ${name.score}`}
                  {name.homophoneAssessment.matches.length > 0 && ' · 有近音提示，请查看详情'}
                </p>
                {(preferDistinct || bothSpecified) && <NamePairUsage given={name.givenName} usage={notices?.[name.id]?.usage} compact />}
                <NameUsageNotice
                  name={name}
                  usage={notices?.[name.id]?.warning}
                  summary={displayedSort === 'modern' ? 'modern' : source === 'combined' ? 'combined' : undefined}
                  excludeCharacters={state.nameFilters.excludeCharacters}
                  onKeep={bothSpecified ? updateFilters : undefined}
                />
                <div className="nameCharacterMeanings">
                  {name.characters.map((character, index) => {
                    const primaryElement = Array.isArray(character.element)
                      ? character.element[0]
                      : character.element;
                    return (
                      <div key={`${character.char}-${index}`}>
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
                {name.classic && (!everydayOrder || classicPreference !== 'none' || matchedStyle === '古典') && (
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
                    <span>五行 {name.elementEvaluated === false ? '未评估' : name.scoreBreakdown.element}</span>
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
                      disabled={!recordsReady && favoriteIds.has(name.id)}
                      className="favoriteButton"
                      onClick={() =>
                        dispatch({
                          type: 'SET_FAVORITE',
                          payload: { record: createFavoriteNameRecord(name), saved: !favoriteIds.has(name.id) },
                        })
                      }
                      type="button"
                    >
                      {favoriteIds.has(name.id) ? '已收藏' : '收藏'}
                    </button>
                    <Link className="textLink" to={`/names/${name.id}`}
                      onClick={() => rememberCard(location.key, name.id)}>
                      查看详情 →
                    </Link>
                  </div>
                </footer>
              </article>
            ))}
          </div>}
          </PersonalReview>
        ) : isLoading ? (
          <p className="libraryMessage">{waitingForSelectedClassic ? '正在等待所选典籍的出处数据…' : '正在生成当前条件下的候选…'}</p>
        ) : classicUnavailable ? (
          <p className="libraryMessage" role="status">所选典籍暂不可用。可将典籍筛选切换到「不限典籍」，查看普通推荐。</p>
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
              <h2>{wholeStyleNote ? '本批候选用字' : matchedStyle ? `「${matchedStyle}」风格用字` : '精选静态字库'}</h2>
            </div>
            <p aria-live="polite">
              {isLoading
                ? '正在加载…'
                : loadError
                  ? '加载失败'
                  : `${filteredCharacterCount} / ${libraryCharacters.length} 字`}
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
            <p className="libraryMessage">{waitingForSelectedClassic ? '正在等待所选典籍…' : '正在准备当前条件下的候选用字…'}</p>
          ) : (
            <p className="libraryMessage">
              当前条件没有匹配字符，请放宽五行、风格或生僻度条件。
            </p>
          )}

          {filteredCharacterCount > visibleCharacters.length ? (
            <p className="libraryFootnote">
              这里只展示前 {visibleCharacters.length} 个字。{!wholeStyleNote && '推荐时会使用所有符合筛选条件的字。'}
            </p>
          ) : null}
        </section>

        <aside className="scoreLegend">
          <p className="eyebrow">评分说明</p>
          <h2>综合分不是吉凶分</h2>
          <p>
            每批推荐中，名的第一个字只出现一次，指定的包含字除外。「现代审美」会连姓考虑年代感、搭配习惯和日常用语。可在上方「评分权重」调整八项占比。
          </p>
          <p>部分姓名统计基于世界魔方协会（WCA）拥有并维护的<a href="https://worldcubeassociation.org/results">公开比赛成绩</a>，截至 2026 年 12 月 23 日。参赛年份不代表出生年份，样本不能用于估算全国重名率。</p>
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
