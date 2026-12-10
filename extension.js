import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import * as J from './jalaali.js';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = n => String(n).replace(/\d/g, d => FA_DIGITS[Number(d)]);

const JMONTHS = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

// indexed by Date.getDay(): 0 = Sunday … 6 = Saturday
const WEEKDAYS = [
    'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه',
];

// Visual column order (left → right): Fri Thu Wed Tue Mon Sun Sat
const COL_LETTERS = ['ج', 'پ', 'چ', 'س', 'د', 'ی', 'ش'];

const FONT = 'Vazirmatn, Noto Kufi Arabic, Noto Naskh Arabic, sans-serif';

// Holiday red: the only color not carried by the theme classes.
const HOLIDAY_RED = { light: '#c01c24', dark: '#f66151' };

// St.BoxLayout added `orientation` in GNOME 48 and removed `vertical` in 51.
const VERTICAL_BOX_PROP = parseInt(Config.PACKAGE_VERSION, 10) >= 48
    ? { orientation: Clutter.Orientation.VERTICAL }
    : { vertical: true };

// ---- helpers ---------------------------------------------------------------

function dateFromJdn(jdn) {
    const { gy, gm, gd } = J.d2g(jdn);
    return new Date(gy, gm - 1, gd);
}

function gDateTimeToDate(datetime) {
    return new Date(
        datetime.to_unix() * 1000 + datetime.get_microsecond() / 1000);
}

function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate();
}

// ---- events store (offline-first, manual refresh only) --------------------

class EventsStore {
    constructor(seedPath, cachePath) {
        this._cachePath = cachePath;
        this._years = {}; // '<jy>' -> {'MM-DD': {h: 0|1, e: [title,…]}}
        this._fetched = {}; // '<jy>-<jm>' -> unix ts
        this._pending = new Set();
        this._session = null;
        this._cancellable = new Gio.Cancellable();
        this._onUpdated = null;
        // Load bundled read-only seed first, then overlay user cache if present.
        this._loadFileAsync(seedPath, false, () => {
            this._loadFileAsync(cachePath, true, () => {
                this._onUpdated?.();
            });
        });
    }

    _loadFileAsync(path, override, onDone) {
        const file = Gio.File.new_for_path(path);
        file.load_contents_async(this._cancellable, (src, res) => {
            if (this._cancellable?.is_cancelled())
                return;
            try {
                const [ok, bytes] = src.load_contents_finish(res);
                if (ok)
                    this._applyJsonBytes(bytes, override);
            } catch (e) {
                // missing or corrupt file — seedless is fine
            } finally {
                onDone?.();
            }
        });
    }

    _applyJsonBytes(bytes, override) {
        const j = JSON.parse(new TextDecoder().decode(bytes));
        if (!j || typeof j !== 'object')
            return;
        const years = j.years ?? j;
        if (!years || typeof years !== 'object')
            return;
        for (const [jy, days] of Object.entries(years)) {
            if (!/^\d{1,4}$/.test(jy) || !days || typeof days !== 'object')
                continue;
            if (!override && this._years[jy])
                continue;
            this._years[jy] = days;
        }
        for (const [key, ts] of Object.entries(j.fetched ?? {})) {
            if (typeof ts === 'number' && Number.isFinite(ts))
                this._fetched[key] = ts;
        }
    }

