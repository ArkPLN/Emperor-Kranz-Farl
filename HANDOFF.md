# 帝国编年 · 工作交接文档

> 项目：Warhammer-Empire 风格的单页策略界面原型（静态 HTML/CSS/JS，无构建）。
> 当前工作区：仓库根目录（`app.js` 与 `content/` 所在目录）。
> 本文记录截至本次交接的**实际代码状态**，供换对话 / 换环境后继续开发。

## 0. 先看这里

- **游戏已拆成双入口（共用同一份 `app.js`）**：
  - `index.html` = 玩家入口：无工作台、无编辑 / 导入导出、无 `window.__game` / `window.__renderAll`，忽略定义类 `localStorage`，只读取 `content/ekf-content.js` 的 `window.__EKF_CONTENT__` 种子。
  - `dev.html` = 开发入口：保留完整工作台；定义保存到 `localStorage`，优先于种子；点工作台「发布」下载 `ekf-content.js`，手动覆盖 `content/ekf-content.js` 后玩家入口即可看到（没有自动写文件机制，均为手动发布）。
  - `app.js` 用 `const IS_DEV = Boolean($('#workbench'))` 判断模式；事件 / 动议 / 诏令 / 遣使的**运行时弹窗**绑定已从编辑器初始化中拆出（`bindEventRuntime` / `bindMotionRuntime` / `bindEdictRuntime` / `bindEnvoyRuntime`），玩家入口也会绑定。
  - 启动末尾会执行一次 `settle()`，刷新后条件已满足的种子 / 存档效果、事件、动议立即触发。
