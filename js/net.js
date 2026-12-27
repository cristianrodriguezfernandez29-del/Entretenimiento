// LUNARIA · Transporte multijugador: PeerJS (P2P online) con respaldo BroadcastChannel (mismo navegador)
const PREFIJO_PEER = 'lunaria';

function errorSala(codigo, mensaje) {
  const e = new Error(mensaje || codigo);
  e.codigo = codigo;
  return e;
}

export function normalizarCodigo(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

export function generarCodigo() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) out += letras[Math.floor(Math.random() * letras.length)];
  return out;
}

function idPeer(codigo) {
  return PREFIJO_PEER + codigo;
}
function nombreBC(codigo) {
  return 'lunaria-bc-v1-' + codigo;
}

// ---------------------------------------------------------------------------
// PeerJS · anfitrión
// ---------------------------------------------------------------------------
class PeerHostTransport {
  constructor(peer, codigo, handlers) {
    this.tipo = 'p2p';
    this.esHost = true;
    this.codigo = codigo;
    this.handlers = handlers;
    this.conns = new Map(); // slot -> DataConnection
    this.usados = new Set();
    this.cerrado = false;
    this.peer = peer;
    peer.on('connection', (conn) => this._aceptar(conn));
    peer.on('disconnected', () => {
      if (!this.cerrado) {
        try { peer.reconnect(); } catch { /* nada */ }
      }
    });
    peer.on('error', (err) => {
      // Después de abrir la sala, los errores de un peer concreto no deben tumbar la partida.
      console.warn('[LUNARIA][red]', err?.type || err?.message || err);
    });
  }

  _slotLibre() {
    for (let s = 1; s < 4; s++) if (!this.usados.has(s)) return s;
    return null;
  }

  _aceptar(conn) {
    let saludo = false;
    let slot = this._slotLibre();
    if (slot == null) {
      try { conn.on('open', () => { conn.send({ t: 'lleno' }); setTimeout(() => conn.close(), 250); }); } catch { /* nada */ }
      return;
    }
    this.usados.add(slot);
    const limpiar = () => {
      if (slot != null) {
        this.usados.delete(slot);
        this.conns.delete(slot);
        slot = null;
      }
    };
    conn.on('data', (msg) => {
      if (this.cerrado || !msg || typeof msg !== 'object') return;
      if (!saludo) {
        if (msg.t !== 'hola') return;
        if (slot == null) {
          try { conn.send({ t: 'lleno' }); } catch { /* nada */ }
          try { conn.close(); } catch { /* nada */ }
          return;
        }
        saludo = true;
        this.conns.set(slot, conn);
        try {
          this.handlers.onJoin(slot, { nombre: String(msg.nombre || 'Astronauta').slice(0, 16), color: Number(msg.color) || 0 });
        } catch (e) {
          console.warn(e);
          limpiar();
          try { conn.close(); } catch { /* nada */ }
        }
        return;
      }
      if (msg.t === 'adios') {
        const s = slot;
        limpiar();
        this.handlers.onLeave(s);
        return;
      }
      if (slot != null) this.handlers.onMessage(slot, msg);
    });
    const alCerrar = () => {
      if (!saludo) {
        limpiar();
        return;
      }
      const s = slot;
      limpiar();
      if (!this.cerrado && s != null) this.handlers.onLeave(s);
    };
    conn.on('close', alCerrar);
    conn.on('error', alCerrar);
  }

  sendTo(slot, msg) {
    const c = this.conns.get(slot);
    if (!c) return;
    try { c.send(msg); } catch (e) { console.warn('[LUNARIA] sendTo', e); }
  }

  broadcast(msg, excepto = null) {
    for (const [slot, conn] of this.conns) {
      if (slot === excepto) continue;
      try { conn.send(msg); } catch (e) { console.warn('[LUNARIA] broadcast', e); }
    }
  }

  cerrar() {
    if (this.cerrado) return;
    this.cerrado = true;
    try { this.broadcast({ t: 'cerrada', motivo: 'anfitrion' }); } catch { /* nada */ }
    const peer = this.peer;
    const conns = [...this.conns.values()];
    setTimeout(() => {
      for (const c of conns) { try { c.close(); } catch { /* nada */ } }
      try { peer.destroy(); } catch { /* nada */ }
    }, 160);
    this.conns.clear();
    this.usados.clear();
  }
}

