// The race itself: its screens, countdown, laps, positions, timing, the three AI rivals,
// and the particles a race leaves behind (tyre marks, sparks, dust).
// A Race owns Cars and a Track and knows nothing about the canvas; render.js draws it.

import { CARS, FIELD_SIZE, POINTS, RACE_LAPS } from './config.js';
import { RIVAL_COLORS } from './config.js';
import { Car, clamp, raceProgress, separateCars } from './car.js';
import { Track, angleDiff } from './track.js';
import { makeRandom, timeSeed } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_FINISHED = 'finished';

/** Countdown light timings, seconds. */
const LIGHT_INTERVAL = 0.8;
export const LIGHTS = 3;

/** A sector must be passed in order before the next lap counts. */
const SECTOR_COUNT = 8;

/** Tyre marks fade after this many seconds; at most this many are kept. */
const MARK_LIFE = 14;
const MAX_MARKS = 900;

/** A rival's racing line offset from the centreline, px. */
const RIVAL_OFFSETS = [-26, 22, -8];

export class Race {
  constructor(trackDef, carDef, seed) {
    this.track = new Track(trackDef);
    this.carDef = carDef;
    this.random = makeRandom(seed ?? timeSeed());
    this.screen = SCREEN_TITLE;
    this.cars = [];
    this.playerIndex = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.lastLap = null;
    this.raceTime = 0;
    this.lapStart = 0;
    this.countdown = 0;
    this.lights = 0;
    this.finished = false;
    this.playerFinishTime = 0;
    this.finishOrder = [];
    this.positions = [];
    this.score = 0;
    this.overtakes = 0;
    this.marks = [];
    this.particles = [];
    this.events = [];
    this.message = '';
    this.messageAt = 0;
    this.sectorPassed = [];
    this.lapOf = [];
    this.progressOf = [];
    this.buildField();
  }

  /** Line the cars up on the grid; the player starts last, so there is always a race to win. */
  buildField() {
    this.cars = [];
    const rivals = [...CARS].filter((c) => c.id !== this.carDef.id);
    const field = [this.carDef, ...rivals.slice(0, FIELD_SIZE - 1)];
    for (let i = 0; i < FIELD_SIZE; i += 1) {
      const def = field[i];
      const color = i === 0 ? def.color : RIVAL_COLORS[i - 1];
      const car = new Car(def, color);
      car.placeOnGrid(this.track, FIELD_SIZE - 1 - i);
      this.cars.push(car);
    }
    this.lapOf = this.cars.map(() => 0);
    this.sectorPassed = this.cars.map(() => 0);
    this.progressOf = this.cars.map((car, i) => raceProgress(car, 0));
    this.positions = this.cars.map((_, i) => i + 1);
    this.finishOrder = [];
  }

  /** The player's car. */
  get player() { return this.cars[this.playerIndex]; }

  /** Start the countdown: three lights, then GO. */
  startRace() {
    this.screen = SCREEN_COUNTDOWN;
    this.countdown = 0;
    this.lights = 0;
    this.raceTime = 0;
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.lastLap = null;
    this.score = 0;
    this.overtakes = 0;
    this.finished = false;
    this.playerFinishTime = 0;
    this.finishOrder = [];
    this.marks = [];
    this.particles = [];
    this.events = [];
    this.buildField();
  }

