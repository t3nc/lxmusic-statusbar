/* ============================================
   LX Music Statusbar — extension.js
   在顶部状态栏显示 LX Music 当前播放的歌词
   数据来源：LX Music 内置 Open API（HTTP）
   ============================================

   SPDX-FileCopyrightText: 2026 t3nc
   SPDX-License-Identifier: GPL-2.0-or-later
*/

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

// 轮询 /status 时需要的字段：播放状态、曲名、歌手、当前歌词行
const STATUS_FILTER = 'status,name,singer,lyricLineText';

/**
 * 每个"位置"值落到面板的哪个盒子、哪个索引。
 * index 为 null 表示追加到该盒子末尾。
 * `_leftBox`/`_rightBox` 是 Shell 私有内部结构（参照 system-monitor 扩展的
 * 同样做法）。若未来 Shell 改了命名，_applyPosition() 会静默回退到
 * addToStatusArea() 的默认位置。
 */
const PANEL_POSITIONS = {
    'far-left': {box: '_leftBox', index: 0},
    'left': {box: '_leftBox', index: null},
    'right': {box: '_rightBox', index: 0},
    'far-right': {box: '_rightBox', index: null},
};

/**
 * 把 GJS 的字节对象转成字符串。
 */
function bytesToString(bytes) {
    if (bytes == null)
        return null;
    if (typeof TextDecoder !== 'undefined')
        return new TextDecoder().decode(bytes);
    return String(bytes);
}

/**
 * 通过 curl 子进程做 GET（异步、非阻塞，不会冻结 Shell）。
 *
 * GJS 运行环境没有内置 fetch；而 Gio.Subprocess 在这个 glib 构建里
 * 传 flags 并不会真正接管 stdout（已验证 get_stdout_pipe() 恒为 null），
 * 所以改用已验证可行的组合：
 *   1. `GLib.spawn_command_line_async()`（1 参、fire-and-forget，返回
 *      true）后台跑 curl，把结果写进一个一次性临时文件；
 *   2. 每 150ms 轮询该临时文件，读到内容即返回；超过 ~2.25s
 *      （比 curl --max-time 2 略大）还没内容则判定失败返回 null。
 * 全程不阻塞 Shell 主循环。
 */
