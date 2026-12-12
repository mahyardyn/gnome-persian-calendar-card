import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';

import * as J from './jalaali.js';

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const faNum = n => String(n).replace(/\d/g, d => FA_DIGITS[Number(d)]);

const JMONTHS = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
];

const WEEKDAYS = [
    'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه',
];

// Visual column order (left -> right): Fri Thu Wed Tue Mon Sun Sat
const COL_LETTERS = ['ج', 'پ', 'چ', 'س', 'د', 'ی', 'ش'];

const FONT = 'Vazirmatn, Noto Kufi Arabic, Noto Naskh Arabic, sans-serif';
const HOLIDAY_RED = { light: '#c01c24', dark: '#f66151' };

// St.BoxLayout added `orientation` in GNOME 48 and removed `vertical` in 51.
const VERTICAL_BOX_PROP = parseInt(Config.PACKAGE_VERSION, 10) >= 48
    ? { orientation: Clutter.Orientation.VERTICAL }
    : { vertical: true };

function dateFromJdn(jdn) {
    const { gy, gm, gd } = J.d2g(jdn);
    return new Date(gy, gm - 1, gd);
}

function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate();
}

export const JalaliCalendarCard = GObject.registerClass({
    GTypeName: 'PersianCalendarCard',
    Signals: {
        'selected-date-changed': { param_types: [GLib.DateTime.$gtype] },
    },
}, class PersianCalendarCard extends St.BoxLayout {
    constructor(store, themeSurface, scheduleIdle) {
        super({
            style_class: 'datemenu-calendar-column',
            ...VERTICAL_BOX_PROP,
            text_direction: Clutter.TextDirection.RTL,
            y_align: Clutter.ActorAlign.START,
            style: `font-family: ${FONT};`,
        });

        this._store = store;
        this._eventSource = null;
        this._themeSurface = themeSurface;
        this._scheduleIdle = scheduleIdle;
        this._adj = null;
        this._adjSignals = null;
        this._selectedDate = new Date();
        this._today = new Date();
        this._shouldGrabFocus = false;

        this._build();
        this.rebuild();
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
        this._eventSource = null;
        this._refreshBtn = null;
        this._occScrollBar = null;
        this._occCard = null;
        this._occScroll = null;
        this._occBox = null;
        this._occList = null;
        this._occTitle = null;
        this._calBox = null;
        this._backBtn = null;
        this._fwdBtn = null;
        this._navTitle = null;
        this._weekdayLabel = null;
        this._title = null;
        this._grid = null;
    }

    _isDarkSurface() {
        const node = this._themeSurface.peek_theme_node();
        if (node) {
            const bg = node.get_background_color();
            if (bg.alpha > 8) {
                const lum = (0.2126 * bg.red + 0.7152 * bg.green + 0.0722 * bg.blue) / 255;
                return lum < 0.5;
            }
        }
        const stSettings = St.Settings.get();
        if (stSettings.color_scheme === St.SystemColorScheme.PREFER_DARK)
            return true;
        return Boolean(stSettings.gtk_theme && stSettings.gtk_theme.includes('Dark'));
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
        // Explicit LTR keeps visual column indices aligned with COL_LETTERS.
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
        // LTR keeps the refresh button on the left and the RTL date title on the right.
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

        // External scrollbar on the left edge prevents overlapping right-aligned Persian text.
        const adj = this._vAdjustment();
        this._occScrollBar = new St.ScrollBar({
            ...VERTICAL_BOX_PROP,
            adjustment: adj,
            visible: false,
        });
        // Defer visibility updates out of vfunc_allocate() to avoid Clutter allocation warnings.
        const scheduleSyncBar = () => {
            this._scheduleIdle(() => {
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
            // Redraw card on scroll to prevent subpixel glyph ghosting on the right edge.
            adj.connect('notify::value', () => this._occCard.queue_redraw()),
        ];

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
        return this._occScroll.vadjustment ?? this._occScroll.vscroll.adjustment;
    }

    setEventSource(eventSource) {
        this._eventSource = eventSource;
    }

    updateTimeZone() {
        this._today = new Date();
        this.rebuild();
        this._updateHeader();
    }

    setDate(date) {
        this._today = new Date();
        const changed = !sameDay(date, this._selectedDate);
        this._selectedDate = date;
        const tj = J.toJalaali(date);
        this._viewJy = tj.jy;
        this._viewJm = tj.jm;
        this.rebuild();
        this._updateHeader();
        if (changed) {
            this.emit('selected-date-changed',
                GLib.DateTime.new_from_unix_local(Math.floor(date.getTime() / 1000)));
        }
    }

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
        this.rebuild();
    }

    _dayClass(cell) {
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

    rebuild() {
        this._grid.destroy_all_children();
        const layout = this._grid.layout_manager;

        COL_LETTERS.forEach((letter, col) => {
            const label = new St.Label({
                text: letter,
                style_class: 'calendar-day-heading',
                x_align: Clutter.ActorAlign.CENTER,
            });
            layout.attach(label, col, 0, 1, 1);
        });

        const { cells } = J.monthGrid(this._viewJy, this._viewJm);
        const todayJ = J.toJalaali(this._today);
        const selJ = J.toJalaali(this._selectedDate);
        const red = HOLIDAY_RED[this._isDarkSurface() ? 'dark' : 'light'];
        let selectedButton = null;

        for (const cellInfo of cells) {
            const isToday = cellInfo.jy === todayJ.jy &&
                cellInfo.jm === todayJ.jm && cellInfo.jd === todayJ.jd;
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
                isHoliday: Boolean(info && info.h),
                hasOccasion: Boolean(info && (info.e.length || info.h)),
            };

            const btn = new St.Button({
                label: faNum(cellInfo.jd),
                style_class: this._dayClass(cell),
                accessible_name:
                    `${faNum(cellInfo.jd)} ${JMONTHS[cellInfo.jm - 1]} ${faNum(cellInfo.jy)}`,
            });
            if (cell.inMonth && (cell.isFriday || cell.isHoliday) && !cell.isToday)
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

        this._navTitle.text = `${JMONTHS[this._viewJm - 1]} ${faNum(this._viewJy)}`;
        this._updateOccasions();

        if (this._shouldGrabFocus && selectedButton) {
            this._shouldGrabFocus = false;
            selectedButton.grab_key_focus();
        }
    }

    _updateOccasions() {
        const j = J.toJalaali(this._selectedDate);
        const info = this._store.dayInfo(j.jy, j.jm, j.jd);
        const events = info ? info.e : [];

        if (sameDay(this._selectedDate, this._today)) {
            this._occTitle.text = 'امروز';
        } else {
            const tj = J.toJalaali(this._today);
            this._occTitle.text = j.jy !== tj.jy
                ? `${faNum(j.jd)} ${JMONTHS[j.jm - 1]} ${faNum(j.jy)}`
                : `${faNum(j.jd)} ${JMONTHS[j.jm - 1]}`;
        }

        this._occList.destroy_all_children();
        this._vAdjustment().value = 0;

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
        this._weekdayLabel.text = WEEKDAYS[this._today.getDay()];
        this._title.text = `${faNum(t.jd)} ${JMONTHS[t.jm - 1]} ${faNum(t.jy)}`;
    }

    refreshToday() {
        const now = new Date();
        if (!sameDay(now, this._today)) {
            this._today = now;
            this._updateHeader();
            this.rebuild();
        }
    }
});
