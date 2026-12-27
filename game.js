(() => {
'use strict';
const canvas=document.getElementById('scene'),ctx=canvas.getContext('2d');
const $=s=>document.querySelector(s);
const zones=[
 {name:'Mar de la Tranquilidad',count:18,desc:'Tu primera misión. El antiguo módulo lunar dejó más basura que huellas.'},
 {name:'Cráter Copérnico',count:23,desc:'Un cráter profundo lleno de piezas de sondas y chatarra congelada.'},
 {name:'Meseta de Aristarchus',count:28,desc:'Los fragmentos brillan bajo el polvo. Tu aspiradora ya puede con todo.'},
 {name:'Base Selene',count:34,desc:'La última frontera. Recupera cada pieza y devuelve la luna a su silencio.'}
];

// Escalado de cada mejora. Los niveles empiezan en 0 y llegan hasta "max".
const SUCTION_RANGE=l=>290*(1+.22*l);
const PULL=l=>1+.55*l;
const MOVE_SPEED=l=>210*(1+.14*l);
const ACCEL=l=>9*(1+.28*l);
const MAGNET_R=l=>l?60+50*(l-1):0;
const MAGNET_PULL=l=>l?55+35*l:0;
const PULSE_CD=l=>7*(1-.15*l);
const PULSE_R=l=>210*(1+.12*l);
const WAVE_R=l=>l?100+50*l:0;
const DASH_CD=l=>1.5*(1-.15*l);
const DASH_D=l=>115*(1+.15*l);
const DRONE_INT=l=>l?Math.max(4,16-3*l):0;
const CONTRACT_BONUS=l=>.25*l;

const upgradeDefs={
 range:{name:'Boca telescópica',icon:'◎',cat:'succión',base:24,growth:1.5,max:4,desc:'Amplía el alcance del haz de succión un 22% por nivel.',effect:l=>`Alcance: ${Math.round(SUCTION_RANGE(l))} u`},
 power:{name:'Motor de plasma',icon:'⚡',cat:'succión',base:34,growth:1.52,max:4,desc:'Aumenta la potencia de succión: atrae residuos antes y los aspira más rápido.',effect:l=>`Potencia: ×${PULL(l).toFixed(2)}`},
 magnet:{name:'Imán de regolito',icon:'◉',cat:'succión',base:46,growth:1.5,max:4,desc:'Atrae residuos cercanos sin mantener pulsado y los recoge al tocarlos.',effect:l=>l?`Radio: ${MAGNET_R(l)} u`:'Sin imán pasivo'},
 pulse:{name:'Capacitor de pulso',icon:'✺',cat:'succión',base:52,growth:1.5,max:4,desc:'Recarga antes el pulso de limpieza y amplía su radio de acción.',effect:l=>`Recarga: ${PULSE_CD(l).toFixed(1)} s · Radio ${Math.round(PULSE_R(l))} u`},
 wave:{name:'Onda de choque',icon:'≋',cat:'succión',base:60,growth:1.5,max:3,desc:'Tu impulso (Mayús) libera una onda que aspira los residuos cercanos.',effect:l=>l?`Radio de onda: ${WAVE_R(l)} u`:'Onda inactiva'},
 speed:{name:'Patines lunares',icon:'➤',cat:'movimiento',base:26,growth:1.5,max:4,desc:'Aumenta tu velocidad de desplazamiento un 14% por nivel.',effect:l=>`Velocidad: ${Math.round(MOVE_SPEED(l))} u/s`},
 servos:{name:'Servos de cadera',icon:'⚙',cat:'movimiento',base:22,growth:1.5,max:3,desc:'Respuesta más inmediata al cambiar de dirección. Menos derrape.',effect:l=>`Respuesta: ×${(ACCEL(l)/9).toFixed(2)}`},
 dash:{name:'Propulsores de mochila',icon:'↠',cat:'movimiento',base:32,growth:1.5,max:4,desc:'Impulso más lejano y con menos tiempo de recarga.',effect:l=>`Recarga: ${DASH_CD(l).toFixed(2)} s · Salto ${Math.round(DASH_D(l))} u`},
 refinery:{name:'Refinería portátil',icon:'♻',cat:'recolección',base:30,growth:1.5,max:5,desc:'Cada residuo vale un 15% más de chatarra por nivel.',effect:l=>`Chatarra: +${15*l}%`},
 pins:{name:'Pinzas de titanio',icon:'✥',cat:'recolección',base:28,growth:1.55,max:4,desc:'Añade +1 de chatarra extra por cada residuo recuperado.',effect:l=>`Extra: +${l} ◆ / residuo`},
 scanner:{name:'Escáner de aleaciones',icon:'◇',cat:'recolección',base:40,growth:1.5,max:5,desc:'Cada nivel da un 8% de probabilidad de duplicar la chatarra del residuo.',effect:l=>`Doble chatarra: ${8*l}%`},
 drone:{name:'Dron recolector',icon:'✈',cat:'recolección',base:70,growth:1.5,max:3,desc:'Un dron autónomo recoge un residuo cada cierto tiempo (13 s al nivel 1).',effect:l=>l?`1 residuo cada ${DRONE_INT(l)} s`:'Sin dron'},
 contract:{name:'Contrato lunar',icon:'✦',cat:'recolección',base:36,growth:1.5,max:4,desc:'Aumenta un 25% la bonificación de chatarra al completar cada sector.',effect:l=>`Bonificación: +${25*l}%`}
};
function defaultUpgrades(){const o={};for(const k in upgradeDefs)o[k]=0;return o}
function upgradeCost(key,lv){const u=upgradeDefs[key];return Math.round(u.base*Math.pow(u.growth||1.5,lv)/2)*2}
function upgradeTotal(u){let t=0;for(const k in upgradeDefs)t+=u[k]||0;return t}

const state={
 zone:0,scrap:0,totalClean:0,clean:0,started:false,over:false,shop:false,
 player:{x:0,y:0,vx:0,vy:0,r:17,face:0},
 debris:[],craters:[],stars:[],particles:[],floaters:[],waves:[],
 keys:{},mouse:{x:innerWidth/2,y:innerHeight/2,down:false},mobileVac:false,
 last:0,toastTimer:0,pulseCd:0,dashCd:0,droneCd:0,droneTarget:null,nextTimer:null,autoTimer:0,
 upgrades:defaultUpgrades(),time:0,savedAt:0
};
let W=innerWidth,H=innerHeight,DPR=1,world={w:1900,h:1400},camera={x:0,y:0};
let terrainCanvas=null,hudTimer=0;
const ui={modal:'home',saveReturn:'home'};
const CATS=[['all','Todas'],['succión','Succión'],['movimiento','Movimiento'],['recolección','Recolección']];
let shopCat='all',store={auto:null,slots:[null,null,null]},storageOk=true;
const SAVE_KEY='lunaLimpia_saves_v1';

function resize(){W=innerWidth;H=innerHeight;DPR=Math.min(devicePixelRatio||1,2);canvas.width=W*DPR;canvas.height=H*DPR;ctx.setTransform(DPR,0,0,DPR,0,0)}
addEventListener('resize',resize);resize();
function rand(a,b){return a+Math.random()*(b-a)}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}

// ── Guardado y carga (localStorage) ─────────────────────────────────────────
function snapMeta(snap){const z=zones[snap.zone];return {title:`Sector 0${snap.zone+1} · ${z.name}`,meta:`${snap.clean}/${z.count} residuos · ${snap.scrap} ◆ · ${upgradeTotal(snap.upgrades)} mejoras · ${dateLabel(snap.savedAt)}`}}
function dateLabel(ts){try{return new Intl.DateTimeFormat('es-ES',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(ts))}catch(e){return ''}}
function readStore(){
 try{const raw=JSON.parse(localStorage.getItem(SAVE_KEY)||'null');
  if(raw&&typeof raw==='object')return {auto:normalizeSnapshot(raw.auto),slots:Array.from({length:3},(_,i)=>normalizeSnapshot(raw.slots&&raw.slots[i]))};
 }catch(e){if(!(e instanceof SyntaxError))storageOk=false}
 return {auto:null,slots:[null,null,null]};
}
function writeStore(){try{localStorage.setItem(SAVE_KEY,JSON.stringify(store));storageOk=true;return true}catch(e){storageOk=false;return false}}
function normalizeSnapshot(raw){
 if(!raw||typeof raw!=='object')return null;
 const z=Number(raw.zone);if(!Number.isInteger(z)||!zones[z])return null;
 const zone=zones[z],count=zone.count,up=defaultUpgrades();
 if(raw.upgrades&&typeof raw.upgrades==='object'){for(const k in up){const v=Number(raw.upgrades[k]);if(Number.isFinite(v))up[k]=clamp(Math.floor(v),0,upgradeDefs[k].max)}}
 const clean=clamp(Math.floor(Number(raw.clean)||0),0,count-1);
 const scrap=Math.max(0,Math.floor(Number(raw.scrap)||0));
 const totalClean=Math.max(clean,Math.floor(Number(raw.totalClean)||0));
 if(!Array.isArray(raw.debris)||raw.debris.length!==count)return null;
 const Wz=1900+z*90,Hz=1400+z*65,types=['can','panel','scrap'];let aliveCount=0;const debris=[];
 for(const item of raw.debris){
  if(!item||typeof item!=='object')return null;
  const x=Number(item.x),y=Number(item.y);if(!Number.isFinite(x)||!Number.isFinite(y))return null;
  const type=types.includes(item.type)?item.type:'scrap';const alive=Boolean(item.alive);if(alive)aliveCount++;
  const r=Number(item.r),hp=Number(item.hp),worth=Number(item.worth),rot=Number(item.rot),phase=Number(item.phase);
  debris.push({x:clamp(x,30,Wz-30),y:clamp(y,30,Hz-30),r:Number.isFinite(r)?clamp(r,6,24):(type==='can'?15:type==='panel'?12:9),type,rot:Number.isFinite(rot)?rot:0,phase:Number.isFinite(phase)?phase:0,hp:Number.isFinite(hp)?clamp(hp,.05,3):1,worth:Number.isFinite(worth)?clamp(Math.floor(worth),1,50):4,alive});
 }
 if(aliveCount!==count-clean)return null;
 const px=Number(raw.player&&raw.player.x),py=Number(raw.player&&raw.player.y),pf=Number(raw.player&&raw.player.face);
 const n=(v,a,b,def)=>{const x=Number(v);return Number.isFinite(x)?clamp(x,a,b):def};
 return {v:1,zone:z,scrap,totalClean,clean,upgrades:up,player:{x:Number.isFinite(px)?clamp(px,25,Wz-25):Wz/2,y:Number.isFinite(py)?clamp(py,25,Hz-25):Hz/2,face:Number.isFinite(pf)?pf:0},debris,pulseCd:n(raw.pulseCd,0,60,0),dashCd:n(raw.dashCd,0,10,0),droneCd:n(raw.droneCd,0,60,0),time:n(raw.time,0,1e9,0),savedAt:Number.isFinite(Number(raw.savedAt))?Number(raw.savedAt):Date.now()};
}
function serializeCurrent(){
 if(!state.started||state.over||state.nextTimer||state.clean>=zones[state.zone].count)return null;
 return {v:1,zone:state.zone,scrap:state.scrap,totalClean:state.totalClean,clean:state.clean,upgrades:{...state.upgrades},player:{x:state.player.x,y:state.player.y,face:state.player.face},debris:state.debris.map(d=>({x:d.x,y:d.y,r:d.r,type:d.type,rot:d.rot,phase:d.phase,hp:d.hp,worth:d.worth,alive:d.alive})),pulseCd:state.pulseCd,dashCd:state.dashCd,droneCd:state.droneCd,time:state.time,savedAt:Date.now()};
}
function applySnapshot(raw){
 const s=normalizeSnapshot(raw);if(!s)return false;
 clearTimeout(state.nextTimer);state.nextTimer=null;
 state.zone=s.zone;state.scrap=s.scrap;state.totalClean=s.totalClean;state.clean=s.clean;state.upgrades={...s.upgrades};
 state.over=false;state.started=true;state.shop=false;state.time=s.time;state.pulseCd=s.pulseCd;state.dashCd=s.dashCd;state.droneCd=s.droneCd;state.droneTarget=null;state.autoTimer=0;
 state.particles=[];state.floaters=[];state.waves=[];state.mouse.down=false;state.mobileVac=false;state.keys={};
 world.w=1900+s.zone*90;world.h=1400+s.zone*65;
 state.debris=s.debris.map(d=>({...d}));
 state.player.x=s.player.x;state.player.y=s.player.y;state.player.vx=0;state.player.vy=0;state.player.face=s.player.face;
 genDecor();clampCamera();updateZoneUI();hideModal();ui.modal='game';state.last=performance.now();updateSaveStatus();
 const mb=$('#mobileVac');if(mb)mb.classList.remove('active');
 return true;
}
function saveAuto(silent=true){
 const snap=serializeCurrent();if(!snap){if(!silent)toast('NO SE PUEDE GUARDAR EN ESTE INSTANTE');return false}
 store.auto=snap;const ok=writeStore();
 if(ok){state.savedAt=snap.savedAt;updateSaveStatus()}else if(!silent)toast('NO SE PUDO GUARDAR: ALMACENAMIENTO NO DISPONIBLE');
 return ok;
}
function updateSaveStatus(){
 const el=$('#saveInfo');if(!el)return;
 if(!storageOk){el.textContent='Almacenamiento no disponible';return}
 const d=new Date(state.savedAt||Date.now()),hh=String(d.getHours()).padStart(2,'0'),mm=String(d.getMinutes()).padStart(2,'0');
 el.textContent=state.savedAt?`Autoguardado · ${hh}:${mm}`:'Autoguardado activo';
}

// ── Interfaz: inicio, ayuda, partidas y taller ──────────────────────────────
function showModal(html,wide=false){const m=$('#modal');m.className='card'+(wide?' wide':'');m.innerHTML=html;$('#overlay').classList.remove('hidden')}
function hideModal(){$('#overlay').classList.add('hidden')}

function renderHome(){
 ui.modal='home';state.shop=false;
 const auto=store.auto,slotCount=store.slots.filter(Boolean).length;
 const title=auto?'La luna te<br>estaba esperando.':'Un pequeño paso.<br>Una luna limpia.';
 const intro='El silencio lunar está sepultado bajo décadas de chatarra espacial. Ponte el traje, mejora tu aspiradora y devuelve cada sector a su belleza original.';
 const resume=auto?`<div class="resume-box"><span class="tag">PARTIDA EN CURSO</span><strong>${zones[auto.zone].name}</strong><small>${snapMeta(auto).meta}</small></div>`:'';
 const mainBtns=auto?`<button class="primary" id="continueBtn">CONTINUAR PARTIDA&nbsp; →</button><button class="secondary" id="newBtn">NUEVA PARTIDA</button>`:`<button class="primary" id="newBtn">COMENZAR MISIÓN&nbsp; →</button>`;
 showModal(`<div class="tag">UN JUEGO DE RESTAURACIÓN LUNAR</div><h1>${title}</h1><p>${intro}</p>${resume}<div class="actions">${mainBtns}<button class="secondary" id="savesBtn">PARTIDAS${slotCount?' · '+slotCount:''}</button><button class="secondary" id="helpBtn">CÓMO JUGAR</button></div><div class="micro">WASD MOVER · ESPACIO ASPIRAR · MAYÚS IMPULSO · E PULSO · B MEJORAS · G GUARDAR</div>`);
 if(auto)$('#continueBtn').onclick=()=>{if(applySnapshot(store.auto))toast('PARTIDA RECUPERADA')};
 $('#newBtn').onclick=()=>{if(store.auto)renderNewConfirm();else startNewGame()};
 $('#savesBtn').onclick=()=>renderSaveMenu('home');
 $('#helpBtn').onclick=()=>showHelp();
}
function renderNewConfirm(){
 ui.modal='confirmNew';const a=store.auto;
 showModal(`<div class="tag">NUEVA PARTIDA</div><h1>¿Empezar de cero?</h1><p>Tienes una partida en curso en <b>${zones[a.zone].name}</b> (${a.clean}/${zones[a.zone].count} residuos). Si empiezas una nueva, el autoguardado se reemplazará. Las ranuras manuales no se tocan.</p><div class="actions"><button class="primary" id="confirmNew">SÍ, EMPEZAR DE NUEVO</button><button class="secondary" id="cancelNew">VOLVER</button></div>`);
 $('#confirmNew').onclick=()=>{store.auto=null;writeStore();startNewGame()};
 $('#cancelNew').onclick=()=>renderHome();
}
function startNewGame(){
 clearTimeout(state.nextTimer);state.nextTimer=null;
 state.zone=0;state.scrap=0;state.totalClean=0;state.clean=0;state.over=false;state.started=true;state.shop=false;
 state.upgrades=defaultUpgrades();state.time=0;state.pulseCd=0;state.dashCd=0;state.droneCd=0;state.droneTarget=null;state.savedAt=0;
 setupZone();ui.modal='game';hideModal();state.last=performance.now();toast('SECTOR 01 · ¡A LIMPIAR!');saveAuto(true);
}
function showHelp(){
 ui.modal='help';
 showModal(`<div class="tag">MANUAL DE OPERACIONES</div><h1>Equipo de campo</h1><p><b>W A S D</b> para moverte. Mantén <b>ESPACIO</b> o el clic izquierdo para aspirar: el haz atrae y absorbe el residuo más cercano. <b>MAYÚS</b> da un impulso. <b>E</b> libera el pulso de limpieza (se desbloquea al terminar el Sector 01). <b>B</b> abre el taller de mejoras y <b>G</b> el panel de partidas. En móvil usa el joystick y el botón ASPIRAR.</p><p>El progreso se autoguarda en este dispositivo. Puedes conservar partidas concretas en las 3 ranuras manuales.</p><div class="actions"><button class="primary" id="helpBack">VOLVER</button></div>`);
 $('#helpBack').onclick=()=>renderHome();
}

function renderSaveMenu(returnTo='home'){
 ui.modal='saves';ui.saveReturn=returnTo;
 const canSave=returnTo==='game'&&state.started&&!state.over&&!state.nextTimer&&state.clean<zones[state.zone].count;
 const canLoad=returnTo==='game';
 let html='';
 if(store.auto){const m=snapMeta(store.auto);html+=`<article class="save-card auto"><div><h3>${m.title}<span class="badge">Autoguardado</span></h3><p>${m.meta}</p></div><div class="save-actions"><button class="mini primary-mini" data-load-auto>CARGAR</button></div></article>`}
 else html+=`<article class="save-card auto"><div><h3>Autoguardado</h3><p>Se creará automáticamente en cuanto empieces o continúes una partida.</p></div></article>`;
 store.slots.forEach((snap,i)=>{
  if(snap){const m=snapMeta(snap);html+=`<article class="save-card"><div><h3>Ranura 0${i+1}<span class="badge">Manual</span></h3><p>${m.title}<br>${m.meta}</p></div><div class="save-actions">${canSave?`<button class="mini primary-mini" data-save="${i}">GUARDAR AQUÍ</button>`:''}<button class="mini" data-load="${i}">CARGAR</button><button class="mini danger" data-del="${i}">BORRAR</button></div></article>`}
  else html+=`<article class="save-card"><div><h3>Ranura 0${i+1}</h3><p>Ranura vacía.${canSave?' Guarda aquí una copia de tu partida actual.':''}</p></div><div class="save-actions">${canSave?`<button class="mini primary-mini" data-save="${i}">GUARDAR AQUÍ</button>`:''}</div></article>`;
 });
 showModal(`<div class="cardhead"><div><div class="tag">ARCHIVO DE MISIÓN · ${canSave?state.scrap+' ◆':'CONSULTA'}</div><h1 class="modal-title">Partidas guardadas</h1></div><button class="close" id="saveClose">✕</button></div><p class="modal-sub">El autoguardado se actualiza mientras juegas. Usa las ranuras para conservar una partida concreta en este dispositivo.</p><div class="save-list">${html}</div><div class="actions" style="margin-top:14px"><button class="secondary" id="saveBack">${canLoad?'VOLVER AL JUEGO':'VOLVER AL INICIO'}</button>${canSave?'<span class="micro" style="margin:13px 0 0">También puedes pulsar G durante la partida.</span>':''}</div>`,true);
 const back=()=>{if(canLoad){ui.modal='game';hideModal();state.last=performance.now()}else renderHome()};
 $('#saveClose').onclick=back;$('#saveBack').onclick=back;
 const autoBtn=document.querySelector('[data-load-auto]');if(autoBtn)autoBtn.onclick=()=>loadAutoFromMenu(returnTo);
 document.querySelectorAll('[data-save]').forEach(b=>b.onclick=()=>saveToSlot(Number(b.dataset.save)));
 document.querySelectorAll('[data-load]').forEach(b=>b.onclick=()=>loadFromSlot(Number(b.dataset.load),returnTo));
 document.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>deleteSlot(Number(b.dataset.del),returnTo));
}
function confirmLose(returnTo){return returnTo!=='game'||confirm('¿Cargar esta partida? Se perderá el progreso actual que no hayas guardado.')}
function loadAutoFromMenu(returnTo){if(!store.auto)return;if(!confirmLose(returnTo))return;if(applySnapshot(store.auto))toast('PARTIDA CARGADA')}
function loadFromSlot(i,returnTo){const snap=store.slots[i];if(!snap)return;if(!confirmLose(returnTo))return;if(applySnapshot(snap)){toast(`RANURA 0${i+1} CARGADA`);saveAuto(true)}}
function saveToSlot(i){
 const snap=serializeCurrent();if(!snap){toast('NO SE PUEDE GUARDAR EN ESTE INSTANTE');return}
 if(store.slots[i]&&!confirm(`¿Sobrescribir la ranura 0${i+1}?`))return;
 const prev=store.slots[i];store.slots[i]=snap;
 if(!writeStore()){store.slots[i]=prev;toast('NO SE PUDO GUARDAR: ALMACENAMIENTO NO DISPONIBLE');return}
 toast(`PARTIDA GUARDADA · RANURA 0${i+1}`);renderSaveMenu(ui.saveReturn);
}
function deleteSlot(i,returnTo){if(!confirm(`¿Borrar la ranura 0${i+1}? Esta acción no se puede deshacer.`))return;store.slots[i]=null;writeStore();toast(`RANURA 0${i+1} BORRADA`);renderSaveMenu(returnTo)}

