import { clamp } from './utils.js';
import { GAME } from '../config/game.js';

/**
 * Unified input: touch (virtual joystick, look pad, buttons) + keyboard/mouse.
 * Output: cmd {thrust, yaw, lift, fire, broadside, launch}, accumulated look deltas, and discrete events.
 */
export class InputManager {
  constructor(canvas) {
    this.canvas = canvas; this.keys = new Set();
    this.cmd = { thrust: 0, yaw: 0, lift: 0, fire: false, broadside: false, launch: false, act: false };
    this.btn = { fire: false, broadside: false, launch: false, up: false, down: false, act: false };
    this.mouse = { fire: false, broad: false, drag: false, lx: 0, ly: 0 };
    this.look = { dx: 0, dy: 0, zoom: 0 };
    this.events = [];
    this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.lookPtrs = new Map(); this.pinch = 0;
    this.locked = false; this.touchUsed = false; this.activeTouches = 0;
    this.joyBase = document.getElementById('joyBase'); this.joyKnob = document.getElementById('joyKnob');
    this.bind();
  }
  markTouch(e) {
    if (e.pointerType === 'touch' && !this.touchUsed) { this.touchUsed = true; document.body.classList.add('touch'); }
  }
  bind() {
    const c = this.canvas;
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F3', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.repeat) return;
      const map = {
        Digit1: 'route:wep', Digit2: 'route:shd', Digit3: 'route:eng', Digit4: 'route:bal',
        KeyZ: 'zoom', KeyV: 'zoom', KeyT: 'align', Tab: 'lock',
        KeyB: 'cruise', KeyM: 'map', KeyN: 'nav', KeyH: 'act', Enter: 'act', KeyY: 'wing', KeyU: 'auto',
        F3: 'debug', KeyP: 'debug', Backquote: 'debug',
        KeyQ: 'module:0', KeyE: 'module:1', KeyR: 'module:2', KeyF: 'module:3',
      };
      if (map[e.code]) this.events.push(map[e.code]);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      for (const k of Object.keys(this.btn)) this.btn[k] = false;
      this.mouse.fire = this.mouse.broad = this.mouse.drag = false;
    });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === c; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.look.zoom += e.deltaY * 0.4; }, { passive: false });

    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      if (e.pointerType === 'mouse') {
        if (e.button === 0) {
          this.mouse.fire = true;
          if (!this.locked && c.requestPointerLock) {
            try { const r = c.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { /* ignore */ }
          }
        }
        if (e.button === 2) this.mouse.broad = true;
        this.mouse.drag = true; this.mouse.lx = e.clientX; this.mouse.ly = e.clientY;
        return;
      }
      this.markTouch(e); this.activeTouches++;
      if (this.joy.id === null && e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.36) {
        this.joy.id = e.pointerId; this.joy.ox = e.clientX; this.joy.oy = e.clientY; this.joy.x = this.joy.y = 0;
        this.joyBase.style.left = e.clientX + 'px'; this.joyBase.style.top = e.clientY + 'px';
        this.joyKnob.style.transform = 'translate(0px,0px)'; this.joyBase.classList.add('on');
      } else {
        this.lookPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.pinch = this.pinchDist();
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        if (this.locked) { this.look.dx += e.movementX; this.look.dy += e.movementY; }
        else if (this.mouse.drag) {
          this.look.dx += e.clientX - this.mouse.lx; this.look.dy += e.clientY - this.mouse.ly;
          this.mouse.lx = e.clientX; this.mouse.ly = e.clientY;
        }
        return;
      }
      if (e.pointerId === this.joy.id) {
        const R = 56; let dx = (e.clientX - this.joy.ox) / R, dy = (e.clientY - this.joy.oy) / R;
        const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
        this.joyKnob.style.transform = `translate(${dx * R}px,${dy * R}px)`;
        const m = Math.min(len, 1), dz = 0.12; const s = m < dz ? 0 : (m - dz) / (1 - dz);
        const n = len > 1e-4 ? s / m : 0;
        this.joy.x = dx * n; this.joy.y = -dy * n;
        return;
      }
      const lp = this.lookPtrs.get(e.pointerId);
      if (lp) {
        if (this.lookPtrs.size >= 2) {
          lp.x = e.clientX; lp.y = e.clientY;
          const d = this.pinchDist(); this.look.zoom += (this.pinch - d) * 1.6; this.pinch = d;
        } else {
          const k = GAME.camera.touchSens / GAME.camera.mouseSens;
          this.look.dx += (e.clientX - lp.x) * k; this.look.dy += (e.clientY - lp.y) * k;
          lp.x = e.clientX; lp.y = e.clientY;
        }
      }
    });
    const end = (e) => {
      if (e.pointerType === 'mouse') {
        if (e.button === 0 || e.type !== 'pointerup') this.mouse.fire = false;
        if (e.button === 2 || e.type !== 'pointerup') this.mouse.broad = false;
        if (!this.mouse.fire && !this.mouse.broad) this.mouse.drag = false;
        return;
      }
      if (e.pointerId === this.joy.id) { this.joy.id = null; this.joy.x = this.joy.y = 0; this.joyBase.classList.remove('on'); }
      if (this.lookPtrs.delete(e.pointerId)) this.pinch = this.pinchDist();
      this.activeTouches = Math.max(0, this.activeTouches - 1);
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  }
  pinchDist() {
    if (this.lookPtrs.size < 2) return 0;
    const [a, b] = [...this.lookPtrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y);
  }
  bindHold(el, key) {
    const down = (e) => {
      e.preventDefault(); e.stopPropagation(); this.markTouch(e);
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      this.btn[key] = true; el.classList.add('down');
    };
    const up = () => { this.btn[key] = false; el.classList.remove('down'); };
    el.addEventListener('pointerdown', down);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindTap(el, evt) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); this.markTouch(e); this.events.push(evt);
      el.classList.add('down'); setTimeout(() => el.classList.remove('down'), 120);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  poll() {
    const k = this.keys, has = (...c) => c.some((x) => k.has(x));
    const kThrust = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
    const kYaw = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
    this.cmd.thrust = clamp(kThrust + this.joy.y, -1, 1);
    this.cmd.yaw = clamp(kYaw + this.joy.x, -1, 1);
    this.cmd.lift = clamp((has('Space') || this.btn.up ? 1 : 0) - (has('ShiftLeft', 'ShiftRight', 'KeyC') || this.btn.down ? 1 : 0), -1, 1);
    this.cmd.fire = this.btn.fire || this.mouse.fire;
    this.cmd.broadside = this.btn.broadside || this.mouse.broad || has('KeyX');
    this.cmd.launch = this.btn.launch || has('KeyG');
    this.cmd.act = this.btn.act || has('KeyH', 'Enter');
    return this.cmd;
  }
  consumeLook() {
    const l = { dx: this.look.dx, dy: this.look.dy, zoom: this.look.zoom };
    this.look.dx = this.look.dy = this.look.zoom = 0; return l;
  }
  drainEvents() { const e = this.events; this.events = []; return e; }
}
