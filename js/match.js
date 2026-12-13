/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  match.js
 *  赛制 / 回合流程 / 经济结算 / 攻守互换 / 下包拆包 / 局内购买
 *  数值全部取自 data.js（来源见该文件注释）
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  var M = DF.M, R = DF.RULES, E = DF.ECON;

  var BOT_NAMES = ['雷霆-01', '磐石-02', '夜枭-03', '猎隼-04', '铁砧-05', '游隼-06', '寒鸦-07', '长弓-08', '锋刃-09'];

  /* ------------------------------------------------ 对局 AI 实力分配 【?】
   * 官方只公布段位名称与「胜负+表现决定升降」，未公布匹配机制细节。本作规则：
   *   · 双方基础实力 = 玩家当前段位对应的实力值
   *   · 敌队基础值可比友队高 0~+3（对局更有压力），两队基础差 ≤ 3
   *   · 每个 AI 个体在所属队基础值上 ±SPREAD，参差不齐但差距可控
   */
  var SPREAD = 6;      // 个体相对本队基础值的浮动上限
  var TEAM_GAP = 3;    // 两队基础值最大差值

  function Match(world, opts) {
    this.w = world;
    this.opts = opts || {};
    // 段位分：从本地存档读取；未定级则 0（青铜IV）【A】官方：5 场定级赛后定级
    var saved = DF.loadRank ? DF.loadRank() : { score: 0, placed: false };
    this.rankScore = (opts && opts.rankScore !== undefined) ? opts.rankScore : saved.score;
    this.placementLeft = saved.placed ? 0 : Math.max(0, 5 - (saved.wins + saved.losses));
    this.sideScore = [0, 0];           // 按阵营（0=上半场进攻方）计分
    this.roundNo = 0;
    this.half = 0;                     // 0=上半场 1=下半场
    this.overtime = false;
    this.lossStreak = [0, 0];
    this.phase = 'buy';
    var _self = this; setTimeout(function () { try { _self.armorHint(); } catch (e) {} }, 300);
    this.timer = R.BUY_TIME;
    this.roundResult = null;
    this.planSite = 'A';
    this.finished = false;
    this.winner = null;
    this.log = [];
    this.lastRoundInfo = null;
    this.buildTeams();
  }

  /* ------------------------------------------------------------- 组队 */
  Match.prototype.buildTeams = function () {
    var w = this.w, self = this;
    var ops = DF.OPERATORS.slice();
    var playerOp = DF.opById(this.opts.playerOp) || ops[0];
    // 玩家在阵营 0（上半场进攻）
    var used = [playerOp.id];
    function takeOp() {
      for (var i = 0; i < ops.length; i++) if (used.indexOf(ops[i].id) < 0) { used.push(ops[i].id); return ops[i]; }
      return ops[0];
    }
    var p = w.addPlayer({ id: 0, name: '你', team: 'atk', side: 0, isBot: false, opId: playerOp.id });
    w.local = p;
    var n = 1;
    for (var s = 0; s < 2; s++) {
      var count = s === 0 ? 4 : 5;
      for (var k = 0; k < count; k++) {
        var op = takeOp();
        var bot = w.addPlayer({ id: n, name: BOT_NAMES[(n - 1) % BOT_NAMES.length], team: s === 0 ? 'atk' : 'def', side: s, isBot: true, opId: op.id });
        // 个体实力先按本队基础值占位，startRound 前由 rollAI 统一重掷
        bot.rating = (DF.rankOf(this.rankScore).skill) | 0;
        n++;
      }
    }
    // 装备初始手枪
    w.players.forEach(function (q) {
      q.weapons = [w.makeWeapon('g17'), null];
      q.slot = 0;
      if (q.isBot) { DF.AI.init(q, q.rating); }
    });
  };
  Match.prototype.teamOf = function (p) {
    if (p.side === undefined) p.side = p.team === 'atk' ? 0 : 1;
    return (this.half === 0) ? (p.side === 0 ? 'atk' : 'def') : (p.side === 0 ? 'def' : 'atk');
  };

  /* --------------------------------------------------------- 回合开始 */
  // 按段位掷出本局 9 名 AI 的个体实力值
  Match.prototype.rollAI = function () {
    var base = DF.rankOf(this.rankScore).skill;
    var gap = Math.round((DF.matchRandom() * 2 - 1) * TEAM_GAP);   // -3..+3
    var allyBase = base + (gap > 0 ? 0 : gap);
    var enemyBase = base + (gap > 0 ? gap : 0);
    var out = {}, vs = [];
    this.w.players.forEach(function (q) {
      if (!q.isBot) { out[q.id] = null; return; }
      var b = (q.side === 0) ? allyBase : enemyBase;
      var r = Math.round(b + (DF.matchRandom() * 2 - 1) * SPREAD);
      r = Math.max(5, Math.min(99, r));
      out[q.id] = r; vs.push(r);
    });
    this.aiRatings = out;
    vs.sort(function (a, b) { return a - b; });
    this.ratingRange = { min: vs[0], max: vs[vs.length - 1], allyBase: allyBase, enemyBase: enemyBase };
    return out;
  };

  // 回合开始：玩家没护甲时提醒一次（AI 每回合都会买满，不买会明显吃亏）
  Match.prototype.armorHint = function () {
    if (!this.world || !DF.game || DF.game.match !== this) return;
    var p = this.world.local;
    if (!p || !p.alive) return;
    if (this.phase !== 'buy') return;
    if (p.armor >= 100 && p.helmet) return;
    if (this._armorHinted === this.roundNo) return;
    this._armorHinted = this.roundNo;
    if (DF.UI && DF.UI.toast) {
      DF.UI.toast('按 B 购买护甲（全套 1000 = 头盔+护甲）　对手已装备，减伤 ' +
        Math.round((DF.RULES.ARMOR_MITIGATION || 0.35) * 100) + '%');
    }
  };

  Match.prototype.startRound = function () {
    var w = this.w;
    if (!this.aiRatings) {
      this.rollAI();
      // 把抽到的个体实力写回各 bot
      var rs = this.aiRatings;
      w.players.forEach(function (q) {
        if (q.isBot && rs[q.id] !== null && rs[q.id] !== undefined) {
          q.rating = rs[q.id];
          DF.AI.init(q, q.rating);
        }
      });
    }
    this.roundNo++;
    this.phase = 'buy';
    var _self = this; setTimeout(function () { try { _self.armorHint(); } catch (e) {} }, 300);
    this.timer = R.BUY_TIME;
    this.roundResult = null;
    this.planSite = DF.matchRandom() < 0.5 ? 'A' : 'B';
    w.fx.length = 0; w.projectiles.length = 0; w.deployables.length = 0; w.corpses = [];
    w.resetProps();   // 官方：每回合重新刷新固定烟雾/燃气罐
    w.bomb = { state: 'carried', carrier: null, pos: null, timer: 0, progress: 0, defuseProgress: 0, planter: null, defuser: null };
    w._bombBeepT = 0; w._plantCueT = 0; w._defuseCueT = 0;   // 每回合重置音效节拍

    var firstOfHalf = (this.roundNo === 1 || this.roundNo === R.HALF + 1 || (this.overtime && this.roundNo % 2 === 1 && this.otStartRound === undefined));
    if (this.overtime) firstOfHalf = false;

    var self = this;
    w.players.forEach(function (p) {
      p.team = self.teamOf(p);
      p.alive = true; p.hp = R.MAX_HP;
      p.stance = 'stand'; p.vel = [0, 0, 0]; p.recoil = 0; p.recoilYaw = 0; p.spreadHeat = 0;
      /* 官方渠道文：「每回合开始时会刷新**核心装备**（1 件），
       * 额外道具需要干员在回合开始时进行购买，每个干员的道具所需金额不同」。
       * 旧版两个槽各送 1 件（等于白送两件），与官方不符。
       * data.js 的 core 字段标明该干员哪一件是白送的核心装备，
       * 另一件初始为 0，必须在购买阶段（B）花钱买；一回合内用完即无。*/
      var core = (p.op.core === 0 || p.op.core === 1) ? p.op.core : 0;
      p.skills = [core === 0 ? 1 : 0, core === 1 ? 1 : 0];
      p.skillCd = [0, 0];          // 回复冷却回合开始清零
      p.healT = 0; p.healHps = 0; p.hpCap = 100;
      p.blind = 0; p.slowed = 0; p.emp = 0; p.marked = 0; p.invisible = 0; p.ultActive = 0;
      p.wantPlant = false; p.wantDefuse = false; p.planting = 0; p.defusing = 0;
      p.lastHitBy = null; p.ai && (p.ai.holdPos = null, p.ai.seen = null, p.path = null, p.ai.stage = 0, p.ai.smoked = false);
      p.flying = 0;
      if (p.diedLastRound) {  // 阵亡则当前装备全部清空
        p.weapons = [w.makeWeapon('g17'), null]; p.slot = 0; p.armor = 0; p.helmet = false;
      } else if (!p.weapons[0]) p.weapons = [w.makeWeapon('g17'), null];
      if (p.weapons[0]) { p.weapons[0].mag = p.weapons[0].magSize; }
      if (p.weapons[1]) { p.weapons[1].mag = p.weapons[1].magSize; }
      p.diedLastRound = false;
      // 经济
      if (this.roundNo === 1 || this.roundNo === R.HALF + 1) p.money = E.START_MONEY;
      if (this.overtime && this.otStartRound === undefined) { this.otStartRound = this.roundNo; }
      if (this.overtime && this.roundNo === this.otStartRound) { p.money = E.OT_START_MONEY; p.ult = 100; }
      // 站位
      var sp = w.map.spawns[p.team];
      var idx = p.side === 0 ? (p.id % 5) : (p.id % 5);
      var s = sp[idx % sp.length];
      p.pos = [s[0] + (DF.matchRandom() - 0.5) * 1.2, 0.2, s[1] + (DF.matchRandom() - 0.5) * 1.2];
      /* dirFrom(0) 朝 -z、dirFrom(PI) 朝 +z；
       * 攻方出生在 +z、包点在 -z，守方出生在 -z。
       * 旧写法把两边都设成面朝外墙，地图扩大两倍后一开局就顶着 4m 高墙，
       * 连手雷都扔不出去（HUD「落点 7m · 前方有掩体」）。这里改成面朝包点。*/
      p.yaw = p.team === 'atk' ? 0 : Math.PI;
      p.pitch = 0;
      p.moveDir = [0, 0];
      if (p.isBot) this.autoBuy(p);
    }, this);

    /* 炸药包固定交给玩家（进攻方回合）——用户要求「把炸药包给我」。
     * 旧实现交给 atk[atk.length-1]，即最后一名 AI，玩家整局都摸不到包，
     * 也看不到手持模型，只能等 AI 下包。
     * 玩家在防守方时没有包，仍交给一名 AI 进攻者。*/
    var atk = w.players.filter(function (q) { return q.team === 'atk'; });
    var me = w.local;
    var carrier = (me && me.team === 'atk') ? me : atk[atk.length - 1];
    w.bomb.carrier = carrier; w.bomb.state = 'carried';
    if (carrier === me) this.pushLog('黑潮炸弹已交给你（到 A/B 包点按住 F 安放，G 丢包）');

    this.pushLog('第 ' + this.roundNo + ' 回合 · 购买阶段（30 秒）');
  };

  Match.prototype.pushLog = function (t) { this.log.push(t); if (this.log.length > 60) this.log.shift(); };

  /* ------------------------------------------------------------- 购买 */
  // AI 自动起装（按经济水平选枪 + 护甲 + 技能）
  // 配件组合需落在该档位改装预算内（手枪档上限 200，故只用机械瞄具）
  // 改枪为局外预设：AI 与玩家一律用 DF.LOADOUT 里保存好的方案，局内不再现改

  Match.prototype.autoBuy = function (p) {
    // 官方与攻略推荐的起装顺序：护甲 → 技能道具 → 剩下全部投枪械改装
    // ① 先保命：护甲（头盔+护甲整套 1000；单独护甲 600 不含头盔）
    if (p.money >= E.HELMET_ARMOR_PRICE + 1200) this.buyArmor(p, true);
    else if (p.money >= E.ARMOR_PRICE + 600) this.buyArmor(p, false);
    // ② 技能道具（战术道具需花钱购买且一回合内用完即无）
    for (var s = 0; s < 2; s++) {
      if (p.money >= p.op.price[s] + 800) this.buySkill(p, s);
    }
    // ③ 剩下的钱全部投枪械改装（价格从高到低尝试；AI 不主动起狙：本模式交火距离近）
    var order = ['mp7', 'k437', 'akm', 'mk4', 'pkm', 'mdr', 'aug', 'scarch', 'kc17', 'fs12', 'asval',
      'm4a1', 'qbz951', 's12k', 'thompson', 'warrior', 'vector', 'smg45', 'mp5',
      'revolver', 'deagle', 'm1911', 'g18', 'g17'];
    for (var i = 0; i < order.length; i++) {
      var def = DF.weaponById(order[i]);
      if (!def) continue;
      // 已装备同款则不再重复购买（省下钱留给下回合）
      if (p.weapons[0] && p.weapons[0].def.id === def.id) break;
      var att = DF.getLoadout(def.id);
      var cost = this.priceOf(def.id, att);
      // 真实经济节奏：买枪后要留出下回合的护甲/技能开销，否则宁可 eco 攒钱
      var keep = 1200;
      if (p.money >= cost + keep) {
        if (this.buyWeapon(p, 0, def.id, att).ok) break;
      }
    }
  };

  Match.prototype.priceOf = function (id, att) {
    var def = DF.weaponById(id);
    if (!def) return 0;
    var w = this.w.makeWeapon(id, att);
    return def.price + w.attCost;
  };
  Match.prototype.buyWeapon = function (p, slot, id, att) {
    att = att || DF.getLoadout(id);      // 局内只能用局外预设方案
    var price = this.priceOf(id, att);
    if (p.money < price) return { ok: false, msg: '资金不足' };
    var def = DF.weaponById(id);
    var w = this.w.makeWeapon(id, att);
    if (w.attCost > DF.TIERS[def.tier].budget) return { ok: false, msg: '超出该档位改装预算上限（' + DF.TIERS[def.tier].budget + '）' };
    p.money -= price;
    p.weapons[slot] = w;
    p.slot = slot;
    return { ok: true, msg: '已购买 ' + def.name + '（' + price + '）' };
  };
  // 护甲：官方为「头盔 + 护甲」一套。头盔不能单独买，想补满（头盔+护甲都满）
  // 就必须买全套 1000；只花 600 买的是单护甲，头盔不会补。
  Match.prototype.buyArmor = function (p, fullSet) {
    var price = fullSet ? E.HELMET_ARMOR_PRICE : E.ARMOR_PRICE;
    if (p.money < price) return { ok: false, msg: '资金不足' };
    if (fullSet) {
      if (p.armor >= R.ARMOR_MAX && p.helmet) return { ok: false, msg: '头盔+护甲已满' };
      p.money -= price; p.armor = R.ARMOR_MAX; p.helmet = true;
      return { ok: true, msg: '已购买头盔+护甲全套（补满）' };
    }
    if (p.armor >= R.ARMOR_MAX) return { ok: false, msg: '护甲已满（头盔需买全套才补）' };
    p.money -= price; p.armor = R.ARMOR_MAX;
    return { ok: true, msg: '已购买护甲（头盔未补，需买全套）' };
  };
  // 战术道具：一回合内用完即无，购买可补充持有量（上限 max，默认 2）
  Match.prototype.buySkill = function (p, idx) {
    var price = p.op.price[idx], t = p.op.tac[idx];
    var cap = t.max || 2;
    if (p.money < price) return { ok: false, msg: '资金不足' };
    if (p.skills[idx] >= cap) return { ok: false, msg: '持有量已达上限 ' + cap };
    p.money -= price; p.skills[idx]++;
    // 买回道具 = 又有存货了，取消「用尽后的回复冷却」，避免 CD 到点白送一件
    if (p.skillCd) p.skillCd[idx] = 0;
    return { ok: true, msg: '已购买 ' + t.name + '（持有 ' + p.skills[idx] + '/' + cap + '）' };
  };
  Match.prototype.sellLooted = function (p, idx) {
    var w = p.weapons[idx];
    if (!w || !w.looted) return { ok: false, msg: '只能变卖拾取/非默认武器' };
    var gain = Math.round((w.def.price + w.attCost) * E.SELL_RATIO);
    p.money = Math.min(E.MONEY_CAP, p.money + gain);
    p.weapons[idx] = idx === 0 ? this.w.makeWeapon('g17') : null;
    if (p.slot === idx) p.slot = 0;
    return { ok: true, msg: '变卖获得 ' + gain };
  };

  /* --------------------------------------------------------- 回合更新 */
  Match.prototype.update = function (dt) {
    var w = this.w, self = this;
    if (this.finished) return;

    if (this.phase === 'buy') {
      this.timer -= dt;
      // 购买阶段：全员冻结在出生区（官方：30 秒准备期只用于购买，不能提前推进）
      w.players.forEach(function (p) {
        p.moveDir = [0, 0]; p.vel[0] = 0; p.vel[2] = 0;
        var sp = w.map.spawns[p.team];
        var home = sp[p.id % sp.length];
        // 出生区半径按地图尺度缩放（地图扩大两倍后写死 12m 会过紧）
        var leash = ((w.map && w.map.viewCap) || 42) * 0.22;
        if (Math.hypot(p.pos[0] - home[0], p.pos[2] - home[1]) > leash) {
          p.pos = [home[0], 0.2, home[1]]; p.vel = [0, 0, 0];
        }
      });
      if (this.timer <= 0) {
        this.phase = 'live';
        this.timer = R.ROUND_TIME;
        this.pushLog('第 ' + this.roundNo + ' 回合 · 交战开始（1 分 55 秒）');
      }
    } else if (this.phase === 'live') {
      this.timer -= dt;
      // 下包 / 拆包进度
      this.tickActions(dt);
      var boom = w.updateBomb(dt, this);
      if (boom === 'exploded') return this.endRound('爆炸', 'atk');
      if (this.timer <= 0 && w.bomb.state !== 'planted') return this.endRound('时间耗尽未下包', 'def');
      // 胜负
      var atkAlive = 0, defAlive = 0;
      w.players.forEach(function (p) { if (p.alive) { if (p.team === 'atk') atkAlive++; else defAlive++; } });
      if (defAlive === 0) return this.endRound('进攻方团灭防守方', 'atk');
      if (atkAlive === 0 && w.bomb.state !== 'planted') return this.endRound('防守方团灭进攻方', 'def');
      if (w.bomb.state === 'defused') return this.endRound('防守方拆弹成功', 'def');
    } else if (this.phase === 'over') {
      this.timer -= dt;
      if (this.timer <= 0) this.nextRound();
    }
  };

  Match.prototype.tickActions = function (dt) {
    var w = this.w, b = w.bomb;
    var planter = null, defuser = null;
    for (var i = 0; i < w.players.length; i++) {
      var p = w.players[i];
      if (!p.alive) continue;
      p.planting = 0; p.defusing = 0;
      // 下包
      if (p.team === 'atk' && p.wantPlant && b.state === 'carried' && b.carrier === p && w.inSite(p)) {
        var moving = Math.hypot(p.vel[0], p.vel[2]) > 0.6;
        if (!moving) planter = p;
      }
      // 拆包
      if (p.team === 'def' && p.wantDefuse && b.state === 'planted' && w.tryDefuse(p)) {
        var moving2 = Math.hypot(p.vel[0], p.vel[2]) > 0.6;
        if (!moving2) defuser = p;
      }
    }
    if (planter) {
      b.progress += dt; planter.planting = b.progress;
      // 安放过程：每 0.5 秒一声「咔哒」，让玩家知道进度在走
      var cue = w.sfx && w.sfx.bombCue ? w.sfx.bombCue.bind(w.sfx) : null;
      if (cue) {
        w._plantCueT = (w._plantCueT || 0) - dt;
        if (w._plantCueT <= 0) { w._plantCueT = 0.5; cue('plant'); }
      }
      if (b.progress >= R.PLANT_TIME) {
        b.state = 'planted'; b.pos = [planter.pos[0], 0.35, planter.pos[2]];
        b.timer = R.FUSE; b.planter = planter; b.progress = 0;
        planter.money = Math.min(E.MONEY_CAP, planter.money + E.PLANT_SELF);
        w.players.forEach(function (q) { if (q.team === 'atk') q.money = Math.min(E.MONEY_CAP, q.money + E.PLANT_TEAM); });
        planter.plants = (planter.plants || 0) + 1;
        var pn = (planter.op && planter.op.ult && planter.op.ult.charge) || 6;
        planter.ult = Math.min(100, planter.ult + 100 / pn);
        this.pushLog(planter.name + ' 安放了黑潮炸弹（' + R.FUSE + ' 秒后引爆）');
        w.events.push({ type: 'plant', name: planter.name, site: w.inSite(planter) });
        if (cue) cue('planted');
      }
    } else if (b.state === 'carried') { b.progress = 0; w._plantCueT = 0; }

    if (defuser) {
      b.defuseProgress += dt; defuser.defusing = b.defuseProgress;
      var cue2 = w.sfx && w.sfx.bombCue ? w.sfx.bombCue.bind(w.sfx) : null;
      if (cue2) {
        w._defuseCueT = (w._defuseCueT || 0) - dt;
        if (w._defuseCueT <= 0) { w._defuseCueT = 0.5; cue2('defuse'); }
      }
      if (b.defuseProgress >= R.DEFUSE_TIME) {
        b.state = 'defused'; b.defuser = defuser;
        defuser.defuses = (defuser.defuses || 0) + 1;
        var dn = (defuser.op && defuser.op.ult && defuser.op.ult.charge) || 6;
        defuser.ult = Math.min(100, defuser.ult + 100 / dn);
        this.pushLog(defuser.name + ' 拆除成功');
        if (cue2) cue2('defused');
        w.events.push({ type: 'defuse', name: defuser.name });
      }
    } else if (b.state === 'planted') { b.defuseProgress = Math.max(0, b.defuseProgress - dt * 0.5); w._defuseCueT = 0; }
  };

  /* --------------------------------------------------------- 回合结束 */
  Match.prototype.endRound = function (reason, winTeam) {
    var w = this.w, self = this;
    this.phase = 'over';
    this.timer = 4.5;
    var winSide = -1;
    w.players.forEach(function (p) { if (p.team === winTeam) winSide = p.side; });
    this.sideScore[winSide]++;
    var loseSide = 1 - winSide;

    // 经济结算
    var losersAreAtk = winTeam === 'def';
    var bombPlanted = w.bomb.state === 'planted' || w.bomb.state === 'exploded' || w.bomb.state === 'defused';
    this.lossStreak[winSide] = 0;
    this.lossStreak[loseSide]++;
    var streak = this.lossStreak[loseSide];
    var loseMoney = E.LOSE;
    if (streak === 2) loseMoney = E.LOSE_STREAK_2;
    else if (streak >= 3) loseMoney = E.LOSE_STREAK_3;

    w.players.forEach(function (p) {
      if (p.side === winSide) p.money = Math.min(E.MONEY_CAP, p.money + E.WIN);
      else {
        var m = loseMoney;
        if (losersAreAtk && !bombPlanted && p.alive) m = E.LOSE_PASSIVE_ATK; // 进攻方消极战败
        p.money = Math.min(E.MONEY_CAP, p.money + m);
      }
      if (!p.alive) p.diedLastRound = true;
    });

    this.roundResult = {
      reason: reason, winTeam: winTeam, winSide: winSide,
      score: this.sideScore.slice(), round: this.roundNo
    };
    this.pushLog('第 ' + this.roundNo + ' 回合结束：' + (winTeam === 'atk' ? '进攻方' : '防守方') + '获胜（' + reason + '）');

    // 赛点判定（用户确认赛制：半场 6 回合，先到 7 分；6:6 投票；加时每回合换攻防，先到 8 分）
    var a = this.sideScore[0], b2 = this.sideScore[1];
    var done = false;
    if (!this.overtime) {
      if (a >= R.WIN_ROUNDS || b2 >= R.WIN_ROUNDS) { done = true; }
      else if (this.roundNo >= R.REGULATION && a === b2) {
        // 常规赛打满 12 回合战平（6:6）→ 投票机制
        this.tieVote = true;
        var goOt = this.resolveTieVote();
        if (goOt) {
          this.overtime = true;
          this.pushLog('6:6 平局，投票通过 → 进入加时赛（每回合攻防转换，资金固定 ' + E.OT_START_MONEY + '，先到 ' + R.OT_TARGET + ' 分获胜）');
        } else {
          this.finished = true;
          this.winner = -1;   // 判定平局
          this.phase = 'done';
          this.pushLog('6:6 平局，投票判定平局 → 比赛结束');
        }
      }
    } else {
      if (a >= R.OT_TARGET || b2 >= R.OT_TARGET) done = true;
    }
    if (done) {
      this.finished = true;
      this.winner = a > b2 ? 0 : 1;
      this.phase = 'done';
      this.settleRank();
    }
  };

  /* ------------------------------------------------ 段位分结算 【A】【?】
   * 官方：段位提升由胜负决定，同时综合衡量对局表现与比赛水平。
   * 官方未公布具体加减分公式。本作采用（已按用户反馈收紧）：
   *   定级赛（前 5 场）：胜 +10 ~ +26，负不扣分
   *   正式局：胜 +12 ~ +24，负 -24 ~ -12
   *   高段位加分衰减：钻石 ×0.85 / 赤枭 ×0.75 / 传奇 ×0.65 / 王冠 ×0.55
   *   （扣分不衰减 —— 高段位掉分同样容易，避免只上不下）
   * 参数集中在 DF.RANK_TUNE，可随时调整。
   */
  Match.prototype.settleRank = function () {
    if (this.rankSettled) return null;
    this.rankSettled = true;
    var p = this.w.local;
    var win = (this.winner === 0) === (p.side === 0);
    var perf = 0;
    perf += (p.kills || 0) * 1.0;
    perf += (p.headshots || 0) * 0.5;
    perf += (p.plants || 0) * 2.0;
    perf += (p.defuses || 0) * 2.0;
    perf += ((p.damageDealt || 0) / 100) * 0.6;
    perf = Math.max(0, Math.min(12, perf));          // 表现分 0-12
    var placing = this.placementLeft > 0;
    var T = DF.RANK_TUNE;
    var before = this.rankScore;
    var rankBefore = DF.rankOf(before);
    var scale = T.GAIN_SCALE[rankBefore.idx] || 1;
    var delta;
    if (placing) {
      // 定级赛只加分不扣分
      delta = win ? Math.round((T.PLACE_WIN_MIN + perf * T.PLACE_WIN_PERF) * scale) : 0;
    } else if (win) {
      delta = Math.round((T.WIN_BASE + perf * T.WIN_PERF) * scale);   // 胜 +12~+24（高段位衰减）
    } else {
      delta = Math.round(T.LOSE_BASE + perf * T.LOSE_PERF);            // 负 -24~-12（不衰减）
    }
    // 保底：0 分不再往下扣
    if (before + delta < 0) delta = -before;
    var r = DF.loadRank();
    r.score = Math.max(0, before + delta);
    if (win) r.wins++; else r.losses++;
    if (placing) { this.placementLeft--; if (this.placementLeft <= 0) r.placed = true; }
    DF.saveRank(r);
    this.rankScore = r.score;
    var rankAfter = DF.rankOf(r.score);
    this.rankResult = {
      delta: delta, before: before, after: r.score,
      beforeLabel: rankBefore.label, afterLabel: rankAfter.label,
      promoted: (rankAfter.idx > rankBefore.idx) || (rankAfter.idx === rankBefore.idx && rankAfter.tier !== rankBefore.tier && delta > 0),
      demoted: (rankAfter.idx < rankBefore.idx) || (rankAfter.idx === rankBefore.idx && rankAfter.tier !== rankBefore.tier && delta < 0),
      placing: placing, placementLeft: this.placementLeft,
      perf: Math.round(perf * 10) / 10, win: win
    };
    return this.rankResult;
  };

  // 6:6 平局投票：真实对局由 10 名玩家投票；此处由 AI 队友按对局态势决定。
  // 玩家侧可通过 UI 的「加赛 / 平局」按钮表达意见，玩家投票权重更高。
  Match.prototype.resolveTieVote = function () {
    if (this.playerVote !== undefined) return this.playerVote === 'ot';
    // 无玩家意见时：按当前连胜态势决定（领先态势一方更想打完）
    return true;   // 默认选择加赛（继续分出胜负）
  };

  Match.prototype.nextRound = function () {
    if (this.finished) return;
    // 半场换边：第 6 回合结束后攻守互换
    if (!this.overtime && this.roundNo === R.HALF) {
      this.half = 1;
      this.pushLog('半场结束（第 ' + R.HALF + ' 回合），攻守互换');
    }
    // 加时赛：每一回合都攻防转换
    if (this.overtime && R.OT_SWAP_EVERY) {
      this.half = 1 - this.half;
      this.pushLog('加时赛攻守转换');
    }
    this.startRound();
  };

  Match.prototype.scoreDisplay = function () {
    var p = this.w.local;
    var my = p.side, opp = 1 - p.side;
    return { me: this.sideScore[my], opp: this.sideScore[opp], myTeam: this.teamOf(p) };
  };

  DF.Match = Match;
})(window);