    save() {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(this._cachePath), 0o755);
            const bundle = {
                source: 'pnldev.com',
                fetched: this._fetched,
                years: this._years,
            };
            const bytes = new GLib.Bytes(
                new TextEncoder().encode(JSON.stringify(bundle)));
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
                        // cache is best-effort
                    }
                });
        } catch (e) {
            // cache is best-effort
        }
    }

    dayInfo(jy, jm, jd) {
        const year = this._years[String(jy)];
        if (!year)
            return null;
        return year[`${String(jm).padStart(2, '0')}-${String(jd).padStart(2, '0')}`] ?? null;
    }

    // Triggered only by the user clicking the manual refresh button.
    refreshMonth(jy, jm, onDone) {
        const key = `${jy}-${jm}`;
        if (this._pending.has(key)) {
            onDone?.(false);
            return;
        }
        this._pending.add(key);
        this._fetchMonth(jy, jm, onDone);
    }

    _mergeMonth(jy, jm, result) {
        // Clone the target year map so other months remain untouched, and
        // never overwrite the bundled seed file (only user cache is written).
        const year = { ...(this._years[String(jy)] ?? {}) };
        const monthPrefix = `${String(jm).padStart(2, '0')}-`;
        for (const [dKey, v] of Object.entries(result)) {
            const day = Number(dKey);
            if (!Number.isInteger(day) || day < 1 || day > 31)
                continue;
            const events = [];
            for (const raw of v?.event ?? []) {
                const title = typeof raw === 'string' ? raw.trim() : '';
                if (title && !events.includes(title))
                    events.push(title);
            }
            // Fridays are already rendered red by the grid; avoid adding an
            // empty holiday-only record that would draw an extra event dot.
            const h = (v?.holiday && v?.solar?.dayWeek !== 'ج') ? 1 : 0;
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
        this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT,
            this._cancellable, (session, res) => {
                this._pending.delete(`${jy}-${jm}`);
                if (this._cancellable?.is_cancelled()) {
                    onDone?.(false);
                    return;
                }
                let ok = false;
                try {
                    if (msg.get_status() !== Soup.Status.OK)
                        return;
                    const bytes = session.send_and_read_finish(res);
                    const j = JSON.parse(new TextDecoder().decode(bytes.get_data()));
                    const entries = j?.status === true && j?.result &&
                        typeof j.result === 'object'
                        ? Object.values(j.result)
                        : [];
                    // Reject incomplete or mismatched payloads before touching cache.
                    const matchesMonth = entries.length >= 28 && entries.some(
                        d => d?.solar?.year === jy && d?.solar?.month === jm);
                    if (!matchesMonth)
                        return;
                    this._mergeMonth(jy, jm, j.result);
                    ok = true;
                } catch (e) {
                    // Offline, timeout, or invalid JSON: keep existing seed/cache intact.
                } finally {
                    onDone?.(ok);
                }
            });
    }

    destroy() {
        this._onUpdated = null;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._session?.abort();
        this._session = null;
        this._pending.clear();
    }
}

// ---- the calendar card ------------------------------------------------------
// The card reuses the shell theme's own classes (calendar-*, events-button and
// friends) so it renders identically to the Gregorian column in every GNOME
// Shell theme variant and in dark mode. The card runs RTL: Persian text
// right-aligned, mirroring the left-aligned Gregorian column. Only the holiday
// red is resolved at runtime from the theme surface luminance.

