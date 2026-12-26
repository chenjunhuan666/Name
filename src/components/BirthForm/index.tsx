import { useId, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  MAX_LUNAR_YEAR,
  MIN_LUNAR_YEAR,
  formatLunarDate,
  getGregorianDaysInMonth,
  getLunarMonthOptions,
  isLunarDateInChinaDST,
  lunarToSolarDate,
  solarToLunarDate,
} from '../../core/calendar/calendarEngine';
import {
  chinaDSTRange,
  formatSignedMinutes,
  isChinaDST,
} from '../../core/calendar/trueSolarTime';
import { COMMON_CITY_SUGGESTIONS, resolveChinaCityLocation } from '../../data/chinaCities';
import type { BirthInfo, LateRatDayBoundary } from '../../types';

interface BirthFormProps {
  initialValue?: BirthInfo;
  onChange?: () => void;
  onSubmit: (birthInfo: BirthInfo) => void;
  submitError?: string;
}

type FormCalendarType = 'solar' | 'lunar';

const yearOptions = Array.from(
  { length: MAX_LUNAR_YEAR - MIN_LUNAR_YEAR + 1 },
  (_, index) => MAX_LUNAR_YEAR - index,
);
const solarMonthOptions = Array.from({ length: 12 }, (_, index) => index + 1);
const hourOptions = Array.from({ length: 24 }, (_, hour) => hour);
const minuteOptions = Array.from({ length: 60 }, (_, minute) => minute);

function toMonthKey(month: number, isLeapMonth: boolean): string {
  return `${isLeapMonth ? 'leap-' : ''}${month}`;
}

function parseMonthKey(value: string) {
  const isLeapMonth = value.startsWith('leap-');
  const month = Number(value.replace('leap-', ''));
  return { month, isLeapMonth };
}

