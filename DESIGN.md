# 帝国编年 · 开发设计说明（DESIGN）

> 给后续会话 / 开发者看的“实现地图”。README 面向使用者，这里写数据模型、不变量和扩展点。
> 如果只读一个文件：先读本文件，再读 `app.js` 顶部注释。

## 1. 文件与运行

| 文件 | 职责 |
| --- | --- |
| `index.html` | 玩家入口静态骨架：顶栏、左栏、舆图、右栏、事件/动议窗口、诏令 / 遣使 / 行动 / 军队覆盖页（无工作台） |
| `dev.html` | 开发入口：在 `index.html` 基础上带工作台 |
| `content/ekf-content.js` | 正式内容种子 `window.__EKF_CONTENT__`；玩家入口只读，开发入口由 `localStorage` 优先覆盖，工作台「发布」下载后手动覆盖本文件 |
| `styles.css` | 游戏和工作台样式，由 Rspack 编译 |
| `rspack.config.ts` | 游戏与路线图两个构建入口，生成三个 HTML 页面及配套资源 |
| `app.js` | 全部逻辑：数值、条件引擎、效果/事件/动议/诏令/外交/行动、工作台、舆图、通知 |
| `README.md` | 使用说明与操作 |
| `tools/render_map.py` | 从 PDF 渲染 `assets/map.jpg` / `map-preview.jpg` |

`npm run build` 将脚本和样式编译到 `dist/`，保留相对路径和独立的内容文件。`app.js` 是一个 IIFE，入口带 `#workbench` 时为开发模式（`IS_DEV`）。启动时依次执行
`renderTierLegend → renderAll → bindPanels → bindLibrarySearch×4（仅开发）→ initWorkbench → initEvents → initMotions → initEdicts → initDiplomacy → initActionEditor → initRoyal → initArmyEditor → initArmy → initMap → initActions → settle()`。
事件 / 动议 / 诏令 / 遣使的运行时绑定（`bindEventRuntime` 等）两种入口都会执行，只有编辑器部分受 `IS_DEV` 保护。

## 2. 数据流（单向）

```
game（唯一状态源）
  └─ renderAll() → renderDate / renderStatuses / renderOrgs / renderFactions
  └─ renderWorkbenchLists / renderEventList / renderMotionList / renderEdictList
  └─ 条件/事件/动议变化后 settle() 反复结算，再统一重渲染
```

- DOM 不保存业务状态；所有输入在保存时写回 `game`。
- `renderAll()` 只读 `game`，不修改数据（`renderEdictPage` 只读条件）。
- 工作台表单是“临时草稿”，保存/重置时与 `game` 同步。

## 3. `game` 状态

```js
game = {
  year, month, turn,

  empire:  { treasury, army, diplomacy, development, factions },  // 帝国状态总值
  groups:  { reikland, altdorf, cults, army, people, merchants },  // 满意度
  electors:[{ id, name, satisfaction, loyalty }],

  definitions: [],   // 效果定义
  active: [],        // 生效中的效果实例（快照）
  recent: [],        // 永久修正账本（期限 0）

  events: [],        // 事件定义
  firedEvents: {},   // code -> 次数
  pendingEvents: [], // 待处理事件（对象引用）
  completedEvents: {},// code -> 次数
  eventChoices: {},  // code -> [选项序号, ...]（解决时记录）

  motions: [],        // 动议定义
  firedMotions: {},   // code -> 次数
  pendingMotions: [], // 已出现、待解决（快照 + remaining）
  resolvedMotions: {},// code -> 次数
  expiredMotions: {}, // code -> 次数

  edicts: [],         // 诏令定义
  issuedEdicts: {},   // code -> 次数

  diplomacy: [],      // 外交任务定义
  envoy: {            // 特派使团池（运行期，初始 2）
    total: 2,
    missions: [{ missionUid, missionCode, missionName, eventCode, eventUid, remaining, fired }],
  },

  actions: [],        // 皇室行动定义
  royalActions: [],   // 进行中的行动（快照）
  launchedActions: {}, // code -> 是否发起过
  completedActions: {}, // code -> 完成次数
  actionPoints: 4,    // 行动力：上限 4，每 3 个月 +1

  armyTypes: [],      // 军队类型分类（可增删）
  allyFactions: [],   // 盟友归属分类（可增删）
  armyUnits: [],      // 瑞克领军队番号（含 code 内部编号）
  allyUnits: [],      // 盟友军队（含 code 内部编号）
  armyDeltas: {},     // 编制效果的运行期增量（不持久化）
  allyDeltas: {},

  cancelledEffects: {}, // 效果 code -> 取消/到期次数
}
```

## 4. 持久化

| key | 内容 |
| --- | --- |
| `ekf.effect-defs` | 效果定义 |
| `ekf.events` | 事件定义 |
| `ekf.motions` | 动议定义 |
| `ekf.edicts` | 诏令定义 |
| `ekf.diplomacy` | 外交任务定义 |
| `ekf.actions` | 皇室行动定义 |
| `ekf.army-units` | 瑞克领军队编制 |
| `ekf.ally-units` | 盟友军队编制 |
| `ekf.army-types` | 军队类型分类 |
| `ekf.ally-factions` | 盟友归属分类 |

