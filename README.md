# AlienDJ

AlienDJ runs on the host computer and opens in a browser. Guests join from their phones without installing anything.

## Download

| Platform | File |
| --- | --- |
| Windows 10/11 x64 | [AlienDJ.exe](dist/AlienDJ-Windows-x64.exe) |
| macOS 13+ on Apple silicon | [AlienDJ.app ZIP](dist/AlienDJ-macOS-Apple-Silicon.zip) |
| macOS 13+ on Intel | [AlienDJ.app ZIP](dist/AlienDJ-macOS-Intel.zip) |

Use **Download raw file** on the GitHub file page. On Windows, double-click the EXE. On macOS, unzip the archive and open AlienDJ.app. The launchers are unsigned and the Mac apps have not been notarized. OS security policy may prevent opening them. The [checksums](dist/SHA256SUMS) cover all three downloads.

The first run downloads Node.js, standalone Python, FFmpeg, yt-dlp and Mutagen over HTTPS. The launcher checks SHA-256 hashes and caches the files under your user cache directory in AlienDJ. No administrator access is required. Later launches reuse those files. Keep the launcher open during playback. Stop the server by closing the Windows console or using Stop server on macOS.

### Windows source option

If the unsigned EXE is blocked, the source version also runs using a local Node.js 24 and Python 3.10+ installation. Open AlienDJ.cmd from the extracted repository. It installs the app dependencies and FFmpeg in the checkout, then starts the browser player.

## Linux

Use a glibc-based 64-bit x86 or ARM distribution with Bash and Python 3.10 or later. Debian 12 and Ubuntu 22.04 or later are recommended. The setup script also handles Fedora and Arch package managers. Download the source ZIP and extract it, or clone this repository. Open a terminal in the project directory and run

```bash
./setup.sh --start
```

If ZIP extraction removed the executable flag, use `bash setup.sh --start`. The script installs missing system tools with the package manager and may ask for sudo. It installs pinned Node.js and Python packages in .runtime and JavaScript packages in node_modules. Running `./setup.sh` alone installs without starting. For subsequent launches run `./start.sh`. Stop with Ctrl+C.

## Android (Termux)

Keep the checkout in your Termux home directory so symlinks and executable files work. For a fresh install, run `pkg install git -y` and `git clone https://github.com/PraveenKumarKanta/AlienDJ.git ~/AlienDJ` first. For an existing checkout, run `git -C ~/AlienDJ pull --ff-only` to get the latest setup script.

```bash
cd ~/AlienDJ
bash setup.sh --start
```

Setup installs Termux's Node.js LTS, npm, Python, pip and FFmpeg. It relinks `.runtime/node` to `$PREFIX`, reinstalls the app dependencies and makes `start.sh` executable. Rerun setup to repair an older installation. For later launches use `./start.sh`.

## Start a party

Open http://localhost:3852 on the host if the browser did not open automatically. The first browser that creates a party controls audio. Keep it open and connected to the speakers. Only run this server on a trusted local network. Guests can request downloads and change the queue. Avoid exposing the port to the internet.

1. Choose Create a party and enter your name. Show the QR to friends on the same Wi-Fi. You can reopen it from the party code in the header. If the QR points to the wrong adapter, set PUBLIC_URL to the correct local origin before starting the server.
2. Open MusicAlien using the button or swipe right. Choose Load demo set to try three original synthesized tracks, import local audio, or search for music you have permission to save. Use the YouTube or SoundCloud tab to search. The down arrow saves a track to Party Library. That tab also lists previously played tracks and lets you filter by title or artist and queue them again. Queue reserves a position immediately. The first ready track at the head of the queue becomes Now Playing.
3. Drag the dotted handle to reorder. Select a ready queue row to adjust start and end. The host can preview the edit through the same speakers.
4. Press Play. Mix now starts a blend after the chosen delay, adjusted around estimated beats and bass returns. Zero starts immediately. Without a manual mix the player measures the next track’s intro, starting at its trim point. The blend starts that many seconds before the current trim end and finishes at the first sustained bass entry. Available playing time limits very long intros. If bass starts immediately or no bass is detected, the player blends over eight bars at the estimated tempo. Manual blends default to 16 seconds and can be set from 4 to 60 seconds, subject to available audio. This uses equal-power curves and high-pass and low-pass sweeps. It does not time-stretch tracks. The host can click the current waveform to seek.