  /** A rival's steering: aim at a point ahead on its own racing line, brake for the corner after it. */
  rivalDrive(car, index) {
    const lookAhead = 70 + Math.abs(car.speed) * 0.45;
    const offset = RIVAL_OFFSETS[index % RIVAL_OFFSETS.length];
    let target;
    let heading;
    if (car.offTrack) {
      // Off the asphalt, the racing line can wait: aim straight at the nearest
      // centreline point and come back on, instead of sliding along the wall.
      target = this.track.pointAt(car.along);
      heading = this.track.headingAt(this.track.indexAt(car.along));
    } else {
      target = this.track.pointAt(car.along + lookAhead);
      heading = this.track.headingAt(this.track.indexAt(car.along + lookAhead));
    }
    const tx = target[0] + -Math.sin(heading) * offset;
    const ty = target[1] + Math.cos(heading) * offset;
    const want = Math.atan2(ty - car.y, tx - car.x);
    const steer = clamp(angleDiff(want, car.heading) * 2.2, -1, 1);
    // Brake for the sharpest corner within braking distance: a corner's safe speed
    // falls as its heading change rises, and the car needs room to shed speed.
    // (Throttle -1 is the brake; 0.25 only coasts, and coasting never makes a hairpin.)
    let targetSpeed = car.def.topSpeed;
    for (let d = 60; d <= 420; d += 60) {
      const turn = Math.abs(this.track.turnAhead(car.along + d, 140));
      const cornerSpeed = 620 - Math.min(1, turn / 1.1) * 380;
      if (cornerSpeed < targetSpeed) targetSpeed = cornerSpeed;
    }
    // Rivals race at 97% pace: they brake a touch earlier and carry a touch less
    // speed, so a driver who brakes late and holds a line can catch and pass them.
    // The player gets no such discount — the gap is the race.
    if (index !== this.playerIndex) targetSpeed *= 0.97;
    let throttle = car.speed < targetSpeed ? 1 : -1;
    if (car.offTrack) throttle = Math.min(throttle, 0.6);
    if (car.speed < 40 && Math.abs(steer) < 0.3) throttle = 1;
    // Rubber-banding: a car far behind its reference gets a nudge, one far ahead eases
    // off, so the field stays close for a whole race instead of spreading out and
    // vanishing. A rival measures against the player; the player measures against the
    // leader, so the same deal runs both ways.
    const reference = index === this.playerIndex
      ? Math.max(...this.progressOf)
      : this.progressOf[this.playerIndex];
    const gap = reference - this.progressOf[index];
    if (gap > 500) throttle = 1;
    if (gap < -900) throttle = Math.min(throttle, 0.55);
    return { throttle, steer, drift: false };
  }

  /** The autopilot that drives the player's car for screenshots: a calm rival, on the racing line. */
  autopilotDrive(car) {
    return this.rivalDrive(car, 0);
  }

  /** One fixed step of the race. `playerDrive` is ignored until the lights go out. */
  step(dt, playerDrive) {
    this.events = [];
    if (this.screen === SCREEN_COUNTDOWN) {
      this.countdown += dt;
      const lit = Math.min(LIGHTS, Math.floor(this.countdown / LIGHT_INTERVAL) + 1);
      if (lit !== this.lights) {
        this.lights = lit;
        this.events.push({ type: 'light', lights: lit });
      }
      if (this.countdown >= LIGHTS * LIGHT_INTERVAL + 0.4) {
        this.screen = SCREEN_RACE;
        this.events.push({ type: 'go' });
      }
      return;
    }
    if (this.screen !== SCREEN_RACE) return;

    this.raceTime += dt;
    const before = [...this.positions];
    for (let i = 0; i < this.cars.length; i += 1) {
      const car = this.cars[i];
      const done = this.finishOrder.includes(i);
      // A finished car brakes to a stop where it finished; it no longer races.
      const drive = done
        ? { throttle: car.speed > 30 ? -1 : 0, steer: 0, drift: false }
        : (i === this.playerIndex ? playerDrive : this.rivalDrive(car, i));
      const held = this.screen === SCREEN_RACE;
      const result = car.step(dt, held ? drive : { throttle: 0, steer: 0, drift: false }, this.track);
      if (result.scraping) {
        this.spawnSparks(car);
        this.events.push({ type: 'scrape', car: i });
      }
      if (result.offTrack && Math.abs(car.speed) > 120) this.spawnDust(car);
      if (result.drifting) this.leaveMark(car);
      if (!done) this.updateLap(car, i);
    }
    for (let i = 0; i < this.cars.length; i += 1) {
      for (let j = i + 1; j < this.cars.length; j += 1) separateCars(this.cars[i], this.cars[j]);
    }
    this.updatePositions();
    // Overtakes pay points: the player passing a rival up the order.
    if (before[this.playerIndex] > this.positions[this.playerIndex]) {
      this.overtakes += 1;
      this.score += POINTS.overtake;
      this.events.push({ type: 'overtake', position: this.positions[this.playerIndex] });
    }
    this.ageParticles(dt);
    // Once the player is home, the stragglers get fifteen seconds; then the results stand.
    if (this.finished && this.raceTime - this.playerFinishTime > 15) {
      const order = this.cars.map((_, i) => i).sort((a, b) => this.progressOf[b] - this.progressOf[a]);
      for (const i of order) this.finishCar(i);
    }
    if (this.finished && this.finishOrder.length === this.cars.length) this.screen = SCREEN_FINISHED;
  }

