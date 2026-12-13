/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  ai.js
 *  AI 干员行为：推进 / 卡点 / 交火 / 下包 / 守包 / 回防拆包 / 报点
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  var M = DF.M;
  var NAV = DF.NAV;

  /* ============================================================== 随机性
   * 真实感的第一原则：随机要有「人设」，不能每帧掷骰子。
   * 每帧独立的 Math.random() 会把 5 个 AI 平均成同一个模糊机器人；
   * 一次性生成、整局不变的 trait 才能让玩家「认出」谁莽谁稳。
   * 同时用可复现 RNG：否则 sim.js 每轮下包数从 0 跳到 5，
   * 分不清是改动生效还是运气。*/
  function hashSeed(v) {
    var h = 2166136261 >>> 0, str = String(v);
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function makeRng(seed) {
    var st = (seed >>> 0) || 1;
    return function () { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 4294967296; };
  }
  // 所有 AI 函数体内都有 b；统一从这里取该角色的私有随机流
  function R(b) { var r = b && b.ai && b.ai.rnd; return r ? r() : Math.random(); }

  /* 默认实力（未指定段位时使用，等价于约铂金水平） */
  var SKILL = DF.skillFromRating ? DF.skillFromRating(56) : { aim: 9, react: 0.30, acc: 0.55, view: 70, strafe: 0.55 };
  SKILL.rating = SKILL.rating || 56;

  // initBot(b, rating)：rating 为 0-100 的个体实力值（由段位 + 个体差异生成）
  function initBot(b, rating) {
    var sk = (rating === undefined || rating === null) ? SKILL : DF.skillFromRating(rating);
    b.rating = sk.rating;
    /* 人设：一局之内不变。相同名字+队伍 → 相同人设，便于回归对比。*/
    var rnd = makeRng(hashSeed((b.name || 'bot') + '|' + (b.id === undefined ? 0 : b.id) + '|' + (b.team || '')));
    var trait = {
      reaction:   0.15 + rnd() * 0.18,   // 发现敌人后的反应延迟（0.15~0.33s）
      aggression: 0.30 + rnd() * 0.60,   // 压上 / 硬拼倾向
      patience:   0.35 + rnd() * 0.50,   // 愿意架多久（决定走停节奏）
      peekLove:   rnd(),                 // 爱不爱探头
      nervous:    rnd(),                 // 受击时慌不慌
      chatter:    rnd(),                 // 报点积极度
      aimJitter:  (rnd() - 0.5) * 0.05  // 个体瞄准微偏
    };
    b.ai = {
      t: 0, think: 0, pathT: 0, fireT: 0, reactT: 0, strafeDir: rnd() < 0.5 ? -1 : 1,
      strafeT: 0, seen: null, seenT: 0, lostT: 0, holdPos: null, role: '', skill: sk,
      stage: 0, index: 0, jx: 0, jz: 0, idleT: 0,
      aggro: trait.aggression,          // 旧字段保留，指向同一人设
      rnd: rnd, trait: trait
    };
    // 队内序号 0–4：防守方按它分配 anchor / support / roamer 角色，
    // 之前恒为 0 导致全员拿到同一角色、挤在同一个点。
    if (b.aiIndex === undefined) b.aiIndex = (b.id !== undefined ? b.id : 0) % 5;
    b.ai.index = b.aiIndex;
  }

  /* ---------------------------------------------------------------- 脱困
   * 用户反馈「队友老是撞墙，然后就不动了」。
   * 实测（蓝水屋电站）有 AI 连续 5.4 秒「想走但位移 ≈ 0」。
   *
   * 三个根因：
   *  ① 卡死检测写在 update 中段，而 combat / 拆包 / 守包 / 捡包等分支
   *     全部在这之前 return —— 这些分支里的 followPath 根本不受检测。
   *  ② 旧 nudge 是「随机方向」，而且只要位移仍 <0.6m 就永不清除，
   *     于是 AI 一直朝墙随机顶；还被后面的 followPath 覆盖，等于无效。
   *  ③ 导航网格只含静态地图实体，deployables（掩体/护盾）不参与寻路；
   *     waypoint 若落在墙对面，AI 中心永远进不了 1.8m 到达圈，会一直推墙。
   *
   * 现在：检测提到 update 最开头（覆盖所有 return 分支），按「想动但没动」
   * 判定，触发时给一个**沿墙切向**的脱困向量（左右交替）+ 强制重规划，
   * 连续卡住 3 次则给目标点加随机偏移换一条路线。
   */
  function antiStuck(w, b, dt) {
    var a = b.ai;
    /* 只用 moveDir 判断「想不想走」：combat() 里架枪会 stop()，但 vel 还有
     * 上一帧的残余速度，旧版用 vel 判定会把正常架枪误判成顶墙，
     * 于是疯狂触发绕行点，AI 原地打转、不推进、不下包。*/
    /* 下包 / 拆弹 / 急停窗口是**刻意静止**，不是顶墙：绝不能累计 stuckT，
     * 否则会给正在拆弹的人发绕行指令，把它从包点拽走。*/
    var frozen = b.planting > 0 || b.defusing > 0 || b.csT > 0;
    var want = !frozen && Math.hypot(b.moveDir[0], b.moveDir[1]) > 0.05;
    var moved = a._lastPos ? Math.hypot(b.pos[0] - a._lastPos[0], b.pos[2] - a._lastPos[2]) : 1;
    if (want && moved < 0.02) a.stuckT = (a.stuckT || 0) + dt;
    else a.stuckT = Math.max(0, (a.stuckT || 0) - dt * 1.5);
    a._lastPos = [b.pos[0], b.pos[2]];

    /* 【撞墙根治】旧版卡住就给「沿墙随机切向 + 左右交替」，结果是队友
     * 在墙前左右横跳、A* 又给回同一条路，看起来又呆又不动。
     * 真人遇堵是：退半步 → 选一个明确的绕行点 → 走过去 → 再回主线。*/
    a.viaCd = Math.max(0, (a.viaCd || 0) - dt);
    if (a.stuckT > 0.30 && a.viaCd <= 0) {
      a.stuckT = 0;
      a.viaCd = 1.0;                       // 绕行指令冷却，别连续重置
      a.stuckCount = (a.stuckCount || 0) + 1;
      var dx = b.moveDir[0], dz = b.moveDir[1], L = Math.hypot(dx, dz) || 1;
      if (!a.wallSide) a.wallSide = R(b) < 0.5 ? 1 : -1;
      var tx = -dz / L * a.wallSide, tz = dx / L * a.wallSide;
      if (a.stuckCount >= 2) {     // 连续两次顶墙就换一侧绕，别在墙前反复试
        a.stuckCount = 0; a.wallSide = -a.wallSide;
        tx = -tx; tz = -tz;
        a.holdPos = null;
        if (a.stage === 0) a.stage = 1;   // 直接切到「汇聚包点」，别回头重走分路
        a.lastKnown = null;
      }
      b.vel[0] = (tx - dx / L * 0.5) * 4.2;
      b.vel[2] = (tz - dz / L * 0.5) * 4.2;
      a.via = viaPoint(w, b, tx, tz, 8); a.viaT = 3.5;
      a.detour = [tx, tz]; a.detourT = 3.0;
      b.path = null; a.pathT = 0; a.pathI = 0; a._wpD = 1e9; a._wpNoT = 0;
    }
    if (a.detourT > 0) a.detourT -= dt; else a.detour = null;
    if (a.viaT > 0) a.viaT -= dt; else a.via = null;

    /* 慢速兜底：沿墙蹭 / 绕柱子打转时逐帧有位移，但净位移≈0。
     * 2.5s → 1.4s，更快换路线。*/
    a.netT = (a.netT || 0) + dt;
    if (!a.netPos) a.netPos = [b.pos[0], b.pos[2]];
    if (a.netT >= 2.0) {
      var net = Math.hypot(b.pos[0] - a.netPos[0], b.pos[2] - a.netPos[2]);
      if (want && net < 1.0 && a.viaCd <= 0) {
        b.path = null; a.pathT = 0; a.holdPos = null; a.lastKnown = null;
        if (a.stage === 0) a.stage = 1;
        a.idleT = 0; a.stuckCount = 0; a.stuckT = 0;
        var an = R(b) * 6.283, side = a.wallSide || 1;
        a.via = viaPoint(w, b, Math.cos(an), Math.sin(an) * side, 5);
        a.viaT = 2.5; a.viaCd = 1.2;
        a.detour = [Math.cos(an), Math.sin(an)]; a.detourT = 2.0;
        b.vel[0] = a.detour[0] * 3.6; b.vel[2] = a.detour[1] * 3.6;
      }
      a.netPos = [b.pos[0], b.pos[2]]; a.netT = 0;
    }
  }

  /* 绕行点必须落在**可走格**上。旧版直接取「当前位置 + 切向×5m」，
   * 那个点经常在墙里 / 楼里，AI 朝它走一步就被挡，于是又触发一次脱困，
   * 无限循环 —— 实测掉包后队友在 35m 外原地横跳 70 秒。*/
  function viaPoint(w, b, tx, tz, len) {
    var vx = b.pos[0] + tx * len, vz = b.pos[2] + tz * len;
    if (w.nav && DF.NAV && w.nav.pos) {
      var id = DF.NAV.nearest(w.nav, vx, b.pos[1], vz);
      if (id >= 0) {
        var nx = w.nav.pos[id * 3], nz = w.nav.pos[id * 3 + 2];
        // 吸附点不能离当前位置太近（否则 followPath 立刻判定「已到达」）
        if (Math.hypot(nx - b.pos[0], nz - b.pos[2]) > 2.2) return [nx, 0, nz];
      }
    }
    return [vx, 0, vz];
  }

  /* 队友软分离：真人不会五个人叠在一起挤同一条走廊、撞同一面墙。*/
  function separation(w, b, md) {
    var sx = 0, sz = 0, n = 0;
    for (var i = 0; i < w.players.length; i++) {
      var q = w.players[i];
      if (!q.alive || q === b || q.team !== b.team) continue;
      var ddx = b.pos[0] - q.pos[0], ddz = b.pos[2] - q.pos[2];
      var d = Math.hypot(ddx, ddz);
      if (d > 0.01 && d < 2.6) {
        var f = (2.6 - d) / 2.6;
        sx += ddx / d * f; sz += ddz / d * f; n++;
      }
    }
    if (!n) return md;
    var out = [md[0] + sx * 0.5, md[1] + sz * 0.5];
    var l = Math.hypot(out[0], out[1]) || 1;
    return [out[0] / l, out[1] / l];
  }

  /* 目标吸附：随机偏移 / 前压点可能正好落在掩体里，直接拿去寻路会
   * 让 AI 一路顶墙。先在导航格里找最近可走点。*/
  function safeDest(w, dest) {
    if (!w.nav || !DF.NAV) return dest;
    var id = DF.NAV.nearest(w.nav, dest[0], dest[1] || 0, dest[2]);
    if (id >= 0 && w.nav.pos) {
      var q = [w.nav.pos[id * 3], w.nav.pos[id * 3 + 1], w.nav.pos[id * 3 + 2]];
      if (Math.hypot(q[0] - dest[0], q[2] - dest[2]) < 2.2) return q;
    }
    return dest;
  }
  /* 局部避障：A* 路径是静态网格，动态掩体、贴墙路点、网格边缘误差
   * 都会让 AI 直挺挺撞上去。沿期望方向探 1.5m，撞了就改走切向。*/
  function pathClear(w, x, z, y, dx, dz, len, dynamicOnly, pad) {
    pad = pad === undefined ? 0.42 : pad;
    var steps = Math.max(2, Math.ceil(len / 0.18));
    /* 【绕圈根因】A* 路径本身已绕开所有静态地图实体。旧版这里又用
     * allSolids() 做 1.9m 前探侧滑，等于把 A* 选好的路再判一次「不通」，
     * AI 于是贴着正确路点左右绕、净位移≈0 —— 实测持包者在包点外 24m
     * 绕了 50 秒不下包。跟随 A* 路径时只避让**动态**部署物即可。*/
    var solids = dynamicOnly
      ? (w.deployables || []).filter(function (d) { return d.solid && d.life > 0; })
      : w.allSolids();
    for (var i = 1; i <= steps; i++) {
      var t = i / steps * len, px = x + dx * t, pz = z + dz * t, py = y + 0.9;
      for (var k = 0; k < solids.length; k++) {
        var d = solids[k];
        if (d.tag === 'ground') continue;
        // 站在平台上时，脚下的地板不算障碍
        if (d.c[1] + d.h[1] <= y + 0.22) continue;
        if (d.c[1] - d.h[1] > py + 0.9) continue;
        if (Math.abs(px - d.c[0]) < pad + d.h[0] &&
            Math.abs(pz - d.c[2]) < pad + d.h[2]) return false;
      }
    }
    return true;
  }
  function avoidFront(w, b, md, forceAll) {
    // 旧版在这里遇 escape 直接 return，脱困期间完全不做前方探测 → 继续撞墙。
    var x = b.pos[0], z = b.pos[2], y = b.pos[1];
    var a = b.ai;
    var rnd = function () { return R(b); };
    var PROBE = forceAll ? 2.6 : 1.9;  // 交火走位不沿 A*，前探更远
    /* forceAll：combat() 的自由走位（追击/后撤/横移）没有 A* 路径可依仗，
     * 必须把静态墙也纳入前探；否则 AI 一见人就直冲掩体，这就是「老是撞墙」
     * 最主要的来源 —— 旧版 combat() 是唯一没走 avoidFront 的 moveDir 赋值点。*/
    var onPath = !forceAll && !!(b.path && b.pathI < b.path.length);
    if (pathClear(w, x, z, y, md[0], md[1], PROBE, onPath)) return md;

    /* 【横跳根因】旧版每帧都从头试固定顺序的候选，左右两侧交替通过，
     * 于是 AI 在墙前 `0,1 → 0,-1 → 0,1` 无限翻，净位移≈0、看着就是发呆。
     * 真人绕障会**认准一侧走一段**再重新评估。这里用 1.4~2.4s 的方向记忆。*/
    if (!a.slideUntil || w.time > a.slideUntil) {
      a.slideUntil = w.time + 1.4 + rnd() * 1.0;
      a.slideSide = rnd() < 0.5 ? 1 : -1;
    }
    var left = [-md[1], md[0]], right = [md[1], -md[0]];
    var cands = a.slideSide > 0 ? [left, right] : [right, left];
    cands.push([md[0] * 0.6 - md[1], md[1] * 0.6 + md[0]]);
    cands.push([md[0] * 0.6 + md[1], md[1] * 0.6 - md[0]]);
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], L = Math.hypot(c[0], c[1]) || 1;
      var u = [c[0] / L, c[1] / L];
      if (pathClear(w, x, z, y, u[0], u[1], PROBE, onPath)) return u;
    }
    return md;                         // 全都撞 → 交给 antiStuck 重规划
  }
  function setPath(w, b, dest) {
    // 撞墙脱困期间给目标加侧向偏移，避免 A* 又给回同一条堵死的路
    if (b.ai && b.ai.detour && b.ai.detourT > 0) {
      var off = 3 + R(b) * 3;
      dest = [dest[0] + b.ai.detour[0] * off, dest[1], dest[2] + b.ai.detour[1] * off];
    }
    var p = NAV.path(w.nav, b.pos, safeDest(w, dest));
    b.path = p && p.length ? p : null;
    b.pathI = 0;
    b.pathT = 1.6 + R(b);
    b.ai._wpD = 1e9; b.ai._wpNoT = 0;   // 重置「到当前路点无进展」计时
  }

  function followPath(w, b, dt) {
    /* 绕行点优先：卡墙后先走 via，走到了再回主线，不再原地横跳。*/
    var a0 = b.ai;
    if (a0.via && a0.viaT > 0) {
      var vdx = a0.via[0] - b.pos[0], vdz = a0.via[2] - b.pos[2];
      var vd = Math.hypot(vdx, vdz);
      if (vd > 1.8) {
        var vmd = separation(w, b, [vdx / vd, vdz / vd]);
        b.moveDir = avoidFront(w, b, vmd);
        b.yaw = M.angLerp(b.yaw, Math.atan2(-vdx, -vdz), Math.min(1, dt * 6));
        return true;
      }
      a0.via = null; a0.viaT = 0; a0.pathT = 0;   // 绕过去了，重新规划主线
    }
    if (!b.path || b.pathI >= b.path.length) return false;
    var wp = b.path[b.pathI];
    var dx = wp[0] - b.pos[0], dz = wp[2] - b.pos[2];
    var d = Math.hypot(dx, dz);
    if (d < 1.5) {
      b.pathI++; a0._wpD = 1e9; a0._wpNoT = 0;
      if (b.pathI >= b.path.length) { b.path = null; return false; }
      wp = b.path[b.pathI]; dx = wp[0] - b.pos[0]; dz = wp[2] - b.pos[2];
      d = Math.hypot(dx, dz) || 1;
    }
    // 路点在墙里 / 被动态掩体挡住 → 0.8s 无进展就重规划（原 1.1s 太迟、0.5s 太急）
    if (d < a0._wpD - 0.15) { a0._wpD = d; a0._wpNoT = 0; }
    else {
      a0._wpNoT += dt;
      if (a0._wpNoT > 0.8) {
        b.path = null; a0.pathT = 0; a0._wpD = 1e9; a0._wpNoT = 0;
        return false;
      }
    }
    var md = [dx / d, dz / d];
    if (a0.detour && a0.detourT > 0) {
      md[0] += a0.detour[0] * 0.6; md[1] += a0.detour[1] * 0.6;
      var ml = Math.hypot(md[0], md[1]) || 1; md[0] /= ml; md[1] /= ml;
    }
    md = separation(w, b, md);              // 不扎堆
    /* 拐角静步：真人接近拐角/掩体前会放慢并静步，不一路咚咚跑过去
     * （官方：蹲/趴静步完全无声）。每 0.3s 采样一次，避免每帧做 6m 扫掠
     * 把逻辑耗时从 0.19ms 抬到 0.93ms。*/
    a0.cornerT = (a0.cornerT || 0) - dt;
    if (a0.cornerT <= 0) {
      a0.cornerT = 0.3;
      a0.cornerSilent = !pathClear(w, b.pos[0], b.pos[2], b.pos[1], md[0], md[1], 6,
                                   !!(b.path && b.pathI < b.path.length));
    }
    /* 静步只在「附近有情况」时开：全程静步会把移速砍到 55%，
     * 地图放大两倍后跑图本就要 20s+，常驻静步导致进攻方整回合到不了包点。*/
    b.silent = !!a0.cornerSilent && (a0.alertT > 0 || a0.lostT < 6 || a0.hurtT > 0)
               && (a0.skill.rating || 50) > 38;
    b.moveDir = avoidFront(w, b, md);
    b.yaw = M.angLerp(b.yaw, Math.atan2(-dx, -dz), Math.min(1, dt * 7));
    return true;
  }
  function stop(b) { b.moveDir = [0, 0]; }

  /* 交火专用的贴墙防护：短距、窄膨胀、不引入侧滑记忆。*/
  function combatWallGuard(w, b, md) {
    var a = b.ai;
    /* 【撞墙真根因】物理层 blocked() 的角色半宽是 **0.38**（playerBox），
     * 判定 `|dx| < 0.38 + s.h[0]`；旧版这里用 pad=0.30，比物理层还窄，
     * 于是 AI 判定「这个方向通」、物理层却挡回来，反复顶墙。
     * 前探必须 ≥ 物理半宽，取 0.46 略保守（avoidFront 默认 0.42 同理）。*/
    var clear = function (v) {
      return pathClear(w, b.pos[0], b.pos[2], b.pos[1], v[0], v[1], 1.2, false, 0.42);
    };
    /* 【交火顶墙根治】antiStuck 给的 detour 只在 followPath/moveTo 里叠加到
     * 方向；combat() 的走位分支不看 detour，于是「交火中顶墙」时脱困指令
     * 完全不生效 —— AI 边打边顶墙、看起来特别呆。这里让脱困方向优先。*/
    if (a.detour && a.detourT > 0) {
      var mx = md[0] + a.detour[0] * 1.3, mz = md[1] + a.detour[1] * 1.3;
      var ml = Math.hypot(mx, mz) || 1;
      var mv = [mx / ml, mz / ml];
      if (clear(mv)) return mv;
      if (clear(a.detour)) return [a.detour[0], a.detour[1]];
    }
    var L = Math.hypot(md[0], md[1]);
    if (L < 0.05) return md;
    var u = [md[0] / L, md[1] / L];
    if (clear(u)) return md;
    var side = [-u[1], u[0]];
    var sgn = b.ai.wallSide || 1, c = [side[0] * sgn, side[1] * sgn];
    if (clear(c)) return c;
    c = [-side[0] * sgn, -side[1] * sgn];
    if (clear(c)) return c;
    return [0, 0];
  }


  /* ------------------------------------------------------ 无弹药 → 捡枪
   * 官方「爆装备」机制：击杀敌人可以捡走对方的枪和甲，自用或卖钱。
   * 旧版只有玩家 F 键能捡（main.js），AI 完全不会 —— 打空弹匣后就站着
   * 原地 reload 空转、被活活打死，是「AI 太呆」最直接的表现。*/
  function dryGun(w, b) {
    var wp = b.weapons[b.slot];
    return !wp || (wp.mag <= 0 && wp.reserve <= 0);
  }
  function findLoot(w, b, maxD) {
    var best = null, bd = 1e9;
    for (var i = 0; i < (w.corpses || []).length; i++) {
      var c = w.corpses[i];
      if (!c.weapons || !c.weapons.length) continue;
      var d = M.vdist(c.pos, b.pos);
      // 优先捡比当前枪更好的（档位序），其次看距离
      var tier = { pistol: 0, standard: 1, elite: 2, special: 3 };
      var cur = b.weapons[0] ? (tier[b.weapons[0].def.tier] || 0) : 0;
      var offer = (c.weapons[0].def && tier[c.weapons[0].def.tier]) || 0;
      var score = d - (offer > cur ? 14 : 0);
      if (d <= maxD && score < bd) { bd = score; best = c; }
    }
    return best;
  }
  function seekLoot(w, b, c, dt) {
    var a = b.ai;
    var d = M.vdist(c.pos, b.pos);
    if (d < 2.2) {
      var nw = w.makeWeapon(c.weapons[0].id, c.weapons[0].att);
      nw.looted = true;                 // 官方：拾取的枪下回合可変卖换钱
      b.weapons[0] = nw; b.slot = 0;
      if (c.armor > b.armor) { b.armor = c.armor; b.helmet = c.helmet; }
      c.weapons.shift();
      a.lootCd = 6; a.path = null; a.pathT = 0;
      w.events.push({ type: 'skill', name: b.name, skill: '拾取 ' + nw.def.name });
      return;
    }
    if (a.pathT <= 0 || !b.path) { a.pathT = 1.0; setPath(w, b, c.pos); }
    if (!followPath(w, b, dt)) {
      var dx = c.pos[0] - b.pos[0], dz = c.pos[2] - b.pos[2], L = Math.hypot(dx, dz) || 1;
      b.moveDir = combatWallGuard(w, b, [dx / L, dz / L]);
    }
  }

  /* 感知：视野锥 + 视线遮挡（墙 / 烟雾）+ 听觉 + 受伤告警
   * 之前的版本只会「看到正前方 12–18 米内的人」，导致 AI 大量发呆。
   * 本轮：不可见目标绝不作为射击目标，只转成「最后已知位置」去搜索。 */
  function pickTarget(w, b) {
    var best = null, bestD = 1e9;
    var fo = M.dirFrom(b.yaw, b.pitch);
    for (var i = 0; i < w.players.length; i++) {
      var q = w.players[i];
      if (!q.alive || q.team === b.team) continue;
      if (q.invisible > 0 && M.vdist(q.pos, b.pos) > 3) continue;
      var d = M.vdist(q.pos, b.pos);
      var view = Math.min(b.ai.skill.view, (w.map && w.map.viewCap) || 42);
      if (d > view) continue;
      var to = M.vnorm([q.pos[0] - b.pos[0], 0, q.pos[2] - b.pos[2]]);
      var facing = (fo[0] * to[0] + fo[2] * to[2]);
      /* 【隔墙看 / 隔烟锁定的根因】旧版 visible = canSee || marked，
       * 而且 !visible 时只要「距离近」或「在视野锥内」仍会入选 target，
       * 接着 combat() 开火判定完全不看 visible —— 于是 AI 隔着墙、
       * 隔着烟照样转身跟枪、朝你精确射击，像开了透视。
       * 现在：**必须有真实视线才能成为射击目标**。*/
      var seen = w.canSee(b, q);
      if (!seen) {
        /* 侦察标记 / 报点只给「最后已知位置 + 误差」的情报，
         * 让 AI 去搜索、预瞄，但**不给穿墙锁定**（侦察道具仍有价值）。*/
        if (q.marked > 0 && d < view && (!b.ai.intelT || w.time > b.ai.intelT)) {
          b.ai.intelT = w.time + 1.2;
          var ia = R(b) * 6.283, ir = 2 + R(b) * 3.0;
          b.ai.lastKnown = [q.pos[0] + Math.cos(ia) * ir, 0,
                            q.pos[2] + Math.sin(ia) * ir];
          b.ai.alertT = Math.max(b.ai.alertT || 0, 2.2);
        }
        continue;
      }
      // 视野锥：正前方 130°；侧后方的人要更近才察觉（仍是「看见」才成立）
      var coneOk = facing > -0.25;
      if (!coneOk && d > 9) continue;
      var score = d;
      // 优先打正在交火 / 已受伤的目标
      if (q.hp < 45) score *= 0.7;
      if (score < bestD) { bestD = score; best = q; }
    }
    /* 被打了但没看见人：只记「有人从这边打我」去搜索 / 转向，
     * 不再直接把墙后的攻击者当成精确射击目标。*/
    if (!best && b.ai.hurtT > 0 && b.ai.lastAttacker && b.ai.lastAttacker.alive) {
      var at = b.ai.lastAttacker;
      if (w.canSee(b, at)) return at;
      b.ai.lastKnown = [at.pos[0], 0, at.pos[2]];
      b.ai.alertT = Math.max(b.ai.alertT || 0, 2.5);
    }
    return best;
  }

  /* 地图按官方比例缩小后，AI 的所有「绝对交战距离」都要同步缩放，
   * 否则小图上会出现「贴脸还往后退」「隔半张图对射」等失真行为。*/
  function mapSc(w) { return ((w.map && w.map.mapScale) || 1) / 1.6; }

  /* 听觉范围随地图尺度缩放（官方：三张都是小地图）。
   * 上一版固定 40m / 18m 是按 1.6 倍大图定的，缩小后会让全图互相听见，
   * 现在按各图 viewCap 推导：枪声 ≈ 0.55×视野上限、脚步 ≈ 0.25×。*/
  function hearSomething(w, b) {
    if (b.deaf > 0) return null;   // 流荧集群：听觉被干扰，听不到任何声音
    var cap = (w.map && w.map.viewCap) || 42;
    var loudest = null, loudD = 1e9;
    for (var i = 0; i < w.players.length; i++) {
      var q = w.players[i];
      if (!q.alive || q.team === b.team) continue;
      if (q.moveNoise <= 0) continue;
      var d = M.vdist(q.pos, b.pos);
      var range = q.moveNoise >= 30 ? cap * 0.55 : cap * 0.25;
      if (d < range && d < loudD) { loudD = d; loudest = q; }
    }
    /* 官方：每件投掷物有独立的声音传播半径（红狼手炮 52m、无名闪 50m、
     * 蜂医烟幕只有 15m…）。真人听到对面起道具会立刻转向/报点，
     * 旧版完全没接这一层，AI 对道具毫无反应，显得很呆。*/
    var ne = w.noiseEvents || [];
    for (var n = 0; n < ne.length; n++) {
      var ev = ne[n];
      if (ev.owner === b || (ev.team && ev.team === b.team)) continue;
      var dn = M.vdist(ev.pos, b.pos);
      if (dn < ev.radius && dn < loudD) {
        loudD = dn;
        loudest = { pos: ev.pos, moveNoise: 40, utility: true };
      }
    }
    return loudest;
  }

  function combat(w, b, target, dt) {
    var s = mapSc(w);
    var cap = (w.map && w.map.viewCap) || 42;
    var eye = w.eyePos(b);
    /* 预瞄提前量：真人对横向移动的目标会打提前量，实力越高越准。
     * 旧版永远瞄当前位置，敌人一走就全程空枪，显得很呆。*/
    var rk0 = b.ai.skill.rating || 50;
    var lead = Math.min(0.22, M.vdist(target.pos, b.pos) / 220) * (rk0 / 100);
    var tx = target.pos[0] + (target.vel ? target.vel[0] * lead : 0);
    var ty = target.pos[1] + 1.15;
    var tz = target.pos[2] + (target.vel ? target.vel[2] * lead : 0);
    var dx = tx - eye[0], dy = ty - eye[1], dz = tz - eye[2];
    var dist = Math.sqrt(dx * dx + dz * dz);
    var wantYaw = Math.atan2(-dx, -dz);
    // 瞄头判定：按 headBias 抬高瞄准点（目标眼位上方），实力越高爆头越多
    if (b.ai.skill.headBias !== undefined && b.ai.aimHead === undefined) {
      b.ai.aimHead = R(b) < b.ai.skill.headBias;
    }
    var aimY = dy;
    if (b.ai.aimHead) aimY = dy + 0.42;              // 头部相对胸口约高 0.42m
    var wantPitch = Math.atan2(aimY, dist);
    /* 个体瞄准微偏（整局不变）+ 刚中弹时的短暂失准：
     * 让不同 AI 的枪法「手感」不一样，而不是同一个完美机器人。*/
    var jitter = (b.ai.trait ? b.ai.trait.aimJitter : 0) +
                 ((b.ai.flinchT || 0) > 0 ? (b.ai.trait ? b.ai.trait.nervous : 0.5) * 0.06 : 0);
    wantYaw += jitter;
    wantPitch += jitter * 0.5;
    var sp = b.ai.skill.aim * dt;
    b.yaw = M.angLerp(b.yaw, wantYaw, Math.min(1, sp));
    b.pitch = M.angLerp(b.pitch, wantPitch, Math.min(1, sp));
    var err = Math.abs(M.angDiff(b.yaw, wantYaw)) + Math.abs(b.pitch - wantPitch);

    /* 走位：真人不是「看见人就直线冲」。
     *   entry / fragger：中距离压上，沿切向切入而不是正面直冲
     *   awper / support：架枪不动、保持距离
     *   失去视线：绕侧翼而不是对着掩体推；太近后撤；残血脱战
     *   lowHpRetreat 之前定义了却从未被调用，这里接上。*/
    var md = [0, 0];
    var visible = w.canSee(b, target);
    var role = b.ai.atkRole || 'fragger';
    var wp0 = b.weapons[b.slot];
    var sniper = !!(wp0 && (wp0.def.baseZoom >= 4 || wp0.def.tier === 'special'));
    var aggressive = (role === 'entry' || role === 'fragger') && !sniper;
    var retreat = lowHpRetreat(w, b, target);
    if (retreat) {
      md = retreat;
    } else if (!visible) {
      var sd = b.ai.strafeDir;
      md = [dx / dist * 0.6 - dz / dist * 0.8 * sd, dz / dist * 0.6 + dx / dist * 0.8 * sd];
      var ml0 = Math.hypot(md[0], md[1]) || 1; md = [md[0] / ml0, md[1] / ml0];
    } else if (dist < 5 * s) {
      md = [-dx / dist, -dz / dist];
    } else if (dist > 16 * s && aggressive && b.ai.aggro > 0.35 && !(b.ai.coverT > 0)) {
      md = [dx / dist, dz / dist];
    } else {
      md = [0, 0];                       // 有视线、距离合适 -> 停下拉枪
    }
    // 防守方不离开自己负责的包点太远
    if (b.team === 'def' && b.ai.holdPos) {
      var dhx = b.ai.holdPos[0] - b.pos[0], dhz = b.ai.holdPos[2] - b.pos[2];
      var dh = Math.hypot(dhx, dhz);
      if (dh > 15 * s) { md = [dhx / dh, dhz / dh]; }
    }
    b.ai.strafeT -= dt;
    if (b.ai.strafeT <= 0) { b.ai.strafeT = 0.8 + R(b) * 1.2; b.ai.strafeDir *= -1; }
    var sx = -dz / dist * b.ai.strafeDir, sz = dx / dist * b.ai.strafeDir;
    md = [md[0] + sx * b.ai.skill.strafe, md[1] + sz * b.ai.skill.strafe];
    /* peek：爱探头的人探得勤；且与就近队友**交替**，不要两个人同时探头。*/
    b.ai.peekT = (b.ai.peekT || 0) - dt;
    var peekGate = -0.9 + (1 - (b.ai.trait ? b.ai.trait.peekLove : 0.5)) * 0.8;
    if (b.ai.peekT < peekGate && rk0 > 45) {
      b.ai.peekT = 0.18 + R(b) * 0.30;
      var matePeek = 0;
      for (var pm = 0; pm < w.players.length; pm++) {
        var mq = w.players[pm];
        if (mq === b || !mq.alive || mq.team !== b.team || !mq.ai) continue;
        if (M.vdist(mq.pos, b.pos) > 14) continue;
        matePeek = mq.ai.peekDir || 1; break;
      }
      b.ai.peekDir = matePeek ? -matePeek : (R(b) < 0.5 ? -1 : 1);
      md = [md[0] + sx * 0.9 * b.ai.peekDir, md[1] + sz * 0.9 * b.ai.peekDir];
    }
    var w2 = b.weapons[b.slot];
    // ---- 急停：按实力分级（CSGO 式移动惩罚下，不会急停的 AI 会明显打不准）----
    // rating 越高越可能用急停，低段位 AI 大多边走边打（这是它们"枪法差"的主要来源）
    var rk = b.ai.skill.rating || 50;
    // CS 式急停门槛更高：青铜≈0  王冠≈1
    var csSkill = Math.max(0, Math.min(1, (rk - 25) / 60));
    if (b.ai.csRoll === undefined) b.ai.csRoll = R(b);
    var willCS = b.ai.csRoll < csSkill;
    var wantStop = willCS && err < 0.12 && b.ai.reactT <= 0;
    if (wantStop) {
      b.ai.fireHold = (b.ai.fireHold || 0) + dt;
      if (b.ai.fireHold > 0.45) { b.ai.fireHold = 0; b.ai.stopHold = 0; }
      b.ai.stopHold = (b.ai.stopHold || 0) + dt;
      if (b.ai.stopHold < 0.35) md = [0, 0];   // 停稳 0.35 秒打一梭子
    } else { b.ai.stopHold = 0; b.ai.fireHold = 0; }

    /* 走停节奏：真人不是匀速滑动，「走两步—停一下—再探头」的**停顿**
     * 比任何随机方向都更像人。只在有视线、中距离、非后撤/非急停时插入，
     * 绝不打断推进与脱战（上一版常驻静步把移速砍半导致整回合到不了包点）。*/
    b.ai.moveT = (b.ai.moveT || 0) - dt;
    if (b.ai.moveT <= 0) {
      b.ai.moving = !b.ai.moving;
      var pat = b.ai.trait ? b.ai.trait.patience : 0.6;
      b.ai.moveT = b.ai.moving ? 0.35 + R(b) * 0.65 * pat : 0.10 + R(b) * 0.40;
    }
    if (!b.ai.moving && visible && !retreat && dist >= 5 * s && dist <= 26 * s
        && !(b.ai.stopHold > 0)) md = [0, 0];
    /* 【撞墙根治】交火走位是旧版唯一没做前方探测的赋值点，追击/后撤/
     * 横移全靠当前朝向直推，AI 一见人就贴掩体顶。但这里**不能**套用
     * followPath 的完整 avoidFront（1.9~2.6m 探测 + 侧滑记忆会在掩体密集区
     * 把走位整体扭曲，实测顶墙反而从 255s 涨到 620s）。
     * 交火只需要「别朝贴脸的墙推」：短距 1.2m、窄膨胀，挡住就沿墙面
     * 切向滑一步；两侧都不通直接站住打枪 —— 站着打也比顶墙像真人。*/
    /* 没子弹又没枪可捡时别站着当靶子：拉开距离等换弹 / 等机会。*/
    if (dryGun(w, b)) {
      var rx = -dx / dist, rz = -dz / dist;
      var rj = b.ai.trait ? b.ai.trait.nervous : 0.5;
      md = [rx + (-dz / dist) * 0.3 * rj, rz + (dx / dist) * 0.3 * rj];
    }
    b.moveDir = combatWallGuard(w, b, md);

    // ---- 换弹纪律：弹匣低于 30% 且敌人不在视线内就换，别打空了才换 ----
    if (w2 && w2.reloading <= 0) {
      var lowMag = w2.mag <= Math.max(3, w2.magSize * 0.3);
      var safeish = !w.canSee(b, target) || dist > 22 * s;
      if (w2.mag <= 0) { w.reload(b); return; }
      if (lowMag && safeish && R(b) < 0.045) {
        /* 真人会交替换弹、留一个人架枪；旧版经常全队同时低头。
         * 用回合时间戳做队伍级互斥（弹匣打空仍强制换，不受限制）。*/
        if (!w._reloadAt) w._reloadAt = { atk: -99, def: -99 };
        /* 只推迟换弹，**不能 return**：之前写成 return 会让 AI 在低弹匣时
         * 整帧不移动、不开火，一队人轮流呆住，下包率直接掉到 0。*/
        if (w.time - w._reloadAt[b.team] >= 1.8) {
          w._reloadAt[b.team] = w.time;
          w.reload(b); return;
        }
      }
    }

    // 开火硬门槛：必须真的看得见（墙 / 烟雾 / 治疗烟都算看不见）
    // 小图上也不隔着整张图盲扫（官方：多数交火 35m 以内）
    if (visible && err < 0.10 && b.ai.reactT <= 0 && dist <= cap * 1.25) {
      if (w2 && w2.mag > 0 && w2.reloading <= 0) {
        b.spreadHeat = Math.min(b.spreadHeat + (1 - b.ai.skill.acc) * 0.25, 2.0);
        w.fire(b);
      }
    }
  }

  // 残血后撤：血量低于 35% 且敌人较远时脱战（避免站着被打死）
  function lowHpRetreat(w, b, target) {
    if (b.hp > 40) return null;
    var dx = b.pos[0] - target.pos[0], dz = b.pos[2] - target.pos[2];
    var d = Math.hypot(dx, dz) || 1;
    if (d < 12 * mapSc(w)) return null;    // 太近了没法撤，只能拼
    return [dx / d, dz / d];
  }

  /* 官方道具按功能分组 —— AI 要像真人一样「在什么局面用什么」，
   * 而不是旧版每帧 1.2% 概率随机把身上的东西全丢出去。*/
  function skillClass(eff) {
    if (/smoke|gas|smoke_mine|smoke_undispellable/.test(eff)) return 'smoke';
    if (/flash|homing_stun|stun/.test(eff)) return 'flash';
    if (/frag|grenade_launcher|c4|blade|rocket|incendiary|loiter|cryo|pulse|data_knife|knife|dart/.test(eff)) return 'damage';
    if (/heal|healgun|heal_dust|rescue|buff_acc|exo|invis|clover|wingcam|scan|recon|emp|sonic|spider|trap|wire|cover|shield|dash|grapple|wall_spark|swarm/.test(eff)) return 'support';
    return 'other';
  }
  function readySkill(w, b, cls) {
    if (!b.op || !b.op.tac) return -1;
    for (var i = 0; i < b.op.tac.length; i++) {
      if (b.skills[i] > 0 && (!b.skillCd || b.skillCd[i] <= 0) &&
          skillClass(b.op.tac[i].eff) === cls) return i;
    }
    return -1;
  }
  function tryUlt(w, b, why) {
    if (b.ult < 100) return false;
    b.ai.ultWhy = why;
    return w.useSkill(b, 2);
  }
  function utilityUse(w, b, target, dt, round) {
    var a = b.ai;
    a.utilT = (a.utilT || 0) - dt;
    if (a.utilT > 0) return;
    a.utilT = 0.7 + R(b) * 0.5;          // 真人不会每帧都在按技能

    var bomb = w.bomb, site = w.map.sites[round && round.planSite || 'A'];
    var dSite = site ? Math.hypot(b.pos[0] - site.p[0], b.pos[2] - site.p[2]) : 999;
    var nearSites = bomb.state === 'planted' && M.vdist(b.pos, bomb.pos) < 30;
    var smoke = readySkill(w, b, 'smoke');
    var flash = readySkill(w, b, 'flash');
    var dmg   = readySkill(w, b, 'damage');
    var sup   = readySkill(w, b, 'support');

    // ① 进攻方准备下包 / 防守方准备拆包 → 先封烟（真人标准流程）
    var needSmoke = (b.team === 'atk' && (bomb.carrier === b || dSite < 20) && dSite < 24) ||
                    (b.team === 'def' && bomb.state === 'planted' && M.vdist(b.pos, bomb.pos) < 16);
    if (needSmoke && smoke >= 0 && !a.utilSmoked) {
      if (w.useSkill(b, smoke)) { a.utilSmoked = true; return; }
    }
    // ② 清点前先闪：敌人 8–32m、刚发现、还没交火超过 1.2s
    if (flash >= 0 && target) {
      var dt2 = M.vdist(target.pos, b.pos);
      if (dt2 > 8 && dt2 < 32 && a.seenT < 1.2 && R(b) < 0.55) {
        if (w.useSkill(b, flash)) return;
      }
    }
    // ③ 敌人躲在掩体后（有最后已知位置但看不见）→ 用手雷逼位
    if (dmg >= 0 && !target && a.lastKnown && a.lostT < 2.5) {
      var dl = Math.hypot(a.lastKnown[0] - b.pos[0], a.lastKnown[2] - b.pos[2]);
      if (dl > 6 && dl < 40 && R(b) < 0.5) { if (w.useSkill(b, dmg)) return; }
    }
    // ④ 近距离多人交火 → 伤害道具 / 大招
    var foes = 0, visibleFoes = 0;
    for (var i = 0; i < w.players.length; i++) {
      var q = w.players[i];
      if (!q.alive || q.team === b.team) continue;
      if (M.vdist(q.pos, b.pos) < 25) { foes++; if (w.canSee(b, q)) visibleFoes++; }
    }
    if (visibleFoes >= 2 && dmg >= 0 && R(b) < 0.45) { if (w.useSkill(b, dmg)) return; }
    // ⑤ 大招：留给「2 个以上可见敌人 / 守包 / 残局」而不是见人就开
    if (visibleFoes >= 2 || (bomb.state === 'planted' && nearSites) || (foes >= 1 && a._aliveMates <= 2)) {
      if (tryUlt(w, b, visibleFoes >= 2 ? '团战' : '残局')) return;
    }
    // ⑥ 残血自用治疗 / 增益
    if (b.hp < 55 && sup >= 0 && /heal|healgun|heal_dust|rescue|buff_acc|exo/.test(b.op.tac[sup].eff)) {
      if (w.useSkill(b, sup)) return;
    }
    // ⑦ 长时间没用出去的支援类道具，在推进/守点时正常用掉（别一整局攥着）
    if (sup >= 0 && a.t > 12 && R(b) < 0.12) w.useSkill(b, sup);
  }

  /* ------------------------------------------------------------- 主更新 */
  function update(w, b, dt, round) {
    if (!b.alive) { b.moveDir = [0, 0]; return; }
    if (!b.ai) initBot(b);
    antiStuck(w, b, dt);        // 必须在所有 return 分支之前
    var A = b.ai, T = A.trait || {};
    /* ---- 受击反应链：一次性，不是每帧抖 ----------------------------
     * 真人中弹会「枪口一偏 → 迟疑一下 → 稳的人先找掩体、莽的人硬拼」。
     * 用 damage() 挂的 hurtEdge 上升沿触发，避免持续抖动像 bug。*/
    if (A.hurtEdge) {
      A.hurtEdge = false;
      b.yaw += (R(b) - 0.5) * (0.22 + (T.nervous || 0.5) * 0.5);
      b.pitch = (b.pitch || 0) + (R(b) - 0.5) * 0.10;
      A.reactT = Math.max(A.reactT, 0.10 + (T.nervous || 0.5) * 0.16);
      A.flinchT = 0.18;
      if ((T.aggression || 0.6) < 0.62) A.coverT = 0.5 + R(b) * 0.7;
    }
    if (A.flinchT > 0) A.flinchT -= dt;
    if (A.coverT > 0) A.coverT -= dt;
    if (A.glanceT > 0) A.glanceT -= dt;
    if (A.supportT > 0) A.supportT -= dt;
    b.ai.t += dt; b.ai.think -= dt; b.ai.pathT -= dt; b.ai.fireT -= dt;
    if (b.ai.roundNo !== (round && round.roundNo)) {
      b.ai.roundNo = round && round.roundNo;
      b.ai.utilSmoked = false; b.ai.detour = null; b.ai.detourT = 0; b.ai.wallSide = 0;
    }
    b.ai._aliveMates = 0;
    for (var _mi = 0; _mi < w.players.length; _mi++) {
      var _m = w.players[_mi]; if (_m.alive && _m.team === b.team && _m !== b) b.ai._aliveMates++;
    }
    if (b.ai.reactT > 0) b.ai.reactT -= dt;

    var target = pickTarget(w, b);
    if (target) b.ai.seenT = (b.ai.seenT || 0) + dt; else b.ai.seenT = 0;
    if (target) {
      if (b.ai.seen !== target) {
        /* 反应延迟按「人设 reaction × 段位 react」给，且每次略有浮动；
         * 不再是固定值，也不会 0ms 瞬间锁头。*/
        var reactScale = (b.ai.skill.react || 0.30) / 0.30;
        b.ai.reactT = Math.max(0.06, (T.reaction || 0.24) * (0.72 + 0.5 * R(b)) * reactScale);
        b.ai.seen = target; b.ai.aimHead = undefined;
        // 慌张的人偶尔「先看偏一眼」——一次性偏移，不是持续抖
        if ((T.nervous || 0.5) > 0.78 && R(b) < 0.18) {
          b.yaw += (R(b) < 0.5 ? -1 : 1) * (0.22 + R(b) * 0.30);
          b.ai.glanceT = 0.22 + R(b) * 0.20;
        }
        /* 报点：真人会喊，但位置带 1.5~4m 误差，也不是每个人都积极报。
         * 旧版全队瞬移到精确坐标，五个 AI 像共享同一个大脑。*/
        if ((T.chatter || 0.5) > 0.25) {
          for (var ri = 0; ri < w.players.length; ri++) {
            var mate = w.players[ri];
            if (!mate.alive || mate.team !== b.team || mate === b || !mate.ai) continue;
            if (M.vdist(mate.pos, b.pos) > 40) continue;
            var ea = R(b) * 6.283;
            var er = 1.0 + (1 - (T.chatter || 0.5)) * 3.0 + R(b) * 1.0;
            mate.ai.lastKnown = [target.pos[0] + Math.cos(ea) * er, 0,
                                 target.pos[2] + Math.sin(ea) * er];
            mate.ai.alertT = Math.max(mate.ai.alertT || 0, 3.0);
          }
        }
      }
      b.ai.lostT = 0;
      b.ai.lastKnown = [target.pos[0], 0, target.pos[2]];
    } else {
      b.ai.lostT += dt;
      if (b.ai.lostT > 3.5) b.ai.seen = null;
    }
    if (b.ai.hurtT > 0) b.ai.hurtT -= dt;

    // 听觉：听到枪声/脚步就转向声源（静步完全无声 → 听不到）
    if (!target) {
      /* 补枪意识：队友开火后朝同一方向预瞄一下，而不是各打各的。
       * 静步枪声只有 8、正常开火 55，用 40 作阈值。*/
      for (var sm = 0; sm < w.players.length; sm++) {
        var sq = w.players[sm];
        if (sq === b || !sq.alive || sq.team !== b.team || (sq.moveNoise || 0) < 40) continue;
        if (M.vdist(sq.pos, b.pos) > 24) continue;
        b.ai.supportT = 0.3 + R(b) * 0.5;
        b.ai.supportYaw = sq.yaw;
        // 只做短时预瞄，不长期占着 alertT —— 否则「搜索最后已知位置」
        // 分支会一直抢在捡包 / 下包前面，残局没人管包。
        break;
      }
      var heard = hearSomething(w, b);
      if (heard) {
        var hx = heard.pos[0] - b.pos[0], hz = heard.pos[2] - b.pos[2];
        b.yaw = M.angLerp(b.yaw, Math.atan2(-hx, -hz), Math.min(1, dt * 5));
        b.ai.lastKnown = [heard.pos[0], 0, heard.pos[2]];
        b.ai.alertT = 2.5;
      }
    }
    if (b.ai.alertT > 0) b.ai.alertT -= dt;

    /* ---- 弹匣打空：优先去捡地上的枪，真人不会空枪站着挨打 ---- */
    if (dryGun(w, b)) {
      var loot = findLoot(w, b, 26);
      var closeThreat = target && w.canSee(b, target) && M.vdist(target.pos, b.pos) < 12;
      // 持包者已在包点、或敌人贴脸：别为了捡枪丢掉下包 / 送命
      /* 真人拿包时优先下包，不会为捡枪绕路；防守方正在拆包同理。*/
      var busy = (w.bomb.carrier === b) ||
                 (w.inSite(b) && round && round.timer < 40);
      if (loot && !closeThreat && !busy) { seekLoot(w, b, loot, dt); b.ai.idleT = 0; return; }
    }

    // 交火优先级最高：看到人先打（后面拆弹逻辑会判断要不要让路）
    if (target) { combat(w, b, target, dt); utilityUse(w, b, target, dt, round); b.ai.idleT = 0; return; }

    /* 炸弹已安放 —— 防守方回防拆包。
     * 用户反馈：AI「看到包就枪不开、人也不打，闷头过去拆，最后被打死」。
     * 根因：旧逻辑在 timer<24 时就无条件 return，直接跳过交火。
     * 新逻辑：附近有可见敌人时**先清人**，安全（或极紧急）才拆。 */
    if (b.team === 'def' && w.bomb.state === 'planted' && w.bomb.pos) {
      var bp = w.bomb.pos;
      var dpb = M.vdist(b.pos, bp);
      // 找附近威胁：可见且 26m 内，或贴脸 9m 内
      var threat = null, td = 1e9;
      for (var ti = 0; ti < w.players.length; ti++) {
        var tq = w.players[ti];
        if (!tq.alive || tq.team === b.team) continue;
        var tdd = M.vdist(tq.pos, b.pos);
        if (tdd > 26) continue;
        if (!w.canSee(b, tq) && tdd > 9) continue;
        if (tdd < td) { td = tdd; threat = tq; }
      }
      var desperate = w.bomb.timer < 8;     // 只剩 8 秒才无脑冲
      if (threat && !desperate) {
        // 有敌人在附近 —— 先打，别低头拆包送死
        combat(w, b, threat, dt);
        utilityUse(w, b, threat, dt, round);
        b.wantDefuse = false;
        return;
      }
      // 安全（或极紧急）→ 前往拆弹
      if (dpb < 2.4) {
        stop(b); b.wantDefuse = true;
        b.yaw = M.angLerp(b.yaw, Math.atan2(-(bp[0] - b.pos[0]), -(bp[2] - b.pos[2])), Math.min(1, dt * 6));
        return;
      }
      if (!b.ai.smoked && dpb < 12) {
        b.ai.smoked = true;
        if (b.utility.length) w.throwUtility(b);
        else if (b.skills[0]) w.useSkill(b, 0);
      }
      if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 1.2; setPath(w, b, bp); }
      if (!followPath(w, b, dt)) { stop(b); b.wantDefuse = true; }
      return;
    }

    b.ai.idleT = b.ai.idleT || 0;   // 脱困已统一在 update 开头处理

    var siteKey = round.planSite || 'A';
    var site = w.map.sites[siteKey];

    /* ---- 搜索最后已知位置：敌人消失后去查看，而不是原地发呆 ----
     * 【残局优先级】真人不会在「包掉了」或「自己拿着包快没时间」时
     * 还执着去搜人。旧版这个分支排在最前，补枪/报点又不断刷新 alertT，
     * 结果攻方 AI 全程搜索、没人捡包下包（实测掉包后 90 秒 0 捡包）。*/
    var bombUrgent = (b.team === 'atk') && (
      (w.bomb.state === 'dropped' && w.bomb.pos) ||
      (w.bomb.carrier === b && round && round.timer < 60));
    if (b.ai.lastKnown && !bombUrgent && (b.ai.alertT > 0 || b.ai.lostT < 6)) {
      var lk = b.ai.lastKnown;
      var dlk = Math.hypot(lk[0] - b.pos[0], lk[2] - b.pos[2]);
      if (dlk > 4) {
        if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 1.5; setPath(w, b, lk); }
        if (followPath(w, b, dt)) return;
      }
      /* 已到达则环视：真人会「转一下 → 停住看两秒 → 再换方向」，
       * 不是匀速左右摆头的钟摆。*/
      if (b.ai.lookUntil === undefined || w.time > b.ai.lookUntil) {
        b.ai.lookUntil = w.time + 1.6 + R(b) * 3.2;
        b.ai.lookOff = (R(b) - 0.5) * 1.5;       // ±43°
        b.ai.lookBase = b.yaw;
      }
      b.yaw = M.angLerp(b.yaw, b.ai.lookBase + b.ai.lookOff, Math.min(1, dt * 2.4));
      b.pitch = M.angLerp(b.pitch || 0, (R(b) - 0.5) * 0.04, Math.min(1, dt * 0.8));
      if (dlk <= 4) b.ai.lastKnown = null;
      return;
    }

    if (b.team === 'atk') {
      /* 真人阵容有分工：突破手 / 枪男 / 补枪 / 狙击 / 自由人。
       * 旧版 5 个人拿同一套逻辑 + 随机偏移，全挤一条路。*/
      if (b.ai.roleRound !== round.roundNo || !b.ai.atkRole) {
        var ATK_ROLES = ['entry', 'fragger', 'support', 'awper', 'lurker'];
        b.ai.atkRole = ATK_ROLES[(b.ai.index || 0) % 5];
        b.ai.roleRound = round.roundNo;
      }
      var bomb = w.bomb;
      /* 护送：持包者身边 18m 内至少留 2 名队友，其余人才分路。
       * 之前全员 separation 各走各的，持包者孤军被击倒 → 包一直 dropped，
       * 航天中转站下包从 4~5 次掉到 1 次。*/
      if (bomb.state === 'carried' && bomb.carrier && bomb.carrier !== b && bomb.carrier.alive) {
        var cd = M.vdist(b.pos, bomb.carrier.pos);
        if (cd > 18 && (b.ai.index || 0) % 5 < 2) {
          if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 1.0; setPath(w, b, bomb.carrier.pos); }
          followPath(w, b, dt);
          return;
        }
      }
      if (bomb.state === 'planted') {
        // 守包：拉开交叉火力，守在能看到炸弹的位置
        if (b.ai.think <= 0) {
          b.ai.think = 2.5;
          var ang = R(b) * 6.28, r = 9 + R(b) * 6;
          var dest = [bomb.pos[0] + Math.cos(ang) * r, 0, bomb.pos[2] + Math.sin(ang) * r];
          /* 真人守包是「找能看到包的掩体架枪」，不是绕着包随机转圈。
           * 采样 8 个点，选第一个与炸弹通视的位置。*/
          for (var ci = 0; ci < 8; ci++) {
            var a2 = ci / 8 * 6.283 + R(b) * 0.3, r2 = 8 + R(b) * 7;
            var c2 = [bomb.pos[0] + Math.cos(a2) * r2, 0, bomb.pos[2] + Math.sin(a2) * r2];
            if (DF.NAV.los(w.map, [c2[0], 1.6, c2[2]], [bomb.pos[0], 0.6, bomb.pos[2]])) { dest = c2; break; }
          }
          setPath(w, b, dest);
        }
        if (!followPath(w, b, dt)) {
          stop(b);
          var d1 = [bomb.pos[0] - b.pos[0], 0, bomb.pos[2] - b.pos[2]];
          b.yaw = M.angLerp(b.yaw, Math.atan2(-d1[0], -d1[2]), Math.min(1, dt * 3));
        }
        return;
      }
      if (bomb.state === 'dropped' && bomb.pos) {
        // 炸弹掉落：进攻方全员前往回收（官方：击倒敌方后炸弹掉落，注意防守/回收）
        if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 1.4; setPath(w, b, bomb.pos); }
        if (!followPath(w, b, dt)) stop(b);
        return;
      }
      if (bomb.carrier === b && w.inSite(b)) {
        // 下包：先确认附近安全
        var near = 0, seenBy = 0, aliveAtk = 0, aliveDef = 0;
        for (var e = 0; e < w.players.length; e++) {
          var en = w.players[e];
          if (!en.alive) continue;
          if (en.team === b.team) { aliveAtk++; continue; }
          aliveDef++;
          var dd = M.vdist(en.pos, b.pos);
          if (dd < 20) { near++; if (w.canSee(en, b)) seenBy++; }
        }
        // 接近包点先封烟/扔雷，再进点（官方：全员腰射配装，配合爆闪道具打快攻）
        if (!b.ai.smoked && M.vdist(b.pos, site.p) < 22) {
          b.ai.smoked = true;
          if (b.utility.length) w.throwUtility(b);
          else if (b.skills[0]) w.useSkill(b, 0);
          else if (b.skills[1]) w.useSkill(b, 1);
        }
        var desperate = round.timer < 28;
        // 守方现在会主动前压，旧条件要求「视野内无敌」才下包，实测持包 AI
        // 会在包点反复犹豫到时间耗尽（航天中转站出现连续 0 下包）。
        // 残局阶段（<55s）改为强下，符合真实爆破「有人架枪也要拼下包」。
        var safe = (seenBy === 0 && (near === 0 || aliveAtk > aliveDef)) ||
                   desperate || round.timer < 55 || aliveAtk > aliveDef + 1;
        if (safe) { stop(b); b.wantPlant = true; return; }
        b.wantPlant = false;
      } else b.wantPlant = false;
      // 推进：先分路（左/中/右），到路口后再汇聚包点（官方：进攻方不宜五人挤同一入口）
      if (b.ai.stage === undefined) b.ai.stage = 0;
      var goal;
      var hints = w.map.atkHint || [];
      if (b.ai.stage === 0 && hints.length) {
        var h = hints[(b.ai.index || 0) % hints.length];
        goal = [h[0], 0, h[1]];
        if (Math.hypot(b.pos[0] - goal[0], b.pos[2] - goal[2]) < 10) b.ai.stage = 1;
      } else {
        b.ai.stage = 1;
        goal = [site.p[0] + b.ai.jx, 0, site.p[2] + b.ai.jz];
      }
      if (b.ai.pathT <= 0 || !b.path) {
        b.ai.pathT = 2.2 + R(b);
        b.ai.jx = (R(b) - 0.5) * 6; b.ai.jz = (R(b) - 0.5) * 6;
        setPath(w, b, goal);
      }
      if (!followPath(w, b, dt)) stop(b);
    } else {
      /* ---------- 防守方 ----------
       * 用户反馈三处不真实，逐条对应：
       * ① 只会守一个点、从不主动出击
       *    → 角色分工：anchor 守点 / support 守侧翼 / roamer 游走前压
       *    → 长时间无接触时主动前压拿信息（真实防守方也会 push）
       * ② 队友全挤一起
       *    → A/B 分开布点，各角色站位半径、朝向、覆盖角度都不同
       * ③ （已在上方修复）看到包闷头拆
       */
      var bomb2 = w.bomb;
      b.wantDefuse = false;
      /* 地图按官方比例缩小后，所有「绝对站位距离」必须同步缩放，
       * 否则守方会被推到中路甚至攻方半场（实测 station 打成 0:7）。
       * 系数相对上一版 1.6 倍大图，小图上守方贴回包点附近。*/
      var sc = mapSc(w);

      // 每回合重置角色分工
      if (b.ai.roleRound !== round.roundNo || !b.ai.defRole) {
        b.ai.roleRound = round.roundNo;
        var ix = b.ai.index || 0;
        if (ix === 0) b.ai.defRole = 'anchorA';
        else if (ix === 1) b.ai.defRole = 'anchorB';
        else if (ix === 2) b.ai.defRole = 'supportA';
        else if (ix === 3) b.ai.defRole = 'supportB';
        else b.ai.defRole = 'roamer';
        b.ai.aggro = R(b);          // 个体差异：多爱前压
        b.ai.idleT = 0; b.ai.holdPos = null; b.ai.scanBase = undefined;
      }
      var role = b.ai.defRole;
      var mySite = (role === 'anchorA' || role === 'supportA') ? 'A'
                 : (role === 'anchorB' || role === 'supportB') ? 'B' : null;

      // ---------- 主动出击：久无接触则前压拿信息 ----------
      b.ai.idleT = (b.ai.idleT || 0) + dt;
      var rk2 = b.ai.skill.rating || 50;
      // 更主动：roamer / 两侧翼都会前压，anchor 中性格外向的也压
      var canPush = (role === 'roamer') || (role === 'supportA') || (role === 'supportB')
                 || (b.ai.aggro > 0.4 && rk2 > 40);
      if (canPush && b.ai.idleT > 9 && round.timer < 105 && !b.ai.lastKnown) {
        var hints2 = w.map.atkHint || [];
        if (hints2.length) {
          // roamer 压得最深（取最远的进攻通道），侧翼压到最近的通道口
          var h2;
          if (role === 'roamer') {
            h2 = hints2[Math.floor(R(b) * hints2.length)];
          } else if (role === 'supportA' || role === 'supportB') {
            var ms2 = w.map.sites[mySite];
            var bestH = null, bd2 = 1e9;
            for (var hi2 = 0; hi2 < hints2.length; hi2++) {
              var dh2 = Math.hypot(hints2[hi2][0] - ms2.p[0], hints2[hi2][1] - ms2.p[2]);
              if (dh2 < bd2) { bd2 = dh2; bestH = hints2[hi2]; }
            }
            h2 = bestH || hints2[0];
          } else {
            h2 = hints2[Math.floor(R(b) * hints2.length)];
          }
          var pd2 = Math.hypot(h2[0] - b.pos[0], h2[1] - b.pos[2]);
          if (pd2 > 6 * sc) {
            if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 3; setPath(w, b, [h2[0], 0, h2[1]]); }
            if (followPath(w, b, dt)) return;
          }
          b.ai.idleT = 5;    // 到了短暂停留后再次出击
        }
      }
      // 守方换点：长时间毫无动静则换一个包点守（避免死守一处）
      if (role !== 'roamer' && b.ai.idleT > 22 && !b.ai.lastKnown && b.ai.roleRound === round.roundNo) {
        b.ai.holdPos = null; b.ai.scanBase = undefined;
        if (mySite === 'A') { b.ai.defRole = 'anchorB'; }
        else if (mySite === 'B') { b.ai.defRole = 'anchorA'; }
        b.ai.idleT = 8;
      }

      // ---------- 站位：按角色分散到不同位置 ----------
      if (!b.ai.holdPos) {
        var s2, ang2, r2, base2;
        if (role === 'roamer') {
          // 游走：地图中段，随时可支援 A 或 B
          s2 = w.map.sites[R(b) < 0.5 ? 'A' : 'B'];
          ang2 = R(b) * 6.28; r2 = (12 + R(b) * 6) * sc;
          base2 = s2.p;
        } else if (role === 'anchorA' || role === 'anchorB') {
          // 守点：贴着包点，小半径，正面架枪
          s2 = w.map.sites[mySite];
          ang2 = R(b) * 6.28; r2 = (3 + R(b) * 4) * sc;
          base2 = s2.p;
        } else {
          // 侧翼：朝进攻方来路外扩，覆盖侧道（与 anchor 形成交叉火力）
          s2 = w.map.sites[mySite];
          var ah2 = w.map.atkHint || [];
          if (ah2.length) {
            var lane = ah2[Math.floor(R(b) * ah2.length)];
            var dx2 = lane[0] - s2.p[0], dz2 = lane[1] - s2.p[2];
            var dl2 = Math.hypot(dx2, dz2) || 1;
            var ext = (10 + R(b) * 6) * sc;
            base2 = [s2.p[0] + dx2 / dl2 * ext, 0, s2.p[2] + dz2 / dl2 * ext];
          } else { base2 = s2.p; }
          ang2 = R(b) * 6.28; r2 = (2 + R(b) * 4) * sc;
        }
        b.ai.holdPos = [base2[0] + Math.cos(ang2) * r2, 0, base2[2] + Math.sin(ang2) * r2];
        b.ai.scanBase = undefined;
      }
      var dHold = Math.hypot(b.ai.holdPos[0] - b.pos[0], b.ai.holdPos[2] - b.pos[2]);
      if (dHold > 3 * sc) {
        if (b.ai.pathT <= 0 || !b.path) { b.ai.pathT = 2.5; setPath(w, b, b.ai.holdPos); }
        if (!followPath(w, b, dt)) stop(b);
      } else {
        stop(b);
        // 卡点时持续扫视（之前是死死盯一个方向，非常呆）
        if (b.ai.scanBase === undefined) {
          var ah = w.map.atkHint && w.map.atkHint.length
            ? w.map.atkHint[Math.floor(R(b) * w.map.atkHint.length)] : [0, 30];
          b.ai.scanBase = Math.atan2(-(ah[0] - b.pos[0]), -(ah[1] - b.pos[2]));
          b.ai.scanT = R(b) * 6;
        }
        b.ai.scanT += dt;
        /* 待机小动作：每 2~5s 换一个随机观察角，缓慢转过去，
         * 再叠一点呼吸式的俯仰微动。固定正弦摆头是最容易露馅的「机器人感」。*/
        if (b.ai.lookUntil === undefined || w.time > b.ai.lookUntil) {
          b.ai.lookUntil = w.time + 2 + R(b) * 3;
          b.ai.lookOff = (R(b) - 0.5) * 1.7;
        }
        var sway = Math.sin(b.ai.scanT * 0.55) * 0.25;    // 大扫视幅度收小，随机转头为主
        var wantYaw = b.ai.scanBase + sway + b.ai.lookOff;
        // 补枪：队友刚开火，先朝同一方向预瞄一下
        if (b.ai.supportT > 0 && b.ai.supportYaw !== undefined)
          wantYaw = b.ai.supportYaw + sway * 0.5;
        b.yaw = M.angLerp(b.yaw, wantYaw, Math.min(1, dt * 2.2));
        b.pitch = M.angLerp(b.pitch || 0, Math.sin(b.ai.scanT * 1.3) * 0.012, Math.min(1, dt * 1.5));
        if (R(b) < 0.0015) { b.ai.holdPos = null; b.ai.scanBase = undefined; }
      }
    }
  }

  DF.AI = { update: update, init: initBot, SKILL: SKILL };
})(window);
