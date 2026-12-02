// Kestrel GP — configuration: world size, tracks, cars, race rules.
// Everything a race needs to be tuned lives here; no other file holds a magic number.

/** Fixed simulation step, seconds. The render loop accumulates real time into steps of this size. */
export const STEP = 1 / 60;
/** Race length in laps. */
export const RACE_LAPS = 3;
/** How many cars line up, player included. */
export const FIELD_SIZE = 4;
/** Canvas the game draws into (CSS pixels; the canvas backing store is scaled by devicePixelRatio). */
export const VIEW = { width: 1280, height: 720 };
/** World size, in the same units as the track points below. */
export const WORLD = { width: 2600, height: 1700 };

/**
 * A track is a closed loop of control points. The game smooths them with a Catmull-Rom
 * spline into a dense centreline, so a corner is only ever as sharp as its control points say.
 * Points run clockwise, starting on the start/finish straight, so lap 1 begins heading right.
 */
export const TRACKS = [
  {
    id: 'kestrel',
    name: 'Kestrel Loop',
    tagline: 'Hairpin, S-curves, one long sweeper — brake early, carry speed out.',
    width: 96,
    lengthKm: 5.4,
    points: [
      [480, 1450], [1080, 1450], [1680, 1450], [2120, 1420], [2340, 1260],
      [2390, 1000], [2290, 790], [2060, 700], [1980, 520], [1740, 430],
      [1490, 480], [1290, 380], [1040, 360], [800, 420], [650, 560],
      [600, 800], [450, 950], [350, 1150], [380, 1330], [430, 1450],
    ],
  },
  {
    id: 'comet',
    name: 'Comet Oval',
    tagline: 'Fast and wide, one kink to catch you out — flat out, then trust the grip.',
    width: 110,
    lengthKm: 5.3,
    points: [
      [420, 1300], [1100, 1400], [1900, 1360], [2280, 1150], [2400, 820],
      [2320, 540], [1980, 400], [1700, 520], [1450, 400], [950, 400],
      [560, 540], [360, 880], [380, 1150],
    ],
  },
];

/**
 * The three cars. Each is a different silhouette and a different deal:
 * Vesper is balanced, Comet is fastest in a straight line and loosest in a corner,
 * Badger grips hardest and accelerates quickest but tops out early.
 * topSpeed is px/s; accel px/s^2; grip pulls velocity toward the nose (1 = glued, 0 = ice).
 */
export const CARS = [
  {
    id: 'vesper', name: 'Vesper', color: '#ffb020', dark: '#8a5a00',
    topSpeed: 620, accel: 430, grip: 7.5, turn: 3.4,
    blurb: 'Balanced — quick everywhere, loose nowhere.',
  },
  {
    id: 'comet', name: 'Comet', color: '#3f7dff', dark: '#173a8a',
    topSpeed: 700, accel: 380, grip: 6.2, turn: 3.0,
    blurb: 'Fastest top speed, laziest in the corners.',
  },
  {
    id: 'badger', name: 'Badger', color: '#19c2b8', dark: '#075e59',
    topSpeed: 560, accel: 520, grip: 9.0, turn: 3.9,
    blurb: 'Grips and launches — tops out early.',
  },
  {
    id: 'wasp', name: 'Wasp', color: '#ff7a3c', dark: '#7a2e00',
    topSpeed: 645, accel: 460, grip: 8.2, turn: 3.6,
    blurb: 'Quick off the line, tidy through the fast stuff.',
  },
];

/** The rivals' colours: three cars the player never drives, told apart at a glance. */
export const RIVAL_COLORS = ['#e14fd8', '#3f7dff', '#7ee081'];

/** Physics shared by every car. */
export const CAR_BODY = { length: 46, width: 24 };
export const PHYSICS = {
  /** Reverse is capped well below forward speed. */
  reverseTop: 180,
  /** Braking while moving forward. */
  brake: 700,
  /** Steering only bites while the car is moving; this is the speed where it reaches full bite. */
  steerSpeed: 260,
  /** Handbrake: grip falls to this while held, so the tail steps out. */
  driftGrip: 1.6,
  /** Off the asphalt the car is dragged toward this speed. */
  grassTop: 240,
  /** Grass drag, per second. */
  grassDrag: 1.6,
  /** A wall scrape keeps this much of the speed along the wall. */
  wallKeep: 0.62,
  /** Car-to-car shove. */
  bump: 260,
};

/** Scoring: a clean overtake is worth points; the race itself is decided by the clock. */
export const POINTS = { overtake: 25, bestLap: 100, win: 250 };
