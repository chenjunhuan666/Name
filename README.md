# 传统文化宝宝起名

基于 React、TypeScript 与本地确定性规则的静态宝宝起名网站。

## 日常搭配与自由组合

推荐页默认展示「日常搭配」。五行起初选中「全部」，只取两字中较高的一档倾向作参考。手动选择某一行时才要求两个字都符合。切换「综合评分」只重排同一批候选。切换「自由组合」会重新选名，允许尝试语料中没有的搭配。

1. [构建脚本](scripts/build-name-pair-index.mjs) 沿用已登记的姓名语料、哈希和复姓拆分规则。只收录两个字都在启用字库内、出现至少 5 次的非叠字双字名，当前保留 36,439 组有序搭配。把每个搭配出现过的姓氏数量与两个字各自在首位和末位的使用频率对照。小样本限制加分，跨姓使用范围很广的组合也会适当靠后。性别标签占比达到 75% 才记录相应倾向，其余归入中性。
2. 样本较多的姓氏更容易包含只出现过一次的名字。脚本按同一双字名搭配过的姓氏数分组（1、2～3、4～7 等），再逐组估计每个姓使用某个首字或尾字的次数。某姓至少有 500 条双字名才参与比较。[姓氏统计](src/core/recommendation/surname-usage.json)覆盖 185 个姓，复姓按整体统计，仅推荐页加载。连读判断与推荐排序使用不同精度的统计，见下文。
3. [日常搭配](src/core/recommendation/everydayPairs.ts) 和[自由组合](src/core/recommendation/combinedNames.ts) 共用[候选筛选](src/core/recommendation/pairPool.ts)。自由组合减弱已有搭配的权重，给未收录的名字留出空间。[风格偏好](src/core/recommendation/everydayStyle.ts) 根据字库属性、常用搭配及其跨姓使用范围调整，取消了两组手选示例字和双字风格叠加奖励。指定典籍时先限定作品范围，再选取该范围内最强的出处。
4. [整批选择](src/core/recommendation/selectNames.ts) 先把音律、年代倾向和可选的少见搭配偏好计入优先级上限，再按需判断语义，交给 V2 生成器核验对应字序。每批只保留一个相同名首字的搭配，例如“陈冠宇”和“陈冠华”只选其一。复姓同样从姓后第一个字开始判断。只有入选的名字才占用首字和读音，其他候选可继续补位。用户指定的包含字允许重复。相同读音和倒序组合不重复入选，其他音节在选取时至少间隔 10 个位置、每批最多 3 次。按综合分等指标重排会改变间隔，首字仍然去重。没有符合条件的日常搭配时，页面明确提示改用相同条件自由组合。

### 自定义评分权重

在筛选区展开[评分权重](src/pages/Names/ScoreWeightPanel.tsx)，拖动滑块或输入八项占比。点击「应用权重」后重新选名并按综合分排序。合计不足或超过 100% 时按比例折算，以 0.5% 为单位分配余量。至少一项必须大于零。「恢复默认」同时恢复当前取名方式的默认排序。

[评分计算](src/core/scoreWeights.ts)沿用原始八项分数，综合分为加权平均值，保留一位小数。候选筛选阶段只对调高的维度增加偏好，按各项权重增量与距满分的差值调整，合计最多降低 5 点优先级。文化出处可通过典籍索引提前判断，其余维度在核验后参与比较。负面谐音、排除字、语义准入等限制始终有效。当前权重随本次筛选保留，刷新或更换起名对象后重置。收藏和最近浏览保存当时的权重与综合分，旧记录沿用默认权重。

### 同一批推荐中的相似意象

[日常搭配的相似度判断](src/core/recommendation/nameSimilarity.ts)把候选与最近 9 个已入选的名字比较。例如“思瑶”“奕璇”“佩琳”读音各异，但三个尾字的释义都有“美玉”。若“思瑶”和“奕璇”都已入选，“佩琳”会比只出现一个同义名字时再往后让 1 点。只调整本轮推荐优先级，不改变综合分。