- **引擎已升级条件组与 X（否决/取消）**：事件 `conditionGroups` / `vetoGroups`，独立效果 `triggerGroups` / `vetoGroups` / `endGroups`，内嵌效果 `vetoGroups` / `endGroups`（旧字段兼容读取）。工作台效果/事件编辑器已改为条件组（组内与、组间或）与多组否决/取消；事件效果行有单条取消/否决条件。新增 `tree.html` + `tree.js` 事件与效果路线图，`dev.html` 右下角固定图标打开（`.tree-link` 已移出顶栏，顶栏 `.topbar` 恢复品牌 / 行动栏 / 纪年三栏）；路线图已带完整图形编辑器：本地草稿 `localStorage['ekf.tree.draft.v1']`（`{content, manualPositions, draftGates, draftConds, updatedAt}`）、侧边栏拖出新实体 / 条件 / 与门 / 关系箭头、导出 JS / JSON（保留 `armyTypes/allyFactions/armyUnits/allyUnits` 等全部种子字段）、清除草稿；完整图例默认收起并记住状态（`ekf.tree.legendOpen`）。拖动 / 侧栏拖入时左侧实时提示落点结果，且**菱形列与事件本体是独立吸附对象**：条件 / 日期条件对准已有菱形列（整列 `cond-col-guide` 高亮）→并入该组（组内全部满足，且，竖向排列）；对准事件本体（只高亮事件，菱形簇上沿不再覆盖事件本体）→新建「或」条件组（组间任一满足，横向排列，左侧插到最前 / 右侧或其它位置追加）；节点尚无菱形簇时先作为第 1 组；动议统一扁平 `conditions`（全部满足，且，竖向同列）；拖到空白→浮动条件存 `draftConds`。**已吸附的触发小条件菱形可直接拖动**（`data-cond-drag`）：拖到别的菱形列或事件本体→改挂 / 另起「或」组，拖到空白→从所属节点移除并转为浮动条件。**效果同样分串联 / 并联吸附对象**：对准事件 / 动议右侧已有同组效果行（整行 `effect-row-guide` 高亮）→并入该选项的同一组（串联/同时触发）；对准事件 / 动议本体（只高亮节点）→新建并联选项（并联/非同时触发；尚无选项效果行时先作为第 1 组即选项 1，已有则追加新选项）；对准已有条件菱形→高亮该列并挂到所属节点选项；独立效果与新效果走同一 `effectSnapTargetAt` 判定。**已吸附的内嵌效果可直接拖动**：拖到别的效果行（含动议过期效果行 `exp`）→并入该组，拖到同一事件 / 动议本体→拆成并联新选项，拖到别的事件 / 动议→改挂，拖到空白→解绑为独立效果，拖到时间轴→解绑并添加日期条件。画布内节点两轴自由拖动；松手落点在时间轴附近（`pt.y >= axisY - 46`）则按中心月份吸附：带日期节点改写触发组内日期，无日期节点添加日期条件，拖到别处写 `manualPositions` 保持自由位置（日期不变）。内嵌效果拖出时：留在原效果行附近→复位；落到同一事件 / 动议的另一效果行或其它事件 / 动议（效果行、本体、条件菱形）→改挂 / 重分组；落到同一事件 / 动议本体→拆成并联新选项；时间轴附近→解绑并添加日期条件；非时间区空白→解绑为自由独立效果（保留代号，`target/value` 转 `mods`，保留否决/取消组，写 `manualPositions`）；详情里也可「解绑为独立效果」/「删除此效果」。右侧可视化编辑器对齐工作台：事件触发/否决条件组、选项（增删、条件 all/any、选项效果）、内嵌效果（名称/期限/目标/数值、否决/取消组、解绑/删除）、独立效果（多条修正、触发组含「立即」、否决/取消组、仅手动）、动议（扁平触发条件、选项与效果、过期效果）、诏令/外交/行动（关联事件下拉、`visible` / `exec` 扁平条件）、条件类型与参数；条件组支持加组/删组、同组加条件、并入上一组（且）/另起一组（或）。修改后的整页重载通过 `sessionStorage['ekf.tree.reopen' / 'reopenScroll' / 'reopenViewport']` 保持详情、面板滚动位置与画布视口；详情面板贴在顶栏（含完整图例）下方，不遮住顶部导出 / 清除草稿 / 缩放按钮。已用真实鼠标（CDP 指针 / HTML5 拖放）回归通过，详见 README「条件与结算」。**最新改动**：① 时间轴自动轨道改为按每条轨道自身最大占用高度紧凑排列（`DATED_LANE_GAP=26`），带日期节点吸附后可在时间轴上自由上下拖动排布——草稿 `manualPositions[id]` 支持只写 `{ y }`，横向仍跟随日期月份对齐（布局时 `x = tickX(dateMonth) - mainW/2`），改日期保留纯纵向排布，拖出时间轴则恢复 `{ x, y }` 自由摆放；侧栏新建带日期节点也写 `{ y }`。② `dev.html` 的路线图入口从顶栏左侧移到右下角固定圆形按钮（`right:6px; bottom:6px; 30px`），顶栏恢复 `.brand / .actions / .era` 三栏。③ 所有关系连线（普通 / 否决 / 取消 / 与门输入输出 / 来源触发 / 草稿与门）增加透明命中路径 `.edge-hit`（`stroke-width: 8`，悬停可见线加粗），点选后 `.edge-group.is-selected` 并打开 `edge:N` 详情，可点「删除此连线」或按 Delete / Backspace 删除；`edge.meta` 记录 `cond / group / external / draft-input / draft-output` 来源，`removeEdgeRelation` 回写种子（与门→目标删整组，来源只清 `eventCode`），装饰性 `.attach-line` / `.dia-link` 不参与删除。**再更新**：时间轴终点固定 `TIMELINE_END_MONTH = monthIndex(2522, 12)`（`endMonth = max(2, 2522-12, maxMonth+1)`，实际覆盖 2502-01 ~ 2522-12）；初始缩放改为固定 100%（移除 `fitScale` 自动适配），画布 `.viewport` 直接左右滚动。非时间区加高：`rowH = maxH + 96`、`nonTimeStartY = 64`、`axisY = nonTimeBottom + 104`。
- **右栏曾经做过一次“全部统一成利益集团卡片”的重构，已按用户备份回滚。** 现在的右栏是回滚后的基线 + 后续局部功能，不是统一的利益集团栏。不要按“所有右栏分组都是卡片”理解当前代码。
- 项目已纳入 Git 版本控制；继续大改前先确认工作区状态或留分支/快照。
- `废案/` 目录和 `阿尔道夫的政治生态.docx` 是用户内容，未修改，不要清理。
- 主预览图 `preview.png` 是回滚时的旧截图，**后续右栏、皇室行动、军队等改动没有更新进去**。
- 所有运行时业务状态都不持久化；只有定义写入 `localStorage`。换地址 / 换浏览器会看不到旧定义。