- **只存定义**；运行期状态（生效实例、近期账本、待处理/已完成事件、动议、已颁布诏令、日期）刷新后重置到 2502-01。
- 保存时剥掉运行期字段：`triggered` / `delayCount` / `delayMonth` / `autoFired`。
- 读档时归一期限：`'inf'`、`null`、非数字 → `-1`（持续）；其余转数字。
- `localStorage` 按「协议 + 主机 + 端口」隔离，换地址/浏览器会“看不到旧数据”。

## 5. 时间、量纲、期限

- 时间：`year/month`，每月推进一次；有待处理**事件**时禁止推进（动议不阻断，靠倒计时施压）。
- 七档（每 5 点一档，基准 0）：危急 ≤ −11 / 差 −10~−6 / 略差 −5~−1 / 平衡 0~4 / 略好 5~9 / 好 10~14 / 极佳 ≥ 15。
- 选帝侯忠诚：`< −10` 居心叵测 / `−10~9` 疑心渐起 / `> 9` 忠心耿耿。
- **效果期限 `months`**：
  - `> 0`：N 个月，进入 `active`，每月 −1，到期回退；
  - `= 0`：**永久**，立即结算、永不回退，记入 `recent`；
  - `< 0`：**持续**，进入 `active`（`remaining = Infinity`），不自然过期，可被取消条件/手动取消。
- **近期影响**：`recent` 条目展示 **6 个月**（`RECENT_MONTHS`），之后不再逐条显示，数值汇总为“更早的永久修正”；总值仍包含它们。
- **延迟 `delayMonths`**：条件需**连续满足 N 个月**后才触发；每月检查，中断则计数清零。0 = 立即（由 `settle` 处理）。
- **动议倒计时 `countdown`**：出现时 `remaining = countdown`（0 = 不限期）；每月 −1，归零仍未解决 → 施加 `expiryEffects` 并记入 `expiredMotions`。
- **外交耗时 `months`**：使团出发后每月 −1，归零触发关联事件；事件解决前对应的特派使团保持占用，解决后恢复。使团初始 2 支，页面右上角显示 `可用/总数`（如 2/2）。

## 6. 条件

统一类型（`CONDITION_TYPES`）：

| 类型 | 含义 | 参数 |
| --- | --- | --- |
| `date` | 日期到达 | year, month |
| `status` | 帝国状态档位 | target, op, tier |
| `satisfaction` | 满意度档位 | target, op, tier |
| `eventDone` | 事件已完成 | code |
| `eventFired` | 事件已触发过 | code |
| `eventOption` | 事件选过某选项 | code, option(0-based) |
| `effectActive` | 效果存在 | code |
| `effectCancelled` | 效果取消/到期过 | code |
| `motionActive` | 动议出现中 | code |
| `motionResolved` | 动议解决过 | code |
| `motionExpired` | 动议过期过 | code |
| `edictIssued` | 诏令颁布过 | code |
| `actionLaunched` | 行动发起过 | code |
| `actionActive` | 行动进行中（含等待事件） | code |
| `actionDone` | 行动完成（关联事件解决） | code |

- 求值：`checkCondition(cond, fallback)`；空条件返回 `fallback`（触发条件传 true，取消条件传 false）。
- 描述：`describeCondition`，用于工作台列表、状态详情、动议/诏令页。
- UI：`conditionRowMarkup` + `conditionArgsHtml` + `readConditionArgs`；`eventOption` 是“事件 + 选项”两个联动下拉，切换事件时由 `initWorkbench` 里的全局 `change` 监听刷新选项。
- 效果触发/消失：单选条件（`trigger` / `end`）。事件/动议/诏令：条件数组（AND）。

## 7. 结算引擎（核心）

```
settle()  // 有重入保护 settling
  loop ≤ 40 次:
    autoCancelEffects()   // 生效实例的 end 条件
    autoTriggerEffects()  // delay=0 且条件满足、未 triggered
    autoTriggerEvents()   // delay=0 且条件全满足、未 autoFired
    autoTriggerMotions()  // delay=0 且条件全满足、未 autoFired
  直到无变化
  renderAll / renderWorkbenchLists / renderEventList / renderMotionList
```

每月推进 `advanceMonth()` 的顺序：

1. 行动力恢复：`(year*12+month) % 3 === 1` 时 +1（上限 4），与进行中行动无关；
2. `tickEffects()`：N 月实例 −1，到期 `cancelActive`；
3. `tickMotions()`：倒计时 −1，到期施加 `expiryEffects`；
4. `tickEnvoy()`：使团耗时 −1，归零触发关联事件（打开事件窗口）；
5. `tickRoyalActions()`：行动耗时 −1，归零触发关联事件（打开事件窗口）；
6. `advanceDelays()`：对效果/事件/动议按 `delayMonths` 累计，满足则触发；
7. `settle()`：处理剩余即时触发与级联。

效果落地：`applyDefinition(def)`：

- 应用 `mods`；
- `months === 0` → `recordRecent`；否则 push `active`（快照，避免编辑定义污染已生效实例）；
- `triggered = true`；
- `notify('效果触发', name)`。

效果取消：`cancelActive(instance)`：反向应用 `mods`、从 `active` 移除、`cancelledEffects[code]++`。

