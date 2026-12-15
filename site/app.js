/* Slideshow iCloud — compatível com Safari 9 / iOS 9 (só ES5: sem fetch, sem => nem let). */
(function () {
  'use strict';

  var CFG = window.SLIDESHOW_CONFIG || {};
  var BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

  var EFFECTS = {
    'fade': 'Fade',
    'slide-left': 'Slide ←', 'slide-right': 'Slide →', 'slide-up': 'Slide ↑', 'slide-down': 'Slide ↓',
    'push': 'Push',
    'zoom-in': 'Zoom in', 'zoom-out': 'Zoom out',
    'kenburns': 'Ken Burns',
    'flip-h': 'Flip 3D horizontal', 'flip-v': 'Flip 3D vertical',
    'rotate-zoom': 'Rotate + zoom',
    'curtain': 'Cortina', 'iris': 'Íris',
    'blinds': 'Persianas', 'mosaic': 'Mosaico'
  };

  var DEFAULTS = {
    interval: 12,
    duration: 1.0,
    order: 'random',
    blurBg: true,
    effects: Object.keys(EFFECTS),
    dimStart: '23:30',
    dimEnd: '06:30',
    dimLevel: 0.4,
    reloadHours: 4,
    refreshMinutes: 10
  };

  /* ---------- armazenamento seguro ---------- */
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* cheio ou bloqueado */ } }

  function loadSettings() {
    var s = {};
    var k;
    for (k in DEFAULTS) s[k] = DEFAULTS[k];
    try {
      var saved = JSON.parse(lsGet('slideshow.settings') || '{}');
      // dimLevel é fixo (fora da tela de configurações): ignora valor antigo salvo
      for (k in saved) if (k in DEFAULTS && k !== 'dimLevel') s[k] = saved[k];
    } catch (e) { /* ignora */ }
    // parâmetros na URL têm prioridade (ex.: ?interval=20&effects=fade,iris)
    var q = window.location.search.replace(/^\?/, '').split('&');
    for (var i = 0; i < q.length; i++) {
      var p = q[i].split('=');
      var key = decodeURIComponent(p[0] || '');
      if (!(key in DEFAULTS) || p.length < 2) continue;
      var val = decodeURIComponent(p[1]);
      if (key === 'effects') s[key] = val.split(',');
      else if (typeof DEFAULTS[key] === 'number') s[key] = parseFloat(val);
      else if (typeof DEFAULTS[key] === 'boolean') s[key] = val === '1' || val === 'true';
      else s[key] = val;
    }
    s.effects = s.effects.filter(function (e) { return e in EFFECTS; });
    return s;
  }

  var S = loadSettings();

  /* ---------- elementos ---------- */
  var stage = document.getElementById('stage');
  var dimEl = document.getElementById('dim');
  var statusEl = document.getElementById('status');
  var hintEl = document.getElementById('hint');
  var gearEl = document.getElementById('gear');
  var panelEl = document.getElementById('panel');
  var form = document.getElementById('settings');
  var video = document.getElementById('nosleep');

  function setStatus(t) { statusEl.textContent = t || ''; }

  /* ---------- diagnóstico persistente ----------
   * Cada abertura da página é uma "sessão". O localStorage guarda quantas vezes
   * a página iniciou, quando cada sessão começou, até quando esteve no ar, como
   * terminou e as últimas linhas do log. Se o iOS encerrar a página (ex.: falta
   * de memória), a sessão fica sem motivo de fim, e o ?debug=1 da abertura
   * seguinte mostra isso. */
  var DIAG_KEY = 'slideshow.diag';
  var DIAG_LINES = 30;
  var t0 = Date.now();
  var diag = (function () {
    var d = null;
    try { d = JSON.parse(lsGet(DIAG_KEY) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') d = {};
    d.starts = (d.starts || 0) + 1;
    if (!(d.hist instanceof Array)) d.hist = [];
    if (d.cur) {
      d.prev = d.cur;
      d.prev.log = d.prev.log || [];
      d.hist.unshift({ n: d.cur.n, start: d.cur.start, dur: d.cur.alive - d.cur.start, shown: d.cur.shown, end: d.cur.end || null });
      if (d.hist.length > 12) d.hist.length = 12;
    }
    d.cur = { n: d.starts, start: t0, alive: t0, shown: 0, saved: 0, end: null, log: [] };
    return d;
  })();

  function diagSave() { lsSet(DIAG_KEY, JSON.stringify(diag)); }

  /** Marca o motivo do fim desta sessão (antes de um reload feito pelo código). */
  function diagEnd(reason) {
    diag.cur.end = reason;
    diag.cur.alive = Date.now();
    diagSave();
  }

  // tempo no ar: atualizado a cada 10 s
  setInterval(function () { diag.cur.alive = Date.now(); diagSave(); }, 10000);

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function fmtDur(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60);
    if (m < 60) return m + 'min ' + pad2(s % 60) + 's';
    return Math.floor(m / 60) + 'h ' + pad2(m % 60) + 'min';
  }

  /* log: sempre guardado no diagnóstico; na tela com ?debug=1 ou com
   * "Diagnóstico na tela" ligado nas configurações (fica gravado no aparelho) */
  var DEBUG = /[?&]debug=1/.test(window.location.search) || lsGet('slideshow.debug') === '1';
  var logEl = null;
  var prevEl = null;
  function log(msg) {
    var now = Date.now();
    var line = clock(now) + ' +' + Math.round((now - t0) / 1000) + 's  ' + String(msg).slice(0, 200);
    var L = diag.cur.log;
    L.push(line);
    if (L.length > DIAG_LINES) L.splice(0, L.length - DIAG_LINES);
    diag.cur.alive = now;
    diagSave();
    if (!DEBUG) return;
    if (!logEl) {
      logEl = document.createElement('pre');
      logEl.style.cssText = 'position:fixed;left:0;top:0;right:0;max-height:45%;overflow:hidden;margin:0;' +
        'padding:8px;background:rgba(0,0,0,.75);color:#7f7;font:12px Menlo,monospace;z-index:99;' +
        'white-space:pre-wrap;pointer-events:none';
      document.body.appendChild(logEl);
    }
    logEl.textContent = (line + '\n' + logEl.textContent).slice(0, 4000);
  }

  /** Com o diagnóstico ligado: resumo da sessão anterior no rodapé da tela. */
  function showPrevSession() {
    if (!DEBUG || prevEl) return;
    var p = diag.prev;
    var out = ['Inícios registrados: ' + diag.starts];
    if (!p) {
      out.push('Nenhuma sessão anterior registrada.');
    } else {
      out.push('Sessão anterior (#' + p.n + '): ' + clock(p.start) + ' → ' + clock(p.alive) +
        ', ficou no ar ' + fmtDur(p.alive - p.start) + ', ' + (p.shown || 0) + ' fotos exibidas, ' +
        (p.saved || 0) + ' salvas na reserva');
      out.push('Como terminou: ' + (p.end ||
        'SEM AVISO (o iOS fechou a página: provável falta de memória ou travamento do Safari)'));
      out.push('Últimas linhas do log dela:');
      out = out.concat(p.log.slice(-12));
    }
    if (diag.hist.length > 1) {
      out.push('Sessões recentes:');
      for (var i = 0; i < diag.hist.length; i++) {
        var h = diag.hist[i];
        out.push('  #' + h.n + ' ' + clock(h.start) + '  ' + fmtDur(h.dur) + '  ' + (h.shown || 0) + ' fotos  ' +
          (h.end ? 'fim: ' + h.end : 'fim SEM AVISO'));
      }
    }
    prevEl = document.createElement('pre');
    prevEl.style.cssText = 'position:fixed;left:0;bottom:0;right:0;max-height:50%;overflow:hidden;margin:0;' +
      'padding:8px;background:rgba(40,0,0,.8);color:#fc8;font:12px Menlo,monospace;z-index:99;' +
      'white-space:pre-wrap;pointer-events:none';
    prevEl.textContent = out.join('\n');
    document.body.appendChild(prevEl);
  }

  /** Liga/desliga o diagnóstico na tela na hora, sem recarregar. */
  function setDebug(on) {
    if (on === DEBUG) return;
    DEBUG = on;
    if (on) {
      showPrevSession();
      // mostra o que já foi registrado nesta sessão
      var L = diag.cur.log.slice().reverse();
      log('diagnóstico na tela ligado');
      if (logEl) logEl.textContent = (logEl.textContent + L.join('\n')).slice(0, 4000);
    } else {
      log('diagnóstico na tela desligado');
      if (logEl) { logEl.parentNode.removeChild(logEl); logEl = null; }
      if (prevEl) { prevEl.parentNode.removeChild(prevEl); prevEl = null; }
    }
  }

  window.onerror = function (m, src, line) { log('ERRO JS: ' + m + ' (' + line + ')'); };
  window.addEventListener('pagehide', function () {
    if (!diag.cur.end) diagEnd('página fechada ou recarregada fora do código (pagehide)');
  });
  window.addEventListener('pageshow', function (e) {
    // voltou do cache de navegação: a sessão continua
    if (e.persisted) { diag.cur.end = null; log('página reaberta do cache de navegação'); }
  });
  log('início #' + diag.starts + ' · ' + navigator.userAgent);
  log('tela ' + screen.width + 'x' + screen.height + ' @' + (window.devicePixelRatio || 1) + 'x · versão ' + (CFG.cacheVersion || '?'));
  showPrevSession();

  /* ---------- estado ---------- */
  var photos = [];          // lista atual {id,url,w,h,date}
  var queue = [];           // ids a exibir
  var currentId = null;
  var currentSlide = null;
  var pending = null;       // {photo, img, promise}
  var timer = null;
  var busy = false;
  var paused = false;
  var lastEffect = null;

  /* ---------- utilidades ---------- */
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rand(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[rand(arr.length)]; }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = rand(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function css(el, props) {
    for (var k in props) {
      var v = props[k];
      if (k === 'transform') { el.style.webkitTransform = v; el.style.transform = v; }
      else if (k === 'clipPath') { el.style.webkitClipPath = v; el.style.clipPath = v; }
      else if (k === 'transition') { el.style.webkitTransition = v; el.style.transition = v; }
      else if (k === 'transformOrigin') { el.style.webkitTransformOrigin = v; el.style.transformOrigin = v; }
      else el.style[k] = v;
    }
  }

  /** Anima transform/opacity/clip-path via transição CSS. Resolve ao terminar. */
  function tween(el, from, to, ms, ease, delay) {
    delay = delay || 0;
    css(el, { transition: 'none' });
    css(el, from);
    void el.offsetWidth; // força reflow para fixar o estado inicial
    var props = 'opacity ' + ms + 'ms ' + ease + ' ' + delay + 'ms, ' +
      '-webkit-transform ' + ms + 'ms ' + ease + ' ' + delay + 'ms, ' +
      'transform ' + ms + 'ms ' + ease + ' ' + delay + 'ms, ' +
      '-webkit-clip-path ' + ms + 'ms ' + ease + ' ' + delay + 'ms, ' +
      'clip-path ' + ms + 'ms ' + ease + ' ' + delay + 'ms';
    css(el, { transition: props });
    css(el, to);
    return wait(ms + delay + 40);
  }

  var EASE = 'cubic-bezier(.4,0,.2,1)';
  var EASE_IN = 'cubic-bezier(.5,0,.9,.5)';
  var EASE_OUT = 'cubic-bezier(.1,.5,.5,1)';

  /* ---------- imagens ---------- */
  /** Com a reserva ligada, as fotos vêm do Worker com CORS ("anonymous") para poderem ser copiadas. */
  function setSrc(img, url) {
    if (OFF_ENABLED && url.indexOf('data:') !== 0) img.crossOrigin = 'anonymous';
    img.src = url;
  }

  function loadImage(photo) {
    var img = new Image();
    var p = new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error('timeout')); }, 30000);
      img.onload = function () { clearTimeout(t); resolve(img); };
      img.onerror = function () { clearTimeout(t); reject(new Error('erro ao carregar')); };
    });
    setSrc(img, photo.url);
    return { photo: photo, img: img, promise: p };
  }

  /* ---------- reserva offline (IndexedDB) ----------
   * Guarda até OFF_MAX fotos exibidas, reduzidas para OFF_SIZE px, para o
   * slideshow continuar se a internet cair. A lista de ids fica no localStorage.
   * Para poupar memória: salva só depois da transição, e com a reserva cheia
   * troca só 1 foto a cada OFF_EVERY exibidas.
   * DESLIGADA POR PADRÃO: no iPad com iOS 9 o Safari fechava a cada ~2 min
   * desde que ela entrou. ?offline=1 liga e ?offline=0 desliga; a escolha fica
   * guardada neste navegador. Desligada, as fotos voltam a vir direto do iCloud
   * (redirecionamento do Worker, sem CORS), como antes da reserva existir.
   * As fotos já guardadas continuam sendo usadas se a internet cair. */
  var offParam = (window.location.search.match(/[?&]offline=([01])(&|$)/) || [])[1];
  if (offParam) lsSet('slideshow.offline', offParam);
  var OFF_ENABLED = lsGet('slideshow.offline') === '1';
  var OFF_MAX = 40;
  var OFF_SIZE = 800;
  var OFF_EVERY = 10;
  var offSkip = 0;
  var offFails = 0;
  var offIds = [];
  try { offIds = JSON.parse(lsGet('slideshow.offlineIds') || '[]'); } catch (e) { offIds = []; }
  var offDb = null;
  var offDbFailed = false;

  function offSaveIds() { lsSet('slideshow.offlineIds', JSON.stringify(offIds)); }

  function offOpen() {
    return new Promise(function (resolve, reject) {
      if (offDb) { resolve(offDb); return; }
      if (offDbFailed || !window.indexedDB) { reject(new Error('sem IndexedDB')); return; }
      var req;
      try { req = window.indexedDB.open('slideshow-offline', 1); } catch (e) { offDbFailed = true; reject(e); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore('photos', { keyPath: 'id' }); };
      req.onsuccess = function () { offDb = req.result; resolve(offDb); };
      req.onerror = function () { offDbFailed = true; reject(req.error || new Error('IndexedDB')); };
    });
  }

  /** Executa fn(store, setResult) numa transação; resolve quando ela termina. */
  function offTx(mode, fn) {
    return offOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('photos', mode);
        var result;
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = tx.onabort = function () { reject(tx.error || new Error('transação')); };
        fn(tx.objectStore('photos'), function (r) { result = r; });
      });
    });
  }

  function offlineSave(photo, img) {
    if (!OFF_ENABLED || offDbFailed || offFails >= 3) return;
    if (offIds.indexOf(photo.id) !== -1) return;
    if (offIds.length >= OFF_MAX && ++offSkip < OFF_EVERY) return; // cheia: troca de vez em quando
    if (!img || !img.complete || !(img.naturalWidth > 1)) return;
    offSkip = 0;
    var data;
    var c = null;
    try {
      var iw = img.naturalWidth, ih = img.naturalHeight;
      var s = Math.min(1, OFF_SIZE / Math.max(iw, ih));
      c = document.createElement('canvas');
      c.width = Math.round(iw * s);
      c.height = Math.round(ih * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      data = c.toDataURL('image/jpeg', 0.75);
    } catch (e) {
      offFails++;
      log('reserva: não deu para copiar a foto (' + (e && e.message) + ')');
      return;
    } finally {
      if (c) { c.width = 0; c.height = 0; } // libera a memória do canvas na hora
    }
    var drop = [];
    while (offIds.length >= OFF_MAX) drop.push(offIds.shift());
    offTx('readwrite', function (store) {
      for (var i = 0; i < drop.length; i++) store['delete'](drop[i]);
      store.put({ id: photo.id, data: data });
    }).then(function () {
      offIds.push(photo.id);
      offSaveIds();
      diag.cur.saved++;
      log('reserva: salva (' + Math.round(data.length / 1024) + ' KB), ' + offIds.length + ' fotos');
    }, function (e) {
      // provavelmente sem espaço: devolve a lista e reduz o limite
      offIds = drop.concat(offIds);
      OFF_MAX = Math.max(5, offIds.length);
      log('reserva: erro ao salvar (' + (e && e.name) + '), limite agora ' + OFF_MAX);
    });
  }

  /** Carrega uma foto aleatória da reserva (diferente da atual). */
  function offlineLoad(excludeId) {
    var ids = offIds.filter(function (id) { return id !== excludeId; });
    if (!ids.length) return Promise.reject(new Error('reserva vazia'));
    var id = pick(ids);
    return offTx('readonly', function (store, done) {
      var r = store.get(id);
      r.onsuccess = function () { done(r.result); };
    }).then(function (rec) {
      if (!rec || !rec.data) {
        offIds.splice(offIds.indexOf(id), 1);
        offSaveIds();
        throw new Error('foto não está mais na reserva');
      }
      var job = loadImage({ id: id, url: rec.data, offline: true });
      return job.promise.then(function () { return job; });
    });
  }

  function releaseImg(img) {
    if (!img) return;
    img.onload = img.onerror = null;
    img.src = BLANK;
  }

  /**
   * Fundo desfocado barato: reduz a foto a ~16 px num canvas e deixa o navegador
   * ampliar (a ampliação suaviza = desfoque). Sem filter: blur, que pesa no iPad mini 2.
   */
  function makeBlur(src) {
    var W = stage.clientWidth || 1024, H = stage.clientHeight || 768;
    var c = document.createElement('canvas');
    c.className = 'bg';
    try {
      var iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height;
      if (!iw || !ih) return c;
      // passo 1: reduz para ~128 px (evita serrilhado na redução)
      var mid = document.createElement('canvas');
      mid.width = 128; mid.height = Math.max(1, Math.round(128 * H / W));
      var s1 = Math.max(mid.width / iw, mid.height / ih);
      mid.getContext('2d').drawImage(src, (mid.width - iw * s1) / 2, (mid.height - ih * s1) / 2, iw * s1, ih * s1);
      // passo 2: reduz para 16 px
      var small = document.createElement('canvas');
      small.width = 16; small.height = Math.max(1, Math.round(16 * H / W));
      small.getContext('2d').drawImage(mid, 0, 0, small.width, small.height);
      // passo 3: amplia para 64 px, suavizando, e escurece um pouco
      c.width = 64; c.height = Math.max(1, Math.round(64 * H / W));
      var ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(small, 0, 0, c.width, c.height);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, c.width, c.height);
      mid.width = mid.height = 0;
      small.width = small.height = 0;
    } catch (e) { /* sem fundo, fica preto */ }
    return c;
  }


  function makeSlide(url, loaded) {
    var d = document.createElement('div');
    d.className = 'slide';
    if (S.blurBg && loaded) d.appendChild(makeBlur(loaded));
    var img = document.createElement('img');
    setSrc(img, url);
    img.alt = '';
    d.appendChild(img);
    return d;
  }

  function destroySlide(el) {
    if (!el) return;
    var imgs = el.getElementsByTagName('img');
    for (var i = 0; i < imgs.length; i++) releaseImg(imgs[i]);
    var cvs = el.getElementsByTagName('canvas');
    for (var j = 0; j < cvs.length; j++) { cvs[j].width = 0; cvs[j].height = 0; }
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  /**
   * Camada com recortes (persianas/mosaico) da nova imagem.
   * Cada recorte é um canvas do tamanho dele, desenhado uma vez a partir da foto
   * já carregada (src) e do fundo desfocado (bg). Antes eram uma <img> da foto
   * inteira e uma camada de fundo do tamanho da tela POR recorte: no iPad isso
   * somava centenas de MB e o iOS fechava o Safari (10 recortes nas persianas,
   * 24 no mosaico). Agora todos os recortes juntos ocupam uma tela.
   */
  function makeTiles(src, cols, rows, bg) {
    var W = stage.clientWidth, H = stage.clientHeight;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height;
    var s = Math.min(W / iw, H / ih); // object-fit: contain
    var dw = iw * s, dh = ih * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
    var layer = document.createElement('div');
    layer.className = 'fx-layer';
    var tiles = [];
    var tw = Math.ceil(W / cols), th = Math.ceil(H / rows);
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var t = document.createElement('div');
        t.className = 'tile';
        css(t, { left: (c * tw) + 'px', top: (r * th) + 'px', width: tw + 'px', height: th + 'px' });
        var cv = document.createElement('canvas');
        cv.width = Math.ceil(tw * dpr);
        cv.height = Math.ceil(th * dpr);
        try {
          var ctx = cv.getContext('2d');
          ctx.scale(dpr, dpr);
          ctx.translate(-c * tw, -r * th);
          // fundo desfocado com a mesma escala 1.1 do .bg da slide
          if (bg && bg.width) ctx.drawImage(bg, -0.05 * W, -0.05 * H, 1.1 * W, 1.1 * H);
          ctx.drawImage(src, dx, dy, dw, dh);
        } catch (e) { /* recorte fica vazio */ }
        t.appendChild(cv);
        layer.appendChild(t);
        tiles.push(t);
      }
    }
    return { layer: layer, tiles: tiles };
  }

  /* ---------- transições ---------- */
  // Cada efeito recebe (velho, novo, ms, img carregada) com o novo já no palco por cima.
  var FX = {
    'fade': function (o, n, d) {
      return tween(n, { opacity: 0 }, { opacity: 1 }, d, 'ease-in-out');
    },
    'slide-left': function (o, n, d) { return slideIn(n, '100%,0', d); },
    'slide-right': function (o, n, d) { return slideIn(n, '-100%,0', d); },
    'slide-up': function (o, n, d) { return slideIn(n, '0,100%', d); },
    'slide-down': function (o, n, d) { return slideIn(n, '0,-100%', d); },
    'push': function (o, n, d) {
      var dirs = [['100%,0', '-100%,0'], ['-100%,0', '100%,0'], ['0,100%', '0,-100%'], ['0,-100%', '0,100%']];
      var dir = pick(dirs);
      var a = o ? tween(o, { transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(' + dir[1] + ',0)' }, d, EASE) : null;
      var b = tween(n, { transform: 'translate3d(' + dir[0] + ',0)' }, { transform: 'translate3d(0,0,0)' }, d, EASE);
      return Promise.all([a, b]);
    },
    'zoom-in': function (o, n, d) {
      return tween(n, { opacity: 0, transform: 'scale(0.5)' }, { opacity: 1, transform: 'scale(1)' }, d, EASE_OUT);
    },
    'zoom-out': function (o, n, d) {
      if (!o) return FX.fade(o, n, d);
      n.style.zIndex = 1; o.style.zIndex = 2;
      return tween(o, { opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.6)' }, d, EASE_IN);
    },
    'kenburns': function (o, n, d) {
      var hold = (S.interval * 1000) + d;
      var s0 = 1 + Math.random() * 0.05, s1 = 1.12 + Math.random() * 0.1;
      var x = (rand(7) - 3) * 1.5, y = (rand(7) - 3) * 1.5;
      var img = n.querySelector('img');
      // a imagem faz o zoom lento; a slide faz o fade
      tween(img, { transform: 'scale(' + s0 + ') translate3d(0,0,0)' },
        { transform: 'scale(' + s1 + ') translate3d(' + x + '%,' + y + '%,0)' }, hold, 'linear');
      return tween(n, { opacity: 0 }, { opacity: 1 }, d, 'ease-in-out');
    },
    'flip-h': function (o, n, d) { return flip(o, n, d, 'rotateY'); },
    'flip-v': function (o, n, d) { return flip(o, n, d, 'rotateX'); },
    'rotate-zoom': function (o, n, d) {
      var dir = Math.random() < 0.5 ? -1 : 1;
      return tween(n, { opacity: 0, transform: 'rotate(' + (dir * 200) + 'deg) scale(0.15)' },
        { opacity: 1, transform: 'rotate(0deg) scale(1)' }, d, EASE_OUT);
    },
    'curtain': function (o, n, d) {
      var from = Math.random() < 0.5 ? 'inset(0% 50% 0% 50%)' : 'inset(50% 0% 50% 0%)';
      return tween(n, { clipPath: from }, { clipPath: 'inset(0% 0% 0% 0%)' }, d, EASE);
    },
    'iris': function (o, n, d) {
      var x = 30 + rand(41), y = 30 + rand(41);
      return tween(n, { clipPath: 'circle(0% at ' + x + '% ' + y + '%)' },
        { clipPath: 'circle(110% at ' + x + '% ' + y + '%)' }, d, EASE_IN);
    },
    'blinds': function (o, n, d, src) {
      var vertical = Math.random() < 0.5;
      var count = 10;
      var bg = n.querySelector('canvas.bg');
      var t = vertical ? makeTiles(src, count, 1, bg) : makeTiles(src, 1, count, bg);
      n.style.opacity = 0;
      stage.appendChild(t.layer);
      var step = d * 0.5 / count;
      var each = d * 0.5;
      var jobs = t.tiles.map(function (tile, i) {
        css(tile, { transformOrigin: vertical ? '0 50%' : '50% 0' });
        return tween(tile, { transform: vertical ? 'scaleX(0.001)' : 'scaleY(0.001)' },
          { transform: 'scale(1,1)' }, each, EASE, i * step);
      });
      return Promise.all(jobs).then(function () {
        n.style.opacity = 1;
        destroySlide(t.layer);
      });
    },
    'mosaic': function (o, n, d, src) {
      var landscape = stage.clientWidth >= stage.clientHeight;
      var t = makeTiles(src, landscape ? 6 : 4, landscape ? 4 : 6, n.querySelector('canvas.bg'));
      n.style.opacity = 0;
      stage.appendChild(t.layer);
      var order = shuffle(t.tiles.map(function (x, i) { return i; }));
      var each = d * 0.45;
      var step = (d - each) / t.tiles.length;
      var jobs = order.map(function (idx, k) {
        return tween(t.tiles[idx], { opacity: 0, transform: 'scale(0.2)' },
          { opacity: 1, transform: 'scale(1)' }, each, EASE_OUT, k * step);
      });
      return Promise.all(jobs).then(function () {
        n.style.opacity = 1;
        destroySlide(t.layer);
      });
    }
  };

  function slideIn(n, from, d) {
    return tween(n, { transform: 'translate3d(' + from + ',0)' }, { transform: 'translate3d(0,0,0)' }, d, EASE);
  }

  function flip(o, n, d, axis) {
    var half = d / 2;
    if (!o) return FX.fade(o, n, d);
    css(n, { transform: axis + '(-90deg)' });
    return tween(o, { transform: axis + '(0deg)' }, { transform: axis + '(90deg)' }, half, EASE_IN)
      .then(function () {
        o.style.opacity = 0;
        return tween(n, { transform: axis + '(-90deg)' }, { transform: axis + '(0deg)' }, half, EASE_OUT);
      });
  }

  function chooseEffect() {
    var list = S.effects.length ? S.effects : ['fade'];
    if (list.length > 1) list = list.filter(function (e) { return e !== lastEffect; });
    lastEffect = pick(list);
    return lastEffect;
  }

  /* ---------- fila de exibição ---------- */
  function rebuildQueue() {
    var ids = photos.map(function (p) { return p.id; });
    if (S.order === 'random') {
      shuffle(ids);
      if (ids.length > 1 && ids[0] === currentId) ids.push(ids.shift());
    } else if (S.order === 'newest') {
      ids = photos.slice().sort(function (a, b) {
        return String(b.date || '').localeCompare(String(a.date || ''));
      }).map(function (p) { return p.id; });
    } else if (currentId) {
      var i = ids.indexOf(currentId);
      if (i >= 0) ids = ids.slice(i + 1).concat(ids.slice(0, i + 1));
    }
    queue = ids;
  }

  function findPhoto(id) {
    for (var i = 0; i < photos.length; i++) if (photos[i].id === id) return photos[i];
    return null;
  }

  function nextPhoto() {
    for (var tries = 0; tries < 2; tries++) {
      while (queue.length) {
        var p = findPhoto(queue.shift());
        if (p) return p;
      }
      rebuildQueue();
    }
    return null;
  }

  /* ---------- ciclo ---------- */
  function preloadNext() {
    if (pending) return;
    var p = nextPhoto();
    if (p) pending = loadImage(p);
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(advance, ms);
  }

  /** Mostra uma foto da reserva offline; resolve 'skip' se não houver. */
  function showOffline() {
    return offlineLoad(currentId).then(function (j) {
      log('sem internet: mostrando foto da reserva');
      return show(j.photo, j.img);
    }, function (e) {
      log('reserva indisponível: ' + (e && e.message));
      busy = false;
      schedule(photos.length ? 2000 : 5000);
      return 'skip';
    });
  }

  function advance() {
    if (paused || busy) { schedule(1000); return; }
    if (!photos.length) {
      // sem lista (ex.: primeira abertura sem internet): tenta a reserva
      if (!offIds.length) { schedule(5000); return; }
      busy = true;
      showOffline().then(function (r) {
        if (r === 'skip') return;
        busy = false;
        setStatus('');
        schedule(S.interval * 1000);
      });
      return;
    }
    preloadNext();
    var job = pending;
    if (!job) { schedule(5000); return; }
    busy = true;
    job.promise.then(function () {
      log('foto ok ' + job.img.naturalWidth + 'x' + job.img.naturalHeight);
      pending = null;
      return show(job.photo, job.img);
    }, function () {
      // falha de rede ou foto removida: atualiza a lista e usa a reserva
      pending = null;
      log('foto falhou: ' + job.photo.id);
      releaseImg(job.img);
      refreshList();
      if (offIds.length) return showOffline();
      if (!currentSlide) setStatus('Não consegui carregar a foto. Tentando outra…');
      busy = false;
      schedule(2000);
      return 'skip';
    }).then(function (r) {
      if (r === 'skip') return;
      busy = false;
      setStatus('');
      preloadNext();
      schedule(S.interval * 1000);
    }).catch(function () {
      busy = false;
      schedule(3000);
    });
  }

  function show(photo, loaderImg) {
    var old = currentSlide;
    var n = makeSlide(photo.url, loaderImg);
    stage.appendChild(n);
    var effect = old ? chooseEffect() : 'fade';
    diag.cur.shown++;
    log('mostrando ' + (photo.offline ? 'foto da reserva' : 'foto') + ' · efeito ' + effect);
    var ms = Math.max(300, S.duration * 1000);
    if (effect === 'blinds' || effect === 'mosaic') ms = ms * 1.4;
    currentSlide = n;
    currentId = photo.id;
    var run;
    try { run = FX[effect](old, n, ms, loaderImg); } catch (e) { run = FX.fade(old, n, ms); }
    releaseImg(loaderImg); // a <img> da slide já usa a versão em cache; os recortes já foram desenhados
    return Promise.resolve(run).then(function () {
      css(n, { transition: 'none', opacity: 1, clipPath: 'none', zIndex: '' });
      if (effect !== 'kenburns') css(n, { transform: 'translate3d(0,0,0)' });
      destroySlide(old);
      // copia para a reserva só com a transição terminada, a partir da <img> já exibida
      if (!photo.offline && OFF_ENABLED) {
        var shown = n.getElementsByTagName('img')[0];
        setTimeout(function () { if (currentSlide === n) offlineSave(photo, shown); }, 1500);
      }
    });
  }

  /* ---------- lista de fotos ---------- */
  function workerBase() {
    var u = CFG.workerUrl || '';
    return u.charAt(u.length - 1) === '/' ? u : u + '/';
  }

  function applyList(list) {
    if (!list || !list.length) return;
    var base = workerBase();
    list = list.filter(function (p) { return p && p.id && p.c; });
    list.forEach(function (p) {
      p.url = base + 'photo?id=' + encodeURIComponent(p.id) + '&c=' + encodeURIComponent(p.c) + (OFF_ENABLED ? '&raw=1' : '');
    });
    if (!list.length) return;
    var oldIds = {};
    photos.forEach(function (p) { oldIds[p.id] = true; });
    var hadPhotos = photos.length > 0;
    photos = list;
    var fresh = list.filter(function (p) { return !oldIds[p.id]; }).map(function (p) { return p.id; });
    if (hadPhotos && fresh.length) {
      // fotos novas entram na frente da fila
      queue = fresh.concat(queue.filter(function (id) { return fresh.indexOf(id) === -1; }));
    }
    if (pending && !findPhoto(pending.photo.id)) { releaseImg(pending.img); pending = null; }
  }

  /** GET de JSON via XHR (o Safari 9 / iOS 9 não tem fetch). */
  function getJSON(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var sep = url.indexOf('?') === -1 ? '?' : '&';
      xhr.open('GET', url + sep + '_=' + Date.now(), true); // evita cache do Safari
      xhr.timeout = timeoutMs || 90000;
      xhr.onload = function () {
        if (xhr.status < 200 || xhr.status >= 300) { reject(new Error('HTTP ' + xhr.status)); return; }
        try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(new Error('JSON inválido')); }
      };
      xhr.onerror = function () { reject(new Error('rede/CORS/certificado (status ' + xhr.status + ')')); };
      xhr.ontimeout = function () { reject(new Error('tempo esgotado')); };
      xhr.send();
    });
  }

  var refreshing = false;
  function refreshList() {
    if (refreshing || !CFG.workerUrl) return Promise.resolve();
    refreshing = true;
    log('pedindo lista…');
    return getJSON(CFG.workerUrl).then(function (data) {
      var list = (data && data.photos) || [];
      log('lista recebida: ' + list.length + ' fotos');
      if (list.length && !currentSlide) setStatus('Carregando a primeira foto…');
      if (list.length) {
        applyList(list);
        lsSet('slideshow.lastList', JSON.stringify(list));
      } else if (!photos.length) {
        setStatus('O álbum está vazio.');
      }
    }).catch(function (e) {
      log('lista falhou: ' + (e && e.message || e));
      if (!photos.length) {
        if (!currentSlide) setStatus('Sem conexão. Tentando novamente…');
        setTimeout(refreshList, 15000);
      }
    }).then(function () { refreshing = false; });
  }

  /* ---------- modo quiosque ---------- */
  var noSleepOn = false;
  function enableNoSleep() {
    if (noSleepOn) return;
    var p;
    try { p = video.play(); } catch (e) { p = null; }
    if (p && p.then) {
      p.then(function () { noSleepOn = true; hintEl.className = 'off'; })
        .catch(function () { /* tenta no próximo toque */ });
    } else {
      noSleepOn = true; hintEl.className = 'off';
    }
  }
  // alguns iOS pausam o vídeo; reforça periodicamente
  setInterval(function () { if (noSleepOn && video.paused) { try { video.play(); } catch (e) { /* */ } } }, 30000);

  function minutes(hhmm) {
    var p = String(hhmm || '').split(':');
    return parseInt(p[0], 10) * 60 + parseInt(p[1] || '0', 10);
  }
  function updateDim() {
    var a = minutes(S.dimStart), b = minutes(S.dimEnd);
    var now = new Date();
    var m = now.getHours() * 60 + now.getMinutes();
    var on = false;
    if (!isNaN(a) && !isNaN(b) && a !== b) on = a < b ? (m >= a && m < b) : (m >= a || m < b);
    dimEl.style.opacity = on ? String(Math.min(1, Math.max(0, S.dimLevel))) : '0';
  }
  setInterval(updateDim, 30000);

  var reloadTimer = null;
  function scheduleReload() {
    clearTimeout(reloadTimer);
    if (!(S.reloadHours > 0)) return;
    reloadTimer = setTimeout(function tryReload() {
      if (navigator.onLine === false) { reloadTimer = setTimeout(tryReload, 5 * 60000); return; }
      log('recarregando: recarga automática a cada ' + S.reloadHours + ' h');
      diagEnd('reload do código: recarga automática a cada ' + S.reloadHours + ' h');
      window.location.reload();
    }, S.reloadHours * 3600000);
  }

  document.addEventListener('visibilitychange', function () {
    paused = document.hidden;
    log(paused ? 'página oculta (pausado)' : 'página visível de novo');
    if (!paused) { refreshList(); schedule(1500); }
  });

  /* ---------- toques e configurações ---------- */
  var gearTimer = null;
  document.addEventListener('touchend', onTap, false);
  document.addEventListener('click', onTap, false);
  function onTap(e) {
    enableNoSleep();
    if (!panelEl.hidden) return;
    if (e.target === gearEl) return;
    gearEl.className = 'show';
    clearTimeout(gearTimer);
    gearTimer = setTimeout(function () { gearEl.className = ''; }, 5000);
  }
  document.addEventListener('touchmove', function (e) {
    if (panelEl.hidden) e.preventDefault();
  }, { passive: false });

  /* opções simplificadas da tela de configurações */
  var SPEEDS = { slow: 1.8, normal: 1.0, fast: 0.6 };
  var FX_SETS = {
    all: Object.keys(EFFECTS),
    soft: ['fade', 'kenburns', 'zoom-in', 'zoom-out', 'curtain', 'iris'],
    fade: ['fade']
  };

  function speedName(d) {
    var best = 'normal', diff = 99;
    for (var k in SPEEDS) {
      if (Math.abs(SPEEDS[k] - d) < diff) { diff = Math.abs(SPEEDS[k] - d); best = k; }
    }
    return best;
  }
  function fxSetName(list) {
    var key = list.slice().sort().join(',');
    for (var k in FX_SETS) if (FX_SETS[k].slice().sort().join(',') === key) return k;
    return 'all';
  }

  function fillForm() {
    form.interval.value = S.interval;
    form.order.value = S.order;
    form.speed.value = speedName(S.duration);
    form.fxSet.value = fxSetName(S.effects);
    form.dimStart.value = S.dimStart;
    form.dimEnd.value = S.dimEnd;
    form.debug.value = DEBUG ? '1' : '0';
  }

  gearEl.addEventListener('click', function (e) {
    e.stopPropagation();
    fillForm();
    panelEl.hidden = false;
    showDebugBoxes(false);
    paused = true;
  });
  document.getElementById('btnCancel').addEventListener('click', closePanel);

  /** Esconde os quadros de diagnóstico enquanto o painel está aberto. */
  function showDebugBoxes(on) {
    if (logEl) logEl.style.display = on ? '' : 'none';
    if (prevEl) prevEl.style.display = on ? '' : 'none';
  }

  function closePanel() {
    panelEl.hidden = true;
    showDebugBoxes(true);
    gearEl.className = '';
    paused = false;
    schedule(1000);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var orderChanged = S.order !== form.order.value;
    S.interval = Math.max(3, parseFloat(form.interval.value) || DEFAULTS.interval);
    S.order = form.order.value;
    S.duration = SPEEDS[form.speed.value] || DEFAULTS.duration;
    S.effects = (FX_SETS[form.fxSet.value] || FX_SETS.all).slice();
    S.dimStart = form.dimStart.value || DEFAULTS.dimStart;
    S.dimEnd = form.dimEnd.value || DEFAULTS.dimEnd;
    lsSet('slideshow.settings', JSON.stringify(S));
    lsSet('slideshow.debug', form.debug.value);
    setDebug(form.debug.value === '1');
    if (orderChanged) {
      if (pending) { releaseImg(pending.img); pending = null; }
      rebuildQueue();
    }
    updateDim();
    scheduleReload();
    closePanel();
  });

  /* ---------- início ---------- */
  function start() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* sem SW */ });
    }
    // iOS 9 não tem service worker: a página fica offline pelo AppCache (offline.appcache).
    // Quando uma versão nova é baixada, recarrega para usá-la.
    var ac = window.applicationCache;
    if (ac && ac.addEventListener) {
      ac.addEventListener('updateready', function () {
        try { ac.swapCache(); } catch (e) { /* ignora */ }
        // proteção contra laço: se a sessão anterior também terminou por isso
        // há menos de 10 min, não recarrega de novo (a versão nova vale na próxima abertura)
        var p = diag.prev;
        if (p && p.end && p.end.indexOf('AppCache') !== -1 && Date.now() - p.alive < 10 * 60000) {
          log('versão nova da página baixada de novo; sem recarregar (evita laço)');
          return;
        }
        log('versão nova da página baixada (AppCache), recarregando');
        diagEnd('reload do código: versão nova da página (AppCache updateready)');
        window.location.reload();
      });
      ac.addEventListener('obsolete', function () { log('AppCache: manifesto sumiu (obsolete)'); });
      ac.addEventListener('error', function () { log('AppCache: erro ao verificar versão (sem internet?)'); });
    }
    if (!CFG.workerUrl || CFG.workerUrl.indexOf('SEU-SUBDOMINIO') !== -1) {
      setStatus('Configure workerUrl em config.js');
    } else {
      setStatus('Carregando fotos…');
    }
    try {
      var cached = JSON.parse(lsGet('slideshow.lastList') || '[]');
      if (cached.length) applyList(cached);
    } catch (e) { /* ignora */ }

    log('reserva offline: ' + offIds.length + ' fotos guardadas, salvamento ' +
      (OFF_ENABLED ? 'ligado (' + OFF_SIZE + ' px, fotos com CORS)' : 'DESLIGADO (padrão; ?offline=1 liga)'));
    refreshList().then(function () { schedule(photos.length ? 300 : 5000); });
    setInterval(refreshList, Math.max(1, S.refreshMinutes) * 60000);
    updateDim();
    scheduleReload();
  }

  start();
})();
