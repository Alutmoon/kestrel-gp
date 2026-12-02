// Kestrel GP — entry point. Owns the canvas, the game loop, the title-screen selection
// (car + track, keyboard or mouse) and the ?shot= scenes. The race itself lives in race.js.

import { CARS, RACE_LAPS, STEP, TRACKS, VIEW } from './config.js';
import { raceProgress } from './car.js';
import { Track } from './track.js';
import { Input, KEY_BACK, KEY_CONFIRM, KEY_DOWN, KEY_DRIFT, KEY_LEFT, KEY_MUTE, KEY_PAUSE, KEY_RESTART, KEY_RIGHT, KEY_UP } from './input.js';
import { Race, SCREEN_COUNTDOWN, SCREEN_FINISHED, SCREEN_PAUSED, SCREEN_RACE, SCREEN_TITLE } from './race.js';
import { Renderer } from './render.js';
import { Sound } from './audio.js';
import { stageShot } from './shots.js';
import { timeSeed } from './random.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const seedParam = Number(params.get('seed') ?? '0');
const seed = Number.isFinite(seedParam) && seedParam !== 0 ? seedParam : timeSeed();

/** Size the canvas backing store to the window, keeping the game's 1280x720 view. */
function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(VIEW.width * dpr);
  canvas.height = Math.round(VIEW.height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
fitCanvas();
window.addEventListener('resize', fitCanvas);
canvas.focus();

const input = new Input(canvas);
const sound = new Sound();
const renderer = new Renderer(canvas);
/** Track geometry objects, one per track definition, shared by the race and the renderer. */
const tracks = TRACKS.map((def) => new Track(def));

/** The selection on the title screen: a car index and a track index. */
const selected = { car: 0, track: 0 };
let race = new Race(TRACKS[selected.track], CARS[selected.car], seed);
renderer.snapCamera(race);

/** Announce state changes for screen readers. */
function announce(text) {
  if (status) status.textContent = text;
}

/** Rebuild the race from the title screen's selection. */
function rebuildRace() {
  race = new Race(TRACKS[selected.track], CARS[selected.car], timeSeed());
  renderer.snapCamera(race);
}

/** Read the player's drive input for this step. */
function playerDrive() {
  // Test hook (?autopilot=1): the autopilot drives, so a playtest can run a real race
  // through the same input path a human uses. Never on by default.
  if (params.get('autopilot') === '1') return race.autopilotDrive(race.player);
  const throttle = input.down(KEY_UP) ? 1 : input.down(KEY_DOWN) ? -1 : 0;
  const steer = input.down(KEY_LEFT) ? -1 : input.down(KEY_RIGHT) ? 1 : 0;
  return { throttle, steer, drift: input.down(KEY_DRIFT) };
}

/** Handle the title screen: arrow keys move the selection, Enter races, clicks pick. */
function titleInput() {
  if (input.hit(KEY_LEFT)) selected.car = (selected.car + CARS.length - 1) % CARS.length;
  if (input.hit(KEY_RIGHT)) selected.car = (selected.car + 1) % CARS.length;
  if (input.hit(KEY_UP)) selected.track = (selected.track + TRACKS.length - 1) % TRACKS.length;
  if (input.hit(KEY_DOWN)) selected.track = (selected.track + 1) % TRACKS.length;
  // Clickable cards: car cards row, track cards row (same geometry as render.js draws).
  const cardW = 250;
  const gap = 24;
  const total = cardW * CARS.length + gap * (CARS.length - 1);
  const x0 = (VIEW.width - total) / 2;
  for (let i = 0; i < CARS.length; i += 1) {
    if (input.button(`car-${i}`, x0 + i * (cardW + gap), 190, cardW, 210)) selected.car = i;
  }
  const tw = 360;
  const tgap = 24;
  const tx0 = (VIEW.width - (tw * 2 + tgap)) / 2;
  for (let i = 0; i < TRACKS.length; i += 1) {
    if (input.button(`track-${i}`, tx0 + i * (tw + tgap), 478, tw, 96)) selected.track = i;
  }
  if (CARS[selected.car] !== race.carDef || TRACKS[selected.track] !== race.track.def) rebuildRaceIfNeeded();
  if (input.hit(KEY_CONFIRM)) {
    sound.ensure();
    race.startRace();
    announce('Race started. Three lights, then go.');
  }
}

/** The title screen's race is rebuilt only when the selection actually changed. */
function rebuildRaceIfNeeded() {
  if (race.carDef !== CARS[selected.car] || race.track.def !== TRACKS[selected.track]) rebuildRace();
}

/** Handle keys that work in every screen. */
function globalInput() {
  if (input.hit(KEY_MUTE)) {
    sound.ensure();
    const muted = sound.toggleMute();
    announce(muted ? 'Sound muted.' : 'Sound on.');
  }
  if (input.hit(KEY_RESTART) && (race.screen === SCREEN_RACE || race.screen === SCREEN_PAUSED || race.screen === SCREEN_FINISHED)) {
    sound.ensure();
    race.startRace();
    announce('Race restarted.');
  }
  if (input.hit(KEY_BACK) && (race.screen === SCREEN_PAUSED || race.screen === SCREEN_FINISHED)) {
    rebuildRace();
    race.screen = SCREEN_TITLE;
    announce('Back to the menu.');
  }
  if (input.hit(KEY_PAUSE)) {
    if (race.screen === SCREEN_RACE) {
      race.screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (race.screen === SCREEN_PAUSED) {
      race.screen = SCREEN_RACE;
      announce('Resumed.');
    }
  }
}

/** React to the race's events: sounds and one-line announcements. */
function handleEvents() {
  for (const event of race.events) {
    if (event.type === 'light') sound.light();
    if (event.type === 'go') {
      sound.go();
      race.announce('GO!');
    }
    if (event.type === 'lap') {
      sound.lap();
      race.announce(`LAP ${event.lap} — ${event.time.toFixed(3)}`);
    }
    if (event.type === 'overtake') {
      race.announce(`P${event.position} — overtake! +25`);
    }
    if (event.type === 'scrape') sound.scrape();
    if (event.type === 'finish') {
      sound.finish();
      announce(`Finished ${event.position === 1 ? 'first' : `in position ${event.position}`}.`);
    }
  }
}

let last = performance.now();
let accumulator = 0;

/** One animation frame: input, fixed steps, sound, draw. */
function frame(now) {
  const elapsed = Math.min(0.1, (now - last) / 1000);
  last = now;
  accumulator += elapsed;
  globalInput();
  if (race.screen === SCREEN_TITLE) titleInput();
  let steps = 0;
  while (accumulator >= STEP && steps < 5) {
    accumulator -= STEP;
    steps += 1;
    if (race.screen === SCREEN_COUNTDOWN || race.screen === SCREEN_RACE) {
      race.step(STEP, playerDrive());
      handleEvents();
    }
  }
  if (steps === 5) accumulator = 0;
  if (race.screen === SCREEN_RACE || race.screen === SCREEN_COUNTDOWN) renderer.updateCamera(race);
  const player = race.player;
  sound.update(player.speed, player.def.topSpeed, player.drifting, player.scraping, race.screen === SCREEN_RACE);
  renderer.draw(race, tracks, selected);
  input.endFrame();
  requestAnimationFrame(frame);
}

// Test hook the playtest harness reads: a snapshot of the live race state.
// (Harmless in play; it only reports numbers the HUD already shows.)
window.__kestrel = {
  state: () => ({
    screen: race.screen,
    speed: race.player.speed,
    lap: Math.min(race.lapOf[race.playerIndex] + 1, RACE_LAPS),
    position: race.positions[race.playerIndex],
    time: race.raceTime,
    along: race.player.along,
    progress: raceProgress(race.player, race.lapOf[race.playerIndex]),
    best: race.bestLap,
    track: race.track.def.id,
    car: race.player.def.id,
    marks: race.marks.length,
    drifting: race.player.drifting,
  }),
};

// ---- Screenshot mode: stage one scene, draw one frame, stop. ----
if (shotName) {
  const shotTrack = shotName === 'drift' ? 1 : 0;
  race = new Race(TRACKS[shotTrack], CARS[0], 7);
  const staged = stageShot(shotName, race);
  renderer.snapCamera(race);
  // The action shots are taken from further back than a driver sits: the cover has
  // to show the track's shape, not just the car on it.
  if (shotName === 'race' || shotName === 'drift') renderer.camera.zoom = 0.6;
  renderer.draw(race, tracks, selected);
  announce(`Screenshot scene: ${shotName}.`);
} else {
  announce('Kestrel GP. Choose a car and a track, then press Enter to race.');
  requestAnimationFrame(frame);
}