## 8. 实体模型

### 效果定义
```js
{ uid, name, code, months, delayMonths, trigger, end, mods: [{ target, value }] }
```
`target` 形如 `empire:treasury` / `group:cults` / `loyalty:<electorId>` / `loyalty:all`。
- 编制目标：`army:<uid>:combat`、`army:<uid>:strength`、`army:<uid>:training`、`ally:<uid>:combat`、`ally:<uid>:difficulty`。
- 编制增量写入 `armyDeltas` / `allyDeltas`，不直接改初设；页面显示 `初设 + 增量` 并 clamp：
  - `combat` 1–10；
  - `strength` 空编 0 / 残编 1 / 满编 2；
  - `training` 民兵 0 / 常规 1 / 精锐 2 / 禁军 3；
  - `difficulty` 低 0 / 中 1 / 高 2 / 极高 3。
- 等级类目标按 ±1 位移（+1 更强/更难）；战斗力按数值 ±。

生效实例：`{ uid, def: snapshot, remaining }`（`remaining` 为 Infinity 表示持续）。
近期账本：`{ uid, code, name, mods, year, month }`。

### 事件
```js
{ uid, code, name, text, conditions: [], delayMonths, selection: 'single' | 'multi',
  options: [{ uid, text, conditions: [], conditionMode: 'all' | 'any', effects: [{ uid, code, name, months, target, value, end }] }] }
```
- 效果代号：`<事件代号>#1`、`#2`…（按选项顺序连续编号）。
- 解决：`resolveEvent(def, options)` 接受选项数组；单选传一个，多选传勾选集合。应用各自效果、移出 pending、`completedEvents++`、把每个选项序号记入 `eventChoices`、settle。
- 选项效果可以为空（纯文本/对话分支）；编辑器允许删掉最后一个效果。
- 选项条件：`optionAvailable(option)` 按 `conditionMode` 判断全部满足或任一满足；事件窗口里不满足的选项置灰并显示条件（全部用「且」、任一用「或」）。事件保存时要求**至少一个无条件选项**，避免死锁。
- 动议选项同样支持条件；若所有选项都有条件，`countdown` 必须 > 0（过期是兜底）。

### 动议
```js
{ uid, code, name, group, kind, text, conditions: [], delayMonths, countdown,
  options: [{ uid, text, conditions: [], conditionMode: 'all' | 'any', effects }], expiryEffects: [{ uid, code, name, months, target, value, end }] }
```
- `group` ∈ `MOTION_GROUPS`（御前/瑞克领/阿尔道夫/选帝侯/教派/军队/人民/商人）。
- `kind` ∈ 运动 / 提案 / 要求。
- 选项效果代号 `<动议代号>#n`；过期效果 `<动议代号>#expN`。
- 出现：`spawnMotion(def)`（快照 options + expiryEffects，`remaining = countdown`，通知“动议出现”）。
- 解决：`resolveMotion`；过期：`tickMotions`。

### 诏令
```js
{ uid, code, name, tag, text, visible: [], exec: [], eventCode }
```
- 显示条件（visible）全满足才出现在诏令页；颁布条件（exec）全满足才可点“颁布”。
- 颁布：`executeEdict(uid)` → `issuedEdicts++`、通知；若 `eventCode` 有对应事件，标 `autoFired` 并 `queueEvent` + 打开事件窗口；settle。

### 外交
```js
{ uid, code, name, target, months, eventCode, text, visible: [], exec: [] }
```
- `months >= 1`：出使耗时；`eventCode` 必填，指向已有事件。
- 显示条件（visible）全满足才出现在遣使页；出使条件（exec）全满足才能派遣。
- 派遣：`launchMission` → 标记 `event.autoFired`，向 `game.envoy.missions` 推入 `{ missionUid, eventCode, remaining: months, fired:false }`，消耗 1 支特派使团（共 2 支）。
- 每月 `tickEnvoy` 对所有在外的使团递减；归零 `fireEnvoyEvent`：queue 关联事件、`eventUid` 记录、打开事件窗口、`fired=true`。
- 事件解决：`resolveEvent` 找出 `eventUid === def.uid` 的使团并逐个 `freeEnvoyMission`（使团恢复）；事件被删除则触发时直接释放该使团。
- `envoy` 运行期不持久化。

### 皇室行动
```js
{ uid, code, name, category, months, eventCode, text, visible: [], exec: [] }
```
- `category` 为分类：内政 / 军事 / 外交 / 宗教 / 财政 / 其它；页面与库里显示分类，不再使用自由文本对象。
- `months >= 1`；`eventCode` 必填，指向已有事件。
- 显示条件（visible）全满足才出现在行动页；发起条件（exec）全满足才能发起。
- 发起：`launchRoyalAction(uid)` → 检查行动力、条件、耗时、事件；`actionPoints -= 1`、`launchedActions[code] = true`，向 `game.royalActions` 推入 `{ actionUid, actionCode, eventCode, remaining: months, fired:false }`，通知并 `settle()`。
- 每月 `tickRoyalActions` 递减；归零 `fireRoyalEvent`：queue 关联事件、`eventUid` 记录、打开事件窗口、`fired=true`。
- 事件解决：`resolveEvent` 找出 `eventUid === def.uid` 的行动，`completedActions[code]++` 后 `freeRoyalAction`；行动力已扣除，不返还。
- 行动力：初始 4，上限 4；每 3 个自然月 +1（`year*12+month` 对 3 余 1 的月份），与行动是否完成、是否进行中无关。

