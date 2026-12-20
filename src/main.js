import { createViewer } from './engine/viewer.js';
import { views, INTERIOR_BOUNDS } from './world/views.js';
import { drawPlan, clearPlan, createMinimapTransform } from './ui/minimap.js';

const $ = id => document.getElementById(id);
const screen3d = $('space');
const stick = $('joy');
const knob = $('knob');
const panel = $('chooser');
const help = $('help');
const app = document.documentElement;
const gentle = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const pad = x => String(x).padStart(2, '0');
const tickNow = () => performance.now();

let viewer = null;
let appOK = false;
let modal = null;
let cleanView = false;
let flyMode = false;
let place = 0;
let pos = views[0].p.slice(); // [x, y, z, yaw, pitch]
let zoom = 0;

const held = new Set();
const fingers = new Map();
let joystick = null;
let stickX = 0;
let stickY = 0;
let pinch = 0;

let lastTime = 0;
let requested = false;
let transition = null;
let lastHudKey = '';

const groupList = [...new Set(views.map(v => v.floor))];
const buttons = [];
const headings = [];
const tabs = [];
const arrowSvg = '<svg style="transform:rotate(90deg)" aria-hidden="true"><use href="#arrow"/></svg>';

function browse(idx) {
  const el = headings[idx];
  tabs.forEach((b, i) => b.classList.toggle('chosen', idx === i));
  $('stops').scrollTop = el.offsetTop - headings[0].offsetTop;
}

for (const name of groupList) {
  const heading = document.createElement('h2');
  const tab = document.createElement('button');
  heading.textContent = name;
  tab.textContent = name;
  $('stops').appendChild(heading);
  $('sections').appendChild(tab);
  headings.push(heading);
  tabs.push(tab);
  tab.onclick = () => browse(groupList.indexOf(name));
  for (const v of views.filter(a => a.floor === name)) {
    const el = document.createElement('button');
    el.innerHTML = '<small>' + pad(v.i + 1) + '</small>' + v.t + arrowSvg;
    el.onclick = () => {
      panel.close();
      jumpTo(v.i);
    };
    $('stops').appendChild(el);
    buttons[v.i] = el;
  }
}

$('plan').onclick = e => {
  if (!viewer) return;
  const r = $('plan').getBoundingClientRect();
  const s = Math.min(r.width / 540, r.height / 540);
  const px = 270 + (e.clientX - r.left - r.width * 0.5) / s;
  const py = 270 + (e.clientY - r.top - r.height * 0.5) / s;
  const tx = createMinimapTransform(INTERIOR_BOUNDS);
  const [wx, wz] = tx.toWorld(px, py);
  const clampedX = clamp(wx, INTERIOR_BOUNDS.minX + 0.35, INTERIOR_BOUNDS.maxX - 0.35);
  const clampedZ = clamp(wz, INTERIOR_BOUNDS.minZ + 0.35, INTERIOR_BOUNDS.maxZ - 0.35);
  const wy = viewer.getFloorHeight(clampedX, clampedZ) + INTERIOR_BOUNDS.eyeHeight;
  panel.close();
  flyMode = false;
  transition = { from: pos.slice(), to: [clampedX, wy, clampedZ, pos[3], 0], at: tickNow(), dur: 520 };
  updateHUD();
  requestFrame();
};

function updateHUD() {
  const v = views[place];
  const hKey = place + '|' + flyMode + '|' + (viewer ? viewer.getMood() : true);
  if (hKey === lastHudKey) return;
  lastHudKey = hKey;
  $('spot').textContent = v.t;
  $('area').textContent = v.floor + '  ·  ' + pad(place + 1) + ' / ' + views.length;
  $('modeBtn').classList.toggle('active', flyMode);
  $('modeIcon').setAttribute('href', flyMode ? '#walk-icon' : '#fly-icon');
  $('modeText').textContent = flyMode ? 'Về đi bộ' : 'Bay tự do';
  if (viewer) {
    $('moodText').textContent = viewer.getMood() ? 'Ánh sáng ấm' : 'Ban ngày sáng';
  }
}