- 分别比较首字的其他尾字、尾字的其他首字。扣除原组合及交换组合后，按搭配覆盖范围的平方根加权。对每个共同搭档取两侧权重的较小值，求和乘二，除以双方剩余总权重加 10。两个位置的相似度都超过 0.4 时，搭配习惯本身也能影响选择。
- 用释义中的共同概念、偏旁和语义角色比较意象，跨字位时减弱影响。自动选两个字时，意象相似度乘 1.5 后与搭配相似度取较大值，最多下调 1 点。仅有相同偏旁或风格标签不会触发意象扣分。
- 自动推荐当代风格的双字名时，另按完整释义词统计最近 9 个名字中的重复情况，不区分字位。同一个词在一个名字里只计一次。已出现一次时下调 1 点，出现在两个或更多不同名字里时下调 2 点。多个词以及其他相似度信号只取最大值。古典风格和限定典籍时只用原来的相似度比较。
- 指定一个字时仅比较另外一个字，指定两个字则不作调整。自由组合最终按综合分排序，选取时跳过这项相邻比较。

### 少见搭配优先

「生僻度」控制单字范围。「少见搭配优先」默认关闭，开启后，两种取名方式都在选取候选时参考[双字名的使用范围](src/core/recommendation/pairUsage.ts)。详情页始终显示统计，开启偏好或指定两个字时，列表也会展示。指定两个字时只作提示，不调整预览顺序。综合分和用户选定的排序方式保持不变。

- 按字序统计同一双字名搭配过多少个不同姓氏。只对超过全部收录搭配中位数的部分按对数降低优先级。当前中位数为 11。未收录时标为未知，按中位数两倍处理，避免鼓励生造组合。
- 以启用字库的普通话标音为准，两个字依次同音同调才视作同音写法。例如“思言”和“思妍”会互相提示，“思远”和“思源”声调不同。比较范围不受性别、排除字等筛选影响。只取使用范围最广的另一种写法，避免重复累计相同姓氏。两项合计最多降低 3 点推荐优先级。
- 统计基于固定姓名样本，不含地区或出生年份分布，不能推断某个完整姓名的同名人数或重名率。

### 年代感与整名搭配

[年代统计](scripts/build-name-era-profile.mjs)通过[公开报告的统计字段](scripts/lib/name-era-reports.mjs)对照两个时期。较早一组采用全国姓名报告中截至 1959 年、1960 年代和 1970 年代的数据。较近一组使用 2010 至 2019 年的常见名字以及 2020、2021 年新生儿的常用字与名字。另以晋江、宜宾 2025 年各 20 个新生儿常用字补充，两地各占半票。来源和链接见[第三方声明](THIRD_PARTY_NOTICES.md)。城市数据只代表当地，原始双字名搭配库没有出生年份。这项统计无法推断个人年龄或某年全国的姓名分布。

1. 双字名分首尾记录，单字不区分位置。每个字每个位置在同一时期最多一票，两期都有的证据相互抵消。报告中直接出现过的双字名不作为搭配边。运行时只查搭档分布，不按是否上榜给名字加分。
2. 在真实姓名的有序搭配中按跨姓范围的平方根加权。分别按字位和性别标签计算各时期搭档出现的基准比例。对观察值和期望值各加 6，比较两个时期的对数比。再看这些搭档常与哪些同位置的字搭配，扣除原路返回的那条边。两种估计平均后压缩到 −8 至 8 档，无依据时取 0。
3. [排序调整](src/core/recommendation/eraRanking.ts)偏好温和的当代倾向。首尾两字的档位相距较远时最多再降 0.45 点。自动选两个字时，另看首字通常接哪些尾字、尾字通常跟在哪些首字后面。计算两侧搭档的年代均值时排除当前搭配，按跨姓范围的平方根加权，再加入 6 份中性权重，减少少量样本的影响。
4. 一侧搭档的平均值低于 −0.5 档或高于 3 档时，该侧最多下调 0.5 点。两侧都有其他搭配时才比较均值差异，最多再降 0.5 点。这三项合计最多下调 1.5 点。指定一个字只比较另一个字本身，指定两字、选择古典风格或限定典籍时跳过年代判断。日常搭配与自由组合共用这项判断，不直接淘汰名字，不改变八项综合分。
5. [日常搭配加分](src/core/recommendation/pairFit.ts)只在未指定用字、未限定古典风格或典籍时做以下调整。覆盖 5 个姓氏时先扣回原加分的一半，到 10 个姓氏时这项扣减逐步归零。两侧都有其他搭配时，原加分超过 2 点的部分扣回四分之一。若两侧平均档位都小于 0 或都大于 3，再按倾向较弱的一侧折减，最多扣回原加分的 37.5%。不改变负向证据、性别匹配或同姓偏好。自由组合已经降低直接搭配的权重，跳过这几项调整。

