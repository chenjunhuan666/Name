import { describe, expect, it } from 'vitest';
import { assessNameUsage, nameUsagePriority, nameUsageWarning } from './nameUsage';
import { languageCosts, readLanguage } from './languageContext';

describe('姓名连读', () => {
  it('只根据正文和姓名统计就能识别多类日常表达，保留有人名习惯的读法', () => {
    for (const given of ['清洁', '工资', '上班', '温度', '学校', '维修', '工作', '方向', '允许', '今天']) {
      expect(readLanguage('陈', given).givenPhrase, given).toBe(true);
      expect(nameUsagePriority('陈', given, []), given).toBe('skip');
      expect(nameUsagePriority('陈', given, [...given]), given).toBe('lower');
    }
    for (const given of ['雨洁', '婉清', '天明', '一帆', '海宁', '安宁', '宁静', '朝阳', '文静']) {
      expect(readLanguage('陈', given).givenPhrase, given).toBe(false);
      expect(nameUsagePriority('陈', given, []), given).toBe('normal');
    }
    const costs = (given: string) => languageCosts(readLanguage('陈', given), true, 0);
    expect(costs('明天').expression).toBeGreaterThan(costs('天明').expression);
  });

  it('例词与正文互相印证才增强避让，额外词义本身仅降低优先级', () => {
    expect(readLanguage('陈', '礼花')).toMatchObject({
      link: 0, unusualSense: true, alternative: true, givenPhrase: false,
    });
    for (const name of ['礼花', '龙舟', '波浪', '字典']) {
      expect(nameUsagePriority('陈', name, []), name).toBe('lower');
      expect(nameUsageWarning('陈', name)).toContain('单独成词');
    }
    expect(nameUsagePriority('陈', '花朵', [])).toBe('skip');
    expect(nameUsagePriority('陈', '花朵', ['花', '朵'])).toBe('lower');
    expect(nameUsagePriority('陈', '晴天', [])).toBe('lower');
    for (const given of ['浩淼', '晓岚', '安宁', '平安', '婉清', '雨洁', '思言', '思远', '书恒', '景初']) {
      expect(nameUsagePriority('陈', given, []), given).toBe('normal');
      expect(nameUsageWarning('陈', given)).toBeUndefined();
    }
  });

  it('从对话统计识别问候和口语，场景用语或单字高频不足以排除人名', () => {
    for (const given of ['早安', '晚安', '祝福', '可爱', '生日', '明天', '美好', '正好']) {
      expect(readLanguage('陈', given).dialogue.phrase, given).toBe(true);
      expect(nameUsagePriority('陈', given, [given[0]]), given).toBe('skip');
    }
    expect(nameUsageWarning('陈', '晚安')).toContain('聊天');
    const travel = readLanguage('王', '家有').dialogue;
    expect(travel.expression).toBeGreaterThan(0);
    expect(travel.phrase).toBe(false);
    for (const given of ['天明', '平安', '安宁', '朝阳', '可心']) {
      expect(readLanguage('陈', given).dialogue, given).toMatchObject({ phrase: false, expression: 0 });
      expect(nameUsagePriority('陈', given, []), given).toBe('normal');
    }
  });

  it('连姓成义时才调整口语读法，姓和名首字恰好成词时保持中性', () => {
    const boundary = (surname: string, given: string) => readLanguage(surname, given).dialogue.boundary;
    expect(boundary('白', '富美')).toBeGreaterThan(0);
    expect(boundary('陈', '富美')).toBe(0);
    expect(boundary('欧阳', '光明')).toBe(0);
    for (const name of ['夏天佑', '刘海宁', '周一帆', '关晓彤']) {
      expect(boundary(name[0], name.slice(1)), name).toBe(0);
      expect(nameUsagePriority(name[0], name.slice(1), []), name).toBe('normal');
    }
  });

  it('结合前后文区分完整表达和片段，不能把复姓末字当成单姓', () => {
    expect(readLanguage('杜', '鹃花')).toMatchObject({ fullPhrase: true, givenPhrase: false });
    expect(assessNameUsage('杜', '鹃花')).toMatchObject({ scope: 'fullName', text: '杜鹃花' });
    expect(nameUsageWarning('杜', '鹃花')).toContain('姓和名的分界');
    expect(nameUsageWarning('陈', '工资')).toContain('普通词语');
    expect(assessNameUsage('陈', '鹃花')).toBeUndefined();
    expect(readLanguage('欧阳', '光明')).toMatchObject({ prefix: 0, outer: 0 });
    expect(readLanguage('阳', '光明').prefix).toBeGreaterThan(0);
    expect(readLanguage('于', '中华').fullPhrase).toBe(false);
  });

  it('没见过完整搭配时仍能利用字位倾向，缺少单字数据时保持中性', () => {
    const reading = readLanguage('陈', '报平');
    expect(reading.link).toBe(0);
    expect(languageCosts(reading, false, 0).position).toBeGreaterThan(0);
    expect(languageCosts(readLanguage('陈', '冰妍'), false, 0).position).toBe(0);
    expect(languageCosts(readLanguage('欧阳', '𠀀𠀁'), false, 0)).toEqual({
      position: 0, expression: 0, boundary: 0,
    });
  });

  it('按原字序识别生活用语、固定事务和时间数量表达', () => {
    for (const word of ['清洁', '卫生', '保洁', '净化', '更新', '照明', '可乐', '开灯', '明天', '七点', '西站']) {
      expect(assessNameUsage('欧阳', word), word).toMatchObject({
        kind: 'phrase', scope: 'givenName', text: word,
      });
      expect(nameUsagePriority('欧阳', word, [word[0]])).toBe('skip');
    }
    expect(assessNameUsage('陈', '洁清')?.kind).toBe('repeated');
    expect(nameUsageWarning('陈', '清洁')).toContain('打扫卫生');
  });

  it('优先识别连姓才成立的词，保留相同的名字在其他姓氏下的读法', () => {
    for (const fullName of ['金银花', '白开水', '方程式', '高水平', '高海拔', '常青树', '向日葵']) {
      expect(assessNameUsage(' ' + fullName[0] + ' ', fullName.slice(1))).toMatchObject({
        kind: 'phrase', scope: 'fullName', text: fullName,
      });
    }
    expect(nameUsageWarning('金', '银花')).toContain('金银花');
    expect(assessNameUsage('陈', '银花')).toBeUndefined();
    expect(assessNameUsage('刘', '海宁')).toBeUndefined();
  });

  it('保留独立的人名读法，兼有日常含义的搭配仅降低优先级', () => {
    for (const name of ['婉清', '清扬', '清妍', '清和', '水清', '雅洁', '雨洁', '冰洁', '安宁', '宁静', '天明', '明朗', '一帆']) {
      expect(nameUsagePriority('陈', name, []), name).toBe('normal');
      expect(nameUsageWarning('陈', name)).toBeUndefined();
    }
    expect(nameUsagePriority('陈', '清秀', [])).toBe('lower');
    expect(nameUsagePriority('陈', '清洁', ['清', '清'])).toBe('skip');
    expect(nameUsagePriority('陈', '清洁', ['清', '宁'])).toBe('skip');
    expect(nameUsagePriority('陈', '清洁', ['洁', '清'])).toBe('lower');
  });

  it('避免姓尾与名首相邻重字，分开的位置不连带排除', () => {
    expect(nameUsagePriority('杜', '杜鹃', ['鹃'])).toBe('skip');
    expect(nameUsagePriority(' 欧阳 ', '阳明', [])).toBe('skip');
    expect(nameUsagePriority('欧阳', '明阳', [])).toBe('normal');
    expect(nameUsagePriority('杜', '杜鹃', ['杜', '鹃'])).toBe('lower');
    expect(nameUsageWarning('杜', '杜鹃')).toContain('叠字');
  });

  it('释义、正文、对话都支持的同音读法只作提醒，保留有稳定记录的人名', () => {
    const sounds = (a: string, b: string) => [{ pinyin: a }, { pinyin: b }];
    expect(nameUsageWarning('陈', '学升', sounds('xué', 'shēng'))).toContain('“学生”同音');
    expect(nameUsagePriority('陈', '学升', ['学'], sounds('xué', 'shēng'))).toBe('lower');
    expect(nameUsageWarning('陈', '可希', sounds('kě', 'xī'))).toContain('“可惜”同音');
    expect(nameUsageWarning('陈', '学升', sounds('xué', 'shèng'))).toBeUndefined();
    expect(nameUsageWarning('陈', '学升', [{ pinyin: 'xué' }, { pinyin: 'shēng', tone: 4 }])).toBeUndefined();
    expect(nameUsageWarning('陈', '学升')).toBeUndefined();
    expect(nameUsageWarning('陈', '正明', sounds('zhèng', 'míng'))).toBeUndefined();
    expect(nameUsageWarning('陈', '世真', sounds('shì', 'zhēn'))).toBeUndefined();
    expect(nameUsageWarning('陈', '思言', sounds('sī', 'yán'))).toBeUndefined();
  });

  it('从正文中重复出现的数量结构识别同音联想，只提醒原字序并核对声调', () => {
    const reading = [{ pinyin: 'bǎi' }, { pinyin: 'nián' }];
    expect(nameUsageWarning('陈', '柏年', reading)).toContain('“百年”同音');
    expect(nameUsagePriority('陈', '柏年', [], reading)).toBe('lower');
    expect(nameUsagePriority('陈', '柏年', ['柏', '年'], reading)).toBe('lower');
    expect(nameUsageWarning('陈', '柏年', [{ pinyin: 'bó' }, reading[1]])).toBeUndefined();
    expect(nameUsageWarning('陈', '年柏', [...reading].reverse())).toBeUndefined();
    expect(nameUsageWarning('陈', '柏宁', [reading[0], { pinyin: 'níng' }])).toBeUndefined();
    expect(nameUsagePriority('陈', '一帆', [])).toBe('normal');
  });

  it('只对特定的同声同调词降低优先级，声调不同或没有读音证据时不猜测', () => {
    const sounds = (a: string, b: string) => [{ pinyin: a }, { pinyin: b }];
    expect(nameUsagePriority('陈', '清杰', [], sounds('qīng', 'jié'))).toBe('lower');
    expect(nameUsageWarning('陈', '清杰', sounds('qīng', 'jié'))).toContain('“清洁”同音');
    expect(nameUsagePriority('陈', '晴洁', [], sounds('qíng', 'jié'))).toBe('normal');
    expect(nameUsagePriority('陈', '清杰', [])).toBe('normal');
    expect(nameUsagePriority('陈', '雨雯', [], sounds('yǔ', 'wén'))).toBe('normal');
    expect(nameUsagePriority('陈', '清洁', [], sounds('qīng', 'jié'))).toBe('skip');
  });
});