## 1. 运行

```powershell
# 在仓库根目录运行
python -m http.server 4173 --bind 127.0.0.1
```

访问 `http://127.0.0.1:4173/dev.html`（开发，带工作台）或 `http://127.0.0.1:4173/index.html`（玩家，只读种子）。也可以直接双击对应 HTML，但舆图和 `localStorage` 的稳定性不如本地服务。

- 无构建、无 npm 依赖；改完直接刷新。
- 语法检查：`node --check app.js`。
- `_dev20/`、`_dev21/` 保留了早期无头浏览器截图与 CDP 测试残留，不参与游戏运行。
- 仅开发入口（`IS_DEV` 为真时）会在 `app.js` 末尾暴露 `window.__game` 和 `window.__renderAll`，便于调试 / 测试。

## 2. 文件

| 文件 | 说明 |
| --- | --- |
| `index.html` | 玩家入口：顶栏、左栏、舆图框、右栏、事件/动议窗口、诏令/遣使/皇室行动/调拨军队覆盖页；**无工作台** |
| `dev.html` | 开发入口：在玩家入口基础上带工作台 |
| `content/ekf-content.js` | 正式内容种子 `window.__EKF_CONTENT__`；玩家入口只读取它，由工作台「发布」下载后手动覆盖 |
| `app.js` | 全部逻辑（数据、条件、结算、渲染、工作台、编辑器）；按入口自动切换玩家 / 开发模式 |
| `styles.css` | 全部样式（暗色鎏金，单文件） |
| `README.md` | 使用说明与操作 |
| `DESIGN.md` | 数据模型、引擎、扩展指南 |
| `HANDOFF.md` | 本交接文档 |
| `preview.png` | 旧主界面截图（已过期） |
| `assets/map.jpg`、`assets/map-preview.jpg` | 舆图与首屏占位图；不要删 `map-preview.jpg`，页面会用到 |
| `tools/render_map.py` | PDF → 舆图资源 |
| `【纪年2520】...pdf` | 舆图源文件 |
| `废案/`、`阿尔道夫的政治生态.docx` | 用户资料，未改 |

## 3. 当前功能总览

### 3.1 地图与顶栏

- 地图：PDF 渲染出的图片，仅缩放 / 拖拽，无交互热点。
- 顶栏四个按钮（全部已实装）：
  1. **颁布诏令** → 诏令覆盖页；
  2. **皇室行动** → 行动覆盖页；
  3. **调拨军队** → 军队覆盖页；
  4. **遣使列国** → 遣使覆盖页。
- 四个覆盖页互斥，打开一个会关闭其余。
- 顶栏原来的「御前会议」「调拨军费」已不再存在；右栏的「御前议会」是另一个实体，未改。

### 3.2 左栏

- 帝国状态：财政 / 军事 / 外交 / 帝国发展 / 利益集团满意程度。
- 7 档（每 5 点一档，基准 0）：
  - 危急 ≤ −11
  - 差 −10 ~ −6
  - 略差 −5 ~ −1
  - 平衡 0 ~ 4
  - 略好 5 ~ 9
  - 好 10 ~ 14
  - 极佳 ≥ 15
- 点状态项展开：近期影响（永久修正，6 个月窗口，之后折叠为「更早的永久修正」）、生效效果（active）、总修正。
- 事件待处理时，左栏出现「事件」行；必须全部处理完才能推进时间。
- 默认只有第一个状态展开。

### 3.3 右栏

右栏是回滚后的结构 + 后续局部改造：

