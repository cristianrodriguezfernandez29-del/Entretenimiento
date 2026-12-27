// LUNARIA · Controlador principal del juego
import * as THREE from '../vendor/three.module.js';
import {
  RADIO_LUNA, COLORES, MEJORAS, SECTORES, EVENTOS_INFO, LOGROS, BASE_DIR, JEFE_DIR,
  costoMejora, statsDesdeMejoras, cargarGuardado, guardarPartida,
} from './config.js';
import { Mundo, baseTangente, dirDesdeBase } from './world.js';
import {
  GRID_W, GRID_H, GRID_N, generarMascara, aplicarTrazo, porcentajeLimpio,
  codificarMascara, decodificarMascara, dibujarMinimapa, normalizar3, clamp, lerp,
  hashString, mulberry32, uvDesdeDir,
} from './textures.js';
import { AudioJuego } from './audio.js';
import * as Red from './net.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

// ---------------------------------------------------------------------------
// Estado global
// ---------------------------------------------------------------------------
const canvas = $('#scene');
const mundo = new Mundo(canvas);
const audio = new AudioJuego(true);
let save = cargarGuardado();

const J = {
  modo: 'inicio',            // 'inicio' | 'jugando'
  fase: 'inicio',            // 'inicio' | 'jugando' | 'resumen'
  sectorIdx: 0,
  sector: SECTORES[0],
  semilla: 0,
  mascara: null,
  pureza: 0,
  objetivo: 55,
  libre: false,
  libre100Hecho: false,
  completado: false,
  sesionCerrada: false,
  tiempoJuego: 0,
  inicioMs: 0,
  jefe: { saludMax: 1, salud: 1, activo: false, muerto: false, siguienteAtaque: 0 },
  manchas: [],
  eventoReloj: 0,
  eventoIntervalo: 0,
  jugadores: [],
  // Red
  transporte: null,
  esHost: true,
  enSala: false,
  codigoSala: '',
  respaldoLocal: false,
  miId: 0,
  ocupadoRed: false,
  redEstadoMsj: '',
  redEstadoTipo: '',
  // Entrada
  teclas: new Set(),
  raton: { x: 0.5, y: 0.5, nx: 0, ny: 0, limpiando: false, rotando: false, movX: 0, movY: 0 },
  touch: { activo: false, x: 0, y: 0, limpiando: false },
  cam: { fwd: new THREE.Vector3(0, 0, 1), pitch: 0.94, dist: 8.6, pos: new THREE.Vector3(), obj: new THREE.Vector3(), snap: true },
  esTactil: false,
  // Temporizadores
  redEnvioReloj: 0,
  redEstadoReloj: 0,
  redMascaraReloj: 0,
  hudReloj: 0,
  minimapaReloj: 0,
  logrosReloj: 0,
  bannerTimer: null,
  syncPurezaReloj: 0,
  polvoMuestra: 0,
  polvoMuestraReloj: 0,
  tasaPolvo: 0,
  histPolvo: [],
  firmaSala: '',
  infoTab: 'campana',
};

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function fmtNum(n) {
  return Math.floor(Number(n) || 0).toLocaleString('es-ES');
}
function fmtTiempo(seg) {
  const s = Math.max(0, Math.floor(seg));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function multPrestigio(prestigio = save.prestigio) {
  return 1 + 0.25 * (Number(prestigio) || 0);
}
function totalMejoras() {
  return Object.values(save.mejoras).reduce((a, b) => a + b, 0);
}
function jugadorLocal() {
  return J.jugadores.find((p) => p.id === J.miId) || null;
}
function enEquipo() {
  return Boolean(J.enSala && J.transporte && J.jugadores.length > 1);
}
function hayModalAbierto() {
  return Boolean(document.querySelector('.modal:not(.oculto)'));
}
function simulacionActiva() {
  if (J.modo !== 'jugando' || J.fase !== 'jugando') return false;
  if (J.enSala) return true;
  return !hayModalAbierto();
}
function guardar() {
  guardarPartida(save);
}
function colorJugador(idx) {
  return COLORES[clamp(Number(idx) || 0, 0, COLORES.length - 1)];
}
function dirAleatorio(rng = Math.random) {
  const z = rng() * 2 - 1;
  const phi = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return [r * Math.cos(phi), z, r * Math.sin(phi)];
}
function dirCerca(base, angulo, rng = Math.random) {
  const up = new THREE.Vector3(...normalizar3(base));
  const { este, norte } = baseTangente(up);
  const a = rng() * Math.PI * 2;
  const r = angulo * (0.35 + rng() * 0.65);
  const v = new THREE.Vector3().copy(up).multiplyScalar(Math.cos(r))
    .addScaledVector(este, Math.sin(r) * Math.cos(a))
    .addScaledVector(norte, Math.sin(r) * Math.sin(a));
  return v.normalize().toArray();
}
function posSuperficie(dir, altura = 0) {
  const n = normalizar3(dir);
  return new THREE.Vector3(n[0] * (RADIO_LUNA + altura), n[1] * (RADIO_LUNA + altura), n[2] * (RADIO_LUNA + altura));
}
function tangenteHacia(upArr, objetivoArr) {
  const up = new THREE.Vector3(...normalizar3(upArr));
  const obj = new THREE.Vector3(...normalizar3(objetivoArr));
  const t = obj.addScaledVector(up, -obj.dot(up));
  if (t.lengthSq() < 1e-6) {
    const { norte } = baseTangente(up);
    return norte.clone();
  }
  return t.normalize();
}
function proyectarTangente(v, up) {
  v.addScaledVector(up, -v.dot(up));
  if (v.lengthSq() < 1e-8) {
    const { norte } = baseTangente(up);
    v.copy(norte);
  }
  return v.normalize();
}
const COLORES_PARTICULA = ['#d7ff5f', '#6ef3c5', '#ffc857', '#8fe6ff', '#ffffff', '#c49bff'];
function hexNum(css) {
  return parseInt(css.replace('#', ''), 16);
}

// ---------------------------------------------------------------------------
// Sonido e interacción inicial
// ---------------------------------------------------------------------------
let audioIniciado = false;
function iniciarAudio() {
  if (audioIniciado) { audio.setActivado(save.sonido); return; }
  audioIniciado = true;
  audio.init();
  audio.setActivado(save.sonido);
}
function actualizarIconosSonido() {
  const href = save.sonido ? '#i-sound-on' : '#i-sound-off';
  const inicioUse = $('#btn-sonido-inicio use');
  if (inicioUse) inicioUse.setAttribute('href', href);
  const menuUse = $('#menu-sound-icon');
  if (menuUse) menuUse.setAttribute('href', href);
  const lbl = $('#menu-sound-label');
  if (lbl) lbl.textContent = save.sonido ? 'Activado' : 'Silenciado';
  const dot = $('#menu-sound-dot');
  if (dot) dot.classList.toggle('on', save.sonido);
  audio.setActivado(save.sonido);
}
function alternarSonido() {
  save.sonido = !save.sonido;
  iniciarAudio();
  actualizarIconosSonido();
  if (save.sonido) audio.click();
  guardar();
}

// ---------------------------------------------------------------------------
// Avatares DOM seguros
// ---------------------------------------------------------------------------
function crearIcono(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${id}`);
  svg.appendChild(use);
  return svg;
}

// ---------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------
function renderSwatches() {
  const cont = $('#color-swatches');
  cont.textContent = '';
  COLORES.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.setProperty('--sw', c.css);
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', `Traje ${c.nombre}`);
    b.setAttribute('aria-checked', i === save.color ? 'true' : 'false');
    b.title = c.nombre;
    b.addEventListener('click', () => {
      save.color = i;
      renderSwatches();
      guardar();
      audio.init(); audio.click();
    });
    cont.appendChild(b);
  });
}

function renderSelectorSectores() {
  const sel = $('#select-sector');
  sel.textContent = '';
  const max = Math.max(0, Math.min(5, save.sectorMax));
  SECTORES.forEach((s, i) => {
    const o = document.createElement('option');
    const bloq = i > max;
    const comp = save.completados[i];
    o.value = String(i);
    o.disabled = bloq;
    o.textContent = `Sector ${s.id} · ${s.nombre}${comp ? ' ✓' : ''}${bloq ? ' · Bloqueado' : ''}`;
    sel.appendChild(o);
  });
  if (Number(sel.value) > max || !sel.value) sel.value = String(max);
  return Number(sel.value) || 0;
}

function renderPreview(idx) {
  const s = SECTORES[idx] || SECTORES[0];
  const prev = $('#mision-preview');
  const ev = EVENTOS_INFO[s.evento] || EVENTOS_INFO.ninguno;
  prev.style.setProperty('--mp-ink', s.acento);
  prev.style.setProperty('--mp-glow', `${s.acento}38`);
  const completados = save.completados;
  const pasos = SECTORES.map((sec, i) => {
    const cls = completados[i] ? 'done' : (i === idx ? 'now' : '');
    return `<span class="mp-step ${cls}"></span>`;
  }).join('');
  const numComp = completados.filter(Boolean).length;
  prev.innerHTML = `
    <div class="mp-top">
      <span class="mp-kicker">${crearIconoSvg(ev.icono)} ${ev.label}</span>
      <span class="mp-num">SECTOR ${s.id} / 6</span>
    </div>
    <h3 class="mp-name">${s.nombre}</h3>
    <p class="mp-desc">${s.desc}</p>
    <div class="mp-grid">
      <div class="mp-cell"><span>${crearIconoSvg('destello')}Dificultad</span><b>${s.dificultad} · ${'★'.repeat(s.estrellas)}</b></div>
      <div class="mp-cell"><span>${crearIconoSvg('polvo')}Suciedad</span><b>${String(s.suciedad).replace('.', ',')} %</b></div>
      <div class="mp-cell"><span>${crearIconoSvg('target')}Meta</span><b>${s.objetivo} % limpio</b></div>
      <div class="mp-cell"><span>${crearIconoSvg('polvo')}Recompensa</span><b>+${fmtNum(s.recompensa)} polvo</b></div>
    </div>
    <p class="mp-event"><b>${ev.label}:</b> ${s.eventoDesc}</p>
    <div class="mp-steps">${pasos}<span class="mp-steps-label">${numComp}/6</span></div>`;
}
function crearIconoSvg(id) {
  return `<svg class="icon"><use href="#i-${id}"/></svg>`;
}

function actualizarBadgeLogros() {
  const el = $('#nav-logros');
  if (el) el.textContent = `${save.logros.length}/${LOGROS.length}`;
}
function actualizarBotonMejorasHud() {
  let disp = 0;
  for (const m of MEJORAS) {
    const n = save.mejoras[m.id] || 0;
    if (n < 10 && save.polvo >= costoMejora(m.id, n)) disp++;
  }
  const badge = $('#up-badge');
  const sub = $('#btn-upgrades-sub');
  if (badge) { badge.textContent = String(disp); badge.classList.toggle('oculto', disp === 0); }
  if (sub) sub.textContent = disp > 0 ? `${disp} disponible${disp === 1 ? '' : 's'}` : `${totalMejoras()}/60 niveles`;
}

function refreshLanding() {
  const nombreEl = $('#input-nombre');
  if (nombreEl && document.activeElement !== nombreEl) nombreEl.value = save.nombre;
  $('#landing-polvo').textContent = fmtNum(save.polvo);
  $('#landing-mejoras').textContent = `${totalMejoras()}/60`;
  actualizarBadgeLogros();
  actualizarIconosSonido();
  renderSwatches();
  const idx = renderSelectorSectores();
  renderPreview(idx);
  mundo.setSectorVisual(SECTORES[idx] || SECTORES[0]);
  const sector = SECTORES[idx];
  $('#solo-sector-label').textContent = `Sector ${sector.id} · ${sector.corto}`;
  const todos = save.completados.every(Boolean);
  const pres = $('#landing-prestigio');
  if (save.prestigio > 0) {
    pres.textContent = `Prestigio ${save.prestigio} · Polvo ×${multPrestigio().toFixed(2)}`;
  } else if (todos) {
    pres.textContent = 'Campaña completada · listo para renacer';
  } else {
    pres.textContent = `Sectores ${save.completados.filter(Boolean).length}/6`;
  }
  $('#btn-renacer').classList.toggle('oculto', !todos || J.enSala);
  actualizarBotonMejorasHud();
}

function estadoRed(texto, tipo = 'info') {
  J.redEstadoMsj = texto;
  J.redEstadoTipo = tipo;
  const el = $('#landing-status');
  el.textContent = '';
  el.className = `landing-status ${tipo && !J.enSala && J.modo === 'inicio' ? tipo : ''}`;
  const icon = document.createElement('svg');
  icon.setAttribute('class', 'icon');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', J.ocupadoRed ? '#i-reloj' : '#i-users');
  icon.appendChild(use);
  const span = document.createElement('span');
  span.textContent = texto;
  el.appendChild(icon);
  el.appendChild(span);
}
function limpiarEstadoRed() {
  J.redEstadoMsj = '';
  const el = $('#landing-status');
  el.textContent = '';
  el.className = 'landing-status';
}

// ---------------------------------------------------------------------------
// Modal de información (camino lunar, logros, ayuda)
// ---------------------------------------------------------------------------
function abrirInfo(tab = 'campana') {
  J.infoTab = tab;
  const modal = $('#modal-info');
  modal.classList.remove('oculto');
  $$('.info-tab').forEach((b) => b.classList.toggle('activo', b.dataset.infoTab === tab));
  renderInfo();
  audio.init(); audio.abrir();
}
function cerrarModal(id) {
  const modal = document.getElementById(`modal-${id}`);
  if (!modal) return;
  modal.classList.add('oculto');
  audio.cerrar();
  if (J.modo === 'jugando') actualizarIconosSonido();
}
function renderInfo() {
  const body = $('#info-body');
  const tab = J.infoTab;
  $('#info-title').textContent = tab === 'campana' ? 'Camino lunar' : tab === 'logros' ? 'Logros' : 'Cómo jugar';
  if (tab === 'campana') {
    const total = save.completados.filter(Boolean).length;
    body.innerHTML = `
      <div class="info-lead">Has purificado <b>${total} de 6</b> sectores. El polvo estelar se conserva entre partidas y cada sector completado desbloquea el siguiente. ${save.prestigio ? `Prestigio actual: <b>${save.prestigio}</b> (polvo ×${multPrestigio().toFixed(2)}).` : 'Al completar los seis sectores podrás renacer para ganar un bonus permanente de polvo.'}</div>
      <div class="sector-list">
        ${SECTORES.map((s, i) => {
          const comp = save.completados[i];
          const bloq = i > save.sectorMax;
          const est = comp ? 'completado' : bloq ? 'bloqueado' : 'disponible';
          const estTxt = comp ? 'Completado' : bloq ? 'Bloqueado' : 'Disponible';
          return `<div class="sector-item ${est}">
            <div class="sector-num">${comp ? crearIconoSvg('check') : bloq ? crearIconoSvg('lock') : s.id}</div>
            <div class="sector-body">
              <div class="sector-head"><h3>${s.nombre}</h3><span class="sector-state">${estTxt}</span></div>
              <p>${s.desc}</p>
              <div class="sector-meta"><span>${crearIconoSvg('target')} Meta ${s.objetivo} %</span><span>${crearIconoSvg(EVENTOS_INFO[s.evento].icono)} ${s.eventoLabel}</span><span>${crearIconoSvg('polvo')} +${fmtNum(s.recompensa)}</span></div>
            </div>
          </div>`;
        }).join('')}
      </div>`;
  } else if (tab === 'logros') {
    const items = LOGROS.map((l) => {
      const valor = Number(l.valor(save)) || 0;
      const meta = l.meta(save);
      const ok = save.logros.includes(l.id);
      const pct = clamp((valor / meta) * 100, 0, 100);
      return `<div class="logro-item ${ok ? 'ok' : ''}">
        <div class="logro-ico">${crearIconoSvg(l.icono)}</div>
        <div class="logro-body">
          <div class="logro-head"><b>${l.nombre}</b><span>${ok ? 'Desbloqueado' : `${fmtNum(Math.min(valor, meta))}/${fmtNum(meta)}`}</span></div>
          <p>${l.desc}</p>
          <div class="logro-bar"><span style="width:${pct.toFixed(1)}%"></span></div>
        </div>
      </div>`;
    }).join('');
    body.innerHTML = `<div class="info-lead">Llevas <b>${save.logros.length} de ${LOGROS.length}</b> logros. Se comprueban automáticamente mientras juegas.</div><div class="logro-list">${items}</div>`;
  } else {
    body.innerHTML = `
      <div class="ayuda-grid">
        <section class="ayuda-card">
          <h3>Objetivo</h3>
          <p>El polvo estelar ha cubierto la Luna. Muévete por la superficie y aspira la suciedad hasta alcanzar el porcentaje de pureza de cada sector. Los sectores avanzan del 1 al 6 y el último termina con un jefe.</p>
          <h3>Controles de escritorio</h3>
          <ul class="teclas-list">
            <li><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> o flechas</span><b>Moverse por la Luna</b></li>
            <li><span><kbd>Clic izq.</kbd></span><b>Mantén pulsado para aspirar hacia el puntero</b></li>
            <li><span><kbd>Clic der.</kbd> + arrastrar</span><b>Girar la cámara</b></li>
            <li><span><kbd>Rueda</kbd></span><b>Acercar o alejar la cámara</b></li>
            <li><span><kbd>Espacio</kbd></span><b>Auto-aspirar hacia delante</b></li>
            <li><span><kbd>U</kbd></span><b>Abrir el laboratorio de mejoras</b></li>
            <li><span><kbd>M</kbd></span><b>Cuaderno de misión</b></li>
            <li><span><kbd>Esc</kbd></span><b>Menú de pausa</b></li>
          </ul>
          <h3>Controles táctiles</h3>
          <p>Usa la palanca de la izquierda para moverte, mantén pulsado <b>Limpiar</b> para aspirar hacia delante y arrastra sobre la superficie para girar la cámara.</p>
        </section>
        <section class="ayuda-card">
          <h3>Mejoras y progresión</h3>
          <p>Al aspirar ganas <b>polvo estelar</b>. Inviértelo en seis mejoras (10 niveles cada una): potencia, radio, velocidad, alcance, polvo extra y golpes críticos. El combo aumenta mientras no sueltes la boquilla y multiplica el polvo que ganas.</p>
          <h3>Sucesos de cada sector</h3>
          <ul class="eventos-list">
            ${SECTORES.map((s) => `<li><b>${s.nombre}:</b> ${s.eventoDesc}</li>`).join('')}
          </ul>
          <h3>Cooperativo (1–4 astronautas)</h3>
          <p>Pulsa <b>Crear sala</b> para obtener un código de 5 caracteres. Tus amigos entran con <b>Unirse</b> y ese código: la partida es cooperativa en tiempo real, comparte la misma Luna y el anfitrión marca el ritmo de los sectores. Si la conexión P2P no está disponible, la sala funciona en modo local entre pestañas del mismo navegador. Cada astronauta conserva su propio polvo, mejoras y logros.</p>
          <h3>Renacer</h3>
          <p>Al completar los seis sectores puedes renacer: reinicias la campaña y las mejoras a cambio de un <b>+25 % permanente de polvo</b> por cada prestigio. Tus logros se conservan.</p>
        </section>
      </div>`;
  }
  body.scrollTop = 0;
}

// ---------------------------------------------------------------------------
// Mejoras
// ---------------------------------------------------------------------------
function renderMejoras() {
  const grid = $('#upgrades-grid');
  const dust = $('#drawer-dust');
  if (dust) dust.textContent = fmtNum(save.polvo);
  if (!grid) return;
  grid.innerHTML = MEJORAS.map((m) => {
    const n = Math.max(0, Number(save.mejoras[m.id]) || 0);
    const max = n >= 10;
    const costo = costoMejora(m.id, n);
    const puede = !max && save.polvo >= costo;
    const pips = Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('');
    const actual = m.fmt(n);
    const siguiente = max ? 'Nivel máximo' : m.fmt(n + 1);
    return `<article class="up-card${max ? ' max' : ''}${puede ? ' puede' : ''}" style="--c:${m.color}">
      <div class="up-head">
        <span class="up-ico">${crearIconoSvg(m.icono)}</span>
        <div class="up-title"><span class="up-tag">${m.tag}</span><h3>${m.nombre}</h3></div>
        <span class="up-lvl">Nv. ${n}<small>/10</small></span>
      </div>
      <p class="up-desc">${m.desc}</p>
      <div class="up-pips">${pips}</div>
      <div class="up-effect"><span>${actual}</span><svg class="icon"><use href="#i-arrow-right"/></svg><b>${siguiente}</b></div>
      <button class="up-buy" type="button" data-buy="${m.id}" ${puede ? '' : 'disabled'}>
        ${max ? crearIconoSvg('check') + '<span>Nivel máximo</span>' : `${crearIconoSvg('polvo')}<span>${fmtNum(costo)}</span>${puede ? '<small>Mejorar</small>' : `<small>Faltan ${fmtNum(Math.max(0, costo - save.polvo))}</small>`}`}
      </button>
    </article>`;
  }).join('');
  const hint = $('#drawer-hint');
  if (hint) hint.textContent = `Polvo ganado limpiando: ×${multPrestigio().toFixed(2)} por prestigio · ${totalMejoras()}/60 niveles`;
}

function comprarMejora(id) {
  const m = MEJORAS.find((x) => x.id === id);
  if (!m) return;
  const n = Number(save.mejoras[id]) || 0;
  if (n >= 10) return;
  const costo = costoMejora(id, n);
  if (save.polvo < costo) { audio.error(); return; }
  save.polvo -= costo;
  save.mejoras[id] = n + 1;
  save.stats.compras = (save.stats.compras || 0) + 1;
  iniciarAudio();
  audio.mejora();
  actualizarStatsJugadorLocal();
  renderMejoras();
  actualizarBotonMejorasHud();
  guardar();
  comprobarLogros();
  toast(`${m.nombre} · nivel ${n + 1}`, 'ok', 'sliders');
}

function alternarModalMejoras(forzar = null) {
  if (J.modo !== 'jugando' || J.fase !== 'jugando') return;
  const modal = $('#modal-mejoras');
  const abrir = forzar === null ? modal.classList.contains('oculto') : forzar;
  if (abrir) {
    cerrarOtrosModales('mejoras');
    renderMejoras();
    modal.classList.remove('oculto');
    audio.init(); audio.abrir();
  } else {
    modal.classList.add('oculto');
    audio.cerrar();
  }
}
function cerrarOtrosModales(excepto = '') {
  for (const id of ['mejoras', 'info', 'menu']) {
    if (id === excepto) continue;
    const m = document.getElementById(`modal-${id}`);
    if (m) m.classList.add('oculto');
  }
}

// ---------------------------------------------------------------------------
// Toasts, banner, textos flotantes y logros
// ---------------------------------------------------------------------------
function toast(texto, tipo = 'info', icono = null, dur = 3400) {
  const cont = $('#toasts');
  if (!cont) return;
  while (cont.children.length >= 4) cont.removeChild(cont.firstChild);
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  if (icono) el.appendChild(crearIcono(icono));
  const span = document.createElement('span');
  span.textContent = texto;
  el.appendChild(span);
  cont.appendChild(el);
  setTimeout(() => {
    el.classList.add('saliendo');
    setTimeout(() => el.remove(), 260);
  }, dur);
}

function mostrarBanner(titulo, sub = '', icono = 'luna', dur = 3400) {
  const el = $('#hud-banner');
  if (!el) return;
  $('#banner-icon-use').setAttribute('href', `#i-${icono}`);
  $('#banner-title').textContent = titulo;
  $('#banner-sub').textContent = sub;
  el.classList.remove('visible');
  // reiniciar animación
  void el.offsetWidth;
  el.classList.add('visible');
  if (J.bannerTimer) clearTimeout(J.bannerTimer);
  J.bannerTimer = setTimeout(() => el.classList.remove('visible'), dur);
}

const _vProy = new THREE.Vector3();
function flotante(texto, dir, clase = 'oro') {
  const layer = $('#float-layer');
  if (!layer || !dir) return;
  _vProy.set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(RADIO_LUNA + 0.7).project(mundo.camara);
  if (_vProy.z > 1.2 || _vProy.z < -1) return;
  const x = (_vProy.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-_vProy.y * 0.5 + 0.5) * window.innerHeight;
  if (x < -40 || x > window.innerWidth + 40 || y < -40 || y > window.innerHeight + 40) return;
  const el = document.createElement('div');
  el.className = `float-txt ${clase}`;
  el.textContent = texto;
  el.style.left = `${x.toFixed(1)}px`;
  el.style.top = `${y.toFixed(1)}px`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

function comprobarLogros() {
  let nuevos = 0;
  for (const l of LOGROS) {
    if (save.logros.includes(l.id)) continue;
    const valor = Number(l.valor(save)) || 0;
    const meta = l.meta(save);
    if (valor >= meta) {
      save.logros.push(l.id);
      nuevos++;
      toast(`Logro desbloqueado: ${l.nombre}`, 'logro', 'trophy', 4600);
    }
  }
  if (nuevos > 0) {
    audio.logro();
    actualizarBadgeLogros();
    if (!$('#modal-info').classList.contains('oculto') && J.infoTab === 'logros') renderInfo();
    guardar();
  }
  return nuevos;
}

function renacer() {
  if (!save.completados.every(Boolean)) return;
  const ok = window.confirm(`¿Renacer? Perderás ${fmtNum(save.polvo)} de polvo, tus mejoras y el progreso de la campaña. Conservarás tus logros y ganarás un +25 % permanente de polvo (llegarás al Prestigio ${save.prestigio + 1}).`);
  if (!ok) return;
  save.prestigio = (save.prestigio || 0) + 1;
  save.polvo = 0;
  save.mejoras = { boquilla: 0, cepillo: 0, botas: 0, tanque: 0, iman: 0, nucleo: 0 };
  save.completados = [false, false, false, false, false, false];
  save.sectorMax = 0;
  save.stats.sectores = 0;
  iniciarAudio();
  audio.mejora();
  guardar();
  refreshLanding();
  comprobarLogros();
  toast(`Has renacido · Prestigio ${save.prestigio} · Polvo ×${multPrestigio().toFixed(2)} para siempre`, 'logro', 'infinito', 5000);
  estadoRed('Campaña reiniciada con bonus de prestigio.', 'ok');
}

// ---------------------------------------------------------------------------
// Menú de pausa
// ---------------------------------------------------------------------------
function abrirMenu() {
  if (J.modo !== 'jugando') return;
  cerrarOtrosModales('menu');
  const modal = $('#modal-menu');
  const info = $('#menu-room-info');
  const n = J.jugadores.length;
  if (J.enSala) {
    info.innerHTML = `<span class="menu-flag ${J.esHost ? 'host' : 'client'}">${J.esHost ? 'ANFITRIÓN' : 'TRIPULANTE'}</span><b>Sala ${J.codigoSala}</b><span>${n}/4 astronautas · ${J.sector.nombre}</span>`;
  } else {
    info.innerHTML = `<span class="menu-flag">SOLITARIO</span><b>${J.sector.nombre}</b><span>Sector ${J.sector.id} de 6 · ${Math.floor(J.pureza)} % limpio</span>`;
  }
  const hayEquipo = J.enSala;
  $('#menu-restart-sub').textContent = J.esHost || !hayEquipo ? 'Genera una Luna nueva' : 'Pide al anfitrión una Luna nueva';
  if (J.esHost || !hayEquipo) {
    $('#menu-exit-label').textContent = hayEquipo ? 'Cerrar sala y volver' : 'Volver al inicio';
    $('#menu-exit-sub').textContent = hayEquipo ? 'La tripulación volverá al inicio' : 'Tu progreso se guarda automáticamente';
  } else {
    $('#menu-exit-label').textContent = 'Salir de la sala';
    $('#menu-exit-sub').textContent = 'Podrás unirte de nuevo con el código';
  }
  $('#menu-note').textContent = hayEquipo
    ? (J.esHost ? 'La partida sigue en curso para la tripulación mientras este menú está abierto.' : 'La partida continúa en la sala mientras este menú está abierto.')
    : 'La partida está en pausa mientras este menú está abierto.';
  actualizarIconosSonido();
  modal.classList.remove('oculto');
  audio.init(); audio.abrir();
}

function cerrarMenu() {
  const modal = $('#modal-menu');
  if (!modal || modal.classList.contains('oculto')) return;
  modal.classList.add('oculto');
  audio.cerrar();
}

// ---------------------------------------------------------------------------
// Salas multijugador (PeerJS / BroadcastChannel)
// ---------------------------------------------------------------------------
function resumenSala() {
  return J.jugadores.map((p) => ({ id: p.id, nombre: p.nombre, colorIdx: p.colorIdx }));
}

function crearJugador({ id, nombre, colorIdx, stats = null, prestigio = 0, esLocal = false }) {
  const ci = clamp(Number(colorIdx) || 0, 0, COLORES.length - 1);
  const col = colorJugador(ci);
  return {
    id,
    nombre: String(nombre || 'Astronauta').slice(0, 16),
    colorIdx: ci,
    colorHex: col.hex,
    colorCss: col.css,
    esLocal,
    stats: stats || statsDesdeMejoras(null),
    prestigio: Number(prestigio) || 0,
    dir: [0, 0, 1],
    objetivo: null,
    objetivoFacing: null,
    facing: [0, 1, 0],
    aim: null,
    remotoAim: null,
    remotoLimpiando: false,
    limpiando: false,
    valida: false,
    velocidadAnim: 0,
    combo: 1,
    comboTiempo: 0,
    comboMaxSesion: 1,
    limpiado: 0,
    polvoSesion: 0,
    blobsSesion: 0,
    critTimer: 0,
    critActivo: 0,
    ultimoMsj: 0,
    rig: null,
  };
}

function jugadorAnfitrion() {
  return crearJugador({
    id: 0,
    nombre: save.nombre,
    colorIdx: save.color,
    stats: statsDesdeMejoras(save.mejoras),
    prestigio: save.prestigio,
    esLocal: true,
  });
}

function actualizarBotonesSala() {
  const btnCrear = $('#btn-crear');
  const btnUnir = $('#btn-unir');
  const inputCodigo = $('#input-codigo');
  const btnSolo = $('#btn-solo');
  if (!btnCrear) return;
  if (J.enSala && J.esHost) {
    btnCrear.innerHTML = `${crearIconoSvg('close')}<span>Cerrar sala</span>`;
    btnCrear.classList.remove('btn-cyan'); btnCrear.classList.add('btn-ghost');
  } else {
    btnCrear.innerHTML = `${crearIconoSvg('users')}<span>Crear sala</span>`;
    btnCrear.classList.add('btn-cyan'); btnCrear.classList.remove('btn-ghost');
  }
  btnCrear.disabled = J.ocupadoRed || (J.enSala && !J.esHost);
  if (J.enSala && !J.esHost) {
    btnUnir.innerHTML = 'Salir';
    btnUnir.disabled = J.ocupadoRed && !J.transporte;
    inputCodigo.disabled = true;
  } else {
    btnUnir.innerHTML = 'Unirse';
    btnUnir.disabled = J.ocupadoRed || J.enSala;
    inputCodigo.disabled = Boolean(J.enSala);
  }
  const sel = $('#select-sector');
  if (sel) sel.disabled = Boolean(J.enSala && !J.esHost);
  const soloNota = $('#solo-sector-label');
  if (soloNota) {
    if (J.enSala && J.esHost) {
      soloNota.textContent = `Iniciar sala ${J.codigoSala} · ${J.jugadores.length}/4`;
      btnSolo.querySelector('span').textContent = 'Iniciar partida';
    } else if (J.enSala && !J.esHost) {
      soloNota.textContent = `Sala ${J.codigoSala} · esperando…`;
      btnSolo.querySelector('span').textContent = 'Esperando anfitrión';
      btnSolo.disabled = true;
    } else {
      const idx = Number($('#select-sector').value) || 0;
      const s = SECTORES[idx] || SECTORES[0];
      soloNota.textContent = `Sector ${s.id} · ${s.corto}`;
      btnSolo.querySelector('span').textContent = 'Jugar solo';
      btnSolo.disabled = false;
    }
  }
  $('#btn-renacer').classList.toggle('oculto', !save.completados.every(Boolean) || J.enSala);
}

function actualizarEstadoSalaLanding() {
  if (!J.enSala) return;
  const n = J.jugadores.length;
  const modo = J.respaldoLocal ? 'local' : 'P2P';
  if (J.esHost) {
    estadoRed(`Sala ${J.codigoSala} (${modo}) · ${n}/4 astronautas. Comparte el código y pulsa «Iniciar partida».`, 'ok');
  } else {
    estadoRed(`Sala ${J.codigoSala} · ${n}/4 astronautas. Conectado; esperando a que el anfitrión inicie la partida…`, 'info');
  }
  actualizarBotonesSala();
}

let salaHostHandlers = null;
let salaClienteHandlers = null;

function handlersHost() {
  if (salaHostHandlers) return salaHostHandlers;
  salaHostHandlers = {
    onJoin(slot, info) {
      if (J.jugadores.some((p) => p.id === slot)) return;
      let nombre = String(info?.nombre || 'Astronauta').slice(0, 16).trim() || 'Astronauta';
      const col = clamp(Number(info?.color) || 0, 0, COLORES.length - 1);
      const p = crearJugador({ id: slot, nombre, colorIdx: col, esLocal: false });
      J.jugadores.push(p);
      if (J.transporte) {
        J.transporte.sendTo(slot, {
          t: 'bienvenida', tuSlot: slot, codigo: J.codigoSala, jugadores: resumenSala(),
          enJuego: J.modo === 'jugando' && J.fase !== 'inicio',
        });
        J.transporte.broadcast({ t: 'sala', jugadores: resumenSala() });
      }
      if (J.modo === 'jugando') {
        asegurarRig(p);
        enviarInicioA(slot);
      } else {
        actualizarEstadoSalaLanding();
      }
      actualizarSalaHud();
      audio.init(); audio.entra();
      toast(`${nombre} se unió a la sala`, 'info', 'users');
      comprobarLogros();
    },
    onLeave(slot) {
      const idx = J.jugadores.findIndex((p) => p.id === slot);
      if (idx < 0) return;
      const p = J.jugadores[idx];
      J.jugadores.splice(idx, 1);
      quitarRig(p);
      if (J.modo === 'inicio') {
        if (J.transporte) J.transporte.broadcast({ t: 'sala', jugadores: resumenSala() });
        actualizarEstadoSalaLanding();
        toast(`${p.nombre} salió de la sala`, 'info', 'users');
      } else if (J.transporte) {
        J.transporte.broadcast({ t: 'sala', jugadores: resumenSala() });
        toast(`${p.nombre} salió de la partida`, 'info', 'users');
      }
      actualizarSalaHud();
    },
    onMessage(slot, msg) {
      manejarMensajeHost(slot, msg);
    },
  };
  return salaHostHandlers;
}

function handlersCliente() {
  if (salaClienteHandlers) return salaClienteHandlers;
  salaClienteHandlers = {
    onMessage(msg) {
      manejarMensajeCliente(msg);
    },
    onClose(motivo) {
      const estabaJugando = J.modo === 'jugando';
      if (estabaJugando) cerrarSesionLocal();
      limpiarConexion(false);
      if (estabaJugando) {
        salirAlInicio(motivo === 'anfitrion' ? 'El anfitrión cerró la sala.' : 'Se perdió la conexión con la sala.');
      } else {
        estadoRed(motivo === 'anfitrion' ? 'El anfitrión cerró la sala.' : 'Se perdió la conexión con la sala.', 'error');
        actualizarBotonesSala();
      }
    },
  };
  return salaClienteHandlers;
}

async function crearSalaJuego() {
  if (J.ocupadoRed) return;
  if (J.enSala && J.esHost) {
    cerrarSalaYLimpiar();
    limpiarEstadoRed();
    estadoRed('Sala cerrada.', 'info');
    return;
  }
  if (J.enSala) return;
  iniciarAudio();
  J.ocupadoRed = true;
  actualizarBotonesSala();
  estadoRed('Creando sala y conectando con la red P2P…', 'info');
  let codigo = Red.generarCodigo();
  let res = null;
  let ultimoError = null;
  for (let intento = 0; intento < 3 && !res; intento++) {
    try {
      res = await Red.crearSala(codigo, handlersHost());
    } catch (e) {
      ultimoError = e;
      if (e?.codigo === 'OCUPADO') codigo = Red.generarCodigo();
      else break;
    }
  }
  J.ocupadoRed = false;
  if (!res) {
    estadoRed(ultimoError?.message || 'No se pudo crear la sala. Inténtalo de nuevo.', 'error');
    actualizarBotonesSala();
    return;
  }
  J.transporte = res.transporte;
  J.esHost = true;
  J.enSala = true;
  J.codigoSala = codigo;
  J.respaldoLocal = Boolean(res.respaldo);
  J.miId = 0;
  const host = jugadorAnfitrion();
  host.nombre = save.nombre; host.colorIdx = save.color;
  J.jugadores = [host];
  $('#input-codigo').value = '';
  estadoRed(`Sala ${codigo} creada (${J.respaldoLocal ? 'modo local' : 'P2P'}). Comparte el código y pulsa «Iniciar partida».`, 'ok');
  actualizarBotonesSala();
  renderPreview(Number($('#select-sector').value) || 0);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(codigo).then(() => toast(`Código ${codigo} copiado al portapapeles`, 'ok', 'copy')).catch(() => {});
  }
  audio.init(); audio.abrir();
}

async function unirseSalaJuego() {
  if (J.ocupadoRed) return;
  iniciarAudio();
  if (J.enSala && !J.esHost) {
    cerrarSalaYLimpiar();
    limpiarEstadoRed();
    estadoRed('Has salido de la sala.', 'info');
    return;
  }
  if (J.enSala) return;
  const codigo = Red.normalizarCodigo($('#input-codigo').value);
  $('#input-codigo').value = codigo;
  if (codigo.length !== 5) {
    audio.error();
    estadoRed('Escribe un código de sala de 5 caracteres.', 'error');
    return;
  }
  J.ocupadoRed = true;
  actualizarBotonesSala();
  estadoRed(`Buscando la sala ${codigo}…`, 'info');
  try {
    const res = await Red.unirseSala(codigo, { nombre: save.nombre, color: save.color }, handlersCliente());
    J.ocupadoRed = false;
    J.transporte = res.transporte;
    J.esHost = false;
    J.enSala = true;
    J.codigoSala = codigo;
    J.respaldoLocal = Boolean(res.respaldo);
    J.miId = 1;
    estadoRed(`Conectado a la sala ${codigo}. Esperando la bienvenida del anfitrión…`, 'info');
    actualizarBotonesSala();
    audio.abrir();
  } catch (e) {
    J.ocupadoRed = false;
    audio.error();
    estadoRed(e?.message || 'No se pudo entrar en la sala.', 'error');
    actualizarBotonesSala();
  }
}

function cerrarSalaYLimpiar() {
  if (J.transporte) {
    try { J.transporte.cerrar(); } catch { /* nada */ }
  }
  limpiarConexion(true);
}

function limpiarConexion(anfitrionCerro = false) {
  if (J.modo === 'inicio') {
    for (const p of J.jugadores) quitarRig(p);
  }
  J.transporte = null;
  J.enSala = false;
  J.esHost = true;
  J.codigoSala = '';
  J.respaldoLocal = false;
  J.miId = 0;
  J.firmaSala = '';
  if (J.modo === 'inicio') {
    J.jugadores = [];
  }
  actualizarBotonesSala();
}

// ---------------------------------------------------------------------------
// Mensajes de red
// ---------------------------------------------------------------------------
function sanearStats(s) {
  const base = statsDesdeMejoras(null);
  const num = (v, def, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, 0, max) : def;
  };
  return {
    potencia: num(s?.potencia, base.potencia, 3.0),
    radio: num(s?.radio, base.radio, 0.24),
    velocidad: num(s?.velocidad, base.velocidad, 9),
    alcance: num(s?.alcance, base.alcance, 9),
    iman: num(s?.iman, base.iman, 3.0),
    critico: num(s?.critico, base.critico, 0.65),
    magnetoRadio: num(s?.magnetoRadio, base.magnetoRadio, 5),
  };
}