function openShop(){if(!state.started||state.over)return;state.shop=true;ui.modal='shop';renderShop()}
function closeShop(){state.shop=false;ui.modal='game';hideModal();state.last=performance.now()}
function renderShop(){
 const tabs=CATS.map(([id,label])=>`<button class="tab ${shopCat===id?'on':''}" data-cat="${id}">${label}</button>`).join('');
 const list=Object.entries(upgradeDefs).filter(([k,u])=>shopCat==='all'||u.cat===shopCat);
 const cards=list.map(([key,u])=>{
  const lv=state.upgrades[key],cost=upgradeCost(key,lv),maxed=lv>=u.max,can=!maxed&&state.scrap>=cost;
  const pips=Array.from({length:u.max},(_,i)=>`<i class="${i<lv?'on':''}"></i>`).join('');
  return `<article class="upgrade ${can?'can':''} ${maxed?'maxed':''}"><div class="up-top"><span class="up-icon">${u.icon}</span><span class="up-cat">${u.cat}</span></div><h3>${u.name}</h3><p>${u.desc}</p><div class="pips" aria-label="Nivel ${lv} de ${u.max}">${pips}</div><button class="up-buy" data-up="${key}" ${can?'':'disabled'}>${maxed?'MÁXIMO':`MEJORAR · ${cost} ◆`}</button><small>${u.effect(lv)}</small></article>`;
 }).join('');
 showModal(`<div class="cardhead"><div><div class="tag">TALLER PORTÁTIL · ${state.scrap} ◆ · ${upgradeTotal(state.upgrades)} MEJORAS</div><h1 class="modal-title">Mejorar equipo</h1></div><button class="close" id="closeShop">✕</button></div><p class="modal-sub">${Object.keys(upgradeDefs).length} mejoras distintas en 3 ramas. Elige tu estilo de limpieza.</p><div class="shop-tabs">${tabs}</div><div class="shop-scroll"><div class="upgrade-grid">${cards}</div></div><div class="shop-foot"><div class="actions"><button class="secondary" id="closeShopBtn">VOLVER AL JUEGO</button><button class="secondary" id="shopSaveBtn">GUARDAR PARTIDA</button></div><div class="micro">LA CHATARRA SE CONSERVA ENTRE SECTORES.</div></div>`,true);
 $('#closeShop').onclick=closeShop;$('#closeShopBtn').onclick=closeShop;$('#shopSaveBtn').onclick=()=>renderSaveMenu('game');
 document.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{shopCat=b.dataset.cat;const sc=document.querySelector('.shop-scroll'),top=sc?sc.scrollTop:0;renderShop();const sc2=document.querySelector('.shop-scroll');if(sc2)sc2.scrollTop=top});
 document.querySelectorAll('[data-up]').forEach(b=>b.onclick=()=>buyUpgrade(b.dataset.up));
}
function buyUpgrade(key){
 const u=upgradeDefs[key],lv=state.upgrades[key];if(!u||lv>=u.max)return;const cost=upgradeCost(key,lv);if(state.scrap<cost)return;
 state.scrap-=cost;state.upgrades[key]=lv+1;
 if(key==='drone')state.droneCd=lv===0?DRONE_INT(1):Math.min(state.droneCd||DRONE_INT(lv+1),DRONE_INT(lv+1));
 updateHud();saveAuto(true);toast(`${u.name.toUpperCase()} · NIVEL ${lv+1}`);
 const sc=document.querySelector('.shop-scroll'),top=sc?sc.scrollTop:0;renderShop();const sc2=document.querySelector('.shop-scroll');if(sc2)sc2.scrollTop=top;
}