### 军队编制
```js
// 瑞克领军队
{ uid, code, name, type, strength, training, combat }
// 盟友军队
{ uid, code, name, faction, combat, difficulty }
```
- `code` 为内部编号（`RK-001` / `AL-001` 起），编辑器只读；改名不改编号，效果仍按 `uid` 引用。
- 瑞克领：`type` 为可增删分类，默认步兵/骑兵/炮兵/工程/辅助；`strength` 为满编/残编/空编；`training` 为民兵/常规/精锐/禁军；`combat` 为 1–10。
- 盟友：`faction` 为可增删分类，默认各省省兵/魔法学院/工程学院；`difficulty` 为低/中/高/极高；`combat` 为 1–10。
- 军队页上半部分渲染瑞克领番号（内部编号、点选展开类型/编制/训练/战斗力），下半部分按当前归属分类分组渲染盟友（点选展开战斗力/调拨难度）。
- 工作台「帝国编制 / 盟友编制」分别编辑；页面内可新增/删除军队类型与盟友归属分类。无存储时使用 `ARMY_UNIT_SEEDS` / `ALLY_UNIT_SEEDS` 占位数据，保存后写入 `ekf.army-units` / `ekf.ally-units`；分类写入 `ekf.army-types` / `ekf.ally-factions`。
- 编辑器保存的是初设定；编制效果通过 `armyDeltas` / `allyDeltas` 叠加成当前值。
- 军队页只读；编制数据是工作台定义。

## 9. 代号规则

- 事件/动议/诏令/行动：各自类型内唯一（保存时检查）。
- 效果代号在**效果命名空间**内唯一：效果定义 + 事件效果 `<event>#n` + 动议选项效果 `<motion>#n` + 动议过期效果 `<motion>#expN`。
  - `effectCodeOwner(code, {ignoreDefUid, ignoreEventUid, ignoreMotionUid})` 统一查重；
  - 保存效果定义、事件、动议时都会检查生成的代号；
  - 效果代号留空时 `nextEffectCode()` 生成 `EFF-00n` 并跳过已占用。
- 引用全部按 code：改名会让条件、诏令 `eventCode`、效果引用失效。把代号当稳定 ID。

## 10. UI 结构

- 顶栏：颁布诏令、皇室行动、调拨军队、遣使列国（打开地图覆盖页），四个行动均已实装。
- 左栏：帝国状态（近期影响 / 生效效果 / 总修正）、事件行（阻断推进）。
- 右栏：国务/选帝侯/教派（可展开）、其它利益集团（动议行）、吸底的推进时间。
- 工作台：八个页签（效果/事件/动议/诏令/外交/行动/帝国编制/盟友编制），每个库带搜索（空格分词 AND，Esc 清空）。
- 覆盖层/弹窗：诏令页、遣使页、行动页、军队页（地图内下滑，互斥）、事件窗口（单选 / 多选，条件选项置灰）、动议窗口（条件选项置灰）、提示（地图左上，最多 12 条）。
- 提示：新提示带高光边框；鼠标扫过后失去高光并开始 3 秒倒计时，不扫过则保留。
- 搜索：`matchQuery`；计数 `visible/total`；空态区分“还没有”与“没有匹配”。

## 11. 扩展指南

新增条件类型：

1. `CONDITION_TYPES` 加 `[type, label]`；
2. `conditionArgsHtml` 渲染参数；
3. `readConditionArgs` 读取；
4. `checkCondition` 求值；
5. `describeCondition` 描述；
6. 需要联动下拉时在 args 容器内处理 `change`。

新增实体类型（参考诏令）：

1. `game` 加数组 + 运行期 map；
2. localStorage 读写（只存定义，剥运行期字段）；
3. 工作台页签 + 表单 + 库 + 搜索；
4. 条件类型、通知、页面/窗口；
5. `settle` 里加自动触发（如需要）。

## 12. 路线图编辑器（`tree.html` / `tree.js`）

- 只读种子 `content/ekf-content.js` 作为初始内容；页面内编辑不直接写磁盘，导出用浏览器下载（下载的 `ekf-content.js` 由用户手动覆盖）。
- 草稿：`localStorage['ekf.tree.draft.v1']` = `{ content, manualPositions, draftGates, draftConds, updatedAt }`。
  - `content` 是种子深拷贝；`manualPositions` 以节点 id（`event:CODE`、`effect:CODE`、`motion:CODE`、`edict:CODE`、`diplomacy:CODE`、`action:CODE`、`gate:N`、`cond:N`）覆盖位置，不改写原数据；值为 `{ x, y }` 表示完全自由摆放，值为 `{ y }`（仅时间轴带日期节点）表示只覆盖纵向位置、横向仍由 `dateMonth` 按月对齐（同一时间的节点可自由上下排布）；
  - `draftGates`：左侧拖出的草稿与门 `{ uid, kind:'and', cx, cy, inputs, output }`，节点 id `draftgate:<uid>`；
  - `draftConds`：尚未吸附到实体的浮动条件 `{ uid, cond, cx, cy }`，节点 id `draftcond:<uid>`；**不参与导出**。
