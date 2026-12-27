// LUNARIA · Configuración y contenido del juego
// Todo el texto de cara al jugador está en español.

export const RADIO_LUNA = 10;
export const MAX_JUGADORES = 4;
export const CLAVE_GUARDADO = 'lunaria_save_v1';

export const BASE_DIR = [-0.43, 0.46, 0.78];
export const JEFE_DIR = [0.42, 0.5, 0.76];

export const COLORES = [
  { id: 'menta', nombre: 'Menta', hex: 0x6ef3c5, css: '#6ef3c5', oscuro: '#164c3e' },
  { id: 'coral', nombre: 'Coral', hex: 0xff7a6b, css: '#ff7a6b', oscuro: '#5a201b' },
  { id: 'cielo', nombre: 'Cielo', hex: 0x62c8ff, css: '#62c8ff', oscuro: '#153a52' },
  { id: 'lima', nombre: 'Lima', hex: 0xd7ff5f, css: '#d7ff5f', oscuro: '#3c4b15' },
  { id: 'lila', nombre: 'Lila', hex: 0xc49bff, css: '#c49bff', oscuro: '#352358' },
  { id: 'oro', nombre: 'Oro', hex: 0xffc857, css: '#ffc857', oscuro: '#513a12' },
];

export const MEJORAS = [
  {
    id: 'boquilla', nombre: 'Boquilla turbo', icono: 'boquilla', tag: 'POTENCIA', color: '#d7ff5f',
    desc: 'Más caudal de succión por cada pasada. La base de toda buena aspiradora lunar.',
    base: 45, growth: 1.40,
    fmt: (l) => `Potencia ×${(1 + 0.16 * l).toFixed(2)}`,
  },
  {
    id: 'cepillo', nombre: 'Cepillo orbital', icono: 'cepillo', tag: 'COBERTURA', color: '#6ef3c5',
    desc: 'Ensancha el círculo de aspiración para barrer zonas más grandes de una sola vez.',
    base: 50, growth: 1.40,
    fmt: (l) => `Radio +${Math.round(7.5 * l)}%`,
  },
  {
    id: 'botas', nombre: 'Botas gravitatorias', icono: 'botas', tag: 'MOVILIDAD', color: '#62c8ff',
    desc: 'Impulso mejorado para recorrer la superficie lunar sin que se te escape ni una mancha.',
    base: 45, growth: 1.40,
    fmt: (l) => `Velocidad ${(4.3 * (1 + 0.075 * l)).toFixed(1)} u/s`,
  },
  {
    id: 'tanque', nombre: 'Manguera extensible', icono: 'manguera', tag: 'ALCANCE', color: '#c49bff',
    desc: 'Aspira desde más lejos. Perfecta para atacar manchas sin tener que acercarte tanto.',
    base: 40, growth: 1.40,
    fmt: (l) => `Alcance ${(4.3 + 0.32 * l).toFixed(1)} u`,
  },
  {
    id: 'iman', nombre: 'Imán estelar', icono: 'iman', tag: 'RECOMPENSA', color: '#ffc857',
    desc: 'Atrae más polvo estelar por cada mota de suciedad aspirada. Tu cartera lo notará.',
    base: 55, growth: 1.40,
    fmt: (l) => `Polvo +${Math.round(14 * l)}%`,
  },
  {
    id: 'nucleo', nombre: 'Núcleo de sobrecarga', icono: 'rayo', tag: 'CRÍTICO', color: '#ff7a6b',
    desc: 'Cada pasada tiene más probabilidad de volverse crítica: aspira el doble y genera más polvo.',
    base: 65, growth: 1.40,
    fmt: (l) => `Crítico ${Math.round(5.5 * l)}%`,
  },
];

export function costoMejora(id, nivel) {
  const m = MEJORAS.find((x) => x.id === id);
  if (!m) return Infinity;
  return Math.round((m.base * Math.pow(m.growth, nivel)) / 5) * 5;
}

