import test from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../src/jalaali.js';

test('known Gregorian <-> Jalali conversions', () => {
    assert.deepEqual(J.d2j(J.g2d(2026, 3, 21)), { jy: 1405, jm: 1, jd: 1 });
    assert.deepEqual(J.toGregorian(1405, 1, 1), { gy: 2026, gm: 3, gd: 21 });
    assert.deepEqual(J.d2j(J.g2d(2025, 3, 20)), { jy: 1403, jm: 12, jd: 30 });
    assert.deepEqual(J.d2j(J.g2d(2025, 3, 21)), { jy: 1404, jm: 1, jd: 1 });
});

test('leap year and month length rules', () => {
    assert.equal(J.isLeapJalaaliYear(1403), true);
    assert.equal(J.isLeapJalaaliYear(1404), false);
    assert.equal(J.isLeapJalaaliYear(1405), false);
    assert.equal(J.jalaaliMonthLength(1403, 12), 30);
    assert.equal(J.jalaaliMonthLength(1404, 12), 29);
    assert.equal(J.jalaaliMonthLength(1405, 1), 31);
    assert.equal(J.jalaaliMonthLength(1405, 7), 30);
});

test('boundary years and invalid inputs throw RangeError', () => {
    const firstJdn = J.j2d(-61, 1, 1);
    const lastJdn = J.j2d(3177, 12, J.jalaaliMonthLength(3177, 12));
    assert.deepEqual(J.d2j(firstJdn), {jy: -61, jm: 1, jd: 1});
    assert.deepEqual(J.d2j(lastJdn), {jy: 3177, jm: 12, jd: 29});
    assert.throws(() => J.d2j(firstJdn - 1), RangeError);
    assert.throws(() => J.d2j(lastJdn + 1), RangeError);
    assert.throws(() => J.j2d(-62, 1, 1), RangeError);
    assert.throws(() => J.j2d(3178, 1, 1), RangeError);
    assert.throws(() => J.j2d(NaN, 1, 1), RangeError);
});

test('monthGrid produces 42 consecutive RTL cells (Sat col=6 .. Fri col=0)', () => {
    for (const [jy, jm] of [[1403, 12], [1405, 1], [1405, 6], [1405, 12]]) {
        const { cells } = J.monthGrid(jy, jm);
        assert.equal(cells.length, 42);
        for (let i = 0; i < cells.length; i++) {
            const c = cells[i];
            if (i > 0) {
                const prev = cells[i - 1];
                // Within a row, col goes 0..6 (Fri..Sat), so JDN decreases by 1 per col
                if (c.row === prev.row) {
                    assert.equal(c.jdn, prev.jdn - 1);
                } else {
                    // Next row Saturday is 7 days after previous row Saturday
                    assert.equal(c.jdn, prev.jdn + 13);
                }
            }
            if (c.col === 6) assert.equal(J.dayOfWeek(c.jdn), 6); // Saturday
            if (c.col === 0) assert.equal(J.dayOfWeek(c.jdn), 5); // Friday
        }
    }
});
