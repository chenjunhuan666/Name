// Calibration uses disjoint surnames. Count spellings across all three gender
// settings, without storing any submitted names or usage history.
export const families = [...'丁万严乔于任余侯倪傅冯卢叶吕夏姚姜孟尹崔康廖彭戴方施杜柳毛江汪沈洪潘田白石秦程陆'];
export const styles = ['儒雅', '自然', '中性'];

export function summarizeExposure(samples) {
  const counts = Object.fromEntries(styles.map((s) => [s, {}]));
  for (const { style, baseline, reserve } of samples) {
    const tally = (name, column) => {
      const row = counts[style][name] ??= [0, 0];
      row[column]++;
    };
    for (const given of baseline) tally(given, 0);
    // Count high-quality alternatives as well. Otherwise the next most
    // common pair would simply inherit the first one's position.
    const ranked = reserve.map(({ given, modern, meaning, phonetic, theme, family, cadence, concern }, i) => ({
      given, priority: modern * 3 + Math.min(7, meaning - 90) * 1.25 + phonetic * 0.4 + theme * 3 +
        1.5 * Math.min(1.5, family) + cadence * 0.5 - (concern ? 20 : 0) - i * 0.1,
    }));
    for (const { given } of ranked.sort((a, b) => b.priority - a.priority).slice(0, 7)) tally(given, 1);
  }
  return counts;
}