export function statsDesdeMejoras(mejoras) {
  const l = (id) => Math.max(0, Math.min(10, Number(mejoras?.[id]) || 0));
  return {
    potencia: 1 + 0.16 * l('boquilla'),
    radio: 0.085 * (1 + 0.075 * l('cepillo')),
    velocidad: 4.3 * (1 + 0.075 * l('botas')),
    alcance: 4.3 + 0.32 * l('tanque'),
    iman: 1 + 0.14 * l('iman'),
    critico: 0.055 * l('nucleo'),
    magnetoRadio: 1.6 + 0.3 * l('iman'),
  };
}

export const SECTORES = [
  {
    id: 1, nombre: 'Mar de la Tranquilidad', corto: 'Tranquilidad', dificultad: 'Fácil', estrellas: 1,
    suciedad: 93, objetivo: 55, recompensa: 300, evento: 'ninguno', eventoIntervalo: 0,
    eventoLabel: 'Cielo despejado', eventoIcono: 'luna',
    desc: 'Donde el Apolo 11 hizo historia. Un lugar tranquilo para estrenar tu boquilla y aprender a moverte por la superficie.',
    eventoDesc: 'Cielo despejado. Tómate tu tiempo para explorar y practicar.',
    colorA: '#36165f', colorB: '#34e3a0', acento: '#d7ff5f', semilla: 1107,
  },
  {
    id: 2, nombre: 'Cráter Copérnico', corto: 'Copérnico', dificultad: 'Normal', estrellas: 2,
    suciedad: 95.5, objetivo: 64, recompensa: 450, evento: 'meteoros', eventoIntervalo: 26, eventoCount: 3, eventoRadio: [0.08, 0.13],
    eventoLabel: 'Lluvia de polvo', eventoIcono: 'meteoro',
    desc: 'Un cráter enorme y muy castigado. El polvo no deja de caer del cielo, así que no te duermas en los laureles.',
    eventoDesc: 'Cada 26 s caen 3 meteoritos de polvo que vuelven a ensuciar la zona. Recupera terreno perdido.',
    colorA: '#3d1d6e', colorB: '#ffe14d', acento: '#ffc857', semilla: 2291,
  },
  {
    id: 3, nombre: 'Polo Sur Lunar', corto: 'Polo Sur', dificultad: 'Normal', estrellas: 2,
    suciedad: 96.5, objetivo: 72, recompensa: 600, evento: 'hielo', dureza: 1.28,
    eventoLabel: 'Hielo cuántico', eventoIcono: 'hielo',
    desc: 'Sombras eternas y hielo atrapado en cada cráter. La escarcha cósmica se agarra al regolito con fuerza.',
    eventoDesc: 'El hielo vuelve la suciedad más resistente: tu boquilla aspira un 22 % más despacio. Mejora la potencia.',
    colorA: '#16356f', colorB: '#7fe9ff', acento: '#62c8ff', semilla: 3413,
  },
  {
    id: 4, nombre: 'Mar de las Lluvias', corto: 'Las Lluvias', dificultad: 'Difícil', estrellas: 3,
    suciedad: 97.2, objetivo: 79, recompensa: 800, evento: 'blobs', eventoIntervalo: 17, eventoCount: 3,
    eventoLabel: 'Manchas errantes', eventoIcono: 'mancha',
    desc: 'Antiguos mares de lava cubiertos por una gelatina cósmica que parece tener vida propia. Y la tiene.',
    eventoDesc: 'Tres manchas errantes se deslizan y dejan rastro de suciedad. Persíguelas y aspíralas para ganar 80 de polvo extra; reaparecen a los 20 s.',
    colorA: '#5a1452', colorB: '#ff8a5c', acento: '#ff7a6b', semilla: 4529,
  },
  {
    id: 5, nombre: 'Cuenca Aitken', corto: 'Aitken', dificultad: 'Difícil', estrellas: 3,
    suciedad: 98, objetivo: 85, recompensa: 1050, evento: 'tormenta', eventoIntervalo: 15, eventoCount: 4, eventoRadio: [0.09, 0.15],
    eventoLabel: 'Tormenta de meteoros', eventoIcono: 'meteoro',
    desc: 'La cuenca más profunda de la Luna sufre una tormenta interminable. Aquí se separa a los aficionados de los profesionales.',
    eventoDesc: 'Cada 15 s impactan 4 meteoritos de polvo. Mantén el ritmo y prioriza las zonas más densas.',
    colorA: '#0d3a46', colorB: '#8dff6a', acento: '#6ef3c5', semilla: 5647,
  },
  {
    id: 6, nombre: 'El Núcleo de la Luna', corto: 'El Núcleo', dificultad: 'Épico', estrellas: 4,
    suciedad: 98.4, objetivo: 88, recompensa: 1600, evento: 'jefe', eventoIntervalo: 17,
    eventoLabel: 'La Gran Mancha', eventoIcono: 'calavera',
    desc: 'Algo enorme palpita en el corazón selenita. La Gran Mancha ha brotado y no piensa rendirse sin luchar.',
    eventoDesc: 'Aspira el núcleo morado para reducir su salud mientras limpias la superficie. Cada 17 s lanza tentáculos de suciedad. El sector termina cuando la Gran Mancha cae y alcanzas el 88 % de pureza.',
    jefeVida: 5200, jefeRadio: 0.30,
    colorA: '#2a0b3d', colorB: '#ff4fa3', acento: '#ff7a6b', semilla: 6803,
  },
];

