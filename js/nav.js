/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  nav.js
 *  由地图碰撞体自动生成多层导航网格 + A* 寻路 + 视线判定
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});
  /* 网格精度：按官方比例缩小地图后，通道宽度也随之缩小；
   * 原来 2.0m 的格子会把 2.5m 走廊整格判为阻塞，导致 AI 大幅绕路。
   * 固定 1.4m 让三张小图都保持足够分辨率（最大 61×61 格，开销可忽略）。*/
  var PW = 0.42, PH = 1.80, CELL = 1.4;

  function overlap(aC, aH, bC, bH) {
    for (var i = 0; i < 3; i++) if (Math.abs(aC[i] - bC[i]) >= aH[i] + bH[i]) return false;
    return true;
  }
  // 指定位置站立（脚底 y）是否被实体阻挡（忽略作为地板的部分）
  function blockedAt(map, x, y, z) {
    var pc = [x, y + PH / 2, z], ph = [PW, PH / 2, PW];
    for (var i = 0; i < map.solids.length; i++) {
      var s = map.solids[i];
      if (s.c[1] + s.h[1] <= y + 0.02) continue;    // 位于脚下 = 地板/台阶
      if (overlap(pc, ph, s.c, s.h)) return s;
    }
    return null;
  }
  // 脚底高度 y 处是否有支撑面
  function supportAt(map, x, z, y) {
    var best = -999;
    for (var i = 0; i < map.solids.length; i++) {
      var s = map.solids[i];
      var top = s.c[1] + s.h[1];
      if (top > y + 0.06) continue;
      if (Math.abs(x - s.c[0]) > s.h[0] || Math.abs(z - s.c[2]) > s.h[2]) continue;
      if (top > best) best = top;
    }
    return best;
  }

  function buildNav(map) {
    var W = map.bounds.x, Z = map.bounds.z;
    var x0 = -W - 1, z0 = -Z - 1;
    var nx = Math.ceil((2 * W + 2) / CELL), nz = Math.ceil((2 * Z + 2) / CELL);
    var levels = map.levels || [0];
    var area = nx * nz;
    var total = area * levels.length;
    var walk = new Uint8Array(total);
    var pos = new Float32Array(total * 3);
    var lv = new Int8Array(total);

    for (var L = 0; L < levels.length; L++) {
      var y = levels[L];
      for (var j = 0; j < nz; j++) {
        for (var i = 0; i < nx; i++) {
          var idx = L * area + j * nx + i;
          var x = x0 + (i + 0.5) * CELL, z = z0 + (j + 0.5) * CELL;
          if (Math.abs(x) > W + 0.5 || Math.abs(z) > Z + 0.5) continue;
          var sup = supportAt(map, x, z, y);
          if (sup < y - 0.06) continue;
          if (blockedAt(map, x, y, z)) continue;
          walk[idx] = 1; lv[idx] = L;
          pos[idx * 3] = x; pos[idx * 3 + 1] = y; pos[idx * 3 + 2] = z;
        }
      }
    }

    // 邻接表
    var adj = [];
    var dirs4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    var dirs8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (var n = 0; n < total; n++) adj.push(null);
    function link(a, b) {
      if (a === b || !walk[a] || !walk[b]) return;
      if (!adj[a]) adj[a] = [];
      if (adj[a].indexOf(b) < 0) adj[a].push(b);
    }
    for (var L2 = 0; L2 < levels.length; L2++) {
      for (var j2 = 0; j2 < nz; j2++) {
        for (var i2 = 0; i2 < nx; i2++) {
          var id = L2 * area + j2 * nx + i2;
          if (!walk[id]) continue;
          for (var d = 0; d < dirs8.length; d++) {
            var ii = i2 + dirs8[d][0], jj = j2 + dirs8[d][1];
            if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
            var id2 = L2 * area + jj * nx + ii;
            if (!walk[id2]) continue;
            if (d >= 4) { // 斜向：两侧正交格都要能走
              var s1 = L2 * area + j2 * nx + (i2 + dirs8[d][0]);
              var s2 = L2 * area + (j2 + dirs8[d][1]) * nx + i2;
              if (!walk[s1] || !walk[s2]) continue;
            }
            link(id, id2); link(id2, id);
          }
        }
      }
    }
    // 楼梯 / 滑索跨层连接
    function crossZone(rect, fromL, toL) {
      var A = [], B = [];
      for (var L3 = 0; L3 < levels.length; L3++) {
        for (var j3 = 0; j3 < nz; j3++) for (var i3 = 0; i3 < nx; i3++) {
          var id3 = L3 * area + j3 * nx + i3;
          if (!walk[id3]) continue;
          var x3 = pos[id3 * 3], z3 = pos[id3 * 3 + 2];
          if (x3 < rect.x0 || x3 > rect.x1 || z3 < rect.z0 || z3 > rect.z1) continue;
          if (L3 === fromL) A.push(id3);
          if (L3 === toL) B.push(id3);
        }
      }
      for (var a = 0; a < A.length; a++) for (var b2 = 0; b2 < B.length; b2++) {
        var dx = pos[A[a] * 3] - pos[B[b2] * 3], dz = pos[A[a] * 3 + 2] - pos[B[b2] * 3 + 2];
        if (dx * dx + dz * dz <= 36) { link(A[a], B[b2]); link(B[b2], A[a]); }
      }
    }
    (map.stairsZones || []).forEach(function (s) { crossZone(s, s.from, s.to); });
    (map.zips || []).forEach(function (zp) {
      crossZone({ x0: Math.min(zp.a[0], zp.b[0]) - 3, x1: Math.max(zp.a[0], zp.b[0]) + 3, z0: Math.min(zp.a[2], zp.b[2]) - 3, z1: Math.max(zp.a[2], zp.b[2]) + 3 }, 0, 1);
    });

    var nav = { cell: CELL, x0: x0, z0: z0, nx: nx, nz: nz, area: area, levels: levels, walk: walk, pos: pos, lv: lv, adj: adj, map: map };
    nav.count = 0; for (var q = 0; q < total; q++) if (walk[q]) nav.count++;
    return nav;
  }

  function idxAt(nav, x, z) {
    var i = Math.floor((x - nav.x0) / nav.cell), j = Math.floor((z - nav.z0) / nav.cell);
    if (i < 0 || j < 0 || i >= nav.nx || j >= nav.nz) return -1;
    return j * nav.nx + i;
  }
  // 找最近可走节点（优先指定高度层）
  function nearest(nav, x, y, z) {
    var base = idxAt(nav, x, z);
    var best = -1, bestD = 1e9;
    for (var L = 0; L < nav.levels.length; L++) {
      for (var dj = -3; dj <= 3; dj++) for (var di = -3; di <= 3; di++) {
        var i = (base % nav.nx) + di, j = Math.floor(base / nav.nx) + dj;
        if (i < 0 || j < 0 || i >= nav.nx || j >= nav.nz) continue;
        var id = L * nav.area + j * nav.nx + i;
        if (!nav.walk[id]) continue;
        var dx = nav.pos[id * 3] - x, dz = nav.pos[id * 3 + 2] - z;
        var dy = Math.abs(nav.levels[L] - y) * 2.2;
        var d = dx * dx + dz * dz + dy * dy;
        if (d < bestD) { bestD = d; best = id; }
      }
    }
    if (best >= 0) return best;
    // 全局兜底
    for (var n = 0; n < nav.walk.length; n++) {
      if (!nav.walk[n]) continue;
      var ddx = nav.pos[n * 3] - x, ddz = nav.pos[n * 3 + 2] - z;
      var dd = ddx * ddx + ddz * ddz;
      if (dd < bestD) { bestD = dd; best = n; }
    }
    return best;
  }

  /* ---- A* ---- */
  function Heap() { this.a = []; }
  Heap.prototype.push = function (node, f) {
    var a = this.a, i = a.length; a.push({ n: node, f: f });
    while (i > 0) { var p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; var t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
  };
  Heap.prototype.pop = function () {
    var a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; var i = 0;
      for (;;) {
        var l = i * 2 + 1, r = l + 1, s = i;
        if (l < a.length && a[l].f < a[s].f) s = l;
        if (r < a.length && a[r].f < a[s].f) s = r;
        if (s === i) break;
        var t = a[s]; a[s] = a[i]; a[i] = t; i = s;
      }
    }
    return top;
  };

  function findPath(nav, from, to) {
    var s = nearest(nav, from[0], from[1], from[2]);
    var g = nearest(nav, to[0], to[1], to[2]);
    if (s < 0 || g < 0) return null;
    if (s === g) return [[nav.pos[g * 3], nav.pos[g * 3 + 1], nav.pos[g * 3 + 2]]];
    var N = nav.walk.length;
    var came = new Int32Array(N).fill(-1), gScore = new Float32Array(N).fill(1e9), closed = new Uint8Array(N);
    var open = new Heap();
    gScore[s] = 0; open.push(s, 0);
    function h(n) {
      var dx = nav.pos[n * 3] - nav.pos[g * 3], dz = nav.pos[n * 3 + 2] - nav.pos[g * 3 + 2];
      var dy = (nav.pos[n * 3 + 1] - nav.pos[g * 3 + 1]) * 1.5;
      return Math.sqrt(dx * dx + dz * dz + dy * dy);
    }
    var guard = 0;
    while (open.a.length && guard++ < 40000) {
      var cur = open.pop().n;
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === g) break;
      var nb = nav.adj[cur]; if (!nb) continue;
      for (var k = 0; k < nb.length; k++) {
        var m = nb[k]; if (closed[m]) continue;
        var dx2 = nav.pos[m * 3] - nav.pos[cur * 3], dz2 = nav.pos[m * 3 + 2] - nav.pos[cur * 3 + 2];
        var dy2 = nav.pos[m * 3 + 1] - nav.pos[cur * 3 + 1];
        var step = Math.sqrt(dx2 * dx2 + dz2 * dz2) + Math.abs(dy2) * 1.4;
        var t = gScore[cur] + step;
        if (t < gScore[m]) { gScore[m] = t; came[m] = cur; open.push(m, t + h(m)); }
      }
    }
    if (came[g] < 0 && g !== s) return null;
    var out = [], cur2 = g, guard2 = 0;
    while (cur2 >= 0 && guard2++ < 5000) {
      out.push([nav.pos[cur2 * 3], nav.pos[cur2 * 3 + 1], nav.pos[cur2 * 3 + 2]]);
      if (cur2 === s) break;
      cur2 = came[cur2];
    }
    out.reverse();
    return smooth(nav, out);
  }

  // 拉直：能直连就跳过中间点
  function walkableLine(nav, a, b) {
    /* 采样步长从 cell*0.5=0.7m 收紧到 0.12m。
     * 复现诊断：萨米尔山庄有 11/72 段平滑路径直接穿过 0.3m 薄墙，
     * AI 沿这种直线走就会一直顶墙不动 —— 这是「AI 太呆、撞墙不走」的根因。*/
    var steps = Math.min(2400, Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.12)));
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      var x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t, y = a[1] + (b[1] - a[1]) * t;
      if (blockedAt(nav.map, x, y, z)) return false;
      if (supportAt(nav.map, x, z, y) < y - 0.7) return false; // 悬空
    }
    return true;
  }
  function smooth(nav, pts) {
    if (pts.length < 3) return pts;
    var out = [pts[0]];
    var i = 0;
    while (i < pts.length - 1) {
      var j = pts.length - 1;
      while (j > i + 1 && !walkableLine(nav, pts[i], pts[j])) j--;
      out.push(pts[j]); i = j;
    }
    return out;
  }

  /* ---- 视线 ---- */
  function los(map, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist < 0.001) return true;
    var steps = Math.min(160, Math.ceil(dist / 0.5));
    var o = [a[0], a[1], a[2]], d = [dx / dist, dy / dist, dz / dist];
    for (var i = 0; i < map.solids.length; i++) {
      var s = map.solids[i];
      var t = DF.M.rayAABB(o, d, s.c, s.h);
      if (t >= 0 && t < dist) return false;
    }
    return true;
  }
  // 沿直线取样（用于烟雾遮挡：返回是否穿过指定球）
  function segSphere(a, b, c, r) {
    var abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    var acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    var L = abx * abx + aby * aby + abz * abz;
    if (L < 1e-6) return false;
    var t = (acx * abx + acy * aby + acz * abz) / L;
    t = Math.max(0, Math.min(1, t));
    var px = a[0] + abx * t, py = a[1] + aby * t, pz = a[2] + abz * t;
    var ddx = px - c[0], ddy = py - c[1], ddz = pz - c[2];
    return ddx * ddx + ddy * ddy + ddz * ddz <= r * r;
  }

  DF.NAV = {
    PW: PW, PH: PH, CELL: CELL,
    build: buildNav, nearest: nearest, path: findPath, los: los, blockedAt: blockedAt,
    supportAt: supportAt, overlap: overlap, segSphere: segSphere, idxAt: idxAt
  };
})(typeof window !== 'undefined' ? window : global);
