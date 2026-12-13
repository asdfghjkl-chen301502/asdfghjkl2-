/* 精确复现：高速穿薄墙 / 手雷穿墙 / 爆炸隔墙 / AI 撞墙嵌墙 */
global.window = global;
global.localStorage = { getItem: function () { return null; }, setItem: function () { } };
['core', 'data', 'maps', 'nav', 'sfx', 'game', 'ai', 'match'].forEach(function (f) {
  require('/data/workspace/delta_blacktide/js/' + f + '.js');
});
var D = global.DF;

function run(id) {
  var m = D.mapById(id), n = D.NAV.build(m);
  var w = new D.World(m, n, null), mt = new D.Match(w, { playerOp: 'kai' });
  mt.startRound();
  var p = w.local, all = w.allSolids();

  var walls = all.filter(function (s) {
    if (s.tag === 'ground' || s.c[1] + s.h[1] < 1.2) return false;
    var hmin = Math.min(s.h[0], s.h[2]);
    return hmin > 0.05 && hmin < 0.75;
  }).sort(function (a, b) { return Math.min(a.h[0], a.h[2]) - Math.min(b.h[0], b.h[2]); });
  var thin = walls[0];

  var r1 = '无合格薄墙', r2 = '无合格薄墙';
  if (thin) {
    var axis = thin.h[0] <= thin.h[2] ? 0 : 2;
    var half = thin.h[axis];
    var y = 0.2;
    var mk = function (off) {
      return axis === 0 ? [thin.c[0] + off, y, thin.c[2]] : [thin.c[0], y, thin.c[2] + off];
    };
    /* ① 玩家高速位移 */
    p.pos = mk(-(half + 0.9)); p.vel = [0, 0, 0]; p.stance = 'stand';
    var crossed = false;
    for (var f = 0; f < 25; f++) {
      w.movePlayer(p, axis === 0 ? 0.34 : 0, axis === 2 ? 0.34 : 0, 1 / 60);
      var t = axis === 0 ? p.pos[0] - thin.c[0] : p.pos[2] - thin.c[2];
      if (t > half + 0.35) { crossed = true; break; }
    }
    r1 = thin.tag + ' 半厚' + half.toFixed(2) + 'm 单帧0.34m×25 → ' +
      (crossed ? '❌穿透到墙后' : '✅停在墙前') + ' 终点偏移 ' +
      (axis === 0 ? p.pos[0] - thin.c[0] : p.pos[2] - thin.c[2]).toFixed(2) + 'm';

    /* ② 真实投掷物：水平 56m/s，逐帧看是否跨过墙 */
    w.projectiles.length = 0;
    var from = mk(-(half + 0.7)); from[1] = 1.45;
    w.projectiles.push({
      type: 'frag', pos: from.slice(), vel: axis === 0 ? [56, 3, 0] : [0, 3, 56],
      owner: p, life: 5, arm: 0.28, dmg: 0, radius: 0, trail: []
    });
    var projCross = false, maxT = -99;
    for (var f2 = 0; f2 < 25 && w.projectiles.length; f2++) {
      w.update(1 / 60);
      if (w.projectiles.length) {
        var q = w.projectiles[0];
        maxT = Math.max(maxT, axis === 0 ? q.pos[0] - thin.c[0] : q.pos[2] - thin.c[2]);
      }
    }
    projCross = maxT > half + 0.35;
    r2 = '单帧0.93m 逐帧追踪 → ' + (projCross ? '❌飞过墙' : '✅撞墙/落地停住') +
      ' 最远偏移 ' + maxT.toFixed(2) + 'm（墙半厚 ' + half.toFixed(2) + 'm）';
  }

  /* ③ 爆炸隔墙 */
  var wall = all.filter(function (s) {
    return s.tag !== 'ground' && s.h[0] > 3 && s.h[2] < 1.2 && s.c[1] + s.h[1] > 2.5;
  })[0];
  var r3 = '未构造';
  if (wall) {
    var a = [wall.c[0], 0.2, wall.c[2] - wall.h[2] - 1.5];
    var b = [wall.c[0], 0.2, wall.c[2] + wall.h[2] + 1.5];
    var victim = w.players.find(function (q) { return q.team !== p.team; });
    victim.pos = b.slice(); victim.hp = 100; victim.armor = 0;
    w.explode(a, 6, 100, p);
    r3 = 'LOS=' + (D.NAV.los(m, [a[0], 1.6, a[2]], [b[0], 1.6, b[2]]) ? '通' : '阻断') +
      ' 墙后掉血 ' + (100 - victim.hp).toFixed(0) + (100 - victim.hp > 1 ? ' ❌' : ' ✅');
  }

  /* ④ AI 真实对局：嵌墙帧数 / 卡死 / 净位移 */
  var st = {};
  w.players.forEach(function (q) { if (q.isBot) st[q.name] = { stuck: 0, run: 0, max: 0, inWall: 0, net: 0, np: [q.pos[0], q.pos[2]], t: 0 }; });
  var orig = w.movePlayer.bind(w);
  w.movePlayer = function (q, dx, dz, dt) {
    var b0 = [q.pos[0], q.pos[2]];
    orig(q, dx, dz, dt);
    var s = st[q.name]; if (!s) return;
    var mv = Math.hypot(q.pos[0] - b0[0], q.pos[2] - b0[2]);
    if (Math.hypot(dx, dz) > 0.001 && mv < 0.004) { s.stuck += dt; s.run += dt; s.max = Math.max(s.max, s.run); }
    else s.run = 0;
    if (w.blocked(q, w.allSolids())) s.inWall++;
    s.t += dt;
    if (s.t >= 2.5) { s.net += Math.hypot(q.pos[0] - s.np[0], q.pos[2] - s.np[2]); s.np = [q.pos[0], q.pos[2]]; s.t = 0; }
  };
  mt.phase = 'live'; mt.timer = 115;
  var frames = 0;
  for (var fr = 0; fr < 115 * 30 * 2; fr++) {
    w.players.forEach(function (q) { if (q.isBot) D.AI.update(w, q, 1 / 30, mt); });
    w.update(1 / 30); mt.update(1 / 30); frames++;
    if (mt.phase !== 'live') { mt.phase = 'live'; mt.timer = 115; w.bomb.state = 'carried'; w.bomb.carrier = null; }
  }
  var arr = Object.values(st);
  var worstStuck = Math.max.apply(null, arr.map(function (s) { return s.max; }));
  var totalWall = arr.reduce(function (a, s) { return a + s.inWall; }, 0);
  var minNet = Math.min.apply(null, arr.map(function (s) { return s.net; }));

  console.log('=== ' + m.name + ' ===');
  console.log('  ① ' + r1);
  console.log('  ② ' + r2);
  console.log('  ③ ' + r3);
  console.log('  ④ AI 最长连续卡死 ' + worstStuck.toFixed(2) + 's | 嵌墙帧合计 ' + totalWall +
    ' | 最低总净位移 ' + minNet.toFixed(0) + 'm（' + (frames / 30).toFixed(0) + 's 内）');
}
['station', 'power', 'manor'].forEach(run);
