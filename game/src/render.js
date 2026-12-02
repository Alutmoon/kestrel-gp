// Drawing: the world (grass, asphalt, curbs, start line, tyre marks, cars), the HUD
// (lap, time, speed, position, minimap) and the menus. Everything is canvas 2D, flat
// colours and shapes — no images, no fonts fetched, nothing off the page.

import { CAR_BODY, CARS, RACE_LAPS, TRACKS, VIEW, WORLD } from './config.js';
import { SCREEN_COUNTDOWN, SCREEN_FINISHED, SCREEN_PAUSED, SCREEN_RACE, SCREEN_TITLE, LIGHTS } from './race.js';

/** Ordinal words for positions. */
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
/** Position colours: gold for the lead, plain for the rest. */
const POS_COLORS = ['#ffd34d', '#dfe6ee', '#e0955a', '#9aa5b1'];

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/** Speed in km/h: the world runs at 620 px/s at full chat, which reads as ~220 km/h. */
export function kmh(speed) {
  return Math.round(Math.abs(speed) * 0.355);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = { x: WORLD.width / 2, y: WORLD.height / 2, zoom: 0.85 };
    this.grassDots = [];
    this.trees = [];
    this.buildScenery();
  }

  /** Fixed decoration: speckles on the grass and trees that never sit on the asphalt. */
  buildScenery() {
    let seed = 1234567;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 2600; i += 1) {
      this.grassDots.push({ x: rand() * WORLD.width, y: rand() * WORLD.height, r: 1 + rand() * 2.2, shade: rand() });
    }
    for (let i = 0; i < 90; i += 1) {
      this.trees.push({ x: 60 + rand() * (WORLD.width - 120), y: 60 + rand() * (WORLD.height - 120), r: 9 + rand() * 10 });
    }
  }

  /** A tree is scenery only when it stands clear of every track's asphalt. */
  treeClear(tree, tracks) {
    for (const track of tracks) {
      const near = track.nearest(tree.x, tree.y, 0);
      if (near.dist < track.halfWidth + tree.r + 26) return false;
    }
    return true;
  }

  /** Follow the player, looking a little way down the road they are travelling. */
  updateCamera(race) {
    const player = race.player;
    const tx = player.x + Math.cos(player.heading) * 90;
    const ty = player.y + Math.sin(player.heading) * 90;
    const zoom = 0.82;
    this.camera.x += (tx - this.camera.x) * 0.08;
    this.camera.y += (ty - this.camera.y) * 0.08;
    this.camera.zoom += (zoom - this.camera.zoom) * 0.05;
  }

  /** Snap the camera to the player (title screen, screenshots). */
  snapCamera(race) {
    this.camera.x = race.player.x + Math.cos(race.player.heading) * 90;
    this.camera.y = race.player.y + Math.sin(race.player.heading) * 90;
    this.camera.zoom = 0.82;
  }

  draw(race, tracks, selected) {
    const ctx = this.ctx;
    const { width, height } = VIEW;
    ctx.clearRect(0, 0, width, height);
    if (race.screen === SCREEN_TITLE) {
      this.drawWorld(ctx, race, tracks);
      this.drawTitle(ctx, race, selected);
      return;
    }
    this.drawWorld(ctx, race, tracks);
    if (race.screen === SCREEN_COUNTDOWN) this.drawCountdown(ctx, race);
    if (race.screen === SCREEN_RACE || race.screen === SCREEN_PAUSED) this.drawHud(ctx, race);
    if (race.screen === SCREEN_PAUSED) this.drawPaused(ctx, race);
    if (race.screen === SCREEN_FINISHED) {
      this.drawHud(ctx, race);
      this.drawFinished(ctx, race);
    }
  }

  drawWorld(ctx, race, tracks) {
    const { width, height } = VIEW;
    const cam = this.camera;
    ctx.save();
    ctx.fillStyle = '#2c5a2e';
    ctx.fillRect(0, 0, width, height);
    // Grass speckles, in world space.
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);
    for (const dot of this.grassDots) {
      if (dot.x < cam.x - 900 || dot.x > cam.x + 900 || dot.y < cam.y - 700 || dot.y > cam.y + 700) continue;
      ctx.fillStyle = dot.shade > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const tree of this.trees) {
      if (!this.treeClear(tree, tracks)) continue;
      if (tree.x < cam.x - 900 || tree.x > cam.x + 900 || tree.y < cam.y - 700 || tree.y > cam.y + 700) continue;
      ctx.fillStyle = '#1d4a22';
      ctx.beginPath();
      ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f7a35';
      ctx.beginPath();
      ctx.arc(tree.x - tree.r * 0.25, tree.y - tree.r * 0.25, tree.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawTrack(ctx, race.track);
    // Tyre marks: dark trails where someone drifted, joining consecutive steps.
    // Near-black and wide enough to read against the asphalt at any zoom.
    ctx.strokeStyle = 'rgba(5,5,8,0.65)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const trail = (getX, getY) => {
      for (let i = 0; i + 1 < race.marks.length; i += 1) {
        const a = race.marks[i];
        const b = race.marks[i + 1];
        const ax = getX(a);
        const ay = getY(a);
        const bx = getX(b);
        const by = getY(b);
        // Steps a few pixels apart belong to one slide; a jump is a new slide.
        if (Math.hypot(bx - ax, by - ay) > 60) continue;
        ctx.globalAlpha = Math.min(1, b.life / 6);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    };
    trail((m) => m.lx, (m) => m.ly);
    trail((m) => m.rx, (m) => m.ry);
    ctx.globalAlpha = 1;
    // Particles: sparks fly bright, dust hangs pale.
    for (const p of race.particles) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255,190,60,${a})`;
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      } else {
        ctx.fillStyle = `rgba(200,190,150,${a * 0.45})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 9 * (1 - a * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Cars, slowest first so the leader draws on top.
    const order = race.cars.map((_, i) => i).sort((a, b) => race.positions[a] - race.positions[b]).reverse();
    for (const i of order) this.drawCar(ctx, race.cars[i], i === race.playerIndex);
    ctx.restore();
    ctx.restore();
  }

  drawTrack(ctx, track) {
    const pts = track.points;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
    };
    // Grass verge, then asphalt, then the white edge lines.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = '#3f7a3a';
    ctx.lineWidth = track.width + 26;
    ctx.stroke();
    path();
    ctx.strokeStyle = '#3a3f46';
    ctx.lineWidth = track.width;
    ctx.stroke();
    // Centre dashes, so speed reads even on a straight.
    ctx.setLineDash([26, 34]);
    path();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);
    path();
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Red/white curbs on the outside of the sharpest corners.
    for (let i = 0; i < pts.length; i += 16) {
      const turn = Math.abs(track.turnAhead(track.cum[i], 120));
      if (turn < 0.45) continue;
      const a = pts[i];
      const b = pts[(i + 8) % pts.length];
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.strokeStyle = (i / 16) % 2 === 0 ? '#d33' : '#f2f2f2';
      ctx.lineWidth = 10;
      ctx.stroke();
    }
    // Start/finish: a checkered band across the asphalt.
    const start = track.startPose();
    const nx = -Math.sin(start.heading);
    const ny = Math.cos(start.heading);
    const half = track.halfWidth;
    const cols = 8;
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < 2; r += 1) {
        const on = (c + r) % 2 === 0;
        ctx.fillStyle = on ? '#111' : '#f5f5f5';
        const lx = start.x + nx * (-half + (c * track.width) / cols) - Math.cos(start.heading) * (r * 9 - 9);
        const ly = start.y + ny * (-half + (c * track.width) / cols) - Math.sin(start.heading) * (r * 9 - 9);
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(start.heading);
        ctx.fillRect(0, 0, 9, track.width / cols);
        ctx.restore();
      }
    }
    // Direction chevrons on the straights, pointing the way around.
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < pts.length; i += 90) {
      const a = pts[i];
      const h = track.headingAt(i);
      ctx.save();
      ctx.translate(a[0], a[1]);
      ctx.rotate(h);
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-8, -11);
      ctx.lineTo(-8, 11);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  /** One car: a body shaped by its silhouette, a nose, a wing, a number, headlights. */
  drawCar(ctx, car, isPlayer) {
    const L = CAR_BODY.length;
    const W = CAR_BODY.width;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.roundRect(-L / 2 + 3, -W / 2 + 4, L, W, 7);
    ctx.fill();
    // Body: a wedge nose for Comet, a stubby body for Badger, a balanced shape for Vesper.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    if (car.def.id === 'comet') {
      ctx.moveTo(L / 2 + 4, 0);
      ctx.lineTo(L / 2 - 8, -W / 2 + 2);
      ctx.lineTo(-L / 2 + 4, -W / 2 + 2);
      ctx.lineTo(-L / 2, -W / 2 + 8);
      ctx.lineTo(-L / 2, W / 2 - 8);
      ctx.lineTo(-L / 2 + 4, W / 2 - 2);
      ctx.lineTo(L / 2 - 8, W / 2 - 2);
    } else if (car.def.id === 'badger') {
      ctx.roundRect(-L / 2 + 6, -W / 2, L - 10, W, 9);
    } else {
      ctx.moveTo(L / 2, -W / 2 + 6);
      ctx.lineTo(L / 2 - 10, -W / 2);
      ctx.lineTo(-L / 2, -W / 2);
      ctx.lineTo(-L / 2, W / 2);
      ctx.lineTo(L / 2 - 10, W / 2);
      ctx.lineTo(L / 2, W / 2 - 6);
    }
    ctx.closePath();
    ctx.fill();
    // Cockpit and stripe.
    ctx.fillStyle = 'rgba(10,14,20,0.85)';
    ctx.beginPath();
    ctx.roundRect(-6, -W / 2 + 5, 14, W - 10, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(-2, -W / 2 + 2, 3, W - 4);
    // Rear wing.
    ctx.fillStyle = car.def.dark ?? '#222';
    ctx.fillRect(-L / 2 - 2, -W / 2 - 2, 5, W + 4);
    // Headlights, taillights.
    ctx.fillStyle = '#fff8c0';
    ctx.fillRect(L / 2 - 3, -W / 2 + 3, 3, 4);
    ctx.fillRect(L / 2 - 3, W / 2 - 7, 3, 4);
    ctx.fillStyle = '#ff2e2e';
    ctx.fillRect(-L / 2, -W / 2 + 3, 3, 4);
    ctx.fillRect(-L / 2, W / 2 - 7, 3, 4);
    // Player marker: a small ring so the eye finds its own car in a pack.
    if (isPlayer) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, L * 0.72, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHud(ctx, race) {
    const { width } = VIEW;
    const player = race.player;
    const lap = Math.min(race.lapOf[race.playerIndex] + 1, RACE_LAPS);
    const pos = race.positions[race.playerIndex];
    // Top bar: position left, lap and time centre, speed right.
    ctx.fillStyle = 'rgba(8,12,16,0.72)';
    ctx.fillRect(0, 0, width, 64);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = POS_COLORS[pos - 1];
    ctx.font = '700 34px system-ui, sans-serif';
    ctx.fillText(ORDINAL[pos - 1], 20, 34);
    ctx.fillStyle = '#dfe6ee';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(`/ ${race.cars.length}`, 76, 36);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(`LAP ${lap}/${RACE_LAPS}`, width / 2 - 130, 24);
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(`TIME ${formatTime(race.raceTime)}`, width / 2 - 130, 48);
    ctx.fillStyle = '#fff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(`BEST ${formatTime(race.bestLap)}`, width / 2 + 130, 24);
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(`LAST ${formatTime(race.lastLap)}`, width / 2 + 130, 48);
    // Speed, big, top right — and a bar under it.
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    ctx.font = '700 40px system-ui, sans-serif';
    ctx.fillText(`${kmh(player.speed)}`, width - 66, 30);
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('km/h', width - 20, 30);
    const ratio = Math.min(1, Math.abs(player.speed) / player.def.topSpeed);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(width - 220, 52, 200, 6);
    ctx.fillStyle = player.offTrack ? '#e0a13c' : '#37d67a';
    ctx.fillRect(width - 220, 52, 200 * ratio, 6);
    // Drift / off-track callouts, right under the top bar.
    if (player.drifting) this.callout(ctx, width / 2, 92, 'DRIFT!', '#ffb020');
    else if (player.offTrack) this.callout(ctx, width / 2, 92, 'OFF TRACK — SLOWING', '#e0a13c');
    else if (player.scraping) this.callout(ctx, width / 2, 92, 'WALL SCRAPE', '#ff5a5a');
    // Score and message.
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd34d';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(`SCORE ${race.score}`, 20, 86);
    if (race.message && race.raceTime - race.messageAt < 3) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(race.message, width / 2, 122);
    }
    this.drawMinimap(ctx, race);
    // Controls hint, bottom left, out of the road.
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText('WASD / arrows drive · SPACE drift · P pause · R restart · M mute', 16, VIEW.height - 16);
  }

  callout(ctx, x, y, text, color) {
    ctx.font = '800 18px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 24;
    ctx.fillStyle = 'rgba(8,12,16,0.75)';
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 16, w, 32, 8);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
  }

  drawMinimap(ctx, race) {
    const mw = 230;
    const mh = 150;
    const x0 = VIEW.width - mw - 16;
    const y0 = VIEW.height - mh - 16;
    ctx.fillStyle = 'rgba(8,12,16,0.72)';
    ctx.beginPath();
    ctx.roundRect(x0, y0, mw, mh, 10);
    ctx.fill();
    const sx = (mw - 24) / WORLD.width;
    const sy = (mh - 24) / WORLD.height;
    const s = Math.min(sx, sy);
    const ox = x0 + (mw - WORLD.width * s) / 2;
    const oy = y0 + (mh - WORLD.height * s) / 2;
    const track = race.track;
    ctx.strokeStyle = '#8a939e';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.points.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(ox + px * s, oy + py * s);
      else ctx.lineTo(ox + px * s, oy + py * s);
    });
    ctx.closePath();
    ctx.stroke();
    for (let i = 0; i < race.cars.length; i += 1) {
      const car = race.cars[i];
      ctx.fillStyle = i === race.playerIndex ? '#fff' : car.color;
      ctx.beginPath();
      ctx.arc(ox + car.x * s, oy + car.y * s, i === race.playerIndex ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (i === race.playerIndex) {
        ctx.strokeStyle = '#ffb020';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ox + car.x * s, oy + car.y * s, 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  drawCountdown(ctx, race) {
    const { width, height } = VIEW;
    ctx.fillStyle = 'rgba(8,12,16,0.45)';
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText('GET READY', width / 2, height / 2 - 90);
    // Three lights, then green.
    for (let i = 0; i < LIGHTS; i += 1) {
      const x = width / 2 + (i - 1) * 84;
      const lit = race.lights > i;
      ctx.fillStyle = '#222';
      ctx.beginPath();
      ctx.arc(x, height / 2 - 20, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit ? '#ff2e2e' : '#3a3f46';
      ctx.beginPath();
      ctx.arc(x, height / 2 - 20, 24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('Hold W to launch — lights out means GO', width / 2, height / 2 + 60);
    this.drawHud(ctx, race);
  }

  drawTitle(ctx, race, selected) {
    const { width, height } = VIEW;
    const tracks = TRACKS;
    ctx.fillStyle = 'rgba(6,10,14,0.62)';
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd34d';
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.fillText('KESTREL GP', width / 2, 108);
    ctx.fillStyle = '#fff';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('A top-down circuit racer — 3 laps, 4 cars, one flag.', width / 2, 146);
    // Car cards: one per car, showing its silhouette, name and deal.
    const cardW = 250;
    const gap = 24;
    const total = cardW * CARS.length + gap * (CARS.length - 1);
    const x0 = (width - total) / 2;
    const cardY = 190;
    const cardH = 210;
    for (let i = 0; i < CARS.length; i += 1) {
      const def = CARS[i];
      const x = x0 + i * (cardW + gap);
      const chosen = selected.car === i;
      ctx.fillStyle = chosen ? 'rgba(255,179,32,0.22)' : 'rgba(255,255,255,0.07)';
      ctx.strokeStyle = chosen ? '#ffb020' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = chosen ? 3 : 1;
      ctx.beginPath();
      ctx.roundRect(x, cardY, cardW, cardH, 10);
      ctx.fill();
      ctx.stroke();
      // The car's silhouette, drawn large enough to tell apart.
      ctx.save();
      ctx.translate(x + cardW / 2, cardY + 62);
      ctx.rotate(-0.35);
      const ghost = { x: 0, y: 0, heading: 0, def, color: def.color };
      this.drawCar(ctx, ghost, false);
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(def.name.toUpperCase(), x + cardW / 2, cardY + 138);
      ctx.fillStyle = '#b8c4d0';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.fillText(def.blurb, x + cardW / 2, cardY + 162, cardW - 28);
      ctx.fillStyle = '#8a939e';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(
        `TOP ${kmh(def.topSpeed)} km/h · GRIP ${def.grip.toFixed(1)}`,
        x + cardW / 2, cardY + 188,
      );
    }
    // Track cards.
    const trackY = 470;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('TRACK', width / 2, trackY - 8);
    const tw = 360;
    const tgap = 24;
    const tx0 = (width - (tw * 2 + tgap)) / 2;
    for (let i = 0; i < tracks.length; i += 1) {
      const def = tracks[i];
      const x = tx0 + i * (tw + tgap);
      const chosen = selected.track === i;
      ctx.fillStyle = chosen ? 'rgba(255,179,32,0.22)' : 'rgba(255,255,255,0.07)';
      ctx.strokeStyle = chosen ? '#ffb020' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = chosen ? 3 : 1;
      ctx.beginPath();
      ctx.roundRect(x, trackY + 8, tw, 96, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '700 19px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(def.name, x + 18, trackY + 40);
      ctx.fillStyle = '#b8c4d0';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.fillText(def.tagline, x + 18, trackY + 66, tw - 36);
      ctx.fillStyle = '#8a939e';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(`${RACE_LAPS} laps · ${def.lengthKm} km lap`, x + 18, trackY + 88);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd34d';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText('Click a car and a track — then press ENTER to race', width / 2, 622);
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '500 15px system-ui, sans-serif';
    ctx.fillText('WASD / arrows drive · SPACE drift · P pause · R restart · M mute', width / 2, 652);
  }

  drawPaused(ctx, race) {
    const { width, height } = VIEW;
    ctx.fillStyle = 'rgba(6,10,14,0.6)';
    ctx.fillRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText('PAUSED', width / 2, height / 2 - 20);
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('P to resume · R to restart · Esc for the menu', width / 2, height / 2 + 24);
    void race;
  }

  drawFinished(ctx, race) {
    const { width, height } = VIEW;
    ctx.fillStyle = 'rgba(6,10,14,0.68)';
    ctx.fillRect(0, 0, width, height);
    const pos = race.positions[race.playerIndex];
    ctx.textAlign = 'center';
    ctx.fillStyle = pos === 1 ? '#ffd34d' : '#fff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText(pos === 1 ? 'YOU WIN!' : `FINISHED ${ORDINAL[pos - 1]}`, width / 2, 120);
    ctx.fillStyle = '#fff';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText(`Total time ${formatTime(race.raceTime)} · Best lap ${formatTime(race.bestLap)} · Score ${race.score}`, width / 2, 158);
    // Standings, in finish order.
    const order = race.finishOrder.length ? race.finishOrder : race.cars.map((_, i) => i);
    const rowH = 44;
    const tableW = 560;
    const tx = (width - tableW) / 2;
    ctx.font = '700 19px system-ui, sans-serif';
    order.forEach((carIndex, rank) => {
      const y = 210 + rank * rowH;
      const car = race.cars[carIndex];
      const isPlayer = carIndex === race.playerIndex;
      ctx.fillStyle = isPlayer ? 'rgba(255,179,32,0.18)' : 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      ctx.roundRect(tx, y, tableW, rowH - 8, 8);
      ctx.fill();
      ctx.fillStyle = POS_COLORS[rank];
      ctx.textAlign = 'left';
      ctx.fillText(ORDINAL[rank], tx + 18, y + 18);
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(tx + 96, y + 17, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillText(isPlayer ? 'YOU' : car.def.name.toUpperCase(), tx + 118, y + 18);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#b8c4d0';
      const lapText = carIndex === race.playerIndex
        ? `Best ${formatTime(race.bestLap)}`
        : (race.lapTimes[0] ? '' : '');
      ctx.fillText(lapText, tx + tableW - 18, y + 18);
    });
    // Lap times.
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9fb2c3';
    ctx.font = '600 16px system-ui, sans-serif';
    const laps = race.lapTimes.map((t, i) => `Lap ${i + 1} ${formatTime(t)}`).join('   ·   ');
    ctx.fillText(laps || 'No laps recorded', width / 2, 210 + order.length * rowH + 16);
    ctx.fillStyle = '#ffd34d';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText('R to race again · Esc for the menu', width / 2, height - 64);
  }
}