function enviarStats() {
  if (!J.enSala || J.esHost || !J.transporte) return;
  J.transporte.enviar({
    t: 'stats', stats: statsDesdeMejoras(save.mejoras), prestigio: save.prestigio || 0,
  });
}

function actualizarStatsJugadorLocal() {
  const local = jugadorLocal();
  if (!local) return;
  local.stats = statsDesdeMejoras(save.mejoras);
  local.prestigio = save.prestigio || 0;
  if (J.enSala && !J.esHost) enviarStats();
}

function manejarMensajeHost(slot, msg) {
  const p = J.jugadores.find((x) => x.id === slot);
  if (!p || !msg || typeof msg !== 'object') return;
  if (msg.t === 'jugador') {
    if (Array.isArray(msg.dir) && msg.dir.length === 3) {
      p.objetivo = normalizar3(msg.dir.map(Number));
    }
    if (Array.isArray(msg.facing) && msg.facing.length === 3) {
      p.objetivoFacing = normalizar3(msg.facing.map(Number));
    }
    if (Array.isArray(msg.aim) && msg.aim.length === 3) {
      p.remotoAim = normalizar3(msg.aim.map(Number));
    } else {
      p.remotoAim = null;
    }
    p.remotoLimpiando = Boolean(msg.limpiando && p.remotoAim);
    p.ultimoMsj = performance.now();
  } else if (msg.t === 'stats') {
    p.stats = sanearStats(msg.stats);
    p.prestigio = clamp(Math.floor(Number(msg.prestigio) || 0), 0, 999);
  } else if (msg.t === 'solicitud') {
    if (msg.accion === 'reiniciar' && J.modo === 'jugando' && J.fase === 'jugando') {
      toast(`${p.nombre} pidió reiniciar el sector: generando una Luna nueva`, 'info', 'reloj');
      iniciarPartidaHost(J.sectorIdx, { reinicio: true });
    }
  }
}