完整读音还会和正文中反复出现的数量结构比较。同一末字须有至少三种其他数字开头的独立用例，只检查实际出现的组合。例如按字库标音，“柏年”与“百年”同音，会降低推荐优先级并提醒。多音字、方言和变调仍需家长自己连姓试读。

### 整名语义

[字序与搭配](src/core/recommendation/pairContext.ts) 分开统计首字和尾字。以“冰妍”为例，先看“冰”常接哪些尾字，再看惯用这些尾字的其他首字是否也常接“妍”。比较时从每条路径和预期次数中扣除“冰妍”本身。其他搭配按跨姓数量的平方根加权，每个字的权重再按所有搭档分摊，限制百搭字的影响。置信程度仍取决于不同搭档的数量。这项判断可以用于语料中没有的组合，不能单独决定一个名字是否入选。

简短释义用词不同，也可能在强调同一件事。例如“冠”的“冠军顶尖”和“雄”的“英雄、雄伟”没有共同用字，字典中对应的义项却都指向出众。[释义分组脚本](scripts/build-meaning-profile.mjs)从推荐字库提取双字释义，再用字库中出现的完整例词定位字典义项。两个释义若有共同用字，且至少两个字头都在同一义项中联用它们，可关联一次。排除在超过 20 个字头中出现的释义，只保留含 4 至 12 个字的组。运行时读取[分组和来源摘要](src/core/recommendation/meaning-profile.json)，无需手工维护姓名清单。

[搭配复核](src/core/recommendation/meaningContext.ts)排除候选的两个字，再看同组中谁能接在首字后、谁能放在尾字前。两边都有记录且涉及至少两个不同的搭档，才结合风格重合度调整排序。其他人名搭配越支持这两个字连用，调整越小。字义互补时跳过，与已有的字义重复扣分取较大值。仅在当代风格的自动推荐和单字补全中启用，选择古典风格、限定典籍或指定两个字时跳过。

选择男宝或女宝后，[双字搭配判断](src/core/recommendation/pairFit.ts)会复核只在 5 至 9 个姓氏中出现过的名字。先暂时去掉当前搭配，再看两个字各自在相应位置的其他搭档。若这些记录与所选倾向不符，则参考独立估计下调原分，覆盖的姓氏越多，调整越小。

只指定一个字时，若双字名在样本中至少 75% 的记录偏向另一性别，两种取名方式和回退都不再用它补足数量。中性和未收录的搭配不受这条限制。对于上述小样本，如果两个字在各自位置的倾向明显相反（平滑后的差值一方至少 0.5，另一方至多 −0.5），且从其他搭档推断出的关联度为负，则进一步降低优先级。选「全部」或指定两个字可跳过这些补全限制。

还会反过来检查两个字是否更常用于同一个位置。例如“婷”和“慧”都常接在类似的首字之后，直接排成“婷慧”的支持较弱。扣除当前组合后，如果两个字倾向于占据同一字位，又缺少直接搭配记录，就适当降低优先级。两个字各自常出现在跨姓使用很广的组合里，也需要看这两个字之间有没有独立的搭配依据。有稳定使用记录的组合会减轻字义相近带来的扣分。

[同姓用字判断](src/core/recommendation/pairContext.ts)分别统计名字首尾两处的实际次数与期望次数，两者各加 10 后取比值。

