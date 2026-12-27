/* ==========================================================
   帝国编年 · 纪年 2502
   * 左栏：帝国状态（七档；近期影响 / 生效效果 / 总修正）+ 事件行
   * 中间：舆图（拖拽 / 缩放）；顶栏「颁布诏令」覆页
   * 右栏：国务 / 选帝侯 / 教派 + 其它利益集团 + 吸底推进时间
   * 左下：开发者工作台（效果 / 事件 / 动议 / 诏令 四个编辑器 + 库搜索）

   关键约定（改代码前先看）：
   - 期限 months：>0 = N 月；0 = 永久（立即结算，不回退）；<0 = 持续（不自然过期，可取消）
   - 延迟 delayMonths：条件连续满足 N 个月后才触发，中断清零；0 = 立即
   - 条件统一走 checkCondition / describeCondition，类型见 CONDITION_TYPES
   - settle()：取消效果 → 触发效果 → 触发事件 → 触发动议，循环至稳定
   - 代号：事件/动议/诏令各自类型内唯一；效果代号在“效果命名空间”内唯一
     （效果定义 + 事件效果 <code>#n + 动议效果 <code>#n + 动议过期效果 <code>#expN）
   - 持久化：localStorage 只存定义；运行期状态刷新即重置
   - 详细数据模型 / 扩展指南见 DESIGN.md
   ========================================================== */
