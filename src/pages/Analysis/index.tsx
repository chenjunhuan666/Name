import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiveElementCycleDiagram } from '../../components/DaoistOrnaments';
import { ExplanationPanel } from '../../components/ExplanationPanel';
import { PageIntro } from '../../components/PageIntro';
import { PhaseNotice } from '../../components/PhaseNotice';
import { FEATURES } from '../../config/featureFlags';
import { createBaziExplanationBundle } from '../../core/explanation/baziExplanation';
import { explainTenGodOccurrence } from '../../core/bazi/tenGods';
import { FIVE_ELEMENTS } from '../../data/fiveElements';
import { findBaziRule } from '../../data/baziRules';
import { getBranchZodiac, getPillarNaYin } from '../../data/sixtyJiaZi';
import { formatPillar, isLateRatHourPillar } from '../../core/bazi/ganzhi';
import { formatLunarDate } from '../../core/calendar/formatLunarDate';
import { formatSignedMinutes } from '../../core/calendar/trueSolarTime';
import { loadCoreLibrary } from '../Names/recommendationLibraries';
import { prewarmRecommendationWorker } from '../Names/recommendationWorkerClient';
import type { ZiweiChart } from '../../core/ziwei/types';
import { useNaming } from '../../store/useNaming';
import type {
  BirthInfo,
  CalendarResult,
  FiveElement,
  Gender,
  LateRatDayBoundary,
  PillarKey,
} from '../../types';

function getZiweiSummaryKey(birthInfo: BirthInfo, gender: Gender): string {
  return `${birthInfo.lunarDate.year}-${birthInfo.lunarDate.month}-${birthInfo.lunarDate.isLeapMonth}-${birthInfo.lunarDate.day}-${birthInfo.hour}-${birthInfo.minute}-${gender}-${birthInfo.useTrueSolarTime ? `${birthInfo.location ?? ''}-${birthInfo.longitude ?? ''}` : 'cst'}-${birthInfo.lateRatDayBoundary ?? 'midnight'}`;
}

