import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { PageIntro } from '../../components/PageIntro';
import { NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { inspectRecommendations } from '../../core/recommendation';
import { conversationExamples } from '../../core/recommendation/conversation';
import { prepareRecommendation } from '../../core/recommendation/presentation';
import { evaluateRecommendations } from '../../core/recommendation/quality';
import { weightsFor } from '../../core/scoreWeights';
import { useNaming } from '../../store/useNaming';
import { useRecommendationOptions } from '../Names/useNameRecommendations';
import './quality.css';

const sourceNames = { everyday: '日常搭配', combined: '自由组合' };
const styleBasis = {
  tag: '单字风格和整名搭配均符合筛选条件。',
  peers: '对照了这两个字在其他男名中相同位置的搭配。',
  recent: '近期参赛样本和其他同位置搭配提供了补充依据。',
  cohort: '当代公开用名中有记录，并核对了首尾两字的性别和年代倾向。',
  shared: '两字都没有所选风格标签，但它们常与该风格用字搭配相同的字。',
  joint: '两字都没有所选风格标签，其他男名中的搭配倾向和字义共同支持这种风格。',
  network: '首尾两字在其他当代男名中的搭配相互印证，结合字义判断儒雅风格。',
};
const sortNames = { recommended: '推荐顺序', score: '综合分', modern: '整名自然度', element: '五行', phonetic: '音律', rarity: '生僻度' };

export function QualityPage() {
  const { state } = useNaming();
  const { input, library, sortBy, visibleLimit, core, isLoadingClassics, loadError, classicLoadWarning } = useRecommendationOptions('陈');
  const isLoading = !core || isLoadingClassics;
  const { mode } = input;
  const evaluation = useMemo(() => {
    if (isLoading || loadError) return undefined;
    const request = prepareRecommendation(library, input.surname, input.tendencies, input.filters);
    const result = inspectRecommendations(request, mode);
    const summary = evaluateRecommendations(request, result, { sortBy, visibleLimit });
    return { request, result, ...summary };
  }, [isLoading, loadError, library, input, mode, sortBy, visibleLimit]);
  const request = evaluation?.request;
  const result = evaluation?.result;
  const rows = evaluation?.rows ?? [];
  const top10 = evaluation?.top10;
  const violations = evaluation?.violations ?? [];
  const config = result?.diagnostics.config;
  const stages = result?.diagnostics.stages ?? [];

  return (
    <div className="pageWidth innerPage qualityPage">
      <PageIntro
        eyebrow="开发工具 · 仅本地"
        title="推荐质量评测"
        description={state.surname
          ? '沿用本次起名的筛选、权重和排序。展开姓名可核对入选过程和八项分数。'
          : '未填写姓氏，当前用陈姓演示。填写起名信息后可在这里核对本次推荐。'}
        aside={<Link to={state.surname ? '/names' : '/'}>{state.surname ? '返回姓名推荐' : '填写起名信息'}</Link>}
      />
      {classicLoadWarning && <p role="alert">{classicLoadWarning}</p>}
      {isLoading || loadError || !result || !request || !config || !top10 ? (
        <p role="status">{loadError || '正在加载本地字库…'}</p>
      ) : (
        <>
          <section className="qualityOverview">
            <p className="eyebrow">
              {config.rankingModel.toUpperCase()} · {config.dynamicRetrieval ? '动态召回' : '常规召回'} · {sortNames[sortBy]}
            </p>
            <h2>入选 {result.names.length} 个，展示 {rows.length} 个</h2>
            <p>{stages.map(({ source, candidates, selected }) =>
              sourceNames[source] + '从 ' + candidates + ' 个候选组合中选出 ' + selected + ' 个').join('，回退至')}</p>
            {result.diagnostics.neutralReference && (
              <p>本次采用中性候补名单。保留原首选，并复查整名记录、用字集中度和连姓读音。</p>
            )}
            {result.diagnostics.reserve && (
              <p>本次采用候补名单。推荐频次按固定样本统计，只影响入选和顺序，不代表人口重名率。</p>
            )}
            {top10.count > 0 && (
              <p>前 {top10.count} 个里，{top10.recorded} 个有同序搭配记录，{top10.warnings} 个有用语提示，
                {top10.emphasis} 个有寓意堆叠信号，{top10.wholeName} 个有连姓语义重叠信号。</p>
            )}
            {violations.length
              ? <p role="alert">{violations.join('、')}</p>
              : <p>{result.names.length ? '用字、读音、首字去重和分数复算检查通过。' : '没有可检查的候选，请核对筛选条件。'}</p>}
          </section>
          <p>入选后，默认日常推荐结合整名自然度、读音和用字差异调整顺序。切换展示排序会重新排列这批名字，综合分保持不变。</p>
          <div className="qualityRows">
            {rows.map(({ name, trace, rank, recorded, era, warning }) => {
              const weights = weightsFor(name);
              return (
                <details key={name.id}>
                  <summary>
                    <strong>{rank}. {name.fullName}</strong>
                    <span>综合分 {name.score.toFixed(1)}</span>
                    <span>第 {trace?.selectionRank} 个入选</span>
                    <span>{recorded ? '有同序记录' : '未见同序记录'}{warning && ' · 留意用语'}</span>
                  </summary>
                  {warning && <p>{warning}</p>}
                  {trace && (
                    <>
                      <p>优先级 {trace.priority.toFixed(2)}，由初始上限 {trace.upperBound.toFixed(2)} 扣除语境 {trace.contextCost.toFixed(2)}、
                        用语 {trace.usageCost.toFixed(2)}、风格 {trace.styleCost.toFixed(2)}、整名补扣 {trace.naturalnessCost.toFixed(2)}、
                        搭配流行程度 {trace.distinctCost.toFixed(2)}、参考加分折减 {trace.styleDiscount.toFixed(2)}、
                        其他人名的搭配习惯 {trace.partnerCost.toFixed(2)}、性别搭配 {trace.fitCost.toFixed(2)}、
                        {trace.meaningCost !== undefined && <>整名语义 {trace.meaningCost.toFixed(2)}、</>}
                        {trace.styleQuality !== undefined && <>日常语感 {trace.styleQuality.toFixed(2)}、</>}
                        {trace.choiceCost !== undefined && <>整名审美{(result.diagnostics.reserve || result.diagnostics.neutralReference) && '与候补筛选'} {trace.choiceCost.toFixed(2)}、</>}
                        {trace.gentle && <>整名风格 {trace.gentle.cost.toFixed(2)}、</>}调权 {trace.remainingWeightCost.toFixed(2)}、
                        {trace.tailCost !== undefined && <>长列表风格区分 {trace.tailCost.toFixed(2)}、</>}
                        重复与间隔 {trace.spacingCost.toFixed(2)} 得出。各项显示值保留两位小数。</p>
                      {trace.evidence && <p>初始上限已计入连姓节奏调整 {trace.evidence.cadence.toFixed(2)}，
                        扣除风格偏差 {trace.evidence.distance.toFixed(2)}。</p>}
                      {!!trace.contrast && <p>初始上限已计入姓氏与用字位置、读音过渡的调整 {trace.contrast.toFixed(2)}。</p>}
                      {!!trace.imageryAdjustment && <p>风格意象和连姓搭配调整 {trace.imageryAdjustment.toFixed(2)}，不计入综合分。</p>}
                      {trace.supplemental && <p>补充样本中有此字序，两个字在相同位置也有其他同性别人名支持。</p>}
                      {trace.gentle && (
                        <p>{trace.gentle.additional && '补充搭配样本较少，首尾字另有同类人名搭配支持。'}
                          {'basis' in trace.gentle && trace.gentle.basis ? styleBasis[trace.gentle.basis]
                            : trace.gentle.inferred ? '两字都没有所选风格标签，根据真实男名中的同位搭配和字义判断整名风格。'
                            : 'indirect' in trace.gentle && trace.gentle.indirect !== undefined &&
                              '这组名字在样本中有记录，另参考了两个字在相同位置搭配其他当代用字的情况。'}
                          {'transition' in trace.gentle && trace.gentle.transition !== undefined &&
                            <>连姓搭配倾向 {trace.gentle.transition.toFixed(2)}，近年字位倾向 {trace.gentle.recentUsage?.toFixed(2)}，
                              意象或词组重合 {trace.gentle.repetition?.toFixed(2)}。这些信号已计入姓氏搭配。</>}
                          整名风格扣分由风格偏离 {trace.gentle.offStyle.toFixed(2)}
                          {trace.gentle.separationCost > 0 && <>（含更贴近其他风格的扣分 {trace.gentle.separationCost.toFixed(2)}）</>}
                          {trace.gentle.cadence > 0 && <>、整名连读 {trace.gentle.cadence.toFixed(2)}</>}
                          {trace.gentle.family > 0 && <>、姓氏搭配 {trace.gentle.family.toFixed(2)}
                            {'familyWeight' in trace.gentle && trace.gentle.familyWeight && <> × {trace.gentle.familyWeight}</>}</>}
                          {'emphasis' in trace.gentle && !!trace.gentle.emphasis && <>、风格过强 {trace.gentle.emphasis.toFixed(2)}</>}
                          {trace.gentle.imbalance > 0 && <>、首尾搭配数量差异 {trace.gentle.imbalance.toFixed(2)}</>}
                          加上以下四项的最大值计算。
                          性别倾向不明确 {trace.gentle.uncertain.toFixed(2)}、日常用语 {trace.gentle.phrase.toFixed(2)}、
                          年代感 {trace.gentle.dated.toFixed(2)}、两字搭配 {trace.gentle.pairing.toFixed(2)}。</p>
                      )}
                      <p>初始上限已计入年代扣分 {era.toFixed(2)} 和典籍调权扣分 {trace.citationCost.toFixed(2)}。</p>
                      {trace.styleMatch !== 0 && <p>初始上限中的风格参考调整为 {trace.styleMatch.toFixed(2)}，
                        考虑搭配常见度后实际调整 {(trace.styleMatch - trace.styleDiscount).toFixed(2)}。</p>}
                      {trace.styleFrom && (
                        <p>风格复排前为第 {trace.styleFrom} 位。{config.structureOrder && input.filters.style !== '古典' &&
                          input.filters.rarityPreference === 'balanced'
                          ? '比较首尾用字、相似搭配、连姓读音和整名质量，保留原评分。'
                          : config.styleDiversity &&
                          input.filters.rarityPreference === 'balanced' && ['儒雅', '自然', '中性'].includes(input.filters.style)
                          ? result.diagnostics.reserve
                            ? '采用候补名单，综合比较整名语义、审美、推荐频次和同音间隔，原始评分不变。'
                            : '在原名单中比较整名语义、审美、推荐频次和同音间隔，原始评分不变。'
                          : result.matchedStyle === '古典' && config.classicalReading
                          ? config.classicalAssociations && input.filters.rarityPreference === 'balanced'
                            ? '复核原句含义、人物和词语联想、整名试读及同音间隔，原始评分不变。'
                            : '复核出处、整名试读及同音间隔，原始评分不变。'
                          : trace.styleFrom > 10
                          ? '为保持同音间隔，在同一组内调整位置。'
                          : '前十名内比较整名语感、姓氏和风格，原始评分不变。'}</p>
                      )}
                      {trace.final && (
                        <p>默认推荐第 {trace.final.rank} 位，组内优先级 {trace.final.priority.toFixed(2)}。
                          从自然度 {trace.naturalness.score} 分扣除入选顺位 {trace.final.orderCost.toFixed(2)}、
                          性别倾向{trace.gentle && '与整名风格'} {trace.final.preferenceCost.toFixed(2)}、搭配常见度 {trace.final.familiarityCost.toFixed(2)}
                          {trace.final.elementAdjustment ? <>，并计入八字五行协同调整 {trace.final.elementAdjustment > 0 ? '+' : ''}{trace.final.elementAdjustment.toFixed(2)}</> : null}。
                          每组最多 10 个名字，同音间隔仍然有效。</p>
                      )}
                      {trace.final?.daily && (
                        <p>日常使用比较前第 {trace.final.daily.from} 位，比较优先级 {trace.final.daily.order.toFixed(2)}。
                          流行程度扣减 {trace.final.daily.familiarity.toFixed(2)}，使用风险扣减 {trace.final.daily.usageCost.toFixed(2)}。
                          词语感 {trace.final.daily.wording.toFixed(2)}，称呼 {trace.final.daily.calling.toFixed(2)}，
                          听写 {trace.final.daily.spelling.toFixed(2)}，重叠风险只取最高项。
                          {'backing' in trace.final.daily && <>
                            其他搭配支持 {trace.final.daily.backing.toFixed(2)}，当代用字支持 {trace.final.daily.contemporary.toFixed(2)}，
                            性别偏离 {trace.final.daily.mismatch.toFixed(2)}，较生僻字的生僻度 {trace.final.daily.rare.toFixed(2)}。
                          </>}</p>
                      )}
                      {trace.final?.spacingFrom && <p>为保留同音间隔，在同组内从第 {trace.final.spacingFrom} 位调整到这里。</p>}
                      {trace.final?.lead && (
                        <p>前五名比较时与{request.surname}{trace.final.lead.against}互换，原第 {trace.final.lead.from} 位，
                          语感与意象差值 {trace.final.lead.gain.toFixed(2)}。</p>
                      )}
                      {trace.final?.balanced && (
                        <p>不限性别首屏均衡与{request.surname}{trace.final.balanced.against}互换，从第 {trace.final.balanced.from} 位调整到第 {trace.final.rank} 位，保留同组名单与综合分。</p>
                      )}
                      {trace.final?.fine && (
                        <p>首屏细排前第 {trace.final.fine.from} 位，比较优先级 {trace.final.fine.order.toFixed(2)}。
                          同位置搭配支持 {trace.final.fine.direction.toFixed(2)}，两字关联 {trace.final.fine.association.toFixed(2)}，
                          性别协调 {trace.final.fine.genderFit.toFixed(2)}，口语风险 {trace.final.fine.voice.toFixed(2)}，
                          听写风险 {trace.final.fine.writing.toFixed(2)}。只在前十名内比较，保留原综合分。</p>
                      )}
                      {trace.final?.refinement && (
                        <p>组内细排前第 {trace.final.refinement.from} 位，细排优先级 {trace.final.refinement.order.toFixed(2)}。
                          {trace.final.refinement.protection !== undefined && <>首屏保护扣减 {trace.final.refinement.protection.toFixed(2)}。</>}
                          结合其他人名里的用字位置、搭配支持和称呼歧义，只调整同组次序。</p>
                      )}
                      {trace.final?.refill && (
                        <p>与{request.surname}{trace.final.refill.against}比较补位，从第 {trace.final.refill.from} 位调整到第 {trace.final.rank} 位，
                          偏好差值 {trace.final.refill.margin.toFixed(2)}，综合分不变。</p>
                      )}
                      {trace.final?.comparison && (
                        <p>与{request.surname}{trace.final.comparison.against}比较后，从第 {trace.final.comparison.from} 位前移。
                          整名自然度高 {trace.final.comparison.gain} 分，组内优先级高 {trace.final.comparison.margin.toFixed(2)}。
                          {trace.final.comparison.resolvedAmbiguity && '减少了称呼时的混听风险。'}
                          {trace.final.comparison.strongerPair && '姓名样本对这种搭配的支持更充分。'}
                          {trace.final.comparison.betterFit && '用字顺序更符合这个姓氏的搭配习惯。'}
                          {trace.final.comparison.clearer && '音律得分更高。'}
                          {trace.final.comparison.closerStyle && '更符合所选的性别倾向。'}</p>
                      )}
                      {trace.final?.promoted && (
                        <p>从第 {trace.final.promoted.from} 位所在组前移，相比换出的名字，自然度高 {trace.final.promoted.gain} 分。
                          本组声调重复减少 {trace.final.promoted.fewer.tones} 对、尾韵重复减少 {trace.final.promoted.fewer.rhyme} 对、
                          释义重复减少 {trace.final.promoted.fewer.meaning} 对，与前组用字重复减少 {trace.final.promoted.fewer.letters} 对。</p>
                      )}
                      <p>整名自然度 {trace.naturalness.score} 分，计入「现代审美」。基础分 {trace.naturalness.prior.toFixed(2)}，
                        姓名搭配调整 {trace.naturalness.pairing.toFixed(2)}，语义扣分 {trace.naturalness.semantic.toFixed(2)}，
                        年代扣分 {trace.naturalness.periodCost.toFixed(2)}。{trace.naturalness.detail}</p>
                      <p>连姓重叠 {trace.naturalness.wholeName.toFixed(2)}、寓意堆叠 {trace.naturalness.emphasis.toFixed(2)}、
                        日常表达 {trace.naturalness.expression.toFixed(2)}。这些信号可能重叠，指定双字预览也会显示。</p>
                      {conversationExamples(name).map(({ id, label, hint, kind }) => hint && (
                        <p key={id}>{kind} · {label} · {hint}。</p>
                      ))}
                    </>
                  )}
                  <dl>
                    {NAMING_SCORE_DIMENSIONS.map(({ key, label }) => (
                      <div key={key}><dt>{label}</dt><dd>{key === 'element' && name.elementEvaluated === false && '未评估，基准 '}
                        {name.scoreBreakdown[key]} 分 × {weights[key]}%</dd></div>
                    ))}
                  </dl>
                </details>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
