import { MEANING_SCORE, NAMING_SCORE_DIMENSIONS } from '../../config/namingScore';
import { weightsFor } from '../scoreWeights';
import { fullNameWarning } from '../recommendation/nameUsage';
import type { NaturalnessAssessment } from '../recommendation/naturalness';
import { explainWholeName } from './wholeName';
import { savedNameExplanations } from './savedNameExplanations';
import type {
  ExplanationBundle,
  ExplanationItem,
  GeneratedName,
  SemanticRoleRelation,
} from '../../types';

const relations: Record<SemanticRoleRelation, string> = {
  coherent: '含义相互呼应', neutral: '含义相对独立', repetitive: '含义有重复',
  fragment: '组合后语义不完整', conflicting: '含义存在冲突',
};

function scoreLevel(score: number): ExplanationItem['level'] {
  return score >= 80 ? 'positive' : score < 60 ? 'warning' : 'info';
}

// Describe the saved checks directly, without parsing diagnostic messages.
function combinationDetail(name: GeneratedName) {
  const pair = name.semanticAssessment;
  if (!pair) return;
  if (pair.wholeMeaning) return pair.wholeMeaning;
  const [a, b] = name.characters;
  const shared = a.styleTags.filter((style) => b.styleTags.includes(style));
  const style = shared.length ? `“${a.char}”和“${b.char}”都有${shared.join('、')}的风格。` : '';
  return [
    '组合语义分只看名字两个字的基本关系。连姓后的语感、寓意是否堆叠，见上方整名自然度。',
    style,
    pair.overlyPopular && '两个字都是起名常用字。',
    pair.overlyWebNovel && '这种搭配有些像网络小说中的人名。',
  ].filter(Boolean).join('');
}

export function createNameExplanationBundle(
  name: GeneratedName,
  reading?: NaturalnessAssessment,
): ExplanationBundle {
  const semantic = name.semanticAssessment;
  const weights = weightsFor(name);
  const warning = fullNameWarning(name);
  const whole = explainWholeName(name, warning, reading);
  const ordinary: ExplanationItem[] = [
    ...whole.ordinary,
    {
      id: 'name-element-fit',
      title: '五行方向',
      summary: name.elementEvaluated === false ? '五行适配未评估。'
        : `名字两字按当前起名倾向得到 ${name.scoreBreakdown.element} 分。`,
      detail: name.scoreExplanations.element,
      level: scoreLevel(name.scoreBreakdown.element),
    },
    {
      id: 'name-meaning',
      title: '组合意义',
      summary: warning ?? name.meaning,
      detail: semantic?.wholeMeaning ?? (reading?.notes.emphasis ? reading.notes.emphasis + '。'
        : semantic?.roleRelation ? relations[semantic.roleRelation] + '。' : undefined),
      level: warning || semantic?.natural === false || reading?.notes.emphasis ? 'warning' : 'info',
    },
    {
      id: 'name-phonetic',
      title: '声调与音韵',
      summary: `音律维度为 ${name.scoreBreakdown.phonetic} 分，声调序列为 ${name.tones.join(' - ')}。`,
      detail: name.scoreExplanations.phonetic,
      level: scoreLevel(name.scoreBreakdown.phonetic),
    },
    {
      id: 'name-homophone',
      title: '普通话谐音',
      summary: name.homophoneAssessment.matches.length
        ? `发现 ${name.homophoneAssessment.matches.length} 项近音提示，需要结合实际读法判断。`
        : '现有普通话谐音检查中未发现明显的负面联想。',
      detail: `${name.scoreExplanations.homophone}当前检查不覆盖方言或全部现实联想。`,
      level: name.homophoneAssessment.matches.length ? 'warning' : 'positive',
    },
    name.classic
      ? {
          id: 'name-classic',
          title: '典籍关联',
          summary: `${name.classic.level ?? 'A'} 级关联：${name.classic.display}。`,
          detail: name.scoreExplanations.classic,
          references: [name.classic.display],
          level: 'positive',
        }
      : {
          id: 'name-classic',
          title: '典籍关联',
          summary: '当前典籍语料未发现可核对的整名关联，因此不附会出处。',
          detail: name.scoreExplanations.classic,
          level: 'info',
        },
    {
      id: 'name-usage-boundary',
      title: '使用前注意',
      summary: '综合分供比较候选时参考。实际读音、方言谐音、重名情况和登记要求仍需另行核对。',
      level: 'info',
    },
  ];

  const professional = NAMING_SCORE_DIMENSIONS.map<ExplanationItem>((dimension) => {
    const score = name.scoreBreakdown[dimension.key];
    return {
      id: `name-score-${dimension.key}`,
      title: dimension.label,
      summary: score === undefined ? '保存时未记录这一项。'
        : dimension.key === 'element' && name.elementEvaluated === false
          ? `未评估，基准分 ${score}，权重 ${weights.element}%。`
          : `${score} 分，占综合分权重 ${weights[dimension.key]}%。`,
      detail: dimension.key === 'meaning' && semantic
        ? reading
          ? `这一项中，单字平均分占 ${MEANING_SCORE.characterWeight * 100}%，组合语义分占 ${MEANING_SCORE.semanticWeight * 100}%。${semantic.wholeMeaning ? '整名' : '两字的'}组合语义分为 ${semantic.score} 分。`
          : `保存的组合语义分为 ${semantic.score} 分，与单字评分共同构成这一项。`
        : name.scoreExplanations[dimension.key],
      ...(dimension.key === 'classic' && name.classic
        ? { references: [name.classic.display] }
        : {}),
      level: score === undefined ? 'info' : scoreLevel(score),
    };
  });

  if (semantic) {
    professional.push({
      id: 'name-semantic-combination',
      title: '组合语义结构',
      summary: semantic.roleRelation
        ? `${relations[semantic.roleRelation]}，组合分 ${semantic.score}。`
        : `组合语义分 ${semantic.score}。`,
      detail: combinationDetail(name),
      level: semantic.natural ? 'info' : 'warning',
    });
  }

  return { ordinary, professional: [...whole.professional, ...professional] };
}

// Keep saved scores and source evidence intact. A word can have a familiar
// everyday meaning even when both individual characters received high scores.
export function explainNameForDisplay(name: GeneratedName, warning = fullNameWarning(name)): ExplanationBundle {
  const saved = savedNameExplanations(name.explanations);
  const bundle = saved && [saved.ordinary, saved.professional].every((items) =>
    items.some((item) => item.section === 'wholeName'))
    ? saved : createNameExplanationBundle(name);
  if (!warning) return bundle;
  return {
    ordinary: bundle.ordinary.map((item) => item.id === 'name-meaning' || item.id === 'name-naturalness' ? {
      ...item, level: 'warning', summary: warning,
      detail: item.id === 'name-meaning' ? name.meaning : item.summary === warning ? item.detail : undefined,
    } : item),
    professional: bundle.professional.map((item) => item.id === 'name-evidence-naturalness'
      ? { ...item, level: 'warning', summary: warning } : item.id === 'name-semantic-combination' ? {
      ...item, level: 'warning', summary: warning,
      detail: `${item.summary}${name.semanticAssessment?.wholeMeaning ? '' : '该分数未计入连读联想。'}${item.detail ?? ''}`,
    } : item),
  };
}

export function attachNameExplanations(
  names: GeneratedName[],
  enabled: boolean,
  readings?: ReadonlyMap<string, NaturalnessAssessment>,
): GeneratedName[] {
  return enabled
    ? names.map((name) => ({
        ...name,
        explanations: createNameExplanationBundle(name, readings?.get(name.givenName)),
      }))
    : names;
}
