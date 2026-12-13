/* =============================================================================
 *  三角洲行动 · 黑潮爆破  ——  core.js
 *  轻量 WebGL 第一人称 3D 引擎：数学库 / 渲染器 / 输入 / 程序化音效
 *  全部手写，不依赖任何外部库与外部素材，双击 index.html 即可运行。
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});

  /* ---------------------------------------------------------------- 数学 */
  var PI = Math.PI, TAU = PI * 2;
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function rndi(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function angDiff(a, b) { var d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
  function angLerp(a, b, t) { return a + angDiff(a, b) * t; }

  function v3(x, y, z) { return [x || 0, y || 0, z || 0]; }
  function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vmul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vlen(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function vdist(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); }
  function vnorm(a) { var l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function vcross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  // 由 yaw / pitch 求朝向（yaw=0 面向 -Z）
  function dirFrom(yaw, pitch) {
    var cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  /* ---- 4x4 矩阵（列主序） ---- */
  function m4() { return new Float32Array(16); }
  function m4id(o) { o = o || m4(); o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; }
  function m4mul(o, a, b) {
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }
  function m4persp(o, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
    return o;
  }
  function m4view(o, eye, yaw, pitch) {
    var f = dirFrom(yaw, pitch);
    var r = vnorm([-f[2], 0, f[0]]);
    var u = vcross(r, f);
    o[0] = r[0]; o[4] = r[1]; o[8] = r[2]; o[12] = -vdot(r, eye);
    o[1] = u[0]; o[5] = u[1]; o[9] = u[2]; o[13] = -vdot(u, eye);
    o[2] = -f[0]; o[6] = -f[1]; o[10] = -f[2]; o[14] = vdot(f, eye);
    o[3] = 0; o[7] = 0; o[11] = 0; o[15] = 1;
    return o;
  }
  function m4trs(o, px, py, pz, ry, sx, sy, sz) {
    var c = Math.cos(ry), s = Math.sin(ry);
    o[0] = c * sx; o[1] = 0; o[2] = -s * sx; o[3] = 0;
    o[4] = 0; o[5] = sy; o[6] = 0; o[7] = 0;
    o[8] = s * sz; o[9] = 0; o[10] = c * sz; o[11] = 0;
    o[12] = px; o[13] = py; o[14] = pz; o[15] = 1;
    return o;
  }
  function m4inv(o, m) {
    var a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7],
      a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10,
      b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
      b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30,
      b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return m4id(o);
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  }
  function m3normal(o, m) { // 模型矩阵左上 3x3 的逆转置
    var a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    var A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
    var det = a * A + b * B + c * C; if (!det) det = 1;
    var id = 1 / det;
    o[0] = A * id; o[1] = B * id; o[2] = C * id;
    o[3] = (c * h - b * i) * id; o[4] = (a * i - c * g) * id; o[5] = (b * g - a * h) * id;
    o[6] = (b * f - c * e) * id; o[7] = (c * d - a * f) * id; o[8] = (a * e - b * d) * id;
    return o;
  }

  /* ------------------------------------------------------------ 射线求交 */
  // 射线 vs 轴对齐盒（中心 + 半尺寸），返回进入距离或 -1
  function rayAABB(o, d, c, h) {
    var t0 = -1e9, t1 = 1e9;
    for (var i = 0; i < 3; i++) {
      var inv = 1 / (Math.abs(d[i]) < 1e-8 ? 1e-8 : d[i]);
      var a = (c[i] - h[i] - o[i]) * inv, b = (c[i] + h[i] - o[i]) * inv;
      if (a > b) { var t = a; a = b; b = t; }
      if (a > t0) t0 = a;
      if (b < t1) t1 = b;
      if (t0 > t1) return -1;
    }
    /* 【穿墙根因】起点在 AABB 内部时 t0 为负，旧版直接返回 -1（=没撞到），
     * 于是贴墙 / 从掩体边缘开枪时，子弹会**完全无视这面墙**打到墙后的人。
     * 标准 slab：t0<0 且 t1>0 ⇔ 起点在盒内，应返回 0（立刻命中）。*/
    if (t0 > t1) return -1;
    return t0 < 0 ? (t1 >= 0 ? 0 : -1) : t0;
  }

  /* --------------------------------------------------------- 对局级随机
   * 默认走 Math.random（每局选点 / 段位 / 出生偏移 / 弹道散布都不同 = 真实）。
   * 模拟器可注入固定种子，让回归结果完全可复现，便于判断改动是否真的生效。*/
  DF.matchRandom = function () { return DF._matchRng ? DF._matchRng() : Math.random(); };
  DF.setMatchSeed = function (seed) {
    var st = (seed >>> 0) || 1;
    DF._matchRng = function () {
      st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
      return st / 4294967296;
    };
  };
  DF.clearMatchSeed = function () { DF._matchRng = null; };

  /* ------------------------------------------------------------- 渲染器 */
  var VS_MAIN = [
    'attribute vec3 aPos;',
    'attribute vec3 aNor;',
    'attribute vec3 aCol;',
    'uniform mat4 uProj; uniform mat4 uView; uniform mat4 uModel; uniform mat3 uNor;',
    'varying vec3 vN; varying vec3 vC; varying vec3 vW;',
    'void main(){',
    '  vec4 w = uModel * vec4(aPos,1.0);',
    '  vW = w.xyz; vN = uNor * aNor; vC = aCol;',
    '  gl_Position = uProj * uView * w;',
    '}'
  ].join('\n');

  var FS_MAIN = [
    'precision mediump float;',
    'varying vec3 vN; varying vec3 vC; varying vec3 vW;',
    'uniform vec3 uEye, uLight, uAmb, uFogCol;',
    'uniform float uFogDen, uEmis, uGrid, uAlpha;',
    'void main(){',
    '  vec3 n = normalize(vN);',
    '  float diff = max(dot(n, uLight), 0.0);',
    '  float sky = 0.5 + 0.5 * n.y;',
    '  vec3 c = vC * (uAmb + diff * 0.72 + sky * 0.16);',
    '  if (uGrid > 0.5) {',
    '    vec2 g = fract(vW.xz * 0.5);',
    '    float lw = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));',
    '    float l = 1.0 - smoothstep(0.0, 0.03, lw);',
    '    c *= 1.0 - 0.12 * l;',
    '  }',
    '  float d = length(vW - uEye);',
    '  float f = 1.0 - exp(-uFogDen * d);',
    '  c = mix(c, uFogCol, clamp(f, 0.0, 0.88));',
    '  c = mix(c, vC * 1.7, uEmis);',
    '  gl_FragColor = vec4(c, uAlpha);',
    '}'
  ].join('\n');

  var VS_LINE = [
    'attribute vec3 aPos; attribute vec3 aCol;',
    'uniform mat4 uProj; uniform mat4 uView;',
    'varying vec3 vC; varying vec3 vW;',
    'void main(){ vec4 w = vec4(aPos,1.0); vW = w.xyz; vC = aCol; gl_Position = uProj*uView*w; }'
  ].join('\n');

  var FS_LINE = [
    'precision mediump float;',
    'varying vec3 vC; varying vec3 vW;',
    'uniform vec3 uEye; uniform float uAlpha;',
    'void main(){',
    '  float d = length(vW - uEye);',
    '  float f = clamp(1.0 - exp(-0.02 * d), 0.0, 1.0);',
    '  gl_FragColor = vec4(vC * (1.0 - 0.7 * f), uAlpha);',
    '}'
  ].join('\n');

  // 单位立方体（36 顶点，逐面法线）
  function cubeData() {
    var f = [
      [[1, 0, 0], [.5, -.5, -.5], [.5, .5, -.5], [.5, .5, .5], [.5, -.5, .5]],
      [[-1, 0, 0], [-.5, -.5, .5], [-.5, .5, .5], [-.5, .5, -.5], [-.5, -.5, -.5]],
      [[0, 1, 0], [-.5, .5, -.5], [-.5, .5, .5], [.5, .5, .5], [.5, .5, -.5]],
      [[0, -1, 0], [-.5, -.5, .5], [-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5]],
      [[0, 0, 1], [-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]],
      [[0, 0, -1], [.5, -.5, -.5], [-.5, -.5, -.5], [-.5, .5, -.5], [.5, .5, -.5]]
    ];
    var a = [];
    for (var i = 0; i < f.length; i++) {
      var n = f[i][0], q = f[i].slice(1);
      var idx = [0, 1, 2, 0, 2, 3];
      for (var k = 0; k < 6; k++) {
        var v = q[idx[k]];
        a.push(v[0], v[1], v[2], n[0], n[1], n[2]);
      }
    }
    return new Float32Array(a);
  }

  function Renderer(canvas) {
    var gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' })
      || canvas.getContext('experimental-webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL 不可用');
    this.gl = gl; this.canvas = canvas;
    this.prog = this._prog(VS_MAIN, FS_MAIN, ['aPos', 'aNor', 'aCol']);
    this.lprog = this._prog(VS_LINE, FS_LINE, ['aPos', 'aCol']);
    this.cube = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cube);
    gl.bufferData(gl.ARRAY_BUFFER, cubeData(), gl.STATIC_DRAW);
    this.staticBuf = gl.createBuffer();
    this.staticCount = 0;
    this.lineBuf = gl.createBuffer();
    this.lineArr = new Float32Array(4096 * 6);
    this.lineCount = 0;
    this.proj = m4(); this.view = m4(); this.model = m4(); this.nor = new Float32Array(9);
    this.tmpM = m4();
    this.eye = [0, 2, 0];
    this.fogCol = [0.06, 0.09, 0.13];
    this.light = vnorm([0.45, 0.8, 0.35]);
    this.amb = [0.30, 0.33, 0.40];
    this.fogDen = 0.012;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
  }

  Renderer.prototype._sh = function (type, src) {
    var gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('着色器编译失败: ' + gl.getShaderInfoLog(s));
    return s;
  };
  Renderer.prototype._prog = function (vs, fs, attrs) {
    var gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this._sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, this._sh(gl.FRAGMENT_SHADER, fs));
    for (var i = 0; i < attrs.length; i++) gl.bindAttribLocation(p, i, attrs[i]);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('着色器链接失败: ' + gl.getProgramInfoLog(p));
    p.u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var j = 0; j < n; j++) { var info = gl.getActiveUniform(p, j); p.u[info.name] = gl.getUniformLocation(p, info.name); }
    return p;
  };

  /* ---- 静态几何批处理（地图，一次性上传，1 次 draw call） ---- */
  Renderer.prototype.beginStatic = function () { this._sb = []; };
  Renderer.prototype.pushBox = function (cx, cy, cz, sx, sy, sz, ry, col) {
    var a = this._sb, c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    var hx = sx / 2, hy = sy / 2, hz = sz / 2;
    var P = [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz],
    [hx, -hy, -hz], [hx, -hy, hz], [hx, hy, hz], [hx, hy, -hz]];
    var N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    function rot(p) { return [p[0] * c + p[2] * s + cx, p[1] + cy, -p[0] * s + p[2] * c + cz]; }
    function rotn(n) { return [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c]; }
    var v = [];
    for (var i = 0; i < 8; i++) v.push(rot(P[i]));
    var faces = [[4, 5, 6, 7, 0], [3, 2, 1, 0, 1], [7, 6, 2, 3, 2], [0, 1, 5, 4, 3], [5, 1, 2, 6, 4], [0, 4, 7, 3, 5]];
    for (var f = 0; f < faces.length; f++) {
      var F = faces[f], n = rotn(N[F[4]]);
      var q = [v[F[0]], v[F[1]], v[F[2]], v[F[3]]], idx = [0, 1, 2, 0, 2, 3];
      for (var k = 0; k < 6; k++) {
        var p = q[idx[k]];
        a.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
      }
    }
  };
  Renderer.prototype.endStatic = function () {
    var gl = this.gl;
    this.staticCount = this._sb.length / 9;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.staticBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this._sb), gl.STATIC_DRAW);
    this._sb = null;
  };

  /* ---- 帧 ---- */
  Renderer.prototype.resize = function () {
    var c = this.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.floor(c.clientWidth * dpr), h = Math.floor(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return w / Math.max(h, 1);
  };
  Renderer.prototype.begin = function (camPos, yaw, pitch, fovDeg) {
    var gl = this.gl, aspect = this.resize();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(this.fogCol[0], this.fogCol[1], this.fogCol[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    m4persp(this.proj, fovDeg * PI / 180, aspect, 0.05, 400);
    m4view(this.view, camPos, yaw, pitch);
    this.eye = camPos;
    var p = this.prog;
    gl.useProgram(p);
    gl.uniformMatrix4fv(p.u.uProj, false, this.proj);
    gl.uniformMatrix4fv(p.u.uView, false, this.view);
    gl.uniform3fv(p.u.uEye, this.eye);
    gl.uniform3fv(p.u.uLight, this.light);
    gl.uniform3fv(p.u.uAmb, this.amb);
    gl.uniform3fv(p.u.uFogCol, this.fogCol);
    gl.uniform1f(p.u.uFogDen, this.fogDen);
    gl.uniform1f(p.u.uGrid, 1);
    gl.uniform1f(p.u.uAlpha, 1);
    m4id(this.model);
    gl.uniformMatrix4fv(p.u.uModel, false, this.model);
    m3normal(this.nor, this.model);
    gl.uniformMatrix3fv(p.u.uNor, false, this.nor);
    gl.uniform1f(p.u.uEmis, 0);
    gl.uniform3f(p.u.uAmb, this.amb[0], this.amb[1], this.amb[2]);
    this._drawStatic();
  };
  Renderer.prototype._drawStatic = function () {
    if (!this.staticCount) return;
    var gl = this.gl, p = this.prog;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.staticBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 36, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 36, 24);
    gl.drawArrays(gl.TRIANGLES, 0, this.staticCount);
  };
  // 动态盒体（角色 / 道具 / 特效）
  Renderer.prototype.box = function (px, py, pz, sx, sy, sz, ry, col, emis, alpha) {
    var gl = this.gl, p = this.prog;
    gl.useProgram(p);
    if (alpha !== undefined && alpha < 1) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    }
    m4trs(this.model, px, py, pz, ry || 0, sx, sy, sz);
    gl.uniformMatrix4fv(p.u.uModel, false, this.model);
    m3normal(this.nor, this.model);
    gl.uniformMatrix3fv(p.u.uNor, false, this.nor);
    gl.disableVertexAttribArray(2);
    gl.vertexAttrib3f(2, col[0], col[1], col[2]);
    gl.uniform1f(p.u.uEmis, emis || 0);
    gl.uniform1f(p.u.uAlpha, alpha === undefined ? 1 : alpha);
    gl.uniform1f(p.u.uGrid, emis ? 0 : 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cube);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
    if (alpha !== undefined && alpha < 1) { gl.disable(gl.BLEND); gl.depthMask(true); gl.uniform1f(p.u.uAlpha, 1); }
    gl.uniform1f(p.u.uGrid, 1);
    gl.uniform1f(p.u.uEmis, 0);
    m4id(this.model);
    gl.uniformMatrix4fv(p.u.uModel, false, this.model);
    m3normal(this.nor, this.model);
    gl.uniformMatrix3fv(p.u.uNor, false, this.nor);
  };
  // 手持武器：清空深度后用相机空间坐标绘制
  Renderer.prototype.beginViewmodel = function () {
    var gl = this.gl, p = this.prog;
    gl.useProgram(p);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    m4id(this.view);
    gl.uniformMatrix4fv(p.u.uView, false, this.view);
    gl.uniformMatrix4fv(p.u.uProj, false, this.proj);
    gl.uniform1f(p.u.uGrid, 0);
    gl.uniform1f(p.u.uAlpha, 1);
    this.vm = true;
  };
  Renderer.prototype.endViewmodel = function () {
    var gl = this.gl, p = this.prog;
    this.vm = false;
    gl.uniform1f(p.u.uGrid, 1);
  };

  Renderer.prototype.beginLines = function () { this.lineCount = 0; };
  Renderer.prototype.line = function (a, b, col) {
    if (this.lineCount * 6 + 12 > this.lineArr.length) return;
    var o = this.lineCount * 6, L = this.lineArr;
    L[o] = a[0]; L[o + 1] = a[1]; L[o + 2] = a[2]; L[o + 3] = col[0]; L[o + 4] = col[1]; L[o + 5] = col[2];
    L[o + 6] = b[0]; L[o + 7] = b[1]; L[o + 8] = b[2]; L[o + 9] = col[0]; L[o + 10] = col[1]; L[o + 11] = col[2];
    this.lineCount += 2;
  };
  Renderer.prototype.endLines = function (alpha) {
    if (!this.lineCount) return;
    var gl = this.gl, p = this.lprog;
    gl.useProgram(p);
    gl.uniformMatrix4fv(p.u.uProj, false, this.proj);
    gl.uniformMatrix4fv(p.u.uView, false, this.view);
    gl.uniform3fv(p.u.uEye, this.eye);
    gl.uniform1f(p.u.uAlpha, alpha === undefined ? 0.85 : alpha);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.lineArr.subarray(0, this.lineCount * 6), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.disableVertexAttribArray(2);
    gl.drawArrays(gl.LINES, 0, this.lineCount);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    gl.enableVertexAttribArray(2);
  };

  /* --------------------------------------------------------------- 输入 */
  function Input(canvas) {
    this.keys = {}; this.pressed = {}; this.mouse = { dx: 0, dy: 0, left: false, right: false, wheel: 0 };
    this.locked = false; this.sens = 0.0022;
    var self = this;
    window.addEventListener('keydown', function (e) {
      var k = e.code || e.key;
      if (!self.keys[k]) self.pressed[k] = true;
      self.keys[k] = true;
      if (['Space', 'Tab', 'KeyB', 'KeyQ', 'KeyE', 'KeyV', 'KeyR', 'ShiftLeft', 'ControlLeft'].indexOf(k) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { self.keys[e.code || e.key] = false; });
    window.addEventListener('blur', function () { self.keys = {}; self.mouse.left = false; });
    canvas.addEventListener('mousedown', function (e) { if (e.button === 0) self.mouse.left = true; if (e.button === 2) self.mouse.right = true; });
    window.addEventListener('mouseup', function (e) { if (e.button === 0) self.mouse.left = false; if (e.button === 2) self.mouse.right = false; });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('wheel', function (e) {
      self.mouse.wheel += (e.deltaY > 0 ? 1 : -1);
      e.preventDefault();
    }, { passive: false });
    document.addEventListener('mousemove', function (e) {
      if (!self.locked) return;
      self.mouse.dx += e.movementX || 0;
      self.mouse.dy += e.movementY || 0;
    });
    document.addEventListener('pointerlockchange', function () { self.locked = document.pointerLockElement === canvas; });
  }
  Input.prototype.requestLock = function () { if (this.canvas && this.canvas.requestPointerLock) this.canvas.requestPointerLock(); };
  Input.prototype.down = function (k) { return !!this.keys[k]; };
  Input.prototype.hit = function (k) { var v = !!this.pressed[k]; this.pressed[k] = false; return v; };
  Input.prototype.takeMouse = function () { var d = [this.mouse.dx, this.mouse.dy]; this.mouse.dx = 0; this.mouse.dy = 0; return d; };
  // 滚轮：返回本帧累计滚动格数（正=向下滚=下一把武器），读取后清零
  Input.prototype.takeWheel = function () { var v = this.mouse.wheel; this.mouse.wheel = 0; return v; };
  Input.prototype.endFrame = function () { this.pressed = {}; };

  /* -------------------------------------------------------- 程序化音效 */
  /* =========================================================================
   *  程序化音效 —— 按真实枪械声学数据合成
   *
   *  真实枪声 = 「两次冲击」+ 尾音（见 data.js 顶部声学注释）：
   *    ① 膛口爆震 muzzle blast   推进气体急剧膨胀，3–12 ms，低频为主
   *    ② 弹道激波 shockwave      超音速弹头锥形激波，200–400 μs，尖锐高频
   *    ③ 环境反射 tail           巷战/室内混响
   *  另加：枪机机械声（拉栓/套筒循环）、距离衰减与空气高频吸收。
   * ========================================================================= */
  function Audio2() {
    this.ctx = null; this.master = null; this.enabled = true;
    this._nb = null;          // 复用噪声 buffer
    this._ir = {};            // 复用的混响脉冲响应
    // ---- 音频图寿命管理（本次修复的核心）----
    // 旧实现每发枪都新建一个 ConvolverNode + 十余个节点且**从不 disconnect**，
    // 实测 300 发 = 5100 个常驻节点（其中 300 个混响器）。
    // 10 个 AI 全自动交火几回合后音频线程必然过载 → 卡顿 / 爆音 / 变哑 / 静音。
    this.reverbIn = null; this.conv = null; this.wet = null;  // 全局共享混响总线
    this._voices = 0; this.MAX_VOICES = 28;                   // 同时在播的声部上限
  }
  Audio2.prototype.init = function () {
    try {
      if (!this.ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { this.enabled = false; return; }
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.55;
        // 总线限幅，避免连射时爆音削波
        var comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 12;
        comp.ratio.value = 8; comp.attack.value = 0.002; comp.release.value = 0.18;
        this.master.connect(comp); comp.connect(this.ctx.destination);
        // 混响器全局只建一个：每发枪只改自己的「湿量」，不再新建 ConvolverNode
        this.reverbIn = this.ctx.createGain(); this.reverbIn.gain.value = 1;
        this.conv = this.ctx.createConvolver(); this.conv.buffer = this._reverbIR(0.5);
        this.wet = this.ctx.createGain(); this.wet.gain.value = 0.42;
        this.reverbIn.connect(this.conv); this.conv.connect(this.wet);
        this.wet.connect(this.master);
      }
    } catch (e) { this.enabled = false; return; }
    this.unlock();
  };
  /* 浏览器自动播放策略：AudioContext 可能以 suspended 创建，
   * 或切后台 / ESC 后被挂起。旧版 init() 有 `if (this.ctx) return`，
   * 之后**再也不会 resume** —— 表现就是「玩着玩着突然没声音了」。*/
  Audio2.prototype.unlock = function () {
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended' && this.ctx.resume) {
      try { var pr = this.ctx.resume(); if (pr && pr.catch) pr.catch(function () {}); } catch (e) {}
    }
  };
  Audio2.prototype.ready = function () {
    if (!this.enabled || !this.ctx) return false;
    if (this.ctx.state === 'suspended') this.unlock();
    return this.ctx.state !== 'closed';
  };

  // 预生成并复用一段白噪声（避免每次射击都现算数万个采样）
  Audio2.prototype._noiseBuf = function () {
    if (this._nb) return this._nb;
    var c = this.ctx, n = Math.floor(c.sampleRate * 1.0);
    var b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this._nb = b; return b;
  };
  Audio2.prototype.noise = function () {
    var c = this.ctx;
    var s = c.createBufferSource();
    s.buffer = this._noiseBuf();
    s.loop = true; s.loopStart = 0; s.loopEnd = 1.0;
    return s;
  };
  // 启播：从随机偏移量开始，避免连续射击听起来完全一样
  Audio2.prototype._startNoise = function (src, t, dur) {
    try { src.start(t, Math.random() * 0.8); } catch (e) { src.start(t); }
    src.stop(t + dur);
  };
  /* 一个「声部」播完后把所有临时节点从音频图上摘掉。
   * src 必须是该声部里持续时间最长的那个 source。 */
  Audio2.prototype._release = function (src, nodes) {
    var self = this;
    this._voices++;
    src.onended = function () {
      try { src.disconnect(); } catch (e) {}
      for (var i = 0; i < nodes.length; i++) { try { nodes[i].disconnect(); } catch (e) {} }
      self._voices = Math.max(0, self._voices - 1);
    };
  };

  // 程序生成混响脉冲响应（按尾音长度缓存，现在只在 init 时调用一次）
  Audio2.prototype._reverbIR = function (tail) {
    var key = tail.toFixed(2);
    if (this._ir[key]) return this._ir[key];
    var c = this.ctx, n = Math.max(1, Math.floor(c.sampleRate * tail));
    var b = c.createBuffer(2, n, c.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = b.getChannelData(ch);
      for (var i = 0; i < n; i++) {
        var t = i / n;
        var env = Math.pow(1 - t, 1.7);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      var taps = [0.017, 0.031, 0.049, 0.071, 0.103];
      for (var k = 0; k < taps.length; k++) {
        var idx = Math.floor(taps[k] * c.sampleRate) + (ch ? 37 : 0);
        if (idx < n) d[idx] += (0.55 - k * 0.09) * (ch ? -1 : 1);
      }
    }
    this._ir[key] = b; return b;
  };

  /* 距离衰减：MIN + (1-MIN) * REF/(REF+dist)
   * 地图扩大两倍后 AI 交火距离同步翻倍（100–200m 常见），
   * REF 从 18m 放宽到 30m，否则远处枪声会轻到像没开枪。
   * 0m→1.00 | 30m→0.61 | 100m→0.40 | 200m→0.32（下限 0.22） */
  function dfFalloff(dist) {
    var MIN = 0.22, REF = 30;
    return MIN + (1 - MIN) * (REF / (REF + dist));
  }
  DF.dfFalloff = dfFalloff;

  /* ------------------------------------------------------------- 枪声
   * 分层合成：爆震主体 / 低频冲击 / 弹道激波 / 枪机机械声 / 环境尾音
   */
  Audio2.prototype.shot = function (id, tier, opt) {
    if (!this.ready()) return;
    opt = opt || {};
    var dist = Math.max(0.5, opt.dist || 0);
    // 音频线程满载时丢弃「远处」的枪声，本地玩家自己的枪永远保留
    if (this._voices >= this.MAX_VOICES && dist > 6) return;
    var c = this.ctx, t = c.currentTime;
    var A = (DF.accOf ? DF.accOf(id, tier) : null) ||
      { peak: 1400, blast: 0.006, spl: 1.1, crack: 0.4, thump: 150, tail: 0.3, action: 0.3 };

    var delay = Math.min(0.35, dist / 343);
    var vol = (opt.vol === undefined ? 1 : opt.vol);
    // 声部越多，新增声部越轻 —— 避免 10 把全自动叠在一起削波
    var load = 1 - Math.min(0.55, this._voices / this.MAX_VOICES * 0.55);
    var dv = vol * dfFalloff(dist) * load;
    if (dv < 0.02) return;
    var airLP = Math.max(2600, 17000 - dist * 95);
    var t0 = t + delay;

    var out = c.createGain(); out.gain.value = dv;
    var wetV = c.createGain(); wetV.gain.value = 0.28 + Math.min(0.35, A.tail * 0.55);
    out.connect(this.master);
    out.connect(wetV); wetV.connect(this.reverbIn);   // 共享混响总线
    var nodes = [out, wetV];

    // ---------- ① 膛口爆震主体：带通噪声，中心 = 该枪峰值频率 ----------
    var bd = A.blast;
    var bodyDur = bd + 0.20;
    var s1 = this.noise();
    var bp = c.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = A.peak; bp.Q.value = 1.1;
    var bp1b = c.createBiquadFilter();
    bp1b.type = 'bandpass'; bp1b.frequency.value = A.peak; bp1b.Q.value = 1.1;
    var lp1 = c.createBiquadFilter();
    lp1.type = 'lowpass'; lp1.frequency.value = Math.min(airLP, A.peak * 1.8);
    var g1 = c.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.linearRampToValueAtTime(1.45 * A.spl, t0 + 0.0016);
    g1.gain.exponentialRampToValueAtTime(0.55 * A.spl, t0 + bd);
    g1.gain.exponentialRampToValueAtTime(0.10 * A.spl, t0 + bd * 4 + 0.05);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + bodyDur);
    s1.connect(bp); bp.connect(bp1b); bp1b.connect(lp1); lp1.connect(g1); g1.connect(out);
    this._startNoise(s1, t0, bodyDur + 0.02);
    nodes.push(bp, bp1b, lp1, g1);

    // ---------- ② 膛内低频冲击「砰」：下扫正弦 ----------
    var o = c.createOscillator(), og = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(A.thump, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(28, A.thump * 0.28), t0 + bd * 2.2);
    var thumpDur = bd * 2.6 + 0.05;
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.linearRampToValueAtTime(0.46 * A.spl, t0 + 0.002);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + thumpDur);
    o.connect(og); og.connect(out);
    o.start(t0); o.stop(t0 + thumpDur + 0.02);
    nodes.push(o, og);

    // ---------- ③ 弹道激波 crack：超音速弹头才有 ----------
    if (A.crack > 0.02) {
      var s2 = this.noise();
      var hp = c.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = Math.min(airLP, 2600);
      var bp2 = c.createBiquadFilter();
      bp2.type = 'bandpass'; bp2.frequency.value = Math.min(airLP, 5200); bp2.Q.value = 0.9;
      var g2 = c.createGain();
      var t1 = t0 + 0.0002;
      g2.gain.setValueAtTime(0.0001, t1);
      g2.gain.linearRampToValueAtTime(0.55 * A.crack * A.spl, t1 + 0.0004);
      g2.gain.exponentialRampToValueAtTime(0.0001, t1 + 0.05);
      s2.connect(hp); hp.connect(bp2); bp2.connect(g2); g2.connect(out);
      this._startNoise(s2, t1, 0.06);
      nodes.push(s2, hp, bp2, g2);
    }

    // ---------- ④ 枪机机械声 ----------
    if (A.action > 0.02) {
      var ta = t0 + 0.045 + Math.random() * 0.03;
      var s3 = this.noise();
      var bp3 = c.createBiquadFilter();
      bp3.type = 'bandpass'; bp3.frequency.value = 2400 + Math.random() * 900; bp3.Q.value = 6.5;
      var g3 = c.createGain();
      g3.gain.setValueAtTime(0.0001, ta);
      g3.gain.linearRampToValueAtTime(0.20 * A.action, ta + 0.001);
      g3.gain.exponentialRampToValueAtTime(0.0001, ta + 0.055);
      s3.connect(bp3); bp3.connect(g3); g3.connect(out);
      this._startNoise(s3, ta, 0.07);
      nodes.push(s3, bp3, g3);
    }
    // s1 是最长的 source，用它统一释放整个声部
    this._release(s1, nodes);
  };

  // 爆炸：低频轰鸣 + 长尾音
  Audio2.prototype.explode = function () {
    if (!this.ready()) return;
    if (this._voices >= this.MAX_VOICES) return;
    var c = this.ctx, t = c.currentTime, d = 1.5;
    var src = this.noise(), lp = c.createBiquadFilter(), g = c.createGain();
    lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(1.3, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    this._startNoise(src, t, d + 0.05);
    var o = c.createOscillator(), og = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(24, t + 0.7);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(1.0, t + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.95);
    this._release(src, [o, lp, g, og]);
  };

  Audio2.prototype.beep = function (freq, dur, vol, type, force) {
    if (!this.ready()) return;
    // force：炸药包提示音（安放 / 拆弹 / 倒计时）优先级高于枪声，
    // 声部满载时也不该被挤掉，否则激战中会听不到拆包/引爆提示。
    if (!force && this._voices >= this.MAX_VOICES) return;
    dur = dur || 0.08;
    var c = this.ctx, t = c.currentTime;
    var o = c.createOscillator(), g = c.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol || 0.22, t + Math.min(0.008, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
    this._release(o, [g]);
  };
  // 脚步：按距离衰减
  Audio2.prototype.step = function (v, dist) {
    if (!this.ready()) return;
    if (this._voices >= this.MAX_VOICES) return;
    var c = this.ctx, t = c.currentTime, d = 0.075;
    var dv = (v || 1) * Math.min(1, 6 / (Math.max(0, dist || 0) + 1.5));
    if (dv < 0.01) return;
    var src = this.noise(), bp = c.createBiquadFilter(), g = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 380 + Math.random() * 200; bp.Q.value = 0.9;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14 * dv, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    this._startNoise(src, t, d + 0.02);
    this._release(src, [bp, g]);
  };
  Audio2.prototype.thud = function () { this.beep(120, 0.12, 0.15, 'sine'); };
  Audio2.prototype.hitmark = function () { this.beep(1500, 0.05, 0.16, 'square'); };

  /* ------------------------------------------------- 炸药包专用提示音
   * 真实 C4 的滴答会随剩余时间**越来越急**，不是每 10 秒才响一声。
   * 分开做成独立 cue，避免与 UI beep 混在一起。 */
  Audio2.prototype.bombCue = function (kind, urgency) {
    if (!this.ready()) return;
    var u = urgency || 0;                     // 0..1，越接近引爆越大
    switch (kind) {
      case 'pickup':  this.beep(760, 0.07, 0.20, 'square', true); break;
      case 'drop':    this.beep(240, 0.10, 0.16, 'sawtooth', true); break;
      case 'plant':   this.beep(420, 0.09, 0.20, 'square', true); break;   // 每 0.5s 一次
      case 'planted': this.beep(880, 0.10, 0.26, 'square', true);
                      setTimeout((function (self) { return function () { self.beep(1320, 0.16, 0.24, 'square', true); }; })(this), 110);
                      break;
      case 'defuse':  this.beep(560, 0.06, 0.14, 'sine', true); break;
      case 'defused': this.beep(1200, 0.12, 0.24, 'sine', true); break;
      case 'tick':    this.beep(1500 + u * 500, 0.035 + u * 0.015, 0.13 + u * 0.12, 'square', true); break;
      case 'boom':    this.beep(1900, 0.05, 0.20, 'sawtooth', true); break;
      default:        this.beep(660, 0.08, 0.18, 'square', true);
    }
  };

  /* --------------------------------------------------------------- 导出 */
  DF.M = {
    PI: PI, TAU: TAU, clamp: clamp, lerp: lerp, rnd: rnd, rndi: rndi, pick: pick,
    angDiff: angDiff, angLerp: angLerp, v3: v3, vadd: vadd, vsub: vsub, vmul: vmul,
    vdot: vdot, vlen: vlen, vdist: vdist, vnorm: vnorm, vcross: vcross,
    dirFrom: dirFrom, m4: m4, m4id: m4id, m4mul: m4mul, m4persp: m4persp, m4view: m4view,
    m4trs: m4trs, m4inv: m4inv, m3normal: m3normal, rayAABB: rayAABB
  };
  DF.Renderer = Renderer;
  DF.Input = Input;
  DF.Audio2 = Audio2;
})(window);
