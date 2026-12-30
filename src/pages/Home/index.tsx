import { lazy, Suspense, useCallback, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BaguaCompass,
  BigDipperConstellation,
  DaoistDivider,
  TaijiEmblem,
} from '../../components/DaoistOrnaments';
import {
  baziToInputValues,
  parseJiaZi,
  resolveWuHuDunStem,
  resolveWuShuDunStems,
} from '../../core/bazi/ganzhi';
import { useLiveCelestialTime } from '../../core/calendar/liveCelestialTime';
import {
  createNamingHistoryRecord,
  registerBaziAnalyzer,
} from '../../core/storage/namingPersistenceCore';
import { validateBaziInput } from '../../core/validators/baziValidator';
import { isValidSurname, surnameError } from '../../core/validators/surnameValidator';
import type { BaziInputErrors } from '../../core/validators/baziValidator';
import { useNaming } from '../../store/useNaming';
import type { Bazi, BaziAnalysis, BirthInfo, Gender, InputMode, PillarKey } from '../../types';

const BirthForm = lazy(() =>
  import('../../components/BirthForm').then((module) => ({
    default: module.BirthForm,
  })),
);

const BaziInput = lazy(() =>
  import('../../components/BaziInput').then((module) => ({
    default: module.BaziInput,
  })),
);

const BaziRitualOverlay = lazy(() =>
  import('../../components/BaziRitualOverlay').then((module) => ({
    default: module.BaziRitualOverlay,
  })),
);

const processSteps = [
  ['一', '青龙 · 启象', '录入信息', '出生信息或已知四柱', 'wood'],
  ['二', '朱雀 · 观局', '分析结构', '日主、月令与五行分布', 'fire'],
  ['三', '白虎 · 择字', '筛选汉字', '音形义与文化出处', 'metal'],
  ['四', '玄武 · 归藏', '获得名字', '查看可解释的评分构成', 'water'],
] as const;

