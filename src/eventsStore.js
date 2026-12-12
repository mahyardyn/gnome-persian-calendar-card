import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

export class EventsStore {
    constructor(seedPath, cachePath) {
        this._cachePath = cachePath;
        this._years = {};
        this._fetched = {};
        this._pending = new Set();
        this._session = null;
        this._cancellable = new Gio.Cancellable();
        this._onUpdated = null;

        // Load bundled read-only seed first, then overlay user cache if present.
        this._loadFileAsync(seedPath, false, () => {
            this._loadFileAsync(cachePath, true, () => {
                if (this._onUpdated)
                    this._onUpdated();
            });
        });
    }

    setOnUpdated(callback) {
        this._onUpdated = callback;
    }

    _loadFileAsync(path, override, onDone) {
        const file = Gio.File.new_for_path(path);
        file.load_contents_async(this._cancellable, (src, res) => {
            if (!this._cancellable || this._cancellable.is_cancelled())
                return;
            try {
                const [ok, bytes] = src.load_contents_finish(res);
                if (ok)
                    this._applyJsonBytes(bytes, override);
            } catch (e) {
                if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND) &&
                    !e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.warn(`[persian-calendar-card] Failed to load ${path}: ${e.message}`);
            } finally {
                onDone();
            }
        });
    }

    _applyJsonBytes(bytes, override) {
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (!data || typeof data !== 'object')
            return;
        const years = data.years ?? data;
        if (!years || typeof years !== 'object')
            return;
        for (const [jy, days] of Object.entries(years)) {
            if (!/^\d{1,4}$/.test(jy) || !days || typeof days !== 'object')
                continue;
            if (!override && this._years[jy])
                continue;
            this._years[jy] = days;
        }
        if (data.fetched && typeof data.fetched === 'object') {
            for (const [key, ts] of Object.entries(data.fetched)) {
                if (typeof ts === 'number' && Number.isFinite(ts))
                    this._fetched[key] = ts;
            }
        }
    }

    save() {
        const dir = GLib.path_get_dirname(this._cachePath);
        if (GLib.mkdir_with_parents(dir, 0o755) !== 0)
            return;
        const bundle = {
            source: 'pnldev.com',
            fetched: this._fetched,
            years: this._years,
        };
        const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(bundle, null, 2)));
        const file = Gio.File.new_for_path(this._cachePath);
        file.replace_contents_bytes_async(
            bytes,
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            this._cancellable,
            (src, res) => {
                try {
                    src.replace_contents_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`[persian-calendar-card] Cache write failed: ${e.message}`);
                }
            });
    }

    dayInfo(jy, jm, jd) {
        const year = this._years[String(jy)];
        if (!year)
            return null;
        return year[`${String(jm).padStart(2, '0')}-${String(jd).padStart(2, '0')}`] ?? null;
    }

    refreshMonth(jy, jm, onDone) {
        const key = `${jy}-${jm}`;
        if (this._pending.has(key)) {
            onDone(false);
            return;
        }
        this._pending.add(key);
        this._fetchMonth(jy, jm, onDone);
    }

    _mergeMonth(jy, jm, result) {
        // Clone the target year map so other months remain untouched.
        const year = { ...(this._years[String(jy)] ?? {}) };
        const monthPrefix = `${String(jm).padStart(2, '0')}-`;
        for (const [dKey, v] of Object.entries(result)) {
            const day = Number(dKey);
            if (!Number.isInteger(day) || day < 1 || day > 31 || !v || typeof v !== 'object')
                continue;
            const events = [];
            if (Array.isArray(v.event)) {
                for (const raw of v.event) {
                    const title = typeof raw === 'string' ? raw.trim() : '';
                    if (title && !events.includes(title))
                        events.push(title);
                }
            }
            // Fridays are already rendered red by the grid; avoid adding an
            // empty holiday-only record that would draw an extra event dot.
            const isFriday = v.solar && v.solar.dayWeek === 'ج';
            const h = v.holiday && !isFriday ? 1 : 0;
            const md = `${monthPrefix}${String(day).padStart(2, '0')}`;
            if (h === 1 || events.length > 0)
                year[md] = { h, e: events };
            else
                delete year[md];
        }
        this._years[String(jy)] = year;
        this._fetched[`${jy}-${jm}`] = Math.floor(Date.now() / 1000);
        this.save();
        if (this._onUpdated)
            this._onUpdated();
    }

    _fetchMonth(jy, jm, onDone) {
        if (!this._session)
            this._session = new Soup.Session({ timeout: 25 });
        if (!this._cancellable)
            this._cancellable = new Gio.Cancellable();

        const url = `https://pnldev.com/api/calender?year=${jy}&month=${jm}`;
        const msg = Soup.Message.new('GET', url);
        msg.get_request_headers().append('Accept', 'application/json');

        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancellable,
            (session, res) => {
                this._pending.delete(`${jy}-${jm}`);
                if (!this._cancellable || this._cancellable.is_cancelled()) {
                    onDone(false);
                    return;
                }
                let ok = false;
                try {
                    if (msg.get_status() !== Soup.Status.OK)
                        return;
                    const bytes = session.send_and_read_finish(res);
                    const payload = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                    const entries = payload && payload.status === true &&
                        payload.result && typeof payload.result === 'object'
                        ? Object.values(payload.result)
                        : [];
                    // Reject incomplete or mismatched payloads before touching cache.
                    const matchesMonth = entries.length >= 28 && entries.some(
                        d => d && d.solar && d.solar.year === jy && d.solar.month === jm);
                    if (!matchesMonth)
                        return;
                    this._mergeMonth(jy, jm, payload.result);
                    ok = true;
                } catch (e) {
                    if (!(e instanceof GLib.Error && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)))
                        console.warn(`[persian-calendar-card] Fetch failed for ${jy}-${jm}: ${e.message}`);
                } finally {
                    onDone(ok);
                }
            });
    }

    destroy() {
        this._onUpdated = null;
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
        if (this._session) {
            this._session.abort();
            this._session = null;
        }
        this._pending.clear();
        this._years = null;
        this._fetched = null;
    }
}
