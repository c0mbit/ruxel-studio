import { FC, useState, useCallback, useEffect } from "react";
import {
    type BorderRadii,
    type ColorPalette,
    type ColorScheme,
    type ShadowToken,
    type SpacingScale,
    type ThemeConfig,
    type TypeScale,
    type TypeStyle,
    DOCS_URLS,
    serializeRuxDocument,
} from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { useExtensionIpc } from "../hooks/useExtensionIpc";

interface ThemeEditorProps {
    readonly isOpen: boolean;
    readonly onClose: () => void;
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

type PaletteKey = keyof ColorPalette;
type DesignTabKey = "colors" | "spacing" | "typography" | "shadows";

interface TokenFieldConfig {
    readonly key: PaletteKey;
    readonly label: string;
    readonly category: "Brand" | "Surface" | "Feedback" | "Inverse";
}

const TOKEN_FIELDS: readonly TokenFieldConfig[] = [
    { key: "primary", label: "Primary", category: "Brand" },
    { key: "on_primary", label: "On Primary", category: "Brand" },
    { key: "primary_container", label: "Primary Container", category: "Brand" },
    { key: "on_primary_container", label: "On Primary Container", category: "Brand" },
    { key: "secondary", label: "Secondary", category: "Brand" },
    { key: "on_secondary", label: "On Secondary", category: "Brand" },
    { key: "secondary_container", label: "Secondary Container", category: "Brand" },
    { key: "on_secondary_container", label: "On Secondary Container", category: "Brand" },
    { key: "tertiary", label: "Accent (Tertiary)", category: "Brand" },
    { key: "on_tertiary", label: "On Accent", category: "Brand" },
    { key: "surface", label: "Surface", category: "Surface" },
    { key: "on_surface", label: "On Surface", category: "Surface" },
    { key: "surface_variant", label: "Surface Variant", category: "Surface" },
    { key: "on_surface_variant", label: "On Surface Variant", category: "Surface" },
    { key: "background", label: "Background", category: "Surface" },
    { key: "on_background", label: "Text (On Background)", category: "Surface" },
    { key: "outline", label: "Border (Outline)", category: "Surface" },
    { key: "outline_variant", label: "Outline Variant", category: "Surface" },
    { key: "error", label: "Error", category: "Feedback" },
    { key: "on_error", label: "On Error", category: "Feedback" },
    { key: "error_container", label: "Error Container", category: "Feedback" },
    { key: "on_error_container", label: "On Error Container", category: "Feedback" },
    { key: "inverse_surface", label: "Inverse Surface", category: "Inverse" },
    { key: "inverse_on_surface", label: "Inverse On Surface", category: "Inverse" },
    { key: "inverse_primary", label: "Inverse Primary", category: "Inverse" },
];

const TYPOGRAPHY_KEYS: readonly { readonly key: keyof TypeScale; readonly label: string }[] = [
    { key: "display_large", label: "Display Large" },
    { key: "headline_medium", label: "Headline Medium" },
    { key: "title_large", label: "Title Large" },
    { key: "title_medium", label: "Title Medium" },
    { key: "body_large", label: "Body Large" },
    { key: "body_medium", label: "Body Medium" },
    { key: "body_small", label: "Body Small" },
    { key: "label_medium", label: "Label Medium" },
];

const SPACING_KEYS: readonly { readonly key: keyof SpacingScale; readonly label: string; readonly max: number }[] = [
    { key: "none", label: "None (none)", max: 16 },
    { key: "xs", label: "Extra Small (xs)", max: 24 },
    { key: "sm", label: "Small (sm)", max: 32 },
    { key: "md", label: "Medium (md)", max: 48 },
    { key: "lg", label: "Large (lg)", max: 64 },
    { key: "xl", label: "Extra Large (xl)", max: 96 },
    { key: "xxl", label: "2X Large (xxl)", max: 128 },
];

const RADIUS_KEYS: readonly { readonly key: keyof BorderRadii; readonly label: string; readonly max: number }[] = [
    { key: "none", label: "None (none)", max: 12 },
    { key: "sm", label: "Small (sm)", max: 16 },
    { key: "md", label: "Medium (md)", max: 24 },
    { key: "lg", label: "Large (lg)", max: 36 },
    { key: "xl", label: "Extra Large (xl)", max: 48 },
    { key: "full", label: "Pill / Full (full)", max: 9999 },
];

function normalizeHex6(color: string): string {
    const trimmed = color.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
        return trimmed;
    }
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
        return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
    }
    if (/^#[0-9a-fA-F]{8}$/.test(trimmed)) {
        return trimmed.slice(0, 7);
    }
    return "#000000";
}

