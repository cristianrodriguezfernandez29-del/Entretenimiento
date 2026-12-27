// LUNARIA · Mundo 3D: Luna, cielo, Tierra, base lunar, astronautas, jefe y partículas
import * as THREE from '../vendor/three.module.js';
import { RADIO_LUNA } from './config.js';
import {
  crearTexturasLuna, crearTexturaTierra, crearTexturaResplandor, crearTexturaEtiqueta,
  normalizar3, clamp, lerp, mulberry32,
} from './textures.js';

const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m1 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _c1 = new THREE.Color();

export function baseTangente(up) {
  const ref = Math.abs(up.y) < 0.94 ? _v1.set(0, 1, 0) : _v1.set(1, 0, 0);
  const este = new THREE.Vector3().crossVectors(ref, up).normalize();
  const norte = new THREE.Vector3().crossVectors(up, este).normalize();
  return { este, norte };
}

export function dirDesdeBase(baseArr, esteDesp, norteDesp) {
  const up = new THREE.Vector3(...baseArr).normalize();
  const { este, norte } = baseTangente(up);
  return up.multiplyScalar(RADIO_LUNA).addScaledVector(este, esteDesp).addScaledVector(norte, norteDesp).normalize().toArray();
}

export class Mundo {
  constructor(canvas) {
    this.canvas = canvas;
    this.ancho = window.innerWidth;
    this.alto = window.innerHeight;
    this.modo = 'inicio';
    this.tiempo = 0;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(this.ancho, this.alto, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.escena = new THREE.Scene();
    this.escena.background = new THREE.Color(0x040711);
    this.camara = new THREE.PerspectiveCamera(42, this.ancho / this.alto, 0.1, 2500);
    this.camaraInicio = new THREE.Vector3(-5, 12, 33);
    this.objetivoInicio = new THREE.Vector3(-5.4, 1.0, 0);

    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.texturas = crearTexturasLuna(this.maxAniso);
    this.texturaTierra = crearTexturaTierra(this.maxAniso);
    this.texturaGlow = crearTexturaResplandor();

    this._crearCielo();
    this._crearLuces();
    this._crearLuna();
    this._crearTierra();
    this._crearBaseLunar();
    this._crearRetícula();
    this.particulas = new Particulas(this.escena, this.texturaGlow, 460);
    this._crearJefeYManchas();
    this._crearPolvoAmbiental();

    this.rigs = new Map();
    this.paleta = {
      actualA: new THREE.Color('#36165f'), actualB: new THREE.Color('#34e3a0'), acento: new THREE.Color('#d7ff5f'),
      objetivoA: new THREE.Color('#36165f'), objetivoB: new THREE.Color('#34e3a0'), objetivoAcento: new THREE.Color('#d7ff5f'),
    };
  }

  // -------------------------------------------------------------------------
  // Cielo, luces y astros
  // -------------------------------------------------------------------------
  _crearCielo() {
    const geo = new THREE.SphereGeometry(900, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTiempo: { value: 0 } },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uTiempo;
        varying vec3 vDir;
        float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise(vec3 x) {
          vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                         mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                         mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p) {
          float v = 0.0; float a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
          return v;
        }
        void main() {
          vec3 d = normalize(vDir);
          float n1 = fbm(d * 2.1 + vec3(0.0, 0.0, uTiempo * 0.004));
          float n2 = fbm(d * 4.6 + vec3(5.0, 1.0, 2.0));
          vec3 base = mix(vec3(0.010, 0.016, 0.048), vec3(0.028, 0.026, 0.105), smoothstep(-0.6, 0.8, d.y));
          vec3 col = mix(base, vec3(0.135, 0.060, 0.270), smoothstep(0.42, 0.82, n1) * 0.62);
          col = mix(col, vec3(0.035, 0.200, 0.235), smoothstep(0.52, 0.86, n2) * 0.42);
          float banda = pow(max(0.0, 1.0 - abs(d.y + 0.15) * 1.5), 3.0);
          col += vec3(0.10, 0.05, 0.18) * banda * (0.35 + 0.65 * n1);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.cielo = new THREE.Mesh(geo, mat);
    this.cielo.frustumCulled = false;
    this.escena.add(this.cielo);

    // Estrellas en dos capas
    const rng = mulberry32(7741);
    const coloresEstrella = [0xffffff, 0xcfe2ff, 0xa8c4ff, 0xffe7c2, 0xffc7e8, 0xbff7ff];
    const crearCapa = (n, radioMin, radioMax, tam, opacidad) => {
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const z = rng() * 2 - 1, phi = rng() * Math.PI * 2, r = Math.sqrt(Math.max(0, 1 - z * z));
        const d = radioMin + rng() * (radioMax - radioMin);
        pos[i * 3] = r * Math.cos(phi) * d; pos[i * 3 + 1] = z * d; pos[i * 3 + 2] = r * Math.sin(phi) * d;
        _c1.setHex(coloresEstrella[Math.floor(rng() * coloresEstrella.length)]);
        col[i * 3] = _c1.r; col[i * 3 + 1] = _c1.g; col[i * 3 + 2] = _c1.b;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({ size: tam, map: this.texturaGlow, vertexColors: true, transparent: true, opacity: opacidad, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
      const p = new THREE.Points(g, m);
      p.frustumCulled = false;
      this.escena.add(p);
      return p;
    };
    this.estrellas1 = crearCapa(2400, 320, 760, 2.4, 0.85);
    this.estrellas2 = crearCapa(160, 300, 700, 6.5, 0.9);

    // Nebulosas suaves de fondo
    const nebulosas = [
      { pos: [-220, 90, -520], color: 0x5b2bb8, escala: 340, op: 0.23 },
      { pos: [260, 140, -480], color: 0x0f7c96, escala: 300, op: 0.19 },
      { pos: [-300, -140, -420], color: 0x9c2f80, escala: 260, op: 0.14 },
      { pos: [120, -180, -560], color: 0x2b49c8, escala: 360, op: 0.16 },
    ];
    for (const n of nebulosas) {
      const mat = new THREE.SpriteMaterial({ map: this.texturaGlow, color: n.color, transparent: true, opacity: n.op, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(...n.pos);
      sp.scale.setScalar(n.escala);
      this.escena.add(sp);
    }
  }

  _crearLuces() {
    this.escena.add(new THREE.HemisphereLight(0x9bb9ff, 0x241b3d, 0.85));
    this.escena.add(new THREE.AmbientLight(0x6f7cb8, 0.28));
    const sol = new THREE.DirectionalLight(0xfff3df, 2.7);
    sol.position.set(38, 56, 34);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.camera.left = -15; sol.shadow.camera.right = 15;
    sol.shadow.camera.top = 15; sol.shadow.camera.bottom = -15;
    sol.shadow.camera.near = 20; sol.shadow.camera.far = 120;
    sol.shadow.bias = -0.0008;
    sol.shadow.normalBias = 0.035;
    this.escena.add(sol);
    this.sol = sol;
    // Resplandor del sol
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0xfff0cf, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.copy(sol.position).normalize().multiplyScalar(760);
    sp.scale.setScalar(170);
    this.escena.add(sp);
  }

  _crearLuna() {
    this.lunaGrupo = new THREE.Group();
    this.escena.add(this.lunaGrupo);

    const geo = new THREE.SphereGeometry(RADIO_LUNA, 144, 96);
    const mat = new THREE.MeshStandardMaterial({
      map: this.texturas.map, normalMap: this.texturas.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.96, metalness: 0.0,
    });
    this.luna = new THREE.Mesh(geo, mat);
    this.luna.receiveShadow = true;
    this.luna.castShadow = true;
    this.lunaGrupo.add(this.luna);

    // Capa de suciedad (shader con máscara dinámica)
    this.datosMascara = new Uint8Array(256 * 128).fill(255);
    this.texturaMascara = new THREE.DataTexture(this.datosMascara, 256, 128, THREE.RedFormat, THREE.UnsignedByteType);
    this.texturaMascara.wrapS = THREE.RepeatWrapping;
    this.texturaMascara.wrapT = THREE.ClampToEdgeWrapping;
    this.texturaMascara.magFilter = THREE.LinearFilter;
    this.texturaMascara.minFilter = THREE.LinearFilter;
    this.texturaMascara.generateMipmaps = false;
    this.texturaMascara.unpackAlignment = 1;
    this.texturaMascara.needsUpdate = true;

    this.uniformesSucio = {
      uMascara: { value: this.texturaMascara },
      uTiempo: { value: 0 },
      uColorA: { value: new THREE.Color('#36165f') },
      uColorB: { value: new THREE.Color('#34e3a0') },
      uOpacidad: { value: 1 },
    };
    const matSucio = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniformesSucio,
      vertexShader: `
        varying vec2 vUv; varying vec3 vDir; varying vec3 vNormalM; varying vec3 vPosM;
        void main() {
          vUv = uv;
          vDir = normalize(position);
          vec4 mundo = modelMatrix * vec4(position, 1.0);
          vPosM = mundo.xyz;
          vNormalM = normalize(mat3(modelMatrix) * normalize(position));
          gl_Position = projectionMatrix * viewMatrix * mundo;
        }`,
      fragmentShader: `
        uniform sampler2D uMascara; uniform float uTiempo; uniform vec3 uColorA; uniform vec3 uColorB; uniform float uOpacidad;
        varying vec2 vUv; varying vec3 vDir; varying vec3 vNormalM; varying vec3 vPosM;
        float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float noise(vec3 x) {
          vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 3; i++) { v += a * noise(p); p = p * 2.07 + vec3(3.1, 7.7, 1.3); a *= 0.5; } return v; }
        void main() {
          float m = texture2D(uMascara, vUv).r;
          if (m < 0.004) discard;
          float n = fbm(vDir * 6.5 + vec3(0.0, uTiempo * 0.022, 0.0));
          float n2 = fbm(vDir * 20.0 + vec3(uTiempo * 0.018, 0.0, 4.0));
          float campo = m + (n - 0.5) * 0.52 + (n2 - 0.5) * 0.14;
          float alfa = smoothstep(0.3, 0.56, campo);
          if (alfa < 0.01) discard;
          // Cuerpo del polvo estelar: tono profundo con vetas del color del sector
          float mezcla = smoothstep(0.28, 0.82, n * 0.78 + n2 * 0.34);
          vec3 profundo = uColorA * 0.62;
          vec3 medio = mix(uColorA, uColorB, 0.42) * 0.86;
          vec3 col = mix(profundo, medio, mezcla);
          float vetas = smoothstep(0.5, 0.7, fbm(vDir * 10.0 + vec3(0.0, uTiempo * 0.03, 3.7)));
          col += uColorB * vetas * (0.16 + 0.22 * m);
          // Motas de polvo estelar brillantes
          vec3 p = vDir * 46.0;
          vec3 ip = floor(p);
          vec3 fp = fract(p) - 0.5;
          float h = hash(ip);
          float destello = smoothstep(0.075, 0.0, length(fp)) * step(0.78, h) * smoothstep(0.35, 0.8, m);
          col += mix(uColorB, vec3(1.0), 0.55) * destello * 1.35;
          // Burbujas tenues
          float burbujas = smoothstep(0.7, 0.9, sin(vDir.x * 38.0 + uTiempo * 0.8) * sin(vDir.y * 34.0 - uTiempo * 0.55) * sin(vDir.z * 30.0 + uTiempo * 0.35) * 0.5 + 0.5);
          col += uColorB * burbujas * 0.16;
          // Borde luminoso del polvo
          float borde = smoothstep(0.32, 0.54, campo) * (1.0 - smoothstep(0.56, 0.86, campo));
          col += uColorB * borde * 0.32;
          // Brillo suave
          vec3 V = normalize(cameraPosition - vPosM);
          vec3 N = normalize(vNormalM);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
          vec3 H = normalize(V + normalize(vec3(0.45, 0.65, 0.55)));
          float spec = pow(max(dot(N, H), 0.0), 42.0);
          col += vec3(0.82, 0.9, 1.0) * spec * 0.32 + uColorB * fres * 0.22;
          gl_FragColor = vec4(col, alfa * 0.95 * uOpacidad);
        }`,
    });
    this.sucio = new THREE.Mesh(new THREE.SphereGeometry(RADIO_LUNA + 0.035, 144, 96), matSucio);
    this.sucio.renderOrder = 2;
    this.lunaGrupo.add(this.sucio);

    // Polvo estelar flotante alrededor de la Luna
    const rng = mulberry32(555);
    const n = 360;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const z = rng() * 2 - 1, phi = rng() * Math.PI * 2, r = Math.sqrt(Math.max(0, 1 - z * z));
      const d = RADIO_LUNA + 0.7 + Math.pow(rng(), 1.6) * 4.2;
      pos[i * 3] = r * Math.cos(phi) * d; pos[i * 3 + 1] = z * d; pos[i * 3 + 2] = r * Math.sin(phi) * d;
      _c1.setHex(rng() > 0.4 ? 0xffe08a : 0x9fd8ff);
      col[i * 3] = _c1.r; col[i * 3 + 1] = _c1.g; col[i * 3 + 2] = _c1.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.polvoAmbiental = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.2, map: this.texturaGlow, vertexColors: true, transparent: true, opacity: 0.65, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
    this.lunaGrupo.add(this.polvoAmbiental);
  }

  _crearTierra() {
    const geo = new THREE.SphereGeometry(18, 48, 32);
    const mat = new THREE.MeshStandardMaterial({ map: this.texturaTierra, roughness: 0.85, metalness: 0.0, emissive: 0x0a1e42, emissiveIntensity: 0.35 });
    this.tierra = new THREE.Mesh(geo, mat);
    this.tierra.position.set(32, 45, -125);
    this.tierra.rotation.z = -0.35;
    this.escena.add(this.tierra);
    // Halito atmosférico
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0x4e9cff, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.copy(this.tierra.position);
    halo.scale.setScalar(56);
    this.escena.add(halo);
    this.tierraHalo = halo;
  }

  _crearBaseLunar() {
    const dir = new THREE.Vector3(...normalizar3([-0.43, 0.46, 0.77]));
    const { este, norte } = baseTangente(dir);
    const base = new THREE.Group();
    base.position.copy(dir).multiplyScalar(RADIO_LUNA + 0.01);
    base.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(este, dir, norte));
    this.lunaGrupo.add(base);
    this.baseLunar = base;

    const matBlanco = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.5, metalness: 0.25 });
    const matGris = new THREE.MeshStandardMaterial({ color: 0x8d99ad, roughness: 0.45, metalness: 0.5 });
    const matOscuro = new THREE.MeshStandardMaterial({ color: 0x18233a, roughness: 0.35, metalness: 0.55 });
    const matAzul = new THREE.MeshStandardMaterial({ color: 0x1d4dd8, roughness: 0.25, metalness: 0.55, emissive: 0x0a2270, emissiveIntensity: 0.6 });
    const matLuz = new THREE.MeshBasicMaterial({ color: 0xaef3ff });
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = true; m.receiveShadow = true;
      base.add(m); return m;
    };
    // Plataforma
    add(new THREE.CylinderGeometry(1.15, 1.28, 0.14, 28), matGris, 0, 0.06, 0);
    // Cúpula principal
    const cupula = new THREE.Mesh(new THREE.SphereGeometry(0.72, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), matBlanco);
    cupula.position.set(0, 0.14, 0); cupula.castShadow = true; cupula.receiveShadow = true; base.add(cupula);
    // Módulo cilíndrico
    add(new THREE.CylinderGeometry(0.34, 0.34, 0.8, 18), matBlanco, 0.76, 0.45, -0.16, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 18), matGris, 0.43, 0.45, -0.16, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 18), matGris, 1.1, 0.45, -0.16, 0, 0, Math.PI / 2);
    // Puerta y ventanas
    add(new THREE.BoxGeometry(0.3, 0.46, 0.08), matOscuro, -0.15, 0.39, 0.64, -0.25, 0, 0);
    add(new THREE.BoxGeometry(0.24, 0.08, 0.05), matLuz, -0.15, 0.64, 0.69, -0.25, 0, 0);
    for (const [x, z, ry] of [[0.28, 0.54, 0.5], [-0.5, 0.42, -0.85], [0.78, 0.16, 1.57]]) {
      add(new THREE.BoxGeometry(0.2, 0.14, 0.05), matOscuro, x, 0.52, z, 0, ry, 0);
      const v = add(new THREE.BoxGeometry(0.14, 0.085, 0.03), matLuz, x, 0.52, z + 0.015, 0, ry, 0);
      v.position.add(_v1.set(Math.sin(ry) * 0.02, 0, Math.cos(ry) * 0.02));
    }
    // Paneles solares
    for (const lado of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), matGris, lado * 0.95, 0.42, -0.62, 0, 0, lado * 0.5);
      add(new THREE.BoxGeometry(0.9, 0.045, 0.5), matAzul, lado * 1.36, 0.76, -0.82, 0.25, lado * 0.35, lado * 0.22);
      add(new THREE.BoxGeometry(0.72, 0.02, 0.38), matOscuro, lado * 1.36, 0.69, -0.84, 0.25, lado * 0.35, lado * 0.22);
    }
    // Antena con baliza
    add(new THREE.CylinderGeometry(0.025, 0.04, 1.1, 8), matGris, -0.5, 0.95, -0.32, 0.08, 0, -0.12);
    add(new THREE.SphereGeometry(0.08, 12, 10), matLuz, -0.57, 1.52, -0.36);
    const baliza = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0xff5d6c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    baliza.position.set(-0.57, 1.56, -0.36); baliza.scale.setScalar(0.8); base.add(baliza);
    this.balizaBase = baliza;
    // Farolillo
    const luz = new THREE.PointLight(0x8fe6ff, 14, 6, 2);
    luz.position.set(-0.15, 0.92, 0.82);
    base.add(luz);
    this.luzBase = luz;
    // Cajas y tanques
    add(new THREE.BoxGeometry(0.28, 0.24, 0.28), matGris, -0.95, 0.25, 0.35, 0, 0.4, 0);
    add(new THREE.BoxGeometry(0.2, 0.18, 0.2), matBlanco, -0.78, 0.22, 0.62, 0, -0.2, 0);
    add(new THREE.CylinderGeometry(0.14, 0.14, 0.36, 14), matBlanco, 0.05, 0.32, -0.85);
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 14), matGris, 0.05, 0.52, -0.85);
  }

  _crearRetícula() {
    const geo = new THREE.TorusGeometry(1, 0.035, 8, 56);
    const mat = new THREE.MeshBasicMaterial({ color: 0xe8fff6, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending });
    this.reticula = new THREE.Mesh(geo, mat);
    this.reticula.renderOrder = 20;
    this.reticula.visible = false;
    this.reticula.frustumCulled = false;
    this.escena.add(this.reticula);
    this.reticulaPunto = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.reticulaPunto.scale.setScalar(0.38);
    this.reticulaPunto.renderOrder = 21;
    this.reticulaPunto.visible = false;
    this.escena.add(this.reticulaPunto);
  }

  _crearJefeYManchas() {
    this.materialMoco = new THREE.MeshStandardMaterial({ color: 0x7a1fd0, emissive: 0xb23dff, emissiveIntensity: 1.05, roughness: 0.25, metalness: 0.12, flatShading: true });
    this.materialMocoOscuro = new THREE.MeshStandardMaterial({ color: 0x3a0c6b, emissive: 0x5a16a8, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.15, flatShading: true });
    this.matGlowMoco = new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0x34e3a0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });

    // Jefe: La Gran Mancha
    const raiz = new THREE.Group();
    const anim = new THREE.Group();
    raiz.add(anim);
    const piezas = [];
    const pieza = (r, det, x, y, z, mat = this.materialMoco) => {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, det), mat);
      m.position.set(x, y, z); m.castShadow = true; anim.add(m); piezas.push({ m, base: new THREE.Vector3(x, y, z), fase: Math.random() * 6.28, r });
      return m;
    };
    pieza(0.95, 2, 0, 0.25, 0, this.materialMocoOscuro);
    pieza(0.72, 1, 0.78, 0.12, 0.25);
    pieza(0.62, 1, -0.72, 0.2, 0.32);
    pieza(0.58, 1, 0.1, 0.35, -0.78);
    pieza(0.52, 1, 0.12, 0.95, 0.18);
    pieza(0.42, 1, -0.45, 0.8, -0.3);
    pieza(0.36, 1, 0.62, 0.62, 0.55);
    pieza(0.3, 1, -0.15, 1.32, -0.05);
    // Ojos malignos
    const matOjo = new THREE.MeshBasicMaterial({ color: 0xfff3a8 });
    for (const x of [-0.3, 0.36]) {
      const ojo = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), matOjo);
      ojo.position.set(x, 0.42, 0.83);
      anim.add(ojo);
    }
    const luz = new THREE.PointLight(0xff4fa3, 45, 9, 2);
    luz.position.set(0, 0.8, 0.6);
    raiz.add(luz);
    const glow = new THREE.Sprite(this.matGlowMoco);
    glow.position.set(0, 0.5, 0);
    glow.scale.setScalar(5.5);
    raiz.add(glow);
    raiz.visible = false;
    this.escena.add(raiz);
    this.jefe = { raiz, anim, piezas, luz, glow, salud: 1, activo: false };

    // Manchas errantes (3)
    this.manchas = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const animM = new THREE.Group();
      g.add(animM);
      const a = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), this.materialMoco); a.position.set(0, 0.2, 0); animM.add(a);
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), this.materialMocoOscuro); b.position.set(0.27, 0.12, 0.12); animM.add(b);
      const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.18, 1), this.materialMoco); c.position.set(-0.22, 0.14, -0.16); animM.add(c);
      const glowM = new THREE.Sprite(this.matGlowMoco);
      glowM.position.set(0, 0.15, 0); glowM.scale.setScalar(1.7);
      g.add(glowM);
      g.visible = false;
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.escena.add(g);
      this.manchas.push({ grupo: g, anim: animM, fase: i * 2.1 });
    }
  }

  _crearPolvoAmbiental() {}

  // -------------------------------------------------------------------------
  // Paleta y máscara
  // -------------------------------------------------------------------------
  setSectorVisual(sector) {
    this.paleta.objetivoA.set(sector.colorA);
    this.paleta.objetivoB.set(sector.colorB);
    this.paleta.objetivoAcento.set(sector.acento);
    this.materialMoco.color.set(sector.colorA).offsetHSL(0.02, 0.12, 0.12);
    this.materialMoco.emissive.set(sector.colorB);
    this.materialMocoOscuro.color.set(sector.colorA);
    this.materialMocoOscuro.emissive.set(sector.colorB).multiplyScalar(0.55);
    this.matGlowMoco.color.set(sector.colorB);
    this.jefe.luz.color.set(sector.colorB);
  }

  setMascara(mask) {
    this.datosMascara.set(mask);
    this.texturaMascara.needsUpdate = true;
  }

  subirTexturaMascara() {
    this.texturaMascara.needsUpdate = true;
  }

  setReticula(dir, radioAngular, visible, valida = true) {
    this.reticula.visible = visible;
    this.reticulaPunto.visible = visible;
    if (!visible || !dir) return;
    const n = _v1.set(dir[0], dir[1], dir[2]).normalize();
    const pos = _v2.copy(n).multiplyScalar(RADIO_LUNA + 0.09);
    _q1.setFromUnitVectors(Z, n);
    this.reticula.position.copy(pos);
    this.reticula.quaternion.copy(_q1);
    const s = RADIO_LUNA * Math.sin(Math.max(0.02, radioAngular)) + 0.05;
    this.reticula.scale.set(s, s, Math.max(0.6, s * 0.8));
    this.reticula.material.color.set(valida ? 0xeafff4 : 0xff6b6b);
    this.reticula.material.opacity = valida ? 0.95 : 0.8;
    this.reticulaPunto.position.copy(n).multiplyScalar(RADIO_LUNA + 0.12);
    this.reticulaPunto.material.color.set(valida ? 0xeafff4 : 0xff6b6b);
  }

  // -------------------------------------------------------------------------
  // Astronautas
  // -------------------------------------------------------------------------
  crearAstronauta({ nombre, colorHex, colorCss, esLocal = false }) {
    const raiz = new THREE.Group();
    const modelo = new THREE.Group();
    modelo.scale.setScalar(0.84);
    raiz.add(modelo);

    const matBlanco = new THREE.MeshStandardMaterial({ color: 0xf1f3f7, roughness: 0.58, metalness: 0.07 });
    const matGris = new THREE.MeshStandardMaterial({ color: 0x8f9bb0, roughness: 0.5, metalness: 0.32 });
    const matOscuro = new THREE.MeshStandardMaterial({ color: 0x18233a, roughness: 0.42, metalness: 0.45 });
    const matAcento = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.36, metalness: 0.25, emissive: colorHex, emissiveIntensity: 0.34 });
    const matVisor = new THREE.MeshStandardMaterial({ color: 0x06142b, roughness: 0.1, metalness: 0.78, emissive: 0x0c4474, emissiveIntensity: 0.65 });
    const matLuz = new THREE.MeshBasicMaterial({ color: 0xfff5cf });

    const add = (geo, mat, x, y, z, parent = modelo) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = false;
      parent.add(m); return m;
    };

    // Torso y cinturón
    add(new THREE.CapsuleGeometry(0.29, 0.26, 6, 16), matBlanco, 0, 1.0, 0);
    const cinturon = add(new THREE.TorusGeometry(0.278, 0.04, 8, 24), matGris, 0, 0.72, 0);
    cinturon.rotation.x = Math.PI / 2;
    // Panel pectoral
    add(new THREE.BoxGeometry(0.32, 0.22, 0.1), matOscuro, 0, 1.06, 0.27);
    add(new THREE.BoxGeometry(0.19, 0.045, 0.04), matAcento, 0, 1.12, 0.325);
    add(new THREE.SphereGeometry(0.033, 8, 8), matLuz, -0.09, 1.0, 0.327);
    add(new THREE.SphereGeometry(0.033, 8, 8), matAcento, -0.02, 1.0, 0.327);
    add(new THREE.SphereGeometry(0.033, 8, 8), matGris, 0.05, 1.0, 0.327);

    // Mochila y tanques
    add(new THREE.BoxGeometry(0.46, 0.5, 0.24), matBlanco, 0, 1.06, -0.36);
    add(new THREE.BoxGeometry(0.47, 0.085, 0.25), matAcento, 0, 1.14, -0.36);
    for (const x of [-0.13, 0.13]) {
      add(new THREE.CylinderGeometry(0.058, 0.058, 0.32, 12), matGris, x, 0.95, -0.51);
      add(new THREE.CylinderGeometry(0.03, 0.05, 0.07, 10), matOscuro, x, 0.76, -0.51);
    }
    add(new THREE.BoxGeometry(0.25, 0.18, 0.06), matOscuro, 0, 1.04, -0.5);

    // Casco, visor, antena y foco
    add(new THREE.SphereGeometry(0.285, 22, 18), matBlanco, 0, 1.56, 0);
    const visor = add(new THREE.SphereGeometry(0.228, 22, 16), matVisor, 0, 1.565, 0.125);
    visor.scale.set(1.0, 0.78, 0.72);
    const anillo = add(new THREE.TorusGeometry(0.245, 0.045, 8, 22), matGris, 0, 1.34, 0);
    anillo.rotation.x = Math.PI / 2;
    const antena = add(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6), matGris, 0.2, 1.86, -0.06);
    antena.rotation.z = -0.32;
    add(new THREE.SphereGeometry(0.042, 10, 8), matAcento, 0.24, 1.97, -0.06);
    const foco = add(new THREE.CylinderGeometry(0.06, 0.075, 0.08, 12), matGris, 0, 1.72, 0.24);
    foco.rotation.x = Math.PI / 2;
    add(new THREE.SphereGeometry(0.048, 10, 8), matLuz, 0, 1.72, 0.29);
    const focoGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: 0xfff0c4, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    focoGlow.position.set(0, 1.72, 0.33); focoGlow.scale.setScalar(0.55); modelo.add(focoGlow);

    // Hombreras
    for (const x of [-0.35, 0.35]) add(new THREE.SphereGeometry(0.115, 14, 10), matAcento, x, 1.27, 0);

    // Piernas
    const piernas = [];
    for (const lado of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(lado * 0.155, 0.62, 0);
      modelo.add(g);
      add(new THREE.CapsuleGeometry(0.118, 0.2, 6, 12), matBlanco, 0, -0.16, 0, g);
      add(new THREE.BoxGeometry(0.225, 0.16, 0.34), matAcento, 0, -0.37, 0.06, g);
      add(new THREE.BoxGeometry(0.245, 0.055, 0.37), matOscuro, 0, -0.455, 0.06, g);
      piernas.push(g);
    }

    // Brazo izquierdo
    const brazoIzq = new THREE.Group();
    brazoIzq.position.set(-0.37, 1.22, 0);
    brazoIzq.rotation.z = 0.16;
    modelo.add(brazoIzq);
    add(new THREE.CapsuleGeometry(0.095, 0.22, 6, 12), matBlanco, 0, -0.18, 0, brazoIzq);
    add(new THREE.SphereGeometry(0.1, 12, 10), matOscuro, 0, -0.36, 0, brazoIzq);

    // Brazo derecho con boquilla
    const brazoDer = new THREE.Group();
    brazoDer.position.set(0.37, 1.22, 0.02);
    brazoDer.rotation.x = -1.02;
    modelo.add(brazoDer);
    add(new THREE.CapsuleGeometry(0.095, 0.22, 6, 12), matBlanco, 0, -0.18, 0, brazoDer);
    add(new THREE.SphereGeometry(0.105, 12, 10), matOscuro, 0, -0.36, 0, brazoDer);
    add(new THREE.CylinderGeometry(0.05, 0.075, 0.36, 12), matGris, 0, -0.52, 0, brazoDer);
    add(new THREE.CylinderGeometry(0.085, 0.085, 0.1, 12), matAcento, 0, -0.5, 0, brazoDer);
    add(new THREE.CylinderGeometry(0.095, 0.075, 0.1, 12), matOscuro, 0, -0.72, 0, brazoDer);
    const punta = new THREE.Object3D();
    punta.position.set(0, -0.79, 0);
    brazoDer.add(punta);

    // Corazón (objetivo del polvo aspirado)
    const corazon = new THREE.Object3D();
    corazon.position.set(0, 1.05, 0.1);
    modelo.add(corazon);

    // Etiqueta con nombre
    const etiquetaTex = crearTexturaEtiqueta(nombre, colorCss, esLocal);
    const etiqueta = new THREE.Sprite(new THREE.SpriteMaterial({ map: etiquetaTex, transparent: true, depthWrite: false, depthTest: true }));
    etiqueta.position.set(0, 2.28, 0);
    etiqueta.scale.set(2.75, 0.69, 1);
    etiqueta.renderOrder = 10;
    raiz.add(etiqueta);

    // Haz de succión
    const beamMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.04, 1, 10, 1, true), beamMat);
    const beamMat2 = beamMat.clone(); beamMat2.opacity = 0.16;
    const beamGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.09, 1, 10, 1, true), beamMat2);
    const beamLuz = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texturaGlow, color: colorHex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
    for (const m of [beamCore, beamGlow, beamLuz]) { m.visible = false; m.renderOrder = 8; m.frustumCulled = false; this.escena.add(m); }
    beamLuz.scale.setScalar(1.25);

    this.escena.add(raiz);
    const rig = {
      esLocal, nombre, colorHex, colorCss, raiz, modelo, piernas, brazoIzq, brazoDer, punta, corazon, etiqueta,
      beamCore, beamGlow, beamLuz, fase: Math.random() * 6, inclinacion: 0, visible: true, ultimaVel: 0,
    };
    return rig;
  }

  actualizarEtiqueta(rig, nombre, colorCss, esLocal) {
    rig.nombre = nombre; rig.colorCss = colorCss;
    if (rig.etiqueta.material.map) rig.etiqueta.material.map.dispose();
    rig.etiqueta.material.map = crearTexturaEtiqueta(nombre, colorCss, esLocal);
    rig.etiqueta.material.needsUpdate = true;
  }

  eliminarAstronauta(rig) {
    this.escena.remove(rig.raiz);
    for (const m of [rig.beamCore, rig.beamGlow, rig.beamLuz]) this.escena.remove(m);
    rig.etiqueta.material.map?.dispose();
    rig.etiqueta.material.dispose();
    rig.raiz.traverse((o) => {
      if (o.isMesh) {
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose()); else o.material?.dispose?.();
      }
    });
  }

  posicionarAstronauta(rig, dirArr, facingArr, dt, opciones = {}) {
    const { velocidad = 0, limpiando = false, aimDir = null, tiempo = this.tiempo } = opciones;
    const up = _v1.set(dirArr[0], dirArr[1], dirArr[2]).normalize();
    const f = _v2.set(facingArr[0], facingArr[1], facingArr[2]);
    f.addScaledVector(up, -f.dot(up));
    if (f.lengthSq() < 1e-6) {
      const base = baseTangente(up);
      f.copy(base.norte);
    }
    f.normalize();
    const right = _v3.crossVectors(up, f).normalize();
    _m1.makeBasis(right, up, f);
    rig.raiz.quaternion.setFromRotationMatrix(_m1);
    rig.raiz.position.copy(up).multiplyScalar(RADIO_LUNA);

    rig.visible = opciones.visible !== false;
    rig.raiz.visible = rig.visible;

    // Animación de caminar / respirar
    const mov = clamp(velocidad / 4.3, 0, 1.5);
    rig.fase += dt * (3.2 + velocidad * 2.4);
    const balanceo = Math.sin(rig.fase) * 0.72 * Math.min(1, mov);
    rig.piernas[0].rotation.x = balanceo;
    rig.piernas[1].rotation.x = -balanceo;
    rig.brazoIzq.rotation.x = -balanceo * 0.65;
    rig.brazoDer.rotation.x = -1.02 + Math.sin(rig.fase * 2) * 0.045 * mov - (limpiando ? 0.06 : 0) + (limpiando ? Math.sin(tiempo * 34) * 0.025 : 0);
    const bob = Math.abs(Math.sin(rig.fase)) * 0.055 * Math.min(1, mov) + Math.sin(tiempo * 2.0 + rig.fase * 0.02) * 0.018;
    rig.modelo.position.y = -0.13 + bob;
    const inclinar = 0.1 * Math.min(1.2, mov) + (limpiando ? 0.15 : 0);
    rig.inclinacion = lerp(rig.inclinacion, inclinar, 1 - Math.exp(-8 * (dt || 0.016)));
    rig.modelo.rotation.x = rig.inclinacion;

    rig.raiz.updateMatrixWorld(true);

    // Haz de succión
    const activo = limpiando && aimDir;
    for (const m of [rig.beamCore, rig.beamGlow, rig.beamLuz]) m.visible = Boolean(activo);
    if (activo) {
      rig.punta.getWorldPosition(_v1);
      const fin = _v2.set(aimDir[0], aimDir[1], aimDir[2]).normalize().multiplyScalar(RADIO_LUNA + 0.08);
      const delta = _v3.copy(fin).sub(_v1);
      const largo = delta.length();
      _q1.setFromUnitVectors(Y, delta.normalize());
      const medio = _v1.add(fin).multiplyScalar(0.5);
      rig.beamCore.position.copy(medio); rig.beamCore.quaternion.copy(_q1); rig.beamCore.scale.set(1, largo, 1);
      rig.beamGlow.position.copy(medio); rig.beamGlow.quaternion.copy(_q1); rig.beamGlow.scale.set(1.15, largo, 1.15);
      const pulso = 1.0 + Math.sin(tiempo * 24) * 0.22;
      rig.beamCore.material.opacity = 0.48 + Math.sin(tiempo * 30) * 0.12;
      rig.beamLuz.position.copy(fin);
      rig.beamLuz.scale.setScalar(1.15 + Math.sin(tiempo * 20) * 0.22);
      rig.beamLuz.material.opacity = 0.88;
      void pulso;
    }
  }

  // -------------------------------------------------------------------------
  // Jefe y manchas errantes
  // -------------------------------------------------------------------------
  mostrarJefe(dir, activo, salud = 1) {
    this.jefe.activo = activo;
    this.jefe.raiz.visible = activo;
    if (!activo || !dir) return;
    const up = _v1.set(dir[0], dir[1], dir[2]).normalize();
    const { norte, este } = baseTangente(up);
    const mirar = _v2.copy(norte).multiplyScalar(-1).addScaledVector(este, 0.3).normalize();
    _v3.crossVectors(up, mirar);
    _m1.makeBasis(_v3, up, mirar);
    this.jefe.raiz.quaternion.setFromRotationMatrix(_m1);
    this.jefe.raiz.position.copy(up).multiplyScalar(RADIO_LUNA + 0.52);
    this.jefe.salud = salud;
  }

  mostrarManchas(lista) {
    for (let i = 0; i < this.manchas.length; i++) {
      const m = this.manchas[i];
      const est = lista?.[i];
      if (est && est.activo && est.dir) {
        const up = _v1.set(est.dir[0], est.dir[1], est.dir[2]).normalize();
        const { norte } = baseTangente(up);
        m.grupo.visible = true;
        m.grupo.position.copy(up).multiplyScalar(RADIO_LUNA + 0.05);
        _m1.makeBasis(new THREE.Vector3().crossVectors(up, norte), up, norte);
        m.grupo.quaternion.setFromRotationMatrix(_m1);
      } else {
        m.grupo.visible = false;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Cámara y bucle visual
  // -------------------------------------------------------------------------
  actualizarCamaraInicio(t) {
    const w = this.ancho, h = this.alto;
    const movil = w < 900;
    const az = Math.sin(t * 0.11) * 0.14;
    if (movil) {
      const dist = 57;
      const objetivo = _v1.set(0, 8.6, 0);
      const cam = _v2.set(Math.sin(az) * dist, 8.6 + 10 + Math.sin(t * 0.2) * 0.5, Math.cos(az) * dist);
      this.camara.position.copy(cam);
      this.camara.lookAt(objetivo);
    } else {
      const dist = 33.5;
      const objetivo = _v1.set(-5.9, 1.2, 0);
      const cam = _v2.set(-5.9 + Math.sin(az) * dist, 11.6 + Math.sin(t * 0.17) * 0.45, Math.cos(az) * dist);
      this.camara.position.copy(cam);
      this.camara.lookAt(objetivo);
    }
    this.camara.fov = movil ? 44 : 42;
    this.camara.updateProjectionMatrix();
  }

  redimensionar() {
    this.ancho = window.innerWidth;
    this.alto = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(this.ancho, this.alto, false);
    this.camara.aspect = this.ancho / this.alto;
    this.camara.updateProjectionMatrix();
    this.particulas.setEscala(this.alto * this.renderer.getPixelRatio() * 0.5);
  }

  actualizar(dt, t) {
    this.tiempo = t;
    this.cielo.material.uniforms.uTiempo.value = t;
    this.uniformesSucio.uTiempo.value = t;
    // Transición suave de paleta
    const k = 1 - Math.exp(-3.2 * dt);
    this.paleta.actualA.lerp(this.paleta.objetivoA, k);
    this.paleta.actualB.lerp(this.paleta.objetivoB, k);
    this.uniformesSucio.uColorA.value.copy(this.paleta.actualA);
    this.uniformesSucio.uColorB.value.copy(this.paleta.actualB);

    if (this.modo === 'inicio') {
      this.actualizarCamaraInicio(t);
      this.lunaGrupo.rotation.y = Math.sin(t * 0.07) * 0.17 - 0.1;
      this.tierra.rotation.y += dt * 0.035;
    } else {
      this.lunaGrupo.rotation.y = 0;
      this.tierra.rotation.y += dt * 0.02;
    }
    this.estrellas1.rotation.y += dt * 0.004;
    this.estrellas2.rotation.y += dt * 0.003;
    this.polvoAmbiental.rotation.y -= dt * 0.025;
    if (this.balizaBase) {
      const s = 0.72 + 0.28 * Math.sin(t * 5.0);
      this.balizaBase.scale.setScalar(0.6 + s * 0.4);
      this.balizaBase.material.opacity = 0.45 + s * 0.5;
    }
    // Jefe animado
    if (this.jefe.activo) {
      const pulso = 1 + Math.sin(t * 3.1) * 0.045;
      const frac = clamp(this.jefe.salud, 0, 1);
      this.jefe.raiz.scale.setScalar((0.62 + 0.38 * frac) * pulso);
      this.jefe.anim.rotation.y = Math.sin(t * 0.55) * 0.22;
      for (const p of this.jefe.piezas) {
        const s = 1 + Math.sin(t * 4.2 + p.fase) * 0.11;
        p.m.scale.setScalar(s);
        p.m.position.set(p.base.x + Math.sin(t * 1.7 + p.fase) * 0.06, p.base.y + Math.cos(t * 2.1 + p.fase) * 0.08, p.base.z + Math.sin(t * 1.3 + p.fase * 1.4) * 0.06);
      }
      this.materialMoco.emissiveIntensity = 0.95 + Math.sin(t * 5) * 0.25;
      this.jefe.luz.intensity = 38 + Math.sin(t * 6) * 14;
    }
    for (const m of this.manchas) {
      if (m.grupo.visible) {
        m.anim.rotation.y = t * 1.1 + m.fase;
        m.anim.scale.setScalar(1 + Math.sin(t * 5 + m.fase) * 0.09);
      }
    }
    this.particulas.actualizar(dt);
  }

  render() {
    this.renderer.render(this.escena, this.camara);
  }
}

// ---------------------------------------------------------------------------
// Sistema de partículas (sprites aditivos con tamaño por punto)
// ---------------------------------------------------------------------------
class Particulas {
  constructor(escena, textura, max = 400) {
    this.max = max;
    this.items = Array.from({ length: max }, () => ({
      activa: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), vida: 0, vidaMax: 1,
      tam: 0.3, tamFin: 0, color: new THREE.Color(), tipo: 'libre', objetivo: null, velocidad: 0, arrastre: 0.98, giro: 0,
    }));
    this.cursor = 0;
    this.posiciones = new Float32Array(max * 3);
    this.colores = new Float32Array(max * 3);
    this.tamanos = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.posiciones, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.colores, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.tamanos, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMapa: { value: textura }, uEscala: { value: window.innerHeight * 0.5 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; varying vec3 vColor; uniform float uEscala;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * uEscala / max(0.1, -mv.z), 0.0, 140.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uMapa; varying vec3 vColor;
        void main() {
          vec4 t = texture2D(uMapa, gl_PointCoord);
          if (t.a < 0.01) discard;
          gl_FragColor = vec4(vColor * t.rgb, t.a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.puntos = new THREE.Points(g, this.mat);
    this.puntos.frustumCulled = false;
    this.puntos.renderOrder = 7;
    escena.add(this.puntos);
    this.setEscala(window.innerHeight * 0.5);
  }

  setEscala(v) { this.mat.uniforms.uEscala.value = v; }

  _siguiente() {
    for (let k = 0; k < this.max; k++) {
      const i = (this.cursor + k) % this.max;
      if (!this.items[i].activa) { this.cursor = (i + 1) % this.max; return this.items[i]; }
    }
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max; return this.items[i];
  }

  emitir({ pos, vel = [0, 0, 0], vida = 0.8, tam = 0.3, tamFin = 0, color = 0xffffff, tipo = 'libre', objetivo = null, velocidad = 8, arrastre = 0.97 }) {
    const p = this._siguiente();
    p.activa = true; p.pos.copy(pos); p.vel.set(vel[0], vel[1], vel[2]); p.vida = vida; p.vidaMax = vida;
    p.tam = tam; p.tamFin = tamFin; p.color.set(color); p.tipo = tipo; p.objetivo = objetivo; p.velocidad = velocidad; p.arrastre = arrastre;
    p.giro = Math.random() * 6.28;
    return p;
  }

  explosion(pos, normal, colores, cantidad = 24, potencia = 3.2, tam = 0.36, vida = 1.0) {
    const n = normal || new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < cantidad; i++) {
      const dir = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      dir.addScaledVector(n, 0.9).normalize();
      const v = dir.multiplyScalar(potencia * (0.35 + Math.random()));
      this.emitir({
        pos, vel: [v.x, v.y, v.z], vida: vida * (0.6 + Math.random() * 0.8), tam: tam * (0.55 + Math.random() * 0.9), tamFin: 0,
        color: colores[Math.floor(Math.random() * colores.length)], tipo: 'libre', arrastre: 0.965,
      });
    }
  }

  aspiracion(punto, objetivoObj, colores, cantidad = 3) {
    for (let i = 0; i < cantidad; i++) {
      const jitter = new THREE.Vector3((Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.55);
      this.emitir({
        pos: punto.clone().add(jitter),
        vel: [jitter.x * 1.2, jitter.y * 1.2, jitter.z * 1.2],
        vida: 1.35, tam: 0.24 + Math.random() * 0.26, tamFin: 0.05,
        color: colores[Math.floor(Math.random() * colores.length)], tipo: 'iman', objetivo: objetivoObj, velocidad: 9 + Math.random() * 7, arrastre: 0.9,
      });
    }
  }

  actualizar(dt) {
    const pos = this.posiciones, col = this.colores, tam = this.tamanos;
    for (let i = 0; i < this.max; i++) {
      const p = this.items[i];
      if (!p.activa) { tam[i] = 0; continue; }
      p.vida -= dt;
      if (p.vida <= 0) { p.activa = false; tam[i] = 0; continue; }
      if (p.tipo === 'iman' && p.objetivo) {
        p.objetivo.getWorldPosition(_v1);
        _v2.copy(_v1).sub(p.pos);
        const dist = _v2.length();
        if (dist < 0.42) { p.activa = false; tam[i] = 0; continue; }
        _v2.multiplyScalar(1 / Math.max(0.001, dist));
        p.velocidad += 34 * dt;
        _v3.copy(_v2).multiplyScalar(p.velocidad);
        p.vel.lerp(_v3, 1 - Math.exp(-7 * dt));
        p.pos.addScaledVector(p.vel, dt);
      } else {
        p.vel.multiplyScalar(Math.pow(p.arrastre, dt * 60));
        p.pos.addScaledVector(p.vel, dt);
      }
      const frac = clamp(p.vida / p.vidaMax, 0, 1);
      const crecer = 1 - frac;
      const t = lerp(p.tam, p.tamFin, crecer) * Math.min(1, frac * 3.2);
      const o = i * 3;
      pos[o] = p.pos.x; pos[o + 1] = p.pos.y; pos[o + 2] = p.pos.z;
      col[o] = p.color.r; col[o + 1] = p.color.g; col[o + 2] = p.color.b;
      tam[i] = t;
    }
    const g = this.puntos.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}
