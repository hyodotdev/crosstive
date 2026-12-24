// What a browser reports, in the axes, signs, and units of the spec.

import type {Attitude, Reading} from '../src';

/** Meters per second squared in one unit of gravity. */
const GRAVITY = 9.80665;

/** Beyond this sine of the pitch, turning around `y` and around the ground's axis look the same. */
const UPRIGHT = 0.999999;

const radians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * The W3C has a device flat on a table read `z` = `+9.8`, the push that holds it. The spec has
 * gravity's pull, `-1`, and so has WebKit, on every iPhone and iPad, in m/s² (`pull`). Without
 * gravity the signs differ the same way.
 */
export function acceleration(x: number, y: number, z: number, pull: boolean, at: number): Reading {
  const unit = pull ? GRAVITY : -GRAVITY;
  return {x: x / unit, y: y / unit, z: z / unit, at};
}

/** Degrees per second around `x`, `y`, and `z`, which the browser names alpha, beta, and gamma. */
export function rotation(alpha: number, beta: number, gamma: number, at: number): Reading {
  return {x: radians(alpha), y: radians(beta), z: radians(gamma), at};
}

/**
 * A browser turns in the same order as the spec, `alpha` around `z`, `beta` around `x`, `gamma`
 * around `y`, but limits `gamma` to a quarter turn where the spec limits `pitch`. The rotation
 * matrix of the one gives the angles of the other.
 */
export function attitude(alpha: number, beta: number, gamma: number, at: number): Attitude {
  const [a, b, g] = [radians(alpha), radians(beta), radians(gamma)];
  const pitch = Math.asin(Math.sin(b));
  if (Math.abs(Math.sin(b)) > UPRIGHT) {
    const m11 = Math.cos(a) * Math.cos(g) - Math.sin(a) * Math.sin(b) * Math.sin(g);
    const m21 = Math.sin(a) * Math.cos(g) + Math.cos(a) * Math.sin(b) * Math.sin(g);
    // The whole turn goes to `yaw`.
    return {pitch, roll: 0, yaw: Math.atan2(m21, m11), at};
  }
  return {
    pitch,
    roll: Math.atan2(Math.cos(b) * Math.sin(g), Math.cos(b) * Math.cos(g)),
    yaw: Math.atan2(Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a)),
    at,
  };
}
