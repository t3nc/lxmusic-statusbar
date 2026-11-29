/* ============================================
   LX Music Statusbar — prefs.js
   设置界面（libadwaita）
   ============================================

   SPDX-FileCopyrightText: 2026 t3nc
   SPDX-License-Identifier: GPL-2.0-or-later
*/

import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/**
 * 建一个 Adw.SpinRow。
 *
 * 本机的 Adw（1.6/1.9）里 Adw.SpinRow 的构造器并不接受
 * lower / upper / step_increment / value 这些属性（会直接
 * 报 "No property lower on AdwSpinRow"）。数值范围要靠一个
 * Gtk.Adjustment 来承载，再把它交给 SpinRow：
 *
 *   const adj = new Gtk.Adjustment({ lower, upper, step_increment,
 *                                    page_increment, value });
 *   new Adw.SpinRow({ title, adjustment: adj, digits });
 *
 * digits：小数位数。0 表示整数（端口），1 表示 0.5 秒这种一位小数。
 */
function makeSpinRow({ title, subtitle, lower, upper,
                        step, page, value, digits = 0 }) {
    const adj = new Gtk.Adjustment({
        lower, upper, step_increment: step,
        page_increment: page, value,
    });
    // GJS 的 GObject object-initializer 不接受 undefined 的属性值；
    // subtitle 缺省时不能把它塞进对象字面量（否则报
    // "Invalid value 'undefined' for property subtitle"）。
    const props = { title, adjustment: adj, digits };
    if (subtitle != null)
        props.subtitle = subtitle;
    return new Adw.SpinRow(props);
}

