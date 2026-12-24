import {expect, test} from 'bun:test';

import {acceleration, attitude, rotation} from '../web/convert';

const G = 9.80665;
const HALF = Math.PI / 2;

/** Compares every field, and takes `-0` for `0`. */
function near(actual: object, expected: Record<string, number>) {
  for (const [key, value] of Object.entries(expected)) {
    expect((actual as Record<string, number>)[key], key).toBeCloseTo(value, 6);
  }
}

test('acceleration is the pull of gravity, whatever sign the browser has', () => {
  // The W3C reports the push that holds the device.
  near(acceleration(0, 0, G, false, 1), {x: 0, y: 0, z: -1, at: 1});
  near(acceleration(0, G, 0, false, 1), {x: 0, y: -1, z: 0});
  near(acceleration(-G, 0, 0, false, 1), {x: 1, y: 0, z: 0});
  // WebKit reports the pull.
  near(acceleration(0, 0, -G, true, 1), {x: 0, y: 0, z: -1});
  near(acceleration(G, 0, 0, true, 1), {x: 1, y: 0, z: 0});
});

test('rotation goes from degrees to radians in the order of the axes', () => {
  near(rotation(180, 90, -45, 2), {x: Math.PI, y: HALF, z: -Math.PI / 4, at: 2});
});

test('attitude of the positions in the documentation', () => {
  near(attitude(0, 0, 0, 3), {pitch: 0, roll: 0, yaw: 0, at: 3});
  // Upright, facing the user.
  near(attitude(0, 90, 0, 3), {pitch: HALF, roll: 0, yaw: 0});
  // On its right side.
  near(attitude(0, 0, 90, 3), {pitch: 0, roll: HALF, yaw: 0});
  // Face down.
  const down = attitude(0, 180, 0, 3);
  near(down, {pitch: 0});
  expect(Math.abs(down.roll)).toBeCloseTo(Math.PI, 6);
});

test('attitude turns to the left with a growing yaw', () => {
  near(attitude(90, 0, 0, 3), {pitch: 0, roll: 0, yaw: HALF});
  near(attitude(270, 0, 0, 3), {pitch: 0, roll: 0, yaw: -HALF});
});

test('attitude gives the whole turn of an upright device to yaw', () => {
  near(attitude(30, 90, 15, 3), {pitch: HALF, roll: 0, yaw: Math.PI / 4});
});

test('attitude past upright turns over instead of a pitch beyond a quarter turn', () => {
  const past = attitude(0, 120, 0, 3);
  near(past, {pitch: Math.PI / 3});
  expect(Math.abs(past.roll)).toBeCloseTo(Math.PI, 6);
  expect(Math.abs(past.yaw)).toBeCloseTo(Math.PI, 6);
});
