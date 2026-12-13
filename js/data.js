/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  data.js
 *  规则常量 / 经济数值 / 干员 / 枪械 / 配件
 *
 *  【数据来源说明】
 *  A = 官方「黑潮爆破作战百科」经济·技能·枪械价目表（官方小程序，多篇攻略转载）
 *  B = 官方模式介绍 / 地图介绍（回合时长、购买阶段、下包拆包、引爆倒计时、地图结构）
 *  C = 2026-10-15 官方平衡性更新公告（引爆 45s→50s；标准枪击败 400→500；
 *      回合胜利 3200→3300；二连败 3000→3100；三连败 3600→3800；
 *      武器伤害与价格调整；蜂医 / 牧羊人 / 旅人 技能调整）
 *  D = 官方干员技能说明 / 官方试玩报道（技能名称与效果、静步无声、无需急停）
 *  ? = 未查到权威来源，为实现需要设定的数值（已在「规则核对清单」中全部列明）
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});

  /* ------------------------------------------------------ 回合与胜负 【B】【C】 */
  var RULES = {
    ROUND_TIME: 115,        // 单回合 1 分 55 秒        【B】官方：1分55秒
    BUY_TIME: 30,           // 开局购买/准备阶段 30 秒   【B】官方：30秒
    PLANT_TIME: 4,          // 安放炸弹 4 秒（期间不能移动/开火）【A】【B】
    DEFUSE_TIME: 6,         // 拆除炸弹 6 秒（期间不能移动/开火）【A】【B】
    FUSE: 50,               // 引爆倒计时：45 → 50 秒    【B】+【C】10-15 更新
    HALF: 6,                // 半场 6 回合，打完攻守互换   【用户确认】
    WIN_ROUNDS: 7,          // 常规赛先拿 7 分获胜         【用户确认】
    REGULATION: 12,         // 常规赛共 12 回合（6+6）     【用户确认】
    OT_TARGET: 8,           // 加时赛先到 8 分获胜         【用户确认】
    OT_SWAP_EVERY: true,    // 加时赛每一回合都攻防转换     【用户确认】
    OT_START_MONEY: 6000,   // 加时赛资金固定 6000         【用户确认】【A】
    OT_VOTE: true,          // 6:6 时投票决定平局或加赛     【用户确认】
    TEAM_SIZE: 5,           // 5v5                      【B】
    MAX_HP: 100,
    ARMOR_MITIGATION: 0.35, // 护甲减伤系数提升至 35%   【D】模式平衡调整
    ARMOR_MAX: 100,         // 护甲耐久上限             【?】
    FRIENDLY_FIRE: false    // 队友伤害关闭             【?】
  };

  /* ---------------------------------------------------------- 经济 【A】【C】 */
  var ECON = {
    START_MONEY: 800,        // 每半场第一回合固定 800   【A】
    MONEY_CAP: 8000,         // 经济上限                 【?】官方未公布；按最贵配置（AWM 5500+改装 1200+头甲 1000）设定，避免后期钱花不完

    KILL_SKILL: 200,         // 技能击败 +200            【A】
    KILL_PISTOL: 200,        // 手枪击败 +200            【A】
    KILL_STANDARD: 500,      // 标准枪击败 400 → 500     【A】+【C】
    KILL_ELITE: 200,         // 精锐枪击败 +200          【A】
    KILL_SPECIAL: 100,       // 特种枪击败 +100          【A】
    ASSIST_ZOYA: 100,        // 佐娅被动：助攻额外 +100  【A】

    PLANT_SELF: 300,         // 安装炸弹：个人 +300      【A】
    PLANT_TEAM: 300,         // 安装炸弹：全队各 +300    【A】
    DEFUSE_REWARD: 0,        // 拆除炸弹：无奖励（官方表为 0）【A】

    WIN: 3300,               // 回合胜利 3200 → 3300     【A】+【C】
    LOSE: 2400,              // 回合失败补偿 2400        【A】
    LOSE_PASSIVE_ATK: 1000,  // 进攻方消极战败（未下包且存活）1000 【A】
    LOSE_STREAK_2: 3100,     // 二连败 3000 → 3100       【A】+【C】
    LOSE_STREAK_3: 3800,     // 三连败（封顶）3600 → 3800【A】+【C】
    OFFLINE_COMP: 600,       // 队友离线补偿 600（首回合不生效）【A】
    OT_START_MONEY: 6000,    // 加时赛初始资金 6000      【A】

    ARMOR_PRICE: 600,        // 护甲 600                 【A】
    HELMET_ARMOR_PRICE: 1000,// 头盔+护甲 1000           【A】
    ARMOR_REFILL_PRICE: 300, // 护甲补充                 【?】

    SELL_RATIO: 0.6          // 拾取装备变卖折扣         【?】官方未公布售价公式
  };

  /* ------------------------------------------------------ 枪械档位 【A】【B】 */
  // 改装预算上限：手枪 200 / 标准 600 / 精锐 800 / 特种 1200（个别 2000）【B】
  var TIERS = {
    pistol: { name: '手枪', budget: 200, color: '#9aa7b4' },
    standard: { name: '标准', budget: 600, color: '#4ade80' },
    elite: { name: '精锐', budget: 800, color: '#60a5fa' },
    special: { name: '特种', budget: 1200, color: '#f59e0b' }
  };

  /* -------------------------------------------------- 配件（局内爆改） 【A】【B】【D】 */
  // 官方确认：瞄具 / 枪口 / 枪管 / 前握把 / 后握把 / 枪托 / 弹匣 全部开放，可局内随时改枪。
  // 官方属性面板五项：后坐力控制 / 据枪稳定性 / 操控速度 / 优势射程 / 腰际射击精度。
  // 以下配件名与效果取自官方改枪攻略与实测数据；stat 为该配件在官方面板上的增减。
  var ATTACH = {
    sight: {
      name: '瞄具',
      opts: [
        { id: 'iron', name: '机械瞄具', cost: 0, zoom: 1.0, acc: 0, stat: {} },
        { id: 'reddot', name: 'AP5000 反射式瞄准镜', cost: 150, zoom: 1.15, acc: 0.06, stat: { 操控速度: -1 } },
        { id: 'holo', name: 'UHX 全息瞄准镜', cost: 200, zoom: 1.2, acc: 0.08, stat: { 操控速度: -2 } },
        { id: 'x3', name: '3 倍镜', cost: 300, zoom: 1.7, acc: 0.05, stat: { 操控速度: -4 } },
        { id: 'x8', name: '8 倍战术镜', cost: 500, zoom: 2.6, acc: 0.02, stat: { 操控速度: -8, 优势射程: 8 } }
      ]
    },
    muzzle: {
      name: '枪口',
      opts: [
        { id: 'none', name: '无', cost: 0, recoil: 1, stat: {} },
        { id: 'vert_comp', name: '沙暴垂直补偿器', cost: 200, recoil: 0.75, stat: { 后坐力控制: 9 } },
        { id: 'horiz_comp', name: '堡垒水平补偿器', cost: 200, recoilH: 0.70, acc: 0.03, stat: { 后坐力控制: 9 } },
        { id: 'supp', name: '实用消音器', cost: 250, recoil: 0.95, range: 0.95, silent: true, stat: { 后坐力控制: 5, 优势射程: -5 } },
        { id: 'spider', name: '蛛网钛制退器', cost: 300, recoil: 0.93, hip: 8, stat: { 腰际射击精度: 8, 后坐力控制: 7, 据枪稳定性: -2 } }
      ]
    },
    barrel: {
      name: '枪管',
      opts: [
        { id: 'std', name: '标准枪管', cost: 0, dmg: 1, recoil: 1, mv: 1, range: 1, stat: {} },
        { id: 'short', name: '短突击枪管', cost: 150, dmg: 0.96, recoil: 1.05, mv: 1.06, range: 0.90, hip: 6, ads: 1.15, stat: { 操控速度: 8, 腰际射击精度: 6, 优势射程: -10, 后坐力控制: -5 } },
        { id: 'long', name: '实用标准枪管', cost: 250, dmg: 1.04, recoil: 0.95, mv: 0.97, range: 1.15, acc: 0.05, ads: 0.90, stat: { 优势射程: 15, 后坐力控制: 5, 操控速度: -5 } },
        { id: 'heavy', name: '重型长枪管', cost: 400, dmg: 1.06, recoil: 0.92, mv: 0.93, range: 1.40, acc: 0.07, ads: 0.85, stat: { 优势射程: 40, 后坐力控制: 5, 操控速度: -8 } }
      ]
    },
    grip: {
      name: '前握把',
      opts: [
        { id: 'none', name: '无', cost: 0, recoil: 1, stat: {} },
        { id: 'vert', name: '幻影垂直握把', cost: 200, recoil: 0.70, stat: { 后坐力控制: 8 } },
        { id: 'angled', name: 'K1 精英斜角握把', cost: 180, recoilH: 0.85, ads: 1.12, acc: 0.03, stat: { 后坐力控制: 4, 操控速度: 4 } },
        { id: 'resonant', name: '共振人体工程握把', cost: 250, recoil: 0.72, acc: 0.04, stat: { 后坐力控制: 7, 据枪稳定性: 3 } },
        { id: 'bipod', name: '轻型脚架', cost: 220, recoil: 1, proneRecoil: 0.15, stat: { 后坐力控制: 6, 操控速度: -3 } }
      ]
    },
    reargrip: {
      name: '后握把',
      opts: [
        { id: 'std', name: '标准后握把', cost: 0, recoil: 1, stat: {} },
        { id: 'm7', name: 'M7 稳定后握把', cost: 150, recoil: 0.90, stat: { 后坐力控制: 4 } },
        { id: 'scorpion', name: '天蝎座后握把', cost: 200, ads: 1.12, recoil: 0.96, stat: { 操控速度: 12 } }
      ]
    },
    stock: {
      name: '枪托',
      opts: [
        { id: 'std', name: '标准枪托', cost: 0, recoil: 1, mv: 1, stat: {} },
        { id: 'tac', name: '实用战术枪托', cost: 150, recoil: 0.90, stat: { 后坐力控制: 4 } },
        { id: 'skeleton', name: '骨架狙击枪托', cost: 250, recoil: 1.04, ads: 1.14, acc: 0.05, hip: -6, stat: { 操控速度: 8, 据枪稳定性: 6, 后坐力控制: -4, 腰际射击精度: -16 } },
        { id: 'heavy', name: 'CT 增强型后托', cost: 300, recoil: 0.84, mv: 0.96, ads: 0.94, stat: { 后坐力控制: 8, 据枪稳定性: 4, 操控速度: -4 } }
      ]
    },
    mag: {
      name: '弹匣',
      opts: [
        { id: 'std', name: '标准弹匣', cost: 0, mag: 1, reload: 1, stat: {} },
        { id: 'ext', name: '扩容弹匣', cost: 200, mag: 1.5, reload: 1.05, ads: 0.97, stat: { 容量: 50, 操控速度: -2 } },
        { id: 'fast', name: '快速弹匣', cost: 180, mag: 1, reload: 0.78, stat: { 操控速度: 3 } },
        { id: 'drum', name: '大容量弹鼓', cost: 350, mag: 2.0, reload: 1.15, ads: 0.93, stat: { 容量: 100, 操控速度: -5 } }
      ]
    }
  };

  /* ------------------------------------------------------------- 枪械 【A】【C】 */
  // price = 局内实际购买价（官方价目表；【C】为 10-15 更新后的价格）
  // 伤害·射速·弹匣：官方仅公布部分（标注【C】者），其余按枪械原型设定【?】
  // 官方明确提到过的枪名：G17 / 沙漠之鹰 / .357左轮 / MP5 / 勇士 / QBZ95-1 / SKS /
  //   S12K / Vector / 汤姆逊 / M4A1 / AKM / AUG / SCAR / KC17 / MK4 / PKM / M700 /
  //   SR-25 / ASVAL / MDR / FS-12 / MP7 / K437 / SP-25 / M72 / M82 / AWM
  var WEAPONS = [
    // ── 手枪档（改装预算 200）──────────────────────────────────────────
    { id: 'g17', name: 'G17', tier: 'pistol', price: 50, dmg: 26, rpm: 400, mag: 17, reload: 1.6, recoil: 0.55, spread: 0.020, range: 40, sfx: 'pistol', auto: false, hs: 2.0, src: 'A', note: '官方：手枪局标配 G17' },
    { id: 'qsz92g', name: 'QSZ92G', tier: 'pistol', price: 100, dmg: 30, rpm: 380, mag: 15, reload: 1.7, recoil: 0.6, spread: 0.019, range: 42, sfx: 'pistol', auto: false, hs: 2.0, src: 'A' },
    { id: 'b93r', name: '93R', tier: 'pistol', price: 200, dmg: 24, rpm: 600, mag: 20, reload: 1.9, recoil: 0.7, spread: 0.022, range: 38, sfx: 'pistol', auto: false, burst: 3, hs: 1.9, src: 'A' },
    { id: 'g18', name: 'G18', tier: 'pistol', price: 350, dmg: 24, rpm: 900, mag: 33, reload: 2.0, recoil: 0.85, spread: 0.030, range: 32, sfx: 'smg', auto: true, hs: 1.7, src: 'A' },
    { id: 'm1911', name: 'M1911', tier: 'pistol', price: 400, dmg: 38, rpm: 320, mag: 8, reload: 1.9, recoil: 0.8, spread: 0.015, range: 45, sfx: 'pistol', auto: false, hs: 2.1, src: 'A' },
    { id: 'deagle', name: '沙漠之鹰', tier: 'pistol', price: 760, dmg: 55, rpm: 220, mag: 7, reload: 2.2, recoil: 1.25, spread: 0.012, range: 60, sfx: 'pistol', auto: false, hs: 2.0, src: 'A', note: '【C】胸部倍率 1→1.375，初速 340→450' },
    { id: 'revolver', name: '.357 左轮', tier: 'pistol', price: 800, dmg: 62, rpm: 180, mag: 6, reload: 2.6, recoil: 1.3, spread: 0.010, range: 90, sfx: 'pistol', auto: false, hs: 1.8, src: 'A', note: '【C】优势射程改为全距离无衰减，初速 340→650' },

    // ── 标准档（改装预算 600）──────────────────────────────────────────
    { id: 'mp5', name: 'MP5', tier: 'standard', price: 1340, dmg: 27, rpm: 800, mag: 30, reload: 2.0, recoil: 0.58, spread: 0.026, range: 40, sfx: 'smg', auto: true, hs: 1.7, src: 'A' },
    { id: 'smg45', name: 'SMG45', tier: 'standard', price: 1450, dmg: 26, rpm: 750, mag: 25, reload: 2.0, recoil: 0.6, spread: 0.027, range: 38, sfx: 'smg', auto: true, hs: 1.7, src: 'A' },
    { id: 'vector', name: 'Vector', tier: 'standard', price: 1500, dmg: 23, rpm: 1100, mag: 25, reload: 1.9, recoil: 0.62, spread: 0.028, range: 34, sfx: 'smg', auto: true, hs: 1.7, src: '?', note: '民间流派：腰射 Vector + 70 发弹鼓' },
    { id: 'warrior', name: '勇士', tier: 'standard', price: 1600, dmg: 30, rpm: 700, mag: 30, reload: 2.1, recoil: 0.68, spread: 0.022, range: 52, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'qbz951', name: 'QBZ95-1', tier: 'standard', price: 1800, dmg: 33, rpm: 650, mag: 30, reload: 2.3, recoil: 0.72, spread: 0.020, range: 56, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'sks', name: 'SKS', tier: 'standard', price: 1800, dmg: 45, rpm: 350, mag: 20, reload: 2.4, recoil: 1.0, spread: 0.014, range: 70, sfx: 'rifle', auto: false, hs: 1.9, src: 'A' },
    { id: 's12k', name: 'S12K', tier: 'standard', price: 1800, dmg: 15, pellets: 8, rpm: 200, mag: 5, reload: 2.8, recoil: 1.4, spread: 0.075, minSpread: 0.030, range: 18, falloff: [1.0, 0.55, 0.25], sfx: 'shot', auto: false, hs: 1.2, src: 'A', note: '霰弹枪：单发 8 颗弹丸，散布有下限（急停只缩小不归零），距离衰减明显' },
    { id: 'thompson', name: '汤姆逊', tier: 'standard', price: 1700, dmg: 32, rpm: 700, mag: 30, reload: 2.2, recoil: 0.75, spread: 0.028, range: 40, sfx: 'smg', auto: true, hs: 1.6, src: 'C', note: '【C】衰减 0.85/0.75/0.65→0.8/0.7/0.6；先进枪身头部 1.9→1.6、腹部 1→0.9' },

    // ── 精锐档（改装预算 800）──────────────────────────────────────────
    { id: 'asval', name: 'AS Val', tier: 'elite', price: 2500, dmg: 36, rpm: 900, mag: 20, reload: 2.1, recoil: 0.7, spread: 0.020, range: 50, sfx: 'rifle', auto: true, hs: 1.8, src: 'C', note: '【C】价格 2700→2500' },
    { id: 'm700', name: 'M700', tier: 'elite', price: 2480, dmg: 77, rpm: 250, mag: 10, reload: 3.0, recoil: 1.3, spread: 0.006, range: 110, sfx: 'sniper', baseZoom: 4, auto: false, hs: 2.2, src: 'C', note: '【C】半自动基础伤害 100→77，腹部倍率 1→0.9，全自动头部倍率 2.5→2.2' },
    { id: 'scarch', name: 'SCAR-H', tier: 'elite', price: 2600, dmg: 42, rpm: 600, mag: 20, reload: 2.6, recoil: 0.95, spread: 0.016, range: 65, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'kc17', name: 'KC17', tier: 'elite', price: 2600, dmg: 40, rpm: 620, mag: 30, reload: 2.4, recoil: 0.8, spread: 0.018, range: 60, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'mdr', name: 'MDR', tier: 'elite', price: 2700, dmg: 38, rpm: 650, mag: 20, reload: 2.4, recoil: 0.82, spread: 0.017, range: 62, sfx: 'rifle', auto: true, hs: 1.8, src: 'C', note: '【C】价格 2500→2700' },
    { id: 'pkm', name: 'PKM', tier: 'elite', price: 2760, dmg: 45, rpm: 550, mag: 100, reload: 4.5, recoil: 1.1, spread: 0.024, range: 75, sfx: 'rifle', auto: true, hs: 1.6, src: 'A', note: '弹链供弹，压制用' },
    { id: 'mk4', name: 'MK4', tier: 'elite', price: 2800, dmg: 30, rpm: 750, mag: 30, reload: 2.2, recoil: 0.65, spread: 0.022, range: 45, sfx: 'smg', auto: true, hs: 1.7, src: 'C', note: '【C】三连发四肢倍率 0.6→0.5' },
    { id: 'akm', name: 'AKM', tier: 'elite', price: 2800, dmg: 42, rpm: 600, mag: 30, reload: 2.5, recoil: 1.0, spread: 0.020, range: 60, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'm4a1', name: 'M4A1', tier: 'elite', price: 2260, dmg: 34, rpm: 700, mag: 30, reload: 2.3, recoil: 0.72, spread: 0.018, range: 60, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'aug', name: 'AUG', tier: 'elite', price: 2700, dmg: 35, rpm: 680, mag: 30, reload: 2.4, recoil: 0.7, spread: 0.017, range: 62, sfx: 'rifle', auto: true, hs: 1.8, src: 'A' },
    { id: 'fs12', name: 'FS-12', tier: 'elite', price: 2600, dmg: 15, pellets: 8, rpm: 220, mag: 8, reload: 3.0, recoil: 1.5, spread: 0.070, minSpread: 0.028, range: 20, falloff: [1.0, 0.58, 0.28], sfx: 'shot', auto: false, hs: 1.2, src: 'C', note: '【C】半自动 16×8→15×8、泵动 19×8→18×8、对护甲 19×8→18×8；霰弹枪：单发 8 颗弹丸，散布有下限' },
    { id: 'sr25', name: 'SR-25', tier: 'elite', price: 2900, dmg: 55, rpm: 330, mag: 20, reload: 3.0, recoil: 1.05, spread: 0.008, range: 95, sfx: 'sniper', baseZoom: 4, auto: false, hs: 1.9, src: '?' },

    // ── 特种档（改装预算 1200）─────────────────────────────────────────
    { id: 'k437', name: 'K437', tier: 'special', price: 3000, dmg: 40, rpm: 700, mag: 30, reload: 2.4, recoil: 0.78, spread: 0.016, range: 65, sfx: 'rifle', auto: true, hs: 1.8, src: 'C', note: '【C】价格 2700→3000' },
    { id: 'mp7', name: 'MP7', tier: 'special', price: 3120, dmg: 25, rpm: 900, mag: 40, reload: 2.1, recoil: 0.55, spread: 0.024, range: 42, sfx: 'smg', auto: true, hs: 1.7, src: 'A' },
    { id: 'sp25', name: 'SP-25', tier: 'special', price: 3620, dmg: 60, rpm: 300, mag: 10, reload: 3.1, recoil: 1.1, spread: 0.007, range: 100, sfx: 'sniper', baseZoom: 4, auto: false, hs: 2.0, src: 'A' },
    { id: 'm72', name: 'M72', tier: 'special', price: 4260, dmg: 75, rpm: 200, mag: 5, reload: 3.2, recoil: 1.4, spread: 0.005, range: 130, sfx: 'sniper', baseZoom: 4, auto: false, hs: 2.0, src: 'A' },
    { id: 'm82', name: 'M82 型突击步枪', tier: 'special', price: 5280, dmg: 120, rpm: 45, mag: 5, reload: 3.8, recoil: 2.0, spread: 0.005, range: 160, sfx: 'sniper', baseZoom: 4, auto: false, hs: 1.4, src: 'A' },
    { id: 'awm', name: 'AWM', tier: 'special', price: 5500, dmg: 110, rpm: 40, mag: 5, reload: 3.4, recoil: 1.6, spread: 0.004, range: 150, sfx: 'sniper', baseZoom: 4, auto: false, hs: 1.5, src: 'A', note: '官方确认存在，一枪致命' }
  ];

  /* ------------------------------------------------------------- 干员 【A】【C】【D】 */
  // 官方分类：突击 4 / 侦察 4 / 支援 4 / 工程 5（共 17 名）【A】
  // price[0] / price[1] = 两个战术道具的购买价格【A】，【C】为 10-15 更新后价格
  // 大招不可购买，只能靠 击杀 / 助攻 / 安包 / 拆包 充能（加时赛开局直接充满）【A】【D】
  /* ==========================================================================
   * 干员战术道具 —— 按官方资料重做（2026-11-28 深度检索）
   *
   * 来源分级：
   *  A = 官方「黑潮爆破作战百科」PRICE 价目表（4399 镜像 / NGA 截图互证）
   *  B = 官方干员页 playdeltaforce.com（技能官方名称与描述）
   *  C = 2026-10-15 官方平衡更新
   *  S = 2026-11-05/11-10 S12「微光」官方补丁（Garena 英文 + 中文转载逐条对齐）
   *  M = 媒体实测（仅红狼手炮 40/24、烟 6s 等少数有实测值的项目）
   *  ? = 官方未公布，保留实现值并显式标注，不冒充官方
   *
   * 【关键结论】官方 PRICE 板块只有「干员战术道具价格」，**没有通用投掷物**
   * （破片/闪光/烟/燃烧弹不单卖）。每回合白送 1 件「核心装备」，其余需购买；
   * 大招不可购买，靠击杀/安包/拆包充能。本表的 core 字段即白送的那一个。
   *
   * 【S12 官方数值已落地】红狼外骨骼 6→5 点 / 20→25s、烟 CD 60→45s；
   * 蝶救援 8→7 点 / 回血 100→50；旅人军犬 7→6 点、刺激烟 15→18s、
   * 气雾针剂枪削上限 30→45；蛊致盲毒雾上限 2→3 / CD 60→75s；
   * 蜂医烟幕 250→300、激素枪自疗 20→15s；骇爪闪巡范围 50→40m；
   * 银翼摄像头充能 6→4；回响干扰器半径 7→10m；比特烟雷 15→18s；
   * 露娜/牧羊人 GE2 最小伤害 10→5、警示范围 10→20m；
   * 乌鲁鲁巡飞弹满伤半径 1→2m、母弹 50→80、子弹 100→60、燃烧弹 300→250；
   * 液氮杜瓦冷罐 10→7s；无名/回响闪光引信 -0.05s 并移除重复致盲免疫。
   * 官方未公布的 14 名干员大招充能点数统一保留 6，标 ?。
   * ========================================================================== */
  var OPERATORS = [
    /* ── 突击（4）─────────────────────────────────────────────── */
    {
      id: 'kai', name: '红狼', full: 'D-Wolf', cls: '突击', price: [250, 150], core: 1,
      src: 'A+B+S+M', color: [0.85, 0.35, 0.20],
      passive: { name: '战术滑铲', desc: '外骨骼驱动快速滑铲，间隔 <2 秒连续触发距离衰减' },
      tac: [
        { name: '三联装手炮', eff: 'grenade_launcher', desc: '三连发爆炸榴弹；落点在小地图可见，榴弹可被击落',
          price: 250, cd: 60, max: 2, fuse: 3, dmg: 40, dmgArmor: 24, noise: 52, src: 'A+M' },
        { name: '突破型烟雾弹', eff: 'smoke', desc: '低装药突破烟，爆炸后快速消散；可穿墙形成单向烟',
          price: 150, cd: 45, grant: 1, max: 2, dur: 6, noise: 43, src: 'A+S+M' }
      ],
      ult: { name: '动力外骨骼', eff: 'exo', desc: '腕部超载提速，击倒回血并延长持续时间',
        charge: 5, dur: 25, killHeal: 50, killExtend: 5, noise: 27, src: 'S' },
      note: '【A】250/150；【S12 官方】充能 6→5、持续 20→25s、烟 CD 60→45s；40/24 伤害与 6s 烟为媒体实测'
    },
    {
      id: 'vyron', name: '威龙', full: 'Vyron', cls: '突击', price: [200, 200], core: 1,
      src: 'A+B+?', color: [0.95, 0.55, 0.10],
      passive: { name: '动能辅助系统', desc: '使用技能或从高处坠落时短暂增速并减少坠落伤害' },
      tac: [
        { name: '动力推进', eff: 'dash', desc: '朝指定方向喷气推进，可空中冲刺；击倒敌人大幅缩减冷却',
          price: 200, cd: 15, dist: 10, max: 1, src: 'B+?（爆破内 CD 未公布，按干员页 15s）' },
        { name: '磁吸炸弹', eff: 'c4', desc: '投掷可吸附硬表面的炸弹，倒计时结束爆炸；可驱散烟雾',
          price: 200, cd: 55, fuse: 3, max: 2, dmg: 110, radius: 6, throw: 20, src: 'A+B+?' }
      ],
      ult: { name: '虎蹲炮', eff: 'rocket', desc: '压缩空气弹，爆炸击倒附近敌人（纯硬控）',
        charge: 6, fuse: 2.5, stun: 5, radius: 5, throw: 65, src: 'B+?（充能官方未公布）' },
      note: '官方干员页：虎蹲炮 5m 击倒约 5 秒；磁吸炸弹 3 秒起爆。爆破内伤害/充能未公布'
    },
    {
      id: 'claire', name: '疾风', full: 'Tempest', cls: '突击', price: [200, 200], core: 0,
      src: 'A+?', color: [0.90, 0.30, 0.55],
      passive: { name: '爆发型辅助脊椎', desc: '受子弹/爆炸/翻滚触发短时增速' },
      tac: [
        { name: '战术翻滚', eff: 'dash', desc: '地面翻滚位移，落地可瞬翻', price: 200, cd: 45, dist: 6, max: 1, src: '?' },
        { name: '钻墙电刺', eff: 'wall_spark', desc: '电弧可穿透薄墙电击小范围敌人', price: 200, cd: 60, max: 2, radius: 10, src: '?' }
      ],
      ult: { name: '紧急回避装置', eff: 'exo', desc: '设锚点闪回，附带一次倒地自救', charge: 6, dur: 10, reviveHp: 50, src: '?（官方未公布充能）' },
      note: '价目表 200/200；道具数值官方未公布，按描述实现'
    },
    {
      id: 'helle', name: '无名', full: 'Sineva', cls: '突击', price: [250, 200], core: 0,
      src: 'A+B+S', color: [0.35, 0.45, 0.60],
      passive: { name: '轻装上阵', desc: '爆破版被动：切手枪/冲锋枪/霰弹枪时移速大幅提升' },
      tac: [
        { name: '突破型闪光弹', eff: 'flash', desc: '触墙短延迟后爆闪；【S12】引信 -0.05s、移除重复被闪免疫',
          price: 250, cd: 60, fuse: 0.55, max: 2, blindRadius: 50, throw: 52, src: 'A+B+S' },
        { name: '旋刃飞行器', eff: 'blade', desc: '锁定前方敌人后自动追踪，爆开刀片伤害并减速、附加流血',
          price: 200, cd: 60, max: 1, dmg: 55, dmgArmor: 39, radius: 7, slow: 3, src: 'A+B+?' }
      ],
      ult: { name: '静默潜袭', eff: 'invis', desc: '干扰器大幅缩小声音传播；【S12】单人存活不再延长持续',
        charge: 6, dur: 25, noise: 25, src: 'B+S+?' }
    },

    /* ── 侦察（4）─────────────────────────────────────────────── */
    {
      id: 'luna', name: '露娜', full: 'Luna', cls: '侦察', price: [200, 250], core: 1,
      src: 'A+B+S', color: [0.60, 0.85, 0.95],
      passive: { name: '敌情分析', desc: '受露娜伤害者被短暂标记' },
      tac: [
        { name: '电击箭矢', eff: 'electric_arrow', desc: '触发电网减速并持续掉血', price: 200, cd: 60, max: 2, dmg: 12, src: 'B+?' },
        { name: '增强型破片手雷', eff: 'frag_ge2', desc: 'GE2 破片雷；【S12】最小伤害 10→5、警示图标范围 10→20m；可驱散烟雾',
          price: 250, cd: 60, max: 2, grant: 1, dmg: 110, radius: 6, minDmg: 5, warnRange: 20, src: 'A+S' }
      ],
      ult: { name: '侦察箭矢', eff: 'recon_arrow', desc: '暴露下方敌人并留下微型传感器轨迹', charge: 6, src: 'B+?' },
      note: '【重要修正】旧版把「侦察箭矢」当战术道具、把「侦察无人机」当大招，与官方干员页相反'
    },
    {
      id: 'mai', name: '骇爪', full: 'Hackclaw', cls: '侦察', price: [250, 150], core: 1,
      src: 'A+B+S', color: [0.45, 0.75, 0.70],
      passive: { name: '隐匿消声', desc: '静步/蹲移更快，走路声音极小' },
      tac: [
        { name: '闪光巡飞器', eff: 'flash_drone', desc: '飞行追踪后爆闪；【S12】延迟 +0.05s、最大生效范围 50→40m',
          price: 250, cd: 60, max: 2, range: 40, delay: 0.05, src: 'A+B+S' },
        { name: '数据飞刀', eff: 'data_knife', desc: '命中瘫痪附近电子设备，可打断无名大招',
          price: 150, cd: 40, max: 2, grant: 1, dmg: 85, silence: 10, src: 'A+B+?（伤害/沉默为媒体实测）' }
      ],
      ult: { name: '信号破译器', eff: 'scan_all', desc: '扫描前方 60m 最多 6 个电子信号并显示轨迹线',
        charge: 6, range: 60, maxTargets: 6, cd: 90, src: 'B+?（CD 90s 仅社区转述，未证实）' }
    },
    {
      id: 'landon', name: '银翼', full: 'Raptor / Landon', cls: '侦察', price: [200, 300], core: 0,
      src: 'A+B+S', color: [0.70, 0.80, 0.90],
      passive: { name: '踪迹调查', desc: '脚印与痕迹侦察' },
      tac: [
        /* 官方干员页：银翼「侦察-战术装备」=蜂鸟间谍摄像头（充能），
         * 「侦察-战术道具」=猎鹰仿生无人机、「干扰-战术道具」=脉冲手雷。
         * S12 官方公告：蜂鸟充能 6→4、猎鹰飞行 7→8m/s。
         * 旧版把蜂鸟当购买道具、猎鹰当大招，正好装反了。*/
        { name: '猎鹰仿生无人机', eff: 'recon_drone', desc: '主动控制无人机，每 1 秒标记视野内 90m 敌人；可携带/投下脉冲手雷；【S12】移动端飞行 7→8 m/s',
          price: 200, cd: 60, max: 2, dur: 12, speed: 8, range: 90, src: 'A+B+S' },
        { name: '脉冲手雷', eff: 'pulse', desc: '投掷 3 秒后爆炸，使红点瞄具、激光等电子物品失效，并摧毁附近电子类道具',
          price: 300, cd: 60, grant: 1, max: 2, fuse: 3, radius: 6, src: 'A+B' }
      ],
      ult: { name: '蜂鸟间谍摄像头', eff: 'wingcam', desc: '黏附敌人头盔，周期性标记其及附近队友共 5 次；可切换至摄像头视角；【S12】充能 6→4',
        charge: 4, marks: 5, dur: 12, src: 'B+S' },
      note: '【官方对齐】蜂鸟=充能大招(4点)、猎鹰+脉冲=购买道具；价目表 200/300'
    },
    {
      id: 'luke', name: '回响', full: 'Morse', cls: '侦察', price: [200, 200], core: 0,
      src: 'A+B+S+?', color: [0.75, 0.65, 0.95],
      passive: { name: '声音感知 & 区域侦测', desc: '增强自身听力感知范围；附近有敌人开火时将其模糊标记' },
      tac: [
        { name: '复合型闪光弹', eff: 'flash', desc: '延迟爆闪；【S12】引信 -0.05s、移除重复被闪免疫',
          price: 200, cd: 60, fuse: 0.55, max: 2, throw: 52, src: 'A+S' },
        { name: '回声探测器', eff: 'echo_probe', desc: '周期性探测指定区域内敌人数量，并对发出声音的敌人进行精确标记',
          price: 200, cd: 60, grant: 1, max: 2, dur: 20, radius: 24, src: 'B' }
      ],
      ult: { name: '次声波干扰器', eff: 'sonic_blast', desc: '范围干扰敌方视听；【S12】生效半径 7→10m',
        charge: 6, radius: 10, src: 'B+S+?' }
    },

    /* ── 支援（4）─────────────────────────────────────────────── */
    {
      id: 'roy', name: '蜂医', full: 'Stinger', cls: '支援', price: [300, 200], core: 1,
      src: 'A+B+C+S', color: [0.55, 0.90, 0.55],
      passive: { name: '烟雾协同', desc: '友军进入蜂医烟雾获得移速加成，出烟即失效' },
      tac: [
        { name: '烟幕', eff: 'smoke_undispellable', desc: '手势无人机喷射长条烟幕（约 45m）；**唯一不可被爆炸驱散的烟**',
          price: 300, cd: 60, max: 1, dur: 15, len: 45, noise: 15, src: 'A+S+B' },
        { name: '蜂巢科技烟雾弹', eff: 'smoke', desc: '投掷起烟，被激素枪命中可染色为治疗烟；声音传播 40m',
          price: 200, cd: 40, max: 2, grant: 1, dur: 15, radius: 6, throw: 80, noise: 40, src: 'A+B' }
      ],
      ult: { name: '激素枪', eff: 'healgun', desc: '多目标追踪子弹缓慢治疗友军；自疗 2 HP/s、持续 15s',
        charge: 1, dur: 15, hps: 2, heal: 50, dmgHead: 60, dmgBody: 56, dmgLimb: 36, src: 'B+C+S' },
      note: '【A】价目表 200/250；【S12 官方】Smokescreen 价格 250→300，故当前 300/200；10-15 自疗 3→2 HP/s'
    },
    {
      id: 'zoya', name: '蛊', full: 'Toxik / Zoya', cls: '支援', price: [200, 250], core: 0,
      src: 'A+B+S+?', color: [0.70, 0.85, 0.35],
      passive: { name: '即时结算', desc: '造成有效助攻即时获得 100 战术资金' },
      tac: [
        /* 官方干员页：蛊「战术装备」=「流荧」集群系统（充能/大招），
         * 「战术道具」=致盲毒雾、肾上腺素激活。刺激性烟雾是**旅人**的道具，
         * 旧版误挂到蛊身上还标了「名称推定」。*/
        { name: '致盲毒雾', eff: 'gas', desc: '接触地面释放激素气体使敌方致盲；【S12】最大数量 2→3、CD 60→75s',
          price: 200, cd: 75, max: 3, dur: 15, radius: 3.6, gasFriendly: false, src: 'A+B+S' },
        { name: '肾上腺素激活', eff: 'adrenaline', desc: '释放无人机为身边友方提供枪械控制能力增益；增益期间参与击杀/助攻会增强下次增益',
          price: 250, cd: 60, grant: 1, max: 2, dur: 12, radius: 20, src: 'B' }
      ],
      ult: { name: '“流荧”集群系统', eff: 'swarm_fear', desc: '向前释放无人机群，使敌方短暂恐惧：干扰听觉/视觉并降低生命值上限',
        charge: 6, dur: 6, radius: 18, hpCut: 30, src: 'B' },
      note: '【官方对齐】大招改为流荧集群系统；刺激性烟雾归旅人，不再挂在蛊身上'
    },
    {
      id: 'lina', name: '蝶', full: 'Vlinder / Lina', cls: '支援', price: [250, 200], core: 1,
      src: 'A+B+S', color: [0.95, 0.65, 0.80],
      passive: { name: '体征监测', desc: '40 米内队友轮廓与残血状态可见' },
      tac: [
        { name: '遥控烟雾', eff: 'smoke', desc: '手势操控飞行，可封高处窗口', price: 250, cd: 60, max: 2, dur: 15, throw: 115, src: '?' },
        { name: '纳米医疗粉尘', eff: 'heal_dust', desc: '投放医疗无人机形成持续治疗区；开局即可低价购买',
          price: 200, cd: 60, grant: 1, max: 2, dur: 15, src: 'B+?' }
      ],
      ult: { name: '蝶式救援无人机', eff: 'rescue_uav', desc: '击倒即淘汰规则下**唯一复活通道**；【S12】充能 8→7、救援回复 100→50；被救者只带近战武器入场',
        charge: 7, heal: 50, speed: 15, src: 'A+B+S' },
      note: '首测（2026-07）曾禁用，2026-09-27 正式上线后已可用；S12 官方补丁有它的数值 = 未被禁用的硬证据'
    },
    {
      id: 'rowan', name: '旅人', full: 'Rover', cls: '支援', price: [200, 250], core: 1,
      src: 'A+B+C+S', color: [0.60, 0.70, 0.55],
      passive: { name: '地形适应', desc: '配合技能点位回防能力强【? 官方未公布描述】' },
      tac: [
        { name: '气雾针剂枪', eff: 'dart', desc: '【S12】最大生命值削减 30→45，上限恢复速度降低',
          price: 200, cd: 60, max: 2, hpCut: 45, src: 'A+S' },
        { name: '刺激性烟雾', eff: 'gas', desc: '刺激性烟雾干扰视野与推进；【S12】持续 15→18s',
          price: 250, cd: 60, grant: 1, max: 2, dur: 18, src: 'A+S' }
      ],
      ult: { name: '军犬协同', eff: 'clover', desc: '四叶索敌 + 跳跃攻击；【S12】充能 7→6；目标受 3 次伤害后 20s 免疫',
        charge: 6, dur: 40, dmg: 20, src: 'A+C+S' },
      note: '【重要修正】旧版把「军犬四叶」当战术道具、把「军犬协同」写成持续 40s 的 swarm，与官方不符'
    },

    /* ── 工程（5）─────────────────────────────────────────────── */
    {
      id: 'terry', name: '牧羊人', full: 'Shepherd', cls: '工程', price: [250, 300], core: 0,
      src: 'A+B+C+S', color: [0.80, 0.60, 0.35],
      passive: { name: '减振防御', desc: '大幅减少爆炸伤害' },
      tac: [
        { name: '强化型破片手雷', eff: 'frag_ge2', desc: 'GE2 高伤破片雷；【S12】最小伤害 10→5、警示范围 10→20m；可驱散烟雾',
          price: 250, cd: 60, grant: 1, max: 2, dmg: 110, radius: 6, minDmg: 5, warnRange: 20, src: 'A+S' },
        { name: '声波陷阱', eff: 'sonic_trap', desc: '地面隐形陷阱，触发减速 + 暴露；【10-15】伤害 25→20、价格 250→300；【S12】不再阻挡子弹',
          price: 300, cd: 60, max: 2, dmg: 20, slow: 3, src: 'A+C+S' }
      ],
      ult: { name: '声波震慑', eff: 'sonic_blast', desc: '大范围群体减速 + 画面模糊，可驱散烟雾', charge: 6, radius: 10, src: 'B+?' }
    },
    {
      id: 'david', name: '乌鲁鲁', full: 'Uluru', cls: '工程', price: [150, 250], core: 0,
      src: 'A+B+S', color: [0.55, 0.45, 0.25],
      passive: { name: '久经沙场', desc: '减速抗性' },
      tac: [
        { name: '速凝掩体', eff: 'quick_cover', desc: '快速生成可阻挡伤害的临时掩体', price: 150, cd: 60, grant: 1, max: 2, src: 'A+B' },
        { name: '复合型燃烧弹', eff: 'incendiary', desc: '附着灼烧，可烧毁速凝掩体；【S12】价格 300→250',
          price: 250, cd: 60, max: 2, dmg: 16, dur: 10, fuse: 0.5, src: 'A+S' }
      ],
      ult: { name: '巡飞弹', eff: 'loiter', desc: '【S12】满伤半径 1→2m、母弹 50→80、母弹对护甲免伤 60→80%、子弹 100→60',
        charge: 6, dmg: 80, radius: 2, subDmg: 60, src: 'A+S' },
      note: '【重要修正】旧版把「巡飞弹」当战术道具、把「阵地轰击」当大招；官方巡飞弹是大招'
    },
    {
      id: 'alexei', name: '深蓝', full: 'Deep Blue', cls: '工程', price: [150, 300], core: 0,
      src: 'A+B+S', color: [0.35, 0.55, 0.80],
      passive: { name: '后方防护', desc: '背挂盾可挡后方子弹' },
      tac: [
        { name: '多功能钩爪枪', eff: 'grapple', desc: '钩索位移', price: 150, cd: 25, grant: 1, max: 2, src: 'A+B+?（爆破内 CD 未公布）' },
        { name: '刀片刺网手雷', eff: 'blade_wire', desc: '生成约 5m 半径减速区并暴露位置；上限 2；可驱散烟雾',
          price: 300, cd: 60, max: 2, radius: 5, dur: 12, src: 'A+B+S' }
      ],
      ult: { name: '防爆套装', eff: 'shield', desc: '展开防弹护盾（爆破内观察窗较脆）', charge: 6, dur: 15, src: 'A+B+?' },
      note: '首测因盾过强被评超模，正式服可用且价目表收录；【重要修正】旧版「铁丝网 / 遥控炸弹」与官方道具不符'
    },
    {
      id: 'rashid', name: '比特', full: 'Gizmo / Rashid', cls: '工程', price: [250, 250], core: 0,
      src: 'A+B+S+?', color: [0.40, 0.60, 0.45],
      passive: { name: '防守尖兵', desc: '在自身部署物附近时获得提高武器操控速度的增益' },
      tac: [
        { name: '智能烟雾地雷', eff: 'smoke_mine', desc: '贴墙触发起烟；【S12】烟雾持续 15→18s',
          price: 250, cd: 60, grant: 1, max: 2, dur: 18, src: 'A+S' },
        { name: '巡猎蜘蛛', eff: 'hunter_spider', desc: '投掷可自行巡逻的机械蜘蛛，发现敌人追猎并发射捕网：大幅限制移动、无法开镜与使用干员道具；腐蚀目标会被直接追踪',
          price: 250, cd: 60, grant: 1, max: 2, dur: 14, radius: 12, src: 'B' }
      ],
      ult: { name: '哨兵母巢', eff: 'spider', desc: '母巢与巡猎蜘蛛追踪、禁锢、标记', charge: 6, dur: 30, src: 'B+S+?' }
    },
    {
      id: 'gabriel', name: '液氮', full: 'N-Two', cls: '工程', price: [300, 250], core: 0,
      src: 'A+B+S', color: [0.65, 0.90, 0.95],
      passive: { name: '霜化反应', desc: '低温工程控场' },
      tac: [
        { name: '杜瓦冷罐', eff: 'cryo', desc: '【S12 全模式】持续 10→7s（黑潮爆破无专属条目，不套用烽火/战场伤害值）',
          price: 300, cd: 55, grant: 1, max: 2, dur: 7, radius: 4, src: 'A+B+S' },
        { name: '温感追踪震撼弹', eff: 'homing_stun', desc: '追踪震撼；全模式 CD 45→40s（S12）',
          price: 250, cd: 40, max: 2, src: 'A+B+S' }
      ],
      ult: { name: '连发冷凝榴弹', eff: 'cryo_burst', desc: '短时间内最多射出 6 发冷凝榴弹', charge: 6, shots: 6, src: 'B+?' },
      note: '首测与蝶一同被临时禁用，正式服已解禁（S12 官方有它的平衡数值）'
    }
  ];

  /* ------------------------------------------- 关于「通用投掷物」的官方结论
   * 深度检索（2026-11-28）：官方《黑潮爆破作战百科》PRICE 板块只列
   * 「护甲/近战」与「干员战术道具价格」，**没有破片/闪光/烟/燃烧弹的通用条目**；
   * 官方渠道文说明「每回合刷新 1 件核心装备，其余需开局购买，价格按干员不同」。
   * 网上「投掷物伤害被削」里的投掷物是上义词，指干员名下的投掷类道具。
   * 因此本作不设 universal grenade 槽位：所有投掷效果 = 干员战术道具。
   * 官方另有两条机制已在 game.js 实现：
   *   · 除蜂医「烟幕」外，其余烟雾均可被爆炸物驱散
   *   · 投掷物脱手瞬间小地图显示落点（本作 HUD 显示预览线真实落点）
   */

  DF.RULES = RULES;
  DF.ECON = ECON;
  DF.TIERS = TIERS;
  DF.ATTACH = ATTACH;

  /* -------------------------------------------------- 局外预设改枪方案 【A】【B】
   * 官方规则：改枪在「战术改装」界面（大厅 / 开局前）完成，保存为方案后带入对局；
   * 进入对局后只能按预设方案购买，**不能再调整配件**。
   * 因此本作把每把枪的配件组合固化为局外预设，局内购买阶段只读。
   */
  var DEFAULT_ATT = { sight: 'iron', muzzle: 'none', barrel: 'std', grip: 'none', reargrip: 'std', stock: 'std', mag: 'std' };
  // 各档位在改装预算内的推荐预设（见规则核对清单·四档预算 200/600/800/1200）
  var PRESET = {
    pistol: { sight: 'iron', muzzle: 'none', barrel: 'std', grip: 'none', reargrip: 'std', stock: 'std', mag: 'ext' },                                   // 200
    standard: { sight: 'reddot', muzzle: 'none', barrel: 'std', grip: 'vert', reargrip: 'std', stock: 'tac', mag: 'std' },                                // 500
    elite: { sight: 'reddot', muzzle: 'vert_comp', barrel: 'std', grip: 'vert', reargrip: 'std', stock: 'tac', mag: 'std' },                              // 700
    special: { sight: 'reddot', muzzle: 'vert_comp', barrel: 'std', grip: 'vert', reargrip: 'scorpion', stock: 'tac', mag: 'ext' }                        // 1150
  };
  var LOADOUT = {};
  WEAPONS.forEach(function (w) {
    var p = PRESET[w.tier] || DEFAULT_ATT;
    LOADOUT[w.id] = JSON.parse(JSON.stringify(p));
  });
  /* ------------------------------------------------------ 段位系统 【A】【?】
   * 官方确认：黑潮爆破有独立段位系统，共 8 个大段位
   *   青铜 → 白银 → 黄金 → 铂金 → 钻石 → 赤枭 → 传奇 → 王冠
   *   · PC 端与移动端独立计分（本作为单机，只做一套）
   *   · 干员在黑潮爆破达到 5 级后可参与竞技爆破（段位赛）
   *   · 本赛季首次参加竞技爆破，进行 5 场比赛后按综合情况定级
   *   · 段位提升由胜负决定，同时综合衡量对局表现与比赛水平
   * 官方给出的分数锚点：白银IV 400-499 / 白银III 500-599 / 白银II 600-699 /
   *   白银I 700-799 / 黄金IV 800-899 / 黄金III 900-999
   * → 由此推定：每 100 分一个小阶，每段位 4 个小阶（IV/III/II/I），每段位跨度 400 分。
   *   【?】官方未完整公布全段位分数表，以下区间由该锚点推算。
   */
  var ROMAN = ['IV', 'III', 'II', 'I'];
  var RANK_NAMES = ['青铜', '白银', '黄金', '铂金', '钻石', '赤枭', '传奇', '王冠'];
  // 各段位最低段位分；小阶 = 每 100 分一阶
  var RANK_BASE = [0, 400, 800, 1200, 1600, 2000, 2400, 2800];
  // 各段位对应的 AI 实力值（0-100），用于把对局难度挂在段位上
  var RANK_SKILL = [20, 32, 44, 56, 68, 78, 88, 96];

  var RANKS = RANK_NAMES.map(function (n, i) {
    return { idx: i, name: n, base: RANK_BASE[i], skill: RANK_SKILL[i] };
  });

  // 段位分 → 段位对象（含小阶）
  DF.rankOf = function (score) {
    var s = Math.max(0, score | 0);
    var i = 0;
    for (var k = RANKS.length - 1; k >= 0; k--) { if (s >= RANK_BASE[k]) { i = k; break; } }
    var next = (i + 1 < RANK_BASE.length) ? RANK_BASE[i + 1] : RANK_BASE[i] + 400;
    var step = Math.floor((s - RANK_BASE[i]) / 100);
    if (step > 3) step = 3;
    return {
      idx: i, name: RANKS[i].name, tier: ROMAN[step], skill: RANKS[i].skill,
      label: RANKS[i].name + ' ' + ROMAN[step], score: s,
      floor: RANK_BASE[i] + step * 100, ceil: RANK_BASE[i] + step * 100 + 99
    };
  };
  DF.RANKS = RANKS;
  DF.RANK_NAMES = RANK_NAMES;
  DF.RANK_SKILL = RANK_SKILL;

  /* ---------------- AI 实力值 → 具体行为参数 ----------------
   * rating 0（最弱）→ 100（最强）。各参数随 rating 线性插值。
   */
  DF.skillFromRating = function (rating) {
    var r = Math.max(0, Math.min(100, rating)) / 100;
    function lerp(a, b) { return a + (b - a) * r; }
    return {
      // 各参数区间（rating 0 → 100 线性插值，覆盖全部 8 个段位）
      // 版本沿革：原值 →（用户嫌太强）削弱 →（用户嫌太弱）回调
      // 回调策略：从削弱值往原值方向回补约 60%，整体仍弱于原值
      aim:      lerp(4.2, 12.0),  // 跟枪角速度 rad/s   原 4.5→14.0 | 削弱 4.0→10.5
      react:    lerp(0.66, 0.18), // 开火延迟 秒        原 0.62→0.14 | 削弱 0.72→0.24
      acc:      lerp(0.35, 0.80), // 弹道散布控制        原 0.38→0.90 | 削弱 0.32→0.70
      view:     lerp(50, 86),     // 发现距离 米         原 52→96    | 削弱 46→76
      strafe:   lerp(0.28, 0.80), // 对枪拉扯幅度        原 0.30→0.90 | 削弱 0.26→0.68
      headBias: lerp(0.04, 0.33), // 瞄头概率            原 0.05→0.42 | 削弱 0.03→0.24
      eco:      lerp(0.19, 0.78), // 经济决策质量        原 0.20→0.85 | 削弱 0.18→0.72
      rating:   rating
    };
  };

  /* --------------------------------------------- 段位存档（localStorage） */
  var RANK_KEY = 'df_blacktide_rank_v1';
  /* -------------------------------- 段位分结算参数 【?】官方未公布，可调
   * 用户反馈原公式（胜 +22~34 / 负 -26~-14）太松，已收紧：
   *   · 单场加分上限砍到 +24，扣分下限拉到 -24
   *   · 高段位加分衰减：越往上越难拿分（扣分不衰减，高段位同样容易掉）
   */
  var RANK_TUNE = {
    // 定级赛（前 5 场）：只加分不扣分，跨度拉大以便拉开初始定级
    PLACE_WIN_MIN: 20,   // 表现最差时的定级加分
    PLACE_WIN_PERF: 4.0, // 定级赛·表现分系数
    // 正式局：表现分权重加大 —— 混子掉得快，carry 上得快
    WIN_BASE: 15,        // 胜利基础分（表现分 0 时）
    WIN_PERF: 1.33,      // 胜利·表现分系数 → perf12 可达 +30
    LOSE_BASE: -29,      // 失败基础分（表现分 0 时）
    LOSE_PERF: 1.33,     // 失败·表现分减免 → perf12 只扣 -14
    // 胜利侧的高段位衰减（失败侧不衰减，高段位掉分同样容易）
    GAIN_SCALE: [1.00, 1.00, 1.00, 0.96, 0.93, 0.90, 0.87, 0.85]
  };
  DF.RANK_TUNE = RANK_TUNE;

  DF.loadRank = function () {
    try {
      var raw = localStorage.getItem(RANK_KEY);
      if (raw) { var o = JSON.parse(raw); return { score: o.score || 0, placed: !!o.placed, wins: o.wins || 0, losses: o.losses || 0 }; }
    } catch (e) { }
    return { score: 0, placed: false, wins: 0, losses: 0 };
  };
  DF.saveRank = function (o) {
    try { localStorage.setItem(RANK_KEY, JSON.stringify(o)); } catch (e) { }
  };
  DF.addRankScore = function (delta) {
    var r = DF.loadRank();
    r.score = Math.max(0, r.score + delta);
    if (!r.placed) r.placed = true;
    DF.saveRank(r);
    return r;
  };

  DF.DEFAULT_ATT = DEFAULT_ATT;
  DF.PRESET = PRESET;
  DF.LOADOUT = LOADOUT;
  DF.getLoadout = function (id) { return LOADOUT[id] || DEFAULT_ATT; };
  DF.setLoadout = function (id, att) { LOADOUT[id] = JSON.parse(JSON.stringify(att)); };

  /* =========================================================================
   *  真实枪械声学参数  【A】来源：arXiv 2506.20609《Deciphering GunType Hierarchy
   *  through Acoustic Analysis of Gunshot Recordings》Table 1 +
   *  R. Maher (Montana State)《Advancing Forensic Analysis of Gunshot Acoustics》(AES)
   *
   *  真实枪声不是一声响，而是「两次冲击」+ 尾音：
   *   ① 膛口爆震 muzzle blast：推进气体急剧膨胀，3–12 ms，低频为主
   *   ② 弹道激波 ballistic shockwave：超音速弹头的锥形激波，200–400 μs，尖锐高频
   *      （仅超音速弹头才有；手枪多为亚音速 → 无激波，霰弹 → 无激波）
   *   ③ 环境反射 tail：巷战/室内的混响尾音
   *
   *  官方实测各枪型（峰值频率 / 爆震时长 / 1m 声压级）：
   *    手枪 9mm   500–2000 Hz | 3–5 ms  | 159–164 dB | 激波罕见
   *    步枪 .223  200–1500 Hz | 5–8 ms  | 167–171 dB | 激波常见
   *    霰弹 12ga  100–800  Hz | 8–12 ms | 161–165 dB | 无激波
   *    机枪       300–1800 Hz | 3–5 ms  | 165–170 dB | 激波常见
   *    冲锋枪     400–2200 Hz | 3–4 ms  | 160–166 dB | 激波可变
   *
   *  字段：peak 峰值频率 / blast 爆震时长 / spl 相对响度 / crack 激波强度
   *        thump 低频下扫起点 / tail 尾音长度 / action 枪机机械声强度
   * ========================================================================= */
  var ACC = {
    // 手枪：峰值高、时长短、清脆，多数无激波
    g17:      { peak: 1500, blast: 0.005, spl: 1.00, crack: 0.15, thump: 170, tail: 0.28, action: 0.30 },
    qsz92g:   { peak: 1350, blast: 0.005, spl: 1.02, crack: 0.12, thump: 165, tail: 0.28, action: 0.30 },
    b93r:     { peak: 1600, blast: 0.005, spl: 1.03, crack: 0.20, thump: 172, tail: 0.26, action: 0.34 },
    g18:      { peak: 1700, blast: 0.004, spl: 1.04, crack: 0.22, thump: 175, tail: 0.24, action: 0.38 },
    m1911:    { peak: 1100, blast: 0.005, spl: 1.10, crack: 0.10, thump: 150, tail: 0.34, action: 0.32 },
    deagle:   { peak: 900,  blast: 0.007, spl: 1.22, crack: 0.35, thump: 130, tail: 0.44, action: 0.40 },
    revolver: { peak: 850,  blast: 0.007, spl: 1.25, crack: 0.30, thump: 126, tail: 0.46, action: 0.20 },
    // 冲锋枪：峰值最高、时长最短、薄而快
    mp5:      { peak: 1900, blast: 0.004, spl: 1.05, crack: 0.30, thump: 168, tail: 0.22, action: 0.34 },
    smg45:    { peak: 1750, blast: 0.004, spl: 1.06, crack: 0.28, thump: 160, tail: 0.24, action: 0.34 },
    vector:   { peak: 2100, blast: 0.003, spl: 1.03, crack: 0.32, thump: 172, tail: 0.20, action: 0.40 },
    warrior:  { peak: 1600, blast: 0.005, spl: 1.08, crack: 0.34, thump: 158, tail: 0.26, action: 0.36 },
    thompson: { peak: 1450, blast: 0.005, spl: 1.09, crack: 0.26, thump: 152, tail: 0.28, action: 0.32 },
    // 标准步枪：低频更足、有激波
    qbz951:   { peak: 1200, blast: 0.007, spl: 1.14, crack: 0.55, thump: 140, tail: 0.40, action: 0.36 },
    sks:      { peak: 1000, blast: 0.008, spl: 1.16, crack: 0.60, thump: 134, tail: 0.44, action: 0.30 },
    s12k:     { peak: 700,  blast: 0.011, spl: 1.20, crack: 0.00, thump: 112, tail: 0.42, action: 0.30 },
    // 精锐：全威力弹，低频冲击强
    m4a1:     { peak: 1150, blast: 0.007, spl: 1.18, crack: 0.62, thump: 138, tail: 0.42, action: 0.38 },
    akm:      { peak: 950,  blast: 0.008, spl: 1.22, crack: 0.58, thump: 128, tail: 0.46, action: 0.36 },
    aug:      { peak: 1250, blast: 0.007, spl: 1.17, crack: 0.60, thump: 142, tail: 0.40, action: 0.38 },
    scarch:   { peak: 900,  blast: 0.008, spl: 1.24, crack: 0.64, thump: 126, tail: 0.48, action: 0.38 },
    kc17:     { peak: 1200, blast: 0.007, spl: 1.18, crack: 0.60, thump: 140, tail: 0.42, action: 0.38 },
    mdr:      { peak: 1150, blast: 0.007, spl: 1.18, crack: 0.60, thump: 138, tail: 0.42, action: 0.38 },
    asval:    { peak: 1300, blast: 0.006, spl: 1.14, crack: 0.40, thump: 146, tail: 0.36, action: 0.34 },
    mk4:      { peak: 1400, blast: 0.006, spl: 1.12, crack: 0.44, thump: 150, tail: 0.34, action: 0.36 },
    pkm:      { peak: 800,  blast: 0.009, spl: 1.30, crack: 0.66, thump: 118, tail: 0.52, action: 0.30 },
    fs12:     { peak: 650,  blast: 0.012, spl: 1.22, crack: 0.00, thump: 108, tail: 0.44, action: 0.28 },
    sr25:     { peak: 850,  blast: 0.009, spl: 1.26, crack: 0.70, thump: 122, tail: 0.52, action: 0.28 },
    m700:     { peak: 780,  blast: 0.009, spl: 1.28, crack: 0.72, thump: 118, tail: 0.56, action: 0.22 },
    // 特种：最重，长尾音
    k437:     { peak: 1100, blast: 0.007, spl: 1.20, crack: 0.64, thump: 136, tail: 0.44, action: 0.38 },
    mp7:      { peak: 2000, blast: 0.004, spl: 1.06, crack: 0.34, thump: 170, tail: 0.22, action: 0.38 },
    sp25:     { peak: 820,  blast: 0.009, spl: 1.28, crack: 0.72, thump: 120, tail: 0.54, action: 0.24 },
    m72:      { peak: 720,  blast: 0.010, spl: 1.32, crack: 0.74, thump: 112, tail: 0.60, action: 0.22 },
    m82:      { peak: 600,  blast: 0.012, spl: 1.42, crack: 0.80, thump:  98, tail: 0.72, action: 0.24 },
    awm:      { peak: 640,  blast: 0.011, spl: 1.38, crack: 0.78, thump: 104, tail: 0.68, action: 0.20 }
  };
  DF.GUN_ACOUSTICS = ACC;
  // 取某把枪的声学参数（缺配则按档位回退）
  DF.accOf = function (id, tier) {
    if (ACC[id]) return ACC[id];
    var fb = { pistol: ACC.g17, standard: ACC.mp5, elite: ACC.m4a1, special: ACC.awm };
    return fb[tier] || ACC.g17;
  };

  DF.WEAPONS = WEAPONS;
  /* ==================================================================
   * 官方道具数值校准表（2026-11-28 联网核对，来源见 官方道具数值对照表.md）
   * 口径：腾讯 df.qq.com 干员页 / Garena S12「微光」与 10-15 平衡公告 /
   *       官方「黑潮爆破作战百科」价目表 / 社区逐帧实测（云集君、biligame wiki 等）。
   * 只覆盖「已查证」的字段；官方未公布的一律留空，由代码按原型兜底并标注。
   * 这里用 merge 而不是重写数组，避免把已经调好的 eff / 结构打乱。
   * ================================================================== */
  var OFFICIAL_TAC = {
    kai: [
      { grant: 1, throw: 80, radius: 7, fuse: 3, noise: 52, warnRange: 0,
        official: '250 金币 / 赠送1 / 上限2 / CD60s / 引信3s / 40(有甲24) / 半径7m / 投掷80m / 声音52m' },
      { throw: 30, radius: 5.2, throughWall: true, dispellable: true,
        official: '150 金币 / 赠送1 / 上限2 / CD45s(S12) / 持续6s / 声音43m / 球状可穿墙 / 可被爆炸驱散' }
    ],
    vyron: [
      { cd: 45, dist: 11, max: 1, noise: 48,
        official: '200 金币 / 上限1 / CD45s / 位移11m / 击杀刷新' },
      { cd: 60, fuse: 3, dmg: 120, radius: 7, throw: 23, noise: 49, grant: 1,
        official: '200 金币 / 赠送1 / 上限2 / CD60s / 引信3s / 伤害120 / 半径7m / 投掷23m / 声音49m' }
    ],
    claire: [
      { cd: 45, dist: 6, max: 1, noise: 48,
        official: '200 金币 / 上限1 / CD45s / 位移6m / 声音48m' },
      { cd: 60, grant: 1, radius: 10, disarm: 2.5, wallPen: 7, noise: 40, friendly: true,
        official: '200 金币 / 赠送1 / 上限2 / CD60s / 引信3s / 缴械2.5s / 10m / 穿7m墙 / 声音40m / 不分敌我' }
    ],
    helle: [
      { cd: 60, grant: 1, fuse: 0.55, blindRadius: 50, blindDur: 2, throw: 52, noise: 50,
        noImmunity: true, noSelfFlash: true,
        official: '250 金币(价目表) / 赠送1 / 上限2 / CD60s / 引信0.6→-0.05s / 致盲2s / 致盲范围50m / 投掷52m / 声音50m / S12移除免疫' },
      { cd: 60, dmg: 55, dmgArmor: 39, radius: 7, slow: 3, lockFront: 1.75, lockBack: 0.6,
        lockRange: 40, bounce: 1.7, max: 1,
        official: '200 金币 / 上限1 / CD60s / 锁定正1.75s背0.6s / 55(有甲39) / 半径7m / 减速3s / 反弹1.7m' }
    ],
    luna: [
      { cd: 60, dmg: 12, max: 2,
        official: '200 金币 / 上限2 / 电流持续伤害（爆破专属伤害官方未公布）' },
      { cd: 60, grant: 1, dmg: 110, radius: 6, minDmg: 5, warnRange: 20, fuse: 5, throw: 75,
        official: '250 金币 / 赠送1 / 上限2 / 引信5s / 投掷75m / S12最小伤害10→5 / 警示图标10→20m' }
    ],
    mai: [
      { cd: 45, range: 40, delay: 0.05, flight: 20, max: 2,
        official: '250 金币 / 上限2 / S12最大范围50→40m / 爆闪延迟+0.05s / 飞行20m / 可穿空气墙' },
      { cd: 40, dmg: 125, range: 10, silence: 10, hackRadius: 10, max: 2, grant: 1,
        official: '150 金币 / 赠送1 / 上限2 / CD40s / 射程10m / 伤害125 / 骇入10m内电子设备 / 沉默10s' }
    ],
    landon: [
      { name: '猎鹰无人机', eff: 'recon_drone', grant: 1, cd: 65, dur: 20, markRange: 90, speed: 10, max: 1,
        official: '200 金币 / 上限1 / 持续20s / 90m视野内标记 / PC 10m·s⁻¹（S12 7→8 仅手机版）' },
      { cd: 55, fuse: 3, radius: 10, max: 2,
        official: '300 金币 / 上限2 / CD55s / 沉默半径10m / 隔墙生效 / 可驱散烟雾' }
    ],
    luke: [
      { cd: 60, grant: 1, fuse: 0.55, blindDur: 5, noImmunity: true, noSelfFlash: true, max: 2,
        blindRadius: 20, throw: 52,
        official: '200 金币 / 上限2 / S12引信-0.05s / 致盲约5s / 移除免疫 / 不震自己' },
      { name: '回声探测器', eff: 'echo_probe', cd: 60, radius: 30, max: 2, dur: 20,
        official: '200 金币 / 赠送1 / 周期性探测指定区域内敌人数量，并对发出声音的敌人精确标记' }
    ],
    roy: [
      { cd: 60, max: 1, dur: 15, len: 45, noise: 15, undispellable: true,
        official: '250→300 金币(S12) / 上限1 / CD60s / 持续15s / 长45m / 声音15m / 唯一不可驱散' },
      { cd: 60, max: 2, grant: 1, dur: 15, radius: 6, throw: 40, noise: 40, healSmoke: true,
        official: '200 金币 / 赠送1 / 上限2 / CD60s / 持续15s / 半径6m / 投掷40m / 激素枪可染色为治疗烟' }
    ],
    zoya: [
      { cd: 75, max: 3, grant: 1, dur: 14, radius: 4.5, throw: 70, blindDelay: 0.7, gasFriendly: true,
        official: '200 金币 / 赠送1 / S12上限2→3、CD60→75s / 持续约14s / 半径4.5m / 投掷70m+ / 进烟0.7s致盲' },
      /* 官方干员页：蛊的两件战术道具是「致盲毒雾 + 肾上腺素激活」；
       * 「流荧」集群系统是战术装备（充能大招）。旧版把大招当道具卖，
       * 又把旅人的刺激性烟雾挂到蛊身上，属于归属错误。*/
      { name: '肾上腺素激活', eff: 'adrenaline', cd: 60, dur: 12, radius: 20, max: 2,
        official: '250 金币 / 释放无人机为身边友方提供枪械控制能力增益 / 增益期间击杀或助攻会增强下一次增益' }
    ],
    lina: [
      { name: '纳米医疗粉尘', eff: 'heal_dust', cd: 60, hps: 5, dur: 15, radius: 9, max: 2,
        official: '250 金币 / 5 HP/s / 追踪队友的医疗无人机 / 长按自我治疗' },
      { name: '遥控烟雾', eff: 'smoke', cd: 60, dur: 15, throw: 115, radius: 5.2, max: 2, grant: 1,
        official: '200 金币 / 赠送1 / 手势引导可空中转向 / 投掷115m（冷却/持续未公布）' }
    ],
    rowan: [
      { cd: 60, hpCut: 45, radius: 12, max: 2,
        official: '200 金币 / S12最大生命值削减30→45 / 降低上限恢复速度' },
      { cd: 60, grant: 1, max: 2, dur: 18, radius: 4, cough: true,
        official: '250 金币 / 赠送1 / S12持续15→18s / 烟内敌人咳嗽' }
    ],
    terry: [
      { cd: 60, dmg: 110, radius: 6, minDmg: 5, warnRange: 20, fuse: 4, throw: 70, grant: 1,
        official: '250 金币 / 赠送1 / 上限2 / S12最小伤害10→5、警示10→20m / 引信比露娜短' },
      { cd: 60, dmg: 20, slow: 3, trigger: 4, maxDeploy: 15, max: 2,
        official: '250→300 金币(S12) / 赠送? / 上限2 / 10-15伤害25→20 / 触发4m / 部署15m' }
    ],
    david: [
      { cd: 60, grant: 1, max: 2, dur: 25,
        official: '150 金币 / 赠送1 / 速凝混凝土掩体 / 可被复合燃烧弹烧毁' },
      { cd: 60, dmg: 16, dur: 10, fuse: 0.5, max: 2,
        official: '300→250 金币(S12) / 触地爆炸 / 快速烧毁速凝掩体' }
    ],
    alexei: [
      { cd: 45, grant: 1, max: 2, pullRange: 20,
        official: '150 金币 / 赠送1 / 拉回敌人、倒地队友或装备箱 / 绳索可破坏（CD/距离未公布）' },
      { cd: 35, radius: 5, dur: 12, max: 1, dispellable: true,
        official: '300 金币 / 官方赛季调整：上限 2→1、CD 55→35s / 落地额外 30 爆炸伤害+流血 / 网内减速+掉血+发声 / 可被爆炸或近战摧毁' }
    ],
    rashid: [
      { cd: 60, grant: 1, max: 2, dur: 18, radius: 5,
        official: '250 金币 / 赠送1 / S12烟雾15→18s / 直径10m / 非电子设备（飞刀EMP拆不掉）' },
      { name: '巡猎蜘蛛', eff: 'hunter_spider', cd: 60, patrol: 130, max: 2, dur: 14,
        official: '250 金币 / 赠送1 / 自行巡逻追猎 / 捕网大幅限制移动且无法开镜与用干员道具 / 腐蚀目标直接锁定' }
    ],
    gabriel: [
      { cd: 55, grant: 1, max: 2, dur: 7, radius: 4,
        official: '300 金币 / 赠送1 / S12全模式持续10→7s（爆破无伤害/冷却补偿）/ 低温+咳嗽' },
      { cd: 40, max: 2, homing: true,
        official: '250 金币 / 自动追踪 / 干扰视野并标记 / S12烽火CD45→40s（爆破未公布）' }
    ]
  };
  var OFFICIAL_ULT = {
    kai:    { charge: 5, dur: 25, killHeal: 50, killExtend: 5, noise: 27 },
    vyron:  { charge: 3, fuse: 2.5, stun: 4, radius: 5, throw: 72, noise: 50 },
    claire: { charge: 7, dur: 10, reviveHp: 50 },
    helle:  { charge: 6, dur: 20, noise: 25, runNoise: 5.6 },
    landon: { name: '蜂鸟间谍摄像头', eff: 'wingcam', charge: 4, scans: 5, scanInterval: 3 },
    roy:    { charge: 1, dur: 15, hps: 3, heal: 50 },
    lina:   { charge: 7, heal: 50 },
    rowan:  { charge: 6, dur: 40, dmg: 20, immunity: 20 },
    david:  { dmg: 80, radius: 2, subDmg: 60, subCount: 4, armorMit: 0.8 },
    rashid: { dmg: 50, radius: 8, corrosion: 12, dmgBonus: 1.5 },
    terry:  { radius: 30 },
    luke:   { radius: 10, stun: 3 },
    gabriel:{ shots: 6 }
  };
  (function applyOfficial(){
    for (var i = 0; i < OPERATORS.length; i++) {
      var o = OPERATORS[i];
      var ts = OFFICIAL_TAC[o.id];
      if (ts) for (var j = 0; j < ts.length && j < o.tac.length; j++) {
        for (var k in ts[j]) o.tac[j][k] = ts[j][k];
        /* 官方：每回合只刷新 **1 件** 初始道具，其余要在购买阶段花钱买。
         * 之前 OPERATORS 与 OFFICIAL_TAC 各写各的 grant，叠加后出现
         * 「两件都免费」的干员。这里以覆盖层为唯一口径。*/
        o.tac[j].grant = ts[j].grant ? 1 : 0;
        o.tac[j].officialSrc = '2026-11-29 官方干员页 / S12 公告核对';
      }
      var u = OFFICIAL_ULT[o.id];
      if (u) for (var k2 in u) o.ult[k2] = u[k2];
    }
  })();

  DF.OPERATORS = OPERATORS;
  DF.weaponById = function (id) { for (var i = 0; i < WEAPONS.length; i++) if (WEAPONS[i].id === id) return WEAPONS[i]; return null; };
  DF.opById = function (id) { for (var i = 0; i < OPERATORS.length; i++) if (OPERATORS[i].id === id) return OPERATORS[i]; return null; };
})(window);