## Guests and queue

Choose one emoji on the join screen. Open your profile to change it. You can search by name or paste an emoji into the picker. Guest avatars appear above the queue, and each track shows who added it.

Only the host plays audio. Guest Sync refreshes the party state and reconnects a dropped session while the party is available. The queue total excludes Now Playing, uses trimmed lengths, and includes estimates while downloading. A plus sign means some durations are unknown.

The moon or sun toggles a locally saved theme. A green Up Next badge means the next BPM estimate is within 2.4% of the current tempo.

## Screen locking

Keep awake is enabled by default on the host. Start playback and leave the player or MusicAlien visible. **Screen awake** means the browser granted a screen wake lock. Pausing, ending playback, or leaving the page releases the request. Returning to the player requests it again if music is playing. Tap the monitor button to toggle the setting for this device.

On a local Wi-Fi HTTP address the browser may not offer a native wake lock. **Keep awake · fallback** means a muted inline video is running to discourage automatic sleep. It does not guarantee that the display stays on. Use localhost on the computer running the server or HTTPS for the native wake lock. If the browser denies or releases it, tap **Retry wake lock**. Manually locking the device can still suspend browser audio. When a hidden media player is interrupted, AlienDJ tries to preserve the position and resume when you return.

The host sends the mixed audio to a persistent media player and requests playback mode where supported. Supported lock screens can show track information and play, pause, skip or seek. During a temporary network outage the host continues with buffered audio and reconciles track changes when it reconnects. A guest can lock their phone without stopping the host.

On Windows the server requests that the system stay awake during playback. The separate browser wake lock keeps the display on while the host page is visible and playing, subject to device policy. The request ends when playback stops or the server exits. A disconnected host has a 90-second grace period. Manual sleep, shutdown, closing the tab, or a mobile OS suspending the browser can still interrupt playback. For longer sessions use the PC as host and phones as guests.

## Setup and testing

For a source checkout, use Node 24, Python 3.10+, FFmpeg and npm ci. Install requirements.txt in a virtual environment. Set ALIENDJ_PYTHON and ALIENDJ_FFMPEG to absolute paths if they are outside PATH. No separate MusicAlien checkout is needed. The bridge adapts the MusicAlien catalog, metadata tagging and conversion code. Run npm test with the server running and Chrome installed. Run `node wake.test.js` to exercise the screen wake lock, Wi-Fi fallback and simulated interruptions. The main test renders audio offline, exercises two browser sessions and checks live search. Search and downloads depend on provider access. A provider can reject downloads even when search works.

Party state is in memory. Server restart ends parties. Imported files stay in the host tab, so refreshing loses access to those files. Online audio is staged in temporary folders on the server. Rooms expire 30 minutes after everyone leaves while the server is running. Abrupt shutdown may leave temporary files behind. Downloads allow source files up to 1 GiB. Downloading and conversion each stop after five minutes without progress. Retry can resume a partial download in the same party when the provider supports it. Leave enough host storage for both the original and the converted audio.

For online tracks of 15 minutes or more, the browser plays the compressed MP3 and analyzes a compact mono waveform. Shorter tracks and local imports still decode into browser memory. To check download recovery with a local test fixture, run `node --test download.test.js` with FFmpeg and the project's Python environment available.

## Desktop builds

Install Node 24, Python 3.10+ and Go 1.26 or later. Run `npm ci` and `python packaging/build.py` from the repository root. This bundles the browser UI, embeds the server and cross-compiles all three launchers into dist. The runtime URLs and checksums are pinned in packaging/runtimes.json. Desktop builds can be checked with `--check` or launched without opening a browser with `--no-open`. The browser tests use Google Chrome. The bundled Plus Jakarta Sans font license is included in public/FONT-LICENSE.txt.