- 导出：`buildExportSeed()` 深拷贝 `content`（保留 `armyTypes / allyFactions / armyUnits / allyUnits` 等全部字段），把 `draftGates` 按连线编译回事件 / 效果 / 动议的目标条件组（普通=条件组、否决=`vetoGroups`、取消=`endGroups`；组内与、组间或）。条件对象的编辑是原地修改，与种子中的引用同对象。
- 完整图例：`<details id="legend">` 默认无 `open`，`ekf.tree.legendOpen` 记住展开状态（清草稿不会清除它）。详情面板 `.detail` 的 `top` 由 `syncDetailTop()` 按 `.top` 实际底边 + 8px 动态设置，不遮住顶栏导出 / 清除草稿 / 缩放按钮。
- 自动布局与手动纵向排布：非时间区网格 `cols = min(4, floor(1120/(maxW+60)))`、`colW = maxW + 64`、`rowH = maxH + 96`、起点 `nonTimeStartY = 64`，非时间区底边到时间轴标题的间隔为 `104`（`axisY = nonTimeBottom + 104`）。带日期节点先按 `laneLastRight` 分轨（横向不重叠），再按**每条轨道自身的最大 `occSize` 高度 + `DATED_LANE_GAP=26`** 从上向下排布（不再用全局最高节点统一拉大间距）。应用 `manualPositions` 时：`{x,y}` 直接 `placeNode(x,y)`；`{y}` 且 `node.dateMonth !== null` 时 `x = tickX(node.dateMonth) - node.mainW/2`、`y = max(laneStartY, y)`。拖到时间轴松手写 `{ y }`（日期 / 月份变化时横向自动更新），`dropFreePosition(id)` 只在位置含 `x` 时删除手动记录，因此编辑日期会保留时间轴节点的纵向排布。
- 重载状态：`reloadKeepDetail(id)` 写 `sessionStorage['ekf.tree.reopen']`（重开详情 id）、`['ekf.tree.reopenScroll']`（目标与当前详情相同则保留面板滚动，否则 0）、`['ekf.tree.reopenViewport']`（`{left, top}` 画布视口）；启动末尾先 `openDetail(reopen)` 再恢复滚动与视口。侧边栏新建实体 / 与门 / 浮动条件、与门连线完成、关系箭头连接也使用它（`id=null` 时只保留视口）。
- 吸附规则（数据层）：
  - **条件 → 实体（菱形列与节点本体分离吸附）**：`attachCondToNode(node, cond, placement)`。事件写入 `conditionGroups[joinGi]`（且）或 push / unshift 新组（或），并删除旧 `conditions`；独立效果把 `manual` 置 false 后对 `triggerGroups` 同理（删除旧 `trigger`）；动议统一扁平 `conditions`（旧 `conditionGroups` 先展平删除）后 push，引擎里全部为且。条件为 `date` 时删除该节点 `manualPositions`。位置判定由 `condClusterGeom(node)` / `condDropTargetAt(x,y,excludeId)` / `condDropPlacement(node,pt)` 完成：`bindTarget` 给每个 `diamondGroups` 项记录 `groupIndex`（对应原始触发组下标）；节点下方菱形簇为「组间横向列（列距 `DIA_COL_GAP=30`）、组内竖向（行距 `DIA_GAP=24`）」。`clusterRect` 上沿从节点本体下方开始（`baseY - DIA_RY - 6`，不再覆盖节点本体），向下外扩 36、左右外扩 38：落点在簇内且在某列范围内 → 并入最近列所属条件组（且，竖向排列）；落在最左列左侧 → 在最前新增「或」组；落在最右列右侧 → 在末尾新增「或」组（组间或，横向排列）；落在节点本体或其它位置（目标距包围盒 ≤54）→ 末尾新增「或」组（不会误并入已有列）；尚无菱形簇 → 作为第 1 组。动议始终返回 `mode:'and'`。`condPlacementHint` 用同一 placement 生成提示。`renderDiamondCluster` 绘制：同组菱形竖向排列并以灰线上下相连，不同组横向排列并以灰线左右相连；`occSize` 宽度按列数（`DIA_COL_GAP`）、高度按同组最多条件数（`DIA_GAP`）扩展。侧边栏条件 / 日期条件拖入与浮动条件吸附均走同一套 helper。
  - **吸附对象高亮分离**：`setSnapHighlight(nodeId)` 只高亮节点本体（`.drop-target`）；`setSnapDiamondHighlight(node, colIndex)` 清除节点高亮并绘制整列虚线框（`.cond-col-guide`）且给该列菱形加 `.drop-target-col`；`setSnapEffectHighlight(parent, row)` 绘制整行虚线框（`.effect-row-guide`）并给该行效果圆 / 半圆块加 `.drop-target-row`；`setEffectSnapHighlight(target)` 按 `diamond / series / parallel` 分发上述三种高亮，互斥。
  - **已吸附菱形可拖动**：`renderDiamondCluster` 给每个可见触发小条件菱形加 `data-cond-drag`（detailId）、`data-col-owner`、`data-col-index`、`data-group-index`。`svg pointerdown` 优先识别 `[data-cond-drag]`（不改 `data-node`，所以普通点按仍打开条件详情），建立 `dragState.kind='attached-cond'`（owner、cond、sourceGroupIndex）；拖动时菱形用 `transform` 自由跟随指针。`computeDragSnap`：目标 `condDropTargetAt(pt)` 命中 → `move-cond`（`condDropPlacement` 决定并入某列且 / 事件本体新建或组）；未命中任何节点 → `detach-cond`。松手时 `moveAttachedCond(sourceOwner, cond, sourceGroupIndex, target, placement)` 先用 `removeTriggerCond` 按引用移除（空组删除；同节点且原组排在被并入组之前时目标 `groupIndex` 减 1；同节点同列视为复位不写数据），再 `attachCondToNode`；`detachAttachedCond` 移除后 push 到 `draftConds`（新浮动菱形）并重开 `node:draftcond:<uid>`。`removeTriggerCond` 同样处理独立效果 `triggerGroups` 与动议扁平 `conditions`。
  - **效果 → 已有条件菱形 / 已有同组效果行（串联） / 事件或动议本体（并联）**：`attachEffectToParent(parentNode, effDef, optionIndex)` 加入 `options[optionIndex].effects`（无选项则补 `{ uid, text:'选项 1', conditions:[], conditionMode:'all', effects:[] }`）；动议 `optionIndex === 'exp'` 时加入 `expiryEffects`。`attachEffectAsNewOption(parentNode, effDef)` 追加 `{ uid, text:'选项 N', conditions:[], conditionMode:'all', effects:[effDef] }`（并联新选项）。`effectRowGroups(parent)` 返回有 `circles` 的选项 / 过期效果行；`effectRowMetrics` 计算整行命中框（从节点右缘到最后一个效果右侧 +18，纵向行高上下各 +9）；`effectRowAtPoint` / `effectRowTargetAt` 找到落点所在行。`effectSnapTargetAt(pt, excludeParentId)` 优先级：① `effectDiamondTargetAt`（事件 / 动议下方已有条件菱形列，不含簇两侧或组空白区）→ `mode:'diamond'`，`optionIndex = optionIndexAtPoint(pt, parent)`；② `effectRowTargetAt`（已有同组效果行，含动议过期效果行 `exp`）→ `mode:'series'`，`optionIndex = row.optionIndex`；③ `nearestNodeAt(pt, 46, ['event','motion'])`（节点本体）→ `mode:'parallel'`。`applyEffectToTarget(parent, effDef, target, pt)`：`series` → 加入该 `optionIndex` 组（串联/同时触发）；`diamond` → 加入 `target.optionIndex`（缺省按 `optionIndexAtPoint`）；`parallel` → 若 `optionEffectRows(parent)` 为空（尚无任何选项效果行）则加入选项 1（第 1 组），否则 `attachEffectAsNewOption` 新建并联选项（并联/非同时触发）。`effectPlacementHint(target)` 生成对应提示文案。`createEntity('effect')` 用 `effectSnapTargetAt`；画布中已有独立效果拖拽 `computeDragSnap` 用同一 helper（命中后从 `seed.effects` 移除、删 `manualPositions` 再 `applyEffectToTarget`）；内嵌效果改挂 `rebind` 也用同一 `effectTarget`（`detachInlineRaw` 后 `applyEffectToTarget`）。
  - **内嵌效果拖出 / 改挂 / 重分组 / 解绑**：`pointerdown` 不再跳过内嵌效果；拖动时效果圆 / 半圆块用 `node.box` 尺寸和 `transform` 自由跟随指针。`computeDragSnap` 先用 `effectSnapTargetAt(pt)`：落在同一父节点的原效果行 → `null`（复位）；同一父节点的**另一已有效果行** → `rebind`（从原选项移除后并入该行，`series` 串联）；落在同一事件 / 动议**本体**（`pointInBox(parent.box, pt)`）→ `rebind` 为 `parallel`（从原选项移除后新建并联选项）；落在其它事件 / 动议的已有条件菱形、已有同组效果行或节点本体 → `rebind`（`applyEffectToTarget`）；同一父节点的条件菱形 / 行间隙 → `null` 复位；不在任何事件 / 动议吸附区但仍在父节点 `total`（外扩 10px）内 → `null`；否则落点在时间轴附近 → `unbind-date`，再否则 → `unbind`（独立效果）。`unbindRawInline(raw, {dateMonth, pos})`：把 `target/value`（或已有 `mods`）转为 `mods[]`，保留 `uid / code / name / months / vetoGroups / endGroups` 与 `triggerGroups`，`manual=false`；代号与其它效果冲突或为空才用 `uniqueCode('FX_', allEffectCodes())`，通常保留原代号避免 `effectActive/effectCancelled/eventDone` 断链；按需 `addDateToDef('effect', def, month)` 或写 `manualPositions['effect:'+code]` 后 push 到 `seed.effects`。详情中「解绑为独立效果」放在父节点下方（`manualPositions`），「删除此效果」用 `confirm` 后从选项 / 过期效果中移除并重开父节点。拖到父节点本体新建并联选项时原选项可为空（仍保留选项对象与文字）；拖到过期效果行（`exp`）时移入 `expiryEffects`。
  - **时间轴与自由拖动 + 落点吸附**：`tickX(mi) = LEFT + mi*MONTH_W`，`monthIndex(year, month)` 转月份序号。时间轴终点 `endMonth = max(2, monthIndex(2522, 12), maxMonth + 1)`（固定覆盖 2502-01 ~ 2522-12，内容日期更晚再向后延伸）；初始缩放固定 `scale = 1`（100%），不再按窗口宽度自动缩小适配，`.viewport { overflow: auto }` 直接左右 / 上下滚动。画布内节点始终两轴自由跟随指针，拖动中不锁定；松手时用指针位置判断是否在时间轴吸附带（`pt.y >= axisY - 46`，即时间轴底板顶部以下）。在带内：带日期条件（`node.dateMonth !== null`）的事件 / 独立效果 / 动议 `shiftNodeDates(node, mi)` 改写所属触发组内所有 `date` 条件（保持相对偏移），无日期的事件 / 效果 / 动议 `addDateToDef(kind, def, mi)` 写入日期条件（事件写 `conditionGroups[0]`、效果 `manual=false` 写 `triggerGroups[0]`、动议展平后 unshift 进 `conditions`）；两者都写 `manualPositions[node.id] = { y: max(laneStartY, newY) }`（只固定纵向，横向由日期月份决定，同一时间的节点可自由上下排布）。在带外写 `manualPositions[node.id] = { x, y }` 自由摆放（日期不变）。`mi = clamp(round((cx-LEFT)/MONTH_W), 0, 720)` 按节点中心 `cx` 取月；拖动中按落点类型高亮目标节点（`.drop-target`）、在目标月份画虚线参考线（`.tl-snap-guide`）并用 `#link-hint` 提示松手动作（`rebind` / `unbind-date` / `unbind` 有独立文案）。
  - **连线点选与删除**：`addEdge(from, to, kind, label, detail, meta)` 额外记录 `meta` 描述该连线对应的数据来源：`cond`（`owner` 目标节点、`role: 'trigger'|'veto'|'end'`、条件对象）、`group`（与门到目标，`group` 为该组条件数组，删除时整组移除）、`external`（来源节点 `eventCode` 关联）、`draft-input` / `draft-output`（草稿与门输入 / 输出）。渲染时每条边加透明加宽命中路径 `.edge-hit`（`stroke-width: 8; pointer-events: stroke`），可见路径 `.edge-path` 不接事件；悬停加粗，点按后 `.edge-group.is-selected` 高亮并打开 `edge:N` 详情，`renderEdgeEditor` 提供「删除此连线」，`detailBody` 的 `delete-edge` 与全局 Delete / Backspace（焦点不在输入框且当前详情为连线）调用 `removeEdgeRelation(index)` 后 `saveDraft()` + `reloadKeepDetail(null)`。`removeCondFromDef(node, role, cond)` 按引用从事件的 `conditionGroups` / `vetoGroups`、独立效果的 `triggerGroups` / `vetoGroups` / `endGroups`、内嵌效果的否决 / 取消组、动议扁平 `conditions` 中移除条件并清理空组（兼容旧 `conditions` / `trigger` / `end` 字段）；删除外部来源连线只清空来源定义的 `eventCode`，不删除两端节点。
  - **浮动条件**：`draftConds` 菱形拖动时用 `condDropTargetAt(x, y, excludeId)` 找目标（节点包围盒外扩 54 或落在其菱形簇 `clusterRect` 内），并用 `condDropPlacement` 判定并入某列（且）/ 左插 / 右插新组（或）；松手从 `draftConds` 移除并 `attachCondToNode(target, cond, placement)`，否则写回 `draftCond.cx/cy`。
