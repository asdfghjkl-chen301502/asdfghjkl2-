/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  render.js
 *  第一人称 3D 渲染：地图 / 干员 / 炸弹 / 技能特效 / 手持武器
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  var M = DF.M;

  var TEAM_COL = [[0.20, 0.50, 0.92], [0.92, 0.34, 0.11]];

  function View(r) { this.r = r; this.map = null; }

  View.prototype.loadMap = function (map) {
    var r = this.r;
    this.map = map;
    r.beginStatic();
    for (var i = 0; i < map.solids.length; i++) {
      var s = map.solids[i];
      r.pushBox(s.c[0], s.c[1], s.c[2], s.h[0] * 2, s.h[1] * 2, s.h[2] * 2, 0, s.col);
    }
    for (var j = 0; j < map.decor.length; j++) {
      var d = map.decor[j];
      r.pushBox(d.c[0], d.c[1], d.c[2], d.s[0], d.s[1], d.s[2], 0, d.col);
    }
    r.endStatic();
  };

  /* ------------------------------------------------------------ 人物绘制 */
  function partBox(r, base, yaw, ox, oy, oz, sx, sy, sz, col, emis, alpha) {
    var f = M.dirFrom(yaw, 0), rt = [-f[2], 0, f[0]];
    var x = base[0] + rt[0] * ox + f[0] * oz;
    var y = base[1] + oy;
    var z = base[2] + rt[2] * ox + f[2] * oz;
    r.box(x, y, z, sx, sy, sz, yaw, col, emis || 0, alpha);
  }

  View.prototype.drawPlayer = function (w, p, viewer) {
    var r = this.r;
    var st = DF.STANCE[p.stance];
    var k = st.h / 1.80;
    /* 下包 / 拆弹中的角色压低身形并轻微起伏，一眼能看出「在包点操作」，
     * 而不是贴着掩体卡住不动（真人蹲着拆包本来就有身体动作）。*/
    var busy = p.planting > 0 || p.defusing > 0;
    if (busy) k *= 0.82 + Math.sin(w.time * 7 + p.pos[0]) * 0.02;
    var base = p.pos;
    var tc = TEAM_COL[p.side === 0 ? 0 : 1];
    var acc = p.op.color || [0.6, 0.6, 0.6];
    var isAlly = viewer && p.side === viewer.side;
    var alpha = (p.invisible > 0 && !isAlly) ? 0.18 : 1;

    // 腿
    partBox(r, base, p.yaw, -0.16, 0.42 * k, 0, 0.22, 0.84 * k, 0.24, [0.20, 0.22, 0.26], 0, alpha);
    partBox(r, base, p.yaw, 0.16, 0.42 * k, 0, 0.22, 0.84 * k, 0.24, [0.20, 0.22, 0.26], 0, alpha);
    // 躯干
    partBox(r, base, p.yaw, 0, 1.18 * k, 0, 0.62, 0.72 * k, 0.38, [0.30, 0.33, 0.38], 0, alpha);
    // 阵营识别条
    partBox(r, base, p.yaw, 0, 1.30 * k, 0.20, 0.42, 0.14, 0.04, tc, 0, alpha);
    // 干员配色肩章
    partBox(r, base, p.yaw, -0.30, 1.34 * k, 0, 0.14, 0.16, 0.30, acc, 0, alpha);
    partBox(r, base, p.yaw, 0.30, 1.34 * k, 0, 0.14, 0.16, 0.30, acc, 0, alpha);
    // 头 + 头盔
    partBox(r, base, p.yaw, 0, 1.66 * k, 0, 0.27, 0.27, 0.27, [0.55, 0.50, 0.44], 0, alpha);
    if (p.helmet) partBox(r, base, p.yaw, 0, 1.74 * k, 0, 0.31, 0.13, 0.31, [0.26, 0.30, 0.36], 0, alpha);
    // 武器
    var wp = p.weapons[p.slot];
    var wcol = [0.13, 0.14, 0.16];
    partBox(r, base, p.yaw, 0.26, 1.18 * k, 0.42, 0.10, 0.10, 0.66, wcol, 0, alpha);
    partBox(r, base, p.yaw, 0.26, 1.05 * k, 0.30, 0.07, 0.18, 0.10, wcol, 0, alpha);
    // 携带炸弹
    if (w.bomb.state === 'carried' && w.bomb.carrier === p) {
      partBox(r, base, p.yaw, 0, 1.10 * k, -0.24, 0.30, 0.30, 0.16, [0.16, 0.16, 0.18], 0, alpha);
      partBox(r, base, p.yaw, 0, 1.10 * k, -0.33, 0.08, 0.08, 0.02, [0.95, 0.15, 0.10], 0.9, alpha);
    }
  };

  View.prototype.drawCorpse = function (c) {
    var r = this.r;
    r.box(c.pos[0], c.pos[1] - 0.25, c.pos[2], 0.9, 0.32, 0.5, 0, [0.22, 0.20, 0.20]);
    r.box(c.pos[0], c.pos[1] - 0.18, c.pos[2] - 0.35, 0.26, 0.26, 0.26, 0, [0.5, 0.46, 0.42]);
  };

  /* -------------------------------------------------------------- 特效 */
  View.prototype.drawFx = function (w) {
    var r = this.r;
    for (var i = 0; i < w.fx.length; i++) {
      var f = w.fx[i];
      var t = f.life / f.max;
      if (f.type === 'smoke') {
        if (!f.jit) { f.jit = []; for (var s = 0; s < 7; s++) f.jit.push([M.rnd(-1, 1), M.rnd(-0.3, 0.6), M.rnd(-1, 1), M.rnd(2.2, 3.6)]); }
        // 铺开进度用逻辑层的真实半径（蜂巢烟明显慢于红狼突破烟）
        var grow = f.rMax ? Math.min(1, f.r / f.rMax) : Math.min(1, (f.max - f.life) / 1.2);
        // 治疗烟：绿色 + 更透明（官方「遮蔽效果会有所降低，可隐约看到轮廓」）
        var col = f.heal ? [0.32, 0.82, 0.42] : (f.gas ? [0.42, 0.55, 0.30] : [0.42, 0.44, 0.46]);
        var alpha = f.heal ? 0.15 : 0.30;
        for (var s2 = 0; s2 < f.jit.length; s2++) {
          var j = f.jit[s2];
          var a = alpha * Math.min(1, f.life / 1.5) * grow;
          r.box(f.pos[0] + j[0] * f.r * 0.45, f.pos[1] + j[1] * f.r + 0.4, f.pos[2] + j[2] * f.r * 0.45,
            j[3] * grow, j[3] * grow, j[3] * grow, 0, col, 0, a);
        }
      } else if (f.type === 'fire') {
        var n = 6;
        for (var k = 0; k < n; k++) {
          var ang = k / n * 6.28 + w.time * 2;
          var rr = f.r * (0.4 + 0.5 * Math.abs(Math.sin(w.time * 3 + k)));
          r.box(f.pos[0] + Math.cos(ang) * rr, f.pos[1] + 0.3 + Math.abs(Math.sin(w.time * 6 + k)) * 0.8,
            f.pos[2] + Math.sin(ang) * rr, 1.1, 1.1, 1.1, 0, [1.0, 0.45, 0.08], 0.9, 0.75 * t);
        }
      } else if (f.type === 'boom') {
        var sz = (1 - t) * f.r * 2.4 + 1;
        r.box(f.pos[0], f.pos[1] + 0.8, f.pos[2], sz, sz, sz, 0, [1.0, 0.62, 0.18], 1, 0.85 * t);
        r.box(f.pos[0], f.pos[1] + 0.8, f.pos[2], sz * 0.6, sz * 0.6, sz * 0.6, 0, [1.0, 0.95, 0.7], 1, t);
      } else if (f.type === 'impact') {
        r.box(f.pos[0], f.pos[1], f.pos[2], 0.22, 0.22, 0.22, 0, [1.0, 0.85, 0.5], 1, t);
      } else if (f.type === 'blood') {
        r.box(f.pos[0], f.pos[1], f.pos[2], 0.5, 0.5, 0.5, 0, [0.6, 0.06, 0.06], 0, 0.8 * t);
      } else if (f.type === 'flash') {
        r.box(f.pos[0], f.pos[1] + 1.5, f.pos[2], 3, 3, 3, 0, [1, 1, 0.9], 1, t);
      } else if (f.type === 'heal') {
        r.box(f.pos[0], f.pos[1] + 1.0, f.pos[2], 1.4, 2.2, 1.4, 0, [0.3, 1.0, 0.4], 1, 0.5 * t);
      } else if (f.type === 'emp' || f.type === 'sonic' || f.type === 'swarm') {
        var rr2 = (1 - t) * 22 + 2;
        r.box(f.pos[0], f.pos[1] + 1, f.pos[2], rr2, 0.4, rr2, 0, f.type === 'emp' ? [0.4, 0.9, 1.0] : (f.type === 'sonic' ? [0.9, 0.9, 0.4] : [0.7, 0.4, 1.0]), 1, 0.35 * t);
      }
    }
  };

  /* 从手里飞出去的无人机 / 钩爪 / 烟幕机 —— 必须看得见飞行过程。*/
  View.prototype.drawDrones = function (w) {
    var r = this.r;
    for (var i = 0; i < (w.drones || []).length; i++) {
      var d = w.drones[i];
      if (d.trail && d.trail.length > 1) {
        for (var k = 1; k < d.trail.length; k += 2) {
          var tp = d.trail[k], fade = k / d.trail.length;
          r.box(tp[0], tp[1], tp[2], 0.09, 0.09, 0.09, 0, d.color, 0.8, 0.10 + 0.35 * fade);
        }
      }
      r.box(d.pos[0], d.pos[1], d.pos[2], 0.28, 0.22, 0.28, 0, d.color, 1, 0.95);
      r.box(d.pos[0], d.pos[1], d.pos[2], 0.52, 0.42, 0.52, 0, d.color, 0.8, 0.25);
      // 钩爪：画一条从玩家到钩头的绳索
      if (d.kind === 'grapple' && d.owner) {
        var ex = d.owner.pos[0], ey = 1.4, ez = d.owner.pos[2];
        var dx = d.pos[0] - ex, dy = d.pos[1] - ey, dz = d.pos[2] - ez;
        var L = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.6));
        for (var q = 1; q <= L; q++) {
          var u = q / L;
          r.box(ex + dx * u, ey + dy * u, ez + dz * u, 0.05, 0.05, 0.05, 0,
            [0.85, 0.72, 0.4], 0, 0.8);
        }
      }
    }
  };

  View.prototype.drawDeploy = function (w) {
    var r = this.r;
    for (var i = 0; i < w.deployables.length; i++) {
      var d = w.deployables[i];
      if (d.type === 'cover') r.box(d.c[0], d.c[1], d.c[2], d.h[0] * 2, d.h[1] * 2, d.h[2] * 2, 0, [0.30, 0.34, 0.30]);
      else if (d.type === 'shield') r.box(d.c[0], d.c[1], d.c[2], d.h[0] * 2, d.h[1] * 2, d.h[2] * 2, 0, [0.35, 0.65, 0.95], 0, 0.55);
      else if (d.type === 'wire') r.box(d.c[0], d.c[1], d.c[2], d.h[0] * 2, d.h[1] * 2, d.h[2] * 2, 0, [0.55, 0.55, 0.30], 0, 0.8);
      else if (d.type === 'trap') r.box(d.c[0], d.c[1], d.c[2], d.h[0] * 2, 0.12, d.h[2] * 2, 0, [0.45, 0.30, 0.20]);
      else if (d.type === 'c4') {
        var blink = (Math.sin(w.time * 12) > 0) ? 1 : 0.2;
        r.box(d.c[0], d.c[1], d.c[2], 0.34, 0.34, 0.34, 0, [0.20, 0.20, 0.22]);
        r.box(d.c[0], d.c[1] + 0.22, d.c[2], 0.10, 0.10, 0.10, 0, [1.0, 0.1, 0.1], blink);
      } else if (d.type === 'heal_uav') {
        r.box(d.c[0], d.c[1], d.c[2], 0.45, 0.25, 0.45, 0, [0.35, 0.95, 0.72], 1, 0.85);
        r.box(d.c[0], d.c[1] - 0.22, d.c[2], 0.7, 0.06, 0.7, 0, [0.35, 0.95, 0.72], 0.8, 0.35);
      } else if (d.type === 'falcon') {
        r.box(d.c[0], d.c[1], d.c[2], 0.7, 0.25, 0.7, 0, [0.75, 0.82, 0.95], 1, 0.75);
        r.box(d.c[0] - 0.75, d.c[1], d.c[2], 0.8, 0.08, 0.25, 0, [0.55, 0.65, 0.85], 0.8, 0.6);
        r.box(d.c[0] + 0.75, d.c[1], d.c[2], 0.8, 0.08, 0.25, 0, [0.55, 0.65, 0.85], 0.8, 0.6);
      } else if (d.type === 'sonic_trap') {
        r.box(d.c[0], d.c[1], d.c[2], 0.5, 0.22, 0.5, 0, [0.25, 0.70, 0.95], 0.8, 0.85);
      } else if (d.type === 'electric') {
        r.box(d.c[0], d.c[1] + 0.25, d.c[2], 0.7, 0.5, 0.7, 0, [0.4, 0.9, 1.0], 1, 0.35);
      } else if (d.type === 'decoy') {
        r.box(d.c[0], d.c[1], d.c[2], 0.6, 1.1, 0.4, 0, [0.4, 0.7, 1.0], 0.6, 0.45);
        r.box(d.c[0], d.c[1] + 0.75, d.c[2], 0.28, 0.28, 0.28, 0, [0.4, 0.7, 1.0], 0.6, 0.45);
      }
    }
  };

  /* 黑潮炸弹（炸药包）实体模型
   * 安放后：黑色机体 + 橙色绑带 + 面板 + 红色指示灯 + 天线。
   * 红灯闪烁频率随剩余时间加快（与音效节拍同步），越接近引爆越急。*/
  View.prototype.drawBomb = function (w) {
    var r = this.r, b = w.bomb;
    var fuse = (DF.RULES && DF.RULES.FUSE) || 50;
    var urgency = b.state === 'planted' ? 1 - Math.max(0, Math.min(1, b.timer / fuse)) : 0;
    var rate = 5 + urgency * 20;                       // 5Hz → 25Hz
    var blink = (Math.sin(w.time * rate) > (0.35 - urgency * 0.55)) ? 1 : 0.12;

    function kit(x, y, z, carried) {
      var body = [0.13, 0.14, 0.16], edge = [0.30, 0.31, 0.33];
      // 底座 / 机体
      r.box(x, y, z, 0.62, 0.22, 0.46, 0, body);
      r.box(x, y + 0.14, z, 0.56, 0.10, 0.42, 0, edge);
      // 两条橙色绑带
      r.box(x - 0.20, y + 0.02, z, 0.07, 0.24, 0.48, 0, [0.95, 0.52, 0.10]);
      r.box(x + 0.20, y + 0.02, z, 0.07, 0.24, 0.48, 0, [0.95, 0.52, 0.10]);
      // 前面板 + 数码管
      r.box(x, y + 0.02, z - 0.235, 0.30, 0.13, 0.02, 0, [0.05, 0.06, 0.07]);
      r.box(x, y + 0.02, z - 0.248, 0.20, 0.055, 0.012, 0, [1.0, 0.25, 0.12], 0.9);
      // 指示灯（安放后随倒计时急闪；掉落时保持常亮便于找到）
      r.box(x + 0.22, y + 0.21, z - 0.12, 0.09, 0.07, 0.09, 0,
        carried ? [1.0, 0.85, 0.2] : [1.0, 0.12, 0.08], carried ? 0.85 : blink);
      // 天线
      r.box(x - 0.24, y + 0.28, z + 0.14, 0.025, 0.26, 0.025, 0, [0.42, 0.43, 0.45]);
      // 提手
      r.box(x, y + 0.25, z + 0.02, 0.24, 0.04, 0.05, 0, [0.38, 0.39, 0.41]);
    }

    if (b.state === 'planted' && b.pos) {
      kit(b.pos[0], b.pos[1], b.pos[2], false);
      // 地面警示圈
      for (var a = 0; a < 10; a++) {
        var ang = a / 10 * 6.283;
        r.box(b.pos[0] + Math.cos(ang) * 1.1, 0.10, b.pos[2] + Math.sin(ang) * 1.1,
          0.16, 0.06, 0.16, 0, [1.0, 0.22, 0.08], blink * 0.55);
      }
    } else if (b.state === 'dropped' && b.pos) {
      kit(b.pos[0], b.pos[1], b.pos[2], true);
      // 黄色光柱，远处也能看见掉包位置
      r.box(b.pos[0], b.pos[1] + 1.0, b.pos[2], 0.08, 1.8, 0.08, 0, [1.0, 0.85, 0.2], 0.35);
    }
  };

  /* 第一人称手持炸药包（玩家持包时，左下角左手托着）
   * 以前只有第三人称模型背后挂个小方块，玩家自己全程看不见包。
   * 放在准星左下方、不遮挡视野；开镜 / 蓄力投掷时收起。*/
  View.prototype.drawBombViewmodel = function (w, p, cam) {
    var b = w.bomb;
    if (b.state !== 'carried' || b.carrier !== p) return;
    if (p.adsT > 0.5) return;                       // 开镜不挡瞄准
    // 切出道具（待机 / 蓄力）时一并收起，扔道具时画面前只留落点圆环
    if (w.previewThrow && typeof w.previewThrow === 'object') return;
    var r = this.r;
    var bob = Math.abs(Math.sin(w.time * 9)) * 0.012 * Math.min(1, Math.hypot(p.vel[0], p.vel[2]) / 4);
    var x = -0.42, y = -0.30 - bob, z = -0.72;
    // 左前臂 + 手
    r.box(x + 0.10, y - 0.20, z + 0.20, 0.11, 0.11, 0.34, 0, [0.62, 0.52, 0.44]);
    r.box(x, y - 0.07, z + 0.05, 0.16, 0.13, 0.16, 0, [0.62, 0.52, 0.44]);
    // 炸药包本体
    r.box(x, y + 0.06, z - 0.02, 0.34, 0.13, 0.26, 0, [0.13, 0.14, 0.16]);
    r.box(x, y + 0.13, z - 0.02, 0.31, 0.05, 0.24, 0, [0.30, 0.31, 0.33]);
    r.box(x - 0.11, y + 0.07, z - 0.02, 0.04, 0.14, 0.27, 0, [0.95, 0.52, 0.10]);
    r.box(x + 0.11, y + 0.07, z - 0.02, 0.04, 0.14, 0.27, 0, [0.95, 0.52, 0.10]);
    // 数码管（朝玩家）+ 常亮黄灯
    r.box(x, y + 0.07, z + 0.115, 0.17, 0.06, 0.012, 0, [1.0, 0.25, 0.12], 0.95);
    var pulse = (Math.sin(w.time * 4) > 0) ? 1 : 0.35;
    r.box(x + 0.13, y + 0.19, z - 0.06, 0.05, 0.04, 0.05, 0, [1.0, 0.85, 0.2], pulse);
  };

  /* --------------------------------------------------- 手持武器（视角模型） */
  View.prototype.drawViewmodel = function (w, p, cam) {
    var r = this.r;
    /* 【本轮改动】扔道具时「前面的大方块」= 仍画着的手持武器视角模型。
     * 切出道具（previewThrow 为对象，含待机 / 蓄力两态）时手里拿的是道具，
     * 不该再举着一把枪糊在画面前下方；只留 drawProjectiles 的落点圆环。
     * 用 w.previewThrow 判断而非 DF.game，模拟器 / 单文件版都成立。*/
    if (w.previewThrow && typeof w.previewThrow === 'object') return;
    var wp = p.weapons[p.slot];
    if (!wp) return;
    var sway = Math.sin(w.time * 9) * 0.006 * Math.min(1, Math.hypot(p.vel[0], p.vel[2]) / 4);
    var bob = Math.abs(Math.sin(w.time * 9)) * 0.010 * Math.min(1, Math.hypot(p.vel[0], p.vel[2]) / 4);
    var ads = p.adsT; // 0..1
    var reloadT = wp.reloading > 0 ? Math.sin(Math.min(1, wp.reloading / wp.reloadTime) * Math.PI) : 0;
    var baseX = M.lerp(0.30, 0.0, ads) + sway;
    var baseY = M.lerp(-0.26, -0.14, ads) - bob - reloadT * 0.16;
    var baseZ = M.lerp(-0.55, -0.42, ads);
    var rec = p.recoil;
    var pitchK = M.lerp(0.0, 0.0, ads);
    // 开镜时把枪身前段（枪管 / 瞄具凸起 / 前手）隐藏并整体下沉，
    // 否则这些几何体会堵在画面中央挡住敌人。
    var adsHide = ads > 0.5;
    if (adsHide) { baseY -= 0.10 * ads; baseZ += 0.10 * ads; }
    var col = [0.11, 0.12, 0.14], col2 = [0.18, 0.19, 0.21], accent = [0.55, 0.57, 0.60];
    var L = wp.def.tier === 'pistol' ? 0.30 : (wp.def.tier === 'special' ? 0.72 : 0.55);
    // 枪身
    r.box(baseX, baseY + 0.02 + rec * 1.4, baseZ - L * 0.35, 0.075, 0.10, L, 0, col);
    // 枪管（开镜时隐藏，避免挡住准心区域）
    if (!adsHide) r.box(baseX, baseY + 0.055 + rec * 1.6, baseZ - L * 0.95, 0.045, 0.045, L * 0.55, 0, col2);
    // 弹匣
    r.box(baseX, baseY - 0.13 - reloadT * 0.1, baseZ - L * 0.22, 0.06, 0.20, 0.10, 0, col2);
    // 握把
    r.box(baseX, baseY - 0.10, baseZ + 0.06, 0.06, 0.16, 0.09, 0, col);
    // 瞄具（开镜时整块隐藏 —— 用户反馈它会挡视线）
    if (!adsHide) {
      var sightCol = wp.att.sight === 'iron' ? [0.25, 0.25, 0.26] : [0.08, 0.09, 0.10];
      r.box(baseX, baseY + 0.11 + rec * 1.4, baseZ - L * 0.42, 0.05, 0.05, 0.14, 0, sightCol);
      if (wp.att.sight !== 'iron') r.box(baseX, baseY + 0.14 + rec * 1.4, baseZ - L * 0.42, 0.09, 0.03, 0.09, 0, [0.05, 0.06, 0.07]);
    }
    // 枪托
    r.box(baseX, baseY + 0.02, baseZ + 0.16, 0.07, 0.09, 0.22, 0, col2);
    // 手
    r.box(baseX - 0.01, baseY - 0.09, baseZ + 0.02, 0.10, 0.11, 0.12, 0, [0.62, 0.52, 0.44]);
    if (!adsHide) r.box(baseX + 0.02, baseY - 0.01, baseZ - L * 0.62, 0.09, 0.10, 0.12, 0, [0.62, 0.52, 0.44]);
    // 枪口焰
    if (wp.cooldown > (60 / wp.def.rpm) * 0.62) {
      var fl = (wp.cooldown / (60 / wp.def.rpm) - 0.62) / 0.38;
      if (!adsHide) r.box(baseX, baseY + 0.06 + rec, baseZ - L * 1.28, 0.16 * fl + 0.06, 0.16 * fl + 0.06, 0.20 * fl + 0.06, 0, [1.0, 0.85, 0.35], 1, 0.9);
    }
  };

  /* ------------------------------------------------------------ 主绘制 */

  /* 地图交互道具（官方：固定刷新的灭火器 / 燃气罐 / 油管） */
  View.prototype.drawProps = function (w) {
    var r = this.r;
    for (var i = 0; i < (w.props || []).length; i++) {
      var q = w.props[i];
      if (!q.alive) continue;
      var col = q.type === 'extinguisher' ? [0.85, 0.16, 0.12]
              : q.type === 'gas' ? [0.95, 0.72, 0.18] : [0.95, 0.48, 0.12];
      var h = q.type === 'oil' ? 1.4 : (q.type === 'gas' ? 0.95 : 1.0);
      r.box(q.x, q.y, q.z, q.r * 1.3, h, q.r * 1.3, 0, col, 0.35, 0.95);
      // 顶部标记（一眼能认出是可打爆的道具）
      r.box(q.x, q.y + h * 0.6, q.z, q.r * 1.5, 0.12, q.r * 1.5, 0, col, 1, 0.9);
    }
  };

  /* 飞行中的投掷物 + 直线弹道预览线（跟随准星，无下坠） */
  View.prototype.drawProjectiles = function (w) {
    var r = this.r, DF = window.DF;
    // --- 预览线：**仅长按蓄力时显示**，是一条随视角实时转动的直线
    // 待机（切出道具但没蓄力）不画任何线；按住 Q/E 或左键才画，
    // 蓄力越久轨迹实时变长，松开投出后立即收起。
    // 投掷类：从准星射出的直线弹道（撞墙最多反弹 2 次，画出折角）；非投掷类：青色方向指示线。
    var p = w.local;
    var pt = w.previewThrow;
    if (p && p.alive && DF && pt && typeof pt === 'object' && pt.holding) {
      var pts;
      if (pt.arc && DF.predictThrow) {
        pts = DF.predictThrow(w, p, pt.speed, pt.charge, pt.skill);
      } else {
        var eye0 = w.eyePos(p);
        var d0 = DF.M.dirFrom(p.yaw, p.pitch);
        var rv0 = w.raycast(eye0, d0, 14, p);
        var end0 = [eye0[0] + d0[0] * rv0.t, eye0[1] + d0[1] * rv0.t, eye0[2] + d0[2] * rv0.t];
        pts = [eye0];
        for (var si = 1; si <= 12; si++) {
          var k0 = si / 12;
          pts.push([eye0[0] + (end0[0] - eye0[0]) * k0,
                    eye0[1] + (end0[1] - eye0[1]) * k0,
                    eye0[2] + (end0[2] - eye0[2]) * k0]);
        }
      }
      /* 【本轮改动】只显示落点，不再画「前面的大方块」。
       * 根因：predictThrow 的第一个点在 eye+dir*0.6，旧版沿轨迹画
       * 0.18 半宽（边长 0.36m）的稀疏光点，第一个就在眼前 0.6 米处，
       * 投影几乎盖住准星；连续轨迹线同样从眼前拉出去挡住敌人。
       * 现在预览不画线、不画光点、不画落地指示淡点，只留地面落点圆环；
       * 手持武器 / 炸药包视角模型也在切出道具时收起，
       * 圆环仍随视角 / 蓄力实时移动，HUD 的「落点 N m · 反弹 N 次」照常。
       * 绿色 = 正常；青色 = 方向类；红色 = 已用完（用完时圆环变红作反馈）。*/
      var col = pt.ready ? (pt.lob ? [0.30, 1.0, 0.55] : [0.40, 0.85, 1.0])
                         : [1.0, 0.35, 0.30];
      var alpha = pt.ready ? 0.92 : 0.5;
      var e = pts[pts.length - 1];
      if (e) {
        for (var a = 0; a < 8; a++) {
          var ang = a / 8 * 6.283;
          r.box(e[0] + Math.cos(ang) * 0.85, 0.12, e[2] + Math.sin(ang) * 0.85,
            0.2, 0.12, 0.2, 0, col, 1, alpha);
        }
      }
    }
    // --- 飞行中的投掷物本体 + 拖尾 ---
    for (var j = 0; j < w.projectiles.length; j++) {
      var pr = w.projectiles[j];
      var pcol = pr.type === 'fire' ? [1.0, 0.45, 0.08]
              : pr.type === 'knife' ? [0.5, 0.9, 1.0]
              : pr.type === 'rocket' ? [1.0, 0.75, 0.2]
              : pr.type === 'c4' ? [0.95, 0.18, 0.18]
              : pr.type === 'smoke_grenade' ? [0.85, 0.92, 0.95]
              : pr.type === 'wire' ? [0.75, 0.72, 0.35]
              : pr.type === 'sonic_trap' ? [0.35, 0.75, 0.95]
              : pr.type === 'electric_arrow' ? [0.45, 0.9, 1.0]
              : pr.type === 'cover' ? [0.55, 0.55, 0.50] : [0.95, 0.85, 0.35];
      // 拖尾：连成一条笔直的直线
      if (pr.trail && pr.trail.length > 1) {
        for (var k = 1; k < pr.trail.length; k += 2) {
          var tp = pr.trail[k];
          var fade = k / pr.trail.length;
          r.box(tp[0], tp[1], tp[2], 0.07, 0.07, 0.07, 0, pcol, 0.85, 0.10 + 0.30 * fade);
        }
      }
      // 本体（发光小球）；磁吸炸弹吸附后画成闪烁的贴墙炸弹
      if (pr.stuck && pr.type === 'c4') {
        var blink = (Math.sin(w.time * 14) > 0) ? 1 : 0.15;
        r.box(pr.pos[0], pr.pos[1], pr.pos[2], 0.38, 0.24, 0.38, 0, [0.18, 0.18, 0.20], 0, 1);
        r.box(pr.pos[0], pr.pos[1] + 0.16, pr.pos[2], 0.12, 0.10, 0.12, 0, [1, 0.1, 0.1], blink, 1);
      } else {
        /* 弹体缩小：刚脱手时就在眼前，0.34 半宽 + 0.55 发光晕会糊住视野。
         * 仍保留可见飞行体（「东西真的抛出去」），只是不再是大方块。*/
        r.box(pr.pos[0], pr.pos[1], pr.pos[2], 0.18, 0.18, 0.18, 0, pcol, 1, 0.95);
        r.box(pr.pos[0], pr.pos[1], pr.pos[2], 0.30, 0.30, 0.30, 0, pcol, 0.8, 0.22);
      }
    }
    // --- 炸后残留的轨迹线（arc 特效）---
    for (var f = 0; f < w.fx.length; f++) {
      var fx = w.fx[f];
      if (fx.type !== 'arc' || !fx.pts) continue;
      var al = fx.life / fx.max;
      for (var m = 0; m < fx.pts.length; m += 3) {
        var ap = fx.pts[m];
        r.box(ap[0], ap[1], ap[2], 0.12, 0.12, 0.12, 0, [1.0, 0.72, 0.25], 0.9, 0.5 * al);
      }
    }
  };

  View.prototype.draw = function (w, match, cam) {
    var r = this.r;
    r.begin(cam.pos, cam.yaw, cam.pitch, cam.fov);

    // 角色
    for (var i = 0; i < w.players.length; i++) {
      var p = w.players[i];
      if (!p.alive || p === w.local) continue;
      this.drawPlayer(w, p, w.local);
    }
    // 尸体
    for (var c = 0; c < w.corpses.length; c++) this.drawCorpse(w.corpses[c]);
    this.drawDeploy(w);
    this.drawDrones(w);
    this.drawBomb(w);
    this.drawFx(w);
    this.drawProps(w);
    this.drawProjectiles(w);

    // 曳光 / 标记线
    r.beginLines();
    for (var f = 0; f < w.fx.length; f++) {
      var fx = w.fx[f];
      if (fx.type === 'tracer') r.line(fx.from, fx.to, fx.team === 'atk' ? [1.0, 0.75, 0.35] : [0.6, 0.9, 1.0]);
    }
    r.endLines(0.9);

    // 穿墙标记：队友 / 被标记的敌人 / 炸弹
    var gl = r.gl;
    gl.disable(gl.DEPTH_TEST);
    for (var q = 0; q < w.players.length; q++) {
      var pl = w.players[q];
      if (!pl.alive || pl === w.local) continue;
      var isAlly = pl.side === w.local.side;
      if (isAlly) {
        var mk = TEAM_COL[pl.side === 0 ? 0 : 1];
        r.box(pl.pos[0], pl.pos[1] + 2.25, pl.pos[2], 0.22, 0.22, 0.22, 0.78, mk, 1, 0.85);
        if (w.bomb.carrier === pl) r.box(pl.pos[0], pl.pos[1] + 2.6, pl.pos[2], 0.3, 0.3, 0.3, 0.78, [1.0, 0.3, 0.1], 1, 0.9);
      } else if (pl.marked > 0) {
        r.box(pl.pos[0], pl.pos[1] + 2.15, pl.pos[2], 0.26, 0.26, 0.26, 0.78, [1.0, 0.25, 0.25], 1, 0.9);
      }
    }
    if (w.bomb.state === 'planted' && w.bomb.pos) {
      r.box(w.bomb.pos[0], w.bomb.pos[1] + 2.6, w.bomb.pos[2], 0.45, 0.45, 0.45, 0.78, [1.0, 0.2, 0.1], 1, 0.95);
    }
    gl.enable(gl.DEPTH_TEST);

    // 手持武器 + 手持炸药包（同一个视模型投影里画）
    if (w.local && w.local.alive) {
      r.beginViewmodel();
      this.drawViewmodel(w, w.local, cam);
      this.drawBombViewmodel(w, w.local, cam);
      r.endViewmodel();
    }
  };

  DF.View = View;
  DF.TEAM_COL = TEAM_COL;
})(window);