function jugadoresParaInicio() {
  return J.jugadores.map((p) => ({
    id: p.id, nombre: p.nombre, colorIdx: p.colorIdx,
    stats: p.esLocal ? statsDesdeMejoras(save.mejoras) : p.stats,
    prestigio: p.esLocal ? (save.prestigio || 0) : (p.prestigio || 0),
  }));
}

function payloadInicio() {
  return {
    t: 'inicio',
    sectorIdx: J.sectorIdx,
    semilla: J.semilla,
    mascara: codificarMascara(J.mascara),
    jugadores: jugadoresParaInicio(),
    jefe: { saludMax: J.jefe.saludMax, salud: J.jefe.salud, activo: J.jefe.activo, muerto: J.jefe.muerto },
    manchas: J.manchas.map((m) => ({ activo: m.activo, dir: m.dir, hp: m.hp })),
    tiempo: J.tiempoJuego,
    libre: J.libre,
    libre100Hecho: J.libre100Hecho,
    objetivo: J.objetivo,
  };
}

function enviarInicioA(slot) {
  if (!J.transporte) return;
  J.transporte.sendTo(slot, payloadInicio());
}

function enviarEstado() {
  if (!J.transporte || !J.jugadores.some((p) => !p.esLocal)) return;
  const msg = {
    t: 'estado',
    tiempo: J.tiempoJuego,
    pureza: J.pureza,
    objetivo: J.objetivo,
    libre: J.libre,
    libre100Hecho: J.libre100Hecho,
    jefe: { salud: J.jefe.salud, activo: J.jefe.activo, muerto: J.jefe.muerto, saludMax: J.jefe.saludMax },
    manchas: J.manchas.map((m) => ({ activo: m.activo, dir: m.dir, hp: m.hp, respawn: m.respawn })),
    jugadores: J.jugadores.map((p) => ({
      id: p.id, dir: p.dir, facing: p.facing, aim: p.aim, limpiando: p.limpiando,
      combo: p.combo, limpiado: p.limpiado, polvoSesion: p.polvoSesion, blobsSesion: p.blobsSesion,
    })),
  };
  if (J.redMascaraReloj <= 0) {
    J.redMascaraReloj = 4;
    msg.mascara = codificarMascara(J.mascara);
  }
  J.transporte.broadcast(msg);
}

