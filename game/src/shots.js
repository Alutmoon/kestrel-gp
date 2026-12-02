// The screenshot scenes behind ?shot=race|title|drift|finish. Each one plays the real
// rules forward from a fresh race for a fixed number of steps, the player's car steered
// by the same autopilot the rivals use, so the frame is what a short race really looks
// like and the same seed always gives the same frame.

import { STEP } from './config.js';
import { SCREEN_FINISHED, SCREEN_RACE, SCREEN_TITLE } from './race.js';

const SAMPLE = STEP;
/** How long the title scene idles on the grid before the shot is taken. */
const TITLE_SECONDS = 2;
/** How long the race scene runs before the shot: lap 2, on the start straight at
 * full speed, the field still bunched — the frame a race is recognised by. */
const RACE_SECONDS = 18;
/** The drift scene runs on the Comet Oval and holds the handbrake through one corner.
 * The shot lands about a second after the slide, while the tyre marks are still
 * right behind the car and inside the frame. */
const DRIFT_SECONDS = 12;
/** The finish scene runs until the race is over, however long that takes. */
const FINISH_LIMIT_SECONDS = 600;

/** Step the race forward, the player's car driven by the autopilot, no rendering. */
function simulate(race, seconds, drift) {
  const steps = Math.floor(seconds / SAMPLE);
  // The drift scene slides once, through the first sharp corner after the opening
  // seconds, and holds the handbrake for just over a second: long enough to lay
  // tyre marks, short enough that the car keeps racing.
  let driftDone = false;
  let driftUntil = -1;
  for (let index = 0; index < steps; index += 1) {
    if (race.screen === SCREEN_FINISHED) break;
    const drive = race.autopilotDrive(race.player);
    if (drift && !driftDone) {
      const turn = Math.abs(race.track.turnAhead(race.player.along + 60, 140));
      if (race.raceTime > 8 && turn > 0.35 && Math.abs(race.player.speed) > 300) {
        driftUntil = race.raceTime + 0.6;
        driftDone = true;
      }
    }
    if (drift && race.raceTime < driftUntil) {
      drive.drift = true;
      drive.throttle = 1;
    }
    race.step(SAMPLE, drive);
  }
}

/**
 * Set `race` to the named scene and return the screen to draw over it.
 * Scenes: race (mid-race action, the cover), title (the menu), drift (a slide on the
 * second track), finish (the results table). Any other name is the title.
 */
export function stageShot(name, race) {
  race.startRace();
  if (name !== 'race' && name !== 'drift' && name !== 'finish') {
    simulate(race, TITLE_SECONDS, null);
    race.screen = SCREEN_TITLE;
    return { screen: SCREEN_TITLE };
  }
  if (name === 'drift') {
    // The drift shot lives on the second track; the race it stages is already on it.
    simulate(race, DRIFT_SECONDS, true);
    return { screen: SCREEN_RACE };
  }
  if (name === 'finish') {
    simulate(race, FINISH_LIMIT_SECONDS, null);
    return { screen: race.screen === SCREEN_FINISHED ? SCREEN_FINISHED : SCREEN_RACE };
  }
  simulate(race, RACE_SECONDS, null);
  return { screen: SCREEN_RACE };
}
