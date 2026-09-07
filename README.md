# Syncraft

Syncraft is a Windows desktop sync and backup client built on top of Rclone and Tauri 2.

Current features include task-based sync/backup workflows, Dry Run safety checks, background scheduling, tray support, notifications, restore points, retention policies, and Bisync baseline/lockout handling.

## Development

Requirements:

- Node.js
- Rust toolchain
- Visual Studio C++ Build Tools on Windows
- Rclone

Rclone is intentionally not committed to this repository. Place the official Windows `rclone.exe` at:

```text
src-tauri/resources/rclone.exe
```

Then install dependencies and start the desktop app:

```bash
npm install
npm run desktop:dev
```

Build a production package with:

```bash
npm run desktop:build
```

