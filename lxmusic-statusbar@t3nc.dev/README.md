# LX Music Statusbar

[![GNOME Shell](https://img.shields.io/badge/GNOME%20Shell-45%20–%2050-blueviolet)](https://gnome.org)
[![License: GPL-2.0](https://img.shields.io/badge/License-GPLv2%2B-blue)](LICENSE)
[![LX Music](https://img.shields.io/badge/Powered%20by-LX%20Music%20Open%20API-green)](https://lx-music.org/)
[![Releases](https://img.shields.io/github/downloads/t3nc/lxmusic-statusbar/latest/total)](https://github.com/t3nc/lxmusic-statusbar/releases)

A GNOME Shell extension that shows the **current lyric line** of [LX Music](https://lx-music.org/) right in your top status bar.

It reads the song state from LX Music's built-in **Open API** (a tiny local HTTP server) and polls it a few times a second, so the lyric in the panel stays in sync with what's playing.

## What it does

- Shows the current lyric line while playing (falls back to `♪ song — artist`).
- Shows `⏸ song — artist` while paused (toggleable).
- Hides entirely when nothing is playing / the API is unreachable.
- **Position**: choose where it sits — far-left / left / right / far-right.
- **Polling interval**: 0.1–30 s, or `0` = "as fast as possible" (self-throttles to the curl round-trip, ~150 ms).
- **Lyric styling**: font size, color "skins" (follow-theme / blue / pink / green / amber / mono), and a fade-in on each lyric change.

## Requirements

- **GNOME Shell 45 – 50** (tested on 50).
- **LX Music** with the built-in Open API enabled:
  - In LX Music → Settings → Advanced (高级设置) → enable **Open API**.
  - Note the port it listens on (default `23330`).
- The `curl` binary on `PATH` (the extension shells out to `curl` for the HTTP GET, because GNOME Shell's JS runtime has no built-in `fetch`).

> LX Music must be running with the Open API enabled for the lyric to appear. On this machine a systemd user service keeps it alive:
> `~/.config/systemd/user/lx-music.service` (`systemctl --user enable --now lx-music`).

## Install

### From a release package
Grab the latest `.shell-extension.zip` from [Releases](https://github.com/t3nc/lxmusic-statusbar/releases):
```sh
gnome-extensions install ./lxmusic-statusbar@t3nc.dev-10.shell-extension.zip
gnome-extensions enable lxmusic-statusbar@t3nc.dev
```
Then log out and back in (or reboot) so the shell loads it.

### From source
```sh
git clone https://github.com/t3nc/lxmusic-statusbar
mkdir -p ~/.local/share/gnome-shell/extensions
cp -r lxmusic-statusbar@t3nc.dev ~/.local/share/gnome-shell/extensions/
glib-compile-schemas ~/.local/share/gnome-shell/extensions/lxmusic-statusbar@t3nc.dev/schemas
gnome-extensions enable lxmusic-statusbar@t3nc.dev
```
Log out and back in.

## Settings

Open it with **Extensions → LX Music Statusbar** (or `gnome-extensions prefs lxmusic-statusbar@t3nc.dev`):

| Setting | Meaning |
| --- | --- |
| 轮询间隔（秒） `interval` | How often to poll. `0` = fastest. |
| 暂停时显示歌曲信息 `show-paused` | Show `⏸ song` instead of hiding when paused. |
| 状态栏位置 `position` | far-left / left / right / far-right. |
| 歌词字号 `lyric-font-size` | `0` = follow theme. |
| 歌词配色皮肤 `lyric-skin` | follow-theme / blue / pink / green / amber / mono. |
| 歌词切换淡入 `lyric-fade` | Fade the lyric in on each line change. |
| API 端口 `port` | LX Music Open API port (default 23330). |

## Building the package

```sh
gnome-extensions pack -f -o . lxmusic-statusbar@t3nc.dev
# → ./lxmusic-statusbar@t3nc.dev-10.shell-extension.zip
```
Attach that `.zip` to a GitHub [Release](https://github.com/t3nc/lxmusic-statusbar/releases) and people can install it straight from the link.

## License

GPL-2.0-or-later. See [LICENSE](LICENSE).
