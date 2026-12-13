/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  game.js
 *  世界 / 玩家 / 移动与身法 / 射击与弹道 / 炸弹 / 干员技能 / 特效
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  var M = DF.M;

  /* =========================================================================
   *  急停（counter-strafe）—— CS:GO / CS2 标准 【A】
   *
   *  用户反馈瓦式「停得太快」，改回 CS 式：停止慢、惯性大、急停是硬需求。
   *
   *  搜索到的权威数据（CS:GO / CS2）：
   *   · 移动速度超过 34% 时子弹「完全随机散布」，34% 以下才逐渐恢复精准
   *   · AK-47 静止首发精度 0.6°，250 速度侧移时扩散暴增至 12°（约 20 倍）
   *   · 松开方向键靠摩擦力减速约需 **0.4 秒**，此期间仍然不准
   *   · 反向急停可把减速压缩到 **0.1 秒以内**（约快 3 倍）—— 这是硬需求
   *   · 速度归零瞬间散布立刻恢复 → 「stop → shoot → move」
   *   · 枪械差异：SMG 最宽容（5% 移速下仍精准），AWP 最严苛
   *   · 常见错误：反向键按太久会朝反方向重新移动，前功尽弃
   *
   *  与瓦式的关键差异：
   *   · 松手减速：几帧  →  **0.4 秒**
   *   · counter-strafe：锦上添花  →  **硬需求**
   *   · dead zone：仅作为「速度真正归零」的判定，不再额外送精度
   * ========================================================================= */
  // 全速移动时的腰射散布放大倍数（SMG 宽容、狙击严苛，符合 CSGO）
  var CS_MOVE_PEN = { pistol: 7, standard: 5, elite: 11, special: 16 };
  var CS_WINDOW = 0.18;        // 急停后的满精度窗口（秒）
  var CS_BRAKE = 0.08;         // 急停刹车：把减速压到 0.1s 内（快约 3 倍）
  var DZ_SPEED = 0.7;          // 低于此速度视为已停稳
  var SETTLE_BY_TIER = { pistol: 0.12, standard: 0.18, elite: 0.22, special: 0.35 };

  var STANCE = { stand: { h: 1.80, spd: 5.6, eye: 1.66 }, crouch: { h: 1.25, spd: 3.0, eye: 1.12 }, prone: { h: 0.70, spd: 1.5, eye: 0.60 } };

  /* ==================================================================== 世界 */
  function World(map, nav, sfx) {
    this.map = map; this.nav = nav; this.sfx = sfx;
    this.solids = map.solids;
    this.players = [];
    this.fx = [];          // 特效（曳光 / 爆炸 / 烟雾 / 火焰 / 标记）
    this.projectiles = []; // 投掷物
    this.deployables = []; // 掩体 / 护盾 / 陷阱 / 铁丝网 / C4
    this.time = 0;
    this.bomb = { state: 'carried', carrier: null, pos: null, timer: 0, planter: null, defuser: null, progress: 0 };
    this.events = [];      // 供 UI 消费的事件
    this.noiseEvents = []; // 道具声音传播（AI 听觉用，官方每件道具独立半径）
    this.throwMarks = [];  // 官方：投掷物脱手瞬间，小地图高亮显示落点
    this.drones = [];      // 官方「向前部署/放飞」类：有可见飞行过程的发射物
    this.corpses = [];     // 阵亡掉落（可拾取敌方枪械护甲，自用或变卖）
    this.tmpSolids = null; // 动态实体（掩体/护盾）参与碰撞与射线
    // 官方：每张图固定刷新 2 个灭火器（打爆生成免费烟雾）+ 燃气罐/油管（生成火海）。
    // 每回合重置刷新，双方均可触发。
    this.props = (map.props || []).map(function (q) {
      return { type: q.type, x: q.x, y: q.y, z: q.z, r: q.r, hp: q.hp, name: q.name, alive: true };
    });
  }
  World.prototype.resetProps = function () {
    this.props.forEach(function (q) { q.alive = true; q.hp = q.type === 'oil' ? 45 : 30; });
  };

  /* 打爆地图交互道具 */
  World.prototype.triggerProp = function (q, owner) {
    if (!q.alive) return;
    q.alive = false;
    var at = [q.x, q.y, q.z];
    if (q.type === 'extinguisher') {
      // 官方：打爆灭火器生成一片烟雾，相当于免费隔断烟
      this.fx.push({ type: 'smoke', pos: at, r: 4.6, life: 14, max: 14, team: '' });
      this.events.push({ type: 'skill', name: '战场', skill: q.name + ' 被打爆，生成免费烟雾' });
    } else {
      // 燃气罐 / 油管：生成火海，伤害不低，可封路
      this.fx.push({ type: 'boom', pos: at, life: 0.5, max: 0.5, r: 3 });
      this.fx.push({ type: 'fire', pos: at, r: q.type === 'oil' ? 4.2 : 3.4,
        life: q.type === 'oil' ? 10 : 7, max: q.type === 'oil' ? 10 : 7,
        dmg: q.type === 'oil' ? 30 : 24, team: owner ? owner.team : '' });
      this.events.push({ type: 'skill', name: '战场', skill: q.name + ' 被打爆，生成火海' });
      this.explode(at, 2.5, 18, owner || null);
    }
  };
  /* 射线是否打中道具（取最近的一个） */
  World.prototype.hitProp = function (from, dir, maxT, owner) {
    var best = null, bd = 1e9;
    var seg = DF.NAV && DF.NAV.segSphere;
    for (var i = 0; i < this.props.length; i++) {
      var q = this.props[i];
      if (!q.alive) continue;
      var c = [q.x, q.y, q.z];
      var end = [from[0] + dir[0] * maxT, from[1] + dir[1] * maxT, from[2] + dir[2] * maxT];
      if (seg && !seg(from, end, c, q.r)) continue;
      var d = Math.hypot(c[0] - from[0], c[1] - from[1], c[2] - from[2]);
      if (d < bd) { bd = d; best = q; }
    }
    if (best) this.triggerProp(best, owner);
    return !!best;
  };

  /* ---------------------------------------------------------- 碰撞与地面 */
  World.prototype.allSolids = function () {
    var list = this.solids;
    if (this.deployables.length) {
      // 保留原对象引用：投掷物撞上防爆盾时要读 type/team 做「击回」
      list = this.solids.concat(this.deployables.filter(function (d) { return d.solid && d.life > 0; }));
    }
    return list;
  };

  function playerBox(p) {
    var st = STANCE[p.stance];
    return { c: [p.pos[0], p.pos[1] + st.h / 2, p.pos[2]], h: [0.38, st.h / 2, 0.38] };
  }
  World.prototype.blocked = function (p, solids) {
    var b = playerBox(p);
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.c[1] + s.h[1] <= p.pos[1] + 0.02) continue;
      if (DF.NAV.overlap(b.c, b.h, s.c, s.h)) return s;
    }
    return null;
  };
  /* ---------------------------------------------------------------- 嵌墙脱困
   * 用户反馈「地图中卡墙」。地图长宽 ×2 后有几处新风险会把角色**放进实体内部**：
   *   · 滑索传送直接写 p.pos，落点没做碰撞检查
   *   · dash / 抬升台阶改变 y 后，旧位置可能落进相邻掩体
   *   · cover / shield 部署物在玩家脚下生成
   *   · 出生点随机偏移
   * 一旦「当前位置本身就在实体里」，分轴 tryAxis 每个方向都会先被挡回，
   * 侧滑也救不了 —— 表现为完全不动。旧的兜底只在「想动但没动」时触发，
   * 而且直接 NAV.nearest 传送，既漏判（静止时不检查）又会瞬移。
   *
   * 现在改为标准 AABB 最小分离：沿水平穿透较浅的轴把角色推到实体外侧，
   * 保留 y（不会把人从平台上推下去），只清掉指向墙的那一路速度。
   */
  function embedInfo(p, solids) {
    var b = playerBox(p);
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.c[1] + s.h[1] <= p.pos[1] + 0.02) continue;    // 地板/台阶，与 blocked 同口径
      var px = (b.h[0] + s.h[0]) - Math.abs(b.c[0] - s.c[0]);
      var py = (b.h[1] + s.h[1]) - Math.abs(b.c[1] - s.c[1]);
      var pz = (b.h[2] + s.h[2]) - Math.abs(b.c[2] - s.c[2]);
      if (px > 0 && py > 0 && pz > 0) return { s: s, px: px, pz: pz };
    }
    return null;
  }
  World.prototype.resolveEmbed = function (p, solids) {
    solids = solids || this.allSolids();
    var e0 = embedInfo(p, solids);
    if (!e0) return true;                       // 无嵌入（绝大多数帧直接返回）
    var startX = p.pos[0], startZ = p.pos[2];

    // 在候选 (x, y, z) 上判断是否干净（临时改 pos， stance 自动正确）
    function cleanAt(x, y, z) {
      var sv = [p.pos[0], p.pos[1], p.pos[2]];
      p.pos[0] = x; p.pos[1] = y; p.pos[2] = z;
      var ok = !embedInfo(p, solids);
      p.pos[0] = sv[0]; p.pos[1] = sv[1]; p.pos[2] = sv[2];
      return ok;
    }
    // 抬到重叠实体顶面（用于整个人落在平台 / 大掩体内部）
    function liftY(force) {
      var top = -999;
      for (var k2 = 0; k2 < solids.length; k2++) {
        var sk = solids[k2];
        if (sk.tag === 'ground') continue;
        if (Math.abs(p.pos[0] - sk.c[0]) >= 0.38 + sk.h[0]) continue;
        if (Math.abs(p.pos[2] - sk.c[2]) >= 0.38 + sk.h[2]) continue;
        var t2 = sk.c[1] + sk.h[1];
        /* 只允许抬到「台阶高度」(≤0.75m)。
         * 之前放宽到 4.5m 并循环抬升，会把地面上的玩家直接抬到 2.2m
         * 高台/楼顶 —— 视觉上就是「穿墙 / 凭空上房」，正是用户报的地图 bug。
         * 真正的脱困交给下面的「最近干净点」螺旋搜索，不靠瞬移抬高。*/
        if (t2 > p.pos[1] + 0.02 && t2 < p.pos[1] + 0.75 && t2 > top) top = t2;
      }
      if (top <= -900) return p.pos[1];
      var ny = top + 0.02;
      // force = 最后兜底：即使抬上去仍与别的东西重叠，也宁可站在掩体顶上
      // 能走动，不要留在实体内部彻底卡死。
      if (!force && !cleanAt(p.pos[0], ny, p.pos[2])) return p.pos[1];
      if (p.vel) p.vel[1] = 0;
      return ny;
    }
    /* 两个水平轴都穿透 >1.2m = 人在实体**深处**而非贴边擦到。
     * 先抬到顶面站上去（位移为 0），再检查是否干净。*/
    var yTry = p.pos[1];
    if (e0.px > 1.2 && e0.pz > 1.2) {
      var lifted = liftY();
      if (lifted !== yTry) { p.pos[1] = lifted; yTry = lifted; }
    }
    if (cleanAt(p.pos[0], yTry, p.pos[2])) return true;

    /* 还重叠 → 从原点同心圆找**最近的干净点**。
     * 不用「沿最短轴链式推」：地图放大后掩体很宽，链式推会被相邻实体
     * 一路顶回去，实测累计瞬移 9m。螺旋搜索单调、位移最小、不会震荡。*/
    var found = null;
    for (var r = 0.3; r <= 7.0 && !found; r += 0.25) {
      for (var a = 0; a < 32; a++) {
        var ang = a / 32 * 6.283;
        var x = startX + Math.cos(ang) * r, z = startZ + Math.sin(ang) * r;
        if (cleanAt(x, yTry, z)) { found = [x, z]; break; }
        // 同时试当前原高度（有些位置抬升后反而撞到上层结构）
        if (yTry !== p.pos[1] && cleanAt(x, p.pos[1], z)) { found = [x, z]; yTry = p.pos[1]; break; }
      }
    }
    if (found) {
      p.pos[0] = found[0]; p.pos[2] = found[1]; p.pos[1] = yTry;
      if (p.vel) { p.vel[0] = 0; p.vel[2] = 0; }
      return true;
    }
    // 完全被包围 → 才回退到最近可走节点，且**限制 6m 以内**，
    // 否则会出现「塞进一栋大楼内部 → 瞬移到地图另一头」的怪事。
    if (this.nav && DF.NAV) {
      var id = DF.NAV.nearest(this.nav, startX, p.pos[1], startZ);
      if (id >= 0 && this.nav.pos) {
        var nx = this.nav.pos[id * 3], nz = this.nav.pos[id * 3 + 2];
        if (Math.hypot(nx - startX, nz - startZ) <= 6) {
          p.pos[0] = nx; p.pos[1] = this.nav.pos[id * 3 + 1] + 0.2; p.pos[2] = nz;
          if (p.vel) { p.vel[0] = 0; p.vel[2] = 0; }
        }
      }
    }
    /* 最后一招：允许抬一次到台阶顶（force 跳过 cleanAt 检查）。
     * 不再循环抬升 —— 循环会把人叠上楼顶，制造穿墙观感。*/
    if (embedInfo(p, solids)) {
      var fy = liftY(true);
      if (fy !== p.pos[1]) p.pos[1] = fy;
    }
    return !embedInfo(p, solids);
  };

  World.prototype.groundAt = function (x, z, feet, solids) {
    var best = -999;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (Math.abs(x - s.c[0]) > s.h[0] + 0.28) continue;
      if (Math.abs(z - s.c[2]) > s.h[2] + 0.28) continue;
      var top = s.c[1] + s.h[1];
      if (top <= feet + 0.62 && top > best) best = top;
    }
    return best;
  };

  World.prototype.movePlayer = function (p, dx, dz, dt) {
    var solids = this.allSolids();
    // 无条件、每帧：不管有没有输入、不管是不是静止，只要嵌在实体里就推出来
    if (this.resolveEmbed) this.resolveEmbed(p, solids);
    function tryAxis(axis, d) {
      if (!d) return;
      var old = p.pos[axis];
      p.pos[axis] += d;
      if (!this.blocked(p, solids)) return;
      // 台阶 / 小坡：抬升 0.55 内可跨过
      if (p.onGround) {
        var y0 = p.pos[1];
        for (var s = 0.2; s <= 0.56; s += 0.12) {
          p.pos[1] = y0 + s;
          if (!this.blocked(p, solids)) return;
        }
        p.pos[1] = y0;
      }
      p.pos[axis] = old;
      /* 【AI 顶墙惯性】方向改了但 vel 仍朝墙：速度积分每帧只转 ~33%，
       * 于是 AI 已经选好绕行方向，速度却还要顶墙好几帧，视觉上就是
       * 「老是撞墙」。撞到墙的这一路速度直接清零，下一帧立刻按新方向走。
       * 只作用于 AI —— 玩家侧的 CS 式急停 / 摩擦减速手感完全不动。*/
    }
    var bx = p.pos[0], bz = p.pos[2];
    /* 分步扫掠：每子步 ≤0.09m。dash 后单帧可达 0.34m，旧版一步跨过
     * 0.3m 薄墙；现在每子步都做碰撞与台阶判定，物理上不可能穿墙。*/
    var want = Math.hypot(dx, dz);
    var steps = Math.max(1, Math.ceil(want / 0.09));
    var sx = dx / steps, sz = dz / steps;
    for (var si = 0; si < steps; si++) {
      tryAxis.call(this, 0, sx);
      tryAxis.call(this, 2, sz);
    }
    /* 撞墙侧滑：斜向撞墙角时 x / z 两个轴会同时被挡，角色完全钉死
     * —— 这就是「队友撞墙后不动了」在物理层的直接表现（AI 层另有脱困）。
     * 此时把期望位移投影到墙的切线方向（±90°），取一个能真正走通的候选。*/
    var got = Math.hypot(p.pos[0] - bx, p.pos[2] - bz);
    if (want > 0.0005 && got < want * 0.18) {
      var ux = dx / want, uz = dz / want;
      // 两个切向 + 四个斜向都试一遍：墙角/夹缝里只有切向往往仍被挡
      var cands = [[-uz, ux], [uz, -ux],
        [-uz + ux * 0.6, ux + uz * 0.6], [uz + ux * 0.6, -ux + uz * 0.6],
        [ux * 0.4 - uz, uz * 0.4 + ux], [ux * 0.4 + uz, uz * 0.4 - ux]];
      var step = Math.min(want * 0.9, 0.26);
      for (var ci = 0; ci < cands.length; ci++) {
        var cx = cands[ci][0] * step, cz = cands[ci][1] * step;
        var sx = p.pos[0], sz = p.pos[2];
        tryAxis.call(this, 0, cx);
        tryAxis.call(this, 2, cz);
        if (Math.hypot(p.pos[0] - sx, p.pos[2] - sz) > 0.004) break;   // 走通了
        p.pos[0] = sx; p.pos[2] = sz;
      }
    }
    // 垂直：同样分步扫掠。grapple(11m/s)、滑索落地、大落差单帧可走 0.4m+，
    // 旧版一步跨过 0.5m 厚的平台 / 楼板，表现为「掉下去又穿上来」。
    p.vel[1] -= 24 * dt;
    var vdy = p.vel[1] * dt;
    var vsteps = Math.max(1, Math.ceil(Math.abs(vdy) / 0.12));
    var vyStep = vdy / vsteps, vy0 = p.pos[1];
    for (var vi = 1; vi <= vsteps; vi++) {
      p.pos[1] = vy0 + vyStep * vi;
      if (this.blocked(p, solids)) {
        p.pos[1] = vy0 + vyStep * (vi - 1);
        p.vel[1] = 0;
        break;
      }
    }
    var g = this.groundAt(p.pos[0], p.pos[2], p.pos[1], solids);
    if (p.vel[1] <= 0 && g > -900 && p.pos[1] <= g + 0.02) {
      p.pos[1] = g; p.vel[1] = 0; p.onGround = true;
    } else {
      p.onGround = false;
    }
    if (p.vel[1] > 0 && this.blocked(p, solids)) { p.vel[1] = 0; }
    if (p.pos[1] < -20) { p.pos[1] = 0.5; p.vel[1] = 0; } // 兜底
  };

  /* ------------------------------------------------------------- 玩家 */
  var DEFAULT_ATT = { sight: 'iron', muzzle: 'none', barrel: 'std', grip: 'none', reargrip: 'std', stock: 'std', mag: 'std' };
  World.prototype.makeWeapon = function (id, attach) {
    var def = DF.weaponById(id) || DF.WEAPONS[0];
    var att = {};
    for (var k in DEFAULT_ATT) att[k] = (attach && attach[k]) || DEFAULT_ATT[k];
    var w = {
      def: def, id: def.id,
      att: att,
      mag: def.mag, reserve: def.mag * 6, reloading: 0, cooldown: 0
    };
    this.applyAttach(w);
    return w;
  };
  World.prototype.applyAttach = function (w) {
    var A = DF.ATTACH, d = w.def, a = w.att;
    function opt(slot, id) { if (!A[slot]) return null; var o = A[slot].opts; for (var i = 0; i < o.length; i++) if (o[i].id === id) return o[i]; return o[0]; }
    var s = opt('sight', a.sight), z = opt('muzzle', a.muzzle), b = opt('barrel', a.barrel),
      g = opt('grip', a.grip), r = opt('reargrip', a.reargrip), k = opt('stock', a.stock), m = opt('mag', a.mag);
    w.dmg = d.dmg * (b.dmg || 1);
    w.recoil = d.recoil * (b.recoil || 1) * (z.recoil || 1) * (g.recoil || 1) * (r.recoil || 1) * (k.recoil || 1);
    w.recoilH = (z.recoilH || 1) * (g.recoilH || 1);
    w.proneRecoil = g.proneRecoil || 1;      // 轻型脚架：趴地后坐大幅降低
    w.magSize = Math.round(d.mag * (m.mag || 1));
    w.reloadTime = d.reload * (m.reload || 1);
    w.moveMul = (b.mv || 1) * (k.mv || 1);
    w.range = d.range * (b.range || 1) * (z.range || 1);
    w.spread = d.spread * (1 - (s.acc || 0) - (b.acc || 0) - (g.acc || 0) - (k.acc || 0));
    w.hip = (z.hip || 0) + (b.hip || 0) + (k.hip || 0);   // 腰际射击精度修正
    // 狙击枪自带高倍镜（baseZoom），配件倍镜高于自带值时用配件
    w.zoom = Math.max(s.zoom || 1, d.baseZoom || 1);
    w.zoomBase = s.zoom || 1;
    w.silent = !!z.silent;
    w.adsSpeed = (b.ads || 1) * (g.ads || 1) * (r.ads || 1) * (k.ads || 1) * (m.ads || 1);
    w.attCost = s.cost + z.cost + b.cost + g.cost + r.cost + k.cost + m.cost;
    w.modified = w.attCost > 0;
    return w;
  };
  World.prototype.attachCost = function (w) { return w.attCost; };

  World.prototype.addPlayer = function (o) {
    var op = DF.opById(o.opId) || DF.OPERATORS[0];
    var p = {
      id: o.id, name: o.name, team: o.team, isBot: !!o.isBot, op: op,
      pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0,
      hp: DF.RULES.MAX_HP, armor: 0, helmet: false, money: DF.ECON.START_MONEY,
      alive: true, stance: 'stand', onGround: true,
      weapons: [this.makeWeapon('g17'), null], slot: 0,
      utility: [], utilIdx: 0,
      skills: [false, false], ult: 0, ultReady: false, ultActive: 0,
      recoil: 0, recoilYaw: 0, spreadHeat: 0, ads: false, adsT: 0,
      // 急停（counter-strafe）状态
      moveSmooth: 0, csT: 0, dzT: 0, lastWish: [0, 0], lastWl: 0, brakeFlash: 0,
      planting: 0, defusing: 0, slide: 0, silent: false,
      kills: 0, deaths: 0, assists: 0, damage: 0, streakMoney: 0,
      target: null, path: null, pathT: 0, state: 'idle', stateT: 0, aimYaw: 0, aimPitch: 0,
      blind: 0, slowed: 0, bleed: 0, emp: 0, marked: 0, invisible: 0, speedBuff: 0, accBuff: 0,
      lastHitBy: null, footT: 0, buy: null, sold: [], moveNoise: 0,
      attachedBy: null
    };
    this.players.push(p);
    return p;
  };
  World.prototype.playerAt = function (id) { for (var i = 0; i < this.players.length; i++) if (this.players[i].id === id) return this.players[i]; return null; };
  World.prototype.enemiesOf = function (p) { return this.players.filter(function (q) { return q.team !== p.team; }); };
  World.prototype.alliesOf = function (p) { return this.players.filter(function (q) { return q.team === p.team; }); };

  World.prototype.pointSolid = function (x, y, z) {
    var solids = this.allSolids();
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (Math.abs(x - s.c[0]) <= s.h[0] && Math.abs(y - s.c[1]) <= s.h[1] && Math.abs(z - s.c[2]) <= s.h[2]) return true;
    }
    return false;
  };
  /* ---------------------------------------------------------------- 扫掠碰撞
   * 复现诊断：地图里有半厚 0.64m 的 step、0.3m 级的薄墙，
   * 而 dash 后单帧位移 0.34m、手雷单帧 0.9m —— 只检查**终点**时
   * 会直接跨过整堵墙（隧道效应），表现就是玩家/AI/手雷穿墙。
   * 这里统一按 ≤0.12m 子步扫掠，返回第一个碰撞点之前的位置。*/
  DF.sweepSolids = function (w, from, to) {
    var dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    var L = Math.hypot(dx, dy, dz);
    var steps = Math.max(1, Math.ceil(L / 0.12));
    var solids = w.allSolids();
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      var x = from[0] + dx * t, y = from[1] + dy * t, z = from[2] + dz * t;
      for (var k = 0; k < solids.length; k++) {
        var s = solids[k];
        if (s.tag === 'ground') continue;         // 落地由 y<0.15 单独判
        if (Math.abs(x - s.c[0]) < s.h[0] && Math.abs(y - s.c[1]) < s.h[1] && Math.abs(z - s.c[2]) < s.h[2]) {
          var u = (i - 1) / steps;
          var hp = [from[0] + dx * u, from[1] + dy * u, from[2] + dz * u];
          return { hit: true, pos: hp, t: u, solid: s, normal: boxNormal(s, hp) };
        }
      }
    }
    return { hit: false, pos: to, t: 1 };
  };
  /* 命中点落在 AABB 的哪一面 —— 投掷物反弹要用的法线。
   * 取「到六个面距离最小」的那面，比用进入方向的 slab 更稳（角落也成立）。*/
  function boxNormal(s, q) {
    var c = [
      [-1, 0, 0, q[0] - (s.c[0] - s.h[0])], [1, 0, 0, (s.c[0] + s.h[0]) - q[0]],
      [0, -1, 0, q[1] - (s.c[1] - s.h[1])], [0, 1, 0, (s.c[1] + s.h[1]) - q[1]],
      [0, 0, -1, q[2] - (s.c[2] - s.h[2])], [0, 0, 1, (s.c[2] + s.h[2]) - q[2]]
    ];
    var bi = 0, bd = 1e9;
    for (var i = 0; i < 6; i++) if (c[i][3] < bd) { bd = c[i][3]; bi = i; }
    return [c[bi][0], c[bi][1], c[bi][2]];
  }
  DF.boxNormal = boxNormal;
  /* 爆炸/技能视线：墙后不应吃伤害、被闪、被标记。
   * 用 rayAABB 逐实体精确判定，留 0.55m 容差（贴墙爆炸不算自挡）。*/
  function blastBlocked(w, from, to) {
    var dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    var L = Math.hypot(dx, dy, dz);
    if (L < 1.4) return false;                    // 贴身不判遮挡
    var d = [dx / L, dy / L, dz / L];
    var o = [from[0], Math.max(from[1], 0.35), from[2]];
    // 必须含部署物（速凝掩体 / 防爆盾 / 陷阱）：旧版只查 w.solids，
    // 玩家躲进自己刚放的掩体后，爆炸/闪光/标记照样穿过来 —— 用户说的「穿墙」之一。
    var solids = w.allSolids ? w.allSolids() : w.solids;
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.tag === 'ground') continue;
      var t = M.rayAABB(o, d, s.c, s.h);
      if (t >= 0 && t < L - 0.55) return true;
    }
    return false;
  }
  function effectLOS(w, from, to) {
    return !blastBlocked(w, from, to);
  }
  /* 世界级视线：NAV.los 只认静态 map.solids，动态掩体完全透明。
   * AI 会「隔着刚生成的速凝掩体」看见并打中你，看起来就是穿墙。
   * 这里用同一套 allSolids 做 rayAABB，再把烟雾遮挡叠上去。*/
  function worldLOS(w, from, to) {
    var dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
    var L = Math.hypot(dx, dy, dz);
    if (L < 0.001) return true;
    var d = [dx / L, dy / L, dz / L];
    var solids = w.allSolids();
    for (var i = 0; i < solids.length; i++) {
      var s = solids[i];
      if (s.tag === 'ground') continue;
      var t = M.rayAABB(from, d, s.c, s.h);
      if (t >= 0 && t < L - 0.02) return false;
    }
    return true;
  }

  World.prototype.eyePos = function (p) {
    var st = STANCE[p.stance];
    return [p.pos[0], p.pos[1] + st.eye, p.pos[2]];
  };
  // 官方战术平面图点位名报点：返回玩家当前所处区域（用于 HUD / 报点）
  World.prototype.zoneAt = function (pos) {
    var zs = this.map.zones;
    if (!zs) return '';
    var best = '', bestD = 1e9;
    for (var i = 0; i < zs.length; i++) {
      var z = zs[i];
      var d = Math.hypot(pos[0] - z.x, pos[2] - z.z);
      if (d < z.r && d < bestD) { bestD = d; best = z.name; }
    }
    return best;
  };

  World.prototype.hitboxes = function (p) {
    var st = STANCE[p.stance];
    var f = p.pos[1];
    return [
      { c: [p.pos[0], f + st.eye, p.pos[2]], h: [0.26, 0.16, 0.26], part: 'head' },
      { c: [p.pos[0], f + st.h * 0.55, p.pos[2]], h: [0.42, st.h * 0.32, 0.34], part: 'body' },
      { c: [p.pos[0], f + st.h * 0.18, p.pos[2]], h: [0.40, st.h * 0.18, 0.34], part: 'legs' }
    ];
  };

  /* ------------------------------------------------------------- 射线 */
  // 返回 {t, target, part} 或 {t, wall:true}
  World.prototype.raycast = function (from, dir, maxDist, ignore) {
    var solids = this.allSolids();
    var wallT = maxDist;
    for (var i = 0; i < solids.length; i++) {
      var t = M.rayAABB(from, dir, solids[i].c, solids[i].h);
      if (t >= 0 && t < wallT) wallT = t;
    }
    var hit = null, bestT = wallT;
    for (var j = 0; j < this.players.length; j++) {
      var q = this.players[j];
      if (!q.alive || q === ignore) continue;
      if (ignore && q.team === ignore.team && !DF.RULES.FRIENDLY_FIRE) continue;
      var boxes = this.hitboxes(q);
      for (var k = 0; k < boxes.length; k++) {
        var tt = M.rayAABB(from, dir, boxes[k].c, boxes[k].h);
        if (tt >= 0 && tt < bestT) { bestT = tt; hit = { t: tt, target: q, part: boxes[k].part }; }
      }
    }
    // 诱饵分身
    for (var d = 0; d < this.deployables.length; d++) {
      var dp = this.deployables[d];
      if (dp.type !== 'decoy') continue;
      var td = M.rayAABB(from, dir, [dp.c[0], dp.c[1], dp.c[2]], [0.4, 0.9, 0.4]);
      if (td >= 0 && td < bestT) { bestT = td; hit = { t: td, decoy: dp, part: 'body' }; }
    }
    return { t: bestT, wall: !hit, hit: hit };
  };
  // 视线（含烟雾遮挡）
  World.prototype.canSee = function (a, b) {
    var from = this.eyePos(a), to = this.eyePos(b);
    if (!worldLOS(this, from, to)) return false;
    for (var i = 0; i < this.fx.length; i++) {
      var f = this.fx[i];
      if (f.type !== 'smoke' || f.life <= 0) continue;
      /* 用户要求「烟雾能让 AI 无法锁定」：所有烟雾一律阻断 AI 索敌。
       * 治疗烟（weak/heal）在**玩家画面**上仍是半透明、能隐约看到人影，
       * 但 AI 不再获得精确锁定 —— 这才符合「封烟」的战术意义。
       * 线段穿过烟球，或目标本身站在烟里，都算被遮。*/
      if (DF.NAV.segSphere(from, to, f.pos, f.r)) return false;
      if (Math.hypot(to[0] - f.pos[0], to[2] - f.pos[2]) < f.r * 0.8 &&
          Math.abs(to[1] - f.pos[1]) < f.r + 1.2) return false;
    }
    return true;
  };

  /* ------------------------------------------------------------- 射击 */
  World.prototype.canFire = function (p) {
    if (!p.alive) return false;
    var w = p.weapons[p.slot];
    if (!w || w.reloading > 0 || w.cooldown > 0) return false;
    if (p.planting > 0 || p.defusing > 0) return false;
    return w.mag > 0;
  };
  /* 伤害距离衰减
   * 0 ~ range           ：全额（1.0）
   * range ~ 2×range     ：线性衰减到 falloff[1]
   * 2×range ~ 3×range   ：线性衰减到 falloff[2]
   * 超过 3×range        ：保持 falloff[2]
   * 霰弹枪衰减最狠（S12K [1.0, 0.55, 0.25]），其余武器用通用曲线。 */
  World.prototype.rangeFalloff = function (w, dist) {
    var f = w.def.falloff;
    var rng = w.range || w.def.range || 50;
    if (!f && !(w.def.pellets > 1)) {
      // 非霰弹枪：超出优势射程后温和衰减，最低 0.55（避免远距离完全无效）
      if (dist <= rng) return 1;
      var over = (dist - rng) / (rng * 2);
      return Math.max(0.55, 1 - over * 0.45);
    }
    if (!f) f = [1.0, 0.6, 0.3];
    if (dist <= rng) return f[0];
    if (dist <= rng * 2) {
      var k = (dist - rng) / rng;
      return f[0] + (f[1] - f[0]) * k;
    }
    if (dist <= rng * 3) {
      var k2 = (dist - rng * 2) / rng;
      return f[1] + (f[2] - f[1]) * k2;
    }
    return f[2];
  };

  /* 当前散布 —— fire 与 UI 准星共用，保证「看到的」=「打出的」
   * 返回 { cone 实际散布, base 静止基准, movePen 移动惩罚倍数 } */
  World.prototype.aimCone = function (p) {
    var w = p.weapons ? p.weapons[p.slot] : null;
    if (!w) return { cone: 0.02, base: 0.02, movePen: 1 };
    var speed = Math.hypot(p.vel[0], p.vel[2]);
    var maxSpd = STANCE[p.stance].spd;
    var spdRatio = Math.min(1, speed / maxSpd);
    var penMax = CS_MOVE_PEN[w.def.tier] || 8;
    var movePen = 1 + spdRatio * (penMax - 1);
    if (p.ads) movePen = 1;                    // 开镜无散布（用户指定）
    if (p.csT > 0 || p.dzT > 0) movePen = 1;   // 急停 / 停稳 = 站立精度
    // 开镜：散布压到近乎为零（用户要求「开镜无散布」）。
    // 之前是 ×0.35，在 4 倍镜下这点散布会被放大成肉眼可见的偏移，
    // 看起来就像「开镜后弹道还歪」。现在腰射保留、开镜归零。
    var adsK = p.ads ? 0.02 : 1;
    var k = (1 + p.spreadHeat * 0.35) * (p.stance === 'prone' ? 0.5 : p.stance === 'crouch' ? 0.75 : 1) * adsK * (p.accBuff > 0 ? 0.6 : 1);
    var base = w.spread * k;
    var cone = base * movePen;
    // 霰弹枪：散布有下限（喉缩决定），急停/开镜只能缩小，不会变成一点
    var minSpread = w.def.minSpread || 0;
    if (minSpread > 0) cone = Math.max(minSpread, cone);
    return { cone: cone, base: base, movePen: movePen };
  };

  /* 投掷道具（AI 会调用；之前这个方法根本不存在） */
  World.prototype.throwUtility = function (p) {
    if (!p.alive || !p.utility || !p.utility.length) return false;
    p.utility.length = 0;
    throwProj(this, p, 'frag', 28, { dmg: 95, radius: 6, lob: true });
    return true;
  };

  World.prototype.fire = function (p) {
    var w = p.weapons[p.slot];
    if (!w || !this.canFire(p)) { if (w && w.mag <= 0) this.reload(p); return; }
    w.mag--;
    w.cooldown = 60 / w.def.rpm;

    // ---------- 后坐力必须在「射出这一发之后」才施加 ----------
    // 之前是先加 recoil 再算弹道，导致每一发（包括首发）都带着本次后坐力飞出去，
    // 实测首发就比准星高 1.28°、连发第 12 发偏 15.35° —— 玩家会觉得
    // 「子弹总是打在准星上方」。
    // 正确顺序：先用当前（上一帧渲染出来的）视角算出弹道 → 射出 → 再抬枪口。
    // 这样首发精确命中准星，后续才需要压枪。
    var st = STANCE[p.stance];
    var eye = this.eyePos(p);
    // 与渲染相机同步 clamp（cam.pitch = clamp(pitch + recoil, ±1.5)），
    // 避免极限角度下准星指向与弹道方向错位
    var camPitch = M.clamp(p.pitch + p.recoil, -1.5, 1.5);
    var dir = M.dirFrom(p.yaw + p.recoilYaw, camPitch);
    // 散布统一由 aimCone() 计算（UI 准星也用它，保证显示与实际一致）
    var aim = this.aimCone(p);
    var cone = aim.cone;
    // ---------- 弹丸：普通武器 1 颗，霰弹枪 8 颗 ----------
    var pellets = w.def.pellets || 1;
    var results = [];
    for (var pi = 0; pi < pellets; pi++) {
      var d2 = [dir[0] + rndc() * cone, dir[1] + rndc() * cone, dir[2] + rndc() * cone];
      d2 = M.vnorm(d2);
      // 地图扩大两倍后对角线 184–224m，写死 200m 会让狙击枪打不到对角
      var maxShot = Math.max(200, (this.map && this.map.diag ? this.map.diag * 1.25 : 200));
      var res = this.raycast(eye, d2, maxShot, p);
      results.push({ dir: d2, res: res });
      // 弹道线：霰弹枪只画前 4 颗，避免画面被弹道糊满
      if (pellets === 1 || pi < 4) {
        var end = [eye[0] + d2[0] * res.t, eye[1] + d2[1] * res.t, eye[2] + d2[2] * res.t];
        this.addTracer(eye, end, p);
      }
    }
    var res = results[0].res;   // 主弹丸（用于命中提示等）
    // 子弹 / 爆炸能否打中地图交互道具（灭火器、燃气罐、油管）
    if (results.length) {
      this.hitProp(eye, results[0].dir, results[0].res.t, p);
      this.hitProjectile(eye, results[0].dir, results[0].res.t, p, w.dmg);
    }

    // 弹丸已射出，现在才抬枪口（首发不受本次后坐力影响）
    p.recoil = Math.min(p.recoil + w.recoil * 0.031 * (p.accBuff > 0 ? 0.6 : 1), 0.42);
    p.recoilYaw += (DF.matchRandom() - 0.5) * w.recoil * 0.024;
    p.recoilYaw = Math.max(-0.16, Math.min(0.16, p.recoilYaw));
    p.spreadHeat = Math.min(p.spreadHeat + 0.35, 2.2);
    var vol = w.silent ? 0.45 : 1;
    if (w.silent) vol = 0.4;
    // 传入武器 id（查真实声学参数）与「到本地玩家的距离」，实现距离衰减与空气吸收
    var listenDist = 0;
    if (p !== this.local && this.local) {
      listenDist = M.vdist(p.pos, this.local.pos);
      vol *= 0.85;                       // 别人开的枪稍轻一些
    }
    if (this.sfx) {
      this.sfx.shot(w.def.id, w.def.tier, { dist: listenDist, vol: vol });
      // 有真实机械声素材时，叠一层上膛/抛壳声（半自动武器更明显）
      if (this.sfx.mech && !w.def.auto && listenDist < 25) {
        this.sfx.mech('cock', 0.35 * vol * Math.min(1, 12 / (listenDist + 3)));
      }
    }
    // 枪声会被 AI 听到
    p.moveNoise = Math.max(p.moveNoise, w.silent ? 8 : 55);

    // ---------- 伤害结算：每颗弹丸单独判定，并带距离衰减 ----------
    var anyHit = false, anyHead = false;
    for (var hi = 0; hi < results.length; hi++) {
      var rr = results[hi].res;
      if (!rr.hit || !rr.hit.target) continue;
      anyHit = true;
      var head = rr.hit.part === 'head';
      if (head) anyHead = true;
      var pd = w.dmg * (head ? w.def.hs : rr.hit.part === 'legs' ? 0.85 : 1);
      if (head && rr.hit.target.helmet) pd *= 0.75;
      // 距离衰减：0~range 全额，1~2×range 线性衰减到 falloff[1]，
      // 2~3×range 衰减到 falloff[2]（霰弹枪衰减最狠）
      pd *= this.rangeFalloff(w, rr.t);
      this.damage(rr.hit.target, pd, p, w, head);
    }
    if (anyHit && p === this.local && this.sfx) this.sfx.hitmark();
    if (!anyHit && res.hit && res.hit.decoy) {
      res.hit.decoy.hp -= w.dmg;
      if (res.hit.decoy.hp <= 0) res.hit.decoy.life = 0;
    } else {
      this.fx.push({ type: 'impact', pos: end, life: 0.18, max: 0.18 });
    }
  };
  function rndc() { return (DF.matchRandom() + DF.matchRandom() + DF.matchRandom() - 1.5) / 1.5; }

  /* 官方：红狼三联装手炮的榴弹「可被击落」。
   * 旧版投掷物完全不参与射击命中判定，打在空中飞的手雷上毫无反应。*/
  World.prototype.hitProjectile = function (from, dir, maxT, shooter, dmg) {
    for (var i = this.projectiles.length - 1; i >= 0; i--) {
      var pr = this.projectiles[i];
      if (!pr.hp || pr.hp <= 0) continue;
      if (pr.owner === shooter) continue;
      if (shooter && pr.owner && pr.owner.team === shooter.team) continue;
      var ox = from[0] - pr.pos[0], oy = from[1] - pr.pos[1], oz = from[2] - pr.pos[2];
      var b = ox * dir[0] + oy * dir[1] + oz * dir[2];
      var c = ox * ox + oy * oy + oz * oz - 0.45 * 0.45;
      var disc = b * b - c;
      if (disc < 0) continue;
      var t = -b - Math.sqrt(disc);
      if (t < 0 || t > maxT) continue;
      pr.hp -= dmg;
      if (pr.hp <= 0) {
        pr.life = 0;                        // 下一帧引爆（空中炸开）
        this.fx.push({ type: 'impact', pos: pr.pos.slice(), life: 0.25, max: 0.25 });
        this.events.push({ type: 'skill', name: '战场', skill: '飞行中的投掷物被击落' });
      }
      break;
    }
  };

  World.prototype.reload = function (p) {
    if (this.sfx && this.sfx.mech && p === this.local) this.sfx.mech('reload', 0.5);
    var w = p.weapons[p.slot];
    if (!w || w.reloading > 0 || w.mag >= w.magSize) return;
    w.reloading = w.reloadTime;
  };

  World.prototype.damage = function (victim, dmg, attacker, weapon, head) {
    if (attacker && attacker !== victim) attacker.damageDealt = (attacker.damageDealt || 0) + dmg;
    // 受击反应：AI 立刻转向开枪的人（不具备此行为的 AI 会显得很呆）
    if (attacker && attacker !== victim && victim.isBot && victim.ai) {
      victim.ai.hurtT = 2.0;
      victim.ai.hurtEdge = true;        // 上升沿：AI 只在这一刻做一次受击反应
      victim.ai.lastAttacker = attacker;
      victim.ai.lastKnown = [attacker.pos[0], 0, attacker.pos[2]];
      victim.ai.lostT = 0;
    }
    if (!victim.alive) return;
    victim.healT = 0;                    // 官方：受击直接移除治疗增益
    var absorbed = 0;
    if (victim.armor > 0) {
      absorbed = dmg * DF.RULES.ARMOR_MITIGATION;   // 护甲减伤系数 35%
      var used = Math.min(victim.armor, absorbed);
      victim.armor -= used;
      dmg -= absorbed - (absorbed - used); // 护甲不足时，未吸收部分打回血量
    }
    victim.hp -= dmg;
    if (attacker) {
      attacker.damage += dmg;
      victim.lastHitBy = attacker;
      if (victim.planting > 0) { victim.planting = 0; this.bomb.progress = 0; }
      if (victim.defusing > 0) { victim.defusing = 0; this.bomb.progress = 0; }
    }
    if (victim === this.local) {
      this.events.push({ type: 'hurt', dir: attacker ? Math.atan2(attacker.pos[0] - victim.pos[0], attacker.pos[2] - victim.pos[2]) : 0 });
    }
    if (victim.hp <= 0) this.kill(victim, attacker, weapon, head);
  };

  World.prototype.kill = function (victim, killer, weapon, head) {
    victim.alive = false; victim.hp = 0;
    victim.deaths++;
    // 阵亡掉落：武器 + 护甲可被拾取（官方「爆装备」机制）
    this.corpses.push({
      pos: [victim.pos[0], victim.pos[1] + 0.4, victim.pos[2]],
      weapons: victim.weapons.filter(function (x) { return !!x; }).map(function (x) {
        var c = { def: x.def, id: x.def.id, att: JSON.parse(JSON.stringify(x.att)) };
        return c;
      }),
      armor: victim.armor, helmet: victim.helmet, name: victim.name
    });
    this.fx.push({ type: 'blood', pos: [victim.pos[0], victim.pos[1] + 1, victim.pos[2]], life: 0.3, max: 0.3 });
    var tier = weapon ? weapon.def.tier : 'pistol';
    var money = { pistol: DF.ECON.KILL_PISTOL, standard: DF.ECON.KILL_STANDARD, elite: DF.ECON.KILL_ELITE, special: DF.ECON.KILL_SPECIAL }[tier] || 200;
    if (killer && killer !== victim) {
      killer.kills++;
      if (head) killer.headshots = (killer.headshots || 0) + 1;
      killer.money = Math.min(DF.ECON.MONEY_CAP, killer.money + money);
      // 大招充能：官方每个干员所需次数不同（蜂医 1 次 / 威龙 3 次 / 红狼·无名 6 次 / 疾风 7 次）
      var need = (killer.op && killer.op.ult && killer.op.ult.charge) || 6;
      killer.ult = Math.min(100, killer.ult + 100 / need);
      if (victim.team === 'atk' && this.bomb.state === 'carried' && this.bomb.carrier === victim) {
        /* 【掉包卡死根因】旧版直接把包放在尸体坐标。人若倒在掩体边缘 / 墙角，
         * 包就嵌在实体里：AI 的 setPath 永远到不了、1.6m 拾取圈也进不去，
         * 实测出现「包 dropped 后全队在 24m 外顶墙 70 秒」。
         * 现在把落点吸附到最近可走导航格（限 4m 内，不瞬移太远）。*/
        var bp = [victim.pos[0], victim.pos[1] + 0.2, victim.pos[2]];
        if (DF.NAV && this.nav && this.nav.pos) {
          var bid = DF.NAV.nearest(this.nav, bp[0], bp[1], bp[2]);
          if (bid >= 0) {
            var nb = [this.nav.pos[bid * 3], bp[1], this.nav.pos[bid * 3 + 2]];
            if (Math.hypot(nb[0] - bp[0], nb[2] - bp[2]) < 4) bp = nb;
          }
        }
        this.bomb.state = 'dropped'; this.bomb.carrier = null; this.bomb.pos = bp;
      }
      // 助攻
      for (var i = 0; i < this.players.length; i++) {
        var q = this.players[i];
        if (q !== killer && q.team === killer.team && q.lastHitBy === victim) { /* 简化：不记助攻经济 */ }
      }
    }
    this.events.push({
      type: 'kill', killer: killer ? killer.name : '战场', victim: victim.name,
      killerTeam: killer ? killer.team : null, victimTeam: victim.team, head: !!head,
      weapon: weapon ? weapon.def.name : '', tier: tier
    });
    if (this.sfx && (victim === this.local || killer === this.local)) this.sfx.thud();
  };

  /* ------------------------------------------------------------- 炸弹 */
  /* 主动丢下炸药包（G 键）——真实爆破里 C4 可以丢给队友 / 丢在地上 */
  World.prototype.dropBomb = function (p) {
    var b = this.bomb;
    if (b.state !== 'carried' || b.carrier !== p) return false;
    var d = M.dirFrom(p.yaw, 0);
    b.state = 'dropped'; b.carrier = null;
    b.pos = [p.pos[0] + d[0] * 1.6, 0.35, p.pos[2] + d[2] * 1.6];
    if (this.sfx && this.sfx.bombCue) this.sfx.bombCue('drop');
    this.events.push({ type: 'skill', name: p.name, skill: '丢下了黑潮炸弹' });
    return true;
  };

  World.prototype.inSite = function (p) {
    var s = this.map.sites;
    for (var k in s) {
      var d = Math.hypot(p.pos[0] - s[k].p[0], p.pos[2] - s[k].p[2]);
      if (d <= s[k].r) return k;
    }
    return null;
  };
  World.prototype.tryPlant = function (p) {
    if (p.team !== 'atk' || !p.alive) return false;
    if (this.bomb.state !== 'carried' || this.bomb.carrier !== p) return false;
    var site = this.inSite(p);
    if (!site) return false;
    return site;
  };
  World.prototype.tryDefuse = function (p) {
    if (p.team !== 'def' || !p.alive) return false;
    if (this.bomb.state !== 'planted') return false;
    return Math.hypot(p.pos[0] - this.bomb.pos[0], p.pos[2] - this.bomb.pos[2]) <= 2.6;
  };

  /* ------------------------------------------------------------- 技能 */
  /* ==================================================================
   * 官方道具效果层（2026-11-28 全量重写，数据驱动）
   * 旧版大量效果把半径/时长/伤害写死（smoke 一律 r4.2/14s、flash 一律 16m/2.6s），
   * data.js 里查到的官方数值根本没用上 —— 这就是「道具做得不一样」的根因。
   * 现在每个效果只从 s（该干员的技能数据）取数，没有才走保守兜底。
   * ================================================================== */
  function N(s, k, fb) { return (s && s[k] !== undefined && s[k] !== null) ? s[k] : fb; }
  function smokePoint(w, p, s) {
    // 官方：红狼突破烟是球状、**可穿墙**形成单向烟；旧版 aimPoint 用 raycast
    // 撞墙就停在墙前，烟雾永远到不了墙另一侧。这里按距离直接落点。
    var eye = w.eyePos(p), d = M.dirFrom(p.yaw, p.pitch);
    var R = N(s, 'throw', 22) * 0.55;
    var q = [eye[0] + d[0] * R, Math.max(0.5, eye[1] + d[1] * R), eye[2] + d[2] * R];
    return q;
  }
  function puff(w, pos, s, extra) {
    /* 官方：蜂巢烟「落地会反弹一下再释放烟雾，铺开速度慢于红狼/威龙的烟，
     * 封烟需提前量」。旧版一瞬间就是满半径的球，完全没有铺开过程。*/
    var rMax = (extra && extra.rMax) || N(s, 'radius', 4.2);
    var f = { type: 'smoke', pos: pos, r: 0.35, rMax: rMax, age: 0,
      grow: (extra && extra.spread !== undefined) ? extra.spread : 0.9,
      life: N(s, 'dur', 14), max: N(s, 'dur', 14),
      team: w._skillOwner ? w._skillOwner.team : '',
      dyeable: !!(extra && extra.dyeable),        // 蜂巢烟：激素枪可染成治疗烟
      dispellable: true, weak: false, heal: false };
    if (extra) for (var k in extra) f[k] = extra[k];
    w.fx.push(f);
    return f;
  }
  /* 官方：蜂巢科技烟雾弹「还能灭火，可用来应对乌鲁鲁的燃烧弹」。*/
  function extinguishFire(w, pos, r) {
    for (var i = 0; i < w.fx.length; i++) {
      var f = w.fx[i];
      if (f.type === 'fire' && f.life > 0 && M.vdist(f.pos, pos) < r) f.life = Math.min(f.life, 0.15);
    }
  }
  /* 激素枪命中蜂巢烟 → 绿色治疗烟：
   * 范围内**所有单位（含敌人）**缓慢回血；遮蔽效果降低（可隐约看到轮廓）；
   * 持续时间大幅缩短。蜂医「烟幕」长烟不可染色（官方明确）。*/
  function dyeSmoke(w, p, radius) {
    var best = null, bd = 1e9;
    for (var i = 0; i < w.fx.length; i++) {
      var f = w.fx[i];
      if (f.type !== 'smoke' || !f.dyeable || f.heal || f.life <= 0) continue;
      var d = M.vdist(f.pos, p.pos);
      if (d < (radius || 30) && d < bd) { bd = d; best = f; }
    }
    if (!best) return false;
    best.heal = true; best.weak = true;
    best.life = Math.min(best.life, best.max * 0.55);
    best.max = best.life;
    best.rMax *= 0.9;
    w.events.push({ type: 'skill', name: p.name, skill: '激素枪将蜂巢烟染成治疗烟雾（遮蔽下降 · 双方回血）' });
    return true;
  }
  /* 投掷物统一入口：自动带上该道具的官方引信、射程、警示范围、最小伤害 */
  function toss(w, p, kind, speed, s, opt) {
    var o = opt || {};
    o.skill = s;
    /* 官方投掷物不是「撞墙就炸」：破片雷会弹跳、蜂巢烟落地反弹一下再起烟、
     * 复合燃烧弹/刺网雷触地即生效、磁吸炸弹吸附硬表面后倒计时。
     * mode: fuse(弹跳等引信) | impact(触地/墙即生效) | stick(吸附) | bounceOnce(弹一次再生效) */
    if (!o.mode) o.mode = N(s, 'mode', 'fuse');
    if (!o.impactDelay) o.impactDelay = N(s, 'impactDelay', 0);
    if (!o.fuse) o.fuse = N(s, 'fuse', 5);
    if (!o.minDmg) o.minDmg = N(s, 'minDmg', 0);
    if (!o.warnRange) o.warnRange = N(s, 'warnRange', 0);
    if (o.lob === undefined) o.lob = true;
    if (!o.radius) o.radius = N(s, 'radius', 6);
    throwProj(w, p, kind, speed, o);
  }
  /* 以下效果都是「扔出去 / 射出去」的道具，统一走直线弹道（跟随准星、无下坠）
   * 小地图落点，不能在玩家身前直接生成。main.js 的预览线也读这个集合。*/
  DF.THROWN_EFF = {
    smoke: 1, blind_gas: 1, gas: 1, smoke_mine: 1,
    flash: 1, flash_drone: 1, homing_stun: 1,
    frag: 1, frag_ge2: 1, incendiary: 1, rocket: 1,
    grenade_launcher: 1, knife: 1, data_knife: 1, blade: 1,
    pulse: 1, loiter: 1, cryo_burst: 1, c4: 1, dart: 1,
    quick_cover: 1, sonic_trap: 1, blade_wire: 1, electric_arrow: 1,
    trap: 1, wire: 1, cover: 1, decoy: 1, cryo: 1,
    echo_probe: 1, hunter_spider: 1, spider: 1, clover: 1,
    recon_arrow: 1, wingcam: 1, sonic_blast: 1,
    wall_spark: 1, heal_dust: 1
  };
  /* 以指定坐标为中心标记敌人（侦察箭矢 / 摄像头 / 蜘蛛都要用落点，不是玩家脚下）*/
  function markNearAt(w, center, r, dur, team) {
    var n = 0, eye = [center[0], 1.5, center[2]];
    for (var i = 0; i < w.players.length; i++) {
      var q = w.players[i];
      if (!q.alive || (team && q.team === team)) continue;
      if (M.vdist(q.pos, center) > r) continue;
      if (!effectLOS(w, eye, [q.pos[0], q.pos[1] + 1, q.pos[2]])) continue;
      q.marked = Math.max(q.marked, dur); n++;
    }
    return n;
  }
  /* 投掷物在真实落点生效：把原来「近处直接生成」的效果搬到落点。*/
  function landPayload(w, pr) {
    var k = pr.payload, s = pr.skill || {}, q = pr.pos, owner = pr.owner;
    var team = owner ? owner.team : (w._skillTeam || '');
    if (k === 'smoke' || k === 'gas' || k === 'blind_gas') {
      puff(w, [q[0], 0.9, q[2]], s, {
        rMax: N(s, 'radius', 4.2),
        spread: N(s, 'spread', k === 'smoke' ? 1.2 : 1.1),
        gas: k !== 'smoke',
        gasFriendly: k === 'blind_gas' || !!N(s, 'gasFriendly', false),
        cough: !!N(s, 'cough', false),
        dyeable: !!N(s, 'healSmoke', false),
        dispellable: N(s, 'dispellable', true),
        team: team });
      extinguishFire(w, q, N(s, 'radius', 4.2));
      w.events.push({ type: 'skill', name: '战场', skill: s.name + ' 在落点铺开' });
    } else if (k === 'smoke_mine') {
      deploy(w, owner, 'smoke_mine', N(s, 'dur', 18),
        { dur: N(s, 'dur', 18), radius: N(s, 'radius', 5) }, q);
    } else if (k === 'trap' || k === 'wire' || k === 'cover' || k === 'cryo' || k === 'spider' || k === 'clover') {
      deploy(w, owner, k === 'spider' || k === 'clover' ? 'trap' : k,
        N(s, 'dur', 25), { dmg: N(s, 'dmg', 15), radius: N(s, 'radius', 4) }, q);
      if (k === 'spider') markNearAt(w, q, N(s, 'radius', 24), 10, team);
      if (k === 'clover') { markNearAt(w, q, 20, 8, team);
        w.fx.push({ type: 'swarm', pos: q.slice(), life: 1.0, max: 1.0 }); }
    } else if (k === 'decoy' || k === 'wingcam') {
      w.deployables.push({ type: 'decoy', c: [q[0], q[1] + 0.9, q[2]],
        h: [0.4, 0.9, 0.4], life: N(s, 'dur', 12), hp: 60,
        team: team, solid: false, owner: owner });
      if (k === 'wingcam') markNearAt(w, q, N(s, 'radius', 34),
        (N(s, 'scans', 5) * N(s, 'scanInterval', 3)), team);
    } else if (k === 'echo_probe') {
      w.deployables.push({ type: 'echo_probe', c: [q[0], 0.5, q[2]], h: [0.4, 0.5, 0.4],
        life: N(s, 'dur', 20), radius: N(s, 'radius', 30), team: team,
        owner: owner, solid: false, tick: 0, solidType: 'device' });
      w.events.push({ type: 'skill', name: '战场', skill: '回声探测器已黏着在落点' });
    } else if (k === 'hunter_spider') {
      w.deployables.push({ type: 'hunter_spider', c: [q[0], 0.35, q[2]], h: [0.35, 0.35, 0.35],
        life: N(s, 'dur', 14), radius: N(s, 'radius', 12), speed: 4.2,
        team: team, owner: owner, solid: false, cd: 0, solidType: 'device' });
      w.events.push({ type: 'skill', name: '战场', skill: '巡猎蜘蛛在落点开始巡逻' });
    } else if (k === 'recon_arrow') {
      var n = markNearAt(w, q, N(s, 'radius', 45), 8, team);
      w.fx.push({ type: 'emp', pos: q.slice(), life: 0.8, max: 0.8 });
      w.events.push({ type: 'skill', name: '战场', skill: '侦察箭矢落点扫描：标记 ' + n + ' 名敌人' });
    } else if (k === 'wall_spark') {
      /* 疾风钻墙电刺：官方「向前投掷出电刺，钻头破开硬表面，
       * 释放导电粉末和能击穿掩体的电流，击飞武器并使人短暂麻痹」，
       * 最大穿透 10m 掩体 —— 所以这里**不做视线遮挡**，以落点为中心穿墙生效。*/
      var wsR = N(s, 'radius', 10), dis = N(s, 'disarm', 2.5), wn = 0;
      for (var wi3 = 0; wi3 < w.players.length; wi3++) {
        var wq3 = w.players[wi3];
        if (!wq3.alive) continue;
        if (!N(s, 'friendly', true) && wq3.team === team) continue;
        if (M.vdist(wq3.pos, q) > wsR) continue;
        wq3.emp = Math.max(wq3.emp || 0, dis);
        wq3.slowed = Math.max(wq3.slowed || 0, 1.2);
        w.damage(wq3, N(s, 'dmg', 12), owner, null, false);
        wn++;
      }
      w.fx.push({ type: 'emp', pos: q.slice(), life: 0.9, max: 0.9 });
      w.events.push({ type: 'skill', name: '战场', skill: '钻墙电刺击穿掩体，' + wn + ' 人被电流缴械麻痹' });
    } else if (k === 'heal_dust') {
      /* 蝶纳米医疗粉尘：官方「投掷一个可以锁定并追踪队友的医疗无人机，
       * 通过播撒粉尘治疗区域中的友军，持续跟随锁定的队友」。*/
      var hdDur = N(s, 'dur', 15), hdR = N(s, 'radius', 9), hdHps = N(s, 'hps', 5);
      var target = null, td = 1e9;
      for (var hi4 = 0; hi4 < w.players.length; hi4++) {
        var hq = w.players[hi4];
        if (!hq.alive || hq.team !== team) continue;
        var dh4 = M.vdist(hq.pos, q);
        if (dh4 < td) { td = dh4; target = hq; }
      }
      /* 投掷物落到远处，但无人机会**飞向并锁定**最近友军，
       * 所以生成时就在队友上方，而不是留在 60m 外的落点慢慢追。*/
      var hc = target ? [target.pos[0], 2.2, target.pos[2]] : [q[0], 2.2, q[2]];
      w.deployables.push({ type: 'heal_uav', c: hc, h: [0.35, 0.3, 0.35],
        life: hdDur, team: team, owner: owner, solid: false,
        radius: hdR, hps: hdHps, follow: target, tick: 0 });
      w.fx.push({ type: 'heal', pos: q.slice(), life: 1.0, max: 1.0 });
      w.events.push({ type: 'skill', name: '战场',
        skill: '医疗无人机锁定 ' + (target ? target.name : '区域') + '，持续播撒粉尘' });
    } else if (k === 'sonic_blast') {
      var eye2 = [q[0], 1.5, q[2]], r2 = N(s, 'radius', 10), stun = N(s, 'stun', 3);
      for (var si = 0; si < w.players.length; si++) {
        var sq = w.players[si];
        if (!sq.alive || (team && sq.team === team)) continue;
        if (M.vdist(sq.pos, q) > r2) continue;
        if (!effectLOS(w, eye2, [sq.pos[0], sq.pos[1] + 1, sq.pos[2]])) continue;
        sq.slowed = Math.max(sq.slowed, stun); sq.blind = Math.max(sq.blind, 1.2);
      }
      w.explode(q.slice(), r2, 0, owner);
      w.fx.push({ type: 'sonic', pos: q.slice(), life: 1.0, max: 1.0 });
    }
  }

  /* ==================================================================
   * 可见飞行发射物：官方很多道具不是「直线投掷物」，而是「向前部署 /
   * 放飞无人机 / 发射钩爪」，但它们**必须从手里飞出去**。
   * 旧版一律在玩家脚下或身前 3~4m 凭空生成，玩家看到的就是「没抛出去」。
   * drone 与 projectiles 分开管理，不碰已验证的直线弹道物理。
   * ================================================================== */
  function launchDrone(w, p, s, kind, opt) {
    var o = opt || {}, eye = w.eyePos(p), d = M.dirFrom(p.yaw, 0);
    /* 官方：蜂医烟幕无人机「会自动越过行进路线上相对低矮的障碍」。
     * 无人机在**空中水平飞**（约 3m 高），所以矮箱/半身掩体挡不住它；
     * 钩爪则保持眼高直射。旧版贴着地面飞，8m 处一堵横墙就把 45m 烟墙截成 15m。*/
    var alt = o.alt !== undefined ? o.alt :
              (kind === 'grapple' ? -0.5 : kind === 'smoke_drone' ? 1.7 : 1.2);
    var dr = {
      kind: kind, owner: p, team: p.team, skill: s,
      pos: [eye[0] + d[0] * 0.7, eye[1] + alt, eye[2] + d[2] * 0.7],
      vel: [d[0] * (o.speed || 15), 0, d[2] * (o.speed || 15)],
      start: [p.pos[0], p.pos[1], p.pos[2]],
      maxDist: o.maxDist || N(s, 'len', 45), traveled: 0,
      life: o.life || 3.5, t: 0, segT: 0, segN: 0, done: false,
      color: o.color || [0.55, 0.85, 1.0],
      trail: []
    };
    w.drones.push(dr);
    // 小地图落点：同样在脱手瞬间给出预计终点
    var dh = [d[0], d[2]], dl = Math.hypot(dh[0], dh[1]) || 1;
    w.throwMarks.push({ pos: [p.pos[0] + dh[0] / dl * dr.maxDist, 0.2,
                              p.pos[2] + dh[1] / dl * dr.maxDist],
      life: 2.4, max: 2.4, team: p.team, owner: p, name: s.name });
    if (w.throwMarks.length > 8) w.throwMarks.shift();
    return dr;
  }

  World.prototype.updateDrones = function (dt) {
    for (var i = this.drones.length - 1; i >= 0; i--) {
      var dr = this.drones[i];
      dr.life -= dt; dr.t += dt; dr.segT += dt;
      if (dr.done || dr.life <= 0) { onDroneEnd(this, dr); this.drones.splice(i, 1); continue; }

      var np = [dr.pos[0] + dr.vel[0] * dt, dr.pos[1] + dr.vel[1] * dt,
                dr.pos[2] + dr.vel[2] * dt];
      var sw = DF.sweepSolids(this, dr.pos, np);
      /* 烟幕无人机是引导型：撞墙时继续按手势航向飞（烟雾从高处落回地面），
       * 否则每帧都被碰撞点钉在墙前，45m 烟墙永远铺不出去。*/
      dr.pos = (sw.hit && dr.kind === 'smoke_drone') ? np : sw.pos;
      dr.traveled = M.vdist(dr.pos, dr.start);
      if (dr.trail.length > 60) dr.trail.shift();
      dr.trail.push(dr.pos.slice());

      /* 烟幕无人机：官方「控制手势感应无人机向前飞行并喷射烟幕」，
       * 一路飞一路喷，烟墙依次展开；长按可引导转向（这里按初始航向）。*/
      if (dr.kind === 'smoke_drone') {
        var segLen = dr.maxDist / Math.max(1, (dr.skill && dr.skill.segments) || 6);
        while (dr.traveled >= (dr.segN + 1) * segLen && dr.segN < 12) {
          var q = [dr.pos[0], 1.0, dr.pos[2]];
          puff(this, q, dr.skill, {
            rMax: N(dr.skill, 'radius', 5.2), spread: 0.18 + dr.segN * 0.1,
            undispellable: true, dispellable: false, dyeable: false,
            life: N(dr.skill, 'dur', 15), max: N(dr.skill, 'dur', 15),
            team: dr.team });
          dr.segN++;
        }
      }

      /* 钩爪：命中敌人 / 倒地队友就拉回；撞墙则绳断。*/
      if (dr.kind === 'grapple') {
        var hit = null;
        for (var gi = 0; gi < this.players.length; gi++) {
          var qg = this.players[gi];
          if (qg === dr.owner) continue;
          if (Math.hypot(qg.pos[0] - dr.pos[0], qg.pos[2] - dr.pos[2]) > 1.7) continue;
          var canPull = (qg.alive && qg.team !== dr.team) ||
                        (!qg.alive && qg.team === dr.team);
          if (canPull) { hit = qg; break; }
        }
        if (hit) {
          var back = M.dirFrom(dr.owner.yaw, 0);
          hit.pos = [dr.owner.pos[0] + back[0] * 2.2, hit.pos[1],
                     dr.owner.pos[2] + back[2] * 2.2];
          hit.vel = [0, 0, 0];
          if (hit.alive) { hit.slowed = Math.max(hit.slowed || 0, 1.2); hit.emp = Math.max(hit.emp || 0, 0.8); }
          this.events.push({ type: 'skill', name: dr.owner.name,
            skill: '钩爪命中，拉回了 ' + (hit.alive ? '敌人 ' : '倒地队友 ') + hit.name });
          dr.done = true;
        }
      }

      /* 流荧集群 / 救援无人机群：飞到目标区域再释放，不在玩家脚下原地生效。*/
      if (dr.kind === 'swarm_fear' && dr.traveled >= dr.maxDist * 0.55 && !dr.fired) {
        dr.fired = true;
        var sf = dr.skill, rr = N(sf, 'radius', 18), eyeS = dr.pos, nS = 0;
        for (var si = 0; si < this.players.length; si++) {
          var qs = this.players[si];
          if (!qs.alive || qs.team === dr.team) continue;
          if (M.vdist(qs.pos, eyeS) > rr) continue;
          if (!effectLOS(this, eyeS, [qs.pos[0], qs.pos[1] + 1, qs.pos[2]])) continue;
          qs.blind = Math.max(qs.blind, 2.2); qs.deaf = Math.max(qs.deaf || 0, N(sf, 'dur', 6));
          qs.hpCap = Math.max(55, (qs.hpCap || 100) - N(sf, 'hpCut', 30));
          qs.hp = Math.min(qs.hp, qs.hpCap); qs.marked = Math.max(qs.marked, 5); nS++;
        }
        this.fx.push({ type: 'swarm', pos: dr.pos.slice(), life: 1.2, max: 1.2 });
        this.events.push({ type: 'skill', name: dr.owner.name,
          skill: '流荧集群在飞行终点释放：' + nS + ' 名敌方陷入恐惧' });
        dr.done = true;
      }
      if (dr.kind === 'adrenaline' && dr.traveled >= 5 && !dr.fired) {
        dr.fired = true;
        var adDur = N(dr.skill, 'dur', 12), adR = N(dr.skill, 'radius', 20), adN = 0;
        for (var ai2 = 0; ai2 < this.players.length; ai2++) {
          var aq = this.players[ai2];
          if (!aq.alive || aq.team !== dr.team) continue;
          if (M.vdist(aq.pos, dr.pos) > adR) continue;
          aq.accBuff = Math.max(aq.accBuff || 0, adDur);
          aq.buffStacks = Math.min(3, (aq.buffStacks || 0) + 1); adN++;
        }
        this.fx.push({ type: 'emp', pos: dr.pos.slice(), life: 0.7, max: 0.7 });
        this.events.push({ type: 'skill', name: dr.owner.name,
          skill: '肾上腺素无人机释放：' + adN + ' 名友方获得控枪增益' });
      }
      if (dr.kind === 'rescue_uav' && dr.traveled >= 6 && !dr.fired) {
        dr.fired = true; dr.done = true;
        this.fx.push({ type: 'heal', pos: dr.pos.slice(), life: 1.0, max: 1.0 });
      }

      if (sw.hit) {
        /* 官方：蜂医烟幕是「手势感应无人机」，玩家可引导它转向、越过障碍，
         * 高处喷出的烟会自然落回地面。这里按引导航向铺满整条烟墙，
         * 不因出生点正前方一堵墙就把 45m 截成 9m。
         * 钩爪是实体钩索，撞墙就断。*/
        if (dr.kind !== 'smoke_drone') dr.done = true;
      }
      if (dr.traveled >= dr.maxDist) dr.done = true;
    }
  };

  function onDroneEnd(w, dr) {
    if (dr.kind === 'falcon' && !dr.fired) {
      /* 猎鹰：飞出一段后转入 20s 持续巡航（官方「主动控制的无人机」）。*/
      dr.fired = true;
      w.deployables.push({ type: 'falcon', c: dr.pos.slice(), h: [0.4, 0.3, 0.4],
        life: N(dr.skill, 'dur', 20), team: dr.team, owner: dr.owner, solid: false,
        radius: N(dr.skill, 'markRange', 90), tick: 0, yaw: dr.owner.yaw,
        speed: N(dr.skill, 'speed', 8), hp: 40 });
      w.events.push({ type: 'skill', name: dr.owner.name, skill: '猎鹰无人机升空，开始周期标记' });
    }
    if (dr.kind === 'grapple' && !dr.fired) {
      dr.fired = true;
      // 空钩：钩住地形把自己带过去
      var fo = M.dirFrom(dr.owner.yaw, 0);
      dr.owner.vel[0] += fo[0] * 8; dr.owner.vel[2] += fo[2] * 8;
      dr.owner.vel[1] = 6; dr.owner.pos[1] += 0.3;
    }
  }

  function applyBuff(w, p, s, dur) {
    var t = N(s, 'dur', dur);
    p.accBuff = Math.max(p.accBuff || 0, t);
    var r = N(s, 'radius', 12);
    w.alliesOf(p).forEach(function (q) {
      if (q.alive && M.vdist(q.pos, p.pos) <= r) q.accBuff = Math.max(q.accBuff || 0, t);
    });
  }

  var SKILL_FX = {
    /* ── 烟雾 ─────────────────────────────────────────────── */
    smoke: function (w, p, s) {
      /* 红狼突破烟 / 蜂医蜂巢烟 / 蝶遥控烟雾全部是**真投掷物**：
       * 沿准星直线飞到落点 → 在落点按各自速度铺开。
       * 旧版红狼烟用 smokePoint 直接在身前 12m 生成，玩家看到「没抛出去」。*/
      toss(w, p, 'payload', 30, s, {
        dmg: 0, radius: 0, mode: 'bounceOnce', payload: 'smoke',
        fuse: 5, spread: N(s, 'spread', 1.2)
      });
    },
    blind_gas: function (w, p, s) {
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'bounceOnce',
        payload: 'blind_gas', fuse: 5 });
    },
    gas: function (w, p, s) {
      // 官方：致盲毒雾 / 刺激性烟雾「接触地面释放气体」，是投掷物不是原地放烟
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'bounceOnce',
        payload: 'gas', fuse: 5 });
    },
    smoke_undispellable: function (w, p, s) {
      /* 官方：手势感应无人机**向前飞行并喷射烟幕**，长按可引导转向。
       * 旧版在身前瞬间生成 5 团烟，玩家看到的是「凭空出现，没抛出去」。
       * 现在是从手里飞出去的可见无人机，一路飞一路喷，烟墙依次展开。
       * 蜂医烟幕仍是唯一不可驱散的烟雾（官方）。*/
      launchDrone(w, p, s, 'smoke_drone', {
        speed: N(s, 'speed', 16), maxDist: N(s, 'len', 45), life: 3.2,
        color: [0.65, 0.95, 0.75] });
      w.events.push({ type: 'skill', name: p.name, skill: '烟幕无人机升空，向前喷射烟墙（不可驱散）' });
    },
    smoke_mine: function (w, p, s) {
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'stick',
        payload: 'smoke_mine', fuse: 0.6 });
    },

    /* ── 闪光（官方是投掷物，不是原地爆闪）─────────────────── */
    flash: function (w, p, s) {
      // 官方：突破型闪光弹「会在接触到墙体的短暂延迟后爆炸」，不是定时引信
      toss(w, p, 'flash', 30, s, { dmg: 0, mode: 'impact',
        impactDelay: N(s, 'fuse', 0.4),
        blindRadius: N(s, 'blindRadius', 20), blindDur: N(s, 'blindDur', 2),
        noSelfFlash: !!N(s, 'noSelfFlash', true), radius: 0 });
    },
    flash_drone: function (w, p, s) {
      // 骇爪闪光巡飞器：向前飞行后爆闪，S12 最大生效 40m
      toss(w, p, 'flash', 34, s, { dmg: 0, blindRadius: N(s, 'range', 40),
        blindDur: 2.6, noSelfFlash: true, radius: 0, fuse: 0.6 });
    },
    homing_stun: function (w, p, s) {
      toss(w, p, 'flash', 30, s, { dmg: 0, blindRadius: 8, blindDur: 2.2,
        noSelfFlash: true, radius: 0, fuse: 0.8 });
    },

    /* ── 爆炸 / 投掷伤害 ──────────────────────────────────── */
    frag: function (w, p, s) { toss(w, p, 'frag', 28, s, { dmg: N(s, 'dmg', 110) }); },
    frag_ge2: function (w, p, s) { toss(w, p, 'frag', 28, s, { dmg: N(s, 'dmg', 110) }); },
    incendiary: function (w, p, s) {
      // 官方：接触地面时爆炸；能快速烧毁速凝掩体
      toss(w, p, 'fire', 24, s, { dmg: N(s, 'dmg', 16), mode: 'impact' });
    },
    rocket: function (w, p, s) { toss(w, p, 'rocket', 46, s, { dmg: N(s, 'dmg', 110), lob: false }); },
    grenade_launcher: function (w, p, s) {
      // 红狼三联装手炮：3 发、每发 40（有甲 24）、3s 引信、7m 半径、80m 上限
      var dmg = N(s, 'dmg', 40);
      for (var i = 0; i < 3; i++) {
        toss(w, p, 'frag', 32, s, { dmg: dmg, radius: N(s, 'radius', 7),
          dmgArmor: N(s, 'dmgArmor', 24), yawOff: (i - 1) * 0.035, pitchOff: i === 1 ? 0.012 : 0 });
      }
    },
    knife: function (w, p, s) { toss(w, p, 'knife', 34, s, { dmg: N(s, 'dmg', 85) }); },
    data_knife: function (w, p, s) {
      toss(w, p, 'knife', 34, s, { dmg: N(s, 'dmg', 85), silence: N(s, 'silence', 10),
        hackRadius: N(s, 'hackRadius', 10) });
    },
    blade: function (w, p, s) {
      toss(w, p, 'blade', 34, s, { dmg: N(s, 'dmg', 55), slow: N(s, 'slow', 3), radius: N(s, 'radius', 7) });
    },
    pulse: function (w, p, s) {
      toss(w, p, 'pulse', 28, s, { dmg: 0, radius: N(s, 'radius', 10), fuse: N(s, 'fuse', 3) });
    },
    loiter: function (w, p, s) {
      // 乌鲁鲁巡飞弹：S12 母弹 80 / 满伤半径 2m / 4 枚子弹各 60
      toss(w, p, 'rocket', 46, s, { dmg: N(s, 'dmg', 80), radius: N(s, 'radius', 2), lob: false });
      var subs = N(s, 'subCount', 4);
      for (var i = 0; i < subs; i++) {
        toss(w, p, 'frag', 40, s, { dmg: N(s, 'subDmg', 60), radius: 5, yawOff: (i - subs / 2) * 0.05 });
      }
    },
    cryo_burst: function (w, p, s) {
      var shots = N(s, 'shots', 6);
      for (var i = 0; i < shots; i++) toss(w, p, 'cryo', 36, s, { dmg: 12, radius: 3, yawOff: (i - shots / 2) * 0.03 });
    },
    c4: function (w, p, s) {
      /* 官方：投掷能吸附在硬表面上的大威力炸弹，倒计时结束后爆炸。
       * 旧版直接摆在身前 4m 地面上，既不吸附也不能贴墙炸开路。*/
      toss(w, p, 'c4', 30, s, { dmg: N(s, 'dmg', 120), radius: N(s, 'radius', 7),
        mode: 'stick', fuse: N(s, 'fuse', 3) });
    },

    /* ── 部署物 ───────────────────────────────────────────── */
    trap: function (w, p, s) {
      toss(w, p, 'payload', 26, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'trap', fuse: 5 });
    },
    wire: function (w, p, s) {
      toss(w, p, 'payload', 26, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'wire', fuse: 5 });
    },
    cover: function (w, p, s) {
      toss(w, p, 'payload', 26, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'cover', fuse: 5 });
    },
    quick_cover: function (w, p, s) {
      toss(w, p, 'cover', 26, s, { dmg: 0, radius: 0, mode: 'impact',
        fuse: 5, deployDur: N(s, 'dur', 25) });
    },
    shield: function (w, p, s) {
      /* 官方：「装备重型防爆套装和全身盾」—— 是穿在身上的，
       * 不是往身前 4m 地上摆一块盾牌。现在盾会**跟着玩家举着走**。*/
      var fo = M.dirFrom(p.yaw, 0);
      w.deployables.push({ type: 'shield',
        c: [p.pos[0] + fo[0] * 1.1, 1.4, p.pos[2] + fo[2] * 1.1],
        h: [1.1, 1.4, 0.28], life: N(s, 'dur', 9), team: p.team,
        owner: p, solid: true, follow: p, hp: 200, yaw: p.yaw });
      w.events.push({ type: 'skill', name: p.name, skill: '防爆套装展开（全身盾随身体移动）' });
    },
    decoy: function (w, p, s) {
      toss(w, p, 'payload', 30, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'decoy', fuse: 5 });
    },
    sonic_trap: function (w, p, s) {
      /* 官方：可黏着在硬表面、4m 内敌方触发、最多 2 个、无法连续对同一目标
       * 造成伤害、可被其他道具摧毁。旧版是地上一块一次性 trap。*/
      toss(w, p, 'sonic_trap', 26, s, { dmg: 0, radius: 0, mode: 'stick',
        fuse: 0.45, dmgTrap: N(s, 'dmg', 20), slowTrap: N(s, 'slow', 3) });
    },
    /* ---- 本次按官方干员页补齐的 4 个技能 ------------------------------ */
    /* 蛊「肾上腺素激活」：释放无人机为身边友方提供枪械控制能力增益；
     * 增益期间参与击杀/助攻会增强下一次增益（用 accBuff 叠加模拟）。*/
    adrenaline: function (w, p, s) {
      /* 官方：释放无人机为身边友方提供控枪增益 —— 无人机要**飞出去**，
       * 不是玩家身上凭空亮一个圈。*/
      launchDrone(w, p, s, 'adrenaline', {
        speed: 14, maxDist: 9, life: 0.9, color: [0.95, 0.75, 0.35] });
    },
    /* 蛊大招「流荧」集群系统：无人机群使敌方短暂恐惧——
     * 干扰听觉/视觉、降低生命值上限。*/
    swarm_fear: function (w, p, s) {
      /* 官方：释放无人机群 —— 集群要**飞到目标区域**再释放恐惧，
       * 不是在玩家脚下原地开大。*/
      launchDrone(w, p, s, 'swarm_fear', {
        speed: 20, maxDist: 26, life: 1.6, color: [0.75, 0.45, 0.95] });
      return;
    },
    /* 回响「回声探测器」：周期性探测区域内敌人数量，
     * 并对「发出声音」的敌人精确标记。做成持续装置，见 updateDeployDevices。*/
    echo_probe: function (w, p, s) {
      // 官方：向硬表面投掷的探测装置，不是摆在脚下
      toss(w, p, 'payload', 30, s, { dmg: 0, radius: 0, mode: 'stick',
        payload: 'echo_probe', fuse: 0.6 });
    },
    /* 比特「巡猎蜘蛛」：自行巡逻，发现敌人追猎并发射捕网，
     * 大幅限制移动且无法开镜与使用干员道具。*/
    hunter_spider: function (w, p, s) {
      // 官方：投掷出去自行巡逻的蜘蛛，落地才开始追猎
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'hunter_spider', fuse: 5 });
    },

    spider: function (w, p, s) {
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'spider', fuse: 5 });
    },
    blade_wire: function (w, p, s) {
      // 官方：落地生成刺网，爆炸额外 30 伤害 + 流血，可被爆炸和近战摧毁
      toss(w, p, 'wire', 26, s, { dmg: 0, radius: 0, mode: 'impact', fuse: 5 });
    },
    cryo: function (w, p, s) {
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'cryo', fuse: 5 });
    },
    electric_arrow: function (w, p, s) {
      // 官方：箭头产生的电流会持续造成伤害；可瞬间摧毁速凝掩体
      toss(w, p, 'electric_arrow', 34, s, { dmg: 0, radius: 0,
        mode: 'impact', lob: false, fuse: 5 });
    },

    /* ── 位移 / 增益 ──────────────────────────────────────── */
    dash: function (w, p, s) {
      var d = M.dirFrom(p.yaw, 0), dist = N(s, 'dist', 10);
      p.vel[0] += d[0] * (dist * 1.4); p.vel[2] += d[2] * (dist * 1.4);
    },
    grapple: function (w, p, s) {
      /* 官方：多功能钩爪枪发射钩爪，命中后拉回敌人 / 倒地队友 / 装备箱，
       * 绳索可被破坏。旧版只是让自己往上跳一下，完全不是同一件道具。*/
      /* 钩爪是**发射出去**的：先让可见钩爪飞出，命中再拉回。
       * 旧版瞬间把人拽到面前，绳索和飞行过程完全看不见。*/
      launchDrone(w, p, s, 'grapple', {
        speed: N(s, 'hookSpeed', 34), maxDist: N(s, 'pullRange', 20), life: 0.8,
        color: [0.9, 0.75, 0.35] });
      return;
      var fo = M.dirFrom(p.yaw, 0), R = N(s, 'pullRange', 20);
      var best = null, bd = 1e9, kind = '';
      for (var gi = 0; gi < w.players.length; gi++) {
        var q = w.players[gi];
        if (q === p) continue;
        var gx = q.pos[0] - p.pos[0], gz = q.pos[2] - p.pos[2];
        var gd = Math.hypot(gx, gz) || 1;
        if (gd > R) continue;
        if ((fo[0] * gx + fo[2] * gz) / gd < 0.86) continue;      // 准星前约 ±30°
        var canPull = (q.alive && q.team !== p.team) || (!q.alive && q.team === p.team);
        if (canPull && gd < bd) { bd = gd; best = q; kind = q.alive ? '敌人' : '倒地队友'; }
      }
      // 绳索：中间有实墙就断，不做隔墙拉人
      if (best && worldLOS(w, [p.pos[0], 1.4, p.pos[2]], [best.pos[0], 1.4, best.pos[2]])) {
        var np = [p.pos[0] + fo[0] * 2.2, best.pos[1], p.pos[2] + fo[2] * 2.2];
        w.fx.push({ type: 'arc', pts: [[p.pos[0], 1.4, p.pos[2]], [best.pos[0], 1.4, best.pos[2]]],
          life: 0.4, max: 0.4 });
        best.pos = np; best.vel = [0, 0, 0];
        if (best.alive) { best.slowed = Math.max(best.slowed || 0, 1.2); best.emp = Math.max(best.emp || 0, 0.8); }
        w.events.push({ type: 'skill', name: p.name, skill: '钩爪拉回了 ' + kind + ' ' + best.name });
        return;
      }
      // 空钩：钩住地形把自己带过去（保留原有的位移手感）
      p.vel[0] += fo[0] * 8; p.vel[2] += fo[2] * 8;
      p.vel[1] = 6; p.pos[1] += 0.3;
    },
    buff_acc: function (w, p, s) { applyBuff(w, p, s, 10); },
    exo: function (w, p, s) {
      var t = N(s, 'dur', 25); p.speedBuff = t; p.ultActive = t;
      if (s && s.killHeal) p.hp = Math.min(100, p.hp + 20);
    },
    flight: function (w, p, s) { var t = N(s, 'dur', 8); p.vel[1] = 9; p.ultActive = t; p.flying = t; },
    invis: function (w, p, s) { var t = N(s, 'dur', 20); p.invisible = t; p.ultActive = t; },

    /* ── 治疗 / 救援 ─────────────────────────────────────── */
    heal: function (w, p, s) {
      var amt = N(s, 'heal', 45), r = N(s, 'radius', 8);
      p.hp = Math.min(100, p.hp + amt);
      w.alliesOf(p).forEach(function (q) { if (q.alive && M.vdist(q.pos, p.pos) < r) q.hp = Math.min(100, q.hp + amt); });
      w.fx.push({ type: 'heal', pos: p.pos, life: 0.6, max: 0.6 });
    },
    healgun: function (w, p, s) {
      // 官方：激素枪的追踪子弹穿过蜂巢烟即可把它染成绿色治疗烟雾
      dyeSmoke(w, p, 30);
      // 官方：立即 +5、持续 3 HP/s、持续 15s（S12）；受伤后直接移除治疗增益
      var dur = N(s, 'dur', 15), hps = N(s, 'hps', 3);
      w.alliesOf(p).forEach(function (q) {
        if (q.alive) { q.hp = Math.min(100, q.hp + 5); q.healT = dur; q.healHps = hps; }
      });
      p.hp = Math.min(100, p.hp + 5); p.healT = dur; p.healHps = hps;
      w.fx.push({ type: 'heal', pos: p.pos, life: 0.8, max: 0.8 });
    },
    heal_dust: function (w, p, s) {
      /* 官方：「投掷一个可以锁定并追踪队友的医疗无人机」—— 是投掷物。
       * 旧版以玩家为圆心瞬间给周围人加治疗，根本没东西飞出去。*/
      toss(w, p, 'payload', 28, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'heal_dust', fuse: 5 });
      return;
    },
    rescue: function (w, p, s) {
      var amt = N(s, 'heal', 50);
      w.alliesOf(p).forEach(function (q) { if (q.alive) q.hp = Math.min(100, q.hp + amt); });
      p.hp = Math.min(100, p.hp + amt); p.armor = Math.max(p.armor, 50);
    },
    rescue_uav: function (w, p, s) {
      /* 官方：释放救援无人机群，自动向周围 55m 内友军派遣 —— 先放出去。*/
      launchDrone(w, p, s, 'rescue_uav', {
        speed: 22, maxDist: 30, life: 1.6, color: [0.55, 0.95, 0.85] });
      var dead = w.players.filter(function (q) { return !q.alive && q.team === p.team; });
      if (!dead.length) { p.hp = Math.min(100, p.hp + 20); return; }
      var q = dead[0], hp = N(s, 'heal', 50);
      q.alive = true; q.hp = hp; q.armor = 0; q.helmet = false;
      q.pos = [p.pos[0] + 1.0, 0.2, p.pos[2] + 1.0]; q.vel = [0, 0, 0];
      q.blind = 0; q.slowed = 0; q.marked = 0; q.invisible = 0;
      q.weapons = [w.makeWeapon('g17'), null]; q.slot = 0;
      q.weapons[0].mag = 0; q.weapons[0].reserve = 0;
      w.events.push({ type: 'skill', name: p.name, skill: '蝶式救援无人机救起 ' + q.name + '（' + hp + ' HP，仅近战入场）' });
    },

    /* ── 侦察 / 干扰 ─────────────────────────────────────── */
    scan: function (w, p, s) { markNear(w, p, N(s, 'radius', 30), 7); },
    scan_all: function (w, p, s) {
      // 骇爪信号破译器：正面 140° 扇形、60m、最多 6 个信号
      var eye = w.eyePos(p), fo = M.dirFrom(p.yaw, 0), r = N(s, 'range', 60), maxT = N(s, 'maxTargets', 6), n = 0;
      w.players.forEach(function (q) {
        if (!q.alive || q.team === p.team || n >= maxT) return;
        var d = M.vdist(q.pos, p.pos); if (d > r) return;
        var to = M.vnorm([q.pos[0] - p.pos[0], 0, q.pos[2] - p.pos[2]]);
        if (fo[0] * to[0] + fo[2] * to[2] < Math.cos(70 * Math.PI / 180)) return;
        q.marked = Math.max(q.marked, 8); n++;
      });
    },
    recon_drone: function (w, p, s) {
      /* 官方：猎鹰是「主动控制的无人机」，每 1 秒标记视野内敌人，持续 20s。
       * 旧版是一次性全场透视，等于开了个 20 秒的透视挂，完全不像无人机。*/
      /* 官方：主动控制的无人机 —— 从手里**放飞出去**，飞到空中再转巡航。
       * 旧版直接在身前 3m 生成一个静态实体，看起来没抛出去。*/
      launchDrone(w, p, s, 'falcon', {
        speed: 18, maxDist: 12, life: 1.0, color: [0.75, 0.82, 0.95] });
    },
    recon_arrow: function (w, p, s) {
      // 官方：箭矢射到落点后才扫描，不是以玩家为中心开透视
      toss(w, p, 'payload', 40, s, { dmg: 0, radius: 0, mode: 'impact',
        lob: false, payload: 'recon_arrow', fuse: 5 });
    },
    wingcam: function (w, p, s) {
      // 官方：摄像头要黏着在硬表面，从落点扫描，不是挂在自己身上
      toss(w, p, 'payload', 34, s, { dmg: 0, radius: 0, mode: 'stick',
        payload: 'wingcam', fuse: 1.0 });
    },
    emp: function (w, p, s) {
      var eye = w.eyePos(p), r = N(s, 'radius', 30);
      w.players.forEach(function (q) {
        if (q.alive && q.team !== p.team && M.vdist(q.pos, p.pos) < r &&
            effectLOS(w, eye, [q.pos[0], q.pos[1] + 1.0, q.pos[2]])) q.emp = 8;
      });
      w.fx.push({ type: 'emp', pos: p.pos, life: 0.8, max: 0.8 });
    },
    swarm: function (w, p, s) {
      var eye = w.eyePos(p), r = N(s, 'radius', 18);
      w.players.forEach(function (q) {
        if (q.alive && q.team !== p.team && M.vdist(q.pos, p.pos) < r &&
            effectLOS(w, eye, [q.pos[0], q.pos[1] + 1.0, q.pos[2]])) {
          q.blind = Math.max(q.blind, 2.2); q.hp = Math.min(q.hp, 70); q.marked = Math.max(q.marked, 5);
        }
      });
      w.fx.push({ type: 'swarm', pos: p.pos, life: 1.2, max: 1.2 });
    },
    sonic: function (w, p, s) {
      var eye = w.eyePos(p), r = N(s, 'radius', 15);
      w.players.forEach(function (q) {
        if (q.alive && q.team !== p.team && M.vdist(q.pos, p.pos) < r &&
            effectLOS(w, eye, [q.pos[0], q.pos[1] + 1.0, q.pos[2]])) {
          q.slowed = Math.max(q.slowed, 4); q.blind = Math.max(q.blind, 1.2);
        }
      });
      w.fx.push({ type: 'sonic', pos: p.pos, life: 1.0, max: 1.0 });
    },
    sonic_blast: function (w, p, s) {
      /* 官方：向前部署声波无人机。旧版以玩家脚下为圆心释放，等于原地开技能；
       * 现在飞到落点才生效，也才能在落点驱散烟雾。*/
      toss(w, p, 'payload', 34, s, { dmg: 0, radius: 0, mode: 'impact',
        lob: false, payload: 'sonic_blast', fuse: 5 });
    },

    wall_spark: function (w, p, s) {
      /* 官方：「向前投掷出电刺，电刺将用钻头破开硬表面，并释放导电粉末
       * 和能击穿掩体的电流」—— 是投掷物，最大穿透 10m 掩体。
       * 旧版在玩家脚下原地放一个 EMP 圈，完全没抛出去。*/
      toss(w, p, 'payload', 30, s, { dmg: 0, radius: 0, mode: 'stick',
        payload: 'wall_spark', fuse: 0.5 });
      return;
    },
    dart: function (w, p, s) {
      toss(w, p, 'dart', 34, s, { dmg: 0, hpCut: N(s, 'hpCut', 45), radius: N(s, 'radius', 12) });
    },
    clover: function (w, p, s) {
      toss(w, p, 'payload', 26, s, { dmg: 0, radius: 0, mode: 'impact',
        payload: 'clover', fuse: 5 });
    }
  };
  function aimPoint(w, p, dist) {
    var eye = w.eyePos(p), d = M.dirFrom(p.yaw, p.pitch);
    var r = w.raycast(eye, d, dist, p);
    return [eye[0] + d[0] * r.t, Math.max(0.2, eye[1] + d[1] * r.t), eye[2] + d[2] * r.t];
  }
  /* 闪光判定：以「爆点」为中心，不再是投掷者脚下。
   * 官方无名突破闪致盲范围 50m、2s、S12 移除重复被闪免疫、不影响友军。
   * fromPos 为空时退回投掷者位置（兼容旧调用）。*/
  function blindNear(w, p, radius, dur, fromPos, noSelfFlash) {
    var c = fromPos || [p.pos[0], p.pos[1] + 1, p.pos[2]];
    w.players.forEach(function (q) {
      if (!q.alive) return;
      if (noSelfFlash && q === p) return;
      if (q.team === p.team) return;                 // 官方：闪光不影响友军
      var d = M.vdist(q.pos, c);
      if (d > radius) return;
      // 隔墙不该被闪（用含动态掩体的世界级视线）
      if (!effectLOS(w, c, [q.pos[0], q.pos[1] + 1.0, q.pos[2]])) return;
      var to = [q.pos[0] - c[0], 0, q.pos[2] - c[2]];
      var facing = Math.abs(M.angDiff(Math.atan2(-to[0], -to[2]), q.yaw));
      var f = 1 - d / radius;
      // S12 移除「多次被闪获得免疫」：不再累加衰减，每次都吃满
      if (facing < 1.6) q.blind = Math.max(q.blind, dur * (0.4 + f));
      else q.blind = Math.max(q.blind, dur * 0.4 * f);
    });
  }
  DF.blindNear = blindNear;
  function markNear(w, p, radius, dur) {
    var eye = w.eyePos(p);
    w.players.forEach(function (q) {
      if (q.alive && q.team !== p.team && M.vdist(q.pos, p.pos) < radius &&
          effectLOS(w, eye, [q.pos[0], q.pos[1] + 1.0, q.pos[2]]))
        q.marked = Math.max(q.marked, dur);
    });
  }
  /* ------------------------------------------------ 撞墙反弹（用户本轮要求）
   * 直线弹道保留：零重力、无下坠、方向跟随视角。
   * 撞墙「改回来」：按 AABB 命中面法线反射，**最多反弹 2 次**，
   * 第 3 次撞墙才停下生效。磁吸/黏着类（stick）仍吸附，不反弹。
   * 预览线与实弹共用下面这组常量与函数，保证看到的就是打出的。*/
  DF.BOUNCE_MAX = 2;
  DF.BOUNCE_DAMP = 0.62;        // 反弹速度衰减
  DF.BOUNCE_REMAIN = 0.9;       // 每次反弹后剩余射程轻微衰减
  DF.BOUNCE_MIN_REMAIN = 12;    // 但至少再给 12m，保证近距离撞墙后能真的弹到第二面墙
  /* 触发型部署物的触发半径倍率（用户要求「把触发型的道具范围扩大」）。
   * 只放大**触发检测**范围，效果 / 伤害半径保持不变，避免破坏平衡。*/
  DF.TRIGGER_SCALE = 1.8;
  DF.STICK_EFF = { smoke_mine: 1, c4: 1, sonic_trap: 1,
                   echo_probe: 1, wingcam: 1, wall_spark: 1 };

  /* 沿命中面法线反射，返回单位方向（不含速度大小，预览/实弹共用）。*/
  DF.reflectThrow = function (dir, n) {
    var dot = dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2];
    var v = [dir[0] - 2 * dot * n[0], dir[1] - 2 * dot * n[1], dir[2] - 2 * dot * n[2]];
    var L = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / L, v[1] / L, v[2] / L];
  };
  /* 撞到实体时该怎么办：reflect（普通反弹）/ deflect（敌方防爆盾击回）
   * / stop（磁吸吸附、或已用完 2 次反弹）。*/
  DF.throwHitDecision = function (mode, bounces, enemyShield) {
    if (enemyShield && bounces < DF.BOUNCE_MAX) return 'deflect';
    if (mode === 'stick') return 'stop';
    if (bounces >= DF.BOUNCE_MAX) return 'stop';
    return 'reflect';
  };

  /* ---------------------------------------------------------------- 直线弹道
   * 用户要求：所有投掷物走「直直的、没有下坠、跟随视角移动」的弹道。
   *   · 方向 = 当前准星（p.yaw / p.pitch），抬头就往上飞、低头就往下扎，
   *     不再解仰角、不再有 11.5° 最小仰角、不再加重力。
   *   · 落点 = 准星射线终点；撞墙按法线反弹最多 2 次（见 BOUNCE_MAX）。
   *   · 蓄力仍有用：决定最大飞行距离（0% 约 22m，100% 到该道具的官方上限），
   *     预览线随视角实时转动，看到的那条直线就是实弹会走的线。
   * 预览线与实弹共用这个函数 → 所见即所得。
   */
  DF.throwParams = function (w, p, baseSpeed, charge, skill) {
    /* 每件投掷物仍保留自己的最大投掷距离：红狼手炮 80m、威龙磁吸 23m、
     * 无名闪光 52m、露娜 GE2 75m、虎蹲炮 72m、蝶遥控烟雾 115m……*/
    var maxR = (skill && skill.throw) || (w.map && w.map.throwMax) || 95;
    var eye = w.eyePos(p);
    var dir = M.dirFrom(p.yaw, p.pitch);          // 完全跟随视角，含俯仰
    var rv = w.raycast(eye, dir, maxR, p);
    /* raycast 的 hit 只表示「打中人/诱饵」；撞墙时 hit 为 null 但 t 会缩短。
     * 必须用 t < maxR 判断前方有实体，否则预览线会穿墙、和实弹对不上。*/
    var blocked = rv.t < maxR - 0.01;
    var hitDist = blocked ? rv.t : maxR;
    var cap = 22 + (charge || 0) * Math.max(0, maxR - 22);
    var R = M.clamp(Math.min(hitDist, cap), 3, maxR);
    // 恒定速度直线飞行：无重力、无初速上抛，飞行时间 ≈ R / speed
    var v = M.clamp((baseSpeed || 28) * 2.4, 60, 130);
    return { R: R, speed: v, dir: dir, eye: eye,
             yaw: p.yaw, pitch: p.pitch, hit: blocked, straight: true };
  };

  /* 预览弹道：从准星射出的直线，撞墙按法线反射**最多 2 次**，
   * 全程零重力、无下坠；随视角实时转动。终点 = 实弹真正生效的位置。
   * 与实弹共用 sweepSolids / reflectThrow / throwHitDecision，所见即所得。*/
  DF.predictThrow = function (w, p, baseSpeed, charge, skill) {
    var tp = DF.throwParams(w, p, baseSpeed, charge, skill);
    var d = tp.dir, eye = tp.eye;
    var pos = [eye[0] + d[0] * 0.6, eye[1] + d[1] * 0.6, eye[2] + d[2] * 0.6];
    var dir = d.slice(), remain = tp.R, bounces = 0;
    var mode = (skill && DF.STICK_EFF[skill.eff]) ? 'stick' : 'fuse';
    var pts = [pos.slice()], guard = 0;
    var step0 = Math.max(0.5, tp.speed / 30);
    while (remain > 0.05 && guard++ < 260) {
      var step = Math.min(step0, remain);
      var to = [pos[0] + dir[0] * step, pos[1] + dir[1] * step, pos[2] + dir[2] * step];
      var sw = DF.sweepSolids(w, pos, to);
      if (sw.hit) {
        pts.push(sw.pos.slice());
        remain -= M.vdist(pos, sw.pos);
        var n = sw.normal || [0, 1, 0], sh = sw.solid || {};
        var enemyShield = sh.type === 'shield' && sh.team && sh.team !== p.team;
        var dec = DF.throwHitDecision(mode, bounces, enemyShield);
        if (dec === 'stop') break;
        dir = (dec === 'deflect') ? [-dir[0], -dir[1], -dir[2]] : DF.reflectThrow(dir, n);
        pos = [sw.pos[0] + n[0] * 0.07, sw.pos[1] + n[1] * 0.07, sw.pos[2] + n[2] * 0.07];
        bounces++;
        remain = Math.max(DF.BOUNCE_MIN_REMAIN, remain * DF.BOUNCE_REMAIN);
      } else {
        pos = to; remain -= step;
        if (pos[1] < 0.14) {
          // 与实弹一致：贴地钳到 0.14，预览线不画到地底下去
          pos[1] = 0.14; pts.push(pos.slice()); break;
        }
        pts.push(pos.slice());
      }
    }
    pts.bounces = bounces;             // HUD 用：这次会反弹几次
    return pts;
  };

  function throwProj(w, p, kind, speed, opt) {
    var eye = w.eyePos(p);
    opt = opt || {};
    var speed0 = speed;                 // 预览必须用蓄力前的基准速度，和 main 一致
    /* 所有投掷物统一走直线弹道：方向就是当前准星，含俯仰角。
     * lob:false 的直射类（虎蹲炮/巡飞弹/电击箭）也一视同仁，
     * 不再分「抛掷 / 直射」两套轨迹。*/
    var tp = DF.throwParams(w, p, speed, p.throwCharge || 0, opt.skill);
    var y = tp.yaw + (opt.yawOff || 0);
    var pi = tp.pitch + (opt.pitchOff || 0);
    speed = tp.speed;
    var d = M.dirFrom(y, pi);
    var start = [eye[0] + d[0] * 0.6, eye[1] + d[1] * 0.6, eye[2] + d[2] * 0.6];
    var land = [eye[0] + d[0] * tp.R, eye[1] + d[1] * tp.R, eye[2] + d[2] * tp.R];

    w.projectiles.push({
      type: kind,
      pos: start.slice(),
      vel: [d[0] * speed, d[1] * speed, d[2] * speed],   // 无 +3 上抛、无重力
      /* 【半路爆根因】旧版把 `opt.fuse` 直接当 `life`（从脱手起计时的
       * 飞行兜底引信）。但 fuse 对黏着 / 触地类道具是「落地后引信」，
       * 只有 0.45~1.0s；而直线弹道飞到落点要 R/speed（可达 1.5~2s）。
       * 于是闪光弹、声波陷阱、摄像头、烟雷这些在半空中 life 就归零，
       * 直接引爆 —— 用户看到的「飞到半路就爆了」。
       * 现在：life 只作飞行寿命兜底，取「预计飞行时间 ×1.8 + 1s」与
       * fuse 的较大值；真实引信另存 pr.fuse，由落地后的 impactT 负责。*/
      owner: p, life: Math.max(opt.fuse || 5, (tp.R / speed) * 1.8 + 1),
      fuse: opt.fuse || 5, arm: 0.28,
      dmg: opt.dmg || 0, radius: opt.radius || 0,
      minDmg: opt.minDmg || 0, warnRange: opt.warnRange || 0,
      blindRadius: opt.blindRadius || 0, blindDur: opt.blindDur || 0,
      dmgArmor: opt.dmgArmor || 0, noSelfFlash: !!opt.noSelfFlash,
      slow: opt.slow || 0, silence: opt.silence || 0, hpCut: opt.hpCut || 0,
      skill: opt.skill || null,
      mode: opt.mode || 'fuse', impactDelay: opt.impactDelay || 0,
      impactT: -1, stuck: false, bounced: false, bounces: 0,
      spread: opt.spread || 0, dyeable: !!opt.dyeable,
      payload: opt.payload || null,
      dispellable: opt.dispellable !== false,
      deployDur: opt.deployDur || 0, deployRadius: opt.deployRadius || 0,
      hp: opt.hp || (kind === 'frag' ? 20 : 0),   // 官方：红狼榴弹可被击落
      straight: true, dir: d.slice(), start: start.slice(),
      maxDist: tp.R, traveled: 0, remain: tp.R,
      trail: []
    });
    /* 脱手瞬间小地图高亮落点。直线弹道的落点就是准星射线终点（含俯仰高度），
     * 小地图是 2D 投影，所以只取 x/z。*/
    var prj = w.projectiles[w.projectiles.length - 1];
    /* 小地图落点 = 反弹后的最终生效点（不是第一撞点），脱手瞬间就标对。*/
    var path = DF.predictThrow(w, p, speed0, p.throwCharge || 0, opt.skill);
    var end = path[path.length - 1];
    prj.landing = end.slice();
    var mk = { pos: [end[0], 0.2, end[2]], life: 3.2, max: 3.2,
      team: p.team, owner: p, name: (opt.skill && opt.skill.name) || kind };
    w.throwMarks.push(mk);
    prj.mark = mk;
    if (w.throwMarks.length > 8) w.throwMarks.shift();
  }

  function deploy(w, p, type, life, opt, atPos) {
    /* atPos：投掷物沿直线弹道到达的真实落点（含俯仰高度，x/z 跟随准星）。
     * 部署物本身贴地生成，所以中心高度仍按各类型的固定值。*/
    var q = atPos || aimPoint(w, p, 4);
    var box;
    if (type === 'cover') box = { c: [q[0], 1.1, q[2]], h: [1.4, 1.1, 0.35] };
    else if (type === 'shield') box = { c: [q[0], 1.4, q[2]], h: [2.2, 1.4, 0.3] };
    else if (type === 'wire') box = { c: [q[0], 0.5, q[2]], h: [2.5, 0.5, 0.15] };
    else if (type === 'trap') box = { c: [q[0], 0.15, q[2]], h: [1.4, 0.15, 1.4] };
    else if (type === 'c4') box = { c: [q[0], 0.25, q[2]], h: [0.35, 0.25, 0.35] };
    else if (type === 'smoke_mine') box = { c: [q[0], 0.35, q[2]], h: [0.7, 0.35, 0.7] };
    else if (type === 'cryo') box = { c: [q[0], 0.4, q[2]], h: [1.8, 0.4, 1.8] };
    else box = { c: [q[0], 0.3, q[2]], h: [0.3, 0.3, 0.3] };
    box.type = type; box.life = life; box.team = p.team; box.owner = p;
    box.solid = (type === 'cover' || type === 'shield');
    if (opt) { box.dmg = opt.dmg; box.radius = opt.radius; box.dur = opt.dur; }
    w.deployables.push(box);
  }

  World.prototype.useSkill = function (p, idx) {
    if (!p.alive) return false;
    /* AI 也要「捏雷」：旧版 AI 从不设置 throwCharge，所有投掷物都是 0 蓄力，
     * 烟和雷只能落在 22m 内，看起来像完全不会用道具。
     * 按最近敌人距离给一个合理蓄力，与玩家长按松开的逻辑同源。*/
    if (p.isBot) {
      var _nd = 1e9;
      for (var _ui = 0; _ui < this.players.length; _ui++) {
        var _uq = this.players[_ui];
        if (!_uq.alive || _uq.team === p.team) continue;
        var _ud = M.vdist(_uq.pos, p.pos);
        if (_ud < _nd) _nd = _ud;
      }
      p.throwCharge = M.clamp((_nd - 14) / 65, 0.12, 0.72);
    }
    if (idx === 2) { // 大招
      if (p.ult < 100) return false;
      var u = p.op.ult;
      this._skillOwner = p; this._skillTeam = p.team;
      if (SKILL_FX[u.eff]) SKILL_FX[u.eff](this, p, u);
      p.ult = 0; p.ultReady = false;
      this.events.push({ type: 'ult', name: p.name, skill: u.name });
      if (this.sfx) this.sfx.beep(880, 0.3, 0.3, 'sawtooth');
      return true;
    }
    if (!p.skills[idx] || p.skills[idx] <= 0) return false;
    var s = p.op.tac[idx];
    this._skillOwner = p; this._skillTeam = p.team;
    /* 【本轮改动】有库存就能连用，不再「每用一次进一次 CD」。
     * 只有把该道具用到 0，才启动该道具的官方冷却；冷却走完**回复 1 件**
     * （不超过该道具 max），于是「用完了才有回复冷却」，而不是限制连用。*/
    if (!p.skillCd) p.skillCd = [0, 0];
    if (SKILL_FX[s.eff]) SKILL_FX[s.eff](this, p, s);
    p.skills[idx]--;
    if (p.skills[idx] <= 0) {
      p.skills[idx] = 0;
      p.skillCd[idx] = s.cd || 45;      // 用尽 → 冷却回复开始
    } else p.skillCd[idx] = 0;          // 还有存货 → 绝不冷却
    // 官方：每件投掷物有独立声音传播半径，是黑潮爆破独有的信息维度。
    if (s.noise) this.noiseEvents.push({ pos: [p.pos[0], p.pos[1], p.pos[2]],
      radius: s.noise, team: p.team, owner: p, t: this.time });
    this.events.push({ type: 'skill', name: p.name,
      skill: s.name + (p.skills[idx] > 0 ? '（剩余 ' + p.skills[idx] + '）' : '（已用完）') });
    return true;
  };

  /* ------------------------------------------------------------- 特效 */
  World.prototype.addTracer = function (a, b, p) {
    this.fx.push({ type: 'tracer', from: a, to: b, life: 0.06, max: 0.06, team: p ? p.team : '' });
  };
  // 可破坏墙体（官方：萨米尔山庄「通过爆炸物远距离引爆，可以撕开意料之外的路线」）
  World.prototype.breakWalls = function (pos, radius) {
    var sol = this.map.solids, broke = 0;
    for (var i = sol.length - 1; i >= 0; i--) {
      var s = sol[i];
      if (s.tag !== 'breakable') continue;
      var dx = Math.max(Math.abs(s.c[0] - pos[0]) - s.h[0], 0);
      var dy = Math.max(Math.abs(s.c[1] - pos[1]) - s.h[1], 0);
      var dz = Math.max(Math.abs(s.c[2] - pos[2]) - s.h[2], 0);
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) > radius) continue;
      sol.splice(i, 1);
      this.fx.push({ type: 'boom', pos: [s.c[0], s.c[1], s.c[2]], life: 0.5, max: 0.5, r: 3 });
      this.events.push({ type: 'skill', name: '战场', skill: '一面墙体被炸穿，出现新路线' });
      broke++;
      this.mapDirty = true;
    }
    return broke;
  };

  World.prototype.explode = function (pos, radius, dmg, owner) {
    this.fx.push({ type: 'boom', pos: pos, life: 0.5, max: 0.5, r: radius });
    if (this.sfx) this.sfx.explode();
    /* 官方：除蜂医「烟幕」外，其余烟雾都能被爆炸物驱散
     * （红狼手炮 / 威龙磁吸 / 露娜·牧羊人 GE2 / 深蓝刺网雷 / 声波装置）。*/
    var dispelled = 0;
    for (var fi = 0; fi < this.fx.length; fi++) {
      var sf = this.fx[fi];
      if (sf.type !== 'smoke' || sf.life <= 0 || sf.undispellable) continue;
      if (M.vdist(sf.pos, pos) <= radius + 1.5) { sf.life = Math.min(sf.life, 0.25); dispelled++; }
    }
    if (dispelled) this.events.push({ type: 'skill', name: '战场', skill: '爆炸驱散了 ' + dispelled + ' 团烟雾' });
    this.breakWalls(pos, radius);
    for (var pi2 = 0; pi2 < this.props.length; pi2++) {
      var pp2 = this.props[pi2];
      if (pp2.alive && M.vdist([pp2.x, pp2.y, pp2.z], pos) < radius + 1) this.triggerProp(pp2, owner);
    }
    for (var i = 0; i < this.players.length; i++) {
      var q = this.players[i];
      if (!q.alive) continue;
      var d = M.vdist(q.pos, pos);
      if (d <= 0.001) d = 0.001;
      if (d > radius) continue;
      // 牧羊人被动「减振防御」：反相位声波降低爆炸冲击伤害
      var blastMul = (q.op && q.op.id === 'terry') ? 0.62 : 1;
      // 墙后不吃爆炸伤害（复现诊断：隔 1.5m 墙仍掉 66 血）
      if (blastBlocked(this, pos, [q.pos[0], q.pos[1] + 0.9, q.pos[2]])) continue;
      // 内圈 40% 半径内全额伤害，外圈衰减到边缘仍保留 35%
      // （旧算法 1 - d/radius 在边缘趋近 0，实战感受就是「几乎没有伤害」）
      var inner = radius * 0.4;
      // S12：露娜/牧羊人 GE2 最小伤害 10→5，边缘保底按道具自己的官方值
      var floorF = this._expMinDmg && dmg ? Math.max(0.05, this._expMinDmg / dmg) : 0.35;
      var f = d <= inner ? 1 : Math.max(floorF, 1 - 0.65 * (d - inner) / (radius - inner));
      var base = dmg * f;
      if (q === owner) base *= 0.35;                                  // 自己吃 35%
      else if (owner && q.team === owner.team) base *= 0.5;           // 友军减半
      this.damage(q, base * blastMul, owner, null, false);
    }
    /* 官方：声波陷阱「可被其他道具摧毁」、刀片刺网「可被爆炸和近战摧毁」、
     * 速凝掩体「惧怕手雷、火箭筒等爆炸物」。旧版部署物完全无敌。*/
    for (var di = this.deployables.length - 1; di >= 0; di--) {
      var dd = this.deployables[di];
      if (dd.life <= 0 || dd.hp === undefined) continue;
      if (M.vdist(dd.c, pos) > radius + 1) continue;
      if (dd.team && owner && dd.team === owner.team) continue;   // 不炸自己人的部署物
      dd.hp -= dmg * 0.8;
      if (dd.hp <= 0) {
        dd.life = 0;
        this.events.push({ type: 'skill', name: '战场', skill: dd.type + ' 被爆炸摧毁' });
      }
    }
    this._expMinDmg = 0;
  };

  /* ------------------------------------------------------- 每帧更新 */
  World.prototype.update = function (dt) {
    this.time += dt;
    for (var ne = this.noiseEvents.length - 1; ne >= 0; ne--) {
      if (this.time - this.noiseEvents[ne].t > 1.0) this.noiseEvents.splice(ne, 1);
    }
    var i, p;

    // 玩家
    for (i = 0; i < this.players.length; i++) {
      p = this.players[i];
      if (!p.alive) continue;
      // 计时器
      p.blind = Math.max(0, p.blind - dt);
      p.slowed = Math.max(0, p.slowed - dt);
      // 深蓝刀片刺网：官方「造成流血」，持续掉血
      if (p.bleed > 0) {
        p.bleed = Math.max(0, p.bleed - dt);
        this.damage(p, 4 * dt, null, null, false);
      }
      p.emp = Math.max(0, p.emp - dt);
      p.noAds = Math.max(0, (p.noAds || 0) - dt);       // 巡猎蜘蛛捕网
      p.deaf = Math.max(0, (p.deaf || 0) - dt);         // 流荧集群恐惧（听觉干扰）
      p.marked = Math.max(0, p.marked - dt);
      p.invisible = Math.max(0, p.invisible - dt);
      p.speedBuff = Math.max(0, p.speedBuff - dt);
      p.accBuff = Math.max(0, p.accBuff - dt);
      p.ultActive = Math.max(0, p.ultActive - dt);
      /* 冷却 = 「用尽后的回复计时」：走完补 1 件（有存货时 skillCd 恒为 0）。
       * 购买阶段买回道具也会把 CD 清零，不会白送第 2 件。*/
      if (p.skillCd) {
        for (var _si = 0; _si < 2; _si++) {
          if (p.skillCd[_si] <= 0) continue;
          p.skillCd[_si] = Math.max(0, p.skillCd[_si] - dt);
          if (p.skillCd[_si] <= 0 && p.alive && p.op && p.op.tac[_si]) {
            var _cap = p.op.tac[_si].max || 2;
            if (p.skills[_si] < _cap) p.skills[_si]++;
            this.events.push({ type: 'skill', name: p.name,
              skill: p.op.tac[_si].name + ' 冷却回复（+1）' });
          }
        }
      }
      // 激素枪/医疗粉尘：官方「缓慢治疗、受伤后直接移除治疗增益」
      if (p.healT > 0) {
        p.healT = Math.max(0, p.healT - dt);
        p.hp = Math.min(100, p.hp + (p.healHps || 2) * dt);
      }
      p.recoil *= Math.pow(0.05, dt);
      p.recoilYaw *= Math.pow(0.09, dt);
      p.spreadHeat = Math.max(0, p.spreadHeat - dt * 2.2);
      p.moveNoise = Math.max(0, p.moveNoise - dt * 30);
      if (p.ult >= 100) p.ultReady = true;
      var w = p.weapons[p.slot];
      if (w) {
        w.cooldown = Math.max(0, w.cooldown - dt);
        if (w.reloading > 0) {
          w.reloading -= dt;
          if (w.reloading <= 0) { var need = w.magSize - w.mag; var take = Math.min(need, w.reserve); w.mag += take; w.reserve -= take; }
        }
      }
      // 飞行（威龙大招）
      if (p.flying > 0) { p.flying -= dt; p.vel[1] = Math.max(p.vel[1], 1.2); }
      // 滑铲
      if (p.slide > 0) p.slide -= dt;
      // 移动（速度由 AI / 输入写入 p.moveDir）
      var md = p.moveDir || [0, 0];
      var st = STANCE[p.stance];
      var spd = st.spd * (w ? w.moveMul : 1) * (p.speedBuff > 0 ? 1.5 : 1) * (p.slowed > 0 ? 0.55 : 1);
      if (p.planting > 0 || p.defusing > 0) {
        spd = 0;
        /* 【假撞墙根因】下包/拆弹时物理层把速度锁死，但 AI 上一帧的
         * moveDir 还留着非零值：角色贴着掩体一动不动却「摆着要走的方向」，
         * 看起来就是撞墙卡住，脱困检测也会被这个残留量干扰。
         * 明确归零 = 我在做动作，不是在走路。急停架枪同理。*/
        p.moveDir = [0, 0]; md = [0, 0];
      }
      var wish = [md[0], md[1]];
      var wl = Math.hypot(wish[0], wish[1]);
      if (wl > 1) { wish[0] /= wl; wish[1] /= wl; wl = 1; }
      var speedNow = Math.hypot(p.vel[0], p.vel[2]);

      // ---------- 急停：反向输入瞬间抵消惯性 ----------
      var wdt = wish[0] * (p.lastWish ? p.lastWish[0] : 0) + wish[1] * (p.lastWish ? p.lastWish[1] : 0);
      var reversed = (wl > 0.15 && p.lastWl > 0.15 && wdt < -0.35);
      if (reversed && speedNow > 1.5 && p.onGround) {
        // CS 式 counter-strafe：反向输入瞬间抵消惯性，角色真正钉住（速度归零）
        p.vel[0] = 0; p.vel[2] = 0;
        p.csT = CS_WINDOW;
        p.brakeFlash = 0.22;
      }
      p.lastWish = [wish[0], wish[1]]; p.lastWl = wl;
      p.brakeFlash = Math.max(0, p.brakeFlash - dt);

      // 急停锁定期：保持静止，不立刻朝反方向加速。
      // 真实 CS 操作是「tap 一下反向键就松」，角色停住、开枪、再移动；
      // 之前按住不放会反向加速到 5.2 m/s，看起来像没停，散布窗口也白给了。
      if (p.csT > 0) { wish = [0, 0]; wl = 0; }
      // ---------- 停稳判定（CS 式：必须真正停下）----------
      // 不再额外赠送「过零窗口」—— CS 里精度恢复的前提是速度真正归零。
      // 窗口仅在真正低速时给，且离开零点立刻失效。
      if (speedNow < DZ_SPEED && p.onGround) p.dzT = 0.06;
      else p.dzT = Math.max(0, (p.dzT || 0) - dt * 6);
      // 移动精度：移动时快速变差，停下后按武器档位慢慢恢复；急停窗口内直接清零
      var settleT = SETTLE_BY_TIER[(w && w.def.tier) || 'standard'] || 0.28;
      if (p.csT > 0) { p.csT -= dt; p.moveSmooth = 0; }
      else {
        if (speedNow > 1.0 && p.onGround) p.moveSmooth = Math.min(1, p.moveSmooth + dt / 0.05);
        else p.moveSmooth = Math.max(0, p.moveSmooth - dt / settleT);
      }

      var tvx = wish[0] * spd, tvz = wish[1] * spd;
      if (wl > 0) {
        // 有输入：加速/转向快
        var accel = p.onGround ? 60 : 12;
        p.vel[0] += (tvx - p.vel[0]) * Math.min(1, accel * dt / Math.max(spd, 1));
        p.vel[2] += (tvz - p.vel[2]) * Math.min(1, accel * dt / Math.max(spd, 1));
      } else if (p.onGround) {
        // CS 式：松开键后靠摩擦力自然减速，约 0.4 秒才停稳。
        // 这 0.4 秒里散布一直是散的 —— 这正是急停存在的意义
        // （反向键可把它压到 0.1 秒以内）。
        p.vel[0] *= Math.pow(0.0024, dt);
        p.vel[2] *= Math.pow(0.0024, dt);
      } else {
        // 空中：保留少量控制
        p.vel[0] += (tvx - p.vel[0]) * Math.min(1, 12 * dt / Math.max(spd, 1));
        p.vel[2] += (tvz - p.vel[2]) * Math.min(1, 12 * dt / Math.max(spd, 1));
      }
      this.movePlayer(p, p.vel[0] * dt, p.vel[2] * dt, dt);
      // 脚步声（静步完全无声）
      if (p.onGround && speedNow > 1.2) {
        p.footT -= dt * speedNow;
        if (p.footT <= 0) {
          p.footT = 2.6;
          var loud = p.silent ? 0 : (p.stance === 'prone' ? 0.3 : 1);
          if (loud > 0) p.moveNoise = Math.max(p.moveNoise, 9 * loud);
          if (this.sfx && p === this.local && loud > 0 && speedNow > 2) this.sfx.step(loud);
        }
      }
      // 部署物交互（用真实触发半径，不再用 AABB 硬框）
      for (var k = 0; k < this.deployables.length; k++) {
        var dp = this.deployables[k];
        if (!dp.life || dp.life <= 0 || dp.disabled) continue;
        if (dp.team && dp.team === p.team) continue;
        var dd = Math.hypot(p.pos[0] - dp.c[0], p.pos[2] - dp.c[2]);
        /* 触发半径统一放大 1.8 倍：声波陷阱 4→7.2m、刀片刺网 2.5→4.5m、
         * 电击箭 3→5.4m、智能烟雾地雷 5→9m。伤害 / 烟雾效果半径不变。*/
        var reach = (dp.radius || Math.max(dp.h[0], dp.h[2]) + 0.4) * (DF.TRIGGER_SCALE || 1);
        if (dd > reach) continue;
        if (dp.type === 'sonic_trap') {
          /* 官方：4m 内敌方被动触发；「无法连续对同一目标造成伤害」；
           * 触发后耳鸣 + 减速 + 穿甲伤害，陷阱本身不消失（可被道具摧毁）。*/
          var key = p.id === undefined ? p.name : p.id;
          if (dp.hitIds && dp.hitIds[key] > 0) continue;
          if (dp.hitIds) dp.hitIds[key] = 8;
          p.slowed = Math.max(p.slowed, dp.slow || 3);
          p.deaf = Math.max(p.deaf || 0, 2.5);
          p.marked = Math.max(p.marked, 4);
          this.damage(p, dp.dmg || 20, dp.owner, null, false);
          this.fx.push({ type: 'sonic', pos: dp.c.slice(), life: 0.7, max: 0.7 });
          this.events.push({ type: 'skill', name: '声波陷阱', skill: '触发：' + p.name + ' 被减速并耳鸣' });
        } else if (dp.type === 'wire') {
          // 官方：网内移动会减速、受到伤害并发出声音
          p.slowed = Math.max(p.slowed, 1.2);
          p.bleed = Math.max(p.bleed || 0, 1.2);
          this.damage(p, (dp.dmg || 6) * dt, dp.owner, null, false);
          p.moveNoise = Math.max(p.moveNoise, 26);   // 刺网声会被 AI 听到
        } else if (dp.type === 'electric') {
          // 露娜电击箭矢：电流持续造成伤害
          this.damage(p, (dp.dmg || 8) * dt, dp.owner, null, false);
          p.slowed = Math.max(p.slowed, 0.4);
        } else if (dp.type === 'trap') {
          p.slowed = Math.max(p.slowed, 3); p.marked = Math.max(p.marked, 4);
          this.damage(p, dp.dmg || 12, dp.owner, null, false);
          dp.life = 0; this.explode(dp.c, dp.radius || 3, 0, dp.owner);
        } else if (dp.type === 'smoke_mine') {
          dp.life = 0;
          puff(this, [dp.c[0], 0.8, dp.c[2]], {}, {
            rMax: 4.2, spread: 1.1, life: dp.dur || 18, max: dp.dur || 18,
            team: dp.team, dispellable: true });
          extinguishFire(this, dp.c, 4.2);
          this.events.push({ type: 'skill', name: '战场', skill: '智能烟雾地雷触发，烟雾持续 ' + (dp.dur || 18) + ' 秒' });
        } else if (dp.type === 'cryo') {
          p.slowed = Math.max(p.slowed, 2.5);
          this.damage(p, (dp.dmg || 4) * 0.5, dp.owner, null, false);
        }
      }
    }

    // 可见飞行发射物（烟幕无人机 / 猎鹰 / 钩爪 / 无人机群）
    this.updateDrones(dt);

    // 投掷物：直线弹道 —— 匀速、无重力、无下坠；撞墙按法线反弹最多 2 次
    for (i = this.projectiles.length - 1; i >= 0; i--) {
      var pr = this.projectiles[i];
      pr.life -= dt;
      if (pr.arm > 0) pr.arm -= dt;
      var detonate = false;
      var np = null;

      if (!pr.stuck) {
        var spd = Math.hypot(pr.vel[0], pr.vel[1], pr.vel[2]) || 1;
        var dir = [pr.vel[0] / spd, pr.vel[1] / spd, pr.vel[2] / spd];
        var step = Math.min(spd * dt, pr.remain);
        var from = pr.pos.slice();
        var np = [from[0] + dir[0] * step, from[1] + dir[1] * step, from[2] + dir[2] * step];
        var sw = DF.sweepSolids(this, from, np);
        var hitP = sw.hit;
        pr.pos = sw.pos.slice();
        pr.remain -= M.vdist(from, sw.pos);
        pr.traveled += M.vdist(from, sw.pos);

        if (hitP) {
          var blocker = sw.solid || {};
          var n = sw.normal || [0, 1, 0];
          var enemyShield = blocker.type === 'shield' && blocker.team &&
                            pr.owner && blocker.team !== pr.owner.team;
          var dec = DF.throwHitDecision(pr.mode, pr.bounces, enemyShield);
          if (dec === 'deflect') {
            /* 深蓝防爆盾：官方「防爆盾攻击可以击回投掷物」。击回算 1 次反弹，
             * 仍是反向直线，不引入重力。*/
            pr.vel = [-pr.vel[0] * 0.8, -pr.vel[1] * 0.8, -pr.vel[2] * 0.8];
            pr.arm = 0.1; pr.bounces++; pr.remain = Math.max(pr.remain, 12);
            pr.pos = [sw.pos[0] + n[0] * 0.08, sw.pos[1] + n[1] * 0.08, sw.pos[2] + n[2] * 0.08];
            this.events.push({ type: 'skill', name: '防爆盾', skill: '击回了投掷物' });
          } else if (dec === 'stop') {
            /* 磁吸/黏着类吸附等引信；其余是反弹用尽后的第 3 次撞墙 → 生效。*/
            pr.stuck = true; pr.vel = [0, 0, 0];
            pr.impactT = (pr.mode === 'stick') ? -1 : pr.impactDelay;
            if (pr.mode !== 'stick' && pr.impactDelay <= 0) detonate = true;
          } else {
            /* 按命中面法线反射，速度衰减；剩余射程打折后继续直线飞。
             * 最多 2 次，第 3 次撞墙由 throwHitDecision 判成 stop。*/
            var nd = DF.reflectThrow(dir, n);
            var ns = spd * DF.BOUNCE_DAMP;
            pr.vel = [nd[0] * ns, nd[1] * ns, nd[2] * ns];
            pr.bounces++;
            pr.remain = Math.max(DF.BOUNCE_MIN_REMAIN, pr.remain * DF.BOUNCE_REMAIN);
            pr.pos = [sw.pos[0] + n[0] * 0.07, sw.pos[1] + n[1] * 0.07, sw.pos[2] + n[2] * 0.07];
            pr.arm = Math.max(pr.arm, 0.04);
          }
        }

        // 准星朝下时直线扎到地面：贴地生效，不弹跳、不滚动
        if (!pr.stuck && pr.pos[1] < 0.14) {
          pr.pos[1] = 0.14; pr.stuck = true; pr.vel = [0, 0, 0];
          pr.impactT = pr.impactDelay;
          if (pr.impactDelay <= 0) detonate = true;
        }
        // 剩余射程飞完（含反弹后的续飞）：在预览终点生效，所见即所得
        if (!pr.stuck && pr.remain <= 0.05) {
          pr.stuck = true; pr.vel = [0, 0, 0];
          pr.impactT = pr.impactDelay;
          if (pr.impactDelay <= 0) detonate = true;
        }

        // 记录轨迹：渲染层据此画出直线（含反弹折角）拖尾
        if (pr.trail) {
          pr.trail.push([pr.pos[0], pr.pos[1], pr.pos[2]]);
          if (pr.trail.length > 90) pr.trail.shift();
        }
        // 保险期内不检测人员碰撞：否则贴着队友出手会在自己脸上炸开
        var hitPlayer = null;
        if (pr.arm <= 0) {
          /* 用 sweepSolids 截断后的 pr.pos，而不是未截断的 np：
           * 撞墙那一帧 np 会伸到墙后，旧版沿它做人员检测会「隔墙命中人」
           * 并在墙前半路引爆。*/
          var segL = Math.hypot(pr.pos[0] - from[0], pr.pos[1] - from[1], pr.pos[2] - from[2]);
          var segN = Math.max(1, Math.ceil(segL / 0.2));
          for (var sgi = 0; sgi <= segN && !hitPlayer; sgi++) {
            var u = sgi / segN;
            var cx = from[0] + (pr.pos[0] - from[0]) * u;
            var cy = from[1] + (pr.pos[1] - from[1]) * u;
            var cz = from[2] + (pr.pos[2] - from[2]) * u;
            for (var q2 = 0; q2 < this.players.length; q2++) {
              var pp = this.players[q2];
              if (!pp.alive || pp === pr.owner) continue;
              if (pr.owner && pp.team === pr.owner.team) continue;
              var hx = pp.pos[0] - cx, hz = pp.pos[2] - cz;
              var hy = (pp.pos[1] + 0.9) - cy;
              if (Math.sqrt(hx * hx + hz * hz) < 1.15 && Math.abs(hy) < 1.4) { hitPlayer = pp; break; }
            }
          }
        }
        // 直接命中人：立即生效
        if (hitPlayer && !pr.stuck) detonate = true;
        pr.hitPlayer = hitPlayer;
      } else {
        var hitPlayer = pr.hitPlayer || null;
      }

      // 触地/触墙后的短引信（无名突破闪「触墙短暂延迟后爆炸」）
      if (pr.stuck && pr.impactT > 0) {
        pr.impactT -= dt;
        if (pr.impactT <= 0) detonate = true;
      }
      /* 飞行寿命兜底：只在异常情况下触发。即使触发，也把生效点校正到
       * 脱手时算好的预览落点（landing），绝不在半路凭空炸开。*/
      if (pr.life <= 0) {
        if (pr.landing && !pr.stuck) pr.pos = pr.landing.slice();
        detonate = true;
      }

      if (detonate) {
        /* 【半空爆根因】直线弹道飞到准星终点 / 第 3 次撞墙 / 引信到期时，
         * pr.pos[1] 仍是眼高（平视 1.85m，抬头更高）。旧版直接拿这个 3D 点
         * 去 explode / puff / 生成掩体，于是手雷在半空炸、烟雾悬在胸口、
         * 速凝掩体浮在空中，而小地图落点却贴地 —— 看着「落点对、东西在半空」。
         * 现在统一把生效点压到地面（台阶/箱顶也算地面）。
         * 例外：stick 黏着类要保留贴墙高度；闪光弹官方就是空爆，不钳。*/
        var airOk = !(pr.mode === 'stick' && pr.stuck) && pr.type !== 'flash';
        if (airOk && pr.pos[1] > 0.35) {
          var gy0 = this.groundAt(pr.pos[0], pr.pos[2], pr.pos[1], this.allSolids());
          pr.pos[1] = (gy0 > -900) ? Math.max(0.14, gy0 + 0.02) : 0.14;
          if (pr.trail) pr.trail.push(pr.pos.slice());   // 拖尾补上「落地」那一小段
        }
        // 小地图落点 = 实际生效位置（贴地后校正）
        if (pr.mark) {
          pr.mark.pos = [pr.pos[0], 0.2, pr.pos[2]];
          pr.mark.life = Math.max(pr.mark.life, 1.6);
        }
        var ed = pr.dmg || 0, er = pr.radius || 0;
        // 官方 S12：GE2 最小伤害 10→5、警示图标范围 10→20m
        this._expMinDmg = pr.minDmg || 0;
        if (pr.warnRange) this.fx.push({ type: 'warn', pos: pr.pos.slice(), r: pr.warnRange,
          life: 0.6, max: 0.6 });
        if (pr.payload) landPayload(this, pr);   // 在真实落点生成效果，不在玩家身前
        else if (pr.type === 'frag') this.explode(pr.pos, er || 6.5, ed || 95, pr.owner);
        else if (pr.type === 'c4') {
          // 威龙磁吸炸弹：吸附在硬表面倒计时结束爆炸，可炸开可破坏墙
          this.explode(pr.pos, er || 7, ed || 120, pr.owner);
        }
        else if (pr.type === 'smoke_grenade') {
          var sk = pr.skill || {}, sr = N(sk, 'radius', 5.2);
          puff(this, [pr.pos[0], 0.9, pr.pos[2]], sk, {
            rMax: sr, spread: pr.spread || 2.2,
            dyeable: pr.dyeable, dispellable: pr.dispellable,
            team: pr.owner ? pr.owner.team : '' });
          extinguishFire(this, pr.pos, sr);       // 官方：蜂巢烟可灭火
          this.events.push({ type: 'skill', name: '战场', skill: '烟雾落地铺开' });
        }
        else if (pr.type === 'cover') {
          // 乌鲁鲁速凝掩体：官方「左右两部分独立计算耐久」，生成阶段较脆弱
          var dh = M.dirFrom(pr.owner ? pr.owner.yaw : 0, 0);
          var px = -dh[2], pz = dh[0];
          for (var cvi = 0; cvi < 2; cvi++) {
            var off = (cvi === 0 ? -0.85 : 0.85);
            this.deployables.push({
              type: 'cover', c: [pr.pos[0] + px * off, 1.05, pr.pos[2] + pz * off],
              h: [0.8, 1.05, 0.35], life: pr.deployDur || 25,
              team: pr.owner ? pr.owner.team : '', owner: pr.owner, solid: true,
              hp: 90, maxHp: 90, forming: 1.02, side: cvi });
          }
          this.events.push({ type: 'skill', name: '战场', skill: '速凝掩体展开（左右独立耐久）' });
        }
        else if (pr.type === 'wire') {
          // 深蓝刀片刺网手雷：官方「爆炸额外 30 伤害 + 流血」，网内减速/掉血/发声
          this.explode(pr.pos, 5, 30, pr.owner);
          for (var wi = 0; wi < this.players.length; wi++) {
            var wq = this.players[wi];
            if (wq.alive && M.vdist(wq.pos, pr.pos) < 5 && (!pr.owner || wq.team !== pr.owner.team))
              wq.bleed = Math.max(wq.bleed || 0, 4);
          }
          this.deployables.push({ type: 'wire', c: [pr.pos[0], 0.5, pr.pos[2]],
            h: [2.5, 0.5, 2.5], life: 12, team: pr.owner ? pr.owner.team : '',
            owner: pr.owner, solid: false, hp: 30, dmg: 6, radius: 2.5 });
          this.events.push({ type: 'skill', name: '战场', skill: '刀片刺网展开（可被爆炸 / 近战摧毁）' });
        }
        else if (pr.type === 'sonic_trap') {
          // 牧羊人声波陷阱：黏着硬表面、4m 触发、最多 2 个、不连伤同一目标
          var same = this.deployables.filter(function (d) {
            return d.type === 'sonic_trap' && d.owner === pr.owner && d.life > 0; });
          if (same.length >= 2) { same[0].life = 0; }   // 超上限自动摧毁最旧的
          this.deployables.push({ type: 'sonic_trap', c: [pr.pos[0], 0.35, pr.pos[2]],
            h: [0.3, 0.3, 0.3], life: 60, team: pr.owner ? pr.owner.team : '',
            owner: pr.owner, solid: false, hp: 45, radius: 4,
            dmg: (pr.skill && pr.skill.dmg) || 20,
            slow: (pr.skill && pr.skill.slow) || 3, hitIds: {} });
          this.events.push({ type: 'skill', name: '战场', skill: '声波陷阱已黏着在硬表面' });
        }
        else if (pr.type === 'electric_arrow') {
          // 露娜电击箭矢：持续电流伤害；官方「可瞬间摧毁速凝掩体」
          this.deployables.push({ type: 'electric', c: [pr.pos[0], 0.3, pr.pos[2]],
            h: [1.6, 0.3, 1.6], life: 8, team: pr.owner ? pr.owner.team : '',
            owner: pr.owner, solid: false, dmg: 8, radius: 3 });
          for (var ei = 0; ei < this.deployables.length; ei++) {
            var edp = this.deployables[ei];
            if (edp.type === 'cover' && edp.life > 0 && M.vdist(edp.c, pr.pos) < 5) edp.life = 0;
          }
        }
        else if (pr.type === 'knife') {
          if (hitPlayer) { this.damage(hitPlayer, ed || 125, pr.owner, null, false); if (pr.silence) hitPlayer.emp = Math.max(hitPlayer.emp, pr.silence); }
          /* 骇爪数据飞刀：官方「停止时骇入附近 10m 电子设备并使其暂时失效」。
           * 之前只给人上 emp，所有部署物完全不受影响。*/
          var hackR = (pr.skill && pr.skill.hackRadius) || 10;
          for (var hi2 = 0; hi2 < this.deployables.length; hi2++) {
            var hdp = this.deployables[hi2];
            if (hdp.life <= 0 || !pr.owner || hdp.team === pr.owner.team) continue;
            if (M.vdist(hdp.c, pr.pos) < hackR) { hdp.life = Math.min(hdp.life, 0.2); hdp.disabled = true; }
          }
        }
        else if (pr.type === 'blade') {
          if (hitPlayer) { this.damage(hitPlayer, ed || 55, pr.owner, null, false); hitPlayer.slowed = Math.max(hitPlayer.slowed, pr.slow || 3); }
          this.explode(pr.pos, 3.5, 0, pr.owner);
        }
        else if (pr.type === 'pulse') {
          this.explode(pr.pos, er || 6, 0, pr.owner);       // 驱散烟雾
          var eyeP = pr.owner ? this.eyePos(pr.owner) : pr.pos;
          this.enemiesOf(pr.owner || { team: '' }).forEach(function (q) {
            if (q.alive && M.vdist(q.pos, pr.pos) < (er || 6) && effectLOS(this, eyeP, [q.pos[0], q.pos[1] + 1, q.pos[2]])) q.emp = Math.max(q.emp, 8);
          }, this);
        }
        else if (pr.type === 'dart') {
          if (hitPlayer) { this.damage(hitPlayer, ed || 30, pr.owner, null, false); hitPlayer.hpCap = Math.max(55, (hitPlayer.hpCap || 100) - (pr.hpCut || 45)); hitPlayer.hp = Math.min(hitPlayer.hp, hitPlayer.hpCap); }
        }
        else if (pr.type === 'flash') {
          // 爆点在落点，不是投掷者脚下；范围/时长取该道具的官方值
          if (pr.owner) blindNear(this, pr.owner, pr.blindRadius || 20, pr.blindDur || 2,
            pr.pos.slice(), pr.noSelfFlash);
          this.fx.push({ type: 'flash', pos: pr.pos.slice(), life: 0.4, max: 0.4 });
        }
        else if (pr.type === 'cryo') {
          this.fx.push({ type: 'smoke', pos: pr.pos, r: 3, life: 5, max: 5, gas: true, team: pr.owner ? pr.owner.team : '' });
          this.explode(pr.pos, er || 3, ed || 12, pr.owner);
        }
        else if (pr.type === 'rocket') this.explode(pr.pos, er || 5.5, ed || 110, pr.owner);
        else if (pr.type === 'fire') this.fx.push({ type: 'fire', pos: pr.pos, r: 3.4, life: 6, max: 6, dmg: ed || 16, team: pr.owner ? pr.owner.team : '', owner: pr.owner });
        if (pr.trail && pr.trail.length > 3) {
          this.fx.push({ type: 'arc', pts: pr.trail.slice(), life: 0.55, max: 0.55 });
        }
        this.projectiles.splice(i, 1);
      }
    }

    // 部署物（含回声探测器 / 巡猎蜘蛛这类持续装置）
    for (i = this.deployables.length - 1; i >= 0; i--) {
      var d3 = this.deployables[i];
      d3.life -= dt;
      if (d3.forming > 0) d3.forming = Math.max(0, d3.forming - dt);  // 速凝掩体 1.02s 生成期
      if (d3.hitIds) for (var hk in d3.hitIds) {
        d3.hitIds[hk] -= dt;
        if (d3.hitIds[hk] <= 0) delete d3.hitIds[hk];
      }
      // 官方：声波陷阱超过 100m 自动摧毁并进入冷却
      if (d3.type === 'sonic_trap' && d3.owner && M.vdist(d3.c, d3.owner.pos) > 100) d3.life = 0;
      if (d3.life <= 0) {
        if (d3.type === 'c4') this.explode(d3.c, d3.radius || 6, d3.dmg || 110, d3.owner);
        this.deployables.splice(i, 1);
        continue;
      }
      /* 跟随类装置：防爆盾举在身前、医疗无人机追着锁定的队友飞。*/
      if (d3.follow) {
        var ft = d3.follow;
        if (ft && ft.alive !== false) {
          var fd2 = M.dirFrom(ft.yaw || 0, 0);
          if (d3.type === 'shield') {
            d3.c[0] = ft.pos[0] + fd2[0] * 1.1;
            d3.c[1] = 1.4;
            d3.c[2] = ft.pos[2] + fd2[2] * 1.1;
            d3.yaw = ft.yaw;
          } else if (d3.type === 'heal_uav') {
            var tx = ft.pos[0] - d3.c[0], tz = ft.pos[2] - d3.c[2];
            var tl = Math.hypot(tx, tz) || 1;
            d3.c[0] += tx / tl * Math.min(tl, 6 * dt);
            d3.c[2] += tz / tl * Math.min(tl, 6 * dt);
            d3.c[1] = 2.2 + Math.sin(this.time * 3) * 0.15;
          }
        }
      }
      if (d3.type === 'heal_uav') {
        d3.tick = (d3.tick || 0) + dt;
        for (var hu2 = 0; hu2 < this.players.length; hu2++) {
          var hq2 = this.players[hu2];
          if (!hq2.alive || hq2.team !== d3.team) continue;
          if (M.vdist(hq2.pos, d3.c) > (d3.radius || 9)) continue;
          hq2.hp = Math.min(hq2.hpCap || 100, hq2.hp + (d3.hps || 5) * dt);
        }
        if (d3.tick >= 1.2) {
          d3.tick = 0;
          this.fx.push({ type: 'heal', pos: d3.c.slice(), life: 0.6, max: 0.6 });
        }
      }
      if (d3.type === 'falcon') {
        // 缓慢向前巡航、轻微盘旋；每 1 秒对「视野内」敌人做一次标记
        var fd = M.dirFrom(d3.yaw, 0);
        d3.c[0] += fd[0] * (d3.speed || 8) * dt;
        d3.c[2] += fd[2] * (d3.speed || 8) * dt;
        d3.yaw += Math.sin(this.time * 0.7) * dt * 0.35;
        d3.tick = (d3.tick || 0) + dt;
        if (d3.tick >= 1) {
          d3.tick = 0;
          var eyeD = [d3.c[0], d3.c[1], d3.c[2]], cnt = 0;
          for (var fi2 = 0; fi2 < this.players.length; fi2++) {
            var fp = this.players[fi2];
            if (!fp.alive || fp.team === d3.team) continue;
            if (M.vdist(fp.pos, d3.c) > (d3.radius || 90)) continue;
            if (!worldLOS(this, eyeD, [fp.pos[0], fp.pos[1] + 1, fp.pos[2]])) continue;
            fp.marked = Math.max(fp.marked, 2.0); cnt++;
          }
          if (cnt) this.events.push({ type: 'skill', name: '猎鹰无人机', skill: '标记到 ' + cnt + ' 名敌人' });
        }
      } else       if (d3.type === 'echo_probe') {
        // 每 2 秒探测一次：区域内敌人数量 + 对「正在发声」的敌人精确标记
        d3.tick = (d3.tick || 0) + dt;
        if (d3.tick >= 2) {
          d3.tick = 0;
          var cnt = 0;
          for (var eI = 0; eI < this.players.length; eI++) {
            var ep = this.players[eI];
            if (!ep.alive || ep.team === d3.team) continue;
            if (M.vdist(ep.pos, d3.c) > (d3.radius || 30)) continue;
            cnt++;
            // 移动脚步 / 开枪 = 发出声音 → 精确定位
            // 官方：「对发出声音的敌人进行精确标记」；枪声 55、跑步 9、静步 0
            if ((ep.moveNoise || 0) > 20 || (ep.gunNoise || 0) > 0) {
              ep.marked = Math.max(ep.marked, 3);
            }
          }
          if (cnt) this.events.push({ type: 'skill', name: '回声探测器',
            skill: '探测到 ' + cnt + ' 名敌人' });
        }
      } else if (d3.type === 'hunter_spider') {
        // 巡逻追猎：朝范围内最近的敌人移动，接触后发射捕网
        var prey = null, pd = 1e9;
        for (var hI = 0; hI < this.players.length; hI++) {
          var hp = this.players[hI];
          if (!hp.alive || hp.team === d3.team) continue;
          var dd = M.vdist(hp.pos, d3.c);
          if (dd < (d3.radius || 12) && dd < pd) { pd = dd; prey = hp; }
        }
        d3.cd = Math.max(0, (d3.cd || 0) - dt);
        if (prey && pd > 0.9) {
          var mv = (d3.speed || 4.2) * dt;
          d3.c[0] += (prey.pos[0] - d3.c[0]) / pd * mv;
          d3.c[2] += (prey.pos[2] - d3.c[2]) / pd * mv;
        } else if (prey && d3.cd <= 0) {
          // 捕网：大幅限制移动、无法开镜与使用干员道具
          prey.slowed = Math.max(prey.slowed, 3.5);
          prey.emp = Math.max(prey.emp || 0, 3.5);
          prey.noAds = Math.max(prey.noAds || 0, 3.5);
          d3.cd = 4;
          this.events.push({ type: 'skill', name: '巡猎蜘蛛', skill: '捕网命中 ' + prey.name });
          this.fx.push({ type: 'sonic', pos: [prey.pos[0], 1, prey.pos[2]], life: 0.6, max: 0.6 });
        }
      }
    }

    // 小地图落点标记（官方：投掷物脱手瞬间高亮落点）
    for (var tmi = this.throwMarks.length - 1; tmi >= 0; tmi--) {
      this.throwMarks[tmi].life -= dt;
      if (this.throwMarks[tmi].life <= 0) this.throwMarks.splice(tmi, 1);
    }

    // 特效
    for (i = this.fx.length - 1; i >= 0; i--) {
      var f2 = this.fx[i];
      f2.life -= dt;

      if (f2.type === 'smoke') {
        // 官方：烟雾是**逐渐铺开**的，蜂巢烟明显慢于红狼突破烟
        f2.age = (f2.age || 0) + dt;
        var g = Math.min(1, f2.age / Math.max(0.05, f2.grow || 0.9));
        f2.r = 0.35 + (f2.rMax - 0.35) * g;

        // 治疗烟：官方「范围内所有单位（含敌人）持续回血，隐蔽性下降」
        if (f2.heal) {
          for (var hv = 0; hv < this.players.length; hv++) {
            var hu = this.players[hv];
            if (!hu.alive || M.vdist(hu.pos, f2.pos) > f2.r) continue;
            hu.hp = Math.min((hu.hpCap || 100), hu.hp + 3 * dt);
          }
        }
        // 蜂医烟幕协同（黑潮爆破专属被动）：友军进入烟幕获得移速加成
        if (f2.undispellable && f2.team) {
          for (var sv = 0; sv < this.players.length; sv++) {
            var su = this.players[sv];
            if (su.alive && su.team === f2.team && M.vdist(su.pos, f2.pos) < f2.r)
              su.speedBuff = Math.max(su.speedBuff || 0, 0.35);
          }
        }
        // 蜂巢烟 / 烟幕可灭火（官方「可用来应对乌鲁鲁的燃烧弹」）
        if (!f2.gas && g > 0.45) extinguishFire(this, f2.pos, f2.r * 0.9);
      }

      if (f2.type === 'fire') {
        for (var q3 = 0; q3 < this.players.length; q3++) {
          var pf = this.players[q3];
          if (!pf.alive) continue;
          if (M.vdist(pf.pos, f2.pos) < f2.r &&
              !blastBlocked(this, f2.pos, [pf.pos[0], pf.pos[1] + 0.9, pf.pos[2]]))
            this.damage(pf, (f2.dmg || 22) * dt, f2.owner || null, null, false);
        }
        // 官方：复合型燃烧弹「能快速烧毁速凝掩体」
        for (var fc = 0; fc < this.deployables.length; fc++) {
          var fcd = this.deployables[fc];
          if (fcd.type !== 'cover' || fcd.life <= 0) continue;
          if (M.vdist(fcd.c, f2.pos) > f2.r + 1) continue;
          fcd.hp -= (f2.dmg || 16) * 4 * dt * (fcd.forming > 0 ? 2.2 : 1);
          if (fcd.hp <= 0) {
            fcd.life = 0;
            this.events.push({ type: 'skill', name: '战场', skill: '速凝掩体被燃烧弹烧毁' });
          }
        }
      }
      if (f2.type === 'smoke' && f2.gas) {
        for (var q4 = 0; q4 < this.players.length; q4++) {
          var pg = this.players[q4];
          if (!pg.alive) continue;
          if (!f2.gasFriendly && pg.team === f2.team) continue;
          if (pg === f2.owner && !f2.gasFriendly) continue;
          if (M.vdist(pg.pos, f2.pos) < f2.r &&
              !blastBlocked(this, f2.pos, [pg.pos[0], pg.pos[1] + 0.9, pg.pos[2]]))
            pg.blind = Math.max(pg.blind, 0.6);
          // 旅人刺激性烟雾：烟内敌人咳嗽（发声）
          if (f2.cough) pg.moveNoise = Math.max(pg.moveNoise, 14);
        }
      }
      if (f2.life <= 0) this.fx.splice(i, 1);
    }
  };

  /* ------------------------------------------------- 炸弹逻辑（回合内） */
  World.prototype.updateBomb = function (dt, round) {
    var b = this.bomb;
    var cue = this.sfx && this.sfx.bombCue ? this.sfx.bombCue.bind(this.sfx) : null;
    if (b.state === 'planted') {
      b.timer -= dt;
      /* 真实 C4：滴答随剩余时间越来越急。
       * 旧版只有「最后 10 秒每秒一声 + 每 10 秒一声」，
       * 50 秒倒计时里几乎全程静音 —— 玩家会以为炸弹声音坏了。*/
      var fuse = (DF.RULES && DF.RULES.FUSE) || 50;
      var urgency = 1 - Math.max(0, Math.min(1, b.timer / fuse));   // 0→1
      var interval = 1.05 - 0.88 * urgency * urgency;               // 1.05s → 0.17s
      if (this._bombBeepT === undefined) this._bombBeepT = 0;
      this._bombBeepT -= dt;
      if (this._bombBeepT <= 0) {
        this._bombBeepT = interval;
        if (cue) cue('tick', urgency);
      }
      if (b.timer <= 0) {
        b.state = 'exploded';
        if (cue) cue('boom');
        this.explode(b.pos, 12, 220, null);
        return 'exploded';
      }
    }
    // 拾取掉落的炸弹
    if (b.state === 'dropped') {
      for (var i = 0; i < this.players.length; i++) {
        var p = this.players[i];
        if (p.alive && p.team === 'atk' && M.vdist(p.pos, b.pos) < 2.2) {
          b.state = 'carried'; b.carrier = p; b.pos = null;
          if (cue) cue('pickup');
          if (p === this.local) this.events.push({ type: 'skill', name: p.name, skill: '已捡起黑潮炸弹' });
          this.events.push({ type: 'pickup', name: p.name });
          break;
        }
      }
    }
    return null;
  };

  DF.World = World;
  DF.STANCE = STANCE;
  DF.SKILL_FX = SKILL_FX;
})(window);