- **机构面板**：国务委员会 / 选帝侯委员会 / 各教派，独立面板，可各自展开收起。
  - 国务委员会：显示「6 席 · 名单待补充」，展开是占位成员行（**未**改成卡片）。
  - 选帝侯委员会：平均满意度；展开后是 **10 张选帝侯卡片**（姓名、选帝侯标签、忠诚徽记、满意度刻度）。
  - 各教派：**平均满意度**；展开后是 **5 张教派卡片**（西格玛 / 乌尔里克 / 塔尔 / 莫尔 / 维蕾娜），每张显示当前各教派总满意度。
  - 选帝侯 / 教派成员卡片可再点开（二阶）看近期影响 / 生效效果 / 总修正：
    - 选帝侯：按 `group:*electors` 的全体满意度修正，总修正取个人 `satisfaction`；忠诚只以徽记显示。
    - 教派：按 `group:cults` 的修正；当前没有每教派独立数值，5 张卡共用同一个 `game.groups.cults`。
- **其它利益集团**：原先 6 张集团卡片（御前议会、瑞克领议会、阿尔道夫议会、瑞克领军队、帝国人民支持、帝国商人支持）。
  - 面板标题可整体收起 / 展开；当前**默认收起**。
  - 面板内有一行「平均满意度」（只统计 5 个有满意度的集团，不包括御前议会；没有影响力标签）。
  - 每张集团卡片可点开看近期影响 / 生效效果 / 总修正（御前议会不计满意度，显示说明）。
  - 卡片展开状态在月份重渲染后保留；面板收起状态不持久化。
- 右栏整列滚动条：`overflow-y: scroll` + `scrollbar-gutter: stable`，宽度不再随内容出现/消失跳动。
- **默认状态**：三个机构面板收起；其内成员卡片收起；其它利益集团面板收起；其它利益集团卡片收起。机构面板的满意度摘要和「其它利益集团」平均满意度行仍可见。

### 3.4 时间与提示

- 右上角纪年从 2502 年 1 月开始，按月推进；有待处理事件时禁止推进。
- 提示最多同屏 **12** 条。
- 新提示带高光；鼠标扫过才去高光，移出后 3 秒消失；不扫过则保留；点按立即关闭。
- 提示文案含当前年月。

### 3.5 事件 / 动议 / 诏令 / 外交

- **事件**：
  - 多条件（AND）+ 统一延迟 `delayMonths`；条件持续满足 N 个月才触发，中途重置。
  - 条件满足后进入待处理；处理完所有事件才能推进。
  - 单选：点一个选项直接结算；多选：勾选多个后点「确认选择（N）」。
  - 选项效果可为空（纯文本 / 对话分支）。
  - 每个选项可设条件，`conditionMode: 'all' | 'any'`；不满足的选项置灰并显示条件。
  - 事件必须至少有一个**无条件选项**（保存时校验，防死锁）。
  - 选项序号按原始顺序记录进 `game.eventChoices[code]`，多选会记录多个序号。
- **动议**：
  - 运动 / 提案 / 要求；条件 + 延迟；倒计时到期施加过期效果。
  - 选项效果可为空；选项条件支持全部 / 任一。
  - 选项全部有条件时，倒计时必须 > 0（保存时校验）。
- **诏令**：
  - 显示条件 + 执行条件；一次性颁布；关联事件触发；页面为地图内下滑覆盖页。
- **外交（遣使）**：
  - 特派使团 2 支（`2/2`）；每次出使占用 1 支，耗时 N 月后触发关联事件；事件解决后对应使团恢复。
  - 可同时派 2 支；0/2 时无法再派；外交定义有显示条件 / 出使条件 / 文本 / 对象。
- 以上实体均可在工作台库中搜索、编辑、删除；定义保存在 `localStorage`。

### 3.6 皇室行动

- 顶栏「皇室行动」打开地图内下滑页，结构与遣使一致。
- **行动力**：
  - 初始 4、上限 4；每次发起消耗 1 点。
  - 每 3 个自然月自动 +1（按 `(year*12+month) % 3 === 1`：2502-04、07、10…）；与行动是否完成、是否有行动进行中无关。
  - 行动力是**消耗制**，不按行动占用；可同时发起多个；事件解决后不返还。
  - 右侧令牌显示 `当前/上限`；0 时为占用态，部分可用时为部分态。
