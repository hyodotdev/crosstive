/** Where a row is, from the top of the first row. */
export interface Row {
  y: number;
  height: number;
}

type RowAt = (index: number) => Row | undefined;

interface Move {
  from: number;
  to: number;
  height: number;
}

/**
 * The place the row in the hand would take: past every row whose middle it has
 * covered. It is worked out from where the rows were before they made room, so
 * their moving does not change the answer.
 */
export function targetOf({
  top,
  height,
  from,
  to: previous,
  count,
  rowAt,
}: Move & { top: number; count: number; rowAt: RowAt }): number {
  const bottom = top + height;
  // A row that is not measured yet has no middle, and no comparison holds.
  const middle = (index: number): number => {
    const row = rowAt(index);
    return row ? row.y + row.height / 2 : NaN;
  };

  // Both start from the last answer, which is near: a list can have any length.
  let to = Math.max(previous, from);
  while (to + 1 < count && bottom > middle(to + 1)) to += 1;
  while (to > from && bottom <= middle(to)) to -= 1;
  if (to > from) return to;

  to = Math.min(previous, from);
  while (to > 0 && top < middle(to - 1)) to -= 1;
  while (to < from && top >= middle(to)) to += 1;
  return to;
}

/** How far the row at `index` moves to make room. */
export function shiftOf({ from, to, height }: Move, index: number): number {
  if (index > from && index <= to) return -height;
  if (index < from && index >= to) return height;
  return 0;
}

/** Where the row in the hand comes to rest, from the top of the first row. */
export function dropTop({ from, to, height }: Move, rowAt: RowAt): number {
  const row = rowAt(to);
  if (!row) return 0;
  return to > from ? row.y + row.height - height : row.y;
}
