/* ============================================================
   帝国编年 · 事件与效果路线图（tree.html）
   以 content/ekf-content.js 的 window.__EKF_CONTENT__ 为正式种子，支持带版本基线的本地草稿。
   图形：矩形=事件，圆=效果，向右三角=诏令/外交/皇室行动，
        向右半圆=动议，菱形=小条件，箭头=条件/因果，× = 否决/取消。
   形状上只显示名字；点按形状或菱形在右侧展开详细信息。
   ============================================================ */
(() => {
  'use strict';

  const RAW_SEED = (window.__EKF_CONTENT__ && typeof window.__EKF_CONTENT__ === 'object' && !Array.isArray(window.__EKF_CONTENT__))
    ? window.__EKF_CONTENT__
    : {};
  const DRAFT_KEY = 'ekf.tree.draft.v1';
  const DRAFT_SCHEMA_VERSION = 2;
  const DRAFT_SAVE_DEBOUNCE = 400;
  const SEED_ARRAY_KEYS = ['effects', 'events', 'motions', 'edicts', 'diplomacy', 'actions', 'armyTypes', 'allyFactions', 'armyUnits', 'allyUnits'];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const cloneData = (value) => JSON.parse(JSON.stringify(value));
  const isPlainObject = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  };
  const arr = (value) => (Array.isArray(value) ? value : []);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const normalizeSeed = (value) => {
    const out = isPlainObject(value) ? value : {};
    SEED_ARRAY_KEYS.forEach((key) => { if (!Array.isArray(out[key])) out[key] = []; });
    if (!out.format) out.format = 'ekf-content';
    if (!out.version) out.version = 1;
    ensureInlineEffectCodes(out);
    return out;
  };
  function ensureInlineEffectCodes(out) {
    const used = new Set();
    arr(out.effects).forEach((eff, idx) => {
      if (isPlainObject(eff) && eff.code !== undefined && eff.code !== null && String(eff.code) !== '') used.add(String(eff.code));
      used.add(`EFF-${String(idx + 1).padStart(3, '0')}`);
    });
    const reserveExplicit = (list) => arr(list).forEach((item) => {
      if (isPlainObject(item) && item.code !== undefined && item.code !== null && String(item.code) !== '') used.add(String(item.code));
    });
    arr(out.events).forEach((ev) => {
      if (!isPlainObject(ev)) return;
      arr(ev.options).forEach((opt) => { if (isPlainObject(opt)) reserveExplicit(opt.effects); });
    });
    arr(out.motions).forEach((m) => {
      if (!isPlainObject(m)) return;
      arr(m.options).forEach((opt) => { if (isPlainObject(opt)) reserveExplicit(opt.effects); });
      reserveExplicit(m.expiryEffects);
    });
    const assignCode = (eff, candidate) => {
      if (!isPlainObject(eff)) return;
      if (eff.code !== undefined && eff.code !== null && String(eff.code) !== '') return;
      let code = candidate;
      let n = 1;
      while (used.has(code)) { code = `${candidate}~${n}`; n += 1; }
      eff.code = code;
      used.add(code);
    };
    arr(out.events).forEach((ev) => {
      if (!isPlainObject(ev)) return;
      let seq = 0;
      arr(ev.options).forEach((opt) => {
        if (!isPlainObject(opt)) return;
        arr(opt.effects).forEach((eff) => { seq += 1; assignCode(eff, `${ev.code || 'EVENT'}#${seq}`); });
      });
    });
    arr(out.motions).forEach((m) => {
      if (!isPlainObject(m)) return;
      let seq = 0;
      arr(m.options).forEach((opt) => {
        if (!isPlainObject(opt)) return;
        arr(opt.effects).forEach((eff) => { seq += 1; assignCode(eff, `${m.code || 'MOTION'}#${seq}`); });
      });
      arr(m.expiryEffects).forEach((eff, i) => { assignCode(eff, `${m.code || 'MOTION'}#exp${i + 1}`); });
    });
  }
  function setHidden(el, hidden) {
    if (!el) return;
    el.toggleAttribute('hidden', Boolean(hidden));
  }

  function safeGetItem(storage, key) {
    try { return { ok: true, value: storage.getItem(key) }; }
    catch (error) { return { ok: false, value: null, error }; }
  }
  function safeSetItem(storage, key, value) {
    try { storage.setItem(key, value); return { ok: true }; }
    catch (error) { return { ok: false, error }; }
  }
  function safeRemoveItem(storage, key) {
    try { storage.removeItem(key); return { ok: true }; }
    catch (error) { return { ok: false, error }; }
  }

  function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
    if (Array.isArray(value)) return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
  }
  function fnv1aHash(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }
  function computeSeedHash(source) {
    const normalized = normalizeSeed(cloneData(isPlainObject(source) ? source : {}));
    delete normalized.exportedAt;
    const text = canonicalJson(normalized);
    return `${fnv1aHash(text)}-${text.length.toString(36)}`;
  }
  const currentSeedHash = computeSeedHash(RAW_SEED);
  const WRITER_ID = `writer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  function makeUid(prefix) {
    return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  const CODE_POOL_SPECS = [
    { key: 'events', kind: 'event', label: '事件' },
    { key: 'motions', kind: 'motion', label: '动议' },
    { key: 'edicts', kind: 'edict', label: '诏令' },
    { key: 'diplomacy', kind: 'diplomacy', label: '外交' },
    { key: 'actions', kind: 'action', label: '皇室行动' },
  ];
  function collectEffectEntries(content) {
    const list = [];
    arr(content && content.effects).forEach((eff) => { if (isPlainObject(eff)) list.push({ eff, origin: '独立效果' }); });
    arr(content && content.events).forEach((ev) => {
      if (!isPlainObject(ev)) return;
      arr(ev.options).forEach((opt) => {
        if (!isPlainObject(opt)) return;
        arr(opt.effects).forEach((eff) => { if (isPlainObject(eff)) list.push({ eff, origin: '事件内嵌效果' }); });
      });
    });
    arr(content && content.motions).forEach((m) => {
      if (!isPlainObject(m)) return;
      arr(m.options).forEach((opt) => {
        if (!isPlainObject(opt)) return;
        arr(opt.effects).forEach((eff) => { if (isPlainObject(eff)) list.push({ eff, origin: '动议内嵌效果' }); });
      });
      arr(m.expiryEffects).forEach((eff) => { if (isPlainObject(eff)) list.push({ eff, origin: '动议过期效果' }); });
    });
    return list;
  }
  function effectCodeConflictIn(content, code, exceptEff) {
    if (!code) return null;
    const hit = collectEffectEntries(content).find((entry) => entry.eff !== exceptEff && entry.eff.code === code);
    return hit ? hit.origin : null;
  }
  function auditSeedCodes(content) {
    const errors = [];
    CODE_POOL_SPECS.forEach((spec) => {
      const seen = new Map();
      arr(content[spec.key]).forEach((item, idx) => {
        if (!isPlainObject(item)) return;
        const code = item.code;
        if (code === undefined || code === null || String(code) === '') return;
        const key = String(code);
        if (seen.has(key)) errors.push(`${spec.label}代号重复「${key}」（第 ${seen.get(key) + 1} 项与第 ${idx + 1} 项）`);
        else seen.set(key, idx);
      });
    });
    const effSeen = new Map();
    collectEffectEntries(content).forEach(({ eff, origin }) => {
      const code = eff.code;
      if (code === undefined || code === null || String(code) === '') return;
      const key = String(code);
      if (effSeen.has(key)) {
        const prevOrigin = effSeen.get(key);
        errors.push(`效果代号重复「${key}」（${prevOrigin} 与 ${origin} 冲突，全局效果代号命名空间不允许重复）`);
      } else effSeen.set(key, origin);
    });
    return errors;
  }

  function validateConditionArray(raw, label, errors, allowGroups) {
    if (raw === undefined) return;
    if (!Array.isArray(raw)) { errors.push(`${label} 必须是数组`); return; }
    raw.forEach((item, i) => {
      if (allowGroups && Array.isArray(item)) {
        item.forEach((cond, j) => { if (!isPlainObject(cond)) errors.push(`${label}[${i}][${j}] 不是有效条件对象`); });
      } else if (!isPlainObject(item)) {
        errors.push(`${label}[${i}] 不是有效条件对象`);
      }
    });
  }
  function validateEffectShape(eff, label, errors) {
    if (!isPlainObject(eff)) { errors.push(`${label} 不是普通对象`); return; }
    if (eff.mods !== undefined) {
      if (!Array.isArray(eff.mods)) errors.push(`${label}.mods 必须是数组`);
      else eff.mods.forEach((m, i) => { if (!isPlainObject(m)) errors.push(`${label}.mods[${i}] 不是普通对象`); });
    }
    ['triggerGroups', 'vetoGroups', 'endGroups'].forEach((key) => validateConditionArray(eff[key], `${label}.${key}`, errors, true));
    if (eff.end !== undefined && eff.end !== null && !isPlainObject(eff.end)) errors.push(`${label}.end 必须是条件对象`);
    if (eff.trigger !== undefined && eff.trigger !== null && !isPlainObject(eff.trigger)) errors.push(`${label}.trigger 必须是条件对象`);
  }
  function validateDraftEnvelope(parsed) {
    const errors = [];
    if (!isPlainObject(parsed)) return { ok: false, errors: ['草稿顶层不是普通对象'], incompatible: true };
    if (parsed.schemaVersion !== undefined) {
      const sv = Number(parsed.schemaVersion);
      if (!Number.isInteger(sv) || sv < 1 || sv > DRAFT_SCHEMA_VERSION) {
        return { ok: false, errors: [`不支持的草稿 schemaVersion：${parsed.schemaVersion}`], incompatible: true };
      }
    }
    if (parsed.cleared === true) {
      return { ok: true, tombstone: true, revision: Number(parsed.revision) > 0 ? Number(parsed.revision) : 0, errors: [] };
    }
    if (!isPlainObject(parsed.content)) return { ok: false, errors: ['草稿缺少有效的 content 对象'], incompatible: false };
    const content = parsed.content;
    if (content.format !== undefined && content.format !== 'ekf-content') {
      errors.push(`不支持的内容 format：${content.format}`);
    }
    if (content.version !== undefined) {
      const ver = Number(content.version);
      if (!Number.isFinite(ver) || ver < 1 || ver > 1) errors.push(`不支持的内容 version：${content.version}`);
    }
    SEED_ARRAY_KEYS.forEach((key) => {
      if (content[key] === undefined) return;
      if (!Array.isArray(content[key])) { errors.push(`content.${key} 必须是数组`); return; }
      content[key].forEach((entry, i) => { if (!isPlainObject(entry)) errors.push(`content.${key}[${i}] 不是普通对象`); });
    });
    arr(content.events).forEach((ev, ei) => {
      if (!isPlainObject(ev)) return;
      const label = `events[${ei}]`;
      validateConditionArray(ev.conditions, `${label}.conditions`, errors, false);
      validateConditionArray(ev.conditionGroups, `${label}.conditionGroups`, errors, true);
      validateConditionArray(ev.vetoGroups, `${label}.vetoGroups`, errors, true);
      if (ev.options !== undefined) {
        if (!Array.isArray(ev.options)) errors.push(`${label}.options 必须是数组`);
        else ev.options.forEach((opt, oi) => {
          if (!isPlainObject(opt)) { errors.push(`${label}.options[${oi}] 不是普通对象`); return; }
          validateConditionArray(opt.conditions, `${label}.options[${oi}].conditions`, errors, false);
          if (opt.effects !== undefined) {
            if (!Array.isArray(opt.effects)) errors.push(`${label}.options[${oi}].effects 必须是数组`);
            else opt.effects.forEach((eff, fi) => validateEffectShape(eff, `${label}.options[${oi}].effects[${fi}]`, errors));
          }
        });
      }
    });
    arr(content.effects).forEach((eff, i) => validateEffectShape(eff, `effects[${i}]`, errors));
    arr(content.motions).forEach((m, mi) => {
      if (!isPlainObject(m)) return;
      const label = `motions[${mi}]`;
      validateConditionArray(m.conditions, `${label}.conditions`, errors, false);
      validateConditionArray(m.conditionGroups, `${label}.conditionGroups`, errors, true);
      if (m.options !== undefined) {
        if (!Array.isArray(m.options)) errors.push(`${label}.options 必须是数组`);
        else m.options.forEach((opt, oi) => {
          if (!isPlainObject(opt)) { errors.push(`${label}.options[${oi}] 不是普通对象`); return; }
          validateConditionArray(opt.conditions, `${label}.options[${oi}].conditions`, errors, false);
          if (opt.effects !== undefined) {
            if (!Array.isArray(opt.effects)) errors.push(`${label}.options[${oi}].effects 必须是数组`);
            else opt.effects.forEach((eff, fi) => validateEffectShape(eff, `${label}.options[${oi}].effects[${fi}]`, errors));
          }
        });
      }
      if (m.expiryEffects !== undefined) {
        if (!Array.isArray(m.expiryEffects)) errors.push(`${label}.expiryEffects 必须是数组`);
        else m.expiryEffects.forEach((eff, fi) => validateEffectShape(eff, `${label}.expiryEffects[${fi}]`, errors));
      }
    });
    ['edicts', 'diplomacy', 'actions'].forEach((key) => {
      arr(content[key]).forEach((def, i) => {
        if (!isPlainObject(def)) return;
        validateConditionArray(def.visible, `${key}[${i}].visible`, errors, false);
        validateConditionArray(def.exec, `${key}[${i}].exec`, errors, false);
      });
    });
    if (parsed.manualPositions !== undefined && !isPlainObject(parsed.manualPositions)) errors.push('manualPositions 必须是普通对象');
    if (parsed.draftGates !== undefined) {
      if (!Array.isArray(parsed.draftGates)) errors.push('draftGates 必须是数组');
      else parsed.draftGates.forEach((dg, i) => {
        if (!isPlainObject(dg)) { errors.push(`draftGates[${i}] 不是普通对象`); return; }
        validateConditionArray(dg.inputs, `draftGates[${i}].inputs`, errors, false);
      });
    }
    if (parsed.draftConds !== undefined) {
      if (!Array.isArray(parsed.draftConds)) errors.push('draftConds 必须是数组');
      else parsed.draftConds.forEach((dc, i) => {
        if (!isPlainObject(dc)) { errors.push(`draftConds[${i}] 不是普通对象`); return; }
        if (dc.cond !== undefined && !isPlainObject(dc.cond)) errors.push(`draftConds[${i}].cond 不是条件对象`);
      });
    }
    const incompatible = (content.format !== undefined && content.format !== 'ekf-content')
      || (content.version !== undefined && (Number(content.version) < 1 || Number(content.version) > 1));
    return { ok: errors.length === 0, errors, incompatible, legacy: parsed.schemaVersion === undefined || parsed.revision === undefined };
  }

  // 启动时只读一次草稿；损坏/冲突草稿隔离备份，绝不静默覆盖原 DRAFT_KEY
  const bootDraftRead = safeGetItem(localStorage, DRAFT_KEY);
  let lastSeenRawFromStorage = bootDraftRead.ok ? bootDraftRead.value : null;
  let quarantineState = null;
  let loadedEnvelope = null;
  let baseSeedHash = currentSeedHash;
  let lastKnownRevision = 0;
  let legacyDraftNotice = false;
  let seedMismatchActive = false;
  let hasDraftInMemory = false;
  let dirty = false;
  let saveTimer = null;
  let lastSaveError = null;
  let lastSavedAt = null;
  let multiTabConflict = null;
  let lastStatusOverride = '';

  if (typeof lastSeenRawFromStorage === 'string' && lastSeenRawFromStorage) {
    const rawAtBoot = lastSeenRawFromStorage;
    let parsed = null;
    let parseFailed = false;
    try { parsed = JSON.parse(rawAtBoot); } catch { parseFailed = true; }
    if (parseFailed) {
      quarantineState = { reason: 'JSON 损坏，无法解析', raw: rawAtBoot, backupKey: null, backupSaved: false };
    } else {
      const check = validateDraftEnvelope(parsed);
      if (!check.ok) {
        quarantineState = { reason: `${check.incompatible ? '草稿版本/格式不兼容' : '草稿结构损坏'}：${check.errors.slice(0, 3).join('；')}`, raw: rawAtBoot, backupKey: null, backupSaved: false };
      } else if (check.tombstone) {
        lastKnownRevision = check.revision || 0;
      } else {
        const codeErrors = auditSeedCodes(parsed.content);
        if (codeErrors.length) {
          quarantineState = { reason: `代号冲突：${codeErrors.slice(0, 3).join('；')}`, raw: rawAtBoot, backupKey: null, backupSaved: false };
        } else {
          loadedEnvelope = parsed;
          hasDraftInMemory = true;
          lastKnownRevision = Number(parsed.revision) > 0 ? Number(parsed.revision) : 0;
          legacyDraftNotice = Boolean(check.legacy || !parsed.baseSeedHash);
          baseSeedHash = typeof parsed.baseSeedHash === 'string' && parsed.baseSeedHash ? parsed.baseSeedHash : currentSeedHash;
          seedMismatchActive = Boolean(!legacyDraftNotice && baseSeedHash !== currentSeedHash);
          lastSavedAt = Number(parsed.updatedAt) > 0 ? Number(parsed.updatedAt) : null;
        }
      }
    }
  }
  if (quarantineState) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupKey = `ekf.tree.draft.backup.${stamp}`;
    const wr = safeSetItem(localStorage, backupKey, quarantineState.raw);
    quarantineState.backupKey = backupKey;
    quarantineState.backupSaved = wr.ok;
  }

  const seed = normalizeSeed(cloneData(loadedEnvelope ? loadedEnvelope.content : RAW_SEED));
  const manualPositions = (loadedEnvelope && isPlainObject(loadedEnvelope.manualPositions)) ? cloneData(loadedEnvelope.manualPositions) : {};
  const draftGates = (loadedEnvelope && Array.isArray(loadedEnvelope.draftGates)) ? cloneData(loadedEnvelope.draftGates).filter(isPlainObject) : [];
  draftGates.forEach((dg) => { if (!dg.uid) dg.uid = makeUid('gate'); if (!Array.isArray(dg.inputs)) dg.inputs = []; });
  const draftConds = (loadedEnvelope && Array.isArray(loadedEnvelope.draftConds))
    ? cloneData(loadedEnvelope.draftConds).filter((dc) => isPlainObject(dc) && isPlainObject(dc.cond)) : [];
  draftConds.forEach((dc) => { if (!dc.uid) dc.uid = makeUid('c'); });

  const emptyEl = document.getElementById('empty');
  const svg = document.getElementById('graph');
  const draftStatusEl = document.getElementById('draft-status');
  const topBarEl = document.querySelector('.top');
  const noticesEl = document.createElement('div');
  noticesEl.id = 'draft-notices';
  noticesEl.className = 'draft-notices';
  if (topBarEl) topBarEl.appendChild(noticesEl);
  noticesEl.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-draft-action]');
    if (!btn) return;
    handleDraftAction(btn.getAttribute('data-draft-action'));
  });

  // 完整图例：默认收起，并记住上次展开 / 收起状态（独立于草稿）
  const LEGEND_KEY = 'ekf.tree.legendOpen';
  (function initLegend() {
    const legend = document.querySelector('.legend-full');
    if (!legend) return;
    const rd = safeGetItem(localStorage, LEGEND_KEY);
    legend.open = rd.ok && rd.value === '1';
    legend.addEventListener('toggle', () => {
      safeSetItem(localStorage, LEGEND_KEY, legend.open ? '1' : '0');
    });
  })();

  const START_YEAR = 2502;
  const START_MONTH = 1;
  const MONTH_W = 240;
  const LEFT = 120;
  const AXIS_Y = 44;
  const TIME_TOP = 82;
  const NONTIME_GAP = 84;
  const R_INLINE = 24;
  const R_STANDALONE = 27;
  const MOTION_EFFECT_W = 96;
  const MOTION_EFFECT_H = 40;
  const MOTION_EFFECT_GAP = 4;
  const EVENT_W = 150;
  const MOTION_W = 132;
  const MOTION_RECT_W = 106;
  const MOTION_R = 21;
  const SOURCE_W = 150;
  const SOURCE_H = 50;
  const SOURCE_RECT_W = 108;
  const SOURCE_TIP_W = 38;
  const ROW_GROUP = 68;
  const CIRCLE_GAP = 2;
  const GATE_W = 26;
  const GATE_H = 18;
  const DIA_RX = 10;
  const DIA_RY = 7;
  const DIA_GAP = 24;      // 同组（且）内竖向间距
  const DIA_COL_GAP = 30;  // 不同组（或）间横向列间距

  const TIER_NAMES = ['危急', '差', '略差', '平衡', '略好', '好', '极佳'];
  const STATUS_LABELS = { treasury: '财政', army: '军事', diplomacy: '外交', development: '帝国发展', factions: '利益集团满意程度' };
  const STATUS_SHORT = { treasury: '财政', army: '军事', diplomacy: '外交', development: '发展', factions: '集团' };
  const GROUP_LABELS = { reikland: '瑞克领议会', altdorf: '阿尔道夫议会', cults: '各教派', army: '瑞克领军队', people: '帝国人民支持', merchants: '帝国商人支持' };
  const GROUP_SHORT = { '*electors': '选帝侯', reikland: '瑞克领', altdorf: '阿尔道夫', cults: '各教派', army: '瑞克军', people: '人民', merchants: '商人' };
  const SOURCE_LABELS = { edict: '诏令', diplomacy: '外交', action: '皇室行动' };

  function monthIndex(year, month) {
    const idx = (Number(year) - START_YEAR) * 12 + (Number(month) - START_MONTH);
    return Number.isFinite(idx) ? Math.max(0, idx) : 0;
  }
  function monthLabel(idx) {
    const total = START_YEAR * 12 + (START_MONTH - 1) + idx;
    return `${Math.floor(total / 12)}年${(total % 12) + 1}月`;
  }

  function normGroups(raw, fallback = []) {
    if (Array.isArray(raw) && raw.every((g) => Array.isArray(g))) {
      return raw.map((g) => g.filter((c) => c && typeof c === 'object' && c.type)).filter((g) => g.length);
    }
    const legacy = Array.isArray(fallback) ? fallback.filter((c) => c && typeof c === 'object' && c.type) : [];
    return legacy.length ? [legacy] : [];
  }
  function eventTriggerGroups(ev) { return normGroups(ev.conditionGroups, ev.conditions || []); }
  function eventVetoGroups(ev) { return normGroups(ev.vetoGroups); }
  function effectTriggerGroups(def) {
    if (def.manual || def.trigger?.type === 'manual') return [];
    return normGroups(def.triggerGroups, def.trigger && def.trigger.type !== 'manual' ? [def.trigger] : []);
  }
  function effectEndGroups(eff) { return normGroups(eff.endGroups, eff.end ? [eff.end] : []); }
  function effectVetoGroups(eff) { return normGroups(eff.vetoGroups); }
  function motionGroups(motion) { return normGroups(motion.conditionGroups, motion.conditions || []); }

  function describeCondition(cond) {
    if (!cond || !cond.type) return '无条件';
    const op = cond.op === '>=' ? '≥' : '≤';
    switch (cond.type) {
      case 'date': return `${cond.year}年${cond.month}月`;
      case 'status': return `${STATUS_LABELS[cond.target] || cond.target} ${op} ${TIER_NAMES[cond.tier] ?? cond.tier}`;
      case 'satisfaction': return `满意度 ${GROUP_LABELS[cond.target] || cond.target} ${op} ${TIER_NAMES[cond.tier] ?? cond.tier}`;
      case 'eventDone': return `事件 ${cond.code} 已完成`;
      case 'eventFired': return `事件 ${cond.code} 已触发`;
      case 'eventOption': return `事件 ${cond.code} 选第 ${Number(cond.option) + 1} 项`;
      case 'effectActive': return `效果 ${cond.code} 生效中`;
      case 'effectCancelled': return `效果 ${cond.code} 已取消`;
      case 'motionActive': return `动议 ${cond.code} 出现`;
      case 'motionResolved': return `动议 ${cond.code} 已解决`;
      case 'motionExpired': return `动议 ${cond.code} 已过期`;
      case 'edictIssued': return `诏令 ${cond.code} 已颁布`;
      case 'actionLaunched': return `行动 ${cond.code} 已发起`;
      case 'actionActive': return `行动 ${cond.code} 进行中`;
      case 'actionDone': return `行动 ${cond.code} 已完成`;
      case 'now': return '立即';
      case 'manual': return '仅手动';
      default: return cond.code ? `${cond.type} ${cond.code}` : cond.type;
    }
  }
  function shortCondition(cond) {
    if (!cond || !cond.type) return '';
    const op = cond.op === '>=' ? '≥' : '≤';
    if (cond.type === 'status') return `${STATUS_SHORT[cond.target] || cond.target}${op}${TIER_NAMES[cond.tier] ?? cond.tier}`;
    if (cond.type === 'satisfaction') return `${GROUP_SHORT[cond.target] || cond.target}${op}${TIER_NAMES[cond.tier] ?? cond.tier}`;
    if (cond.type === 'date') return '日期';
    if (cond.type === 'now') return '立即';
    return cond.type;
  }
  function edgeLabelText(cond) {
    if (!cond) return '';
    switch (cond.type) {
      case 'eventDone': return '已完成';
      case 'eventFired': return '已触发';
      case 'eventOption': return `选项${Number(cond.option) + 1}`;
      case 'effectActive': return '生效中';
      case 'effectCancelled': return '已取消';
      case 'motionActive': return '出现';
      case 'motionResolved': return '已解决';
      case 'motionExpired': return '已过期';
      case 'edictIssued': return '已颁布';
      case 'actionLaunched': return '已发起';
      case 'actionActive': return '进行中';
      case 'actionDone': return '已完成';
      default: return '';
    }
  }
  function describeGroups(groups) {
    const list = normGroups(groups);
    if (!list.length) return '无';
    return list.map((g) => g.map(describeCondition).join(' 且 ')).join(' 或 ');
  }
  function groupLines(groups) {
    return normGroups(groups).map((g, i) => `组 ${i + 1}（全部满足）：${g.map(describeCondition).join(' 且 ')}`);
  }

  /* ───────────── 节点收集 ───────────── */

  const nodes = new Map();
  const nodeList = [];
  function addNode(node) {
    if (nodes.has(node.id)) return nodes.get(node.id);
    nodes.set(node.id, node);
    nodeList.push(node);
    return node;
  }

  const edges = [];
  const details = new Map();
  const detailTargets = new Map();
  const edgeByDetailId = new Map();
  const svgNodeSigs = new WeakMap();
  const nodeItemCache = new Map();
  const svgParser = document.createElementNS(SVG_NS, 'svg');
  let axisY = 76;
  let laneStartY = 102;
  let baseW = 6000;
  let baseH = 1000;
  let endMonth = 250;
  const tickX = (mi) => LEFT + mi * MONTH_W;

  const REF_KIND = {
    eventDone: 'event', eventFired: 'event', eventOption: 'event',
    effectActive: 'effect', effectCancelled: 'effect',
    motionActive: 'motion', motionResolved: 'motion', motionExpired: 'motion',
    edictIssued: 'edict',
    actionLaunched: 'action', actionActive: 'action', actionDone: 'action',
  };
  function wrapText(text, maxChars, maxLines = 2) {
    const chars = Array.from(String(text ?? ''));
    if (chars.length <= maxChars) return [chars.join('')];
    const lines = [];
    for (let i = 0; i < chars.length && lines.length < maxLines; i += maxChars) lines.push(chars.slice(i, i + maxChars).join(''));
    return lines;
  }
  function tspanLines(lines, x, y, lineHeight) {
    return lines.map((line, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : lineHeight}">${esc(line)}</tspan>`).join('');
  }

  function buildGraphModel() {
    nodes.clear();
    nodeList.length = 0;
    edges.length = 0;
    details.clear();
    detailTargets.clear();
    edgeByDetailId.clear();
    const events = arr(seed.events);
    const effectDefs = arr(seed.effects);
    const motions = arr(seed.motions);
    const edicts = arr(seed.edicts);
    const diplomacy = arr(seed.diplomacy);
    const actions = arr(seed.actions);

  for (const ev of events) {
    if (!ev || !ev.code) continue;
    const evNode = addNode({
      id: `event:${ev.code}`, kind: 'event', code: ev.code, name: ev.name || ev.code,
      def: ev, optionGroups: [], diamondGroups: [], triggerGroups: [], vetoGroups: [], endGroups: [], externalSources: [],
    });
    let seq = 0;
    arr(ev.options).forEach((opt, oi) => {
      const optEffects = [];
      for (const eff of arr(opt.effects)) {
        seq += 1;
        const raw = eff && typeof eff === 'object' ? eff : {};
        const code = raw.code || `${ev.code}#${seq}`;
        const effNode = addNode({
          id: `effect:${code}`, kind: 'effect', inline: true, parent: evNode, parentKind: 'event',
          optionIndex: oi, optionText: opt.text || `选项 ${oi + 1}`, code, name: raw.name || code,
          def: raw, triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
        });
        optEffects.push(effNode);
      }
      if (optEffects.length) {
        evNode.optionGroups.push({
          index: oi, text: opt.text || `选项 ${oi + 1}`,
          conditions: arr(opt.conditions), mode: opt.conditionMode === 'any' ? 'any' : 'all',
          effects: optEffects,
        });
      }
    });
  }

  effectDefs.forEach((eff, idx) => {
    if (!eff || typeof eff !== 'object') return;
    const code = eff.code || `EFF-${String(idx + 1).padStart(3, '0')}`;
    addNode({
      id: `effect:${code}`, kind: 'effect', inline: false, code, name: eff.name || code,
      def: eff, triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
    });
  });

  for (const motion of motions) {
    if (!motion || !motion.code) continue;
    const mNode = addNode({
      id: `motion:${motion.code}`, kind: 'motion', code: motion.code, name: motion.name || motion.code,
      def: motion, optionGroups: [], triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
    });
    let seq = 0;
    arr(motion.options).forEach((opt, oi) => {
      const optEffects = [];
      for (const eff of arr(opt.effects)) {
        seq += 1;
        const raw = eff && typeof eff === 'object' ? eff : {};
        const code = raw.code || `${motion.code}#${seq}`;
        const effNode = addNode({
          id: `effect:${code}`, kind: 'effect', inline: true, parent: mNode, parentKind: 'motion',
          optionIndex: oi, optionText: opt.text || `选项 ${oi + 1}`, code, name: raw.name || code,
          def: raw, triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
        });
        optEffects.push(effNode);
      }
      if (optEffects.length) {
        mNode.optionGroups.push({
          index: oi, text: opt.text || `选项 ${oi + 1}`,
          conditions: arr(opt.conditions), mode: opt.conditionMode === 'any' ? 'any' : 'all',
          effects: optEffects,
        });
      }
    });
    const expiryEffects = [];
    arr(motion.expiryEffects).forEach((eff, i) => {
      if (!eff || typeof eff !== 'object') return;
      const code = eff.code || `${motion.code}#exp${i + 1}`;
      const effNode = addNode({
        id: `effect:${code}`, kind: 'effect', inline: true, parent: mNode, parentKind: 'motion',
        optionIndex: 'exp', optionText: '过期效果', code, name: eff.name || code,
        def: eff, triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
      });
      expiryEffects.push(effNode);
    });
    if (expiryEffects.length) {
      mNode.optionGroups.push({ index: 'exp', text: '过期效果', conditions: [], mode: 'all', effects: expiryEffects });
    }
  }

  const sourceNodes = [];
  const addSources = (list, kind) => {
    for (const def of list) {
      if (!def || !def.code) continue;
      const node = addNode({
        id: `${kind}:${def.code}`, kind, code: def.code, name: def.name || def.code,
        def, triggerGroups: [], vetoGroups: [], endGroups: [], diamondGroups: [],
      });
      sourceNodes.push(node);
    }
  };
  addSources(edicts, 'edict');
  addSources(diplomacy, 'diplomacy');
  addSources(actions, 'action');

  /* ───────────── 条件解析 ───────────── */


  function resolveAtom(cond) {
    if (!cond || !cond.type) return null;
    if (cond.type === 'date') return { type: 'date', cond };
    const refKind = REF_KIND[cond.type];
    if (refKind) {
      const node = nodes.get(`${refKind}:${cond.code}`);
      if (node) return { type: 'causal', node, cond };
      let missing = nodes.get(`missing:${refKind}:${cond.code}`);
      if (!missing) {
        missing = addNode({
          id: `missing:${refKind}:${cond.code}`, kind: 'missing', code: cond.code,
          name: `缺失的${refKind} ${cond.code}`, def: null, refKind, condType: cond.type,
        });
      }
      return { type: 'causal', node: missing, cond, missing: true };
    }
    return { type: 'small', cond };
  }

  /* ───────────── 目标节点的条件 / 否决 / 取消 ───────────── */

  const gateNodes = [];
  const condNodes = [];
  let gateSeq = 0;
  let condSeq = 0;

  function addEdge(from, to, kind = 'normal', label = '', detail = '', meta = null) {
    edges.push({ from, to, kind, label, detail, meta });
  }
  function makeGate(target, gateKind = 'and') {
    gateSeq += 1;
    const gate = addNode({
      id: `gate:${gateSeq}`, kind: 'gate', gateKind, target,
      code: '', name: gateKind === 'and' ? '与' : gateKind === 'veto' ? '否决与门' : '取消与门',
    });
    gateNodes.push(gate);
    return gate;
  }
  function makeCondNode(cond, theme = 'normal', owner = null) {
    condSeq += 1;
    const node = addNode({
      id: `cond:${condSeq}`, kind: 'cond', cond, theme, owner,
      code: '', name: shortCondition(cond), def: null,
    });
    condNodes.push(node);
    return node;
  }

  function bindTarget(node) {
    let triggerGroups = [];
    let vetoGroups = [];
    let endGroups = [];
    let externalSources = [];

    if (node.kind === 'event') {
      triggerGroups = eventTriggerGroups(node.def);
      vetoGroups = eventVetoGroups(node.def);
      externalSources = sourceNodes.filter((src) => src.def.eventCode && src.def.eventCode === node.code);
    } else if (node.kind === 'effect' && !node.inline) {
      triggerGroups = effectTriggerGroups(node.def);
      vetoGroups = effectVetoGroups(node.def);
      endGroups = effectEndGroups(node.def);
    } else if (node.kind === 'effect' && node.inline) {
      vetoGroups = effectVetoGroups(node.def);
      endGroups = effectEndGroups(node.def);
    } else if (node.kind === 'motion') {
      triggerGroups = motionGroups(node.def);
    }

    node.triggerGroups = triggerGroups;
    node.vetoGroups = vetoGroups;
    node.endGroups = endGroups;
    node.externalSources = externalSources;

    let dateMonth = null;
    triggerGroups.forEach((group) => group.forEach((cond) => {
      if (cond.type === 'date') {
        const mi = monthIndex(cond.year, cond.month);
        dateMonth = dateMonth === null ? mi : Math.min(dateMonth, mi);
      }
    }));
    node.dateMonth = dateMonth;

    triggerGroups.forEach((group, gi) => {
      const resolved = group.map((cond) => ({ cond, r: resolveAtom(cond) })).filter((x) => x.r);
      const causal = resolved.filter((x) => x.r.type === 'causal');
      const small = resolved.filter((x) => x.r.type === 'small');
      const hasDate = resolved.some((x) => x.r.type === 'date');

      if (!causal.length) {
        if (small.length) node.diamondGroups.push({ id: `${node.id}:d${gi}`, groupIndex: gi, atoms: small.map((x) => x.cond) });
        return;
      }
      if (resolved.length === 1 && causal.length === 1 && !hasDate) {
        addEdge(causal[0].r.node, node, 'normal', edgeLabelText(causal[0].cond), describeCondition(causal[0].cond),
          { type: 'cond', owner: node, role: 'trigger', cond: causal[0].cond });
        return;
      }
      const gate = makeGate(node, 'and');
      causal.forEach((x) => addEdge(x.r.node, gate, 'normal', edgeLabelText(x.cond), describeCondition(x.cond),
        { type: 'cond', owner: node, role: 'trigger', cond: x.cond, gate }));
      small.forEach((x) => {
        const aux = makeCondNode(x.cond, 'blue', gate);
        addEdge(aux, gate, 'normal', '', describeCondition(x.cond), { type: 'cond', owner: node, role: 'trigger', cond: x.cond, gate });
      });
      addEdge(gate, node, 'normal', '', '以上与门条件全部满足后触发', { type: 'group', owner: node, role: 'trigger', group, gate });
    });

    externalSources.forEach((src) => addEdge(src, node, 'normal', '触发', `来源：${SOURCE_LABELS[src.kind]} ${src.code} 的关联事件触发`,
      { type: 'external', source: src, owner: node }));

    const suppress = (groups, kind, label) => {
      const role = kind === 'cancel' ? 'end' : 'veto';
      groups.forEach((group) => {
        const resolved = group.map((cond) => ({ cond, r: resolveAtom(cond) })).filter((x) => x.r);
        if (!resolved.length) return;
        if (resolved.length === 1) {
          const { cond, r } = resolved[0];
          if (r.type === 'causal') addEdge(r.node, node, kind, label, describeCondition(cond), { type: 'cond', owner: node, role, cond });
          else {
            const aux = makeCondNode(cond, kind === 'cancel' ? 'orange' : 'red', node);
            addEdge(aux, node, kind, label, describeCondition(cond), { type: 'cond', owner: node, role, cond });
          }
          return;
        }
        const gate = makeGate(node, kind === 'cancel' ? 'cancel' : 'veto');
        resolved.forEach(({ cond, r }) => {
          if (r.type === 'causal') addEdge(r.node, gate, 'normal', edgeLabelText(cond), describeCondition(cond), { type: 'cond', owner: node, role, cond, gate });
          else addEdge(makeCondNode(cond, 'blue', gate), gate, 'normal', '', describeCondition(cond), { type: 'cond', owner: node, role, cond, gate });
        });
        addEdge(gate, node, kind, label, `以上与门条件全部满足后${label}`, { type: 'group', owner: node, role, group, gate });
      });
    };
    suppress(vetoGroups, 'veto', node.kind === 'effect' ? '阻止' : '否决');
    suppress(endGroups, 'cancel', '取消');
  }

  for (const node of nodeList.slice()) {
    if ((['event', 'effect', 'motion'].includes(node.kind))) bindTarget(node);
  }

  // 草稿与门：侧边栏拖出的「与门」实体，导出时编译进目标的条件组
  const draftGateNodes = [];
  draftGates.forEach((dg) => {
    if (!dg || !dg.uid) return;
    if (!Array.isArray(dg.inputs)) dg.inputs = [];
    const cx = Number.isFinite(Number(dg.cx)) ? Number(dg.cx) : 160;
    const cy = Number.isFinite(Number(dg.cy)) ? Number(dg.cy) : 160;
    dg.cx = cx; dg.cy = cy;
    const gNode = addNode({
      id: `draftgate:${dg.uid}`, kind: 'gate', gateKind: 'and', target: null, code: '', name: '与',
      isDraftGate: true, draftGate: dg,
    });
    gNode.mainW = GATE_W; gNode.mainH = GATE_H;
    gNode.box = { x: cx - GATE_W / 2, y: cy - GATE_H / 2, w: GATE_W, h: GATE_H };
    gNode.total = gNode.box;
    dg.inputs.forEach((cond) => {
      const res = resolveAtom(cond);
      if (!res) return;
      if (res.type === 'causal') addEdge(res.node, gNode, 'normal', edgeLabelText(cond), describeCondition(cond), { type: 'draft-input', gate: gNode, cond });
      else if (res.type === 'small') {
        const aux = makeCondNode(cond, 'blue', gNode);
        addEdge(aux, gNode, 'normal', '', describeCondition(cond), { type: 'draft-input', gate: gNode, cond });
      }
    });
    if (dg.output && dg.output.targetId) {
      const target = nodes.get(dg.output.targetId);
      if (target) {
        const kind = dg.output.linkKind === 'veto' ? 'veto' : dg.output.linkKind === 'cancel' ? 'cancel' : 'normal';
        const lbl = kind === 'veto' ? '否决' : kind === 'cancel' ? '取消' : '';
        addEdge(gNode, target, kind, lbl, `草稿与门输出（${dg.inputs.map(describeCondition).join(' 且 ') || '暂无输入条件'}）`, { type: 'draft-output', gate: gNode, owner: target });
      }
    }
    draftGateNodes.push(gNode);
  });

  // 草稿浮动条件：从左侧栏拖出、尚未吸附到实体上的菱形条件
  draftConds.forEach((dc) => {
    const cx = Number.isFinite(Number(dc.cx)) ? Number(dc.cx) : 160;
    const cy = Number.isFinite(Number(dc.cy)) ? Number(dc.cy) : 160;
    dc.cx = cx; dc.cy = cy;
    addNode({
      id: `draftcond:${dc.uid}`, kind: 'cond', cond: dc.cond, theme: 'blue', owner: null,
      code: '', name: shortCondition(dc.cond), def: null,
      isDraftCond: true, draftCond: dc,
      mainW: DIA_RX * 2, mainH: DIA_RY * 2,
      box: { x: cx - DIA_RX, y: cy - DIA_RY, w: DIA_RX * 2, h: DIA_RY * 2 },
      total: { x: cx - DIA_RX, y: cy - DIA_RY, w: DIA_RX * 2, h: DIA_RY * 2 },
    });
  });

  /* ───────────── 几何与布局 ───────────── */

  function attachedItemWidth(node, eff) {
    if (node.kind === 'motion') return MOTION_EFFECT_W;
    return 2 * R_INLINE;
  }
  function attachedItemGap(node) {
    return node.kind === 'motion' ? MOTION_EFFECT_GAP : CIRCLE_GAP;
  }

  function setParentGeometry(node) {
    const groups = node.optionGroups || [];
    let groupMaxW = 0;
    const gap = attachedItemGap(node);
    groups.forEach((g) => {
      const w = g.effects.reduce((sum, eff, idx) => sum + attachedItemWidth(node, eff) + (idx > 0 ? gap : 0), 0);
      groupMaxW = Math.max(groupMaxW, w);
    });
    const attachedW = groupMaxW ? 2 + groupMaxW : 0;
    node.mainW = node.kind === 'event' ? EVENT_W : MOTION_W;
    const rowHeight = node.kind === 'motion' ? MOTION_EFFECT_H + 18 : 2 * R_INLINE;
    const rowBlock = node.kind === 'motion' ? rowHeight + 16 : ROW_GROUP;
    node.rowBlock = rowBlock;
    node.rowHeight = rowHeight;
    node.mainH = Math.max(46, groups.length ? 10 + (groups.length - 1) * rowBlock + rowHeight + 10 : 46);
    node.totalW = node.mainW + attachedW;
    node.totalH = node.mainH;
  }

  function layoutAttached(node) {
    node.box = { x: node.x, y: node.y, w: node.mainW, h: node.mainH };
    node.total = { x: node.x, y: node.y, w: node.totalW, h: node.totalH };
    const rowHeight = node.kind === 'motion' ? MOTION_EFFECT_H : 2 * R_INLINE;
    const rowBlock = node.kind === 'motion' ? rowHeight + 16 : ROW_GROUP;
    const gap = attachedItemGap(node);
    (node.optionGroups || []).forEach((group, gi) => {
      const groupCenterY = node.y + 10 + gi * rowBlock + rowHeight / 2;
      group.centerY = groupCenterY;
      let cursorX = node.x + node.mainW + 2;
      group.circles = group.effects.map((eff) => {
        const w = attachedItemWidth(node, eff);
        if (node.kind === 'motion') {
          eff.cx = cursorX + w / 2; eff.cy = groupCenterY; eff.radius = 0;
          eff.box = { x: cursorX, y: groupCenterY - MOTION_EFFECT_H / 2, w, h: MOTION_EFFECT_H };
        } else {
          const cx = cursorX + R_INLINE;
          eff.cx = cx; eff.cy = groupCenterY; eff.radius = R_INLINE;
          eff.box = { x: cursorX, y: groupCenterY - R_INLINE, w, h: 2 * R_INLINE };
        }
        eff.total = eff.box;
        cursorX += w + gap;
        return eff;
      });
    });
  }

  const mainNodes = nodeList.filter((n) => !['gate', 'cond'].includes(n.kind) && !(n.kind === 'effect' && n.inline));
  for (const node of mainNodes) {
    if (node.kind === 'event' || node.kind === 'motion') setParentGeometry(node);
    else if (node.kind === 'effect') {
      node.mainW = node.totalW = 2 * R_STANDALONE;
      node.mainH = node.totalH = 2 * R_STANDALONE;
    } else if (node.kind === 'missing') {
      node.mainW = node.totalW = 128; node.mainH = node.totalH = 42;
    } else if (SOURCE_LABELS[node.kind]) {
      node.mainW = node.totalW = SOURCE_W; node.mainH = node.totalH = SOURCE_H;
    }
  }

  function placeNode(node, x, y) {
    node.x = x; node.y = y;
    if (node.kind === 'event' || node.kind === 'motion') layoutAttached(node);
    else if (node.kind === 'effect') {
      const r = node.mainW / 2;
      node.cx = x + r; node.cy = y + r; node.radius = r;
      node.box = { x, y, w: node.mainW, h: node.mainH };
      node.total = node.box;
    } else {
      node.box = { x, y, w: node.mainW, h: node.mainH };
      node.total = node.box;
    }
  }
  function placeCenter(node, cx, cy) {
    if (node.kind === 'event' || node.kind === 'motion') placeNode(node, cx - node.mainW / 2, cy - node.mainH / 2);
    else if (node.kind === 'effect') {
      const r = node.mainW / 2;
      node.cx = cx; node.cy = cy; node.radius = r;
      node.box = { x: cx - r, y: cy - r, w: node.mainW, h: node.mainH };
      node.total = node.box;
    } else placeNode(node, cx - node.mainW / 2, cy - node.mainH / 2);
  }

  // 节点占用范围：包含右侧选项圆圈、左下角菱形组，避免布局时相互遮盖
  function occSize(node) {
    let leftExt = 0;
    let w = node.totalW || node.mainW || 0;
    let h = node.totalH || node.mainH || 0;
    if (node.diamondGroups && node.diamondGroups.length) {
      const maxAtoms = node.diamondGroups.reduce((m, g) => Math.max(m, g.atoms.length), 1);
      const diaLeft = 2 - DIA_RX - 8;
      const diaRight = 2 + (node.diamondGroups.length - 1) * DIA_COL_GAP + DIA_RX + 8;
      const diaBottom = (node.mainH || 0) + 14 + (maxAtoms - 1) * DIA_GAP + DIA_RY + 12;
      leftExt = Math.min(0, diaLeft);
      w = Math.max(w, diaRight) - leftExt;
      h = Math.max(h, diaBottom);
    }
    return { leftExt, w, h };
  }
  function occupiedBox(node) {
    if (!node.box) return null;
    const size = occSize(node);
    const left = node.box.x + size.leftExt;
    return { x: left, y: node.box.y, w: size.w, h: size.h };
  }
  function boxesOverlap(a, b, pad = 0) {
    return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y;
  }

  let maxMonth = 0;
  (function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value.type === 'date' && value.year && value.month) maxMonth = Math.max(maxMonth, monthIndex(value.year, value.month));
    Object.values(value).forEach(walk);
  })(seed);
  // 时间轴固定覆盖 2502 年 1 月 ~ 2522 年 12 月（内容日期更晚时继续向后延伸）
  const TIMELINE_END_MONTH = monthIndex(2522, 12);
  endMonth = Math.max(2, TIMELINE_END_MONTH, maxMonth + 1);

  const dated = mainNodes.filter((n) => n.dateMonth !== null && n.dateMonth !== undefined);
  const nonTimed = mainNodes.filter((n) => n.dateMonth === null || n.dateMonth === undefined);
  const kindOrder = { edict: 0, diplomacy: 1, action: 2, motion: 3, event: 4, effect: 5, missing: 6 };
  dated.sort((a, b) => (a.dateMonth - b.dateMonth) || ((kindOrder[a.kind] ?? 9) - (kindOrder[b.kind] ?? 9)) || String(a.code).localeCompare(String(b.code)));
  nonTimed.sort((a, b) => ((kindOrder[a.kind] ?? 9) - (kindOrder[b.kind] ?? 9)) || String(a.code).localeCompare(String(b.code)));

  // 布局：非时间区在上，时间轴在下（时间轴容量向下延伸）；占位尺寸包含附带圆圈和菱形组
  let nonTimeBottom = 44;
  if (nonTimed.length) {
    const sizes = nonTimed.map(occSize);
    const maxW = sizes.reduce((m, s) => Math.max(m, s.w), 140);
    const maxH = sizes.reduce((m, s) => Math.max(m, s.h), 46);
    const cols = Math.max(1, Math.min(4, Math.floor(1120 / (maxW + 60)) || 1));
    const colW = maxW + 64;
    // 非时间区上下留出更宽松的行距与上下边距
    const rowH = maxH + 96;
    const nonTimeStartY = 64;
    nonTimed.forEach((node, i) => {
      const size = occSize(node);
      const col = i % cols;
      const row = Math.floor(i / cols);
      const occLeft = 70 + col * colW;
      const y = nonTimeStartY + row * rowH;
      placeNode(node, occLeft - size.leftExt, y);
      nonTimeBottom = Math.max(nonTimeBottom, y + size.h);
    });
  }

  axisY = (nonTimed.length ? nonTimeBottom + 104 : 76);
  laneStartY = axisY + 26;
  const DATED_LANE_GAP = 26;
  const isTimelineManualY = (node) => {
    const pos = manualPositions[node.id];
    if (!pos || node.dateMonth === null || node.dateMonth === undefined) return false;
    const hasX = pos.x !== undefined && pos.x !== null && Number.isFinite(Number(pos.x));
    const hasY = pos.y !== undefined && pos.y !== null && Number.isFinite(Number(pos.y));
    return !hasX && hasY;
  };
  const laneLastRight = [];
  const laneNodes = [];
  dated.forEach((node) => {
    // 已手动上下排布的时间轴节点不再参与自动分道，避免把其它节点挤开或留下空轨道
    if (isTimelineManualY(node)) return;
    const size = occSize(node);
    const rectLeft = tickX(node.dateMonth) - node.mainW / 2;
    const occLeft = rectLeft + size.leftExt;
    const right = occLeft + size.w;
    let lane = 0;
    while (lane < laneLastRight.length && laneLastRight[lane] + 30 > occLeft) lane += 1;
    if (lane === laneLastRight.length) { laneLastRight.push(-Infinity); laneNodes.push([]); }
    laneLastRight[lane] = right;
    laneNodes[lane].push({ node, rectLeft, size });
  });
  // 每条轨道按自身实际占用高度向下排列（不再被全局最高节点撑开）；
  // 带日期的节点可以再被拖到任意纵向位置（manualPositions 的 y-only 记录），横向仍按月对齐
  let laneTop = laneStartY;
  laneNodes.forEach((items) => {
    if (!items.length) return;
    const laneH = items.reduce((m, it) => Math.max(m, it.size.h), 0);
    items.forEach((it) => placeNode(it.node, it.rectLeft, laneTop));
    laneTop += laneH + DATED_LANE_GAP;
  });

  // 手动拖动位置覆盖自动布局（草稿）
  //   { x, y } = 完全自由摆放
  //   { y }    = 时间轴节点只固定纵向位置，横向仍跟随日期月份对齐
  mainNodes.forEach((node) => {
    const pos = manualPositions[node.id];
    if (!pos) return;
    const hasX = pos.x !== undefined && pos.x !== null && Number.isFinite(Number(pos.x));
    const hasY = pos.y !== undefined && pos.y !== null && Number.isFinite(Number(pos.y));
    if (hasX && hasY) {
      placeNode(node, Number(pos.x), Number(pos.y));
    } else if (hasY && node.dateMonth !== null && node.dateMonth !== undefined) {
      const rectLeft = tickX(node.dateMonth) - node.mainW / 2;
      placeNode(node, rectLeft, Math.max(laneStartY, Number(pos.y)));
    }
  });

  function centerOf(node) {
    if (!node.box) return { x: 0, y: 0 };
    return { x: node.box.x + node.box.w / 2, y: node.box.y + node.box.h / 2 };
  }
  function setSmallCenter(node, w, h, cx, cy) {
    node.mainW = w; node.mainH = h;
    node.box = { x: cx - w / 2, y: cy - h / 2, w, h };
    node.total = node.box;
  }

  // 已占位置（主节点 + 右侧圆圈 + 左下菱形组 + 浮动草稿菱形），供与门 / 辅助菱形避让
  const occupied = mainNodes.map((node) => occupiedBox(node)).filter(Boolean).map((b) => ({ ...b }));
  nodeList.forEach((n) => { if (n.isDraftCond && n.box) occupied.push({ ...n.box }); });
  // 时间轴标题 / 月份刻度区域作为避让带，防止与门 / 辅助菱形压住轴文字
  occupied.push({ x: -10000, y: axisY - 40, w: 20000, h: 58 });

  function findFreeCenter(idealX, idealY, w, h, margin = 8) {
    const minX = w / 2 + 12;
    const minY = h / 2 + 12;
    const rings = [0, 22, 38, 56, 78, 104, 134, 168, 210, 258, 314, 380];
    const dirs = 24;
    const tryPoint = (x, y) => {
      const cx = Math.max(minX, x);
      const cy = Math.max(minY, y);
      const box = { x: cx - w / 2, y: cy - h / 2, w, h };
      if (occupied.some((o) => boxesOverlap(box, o, margin))) return null;
      return { x: cx, y: cy, box };
    };
    for (const radius of rings) {
      if (radius === 0) {
        const hit = tryPoint(idealX, idealY);
        if (hit) return hit;
      } else {
        for (let i = 0; i < dirs; i += 1) {
          const ang = (Math.PI * 2 * i) / dirs;
          const hit = tryPoint(idealX + Math.cos(ang) * radius, idealY + Math.sin(ang) * radius);
          if (hit) return hit;
        }
      }
    }
    const fallback = { x: Math.max(minX, idealX), y: Math.max(minY, idealY) };
    return { ...fallback, box: { x: fallback.x - w / 2, y: fallback.y - h / 2, w, h } };
  }
  function placeAvoiding(node, idealX, idealY, w, h) {
    const spot = findFreeCenter(idealX, idealY, w, h, 8);
    setSmallCenter(node, w, h, spot.x, spot.y);
    occupied.push({ ...spot.box });
    return spot;
  }

  for (const gate of gateNodes) {
    const target = gate.target;
    const tc = centerOf(target);
    const inputs = edges.filter((e) => e.to === gate && e.from.kind !== 'cond');
    let ax = 0; let ay = 0; let count = 0;
    inputs.forEach((e) => {
      if (!e.from.box) return;
      const c = centerOf(e.from); ax += c.x; ay += c.y; count += 1;
    });
    let gx = count ? tc.x + (ax / count - tc.x) * 0.46 : tc.x - 64;
    let gy = count ? tc.y + (ay / count - tc.y) * 0.46 : tc.y - 30;
    if (Math.hypot(gx - tc.x, gy - tc.y) < 36) gx = tc.x - 58;
    if (Math.hypot(gx - tc.x, gy - tc.y) < 36) gy = tc.y - 42;
    placeAvoiding(gate, gx, gy, GATE_W, GATE_H);
  }

  const condByOwner = new Map();
  condNodes.forEach((node) => {
    if (!node.owner) return;
    if (!condByOwner.has(node.owner)) condByOwner.set(node.owner, []);
    condByOwner.get(node.owner).push(node);
  });
  condByOwner.forEach((list, owner) => {
    if (owner.kind === 'gate') {
      list.forEach((node, i) => {
        const idealY = owner.box.y + owner.box.h / 2 + (i - (list.length - 1) / 2) * 20;
        placeAvoiding(node, owner.box.x - 24, idealY, DIA_RX * 2, DIA_RY * 2);
      });
    } else {
      const b = owner.box;
      list.forEach((node, i) => {
        placeAvoiding(node, b.x - 4 - i * 28, b.y + b.h + 14, DIA_RX * 2, DIA_RY * 2);
      });
    }
  });

  // 派生与门 / 辅助菱形的手动拖动位置
  [...gateNodes, ...condNodes].forEach((node) => {
    const pos = manualPositions[node.id];
    if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) return;
    if (node.isDraftGate) return;
    const w = node.mainW || GATE_W; const h = node.mainH || GATE_H;
    setSmallCenter(node, w, h, Number(pos.x) + w / 2, Number(pos.y) + h / 2);
  });

  /* ───────────── 范围 ───────────── */

  let maxRight = tickX(endMonth) + 90;
  let maxBottom = laneStartY + 80;
  nodeList.forEach((n) => {
    const b = occupiedBox(n) || n.box;
    if (!b) return;
    maxRight = Math.max(maxRight, b.x + b.w + 36);
    maxBottom = Math.max(maxBottom, b.y + b.h + 46);
  });
  baseW = Math.ceil(maxRight);
  baseH = Math.ceil(maxBottom);

  /* ───────────── 详情数据 ───────────── */
  function addDetail(id, badge, title, sections) {
    details.set(id, { badge, title, sections: sections.filter(Boolean) });
  }
  function section(label, lines) {
    const list = (Array.isArray(lines) ? lines : [lines]).filter((x) => x !== undefined && x !== null && x !== '');
    return list.length || label ? { label, lines: list } : null;
  }
  function effectModsText(def) {
    const mods = arr(def.mods).map((m) => `${m.target} ${Number(m.value) > 0 ? '+' : ''}${m.value}`);
    return mods.length ? mods.join(' · ') : '';
  }
  function nodeDetail(node) {
    if (node.kind === 'event') {
      const def = node.def;
      const sections = [];
      if (def.text) sections.push(section('文本', [def.text]));
      sections.push(section('触发条件（组间任一满足；组内全部满足）', groupLines(node.triggerGroups)));
      if (node.vetoGroups.length) sections.push(section('否决条件（满足则事件不触发）', groupLines(node.vetoGroups)));
      const d = [];
      d.push(`延迟：${def.delayMonths || 0} 月`);
      d.push(`选择方式：${def.selection === 'multi' ? '多选' : '单选'}`);
      for (const src of node.externalSources) d.push(`可由 ${SOURCE_LABELS[src.kind]} ${src.code} 触发`);
      sections.push(section('设置', d));
      const optLines = [];
      arr(def.options).forEach((opt, oi) => {
        const cond = arr(opt.conditions).length ? `（条件${opt.conditionMode === 'any' ? '任一' : '全部'}：${opt.conditions.map(describeCondition).join(opt.conditionMode === 'any' ? ' 或 ' : ' 且 ')}）` : '';
        const effs = arr(opt.effects).map((eff) => eff.name || eff.code).join('、');
        optLines.push(`选项 ${oi + 1}：${opt.text || ''}${cond}${effs ? ` → ${effs}` : ''}`);
      });
      sections.push(section('选项', optLines));
      return { badge: '事件', title: `${node.name}${node.name !== node.code ? `（${node.code}）` : ''}`, sections };
    }
    if (node.kind === 'effect') {
      const def = node.def;
      const sections = [];
      if (node.inline) sections.push(section('类型', [`${node.parentKind === 'event' ? '事件' : '动议'}内嵌效果 · ${node.parent.name} · ${node.optionText}`]));
      else sections.push(section('类型', ['独立效果']));
      if (!node.inline) {
        sections.push(section('触发条件（组间任一；组内全部）', def.manual ? ['仅手动'] : groupLines(node.triggerGroups)));
      }
      if (node.vetoGroups.length) sections.push(section(node.inline ? '否决条件（满足则阻止该效果生效）' : '否决条件（满足则阻止效果触发/生效）', groupLines(node.vetoGroups)));
      if (node.endGroups.length) sections.push(section('取消条件（生效后满足则取消）', groupLines(node.endGroups)));
      const cfg = [];
      if (def.months !== undefined) cfg.push(`期限：${def.months} 月`);
      if (def.months !== undefined && def.months === 0) cfg.push('（0 = 永久）');
      if (def.months !== undefined && def.months < 0) cfg.push('（负数 = 持续）');
      if (node.inline) {
        if (def.target) cfg.push(`目标：${def.target}`);
        if (def.value !== undefined) cfg.push(`数值：${def.value > 0 ? '+' : ''}${def.value}`);
      } else if (effectModsText(def)) cfg.push(`修正：${effectModsText(def)}`);
      sections.push(section('效果参数', cfg));
      return { badge: node.inline ? (node.parentKind === 'motion' ? '动议效果' : '事件效果') : '效果', title: `${node.name}${node.name !== node.code ? `（${node.code}）` : ''}`, sections };
    }
    if (node.kind === 'motion') {
      const def = node.def;
      const sections = [];
      if (def.text) sections.push(section('文本', [def.text]));
      const cfg = [];
      if (def.kind) cfg.push(`类型：${def.kind}`);
      cfg.push(`倒计时：${def.countdown || '∞'} 月`);
      cfg.push(`延迟：${def.delayMonths || 0} 月`);
      sections.push(section('设置', cfg));
      sections.push(section('触发条件（全部满足）', groupLines(node.triggerGroups)));
      const optLines = arr(def.options).map((opt, oi) => `选项 ${oi + 1}：${opt.text || ''}${arr(opt.effects).length ? ` → ${opt.effects.map((e) => e.name || e.code).join('、')}` : ''}`);
      if (arr(def.expiryEffects).length) optLines.push(`过期效果：${def.expiryEffects.map((e) => e.name || e.code).join('、')}`);
      sections.push(section('选项与效果', optLines));
      return { badge: '动议', title: `${node.name}${node.name !== node.code ? `（${node.code}）` : ''}`, sections };
    }
    if (SOURCE_LABELS[node.kind]) {
      const def = node.def;
      const sections = [];
      if (def.text) sections.push(section('文本', [def.text]));
      const cfg = [];
      if (def.tag) cfg.push(`类别：${def.tag}`);
      if (def.category) cfg.push(`分类：${def.category}`);
      if (def.target) cfg.push(`对象：${def.target}`);
      if (def.months) cfg.push(`耗时：${def.months} 月`);
      if (def.eventCode) cfg.push(`触发事件：${def.eventCode}`);
      sections.push(section('来源信息', cfg));
      if (arr(def.visible).length) sections.push(section('显示条件（全部满足）', def.visible.map(describeCondition)));
      if (arr(def.exec).length) sections.push(section(node.kind === 'edict' ? '颁布条件（全部满足）' : node.kind === 'diplomacy' ? '出使条件（全部满足）' : '发起条件（全部满足）', def.exec.map(describeCondition)));
      return { badge: SOURCE_LABELS[node.kind], title: `${node.name}${node.name !== node.code ? `（${node.code}）` : ''}`, sections };
    }
    if (node.kind === 'gate') {
      const txt = node.gateKind === 'and'
        ? '必要条件（与门）：连接到本节点的多个条件必须全部满足，之后才满足目标的一部分触发条件。'
        : node.gateKind === 'veto'
          ? '否决与门：连接到本节点的多个条件全部满足时，目标被否决（X）。'
          : '取消与门：连接到本节点的多个条件全部满足时，目标效果被取消（X）。';
      return { badge: '与门', title: node.gateKind === 'and' ? '必要条件汇合' : node.gateKind === 'veto' ? '否决汇合' : '取消汇合', sections: [section('', [txt])] };
    }
    if (node.kind === 'cond') {
      return { badge: '小条件', title: shortCondition(node.cond) || '小条件', sections: [section('条件', [describeCondition(node.cond)]), section('说明', ['菱形只是条件标记；同一列竖向排列=同时满足（且），不同列横向排列=任一满足（或）。'])] };
    }
    if (node.kind === 'missing') {
      return { badge: '警告', title: `缺失引用 ${node.refKind}:${node.code}`, sections: [section('说明', [`有条件的类型是 ${node.condType}，但找不到代号为 ${node.code} 的${node.refKind}。请检查内容。`])] };
    }
    return { badge: '', title: node.name || node.code || '', sections: [] };
  }

  for (const node of nodeList) {
    if (['event', 'effect', 'motion', 'edict', 'diplomacy', 'action', 'gate', 'cond', 'missing'].includes(node.kind)) {
      if (!details.has(`node:${node.id}`)) addDetail(`node:${node.id}`, ...Object.values(nodeDetail(node)).slice(0, 3));
      if (['event', 'effect', 'motion', 'edict', 'diplomacy', 'action', 'gate', 'cond'].includes(node.kind)) {
        detailTargets.set(`node:${node.id}`, node);
      }
    }
  }

  /* ───────────── SVG 渲染 ───────────── */

  /* 正交走线：先横向走大部分路程 → 小圆角转竖直 → 到达目标纵坐标 → 小圆角 → 短横向进入目标。
     目标左侧 / 右侧 / 上下方会自动选择合适入口；多条线进入同一目标时分散入口与短横线位置。 */
  const CORNER_R = 10;
  const incomingByTarget = new Map();
  edges.forEach((edge) => {
    if (!edge.from?.box || !edge.to?.box) return;
    const list = incomingByTarget.get(edge.to.id) || [];
    list.push(edge);
    incomingByTarget.set(edge.to.id, list);
  });
  incomingByTarget.forEach((list, targetId) => {
    const target = nodes.get(targetId);
    const tb = target.box;
    list.sort((a, b) => (centerOf(a.from).y - centerOf(b.from).y) || (centerOf(a.from).x - centerOf(b.from).x));
    list.forEach((edge, index) => {
      const frac = (index + 1) / (list.length + 1);
      edge.slotIndex = index;
      edge.slotCount = list.length;
      if (target.kind === 'effect' || target.kind === 'cond' || target.kind === 'gate') {
        edge.anchorY = centerOf(target).y;
        edge.anchorX = centerOf(target).x;
      } else {
        edge.anchorY = tb.y + tb.h * (0.2 + 0.6 * frac);
        edge.anchorX = tb.x + tb.w * (0.22 + 0.56 * frac);
      }
    });
  });

  function sourceExitPoint(edge) {
    const from = edge.from;
    if (from.kind === 'motion') {
      return { x: from.box.x + MOTION_RECT_W + MOTION_R, y: from.box.y + from.box.h / 2 };
    }
    if (SOURCE_LABELS[from.kind]) {
      return { x: from.box.x + SOURCE_RECT_W + SOURCE_TIP_W, y: from.box.y + from.box.h / 2 };
    }
    if (from.kind === 'event' && from.optionGroups && from.optionGroups.length) {
      return { x: from.box.x + from.box.w, y: from.box.y + from.box.h - 4 };
    }
    return { x: from.box.x + from.box.w, y: from.box.y + from.box.h / 2 };
  }

  function routePoints(edge) {
    const from = edge.from;
    const to = edge.to;
    const p1 = sourceExitPoint(edge);
    const tb = to.box;
    const ty = edge.anchorY ?? centerOf(to).y;
    const pt = (x, y) => ({ x, y });
    let anchor;
    let points;

    if (tb.x >= p1.x + 14) {
      // 目标在右侧：横 → 竖 → 短横进入目标左侧
      anchor = { x: tb.x, y: ty };
      const stub = 14 + (edge.slotIndex % 4) * 6;
      let bendX = tb.x - stub;
      if (bendX < p1.x + 10) bendX = p1.x + 10;
      points = [p1, pt(bendX, p1.y), pt(bendX, anchor.y), anchor];
    } else if (tb.x + tb.w <= p1.x - 2) {
      // 目标在左侧：从右侧出口先竖直，再横向进入目标右侧
      anchor = { x: tb.x + tb.w, y: ty };
      points = [p1, pt(p1.x, anchor.y), anchor];
    } else if (tb.y >= from.box.y + from.box.h - 1) {
      // 水平范围重叠、目标在下方：短横分开后竖直进入目标上侧
      const ax = edge.anchorX ?? p1.x;
      anchor = { x: Math.min(tb.x + tb.w - 10, Math.max(tb.x + 10, ax)), y: tb.y };
      points = [p1, pt(anchor.x, p1.y), anchor];
    } else if (tb.y + tb.h <= from.box.y + 1) {
      // 目标在上方：短横分开后竖直进入目标下侧
      const ax = edge.anchorX ?? p1.x;
      anchor = { x: Math.min(tb.x + tb.w - 10, Math.max(tb.x + 10, ax)), y: tb.y + tb.h };
      points = [p1, pt(anchor.x, p1.y), anchor];
    } else {
      anchor = { x: tb.x + tb.w, y: ty };
      points = [p1, pt(p1.x, anchor.y), anchor];
    }

    const cleaned = [];
    points.forEach((p) => {
      const last = cleaned[cleaned.length - 1];
      if (!last || Math.abs(last.x - p.x) > 0.5 || Math.abs(last.y - p.y) > 0.5) cleaned.push(p);
    });
    return cleaned;
  }

  function roundedPolyline(points, radius = CORNER_R) {
    if (points.length < 2) return '';
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 1; i < points.length - 1; i += 1) {
      const prev = points[i - 1]; const cur = points[i]; const next = points[i + 1];
      const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const d2 = Math.hypot(next.x - cur.x, next.y - cur.y);
      if (d1 < 0.01 || d2 < 0.01) { d += ` L ${cur.x.toFixed(1)} ${cur.y.toFixed(1)}`; continue; }
      const r = Math.min(radius, d1 / 2, d2 / 2);
      const inP = { x: cur.x + (prev.x - cur.x) * r / d1, y: cur.y + (prev.y - cur.y) * r / d1 };
      const outP = { x: cur.x + (next.x - cur.x) * r / d2, y: cur.y + (next.y - cur.y) * r / d2 };
      d += ` L ${inP.x.toFixed(1)} ${inP.y.toFixed(1)} Q ${cur.x.toFixed(1)} ${cur.y.toFixed(1)} ${outP.x.toFixed(1)} ${outP.y.toFixed(1)}`;
    }
    const last = points[points.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  function polylineMidpoint(points) {
    if (points.length === 1) return points[0];
    let total = 0;
    for (let i = 1; i < points.length; i += 1) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    let remain = total / 2;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]; const b = points[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (remain <= len) {
        const t = len ? remain / len : 0;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      remain -= len;
    }
    return points[points.length - 1];
  }

  function edgeGeometry(edge) {
    const points = routePoints(edge);
    return { d: roundedPolyline(points, CORNER_R), mid: polylineMidpoint(points), points };
  }


  function diamondMarkup(cx, cy, detailId, theme = '', nodeId = '', extraAttrs = '') {
    const pts = `${cx},${cy - DIA_RY} ${cx + DIA_RX},${cy} ${cx},${cy + DIA_RY} ${cx - DIA_RX},${cy}`;
    const nodeAttr = nodeId ? ` data-node="${esc(nodeId)}"` : '';
    return `<g class="node-cond ${theme}" data-detail="${esc(detailId)}"${nodeAttr}${extraAttrs}><polygon class="dia" points="${pts}"/></g>`;
  }

  function renderDiamondCluster(node) {
    if (!node.diamondGroups || !node.diamondGroups.length || !node.box) return '';
    let html = '';
    const baseX = node.box.x + 2;
    const baseY = node.box.y + node.box.h + 14;
    const colX = (gi) => baseX + gi * DIA_COL_GAP;
    // 同组（且）：同一列竖向排列，并用灰线上下相连
    node.diamondGroups.forEach((group, gi) => {
      if (group.atoms.length > 1) {
        const x = colX(gi);
        const y2 = baseY + (group.atoms.length - 1) * DIA_GAP;
        html += `<line class="dia-link" x1="${x}" y1="${baseY}" x2="${x}" y2="${y2}"/>`;
      }
    });
    // 组间（或）：不同列横向排列，并用灰线左右相连
    if (node.diamondGroups.length > 1) {
      html += `<line class="dia-link" x1="${colX(0)}" y1="${baseY}" x2="${colX(node.diamondGroups.length - 1)}" y2="${baseY}"/>`;
    }
    node.diamondGroups.forEach((group, gi) => {
      group.atoms.forEach((cond, ai) => {
        const id = `diamond:${node.id}:${gi}:${ai}`;
        detailTargets.set(id, { kind: 'cond', cond, ownerNode: node });
        addDetail(id, '小条件', shortCondition(cond) || '小条件', [
          section('条件', [describeCondition(cond)]),
          section('说明', [`属于 ${node.name} 的${node.diamondGroups.length > 1 ? `第 ${gi + 1} 组（组间任一满足）` : '触发条件'}；${group.atoms.length > 1 ? '同组竖向排列=同时满足' : ''}`]),
        ]);
        const gIndex = Number.isInteger(group.groupIndex) ? group.groupIndex : gi;
        html += diamondMarkup(colX(gi), baseY + ai * DIA_GAP, id, '', '', ` data-cond-drag="${esc(id)}" data-col-owner="${esc(node.id)}" data-col-index="${gi}" data-group-index="${gIndex}"`);
      });
    });
    return html;
  }

  function renderEffectCircle(eff) {
    const cx = eff.cx ?? (eff.box.x + eff.box.w / 2);
    const cy = eff.cy ?? (eff.box.y + eff.box.h / 2);
    const r = eff.radius ?? R_INLINE;
    const lines = wrapText(eff.name, 4, 2);
    return `<g class="node-effect ${eff.inline ? 'inline' : ''}" data-detail="node:${esc(eff.id)}" data-node="${esc(eff.id)}">
      <title>${esc(eff.name)}</title>
      <circle cx="${cx}" cy="${cy}" r="${r}"/>
      <text class="node-text" x="${cx}" y="${cy - (lines.length - 1) * 5.5 + 3.5}">${tspanLines(lines, cx, cy - (lines.length - 1) * 5.5 + 3.5, 11)}</text>
    </g>`;
  }

  // 动议效果：左侧半圆 + 右侧矩形（融合成一个形状），名字写在矩形内
  function renderMotionEffect(eff) {
    const b = eff.box;
    const r = b.h / 2;
    const cxText = b.x + r + (b.w - r) / 2;
    const cy = b.y + b.h / 2;
    const lines = wrapText(eff.name, 5, 2);
    const d = `M ${b.x + r} ${b.y} L ${b.x + b.w} ${b.y} L ${b.x + b.w} ${b.y + b.h} L ${b.x + r} ${b.y + b.h} A ${r} ${r} 0 0 1 ${b.x + r} ${b.y} Z`;
    return `<g class="node-effect inline motion-effect" data-detail="node:${esc(eff.id)}" data-node="${esc(eff.id)}">
      <title>${esc(eff.name)}</title>
      <path class="motion-effect-shape" d="${d}"/>
      <text class="node-text" x="${cxText}" y="${cy - (lines.length - 1) * 5.5 + 3.5}">${tspanLines(lines, cxText, cy - (lines.length - 1) * 5.5 + 3.5, 11)}</text>
    </g>`;
  }

  function renderEffectNode(eff) {
    if (eff.inline && eff.parentKind === 'motion') return renderMotionEffect(eff);
    return renderEffectCircle(eff);
  }

  function renderNode(node) {
    if (node.kind === 'event') {
      const b = node.box;
      const lines = wrapText(node.name, 8, 2);
      let html = `<g class="node-event" data-detail="node:${esc(node.id)}" data-node="${esc(node.id)}"><title>${esc(node.name)}</title>
        <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="3"/>
        <text class="node-text" x="${b.x + b.w / 2}" y="${b.y + b.h / 2 - (lines.length - 1) * 6 + 4}">${tspanLines(lines, b.x + b.w / 2, b.y + b.h / 2 - (lines.length - 1) * 6 + 4, 13)}</text>
      </g>`;
      (node.optionGroups || []).forEach((group) => {
        const cy = group.centerY;
        html += `<line class="attach-line" data-parent="${esc(node.id)}" x1="${b.x + b.w}" y1="${cy}" x2="${group.circles[0].cx - R_INLINE}" y2="${cy}"/>`;
        group.circles.forEach((eff) => { html += renderEffectNode(eff); });
      });
      return html + renderDiamondCluster(node);
    }
    if (node.kind === 'motion') {
      const b = node.box; const cy = b.y + b.h / 2;
      const top = cy - MOTION_R; const bottom = cy + MOTION_R;
      const lines = wrapText(node.name, 7, 1);
      const sub = `${node.def.kind || '动议'} · ${node.code}`;
      const shapeRight = b.x + MOTION_RECT_W + MOTION_R;
      let html = `<g class="node-motion" data-detail="node:${esc(node.id)}" data-node="${esc(node.id)}"><title>${esc(node.name)}</title>
        <path class="motion-shape" d="M ${b.x} ${top} L ${b.x + MOTION_RECT_W} ${top} A ${MOTION_R} ${MOTION_R} 0 0 1 ${b.x + MOTION_RECT_W} ${bottom} L ${b.x} ${bottom} Z"/>
        <text class="node-text" x="${b.x + MOTION_RECT_W / 2}" y="${cy - 2}" text-anchor="middle">${esc(lines[0])}</text>
        <text class="node-sub" x="${b.x + MOTION_RECT_W / 2}" y="${cy + 11}" text-anchor="middle">${esc(sub)}</text>
      </g>`;
      (node.optionGroups || []).forEach((group) => {
        const gy = group.centerY;
        html += `<line class="attach-line" data-parent="${esc(node.id)}" x1="${shapeRight}" y1="${gy}" x2="${group.circles[0].cx - R_INLINE}" y2="${gy}"/>`;
        group.circles.forEach((eff) => { html += renderEffectNode(eff); });
      });
      return html + renderDiamondCluster(node);
    }
    if (node.kind === 'effect') return renderEffectNode(node) + renderDiamondCluster(node);
    if (SOURCE_LABELS[node.kind]) {
      const b = node.box; const cy = b.y + b.h / 2;
      const lines = wrapText(node.name, 6, 1);
      const label = SOURCE_LABELS[node.kind];
      const tipX = b.x + SOURCE_RECT_W + SOURCE_TIP_W;
      return `<g class="node-source ${node.kind}" data-detail="node:${esc(node.id)}" data-node="${esc(node.id)}"><title>${esc(`${label} · ${node.name}`)}</title>
        <path class="source-shape" d="M ${b.x} ${b.y + 5} L ${b.x + SOURCE_RECT_W} ${b.y + 5} L ${tipX} ${cy} L ${b.x + SOURCE_RECT_W} ${b.y + b.h - 5} L ${b.x} ${b.y + b.h - 5} Z"/>
        <text class="node-text" x="${b.x + SOURCE_RECT_W / 2}" y="${cy - 2}" text-anchor="middle">${esc(lines[0])}</text>
        <text class="node-sub" x="${b.x + SOURCE_RECT_W / 2}" y="${cy + 11}" text-anchor="middle">${esc(`${label} · ${node.code}`)}</text>
      </g>`;
    }
    if (node.kind === 'gate') {
      const b = node.box;
      return `<g class="node-gate" data-detail="node:${esc(node.id)}" data-node="${esc(node.id)}"><title>与</title>
        <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="8"/>
        <text x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + 3.5}">与</text>
      </g>`;
    }
    if (node.kind === 'cond') {
      const b = node.box;
      return diamondMarkup(b.x + b.w / 2, b.y + b.h / 2, `node:${node.id}`, node.theme === 'red' ? 'red' : node.theme === 'orange' ? 'orange' : 'blue', node.id);
    }
    if (node.kind === 'missing') {
      const b = node.box;
      return `<g class="node-missing" data-detail="node:${esc(node.id)}" data-node="${esc(node.id)}"><title>${esc(nodeTitleShort(node))}</title>
        <rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="3"/>
        <text class="node-sub" x="${b.x + 8}" y="${b.y + 18}">缺失</text>
        <text class="node-text" x="${b.x + 8}" y="${b.y + 33}" style="font-size:10px">${esc(`${node.refKind}:${node.code}`)}</text>
      </g>`;
    }
    return '';
  }
  function nodeTitleShort(node) { return node.name || node.code || ''; }

  /* ───────────── 渲染字符串 ───────────── */

  const defs = `<defs>
    <marker id="arrow-normal" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a9a49a"/></marker>
    <marker id="arrow-veto" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a9a49a"/></marker>
    <marker id="arrow-cancel" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a9a49a"/></marker>
    <marker id="arrow-normal-on" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#a56d18"/></marker>
    <marker id="arrow-veto-on" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#b34a3f"/></marker>
    <marker id="arrow-cancel-on" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#c07828"/></marker>
  </defs>`;

  let bg = '';
  bg += `<rect x="0" y="0" width="${baseW}" height="${baseH}" fill="transparent"/>`;
  // 上方：非时间区
  if (nonTimed.length) {
    bg += `<rect x="0" y="16" width="${baseW}" height="${Math.max(40, axisY - 64)}" fill="rgba(120, 105, 80, 0.045)"/>`;
    bg += `<line class="tl-grid" x1="22" y1="${axisY - 50}" x2="${baseW - 22}" y2="${axisY - 50}"/>`;
    bg += `<text class="zone-label" x="26" y="32">非时间区 · 无日期条件（位于上方）</text>`;
  }
  // 下方：横向时间轴，容量向下延伸
  bg += `<rect x="0" y="${axisY - 46}" width="${baseW}" height="${Math.max(60, baseH - axisY + 40)}" fill="rgba(255, 252, 245, 0.42)"/>`;
  bg += `<text class="zone-label" x="26" y="${axisY - 30}">时间轴 · 固定从 2502 年 1 月开始，越早越靠左；容量向下延伸</text>`;
  bg += `<line class="tl-line" x1="${tickX(0)}" y1="${axisY}" x2="${tickX(endMonth)}" y2="${axisY}"/>`;
  const gridBottom = Math.max(axisY + 40, baseH - 18);
  for (let mi = 0; mi <= endMonth; mi += 1) {
    const x = tickX(mi);
    bg += `<line class="tl-tick" x1="${x}" y1="${axisY - 5}" x2="${x}" y2="${axisY + 5}"/>`;
    bg += `<text class="tl-label" x="${x}" y="${axisY - 12}">${esc(monthLabel(mi))}</text>`;
    bg += `<line class="tl-grid" x1="${x}" y1="${axisY + 8}" x2="${x}" y2="${gridBottom}"/>`;
  }

  const edgeMarkupList = [];
  const edgeKeyCounts = new Map();
  edges.forEach((edge) => {
    if (!edge.from?.box || !edge.to?.box) return;
    const { d, mid } = edgeGeometry(edge);
    const kindKey = edge.kind === 'veto' ? 'veto' : edge.kind === 'cancel' ? 'cancel' : 'normal';
    const markerDefault = `url(#arrow-${kindKey})`;
    const markerActive = `url(#arrow-${kindKey}-on)`;
    const tip = edge.kind === 'veto' ? '否决' : edge.kind === 'cancel' ? '取消' : (edge.label || '');
    const fromName = edge.from.name || edge.from.code || edge.from.id;
    const toName = edge.to.name || edge.to.code || edge.to.id;
    const kindDesc = kindKey === 'veto'
      ? '否决 / 阻止（红色 ×）'
      : kindKey === 'cancel'
        ? '取消（橙色 ×）'
        : '条件 / 因果连线（普通箭头）';
    const readDesc = kindKey === 'veto'
      ? '前者否决后者：目标事件不会发生，或目标效果不会生效 / 被阻止。'
      : kindKey === 'cancel'
        ? '前者取消后者：目标效果已生效后，满足该条件会将其撤下并回退修正。'
        : '普通箭头直接指向目标时为充分条件之一（OR）；多箭头汇入「与」门时为必要条件（AND）。';
    const baseKey = `${edge.from.id}->${edge.to.id}:${kindKey}`;
    const occ = edgeKeyCounts.get(baseKey) || 0;
    edgeKeyCounts.set(baseKey, occ + 1);
    const edgeKey = `${baseKey}:${occ}`;
    const detailId = `edge:${edgeKey}`;
    edge.detailId = detailId;
    edgeByDetailId.set(detailId, edge);
    addDetail(detailId, '连线', `${fromName} → ${toName}`, [
      section('方向', [`${fromName}  →  ${toName}`]),
      section('类型', [kindDesc]),
      section('条件 / 说明', edge.detail ? [edge.detail] : [edge.label || '（无附加说明）']),
      section('读法', [readDesc]),
    ]);
    let inner = `<title>${esc(tip || '连线')}</title><path class="edge-hit" d="${d}"/><path class="edge-path" d="${d}" data-default-marker="${markerDefault}" data-active-marker="${markerActive}" marker-end="${markerDefault}"/>`;
    if (edge.kind !== 'normal') {
      inner += `<g class="x-mark"><circle cx="${mid.x}" cy="${mid.y}" r="8"/><text x="${mid.x}" y="${mid.y + 1}">×</text></g>`;
    }
    const markup = `<g class="edge-group path-${kindKey}" data-key="${esc(detailId)}" data-edge-key="${esc(edgeKey)}" data-detail="${esc(detailId)}" data-from="${esc(edge.from.id)}" data-to="${esc(edge.to.id)}" data-kind="${kindKey}">${inner}</g>`;
    edgeMarkupList.push({ key: detailId, html: markup, sig: markup });
  });

  const defsMarkup = defs.replace('<defs>', '<defs data-key="__defs">');
  const bgMarkup = `<g data-key="__bg__">${bg}</g>`;
  const items = [
    { key: '__defs', html: defsMarkup, sig: defsMarkup },
    { key: '__bg__', html: bgMarkup, sig: bgMarkup },
    ...edgeMarkupList,
  ];
  const liveCacheKeys = new Set();
  nodeList.forEach((node) => {
    if (node.kind === 'effect' && node.inline) return;
    if (!node.box) return;
    const html = renderNode(node);
    if (!html) return;
    liveCacheKeys.add(node.id);
    const cached = nodeItemCache.get(node.id);
    if (cached && cached.source === html) {
      items.push(...cached.items);
      return;
    }
    svgParser.innerHTML = html;
    let attachIdx = 0;
    let diaLinkIdx = 0;
    let miscIdx = 0;
    const parsedItems = Array.from(svgParser.children).map((el) => {
      let key;
      if (el.tagName.toLowerCase() === 'g' && el.getAttribute('data-node')) key = `node:${el.getAttribute('data-node')}`;
      else if (el.getAttribute('data-detail')) key = `detail:${el.getAttribute('data-detail')}`;
      else if (el.classList.contains('attach-line')) key = `attach:${node.id}:${attachIdx++}`;
      else if (el.classList.contains('dia-link')) key = `dialink:${node.id}:${diaLinkIdx++}`;
      else key = `part:${node.id}:${miscIdx++}`;
      el.setAttribute('data-key', key);
      const markup = el.outerHTML;
      return { key, html: markup, sig: markup };
    });
    nodeItemCache.set(node.id, { source: html, items: parsedItems });
    items.push(...parsedItems);
  });
  Array.from(nodeItemCache.keys()).forEach((key) => {
    if (!liveCacheKeys.has(key)) nodeItemCache.delete(key);
  });
  return items;
  }

  const EMPTY_STATE_HTML = '<b>画布是空的</b>从左侧拖入事件 / 效果 / 动议等元素开始编辑，或先在 <code>dev.html</code> 工作台编辑并发布种子。<br>所有修改会自动保存为本地草稿，点顶部「导出 JS」下载种子并覆盖 <code>content/ekf-content.js</code>。';
  function computeGraphEmpty() {
    return !seed.events.length && !seed.effects.length && !seed.motions.length && !seed.edicts.length
      && !seed.diplomacy.length && !seed.actions.length && !draftGates.length && !draftConds.length;
  }
  function updateEmptyState(isEmpty) {
    setHidden(emptyEl, !isEmpty);
    setHidden(svg, isEmpty);
    if (isEmpty) {
      if (emptyEl.getAttribute('data-mode') !== 'empty') {
        emptyEl.innerHTML = EMPTY_STATE_HTML;
        emptyEl.setAttribute('data-mode', 'empty');
      }
    } else {
      emptyEl.setAttribute('data-mode', 'full');
    }
  }
  function reconcileSvgItems(items) {
    const oldManaged = new Map();
    Array.from(svg.children).forEach((ch) => {
      const key = ch.getAttribute('data-key');
      if (key) oldManaged.set(key, ch);
    });
    const freshEls = new Map();
    const toCreate = items.filter((item) => {
      const old = oldManaged.get(item.key);
      return !old || svgNodeSigs.get(old) !== item.sig;
    });
    if (toCreate.length) {
      svgParser.innerHTML = toCreate.map((item) => item.html).join('');
      const created = Array.from(svgParser.children);
      if (created.length === toCreate.length) {
        toCreate.forEach((item, index) => freshEls.set(item, created[index]));
      } else {
        toCreate.forEach((item) => {
          svgParser.innerHTML = item.html;
          const el = svgParser.firstElementChild || svgParser;
          freshEls.set(item, el === svgParser ? document.createElementNS(SVG_NS, 'g') : el);
        });
      }
    }
    const used = new Set();
    let cursor = svg.firstChild;
    items.forEach((item) => {
      const isFresh = freshEls.has(item);
      const el = isFresh ? freshEls.get(item) : oldManaged.get(item.key);
      if (!el) return;
      if (isFresh) svgNodeSigs.set(el, item.sig);
      used.add(el);
      if (el === cursor) cursor = cursor.nextSibling;
      else svg.insertBefore(el, cursor);
    });
    oldManaged.forEach((el) => {
      if (!used.has(el) && el.parentNode === svg) svg.removeChild(el);
    });
  }

  /* ───────────── 详情面板交互 ───────────── */

  const detailEl = document.getElementById('detail');
  const detailBadge = document.getElementById('detail-badge');
  const detailTitle = document.getElementById('detail-title');
  const detailBody = document.getElementById('detail-body');
  let selectedEls = [];
  let activeDetailId = null;
  let selectionState = null;
  // 详情面板始终贴在顶栏（含展开的完整图例）下方，避免遮住导出 / 清除草稿 / 缩放按钮
  function syncDetailTop() {
    if (!topBarEl) return;
    const bottom = Math.round(topBarEl.getBoundingClientRect().bottom);
    detailEl.style.top = `${Math.max(8, bottom + 8)}px`;
  }
  syncDetailTop();
  if (topBarEl) {
    if (window.ResizeObserver) new ResizeObserver(syncDetailTop).observe(topBarEl);
    window.addEventListener('resize', syncDetailTop);
  }

  function renderDetailBody(sections) {
    return sections.map((sec) => {
      const label = sec.label ? `<div class="d-label">${esc(sec.label)}</div>` : '';
      const lines = (sec.lines || []).map((line) => {
        const cls = /^组 \d+/.test(line) ? 'd-line d-cond' : 'd-line';
        return `<p class="${cls}">${esc(line)}</p>`;
      }).join('');
      return label + lines;
    }).join('');
  }
  function openDetail(id, opts = {}) {
    const data = details.get(id);
    if (!data) return false;
    activeDetailId = id;
    detailBadge.textContent = data.badge || '';
    detailTitle.textContent = data.title || '';
    detailBody.innerHTML = `<div data-detail-sections="1">${renderDetailBody(data.sections)}</div><div data-detail-editor="1">${renderEditorForDetail(id)}</div>`;
    setHidden(detailEl, false);
    detailBody.scrollTop = opts.scrollTop !== undefined ? (Number(opts.scrollTop) || 0) : 0;
    return true;
  }
  function clearEdgeHighlight() {
    applyEdgeHighlightSet(null);
  }
  function relatedSetFor(nodeId) {
    const node = nodes.get(nodeId);
    const related = new Set();
    if (!node) return related;
    related.add(node.id);
    if (node.kind === 'event' || node.kind === 'motion') {
      for (const n of nodeList) {
        if (n.kind === 'effect' && n.inline && n.parent === node) related.add(n.id);
      }
    }
    if (node.kind === 'effect' && node.inline && node.parent) related.add(node.parent.id);
    // 经过与门的相关线也一起高亮（双向追踪与门）
    let changed = true;
    while (changed) {
      changed = false;
      edges.forEach((edge) => {
        if (edge.from.kind === 'gate' && related.has(edge.to.id) && !related.has(edge.from.id)) { related.add(edge.from.id); changed = true; }
        if (edge.to.kind === 'gate' && related.has(edge.from.id) && !related.has(edge.to.id)) { related.add(edge.to.id); changed = true; }
      });
    }
    return related;
  }
  function applyEdgeHighlightSet(related) {
    const hasAny = Boolean(related && related.size);
    svg.classList.toggle('has-selection', hasAny);
    svg.querySelectorAll('.edge-group').forEach((group) => {
      const active = hasAny && (related.has(group.dataset.from) || related.has(group.dataset.to));
      group.classList.toggle('is-active', active);
      const path = group.querySelector('.edge-path');
      if (path) {
        const nextMarker = active ? path.dataset.activeMarker : path.dataset.defaultMarker;
        if (nextMarker && path.getAttribute('marker-end') !== nextMarker) path.setAttribute('marker-end', nextMarker);
      }
    });
    svg.querySelectorAll('.attach-line').forEach((line) => {
      line.classList.toggle('is-active', hasAny && related.has(line.dataset.parent));
    });
  }
  function applyEdgeHighlight(nodeId) {
    applyEdgeHighlightSet(relatedSetFor(nodeId));
  }
  function clearSelectedEls() {
    selectedEls.forEach((el) => el.classList.remove('is-selected'));
    selectedEls = [];
  }
  function elementsForNodeIds(nodeIds) {
    return [...svg.querySelectorAll('[data-node]')].filter((el) => nodeIds.has(el.getAttribute('data-node')));
  }
  function closeDetail() {
    setHidden(detailEl, true);
    activeDetailId = null;
    selectionState = null;
    clearEdgeHighlight();
    clearSelectedEls();
  }
  svg.addEventListener('click', (event) => {
    if (performance.now() < suppressClickUntil) return;
    if (pendingLink) {
      const nodeEl = event.target.closest?.('[data-node]');
      if (nodeEl) completeConnection(pendingLink, nodeEl.getAttribute('data-node'));
      else clearPendingLink();
      return;
    }
    const target = event.target.closest?.('[data-detail]');
    if (!target) { closeDetail(); return; }
    const id = target.getAttribute('data-detail');
    if (!openDetail(id)) return;
    clearSelectedEls();

    if (target.classList.contains('edge-group')) {
      selectionState = { type: 'edge', detailId: id, fromId: target.dataset.from, toId: target.dataset.to };
      reapplySelectionState();
      return;
    }

    const nodeId = target.getAttribute('data-node');
    selectionState = { type: 'node', detailId: id, nodeId: nodeId || null, targetDetail: id };
    selectedEls = [target];
    target.classList.add('is-selected');
    if (nodeId) applyEdgeHighlight(nodeId);
    else clearEdgeHighlight();
  });
  document.getElementById('detail-close')?.addEventListener('click', closeDetail);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeDetail(); });

  /* ───────────── 缩放 ───────────── */

  const viewport = document.getElementById('viewport');
  let scale = 1;
  const zoomLabel = document.getElementById('zoom-label');
  function applyScale() {
    svg.setAttribute('width', Math.round(baseW * scale));
    svg.setAttribute('height', Math.round(baseH * scale));
    if (zoomLabel) zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  }
  function setScale(next) { scale = clamp(next, 0.35, 2); applyScale(); }
  // 默认按 100% 显示，不自动缩小适配窗口；时间轴较长时直接在画布内左右滚动查看
  scale = 1;
  applyScale();
  document.getElementById('zoom-in')?.addEventListener('click', () => setScale(scale * 1.15));
  document.getElementById('zoom-out')?.addEventListener('click', () => setScale(scale / 1.15));
  document.getElementById('zoom-reset')?.addEventListener('click', () => setScale(1));

  /* ───────────── 编辑模式：草稿、属性、拖拽、侧边栏、导出 ───────────── */

  let pendingLink = null;
  let dragState = null;
  let dragPayload = null;
  let suppressClickUntil = 0;

  function uniqueUid(prefix) {
    return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  }
  function uniqueCode(prefix, used) {
    const set = new Set(used);
    let n = 1;
    while (set.has(`${prefix}${n}`)) n += 1;
    return `${prefix}${n}`;
  }
  function ensureArray(obj, key) {
    if (!Array.isArray(obj[key])) obj[key] = [];
    return obj[key];
  }
  function cancelSaveTimer() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  }
  function buildDraftEnvelope(nextRevision) {
    return {
      schemaVersion: DRAFT_SCHEMA_VERSION,
      revision: nextRevision,
      writerId: WRITER_ID,
      updatedAt: Date.now(),
      baseSeedHash: baseSeedHash || currentSeedHash,
      content: seed,
      manualPositions,
      draftGates,
      draftConds,
    };
  }
  function saveDraft(opts = {}) {
    if (quarantineState && !opts.allowDuringQuarantine) {
      dirty = true;
      updateDraftStatus();
      renderNotices();
      return { ok: false, quarantined: true, error: new Error('草稿处于隔离保护中，未自动覆盖原存储') };
    }
    cancelSaveTimer();
    const rd = safeGetItem(localStorage, DRAFT_KEY);
    if (!rd.ok) {
      lastSaveError = rd.error;
      dirty = true;
      updateDraftStatus();
      renderNotices();
      return { ok: false, error: rd.error };
    }
    const existingRaw = rd.value;
    let existingRev = 0;
    if (typeof existingRaw === 'string' && existingRaw) {
      try {
        const parsedExisting = JSON.parse(existingRaw);
        if (isPlainObject(parsedExisting)) {
          existingRev = Number(parsedExisting.revision) > 0 ? Number(parsedExisting.revision) : 0;
        }
      } catch { /* 外部原始字符串无法解析时不阻断显式写入，但下方外部变更检查会保护本地未确认覆盖 */ }
    }
    if (!opts.force && existingRaw !== lastSeenRawFromStorage) {
      let existingCleared = existingRaw === null;
      if (typeof existingRaw === 'string' && existingRaw) {
        try { const pe = JSON.parse(existingRaw); if (pe && pe.cleared === true) existingCleared = true; } catch { /* ignore */ }
      }
      dirty = true;
      lastSaveError = null;
      const conflictReason = existingCleared
        ? '另一标签页已清除本地草稿，已中止自动覆盖（本地修改仍保留在当前页面内存中）'
        : '存储中的草稿已被另一标签页写入或更新（含外部旧版无 revision 写入），已中止自动覆盖';
      multiTabConflict = {
        incomingRaw: existingRaw,
        incomingRevision: existingRev,
        isTombstone: existingCleared,
        reason: conflictReason,
      };
      updateDraftStatus();
      renderNotices();
      return { ok: false, conflict: true, error: new Error(conflictReason) };
    }
    const nextRevision = Math.max(lastKnownRevision, existingRev) + 1;
    const env = buildDraftEnvelope(nextRevision);
    let raw;
    try { raw = JSON.stringify(env); }
    catch (error) {
      lastSaveError = error;
      dirty = true;
      updateDraftStatus();
      renderNotices();
      return { ok: false, error };
    }
    const wr = safeSetItem(localStorage, DRAFT_KEY, raw);
    if (!wr.ok) {
      lastSaveError = wr.error;
      dirty = true;
      updateDraftStatus();
      renderNotices();
      return { ok: false, error: wr.error };
    }
    lastKnownRevision = nextRevision;
    lastSeenRawFromStorage = raw;
    lastSavedAt = env.updatedAt;
    lastSaveError = null;
    dirty = false;
    hasDraftInMemory = true;
    legacyDraftNotice = false;
    lastStatusOverride = '';
    if (multiTabConflict) multiTabConflict = null;
    updateDraftStatus();
    renderNotices();
    return { ok: true, revision: nextRevision, envelope: env };
  }
  function scheduleDraftSave() {
    dirty = true;
    lastStatusOverride = '';
    cancelSaveTimer();
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (dirty) saveDraft();
    }, DRAFT_SAVE_DEBOUNCE);
    updateDraftStatus();
  }
  function ensureDraftSaveScheduled() {
    if (dirty && !saveTimer) {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        if (dirty) saveDraft();
      }, DRAFT_SAVE_DEBOUNCE);
    }
    updateDraftStatus();
  }
  function flushDraft(opts = {}) {
    cancelSaveTimer();
    if (dirty || (opts.retryFailed !== false && lastSaveError)) return saveDraft(opts);
    return { ok: true, skipped: true };
  }
  function commitStructure(id = activeDetailId) {
    saveDraft();
    refreshView({ detailId: id, rebuildDetail: true, preserveFocus: true });
  }

  function focusElementSignature(el) {
    if (!el || !el.tagName) return '';
    const attrs = ['data-prop', 'data-cond-field', 'data-eff-field', 'data-opt-field', 'data-mod-field', 'data-opt-mode', 'data-action', 'data-opt-idx', 'data-mod-i'];
    return `${el.tagName}|${el.type || ''}|` + attrs.map((a) => `${a}=${el.getAttribute(a) || ''}`).join('|');
  }
  function captureEditorFocus() {
    const active = document.activeElement;
    if (!active || !detailBody.contains(active)) return null;
    const all = [...detailBody.querySelectorAll('input, select, textarea, button')];
    const sig = focusElementSignature(active);
    const sameSig = all.filter((el) => focusElementSignature(el) === sig);
    let start = null; let end = null;
    try { if (typeof active.selectionStart === 'number') { start = active.selectionStart; end = active.selectionEnd; } } catch { /* number input */ }
    return { sig, sigIndex: sameSig.indexOf(active), ordinal: all.indexOf(active), start, end };
  }
  function restoreEditorFocus(info) {
    if (!info) return;
    const all = [...detailBody.querySelectorAll('input, select, textarea, button')];
    let target = all.filter((el) => focusElementSignature(el) === info.sig)[info.sigIndex] || null;
    if (!target && info.ordinal >= 0 && info.ordinal < all.length) target = all[info.ordinal];
    if (!target) return;
    try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch { return; } }
    if (info.start !== null) {
      try { target.setSelectionRange(Math.min(info.start, String(target.value).length), Math.min(info.end, String(target.value).length)); } catch { /* ignore */ }
    }
  }
  function reapplySelectionState() {
    if (!selectionState) { selectedEls = []; clearEdgeHighlight(); return; }
    if (selectionState.type === 'edge') {
      let group = [...svg.querySelectorAll('.edge-group')].find((g) => g.getAttribute('data-detail') === selectionState.detailId) || null;
      if (!group) group = [...svg.querySelectorAll('.edge-group')].find((g) => g.dataset.from === selectionState.fromId && g.dataset.to === selectionState.toId) || null;
      const fromId = selectionState.fromId;
      const toId = selectionState.toId;
      const related = new Set([...relatedSetFor(fromId), ...relatedSetFor(toId), fromId, toId]);
      applyEdgeHighlightSet(related);
      const endpointIds = new Set([fromId, toId]);
      [fromId, toId].forEach((nid) => {
        const n = nodes.get(nid);
        if (n && n.kind === 'effect' && n.inline && n.parent) endpointIds.add(n.parent.id);
      });
      selectedEls = [...(group ? [group] : []), ...elementsForNodeIds(endpointIds)];
      selectedEls.forEach((el) => el.classList.add('is-selected'));
      return;
    }
    const el = [...svg.querySelectorAll('[data-detail]')].find((g) => g.getAttribute('data-detail') === selectionState.targetDetail) || null;
    clearSelectedEls();
    selectedEls = el ? [el] : [];
    selectedEls.forEach((item) => item.classList.add('is-selected'));
    if (selectionState.nodeId && nodes.has(selectionState.nodeId)) applyEdgeHighlight(selectionState.nodeId);
    else clearEdgeHighlight();
  }
  function refreshView(target = activeDetailId, extra = {}) {
    const opts = (target && typeof target === 'object') ? { ...target } : { ...extra, detailId: target };
    const prevActiveId = activeDetailId;
    const nextId = opts.detailId !== undefined ? opts.detailId : prevActiveId;
    const vpLeft = viewport.scrollLeft;
    const vpTop = viewport.scrollTop;
    const detailScroll = detailBody ? detailBody.scrollTop : 0;
    const focusInfo = opts.rebuildDetail !== false && opts.preserveFocus !== false ? captureEditorFocus() : null;

    const items = buildGraphModel();
    reconcileSvgItems(items);
    svg.setAttribute('viewBox', `0 0 ${baseW} ${baseH}`);
    applyScale();
    updateEmptyState(computeGraphEmpty());

    if (nextId === null || nextId === undefined) {
      closeDetail();
    } else if (details.has(nextId)) {
      if (opts.rebuildDetail === false) {
        activeDetailId = nextId;
        const data = details.get(nextId);
        detailBadge.textContent = data.badge || '';
        detailTitle.textContent = data.title || '';
        const secEl = detailBody.querySelector('[data-detail-sections]');
        if (secEl) {
          secEl.innerHTML = renderDetailBody(data.sections);
          detailBody.scrollTop = detailScroll;
        } else {
          openDetail(nextId, { scrollTop: detailScroll });
        }
        setHidden(detailEl, false);
      } else {
        openDetail(nextId, { scrollTop: nextId === prevActiveId ? detailScroll : 0 });
      }
    } else {
      closeDetail();
    }

    reapplySelectionState();
    if (opts.rebuildDetail !== false && focusInfo) restoreEditorFocus(focusInfo);
    viewport.scrollLeft = vpLeft;
    viewport.scrollTop = vpTop;
  }
  function clientToSvg(clientX, clientY) {
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    return pt.matrixTransform(ctm.inverse());
  }

  // 属性编辑表单
  function inputRow(label, prop, value, type = 'text', extra = '') {
    if (type === 'textarea') {
      return `<div class="editor__row"><label>${esc(label)}</label><textarea data-prop="${prop}">${esc(value ?? '')}</textarea></div>`;
    }
    return `<div class="editor__row"><label>${esc(label)}</label><input type="${type}" data-prop="${prop}" value="${esc(value ?? '')}" ${extra}></div>`;
  }
  function selectRow(label, prop, value, options, extra = '') {
    return `<div class="editor__row"><label>${esc(label)}</label><select data-prop="${prop}" ${extra}>${options.map(([v, t]) => `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  }
  function checkboxRow(label, prop, checked) {
    return `<div class="editor__row"><label class="editor__inline"><input type="checkbox" data-prop="${prop}" ${checked ? 'checked' : ''}> ${esc(label)}</label></div>`;
  }

  const COND_TYPE_OPTIONS = [
    ['date', '日期到达'], ['status', '帝国状态达标'], ['satisfaction', '满意度达标'],
    ['eventDone', '事件已完成'], ['eventFired', '事件已触发'], ['eventOption', '事件选项已选'],
    ['effectActive', '效果存在'], ['effectCancelled', '效果已取消'],
    ['motionActive', '动议出现'], ['motionResolved', '动议已解决'], ['motionExpired', '动议已过期'],
    ['edictIssued', '诏令已颁布'], ['actionLaunched', '行动已发起'], ['actionActive', '行动进行中'], ['actionDone', '行动已完成'],
  ];
  const TIER_OPTIONS = Array.from({ length: 7 }, (_, i) => [i, TIER_NAMES[i] ?? String(i)]);
  const STATUS_TARGET_OPTIONS = [['treasury', '财政'], ['army', '军事'], ['diplomacy', '外交'], ['development', '帝国发展'], ['factions', '利益集团满意程度']];
  const SAT_TARGET_OPTIONS = [['*electors', '选帝侯委员会'], ['reikland', '瑞克领议会'], ['altdorf', '阿尔道夫议会'], ['cults', '各教派'], ['army', '瑞克领军队'], ['people', '帝国人民支持'], ['merchants', '帝国商人支持']];
  function allEffectCodes() {
    const codes = [];
    const add = (c) => { if (c && !codes.includes(c)) codes.push(c); };
    seed.effects.forEach((e) => add(e && e.code));
    seed.events.forEach((ev) => arr(ev.options).forEach((opt) => arr(opt.effects).forEach((e) => add(e && e.code))));
    seed.motions.forEach((m) => {
      arr(m.options).forEach((opt) => arr(opt.effects).forEach((e) => add(e && e.code)));
      arr(m.expiryEffects).forEach((e) => add(e && e.code));
    });
    return codes;
  }
  function withCurrentOption(options, value) {
    const opts = options.map(([v, t]) => [v, t]);
    if (value !== undefined && value !== null && value !== '' && !opts.some(([v]) => v === value)) opts.unshift([value, `${value}（当前不存在）`]);
    if (!opts.length) opts.push(['', '（暂无）']);
    return opts;
  }
  function resetCondForType(cond, type) {
    Object.keys(cond).forEach((key) => { if (key !== 'type') delete cond[key]; });
    cond.type = type;
    if (type === 'date') { cond.year = START_YEAR; cond.month = START_MONTH + 5; }
    else if (type === 'status') { cond.target = 'treasury'; cond.op = '>='; cond.tier = 3; }
    else if (type === 'satisfaction') { cond.target = 'reikland'; cond.op = '>='; cond.tier = 3; }
    else if (type === 'eventDone' || type === 'eventFired') { cond.code = seed.events[0]?.code || ''; }
    else if (type === 'eventOption') { cond.code = seed.events[0]?.code || ''; cond.option = 0; }
    else if (type === 'effectActive' || type === 'effectCancelled') { cond.code = allEffectCodes()[0] || ''; }
    else if (type === 'motionActive' || type === 'motionResolved' || type === 'motionExpired') { cond.code = seed.motions[0]?.code || ''; }
    else if (type === 'edictIssued') { cond.code = seed.edicts[0]?.code || ''; }
    else if (type === 'actionLaunched' || type === 'actionActive' || type === 'actionDone') { cond.code = seed.actions[0]?.code || ''; }
  }
  /* ───────────── 可视化嵌套编辑器（对齐 dev.html 工作台） ───────────── */

  const EFFECT_TRIGGER_OPTIONS = [['now', '立即'], ...COND_TYPE_OPTIONS];
  const EDITOR_ELECTORS = [
    ['reikland', '瑞克领'], ['middenland', '米登兰'], ['talabecland', '塔贝克兰'], ['stirland', '斯特兰'], ['averland', '阿维兰'],
    ['wissenland', '维森兰'], ['ostermark', '奥斯特马克'], ['hochland', '霍克领'], ['nordland', '诺德领'], ['ostland', '奥斯特领'],
  ];
  const editRefs = new Map();
  let editRefSeq = 0;
  function regEditRef(obj) { editRefSeq += 1; editRefs.set(editRefSeq, obj); return editRefSeq; }
  function getEditRef(id) { return editRefs.get(Number(id)); }
  function resetEditRefs() { editRefs.clear(); editRefSeq = 0; }
  function isGroupArray(value) { return Array.isArray(value) && value.every((g) => Array.isArray(g)); }
  function ensureGroupsOn(def, key, legacyKey = null) {
    if (!isGroupArray(def[key])) {
      const legacyRaw = legacyKey && def[legacyKey] ? (Array.isArray(def[legacyKey]) ? def[legacyKey] : [def[legacyKey]]) : [];
      def[key] = normGroups(def[key], legacyRaw);
    }
    if (legacyKey && legacyKey in def) delete def[legacyKey];
    return def[key];
  }
  function ensureFlatOn(def, key) {
    if (!Array.isArray(def[key])) def[key] = [];
    return def[key];
  }
  function ensureEffectTriggerGroups(def) {
    if (def.manual) {
      if (!isGroupArray(def.triggerGroups)) {
        const legacy = def.trigger && def.trigger.type !== 'manual' ? [def.trigger] : [];
        def.triggerGroups = legacy.length ? [legacy] : [];
      }
      if ('trigger' in def) delete def.trigger;
      return def.triggerGroups;
    }
    return ensureGroupsOn(def, 'triggerGroups', 'trigger');
  }
  function targetOptionsHtml(selected) {
    const groups = [
      { label: '帝国状态', items: [['empire:treasury', '财政'], ['empire:army', '军事'], ['empire:diplomacy', '外交'], ['empire:development', '帝国发展'], ['empire:factions', '利益集团满意程度']] },
      {
        label: '利益集团满意度',
        items: [['group:*electors', '选帝侯委员会（全体）'], ...Object.entries(GROUP_LABELS).map(([id, name]) => [`group:${id}`, name])],
      },
      { label: '选帝侯忠诚度', items: [...EDITOR_ELECTORS.map(([id, name]) => [`loyalty:${id}`, name]), ['loyalty:all', '全体选帝侯']] },
    ];
    const army = arr(seed.armyUnits);
    if (army.length) {
      groups.push({
        label: '瑞克领军队编制',
        items: army.flatMap((unit) => [
          [`army:${unit.uid}:combat`, `${unit.code} ${unit.name} · 战斗力`],
          [`army:${unit.uid}:strength`, `${unit.code} ${unit.name} · 编制等级`],
          [`army:${unit.uid}:training`, `${unit.code} ${unit.name} · 训练等级`],
        ]),
      });
    }
    const ally = arr(seed.allyUnits);
    if (ally.length) {
      groups.push({
        label: '盟友军队编制',
        items: ally.flatMap((unit) => [
          [`ally:${unit.uid}:combat`, `${unit.code} ${unit.name} · 战斗力`],
          [`ally:${unit.uid}:difficulty`, `${unit.code} ${unit.name} · 难度`],
        ]),
      });
    }
    const known = new Set();
    groups.forEach((g) => g.items.forEach(([v]) => known.add(v)));
    let html = '';
    if (selected && !known.has(selected)) html += `<option value="${esc(selected)}" selected>${esc(selected)}（当前值）</option>`;
    html += groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('');
    return html;
  }
  function newCondForMode(mode) {
    if (mode === 'effectTrigger') return { type: 'date', year: START_YEAR, month: START_MONTH + 1 };
    if (mode === 'veto' || mode === 'end') return { type: 'status', target: 'treasury', op: '>=', tier: 3 };
    return { type: 'status', target: 'treasury', op: '>=', tier: 3 };
  }
  function newInlineEffectDef(code) {
    return { uid: uniqueUid('x'), code, name: '新效果', months: 0, target: 'empire:treasury', value: 1, vetoGroups: [], endGroups: [] };
  }
  function nextInlineCode(parentCode, mode = 'opt') {
    const base = parentCode || 'EVENT';
    const used = new Set(allEffectCodes());
    if (mode === 'exp') {
      let n = 1;
      while (used.has(`${base}#exp${n}`)) n += 1;
      return `${base}#exp${n}`;
    }
    let n = 1;
    while (used.has(`${base}#${n}`)) n += 1;
    return `${base}#${n}`;
  }
  function ensureOptionShape(opt) {
    if (!opt || typeof opt !== 'object') return opt;
    if (!opt.uid) opt.uid = uniqueUid('o');
    if (!Array.isArray(opt.conditions)) opt.conditions = [];
    if (opt.conditionMode !== 'any' && opt.conditionMode !== 'all') opt.conditionMode = 'all';
    if (!Array.isArray(opt.effects)) opt.effects = [];
    return opt;
  }
  function ensureStandaloneMods(def) {
    if (!Array.isArray(def.mods) || !def.mods.length) def.mods = [{ target: 'empire:treasury', value: 1 }];
    return def.mods;
  }
  // 手动位置里带 x 的表示完全自由摆放；只有 y 的记录是时间轴上的纵向排布，改日期时保留
  function dropFreePosition(id) {
    const pos = manualPositions[id];
    if (pos && pos.x !== undefined && pos.x !== null) delete manualPositions[id];
  }
  function clearManualForCond(cond) {
    seed.events.forEach((ev) => { if (eventTriggerGroups(ev).some((g) => g.includes(cond))) dropFreePosition(`event:${ev.code}`); });
    seed.effects.forEach((ef) => { if (effectTriggerGroups(ef).some((g) => g.includes(cond))) dropFreePosition(`effect:${ef.code}`); });
    seed.motions.forEach((m) => { if (motionGroups(m).some((g) => g.includes(cond))) dropFreePosition(`motion:${m.code}`); });
  }

  // 内嵌效果定位 / 解绑（保留原 code，避免效果引用断链）
  function locateInlineRaw(raw) {
    for (const ev of seed.events) {
      const opts = arr(ev.options);
      for (let oi = 0; oi < opts.length; oi += 1) {
        if (arr(opts[oi] && opts[oi].effects).includes(raw)) return { parentKind: 'event', parentDef: ev, optionIndex: oi, raw };
      }
    }
    for (const m of seed.motions) {
      const opts = arr(m.options);
      for (let oi = 0; oi < opts.length; oi += 1) {
        if (arr(opts[oi] && opts[oi].effects).includes(raw)) return { parentKind: 'motion', parentDef: m, optionIndex: oi, raw };
      }
      if (arr(m.expiryEffects).includes(raw)) return { parentKind: 'motion', parentDef: m, optionIndex: 'exp', raw };
    }
    return null;
  }
  function detachInlineRaw(raw) {
    const loc = locateInlineRaw(raw);
    if (!loc) return null;
    if (loc.optionIndex === 'exp') {
      const list = arr(loc.parentDef.expiryEffects);
      const i = list.indexOf(raw);
      if (i >= 0) list.splice(i, 1);
    } else {
      const list = arr(loc.parentDef.options[loc.optionIndex] && loc.parentDef.options[loc.optionIndex].effects);
      const i = list.indexOf(raw);
      if (i >= 0) list.splice(i, 1);
    }
    return loc;
  }
  function unbindRawInline(raw, opts = {}) {
    const loc = detachInlineRaw(raw);
    const mods = Array.isArray(raw.mods) && raw.mods.length
      ? raw.mods.map((m) => ({ target: String(m.target || 'empire:treasury'), value: Number(m.value) || 0 }))
      : [{ target: raw.target || 'empire:treasury', value: Number(raw.value) || 0 }];
    let code = raw.code || '';
    const used = allEffectCodes();
    if (!code || used.includes(code)) code = uniqueCode('FX_', used);
    const uidTaken = raw.uid && seed.effects.some((e) => e.uid === raw.uid);
    const def = {
      uid: raw.uid && !uidTaken ? raw.uid : uniqueUid('d'),
      code, name: raw.name || code,
      months: Number.isFinite(Number(raw.months)) ? Number(raw.months) : 0,
      delayMonths: Math.max(0, Math.floor(Number(raw.delayMonths) || 0)),
      manual: false,
      triggerGroups: isGroupArray(raw.triggerGroups) ? cloneData(raw.triggerGroups) : [],
      vetoGroups: isGroupArray(raw.vetoGroups) ? cloneData(raw.vetoGroups) : [],
      endGroups: normGroups(raw.endGroups, raw.end ? [raw.end] : []).map((g) => cloneData(g)),
      mods,
    };
    if (opts.dateMonth !== undefined && opts.dateMonth !== null) addDateToDef('effect', def, opts.dateMonth);
    seed.effects.push(def);
    delete manualPositions[`effect:${code}`];
    if (opts.pos) manualPositions[`effect:${code}`] = { x: opts.pos.x, y: opts.pos.y };
    void loc;
    return def;
  }

  function renderCondArgs(cond, ref, type) {
    const ct = (field, extra = '') => `data-condref="${ref}" data-cond-field="${field}"${extra}`;
    const sel = (field, value, options, extra = '') => `<select class="ce-input" ${ct(field, extra)}>${options.map(([v, t]) => `<option value="${esc(v)}" ${String(value) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    if (type === 'date') {
      return `<div class="ce-inline-fields"><label class="ce-inline-field"><span>年</span><input class="ce-input" type="number" min="2400" max="2800" step="1" ${ct('year')} value="${esc(cond.year ?? START_YEAR)}"></label><label class="ce-inline-field"><span>月</span><input class="ce-input" type="number" min="1" max="12" step="1" ${ct('month')} value="${esc(cond.month ?? START_MONTH)}"></label></div>`;
    }
    if (type === 'status') {
      return `<div class="ce-inline-fields">${sel('target', cond.target ?? 'treasury', STATUS_TARGET_OPTIONS)}${sel('op', cond.op ?? '>=', [['>=', '≥'], ['<=', '≤']])}${sel('tier', cond.tier ?? 3, TIER_OPTIONS, ' data-num="1"')}</div>`;
    }
    if (type === 'satisfaction') {
      return `<div class="ce-inline-fields">${sel('target', cond.target ?? 'reikland', SAT_TARGET_OPTIONS)}${sel('op', cond.op ?? '>=', [['>=', '≥'], ['<=', '≤']])}${sel('tier', cond.tier ?? 3, TIER_OPTIONS, ' data-num="1"')}</div>`;
    }
    if (type === 'eventDone' || type === 'eventFired' || type === 'eventOption') {
      const evOpts = withCurrentOption(seed.events.map((ev) => [ev.code, `${ev.code}${ev.name ? ` · ${ev.name}` : ''}`]), cond.code);
      let html = sel('code', cond.code || '', evOpts);
      if (type === 'eventOption') {
        const ev = seed.events.find((x) => x.code === cond.code);
        const opts = ev && Array.isArray(ev.options) && ev.options.length
          ? ev.options.map((o, i) => [i, `${i + 1} · ${o.text || '选项'}`])
          : [[Number(cond.option) || 0, `选项 ${(Number(cond.option) || 0) + 1}`]];
        html += sel('option', Number(cond.option) || 0, opts, ' data-num="1"');
      }
      return `<div class="ce-inline-fields">${html}</div>`;
    }
    if (type === 'effectActive' || type === 'effectCancelled') {
      return `<div class="ce-inline-fields">${sel('code', cond.code || '', withCurrentOption(allEffectCodes().map((c) => [c, c]), cond.code))}</div>`;
    }
    if (type === 'motionActive' || type === 'motionResolved' || type === 'motionExpired') {
      return `<div class="ce-inline-fields">${sel('code', cond.code || '', withCurrentOption(seed.motions.map((m) => [m.code, `${m.code}${m.name ? ` · ${m.name}` : ''}`]), cond.code))}</div>`;
    }
    if (type === 'edictIssued') {
      return `<div class="ce-inline-fields">${sel('code', cond.code || '', withCurrentOption(seed.edicts.map((m) => [m.code, `${m.code}${m.name ? ` · ${m.name}` : ''}`]), cond.code))}</div>`;
    }
    if (type === 'actionLaunched' || type === 'actionActive' || type === 'actionDone') {
      return `<div class="ce-inline-fields">${sel('code', cond.code || '', withCurrentOption(seed.actions.map((m) => [m.code, `${m.code}${m.name ? ` · ${m.name}` : ''}`]), cond.code))}</div>`;
    }
    if (type === 'now' || type === 'manual') return '<div class="ce-help">无需参数</div>';
    return '<div class="ce-help">未知条件类型：保留原样</div>';
  }

  function renderCondRow(cond, types, opts = {}) {
    const ref = regEditRef(cond);
    const type = cond.type || 'date';
    const typeOpts = types.some(([v]) => v === type) ? types : [[type, type], ...types];
    const listAttr = opts.listRef ? ` data-list="${opts.listRef}"` : '';
    const giAttr = opts.gi === undefined || opts.gi === null ? '' : ` data-gi="${opts.gi}"`;
    const ciAttr = opts.ci === undefined || opts.ci === null ? '' : ` data-ci="${opts.ci}"`;
    let html = `<div class="cond-row" data-condref="${ref}"><div class="cond-row__head"><select class="ce-input ce-cond-type" data-condref="${ref}" data-cond-field="__type">${typeOpts.map(([v, t]) => `<option value="${esc(v)}" ${v === type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
    if (opts.allowRemove !== false && opts.listRef) {
      html += `<button type="button" class="ce-x" title="删除此条件" data-action="remove-cond" data-condref="${ref}"${listAttr}${giAttr}${ciAttr}>×</button>`;
    }
    html += `</div><div class="cond-row__args">${renderCondArgs(cond, ref, type)}</div>`;
    if (opts.allowMove !== false && opts.listRef && opts.gi !== undefined && opts.gi !== null) {
      const moves = [];
      if (opts.gi > 0) moves.push(`<button type="button" class="ce-mini" data-action="merge-cond"${listAttr} data-gi="${opts.gi}"${ciAttr} title="移入上一组，与该组条件同时满足（且）">↖ 并入上一组</button>`);
      moves.push(`<button type="button" class="ce-mini" data-action="split-cond"${listAttr} data-gi="${opts.gi}"${ciAttr} title="拆成单独一组，与其它组任一满足（或）">↘ 另起一组</button>`);
      html += `<div class="cond-row__moves">${moves.join('')}</div>`;
    }
    html += '</div>';
    return html;
  }

  function renderGroupedEditor(title, groups, types, opts = {}) {
    const listRef = regEditRef(groups);
    const mode = opts.mode || 'normal';
    let html = `<div class="ce-card"><div class="ce-card__head"><b>${esc(title)}</b><button type="button" class="ce-btn" data-action="add-group" data-list="${listRef}" data-mode="${esc(mode)}">+ 添加条件组（或）</button></div>`;
    html += `<div class="ce-help">${esc(opts.help || '组内全部满足（且）；组与组之间满足任意一组（或）。')}</div>`;
    if (!groups.length) html += '<div class="ce-empty">暂无（不限制）</div>';
    groups.forEach((group, gi) => {
      html += `<div class="ce-group"><div class="ce-group__head"><span>条件组 ${gi + 1}</span><button type="button" class="ce-x ce-group-del" data-action="del-group" data-list="${listRef}" data-gi="${gi}">删除本组</button></div>`;
      if (!group.length) html += '<div class="ce-empty">空组（不参与判定）</div>';
      group.forEach((cond, ci) => { html += renderCondRow(cond, types, { listRef, gi, ci, mode, allowRemove: true, allowMove: true }); });
      html += `<button type="button" class="ce-mini ce-add-cond" data-action="add-cond" data-list="${listRef}" data-gi="${gi}" data-mode="${esc(mode)}">+ 同组添加条件（且）</button></div>`;
    });
    html += '</div>';
    return html;
  }

  function renderFlatListEditor(title, list, types, opts = {}) {
    const listRef = regEditRef(list);
    const mode = opts.mode || 'normal';
    let html = `<div class="ce-card"><div class="ce-card__head"><b>${esc(title)}</b><button type="button" class="ce-btn" data-action="add-flat" data-list="${listRef}" data-mode="${esc(mode)}">+ 添加条件</button></div>`;
    if (opts.help) html += `<div class="ce-help">${esc(opts.help)}</div>`;
    if (!list.length) html += '<div class="ce-empty">暂无</div>';
    list.forEach((cond, ci) => { html += renderCondRow(cond, types, { listRef, gi: null, ci, mode, allowRemove: true, allowMove: false }); });
    html += '</div>';
    return html;
  }
  function renderCondEditor(target) {
    const cond = target.cond || {};
    let html = '<div class="editor" data-editor-node="cond"><div class="editor__title">编辑条件</div>';
    html += `<div class="ce-card ce-card--sub">${renderCondRow(cond, COND_TYPE_OPTIONS, { listRef: null, gi: null, ci: null, allowRemove: false, allowMove: false })}</div>`;
    html += '<div class="editor__note">修改会立即写入草稿并刷新画布。日期条件让节点定位在时间轴上；把节点拖到时间轴附近松手会吸附到月份刻度并改写日期，拖到别处则自由摆放（日期不变）。</div>';
    html += '<div class="editor__actions"><button type="button" class="danger" data-action="delete-node">删除此条件</button></div></div>';
    return html;
  }

  function renderInlineEffectCard(eff, optionLabel) {
    const ref = regEditRef(eff);
    const vetoGroups = ensureGroupsOn(eff, 'vetoGroups');
    const endGroups = ensureGroupsOn(eff, 'endGroups', 'end');
    let html = `<div class="ce-eff"><div class="ce-eff__head"><b>${esc(eff.name || eff.code || '效果')}</b><span class="ce-eff__code">${esc(eff.code || '')}</span><span class="ce-eff__opt">${esc(optionLabel || '')}</span></div>`;
    html += `<label class="ce-field"><span>代号（全局唯一）</span><input class="ce-input" type="text" data-effref="${ref}" data-eff-field="code" value="${esc(eff.code ?? '')}"></label>`;
    html += `<div class="ce-grid2"><label class="ce-field"><span>名称</span><input class="ce-input" type="text" data-effref="${ref}" data-eff-field="name" value="${esc(eff.name ?? '')}"></label>`;
    html += `<label class="ce-field"><span>期限（月，0=永久，负=持续）</span><input class="ce-input" type="number" step="1" data-effref="${ref}" data-eff-field="months" value="${esc(eff.months ?? 0)}"></label></div>`;
    html += `<label class="ce-field"><span>修正目标</span><select class="ce-input" data-effref="${ref}" data-eff-field="target">${targetOptionsHtml(eff.target ?? 'empire:treasury')}</select></label>`;
    html += `<label class="ce-field"><span>数值</span><input class="ce-input" type="number" step="1" data-effref="${ref}" data-eff-field="value" value="${esc(eff.value ?? 0)}"></label>`;
    html += renderGroupedEditor('否决条件', vetoGroups, COND_TYPE_OPTIONS, { mode: 'veto', help: '满足任意一组时，该效果被阻止生效（红色 ×）。' });
    html += renderGroupedEditor('取消条件', endGroups, COND_TYPE_OPTIONS, { mode: 'end', help: '效果生效后满足任意一组时取消并回退（橙色 ×）。' });
    html += `<div class="ce-actions"><button type="button" class="ce-btn" data-action="unbind-inline" data-effref="${ref}">解绑为独立效果</button><button type="button" class="ce-btn danger" data-action="del-inline-effect" data-effref="${ref}">删除此效果</button></div>`;
    html += '</div>';
    return html;
  }

  function renderOptionCard(opt, oi) {
    ensureOptionShape(opt);
    const listRef = regEditRef(opt.conditions);
    let html = `<div class="ce-opt"><div class="ce-opt__head"><b>选项 ${oi + 1}</b><button type="button" class="ce-x" data-action="del-option" data-opt-idx="${oi}">删除选项</button></div>`;
    html += `<label class="ce-field"><span>选项文本</span><input class="ce-input" type="text" data-opt-field="text" data-opt-idx="${oi}" value="${esc(opt.text ?? '')}"></label>`;
    html += '<div class="ce-card ce-card--sub"><div class="ce-card__head"><b>选项条件</b><button type="button" class="ce-btn" data-action="add-opt-cond" data-opt-idx="' + oi + '">+ 添加条件</button></div>';
    html += `<label class="ce-inline-field"><span>判定方式</span><select class="ce-input" data-opt-mode="1" data-opt-idx="${oi}"><option value="all" ${opt.conditionMode !== 'any' ? 'selected' : ''}>全部满足（且）</option><option value="any" ${opt.conditionMode === 'any' ? 'selected' : ''}>任一满足（或）</option></select></label>`;
    if (!opt.conditions.length) html += '<div class="ce-empty">无条件（始终可选）</div>';
    opt.conditions.forEach((cond, ci) => { html += renderCondRow(cond, COND_TYPE_OPTIONS, { listRef, gi: null, ci, mode: 'normal', allowRemove: true, allowMove: false }); });
    html += '</div>';
    html += `<div class="ce-card ce-card--sub"><div class="ce-card__head"><b>选项效果</b><button type="button" class="ce-btn" data-action="add-opt-effect" data-opt-idx="${oi}">+ 添加效果</button></div>`;
    if (!opt.effects.length) html += '<div class="ce-empty">暂无效果</div>';
    opt.effects.forEach((eff) => { html += renderInlineEffectCard(eff, `选项 ${oi + 1}`); });
    html += '</div></div>';
    return html;
  }

  function renderEventEditor(node) {
    const def = node.def;
    const triggerGroups = ensureGroupsOn(def, 'conditionGroups', 'conditions');
    const vetoGroups = ensureGroupsOn(def, 'vetoGroups');
    if (!Array.isArray(def.options)) def.options = [];
    let html = `<div class="editor" data-editor-node="${esc(node.id)}"><div class="editor__title">编辑事件</div>`;
    html += inputRow('名称', 'name', def.name);
    html += inputRow('代号', 'code', def.code);
    html += inputRow('文本', 'text', def.text, 'textarea');
    html += inputRow('延迟（月）', 'delayMonths', def.delayMonths ?? 0, 'number', 'min="0" step="1"');
    html += selectRow('选择方式', 'selection', def.selection === 'multi' ? 'multi' : 'single', [['single', '单选'], ['multi', '多选']]);
    html += renderGroupedEditor('触发条件组', triggerGroups, COND_TYPE_OPTIONS, { mode: 'normal', help: '组内全部满足（且）；组间任意一组满足（或）。日期条件也会让事件定位到时间轴。' });
    html += renderGroupedEditor('否决条件组', vetoGroups, COND_TYPE_OPTIONS, { mode: 'veto', help: '任意一组满足时，事件不触发（红色 ×）。' });
    html += '<div class="ce-card"><div class="ce-card__head"><b>事件选项与效果</b><button type="button" class="ce-btn" data-action="add-option">+ 添加选项</button></div><div class="ce-help">事件至少保留一个无条件选项；内嵌效果可在画布上直接拖出解绑，也可点「解绑为独立效果」。</div>';
    if (!def.options.length) html += '<div class="ce-empty">暂无选项</div>';
    def.options.forEach((opt, oi) => { if (opt && typeof opt === 'object') html += renderOptionCard(opt, oi); });
    html += '</div>';
    html += '<div class="editor__actions"><button type="button" class="danger" data-action="delete-node">删除此事件</button></div></div>';
    return html;
  }

  function renderMotionEditor(node) {
    const def = node.def;
    if (isGroupArray(def.conditionGroups)) {
      def.conditions = normGroups(def.conditionGroups, def.conditions || []).flat();
      delete def.conditionGroups;
    }
    const conditions = ensureFlatOn(def, 'conditions');
    const options = Array.isArray(def.options) ? def.options : (def.options = []);
    const expiry = ensureFlatOn(def, 'expiryEffects');
    let html = `<div class="editor" data-editor-node="${esc(node.id)}"><div class="editor__title">编辑动议</div>`;
    html += inputRow('名称', 'name', def.name);
    html += inputRow('代号', 'code', def.code);
    html += selectRow('提出集团', 'group', def.group || 'reikland', [['privy', '御前议会'], ['reikland', '瑞克领议会'], ['altdorf', '阿尔道夫议会'], ['electors', '选帝侯委员会'], ['cults', '各教派'], ['army', '瑞克领军队'], ['people', '帝国人民支持'], ['merchants', '帝国商人支持']]);
    html += selectRow('类型', 'kind', def.kind || '提案', [['运动', '运动'], ['提案', '提案'], ['要求', '要求']]);
    html += inputRow('倒计时（月，0=不限期）', 'countdown', def.countdown ?? 3, 'number', 'min="0" step="1"');
    html += inputRow('延迟（月）', 'delayMonths', def.delayMonths ?? 0, 'number', 'min="0" step="1"');
    html += inputRow('文本', 'text', def.text, 'textarea');
    html += renderFlatListEditor('触发条件（全部满足）', conditions, COND_TYPE_OPTIONS, { mode: 'normal', help: '全部满足后动议出现（游戏引擎按「全部满足」判定）。' });
    html += '<div class="ce-card"><div class="ce-card__head"><b>动议选项与效果</b><button type="button" class="ce-btn" data-action="add-option">+ 添加选项</button></div><div class="ce-help">动议至少保留一个选项；内嵌效果可拖出解绑或点「解绑为独立效果」。</div>';
    if (!options.length) html += '<div class="ce-empty">暂无选项</div>';
    options.forEach((opt, oi) => { if (opt && typeof opt === 'object') html += renderOptionCard(opt, oi); });
    html += '</div>';
    html += '<div class="ce-card"><div class="ce-card__head"><b>过期效果</b><button type="button" class="ce-btn" data-action="add-exp-effect">+ 添加过期效果</button></div><div class="ce-help">倒计时结束时触发的效果（代号形如 动议代号#exp1）。</div>';
    if (!expiry.length) html += '<div class="ce-empty">暂无过期效果</div>';
    expiry.forEach((eff) => { if (eff && typeof eff === 'object') html += renderInlineEffectCard(eff, '过期效果'); });
    html += '</div>';
    html += '<div class="editor__actions"><button type="button" class="danger" data-action="delete-node">删除此动议</button></div></div>';
    return html;
  }

  function renderStandaloneEffectEditor(node) {
    const def = node.def;
    const mods = ensureStandaloneMods(def);
    const modsRef = regEditRef(mods);
    let html = `<div class="editor" data-editor-node="${esc(node.id)}"><div class="editor__title">编辑独立效果</div>`;
    html += inputRow('名称', 'name', def.name);
    html += inputRow('代号', 'code', def.code);
    html += inputRow('期限（月，0=永久，负=持续）', 'months', def.months ?? 0, 'number', 'step="1"');
    html += inputRow('延迟（月）', 'delayMonths', def.delayMonths ?? 0, 'number', 'min="0" step="1"');
    html += checkboxRow('仅手动触发', 'manual', Boolean(def.manual));
    html += `<div class="ce-card"><div class="ce-card__head"><b>效果修正</b><button type="button" class="ce-btn" data-action="add-mod">+ 添加修正</button></div>`;
    if (!mods.length) html += '<div class="ce-empty">暂无修正</div>';
    mods.forEach((mod, mi) => {
      html += `<div class="ce-mod"><select class="ce-input" data-mod-list="${modsRef}" data-mod-i="${mi}" data-mod-field="target">${targetOptionsHtml(mod.target ?? 'empire:treasury')}</select>`;
      html += `<input class="ce-input ce-mod__val" type="number" step="1" data-mod-list="${modsRef}" data-mod-i="${mi}" data-mod-field="value" value="${esc(mod.value ?? 0)}">`;
      html += `<button type="button" class="ce-x" title="删除此修正" data-action="del-mod" data-mod-list="${modsRef}" data-mod-i="${mi}">×</button></div>`;
    });
    html += '</div>';
    if (def.manual) {
      html += '<div class="ce-note">当前为「仅手动触发」：触发条件组不生效；取消勾选后可编辑触发条件组。</div>';
    } else {
      html += renderGroupedEditor('触发条件组', ensureEffectTriggerGroups(def), EFFECT_TRIGGER_OPTIONS, { mode: 'effectTrigger', help: '组内全部满足（且）；组间任意一组满足（或）。「立即」表示无需等待任何条件。' });
    }
    html += renderGroupedEditor('否决条件组', ensureGroupsOn(def, 'vetoGroups'), COND_TYPE_OPTIONS, { mode: 'veto', help: '任意一组满足时，效果被阻止生效（红色 ×）。' });
    html += renderGroupedEditor('取消条件组', ensureGroupsOn(def, 'endGroups', 'end'), COND_TYPE_OPTIONS, { mode: 'end', help: '效果生效后满足任意一组时取消并回退（橙色 ×）。' });
    html += '<div class="editor__actions"><button type="button" class="danger" data-action="delete-node">删除此实体</button></div></div>';
    return html;
  }

  function renderInlineEffectEditor(node) {
    const def = node.def;
    const vetoGroups = ensureGroupsOn(def, 'vetoGroups');
    const endGroups = ensureGroupsOn(def, 'endGroups', 'end');
    const effRef = regEditRef(def);
    let html = `<div class="editor" data-editor-node="${esc(node.id)}"><div class="editor__title">编辑内嵌效果</div>`;
    html += `<div class="editor__note">代号：${esc(def.code || node.code || '')} · 所属：${esc(node.parent?.name || '')} · ${esc(node.optionText || '')}</div>`;
    html += inputRow('名称', 'name', def.name);
    html += inputRow('代号（全局唯一）', 'code', def.code);
    html += inputRow('期限（月，0=永久，负=持续）', 'months', def.months ?? 0, 'number', 'step="1"');
    html += `<div class="editor__row"><label>修正目标</label><select data-prop="target">${targetOptionsHtml(def.target ?? 'empire:treasury')}</select></div>`;
    html += inputRow('数值', 'value', def.value ?? 0, 'number', 'step="1"');
    html += renderGroupedEditor('否决条件', vetoGroups, COND_TYPE_OPTIONS, { mode: 'veto', help: '满足任意一组时阻止该效果生效（红色 ×）。' });
    html += renderGroupedEditor('取消条件', endGroups, COND_TYPE_OPTIONS, { mode: 'end', help: '效果生效后满足任意一组时取消（橙色 ×）。' });
    html += `<div class="editor__actions"><button type="button" data-action="unbind-inline" data-effref="${effRef}">解绑为独立效果</button><button type="button" class="danger" data-action="del-inline-effect" data-effref="${effRef}">删除此内嵌效果</button></div>`;
    html += '<div class="editor__note">也可以把画布上的内嵌效果直接拖出所属事件 / 动议：拖到时间轴附近松手会解绑并定位到该月份；拖到非时间区松手会解绑为自由摆放的独立效果；仍在父节点范围内松手则复位不改数据。</div></div>';
    return html;
  }

  function renderSourceEditor(node) {
    const def = node.def;
    const label = SOURCE_LABELS[node.kind] || '来源';
    const evOpts = [['', '（不绑定事件）'], ...seed.events.map((ev) => [ev.code, `${ev.code}${ev.name ? ` · ${ev.name}` : ''}`])];
    if (def.eventCode && !seed.events.some((ev) => ev.code === def.eventCode)) evOpts.push([def.eventCode, `${def.eventCode}（当前不存在）`]);
    let html = `<div class="editor" data-editor-node="${esc(node.id)}"><div class="editor__title">编辑${esc(label)}</div>`;
    html += inputRow('名称', 'name', def.name);
    html += inputRow('代号', 'code', def.code);
    if (node.kind === 'edict') html += inputRow('类别', 'tag', def.tag);
    else if (node.kind === 'diplomacy') html += inputRow('对象', 'target', def.target);
    else if (node.kind === 'action') html += selectRow('分类', 'category', def.category || '内政', [['内政', '内政'], ['军事', '军事'], ['外交', '外交'], ['宗教', '宗教'], ['财政', '财政'], ['其它', '其它']]);
    if (node.kind === 'diplomacy' || node.kind === 'action') html += inputRow('耗时（月）', 'months', def.months ?? (node.kind === 'diplomacy' ? 3 : 1), 'number', 'min="1" step="1"');
    html += selectRow('触发事件（关联）', 'eventCode', def.eventCode || '', evOpts);
    html += inputRow('文本', 'text', def.text, 'textarea');
    html += renderFlatListEditor('显示条件（全部满足）', ensureFlatOn(def, 'visible'), COND_TYPE_OPTIONS, { mode: 'normal', help: '全部满足时该来源才显示在游戏界面。' });
    const execTitle = node.kind === 'edict' ? '颁布条件（全部满足）' : node.kind === 'diplomacy' ? '出使条件（全部满足）' : '发起条件（全部满足）';
    html += renderFlatListEditor(execTitle, ensureFlatOn(def, 'exec'), COND_TYPE_OPTIONS, { mode: 'normal', help: '全部满足时才可执行。' });
    html += '<div class="editor__actions"><button type="button" class="danger" data-action="delete-node">删除此实体</button></div></div>';
    return html;
  }

  function resolveEdgeRef(ref) {
    if (ref && typeof ref === 'object' && ref.from) return ref;
    if (typeof ref === 'string') {
      const hit = edgeByDetailId.get(ref);
      if (hit) return hit;
      if (ref.startsWith('edge:')) {
        const tail = ref.slice(5);
        if (/^\d+$/.test(tail)) return edges[Number(tail)] || null;
      }
      const n = Number(ref);
      if (Number.isInteger(n)) return edges[n] || null;
      return null;
    }
    const n = Number(ref);
    return Number.isInteger(n) ? edges[n] || null : null;
  }
  function renderEdgeEditor(ref) {
    const edge = resolveEdgeRef(ref);
    if (!edge) return '';
    const refKey = edge.detailId || `edge:${edges.indexOf(edge)}`;
    return `<div class="editor" data-editor-edge="${esc(refKey)}">
      <div class="editor__title">编辑连线</div>
      <div class="editor__note">点「删除此连线」或选中后按 Delete / Backspace 删除。只会移除这条关系 / 条件，两端节点会保留；与门到目标的连线会移除整组条件。</div>
      <div class="editor__actions"><button type="button" class="danger" data-action="delete-edge" data-edge-ref="${esc(refKey)}">删除此连线</button></div>
    </div>`;
  }

  function renderEditorForDetail(id) {
    resetEditRefs();
    if (String(id || '').startsWith('edge:')) return renderEdgeEditor(id);
    const node = detailTargets.get(id);
    if (!node) return '';
    if (node.kind === 'cond') return renderCondEditor(node);
    if (node.kind === 'gate') {
      if (!node.isDraftGate) return '';
      return `<div class="editor" data-editor-node="${esc(node.id)}">
        <div class="editor__title">编辑与门</div>
        <div class="editor__note">从左侧拖「条件箭头」到来源节点或本与门，再拖到目标节点完成连接。导出时与门会编译进目标的条件组。</div>
        <div class="editor__actions"><button type="button" class="danger" data-action="delete-gate">删除此与门</button></div>
      </div>`;
    }
    if (node.kind === 'event') return renderEventEditor(node);
    if (node.kind === 'effect' && node.inline) return renderInlineEffectEditor(node);
    if (node.kind === 'effect') return renderStandaloneEffectEditor(node);
    if (node.kind === 'motion') return renderMotionEditor(node);
    if (SOURCE_LABELS[node.kind]) return renderSourceEditor(node);
    return '';
  }

  function readEditorValue(input) {
    if (input.type === 'checkbox') return input.checked;
    if (input.type === 'number' || input.dataset.num) {
      let n = Number(input.value);
      if (!Number.isFinite(n)) n = 0;
      n = Math.floor(n);
      const min = Number(input.min);
      const max = Number(input.max);
      if (input.min !== '' && input.min !== undefined && Number.isFinite(min)) n = Math.max(min, n);
      if (input.max !== '' && input.max !== undefined && Number.isFinite(max)) n = Math.min(max, n);
      return n;
    }
    return input.value;
  }
  function codeConflictForDef(kind, code, exceptDef) {
    if (kind === 'effect') return effectCodeConflictIn(seed, code, exceptDef);
    const spec = CODE_POOL_SPECS.find((item) => item.kind === kind);
    if (!spec) return null;
    return arr(seed[spec.key]).some((item) => isPlainObject(item) && item !== exceptDef && item.code === code) ? spec.label : null;
  }
  function renameCodeReferences(kind, oldCode, newCode) {
    if (oldCode === newCode) return;
    const refTypes = Object.keys(REF_KIND).filter((key) => REF_KIND[key] === kind);
    const walk = (val) => {
      if (!val || typeof val !== 'object') return;
      if (Array.isArray(val)) { val.forEach(walk); return; }
      if (refTypes.includes(val.type) && val.code === oldCode) val.code = newCode;
      if (kind === 'event' && val.eventCode === oldCode) val.eventCode = newCode;
      Object.keys(val).forEach((k) => { if (k !== 'type') walk(val[k]); });
    };
    [seed.events, seed.effects, seed.motions, seed.edicts, seed.diplomacy, seed.actions, draftGates, draftConds].forEach(walk);
    draftGates.forEach((dg) => {
      if (dg && dg.output && dg.output.targetId === `${kind}:${oldCode}`) dg.output.targetId = `${kind}:${newCode}`;
    });
    const posKey = `${kind}:${oldCode}`;
    if (Object.prototype.hasOwnProperty.call(manualPositions, posKey)) {
      manualPositions[`${kind}:${newCode}`] = manualPositions[posKey];
      delete manualPositions[posKey];
    }
  }
  function applyEditorInput(input) {
    const editor = input.closest('.editor');
    if (!editor) return { ok: true, changed: false };
    const node = detailTargets.get(activeDetailId) || detailTargets.get(`node:${editor.getAttribute('data-editor-node')}`);
    if (!node) return { ok: true, changed: false };
    const prop = input.dataset.prop;
    if (!prop || node.kind === 'gate') return { ok: true, changed: false };
    if (node.kind === 'cond') {
      const cond = node.cond;
      if (!cond) return { ok: true, changed: false };
      if (prop === '__type') {
        if (COND_TYPE_OPTIONS.some(([v]) => v === input.value) && input.value !== cond.type) {
          resetCondForType(cond, input.value);
          return { ok: true, changed: true, typeChanged: true };
        }
        return { ok: true, changed: false };
      }
      const value = readEditorValue(input);
      if (prop === 'code') {
        const code = String(value).trim();
        if (!code) return { ok: true, changed: false, emptyCode: true };
        cond.code = code;
      } else {
        cond[prop] = value;
      }
      if (cond.type === 'date' || prop === 'year' || prop === 'month') {
        const ownerNode = node.ownerNode || (node.owner && node.owner.kind === 'gate' ? node.owner.target : node.owner) || null;
        if (ownerNode) dropFreePosition(ownerNode.id);
      }
      return { ok: true, changed: true };
    }
    const def = node.def;
    if (!def) return { ok: true, changed: false };
    const value = readEditorValue(input);
    if (prop === 'code') {
      const code = String(value).trim();
      if (!code) return { ok: true, changed: false, emptyCode: true };
      if (code === def.code) return { ok: true, changed: false };
      const owner = codeConflictForDef(node.kind, code, def);
      if (owner) {
        return { ok: false, changed: false, errorMsg: node.kind === 'effect' ? `代号「${code}」已被${owner}占用，效果代号在独立效果、事件内嵌效果、动议内嵌效果与过期效果之间必须全局唯一。` : `代号「${code}」已存在（${owner}代号重复）` };
      }
      const oldCode = def.code;
      def.code = code;
      renameCodeReferences(node.kind, oldCode, code);
      const oldDetailId = `node:${node.kind}:${oldCode}`;
      const newDetailId = `node:${node.kind}:${code}`;
      if (activeDetailId === oldDetailId) activeDetailId = newDetailId;
      const oldNodeId = `${node.kind}:${oldCode}`;
      const newNodeId = `${node.kind}:${code}`;
      if (selectionState) {
        if (selectionState.detailId === oldDetailId) {
          selectionState.detailId = newDetailId;
          selectionState.targetDetail = newDetailId;
        }
        if (selectionState.nodeId === oldNodeId) selectionState.nodeId = newNodeId;
        if (selectionState.fromId === oldNodeId) selectionState.fromId = newNodeId;
        if (selectionState.toId === oldNodeId) selectionState.toId = newNodeId;
      }
      return { ok: true, changed: true, codeRenamed: true, oldCode, newCode: code };
    }
    const changed = def[prop] !== value;
    def[prop] = value;
    return { ok: true, changed };
  }

  const COND_NUMERIC_FIELDS = ['year', 'month', 'tier', 'option'];
  function condFieldValue(input, field) {
    if (!COND_NUMERIC_FIELDS.includes(field)) return input.value;
    let n = Number(input.value);
    if (!Number.isFinite(n)) n = 0;
    n = Math.floor(n);
    if (field === 'year') n = clamp(n, 2400, 2800);
    else if (field === 'month') n = clamp(n, 1, 12);
    else if (field === 'tier') n = clamp(n, 0, 6);
    else if (field === 'option') n = Math.max(0, n);
    return n;
  }
  function applyCondField(input) {
    const cond = getEditRef(input.dataset.condref);
    if (!cond) return { ok: true, changed: false };
    const field = input.dataset.condField;
    if (field === '__type') {
      const next = input.value;
      const allowed = next === 'now' || next === 'manual' || COND_TYPE_OPTIONS.some(([v]) => v === next);
      if (!allowed || next === cond.type) return { ok: true, changed: false };
      resetCondForType(cond, next);
      if (next === 'date') clearManualForCond(cond);
      return { ok: true, changed: true, typeChanged: true };
    }
    if (!field || field === 'type') return { ok: true, changed: false };
    const value = condFieldValue(input, field);
    const changed = cond[field] !== value || (cond.type === 'eventOption' && field === 'code' && cond.option !== 0);
    cond[field] = value;
    if (cond.type === 'eventOption' && field === 'code') cond.option = 0;
    if (cond.type === 'date' && (field === 'year' || field === 'month')) clearManualForCond(cond);
    return { ok: true, changed };
  }
  function applyEffField(input) {
    const eff = getEditRef(input.dataset.effref);
    if (!eff) return { ok: true, changed: false };
    const field = input.dataset.effField;
    if (!field) return { ok: true, changed: false };
    if (field === 'code') {
      const code = String(input.value).trim();
      if (!code) return { ok: true, changed: false, emptyCode: true };
      if (code === eff.code) return { ok: true, changed: false };
      const owner = effectCodeConflictIn(seed, code, eff);
      if (owner) return { ok: false, changed: false, errorMsg: `效果代号「${code}」已被${owner}占用，全局效果代号不允许重复` };
      const oldCode = eff.code;
      eff.code = code;
      renameCodeReferences('effect', oldCode, code);
      const oldDetailId = `node:effect:${oldCode}`;
      const newDetailId = `node:effect:${code}`;
      if (activeDetailId === oldDetailId) activeDetailId = newDetailId;
      const oldNodeId = `effect:${oldCode}`;
      const newNodeId = `effect:${code}`;
      if (selectionState) {
        if (selectionState.detailId === oldDetailId) {
          selectionState.detailId = newDetailId;
          selectionState.targetDetail = newDetailId;
        }
        if (selectionState.nodeId === oldNodeId) selectionState.nodeId = newNodeId;
        if (selectionState.fromId === oldNodeId) selectionState.fromId = newNodeId;
        if (selectionState.toId === oldNodeId) selectionState.toId = newNodeId;
      }
      return { ok: true, changed: true, codeRenamed: true, oldCode, newCode: code };
    }
    const nextVal = field === 'name' || field === 'target' ? input.value : readEditorValue(input);
    const changed = eff[field] !== nextVal;
    eff[field] = nextVal;
    return { ok: true, changed };
  }
  function applyOptField(input) {
    const node = detailTargets.get(activeDetailId);
    const opt = node?.def?.options?.[Number(input.dataset.optIdx)];
    if (!opt) return { ok: true, changed: false };
    if (input.dataset.optField === 'text') {
      const changed = opt.text !== input.value;
      opt.text = input.value;
      return { ok: true, changed };
    }
    return { ok: true, changed: false };
  }
  function applyModField(input) {
    const mods = getEditRef(input.dataset.modList);
    const mod = mods?.[Number(input.dataset.modI)];
    if (!mod) return { ok: true, changed: false };
    const field = input.dataset.modField;
    const nextVal = field === 'value' ? readEditorValue(input) : input.value;
    const changed = mod[field] !== nextVal;
    mod[field] = nextVal;
    return { ok: true, changed };
  }
  function applyOptModeField(input) {
    const node = detailTargets.get(activeDetailId);
    const opt = node?.def?.options?.[Number(input.dataset.optIdx)];
    if (!opt) return { ok: true, changed: false };
    const nextMode = input.value === 'any' ? 'any' : 'all';
    const changed = opt.conditionMode !== nextMode;
    opt.conditionMode = nextMode;
    return { ok: true, changed };
  }
  function dispatchEditorApply(t) {
    if (t.matches('[data-condref][data-cond-field]')) return applyCondField(t);
    if (t.matches('[data-effref][data-eff-field]')) return applyEffField(t);
    if (t.matches('[data-opt-mode]')) return applyOptModeField(t);
    if (t.matches('[data-opt-field]')) return applyOptField(t);
    if (t.matches('[data-mod-list][data-mod-field]')) return applyModField(t);
    if (t.matches('[data-prop]')) return applyEditorInput(t);
    return { ok: true, changed: false };
  }
  function revertControlToModel(t) {
    let val;
    if (t.matches('[data-eff-field]')) { const eff = getEditRef(t.dataset.effref); val = eff?.[t.dataset.effField]; }
    else if (t.matches('[data-cond-field]')) { const cond = getEditRef(t.dataset.condref); val = cond?.[t.dataset.condField]; }
    else if (t.matches('[data-prop]')) { const node = detailTargets.get(activeDetailId); val = node?.def?.[t.dataset.prop]; }
    if (val !== undefined && 'value' in t) t.value = val;
  }
  function updateCanvasNodeLabel(nodeId, name) {
    const nodeObj = nodes.get(nodeId);
    const target = [...svg.querySelectorAll('g[data-node]')].find((g) => g.getAttribute('data-node') === nodeId);
    if (!target) return;
    svgNodeSigs.delete(target);
    const titleEl = [...target.children].find((c) => c.tagName.toLowerCase() === 'title');
    if (titleEl) {
      if (nodeObj && SOURCE_LABELS[nodeObj.kind]) titleEl.textContent = `${SOURCE_LABELS[nodeObj.kind]} · ${name || ''}`;
      else if (target.classList.contains('node-source')) {
        const prevTitle = titleEl.textContent || '';
        const sepIdx = prevTitle.indexOf(' · ');
        titleEl.textContent = `${sepIdx >= 0 ? prevTitle.slice(0, sepIdx + 3) : ''}${name || ''}`;
      } else titleEl.textContent = name || '';
    }
    const textEl = [...target.children].find((c) => c.tagName.toLowerCase() === 'text' && c.classList.contains('node-text'));
    if (textEl && nodeObj) {
      let maxChars = 4; let lineH = 11;
      if (target.classList.contains('motion-effect')) { maxChars = 5; }
      else if (target.classList.contains('node-effect')) { maxChars = 4; }
      else if (target.classList.contains('node-event')) { maxChars = 8; lineH = 13; }
      else if (target.classList.contains('node-motion')) { maxChars = 7; lineH = 11; }
      else { maxChars = 6; lineH = 11; }
      const lines = wrapText(name || nodeObj.code || '', maxChars, 2);
      const x = Number(textEl.getAttribute('x')) || 0;
      const y = Number(textEl.getAttribute('y')) || 0;
      textEl.setAttribute('y', y); // 保留原基线位置，tspan 用 dy 相对定位
      const tspans = lines.map((line, i) => {
        const ts = document.createElementNS(SVG_NS, 'tspan');
        ts.setAttribute('x', String(x));
        ts.setAttribute('dy', i === 0 ? '0' : String(lineH));
        ts.textContent = line;
        return ts;
      });
      textEl.replaceChildren(...tspans);
    }
    if (nodeObj) nodeObj.name = name || nodeObj.code;
    const detailKey = `node:${nodeId}`;
    const d = details.get(detailKey);
    if (d && nodeObj) d.title = `${nodeObj.name}${nodeObj.name !== nodeObj.code ? `（${nodeObj.code}）` : ''}`;
    if (activeDetailId === detailKey && d) detailTitle.textContent = d.title;
  }
  detailBody.addEventListener('input', (event) => {
    const t = event.target;
    if (!t || !t.matches) return;
    if (t.tagName === 'SELECT' || t.type === 'checkbox') return; // 下拉/勾选统一在 change 处理一次
    if (t.matches('[data-prop="code"], [data-eff-field="code"]')) return; // 代号在失焦 change 时一次性校验并提交，避免逐键冲突弹窗
    if (!t.matches('[data-condref][data-cond-field], [data-effref][data-eff-field], [data-opt-field], [data-mod-list][data-mod-field], [data-prop]')) return;
    const res = dispatchEditorApply(t);
    if (!res.ok) {
      if (res.errorMsg) window.alert(res.errorMsg);
      revertControlToModel(t);
      return;
    }
    if (res.codeRenamed) {
      scheduleDraftSave();
      refreshView({ detailId: activeDetailId, rebuildDetail: false, preserveFocus: true });
      return;
    }
    if (res.changed) {
      if ((t.matches('[data-prop]') && t.dataset.prop === 'name')) {
        const node = detailTargets.get(activeDetailId);
        if (node) updateCanvasNodeLabel(node.id, node.def?.name ?? '');
      } else if (t.matches('[data-eff-field="name"]')) {
        const eff = getEditRef(t.dataset.effref);
        if (eff) {
          const effNode = nodeList.find((n) => n.kind === 'effect' && n.def === eff);
          updateCanvasNodeLabel(effNode ? effNode.id : `effect:${eff.code}`, eff.name ?? '');
        }
      }
      scheduleDraftSave();
    }
  });
  function syncEditorCodeLabelsAfterRename(oldCode, newCode) {
    const activeNode = detailTargets.get(activeDetailId);
    const kind = activeNode ? activeNode.kind : '';
    detailBody.querySelectorAll('.editor[data-editor-node]').forEach((ed) => {
      if (activeNode) ed.setAttribute('data-editor-node', activeNode.id);
    });
    detailBody.querySelectorAll('.ce-eff__code').forEach((span) => {
      const card = span.closest('.ce-eff') || span.parentElement;
      const codeInput = card ? card.querySelector('[data-eff-field="code"]') : null;
      const eff = codeInput ? getEditRef(codeInput.dataset.effref) : null;
      if (eff && span.textContent !== (eff.code || '')) span.textContent = eff.code || '';
    });
    detailBody.querySelectorAll('input[data-eff-field="code"]').forEach((inp) => {
      const eff = getEditRef(inp.dataset.effref);
      if (eff && inp.value !== (eff.code ?? '')) inp.value = eff.code ?? '';
    });
    detailBody.querySelectorAll('input[data-prop="code"]').forEach((inp) => {
      if (activeNode?.def && inp.value !== (activeNode.def.code ?? '')) inp.value = activeNode.def.code ?? '';
    });
    detailBody.querySelectorAll('select[data-cond-field="code"], select[data-prop="eventCode"]').forEach((sel) => {
      Array.from(sel.options).forEach((opt) => { if (opt.value === oldCode) opt.value = newCode; });
      if (sel.dataset.condField) {
        const cond = getEditRef(sel.dataset.condref);
        if (cond) sel.value = String(cond.code ?? '');
      } else if (activeNode?.def && kind === 'event') {
        sel.value = String(activeNode.def.eventCode ?? '');
      }
    });
    detailBody.querySelectorAll('.editor__note').forEach((note) => {
      if (kind === 'effect' && activeNode?.def && note.textContent.startsWith('代号：')) {
        const sep = note.textContent.indexOf(' · ');
        note.textContent = `代号：${activeNode.def.code}${sep >= 0 ? note.textContent.slice(sep) : ''}`;
      }
    });
  }
  detailBody.addEventListener('change', (event) => {
    const t = event.target;
    if (!t || !t.matches) return;
    if (!t.matches('[data-condref][data-cond-field], [data-effref][data-eff-field], [data-opt-mode], [data-opt-field], [data-mod-list][data-mod-field], [data-prop]')) return;
    const isSelectOrCheck = t.tagName === 'SELECT' || t.type === 'checkbox';
    const res = dispatchEditorApply(t);
    if (!res.ok) {
      if (res.errorMsg) window.alert(res.errorMsg);
      revertControlToModel(t);
      refreshView({ detailId: activeDetailId, rebuildDetail: false, preserveFocus: true });
      return;
    }
    if (isSelectOrCheck) {
      saveDraft();
      refreshView({ detailId: activeDetailId, rebuildDetail: true, preserveFocus: true });
      return;
    }
    if (res.emptyCode) {
      revertControlToModel(t);
      ensureDraftSaveScheduled();
      return;
    }
    if (res.codeRenamed) {
      saveDraft();
      refreshView({ detailId: activeDetailId, rebuildDetail: false, preserveFocus: true });
      syncEditorCodeLabelsAfterRename(res.oldCode, res.newCode);
      return;
    }
    if (res.changed) scheduleDraftSave();
    else ensureDraftSaveScheduled(); // 输入阶段已写入模型并排好防抖时不重复保存、不重置 timer
    // 重建图模型与 details Map、键控对账并刷新上方 sections 容器；不动下方 editor 表单与焦点
    refreshView({ detailId: activeDetailId, rebuildDetail: false, preserveFocus: true });
  });
  function removeConditionFromSeed(cond) {
    let removed = false;
    const walk = (value) => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) {
        for (let i = value.length - 1; i >= 0; i -= 1) {
          if (value[i] === cond) { value.splice(i, 1); removed = true; continue; }
          walk(value[i]);
        }
        return;
      }
      Object.keys(value).forEach((key) => {
        if (value[key] === cond) {
          if (key === 'trigger' || key === 'end') { delete value[key]; removed = true; }
        } else if (value[key] && typeof value[key] === 'object') walk(value[key]);
      });
    };
    [seed.events, seed.effects, seed.motions, seed.edicts, seed.diplomacy, seed.actions].forEach(walk);
    return removed;
  }
  // 连线删除：按连线元信息回到种子数据里移除对应条件 / 与门组 / 来源关联
  function removeCondFromGroups(groups, cond) {
    if (!Array.isArray(groups)) return false;
    for (let gi = 0; gi < groups.length; gi += 1) {
      const group = groups[gi];
      if (!Array.isArray(group)) continue;
      const idx = group.indexOf(cond);
      if (idx >= 0) {
        group.splice(idx, 1);
        if (!group.length) groups.splice(gi, 1);
        return true;
      }
    }
    return false;
  }
  function removeCondFromDef(node, role, cond) {
    if (!node || !node.def || !cond) return false;
    const def = node.def;
    if (node.kind === 'event') {
      if (role === 'trigger') {
        if (!isGroupArray(def.conditionGroups)) {
          const legacy = Array.isArray(def.conditions) ? def.conditions : [];
          def.conditionGroups = legacy.length ? [legacy] : [];
        }
        delete def.conditions;
        return removeCondFromGroups(def.conditionGroups, cond);
      }
      if (role === 'veto') { ensureArray(def, 'vetoGroups'); return removeCondFromGroups(def.vetoGroups, cond); }
      return false;
    }
    if (node.kind === 'effect') {
      if (role === 'trigger' && !node.inline) {
        if (!isGroupArray(def.triggerGroups)) {
          const legacy = def.trigger && def.trigger.type !== 'manual' ? [def.trigger] : [];
          def.triggerGroups = legacy.length ? [legacy] : [];
        }
        delete def.trigger;
        return removeCondFromGroups(def.triggerGroups, cond);
      }
      if (role === 'veto') { ensureArray(def, 'vetoGroups'); return removeCondFromGroups(def.vetoGroups, cond); }
      if (role === 'end') {
        if (!isGroupArray(def.endGroups)) {
          const legacy = def.end ? [def.end] : [];
          def.endGroups = legacy.length ? [legacy] : [];
        }
        delete def.end;
        return removeCondFromGroups(def.endGroups, cond);
      }
      return false;
    }
    if (node.kind === 'motion' && role === 'trigger') {
      if (isGroupArray(def.conditionGroups)) {
        def.conditions = normGroups(def.conditionGroups, def.conditions || []).flat();
        delete def.conditionGroups;
      }
      if (!Array.isArray(def.conditions)) def.conditions = [];
      const idx = def.conditions.indexOf(cond);
      if (idx >= 0) { def.conditions.splice(idx, 1); return true; }
      return false;
    }
    return false;
  }
  function removeEdgeRelation(edgeIndex) {
    const edge = edges[edgeIndex];
    if (!edge) return false;
    const meta = edge.meta || {};
    let changed = false;
    if (meta.type === 'cond' && meta.owner) {
      changed = removeCondFromDef(meta.owner, meta.role, meta.cond);
    } else if (meta.type === 'group' && meta.owner && Array.isArray(meta.group)) {
      // 与门 → 目标：代表整组条件，删除时整组一起移除
      meta.group.slice().forEach((cond) => { if (removeCondFromDef(meta.owner, meta.role, cond)) changed = true; });
    } else if (meta.type === 'external' && meta.source && meta.owner) {
      const def = meta.source.def;
      if (def && def.eventCode === meta.owner.code) { delete def.eventCode; changed = true; }
    } else if (meta.type === 'draft-input' && meta.gate && meta.gate.draftGate) {
      const inputs = meta.gate.draftGate.inputs;
      const idx = Array.isArray(inputs) ? inputs.indexOf(meta.cond) : -1;
      if (idx >= 0) { inputs.splice(idx, 1); changed = true; }
    } else if (meta.type === 'draft-output' && meta.gate && meta.gate.draftGate) {
      if (meta.gate.draftGate.output) { meta.gate.draftGate.output = null; changed = true; }
    }
    return changed;
  }
  function requestDeleteEdge(ref) {
    const edge = resolveEdgeRef(ref);
    if (!edge) return;
    const edgeIndex = edges.indexOf(edge);
    const fromName = edge.from?.name || edge.from?.code || edge.from?.id || '';
    const toName = edge.to?.name || edge.to?.code || edge.to?.id || '';
    if (!window.confirm(`确定删除这条连线（${fromName} → ${toName}）？\n只会移除这条关系 / 条件，两端节点会保留。`)) return;
    if (!removeEdgeRelation(Number(edgeIndex))) { window.alert('这条连线是自动派生的，未找到可移除的条件。'); return; }
    commitStructure(null);
  }
  detailBody.addEventListener('click', (event) => {
    const btn = event.target.closest?.('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const node = detailTargets.get(activeDetailId);
    const reload = (id = activeDetailId) => { commitStructure(id); };
    const editList = () => getEditRef(btn.dataset.list);

    if (action === 'delete-edge') {
      requestDeleteEdge(btn.dataset.edgeRef || activeDetailId);
      return;
    }

    if (action === 'delete-gate') {
      if (!node || !node.isDraftGate) return;
      if (!window.confirm('确定删除这个草稿与门？')) return;
      const idx = draftGates.indexOf(node.draftGate);
      if (idx >= 0) draftGates.splice(idx, 1);
      commitStructure(null);
      return;
    }
    if (action === 'delete-node') {
      if (!node) return;
      const isCond = node.kind === 'cond';
      const what = isCond ? `条件「${describeCondition(node.cond)}」` : `「${node.name || node.code}」`;
      if (!window.confirm(`确定删除${what}？`)) return;
      if (isCond) {
        if (node.isDraftCond && node.draftCond) {
          const idx = draftConds.indexOf(node.draftCond);
          if (idx >= 0) draftConds.splice(idx, 1);
        } else {
          removeConditionFromSeed(node.cond);
        }
        commitStructure(null);
        return;
      }
      const listFor = node.kind === 'event' ? seed.events : node.kind === 'effect' ? seed.effects : node.kind === 'motion' ? seed.motions : node.kind === 'edict' ? seed.edicts : node.kind === 'diplomacy' ? seed.diplomacy : node.kind === 'action' ? seed.actions : null;
      if (listFor) {
        const idx = listFor.indexOf(node.def);
        if (idx >= 0) listFor.splice(idx, 1);
      }
      commitStructure(null);
      return;
    }
    if (action === 'add-group') {
      const list = editList();
      if (!Array.isArray(list)) return;
      list.push([newCondForMode(btn.dataset.mode)]);
      reload();
      return;
    }
    if (action === 'del-group') {
      const list = editList();
      if (!Array.isArray(list)) return;
      list.splice(Number(btn.dataset.gi), 1);
      reload();
      return;
    }
    if (action === 'add-cond') {
      const list = editList();
      const gi = Number(btn.dataset.gi);
      if (!Array.isArray(list) || !Array.isArray(list[gi])) return;
      list[gi].push(newCondForMode(btn.dataset.mode));
      reload();
      return;
    }
    if (action === 'add-flat') {
      const list = editList();
      if (!Array.isArray(list)) return;
      list.push(newCondForMode(btn.dataset.mode));
      reload();
      return;
    }
    if (action === 'remove-cond') {
      const list = editList();
      const ci = Number(btn.dataset.ci);
      if (!Array.isArray(list)) return;
      if (btn.dataset.gi === undefined) list.splice(ci, 1);
      else {
        const gi = Number(btn.dataset.gi);
        const group = list[gi];
        if (!Array.isArray(group)) return;
        group.splice(ci, 1);
        if (!group.length) list.splice(gi, 1);
      }
      reload();
      return;
    }
    if (action === 'merge-cond' || action === 'split-cond') {
      const list = editList();
      const gi = Number(btn.dataset.gi);
      const ci = Number(btn.dataset.ci);
      if (!Array.isArray(list) || !Array.isArray(list[gi])) return;
      if (action === 'merge-cond') {
        if (gi <= 0 || !Array.isArray(list[gi - 1])) return;
        const moved = list[gi].splice(ci, 1)[0];
        list[gi - 1].push(moved);
        if (!list[gi].length) list.splice(gi, 1);
      } else {
        const moved = list[gi].splice(ci, 1)[0];
        list.splice(gi + 1, 0, [moved]);
        if (!list[gi].length) list.splice(gi, 1);
      }
      reload();
      return;
    }
    if (action === 'add-option') {
      if (!node?.def || !['event', 'motion'].includes(node.kind)) return;
      if (!Array.isArray(node.def.options)) node.def.options = [];
      const n = node.def.options.length + 1;
      node.def.options.push({ uid: uniqueUid('o'), text: `选项 ${n}`, conditions: [], conditionMode: 'all', effects: [] });
      reload();
      return;
    }
    if (action === 'del-option') {
      if (!node?.def || !Array.isArray(node.def.options)) return;
      const opts = node.def.options;
      const idx = Number(btn.dataset.optIdx);
      if (!(idx >= 0 && idx < opts.length)) return;
      if (opts.length <= 1) { window.alert('至少保留一个选项。'); return; }
      if (node.kind === 'event') {
        const remaining = opts.filter((_, i) => i !== idx);
        if (!remaining.some((o) => !arr(o && o.conditions).length)) { window.alert('事件至少需要一个无条件选项（否则可能卡住推进）。'); return; }
      }
      opts.splice(idx, 1);
      reload();
      return;
    }
    if (action === 'add-opt-effect') {
      if (!node?.def || !['event', 'motion'].includes(node.kind)) return;
      const opt = node.def.options?.[Number(btn.dataset.optIdx)];
      if (!opt) return;
      ensureOptionShape(opt);
      opt.effects.push(newInlineEffectDef(nextInlineCode(node.def.code, 'opt')));
      reload();
      return;
    }
    if (action === 'add-exp-effect') {
      if (!node?.def || node.kind !== 'motion') return;
      const list = ensureFlatOn(node.def, 'expiryEffects');
      list.push(newInlineEffectDef(nextInlineCode(node.def.code, 'exp')));
      reload();
      return;
    }
    if (action === 'add-opt-cond') {
      if (!node?.def || !['event', 'motion'].includes(node.kind)) return;
      const opt = node.def.options?.[Number(btn.dataset.optIdx)];
      if (!opt) return;
      ensureOptionShape(opt);
      opt.conditions.push(newCondForMode('normal'));
      reload();
      return;
    }
    if (action === 'add-mod') {
      if (!node?.def || node.kind !== 'effect' || node.inline) return;
      ensureStandaloneMods(node.def).push({ target: 'empire:treasury', value: 1 });
      reload();
      return;
    }
    if (action === 'del-mod') {
      if (!node?.def || node.kind !== 'effect' || node.inline) return;
      const mods = ensureStandaloneMods(node.def);
      if (mods.length <= 1) { window.alert('至少保留一条效果修正。'); return; }
      mods.splice(Number(btn.dataset.modI), 1);
      reload();
      return;
    }
    if (action === 'del-inline-effect' || action === 'unbind-inline') {
      const raw = getEditRef(btn.dataset.effref);
      if (!raw || typeof raw !== 'object') return;
      const loc = locateInlineRaw(raw);
      if (!loc) return;
      if (action === 'del-inline-effect') {
        if (!window.confirm(`确定删除内嵌效果「${raw.name || raw.code || ''}」？`)) return;
        detachInlineRaw(raw);
        const isSelfDetail = node && node.kind === 'effect' && node.inline && node.def === raw;
        const targetId = isSelfDetail ? `node:${loc.parentKind}:${loc.parentDef.code}` : activeDetailId;
        reload(targetId);
        return;
      }
      const parentNode = nodes.get(`${loc.parentKind}:${loc.parentDef.code}`);
      const pos = parentNode?.box
        ? { x: parentNode.box.x, y: parentNode.box.y + Math.max(parentNode.box.h, parentNode.total?.h || 0) + 28 }
        : { x: 160, y: 120 };
      const def = unbindRawInline(raw, { pos });
      reload(`node:effect:${def.code}`);
      return;
    }
  });

  // 吸附与时间轴辅助
  function addDateToDef(kind, def, monthIdx) {
    const cond = dateCondForMonth(monthIdx);
    if (kind === 'event') {
      if (!Array.isArray(def.conditionGroups)) def.conditionGroups = (Array.isArray(def.conditions) && def.conditions.length) ? [def.conditions] : [];
      delete def.conditions;
      if (def.conditionGroups.length) def.conditionGroups[0].unshift(cond); else def.conditionGroups.push([cond]);
    } else if (kind === 'effect') {
      def.manual = false;
      if (!Array.isArray(def.triggerGroups)) def.triggerGroups = (def.trigger && def.trigger.type !== 'manual') ? [[def.trigger]] : [];
      delete def.trigger;
      if (def.triggerGroups.length) def.triggerGroups[0].unshift(cond); else def.triggerGroups.push([cond]);
    } else if (kind === 'motion') {
      if (isGroupArray(def.conditionGroups)) {
        def.conditions = normGroups(def.conditionGroups, def.conditions || []).flat();
        delete def.conditionGroups;
      }
      if (!Array.isArray(def.conditions)) def.conditions = [];
      def.conditions.unshift(cond);
    } else return false;
    return true;
  }
  function shiftNodeDates(node, newMonth) {
    const def = node.def;
    if (!def) return false;
    const oldMonth = Number.isFinite(Number(node.dateMonth)) ? Number(node.dateMonth) : null;
    if (oldMonth === null) return false;
    const delta = Math.max(0, Math.floor(newMonth)) - oldMonth;
    const groups = node.kind === 'event' ? eventTriggerGroups(def) : node.kind === 'effect' ? effectTriggerGroups(def) : node.kind === 'motion' ? motionGroups(def) : [];
    let changed = false;
    groups.forEach((group) => group.forEach((cond) => {
      if (cond && cond.type === 'date') {
        const idx = monthIndex(cond.year, cond.month);
        const next = Math.max(0, idx + delta);
        const total = START_YEAR * 12 + (START_MONTH - 1) + next;
        cond.year = Math.floor(total / 12);
        cond.month = (total % 12) + 1;
        changed = true;
      }
    }));
    return changed;
  }
  // 条件吸附的「竖向=且 / 横向=或」位置判定：
  // 落点在节点下方菱形簇内、与某一列竖向对齐 → 并入该列所属条件组（组内全部满足，竖向排列）；
  // 落点在菱形簇左侧 / 右侧（或节点其它位置）→ 新增「或」条件组（组间任一满足，横向排列）；
  // 动议引擎只有扁平 conditions（全部满足），始终并入同一列「且」。
  const COND_COL_HALF = DIA_COL_GAP / 2;
  const COND_COL_SLACK_Y = 36;
  const COND_OR_SLACK_X = 38;
  function condClusterGeom(node) {
    if (!node || !node.box) return null;
    const baseX = node.box.x + 2;
    const baseY = node.box.y + node.box.h + 14;
    const cols = (node.diamondGroups || []).map((dg, di) => {
      const count = Array.isArray(dg.atoms) && dg.atoms.length ? dg.atoms.length : 1;
      return {
        colIndex: di,
        groupIndex: Number.isInteger(dg.groupIndex) ? dg.groupIndex : di,
        centerX: baseX + di * DIA_COL_GAP,
        top: baseY,
        bottom: baseY + (count - 1) * DIA_GAP,
        count,
      };
    });
    let clusterRect = null;
    if (cols.length) {
      const first = cols[0];
      const last = cols[cols.length - 1];
      const x = first.centerX - COND_COL_HALF - COND_OR_SLACK_X;
      const right = last.centerX + COND_COL_HALF + COND_OR_SLACK_X;
      // 菱形簇上沿从节点本体下方开始（不覆盖节点本体），保证落在节点本体上始终视为「新建或组」
      const y = baseY - DIA_RY - 6;
      const bottom = Math.max(...cols.map((c) => c.bottom)) + COND_COL_SLACK_Y;
      clusterRect = { x, y, w: right - x, h: bottom - y };
    }
    return { baseX, baseY, cols, clusterRect };
  }
  function pointInBox(b, x, y) { return Boolean(b) && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }
  function condTargetBaseBox(node) {
    return (node.kind === 'event' || node.kind === 'motion') && node.total && node.total.w
      ? { x: node.box.x, y: node.box.y, w: Math.max(node.box.w, node.total.w), h: Math.max(node.box.h, node.total.h) }
      : node.box;
  }
  // 条件拖拽目标：节点本身 / 右侧选项区外扩 54，或落在其下方菱形簇（含左右两侧「横向新增」区）
  function condDropTargetAt(x, y, excludeId = null) {
    let best = null; let bestD = Infinity;
    nodeList.forEach((n) => {
      if (!n.box || n.id === excludeId) return;
      if (!['event', 'motion', 'effect'].includes(n.kind)) return;
      if (n.kind === 'effect' && n.inline) return;
      const geom = condClusterGeom(n);
      const d = geom && geom.clusterRect && pointInBox(geom.clusterRect, x, y) ? 0 : distToBox(condTargetBaseBox(n), x, y);
      if (d <= 54 && d < bestD) { best = n; bestD = d; }
    });
    return best;
  }
  function condDropPlacement(node, pt) {
    if (!node) return { mode: 'or', groupIndex: null };
    const geom = condClusterGeom(node);
    if (node.kind === 'motion') {
      const gi = geom && geom.cols.length ? geom.cols[0].groupIndex : 0;
      return { mode: 'and', groupIndex: gi, colIndex: geom && geom.cols.length ? 0 : null, flat: true };
    }
    if (geom && geom.cols.length && pt && geom.clusterRect && pointInBox(geom.clusterRect, pt.x, pt.y)) {
      const first = geom.cols[0];
      const last = geom.cols[geom.cols.length - 1];
      if (pt.x < first.centerX - COND_COL_HALF) return { mode: 'or', groupIndex: null, prepend: true };
      if (pt.x > last.centerX + COND_COL_HALF) return { mode: 'or', groupIndex: null, prepend: false };
      let best = geom.cols[0];
      geom.cols.forEach((c) => { if (Math.abs(pt.x - c.centerX) < Math.abs(pt.x - best.centerX)) best = c; });
      return { mode: 'and', groupIndex: best.groupIndex, colIndex: best.colIndex };
    }
    return { mode: 'or', groupIndex: null, prepend: false };
  }
  // 效果拖拽时对「已有条件菱形」的识别（只认事件 / 动议下方的可见菱形列，不含簇两侧的或组空白区）
  function effectDiamondTargetAt(pt, excludeId = null) {
    if (!pt) return null;
    let found = null;
    nodeList.forEach((n) => {
      if (found || !n.box || n.id === excludeId) return;
      if (n.kind !== 'event' && n.kind !== 'motion') return;
      const geom = condClusterGeom(n);
      if (!geom || !geom.cols.length || !geom.clusterRect || !pointInBox(geom.clusterRect, pt.x, pt.y)) return;
      const first = geom.cols[0];
      const last = geom.cols[geom.cols.length - 1];
      if (pt.x < first.centerX - COND_COL_HALF || pt.x > last.centerX + COND_COL_HALF) return;
      let best = geom.cols[0];
      geom.cols.forEach((c) => { if (Math.abs(pt.x - c.centerX) < Math.abs(pt.x - best.centerX)) best = c; });
      found = { node: n, colIndex: best.colIndex, groupIndex: best.groupIndex };
    });
    return found;
  }
  function condPlacementHint(node, placement, condLabel = '条件') {
    const label = node.name || node.code || node.id || '';
    if (node.kind === 'motion') return `松手把${condLabel}加入「${label}」的触发条件（全部满足，且，竖向排列）`;
    const geom = condClusterGeom(node);
    const hasCols = Boolean(geom && geom.cols.length);
    if (placement && placement.mode === 'and') {
      return `松手把${condLabel}并入「${label}」第 ${placement.groupIndex + 1} 个条件组（且，竖向排列）`;
    }
    const totalGroups = Array.isArray(node.triggerGroups) ? node.triggerGroups.length : (hasCols ? geom.cols.length : 0);
    if (!hasCols && totalGroups === 0) return `松手把${condLabel}加入「${label}」的触发条件（作为第 1 个条件组）`;
    if (placement && placement.prepend) return `松手在「${label}」最左侧新增一个「或」条件组（横向排列：组内且、组间或）`;
    return `松手为「${label}」新增第 ${totalGroups + 1} 个「或」条件组（横向排列：组内且、组间或）`;
  }
  function attachCondToNode(node, cond, placement = null) {
    if (!node || !node.def || !cond) return false;
    const def = node.def;
    let ok = false;
    const joinGi = placement && placement.mode === 'and' && Number.isInteger(placement.groupIndex) ? placement.groupIndex : -1;
    const prepend = Boolean(placement && placement.mode !== 'and' && placement.prepend);
    if (node.kind === 'event') {
      if (!Array.isArray(def.conditionGroups)) def.conditionGroups = (Array.isArray(def.conditions) && def.conditions.length) ? [def.conditions] : [];
      delete def.conditions;
      if (joinGi >= 0 && Array.isArray(def.conditionGroups[joinGi])) def.conditionGroups[joinGi].push(cond);
      else if (prepend) def.conditionGroups.unshift([cond]);
      else def.conditionGroups.push([cond]);
      ok = true;
    } else if (node.kind === 'effect' && !node.inline) {
      def.manual = false;
      if (!Array.isArray(def.triggerGroups)) def.triggerGroups = (def.trigger && def.trigger.type !== 'manual') ? [[def.trigger]] : [];
      delete def.trigger;
      if (joinGi >= 0 && Array.isArray(def.triggerGroups[joinGi])) def.triggerGroups[joinGi].push(cond);
      else if (prepend) def.triggerGroups.unshift([cond]);
      else def.triggerGroups.push([cond]);
      ok = true;
    } else if (node.kind === 'motion') {
      if (isGroupArray(def.conditionGroups)) {
        def.conditions = normGroups(def.conditionGroups, def.conditions || []).flat();
        delete def.conditionGroups;
      }
      if (!Array.isArray(def.conditions)) def.conditions = [];
      def.conditions.push(cond);
      ok = true;
    }
    if (ok && cond.type === 'date') delete manualPositions[node.id];
    return ok;
  }
  // 把已吸附的触发小条件从所属节点的触发条件组里按引用移除（用于拖动已吸附菱形改挂 / 拆成浮动条件）
  function removeTriggerCond(ownerNode, cond) {
    if (!ownerNode || !ownerNode.def || !cond) return null;
    const def = ownerNode.def;
    if (ownerNode.kind === 'event') {
      if (!Array.isArray(def.conditionGroups)) def.conditionGroups = (Array.isArray(def.conditions) && def.conditions.length) ? [def.conditions] : [];
      delete def.conditions;
      const groups = def.conditionGroups;
      for (let gi = 0; gi < groups.length; gi += 1) {
        const arr = groups[gi];
        const idx = Array.isArray(arr) ? arr.indexOf(cond) : -1;
        if (idx >= 0) {
          arr.splice(idx, 1);
          let emptied = false;
          if (!arr.length) { groups.splice(gi, 1); emptied = true; }
          return { groupIndex: gi, emptied };
        }
      }
      return null;
    }
    if (ownerNode.kind === 'effect' && !ownerNode.inline) {
      def.manual = false;
      if (!Array.isArray(def.triggerGroups)) def.triggerGroups = (def.trigger && def.trigger.type !== 'manual') ? [[def.trigger]] : [];
      delete def.trigger;
      const groups = def.triggerGroups;
      for (let gi = 0; gi < groups.length; gi += 1) {
        const arr = groups[gi];
        const idx = Array.isArray(arr) ? arr.indexOf(cond) : -1;
        if (idx >= 0) {
          arr.splice(idx, 1);
          let emptied = false;
          if (!arr.length) { groups.splice(gi, 1); emptied = true; }
          return { groupIndex: gi, emptied };
        }
      }
      return null;
    }
    if (ownerNode.kind === 'motion') {
      if (isGroupArray(def.conditionGroups)) {
        def.conditions = normGroups(def.conditionGroups, def.conditions || []).flat();
        delete def.conditionGroups;
      }
      const list = Array.isArray(def.conditions) ? def.conditions : (def.conditions = []);
      const idx = list.indexOf(cond);
      if (idx >= 0) { list.splice(idx, 1); return { groupIndex: 0, emptied: false }; }
      return null;
    }
    return null;
  }
  function moveAttachedCond(sourceOwner, cond, sourceGroupIndex, targetNode, placement) {
    const sameNode = sourceOwner && targetNode && sourceOwner.id === targetNode.id;
    if (sameNode && placement && placement.mode === 'and' && placement.groupIndex === sourceGroupIndex) return false;
    const nextPlacement = placement ? { ...placement } : null;
    const joinGi = nextPlacement && nextPlacement.mode === 'and' && Number.isInteger(nextPlacement.groupIndex) ? nextPlacement.groupIndex : null;
    const rm = removeTriggerCond(sourceOwner, cond);
    if (!rm) return false;
    // 同一节点内移动：若原组因移空被删且排在被并入组之前，目标组下标要减 1
    if (sameNode && joinGi !== null && rm.emptied && rm.groupIndex < joinGi) nextPlacement.groupIndex = joinGi - 1;
    attachCondToNode(targetNode, cond, nextPlacement);
    return true;
  }
  function detachAttachedCond(sourceOwner, cond, cx, cy) {
    const rm = removeTriggerCond(sourceOwner, cond);
    if (!rm) return null;
    const uid = uniqueUid('c');
    draftConds.push({ uid, cond, cx, cy });
    return uid;
  }
  function attachEffectToParent(parentNode, effDef, optionIndex = 0) {
    if (!parentNode || !parentNode.def || !effDef) return false;
    if (!(parentNode.kind === 'event' || parentNode.kind === 'motion')) return false;
    const def = parentNode.def;
    // 动议的过期效果行也作为可吸附的「同组效果」对象
    if (parentNode.kind === 'motion' && optionIndex === 'exp') {
      if (!Array.isArray(def.expiryEffects)) def.expiryEffects = [];
      def.expiryEffects.push(effDef);
      return true;
    }
    if (!Array.isArray(def.options)) def.options = [];
    if (!def.options.length) def.options.push({ uid: uniqueUid('o'), text: '选项 1', conditions: [], conditionMode: 'all', effects: [] });
    const idx = Number.isInteger(optionIndex) && optionIndex >= 0 && optionIndex < def.options.length ? optionIndex : 0;
    const opt = def.options[idx];
    if (!Array.isArray(opt.effects)) opt.effects = [];
    opt.effects.push(effDef);
    return true;
  }
  // 新建一个并联选项（新的选项行）并放入该效果：与已有选项组是非同时触发的替代关系
  function attachEffectAsNewOption(parentNode, effDef) {
    if (!parentNode || !parentNode.def || !effDef) return false;
    if (!(parentNode.kind === 'event' || parentNode.kind === 'motion')) return false;
    const def = parentNode.def;
    if (!Array.isArray(def.options)) def.options = [];
    const n = def.options.length + 1;
    def.options.push({ uid: uniqueUid('o'), text: `选项 ${n}`, conditions: [], conditionMode: 'all', effects: [effDef] });
    return true;
  }
  function applyEffectToTarget(parentNode, effDef, target, pt = null) {
    if (!parentNode || !effDef || !target) return false;
    if (target.mode === 'series') return attachEffectToParent(parentNode, effDef, target.optionIndex);
    if (target.mode === 'diamond') return attachEffectToParent(parentNode, effDef, target.optionIndex ?? optionIndexAtPoint(pt, parentNode));
    // 并联：节点还没有任何「选项效果行」时先作为第 1 组（选项 1）；已有效果行则新建下一个并联选项
    if (!optionEffectRows(parentNode).length) return attachEffectToParent(parentNode, effDef, 0);
    return attachEffectAsNewOption(parentNode, effDef);
  }
  function distToBox(b, x, y) {
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
    return Math.hypot(dx, dy);
  }
  function nearestNodeAt(x, y, margin, kinds, excludeId = null) {
    let best = null; let bestD = Infinity;
    nodeList.forEach((n) => {
      if (!n.box || n.id === excludeId) return;
      if (!kinds.includes(n.kind)) return;
      if (n.kind === 'effect' && n.inline) return;
      const b = (n.kind === 'event' || n.kind === 'motion') && n.total && n.total.w
        ? { x: n.box.x, y: n.box.y, w: Math.max(n.box.w, n.total.w), h: Math.max(n.box.h, n.total.h) }
        : n.box;
      const d = distToBox(b, x, y);
      if (d <= margin && d < bestD) { best = n; bestD = d; }
    });
    return best;
  }
  // 事件 / 动议右侧按选项分行的内嵌效果：按落点所在的选项行决定加入哪个选项（0 起）；无可见效果行时归入第 1 个选项
  function optionIndexAtPoint(pt, parent) {
    if (!parent || !parent.def) return 0;
    const groups = (parent.optionGroups || []).filter((g) => typeof g.index === 'number' && Array.isArray(g.circles) && g.circles.length);
    if (!groups.length) return 0;
    if (pt) {
      let bestIdx = groups[0].index;
      let bestDy = Infinity;
      groups.forEach((g) => {
        const dy = Math.abs(pt.y - g.centerY);
        if (dy < bestDy) { bestDy = dy; bestIdx = g.index; }
      });
      return bestIdx;
    }
    return groups[0].index;
  }
  // 事件 / 动议右侧的效果行：同一行 = 同一选项的一组效果（串联/同时触发）；新建选项 = 并联/非同时触发
  function effectRowGroups(parent) {
    return (parent && parent.optionGroups ? parent.optionGroups : []).filter((g) => Array.isArray(g.circles) && g.circles.length && (typeof g.index === 'number' || g.index === 'exp'));
  }
  function optionEffectRows(parent) {
    return effectRowGroups(parent).filter((g) => typeof g.index === 'number');
  }
  function effectRowMetrics(parent, group) {
    const circles = group.circles;
    const rowH = parent.kind === 'motion' ? MOTION_EFFECT_H : 2 * R_INLINE;
    const first = circles[0];
    const last = circles[circles.length - 1];
    const left = first.box.x;
    const right = last.box.x + last.box.w;
    const hitLeft = Math.min(parent.box.x + parent.mainW - 6, left) - 6;
    const hitRight = right + 18;
    const hitTop = group.centerY - rowH / 2 - 9;
    const hitBottom = group.centerY + rowH / 2 + 9;
    return { index: group.index, centerY: group.centerY, rowH, left, right, hitLeft, hitRight, hitTop, hitBottom };
  }
  function effectRowAtPoint(parent, pt) {
    if (!parent || !parent.box || !pt) return null;
    let best = null;
    effectRowGroups(parent).forEach((g) => {
      const m = effectRowMetrics(parent, g);
      if (pt.x < m.hitLeft || pt.x > m.hitRight || pt.y < m.hitTop || pt.y > m.hitBottom) return;
      const dy = Math.abs(pt.y - m.centerY);
      if (!best || dy < best.dy) best = { group: g, optionIndex: m.index, centerY: m.centerY, metrics: m, dy };
    });
    return best;
  }
  function effectRowTargetAt(pt, excludeParentId = null) {
    if (!pt) return null;
    let best = null;
    nodeList.forEach((n) => {
      if (!n.box || n.id === excludeParentId) return;
      if (n.kind !== 'event' && n.kind !== 'motion') return;
      const row = effectRowAtPoint(n, pt);
      if (row && (!best || row.dy < best.row.dy)) best = { parent: n, row };
    });
    return best;
  }
  // 效果拖拽目标优先级：已有条件菱形列 > 已有同组效果行（串联）> 事件/动议本体（并联新选项）
  function effectSnapTargetAt(pt, excludeParentId = null) {
    if (!pt) return null;
    const dia = effectDiamondTargetAt(pt, excludeParentId);
    if (dia) return { parent: dia.node, mode: 'diamond', colIndex: dia.colIndex, optionIndex: optionIndexAtPoint(pt, dia.node) };
    const rowHit = effectRowTargetAt(pt, excludeParentId);
    if (rowHit) return { parent: rowHit.parent, mode: 'series', row: rowHit.row, optionIndex: rowHit.row.optionIndex };
    const parent = nearestNodeAt(pt.x, pt.y, 46, ['event', 'motion'], excludeParentId);
    if (parent) return { parent, mode: 'parallel' };
    return null;
  }
  function effectPlacementHint(target) {
    if (!target || !target.parent) return '松手把效果吸附到事件 / 动议';
    const p = target.parent;
    const label = p.name || p.code || p.id || '';
    const optNo = (Number.isInteger(target.optionIndex) ? target.optionIndex : 0) + 1;
    if (target.mode === 'diamond') return `松手把效果挂到「${label}」的条件菱形上（选项 ${optNo}，成为内嵌效果）`;
    if (target.mode === 'series') {
      const isExp = target.optionIndex === 'exp' || (target.row && target.row.group && target.row.group.index === 'exp');
      return isExp
        ? `松手把效果并入「${label}」的过期效果组（串联/同时触发的一组）`
        : `松手把效果并入「${label}」选项 ${optNo} 的同一组（串联/同时触发的一组）`;
    }
    if (!optionEffectRows(p).length) return `松手把效果加入「${label}」的第 1 组（选项 1，成为内嵌效果）`;
    const count = Array.isArray(p.def && p.def.options) ? p.def.options.length : optionEffectRows(p).length;
    return `松手为「${label}」新建第 ${count + 1} 个选项的效果组（并联/非同时触发）`;
  }
  function dateCondForMonth(monthIdx) {
    const mi = Math.max(0, Math.floor(Number(monthIdx) || 0));
    const total = START_YEAR * 12 + (START_MONTH - 1) + mi;
    return { type: 'date', year: Math.floor(total / 12), month: (total % 12) + 1 };
  }
  function monthAtX(x) {
    return clamp(Math.round((x - LEFT) / MONTH_W), 0, 720);
  }
  // 时间轴吸附带：从时间轴底板顶部（axisY - 46）向下一直到画布底部
  function isNearTimeline(pt) {
    return Boolean(pt) && pt.y >= axisY - 46;
  }
  function makeNewEffectDef(code) {
    return { uid: uniqueUid('d'), code, name: '新效果', months: 0, delayMonths: 0, manual: false, triggerGroups: [], vetoGroups: [], endGroups: [], mods: [{ target: 'empire:treasury', value: 1 }] };
  }

  // 新增实体（侧边栏拖入）
  function createEntity(kind, pt) {
    const canDate = kind === 'event' || kind === 'effect' || kind === 'motion';
    const inTimeline = canDate && isNearTimeline(pt);
    const month = monthAtX(pt.x);
    let reopenId = null;
    if (kind === 'event') {
      const code = uniqueCode('EV_', seed.events.map((e) => e.code));
      const def = { uid: uniqueUid('v'), code, name: '新事件', conditionGroups: [], vetoGroups: [], delayMonths: 0, selection: 'single', text: '', options: [{ uid: uniqueUid('o'), text: '选项 1', conditions: [], conditionMode: 'all', effects: [] }] };
      if (inTimeline) {
        addDateToDef('event', def, month);
        manualPositions[`event:${code}`] = { y: Math.max(laneStartY, pt.y - 32) };
      } else {
        manualPositions[`event:${code}`] = { x: pt.x - EVENT_W / 2, y: pt.y - 32 };
      }
      seed.events.push(def);
      reopenId = `node:event:${code}`;
    } else if (kind === 'effect') {
      // 与条件菱形同样的分流：已有条件菱形 / 已有同组效果行 → 并入；事件或动议本体 → 并联新选项（无效果行时先作为第 1 组）
      const tgt = effectSnapTargetAt(pt);
      const code = uniqueCode('FX_', allEffectCodes());
      const def = makeNewEffectDef(code);
      if (tgt) {
        applyEffectToTarget(tgt.parent, def, tgt, pt);
      } else {
        if (inTimeline) {
          addDateToDef('effect', def, month);
          manualPositions[`effect:${code}`] = { y: Math.max(laneStartY, pt.y - R_STANDALONE) };
        } else {
          manualPositions[`effect:${code}`] = { x: pt.x - R_STANDALONE, y: pt.y - R_STANDALONE };
        }
        seed.effects.push(def);
      }
      reopenId = `node:effect:${code}`;
    } else if (kind === 'motion') {
      const code = uniqueCode('MOT_', seed.motions.map((e) => e.code));
      const def = { uid: uniqueUid('m'), code, name: '新动议', group: 'reikland', kind: '提案', conditions: [], delayMonths: 0, countdown: 3, text: '', options: [{ uid: uniqueUid('o'), text: '选项 1', conditions: [], conditionMode: 'all', effects: [] }], expiryEffects: [] };
      if (inTimeline) {
        addDateToDef('motion', def, month);
        manualPositions[`motion:${code}`] = { y: Math.max(laneStartY, pt.y - 32) };
      } else {
        manualPositions[`motion:${code}`] = { x: pt.x - MOTION_W / 2, y: pt.y - 32 };
      }
      seed.motions.push(def);
      reopenId = `node:motion:${code}`;
    } else if (kind === 'edict') {
      const code = uniqueCode('ED_', seed.edicts.map((e) => e.code));
      seed.edicts.push({ uid: uniqueUid('e'), code, name: '新诏令', tag: '内政', text: '', visible: [], exec: [], eventCode: '' });
      manualPositions[`edict:${code}`] = { x: pt.x - SOURCE_W / 2, y: pt.y - SOURCE_H / 2 };
    } else if (kind === 'diplomacy') {
      const code = uniqueCode('DIP_', seed.diplomacy.map((e) => e.code));
      seed.diplomacy.push({ uid: uniqueUid('p'), code, name: '新外交', target: '', months: 3, eventCode: '', text: '', visible: [], exec: [] });
      manualPositions[`diplomacy:${code}`] = { x: pt.x - SOURCE_W / 2, y: pt.y - SOURCE_H / 2 };
    } else if (kind === 'action') {
      const code = uniqueCode('ACT_', seed.actions.map((e) => e.code));
      seed.actions.push({ uid: uniqueUid('ra'), code, name: '新行动', category: '内政', months: 1, eventCode: '', text: '', visible: [], exec: [] });
      manualPositions[`action:${code}`] = { x: pt.x - SOURCE_W / 2, y: pt.y - SOURCE_H / 2 };
    } else {
      return;
    }
    commitStructure(reopenId || null);
  }

  // 连线草稿与拖入关系
  const linkHintEl = document.getElementById('link-hint');
  function clearPendingLink() {
    pendingLink = null;
    if (linkHintEl) setHidden(linkHintEl, true);
    document.querySelectorAll('.node-source-pending').forEach((el) => el.classList.remove('node-source-pending'));
  }
  function setPendingLink(kind, fromId) {
    pendingLink = { kind: kind || 'normal', fromId };
    const from = nodes.get(fromId);
    const kindLabel = kind === 'veto' ? '否决 ×' : kind === 'cancel' ? '取消 ×' : '条件箭头';
    if (linkHintEl) {
      setHidden(linkHintEl, false);
      linkHintEl.textContent = `已从「${from ? (from.name || from.code || from.id) : fromId}」选择「${kindLabel}」起点，请点击目标节点完成连线。按 Esc 取消。`;
    }
  }
  function sourceNodeToCondition(node) {
    if (!node) return null;
    if (node.kind === 'event') return { type: 'eventDone', code: node.code };
    if (node.kind === 'effect') return { type: 'effectActive', code: node.code };
    if (node.kind === 'motion') return { type: 'motionActive', code: node.code };
    if (node.kind === 'edict') return { type: 'edictIssued', code: node.code };
    if (node.kind === 'action') return { type: 'actionDone', code: node.code };
    return null;
  }
  function showLinkError(text) {
    if (linkHintEl) {
      setHidden(linkHintEl, false);
      linkHintEl.textContent = text;
    } else {
      window.alert(text);
    }
  }
  function completeConnection(pending, targetId) {
    const kind = pending.kind || 'normal';
    const fromId = pending.fromId;
    clearPendingLink();
    if (fromId === targetId) { showLinkError('起点和终点不能相同。'); return; }
    const fromNode = nodes.get(fromId);
    const toNode = nodes.get(targetId);
    if (!fromNode || !toNode) return;

    if (fromNode.isDraftGate) {
      if (kind === 'normal' && toNode.kind === 'effect' && toNode.inline) { showLinkError('内嵌效果不能作为普通触发目标；请改用否决或取消。'); return; }
      if (toNode.kind === 'gate') { showLinkError('与门不能直接连到另一个与门。'); return; }
      if (!['event', 'effect', 'motion'].includes(toNode.kind)) { showLinkError('与门只能指向事件、效果或动议。'); return; }
      if (kind === 'cancel' && toNode.kind === 'event') { showLinkError('事件不支持取消 ×，只能否决 ×。'); return; }
      if ((kind === 'veto' || kind === 'cancel') && toNode.kind === 'motion') { showLinkError('动议只支持普通条件箭头。'); return; }
      fromNode.draftGate.output = { targetId, linkKind: kind };
      commitStructure(null);
      return;
    }
    if (toNode.isDraftGate) {
      if (kind !== 'normal') { showLinkError('与门输入只接受普通条件箭头。'); return; }
      const cond = sourceNodeToCondition(fromNode);
      if (!cond) { showLinkError('该节点不能作为条件来源。'); return; }
      toNode.draftGate.inputs.push(cond);
      commitStructure(null);
      return;
    }
    const cond = sourceNodeToCondition(fromNode);
    if (!cond) { showLinkError('该节点不能作为条件来源。'); return; }
    let changed = false;
    if (toNode.kind === 'event') {
      const def = toNode.def;
      if (kind === 'normal') {
        if (!Array.isArray(def.conditionGroups)) def.conditionGroups = (Array.isArray(def.conditions) && def.conditions.length) ? [def.conditions] : [];
        delete def.conditions;
        def.conditionGroups.push([cond]); changed = true;
      } else if (kind === 'veto') {
        ensureArray(def, 'vetoGroups').push([cond]); changed = true;
      } else showLinkError('事件不支持取消 ×，只能使用否决 ×。');
    } else if (toNode.kind === 'effect') {
      const def = toNode.def;
      if (toNode.inline) {
        if (kind === 'veto') { ensureArray(def, 'vetoGroups').push([cond]); changed = true; }
        else if (kind === 'cancel') {
          ensureArray(def, 'endGroups');
          if (!def.endGroups.length && def.end) def.endGroups.push([def.end]);
          delete def.end;
          def.endGroups.push([cond]); changed = true;
        } else showLinkError('内嵌效果由选项触发，普通条件请连到独立效果或事件。');
      } else if (kind === 'normal') {
        def.manual = false;
        if (!Array.isArray(def.triggerGroups)) def.triggerGroups = (def.trigger && def.trigger.type !== 'manual') ? [[def.trigger]] : [];
        delete def.trigger;
        def.triggerGroups.push([cond]); changed = true;
      } else if (kind === 'veto') {
        ensureArray(def, 'vetoGroups').push([cond]); changed = true;
      } else {
        ensureArray(def, 'endGroups');
        if (!def.endGroups.length && def.end) def.endGroups.push([def.end]);
        delete def.end;
        def.endGroups.push([cond]); changed = true;
      }
    } else if (toNode.kind === 'motion') {
      if (kind === 'normal') {
        const def = toNode.def;
        if (Array.isArray(def.conditionGroups) && def.conditionGroups.length) {
          def.conditions = def.conditionGroups.flat();
          delete def.conditionGroups;
        }
        ensureArray(def, 'conditions').push(cond); changed = true;
      } else showLinkError('动议只支持普通条件箭头。');
    } else {
      showLinkError('目标节点不能接收该关系。');
    }
    if (changed) {
      commitStructure(null);
    }
  }

  // 侧边栏拖拽：拖动过程中实时预览落点结果（加入目标 / 新建浮动 / 时间轴定位）
  function clampedDropSvgPoint(clientX, clientY) {
    const rawPt = clientToSvg(clientX, clientY);
    return { x: Math.max(rawPt.x, 110), y: Math.max(rawPt.y, 36) };
  }
  function paletteDropInfo(payload, pt) {
    if (payload === 'new:cond' || payload === 'new:datecond') {
      const target = condDropTargetAt(pt.x, pt.y);
      if (target) {
        const condNote = payload === 'new:datecond' ? `日期条件 ${monthLabel(isNearTimeline(pt) ? monthAtX(pt.x) : 5)}` : '条件';
        const place = condDropPlacement(target, pt);
        const snapCol = place.mode === 'and' && Number.isInteger(place.colIndex) ? { nodeId: target.id, colIndex: place.colIndex } : null;
        return { nodeId: target.id, hint: condPlacementHint(target, place, condNote), snapCol };
      }
      if (payload === 'new:datecond' && isNearTimeline(pt)) return { nodeId: null, hint: `松手新建浮动日期条件（${monthLabel(monthAtX(pt.x))}；可继续拖到事件 / 效果 / 动议上吸附）` };
      return { nodeId: null, hint: '松手在空白处新建浮动条件（不会自动加入任何节点；可继续拖到事件 / 效果 / 动议上吸附）' };
    }
    if (payload === 'new:effect') {
      const tgt = effectSnapTargetAt(pt);
      if (tgt) return { nodeId: tgt.parent.id, hint: effectPlacementHint(tgt), snapEffect: tgt };
      if (isNearTimeline(pt)) return { nodeId: null, hint: `松手新建带日期条件的效果：${monthLabel(monthAtX(pt.x))}` };
      return { nodeId: null, hint: '松手新建独立效果（不自动挂到事件 / 动议；可再拖到事件 / 动议右侧选项、已有条件菱形或事件本体上绑定）' };
    }
    if (payload === 'new:event' || payload === 'new:motion') {
      const noun = payload === 'new:event' ? '事件' : '动议';
      if (isNearTimeline(pt)) return { nodeId: null, hint: `松手新建${noun}并吸附到时间轴 ${monthLabel(monthAtX(pt.x))}` };
      return { nodeId: null, hint: `松手新建自由摆放的${noun}（无日期条件，不进入时间轴）` };
    }
    if (payload === 'new:gate') return { nodeId: null, hint: '松手新建草稿与门' };
    return { nodeId: null, hint: '' };
  }
  document.querySelectorAll('.pal-item').forEach((item) => {
    item.addEventListener('dragstart', (event) => {
      dragPayload = item.dataset.palette || null;
      if (event.dataTransfer && dragPayload) {
        event.dataTransfer.setData('text/plain', dragPayload);
        event.dataTransfer.effectAllowed = 'copy';
      }
    });
    item.addEventListener('dragend', () => {
      dragPayload = null;
      setSnapHighlight(null);
      if (!pendingLink) setDragHint('');
    });
  });
  viewport.addEventListener('dragover', (event) => {
    if (!dragPayload) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (dragPayload.startsWith('rel:')) {
      const el = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-node]') || null;
      const id = el?.getAttribute('data-node') || null;
      setSnapHighlight(id);
      if (id) {
        const n = nodes.get(id);
        const kindLabel = dragPayload === 'rel:veto' ? '否决 ×' : dragPayload === 'rel:cancel' ? '取消 ×' : '条件箭头';
        setDragHint(`松手从「${n ? (n.name || n.code || id) : id}」开始「${kindLabel}」连线（松手后再点击目标节点完成连线）`);
      } else if (!pendingLink) setDragHint('');
      return;
    }
    if (dragPayload.startsWith('new:')) {
      const info = paletteDropInfo(dragPayload, clampedDropSvgPoint(event.clientX, event.clientY));
      if (info.snapEffect) setEffectSnapHighlight(info.snapEffect);
      else if (info.snapCol) setSnapDiamondHighlight(nodes.get(info.snapCol.nodeId), info.snapCol.colIndex);
      else setSnapHighlight(info.nodeId);
      setDragHint(info.hint);
    }
  });
  viewport.addEventListener('dragleave', () => {
    setSnapHighlight(null);
    if (!pendingLink) setDragHint('');
  });
  viewport.addEventListener('drop', (event) => {
    event.preventDefault();
    const payload = dragPayload || (event.dataTransfer ? event.dataTransfer.getData('text/plain') : '');
    dragPayload = null;
    setSnapHighlight(null);
    if (!payload) return;
    // 空画布时引导文案在 SVG 上方，按在引导上会得到负坐标；统一夹到画布可见起点
    const pt = clampedDropSvgPoint(event.clientX, event.clientY);
    if (payload.startsWith('rel:')) {
      const kind = payload.slice(4);
      const el = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-node]');
      if (el && el.getAttribute('data-node')) setPendingLink(kind, el.getAttribute('data-node'));
      else showLinkError('请把箭头拖到起点节点或草稿与门上。');
      return;
    }
    if (payload === 'new:gate') {
      const uid = uniqueUid('gate');
      draftGates.push({ uid, kind: 'and', cx: pt.x, cy: pt.y, inputs: [], output: null });
      commitStructure(`node:draftgate:${uid}`);
      return;
    }
    if (payload === 'new:cond' || payload === 'new:datecond') {
      const nearTimeline = isNearTimeline(pt);
      const cond = payload === 'new:datecond'
        ? dateCondForMonth(nearTimeline ? monthAtX(pt.x) : 5)
        : { type: 'status', target: 'treasury', op: '>=', tier: 3 };
      const target = condDropTargetAt(pt.x, pt.y);
      if (target) {
        attachCondToNode(target, cond, condDropPlacement(target, pt));
        commitStructure(`node:${target.id}`);
      } else {
        const uid = uniqueUid('c');
        draftConds.push({ uid, cond, cx: pt.x, cy: pt.y });
        commitStructure(`node:draftcond:${uid}`);
      }
      return;
    }
    if (payload.startsWith('new:')) createEntity(payload.slice(4), pt);
  });

  // 画布内拖动节点（吸附：条件菱形→实体左下方、效果圆→事件/动议右侧、带日期节点→时间轴按月）
  let snapHighlightEl = null;
  let condColGuideEl = null;
  let effectRowGuideEl = null;
  function clearCondColHighlight() {
    if (condColGuideEl) condColGuideEl.style.display = 'none';
    svg.querySelectorAll('.drop-target-col').forEach((el) => el.classList.remove('drop-target-col'));
  }
  function clearEffectRowHighlight() {
    if (effectRowGuideEl) effectRowGuideEl.style.display = 'none';
    svg.querySelectorAll('.drop-target-row').forEach((el) => el.classList.remove('drop-target-row'));
  }
  // 高亮整个节点（事件 / 动议 / 效果本体），同时清除菱形列 / 效果行高亮
  function setSnapHighlight(nodeId) {
    clearCondColHighlight();
    clearEffectRowHighlight();
    const prev = snapHighlightEl;
    let el = null;
    if (nodeId) el = [...svg.querySelectorAll('[data-node]')].find((x) => x.getAttribute('data-node') === nodeId) || null;
    if (prev && prev !== el) prev.classList.remove('drop-target');
    if (el) el.classList.add('drop-target');
    snapHighlightEl = el;
  }
  // 高亮某个具体菱形列（作为独立吸附对象，与节点本体高亮互斥）
  function setSnapDiamondHighlight(node, colIndex) {
    const prev = snapHighlightEl;
    if (prev) prev.classList.remove('drop-target');
    snapHighlightEl = null;
    clearCondColHighlight();
    clearEffectRowHighlight();
    if (!node || !node.box) return;
    const geom = condClusterGeom(node);
    if (!geom || !Number.isInteger(colIndex) || !geom.cols[colIndex]) return;
    const col = geom.cols[colIndex];
    if (!condColGuideEl) {
      condColGuideEl = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      condColGuideEl.setAttribute('class', 'cond-col-guide');
      condColGuideEl.setAttribute('pointer-events', 'none');
      condColGuideEl.setAttribute('rx', '5');
      svg.appendChild(condColGuideEl);
    }
    const padTop = DIA_RY + 9;
    const padBottom = DIA_RY + 10;
    condColGuideEl.setAttribute('x', col.centerX - COND_COL_HALF - 2);
    condColGuideEl.setAttribute('y', col.top - padTop);
    condColGuideEl.setAttribute('width', DIA_COL_GAP + 4);
    condColGuideEl.setAttribute('height', (col.bottom - col.top) + padTop + padBottom);
    condColGuideEl.style.display = '';
    svg.querySelectorAll('[data-cond-drag]').forEach((el) => {
      if (el.dataset.colOwner === node.id && Number(el.dataset.colIndex) === colIndex) el.classList.add('drop-target-col');
    });
  }
  // 高亮某一行已有内嵌效果（同一选项的一组，串联 / 同时触发）
  function setSnapEffectHighlight(parent, row) {
    const prev = snapHighlightEl;
    if (prev) prev.classList.remove('drop-target');
    snapHighlightEl = null;
    clearCondColHighlight();
    clearEffectRowHighlight();
    if (!parent || !row || !row.metrics || !row.group) return;
    const m = row.metrics;
    if (!effectRowGuideEl) {
      effectRowGuideEl = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      effectRowGuideEl.setAttribute('class', 'effect-row-guide');
      effectRowGuideEl.setAttribute('pointer-events', 'none');
      effectRowGuideEl.setAttribute('rx', '6');
      svg.appendChild(effectRowGuideEl);
    }
    const padX = 7;
    const padY = 7;
    effectRowGuideEl.setAttribute('x', m.left - padX);
    effectRowGuideEl.setAttribute('y', m.centerY - m.rowH / 2 - padY);
    effectRowGuideEl.setAttribute('width', (m.right - m.left) + padX * 2);
    effectRowGuideEl.setAttribute('height', m.rowH + padY * 2);
    effectRowGuideEl.style.display = '';
    const ids = new Set(row.group.circles.map((c) => c.id));
    svg.querySelectorAll('[data-node^="effect:"]').forEach((el) => {
      if (ids.has(el.getAttribute('data-node'))) el.classList.add('drop-target-row');
    });
  }
  // 按效果吸附目标统一分发高亮：菱形列 / 效果行 / 事件本体
  function setEffectSnapHighlight(target) {
    if (!target || !target.parent) { setSnapHighlight(null); return; }
    if (target.mode === 'diamond' && Number.isInteger(target.colIndex)) setSnapDiamondHighlight(target.parent, target.colIndex);
    else if (target.mode === 'series' && target.row) setSnapEffectHighlight(target.parent, target.row);
    else setSnapHighlight(target.parent.id);
  }
  function setDragHint(text) {
    if (!linkHintEl) return;
    if (text) { setHidden(linkHintEl, false); linkHintEl.textContent = text; }
    else if (!pendingLink) setHidden(linkHintEl, true);
  }
  // 时间轴吸附参考线
  let timelineGuideEl = null;
  function setTimelineGuide(month) {
    if (!timelineGuideEl) {
      timelineGuideEl = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      timelineGuideEl.setAttribute('class', 'tl-snap-guide');
      timelineGuideEl.setAttribute('pointer-events', 'none');
      svg.appendChild(timelineGuideEl);
    }
    if (month === null || month === undefined) { timelineGuideEl.style.display = 'none'; return; }
    const x = tickX(month);
    timelineGuideEl.setAttribute('x1', x);
    timelineGuideEl.setAttribute('x2', x);
    timelineGuideEl.setAttribute('y1', axisY - 24);
    timelineGuideEl.setAttribute('y2', Math.max(laneStartY + 120, baseH - 20));
    timelineGuideEl.style.display = '';
  }
  // 拖动落点吸附判定（拖动过程中节点始终自由跟随指针，这里只判断松手后会吸附到哪里）
  function computeDragSnap(st, pt, dx, dy) {
    if (!st.moved) return null;
    // 已吸附的触发小条件菱形：拖到菱形列 / 事件本体 → 改挂；拖到空白 → 拆成浮动条件
    if (st.kind === 'attached-cond') {
      const target = condDropTargetAt(pt.x, pt.y);
      if (target) return { kind: 'move-cond', target, placement: condDropPlacement(target, pt) };
      return { kind: 'detach-cond', x: st.origX + dx + st.w / 2, y: st.origY + dy + st.h / 2 };
    }
    const node = st.node;
    if (!node) return null;
    const cx = st.origX + dx + st.w / 2;
    const cy = st.origY + dy + st.h / 2;
    // 内嵌效果：落到已有同组效果行→改并到该选项；落到同一事件本体→拆成并联新选项；其它事件/动议（含条件菱形）→改挂；时间轴→解绑带日期；空白→解绑自由；留在原行附近→复位
    if (node.kind === 'effect' && node.inline) {
      const parent = node.parent;
      if (!parent || !parent.box) return null;
      const snapT = effectSnapTargetAt(pt);
      if (snapT) {
        if (snapT.parent.id === parent.id) {
          if (snapT.mode === 'series' && snapT.row) {
            if (snapT.optionIndex === node.optionIndex) return null;
            return { kind: 'rebind', target: parent, effectTarget: snapT, optionIndex: snapT.optionIndex };
          }
          if (snapT.mode === 'parallel' && pointInBox(parent.box, pt.x, pt.y)) {
            return { kind: 'rebind', target: parent, effectTarget: snapT, optionIndex: 'new' };
          }
          return null;
        }
        return { kind: 'rebind', target: snapT.parent, effectTarget: snapT, optionIndex: snapT.optionIndex, viaDiamond: snapT.mode === 'diamond', colIndex: snapT.colIndex ?? null };
      }
      const pw = Math.max(parent.box.w, parent.total?.w || 0);
      const ph = Math.max(parent.box.h, parent.total?.h || 0);
      const pad = 10;
      const inside = cx >= parent.box.x - pad && cx <= parent.box.x + pw + pad && cy >= parent.box.y - pad && cy <= parent.box.y + ph + pad;
      if (inside) return null;
      if (isNearTimeline(pt)) return { kind: 'unbind-date', month: monthAtX(cx) };
      return { kind: 'unbind' };
    }
    // 独立效果：已有条件菱形 / 已有同组效果行（串联） / 事件或动议本体（并联）
    if (node.kind === 'effect' && !node.inline) {
      const snapT = effectSnapTargetAt(pt, node.id);
      if (snapT) return { kind: 'attach-effect', target: snapT.parent, effectTarget: snapT, optionIndex: snapT.optionIndex, viaDiamond: snapT.mode === 'diamond', colIndex: snapT.colIndex ?? null };
    }
    if (node.isDraftCond) {
      const target = condDropTargetAt(pt.x, pt.y, node.id);
      if (target) return { kind: 'attach-cond', target, placement: condDropPlacement(target, pt) };
    }
    if (node.isDraftGate) return null;
    const canDate = (node.kind === 'event' || node.kind === 'motion' || (node.kind === 'effect' && !node.inline));
    // 落点在时间轴附近：松手时吸附到月份刻度（已有日期条件则改写日期，无日期则添加日期条件）
    if (canDate && isNearTimeline(pt)) {
      const hasDate = node.dateMonth !== null && node.dateMonth !== undefined;
      const month = monthAtX(cx);
      return hasDate ? { kind: 'date', month } : { kind: 'newdate', month };
    }
    return null;
  }
  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pendingLink) return;
    if (event.target.closest?.('.edge-group')) return;
    const pt = clientToSvg(event.clientX, event.clientY);
    // 已吸附在节点下方的触发小条件菱形：可拖出 / 改挂到其它列或事件 / 拆成浮动条件
    const condEl = event.target.closest?.('[data-cond-drag]');
    if (condEl) {
      const cid = condEl.getAttribute('data-cond-drag');
      const dt = detailTargets.get(cid);
      if (!dt || dt.kind !== 'cond' || !dt.cond || !dt.ownerNode) return;
      const rect = condEl.getBoundingClientRect();
      const tl = clientToSvg(rect.left, rect.top);
      const br = clientToSvg(rect.right, rect.bottom);
      const x = Math.min(tl.x, br.x);
      const y = Math.min(tl.y, br.y);
      const gIndex = Number(condEl.dataset.groupIndex);
      dragState = {
        kind: 'attached-cond', condId: cid, cond: dt.cond, ownerNode: dt.ownerNode,
        sourceGroupIndex: Number.isInteger(gIndex) ? gIndex : 0,
        nodeEl: condEl, startX: pt.x, startY: pt.y, origX: x, origY: y,
        w: Math.abs(br.x - tl.x), h: Math.abs(br.y - tl.y),
        moved: false, pointerId: event.pointerId, captured: false, snap: null, lastPt: pt,
      };
      return;
    }
    const nodeEl = event.target.closest?.('[data-node]');
    if (!nodeEl) return;
    const nodeId = nodeEl.getAttribute('data-node');
    const node = nodes.get(nodeId);
    if (!node || !node.box) return;
    dragState = {
      nodeEl, node, startX: pt.x, startY: pt.y, origX: node.box.x, origY: node.box.y,
      w: node.box.w || node.mainW || 0, h: node.box.h || node.mainH || 0,
      moved: false, pointerId: event.pointerId, captured: false, snap: null, lastPt: pt,
    };
  });
  svg.addEventListener('pointermove', (event) => {
    if (!dragState) return;
    const node = dragState.node;
    const pt = clientToSvg(event.clientX, event.clientY);
    dragState.lastPt = pt;
    const dx = pt.x - dragState.startX;
    const dy = pt.y - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) > 3) {
      dragState.moved = true;
      dragState.nodeEl.classList.add('node-dragging');
      document.body.classList.add('is-dragging');
      // 只有真正开始拖动时才捕获指针，避免普通点击被重定向到 svg 导致点不开详情
      try { svg.setPointerCapture(dragState.pointerId); dragState.captured = true; } catch { /* ignore */ }
    }
    if (!dragState.moved) return;
    const snap = computeDragSnap(dragState, pt, dx, dy);
    dragState.snap = snap;
    // 始终自由跟随指针（两轴都不锁定），松手时再按落点决定是否吸附
    dragState.nodeEl.setAttribute('transform', `translate(${dx.toFixed(1)} ${dy.toFixed(1)})`);
    if (snap && (snap.kind === 'date' || snap.kind === 'newdate')) {
      setSnapHighlight(null);
      setTimelineGuide(snap.month);
      setDragHint(snap.kind === 'date'
        ? `松手吸附到时间轴：${monthLabel(snap.month)} · 改写日期条件（纵向保留当前高度，可自由上下排布）`
        : `松手吸附到时间轴：${monthLabel(snap.month)} · 添加日期条件（纵向保留当前高度，可自由上下排布）`);
    } else if (snap && snap.kind === 'attach-effect') {
      setTimelineGuide(null);
      setEffectSnapHighlight(snap.effectTarget);
      setDragHint(effectPlacementHint(snap.effectTarget));
    } else if (snap && snap.kind === 'attach-cond') {
      setTimelineGuide(null);
      if (snap.placement && snap.placement.mode === 'and' && Number.isInteger(snap.placement.colIndex)) setSnapDiamondHighlight(snap.target, snap.placement.colIndex);
      else setSnapHighlight(snap.target.id);
      setDragHint(condPlacementHint(snap.target, snap.placement, '条件'));
    } else if (snap && snap.kind === 'move-cond') {
      setTimelineGuide(null);
      const sameCol = dragState.kind === 'attached-cond' && snap.target.id === dragState.ownerNode.id
        && snap.placement && snap.placement.mode === 'and' && snap.placement.groupIndex === dragState.sourceGroupIndex;
      if (sameCol) {
        setSnapHighlight(null);
        setDragHint('仍在原条件组：松手复位；拖到节点本体可新建「或」组，拖到空白可拆成浮动条件');
      } else {
        if (snap.placement && snap.placement.mode === 'and' && Number.isInteger(snap.placement.colIndex)) setSnapDiamondHighlight(snap.target, snap.placement.colIndex);
        else setSnapHighlight(snap.target.id);
        setDragHint(condPlacementHint(snap.target, snap.placement, '条件'));
      }
    } else if (snap && snap.kind === 'detach-cond') {
      setTimelineGuide(null);
      setSnapHighlight(null);
      setDragHint('松手把该条件从节点拆下，成为浮动条件（可继续拖到其它菱形列 / 事件上）');
    } else if (snap && snap.kind === 'unbind') {
      setTimelineGuide(null);
      setSnapHighlight(null);
      setDragHint(`松手把「${node.name || node.code}」解绑为独立效果（保留代号 ${node.code}，其它条件引用不断链）`);
    } else if (snap && snap.kind === 'unbind-date') {
      setTimelineGuide(snap.month);
      setSnapHighlight(null);
      setDragHint(`松手解绑为独立效果并吸附时间轴：${monthLabel(snap.month)}（添加日期条件）`);
    } else if (snap && snap.kind === 'rebind') {
      setTimelineGuide(null);
      setEffectSnapHighlight(snap.effectTarget);
      const movingLabel = node.name || node.code;
      setDragHint(effectPlacementHint(snap.effectTarget).replace('松手把效果', `松手把「${movingLabel}」`));
    } else if (node && node.kind === 'effect' && node.inline) {
      setSnapHighlight(null);
      setTimelineGuide(null);
      setDragHint('仍在所属节点范围内：松手会复位；拖到事件本体可拆成并联新选项，拖到空白可解绑为独立效果');
    } else {
      setSnapHighlight(null);
      setTimelineGuide(null);
      setDragHint('');
    }
    if (event.cancelable) event.preventDefault();
  });
  function endNodeDrag(event) {
    if (!dragState) return;
    if (event && event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return;
    const st = dragState;
    dragState = null;
    document.body.classList.remove('is-dragging');
    st.nodeEl.classList.remove('node-dragging');
    st.nodeEl.removeAttribute('transform');
    setSnapHighlight(null);
    setTimelineGuide(null);
    clearCondColHighlight();
    clearEffectRowHighlight();
    if (st.captured && event && event.type !== 'lostpointercapture') { try { svg.releasePointerCapture(st.pointerId); } catch { /* ignore */ } }

    const cancelled = !event || event.type === 'pointercancel' || event.type === 'lostpointercapture';
    if (cancelled) {
      if (st.moved) suppressClickUntil = performance.now() + 300;
      if (!pendingLink) setDragHint('');
      return;
    }
    if (!st.moved) return;
    suppressClickUntil = performance.now() + 400;
    const pt = Number.isFinite(event.clientX) ? clientToSvg(event.clientX, event.clientY) : (st.lastPt || { x: st.startX, y: st.startY });
    const dx = pt.x - st.startX;
    const dy = pt.y - st.startY;
    const snap = computeDragSnap(st, pt, dx, dy) || st.snap;
    if (!snap) setDragHint('');
    if (st.kind === 'attached-cond') {
      if (snap && snap.kind === 'move-cond') {
        const changed = moveAttachedCond(st.ownerNode, st.cond, st.sourceGroupIndex, snap.target, snap.placement);
        if (!changed) { setDragHint(''); return; }
        commitStructure(`node:${snap.target.id}`);
        return;
      }
      if (snap && snap.kind === 'detach-cond') {
        const uid = detachAttachedCond(st.ownerNode, st.cond, snap.x, snap.y);
        if (!uid) return;
        commitStructure(`node:draftcond:${uid}`);
        return;
      }
      return;
    }
    const node = st.node;
    const newX = st.origX + dx;
    const newY = st.origY + dy;

    if (node.kind === 'effect' && node.inline) {
      if (snap && (snap.kind === 'unbind' || snap.kind === 'unbind-date')) {
        const def = unbindRawInline(node.def, {
          dateMonth: snap.kind === 'unbind-date' ? snap.month : null,
          pos: snap.kind === 'unbind' ? { x: newX, y: newY } : null,
        });
        commitStructure(`node:effect:${def.code}`);
        return;
      }
      if (snap && snap.kind === 'rebind') {
        detachInlineRaw(node.def);
        applyEffectToTarget(snap.target, node.def, snap.effectTarget, pt);
        commitStructure(`node:effect:${node.code}`);
        return;
      }
      return;
    }

    if (snap && snap.kind === 'date') {
      shiftNodeDates(node, snap.month);
      manualPositions[node.id] = { y: Math.max(laneStartY, newY) };
      commitStructure(`node:${node.id}`);
      return;
    }
    if (snap && snap.kind === 'newdate') {
      if (addDateToDef(node.kind, node.def, snap.month)) {
        manualPositions[node.id] = { y: Math.max(laneStartY, newY) };
      }
      commitStructure(`node:${node.id}`);
      return;
    }
    if (snap && snap.kind === 'attach-effect') {
      const def = node.def;
      const idx = seed.effects.indexOf(def);
      if (idx >= 0) seed.effects.splice(idx, 1);
      delete manualPositions[node.id];
      applyEffectToTarget(snap.target, def, snap.effectTarget, pt);
      commitStructure(`node:effect:${node.code}`);
      return;
    }
    if (snap && snap.kind === 'attach-cond') {
      const idx = draftConds.indexOf(node.draftCond);
      if (idx >= 0) draftConds.splice(idx, 1);
      attachCondToNode(snap.target, node.cond, snap.placement);
      commitStructure(`node:${snap.target.id}`);
      return;
    }

    if (node.isDraftGate) {
      node.draftGate.cx = newX + GATE_W / 2;
      node.draftGate.cy = newY + GATE_H / 2;
    } else if (node.isDraftCond) {
      node.draftCond.cx = newX + DIA_RX;
      node.draftCond.cy = newY + DIA_RY;
    } else {
      manualPositions[node.id] = { x: newX, y: newY };
    }
    commitStructure(`node:${node.id}`);
  }
  svg.addEventListener('pointerup', endNodeDrag);
  svg.addEventListener('pointercancel', endNodeDrag);
  svg.addEventListener('lostpointercapture', endNodeDrag);

  // Esc 取消待连接；Delete / Backspace 删除当前选中的连线
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && pendingLink) { clearPendingLink(); event.stopPropagation(); return; }
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if (!activeDetailId || !String(activeDetailId).startsWith('edge:')) return;
    const t = event.target;
    if (t && t.matches && t.matches('input, textarea, select, [contenteditable="true"]')) return;
    event.preventDefault();
    requestDeleteEdge(activeDetailId);
  });

  // 导出 / 清除草稿
  function buildExportSeed() {
    const out = cloneData(seed);
    draftGates.forEach((dg) => {
      if (!dg || !dg.output || !Array.isArray(dg.inputs) || !dg.inputs.length) return;
      const targetId = String(dg.output.targetId || '');
      const linkKind = dg.output.linkKind === 'veto' ? 'veto' : dg.output.linkKind === 'cancel' ? 'cancel' : 'normal';
      const inputs = dg.inputs.map((c) => cloneData(c));
      if (targetId.startsWith('event:')) {
        const ev = out.events.find((e) => `event:${e.code}` === targetId);
        if (!ev) return;
        if (linkKind === 'normal') {
          if (!Array.isArray(ev.conditionGroups)) ev.conditionGroups = (Array.isArray(ev.conditions) && ev.conditions.length) ? [ev.conditions] : [];
          delete ev.conditions;
          ev.conditionGroups.push(inputs);
        } else if (linkKind === 'veto') {
          ensureArray(ev, 'vetoGroups').push(inputs);
        }
      } else if (targetId.startsWith('effect:')) {
        const code = targetId.slice('effect:'.length);
        let eff = out.effects.find((e) => e.code === code);
        let inline = false;
        if (!eff) {
          inline = true;
          for (const ev of out.events) for (const opt of arr(ev.options)) for (const x of arr(opt.effects)) if (x.code === code) eff = x;
          for (const m of out.motions) {
            for (const opt of arr(m.options)) for (const x of arr(opt.effects)) if (x.code === code) eff = x;
            for (const x of arr(m.expiryEffects)) if (x.code === code) eff = x;
          }
        }
        if (!eff) return;
        if (!inline && linkKind === 'normal') {
          if (!Array.isArray(eff.triggerGroups)) eff.triggerGroups = (eff.trigger && eff.trigger.type !== 'manual') ? [[eff.trigger]] : [];
          delete eff.trigger;
          eff.manual = false;
          eff.triggerGroups.push(inputs);
        } else if (linkKind === 'veto') {
          ensureArray(eff, 'vetoGroups').push(inputs);
        } else if (linkKind === 'cancel') {
          if (!Array.isArray(eff.endGroups)) eff.endGroups = eff.end ? [[eff.end]] : [];
          delete eff.end;
          eff.endGroups.push(inputs);
        }
      } else if (targetId.startsWith('motion:')) {
        const m = out.motions.find((x) => `motion:${x.code}` === targetId);
        if (m && linkKind === 'normal') {
          if (Array.isArray(m.conditionGroups) && m.conditionGroups.length) { m.conditions = m.conditionGroups.flat(); delete m.conditionGroups; }
          ensureArray(m, 'conditions').push(...inputs);
        }
      }
    });
    const stripRuntime = (item, keys) => keys.forEach((key) => { delete item[key]; });
    out.effects.forEach((item) => stripRuntime(item, ['triggered', 'autoFired', 'delayCount', 'delayMonth']));
    out.events.forEach((item) => stripRuntime(item, ['autoFired', 'delayCount', 'delayMonth']));
    out.motions.forEach((item) => stripRuntime(item, ['autoFired', 'delayCount', 'delayMonth']));
    out.exportedAt = new Date().toISOString();
    return out;
  }
  function downloadFile(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function runExport(kind) {
    const flushRes = flushDraft();
    const payload = buildExportSeed();
    if (kind === 'js') {
      const text = `/* 帝国编年 · 正式内容种子（由事件与效果路线图导出，可用此文件覆盖 content/ekf-content.js） */\nwindow.__EKF_CONTENT__ = ${JSON.stringify(payload, null, 2)};\n`;
      downloadFile('ekf-content.js', text, 'application/javascript');
    } else {
      downloadFile('ekf-content-draft.json', JSON.stringify(payload, null, 2), 'application/json');
    }
    if (!flushRes.ok && !flushRes.conflict && !flushRes.quarantined) {
      lastStatusOverride = `已导出当前内存内容，但草稿未落盘（保存失败，更改仍在当前页面内存中）`;
      updateDraftStatus();
      renderNotices();
    }
  }
  document.getElementById('export-seed')?.addEventListener('click', () => runExport('js'));
  document.getElementById('export-json')?.addEventListener('click', () => runExport('json'));

  function writeClearTombstone() {
    const rd = safeGetItem(localStorage, DRAFT_KEY);
    let existingRev = 0;
    if (rd.ok && rd.value) {
      try { const p = JSON.parse(rd.value); if (p && Number(p.revision) > 0) existingRev = Number(p.revision); } catch { /* ignore */ }
    }
    const nextRev = Math.max(lastKnownRevision, existingRev) + 1;
    const tomb = { schemaVersion: DRAFT_SCHEMA_VERSION, cleared: true, revision: nextRev, writerId: WRITER_ID, updatedAt: Date.now(), baseSeedHash: currentSeedHash };
    const text = JSON.stringify(tomb);
    const wr = safeSetItem(localStorage, DRAFT_KEY, text);
    if (!wr.ok) {
      const rm = safeRemoveItem(localStorage, DRAFT_KEY);
      if (rm.ok) {
        lastSeenRawFromStorage = null;
        lastKnownRevision = nextRev;
        return { ok: true, mode: 'remove', revision: nextRev };
      }
      return { ok: false, error: wr.error };
    }
    lastKnownRevision = nextRev;
    lastSeenRawFromStorage = text;
    return { ok: true, mode: 'tombstone', revision: nextRev };
  }

  function replaceSeedContents(content) {
    const next = normalizeSeed(cloneData(isPlainObject(content) ? content : {}));
    Object.keys(seed).forEach((key) => { delete seed[key]; });
    Object.keys(next).forEach((key) => { seed[key] = next[key]; });
  }
  function applyEnvelopeToMemory(env) {
    replaceSeedContents(env.content);
    Object.keys(manualPositions).forEach((key) => { delete manualPositions[key]; });
    if (isPlainObject(env.manualPositions)) Object.assign(manualPositions, cloneData(env.manualPositions));
    draftGates.length = 0;
    arr(env.draftGates).filter(isPlainObject).forEach((dg) => {
      const copy = cloneData(dg);
      if (!copy.uid) copy.uid = makeUid('gate');
      if (!Array.isArray(copy.inputs)) copy.inputs = [];
      draftGates.push(copy);
    });
    draftConds.length = 0;
    arr(env.draftConds).filter((dc) => isPlainObject(dc) && isPlainObject(dc.cond)).forEach((dc) => {
      const copy = cloneData(dc);
      if (!copy.uid) copy.uid = makeUid('c');
      draftConds.push(copy);
    });
    baseSeedHash = typeof env.baseSeedHash === 'string' && env.baseSeedHash ? env.baseSeedHash : currentSeedHash;
    hasDraftInMemory = true;
    quarantineState = null;
    lastSaveError = null;
    dirty = false;
    multiTabConflict = null;
  }
  function resetMemoryToOfficialSeed() {
    replaceSeedContents(RAW_SEED);
    Object.keys(manualPositions).forEach((k) => { delete manualPositions[k]; });
    draftGates.length = 0;
    draftConds.length = 0;
    baseSeedHash = currentSeedHash;
    dirty = false;
    lastSaveError = null;
    lastSavedAt = null;
    hasDraftInMemory = false;
    legacyDraftNotice = false;
    seedMismatchActive = false;
    quarantineState = null;
    multiTabConflict = null;
    lastStatusOverride = '';
  }
  function resetToOfficialAndTombstone(statusText) {
    cancelSaveTimer();
    const wr = writeClearTombstone();
    resetMemoryToOfficialSeed();
    refreshView({ detailId: null });
    lastStatusOverride = wr.ok ? statusText : `${statusText}（存储写入受限，已先在内存恢复正式种子；旧存储清除失败）`;
    updateDraftStatus();
    renderNotices();
    return wr.ok;
  }

  document.getElementById('clear-draft')?.addEventListener('click', () => {
    const rd = safeGetItem(localStorage, DRAFT_KEY);
    let storedHasDraft = false;
    if (rd.ok && typeof rd.value === 'string' && rd.value) {
      try { const p = JSON.parse(rd.value); storedHasDraft = Boolean(p && typeof p === 'object' && p.cleared !== true && p.content); }
      catch { storedHasDraft = true; }
    }
    if (!hasDraftInMemory && !dirty && !quarantineState && !storedHasDraft) { window.alert('当前没有本地草稿。'); return; }
    if (!window.confirm('确定放弃本地草稿，重新读取正式种子吗？')) return;
    resetToOfficialAndTombstone('已清除本地草稿，当前为正式种子');
  });

  function formatTimeHMS(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  function updateDraftStatus() {
    if (!draftStatusEl) return;
    let text;
    if (quarantineState) {
      text = `草稿已隔离保护：当前显示正式种子${dirty ? '，有暂存内存更改未写入原草稿' : ''}（可下载原始草稿备份或恢复正式种子）`;
    } else if (multiTabConflict) {
      text = '多标签冲突：本地有未保存更改，未覆盖另一标签版本（更改仍在当前页面内存中）';
    } else if (lastSaveError) {
      const errName = lastSaveError.name && lastSaveError.name !== 'Error' ? lastSaveError.name : (lastSaveError.message || '写入失败');
      text = `保存失败（草稿未落盘）：更改仍在当前页面内存中（${errName}）· 可点「重试保存草稿」或导出`;
    } else if (dirty || saveTimer) {
      text = `未保存更改（编辑中，约0.4秒后自动保存）· ${seedMismatchActive ? '本地草稿分支' : '本地草稿'}`;
    } else if (lastStatusOverride) {
      text = lastStatusOverride;
    } else if (hasDraftInMemory) {
      if (legacyDraftNotice) {
        text = '已载入本地草稿（旧版草稿已迁移，下次保存自动升级格式）· 点「导出 JS」覆盖 content/ekf-content.js';
      } else if (lastSavedAt) {
        text = `已保存 ${formatTimeHMS(lastSavedAt)}（修订 ${lastKnownRevision}） · 本地草稿已落盘 · 点「导出 JS」覆盖 content/ekf-content.js`;
      } else {
        text = `已载入本地草稿（修订 ${lastKnownRevision}） · 点「导出 JS」覆盖 content/ekf-content.js`;
      }
    } else {
      text = '数据源：content/ekf-content.js（正式种子）';
    }
    if (draftStatusEl.textContent !== text) draftStatusEl.textContent = text;
  }

  function renderNotices() {
    const banners = [];
    if (quarantineState) {
      banners.push({
        kind: 'quarantine', level: 'error',
        msg: `本地草稿存在问题，已自动隔离保护：${quarantineState.reason}。原草稿存储未被自动覆盖，当前先加载正式种子供页面使用。${quarantineState.backupSaved ? '原始字符串已备份到本地备份键。' : '本地备份键写入受限，请点下方按钮下载原始草稿备份。'}`,
        buttons: [
          { action: 'download-backup', label: '下载原始草稿备份' },
          { action: 'recover-seed', label: '恢复正式种子并清除旧草稿' },
        ],
      });
    }
    if (multiTabConflict) {
      banners.push({
        kind: 'conflict', level: 'error',
        msg: `多标签页草稿冲突：${multiTabConflict.reason || '另一标签页有更新'}。当前页面未保存的修改仍完整保留在内存中，未静默覆盖。`,
        buttons: [
          { action: 'conflict-load', label: '载入另一标签版本' },
          { action: 'conflict-overwrite', label: '确认用当前页面版本覆盖' },
        ],
      });
    }
    if (seedMismatchActive) {
      banners.push({
        kind: 'seed-mismatch', level: 'warn',
        msg: '正式种子 content/ekf-content.js 已发生变化，与当前本地草稿记录的基线不一致。当前正在查看本地草稿分支而非新正式种子，草稿与手动排布尚未丢弃。',
        buttons: [
          { action: 'seed-keep-draft', label: '继续使用草稿（设为新基线）' },
          { action: 'seed-use-official', label: '改用正式种子（尽量保留手动排布位置）' },
        ],
      });
    }
    if (lastSaveError && !quarantineState) {
      const errText = lastSaveError.message || lastSaveError.name || String(lastSaveError);
      banners.push({
        kind: 'save-error', level: 'error',
        msg: `保存失败：草稿未能写入本地存储，更改仍在当前页面内存中（${errText}）。恢复存储后可重试保存，或直接导出备份。`,
        buttons: [{ action: 'retry-save', label: '重试保存草稿' }],
      });
    } else if (legacyDraftNotice && !quarantineState && !multiTabConflict) {
      banners.push({
        kind: 'legacy', level: 'info',
        msg: '已载入旧版本地草稿：手动排布位置（manualPositions）、草稿与门与浮动条件均已完整保留；首次保存后会自动升级为新版草稿格式。',
        buttons: [],
      });
    }
    const html = banners.map((b) => `<div class="draft-banner draft-banner--${b.level}" data-banner-kind="${esc(b.kind)}" role="status"><span class="draft-banner__msg">${esc(b.msg)}</span><div class="draft-banner__actions">${b.buttons.map((btn) => `<button type="button" data-draft-action="${esc(btn.action)}">${esc(btn.label)}</button>`).join('')}</div></div>`).join('');
    if (noticesEl.getAttribute('data-rendered') !== html) {
      noticesEl.innerHTML = html;
      noticesEl.setAttribute('data-rendered', html);
      syncDetailTop();
    }
  }

  function handleDraftAction(action) {
    if (action === 'download-backup') {
      if (!quarantineState) return;
      let isJson = false;
      try { JSON.parse(quarantineState.raw); isJson = true; } catch { isJson = false; }
      downloadFile(isJson ? 'ekf-draft-backup.json' : 'ekf-draft-backup.txt', quarantineState.raw, 'text/plain;charset=utf-8');
      return;
    }
    if (action === 'recover-seed') {
      resetToOfficialAndTombstone('已恢复正式种子并清除旧草稿');
      return;
    }
    if (action === 'retry-save') {
      saveDraft();
      return;
    }
    if (action === 'seed-keep-draft') {
      baseSeedHash = currentSeedHash;
      seedMismatchActive = false;
      lastStatusOverride = '';
      dirty = true;
      saveDraft();
      updateDraftStatus();
      renderNotices();
      return;
    }
    if (action === 'seed-use-official') {
      cancelSaveTimer();
      replaceSeedContents(RAW_SEED); // 保留 manualPositions（及既有手动坐标）不丢位置
      baseSeedHash = currentSeedHash;
      seedMismatchActive = false;
      hasDraftInMemory = true;
      dirty = true;
      lastStatusOverride = '';
      refreshView({ detailId: activeDetailId });
      saveDraft();
      updateDraftStatus();
      renderNotices();
      return;
    }
    if (action === 'conflict-load') {
      const rd = safeGetItem(localStorage, DRAFT_KEY);
      const raw = rd.ok ? rd.value : (multiTabConflict ? multiTabConflict.incomingRaw : null);
      let parsed = null;
      if (typeof raw === 'string' && raw) {
        try { parsed = JSON.parse(raw); } catch { parsed = null; }
      }
      cancelSaveTimer();
      if (raw === null || (parsed && parsed.cleared === true)) {
        resetMemoryToOfficialSeed();
        lastKnownRevision = Math.max(lastKnownRevision, parsed && Number(parsed.revision) > 0 ? Number(parsed.revision) : 0);
        lastSeenRawFromStorage = raw;
        refreshView({ detailId: null });
        lastStatusOverride = '已载入另一标签状态（当前为正式种子）';
        updateDraftStatus();
        renderNotices();
        return;
      }
      if (parsed && isPlainObject(parsed)) {
        const check = validateDraftEnvelope(parsed);
        if (check.ok && !check.tombstone && !auditSeedCodes(parsed.content).length) {
          applyEnvelopeToMemory(parsed);
          lastKnownRevision = Number(parsed.revision) > 0 ? Number(parsed.revision) : 0;
          lastSavedAt = Number(parsed.updatedAt) > 0 ? Number(parsed.updatedAt) : Date.now();
          lastSeenRawFromStorage = raw;
          lastSaveError = null;
          dirty = false;
          multiTabConflict = null;
          legacyDraftNotice = false;
          seedMismatchActive = baseSeedHash !== currentSeedHash;
          refreshView({ detailId: activeDetailId });
          updateDraftStatus();
          renderNotices();
          return;
        }
      }
      window.alert('无法载入另一标签版本：存储当前不可读或内容无效，本地修改仍保留在内存中。');
      return;
    }
    if (action === 'conflict-overwrite') {
      cancelSaveTimer();
      dirty = true;
      lastStatusOverride = '';
      saveDraft({ force: true });
      return;
    }
  }

  function onDraftStorageEvent(event) {
    if (event.key !== DRAFT_KEY && event.key !== null) return;
    const newRaw = event.key === null ? null : event.newValue;
    if (newRaw === lastSeenRawFromStorage) return;
    let parsed = null;
    let parseOk = true;
    if (typeof newRaw === 'string' && newRaw) {
      try { parsed = JSON.parse(newRaw); } catch { parseOk = false; }
    }
    if (parsed && isPlainObject(parsed) && parsed.writerId === WRITER_ID) {
      lastSeenRawFromStorage = newRaw;
      return;
    }
    const isCleared = newRaw === null || (isPlainObject(parsed) && parsed.cleared === true);
    const incomingRev = parsed && Number(parsed.revision) > 0 ? Number(parsed.revision) : 0;
    let loadable = isCleared;
    if (!isCleared && parseOk && isPlainObject(parsed)) {
      const check = validateDraftEnvelope(parsed);
      if (check.ok && !check.tombstone && !auditSeedCodes(parsed.content).length) loadable = true;
    }
    // 本地有未保存修改或防抖 pending（或隔离标签自身有未落盘修改）时绝不覆盖内存
    if (dirty || saveTimer || (quarantineState && dirty)) {
      multiTabConflict = {
        incomingRaw: newRaw,
        incomingRevision: incomingRev,
        isTombstone: isCleared,
        reason: isCleared ? '另一标签页已清除本地草稿' : '另一标签页写入了草稿变更（含外部旧版无 revision / 低 revision 写入）',
      };
      renderNotices();
      updateDraftStatus();
      return;
    }
    // 外部内容无法安全载入时不更新基准与内存，给用户冲突选择入口，避免后续静默覆盖
    if (!loadable) {
      multiTabConflict = {
        incomingRaw: newRaw,
        incomingRevision: incomingRev,
        reason: '另一标签页写入了无法安全自动载入的草稿内容，当前页面内存未改动',
      };
      renderNotices();
      updateDraftStatus();
      return;
    }
    cancelSaveTimer();
    if (isCleared) {
      resetMemoryToOfficialSeed();
      lastKnownRevision = incomingRev;
      lastStatusOverride = '另一标签页已清除草稿，已同步为正式种子';
    } else {
      applyEnvelopeToMemory(parsed);
      lastKnownRevision = incomingRev;
      lastSavedAt = Number(parsed.updatedAt) > 0 ? Number(parsed.updatedAt) : null;
      legacyDraftNotice = false;
      seedMismatchActive = baseSeedHash !== currentSeedHash;
      lastStatusOverride = '';
    }
    lastSeenRawFromStorage = newRaw;
    refreshView({ detailId: activeDetailId, rebuildDetail: true, preserveFocus: true });
    updateDraftStatus();
    renderNotices();
  }
  window.addEventListener('storage', onDraftStorageEvent);
  window.addEventListener('pagehide', () => { flushDraft(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDraft(); });

  // 清理旧版整页重载遗留的 sessionStorage 键（全部走安全封装）
  ['ekf.tree.reopen', 'ekf.tree.reopenScroll', 'ekf.tree.reopenViewport'].forEach((key) => safeRemoveItem(sessionStorage, key));

  window.__EKF_TREE__ = {
    saveDraft: (opts) => saveDraft(opts),
    flushDraft: () => flushDraft(),
    refreshView: (opts) => refreshView(opts),
    getState: () => ({
      dirty, lastKnownRevision, writerId: WRITER_ID, baseSeedHash, currentSeedHash,
      hasDraftInMemory, quarantined: Boolean(quarantineState), seedMismatchActive,
      manualPositions, draftGates, draftConds, lastSaveError: lastSaveError ? String(lastSaveError.message || lastSaveError) : null,
    }),
  };

  refreshView({ detailId: null, rebuildDetail: true, preserveFocus: false });
  renderNotices();
  updateDraftStatus();
})();
