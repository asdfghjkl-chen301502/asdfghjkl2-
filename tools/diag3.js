/* 三大问题复现诊断：穿墙 / AI 撞墙 / 路径穿墙 */
global.window = global;
global.localStorage = { getItem: function () { return null; }, setItem: function () { } };
['core', 'data', 'maps', 'nav', 'sfx', 'game', 'ai', 'match'].forEach(function (f) {
  require('/data/workspace/delta_blacktide/js/' + f + '.js');
});
var D = global.DF;

function inside(solids, x, y, z) {
  for (var i = 0; i < solids.length; i++) {
    var s = solids[i];
    if (s.tag === 'ground') continue;
    if (s.c[1] + s.h[1] <= y + 0.02) continue;
    if (Math.abs(x - s.c[0]) < 0.38 + s.h[0] &&
        Math.abs(y + 0.9 - s.c[1]) < 0.9 + s.h[1] &&
        Math.abs(z - s.c[2]) < 0.38 + s.h[2]) return s;
  }
  return null;
}

function run(id) {
  var m = D.mapById(id), n = D.NAV.build(m);
  var w = new D.World(m, n, null), mt = new D.Match(w, { playerOp: 'kai' });
  mt.startRound();
  var p = w.local, all = w.allSolids();

  /* ① 高速位移穿薄墙：找最薄的非地面实体 */
  var thin = all.filter(function (s) {
    return s.tag !== 'ground' && s.c[1] + s.h[1] > 1 && Math.min(s.h[0], s.h[2]) < 0.8;
  }).sort(function (a, b) { return Math.min(a.h[0], a.h[2]) - Math.min(b.h[0], b.h[2]); })[0];
  var dash = '无薄墙';
  if (thin) {
    var axis = thin.h[0] <= thin.h[2] ? 0 : 2;
    var half = thin.h[axis];
    var start = axis === 0
      ? [thin.c[0] - half - 1.0, thin.c[1] + 0.2, thin.c[2]]
      : [thin.c[0], thin.c[1] + 0.2, thin.c[2] - half - 1.0];
    p.pos = start.slice(); p.vel = [0, 0, 0]; p.stance = 'stand';
    var crossed = false;
    for (var f = 0; f < 20; f++) {
      w.movePlayer(p, axis === 0 ? 0.34 : 0, axis === 2 ? 0.34 : 0, 1 / 60);
      var t = axis === 0 ? p.pos[0] - thin.c[0] : p.pos[2] - thin.c[2];
      if (t > half + 0.4) { crossed = true; break; }
    }
    dash = thin.tag + ' 半厚' + half.toFixed(2) + 'm 单帧0.34m → ' + (crossed ? '穿透❌' : '挡住✅');
  }

  /* ② 投掷物高速穿墙：每帧位移 0.9m，只查终点 */
  var proj = '未测';
  if (thin) {
    var axis2 = thin.h[0] <= thin.h[2] ? 0 : 2;
    var half2 = thin.h[axis2];
    var from = axis2 === 0
      ? [thin.c[0] - half2 - 0.5, 1.5, thin.c[2]]
      : [thin.c[0], 1.5, thin.c[2] - half2 - 0.5];
    var np = axis2 === 0 ? [from[0] + 0.9, 1.5, from[2]] : [from[0], 1.5, from[2] + 0.9];
    var hitEnd = null;
    for (var i2 = 0; i2 < all.length; i2++) {
      var s2 = all[i2];
      if (Math.abs(np[0] - s2.c[0]) < s2.h[0] && Math.abs(np[1] - s2.c[1]) < s2.h[1] && Math.abs(np[2] - s2.c[2]) < s2.h[2]) { hitEnd = s2; break; }
    }
    proj = '终点在墙内? ' + (hitEnd ? hitEnd.tag : '否') + ' → 单帧跳 0.9m ' + (hitEnd ? '判定漏掉中途❌' : '直接飞过❌');
  }

  /* ③ 爆炸隔墙伤害 */
  var wall = all.filter(function (s) {
    return s.tag !== 'ground' && s.h[0] > 3 && s.h[2] < 1.2 && s.c[1] + s.h[1] > 2.5;
  })[0];
  var losDmg = '未构造';
  if (wall) {
    var a = [wall.c[0], 0.2, wall.c[2] - wall.h[2] - 1.5];
    var b = [wall.c[0], 0.2, wall.c[2] + wall.h[2] + 1.5];
    var see = D.NAV.los(m, [a[0], 1.6, a[2]], [b[0], 1.6, b[2]]);
    var victim = w.players.find(function (q) { return q.team !== p.team; });
    victim.pos = b.slice(); victim.hp = 100; victim.armor = 0;
    var before = victim.hp;
    w.explode(a, 6, 100, p);
    losDmg = '墙 ' + wall.tag + ' | LOS=' + (see ? '通' : '阻断✅') +
      ' | 墙后受害者掉血 ' + (before - victim.hp).toFixed(0) + (before - victim.hp > 1 ? ' ❌穿墙伤害' : ' ✅');
  }

  /* ④ AI 平滑后路径线段穿墙率（0.12m 细采样） */
  var seg = 0, bad = 0;
  m.spawns.atk.concat(m.spawns.def).forEach(function (sp) {
    ['A', 'B'].forEach(function (k) {
      var t = m.sites[k].p;
      var path = D.NAV.path(n, [sp[0], 0, sp[1]], [t[0], 0, t[2]]);
      if (!path) return;
      for (var i3 = 1; i3 < path.length; i3++) {
        var A = path[i3 - 1], B = path[i3];
        var L = Math.hypot(B[0] - A[0], B[2] - A[2]);
        var steps = Math.max(2, Math.ceil(L / 0.12));
        seg++;
        for (var s3 = 1; s3 < steps; s3++) {
          var u = s3 / steps;
          if (inside(all, A[0] + (B[0] - A[0]) * u, A[1] + 0.2, A[2] + (B[2] - A[2]) * u)) { bad++; break; }
        }
      }
    });
  });

  /* ⑤ AI 模拟：卡墙时长 / 净位移 */
  var st = {};
  w.players.forEach(function (q) { if (q.isBot) st[q.name] = { run: 0, max: 0, net: 0, np: [q.pos[0], q.pos[2]], t: 0 }; });
  var orig = w.movePlayer.bind(w);
  w.movePlayer = function (q, dx, dz, dt) {
    var b0 = [q.pos[0], q.pos[2]];
    orig(q, dx, dz, dt);
    var s = st[q.name]; if (!s) return;
    var mv = Math.hypot(q.pos[0] - b0[0], q.pos[2] - b0[2]);
    if (Math.hypot(dx, dz) > 0.001 && mv < 0.004) { s.run += dt; s.max = Math.max(s.max, s.run); }
    else s.run = 0;
    s.t += dt;
    if (s.t >= 2.5) { s.net += Math.hypot(q.pos[0] - s.np[0], q.pos[2] - s.np[2]); s.np = [q.pos[0], q.pos[2]]; s.t = 0; }
  };
  mt.phase = 'live'; mt.timer = 115;
  for (var fr = 0; fr < 115 * 30 * 2; fr++) {
    w.players.forEach(function (q) { if (q.isBot) D.AI.update(w, q, 1 / 30, mt); });
    w.update(1 / 30); mt.update(1 / 30);
    if (mt.phase !== 'live') { mt.phase = 'live'; mt.timer = 115; w.bomb.state = 'carried'; w.bomb.carrier = null; }
  }
  var arr = Object.values(st);
  var maxStuck = Math.max.apply(null, arr.map(function (s) { return s.max; }));
  var worstNet = Math.min.apply(null, arr.map(function (s) { return s.net / 92; })); // 每 2.5s 平均净位移

  console.log('=== ' + m.name + ' ===');
  console.log('  ① 玩家高速穿薄墙: ' + dash);
  console.log('  ② 投掷物单帧跳: ' + proj);
  console.log('  ③ 爆炸隔墙: ' + losDmg);
  console.log('  ④ AI 平滑路径穿墙段: ' + bad + '/' + seg + (bad ? ' ❌' : ' ✅'));
  console.log('  ⑤ AI 最长连续卡死 ' + maxStuck.toFixed(2) + 's | 最差平均净位移 ' + worstNet.toFixed(2) + 'm/2.5s');
}
['station', 'power', 'manor'].forEach(run);