function manejarMensajeCliente(msg) {
  if (!msg || typeof msg !== 'object' || !J.enSala) return;
  switch (msg.t) {
    case 'bienvenida': {
      J.miId = Number(msg.tuSlot) || 1;
      J.jugadores = (msg.jugadores || []).map((j) => crearJugador({
        id: j.id, nombre: j.nombre, colorIdx: j.colorIdx, esLocal: j.id === J.miId,
        stats: j.id === J.miId ? statsDesdeMejoras(save.mejoras) : null,
        prestigio: j.id === J.miId ? save.prestigio : 0,
      }));
      if (!J.jugadores.some((p) => p.id === J.miId)) {
        J.jugadores.push(crearJugador({ id: J.miId, nombre: save.nombre, colorIdx: save.color, esLocal: true, stats: statsDesdeMejoras(save.mejoras), prestigio: save.prestigio }));
      }
      estadoRed(`Sala ${msg.codigo || J.codigoSala} · ${J.jugadores.length}/4 astronautas. Conectado; esperando a que el anfitrión inicie la partida…`, 'info');
      actualizarBotonesSala();
      audio.entra();
      enviarStats();
      break;
    }
    case 'sala': {
      if (J.modo === 'inicio') {
        const previos = new Set(J.jugadores.map((p) => p.id));
        J.jugadores = (msg.jugadores || []).map((j) => {
          const viejo = J.jugadores.find((p) => p.id === j.id);
          if (viejo) { viejo.nombre = j.nombre; viejo.colorIdx = j.colorIdx; const c = colorJugador(j.colorIdx); viejo.colorHex = c.hex; viejo.colorCss = c.css; return viejo; }
          const nuevo = crearJugador({ id: j.id, nombre: j.nombre, colorIdx: j.colorIdx, esLocal: j.id === J.miId });
          if (j.id === J.miId) { nuevo.stats = statsDesdeMejoras(save.mejoras); nuevo.prestigio = save.prestigio; }
          if (!previos.has(j.id) && j.id !== J.miId) toast(`${j.nombre} se unió a la sala`, 'info', 'users');
          return nuevo;
        });
        actualizarEstadoSalaLanding();
      }
      break;
    }
    case 'inicio':
      iniciarPartidaCliente(msg);
      break;
    case 'estado':
      aplicarEstadoCliente(msg);
      break;
    case 'evento':
      aplicarEventoCliente(msg);
      break;
    case 'completado':
      recibirCompletadoCliente(msg);
      break;
    case 'continuar':
      J.libre = true; J.objetivo = 100; J.completado = false; J.fase = 'jugando';
      $('#overlay-resumen').classList.add('oculto');
      break;
    default:
      break;
  }
}

function aplicarEstadoCliente(msg) {
  if (J.modo !== 'jugando') return;
  J.tiempoJuego = Number(msg.tiempo) || J.tiempoJuego;
  J.objetivo = Number(msg.objetivo) || J.objetivo;
  J.libre = Boolean(msg.libre);
  J.libre100Hecho = Boolean(msg.libre100Hecho);
  if (msg.jefe) {
    J.jefe.salud = Number(msg.jefe.salud) || 0;
    J.jefe.saludMax = Number(msg.jefe.saludMax) || J.jefe.saludMax;
    J.jefe.activo = Boolean(msg.jefe.activo);
    J.jefe.muerto = Boolean(msg.jefe.muerto);
  }
  if (Array.isArray(msg.manchas)) {
    for (let i = 0; i < J.manchas.length; i++) {
      const est = msg.manchas[i];
      const m = J.manchas[i];
      if (!est || !m) continue;
      m.activo = Boolean(est.activo);
      m.hp = Number(est.hp) || 0;
      m.respawn = Number(est.respawn) || 0;
      if (Array.isArray(est.dir)) {
        const nd = normalizar3(est.dir.map(Number));
        if (!m.objDir) m.objDir = nd.slice();
        m.objDir = nd;
        if (!m.dir || Math.hypot(m.dir[0] - nd[0], m.dir[1] - nd[1], m.dir[2] - nd[2]) > 1.2) m.dir = nd.slice();
      }
    }
  }
  if (Array.isArray(msg.jugadores)) {
    for (const pj of msg.jugadores) {
      let p = J.jugadores.find((x) => x.id === pj.id);
      if (!p) {
        p = crearJugador({ id: pj.id, nombre: `Astronauta ${pj.id + 1}`, colorIdx: pj.id, esLocal: pj.id === J.miId });
        if (pj.id === J.miId) { p.nombre = save.nombre; p.colorIdx = save.color; const c = colorJugador(save.color); p.colorHex = c.hex; p.colorCss = c.css; p.stats = statsDesdeMejoras(save.mejoras); }
        J.jugadores.push(p);
        if (J.modo === 'jugando') asegurarRig(p);
      }
      if (p.esLocal) {
        p.limpiado = Number(pj.limpiado) || 0;
        const nuevoPolvo = Number(pj.polvoSesion) || 0;
        const delta = nuevoPolvo - p.polvoSesion;
        p.polvoSesion = nuevoPolvo;
        if (delta > 0) {
          save.polvo += delta;
          save.stats.ganado += delta;
          if (delta >= 1) flotante(`+${Math.floor(delta)}`, p.aim || p.dir, 'oro');
        }
        const nuevosBlobs = Number(pj.blobsSesion) || 0;
        if (nuevosBlobs > p.blobsSesion) {
          save.stats.blobs = (save.stats.blobs || 0) + (nuevosBlobs - p.blobsSesion);
          comprobarLogros();
        }
        p.blobsSesion = nuevosBlobs;
        // El movimiento local se simula en cliente; solo sincronizamos si hay gran divergencia.
      } else {
        if (Array.isArray(pj.dir)) p.objetivo = normalizar3(pj.dir.map(Number));
        if (Array.isArray(pj.facing)) p.objetivoFacing = normalizar3(pj.facing.map(Number));
        p.aim = Array.isArray(pj.aim) ? pj.aim : null;
        p.limpiando = Boolean(pj.limpiando);
        p.limpiado = Number(pj.limpiado) || 0;
        p.polvoSesion = Number(pj.polvoSesion) || 0;
      }
    }
    // Eliminar jugadores que ya no están en la sala
    const ids = new Set(msg.jugadores.map((j) => j.id));
    for (let i = J.jugadores.length - 1; i >= 0; i--) {
      const p = J.jugadores[i];
      if (!ids.has(p.id)) {
        quitarRig(p);
        J.jugadores.splice(i, 1);
        if (p.id === J.miId) salirAlInicio('El anfitrión te retiró de la sala.');
      }
    }
  }
  if (typeof msg.mascara === 'string') {
    try {
      const nueva = decodificarMascara(msg.mascara);
      if (nueva.length === GRID_N) {
        J.mascara = nueva;
        mundo.setMascara(J.mascara);
        J.pureza = porcentajeLimpio(J.mascara);
      }
    } catch { /* nada */ }
  }
}

function aplicarEventoCliente(msg) {
  if (J.modo !== 'jugando') return;
  const tipo = msg.tipo;
  if (tipo === 'meteoros' || tipo === 'tentaculos') {
    aplicarImpactos(msg.impactos || []);
    audio.evento();
    if (tipo === 'tentaculos') {
      mostrarBanner('La Gran Mancha ataca', 'Aspira sus tentáculos de suciedad para recuperar terreno', 'calavera');
    } else {
      mostrarBanner(J.sector.id === 5 ? '¡Tormenta de meteoros!' : '¡Lluvia de polvo!', 'Los impactos vuelven a ensuciar la superficie', 'meteoro');
    }
    toast(tipo === 'tentaculos' ? 'La Gran Mancha lanzó tentáculos de suciedad' : 'Impacto de meteoritos de polvo', 'warn', tipo === 'tentaculos' ? 'calavera' : 'meteoro');
  } else if (tipo === 'critico') {
    if (msg.id === J.miId) {
      audio.critico();
      if (msg.dir) flotante(`¡CRÍTICO! +${Math.floor(Number(msg.monto) || 0)}`, msg.dir, 'critico');
    }
  } else if (tipo === 'blobMuere') {
    audio.blob();
    if (msg.dir) {
      if (msg.por === J.miId) {
        flotante('+80 polvo', msg.dir, 'moco');
        toast('¡Mancha errante disuelta! +80 polvo', 'ok', 'mancha');
      }
      mundo.particulas.explosion(posSuperficie(msg.dir, 0.2), posSuperficie(msg.dir, 0).normalize(), ['#b23dff', '#ff6bb5', '#34e3a0', '#ffffff'], 26, 3.4, 0.4, 1.1);
    }
    const idx = Number(msg.idx) || 0;
    if (J.manchas[idx]) {
      J.manchas[idx].activo = false;
      J.manchas[idx].respawn = Number(msg.respawn) || 20;
    }
  } else if (tipo === 'jefeMuere') {
    J.jefe.muerto = true; J.jefe.salud = 0; J.jefe.activo = false;
    save.stats.jefes = Math.max(1, save.stats.jefes || 0);
    audio.muereJefe();
    mostrarBanner('¡La Gran Mancha ha caído!', 'Termina de purificar el Núcleo hasta el ' + J.sector.objetivo + ' %', 'calavera', 4600);
    if (msg.dir) mundo.particulas.explosion(posSuperficie(msg.dir, 0.6), posSuperficie(msg.dir, 0).normalize(), ['#b23dff', '#ff4fa3', '#ffc857', '#ffffff'], 90, 6.5, 0.55, 1.8);
    comprobarLogros(); guardar();
  } else if (tipo === 'libre100') {
    save.stats.libre100 = Math.max(1, save.stats.libre100 || 0);
    const bonus = Math.round(150 * multPrestigio());
    save.polvo += bonus;
    save.stats.ganado = (Number(save.stats.ganado) || 0) + bonus;
    toast(`¡Sector impecable al 100 %! Bonus de +${bonus} polvo`, 'logro', 'brillo', 4600);
    audio.logro();
    comprobarLogros(); guardar();
  } else if (tipo === 'aviso') {
    if (msg.texto) toast(msg.texto, msg.estilo || 'info', msg.icono || 'luna');
  }
}

function aplicarImpactos(impactos) {
  if (!J.mascara) return;
  for (const imp of impactos) {
    if (!imp || !Array.isArray(imp.dir) || imp.dir.length !== 3) continue;
    const dir = normalizar3(imp.dir.map(Number));
    const radio = clamp(Number(imp.radio) || 0.1, 0.02, 0.35);
    const cantidad = clamp(Number(imp.cantidad) || 235, 10, 255);
    const quitado = aplicarTrazo(J.mascara, dir, radio, cantidad, 'sucio');
    J.pureza = clamp(J.pureza - quitado, 0, 100);
    const pos = posSuperficie(dir, 0.15);
    const normal = posSuperficie(dir, 0).normalize();
    mundo.particulas.explosion(pos, normal, [J.sector.colorB, J.sector.colorA, '#ffc857', '#ffffff'], 24, 3.4, 0.42, 1.05);
  }
  mundo.subirTexturaMascara();
}

// ---------------------------------------------------------------------------
// Rigs de astronautas y ciclo de partida
// ---------------------------------------------------------------------------
function asegurarRig(p) {
  if (p.rig) return p.rig;
  p.rig = mundo.crearAstronauta({ nombre: p.nombre, colorHex: p.colorHex, colorCss: p.colorCss, esLocal: p.esLocal });
  return p.rig;
}
function quitarRig(p) {
  if (!p || !p.rig) return;
  mundo.eliminarAstronauta(p.rig);
  p.rig = null;
}
function quitarTodosLosRigs() {
  for (const p of J.jugadores) quitarRig(p);
}

function inicializarCamaraLocal() {
  const local = jugadorLocal();
  const ancho = window.innerWidth;
  J.cam.pitch = ancho < 900 ? 0.95 : 0.9;
  J.cam.dist = ancho < 900 ? 9.8 : 8.4;
  if (local) J.cam.fwd.copy(tangenteHacia(local.dir, [0, 0.62, 0.78]));
  else J.cam.fwd.set(0, 0, 1);
  J.cam.snap = true;
  J.raton.movX = 0; J.raton.movY = 0;
}

function prepararJugadoresPartida() {
  const n = J.jugadores.length;
  J.jugadores.forEach((p, i) => {
    p.esLocal = p.id === J.miId;
    const col = colorJugador(p.colorIdx);
    p.colorIdx = COLORES.indexOf(col);
    p.colorHex = col.hex;
    p.colorCss = col.css;
    if (p.esLocal) {
      p.stats = statsDesdeMejoras(save.mejoras);
      p.prestigio = save.prestigio || 0;
    }
    if (p.rig && p.rig.esLocal !== p.esLocal) quitarRig(p);
    asegurarRig(p);
    const ang = i * (Math.PI / 2) + 0.7;
    const rad = 0.95 + (i % 2) * 0.45;
    p.dir = dirDesdeBase(BASE_DIR, Math.cos(ang) * rad, Math.sin(ang) * rad);
    p.facing = tangenteHacia(p.dir, [0, 0.62, 0.78]).toArray();
    p.objetivo = p.dir.slice();
    p.objetivoFacing = p.facing.slice();
    p.aim = null;
    p.remotoAim = null;
    p.remotoLimpiando = false;
    p.limpiando = false;
    p.valida = false;
    p.velocidadAnim = 0;
    p.combo = 1;
    p.comboTiempo = 0;
    p.comboMaxSesion = 1;
    p.limpiado = 0;
    p.polvoSesion = 0;
    p.blobsSesion = 0;
    p.critTimer = 0;
    p.critActivo = 0;
    p.ultimoMsj = 0;
  });
  void n;
}

function activarEntornoJuego() {
  const s = J.sector;
  J.modo = 'jugando';
  J.fase = 'jugando';
  J.completado = false;
  J.sesionCerrada = false;
  J.teclas.clear();
  J.raton.limpiando = false;
  J.raton.rotando = false;
  J.raton.movX = 0; J.raton.movY = 0;
  J.touch.activo = false; J.touch.x = 0; J.touch.y = 0; J.touch.limpiando = false;
  J.histPolvo = [];
  J.tasaPolvo = 0;
  cerrarOtrosModales();
  $('#overlay-resumen').classList.add('oculto');
  $('#landing').classList.add('oculto');
  $('#hud').classList.remove('oculto');
  $('#hud-sector-chip').textContent = `SECTOR ${s.id}/6`;
  $('#hud-sector-nombre').textContent = s.nombre;
  $('#hud-sector-diff').textContent = s.dificultad;
  const ev = EVENTOS_INFO[s.evento] || EVENTOS_INFO.ninguno;
  $('#hud-evento').innerHTML = `${crearIconoSvg(ev.icono)}<span>${ev.label}</span>`;
  mundo.modo = 'juego';
  mundo.lunaGrupo.rotation.y = 0;
  mundo.setSectorVisual(s);
  mundo.setMascara(J.mascara);
  mundo.setReticula(null, 0, false);
  mundo.mostrarJefe(JEFE_DIR, J.jefe.activo && !J.jefe.muerto, J.jefe.salud);
  mundo.mostrarManchas(J.manchas);
  inicializarCamaraLocal();
  actualizarSalaHud();
  mostrarBanner(`Sector ${s.id} · ${s.nombre}`, `${ev.label} · limpia el ${J.objetivo} % de la superficie`, ev.icono, 4200);
  audio.init();
  if (!J.enSala) {
    save.stats.partidas = (save.stats.partidas || 0) + 1;
    guardar();
  }
}

