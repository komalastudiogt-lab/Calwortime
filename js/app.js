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
      '<div class="item' + (s.paid ? ' ok' : '') + (s.id === ultimoId ? ' nuevo' : '') + (s.id === cambioId ? ' cambio' : '') + '"><div><b>' + s.date + '</b><small>' + (r ? r + ' · ' : '') + s.start + ' - ' + s.end +
      (s.notes ? ' · ' + esc(s.notes) : '') + '</small></div>' +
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
      '<polygon points="0,40 ' + pts.join(' ') + ' 110,40" fill="rgba(255,242,26,.14)"/>' +
      '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#FFF21A" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="3" fill="#FFF21A"/>';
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

  var VACIO = '<div class="vacio"><svg viewBox="0 0 120 120" width="112" height="112" aria-hidden="true">' +
    '<circle cx="60" cy="60" r="46" fill="rgba(166,107,255,.10)" stroke="#A66BFF" stroke-width="2.5"/>' +
    '<circle cx="60" cy="60" r="38" fill="none" stroke="rgba(166,107,255,.4)" stroke-width="1" stroke-dasharray="2 5"/>' +
    '<path d="M60 20v7M60 93v7M20 60h7M93 60h7" stroke="#A66BFF" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M60 60L75 69" stroke="#f2f2f5" stroke-width="4" stroke-linecap="round"/>' +
    '<path class="mano" d="M60 60V34" stroke="#FFF21A" stroke-width="3.5" stroke-linecap="round"/>' +
    '<circle cx="60" cy="60" r="4" fill="#FFF21A"/></svg>' +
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
      return '<div class="rr' + (s.cobro ? ' reg' : '') + '"><span>' + s.date + ' ' + s.start + '-' + s.end +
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
            if (!a) return '#A66BFF';
            var g = c.chart.ctx.createLinearGradient(0, a.bottom, 0, a.top);
            g.addColorStop(0, '#A66BFF'); g.addColorStop(1, '#FFF21A');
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
            backgroundColor: '#212121', borderColor: '#FFF21A', borderWidth: 1, displayColors: false,
            titleColor: '#9b9ba6', bodyColor: '#FFF21A', bodyFont: { weight: 'bold', size: 14 },
            padding: 10, cornerRadius: 10,
            callbacks: { label: function (c) { return money(c.parsed.y); } }
          }
        },
        scales: {
          x: { ticks: { color: '#9b9ba6' }, grid: { display: false } },
          y: { ticks: { color: '#9b9ba6' }, grid: { color: 'rgba(166,107,255,.15)' } }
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
    if (v === 'inicio') { renderHome(); renderTimer(); }
    if (v === 'informes') renderReport();
    if (v === 'perfil') fillProfile();
    if (v === 'registro' && !editId && !$('j-fecha').value) $('j-fecha').value = today();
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
      .set({ margin: 8, filename: name, html2canvas: { scale: 2, backgroundColor: '#171717' },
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
      else if (a === 'cb-abrir') { var it = b.closest('.cb-item'); if (it) it.classList.toggle('abierto'); }
      else if (a === 'cb-borrar') borrarCobro(id);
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
    closeM();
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
  $('c-ok').addEventListener('click', function () { $('j-fecha').value = cal.sel; closeM(); });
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
    $('j-pausa').value = 0; setFest('none'); $('j-notas').value = '';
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
      ['calwortime_perfil', 'calwortime_turnos', 'calwortime_activo', 'calwortime_pin', 'calwortime_bio', 'calwortime_bq', 'calwortime_pista', 'calwortime_vibrar', 'calwortime_cobros', 'calwortime_undo'].forEach(function (k) {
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
  var ultimoCobro = null;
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
    return '<div class="cb-item' + (c.id === ultimoCobro ? ' nuevo' : '') + '">' +
      '<div class="cb-top" data-a="cb-abrir" data-id="' + esc(c.id) + '"><div><b>' + fechaHora(c.ts) +
      (c.tipo === 'completo' ? '<span class="cb-tag">Completo</span>' : '') + '</b><small>' + enTurnos(c.n) + ' · ' + (+c.h).toFixed(2) + ' h</small></div>' +
      '<div class="cb-monto">' + esc(c.mon) + ' ' + (+c.total).toFixed(2) + '</div></div>' +
      '<div class="cb-det">' + det + '<button type="button" class="link" data-a="cb-borrar" data-id="' + esc(c.id) + '">Eliminar este registro</button></div></div>';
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
  }
  function terminarCobro(id, msg) {
    ultimoCobro = id; renderCobros(); refresh(); ultimoCobro = null;
    vibrar('exito'); toast(msg, 3200);
  }
  function guardarCobro() {
    var a = sumar(pagadosSinRegistrar());
    if (!a.n) return;
    ask('Se guardará un cobro de ' + money(a.m) + ' (' + enTurnos(a.n) + ', ' + a.h.toFixed(2) + ' h) con la fecha y la hora de ahora. Los turnos seguirán en la lista. ¿Continuar?', function () {
      var p = pagadosSinRegistrar();
      if (!p.length) return;
      var id = nuevoCobro(p, 'parcial'), t = sumar(p);
      p.forEach(function (s) { s.cobro = id; });
      save(KC, cobros); save(K.s, S);
      terminarCobro(id, 'Cobro guardado: ' + money(t.m));
    }, 'Guardar cobro', true);
  }
  function cobrarCompleto() {
    var quitar = pagadosTodos(), nuevos = pagadosSinRegistrar();
    if (!quitar.length) return;
    var tn = sumar(nuevos), previos = quitar.length - nuevos.length;
    ask((nuevos.length
        ? 'Se guardará un cobro de ' + money(tn.m) + ' (' + enTurnos(tn.n) + ', ' + tn.h.toFixed(2) + ' h) con la fecha y la hora de ahora'
        : 'No hay cobros nuevos por registrar')
      + ' y se quitarán de la lista ' + enTurnos(quitar.length) + (quitar.length === 1 ? ' pagado' : ' pagados')
      + (previos ? ' (' + previos + ' ya estaba' + (previos === 1 ? '' : 'n') + ' en un cobro guardado)' : '')
      + '. Los turnos por cobrar no se tocan. Podrás deshacerlo. ¿Continuar?', function () {
      var q = pagadosTodos(), p = pagadosSinRegistrar();
      if (!q.length) return;
      var copia = JSON.parse(JSON.stringify(S)), id = null, t = sumar(p), ids = {};
      if (p.length) id = nuevoCobro(p, 'completo');
      q.forEach(function (x) { ids[x.id] = true; });
      S = S.filter(function (x) { return !ids[x.id]; });
      save(K.s, S); save(KC, cobros); save(KU, { cobro: id, turnos: copia });
      terminarCobro(id, id ? 'Cobro completo guardado: ' + money(t.m) : 'Turnos pagados quitados de la lista');
    }, 'Cobrar completo', true);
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
  $('btn-cobro').addEventListener('click', guardarCobro);
  $('btn-cobro-todo').addEventListener('click', cobrarCompleto);
  $('btn-deshacer').addEventListener('click', deshacerCompleto);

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
