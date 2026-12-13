/* =============================================================================
 *  sfx.js —— 真实枪声资源管理器
 *
 *  1. 优先播放 sfx/ 目录下的真实录音（CC0，清单见 sfx/manifest.json）
 *  2. 任何文件缺失 / 加载失败 → 自动回退到程序化合成音（core.js Audio2）
 *  3. 播放时做：随机变体、随机音高、距离衰减、空气高频吸收、并发限流
 *
 *  目录约定：sfx/<类别>/<文件名>
 * ============================================================================= */
(function (root) {
  'use strict';
  var DF = root.DF || (root.DF = {});

  /* ------------------------------------------------ 33 把枪 → 音频类别 */
  var GUN_GROUP = {
    g17: 'pistol', qsz92g: 'pistol', b93r: 'pistol', g18: 'pistol',
    m1911: 'pistol', deagle: 'pistol',
    revolver: 'revolver',
    mp5: 'smg', smg45: 'smg', vector: 'smg', thompson: 'smg', mp7: 'smg',
    warrior: 'rifle', qbz951: 'rifle', m4a1: 'rifle', akm: 'rifle',
    aug: 'rifle', scarch: 'rifle', kc17: 'rifle', mdr: 'rifle',
    asval: 'rifle', mk4: 'rifle', k437: 'rifle',
    sks: 'sniper', sr25: 'sniper', m700: 'sniper',
    sp25: 'sniper', m72: 'sniper', m82: 'sniper', awm: 'sniper',
    s12k: 'shotgun', fs12: 'shotgun',
    pkm: 'lmg'
  };

  // 每类别要加载的文件（与 manifest.json 的 path 一致）
  var GROUP_FILES = {
    pistol: ['pistol/pistol_357_01.ogg', 'pistol/pistol_22mag_01.ogg',
      'pistol/pistol_9mm_close_01.ogg', 'pistol/pistol_9mm_15m_01.ogg',
      'pistol/pistol_synth2_01.ogg', 'pistol/pistol_indoor_01.ogg'],
    revolver: ['revolver/revolver_01.ogg'],
    smg: ['smg/smg_9mm_mg_01.ogg', 'smg/smg_machine_001_01.ogg',
      'smg/smg_assault_01.ogg', 'smg/smg_layered_01.ogg'],
    rifle: ['rifle/rifle_ak47_01.ogg', 'rifle/rifle_ak47_close_01.ogg',
      'rifle/rifle_ak47_street_01.ogg', 'rifle/rifle_semiauto_01.ogg',
      'rifle/rifle_single_42.ogg', 'rifle/rifle_single_52.ogg'],
    sniper: ['sniper/sniper_m2010_01.ogg', 'sniper/sniper_m2010_03.ogg',
      'sniper/sniper_fire_01.ogg', 'sniper/sniper_soldier_01.ogg',
      'sniper/sniper_pixabay_01.ogg'],
    shotgun: ['shotgun/shotgun_skeet_01.ogg', 'shotgun/shotgun_winchester_01.ogg',
      'shotgun/shotgun_clay_01.ogg', 'shotgun/shotgun_lilmati_01.ogg'],
    lmg: ['lmg/lmg_50cal_01.ogg', 'lmg/lmg_burst_01.ogg',
      'lmg/lmg_burst_clean_01.ogg', 'lmg/lmg_loop_10.ogg'],
    mech: ['mech/mech_cock_hammer.ogg', 'mech/mech_cock_3.ogg',
      'mech/mech_reload_pistol.ogg', 'mech/mech_reload_mag.ogg',
      'mech/mech_dryfire.ogg', 'mech/mech_ricochet.ogg', 'mech/mech_ar15_01.ogg']
  };

  /* ---------------------------------------------------------- 管理器 */
  function Sfx(ctx, master, synth) {
    this.ctx = ctx;
    this.master = master;
    this.synth = synth;              // 回退用的合成音引擎
    this.bank = {};                  // 类别 → [AudioBuffer]
    this.ok = {};                    // 类别 → 是否已有真实素材
    this.loaded = false;
    this.lastAt = {};                // 并发限流：类别 → 上次播放时间
    this.playing = 0;                // 当前同时在播的音源数
    this.MAX_VOICES = 14;            // 超过则压低音量而非丢弃（避免连射突然没声）
  }

  // 顺序加载全部素材；单个失败不影响其他
  Sfx.prototype.load = function (base, cb) {
    if (!this.ctx) { cb && cb(0); return; }
    if (this.ctx.state === 'suspended' && this.ctx.resume) {
      try { this.ctx.resume(); } catch (e) {}
    }
    // file:// 下浏览器会拦截 fetch（CORS），直接走合成音，不在控制台刷错误
    if (location.protocol === 'file:') {
      this.loaded = true; this.fileBlocked = true;
      console.log('[sfx] file:// 协议，浏览器拦截素材加载 → 使用程序合成音');
      cb && cb(0); return;
    }
    var self = this, keys = Object.keys(GROUP_FILES), ki = 0, count = 0;
    (function nextGroup() {
      if (ki >= keys.length) { self.loaded = true; cb && cb(count); return; }
      var g = keys[ki++];
      self.bank[g] = [];
      // 同一条目尝试多种扩展名，下载到的格式不一致也能用
    var files = [];
    GROUP_FILES[g].forEach(function (f) {
      var stem = f.replace(/\.(ogg|mp3|wav|m4a|flac)$/i, '');
      files.push(stem + '.ogg', stem + '.mp3', stem + '.wav', stem + '.m4a');
    });
    var fi = 0;
      (function nextFile() {
        if (fi >= files.length) {
          self.ok[g] = self.bank[g].length > 0;
          nextGroup(); return;
        }
        var f = files[fi++];
        fetch(base + f)
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
          .then(function (ab) { return self.ctx.decodeAudioData(ab); })
          .then(function (buf) { self.bank[g].push({ f: f, b: buf }); count++; nextFile(); })
          .catch(function () { nextFile(); });   // 缺文件直接跳过
      })();
    })();
  };

  // 取该类别的一个随机变体
  Sfx.prototype.pick = function (group) {
    var arr = this.bank[group];
    if (!arr || !arr.length) return null;
    return arr[(Math.random() * arr.length) | 0].b;
  };
  // 按文件名精确取（用于机械声这类需要区分用途的素材）
  Sfx.prototype.pickNamed = function (group, stems) {
    var arr = this.bank[group];
    if (!arr || !arr.length) return null;
    var hit = [];
    for (var i = 0; i < arr.length; i++) {
      for (var k = 0; k < stems.length; k++) {
        if (arr[i].f.indexOf(stems[k]) >= 0) { hit.push(arr[i].b); break; }
      }
    }
    if (!hit.length) return null;
    return hit[(Math.random() * hit.length) | 0];
  };

  /* ---------------------------------------------------------- 播放枪声
   * gunId  武器 id（决定用哪个类别 + 回退时的声学参数）
   * tier   档位（回退用）
   * opt    { dist 距离米, vol 音量系数 }
   */
  Sfx.prototype.shot = function (gunId, tier, opt) {
    opt = opt || {};
    var dist = Math.max(0.5, opt.dist || 0);
    var vol = (opt.vol === undefined) ? 1 : opt.vol;
    var group = GUN_GROUP[gunId] || 'rifle';
    var buf = this.pick(group);

    // ---- 无真实素材 → 回退合成音
    if (!buf) {
      if (this.synth) this.synth.shot(gunId, tier, { dist: dist, vol: vol });
      return;
    }

    var c = this.ctx, t = c.currentTime;

    // 距离衰减：与合成音一致（远处仍可闻，避免「AI 开枪没声音」）
    var FO = (DF.dfFalloff || function (d) { return 0.22 + 0.78 * (30 / (30 + d)); });
    var dv = vol * FO(dist);
    if (dv < 0.02) return;
    // 连射时若声部已满，压低而非丢弃
    if (this.playing >= this.MAX_VOICES) dv *= 0.35;
    var t0 = t + Math.min(0.35, dist / 343);

    // 并发限流：同一类别 25ms 内不重复触发（防止同一帧多次开火糊成一片）
    var now = c.currentTime;
    if (this.lastAt[group] && now - this.lastAt[group] < 0.025) dv *= 0.5;
    this.lastAt[group] = now;

    var src = c.createBufferSource();
    src.buffer = buf;
    // 随机音高：±6%，避免连射听起来像复读机
    src.playbackRate.value = 0.94 + Math.random() * 0.12;

    var g = c.createGain();
    g.gain.value = dv;

    // 空气高频吸收：越远越闷
    var lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(2600, 17000 - dist * 95);

    // 立体声：按到听者的左右方位做轻微声像（简单起见用随机数做宽度）
    var pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) pan.pan.value = Math.max(-0.8, Math.min(0.8, (Math.random() * 2 - 1) * 0.5));

    src.connect(lp);
    if (pan) { lp.connect(pan); pan.connect(g); } else { lp.connect(g); }
    g.connect(this.master);

    var self = this;
    // 播完把整条链从音频图上摘掉（旧版只减计数、不断开 → 节点无限累积）
    src.onended = function () {
      self.playing = Math.max(0, self.playing - 1);
      try { src.disconnect(); } catch (e) {}
      try { lp.disconnect(); } catch (e) {}
      if (pan) { try { pan.disconnect(); } catch (e) {} }
      try { g.disconnect(); } catch (e) {}
    };
    this.playing++;
    try { src.start(t0); } catch (e) { this.playing = Math.max(0, this.playing - 1); return; }
  };

  /* ------------------------------------------------- 机械声（上膛/换弹等） */
  Sfx.prototype.mech = function (kind, vol) {
    var map = {
      cock: ['mech_cock_hammer', 'mech_cock_3', 'mech_ar15_01'],
      reload: ['mech_reload_pistol', 'mech_reload_mag'],
      dry: ['mech_dryfire'],
      ricochet: ['mech_ricochet']
    };
    var stems = map[kind];
    if (!stems) return false;
    var buf = this.pickNamed('mech', stems);
    if (!buf) return false;                 // 缺素材 → 交给调用方决定是否回退
    var c = this.ctx;
    if (!c) return false;
    var src = c.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = 0.95 + Math.random() * 0.1;
    var g = c.createGain(); g.gain.value = (vol === undefined ? 1 : vol);
    src.connect(g); g.connect(this.master);
    src.onended = function () {
      try { src.disconnect(); } catch (e) {}
      try { g.disconnect(); } catch (e) {}
    };
    try { src.start(); } catch (e) { return false; }
    return true;
  };

  /* -------------------------------------------- 非枪声：代理到合成音引擎 */
  Sfx.prototype.explode = function () { if (this.synth) this.synth.explode(); };
  Sfx.prototype.beep = function (f, d, v, t) { if (this.synth) this.synth.beep(f, d, v, t); };
  Sfx.prototype.thud = function () { if (this.synth) this.synth.thud(); };
  Sfx.prototype.hitmark = function () { if (this.synth) this.synth.hitmark(); };
  Sfx.prototype.step = function (v, d) { if (this.synth) this.synth.step(v, d); };
  Sfx.prototype.bombCue = function (kind, u) { if (this.synth) this.synth.bombCue(kind, u); };
  Sfx.prototype.unlock = function () { if (this.synth && this.synth.unlock) this.synth.unlock(); };

  // 统计：哪些类别用上了真实素材
  Sfx.prototype.status = function () {
    var out = { real: [], synth: [] };
    for (var g in GROUP_FILES) {
      if (g === 'mech') continue;
      (this.bank[g] && this.bank[g].length ? out.real : out.synth).push(g);
    }
    out.mech = (this.bank.mech && this.bank.mech.length) ? 'real' : 'synth';
    return out;
  };

  DF.Sfx = Sfx;
  DF.GUN_GROUP = GUN_GROUP;
  DF.GROUP_FILES = GROUP_FILES;
})(window);