// ── Mundo, jugador y acciones ───────────────────────────────────────────────
function clampCamera(){camera.x=Math.max(0,Math.min(world.w-W,state.player.x-W/2));camera.y=Math.max(0,Math.min(world.h-H,state.player.y-H/2))}
function genDecor(){
 state.craters=[];
 for(let i=0;i<36;i++)state.craters.push({x:rand(65,world.w-65),y:rand(65,world.h-65),r:rand(28,105),shade:rand(-10,10),rot:rand(0,6.28)});
 state.stars=Array.from({length:110},()=>({x:rand(0,world.w),y:rand(0,world.h),r:rand(.5,2),a:rand(.06,.22)}));
 buildTerrain();
}
function buildTerrain(){
 terrainCanvas=document.createElement('canvas');terrainCanvas.width=world.w;terrainCanvas.height=world.h;
 const terrain=terrainCanvas.getContext('2d');
 terrain.fillStyle='#777568';terrain.fillRect(0,0,world.w,world.h);
 const grad=terrain.createRadialGradient(world.w*.46,world.h*.42,100,world.w*.5,world.h*.5,world.w*.75);
 grad.addColorStop(0,'#a49a82');grad.addColorStop(1,'#716f67');terrain.fillStyle=grad;terrain.fillRect(0,0,world.w,world.h);
 for(const s of state.stars){terrain.fillStyle=`rgba(240,232,206,${s.a})`;terrain.beginPath();terrain.arc(s.x,s.y,s.r,0,Math.PI*2);terrain.fill()}
 for(const c of state.craters){
  terrain.save();terrain.translate(c.x,c.y);terrain.rotate(c.rot);
  terrain.fillStyle=`rgba(56,58,54,${.18+c.r/700})`;terrain.beginPath();terrain.ellipse(4,8,c.r,c.r*.66,0,0,Math.PI*2);terrain.fill();
  terrain.strokeStyle='rgba(225,213,185,.25)';terrain.lineWidth=3;terrain.beginPath();terrain.ellipse(0,0,c.r,c.r*.66,0,Math.PI*.15,Math.PI*1.7);terrain.stroke();
  terrain.fillStyle='rgba(57,59,57,.16)';terrain.beginPath();terrain.ellipse(0,0,c.r*.77,c.r*.47,0,0,Math.PI*2);terrain.fill();terrain.restore();
 }
 for(let i=0;i<36;i++){
  const x=(i*173+91)%world.w,y=(i*281+57)%world.h;terrain.fillStyle='#55574f55';terrain.beginPath();terrain.ellipse(x,y,2+(i*7%4),1.6,(i*.7)%3,0,6.28);terrain.fill();
 }
 terrain.strokeStyle='#d9ff7226';terrain.lineWidth=4;terrain.strokeRect(12,12,world.w-24,world.h-24);
}
function makeDebris(count){
 const arr=[];
 for(let i=0;i<count;i++){
  let x,y,tries=0;do{x=rand(90,world.w-90);y=rand(90,world.h-90);tries++}while(tries<30&&Math.hypot(x-world.w/2,y-world.h/2)<150);
  const roll=Math.random(),type=roll<.22?'can':roll<.48?'panel':'scrap';
  arr.push({x,y,r:type==='can'?15:type==='panel'?12:9,type,rot:rand(0,6.28),phase:rand(0,6.28),hp:type==='can'?2:1,worth:type==='can'?9:type==='panel'?6:4,alive:true});
 }
 return arr;
}
function setupZone(){
 const z=zones[state.zone];state.clean=0;world.w=1900+state.zone*90;world.h=1400+state.zone*65;
 state.player.x=world.w/2;state.player.y=world.h/2;state.player.vx=0;state.player.vy=0;state.player.face=0;
 state.debris=makeDebris(z.count);genDecor();
 state.particles=[];state.floaters=[];state.waves=[];state.mouse.down=false;state.mobileVac=false;
 state.pulseCd=0;state.dashCd=0;state.droneCd=0;state.droneTarget=null;state.autoTimer=0;state.nextTimer=null;
 clampCamera();updateZoneUI();
}
function updateZoneUI(){const z=zones[state.zone];$('#zoneName').textContent=z.name;$('#zoneTag').textContent=`SECTOR 0${state.zone+1} / 04`;updateHud()}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(state.toastTimer);state.toastTimer=setTimeout(()=>t.classList.remove('show'),1900)}
function updateHud(){
 const z=zones[state.zone];if(!z)return;
 const pct=state.clean/(z.count||1);
 $('#progress').style.width=`${pct*100}%`;$('#progressText').textContent=`${state.clean} / ${z.count}`;
 $('#scrap').textContent=state.scrap;$('#shopScrap').textContent=state.scrap;
 const total=upgradeTotal(state.upgrades);$('#toolLevel').textContent=total<2?'MK I':total<6?'MK II':total<12?'MK III':total<20?'MK IV':'MK V';
 const locked=state.zone===0&&state.clean<zones[0].count,pb=$('#pulseBtn');
 if(pb)pb.disabled=locked;
 const pi=$('#pulseInfo');if(pi)pi.textContent=locked?'Se desbloquea en Sector 02':state.pulseCd>0?`Recargando · ${state.pulseCd.toFixed(1)}s`:`Listo · radio ${Math.round(PULSE_R(state.upgrades.pulse))} u`;
}
function playing(){return state.started&&!state.over&&$('#overlay').classList.contains('hidden')}
function sucking(){return state.mouse.down||!!state.keys[' ']||state.mobileVac}
function makeBurst(x,y,color,n=8){for(let i=0;i<n;i++){const a=rand(0,6.28),v=rand(35,180);state.particles.push({x,y,vx:Math.cos(a)*v,vy:Math.sin(a)*v,life:rand(.3,.75),max:.75,size:rand(1.5,4),color})}}
function addFloater(x,y,text,color='#d9ff72',big=false){state.floaters.push({x,y,text,color,life:big?1.15:.85,max:big?1.15:.85,big})}
function addWave(x,y,max,color,life=.5){state.waves.push({x,y,r:16,max,life,t:life,color})}
function targetDebris(){
 const p=state.player,range=SUCTION_RANGE(state.upgrades.range)+state.upgrades.power*10;let best=null,bd=range;
 for(const d of state.debris){if(!d.alive)continue;const dist=Math.hypot(d.x-p.x,d.y-p.y);if(dist<bd){bd=dist;best=d}}
 return best?{d:best,dist:bd,range}:null;
}
function collect(d){
 if(!d.alive||state.over||state.nextTimer)return;
 d.alive=false;const u=state.upgrades;
 let amount=Math.max(1,Math.round((d.worth+u.pins)*(1+.15*u.refinery)));
 const doubled=Math.random()<.08*u.scanner;if(doubled)amount*=2;
 state.clean++;state.totalClean++;state.scrap+=amount;
 addFloater(d.x,d.y-12,doubled?`¡x2! +${amount} ◆`:`+${amount} ◆`,doubled?'#83e8e1':'#d9ff72',doubled);
 makeBurst(d.x,d.y,d.type==='can'?'#d9ff72':'#83e8e1',doubled?16:10);
 updateHud();
 if(doubled)toast(`¡ESCÁNER! CHATARRA DUPLICADA · +${amount} ◆`);
 if(state.clean>=zones[state.zone].count){
  state.clean=zones[state.zone].count;updateHud();
  state.nextTimer=setTimeout(()=>{state.nextTimer=null;nextZone()},600);
 }else if(state.clean%5===0)toast(`${state.clean} RESIDUOS · ${state.scrap} ◆`);
}
function nextZone(){
 state.nextTimer=null;state.shop=false;
 const done=state.zone,baseBonus=16+done*4,bonus=Math.round(baseBonus*(1+CONTRACT_BONUS(state.upgrades.contract)));
 state.scrap+=bonus;
 if(done<zones.length-1){
  state.zone++;setupZone();saveAuto(true);ui.modal='zoneComplete';
  showModal(`<div class="tag">SECTOR 0${done+1} COMPLETADO · +${bonus} ◆</div><h1>¡Impecable!</h1><p>${zones[done].name} vuelve a brillar. El equipo de control lunar ha enviado una bonificación de <b>${bonus} ◆</b>. ${zones[state.zone].desc}</p><div class="actions"><button class="primary" id="nextBtn">IR AL SECTOR 0${state.zone+1} →</button><button class="secondary" id="shopNext">MEJORAR EQUIPO</button></div><div class="micro">RESIDUOS RECUPERADOS: ${state.totalClean}</div>`);
  $('#nextBtn').onclick=()=>{ui.modal='game';hideModal();state.last=performance.now()};
  $('#shopNext').onclick=()=>openShop();
 }else{
  state.over=true;store.auto=null;writeStore();ui.modal='victory';
  showModal(`<div class="tag">OPERACIÓN SELENE · COMPLETADA · +${bonus} ◆</div><h1>La luna vuelve<br>a respirar.</h1><p>Cuatro sectores limpios. ${state.totalClean} residuos recuperados y devueltos al ciclo. Dejaste el lugar mejor de lo que lo encontraste.</p><div class="actions"><button class="primary" id="againBtn">VOLVER AL INICIO</button></div><div class="micro">GRACIAS, GUARDIÁN/A LUNAR · CHATARRA FINAL ${state.scrap} ◆</div>`);
  $('#againBtn').onclick=()=>location.reload();
 }
 updateHud();
}
function usePulse(){
 if(!playing())return;
 if(state.zone===0&&state.clean<zones[0].count){toast('PULSO: SE DESBLOQUEA EN SECTOR 02');return}
 if(state.pulseCd>0||state.nextTimer)return;
 const p=state.player,r=PULSE_R(state.upgrades.pulse);let hit=0;
 for(const d of state.debris){if(d.alive&&Math.hypot(d.x-p.x,d.y-p.y)<=r){collect(d);hit++}}
 state.pulseCd=PULSE_CD(state.upgrades.pulse);
 addWave(p.x,p.y,r,'#9ffff1',.5);makeBurst(p.x,p.y,'#a1fff1',28);
 toast(hit?`PULSO · ${hit} RESIDUOS RECUPERADOS`:'PULSO · ÁREA LIMPIA');saveAuto(true);
}
function dash(){
 if(!playing()||state.dashCd>0||state.nextTimer)return;
 const p=state.player,u=state.upgrades;
 let vx=(state.keys.d?1:0)-(state.keys.a?1:0),vy=(state.keys.s?1:0)-(state.keys.w?1:0);
 if(!vx&&!vy){vx=Math.cos(p.face);vy=Math.sin(p.face)}const l=Math.hypot(vx,vy);vx/=l;vy/=l;
 p.x=clamp(p.x+vx*DASH_D(u.dash),25,world.w-25);p.y=clamp(p.y+vy*DASH_D(u.dash),25,world.h-25);
 p.vx=vx*230;p.vy=vy*230;state.dashCd=DASH_CD(u.dash);makeBurst(p.x,p.y,'#d9ff72',12);
 if(u.wave>0){
  const r=WAVE_R(u.wave);let hit=0;
  for(const d of state.debris){if(d.alive&&Math.hypot(d.x-p.x,d.y-p.y)<=r){collect(d);hit++}}
  addWave(p.x,p.y,r,'#d9ff72',.42);
  if(hit)toast(`ONDA DE CHOQUE · ${hit} RECOGIDOS`);
 }
 saveAuto(true);
}