function hideTip() { $('hint').classList.add('gone'); }
function stopMotion() {
  held.clear();
  fingers.clear();
  pinch = 0;
  joystick = null;
  stickX = stickY = 0;
  knob.style.transform = '';
  stick.classList.remove('moving');
}
function toggleHud() {
  if (!appOK || modal || transition) return;
  stopMotion();
  hideTip();
  cleanView = !cleanView;
  $('hud').hidden = cleanView;
}
function openPanel(p) {
  if (!appOK || modal) return;
  stopMotion();
  hideTip();
  modal = p;
  p.showModal();
  if (p === panel) {
    for (let i = 0; i < buttons.length; i++) buttons[i].setAttribute('aria-current', String(place === i));
    drawPlan($('plan'), pos, viewer.footprints, views);
    browse(groupList.indexOf(views[place].floor));
  } else {
    p.querySelector('.scroll').scrollTop = 0;
  }
}
for (const p of [help, panel]) {
  p.querySelector('[data-close]').onclick = () => p.close();
  p.onclose = () => {
    if (p === panel) clearPlan($('plan'));
    modal = null;
    screen3d.focus({ preventScroll: true });
    requestFrame();
  };
  p.onclick = e => {
    if (e.target !== p) return;
    const r = p.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) p.close();
  };
}

function jumpTo(i, instant = false) {
  stopMotion();
  hideTip();
  cleanView = false;
  $('hud').hidden = false;
  zoom = 0;
  place = (i + views.length) % views.length;
  const target = views[place].p.slice();
  flyMode = target[1] > 2.6;
  if (instant || gentle.matches) {
    transition = null;
    pos = target;
  } else {
    transition = { from: pos.slice(), to: target, at: tickNow(), dur: 650 };
  }
  updateHUD();
  requestFrame();
}

function nearestViewIndex() {
  let best = place, bestD = Infinity;
  for (const v of views) {
    const d = Math.hypot(pos[0] - v.p[0], (pos[1] - v.p[1]) * 1.6, pos[2] - v.p[2]);
    if (d < bestD) { bestD = d; best = v.i; }
  }
  return best;
}

function requestFrame() {
  if (!requested && appOK && !document.hidden) {
    requested = true;
    requestAnimationFrame(frame);
  }
}
function activeInput() {
  hideTip();
  requestFrame();
}