// ---------------------------------------------------------------------------
// PeerJS · cliente
// ---------------------------------------------------------------------------
class PeerClientTransport {
  constructor(peer, conn, codigo, handlers) {
    this.tipo = 'p2p';
    this.esHost = false;
    this.codigo = codigo;
    this.handlers = handlers;
    this.peer = peer;
    this.conn = conn;
    this.cerrado = false;
    conn.on('data', (msg) => {
      if (this.cerrado || !msg || typeof msg !== 'object') return;
      if (msg.t === 'cerrada') {
        this.cerrado = true;
        this.handlers.onClose?.(msg.motivo || 'anfitrion');
        return;
      }
      this.handlers.onMessage(msg);
    });
    conn.on('close', () => {
      if (this.cerrado) return;
      this.cerrado = true;
      this.handlers.onClose?.('conexion');
    });
    conn.on('error', () => {
      if (this.cerrado) return;
      this.cerrado = true;
      this.handlers.onClose?.('conexion');
    });
    peer.on('error', (err) => {
      if (!this.cerrado && err?.type !== 'peer-unavailable') console.warn('[LUNARIA][red]', err?.type || err);
    });
  }

  enviar(msg) {
    if (this.cerrado) return;
    try { this.conn.send(msg); } catch { /* nada */ }
  }

  cerrar() {
    if (this.cerrado) return;
    this.cerrado = true;
    try { this.conn.send({ t: 'adios' }); } catch { /* nada */ }
    const { peer, conn } = this;
    setTimeout(() => {
      try { conn.close(); } catch { /* nada */ }
      try { peer.destroy(); } catch { /* nada */ }
    }, 120);
  }
}

export function crearSalaPeer(codigo, handlers, timeout = 7500) {
  return new Promise((resolve, reject) => {
    if (!window.Peer) { reject(errorSala('RED', 'PeerJS no está disponible')); return; }
    let settled = false;
    let peer;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { peer?.destroy(); } catch { /* nada */ }
      reject(errorSala('TIEMPO', 'El servicio P2P tardó demasiado en responder.'));
    }, timeout);
    try {
      peer = new window.Peer(idPeer(codigo), { debug: 0 });
    } catch (e) {
      clearTimeout(timer);
      reject(errorSala('RED', e?.message || 'No se pudo iniciar PeerJS'));
      return;
    }
    peer.on('open', () => {
      if (settled) { try { peer.destroy(); } catch { /* nada */ } return; }
      settled = true;
      clearTimeout(timer);
      resolve(new PeerHostTransport(peer, codigo, handlers));
    });
    peer.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { peer.destroy(); } catch { /* nada */ }
      const msg = err?.type === 'unavailable-id'
        ? 'Ese código de sala ya está en uso. Inténtalo de nuevo.'
        : 'No se pudo conectar con el servicio P2P.';
      reject(errorSala(err?.type === 'unavailable-id' ? 'OCUPADO' : 'RED', msg));
    });
  });
}

