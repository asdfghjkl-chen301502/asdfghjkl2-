# -*- coding: utf-8 -*-
"""AI 真人化补丁：局部避障、分工、预瞄、报点、peek、守包架枪"""
import io

p = '/data/workspace/delta_blacktide/js/ai.js'
s = io.open(p, encoding='utf-8').read()
R = []

R.append((
"""  function setPath(w, b, dest) {
    var p = NAV.path(w.nav, b.pos, dest);
    b.path = p && p.length ? p : null;
    b.pathI = 0;
    b.pathT = 1.6 + Math.random();
    b.ai._wpD = 1e9; b.ai._wpNoT = 0;   // 重置「到当前路点无进展」计时
  }""",
"""  /* 目标吸附：随机偏移 / 前压点可能正好落在掩体里，直接拿去寻路会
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
  function pathClear(w, x, z, y, dx, dz, len) {
    var steps = Math.max(2, Math.ceil(len / 0.18));
    var dyn = w.deployables || [];
    for (var i = 1; i <= steps; i++) {
      var t = i / steps * len, px = x + dx * t, pz = z + dz * t;
      if (DF.NAV.blockedAt(w.map, px, y, pz)) return false;
      for (var k = 0; k < dyn.length; k++) {
        var d = dyn[k];
        if (!d.solid || d.life <= 0) continue;
        if (Math.abs(px - d.c[0]) < 0.42 + d.h[0] && Math.abs(pz - d.c[2]) < 0.42 + d.h[2]) return false;
      }
    }
    return true;
  }
  function avoidFront(w, b, md) {
    var x = b.pos[0], z = b.pos[2], y = b.pos[1];
    if (pathClear(w, x, z, y, md[0], md[1], 1.5)) return md;
    var cands = [
      [-md[1], md[0]], [md[1], -md[0]],
      [md[0] * 0.6 - md[1], md[1] * 0.6 + md[0]],
      [md[0] * 0.6 + md[1], md[1] * 0.6 - md[0]]
    ];
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], L = Math.hypot(c[0], c[1]) || 1;
      var u = [c[0] / L, c[1] / L];
      if (pathClear(w, x, z, y, u[0], u[1], 1.5)) return u;
    }
    return [0, 0];
  }
  function setPath(w, b, dest) {
    var p = NAV.path(w.nav, b.pos, safeDest(w, dest));
    b.path = p && p.length ? p : null;
    b.pathI = 0;
    b.pathT = 1.6 + Math.random();
    b.ai._wpD = 1e9; b.ai._wpNoT = 0;   // 重置「到当前路点无进展」计时
  }"""))

R.append(("""    if (d < 2.2) {""", """    if (d < 1.15) {"""))

R.append((
"""    b.moveDir = md;
    b.yaw = M.angLerp(b.yaw, Math.atan2(-dx, -dz), Math.min(1, dt * 7));
    return true;""",
"""    b.moveDir = avoidFront(w, b, md);     // 撞墙前先侧滑，不再顶着墙不动
    b.yaw = M.angLerp(b.yaw, Math.atan2(-dx, -dz), Math.min(1, dt * 7));
    return true;"""))

R.append((
"""    var eye = w.eyePos(b);
    var tx = target.pos[0], ty = target.pos[1] + 1.15, tz = target.pos[2];""",
"""    var eye = w.eyePos(b);
    /* 预瞄提前量：真人对横向移动的目标会打提前量，实力越高越准。
     * 旧版永远瞄当前位置，敌人一走就全程空枪，显得很呆。*/
    var rk0 = b.ai.skill.rating || 50;
    var lead = Math.min(0.22, M.vdist(target.pos, b.pos) / 220) * (rk0 / 100);
    var tx = target.pos[0] + (target.vel ? target.vel[0] * lead : 0);
    var ty = target.pos[1] + 1.15;
    var tz = target.pos[2] + (target.vel ? target.vel[2] * lead : 0);"""))

R.append((
"""    // 走位：保持交火距离，左右拉扯（官方：腰射与跳拉身法实用）
    var md = [0, 0];
    var visible = w.canSee(b, target);
    if (dist > 9 * s || !visible) { md = [dx / dist, dz / dist]; }        // 拉近距离 / 视线被挡则压上去
    else if (dist < 5 * s) { md = [-dx / dist, -dz / dist]; }             // 太近则拉开
    // 防守方不离开自己负责的包点太远
    if (b.team === 'def' && b.ai.holdPos) {""",
"""    /* 走位：真人不是「看见人就直线冲」。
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
    } else if (dist > 16 * s && aggressive && b.ai.aggro > 0.35) {
      md = [dx / dist, dz / dist];
    } else {
      md = [0, 0];                       // 有视线、距离合适 -> 停下拉枪
    }
    // 防守方不离开自己负责的包点太远
    if (b.team === 'def' && b.ai.holdPos) {"""))