- 连读判断只使用本字的直接证据。比值达到 1.4 或不超过其倒数，且对应实际次数或期望次数至少为 10，记为强信号。达到随样本量变化的较低门槛时记为三分之一。
- 排序使用比值的以 2 为底的对数，按六分之一为一档，最多正负六档。实际次数和期望次数均低于 5 时保持中性，两者较大值在 5 到不足 10 之间时最多正负两档。
- 判断“思扬”时，先看该姓使用“思”作首字、“扬”作尾字的情况，再看“思”的其他尾字和“扬”的其他首字在该姓中的倾向。计算搭档均值时从分子、分母同时扣除“思扬”本身。其他搭配按覆盖姓氏数与收录下限之比的平方根加权，分母加 12，最多影响一档。搭档只传递一层，不能改变连读判断。
- 名字首字和尾字按 5 比 3 加权。完整字序已在至少 10 个姓氏中出现时，两处权重从 1.25、0.75 提至 2、1.2，同时放大正负两种倾向。出现整名意象重复或连读冲突时，按冲突程度抵消其中的加分。排序不会依据同姓统计直接淘汰名字。

[字义与全名](src/core/recommendation/nameContext.ts) 比较姓与名中两个字的释义、偏旁和意象。例如“林若溪”里树木与水相互呼应。“江泽源”中“泽”和“源”分别与江姓有搭配记录，但连起来水意密集，单字加分会被抵消。仅有相同偏旁时影响较小。以上判断只影响排序。页面从完整字库取姓氏释义，筛选名字用字不会改变姓氏的解释。缺少姓氏释义时跳过该项。