- **行动定义**：
  - 代号、名称、分类、耗时（≥1）、触发事件、显示条件、发起条件、文本。
  - 分类固定为：内政 / 军事 / 外交 / 宗教 / 财政 / 其它（`ACTION_CATEGORIES`）。
- 发起后任务进入 `game.royalActions`；耗时归零触发关联事件并打开事件窗口；事件解决后任务移除并计入 `completedActions`。
- 行动力已扣除，不返还。
- 行动完成后可再次发起（无一次性限制）。
- 工作台第六个页签「行动定义」，带行动库、搜索、编辑 / 删除。

### 3.7 军队与编制

- 顶栏「调拨军队」打开军队覆盖页（只读展示，尚无实际调拨结算）：
  - **上半部分：瑞克领军队**。每行显示内部编号、番号、类型、编制、战斗力摘要；点选展开：
    - 内部编号、军队类型、编制情况（满编 / 残编 / 空编）、训练程度（民兵 / 常规 / 精锐 / 禁军）、战斗力 1–10。
    - 战斗力条是一条横向轨道，从左到右按比例填充（不再是一格格竖排）。
  - **下半部分：盟友军队**。按归属分组（默认各省省兵 / 魔法学院 / 工程学院，可新增分类）；每行显示内部编号、名称、归属、战斗力、调拨难度；点选展开：内部编号、归属、战斗力 1–10、调拨难度（低 / 中 / 高 / 极高）。
- **内部编号**：
  - 瑞克领 `RK-001` 起，盟友 `AL-001` 起；编辑器只读，新单位自动生成。
  - 页面、详情、列表、效果目标标签都显示编号。
  - 效果仍按 `uid` 引用，改名不会断效果；编号供后续玩家建军 / 重命名使用。
- **工作台编辑页**：
  - 「**帝国编制**」：内部编号（只读）、番号、军队类型、编制情况、训练程度、战斗力；带类型分类管理（输入新类型 → 添加 / 标签删除）。
  - 「**盟友编制**」：内部编号（只读）、名称、归属、战斗力、调拨难度；带归属分类管理。
  - 分类保存在 `ekf.army-types` / `ekf.ally-factions`；新增分类立即进入下拉、军队页分组和效果目标。删除时若仍被番号 / 部队使用会被拦下；最后一个分类不能删。
  - 编辑器保存的是**编制初设定**；当前值 = 初设 + 效果增量。
  - 占位数据：瑞克领 6 个番号，盟友 7 支部队（3 + 2 + 2）。后续可替换为正式详细列表。
- **编制效果**：
  - 效果目标新增「瑞克领军队编制」「盟友军队编制」两组：
    - 军队：`army:<uid>:combat`（战斗力 ±）、`:strength`（编制等级 ±1）、`:training`（训练等级 ±1）
    - 盟友：`ally:<uid>:combat`（战斗力 ±）、`:difficulty`（调拨难度 ±1）
  - 增量存入运行期 `armyDeltas` / `allyDeltas`，不修改初设；页面 clamp：
    - 战斗力 1–10；
    - 编制：空编 0 < 残编 1 < 满编 2；
    - 训练：民兵 0 < 常规 1 < 精锐 2 < 禁军 3；
    - 调拨难度：低 0 < 中 1 < 高 2 < 极高 3。
  - 效果编辑器有提示「编制 / 训练 / 调拨难度按等级 ±1，战斗力按数值 ±」。
  - 当前不支持用效果改变军队类型 / 盟友归属（它们是分类字段；如需“设置类别”的效果要另做机制）。
- 军队页 / 编制初设 / 效果增量都不持久化增量；定义保存，效果通过持久化效果定义触发。

### 3.8 工作台（左下角，仅 `dev.html` 开发入口）

玩家入口 `index.html` 没有工作台 DOM，也没有 `window.__game` / `window.__renderAll` 调试钩子。开发入口 8 个页签：

1. 效果定义
2. 事件定义
3. 动议定义
4. 诏令定义
5. 外交定义
6. 行动定义
7. 帝国编制
8. 盟友编制