function iniciarPartidaHost(sectorIdx, { reinicio = false, esSiguiente = false } = {}) {
  if (J.modo === 'jugando') cerrarSesionLocal();
  J.miId = 0;
  J.esHost = true;
  if (J.modo === 'inicio') {
    if (!J.enSala) {
      J.jugadores = [jugadorAnfitrion()];
      J.miId = 0;
      J.esHost = true;
    } else {
      const host = J.jugadores.find((p) => p.id === 0);
      if (host) {
        host.nombre = save.nombre; host.colorIdx = save.color;
        host.esLocal = true; host.stats = statsDesdeMejoras(save.mejoras); host.prestigio = save.prestigio;
      }
    }
  }
  const idx = clamp(Number(sectorIdx) || 0, 0, 5);
  J.sectorIdx = idx;
  J.sector = SECTORES[idx];
  J.semilla = reinicio ? (J.sector.semilla + 7919 + Math.floor(Math.random() * 90000)) : J.sector.semilla;
  J.mascara = generarMascara(J.semilla, J.sector.suciedad);
  // Zona de aterrizaje limpia alrededor de la base
  aplicarTrazo(J.mascara, BASE_DIR, 0.07, 255, 'fijar');
  J.pureza = porcentajeLimpio(J.mascara);
  J.objetivo = J.sector.objetivo;
  J.libre = false;
  J.libre100Hecho = false;
  J.completado = false;
  J.tiempoJuego = 0;
  J.inicioMs = performance.now();
  J.eventoIntervalo = J.sector.eventoIntervalo || 0;
  J.eventoReloj = J.eventoIntervalo;
  J.jefe = {
    saludMax: J.sector.jefeVida || 1,
    salud: 1,
    activo: J.sector.evento === 'jefe',
    muerto: false,
    siguienteAtaque: J.sector.evento === 'jefe' ? (J.sector.eventoIntervalo || 17) : 0,
  };
  J.manchas = [];
  if (J.sector.evento === 'blobs') {
    for (let i = 0; i < 3; i++) {
      const rng = mulberry32(J.semilla + i * 97);
      const dir = dirCerca(BASE_DIR, 1.5 + i * 0.55, rng);
      const vel = tangenteHacia(dir, dirAleatorio(rng)).toArray();
      J.manchas.push({ activo: true, dir, objDir: dir.slice(), vel, hp: 1, hpMax: 1, hpPrev: 1, respawn: 0, fase: i * 2.1, giroReloj: 2 + i, rng });
    }
  }
  J.redEnvioReloj = 0; J.redEstadoReloj = 0; J.redMascaraReloj = 0;
  prepararJugadoresPartida();
  activarEntornoJuego();
  if (J.jugadores.length >= 2) { save.stats.coop = 1; comprobarLogros(); }
  if (J.enSala && J.transporte) J.transporte.broadcast(payloadInicio());
  guardar();
  if (esSiguiente) audio.entra();
}

function iniciarPartidaCliente(payload) {
  if (J.modo === 'jugando') { cerrarSesionLocal(); quitarTodosLosRigs(); }
  const idx = clamp(Number(payload.sectorIdx) || 0, 0, 5);
  J.sectorIdx = idx;
  J.sector = SECTORES[idx];
  J.semilla = Number(payload.semilla) || J.sector.semilla;
  try {
    const m = decodificarMascara(payload.mascara);
    J.mascara = m.length === GRID_N ? m : generarMascara(J.semilla, J.sector.suciedad);
  } catch {
    J.mascara = generarMascara(J.semilla, J.sector.suciedad);
  }
  J.pureza = porcentajeLimpio(J.mascara);
  J.objetivo = Number(payload.objetivo) || J.sector.objetivo;
  J.libre = Boolean(payload.libre);
  J.libre100Hecho = Boolean(payload.libre100Hecho);
  J.completado = false;
  J.tiempoJuego = Number(payload.tiempo) || 0;
  J.inicioMs = performance.now();
  J.eventoIntervalo = J.sector.eventoIntervalo || 0;
  J.eventoReloj = J.eventoIntervalo;
  const jf = payload.jefe || {};
  J.jefe = {
    saludMax: Number(jf.saludMax) || J.sector.jefeVida || 1,
    salud: jf.salud != null ? Number(jf.salud) : (J.sector.evento === 'jefe' ? 1 : 1),
    activo: Boolean(jf.activo), muerto: Boolean(jf.muerto),
    siguienteAtaque: J.sector.eventoIntervalo || 0,
  };
  J.manchas = [];
  const pm = Array.isArray(payload.manchas) ? payload.manchas : [];
  for (let i = 0; i < 3; i++) {
    const est = pm[i] || {};
    const dir = Array.isArray(est.dir) && est.dir.length === 3 ? normalizar3(est.dir.map(Number)) : dirAleatorio();
    J.manchas.push({
      activo: Boolean(est.activo), dir, objDir: dir.slice(), vel: [0, 0, 0],
      hp: Number(est.hp) || 0, hpMax: 1, hpPrev: Number(est.hp) || 0, respawn: 0, fase: i * 2.1, giroReloj: i,
    });
  }
  const previosIds = new Set((payload.jugadores || []).map((j) => j.id));
  for (const p of J.jugadores) if (!previosIds.has(p.id)) quitarRig(p);
  J.jugadores = (payload.jugadores || []).map((j) => {
    const esLocal = j.id === J.miId;
    const p = crearJugador({
      id: j.id, nombre: esLocal ? save.nombre : j.nombre, colorIdx: esLocal ? save.color : j.colorIdx,
      stats: esLocal ? statsDesdeMejoras(save.mejoras) : sanearStats(j.stats),
      prestigio: esLocal ? (save.prestigio || 0) : j.prestigio, esLocal,
    });
    p.dir = [0, 0, 1];
    return p;
  });
  if (!J.jugadores.some((p) => p.id === J.miId)) {
    J.jugadores.push(crearJugador({ id: J.miId, nombre: save.nombre, colorIdx: save.color, stats: statsDesdeMejoras(save.mejoras), prestigio: save.prestigio, esLocal: true }));
  }
  prepararJugadoresPartida();
  activarEntornoJuego();
  if (J.jugadores.length >= 2) { save.stats.coop = 1; }
  enviarStats();
  guardar();
  comprobarLogros();
}

function cerrarSesionLocal() {
  if (J.sesionCerrada || J.modo !== 'jugando') return;
  J.sesionCerrada = true;
  const local = jugadorLocal();
  if (!local) return;
  const tiempo = Math.max(0, J.tiempoJuego);
  const limpiado = Math.max(0, Number(local.limpiado) || 0);
  const comboMax = Math.max(1, Number(local.comboMaxSesion) || 1);
  save.stats.tiempo = (Number(save.stats.tiempo) || 0) + tiempo;
  save.stats.limpiado = (Number(save.stats.limpiado) || 0) + limpiado;
  save.stats.comboMax = Math.max(Number(save.stats.comboMax) || 0, Math.round(comboMax * 25));
  if (J.sector?.evento === 'jefe' && J.jefe?.muerto) save.stats.jefes = Math.max(1, save.stats.jefes || 0);
  if (J.jugadores.length >= 2) save.stats.coop = 1;
  comprobarLogros();
  guardar();
}

function construirResumen() {
  return {
    sectorIdx: J.sectorIdx,
    pct: J.pureza,
    tiempo: J.tiempoJuego,
    recompensaBase: J.sector.recompensa,
    equipo: J.jugadores.map((p) => ({
      id: p.id, nombre: p.nombre, colorCss: p.colorCss,
      limpiado: Number(p.limpiado) || 0, polvo: Number(p.polvoSesion) || 0, esLocal: p.esLocal,
    })),
  };
}

function completarSectorHost() {
  if (J.completado) return;
  J.completado = true;
  J.fase = 'resumen';
  const idx = J.sectorIdx;
  save.completados[idx] = true;
  save.stats.sectores = save.completados.filter(Boolean).length;
  save.sectorMax = Math.max(save.sectorMax, Math.min(5, idx + 1));
  const recompensa = Math.round(J.sector.recompensa * multPrestigio());
  save.polvo += recompensa;
  save.stats.ganado = (Number(save.stats.ganado) || 0) + recompensa;
  guardar();
  comprobarLogros();
  const datos = construirResumen();
  datos.recompensa = recompensa;
  audio.completado();
  audio.setLimpiando(false);
  if (J.enSala && J.transporte) J.transporte.broadcast({ t: 'completado', datos: construirResumen() });
  mostrarResumen(datos, true);
}

function recibirCompletadoCliente(msg) {
  if (J.modo !== 'jugando' || J.completado) return;
  J.completado = true;
  J.fase = 'resumen';
  const datos = msg.datos || {};
  const idx = J.sectorIdx;
  save.completados[idx] = true;
  save.stats.sectores = save.completados.filter(Boolean).length;
  save.sectorMax = Math.max(save.sectorMax, Math.min(5, idx + 1));
  if (idx === 5 && J.sector.evento === 'jefe') save.stats.jefes = Math.max(1, save.stats.jefes || 0);
  const recompensa = Math.round((Number(datos.recompensaBase) || J.sector.recompensa) * multPrestigio());
  save.polvo += recompensa;
  save.stats.ganado = (Number(save.stats.ganado) || 0) + recompensa;
  guardar();
  comprobarLogros();
  datos.recompensa = recompensa;
  audio.completado();
  audio.setLimpiando(false);
  mostrarResumen(datos, false);
}

function mostrarResumen(datos, control) {
  const s = SECTORES[J.sectorIdx];
  const pct = clamp(Number(datos.pct) || 0, 0, 100);
  $('#summary-badge').textContent = s.id === 6 ? 'NÚCLEO PURIFICADO' : 'SECTOR PURIFICADO';
  $('#summary-title').textContent = s.id === 6 ? '¡La Luna vuelve a brillar!' : '¡Sector purificado!';
  $('#summary-sub').textContent = `${s.nombre} está limpio en un ${pct.toFixed(1)} %. ${s.id === 6 ? 'La Gran Mancha ha sido derrotada y el corazón selenita late limpio.' : 'La tripulación ha devuelto el brillo a esta región de la Luna.'}`;
  $('#summary-pct').textContent = `${pct.toFixed(1)} %`;
  $('#summary-time').textContent = fmtTiempo(Number(datos.tiempo) || 0);
  $('#summary-reward').textContent = `+${fmtNum(datos.recompensa || 0)}`;
  $('#summary-total').textContent = fmtNum(save.polvo);
  const equipo = (Array.isArray(datos.equipo) ? datos.equipo : []).slice().sort((a, b) => (b.limpiado || 0) - (a.limpiado || 0));
  const maxLimp = Math.max(1, ...equipo.map((e) => e.limpiado || 0));
  const totalLimp = Math.max(0.001, equipo.reduce((a, e) => a + (e.limpiado || 0), 0));
  const cont = $('#summary-team-list');
  cont.textContent = '';
  for (const e of equipo) {
    const fila = document.createElement('div');
    fila.className = 'team-row';
    const dot = document.createElement('span');
    dot.className = 'team-dot'; dot.style.background = e.colorCss || '#ffffff';
    const nom = document.createElement('b');
    nom.textContent = `${e.nombre}${e.esLocal || e.id === J.miId ? ' (tú)' : ''}`;
    const barra = document.createElement('div');
    barra.className = 'team-bar';
    const relleno = document.createElement('span');
    relleno.style.width = `${clamp(((e.limpiado || 0) / maxLimp) * 100, 2, 100)}%`;
    relleno.style.background = e.colorCss || '#ffffff';
    barra.appendChild(relleno);
    const val = document.createElement('span');
    val.className = 'team-val';
    val.textContent = `${((e.limpiado || 0) / totalLimp * 100).toFixed(0)} % · ${fmtNum(e.polvo || 0)} polvo`;
    fila.append(dot, nom, barra, val);
    cont.appendChild(fila);
  }
  const prim = $('#btn-summary-primary');
  const sec = $('#btn-summary-secondary');
  const wait = $('#summary-wait');
  const nextIdx = J.sectorIdx + 1;
  const haySiguiente = control && nextIdx <= 5 && nextIdx <= save.sectorMax && save.completados[J.sectorIdx];
  if (control) {
    prim.classList.remove('oculto');
    prim.disabled = false;
    sec.classList.remove('oculto');
    wait.classList.add('oculto');
    if (s.id === 6) {
      prim.textContent = 'Volver al inicio';
      prim.onclick = () => { audio.click(); salirAlInicio(); };
    } else if (haySiguiente) {
      prim.textContent = `Siguiente: ${SECTORES[nextIdx].corto}`;
      prim.onclick = () => { audio.click(); iniciarSiguienteDesdeResumen(); };
    } else {
      prim.textContent = 'Volver al inicio';
      prim.onclick = () => { audio.click(); salirAlInicio(); };
    }
    if (pct >= 99.5) {
      sec.classList.add('oculto');
    } else {
      sec.textContent = 'Seguir limpiando · modo libre';
      sec.onclick = () => { audio.click(); seguirLimpiandoLibre(); };
    }
  } else {
    prim.classList.add('oculto');
    sec.classList.remove('oculto');
    sec.textContent = 'Salir al inicio';
    sec.onclick = () => { audio.click(); salirAlInicio(); };
    wait.classList.remove('oculto');
  }
  cerrarOtrosModales();
  $('#overlay-resumen').classList.remove('oculto');
  audio.setLimpiando(false);
}

function iniciarSiguienteDesdeResumen() {
  const nextIdx = J.sectorIdx + 1;
  if (nextIdx > 5) { salirAlInicio(); return; }
  $('#overlay-resumen').classList.add('oculto');
  iniciarPartidaHost(nextIdx, { esSiguiente: true });
}

function seguirLimpiandoLibre() {
  J.libre = true;
  J.objetivo = 100;
  J.completado = false;
  J.fase = 'jugando';
  $('#overlay-resumen').classList.add('oculto');
  if (J.enSala && J.transporte) J.transporte.broadcast({ t: 'continuar' });
  J.raton.limpiando = false; J.raton.rotando = false;
  mostrarBanner('Modo libre', 'Purifica el sector hasta el 100 % para conseguir «Impecable»', 'brillo', 3600);
}

function reiniciarSector() {
  cerrarMenu();
  if (J.modo !== 'jugando') return;
  if (J.enSala && !J.esHost) {
    if (J.transporte) J.transporte.enviar({ t: 'solicitud', accion: 'reiniciar' });
    toast('Has pedido al anfitrión reiniciar el sector', 'info', 'reloj');
    return;
  }
  iniciarPartidaHost(J.sectorIdx, { reinicio: true });
  toast('Nueva Luna generada para este sector', 'info', 'luna');
}

