// jalaali.js — Jalali↔Gregorian conversion
// Faithful JS port of jalaali-js v2.0.1 (Borkowski algorithm, exact for
// Jalaali years -61…3177). Validated against the `jdatetime` reference.

const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181,
  1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178,
];

const MIN_JY = BREAKS[0];
const MAX_JY = BREAKS[BREAKS.length - 1] - 1;

function div(a, b) { return ~~(a / b); }
function mod(a, b) { return a - ~~(a / b) * b; }

function checkJy(jy) {
  if (!Number.isFinite(jy) || jy < MIN_JY || jy > MAX_JY)
    throw new RangeError(`Invalid Jalaali year ${jy}`);
}

function jalCalCore(jy) {
  checkJy(jy);
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jm = 0;
  let jump = 0;

  for (let i = 1; i < BREAKS.length; i += 1) {
    jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  const n = jy - jp;

  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  return { gy, march, jump, n };
}

function leapFromCycle(jump, n) {
  let adjusted = n;
  if (jump - n < 6)
    adjusted = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(adjusted + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return leap;
}

function jalCal(jy) {
  const { gy, march, jump, n } = jalCalCore(jy);
  return { leap: leapFromCycle(jump, n), gy, march };
}

export function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
    + div(153 * mod(gm + 9, 12) + 2, 5)
    + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

export function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

export function j2d(jy, jm, jd) {
  const r = jalCalCore(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function jalaaliMonthLengthUnchecked(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return jalCal(jy).leap === 0 ? 30 : 29;
}

const FIRST_JDN = j2d(MIN_JY, 1, 1);
const LAST_JDN = j2d(MAX_JY, 12, jalaaliMonthLengthUnchecked(MAX_JY, 12));

export function d2j(jdn) {
  if (jdn < FIRST_JDN || jdn > LAST_JDN)
    throw new RangeError(`Invalid Julian Day number ${jdn}`);

  const gy = d2g(jdn).gy;
  let jy = Math.min(gy - 621, MAX_JY);
  const r = jalCal(jy);
  const jdn1f = g2d(r.gy, 3, r.march);

  let k = jdn - jdn1f;
  if (k >= 0) {
    if (k <= 185)
      return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    // The JDN falls in the previous Jalaali year. `r` still describes `jy`;
    // `r.leap === 1` means that year (jy - 1) was a leap year.
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function isLeapJalaaliYear(jy) {
  return jalCal(jy).leap === 0;
}

export function jalaaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaaliYear(jy) ? 30 : 29;
}

// ---- JS Date <-> Jalali (local-time day parts) ----
export function toJalaali(date) {
  const jdn = g2d(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return d2j(jdn);
}

export function toGregorian(jy, jm, jd) {
  return d2g(j2d(jy, jm, jd));
}

// ---- month grid (Persian week: Saturday is the first day, rightmost column) ----

// Day of week for a JDN, JavaScript `getDay()` semantics (0 = Sunday … 6 = Saturday).
// Reference epoch: JDN 2451545 = 2000-01-01, a Saturday. s = (jdn - epoch) mod 7
// counts Saturdays (0); Sun = s-1 → sun index = (s + 6) mod 7, lifted by +7
// to keep the modulo positive for old dates.
export function dayOfWeek(jdn) {
  return (((jdn - 2451545) % 7) + 13) % 7;
}

// Visual column (0 = leftmost … 6 = rightmost) for each JS day-of-week.
// Persian weeks flow right-to-left: Saturday sits on the right, Friday on the left.
const COL2DAY = [5, 4, 3, 2, 1, 0, 6];
const DAY2COL = [];
COL2DAY.forEach((day, col) => {
  DAY2COL[day] = col;
});

// Builds the fixed 7-column month grid. Every cell's weekday always matches
// its column: COL2DAY[cell.col] === dayOfWeek(cell.jdn).
export function monthGrid(viewJy, viewJm, rows = 6) {
  const firstJdn = j2d(viewJy, viewJm, 1);
  const firstCol = DAY2COL[dayOfWeek(firstJdn)];
  // JDN of the Saturday that opens the grid's first week (may fall in the
  // previous month).
  const firstSatJdn = firstJdn - (((6 - firstCol) % 7 + 7) % 7);
  const cells = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 7; col++) {
      const jdn = firstSatJdn + 7 * row + (6 - col);
      const j = d2j(jdn);
      cells.push({
        col, row, jdn,
        jy: j.jy, jm: j.jm, jd: j.jd,
        inMonth: j.jy === viewJy && j.jm === viewJm,
      });
    }
  }
  return { firstCol, cells };
}