- 每个定义库都有搜索框（空格分词 AND，Esc 清空）、计数、编辑 / 删除。
- 页签较多，`.wb__tabs` 已允许换行。
- 效果编辑器包含触发条件、消失条件、修正列表；修正目标由 `targetOptions()` 动态生成。
- 导出 / 导入按钮在工作台右上角（`#content-export` / `#content-import`）。

### 3.9 导出 / 发布 / 导入（仅 `dev.html`）

- 导出的 JSON 文件名：`ekf-content-<年>-<月>.json`。
- **发布**：下载 `ekf-content.js`（`window.__EKF_CONTENT__ = {...};`），覆盖 `content/ekf-content.js` 后玩家入口即可加载这份正式内容。
- 导出 / 发布都包含八个库：效果、事件、动议、诏令、外交、行动、帝国编制、盟友编制；另附军队类型分类、盟友归属分类；运行期字段（`triggered`、`autoFired` 等）剥离。
- 导入覆盖对应 `localStorage` key 后整页重载。
- 玩家入口忽略定义类 `localStorage`；若工作台刷新后看到的是旧定义，先确认是在 `dev.html` 且当前开发浏览器有本地存档。
- 注意：旧版内容 JSON 如果没有 `armyUnits` / `allyUnits`，导入会写入空数组，覆盖当前编制；导入旧文件前先备份编制。

## 4. 规则速查

- 效果期限 `months`：
  - `> 0`：生效 N 个月；
  - `0`：永久（立即应用，进「近期影响」，不撤回）；
  - `< 0`：持续（不自然到期，可被取消；进「生效效果」）。
- 近期影响窗口：`RECENT_MONTHS = 6`。
- 判定条件 `checkCondition(cond, fallback)`；空条件返回 fallback。
- 效果触发类型来自 `EFFECT_TRIGGER_TYPES`（立即 / 手动 + 所有条件类型）。
- 条件类型：
  - `date`、`status`、`satisfaction`
  - `eventDone`、`eventFired`、`eventOption`
  - `effectActive`、`effectCancelled`
  - `motionActive`、`motionResolved`、`motionExpired`
  - `edictIssued`
  - `actionLaunched`（行动发起过）
  - `actionActive`（行动进行中，含等待事件）
  - `actionDone`（行动完成 = 关联事件已解决）
- 行动「完成」的语义：关联事件解决才计入 `completedActions`；倒计时归零、事件待处理时仍算「进行中」。
- 选帝侯 / 教派 / 其它利益集团对应的是「满意度」；选帝侯额外有忠诚度（三档：居心叵测 / 疑心渐起 / 忠心耿耿）。
- 教派面板显示「平均满意度」；选帝侯面板显示「平均满意度」；其它利益集团平均行只统计有满意度字段的 5 个集团。
- 通知最多 12 条，悬停去高光，鼠标移出后 3 秒淡出。

## 5. 数据与存储

### 5.1 持久化 key（都是定义 / 配置；仅开发入口读写）

玩家入口 `index.html` 不读写这些 key，只使用 `content/ekf-content.js` 的 `window.__EKF_CONTENT__` 种子；开发入口 `dev.html` 的 `localStorage` 优先于种子。

| key | 内容 |
| --- | --- |
| `ekf.effect-defs` | 效果定义 |
| `ekf.events` | 事件定义 |
| `ekf.motions` | 动议定义 |
| `ekf.edicts` | 诏令定义 |
| `ekf.diplomacy` | 外交任务定义 |
| `ekf.actions` | 皇室行动定义 |
| `ekf.army-types` | 军队类型分类 |
| `ekf.ally-factions` | 盟友归属分类 |
| `ekf.army-units` | 瑞克领军队编制 |
| `ekf.ally-units` | 盟友军队编制 |

- 读档归一：效果期限为非数字 → `-1`；数组字段补空；分类非法值回退到内置默认。
- 没有 storage 时：军队 / 盟友使用 `ARMY_UNIT_SEEDS` / `ALLY_UNIT_SEEDS` 占位；分类使用 `ARMY_TYPES` / `ALLY_FACTIONS`。
- 删除最高编号的番号后新建，编号可能按当前最大值续号（未做永久序列号）。

