import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageIntro } from '../../components/PageIntro';
import { PhaseNotice } from '../../components/PhaseNotice';
import { formatPillar } from '../../core/bazi/ganzhi';
import {
  DEFAULT_ZIWEI_OPTIONS,
  MAJOR_STAR_PROFILES,
  PALACE_GRID_POSITIONS,
  generateZiweiChart,
  getSanFangSiZhengBranches,
  getZiweiYearlyHoroscope,
} from '../../core/ziwei';
import type {
  ZiweiPalace,
  ZiweiSchoolOptions,
  ZiweiSiHua,
  ZiweiStar,
} from '../../core/ziwei';
import { useNaming } from '../../store/useNaming';
import './ziwei.css';

type ZiweiScope = 'natal' | 'decadal' | 'yearly';

function renderStar(
  star: ZiweiStar,
  scopeSiHua?: ZiweiSiHua,
  scopePrefix?: string,
) {
  return (
    <span className={`ziweiStar ziweiStar--${star.category}`} key={`${star.category}-${star.name}`}>
      <span>{star.name}</span>
      {star.brightness ? <em className="ziweiStar__bright">{star.brightness}</em> : null}
      {star.siHua ? (
        <span className={`ziweiSihuaBadge ziweiSihuaBadge--${star.siHua}`} title={`生年化${star.siHua}`}>
          {star.siHua}
        </span>
      ) : null}
      {scopeSiHua && scopePrefix ? (
        <span
          className={`ziweiSihuaBadge ziweiSihuaBadge--${scopeSiHua} ziweiSihuaBadge--scope`}
          title={`${scopePrefix === '大' ? '大限' : '流年'}化${scopeSiHua}`}
        >
          {scopePrefix}{scopeSiHua}
        </span>
      ) : null}
    </span>
  );
}

function formatStarNames(stars: readonly ZiweiStar[]): string {
  if (!stars.length) return '无';
  return stars
    .map((star) => `${star.name}${star.brightness ? `(${star.brightness})` : ''}${star.siHua ? `[化${star.siHua}]` : ''}`)
    .join('、');
}

function isDefaultSchoolOptions(options: ZiweiSchoolOptions): boolean {
  return (
    options.yearDivide === DEFAULT_ZIWEI_OPTIONS.yearDivide &&
    options.dayDivide === DEFAULT_ZIWEI_OPTIONS.dayDivide &&
    options.leapMonthMode === DEFAULT_ZIWEI_OPTIONS.leapMonthMode &&
    options.sihuaSchool === DEFAULT_ZIWEI_OPTIONS.sihuaSchool
  );
}