function httpGet(url) {
    return new Promise((resolve) => {
        let tmpFile;
        try {
            const [f] = Gio.File.new_tmp('lxlyricXXXXXX');
            tmpFile = f;
        } catch (e) {
            resolve(null);
            return;
        }
        if (!tmpFile) {
            resolve(null);
            return;
        }
        const tmpPath = tmpFile.get_path();
        // curl 用 -o 把响应写进临时文件；URL 单引号包裹保证作为单个 argv。
        const cmdline = `curl --silent --max-time 2 -o '${tmpPath}' '${url}'`;

        let settled = false;
        const finish = (val) => {
            if (settled)
                return;
            settled = true;
            // 同步删除临时文件（GLib.unlink，无 promise，避免未处理的 rejection）
            try {
                GLib.unlink(tmpPath);
            } catch (e) {}
            resolve(val);
        };

        try {
            GLib.spawn_command_line_async(cmdline);
        } catch (e) {
            finish(null);
            return;
        }

        // 内部对临时文件每 30ms 检查一次，让歌词更新更快跟得上；
        // 最多 ~2.25s（75 次，比 curl --max-time 2 略大）还没内容则判失败。
        let attempts = 0;
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            attempts++;
            try {
                const [ok, contents] = tmpFile.load_contents(null);
                if (ok && contents && contents.length > 0) {
                    finish(bytesToString(contents));
                    return GLib.SOURCE_REMOVE;
                }
            } catch (e) {}
            if (attempts >= 75) {
                finish(null);
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    });
}

/**
 * 面板上的歌词指示器。
 *
 * GNOME Shell 50 的 addToStatusArea() 要求传入一个 PanelMenu.Button
 * 实例。这里严格按照在本机上验证过能正常运行的同类扩展
 * （ClipboardManger、system-monitor）的写法：GObject.registerClass +
 * legacy _init() + super._init() + add_child()。
 */
// 歌词配色皮肤：每种给出一个前景色（十六进制，便于叠加透明度做渐变）
// 与默认不透明度。'default' 跟随主题前景色，其余为固定主题色。
const SKINS = {
    default: {fg: '#ffffff', op: 0.9},
    blue: {fg: '#4aa3ff', op: 0.95},
    pink: {fg: '#ff7eb6', op: 0.95},
    green: {fg: '#5fd08a', op: 0.95},
    amber: {fg: '#ffce54', op: 0.95},
    mono: {fg: '#c9c9c9', op: 0.85},
};

const LXLyricIndicator = GObject.registerClass(
class LXLyricIndicator extends PanelMenu.Button {
    _init(extension) {
        // Shell 50 的 St / PanelMenu 类使用 legacy _init() 模式（不是 ES
        // constructor），必须通过 super._init() 传参，内部 ButtonBox
        // 才会拿到正确的 GType。
        super._init(0.5, 'LX Music Statusbar');
        this._extension = extension;

        // 用一个可纵向居中的盒子承载歌词标签，保证歌词在状态栏里垂直居中
        this._box = new St.BoxLayout({
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._box.set_style_class_name('lxlyric-box');
        this.add_child(this._box);

        this._label = new St.Label({
            text: '',
            style_class: 'lxlyric-label',
            natural_width: 360,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._box.add_child(this._label);

        // 给按钮一个非空菜单，避免点击后弹出空框
        this.menu.addMenuItem(
            new PopupMenu.PopupMenuItem('LX Music Statusbar'));

        this._polling = false;
        this._lastText = '';
        this._lastFontSize = -1;
        this._lastSkin = '';
        this._timerId = 0;

        // 歌词切换渐变（_updateLabel 里触发一次淡入）：
        // _gradientId 是 30ms 的渐变定时器，_fadeId 是 50ms 冷却哨兵。
        // Clutter 不透明度基线为 1.0（基色/默认不透明度由 CSS 负责）。
        this._gradientId = 0;
        this._gradientTarget = 0.0;
        this._gradientStep = 0.0;
        this._curOpacity = 1.0;
        this._fadeId = 0;

        // 面板加载时先隐藏：LX Music 未运行时不保留任何空占位。
        // 首次轮询拿到文本后由 _updateLabel() 自动恢复显示。
        // 注意：本 shell 构建下 St.Widget 没有 set_visible()，用 hide()。
        this.hide();
    }

    /**
     * 启动歌词行切换淡入（“渐变跟随”）。
     * 基色/默认不透明度由 CSS（_applyStyle）负责；这里只在歌词行真正
     * 变化时，把标签的 Clutter 不透明度从 0 平滑拉到 1（约 0.5s）。
     * 已有淡入在跑就忽略，避免 0.1s 轮询下连续触发互相打断。
     */
    _maybeStartFade() {
        const enabled = this._extension._settings.get_boolean('lyric-fade');
        if (!enabled)
            return;
        if (this._fadeId)
            return; // 上一段淡入的冷却还没结束，别叠

        this._curOpacity = 0.0;
        this._gradientTarget = 1.0;
        this._gradientStep = 0.12;      // 每步 +0.12，约 8 步 ≈ 0.5s 淡入
        this._fadeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._fadeId = 0;
            return GLib.SOURCE_REMOVE;
        });
        this._ensureGradientRunning();
    }

    _ensureGradientRunning() {
        if (this._gradientId)
            return;
        this._gradientId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            this._curOpacity = Math.min(this._gradientTarget,
                this._curOpacity + this._gradientStep);
            try {
                this._label.opacity = this._curOpacity;
            } catch (e) {}
            if (this._curOpacity >= this._gradientTarget) {
                GLib.source_remove(this._gradientId);
                this._gradientId = 0;
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    start() {
        this._stopTimer();
        // interval 是 double（秒）。设为 0 表示“最快”：外部定时器用 50ms，
        // 但 _polling 守卫让同一时刻只允许一个请求在飞，实际节奏就被
        // curl 往返时间（约 150ms）自然限制住，既跟得紧又不空转。
        const seconds = this._extension._settings.get_double('interval');
        const ms = seconds <= 0
            ? 50
            : Math.max(50, Math.ceil(seconds * 1000));
        this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this.pollNow();
            return GLib.SOURCE_CONTINUE;
        });
        this._applyStyle();
        this.pollNow();
    }

    stop() {
        this._stopTimer();
    }

    destroy() {
        this._stopTimer();
        if (this._gradientId) {
            GLib.source_remove(this._gradientId);
            this._gradientId = 0;
        }
        if (this._fadeId) {
            GLib.source_remove(this._fadeId);
            this._fadeId = 0;
        }
        this._label?.destroy();
        this._label = null;
        super.destroy();
    }

    /**
     * 应用歌词样式：配色皮肤 + 字号。
     * 字号 0 = 跟随主题；皮肤决定标签颜色与默认不透明度。
     * 只在相关设置变化时重建一次 style 字符串，不每轮都折腾。
     */
    _applyStyle() {
        const settings = this._extension._settings;
        const px = Math.round(settings?.get_int('lyric-font-size') ?? 0);
        const skin = settings?.get_string('lyric-skin') ?? 'default';

        const changed = px !== this._lastFontSize || skin !== this._lastSkin;
        if (!changed || !this._label)
            return;
        this._lastFontSize = px;
        this._lastSkin = skin;

        const color = SKINS[skin]?.fg;
        const op = SKINS[skin]?.op ?? 0.9;
        const parts = [];
        if (px > 0)
            parts.push(`font-size: ${px}px;`);
        // 'default' 不写颜色，交给 stylesheet.css 的 @theme_fg_color
        // 跟随系统主题；其它皮肤用固定十六进制色。
        if (skin !== 'default' && color)
            parts.push(`color: ${color};`);
        // CSS 不透明度（与 Clutter 的 this._label.opacity 是两套东西，
        // 后者只管切换淡入动画，基线 1.0，这里不动它）。
        parts.push(`opacity: ${op};`);
        this._label.style = parts.join('');
    }

    pollNow() {
        if (this._polling || !this._label)
            return;
        this._polling = true;

        this._fetchStatus()
            .then((status) => this._updateLabel(status))
            .catch(() => {})
            .finally(() => {
                this._polling = false;
            });
    }

    async _fetchStatus() {
        const port = this._extension._settings.get_int('port');
        const url = `http://127.0.0.1:${port}/status?filter=${STATUS_FILTER}`;
        const body = await httpGet(url);
        if (!body)
            return null;
        try {
            return JSON.parse(body);
        } catch (e) {
            return null;
        }
    }

    _updateLabel(status) {
        if (!this._label)
            return;

        const settings = this._extension._settings;
        const showPaused = settings?.get_boolean('show-paused') ?? true;

        let text = '';
        if (status) {
            switch (status.status) {
                case 'playing': {
                    text = status.lyricLineText?.trim() ?? '';
                    if (!text) {
                        text = `♪ ${status.name ?? ''}` +
                            (status.singer ? ` — ${status.singer}` : '');
                    }
                    break;
                }
                case 'paused': {
                    if (showPaused) {
                        text = `⏸ ${status.name ?? ''}` +
                            (status.singer ? ` — ${status.singer}` : '');
                    }
                    break;
                }
                default:
                    // 'stoped' / 'error' / 'none'：不显示
                    break;
            }
        }

        if (text !== this._lastText) {
            this._lastText = text;
            this._label.set_text(text);
            // 歌词行真正变化时，触发一次淡入（“渐变跟随”）
            this._maybeStartFade();
        }
        // 没有文字（停止/出错/LX 未运行）时把整个按钮一起隐藏，不留空占位。
        // 注意：本 shell 构建下 St.Widget 没有 set_visible()，必须用
        // show()/hide()（Clutter.Actor 暴露的可见性方法）。
        if (text.length > 0)
            this.show();
        else
            this.hide();
    }

    _stopTimer() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
    }
});

export default class LXMusicStatusbarExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._indicator = new LXLyricIndicator(this);

        Main.panel.addToStatusArea(this.uuid, this._indicator);
        this._applyPosition();

        this._settings.connectObject(
            'changed::interval', () => this._indicator?.start(), this);
        this._settings.connectObject(
            'changed::position', () => this._applyPosition(), this);
        this._settings.connectObject(
            'changed::lyric-font-size',
            () => this._indicator?._applyStyle(), this);
        this._settings.connectObject(
            'changed::lyric-skin',
            () => this._indicator?._applyStyle(), this);

        this._indicator.start();
    }

    _applyPosition() {
        const indicator = this._indicator;
        if (!indicator)
            return;

        const key = this._settings.get_string('position');
        const target = PANEL_POSITIONS[key] ?
            Main.panel[PANEL_POSITIONS[key].box] :
            Main.panel._rightBox;
        if (!target) {
            console.log('LX Music Statusbar: 无法获取面板容器，保持默认位置');
            return;
        }

        try {
            indicator.get_parent()?.remove_child(indicator);
            // index === null（'left' / 'far-right'）→ 追加到该盒子末尾
            const spec = PANEL_POSITIONS[key];
            const idx = (spec && spec.index !== null) ?
                spec.index : target.get_n_children();
            target.insert_child_at_index(indicator, idx);
        } catch (e) {
            console.log('LX Music Statusbar: 调整面板位置失败:', e);
        }
    }

    disable() {
        this._settings?.disconnectObject(this);
        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