export default class LXMusicStatusbarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(480, -1);

        const page = new Adw.PreferencesPage();

        // ── 行为 ──
        const behaviorGroup = new Adw.PreferencesGroup({
            title: '行为',
            description: '状态栏显示内容',
        });

        const behaviorBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 4,
            margin_top: 8,
            margin_bottom: 8,
        });

        // interval 是 double（0–30 秒）。0 = “最快”（内部 50ms 节奏，
        // 受 LX 响应时间自然限制）；默认 0.5s。
        const intervalSpin = makeSpinRow({
            title: '轮询间隔（秒）',
            subtitle: '0 = 最快；越小越跟得上声音，但越占 CPU',
            lower: 0.0, upper: 30, step: 0.1, page: 0.5,
            value: settings.get_double('interval'), digits: 1,
        });
        intervalSpin.connect('notify::value', () =>
            settings.set_double('interval', intervalSpin.value));
        settings.connect('changed::interval', () =>
            intervalSpin.set_value(settings.get_double('interval')));
        behaviorBox.append(intervalSpin);

        const showPausedSwitch = new Adw.SwitchRow({
            title: '暂停时显示歌曲信息',
            subtitle: '暂停时显示曲名/歌手而非歌词',
            active: settings.get_boolean('show-paused'),
        });
        showPausedSwitch.connect('notify::active', () =>
            settings.set_boolean('show-paused', showPausedSwitch.active));
        settings.connect('changed::show-paused', () =>
            showPausedSwitch.set_active(settings.get_boolean('show-paused')));
        behaviorBox.append(showPausedSwitch);

        behaviorGroup.add(behaviorBox);
        page.add(behaviorGroup);

        // ── 面板位置 ──
        const positionGroup = new Adw.PreferencesGroup({
            title: '面板位置',
            description: '歌词在顶栏出现的位置',
        });

        // [存储值, 显示标签]。顺序即下拉顺序，索引映射。
        const POSITION_OPTIONS = [
            ['far-left', '最左'],
            ['left', '靠左'],
            ['right', '靠右'],
            ['far-right', '最右'],
        ];
        const posIndex = (v) => {
            const i = POSITION_OPTIONS.findIndex(([s]) => s === v);
            return i >= 0 ? i : 2; // 找不到时回落到 right
        };

        const positionCombo = new Adw.ComboRow({
            title: '状态栏位置',
            // 本机的 gjs 没有 GLib.Strv 构造器；用 Gtk.StringList 当模型
            // （与 system-monitor 扩展的写法一致）。
            model: Gtk.StringList.new(
                POSITION_OPTIONS.map(([, label]) => label)),
        });
        positionCombo.set_selected(posIndex(settings.get_string('position')));
        positionCombo.connect('notify::selected', () =>
            settings.set_string(
                'position', POSITION_OPTIONS[positionCombo.selected][0]));
        settings.connect('changed::position', () =>
            positionCombo.set_selected(posIndex(settings.get_string('position'))));

        positionGroup.add(positionCombo);
        page.add(positionGroup);

        // ── 歌词外观 ──
        const appearanceGroup = new Adw.PreferencesGroup({
            title: '歌词外观',
            description: '字号与样式',
        });

        const fontSpin = makeSpinRow({
            title: '歌词字号',
            subtitle: '0 = 跟随主题默认大小',
            lower: 0, upper: 40, step: 1, page: 4,
            value: settings.get_int('lyric-font-size'), digits: 0,
        });
        fontSpin.connect('notify::value', () =>
            settings.set_int('lyric-font-size',
                Math.round(fontSpin.value)));
        settings.connect('changed::lyric-font-size', () =>
            fontSpin.set_value(settings.get_int('lyric-font-size')));

        appearanceGroup.add(fontSpin);

        // ── 配色皮肤 ──
        const SKIN_OPTIONS = [
            ['default', '跟随主题'],
            ['blue', '蓝色'],
            ['pink', '粉色'],
            ['green', '绿色'],
            ['amber', '琥珀'],
            ['mono', '灰阶'],
        ];
        const skinIndex = (v) => {
            const i = SKIN_OPTIONS.findIndex(([s]) => s === v);
            return i >= 0 ? i : 0;
        };
        const skinCombo = new Adw.ComboRow({
            title: '歌词配色皮肤',
            model: Gtk.StringList.new(
                SKIN_OPTIONS.map(([, label]) => label)),
        });
        skinCombo.set_selected(skinIndex(settings.get_string('lyric-skin')));
        skinCombo.connect('notify::selected', () =>
            settings.set_string(
                'lyric-skin', SKIN_OPTIONS[skinCombo.selected][0]));
        settings.connect('changed::lyric-skin', () =>
            skinCombo.set_selected(
                skinIndex(settings.get_string('lyric-skin'))));
        appearanceGroup.add(skinCombo);

        // ── 切换淡入 ──
        const fadeSwitch = new Adw.SwitchRow({
            title: '歌词切换淡入',
            subtitle: '每换一句歌词做一次短淡入（渐变跟随）',
            active: settings.get_boolean('lyric-fade'),
        });
        fadeSwitch.connect('notify::active', () =>
            settings.set_boolean('lyric-fade', fadeSwitch.active));
        settings.connect('changed::lyric-fade', () =>
            fadeSwitch.set_active(settings.get_boolean('lyric-fade')));
        appearanceGroup.add(fadeSwitch);

        page.add(appearanceGroup);

        // ── API 连接 ──
        const apiGroup = new Adw.PreferencesGroup({
            title: 'LX Music Open API',
            description:
                '请先在 LX Music 设置 → 高级设置中启用 Open API，' +
                '并确认下方端口一致。',
        });

        const portSpin = makeSpinRow({
            title: 'API 端口',
            lower: 1024, upper: 65535, step: 1, page: 1,
            value: settings.get_int('port'), digits: 0,
        });
        portSpin.connect('notify::value', () =>
            settings.set_int('port', Math.round(portSpin.value)));
        settings.connect('changed::port', () =>
            portSpin.set_value(settings.get_int('port')));

        apiGroup.add(portSpin);
        page.add(apiGroup);

        window.add(page);
    }
}