function salirAlInicio(mensaje = '') {
  if (J.modo === 'jugando') cerrarSesionLocal();
  if (J.enSala) cerrarSalaYLimpiar();
  quitarTodosLosRigs();
  J.jugadores = [];
  J.modo = 'inicio';
  J.fase = 'inicio';
  J.libre = false;
  J.completado = false;
  J.jefe.activo = false;
  J.manchas = [];
  J.teclas.clear();
  J.raton.limpiando = false; J.raton.rotando = false; J.touch.limpiando = false;
  J.mascara = null;
  J.pureza = 0;
  mundo.modo = 'inicio';
  audio.setLimpiando(false);
  cerrarOtrosModales();
  $('#overlay-resumen').classList.add('oculto');
  $('#hud').classList.add('oculto');
  $('#landing').classList.remove('oculto');
  limpiarEstadoRed();
  refreshLanding();
  prepararFondoInicio(Number($('#select-sector').value) || 0);
  actualizarBotonesSala();
  if (mensaje) toast(mensaje, 'info', 'alerta');
}

// ---------------------------------------------------------------------------
// Simulación autoritativa del anfitrión
// ---------------------------------------------------------------------------
const _upTmp = new THREE.Vector3();
const _dirTmp = new THREE.Vector3();

function durezaSector() {
  return J.sector.evento === 'hielo' ? 1 / (J.sector.dureza || 1.28) : 1;
}

function aplicarLimpieza(p, aimDir, dt, autoridad) {
  let critico = false;
  if (autoridad) {
    p.critTimer -= dt;
    p.critActivo = Math.max(0, p.critActivo - dt);
    if (p.critTimer <= 0) {
      p.critTimer = 0.34;
      p.critActivo = Math.random() < p.stats.critico ? 0.34 : 0;
    }
    critico = p.critActivo > 0;
  }
  const cantidad = 980 * p.stats.potencia * (critico ? 2 : 1) * durezaSector() * dt;
  const puntos = aplicarTrazo(J.mascara, aimDir, p.stats.radio, cantidad, 'limpiar');
  if (puntos > 0) J.pureza = clamp(J.pureza + puntos, 0, 100);
  let danio = 0;
  if (J.jefe.activo && !J.jefe.muerto && J.sector.evento === 'jefe') {
    _upTmp.set(aimDir[0], aimDir[1], aimDir[2]).normalize();
    _dirTmp.set(JEFE_DIR[0], JEFE_DIR[1], JEFE_DIR[2]).normalize();
    const ang = Math.acos(clamp(_upTmp.dot(_dirTmp), -1, 1));
    if (ang <= (J.sector.jefeRadio || 0.3) + p.stats.radio * 0.35) {
      danio = 104 * p.stats.potencia * (critico ? 2 : 1) * dt;
    }
  }
  return { puntos, critico, danio };
}

function jefeMuereHost(dir) {
  if (J.jefe.muerto) return;
  J.jefe.muerto = true;
  J.jefe.salud = 0;
  J.jefe.activo = false;
  save.stats.jefes = Math.max(1, save.stats.jefes || 0);
  audio.muereJefe();
  mostrarBanner('¡La Gran Mancha ha caído!', `Termina de purificar el Núcleo hasta el ${J.objetivo} %`, 'calavera', 4600);
  const pos = posSuperficie(dir || JEFE_DIR, 0.6);
  mundo.particulas.explosion(pos, posSuperficie(dir || JEFE_DIR, 0).normalize(), ['#b23dff', '#ff4fa3', '#ffc857', '#ffffff'], 90, 6.5, 0.55, 1.8);
  J.transporte?.broadcast({ t: 'evento', tipo: 'jefeMuere', dir: dir || JEFE_DIR });
  comprobarLogros();
  guardar();
}

function libre100Host() {
  if (J.libre100Hecho) return;
  J.libre100Hecho = true;
  save.stats.libre100 = Math.max(1, save.stats.libre100 || 0);
  const bonus = Math.round(150 * multPrestigio());
  save.polvo += bonus;
  save.stats.ganado = (Number(save.stats.ganado) || 0) + bonus;
  toast(`¡Sector impecable al 100 %! Bonus de +${bonus} polvo`, 'logro', 'brillo', 4600);
  audio.logro();
  mostrarBanner('¡Sector impecable!', '100 % de pureza · bonus de polvo concedido', 'brillo');
  J.transporte?.broadcast({ t: 'evento', tipo: 'libre100' });
  guardar();
  comprobarLogros();
}

function actualizarEventosHost(dt) {
  const tipo = J.sector.evento;
  if (tipo === 'jefe') {
    if (J.jefe.activo && !J.jefe.muerto) {
      J.jefe.siguienteAtaque -= dt;
      if (J.jefe.siguienteAtaque <= 0) {
        J.jefe.siguienteAtaque = J.sector.eventoIntervalo || 17;
        const impactos = [];
        const n = 3 + Math.floor(Math.random() * 2);
        for (let k = 0; k < n; k++) {
          const dir = dirCerca(JEFE_DIR, 0.6 + Math.random() * 0.45);
          impactos.push({ dir, radio: 0.07 + Math.random() * 0.03, cantidad: 210 });
        }
        aplicarImpactos(impactos);
        audio.evento();
        mostrarBanner('La Gran Mancha ataca', 'Aspira sus tentáculos de suciedad para recuperar terreno', 'calavera');
        toast('La Gran Mancha lanzó tentáculos de suciedad', 'warn', 'calavera');
        J.transporte?.broadcast({ t: 'evento', tipo: 'tentaculos', impactos });
      }
    }
    return;
  }
  if (J.eventoIntervalo > 0) {
    J.eventoReloj -= dt;
    if (J.eventoReloj <= 0) {
      J.eventoReloj = J.eventoIntervalo;
      if (tipo === 'meteoros' || tipo === 'tormenta') {
        const rango = J.sector.eventoRadio || [0.09, 0.13];
        const count = J.sector.eventoCount || 3;
        const impactos = [];
        for (let k = 0; k < count; k++) {
          const dir = dirAleatorio();
          const radio = lerp(rango[0], rango[1], Math.random());
          impactos.push({ dir, radio, cantidad: 235 });
        }
        aplicarImpactos(impactos);
        audio.evento();
        const tor = tipo === 'tormenta';
        mostrarBanner(tor ? '¡Tormenta de meteoros!' : '¡Lluvia de polvo!', 'Los impactos vuelven a ensuciar la superficie', 'meteoro');
        toast(tor ? `Tormenta de meteoros: ${count} impactos de polvo` : `Lluvia de polvo: ${count} meteoritos han ensuciado la zona`, 'warn', 'meteoro');
        J.transporte?.broadcast({ t: 'evento', tipo: 'meteoros', impactos });
      }
    }
  }
}

function actualizarManchasHost(dt) {
  if (!J.manchas.length) return;
  for (const m of J.manchas) {
    if (!m.activo) {
      m.respawn -= dt;
      if (m.respawn <= 0) {
        m.activo = true;
        m.hp = 1; m.hpMax = 1;
        m.dir = dirCerca(BASE_DIR, 1.6 + Math.random() * 1.5);
        m.objDir = m.dir.slice();
        m.vel = tangenteHacia(m.dir, dirAleatorio()).toArray();
        m.giroReloj = 2 + Math.random() * 2;
        if (J.transporte) {
          J.transporte.broadcast({ t: 'evento', tipo: 'aviso', texto: 'Una mancha errante ha reaparecido', estilo: 'warn', icono: 'mancha' });
          toast('Una mancha errante ha reaparecido', 'warn', 'mancha');
        }
      }
      continue;
    }
    m.giroReloj -= dt;
    if (m.giroReloj <= 0) {
      m.giroReloj = 1.8 + Math.random() * 2.2;
      m.vel = tangenteHacia(m.dir, dirAleatorio()).toArray();
    }
    const up = new THREE.Vector3(...m.dir);
    const v = new THREE.Vector3(...m.vel);
    v.addScaledVector(up, -v.dot(up));
    if (v.lengthSq() < 1e-6) v.copy(baseTangente(up).norte);
    v.normalize();
    m.vel = v.toArray();
    const nd = up.clone().addScaledVector(v, (0.36 * dt) / RADIO_LUNA).normalize();
    m.dir = nd.toArray();
    const sucio = aplicarTrazo(J.mascara, m.dir, 0.05, 170 * dt, 'sucio');
    if (sucio > 0) J.pureza = clamp(J.pureza - sucio, 0, 100);
  }
}

function danarManchasHost(p, aimDir, dt, critico) {
  if (!J.manchas.length) return;
  _upTmp.set(aimDir[0], aimDir[1], aimDir[2]).normalize();
  for (let i = 0; i < J.manchas.length; i++) {
    const m = J.manchas[i];
    if (!m.activo) continue;
    _dirTmp.set(m.dir[0], m.dir[1], m.dir[2]).normalize();
    const ang = Math.acos(clamp(_upTmp.dot(_dirTmp), -1, 1));
    if (ang <= 0.1 + p.stats.radio * 0.35) {
      m.hp -= dt * p.stats.potencia * (critico ? 1.1 : 0.52);
      if (m.hp <= 0) {
        m.activo = false; m.hp = 0; m.respawn = 20;
        const bonus = Math.round(80 * p.stats.iman * multPrestigio(p.prestigio));
        p.polvoSesion += bonus;
        p.blobsSesion += 1;
        if (p.esLocal) {
          save.polvo += bonus;
          save.stats.ganado = (Number(save.stats.ganado) || 0) + bonus;
          save.stats.blobs = (Number(save.stats.blobs) || 0) + 1;
          flotante(`+${bonus} polvo`, aimDir, 'moco');
          toast('¡Mancha errante disuelta! +80 polvo', 'ok', 'mancha');
        }
        audio.blob();
        const pos = posSuperficie(aimDir, 0.2);
        mundo.particulas.explosion(pos, posSuperficie(aimDir, 0).normalize(), ['#b23dff', '#ff6bb5', '#34e3a0', '#ffffff'], 26, 3.4, 0.4, 1.1);
        J.transporte?.broadcast({ t: 'evento', tipo: 'blobMuere', idx: i, dir: aimDir, por: p.id, respawn: 20 });
      }
    }
  }
}

function simulacionHost(dt) {
  J.tiempoJuego += dt;
  actualizarEventosHost(dt);
  actualizarManchasHost(dt);
  const ahora = performance.now();
  for (const p of J.jugadores) {
    let limpiando = false;
    let aimDir = null;
    if (p.esLocal) {
      limpiando = Boolean(p.limpiando && p.valida && p.aim);
      aimDir = p.aim;
    } else {
      const fresco = ahora - p.ultimoMsj < 500;
      limpiando = Boolean(p.remotoLimpiando && fresco && p.remotoAim);
      aimDir = p.remotoAim;
      p.limpiando = limpiando;
      p.aim = aimDir;
      if (!fresco) p.velocidadAnim = lerp(p.velocidadAnim, 0, 1 - Math.exp(-8 * dt));
    }
    if (limpiando && aimDir) {
      p.comboTiempo += dt;
      p.combo = Math.min(3, 1 + Math.floor(p.comboTiempo / 1.0) * 0.1);
      p.comboMaxSesion = Math.max(p.comboMaxSesion, p.combo);
      const res = aplicarLimpieza(p, aimDir, dt, true);
      if (res.puntos > 0 || res.danio > 0) {
        p.limpiado += res.puntos;
        const gan = (res.puntos * 14 + res.danio / 52) * p.stats.iman * p.combo * multPrestigio(p.prestigio) * (res.critico ? 2 : 1);
        if (gan > 0) {
          p.polvoSesion += gan;
          if (p.esLocal) {
            save.polvo += gan;
            save.stats.ganado = (Number(save.stats.ganado) || 0) + gan;
          }
        }
        if (res.critico) {
          if (p.esLocal) {
            audio.critico();
            flotante(`¡CRÍTICO! +${Math.max(1, Math.floor(gan))}`, aimDir, 'critico');
          }
          J.transporte?.broadcast({ t: 'evento', tipo: 'critico', id: p.id, dir: aimDir, monto: Math.floor(gan) });
        }
        if (res.danio > 0) {
          J.jefe.salud = Math.max(0, J.jefe.salud - res.danio / J.jefe.saludMax);
          if (p.esLocal && Math.random() < dt * 5) audio.golpeJefe();
          if (J.jefe.salud <= 0 && !J.jefe.muerto) jefeMuereHost(aimDir);
        }
        danarManchasHost(p, aimDir, dt, res.critico);
      }
    } else {
      p.comboTiempo = 0;
      p.combo = 1;
      p.critTimer = 0;
      p.critActivo = 0;
    }
  }
  J.syncPurezaReloj -= dt;
  if (J.syncPurezaReloj <= 0) { J.syncPurezaReloj = 1.5; J.pureza = porcentajeLimpio(J.mascara); }
  if (!J.completado && !J.libre) {
    const jefeOk = J.sector.evento !== 'jefe' || J.jefe.muerto;
    if (J.pureza >= J.objetivo && jefeOk) completarSectorHost();
  }
  if (J.libre && !J.libre100Hecho && J.pureza >= 99.5) libre100Host();
  J.redMascaraReloj -= dt;
  J.redEstadoReloj -= dt;
  if (J.redEstadoReloj <= 0) {
    J.redEstadoReloj = 0.08;
    enviarEstado();
  }
  J.logrosReloj -= dt;
  if (J.logrosReloj <= 0) {
    J.logrosReloj = 1.4;
    comprobarLogros();
    guardar();
  }
}

// ---------------------------------------------------------------------------
// Simulación local del cliente
// ---------------------------------------------------------------------------
function enviarEstadoLocal() {
  if (!J.enSala || J.esHost || !J.transporte) return;
  const local = jugadorLocal();
  if (!local) return;
  const limpio = Boolean(local.limpiando && local.valida && local.aim);
  J.transporte.enviar({
    t: 'jugador',
    dir: local.dir,
    facing: local.facing,
    aim: limpio ? local.aim : null,
    limpiando: limpio,
  });
}

function simulacionCliente(dt) {
  J.tiempoJuego += dt;
  const local = jugadorLocal();
  if (local) {
    if (local.limpiando && local.valida && local.aim) {
      local.comboTiempo += dt;
      local.combo = Math.min(3, 1 + Math.floor(local.comboTiempo / 1.0) * 0.1);
      local.comboMaxSesion = Math.max(local.comboMaxSesion, local.combo);
      const quitar = aplicarTrazo(J.mascara, local.aim, local.stats.radio, 980 * local.stats.potencia * durezaSector() * dt, 'limpiar');
      if (quitar > 0) {
        J.pureza = clamp(J.pureza + quitar, 0, 100);
        mundo.subirTexturaMascara();
      }
    } else {
      local.comboTiempo = 0;
      local.combo = 1;
    }
  }
  for (const m of J.manchas) {
    if (m.activo && m.objDir) {
      const cur = new THREE.Vector3(...m.dir);
      const obj = new THREE.Vector3(...m.objDir);
      if (cur.dot(obj) < 0.9999) {
        cur.lerp(obj, 1 - Math.exp(-9 * dt));
        if (cur.lengthSq() < 1e-8) cur.copy(obj);
        m.dir = cur.normalize().toArray();
      }
    }
  }
  J.syncPurezaReloj -= dt;
  if (J.syncPurezaReloj <= 0) { J.syncPurezaReloj = 1.2; J.pureza = porcentajeLimpio(J.mascara); }
  J.redEnvioReloj -= dt;
  if (J.redEnvioReloj <= 0) {
    J.redEnvioReloj = 0.05;
    enviarEstadoLocal();
  }
  J.logrosReloj -= dt;
  if (J.logrosReloj <= 0) {
    J.logrosReloj = 1.4;
    comprobarLogros();
    guardar();
  }
}

