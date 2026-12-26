import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageIntro } from '../../components/PageIntro';
import { PhaseNotice } from '../../components/PhaseNotice';
import { formatPillar } from '../../core/bazi/ganzhi';
import {
  MAJOR_STAR_PROFILES,
  PALACE_GRID_POSITIONS,
  generateZiweiChart,
  getSanFangSiZhengBranches,
} from '../../core/ziwei';
import type { ZiweiPalace, ZiweiStar } from '../../core/ziwei';
import { useNaming } from '../../store/useNaming';
import './ziwei.css';

function renderStar(star: ZiweiStar) {
  return (
    <span className={`ziweiStar ziweiStar--${star.category}`} key={`${star.category}-${star.name}`}>
      <span>{star.name}</span>
      {star.brightness ? <em className="ziweiStar__bright">{star.brightness}</em> : null}
      {star.siHua ? (
        <span className={`ziweiSihuaBadge ziweiSihuaBadge--${star.siHua}`} title={`生年化${star.siHua}`}>
          {star.siHua}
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

export function ZiweiPage() {
  const { state, dispatch, loadingRecords } = useNaming();
  const { birthInfo, calendarResult, gender, surname } = state;

  const chart = useMemo(() => {
    if (!birthInfo) return undefined;
    try {
      return generateZiweiChart(birthInfo, gender, calendarResult);
    } catch {
      return undefined;
    }
  }, [birthInfo, gender, calendarResult]);

  const chartKey = chart
    ? `${chart.solarDateText}-${chart.gender}-${chart.mingGongBranch}-${chart.chartLunarDateText}`
    : undefined;
  const [selectedBranchState, setSelectedBranchState] = useState<{
    source: string | undefined;
    branch: number;
  }>({ source: undefined, branch: 0 });
  const selectedBranch =
    chart && selectedBranchState.source === chartKey
      ? selectedBranchState.branch
      : (chart?.mingGongBranch ?? 0);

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
          description="紫微斗数十二宫安星需要明确的农历出生年月日、时辰与性别；仅录入手动四柱时无法唯一反推紫微命盘。"
          aside={<span className="phaseTag">需出生信息</span>}
        />
        <PhaseNotice
          eyebrow="本地排盘"
          title="复用同一份生辰，双盘对照"
          description="返回首页使用「通过出生信息」完成自动排盘后，即可同步查看八字结构分析与紫微十二宫方盘；所有计算仅在浏览器本地完成。"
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
  const displayMajors = selectedPalace.isEmpty
    ? (selectedPalace.borrowedStars ?? [])
    : selectedPalace.majorStars.map((star) => star.name);
  const fourPillarsText = Object.values(chart.calendarResult.bazi).map(formatPillar).join(' · ');

  return (
    <div className="pageWidth innerPage ziweiPage">
      <PageIntro
        eyebrow="紫微斗数 · 本命十二宫"
        title={surname ? `${surname}氏宝宝紫微星盘` : '紫微斗数十二宫结构'}
        description="基于 iztro 与公有领域古籍条文在浏览器本地排盘。支持点击任意宫位联动高亮三方四正；结果仅作传统文化结构参考，不代表命运判断，也不参与姓名综合分计算。"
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
                <dt>时辰</dt>
                <dd>{chart.timeLabel}</dd>
              </div>
              <div>
                <dt>真太阳时校准</dt>
                <dd>
                  {chart.calendarResult.trueSolarTime
                    ? `${chart.calendarResult.trueSolarTime.locationLabel ?? ''}（东经 ${chart.calendarResult.trueSolarTime.longitude.toFixed(2)}°）`
                    : '未启用（中国标准时间）'}
                </dd>
              </div>
            </dl>

            <div className="ziweiCenter__sihua" aria-label="生年四化总览">
              {chart.siHua.map((item) => (
                <span className="ziweiSihuaChip" key={item.siHua}>
                  <span className={`ziweiSihuaBadge ziweiSihuaBadge--${item.siHua}`}>
                    {item.siHua}
                  </span>
                  <span>{item.starName}</span>
                  <small>· {item.palaceName}</small>
                </span>
              ))}
            </div>
          </div>

          {PALACE_GRID_POSITIONS.map(({ branchIndex, row, col }) => {
            const palace = chart.palaces[branchIndex];
            const isSelf = branchIndex === sf.self;
            const isOpposite = branchIndex === sf.opposite;
            const isTrine = branchIndex === sf.trineA || branchIndex === sf.trineB;
            const stateClass = isSelf
              ? 'ziweiPalace--self'
              : isOpposite
                ? 'ziweiPalace--opposite'
                : isTrine
                  ? 'ziweiPalace--trine'
                  : '';

            return (
              <button
                aria-pressed={isSelf}
                className={`ziweiPalace ${stateClass}`.trim()}
                key={palace.branch}
                onClick={() => setSelectedBranchState({ source: chartKey, branch: branchIndex })}
                style={{ gridColumn: col, gridRow: row }}
                type="button"
              >
                <div className="ziweiPalace__top">
                  <div className="ziweiPalace__stars">
                    {palace.majorStars.length ? (
                      <div className="ziweiPalace__majorRow">
                        {palace.majorStars.map(renderStar)}
                      </div>
                    ) : (
                      <span className="ziweiPalace__empty">
                        空宫{palace.borrowedStars?.length ? `（参看：${palace.borrowedStars.join('、')}）` : ''}
                      </span>
                    )}
                    {(palace.luckyStars.length > 0 || palace.shaStars.length > 0) ? (
                      <div className="ziweiPalace__auxRow">
                        {palace.luckyStars.map(renderStar)}
                        {palace.shaStars.map(renderStar)}
                      </div>
                    ) : null}
                  </div>

                  <div className="ziweiPalace__badges">
                    {palace.isMingGong ? <span className="ziweiPalace__flag">命</span> : null}
                    {palace.isShenGong ? <span className="ziweiPalace__flag ziweiPalace__flag--shen">身</span> : null}
                  </div>
                </div>

                <div className="ziweiPalace__bottom">
                  <div>
                    <span className="ziweiPalace__name">{palace.name}</span>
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
                  : '无宫干自化'}
              </dd>
            </div>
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
            紫微格局仅用于传统星曜组合结构对照，不预测性格、事业、婚姻、健康或吉凶，也不改变八字旺衰和姓名推荐分数。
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

      <div className="pageActions">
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