export function ZiweiPage() {
  const { state, dispatch, loadingRecords } = useNaming();
  const { birthInfo, calendarResult, gender, surname } = state;

  const [schoolOptions, setSchoolOptions] = useState<ZiweiSchoolOptions>(() => ({
    ...DEFAULT_ZIWEI_OPTIONS,
    ...(birthInfo?.lateRatDayBoundary
      ? {
          dayDivide:
            birthInfo.lateRatDayBoundary === '23h' ? 'forward' : 'current',
        }
      : {}),
  }));
  const [scope, setScope] = useState<ZiweiScope>('natal');
  const [exportMessage, setExportMessage] = useState('');

  const chart = useMemo(() => {
    if (!birthInfo) return undefined;
    try {
      return generateZiweiChart(birthInfo, gender, calendarResult, schoolOptions);
    } catch {
      return undefined;
    }
  }, [birthInfo, gender, calendarResult, schoolOptions]);

  const chartKey = chart
    ? `${chart.solarDateText}-${chart.gender}-${chart.mingGongBranch}-${chart.chartLunarDateText}-${chart.options.yearDivide}-${chart.options.dayDivide}-${chart.options.leapMonthMode}-${chart.options.sihuaSchool}`
    : undefined;

  const [selectedBranchState, setSelectedBranchState] = useState<{
    source: string | undefined;
    branch: number;
  }>({ source: undefined, branch: 0 });
  const selectedBranch =
    chart && selectedBranchState.source === chartKey
      ? selectedBranchState.branch
      : (chart?.mingGongBranch ?? 0);

  const defaultTargetYear = chart
    ? Math.max(chart.chartLunarYear, Math.min(new Date().getFullYear(), chart.chartLunarYear + 99))
    : new Date().getFullYear();

  const [decadalSelection, setDecadalSelection] = useState<{
    source: string | undefined;
    index: number;
  }>({ source: undefined, index: 0 });
  const activeDecadalIndex =
    chart && decadalSelection.source === chartKey
      ? Math.min(decadalSelection.index, Math.max(0, chart.decadals.length - 1))
      : 0;

  const [yearlySelection, setYearlySelection] = useState<{
    source: string | undefined;
    year: number;
  }>({ source: undefined, year: defaultTargetYear });
  const activeTargetYear =
    chart && yearlySelection.source === chartKey
      ? yearlySelection.year
      : defaultTargetYear;

  const activeDecadal = chart?.decadals[activeDecadalIndex];
  const activeYearly = useMemo(
    () => (chart ? getZiweiYearlyHoroscope(chart, activeTargetYear) : undefined),
    [chart, activeTargetYear],
  );

  if (!birthInfo && loadingRecords) {
    return (
      <p className="pageWidth innerPage" role="status">
        正在读取本地排盘记录…
      </p>
    );
  }

  if (!birthInfo || !chart) {
    return (
      <div className="pageWidth innerPage ziweiPage">
        <PageIntro
          eyebrow="紫微斗数 · 观星"
          title="请先通过出生信息排盘"
          description="紫微斗数十二宫安星需要明确的出生年月日、时辰与性别；仅录入手动四柱时无法唯一反推紫微命盘。"
          aside={<span className="phaseTag">需出生信息</span>}
        />
        <PhaseNotice
          eyebrow="本地排盘"
          title="复用同一份生辰，双盘对照"
          description="返回首页使用「通过出生信息」（支持公历 / 农历互转）完成自动排盘后，即可同步查看八字结构分析与紫微十二宫方盘；所有计算仅在浏览器本地完成。"
        />
        <div className="pageActions">
          <Link
            className="primaryButton primaryButton--link"
            onClick={() => dispatch({ type: 'SET_INPUT_MODE', payload: 'birth' })}
            to="/"
          >
            前往录入出生信息
          </Link>
          <Link className="secondaryButton" to="/analysis">
            返回八字分析
          </Link>
        </div>
      </div>
    );
  }

  const sf = getSanFangSiZhengBranches(selectedBranch);
  const selectedPalace: ZiweiPalace = chart.palaces[selectedBranch] ?? chart.palaces[chart.mingGongBranch];
  const oppositePalace = chart.palaces[sf.opposite];
  const trinePalaceA = chart.palaces[sf.trineA];
  const trinePalaceB = chart.palaces[sf.trineB];
  const laiYinPalace = chart.palaces[chart.laiYinGongBranch];
  const displayMajors = selectedPalace.isEmpty
    ? (selectedPalace.borrowedStars ?? [])
    : selectedPalace.majorStars.map((star) => star.name);
  const fourPillarsText = Object.values(chart.calendarResult.bazi).map(formatPillar).join(' · ');

  const scopeSiHuaMap = new Map<string, ZiweiSiHua>();
  const scopeEntries =
    scope === 'decadal'
      ? activeDecadal?.siHua
      : scope === 'yearly'
        ? activeYearly?.siHua
        : undefined;
  if (scopeEntries) {
    for (const entry of scopeEntries) {
      scopeSiHuaMap.set(entry.starName, entry.siHua);
    }
  }
  const scopePrefix = scope === 'decadal' ? '大' : scope === 'yearly' ? '流' : '';
  const scopePalaceNames =
    scope === 'decadal'
      ? activeDecadal?.palaceNamesByBranch
      : scope === 'yearly'
        ? activeYearly?.palaceNamesByBranch
        : undefined;
  const scopeMingBranch =
    scope === 'decadal'
      ? activeDecadal?.branchIndex
      : scope === 'yearly'
        ? activeYearly?.branchIndex
        : undefined;

  const yearMin = chart.chartLunarYear;
  const yearMax = chart.chartLunarYear + 100;

  const handleExportPng = async () => {
    try {
      const { downloadZiweiChartPng } = await import('../../core/ziwei/exportChartImage');
      const currentTheme =
        document.documentElement.getAttribute('data-theme') === 'yang' ? 'yang' : 'yin';
      downloadZiweiChartPng({
        chart,
        surname,
        scope,
        activeDecadal,
        activeYearly,
        theme: currentTheme,
      });
      setExportMessage('已导出高清 PNG 星盘图片，可保存或发送给家人对照。');
    } catch {
      setExportMessage('导出星盘图片失败，请尝试使用「打印星盘」保存为 PDF。');
    }
  };

  return (
    <div className="pageWidth innerPage ziweiPage">
      <PageIntro
        eyebrow="紫微斗数 · 本命与运限十二宫"
        title={surname ? `${surname}氏宝宝紫微星盘` : '紫微斗数十二宫结构'}
        description="基于 iztro 与明代公有领域古籍条文在浏览器本地排盘。支持点击任意宫位联动高亮三方四正、切换大限/流年叠加与流派口径，并支持高清图片导出；结果仅作传统文化结构参考，不代表命运判断，也不参与姓名综合分计算。"
        aside={<span className="phaseTag">{chart.fiveElementsClass} · {chart.yinYangGender}</span>}
      />

      {chart.calendarResult.dstWarning ? (
        <p className="libraryMessage libraryMessageWarning" role="status">
          {chart.calendarResult.dstWarning}
        </p>
      ) : null}

      {chart.calendarNotices.map((notice) => (
        <p className="libraryMessage" key={notice} role="status">
          {notice}
        </p>
      ))}

      <section className="contentCard ziweiControlsCard" aria-label="运限视图、流派口径与导出">
        <div className="ziweiControlsTop">
          <div className="ziweiScopeGroup" role="group" aria-label="运限叠加模式">
            <button
              aria-pressed={scope === 'natal'}
              className={`ziweiScopeBtn ${scope === 'natal' ? 'isActive' : ''}`}
              onClick={() => setScope('natal')}
              type="button"
            >
              本命盘
            </button>
            <button
              aria-pressed={scope === 'decadal'}
              className={`ziweiScopeBtn ${scope === 'decadal' ? 'isActive' : ''}`}
              onClick={() => setScope('decadal')}
              type="button"
            >
              大限叠加
            </button>
            <button
              aria-pressed={scope === 'yearly'}
              className={`ziweiScopeBtn ${scope === 'yearly' ? 'isActive' : ''}`}
              onClick={() => setScope('yearly')}
              type="button"
            >
              流年叠加
            </button>
          </div>

          <div className="ziweiExportActions">
            <button className="secondaryButton" onClick={() => { void handleExportPng(); }} type="button">
              导出高清星盘（PNG）
            </button>
            <button className="quietButton" onClick={() => window.print()} type="button">
              打印星盘
            </button>
          </div>
        </div>

        {scope === 'decadal' ? (
          <div className="ziweiHoroscopeBar" aria-label="选择大限区间">
            <span className="ziweiHoroscopeBar__label">选择大限（点击即叠加该步大限宫位与四化）：</span>
            <div className="ziweiDecadalPills">
              {chart.decadals.map((item) => (
                <button
                  aria-pressed={item.index === activeDecadalIndex}
                  className={`ziweiDecadalPill ${item.index === activeDecadalIndex ? 'isActive' : ''}`}
                  key={`${item.index}-${item.branch}`}
                  onClick={() => {
                    setDecadalSelection({ source: chartKey, index: item.index });
                    setSelectedBranchState({ source: chartKey, branch: item.branchIndex });
                  }}
                  type="button"
                >
                  <strong>{item.ageRange[0]}–{item.ageRange[1]}岁</strong>
                  <span>{item.stem}{item.branch} · {item.palaceName.replace(/宫$/, '')}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {scope === 'yearly' && activeYearly ? (
          <div className="ziweiHoroscopeBar" aria-label="选择流年年份">
            <div className="ziweiYearlyControls">
              <button
                className="quietButton"
                disabled={activeTargetYear <= yearMin}
                onClick={() =>
                  setYearlySelection({
                    source: chartKey,
                    year: Math.max(yearMin, activeTargetYear - 1),
                  })
                }
                type="button"
              >
                ← 上一年
              </button>
              <label className="ziweiYearSelect">
                <span>流年年份</span>
                <select
                  aria-label="选择流年公历年份"
                  onChange={(event) => {
                    const nextYear = Number(event.target.value);
                    setYearlySelection({ source: chartKey, year: nextYear });
                    const nextYearly = getZiweiYearlyHoroscope(chart, nextYear);
                    setSelectedBranchState({ source: chartKey, branch: nextYearly.branchIndex });
                  }}
                  value={activeTargetYear}
                >
                  {Array.from({ length: yearMax - yearMin + 1 }, (_, i) => yearMin + i).map((yr) => (
                    <option key={yr} value={yr}>
                      {yr} 年（虚岁 {yr - chart.chartLunarYear + 1} 岁）
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="quietButton"
                disabled={activeTargetYear >= yearMax}
                onClick={() =>
                  setYearlySelection({
                    source: chartKey,
                    year: Math.min(yearMax, activeTargetYear + 1),
                  })
                }
                type="button"
              >
                下一年 →
              </button>
              <button
                className="quietButton"
                onClick={() => {
                  setYearlySelection({ source: chartKey, year: defaultTargetYear });
                  const nextYearly = getZiweiYearlyHoroscope(chart, defaultTargetYear);
                  setSelectedBranchState({ source: chartKey, branch: nextYearly.branchIndex });
                }}
                type="button"
              >
                回到今年
              </button>
            </div>
            <p className="ziweiHoroscopeSummary">
              流年 <strong>{activeYearly.year} 年（{activeYearly.stem}{activeYearly.branch}）</strong> · 虚岁 {activeYearly.nominalAge} 岁 · 流年命宫落 <strong>{activeYearly.branch}宫（本命{chart.palaces[activeYearly.branchIndex].name}）</strong>
              {activeYearly.decadalIndex !== undefined
                ? ` · 处于第 ${activeYearly.decadalIndex + 1} 大限（${chart.decadals[activeYearly.decadalIndex].ageRange[0]}–${chart.decadals[activeYearly.decadalIndex].ageRange[1]} 岁）`
                : ' · 处于起运前童限阶段'}
            </p>
          </div>
        ) : null}

        <details className="ziweiSchoolPanel">
          <summary>
            流派与历法口径设置
            <span>
              {isDefaultSchoolOptions(schoolOptions)
                ? '当前：《全书》通行默认口径'
                : '当前：已自定义流派口径'}
            </span>
          </summary>
          <div className="ziweiSchoolGrid">
            <label className="formField">
              <span>四化与安星流派</span>
              <select
                aria-label="四化与安星流派"
                onChange={(event) =>
                  setSchoolOptions((prev) => ({
                    ...prev,
                    sihuaSchool: event.target.value as ZiweiSchoolOptions['sihuaSchool'],
                  }))
                }
                value={schoolOptions.sihuaSchool}
              >
                <option value="quanshu">《全书》通行（庚阳武阴同 / 壬梁紫左武）</option>
                <option value="zhongzhou">中州派（庚阳武府同 / 壬梁紫府武）</option>
              </select>
            </label>
            <label className="formField">
              <span>换年分界</span>
              <select
                aria-label="换年分界"
                onChange={(event) =>
                  setSchoolOptions((prev) => ({
                    ...prev,
                    yearDivide: event.target.value as ZiweiSchoolOptions['yearDivide'],
                  }))
                }
                value={schoolOptions.yearDivide}
              >
                <option value="normal">农历正月初一换年（传统主流）</option>
                <option value="exact">立春交节换年（与八字同步）</option>
              </select>
            </label>
            <label className="formField">
              <span>晚子时（23:00–23:59）</span>
              <select
                aria-label="晚子时归属"
                onChange={(event) =>
                  setSchoolOptions((prev) => ({
                    ...prev,
                    dayDivide: event.target.value as ZiweiSchoolOptions['dayDivide'],
                  }))
                }
                value={schoolOptions.dayDivide}
              >
                <option value="forward">归次日子时（传统主流）</option>
                <option value="current">归当日晚子时</option>
              </select>
            </label>
            <label className="formField">
              <span>闰月分界规则</span>
              <select
                aria-label="闰月分界规则"
                onChange={(event) =>
                  setSchoolOptions((prev) => ({
                    ...prev,
                    leapMonthMode: event.target.value as ZiweiSchoolOptions['leapMonthMode'],
                  }))
                }
                value={schoolOptions.leapMonthMode}
              >
                <option value="split">月中分界（15 日归本月 / 16 日起归下月）</option>
                <option value="current">闰月整月归本月</option>
              </select>
            </label>
          </div>
          {!isDefaultSchoolOptions(schoolOptions) ? (
            <div className="ziweiSchoolReset">
              <button
                className="quietButton"
                onClick={() => setSchoolOptions({ ...DEFAULT_ZIWEI_OPTIONS })}
                type="button"
              >
                恢复《全书》默认口径
              </button>
            </div>
          ) : null}
        </details>

        {exportMessage ? (
          <p className="libraryMessage" role="status">
            {exportMessage}
          </p>
        ) : null}
      </section>

      <section className="contentCard ziweiBoardWrap" aria-label="紫微斗数十二宫方盘">
        <div className="ziweiLegend">
          <span>点击或使用键盘选择任意宫位，高亮其三方四正会照关系</span>
          <div className="ziweiLegend__tags">
            <span className="ziweiLegend__tag">
              <i aria-hidden="true" className="ziweiLegend__dot ziweiLegend__dot--self" />
              当前宫位
            </span>
            <span className="ziweiLegend__tag">
              <i aria-hidden="true" className="ziweiLegend__dot ziweiLegend__dot--opposite" />
              对宫照会
            </span>
            <span className="ziweiLegend__tag">
              <i aria-hidden="true" className="ziweiLegend__dot ziweiLegend__dot--trine" />
              三合拱照
            </span>
          </div>
        </div>

        <div className="ziweiGrid">
          <div className="ziweiCenter">
            <div className="ziweiCenter__header">
              <div>
                <p className="eyebrow">本命中宫 · {chart.yinYangGender}</p>
                <h2>{surname ? `${surname}氏本命盘` : '紫微本命盘'}</h2>
              </div>
              <span className="ziweiCenter__ju">{chart.fiveElementsClass}</span>
            </div>

            <dl className="ziweiCenter__meta">
              <div>
                <dt>排盘农历</dt>
                <dd>{chart.chartLunarDateText}</dd>
              </div>
              <div>
                <dt>{chart.calendarResult.trueSolarTime ? '地方真太阳时' : '公历（标准时）'}</dt>
                <dd>{chart.solarDateText}</dd>
              </div>
              <div>
                <dt>四柱干支</dt>
                <dd>{fourPillarsText}</dd>
              </div>
              <div>
                <dt>命主 / 身主</dt>
                <dd>{chart.mingZhu} / {chart.shenZhu}</dd>
              </div>
              <div>
                <dt>来因宫</dt>
                <dd>{chart.laiYinGongName}（{laiYinPalace.stem}{laiYinPalace.branch}）</dd>
              </div>
              <div>
                <dt>时辰 / 真太阳时</dt>
                <dd>
                  {chart.timeLabel}
                  {chart.calendarResult.trueSolarTime
                    ? ` · ${chart.calendarResult.trueSolarTime.locationLabel ?? ''}（${chart.calendarResult.trueSolarTime.longitude.toFixed(1)}°E）`
                    : ''}
                </dd>
              </div>
            </dl>

            <div className="ziweiCenter__sihuaGroup">
              <div className="ziweiCenter__sihua" aria-label="生年四化总览">
                <span className="ziweiCenter__sihuaLabel">生年（{chart.yearStem}）</span>
                {chart.siHua.map((item) => (
                  <span className="ziweiSihuaChip" key={item.siHua}>
                    <span className={`ziweiSihuaBadge ziweiSihuaBadge--${item.siHua}`}>
                      {item.siHua}
                    </span>
                    <span>{item.starName}</span>
                    <small>· {item.palaceName.replace(/宫$/, '')}</small>
                  </span>
                ))}
              </div>

              {scopeEntries && scopeEntries.length > 0 ? (
                <div className="ziweiCenter__sihua ziweiCenter__sihua--scope" aria-label="运限四化总览">
                  <span className="ziweiCenter__sihuaLabel">
                    {scope === 'decadal'
                      ? `大限（${activeDecadal?.stem ?? ''}）`
                      : `流年（${activeYearly?.stem ?? ''}）`}
                  </span>
                  {scopeEntries.map((item) => (
                    <span className="ziweiSihuaChip" key={`${scope}-${item.siHua}`}>
                      <span className={`ziweiSihuaBadge ziweiSihuaBadge--${item.siHua}`}>
                        {scopePrefix}{item.siHua}
                      </span>
                      <span>{item.starName}</span>
                      <small>· {item.palaceName.replace(/宫$/, '')}</small>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {PALACE_GRID_POSITIONS.map(({ branchIndex, row, col }) => {
            const palace = chart.palaces[branchIndex];
            const isSelf = branchIndex === sf.self;
            const isOpposite = branchIndex === sf.opposite;
            const isTrine = branchIndex === sf.trineA || branchIndex === sf.trineB;
            const isScopeMing = branchIndex === scopeMingBranch;
            const stateClass = isSelf
              ? 'ziweiPalace--self'
              : isOpposite
                ? 'ziweiPalace--opposite'
                : isTrine
                  ? 'ziweiPalace--trine'
                  : '';
            const mobileOrder = ((branchIndex - 2 + 12) % 12) + 1;
            const palaceStyle = {
              gridColumn: col,
              gridRow: row,
              '--palace-order': mobileOrder,
            } as CSSProperties;
            const scopePalaceName = scopePalaceNames?.[branchIndex];

            return (
              <button
                aria-pressed={isSelf}
                className={`ziweiPalace ${stateClass} ${isScopeMing ? 'ziweiPalace--scopeMing' : ''}`.trim()}
                key={palace.branch}
                onClick={() => setSelectedBranchState({ source: chartKey, branch: branchIndex })}
                style={palaceStyle}
                type="button"
              >
                <div className="ziweiPalace__top">
                  <div className="ziweiPalace__stars">
                    {palace.majorStars.length ? (
                      <div className="ziweiPalace__majorRow">
                        {palace.majorStars.map((star) =>
                          renderStar(star, scopeSiHuaMap.get(star.name), scopePrefix),
                        )}
                      </div>
                    ) : (
                      <span className="ziweiPalace__empty">
                        空宫{palace.borrowedStars?.length ? `（参看：${palace.borrowedStars.join('、')}）` : ''}
                      </span>
                    )}
                    {(palace.luckyStars.length > 0 || palace.shaStars.length > 0) ? (
                      <div className="ziweiPalace__auxRow">
                        {palace.luckyStars.map((star) =>
                          renderStar(star, scopeSiHuaMap.get(star.name), scopePrefix),
                        )}
                        {palace.shaStars.map((star) =>
                          renderStar(star, scopeSiHuaMap.get(star.name), scopePrefix),
                        )}
                      </div>
                    ) : null}
                  </div>

                  <div className="ziweiPalace__badges">
                    {palace.isMingGong ? <span className="ziweiPalace__flag">命</span> : null}
                    {palace.isShenGong ? <span className="ziweiPalace__flag ziweiPalace__flag--shen">身</span> : null}
                    {palace.isLaiYinGong ? (
                      <span className="ziweiPalace__flag ziweiPalace__flag--laiyin" title="来因宫：生年天干对应宫干">
                        因
                      </span>
                    ) : null}
                    {scope === 'decadal' && isScopeMing ? (
                      <span className="ziweiPalace__flag ziweiPalace__flag--decadal">大命</span>
                    ) : null}
                    {scope === 'yearly' && isScopeMing ? (
                      <span className="ziweiPalace__flag ziweiPalace__flag--yearly">流命</span>
                    ) : null}
                  </div>
                </div>

                <div className="ziweiPalace__bottom">
                  <div>
                    <span className="ziweiPalace__name">
                      {palace.name}
                      {scopePalaceName ? (
                        <em className="ziweiPalace__scopeName">
                          {' '}· {scopePrefix}{scopePalaceName.replace(/宫$/, '')}
                        </em>
                      ) : null}
                    </span>
                    <span className="ziweiPalace__age">
                      {palace.daXianRange[0]}–{palace.daXianRange[1]} 岁 · {palace.changSheng12}
                    </span>
                  </div>
                  <span className="ziweiPalace__ganzhi">
                    {palace.stem}{palace.branch}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <div className="ziweiDetailGrid">
        <section className="contentCard" aria-live="polite">
          <p className="eyebrow">选中宫位 · 三方四正联动</p>
          <h2>
            {selectedPalace.name}（{selectedPalace.stem}{selectedPalace.branch}）
            {selectedPalace.isShenGong ? ' · 身宫同位' : ''}
            {selectedPalace.isLaiYinGong ? ' · 来因宫' : ''}
          </h2>
          <dl className="ziweiStarList">
            <div>
              <dt>主星</dt>
              <dd>
                {selectedPalace.isEmpty
                  ? `本宫无主星，传统常参看对宫（${selectedPalace.borrowedFromName ?? oppositePalace.name}）主星：${selectedPalace.borrowedStars?.join('、') ?? '无'}`
                  : formatStarNames(selectedPalace.majorStars)}
              </dd>
            </div>
            <div>
              <dt>吉星与辅曜</dt>
              <dd>{formatStarNames(selectedPalace.luckyStars)}</dd>
            </div>
            <div>
              <dt>煞星</dt>
              <dd>{formatStarNames(selectedPalace.shaStars)}</dd>
            </div>
            <div>
              <dt>杂曜</dt>
              <dd>{formatStarNames(selectedPalace.minorStars)}</dd>
            </div>
            <div>
              <dt>宫干自化</dt>
              <dd>
                {selectedPalace.selfSihua.length
                  ? selectedPalace.selfSihua.map((item) => `${item.starName}自化${item.siHua}`).join('、')
                  : '无本宫离心自化'}
              </dd>
            </div>
            {selectedPalace.isLaiYinGong ? (
              <div>
                <dt>来因宫说明</dt>
                <dd>
                  本宫宫干「{selectedPalace.stem}」与生年天干相同（且居寅至亥宫位），在传统四化体系中标为来因宫，作生年四化起化宫位结构参考。
                </dd>
              </div>
            ) : null}
            <div>
              <dt>十二神</dt>
              <dd>
                长生：{selectedPalace.changSheng12} · 博士：{selectedPalace.boShi12} · 将前：{selectedPalace.jiangQian12} · 岁前：{selectedPalace.suiQian12}
              </dd>
            </div>
            <div>
              <dt>三方四正</dt>
              <dd>
                对宫 {oppositePalace.name}（{oppositePalace.branch}）：{oppositePalace.majorStars.map((s) => s.name).join('、') || '空宫'}；
                三合 {trinePalaceA.name}（{trinePalaceA.branch}）：{trinePalaceA.majorStars.map((s) => s.name).join('、') || '空宫'}；
                三合 {trinePalaceB.name}（{trinePalaceB.branch}）：{trinePalaceB.majorStars.map((s) => s.name).join('、') || '空宫'}
              </dd>
            </div>
            {displayMajors.length > 0 ? (
              <div>
                <dt>主星意象</dt>
                <dd>
                  {displayMajors
                    .map((starName) => {
                      const profile = MAJOR_STAR_PROFILES[starName];
                      return profile ? `${profile.name}（${profile.group}·${profile.element}）：${profile.imagery}` : starName;
                    })
                    .join('；')}
                </dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section className="contentCard">
          <p className="eyebrow">星曜格局结构</p>
          <h2>三方四正与夹宫识别</h2>
          {chart.patterns.length ? (
            <div className="ziweiPatternList">
              {chart.patterns.map((pattern) => (
                <article className="ziweiPatternCard" key={pattern.id}>
                  <header>
                    <h3>{pattern.name}</h3>
                    <span>{pattern.source}</span>
                  </header>
                  <p>{pattern.summary}</p>
                  <p>
                    <small>
                      成立依据：{pattern.conditions.join('；')}（涉及：{pattern.palaces.join('、')}）
                    </small>
                  </p>
                </article>
              ))}
            </div>
          ) : (
            <p className="modelDisclaimer">
              当前命宫三方四正未命中已登记的典型古典命名格局。未命中特定格局不代表优劣，可点击十二宫结合主星与四化查看结构。
            </p>
          )}
          <p className="modelDisclaimer">
            紫微格局与大限/流年叠盘仅用于传统星曜与飞化结构对照，不预测具体吉凶事件，也不改变八字旺衰和姓名推荐分数。
          </p>
        </section>
      </div>

      <details className="contentCard ruleEvidencePanel" open>
        <summary>
          公有领域古籍原文参考
          <span>{chart.classics.length} 条相关摘录 · 《紫微斗数全书》《全集》《骨髓赋》</span>
        </summary>
        <div className="ziweiClassicList">
          {chart.classics.map((item) => (
            <article className="ziweiClassicCard" key={item.id}>
              <header>
                <h3>《{item.book}》· {item.chapter}</h3>
                <span>{item.matchedBy}</span>
              </header>
              <blockquote>{item.text}</blockquote>
            </article>
          ))}
        </div>
      </details>

      <div className="pageActions ziweiNoPrint">
        <Link className="secondaryButton" to="/analysis">
          查看八字结构分析
        </Link>
        <Link className="primaryButton primaryButton--link" to="/names">
          进入姓名推荐 →
        </Link>
      </div>
    </div>
  );
}