export function unirseSalaPeer(codigo, info, handlers, timeout = 9000) {
  return new Promise((resolve, reject) => {
    if (!window.Peer) { reject(errorSala('RED', 'PeerJS no está disponible')); return; }
    let settled = false;
    let peer = null, conn = null;
    const cola = [];
    const timer = setTimeout(() => fail(errorSala('TIEMPO', 'La sala no respondió a tiempo.')), timeout);
    function limpiar() {
      if (peer) { try { peer.destroy(); } catch { /* nada */ } }
    }
    function fail(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      limpiar();
      reject(err);
    }
    try {
      peer = new window.Peer(undefined, { debug: 0 });
    } catch (e) {
      fail(errorSala('RED', e?.message || 'No se pudo iniciar PeerJS'));
      return;
    }
    peer.on('open', () => {
      try {
        conn = peer.connect(idPeer(codigo), { reliable: true });
      } catch (e) {
        fail(errorSala('RED', 'No se pudo iniciar la conexión.'));
        return;
      }
      conn.on('open', () => {
        try { conn.send({ t: 'hola', nombre: info.nombre, color: info.color }); } catch { /* nada */ }
      });
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (settled) return; // el transporte toma el relevo
        if (msg.t === 'bienvenida') {
          settled = true;
          clearTimeout(timer);
          const tr = new PeerClientTransport(peer, conn, codigo, handlers);
          resolve(tr);
          setTimeout(() => {
            handlers.onMessage(msg);
            for (const q of cola.splice(0)) handlers.onMessage(q);
          }, 0);
        } else if (msg.t === 'lleno') {
          fail(errorSala('LLENA', 'La sala está completa (4/4).'));
        } else {
          cola.push(msg);
        }
      });
      conn.on('close', () => {
        if (!settled) fail(errorSala('NO_ENCONTRADA', 'La conexión con la sala se cerró.'));
      });
      conn.on('error', () => {
        if (!settled) fail(errorSala('RED', 'Error al conectar con la sala.'));
      });
    });
    peer.on('error', (err) => {
      if (settled) return;
      if (err?.type === 'peer-unavailable') fail(errorSala('NO_ENCONTRADA', 'No existe ninguna sala con ese código.'));
      else fail(errorSala('RED', 'No se pudo conectar con el servicio P2P.'));
    });
  });
}

// ---------------------------------------------------------------------------
// BroadcastChannel · anfitrión local (mismo navegador, sin internet)
// ---------------------------------------------------------------------------
class BCHostTransport {
  constructor(codigo, handlers) {
    this.tipo = 'local';
    this.esHost = true;
    this.codigo = codigo;
    this.handlers = handlers;
    this.slots = new Map(); // slot -> cid
    this.cids = new Map(); // cid -> slot
    this.cerrado = false;
    this.ch = new BroadcastChannel(nombreBC(codigo));
    this.ch.onmessage = (ev) => this._recibir(ev.data);
  }

  _libre() {
    for (let s = 1; s < 4; s++) if (!this.slots.has(s)) return s;
    return null;
  }

  _recibir(m) {
    if (this.cerrado || !m || typeof m !== 'object' || m._host) return;
    const cid = m._desde;
    if (!cid) return;
    if (m.t === 'hola') {
      if (this.cids.has(cid)) return;
      const slot = this._libre();
      if (slot == null) {
        this.ch.postMessage({ t: 'lleno', _host: true, _para: cid });
        return;
      }
      this.slots.set(slot, cid);
      this.cids.set(cid, slot);
      try {
        this.handlers.onJoin(slot, { nombre: String(m.nombre || 'Astronauta').slice(0, 16), color: Number(m.color) || 0 });
      } catch (e) {
        console.warn(e);
        this.slots.delete(slot); this.cids.delete(cid);
      }
      return;
    }
    const slot = this.cids.get(cid);
    if (slot == null) return;
    if (m.t === 'adios') {
      this.slots.delete(slot);
      this.cids.delete(cid);
      this.handlers.onLeave(slot);
      return;
    }
    this.handlers.onMessage(slot, m);
  }

  sendTo(slot, msg) {
    const cid = this.slots.get(slot);
    if (cid) this.ch.postMessage({ ...msg, _host: true, _para: cid });
  }

  broadcast(msg, excepto = null) {
    for (const [slot, cid] of this.slots) {
      if (slot === excepto) continue;
      this.ch.postMessage({ ...msg, _host: true, _para: cid });
    }
  }

  cerrar() {
    if (this.cerrado) return;
    this.cerrado = true;
    this.broadcast({ t: 'cerrada', motivo: 'anfitrion' });
    const ch = this.ch;
    setTimeout(() => { try { ch.close(); } catch { /* nada */ } }, 80);
    this.slots.clear();
    this.cids.clear();
  }
}