R.append((
"""    var sx = -dz / dist * b.ai.strafeDir, sz = dx / dist * b.ai.strafeDir;
    md = [md[0] + sx * b.ai.skill.strafe, md[1] + sz * b.ai.skill.strafe];

    var w2 = b.weapons[b.slot];""",
"""    var sx = -dz / dist * b.ai.strafeDir, sz = dx / dist * b.ai.strafeDir;
    md = [md[0] + sx * b.ai.skill.strafe, md[1] + sz * b.ai.skill.strafe];
    /* peek：高段位 AI 会周期性「探头—缩回」，而不是永远站桩或永远平移。*/
    b.ai.peekT = (b.ai.peekT || 0) - dt;
    if (b.ai.peekT < -0.9 && rk0 > 55) {
      b.ai.peekT = 0.25; b.ai.peekDir = -(b.ai.peekDir || 1);
      md = [md[0] + sx * 0.9 * (b.ai.peekDir || 1), md[1] + sz * 0.9 * (b.ai.peekDir || 1)];
    }
    // 交火时也要遵守局部避障（掩体边打边拉，不顶墙）
    md = avoidFront(w, b, md);

    var w2 = b.weapons[b.slot];"""))

R.append((
"""    var target = pickTarget(w, b);
    if (target) {
      if (b.ai.seen !== target) { b.ai.reactT = b.ai.skill.react * (0.6 + Math.random()); b.ai.seen = target; b.ai.aimHead = undefined; }
      b.ai.lostT = 0;""",
"""    var target = pickTarget(w, b);
    if (target) {
      if (b.ai.seen !== target) {
        b.ai.reactT = b.ai.skill.react * (0.6 + Math.random()); b.ai.seen = target; b.ai.aimHead = undefined;
        /* 报点：真人发现敌人会立刻告诉队友。40m 内同队 AI 共享最后已知位置，
         * 于是队友会一起转向 / 前往，而不是各自发呆。*/
        for (var ri = 0; ri < w.players.length; ri++) {
          var mate = w.players[ri];
          if (!mate.alive || mate.team !== b.team || mate === b || !mate.ai) continue;
          if (M.vdist(mate.pos, b.pos) > 40) continue;
          mate.ai.lastKnown = [target.pos[0], 0, target.pos[2]];
          mate.ai.alertT = Math.max(mate.ai.alertT || 0, 3.0);
        }
      }
      b.ai.lostT = 0;"""))

R.append((
"""    if (b.team === 'atk') {
      var bomb = w.bomb;""",
"""    if (b.team === 'atk') {
      /* 真人阵容有分工：突破手 / 枪男 / 补枪 / 狙击 / 自由人。
       * 旧版 5 个人拿同一套逻辑 + 随机偏移，全挤一条路。*/
      if (b.ai.roleRound !== round.roundNo || !b.ai.atkRole) {
        var ATK_ROLES = ['entry', 'fragger', 'support', 'awper', 'lurker'];
        b.ai.atkRole = ATK_ROLES[(b.ai.index || 0) % 5];
        b.ai.roleRound = round.roundNo;
      }
      var bomb = w.bomb;"""))

R.append((
"""        var h = (siteKey === 'A') ? hints[0] : hints[hints.length - 1];""",
"""        var h = hints[(b.ai.index || 0) % hints.length];"""))

R.append((
"""        if (b.ai.think <= 0) {
          b.ai.think = 2.5;
          var ang = Math.random() * 6.28, r = 9 + Math.random() * 6;
          var dest = [bomb.pos[0] + Math.cos(ang) * r, 0, bomb.pos[2] + Math.sin(ang) * r];
          setPath(w, b, dest);
        }""",
"""        if (b.ai.think <= 0) {
          b.ai.think = 2.5;
          var ang = Math.random() * 6.28, r = 9 + Math.random() * 6;
          var dest = [bomb.pos[0] + Math.cos(ang) * r, 0, bomb.pos[2] + Math.sin(ang) * r];
          /* 真人守包是「找能看到包的掩体架枪」，不是绕着包随机转圈。
           * 采样 8 个点，选第一个与炸弹通视的位置。*/
          for (var ci = 0; ci < 8; ci++) {
            var a2 = ci / 8 * 6.283 + Math.random() * 0.3, r2 = 8 + Math.random() * 7;
            var c2 = [bomb.pos[0] + Math.cos(a2) * r2, 0, bomb.pos[2] + Math.sin(a2) * r2];
            if (DF.NAV.los(w.map, [c2[0], 1.6, c2[2]], [bomb.pos[0], 0.6, bomb.pos[2]])) { dest = c2; break; }
          }
          setPath(w, b, dest);
        }"""))

for i, (old, new) in enumerate(R):
    if old not in s:
        raise SystemExit('替换 %d 未匹配: %r' % (i, old[:70]))
    s = s.replace(old, new, 1)
    print('替换 %d OK' % i)

io.open(p, 'w', encoding='utf-8').write(s)
print('ai.js 已写入')