// ---------------------------------------------------------------------------
// Control local: movimiento, puntería y cámara
// ---------------------------------------------------------------------------
const _rayo = new THREE.Raycaster();

function actualizarMovimientoLocal(local, dt) {
  const up = new THREE.Vector3(...local.dir).normalize();
  let ix = 0, iy = 0;
  if (J.teclas.has('KeyW') || J.teclas.has('ArrowUp')) iy += 1;
  if (J.teclas.has('KeyS') || J.teclas.has('ArrowDown')) iy -= 1;
  if (J.teclas.has('KeyD') || J.teclas.has('ArrowRight')) ix += 1;
  if (J.teclas.has('KeyA') || J.teclas.has('ArrowLeft')) ix -= 1;
  if (J.touch.activo) { ix += J.touch.x; iy += J.touch.y; }
  let mag = Math.hypot(ix, iy);
  if (mag > 1) { ix /= mag; iy /= mag; mag = 1; }

  // Rotación de cámara acumulada por clic derecho / arrastre táctil
  if (J.raton.movX !== 0 || J.raton.movY !== 0) {
    J.cam.fwd.applyAxisAngle(up, -J.raton.movX * 0.0045);
    J.cam.pitch = clamp(J.cam.pitch + J.raton.movY * 0.0035, 0.42, 1.28);
    J.raton.movX = 0; J.raton.movY = 0;
  }
  proyectarTangente(J.cam.fwd, up);
  const fwd = J.cam.fwd;
  const right = new THREE.Vector3().crossVectors(fwd, up).normalize();

  local._moveDir = null;
  if (mag > 0.02) {
    const moveDir = new THREE.Vector3().addScaledVector(fwd, iy).addScaledVector(right, ix);
    if (moveDir.lengthSq() > 1) moveDir.normalize();
    const vel = local.stats.velocidad * mag;
    const nd = up.clone().addScaledVector(moveDir, (vel * dt) / RADIO_LUNA).normalize();
    local.dir = nd.toArray();
    local.velocidadAnim = lerp(local.velocidadAnim, vel, 1 - Math.exp(-10 * dt));
    proyectarTangente(J.cam.fwd, nd);
    local._moveDir = moveDir;
  } else {
    local.velocidadAnim = lerp(local.velocidadAnim, 0, 1 - Math.exp(-10 * dt));
    local.velocidadAnim = Math.abs(local.velocidadAnim) < 0.01 ? 0 : local.velocidadAnim;
  }
}

function calcularAimLocal(local) {
  const up = new THREE.Vector3(...local.dir).normalize();
  const auto = J.esTactil || J.teclas.has('Space') || J.touch.limpiando;
  if (auto) {
    proyectarTangente(J.cam.fwd, up);
    const dist = Math.min(2.5, local.stats.alcance * 0.72);
    const delta = dist / RADIO_LUNA;
    const aim = up.clone().multiplyScalar(Math.cos(delta)).addScaledVector(J.cam.fwd, Math.sin(delta)).normalize();
    local.aim = aim.toArray();
    local.valida = dist <= local.stats.alcance + 0.01;
    return;
  }
  _rayo.setFromCamera(new THREE.Vector2(J.raton.nx, J.raton.ny), mundo.camara);
  const o = _rayo.ray.origin;
  const d = _rayo.ray.direction;
  const b = o.dot(d);
  const c = o.lengthSq() - RADIO_LUNA * RADIO_LUNA;
  const disc = b * b - c;
  if (disc < 0) {
    const q = o.clone().addScaledVector(d, -b);
    if (q.lengthSq() < 1e-6) q.copy(up);
    local.aim = q.normalize().toArray();
    local.valida = false;
    return;
  }
  const t = -b - Math.sqrt(disc);
  if (t <= 0) { local.valida = false; return; }
  const hit = o.clone().addScaledVector(d, t).normalize();
  const ang = Math.acos(clamp(up.dot(hit), -1, 1));
  const dist = ang * RADIO_LUNA;
  const maxA = local.stats.alcance;
  if (dist <= maxA) {
    local.aim = hit.toArray();
    local.valida = true;
  } else {
    const tang = hit.addScaledVector(up, -up.dot(hit));
    if (tang.lengthSq() < 1e-6) tang.copy(J.cam.fwd);
    tang.normalize();
    const lim = up.clone().multiplyScalar(Math.cos(maxA / RADIO_LUNA)).addScaledVector(tang, Math.sin(maxA / RADIO_LUNA)).normalize();
    local.aim = lim.toArray();
    local.valida = false;
  }
}

function orientarJugadorLocal(local, dt) {
  const up = new THREE.Vector3(...local.dir).normalize();
  let deseado = null;
  if (local.limpiando && local.aim) {
    const av = new THREE.Vector3(...local.aim);
    av.addScaledVector(up, -av.dot(up));
    if (av.lengthSq() > 1e-6) deseado = av.normalize();
  }
  if (!deseado && local._moveDir) {
    const mv = local._moveDir.clone();
    mv.addScaledVector(up, -mv.dot(up));
    if (mv.lengthSq() > 1e-6) deseado = mv.normalize();
  }
  const actual = new THREE.Vector3(...local.facing);
  actual.addScaledVector(up, -actual.dot(up));
  if (actual.lengthSq() < 1e-6) {
    actual.copy(deseado || tangenteHacia(local.dir, [0, 0.62, 0.78]));
  }
  if (deseado) {
    actual.lerp(deseado, 1 - Math.exp(-11 * dt));
  }
  actual.addScaledVector(up, -actual.dot(up));
  if (actual.lengthSq() < 1e-6) actual.copy(deseado || proyectarTangente(J.cam.fwd.clone(), up));
  local.facing = actual.normalize().toArray();
}

function actualizarCamaraJuego(dt) {
  const local = jugadorLocal();
  if (!local) return;
  const up = new THREE.Vector3(...local.dir).normalize();
  proyectarTangente(J.cam.fwd, up);
  const basePos = up.clone().multiplyScalar(RADIO_LUNA);
  const behind = J.cam.fwd.clone().multiplyScalar(-1);
  const camPos = basePos.clone()
    .addScaledVector(behind, Math.sin(J.cam.pitch) * J.cam.dist)
    .addScaledVector(up, Math.cos(J.cam.pitch) * J.cam.dist);
  if (camPos.length() < RADIO_LUNA + 0.9) camPos.setLength(RADIO_LUNA + 0.9);
  const objPos = basePos.clone().addScaledVector(up, 1.25);
  if (J.cam.snap) {
    J.cam.pos.copy(camPos);
    J.cam.obj.copy(objPos);
    J.cam.snap = false;
  } else {
    const k = 1 - Math.exp(-10 * dt);
    J.cam.pos.lerp(camPos, k);
    J.cam.obj.lerp(objPos, k);
  }
  mundo.camara.position.copy(J.cam.pos);
  mundo.camara.lookAt(J.cam.obj);
  const aspect = mundo.ancho / Math.max(1, mundo.alto);
  const fovBase = aspect < 0.8 ? 58 : aspect < 1.25 ? 50 : 44;
  if (Math.abs(mundo.camara.fov - fovBase) > 0.05) {
    mundo.camara.fov = fovBase;
    mundo.camara.updateProjectionMatrix();
  }
}