- 侧边栏拖放（HTML5 DnD）：`paletteDropInfo(payload, pt)` 与 `dragover` 共用，实时提示目标、加入第几个选项 / 并入第几列（且，竖向）/ 左侧或右侧新增「或」组（横向）/ 浮动 / 时间轴月份。`drop`：`rel:*` 在起点节点 / 草稿与门或目标节点 / 草稿与门上设置 `pendingLink`（箭头采用「拖到起点后点击目标」，Esc 取消；`completeConnection` 按「与门 / 事件 / 内嵌效果 / 独立效果 / 动议」校验后写入对应组，普通=新组、否决=`vetoGroups`、取消=`endGroups`，`reloadKeepDetail(null)` 保留视口）；`new:gate`、`new:cond` / `new:datecond`、`new:*` 由 `createEntity` 处理（效果落点靠近事件 / 动议时为内嵌效果，否则独立效果；带日期的事件 / 效果 / 动议落点在时间轴内则 `addDateToDef` 并写 `manualPositions[id] = { y }` 记录纵向落点，否则写 `{ x, y }`；诏令 / 外交 / 行动写 `manualPositions`）。
- **可视化嵌套编辑器（对齐 `dev.html` 工作台）**：
  - 渲染期引用注册：每次 `renderEditorForDetail` 先 `resetEditRefs()`；`regEditRef(obj)` 把条件对象、条件组数组、选项条件数组、内嵌效果 raw、独立效果 `mods` 数组登记进 `editRefs` Map，DOM 上以 `data-condref` / `data-list`（组数组 / 扁平数组 / 选项条件数组）/ `data-effref` / `data-mod-list` 标记，结构操作由 `detailBody` 的 `input` / `change` / `click` 委托执行。
  - 条件行：`renderCondRow(cond, types, opts)` + `renderCondArgs`（`data-condref` + `data-cond-field`，含 `__type`）。可用类型 `COND_TYPE_OPTIONS`（不含 `now`），效果触发组用 `EFFECT_TRIGGER_OPTIONS = [['now','立即'], ...COND_TYPE_OPTIONS]`。切类型走 `resetCondForType` 重置字段并清掉普通手动位置（`next==='date'`）；数字字段由 `condFieldValue` 归一（年 2400–2800、月 1–12、档位 0–6、选项 ≥0）；`eventOption` 换事件时 `option` 归 0。
  - 条件组：`renderGroupedEditor(title, groups, types, opts)` 组内与 / 组间或；按钮动作 `add-group` / `del-group` / `add-cond` / `remove-cond` / `merge-cond`（并入上一组=且）/ `split-cond`（另起一组=或）。`renderFlatListEditor(title, list, types)` 用于动议触发条件与来源 `visible` / `exec`（全部满足，按钮 `add-flat` / `remove-cond`）。
  - 事件：`ensureGroupsOn(def,'conditionGroups','conditions')`（旧扁平条件兼容为单组并删 `conditions`）渲染触发组；`vetoGroups` 渲染否决组；选项卡片 `renderOptionCard` 编辑 `text`、`opt.conditions`（`conditionMode` all/any）、`opt.effects`，按钮 `add-option` / `del-option` / `add-opt-cond` / `add-opt-effect`。校验：至少保留 1 个选项；事件至少保留 1 个无 `conditions` 的选项（`alert` 阻止）。
  - 内嵌效果（事件 / 动议选项效果与过期效果）：`renderInlineEffectCard` 只编辑单 `name / months / target / value`（与引擎 `applyEventEffect` 一致，不改 `mods`），`target` 用 `targetOptionsHtml`（帝国状态、利益集团、选帝侯忠诚，种子有 `armyUnits / allyUnits` 时补充军队编制，保留不存在的当前值）；否决 / 取消组用条件组编辑器；按钮 `unbind-inline` / `del-inline-effect`。`newInlineEffectDef` + `nextInlineCode(parentCode, 'opt'|'exp')` 生成 `${event.code}#n` 或 `${motion.code}#expN` 的空效果。
  - 独立效果：`ensureStandaloneMods` 至少保留一条修正，`renderStandaloneEffectEditor` 编辑 `name/code/months/delayMonths/manual`、`mods[]`（`add-mod` / `del-mod`，至少 1 条）、触发条件组（`ensureEffectTriggerGroups`：`triggerGroups` 兼容旧 `trigger`，`manual=true` 时隐藏；可加 `now`）、否决组（`vetoGroups`）、取消组（`endGroups` 兼容旧 `end`）。
  - 动议：`renderMotionEditor` 先把旧 `conditionGroups` 展平为扁平 `conditions` 并删除；触发条件用扁平列表；`options` 复用 `renderOptionCard`（`ensureOptionShape` 确保 `uid/conditions/conditionMode/effects`）；`expiryEffects` 复用内嵌效果卡片并提供 `add-exp-effect`。校验动议至少 1 个选项。
  - 来源（诏令 / 外交 / 皇室行动）：`renderSourceEditor` 保留基础字段，`eventCode` 改为事件下拉（含「不绑定事件」及不存在的当前值），`visible` / `exec` 用扁平条件列表。
  - 条件菱形 / 浮动条件：`renderCondEditor` 复用 `renderCondRow`（不显示删除行内 ×，底部「删除此条件」走 `delete-node`；`removeConditionFromSeed` 遍历事件 / 效果 / 动议 / 来源按引用移除，旧 `trigger/end` 单字段走 `delete`）。
  - 保存与重绘：文本 / 数字输入 `input` 即时 `saveDraft()`（`applyCondField/applyEffField/applyOptField/applyModField`），`change` 或结构按钮 `saveDraft()` + `reloadKeepDetail(activeDetailId)` 整页重载（保持详情、面板滚动、画布视口）；选项文本 / 名称等即时同步草稿。`pointermove` 中统一用 `dragState.node`（不再引用未定义的 `node`）。
- 其他 localStorage：`ekf.tree.legendOpen`（图例展开）。工作台 / 玩家入口的数据 key 见第 4 节，路线图草稿是独立的，不参与游戏存档。

## 13. 已知限制

- 运行期状态不持久化；刷新后事件/动议可能重新触发，外交使团也会被重置为可用。
- 事件选项条件按**序号**记录，重排选项会改变语义。
- 代号改名不传播引用。
- 动议倒计时只在按月推进时结算，不是真实天数。
- 提示最多同屏 12 条；鼠标扫过移出后 3 秒淡出，未扫过则保留。
- 舆图无热区/点位，只有缩放平移。
- 无自动化测试套件；开发时用 Edge headless + CDP 脚本手工验证（未入库）。