export const EVENTOS_INFO = {
  ninguno: { label: 'Sin anomalías', icono: 'luna' },
  meteoros: { label: 'Lluvia de polvo', icono: 'meteoro' },
  hielo: { label: 'Hielo cuántico', icono: 'hielo' },
  blobs: { label: 'Manchas errantes', icono: 'mancha' },
  tormenta: { label: 'Tormenta de polvo', icono: 'meteoro' },
  jefe: { label: 'La Gran Mancha', icono: 'calavera' },
};

export const LOGROS = [
  { id: 'primer_barrido', nombre: 'Primer barrido', icono: 'escoba', desc: 'Limpia un 1 % acumulado de superficie lunar.', meta: (s) => 1, valor: (s) => s.stats.limpiado, unidad: '%' },
  { id: 'mano_firme', nombre: 'Mano firme', icono: 'fuego', desc: 'Alcanza un combo ×2,0 sin soltar la boquilla.', meta: () => 50, valor: (s) => s.stats.comboMax, unidad: '' },
  { id: 'polvo_1000', nombre: 'Buscador de estrellas', icono: 'polvo', desc: 'Acumula 1.000 de polvo estelar.', meta: () => 1000, valor: (s) => s.stats.ganado, unidad: '' },
  { id: 'polvo_10000', nombre: 'Magnate galáctico', icono: 'crown', desc: 'Acumula 10.000 de polvo estelar.', meta: () => 10000, valor: (s) => s.stats.ganado, unidad: '' },
  { id: 'mejoras_10', nombre: 'Manitas', icono: 'llave', desc: 'Compra 10 niveles de mejora en el laboratorio.', meta: () => 10, valor: (s) => s.stats.compras, unidad: '' },
  { id: 'mejoras_30', nombre: 'Ingeniero jefe', icono: 'engranaje', desc: 'Compra 30 niveles de mejora.', meta: () => 30, valor: (s) => s.stats.compras, unidad: '' },
  { id: 'sector_1', nombre: 'Primera huella', icono: 'bandera', desc: 'Completa tu primer sector lunar.', meta: () => 1, valor: (s) => s.stats.sectores, unidad: '' },
  { id: 'media_luna', nombre: 'Media Luna', icono: 'luna', desc: 'Completa 3 sectores de la campaña.', meta: () => 3, valor: (s) => s.stats.sectores, unidad: '' },
  { id: 'cazador', nombre: 'Cazador de manchas', icono: 'mancha', desc: 'Disuelve 10 manchas errantes entre todas tus partidas.', meta: () => 10, valor: (s) => s.stats.blobs, unidad: '' },
  { id: 'jefe', nombre: 'Corazón valiente', icono: 'calavera', desc: 'Derrota a La Gran Mancha del Núcleo.', meta: () => 1, valor: (s) => s.stats.jefes, unidad: '' },
  { id: 'luna_radiante', nombre: 'Luna radiante', icono: 'destello', desc: 'Completa los 6 sectores de la campaña.', meta: () => 6, valor: (s) => s.stats.sectores, unidad: '' },
  { id: 'impecable', nombre: 'Impecable', icono: 'brillo', desc: 'Limpia un sector hasta el 100 % en modo libre.', meta: () => 1, valor: (s) => s.stats.libre100, unidad: '' },
  { id: 'cooperativo', nombre: 'Misión en equipo', icono: 'users', desc: 'Juega una partida con dos o más astronautas.', meta: () => 1, valor: (s) => s.stats.coop, unidad: '' },
  { id: 'maratoniano', nombre: 'Maratoniano', icono: 'reloj', desc: 'Acumula 15 minutos de limpieza lunar.', meta: () => 15, valor: (s) => Math.floor((s.stats.tiempo || 0) / 60), unidad: ' min' },
  { id: 'optimizador', nombre: 'Optimizador', icono: 'rayo', desc: 'Lleva una mejora al nivel máximo (10).', meta: () => 1, valor: (s) => Math.max(0, ...Object.values(s.mejoras || { 0: 0 }).map((n) => (n >= 10 ? 1 : 0))), unidad: '' },
  { id: 'prestigio', nombre: 'Renacido', icono: 'infinito', desc: 'Renace una vez para empezar una nueva campaña.', meta: () => 1, valor: (s) => s.prestigio || 0, unidad: '' },
];