function actualizarRigs(dt) {
  for (const p of J.jugadores) {
    if (!p.rig) continue;
    if (!p.esLocal) {
      if (p.objetivo) {
        const cur = new THREE.Vector3(...p.dir);
        const obj = new THREE.Vector3(...p.objetivo);
        if (cur.dot(obj) < 0.99999) {
          cur.lerp(obj, 1 - Math.exp(-12 * dt));
          if (cur.lengthSq() < 1e-8) cur.copy(obj);
          p.dir = cur.normalize().toArray();
        }
      }
      if (p.objetivoFacing) {
        const up = new THREE.Vector3(...p.dir).normalize();
        const cur = new THREE.Vector3(...p.facing);
        cur.addScaledVector(up, -cur.dot(up));
        const obj = new THREE.Vector3(...p.objetivoFacing);
        obj.addScaledVector(up, -obj.dot(up));
        if (cur.lengthSq() < 1e-6 && obj.lengthSq() > 1e-6) cur.copy(obj);
        if (obj.lengthSq() > 1e-6) {
          cur.lerp(obj.normalize(), 1 - Math.exp(-12 * dt));
          cur.addScaledVector(up, -cur.dot(up));
          if (cur.lengthSq() > 1e-6) p.facing = cur.normalize().toArray();
        }
      }
    }
    const limpiando = Boolean(p.limpiando && p.aim);
    mundo.posicionarAstronauta(p.rig, p.dir, p.facing, dt, {
      velocidad: p.velocidadAnim || 0,
      limpiando,
      aimDir: limpiando ? p.aim : null,
      tiempo: mundo.tiempo,
    });
    if (p.esLocal && limpiando && J.modo === 'jugando') {
      if (Math.random() < dt * 42) {
        const punto = new THREE.Vector3(p.aim[0], p.aim[1], p.aim[2]).normalize().multiplyScalar(RADIO_LUNA + 0.1);
        mundo.particulas.aspiracion(punto, p.rig.corazon, COLORES_PARTICULA, 2);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// HUD y minimapa
// ---------------------------------------------------------------------------
function actualizarSalaHud() {
  if (J.modo !== 'jugando') return;
  const dot = $('#room-dot');
  const txt = $('#room-status-text');
  const code = $('#room-code');
  const btnCopiar = $('#btn-copiar');
  const cont = $('#room-players');
  const firma = `${J.enSala}|${J.esHost}|${J.codigoSala}|${J.miId}|${J.jugadores.map((p) => `${p.id}:${p.nombre}:${p.colorCss}`).join(',')}`;
  if (firma === J.firmaSala) return;
  J.firmaSala = firma;
  if (!J.enSala) {
    dot.className = 'room-status-dot solo';
    txt.textContent = 'Modo solitario';
    code.textContent = 'SOLO';
    btnCopiar.classList.add('oculto');
  } else if (J.esHost) {
    dot.className = 'room-status-dot host';
    txt.textContent = 'Anfitrión · sala abierta';
    code.textContent = J.codigoSala;
    btnCopiar.classList.remove('oculto');
  } else {
    dot.className = 'room-status-dot client';
    txt.textContent = 'Tripulación conectada';
    code.textContent = J.codigoSala;
    btnCopiar.classList.remove('oculto');
  }
  cont.textContent = '';
  for (const p of J.jugadores) {
    const chip = document.createElement('span');
    chip.className = `room-player${p.esLocal ? ' local' : ''}`;
    chip.style.setProperty('--c', p.colorCss);
    const i = document.createElement('i');
    chip.appendChild(i);
    const b = document.createElement('b');
    b.textContent = p.esLocal ? `${p.nombre} (tú)` : p.nombre;
    chip.appendChild(b);
    cont.appendChild(chip);
  }
}

function actualizarHudCompleto(dt) {
  const local = jugadorLocal();
  const s = J.sector;
  if (!local) return;
  $('#hud-sector-chip').textContent = `SECTOR ${s.id}/6${J.libre ? ' · LIBRE' : ''}`;
  const pct = clamp(J.pureza, 0, 100);
  const fill = $('#hud-progress-fill');
  fill.style.width = `${pct.toFixed(1)}%`;
  fill.classList.toggle('completo', pct >= J.objetivo);
  $('#hud-pct').textContent = `${Math.floor(pct)}%`;
  $('#hud-objetivo').textContent = J.libre ? 'modo libre · meta 100 %' : `meta ${J.objetivo} %`;
  const bossBar = $('#boss-bar');
  if (s.evento === 'jefe') {
    bossBar.classList.remove('oculto');
    const salud = clamp(J.jefe.salud, 0, 1);
    $('#boss-fill').style.width = `${(salud * 100).toFixed(1)}%`;
    $('#boss-hp-label').textContent = J.jefe.muerto || salud <= 0 ? 'Derrotada' : `${Math.ceil(salud * 100)}%`;
    bossBar.classList.toggle('muerto', Boolean(J.jefe.muerto));
  } else {
    bossBar.classList.add('oculto');
  }
  // Tarjeta de jugador
  $('#player-name').textContent = local.nombre;
  const hostTag = $('#player-host-tag');
  hostTag.textContent = J.enSala ? (J.esHost ? 'ANFITRIÓN' : 'TRIPULANTE') : 'PILOTO';
  hostTag.classList.toggle('oculto', false);
  const avatar = $('#player-avatar');
  avatar.style.setProperty('--c', local.colorCss);
  $('#player-dust').textContent = fmtNum(save.polvo);
  const rate = $('#player-dust-rate');
  if (J.tasaPolvo > 0.6) {
    rate.textContent = `≈ ${Math.round(J.tasaPolvo)} +/s`;
    rate.classList.remove('oculto');
  } else {
    rate.classList.add('oculto');
  }
  $('#player-cleaned').textContent = `${Math.floor(local.limpiado || 0)}%`;
  const comboMax = Math.max(1, local.comboMaxSesion || 1);
  $('#player-combo-max').textContent = `×${comboMax.toFixed(1)}`;
  // Píldora de combo
  const comboEl = $('#hud-combo');
  const mostrarCombo = J.fase === 'jugando' && local.combo > 1.04;
  comboEl.classList.toggle('visible', mostrarCombo);
  if (mostrarCombo) {
    $('#combo-text').textContent = `COMBO ×${local.combo.toFixed(1)}`;
    comboEl.classList.toggle('alto', local.combo >= 2);
  }
  // HUD de sala
  actualizarSalaHud();
  // Mejoras
  actualizarBotonMejorasHud();
}

function actualizarMinimapa() {
  if (!J.mascara) return;
  const cv = $('#minimap');
  if (!cv) return;
  dibujarMinimapa(cv, J.mascara, {
    colorSucio: J.sector.colorB,
    jugadores: J.jugadores.map((p) => ({ dir: p.dir, colorCss: p.colorCss, local: p.esLocal })),
    jefe: J.jefe.activo && !J.jefe.muerto ? JEFE_DIR : null,
    baseDir: BASE_DIR,
    radioBase: 0.055,
  });
}

function actualizarTasaPolvo(dt) {
  J.polvoMuestraReloj -= dt;
  if (J.polvoMuestraReloj > 0) return;
  const ahora = save.polvo;
  const delta = Math.max(0, ahora - J.polvoMuestra);
  if (J.polvoMuestra === 0 && delta === 0) { J.polvoMuestra = ahora; J.polvoMuestraReloj = 0.25; return; }
  J.tasaPolvo = lerp(J.tasaPolvo, delta / 0.25, 0.4);
  J.polvoMuestra = ahora;
  J.polvoMuestraReloj = 0.25;
}

function actualizarJuego(dt, t) {
  const activa = simulacionActiva();
  const bloqueado = hayModalAbierto() || J.fase !== 'jugando';
  const local = jugadorLocal();
  const esSoloPausa = !J.enSala && bloqueado;

  if (local && activa && !bloqueado) {
    J.raton.movX = J.raton.movX || 0;
    J.raton.movY = J.raton.movY || 0;
    actualizarMovimientoLocal(local, dt);
    calcularAimLocal(local);
    const deseo = J.raton.limpiando || J.teclas.has('Space') || J.touch.limpiando;
    local.limpiando = Boolean(deseo && local.valida);
    orientarJugadorLocal(local, dt);
    mundo.setReticula(local.aim, local.stats.radio, true, local.valida && !bloqueado);
  } else if (local) {
    local.limpiando = false;
    local.velocidadAnim = lerp(local.velocidadAnim, 0, 1 - Math.exp(-10 * dt));
    if (bloqueado || esSoloPausa) {
      mundo.setReticula(null, 0, false);
      J.raton.movX = 0; J.raton.movY = 0;
    }
  }

  if (activa) {
    if (J.esHost) {
      simulacionHost(dt);
      mundo.subirTexturaMascara();
    } else {
      simulacionCliente(dt);
    }
  }

  actualizarRigs(dt);
  actualizarCamaraJuego(dt);

  mundo.mostrarJefe(JEFE_DIR, J.jefe.activo && !J.jefe.muerto, J.jefe.salud);
  mundo.mostrarManchas(J.manchas);

  // Audio del bucle de succión
  if (local && activa && !bloqueado) {
    audio.setLimpiando(local.limpiando, local.limpiando ? (local.combo - 1) / 2 : 0);
  } else {
    audio.setLimpiando(false, 0);
  }

  actualizarTasaPolvo(dt);
  J.hudReloj -= dt;
  if (J.hudReloj <= 0) {
    J.hudReloj = 0.08;
    actualizarHudCompleto(dt);
  }
  J.minimapaReloj -= dt;
  if (J.minimapaReloj <= 0) {
    J.minimapaReloj = 0.24;
    actualizarMinimapa();
  }
  // Combo visible siempre actualizado aunque el HUD esté limitado
  if (local) {
    const comboEl = $('#hud-combo');
    const mostrar = J.fase === 'jugando' && local.combo > 1.04 && activa;
    comboEl.classList.toggle('visible', mostrar);
    if (mostrar) {
      $('#combo-text').textContent = `COMBO ×${local.combo.toFixed(1)}`;
      comboEl.classList.toggle('alto', local.combo >= 2);
    }
  }
  void t;
}

// ---------------------------------------------------------------------------
// Eventos de entrada y UI
// ---------------------------------------------------------------------------
function actualizarJoystick(e) {
  const joy = $('#joystick');
  const knob = $('#joystick-knob');
  const rect = joy.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = e.clientX - cx;
  let dy = e.clientY - cy;
  const max = rect.width * 0.32;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  J.touch.x = clamp(dx / max, -1, 1);
  J.touch.y = clamp(-dy / max, -1, 1);
}
function reiniciarJoystick() {
  J.touch.activo = false;
  J.touch.x = 0; J.touch.y = 0;
  const knob = $('#joystick-knob');
  if (knob) knob.style.transform = 'translate(0px, 0px)';
}

function configurarEventos() {
  // Audio en el primer gesto
  window.addEventListener('pointerdown', () => iniciarAudio(), { passive: true });
  window.addEventListener('keydown', () => iniciarAudio(), { passive: true });

  // Pantalla de inicio: campos
  const inputNombre = $('#input-nombre');
  inputNombre.addEventListener('input', () => {
    const nombre = inputNombre.value.slice(0, 16);
    save.nombre = nombre;
    if (J.enSala && J.esHost && J.modo === 'inicio' && J.jugadores[0]) {
      J.jugadores[0].nombre = nombre.trim() || 'Astronauta';
    }
  });
  inputNombre.addEventListener('change', () => {
    if (!inputNombre.value.trim()) { save.nombre = 'Astronauta'; inputNombre.value = 'Astronauta'; }
    guardar();
  });
  inputNombre.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); inputNombre.blur(); $('#btn-solo').click(); }
  });
  const selectSector = $('#select-sector');
  selectSector.addEventListener('change', () => {
    const idx = Number(selectSector.value) || 0;
    renderPreview(idx);
    mundo.setSectorVisual(SECTORES[idx] || SECTORES[0]);
    prepararFondoInicio(idx);
    const s = SECTORES[idx] || SECTORES[0];
    if (!J.enSala) $('#solo-sector-label').textContent = `Sector ${s.id} · ${s.corto}`;
    audio.init(); audio.click();
  });
  const inputCodigo = $('#input-codigo');
  inputCodigo.addEventListener('input', () => {
    const limpio = Red.normalizarCodigo(inputCodigo.value);
    if (inputCodigo.value !== limpio) inputCodigo.value = limpio;
  });
  inputCodigo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); unirseSalaJuego(); }
  });

  $('#btn-solo').addEventListener('click', () => {
    if (J.ocupadoRed || (J.enSala && !J.esHost) || J.modo === 'jugando') return;
    iniciarAudio();
    const idx = clamp(Number(selectSector.value) || 0, 0, 5);
    if (idx > save.sectorMax) { estadoRed('Completa antes los sectores anteriores.', 'error'); return; }
    if (!save.nombre.trim()) { save.nombre = 'Astronauta'; inputNombre.value = save.nombre; }
    save.nombre = inputNombre.value.trim().slice(0, 16) || 'Astronauta';
    guardar();
    iniciarPartidaHost(idx);
  });
  $('#btn-crear').addEventListener('click', () => { crearSalaJuego(); });
  $('#btn-unir').addEventListener('click', () => { unirseSalaJuego(); });
  $('#btn-renacer').addEventListener('click', renacer);
  $('#btn-sonido-inicio').addEventListener('click', alternarSonido);
  $$('[data-open-info]').forEach((b) => b.addEventListener('click', () => { iniciarAudio(); abrirInfo(b.dataset.openInfo); }));

  // Info modal
  $$('.info-tab').forEach((b) => b.addEventListener('click', () => {
    J.infoTab = b.dataset.infoTab;
    $$('.info-tab').forEach((x) => x.classList.toggle('activo', x === b));
    renderInfo();
    audio.click();
  }));
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => {
    const id = b.dataset.close;
    if (id === 'menu') cerrarMenu(); else cerrarModal(id);
  }));
  $$('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => {
    if (e.target !== m) return;
    if (m.id === 'modal-menu') cerrarMenu();
    else if (m.id === 'modal-mejoras') alternarModalMejoras(false);
    else m.classList.add('oculto');
  }));

  // Menú
  $('#btn-menu-resume').addEventListener('click', cerrarMenu);
  $('#btn-menu-help').addEventListener('click', () => { cerrarMenu(); abrirInfo('ayuda'); });
  $('#btn-menu-sound').addEventListener('click', alternarSonido);
  $('#btn-menu-restart').addEventListener('click', reiniciarSector);
  $('#btn-menu-exit').addEventListener('click', () => { cerrarMenu(); salirAlInicio(); });

  // HUD
  $('#btn-hud-menu').addEventListener('click', abrirMenu);
  $('#btn-hud-mision').addEventListener('click', () => abrirInfo('campana'));
  $('#btn-upgrades').addEventListener('click', () => alternarModalMejoras());
  $('#upgrades-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-buy]');
    if (!btn || btn.disabled) return;
    comprarMejora(btn.dataset.buy);
  });
  $('#btn-copiar').addEventListener('click', () => {
    const code = J.codigoSala;
    if (!code) return;
    const texto = `¡Únete a mi partida de LUNARIA! Entra en el juego y usa el código de sala: ${code}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(texto).then(() => toast(`Código ${code} copiado al portapapeles`, 'ok', 'copy')).catch(() => toast(`Código de sala: ${code}`, 'info', 'copy'));
    } else {
      toast(`Código de sala: ${code}`, 'info', 'copy');
    }
    audio.click();
  });

  // Teclado
  window.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const escribiendo = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (escribiendo) return;
    if (e.code === 'Escape') {
      if (!$('#overlay-resumen').classList.contains('oculto')) return;
      const abierto = ['mejoras', 'info', 'menu'].find((id) => !document.getElementById(`modal-${id}`).classList.contains('oculto'));
      if (abierto) {
        if (abierto === 'menu') cerrarMenu();
        else if (abierto === 'mejoras') alternarModalMejoras(false);
        else cerrarModal('info');
      } else if (J.modo === 'jugando' && J.fase === 'jugando') {
        abrirMenu();
      }
      e.preventDefault();
      return;
    }
    if (J.modo !== 'jugando') return;
    if (e.code === 'KeyU' && !e.repeat) {
      if (J.fase === 'jugando') alternarModalMejoras();
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      if (J.fase === 'jugando') abrirInfo('campana');
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (J.fase === 'jugando') J.teclas.add(e.code);
  });
  window.addEventListener('keyup', (e) => { J.teclas.delete(e.code); });

  // Ratón / puntero sobre la escena
  window.addEventListener('pointermove', (e) => {
    J.raton.x = e.clientX; J.raton.y = e.clientY;
    J.raton.nx = (e.clientX / window.innerWidth) * 2 - 1;
    J.raton.ny = -((e.clientY / window.innerHeight) * 2 - 1);
    if (J.raton.rotando) {
      const dx = e.movementX ?? (e.clientX - (J.raton.lastX || e.clientX));
      const dy = e.movementY ?? (e.clientY - (J.raton.lastY || e.clientY));
      J.raton.movX += dx;
      J.raton.movY += dy;
    }
    J.raton.lastX = e.clientX; J.raton.lastY = e.clientY;
  }, { passive: true });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    iniciarAudio();
    if (J.modo !== 'jugando' || J.fase !== 'jugando') return;
    J.raton.lastX = e.clientX; J.raton.lastY = e.clientY;
    if (e.pointerType === 'touch') {
      J.raton.rotando = true;
    } else if (e.button === 0) {
      J.raton.limpiando = true;
      J.raton.nx = (e.clientX / window.innerWidth) * 2 - 1;
      J.raton.ny = -((e.clientY / window.innerHeight) * 2 - 1);
    } else if (e.button === 2) {
      J.raton.rotando = true;
    }
    e.preventDefault();
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 0) J.raton.limpiando = false;
    if (e.button === 2 || e.pointerType === 'touch') J.raton.rotando = false;
  });
  window.addEventListener('pointercancel', () => {
    J.raton.limpiando = false;
    J.raton.rotando = false;
  });
  canvas.addEventListener('wheel', (e) => {
    if (J.modo !== 'jugando') return;
    e.preventDefault();
    J.cam.dist = clamp(J.cam.dist + e.deltaY * 0.0045, 6.1, 13.5);
  }, { passive: false });

  // Táctil: palanca y botón de aspirar
  const joy = $('#joystick');
  let joyId = null;
  joy.addEventListener('pointerdown', (e) => {
    if (J.modo !== 'jugando') return;
    e.preventDefault(); e.stopPropagation();
    joyId = e.pointerId;
    J.touch.activo = true;
    try { joy.setPointerCapture(joyId); } catch { /* nada */ }
    actualizarJoystick(e);
  });
  joy.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joyId) return;
    e.preventDefault();
    actualizarJoystick(e);
  });
  const soltarJoy = (e) => {
    if (joyId != null && e.pointerId !== joyId) return;
    joyId = null;
    reiniciarJoystick();
  };
  joy.addEventListener('pointerup', soltarJoy);
  joy.addEventListener('pointercancel', soltarJoy);
  joy.addEventListener('lostpointercapture', soltarJoy);

  const btnLimpiar = $('#btn-touch-clean');
  btnLimpiar.addEventListener('pointerdown', (e) => {
    if (J.modo !== 'jugando') return;
    e.preventDefault(); e.stopPropagation();
    J.touch.limpiando = true;
    btnLimpiar.classList.add('activo');
    try { btnLimpiar.setPointerCapture(e.pointerId); } catch { /* nada */ }
  });
  const soltarLimpiar = () => { J.touch.limpiando = false; btnLimpiar.classList.remove('activo'); };
  btnLimpiar.addEventListener('pointerup', soltarLimpiar);
  btnLimpiar.addEventListener('pointercancel', soltarLimpiar);
  btnLimpiar.addEventListener('lostpointercapture', soltarLimpiar);

  window.addEventListener('blur', () => {
    J.teclas.clear();
    J.raton.limpiando = false;
    J.raton.rotando = false;
    J.touch.limpiando = false;
    reiniciarJoystick();
  });
  window.addEventListener('resize', () => {
    mundo.redimensionar();
    if (J.modo === 'jugando') mundo.particulas.setEscala(window.innerHeight * mundo.renderer.getPixelRatio() * 0.5);
  });
  window.addEventListener('beforeunload', () => {
    guardar();
    if (J.transporte) { try { J.transporte.cerrar(); } catch { /* nada */ } }
  });
}

// ---------------------------------------------------------------------------
// Fondo de la pantalla de inicio y bucle principal
// ---------------------------------------------------------------------------
function prepararFondoInicio(idx = null) {
  const i = idx == null ? clamp(Number($('#select-sector')?.value) || 0, 0, 5) : idx;
  const s = SECTORES[i] || SECTORES[0];
  const m = generarMascara(s.semilla, Math.min(96, s.suciedad * 0.9));
  mundo.setMascara(m);
  mundo.mostrarJefe(JEFE_DIR, false, 1);
  mundo.mostrarManchas([]);
  mundo.setReticula(null, 0, false);
}

let ultimoCuadro = performance.now();
function bucle(ahora) {
  const dt = Math.min(0.05, Math.max(0, (ahora - ultimoCuadro) / 1000));
  ultimoCuadro = ahora;
  const t = ahora / 1000;
  if (J.modo === 'inicio') {
    mundo.modo = 'inicio';
    mundo.actualizar(dt, t);
  } else {
    mundo.actualizar(dt, t);
    actualizarJuego(dt, t);
  }
  mundo.render();
  requestAnimationFrame(bucle);
}

function init() {
  J.esTactil = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
  if (J.esTactil) document.body.classList.add('tactil');
  $('#input-nombre').value = save.nombre;
  audio.activado = save.sonido;
  if (!$('#select-sector').options.length) { /* aún no renderizado */ }
  refreshLanding();
  actualizarIconosSonido();
  prepararFondoInicio(Number($('#select-sector').value) || 0);
  configurarEventos();
  requestAnimationFrame(bucle);
}

// Gancho de depuración exclusivo para pruebas locales (?debug=1); no afecta al juego normal.
if (new URLSearchParams(location.search).has('debug')) {
  window.__LUNARIA__ = {
    J,
    mundo,
    getSave: () => save,
    iniciarPartidaHost,
    iniciarPartidaCliente,
    completarSectorHost,
    jefeMuereHost,
    seguirLimpiandoLibre,
    salirAlInicio,
    comprobarLogros,
    renderMejoras,
    actualizarStatsJugadorLocal,
    porcentajeLimpio,
    SECTORES,
    JEFE_DIR,
  };
}

init();
