export const DOCS_BASE_URL = "https://c0mbit.github.io/ruxel-studio" as const;

export const DOCS_URLS = {
    home: `${DOCS_BASE_URL}/`,
    install: `${DOCS_BASE_URL}/docs/getting-started/install/`,
    quickstart: `${DOCS_BASE_URL}/docs/getting-started/quickstart/`,
    cargoIntegration: `${DOCS_BASE_URL}/docs/getting-started/cargo-integration/`,
    frameworkIced: `${DOCS_BASE_URL}/docs/frameworks/iced/`,
    frameworkEgui: `${DOCS_BASE_URL}/docs/frameworks/egui/`,
    frameworkSlint: `${DOCS_BASE_URL}/docs/frameworks/slint/`,
    frameworkDioxus: `${DOCS_BASE_URL}/docs/frameworks/dioxus/`,
    workflowCanvas: `${DOCS_BASE_URL}/docs/workflows/canvas-and-layout/`,
    workflowDesignSystem: `${DOCS_BASE_URL}/docs/workflows/design-system/`,
    workflowInteractions: `${DOCS_BASE_URL}/docs/workflows/interactions/`,
    workflowTimeline: `${DOCS_BASE_URL}/docs/workflows/animation-timeline/`,
    workflowAiUi: `${DOCS_BASE_URL}/docs/workflows/ai-prompt-to-canvas/`,
    workflowWasmPreview: `${DOCS_BASE_URL}/docs/workflows/wasm-preview/`,
    workflowHotReload: `${DOCS_BASE_URL}/docs/workflows/hot-reload/`,
    workflowMultiplayer: `${DOCS_BASE_URL}/docs/workflows/multiplayer/`,
    workflowFigma: `${DOCS_BASE_URL}/docs/workflows/figma-import/`,
    referenceUiAtlas: `${DOCS_BASE_URL}/docs/reference/ui-atlas/`,
    referenceWidgets: `${DOCS_BASE_URL}/docs/reference/widgets/`,
    referenceShortcuts: `${DOCS_BASE_URL}/docs/reference/keyboard-shortcuts/`,
    referenceSettings: `${DOCS_BASE_URL}/docs/reference/settings-and-commands/`,
    referenceRuxFormat: `${DOCS_BASE_URL}/docs/reference/rux-format/`,
    troubleshooting: `${DOCS_BASE_URL}/docs/troubleshooting/`,
    troubleshootingDaemonOffline: `${DOCS_BASE_URL}/docs/troubleshooting/#daemon-offline`,
    troubleshootingMultiplayer: `${DOCS_BASE_URL}/docs/troubleshooting/#multiplayer-port-4040`,
    troubleshootingWasm: `${DOCS_BASE_URL}/docs/troubleshooting/#wasm-target-missing`,
    troubleshootingAi: `${DOCS_BASE_URL}/docs/troubleshooting/#ai-provider-setup`,
    troubleshootingWorkspaceTrust: `${DOCS_BASE_URL}/docs/troubleshooting/#workspace-trust`,
} as const;

export type DocsUrlKey = keyof typeof DOCS_URLS;
export type DocsUrl = (typeof DOCS_URLS)[DocsUrlKey];

export function isAllowedDocsUrl(url: string): boolean {
    if (typeof url !== "string" || url.length === 0 || /\s/.test(url)) {
        return false;
    }
    if (url !== DOCS_BASE_URL && !url.startsWith(`${DOCS_BASE_URL}/`)) {
        return false;
    }
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") {
            return false;
        }
        if (parsed.origin !== "https://c0mbit.github.io") {
            return false;
        }
        if (parsed.username !== "" || parsed.password !== "") {
            return false;
        }
        if (
            parsed.pathname !== "/ruxel-studio" &&
            !parsed.pathname.startsWith("/ruxel-studio/")
        ) {
            return false;
        }
        if (parsed.pathname.includes("//")) {
            return false;
        }
        return true;
    } catch {
        return false;
    }
}