class BCClientTransport {
  constructor(ch, cid, codigo, handlers) {
    this.tipo = 'local';
    this.esHost = false;
    this.codigo = codigo;
    this.handlers = handlers;
    this.ch = ch;
    this.cid = cid;
    this.cerrado = false;
    ch.onmessage = (ev) => {
      const m = ev.data;
      if (this.cerrado || !m || typeof m !== 'object' || !m._host) return;
      if (m._para && m._para !== cid) return;
      if (m.t === 'cerrada') {
        this.cerrado = true;
        this.handlers.onClose?.(m.motivo || 'anfitrion');
        return;
      }
      this.handlers.onMessage(m);
    };
  }

  enviar(msg) {
    if (this.cerrado) return;
    try { this.ch.postMessage({ ...msg, _desde: this.cid }); } catch { /* nada */ }
  }

  cerrar() {
    if (this.cerrado) return;
    this.cerrado = true;
    try { this.ch.postMessage({ t: 'adios', _desde: this.cid }); } catch { /* nada */ }
    const ch = this.ch;
    setTimeout(() => { try { ch.close(); } catch { /* nada */ } }, 80);
  }
}

export function crearSalaLocal(codigo, handlers) {
  try {
    return new BCHostTransport(codigo, handlers);
  } catch (e) {
    throw errorSala('RED', 'Tu navegador no permite salas locales.');
  }
}

export function unirseSalaLocal(codigo, info, handlers, timeout = 2400) {
  return new Promise((resolve, reject) => {
    let ch;
    try {
      ch = new BroadcastChannel(nombreBC(codigo));
    } catch {
      reject(errorSala('RED', 'Tu navegador no permite salas locales.'));
      return;
    }
    const cid = 'c' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    let settled = false;
    const cola = [];
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ch.close(); } catch { /* nada */ }
      reject(errorSala('NO_ENCONTRADA', 'No se encontró la sala. Comprueba el código o que el anfitrión siga dentro.'));
    }, timeout);
    ch.onmessage = (ev) => {
      const m = ev.data;
      if (settled || !m || typeof m !== 'object' || !m._host) return;
      if (m._para && m._para !== cid) return;
      if (m.t === 'bienvenida') {
        settled = true;
        clearTimeout(timer);
        const tr = new BCClientTransport(ch, cid, codigo, handlers);
        resolve(tr);
        setTimeout(() => {
          handlers.onMessage(m);
          for (const q of cola.splice(0)) handlers.onMessage(q);
        }, 0);
      } else if (m.t === 'lleno') {
        settled = true;
        clearTimeout(timer);
        try { ch.close(); } catch { /* nada */ }
        reject(errorSala('LLENA', 'La sala está completa (4/4).'));
      } else {
        cola.push(m);
      }
    };
    ch.postMessage({ t: 'hola', _desde: cid, nombre: info.nombre, color: info.color });
  });
}

/** Crea una sala online con respaldo local automático si PeerJS no está disponible. */
export async function crearSala(codigo, handlers) {
  if (window.Peer && navigator.onLine !== false) {
    try {
      const tr = await crearSalaPeer(codigo, handlers);
      return { transporte: tr, respaldo: false };
    } catch (e) {
      if (e?.codigo === 'OCUPADO') throw e;
      console.warn('[LUNARIA] P2P no disponible, usando sala local:', e?.message || e);
    }
  }
  return { transporte: crearSalaLocal(codigo, handlers), respaldo: true };
}

/** Intenta unirse por P2P y, si no, por sala local del mismo navegador. */
export async function unirseSala(codigo, info, handlers) {
  let errorP2P = null;
  if (window.Peer && navigator.onLine !== false) {
    try {
      const tr = await unirseSalaPeer(codigo, info, handlers);
      return { transporte: tr, respaldo: false };
    } catch (e) {
      if (e?.codigo === 'LLENA') throw e;
      errorP2P = e;
    }
  }
  try {
    const tr = await unirseSalaLocal(codigo, info, handlers, 2200);
    return { transporte: tr, respaldo: true };
  } catch (e) {
    if (e?.codigo === 'LLENA') throw e;
    throw errorSala('NO_ENCONTRADA', errorP2P?.codigo === 'NO_ENCONTRADA'
      ? 'No existe ninguna sala con ese código. Revisa que esté bien escrito.'
      : 'No se pudo conectar. Revisa tu conexión o que el anfitrión siga en la sala.');
  }
}
