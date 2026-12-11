# 玄枢 · XuanShu v.0.1.0

**本地优先、独立实现、可测试的传统历法 / 八字 / 紫微（部分）/ 时家奇门（限定流派）计算和 AI Agent 工具平台。**

提供 Web 工作台、Python CLI、REST API、MCP Streamable HTTP + stdio、Agent Skills、JSON / ICS 导出以及可选浏览器端加密备份。可选的「AI 对话」由你配置的语言模型调用这些确定性工具回答，模型不自己排盘。服务器不保存出生资料，浏览器只在你点击后保存。**不依赖天府 AI 的私有接口、付费内容或源码，与该网站无官方关联。**

> 命理象征是传统文化范畴，**未获可靠的科学预测效力验证**。不得作为个人医疗、投资、法律、婚姻或其他重要决策依据。

**开发状态：未正式发布，版本始终固定为 `v.0.1.0`；功能更新不叠加版本号。**

## 快速开始

需要 **Python 3.11+**（Windows / macOS / Linux）。以下命令都在 `xuanshu/` 文件夹里执行。

### 本机运行

```bash
python3 -m venv .venv && source .venv/bin/activate   # Windows：python -m venv .venv 再 .venv\Scripts\activate
python -m pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`./start.sh`（Linux/macOS）或 `start.ps1`（Windows）一次完成这三步。本机模式无需令牌，但只接受来自本机回环地址的连接。启动后打开：

- Web 工作台：`http://127.0.0.1:8000/`
- API 文档：`http://127.0.0.1:8000/docs`（项目自带页面：字段表、示例与在线试运行；机器可读的 `/openapi.json`）
- MCP HTTP：`http://127.0.0.1:8000/mcp`
- 健康：`http://127.0.0.1:8000/health`（同时写明星历算法与所用时区规则库的来源和版本）
- 能力清单：`http://127.0.0.1:8000/api/capabilities`

### Docker

```bash
python scripts/init_docker_local.py   # 只在首次执行：生成仅保存在 .env 的随机访问令牌
docker compose up --build -d
python scripts/docker_smoke.py        # 可选：验证容器接入
```

宿主端口只映射到 `127.0.0.1:8000`。容器看到的连接来自网桥地址，不是回环地址，而本机模式只接受回环连接，所以 Compose 以公网模式运行，每个请求都要带 `.env` 里的随机令牌。打开 Web 后在「API 访问令牌」输入 `.env` 中的 `MCP_BEARER_TOKEN`（页面仅暂存在内存，不会写入档案）。镜像基于 Python 3.12，只装运行依赖，不含 AI 对话 SDK。公网部署、环境变量和安全清单见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

### 连接 MCP 客户端

本地客户端用 stdio 启动玄枢（把 `/path/to/xuanshu` 换成本文件夹的绝对路径）。Claude Desktop 的配置：

```json
{
  "mcpServers": {
    "xuanshu": {
      "command": "/path/to/xuanshu/.venv/bin/python",
      "args": ["-m", "app.stdio"],
      "env": {"PYTHONPATH": "/path/to/xuanshu"}
    }
  }
}
```

Claude Code：`claude mcp add --transport stdio --env PYTHONPATH=/path/to/xuanshu xuanshu -- /path/to/xuanshu/.venv/bin/python -m app.stdio`；已运行的 HTTP 服务也可以用 `claude mcp add --transport http xuanshu http://127.0.0.1:8000/mcp`。Codex 的配置、HTTP 直连示例和协议细节见 [docs/MCP_INTEGRATION.md](docs/MCP_INTEGRATION.md)。工作台的「Agent 集成」页能实际连接自检，并按客户端和系统生成可复制的配置。

## 目录

