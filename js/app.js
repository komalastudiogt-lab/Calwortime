(function () {
  'use strict';




  var $ = function (id) { return document.getElementById(id); };
  var K = { p: 'calwortime_perfil', s: 'calwortime_turnos' };

  function load(k, d) {
    try { var v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; }
    catch (e) { return d; }
  }
  function save(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); }
    catch (e) { toast('No se pudo guardar'); }
  }

  var P = Object.assign({ nombre: '', moneda: 'Q', tarifa: 0, festivo: 100 }, load(K.p, {}));
  var S = load(K.s, []);
  if (!Array.isArray(S)) S = [];
  var editId = null, timeTarget = null, onYes = null, chart = null;
  var ultimoId = null, cambioId = null;
  var ORDEN = ['inicio', 'registro', 'informes', 'perfil'], pantalla = 'inicio';

  var pad = function (n) { return String(n).padStart(2, '0'); };
  var esc = function (t) {
    return String(t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function ic(n) { return '<svg class="ic"><use href="#i-' + n + '"/></svg>'; }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  // Solo para turnos que cruzan la medianoche (salida <= entrada): devuelve "Del 14 al 15 oct"; si no, vacío
  var MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function diasMes(y, m) {
    var bis = (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28;
    return [31, bis, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function nocturno(s) {
    try {
      if (s.end > s.start) return '';
      var p = String(s.date).split('-'), y = +p[0], m = +p[1], d = +p[2];
      if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
      var d2 = d + 1, m2 = m;
      if (d2 > diasMes(y, m)) { d2 = 1; m2 = m === 12 ? 1 : m + 1; }
      if (m2 === m) return 'Del ' + d + ' al ' + d2 + ' ' + MES3[m - 1];
      return 'Del ' + d + ' ' + MES3[m - 1] + ' al ' + d2 + ' ' + MES3[m2 - 1];
    } catch (e) { return ''; }
  }
  function money(n) { return P.moneda + ' ' + n.toFixed(2); }
  function toast(m, ms) {
    var t = $('toast');
    t.textContent = m;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, ms || 2200);
  }

  /* ---------- Cálculo: cruza medianoche, pausas y recargo festivo ---------- */
  function calc(s) {
    var a = new Date(s.date + 'T' + s.start);
    var b = new Date(s.date + 'T' + s.end);
    if (b <= a) b = new Date(b.getTime() + 864e5);
    if (isNaN(a.getTime()) || isNaN(b.getTime())) return { h: 0, fh: 0, pay: 0 };
    var total = (b - a) / 6e4;
    var mid = new Date(a); mid.setHours(24, 0, 0, 0);
    var f = 0;
    if (s.fest === 'all') f = total;
    else if (s.fest === 'start') f = Math.min(total, (mid - a) / 6e4);
    else if (s.fest === 'end') f = Math.max(0, (b - mid) / 6e4);
    var net = Math.max(0, total - (+s.pause || 0));
    f = Math.min(f, net);
    var h = net / 60, fh = f / 60;
    return { h: h, fh: fh, pay: h * P.tarifa + fh * P.tarifa * P.festivo / 100 };
  }
  function sorted() {
    return S.slice().sort(function (x, y) { return (y.date + y.start).localeCompare(x.date + x.start); });
  }

  /* ---------- Inicio ---------- */
  function row(s) {
    var c = calc(s);
    var r = nocturno(s);
    return '<div class="row"><div class="acts">' +
      '<button data-a="edit" data-id="' + s.id + '">' + ic('edit') + '</button>' +
      '<button data-a="del" data-id="' + s.id + '" class="d">' + ic('trash') + '</button></div>' +
      '<div class="item' + (s.paid ? ' ok' : '') + (s.id === ultimoId ? ' nuevo' : '') + (s.id === cambioId ? ' cambio' : '') + '"><div class="it-l"><span class="av" style="background:' + colorBq(nomBuque(s)) + '">' + esc(iniciales(nomBuque(s))) + '</span><div><b>' + s.date + '</b><small>' + (r ? r + ' · ' : '') + s.start + ' - ' + s.end +
      (s.notes ? ' · ' + esc(s.notes) : '') + '</small></div></div>' +
      '<div class="r"><span class="lime">' + money(c.pay) + '</span><small>' + c.h.toFixed(2) + ' h</small>' +
      '<button data-a="pay" data-id="' + s.id + '" class="bd ' + (s.paid ? 'ok' : '') + '">' +
      (s.paid ? ic('tick') + 'Pagado' : 'Por cobrar') + '</button></div></div></div>';
  }
  /* ---------- Detalles visuales ---------- */
  // Vibración: usa el plugin nativo si existe; si no, la del navegador. Se puede apagar en Perfil.
  var vib = load('calwortime_vibrar', true) !== false;
  function vibrar(tipo) {
    if (!vib) return;
    try {
      if (window.NativeHaptics) window.NativeHaptics(tipo);
      else if (navigator.vibrate) navigator.vibrate(tipo === 'exito' ? [18, 40, 18] : 12);
    } catch (e) {}
  }
  var retraso = 0;
  var reducir = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function animar(el, hasta, fmt) {
    if (el._raf) cancelAnimationFrame(el._raf);
    if (el._to) clearTimeout(el._to);
    var desde = el._cur === undefined ? 0 : el._cur;
    if (reducir || desde === hasta) { el._cur = hasta; el.textContent = fmt(hasta); return; }
    var t0 = null;
    function paso(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / 600), e = 1 - Math.pow(1 - k, 3);
      el._cur = desde + (hasta - desde) * e;
      el.textContent = fmt(el._cur);
      if (k < 1) { el._raf = requestAnimationFrame(paso); }
      else { el._raf = 0; el._cur = hasta; el.textContent = fmt(hasta); }
    }
    el.textContent = fmt(desde);
    if (retraso) { el._to = setTimeout(function () { el._to = 0; el._raf = requestAnimationFrame(paso); }, retraso); }
    else { el._raf = requestAnimationFrame(paso); }
  }
  function renderSpark() {
    var by = {}, vals = [], i, hoy = new Date();
    S.forEach(function (s) { by[s.date] = (by[s.date] || 0) + calc(s).pay; });
    for (i = 6; i >= 0; i--) {
      var d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - i);
      vals.push(by[d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())] || 0);
    }
    var mx = Math.max.apply(null, vals) || 1, pts = [];
    vals.forEach(function (v, j) { pts.push((j * 110 / 6).toFixed(1) + ',' + (37 - (v / mx) * 32).toFixed(1)); });
    var last = pts[6].split(',');
    $('spark').innerHTML =
      '<polygon points="0,40 ' + pts.join(' ') + ' 110,40" fill="rgba(' + cv('--hhi-rgb') + ',.14)"/>' +
      '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + cv('--hero-hi') + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="3" fill="' + cv('--hero-hi') + '"/>';
  }
  function lunes(iso) {
    var p = String(iso).split('-'), f = new Date(+p[0], +p[1] - 1, +p[2]);
    if (isNaN(f.getTime())) return null;
    f.setDate(f.getDate() - ((f.getDay() + 6) % 7));
    return f;
  }
  function listaSemanas(arr) {
    var hoy = new Date(), lh = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    lh.setDate(lh.getDate() - ((lh.getDay() + 6) % 7));
    var claves = arr.map(function (s) { var l = lunes(s.date); return l ? l.getTime() : 0; });
    var tot = {};
    arr.forEach(function (s, i) {
      var c = calc(s), t = tot[claves[i]] || (tot[claves[i]] = { h: 0, m: 0 });
      t.h += c.h; t.m += c.pay;
    });
    var out = '', prev = null;
    arr.forEach(function (s, i) {
      var k = claves[i];
      if (k !== prev) {
        prev = k;
        var et = 'Otras fechas';
        if (k) {
          var sem = Math.round((lh.getTime() - k) / 6048e5), f = new Date(k);
          et = sem === 0 ? 'Esta semana' : sem === 1 ? 'Semana pasada' : 'Semana del ' + f.getDate() + ' ' + MES3[f.getMonth()];
        }
        out += '<div class="wk"><span>' + et + '</span><span>' + tot[k].h.toFixed(2) + ' h · <b class="lime">' + money(tot[k].m) + '</b></span></div>';
      }
      out += row(s);
    });
    return out;
  }

  /* ---------- Temas, buques, saludo, confeti, dona y tarjeta ---------- */
  var FUENTE = '"Space Grotesk","Segoe UI",Roboto,sans-serif';
  function cv(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  // Temas
  var tema = load('calwortime_tema', 'lavanda');
  if (tema !== 'claro' && tema !== 'oceano') tema = 'lavanda';
  function marcarTema() {
    Array.prototype.forEach.call(document.querySelectorAll('#temas .tm'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === tema); });
  }
  function aplicarTema(t) {
    tema = t;
    if (t === 'lavanda') document.documentElement.removeAttribute('data-tema');
    else document.documentElement.setAttribute('data-tema', t);
    save('calwortime_tema', t);
    vibrar('suave');
    marcarTema();
    if ($('v-inicio').classList.contains('active')) renderHome();
    if ($('v-informes').classList.contains('active')) renderReport();
  }

  // Un color fijo para cada buque (el mismo nombre siempre da el mismo color)
  var BQ_COL = ['#A66BFF', '#FFC83D', '#2DD4BF', '#FF7A6B', '#5AA9FF', '#7EE081', '#F78FD0', '#FF9F43'];
  var KBQ = 'calwortime_buques';
  var mapaBq = load(KBQ, {});
  if (!mapaBq || typeof mapaBq !== 'object' || Array.isArray(mapaBq)) mapaBq = {};
  function nomBuque(s) { return String(s.notes || '').replace(/\s+/g, ' ').trim(); }
  function colorBq(n) {
    if (!n) return '#8a8a96';
    var k = 'b:' + n.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(mapaBq, k)) { mapaBq[k] = Object.keys(mapaBq).length % BQ_COL.length; save(KBQ, mapaBq); }
    return BQ_COL[mapaBq[k] % BQ_COL.length];
  }
  function iniciales(n) {
    if (!n) return '·';
    var w = n.split(' ');
    return (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : n.slice(0, 2)).toUpperCase();
  }

  // Saludo según la hora
  function saludo() {
    var h = new Date().getHours();
    var man = h >= 5 && h < 12, tar = h >= 12 && h < 19;
    var nom = String(P.nombre || '').trim().split(/\s+/)[0];
    $('saludo-t').textContent = (man ? 'Buenos días' : tar ? 'Buenas tardes' : 'Buenas noches') + (nom ? ', ' + nom : '');
    $('saludo-u').setAttribute('href', '#i-' + (man ? 'sol' : tar ? 'atardecer' : 'luna'));
  }

  // Confeti discreto (solo canvas; se borra solo a los 1.7 s)
  function confeti() {
    if (reducir) return;
    var can = document.createElement('canvas');
    var W = window.innerWidth, H = window.innerHeight, d = Math.min(window.devicePixelRatio || 1, 2);
    can.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:90';
    can.width = W * d; can.height = H * d;
    document.body.appendChild(can);
    var x = can.getContext('2d'); x.scale(d, d);
    var cols = [cv('--hero-hi'), cv('--cobalt'), cv('--lime'), '#ffffff'], ps = [], i;
    for (i = 0; i < 70; i++) {
      ps.push({ x: W / 2 + (Math.random() - .5) * 60, y: H * .62, vx: (Math.random() - .5) * 9, vy: -(6 + Math.random() * 8),
        g: .28 + Math.random() * .1, r: 3 + Math.random() * 4, a: Math.random() * 6.28, va: (Math.random() - .5) * .4, c: cols[i % cols.length] });
    }
    var t0 = null;
    function paso(t) {
      if (t0 === null) t0 = t;
      var k = (t - t0) / 1700;
      x.clearRect(0, 0, W, H);
      ps.forEach(function (p) {
        p.vy += p.g; p.x += p.vx; p.y += p.vy; p.vx *= .99; p.a += p.va;
        x.save(); x.globalAlpha = Math.max(0, 1 - k * k); x.translate(p.x, p.y); x.rotate(p.a);
        x.fillStyle = p.c; x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore();
      });
      if (k < 1) requestAnimationFrame(paso);
      else if (can.parentNode) can.parentNode.removeChild(can);
    }
    requestAnimationFrame(paso);
  }

  // Dona por buque (SVG propio, sin librerías)
  var grupos = [], donaTotal = 0, donaSel = -1;
  function selDona(i) {
    var x = grupos[i], svg = $('dona-svg');
    donaSel = x ? i : -1;
    svg.classList.toggle('sel', !!x);
    Array.prototype.forEach.call(svg.querySelectorAll('.seg'), function (c) { c.classList.toggle('on', +c.getAttribute('data-di') === i); });
    Array.prototype.forEach.call(document.querySelectorAll('#dona-leyenda .leg'), function (r) { r.classList.toggle('on', +r.getAttribute('data-di') === i); });
    $('dona-n').textContent = x ? x.n : 'Total';
    $('dona-t').textContent = money(x ? x.m : donaTotal);
  }
  function dona(list) {
    var g = {}, orden = [], tot = 0;
    list.forEach(function (s) {
      var n = nomBuque(s), k = 'b:' + n.toLowerCase(), c = calc(s);
      if (!g[k]) { g[k] = { n: n || 'Sin buque', m: 0, h: 0, col: colorBq(n) }; orden.push(k); }
      g[k].m += c.pay; g[k].h += c.h; tot += c.pay;
    });
    grupos = orden.map(function (k) { return g[k]; }).sort(function (a, b) { return b.m - a.m; });
    if (grupos.length > 7) {
      var otros = { n: 'Otros', m: 0, h: 0, col: '#8a8a96' };
      grupos.slice(7).forEach(function (x) { otros.m += x.m; otros.h += x.h; });
      grupos = grupos.slice(0, 7); grupos.push(otros);
    }
    var C = 2 * Math.PI * 44, acc = 0, seg = '';
    grupos.forEach(function (x, i) {
      var len = tot > 0 ? x.m / tot * C : 0, vis = Math.max(0, len - 1.5);
      seg += '<circle class="seg" data-di="' + i + '" cx="60" cy="60" r="44" fill="none" stroke="' + x.col + '" stroke-width="16" stroke-dasharray="' +
        vis.toFixed(2) + ' ' + (C - vis).toFixed(2) + '" stroke-dashoffset="' + (-acc).toFixed(2) + '"/>';
      acc += len;
    });
    $('dona-svg').innerHTML = '<circle cx="60" cy="60" r="44" fill="none" stroke-width="16" style="stroke:rgba(var(--fg-rgb),.08)"/><g transform="rotate(-90 60 60)">' + seg + '</g>';
    $('dona-leyenda').innerHTML = grupos.length ? grupos.map(function (x, i) {
      var pc = tot > 0 ? Math.round(x.m / tot * 100) : 0;
      return '<div class="leg" data-di="' + i + '"><i class="dot" style="background:' + x.col + '"></i><span>' + esc(x.n) + '</span><b>' + money(x.m) + '</b><small>' + pc + '%</small></div>';
    }).join('') : '<p class="empty">Sin turnos en este periodo</p>';
    donaTotal = tot; selDona(-1);
  }

  // Tarjeta de resumen para compartir (imagen PNG)
  function rrect(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  function recortar(x, t, max) {
    while (x.measureText(t).width > max && t.length > 2) t = t.slice(0, -2) + '…';
    return t;
  }
  function tarjeta() {
    var f = $('filtro').value, desde = f === 'all' ? null : new Date(Date.now() - (+f) * 864e5);
    var list = S.filter(function (s) { return !desde || new Date(s.date + 'T00:00') >= desde; });
    if (!list.length) { toast('No hay turnos en este periodo'); return; }
    var tot = 0, hrs = 0, porCobrar = 0, g = {}, orden = [];
    list.forEach(function (s) {
      var c = calc(s), n = nomBuque(s), k = 'b:' + n.toLowerCase();
      tot += c.pay; hrs += c.h; if (!s.paid) porCobrar += c.pay;
      if (!g[k]) { g[k] = { n: n || 'Sin buque', m: 0, col: colorBq(n) }; orden.push(k); }
      g[k].m += c.pay;
    });
    var top = orden.map(function (k) { return g[k]; }).sort(function (a, b) { return b.m - a.m; }).slice(0, 3);
    var periodo = f === 'all' ? 'Todo el historial' : 'Últimos ' + f + ' días';
    var col = { a: cv('--hero-a'), b: cv('--hero-b'), hi: cv('--hero-hi') };
    var img = new Image();
    function dibujar(conIcono) {
      var W = 1080, H = 1350, can = document.createElement('canvas');
      can.width = W; can.height = H;
      var x = can.getContext('2d'), gr = x.createLinearGradient(0, 0, W, H);
      gr.addColorStop(0, col.a); gr.addColorStop(1, col.b); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      var rg = x.createRadialGradient(W * .85, H * .1, 20, W * .85, H * .1, 560);
      rg.addColorStop(0, 'rgba(255,255,255,.22)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
      var ix = 70;
      if (conIcono && img.width) {
        x.save(); rrect(x, 70, 70, 110, 110, 28); x.clip(); x.drawImage(img, 70, 70, 110, 110); x.restore(); ix = 206;
      }
      x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.font = '700 54px ' + FUENTE; x.fillText('Calwortime', ix, 142);
      x.font = '500 30px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.8)'; x.fillText(periodo, ix, 184);
      x.font = '500 40px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.92)';
      x.fillText(recortar(x, P.nombre ? 'Resumen de ' + P.nombre : 'Mi resumen', 940), 70, 300);
      x.font = '500 28px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.7)'; x.fillText('TOTAL DEL PERIODO', 70, 420);
      var tam = 170; do { x.font = '700 ' + tam + 'px ' + FUENTE; tam -= 6; } while (x.measureText(money(tot)).width > 940 && tam > 40);
      x.fillStyle = col.hi; x.fillText(money(tot), 70, 580);
      x.font = '500 36px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.92)';
      x.fillText(hrs.toFixed(2) + ' horas · ' + list.length + (list.length === 1 ? ' turno' : ' turnos'), 70, 650);
      var cajas = [['Horas', hrs.toFixed(1)], ['Turnos', String(list.length)], ['Por cobrar', money(porCobrar)]];
      cajas.forEach(function (c, i) {
        var bx = 70 + i * 320;
        x.fillStyle = 'rgba(255,255,255,.14)'; rrect(x, bx, 720, 300, 150, 28); x.fill();
        x.font = '500 26px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.7)'; x.fillText(c[0], bx + 26, 770);
        var t2 = 52; do { x.font = '700 ' + t2 + 'px ' + FUENTE; t2 -= 4; } while (x.measureText(c[1]).width > 250 && t2 > 24);
        x.fillStyle = '#fff'; x.fillText(c[1], bx + 26, 836);
      });
      x.font = '700 36px ' + FUENTE; x.fillStyle = '#fff'; x.fillText('Por buque', 70, 960);
      top.forEach(function (b, i) {
        var y = 1030 + i * 80;
        x.fillStyle = b.col; x.beginPath(); x.arc(86, y - 12, 14, 0, 6.2832); x.fill();
        x.font = '500 34px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.95)'; x.textAlign = 'left';
        x.fillText(recortar(x, b.n, 560), 118, y);
        x.font = '700 34px ' + FUENTE; x.fillStyle = col.hi; x.textAlign = 'right'; x.fillText(money(b.m), 1010, y); x.textAlign = 'left';
      });
      x.font = '500 26px ' + FUENTE; x.fillStyle = 'rgba(255,255,255,.6)'; x.fillText('Hecho con Calwortime', 70, 1288);
      x.textAlign = 'right'; x.fillText(fechaHora(Date.now()), 1010, 1288); x.textAlign = 'left';
      return can;
    }
    function terminar(conIcono) {
      var url;
      try { url = dibujar(conIcono).toDataURL('image/jpeg', 0.93); }
      catch (e) { if (conIcono) { terminar(false); } else { toast('No se pudo crear la tarjeta'); } return; }
      var b64 = url.split(',')[1], nombre = 'calwortime-resumen-' + today() + '.jpg';
      if (window.NativeShare) {
        var r = window.NativeShare(b64, nombre);
        if (r && r.catch) r.catch(function () { toast('No se pudo compartir'); });
      } else {
        var bin = atob(b64), arr = new Uint8Array(bin.length), i;
        for (i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        download(new Blob([arr], { type: 'image/jpeg' }), nombre);
      }
      vibrar('exito');
    }
    var listo = (document.fonts && document.fonts.load)
      ? Promise.all([document.fonts.load('700 40px "Space Grotesk"'), document.fonts.load('500 24px "Space Grotesk"')]).catch(function () {})
      : Promise.resolve();
    listo.then(function () {
      img.onload = function () { terminar(true); };
      img.onerror = function () { terminar(false); };
      img.src = './icon.png';
    });
  }
  $('btn-tarjeta').addEventListener('click', tarjeta);
  $('temas').addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (b) aplicarTema(b.getAttribute('data-t')); });
  $('dona-sec').addEventListener('click', function (e) {
    var r = e.target.closest('[data-di]');
    if (!r) { selDona(-1); return; }
    var i = +r.getAttribute('data-di');
    selDona(i === donaSel ? -1 : i);
  });

  var VACIO = '<div class="vacio"><svg viewBox="0 0 120 120" width="112" height="112" aria-hidden="true">' +
    '<circle class="v-a" cx="60" cy="60" r="46"/><circle class="v-b" cx="60" cy="60" r="38"/>' +
    '<path class="v-c" d="M60 20v7M60 93v7M20 60h7M93 60h7"/><path class="v-d" d="M60 60L75 69"/>' +
    '<path class="mano v-e" d="M60 60V34"/><circle class="v-e" cx="60" cy="60" r="4"/></svg>' +
    '<p>Aún no tienes turnos</p><small>Toca "Nuevo turno" o "Iniciar turno" para empezar</small></div>';
  // Pista de deslizar: la primera vez que hay turnos, la primera fila se mueve un poco y vuelve
  function pistaDeslizar() {
    var it = document.querySelector('#lista .item');
    if (!it || reducir || load('calwortime_pista', false)) return;
    save('calwortime_pista', true);
    setTimeout(function () {
      if (!it.isConnected || it.dataset.o === '1' || pantalla !== 'inicio') return;
      it.style.transform = 'translateX(-70px)';
      setTimeout(function () { if (it.dataset.o !== '1') it.style.transform = ''; }, 700);
    }, 2300);
  }
  function renderHome() {
    var h = 0, m = 0;
    S.forEach(function (s) { var c = calc(s); h += c.h; m += c.pay; });
    animar($('tot-h'), h, function (v) { return v.toFixed(2) + ' hrs acumuladas'; });
    animar($('tot-m'), m, money);
    renderSpark();
    saludo();
    $('fecha').textContent = new Date().toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
    var l = sorted();
    $('lista').innerHTML = l.length ? listaSemanas(l) : VACIO;
    pistaDeslizar();
    open = null;
  }

  /* ---------- Deslizar para opciones (sin bloquear el scroll) ---------- */
  var sx = 0, cur = null, open = null, W = 110;
  var L = $('lista');
  L.addEventListener('touchstart', function (e) {
    var it = e.target.closest('.item');
    if (!it) return;
    cur = it; sx = e.touches[0].clientX; it.style.transition = 'none';
  }, { passive: true });
  L.addEventListener('touchmove', function (e) {
    if (!cur) return;
    var dx = e.touches[0].clientX - sx + (cur.dataset.o === '1' ? -W : 0);
    cur.style.transform = 'translateX(' + Math.max(-W, Math.min(0, dx)) + 'px)';
  }, { passive: true });
  function endSwipe() {
    if (!cur) return;
    var x = new DOMMatrix(getComputedStyle(cur).transform).m41;
    var o = x < -W / 2;
    cur.style.transition = '';
    cur.style.transform = o ? 'translateX(-' + W + 'px)' : '';
    cur.dataset.o = o ? '1' : '0';
    if (o && open && open !== cur) { open.style.transform = ''; open.dataset.o = '0'; }
    open = o ? cur : null;
    cur = null;
  }
  L.addEventListener('touchend', endSwipe);
  L.addEventListener('touchcancel', endSwipe);

  /* ---------- Informes ---------- */
  function block(titulo, arr) {
    var m = 0, h = 0;
    arr.forEach(function (s) { var c = calc(s); m += c.pay; h += c.h; });
    var html = '<h4><span class="t">' + titulo + '</span><span class="lime">' + money(m) + '</span></h4><small>' +
      h.toFixed(2) + ' hrs · ' + arr.length + ' turnos</small>';
    if (!arr.length) return html + '<p class="empty">Sin registros</p>';
    return html + arr.map(function (s) {
      var c = calc(s);
      return '<div class="rr' + (s.cobro ? ' reg' : '') + '"><span><i class="dot" style="background:' + colorBq(nomBuque(s)) + '"></i>' + s.date + ' ' + s.start + '-' + s.end +
        (s.notes ? '<br><small>' + esc(s.notes) + '</small>' : '') + '</span>' +
        '<span>' + c.h.toFixed(2) + ' h<br><b class="lime">' + money(c.pay) + '</b></span>' +
        '<button class="x" data-a="del" data-id="' + s.id + '" aria-label="Eliminar">' + ic('x') + '</button></div>';
    }).join('');
  }
  function renderReport() {
    var f = $('filtro').value;
    var from = f === 'all' ? null : new Date(Date.now() - (+f) * 864e5);
    var list = sorted().filter(function (s) { return !from || new Date(s.date + 'T00:00') >= from; });
    $('rep-perfil').textContent = (P.nombre || 'Trabajador') + ' · Tarifa ' + money(P.tarifa) + '/h';
    $('rep-por').innerHTML = block(ic('clock') + 'Por Cobrar', list.filter(function (s) { return !s.paid; }));
    $('rep-pag').innerHTML = block(ic('check') + 'Pagados (Cobrados)', list.filter(function (s) { return s.paid; }));
    drawChart(list);
    dona(list);
    renderCobros();
  }
  function drawChart(list) {
    if (!window.Chart) return;
    var by = {};
    list.forEach(function (s) { by[s.date] = (by[s.date] || 0) + calc(s).pay; });
    var k = Object.keys(by).sort();
    if (chart) chart.destroy();
    chart = new Chart($('grafica'), {
      type: 'bar',
      data: {
        labels: k.map(function (d) { return d.slice(8) + ' ' + (MES3[+d.slice(5, 7) - 1] || ''); }),
        datasets: [{
          data: k.map(function (d) { return +by[d].toFixed(2); }),
          backgroundColor: function (c) {
            var a = c.chart.chartArea;
            if (!a) return cv('--cobalt');
            var g = c.chart.ctx.createLinearGradient(0, a.bottom, 0, a.top);
            g.addColorStop(0, cv('--cobalt')); g.addColorStop(1, cv('--lime'));
            return g;
          },
          borderWidth: 0, borderRadius: 8, borderSkipped: false, maxBarThickness: 38
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: { duration: 800, easing: 'easeOutQuart' },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: cv('--card'), borderColor: cv('--lime'), borderWidth: 1, displayColors: false,
            titleColor: cv('--muted'), bodyColor: cv('--lime'), bodyFont: { weight: 'bold', size: 14 },
            padding: 10, cornerRadius: 10,
            callbacks: { label: function (c) { return money(c.parsed.y); } }
          }
        },
        scales: {
          x: { ticks: { color: cv('--muted') }, grid: { display: false } },
          y: { ticks: { color: cv('--muted') }, grid: { color: 'rgba(' + cv('--ac-rgb') + ',.15)' } }
        }
      }
    });
  }

  /* ---------- Navegación ---------- */
  function go(v) {
    var dir = ORDEN.indexOf(v) - ORDEN.indexOf(pantalla);
    pantalla = v;
    document.querySelectorAll('.screen').forEach(function (e) {
      e.classList.remove('dir-der', 'dir-izq');
      e.classList.toggle('active', e.id === 'v-' + v);
    });
    if (dir !== 0) $('v-' + v).classList.add(dir > 0 ? 'dir-der' : 'dir-izq');
    document.querySelectorAll('.nav button').forEach(function (b) { b.classList.toggle('active', b.dataset.v === v); });
    $('main').scrollTop = 0;
    $('nav').style.setProperty('--i', Math.max(0, ORDEN.indexOf(v)));
    if (v === 'inicio') { renderHome(); renderTimer(); actualizarPuerto(); }
    if (v === 'informes') renderReport();
    if (v === 'perfil') fillProfile();
    if (v === 'registro' && !editId && !$('j-fecha').value) $('j-fecha').value = today();
    if (v === 'registro') { climaTurno(); actualizarPuerto(); }
  }
  function refresh() {
    renderHome();
    if ($('v-informes').classList.contains('active')) renderReport();
  }

  /* ---------- Modales ---------- */
  function openM(id) { $(id).classList.add('open'); }
  function closeM() { document.querySelectorAll('.modal').forEach(function (m) { m.classList.remove('open'); }); }
  function ask(msg, fn, ok, suave) { $('b-msg').textContent = msg; $('b-ok').textContent = ok || 'Eliminar'; $('b-ok').classList.toggle('danger', !suave); onYes = fn; openM('m-borrar'); }

  /* ---------- Ruedas de hora y calendario propios ---------- */
  var MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  var cal = { y: 0, m: 0, sel: '' };
  function buildWheel(id, n) {
    var h = '';
    for (var i = 0; i < n; i++) h += '<div class="wi" data-i="' + i + '">' + pad(i) + '</div>';
    $(id).innerHTML = h;
  }
  function wheelVal(id) {
    var c = $(id);
    return Math.max(0, Math.min(Math.round(c.scrollTop / 44), c.children.length - 1));
  }
  function wheelMark(id) {
    var v = wheelVal(id);
    Array.prototype.forEach.call($(id).children, function (e, i) { e.classList.toggle('sel', i === v); });
  }
  function wheelSet(id, i, smooth) {
    $(id).scrollTo({ top: i * 44, behavior: smooth ? 'smooth' : 'auto' });
    wheelMark(id);
  }
  function openTime(id) {
    timeTarget = id;
    var v = $(id).value || '08:00';
    openM('m-hora');
    wheelSet('w-h', +v.slice(0, 2));
    wheelSet('w-m', +v.slice(3, 5));
  }
  function drawCal(dir) {
    $('c-titulo').textContent = MESES[cal.m] + ' ' + cal.y;
    var first = new Date(cal.y, cal.m, 1).getDay();
    var days = new Date(cal.y, cal.m + 1, 0).getDate();
    var t = today(), h = '', i;
    for (i = 0; i < first; i++) h += '<span></span>';
    for (i = 1; i <= days; i++) {
      var ds = cal.y + '-' + pad(cal.m + 1) + '-' + pad(i);
      h += '<button type="button" class="day' + (ds === cal.sel ? ' sel' : '') + (ds === t ? ' hoy' : '') +
        '" data-d="' + ds + '">' + i + '</button>';
    }
    var g = $('c-grid');
    g.innerHTML = h;
    g.classList.remove('l', 'r');
    void g.offsetWidth;
    if (dir) g.classList.add(dir > 0 ? 'r' : 'l');
  }
  function openCal() {
    var v = $('j-fecha').value || today();
    var p = v.split('-');
    cal.y = +p[0]; cal.m = +p[1] - 1; cal.sel = v;
    drawCal(0);
    openM('m-fecha');
  }

  /* ---------- Formulario de jornada ---------- */
  function resetForm() {
    editId = null;
    $('f-jor').reset();
    setFest('none');
    $('j-fecha').value = today();
    $('j-pausa').value = 0;
    $('form-titulo').textContent = 'Registrar jornada';
    $('btn-guardar').textContent = 'Guardar jornada';
    $('btn-cancelar').hidden = true;
  }
  function setNow() {
    var d = new Date();
    $('j-fecha').value = today();
    $('j-ini').value = pad(d.getHours()) + ':' + pad(d.getMinutes());
    climaTurno();
  }
  function startEdit(id) {
    fromTimer = false;
    var s = S.find(function (x) { return x.id === id; });
    if (!s) return;
    editId = id;
    $('j-fecha').value = s.date; $('j-ini').value = s.start; $('j-fin').value = s.end;
    $('j-pausa').value = s.pause; setFest(s.fest); $('j-notas').value = s.notes || '';
    $('form-titulo').textContent = 'Editar jornada';
    $('btn-guardar').textContent = 'Guardar cambios';
    $('btn-cancelar').hidden = false;
    go('registro');
  }

  /* ---------- Perfil ---------- */
  function fillProfile() {
    $('p-nombre').value = P.nombre; $('p-moneda').value = P.moneda;
    $('p-tarifa').value = P.tarifa || ''; $('p-festivo').value = P.festivo;
    $('p-vib').checked = vib;
    marcarTema();
    refrescarPin();
  }

  /* ---------- Respaldos y PDF ---------- */
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function exportar() {
    var json = JSON.stringify({ app: 'Calwortime', version: 1, perfil: P, turnos: S, cobros: cobros }, null, 2);
    var name = 'calwortime-respaldo-' + today() + '.json';
    closeM();
    if (window.NativeSaveJSON) {
      window.NativeSaveJSON(json, name).catch(function () { toast('No se pudo exportar'); });
    } else {
      download(new Blob([json], { type: 'application/json' }), name);
    }
  }
  function importar(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var d = JSON.parse(r.result);
        if (!d || typeof d.perfil !== 'object' || !Array.isArray(d.turnos)) throw new Error('formato');
        var ok = d.turnos.filter(function (s) { return s && s.date && s.start && s.end; }).map(function (s, i) {
          return { id: s.id || (Date.now().toString(36) + i), date: s.date, start: s.start, end: s.end,
            pause: +s.pause || 0, fest: s.fest || 'none', notes: s.notes || '', paid: !!s.paid, cobro: s.cobro || null };
        });
        var cb = Array.isArray(d.cobros) ? d.cobros.filter(function (c) { return c && c.id && c.ts && Array.isArray(c.turnos); }) : [];
        var idsCb = {};
        cb.forEach(function (c) { idsCb[c.id] = true; });
        ok.forEach(function (s) { if (s.cobro && !idsCb[s.cobro]) s.cobro = null; });
        cobros = cb; save(KC, cobros);
        try { localStorage.removeItem(KU); } catch (e) {}   // un respaldo nuevo invalida el "Deshacer" anterior
        P = Object.assign({ nombre: '', moneda: 'Q', tarifa: 0, festivo: 100 }, d.perfil);
        S = ok;
        save(K.p, P); save(K.s, S);
        closeM(); refresh(); toast('Respaldo restaurado: ' + ok.length + ' turnos');
      } catch (e) { toast('El archivo no es un respaldo válido'); }
    };
    r.onerror = function () { toast('No se pudo leer el archivo'); };
    r.readAsText(file);
  }
  function pdf() {
    if (!window.html2pdf) return toast('El PDF no está disponible');
    document.body.classList.add('pdf');
    var name = 'calwortime-reporte-' + today() + '.pdf';
    window.html2pdf()
      .set({ margin: 8, filename: name, html2canvas: { scale: 2, backgroundColor: cv('--bg') },
        jsPDF: { unit: 'mm', format: 'a4' } })
      .from($('rep')).outputPdf('datauristring')
      .then(function (uri) {
        var b64 = uri.split(',')[1];
        if (window.NativeShare) return window.NativeShare(b64, name);
        var bin = atob(b64), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        download(new Blob([arr], { type: 'application/pdf' }), name);
      })
      .catch(function () { toast('No se pudo crear el PDF'); })
      .then(function () { document.body.classList.remove('pdf'); });
  }

  /* ---------- Eventos ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a]');
    if (b) {
      var id = b.dataset.id, a = b.dataset.a;
      if (a === 'pay') {
        var s = S.find(function (x) { return x.id === id; });
        if (s && s.cobro) { toast('Este turno ya está en un cobro guardado. Elimina ese cobro para cambiarlo.', 3800); vibrar('aviso'); }
        else if (s) { s.paid = !s.paid; save(K.s, S); cambioId = id; refresh(); cambioId = null; vibrar(s.paid ? 'exito' : 'suave'); }
      } else if (a === 'del') {
        ask('¿Eliminar esta jornada?', function () {
          S = S.filter(function (x) { return x.id !== id; });
          save(K.s, S); refresh(); toast('Jornada eliminada');
        });
      } else if (a === 'edit') startEdit(id);
      else if (a === 'cb-abrir') { var it = b.closest('.cb-item'); if (it) { it.classList.toggle('abierto'); abiertoCobro = it.classList.contains('abierto') ? id : null; } }
      else if (a === 'cb-borrar') borrarCobro(id);
      else if (a === 'cb-cheque') editarCheque(id);
      return;
    }
    var g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
    var n = e.target.closest('.nav button'); if (n) return go(n.dataset.v);
    if (e.target.closest('[data-close]') || e.target.classList.contains('modal')) closeM();
  });

  $('btn-menu').addEventListener('click', function () { openM('m-menu'); });
  $('btn-perfil').addEventListener('click', function () { go('perfil'); });
  $('btn-ahora').addEventListener('click', setNow);
  $('j-ini').addEventListener('click', function () { openTime('j-ini'); });
  $('j-fin').addEventListener('click', function () { openTime('j-fin'); });
  ['w-h', 'w-m'].forEach(function (id) {
    var t = 0;
    $(id).addEventListener('scroll', function () {
      if (t) return;
      t = requestAnimationFrame(function () { t = 0; wheelMark(id); });
    }, { passive: true });
    $(id).addEventListener('click', function (e) {
      if (e.target.dataset.i) wheelSet(id, +e.target.dataset.i, true);
    });
  });
  $('t-ok').addEventListener('click', function () {
    $(timeTarget).value = pad(wheelVal('w-h')) + ':' + pad(wheelVal('w-m'));
    closeM(); climaTurno();
  });
  $('j-fecha').addEventListener('click', openCal);
  $('c-prev').addEventListener('click', function () { cal.m--; if (cal.m < 0) { cal.m = 11; cal.y--; } drawCal(-1); });
  $('c-next').addEventListener('click', function () { cal.m++; if (cal.m > 11) { cal.m = 0; cal.y++; } drawCal(1); });
  $('c-grid').addEventListener('click', function (e) {
    var b = e.target.closest('[data-d]');
    if (!b) return;
    cal.sel = b.dataset.d;
    Array.prototype.forEach.call(this.querySelectorAll('.day'), function (x) { x.classList.toggle('sel', x === b); });
  });
  $('c-hoy').addEventListener('click', function () {
    var p = today().split('-');
    cal.y = +p[0]; cal.m = +p[1] - 1; cal.sel = today();
    drawCal(0);
  });
  $('c-ok').addEventListener('click', function () { $('j-fecha').value = cal.sel; closeM(); climaTurno(); });
  $('b-ok').addEventListener('click', function () { var f = onYes; onYes = null; closeM(); if (f) f(); });
  $('btn-cancelar').addEventListener('click', function () { fromTimer = false; resetForm(); go('inicio'); });
  $('btn-pdf').addEventListener('click', pdf);
  $('btn-export').addEventListener('click', exportar);
  $('btn-import').addEventListener('click', function () { $('file-import').click(); });
  $('file-import').addEventListener('change', function (e) {
    if (e.target.files[0]) importar(e.target.files[0]);
    e.target.value = '';
  });

  $('f-jor').addEventListener('submit', function (e) {
    e.preventDefault();
    var s = { id: editId || Date.now().toString(36), date: $('j-fecha').value, start: $('j-ini').value,
      end: $('j-fin').value, pause: +$('j-pausa').value || 0, fest: $('j-fest').value,
      notes: $('j-notas').value.trim(), paid: false };
    if (!s.date || !s.start || !s.end) return toast('Completa la fecha y las horas');
    if (editId) {
      var old = S.find(function (x) { return x.id === editId; });
      s.paid = old ? old.paid : false;
      if (old && old.cobro) s.cobro = old.cobro;
      S = S.map(function (x) { return x.id === editId ? s : x; });
    } else S.push(s);
    save(K.s, S);
    if (fromTimer) { fromTimer = false; limpiarActivo(); }
    resetForm();
    toast(P.tarifa > 0 ? 'Jornada guardada' : 'Guardada. Configura tu tarifa en Perfil');
    vibrar('exito');
    ultimoId = s.id;
    go('inicio');
    ultimoId = null;
    setTimeout(function () {
      var n = document.querySelector('.item.nuevo');
      if (n && n.scrollIntoView) n.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 300);
  });

  $('f-perfil').addEventListener('submit', function (e) {
    e.preventDefault();
    P = { nombre: $('p-nombre').value.trim(), moneda: $('p-moneda').value.trim() || 'Q',
      tarifa: Math.max(0, parseFloat($('p-tarifa').value) || 0),
      festivo: Math.max(0, parseFloat($('p-festivo').value) || 0) };
    save(K.p, P);
    toast('Perfil guardado');
    go('inicio');
  });

  /* ---------- Selector de opciones propio ---------- */
  var FEST = [['none', 'Día normal (sin recargo)'], ['all', 'Todo el turno es festivo'],
    ['start', 'Solo entrada (antes de medianoche)'], ['end', 'Solo salida (después de medianoche)']];
  var FILT = [['15', '15 días'], ['30', '30 días'], ['all', 'Todo']];
  var pickCb = null;
  function lbl(list, v) {
    for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1];
    return list[0][1];
  }
  function setFest(v) { $('j-fest').value = v; $('j-fest-t').value = lbl(FEST, v); }
  function setFilt(v) { $('filtro').value = v; $('filtro-t').textContent = lbl(FILT, v); }
  function pick(title, opts, cur, cb) {
    $('pk-t').textContent = title;
    $('pk-l').innerHTML = opts.map(function (o) {
      return '<button type="button" class="opt' + (o[0] === cur ? ' sel' : '') + '" data-v="' + o[0] + '"><span>' + o[1] + '</span>' + ic('tick') + '</button>';
    }).join('');
    pickCb = cb;
    openM('m-pick');
  }
  $('pk-l').addEventListener('click', function (e) {
    var b = e.target.closest('[data-v]');
    if (!b) return;
    var f = pickCb; pickCb = null; closeM();
    if (f) f(b.dataset.v);
  });
  $('j-fest-t').addEventListener('click', function () { pick('Recargo festivo', FEST, $('j-fest').value, setFest); });
  $('filtro-b').addEventListener('click', function () {
    pick('Periodo', FILT, $('filtro').value, function (v) { setFilt(v); renderReport(); });
  });

  /* ---------- Turno en curso: iniciar y terminar ---------- */
  var KA = 'calwortime_activo';
  var activo = load(KA, null);
  if (!activo || !activo.date || !activo.start || !activo.ts) activo = null;
  var fromTimer = false;
  function limpiarActivo() {
    activo = null;
    try { localStorage.removeItem(KA); } catch (e) {}
    renderTimer();
  }
  function hhmm(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function renderTimer() {
    var on = !!activo;
    $('timer').classList.toggle('on', on);
    $('btn-timer').classList.toggle('stop', on);
    $('btn-timer-t').textContent = on ? 'Terminar turno' : 'Iniciar turno';
    $('btn-timer-i').setAttribute('href', on ? '#i-stop' : '#i-play');
    $('btn-descartar').hidden = !on;
    if (!on) { $('t-estado').textContent = 'Sin turno en curso'; $('t-reloj').textContent = '00:00'; return; }
    var min = Math.max(0, Math.floor((Date.now() - activo.ts) / 6e4));
    $('t-estado').textContent = 'En curso desde ' + activo.start;
    $('t-reloj').textContent = pad(Math.floor(min / 60)) + ':' + pad(min % 60) + ' h';
  }
  function toggleTimer() {
    var ahora = new Date();
    if (!activo) {
      activo = { date: today(), start: hhmm(ahora), ts: ahora.getTime() };
      save(KA, activo);
      renderTimer();
      toast('Turno iniciado a las ' + activo.start);
      vibrar('suave');
      return;
    }
    var horas = (ahora.getTime() - activo.ts) / 36e5;
    fromTimer = true; editId = null;
    $('j-fecha').value = activo.date; $('j-ini').value = activo.start; $('j-fin').value = hhmm(ahora);
    $('j-pausa').value = 0; setFest('none'); $('j-notas').value = activo.bq || '';
    $('form-titulo').textContent = 'Terminar turno';
    $('btn-cancelar').hidden = false;
    go('registro');
    vibrar('suave');
    toast(horas >= 24 ? 'Pasaron más de 24 h: revisa la hora de salida' : 'Completa los datos y guarda');
  }
  $('btn-timer').addEventListener('click', toggleTimer);
  $('btn-probar-vib').addEventListener('click', function () {
    if (window.NativeHaptics) {
      window.NativeHaptics('prueba').then(function (r) { toast('Plugin activo: ' + r, 4500); });
    } else if (navigator.vibrate) {
      toast('Sin plugin. Navegador: ' + (navigator.vibrate(300) ? 'enviado' : 'rechazado'), 4500);
    } else {
      toast('Este dispositivo no permite vibrar desde la app', 4500);
    }
  });
  $('p-vib').addEventListener('change', function () {
    vib = this.checked;
    save('calwortime_vibrar', vib);
    if (vib) vibrar('suave');
  });
  $('btn-descartar').addEventListener('click', function () {
    ask('¿Descartar el turno en curso?', function () { limpiarActivo(); toast('Turno descartado'); }, 'Descartar');
  });
  setInterval(function () { if (activo && $('v-inicio').classList.contains('active')) renderTimer(); }, 20000);
  document.addEventListener('visibilitychange', function () { if (activo) renderTimer(); });

  /* ---------- Bloqueo con PIN y huella ---------- */
  var KP = 'calwortime_pin', KB = 'calwortime_bq', KBIO = 'calwortime_bio';
  var pinData = load(KP, null);
  if (!pinData || !pinData.s || !pinData.h) pinData = null;
  var bioOn = load(KBIO, false) === true;
  var bq = { modo: null, buf: '', primero: '', cb: null };
  var TITULOS = { abrir: 'Ingresa tu PIN', crear: 'Crea tu PIN de 4 dígitos', confirmar: 'Repite tu PIN', verificar: 'Confirma tu PIN actual' };
  function sha(txt) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)).then(function (b) {
        return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      });
    }
    var h = 5381, i;
    for (i = 0; i < txt.length; i++) h = ((h << 5) + h + txt.charCodeAt(i)) | 0;
    return Promise.resolve('d' + (h >>> 0).toString(16));
  }
  function bioDisponible() { return window.NativeBiometria ? window.NativeBiometria.disponible() : Promise.resolve(false); }
  function dibujarPuntos() {
    var h = '', i;
    for (i = 0; i < 4; i++) h += '<i class="' + (i < bq.buf.length ? 'on' : '') + '"></i>';
    $('bq-pts').innerHTML = h;
  }
  function esperaRestante() {
    var e = load(KB, { f: 0, hasta: 0 });
    return Math.max(0, Math.ceil(((e.hasta || 0) - Date.now()) / 1000));
  }
  function msgBq(t) { $('bq-msg').textContent = t || ''; }
  function abrirBloqueo(modo, cb) {
    bq.modo = modo; bq.buf = ''; bq.primero = ''; bq.cb = cb || null;
    $('bq-t').textContent = TITULOS[modo];
    $('bq-cerrar').hidden = modo === 'abrir';
    $('bq-olvide').hidden = modo !== 'abrir';
    $('bq-bio').style.visibility = (modo === 'abrir' && bioOn && window.NativeBiometria) ? 'visible' : 'hidden';
    msgBq(''); dibujarPuntos();
    $('bloqueo').hidden = false;
    if (modo === 'abrir') {
      var w = esperaRestante();
      if (w) msgBq('Espera ' + w + ' s para intentar de nuevo');
      else if (bioOn && window.NativeBiometria) setTimeout(intentarBio, 500);
    }
  }
  function cerrarBloqueo(ok) {
    $('bloqueo').hidden = true;
    var f = bq.cb; bq.cb = null; bq.modo = null;
    if (f) f(ok);
  }
  function intentarBio() {
    if (bq.modo !== 'abrir' || !window.NativeBiometria) return;
    window.NativeBiometria.verificar().then(function (ok) {
      if (ok && bq.modo === 'abrir') { vibrar('exito'); cerrarBloqueo(true); }
    });
  }
  function errorPin(texto) {
    var p = $('bq-pts');
    p.classList.remove('err'); void p.offsetWidth; p.classList.add('err');
    vibrar('aviso'); msgBq(texto); bq.buf = '';
    setTimeout(dibujarPuntos, 350);
  }
  function tecla(k) {
    if (!bq.modo) return;
    if (k === 'bio') { intentarBio(); return; }
    if (k === 'del') { bq.buf = bq.buf.slice(0, -1); dibujarPuntos(); return; }
    if (bq.modo === 'abrir' && esperaRestante()) { msgBq('Espera ' + esperaRestante() + ' s para intentar de nuevo'); return; }
    if (bq.buf.length >= 4) return;
    bq.buf += k; dibujarPuntos();
    if (bq.buf.length === 4) setTimeout(procesarPin, 120);
  }
  function procesarPin() {
    var pin = bq.buf, modo = bq.modo;
    if (modo === 'crear') {
      bq.primero = pin; bq.buf = ''; bq.modo = 'confirmar';
      $('bq-t').textContent = TITULOS.confirmar; msgBq(''); dibujarPuntos();
      return;
    }
    if (modo === 'confirmar') {
      if (pin !== bq.primero) {
        bq.modo = 'crear'; bq.primero = ''; $('bq-t').textContent = TITULOS.crear;
        errorPin('Los PIN no coinciden. Intenta de nuevo');
        return;
      }
      var salt = Math.random().toString(36).slice(2);
      sha(salt + pin).then(function (h) {
        pinData = { s: salt, h: h }; save(KP, pinData);
        vibrar('exito'); cerrarBloqueo(true); toast('PIN guardado');
      });
      return;
    }
    if (!pinData) { cerrarBloqueo(true); return; }
    sha(pinData.s + pin).then(function (h) {
      if (h === pinData.h) {
        try { localStorage.removeItem(KB); } catch (e) {}
        vibrar('exito'); cerrarBloqueo(true);
        return;
      }
      if (modo === 'abrir') {
        var e = load(KB, { f: 0, hasta: 0 });
        e.f = (e.f || 0) + 1;
        if (e.f >= 5) { e.f = 0; e.hasta = Date.now() + 30000; }
        save(KB, e);
        errorPin(e.hasta > Date.now() ? 'Demasiados intentos. Espera 30 s' : 'PIN incorrecto (' + (5 - e.f) + ' intentos restantes)');
      } else { errorPin('PIN incorrecto'); }
    });
  }
  (function () {
    var h = '';
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'].forEach(function (k) {
      var lbl = k === 'del' ? ic('back') : k === 'bio' ? ic('finger') : k;
      h += '<button type="button" class="bq-k" data-k="' + k + '"' + (k === 'bio' ? ' id="bq-bio"' : '') + '>' + lbl + '</button>';
    });
    $('bq-teclado').innerHTML = h;
  })();
  function refrescarPin() {
    $('p-pin').checked = !!pinData;
    $('btn-cambiar-pin').hidden = !pinData;
    bioDisponible().then(function (ok) {
      $('fila-huella').hidden = !(pinData && ok);
      $('p-bio').checked = bioOn;
    });
  }
  $('bq-teclado').addEventListener('click', function (e) {
    var b = e.target.closest('[data-k]');
    if (b) tecla(b.dataset.k);
  });
  $('bq-cerrar').addEventListener('click', function () { cerrarBloqueo(false); });
  $('bq-olvide').addEventListener('click', function () {
    ask('Esto borra todos tus turnos, tu perfil y el PIN. ¿Continuar?', function () {
      ['calwortime_perfil', 'calwortime_turnos', 'calwortime_activo', 'calwortime_pin', 'calwortime_bio', 'calwortime_bq', 'calwortime_pista', 'calwortime_vibrar', 'calwortime_cobros', 'calwortime_undo', 'calwortime_buques', 'calwortime_tema'].forEach(function (k) {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      location.reload();
    }, 'Borrar todo');
  });
  $('p-pin').addEventListener('change', function () {
    if (this.checked) {
      abrirBloqueo('crear', function () { refrescarPin(); });
    } else {
      abrirBloqueo('verificar', function (ok) {
        if (ok) {
          pinData = null; bioOn = false;
          try { localStorage.removeItem(KP); localStorage.removeItem(KBIO); localStorage.removeItem(KB); } catch (e) {}
          toast('Bloqueo desactivado');
        }
        refrescarPin();
      });
    }
  });
  $('btn-cambiar-pin').addEventListener('click', function () {
    abrirBloqueo('verificar', function (ok) {
      if (ok) abrirBloqueo('crear', function () { refrescarPin(); });
    });
  });
  $('p-bio').addEventListener('change', function () {
    var self = this;
    if (!self.checked) { bioOn = false; save(KBIO, false); return; }
    if (!window.NativeBiometria) { self.checked = false; return; }
    window.NativeBiometria.verificar().then(function (ok) {
      bioOn = ok; save(KBIO, ok); self.checked = ok;
      toast(ok ? 'Huella activada' : 'No se pudo verificar la huella');
    });
  });
  // Al volver a la app tras más de 30 s en segundo plano, vuelve a pedir el PIN
  var ocultoDesde = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { ocultoDesde = Date.now(); return; }
    if (pinData && ocultoDesde && Date.now() - ocultoDesde > 30000 && $('bloqueo').hidden) abrirBloqueo('abrir', null);
    ocultoDesde = 0;
  });

  /* ---------- Registro de cobros ---------- */
  var KC = 'calwortime_cobros', KU = 'calwortime_undo';
  var cobros = load(KC, []);
  if (!Array.isArray(cobros)) cobros = [];
  var ultimoCobro = null, abiertoCobro = null;
  function fechaHora(ts) {
    var d = new Date(ts);
    return d.getDate() + ' ' + MES3[d.getMonth()] + ' ' + d.getFullYear() + ' · ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function sumar(arr) {
    var m = 0, h = 0;
    arr.forEach(function (s) { var c = calc(s); m += c.pay; h += c.h; });
    return { m: m, h: h, n: arr.length };
  }
  function enTurnos(n) { return n + (n === 1 ? ' turno' : ' turnos'); }
  function pagadosSinRegistrar() { return S.filter(function (s) { return s.paid && !s.cobro; }); }
  function porCobrar() { return S.filter(function (s) { return !s.paid; }); }
  function pagadosTodos() { return S.filter(function (s) { return s.paid; }); }
  function detalle(arr) {
    return arr.slice().sort(function (a, b) { return (a.date + a.start).localeCompare(b.date + b.start); }).map(function (s) {
      var c = calc(s);
      return { d: s.date, i: s.start, f: s.end, n: s.notes || '', m: +c.pay.toFixed(2), h: +c.h.toFixed(2) };
    });
  }
  function nuevoCobro(arr, tipo) {
    var t = sumar(arr), id = 'c' + Date.now().toString(36);
    cobros.push({ id: id, ts: Date.now(), tipo: tipo, total: +t.m.toFixed(2), h: +t.h.toFixed(2), n: arr.length, mon: P.moneda, turnos: detalle(arr) });
    return id;
  }
  function cobroHtml(c) {
    var det = (c.turnos || []).map(function (t) {
      return '<div class="cb-l"><span>' + esc(t.d) + ' · ' + esc(t.i) + ' - ' + esc(t.f) + (t.n ? ' · ' + esc(t.n) : '') + '</span><span>' + esc(c.mon) + ' ' + (+t.m).toFixed(2) + '</span></div>';
    }).join('');
    var chip = '';
    if (tieneCheque(c)) {
      var r = resultado(+c.total, +c.cheque, c.inc, c.tar || P.tarifa);
      chip = '<small class="cb-chip ' + (r.dif > 0 ? 'pos' : r.dif < 0 ? 'neg' : '') + '">Dif. ' + signo(r.dif, c.mon) + '</small>';
    }
    return '<div class="cb-item' + (c.id === ultimoCobro ? ' nuevo' : '') + (c.id === abiertoCobro ? ' abierto' : '') + '">' +
      '<div class="cb-top" data-a="cb-abrir" data-id="' + esc(c.id) + '"><div><b>' + fechaHora(c.ts) +
      (c.tipo === 'completo' ? '<span class="cb-tag">Completo</span>' : '') + '</b><small>' + enTurnos(c.n) + ' · ' + (+c.h).toFixed(2) + ' h</small></div>' +
      '<div class="cb-der"><div class="cb-monto">' + esc(c.mon) + ' ' + (+c.total).toFixed(2) + '</div>' + chip + '</div></div>' +
      '<div class="cb-det">' + chequeDetalle(c) + det + '<button type="button" class="link" data-a="cb-borrar" data-id="' + esc(c.id) + '">Eliminar este registro</button></div></div>';
  }
  function renderCobros() {
    var a = sumar(pagadosSinRegistrar()), b = sumar(porCobrar()), q = sumar(pagadosTodos());
    $('cb-t1').textContent = a.n ? enTurnos(a.n) + (a.n === 1 ? ' pagado' : ' pagados') + ' sin registrar' : 'Sin turnos pagados por registrar';
    $('cb-m1').textContent = money(a.m);
    $('cb-t2').textContent = b.n ? enTurnos(b.n) + ' por cobrar (no se tocan)' : 'Sin turnos por cobrar';
    $('cb-m2').textContent = money(b.m);
    $('cb-t3').textContent = q.n ? 'Cobrar completo quita ' + enTurnos(q.n) + (q.n === 1 ? ' pagado' : ' pagados') : 'Cobrar completo: sin turnos pagados';
    $('cb-m3').textContent = money(q.m);
    $('btn-cobro').disabled = !a.n;
    $('btn-cobro-todo').disabled = !q.n;
    var l = cobros.slice().sort(function (x, y) { return y.ts - x.ts; });
    $('lista-cobros').innerHTML = l.length ? l.map(cobroHtml).join('') : '<p class="empty">Aún no has guardado cobros. Marca turnos como pagados y toca "Guardar cobro", o usa "Cobrar completo".</p>';
    var u = load(KU, null);
    $('btn-deshacer').hidden = !(u && Array.isArray(u.turnos) && (!u.cobro || cobros.some(function (c) { return c.id === u.cobro; })));
    renderCheques();
  }
  function terminarCobro(id, msg, fiesta) {
    ultimoCobro = id; renderCobros(); refresh(); ultimoCobro = null;
    vibrar('exito'); toast(msg, 3200);
    if (fiesta) confeti();
  }
  function cobroPorId(id) { return cobros.filter(function (x) { return x.id === id; })[0]; }
  function guardarCobro() {
    var a = sumar(pagadosSinRegistrar());
    if (!a.n) return;
    abrirCheque({
      titulo: 'Guardar cobro', ok: 'Guardar cobro', nuevo: true,
      sub: 'Se guardará un cobro de ' + money(a.m) + ' (' + enTurnos(a.n) + ', ' + a.h.toFixed(2) + ' h) con la fecha y la hora de ahora. Los turnos seguirán en la lista.',
      turnos: detalle(pagadosSinRegistrar()), esperado: a.m, tar: P.tarifa, mon: P.moneda,
      cb: function (real, incs) {
        var p = pagadosSinRegistrar();
        if (!p.length) return;
        var id = nuevoCobro(p, 'parcial'), t = sumar(p);
        p.forEach(function (s) { s.cobro = id; });
        asignarCheque(cobroPorId(id), real, incs, P.tarifa);
        save(KC, cobros); save(K.s, S);
        terminarCobro(id, 'Cobro guardado: ' + money(t.m));
      }
    });
  }
  function cobrarCompleto() {
    var quitar = pagadosTodos(), nuevos = pagadosSinRegistrar();
    if (!quitar.length) return;
    var tn = sumar(nuevos), previos = quitar.length - nuevos.length;
    var cola = ' y se quitarán de la lista ' + enTurnos(quitar.length) + (quitar.length === 1 ? ' pagado' : ' pagados')
      + (previos ? ' (' + previos + ' ya estaba' + (previos === 1 ? '' : 'n') + ' en un cobro guardado)' : '')
      + '. Los turnos por cobrar no se tocan. Podrás deshacerlo.';
    function hacer(real, incs) {
      var q = pagadosTodos(), p = pagadosSinRegistrar();
      if (!q.length) return;
      var copia = JSON.parse(JSON.stringify(S)), id = null, t = sumar(p), ids = {};
      if (p.length) { id = nuevoCobro(p, 'completo'); asignarCheque(cobroPorId(id), real, incs, P.tarifa); }
      q.forEach(function (x) { ids[x.id] = true; });
      S = S.filter(function (x) { return !ids[x.id]; });
      save(K.s, S); save(KC, cobros); save(KU, { cobro: id, turnos: copia });
      terminarCobro(id, id ? 'Cobro completo guardado: ' + money(t.m) : 'Turnos pagados quitados de la lista', !!id);
    }
    if (nuevos.length) {
      abrirCheque({
        titulo: 'Cobrar completo', ok: 'Cobrar completo', nuevo: true,
        sub: 'Se guardará un cobro de ' + money(tn.m) + ' (' + enTurnos(tn.n) + ', ' + tn.h.toFixed(2) + ' h) con la fecha y la hora de ahora' + cola,
        turnos: detalle(nuevos), esperado: tn.m, tar: P.tarifa, mon: P.moneda, cb: hacer
      });
    } else {
      ask('No hay cobros nuevos por registrar' + cola + ' ¿Continuar?', function () { hacer(null, []); }, 'Cobrar completo', true);
    }
  }
  function deshacerCompleto() {
    var u = load(KU, null);
    if (!u || !Array.isArray(u.turnos)) return;
    ask('Se restaurarán los turnos que quitó el último cobro completo' + (u.cobro ? ' y se quitará ese cobro del historial' : '') + '. ¿Continuar?', function () {
      if (u.cobro) cobros = cobros.filter(function (c) { return c.id !== u.cobro; });
      var ids = {};
      S.forEach(function (x) { ids[x.id] = true; });
      var n = 0;
      u.turnos.forEach(function (x) { if (!ids[x.id]) { S.push(x); n++; } });
      try { localStorage.removeItem(KU); } catch (e) {}
      save(KC, cobros); save(K.s, S);
      renderCobros(); refresh(); vibrar('suave'); toast('Deshecho: ' + enTurnos(n) + ' restaurado' + (n === 1 ? '' : 's'), 3200);
    }, 'Deshacer', true);
  }
  function borrarCobro(id) {
    var c = cobros.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    ask('Se eliminará este registro del historial. Si sus turnos siguen en la lista, quedarán como pagados sin registrar; si ya se quitaron, solo se recuperan con "Deshacer" (si fue el último cobro completo). ¿Continuar?', function () {
      cobros = cobros.filter(function (x) { return x.id !== id; });
      S.forEach(function (s) { if (s.cobro === id) s.cobro = null; });
      var u = load(KU, null);
      if (u && u.cobro === id) { try { localStorage.removeItem(KU); } catch (e) {} }
      save(KC, cobros); save(K.s, S);
      renderCobros(); refresh(); vibrar('suave'); toast('Registro eliminado');
    }, 'Eliminar');
  }
  /* ---------- Cheque: lo que realmente te pagan, diferencia e incentivos ---------- */
  function tieneCheque(c) { return c.cheque !== undefined && c.cheque !== null; }
  function numero(v) { var n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; }
  function mayus(t) { return String(t).replace(/[^A-ZÁÉÍÓÚÑ]/g, '').length; }
  function buquesDe(turnos) {
    var g = {}, orden = [];
    (turnos || []).forEach(function (t) {
      var nombre = String(t.n || '').replace(/\s+/g, ' ').trim(), k = 'b:' + nombre.toLowerCase();
      if (!g[k]) { g[k] = { b: nombre || 'Sin buque', g: 0, h: 0 }; orden.push(k); }
      else if (nombre && mayus(nombre) > mayus(g[k].b)) g[k].b = nombre;   // prefiere la variante mejor escrita
      g[k].g += +t.m || 0; g[k].h += +t.h || 0;
    });
    return orden.map(function (k) { return g[k]; }).sort(function (a, b) { return b.g - a.g; });
  }
  // esperado = lo que sumaron tus turnos; real = el cheque; incentivos = lo que el cheque agrega por buque
  function resultado(esperado, real, incs, tar) {
    var i = 0;
    (incs || []).forEach(function (x) { i += +x.m || 0; });
    var base = real - i, dif = base - esperado;
    if (Math.abs(dif) < 0.005) dif = 0;
    return { real: real, inc: i, base: base, dif: dif, h: tar > 0 ? dif / tar : null };
  }
  function signo(m, mon) { return (m > 0 ? '+' : m < 0 ? '-' : '') + mon + ' ' + Math.abs(m).toFixed(2); }
  function tiempo(h) {
    if (h === null) return 'sin tarifa';
    var t = Math.round(Math.abs(h) * 60);
    return (h > 0.0001 ? '+' : h < -0.0001 ? '-' : '') + Math.floor(t / 60) + ' h ' + pad(t % 60) + ' min';
  }
  function resumenHtml(esp, real, incs, tar, mon) {
    var h = '<div class="ch-l"><span>Esperado por tus turnos</span><b>' + esc(mon) + ' ' + esp.toFixed(2) + '</b></div>';
    if (real === null) return h + '<p class="ch-nota">Escribe el monto del cheque para ver la diferencia.</p>';
    var r = resultado(esp, real, incs, tar);
    h += '<div class="ch-l"><span>Cheque real</span><b>' + esc(mon) + ' ' + real.toFixed(2) + '</b></div>';
    if (r.inc) {
      h += '<div class="ch-l"><span>Incentivos</span><b>- ' + esc(mon) + ' ' + r.inc.toFixed(2) + '</b></div>' +
        '<div class="ch-l"><span>Pago por horas</span><b>' + esc(mon) + ' ' + r.base.toFixed(2) + '</b></div>';
    }
    h += '<div class="ch-dif ' + (r.dif > 0 ? 'pos' : r.dif < 0 ? 'neg' : '') + '"><span>Diferencia</span><b>' + signo(r.dif, esc(mon)) + '</b>' +
      '<small>≈ ' + tiempo(r.h) + (tar > 0 ? ' (a ' + esc(mon) + ' ' + (+tar).toFixed(2) + ' por hora)' : '') + '</small></div>' +
      '<p class="ch-nota">' + (r.dif > 0 ? 'Te pagaron de más que lo registrado.' : r.dif < 0 ? 'Te pagaron de menos que lo registrado.' : 'Coincide con lo que registraste.') + '</p>';
    return h;
  }
  function incentivosHtml(incs, mon) {
    if (!incs || !incs.length) return '';
    return '<div class="ch-sec">Incentivos</div>' + incs.map(function (x) {
      var g = +x.g || 0, hh = +x.h || 0, m = +x.m || 0;
      return '<div class="ch-ib"><div class="ch-ib-t"><span><i class="dot" style="background:' + colorBq(x.b === 'Sin buque' ? '' : x.b) + '"></i>' + esc(x.b) + '</span><b>' + esc(mon) + ' ' + m.toFixed(2) + '</b></div>' +
        '<small>' + (g > 0 ? '≈ ' + (m / g * 100).toFixed(1) + '% de lo ganado' : '') + (g > 0 && hh > 0 ? ' · ' : '') + (hh > 0 ? esc(mon) + ' ' + (m / hh).toFixed(2) + ' por hora' : '') + '</small></div>';
    }).join('');
  }
  function chequeDetalle(c) {
    if (!tieneCheque(c)) {
      return '<div class="ch-box"><small>Compara lo que te pagaron con lo que registraste.</small>' +
        '<button type="button" class="btn ghost sm" data-a="cb-cheque" data-id="' + esc(c.id) + '"><svg class="ic"><use href="#i-plus"/></svg>Agregar cheque</button></div>';
    }
    return '<div class="ch-box">' + resumenHtml(+c.total, +c.cheque, c.inc, c.tar || P.tarifa, c.mon) + incentivosHtml(c.inc, c.mon) +
      '<button type="button" class="link" data-a="cb-cheque" data-id="' + esc(c.id) + '">Editar cheque</button></div>';
  }
  function asignarCheque(c, real, incs, tar) {
    if (!c) return;
    if (real === null) { delete c.cheque; delete c.inc; delete c.tar; return; }
    c.cheque = +real.toFixed(2); c.inc = incs || []; c.tar = tar;
  }
  function renderCheques() {
    var l = cobros.filter(tieneCheque);
    if (!l.length) {
      $('chq-res').innerHTML = '<p class="empty">Aún no has registrado ningún cheque. Escríbelo al guardar un cobro, o abre un cobro del historial y toca "Agregar cheque".</p>';
      return;
    }
    var mon = l[0].mon, esp = 0, base = 0, inc = 0, dif = 0, hh = 0, sinTar = false, pb = {}, orden = [];
    l.forEach(function (c) {
      var r = resultado(+c.total, +c.cheque, c.inc, c.tar || P.tarifa);
      esp += +c.total; base += r.base; inc += r.inc; dif += r.dif;
      if (r.h === null) sinTar = true; else hh += r.h;
      (c.inc || []).forEach(function (x) {
        var k = 'b:' + String(x.b).toLowerCase();
        if (!pb[k]) { pb[k] = { b: x.b, n: 0, m: 0, g: 0, h: 0 }; orden.push(k); }
        pb[k].n++; pb[k].m += +x.m || 0; pb[k].g += +x.g || 0; pb[k].h += +x.h || 0;
      });
    });
    var h = '<div class="ch-l"><span>Cheques comparados</span><b>' + l.length + '</b></div>' +
      '<div class="ch-l"><span>Esperado por tus turnos</span><b>' + esc(mon) + ' ' + esp.toFixed(2) + '</b></div>' +
      '<div class="ch-l"><span>Pago por horas recibido</span><b>' + esc(mon) + ' ' + base.toFixed(2) + '</b></div>' +
      (inc ? '<div class="ch-l"><span>Incentivos recibidos</span><b>' + esc(mon) + ' ' + inc.toFixed(2) + '</b></div>' : '') +
      '<div class="ch-dif ' + (dif > 0.005 ? 'pos' : dif < -0.005 ? 'neg' : '') + '"><span>Diferencia acumulada</span><b>' + signo(Math.abs(dif) < 0.005 ? 0 : dif, esc(mon)) + '</b>' +
      '<small>≈ ' + (sinTar ? 'sin tarifa en algunos cheques' : tiempo(hh)) + '</small></div>';
    if (orden.length) {
      h += '<div class="ch-sec">Incentivo por buque</div>' + orden.map(function (k) {
        var x = pb[k];
        return '<div class="ch-ib"><div class="ch-ib-t"><span><i class="dot" style="background:' + colorBq(x.b === 'Sin buque' ? '' : x.b) + '"></i>' + esc(x.b) + '</span><b>' + esc(mon) + ' ' + x.m.toFixed(2) + '</b></div>' +
          '<small>' + x.n + (x.n === 1 ? ' cheque' : ' cheques') + ' · promedio ' + esc(mon) + ' ' + (x.m / x.n).toFixed(2) +
          (x.g > 0 ? ' · ≈ ' + (x.m / x.g * 100).toFixed(1) + '% de lo ganado' : '') + (x.h > 0 ? ' · ' + esc(mon) + ' ' + (x.m / x.h).toFixed(2) + ' por hora' : '') + '</small></div>';
      }).join('');
    }
    $('chq-res').innerHTML = h;
  }

  // Ventana para escribir el cheque
  var chq = null;
  function leerCheque() {
    var real = numero($('ch-real').value), incs = [];
    if (real !== null && real < 0) real = null;
    Array.prototype.forEach.call(document.querySelectorAll('#ch-bq .ch-inc'), function (inp) {
      var m = numero(inp.value), g = chq.grupos[+inp.getAttribute('data-i')];
      if (m !== null && m > 0 && g) incs.push({ b: g.b, m: +m.toFixed(2), g: +g.g.toFixed(2), h: +g.h.toFixed(2) });
    });
    return { real: real, incs: incs };
  }
  function actualizarCheque() {
    if (!chq) return;
    var d = leerCheque();
    $('ch-res').innerHTML = resumenHtml(chq.esperado, d.real, d.incs, chq.tar, chq.mon);
    chq.grupos.forEach(function (g, i) {
      var inp = document.querySelector('#ch-bq .ch-inc[data-i="' + i + '"]'), m = inp ? numero(inp.value) : null, el = $('ch-pc' + i);
      el.textContent = (m && m > 0 && g.g > 0) ? '≈ ' + (m / g.g * 100).toFixed(1) + '%' + (g.h > 0 ? ' · ' + esc(chq.mon) + ' ' + (m / g.h).toFixed(2) + '/h' : '') : '';
    });
  }
  function abrirCheque(o) {
    chq = o; chq.grupos = buquesDe(o.turnos);
    $('ch-t').textContent = o.titulo; $('ch-sub').textContent = o.sub || ''; $('ch-ok').textContent = o.ok;
    $('ch-lbl').textContent = o.nuevo ? 'Monto real del cheque (opcional)' : 'Monto real del cheque';
    $('ch-real').value = o.real !== undefined && o.real !== null ? o.real : '';
    var prev = {};
    (o.inc || []).forEach(function (x) { prev['b:' + String(x.b).toLowerCase()] = x.m; });
    $('ch-inc-t').hidden = !chq.grupos.length;
    $('ch-bq').innerHTML = chq.grupos.map(function (g, i) {
      var k = 'b:' + g.b.toLowerCase(), v = Object.prototype.hasOwnProperty.call(prev, k) ? prev[k] : '';
      return '<div class="ch-fila"><div><b><i class="dot" style="background:' + colorBq(g.b === 'Sin buque' ? '' : g.b) + '"></i>' + esc(g.b) + '</b>' +
        '<small>Ganado ' + esc(o.mon) + ' ' + g.g.toFixed(2) + ' · ' + g.h.toFixed(2) + ' h</small></div>' +
        '<div class="ch-in"><input type="number" class="ch-inc" data-i="' + i + '" inputmode="decimal" step="0.01" min="0" placeholder="0.00" value="' + v + '"><small class="ch-pc" id="ch-pc' + i + '"></small></div></div>';
    }).join('');
    actualizarCheque();
    openM('m-cheque');
  }
  function editarCheque(id) {
    var c = cobroPorId(id);
    if (!c) return;
    abrirCheque({
      titulo: 'Cheque del cobro', ok: 'Guardar', nuevo: false,
      sub: fechaHora(c.ts) + ' · ' + enTurnos(c.n) + ' · esperado ' + c.mon + ' ' + (+c.total).toFixed(2),
      turnos: c.turnos, esperado: +c.total, tar: c.tar || P.tarifa, mon: c.mon,
      real: tieneCheque(c) ? c.cheque : null, inc: c.inc || [],
      cb: function (real, incs) {
        asignarCheque(c, real, incs, c.tar || P.tarifa);
        save(KC, cobros); renderCobros(); vibrar('exito');
        toast(real === null ? 'Cheque quitado' : 'Cheque guardado', 2600);
      }
    });
  }
  $('ch-real').addEventListener('input', actualizarCheque);
  $('ch-bq').addEventListener('input', actualizarCheque);
  $('ch-ok').addEventListener('click', function () {
    var d = leerCheque();
    if (d.real === null && d.incs.length) { toast('Escribe el monto del cheque para guardar los incentivos', 3200); $('ch-real').focus(); return; }
    var cb = chq && chq.cb;
    closeM();
    if (cb) cb(d.real, d.incs);
  });

  $('btn-cobro').addEventListener('click', guardarCobro);
  $('btn-cobro-todo').addEventListener('click', cobrarCompleto);
  $('btn-deshacer').addEventListener('click', deshacerCompleto);

  /* ---------- Clima y buques de Puerto Barrios (con internet; sin señal usa lo último guardado) ---------- */
  var KCL = 'calwortime_clima', KBU = 'calwortime_llegadas';
  var URL_CLIMA = 'https://api.open-meteo.com/v1/forecast?latitude=15.735&longitude=-88.605' +
    '&hourly=temperature_2m,precipitation_probability,precipitation,wind_gusts_10m' +
    '&timezone=America%2FGuatemala&forecast_days=7';
  var URL_BUQUES = 'https://raw.githubusercontent.com/komalastudiogt-lab/Calwortime/datos/buques.json';
  var HORA = 36e5, pidiendo = {}, fallo = {};

  function climaValido(d) {
    var h = d && d.hourly;
    return !!h && ['time', 'temperature_2m', 'precipitation_probability', 'precipitation', 'wind_gusts_10m']
      .every(function (k) { return Array.isArray(h[k]); });
  }
  function buquesValido(d) { return !!d && Array.isArray(d.en_puerto) && Array.isArray(d.en_camino) && !isNaN(Date.parse(d.actualizado)); }
  function leerRed(k, valido) { var g = load(k, null); return g && g.ts && valido(g.d) ? g : null; }

  // Pide los datos solo si lo guardado ya venció; tras un fallo espera 1 minuto
  function traer(k, url, vence, valido, listo) {
    var g = leerRed(k, valido);
    if (pidiendo[k] || (g && Date.now() - g.ts < vence && Date.now() >= g.ts) || Date.now() - (fallo[k] || 0) < 6e4) return;
    pidiendo[k] = true;
    var ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, 15000);
    fetch(url, { signal: ctl.signal }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (d) {
      if (!valido(d)) throw new Error('formato');
      fallo[k] = 0;
      save(k, { ts: Date.now(), d: d });
    }).catch(function () { fallo[k] = Date.now(); }).then(function () {
      clearTimeout(to); pidiendo[k] = false; listo();
    });
  }
  function hace(ts) {
    var m = Math.max(0, Math.round((Date.now() - ts) / 6e4));
    return m < 2 ? 'ahora' : m < 60 ? 'hace ' + m + ' min' : m < 2880 ? 'hace ' + Math.round(m / 60) + ' h' : 'hace ' + Math.round(m / 1440) + ' días';
  }

  // Resume las horas [i, f) del pronóstico
  function resumenClima(h, i, f) {
    function vals(k) { return h[k].slice(i, f).filter(function (v) { return typeof v === 'number'; }); }
    function mx(k) { var v = vals(k); return v.length ? Math.round(Math.max.apply(null, v)) : null; }
    var ll = vals('precipitation');
    return { prob: mx('precipitation_probability'), rafaga: mx('wind_gusts_10m'), temp: mx('temperature_2m'),
      mm: ll.length ? ll.reduce(function (a, b) { return a + b; }, 0) : null };
  }
  function dato(v, u) { return v === null ? '–' : v + u; }
  function horaGt(ms) { return new Date(ms - 6 * HORA).toISOString().slice(0, 13) + ':00'; }   // Guatemala es UTC-6 todo el año

  function renderClima() {
    var g = leerRed(KCL, climaValido), i = g ? g.d.hourly.time.indexOf(horaGt(Date.now())) : -1;
    $('cl-act').textContent = i >= 0 ? hace(g.ts) : '';
    if (i < 0) {
      $('cl-cuerpo').innerHTML = '<p class="empty">' + (pidiendo[KCL] ? 'Cargando…' : 'No se pudo cargar el clima. Revisa tu conexión.') + '</p>';
      return;
    }
    var h = g.d.hourly, out = '';
    for (var n = 0; n < 4 && i + n * 3 < h.time.length; n++) {
      var a = i + n * 3, r = resumenClima(h, a, a + 3);
      out += '<div class="cl-h"><b>' + (n ? esc(String(h.time[a]).slice(11, 16)) : 'Ahora') + '</b><span class="cl-t">' + dato(r.temp, '°') + '</span>' +
        '<span>' + ic('lluvia') + dato(r.prob, '%') + '</span><span>' + ic('viento') + dato(r.rafaga, '') + '</span></div>';
    }
    $('cl-cuerpo').innerHTML = '<div class="cl-fila">' + out + '</div><small class="cl-nota">Máximos cada 3 horas: temperatura, probabilidad de lluvia y ráfagas en km/h</small>';
  }

  // Pronóstico para la fecha y las horas escritas en el formulario
  function climaTurno() {
    var el = $('cl-turno'), g = leerRed(KCL, climaValido), f = $('j-fecha').value, a = $('j-ini').value, b = $('j-fin').value;
    el.hidden = true;
    if (!g || !f) return;
    var h = g.d.hourly, i = h.time.indexOf(f + 'T' + (a ? a.slice(0, 2) : '00') + ':00');
    if (i < 0) return;
    var fin = i + (a ? 8 : 24), tramo = a ? 'primeras 8 horas' : 'todo el día';
    if (a && b) {
      var ma = +a.slice(0, 2) * 60 + +a.slice(3), mb = +b.slice(0, 2) * 60 + +b.slice(3);
      if (mb <= ma) mb += 1440;
      fin = i + Math.ceil(mb / 60) - Math.floor(ma / 60);
      tramo = a + ' a ' + b;
    }
    if (fin > h.time.length) return;
    var r = resumenClima(h, i, fin);
    el.textContent = 'Clima (' + tramo + '): lluvia ' + dato(r.prob, '%') + (r.mm === null ? '' : ', ' + r.mm.toFixed(1) + ' mm') + ' · ráfagas ' + dato(r.rafaga, ' km/h');
    el.hidden = false;
  }

  function cuando(t) {
    var d = new Date(t);
    return isNaN(d.getTime()) ? 'sin hora' : d.getDate() + ' ' + MES3[d.getMonth()] + ', ' + hhmm(d);
  }
  function filaBuque(b, txt) {
    var n = String(b.n || '').trim();
    return n ? '<button type="button" class="bu" data-buque="' + esc(n) + '">' + ic('barco') + '<span><b>' + esc(n) + '</b><small>' + txt + '</small></span>' + ic('plus') + '</button>' : '';
  }
  function renderBuques() {
    var g = leerRed(KBU, buquesValido);
    $('bu-act').textContent = g ? hace(Date.parse(g.d.actualizado)) : '';
    if (!g) {
      $('bu-cuerpo').innerHTML = '<p class="empty">' + (pidiendo[KBU] ? 'Cargando…' : 'Todavía no hay datos de buques') + '</p>';
      return;
    }
    var viejo = Date.now() - Date.parse(g.d.actualizado) > 30 * HORA;
    var pto = g.d.en_puerto.filter(Boolean);
    var cam = g.d.en_camino.filter(function (b) { return b && Date.parse(b.eta) > Date.now() - 6 * HORA; });
    $('bu-cuerpo').innerHTML = (viejo ? '<p class="bu-viejo">Estos datos están atrasados. Confirma con tu coordinador.</p>' : '') +
      '<h4>En puerto</h4>' + (pto.map(function (b) { return filaBuque(b, 'Llegó ' + cuando(b.desde) + (Date.now() - Date.parse(b.desde) > 72 * HORA ? ' · quizá ya salió' : '')); }).join('') || '<small>Ninguno detectado</small>') +
      '<h4>En camino</h4>' + (cam.map(function (b) { return filaBuque(b, 'Estimado ' + cuando(b.eta)); }).join('') || '<small>Ninguno detectado</small>') +
      '<small class="cl-nota">La hora la reporta el buque y puede cambiar. Toca uno para usarlo en tu turno.</small>';
  }
  $('bu-cuerpo').addEventListener('click', function (e) {
    var b = e.target.closest('[data-buque]');
    if (!b) return;
    var n = b.getAttribute('data-buque');
    vibrar('suave');
    if (activo) {
      activo.bq = n; save(KA, activo);
      toast(n + ' asignado al turno en curso');
      return;
    }
    fromTimer = false; resetForm();
    $('j-notas').value = n;
    go('registro');
  });

  function actualizarPuerto() {
    traer(KCL, URL_CLIMA, HORA, climaValido, function () { renderClima(); climaTurno(); });
    traer(KBU, URL_BUQUES, HORA / 2, buquesValido, renderBuques);
    renderClima(); renderBuques();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) actualizarPuerto(); });
  window.addEventListener('online', function () { fallo = {}; actualizarPuerto(); });

  /* ---------- Inicio de la app ---------- */
  buildWheel('w-h', 24);
  buildWheel('w-m', 60);
  resetForm();
  retraso = 1500;
  go('inicio');
  retraso = 0;
  if (pinData) abrirBloqueo('abrir', null);
  window.__calwortimeListo = true;
})();