export function HomePage() {
  const { state, dispatch, markInputEdited } = useNaming();
  const surnameId = useId();
  const navigate = useNavigate();
  const [draft, setDraft] = useState<{
    source: Bazi | undefined;
    values: ReturnType<typeof baziToInputValues>;
  }>();
  const baziValues = draft && draft.source === state.bazi
    ? draft.values
    : baziToInputValues(state.bazi);
  const birthFormKey = state.birthInfo
    ? `${state.birthInfo.lunarDate.year}-${state.birthInfo.lunarDate.month}-${state.birthInfo.lunarDate.isLeapMonth}-${state.birthInfo.lunarDate.day}-${state.birthInfo.hour}-${state.birthInfo.minute}-${state.birthInfo.location ?? ''}-${state.birthInfo.useTrueSolarTime ? 'tst' : 'cst'}-${state.birthInfo.longitude ?? ''}-${state.birthInfo.lateRatDayBoundary ?? 'midnight'}`
    : 'new';
  const [baziErrors, setBaziErrors] = useState<BaziInputErrors>({});
  const [formMessage, setFormMessage] = useState('');
  const [ritualPayload, setRitualPayload] = useState<{
    surname: string;
    bazi: Bazi;
    analysis: BaziAnalysis;
  } | null>(null);
  const celestial = useLiveCelestialTime();

  const finishRitual = useCallback(() => {
    setRitualPayload(null);
    navigate('/analysis', { state: { fromRitual: true } });
  }, [navigate]);

  const setInputMode = (inputMode: InputMode) => {
    dispatch({ type: 'SET_INPUT_MODE', payload: inputMode });
    setFormMessage('');
  };

  const setGender = (gender: Gender) => {
    dispatch({ type: 'SET_GENDER', payload: gender });
  };

  const updateBaziValue = (key: PillarKey, value: string) => {
    markInputEdited();
    const nextValues = { ...baziValues, [key]: value };
    if (key === 'year') {
      const yearPillar = parseJiaZi(value);
      const monthPillar = parseJiaZi(nextValues.month);
      if (yearPillar && monthPillar) {
        nextValues.month = `${resolveWuHuDunStem(yearPillar.stem, monthPillar.branch)}${monthPillar.branch}`;
      }
    } else if (key === 'day') {
      const dayPillar = parseJiaZi(value);
      const hourPillar = parseJiaZi(nextValues.hour);
      if (dayPillar && hourPillar) {
        const { standardStem, lateRatStem } = resolveWuShuDunStems(
          dayPillar.stem,
          hourPillar.branch,
        );
        if (hourPillar.stem !== standardStem && hourPillar.stem !== lateRatStem) {
          nextValues.hour = `${standardStem}${hourPillar.branch}`;
        }
      }
    }
    setDraft({ source: state.bazi, values: nextValues });
    setBaziErrors((current) => {
      const nextErrors = { ...current };
      delete nextErrors[key];
      if (key === 'year') delete nextErrors.month;
      if (key === 'day') delete nextErrors.hour;
      return nextErrors;
    });
    setFormMessage('');
  };

  const submitKnownBazi = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const normalizedSurname = state.surname.trim();
    const validation = validateBaziInput(baziValues);

    if (!isValidSurname(normalizedSurname)) {
      setFormMessage(surnameError);
      setBaziErrors(validation.isValid ? {} : validation.errors);
      return;
    }

    if (!validation.isValid) {
      setBaziErrors(validation.errors);
      const allFilled = Boolean(
        baziValues.year && baziValues.month && baziValues.day && baziValues.hour,
      );
      setFormMessage(
        allFilled
          ? '所选四柱不符合干支历法（五虎遁/五鼠遁），请按提示修正'
          : '请完成全部四柱选择后再提交',
      );
      return;
    }

    try {
      const { analyzeBazi } = await import('../../core/bazi/strengthAnalysis');
      registerBaziAnalyzer(analyzeBazi);
      const analysis = analyzeBazi(validation.bazi);
      dispatch({ type: 'SET_SURNAME', payload: normalizedSurname });
      dispatch({ type: 'CLEAR_BIRTH_RESULT' });
      dispatch({ type: 'SET_BAZI', payload: validation.bazi });
      dispatch({
        type: 'SET_ANALYSIS',
        payload: analysis,
      });
      dispatch({
        type: 'ADD_NAMING_HISTORY',
        payload: createNamingHistoryRecord({
          inputMode: 'bazi',
          surname: normalizedSurname,
          gender: state.gender,
          bazi: validation.bazi,
          analysis,
        }),
      });
      setBaziErrors({});
      setFormMessage('');
      setRitualPayload({
        surname: normalizedSurname,
        bazi: validation.bazi,
        analysis,
      });
    } catch (error: unknown) {
      setFormMessage(
        error instanceof Error ? error.message : '八字分析模块加载失败，请重试',
      );
    }
  };

  const submitBirthInfo = async (birthInfo: BirthInfo) => {
    const normalizedSurname = state.surname.trim();

    if (!isValidSurname(normalizedSurname)) {
      setFormMessage(surnameError);
      return;
    }

    try {
      const [{ calculateCalendarResult }, { analyzeBazi }] = await Promise.all([
        import('../../core/calendar/calendarEngine'),
        import('../../core/bazi/strengthAnalysis'),
      ]);
      registerBaziAnalyzer(analyzeBazi);
      const result = calculateCalendarResult(birthInfo);
      const analysis = analyzeBazi(result.bazi);
      dispatch({ type: 'SET_SURNAME', payload: normalizedSurname });
      dispatch({ type: 'SET_BIRTH_INFO', payload: birthInfo });
      dispatch({ type: 'SET_CALENDAR_RESULT', payload: result });
      dispatch({ type: 'SET_BAZI', payload: result.bazi });
      dispatch({
        type: 'SET_ANALYSIS',
        payload: analysis,
      });
      dispatch({
        type: 'ADD_NAMING_HISTORY',
        payload: createNamingHistoryRecord({
          inputMode: 'birth',
          surname: normalizedSurname,
          gender: state.gender,
          birthInfo,
          calendarResult: result,
          bazi: result.bazi,
          analysis,
        }),
      });
      setFormMessage('');
      setRitualPayload({
        surname: normalizedSurname,
        bazi: result.bazi,
        analysis,
      });
    } catch (error: unknown) {
      setFormMessage(
        error instanceof Error ? error.message : '农历自动排盘失败',
      );
    }
  };

  return (
    <>
      {ritualPayload ? (
        <Suspense fallback={null}>
          <BaziRitualOverlay
            analysis={ritualPayload.analysis}
            bazi={ritualPayload.bazi}
            onComplete={finishRitual}
            surname={ritualPayload.surname}
          />
        </Suspense>
      ) : null}

      <section className="hero pageWidth">
        <BaguaCompass activeBranch={celestial?.hourBranch} variant="hero" />
        <BigDipperConstellation />
        <span aria-hidden="true" className="daoistMarginalia">
          玄之又玄 · 众妙之门 · 顺应自然
        </span>
        <div className="heroCopy">
          <div className="heroDaoSeal" aria-hidden="true">
            <TaijiEmblem size={16} />
            <span>观象授时 · 依道寻名</span>
          </div>
          {celestial ? (
            <p className="celestialClock" aria-label="此刻干支天时">
              <strong>此刻天时</strong>
              <span>
                {celestial.yearGanZhi}年 · {celestial.monthGanZhi}月 · {celestial.dayGanZhi}日 · {celestial.hourGanZhi}时
              </span>
              <em>{celestial.solarTerm}</em>
            </p>
          ) : null}
          <p className="eyebrow">传统有据 · 判断有理 · 推荐有解</p>
          <h1>
            从一纸生辰，
            <span>寻一个有根的名字</span>
          </h1>
          <p className="heroLead">
            以天干地支、五行结构、汉字音形义与中华典籍为依据，提供透明、克制、可追溯的姓名推荐。
          </p>
          <div className="heroTrust">
            <span>确定性规则</span>
            <span>不上传出生数据</span>
            <span>不以缺失论吉凶</span>
          </div>
          <p aria-hidden="true" className="heroBaguaBar">
            <span>☰ 乾</span>
            <span>☱ 兑</span>
            <span>☲ 离</span>
            <span>☳ 震</span>
            <span>☴ 巽</span>
            <span>☵ 坎</span>
            <span>☶ 艮</span>
            <span>☷ 坤</span>
          </p>
        </div>

        <section className="namingPanel" aria-labelledby="naming-panel-title">
          <div className="panelHeading">
            <div>
              <p className="eyebrow">起名信息</p>
              <h2 id="naming-panel-title">为宝宝寻名</h2>
            </div>
            <span className="phaseTag">
              {state.inputMode === 'bazi' ? '手动四柱' : '自动排盘'}
            </span>
          </div>

          <div className="modeTabs" role="group" aria-label="起名方式">
            <button
              aria-pressed={state.inputMode === 'birth'}
              className={state.inputMode === 'birth' ? 'modeTab isActive' : 'modeTab'}
              onClick={() => setInputMode('birth')}
              type="button"
            >
              <span>生</span>
              通过出生信息
            </button>
            <button
              aria-pressed={state.inputMode === 'bazi'}
              className={state.inputMode === 'bazi' ? 'modeTab isActive' : 'modeTab'}
              onClick={() => setInputMode('bazi')}
              type="button"
            >
              <span>字</span>
              已知八字录入
            </button>
          </div>

          <div className="baseFields">
            <label className="formField" htmlFor={surnameId}>
              <span>姓氏</span>
              <input
                id={surnameId}
                onChange={(event) =>
                  dispatch({ type: 'SET_SURNAME', payload: event.target.value })
                }
                placeholder="如：陈"
                value={state.surname}
              />
            </label>

            <fieldset className="formField genderField">
              <legend>性别</legend>
              <div className="segmentedControl">
                <button
                  aria-pressed={state.gender === 'male'}
                  className={state.gender === 'male' ? 'isSelected' : ''}
                  onClick={() => setGender('male')}
                  type="button"
                >
                  男宝
                </button>
                <button
                  aria-pressed={state.gender === 'female'}
                  className={state.gender === 'female' ? 'isSelected' : ''}
                  onClick={() => setGender('female')}
                  type="button"
                >
                  女宝
                </button>
              </div>
            </fieldset>
          </div>

          {state.inputMode === 'birth' ? (
            <Suspense
              fallback={(
                <div className="modeBody" role="status">
                  正在加载农历排盘规则…
                </div>
              )}
            >
              <BirthForm
                key={birthFormKey}
                initialValue={state.birthInfo}
                onChange={() => { markInputEdited(); setFormMessage(''); }}
                onSubmit={submitBirthInfo}
                submitError={formMessage}
              />
            </Suspense>
          ) : (
            <form className="modeBody" noValidate onSubmit={(event) => { void submitKnownBazi(event); }}>
              <Suspense
                fallback={(
                  <div className="modeBody" role="status">
                    正在加载四柱录入组件…
                  </div>
                )}
              >
                <BaziInput
                  errors={baziErrors}
                  onChange={updateBaziValue}
                  values={baziValues}
                />
              </Suspense>
              <p className="baziGuide">
                选定年柱与日柱后，系统将自动按五虎遁、五鼠遁匹配合法月柱与时柱（兼容早晚子时口径），拦截历法上不存在的四柱组合。
              </p>
              {formMessage ? (
                <p className="formMessage" role="alert">
                  {formMessage}
                </p>
              ) : null}
              <button className="primaryButton" type="submit">
                生成八字并查看分析
              </button>
            </form>
          )}

          <p className="panelFootnote">
            {state.inputMode === 'bazi'
              ? '四柱仅在浏览器本地校验和保存，不会上传出生数据。'
              : '农历、节气、真太阳时与四柱均在浏览器本地计算，不会上传出生数据。'}
          </p>
        </section>
      </section>

      <section className="principleStrip">
        <div className="pageWidth principleGrid">
          <div>
            <span aria-hidden="true" className="principleGlyph">☰</span>
            <span className="principleNumber">乾</span>
            <small className="principleSub">天行有常 · 象数可循</small>
            <strong>规则确定</strong>
            <p>干支、节气与五行判断由本地规则完成。</p>
          </div>
          <div>
            <span aria-hidden="true" className="principleGlyph">☲</span>
            <span className="principleNumber">离</span>
            <small className="principleSub">虚明照鉴 · 八维明晰</small>
            <strong>解释透明</strong>
            <p>先看名字和读音，也可以比较八项评分。</p>
          </div>
          <div>
            <span aria-hidden="true" className="principleGlyph">☷</span>
            <span className="principleNumber">坤</span>
            <small className="principleSub">厚德载文 · 典籍有源</small>
            <strong>文化真实</strong>
            <p>有真实关联才展示典籍出处，不牵强附会。</p>
          </div>
        </div>
      </section>

      <div className="pageWidth sectionOrbDivider">
        <DaoistDivider label="道生一 · 一生二 · 二生三 · 三生万物" />
      </div>

      <section className="processSection pageWidth">
        <BaguaCompass variant="lower" />
        <div className="sectionHeading">
          <div>
            <p className="eyebrow">起名脉络 · 四象推演</p>
            <h2>从生辰到姓名，四步有迹可循</h2>
          </div>
          <Link className="textLink" to="/analysis">
            查看八字分析 →
          </Link>
        </div>
        <div className="processGrid">
          {processSteps.map(([number, symbol, title, description, phase]) => (
            <article className="processCard" data-phase={phase} key={number}>
              <div className="processCard__top">
                <span className="processCard__seal">{number}</span>
                <em className="processCard__symbol">{symbol}</em>
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
