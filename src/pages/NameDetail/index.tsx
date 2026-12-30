import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ExplanationPanel } from '../../components/ExplanationPanel';
import { NameLookupLink, NamePairUsage } from '../../components/NamePairUsage';
import { NameUsageNotice } from '../../components/NameUsageNotice';
import { PageIntro } from '../../components/PageIntro';
import { PhaseNotice } from '../../components/PhaseNotice';
import { FEATURES } from '../../config/featureFlags';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { daoistAudio } from '../../core/audio/daoistAudio';
import { savedNameExplanations } from '../../core/explanation/savedNameExplanations';
import { classicalAssociation } from '../../core/recommendation/classicalAssociations';
import type { NameDetailResponse } from '../../core/recommendation/workerProtocol';
import { weightsFor } from '../../core/scoreWeights';
import {
  createFavoriteNameRecord,
  createRecentNameViewRecord,
} from '../../core/storage/namingPersistenceCore';
import { daoistTheme } from '../../core/theme/daoistTheme';
import { useNaming } from '../../store/useNaming';
import { requestNameDetails } from '../Names/recommendationWorkerClient';

export function NameDetailPage() {
  const { nameId } = useParams();
  const { state: navigation } = useLocation();
  const { state, dispatch, loadingRecords, recordsReady } = useNaming();
  const [exportStatus, setExportStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const exportResetTimer = useRef<number | undefined>(undefined);
  const recordedNameId = useRef<string | undefined>(undefined);
  const current = state.generatedNames.find(({ id }) => id === nameId);
  const favorite = state.favorites.find(({ name }) => name.id === nameId)?.name;
  const recent = state.recentViews.find(({ name }) => name.id === nameId)?.name;
  const snapshot = navigation?.record === 'favorite' ? favorite : navigation?.record === 'recent' ? recent : undefined;
  const name = snapshot ?? current ?? favorite ?? recent;
  const weights = name && weightsFor(name);
  const association = name && classicalAssociation(name);
  const isFavorite = state.favorites.some(
    ({ name: favorite }) => favorite.id === nameId,
  );
  // IndexedDB creates fresh objects on every sync. Compare only this name's
  // content, including its saved scores and evidence, not its ID alone.
  const snapshotKey = useMemo(() => name && JSON.stringify(name), [name]);
  const getSnapshot = useEffectEvent(() => name);
  const [response, setResponse] = useState<{ key: string; data: NameDetailResponse }>();
  const details = response?.key === snapshotKey ? response?.data : undefined;
  const advancedExplanations = FEATURES.advancedExplanation
    ? details?.explanations ?? savedNameExplanations(name?.explanations)
    : undefined;

  useEffect(() => {
    const target = getSnapshot();
    if (target && snapshotKey) return requestNameDetails(target, (data) => setResponse({ key: snapshotKey, data }));
  }, [snapshotKey]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [nameId]);

  useEffect(() => () => {
    if (exportResetTimer.current !== undefined) {
      window.clearTimeout(exportResetTimer.current);
      exportResetTimer.current = undefined;
    }
  }, []);

  useEffect(() => {
    if (!recordsReady && name !== current) return;
    const previous = recordedNameId.current;
    recordedNameId.current = name?.id;
    if (name && name.id !== previous) {
      dispatch({
        type: 'RECORD_NAME_VIEW',
        payload: createRecentNameViewRecord(name),
      });
    }
  }, [dispatch, name, current, recordsReady]);

  if (!name && loadingRecords) return <p className="pageWidth innerPage" role="status">正在读取本地姓名记录…</p>;
  if (!name) {
    return (
      <div className="pageWidth innerPage">
        <PageIntro
          eyebrow="姓名详情"
          title="当前浏览器中未找到这个姓名"
          description="该姓名既不在当前候选中，也未保存在收藏或最近浏览记录里。"
          aside={<span className="phaseTag">结果已失效</span>}
        />
        <PhaseNotice
          eyebrow="本地数据"
          title="请返回推荐页重新生成"
          description="这不是网络错误。返回推荐页后，会根据最近一次起名信息重新生成候选姓名。"
        />
        <div className="pageActions">
          <Link className="secondaryButton" to="/names">
            返回姓名推荐
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pageWidth innerPage">
      <PageIntro
        eyebrow="姓名详情"
        title={name.fullName}
        description={`${name.pinyin} · 声调 ${name.tones.join(' - ')}`}
      />

      <section className="detailHero contentCard">
        <div className="detailName" aria-label={name.fullName}>
          {[...name.fullName].map((character, index) => (
            <span key={`${character}-${index}`}>{character}</span>
          ))}
        </div>
        <div>
          <p className="eyebrow">综合参考分</p>
          <strong>{name.score}</strong>
          <p>综合分按各项权重计算。推荐顺序还会考虑读音、搭配习惯和同批名字的差异。</p>
          <div className="detailHeroActions">
            <button
              aria-pressed={isFavorite}
              disabled={isFavorite && !recordsReady}
              className="favoriteButton favoriteButton--detail"
              onClick={() =>
                dispatch({
                  type: 'SET_FAVORITE',
                  payload: { record: createFavoriteNameRecord(name), saved: !isFavorite },
                })
              }
              type="button"
            >
              {isFavorite ? '取消收藏' : '收藏这个姓名'}
            </button>
            <button
              className="secondaryButton exportScrollButton"
              disabled={exportStatus === 'saving'}
              onClick={() => {
                if (exportResetTimer.current !== undefined) {
                  window.clearTimeout(exportResetTimer.current);
                  exportResetTimer.current = undefined;
                }
                setExportStatus('saving');
                const matchesCurrentSession =
                  name.elementEvaluated !== false &&
                  Boolean(state.bazi) &&
                  state.surname.trim() === name.surname;
                void import('../../core/export/nameScrollExporter')
                  .then(({ exportDaoistNameScroll }) =>
                    exportDaoistNameScroll(
                      name,
                      daoistTheme.getTheme(),
                      matchesCurrentSession
                        ? {
                            bazi: state.bazi,
                            analysis: state.analysis,
                            birthLabel: state.calendarResult
                              ? `${state.calendarResult.trueSolarTime?.enabled ? '真太阳时' : '公历'} ${state.calendarResult.solarDateText}`
                              : undefined,
                          }
                        : undefined,
                    ),
                  )
                  .then(() => {
                    daoistAudio.playSfx('favorite');
                    setExportStatus('saved');
                    exportResetTimer.current = window.setTimeout(() => {
                      exportResetTimer.current = undefined;
                      setExportStatus('idle');
                    }, 2400);
                  })
                  .catch(() => {
                    setExportStatus('error');
                    exportResetTimer.current = window.setTimeout(() => {
                      exportResetTimer.current = undefined;
                      setExportStatus('idle');
                    }, 2600);
                  });
              }}
              type="button"
            >
              {exportStatus === 'saving'
                ? '正在拓印…'
                : exportStatus === 'saved'
                  ? '已拓印保存 ✓'
                  : exportStatus === 'error'
                    ? '拓印失败，请重试'
                    : '拓印泥金名帖'}
            </button>
          </div>
        </div>
      </section>

      {details?.error && <p className="libraryMessage libraryMessageWarning" role="alert">{details.error}</p>}
      {advancedExplanations ? (
        <ExplanationPanel
          key={name.id}
          bundle={advancedExplanations}
          description="普通解释看连读和日常使用，专业解释可核对搭配样本、分数和权重。"
          title={`${name.fullName}的用字与读音`}
        />
      ) : details && (
        <>
          <NameUsageNotice name={name} usage={details?.warning} />
          <NamePairUsage given={name.givenName} usage={details?.usage} minimumPairSamples={details?.minimumPairSamples} />
        </>
      )}
      <section className="conversationExamples contentCard" aria-label="日常称呼试读">
        <h2>日常称呼试读</h2>
        <dl>
          {details?.examples?.map(({ id, label, text, hint, kind }) => (
            <div key={id}>
              <dt>{label}</dt>
              <dd>{text}{hint && <small>{kind} · {hint}。</small>}</dd>
            </div>
          ))}
        </dl>
        {!details && <p role="status">正在准备试读和用字提示…</p>}
        {advancedExplanations && <p className="namePairUsage"><NameLookupLink /></p>}
      </section>
      <section className="nameCharacterDetails" aria-label="单字解释">
        {name.characters.map((character, index) => {
          const primaryElement = Array.isArray(character.element)
            ? character.element[0]
            : character.element;
          return (
            <article className="contentCard" key={`${character.char}-${index}`}>
              <header>
                <strong data-element={primaryElement}>{character.char}</strong>
                <div>
                  <h2>{character.pinyin}</h2>
                  <p>第 {character.tone} 声</p>
                </div>
              </header>
              <p>{character.meaning}</p>
              <dl>
                <div>
                  <dt>五行</dt>
                  <dd data-element={primaryElement}>
                    {Array.isArray(character.element)
                      ? character.element.join(' / ')
                      : character.element}
                  </dd>
                </div>
                <div>
                  <dt>部首</dt>
                  <dd>{character.radical ?? '未收录'}</dd>
                </div>
                <div>
                  <dt>笔画</dt>
                  <dd>{character.strokes ?? '未收录'}</dd>
                </div>
                <div>
                  <dt>生僻度</dt>
                  <dd>{character.rarity}</dd>
                </div>
              </dl>
              <footer>{character.styleTags.join(' · ')}</footer>
            </article>
          );
        })}
      </section>

      {!advancedExplanations && details ? (
        <>
          <section className="detailGrid">
        <article className="contentCard detailCard">
          <span className="detailCard__number">01</span>
          <h2>音韵结构</h2>
          <p>{name.pinyin}</p>
          <dl className="phoneticDetails">
            <div>
              <dt>声调</dt>
              <dd>{name.tones.join(' - ')}</dd>
            </div>
            <div>
              <dt>声母</dt>
              <dd>
                {name.phoneticAssessment.initials
                  .map((value) => value || '零声母')
                  .join(' · ')}
              </dd>
            </div>
            <div>
              <dt>韵母</dt>
              <dd>{name.phoneticAssessment.finals.join(' · ')}</dd>
            </div>
          </dl>
          <p>{name.phoneticAssessment.notes.join('')}</p>
        </article>

        <article className="contentCard detailCard">
          <span className="detailCard__number">02</span>
          <h2>普通话谐音检查</h2>
          <strong className="safeResult">
            {name.homophoneAssessment.matches.length
              ? '存在近音提示'
              : '分层检查通过'}
          </strong>
          <p>{name.scoreExplanations.homophone}</p>
          <p className="modelDisclaimer">
            当前覆盖完整姓名、名字两字、姓与首字的精确匹配，并对部分普通话近音和网络负面词作提示；不覆盖方言或全部人工联想。
          </p>
        </article>
          </section>

          <section className="scoreBreakdownPanel contentCard">
        <div className="libraryHeading">
          <div>
            <p className="eyebrow">评分构成</p>
            <h2>每一分都有当前规则依据</h2>
          </div>
          <p>综合分 {name.score}</p>
        </div>
        <div className="scoreBreakdownList">
          {NAMING_SCORE_DIMENSIONS.map((dimension) => {
            const unavailable = dimension.key === 'element' && name.elementEvaluated === false;
            const dimensionScore =
              name.scoreBreakdown[dimension.key] ??
              (dimension.key === 'modern' ? 80 : 0);

            return (
              <article key={dimension.key}>
                <div>
                  <strong>{dimension.label}</strong>
                  <span>
                    权重 {weights?.[dimension.key] ?? dimension.weight}% · {unavailable ? '未评估' : `${dimensionScore} 分`}
                  </span>
                </div>
                {!unavailable && <div className="scoreBar" aria-hidden="true">
                  <i style={{ width: `${dimensionScore}%` }} />
                </div>}
                <p>
                  {name.scoreExplanations[dimension.key] ??
                    '旧版收藏记录未包含该维度，展示中性基准分。'}
                </p>
              </article>
            );
          })}
        </div>
          </section>
        </>
      ) : null}
      {(association || (!advancedExplanations && details)) && (
        <section className="classicReferencePanel contentCard">
          <p className="eyebrow">
            {name.classic
              ? `${name.classic.level === 'C' ? '意象化用' : name.classic.level === 'B' ? '同句用字' : '原文连用'} · ${name.classic.level ?? 'A'}级`
              : '国学出处'}
          </p>
          {name.classic ? (
            <>
              <h2>{name.classic.display}</h2>
              <p className="classicReferenceMeta">
                {name.classic.author ? `作者：${name.classic.author}` : '作者未详'}
              </p>
              <blockquote>{name.classic.text}</blockquote>
              {association && <p className="classicReferenceMeta"><strong>{association.kind}提示</strong> · {association.note}</p>}
              <p>{name.scoreExplanations.classic}</p>
            </>
          ) : (
            <>
              <h2>未发现可核对典籍关联</h2>
              <p>
                当前语料中未发现 A/B 级原文关联或经人工登记的 C 级意象关联，因此不生成篇名、作者或原文。
              </p>
            </>
          )}
        </section>
      )}
      <div className="pageActions">
        <Link className="secondaryButton" to="/names" state={{ returnNameId: name.id }}>
          返回姓名推荐
        </Link>
      </div>
    </div>
  );
}
