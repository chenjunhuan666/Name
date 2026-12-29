# 传统文化宝宝起名

基于 React、TypeScript 与本地确定性规则的静态宝宝起名网站。

## 推荐引擎概览

推荐页默认展示「日常搭配」，结合连姓读音、整名自然度、当代搭配与跨姓分布进行筛选与首屏精排，并支持切换「自由组合」、自定义八项评分权重、指定包含/排除字、收藏偏好参考及八类典籍 A/B/C 分级出处。

- 推荐计算与语料索引已独立运行于 Web Worker（逻辑代码与静态语料分包缓存），避免阻塞主线程。
- V24 的中性、简约、古典等风格按双字名判断。只填姓氏时，五行适配显示为未评估，综合分沿用 70 分基准。查看[九种风格的 V23 与 V24 实测对照](docs/naming-benchmark/reports/whole-styles-v24.md)。
- V25 在字义评分中加入字序、意象与连姓后的歧义。默认推荐也参考姓氏与两字的搭配、音调和收音。查看[九种风格的 V24 与 V25 对照及跨姓重合率](docs/naming-benchmark/reports/whole-meaning-v25.md)。
- V26 用释义、笔画、出处和实际搭配区分同姓的九种风格，同时考虑日常语感。查看[各风格的 V25 与 V26 前五对照、同姓跨风格及跨姓重合率](docs/naming-benchmark/reports/style-quality-v26.md)。
- V27 在日常搭配中复核前五名的语义和连读，强化默认、温润、古典的姓氏搭配，按当代实际用例补充双字名。查看[各风格的 V26 与 V27 前五对照及三十姓重合统计](docs/naming-benchmark/reports/first-choices-v27.md)。
- V28 在前五名中复核首选，结合两字释义辨别自然、儒雅和温润，按姓氏和用字位置区分中性推荐，并从已有女名样本补入搭配。查看[各风格的 V27 与 V28 前五对照及三十姓统计](docs/naming-benchmark/reports/style-imagery-v28.md)。
- V29 在前十名中复核前五和首选，减轻同姓跨风格首选重合，优先补足低分位置，温润更看重性情与感受。默认和中性沿用 V28 排序。查看[各风格的 V28 与 V29 前五对照及三十姓统计](docs/naming-benchmark/reports/style-order-v29.md)。
- V30 为古典风格补入有同序姓名记录和原句依据的搭配，比较出处、连姓试读及前五审美。查看[古典搭配与其他风格的 V29、V30 前五对照](docs/naming-benchmark/reports/classical-reading-v30.md)。
- V31 在古典前五中复核原句断词、人物与词语联想。姓名详情保留原文和出处等级，并注明提示依据。查看[三十姓各风格的 V30 与 V31 对照](docs/naming-benchmark/reports/classical-associations-v31.md)。
- V32 为儒雅、自然、中性补充候选搭配，在保留整名评分和读音间隔的前提下，减少反复占据前五的名字。查看[三十姓各风格的 V31 与 V32 对照](docs/naming-benchmark/reports/style-diversity-v32.md)。
- V33 统计首尾用字和搭配结构的重复程度，为中性补充有整名记录的候选。查看[三十姓各风格的 V32 与 V33 前五对照](docs/naming-benchmark/reports/style-structure-v33.md)和[真人盲选与答卷汇总方法](docs/recommendation-history.md#真人盲选)。
- V34 减少自然、温润的高频用字，复核中性前十。姓名推荐页支持先盲选再应用个人排序，原始分数保留。查看[三十姓各风格的 V33 与 V34 前五对照](docs/naming-benchmark/reports/style-preferences-v34.md)和[个人排序及离线验证方法](docs/recommendation-history.md#v34-个人盲选与三种风格复核)。
- V35 允许在姓名推荐页导入、导出个人偏好。自然、温润和中性增设独立的整名候补。查看[三十姓各风格的 V34 与 V35 前五对照](docs/naming-benchmark/reports/style-calibration-v35.md)和[偏好适用范围与候补规则](docs/recommendation-history.md#v35-个人偏好与整名候补)。
- V36 支持多轮个人盲选，分别显示高分但明确不选的名字和相对偏好。自然和温润会复核意象与跨风格重复。查看[三十姓各风格的 V35 与 V36 前五对照](docs/naming-benchmark/reports/style-distinction-v36.md)和[个人学习范围与验证方法](docs/recommendation-history.md#v36-个人偏好学习与风格区分)。
- 各版本（V1–V36）推荐策略细则、语料构建与对照实验数据已归档至 [`docs/recommendation-history.md`](docs/recommendation-history.md)。
- 历史版本回归核验仍可通过 `node scripts/check-recommendations.mjs --check-v<N>` 直接运行。

## 项目背景

当前已完成 Name V2 主计划：项目骨架、手动四柱录入、结构化旺衰证据、月令季节基础调候、五档起名倾向、2,160 个启用字的本地起名汉字库、确定性双字名生成、九类风格偏好及排除、音律与谐音规则、八类典籍 A/B/C 分级关联、农历出生信息自动排盘，以及浏览器本地收藏与历史记录。

自动排盘使用 `lunar-typescript@1.8.6` 在浏览器本地完成农历转公历、节气区间和四柱计算，支持 1901～2100 年、闰月、00:00～23:59 与十二时辰。计算默认采用中国标准时间和公历自然日换日，真太阳时关闭；出生地点只作记录。节气交接、23 时换日或真太阳时存在流派差异时，应在结果确认页核对，并可切换到手动四柱修正。

本地记录使用 IndexedDB 保存完整收藏姓名快照、最近 10 次起名会话和最近 12 个浏览姓名。新增、取消和清空操作在读写事务内应用到最新记录，其他同站点标签页随后刷新本地记录。首次打开时优先导入 `localStorage` 中的 `traditional-chinese-naming:v2`，缺少 V2 时从 `traditional-chinese-naming:v1` 逐条导入并保留迁移诊断。旧键的原始值保留。新记录保存 storage/data/rule/model 四类版本，V1 未版本化的快照标记为 `legacy-unversioned`，既有收藏分数沿用保存值。数据保存在当前浏览器，清理站点数据、使用无痕窗口或更换设备会影响记录的可用性。

V1 曾采用表层、藏干和月令固定权重；当前 V2 已改为月令、季节、通根、透干、生扶与克泄耗的结构化证据，并输出偏弱至偏旺五档结果。基础调候按月令另行给出寒暖燥湿方向，只在起名倾向中最多上调一档，不改变旺衰证据分。该工程模型不代表完整命理定论，也不会把“五行缺失”直接等同于“必须补入姓名”。

V3.1 已加入十神运行时：以日干为基准，按五行关系及阴阳同异映射年、月、时干和四柱地支的主气/中气/余气藏干；日干自身不额外输出比肩。十神结果具有独立 `ruleId` 和固定顺序，仅在分析页作为可折叠的传统结构解释，不参与旺衰、起名五行倾向、姓名候选或评分，也不输出性格、事业、婚姻、健康、吉凶等现实命运判断。

V3.2 姓名质量 Benchmark 已按用户确认的 `ai-only-v1` 口径完成：两份相互隔离的 AI 建议和第三次全量 AI 复核覆盖 300 条候选，TypeSafe 对 36 条语义边界提供概率辅助；数据按 180/60/60 冻结为 train / validation / holdout，V2 质量 baseline 和相对准入门槛均已生成。59 条姓名仍保留字音、识读或地域读法等事实缺口，并采用“没有明确硬风险证据则暂不拦截”的测试约定；这套代理标签不等价于人工审美共识、姓名安全或登记适用性。`FEATURES.benchmarkModel` 继续关闭，Phase 2 不切换生产生成或评分路径。

V3.3 候选检索已完成影子实现：字符 hard filter 与 include/exclude 强约束后，按五行、风格、性别倾向、常用度、典籍和探索标签确定性选取 320 字，保留 V2 Top-240 作为候选空间下限，再以每个第一字 Top-30 Beam 进入完整评分与多样性重排。开发集七项指标无退化，当前机器五场景总中位耗时由 `4715.80ms` 降至 `2906.73ms`，max-score regret 为 `0`，结果哈希稳定；正式 holdout 七项指标同样无退化，耗时由 `5330.01ms` 降至 `3099.31ms`，但六项核心质量指标没有达到冻结门槛要求的 `+0.0001` 严格改善。因此 `FEATURES.dynamicRetrieval` 继续为 `false`，生产仍走 V2；不得把性能改善解释为 V3 已获默认准入。

V3.4 排名质量阶段已完成语义角色、组合关系软信号、scorer 校准、多样性重排和确定性测试。train 仅用于尺度调参，validation 选择的方案使 NDCG@20 提升 `0.0071`、Pairwise Accuracy 提升 `0.0397`；随后另行冻结了与 V1 全部切分零姓名/语义组重叠的 60 条 `ai-only-v2` 独立 holdout，并只执行一次正式验收。正式结果的 Top-20 Recall 提升 `0.0666`，五场景总中位耗时由 V2 `4090.01ms` 降至 V4 `2847.81ms`，确定性通过；但 NDCG@20 下降 `0.0066`、Pairwise Accuracy 下降 `0.0231`，违反七项指标不得退化的门槛。因此 Phase 4 实施与验收已完成，但默认准入被拒绝；`FEATURES.benchmarkModel` 与 `FEATURES.dynamicRetrieval` 均继续为 `false`，生产仍走 V2，且不得再依据该 holdout 调参。

八字分析和姓名详情共用普通解释、专业解释两种视图。推荐引擎在候选入选后把本次评分明细交给解释层，页面只展示结果。两种模式共享整名自然度、姓与名的衔接、流行程度、辨识度与听写、日常称呼五项结论。普通解释侧重称呼和写法，专业解释展开自然度的调整依据、搭配样本、八项评分和实际权重。自然度沿用“现代审美”这一项，试读提示不额外计分。跨姓覆盖、同音写法、分期统计和补充样本分别说明，均不能换算成全国重名率。

收藏和最近浏览优先显示保存的解释。旧记录缺少明细时沿用已有分数，按可核对的读音、用字和现有样本补充说明，不反推历史打分或改写记录。八字专业解释保留日主、月令、藏干、旺衰证据、基础调候、十神、干支关系、规则与来源。可通过 `FEATURES.advancedExplanation` 切换旧视图。

V3.6 已完成推荐库与典籍文化层升级。2,160 个启用字按固定质量阈值分为 Core 492、Extended 1,029、Distinctive 639；本轮没有为追求 2,500～3,000 的方向性规模目标引入新来源、放宽门槛或批准新字。962 篇典籍全部具有主题、风格和适名度标签。另有 1,879 条 D 级单字原文证据，只能说明该字在对应原文出现，使用独立数据结构和加载入口，禁止作为“双字名字出自某典籍”的依据；A/B/C 双字关联规则保持不变。`pnpm run data:check:phase6` 会复核许可证门禁、审校闭合、受保护拒绝项、稳定重建和全部生成物哈希。

Phase 7 产品化已完成本地部分：独立历法参考案例、七个静态知识主题与 sitemap、算法/浏览器性能报告、axe 自动检查、键盘路径和 V1→V2 迁移回归均已落盘。知识页由 `prebuild` 稳定生成，入口为 `/Name/knowledge/`。当前浏览器方向性能目标尚未达到；Phase 7 改动也尚未 push，因此线上 Pages 仍不包含知识页与 sitemap，完整状态见 [`docs/releases/v3-plan.md`](docs/releases/v3-plan.md) 和 [`docs/releases/phase7-pages-acceptance.json`](docs/releases/phase7-pages-acceptance.json)。

汉字数据分为《通用规范汉字表》8105 字标准层和 `ai-chinese-naming` 转换得到的推荐层，并为可定位字头关联康熙索引。初始推荐层采用正向语义、起名适用度不低于 40、生僻等级不高于 2 且核心字段完整的记录；后续扩容必须经过固定证据、明确决策和受控导入。第二来源 `Chinese-Names-Corpus` 只为未命中硬拒绝的中性候选补充观察到的姓名使用证据，不覆盖语义、读音或同音风险；非规范字不进入运行候选。典籍库分包包含《诗经》《楚辞》《论语》《孟子》《周易》《庄子》、基础唐诗和宋词；来源分别登记 MIT、CC0-1.0 或 CC-BY-SA-4.0 许可。历法计算依赖 MIT 许可的 `lunar-typescript`。完整来源与许可见 `THIRD_PARTY_NOTICES.md`。

综合分权重集中在 `src/config/namingScore.ts`：五行方向 25%、字义与组合语义 20%、音律 15%、文化出处 15%、谐音安全 10%、现代审美 10%、字形与生僻度合计 5%。典籍关联分为 A 级原文连续、B 级同一分句按原顺序分别出现，以及只接受人工登记的 C 级同篇意象化用；不跨标点、不调换顺序、不自动编造 C 级出处。分数仅用于候选排序，不代表命运或吉凶。谐音检查覆盖完整姓名、名字两字、姓与首字的精确匹配，部分普通话近音作为软提示降分，常见网络负面词精确命中则进入硬过滤；不等同于方言或全部语境审查。

## 本地运行

```bash
pnpm install
pnpm run dev
```

## 验证

生产浏览器回归使用独立的本地预览和全新临时浏览器会话。先运行 `pnpm run build` 和 `pnpm run preview --host 127.0.0.1 --port 4173 --strictPort`，再在另一个终端执行以下命令。使用已安装的 Chrome，测试会在该临时会话中创建模拟起名记录，并注入慢请求、异常分包和存储写入失败。以脚本输出 `PASS` 为通过依据，执行完关闭会话。

```bash
npx --yes --package @playwright/cli@0.1.27 playwright-cli -s=name-check open http://127.0.0.1:4173/Name/ --browser=chrome
npx --yes --package @playwright/cli@0.1.27 playwright-cli -s=name-check run-code --filename=scripts/check-browser.js
npx --yes --package @playwright/cli@0.1.27 playwright-cli -s=name-check close
```

本地检查与离线评测命令如下。

```bash
pnpm run test
pnpm run lint
pnpm run typecheck
pnpm run runtime:check
pnpm run build
pnpm run notices:check
pnpm run benchmark:recommendation:check
pnpm run benchmark:recommendation:style-quality:check
pnpm run benchmark:recommendation:first-choices:check
pnpm run benchmark:recommendation:style-imagery:check
pnpm run benchmark:recommendation:style-order:check
pnpm run benchmark:recommendation:classical:check
pnpm run benchmark:recommendation:associations:check
pnpm run benchmark:recommendation:diversity:check
pnpm run benchmark:recommendation:exposure:check
pnpm run benchmark:recommendation:whole-meaning:check
pnpm run benchmark:recommendation:whole-styles:check
pnpm run data:manifest:v2:check
pnpm run data:check:naming-review-queue
pnpm run data:check:naming-benchmark
pnpm run benchmark:naming
pnpm run benchmark:v2:quality:check
pnpm run benchmark:v3:retrieval:check
pnpm run benchmark:v4:ranking:check
pnpm run data:check:naming-holdout-v2
pnpm run data:check:naming-holdout-v2-frozen
pnpm run benchmark:v4:ranking:holdout:check
pnpm run data:check:phase6
pnpm run knowledge:check
pnpm run audit:phase7:static
pnpm run benchmark:phase7
```

V2 冻结结果见 [`docs/releases/v2-baseline.md`](docs/releases/v2-baseline.md)，完整发布 JSON 清单由 `pnpm run data:manifest:v2` 稳定生成到 [`docs/releases/v2-artifact-manifest.json`](docs/releases/v2-artifact-manifest.json)。

## 重建汉字库与读音索引

先获取 `cicbyte/ai-chinese-naming` 仓库，再执行：

```bash
node scripts/build-character-library.mjs /path/to/ai-chinese-naming/src-tauri/data/dict.json
```

命令会同时生成 `public/data/characters/basic.json` 和 `public/data/characters/pronunciations.json`。

重建与批准导入共用[字音事实纠错](docs/character-pronunciation-corrections.md)：当前已将“茸”的来源 `rōng / 1` 纠正为运行时 `róng / 2`。固定审校证据保留原值；纠错不等于批准该字，来源出现未登记新值时会停止并要求复核。

V2 标准层与推荐层还需要两份独立的 8105 字转录、原始字典和康熙索引：

```bash
node scripts/build-character-libraries-v2.mjs /path/to/indexed-8105.txt /path/to/independent-8105.txt /path/to/ai-chinese-naming/src-tauri/data/dict.json
```

脚本会校验三级数量为 3500/3000/1605、两份转录逐字完全一致，并生成 `standard.json` 与 `recommended-v2.json`。

生成推荐字扩容审校队列执行：

```bash
node scripts/build-character-review-queue.mjs /path/to/ai-chinese-naming/src-tauri/data/dict.json
```

该命令只生成 `docs/recommended-character-review.json`。其中所有记录默认都是 `pending`，不会进入运行时推荐字库；需逐字核对含义、读音和实际起名适用性后显式批准，禁止为了达到数量目标批量启用。

首次建立“正向但低于生产阈值”的 83 字审校批次执行：

```bash
node scripts/init-character-review-batch.mjs
```

该初始化命令使用独占创建，不会覆盖已有审校结果。审校文件中的 `approved` 记录必须同时填写理由、人工确认的运行时释义 `approvedMeaning`、审校人和 UTC ISO-8601 时间；所有 `pending` 和 `rejected` 记录继续保持隔离。

2026-09-08 已按用户确认导入最后一字箐，首批 83 字收口：批准 20、拒绝 63、待审 0；当时推荐层 1,454 条、启用 1,453 字。该轮结果见[箐执行结果](docs/recommended-character-qing-review-2026-09-08.md#执行结果)，历史报告中的计数不代表当前状态。

2026-09-12 完成中性候选第二来源扩容：固定 `wainshine/Chinese-Names-Corpus` 的 commit、Apache-2.0 许可及三个输入哈希，按复姓优先规则解析 1,144,226 个全名。只重审原先唯一阻塞为“证据分不足”的候选，要求名字用字至少出现 5 次、补证后总分至少 70，批准并导入 204 字；280 个硬拒绝/明确拒绝与 334 个证据仍不足项均保持拒绝。该轮结束时推荐层 1,828 条、启用 1,827 字、重复 0；详见[第二来源审计](docs/recommended-character-second-source-audit-2026-09-12.md)。

同日完成第三来源完整审计：固定 `shunshi-ai/kangxi-mcp@fad0bdf7c34b0ec555edbb2af91db737825a4beb`（MIT）的现代释义、拼音、部首、笔画和五行数据，以 Unicode Unihan 17.0.0 核对单一普通话读音，并把姓名语料的现代 120 万全名与经过“前 200 高频姓氏 + 2～3 字全名”过滤的历史语料作为使用证据。846 个候选全部闭合为批准 175、拒绝 671、待审 0；既有硬拒绝不覆盖。当前推荐层 2,003 条、启用 2,002 字、重复 0。原计划“约 2,500～4,000”是逐步扩充目标，本轮固定来源穷尽后差 498 字，不以配额放宽语义和读音门禁；详见[第三来源审计](docs/recommended-character-third-source-audit-2026-09-12.md)及[总计划清单](docs/name-v2-remaining-plan-2026-09-08.md)。

第三来源落库后共 28 个测试文件、132 项测试，lint、typecheck、生产构建全部通过；审计报告与推荐库连续重跑哈希不变，批次重跑新增 0，`dist` 与源推荐库哈希一致。生产浏览器中第三来源批准字“旻”可生成 6 个候选，第三来源拒绝字“某”生成 0 个候选，控制台为 0 errors / 0 warnings。

2026-09-13 对第三来源中唯一拒绝理由为“未进入固定语义白名单”的 426 字完成一次性闭合审校；任何既有硬拒绝、读音或元数据问题均不覆盖。逐字决定为批准并导入 158 字、拒绝 268 字、待审 0；推荐层现为 2,161 条、启用 2,160 字、禁用 1 字、重复 0，距 2,500 字仍差 340 字。完整逐字释义、规则 ID、使用次数和拒绝理由见[第三来源补充语义审校](docs/recommended-character-third-source-supplement-2026-09-13.md)。

补充批次完成后共 32 个测试文件、148 项测试，lint、typecheck、生产构建和 `git diff --check HEAD` 均通过；批次稳定重跑新增 0、已导入 158，`dist` 与源推荐库 SHA-256 一致。测试还确认新增字“晞”可进入确定性姓名生成链路。

干支关系模块已于 2026-09-08 接入 `analyzeBazi().relations`，覆盖天干五合/有向生克与地支合冲会刑害破，保留柱位、解释及 ruleId；不参与旺衰评分或合化裁决。该段测试数量是当时快照，后续历法与 Golden Cases 回归均已完成。规则口径见[天干关系](docs/bazi-rules/11-stem-relations.md)及[地支关系](docs/bazi-rules/12-branch-relations.md)。

历法边界回归已新增 16 项测试，覆盖计划年份、春节/立春/惊蛰、换日、闰月及 CST 边界；该段测试数量是当时快照。预期属于固定依赖版本回归基线，不冒充独立历书验证；完整 Golden Cases 已在其后完成并纳入总验收，详见[历法测试说明](docs/calendar-boundary-regression.md)与[V2 总验收](docs/v2-acceptance-2026-09-09.md)。

为当前批次中仍为 `pending` 的记录生成完整词典事实表：

```bash
pnpm run data:build-pending-evidence-v2 /path/to/Unicode-17.0.0/Unihan_Readings.txt /path/to/CC-CEDICT/cedict_ts.u8
```

输出为[剩余候选词典证据](docs/recommended-character-pending-evidence-batch-01.md)及同名 JSON。脚本校验固定词典哈希、原始队列与批次证据，保留缺项、异读和声调差异，排除已批准/拒绝项。已保存报告是批准前 81 字快照，均有词典条目；“茸”的来源 `rōng` 与两份词典的 `róng / rong2` 不一致，运行时读音已纠正，后续审批拒绝其进入推荐层，不改原始证据。另外 80 字未触发读音或缺项提示，不代表适名性已通过。脚本不改变批准状态或运行时字库。

运行 `pnpm run data:build-pending-pairs-v2` 可生成[剩余候选组合检查](docs/recommended-character-pending-pairs-batch-01.md)及同名 JSON。已保存的是批准前 81 字与 1,435 个启用字的快照，两个位置共检查 232,470 个组合，语义/given 谐音规则合计淘汰 60 个；不是扩容后全量检查。报告保留完整命中、计数与每位置至多 3 个阅读样例；未命中规则不是人工自然度或适名性合格。审批改变后不能直接以旧词典报告运行该命令，脚本会因批次哈希不符而拒绝；若需重新生成，应先保留历史快照，再按新批次生成词典证据及组合报告。报告不执行批准，也不包含姓氏、偏好、综合评分或最终生成排序。

原剩余 81 字的[逐字审批提案](docs/recommended-character-decision-proposal-batch-01.md)已执行：批准 11 字及提案释义、默认排除 60 字、暂缓 10 字。暂缓名单为矜、髦、箐、銮、踔、鎏、苞、蹁、嬴、濂；未获新决定前保持隔离。

2026-09-08 的[剩余 10 字核查提案](docs/recommended-character-remaining-review-2026-09-08.md)已按用户确认执行六批准/三拒绝/一待审；完整验证状态见上文。另保存批准前 1,446 字推荐层的[28,920 个组合检查](docs/recommended-character-remaining-pairs-2026-09-08.json)，仅鎏芒命中淘汰；该旧扫描不覆盖新批准字符之间的新增组合或新释义导入，不等于全名安全。历史报告未覆盖重写。

首批最后一字见[箐的补充证据与审批提案](docs/recommended-character-qing-review-2026-09-08.md)：已批准 qìng/四声及“山间竹林”。批准前 2,904 组合检查保留为历史证据，不当作全名安全保证。

生成不改变最终决定的首批审校建议清单：

```bash
node scripts/build-character-review-guidance.mjs
```

该命令生成 JSON 与 Markdown 两份建议清单，将 83 字分为“建议保留进入独立复核”“建议拒绝”“需进一步核验”。建议仅依据固定来源中的简短释义、适用度、生僻度和风险标记，不能替代独立规范词典、真实姓名语料与人工判断，也不会修改审校批次。

对 19 个“建议保留进入独立复核”字符建立非绑定独立证据档案：

```bash
node scripts/build-character-independent-review.mjs /path/to/Unicode-17.0.0/Unihan_Readings.txt /path/to/ChineseNames/data-csv/givenname.csv
```

该命令固定核对 Unicode Unihan 17.0.0 的 `kDefinition`、`kMandarin`，以及 ChineseNames commit `dd948e738da42d22f5158877d359df359b190589` 的历史姓名字符覆盖，生成 `docs/recommended-character-independent-review-batch-01.json` 及 Markdown 版本。ChineseNames 仅限非商业研究使用，因此这里只保存逐字 present/absent 结论，不复制频次或评分，也不进入运行时和发布数据。“支持”只表示核心字义、读音和历史姓名语料三类证据一致，仍不等于人工批准。

对其中 9 个“独立证据支持”字符生成签署前适名性复核：

```bash
node scripts/build-character-suitability-review.mjs /path/to/CC-CEDICT/cedict_ts.u8
```

该命令固定校验 MDBG 2026-09-03 发布的 CC-CEDICT 解压文本 SHA-256，补齐多义项、异读和单字同音风险，再把每个候选字与当前 1,433 个启用推荐字按两个位置组成 2,866 个双字组合，执行项目现有 given-name 谐音规则检查。输出 `docs/recommended-character-suitability-review-batch-01.json` 及 Markdown 签署表；机器检查不覆盖姓氏、方言和人工自然度判断，也不会自动写入最终决定。

签署前扫描命中的 15 个具体危险组合已通过规则 `naming.homophone.review-batch-01` 固化到 `src/data/namingConstraints.ts`：13 个 `huì + 颀` 组合对应“晦气”，`莎弼`、`纱弼`对应高风险词。该字符级硬拦截与拼音谐音器并行生效，用于防止未来读音字段缺失或变化时重新放出已确认的危险组合；证据仍回指上述签署前复核 JSON。

人工逐字审校并同步更新批次计数后，执行批准记录导入门禁：

```bash
node scripts/import-approved-character-reviews.mjs /path/to/ai-chinese-naming/src-tauri/data/dict.json
```

导入器会重新核对队列 SHA-256、固定来源字典 SHA-256、逐字证据、决策计数和批准元数据，只把符合全部条件的 `approved` 记录转换并追加到 `recommended-v2.json`。运行时 `meanings.modern` 只使用审校人填写的 `approvedMeaning`，不会把固定来源的简短释义未经确认直接带入生产数据。没有批准记录时命令只完成校验，不写入推荐字库；同一批次重复执行保持幂等。

第二来源扩容使用固定的姓名性别语料、姓氏工作簿和许可文件：

```bash
pnpm run data:audit-second-source-v2 /path/to/Chinese_Names_Corpus_Gender（120W）.txt /path/to/Chinese_Family_Name（1k）.xlsx /path/to/Chinese-Names-Corpus/LICENSE
node scripts/import-approved-character-reviews.mjs /path/to/ai-chinese-naming/src-tauri/data/dict.json docs/recommended-character-review-batch-03-second-source.json
```

审计脚本先校验来源 commit 对应的三个 SHA-256，再按固定姓氏口径只累计名字部分，生成批次和聚合审计报告；仓库不保存原始全名。导入器把第二来源 commit 标记写入每个新增运行时记录，并保持重复执行幂等。该轮结束时合规来源支持启用 1,827 字，剩余缺口交由后续独立来源补证，不批量翻转拒绝项。

第三来源审计和受控导入使用固定 Kangxi、姓名语料与 Unihan 快照：

```bash
pnpm run data:audit-third-source-v2 /path/to/kangxi-mcp/packages/kangxi-core/data/chars.json.gz /path/to/kangxi-mcp/packages/kangxi-core/data/defs.json.gz /path/to/kangxi-mcp/LICENSE /path/to/Chinese_Names_Corpus_Gender（120W）.txt /path/to/Ancient_Names_Corpus（25W）.txt /path/to/Chinese_Family_Name（1k）.xlsx /path/to/Chinese-Names-Corpus/LICENSE /path/to/Unihan_Readings.txt --apply
```

脚本校验八个输入哈希；历史语料只接收姓氏工作簿前 200 行中的姓氏和 2～3 字全名，以排除长音译名。准入还要求规范字一二级、至少一份姓名语料出现 5 次、完整字典元数据、Unihan 单一读音一致及固定正向/中性运行时释义。审计决策为 175 批准、671 拒绝、0 待审；重复执行会重建同一批生成记录，不会累加或翻转既有硬拒绝。

## 重建基础典籍库

候选“颀、铖”的姓氏相关规则可离线复核：`pnpm run data:build-prefix-review-v2`。
输出为 `docs/recommended-character-prefix-review-batch-01.json/.md`，直接调用生产谐音算法，按运行时读音表的单字前缀分组扫描两个名字位置，并记录输入 SHA-256。
读音表不是姓氏专用字典；复姓、姓氏特殊读音、方言和自然度不在该扫描覆盖内。
泛用字库人工审批与具体全名检查分别进行，指定具体姓氏不是泛用字库审批的前置条件。


先获取 `chinese-poetry/chinese-poetry` 仓库，再执行：

```bash
node scripts/build-classic-library.mjs /path/to/chinese-poetry
```

命令会读取《诗经》《楚辞》、水墨唐诗和宋词三百首四个来源文件，校验各类篇数后生成 `public/data/classics/basic.json`。

V2 分包数据执行：

```bash
node scripts/build-classic-library-v2.mjs /path/to/chinese-poetry /path/to/chinese-classical-corpus/output/wujing/zhouyi.json /path/to/KR5c0126
```

运行时先读取 `public/data/classics/index.json`，再按索引加载可用分包。《周易》导入时固定校验 64 卦与 5 篇易传，并清除来源补录造成的重复屯卦；《庄子》固定校验 33 篇并移除数字化页码与来源标记。
