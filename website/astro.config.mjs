import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

const slintGrammar = JSON.parse(
  readFileSync(new URL("./src/grammars/slint.tmLanguage.json", import.meta.url), "utf8"),
);

export default defineConfig({
  site: "https://c0mbit.github.io",
  base: "/ruxel-studio",
  trailingSlash: "always",
  integrations: [
    starlight({
      title: "Ruxel Studio",
      description:
        "Multi-framework Rust visual UI builder for VS Code supporting Iced, egui, Slint, and Dioxus with lossless two-way code sync, review-diff patch previews, and an AI-agent workflow.",
      pagefind: true,
      favicon: "/favicon.svg",
      logo: {
        src: "./src/assets/icon.svg",
        alt: "Ruxel Studio",
      },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/c0mbit/ruxel-studio",
        },
        {
          icon: "vscode",
          label: "VS Code Marketplace",
          href: "https://marketplace.visualstudio.com/items?itemName=c0mbit.ruxel-studio",
        },
      ],
      customCss: ["./src/styles/custom.css"],
      head: [
        {
          tag: "link",
          attrs: {
            rel: "preconnect",
            href: "https://fonts.googleapis.com",
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "preconnect",
            href: "https://fonts.gstatic.com",
            crossorigin: true,
          },
        },
        {
          tag: "link",
          attrs: {
            rel: "stylesheet",
            href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap",
          },
        },
      ],
      expressiveCode: {
        themes: ["github-dark", "github-light"],
        shiki: {
          langs: [slintGrammar],
        },
      },
      sidebar: [
        {
          label: "Getting Started",
          items: [
            { label: "Install", slug: "docs/getting-started/install" },
            { label: "Quickstart", slug: "docs/getting-started/quickstart" },
            { label: "Cargo Integration", slug: "docs/getting-started/cargo-integration" },
          ],
        },
        {
          label: "Frameworks",
          items: [
            { label: "Iced", slug: "docs/frameworks/iced" },
            { label: "egui", slug: "docs/frameworks/egui" },
            { label: "Slint", slug: "docs/frameworks/slint" },
            { label: "Dioxus", slug: "docs/frameworks/dioxus" },
          ],
        },
        {
          label: "Workflows",
          items: [
            { label: "Canvas and Layout", slug: "docs/workflows/canvas-and-layout" },
            { label: "Design System", slug: "docs/workflows/design-system" },
            { label: "Interactions", slug: "docs/workflows/interactions" },
            { label: "Animation Timeline", slug: "docs/workflows/animation-timeline" },
            { label: "AI Prompt to Canvas", slug: "docs/workflows/ai-prompt-to-canvas" },
            { label: "WASM Preview", slug: "docs/workflows/wasm-preview" },
            { label: "Hot Reload", slug: "docs/workflows/hot-reload" },
            { label: "Multiplayer", slug: "docs/workflows/multiplayer" },
            { label: "Figma Import", slug: "docs/workflows/figma-import" },
            { label: "Sync and Code Trust", slug: "docs/workflows/sync-and-code-trust" },
            { label: "AI-Agent Workflow", slug: "docs/workflows/ai-agent-workflow" },
            { label: "Storyboard and Prototyping", slug: "docs/workflows/storyboard-prototyping" },
            { label: "Prefabs and Canvas UX", slug: "docs/workflows/prefabs-and-canvas-ux" },
          ],
        },
        {
          label: "Reference",
          items: [
            { label: "UI Atlas", slug: "docs/reference/ui-atlas" },
            { label: "Widgets", slug: "docs/reference/widgets" },
            { label: "Keyboard Shortcuts", slug: "docs/reference/keyboard-shortcuts" },
            { label: "Settings and Commands", slug: "docs/reference/settings-and-commands" },
            { label: "Framework Parity Matrix", slug: "docs/reference/framework-parity" },
            { label: ".rux Format", slug: "docs/reference/rux-format" },
          ],
        },
        {
          label: "Support & Releases",
          items: [
            { label: "Troubleshooting", slug: "docs/troubleshooting" },
            { label: "Changelog", slug: "docs/changelog" },
          ],
        },
      ],
    }),
  ],
});
