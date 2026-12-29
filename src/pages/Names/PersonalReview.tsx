import { useRef, useState, type ReactNode } from 'react';
import { personalOrder, startReview, type Choice, type Match } from '../../core/recommendation/personalOrder';
import { calibrate, mergeResponses, profileSchema, readProfile, recordChoices, replaceResponses,
  type Response, type ReviewScope } from '../../core/recommendation/preferenceCalibration';
import type { GeneratedName, NamingCharacter } from '../../types';
import './personalReview.css';

type Props = {
  enabled: boolean;
  names: GeneratedName[];
  characters: NamingCharacter[];
  alternatives: GeneratedName[];
  returningToAlternative: boolean;
  scope: ReviewScope;
  responses: Response[];
  onChange: (responses: Response[]) => void;
  children: (names: GeneratedName[]) => ReactNode;
};

export function PersonalReview({ enabled, names, characters, alternatives, returningToAlternative,
  scope, responses, onChange, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [cards, setCards] = useState<Match[]>([]);
  const [index, setIndex] = useState(0);
  const [notice, setNotice] = useState('');
  // The final worker response can add alternatives after the first render.
  const [expanded = returningToAlternative, setExpanded] = useState<boolean>();
  const [learn, setLearn] = useState(true);
  const file = useRef<HTMLInputElement>(null);
  if (!enabled || names.length < 2) return children(names);

  const current = cards[index];
  const result = personalOrder(names, cards);
  const { active, ordered, direct, matched, declined, reviewed, highDeclined, conflicts, questions, promoted } =
    calibrate(names, scope, responses, characters);
  const votes = recordChoices(scope, names, cards);
  const updated = mergeResponses(responses, votes);
  const preview = calibrate(names, scope, updated, learn ? characters : []);
  const count = Math.floor(Math.min(names.length, 10) / 2);
  const open = () => {
    const indices = names.map((_, i) => i);
    const seen = (i: number) => Number(reviewed.has(names[i].givenName));
    indices.sort((i, j) => seen(i) - seen(j));
    setCards(startReview(names.length).map(({ left, right }) => ({ left: indices[left], right: indices[right] })));
    setIndex(0);
    dialog.current?.showModal();
  };
  function vote(choice: Choice) {
    setCards(cards.map((card, i) => i === index ? { ...card, choice } : card));
    setIndex(index + 1);
  }
  function apply() {
    onChange(updated);
    setNotice('');
    dialog.current?.close();
  }
  function save() {
    const blob = new Blob([JSON.stringify({ schema: profileSchema, responses })], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = '取名个人偏好.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }
  async function load(input: File) {
    try {
      if (input.size > 1024 * 1024) throw Error();
      const next = readProfile(JSON.parse(await input.text()));
      if (responses.length && !window.confirm('导入会替换本页现有偏好，继续吗？')) return;
      onChange(next);
      setNotice(`已导入 ${next.length} 组选择，按姓氏、性别和风格分别应用。`);
    } catch {
      setNotice('无法读取偏好文件，请使用导出的个人偏好 JSON。原排序未变。');
    }
  }
  return (
    <>
      <div className="personalReviewBar">
        <button type="button" className="quietButton" onClick={open}>{active ? '继续盲选' : '按喜好盲选'}</button>
        <span role="status">{active ? `个人偏好命中 ${matched} 个名字，${declined.length} 个不选的名字放到末尾。原始分数保留。` :
          `先不看分数，比较 ${count} 组名字，再决定是否调整前 ${count * 2} 名。`}</span>
        {active && <button type="button" className="quietButton" onClick={() => {
          onChange(replaceResponses(responses, scope, [])); setNotice('');
        }}>恢复推荐顺序</button>}
        <button type="button" className="quietButton" onClick={() => file.current?.click()}>导入偏好</button>
        <input ref={file} type="file" hidden accept=".json,application/json" onChange={(event) => {
          const input = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (input) void load(input);
        }} />
        {responses.length > 0 && <button type="button" className="quietButton" onClick={save}>导出偏好</button>}
        {alternatives.length > 0 && <button type="button" className="quietButton" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>{expanded ? '收起候补' : `查看候补整名（${alternatives.length}）`}</button>}
        {notice && <span role="status">{notice}</span>}
        {active && <details className="preferenceSummary">
          <summary>本组偏好 · {questions} 题有明确反馈 · {highDeclined.length} 个高分未选</summary>
          {!!highDeclined.length && <p>在“都不选”中达到 95 分的名字有
            {highDeclined.map((n) => n.fullName + '（' + n.scoreBreakdown.modern + '）').join('、')}。</p>}
          <p>在本页可核对的二选一中，有 {conflicts.length} 次更偏好低分名字。四选一只记录你选中的名字。</p>
          <p>按本组反馈比较新名字的声调、拼音、笔画和风格，最多调整一位。明确选过的名字仍按你的选择排序。</p>
          {promoted.length ? <label>
            <input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />
            尝试提前显示{promoted.map((n) => scope.surname + n).join('、')}
          </label> : <p>目前没有足够依据调整其他名字。</p>}
        </details>}
      </div>
      {expanded && alternatives.length > 0 && <section className="reviewAlternatives" aria-label="候补整名">
        <h3>候补整名</h3>
        <p>从相同条件下另选的搭配，整名自然度至少 92 分、字义至少 90 分、音律至少 95 分。两份名单可能共用首字或读音。</p>
        {children(alternatives)}
        <h3>原推荐名单</h3>
      </section>}
      <dialog ref={dialog} className="personalReview" aria-labelledby="reviewTitle">
        <div className="reviewHeading">
          <h3 id="reviewTitle">{current ? '连姓读一遍，更喜欢哪一个？' : '你的盲选结果'}</h3>
          <button className="textLink" type="button" onClick={() => dialog.current?.close()}>关闭</button>
        </div>
        {current ? <>
          <p aria-live="polite">第 {index + 1} / {cards.length} 组</p>
          <div className="reviewPair">
            {(['left', 'right'] as const).map((side) => {
              const name = names[current[side]];
              return <button key={side} type="button" aria-pressed={current.choice === side} onClick={() => vote(side)}>
                {name.fullName}<small>{name.givenName}，我们走吧。</small>
              </button>;
            })}
          </div>
          <div className="reviewActions">
            <button className="quietButton" type="button" onClick={() => vote('tie')}>相当</button>
            <button className="quietButton" type="button" onClick={() => vote('neither')}>都不选</button>
            <button className="textLink" type="button" onClick={() => vote('skip')}>跳过</button>
          </div>
        </> : <>
          <p>选出了 {result.wins} 个名字，{result.neither} 组都不选。选中的名字优先，同档沿用原顺序。</p>
          {result.comparable > 0 ? <p>在明确选边且自然度分数不同的 {result.comparable} 组中，你有 {result.conflicts.length} 次更喜欢分数较低的名字。</p>
            : <p>目前没有可比较的分差。相当、都不选、跳过和同分不参与分数对照。</p>}
          {result.conflicts.map(({ preferred, other }) => <p key={preferred.id}>
            你选了 <strong>{preferred.fullName}（{preferred.scoreBreakdown.modern}）</strong>，另一项是 {other.fullName}（{other.scoreBreakdown.modern}）。
          </p>)}
          <p>调整后前 {count * 2} 名</p>
          <p className="reviewOrder">{preview.ordered.slice(0, count * 2).map((n) => n.fullName).join('、')}</p>
          <p>都不选的名字放到名单末尾。应用后累积本组选择，同一道题以最新回答为准。离开前可导出偏好。</p>
          {updated.length > 2000 && <p role="alert">偏好已满，请先导出并清理不再使用的选择。</p>}
          <div className="reviewActions">
            <button className="primaryButton" type="button" onClick={apply}
              disabled={updated.length > 2000 || (!result.wins && !result.neither)}>应用我的排序</button>
            <button className="quietButton" type="button" onClick={() => dialog.current?.close()}>暂不调整</button>
          </div>
        </>}
        {index > 0 && <button type="button" className="textLink" onClick={() => setIndex(index - 1)}>返回上一组</button>}
      </dialog>
      {children(active ? (learn ? ordered : direct) : names)}
    </>
  );
}
