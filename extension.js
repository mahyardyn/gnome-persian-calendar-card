import GLib from 'gi://GLib';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { JalaliCalendarCard } from './src/calendarCard.js';
import { EventsStore } from './src/eventsStore.js';

function gDateTimeToDate(datetime) {
    return new Date(datetime.to_unix() * 1000 + datetime.get_microsecond() / 1000);
}

export default class PersianCalendarCardExtension extends Extension {
    enable() {
        const dm = Main.panel.statusArea.dateMenu;
        const calParent = dm && dm._calendar ? dm._calendar.get_parent() : null;
        const hbox = calParent ? calParent.get_parent() : null;
        if (!dm || !dm._calendar || !hbox) {
            console.warn(`[${this.uuid}] dateMenu not found — nothing to do`);
            return;
        }
        if (this._cal)
            return;

        this._dm = dm;
        this._origCalendar = dm._calendar;
        this._origToday = dm._date;
        this._hbox = hbox;
        this._syncing = false;

        this._installCard();
        this._connectPlumbing();
    }

    disable() {
        if (this._clockId) {
            GLib.Source.remove(this._clockId);
            this._clockId = 0;
        }
        if (this._syncBarIdleId) {
            GLib.Source.remove(this._syncBarIdleId);
            this._syncBarIdleId = 0;
        }

        if (this._themeContext && this._themeContextId)
            this._themeContext.disconnect(this._themeContextId);
        this._themeContextId = 0;
        this._themeContext = null;

        if (this._stSettings) {
            if (this._colorSchemeId)
                this._stSettings.disconnect(this._colorSchemeId);
            if (this._gtkThemeId)
                this._stSettings.disconnect(this._gtkThemeId);
        }
        this._colorSchemeId = 0;
        this._gtkThemeId = 0;
        this._stSettings = null;

        if (this._dm) {
            if (this._openStateId)
                this._dm.menu.disconnect(this._openStateId);
            if (this._selId && this._cal)
                this._cal.disconnect(this._selId);
            if (this._origSelId && this._origCalendar)
                this._origCalendar.disconnect(this._origSelId);
            if (this._origCalendar)
                this._dm._calendar = this._origCalendar;
        }
        this._openStateId = 0;
        this._selId = 0;
        this._origSelId = 0;

        if (this._hbox && this._cal) {
            this._hbox.remove_child(this._cal);
            this._cal.destroy();
        }
        if (this._store)
            this._store.destroy();

        this._cal = null;
        this._store = null;
        this._hbox = null;
        this._dm = null;
        this._origCalendar = null;
        this._origToday = null;
        this._syncing = false;
    }

    _installCard() {
        const seed = GLib.build_filenamev([this.path, 'src', 'events-data.json']);
        const cache = GLib.build_filenamev([
            GLib.get_user_cache_dir(), 'persian-calendar-card', 'events.json',
        ]);
        this._store = new EventsStore(seed, cache);

        this._cal = new JalaliCalendarCard(
            this._store,
            this._dm.menu.box,
            fn => this._scheduleSyncBar(fn));
        this._hbox.add_child(this._cal);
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

        // Route dateMenu's calendar reference to our card so popup plumbing updates it.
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
                    this._origCalendar.setDate(date);
                } finally {
                    this._syncing = false;
                }
            });

        this._origSelId = this._origCalendar.connect('selected-date-changed',
            (_cal, datetime) => {
                if (this._syncing)
                    return;
                this._syncing = true;
                try {
                    this._cal.setDate(gDateTimeToDate(datetime));
                } finally {
                    this._syncing = false;
                }
            });

        this._openStateId = dm.menu.connect('open-state-changed',
            (_menu, isOpen) => {
                if (isOpen) {
                    const now = new Date();
                    this._origCalendar.setDate(now);
                    if (this._origToday)
                        this._origToday.setDate(now);
                }
            });

        this._clockId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            this._cal.refreshToday();
            return GLib.SOURCE_CONTINUE;
        });

        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._themeContextId = this._themeContext.connect('changed',
            () => this._cal.rebuild());

        this._stSettings = St.Settings.get();
        this._colorSchemeId = this._stSettings.connect('notify::color-scheme',
            () => this._cal.rebuild());
        this._gtkThemeId = this._stSettings.connect('notify::gtk-theme',
            () => this._cal.rebuild());

        this._store.setOnUpdated(() => this._cal.rebuild());
    }
}
