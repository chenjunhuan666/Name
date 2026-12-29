// Run with playwright-cli run-code --filename=scripts/check-browser.js on a fresh local production preview.
async (page) => {
  const base = new URL(page.url());
  if (!['127.0.0.1', 'localhost'].includes(base.hostname) || base.pathname !== '/Name/') {
    throw new Error('请在独立浏览器会话中打开本机 /Name/ 生产预览。');
  }
  base.hash = '';
  const check = (value, message) => { if (!value) throw new Error(message); };
  const errors = [];
  const tab = async (init) => {
    const current = await page.context().newPage();
    current.on('pageerror', (error) => errors.push(error.message));
    if (init) await current.addInitScript(init);
    await current.goto(base.href);
    return current;
  };
  const names = async (current, surname) => {
    await current.getByPlaceholder('如：陈').fill(surname);
    await current.locator('nav a[href="#/names"]').click();
  };
  const cards = (current) => current.locator('.nameResultCard');
  const first = (current) => cards(current).first();
  const saved = (current) => current.locator('.favoriteButton[aria-pressed="true"]');
  const classic = (current, source) => current.locator('select:has(option[value="shijing"])').selectOption(source);
  const selected = (current, source) => current.waitForFunction((source) =>
    document.querySelectorAll('.nameResultCard').length === 30 &&
    window.batch?.length === 60 && window.batch.every((name) => name.classic?.source === source), source);
  const monitor = () => {
    window.jobs = 0;
    window.requests = [];
    window.details = 0;
    const get = IDBObjectStore.prototype.get;
    window.syncs = 0;
    IDBObjectStore.prototype.get = function (...args) {
      if (this.name === 'records') this.transaction.addEventListener('complete', () => {
        requestAnimationFrame(() => requestAnimationFrame(() => { window.syncs++; }));
      });
      return get.apply(this, args);
    };
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', ({ data }) => {
          if (data.result) {
            window.batch = data.result.names;
            window.visible = data.result.visibleNames.map(({ id }) => 'candidate-' + id);
            window.lastResult = data.id;
          }
        });
      }
      postMessage(request) {
        if (request.input) {
          window.jobs++;
          window.lastInput = request.input;
          const works = request.library?.classicWorks;
          window.requests.push({ id: request.id, generation: request.generationId, sentLibrary: !!request.library,
            chuci: works?.filter((work) => work.source === 'chuci').length,
            hasSong: works?.some((work) => work.source === 'songci') });
          if (window.pauseView && !request.library) {
            window.resumeView = () => {
              window.pauseView = false;
              delete window.resumeView;
              super.postMessage(request);
            };
            return;
          }
        }
        if (request.kind === 'detail') window.details++;
        super.postMessage(request);
      }
    };
  };

  // Run in a separate tab so the style selections don't change later fixtures.
  const styles = await tab(monitor);
  try {
    await names(styles, '陈');
    await first(styles).waitFor();
    check(await styles.locator('.nameSortControl option[value="element"]').isDisabled(), '缺少八字仍可按五行适配排序');
    await styles.locator('.characterFilters').getByRole('button', { name: '女宝', exact: true }).click();
    const group = styles.locator('.filterGroup').filter({ has: styles.getByText('风格', { exact: true }) });
    for (const style of ['中性', '简约', '大气', '书卷', '古典']) {
      await group.getByRole('button', { name: style, exact: true }).click();
      await styles.getByText('「' + style + '」按整名匹配。', { exact: false }).waitFor();
      await styles.waitForFunction(() => window.batch?.length >= 30 &&
        document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false');
      check(await cards(styles).count() === 30, style + ' 未填满第一页');
      check(await styles.evaluate(() => [...document.querySelectorAll('.characterCard strong')]
        .every((c) => window.batch.some((name) => name.givenName.includes(c.textContent)))), '本批用字与实际候选不同');
      check(!await styles.getByText('以下为按相同条件自由组合', { exact: false }).count(), style + ' 意外回退');
    }
    await styles.locator('.nameClassicReference q').first().waitFor();
    await first(styles).getByText('查看详情', { exact: false }).click();
    await styles.locator('.explanationMore summary').click();
    await styles.getByText('五行适配未评估。', { exact: true }).waitFor();
    await styles.getByRole('button', { name: '专业解释', exact: true }).click();
    await styles.getByText('未评估，基准分 70', { exact: false }).waitFor();
    await styles.getByText(/整名组合语义分为 \d+ 分/).first().waitFor();
    check(await styles.evaluate(() => window.batch.every((n) => n.semanticAssessment?.wholeMeaning &&
      n.scoreExplanations.meaning.includes(n.semanticAssessment.wholeMeaning))), '整名评分缺少对应的语义说明');
    check(!await styles.getByText('按当前八字五档倾向评估', { exact: false }).count(), '无八字仍显示个性化评分解释');
    await styles.getByRole('link', { name: '返回姓名推荐' }).click();
    await group.getByRole('button', { name: '自然', exact: true }).click();
    await styles.getByRole('button', { name: /查看候补整名/ }).click();
    const reserve = styles.locator('.reviewAlternatives .nameResultCard').first();
    const reserveId = await reserve.getAttribute('id');
    for (const back of ['history', 'link']) {
      await reserve.getByText('查看详情', { exact: false }).click();
      const link = styles.getByRole('link', { name: '返回姓名推荐' });
      await link.waitFor();
      if (back === 'history') await styles.goBack();
      else await link.click();
      await styles.waitForFunction((id) => document.activeElement?.id === id, reserveId);
    }
    await styles.getByRole('button', { name: '收起候补' }).click();
    check(await cards(styles).count() === 30, '候补返回后无法收起或影响主名单');
  } finally {
    await styles.close();
  }

  // Keep an unrelated package pending while selecting a source that has already arrived.
  const main = await tab(monitor);
  try {
    check(await main.evaluate(() => !performance.getEntriesByType('resource')
      .some(({ name }) => /recommendation\.worker|data\/classics|scoreWeights/.test(name))), '首页提前加载推荐语料');
    for (const invalid of ['AB', '䷀', '𠮷欧阳']) {
      await names(main, invalid);
      await main.getByText('请先填写姓氏').waitFor();
      check(await main.evaluate(() => window.jobs === 0), '非法姓氏进入计算');
      await main.getByText('返回首页填写').click();
    }
    await main.getByPlaceholder('如：陈').fill('𠮷田');
    check(await main.getByPlaceholder('如：陈').inputValue() === '𠮷田', '扩展区复姓被截断');

    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    let songRequested = false;
    await main.route('**/songci.json', async (route) => {
      songRequested = true;
      await blocked;
      await route.continue();
    });
    await names(main, '陈');
    await first(main).waitFor();
    check(await main.evaluate(() => window.batch.length === 60 && !window.batch.some((item) => item.classic)),
      '慢分包期间未及时展示完整普通批次');
    await classic(main, 'shijing');
    await selected(main, 'shijing');
    check(songRequested, '没有拦截宋词请求');
    release();
    await classic(main, 'none');
    await main.waitForFunction(() => window.batch?.some((name) => name.classic && name.classic.source !== 'shijing')
      && document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false');
    const before = await main.evaluate(() => window.jobs);
    const targetCard = cards(main).nth(19);
    const cardId = await targetCard.getAttribute('id');
    await targetCard.getByText('查看详情', { exact: false }).click();
    await main.locator('.conversationExamples dd').first().waitFor();
    check(await main.locator('.conversationExamples dd').count() === 4, '详情试读内容不完整');
    // Browser history reuses the list entry, unlike the explicit return link.
    for (let visit = 0; visit < 2; visit++) {
      await main.goBack();
      await main.waitForFunction((id) => document.activeElement?.id === id, cardId);
      await main.keyboard.press('Tab');
      check(await main.evaluate((id) => document.activeElement?.closest('.nameResultCard')?.id === id, cardId),
        '后退到推荐页后键盘焦点离开原卡片');
      await main.goForward();
      await main.locator('.conversationExamples dd').first().waitFor();
    }
    await main.locator('.pageActions a[href="#/names"]').click();
    await main.waitForFunction((id) => document.activeElement?.id === id, cardId);
    check(await main.evaluate(() => window.jobs) === before, '返回推荐页重复计算');
    check(await main.evaluate(() => !performance.getEntriesByType('resource')
      .some((entry) => entry.name.endsWith('.js') && !entry.name.includes('recommendation.worker-')
        && entry.decodedBodySize > 500000)), '主线程加载了大体积推荐脚本');

    // Fail a real IndexedDB transaction without disabling reads or another tab.
    await main.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'records' && window.failWrite) throw new DOMException('test', 'QuotaExceededError');
        return put.apply(this, args);
      };
      window.failWrite = true;
    });
    await first(main).locator('.favoriteButton').click();
    await main.getByRole('alert').filter({ hasText: '收藏失败' }).waitFor();
    check(await saved(main).count() === 0, '收藏写入失败仍显示已收藏');
    await main.evaluate(() => { window.failWrite = false; });
    const other = await tab(monitor);
    try {
      await names(other, '陈');
      await other.waitForFunction(() => window.batch?.some((item) => item.classic)
        && document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false');
      await Promise.all([first(main).locator('.favoriteButton').click(), cards(other).nth(1).locator('.favoriteButton').click()]);
      await Promise.all([saved(main).nth(1).waitFor(), saved(other).nth(1).waitFor()]);
      await main.evaluate(() => { window.failWrite = true; });
      await first(main).locator('.favoriteButton').click();
      await main.getByRole('alert').filter({ hasText: '取消收藏失败' }).waitFor();
      check(await saved(main).count() === 2, '失败的取消收藏改变了列表');
      await main.evaluate(() => { window.failWrite = false; });
      await first(main).locator('.favoriteButton').click();
      await saved(other).nth(1).waitFor({ state: 'detached' });
      await other.goto(base.href + '#/records');
      await other.reload();
      await other.locator('.localNameCard').first().waitFor();
      check(await other.locator('.localNameCard').count() === 1, '刷新后收藏不一致');
      await other.locator('.localNameCard a').first().click();
      await other.locator('.conversationExamples dd').first().waitFor();
      const professional = other.getByRole('button', { name: '专业解释' });
      await professional.click();
      const detailRequests = await other.evaluate(() => window.details);
      for (const trigger of ['focus', 'broadcast']) {
        const beforeSync = await other.evaluate((trigger) => {
          const count = window.syncs;
          if (trigger === 'focus') window.dispatchEvent(new Event('focus'));
          else {
            const channel = new BroadcastChannel('traditional-chinese-naming:v2');
            channel.postMessage(null);
            channel.close();
          }
          return count;
        }, trigger);
        await other.waitForFunction((count) => window.syncs > count, beforeSync);
        check(await professional.getAttribute('aria-pressed') === 'true', trigger + ' 同步重置了解释模式');
        check(await other.evaluate(() => window.details) === detailRequests, trigger + ' 同步重复请求详情');
      }
      const items = other.locator('.explanationPanel .explanationItem');
      const count = await items.count();
      await other.addInitScript(() => {
        window.Worker = class { constructor() { throw new Error('worker unavailable'); } };
      });
      await other.reload();
      await other.getByRole('alert').filter({ hasText: '后台无法运行' }).waitFor();
      check(await items.count() > 0, 'Worker 失败后未显示已保存的普通解释');
      await professional.click();
      check(count > 0 && await items.count() === count, 'Worker 失败后丢失专业解释');
    } finally {
      await other.close();
    }
  } finally {
    await main.close();
  }

  // Simulate an intermediary returning the old compact library for the new URL.
  const cached = await tab(monitor);
  try {
    let compactVersion;
    const fallbackVersions = [];
    await cached.route('**/runtime/recommended-characters.json*', async (route) => {
      compactVersion = new URL(route.request().url()).searchParams.get('v');
      const response = await route.fetch();
      const json = await response.json();
      for (const item of json) item.styleTags = ['明朗', '灵动'];
      await route.fulfill({ response, json });
    });
    await cached.route('**/data/characters/recommended-v2.json*', async (route) => {
      fallbackVersions.push(new URL(route.request().url()).searchParams.get('v'));
      await route.continue();
    });
    await names(cached, '陈');
    const styleFilter = cached.locator('.filterGroup--styles').filter({ has: cached.getByText('风格', { exact: true }) });
    await styleFilter.getByRole('button', { name: '自然', exact: true }).click();
    await cached.waitForFunction(() => window.lastInput?.filters.style === '自然' && window.batch?.length === 60 &&
      window.lastResult === window.requests.at(-1).id &&
      window.batch.every((name) => name.characters.every((item) => item.styleTags.includes('自然'))));
    check(/^[a-f0-9]{16}$/.test(compactVersion) && fallbackVersions.length === 1 &&
      fallbackVersions[0] === compactVersion, '旧版风格未按字库版本回退到完整字库');
    await first(cached).getByText('查看详情', { exact: false }).click();
    await cached.locator('.conversationExamples dd').first().waitFor();
    const tags = await cached.locator('.nameCharacterDetails footer').allTextContents();
    check(tags.length === 2 && tags.every((text) => text.includes('自然')), '详情未展示完整字库的风格');
  } finally {
    await cached.close();
  }

  // Reuse the saved 陈 favorite with a newer dictionary. Change each style so
  // the old snapshot cannot satisfy the assertion by coincidence.
  const refreshed = await tab(monitor);
  try {
    const styles = new Map();
    let release;
    const blocked = new Promise((resolve) => { release = resolve; });
    await refreshed.route('**/runtime/recommended-characters.json*', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const item of json) {
        item.styleTags = [item.styleTags.includes('书卷') ? '自然' : '书卷'];
        styles.set(item.char, item.styleTags[0]);
      }
      await blocked;
      await route.fulfill({ response, json });
    });
    await names(refreshed, '陈');
    const apply = refreshed.getByRole('button', { name: '参考收藏 · 1' });
    await apply.waitFor();
    check(await apply.isDisabled(), '字库未加载时可提前应用旧收藏风格');
    release();
    await apply.click();
    await refreshed.waitForFunction(() => window.lastInput?.filters.favoritePreference);
    const slots = await refreshed.evaluate(() => {
      const { first, last } = window.lastInput.filters.favoritePreference;
      return [first, last].map((slot) => [[...slot.characters.keys()][0], [...slot.styles.keys()]]);
    });
    check(slots.every(([char, tags]) => tags.length === 1 && tags[0] === styles.get(char)), '参考收藏沿用了旧版风格');
  } finally {
    await refreshed.close();
  }

  const shortcuts = await tab(monitor);
  try {
    await shortcuts.getByRole('button', { name: '女宝', exact: true }).click();
    await names(shortcuts, '陈');
    const include = shortcuts.getByLabel('包含字', { exact: true });
    const exclude = shortcuts.getByLabel('排除字', { exact: true });
    const full = '钰安宁悦欣雅婷芳华静思彤雪佳文雨';
    const keep = shortcuts.getByRole('button', { name: '保留“清”，排除“洁”' });
    await exclude.fill(full);
    await include.fill('清洁');
    await shortcuts.getByText('排除字已达上限', { exact: false }).first().waitFor();
    check(await keep.count() === 0 && await include.inputValue() === '清洁' && await exclude.inputValue() === full,
      '排除字已满时仍可挤掉已有条件');
    await exclude.fill(full.slice(0, -1));
    await keep.click();
    const expected = full.slice(0, -1) + '洁';
    check(await include.inputValue() === '清' && await exclude.inputValue() === expected, '保留单字时丢失排除字');
    await shortcuts.waitForFunction((excluded) => window.batch?.length > 0 &&
      document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false' &&
      window.batch.every(({ givenName }) => givenName.includes('清') && ![...givenName].some((c) => excluded.includes(c))),
    expected);

    // Exercise the monitor against a separate recommendation worker without changing the UI queue.
    const workerUrl = shortcuts.workers().find((worker) => worker.url().includes('recommendation.worker-')).url();
    await shortcuts.evaluate((url) => {
      const worker = new Worker(url, { type: 'module' });
      window.patchReplies = [];
      worker.onmessage = ({ data }) => {
        if (data.result) window.patchReplies.push(data.id);
        if (data.id === -3) worker.terminate();
      };
      const patches = [{ characters: [] }, { pronunciations: [] }, { classicWorks: [] }];
      patches.forEach((library, index) => {
        const id = -1 - index;
        worker.postMessage({ id, generationId: id, library, input: window.lastInput, sortBy: 'recommended', visibleLimit: 30 });
      });
    }, workerUrl);
    await shortcuts.waitForFunction(() => window.patchReplies.join() === '-1,-2,-3');
    check(await shortcuts.evaluate(() => {
      const [chars, readings, classics] = window.requests.filter(({ id }) => id < 0);
      return [chars, readings].every((job) => job.sentLibrary && job.chuci === undefined && job.hasSong === undefined)
        && classics.chuci === 0 && classics.hasSong === false;
    }), 'Worker 监控未区分省略典籍和清空典籍');
  } finally {
    await shortcuts.close();
  }

  // A partial library is still the active batch until an explicit retry or scope change.
  let ordinary;
  const partial = await tab(monitor);
  try {
    let failed = 0;
    let releaseFirst, releaseRetry, releaseManual;
    const initialDelay = new Promise((resolve) => { releaseFirst = resolve; });
    const returnDelay = new Promise((resolve) => { releaseRetry = resolve; });
    const manualDelay = new Promise((resolve) => { releaseManual = resolve; });
    await partial.route('**/songci.json', async (route) => {
      failed++;
      if (failed === 1) await initialDelay;
      if (failed === 2) await returnDelay;
      if (failed === 3) {
        await manualDelay;
        return route.fulfill({ status: 504 });
      }
      if (failed > 3) return route.continue();
      return route.fulfill({ status: failed === 1 ? 503 : 502 });
    });
    await names(partial, '陈');
    await first(partial).waitFor();
    await partial.getByLabel('排序方式').selectOption('score');
    await partial.waitForFunction(() => window.jobs === 2 && window.lastResult === window.requests.at(-1).id &&
      document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false');
    ordinary = await partial.evaluate(() => window.visible);
    releaseFirst();
    await partial.getByText(/部分典籍数据未加载/).waitFor();
    await partial.waitForFunction(() => window.batch?.some((item) => item.classic)
      && !document.body.innerText.includes('正在补充典籍')
      && document.querySelectorAll('.nameResultCard').length === 30);
    const original = await partial.evaluate(() => ({
      generation: window.requests.at(-1).generation,
      batch: window.batch.map(({ id, score }) => [id, score]),
      visible: window.visible,
      jobs: window.jobs,
    }));
    const target = original.visible.find((id) => !ordinary.includes(id));
    check(target, '未选到仅在典籍补充后进入前 30 的目标');
    await partial.locator('#' + target).getByText('查看详情', { exact: false }).click();
    await partial.locator('.conversationExamples dd').first().waitFor();
    await partial.locator('.pageActions a[href="#/names"]').click();
    await partial.waitForFunction((id) => document.activeElement?.id === id, target);
    check(await partial.evaluate(() => window.jobs) === original.jobs, '详情返回重复生成普通批次');
    releaseRetry();
    await partial.getByText(/部分典籍数据未加载.*502/).waitFor();
    check(await partial.evaluate((target) => document.activeElement?.id === target &&
      document.activeElement.getBoundingClientRect().top < window.innerHeight, target), '重试后丢失目标位置');
    check(await partial.evaluate(() => window.jobs) === original.jobs, '重试得到相同作品仍重复计算');
    const retryButton = partial.getByRole('button', { name: '重试典籍', exact: true });
    const manualRequest = partial.waitForRequest('**/songci.json');
    await retryButton.click();
    await manualRequest;
    await partial.getByRole('button', { name: '正在重试典籍…' }).waitFor();
    const unchanged = () => partial.evaluate(({ jobs, visible }) => window.jobs === jobs &&
      JSON.stringify([...document.querySelectorAll('.nameResultCard')].map((c) => c.id)) === JSON.stringify(visible),
    original);
    check(await unchanged(), '手动重试期间切回普通推荐');
    releaseManual();
    await partial.getByText(/部分典籍数据未加载.*504/).waitFor();
    check(await unchanged(), '手动重试失败后重复生成或更换了已有结果');
    for (const [label, value] of [['显示数量', '60'], ['排序方式', 'modern']]) {
      const before = await partial.evaluate(() => window.jobs);
      const oldCards = await partial.evaluate(() => {
        window.pauseView = true;
        return [...document.querySelectorAll('.nameResultCard')].map((card) => card.id);
      });
      await partial.getByLabel(label).selectOption(value);
      await partial.waitForFunction(() => !!window.resumeView);
      check(await partial.evaluate((ids) =>
        document.querySelector('.generatedNamesPanel')?.ariaBusy === 'true' &&
        document.querySelector('.nameResultGrid')?.inert &&
        document.body.innerText.includes('正在更新排序和显示数量') &&
        !document.body.innerText.includes('按「现代审美」分重排') &&
        JSON.stringify([...document.querySelectorAll('.nameResultCard')].map((c) => c.id)) === JSON.stringify(ids),
      oldCards), label + '更新期间误用了新排序的说明或旧卡片仍可操作');
      await partial.evaluate(() => window.resumeView());
      await partial.waitForFunction((before) => window.jobs > before && window.requests.at(-1).id === window.lastResult &&
        document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false' &&
        !document.querySelector('.nameResultGrid')?.inert && window.visible.length === 60 &&
        JSON.stringify([...document.querySelectorAll('.nameResultCard')].map((c) => c.id)) === JSON.stringify(window.visible), before);
      check(await partial.evaluate(({ before, original }) => window.jobs === before + 1 &&
        window.requests.at(-1).generation === original.generation && !window.requests.at(-1).sentLibrary &&
        JSON.stringify(window.batch.map(({ id, score }) => [id, score])) === JSON.stringify(original.batch),
      { before, original }), label + '变化导致重复生成或候选变化');
    }
    await partial.getByText(/按「现代审美」分重排/).waitFor();
    check(failed === 3, '详情返回后未后台重试或切换视图重复下载了失败分包');
    const jobs = await partial.evaluate(() => window.jobs);
    await retryButton.click();
    await partial.waitForFunction(() => window.requests.at(-1).hasSong && window.requests.at(-1).id === window.lastResult &&
      !document.body.innerText.includes('部分典籍数据未加载'));
    check(await partial.evaluate(() => window.jobs) === jobs + 1, '补齐分包后应只更新一次推荐');
  } finally {
    await partial.close();
  }

  // A different failure on return must not replace a useful batch with an empty library.
  const interrupted = await tab(monitor);
  try {
    let indexes = 0, release;
    const blocked = new Promise((resolve) => { release = resolve; });
    await interrupted.route('**/classics/index.json', async (route) => {
      if (++indexes === 2) {
        await blocked;
        return route.fulfill({ status: 503 });
      }
      if (indexes > 2) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      json.packages = json.packages.filter((item) => item.source !== 'songci');
      await route.fulfill({ response, json });
    });
    await names(interrupted, '陈');
    await interrupted.getByText(/部分典籍数据未加载/).waitFor();
    await interrupted.getByLabel('排序方式').selectOption('score');
    // Same surname and score sort as above. Require a real admission from
    // the enriched batch without depending on a particular model's ranking.
    await interrupted.waitForFunction(() => window.batch?.some((item) => item.classic) &&
      window.requests.at(-1).id === window.lastResult &&
      document.querySelector('.generatedNamesPanel')?.ariaBusy === 'false' &&
      document.querySelectorAll('.nameResultCard').length === 30);
    const target = await interrupted.evaluate((plain) => window.visible.find((id) => !plain.includes(id)), ordinary);
    check(target, '索引缺包后未选到仅在典籍补充后进入前 30 的目标');
    const before = await interrupted.evaluate(() => window.jobs);
    await interrupted.locator('#' + target).getByText('查看详情', { exact: false }).click();
    await interrupted.locator('.conversationExamples dd').first().waitFor();
    await interrupted.locator('.pageActions a[href="#/names"]').click();
    await interrupted.waitForFunction((id) => document.activeElement?.id === id, target);
    release();
    await interrupted.getByText(/部分典籍数据未加载.*索引加载失败.*503/).waitFor();
    check(await interrupted.evaluate(({ target, before }) => document.activeElement?.id === target &&
      window.jobs === before && window.batch.some((item) => item.classic), { target, before }),
    '索引重试失败导致详情返回的目标或已有典籍丢失');
    await interrupted.getByRole('button', { name: '重试典籍' }).click();
    await interrupted.waitForFunction(() => window.requests.at(-1).hasSong && window.requests.at(-1).id === window.lastResult);
    check(indexes === 3, '索引失败后未继续重试');
  } finally {
    await interrupted.close();
  }

  const damaged = await tab(monitor);
  try {
    await damaged.route('**/classics/index.json', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      delete json.packages.find(({ source }) => source === 'songci').path;
      await route.fulfill({ response, json });
    });
    await names(damaged, '陈');
    await classic(damaged, 'shijing');
    await selected(damaged, 'shijing');
    await classic(damaged, 'song');
    await damaged.getByText(/所选典籍暂不可用/).waitFor();
    check(await cards(damaged).count() === 0, '索引异常时混入其他典籍或普通推荐');
  } finally {
    await damaged.close();
  }

  for (const issue of ['missing', 'count', 'path']) {
    const skew = await tab(monitor);
    try {
      let repaired = false, indexes = 0, good = 0;
      await skew.route('**/classics/index.json', async (route) => {
        indexes++;
        if (repaired) return route.continue();
        const response = await route.fetch();
        const json = await response.json();
        if (issue === 'missing') json.packages = json.packages.filter(({ source }) => source !== 'shijing');
        else if (issue === 'path') json.packages.find(({ source }) => source === 'shijing').path = 'old-shijing.json';
        else json.packages.find(({ source }) => source === 'shijing').workCount++;
        await route.fulfill({ response, json });
      });
      await skew.route('**/old-shijing.json', (route) => route.fulfill({ status: 404 }));
      await skew.route('**/chuci.json', (route) => { good++; return route.continue(); });
      await names(skew, '陈');
      await skew.getByText(/部分典籍数据未加载/).waitFor();
      await classic(skew, 'shijing');
      await skew.getByText(/所选典籍暂不可用/).waitFor();
      check(await cards(skew).count() === 0, '索引异常时指定来源未严格筛选');
      const before = indexes;
      repaired = true;
      await skew.getByRole('button', { name: '重试典籍' }).click();
      await selected(skew, 'shijing');
      check(indexes === before + 1 && good === 1, '重试未刷新过期索引或重复下载有效分包');
    } finally {
      await skew.close();
    }
  }

  for (const switchEarly of [false, true]) {
    const versions = await tab(monitor);
    try {
      let fresh = false, downloads = 0, release;
      const blocked = new Promise((resolve) => { release = resolve; });
      await versions.route('**/classics/index.json', async (route) => {
        if (fresh) {
          await blocked;
          return route.continue();
        }
        const response = await route.fetch();
        const json = await response.json();
        json.packages = json.packages.filter((item) => item.source !== 'shijing');
        json.packages.find((item) => item.source === 'chuci').workCount = 1;
        await route.fulfill({ response, json });
      });
      await versions.route('**/chuci.json', async (route) => {
        downloads++;
        if (fresh) return route.continue();
        const response = await route.fetch();
        await route.fulfill({ response, json: (await response.json()).slice(0, 1) });
      });
      await names(versions, '陈');
      await versions.getByText(/部分典籍数据未加载/).waitFor();
      await classic(versions, 'chuci');
      await versions.waitForFunction(() => window.requests.at(-1)?.chuci === 1 &&
        window.requests.at(-1).id === window.lastResult && window.batch.every((item) => item.classic?.source === 'chuci'));
      await classic(versions, 'shijing');
      await versions.getByText(/所选典籍暂不可用/).waitFor();
      fresh = true;
      const requested = versions.waitForRequest('**/classics/index.json');
      await versions.getByRole('button', { name: '重试典籍' }).click();
      await requested;
      if (switchEarly) {
        // The old filter is already visible when the new index arrives.
        await classic(versions, 'chuci');
        await versions.waitForFunction(() => window.requests.at(-1)?.chuci === 1 &&
          document.querySelectorAll('.nameResultCard').length === window.visible.length && window.visible.length > 0);
        release();
      } else {
        release();
        await selected(versions, 'shijing');
        await classic(versions, 'none');
        await versions.waitForFunction(() => window.requests.at(-1)?.chuci === 65 &&
          window.requests.at(-1).id === window.lastResult);
        await classic(versions, 'chuci');
      }
      await selected(versions, 'chuci');
      check(downloads === 2 && await versions.evaluate(() => window.requests.at(-1).chuci === 65),
        '索引更新后跨筛选使用了旧版楚辞或重复下载了新版分包');
    } finally {
      await versions.close();
    }
  }

  // The first index fails. On retry a single work is malformed. Only its package should be fetched again.
  const recovery = await tab(monitor);
  try {
    let index = 0, bad = 0, good = 0;
    await recovery.route('**/classics/index.json', (route) =>
      ++index === 1 ? route.fulfill({ status: 503 }) : route.continue());
    await recovery.route('**/chuci.json', (route) => { good++; return route.continue(); });
    await recovery.route('**/shijing.json', async (route) => {
      if (++bad > 2) return route.continue();
      const response = await route.fetch();
      const json = await response.json();
      delete json[0].lines;
      await route.fulfill({ response, json });
    });
    await names(recovery, '陈');
    const retry = recovery.getByRole('button', { name: '重试典籍' });
    await retry.waitFor();
    await first(recovery).waitFor();
    await retry.click();
    await recovery.getByText(/部分典籍数据未加载/).waitFor();
    await recovery.waitForFunction(() => window.batch.some((item) => item.classic)
      && !window.batch.some((item) => item.classic?.source === 'shijing'));
    await classic(recovery, 'shijing');
    await recovery.getByText(/所选典籍暂不可用/).waitFor();
    check(await cards(recovery).count() === 0, '指定来源失败后不应显示普通候选');
    await retry.click();
    await selected(recovery, 'shijing');
    check(index === 2 && bad === 3 && good === 1, '重试时未复用成功分包');
  } finally {
    await recovery.close();
  }

  // Save a real session, then hold its next read until after the user edits the form.
  const saveSession = async (current, surname) => {
    await current.getByPlaceholder('如：陈').fill(surname);
    await current.getByLabel('历法', { exact: true }).selectOption('lunar');
    for (const field of ['农历月份', '农历日期', '出生小时', '出生分钟']) {
      await current.getByLabel(field).selectOption({ index: 1 });
    }
    await current.getByRole('button', { name: '自动排盘并查看分析' }).click();
    await current.waitForURL('**/#/analysis');
  };
  const seed = await tab();
  try {
    await saveSession(seed, '陈');
    // Preserve the same V2 backup a migrated browser would have retained.
    await seed.evaluate(() => new Promise((resolve, reject) => {
      const key = 'traditional-chinese-naming:v2';
      const open = indexedDB.open('traditional-chinese-naming', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const get = db.transaction('records').objectStore('records').get(key);
        get.onerror = () => reject(get.error);
        get.onsuccess = () => {
          db.close();
          if (JSON.parse(get.result)?.namingHistory[0]?.surname !== '陈') return reject(new Error('未保存测试记录'));
          localStorage.setItem(key, get.result);
          resolve();
        };
      };
    }));
  } finally {
    await seed.close();
  }
  const holdFirstRead = () => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== 'traditional-chinese-naming' || window.resume) return open.apply(this, args);
      const pending = {};
      window.deadline = performance.now() + 5200;
      window.resume = () => {
        const request = open.apply(this, args);
        Object.defineProperty(pending, 'result', { get: () => request.result });
        request.onsuccess = pending.onsuccess;
        request.onerror = pending.onerror;
      };
      return pending;
    };
  };
  const slow = await tab(holdFirstRead);
  try {
    await slow.getByText(/正在读取本地记录，可先填写/).waitFor();
    await slow.getByPlaceholder('如：陈').fill('欧阳');
    await slow.evaluate(() => window.resume());
    await slow.locator('.storageNotice').waitFor({ state: 'detached' });
    check(await slow.getByPlaceholder('如：陈').inputValue() === '欧阳', '迟到的历史覆盖输入');
    await slow.locator('nav a[href="#/records"]').click();
    const clear = slow.getByRole('button', { name: '清空起名记录' });
    await clear.waitFor();
    await slow.evaluate(() => {
      IDBObjectStore.prototype.put = () => { throw new DOMException('test', 'QuotaExceededError'); };
    });
    await clear.click();
    await slow.getByRole('alert').filter({ hasText: '清空记录失败' }).waitFor();
    check(await clear.isVisible(), '失败的清空操作删除了当前记录');
  } finally {
    await slow.close();
  }

  const cleared = await tab();
  try {
    await cleared.locator('nav a[href="#/records"]').click();
    await cleared.getByRole('button', { name: '清空起名记录' }).click();
    await cleared.getByText(/暂无起名记录/).waitFor();
  } finally {
    await cleared.close();
  }
  const timeout = await tab(holdFirstRead);
  try {
    await timeout.getByText(/本地记录读取失败/).waitFor();
    check(!await timeout.getByPlaceholder('如：陈').inputValue(), '超时恢复了已经清空的陈姓会话');
    await timeout.locator('nav a[href="#/records"]').click();
    check(await timeout.getByRole('button', { name: '清空起名记录' }).count() === 0, '读取失败仍可清空旧备份');
    await timeout.getByRole('button', { name: '重新读取' }).click();
    await timeout.locator('.storageNotice').waitFor({ state: 'detached' });
    check(await timeout.locator('.namingHistoryList article').count() === 0, '清空记录重新出现');
  } finally {
    await timeout.close();
  }
  const raced = await tab(holdFirstRead);
  try {
    await saveSession(raced, '张');
    await raced.locator('nav a[href="#/records"]').click();
    const row = raced.locator('.namingHistoryList h3');
    await row.filter({ hasText: '张姓' }).waitFor();
    await raced.waitForFunction(() => performance.now() > window.deadline);
    await raced.evaluate(() => window.resume());
    check(await row.count() === 1 && (await row.innerText()).includes('张姓') &&
      await raced.locator('.storageNotice').count() === 0, '迟到的超时覆盖了新写入的张姓记录');
    await raced.evaluate(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (...args) {
        IDBFactory.prototype.open = open;
        if (args[0] === 'traditional-chinese-naming') throw new DOMException('test', 'SecurityError');
        return open.apply(this, args);
      };
      window.dispatchEvent(new Event('focus'));
    });
    const retry = raced.getByRole('button', { name: '重新读取' });
    await retry.waitFor();
    const clear = raced.getByRole('button', { name: '清空起名记录' });
    check(await clear.isDisabled() && (await row.innerText()).includes('张姓'), '同步失败未保护已确认的记录');
    await retry.click();
    await raced.locator('.storageNotice').waitFor({ state: 'detached' });
    check(await clear.isEnabled() && (await row.innerText()).includes('张姓'), '重读后未恢复最新记录');
  } finally {
    await raced.close();
  }
  const retryRead = await tab(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      if (args[0] !== 'traditional-chinese-naming') return open.apply(this, args);
      IDBFactory.prototype.open = open;
      throw new DOMException('test', 'SecurityError');
    };
  });
  try {
    const retry = retryRead.getByRole('button', { name: '重新读取' });
    await retry.waitFor();
    await retry.click();
    await retryRead.locator('.storageNotice').waitFor({ state: 'detached' });
    check(await retryRead.getByPlaceholder('如：陈').inputValue() === '张', '重试没有恢复最新排盘会话');
  } finally {
    await retryRead.close();
  }
  // Suppress notifications only on the reader. The other tab really commits a
  // second history item before the user clicks clear on the outdated list.
  const writer = await tab();
  const stale = await tab(() => {
    window.BroadcastChannel = undefined;
    window.addEventListener('focus', (event) => event.stopImmediatePropagation(), true);
  });
  try {
    await stale.locator('nav a[href="#/records"]').click();
    const rows = stale.locator('.namingHistoryList h3');
    await rows.filter({ hasText: '张姓' }).waitFor();
    await saveSession(writer, '王');
    await writer.locator('nav a[href="#/records"]').click();
    await writer.locator('.namingHistoryList h3').filter({ hasText: '王姓' }).waitFor();
    check(await rows.count() === 1, '测试未保留过期列表');
    await stale.getByRole('button', { name: '清空起名记录' }).click();
    await stale.getByRole('alert').filter({ hasText: '未执行删除' }).waitFor();
    check(await rows.count() === 2, '操作冲突后未刷新最新列表');
    await stale.reload();
    await rows.filter({ hasText: '王姓' }).waitFor();
    check(await rows.count() === 2, '其他标签页写入的起名记录被误删');
  } finally {
    await writer.close();
    await stale.close();
  }
  // Inject one damaged view into the same IndexedDB as valid favorites and history.
  const damagedRecords = await tab();
  try {
    const inspect = (damage) => damagedRecords.evaluate((damage) => new Promise((resolve, reject) => {
      const key = 'traditional-chinese-naming:v2';
      const open = indexedDB.open('traditional-chinese-naming', 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('records', 'readwrite');
        const store = tx.objectStore('records');
        const get = store.get(key);
        let stats;
        tx.onabort = () => reject(tx.error);
        tx.oncomplete = () => resolve(stats);
        get.onsuccess = () => {
          const data = JSON.parse(get.result);
          stats = { favorites: data.favorites.length, history: data.namingHistory.length, views: data.recentViews.length,
            isolated: data.quarantine?.length,
            preserved: data.quarantine?.find((item) => item.category === 'recentViews')?.value?.viewedAt,
            radical: data.quarantine?.find((item) => item.category === 'favorites')?.value?.name.characters[0].radical };
          if (damage) {
            const damaged = structuredClone(data.favorites[0]);
            damaged.name.id = 'broken-favorite';
            damaged.name.characters[0].radical = { bad: true };
            data.favorites.unshift(damaged);
            data.recentViews.push({ viewedAt: 'broken-view' });
            store.put(JSON.stringify(data), key);
          }
        };
        db.close();
      };
    }), damage);
    const healthy = await inspect(true);
    await damagedRecords.goto(base.href + '#/records');
    await damagedRecords.reload();
    await damagedRecords.getByText(/已隔离 2 条异常记录/).waitFor();
    check(healthy.favorites > 0 && healthy.views > 0 && healthy.history > 0 &&
      await damagedRecords.locator('.localNameCard').count() === healthy.favorites &&
      await damagedRecords.locator('.namingHistoryList article').count() === healthy.history &&
      await damagedRecords.locator('.recentViewList a').count() === healthy.views, '损坏单条记录影响了有效内容');
    await damagedRecords.goto(base.href);
    await names(damagedRecords, '林');
    await first(damagedRecords).locator('.favoriteButton').click();
    await saved(damagedRecords).first().waitFor();
    await damagedRecords.reload();
    await damagedRecords.locator('nav a[href="#/records"]').click();
    await damagedRecords.getByText(/已隔离 2 条异常记录/).waitFor();
    const persisted = await inspect(false);
    check(persisted.favorites === healthy.favorites + 1 && persisted.views === healthy.views &&
      persisted.history === healthy.history && persisted.isolated === 2 && persisted.preserved === 'broken-view' &&
      persisted.radical?.bad === true,
    '后续写入未安全保留有效记录或隔离原值');
    await damagedRecords.locator('.localNameCard a').last().click();
    await damagedRecords.locator('.conversationExamples dd').first().waitFor();
    check(!await damagedRecords.getByText(/Unexpected Application Error/).count(), '异常部首影响有效收藏的详情');
  } finally {
    await damagedRecords.close();
  }
  check(!errors.length, errors.join('\n'));
  return 'PASS: whole-name styles, missing birth data, nested record isolation, stale dictionary fallback, refreshed favorite styles, partial worker patches, stale paths, cross-filter versions, stable retries, repeated detail return, exclusion limits, pending views and storage conflicts';
}
