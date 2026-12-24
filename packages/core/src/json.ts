/**
 * A value whose shape a module's spec does not fix: the spec type
 * `crosstive::Json`.
 *
 * A property that holds `undefined` is left out and `undefined` in an array
 * becomes `null`, as `JSON.stringify` does. A NaN, an infinity, a function, a
 * symbol, or a bigint anywhere in the value is a `TypeError`, and so is a
 * value nested more than 128 levels deep.
 */
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | {[key: string]: Json};