- [功能一览](#功能一览)
- [Web 工作台](#web-工作台)
- [AI 对话（可选，需要自备模型 API Key）](#ai-对话可选需要自备模型-api-key)
- [问题驱动咨询执行器](#问题驱动咨询执行器)
- [深度证据审阅](#深度证据审阅)
- [紫微：本命盘扩展与可选专业提供方](#紫微本命盘扩展与可选专业提供方)
- [时家奇门与参考盘核验](#时家奇门与参考盘核验)
- [大运与出生时间边界地图](#大运与出生时间边界地图)
- [建除值日、年度轨迹与方案决策](#建除值日年度轨迹与方案决策)
- [命令行](#命令行)
- [REST API](#rest-api)
- [MCP、Agent Skills 与 ChatGPT / Claude / Codex](#mcpagent-skills-与-chatgpt--claude--codex)
- [数据和安全](#数据和安全)
- [校验与实现边界](#校验与实现边界)
- [开发者说明](#开发者说明)
- [许可](#许可)

## 功能一览

| 范围 | 已完成（实际接口/源码） | 重要限制 |
|---|---|---|
| 现代中国农历 | 1901–2099 年公历转农历、**农历反查公历（含闰月校验）**、24 节气时刻；连续 1–31 日查询；ICS 节气订阅文件 | 1929 年起按东经 120°（UTC+8），1912–1928 年按北京地方平时（东经 116°25′）；不复现清代时宪历的旧天文法 |
| 八字四柱 | 立春年界、**精确十二节令瞬间月界**、日时柱、子初换日选项、十神、藏干、纳音、星运与自坐（十二长生）、旬空、天干五合与相冲、地支传统关系与三合三会、二十六种神煞（附查法与出处）、五行统计 | 不生成科学的性格、吉凶、喜用神判断 |
| 八字大运干支 | **顺逆方向**（可手动覆盖）、下一/上一十二节、三日一岁名义起运年龄（页面逐步写出推算过程）、最多 12 个十年干支、近似时间轴、藏干十神、每步大运与各流年对原局的星运、空亡、合冲刑害和神煞 | 传统流派存在不同起运换算；**公历投影不是精确交运日**，不预测现实事件 |
| 地理与时制 | IANA 时区、DST 缺失/重叠时刻校验、经度平太阳时、真太阳时（均时差）、三套时制审计、出生时间误差区间离散采样、**秒级数值精度的模型边界地图**、两套排盘规则比较 | 秒级是模型断点定位精度，并非实际出生记录可靠精度；历史时区和流派边界有差异 |
| 紫微斗数 | 命/身宫、十二宫、五行局、十四主星（可选 23:00 换日，晚子时按次日农历日）、**任意日期的大限、小限、流年、流月（斗君）、流日、流时运限层及各层流曜**、44 颗选定辅/杂曜（`engines.py` 的 18 颗加 `ziwei_extensions.py` 的 26 颗）、主星与昌曲火铃羊陀的庙旺利陷、四组十二神、命主身主、小限虚岁、宫干与生年四化、三方四正、大限年龄区间、单宫《紫微斗数全书》星曜说明 | **原生盘不是**全星系专业盘；提供可选 iztro-py 独立扩展后端，但未做真实安装运行与逐星认证 |
| 年干四化 | 指定农历年十干四化映射至本命星曜宫位；写明该农历年的公历起止、年支所在本命宫和同一颗星在本命的四化，页面可前后翻年、在本命十二宫小盘上对照生年四化 | 不等同于完整流年命盘 |
| 连续年度对照 | **1–30 个命名农历年的四化叠加**、可按本命宫位筛选 | 仅静态映射，不等同完整流年或人生预测 |
| 建除十二值日 | **1–93 日传统月建值日查询**、节令日内分界标记、标签过滤 | 不给黄历吉凶与宜忌承诺 |
| 透明决策矩阵 | 用户自定义 2–8 方案、1–8 指标权重，0–5 主观评分、单指标敏感性 | 不使用命理评分，亦非现实成功概率 |
| 双人盘 | 四柱同位与交叉地支关系、双向日干十神、日干五合 | 不给虚假关系匹配分数 |
| Web 工作台 | **29 个视图**（含 AI 对话、择日择时、月历），包含大运与边界地图、十二宫可点击、四化/时制查询、档案管理、JSON 导出与数据浏览器（每个有结果的工具一张卡片，可折叠的树状视图、按字段名或数值筛选、悬停看字段路径、逐节复制或下载）；Agent 接入中心（用两代 MCP 协议实际连接自检、按客户端和系统生成配置、可筛选的工具目录与当场试运行、在页面上读规则资源）；只需当前命盘的工具（大运、年干四化、临界地图、质量审计、深度证据、建除值日等）打开即按默认设置算好 | 无云端账户/云同步 |
| 浏览器隐私 | 可选 localStorage 保存/删除；WebCrypto AES-256-GCM 加密导出/导入（档案连同各自的记忆、人生事件和已保存的对话），PBKDF2 口令推导 | **保存到浏览器的记录是明文**；仅加密备份文件，不替代磁盘加密 |
| MCP / Agent | **34 Tools、18 Resources、15 Prompts、18 Skills**；HTTP+stdio 共用计算函数 | 外部 OAuth JWT 资源服务器；无实际授权服务器、租户隔离、主动 SSE 或公网连接验收 |
| 工程交付 | Docker、Compose、Windows PowerShell 启动、Linux/macOS shell、CLI、GitHub CI、pytest / MCP / HTTP 校验 | 永久公网 HTTPS 部署需使用自己的授权主机及域名 |

与天府 Agent 的功能对照见 [docs/research/TIANFU_PARITY.md](docs/research/TIANFU_PARITY.md)，天府没有的功能和改进记录见 [docs/research/SURPASS_TIANFU.md](docs/research/SURPASS_TIANFU.md)。

## Web 工作台

填好出生资料、点「生成命盘」，再按分组切换页面：对话、命盘、择时与历法、关系与决策、核验、报告与集成。

### 通用操作

- 导航：29 个功能分在六组（对话、命盘、择时与历法、关系与决策、核验、报告与集成），分组按钮下面一行列出当前组的功能，打开哪个功能就选中它所在的组；这一行吸附在页首下方，长页面滚到哪里都能切换，「全部功能」按钮列出所有功能（手机上从屏幕底部弹出）。工作台页首一行写当前功能、所用命盘，并有查找、分享、打印和导出。介绍区可以点「收起介绍」收起（点击后才记在本机浏览器，可随时在页首重新显示）。未配置语言模型时首页打开今日历法，AI 对话标签标出「未启用」。运行结果落在屏幕下方时自动滚到结果开头。
- 快捷键与搜索：按 ? 看全部键盘快捷键；Ctrl+K 或页首的查找按钮搜索全部功能和常用操作（支持同义词查找）；方向键在功能之间切换，越过一组的两端进入相邻分组；工具直达链接只含工具 ID；出生参数改动后，旧结果会标记为过期；咨询报告可一键复制为 Markdown。另有五类快捷咨询、可折叠的选项和未提交草稿保留。详情见 [docs/research/UX_AUDIT.md](docs/research/UX_AUDIT.md)。
- 配色：右上角在跟随系统、浅色、深色之间切换，只在点击后记住选择。
- 界面语言：右上角切换简体中文、繁體中文、English、日本語，只记住所选语言代码。繁體按字词表转换全部界面和计算结果（`static/zh-tw-map.js` 由 `scripts/build_zh_tw_map.py` 从 OpenCC 数据生成，保留天干「干」、地支「丑」、「斗数」「台辅」「咸池」等术语）；English 与日本語覆盖界面和计算结果：标签、宫位、星曜、四化、十神、节气、说明与限制文字都有对照表（`static/i18n-extra.js`，由 `scripts/build_i18n_extra.py` 从 `scripts/i18n_extra.json` 生成，三千多条）；拼接出来的文字按已知词组就地替换。天干地支（含「庚辰」这类柱值）在所有语言下都保持汉字；你自己输入的档案名、记忆、人生事件和方案名不会被改写。English、日本語与繁體的翻译表只在切换到该语言时才下载。
- 填错提示：出生资料填错（经度超出范围、小数位过多、选了太阳时却没填经度、出生时间没填完）时，问题直接写在字段下方，用界面语言说明怎么改，字段描红并获得焦点，改对后自动消失；提示由页面绘制，跟随主题和界面语言，不用浏览器自带的校验气泡。
- 选日期：出生时间、奇门时刻、运限日期等日期框，点右端的日历图标（或按 Alt+↓、F4）打开玄枢自己的日历，不用浏览器自带的日期选择器。每天写出农历日、节气和传统节日，深浅主题和四种界面语言都跟着走；带时间的字段可以选时、分，并标出所在时辰。方向键逐日移动，Page Up / Page Down 换月，Shift 加 Page Up / Page Down 换年。日期框照样可以直接键入；触屏手机仍用系统自带的选择器。
- 出生城市：内置 65 个国内外城市的时区和市中心经纬度，选中即自动填写；页面可「添加到主屏幕」。
- 农历生日：出生资料里输入农历年月日（含闰月）与时辰，换算后填入公历。
- 不知道出生时辰：勾选后时间按 12:00 占位，命盘页可一键比较十二个时辰的时柱、命宫、身宫、命宫主星与五行局，并标出全天不变的柱。
- 手机上出生表单折叠成一行摘要，紫微盘横向滑动保持可读字号。
- 分享卡片：本机绘制 PNG，不上传；出生日期、时间与乾造/坤造默认不显示；手机等支持系统分享的浏览器可直接调起系统分享。同一对话框可切到「文字盘」：四柱表（干支、十神、藏干、纳音、星运、自坐、旬空）、空亡、干支关系、各柱神煞、显示乾造/坤造时的九步大运（起运年龄、干支、十神、星运与冲合标记）、紫微命身宫与十二宫主星亮度、辅星、生年四化和排盘规则，一键复制或下载 TXT；写法与常见排盘软件一致，粘回命盘导入核对时全部字段可识别且一致。打印或存为 PDF 有专门的打印样式。
- 性能：页面与静态资源每个版本只压缩一次（按路径、修改时间与大小缓存），并按 ETag 校验缓存（未改动的文件，包括首页，返回 304）；API 与对话流不压缩。简体中文首屏不下载其他语言的翻译表，少下载约 550 KB（gzip 压缩后约 200 KB）。

### 八字

- 八字盘逐柱列出星运（日主在该柱地支的十二长生）、自坐（该柱天干在本柱地支的十二长生）和空亡，落在日柱、年柱旬空里的地支标「日空」「年空」；四柱上方用括线标天干五合与相冲，下方标地支六合、六冲、六害、相刑和凑齐的三合局、三会方。十二长生与旬空逐日对照 lunar_python（1901–2099 年各 290,736 项，全部一致）。
- 五行生克图：八字页把五行排成相生圈（木→火→土→金→水）和相克星，圆的大小是明干与地支本气的个数，圆外写该五行对日主是比劫、食伤、财星、官杀还是印星；点一个五行（或用方向键）看它在四柱里的具体位置、藏在哪些地支里、所含两种十神各出现在哪里，以及生它、它生、克它、它克的五行。时辰不详时不计占位的时柱。只计数和归类，不判断旺衰喜忌。
- 八字神煞：每柱列出古籍可查安法的二十六种神煞（天乙、禄神、羊刃、驿马、咸池、将星、华盖、劫煞、亡神、孤辰、寡宿、天德、月德、太极、金舆、学堂、词馆、红艳、天厨、红鸾、天喜、魁罡、十恶大败、阴差阳错、孤鸾、金神），悬停看由哪个干支查出，下方表格附查法与《三命通会》《渊海子平》出处；大运流年同样标出（只看日柱、时柱的五种除外）。只列标签，不分吉凶配色、不断吉凶。1901–2099 年每天一盘逐柱对照 @soul-atelier/bazi，后加的五种另对照 @lunisolar/plugin-char8ex，规则相同处全部一致。规则与出处见 [docs/rules/bazi.md](docs/rules/bazi.md)。
- 大运流年时间条：四柱下方横排十步大运（十神、干支、星运、起止年份、起运年龄），点选一步大运展开其中十年流年；点某一年直接打开紫微盘的同年流年层。每步大运和每个流年底部用命盘记法标出与原局地支的关系（冲月、合日、刑时、害年、同支）和是否落日空、年空；所选大运的天干五合与相冲、凑齐的三合局三会方写在上方一行，流年的写在悬停说明里。`bazi_dayun` 每步大运返回 `natal_interactions`，`include_years` 时列出各年，`hour_unknown` 时不与时柱比较。
- 八字大运页：先写起运怎么算（出生和所数到的节令两个时刻、相差的天数、顺排或逆排，再按三日折一岁写成「8.62 天 ÷ 3 = 2.87 年 ≈ 2 岁 10 个月 15 天 → 起运约 2003-07-01」）；下面是人生时间轴，从出生到最后一步大运结束按实际年数排开，起运前一段、每步大运一段（按大运天干的五行着色），今天画一条线。点一段展开这步大运的详情：名义年龄、近似公历、十神、藏干及各自十神、星运、自坐、纳音，与原局各柱的冲合刑害，带的神煞（悬停看查法与出处），以及这十年的流年表（干支、十神、虚龄、星运、与原局、神煞），今年加底色。最下方仍是全部大运的总表。`natal_interactions` 带 `hidden_stems`（每步大运有，大运下的流年条目没有）。

### 紫微

- 紫微飞化连线：点选任一宫位，盘上用禄权科忌四色曲线画出该宫宫干四化飞入的宫位，目标宫标出“禄入”“忌入”等字样，自化标“自化权”；忌线另用虚线，颜色之外始终有文字。图例里的「飞化连线」可随时关闭。切到大限、流年、流月、流日层后，点选其他宫位时，本层四化另用点线从本层命宫画出。
- 紫微宫位详情同时列出本宫宫干飞出的四化和其他宫飞入本宫的四化；指向或聚焦其中一条，盘上只突出那条连线和两端宫位，点一下可固定。
- 星曜说明：宫位详情可展开《紫微斗数全书》对宫内星曜和落在本宫的生年四化的记载：五行、南北斗、星类、化气、所主照卷二，左辅、右弼因卷二录文那一句错乱改取卷一歌诀，都附原文；卷一说法不同时写明差异（`POST /api/palace` 的 `star_notes`）。录文未注明底本，每条都写明；只作文献对照，不判断命盘好坏。见 [docs/rules/ziwei.md](docs/rules/ziwei.md)。
- 紫微各层宫位对照表：在大限、流年、流月、流日层展开，十二宫各占一行，并排列出本命与当时各层（大限、小限、流年、流月、流日）给这一宫的宫名和落在这里的四化，各层命宫高亮；点行首的干支即在盘上选中该宫，表格可复制成制表符分隔的文字贴进表格软件。
- 紫微运限层列出四化叠加：同一颗星被生年、大限、流年、流月中两层以上化到时，列出组合（如“天同（生年化忌、大限化忌、流年化禄）”），盘上加下划线标记，不判断吉凶。
- 紫微盘支持键盘：Tab 进入盘面后用方向键在十二宫之间移动，跨过盘心直接到对面宫位。
- 紫微亮度：十四主星与文昌、文曲、火星、铃星、擎羊、陀罗在星名旁标出庙、旺、得、利、平、不、陷（繁體与日文显示“廟”，英文显示 Peak 到 Fall），悬停有说明；宫位详情、分享卡片和对话里的小盘同步标出。亮度表与 iztro 一致，3,000 个随机出生逐星核对。
- 紫微运限：紫微十二宫上方切换本命、大限、流年，宫名按该层重排，限干、年干四化以描边徽章叠加，三方四正连线跟随该层命宫；流年层同时标出大限与小限。
- 紫微运限（`POST /api/ziwei-horoscope`，MCP `ziwei_horoscope`）：选任意日期（可加时刻），列出当天的大限、小限、流年、流月、流日和流时，每层给出命宫所在、按该层重排的宫名、该层天干的四化和该层的流曜（运魁、流禄、月羊等十颗，流年另有年解和流年岁前、将前十二神）。紫微盘上可切到流月、流日层，用日期选择器或前后按钮翻看，盘上方列出当天各层的命宫与四化，各宫标出该层流曜。流月用斗君起法，与 iztro 一致；流月、流日、流时要用出生时辰，时辰不详时不列。

### 时家奇门

- 奇门起局时刻：默认取此刻（本机时区），也可指定时间或沿用出生时间。盘面上方是「当日十二时辰」：同一天十三个时辰（早子、晚子分开）各写时柱、局数、值符与值使，局数换了的时辰加粗；点时辰就起那个时辰的盘（沿用同一时区和时制），「前一天」「后一天」按同一时辰翻日（按所用时制的日子算，夏令时当天也能翻）；格子里的钟表时间不在当天时写上月日，夏令时切换当天没有唯一钟表时间的时辰写明未列出；九宫的天盘、暗干、地盘干按五行着色。

### 历法与择时

- 今日历法（`POST /api/daily-almanac`，MCP `daily_almanac`）：按本机时间列出今天的四柱、农历、所在节气与距下一节气的进度、建除值日和月相（附下次满月、新月时刻）；生成命盘后再列出今天四柱对日主的十神，与本命四支的六冲、六合、同支，以及当前大运。页首有一行今日提示，点开即是完整卡片。只列历法事实，不打吉凶分、不给宜忌。卡片上可以选其他日期和时刻、逐日翻看；页面开着时整点自动刷新。
- 月历（「历法日历」页，`POST /api/calendar`）：整月一屏，一格一天，写公历日、农历日（节气当天写节气，传统节日写节日名，三伏各段与数九各九写在第一天，初一写月名）和按五行着色的日柱，周末与今天另有标记；页首列出本月跨的农历月份和每个节气的时刻，交节的那一个注明月柱换成什么；下一行列出本月的传统节日和开始的伏、九。上个月 / 下个月、公历年份与月份选单、回到今天；方向键逐日逐周移动，Page Up / Page Down 换月。前后两个月在空闲时先取好，翻页即出；新的月份还在计算时先显示同样大小的日格，页面不跳动。选中的一天在下方写出农历、日柱、节气，以及节日、三伏或数九的第几天和推算规则，并能在「今日历法」里打开看四柱、月相和与命盘的关系；今日历法也能回到月历。整月可以复制成文字、下载 TXT，或下载 CSV 用电子表格打开（一行一天，带 UTF-8 BOM）。农历反查公历用正月……腊月、初一……三十的选单，换算出的日子直接在月历上选中。只列历法事实，没有宜忌。
- 节气与月相日历：`GET /api/solar-terms/{year}.ics?moon=true` 在二十四节气之外加入新月、上弦、满月、下弦的时刻；`?festivals=true` 再加入传统节日和三伏、数九各段的第一天（全天事件，附推算规则）。「历法日历」页可以下载这三种日历，今日历法卡片下载节气与月相日历。
- 传统节日、三伏与数九：春节、元宵、龙抬头、上巳、端午、七夕、中元、中秋、重阳、寒衣、下元、腊八、南北小年与除夕按农历日期（闰月不重复过节）；三伏从夏至当天起数第三个庚日入伏，立秋当天起第一个庚日入末伏（2021、2023 年夏至逢庚，按当天算第一个，与公布的 7 月 11 日入伏一致）；数九从冬至当天起每九天一九。冬至、夏至或立秋的时刻离午夜不到半分钟时（1901–2099 年只有 1951 年冬至），由它数起的九或伏附 `caution`，说明起算日可能相差一天。`POST /api/calendar` 每天的 `festivals`、今日历法的 `festivals` 都附 `rule`，不写宜忌和吉凶。
- 择日择时：工作台「择日择时」或 `POST /api/date-scan`（MCP `date_candidate_scan`），在最多 93 天里按建除值日、交节日、本命相冲筛选候选日，可附加指定时刻的时家奇门盘；结果画成周历（被排除的日子写明是哪个条件排除的），点候选日看农历、相冲、交节和各时刻的奇门盘，也可直接在奇门页打开；按日期列出，不打吉凶分。

### 关系

- 双人合盘：「双人对照」页同时给出八字四柱对照和紫微宫位叠盘（`POST /api/ziwei-pair`，MCP `ziwei_pair_overlay`）：八字部分有双向日干十神、日干五合、生肖关系和四柱地支两两关系（同支、六合、六冲、六害、相刑）；紫微部分把两张命盘按十二地支对齐，列出各自命宫、身宫落在对方哪一宫，以及一方生年四化落入对方命盘的宫位；不打匹配分。任一方时辰不详时不比较时柱，也不排紫微叠盘。下方「大运流年对照」与多人关系相同：逐年切换，A、B 各一张卡片列出这一年所在的大运和流年对本人原局的冲合与神煞，再标出两人大运之间的五合与冲合刑害；B 可以选性别（排大运用）。结果和多人关系一样可以一键复制成文字或下载 TXT，不含出生日期和备注；也可以一键带进 AI 对话（只放进输入框，确认后再发送），或「生成图片卡片」下载 PNG。AI 对话中需勾选「已获对方同意使用其出生资料」才会调用。
- 多人关系（`POST /api/group-relations`，MCP `group_relations`）：从当前命盘、本机档案和临时添加的成员里选 2 到 8 人，列出成员四柱、可筛选的关系图、日干十神矩阵（行看列）、天干五合、地支六合/六冲/六害/相刑/同支明细、成员间凑齐的三合与五行分布；「成员五行」一行一人列出各五行的个数，并标出每个五行对该成员日主而言是比劫、食伤、财星、官杀还是印星（双人对照同样有「两人五行」）。时辰不详的成员不参与时柱比较。只标传统标签，不打匹配分、不排名。结果可一键带进 AI 对话：成员的出生资料只放进输入框，由你确认后发送，发送前须在对话设置里勾选已获对方同意。每位成员可以写一句备注（如“表姐，在外地工作”），显示在成员卡上并随成员带进对话草稿；备注不发给服务器，档案成员的备注点「保存到档案」后才存进本机浏览器，随档案删除与加密备份。页面下方的「大运流年对照」可以逐年切换：每人一张卡片，列出这一年所在的大运（十神、交运年，当年交运会标出）和流年对本人原局的十神、冲合刑害与神煞，再列出成员大运之间的天干五合与地支冲合刑害；大运需要性别，临时成员可以选性别，时辰不详的成员按出生当天早晚各排一次，不同就并列两种可能。卡片上方的「大运时间轴」一行一人、一格一年，十五年内每人的大运交替一屏看全，按大运天干的五行着色、交运年加粗边，点哪一年就切到哪一年（双人对照同样有）。「生成图片卡片」把称呼、四柱、两两关系的标签和这段时间轴画成一张 PNG，只在本机生成，不画出生日期、时间和备注。复制的文字与带进对话的草稿都附上这一年。

### 核验

- 四柱反查（`POST /api/pillars-to-dates`，MCP `pillars_to_dates`）：给出年月日柱（时柱可选），列出 1901–2099 年间所有对得上的出生时段，起止时刻用与排盘相同的计算逐秒校准；天干组合不合五虎遁、五鼠遁时直接说明不可能；每个时段可一键排盘。
- 命盘导入核对（`POST /api/chart-import-check`，MCP `chart_import_check`）：粘贴其他软件排出的命盘（简体或繁体），识别四柱、命宫、身宫、五行局、命主身主、各宫主星（星名后带庙旺利陷时连亮度一起）和生年四化，与玄枢逐项比对；只有亮度不同时说明是亮度表的流派差异，不拿规则变体去解释；有差异时换用常见的不同规则（23:00 换日、闰月归属、平太阳时或真太阳时、扣除夏令时，以及两两组合）重算，列出能完全复现对方命盘的规则，可一键套用；时柱或紫微宫位不同时（日柱只在 23:00 换日时），再把同一天的十三个时辰（早子、晚子分开）各算一遍，标出和粘贴的命盘对得上或最接近的时辰，可一键改用该时间排盘并自动重新核对；夏令时切换当天没有唯一钟表时间的时辰会写明未列出。
- 规则差异对照（`POST /api/rule-matrix`，MCP `rule_sensitivity_matrix`）：把当前出生资料换成各家常见的不同规则（23:00 换日、闰月归属、平太阳时或真太阳时、扣除夏令时，以及两两组合）逐一重排，表格标出四柱、农历、命宫、身宫、五行局、命宫主星和生年四化里哪些格子会变、哪些在所有规则下都不变，并提示出生时刻离交节很近等情况；任一方案可一键套用到出生资料。不判断哪种规则正确。

## AI 对话（可选，需要自备模型 API Key）

工作台「AI 对话」（配置了语言模型时是打开工作台的第一页）用自然语言提问，由你配置的语言模型调用玄枢的 34 个确定性工具回答；模型不自己排盘，每次工具调用的参数、结果摘要和 SHA-256 都能在「推理过程」里展开核对。对应天府 Agent 的对话、主动追问、跨对话档案记忆、人生事件回溯和多语言输出，对齐清单见 [docs/research/TIANFU_PARITY.md](docs/research/TIANFU_PARITY.md)。

```bash
# Claude（官方 Anthropic SDK，默认 claude-opus-5-5）
python -m pip install '.[chat]'
export ANTHROPIC_API_KEY=...            # 可选：XUANSHU_LLM_MODEL、XUANSHU_LLM_EFFORT=low|medium|high|xhigh|max、XUANSHU_CHAT_CONCURRENCY（同时进行的对话数，默认 4，超出时返回 429）
# 几把密钥轮着用：每个文件放一把，逗号分隔；一把额度用完、被限流或被拒就换下一把
export XUANSHU_LLM_API_KEY_FILES=~/.config/ai-keys/key-01.key,~/.config/ai-keys/key-02.key
# 可选：密钥都用不了时改用 Google Vertex AI 上的 Claude（python -m pip install '.[chat-vertex]'，用本机的 Google 应用默认凭据）
export XUANSHU_LLM_VERTEX_PROJECT=my-gcp-project XUANSHU_LLM_VERTEX_REGION=global

# 或任意 OpenAI 兼容接口（DeepSeek、通义千问、本地 Ollama 等）
python -m pip install '.[chat-openai]'
export XUANSHU_LLM_PROVIDER=openai XUANSHU_LLM_MODEL=deepseek-chat XUANSHU_LLM_BASE_URL=https://api.deepseek.com/v1 XUANSHU_LLM_API_KEY=...
```

全部环境变量、密钥轮换规则和代理设置见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#ai-对话可选)。

- REST：`GET /api/chat/status`、`POST /api/chat`，以及同样参数的 `POST /api/chat/stream`（逐行 JSON：工具调用开始与完成、命盘卡片、回答文字、最后是完整结果；断开连接即停止）。错误状态：429 同时进行的对话已满（附 `Retry-After`），499 已停止生成，503 未配置模型或缺少 SDK，502 模型服务或网络出错，500 其他意外错误（异常原文只写进服务器日志），422 请求内容无效；流式接口以最后一个 `error` 事件给出同样的状态。不提供 MCP 版本：MCP 客户端本身就是模型，直接调用 34 个工具即可。
- 对话体验：回答边写边显示，可随时停止（Esc）或重新回答、编辑上一个问题；回答按 Markdown 排版；模型排出的八字、紫微、奇门盘以小卡片嵌在回答里；每条回答后按本次用到的工具给出追问建议。
- 人生事件回溯：档案里记录人生事件后可一键对照（`POST /api/life-path`，MCP `life_path_review`），把每个事件与大运、流年干支、年度四化和本命地支关系并列，不需要配置模型。
- 回答语言：简体中文、繁體中文、English、日本語。
- 档案记忆与人生事件按本机档案隔离，**只存在浏览器里**，随每次提问发送；服务端把它们和出生参数放进第一条用户消息里的数据块，标明是用户资料而非指令，不放进系统提示。模型只能“提议”记忆，你点击后才保存。对话历史默认不保存，需在档案里主动勾选。服务器不保存任何对话或出生资料。
- 回答置信度：每条回答下方显示「排盘置信度」——按你选的出生时间误差（±2 分钟到 ±2 小时），在 ±1 倍和 ±2 倍误差处重算年、月、日、时柱和紫微命身宫，没变化为高、只在 ±1 倍内不变为中、±1 倍内就会变为低。默认还会做一次「独立核验」：另一次模型调用只看问题、回答和工具原始结果，逐条标注有工具依据、部分依据或无依据（可关闭以节省调用）。
- 多流派会诊：对话页「回答方式」可选「多流派会诊」。八字、紫微斗数、奇门与择时三位专家各自只用本流派工具排盘、写报告，综合者再依据报告回答，并列出各流派的一致与分歧。专家原文和每一步工具调用都能展开查看。会诊会多次调用模型，费用高于单一助手。
- 第二人资料：双人、多人和带伴侣的咨询需在对话设置里勾选「已获对方同意使用其出生资料」，否则相关工具会拒绝调用。
- 未配置模型时页面会提示如何启用，其余工具照常使用。

## 问题驱动咨询执行器

咨询执行器从一个问题出发，用户不需要先了解各个命理工具：问题自动归入 `natal` / `career` / `relationship` / `timing` / `decision` / `rules` 六类工作流之一，逐步检查缺少的资料、运行所需的计算引擎，并输出可查的 `tool_trace`、`tool_results`、`observations`、`missing_inputs`、`limitations` 与 Markdown。**这不等于自主 LLM Agent，也不自动推算人生结果。**

```bash
# 不向服务器保存资料；基于请求中的出生信息执行多工具计算
xuanshu consult --input examples/consultation-demo.json
```

REST：`POST /api/consultation`；MCP：`tools/call` 指定 `consultation_execute`；CLI：`xuanshu consult --input <file|->`；Web 工作台「AI 咨询工作流」页面可直接输入问题；结果页先写状态、识别出的场景及依据（如「问题里提到「职业」」）、内部检查和是否需复核，再把执行轨迹画成编号步骤：每一步写工具中文名与工具名、目的、算出的要点（如「2027 农历年 丁未 · 太阴化禄……」）、读取的字段，以及由它得出的观察（类型、适用边界、来源字段、规则编号和方法出处）；缺少的输入是一张张卡片，各带一键补齐的按钮；页尾写明怎样续问会沿用本次场景，并可一键续问下一年或换个话题。机器生成的 `continuation` 只含意图、焦点宫、农历年与不超过 12 的轮次数；为了隐私，下轮**仍需重新提交出生资料**。`real_world_facts` 中用户自述只在本次执行中使用，标记为未经独立证实；他人资料的处理必须显式确认 `partner_authorized=true`。

咨询工作流的步骤是 `问题澄清 → 校验时制 → 选择八字/紫微/奇门 → 规则与证据核对 → 现实条件与多方案分析 → 可追问的报告`。ChatGPT/Claude 可以在自己的模型环境里编排这些 MCP 工具；咨询执行器（`app/consultation.py` 的 `execute_consultation`：问题路由、按需调用工具、规则证据、输入缺失提示、客户端续问游标）本身运行确定性工具，不调用 LLM、不存储用户出生资料；模型推理由可选的「AI 对话」提供；服务器不保存跨会话的记忆，项目也不提供在线执行计算的插件。

参考：[咨询执行层的实现与六场景验收](docs/research/CONSULTATION_EXECUTION_ACCEPTANCE.md) · [咨询规则资源](docs/rules/consultation.md) · [可复现输入](examples/consultation-demo.json) · [完整业务差距审计与业务架构](docs/research/PRODUCT_BUSINESS_AUDIT.md)（公开参考产品的业务闭环、当前代码完成度、缺失的 Agent/知识库/长期记忆、专业流派和生产部署，以及按实际用户价值排序的工作包）· [六类咨询场景的工作流与验收规范](docs/research/CONSULTATION_WORKFLOW_SPEC.md)（本命解释、职业年度、双人关系、候选择时、Life Path、多轮流派对照的工具规划、输入参数、证据层级和失败处理）。

## 深度证据审阅

**基于字段证据的八字/紫微跨体系规则审阅**，严格标注*哪些是计算事实、哪些只是传统规则、哪些还没有外部认证*。

- `POST /api/deep-review`、MCP `deep_evidence_review`、CLI `xuanshu deep-review`、Web「深度证据」使用同一确定性引擎。
- 选定十二宫中任意宫位，返回四柱/藏干/十神、六冲六合等结构标记、三方四正、生年四化和宫干飞化，以及可选农历年度四化叠加和已知时制边界。
- 每条 `findings[]` 提供**原始 JSON 字段路径 + 字段值 SHA-256 + 规则 ID + 限制说明**。响应保留 `input_parameters`（包括出生时间、时区、性别及流派选项），另给出八字/紫微完整计算对象的可重复 SHA-256 摘要，并包含 4 项内部一致性校验、官方/开源方法参考链接和 Markdown 导出。
- 自动识别八字的**立春年界**和原生紫微的**农历年界**何时不同；共用输入与历法不算两次独立证据。紫微运限会受性别参数影响；两次散列比较前须核对完整输入，摘要是校验值而非数字签名。报告可选 `include_deep_evidence=true` 追加证据审阅。
- 这是**文化规则下的结构分析，而非预测性人格画像、咨询效果或专业逐盘认证**。第三方公开参考只能证明相关计算口径/接口存在，不能证明星曜/排盘全部准确。

```bash
xuanshu deep-review --date 2024-02-07T12:00 --palace 官禄宫 --year 2026
# 或 POST /api/deep-review：{ "birth": { "birth_datetime": "2024-02-07T12:00" }, "focus_palace": "官禄宫", "lunar_year": 2026 }
```

具体证据方法见 [`docs/rules/evidence.md`](docs/rules/evidence.md)；功能对标、可信资料与未验收差距见 [`docs/research/FEATURES_AND_REFERENCES.md`](docs/research/FEATURES_AND_REFERENCES.md)；带输入与验证步骤的独立示例见 [`examples/DEEP_ANALYSIS_WALKTHROUGH.md`](examples/DEEP_ANALYSIS_WALKTHROUGH.md)。

## 紫微：本命盘扩展与可选专业提供方

以下功能独立于原生引擎：原生引擎排出的命盘不因它们改变。

- 本命盘扩展（部分能力，非全盘认证）：在原生引擎的 14 主星和 18 颗辅助星之外，另排 26 颗选定辅助/杂曜、命主与身主、岁前/将前/长生/博士四组传统十二神，以及 1–120 虚岁小限位置索引（有性别参数才排与顺逆相关的序列）。结果在紫微的 REST、MCP、CLI 和 Web 十二宫里都能看到。原生的 32 颗星和八字参考盘是固定的回归基准；另排的部分有固定输出快照、结构约束与多 Python 哈希种子确定性测试。**这 26 颗星曜尚无跨独立专业排盘软件逐星验收；不能据此称为紫微全星系或具预测能力。**
- 专业紫微 **可选提供方**：在运行玄枢的同一 Python 环境里 `python -m pip install "iztro-py>=0.1,<1"`（源码目录里也可以 `python -m pip install '.[professional]'`）安装独立 MIT 许可证 [`iztro-py`](https://github.com/spyfree/iztro-py)；玄枢没有发布到 PyPI，不要安装名为 `xuanshu` 的包。在 `POST /api/ziwei-professional` 或 `ziwei_professional_chart` MCP 工具输入明确出生资料及可选公历目标日期/时辰，得到提供方本命与 `horoscope` 动态叠加；`xuanshu ziwei-pro --date ... --gender female --target ...` CLI 和「专业紫微」页也已接通。提供方输出的星名、宫名和干支是内部键名（如 `ziweiMaj`、`soulPalace`），玄枢用提供方自带的简体中文语言表转成中文后再返回；23:00–23:59 按出生资料的「23:00 换日」设置选早子时或晚子时，并在结果里写明所用规则（`late_zi_rule`）。CI 的 Python 3.15 任务装了 iztro-py 0.5.0，用真实提供方核对中文名转换和十四主星落宫；界面联调用模拟提供方。**这不等于逐星、逐流派验收。** 返回包含来源、时区假设与提供方说明；未安装时明确报错，不悄悄改用原生引擎。

```bash
python -m pip install '.[professional]'   # 可选（环境可访问 PyPI 时）
python -m app.cli ziwei-pro --date 2000-08-16T04:00 --gender female --target 2024-02-10
```

## 时家奇门与参考盘核验

- **时家奇门拆补转盘（限定流派）**：24 节气三元局数、阴阳遁、九宫地盘三奇六仪、天盘干、九星八门八神、旬首、值符值使、空亡、固定中宫寄宫。已提供 `POST /api/qimen`、`qimen_hour_chart`、`python -m app.cli qimen` 和浏览器九宫图。**已对照另一开源项目 5 组 2026 盘的 6 项关键字段；尚缺完整逐宫和多流派验证，不包括置闰、飞盘、茅山等体系，也不应当称为奇门全面完成**。规则文档：[`docs/rules/qimen.md`](docs/rules/qimen.md)。
- **奇门参考盘逐宫校验**：`POST /api/qimen-reference-audit`、`qimen_reference_audit` MCP 工具及「奇门逐宫核验」页面（按九宫格逐项选择或粘贴 JSON，结果把玄枢同一时刻的盘与参考盘逐项对照），接受用户提供且注明出处的参考盘，最多 9 宫、逐字段核对地盘干/天盘干/暗干/门/星/神/空亡等。5 张公开 MIT 参考盘提供 6 个顶层字段和 9 个暗干，共 **75 个独立提供的比较字段**符合；其余字段和流派不自动标记一致，不能称为全门派已验收。

```bash
python -m app.cli qimen --date 2024-06-15T14:30 --tz Asia/Shanghai
curl -s http://127.0.0.1:8000/api/qimen -H 'Content-Type: application/json' -d '{"moment":{"birth_datetime":"2024-06-15T14:30","timezone":"Asia/Shanghai"}}'
```

## 大运与出生时间边界地图

两条可在 Web / REST / MCP / CLI 使用的工作流：

- **十年干支大运**：基于立春年干阴阳与明确的传统顺逆方向，从本命月柱沿六十甲子顺／逆排 1–12 柱；按相邻十二节令的**实际 UTC 时间差**换算三日一岁名义起运年龄，并明确公历时间轴仅为近似，不等于精准交运日或现实预测。
- **出生时刻边界地图**：以出生时刻为中心检查 ±1–120 分钟，针对当前已实现的命盘规则检测时辰、日期、DST 偏移与交节切换，输出按 UTC 排序的边界及每段代表性八字／部分紫微结果。按分钟检测、把切换点二分到秒，交节时刻按天文计算直接加入，因此比按固定间隔采样的 `birth_time_window` 更不容易漏掉两个采样点之间的切换。**一秒定位是计算分辨率，不代表实际出生记录能精确至秒。**
- **节令边界**：八字月柱与建除月建统一按已求得的**天文节令时刻**判定，不直接对太阳黄经做 `floor`，交节恰好发生时月柱不滞后切换；大运出生时刻恰好等于节令时按零时差处理。有覆盖 2000、2024、2033 年各十二节的前一微秒、交节当刻与后一微秒一致性回归。
- **综合报告可选扩展**：报告支持 `include_dayun=true`、`dayun_direction_override` 和 `birth_boundary_minutes`；这些扩展默认关闭。

示例（必须指定性别或者方向来决定传统大运顺逆）：

```bash
curl -s http://127.0.0.1:8000/api/dayun -H 'Content-Type: application/json' -d '{"birth":{"birth_datetime":"2000-08-16T04:00","gender":"male"},"periods":3}'
curl -s http://127.0.0.1:8000/api/birth-boundaries -H 'Content-Type: application/json' -d '{"birth":{"birth_datetime":"2000-08-16T00:58"},"uncertainty_minutes":8}'
curl -s http://127.0.0.1:8000/api/report -H 'Content-Type: application/json' -d '{"birth":{"birth_datetime":"2000-08-16T04:00","gender":"male"},"include_dayun":true,"birth_boundary_minutes":30}'
```

规则与计算局限：`docs/rules/dayun.md`、`docs/rules/boundary-map.md`、`docs/ADVANCED_AUDIT.md`。

## 建除值日、年度轨迹与方案决策

三个可在 **Web 工作台、REST API、MCP、Python CLI** 中直接调用的工作流：

- **建除十二值日**：将交节月支与当日日支对应；跨节令日期有明显提示，不据此判断现实吉凶。
- **年度轨迹**：一张本命盘对照多年的农历年干四化，非流年全盘。
- **方案决策**：现实方案用用户提供的评分和权重比较，不调用命理得出排名。

```bash
curl -s http://127.0.0.1:8000/api/day-officers -H 'Content-Type: application/json' -d '{"start_date":"2026-10-15","days":14}'
curl -s http://127.0.0.1:8000/api/annual-timeline -H 'Content-Type: application/json' -d '{"birth":{"birth_datetime":"2000-08-16T04:00"},"start_lunar_year":2024,"years":5}'
curl -s http://127.0.0.1:8000/api/decision-matrix -H 'Content-Type: application/json' -d '{"question":"比较方案","criteria":[{"name":"成本","weight":2}],"options":[{"name":"A","ratings":{"成本":3}},{"name":"B","ratings":{"成本":4}}]}'
```

规则和证据：`docs/rules/jianchu.md`、`docs/rules/timeline.md`、`docs/rules/decision.md`。

## 命令行

源码目录里用 `python -m app.cli <命令>`；安装 wheel 或 `pip install .` 后可直接用 `xuanshu <命令>`。输出均为 JSON。命令行覆盖常用的一部分工具，其余用 REST 或 MCP。

```bash
python -m app.cli bazi --date 2000-08-16T04:00 --tz Asia/Shanghai
python -m app.cli ziwei --date 2000-08-16T04:00 --gender female
python -m app.cli qimen --date 2024-06-15T14:30 --tz Asia/Shanghai
python -m app.cli combined --date 2024-02-10T01:20 --longitude 104.0667 --time-mode apparent_solar
python -m app.cli time-audit --date 2024-02-10T01:20 --longitude 104.0667
python -m app.cli annual --date 2000-08-16T04:00 --year 2026
python -m app.cli terms --year 2026
python -m app.cli lunar --date 2024-02-10
python -m app.cli gregorian --year 2024 --month 1 --day 1
python -m app.cli birth-window --date 2024-02-10T01:20 --radius 30 --step 5
python -m app.cli quality-audit --date 2057-09-28T12:00
python -m app.cli dayun --date 2000-08-16T04:00 --gender male --periods 10
python -m app.cli dayun --date 2000-08-16T04:00 --direction reverse --periods 6
python -m app.cli birth-boundaries --date 2000-08-16T00:58 --radius 8
python -m app.cli report --date 2000-08-16T04:00 --gender male --include-dayun --boundary-radius 15
python -m app.cli officers --date 2026-10-15 --days 14 --filter 建 开
python -m app.cli timeline --date 2000-08-16T04:00 --year 2024 --years 10 --palace 命宫
python -m app.cli decide --input ./example-decision.json  # 文件须符合上方 decision-matrix 的 JSON 结构；也支持 --input - 从 stdin 读取
python -m app.cli deep-review --date 2024-02-07T12:00 --palace 官禄宫 --year 2026
python -m app.cli consult --input examples/consultation-demo.json
python -m app.cli ziwei-pro --date 2000-08-16T04:00 --gender female --target 2024-02-10   # 需要可选的 iztro-py
python -m app.cli tools     # 列出全部 MCP 工具名
python -m app.cli version
```

## REST API

计算接口除 `GET /api/solar-terms/{year}` 和 `GET /api/lunar/{YYYY-MM-DD}` 外都是 `POST`，请求体为 JSON，字段与同名 MCP 工具的参数相同（`/docs` 有每个接口的字段表、示例和在线试运行）。计算拒绝的输入（如年份不在 1901–2099）返回 422 和原因。

| 请求 | MCP 工具 | 用途 |
|---|---|---|
| `POST /api/bazi` | `bazi_chart` | 八字四柱、藏干十神、纳音、星运、旬空、干支关系与神煞 |
| `POST /api/ziwei` | `ziwei_chart` | 紫微部分本命盘 |
| `POST /api/combined` | `combined_chart` | 两套同时排盘 |
| `POST /api/analyze` | `symbolic_reading` | 非预测性文化规则说明 |
| `POST /api/report` | `structured_report` | 可追溯综合报告，可选择加入大运、出生时间边界地图与 `include_deep_evidence` 规则追溯 |
| `POST /api/palace` | `palace_detail` | 特定紫微宫位详情与《紫微斗数全书》星曜说明 |
| `POST /api/quality-audit` | `chart_quality_audit` | 排盘输入质量、节令/时辰边界、太阳时跨日和远期农历不确定性提示 |
| `POST /api/deep-review` | `deep_evidence_review` | 八字与原生紫微结构的详细证据引用、已知冲突辨析和内部一致性审计 |
| `POST /api/ziwei-professional` | `ziwei_professional_chart` | 可选 iztro-py 提供方的本命与运限（需另行安装） |
| `POST /api/chart-import-check` | `chart_import_check` | 外部命盘逐项核对并找出对方所用规则 |
| `POST /api/dayun` | `bazi_dayun` | 传统起运方向、三日一岁、十年干支和非精确公历投影（1–12 柱） |
| `POST /api/annual` | `annual_transformations` | 目标农历年的四化星与本命宫位映射 |
| `POST /api/annual-timeline` | `annual_timeline` | 连续农历纪年四化在本命宫位上的静态映射 |
| `POST /api/ziwei-horoscope` | `ziwei_horoscope` | 某一日期的紫微大限、小限、流年、流月、流日、流时与流曜 |
| `POST /api/life-path` | `life_path_review` | 人生事件与大运、流年、年度四化并列对照 |
| `POST /api/calendar` | `calendar_days` | 中国历法日历（1–31 天），附节日、三伏、数九 |
| `POST /api/lunar-to-gregorian` | `lunar_to_gregorian` | 农历年/月/日及闰月标识反查公历 |
| `POST /api/pillars-to-dates` | `pillars_to_dates` | 四柱反查 1901–2099 年间的出生时段 |
| `POST /api/daily-almanac` | `daily_almanac` | 某一时刻的四柱、农历、节气进度、建除值日与月相，可附本命对照 |
| `POST /api/day-officers` | `day_officers` | 传统建除十二值日标签（1–93 日、含节令交接提示） |
| `POST /api/date-scan` | `date_candidate_scan` | 最多 93 天的择日候选扫描，可附时家奇门盘 |
| `POST /api/time-audit` | `time_basis_audit` | 三种时制计算对照（必填经度） |
| `POST /api/birth-window` | `birth_time_window` | 对出生时间前后误差区间采样，列出观测到的不同命盘 |
| `POST /api/birth-boundaries` | `birth_boundary_map` | 误差区间 ±1–120 分钟中已实现规则的时间切换及分段代表盘 |
| `POST /api/rules-compare` | `rule_comparison` | 两套出生参数的规则差异 |
| `POST /api/rule-matrix` | `rule_sensitivity_matrix` | 同一出生资料在各种常见规则下逐字段对照 |
| `POST /api/qimen` | `qimen_hour_chart` | 限定流派的时家奇门拆补转盘九宫排布（仍缺跨流派外部逐宫验证） |
| `POST /api/qimen-reference-audit` | `qimen_reference_audit` | 用户提供的奇门参考盘逐字段核对 |
| `POST /api/pair` | `pair_comparison` | 两人四柱结构对照 |
| `POST /api/ziwei-pair` | `ziwei_pair_overlay` | 两人紫微宫位叠盘 |
| `POST /api/group-relations` | `group_relations` | 2 到 8 人的十神、天干五合、地支关系与三合对照 |
| `POST /api/consultation` | `consultation_execute` | 问题驱动的确定性咨询工作流 |
| `POST /api/decision-matrix` | `decision_matrix` | 多方案加权评分、单指标剔除敏感性与各指标的权重临界点 |
| `GET /api/solar-terms/{year}` | `solar_terms` | 24 节气 |
| `GET /api/solar-terms/{year}.ics` | | 节气 ICS 日历导出；加 `?moon=true` 同时导出四种主要月相，加 `?festivals=true` 同时导出传统节日与三伏、数九 |
| `GET /api/lunar/{YYYY-MM-DD}` | | 单日公历转农历 |
| `GET /api/chat/status`、`POST /api/chat`、`POST /api/chat/stream` | | 可选 AI 对话（见上文） |
| `GET /api/capabilities` | | 功能清单、限制与工具数量 |
| `GET /health` | | 健康检查、版本、星历与时区规则库来源 |
| `GET /openapi.json` | | OpenAPI 描述（`/docs` 页面读取它） |
| `GET /.well-known/oauth-protected-resource`、`…/mcp` | | 外部 OAuth 资源元数据（RFC 9728；未配置 OAuth 时返回 404） |
| `POST /mcp` | | MCP JSON-RPC（见 [docs/MCP_INTEGRATION.md](docs/MCP_INTEGRATION.md)） |

`BirthInput` 基础输入：

```json
{
  "birth_datetime": "2024-02-10T01:20",
  "timezone": "Asia/Shanghai",
  "gender": "female",
  "late_zi_day_rollover": false,
  "leap_month_second_half_as_next": true,
  "time_mode": "apparent_solar",
  "longitude": 104.0667,
  "latitude": null
}
```

`time_mode` 支持 `clock`（默认，**不需要**经度）、`mean_solar`、`apparent_solar`。后两者必须提供 `longitude`（东正西负，±180°），不自动定位或上传地理位置。注意夏令时重复时间：请传入带 UTC offset 的 ISO 时间（如 `2024-10-27T02:30+02:00`）。纬度仅保存输入字段元数据，**不参与计算**。

示例：

```bash
curl -s http://127.0.0.1:8000/api/combined \
 -H 'Content-Type: application/json' \
 -d '{"birth_datetime":"2000-08-16T04:00","timezone":"Asia/Shanghai","gender":"female"}'
```

更多请求示例见 [examples/API_EXAMPLES.md](examples/API_EXAMPLES.md)。

## MCP、Agent Skills 与 ChatGPT / Claude / Codex

- MCP 服务器 **34 个 Tools、18 个 Markdown Resources、15 个 Prompts**，位于 `app/mcp.py`，工具来自注册表 `app/tools.py`；**18 个 Agent Skills** 在 `skills/`。
- `python -m app.stdio` 可作为 Claude Desktop / Claude Code / Codex 的 MCP 子进程（配置见[快速开始](#连接-mcp-客户端)）。
- 公网宿主需要**公网 HTTPS URL + 合适鉴权方式 + 用户自行授权连接**。此工程还没有公共服务地址或安装到 ChatGPT / Claude 账户。
- MCP 支持新版 **`2026-07-28` 无握手元数据机制**和旧版 `2025-03-26`、`2025-06-18`、`2025-11-25` 握手机制（stdio / 无状态 HTTP JSON）。新版校验请求元数据中的版本和 `clientCapabilities` 对象、`MCP-Protocol-Version`、`Mcp-Method` 和必要的 `Mcp-Name` 头；列表与规则读取回复带缓存提示；支持外部 OAuth JWT 资源服务器（需提供商与 HTTPS），不提供内建授权码登录服务、主动 SSE 订阅或需要多轮模型交互的扩展。
- **MCP Skills 导入**：扩展 `io.modelcontextprotocol/skills`（draft SEP-2640 的 OpenAI 子集），支持分页 `skills/list`、`skills/get`、`resources/read` 的原文与 SHA-256 校验，按平台扫描上限只暴露 **5 个优先工作流**。项目本身共有 18 个 Skills，均可通过 `scripts/build_plugin.py` 打成单独的私有技能插件包（`python scripts/build_plugin.py` 在项目外生成 `xuanshu-chatgpt-plugin-v.0.1.0.zip`）。
- **ChatGPT 私有插件**：`scripts/build_plugin.py` 生成的归档可以作为私有 Skills 插件导入 ChatGPT。插件只含 Skills，不注册 MCP 连接，因此不能执行本机的 Python 计算；远程调用需要 HTTPS 部署、鉴权和客户端连接。与 ChatGPT/Claude 的远程连接尚未在真实的 OAuth/HTTPS 环境中验证。
- **MCP OAuth 资源服务器验证**：提供 RFC 9728 发现元数据，支持外部签发的 RSA/ECDSA JWT 校验，包括 issuer / audience / exp / sub / scope、JWKS 轮换缓存、未授权挑战；在**离线模拟**下做了真实签名校验。并未提供独立 OAuth 登录/发码服务器，也未上线 HTTPS，更未完成 ChatGPT/Claude 登录集成。配置与威胁边界见 [`docs/rules/oauth.md`](docs/rules/oauth.md)。
- 对接说明、Claude Desktop、Claude Code 和 Codex 配置示例：[`docs/MCP_INTEGRATION.md`](docs/MCP_INTEGRATION.md)；未验收项见 [`docs/ACCEPTANCE_GAPS.md`](docs/ACCEPTANCE_GAPS.md)。

## 数据和安全

**默认服务器不保存出生信息，不依赖数据库。** 浏览器可主动保存到该设备的 `localStorage`（明文），删除时从本浏览器移除。加密备份时，WebCrypto 在**浏览器本地**使用 PBKDF2-SHA256（250000 次）和 AES-256-GCM，备份里有出生档案以及每份档案的记忆、人生事件和已保存的对话；口令不会发送服务端。备份口令丢失则不能解密。明文 JSON 导出仍须妥善保管。请注意公共电脑、恶意浏览器扩展程序、代理日志、XSS、操作系统备份等隐私风险。原浏览器档案首次打开时可无损复制到新的本地存储键，历史 AES-GCM 加密备份仍可导入；旧备份格式仅保留为兼容读取。

本地模式对 HTTP Host 做白名单检查（只允许回环/显式受信任主机），并校验 REST 与 MCP 的浏览器 Origin，以降低 DNS 重绑定风险；自定义本地主机名须显式添加到 `ASTRO_ALLOWED_HOSTS`。

REST/MCP 可配置静态 Bearer（`MCP_BEARER_TOKEN`）；本机浏览器 Origin 必须匹配**当前 Host 和端口**，容器鉴权模式在 Compose 配置显式允许的来源内运行；MCP 严格 Origin 白名单（`MCP_ALLOWED_ORIGINS`），响应具有基本 CSP、no-store 和禁嵌入头，64KiB **实际请求流上限**（包括 chunked 请求）。REST/MCP 的 JSON 输入统一校验：拒绝 `NaN` / `Infinity`、浮点溢出、重复对象键、非法 UTF-16 代理项和过深嵌套，防止畸形请求触发 HTTP 500。**不等于完成商用安全审计**；发布到公网前必须参考 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)，配置反向代理、请求大小上限、TLS、Host 校验、限流、鉴权和告警。`DEPLOYMENT_MODE=public` 必须配置至少 32 字符的 `MCP_BEARER_TOKEN` **或完整外部 OAuth 环境变量**，以及显式 `ASTRO_ALLOWED_HOSTS`，否则拒绝服务；启用 Token 时所有 `/api/*` 接口也要求鉴权。此校验不代替反向代理限流。**公网 Bearer 模式的静态 Web 工作台没有安全的用户登录入口；不能把服务器主令牌直接写进浏览器源码或 localStorage，需另建 OAuth/会话机制。**

## 校验与实现边界

- 对照基准 `2000-08-16 04:00 Asia/Shanghai`（iztro 官方公开示例）：八字 `庚辰 / 甲申 / 丙午 / 庚寅`，命宫午、身宫戌、木三局。
- 另将香港天文台 **2024、2033 年共 26 个独立农历月首**加入固定回归，并显式标出 **2057、2089、2097** 年公开的新月日界风险。质量检查默认敏感窗口 **15 分钟**。详见 [`docs/ADVANCED_AUDIT.md`](docs/ADVANCED_AUDIT.md)、[`docs/DEEP_AUDIT.md`](docs/DEEP_AUDIT.md)。
- 采用 Swiss Ephemeris Moshier 模式计算节气、月相和均时差；**不能将现有测试结果等同于全 1901–2099 专业历法认证或全流派紫微验证**。
- 跨时区农历日界：质量审计同时输出**出生地有效日期**与**相同绝对瞬间的北京时间日期及农历**。例如 2024-02-09 20:00（Europe/Rome）对应北京时间 2024-02-10 03:00；前者按所在地公历日查询为农历十二月三十，后者按北京日界查询为正月初一。两种习惯口径可产生不同命盘；**工具只显示差异并提示复核，不偷偷修改用户选择的流派规则**。
- **逐日交叉核验**（`scripts/eval_crosscheck.py`，报告见 [`docs/evals/README.md`](docs/evals/README.md)，工作台页首与页脚「计算核验」可直接查看）：1901–2099 年 72,684 天的农历日期与四柱对照 sxtwl（寿星天文历）、lunar_python、lunardate；4,776 个节气、9,845 个月相时刻对照 sxtwl 与 PyEphem；3,000 个随机紫微盘对照 iztro-py 和 iztro 原版。日柱、年柱、时柱以及紫微命宫、身宫、五行局、十四主星、生年四化、其余 44 颗辅星杂曜和四组十二神全部一致；农历只有 2057、2097 年各一个月与 sxtwl 或 lunar_python 不同（朔离午夜 1–2 分钟，取决于未来 ΔT 预报），lunardate 另有 3 个月是查表差异。另用 1,000 组随机出生与目标时刻逐层对照 iztro 的运限：大限、小限、流年、流月全部一致，流日、流时各差 1 处，都落在 2097 年那个农历月；各层流曜与流年十二神全部一致。23:00–23:59 另抽 300 个紫微盘：默认与 iztro 的早子时一致 300/300；选「23:00 换日」后与 iztro 的晚子时一致 281/281，另外 19 个出生在农历月末或闰月后半月，iztro 晚子时只把日数加一、不进月，属规则差异。评测中查出 1914、1916、1920 年各一个月的初一晚了一天，原因是 1912–1928 年按北京地方平时（东经 116°25′）编历，已改正；对照全部辅星时又查出辛年天魁、天钺互换和封诰逆行，也已改正。参考库不是运行依赖，另装 `docs/evals/requirements.txt` 并 `npm install --prefix docs/evals` 后可重跑。
- 八字立春 / 月令规则、紫微四化流派、经度校正及禁预测原则详见 `docs/rules/`。
- 当前没有完成：**奇门全流派/外部逐宫验收、紫微全星系与全运限、私有知识库、云端多用户账户、OAuth 授权服务器/实际远程登录、永久公网上线及跨客户端正式 Plugin 安装**。必须在有可靠规则来源和外部参考数据时再纳入已完成范围。

## 开发者说明

本节面向修改代码的人。模块地图、约定和新增工具/页面的步骤见 [AGENTS.md](AGENTS.md)，整体架构见 [docs/architecture.md](docs/architecture.md)。

### 项目结构

`app/` 计算、输入校验与接口：`tools.py` 工具注册表（MCP 工具、REST 路由与对话可用工具都由它生成），`mcp.py` MCP 核心，`main.py` FastAPI，`stdio.py` stdio MCP，`cli.py` 命令行，`ganzhi.py` 与 `localtime.py` 等单一来源模块，以及各计算引擎与功能模块（`advanced.py` 含大运与边界图）；`static/` 本地 Web（无构建步骤，工作台脚本按 `static/index.html` 的顺序加载：`core/` 共用部分、`feature/` 各功能、`app/` 页面外壳与启动）；`skills/` 18 个 Skill；`docs/rules/` 可访问规则资源；`tests/` 测试；`../.github/workflows/xuanshu.yml` CI（Viper 仓库根目录）；`Dockerfile`/`compose.yaml` 容器文件；`scripts/build_release.py` 可复现 ZIP 打包与 SHA-256 校验（执行 `make release`）。正式能力状态以 `GET /api/capabilities` 和 `TEST_REPORT.md` 为准。

### 测试与检查

```bash
python -m pip install -r requirements-dev.txt
python -m pytest -q
python -m pip install -r requirements-lint.txt   # ruff 与 mypy，版本固定；mypy 要读运行依赖的类型，须与 requirements.txt 装在同一环境
ruff check .                             # 代码检查，配置在 pyproject.toml
mypy                                     # 类型检查，须无报错
python scripts/http_smoke.py            # 真实 Uvicorn HTTP + REST + MCP 回归
python scripts/sync_inventory.py        # 文档里提到的工具、资源、提示模板与 Skills 数量须与 app.mcp.inventory() 一致；加 --write 改写
python scripts/build_i18n_extra.py --missing   # 列出缺少英文/日文的中文字符串，须为空
for f in static/*.js static/*/*.js; do node --check "$f" || exit 1; done
node tests/vault_smoke.cjs               # WebCrypto 加密/解密/篡改防护
python scripts/init_docker_local.py       # 可选：Docker 首次创建随机令牌
# docker compose up -d --build && python scripts/docker_smoke.py  # 可选：需 Docker CLI
python scripts/browser_smoke.py         # 可选：本机需安装 Playwright + /usr/bin/chromium（或用 --chromium 指定路径）
python scripts/build_release.py         # 将完整源码打包到上级目录
python scripts/eval_crosscheck.py       # 可选：先 pip install -r docs/evals/requirements.txt，与独立开源库逐日对照
```

`browser_smoke.py` 在真正的 Chromium 中执行 UI 交互，通过 Python 桥接调用实际 FastAPI TestClient；**不是公网网络 E2E**。浏览器测试截图默认保存到 Git 忽略的 `.artifacts/browser-smoke/`，不会覆盖仓库内的展示截图；仅在需要明确更新展示素材时，使用 `scripts/browser_smoke.py --screenshots-dir screenshots`。实际测试数与环境详情、历次验收记录（包括 Windows 与 Python 3.15 实机回归）见 [`TEST_REPORT.md`](TEST_REPORT.md)；发现与未完成项的严重级别见 [`docs/ADVANCED_AUDIT.md`](docs/ADVANCED_AUDIT.md)、[`docs/DEEP_AUDIT.md`](docs/DEEP_AUDIT.md)。CI 有一个代码检查任务（在 Python 3.12 上运行 `ruff check .` 和 `mypy`，版本固定在 `requirements-lint.txt`）；Python 3.11–3.13 运行测试、HTTP 与 wheel 冒烟、脚本语法检查和发行包构建；另有装了 iztro-py 0.5.0 的 Python 3.15 任务和 Docker 任务。

### 全工具验收与 Windows 本地检查

严格的全工具契约审计逐项测试 **34 个 MCP Tool 与对应 REST 的输出一致性**。未安装的可选 `iztro-py` 必须明确返回「依赖未安装」，不允许被计算成功计数。

```bash
python scripts/full_functional_audit.py
python scripts/full_functional_audit.py --json
```

Windows 本机验收脚本位于 `scripts/windows_acceptance.ps1`。它只在当前项目 `.venv` 安装测试依赖，可选安装独立 `iztro-py==0.5.0` 与 Playwright，执行 pytest、全 MCP Tool→REST 对照、真实 loopback HTTP、CLI、Node WebCrypto 与本地 Chrome DOM，并执行 **Chrome 直接访问 Uvicorn HTTP** 的端到端检查（`scripts/windows_browser_e2e.py`），区别于页面请求桥接测试；此项不等于公网部署验收。**Docker 是否能启动以实际 `docker info` 为准，脚本不会自动公开发布容器。**

```powershell
cd <xuanshu 文件夹>
powershell -ExecutionPolicy Bypass -File .\scripts\windows_acceptance.ps1
```

这里的全部 MCP 工具对照是**接口可用性与一致性**，不是各项术数的独立正确性认证。公网 OAuth 登录、真实远程 ChatGPT/Claude MCP 客户端连接与 Docker 容器运行仍须单独完成。

### Python wheel 与发行包

除源码 ZIP 与 Docker 外，支持生成标准 Python wheel。构建时将 `static/`、`docs/rules/`、`skills/` 复制进 Python 安装包，安装后 Web 页面、MCP 资源及 Agent Skills 不依赖当前工作目录：

```bash
python -m pip wheel . --no-build-isolation --no-deps -w dist
python -m pip install dist/xuanshu-0.1.0-py3-none-any.whl
xuanshu tools
uvicorn app.main:app --host 127.0.0.1 --port 8000
python scripts/wheel_smoke.py   # 在源码仓库中执行：临时独立安装并验证 wheel
```

分发包名与可执行命令为 `xuanshu`；内部兼容的 Python 模块路径暂为 `app.*`，保持原有 stdio / CLI 配置不失效。wheel 的 PEP 440 版本字符串必须为 `0.1.0`，项目未发布标签始终为 **`v.0.1.0`**。构建脚本不会把 `.artifacts` 测试截图、`.env.local` 等真实环境配置或私钥文件打进发行包，校验器也会拒绝这些路径。

**项目名称：** **玄枢 · XuanShu**；Python 包名、Docker 服务名和 MCP 服务标识统一为 `xuanshu`，命令行安装入口为 `xuanshu`。名称尚未进行商标或域名可用性调查。

## 许可

项目 AGPL-3.0-only。Swiss Ephemeris / pyswisseph 为 AGPL / 商业双许可，**闭源或商业部署前必须自行核对授权义务**。详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
