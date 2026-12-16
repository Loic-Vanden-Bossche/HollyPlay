<h1 align="center">
  <img src="apps/web/public/hollyplay.svg" width="54" alt="HollyPlay logo"><br>
  HollyPlay
</h1>

<p align="center">
  <strong>Play your PC games in a browser, on your own network.</strong><br>
  Pick a game on your laptop, grab a controller and play. Your gaming PC does the rendering.
</p>

<p align="center">
  <a href="https://github.com/LizardByte/Sunshine"><img height="20" alt="Sunshine host" src="https://img.shields.io/badge/Sunshine-host-241a32?style=flat-square&amp;labelColor=a64334"></a>
  <a href="https://github.com/MrCreativ3001/moonlight-web-stream"><img height="20" alt="Moonlight Web" src="https://img.shields.io/badge/Moonlight-Web-241a32?style=flat-square&amp;labelColor=624799"></a>
  <a href="https://docs.docker.com/compose/"><img height="20" alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-241a32?style=flat-square&amp;logo=docker&amp;logoColor=77cbff"></a>
  <a href="LICENSE"><img height="20" alt="GPL-3.0-or-later" src="https://img.shields.io/badge/License-GPLv3%2B-241a32?style=flat-square&amp;labelColor=b62455"></a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Quick start</strong></a> ·
  <a href="#product-tour">Product tour</a> ·
  <a href="#features">Features</a> ·
  <a href="docs/self-hosting.md">Server guide</a> ·
  <a href="#updates-and-backups">Updates and backups</a>
</p>

[![HollyPlay library with GTA VI – LarpCity selected and a shelf of games](docs/screenshots/library.jpg)](docs/screenshots/library.jpg)

## Product tour

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/gameplay.jpg"><img src="docs/screenshots/gameplay.jpg" width="100%" alt="Live GTA VI – LarpCity gameplay in the HollyPlay browser player"></a>
      <br><strong>From the shelf to the game</strong><br>
      Launch a title in the browser. The HollyPlay button stays within reach while you play.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/game-video.jpg"><img src="docs/screenshots/game-video.jpg" width="100%" alt="HollyPlay reporting a 1080p 60 fps HEVC stream over GTA VI – LarpCity"></a>
      <br><strong>See what’s streaming</strong><br>
      Press F2 to check the active codec, resolution and frame rate. Reconnect to apply new video settings.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="docs/screenshots/search.jpg"><img src="docs/screenshots/search.jpg" width="100%" alt="Library search results with GTA VI – LarpCity first"></a>
      <br><strong>Find a game in a few keystrokes</strong><br>
      Press / to search, browse recent games or keep favorites together on this device.
    </td>
    <td width="50%" valign="top">
      <a href="docs/screenshots/controls.jpg"><img src="docs/screenshots/controls.jpg" width="100%" alt="Mouse, touch and controller button preferences"></a>
      <br><strong>Make the controls feel familiar</strong><br>
      Choose how the mouse and touchscreen behave, or swap A/B and X/Y to match your controller.
    </td>
  </tr>
</table>

<small>Captured on a live HollyPlay installation in French. “GTA VI – LarpCity” is the label used by that host. Its games, artwork, enhanced metadata and Windows integrations are specific to that installation. Your library comes from your own Sunshine host.</small>

## Features

- **Your games and saves stay on your PC.** Sunshine runs the apps. HollyPlay streams video and audio to the browser and sends your input back.
- **Bring your own library.** Pair once to import your Sunshine applications and available cover art. Add or rename titles in Sunshine, then run `python3 hollyplay.py sync`.
- **Pick up where you left off.** Return to the library to disconnect, then select the same app to resume while it is still running. Save and quit before switching titles.
- **Use your own infrastructure.** The installer creates a local owner account, a private PostgreSQL database and a dedicated gateway. No Google account, domain name, cloud API keys or Kubernetes cluster is required.

## Quick start

You need a **Linux x86-64 server** with Git, Python 3.10+ and [Docker with the Compose plugin](https://docs.docker.com/compose/install/), plus a **gaming PC** running [Sunshine](https://docs.lizardbyte.dev/projects/sunshine/latest/md_docs_2getting__started.html) on the same trusted LAN. Keep the PC awake. Add at least one app in Sunshine and open its **PIN** page.

### 1. Run the installer on the server

```sh
git clone https://github.com/Loic-Vanden-Bossche/HollyGaming.git
cd HollyGaming
python3 hollyplay.py install
```

Enter the **server’s LAN IPv4 address** and choose an owner password. Press Enter at the address prompt only if the browser runs on the server itself. The first build downloads dependencies and compiles the gateway. It can take several minutes.

### 2. Pair your gaming PC

Enter the **gaming PC’s LAN IPv4 address** when prompted. Type the four-digit code from the terminal into Sunshine’s **PIN** page and name the device HollyPlay. The terminal prints the number of imported apps.

Want to explore first? Skip the PC prompt, then run `python3 hollyplay.py pair` when ready.

### 3. Open HollyPlay

Copy **only** `.hollyplay/root.crt` to your client over a trusted connection. [Verify its fingerprint and trust it once](docs/self-hosting.md#trust-the-server-certificate). Open the **exact HTTPS URL** printed by the installer, sign in with your password and select a game. Start with a current desktop version of Chrome or Edge.

> **Private use only.** The quick start is for one trusted owner, one gaming PC and one browser stream at a time. Anyone with access can control the PC and see its display. Keep the server on a trusted LAN or private VPN. Do not forward its ports to the internet.

## Everyday commands

Run these in the repository directory on the server.

| Task | Command |
| --- | --- |
| Check services | `python3 hollyplay.py status` |
| Refresh apps and covers | `python3 hollyplay.py sync` |
| Pair or replace a PC | `python3 hollyplay.py pair` |
| Change a forgotten password and sign out all browsers | `python3 hollyplay.py password` |
| Stop or start the platform | `python3 hollyplay.py stop` or `python3 hollyplay.py start` |

## Updates and backups

Save your game and disconnect before maintenance. [Back up the private directory and Docker volumes](docs/self-hosting.md#backup-and-restore), then run the following from the repository root.

```sh
git pull --ff-only
python3 hollyplay.py update
```

The installer reuses credentials, pairing and history, applies migrations and checks HTTPS. See the [server guide](docs/self-hosting.md) for recovery, troubleshooting, removal and the differences between the two deployment profiles.

## Development

The [React client](apps/web), [Fastify API](apps/api), [Moonlight gateway](apps/gateway) and [database](packages/database) share a Yarn workspace. Use Node.js 24 with Corepack, Chrome and Docker. Run `corepack yarn install --immutable`, `corepack yarn check` and `corepack yarn test:postgres`. Run `python3 tests/compose-smoke.py` for a disposable installation test from versioned files.

## License and credits

HollyPlay is licensed under [GPL-3.0-or-later](LICENSE). It builds on [Sunshine](https://github.com/LizardByte/Sunshine), [Moonlight Web Stream](https://github.com/MrCreativ3001/moonlight-web-stream) and [Moonlight Common Rust](https://github.com/MrCreativ3001/moonlight-common-rust). See [third-party credits and source revisions](NOTICE.txt). Game artwork and trademarks belong to their respective owners.