function frame(now) {
  requested = false;
  if (!appOK || document.hidden) return;
  const dt = clamp((now - lastTime) / 1000, 0.001, 0.065);
  lastTime = now;
  let moving = false;

  if (transition) {
    const { from, to, at, dur } = transition;
    const a = clamp((now - at) / dur, 0, 1);
    const u = a * a * (3 - 2 * a);
    // Shortest-angle yaw interpolation
    let dyaw = to[3] - from[3];
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    pos[0] = from[0] + (to[0] - from[0]) * u;
    pos[1] = from[1] + (to[1] - from[1]) * u;
    pos[2] = from[2] + (to[2] - from[2]) * u;
    pos[3] = from[3] + dyaw * u;
    pos[4] = from[4] + (to[4] - from[4]) * u;
    if (a >= 1) transition = null;
    moving = true;
  } else if (!modal) {
    const k = code => (held.has(code) ? 1 : 0);
    const fwd = clamp(k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') + stickY, -1, 1);
    const strafe = clamp(k('KeyD') - k('KeyA') + stickX, -1, 1);
    const turn = k('ArrowLeft') - k('ArrowRight');
    const lookV = k('PageUp') - k('PageDown');
    const upDown = flyMode ? k('KeyE') - k('KeyQ') : 0;
    moving = !!(fwd || strafe || turn || lookV || upDown);

    if (moving) {
      pos[3] += turn * dt * 1.75;
      pos[4] = clamp(pos[4] + lookV * dt * 1.15, -1.35, 1.35);
      const speed = (held.has('ShiftLeft') || held.has('ShiftRight') ? 6.2 : 2.9) * dt;
      const len = Math.max(1, Math.hypot(fwd, strafe));
      const sinY = Math.sin(pos[3]);
      const cosY = Math.cos(pos[3]);
      // Forward vector in Three.js YXZ is (-sin(yaw), 0, -cos(yaw)); right vector is (cos(yaw), 0, -sin(yaw))
      const dx = (strafe * cosY - fwd * sinY) * (speed / len);
      const dz = (-strafe * sinY - fwd * cosY) * (speed / len);
      pos[0] = clamp(pos[0] + dx, -10, 44);
      pos[2] = clamp(pos[2] + dz, -22, 18);
      if (flyMode) {
        pos[1] = clamp(pos[1] + upDown * speed * 0.85, 0.4, 14);
      } else {
        const targetY = viewer.getFloorHeight(pos[0], pos[2]) + INTERIOR_BOUNDS.eyeHeight;
        pos[1] += (targetY - pos[1]) * Math.min(1, dt * 12);
      }
      place = nearestViewIndex();
    }
  }

  viewer.paint(pos, zoom);
  updateHUD();
  if ((moving || transition) && !modal) requestFrame();
}

// Settings & buttons
const lowRamMode = (() => { try { return localStorage.getItem('dohy_low_ram') === '1'; } catch { return false; } })();
$('lowram').setAttribute('aria-checked', String(lowRamMode));
$('lowram').onclick = () => {
  try { localStorage.setItem('dohy_low_ram', lowRamMode ? '0' : '1'); } catch {}
  location.reload();
};

$('home').onclick = () => jumpTo(0);
$('next').onclick = () => jumpTo(place + 1);
$('prev').onclick = () => jumpTo(place - 1);
$('jump').onclick = $('where').onclick = () => openPanel(panel);
$('guide').onclick = () => openPanel(help);
$('mood').onclick = () => {
  if (!viewer) return;
  viewer.setMood(!viewer.getMood());
  lastHudKey = '';
  updateHUD();
  requestFrame();
};
$('modeBtn').onclick = () => {
  flyMode = !flyMode;
  if (!flyMode && viewer) {
    pos[0] = clamp(pos[0], INTERIOR_BOUNDS.minX + 0.4, INTERIOR_BOUNDS.maxX - 0.4);
    pos[2] = clamp(pos[2], INTERIOR_BOUNDS.minZ + 0.4, INTERIOR_BOUNDS.maxZ - 0.4);
    pos[1] = viewer.getFloorHeight(pos[0], pos[2]) + INTERIOR_BOUNDS.eyeHeight;
  }
  updateHUD();
  requestFrame();
};

function fullChange() {
  const active = document.fullscreenElement || document.webkitFullscreenElement;
  $('fulluse').setAttribute('href', active ? '#exit-icon' : '#full-icon');
  $('full').title = active ? 'Thoát toàn màn hình' : 'Toàn màn hình';
  $('full').setAttribute('aria-label', $('full').title);
  requestFrame();
}
if (!app.requestFullscreen && !app.webkitRequestFullscreen) $('full').hidden = true;
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else await (app.requestFullscreen || app.webkitRequestFullscreen).call(app);
  } catch { $('full').hidden = true; }
  fullChange();
};
for (const name of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(name, fullChange);

// Pointer look-around + pinch zoom + tap-to-toggle HUD
function pointDistance() {
  if (fingers.size !== 2) return 0;
  const [a, b] = fingers.values();
  return Math.hypot(a.x - b.x, a.y - b.y);
}
screen3d.onpointerdown = e => {
  if (!appOK || modal || e.button !== 0 || fingers.size >= 2) return;
  if (transition) transition = null;
  e.preventDefault();
  screen3d.focus({ preventScroll: true });
  screen3d.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, at: tickNow(), path: joystick === null ? 0 : 10 });
  if (fingers.size > 1) for (const f of fingers.values()) f.path = 20;
  pinch = pointDistance();
};
screen3d.onpointermove = e => {
  const f = fingers.get(e.pointerId);
  if (!f || modal) return;
  const dx = e.clientX - f.x;
  const dy = e.clientY - f.y;
  f.x = e.clientX;
  f.y = e.clientY;
  f.path += Math.hypot(dx, dy);
  if (fingers.size === 2) {
    const d = pointDistance();
    if (d > 8 && pinch > 8) zoom = clamp(zoom + Math.log(d / pinch) / Math.log(1.13), -2, 6);
    pinch = d;
  } else {
    const divisor = Math.pow(1.13, zoom) * clamp(Math.min(screen3d.clientWidth, screen3d.clientHeight), 361, 936);
    pos[3] += dx * (e.pointerType === 'mouse' ? 2.5 : 2.1) / divisor;
    pos[4] = clamp(pos[4] + dy * 1.9 / divisor, -1.35, 1.35);
  }
  activeInput();
};
function endPan(e) {
  const tap = fingers.get(e.pointerId);
  if (fingers.delete(e.pointerId)) {
    if (e.type === 'pointerup' && tap.path < 5 && tickNow() - tap.at < 300 && joystick === null && !held.size) {
      toggleHud();
    }
    pinch = pointDistance();
    requestFrame();
  }
}
screen3d.onpointerup = screen3d.onpointercancel = screen3d.onlostpointercapture = endPan;

