# Ruxel Studio

[![Version](https://img.shields.io/badge/version-v0.8.0-blue.svg)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![Docs](https://img.shields.io/badge/docs-ruxel--studio-0ea5e9.svg?style=flat)](https://c0mbit.github.io/ruxel-studio/)
[![Release](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml/badge.svg)](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml)
[![License: MIT / Apache-2.0](https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-blue.svg)](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md)
[![Portfolio](https://img.shields.io/badge/Author-c0mbit.github.io-181717?logo=githubpages)](https://c0mbit.github.io/)

**Ruxel Studio** is a visual drag-and-drop UI builder and Scene Builder for **Rust desktop applications**, built directly inside Visual Studio Code. Powered by a bundled local AST daemon (`rux-daemon`), it delivers lossless two-way synchronization between `.rux` layout files and idiomatic source code with zero runtime crates and zero vendor lock-in.

> **Official Documentation:** [c0mbit.github.io/ruxel-studio](https://c0mbit.github.io/ruxel-studio/)  
> [Quickstart](https://c0mbit.github.io/ruxel-studio/docs/getting-started/quickstart/) · [Frameworks](https://c0mbit.github.io/ruxel-studio/docs/frameworks/iced/) · [Widget Reference](https://c0mbit.github.io/ruxel-studio/docs/reference/widgets/) · [Keyboard Shortcuts](https://c0mbit.github.io/ruxel-studio/docs/reference/keyboard-shortcuts/) · [AI-Agent Workflow](https://c0mbit.github.io/ruxel-studio/docs/workflows/ai-agent-workflow/) · [Troubleshooting](https://c0mbit.github.io/ruxel-studio/docs/troubleshooting/) · [Changelog](https://github.com/c0mbit/ruxel-studio/blob/main/CHANGELOG.md)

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

- **Review-Diff Sync:** Set `ruxel.syncMode` to `review-diff` to preview each code patch in a native VS Code diff and Apply or Discard it. Edits you make to the files while a preview is open are protected.
- **Condition Switcher:** Preview and edit `if` / `else` / `match` branches on the canvas.
- **Lossless Dioxus & Slint Patching:** Localized byte-exact patches leave the rest of your source untouched.
- **Synchronous Undo/Redo:** One `Ctrl+Z` / `Ctrl+Shift+Z` restores canvas and generated code together.
- **AI-Agent Workflow:** **Agent Export** produces a wireframe and design-token JSON (optional SVG snapshot); **Feedback Pins** on the canvas turn into a prompt with **Copy Agent Prompt**.
- **Storyboard & Preview Flow:** Add screens, wire button triggers to route transitions, generate `router.rs`, and click **▶ Preview Flow**.
- **Figma Design Tokens JSON:** Import W3C DTCG or Tokens Studio files (with `{alias}` references) into `theme.rs`.
- **Prefabs & Quick Insert:** Save a selection as a reusable PascalCase component; press `/` or `Ctrl+K` (`Cmd+K` on macOS) to fuzzy-insert widgets and prefabs.
- **More Widgets & Precision:** `ScrollPane`, `TableView`, `Grid`, `TabPane`, `Tooltip`, plus Smart Guides & Redlines.

---

## Core Capabilities

- **Scene Builder & 40 Widgets:** Drag-and-drop containers, forms, `DataGrid`, `Chart`, `TreeView`, and 3D viewports with snapping guides, zoom/pan, and device presets.
- **Global Design System:** Manage Light/Dark color palettes, spacing, radii, typography, and shadows; bind semantic `theme:*` tokens and export `theme.rs`.
- **Visual Interactions & Animations:** Wire widget events to Rust handlers via Bezier node graphs and author keyframe tracks (`Linear`, `EaseIn`, `EaseOut`, `EaseInOut`, `Spring`, `Bounce`).
- **DX Trio:** Jump-to-Code, `rust-analyzer` LSP binding autocomplete, and background Cargo Hot-Reload.
- **AI Prompt-to-Canvas & Figma Import:** Generate layouts with local Ollama/`llama.cpp` or cloud LLMs (OpenAI, Anthropic, Gemini via `SecretStorage`), or import Figma frames offline/REST.
- **Cross-Platform Bundled Binaries:** Prebuilt `rux-daemon` and `rux-sync-server` for `win32-x64`, `linux-x64`, `darwin-arm64`, and `darwin-x64`.

---

## Settings

| Setting | Default | Purpose |
| :--- | :--- | :--- |
| `ruxel.syncMode` | `auto-apply` | `auto-apply` writes patches directly; `review-diff` opens a diff preview first |
| `ruxel.defaultFramework` | `iced` | `iced`, `egui`, `slint`, `dioxus`, `fyne`, or `flet` |
| `ruxel.telemetry.enabled` | `false` | Opt-in anonymous crash reports |
| `ruxel.wasmAutocompile` | `true` | Background Wasm preview compile |
| `ruxel.collaboration.enabled` / `ruxel.collaboration.serverUrl` | `false` / `ws://127.0.0.1:4040` | CRDT multiplayer |
| `ruxel.ai.provider` / `ruxel.ai.endpoint` / `ruxel.ai.model` | `local` / Ollama URL / `llama3.2` | Prompt-to-Canvas |
| `ruxel.figma.defaultToken` | empty | Optional Figma token |
| `ruxel.daemonPath` / `ruxel.syncServerPath` | `null` | Custom binary paths (trusted workspaces) |

## Commands

- `Ruxel: Restart AST Daemon`
- `Ruxel: Validate Active Document`
- `Ruxel: Format Active Document`
- `Ruxel: Generate & Export Rust Code (ui_generated.rs & controller.rs)`
- `Ruxel: Export Agent-Readable Wireframe & Design Tokens`
- `Ruxel: Toggle Anonymous Crash Telemetry`
- `Ruxel Studio: Set AI Provider API Key`
- `Ruxel Studio: Open Documentation`

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+S` / `Cmd+S` | Save |
| `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) | Undo / Redo canvas and code |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+D` | Copy / Paste / Duplicate widget |
| `/` or `Ctrl+K` (`Cmd+K`) | Quick Insert |
| `Space` + drag | Pan canvas |

---

## Quick Start

1. Open or create any `.rux` layout file — Ruxel Studio activates automatically.
2. Choose **Iced**, **egui**, **Slint**, or **Dioxus** on the **New Ruxel Layout** card.
3. Design visually, bind semantic tokens, and click **EXPORT** (or run **`Ruxel: Generate & Export Rust Code`**).

See the [Quickstart](https://c0mbit.github.io/ruxel-studio/docs/getting-started/quickstart/), [Widget Reference](https://c0mbit.github.io/ruxel-studio/docs/reference/widgets/), and [Troubleshooting](https://c0mbit.github.io/ruxel-studio/docs/troubleshooting/) guides for full details.

---

## Security & Workspace Trust

- **Workspace Trust:** Restricted Mode allows visual editing with bundled binaries only; custom binary overrides, local `rux-sync-server`, Cargo Hot-Reload, and WASM compilation require a trusted workspace.
- **SecretStorage & CSP:** API keys live strictly in VS Code `SecretStorage` inside the Extension Host. Webview CSP locks `connect-src` and `frame-src` to explicit local origins with path-traversal containment on every export.

---

## Author & Links

Created and maintained by **Oleksandr Holovanov** (`c0mbit`).

- **Docs:** [c0mbit.github.io/ruxel-studio](https://c0mbit.github.io/ruxel-studio/)
- **Portfolio:** [c0mbit.github.io](https://c0mbit.github.io/)
- **GitHub:** [github.com/c0mbit/ruxel-studio](https://github.com/c0mbit/ruxel-studio)
- **Issues:** [GitHub Issues](https://github.com/c0mbit/ruxel-studio/issues)

## License

Dual-licensed under **MIT** and **Apache-2.0**. See [LICENSE.md](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md) for details.