(() => {
  'use strict';

  /* ───────────── 常量 ───────────── */

  // 七档：从危急到极佳
  const TIERS = [
    { name: '危急', desc: '体系濒临崩溃', color: '#a33a34' },
    { name: '差', desc: '弊病已显', color: '#b8573a' },
    { name: '略差', desc: '有所亏欠', color: '#b8873c' },
    { name: '平衡', desc: '勉力维持', color: '#9a927f' },
    { name: '略好', desc: '渐有起色', color: '#8aa35a' },
    { name: '好', desc: '运转良好', color: '#588f4e' },
    { name: '极佳', desc: '如日中天', color: '#2f6b4c' },
  ];

  // 忠诚：0 最差，2 最好
  const LOYALTY = [
    { name: '居心叵测', color: '#c4655a' },
    { name: '疑心渐起', color: '#c49a5a' },
    { name: '忠心耿耿', color: '#7fa95e' },
  ];

  const INFLUENCE = [
    { name: '小', color: '#7e7364' },
    { name: '低', color: '#95876d' },
    { name: '中', color: '#b09d7a' },
    { name: '较高', color: '#c6b083' },
    { name: '高', color: '#d8bd85' },
    { name: '极高', color: '#efd79f' },
  ];

  const STATUSES = [
    {
      id: 'treasury',
      name: '财政',
      icon: 'coin',
      mods: [
        { label: '战时特别税', note: '帝国议会 · 临时征收', value: 3 },
        { label: '行省税吏盘剥', note: '地方行政 · 贪墨', value: -2 },
        { label: '帝国大道关税', note: '商路 · 秩序良好', value: 1 },
        { label: '常备军饷银', note: '军务部 · 超支', value: -1 },
      ],
    },
    {
      id: 'army',
      name: '军事',
      icon: 'sword',
      mods: [
        { label: '边境要塞维护', note: '北境 · 诺德领', value: 2 },
        { label: '佣兵合约到期', note: '佣兵队长 · 待续约', value: -1 },
        { label: '军械储备不足', note: '努恩兵工厂 · 产能', value: -2 },
        { label: '骑士团驰援', note: '焰阳骑士团 · 志愿', value: 2 },
      ],
    },
    {
      id: 'diplomacy',
      name: '外交',
      icon: 'scroll',
      mods: [
        { label: '帝国议会支持', note: '选帝侯 · 多数', value: 2 },
        { label: '巴托尼亚边境互市', note: '西境 · 通行权', value: 2 },
        { label: '基斯里夫盟约', note: '北方 · 条款待议', value: -1 },
        { label: '诺斯卡沿岸袭扰', note: '海境 · 未靖', value: -2 },
      ],
    },
    {
      id: 'development',
      name: '帝国发展',
      icon: 'tower',
      mods: [
        { label: '帝国大道修缮', note: '公共工程 · 在建', value: 2 },
        { label: '魔法学院招生', note: '阿尔道夫 · 学院', value: 1 },
        { label: '瘟疫余波', note: '南境 · 仍未平息', value: -2 },
        { label: '行省人口南迁', note: '劳动力 · 流失', value: -1 },
      ],
    },
    {
      id: 'factions',
      name: '利益集团满意程度',
      icon: 'scales',
      mods: [
        { label: '贵族院席位之争', note: '贵族 · 不满', value: -2 },
        { label: '教会什一税减免', note: '教会 · 抗议', value: -1 },
        { label: '商会请愿', note: '商会 · 已受理', value: 1 },
        { label: '行会工匠骚动', note: '行会 · 停工', value: -2 },
      ],
    },
  ];

  const ORGS = [
    {
      id: 'council',
      name: '国务委员会',
      en: 'Council of State',
      icon: 'scroll',
      group: '掌民心，向皇帝进言',
      tag: '国务机构',
      note: '6 席 · 名单待补充',
      detail: 'council',
    },
    {
      id: 'electors',
      name: '选帝侯委员会',
      en: 'Electors',
      icon: 'crown',
      group: '帝国各选帝侯',
      influence: '极高',
      avg: true,
      detail: 'electors',
    },
    {
      id: 'cults',
      name: '各教派',
      en: 'Cults',
      icon: 'scales',
      group: '西格玛教会与诸神圣堂',
      influence: '高',
      detail: 'cults',
    },
  ];

  const FACTIONS = [
    {
      id: 'privy',
      name: '御前议会',
      group: '皇帝的冠军、亲信与心腹',
      influence: '低',
      loyal: '绝对忠诚',
    },
    {
      id: 'reikland',
      name: '瑞克领议会',
      group: '瑞克领本地贵族',
      influence: '中',
      proposals: [{ kind: '要求', title: '扩充瑞克领民兵' }],
    },
    {
      id: 'altdorf',
      name: '阿尔道夫议会',
      group: '行会、警备队与各教派',
      influence: '低',
      proposals: [{ kind: '提案', title: '减免行会税赋' }],
    },
    {
      id: 'army',
      name: '瑞克领军队',
      group: '瑞克领常备军与骑士团',
      influence: '中',
      proposals: [{ kind: '要求', title: '补发拖欠军饷' }],
    },
    {
      id: 'people',
      name: '帝国人民支持',
      group: '城镇平民与乡野农户',
      influence: '较高',
      proposals: [{ kind: '运动', title: '减税请愿' }],
    },
    {
      id: 'merchants',
      name: '帝国商人支持',
      group: '商队、行会与银行家',
      influence: '中',
    },
  ];

  const INTEREST_GROUPS = [...ORGS, ...FACTIONS];

  const DETAILS = {
    council: { title: '国务委员名单', unit: '国务委员', rows: 6, gauge: false },
    electors: { title: '选帝侯明细', unit: '选帝侯', rows: 10, gauge: false },
    cults: { title: '教派明细', unit: '教派', rows: 5, gauge: true },
  };

  const STATUS_LABELS = Object.fromEntries(STATUSES.map((s) => [s.id, s.name]));
  const GROUP_LABELS = {
    reikland: '瑞克领议会',
    altdorf: '阿尔道夫议会',
    cults: '各教派',
    army: '瑞克领军队',
    people: '帝国人民支持',
    merchants: '帝国商人支持',
  };

  const MOTION_GROUPS = [
    ['privy', '御前议会'],
    ['reikland', '瑞克领议会'],
    ['altdorf', '阿尔道夫议会'],
    ['electors', '选帝侯委员会'],
    ['cults', '各教派'],
    ['army', '瑞克领军队'],
    ['people', '帝国人民支持'],
    ['merchants', '帝国商人支持'],
  ];
  const MOTION_KINDS = ['运动', '提案', '要求'];
  const motionGroupLabel = (id) => MOTION_GROUPS.find(([key]) => key === id)?.[1] ?? id;

  const ELECTOR_SEED = [
    { id: 'reikland', name: '瑞克领', satisfaction: 36, loyalty: 2 },
    { id: 'middenland', name: '米登兰', satisfaction: 22, loyalty: 1 },
    { id: 'talabecland', name: '塔贝克兰', satisfaction: 50, loyalty: 2 },
    { id: 'stirland', name: '斯特兰', satisfaction: 29, loyalty: 0 },
    { id: 'averland', name: '阿维兰', satisfaction: 43, loyalty: 2 },
    { id: 'wissenland', name: '维森兰', satisfaction: 36, loyalty: 1 },
    { id: 'ostermark', name: '奥斯特马克', satisfaction: 22, loyalty: 0 },
    { id: 'hochland', name: '霍克领', satisfaction: 50, loyalty: 2 },
    { id: 'nordland', name: '诺德领', satisfaction: 43, loyalty: 1 },
    { id: 'ostland', name: '奥斯特领', satisfaction: 29, loyalty: 1 },
  ];

  const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ'];

  /* ───────────── 工具 ───────────── */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
  // 量纲：每 5 点一档，基准 0
  // 危急 ≤ -11 | 差 -10~-6 | 略差 -5~-1 | 平衡 0~4 | 略好 5~9 | 好 10~14 | 极佳 ≥ 15
  const tierIndex = (value) => (value <= -11 ? 0 : value <= -6 ? 1 : value <= -1 ? 2 : value <= 4 ? 3 : value <= 9 ? 4 : value <= 14 ? 5 : 6);
  // 忠诚：< -10 居心叵测 | -10~9 疑心渐起 | > 9 忠心耿耿
  const loyaltyBand = (value) => (value < -10 ? 0 : value <= 9 ? 1 : 2);
  const average = (list) => (list.length ? list.reduce((sum, n) => sum + n, 0) / list.length : 0);
  const signed = (value) => (value > 0 ? '+' : value < 0 ? '−' : '±') + Math.abs(value);

  // 实体库搜索：空格分词，全部命中即匹配
  function matchQuery(haystack, query) {
    const tokens = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const text = String(haystack ?? '').toLowerCase();
    return tokens.every((token) => text.includes(token));
  }

  function libraryCount(selector, visible, total, query) {
    const el = $(selector);
    if (!el) return;
    el.textContent = String(query ?? '').trim() ? `${visible}/${total}` : String(total);
  }

  function bindLibrarySearch(inputId, render) {
    const input = $(inputId);
    if (!input) return;
    input.addEventListener('input', render);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !input.value) return;
      input.value = '';
      render();
      event.stopPropagation();
    });
  }

  /* ───────────── 游戏状态（真正的数值） ───────────── */

  const game = {
    year: 2502,
    month: 1,
    turn: 1,
    // 初始基准 0；帝国状态先把静态修正计入
    empire: Object.fromEntries(STATUSES.map((status) => [status.id, 0])),
    // 利益集团满意度：从 0 起
    groups: {
      reikland: 0,
      altdorf: 0,
      cults: 0,
      army: 0,
      people: 0,
      merchants: 0,
    },
    electors: ELECTOR_SEED.map((elector) => ({
      id: elector.id,
      name: elector.name,
      satisfaction: 0,
      loyalty: 0,
    })),
    definitions: [],
    active: [],
    recent: [],
    events: [],
    firedEvents: {},
    pendingEvents: [],
    completedEvents: {},
    eventChoices: {},
    cancelledEffects: {},
    motions: [],
    firedMotions: {},
    pendingMotions: [],
    resolvedMotions: {},
    expiredMotions: {},
    edicts: [],
    issuedEdicts: {},
    diplomacy: [],
    envoy: {
      total: 2,
      missions: [],
    },
  };

  const STORAGE_KEY = 'ekf.effect-defs';
  const EVENT_STORAGE_KEY = 'ekf.events';
  const MOTION_STORAGE_KEY = 'ekf.motions';
  const EDICT_STORAGE_KEY = 'ekf.edicts';
  const DIPLOMACY_STORAGE_KEY = 'ekf.diplomacy';

  function loadDefinitions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw).map((def) => ({
        ...def,
        months: (def.months === 'inf' || def.months === null || !Number.isFinite(Number(def.months)))
          ? -1
          : Number(def.months),
        delayMonths: Math.max(0, Number(def.delayMonths) || 0),
      }));
    } catch {
      return [];
    }
  }

  function saveDefinitions() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(game.definitions.map(({ triggered, delayCount, delayMonth, ...def }) => ({
        ...def,
        months: Number.isFinite(def.months) ? def.months : -1,
      }))));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  game.definitions = loadDefinitions();

  function loadEvents() {
    try {
      const raw = localStorage.getItem(EVENT_STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw).map(({ holdMonths, autoFired, ...ev }) => ({
        ...ev,
        conditions: Array.isArray(ev.conditions) ? ev.conditions : (ev.trigger ? [ev.trigger] : []),
        delayMonths: Math.max(0, Number(ev.delayMonths ?? holdMonths) || 0),
        selection: ev.selection === 'multi' ? 'multi' : 'single',
        autoFired: false,
        options: (ev.options ?? []).map((opt) => ({
          ...opt,
          conditions: Array.isArray(opt.conditions) ? opt.conditions : [],
          conditionMode: opt.conditionMode === 'any' ? 'any' : 'all',
          effects: (opt.effects ?? []).map((eff) => ({
            ...eff,
            months: (eff.months === 'inf' || eff.months === null || !Number.isFinite(Number(eff.months)))
              ? -1
              : Number(eff.months),
            end: eff.end ?? null,
          })),
        })),
      }));
    } catch {
      return [];
    }
  }

  function saveEvents() {
    try {
      localStorage.setItem(EVENT_STORAGE_KEY, JSON.stringify(game.events.map(({ autoFired, delayCount, delayMonth, ...ev }) => ({
        ...ev,
        options: ev.options.map((opt) => ({
          ...opt,
          effects: opt.effects.map((eff) => ({
            ...eff,
            months: Number.isFinite(eff.months) ? eff.months : -1,
          })),
        })),
      }))));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }
  game.events = loadEvents();

  function loadMotions() {
    try {
      const raw = localStorage.getItem(MOTION_STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw).map((motion) => ({
        ...motion,
        conditions: Array.isArray(motion.conditions) ? motion.conditions : [],
        delayMonths: Math.max(0, Number(motion.delayMonths) || 0),
        countdown: Math.max(0, Number(motion.countdown) || 0),
        autoFired: false,
        options: (motion.options ?? []).map((opt) => ({
          ...opt,
          conditions: Array.isArray(opt.conditions) ? opt.conditions : [],
          conditionMode: opt.conditionMode === 'any' ? 'any' : 'all',
          effects: (opt.effects ?? []).map((eff) => ({
            ...eff,
            months: (eff.months === 'inf' || eff.months === null || !Number.isFinite(Number(eff.months)))
              ? -1
              : Number(eff.months),
            end: eff.end ?? null,
          })),
        })),
        expiryEffects: (motion.expiryEffects ?? []).map((eff) => ({
          ...eff,
          months: (eff.months === 'inf' || eff.months === null || !Number.isFinite(Number(eff.months)))
            ? -1
            : Number(eff.months),
          end: eff.end ?? null,
        })),
      }));
    } catch {
      return [];
    }
  }

  function saveMotions() {
    try {
      localStorage.setItem(MOTION_STORAGE_KEY, JSON.stringify(game.motions.map(({ autoFired, delayCount, delayMonth, ...motion }) => ({
        ...motion,
        options: motion.options.map((opt) => ({
          ...opt,
          effects: opt.effects.map((eff) => ({
            ...eff,
            months: Number.isFinite(eff.months) ? eff.months : -1,
          })),
        })),
        expiryEffects: (motion.expiryEffects ?? []).map((eff) => ({
          ...eff,
          months: Number.isFinite(eff.months) ? eff.months : -1,
        })),
      }))));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  game.motions = loadMotions();

  function loadEdicts() {
    try {
      const raw = localStorage.getItem(EDICT_STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw).map((edict) => ({
        ...edict,
        visible: Array.isArray(edict.visible) ? edict.visible : [],
        exec: Array.isArray(edict.exec) ? edict.exec : [],
        tag: edict.tag ?? '',
        eventCode: edict.eventCode ?? '',
      }));
    } catch {
      return [];
    }
  }

  function saveEdicts() {
    try {
      localStorage.setItem(EDICT_STORAGE_KEY, JSON.stringify(game.edicts));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  game.edicts = loadEdicts();

  function loadDiplomacy() {
    try {
      const raw = localStorage.getItem(DIPLOMACY_STORAGE_KEY);
      if (!raw) return [];
      return JSON.parse(raw).map((item) => ({
        ...item,
        visible: Array.isArray(item.visible) ? item.visible : [],
        exec: Array.isArray(item.exec) ? item.exec : [],
        months: Math.max(1, Number(item.months) || 1),
        target: item.target ?? '',
        eventCode: item.eventCode ?? '',
      }));
    } catch {
      return [];
    }
  }

  function persistDiplomacy() {
    try {
      localStorage.setItem(DIPLOMACY_STORAGE_KEY, JSON.stringify(game.diplomacy));
    } catch {
      /* 本地存储不可用时忽略 */
    }
  }

  game.diplomacy = loadDiplomacy();

  const averageElectorSatisfaction = () => average(game.electors.map((e) => e.satisfaction));
  const satisfactionOf = (org) =>
    org.avg ? averageElectorSatisfaction() : game.groups[org.id] ?? 0;

  /* ───────────── 面板渲染 ───────────── */

  const gaugeMarkup = (tier) => TIERS.map((_, i) => {
    const state = i < tier ? 'is-past' : i === tier ? 'is-now' : '';
    return `<i class="${state}"></i>`;
  }).join('');

  function renderTierLegend() {
    const legend = $('#tier-legend');
    legend.innerHTML = TIERS.map((tier) =>
      `<span class="tier-legend__item" style="--c:${tier.color}" title="${tier.desc}">${tier.name}</span>`
    ).join('');
  }

  // 生效中的效果对某项帝国状态的修正（同名合并）
  // 永久修正（期限 0）的账本
  function recordRecent(def) {
    game.recent.push({
      uid: `r${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      code: def.code,
      name: def.name,
      mods: def.mods.map((mod) => ({ ...mod })),
      year: game.year,
      month: game.month,
    });
  }

  const RECENT_MONTHS = 6;

  function recentAge(entry) {
    return game.year * 12 + game.month - (entry.year * 12 + entry.month);
  }

  function collectStatusRecent(statusId) {
    const merged = new Map();
    game.recent.forEach((entry) => {
      if (recentAge(entry) >= RECENT_MONTHS) return;
      entry.mods.forEach((mod) => {
        const [kind, key] = mod.target.split(':');
        if (kind !== 'empire' || key !== statusId) return;
        const prev = merged.get(entry.name) ?? { value: 0, count: 0 };
        merged.set(entry.name, { value: prev.value + mod.value, count: prev.count + 1 });
      });
    });
    return [...merged.entries()].map(([name, data]) => ({ name, ...data }));
  }

  // 已展示满 6 个月、移出「近期影响」的永久修正合计
  function collectStatusArchived(statusId) {
    let total = 0;
    game.recent.forEach((entry) => {
      if (recentAge(entry) < RECENT_MONTHS) return;
      entry.mods.forEach((mod) => {
        const [kind, key] = mod.target.split(':');
        if (kind !== 'empire' || key !== statusId) return;
        total += mod.value;
      });
    });
    return total;
  }

  function collectStatusEffects(statusId) {
    const merged = new Map();
    game.active.forEach((effect) => {
      effect.def.mods.forEach((mod) => {
        const [kind, key] = mod.target.split(':');
        if (kind !== 'empire' || key !== statusId) return;
        merged.set(effect.def.name, (merged.get(effect.def.name) ?? 0) + mod.value);
      });
    });
    return [...merged.entries()].map(([name, value]) => ({ name, value }));
  }

  function groupTargetOf(groupId) {
    if (groupId === 'electors') return '*electors';
    return Object.prototype.hasOwnProperty.call(game.groups, groupId) ? groupId : null;
  }

  function collectGroupRecent(groupId) {
    const target = groupTargetOf(groupId);
    if (!target) return [];
    const merged = new Map();
    game.recent.forEach((entry) => {
      if (recentAge(entry) >= RECENT_MONTHS) return;
      entry.mods.forEach((mod) => {
        if (mod.target !== `group:${target}`) return;
        const prev = merged.get(entry.name) ?? { value: 0, count: 0 };
        merged.set(entry.name, { value: prev.value + mod.value, count: prev.count + 1 });
      });
    });
    return [...merged.entries()].map(([name, data]) => ({ name, ...data }));
  }

  function collectGroupArchived(groupId) {
    const target = groupTargetOf(groupId);
    if (!target) return 0;
    let total = 0;
    game.recent.forEach((entry) => {
      if (recentAge(entry) < RECENT_MONTHS) return;
      entry.mods.forEach((mod) => {
        if (mod.target === `group:${target}`) total += mod.value;
      });
    });
    return total;
  }

  function collectGroupEffects(groupId) {
    const target = groupTargetOf(groupId);
    if (!target) return [];
    const merged = new Map();
    game.active.forEach((effect) => {
      effect.def.mods.forEach((mod) => {
        if (mod.target !== `group:${target}`) return;
        merged.set(effect.def.name, (merged.get(effect.def.name) ?? 0) + mod.value);
      });
    });
    return [...merged.entries()].map(([name, value]) => ({ name, value }));
  }

  function groupTotalOf(groupId) {
    if (groupId === 'electors') return averageElectorSatisfaction();
    return Object.prototype.hasOwnProperty.call(game.groups, groupId) ? game.groups[groupId] : null;
  }

  const modsValueClass = (value) => (value > 0 ? 'is-pos' : value < 0 ? 'is-neg' : 'is-zero');

  function statusMarkup(status) {
    const value = game.empire[status.id];
    const tier = TIERS[tierIndex(value)];
    const valueCls = (v) => (v > 0 ? 'is-pos' : v < 0 ? 'is-neg' : 'is-zero');

    const recentMods = collectStatusRecent(status.id);
    const effectMods = collectStatusEffects(status.id);

    const archived = collectStatusArchived(status.id);

    let recentRows = recentMods.map((mod) => `
      <li class="mods__row">
        <span class="mods__label">${mod.name}<span class="mods__note">永久${mod.count > 1 ? ` · ${mod.count} 次` : ''}</span></span>
        <span class="mods__value ${valueCls(mod.value)}">${signed(mod.value)}</span>
      </li>`).join('');

    if (archived) {
      recentRows += `
        <li class="mods__row mods__row--archive">
          <span class="mods__label">更早的永久修正<span class="mods__note">已移出近期</span></span>
          <span class="mods__value ${valueCls(archived)}">${signed(archived)}</span>
        </li>`;
    }

    if (!recentRows) recentRows = '<li class="mods__empty">暂无永久修正</li>';

    const effectRows = effectMods.length
      ? effectMods.map((mod) => `
        <li class="mods__row">
          <span class="mods__label">${mod.name}<span class="mods__note">生效中</span></span>
          <span class="mods__value ${valueCls(mod.value)}">${signed(mod.value)}</span>
        </li>`).join('')
      : '<li class="mods__empty">暂无生效效果</li>';

    const totalCls = valueCls(value);

    return `
      <section class="status" data-id="${status.id}" style="--c:${tier.color}">
        <button class="status__head" type="button" aria-expanded="false" aria-controls="detail-${status.id}">
          <span class="status__icon"><svg><use href="#i-${status.icon}"/></svg></span>
          <span class="status__main">
            <span class="status__row">
              <span class="status__name">${status.name}</span>
              <span class="status__tier" title="${tier.desc}">${tier.name}</span>
            </span>
            <span class="status__gauge" role="img"
                  aria-label="档位：${tier.name}（七档中第 ${tierIndex(value) + 1} 档）">${gaugeMarkup(tierIndex(value))}</span>
          </span>
          <span class="status__chevron"><svg><use href="#i-chevron"/></svg></span>
        </button>
        <div class="status__detail" id="detail-${status.id}" role="region" aria-label="${status.name}修正构成">
          <div class="status__detail-inner">
            <p class="detail-title">近期影响</p>
            <ul class="mods">${recentRows}</ul>
            <p class="detail-title detail-title--sub">生效效果</p>
            <ul class="mods">${effectRows}</ul>
            <div class="mods__total">
              <span>总修正</span>
              <span class="mods__value ${totalCls}">${signed(value)}</span>
            </div>
          </div>
        </div>
      </section>`;
  }

  // 有待处理事件时，在帝国状态下方单开一行「事件」
  function eventsRowMarkup() {
    if (!game.pendingEvents.length) return '';

    const items = game.pendingEvents.map((ev) => `
      <li>
        <button class="event-item" type="button" data-event="${ev.uid}">
          <span class="event-item__code">${ev.code}</span>
          <span class="event-item__name">${ev.name || '未命名事件'}</span>
          <span class="event-item__go">处理 ›</span>
        </button>
      </li>`).join('');

    return `
      <section class="status status--events" data-id="events">
        <button class="status__head" type="button" aria-expanded="true" aria-controls="detail-events">
          <span class="status__icon"><svg><use href="#i-scroll"/></svg></span>
          <span class="status__main">
            <span class="status__row">
              <span class="status__name">事件</span>
              <span class="status__tier" style="--c:#c49a5a">${game.pendingEvents.length} 件待处理</span>
            </span>
            <span class="status__hint">完成所有事件后方可推进时间</span>
          </span>
          <span class="status__chevron"><svg><use href="#i-chevron"/></svg></span>
        </button>
        <div class="status__detail" id="detail-events" role="region" aria-label="待处理事件">
          <div class="status__detail-inner">
            <p class="detail-title">待处理事件</p>
            <ul class="event-list">${items}</ul>
          </div>
        </div>
      </section>`;
  }
  let statusInitialized = false;

  function renderStatuses() {
    const list = $('#status-list');
    const openIds = $$('.status.is-open', list).map((el) => el.dataset.id);
    list.innerHTML = STATUSES.map(statusMarkup).join('') + eventsRowMarkup();

    const toOpen = (statusInitialized ? openIds : [STATUSES[0].id]).filter((id) => id !== 'events');
    statusInitialized = true;
    toOpen.forEach((id) => {
      const section = list.querySelector(`.status[data-id="${id}"]`);
      if (!section) return;
      section.classList.add('is-open');
      section.querySelector('.status__head').setAttribute('aria-expanded', 'true');
      section.querySelector('.status__detail').style.maxHeight = 'none';
    });

    const eventsRow = list.querySelector('.status[data-id="events"]');
    if (eventsRow) {
      eventsRow.classList.add('is-open');
      eventsRow.querySelector('.status__head').setAttribute('aria-expanded', 'true');
      eventsRow.querySelector('.status__detail').style.maxHeight = 'none';
    }
  }

  function toggleStatus(section) {
    if (!section) return;
    const head = $('.status__head', section);
    const detail = $('.status__detail', section);
    const willOpen = !section.classList.contains('is-open');

    section.classList.toggle('is-open', willOpen);
    head.setAttribute('aria-expanded', String(willOpen));

    if (willOpen) {
      detail.style.maxHeight = detail.scrollHeight + 'px';
      detail.addEventListener('transitionend', function onEnd(event) {
        if (event.propertyName !== 'max-height' || event.target !== detail) return;
        detail.removeEventListener('transitionend', onEnd);
        if (section.classList.contains('is-open')) detail.style.maxHeight = 'none';
      });
      setTimeout(() => revealStatus(section), 360);
    } else {
      detail.style.maxHeight = detail.scrollHeight + 'px';
      void detail.offsetHeight;
      detail.style.maxHeight = '0px';
    }
  }

  function revealStatus(section) {
    const list = section.closest('.status-list');
    if (!list || !section.classList.contains('is-open')) return;
    const box = section.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    if (box.bottom > view.bottom - 2) {
      section.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
  }

  const influenceMarkup = (name) => {
    const inf = INFLUENCE.find((i) => i.name === name) ?? INFLUENCE[0];
    return `<span class="faction__infl" style="--infl:${inf.color}">
              <span class="faction__infl-label">影响力</span>
              <i class="faction__dot" aria-hidden="true"></i>
              <b>${inf.name}</b>
            </span>`;
  };

  const satisfactionMarkup = (score, avg) => {
    const idx = tierIndex(score);
    const tier = TIERS[idx];
    return `<span class="faction__sat" style="--c:${tier.color}">
              <span class="faction__sat-label">${avg ? '平均满意度' : '满意度'}</span>
              <span class="faction__gauge" role="img"
                    aria-label="满意度：${tier.name}（七档中第 ${idx + 1} 档）">${gaugeMarkup(idx)}</span>
              <span class="faction__sat-tier">${tier.name}</span>
            </span>`;
  };

  function memberRows(unit, count, withGauge) {
    return Array.from({ length: count }, (_, i) => `
      <li class="member-row">
        <span class="member-row__idx">${ROMAN[i] ?? i + 1}</span>
        <span class="member-row__name">${unit} · 待补充</span>
        ${withGauge
          ? `<span class="member-row__gauge" aria-hidden="true">${'<i></i>'.repeat(TIERS.length)}</span>`
          : '<span class="member-row__tag">席位</span>'}
      </li>`).join('');
  }

  function electorRows() {
    return `<ul class="members members--electors">${game.electors.map((elector, i) => {
      const loyalty = LOYALTY[loyaltyBand(elector.loyalty)];
      const tier = TIERS[tierIndex(elector.satisfaction)];
      return `
        <li class="member-row member-row--elector">
          <span class="member-row__idx">${ROMAN[i] ?? i + 1}</span>
          <span class="member-row__name">${elector.name}</span>
          <span class="loyalty" style="--lc:${loyalty.color}">${loyalty.name}</span>
          <span class="member-row__sat" style="color:${tier.color}" title="满意度">${tier.name}</span>
        </li>`;
    }).join('')}</ul>`;
  }

  function interestGroupMarkup(item, open) {
    const meta = item.influence
      ? influenceMarkup(item.influence)
      : `<span class="faction__tag">${item.tag ?? ''}</span>`;

    const status = item.loyal
      ? `<span class="faction__loyal"><svg><use href="#i-crown"/></svg><span>${item.loyal}</span></span>`
      : item.id === 'council'
        ? `<span class="faction__note">${item.note ?? ''}</span>`
        : satisfactionMarkup(satisfactionOf(item), Boolean(item.avg));

    return `
      <article class="faction ${open ? 'is-open' : ''}" data-id="${item.id}">
        <button class="faction__head" type="button" aria-expanded="${open}" aria-controls="group-detail-${item.id}">
          <span class="faction__top">
            <span class="faction__name">${item.name}</span>
            <span class="faction__group" title="${item.group}">${item.group}</span>
            ${meta}
            <span class="faction__chevron"><svg><use href="#i-chevron"/></svg></span>
          </span>
          ${status}
        </button>
        ${motionRows(item.id)}
        ${groupDetailMarkup(item)}
      </article>`;
  }

  function groupDetailMarkup(item) {
    const recent = collectGroupRecent(item.id);
    const archived = collectGroupArchived(item.id);
    const active = collectGroupEffects(item.id);
    const total = groupTotalOf(item.id);

    let recentRows = recent.map((mod) => `
      <li class="mods__row">
        <span class="mods__label">${mod.name}<span class="mods__note">永久${mod.count > 1 ? ` · ${mod.count} 次` : ''}</span></span>
        <span class="mods__value ${modsValueClass(mod.value)}">${signed(mod.value)}</span>
      </li>`).join('');

    if (archived) {
      recentRows += `
        <li class="mods__row mods__row--archive">
          <span class="mods__label">更早的永久修正<span class="mods__note">已移出近期</span></span>
          <span class="mods__value ${modsValueClass(archived)}">${signed(archived)}</span>
        </li>`;
    }

    if (!recentRows) recentRows = '<li class="mods__empty">暂无永久修正</li>';

    const activeRows = active.length
      ? active.map((mod) => `
        <li class="mods__row">
          <span class="mods__label">${mod.name}<span class="mods__note">生效中</span></span>
          <span class="mods__value ${modsValueClass(mod.value)}">${signed(mod.value)}</span>
        </li>`).join('')
      : '<li class="mods__empty">暂无生效效果</li>';

    const detail = item.detail ? DETAILS[item.detail] : null;
    const members = detail
      ? `<p class="detail-title detail-title--sub">成员</p>${
          item.id === 'electors'
            ? electorRows()
            : `<ul class="members">${memberRows(detail.unit, detail.rows, detail.gauge)}</ul>`
        }`
      : '';

    return `
      <div class="faction__detail" id="group-detail-${item.id}">
        <div class="faction__detail-inner">
          <p class="detail-title">近期影响</p>
          <ul class="mods">${recentRows}</ul>
          <p class="detail-title detail-title--sub">生效效果</p>
          <ul class="mods">${activeRows}</ul>
          ${total === null
            ? '<p class="mods__empty">该集团不计满意度修正</p>'
            : `<div class="mods__total"><span>总修正</span><span class="mods__value ${modsValueClass(total)}">${signed(total)}</span></div>`}
          ${members}
        </div>
      </div>`;
  }

  function renderGroups() {
    const list = $('#group-list');
    if (!list) return;

    const openIds = $$('.faction.is-open', list).map((el) => el.dataset.id);
    const collapsed = list.classList.contains('is-collapsed');
    list.innerHTML = INTEREST_GROUPS.map((item) => interestGroupMarkup(item, openIds.includes(item.id))).join('');
    list.classList.toggle('is-collapsed', collapsed);

    const count = $('#group-count');
    if (count) count.textContent = String(INTEREST_GROUPS.length);
  }
  function renderDate() {
    $('#era-year').textContent = game.year;
    $('#era-month').textContent = game.month;
    $('#turn-round').textContent = `第 ${game.turn} 回合`;

    const blocked = game.pendingEvents.length > 0;
    const advance = $('#advance');
    advance.classList.toggle('is-blocked', blocked);
    advance.setAttribute('aria-disabled', String(blocked));

    $('#turn-next').textContent = blocked
      ? `待处理事件 ${game.pendingEvents.length} 件`
      : `下一月 · ${game.month === 12 ? game.year + 1 : game.year} 年 ${game.month === 12 ? 1 : game.month + 1} 月`;
  }

  function renderAll() {
    renderDate();
    renderStatuses();
    renderGroups();
    if ($('#edicts')?.classList.contains('is-open')) renderEdictPage();
    if ($('#envoy')?.classList.contains('is-open')) renderEnvoyPage();
  }

  /* ───────────── 效果系统：修正目标 ───────────── */

  const TARGET_GROUPS = [
    {
      label: '帝国状态',
      items: STATUSES.map((s) => [`empire:${s.id}`, s.name]),
    },
    {
      label: '利益集团满意度',
      items: [
        ...Object.entries(GROUP_LABELS).map(([id, name]) => [`group:${id}`, name]),
        ['group:*electors', '选帝侯委员会（全体）'],
      ],
    },
    {
      label: '选帝侯忠诚度',
      items: [
        ...game.electors.map((e) => [`loyalty:${e.id}`, e.name]),
        ['loyalty:all', '全体选帝侯'],
      ],
    },
  ];

  const targetOptions = () => TARGET_GROUPS.map((group) =>
    `<optgroup label="${group.label}">${group.items.map(([value, label]) =>
      `<option value="${value}">${label}</option>`).join('')}</optgroup>`
  ).join('');

  function targetLabel(target) {
    const [kind, key] = target.split(':');
    if (kind === 'empire') return STATUS_LABELS[key] ?? key;
    if (kind === 'group') return key === '*electors' ? '选帝侯委员会' : GROUP_LABELS[key] ?? key;
    if (kind === 'loyalty') return key === 'all' ? '全体选帝侯' : game.electors.find((e) => e.id === key)?.name ?? key;
    return target;
  }

  function applyMod(target, delta) {
    const [kind, key] = target.split(':');
    if (kind === 'empire') {
      game.empire[key] += delta;
    } else if (kind === 'group') {
      if (key === '*electors') {
        game.electors.forEach((elector) => {
          elector.satisfaction += delta;
        });
      } else if (key in game.groups) {
        game.groups[key] += delta;
      }
    } else if (kind === 'loyalty') {
      const targets = key === 'all' ? game.electors : game.electors.filter((e) => e.id === key);
      targets.forEach((elector) => {
        elector.loyalty += delta;
      });
    }
  }

  /* ───────────── 条件 ───────────── */

  const CONDITION_TYPES = [
    ['date', '日期到达'],
    ['status', '帝国状态达标'],
    ['satisfaction', '满意度达标'],
    ['eventDone', '事件已完成'],
    ['eventFired', '事件已触发'],
    ['eventOption', '事件选项已选'],
    ['effectActive', '效果存在'],
    ['effectCancelled', '效果已取消'],
    ['motionActive', '动议出现'],
    ['motionResolved', '动议已解决'],
    ['motionExpired', '动议已过期'],
    ['edictIssued', '诏令已颁布'],
  ];

  const EFFECT_TRIGGER_TYPES = [['now', '立即'], ['manual', '仅手动'], ...CONDITION_TYPES];
  const EFFECT_END_TYPES = [['none', '无'], ...CONDITION_TYPES];
  const EVENT_EFFECT_END_TYPES = [['none', '无'], ...CONDITION_TYPES];

  const durationLabel = (months) =>
    (months < 0 ? '持续' : months === 0 ? '永久' : `${months} 月`);
  const modsLabel = (mods) => mods.map((m) => `${targetLabel(m.target)} ${m.value > 0 ? '+' : ''}${m.value}`).join(' · ');

  const eventCodeOptions = (selected) => {
    if (!game.events.length) return '<option value="">（暂无事件）</option>';
    return game.events.map((ev) =>
      `<option value="${ev.code}" ${ev.code === selected ? 'selected' : ''}>${ev.code}${ev.name ? ` · ${ev.name}` : ''}</option>`).join('');
  };

  const eventOptionOptions = (code, selected = 0) => {
    const ev = game.events.find((item) => item.code === code);
    if (!ev || !ev.options.length) return '<option value="0">选项 1</option>';
    return ev.options.map((opt, index) =>
      `<option value="${index}" ${index === Number(selected) ? 'selected' : ''}>${index + 1} · ${opt.text}</option>`).join('');
  };

  const motionCodeOptions = (selected) => {
    if (!game.motions.length) return '<option value="">（暂无动议）</option>';
    return game.motions.map((motion) =>
      `<option value="${motion.code}" ${motion.code === selected ? 'selected' : ''}>${motion.code}${motion.name ? ` · ${motion.name}` : ''}</option>`).join('');
  };

  const edictCodeOptions = (selected) => {
    if (!game.edicts.length) return '<option value="">（暂无诏令）</option>';
    return game.edicts.map((edict) =>
      `<option value="${edict.code}" ${edict.code === selected ? 'selected' : ''}>${edict.code}${edict.name ? ` · ${edict.name}` : ''}</option>`).join('');
  };

  const effectCodeOptions = (selected) => {
    const codes = new Set(game.definitions.map((def) => def.code));
    game.events.forEach((ev) => ev.options.forEach((opt) => opt.effects.forEach((eff) => codes.add(eff.code))));
    game.motions.forEach((motion) => {
      motion.options.forEach((opt) => opt.effects.forEach((eff) => codes.add(eff.code)));
      (motion.expiryEffects ?? []).forEach((eff) => codes.add(eff.code));
    });
    const list = [...codes].filter(Boolean);
    if (!list.length) return '<option value="">（暂无效果代号）</option>';
    return list.map((code) => `<option value="${code}" ${code === selected ? 'selected' : ''}>${code}</option>`).join('');
  };

  function conditionArgsHtml(cond = {}) {
    const type = cond.type ?? 'date';

    if (type === 'date') {
      return `
        <input class="wb__input" data-k="year" type="number" min="2500" max="2700" value="${cond.year ?? game.year}">
        <span class="wb__unit">年</span>
        <input class="wb__input" data-k="month" type="number" min="1" max="12" value="${cond.month ?? game.month}">
        <span class="wb__unit">月</span>`;
    }

    if (type === 'status') {
      return `
        <select class="wb__select" data-k="target">
          ${STATUSES.map((s) => `<option value="${s.id}" ${cond.target === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
        </select>
        <select class="wb__select" data-k="op">
          <option value=">=" ${cond.op === '>=' ? 'selected' : ''}>≥</option>
          <option value="<=" ${cond.op === '<=' ? 'selected' : ''}>≤</option>
        </select>
        <select class="wb__select" data-k="tier">
          ${TIERS.map((t, i) => `<option value="${i}" ${cond.tier === i ? 'selected' : ''}>${t.name}</option>`).join('')}
        </select>`;
    }

    if (type === 'satisfaction') {
      const targets = [
        ['*electors', '选帝侯委员会'],
        ...Object.entries(GROUP_LABELS),
      ];
      return `
        <select class="wb__select" data-k="target">
          ${targets.map(([value, label]) => `<option value="${value}" ${cond.target === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <select class="wb__select" data-k="op">
          <option value=">=" ${cond.op === '>=' ? 'selected' : ''}>≥</option>
          <option value="<=" ${cond.op === '<=' ? 'selected' : ''}>≤</option>
        </select>
        <select class="wb__select" data-k="tier">
          ${TIERS.map((t, i) => `<option value="${i}" ${cond.tier === i ? 'selected' : ''}>${t.name}</option>`).join('')}
        </select>`;
    }

    if (type === 'eventDone' || type === 'eventFired') {
      return `<select class="wb__select" data-k="code">${eventCodeOptions(cond.code)}</select>`;
    }

    if (type === 'eventOption') {
      const code = cond.code ?? game.events[0]?.code ?? '';
      return `
        <select class="wb__select" data-k="code">${eventCodeOptions(code)}</select>
        <select class="wb__select" data-k="option">${eventOptionOptions(code, cond.option ?? 0)}</select>`;
    }

    if (type === 'effectActive' || type === 'effectCancelled') {
      return `<select class="wb__select" data-k="code">${effectCodeOptions(cond.code)}</select>`;
    }

    if (type === 'motionActive' || type === 'motionResolved' || type === 'motionExpired') {
      return `<select class="wb__select" data-k="code">${motionCodeOptions(cond.code)}</select>`;
    }

    if (type === 'edictIssued') {
      return `<select class="wb__select" data-k="code">${edictCodeOptions(cond.code)}</select>`;
    }

    return '';
  }

  function readConditionArgs(box, type) {
    const cond = { type };

    if (type === 'date') {
      cond.year = Number(box.querySelector('[data-k="year"]').value) || game.year;
      cond.month = Number(box.querySelector('[data-k="month"]').value) || game.month;
    } else if (type === 'status' || type === 'satisfaction') {
      cond.target = box.querySelector('[data-k="target"]').value;
      cond.op = box.querySelector('[data-k="op"]').value;
      cond.tier = Number(box.querySelector('[data-k="tier"]').value);
    } else if (type === 'eventOption') {
      cond.code = box.querySelector('[data-k="code"]')?.value ?? '';
      cond.option = Number(box.querySelector('[data-k="option"]')?.value ?? 0) || 0;
    } else if (type === 'eventDone' || type === 'eventFired' || type === 'effectActive' || type === 'effectCancelled'
      || type === 'motionActive' || type === 'motionResolved' || type === 'motionExpired'
      || type === 'edictIssued') {
      cond.code = box.querySelector('[data-k="code"]')?.value ?? '';
    }

    return cond;
  }

  function checkCondition(cond, fallback = false) {
    if (!cond || cond.type === 'none') return fallback;
    if (cond.type === 'now' || cond.type === 'manual') return true;

    if (cond.type === 'date') {
      return game.year * 12 + game.month >= cond.year * 12 + cond.month;
    }

    if (cond.type === 'eventDone') {
      return Boolean(game.completedEvents[cond.code]);
    }

    if (cond.type === 'eventFired') {
      return Boolean(game.firedEvents[cond.code]);
    }

    if (cond.type === 'eventOption') {
      return (game.eventChoices[cond.code] ?? []).includes(Number(cond.option));
    }

    if (cond.type === 'effectActive') {
      return game.active.some((instance) => instance.def.code === cond.code);
    }

    if (cond.type === 'effectCancelled') {
      return Boolean(game.cancelledEffects[cond.code]);
    }

    if (cond.type === 'motionActive') {
      return game.pendingMotions.some((motion) => motion.code === cond.code);
    }

    if (cond.type === 'motionResolved') {
      return Boolean(game.resolvedMotions[cond.code]);
    }

    if (cond.type === 'motionExpired') {
      return Boolean(game.expiredMotions[cond.code]);
    }

    if (cond.type === 'edictIssued') {
      return Boolean(game.issuedEdicts[cond.code]);
    }

    if (cond.type === 'status') {
      const idx = tierIndex(game.empire[cond.target] ?? 0);
      return cond.op === '>=' ? idx >= cond.tier : idx <= cond.tier;
    }

    if (cond.type === 'satisfaction') {
      const score = cond.target === '*electors'
        ? averageElectorSatisfaction()
        : game.groups[cond.target] ?? 0;
      const idx = tierIndex(score);
      return cond.op === '>=' ? idx >= cond.tier : idx <= cond.tier;
    }

    return fallback;
  }

  function describeCondition(cond) {
    if (!cond || cond.type === 'none') return '无条件';
    if (cond.type === 'now') return '立即';
    if (cond.type === 'manual') return '仅手动';
    if (cond.type === 'date') return `日期 ${cond.year} 年 ${cond.month} 月`;
    if (cond.type === 'status') {
      return `${STATUS_LABELS[cond.target] ?? cond.target} ${cond.op === '>=' ? '≥' : '≤'} ${TIERS[cond.tier].name}`;
    }
    if (cond.type === 'satisfaction') {
      const name = cond.target === '*electors' ? '选帝侯委员会' : GROUP_LABELS[cond.target] ?? cond.target;
      return `满意度 ${name} ${cond.op === '>=' ? '≥' : '≤'} ${TIERS[cond.tier].name}`;
    }
    if (cond.type === 'eventDone') return `事件 ${cond.code} 已完成`;
    if (cond.type === 'eventFired') return `事件 ${cond.code} 已触发`;
    if (cond.type === 'eventOption') {
      const ev = game.events.find((item) => item.code === cond.code);
      const option = ev?.options?.[Number(cond.option)];
      return `事件 ${cond.code} · 选项 ${Number(cond.option) + 1}${option ? `「${option.text}」` : ''}`;
    }
    if (cond.type === 'effectActive') return `效果 ${cond.code} 存在`;
    if (cond.type === 'effectCancelled') return `效果 ${cond.code} 已取消`;
    if (cond.type === 'motionActive') return `动议 ${cond.code} 出现`;
    if (cond.type === 'motionResolved') return `动议 ${cond.code} 已解决`;
    if (cond.type === 'motionExpired') return `动议 ${cond.code} 已过期`;
    if (cond.type === 'edictIssued') return `诏令 ${cond.code} 已颁布`;
    return cond.type;
  }

  /* ───────────── 效果落地 / 取消 / 结算 ───────────── */

  function snapshotDef(def) {
    return {
      name: def.name,
      code: def.code,
      months: def.months,
      mods: def.mods.map((mod) => ({ ...mod })),
      end: def.end ? { ...def.end } : null,
      trigger: def.trigger ? { ...def.trigger } : null,
    };
  }

  const NOTICE_LINGER_MS = 3000;
  const NOTICE_MAX = 12;

  function notify(tag, text) {
    const host = $('#map-notices');
    if (!host) return;

    const el = document.createElement('div');
    el.className = 'notice is-hot';
    el.innerHTML = `
      <span class="notice__tag">${tag}</span>
      <span class="notice__text">${text}</span>
      <span class="notice__date">${game.year} 年 ${game.month} 月</span>`;
    host.appendChild(el);
    while (host.children.length > NOTICE_MAX) host.firstElementChild.remove();

    let removed = false;
    let timer = null;
    const remove = () => {
      if (removed) return;
      removed = true;
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 320);
    };
    const startDismiss = () => {
      if (timer || removed) return;
      timer = setTimeout(remove, NOTICE_LINGER_MS);
    };

    // 高光保留到鼠标扫过；移出后开始 3 秒计时
    el.addEventListener('mouseenter', () => el.classList.remove('is-hot'));
    el.addEventListener('mouseleave', startDismiss);
    el.addEventListener('click', remove);
  }

  function applyDefinition(def) {
    def.mods.forEach((mod) => applyMod(mod.target, mod.value));
    def.triggered = true;

    if (def.months !== 0) {
      game.active.push({
        uid: `a${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
        def: snapshotDef(def),
        remaining: def.months < 0 ? Infinity : def.months,
      });
    } else {
      recordRecent(def);
    }

    notify('效果触发', def.name);
  }

  function cancelActive(instance) {
    instance.def.mods.forEach((mod) => applyMod(mod.target, -mod.value));
    game.active = game.active.filter((item) => item !== instance);
    game.cancelledEffects[instance.def.code] = (game.cancelledEffects[instance.def.code] ?? 0) + 1;
  }

  function tickEffects() {
    const expired = [];
    [...game.active].forEach((instance) => {
      if (Number.isFinite(instance.remaining)) instance.remaining -= 1;
      if (Number.isFinite(instance.remaining) && instance.remaining <= 0) {
        expired.push(instance.def.name);
        cancelActive(instance);
      }
    });
    return expired;
  }

  function autoCancelEffects() {
    let changed = false;
    [...game.active].forEach((instance) => {
      if (!instance.def.end) return;
      if (!checkCondition(instance.def.end, false)) return;
      cancelActive(instance);
      changed = true;
    });
    return changed;
  }

  function autoTriggerEffects() {
    let changed = false;
    game.definitions.forEach((def) => {
      if (def.triggered) return;
      if (!def.trigger || def.trigger.type === 'manual') return;
      if ((def.delayMonths || 0) > 0) return;
      if (!checkCondition(def.trigger, false)) return;
      applyDefinition(def);
      changed = true;
    });
    return changed;
  }

  function queueEvent(def) {
    if (!def) return false;
    if (game.pendingEvents.some((ev) => ev.uid === def.uid)) return false;
    game.firedEvents[def.code] = (game.firedEvents[def.code] ?? 0) + 1;
    game.pendingEvents.push(def);
    return true;
  }

  function autoTriggerEvents() {
    let changed = false;
    game.events.forEach((def) => {
      if (def.autoFired) return;
      if (!Array.isArray(def.conditions) || !def.conditions.length) return;
      if ((def.delayMonths || 0) > 0) return;
      if (!def.conditions.every((cond) => checkCondition(cond, false))) return;
      def.autoFired = true;
      if (queueEvent(def)) changed = true;
    });
    return changed;
  }

  function spawnMotion(def) {
    if (!def) return false;
    if (game.pendingMotions.some((motion) => motion.uid === def.uid)) return false;

    const motion = {
      ...def,
      conditions: (def.conditions ?? []).map((cond) => ({ ...cond })),
      options: (def.options ?? []).map((opt) => ({
        ...opt,
        effects: (opt.effects ?? []).map((eff) => ({
          ...eff,
          end: eff.end ? { ...eff.end } : null,
        })),
      })),
      expiryEffects: (def.expiryEffects ?? []).map((eff) => ({
        ...eff,
        end: eff.end ? { ...eff.end } : null,
      })),
      remaining: def.countdown > 0 ? def.countdown : Infinity,
    };

    game.firedMotions[def.code] = (game.firedMotions[def.code] ?? 0) + 1;
    game.pendingMotions.push(motion);
    notify('动议出现', `${motionGroupLabel(motion.group)} · ${motion.kind} · ${motion.name || motion.code}`);
    return true;
  }

  function autoTriggerMotions() {
    let changed = false;
    game.motions.forEach((def) => {
      if (def.autoFired) return;
      if (!Array.isArray(def.conditions) || !def.conditions.length) return;
      if ((def.delayMonths || 0) > 0) return;
      if (!def.conditions.every((cond) => checkCondition(cond, false))) return;
      def.autoFired = true;
      if (spawnMotion(def)) changed = true;
    });
    return changed;
  }

  // 每月推进：倒计时、延迟计数、到期动议
  function tickMotions() {
    const expired = [];
    game.pendingMotions = game.pendingMotions.filter((motion) => {
      if (!Number.isFinite(motion.remaining)) return true;
      motion.remaining -= 1;
      if (motion.remaining > 0) return true;
      expired.push(motion);
      return false;
    });

    expired.forEach((motion) => {
      (motion.expiryEffects ?? []).forEach((eff) => applyEventEffect(eff));
      game.expiredMotions[motion.code] = (game.expiredMotions[motion.code] ?? 0) + 1;
      notify('动议过期', motion.name || motion.code);
    });
    return expired;
  }

  function freeEnvoyMission(mission, withNotify = true) {
    if (!mission) return;
    game.envoy.missions = game.envoy.missions.filter((item) => item !== mission);
    if (withNotify) notify('使团归国', mission.missionName);
    if ($('#envoy')?.classList.contains('is-open')) renderEnvoyPage();
  }

  function fireEnvoyEvent(mission) {
    mission.fired = true;

    const event = game.events.find((item) => item.code === mission.eventCode);
    if (!event) {
      notify('外交失败', `${mission.missionName}：关联事件不存在`);
      freeEnvoyMission(mission, false);
      return;
    }

    event.autoFired = true;
    queueEvent(event);
    mission.eventUid = event.uid;
    notify('外交事件', mission.missionName);
    if (!$('#event-modal').open) openEventModal(event);
  }

  // 每月推进：所有在外的使团各减 1
  function tickEnvoy() {
    if (!game.envoy.missions.length) return;
    [...game.envoy.missions].forEach((mission) => {
      if (mission.fired) return;
      mission.remaining -= 1;
      if (mission.remaining > 0) return;
      mission.remaining = 0;
      fireEnvoyEvent(mission);
    });
  }

  // 统一延迟扳机：条件持续满足 N 个月后才触发
  function advanceDelays() {
    const key = game.year * 12 + game.month;

    const due = (holder) => {
      const delay = Math.max(0, holder.delayMonths || 0);
      if (delay <= 0) return false;
      if (holder.delayMonth !== key) {
        holder.delayCount = (holder.delayCount ?? 0) + 1;
        holder.delayMonth = key;
      }
      return holder.delayCount >= delay;
    };

    game.definitions.forEach((def) => {
      if (def.triggered || !def.trigger || def.trigger.type === 'manual') return;
      if (!checkCondition(def.trigger, false)) { def.delayCount = 0; def.delayMonth = null; return; }
      if (due(def)) applyDefinition(def);
    });

    game.events.forEach((def) => {
      if (def.autoFired || !Array.isArray(def.conditions) || !def.conditions.length) return;
      if (!def.conditions.every((cond) => checkCondition(cond, false))) { def.delayCount = 0; def.delayMonth = null; return; }
      if (due(def)) { def.autoFired = true; queueEvent(def); }
    });

    game.motions.forEach((def) => {
      if (def.autoFired || !Array.isArray(def.conditions) || !def.conditions.length) return;
      if (!def.conditions.every((cond) => checkCondition(cond, false))) { def.delayCount = 0; def.delayMonth = null; return; }
      if (due(def)) { def.autoFired = true; spawnMotion(def); }
    });
  }

  let settling = false;

  // 状态变化后反复结算：取消 → 触发效果 → 触发事件 → 触发动议
  function settle() {
    if (settling) return;
    settling = true;

    for (let i = 0; i < 40; i += 1) {
      let changed = false;
      if (autoCancelEffects()) changed = true;
      if (autoTriggerEffects()) changed = true;
      if (autoTriggerEvents()) changed = true;
      if (autoTriggerMotions()) changed = true;
      if (!changed) break;
    }

    settling = false;
    renderAll();
    renderWorkbenchLists();
    renderEventList();
    renderMotionList();
  }

  function activate(def) {
    if (!checkCondition(def.trigger, true)) {
      toast('触发条件未满足，无法施加');
      return false;
    }
    applyDefinition(def);
    toast(`已施加「${def.name}」${durationLabel(def.months)}`);
    settle();
    return true;
  }

  function revokeActive(uid) {
    const instance = game.active.find((item) => item.uid === uid);
    if (!instance) return;
    cancelActive(instance);
    toast(`已取消「${instance.def.name}」`);
    settle();
  }

  function advanceMonth() {
    game.month += 1;
    game.turn += 1;
    if (game.month > 12) {
      game.month = 1;
      game.year += 1;
    }

    const expired = tickEffects();
    tickMotions();
    tickEnvoy();
    advanceDelays();
    settle();
    toast(`时间推进至 ${game.year} 年 ${game.month} 月${expired.length ? ` · 到期：${expired.join('、')}` : ''}`);
  }
  /* ───────────── 工作台：条件选择器与表单 ───────────── */

  function fillSelect(select, options) {
    select.innerHTML = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  }

  function renderConditionPicker(selectId, boxId, types, cond) {
    const select = $(selectId);
    const box = $(boxId);
    const type = cond?.type ?? types[0][0];
    select.innerHTML = types.map(([value, label]) =>
      `<option value="${value}" ${value === type ? 'selected' : ''}>${label}</option>`).join('');
    select.value = type;
    box.innerHTML = conditionArgsHtml({ ...cond, type });
  }

  function readConditionPicker(selectId, boxId) {
    const select = $(selectId);
    const box = $(boxId);
    if (select.value === 'none') return null;
    return readConditionArgs(box, select.value);
  }

  function modRowMarkup(value = 5) {
    return `
      <div class="wb__mod">
        <select class="wb__select mod-target">${targetOptions()}</select>
        <input class="wb__input mod-value" type="number" step="1" value="${value}">
        <button class="wb__del mod-del" type="button" aria-label="删除修正">×</button>
      </div>`;
  }

  function renderModRows(mods) {
    const list = $('#eff-mod-list');
    const rows = mods && mods.length ? mods : [{ target: 'empire:treasury', value: 5 }];
    list.innerHTML = rows.map((mod) => modRowMarkup(mod.value)).join('');
    $$('.wb__mod', list).forEach((row, index) => {
      row.querySelector('.mod-target').value = rows[index].target;
    });
  }

  let editingDefUid = null;

  function setEffectEditing(def) {
    editingDefUid = def?.uid ?? null;
    $('#eff-save').textContent = def ? '更新定义' : '保存定义';
    $('#eff-save-apply').textContent = def ? '更新并施加' : '保存并施加';
  }

  function resetWorkbenchForm() {
    setEffectEditing(null);
    $('#eff-name').value = '';
    $('#eff-code').value = '';
    $('#eff-months').value = 0;
    $('#eff-delay').value = '0';
    renderConditionPicker('#eff-trigger', '#eff-trigger-args', EFFECT_TRIGGER_TYPES, { type: 'now' });
    renderConditionPicker('#eff-end', '#eff-end-args', EFFECT_END_TYPES, { type: 'none' });
    $('#eff-mod-list').innerHTML = modRowMarkup(5);
    $$('#eff-mod-list .mod-target').forEach((select) => { select.value = 'empire:treasury'; });
  }

  // 代号在“效果命名空间”里是否已被占用：效果定义 / 事件效果 / 动议效果
  function effectCodeOwner(code, options = {}) {
    const { ignoreDefUid = null, ignoreEventUid = null, ignoreMotionUid = null } = options;
    if (game.definitions.some((def) => def.code === code && def.uid !== ignoreDefUid)) return '效果定义';
    if (game.events.some((ev) => ev.uid !== ignoreEventUid
      && ev.options.some((opt) => opt.effects.some((eff) => eff.code === code)))) return '事件效果';
    if (game.motions.some((motion) => motion.uid !== ignoreMotionUid
      && motion.options.some((opt) => opt.effects.some((eff) => eff.code === code)))) return '动议效果';
    if (game.motions.some((motion) => motion.uid !== ignoreMotionUid
      && (motion.expiryEffects ?? []).some((eff) => eff.code === code))) return '动议效果';
    return null;
  }

  function nextEffectCode() {
    let n = game.definitions.length + 1;
    let code = `EFF-${String(n).padStart(3, '0')}`;
    while (effectCodeOwner(code)) {
      n += 1;
      code = `EFF-${String(n).padStart(3, '0')}`;
    }
    return code;
  }

  function readDefinition() {
    const name = $('#eff-name').value.trim();
    if (!name) { toast('请先填写效果名称'); return null; }

    const raw = Number($('#eff-months').value);
    const months = Number.isFinite(raw) ? Math.floor(raw) : 0;
    const delayMonths = Math.max(0, Math.floor(Number($('#eff-delay').value) || 0));

    const mods = $$('.wb__mod').map((row) => ({
      target: row.querySelector('.mod-target').value,
      value: Number(row.querySelector('.mod-value').value) || 0,
    })).filter((mod) => mod.value !== 0);

    if (!mods.length) { toast('至少需要一条非零修正'); return null; }

    let code = $('#eff-code').value.trim();
    if (code) {
      const owner = effectCodeOwner(code, { ignoreDefUid: editingDefUid });
      if (owner) {
        toast(`效果代号「${code}」已被${owner}占用`);
        return null;
      }
    } else {
      code = nextEffectCode();
    }

    return {
      uid: editingDefUid ?? `d${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      name,
      code,
      months,
      delayMonths,
      trigger: readConditionPicker('#eff-trigger', '#eff-trigger-args'),
      end: readConditionPicker('#eff-end', '#eff-end-args'),
      mods,
    };
  }

  function saveDefinition(apply) {
    const def = readDefinition();
    if (!def) return;

    const wasEditing = Boolean(editingDefUid);
    if (wasEditing) {
      const index = game.definitions.findIndex((item) => item.uid === editingDefUid);
      if (index >= 0) {
        const oldCode = game.definitions[index].code;
        // 编辑正在生效的效果时先撤下旧实例，再按新定义重新判定
        [...game.active]
          .filter((instance) => instance.def.code === oldCode || instance.def.code === def.code)
          .forEach(cancelActive);
        def.uid = editingDefUid;
        def.triggered = false;
        game.definitions[index] = def;
      }
    } else {
      game.definitions.push(def);
    }

    saveDefinitions();
    resetWorkbenchForm();
    renderWorkbenchLists();
    toast(wasEditing ? `已更新「${def.name}」` : `已保存「${def.name}」`);

    if (apply) activate(def);
    settle();
  }

  function editDefinition(def) {
    setEffectEditing(def);
    $('#eff-name').value = def.name;
    $('#eff-code').value = def.code;
    $('#eff-months').value = def.months;
    $('#eff-delay').value = def.delayMonths ?? 0;
    renderConditionPicker('#eff-trigger', '#eff-trigger-args', EFFECT_TRIGGER_TYPES, def.trigger ?? { type: 'now' });
    renderConditionPicker('#eff-end', '#eff-end-args', EFFECT_END_TYPES, def.end ?? { type: 'none' });
    renderModRows(def.mods);
    switchWorkbenchTab('effect');
    toast(`已载入「${def.name}」，可直接修改后保存`);
  }

  function renderWorkbenchLists() {
    const query = $('#def-search')?.value ?? '';
    const filteredDefs = game.definitions.filter((def) => matchQuery([
      def.code,
      def.name,
      durationLabel(def.months),
      def.delayMonths ? `延迟 ${def.delayMonths} 月` : '',
      describeCondition(def.trigger),
      def.end ? describeCondition(def.end) : '',
      modsLabel(def.mods),
    ].join(' '), query));

    libraryCount('#def-count', filteredDefs.length, game.definitions.length, query);
    $('#active-count').textContent = game.active.length;

    $('#def-list').innerHTML = filteredDefs.length
      ? filteredDefs.map((def) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${def.name} <b>${def.code}</b></div>
            <div class="wb__item-meta">${durationLabel(def.months)}${def.delayMonths ? ` · 延迟 ${def.delayMonths} 月` : ''} · ${describeCondition(def.trigger)} · ${modsLabel(def.mods)}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-edit="${def.uid}">编辑</button>
            <button class="wb__mini" type="button" data-apply="${def.uid}">施加</button>
            <button class="wb__mini" type="button" data-del="${def.uid}">删除</button>
          </div>
        </div>`).join('')
      : `<div class="wb__empty">${game.definitions.length ? '没有匹配的定义。' : '还没有定义。'}</div>`;

    $('#active-list').innerHTML = game.active.length
      ? game.active.map((instance) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${instance.def.name} <b>${instance.def.code}</b></div>
            <div class="wb__item-meta">${Number.isFinite(instance.remaining) ? `剩余 ${instance.remaining} 月` : '持续'} · ${modsLabel(instance.def.mods)}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-revoke="${instance.uid}">取消</button>
          </div>
        </div>`).join('')
      : '<div class="wb__empty">当前没有生效中的效果。</div>';
  }

  // 四个库 → 一份 JSON（剥掉运行期字段）
  function exportContent() {
    const payload = {
      format: 'ekf-content',
      version: 1,
      exportedAt: new Date().toISOString(),
      effects: game.definitions.map(({ triggered, delayCount, delayMonth, ...def }) => def),
      events: game.events.map(({ autoFired, delayCount, delayMonth, ...ev }) => ev),
      motions: game.motions.map(({ autoFired, delayCount, delayMonth, ...motion }) => motion),
      edicts: game.edicts.map((edict) => ({ ...edict })),
      diplomacy: game.diplomacy.map((item) => ({ ...item })),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ekf-content-${game.year}-${String(game.month).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    toast(`已导出：效果 ${payload.effects.length} · 事件 ${payload.events.length} · 动议 ${payload.motions.length} · 诏令 ${payload.edicts.length} · 外交 ${payload.diplomacy.length}`);
  }

  // 导入一份 JSON：覆盖 localStorage 后整页重载，避免半套状态
  function importContent(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.effects) || !Array.isArray(data.events)
          || !Array.isArray(data.motions) || !Array.isArray(data.edicts)) {
          throw new Error('不是完整的 ekf-content 文件');
        }

        const diplomacy = Array.isArray(data.diplomacy) ? data.diplomacy : [];
        const message = `导入会覆盖当前浏览器里的定义：\n效果 ${data.effects.length} · 事件 ${data.events.length} · 动议 ${data.motions.length} · 诏令 ${data.edicts.length} · 外交 ${diplomacy.length}\n继续？`;
        if (!window.confirm(message)) return;

        const effects = data.effects.map(({ triggered, delayCount, delayMonth, ...def }) => def);
        const events = data.events.map(({ autoFired, delayCount, delayMonth, ...ev }) => ev);
        const motions = data.motions.map(({ autoFired, delayCount, delayMonth, ...motion }) => motion);

        localStorage.setItem(STORAGE_KEY, JSON.stringify(effects));
        localStorage.setItem(EVENT_STORAGE_KEY, JSON.stringify(events));
        localStorage.setItem(MOTION_STORAGE_KEY, JSON.stringify(motions));
        localStorage.setItem(EDICT_STORAGE_KEY, JSON.stringify(data.edicts));
        localStorage.setItem(DIPLOMACY_STORAGE_KEY, JSON.stringify(diplomacy));

        toast('导入完成，正在重新载入…');
        setTimeout(() => location.reload(), 600);
      } catch (error) {
        toast(`导入失败：${error.message}`);
      }
    };
    reader.onerror = () => toast('读取文件失败');
    reader.readAsText(file);
  }

  function switchWorkbenchTab(name) {
    $$('.wb__tab[data-tab]').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.tab === name));
    $$('.wb__panel').forEach((panel) => {
      panel.hidden = panel.dataset.panel !== name;
    });
  }

  function initWorkbench() {
    const panel = $('#workbench');
    const toggle = $('#wb-toggle');
    if (!panel || !toggle) return;

    const setOpen = (open) => {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) { renderWorkbenchLists(); renderEventList(); }
    };

    toggle.addEventListener('click', () => setOpen(panel.hidden));
    $('#wb-close').addEventListener('click', () => setOpen(false));

    $('#content-export').addEventListener('click', exportContent);
    $('#content-import').addEventListener('click', () => $('#content-file').click());
    $('#content-file').addEventListener('change', (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) importContent(file);
    });

    $$('.wb__tab[data-tab]').forEach((tab) => {
      tab.addEventListener('click', () => switchWorkbenchTab(tab.dataset.tab));
    });

    renderConditionPicker('#eff-trigger', '#eff-trigger-args', EFFECT_TRIGGER_TYPES, { type: 'now' });
    renderConditionPicker('#eff-end', '#eff-end-args', EFFECT_END_TYPES, { type: 'none' });

    $('#eff-trigger').addEventListener('change', () => {
      $('#eff-trigger-args').innerHTML = conditionArgsHtml({ type: $('#eff-trigger').value });
    });
    $('#eff-end').addEventListener('change', () => {
      $('#eff-end-args').innerHTML = conditionArgsHtml({ type: $('#eff-end').value });
    });

    $('#eff-mod-list').innerHTML = modRowMarkup(5);
    $$('#eff-mod-list .mod-target').forEach((select) => { select.value = 'empire:treasury'; });

    $('#eff-add-mod').addEventListener('click', () => {
      $('#eff-mod-list').insertAdjacentHTML('beforeend', modRowMarkup(1));
    });
    $('#eff-mod-list').addEventListener('click', (event) => {
      const del = event.target.closest('.mod-del');
      if (!del) return;
      if ($$('.wb__mod').length <= 1) { toast('至少保留一条修正'); return; }
      del.closest('.wb__mod').remove();
    });

    $('#eff-save').addEventListener('click', () => saveDefinition(false));
    $('#eff-save-apply').addEventListener('click', () => saveDefinition(true));
    $('#eff-reset').addEventListener('click', resetWorkbenchForm);

    $('#def-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit]');
      if (edit) {
        const def = game.definitions.find((item) => item.uid === edit.dataset.edit);
        if (def) editDefinition(def);
        return;
      }
      const apply = event.target.closest('[data-apply]');
      if (apply) {
        const def = game.definitions.find((item) => item.uid === apply.dataset.apply);
        if (def) activate(def);
        return;
      }
      const del = event.target.closest('[data-del]');
      if (del) {
        game.definitions = game.definitions.filter((item) => item.uid !== del.dataset.del);
        saveDefinitions();
        renderWorkbenchLists();
      }
    });

    $('#active-list').addEventListener('click', (event) => {
      const revoke = event.target.closest('[data-revoke]');
      if (revoke) revokeActive(revoke.dataset.revoke);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.hidden) setOpen(false);
    });

    // 条件里选“事件选项”时，切换事件要刷新选项下拉
    document.addEventListener('change', (event) => {
      const select = event.target.closest?.('[data-k="code"]');
      if (!select) return;
      const box = select.closest('.cond-args, .wb__args');
      if (!box) return;
      const optionSelect = box.querySelector('[data-k="option"]');
      if (!optionSelect) return;
      optionSelect.innerHTML = eventOptionOptions(select.value, 0);
    });

    renderWorkbenchLists();
  }

  /* ───────────── 事件系统 ───────────── */

  let currentEvent = null;
  let editingEventUid = null;
  let selectedEventOptions = new Set();

  function conditionRowMarkup(cond = {}) {
    const type = cond.type ?? 'date';
    return `
      <div class="cond-row">
        <select class="wb__select cond-type">
          ${CONDITION_TYPES.map(([value, label]) =>
            `<option value="${value}" ${value === type ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <div class="cond-args">${conditionArgsHtml({ ...cond, type })}</div>
        <button class="wb__del cond-del" type="button" aria-label="删除条件">×</button>
      </div>`;
  }

  function readConditionList(container) {
    return $$('.cond-row', container).map((row) =>
      readConditionArgs(row.querySelector('.cond-args'), row.querySelector('.cond-type').value));
  }

  function eventEffectRowMarkup(eff = {}) {
    const endType = eff.end?.type ?? 'none';
    return `
      <div class="ev-eff">
        <div class="ev-eff__head">
          <span class="ev-eff__code">#</span>
          <input class="wb__input ev-eff-name" type="text" maxlength="24" placeholder="效果名（可留空）" value="${eff.name ?? ''}">
          <button class="wb__del ev-eff-del" type="button" aria-label="删除效果">×</button>
        </div>
        <div class="ev-eff__row">
          <label class="ev-eff__months">
            <input class="wb__input ev-eff-months" type="number" step="1" value="${eff.months ?? 0}"><span>月</span>
          </label>
          <select class="wb__select ev-eff-target">${targetOptions()}</select>
          <input class="wb__input ev-eff-value" type="number" step="1" value="${eff.value ?? 5}">
        </div>
        <div class="ev-eff__cancel">
          <span>取消条件</span>
          <select class="wb__select ev-eff-end-type">
            ${EVENT_EFFECT_END_TYPES.map(([value, label]) =>
              `<option value="${value}" ${value === endType ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          <div class="cond-args ev-eff-end-args">${conditionArgsHtml({ ...eff.end, type: endType })}</div>
        </div>
      </div>`;
  }

  function eventOptionCard(opt = {}) {
    const effects = Array.isArray(opt.effects) ? opt.effects : [{}];
    const conditions = Array.isArray(opt.conditions) ? opt.conditions : [];
    const conditionMode = opt.conditionMode === 'any' ? 'any' : 'all';
    return `
      <div class="ev-opt">
        <div class="ev-opt__head">
          <span>选项</span>
          <button class="wb__mini ev-opt-del" type="button">删除选项</button>
        </div>
        <label class="wb__field"><span>文本</span>
          <input class="wb__input ev-opt-text" type="text" maxlength="40" placeholder="玩家看到的选项" value="${opt.text ?? ''}">
        </label>
        <div class="wb__row-head">
          <span>选项条件</span>
          <span class="ev-cond-mode">
            <select class="wb__select ev-cond-mode-select" aria-label="选项条件满足方式">
              <option value="all" ${conditionMode === 'all' ? 'selected' : ''}>全部满足</option>
              <option value="any" ${conditionMode === 'any' ? 'selected' : ''}>任一满足</option>
            </select>
          </span>
          <button class="wb__mini ev-cond-add" type="button">+ 添加条件</button>
        </div>
        <div class="cond-list ev-cond-list">${conditions.map(conditionRowMarkup).join('')}</div>
        <div class="wb__row-head"><span>可触发效果</span>
          <button class="wb__mini ev-eff-add" type="button">+ 添加效果</button>
        </div>
        <div class="ev-eff-list">${effects.map(eventEffectRowMarkup).join('')}</div>
      </div>`;
  }

  function applyEventEffect(eff) {
    applyMod(eff.target, eff.value);
    if (eff.months !== 0) {
      game.active.push({
        uid: `a${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
        def: {
          name: eff.name || eff.code,
          code: eff.code,
          mods: [{ target: eff.target, value: eff.value }],
          months: eff.months,
          end: eff.end ?? null,
          trigger: null,
        },
        remaining: eff.months < 0 ? Infinity : eff.months,
      });
    } else {
      recordRecent({
        code: eff.code,
        name: eff.name || eff.code,
        mods: [{ target: eff.target, value: eff.value }],
      });
    }

    notify('效果触发', eff.name || eff.code);
  }

  function refreshEventEditor() {
    const code = $('#ev-code').value.trim() || 'EVENT';
    let seq = 0;
    $$('#ev-options .ev-opt').forEach((opt, index) => {
      opt.querySelector('.ev-opt__head span').textContent = `选项 ${index + 1}`;
      opt.querySelectorAll('.ev-eff').forEach((row) => {
        seq += 1;
        row.querySelector('.ev-eff__code').textContent = `${code}#${seq}`;
      });
    });
  }

  function resetEventForm() {
    editingEventUid = null;
    $('#ev-save').textContent = '保存事件';
    $('#ev-code').value = '';
    $('#ev-name').value = '';
    $('#ev-text').value = '';
    $('#ev-delay').value = '0';
    $('#ev-selection').value = 'single';
    $('#ev-conditions').innerHTML = conditionRowMarkup({ type: 'date' });
    $('#ev-options').innerHTML = eventOptionCard();
    refreshEventEditor();
  }

  function readEvent() {
    const code = $('#ev-code').value.trim();
    const name = $('#ev-name').value.trim();
    const text = $('#ev-text').value.trim();

    if (!code) { toast('请填写事件代号'); return null; }
    if (game.events.some((ev) => ev.code === code && ev.uid !== editingEventUid)) {
      toast('事件代号已存在');
      return null;
    }
    if (!text) { toast('请填写事件文本'); return null; }

    const conditions = readConditionList($('#ev-conditions'));
    const options = [];

    $$('#ev-options .ev-opt').forEach((opt, index) => {
      const optionText = opt.querySelector('.ev-opt-text').value.trim() || `选项 ${index + 1}`;
      const effects = [];
      opt.querySelectorAll('.ev-eff').forEach((row) => {
        const endType = row.querySelector('.ev-eff-end-type').value;
        effects.push({
          uid: `x${Date.now()}${index}${effects.length}${Math.random().toString(16).slice(2, 5)}`,
          code: '',
          name: row.querySelector('.ev-eff-name').value.trim(),
          months: Math.floor(Number(row.querySelector('.ev-eff-months').value) || 0),
          target: row.querySelector('.ev-eff-target').value,
          value: Number(row.querySelector('.ev-eff-value').value) || 0,
          end: endType === 'none'
            ? null
            : readConditionArgs(row.querySelector('.ev-eff-end-args'), endType),
        });
      });
      options.push({
        uid: `o${Date.now()}${index}${Math.random().toString(16).slice(2, 5)}`,
        text: optionText,
        conditions: readConditionList(opt.querySelector('.ev-cond-list')),
        conditionMode: opt.querySelector('.ev-cond-mode-select')?.value === 'any' ? 'any' : 'all',
        effects,
      });
    });

    let seq = 0;
    options.forEach((opt) => opt.effects.forEach((eff) => {
      seq += 1;
      eff.code = `${code}#${seq}`;
      if (!eff.name) eff.name = eff.code;
    }));

    for (const opt of options) {
      for (const eff of opt.effects) {
        const owner = effectCodeOwner(eff.code, { ignoreEventUid: editingEventUid });
        if (owner) {
          toast(`效果代号「${eff.code}」已被${owner}占用`);
          return null;
        }
      }
    }

    if (!options.some((opt) => !opt.conditions.length)) {
      toast('事件至少需要一个无条件选项（否则可能卡住推进）');
      return null;
    }

    return {
      uid: editingEventUid ?? `v${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      code,
      name,
      conditions,
      delayMonths: Math.max(0, Math.floor(Number($('#ev-delay').value) || 0)),
      selection: $('#ev-selection').value === 'multi' ? 'multi' : 'single',
      text,
      options,
      autoFired: false,
      holdCount: 0,
      holdMonth: null,
    };
  }

  function saveEvent() {
    const def = readEvent();
    if (!def) return;

    const wasEditing = Boolean(editingEventUid);
    if (wasEditing) {
      const index = game.events.findIndex((item) => item.uid === editingEventUid);
      if (index >= 0) {
        game.pendingEvents = game.pendingEvents.filter((ev) => ev.uid !== editingEventUid);
        game.events[index] = def;
      }
    } else {
      game.events.push(def);
    }

    saveEvents();
    resetEventForm();
    renderEventList();
    toast(wasEditing ? `已更新事件「${def.code}」` : `已保存事件「${def.code}」`);
    settle();
  }

  function editEvent(def) {
    editingEventUid = def.uid;
    $('#ev-save').textContent = '更新事件';
    $('#ev-code').value = def.code;
    $('#ev-name').value = def.name ?? '';
    $('#ev-text').value = def.text ?? '';
    $('#ev-delay').value = def.delayMonths ?? 0;
    $('#ev-selection').value = def.selection === 'multi' ? 'multi' : 'single';

    const conditions = def.conditions?.length ? def.conditions : [{ type: 'date' }];
    $('#ev-conditions').innerHTML = conditions.map(conditionRowMarkup).join('');

    $('#ev-options').innerHTML = (def.options?.length ? def.options : [{}]).map(eventOptionCard).join('');
    $$('#ev-options .ev-opt').forEach((optEl, index) => {
      const opt = def.options?.[index];
      if (!opt) return;
      optEl.querySelectorAll('.ev-eff').forEach((row, effIndex) => {
        const eff = opt.effects?.[effIndex];
        if (eff) row.querySelector('.ev-eff-target').value = eff.target;
      });
    });

    refreshEventEditor();
    switchWorkbenchTab('event');
    toast(`已载入事件「${def.code}」，可直接修改后保存`);
  }

  function renderEventList() {
    if (!$('#ev-list')) return;

    const query = $('#ev-search')?.value ?? '';
    const filteredEvents = game.events.filter((ev) => matchQuery([
      ev.code,
      ev.name,
      ev.text,
      ...(ev.conditions ?? []).map(describeCondition),
      ev.delayMonths ? `延迟 ${ev.delayMonths} 月` : '',
      ...(ev.options ?? []).flatMap((opt) => [
        opt.text,
        ...(opt.conditions ?? []).map(describeCondition),
        ...(opt.effects ?? []).map((eff) => `${eff.name} ${eff.code}`),
      ]),
    ].join(' '), query));

    libraryCount('#ev-count', filteredEvents.length, game.events.length, query);
    $('#ev-list').innerHTML = filteredEvents.length
      ? filteredEvents.map((ev) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${ev.code} <b>${ev.name || '未命名'}</b></div>
            <div class="wb__item-meta">${ev.conditions?.length ? ev.conditions.map(describeCondition).join(' 且 ') : '无自动条件'}${ev.delayMonths ? ` · 延迟 ${ev.delayMonths} 月` : ''} · ${ev.options.length} 选项${ev.selection === 'multi' ? ' · 多选' : ''}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-evedit="${ev.uid}">编辑</button>
            <button class="wb__mini" type="button" data-fire="${ev.uid}">触发</button>
            <button class="wb__mini" type="button" data-evdel="${ev.uid}">删除</button>
          </div>
        </div>`).join('')
      : `<div class="wb__empty">${game.events.length ? '没有匹配的事件。' : '还没有事件。'}</div>`;
  }

  function updateEventConfirm() {
    const btn = $('#ev-modal-confirm');
    if (!btn) return;
    const count = selectedEventOptions.size;
    btn.disabled = count === 0;
    btn.textContent = count ? `确认选择（${count}）` : '请选择选项';
  }

  function toggleEventOption(index, btn) {
    if (selectedEventOptions.has(index)) selectedEventOptions.delete(index);
    else selectedEventOptions.add(index);

    const selected = selectedEventOptions.has(index);
    btn.classList.toggle('is-selected', selected);
    btn.setAttribute('aria-pressed', String(selected));
    updateEventConfirm();
  }

  function optionAvailable(option) {
    const conditions = option?.conditions ?? [];
    if (!conditions.length) return true;
    return option.conditionMode === 'any'
      ? conditions.some((cond) => checkCondition(cond, false))
      : conditions.every((cond) => checkCondition(cond, false));
  }

  function optionConditionText(option) {
    return option.conditionMode === 'any'
      ? `满足任一：${option.conditions.map(describeCondition).join(' 或 ')}`
      : `条件：${option.conditions.map(describeCondition).join(' 且 ')}`;
  }

  function openEventModal(def) {
    if (!def) return;
    currentEvent = def;
    selectedEventOptions = new Set();
    const multi = def.selection === 'multi';

    $('#ev-modal-code').textContent = def.code;
    $('#ev-modal-title').textContent = def.name || '事件';
    $('#ev-modal-text').textContent = def.text;
    $('#ev-modal-options').classList.toggle('is-multi', multi);
    $('#ev-modal-options').innerHTML = def.options.map((opt, index) => {
      const available = optionAvailable(opt);
      return `
        <button class="evm__option ${available ? '' : 'is-locked'}" type="button" data-index="${index}" aria-pressed="false" ${available ? '' : 'disabled'}>
          <b>${opt.text}</b>
          <span>${opt.effects.length
            ? opt.effects.map((eff) => `${eff.name} ${signed(eff.value)}（${durationLabel(eff.months)}）`).join(' · ')
            : '无效果'}</span>
          ${available ? '' : `<em class="evm__lock">${optionConditionText(opt)}</em>`}
        </button>`;
    }).join('');
    $('#ev-modal-foot').hidden = !multi;
    if (multi) updateEventConfirm();

    const modal = $('#event-modal');
    if (!modal.open) modal.showModal();
  }

  function resolveEvent(def, selected) {
    const list = (Array.isArray(selected) ? selected : [selected])
      .filter((option) => option && optionAvailable(option));
    if (!def || !list.length) return;

    list.forEach((option) => option.effects.forEach(applyEventEffect));
    game.pendingEvents = game.pendingEvents.filter((ev) => ev.uid !== def.uid);
    game.completedEvents[def.code] = (game.completedEvents[def.code] ?? 0) + 1;

    if (!game.eventChoices[def.code]) game.eventChoices[def.code] = [];
    list.forEach((option) => {
      const index = Array.isArray(def.options) ? def.options.indexOf(option) : -1;
      if (index >= 0) game.eventChoices[def.code].push(index);
    });

    const returningMissions = game.envoy.missions.filter((mission) => mission.eventUid === def.uid);
    returningMissions.forEach((mission) => freeEnvoyMission(mission, true));

    const modal = $('#event-modal');
    if (modal.open) modal.close();

    toast(`已处理「${def.code}」：${list.map((option) => option.text).join('、')}`);
    settle();
  }

  function initEvents() {
    if (!$('#ev-code')) return;

    resetEventForm();

    $('#ev-add-cond').addEventListener('click', () => {
      $('#ev-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });

    $('#ev-conditions').addEventListener('change', (event) => {
      const typeSelect = event.target.closest('.cond-type');
      if (!typeSelect) return;
      const row = typeSelect.closest('.cond-row');
      row.querySelector('.cond-args').innerHTML = conditionArgsHtml({ type: typeSelect.value });
    });

    $('#ev-conditions').addEventListener('click', (event) => {
      const del = event.target.closest('.cond-del');
      if (del) del.closest('.cond-row').remove();
    });

    $('#ev-add-option').addEventListener('click', () => {
      $('#ev-options').insertAdjacentHTML('beforeend', eventOptionCard());
      refreshEventEditor();
    });

    $('#ev-options').addEventListener('change', (event) => {
      const condType = event.target.closest('.cond-type');
      if (condType) {
        const row = condType.closest('.cond-row');
        row.querySelector('.cond-args').innerHTML = conditionArgsHtml({ type: condType.value });
        return;
      }

      const endType = event.target.closest('.ev-eff-end-type');
      if (endType) {
        const row = endType.closest('.ev-eff');
        row.querySelector('.ev-eff-end-args').innerHTML = conditionArgsHtml({ type: endType.value });
      }
    });

    $('#ev-options').addEventListener('click', (event) => {
      const opt = event.target.closest('.ev-opt');
      if (!opt) return;

      if (event.target.closest('.ev-cond-add')) {
        opt.querySelector('.ev-cond-list').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
        return;
      }

      if (event.target.closest('.cond-del')) {
        event.target.closest('.cond-row').remove();
        return;
      }

      if (event.target.closest('.ev-opt-del')) {
        if ($$('#ev-options .ev-opt').length <= 1) { toast('至少保留一个选项'); return; }
        opt.remove();
        refreshEventEditor();
        return;
      }

      if (event.target.closest('.ev-eff-add')) {
        opt.querySelector('.ev-eff-list').insertAdjacentHTML('beforeend', eventEffectRowMarkup());
        refreshEventEditor();
        return;
      }

      if (event.target.closest('.ev-eff-del')) {
        event.target.closest('.ev-eff').remove();
        refreshEventEditor();
      }
    });

    $('#ev-code').addEventListener('input', refreshEventEditor);
    $('#ev-save').addEventListener('click', saveEvent);
    $('#ev-reset').addEventListener('click', resetEventForm);

    $('#ev-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-evedit]');
      if (edit) {
        const def = game.events.find((item) => item.uid === edit.dataset.evedit);
        if (def) editEvent(def);
        return;
      }
      const fire = event.target.closest('[data-fire]');
      if (fire) {
        const def = game.events.find((item) => item.uid === fire.dataset.fire);
        if (def && queueEvent(def)) {
          toast(`事件「${def.code}」已加入待处理`);
          settle();
        }
        return;
      }
      const del = event.target.closest('[data-evdel]');
      if (del) {
        game.events = game.events.filter((item) => item.uid !== del.dataset.evdel);
        saveEvents();
        renderEventList();
      }
    });

    $('#ev-modal-close').addEventListener('click', () => $('#event-modal').close());
    $('#event-modal').addEventListener('close', () => {
      currentEvent = null;
      selectedEventOptions = new Set();
    });
    $('#ev-modal-options').addEventListener('click', (event) => {
      const btn = event.target.closest('.evm__option');
      if (!btn || !currentEvent) return;
      const index = Number(btn.dataset.index);
      const option = currentEvent.options[index];
      if (!optionAvailable(option)) {
        toast('选项条件未满足');
        return;
      }
      if (currentEvent.selection === 'multi') {
        toggleEventOption(index, btn);
        return;
      }
      resolveEvent(currentEvent, option);
    });

    $('#ev-modal-confirm').addEventListener('click', () => {
      if (!currentEvent) return;
      const chosen = [...selectedEventOptions]
        .sort((a, b) => a - b)
        .map((index) => currentEvent.options[index])
        .filter((option) => option && optionAvailable(option));
      if (!chosen.length) { toast('没有满足条件的选项'); return; }
      resolveEvent(currentEvent, chosen);
    });

    renderEventList();
  }

  /* ───────────── 动议系统 ───────────── */

  let currentMotion = null;
  let editingMotionUid = null;

  function motionRows(groupId) {
    const motions = game.pendingMotions.filter((motion) => motion.group === groupId);
    if (!motions.length) return '';

    return `
      <ul class="motions">
        ${motions.map((motion) => `
          <li>
            <button class="motion-item" type="button" data-motion="${motion.uid}">
              <span class="motion-item__kind" data-kind="${motion.kind}">${motion.kind}</span>
              <span class="motion-item__name">${motion.name || motion.code}</span>
              <span class="motion-item__time">${Number.isFinite(motion.remaining) ? `剩 ${motion.remaining} 月` : '不限期'}</span>
              <span class="motion-item__arrow">›</span>
            </button>
          </li>`).join('')}
      </ul>`;
  }

  function refreshOptionCodes(container, code) {
    let seq = 0;
    $$('.ev-opt', container).forEach((opt, index) => {
      opt.querySelector('.ev-opt__head span').textContent = `选项 ${index + 1}`;
      opt.querySelectorAll('.ev-eff').forEach((row) => {
        seq += 1;
        row.querySelector('.ev-eff__code').textContent = `${code}#${seq}`;
      });
    });
  }

  function readOptionCards(container, code) {
    const options = [];

    $$('.ev-opt', container).forEach((opt, index) => {
      const effects = [];
      opt.querySelectorAll('.ev-eff').forEach((row) => {
        const endType = row.querySelector('.ev-eff-end-type').value;
        effects.push({
          uid: `x${Date.now()}${index}${effects.length}${Math.random().toString(16).slice(2, 5)}`,
          code: '',
          name: row.querySelector('.ev-eff-name').value.trim(),
          months: Math.floor(Number(row.querySelector('.ev-eff-months').value) || 0),
          target: row.querySelector('.ev-eff-target').value,
          value: Number(row.querySelector('.ev-eff-value').value) || 0,
          end: endType === 'none'
            ? null
            : readConditionArgs(row.querySelector('.ev-eff-end-args'), endType),
        });
      });

      options.push({
        uid: `o${Date.now()}${index}${Math.random().toString(16).slice(2, 5)}`,
        text: opt.querySelector('.ev-opt-text').value.trim() || `选项 ${index + 1}`,
        conditions: readConditionList(opt.querySelector('.ev-cond-list')),
        conditionMode: opt.querySelector('.ev-cond-mode-select')?.value === 'any' ? 'any' : 'all',
        effects,
      });
    });

    let seq = 0;
    options.forEach((opt) => opt.effects.forEach((eff) => {
      seq += 1;
      eff.code = `${code}#${seq}`;
      if (!eff.name) eff.name = eff.code;
    }));

    return options;
  }

  function refreshEffectCodes(container, prefix) {
    $$('.ev-eff', container).forEach((row, index) => {
      row.querySelector('.ev-eff__code').textContent = `${prefix}${index + 1}`;
    });
  }

  function readEffectRows(container, prefix) {
    const effects = [];
    $$('.ev-eff', container).forEach((row, index) => {
      const endType = row.querySelector('.ev-eff-end-type').value;
      effects.push({
        uid: `x${Date.now()}${index}${Math.random().toString(16).slice(2, 5)}`,
        code: `${prefix}${index + 1}`,
        name: row.querySelector('.ev-eff-name').value.trim(),
        months: Math.floor(Number(row.querySelector('.ev-eff-months').value) || 0),
        target: row.querySelector('.ev-eff-target').value,
        value: Number(row.querySelector('.ev-eff-value').value) || 0,
        end: endType === 'none' ? null : readConditionArgs(row.querySelector('.ev-eff-end-args'), endType),
      });
    });
    effects.forEach((eff) => { if (!eff.name) eff.name = eff.code; });
    return effects;
  }

  function refreshMotionEditor() {
    const code = $('#mo-code').value.trim() || 'MOTION';
    refreshOptionCodes($('#mo-options'), code);
    refreshEffectCodes($('#mo-expiry-effects'), `${code}#exp`);
  }

  function resetMotionForm() {
    editingMotionUid = null;
    $('#mo-save').textContent = '保存动议';
    $('#mo-code').value = '';
    $('#mo-name').value = '';
    $('#mo-group').value = MOTION_GROUPS[0][0];
    $('#mo-kind').value = MOTION_KINDS[0];
    $('#mo-delay').value = '0';
    $('#mo-countdown').value = '3';
    $('#mo-text').value = '';
    $('#mo-conditions').innerHTML = conditionRowMarkup({ type: 'date' });
    $('#mo-options').innerHTML = eventOptionCard();
    $('#mo-expiry-effects').innerHTML = eventEffectRowMarkup();
    refreshMotionEditor();
  }

  function readMotion() {
    const code = $('#mo-code').value.trim();
    const text = $('#mo-text').value.trim();

    if (!code) { toast('请填写动议代号'); return null; }
    if (game.motions.some((motion) => motion.code === code && motion.uid !== editingMotionUid)) {
      toast('动议代号已存在');
      return null;
    }
    if (!text) { toast('请填写动议文本'); return null; }

    const options = readOptionCards($('#mo-options'), code);
    const expiryEffects = readEffectRows($('#mo-expiry-effects'), `${code}#exp`);
    const countdown = Math.max(0, Math.floor(Number($('#mo-countdown').value) || 0));
    if (!options.some((opt) => !opt.conditions.length) && countdown === 0) {
      toast('所有选项都有条件时，解决倒计时不能为 0（否则动议无法解决）');
      return null;
    }
    for (const eff of [...options.flatMap((opt) => opt.effects), ...expiryEffects]) {
      const owner = effectCodeOwner(eff.code, { ignoreMotionUid: editingMotionUid });
      if (owner) {
        toast(`效果代号「${eff.code}」已被${owner}占用`);
        return null;
      }
    }

    return {
      uid: editingMotionUid ?? `m${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      code,
      name: $('#mo-name').value.trim(),
      group: $('#mo-group').value,
      kind: $('#mo-kind').value,
      conditions: readConditionList($('#mo-conditions')),
      delayMonths: Math.max(0, Math.floor(Number($('#mo-delay').value) || 0)),
      countdown,
      text,
      options,
      expiryEffects,
      autoFired: false,
      delayCount: 0,
      delayMonth: null,
    };
  }

  function saveMotion() {
    const def = readMotion();
    if (!def) return;

    const wasEditing = Boolean(editingMotionUid);
    if (wasEditing) {
      const index = game.motions.findIndex((item) => item.uid === editingMotionUid);
      if (index >= 0) {
        game.pendingMotions = game.pendingMotions.filter((motion) => motion.uid !== editingMotionUid);
        game.motions[index] = def;
      }
    } else {
      game.motions.push(def);
    }

    saveMotions();
    resetMotionForm();
    renderMotionList();
    toast(wasEditing ? `已更新动议「${def.code}」` : `已保存动议「${def.code}」`);
    settle();
  }

  function editMotion(def) {
    editingMotionUid = def.uid;
    $('#mo-save').textContent = '更新动议';
    $('#mo-code').value = def.code;
    $('#mo-name').value = def.name ?? '';
    $('#mo-group').value = def.group ?? MOTION_GROUPS[0][0];
    $('#mo-kind').value = def.kind ?? MOTION_KINDS[0];
    $('#mo-delay').value = def.delayMonths ?? 0;
    $('#mo-countdown').value = def.countdown ?? 3;
    $('#mo-text').value = def.text ?? '';

    const conditions = def.conditions?.length ? def.conditions : [{ type: 'date' }];
    $('#mo-conditions').innerHTML = conditions.map(conditionRowMarkup).join('');

    $('#mo-options').innerHTML = (def.options?.length ? def.options : [{}]).map(eventOptionCard).join('');
    $$('#mo-options .ev-opt').forEach((optEl, index) => {
      const opt = def.options?.[index];
      if (!opt) return;
      optEl.querySelectorAll('.ev-eff').forEach((row, effIndex) => {
        const eff = opt.effects?.[effIndex];
        if (eff) row.querySelector('.ev-eff-target').value = eff.target;
      });
    });

    $('#mo-expiry-effects').innerHTML = (def.expiryEffects?.length ? def.expiryEffects : []).map(eventEffectRowMarkup).join('');
    $$('#mo-expiry-effects .ev-eff').forEach((row, index) => {
      const eff = def.expiryEffects?.[index];
      if (eff) row.querySelector('.ev-eff-target').value = eff.target;
    });

    refreshMotionEditor();
    switchWorkbenchTab('motion');
    toast(`已载入动议「${def.code}」，可直接修改后保存`);
  }

  function renderMotionList() {
    if (!$('#mo-list')) return;

    const query = $('#mo-search')?.value ?? '';
    const filteredMotions = game.motions.filter((motion) => matchQuery([
      motion.code,
      motion.name,
      motion.text,
      motionGroupLabel(motion.group),
      motion.kind,
      ...(motion.conditions ?? []).map(describeCondition),
      ...(motion.options ?? []).flatMap((opt) => [
        opt.text,
        ...(opt.conditions ?? []).map(describeCondition),
        ...(opt.effects ?? []).map((eff) => `${eff.name} ${eff.code}`),
      ]),
      ...(motion.expiryEffects ?? []).map((eff) => `${eff.name} ${eff.code}`),
    ].join(' '), query));

    libraryCount('#mo-count', filteredMotions.length, game.motions.length, query);
    $('#mo-list').innerHTML = filteredMotions.length
      ? filteredMotions.map((motion) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${motion.code} <b>${motion.name || '未命名'}</b></div>
            <div class="wb__item-meta">${motionGroupLabel(motion.group)} · ${motion.kind}${motion.delayMonths ? ` · 延迟 ${motion.delayMonths} 月` : ''} · 倒计时 ${motion.countdown || '∞'} · ${motion.options.length} 选项${motion.expiryEffects?.length ? ` · 过期效果 ${motion.expiryEffects.length} 条` : ''}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-moedit="${motion.uid}">编辑</button>
            <button class="wb__mini" type="button" data-mofire="${motion.uid}">触发</button>
            <button class="wb__mini" type="button" data-mo-del="${motion.uid}">删除</button>
          </div>
        </div>`).join('')
      : `<div class="wb__empty">${game.motions.length ? '没有匹配的动议。' : '还没有动议。'}</div>`;
  }

  function triggerMotion(def) {
    if (spawnMotion(def)) {
      toast(`动议「${def.code}」已出现`);
      settle();
      return true;
    }
    toast('该动议已在待处理中');
    return false;
  }

  function openMotionModal(uid) {
    const motion = game.pendingMotions.find((item) => item.uid === uid);
    if (!motion) return;

    currentMotion = motion;
    $('#mo-modal-code').textContent = motion.code;
    $('#mo-modal-title').textContent = motion.name || '动议';
    $('#mo-modal-meta').textContent = `${motionGroupLabel(motion.group)} · ${motion.kind} · ${Number.isFinite(motion.remaining) ? `剩余 ${motion.remaining} 月` : '不限期'}`;
    $('#mo-modal-text').textContent = motion.text;

    const expiry = motion.expiryEffects ?? [];
    $('#mo-modal-expiry').textContent = expiry.length
      ? `过期效果：${expiry.map((eff) => `${eff.name}（${targetLabel(eff.target)} ${signed(eff.value)}，${durationLabel(eff.months)}）`).join(' · ')}`
      : '';

    $('#mo-modal-options').innerHTML = motion.options.map((opt, index) => {
      const available = optionAvailable(opt);
      return `
        <button class="evm__option ${available ? '' : 'is-locked'}" type="button" data-index="${index}" ${available ? '' : 'disabled'}>
          <b>${opt.text}</b>
          <span>${opt.effects.length
            ? opt.effects.map((eff) => `${eff.name} ${signed(eff.value)}（${durationLabel(eff.months)}）`).join(' · ')
            : '无效果'}</span>
          ${available ? '' : `<em class="evm__lock">${optionConditionText(opt)}</em>`}
        </button>`;
    }).join('');

    const modal = $('#motion-modal');
    if (!modal.open) modal.showModal();
  }

  function resolveMotion(motion, option) {
    if (!motion || !option) return;
    if (!optionAvailable(option)) { toast('选项条件未满足'); return; }
    option.effects.forEach(applyEventEffect);
    game.pendingMotions = game.pendingMotions.filter((item) => item.uid !== motion.uid);
    game.resolvedMotions[motion.code] = (game.resolvedMotions[motion.code] ?? 0) + 1;

    const modal = $('#motion-modal');
    if (modal.open) modal.close();

    notify('动议解决', motion.name || motion.code);
    settle();
  }

  function initMotions() {
    if (!$('#mo-code')) return;

    fillSelect($('#mo-group'), MOTION_GROUPS);
    fillSelect($('#mo-kind'), MOTION_KINDS.map((kind) => [kind, kind]));
    resetMotionForm();

    $('#mo-add-cond').addEventListener('click', () => {
      $('#mo-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });

    $('#mo-conditions').addEventListener('change', (event) => {
      const typeSelect = event.target.closest('.cond-type');
      if (!typeSelect) return;
      const row = typeSelect.closest('.cond-row');
      row.querySelector('.cond-args').innerHTML = conditionArgsHtml({ type: typeSelect.value });
    });

    $('#mo-conditions').addEventListener('click', (event) => {
      const del = event.target.closest('.cond-del');
      if (del) del.closest('.cond-row').remove();
    });

    $('#mo-add-option').addEventListener('click', () => {
      $('#mo-options').insertAdjacentHTML('beforeend', eventOptionCard());
      refreshMotionEditor();
    });

    $('#mo-options').addEventListener('change', (event) => {
      const condType = event.target.closest('.cond-type');
      if (condType) {
        const row = condType.closest('.cond-row');
        row.querySelector('.cond-args').innerHTML = conditionArgsHtml({ type: condType.value });
        return;
      }

      const endType = event.target.closest('.ev-eff-end-type');
      if (endType) {
        endType.closest('.ev-eff').querySelector('.ev-eff-end-args').innerHTML = conditionArgsHtml({ type: endType.value });
      }
    });

    $('#mo-options').addEventListener('click', (event) => {
      const opt = event.target.closest('.ev-opt');
      if (!opt) return;

      if (event.target.closest('.ev-cond-add')) {
        opt.querySelector('.ev-cond-list').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
        return;
      }

      if (event.target.closest('.cond-del')) {
        event.target.closest('.cond-row').remove();
        return;
      }

      if (event.target.closest('.ev-opt-del')) {
        if ($$('#mo-options .ev-opt').length <= 1) { toast('至少保留一个选项'); return; }
        opt.remove();
        refreshMotionEditor();
        return;
      }

      if (event.target.closest('.ev-eff-add')) {
        opt.querySelector('.ev-eff-list').insertAdjacentHTML('beforeend', eventEffectRowMarkup());
        refreshMotionEditor();
        return;
      }

      if (event.target.closest('.ev-eff-del')) {
        event.target.closest('.ev-eff').remove();
        refreshMotionEditor();
      }
    });

    $('#mo-add-expiry').addEventListener('click', () => {
      $('#mo-expiry-effects').insertAdjacentHTML('beforeend', eventEffectRowMarkup());
      refreshMotionEditor();
    });

    $('#mo-expiry-effects').addEventListener('change', (event) => {
      const endType = event.target.closest('.ev-eff-end-type');
      if (endType) {
        endType.closest('.ev-eff').querySelector('.ev-eff-end-args').innerHTML = conditionArgsHtml({ type: endType.value });
      }
    });

    $('#mo-expiry-effects').addEventListener('click', (event) => {
      const del = event.target.closest('.ev-eff-del');
      if (!del) return;
      del.closest('.ev-eff').remove();
      refreshMotionEditor();
    });

    $('#mo-code').addEventListener('input', refreshMotionEditor);
    $('#mo-save').addEventListener('click', saveMotion);
    $('#mo-reset').addEventListener('click', resetMotionForm);

    $('#mo-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-moedit]');
      if (edit) {
        const def = game.motions.find((item) => item.uid === edit.dataset.moedit);
        if (def) editMotion(def);
        return;
      }
      const fire = event.target.closest('[data-mofire]');
      if (fire) {
        const def = game.motions.find((item) => item.uid === fire.dataset.mofire);
        if (def) triggerMotion(def);
        return;
      }
      const del = event.target.closest('[data-mo-del]');
      if (del) {
        game.motions = game.motions.filter((item) => item.uid !== del.dataset.moDel);
        game.pendingMotions = game.pendingMotions.filter((item) => item.uid !== del.dataset.moDel);
        saveMotions();
        renderMotionList();
      }
    });

    $('#mo-modal-close').addEventListener('click', () => $('#motion-modal').close());
    $('#motion-modal').addEventListener('close', () => { currentMotion = null; });
    $('#mo-modal-options').addEventListener('click', (event) => {
      const btn = event.target.closest('.evm__option');
      if (!btn || !currentMotion) return;
      resolveMotion(currentMotion, currentMotion.options[Number(btn.dataset.index)]);
    });

    renderMotionList();
  }

  /* ───────────── 诏令系统 ───────────── */

  let editingEdictUid = null;

  function edictVisible(def) {
    return !def.visible.length || def.visible.every((cond) => checkCondition(cond, false));
  }

  function edictExecutable(def) {
    if (game.issuedEdicts[def.code]) return false;
    return !def.exec.length || def.exec.every((cond) => checkCondition(cond, false));
  }

  function openEdicts() {
    if ($('#envoy')?.classList.contains('is-open')) closeEnvoy();
    const panel = $('#edicts');
    if (!panel) return;
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    panel.inert = false;
    renderEdictPage();
  }

  function closeEdicts() {
    const panel = $('#edicts');
    if (!panel) return;
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    panel.inert = true;
  }

  function toggleEdicts() {
    const panel = $('#edicts');
    if (panel.classList.contains('is-open')) closeEdicts();
    else openEdicts();
  }

  function renderEdictPage() {
    const host = $('#edicts-list');
    if (!host) return;

    const visible = game.edicts.filter(edictVisible);
    if (!visible.length) {
      host.innerHTML = '<div class="edicts__empty">当前没有满足显示条件的诏令。</div>';
      return;
    }

    host.innerHTML = visible.map((edict) => {
      const issued = Boolean(game.issuedEdicts[edict.code]);
      const met = edict.exec.map((cond) => checkCondition(cond, false));
      const canExec = !issued && met.every(Boolean);

      const condRows = edict.exec.length
        ? edict.exec.map((cond, index) => `
            <li class="edict__cond ${met[index] ? 'is-met' : 'is-unmet'}">${describeCondition(cond)}</li>`).join('')
        : '<li class="edict__cond is-met">无额外条件</li>';

      return `
        <article class="edict ${issued ? 'is-issued' : ''}">
          <header class="edict__head">
            <span class="edict__tag">${edict.tag || '诏令'}</span>
            <h3 class="edict__name">${edict.name || edict.code}</h3>
            <span class="edict__code">${edict.code}</span>
          </header>
          <p class="edict__text">${edict.text}</p>
          <div class="edict__req">
            <span class="edict__req-title">颁布条件</span>
            <ul class="edict__conds">${condRows}</ul>
          </div>
          <footer class="edict__foot">
            <span class="edict__event">${edict.eventCode ? `触发事件 ${edict.eventCode}` : '未配置事件'}</span>
            <button class="edict__btn" type="button" data-edict="${edict.uid}" ${canExec ? '' : 'disabled'}>
              ${issued ? '已颁布' : canExec ? '颁布' : '条件未满足'}
            </button>
          </footer>
        </article>`;
    }).join('');
  }

  function executeEdict(uid) {
    const edict = game.edicts.find((item) => item.uid === uid);
    if (!edict || game.issuedEdicts[edict.code]) return;
    if (!edict.exec.every((cond) => checkCondition(cond, false))) {
      toast('颁布条件未满足');
      return;
    }

    game.issuedEdicts[edict.code] = (game.issuedEdicts[edict.code] ?? 0) + 1;
    notify('诏令颁布', edict.name || edict.code);

    const event = game.events.find((item) => item.code === edict.eventCode);
    if (event) {
      event.autoFired = true;
      queueEvent(event);
    }

    settle();

    if (event) openEventModal(event);
    renderEdictPage();
    toast(`已颁布「${edict.name || edict.code}」`);
  }

  function refreshEdictEventSelect(selected = '') {
    const select = $('#ed-event');
    if (!select) return;
    select.innerHTML = '<option value="">（无）</option>' + game.events.map((ev) =>
      `<option value="${ev.code}" ${ev.code === selected ? 'selected' : ''}>${ev.code}${ev.name ? ` · ${ev.name}` : ''}</option>`).join('');
    select.value = selected;
  }

  function bindEdictConditionList(container) {
    container.addEventListener('change', (event) => {
      const typeSelect = event.target.closest('.cond-type');
      if (!typeSelect) return;
      const row = typeSelect.closest('.cond-row');
      row.querySelector('.cond-args').innerHTML = conditionArgsHtml({ type: typeSelect.value });
    });

    container.addEventListener('click', (event) => {
      const del = event.target.closest('.cond-del');
      if (del) del.closest('.cond-row').remove();
    });
  }

  function resetEdictForm() {
    editingEdictUid = null;
    $('#ed-save').textContent = '保存诏令';
    $('#ed-code').value = '';
    $('#ed-name').value = '';
    $('#ed-tag').value = '';
    $('#ed-text').value = '';
    $('#ed-visible-conditions').innerHTML = '';
    $('#ed-exec-conditions').innerHTML = '';
    refreshEdictEventSelect('');
  }

  function readEdict() {
    const code = $('#ed-code').value.trim();
    const text = $('#ed-text').value.trim();

    if (!code) { toast('请填写诏令代号'); return null; }
    if (game.edicts.some((edict) => edict.code === code && edict.uid !== editingEdictUid)) {
      toast('诏令代号已存在');
      return null;
    }
    if (!text) { toast('请填写诏令文本'); return null; }

    return {
      uid: editingEdictUid ?? `e${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      code,
      name: $('#ed-name').value.trim(),
      tag: $('#ed-tag').value.trim() || '内政',
      text,
      visible: readConditionList($('#ed-visible-conditions')),
      exec: readConditionList($('#ed-exec-conditions')),
      eventCode: $('#ed-event').value || '',
    };
  }

  function saveEdict() {
    const def = readEdict();
    if (!def) return;

    const wasEditing = Boolean(editingEdictUid);
    if (wasEditing) {
      const index = game.edicts.findIndex((item) => item.uid === editingEdictUid);
      if (index >= 0) game.edicts[index] = def;
    } else {
      game.edicts.push(def);
    }

    saveEdicts();
    resetEdictForm();
    renderEdictList();
    if ($('#edicts').classList.contains('is-open')) renderEdictPage();
    toast(wasEditing ? `已更新诏令「${def.code}」` : `已保存诏令「${def.code}」`);
  }

  function editEdict(def) {
    editingEdictUid = def.uid;
    $('#ed-save').textContent = '更新诏令';
    $('#ed-code').value = def.code;
    $('#ed-name').value = def.name ?? '';
    $('#ed-tag').value = def.tag ?? '';
    $('#ed-text').value = def.text ?? '';
    $('#ed-visible-conditions').innerHTML = def.visible.map(conditionRowMarkup).join('');
    $('#ed-exec-conditions').innerHTML = def.exec.map(conditionRowMarkup).join('');
    refreshEdictEventSelect(def.eventCode ?? '');
    switchWorkbenchTab('edict');
    toast(`已载入诏令「${def.code}」，可直接修改后保存`);
  }

  function renderEdictList() {
    if (!$('#ed-list')) return;

    const query = $('#ed-search')?.value ?? '';
    const filteredEdicts = game.edicts.filter((edict) => matchQuery([
      edict.code,
      edict.name,
      edict.tag,
      edict.text,
      edict.eventCode,
      ...(edict.visible ?? []).map(describeCondition),
      ...(edict.exec ?? []).map(describeCondition),
    ].join(' '), query));

    libraryCount('#ed-count', filteredEdicts.length, game.edicts.length, query);
    $('#ed-list').innerHTML = filteredEdicts.length
      ? filteredEdicts.map((edict) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${edict.code} <b>${edict.name || '未命名'}</b></div>
            <div class="wb__item-meta">${edict.tag || '诏令'} · 显示 ${edict.visible.length} 条 · 颁布 ${edict.exec.length} 条${edict.eventCode ? ` · 事件 ${edict.eventCode}` : ''}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-edit-edict="${edict.uid}">编辑</button>
            <button class="wb__mini" type="button" data-del-edict="${edict.uid}">删除</button>
          </div>
        </div>`).join('')
      : `<div class="wb__empty">${game.edicts.length ? '没有匹配的诏令。' : '还没有诏令。'}</div>`;
  }

  function initEdicts() {
    if (!$('#ed-code')) return;

    refreshEdictEventSelect('');
    resetEdictForm();

    $('#ed-add-visible').addEventListener('click', () => {
      $('#ed-visible-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });
    $('#ed-add-exec').addEventListener('click', () => {
      $('#ed-exec-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });

    bindEdictConditionList($('#ed-visible-conditions'));
    bindEdictConditionList($('#ed-exec-conditions'));

    $('#ed-save').addEventListener('click', saveEdict);
    $('#ed-reset').addEventListener('click', resetEdictForm);

    $('.wb__tab[data-tab="edict"]').addEventListener('click', () => {
      refreshEdictEventSelect($('#ed-event').value);
    });

    $('#ed-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit-edict]');
      if (edit) {
        const def = game.edicts.find((item) => item.uid === edit.dataset.editEdict);
        if (def) editEdict(def);
        return;
      }
      const del = event.target.closest('[data-del-edict]');
      if (del) {
        const uid = del.dataset.delEdict;
        game.edicts = game.edicts.filter((item) => item.uid !== uid);
        saveEdicts();
        renderEdictList();
        if ($('#edicts').classList.contains('is-open')) renderEdictPage();
      }
    });

    $('.action[data-action="decree"]').addEventListener('click', toggleEdicts);
    $('#edicts-close').addEventListener('click', closeEdicts);
    $('#edicts-list').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-edict]');
      if (btn) executeEdict(btn.dataset.edict);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if ($('#edicts').classList.contains('is-open')) closeEdicts();
    });

    renderEdictList();
  }

  /* ───────────── 遣使列国 ───────────── */

  let editingDiplomacyUid = null;

  function openEnvoy() {
    if ($('#edicts')?.classList.contains('is-open')) closeEdicts();

    const panel = $('#envoy');
    if (!panel) return;
    panel.classList.add('is-open');
    panel.setAttribute('aria-hidden', 'false');
    panel.inert = false;
    renderEnvoyPage();
  }

  function closeEnvoy() {
    const panel = $('#envoy');
    if (!panel) return;
    panel.classList.remove('is-open');
    panel.setAttribute('aria-hidden', 'true');
    panel.inert = true;
  }

  function toggleEnvoy() {
    const panel = $('#envoy');
    if (panel.classList.contains('is-open')) closeEnvoy();
    else openEnvoy();
  }

  function renderEnvoyPage() {
    const host = $('#envoy-list');
    if (!host) return;

    const token = $('#envoy-token');
    const state = $('#envoy-token-state');
    const total = game.envoy.total;
    const missions = game.envoy.missions;
    const available = Math.max(0, total - missions.length);

    token.classList.toggle('is-partial', available > 0 && available < total);
    token.classList.toggle('is-busy', available === 0);
    token.title = `特派使团：可用 ${available} / 总数 ${total}`;
    state.textContent = `${available}/${total}`;

    const visible = game.diplomacy.filter((mission) =>
      !mission.visible.length || mission.visible.every((cond) => checkCondition(cond, false)));

    if (!visible.length) {
      host.innerHTML = '<div class="edicts__empty">当前没有可派遣的外交任务。</div>';
      return;
    }

    host.innerHTML = visible.map((mission) => {
      const active = missions.find((item) => item.missionUid === mission.uid);
      const met = mission.exec.map((cond) => checkCondition(cond, false));
      const canLaunch = !active && available > 0 && met.every(Boolean);

      const condRows = mission.exec.length
        ? mission.exec.map((cond, index) => `
            <li class="edict__cond ${met[index] ? 'is-met' : 'is-unmet'}">${describeCondition(cond)}</li>`).join('')
        : '<li class="edict__cond is-met">无额外条件</li>';

      const label = active
        ? (active.fired ? '等待事件' : `出使中 · 剩 ${active.remaining} 月`)
        : available === 0 ? '使团不足' : canLaunch ? '派遣' : '条件未满足';

      return `
        <article class="edict ${active ? 'is-active' : ''}">
          <header class="edict__head">
            <span class="edict__tag">出使</span>
            <h3 class="edict__name">${mission.name || mission.code}</h3>
            <span class="edict__code">${mission.code}</span>
          </header>
          <p class="edict__text">${mission.text}</p>
          <div class="edict__req">
            <span class="edict__req-title">出使条件</span>
            <ul class="edict__conds">${condRows}</ul>
            <p class="envoy-card__meta">对象 <b>${mission.target || '未指定'}</b> · 耗时 <b>${mission.months} 月</b> · 触发事件 <b>${mission.eventCode}</b></p>
          </div>
          <footer class="edict__foot">
            <span class="edict__event">${active
              ? (active.fired ? '事件已触发，处理完使团归国' : '特派使团占用中')
              : '消耗特派使团 ×1'}</span>
            <button class="edict__btn" type="button" data-envoy="${mission.uid}" ${canLaunch ? '' : 'disabled'}>${label}</button>
          </footer>
        </article>`;
    }).join('');
  }

  function launchMission(uid) {
    const total = game.envoy.total;
    const missions = game.envoy.missions;
    if (missions.length >= total) {
      toast(`特派使团不足（${missions.length}/${total} 在外）`);
      return;
    }

    const mission = game.diplomacy.find((item) => item.uid === uid);
    if (!mission) return;
    if (missions.some((item) => item.missionUid === mission.uid)) {
      toast('该任务已在出使中');
      return;
    }
    if (!mission.exec.every((cond) => checkCondition(cond, false))) {
      toast('出使条件未满足');
      return;
    }
    if (!(mission.months >= 1)) { toast('耗时必须至少 1 个月'); return; }

    const event = game.events.find((item) => item.code === mission.eventCode);
    if (!event) { toast('未找到关联事件'); return; }

    event.autoFired = true;
    missions.push({
      missionUid: mission.uid,
      missionCode: mission.code,
      missionName: mission.name || mission.code,
      eventCode: mission.eventCode,
      eventUid: null,
      remaining: mission.months,
      fired: false,
    });

    notify('使团出发', mission.name || mission.code);
    renderEnvoyPage();
    toast(`已派遣「${mission.name || mission.code}」，耗时 ${mission.months} 月（可用使团 ${total - missions.length}/${total}）`);
  }

  function refreshDiplomacyEventSelect(selected = '') {
    const select = $('#dp-event');
    if (!select) return;
    select.innerHTML = '<option value="">（选择事件）</option>' + game.events.map((ev) =>
      `<option value="${ev.code}" ${ev.code === selected ? 'selected' : ''}>${ev.code}${ev.name ? ` · ${ev.name}` : ''}</option>`).join('');
    select.value = selected;
  }

  function resetDiplomacyForm() {
    editingDiplomacyUid = null;
    $('#dp-save').textContent = '保存外交';
    $('#dp-code').value = '';
    $('#dp-name').value = '';
    $('#dp-target').value = '';
    $('#dp-months').value = '3';
    $('#dp-text').value = '';
    $('#dp-visible-conditions').innerHTML = '';
    $('#dp-exec-conditions').innerHTML = '';
    refreshDiplomacyEventSelect('');
  }

  function readDiplomacy() {
    const code = $('#dp-code').value.trim();
    const text = $('#dp-text').value.trim();
    const months = Math.floor(Number($('#dp-months').value) || 0);
    const eventCode = $('#dp-event').value || '';

    if (!code) { toast('请填写外交代号'); return null; }
    if (game.diplomacy.some((item) => item.code === code && item.uid !== editingDiplomacyUid)) {
      toast('外交代号已存在');
      return null;
    }
    if (!text) { toast('请填写外交文本'); return null; }
    if (months < 1) { toast('耗时必须至少 1 个月'); return null; }
    if (!eventCode || !game.events.some((ev) => ev.code === eventCode)) {
      toast('请选择要触发的关联事件');
      return null;
    }

    return {
      uid: editingDiplomacyUid ?? `p${Date.now()}${Math.random().toString(16).slice(2, 6)}`,
      code,
      name: $('#dp-name').value.trim(),
      target: $('#dp-target').value.trim(),
      months,
      eventCode,
      text,
      visible: readConditionList($('#dp-visible-conditions')),
      exec: readConditionList($('#dp-exec-conditions')),
    };
  }

  function saveDiplomacy() {
    const def = readDiplomacy();
    if (!def) return;

    const wasEditing = Boolean(editingDiplomacyUid);
    if (wasEditing) {
      const index = game.diplomacy.findIndex((item) => item.uid === editingDiplomacyUid);
      if (index >= 0) game.diplomacy[index] = def;
    } else {
      game.diplomacy.push(def);
    }

    persistDiplomacy();
    resetDiplomacyForm();
    renderDiplomacyList();
    if ($('#envoy').classList.contains('is-open')) renderEnvoyPage();
    toast(wasEditing ? `已更新外交「${def.code}」` : `已保存外交「${def.code}」`);
  }

  function editDiplomacy(def) {
    editingDiplomacyUid = def.uid;
    $('#dp-save').textContent = '更新外交';
    $('#dp-code').value = def.code;
    $('#dp-name').value = def.name ?? '';
    $('#dp-target').value = def.target ?? '';
    $('#dp-months').value = def.months ?? 3;
    $('#dp-text').value = def.text ?? '';
    $('#dp-visible-conditions').innerHTML = def.visible.map(conditionRowMarkup).join('');
    $('#dp-exec-conditions').innerHTML = def.exec.map(conditionRowMarkup).join('');
    refreshDiplomacyEventSelect(def.eventCode ?? '');
    switchWorkbenchTab('diplomacy');
    toast(`已载入外交「${def.code}」，可直接修改后保存`);
  }

  function renderDiplomacyList() {
    if (!$('#dp-list')) return;

    const query = $('#dp-search')?.value ?? '';
    const filtered = game.diplomacy.filter((item) => matchQuery([
      item.code,
      item.name,
      item.target,
      item.text,
      item.eventCode,
      ...(item.visible ?? []).map(describeCondition),
      ...(item.exec ?? []).map(describeCondition),
    ].join(' '), query));

    libraryCount('#dp-count', filtered.length, game.diplomacy.length, query);

    $('#dp-list').innerHTML = filtered.length
      ? filtered.map((item) => `
        <div class="wb__item">
          <div>
            <div class="wb__item-name">${item.code} <b>${item.name || '未命名'}</b></div>
            <div class="wb__item-meta">${item.target || '对象未定'} · 耗时 ${item.months} 月 · 事件 ${item.eventCode}</div>
          </div>
          <div class="wb__item-actions">
            <button class="wb__mini" type="button" data-edit-dp="${item.uid}">编辑</button>
            <button class="wb__mini" type="button" data-del-dp="${item.uid}">删除</button>
          </div>
        </div>`).join('')
      : `<div class="wb__empty">${game.diplomacy.length ? '没有匹配的外交。' : '还没有外交任务。'}</div>`;
  }

  function initDiplomacy() {
    if (!$('#dp-code')) return;

    refreshDiplomacyEventSelect('');
    resetDiplomacyForm();

    $('#dp-add-visible').addEventListener('click', () => {
      $('#dp-visible-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });
    $('#dp-add-exec').addEventListener('click', () => {
      $('#dp-exec-conditions').insertAdjacentHTML('beforeend', conditionRowMarkup({ type: 'date' }));
    });

    bindEdictConditionList($('#dp-visible-conditions'));
    bindEdictConditionList($('#dp-exec-conditions'));

    $('#dp-save').addEventListener('click', saveDiplomacy);
    $('#dp-reset').addEventListener('click', resetDiplomacyForm);

    $('.wb__tab[data-tab="diplomacy"]').addEventListener('click', () => {
      refreshDiplomacyEventSelect($('#dp-event').value);
    });

    $('#dp-list').addEventListener('click', (event) => {
      const edit = event.target.closest('[data-edit-dp]');
      if (edit) {
        const def = game.diplomacy.find((item) => item.uid === edit.dataset.editDp);
        if (def) editDiplomacy(def);
        return;
      }
      const del = event.target.closest('[data-del-dp]');
      if (del) {
        const uid = del.dataset.delDp;
        game.diplomacy = game.diplomacy.filter((item) => item.uid !== uid);
        persistDiplomacy();
        renderDiplomacyList();
        if ($('#envoy').classList.contains('is-open')) renderEnvoyPage();
      }
    });

    $('.action[data-action="envoy"]').addEventListener('click', toggleEnvoy);
    $('#envoy-close').addEventListener('click', closeEnvoy);
    $('#envoy-list').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-envoy]');
      if (btn) launchMission(btn.dataset.envoy);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if ($('#envoy').classList.contains('is-open')) closeEnvoy();
    });

    bindLibrarySearch('#dp-search', renderDiplomacyList);
    renderDiplomacyList();
  }

  /* ───────────── 启动（舆图与顶栏在文件后半段） ───────────── */

  window.__game = game;
  window.__renderAll = renderAll;


  /* ───────────── 中间：舆图 ───────────── */

  function initMap() {
    const vp = $('#map-viewport');
    const canvas = $('#map-canvas');
    const full = $('#map-img');
    const preview = $('.map-img--preview');
    const zoomLabel = $('#map-zoom');
    const loading = $('#map-loading');
    const hint = $('#map-hint');

    const view = { x: 0, y: 0, scale: 1, fit: 1, w: 0, h: 0, ready: false, userZoomed: false };
    let frame = 0;
    let resizeTimer = 0;
    let hintHidden = false;

    const minScale = () => view.fit;
    const maxScale = () => Math.max(view.fit * 8, 1.2);

    function render() {
      canvas.style.transform =
        `translate3d(${view.x.toFixed(2)}px, ${view.y.toFixed(2)}px, 0) scale(${view.scale.toFixed(5)})`;
      zoomLabel.textContent = Math.round((view.scale / view.fit) * 100) + '%';
    }

    function requestRender() {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; render(); });
    }

    function clampView() {
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      const cw = view.w * view.scale;
      const ch = view.h * view.scale;
      view.x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, view.x));
      view.y = ch <= vh ? (vh - ch) / 2 : Math.min(0, Math.max(vh - ch, view.y));
    }

    function fitView() {
      if (!view.ready) return;
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      if (!vw || !vh) return;
      const scale = Math.min(vw / view.w, vh / view.h);
      view.fit = scale;
      view.scale = scale;
      view.x = (vw - view.w * scale) / 2;
      view.y = (vh - view.h * scale) / 2;
      view.userZoomed = false;
      render();
    }

    function zoomAt(cx, cy, factor) {
      const next = Math.min(maxScale(), Math.max(minScale(), view.scale * factor));
      if (Math.abs(next - view.scale) < 1e-6) return;
      const wx = (cx - view.x) / view.scale;
      const wy = (cy - view.y) / view.scale;
      view.scale = next;
      view.x = cx - wx * next;
      view.y = cy - wy * next;
      view.userZoomed = true;
      clampView();
      requestRender();
    }

    // 先以缩略图定位；高清图到位后换成原尺寸，保证放大后依然清晰
    function applyMapSize(img) {
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      if (!nw || !nh || !vw || !vh) return;

      if (!view.ready) {
        view.w = nw;
        view.h = nh;
        view.fit = Math.min(vw / nw, vh / nh);
        view.scale = view.fit;
        view.x = (vw - nw * view.scale) / 2;
        view.y = (vh - nh * view.scale) / 2;
        view.ready = true;
        canvas.style.width = nw + 'px';
        canvas.style.height = nh + 'px';
        canvas.classList.add('is-ready');
        loading.classList.add('is-done');
        render();
        return;
      }

      if (nw === view.w && nh === view.h) return;

      // 保持画面中心与视觉缩放不变
      const cx = vw / 2;
      const cy = vh / 2;
      const wx = (cx - view.x) / view.scale;
      const wy = (cy - view.y) / view.scale;
      const ratio = nw / view.w;

      view.w = nw;
      view.h = nh;
      view.fit = Math.min(vw / nw, vh / nh);
      view.scale = Math.min(Math.max(view.fit * 8, 1.2), Math.max(view.fit, view.scale * ratio));
      view.x = cx - wx * view.scale;
      view.y = cy - wy * view.scale;
      canvas.style.width = nw + 'px';
      canvas.style.height = nh + 'px';
      clampView();
      render();
    }

    function hideHint() {
      if (hintHidden) return;
      hintHidden = true;
      hint.classList.add('is-hidden');
    }

    // 先用低清图定位，高清图随后淡入
    if (preview.complete && preview.naturalWidth) applyMapSize(preview);
    else preview.addEventListener('load', () => applyMapSize(preview), { once: true });

    if (full.complete && full.naturalWidth) {
      full.classList.add('is-loaded');
      applyMapSize(full);
    }
    full.addEventListener('load', () => {
      full.classList.add('is-loaded');
      applyMapSize(full);
    });
    full.addEventListener('error', () => {
      loading.classList.add('is-done');
      toast('高清舆图载入失败，暂以缩略图显示');
    });

    /* 滚轮缩放 */
    vp.addEventListener('wheel', (event) => {
      event.preventDefault();
      hideHint();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? vp.clientHeight : 1;
      const rect = vp.getBoundingClientRect();
      zoomAt(
        event.clientX - rect.left,
        event.clientY - rect.top,
        Math.exp(-event.deltaY * unit * 0.0014)
      );
    }, { passive: false });

    /* 指针拖拽 / 双指缩放 */
    const pointers = new Map();
    let drag = null;
    let pinch = null;

    vp.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      try { vp.setPointerCapture(event.pointerId); } catch { /* 合成事件或不支持时忽略 */ }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      hideHint();

      if (pointers.size === 1) {
        drag = { px: event.clientX, py: event.clientY, x: view.x, y: view.y };
        vp.classList.add('is-dragging');
        pinch = null;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = {
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          mx: (a.x + b.x) / 2,
          my: (a.y + b.y) / 2,
          x: view.x,
          y: view.y,
          scale: view.scale,
        };
        drag = null;
      }
    });

    vp.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const rect = vp.getBoundingClientRect();
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const next = Math.min(maxScale(), Math.max(minScale(), pinch.scale * (dist / pinch.dist)));
        const wx = (pinch.mx - rect.left - pinch.x) / pinch.scale;
        const wy = (pinch.my - rect.top - pinch.y) / pinch.scale;
        view.scale = next;
        view.x = (mx - rect.left) - wx * next;
        view.y = (my - rect.top) - wy * next;
        view.userZoomed = true;
        clampView();
        requestRender();
        return;
      }

      if (drag) {
        view.x = drag.x + (event.clientX - drag.px);
        view.y = drag.y + (event.clientY - drag.py);
        clampView();
        requestRender();
      }
    });

    function endPointer(event) {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 1) {
        const [p] = [...pointers.values()];
        drag = { px: p.x, py: p.y, x: view.x, y: view.y };
      } else if (pointers.size === 0) {
        drag = null;
        vp.classList.remove('is-dragging');
      }
    }

    vp.addEventListener('pointerup', endPointer);
    vp.addEventListener('pointercancel', endPointer);

    /* 双击放大 / 复原 */
    vp.addEventListener('dblclick', (event) => {
      const rect = vp.getBoundingClientRect();
      if (view.scale >= view.fit * 7.5) fitView();
      else zoomAt(event.clientX - rect.left, event.clientY - rect.top, 1.9);
    });

    /* 工具条 */
    $$('[data-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hideHint();
        const rect = vp.getBoundingClientRect();
        const mode = btn.dataset.zoom;
        if (mode === 'in') zoomAt(rect.width / 2, rect.height / 2, 1.35);
        else if (mode === 'out') zoomAt(rect.width / 2, rect.height / 2, 1 / 1.35);
        else fitView();
      });
    });

    /* 键盘操作 */
    vp.addEventListener('keydown', (event) => {
      const panStep = 90;
      const rect = vp.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      let handled = true;

      switch (event.key) {
        case 'ArrowLeft': view.x += panStep; break;
        case 'ArrowRight': view.x -= panStep; break;
        case 'ArrowUp': view.y += panStep; break;
        case 'ArrowDown': view.y -= panStep; break;
        case '+': case '=': zoomAt(cx, cy, 1.3); break;
        case '-': case '_': zoomAt(cx, cy, 1 / 1.3); break;
        case '0': fitView(); break;
        default: handled = false;
      }

      if (handled) {
        event.preventDefault();
        hideHint();
        clampView();
        requestRender();
      }
    });

    /* 尺寸变化 */
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!view.ready) return;
        if (view.userZoomed) { clampView(); requestRender(); }
        else fitView();
      }, 120);
    });
    observer.observe(vp);

    setTimeout(hideHint, 6500);

    // 载入兜底：若图片始终未触发 load，仍展示缩略图
    setTimeout(() => {
      if (!view.ready && preview.complete) applyMapSize(preview);
      loading.classList.add('is-done');
    }, 4000);
  }



  /* ───────────── 提示与顶栏 ───────────── */

  function toast(message) {
    const host = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    host.appendChild(el);

    while (host.children.length > 3) host.firstElementChild.remove();

    setTimeout(() => {
      el.classList.add('is-out');
      el.addEventListener('animationend', () => el.remove(), { once: true });
      setTimeout(() => el.remove(), 700);
    }, 2600);
  }

  function initActions() {
    $$('.action').forEach((btn) => {
      if (btn.dataset.action === 'decree' || btn.dataset.action === 'envoy') return;
      btn.addEventListener('click', () => {
        const label = btn.querySelector('span')?.textContent ?? '行动';
        toast(`「${label}」为占位行动 · 尚未实装`);
      });
    });

    const advance = $('#advance');
    advance.addEventListener('click', () => {
      if (game.pendingEvents.length) {
        toast(`还有 ${game.pendingEvents.length} 件事件待处理，必须先完成`);
        return;
      }
      advance.classList.remove('is-pulsing');
      void advance.offsetWidth;
      advance.classList.add('is-pulsing');
      advance.addEventListener('animationend', () => advance.classList.remove('is-pulsing'), { once: true });
      advanceMonth();
    });

    window.addEventListener('keydown', (event) => {
      if (event.code !== 'Space') return;
      if (event.target.closest('input, textarea, select, button, [contenteditable]')) return;
      if (!$('#workbench').hidden) return;
      event.preventDefault();
      advance.click();
    });
  }

  /* ───────────── 事件绑定 ───────────── */

  function bindPanels() {
    $('#status-list').addEventListener('click', (event) => {
      const item = event.target.closest('.event-item');
      if (item) {
        const def = game.pendingEvents.find((ev) => ev.uid === item.dataset.event);
        if (def) openEventModal(def);
        return;
      }

      const head = event.target.closest('.status__head');
      if (head) toggleStatus(head.closest('.status'));
    });

    $('#group-list').addEventListener('click', (event) => {
      const motion = event.target.closest('.motion-item');
      if (motion) {
        openMotionModal(motion.dataset.motion);
        return;
      }

      const head = event.target.closest('.faction__head');
      if (head) {
        const card = head.closest('.faction');
        const open = card.classList.toggle('is-open');
        head.setAttribute('aria-expanded', String(open));
      }
    });

    const railToggle = $('#rail-toggle');
    if (railToggle) {
      railToggle.addEventListener('click', () => {
        const list = $('#group-list');
        const collapsed = list.classList.toggle('is-collapsed');
        railToggle.setAttribute('aria-expanded', String(!collapsed));
      });
    }
  }

  /* ───────────── 启动 ───────────── */

  renderTierLegend();
  renderAll();
  bindPanels();
  bindLibrarySearch('#def-search', renderWorkbenchLists);
  bindLibrarySearch('#ev-search', renderEventList);
  bindLibrarySearch('#mo-search', renderMotionList);
  bindLibrarySearch('#ed-search', renderEdictList);
  initWorkbench();
  initEvents();
  initMotions();
  initEdicts();
  initDiplomacy();
  initMap();
  initActions();
})();