screen3d.addEventListener('wheel', e => {
  if (modal || transition) return;
  e.preventDefault();
  zoom = clamp(zoom - clamp(e.deltaY * (e.deltaMode ? 0.172 : 0.0076), -1, 1), -2, 6);
  activeInput();
}, { passive: false });

// Virtual joystick
function steer(e) {
  if (e.pointerId !== joystick) return;
  const r = stick.getBoundingClientRect();
  const x = e.clientX - r.left - r.width * 0.5;
  const y = e.clientY - r.top - r.height * 0.5;
  const radius = r.width * 0.29;
  const l = Math.hypot(x, y), k = Math.max(radius, l);
  stickX = l < 5 ? 0 : x / k;
  stickY = l < 5 ? 0 : -y / k;
  knob.style.transform = 'translate(' + (stickX * radius) + 'px,' + (-stickY * radius) + 'px)';
  activeInput();
}
stick.onpointerdown = e => {
  if (!appOK || joystick !== null || e.button !== 0 || modal) return;
  transition = null;
  e.preventDefault();
  joystick = e.pointerId;
  stick.setPointerCapture(joystick);
  stick.classList.add('moving');
  steer(e);
};
stick.onpointermove = steer;
function release(e) {
  if (e.pointerId !== joystick) return;
  joystick = null;
  stickX = stickY = 0;
  stick.classList.remove('moving');
  knob.style.transform = '';
  requestFrame();
}
stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = release;

// Keyboard
const moveKeys = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'ShiftLeft', 'ShiftRight'];
window.addEventListener('keydown', e => {
  if (!appOK || e.ctrlKey || e.metaKey || e.altKey || modal) return;
  if (moveKeys.includes(e.code)) {
    if (!e.code.startsWith('Shift')) { e.preventDefault(); transition = null; activeInput(); }
    held.add(e.code);
    return;
  }
  if (!e.repeat) {
    if (e.code === 'KeyM') openPanel(panel);
    if (e.code === 'KeyH' || (e.code === 'Escape' && cleanView)) toggleHud();
    if (e.code === 'KeyR') jumpTo(place);
    if (e.code === 'KeyV') $('modeBtn').click();
    if (e.code === 'F1') { e.preventDefault(); openPanel(help); }
    if (e.code === 'Home') { e.preventDefault(); jumpTo(0); }
    if (e.code === 'Digit0') { zoom = 0; requestFrame(); }
    if (e.code === 'BracketRight') jumpTo(place + 1);
    if (e.code === 'BracketLeft') jumpTo(place - 1);
  }
});
window.addEventListener('keyup', e => held.delete(e.code));
window.addEventListener('blur', stopMotion);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMotion(); else requestFrame(); });
for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, requestFrame);
if (window.visualViewport) window.visualViewport.addEventListener('resize', requestFrame);
if (window.ResizeObserver) new ResizeObserver(requestFrame).observe(screen3d);
screen3d.oncontextmenu = stick.oncontextmenu = e => e.preventDefault();

function failCamera(message) {
  appOK = false;
  stopMotion();
  $('splash').hidden = false;
  $('line').hidden = true;
  $('boot').textContent = message;
  $('hud').hidden = true;
  $('retry').hidden = false;
}
$('retry').onclick = () => location.reload();

async function boot() {
  try {
    viewer = await createViewer(screen3d, {
      lowRam: lowRamMode,
      onProgress(pct, loaded, total) {
        $('progress').style.width = pct + '%';
        if (total) {
          $('boot').textContent = 'Đang tải không gian 3D… ' + pct + '% (' + (loaded / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MB)';
        } else if (loaded) {
          $('boot').textContent = 'Đang tải không gian 3D… ' + (loaded / 1048576).toFixed(1) + ' MB';
        }
      },
    });
    viewer.paint(pos, zoom);
    appOK = true;
    updateHUD();
    $('splash').hidden = true;
    $('hud').hidden = false;
    setTimeout(hideTip, 6900);
  } catch (err) {
    console.error(err);
    failCamera('Không thể tải mô hình 3D hoặc WebGL 2 không khả dụng. Hãy thử tải lại trang.');
  }
}

boot();