### 5.2 运行期状态（刷新重置）

- `game.empire` / `game.groups` / `game.electors`
- 生效效果 `active`、近期 `recent`、取消记录
- 事件 fired/pending/completed/choices
- 动议 fired/pending/resolved/expired
- 诏令 issued
- `envoy`（2 支特派使团，missions）
- `actionPoints`（4）、`royalActions`、`launchedActions`、`completedActions`
- `armyDeltas` / `allyDeltas`（编制效果增量）

### 5.3 核心数据结构（简）

```js
// 效果定义
{ uid, name, code, months, delayMonths, trigger, end, mods: [{ target, value }] }

// 事件
{ uid, code, name, text, conditions: [], delayMonths, selection: 'single'|'multi',
  options: [{ uid, text, conditions: [], conditionMode: 'all'|'any',
              effects: [{ uid, code, name, months, target, value, end }] }] }

// 对外交 / 行动 / 军队等详见 DESIGN.md 与 app.js 顶部数据区

// 军队
{ uid, code, name, type, strength, training, combat }
// 盟友
{ uid, code, name, faction, combat, difficulty }
// 外交
{ uid, code, name, target, months, eventCode, text, visible: [], exec: [] }
// 行动
{ uid, code, name, category, months, eventCode, text, visible: [], exec: [] }
```

## 6. 关键实现位置（app.js）

| 功能 | 关键函数 / 位置 |
| --- | --- |
| 全局状态 | `game` 初始对象（约文件前部）、`loadActions` / `loadArmyUnits` / `loadAllyUnits` / 分类 load/persist |
| 条件 | `CONDITION_TYPES`、`conditionArgsHtml`、`readConditionArgs`、`checkCondition`、`describeCondition` |
| 效果目标 | `TARGET_GROUPS`（静态）、`targetOptions()`（动态追加军队 / 盟友）、`targetLabel`、`applyMod` |
| 编制初设 / 当前值 | `currentArmyUnit` / `currentAllyUnit`；`renderArmyPage` 用当前值；编辑库用初设 |
| 结算 | `applyDefinition`、`cancelActive`、`autoTriggerEffects`、`autoTriggerEvents`、`autoTriggerMotions`、`settle` |
| 时间 | `advanceMonth`（先行动力恢复判定，再 `tickEffects` / `tickMotions` / `tickEnvoy` / `tickRoyalActions` / `advanceDelays` / `settle`） |
| 遣使 | `launchMission`、`tickEnvoy`、`fireEnvoyEvent`、`freeEnvoyMission`；`resolveEvent` 里回收 |
| 皇室行动 | `launchRoyalAction`、`tickRoyalActions`、`fireRoyalEvent`、`freeRoyalAction`、`renderRoyalPage` |
| 军队 | `renderArmyPage`、`armyUnitMarkup`、`allyUnitMarkup`、`initArmy`、`initArmyEditor` |
| 编制分类 | `loadArmyTypes` / `loadAllyFactions`、`addArmyType` / `deleteArmyType`、`addAllyFaction` / `deleteAllyFaction` |
| 右栏机构 | `orgMarkup`、`renderOrgs`、`toggleOrg`、成员卡 `electorCards` / `cultCards`、`cardDetailMarkup` |
| 其它利益集团 | `cardMarkup`、`renderFactions`、`factionDetailMarkup`、`renderFactions` 的平均满意度行 |
| 工作台 | `initWorkbench`、`initEvents`、`initMotions`、`initDiplomacy`、`initActionEditor`、`initArmyEditor` |
| 导出导入 | `exportContent`、`importContent` |
| 测试钩子 | `window.__game`、`window.__renderAll` |

## 7. 已验证内容（最近测试）

