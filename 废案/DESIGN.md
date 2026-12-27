# 帝国编年 · 开发设计说明（DESIGN）

> 给后续会话 / 开发者看的“实现地图”。README 面向使用者，这里写数据模型、不变量和扩展点。
> 如果只读一个文件：先读本文件，再读 `app.js` 顶部注释。

## 1. 文件与运行

| 文件 | 职责 |
| --- | --- |
| `index.html` | 静态骨架：顶栏、左栏、舆图、右栏、工作台、事件/动议窗口、诏令覆盖页 |
| `styles.css` | 全部样式（暗色鎏金；单文件，无构建） |
| `app.js` | 全部逻辑：数值、条件引擎、效果/事件/动议/诏令、工作台、舆图、通知 |
| `README.md` | 使用说明与操作 |
| `tools/render_map.py` | 从 PDF 渲染 `assets/map.jpg` / `map-preview.jpg` |

运行方式：没有构建步骤。`app.js` 是一个 IIFE，启动时依次执行
`renderTierLegend → renderAll → bindPanels → bindLibrarySearch×4 → initWorkbench → initEvents → initMotions → initEdicts → initMap → initActions`。

## 2. 数据流（单向）

```
game（唯一状态源）
  └─ renderAll() → renderDate / renderStatuses / renderGroups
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

1. `tickEffects()`：N 月实例 −1，到期 `cancelActive`；
2. `tickMotions()`：倒计时 −1，到期施加 `expiryEffects`；
3. `tickEnvoy()`：使团耗时 −1，归零触发关联事件（打开事件窗口）；
4. `advanceDelays()`：对效果/事件/动议按 `delayMonths` 累计，满足则触发；
5. `settle()`：处理剩余即时触发与级联。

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

## 9. 代号规则

- 事件/动议/诏令：各自类型内唯一（保存时检查）。
- 效果代号在**效果命名空间**内唯一：效果定义 + 事件效果 `<event>#n` + 动议选项效果 `<motion>#n` + 动议过期效果 `<motion>#expN`。
  - `effectCodeOwner(code, {ignoreDefUid, ignoreEventUid, ignoreMotionUid})` 统一查重；
  - 保存效果定义、事件、动议时都会检查生成的代号；
  - 效果代号留空时 `nextEffectCode()` 生成 `EFF-00n` 并跳过已占用。
- 引用全部按 code：改名会让条件、诏令 `eventCode`、效果引用失效。把代号当稳定 ID。

## 10. UI 结构

- 顶栏：颁布诏令（打开地图覆盖页）、其它三个行动仍是占位。
- 左栏：帝国状态（近期影响 / 生效效果 / 总修正）、事件行（阻断推进）。
- 右栏：统一的利益集团卡片列表（`INTEREST_GROUPS = [...ORGS, ...FACTIONS]`），每张卡可展开近期影响 / 生效效果 / 成员；顶部标题可整体收起；吸底的推进时间。
- 右栏卡片重渲染时保留展开状态；`collectGroupRecent/Archived/Effects` 读取 `group:<id>`（选帝侯为 `group:*electors`），总修正取 `game.groups` 或选帝侯平均满意度；`council` / `privy` 不计满意度。
- 工作台：五个页签（效果/事件/动议/诏令/外交），每个库带搜索（空格分词 AND，Esc 清空）。
- 覆盖层/弹窗：诏令页、遣使页（地图内下滑，互斥）、事件窗口（单选 / 多选，条件选项置灰）、动议窗口（条件选项置灰）、提示（地图左上，最多 12 条）。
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

## 12. 已知限制

- 运行期状态不持久化；刷新后事件/动议可能重新触发，外交使团也会被重置为可用。
- 事件选项条件按**序号**记录，重排选项会改变语义。
- 代号改名不传播引用。
- 动议倒计时只在按月推进时结算，不是真实天数。
- 提示最多同屏 12 条；鼠标扫过移出后 3 秒淡出，未扫过则保留。
- 舆图无热区/点位，只有缩放平移。
- 无自动化测试套件；开发时用 Edge headless + CDP 脚本手工验证（未入库）。