const JalaliCalendarCard = GObject.registerClass({
    GTypeName: 'PersianCalendarCard',
    Signals: {
        'selected-date-changed': { param_types: [GLib.DateTime.$gtype] },
    },
}, class PersianCalendarCard extends St.BoxLayout {
    _init(store, themeSurface, scheduleIdle) {
        super._init({
            style_class: 'datemenu-calendar-column',
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            y_align: Clutter.ActorAlign.START,
            style: `font-family: ${FONT};`,
        });

        this._store = store;
        this._eventSource = null;
        this._themeSurface = themeSurface; // actor whose theme node we sample
        this._scheduleIdle = scheduleIdle;
        this._adj = null;
        this._adjSignals = null;
        this._selectedDate = new Date();
        this._today = new Date();

        this._build();
        this._rebuild();
        this._updateHeader();

        this.connect('destroy', () => this._cleanup());
    }

    _cleanup() {
        if (this._adj && this._adjSignals) {
            for (const id of this._adjSignals)
                this._adj.disconnect(id);
        }
        this._adjSignals = null;
        this._adj = null;
        this._scheduleIdle = null;
        this._store = null;
        this._themeSurface = null;
        this._refreshBtn = null;
        this._occScrollBar = null;
        this._occCard = null;
        this._occScroll = null;
        this._grid = null;
    }

    _isDarkSurface() {
        try {
            const node = this._themeSurface.get_theme_node();
            const bg = node.get_background_color();
            if (bg.alpha > 8) {
                const lum = (0.2126 * bg.red + 0.7152 * bg.green +
                    0.0722 * bg.blue) / 255;
                return lum < 0.5;
            }
        } catch (e) {
            // fall through to St.Settings
        }
        try {
            const stSettings = St.Settings.get();
            if (stSettings.color_scheme === St.SystemColorScheme.PREFER_DARK)
                return true;
            if (stSettings.gtk_theme?.includes('Dark'))
                return true;
        } catch (e) {
            // no settings — assume light
        }
        return false;
    }

    _build() {
        this._buildHeader();
        this._buildCalendar();
        this._buildOccasions();

        const tj = J.toJalaali(this._selectedDate);
        this._viewJy = tj.jy;
        this._viewJm = tj.jm;
    }

    _buildHeader() {
        // Today button: clicks jump back to today.
        const headerBtn = new St.Button({
            style_class: 'datemenu-today-button',
            can_focus: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });
        const headerBox = new St.BoxLayout({
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });
        this._weekdayLabel = new St.Label({
            style_class: 'day-label',
            text: '',
            text_direction: Clutter.TextDirection.RTL,
            style: 'text-align: right;',
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
        });
        this._title = new St.Label({
            style_class: 'date-label',
            text: '',
            text_direction: Clutter.TextDirection.RTL,
            style: 'text-align: right;',
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
        });
        headerBox.add_child(this._weekdayLabel);
        headerBox.add_child(this._title);
        headerBtn.set_child(headerBox);
        headerBtn.connect('clicked', () => this.setDate(new Date()));
        this.add_child(headerBtn);
    }

    _buildCalendar() {
        // Theme-classed calendar grid mirroring the Gregorian column.
        this._calBox = new St.BoxLayout({
            style_class: 'calendar',
            ...VERTICAL_BOX_PROP,
            reactive: true,
            text_direction: Clutter.TextDirection.LTR,
        });
        this._calBox.connect('scroll-event', (_actor, event) => {
            const dir = event.get_scroll_direction();
            if (dir === Clutter.ScrollDirection.UP) {
                this._shiftMonth(-1);
                return Clutter.EVENT_STOP;
            }
            if (dir === Clutter.ScrollDirection.DOWN) {
                this._shiftMonth(1);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        const monthHeader = new St.BoxLayout({
            style_class: 'calendar-month-header',
            text_direction: Clutter.TextDirection.LTR,
        });
        this._backBtn = new St.Button({
            style_class: 'calendar-change-month-back pager-button',
            icon_name: 'pan-start-symbolic',
            accessible_name: 'ماه قبل',
            can_focus: true,
        });
        this._navTitle = new St.Label({
            style_class: 'calendar-month-label',
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._fwdBtn = new St.Button({
            style_class: 'calendar-change-month-forward pager-button',
            icon_name: 'pan-end-symbolic',
            accessible_name: 'ماه بعد',
            can_focus: true,
        });
        monthHeader.add_child(this._backBtn);
        monthHeader.add_child(this._navTitle);
        monthHeader.add_child(this._fwdBtn);
        this._calBox.add_child(monthHeader);

        this._backBtn.connect('clicked', () => this._shiftMonth(-1));
        this._fwdBtn.connect('clicked', () => this._shiftMonth(1));

        // Grid: weekday headings at row 0, weeks at rows 1..6.
        const gridLayout = new Clutter.GridLayout({
            column_homogeneous: true,
            row_homogeneous: false,
        });
        this._grid = new St.Widget({
            layout_manager: gridLayout,
            text_direction: Clutter.TextDirection.LTR,
        });
        this._calBox.add_child(this._grid);
        this.add_child(this._calBox);
    }

    _buildOccasions() {
        // Occasions card reusing GNOME's events-button classes.
        this._occCard = new St.BoxLayout({
            style_class: 'events-button',
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            x_expand: true,
            style: 'max-width: 22em;',
        });
        this._occScroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL,
            text_direction: Clutter.TextDirection.LTR,
            clip_to_allocation: true,
            reactive: true,
            x_expand: true,
            style: 'max-height: 3.8em;',
        });
        this._occScroll.connect('scroll-event', (_actor, event) => {
            const dir = event.get_scroll_direction();
            if (dir !== Clutter.ScrollDirection.UP &&
                dir !== Clutter.ScrollDirection.DOWN)
                return Clutter.EVENT_PROPAGATE;
            const adj = this._vAdjustment();
            if (!adj)
                return Clutter.EVENT_PROPAGATE;
            const delta = dir === Clutter.ScrollDirection.UP ? -36 : 36;
            const target = Math.max(0,
                Math.min(adj.upper - adj.page_size, adj.value + delta));
            adj.ease(target, {
                duration: 150,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
            return Clutter.EVENT_STOP;
        });
        this._occBox = new St.BoxLayout({
            style_class: 'events-box',
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            x_expand: true,
            style: 'padding-left: 4px; padding-right: 4px;',
        });
        // Use LTR order so the refresh icon stays on the left and the RTL
        // date title stays on the right edge.
        const occHeader = new St.BoxLayout({
            text_direction: Clutter.TextDirection.LTR,
            x_expand: true,
            style: 'spacing: 6px;',
        });
        this._occTitle = new St.Label({
            style_class: 'events-title',
            text: '',
            text_direction: Clutter.TextDirection.RTL,
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'text-align: right;',
        });
        this._refreshBtn = new St.Button({
            style_class: 'pager-button',
            child: new St.Icon({
                icon_name: 'view-refresh-symbolic',
                icon_size: 14,
            }),
            accessible_name: 'بروزرسانی مناسبت‌ها',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'padding: 3px;',
        });
        this._refreshBtn.connect('clicked', () => {
            if (!this._store)
                return;
            this._refreshBtn.reactive = false;
            this._refreshBtn.opacity = 128;
            this._store.refreshMonth(this._viewJy, this._viewJm, () => {
                if (!this._refreshBtn)
                    return;
                this._refreshBtn.reactive = true;
                this._refreshBtn.opacity = 255;
            });
        });
        occHeader.add_child(this._refreshBtn);
        occHeader.add_child(this._occTitle);
        this._occList = new St.BoxLayout({
            style_class: 'events-list',
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            x_expand: true,
            style: 'spacing: 4px;',
        });
        this._occBox.add_child(occHeader);
        this._occBox.add_child(this._occList);
        this._occScroll.add_child(this._occBox);

        // Place an external vertical scrollbar on the left edge so it never
        // overlaps right-aligned Persian text.
        const adj = this._vAdjustment();
        this._occScrollBar = new St.ScrollBar({
            ...VERTICAL_BOX_PROP,
            adjustment: adj,
            visible: false,
        });
        if (adj) {
            const scheduleSyncBar = () => {
                this._scheduleIdle?.(() => {
                    if (!this._occScrollBar || !this._adj)
                        return;
                    const shouldShow = this._adj.page_size > 0 &&
                        this._adj.upper > this._adj.page_size + 1;
                    if (this._occScrollBar.visible !== shouldShow)
                        this._occScrollBar.visible = shouldShow;
                });
            };
            this._adj = adj;
            this._adjSignals = [
                adj.connect('notify::upper', scheduleSyncBar),
                adj.connect('notify::page-size', scheduleSyncBar),
                // Force a clean card redraw on scroll to prevent Clutter/Mutter
                // subpixel glyph ghosting on the right edge.
                adj.connect('notify::value', () => this._occCard?.queue_redraw()),
            ];
        }
        const occRow = new St.BoxLayout({
            text_direction: Clutter.TextDirection.LTR,
            x_expand: true,
        });
        occRow.add_child(this._occScrollBar);
        occRow.add_child(this._occScroll);
        this._occCard.add_child(occRow);
        this.add_child(this._occCard);
    }

    _vAdjustment() {
        return this._occScroll?.get_vadjustment?.() ??
            this._occScroll?.vscroll?.adjustment ?? null;
    }

    // ---- public API (compatible with GNOME's Calendar widget) ----

    setEventSource(eventSource) {
        this._eventSource = eventSource;
    }

    updateTimeZone() {
        this._today = new Date();
        this._rebuild();
        this._updateHeader();
    }

    setDate(date) {
        this._today = new Date();
        const changed = !sameDay(date, this._selectedDate);
        this._selectedDate = date;
        const tj = J.toJalaali(date);
        this._viewJy = tj.jy;
        this._viewJm = tj.jm;
        this._rebuild();
        this._updateHeader();
        if (changed)
            this._emitSelection(date);
    }

    _emitSelection(date) {
        this.emit('selected-date-changed',
            GLib.DateTime.new_from_unix_local(Math.floor(date.getTime() / 1000)));
    }

    // ---- internals ----

    _shiftMonth(delta) {
        let m = this._viewJm + delta;
        let y = this._viewJy;
        if (m > 12) {
            m = 1;
            y += 1;
        } else if (m < 1) {
            m = 12;
            y -= 1;
        }
        this._viewJy = y;
        this._viewJm = m;
        this._rebuild();
    }

    _dayClass(cell) {
        // Same class grammar as GNOME's Calendar._rebuild(): the theme
        // supplies all colors, sizes and hover states.
        let styleClass = 'calendar-day';
        styleClass += cell.isFriday ? ' calendar-weekend' : ' calendar-weekday';
        if (cell.row === 0)
            styleClass += ' calendar-day-top';
        if (cell.col === 0)
            styleClass += ' calendar-day-left';
        if (cell.isToday)
            styleClass += ' calendar-today';
        else if (!cell.inMonth)
            styleClass += ' calendar-other-month';
        if (cell.hasOccasion)
            styleClass += ' calendar-day-with-events';
        return styleClass;
    }

    _rebuild() {
        this._grid.destroy_all_children();
        const layout = this._grid.layout_manager;

        // weekday headings (row 0)
        COL_LETTERS.forEach((letter, col) => {
            const l = new St.Label({
                text: letter,
                style_class: 'calendar-day-heading',
                x_align: Clutter.ActorAlign.CENTER,
            });
            layout.attach(l, col, 0, 1, 1);
        });

        const { cells } = J.monthGrid(this._viewJy, this._viewJm);
        const todayJ = J.toJalaali(this._today);
        const selJ = J.toJalaali(this._selectedDate);
        const red = HOLIDAY_RED[this._isDarkSurface() ? 'dark' : 'light'];
        let selectedButton = null;

        for (const cellInfo of cells) {
            const isToday = cellInfo.jy === todayJ.jy &&
                cellInfo.jm === todayJ.jm && cellInfo.jd === todayJ.jd;
            // GNOME marks any selected day — today included — with the
            // 'selected' pseudo-class; mirror that exactly.
            const isSelected = cellInfo.jy === selJ.jy &&
                cellInfo.jm === selJ.jm && cellInfo.jd === selJ.jd;
            const info = cellInfo.inMonth
                ? this._store.dayInfo(cellInfo.jy, cellInfo.jm, cellInfo.jd)
                : null;
            const cell = {
                col: cellInfo.col,
                row: cellInfo.row,
                inMonth: cellInfo.inMonth,
                isToday,
                isSelected,
                isFriday: cellInfo.col === 0,
                isHoliday: !!(info && info.h),
                hasOccasion: !!(info && (info.e.length || info.h)),
            };

            const btn = new St.Button({
                label: faNum(cellInfo.jd),
                style_class: this._dayClass(cell),
                accessible_name:
                    `${faNum(cellInfo.jd)} ${JMONTHS[cellInfo.jm - 1]} ${faNum(cellInfo.jy)}`,
            });
            // Fridays and official holidays are red (today keeps theme style).
            if (cell.inMonth && (cell.isFriday || cell.isHoliday) &&
                !cell.isToday)
                btn.set_style(`color: ${red}; font-weight: bold;`);
            if (isSelected) {
                btn.add_style_pseudo_class('selected');
                selectedButton = btn;
            }
            btn.connect('clicked', () => {
                this._shouldGrabFocus = true;
                this.setDate(dateFromJdn(cellInfo.jdn));
            });
            layout.attach(btn, cellInfo.col, cellInfo.row + 1, 1, 1);
        }

        this._navTitle.text =
            `${JMONTHS[this._viewJm - 1]} ${faNum(this._viewJy)}`;

        // Update occasions for the selected day using offline seed/cache only.
        this._updateOccasions();

        // Mirror GNOME's click behavior: the day that was just selected
        // receives keyboard focus, which the theme renders as its ring.
        if (this._shouldGrabFocus && selectedButton) {
            this._shouldGrabFocus = false;
            selectedButton.grab_key_focus();
        }
    }

    _updateOccasions() {
        const j = J.toJalaali(this._selectedDate);
        const info = this._store.dayInfo(j.jy, j.jm, j.jd);
        const events = info?.e ?? [];

        // Title follows GNOME's events card convention: "Today" for today,
        // otherwise the day and month (year added when not the current year).
        if (sameDay(this._selectedDate, this._today)) {
            this._occTitle.text = 'امروز';
        } else {
            const tj = J.toJalaali(this._today);
            this._occTitle.text = j.jy !== tj.jy
                ? `${faNum(j.jd)} ${JMONTHS[j.jm - 1]} ${faNum(j.jy)}`
                : `${faNum(j.jd)} ${JMONTHS[j.jm - 1]}`;
        }

        this._occList.destroy_all_children();
        const adj = this._vAdjustment();
        if (adj)
            adj.value = 0;

        if (events.length) {
            for (const title of events) {
                const row = new St.BoxLayout({
                    style_class: 'event-box',
                    text_direction: Clutter.TextDirection.RTL,
                    x_expand: true,
                });
                const summary = new St.Label({
                    style_class: 'event-summary',
                    text: `• ${title}`,
                    text_direction: Clutter.TextDirection.RTL,
                    x_align: Clutter.ActorAlign.FILL,
                    x_expand: true,
                    style: 'text-align: right;',
                });
                const clutterText = summary.get_clutter_text();
                clutterText.line_wrap = true;
                clutterText.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
                clutterText.ellipsize = Pango.EllipsizeMode.NONE;
                row.add_child(summary);
                this._occList.add_child(row);
            }
        } else {
            this._occList.add_child(new St.Label({
                style_class: 'event-placeholder',
                text: 'مناسبتی ثبت نشده',
                text_direction: Clutter.TextDirection.RTL,
                x_align: Clutter.ActorAlign.FILL,
                x_expand: true,
                style: 'text-align: right;',
            }));
        }
    }

    _updateHeader() {
        const t = J.toJalaali(this._today);
        const g = this._today;
        this._weekdayLabel.text = WEEKDAYS[g.getDay()];
        this._title.text =
            `${faNum(t.jd)} ${JMONTHS[t.jm - 1]} ${faNum(t.jy)}`;
    }

    refreshToday() {
        const now = new Date();
        if (!sameDay(now, this._today)) {
            this._today = now;
            this._updateHeader();
            this._rebuild();
        }
    }
});

// ---- the extension ------------------------------------------------------------

export default class PersianCalendarCardExtension extends Extension {
    enable() {
        const dm = Main.panel.statusArea?.dateMenu;
        const calParent = dm?._calendar?.get_parent();
        const hbox = calParent?.get_parent();
        if (!dm || !dm._calendar || !hbox) {
            console.warn(`[${this.uuid}] dateMenu not found — nothing to do`);
            return;
        }
        if (this._cal)
            return; // already enabled

        this._dm = dm;
        this._origCalendar = dm._calendar;
        this._origToday = dm._date;
        this._hbox = hbox;
        this._syncing = false;

        try {
            this._installCard();
            this._connectPlumbing();
        } catch (e) {
            // Never leave the clock popup in a broken half-installed state.
            this.disable();
            throw e;
        }
    }

    _installCard() {
        const seed = GLib.build_filenamev([this.path, 'events-data.json']);
        const cache = GLib.build_filenamev([
            GLib.get_user_cache_dir(), 'persian-calendar-card', 'events.json',
        ]);
        this._store = new EventsStore(seed, cache);

        this._cal = new JalaliCalendarCard(
            this._store,
            this._dm.menu.box ?? this._dm.menu.actor,
            fn => this._scheduleSyncBar(fn));
        this._hbox.add_child(this._cal); // own column, right of the Gregorian
    }

    _scheduleSyncBar(fn) {
        if (this._syncBarIdleId)
            return;
        this._syncBarIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._syncBarIdleId = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    _connectPlumbing() {
        const dm = this._dm;

        // dateMenu plumbing talks to `dm._calendar`; route it to our card and
        // reset the Gregorian calendar ourselves when the popup opens.
        dm._calendar = this._cal;
        this._selId = this._cal.connect('selected-date-changed',
            (_cal, datetime) => {
                if (this._syncing)
                    return;
                this._syncing = true;
                try {
                    const date = gDateTimeToDate(datetime);
                    if (dm._eventsItem)
                        dm._eventsItem.setDate(date);
                    if (this._origCalendar)
                        this._origCalendar.setDate(date);
                } finally {
                    this._syncing = false;
                }
            });

        // Gregorian selection → Jalali card follows.
        this._origSelId = this._origCalendar.connect('selected-date-changed',
            (_cal, datetime) => {
                if (this._syncing)
                    return;
                this._syncing = true;
                try {
                    if (this._cal)
                        this._cal.setDate(gDateTimeToDate(datetime));
                } finally {
                    this._syncing = false;
                }
            });

        this._openStateId = dm.menu.connect('open-state-changed',
            (_menu, isOpen) => {
                if (isOpen) {
                    const now = new Date();
                    this._origCalendar?.setDate(now);
                    this._origToday?.setDate(now);
                }
            });

        // Keep the card honest about midnight rollovers.
        this._clockId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60,
            () => {
                this._cal?.refreshToday();
                return GLib.SOURCE_CONTINUE;
            });

        // Theme switches: rebuild so the holiday red follows the surface.
        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._themeContextId = this._themeContext.connect('changed',
            () => this._cal?._rebuild());

        this._stSettings = St.Settings.get();
        this._colorSchemeId = this._stSettings.connect('notify::color-scheme',
            () => this._cal?._rebuild());
        this._gtkThemeId = this._stSettings.connect('notify::gtk-theme',
            () => this._cal?._rebuild());

        this._store._onUpdated = () => {
            if (this._cal)
                this._cal._rebuild();
        };
    }

    disable() {
        if (this._clockId) {
            GLib.source_remove(this._clockId);
            this._clockId = null;
        }
        if (this._themeContext && this._themeContextId)
            this._themeContext.disconnect(this._themeContextId);
        this._themeContextId = null;
        this._themeContext = null;

        if (this._stSettings) {
            if (this._colorSchemeId)
                this._stSettings.disconnect(this._colorSchemeId);
            if (this._gtkThemeId)
                this._stSettings.disconnect(this._gtkThemeId);
        }
        this._colorSchemeId = null;
        this._gtkThemeId = null;
        this._stSettings = null;

        const dm = this._dm;
        if (dm) {
            if (this._openStateId && dm.menu)
                dm.menu.disconnect(this._openStateId);
            if (this._selId && this._cal)
                this._cal.disconnect(this._selId);
            if (this._origSelId && this._origCalendar)
                this._origCalendar.disconnect(this._origSelId);
        }
        this._openStateId = null;
        this._selId = null;
        this._origSelId = null;

        if (this._syncBarIdleId) {
            GLib.Source.remove(this._syncBarIdleId);
            this._syncBarIdleId = 0;
        }
        if (this._hbox && this._cal) {
            this._cal._cleanup();
            this._hbox.remove_child(this._cal);
            this._cal.destroy();
        }
        if (dm && this._origCalendar)
            dm._calendar = this._origCalendar;

        this._store?.destroy();
        this._cal = null;
        this._store = null;
        this._hbox = null;
        this._dm = null;
        this._origCalendar = null;
        this._origToday = null;
        this._syncing = false;
    }
}
