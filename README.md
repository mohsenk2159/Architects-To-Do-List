# Architect’s To-Do List (`ArchOffice`) — v1.8.5

[English](README.md) | [فارسی](README.fa.md)

Local, offline-first architecture studio management platform written in Node.js 24 and vanilla browser modules, with bilingual Persian (RTL / Solar Hijri) and English (LTR / Gregorian) interfaces, exact integer/decimal financial tracking, project controls, real-time internal messaging, and Windows desktop packaging.

> [!NOTE]
> This implementation runs one local office per installation/data directory (`office.db` via `node:sqlite` WAL). It serves plain HTTP on `127.0.0.1` by default (with an optional LAN bind mode) and does **not** include built-in HTTPS/TLS termination. For multi-user LAN usage, operate only on a trusted private subnet or place it behind a TLS reverse proxy.

---

## Windows Installer Download

Download the latest built Windows x64 installer directly from **GitHub Releases**:

- **Release:** [`v1.8.5-updated`](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated)
- **Installer:** `Architects-To-Do-List-Setup-1.8.5-updated-x64.exe` (`37,638,656` bytes / ~35.9 MB)
- **Bundled Runtime:** Node.js `v24.20.0` (Windows x64) — no separate Node or npm installation required on target PCs
- **SHA-256:**
  ```text
  d49a0fd2063e2fb9c926b7bf65b4cda9602d42f072cf572e85ed817bad8889d8
  ```

Verify checksum in PowerShell after downloading:

```powershell
Get-FileHash .\Architects-To-Do-List-Setup-1.8.5-updated-x64.exe -Algorithm SHA256
```

During installation, you choose the installation directory, server port, and optional local-network (LAN) binding. On first launch, copy the 64-character one-time Setup Token displayed by the installer (valid for 30 minutes) to initialize your office and owner account.

---

## Linux Server Terminal Installation (`linux-x64`)

