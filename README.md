<div align="center">

# Architect’s To-Do List (`ArchOffice`)

**Bilingual, offline-first studio operations suite for architecture offices — built on Node.js 24 & SQLite WAL.**

[![Release v1.8.5](https://img.shields.io/badge/Release-v1.8.5--updated-0f766e?style=for-the-badge&logo=github)](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated)
[![Node.js 24](https://img.shields.io/badge/Node.js-v24.20.0_Zero--Deps-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](package.json)
[![SQLite WAL](https://img.shields.io/badge/Storage-node%3Asqlite_WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](storage.cjs)
[![Platforms](https://img.shields.io/badge/Platforms-Windows_x64_%7C_Linux_x64-1e293b?style=for-the-badge)](#downloads--quick-install)
[![Languages](https://img.shields.io/badge/UI-Persian_RTL_%7C_English_LTR-4f46e5?style=for-the-badge)](ui/workspace.html)

**[English](README.md)** · **[فارسی (راهنمای کامل فارسی)](README.fa.md)** · **[Linux Server Guide](docs/27-linux-server-install.fa.md)** · **[Windows Install Guide](docs/22-windows-install.fa.md)** · **[GitHub Releases](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated)**

</div>

---

**Architect’s To-Do List (`ArchOffice`)** unifies architectural project planning, client/contract accounting, project controls, drawing revision reviews, real-time private chat (`SSE`), staff work orders, and offline AES-256-GCM backups inside a single self-contained local runtime with **zero third-party `npm` runtime dependencies**.

> [!NOTE]
> Each installation hosts **one isolated office** (`office.db` via `node:sqlite` WAL) over HTTP (`127.0.0.1` loopback by default, or optional LAN bind). Built-in HTTPS/TLS is intentionally omitted — for multi-user remote access, deploy on a trusted private subnet or behind Nginx/Caddy using `ARCHOFFICE_PUBLIC_ORIGINS` and `ARCHOFFICE_TRUST_PROXY=1`.

---

## Downloads & Quick Install

Both Windows and Linux packages bundle a verified **Node.js `v24.20.0` runtime** — target machines and Linux servers need no pre-installed Node.js or `npm`.

| Platform | Package | Size | SHA-256 Digest | Download |
|---|---|---|---|---|
| **Windows x64** | Self-contained GUI Installer (`Setup.exe`) | `35.9 MB` (`37,650,944 B`) | `ad87934d6cd7c9c25f4d9f6e2dc04860616bfb6d2138e06db5cd2796880a2f3b` | [Download `.exe`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-updated-x64.exe) |
| **Linux x64 Server** | Self-extracting Terminal Installer (`.run`) | `45.1 MB` (`47,283,854 B`) | `7196d504b8e59bf7ea321b0df35a38e9cb9fd0d68cc29c8a9a75bb85a737df30` | [Download `.run`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run) |
| **Linux x64 Archive** | Standard Extractable Archive (`.tar.gz`) | `45.1 MB` (`47,282,957 B`) | `b37e40ac87f2765411c84c9d1450a9c9e8b0b85244e5417d2c691e16c4907da0` | [Download `.tar.gz`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-1.8.5-linux-x64.tar.gz) |
| **Checksums** | Verified Release Digests | `341 B` | — | [SHA256SUMS.txt](https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/SHA256SUMS.txt) |

### Linux Server (One-Step Terminal Wizard)

```bash
curl -fsSLO https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run
chmod +x Architects-To-Do-List-Setup-1.8.5-linux-x64.run
sudo ./Architects-To-Do-List-Setup-1.8.5-linux-x64.run
```

- Pure English interactive CLI wizard (works cleanly over any SSH/TTY console), configuring separated install (`/opt/archoffice`) and office data (`/var/lib/archoffice`) paths, port (`1024–65535`), `loopback`/`lan` binding, and optional Reverse Proxy origins.
- Issues the one-time **64-character Setup Token** (30-minute TTL) and lets you initialize the office & owner account **directly inside the terminal** (recommended for headless SSH servers; browser setup stays loopback-locked for security, or reachable via `ssh -N -L`).
- Registers an unprivileged `archoffice` user, `systemd` service (`archoffice.service`), and the dedicated **`atd` Server Control Console** (`sudo atd` opens an interactive menu to start/stop service, change port/bind, reset Owner credentials, create snapshot backups, **self-upgrade from GitHub with option `[8]`**, or uninstall/purge the server).

### Windows Desktop

Run **`Architects-To-Do-List-Setup-1.8.5-updated-x64.exe`**, choose your folder, port, and optional LAN access, confirm the one-time 64-character Setup Token (valid 30 minutes), and manage the background tray launcher (`OfficeWorkspace.exe`).

```powershell
# Verify checksum after downloading
Get-FileHash .\Architects-To-Do-List-Setup-1.8.5-updated-x64.exe -Algorithm SHA256
```

---

## Interface Preview

![Office Overview Dashboard](docs/screenshots/02-dashboard.png)

| Sign-In Studio (Animated Canvas) | Project Controls & Financials |
|---|---|
| ![Sign-In Studio](docs/screenshots/01-login.png) | ![Project Overview & Schedule](docs/screenshots/03-project-details.png) |

| Real-Time Colleague Chat (`SSE`) & Voice Notes | Owner Chat Files Inspector & Storage Purge |
|---|---|
| ![Live Colleague Chat](docs/screenshots/04-chat-workspace.png) | ![Admin Stored Chat Files Manager](docs/screenshots/05-chat-files-settings.png) |

---

## Architecture Overview

```mermaid
flowchart LR
    UI["Browser UI (fa RTL / en LTR)\nSolar Hijri & Gregorian · Custom Login Motion"] -->|HTTP / SSE / Range 206| Proxy["Direct Localhost / LAN\nor Nginx / Caddy TLS Proxy"]
    Proxy -->|Host · Origin · CSRF · scrypt Sessions| Core["Node.js 24 HTTP Core (server.cjs)"]
    Core --> DB["Partitioned SQLite WAL (office.db)\n+ setup-status.json + writer.lock"]
    Core --> Files["Scoped Private Binary Store (files/)\nMagic-Byte Verified · CSP Sandbox"]
    Core --> Backups["Encrypted Backups (backups/)\nAES-256-GCM + Integrity Check"]
```

---

## Key Capabilities

| Area | Highlights |
|---|---|
| **Projects & Scheduling** | Built-in **43-item architectural task catalog**, fixed-string financial amounts (zero float drift), Solar Hijri / Gregorian calendar modes, configurable workdays & working hours, task predecessor chains, buffer analysis, and staff allocation warnings. |
| **Role-Based Scoped Access** | **9 roles** (`OWNER`, `PM`, `ARCHITECT`, `DRAFTER`, `ENGINEER`, `SUPERVISOR`, `FINANCE`, `ADMIN`, `MEMBER`) enforcing strict v17 project-scoped isolation across clients, contacts, documents, meetings, and finance (`financeAccess`). |
| **Financial Ledger & Control** | Up to 5 reusable source accounts per client, history preservation on deletion, **debt-only project expenses**, receipt allocation ceilings against contract obligations, financial audit ledger, and owner-controlled **closed accounting periods**. |
| **Project Controls & Drawing Reviews (v1.8)** | Contract change addenda requiring owner approval & client evidence, immutable schedule baselines with SVG timeline shift comparison, confidential internal hourly costing & live work timer (`0.01h`), meeting decision-to-task linking, and revision-pinned drawing issue tracking with local TXT search (optional `tesseract` / `pdftotext` / `pdftoppm`). |
| **Live Chat (`SSE`) & Work Orders** | Real-time messaging & read receipts over `/api/chat/events` (works seamlessly on LAN plain HTTP as well as HTTPS), presence controls, magic-byte file & voice uploads, timed edit (`15m`) / delete (`1m`), retention cleanup, **owner-only stored chat file inspector & bulk purge console**, plus independent staff checklists (`Work Orders`). |
| **Tabbed Settings & Login Studio** | Settings organized cleanly into **6 topic tabs** (`Office & letterhead`, `Time, language & calendar`, `Sign-in appearance`, `Conversations`, `Network & shortcut`, `Office bank accounts`), customizable login animation/copy/media (up to 20 MiB with HTTP `206` streaming), and one-click LAN shortcut bundles. |
| **Security & Recovery** | Async `crypto.scrypt` passwords (10–256 ASCII chars) with dummy timing equalization, anti-DoS login rate limiting, bounded session caps, `HttpOnly; SameSite=Strict` cookies (`; Secure` behind TLS proxy), 8 one-time recovery codes, owner emergency recovery key, AES-256-GCM encrypted backups, owner recycle bin with restore & **permanent erasure**, and Ed25519 signed developer attribution ([`about.signature.json`](about.signature.json)). |

---

<details>
<summary><strong>Linux Server Console (<code>atd</code>) &amp; Nginx Reverse Proxy Configuration</strong></summary>

### Interactive `atd` Console & Direct Commands

Run `sudo atd` anywhere on the Linux server to open the terminal dashboard & menu, or call direct subcommands:

```bash
sudo atd                           # Open interactive server management menu
sudo atd status                    # Service, port, and storage status
sudo atd stop | start | restart    # Control systemd / detached runtime
sudo atd set-port 8080 --bind lan  # Reconfigure listening port & LAN access
sudo atd reset-admin               # Safely reset Owner username & password
sudo atd backup                    # Create SQLite-consistent snapshot + SHA256
sudo atd upgrade                   # Download, SHA-256 verify & apply latest GitHub release
sudo atd logs                      # Tail systemd journal logs
sudo atd uninstall                 # Remove app only (preserve office.db)
sudo atd purge                     # Complete purge of app, user & all data
```

### HTTPS Reverse Proxy Example (Nginx + `/etc/archoffice/env`)

In `/etc/archoffice/env`:
```dotenv
ARCHOFFICE_BIND=loopback
ARCHOFFICE_TRUST_PROXY=1
ARCHOFFICE_PUBLIC_ORIGINS=https://office.example.com
```

In Nginx (`proxy_buffering off` preserves real-time SSE chat delivery):
```nginx
location / {
    proxy_pass http://127.0.0.1:4174;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_buffering off;
    proxy_read_timeout 3600s;
}
```

</details>

<details>
<summary><strong>Running from Source & Environment Variables</strong></summary>

**Prerequisites:** Node.js `>=24.0.0 <25` (zero runtime npm packages needed to run `server.cjs`).

```bash
npm start
```

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4174` | HTTP listening port (`0` for ephemeral port) |
| `ARCHOFFICE_BIND` | `loopback` | `loopback` (`127.0.0.1`) or `lan` (`0.0.0.0`) |
| `ARCHOFFICE_DATA_DIR` | `../../work/archoffice-runtime` | Directory holding `office.db`, `setup-status.json`, `files/`, `backups/` |
| `ARCHOFFICE_PUBLIC_ORIGINS` | *(empty)* | Optional comma-separated allowed public `http://` / `https://` origins |
| `ARCHOFFICE_TRUST_PROXY` | `0` | Enable (`1`) only behind a local loopback TLS reverse proxy |

</details>

<details>
<summary><strong>Verification, Contracts & Documentation Index</strong></summary>

- **Design Contracts:** [OpenAPI 3.1](api/openapi.json) (175 paths, 236 operations) · [Prisma Schema](prisma/schema.prisma) (53 PostgreSQL models + RLS/triggers) · [Requirements Traceability](docs/07-traceability.json) (`FR-01` – `FR-30`)
- **Verify Signed Attribution:** `npm run about:verify && npm run check:about-integrity`
- **Run Core Verification Suite (`npm install && npm run check`):** Runs `check:prisma`, `check:api`, `check:database` (PGlite PostgreSQL 19.0), `check:ui`, `check:setup-token`, `check:login-rate`, `check:security-auth`, `check:linux-proxy`, `check:chat`, `check:chat-retention`, `check:chat-actions`, `check:chat-signatures`, `check:trash-permanent`, and `check:work-orders`.
- **Full Persian Docs:** Browse all 27 technical specifications and manuals in [`docs/`](docs), including [`docs/22-windows-install.fa.md`](docs/22-windows-install.fa.md) and [`docs/27-linux-server-install.fa.md`](docs/27-linux-server-install.fa.md).

</details>