export function guardadoInicial() {
  return {
    version: 1,
    nombre: 'Astronauta',
    color: 0,
    polvo: 0,
    mejoras: { boquilla: 0, cepillo: 0, botas: 0, tanque: 0, iman: 0, nucleo: 0 },
    sectorMax: 0,
    completados: [false, false, false, false, false, false],
    stats: {
      limpiado: 0, ganado: 0, tiempo: 0, comboMax: 0, sectores: 0, jefes: 0,
      blobs: 0, compras: 0, coop: 0, libre100: 0, partidas: 0,
    },
    logros: [],
    prestigio: 0,
    sonido: true,
    tutorialVisto: false,
  };
}

export function cargarGuardado() {
  const base = guardadoInicial();
  try {
    const raw = JSON.parse(localStorage.getItem(CLAVE_GUARDADO) || 'null');
    if (!raw || typeof raw !== 'object') return base;
    const s = { ...base, ...raw };
    s.mejoras = { ...base.mejoras, ...(raw.mejoras || {}) };
    for (const k of Object.keys(s.mejoras)) s.mejoras[k] = Math.max(0, Math.min(10, Number(s.mejoras[k]) || 0));
    s.stats = { ...base.stats, ...(raw.stats || {}) };
    s.completados = Array.from({ length: 6 }, (_, i) => Boolean(raw.completados?.[i]));
    s.logros = Array.isArray(raw.logros) ? raw.logros.filter((x) => LOGROS.some((l) => l.id === x)) : [];
    s.sectorMax = Math.max(0, Math.min(5, Number(raw.sectorMax) || 0));
    s.polvo = Math.max(0, Math.floor(Number(raw.polvo) || 0));
    s.color = Math.max(0, Math.min(COLORES.length - 1, Number(raw.color) || 0));
    s.prestigio = Math.max(0, Math.floor(Number(raw.prestigio) || 0));
    s.nombre = String(raw.nombre || 'Astronauta').slice(0, 16);
    s.sonido = raw.sonido !== false;
    return s;
  } catch {
    return base;
  }
}

export function guardarPartida(save) {
  try {
    localStorage.setItem(CLAVE_GUARDADO, JSON.stringify(save));
  } catch {
    /* almacenamiento no disponible */
  }
}

export function textoAyudaRapida(sector) {
  return `${sector.nombre}: limpia el ${sector.objetivo} % de la superficie. ${sector.eventoDesc}`;
}