A self-contained Linux x64 offline installer with bundled Node.js `v24.20.0` (`node:sqlite` WAL enabled) is available on the same [**GitHub Release**](https://github.com/mohsenk2159/Architects-To-Do-List/releases/tag/v1.8.5-updated) — no system Node.js or npm required on the target server:

- **Self-Extracting Terminal Installer:** `Architects-To-Do-List-Setup-1.8.5-linux-x64.run` (`47,253,776` bytes / SHA-256: `f6983561cc6017557becddd557ca6bf8a0853d2509e08fe37a5b046c89bd3768`)
- **Extractable Archive:** `Architects-To-Do-List-1.8.5-linux-x64.tar.gz` (`47,252,879` bytes / SHA-256: `504909e718355c26f59922ef319b45b723aa4dba73514d86ee30ff82472f464a`)

```bash
curl -fsSLO https://github.com/mohsenk2159/Architects-To-Do-List/releases/download/v1.8.5-updated/Architects-To-Do-List-Setup-1.8.5-linux-x64.run
chmod +x Architects-To-Do-List-Setup-1.8.5-linux-x64.run
sudo ./Architects-To-Do-List-Setup-1.8.5-linux-x64.run
```

The interactive terminal wizard provides exact feature parity with Windows Setup: custom installation and separated office data paths (`/opt/archoffice` and `/var/lib/archoffice`), port (`1024–65535`), `loopback` vs `lan` binding, optional `ARCHOFFICE_PUBLIC_ORIGINS` / `ARCHOFFICE_TRUST_PROXY` for Nginx/Caddy HTTPS reverse proxies, one-time 30-minute Setup Token issuance (plus optional headless terminal owner creation), `systemd` (`archoffice.service`) with a dedicated unprivileged user, `archoffice` CLI (`start|stop|restart|status|logs|url|uninstall`), and data-preserving upgrades/uninstallation. See [`docs/27-linux-server-install.fa.md`](docs/27-linux-server-install.fa.md).

---

## Key Capabilities

### Workspace, Scheduling & Team Roles
- **Projects & Architecture Catalog:** Create contracts with fixed-string currency amounts (no floating-point precision loss), client source bank account selection, and a built-in 43-item architectural task catalog.
- **Workday Calendar & Dependencies:** Configure Solar Hijri or Gregorian calendars, custom working days, and workday hours; calculates elapsed workdays, delivery margin/buffer, predecessor dependencies, and staff allocation warnings.
- **9 Distinct Roles & Strict v17 Scoped Access:** `OWNER`, `PM`, `ARCHITECT`, `DRAFTER`, `ENGINEER`, `SUPERVISOR`, `FINANCE`, `ADMIN`, `MEMBER`. Employees only receive assigned projects, permitted tasks/meetings, and private files; financial visibility requires explicit `financeAccess` alongside project assignment.
- **Personal Profiles & Daily View (`My work today`):** Staff edit personal contact metadata and profile avatars (up to 5 MiB) without elevating roles or mutating usernames; overdue tasks, participant meetings, and manager review queues appear in a unified daily view.

### CRM & Financial Ledger
- **Clients, Contacts & Reusable Bank Accounts:** Store up to 5 source bank accounts per client and reuse them across projects; completed client/project deletions preserve linked financial and operational records in history.
- **Debt-Only Expenses & Receipt Allocation Limits:** Project expenses increase client debt cleanly without fake payment metadata. Customer payments are recorded in Receipts (`CASH`, `CARD`, `TRANSFER`, `CHEQUE`) with strict ceiling checks against contract budget + expenses − active payment stage commitments.
- **Audit Ledger & Closed Accounting Periods:** Signed project financial ledger, owner-controlled accounting period open/close locking (with recorded reasons), and full financial mutation audit history.

### Project Controls & Drawing Reviews (v1.8)
- **Contract Change Addenda:** Draft, submit with project evidence, and require explicit owner approval to apply fee and calendar extensions atomically.
- **Immutable Baselines & Schedule Comparison:** Snapshot project schedules with task dependencies and compare current progress against approved baselines (`timeline` SVG chart + task shift table).
- **Internal Costing & Live Timer:** Owner-only date-keyed employee hourly rates, internal office costs (never added to customer debt), profitability margins, live work timer, and 0.01-hour precision time logging.
- **Meeting Decision Linking & Drawing Review:** Turn individual minutes decisions into linked tasks; log revision-pinned drawing issues with local TXT text extraction and normalized Persian/Arabic full-text search (optional external local tools handle scanned PDFs/images).

### Real-Time Chat, Work Orders & Tabbed Settings
- **Private Internal Chat (`SSE`):** Real-time updates via Server-Sent Events (`GET /api/chat/events`), online/busy/DND presence, header-based attachment uploads validated with magic bytes, voice recording, timed edit (`15m`) and delete (`1m`), and configurable local retention cleanup.
- **Company Work Orders:** Independent itemized checklists assigned across staff with unread tracking, mandatory unfinished reasons, and report revision history.
- **Tabbed Settings Interface:** Six focused tabs (`Office & letterhead`, `Time, language & calendar`, `Sign-in appearance`, `Conversations`, `Network & shortcut`, `Office bank accounts`) plus draggable/customizable login-motion artwork (image or WebM/MP4 up to 20 MiB with bounded HTTP `Range` `206` streaming).

### Security, Persistence & Recovery
- **Partitioned SQLite Storage:** `office.db` (`node:sqlite` WAL) with partitioned tables per domain and automatic one-time migration from legacy `state.json`, plus isolated `setup-status.json`.
- **Hardened Auth & Transport:** Async `crypto.scrypt` password hashing (10–256 ASCII characters) with uniform dummy verification against username enumeration, rate limiting (`login-rate.cjs`), global/per-user session caps, strict `HttpOnly; SameSite=Strict` cookies, CSRF tokens, Host/Origin/Fetch-Metadata validation, and `CSP` + `sandbox` document previews.
- **Offline Recovery, Backups & Recycle Bin:** Eight one-time personal recovery codes, owner emergency recovery key, 15-minute temporary reset tokens, AES-256-GCM automatic and portable passphrase-encrypted backups, and owner recycle bin supporting restore and permanent erasure (blocked cleanly if within a closed accounting period).
- **Ed25519 About Integrity:** Protected developer attribution assets verified via [about.signature.json](about.signature.json) and `npm run about:verify`.

---

## Running from Source

**Prerequisites:** Node.js `>=24.0.0 <25` (zero third-party runtime dependencies required to start the server; `npm install` is only needed for `check:prisma`, `check:api`, `check:database` dev tools).

```powershell
# Start local runtime server on http://127.0.0.1:4174
npm start
```

### Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4174` | HTTP listening port (`0` for ephemeral port) |
| `ARCHOFFICE_BIND` | `loopback` | `loopback` (`127.0.0.1`) or `lan` (`0.0.0.0`) |
| `ARCHOFFICE_DATA_DIR` | `../../work/archoffice-runtime` | Directory storing `office.db`, `setup-status.json`, `files/`, `backups/` |
| `ARCHOFFICE_PUBLIC_ORIGINS` | *(empty)* | Optional comma-separated public `http://`/`https://` origins (for Nginx/Caddy reverse proxies) |
| `ARCHOFFICE_TRUST_PROXY` | `0` | Set to `1` only behind a local loopback TLS proxy to honor `X-Forwarded-Proto` (`Secure` cookies) & `X-Forwarded-For` |

*(Note: A fresh empty `ARCHOFFICE_DATA_DIR` requires a valid setup token written in `setup-status.json` matching the Windows installer / setup fixture flow.)*

---

## Verification & Design Contracts

- **Target Design Specs:** [OpenAPI 3.1](api/openapi.json) (175 paths, 236 operations), [Prisma Schema](prisma/schema.prisma) (53 PostgreSQL models + RLS/triggers SQL), and [FR Traceability](docs/07-traceability.json) (FR-01 – FR-30).
- **Core Test Suite (`npm run check`):** Runs `check:prisma`, `check:api`, `check:database` (PGlite PostgreSQL 19.0), `check:ui`, `check:setup-token`, `check:login-rate`, `check:security-auth`, `check:chat`, `check:chat-retention`, `check:chat-actions`, `check:chat-signatures`, `check:trash-permanent`, and `check:work-orders`.
- **About Verification:** `npm run about:verify` and `npm run check:about-integrity`.
- **Extended API & Playwright Browser Suites:** Detailed scripts in `checks/` (browser suites require Microsoft Edge / Chromium and `PLAYWRIGHT_MODULE`).

For detailed Persian module documentation, see [README.fa.md](README.fa.md) and [`docs/`](docs).
