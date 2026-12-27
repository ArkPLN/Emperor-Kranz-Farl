/* ==========================================================
   帝国编年 · 正式内容种子
   ----------------------------------------------------------
   玩家入口（index.html）与开发入口（dev.html）都会在 app.js 之前加载本文件。
   - 玩家模式只读取本文件，不读写 localStorage 中的定义。
   - 开发模式优先读取 localStorage；没有本地存档时使用本文件。
   - 可在工作台点「发布」生成新的 ekf-content.js，覆盖本文件即可。

   数据格式与工作台「导出」的 JSON 相同：
   {
     format: 'ekf-content', version: 1,
     effects: [], events: [], motions: [], edicts: [],
     diplomacy: [], actions: [],
     armyTypes: [], allyFactions: [], armyUnits: [], allyUnits: []
   }
   空数组表示“没有正式内容”，军队 / 盟友会使用内置占位编制。
   ========================================================== */
window.__EKF_CONTENT__ = {
  format: 'ekf-content',
  version: 1,
  effects: [],
  events: [],
  motions: [],
  edicts: [],
  diplomacy: [],
  actions: [],
  armyTypes: [],
  allyFactions: [],
  armyUnits: [],
  allyUnits: [],
};