function ZiweiSummaryPanel({
  birthInfo,
  gender,
  calendarResult,
}: {
  birthInfo: BirthInfo;
  gender: Gender;
  calendarResult?: CalendarResult;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; chart?: ZiweiChart; error?: string }>();
  const key = getZiweiSummaryKey(birthInfo, gender);
  const current = loaded?.key === key ? loaded : undefined;

  useEffect(() => {
    if (!isOpen || current) return;
    let cancelled = false;
    void import('../../core/ziwei')
      .then(({ generateZiweiChart }) => {
        if (!cancelled) {
          setLoaded({
            key,
            chart: generateZiweiChart(birthInfo, gender, calendarResult, {
              dayDivide:
                birthInfo.lateRatDayBoundary === '23h' ? 'forward' : 'current',
            }),
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded({ key, error: '紫微斗数排盘加载失败，请稍后重试。' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, current, key, birthInfo, gender, calendarResult]);

  const ming = current?.chart?.palaces[current.chart.mingGongBranch];
  const shen = current?.chart?.palaces[current.chart.shenGongBranch];

  return (
    <details
      className="contentCard ruleEvidencePanel"
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary>
        紫微斗数本命结构
        <span>按需展开 · 只读文化对照</span>
      </summary>
      <div className="ziweiSummaryBody">
        {current?.error ? (
          <p role="alert">{current.error}</p>
        ) : !current?.chart || !ming || !shen ? (
          <p role="status">正在排布紫微十二宫…</p>
        ) : (
          <>
            <dl className="ziweiSummaryGrid">
              <div>
                <dt>排盘农历</dt>
                <dd>{current.chart.chartLunarDateText}</dd>
              </div>
              <div>
                <dt>五行局 / 阴阳</dt>
                <dd>{current.chart.fiveElementsClass} · {current.chart.yinYangGender}</dd>
              </div>
              <div>
                <dt>命宫（{ming.stem}{ming.branch}）</dt>
                <dd>
                  {ming.isEmpty
                    ? `空宫（参看对宫：${ming.borrowedStars?.join('、') ?? '无'}）`
                    : ming.majorStars.map((s) => s.name).join('、')}
                </dd>
              </div>
              <div>
                <dt>身宫 / 来因宫</dt>
                <dd>
                  {shen.name}（{shen.stem}{shen.branch}） / {current.chart.laiYinGongName}（
                  {current.chart.palaces[current.chart.laiYinGongBranch].stem}
                  {current.chart.palaces[current.chart.laiYinGongBranch].branch}）
                </dd>
              </div>
              <div>
                <dt>生年四化</dt>
                <dd>
                  {current.chart.siHua.map((item) => `${item.starName}化${item.siHua}`).join(' · ')}
                </dd>
              </div>
              <div>
                <dt>星曜格局</dt>
                <dd>
                  {current.chart.patterns.length
                    ? current.chart.patterns.map((p) => p.name).join('、')
                    : '未命中典型命名格局'}
                </dd>
              </div>
            </dl>
            {current.chart.calendarNotices.map((notice) => (
              <p className="libraryMessage" key={notice} role="status">
                {notice}
              </p>
            ))}
            <p className="modelDisclaimer">
              紫微斗数基于同一出生信息在浏览器本地排盘，仅作传统文化结构参考，不参与八字旺衰与姓名推荐打分。
            </p>
            <div>
              <Link className="textLink" to="/ziwei">
                查看完整紫微十二宫方盘与三方四正 →
              </Link>
            </div>
          </>
        )}
      </div>
    </details>
  );
}

const pillars: { key: PillarKey; label: string }[] = [
  { key: 'year', label: '年柱' },
  { key: 'month', label: '月柱' },
  { key: 'day', label: '日柱' },
  { key: 'hour', label: '时柱' },
];
const hiddenRoleLabels = {
  main: '主气',
  middle: '中气',
  residual: '余气',
} as const;

export function AnalysisPage() {
  const { state, dispatch, loadingRecords } = useNaming();
  const navigate = useNavigate();
  const [selectedElement, setSelectedElement] = useState<FiveElement | null>(null);
  const { analysis, bazi, birthInfo, calendarResult } = state;
  if (!analysis && loadingRecords) return <p className="pageWidth innerPage" role="status">正在读取本地排盘记录…</p>;

  const prewarmNamesRoute = () => {
    void import('../Names');
    void loadCoreLibrary().catch(() => {});
    prewarmRecommendationWorker();
  };
  const filterNamesByElement = (element: FiveElement) => {
    dispatch({ type: 'UPDATE_NAME_FILTERS', payload: { element } });
    navigate('/names');
  };
  const switchLateRatBoundary = async (nextBoundary: LateRatDayBoundary) => {
    if (!birthInfo || (birthInfo.lateRatDayBoundary ?? 'midnight') === nextBoundary) {
      return;
    }
    const nextBirthInfo: BirthInfo = {
      ...birthInfo,
      lateRatDayBoundary: nextBoundary,
    };
    const [{ calculateCalendarResult }, { analyzeBazi }] = await Promise.all([
      import('../../core/calendar/calendarEngine'),
      import('../../core/bazi/strengthAnalysis'),
    ]);
    const nextCalendar = calculateCalendarResult(nextBirthInfo);
    const nextAnalysis = analyzeBazi(nextCalendar.bazi);
    dispatch({ type: 'SET_BIRTH_INFO', payload: nextBirthInfo });
    dispatch({ type: 'SET_CALENDAR_RESULT', payload: nextCalendar });
    dispatch({ type: 'SET_BAZI', payload: nextCalendar.bazi });
    dispatch({ type: 'SET_ANALYSIS', payload: nextAnalysis });
  };
  const strengthBreakdown = analysis?.strengthBreakdown;
  const namingTendencies = analysis?.namingTendencies ?? [];
  const manualLateRatNotice =
    !calendarResult && bazi && isLateRatHourPillar(bazi.day, bazi.hour)
      ? `检测到当前四柱为「晚子时（早晚子时）」排法：日柱为${formatPillar(bazi.day)}，时柱按次日子时起为${formatPillar(bazi.hour)}。`
      : undefined;
  const advancedExplanations =
    FEATURES.advancedExplanation && analysis
      ? (analysis.explanations ?? createBaziExplanationBundle(analysis))
      : undefined;
  const maximumElementCount = analysis
    ? Math.max(
        ...Object.values(analysis.surfaceElements),
        ...Object.values(analysis.hiddenElements),
        1,
      )
    : 1;

  const getBarWidth = (count: number) =>
    `${Math.round((count / maximumElementCount) * 100)}%`;

  return (
    <div className="pageWidth innerPage">
      <PageIntro
        eyebrow="八字分析"
        title="看见结构，而非只看缺失"
        description="四柱、日主、月令、表层五行与藏干五行将在这里形成一份可核对的结构化分析。"
        aside={
          <span className="phaseTag">
            {calendarResult
              ? '自动排盘'
              : analysis?.strength
                ? '手动四柱分析'
              : analysis
                ? '基础分析'
              : bazi
                ? '四柱确认'
                : '等待四柱录入'}
          </span>
        }
      />

      {calendarResult ? (
        <section className="contentCard calendarEvidenceCard">
          <div className="cardTitleRow">
            <div>
              <p className="eyebrow">自动排盘依据</p>
              <h2>从农历输入到四柱结果</h2>
            </div>
            <span className="calculationBadge">
              {calendarResult.trueSolarTime ? '地方真太阳时' : '中国标准时间'}
            </span>
          </div>
          <dl className="calendarEvidenceGrid">
            <div>
              <dt>农历输入</dt>
              <dd>{formatLunarDate(calendarResult.lunarDate)}</dd>
            </div>
            <div>
              <dt>{calendarResult.trueSolarTime ? '校准后真太阳时' : '转换公历'}</dt>
              <dd>{calendarResult.solarDateText}</dd>
            </div>
            <div>
              <dt>节气区间</dt>
              <dd>
                {calendarResult.solarTerm && calendarResult.nextSolarTerm
                  ? `${calendarResult.solarTerm.name} ${calendarResult.solarTerm.occurredAt} → ${calendarResult.nextSolarTerm.name} ${calendarResult.nextSolarTerm.occurredAt}`
                  : '未取得节气区间'}
              </dd>
            </div>
            <div>
              <dt>出生时辰</dt>
              <dd>
                {calendarResult.isLateRatHour
                  ? '晚子时（23:00–23:59）'
                  : calendarResult.hourLabel}
              </dd>
            </div>
            <div>
              <dt>出生地点</dt>
              <dd>{birthInfo?.location ?? '未填写'}</dd>
            </div>
            <div>
              <dt>真太阳时</dt>
              <dd>
                {calendarResult.trueSolarTime
                  ? `已启用 · 东经 ${calendarResult.trueSolarTime.longitude.toFixed(2)}°（合计 ${formatSignedMinutes(calendarResult.trueSolarTime.totalCorrectionMinutes)} 分，原北京时间 ${calendarResult.trueSolarTime.clockTimeText}）`
                  : '关闭，地点不参与计算'}
              </dd>
            </div>
          </dl>
          {calendarResult.dstWarning ? (
            <p className="libraryMessage libraryMessageWarning" role="status">
              {calendarResult.dstWarning}
            </p>
          ) : null}
          {calendarResult.isLateRatHour && calendarResult.lateRatNotice ? (
            <div className="lateRatBanner" role="status">
              <p>{calendarResult.lateRatNotice}</p>
              {birthInfo ? (
                <div className="lateRatActions" role="group" aria-label="切换晚子时换日口径">
                  <button
                    aria-pressed={(birthInfo.lateRatDayBoundary ?? 'midnight') === 'midnight'}
                    className={
                      (birthInfo.lateRatDayBoundary ?? 'midnight') === 'midnight'
                        ? 'quietButton isActive'
                        : 'quietButton'
                    }
                    onClick={() => { void switchLateRatBoundary('midnight'); }}
                    type="button"
                  >
                    00:00 午夜换日（传统早晚子时）
                  </button>
                  <button
                    aria-pressed={birthInfo.lateRatDayBoundary === '23h'}
                    className={
                      birthInfo.lateRatDayBoundary === '23h'
                        ? 'quietButton isActive'
                        : 'quietButton'
                    }
                    onClick={() => { void switchLateRatBoundary('23h'); }}
                    type="button"
                  >
                    23:00 子初换日（大陆主流口径）
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          <ul className="calculationNotes">
            {calendarResult.calculationNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="contentCard pillarsCard">
        <div className="cardTitleRow">
          <div>
            <p className="eyebrow">四柱排盘</p>
            <h2>您的四柱八字</h2>
          </div>
          <Link
            className="quietButton"
            onClick={() => dispatch({ type: 'SET_INPUT_MODE', payload: 'bazi' })}
            to="/"
          >
            手动修改八字
          </Link>
        </div>
        <div className="pillarGrid">
          {pillars.map(({ key, label }) => {
            const pillar = bazi?.[key];
            const detail = analysis?.pillars[key];
            const isDayPillar = key === 'day';
            const stemMatches = Boolean(selectedElement && detail?.stemElement === selectedElement);
            const branchMatches = Boolean(selectedElement && detail?.branchElement === selectedElement);
            const stemTenGod = isDayPillar
              ? '日主'
              : analysis?.tenGods?.find(
                  (item) => item.pillar === key && item.location === 'stem',
                )?.tenGod;
            const hiddenTenGods = analysis?.tenGods?.filter(
              (item) => item.pillar === key && item.location === 'hidden-stem',
            );

            return (
              <div
                className={
                  isDayPillar
                    ? 'pillar pillar--dayMaster'
                    : stemMatches || branchMatches
                      ? 'pillar pillar--elementMatch'
                      : 'pillar'
                }
                key={key}
              >
                {isDayPillar && detail ? (
                  <em className="pillarDayTag">元神</em>
                ) : null}
                <span>{label}</span>
                {detail && stemTenGod ? (
                  <span
                    className={
                      isDayPillar
                        ? 'pillarTenGod pillarTenGod--dayMaster'
                        : 'pillarTenGod'
                    }
                  >
                    {stemTenGod}
                  </span>
                ) : null}
                <strong
                  className={isDayPillar && detail ? 'pillarStem--dayMaster' : undefined}
                  data-element={detail?.stemElement}
                  data-highlight={stemMatches ? 'true' : undefined}
                >
                  {pillar?.stem ?? '—'}
                </strong>
                <strong
                  data-element={detail?.branchElement}
                  data-highlight={branchMatches ? 'true' : undefined}
                >
                  {pillar?.branch ?? '—'}
                </strong>
                <small>
                  {pillar
                    ? `${formatPillar(pillar)} · ${getPillarNaYin(pillar)}`
                    : '等待录入'}
                </small>
                {detail ? (
                  <div className="pillarMeta">
                    <span>
                      天干：{detail.stemElement} · {detail.stemYinYang}
                      {stemTenGod && !isDayPillar ? ` · ${stemTenGod}` : ''}
                    </span>
                    <span>
                      地支：{detail.branchElement} · {detail.branchYinYang}
                    </span>
                    <span>
                      藏干：
                      {detail.hiddenStems
                        .map(({ stem, element, role }) => {
                          const tg = hiddenTenGods?.find(
                            (item) =>
                              item.stem === stem && item.hiddenRole === role,
                          )?.tenGod;
                          const roleShort =
                            role === 'main' ? '主' : role === 'middle' ? '中' : '余';
                          return tg
                            ? `${stem}${element}·${tg}(${roleShort})`
                            : `${stem}${element}(${roleShort})`;
                        })
                        .join(' ')}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        {manualLateRatNotice ? (
          <p className="libraryMessage" role="status">
            {manualLateRatNotice}
          </p>
        ) : null}
      </section>

      {bazi ? (
        <section className="baziConfirmation">
          <div>
            <p className="eyebrow">八字确认</p>
            <h2>
              {state.surname}宝宝的
              {calendarResult ? '自动排盘结果待确认' : '四柱已生成'}
            </h2>
            <p>
              请先核对四柱。不同流派在节气交接、子初换日或真太阳时上可能存在差异，后续可随时返回手动修正。
            </p>
          </div>
          {analysis?.strength ? (
            <Link
              className="primaryButton primaryButton--link confirmationButton"
              onFocus={prewarmNamesRoute}
              onPointerEnter={prewarmNamesRoute}
              to="/names"
            >
              确认无误，进入起名
            </Link>
          ) : (
            <button
              className="primaryButton confirmationButton"
              disabled
              type="button"
            >
              等待五行分析
            </button>
          )}
        </section>
      ) : null}

      <div className="analysisGrid">
        <section className="contentCard">
          <p className="eyebrow">基础信息</p>
          <h2>日主与月令</h2>
          <dl className="definitionList">
            <div>
              <dt>日主</dt>
              <dd>
                {analysis
                  ? `${analysis.dayMaster.stem}${analysis.dayMaster.element}（${analysis.dayMaster.yinYang}）`
                  : '待分析'}
              </dd>
            </div>
            <div>
              <dt>月令</dt>
              <dd>
                {analysis
                  ? `${analysis.monthCommand}（${analysis.pillars.month.branchElement}）`
                  : '待分析'}
              </dd>
            </div>
            <div>
              <dt>日主旺衰</dt>
              <dd className={analysis?.strength ? 'isReady' : undefined}>
                {analysis?.strength && strengthBreakdown
                  ? `${analysis.strength}（生扶 ${strengthBreakdown.supportScore} / 克泄耗 ${strengthBreakdown.weakenScore}）`
                  : analysis
                    ? '待判断'
                    : '待分析'}
              </dd>
            </div>
            <div>
              <dt>年命纳音 / 生肖</dt>
              <dd>
                {bazi
                  ? `${getPillarNaYin(bazi.year)} · 属${getBranchZodiac(bazi.year.branch)}（按立春换年；起名以日主五行为本）`
                  : '待分析'}
              </dd>
            </div>
            <div>
              <dt>寒暖调候</dt>
              <dd className={analysis?.tiaohou ? 'isReady' : undefined}>
                {analysis?.tiaohou
                  ? analysis.tiaohou.suppressedByStructure
                    ? `${analysis.tiaohou.climate} · 节候宜${analysis.tiaohou.favoredElements.join('、')}（受格局/扶抑所限，起名不强行拉高）`
                    : `${analysis.tiaohou.climate}${analysis.tiaohou.favoredElements.length ? ` · 宜兼顾 ${analysis.tiaohou.favoredElements.join('、')}` : ' · 寒暖适中'}`
                  : '待分析'}
              </dd>
            </div>
          </dl>
          {analysis?.strengthReason ? (
            <p className="strengthReason">{analysis.strengthReason}</p>
          ) : null}
          {analysis?.tiaohou ? (
            <p className="strengthReason">{analysis.tiaohou.reason}</p>
          ) : null}
        </section>

        <section className="contentCard">
          <p className="eyebrow">五行分布</p>
          <h2>表层与藏干</h2>
          <div className="elementLegend" aria-label="五行统计图例">
            <span>表层：四柱天干与地支</span>
            <span>藏干：四个地支所含天干</span>
          </div>
          <div className="elementsVisualLayout">
            <FiveElementCycleDiagram
              dayMasterElement={analysis?.dayMaster.element}
              hiddenElements={analysis?.hiddenElements}
              onFilterNames={filterNamesByElement}
              onSelectElement={setSelectedElement}
              selectedElement={selectedElement}
              surfaceElements={analysis?.surfaceElements}
            />
            <div className="elementBars">
              {FIVE_ELEMENTS.map((element) => {
                const surfaceCount = analysis?.surfaceElements[element] ?? 0;
                const hiddenCount = analysis?.hiddenElements[element] ?? 0;
                const isSelected = selectedElement === element;

                return (
                  <div
                    className={isSelected ? 'elementBar isSelected' : 'elementBar'}
                    data-element={element}
                    key={element}
                    onClick={() => setSelectedElement(isSelected ? null : element)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedElement(isSelected ? null : element);
                      }
                    }}
                  >
                    <strong>{element}</strong>
                    <div className="elementTracks">
                      <span>
                        <small>表层</small>
                        <i aria-hidden="true">
                          <b style={{ width: getBarWidth(surfaceCount) }} />
                        </i>
                        <em>{analysis ? surfaceCount : '—'}</em>
                      </span>
                      <span>
                        <small>藏干</small>
                        <i aria-hidden="true">
                          <b style={{ width: getBarWidth(hiddenCount) }} />
                        </i>
                        <em>{analysis ? hiddenCount : '—'}</em>
                      </span>
                      {analysis && surfaceCount === 0 && hiddenCount > 0 ? (
                        <span className="hiddenPresentNote">表层未见 · 藏干实有</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <p className="elementFootnote">
            图表展示五行出现的次数。判断旺衰时还会考虑月令、季节、通根、透干、生扶与克泄耗。
          </p>
        </section>
      </div>

      {analysis?.specialPattern ? (
        <section className="contentCard specialPatternBanner" role="status">
          <p className="eyebrow">特殊格局研判提示</p>
          <h2>{analysis.specialPattern.name}</h2>
          <p className="specialPatternSummary">{analysis.specialPattern.summary}</p>
          <p className="specialPatternDetail">{analysis.specialPattern.detail}</p>
        </section>
      ) : null}

      {analysis?.strength && strengthBreakdown ? (
        <section className="contentCard tendencyCard">
          <div className="cardTitleRow">
            <div>
              <p className="eyebrow">起名五行倾向</p>
              <h2>按扶抑、调候与气势综合排序</h2>
            </div>
            <span className="strengthBadge">
              日主{analysis.strength}
              {analysis.specialPattern ? ` · ${analysis.specialPattern.name}` : ''}
            </span>
          </div>
          <div className="tendencyList">
            {namingTendencies.map(
              ({ element, level, reason, relation, evidenceScore }) => (
                <article className="tendencyItem" key={element}>
                  <div className="tendencyHeading">
                    <strong data-element={element}>{element}</strong>
                    <span
                      aria-label={`${element}元素推荐 ${level} 星（满分 5 星）`}
                      className="tendencyStars"
                    >
                      <b aria-hidden="true">{'★'.repeat(level)}</b>
                      <i aria-hidden="true">{'★'.repeat(5 - level)}</i>
                    </span>
                    <em>{level} / 5</em>
                  </div>
                  <div className="tendencyMeta">
                    <span>{relation}</span>
                    <span>局中强度 {evidenceScore ?? 0}</span>
                  </div>
                  <p>{reason}</p>
                  <button
                    className="quietButton tendencyFilterBtn"
                    onClick={() => filterNamesByElement(element)}
                    type="button"
                  >
                    按{element}行选名 →
                  </button>
                </article>
              ),
            )}
          </div>
          <p className="modelDisclaimer">
            五行倾向综合四柱结构与寒暖调候生成，供选字权重参考；表层未出现的五行并不代表名字中必须硬补。
          </p>
        </section>
      ) : null}

      {advancedExplanations ? (
        <ExplanationPanel
          bundle={advancedExplanations}
          description="普通解释聚焦起名方向，专业解释展开日主、月令、藏干、旺衰、调候、十神、干支关系及典籍规则出处。"
          title="从八字结构到起名方向"
        />
      ) : null}

      {!advancedExplanations && FEATURES.tenGods && analysis?.tenGods?.length ? (
        <details className="contentCard ruleEvidencePanel">
          <summary>
            十神结构
            <span>{analysis.tenGods.length} 项传统关系 · 只读解释</span>
          </summary>
          <div className="ruleEvidenceList">
            {analysis.tenGods.map((occurrence, index) => (
              <article
                key={`${occurrence.pillar}-${occurrence.location}-${occurrence.hiddenRole ?? 'stem'}-${occurrence.stem}-${index}`}
              >
                <header>
                  <strong>
                    {occurrence.tenGod} · {occurrence.stem}
                  </strong>
                  <span>
                    {pillars.find(({ key }) => key === occurrence.pillar)?.label}
                    {occurrence.location === 'stem'
                      ? '天干'
                      : `地支${hiddenRoleLabels[occurrence.hiddenRole ?? 'main']}`}
                  </span>
                </header>
                <p>{explainTenGodOccurrence(occurrence)}</p>
                <ul>
                  {occurrence.ruleIds.map((ruleId) => (
                    <li key={ruleId}>
                      <code>{ruleId}</code>
                      <span>{findBaziRule(ruleId)?.name ?? '规则说明待补充'}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <p className="modelDisclaimer">
            十神只用于解释命局结构，不改变旺衰、起名五行倾向、候选排序或姓名分数。
          </p>
        </details>
      ) : null}

      {!advancedExplanations && strengthBreakdown?.evidence.length ? (
        <details className="ruleEvidencePanel contentCard">
          <summary>
            规则依据与来源
            <span>{strengthBreakdown.evidence.length} 条结构证据 + 基础调候</span>
          </summary>
          <div className="ruleEvidenceList">
            {analysis?.tiaohou ? (
              <article>
                <header>
                  <strong>{analysis.tiaohou.reason}</strong>
                  <span>起名倾向修正 · {analysis.tiaohou.adjustment} 档</span>
                </header>
                <ul>
                  {analysis.tiaohou.ruleIds.map((ruleId) => {
                    const rule = findBaziRule(ruleId);
                    return (
                      <li key={ruleId}>
                        <code>{ruleId}</code>
                        <span>{rule?.name ?? '规则说明待补充'}</span>
                        {rule?.references[0] ? (
                          <small>{rule.references[0].work}</small>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ) : null}
            {strengthBreakdown.evidence.map((evidence, index) => (
              <article key={`${evidence.type}-${evidence.element}-${index}`}>
                <header>
                  <strong>{evidence.reason}</strong>
                  <span>
                    {evidence.effect === 'support'
                      ? '支持'
                      : evidence.effect === 'weaken'
                        ? '制约'
                        : '中性'}{' '}
                    · {evidence.level} / 5
                  </span>
                </header>
                <ul>
                  {evidence.ruleIds.map((ruleId) => {
                    const rule = findBaziRule(ruleId);
                    return (
                      <li key={ruleId}>
                        <code>{ruleId}</code>
                        <span>{rule?.name ?? '规则说明待补充'}</span>
                        {rule?.references[0] ? (
                          <small>
                            {rule.references[0].work}
                            {rule.references[0].chapter
                              ? ` · ${rule.references[0].chapter}`
                              : ''}
                          </small>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </article>
            ))}
          </div>
        </details>
      ) : null}

      {birthInfo ? (
        <ZiweiSummaryPanel
          key={getZiweiSummaryKey(birthInfo, state.gender)}
          birthInfo={birthInfo}
          calendarResult={calendarResult}
          gender={state.gender}
        />
      ) : null}

      {!bazi && (
        <PhaseNotice
          eyebrow="录入提示"
          title="请先填写出生信息"
          description="返回起名首页后，可以填写出生时间自动排盘，也可以直接录入已知的四柱。"
        />
      )}

      <div className="pageActions">
        <Link
          className="secondaryButton"
          onClick={() => dispatch({ type: 'SET_INPUT_MODE', payload: 'bazi' })}
          to="/"
        >
          {bazi ? '修改四柱' : '录入四柱'}
        </Link>
        {birthInfo ? (
          <Link className="secondaryButton" to="/ziwei">
            查看紫微十二宫
          </Link>
        ) : null}
        <Link
          className="primaryButton primaryButton--link"
          onFocus={prewarmNamesRoute}
          onPointerEnter={prewarmNamesRoute}
          to="/names"
        >
          进入汉字筛选
        </Link>
      </div>
    </div>
  );
}
