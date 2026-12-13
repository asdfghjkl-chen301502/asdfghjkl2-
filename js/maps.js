/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  maps.js
 *  三张官方爆破地图：航天中转站 / 蓝水屋电站 / 萨米尔山庄
 *
 *  布局依据（公开资料）：
 *  · 航天中转站：经典三路爆破布局（左路 / 中路 / 右路），中区主建筑贯通 A、B 两区，
 *    交火距离大多 35 米以内，主打巷战拉扯。
 *  · 蓝水屋电站：无中区设计，依靠检修管道与滑索形成多层立体空间，更适合迂回偷袭。
 *  · 萨米尔山庄：多变战术路线，多处动态机关与可破坏墙体，爆炸物远距离引爆可撕开新路线。
 *  说明：官方未公开精确平面图，以下为按上述官方结构描述还原的布局。
 *  导航网格由碰撞体自动生成（见 nav.js），不手写路点。
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});

  var C = {
    ground: [0.18, 0.20, 0.23],
    conc: [0.36, 0.38, 0.42],
    conc2: [0.28, 0.30, 0.34],
    metal: [0.24, 0.27, 0.31],
    crate: [0.44, 0.34, 0.20],
    container: [0.25, 0.35, 0.32],
    accent: [0.78, 0.42, 0.10],
    hazard: [0.82, 0.64, 0.10],
    dark: [0.13, 0.15, 0.18],
    plat: [0.20, 0.23, 0.26],
    pipe: [0.29, 0.32, 0.36],
    siteA: [0.13, 0.60, 0.68],
    siteB: [0.80, 0.40, 0.10]
  };

  /* -------------------------------------------------------------- 建造器 */
  function Builder() { this.S = []; this.D = []; }
  // 实心盒（参与碰撞 + 渲染）：[x0,z0]-[x1,z1] 矩形，底高 y0，高度 h
  Builder.prototype.rect = function (x0, z0, x1, z1, h, y0, col, tag) {
    /* 【穿墙根因】modPlatform 在 dir=-1 时会传入 z1>z2 之类反序坐标，
     * 旧版直接算 (z1-z0)/2 → **负半宽**。负半宽实体在 overlap 里让
     * 「|Δ| < aH+bH」阈值变小甚至为负，碰撞永远判不中；rayAABB 也画反；
     * 渲染出反尺寸盒子。玩家/子弹/手雷从这些「幽灵墙」直接穿过去。
     * 实测三图共 8 个负半宽实体（航天 4 / 萨米尔 4），全部来自高台模块。
     * 这里统一归一化，并保证半宽至少 0.02，杜绝一切反序/退化输入。*/
    var xa = Math.min(x0, x1), xb = Math.max(x0, x1);
    var za = Math.min(z0, z1), zb = Math.max(z0, z1);
    var hh = Math.max(0.02, h);
    var s = {
      c: [(xa + xb) / 2, (y0 || 0) + hh / 2, (za + zb) / 2],
      h: [Math.max(0.02, (xb - xa) / 2), hh / 2, Math.max(0.02, (zb - za) / 2)],
      col: col || C.conc, tag: tag || ''
    };
    this.S.push(s); return s;
  };
  Builder.prototype.decor = function (cx, cy, cz, w, h, d, col) { this.D.push({ c: [cx, cy, cz], s: [w, h, d], col: col }); };
  Builder.prototype.crate = function (x, z, s, y0, col) { return this.rect(x - s / 2, z - s / 2, x + s / 2, z + s / 2, s, y0 || 0, col || C.crate, 'cover'); };
  // 逐级台阶：从 (x0,z0) 沿 dirZ 方向，steps 级，每级高 rise 深 run
  Builder.prototype.stairs = function (x0, z0, w, dirZ, steps, rise, run, col) {
    for (var i = 0; i < steps; i++) {
      var za = z0 + dirZ * i * run, zb = za + run;
      this.rect(x0 - w / 2, Math.min(za, zb), x0 + w / 2, Math.max(za, zb), rise * (i + 1), 0, col || C.plat, 'step');
    }
    return { x0: x0 - w / 2, x1: x0 + w / 2, z0: Math.min(z0, z0 + dirZ * steps * run), z1: Math.max(z0, z0 + dirZ * steps * run), top: rise * steps };
  };

  /* 统一缩放：地图内容按官方「交火距离 35 米以内」的标准整体放大。
   * 官方未公开精确平面图，此处以 1.5 倍还原更接近真实爆破图的转点距离
   * （A/B 包点间距、出生点到包点距离随之拉开）。
   */

  /* ============================================================ 复杂化层
   * 设计原则（上一版是 hash 随机撒点，视觉杂乱，本版重做）：
   *   ① 对称：左右镜像布置，符合爆破图的对称美学
   *   ② 成组：每个「模块」是一组有战术功能的墙体，不是零散小箱
   *   ③ 留白：模块之间等间距，中轴与外路保留清晰通道
   *   ④ 统一：同类结构用同一配色与尺寸，不加花哨装饰
   * 硬约束：中轴 |x|<7 净空、包点/出生区留空、不与已有碰撞体重叠。
   */
  function complexify(b, meta) {
    var W = meta.bounds.x, Z = meta.bounds.z;
    var sites = meta.sites, spawns = meta.spawns;
    var keepOut = [];
    for (var sk in sites) keepOut.push([sites[sk].p[0], sites[sk].p[2], 9]);
    for (var tk in spawns) spawns[tk].forEach(function (a) { keepOut.push([a[0], a[1], 6]); });

    function canPlace(cx, cz, hw, hd) {
      if (Math.abs(cx) - hw < 7) return false;                 // 中轴主通道净空
      if (Math.abs(cx) + hw > W - 2.5) return false;
      if (Math.abs(cz) + hd > Z - 2.5) return false;
      for (var i = 0; i < keepOut.length; i++) {
        var q = keepOut[i];
        var dx = Math.max(Math.abs(cx - q[0]) - hw, 0);
        var dz = Math.max(Math.abs(cz - q[1]) - hd, 0);
        if (Math.hypot(dx, dz) < q[2]) return false;
      }
      for (var j = 0; j < b.S.length; j++) {
        var so = b.S[j];
        if (so.tag === 'ground' || so.tag === 'wall') continue;
        if (Math.abs(cx - so.c[0]) < hw + so.h[0] + 0.9 &&
            Math.abs(cz - so.c[2]) < hd + so.h[2] + 0.9) return false;
      }
      return true;
    }

    var stat = { modules: 0, boxes: 0, platforms: 0 };
    function wall(cx, cz, w, d, h, col) {
      if (!canPlace(cx, cz, w / 2, d / 2)) return false;
      b.rect(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, h, 0, col, 'cover');
      stat.boxes++;
      return true;
    }
    function crate(cx, cz, s) {
      if (!canPlace(cx, cz, s / 2, s / 2)) return false;
      b.crate(cx, cz, s);
      stat.boxes++;
      return true;
    }

    /* ---- 模块库（全部按「组」定义，尺寸统一）---- */
    // 掩体对：两道平行长墙，中间留 3.4m 可穿行的缝，构成干净的对枪走廊
    function modPair(sx, sz) {
      var a = wall(sx, sz - 2.9, 5.6, 1.5, 2.5, C.container);
      var c = wall(sx, sz + 2.9, 5.6, 1.5, 2.5, C.container);
      if (a || c) stat.modules++;
    }
    // L 形拐角：一长一短两道墙，形成可架枪的直角
    function modCorner(sx, sz) {
      var a = wall(sx - 1.6, sz, 3.2, 1.5, 2.8, C.container);
      var c = wall(sx + 2.1, sz - 2.0, 1.5, 5.5, 2.8, C.container);
      if (a || c) stat.modules++;
    }
    // 箱阵：2×2 等距矮箱，整齐不散乱（可蹲躲、能跳上）
    function modCrates(sx, sz) {
      var n = 0;
      for (var dx = -1; dx <= 1; dx += 2) {
        for (var dz = -1; dz <= 1; dz += 2) {
          if (crate(sx + dx * 2.1, sz + dz * 2.1, 1.6)) n++;
        }
      }
      if (n) stat.modules++;
    }
    // 高台：两级台阶 + 平台，固定朝向，构成可上的立体点位
    function modPlatform(sx, sz) {
      var dir = sz > 0 ? -1 : 1;             // 平台一律朝向地图中心，左右对称
      if (!canPlace(sx, sz, 2.6, 3.2)) return;
      b.rect(sx - 1.7, sz - 1.7, sx + 1.7, sz + 1.7, 0.8, 0, C.plat, 'step');
      b.rect(sx - 1.7, sz + dir * 1.7, sx + 1.7, sz + dir * 2.7, 1.6, 0, C.plat, 'step');
      b.rect(sx - 2.5, sz + dir * 2.7, sx + 2.5, sz + dir * 4.5, 2.4, 0, C.plat, 'platform');
      b.decor(sx, 2.5, sz + dir * 3.6, 5.0, 0.12, 1.8, C.accent);
      stat.boxes += 3; stat.platforms++; stat.modules++;
    }

    /* ---- 槽位表：沿 z 等间距分带，左右镜像 ----
     * 外侧带 x≈±0.87W 走「外路街道」，内侧带 x≈±0.60W 走南北横向段。
     * 类型按带交替，形成节奏感，而不是随机拼贴。 */
    var slots;
    if (meta.id === 'power') {
      /* 蓝水屋的地面已被发电机组 + 东西高空栈道占满，硬塞地面掩体只会更乱。
       * 改为在两条栈道顶面（y=5.6）沿 z 等间距补一列矮掩体：
       * 不占地面、不堵路，左右镜像，形成整齐的「栈道掩体阵列」。*/
      slots = [];
      var catZ = [10, 0, -10, -20];
      for (var ci = 0; ci < catZ.length; ci++) {
        for (var sd = -1; sd <= 1; sd += 2) {
          var px = sd * 33;                    // 东西栈道中心 x∈[-37,-29]/[29,37]
          // 半身高：官方 S12 降低掩体高度，提供半身对枪体验
          b.rect(px - 1.1, catZ[ci] - 1.1, px + 1.1, catZ[ci] + 1.1,
            1.0, 5.6, C.container, 'cover');
          stat.boxes++;
        }
      }
      stat.modules = catZ.length * 2;
    } else {
      /* S12「微光」官方专项调整：减少掩体数量、优化包点结构、减少头皮位。
       * 外侧带由 6 组收敛为 3 组等距双掩体墙，只留 1 组拐角 + 1 组高台做变化，
       * 视觉更干净、排点负担更小，同时保留左右镜像的秩序感。*/
      slots = [
        [0.87,  0.58, 'pair'],
        [0.87,  0.10, 'corner'],
        [0.87, -0.38, 'pair'],
        [0.50,  0.76, 'platform']
      ];
    }
    for (var si = 0; si < slots.length; si++) {
      var sl = slots[si];
      var ax = sl[0] * W, az = sl[1] * Z, ty = sl[2];
      for (var side = -1; side <= 1; side += 2) {
        var sx = side * ax;
        if (ty === 'pair') modPair(sx, az);
        else if (ty === 'corner') modCorner(sx, az);
        else if (ty === 'crates') modCrates(sx, az);
        else if (ty === 'platform') modPlatform(sx, az);
      }
    }

    // 点位名与新结构对齐（去掉上一版含糊的「掩体群」叫法）
    var extraZones = [
      { name: '西侧外路', x: -W * 0.87, z: Z * 0.24, r: 6 },
      { name: '东侧外路', x: W * 0.87, z: Z * 0.24, r: 6 },
      { name: '西前段掩体走廊', x: -W * 0.87, z: Z * 0.58, r: 6 },
      { name: '东前段掩体走廊', x: W * 0.87, z: Z * 0.58, r: 6 },
      { name: '西后段拐角', x: -W * 0.87, z: -Z * 0.44, r: 6 },
      { name: '东后段拐角', x: W * 0.87, z: -Z * 0.44, r: 6 }
    ];
    meta.zones = (meta.zones || []).concat(extraZones);
    meta.complexity = { modules: stat.modules, boxes: stat.boxes, platforms: stat.platforms };
  }

  /* ================================================== 官方结构细节层
   * 依据 2026-09-29 / 09-30 官方三张地图介绍视频 + 10~11 月/S12 平衡性调整。
   * 只补官方**点名**的结构与交互道具，不再自行堆随机掩体：
   *   · 航天：中路桥、B 区两层（一楼检修通道 / 二楼控制室 / 楼梯 / 二楼闸门）、
   *          A 区更衣室贯通中路、A 通砖墙、中路两处固定灭火器
   *   · 电站：无中区、滑索 + 检修管道、半身高掩体、A 大分岔路 /
   *          B 区运输一二三通、B 通燃气罐、中路油管、A/B 大墙灭火器
   *   · 山庄：中央庭院、展览厅、旋转楼梯、A 区后侧二楼平台、
   *          B 区三条通路与前厅投掷窗口、灭火器、B 包侧石砖墙
   */
  function addOfficialDetails(b, meta) {
    var props = [];
    function extinguisher(x, z, name) {
      props.push({ type: 'extinguisher', x: x, z: z, y: 0.55, r: 0.42, hp: 30, name: name });
    }
    function gas(x, z, name) {
      props.push({ type: 'gas', x: x, z: z, y: 0.5, r: 0.46, hp: 30, name: name });
    }
    function oilPipe(x, z, name) {
      props.push({ type: 'oil', x: x, z: z, y: 1.0, r: 0.55, hp: 45, name: name });
    }
    function plat(x0, z0, x1, z1, y0, h, name) {
      b.rect(x0, z0, x1, z1, h, y0, C.plat, 'plat');
      b.decor((x0 + x1) / 2, y0 + h + 0.06, (z0 + z1) / 2, x1 - x0, 0.12, z1 - z0, C.accent);
      if (name) meta.zones.push({ name: name, x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: 6 });
    }

    if (meta.id === 'station') {
      // 中路桥（官方：中路桥 / 桥下可绕后到守方区域）
      plat(-4, -30, 4, -25, 3.1, 0.5, '中路桥');
      b.stairs(-5.6, -20, 2.4, -1, 7, 0.45, 0.7, C.plat);   // 引桥楼梯贴中路左侧，不占中轴
      // B 区两层：二楼控制室（连通中路）+ 楼梯 + 二楼闸门（贯通发电区与中路桥）
      plat(9, -33, 21, -27, 3.4, 0.5, 'B区二楼控制室');
      b.stairs(24, -26, 3.0, -1, 8, 0.43, 0.7, C.plat);
      plat(17, -42, 21, -38, 3.4, 0.5, 'B区二楼闸门');
      b.rect(20, -38, 22, -33, 0.5, 3.4, C.pipe, 'rail');   // 闸门护栏
      // A 区更衣室贯通中路（官方：更衣室贯通中路，要小心突袭）
      b.rect(-19, -28, -13, -26, 1.4, 0, C.container, 'cover');  // 半高：不留头皮位
      // A 通正面砖墙：官方「航天中转站 A 通正面砖墙」可炸开新路线
      b.rect(-32, -24, -29, -20, 4.0, 0, C.crate, 'breakable');
      // 固定灭火器（官方：中路前往 A 点的墙上 / 中路侧边木箱点位）
      extinguisher(-9, -10, '中路A小墙灭火器');
      extinguisher(4, 8, '中路侧边木箱灭火器');
      meta.zones.push({ name: 'A通砖墙', x: -30, z: -22, r: 6 });
      meta.zones.push({ name: 'B区发电区', x: 31, z: -41, r: 6 });
      meta.desc += ' 含中路桥、B区两层控制室与二楼闸门、A通可破坏砖墙、中路固定灭火器。';

    } else if (meta.id === 'power') {
      // A 大分岔路 / B 区运输一二三通：用整齐的导流墙勾出路线（不封死）
      b.rect(-38, 18, -35, 22, 2.4, 0, C.container, 'cover');
      b.rect(35, 14, 38, 18, 2.4, 0, C.container, 'cover');
      b.rect(35, 4, 38, 8, 2.4, 0, C.container, 'cover');
      b.rect(35, -6, 38, -2, 2.4, 0, C.container, 'cover');
      // B 区前厅投掷窗口（S12：新增道具投掷窗口，帮助攻方发起进攻节奏）
      b.rect(29, -33, 34, -32, 1.2, 0, C.metal, 'cover');
      // 庭院破墙（官方攻略：蓝水屋庭院那面破墙可炸开）
      b.rect(-31, -32, -28, -29, 3.6, 0, C.crate, 'breakable');
      // 检修管道口标识（官方：滑索 + 检修管道隐蔽转点）
      // 只用装饰标记，不加实心盒——原栈道顶面就是 5.6m，再叠一层会压住滑索落点
      b.decor(-33, 5.75, 14, 7.5, 0.1, 3.6, C.accent);
      meta.zones.push({ name: '哈夫克检修管道', x: -33, z: 14, r: 6 });
      // 交互道具：A/B 大墙灭火器、B 通燃气罐、中路油管（打爆生成火墙）
      extinguisher(-36, 20, 'A大墙灭火器');
      extinguisher(36, 20, 'B大墙灭火器');
      gas(30, -12, 'B通燃气罐');
      oilPipe(0, 32, '中路油管');
      meta.zones.push({ name: 'B通燃气罐', x: 30, z: -12, r: 5 });
      meta.zones.push({ name: '中路油管', x: 0, z: 32, r: 5 });
      meta.desc += ' 无中区，滑索与检修管道立体转点；掩体已按 S12 降为半身高；含燃气罐与中路油管。';

    } else if (meta.id === 'manor') {
      // 中央庭院无掩体平台 + 旋转楼梯（官方：从中区走廊走出是无掩体平台 / 旋转楼梯）
      plat(-4, -22, 4, -18, 0.0, 0.35, '中区庭院平台');
      b.stairs(7.5, -14, 2.4, -1, 7, 0.44, 0.6, C.plat);   // 贴东侧，不占中轴
      plat(6, -20, 10, -16, 2.8, 0.45, '旋转楼梯平台');
      // 展览厅（官方：开阔室内空间，展柜掩体）+ B 区二楼展馆入口
      plat(20, 4, 30, 14, 3.2, 0.5, 'B区二楼展馆');
      b.stairs(24, 18, 3.0, -1, 7, 0.45, 0.7, C.plat);
      b.rect(21, 8, 23, 10, 1.6, 3.7, C.container, 'cover');   // 展柜
      b.rect(27, 8, 29, 10, 1.6, 3.7, C.container, 'cover');
      // A 区后侧二楼平台（官方：可架住 A 区前廊）
      plat(-38, -34, -30, -29, 3.2, 0.5, 'A区后侧二楼平台');
      b.stairs(-34, -24, 3.0, -1, 7, 0.45, 0.7, C.plat);
      // B 区前厅投掷窗口（S12）
      b.rect(24, -30, 29, -29, 1.1, 0, C.metal, 'cover');
      // B 包侧边石砖墙（官方：爆炸物炸开形成新进攻路线）
      b.rect(36, -38, 39, -34, 3.8, 0, C.crate, 'breakable');
      // 中路靠 A 小道的可破坏土墙
      b.rect(-12, -16, -9, -13, 3.4, 0, C.crate, 'breakable');
      // 灭火器：A 区前廊拐角、中区庭院往 B 区楼梯口、B 包喷漆左边
      extinguisher(-26, -28, 'A区前廊灭火器');
      extinguisher(8, -14, '中区庭院灭火器');
      extinguisher(26, -36, 'B包喷漆灭火器');
      gas(22, -20, '山庄燃气罐');
      // 官方出生点名
      meta.zones.push({ name: '哈夫克泳池', x: 0, z: -45, r: 8 });
      meta.zones.push({ name: '阿萨拉庭院后门', x: 0, z: 42, r: 9 });
      meta.zones.push({ name: '展览厅', x: 25, z: 9, r: 7 });
      meta.zones.push({ name: 'B区前厅', x: 27, z: -30, r: 6 });
      meta.desc += ' 中央庭院 / 展览厅 / 旋转楼梯 / A区二楼平台 / B区三通路；含灭火器与可破坏石砖墙。';
    }
    meta.props = props;
  }

  /* ==================================================== 官方地图尺度/比例
   * 官方口径（2026-07 首测 ~ 2026-09 官方地图介绍 ~ S12 微光）：
   *   · 三张图都是「小地图」：百科明确「5v5 小地图竞技爆破玩法」「两张地图面积均偏小」
   *   · 航天中转站**最小**：「整体尺寸大幅缩小、路线距离极短」「出门丢完道具 10 秒内
   *     正面交火」「从警家跑到匪家走 A 小最快 10 秒、大部分 15 秒」「三线转点十几秒」
   *   · 蓝水屋电站**最大**：「地图稍微大一些，这样才有爆破的博弈感」「三张里偏大的」
   *     「开阔区域更多」「部分点位接近 35 米上限」
   *   · 萨米尔山庄**居中**：室内战斗、中央庭院、35 米以内、路线四通八达
   *
   * 缩放只作用于**平面** (x,z)，高度 (y) 与角色尺寸保持不变
   * （避免台阶/攀爬逻辑失效、建筑不会跟着变矮）。
   *
   * 【用户要求：地图扩大两倍】在「按官方比例重做」的基准上，平面长宽各 ×2，
   * 即 k 从 0.72/0.80/0.92 → 1.44/1.60/1.84，面积变成原来的 4 倍。
   * 所有依赖绝对米数的量必须同步 ×2，否则 AI 会在大图上变瞎、道具扔不到对面：
   *   · VIEW_CAP（发现距离 / 听觉半径 / 购买阶段出生区半径）：×2
   *   · throwMax（投掷射程上限）：**按用户要求恢复固定 95m，不随地图翻倍**
   *   · mapSc()（AI 站位、交火、前压距离）由 mapScale 自动推导，天然跟着 ×2
   *   · 射线最大距离、枪声衰减参考距离：见 game.js / core.js
   *
   * 相对面积比例保持 1.00 : 1.24 : 1.49（航天最小、山庄居中、电站最大）。
   */
  var MAP_SCALE = { station: 1.44, manor: 1.60, power: 1.84 };   // ← 基准 ×2
  // AI 发现距离按图封顶；原值 38/42/48 是按小图定的，地图翻倍后同步 ×2
  var VIEW_CAP  = { station: 76, manor: 84, power: 96 };          // ← 基准 ×2
  /* 端点安全化：把滑索起/落点推到实体外侧。
   * 平面 ×2 后实体被拉长，原先贴着台阶设计的端点可能正好落进台阶里
   * （实测蓝水屋西侧滑索起点嵌进 step）。纯 AABB，不依赖导航模块，
   * 因为 maps.js 在 nav.js 之前加载。*/
  function unstickPoint(solids, pt) {
    var R = 0.42;                       // 与 playerBox 半宽一致
    // 阈值与 World.blocked 完全同口径：玩家脚底 = pt[1]+0.2，忽略 top <= 脚底+0.02
    function free(x, z) {
      for (var i = 0; i < solids.length; i++) {
        var s2 = solids[i];
        if (s2.tag === 'ground') continue;
        if (s2.c[1] + s2.h[1] <= pt[1] + 0.22) continue;   // 脚下 = 地板/平台
        if (s2.c[1] - s2.h[1] > pt[1] + 2.0) continue;     // 头顶以上
        if (Math.abs(x - s2.c[0]) < R + s2.h[0] &&
            Math.abs(z - s2.c[2]) < R + s2.h[2]) return false;
      }
      return true;
    }
    if (free(pt[0], pt[2])) return pt;
    /* 不用「沿最短轴推」—— 放大后的宽掩体旁边常有多个实体，
     * 推出去又会被相邻实体推回来，实测来回震荡 12 次仍回原位。
     * 改成从原点的同心圆上找**最近的干净点**，单调、不会震荡。*/
    for (var r = 0.6; r <= 10; r += 0.4) {
      var best = null, bestD = 1e9;
      for (var a = 0; a < 32; a++) {
        var ang = a / 32 * 6.283;
        var x = pt[0] + Math.cos(ang) * r, z = pt[2] + Math.sin(ang) * r;
        if (!free(x, z)) continue;
        var d = r;
        if (d < bestD) { bestD = d; best = [x, z]; }
      }
      if (best) { pt[0] = best[0]; pt[2] = best[1]; return pt; }   // best = [x, z]
    }
    return pt;
  }

  function finish(b, meta) {
    complexify(b, meta);          // 有序对称掩体（未缩放坐标）
    addOfficialDetails(b, meta);  // 官方点名结构 + 交互道具（未缩放坐标）
    var k = meta.scale || MAP_SCALE[meta.id] || 0.8;
    if (k !== 1) {
      b.S.forEach(function (s) {
        s.c[0] *= k; s.c[2] *= k; s.h[0] *= k; s.h[2] *= k;
      });
      b.D.forEach(function (d) { d.c[0] *= k; d.c[2] *= k; d.s[0] *= k; d.s[2] *= k; });
      if (meta.sites) for (var id in meta.sites) {
        var st = meta.sites[id];
        st.p = [st.p[0] * k, st.p[1], st.p[2] * k];
        st.r *= k;
      }
      if (meta.spawns) for (var t in meta.spawns) {
        meta.spawns[t] = meta.spawns[t].map(function (a) { return [a[0] * k, a[1] * k]; });
      }
      if (meta.zones) meta.zones.forEach(function (z) { z.x *= k; z.z *= k; z.r *= k; });
      if (meta.atkHint) meta.atkHint = meta.atkHint.map(function (a) { return [a[0] * k, a[1] * k]; });
      if (meta.defHint) meta.defHint = meta.defHint.map(function (a) { return [a[0] * k, a[1] * k]; });
      if (meta.stairsZones) meta.stairsZones.forEach(function (z) { if (z.x !== undefined) { z.x *= k; z.z *= k; } });
      if (meta.zips) meta.zips.forEach(function (z) {
        z.a = [z.a[0] * k, z.a[1], z.a[2] * k];
        z.b = [z.b[0] * k, z.b[1], z.b[2] * k];
        [z.a, z.b].forEach(function (pt) { unstickPoint(b.S, pt); });
      });
      if (meta.props) meta.props.forEach(function (pp) { pp.x *= k; pp.z *= k; pp.r *= k; });
      meta.bounds = { x: meta.bounds.x * k, z: meta.bounds.z * k };
    }
    var BX = meta.bounds.x * 2, BZ = meta.bounds.z * 2;
    meta.mapScale  = k;
    meta.viewCap   = VIEW_CAP[meta.id] || 42;
    meta.diag      = Math.hypot(BX, BZ);
    /* 【投掷物改回来】上限固定 95m，不再随地图尺寸放大。
     * 地图扩大两倍那一版把上限提到 165–190m、满蓄力实测 174–196m，
     * 手雷能飞半张图，明显不真实。按用户要求恢复到扩大前的射程。
     * 代价：蓝水屋 A–B 相距 118m，满蓄力跨不过去了（航天 75m 仍可跨）。*/
    meta.throwMax  = 95;
    meta.area      = Math.round(BX * BZ);
    meta.solids = b.S; meta.decor = b.D;
    return meta;
  }

  /* ============================================================ 航天中转站 */
  function buildStation() {
    var b = new Builder();
    var W = 42, Z = 48;

    // 地面 + 外围墙
    b.rect(-W - 2, -Z - 2, W + 2, Z + 2, 1, -1, C.ground, 'ground');
    b.rect(-W - 2, -Z - 2, W + 2, -Z, 7, 0, C.conc2, 'wall');
    b.rect(-W - 2, Z, W + 2, Z + 2, 7, 0, C.conc2, 'wall');
    b.rect(-W - 2, -Z, -W, Z, 7, 0, C.conc2, 'wall');
    b.rect(W, -Z, W + 2, Z, 7, 0, C.conc2, 'wall');

    // 中央两大块：分隔左路 / 中路 / 右路
    b.rect(-30, -30, -7, 30, 6.5, 0, C.conc, 'block');
    b.rect(7, -30, 30, 30, 6.5, 0, C.conc, 'block');
    b.rect(-28, 12, -20, 18, 3, 0, C.container, 'cover');
    b.rect(-28, -16, -21, -9, 3, 0, C.container, 'cover');
    b.rect(20, 12, 28, 18, 3, 0, C.container, 'cover');
    b.rect(21, -16, 28, -9, 3, 0, C.container, 'cover');

    // 攻方出生区隔墙（留三个出口）
    b.rect(-14, 34, -11, 36, 4, 0, C.conc2, 'wall');
    b.rect(11, 34, 14, 36, 4, 0, C.conc2, 'wall');
    b.rect(-10, 34, -4, 36, 4, 0, C.conc2, 'wall');
    b.rect(4, 34, 10, 36, 4, 0, C.conc2, 'wall');

    // 三条路上的掩体
    b.crate(-35, 24, 1.6); b.crate(-33, 6, 1.8); b.crate(-36, -10, 1.6); b.crate(-33, -22, 1.8);
    b.crate(35, 24, 1.6); b.crate(33, 6, 1.8); b.crate(36, -10, 1.6); b.crate(33, -22, 1.8);
    b.rect(-4, 18, 4, 20, 2.2, 0, C.crate, 'cover');
    b.rect(-4, -2, 4, 0, 2.2, 0, C.crate, 'cover');
    b.rect(-4, -18, 4, -16, 2.2, 0, C.crate, 'cover');
    b.rect(-6, 26, -2, 28, 4.5, 0, C.metal, 'cover');
    b.rect(2, 26, 6, 28, 4.5, 0, C.metal, 'cover');

    // 北侧横向通路 z[-40,-30]：中区主建筑 x[-10,10] z[-40,-33]
    b.rect(-10, -40, 10, -33, 6.5, 0, C.conc, 'block');
    b.decor(0, 7.2, -36.5, 20, 1.2, 7, C.accent);

    // A 区掩体
    b.rect(-39, -39, -35, -36, 2.4, 0, C.container, 'cover');
    b.rect(-31, -33, -27, -31, 2.4, 0, C.container, 'cover');
    b.crate(-20, -37, 1.8); b.crate(-15, -34.5, 1.6);
    b.rect(-39, -31, -35, -29, 2.0, 0, C.crate, 'cover');
    // B 区掩体
    b.rect(35, -39, 39, -36, 2.4, 0, C.container, 'cover');
    b.rect(27, -33, 31, -31, 2.4, 0, C.container, 'cover');
    b.crate(20, -37, 1.8); b.crate(15, -34.5, 1.6);
    b.rect(35, -31, 39, -29, 2.0, 0, C.crate, 'cover');

    // 守方出生区（北通路）隔断
    b.rect(-7, -44, -3, -41, 4, 0, C.conc2, 'wall');
    b.rect(3, -44, 7, -41, 4, 0, C.conc2, 'wall');

    // 包点标记
    b.decor(-26, 0.04, -36, 9, 0.08, 9, C.siteA);
    b.decor(26, 0.04, -36, 9, 0.08, 9, C.siteB);
    b.decor(-26, 1.7, -36, 0.45, 3.4, 0.45, C.siteA);
    b.decor(26, 1.7, -36, 0.45, 3.4, 0.45, C.siteB);

    return finish(b, {
      id: 'station',
      name: '航天中转站',
      code: 'SPACE TRANSFER STATION',
      desc: '经典三路布局（左路 / 中路 / 右路），中区主建筑贯通 A、B 两区，交火距离近，节奏极快。',
      bounds: { x: W, z: Z },
      levels: [0],
      stairsZones: [],
      zips: [],
      sites: {
        A: { p: [-26, 0, -36], r: 5.5, name: 'A 包点' },
        B: { p: [26, 0, -36], r: 5.5, name: 'B 包点' }
      },
      spawns: {
        atk: [[-4, 42], [-1, 43], [2, 42], [-7, 40], [7, 40]],
        def: [[-1, -45.5], [1, -46], [0, -44.5], [-5, -45.5], [5, -45.5]]
      },
      atkHint: [[-35, 30], [0, 30], [35, 30]],   // 进攻方三条出击方向
      defHint: [[-26, -36], [26, -36], [0, -38]], // 防守方默认站位
      // 官方战术平面图点位名（报点用）
      zones: [
        { name: '阿萨拉基地', x: 0, z: 42, r: 9 },     // 攻方出生
        { name: '哈夫克闸口', x: 0, z: -45, r: 8 },    // 守方出生
        { name: 'A 区目标点', x: -26, z: -36, r: 7 },
        { name: 'A 区运输通道', x: -35, z: -30, r: 6 },
        { name: 'A 区更衣室', x: -19, z: -30, r: 6 },
        { name: 'A 区破墙', x: -30, z: -24, r: 6 },
        { name: 'A 区货物堆放场', x: -35, z: -8, r: 7 },
        { name: 'A 区停车场', x: -31, z: 6, r: 7 },
        { name: '阿萨拉茶水间', x: 0, z: 8, r: 7 },
        { name: '中路外场', x: 0, z: 26, r: 8 },
        { name: '中路前侧', x: 0, z: -8, r: 6 },
        { name: '中路储藏室', x: -8, z: -20, r: 5 },
        { name: '中路桥', x: 0, z: -27, r: 6 },
        { name: '中路控制室', x: 10, z: -30, r: 6 },
        { name: '中路后侧', x: 0, z: -33, r: 5 },
        { name: 'B 区检修通道', x: 18, z: -26, r: 6 },
        { name: 'B 侧路', x: 36, z: -8, r: 7 },
        { name: 'B 区闸门', x: 19, z: -40, r: 6 },
        { name: 'B 区电控室', x: 29, z: -31, r: 5 },
        { name: 'B 区发电区', x: 31, z: -41, r: 6 },
        { name: 'B 区目标点', x: 26, z: -36, r: 7 },
        { name: 'B 区外场', x: 33, z: 8, r: 8 }
      ]
    });
  }

  /* ============================================================ 蓝水屋电站 */
  function buildPower() {
    var b = new Builder();
    var W = 40, Z = 46;

    b.rect(-W - 2, -Z - 2, W + 2, Z + 2, 1, -1, C.ground, 'ground');
    b.rect(-W - 2, -Z - 2, W + 2, -Z, 8, 0, C.conc2, 'wall');
    b.rect(-W - 2, Z, W + 2, Z + 2, 8, 0, C.conc2, 'wall');
    b.rect(-W - 2, -Z, -W, Z, 8, 0, C.conc2, 'wall');
    b.rect(W, -Z, W + 2, Z, 8, 0, C.conc2, 'wall');

    // 中央发电机组：无中区，中路封死
    b.rect(-24, -26, 24, 30, 7.5, 0, C.metal, 'block');
    b.decor(0, 8.0, 2, 48, 1.0, 56, C.dark);
    for (var i = -2; i <= 2; i++) b.decor(i * 9, 8.7, 2, 1.2, 1.4, 56, C.pipe);

    // 西侧通道 x[-38,-25]
    b.crate(-32, 26, 1.7); b.crate(-29, 14, 1.9); b.crate(-33, 2, 1.7); b.crate(-29, -12, 1.9);
    b.rect(-39, 6, -35, 8, 2.6, 0, C.container, 'cover');
    b.rect(-31, -20, -28, -18, 2.6, 0, C.container, 'cover');
    // 东侧通道 x[25,38]
    b.crate(32, 26, 1.7); b.crate(29, 14, 1.9); b.crate(33, 2, 1.7); b.crate(29, -12, 1.9);
    b.rect(35, 6, 39, 8, 2.6, 0, C.container, 'cover');
    b.rect(28, -20, 31, -18, 2.6, 0, C.container, 'cover');

    // 攻方出生区（南）
    b.rect(-13, 36, -5, 38, 4, 0, C.conc2, 'wall');
    b.rect(5, 36, 13, 38, 4, 0, C.conc2, 'wall');
    b.crate(-10, 41.5, 1.6); b.crate(10, 41.5, 1.6);

    // ---- 多层立体：检修管道（高空栈道，顶面 y=5.6）----
    var sw = b.stairs(-35, 24, 4, -1, 13, 0.43, 0.7, C.plat);   // 西楼梯
    b.rect(-38, -30, -28, 16, 5.6, 0, C.plat, 'plat');           // 西平台
    var se = b.stairs(35, 24, 4, -1, 13, 0.43, 0.7, C.plat);    // 东楼梯
    b.rect(28, -30, 38, 16, 5.6, 0, C.plat, 'plat');             // 东平台
    // 栈道（薄板，顶面 y=5.6），横跨东西并可俯瞰 A / B
    b.rect(-37, -30, -29, 16, 0.6, 5.0, C.plat, 'plat');
    b.rect(29, -30, 37, 16, 0.6, 5.0, C.plat, 'plat');
    b.rect(-37, -31, 37, -28.5, 0.6, 5.0, C.plat, 'plat');
    // 护栏
    b.rect(-38, -31, -37, 16, 1.4, 5.6, C.pipe, 'rail');
    b.rect(37, -31, 38, 16, 1.4, 5.6, C.pipe, 'rail');
    b.rect(-37, -31.6, 37, -30.6, 1.4, 5.6, C.pipe, 'rail');
    // 支撑柱
    for (var k = -18; k <= 12; k += 8) {
      b.rect(-38, k, -37, k + 1, 5, 0, C.pipe, 'pillar');
      b.rect(37, k, 38, k + 1, 5, 0, C.pipe, 'pillar');
    }

    // 北侧：中央机房分隔 A / B
    b.rect(-22, -40, 22, -32, 7, 0, C.conc, 'block');
    // A 区（西）
    b.rect(-39, -39, -35, -36, 2.6, 0, C.container, 'cover');
    b.crate(-30, -38, 1.8); b.crate(-26, -34, 1.7);
    b.rect(-33, -31, -29, -29, 2.2, 0, C.crate, 'cover');
    // B 区（东）
    b.rect(35, -39, 39, -36, 2.6, 0, C.container, 'cover');
    b.crate(30, -38, 1.8); b.crate(26, -34, 1.7);
    b.rect(29, -31, 33, -29, 2.2, 0, C.crate, 'cover');

    // 守方出生区（北）
    b.rect(-7, -45, -2, -43.5, 4, 0, C.conc2, 'wall');
    b.rect(2, -45, 7, -43.5, 4, 0, C.conc2, 'wall');

    // 包点标记
    b.decor(-32, 0.04, -36, 9, 0.08, 9, C.siteA);
    b.decor(32, 0.04, -36, 9, 0.08, 9, C.siteB);
    b.decor(-32, 1.7, -36, 0.45, 3.4, 0.45, C.siteA);
    b.decor(32, 1.7, -36, 0.45, 3.4, 0.45, C.siteB);
    // 滑索锚点
    b.decor(-35, 3.0, 18, 0.5, 6, 0.5, C.hazard);
    b.decor(35, 3.0, 26, 0.5, 6, 0.5, C.hazard);

    return finish(b, {
      id: 'power',
      name: '蓝水屋电站',
      code: 'BLUE WATER POWER STATION',
      desc: '无中区设计，中央发电机组封死中路；两侧检修管道与滑索构成多层立体空间，适合迂回偷袭。',
      bounds: { x: W, z: Z },
      levels: [0, 5.6],
      stairsZones: [
        { x0: sw.x0 - 1, x1: sw.x1 + 1, z0: sw.z0 - 1, z1: sw.z1 + 1, from: 0, to: 5.6 },
        { x0: se.x0 - 1, x1: se.x1 + 1, z0: se.z0 - 1, z1: se.z1 + 1, from: 0, to: 5.6 }
      ],
      zips: [
        { a: [-35, 0, 18], b: [-33, 5.6, 14], name: '西侧滑索' },
        { a: [35, 0, 26], b: [33, 5.6, 22], name: '东侧滑索' }
      ],
      sites: {
        A: { p: [-32, 0, -36], r: 5.5, name: 'A 包点' },
        B: { p: [32, 0, -36], r: 5.5, name: 'B 包点' }
      },
      spawns: {
        atk: [[-6, 42], [-2, 43], [2, 42], [-9, 40], [9, 40]],
        def: [[-1, -44.5], [1, -45], [0, -43.5], [-9, -44], [9, -44]]
      },
      atkHint: [[-32, 30], [32, 30]],
      defHint: [[-32, -36], [32, -36], [0, -30]],
      // 官方地图介绍点位名（报点用）
      zones: [
        { name: '阿萨拉基地', x: 0, z: 42, r: 9 },     // 攻方出生
        { name: '哈夫克泄洪口', x: 0, z: -44, r: 8 },  // 守方出生
        { name: 'A 区目标点', x: -32, z: -36, r: 7 },
        { name: 'A 区闸房', x: -36, z: -30, r: 6 },
        { name: 'A 区大门', x: -30, z: -30, r: 5 },
        { name: 'A 区检修区', x: -28, z: -20, r: 6 },
        { name: 'A 区抽水设施', x: -36, z: -22, r: 6 },
        { name: 'A 区侧路', x: -36, z: 2, r: 6 },
        { name: 'A 大分岔路', x: -33, z: 22, r: 7 },
        { name: '哈夫克检修管道', x: 0, z: 12, r: 8 },
        { name: 'B 区目标点', x: 32, z: -36, r: 7 },
        { name: 'B 区运输一通', x: 37, z: -30, r: 5 },
        { name: 'B 区运输二通', x: 37, z: -20, r: 5 },
        { name: 'B 区运输三通', x: 37, z: -10, r: 5 },
        { name: 'B 区分拣广场', x: 29, z: -28, r: 6 },
        { name: 'B 区检修通道', x: 27, z: -18, r: 6 },
        { name: 'B 区快速通道', x: 34, z: 6, r: 7 },
        { name: 'B 滑索平台', x: 35, z: 24, r: 6 }
      ]
    });
  }

  /* ============================================================ 萨米尔山庄 */
  function buildManor() {
    var b = new Builder();
    var W = 44, Z = 46;

    // 地面 + 外围墙
    b.rect(-W - 2, -Z - 2, W + 2, Z + 2, 1, -1, C.ground, 'ground');
    b.rect(-W - 2, -Z - 2, W + 2, -Z, 8, 0, C.conc2, 'wall');
    b.rect(-W - 2, Z, W + 2, Z + 2, 8, 0, C.conc2, 'wall');
    b.rect(-W - 2, -Z, -W, Z, 8, 0, C.conc2, 'wall');
    b.rect(W, -Z, W + 2, Z, 8, 0, C.conc2, 'wall');

    // ---- 中央山庄：中厅（南北通道）+ 东西两翼房间 ----
    // 西翼 x[-17,-5] z[-12,16]；西门开在 z[2,6]
    b.rect(-17, -10, -15, 2, 7, 0, C.conc, 'block');
    b.rect(-17, 6, -15, 16, 7, 0, C.conc, 'block');
    b.rect(-17, 14, -5, 16, 7, 0, C.conc, 'block');
    b.rect(-17, -12, -11, -10, 7, 0, C.conc, 'block');   // 北墙西段
    b.rect(-7, -10, -5, 0, 7, 0, C.conc, 'block');       // 东墙北段
    b.rect(-7, 8, -5, 16, 7, 0, C.conc, 'block');        // 东墙南段
    // 东翼 x[5,17] z[-12,16]；东门开在 z[2,6]
    b.rect(15, -10, 17, 2, 7, 0, C.conc, 'block');
    b.rect(15, 6, 17, 16, 7, 0, C.conc, 'block');
    b.rect(5, 14, 17, 16, 7, 0, C.conc, 'block');
    b.rect(11, -12, 17, -10, 7, 0, C.conc, 'block');     // 北墙东段
    b.rect(5, -10, 7, 0, 7, 0, C.conc, 'block');         // 西墙北段
    b.rect(5, 8, 7, 16, 7, 0, C.conc, 'block');          // 西墙南段

    // ★ 可破坏墙体：被爆炸物摧毁后撕开新路线
    b.rect(-7, 0, -5, 8, 4.5, 0, C.crate, 'breakable');       // 中厅 → 西翼
    b.rect(5, 0, 7, 8, 4.5, 0, C.crate, 'breakable');         // 中厅 → 东翼
    b.rect(-11, -12, -5, -10, 4.5, 0, C.crate, 'breakable');  // 西翼 → 北庭院
    b.rect(5, -12, 11, -10, 4.5, 0, C.crate, 'breakable');    // 东翼 → 北庭院

    // 两翼内部掩体
    b.crate(-14, 9, 1.8); b.crate(-10, 2, 1.7);
    b.rect(-16, -4, -13, -2, 2.4, 0, C.container, 'cover');
    b.crate(14, 9, 1.8); b.crate(10, 2, 1.7);
    b.rect(13, -4, 16, -2, 2.4, 0, C.container, 'cover');
    // 中厅掩体
    b.crate(0, 10, 1.7);
    b.rect(-3, -6, 3, -4, 2.2, 0, C.crate, 'cover');

    // ---- 西廊 x[-44,-17] / 东廊 x[17,44] ----
    b.crate(-36, 26, 1.7); b.crate(-33, 14, 1.9); b.crate(-37, 2, 1.7); b.crate(-33, -14, 1.9);
    b.rect(-42, 6, -39, 8, 2.6, 0, C.container, 'cover');
    b.rect(-31, -24, -28, -22, 2.6, 0, C.container, 'cover');
    b.crate(36, 26, 1.7); b.crate(33, 14, 1.9); b.crate(37, 2, 1.7); b.crate(33, -14, 1.9);
    b.rect(39, 6, 42, 8, 2.6, 0, C.container, 'cover');
    b.rect(28, -24, 31, -22, 2.6, 0, C.container, 'cover');

    // ---- 攻方出生区（南）----
    b.rect(-13, 36, -5, 38, 4, 0, C.conc2, 'wall');
    b.rect(5, 36, 13, 38, 4, 0, C.conc2, 'wall');
    b.crate(-10, 41.5, 1.6); b.crate(10, 41.5, 1.6);

    // ---- 北庭院 z[-30,-12] ----
    b.crate(-20, -20, 1.8); b.crate(20, -20, 1.8);
    b.rect(-26, -18, -23, -16, 2.4, 0, C.container, 'cover');
    b.rect(23, -18, 26, -16, 2.4, 0, C.container, 'cover');

    // ---- 北侧：中央机房分隔 A / B ----
    b.rect(-22, -40, 22, -30, 7, 0, C.conc, 'block');
    // A 区（西）
    b.rect(-43, -39, -39, -36, 2.6, 0, C.container, 'cover');
    b.crate(-30, -38, 1.8); b.crate(-26, -34, 1.7);
    b.rect(-33, -31, -29, -29, 2.2, 0, C.crate, 'cover');
    // B 区（东）
    b.rect(39, -39, 43, -36, 2.6, 0, C.container, 'cover');
    b.crate(30, -38, 1.8); b.crate(26, -34, 1.7);
    b.rect(29, -31, 33, -29, 2.2, 0, C.crate, 'cover');

    // 包点标记 + 滑索（动态机关）
    b.decor(-32, 0.04, -36, 9, 0.08, 9, C.siteA);
    b.decor(32, 0.04, -36, 9, 0.08, 9, C.siteB);
    b.decor(-32, 1.7, -36, 0.45, 3.4, 0.45, C.siteA);
    b.decor(32, 1.7, -36, 0.45, 3.4, 0.45, C.siteB);
    b.decor(-26, 3.0, -24, 0.5, 6, 0.5, C.hazard);
    b.decor(26, 3.0, -24, 0.5, 6, 0.5, C.hazard);

    return finish(b, {
      id: 'manor',
      name: '萨米尔山庄',
      code: 'SAMIR MANOR',
      desc: '多变战术路线，多处动态机关与可破坏墙体——用爆炸物远距离引爆，可以撕开意料之外的路线。',
      bounds: { x: W, z: Z },
      levels: [0],
      stairsZones: [],
      zips: [
        { a: [-26, 0, -24], b: [-30, 0, -34], name: '西侧滑索' },
        { a: [26, 0, -24], b: [30, 0, -34], name: '东侧滑索' }
      ],
      sites: {
        A: { p: [-32, 0, -36], r: 5.5, name: 'A 包点' },
        B: { p: [32, 0, -36], r: 5.5, name: 'B 包点' }
      },
      spawns: {
        atk: [[-6, 42], [-2, 43], [2, 42], [-9, 40], [9, 40]],
        def: [[-24, -44.5], [24, -44.5], [-8, -45], [8, -45], [0, -45]]
      },
      atkHint: [[-33, 30], [0, 30], [33, 30]],
      defHint: [[-32, -36], [32, -36], [0, -24]],
      // 官方：中庭四通八达、拐角多、动态机关 + 可破坏墙体
      zones: [
        { name: '阿萨拉基地', x: 0, z: 42, r: 9 },   // 攻方出生
        { name: '中庭', x: 0, z: 4, r: 7 },
        { name: '西翼', x: -11, z: 4, r: 7 },
        { name: '东翼', x: 11, z: 4, r: 7 },
        { name: '西廊', x: -33, z: 0, r: 7 },
        { name: '东廊', x: 33, z: 0, r: 7 },
        { name: '北庭院', x: 0, z: -20, r: 8 },
        { name: '中央机房', x: 0, z: -35, r: 7 },
        { name: 'A 区目标点', x: -32, z: -36, r: 7 },
        { name: 'B 区目标点', x: 32, z: -36, r: 7 }
      ]
    });
  }

  DF.MAPS = [buildStation(), buildPower(), buildManor()];
  DF.mapById = function (id) { for (var i = 0; i < DF.MAPS.length; i++) if (DF.MAPS[i].id === id) return DF.MAPS[i]; return DF.MAPS[0]; };
})(typeof window !== 'undefined' ? window : global);