  /** Sector and lap bookkeeping for one car. */
  updateLap(car, index) {
    const sectorSize = this.track.length / SECTOR_COUNT;
    const sector = Math.floor(car.along / sectorSize) % SECTOR_COUNT;
    const expected = this.sectorPassed[index] % SECTOR_COUNT;
    // Crossing the start line counts only after every sector in order.
    if (sector === 0 && this.sectorPassed[index] >= SECTOR_COUNT && car.along < sectorSize * 0.5) {
      this.completeLap(car, index);
      return;
    }
    if (sector === expected) this.sectorPassed[index] += 1;
  }

  completeLap(car, index) {
    this.sectorPassed[index] = 0;
    this.lapOf[index] += 1;
    if (index === this.playerIndex) {
      const lapTime = this.raceTime - this.lapStart;
      this.lapStart = this.raceTime;
      this.lastLap = lapTime;
      this.lapTimes.push(lapTime);
      if (this.bestLap === null || lapTime < this.bestLap) {
        this.bestLap = lapTime;
        this.score += POINTS.bestLap;
      }
      this.events.push({ type: 'lap', lap: this.lapOf[index], time: lapTime, best: this.bestLap });
      if (this.lapOf[index] >= RACE_LAPS) this.finishCar(index);
    } else if (this.lapOf[index] >= RACE_LAPS) {
      this.finishCar(index);
    }
  }

  finishCar(index) {
    if (this.finishOrder.includes(index)) return;
    this.finishOrder.push(index);
    if (index === this.playerIndex) {
      this.finished = true;
      this.playerFinishTime = this.raceTime;
      this.score += this.positions[index] === 1 ? POINTS.win : 0;
      this.events.push({ type: 'finish', position: this.positions[index], time: this.raceTime });
    }
  }

  updatePositions() {
    for (let i = 0; i < this.cars.length; i += 1) this.progressOf[i] = raceProgress(this.cars[i], this.lapOf[i]);
    // A finished car's place is its finish order, not its progress: a car coasting
    // past the line after finishing would otherwise out-rank the car that beat it
    // home. The rest are ranked by progress, as before.
    const finished = [...this.finishOrder];
    const racing = this.cars.map((_, i) => i)
      .filter((i) => !finished.includes(i))
      .sort((a, b) => this.progressOf[b] - this.progressOf[a]);
    const order = [...finished, ...racing];
    for (let rank = 0; rank < order.length; rank += 1) this.positions[order[rank]] = rank + 1;
  }

  /** Lay a tyre mark: the two rear wheels' positions this step, so the renderer can
   * join consecutive steps into a continuous trail. */
  leaveMark(car) {
    const rear = 16;
    const bx = car.x - Math.cos(car.heading) * rear;
    const by = car.y - Math.sin(car.heading) * rear;
    const px = -Math.sin(car.heading);
    const py = Math.cos(car.heading);
    this.marks.push({
      lx: bx + px * 8, ly: by + py * 8,
      rx: bx - px * 8, ry: by - py * 8,
      life: MARK_LIFE,
    });
    if (this.marks.length > MAX_MARKS) this.marks.splice(0, this.marks.length - MAX_MARKS);
  }

  spawnSparks(car) {
    for (let i = 0; i < 3; i += 1) {
      this.particles.push({
        kind: 'spark', x: car.x, y: car.y,
        vx: (this.random() - 0.5) * 320, vy: (this.random() - 0.5) * 320,
        life: 0.45, max: 0.45,
      });
    }
  }

  spawnDust(car) {
    this.particles.push({
      kind: 'dust', x: car.x - Math.cos(car.heading) * 18, y: car.y - Math.sin(car.heading) * 18,
      vx: (this.random() - 0.5) * 60, vy: (this.random() - 0.5) * 60,
      life: 0.7, max: 0.7,
    });
  }

  ageParticles(dt) {
    for (const mark of this.marks) mark.life -= dt;
    this.marks = this.marks.filter((m) => m.life > 0);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  /** Announce a line of text over the race for a few seconds. */
  announce(text) {
    this.message = text;
    this.messageAt = this.raceTime;
  }
}
