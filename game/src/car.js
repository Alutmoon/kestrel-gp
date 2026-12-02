// One racing car: position, heading, velocity, and the arcade physics that move it.
// The model is deliberately simple — forward speed along the nose, lateral velocity bled
// off by grip — so a drift is a grip number falling, and a scrape is a position clamp.

import { CAR_BODY, PHYSICS } from './config.js';
import { angleDiff } from './track.js';

/** Clamp a value into [min, max]. */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export class Car {
  constructor(def, color) {
    this.def = def;
    this.color = color;
    this.x = 0;
    this.y = 0;
    this.heading = 0;
    /** Velocity vector, world space. */
    this.vx = 0;
    this.vy = 0;
    /** Distance along the lap of the nearest centreline point (updated by the race). */
    this.along = 0;
    /** Nearest centreline index, a hint for the next query. */
    this.nearIndex = 0;
    /** Signed lateral offset from the centreline. */
    this.side = 0;
    /** True while the car is off the asphalt. */
    this.offTrack = false;
    /** True while the car is scraping a wall this step. */
    this.scraping = false;
    /** True while the tail is out (handbrake or low grip at speed). */
    this.drifting = false;
    /** Speed along the nose, px/s; negative is reversing. */
    this.speed = 0;
  }

  /**
   * Place the car on the grid: slot 0 is the front, each slot behind and offset sideways.
   * Slots sit ON the centreline behind the start line (the track curves just before it,
   * so stepping back along the start heading would strand a car in the grass).
   */
  placeOnGrid(track, slot) {
    const back = 70 + slot * 64;
    const lateral = slot % 2 === 0 ? -34 : 34;
    const along = track.length - back;
    const [px, py] = track.pointAt(along);
    const heading = track.headingAt(track.indexAt(along));
    const nx = -Math.sin(heading);
    const ny = Math.cos(heading);
    this.x = px + nx * lateral;
    this.y = py + ny * lateral;
    this.heading = heading;
    this.vx = 0;
    this.vy = 0;
    this.speed = 0;
    this.nearIndex = track.indexAt(along);
    this.along = along;
    this.side = lateral;
    this.offTrack = false;
    this.scraping = false;
    this.drifting = false;
  }

  /**
   * One step. `drive` is { throttle: -1..1, steer: -1..1, drift: boolean }.
   * Returns an event bag the race turns into particles and sound.
   *
   * The model: steering rotates the nose, and the velocity vector does NOT rotate
   * with it — it keeps its world direction, so turning at speed opens a slip angle
   * between nose and travel. Grip bleeds that lateral velocity off, pulling the
   * travel back behind the nose; a handbrake cuts the grip, so the tail steps out
   * and the car slides. (An earlier version rebuilt the velocity from the new nose,
   * which rotated the travel with the steering and made the handbrake a no-op.)
   */
  step(dt, drive, track) {
    const def = this.def;

    // Steering rotates the nose. How much it bites depends on speed; a stopped car cannot turn.
    const steerAuthority = clamp(Math.abs(this.speed) / PHYSICS.steerSpeed, 0, 1);
    const steerSign = this.speed >= 0 ? 1 : -1;
    this.heading += drive.steer * def.turn * steerAuthority * steerSign * dt;

    // Split the (unchanged) velocity into forward and lateral parts against the new nose.
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    let forward = this.vx * fx + this.vy * fy;
    let lateral = -this.vx * fy + this.vy * fx;

    // Engine and brakes act along the nose.
    if (drive.throttle > 0) forward += def.accel * drive.throttle * dt;
    else if (drive.throttle < 0) {
      if (forward > 5) forward += PHYSICS.brake * drive.throttle * dt;
      else forward += def.accel * 0.55 * drive.throttle * dt; // reversing
    }
    if (forward > def.topSpeed) forward = def.topSpeed;
    if (forward < -PHYSICS.reverseTop) forward = -PHYSICS.reverseTop;

    // Grip: pull the lateral velocity toward zero. A handbrake cuts it hard.
    const grip = drive.drift ? PHYSICS.driftGrip : def.grip;
    lateral -= lateral * Math.min(1, grip * dt);
    this.drifting = drive.drift && Math.abs(forward) > 200 && Math.abs(lateral) > 40;

    // Rebuild the world velocity from the nose and the (decayed) split.
    this.vx = fx * forward - fy * lateral;
    this.vy = fy * forward + fx * lateral;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.speed = forward;

    // Where am I relative to the track?
    const near = track.nearest(this.x, this.y, this.nearIndex);
    this.nearIndex = near.index;
    this.along = near.along;
    this.side = near.side;
    this.offTrack = near.dist > track.halfWidth;
    this.scraping = false;

    // Grass: drag toward a low top speed and kick up dust.
    if (this.offTrack) {
      const drag = Math.exp(-PHYSICS.grassDrag * dt);
      this.vx *= drag;
      this.vy *= drag;
      if (Math.abs(forward) > PHYSICS.grassTop) {
        const scale = PHYSICS.grassTop / Math.max(1, Math.abs(forward));
        this.vx *= scale;
        this.vy *= scale;
        this.speed *= scale;
      }
    }

    // Wall: the track's edge is a hard wall a little past the asphalt. Push the car back
    // onto it, keep the along-wall speed, kill the into-wall speed, and spark.
    const wallAt = track.halfWidth + CAR_BODY.width * 0.55;
    if (near.dist > wallAt) {
      const over = near.dist - wallAt;
      const dx = (near.px - this.x) / Math.max(1e-6, near.dist);
      const dy = (near.py - this.y) / Math.max(1e-6, near.dist);
      this.x += dx * over;
      this.y += dy * over;
      const intoWall = this.vx * -dx + this.vy * -dy;
      if (intoWall > 0) {
        this.vx += dx * intoWall * (1 - PHYSICS.wallKeep);
        this.vy += dy * intoWall * (1 - PHYSICS.wallKeep);
        this.vx *= PHYSICS.wallKeep + (1 - PHYSICS.wallKeep) * 0.4;
        this.vy *= PHYSICS.wallKeep + (1 - PHYSICS.wallKeep) * 0.4;
        this.scraping = true;
      }
      // Re-measure after the push so the next step's hint is honest.
      const again = track.nearest(this.x, this.y, this.nearIndex);
      this.nearIndex = again.index;
      this.along = again.along;
      this.side = again.side;
    }

    return { offTrack: this.offTrack, scraping: this.scraping, drifting: this.drifting };
  }
}

/** Push two overlapping cars apart and trade a little speed between them. */
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = CAR_BODY.length * 0.82;
  if (dist === 0 || dist >= min) return;
  const nx = dx / dist;
  const ny = dy / dist;
  const push = (min - dist) / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = (-rel / 2) * 0.6;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  }
}

/** How far a car has genuinely progressed in the race: laps, then distance along the lap. */
export function raceProgress(car, lap) {
  return lap * 1e9 + car.along;
}
