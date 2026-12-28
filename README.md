# Ruxel Studio

[![Version](https://img.shields.io/badge/version-v0.8.0-blue.svg)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![VS Marketplace](https://vsmarketplacebadges.dev/version-short/c0mbit.ruxel-studio.svg?style=flat&color=orange)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![Docs](https://img.shields.io/badge/docs-ruxel--studio-0ea5e9.svg?style=flat)](https://c0mbit.github.io/ruxel-studio/)
[![Release](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml/badge.svg)](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml)
[![License: MIT / Apache-2.0](https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-blue.svg)](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md)
[![Portfolio](https://img.shields.io/badge/Author-c0mbit.github.io-181717?logo=githubpages)](https://c0mbit.github.io/)

**Ruxel Studio** is a visual drag-and-drop UI builder and Scene Builder for **Rust desktop applications**, built directly inside Visual Studio Code. Powered by a bundled local AST daemon (`rux-daemon`), it delivers lossless two-way synchronization between `.rux` layout files and standard Rust and Slint source code with **zero runtime crates**, **zero vendor lock-in**, and **no background binary downloads**.

> **Official Documentation:** [c0mbit.github.io/ruxel-studio](https://c0mbit.github.io/ruxel-studio/)  
> [Quickstart](https://c0mbit.github.io/ruxel-studio/docs/getting-started/quickstart/) · [Frameworks](https://c0mbit.github.io/ruxel-studio/docs/frameworks/iced/) · [Widget Catalog](https://c0mbit.github.io/ruxel-studio/docs/reference/widgets/) · [Keyboard Shortcuts](https://c0mbit.github.io/ruxel-studio/docs/reference/keyboard-shortcuts/) · [AI-Agent Workflow](https://c0mbit.github.io/ruxel-studio/docs/workflows/ai-agent-workflow/) · [Troubleshooting](https://c0mbit.github.io/ruxel-studio/docs/troubleshooting/) · [Changelog](CHANGELOG.md)

---

## Supported Frameworks

| Framework | Language | Target Version | Codegen & Tokens | Events & Animations | Instant WASM Preview |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Iced** | Rust | `0.14.0` | ✅ (`theme.rs`) | ✅ (`animations.rs`) | — |
| **egui / eframe** | Rust | `0.38.1` (`egui_plot` `0.39.0`) | ✅ (`theme.rs`) | ✅ (`animations.rs`) | ✅ |
| **Slint** | Rust | `1.19.1` | ✅ (`ThemeTokens`) | ✅ (`animate` blocks) | — |
| **Dioxus** | Rust | `0.7.12` | ✅ (CSS vars + `theme.rs`) | ✅ (`animations.css`) | ✅ |
| **Fyne** | Go | `v2.8.5` | ✅ (`theme.go`) | ✅ | — |
| **Flet** | Python | `0.24.1` *(pinned)* | ✅ (`theme.py`) | ✅ | — |

---

## What's New in v0.8.0

- **Review-Diff Sync:** Set `ruxel.syncMode` to `review-diff` to preview every code patch in a native `vscode.diff` view and Apply or Discard it (default `auto-apply`).
- **Condition Switcher:** Preview and edit `if` / `else` / `match` branches on the canvas.
- **Lossless Dioxus & Slint Patching:** Byte-exact localized patches with `insta` round-trip snapshot tests; Iced and egui keep their existing sync.
- **AI-Agent Workflow:** Export an agent-readable wireframe and design system (JSON + optional SVG), and drop canvas **Feedback Pins** with 1-click **Copy Agent Prompt**.
- **Storyboard & Preview Flow:** Wire screens and route transitions, generate `router.rs`, and run **▶ Preview Flow** from the toolbar.
- **Figma Design Tokens JSON:** Import W3C DTCG or Tokens Studio files into `theme.rs`.
- **Editing Upgrades:** Synchronous Undo/Redo across canvas and code, Prefabs, `ScrollPane` / `TableView` / `Grid` / `TabPane` / `Tooltip`, Smart Guides & Redlines, and Quick Insert (`/` or `Ctrl+K`).

See [CHANGELOG.md](CHANGELOG.md) for the full list and the [documentation site](https://c0mbit.github.io/ruxel-studio/) for guides.

---

## Core Capabilities

- **Scene Builder & 40 Widgets:** Drag-and-drop containers, forms, `DataGrid`, `Chart`, `TreeView`, and 3D viewports with snapping guides, zoom/pan, and device presets.
- **Global Design System:** Manage Light/Dark color palettes, spacing, radii, typography, and shadows; bind semantic `theme:*` tokens and export `theme.rs`.
- **Visual Interactions & Animations:** Wire widget events to Rust handlers via Bezier node graphs and author keyframe tracks (`Linear`, `EaseIn`, `EaseOut`, `EaseInOut`, `Spring`, `Bounce`).
- **DX Trio:** Jump-to-Code, `rust-analyzer` LSP binding autocomplete, and background Cargo Hot-Reload.
- **Trustworthy Code Sync:** Choose `auto-apply` or `review-diff`, with a pure `UiModel` IR and synchronous Canvas ↔ Code Undo/Redo.
- **AI Prompt-to-Canvas & Figma Import:** Generate layouts with local Ollama/`llama.cpp` or cloud LLMs (OpenAI, Anthropic, Gemini via `SecretStorage`), or import Figma frames offline/REST.
- **Cross-Platform Bundled Binaries:** `rux-daemon` and `rux-sync-server` are compiled transparently from open-source Rust code in public GitHub Actions CI and bundled directly inside each platform `.vsix` (`win32-x64`, `linux-x64`, `darwin-arm64`, `darwin-x64`) — nothing is downloaded in the background at runtime.

---

## Quick Start

1. Install **Ruxel Studio** (`c0mbit.ruxel-studio`) from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio).
2. Create or open any `.rux` file — choose **Iced**, **egui**, **Slint**, or **Dioxus** on the onboarding card.
3. Design visually, bind semantic tokens, and click **EXPORT** (or run **`Ruxel: Generate & Export Rust Code (ui_generated.rs & controller.rs)`**).
4. Optional: set `ruxel.syncMode` to `review-diff` to approve code patches before they are written.

For step-by-step Cargo wiring and settings reference, see the [Quickstart](https://c0mbit.github.io/ruxel-studio/docs/getting-started/quickstart/) and [Cargo Integration](https://c0mbit.github.io/ruxel-studio/docs/getting-started/cargo-integration/) guides.

---

## Security & Workspace Trust

- **Zero Vendor Lock-in:** Ruxel Studio generates standard Rust and Slint source files (`ui_generated.rs`, `ui_generated.slint`, `controller.rs`, `theme.rs`, `animations.rs`) with zero runtime crate dependency. If you uninstall the extension or delete `.rux` files, your Cargo project still compiles cleanly with `cargo build`.
- **No Background Binary Downloads:** `rux-daemon` and `rux-sync-server` are compiled transparently from open-source Rust code in public GitHub Actions CI and bundled directly inside the platform `.vsix` package. Nothing is downloaded in the background at runtime.
- **Workspace Trust:** Restricted Mode allows visual editing with bundled binaries only; custom binary overrides, local `rux-sync-server`, Cargo Hot-Reload, and WASM compilation require a trusted workspace.
- **SecretStorage & CSP:** API keys live strictly in VS Code `SecretStorage` inside the Extension Host. Webview CSP locks `connect-src` and `frame-src` to explicit local origins with path-traversal containment on every export.

---

## Development & Building from Source

### Monorepo Structure

- `packages/extension` — VS Code extension host, IPC bridge, LSP integration, AI service, and daemon/sync-server lifecycle.
- `packages/webview` — React + Zustand visual canvas, Design System, Interactions editor, and Animation Timeline.
- `packages/shared-types` — Shared TypeScript AST schemas, `DOCS_URLS` registry, and typed IPC contracts.
- `crates/*` — Rust workspace (`rux-ast`, `rux-codegen`, `rux-daemon`, `rux-sync-server`, `rux-figma`, `rux-autopatch`).
- `website` — Standalone Astro + Starlight documentation portal and landing page.

### Prerequisites

- **Node.js** 20+ and **npm**
- **Rust** toolchain (`rustup` and `cargo`)

### Build, Test & Package

```bash
npm install
npm run build
cargo build --release --workspace
```

```bash
npm test
cargo test --workspace
```

```bash
node scripts/stage-release.mjs
cd packages/extension
npx vsce package --no-dependencies
```

---

## Author & Links

Created and maintained by **Oleksandr Holovanov** (`c0mbit`).

- **Docs:** [c0mbit.github.io/ruxel-studio](https://c0mbit.github.io/ruxel-studio/)
- **Portfolio:** [c0mbit.github.io](https://c0mbit.github.io/)
- **GitHub:** [github.com/c0mbit/ruxel-studio](https://github.com/c0mbit/ruxel-studio)
- **Issues:** [GitHub Issues](https://github.com/c0mbit/ruxel-studio/issues)

## License

Dual-licensed under **MIT** and **Apache-2.0**. See [LICENSE.md](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md) for details.