- 行动：同时发起 4 个行动 → 行动力 4/4 → 0/4；第 1 个月触发关联事件；事件解决后 `completedActions.Act1 = 1`；第 4 个月行动力恢复 1/4，其余 3 个行动仍在进行。
- 行动触发：效果以「行动已发起 ACT1」为触发，发起后立即生效（国库 +5）；事件以「行动已完成 ACT1」为条件，关联事件解决后进入待处理。
- 行动编辑：行动库保存、分类字段、关联事件下拉、导出包含行动。
- 军队：默认 6 个番号 / 7 支盟军，分组 各省省兵 3 / 魔法学院 2 / 工程学院 2；展开详情正常。
- 军队编辑：新增番号 RK-007、新增盟友 AL-008；新增类型「长枪兵」/ 归属「雇佣兵」后，下拉、页面分组、导出和本地存储同步。
- 编制效果：初设 8/满编/精锐 + 效果 +2 战斗力 / -1 编制 / +1 训练 → 军队页当前 10/残编/禁军；编辑器仍显示初设 8/满编/精锐；盟友难度 高 +1 → 极高。
- 战斗力条：单条横向填充，高度 5px；不再竖排。
- 右栏：默认全部收起；机构面板和成员卡 / 其它利益集团卡片各自展开；重渲染保留展开状态；滚动条占位稳定。
- 通知：12 条上限；3 秒后移出高光提示消失。
- 事件：单选 / 多选、选项条件全部 / 任一、无效果选项、事件保存修复均已验证。

## 8. 已知限制 / 待办

1. 军队详细列表尚未提供，当前只有占位数据；收到正式表后需要替换种子或通过编辑器导入。
2. 军队页目前只是展示 / 展开，没有实际「调拨」结算（消耗、移动、战斗等）。
3. 编制效果目前只覆盖战斗力、编制等级、训练等级、调拨难度；**军队类型 / 盟友归属是分类字段，不接受数值效果**。如果需要「改变类别」的效果，需要另设 set 型机制。
4. 教派卡片共用 `game.groups.cults`，没有每个教派的独立数值 / 独立目标；选帝侯二阶详情读的是全体选帝侯满意度修正，忠诚只显示徽记。
5. 行动分类固定为 6 项；行动力回复按自然月的 3 个月周期，初始 4 点。
6. 「行动完成」指关联事件解决；等待事件期间仍是「进行中」。
7. 行动力已扣除，事件解决不返还；行动完成后可再次发起。
8. 图鉴 / 军队编辑器的新增分类暂未做重命名；删除被使用中的分类会被拦下。
9. 删除最高编号的番号后新建，编号可能按当前最大值续号（未做独立永久序列）。
10. 旧内容 JSON 缺少军队编制字段时，导入会写入空数组（会覆盖当前编制）；导入前备份。
11. 右栏展开状态只在重渲染间保留，刷新页面会回到默认收起。
12. `preview.png` 已过期；README 的个别截图描述可能落后于代码。
13. 没有自动化测试集、没有 Git；建议先初始化版本控制，再继续大改。
14. 右栏「国务委员会」仍是占位成员行，没有改成选帝侯 / 教派那种卡片。

## 9. 接下来可以做什么

- 用正式军队表替换 `ARMY_UNIT_SEEDS` / `ALLY_UNIT_SEEDS`，或通过「帝国编制 / 盟友编制」录入。
- 引入玩家建军 / 重命名 UI：沿用 `uid` 作技术引用、`code` 作内部编号；注意编号稳定性。
- 如需编制效果覆盖类型 / 归属，再设计 set 型效果或分类级效果。
- 如需要每个教派独立数据，新增 `game.cultMembers` 并让 `group:cults` 效果分发到成员。
- 加自动化回归（无头浏览器）与 Git 基线；更新 `preview.png`。

## 10. 给下个对话的操作提醒

- 先读本文件 + `README.md` + `DESIGN.md`；当前右栏**不要**按统一卡片重构。
- 任何大改先确认语义并用 Git 留快照。
- 不要删 `assets/map-preview.jpg`。
- 不要清理 `废案/` 和 `阿尔道夫的政治生态.docx`（docx 的作者姓名元数据已在公开上传前清除）。
- 本地服务如果挂掉，在仓库根目录运行：
  ```powershell
  python -m http.server 4173 --bind 127.0.0.1
  ```
- 改完先 `node --check app.js`，再用浏览器检查；`window.__game` / `window.__renderAll` 仅在开发入口可用于调试。
