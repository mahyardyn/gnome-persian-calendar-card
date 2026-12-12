import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('metadata.json has valid GNOME 45-51 ESM extension fields', () => {
    const meta = JSON.parse(fs.readFileSync('metadata.json', 'utf8'));
    assert.equal(meta.uuid, 'persian-calendar-card@mahyardyn');
    assert.equal('license' in meta, false);
    assert.equal('version' in meta, false);
    assert.equal('session-modes' in meta, false);
    assert.match(meta['version-name'], /^(?!^[. ]+$)[a-zA-Z0-9 .]{1,16}$/);
    assert.ok(Array.isArray(meta['shell-version']));
    for (const v of ['45', '46', '47', '48', '49', '50', '51']) {
        assert.ok(meta['shell-version'].includes(v), `missing shell-version ${v}`);
    }
});

test('events-data.json has valid offline seed structure for 1404-1410', () => {
    const data = JSON.parse(fs.readFileSync('src/events-data.json', 'utf8'));
    const years = data.years ?? data;
    for (const expectedYear of ['1404', '1405', '1406', '1407', '1408', '1409', '1410']) {
        assert.ok(years[expectedYear], `missing year ${expectedYear}`);
    }
    for (const [jy, days] of Object.entries(years)) {
        assert.match(jy, /^\d{4}$/);
        for (const [md, rec] of Object.entries(days)) {
            assert.match(md, /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
            assert.ok(rec.h === 0 || rec.h === 1);
            assert.ok(Array.isArray(rec.e));
            for (const title of rec.e) {
                assert.equal(typeof title, 'string');
                assert.ok(title.trim().length > 0);
            }
        }
    }
});