export function BirthForm({
  initialValue,
  onChange,
  onSubmit,
  submitError,
}: BirthFormProps) {
  const currentYear = new Date().getFullYear();
  const defaultYear = Math.min(
    Math.max(currentYear, MIN_LUNAR_YEAR),
    MAX_LUNAR_YEAR,
  );
  const initialSolar = useMemo(() => {
    if (!initialValue) return undefined;
    try {
      return lunarToSolarDate(initialValue.lunarDate);
    } catch {
      return undefined;
    }
  }, [initialValue]);

  // 新录入默认提供公历（方便直接按出生证明填写），已有记录默认保持原农历视图，均支持一键互转
  const [calendarType, setCalendarType] = useState<FormCalendarType>(
    initialValue ? 'lunar' : 'solar',
  );
  const [year, setYear] = useState(
    String(initialValue?.lunarDate.year ?? defaultYear),
  );
  const [monthKey, setMonthKey] = useState(() =>
    initialValue
      ? toMonthKey(
          initialValue.lunarDate.month,
          initialValue.lunarDate.isLeapMonth,
        )
      : '',
  );
  const [day, setDay] = useState(
    initialValue ? String(initialValue.lunarDate.day) : '',
  );

  const [solarYear, setSolarYear] = useState(
    String(initialSolar?.year ?? defaultYear),
  );
  const [solarMonth, setSolarMonth] = useState(
    initialSolar ? String(initialSolar.month) : '',
  );
  const [solarDay, setSolarDay] = useState(
    initialSolar ? String(initialSolar.day) : '',
  );

  const [hour, setHour] = useState(
    initialValue ? String(initialValue.hour) : '',
  );
  const [minute, setMinute] = useState(
    initialValue ? String(initialValue.minute) : '',
  );
  const [location, setLocation] = useState(initialValue?.location ?? '');
  const [useTrueSolarTime, setUseTrueSolarTime] = useState(
    Boolean(initialValue?.useTrueSolarTime),
  );
  const [manualSolarOverride, setManualSolarOverride] = useState(
    () => initialValue !== undefined,
  );
  const [lateRatDayBoundary, setLateRatDayBoundary] =
    useState<LateRatDayBoundary>(
      initialValue?.lateRatDayBoundary ?? 'midnight',
    );
  const [formError, setFormError] = useState('');
  const cityListId = useId();
  const matchedCity = useMemo(() => resolveChinaCityLocation(location), [location]);
  const showLateRatOption =
    hour === '23' ||
    (useTrueSolarTime &&
      (hour === '0' || hour === '1' || hour === '22' || hour === '23')) ||
    initialValue?.lateRatDayBoundary !== undefined;

  const convertedSolarToLunar = useMemo(() => {
    if (calendarType !== 'solar' || !solarMonth || !solarDay) {
      return { lunarDate: undefined, error: '' };
    }
    try {
      return {
        lunarDate: solarToLunarDate(
          Number(solarYear),
          Number(solarMonth),
          Number(solarDay),
        ),
        error: '',
      };
    } catch (error: unknown) {
      return {
        lunarDate: undefined,
        error: error instanceof Error ? error.message : '公历日期转换失败',
      };
    }
  }, [calendarType, solarYear, solarMonth, solarDay]);

  const dstNotice = useMemo(() => {
    if (calendarType === 'solar') {
      const numericYear = Number(solarYear);
      const range = chinaDSTRange(numericYear);
      if (!range) return null;
      if (solarMonth && solarDay) {
        const exactHit = isChinaDST(numericYear, Number(solarMonth), Number(solarDay));
        return exactHit ? { ...range, year: numericYear, exact: true } : null;
      }
      return { ...range, year: numericYear, exact: false };
    }

    const numericYear = Number(year);
    const range = chinaDSTRange(numericYear);
    if (!range) return null;
    if (monthKey && day) {
      const { month, isLeapMonth } = parseMonthKey(monthKey);
      const exactHit = isLunarDateInChinaDST({
        year: numericYear,
        month,
        day: Number(day),
        isLeapMonth,
      });
      return exactHit ? { ...range, year: numericYear, exact: true } : null;
    }
    return { ...range, year: numericYear, exact: false };
  }, [calendarType, solarYear, solarMonth, solarDay, year, monthKey, day]);

  const monthOptions = useMemo(
    () => getLunarMonthOptions(Number(year)),
    [year],
  );
  const selectedMonth = monthOptions.find(
    (option) =>
      toMonthKey(option.month, option.isLeapMonth) === monthKey,
  );
  const dayOptions = Array.from(
    { length: selectedMonth?.dayCount ?? 0 },
    (_, index) => index + 1,
  );
  const solarDayOptions = Array.from(
    {
      length: solarMonth
        ? getGregorianDaysInMonth(Number(solarYear), Number(solarMonth))
        : 0,
    },
    (_, index) => index + 1,
  );

  const reportChange = () => {
    setFormError('');
    onChange?.();
  };

  const handleCalendarSwitch = (nextType: FormCalendarType) => {
    if (nextType === calendarType) return;
    if (nextType === 'lunar' && solarMonth && solarDay) {
      try {
        const converted = solarToLunarDate(
          Number(solarYear),
          Number(solarMonth),
          Number(solarDay),
        );
        setYear(String(converted.year));
        setMonthKey(toMonthKey(converted.month, converted.isLeapMonth));
        setDay(String(converted.day));
      } catch {
        // 转换越界时保留目标历法当前值
      }
    } else if (nextType === 'solar' && monthKey && day) {
      try {
        const { month, isLeapMonth } = parseMonthKey(monthKey);
        const converted = lunarToSolarDate({
          year: Number(year),
          month,
          day: Number(day),
          isLeapMonth,
        });
        setSolarYear(String(converted.year));
        setSolarMonth(String(converted.month));
        setSolarDay(String(converted.day));
      } catch {
        // 转换异常时保留目标历法当前值
      }
    }
    setCalendarType(nextType);
    reportChange();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!hour || !minute) {
      setFormError('请完整选择出生日期和出生时间');
      return;
    }

    let finalLunarDate: BirthInfo['lunarDate'];
    if (calendarType === 'solar') {
      if (!solarMonth || !solarDay) {
        setFormError('请完整选择公历日期和出生时间');
        return;
      }
      if (convertedSolarToLunar.error || !convertedSolarToLunar.lunarDate) {
        setFormError(convertedSolarToLunar.error || '公历日期转换失败，请检查所选日期');
        return;
      }
      finalLunarDate = convertedSolarToLunar.lunarDate;
    } else {
      if (!monthKey || !day) {
        setFormError('请完整选择农历日期和出生时间');
        return;
      }
      const { month, isLeapMonth } = parseMonthKey(monthKey);
      finalLunarDate = {
        year: Number(year),
        month,
        day: Number(day),
        isLeapMonth,
      };
    }

    const trimmedLocation = location.trim() || undefined;
    if (useTrueSolarTime && !matchedCity) {
      setFormError('启用真太阳时校准时，请填写可识别的中国城市（如：深圳、北京、成都）');
      return;
    }
    onSubmit({
      calendar: 'lunar',
      lunarDate: finalLunarDate,
      hour: Number(hour),
      minute: Number(minute),
      location: trimmedLocation,
      ...(useTrueSolarTime && matchedCity
        ? { useTrueSolarTime: true, longitude: matchedCity.longitude }
        : {}),
      ...(lateRatDayBoundary === '23h' || showLateRatOption
        ? { lateRatDayBoundary }
        : {}),
    });
  };

  return (
    <form className="modeBody birthForm" noValidate onSubmit={submit}>
      <label className="formField">
        <span>历法（支持公历 / 农历互转）</span>
        <select
          aria-label="历法"
          onChange={(event) => handleCalendarSwitch(event.target.value as FormCalendarType)}
          value={calendarType}
        >
          <option value="solar">公历（阳历 · 出生证明常用）</option>
          <option value="lunar">农历（阴历 · 支持闰月）</option>
        </select>
      </label>

      <fieldset className="birthFieldset">
        <legend>{calendarType === 'solar' ? '出生日期（公历）' : '出生日期（农历）'}</legend>
        {calendarType === 'solar' ? (
          <>
            <div className="birthDateFields">
              <label className="formField">
                <span>年份</span>
                <select
                  aria-label="公历年份"
                  onChange={(event) => {
                    const nextYear = event.target.value;
                    setSolarYear(nextYear);
                    if (solarMonth && solarDay) {
                      const maxDays = getGregorianDaysInMonth(Number(nextYear), Number(solarMonth));
                      if (Number(solarDay) > maxDays) setSolarDay('');
                    }
                    reportChange();
                  }}
                  value={solarYear}
                >
                  {yearOptions.map((yearOption) => (
                    <option key={yearOption} value={yearOption}>
                      {yearOption} 年
                    </option>
                  ))}
                </select>
              </label>
              <label className="formField">
                <span>月份</span>
                <select
                  aria-label="公历月份"
                  onChange={(event) => {
                    const nextMonth = event.target.value;
                    setSolarMonth(nextMonth);
                    if (nextMonth && solarDay) {
                      const maxDays = getGregorianDaysInMonth(Number(solarYear), Number(nextMonth));
                      if (Number(solarDay) > maxDays) setSolarDay('');
                    } else if (!nextMonth) {
                      setSolarDay('');
                    }
                    reportChange();
                  }}
                  value={solarMonth}
                >
                  <option value="">请选择</option>
                  {solarMonthOptions.map((monthOption) => (
                    <option key={monthOption} value={monthOption}>
                      {monthOption} 月
                    </option>
                  ))}
                </select>
              </label>
              <label className="formField">
                <span>日期</span>
                <select
                  aria-label="公历日期"
                  disabled={!solarMonth}
                  onChange={(event) => {
                    setSolarDay(event.target.value);
                    reportChange();
                  }}
                  value={solarDay}
                >
                  <option value="">请选择</option>
                  {solarDayOptions.map((dayOption) => (
                    <option key={dayOption} value={dayOption}>
                      {dayOption} 日
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {convertedSolarToLunar.lunarDate ? (
              <p className="baziGuide" role="status">
                对应农历：{formatLunarDate(convertedSolarToLunar.lunarDate)}
              </p>
            ) : convertedSolarToLunar.error ? (
              <p className="formMessage" role="alert">
                {convertedSolarToLunar.error}
              </p>
            ) : null}
          </>
        ) : (
          <div className="birthDateFields">
            <label className="formField">
              <span>年份</span>
              <select
                aria-label="农历年份"
                onChange={(event) => {
                  setYear(event.target.value);
                  setMonthKey('');
                  setDay('');
                  reportChange();
                }}
                value={year}
              >
                {yearOptions.map((yearOption) => (
                  <option key={yearOption} value={yearOption}>
                    {yearOption} 年
                  </option>
                ))}
              </select>
            </label>
            <label className="formField">
              <span>月份</span>
              <select
                aria-label="农历月份"
                onChange={(event) => {
                  setMonthKey(event.target.value);
                  setDay('');
                  reportChange();
                }}
                value={monthKey}
              >
                <option value="">请选择</option>
                {monthOptions.map((option) => {
                  const value = toMonthKey(
                    option.month,
                    option.isLeapMonth,
                  );
                  return (
                    <option key={value} value={value}>
                      {option.label}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="formField">
              <span>日期</span>
              <select
                aria-label="农历日期"
                disabled={!selectedMonth}
                onChange={(event) => {
                  setDay(event.target.value);
                  reportChange();
                }}
                value={day}
              >
                <option value="">请选择</option>
                {dayOptions.map((dayOption) => (
                  <option key={dayOption} value={dayOption}>
                    {dayOption} 日
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </fieldset>

      <fieldset className="birthFieldset">
        <legend>出生时间（中国标准时间）</legend>
        <div className="birthTimeFields">
          <label className="formField">
            <span>小时</span>
            <select
              aria-label="出生小时"
              onChange={(event) => {
                setHour(event.target.value);
                reportChange();
              }}
              value={hour}
            >
              <option value="">请选择</option>
              {hourOptions.map((hourOption) => (
                <option key={hourOption} value={hourOption}>
                  {String(hourOption).padStart(2, '0')} 时
                </option>
              ))}
            </select>
          </label>
          <label className="formField">
            <span>分钟</span>
            <select
              aria-label="出生分钟"
              onChange={(event) => {
                setMinute(event.target.value);
                reportChange();
              }}
              value={minute}
            >
              <option value="">请选择</option>
              {minuteOptions.map((minuteOption) => (
                <option key={minuteOption} value={minuteOption}>
                  {String(minuteOption).padStart(2, '0')} 分
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      {showLateRatOption ? (
        <label className="formField">
          <span>晚子时换日口径（23:00–23:59 出生适用）</span>
          <select
            aria-label="晚子时换日口径"
            onChange={(event) => {
              setLateRatDayBoundary(event.target.value as LateRatDayBoundary);
              reportChange();
            }}
            value={lateRatDayBoundary}
          >
            <option value="midnight">
              00:00 午夜换日（传统早晚子时 · 日柱保留当天、时干按次日起）
            </option>
            <option value="23h">
              23:00 子初换日（大陆主流排盘 · 23:00 起日柱进入次日）
            </option>
          </select>
        </label>
      ) : null}

      <label className="formField birthLocationField">
        <span>出生地点（填写城市将自动开启真太阳时校准）</span>
        <input
          list={cityListId}
          maxLength={30}
          onChange={(event) => {
            const nextLocation = event.target.value;
            setLocation(nextLocation);
            const nextCity = resolveChinaCityLocation(nextLocation);
            if (!nextLocation.trim()) {
              setUseTrueSolarTime(false);
              setManualSolarOverride(false);
            } else if (!manualSolarOverride) {
              setUseTrueSolarTime(Boolean(nextCity));
            }
            reportChange();
          }}
          placeholder="如：深圳、北京、成都"
          value={location}
        />
        <datalist id={cityListId}>
          {COMMON_CITY_SUGGESTIONS.map((city) => (
            <option key={city} value={city} />
          ))}
        </datalist>
      </label>

      <label className="trueSolarToggle">
        <input
          checked={useTrueSolarTime}
          onChange={(event) => {
            setManualSolarOverride(true);
            setUseTrueSolarTime(event.target.checked);
            reportChange();
          }}
          type="checkbox"
        />
        <span>
          启用真太阳时校准（经度 + 均时差）
          {matchedCity ? (
            <em> · 已识别 {matchedCity.label}（东经 {matchedCity.longitude.toFixed(2)}°）</em>
          ) : useTrueSolarTime ? (
            <em> · 请输入国内城市名以获取经度</em>
          ) : null}
        </span>
      </label>

      {matchedCity && !useTrueSolarTime ? (
        <p className="baziGuide" role="status">
          提示：已填写出生地「{matchedCity.label}」（经度时差约{' '}
          {formatSignedMinutes((matchedCity.longitude - 120) * 4)}{' '}
          分），但当前未勾选真太阳时，排盘将直接按北京时间（东经 120°）计算。
        </p>
      ) : location.trim() && !matchedCity && !useTrueSolarTime ? (
        <p className="baziGuide" role="status">
          提示：未在内置国内省市经度表中匹配到「{location.trim()}」，当前将按北京时间排盘；如需启用真太阳时，可改填所属地级市（如：苏州、金华、佛山）。
        </p>
      ) : null}

      {dstNotice ? (
        <p className="baziGuide" role="status">
          {dstNotice.exact
            ? `提示：所选日期落在 ${dstNotice.year} 年中国大陆夏令时区间（公历 ${dstNotice.start} 至 ${dstNotice.end}），若出生记录为当年夏令时读数，请核对是否需提前 1 小时。`
            : `提示：${dstNotice.year} 年中国大陆在公历 ${dstNotice.start} 至 ${dstNotice.end} 实行夏令时，请留意是否落在夏令时区间内。`}
        </p>
      ) : null}

      <p className="baziGuide">
        {useTrueSolarTime
          ? '系统将先按出生地经度与 NOAA 均时差换算地方真太阳时，再按精确节气交接排四柱。'
          : '系统按中国标准时间与精确节气交接确定年柱和月柱，公历/农历自动同步换算；默认不启用真太阳时。'}
      </p>
      {formError || submitError ? (
        <p className="formMessage" role="alert">
          {formError || submitError}
        </p>
      ) : null}
      <button className="primaryButton" type="submit">
        自动排盘并查看分析
      </button>
    </form>
  );
}