[语境统计](scripts/build-language-profile.mjs) 对照 965,530 条双字名和 51,364 条去重后的 [Common Voice 简体中文句子](https://github.com/common-voice/common-voice/tree/5c3af468d1480b984b585c29069efae1315c387c/server/data/zh-CN)。同一句里同一组合只计一次，标点会断开上下文。生成的 [统计文件](src/core/recommendation/language-profile.json) 只存来源、字位和转移强度，不保存个人全名或句子。页面运行时只使用本地数据。

[对话语料](scripts/lib/dialogue-corpus.mjs) 增加了 21,765 条去重的 CDial-GPT 闲聊发言和 33,478 条 CrossWOZ 用户发言。后者涉及问路、找餐馆、订酒店等场景。按对话遮盖标注的店名、地点、地址等信息，保留标点、遮盖位置和换人说话时的分界。相同发言跨来源去重，每段对话中同一组合只计一次。

[区分姓名和普通表达](src/core/recommendation/languageContext.ts) 时会比较三类证据。

- 每个字在正文与姓名首尾位置的相对频率。即便两个字从未一起出现，也能估计这类字序是否更常见于普通句子。缺少证据时保持中性。
- 两字相邻的频率超过随机相遇多少，以及在姓名和正文里各自多常和对方搭配。例如“清洁”也曾用于姓名，但在正文里，“洁”跟在“清”后面的比例高得多。
- 姓与首字、首字与尾字、姓与尾字隔一字的联系，以及相邻两字是否经常连着同一个前字或后字。比如“鹃花”在句子里常接在“杜”之后，换成别的姓不会因此一律排除。“夏天佑”也不会因为“夏天”能成词就直接落选。

[对话统计](scripts/lib/dialogue-profile.mjs) 将闲聊和生活场景分别与姓名比较。如果两个字经常出现在同一长句式里，会扣除最集中的上下文，再看剩余用法。例如判断“生日”时，会检查除了“生日快乐”之外还有多少用法。[连读判断](src/core/recommendation/dialogueContext.ts) 要求姓与名的三处联系出现在同一类对话里。连姓后才出现的口语联想只降低排序。单靠生活场景中的高频模板也不会排除名字。正文与对话指向同一问题时只取较强的一项。

[义项对照](scripts/lib/sense-profile.mjs) 只取现代释义中的完整双字例词。对姓名样本中不足 10 次的搭配，先去掉自身，再比较同一义项下的其他例词。至少有 3 个可比较的搭配、其中至多四分之一达到人名收录门槛，且释义与取名义缺少共同线索时，才认为这个义项较少用于取名。有额外释义或两个字的条目都举了这个例子时，适当降低优先级。例如“礼花”会靠后，“浩淼”的释义和取名义相符，保留正常顺序。只有正文也支持独立成词、姓名样本没有该搭配且字位或义项异常时，新增信号才会触发自动避让。明确指定两字时仍可预览。

[连读规则](src/core/recommendation/nameUsage.ts) 按字序检查完整姓名和名字两字。先看连姓后是否成词，再看名字本身。比如金姓会避开“银花”，其他姓氏可以保留这个搭配。“清洁”“晚安”会触发日常用语提示，“婉清”“雨洁”“平安”仍然可以推荐。规则不单独排除“清”或“洁”，也不因“刘海宁”的前两个字能成词就排除全名。

日常搭配、自由组合和自动回退都避开明确的常用表达，也会避开“杜杜鹃”这类姓尾和名首相邻重字的情况。兼有人名读法的搭配、与少量生活用词同音同调的名字降低入选优先级。两字都由用户指定时，页面显示「指定用字预览」，原有排除、典籍和负面谐音等条件仍然有效。遇到明显的日常联想或相邻重字，姓名卡片和详情会提示原因。点击卡片中的「保留、排除」按钮会留下一个指定字，并将另一个字追加到「排除字」中。可在筛选框直接撤销。排序只比较已入选的名字，八项综合分保持原口径。

同音判断与「少见搭配优先」共用带声调的读音索引。除已有提醒外，新推断的常用词必须同时出现在释义的完整例词、正文和对话中，且该词在姓名样本中至多出现 1 次。只对同一位置保留一个原字、另一字同音同调、名字覆盖不足 10 个姓氏的组合提示。例如“学升”会提示“学生”，“正明”有较多独立姓名记录，不因“证明”被降权。标音只代表字库中的单字读法，无法判断所有多音字和口语变调。

[自由组合](src/core/recommendation/combinedNames.ts) 通常按首字和尾字分别取最多 240 个字交叉组合。五行倾向等到组合后取两字中的较高档，避免分别选字时提前淘汰跨五行的搭配。指定一个字时尝试其与所有合格用字的两种字序。仅限定典籍时从对应作品的短语中选。选名阶段保留原有的字位、五行组合及典籍来源数量上限，通过核验的候选最多比较 60 个或请求数量的 3 倍，取较大值。入选后按原有综合分排序。条件较窄时结果可能少于展示上限。

书面句子多来自百科，闲聊和生活场景也有抽样偏差，不能穷尽口语、方言和流行语。统计证据较弱时只调整排序。保留部分常用表达、构词模式和同音提醒作为补充。调整时同时补充需要避开的例子和应当保留的相近名字，运行 `pnpm exec vitest run src/core/recommendation` 检查两种入口和回退路径。

### 参考收藏

在日常搭配里收藏名字后，点「参考收藏」即可用当前同姓收藏重新推荐。增减收藏不会自动重排当前列表。用「更新参考」重新采样，用「取消参考」恢复当前条件的默认推荐。切换性别或改用自由组合会结束本轮参考。

[收藏偏好](src/core/recommendation/favoritePreference.ts) 按双字名去重，分别统计首字和尾字的用字、声调与风格标签。每个位置最多增加 2 点推荐优先级，已参考的原名降低 4 点，让相似的其他名字有展示机会。指定用字、排除条件、典籍和谐音规则仍然有效。偏好不会写入综合分或姓名快照。参考名单与统计只保留在本轮内存中，原收藏仍按现有方式保存在浏览器本地。

### 推荐流程的维护

[筛选面板](src/pages/Names/NameFiltersPanel.tsx) 管理筛选交互，[推荐页数据逻辑](src/pages/Names/useNameRecommendations.ts) 同时加载字库、读音和典籍，并把筛选条件交给[推荐入口](src/core/recommendation/index.ts)。[搭配索引](src/core/recommendation/pairCatalog.ts) 只展开一次。典籍分组按本次加载的作品数组复用。切换显示数量或排序只影响当前结果的展示。

每个候选的优先级上限必须包含所有加分，后续语义、相似度和重复用字检查只能扣分或淘汰。只要未评估候选仍有可能追平当前最佳结果，就继续比较。相同优先级按语料索引原有顺序决胜。调整排序时，可运行下方测试，比对按需评估和全量评估的结果。

查看姓名详情再返回，当前筛选、排序和显示数量会保留。详情从页首开始，点击「返回姓名推荐」时定位到刚看过的卡片。筛选条件只放在内存里，刷新页面、重新录入四柱、切换起名对象或恢复历史记录时重置。

默认权重下的日常推荐顺序独立于八项综合分，未启用实验中的 V3 检索或排名模型。语料只反映该样本中的使用习惯，不能据此推算新生儿重名率或判断个人审美。普通开发和运行均使用仓库内的聚合索引，无需下载原始语料。重新构建和核对时，可将下列命令的 `--download` 换成本地固定版本的语料路径。

```bash
node scripts/build-name-pair-index.mjs --download
node scripts/build-name-pair-index.mjs --download --check
node scripts/build-name-era-profile.mjs --download
node scripts/build-name-era-profile.mjs --download --check
node scripts/build-meaning-profile.mjs --download
node scripts/build-meaning-profile.mjs --download --check
node scripts/check-name-era.mjs --download
node scripts/check-pair-affinity.mjs --download
node scripts/check-pair-affinity.mjs
node scripts/check-surname-preferences.mjs --download
node scripts/check-surname-preferences.mjs --download 3
node scripts/check-name-variety.mjs
node scripts/check-name-variety.mjs --expanded
node scripts/build-language-profile.mjs --download
node scripts/build-language-profile.mjs --download --check
node scripts/check-language-positions.mjs --download
node scripts/check-language-positions.mjs --download --dialogue
pnpm exec vitest run src/core/recommendation scripts/build-name-pair-index.test.mjs scripts/build-language-profile.test.mjs scripts/build-name-era-profile.test.mjs scripts/build-meaning-profile.test.mjs
```

[推荐列表检查](scripts/check-name-variety.mjs)对每组日常推荐前十名做两两比较。默认使用 12 个姓氏和第一组四柱，扩展检查使用另外 47 个姓氏和前三组四柱，均分别测试男女。

- 同批名字的用字释义中至少共享一个连续两字以上的完整词段就计一对，多个共同词段也只计一次。这项统计与排序共用释义来源，不能独立验证审美或覆盖所有近义表达。
- 在同一组四柱和性别下，检查不同姓氏的前十名。每个相同双字名每跨两个姓氏计一对，例如三个姓氏都推荐同一个名字就计三对。只衡量列表雷同程度，无法推算真实重名率。
- 另统计仅覆盖 5 至 9 个姓氏的搭配、首尾原始年代档位之和不高于 −2、两字均为最高档的出现次数，缺失档位按 0 计。

年代脚本的 `--download` 可替换为包含四份 UTF-8 网页的目录。文件名依次为 `national-2020.html`、`national-2021.html`、`jinjiang-2025.html`、`yibin-2025.html`。构建时核对抽取字段的 SHA-256，原始页面不随项目发布。更换双字搭配索引后需重建年代索引。

[年代方向检查](scripts/check-name-era.mjs)只用全国统计里的单字作参照。排除所有对照用字、双字名和倒序，比较 20 个较早年代常见双字名与两地报道提到的 26 个不同新生儿双字名。同性别的 256 次两两比较中，近期样本的方向值更高 252 次、持平 4 次。这些比较反复使用同一批名字，只能用来发现方向性错误。

给搭配对照脚本传入网页目录或 `--download` 时，每折同时从参考报告和搭配数据中排除留出的双字名与倒序，再重新估计年代倾向。加入两字年代差异后，交换尾字对照得分从 78.87% 变为 79.06%，再比较两侧其他搭档后为 79.29%。其中小样本依次为 75.96%、76.23%、76.44%。该实验用于调整参数，不能当作独立的审美验证。

两个语境脚本可将 `--download` 换成姓名文件路径和语料目录两个参数。目录中放入三个 Common Voice 中文文本。构建语境统计时还需放入 `chat-toy_train.txt`、`chat-toy_data.json`、`tour-train.json.zip` 和第三来源的 `defs.json.gz`。运行 `--dialogue` 对照实验时再加入 `chat-toy_valid.txt` 和 `tour-val.json.zip`。文件名映射与 SHA-256 见[对话读取脚本](scripts/lib/dialogue-corpus.mjs)和[现代释义来源](scripts/audit-third-source-character-expansion.mjs)，版本及许可见[来源声明](THIRD_PARTY_NOTICES.md)。

[搭配对照实验](scripts/check-pair-affinity.mjs) 在本地搭配索引上做五折交叉验证，同一对字的两个顺序放在同一折。每轮用其余四折估计搭配关系，再在留出的一折里挑选性别标签相同、跨姓数量同档的两组名字交换尾字。跳过交换后仍有记录的情况。比较原配与交换后的两组关联度之和，平局计半分。当前 17,053 组对照中，等权时得分 76.27%，加权后为 78.87%。其中 5 至 9 个姓氏的 10,769 组从 74.47% 提升到 75.96%。此实验只衡量能否识别样本原配，交换后的名字也可能自然。

[换姓对照实验](scripts/check-surname-preferences.mjs) 直接加载推荐层的 TypeScript 统计逻辑，在 Node 22.22.3 验证。将同一对字的两个顺序一起留出，使用剩余姓名重建统计。按性别标签和跨姓使用范围配对，比较原配与交换姓氏后的总分，排除交换后也有记录的情况。平局计半分。脚本默认留出第 2 组，依次传入 0 至 4 可复现全部五组。共 120,729 次比较，原有分档（withHints）与新分档加其他搭档（withOtherPartners）的得分分别为 64.96% 和 66.76%。原配胜、平、负从 76,538、3,776、40,415 变为 80,598、3、40,128。大部分变化来自平局减少。由于目标双字名已留出，该实验仅检查同姓偏好对未知搭配的泛化，无法验证已收录名字的权重、最终推荐顺序或审美。第 2 组参与过参数选择。

[字位对照实验](scripts/check-language-positions.mjs) 按名字两字分组、按去重后句子序号分别留出约五分之一。只比较训练时未见的姓名和正文片段，排除两个来源都出现过的搭配。另列一组只使用姓名样本里出现过的单字。实验只观察字位倾向的区分能力，不衡量双重含义、完整推荐准确率或个人审美。

加上 `--dialogue` 后使用两份对话验证集，剔除与训练发言重复的内容。在同一批姓名与对话片段间比较书面字位和加入对话后的字位。平局不算胜出。只用留出姓名中出现过的单字时，5,889 个双字名与 217 个对话片段逐一比较，姓名排在前面的比例从 88.2% 升至 93.6%。其中可能有训练对话里出现过的片段，脚本另报从未见过的组合。验证集不写入发布数据。

## 项目背景

当前已完成 Name V2 主计划：项目骨架、手动四柱录入、结构化旺衰证据、月令季节基础调候、五档起名倾向、2,160 个启用字的本地起名汉字库、确定性双字名生成、九类风格偏好及排除、音律与谐音规则、八类典籍 A/B/C 分级关联、农历出生信息自动排盘，以及浏览器本地收藏与历史记录。

自动排盘使用 `lunar-typescript@1.8.6` 在浏览器本地完成农历转公历、节气区间和四柱计算，支持 1901～2100 年、闰月、00:00～23:59 与十二时辰。计算默认采用中国标准时间和公历自然日换日，真太阳时关闭；出生地点只作记录。节气交接、23 时换日或真太阳时存在流派差异时，应在结果确认页核对，并可切换到手动四柱修正。

本地记录使用版本化 `localStorage` 保存完整收藏姓名快照、最近 10 次起名会话和最近 12 个浏览姓名。V3.0 的存储 schema 使用 `traditional-chinese-naming:v2`；首次读取会从旧 `traditional-chinese-naming:v1` 逐条迁移、回读核对，自动迁移不会删除或覆盖 V1 原始值。损坏单条会被隔离并写入迁移诊断，整体迁移失败时不会用空状态覆盖旧数据；显式恢复可通过 `restoreNamingDataFromV1()` 重新从保留值生成 V2。新记录保存 storage/data/rule/model 四类版本，旧快照标记为 `legacy-unversioned`，不会伪造历史模型版本或静默重算收藏分数。数据不会上传；清理站点数据、使用无痕窗口或更换设备仍会导致记录不可用，当前不提供账号或云同步。

V1 曾采用表层、藏干和月令固定权重；当前 V2 已改为月令、季节、通根、透干、生扶与克泄耗的结构化证据，并输出偏弱至偏旺五档结果。基础调候按月令另行给出寒暖燥湿方向，只在起名倾向中最多上调一档，不改变旺衰证据分。该工程模型不代表完整命理定论，也不会把“五行缺失”直接等同于“必须补入姓名”。

V3.1 已加入十神运行时：以日干为基准，按五行关系及阴阳同异映射年、月、时干和四柱地支的主气/中气/余气藏干；日干自身不额外输出比肩。十神结果具有独立 `ruleId` 和固定顺序，仅在分析页作为可折叠的传统结构解释，不参与旺衰、起名五行倾向、姓名候选或评分，也不输出性格、事业、婚姻、健康、吉凶等现实命运判断。

V3.2 姓名质量 Benchmark 已按用户确认的 `ai-only-v1` 口径完成：两份相互隔离的 AI 建议和第三次全量 AI 复核覆盖 300 条候选，TypeSafe 对 36 条语义边界提供概率辅助；数据按 180/60/60 冻结为 train / validation / holdout，V2 质量 baseline 和相对准入门槛均已生成。59 条姓名仍保留字音、识读或地域读法等事实缺口，并采用“没有明确硬风险证据则暂不拦截”的测试约定；这套代理标签不等价于人工审美共识、姓名安全或登记适用性。`FEATURES.benchmarkModel` 继续关闭，Phase 2 不切换生产生成或评分路径。

V3.3 候选检索已完成影子实现：字符 hard filter 与 include/exclude 强约束后，按五行、风格、性别倾向、常用度、典籍和探索标签确定性选取 320 字，保留 V2 Top-240 作为候选空间下限，再以每个第一字 Top-30 Beam 进入完整评分与多样性重排。开发集七项指标无退化，当前机器五场景总中位耗时由 `4715.80ms` 降至 `2906.73ms`，max-score regret 为 `0`，结果哈希稳定；正式 holdout 七项指标同样无退化，耗时由 `5330.01ms` 降至 `3099.31ms`，但六项核心质量指标没有达到冻结门槛要求的 `+0.0001` 严格改善。因此 `FEATURES.dynamicRetrieval` 继续为 `false`，生产仍走 V2；不得把性能改善解释为 V3 已获默认准入。

V3.4 排名质量阶段已完成语义角色、组合关系软信号、scorer 校准、多样性重排和确定性测试。train 仅用于尺度调参，validation 选择的方案使 NDCG@20 提升 `0.0071`、Pairwise Accuracy 提升 `0.0397`；随后另行冻结了与 V1 全部切分零姓名/语义组重叠的 60 条 `ai-only-v2` 独立 holdout，并只执行一次正式验收。正式结果的 Top-20 Recall 提升 `0.0666`，五场景总中位耗时由 V2 `4090.01ms` 降至 V4 `2847.81ms`，确定性通过；但 NDCG@20 下降 `0.0066`、Pairwise Accuracy 下降 `0.0231`，违反七项指标不得退化的门槛。因此 Phase 4 实施与验收已完成，但默认准入被拒绝；`FEATURES.benchmarkModel` 与 `FEATURES.dynamicRetrieval` 均继续为 `false`，生产仍走 V2，且不得再依据该 holdout 调参。

V3.5 已启用统一的专业解释层：八字分析和姓名详情都由 core 输出 `ExplanationItem[]`，页面只负责在“普通解释”和“专业解释”之间切换及展示。普通模式概括结构、五行方向、组合意义、音律、谐音与典籍关联；专业模式展开日主、月令、藏干、旺衰证据、基础调候、十神、干支关系、规则 ID、参考来源及姓名八项评分。解释是现有分析与分数的只读视图，不重新计算或改变旺衰、候选、评分、排序和本地存储；旧收藏缺少解释字段时按已保存快照即时生成。将 `FEATURES.advancedExplanation` 设为 `false` 可恢复原页面。解释不输出性格、事业、婚姻、健康、吉凶或现实命运判断。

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

```bash
pnpm run test
pnpm run lint
pnpm run typecheck
pnpm run build
pnpm run notices:check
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