export const ThemeEditor: FC<ThemeEditorProps> = ({
    isOpen,
    onClose,
    onDocumentChange,
}) => {
    const document = useEditorStore((state) => state.document);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const lastThemeExportResult = useEditorStore((state) => state.lastThemeExportResult);
    const setLastThemeExportResult = useEditorStore((state) => state.setLastThemeExportResult);
    const setIsFigmaImportOpen = useEditorStore((state) => state.setIsFigmaImportOpen);
    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);
    const { sendExportTheme } = useExtensionIpc();

    const [activeTab, setActiveTab] = useState<DesignTabKey>("colors");
    const [activeEditMode, setActiveEditMode] = useState<"light" | "dark">("dark");
    const [selectedCategory, setSelectedCategory] = useState<"All" | "Brand" | "Surface" | "Feedback" | "Inverse">("All");
    const [selectedTypeKey, setSelectedTypeKey] = useState<keyof TypeScale>("body_medium");

    useEffect(() => {
        if (!isOpen) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setLastThemeExportResult(null);
                onClose();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, onClose, setLastThemeExportResult]);

    const currentScheme = document?.theme.active_scheme ?? "dark";
    const themeConfig: ThemeConfig | undefined = document?.theme;

    const handleToggleScheme = useCallback(
        (targetScheme: ColorScheme) => {
            executeDocumentMutation(`Switch active scheme to ${targetScheme}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    active_scheme: targetScheme,
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleColorChange = useCallback(
        (tokenKey: PaletteKey, value: string) => {
            executeDocumentMutation(`Update ${tokenKey} in ${activeEditMode} theme`, (doc) => {
                const targetPalette = {
                    ...doc.theme.color_palettes[activeEditMode],
                    [tokenKey]: value,
                };
                return {
                    ...doc,
                    theme: {
                        ...doc.theme,
                        color_palettes: {
                            ...doc.theme.color_palettes,
                            [activeEditMode]: targetPalette,
                        },
                    },
                };
            });
        },
        [activeEditMode, executeDocumentMutation]
    );

    const handleRadiusChange = useCallback(
        (radiusKey: keyof BorderRadii, value: number) => {
            executeDocumentMutation(`Update shape border radius: ${radiusKey}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    border_radii: {
                        ...doc.theme.border_radii,
                        [radiusKey]: value,
                    },
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleSpacingChange = useCallback(
        (spacingKey: keyof SpacingScale, value: number) => {
            executeDocumentMutation(`Update spacing token: ${spacingKey}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    spacing: {
                        ...doc.theme.spacing,
                        [spacingKey]: value,
                    },
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleTypographyChange = useCallback(
        (typeKey: keyof TypeScale, patch: Partial<TypeStyle>) => {
            executeDocumentMutation(`Update typography token: ${typeKey}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    typography: {
                        ...doc.theme.typography,
                        [typeKey]: {
                            ...doc.theme.typography[typeKey],
                            ...patch,
                        },
                    },
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleAddShadow = useCallback(() => {
        executeDocumentMutation("Add elevation shadow token", (doc) => {
            const idx = (doc.theme.shadows?.length ?? 0) + 1;
            const nextShadow: ShadowToken = {
                name: `elevation_${idx}`,
                offset_x: 0,
                offset_y: idx * 4,
                blur_radius: idx * 12,
                spread_radius: 0,
                color: "rgba(0,0,0,0.35)",
            };
            return {
                ...doc,
                theme: {
                    ...doc.theme,
                    shadows: [...(doc.theme.shadows ?? []), nextShadow],
                },
            };
        });
    }, [executeDocumentMutation]);

    const handleUpdateShadow = useCallback(
        (index: number, patch: Partial<ShadowToken>) => {
            executeDocumentMutation(`Update shadow token #${index + 1}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    shadows: (doc.theme.shadows ?? []).map((s, idx) =>
                        idx === index ? { ...s, ...patch } : s
                    ),
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleDeleteShadow = useCallback(
        (index: number) => {
            executeDocumentMutation(`Delete shadow token #${index + 1}`, (doc) => ({
                ...doc,
                theme: {
                    ...doc.theme,
                    shadows: (doc.theme.shadows ?? []).filter((_, idx) => idx !== index),
                },
            }));
        },
        [executeDocumentMutation]
    );

    const handleApplyPreset = useCallback(
        (presetName: "cyberpunk" | "minimal" | "nordic") => {
            executeDocumentMutation(`Apply theme preset: ${presetName}`, (doc) => {
                let lightPalette = { ...doc.theme.color_palettes.light };
                let darkPalette = { ...doc.theme.color_palettes.dark };
                let nextScheme = doc.theme.active_scheme;

                if (presetName === "cyberpunk") {
                    nextScheme = "dark";
                    darkPalette = {
                        ...darkPalette,
                        primary: "#06b6d4",
                        on_primary: "#082f49",
                        secondary: "#f43f5e",
                        on_secondary: "#4c0519",
                        tertiary: "#a855f7",
                        surface: "#0f172a",
                        on_surface: "#f8fafc",
                        background: "#020617",
                        on_background: "#f1f5f9",
                        outline: "#334155",
                    };
                } else if (presetName === "minimal") {
                    lightPalette = {
                        ...lightPalette,
                        primary: "#18181b",
                        on_primary: "#ffffff",
                        secondary: "#71717a",
                        on_secondary: "#ffffff",
                        surface: "#ffffff",
                        on_surface: "#18181b",
                        background: "#f4f4f5",
                        on_background: "#09090b",
                        outline: "#e4e4e7",
                    };
                    darkPalette = {
                        ...darkPalette,
                        primary: "#fafafa",
                        on_primary: "#18181b",
                        secondary: "#a1a1aa",
                        on_secondary: "#18181b",
                        surface: "#18181b",
                        on_surface: "#fafafa",
                        background: "#09090b",
                        on_background: "#fafafa",
                        outline: "#27272a",
                    };
                } else if (presetName === "nordic") {
                    nextScheme = "dark";
                    darkPalette = {
                        ...darkPalette,
                        primary: "#38bdf8",
                        on_primary: "#0c4a6e",
                        secondary: "#818cf8",
                        tertiary: "#2dd4bf",
                        surface: "#1e293b",
                        on_surface: "#f8fafc",
                        background: "#0f172a",
                        on_background: "#e2e8f0",
                        outline: "#334155",
                    };
                }

                return {
                    ...doc,
                    theme: {
                        ...doc.theme,
                        active_scheme: nextScheme,
                        color_palettes: {
                            light: lightPalette,
                            dark: darkPalette,
                        },
                    },
                };
            });
            if (presetName !== "minimal") {
                setActiveEditMode("dark");
            }
        },
        [executeDocumentMutation]
    );

    const handleExportThemeRs = useCallback(() => {
        if (!document) {
            return;
        }
        sendExportTheme(serializeRuxDocument(document), undefined, targetFramework);
    }, [document, sendExportTheme, targetFramework]);

    if (!isOpen || !themeConfig) {
        return null;
    }

    const currentEditingPalette = themeConfig.color_palettes[activeEditMode];
    const filteredTokens = TOKEN_FIELDS.filter(
        (t) => selectedCategory === "All" || t.category === selectedCategory
    );
    const activeTypeStyle = themeConfig.typography[selectedTypeKey];

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-[920px] max-h-[88vh] bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs font-sans">
                <header className="px-5 py-3 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/70 shrink-0">
                    <div className="flex items-center gap-3">
                        <span className="text-lg">🎨</span>
                        <div>
                            <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                                Design System & Token Manager
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-900/40 border border-blue-700/50 text-blue-300 font-mono">
                                    {targetFramework.toUpperCase()}
                                </span>
                            </h2>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                                Live palette tokens, spacing scale, typography, shadows & theme.rs export.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <div className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800">
                            <span className="text-[11px] text-zinc-400 px-2 font-medium">Canvas:</span>
                            <button
                                type="button"
                                onClick={() => handleToggleScheme("light")}
                                title="Preview and bind the active document to the Light color palette"
                                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                                    currentScheme === "light"
                                        ? "bg-amber-400/20 text-amber-300 border border-amber-400/40 shadow-sm"
                                        : "text-zinc-400 hover:text-zinc-200"
                                }`}
                            >
                                ☀️ Light
                            </button>
                            <button
                                type="button"
                                onClick={() => handleToggleScheme("dark")}
                                title="Preview and bind the active document to the Dark color palette"
                                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                                    currentScheme !== "light"
                                        ? "bg-blue-600/30 text-blue-300 border border-blue-500/50 shadow-sm"
                                        : "text-zinc-400 hover:text-zinc-200"
                                }`}
                            >
                                🌙 Dark
                            </button>
                        </div>

                        <DocsLinkButton
                            url={DOCS_URLS.workflowDesignSystem}
                            tooltip="Open Design System & Token Manager docs in browser"
                        />

                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                setIsFigmaImportOpen(true);
                            }}
                            title="Import W3C Design Tokens or Tokens Studio JSON from Figma"
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 font-medium text-[11px] transition-colors"
                        >
                            Import Figma Tokens
                        </button>

                        <button
                            type="button"
                            onClick={handleExportThemeRs}
                            title="Generate and export typed theme tokens for the active framework"
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-[11px] transition-colors shadow-sm"
                        >
                            Export {targetFramework === "fyne" ? "theme.go" : targetFramework === "flet" ? "theme.py" : "theme.rs"}
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close Design System editor"
                            title="Close (Escape)"
                            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-lg transition-colors ml-1"
                        >
                            ✕
                        </button>
                    </div>
                </header>

                <div className="px-5 py-2 border-b border-zinc-800 bg-zinc-950/40 flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-1.5">
                        {(
                            [
                                { id: "colors", label: "Color Palette" },
                                { id: "spacing", label: "Spacing & Radii" },
                                { id: "typography", label: "Typography" },
                                { id: "shadows", label: `Shadows (${themeConfig.shadows.length})` },
                            ] as const
                        ).map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setActiveTab(tab.id)}
                                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                                    activeTab === tab.id
                                        ? "bg-blue-600/20 text-blue-300 border border-blue-500/40"
                                        : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/70"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {lastThemeExportResult && (
                        <div
                            className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                                lastThemeExportResult.success
                                    ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300"
                                    : "bg-rose-950/40 border-rose-700/60 text-rose-300"
                            }`}
                        >
                            {lastThemeExportResult.success
                                ? `Exported ${lastThemeExportResult.filename ?? "theme.rs"}`
                                : lastThemeExportResult.error}
                        </div>
                    )}
                </div>

                <div className="flex-1 flex overflow-hidden">
                    <div className="flex-1 flex flex-col p-5 overflow-y-auto space-y-5 border-r border-zinc-800/80">
                        {activeTab === "colors" && (
                            <>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-medium text-zinc-300">Editing Scheme:</span>
                                        <div className="inline-flex rounded bg-zinc-950 p-0.5 border border-zinc-800">
                                            <button
                                                type="button"
                                                onClick={() => setActiveEditMode("light")}
                                                className={`px-3 py-1 rounded text-xs font-medium transition-all ${
                                                    activeEditMode === "light"
                                                        ? "bg-zinc-800 text-zinc-100 shadow-sm"
                                                        : "text-zinc-400 hover:text-zinc-200"
                                                }`}
                                            >
                                                Light
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setActiveEditMode("dark")}
                                                className={`px-3 py-1 rounded text-xs font-medium transition-all ${
                                                    activeEditMode === "dark"
                                                        ? "bg-zinc-800 text-zinc-100 shadow-sm"
                                                        : "text-zinc-400 hover:text-zinc-200"
                                                }`}
                                            >
                                                Dark
                                            </button>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        {(["All", "Brand", "Surface", "Feedback", "Inverse"] as const).map((cat) => (
                                            <button
                                                key={cat}
                                                type="button"
                                                onClick={() => setSelectedCategory(cat)}
                                                className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                                                    selectedCategory === cat
                                                        ? "bg-blue-600 text-white font-medium"
                                                        : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                                                }`}
                                            >
                                                {cat}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    {filteredTokens.map((token) => {
                                        const currentColor = currentEditingPalette[token.key];
                                        return (
                                            <div
                                                key={token.key}
                                                className="flex items-center justify-between p-2 rounded-lg bg-zinc-950/60 border border-zinc-800 hover:border-zinc-700 transition-colors"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div
                                                        className="w-6 h-6 rounded-md border border-zinc-700/80 shadow-sm shrink-0"
                                                        style={{ backgroundColor: currentColor }}
                                                    />
                                                    <div className="truncate">
                                                        <div className="text-[11px] font-medium text-zinc-200 truncate">
                                                            {token.label}
                                                        </div>
                                                        <div className="text-[9px] font-mono text-zinc-500 truncate">
                                                            theme:{token.key}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    <input
                                                        type="color"
                                                        value={normalizeHex6(currentColor)}
                                                        onChange={(e) => handleColorChange(token.key, e.target.value)}
                                                        className="w-6 h-6 rounded cursor-pointer border-0 p-0 bg-transparent"
                                                    />
                                                    <input
                                                        type="text"
                                                        value={currentColor}
                                                        onChange={(e) => handleColorChange(token.key, e.target.value)}
                                                        className="w-20 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded font-mono text-[11px] text-zinc-200 outline-none focus:border-blue-500"
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {activeTab === "spacing" && (
                            <div className="grid grid-cols-2 gap-6">
                                <div className="space-y-3">
                                    <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                                        Spacing Scale
                                    </h3>
                                    {SPACING_KEYS.map((sp) => {
                                        const val = themeConfig.spacing[sp.key];
                                        return (
                                            <div key={sp.key} className="p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800 space-y-1.5">
                                                <div className="flex justify-between text-[11px]">
                                                    <span className="text-zinc-300">{sp.label}</span>
                                                    <span className="font-mono text-blue-300">{val}px</span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={sp.max}
                                                    value={val}
                                                    onChange={(e) => handleSpacingChange(sp.key, parseFloat(e.target.value))}
                                                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                                />
                                            </div>
                                        );
                                    })}
                                </div>

                                <div className="space-y-3">
                                    <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                                        Border Radii
                                    </h3>
                                    {RADIUS_KEYS.map((rad) => {
                                        const val = themeConfig.border_radii[rad.key];
                                        return (
                                            <div key={rad.key} className="p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800 space-y-1.5">
                                                <div className="flex justify-between items-center text-[11px]">
                                                    <span className="text-zinc-300">{rad.label}</span>
                                                    <div className="flex items-center gap-2">
                                                        <div
                                                            className="w-4 h-4 bg-blue-500/40 border border-blue-400"
                                                            style={{ borderRadius: `${Math.min(16, val)}px` }}
                                                        />
                                                        <input
                                                            type="number"
                                                            min={0}
                                                            max={rad.max}
                                                            value={val}
                                                            onChange={(e) =>
                                                                handleRadiusChange(rad.key, Math.max(0, parseFloat(e.target.value) || 0))
                                                            }
                                                            className="w-16 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[11px] text-zinc-200 text-right"
                                                        />
                                                    </div>
                                                </div>
                                                {rad.key !== "full" && (
                                                    <input
                                                        type="range"
                                                        min={0}
                                                        max={rad.max}
                                                        value={val}
                                                        onChange={(e) => handleRadiusChange(rad.key, parseFloat(e.target.value))}
                                                        className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                                    />
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {activeTab === "typography" && (
                            <div className="flex gap-4">
                                <div className="w-48 space-y-1 shrink-0">
                                    {TYPOGRAPHY_KEYS.map((tk) => {
                                        const st = themeConfig.typography[tk.key];
                                        return (
                                            <button
                                                key={tk.key}
                                                type="button"
                                                onClick={() => setSelectedTypeKey(tk.key)}
                                                className={`w-full px-2.5 py-2 rounded-lg text-left border transition-colors ${
                                                    selectedTypeKey === tk.key
                                                        ? "bg-blue-600/20 border-blue-500/50 text-blue-200"
                                                        : "bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                                                }`}
                                            >
                                                <div className="text-[11px] font-medium">{tk.label}</div>
                                                <div className="text-[10px] font-mono text-zinc-500">
                                                    {st.font_size}px / {st.line_height}px • {st.font_weight}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="flex-1 space-y-4">
                                    <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-zinc-950/60 border border-zinc-800">
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-zinc-400">Font Family</label>
                                            <input
                                                type="text"
                                                value={activeTypeStyle.font_family}
                                                onChange={(e) =>
                                                    handleTypographyChange(selectedTypeKey, { font_family: e.target.value })
                                                }
                                                className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-zinc-400">Font Weight</label>
                                            <select
                                                value={activeTypeStyle.font_weight}
                                                onChange={(e) =>
                                                    handleTypographyChange(selectedTypeKey, { font_weight: e.target.value })
                                                }
                                                className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-xs"
                                            >
                                                <option value="light">light</option>
                                                <option value="normal">normal</option>
                                                <option value="medium">medium</option>
                                                <option value="semibold">semibold</option>
                                                <option value="bold">bold</option>
                                            </select>
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-zinc-400">Font Size (px)</label>
                                            <input
                                                type="number"
                                                min={8}
                                                max={120}
                                                value={activeTypeStyle.font_size}
                                                onChange={(e) =>
                                                    handleTypographyChange(selectedTypeKey, {
                                                        font_size: Math.max(8, parseFloat(e.target.value) || 14),
                                                    })
                                                }
                                                className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] text-zinc-400">Line Height (px)</label>
                                            <input
                                                type="number"
                                                min={8}
                                                max={160}
                                                value={activeTypeStyle.line_height}
                                                onChange={(e) =>
                                                    handleTypographyChange(selectedTypeKey, {
                                                        line_height: Math.max(8, parseFloat(e.target.value) || 20),
                                                    })
                                                }
                                                className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono text-xs"
                                            />
                                        </div>
                                        <div className="space-y-1 col-span-2">
                                            <label className="text-[10px] text-zinc-400">Letter Spacing (px)</label>
                                            <input
                                                type="number"
                                                step={0.05}
                                                value={activeTypeStyle.letter_spacing}
                                                onChange={(e) =>
                                                    handleTypographyChange(selectedTypeKey, {
                                                        letter_spacing: parseFloat(e.target.value) || 0,
                                                    })
                                                }
                                                className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 font-mono text-xs"
                                            />
                                        </div>
                                    </div>

                                    <div className="p-4 rounded-lg bg-zinc-950 border border-zinc-800">
                                        <div className="text-[10px] text-zinc-500 uppercase tracking-wider mb-2">
                                            Specimen Preview ({selectedTypeKey})
                                        </div>
                                        <div
                                            className="text-zinc-100 break-words"
                                            style={{
                                                fontFamily: activeTypeStyle.font_family,
                                                fontWeight: activeTypeStyle.font_weight,
                                                fontSize: `${Math.min(48, activeTypeStyle.font_size)}px`,
                                                lineHeight: `${Math.min(56, activeTypeStyle.line_height)}px`,
                                                letterSpacing: `${activeTypeStyle.letter_spacing}px`,
                                            }}
                                        >
                                            Ruxel Studio Native Design System
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === "shadows" && (
                            <div className="space-y-3">
                                <div className="flex items-center justify-between">
                                    <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                                        Elevation Shadows
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={handleAddShadow}
                                        className="px-2.5 py-1 rounded bg-blue-600/30 hover:bg-blue-600/50 border border-blue-500/40 text-blue-200 text-[11px] font-medium"
                                    >
                                        + Add Shadow Token
                                    </button>
                                </div>

                                {themeConfig.shadows.length === 0 ? (
                                    <div className="p-6 rounded-lg border border-dashed border-zinc-800 text-center text-zinc-500">
                                        No elevation shadow tokens defined. Add one to reference via shadow_ref.
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        {themeConfig.shadows.map((sh, index) => (
                                            <div
                                                key={index}
                                                className="p-3 rounded-lg bg-zinc-950/70 border border-zinc-800 space-y-2.5"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <input
                                                        type="text"
                                                        value={sh.name}
                                                        onChange={(e) => handleUpdateShadow(index, { name: e.target.value })}
                                                        className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-xs text-zinc-200"
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <div
                                                            className="w-8 h-5 rounded bg-zinc-800 border border-zinc-700"
                                                            style={{
                                                                boxShadow: `${sh.offset_x}px ${sh.offset_y}px ${sh.blur_radius}px ${sh.spread_radius}px ${sh.color}`,
                                                            }}
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteShadow(index)}
                                                            className="px-2 py-1 rounded text-rose-400 hover:bg-rose-950/50 text-[11px]"
                                                        >
                                                            Remove
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-5 gap-2">
                                                    {(
                                                        [
                                                            { key: "offset_x", label: "X" },
                                                            { key: "offset_y", label: "Y" },
                                                            { key: "blur_radius", label: "Blur" },
                                                            { key: "spread_radius", label: "Spread" },
                                                        ] as const
                                                    ).map((field) => (
                                                        <div key={field.key} className="space-y-0.5">
                                                            <label className="text-[10px] text-zinc-500">{field.label}</label>
                                                            <input
                                                                type="number"
                                                                value={sh[field.key]}
                                                                onChange={(e) =>
                                                                    handleUpdateShadow(index, {
                                                                        [field.key]: parseFloat(e.target.value) || 0,
                                                                    })
                                                                }
                                                                className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-[11px] text-zinc-200"
                                                            />
                                                        </div>
                                                    ))}
                                                    <div className="space-y-0.5">
                                                        <label className="text-[10px] text-zinc-500">Color</label>
                                                        <input
                                                            type="text"
                                                            value={sh.color}
                                                            onChange={(e) => handleUpdateShadow(index, { color: e.target.value })}
                                                            className="w-full px-1.5 py-1 rounded bg-zinc-900 border border-zinc-700 font-mono text-[11px] text-zinc-200"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    <div className="w-[240px] p-4 flex flex-col justify-between space-y-5 bg-zinc-950/40 shrink-0 overflow-y-auto">
                        <div className="space-y-2.5">
                            <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                                One-Click Presets
                            </h3>
                            <div className="grid grid-cols-1 gap-2">
                                <button
                                    type="button"
                                    onClick={() => handleApplyPreset("minimal")}
                                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-left text-[11px] font-medium flex items-center justify-between"
                                >
                                    <span>Slate Minimal</span>
                                    <span className="text-zinc-500">B&W</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleApplyPreset("cyberpunk")}
                                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-left text-[11px] font-medium flex items-center justify-between"
                                >
                                    <span>Cyberpunk Neon</span>
                                    <span className="text-cyan-400">Cyan</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleApplyPreset("nordic")}
                                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-left text-[11px] font-medium flex items-center justify-between"
                                >
                                    <span>Nordic Frost</span>
                                    <span className="text-sky-400">Blue</span>
                                </button>
                            </div>
                        </div>

                        <div className="p-3 rounded-lg bg-zinc-900/60 border border-zinc-800 space-y-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                Token Binding Syntax
                            </div>
                            <div className="font-mono text-[10px] text-zinc-300 space-y-1">
                                <div>theme:primary</div>
                                <div>theme:background</div>
                                <div>theme:on_background</div>
                                <div>theme:outline</div>
                            </div>
                        </div>

                        <div className="pt-3 border-t border-zinc-800 space-y-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setLastThemeExportResult(null);
                                    onClose();
                                }}
                                className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium text-xs transition-colors shadow-md"
                            >
                                Done & Apply
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
