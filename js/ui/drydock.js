import { BLUEPRINTS, PLAYABLE } from '../config/blueprints.js';
import { WEAPONS } from '../config/weapons.js';
import { MODULES } from '../config/modules.js';
import { MISSIONS } from '../config/campaign.js';
import {
  HULL_PRICES, PRIMARY_OPTIONS, WEAPON_PRICES, UNIVERSAL_MODULES, CLASS_MODULES, MODULE_PRICES,
  WINGMAN_PRICES, MAX_WINGMEN, REPAIR_COST_PER_HP,
} from '../config/economy.js';
import { MODULE_KEYS } from '../ship/modules.js';
import { ORDER_NAME } from '../combat/wingmen.js';
import { POWERS, RANKS, isPirate } from '../config/powers.js';
import { SYS } from '../galaxy/galaxy.js';
import { TYPE_NAME } from '../galaxy/contracts.js';

const TABS = [['repair', 'REPAIR'], ['hangar', 'HANGAR'], ['loadout', 'LOADOUT'], ['wing', 'WINGMEN'], ['faction', 'FACTION'], ['contracts', 'CONTRACTS'], ['missions', 'MISSIONS']];
const cr = (n) => `${Math.round(n).toLocaleString()} CR`;
const pips = (n) => [1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('');

/* ---------- outfitting rules (shared with main) ---------- */
export function defaultLoadout(hull) {
  return { primary: PRIMARY_OPTIONS[hull][0], modules: [...BLUEPRINTS[hull].modules] };
}
export function loadoutFor(save, hull) {
  const l = save.loadouts[hull];
  if (!l || !l.modules || l.modules.length !== 4) return defaultLoadout(hull);
  return l;
}
export function modulePool(hull) {
  return [...new Set([...BLUEPRINTS[hull].modules, ...CLASS_MODULES[hull], ...UNIVERSAL_MODULES])];
}
const moduleOwned = (save, hull, m) => BLUEPRINTS[hull].modules.includes(m) || save.owned.modules.includes(m);
const weaponOwned = (save, hull, w) => PRIMARY_OPTIONS[hull][0] === w || save.owned.weapons.includes(w);

/**
 * Station drydock overlay. `api` supplies game state and actions:
 *  save, player(), credits(), spend(n) → bool, refit(hull), wingmen, campaign, persist(), undock(), stationName
 */
export class Drydock {
  constructor(api) {
    this.api = api; this.el = document.getElementById('drydock'); this.body = document.getElementById('ddBody');
    this.tab = 'repair'; this.slot = 0;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      this.act(b.dataset.a, b.dataset.v); this.render();
    });
  }
  get isOpen() { return this.el.style.display === 'flex'; }
  open(name, faction) { this.stationName = name; this.stationFaction = faction || 'civil'; this.el.style.display = 'flex'; this.render(); }
  /** Who posts contracts here: the station's power, or (at free ports) the powers next door. */
  clients() {
    const P = this.api.politics, f = this.stationFaction;
    if (POWERS[f] && !isPirate(f)) return [f];
    const sys = SYS[this.api.systemId()], set = new Set();
    for (const v of sys.lanes) { const o = P.owner(v); if (o && !isPirate(o)) set.add(o); }
    return [...set].slice(0, 2);
  }
  repairRate() { const P = this.api.politics; return P.player.f && P.player.f === this.stationFaction ? REPAIR_COST_PER_HP * 0.5 : REPAIR_COST_PER_HP; }
  close() { this.el.style.display = 'none'; }
  msg(t) { this.note = t; }

  act(a, v) {
    const api = this.api, save = api.save, p = api.player(), hull = p.bp.id;
    this.note = '';
    switch (a) {
      case 'tab': this.tab = v; break;
      case 'undock': this.close(); api.undock(); return;
      case 'repair': {
        const rate = this.repairRate(), missing = p.hullMax - p.hull, cost = Math.ceil(missing * rate);
        const pay = Math.min(cost, api.credits());
        if (pay <= 0 && missing > 0) { this.msg('NOT ENOUGH CREDITS'); break; }
        api.spend(pay); p.hull = Math.min(p.hullMax, p.hull + pay / rate);
        p.shields.reset(); api.wingmen.repairAll();
        this.msg(pay < cost ? `PARTIAL REPAIR · ${cr(pay)}` : 'FULLY REPAIRED'); break;
      }
      case 'buyHull':
        if (!api.spend(HULL_PRICES[v])) { this.msg('NOT ENOUGH CREDITS'); break; }
        save.owned.hulls.push(v); api.refit(v); this.msg(`${BLUEPRINTS[v].className.toUpperCase()} PURCHASED`); break;
      case 'useHull': api.refit(v); this.msg(`NOW FLYING ${BLUEPRINTS[v].className.toUpperCase()}`); break;
      case 'buyWeapon':
        if (!api.spend(WEAPON_PRICES[v])) { this.msg('NOT ENOUGH CREDITS'); break; }
        save.owned.weapons.push(v); // fallthrough to equip
      // eslint-disable-next-line no-fallthrough
      case 'equipWeapon': {
        const l = { ...loadoutFor(save, hull), primary: v }; save.loadouts[hull] = l; api.refit(hull);
        this.msg(`${WEAPONS[v].name.toUpperCase()} MOUNTED`); break;
      }
      case 'slot': this.slot = +v; break;
      case 'buyModule':
        if (!api.spend(MODULE_PRICES[v])) { this.msg('NOT ENOUGH CREDITS'); break; }
        save.owned.modules.push(v); // fallthrough to fit
      // eslint-disable-next-line no-fallthrough
      case 'fitModule': {
        const l = loadoutFor(save, hull), mods = [...l.modules];
        const other = mods.indexOf(v);
        if (other >= 0) mods[other] = mods[this.slot];     // swap if already fitted elsewhere
        mods[this.slot] = v;
        save.loadouts[hull] = { ...l, modules: mods }; api.refit(hull);
        this.msg(`${MODULE_KEYS[this.slot]} ← ${MODULES[v].name.toUpperCase()}`); break;
      }
      case 'hire':
        if (save.wingmen.length >= MAX_WINGMEN) { this.msg('WING IS FULL'); break; }
        if (!api.spend(WINGMAN_PRICES[v])) { this.msg('NOT ENOUGH CREDITS'); break; }
        api.wingmen.hire(v); api.wingmen.spawnAll(); api.campaign.event('hire'); this.msg(`${BLUEPRINTS[v].className.toUpperCase()} ESCORT HIRED`); break;
      case 'dismiss': api.wingmen.dismiss(+v); this.msg('ESCORT DISMISSED'); break;
      case 'join': api.politics.join(v); api.onStanding(); this.msg(`SWORN INTO THE ${POWERS[v].name.toUpperCase()}`); break;
      case 'leave': api.politics.leave(); api.onStanding(); this.msg('RESIGNED · YOU ARE NOW A FREELANCER'); break;
      case 'accept': {
        const o = this.offerList.find((x) => x.id === v); if (!o) break;
        const r = api.contracts.accept(o); this.msg(r || `CONTRACT ACCEPTED · ${api.contracts.describe(o).toUpperCase()}`); api.onStanding(); break;
      }
      case 'abandon': api.contracts.abandon(v); this.msg('CONTRACT ABANDONED'); api.onStanding(); break;
      default: break;
    }
    api.persist();
  }

  render() {
    const api = this.api, save = api.save, p = api.player(), hull = p.bp.id;
    document.getElementById('ddTitle').textContent = `DRYDOCK · ${this.stationName}`;
    document.getElementById('ddCredits').textContent = cr(api.credits());
    document.getElementById('ddTabs').innerHTML = TABS.map(([id, l]) => `<button data-a="tab" data-v="${id}" class="${this.tab === id ? 'sel' : ''}">${l}</button>`).join('');
    document.getElementById('ddNote').textContent = this.note || '';
    let h = '';
    if (this.tab === 'repair') {
      const missing = Math.round(p.hullMax - p.hull), cost = Math.ceil(missing * this.repairRate());
      h = `<div class="ddRow"><div><b>${p.bp.className}</b> hull ${Math.round(p.hull)} / ${p.hullMax}
        <div class="bar ddBar"><i style="transform:scaleX(${p.hullFrac.toFixed(3)})"></i></div></div>
        <button data-a="repair" ${missing <= 0 ? 'disabled' : ''}>${missing <= 0 ? 'HULL INTACT' : `REPAIR · ${cr(cost)}`}</button></div>
        <p class="ddHint">Shields are recharged free while docked. Repairs also patch up your wingmen. Docking sets your respawn point.</p>`;
    } else if (this.tab === 'hangar') {
      h = PLAYABLE.map((id) => {
        const b = BLUEPRINTS[id], owned = save.owned.hulls.includes(id), active = id === hull;
        const btn = active ? '<button disabled>ACTIVE</button>' : owned ? `<button data-a="useHull" data-v="${id}">FLY</button>`
          : `<button data-a="buyHull" data-v="${id}" ${api.credits() < HULL_PRICES[id] ? 'disabled' : ''}>BUY · ${cr(HULL_PRICES[id])}</button>`;
        return `<div class="ddRow ${active ? 'active' : ''}"><div><b>${b.className}</b> <span class="dim">${b.role}</span>
          <div class="ddStats"><span>HULL</span><div class="pips">${pips(b.card.hull)}</div><span>SPD</span><div class="pips">${pips(b.card.speed)}</div><span>FIRE</span><div class="pips">${pips(b.card.firepower)}</div><span>RNG</span><div class="pips">${pips(b.card.range)}</div></div></div>${btn}</div>`;
      }).join('');
    } else if (this.tab === 'loadout') {
      const l = loadoutFor(save, hull);
      h = `<div class="ddSec">PRIMARY WEAPON · ${p.bp.className.toUpperCase()}</div>`;
      h += PRIMARY_OPTIONS[hull].map((w) => {
        const W = WEAPONS[w], owned = weaponOwned(save, hull, w), on = l.primary === w;
        const dps = (W.kind === 'beam' ? W.dps : W.damage * W.burst / W.interval).toFixed(0), range = ((W.kind === 'beam' ? W.range : W.speed * W.life) * 8 / 1000).toFixed(1);
        const kind = W.kind === 'beam' ? 'continuous beam, hitscan' : W.splash ? 'splash damage' : W.style === 'slug' ? 'hypervelocity' : W.style === 'tracer' ? 'kinetic' : 'energy';
        const btn = on ? '<button disabled>MOUNTED</button>' : owned ? `<button data-a="equipWeapon" data-v="${w}">MOUNT</button>`
          : `<button data-a="buyWeapon" data-v="${w}" ${api.credits() < WEAPON_PRICES[w] ? 'disabled' : ''}>BUY · ${cr(WEAPON_PRICES[w])}</button>`;
        return `<div class="ddRow ${on ? 'active' : ''}"><div><b>${W.name}</b> <span class="dim">${kind} · ${dps} dmg/s per turret · ${range} km range</span></div>${btn}</div>`;
      }).join('');
      h += '<div class="ddSec">MODULE SLOTS · TAP A SLOT, THEN A MODULE</div><div class="ddSlots">';
      h += l.modules.map((m, i) => `<button data-a="slot" data-v="${i}" class="${this.slot === i ? 'sel' : ''}"><small>${MODULE_KEYS[i]}</small>${MODULES[m].short}</button>`).join('');
      h += '</div>';
      h += modulePool(hull).map((m) => {
        const M = MODULES[m], owned = moduleOwned(save, hull, m), fitted = l.modules.indexOf(m);
        const btn = fitted === this.slot ? '<button disabled>FITTED</button>'
          : owned ? `<button data-a="fitModule" data-v="${m}">${fitted >= 0 ? `MOVE TO ${MODULE_KEYS[this.slot]}` : `FIT ${MODULE_KEYS[this.slot]}`}</button>`
            : `<button data-a="buyModule" data-v="${m}" ${api.credits() < MODULE_PRICES[m] ? 'disabled' : ''}>BUY · ${cr(MODULE_PRICES[m])}</button>`;
        return `<div class="ddRow ${fitted >= 0 ? 'active' : ''}"><div><b>${M.name}</b>${fitted >= 0 ? ` <span class="tag">${MODULE_KEYS[fitted]}</span>` : ''} <span class="dim">${M.desc}</span></div>${btn}</div>`;
      }).join('');
    } else if (this.tab === 'wing') {
      const W = api.wingmen;
      h = `<div class="ddSec">YOUR WING · ${save.wingmen.length}/${MAX_WINGMEN} · ORDERS: ${ORDER_NAME[W.orders]}</div>`;
      h += save.wingmen.length ? save.wingmen.map((w, i) => `<div class="ddRow"><div><b>${w.name}</b> <span class="dim">${BLUEPRINTS[w.bp].className} · hull ${Math.round((w.hull ?? 1) * 100)}%</span></div><button data-a="dismiss" data-v="${i}">DISMISS</button></div>`).join('')
        : '<p class="ddHint">No escorts hired. Wingmen fly in formation, follow you through cruise and jump gates, and fight with you. Change their orders with the WING button (Y). A wingman that is destroyed is gone for good.</p>';
      h += '<div class="ddSec">FOR HIRE</div>';
      h += Object.keys(WINGMAN_PRICES).map((id) => `<div class="ddRow"><div><b>${BLUEPRINTS[id].className}</b> <span class="dim">${BLUEPRINTS[id].role}</span></div>
        <button data-a="hire" data-v="${id}" ${save.wingmen.length >= MAX_WINGMEN || api.credits() < WINGMAN_PRICES[id] ? 'disabled' : ''}>HIRE · ${cr(WINGMAN_PRICES[id])}</button></div>`).join('');
    } else if (this.tab === 'faction') {
      const P = api.politics, f = this.stationFaction, me = P.player;
      if (!POWERS[f]) h = '<p class="ddHint">This is an independent free port. No power controls it, so anyone may dock. Check the CONTRACTS tab for work from nearby powers.</p>';
      else {
        const W = POWERS[f], rep = P.rep(f);
        h = `<div class="ddRow"><div><b style="color:${W.color}">${W.name}</b> <span class="dim">${W.blurb}</span><div class="dim">Your reputation: ${rep} · stance ${P.stance(f).toUpperCase()} · ${P.count[f]} systems · enemies: ${P.enemies(f).map((e) => POWERS[e].short).join(', ') || 'none'}</div></div></div>`;
        if (me.f === f) {
          const r = P.rank(), next = RANKS[r + 1];
          h += `<div class="ddRow active"><div><b>${RANKS[r][0]}</b> of the ${W.name} · merit ${me.merit}${next ? ` · ${next[0]} at ${next[1]}` : ''}<div class="dim">Salary ${(40 * (r + 1)).toLocaleString()} CR per galactic day · repairs half price at ${W.short} docks · ${W.short} enemies are your enemies</div></div><button data-a="leave">RESIGN</button></div>`;
        } else if (me.f) {
          h += `<p class="ddHint">You serve the ${POWERS[me.f].name}. Resign there first to swear service to another power.</p>`;
        } else if (W.pirate) {
          h += '<p class="ddHint">Pirates take no oaths.</p>';
        } else if (P.canJoin(f)) {
          h += `<div class="ddRow"><div>Swear service to the ${W.name}. You will be at war with: ${P.enemies(f).map((e) => POWERS[e].name).join(', ') || 'nobody (for now)'}.</div><button data-a="join" data-v="${f}">JOIN</button></div>`;
        } else h += `<p class="ddHint">The ${W.name} wants reputation 15 or more before accepting you (you have ${rep}). Fight its enemies or take its contracts.</p>`;
        h += `<p class="ddHint">Status: ${me.f ? `member of the ${POWERS[me.f].name}` : 'freelance mercenary: you may take contracts from any power that is not hostile to you'}.</p>`;
      }
    } else if (this.tab === 'contracts') {
      const C = api.contracts, sysId = api.systemId();
      this.offerList = this.clients().flatMap((c) => C.offers(sysId, c));
      h = `<div class="ddSec">ACTIVE · ${C.list.length}/3</div>`;
      h += C.list.length ? C.list.map((c) => `<div class="ddRow active"><div><span class="tag" style="background:${POWERS[c.client].color}">${POWERS[c.client].short}</span> <b>${TYPE_NAME[c.type]}</b> ${C.describe(c)} <span class="dim">· ${c.reward.toLocaleString()} CR · expires day ${c.expires}</span></div><button data-a="abandon" data-v="${c.id}">ABANDON</button></div>`).join('')
        : '<p class="ddHint">No active contracts.</p>';
      h += '<div class="ddSec">OFFERED HERE</div>';
      h += this.offerList.length ? this.offerList.map((o) => `<div class="ddRow"><div><span class="tag" style="background:${POWERS[o.client].color}">${POWERS[o.client].short}</span> <b>${TYPE_NAME[o.type]}</b> ${C.describe(o)}${o.sys ? ` <span class="dim">(${SYS[o.sys].name})</span>` : ''}
          <div class="dim">${o.reward.toLocaleString()} CR${!isPirate(o.target) ? ` · makes the ${POWERS[o.target].short} hostile to you` : ''}</div></div><button data-a="accept" data-v="${o.id}" ${C.list.some((c) => c.id === o.id) ? 'disabled' : ''}>ACCEPT</button></div>`).join('')
        : '<p class="ddHint">No contracts on this board right now.</p>';
    } else if (this.tab === 'missions') {
      const C = api.campaign, s = save.campaign;
      h = MISSIONS.map((m, i) => {
        const state = i < s.mission || s.done ? 'done' : i === s.mission ? 'cur' : 'locked';
        const objs = state === 'cur' ? `<ul>${m.objectives.map((o, j) => `<li class="${j < s.step ? 'ok' : j === s.step ? 'now' : ''}">${o.text}${j === s.step ? C.progressText() : ''}</li>`).join('')}</ul>` : '';
        return `<div class="ddMission ${state}"><b>${i + 1}. ${m.title}</b> <span class="dim">${state === 'done' ? '✔ COMPLETE' : state === 'cur' ? `REWARD ${cr(m.reward)}` : 'LOCKED'}</span>
          ${state === 'cur' ? `<p>${m.brief}</p>${objs}` : ''}</div>`;
      }).join('');
      if (s.done) h = '<p class="ddHint">Campaign complete. The Red Talon is broken, but the sectors still need patrolling.</p>' + h;
    }
    this.body.innerHTML = h;
  }
}
