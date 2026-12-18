# Ruxel Studio

[![Version](https://img.shields.io/badge/version-v0.6.0-blue.svg)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/c0mbit.ruxel-studio?label=VS%20Marketplace&color=orange)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/c0mbit.ruxel-studio?label=installs&color=brightgreen)](https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio)
[![CI/CD](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml/badge.svg)](https://github.com/c0mbit/ruxel-studio/actions/workflows/release.yml)
[![License: MIT / Apache-2.0](https://img.shields.io/badge/license-MIT%20%2F%20Apache--2.0-blue.svg)](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md)
[![Portfolio](https://img.shields.io/badge/Author-c0mbit.github.io-181717?logo=githubpages)](https://c0mbit.github.io/)

**Ruxel Studio** is a native visual drag-and-drop UI builder and Scene Builder for **Rust desktop applications**, built directly inside Visual Studio Code.

Design layouts visually with Figma-like speed while keeping full ownership of clean, idiomatic Rust code. Powered by a local Rust AST daemon (`rux-daemon`), Ruxel Studio delivers lossless two-way synchronization between `.rux` layout files and your Rust UI frameworks — with zero vendor lock-in.

---

## Supported Rust Frameworks

| Framework | Layout & UI Codegen | Design Tokens (`theme.rs`) | Visual Event Wiring | Animation Codegen | Instant WASM Preview |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Iced** | ✅ | ✅ | ✅ | ✅ (`animations.rs`) | — |
| **egui** | ✅ | ✅ | ✅ | ✅ (`animations.rs`) | ✅ |
| **Slint** | ✅ | ✅ (`ThemeTokens`) | ✅ | ✅ (`animate` blocks) | — |
| **Dioxus** | ✅ | ✅ (CSS variables + Rust) | ✅ | ✅ (`animations.css`) | ✅ |

---

## What's New in v0.6.0

### Developer Experience (DX) Trio
* **Jump-to-Code:** Click **Jump to Code** from the Hierarchy tree or Inspector header to open the `.rux` definition or matching generated `.rs` widget side-by-side and highlight the exact line.
* **LSP (`rust-analyzer`) Binding Autocomplete:** Live completion dropdowns in Inspector binding fields powered by VS Code symbol providers and `rust-analyzer`, with automatic fallback parsing when LSP is offline.
* **Background Hot-Reload:** Toggle live background `cargo check` / `cargo run` watching directly from the top toolbar with real-time compilation status (`idle` / `compiling` / `running` / `error`) and automatic process cleanup.

### Global Design System & `theme.rs` Export
* Manage light/dark color palettes, spacing scales, border radii, shadows, and typography from a dedicated 4-tab **Design System** panel.
* Bind widget properties to semantic theme tokens (`theme:primary`, spacing, radius, typography) so edits cascade reactively across the entire canvas.
* Export an idiomatic, framework-aware `theme.rs` module directly to your workspace with one click.

### Visual Event Binding (Node Editor)
* Switch the center workspace between **Canvas** and **Interactions** to wire widget triggers (`on_press`, `on_click`, `on_change`, `on_submit`, `on_hover`, `on_focus`) to Rust handler functions using interactive SVG Bézier curves.
* Discover existing Rust handlers from your workspace via LSP or create new handlers on the fly — compiled directly into framework-native event bindings and controller stubs.

### Animation Timeline & Keyframes
* Author multi-track keyframe animations directly in a collapsible bottom **Timeline** editor with draggable playhead scrubbing, `delay_ms`, and loop modes (`once`, `loop`, `ping_pong`).
* Configure easing curves (`linear`, `ease_in`, `ease_out`, `ease_in_out`, `spring`) across opacity, transforms, dimensions, and colors with non-destructive live canvas preview.
* Generate framework-native interpolation code (`animations.rs`, Slint `animate` blocks, or Dioxus `@keyframes`).

### AI Prompt-to-Canvas
* Generate complete layouts or insert components into the current selection using natural language prompts directly inside the canvas.
* Works with **local LLMs** (Ollama, `llama.cpp`, or any OpenAI-compatible localhost endpoint) as well as **OpenAI**, **Anthropic**, and **Google Gemini**.
* Every AI response is strictly validated against the Ruxel AST schema and integrates natively with the Undo/Redo stack.

### Instant WASM Share Preview & Web Export
* Compile **egui** and **Dioxus** interfaces to WebAssembly in the background and preview them live inside an embedded CSP-safe iframe, in your external browser, or in VS Code Simple Browser.
* Export a standalone static WASM web bundle directly into your workspace for instant design reviews and sharing.

---

## Core Architecture & Features

* **Scene Builder Canvas:** Drag-and-drop widget hierarchy, container-relative snapping guides, zoom/pan viewport, and responsive device presets (Desktop, Tablet, Mobile, custom dimensions).
* **Lossless Bidirectional AST Sync:** Custom metadata and unrecognized AST keys are preserved across visual edits; serialized edits are protected by an async edit queue to prevent race conditions.
* **CRDT Real-Time Multiplayer:** Collaborate simultaneously via Yjs/Yrs (`rux-sync-server`) with in-place node identity preservation and synchronized Undo/Redo.
* **Typed Property Inspector:** Context-aware enum selectors, color pickers, theme token pickers, and binding autocomplete.
* **Cross-Platform Native Binaries:** Automatically staged binaries for **Windows (`win32-x64`)**, **Linux (`linux-x64`)**, and **macOS (`darwin-arm64` / `darwin-x64`)**.

---

## Quick Start

1. **Install** **Ruxel Studio** from the VS Code Marketplace. Platform binaries for `rux-daemon` and `rux-sync-server` are bundled automatically.
2. **Open or create** any `.rux` layout file — VS Code will open the Ruxel Studio visual editor automatically.
3. **Design & Sync:** Drag widgets onto the canvas, configure tokens in **Design System**, wire events in **Interactions**, or animate properties in **Timeline**.
4. **Export Rust Code:** Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run **Ruxel: Generate & Export Rust Code**, or use the toolbar export actions for `theme.rs` and WASM bundles.
5. **Configure AI (Optional):** Set `ruxel.ai.provider`, `ruxel.ai.endpoint`, and `ruxel.ai.model` in VS Code Settings, then run **Ruxel Studio: Set AI Provider API Key** from the Command Palette if using a cloud provider.

---

## Configuration & Commands

### Key Settings

| Setting | Description |
| :--- | :--- |
| `ruxel.ai.provider` | AI backend for Prompt-to-Canvas (`local`, `openai`, `anthropic`, `gemini`). |
| `ruxel.ai.endpoint` | API endpoint URL (defaults to local OpenAI-compatible server for `local` mode). |
| `ruxel.ai.model` | Model identifier used for UI generation. |
| `ruxel.daemonPath` | Optional custom path to `rux-daemon` (trusted workspaces only). |
| `ruxel.syncServerPath` | Optional custom path to `rux-sync-server` (trusted workspaces only). |

### Command Palette Actions

* **Ruxel: Validate Active Document** — Run structural AST validation on the active `.rux` editor.
* **Ruxel: Format Active Document** — Format the active `.rux` layout cleanly.
* **Ruxel: Generate & Export Rust Code** — Emit framework-specific Rust source files into your workspace.
* **Ruxel Studio: Set AI Provider API Key** — Securely save an API key in VS Code `SecretStorage`.

---

## Security & Workspace Trust

Ruxel Studio is built with strict VS Code security boundaries:
* **VS Code Workspace Trust:** In untrusted workspaces, only bundled extension binaries are allowed; workspace binaries, `cargo` hot-reload, and WASM compilation are automatically disabled.
* **Encrypted Secret Storage:** AI provider API keys are stored exclusively in VS Code's `SecretStorage` and never exposed to the Webview; all LLM requests execute inside the Extension Host.
* **Strict Webview CSP:** Network and iframe directives are locked down to explicit local origins with zero external wildcards.
* **Path Traversal Protection:** Every file export (`theme.rs`, generated Rust code, WASM bundles) is strictly validated against workspace root boundaries.

---

## Development & Building from Source

### Monorepo Structure

* `packages/extension` — VS Code extension host, IPC bridge, LSP integration, AI service, and daemon lifecycle.
* `packages/webview` — React + Zustand visual canvas, Design System, Interactions Node Editor, and Animation Timeline.
* `packages/shared-types` — Shared TypeScript AST schemas and typed IPC contracts.
* `crates/*` — Rust workspace (`rux-ast`, `rux-codegen`, `rux-daemon`, `rux-sync-server`, `rux-figma`, `rux-autopatch`).

### Prerequisites

* **Node.js** 20+ and **npm**
* **Rust** toolchain (`rustup` and `cargo`)

### Build & Test

```bash
npm install
npm run build
cargo build --release --workspace
```

Run all TypeScript and Rust test suites:

```bash
npm test
cargo test --workspace
```

Stage compiled binaries and package a local `.vsix`:

```bash
node scripts/stage-release.mjs
cd packages/extension
npx vsce package --no-dependencies
```

---

## Author & Links

Created and maintained by **Oleksandr Holovanov** (`c0mbit`).

* **Portfolio:** [c0mbit.github.io](https://c0mbit.github.io/)
* **GitHub:** [github.com/c0mbit](https://github.com/c0mbit)
* **LinkedIn:** [linkedin.com/in/oleksandr-holovanov](https://www.linkedin.com/in/oleksandr-holovanov)
* **Issues & Feature Requests:** [GitHub Issues](https://github.com/c0mbit/ruxel-studio/issues)

---

## License

Dual-licensed under **MIT** and **Apache-2.0**. See [LICENSE.md](https://github.com/c0mbit/ruxel-studio/blob/main/LICENSE.md) for details.