// ── Entrada: teclado, ratón y táctil ────────────────────────────────────────
function inputPos(e){const r=canvas.getBoundingClientRect();state.mouse.x=e.clientX-r.left;state.mouse.y=e.clientY-r.top}
canvas.addEventListener('pointermove',inputPos);
canvas.addEventListener('pointerdown',e=>{inputPos(e);if(e.button===0){state.mouse.down=true;canvas.setPointerCapture?.(e.pointerId)}});
addEventListener('pointerup',()=>{state.mouse.down=false});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('keydown',e=>{
 const k=e.key.toLowerCase();if([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault();
 state.keys[k]=true;if(e.repeat)return;
 if(k==='b'){if(ui.modal==='shop')closeShop();else if(playing())openShop()}
 else if(k==='g'){if(playing())renderSaveMenu('game')}
 else if(k==='escape'){if(ui.modal==='shop')closeShop();else if(ui.modal==='saves'&&ui.saveReturn==='game'){ui.modal='game';hideModal();state.last=performance.now()}}
 else if(k==='e'){if(playing())usePulse()}
 else if(k==='shift'){if(playing())dash()}
});
addEventListener('keyup',e=>{state.keys[e.key.toLowerCase()]=false});
$('#shopBtn').onclick=()=>{if(playing())openShop()};
$('#pulseBtn').onclick=()=>usePulse();
$('#saveBtn').onclick=()=>{if(playing())renderSaveMenu('game')};
const joystick=$('#joystick'),stick=$('#stick');let joyId=null;
function moveJoy(e){
 if(!playing())return;
 const r=joystick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
 let dx=e.clientX-cx,dy=e.clientY-cy;
 const d=Math.hypot(dx,dy),limit=Math.max(22,r.width*.31);
 if(d>limit){dx=dx/d*limit;dy=dy/d*limit}
 stick.style.transform=`translate(${dx}px,${dy}px)`;
 const threshold=Math.max(5,r.width*.055);
 state.keys.d=dx>threshold;state.keys.a=dx<-threshold;
 state.keys.s=dy>threshold;state.keys.w=dy<-threshold;
}
function endJoy(e){
 if(e&&joyId!==null&&e.pointerId!==joyId)return;
 joyId=null;stick.style.transform='translate(0px,0px)';
 state.keys.w=state.keys.a=state.keys.s=state.keys.d=false;
}
joystick.addEventListener('pointerdown',e=>{if(joyId!==null)return;e.preventDefault();joyId=e.pointerId;joystick.setPointerCapture?.(e.pointerId);moveJoy(e)});
joystick.addEventListener('pointermove',e=>{if(joyId===e.pointerId){e.preventDefault();moveJoy(e)}});
joystick.addEventListener('pointerup',endJoy);joystick.addEventListener('pointercancel',endJoy);
joystick.addEventListener('lostpointercapture',endJoy);
const mobileVac=$('#mobileVac');
mobileVac.addEventListener('pointerdown',e=>{e.preventDefault();mobileVac.classList.add('active');state.mobileVac=true});
for(const ev of ['pointerup','pointercancel','lostpointercapture'])mobileVac.addEventListener(ev,()=>{mobileVac.classList.remove('active');state.mobileVac=false});

function update(dt){
 if(!playing())return;
 state.time+=dt;state.pulseCd=Math.max(0,state.pulseCd-dt);state.dashCd=Math.max(0,state.dashCd-dt);
 const p=state.player,u=state.upgrades;
 const ix=(state.keys.d?1:0)-(state.keys.a?1:0),iy=(state.keys.s?1:0)-(state.keys.w?1:0),len=Math.hypot(ix,iy);
 if(len){
  const nx=ix/len,ny=iy/len,spd=MOVE_SPEED(u.speed),ac=ACCEL(u.servos);
  p.vx+=(nx*spd-p.vx)*Math.min(1,dt*ac);p.vy+=(ny*spd-p.vy)*Math.min(1,dt*ac);p.face=Math.atan2(ny,nx);
 }else{p.vx*=Math.pow(.0005,dt);p.vy*=Math.pow(.0005,dt)}
 p.x=clamp(p.x+p.vx*dt,25,world.w-25);p.y=clamp(p.y+p.vy*dt,25,world.h-25);

 // Imán de regolito: atrae y recoge sin mantener pulsado
 const mr=MAGNET_R(u.magnet);
 if(mr>0){
  const mp=MAGNET_PULL(u.magnet);
  for(const d of state.debris){
   if(!d.alive)continue;const dx=p.x-d.x,dy=p.y-d.y,dist=Math.hypot(dx,dy);
   if(dist<mr&&dist>0){if(dist<=30){collect(d);continue}const step=Math.min(dist,mp*dt);d.x+=dx/dist*step;d.y+=dy/dist*step}
  }
 }
 // Dron recolector autónomo
 if(u.drone>0&&!state.nextTimer){
  state.droneCd-=dt;
  if(state.droneCd<=0){
   let cand=null,bd=1e18;
   for(const d of state.debris){if(!d.alive)continue;const dist=Math.hypot(d.x-p.x,d.y-p.y);if(dist<bd){bd=dist;cand=d}}
   if(cand){state.droneCd=DRONE_INT(u.drone);state.droneTarget={x:cand.x,y:cand.y,t:.7};collect(cand)}else state.droneCd=.5;
  }
 }
 // Haz de succión principal
 if(sucking()&&!state.nextTimer){
  const t=targetDebris();
  if(t){
   const d=t.d,dx=p.x-d.x,dy=p.y-d.y,dist=Math.hypot(dx,dy);p.face=Math.atan2(d.y-p.y,d.x-p.x);
   if(dist>43){const pull=Math.min(105*PULL(u.power),dist*1.9);d.x+=dx/dist*pull*dt;d.y+=dy/dist*pull*dt}
   else{d.hp-=dt*(.95+.5*u.power);if(d.hp<=0)collect(d)}
  }
 }
 let write=0;
 for(let i=0;i<state.particles.length;i++){const a=state.particles[i];a.life-=dt;if(a.life<=0)continue;a.x+=a.vx*dt;a.y+=a.vy*dt;a.vx*=.96;a.vy*=.96;state.particles[write++]=a}state.particles.length=write;
 write=0;
 for(let i=0;i<state.floaters.length;i++){const f=state.floaters[i];f.life-=dt;if(f.life<=0)continue;f.y-=24*dt;state.floaters[write++]=f}state.floaters.length=write;
 write=0;
 for(let i=0;i<state.waves.length;i++){const w=state.waves[i];w.life-=dt;if(w.life<=0)continue;const t=1-w.life/w.t;w.r=16+(w.max-16)*(1-Math.pow(1-t,2.2));state.waves[write++]=w}state.waves.length=write;
 if(state.droneTarget){state.droneTarget.t-=dt;if(state.droneTarget.t<=0)state.droneTarget=null}
 clampCamera();
 state.autoTimer+=dt;if(state.autoTimer>=6){state.autoTimer=0;saveAuto(true)}
 hudTimer+=dt;if(hudTimer>=.12){hudTimer=0;updateHud()}
}

function draw(){
 ctx.clearRect(0,0,W,H);const cam=camera;ctx.save();ctx.translate(-cam.x,-cam.y);
 // Terreno estático prerenderizado una vez por sector.
 ctx.fillStyle='#777568';ctx.fillRect(cam.x,cam.y,W,H);
 if(terrainCanvas){const sx=Math.max(0,cam.x),sy=Math.max(0,cam.y),sw=Math.min(W,world.w-sx),sh=Math.min(H,world.h-sy);if(sw>0&&sh>0)ctx.drawImage(terrainCanvas,sx,sy,sw,sh,sx,sy,sw,sh)}

 for(const d of state.debris){
  if(!d.alive)continue;ctx.save();ctx.translate(d.x,d.y);ctx.rotate(d.rot+Math.sin(state.time*1.2+d.phase)*.08);ctx.shadowBlur=10;ctx.shadowColor=d.type==='can'?'#d9ff72':'#83e8e1';
  if(d.type==='can'){ctx.fillStyle='#d9ff72';ctx.fillRect(-8,-11,16,22);ctx.fillStyle='#f0ffd0';ctx.fillRect(-8,-8,16,3);ctx.fillStyle='#829c4b';ctx.fillRect(-8,6,16,5);ctx.strokeStyle='#efffaf';ctx.lineWidth=1;ctx.strokeRect(-8,-11,16,22)}
  else if(d.type==='panel'){ctx.fillStyle='#466f75';ctx.fillRect(-14,-9,28,18);ctx.strokeStyle='#8fe4dc';ctx.lineWidth=1;ctx.strokeRect(-14,-9,28,18);ctx.beginPath();ctx.moveTo(-5,-9);ctx.lineTo(-5,9);ctx.moveTo(5,-9);ctx.lineTo(5,9);ctx.stroke();ctx.fillStyle='#e2d6ae';ctx.beginPath();ctx.arc(0,0,3,0,6.28);ctx.fill()}
  else{ctx.fillStyle='#c9c4aa';ctx.beginPath();ctx.moveTo(-9,-5);ctx.lineTo(-3,-10);ctx.lineTo(7,-7);ctx.lineTo(10,2);ctx.lineTo(3,8);ctx.lineTo(-8,6);ctx.closePath();ctx.fill();ctx.strokeStyle='#f4e8c1';ctx.lineWidth=1;ctx.stroke()}
  ctx.restore();
 }
 for(const w of state.waves){ctx.save();ctx.globalAlpha=Math.max(0,w.life/w.t)*.8;ctx.strokeStyle=w.color;ctx.lineWidth=3;ctx.beginPath();ctx.arc(w.x,w.y,w.r,0,6.28);ctx.stroke();ctx.restore()}
 const p=state.player,u=state.upgrades;
 const mr=MAGNET_R(u.magnet);
 if(mr>0){ctx.save();ctx.strokeStyle='rgba(131,232,225,.16)';ctx.setLineDash([6,10]);ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(p.x,p.y,mr,0,6.28);ctx.stroke();ctx.restore()}
 if(sucking()&&playing()&&!state.nextTimer){
  ctx.save();ctx.strokeStyle='rgba(217,255,114,.10)';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(p.x,p.y,SUCTION_RANGE(u.range)+u.power*10,0,6.28);ctx.stroke();ctx.restore();
  const t=targetDebris();
  if(t){ctx.save();ctx.globalAlpha=.55+.18*Math.sin(state.time*18);ctx.strokeStyle='#b9ff9b';ctx.lineWidth=2;ctx.shadowBlur=14;ctx.shadowColor='#9dff9d';ctx.beginPath();ctx.moveTo(p.x+Math.cos(p.face)*16,p.y+Math.sin(p.face)*16);ctx.lineTo(t.d.x,t.d.y);ctx.stroke();ctx.restore();ctx.strokeStyle='#e2ff9f';ctx.lineWidth=1;ctx.beginPath();ctx.arc(t.d.x,t.d.y,t.d.r+7+Math.sin(state.time*8)*2,0,6.28);ctx.stroke()}
 }
 // astronauta
 ctx.fillStyle='#262b27aa';ctx.beginPath();ctx.ellipse(p.x+4,p.y+13,17,8,0,0,6.28);ctx.fill();
 ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.face);ctx.fillStyle='#8b9b91';ctx.fillRect(-13,-10,11,20);ctx.fillStyle='#d5ded2';ctx.beginPath();ctx.ellipse(0,0,13,16,0,0,6.28);ctx.fill();ctx.strokeStyle='#eff1d9';ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='#75c9c4';ctx.beginPath();ctx.ellipse(5,-2,7,9,-.15,0,6.28);ctx.fill();ctx.strokeStyle='#b3fff0';ctx.lineWidth=1;ctx.stroke();ctx.fillStyle='#d9ff72';ctx.fillRect(-7,-17,7,3);ctx.fillRect(-7,14,7,3);ctx.restore();
 // dron recolector
 if(u.drone>0){
  const da=state.time*1.8,dx=p.x+Math.cos(da)*36,dy=p.y+Math.sin(da)*36-4;
  if(state.droneTarget){ctx.save();ctx.globalAlpha=Math.max(0,Math.min(1,state.droneTarget.t/.7));ctx.strokeStyle='#83e8e1';ctx.lineWidth=1.5;ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(dx,dy);ctx.lineTo(state.droneTarget.x,state.droneTarget.y);ctx.stroke();ctx.restore()}
  ctx.save();ctx.translate(dx,dy);ctx.rotate(da+.5);ctx.fillStyle='#15262a';ctx.strokeStyle='#83e8e1';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(0,0,7,4,0,0,6.28);ctx.fill();ctx.stroke();ctx.fillStyle='#d9ff72';ctx.fillRect(-2,-2,4,4);ctx.restore();
 }
 for(const a of state.particles){ctx.globalAlpha=Math.max(0,a.life/a.max);ctx.fillStyle=a.color;ctx.beginPath();ctx.arc(a.x,a.y,a.size,0,6.28);ctx.fill()}ctx.globalAlpha=1;
 ctx.textAlign='center';ctx.textBaseline='middle';
 for(const f of state.floaters){ctx.globalAlpha=Math.max(0,Math.min(1,f.life/(f.max*.4)));ctx.fillStyle=f.color;ctx.font=`700 ${f.big?14:11}px "DM Mono",monospace`;ctx.fillText(f.text,f.x,f.y)}
 ctx.globalAlpha=1;ctx.textAlign='start';ctx.textBaseline='alphabetic';
 ctx.restore();
 // mira
 if(playing()){ctx.strokeStyle='#f2f5df99';ctx.lineWidth=1;ctx.beginPath();ctx.arc(state.mouse.x,state.mouse.y,7,0,6.28);ctx.moveTo(state.mouse.x-10,state.mouse.y);ctx.lineTo(state.mouse.x-5,state.mouse.y);ctx.moveTo(state.mouse.x+5,state.mouse.y);ctx.lineTo(state.mouse.x+10,state.mouse.y);ctx.moveTo(state.mouse.x,state.mouse.y-10);ctx.lineTo(state.mouse.x,state.mouse.y-5);ctx.moveTo(state.mouse.x,state.mouse.y+5);ctx.lineTo(state.mouse.x,state.mouse.y+10);ctx.stroke()}
 // minimapa
 const small=W<700,mw=Math.min(120,W*.19),mh=mw*world.h/world.w,mx=W-mw-(small?14:25),my=H-mh-(small?180:112);
 ctx.fillStyle='#102027b8';ctx.strokeStyle='#d9ff7240';ctx.lineWidth=1;ctx.fillRect(mx,my,mw,mh);ctx.strokeRect(mx,my,mw,mh);
 for(const d of state.debris)if(d.alive){ctx.fillStyle='#d9ff72';ctx.fillRect(mx+d.x/world.w*mw-1,my+d.y/world.h*mh-1,2,2)}
 ctx.fillStyle='#83e8e1';ctx.beginPath();ctx.arc(mx+p.x/world.w*mw,my+p.y/world.h*mh,3,0,6.28);ctx.fill();
 ctx.fillStyle='#c4cec4aa';ctx.font='9px "DM Mono",monospace';ctx.fillText('RASTREADOR',mx,my-6);
}
function frame(now){const dt=Math.min(.034,(now-state.last)/1000||.016);state.last=now;update(dt);draw();requestAnimationFrame(frame)}

// ── Arranque ────────────────────────────────────────────────────────────────
store=readStore();
setupZone();state.started=false;
updateSaveStatus();renderHome();
requestAnimationFrame(frame);
addEventListener('visibilitychange',()=>{if(document.hidden)saveAuto(true)});
addEventListener('pagehide',()=>saveAuto(true));
})();
