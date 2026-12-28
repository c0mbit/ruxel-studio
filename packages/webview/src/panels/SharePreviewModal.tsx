import { FC, useEffect, useRef, useState } from "react";
import { DOCS_URLS, serializeRuxDocument, type TargetFramework } from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { copyTextWithFallback } from "../utils/clipboard";

export const SharePreviewModal: FC = () => {
    const isSharePreviewOpen = useEditorStore((state) => state.isSharePreviewOpen);
    const setIsSharePreviewOpen = useEditorStore((state) => state.setIsSharePreviewOpen);
    const document = useEditorStore((state) => state.document);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const wasmPreviewUrl = useEditorStore((state) => state.wasmPreviewUrl);
    const isCompilingWasm = useEditorStore((state) => state.isCompilingWasm);
    const wasmError = useEditorStore((state) => state.wasmError);
    const wasmBuildMeta = useEditorStore((state) => state.wasmBuildMeta);
    const wasmBundleExportResult = useEditorStore((state) => state.wasmBundleExportResult);
    const setIsNativePreview = useEditorStore((state) => state.setIsNativePreview);

    const {
        sendCompileWasm,
        sendOpenWasmPreviewExternal,
        sendExportWasmWebBundle,
    } = useExtensionIpc();

    const [wasmTarget, setWasmTarget] = useState<"egui" | "dioxus">(
        targetFramework === "dioxus" ? "dioxus" : "egui"
    );
    const [bundleOutputDir, setBundleOutputDir] = useState("wasm-bundle");
    const [copiedUrl, setCopiedUrl] = useState(false);
    const [isExportingBundle, setIsExportingBundle] = useState(false);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) {
                clearTimeout(copyTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (targetFramework === "egui" || targetFramework === "dioxus") {
            setWasmTarget(targetFramework);
        }
    }, [targetFramework]);

    useEffect(() => {
        if (wasmBundleExportResult) {
            setIsExportingBundle(false);
        }
    }, [wasmBundleExportResult]);

    useEffect(() => {
        if (!isSharePreviewOpen) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setIsSharePreviewOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isSharePreviewOpen, setIsSharePreviewOpen]);

    if (!isSharePreviewOpen) {
        return null;
    }

    const isWasmSupported =
        targetFramework === "egui" || targetFramework === "dioxus";

    const handleBuildWasm = (fw: TargetFramework = wasmTarget) => {
        if (!document) return;
        sendCompileWasm(serializeRuxDocument(document), fw);
    };

    const handleCopyUrl = async () => {
        if (!wasmPreviewUrl) return;
        await copyTextWithFallback(wasmPreviewUrl);
        setCopiedUrl(true);
        if (copyTimerRef.current) {
            clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = setTimeout(() => {
            copyTimerRef.current = null;
            setCopiedUrl(false);
        }, 1800);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-[620px] bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl overflow-hidden text-xs font-sans">
                <header className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/70">
                    <div className="flex items-center gap-2.5">
                        <span className="text-base">🌐</span>
                        <div>
                            <h2 className="text-sm font-semibold text-zinc-100">
                                Instant WASM Preview &amp; Web Export
                            </h2>
                            <p className="text-[11px] text-zinc-400">
                                Build sandboxed WASM preview (egui / Dioxus) with dynamic CSP port sync &amp; static web export.
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <DocsLinkButton
                            url={DOCS_URLS.workflowWasmPreview}
                            tooltip="Open WASM Preview & Web Export documentation in browser"
                        />
                        <button
                            type="button"
                            onClick={() => setIsSharePreviewOpen(false)}
                            aria-label="Close Share Preview modal"
                            title="Close (Escape)"
                            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-lg"
                        >
                            ✕
                        </button>
                    </div>
                </header>

                <div className="p-5 space-y-4">
                    {!isWasmSupported && (
                        <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-700/60 text-amber-200 text-[11px]">
                            Active framework is <span className="font-mono font-semibold">{targetFramework}</span>. Native WASM compilation targets <span className="font-mono font-semibold">egui</span> or <span className="font-mono font-semibold">dioxus</span> — choose a WASM target below to build and share a browser preview.
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-zinc-950/70 border border-zinc-800">
                        <div className="flex items-center gap-2">
                            <span className="text-[11px] text-zinc-400">WASM Target:</span>
                            <div className="inline-flex rounded bg-zinc-900 p-0.5 border border-zinc-800">
                                {(["egui", "dioxus"] as const).map((fw) => (
                                    <button
                                        key={fw}
                                        type="button"
                                        onClick={() => setWasmTarget(fw)}
                                        className={`px-3 py-1 rounded text-[11px] font-mono transition-colors ${
                                            wasmTarget === fw
                                                ? "bg-blue-600 text-white"
                                                : "text-zinc-400 hover:text-zinc-200"
                                        }`}
                                    >
                                        {fw}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <button
                            type="button"
                            disabled={!document || isCompilingWasm}
                            onClick={() => handleBuildWasm(wasmTarget)}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5"
                        >
                            {isCompilingWasm ? (
                                <>
                                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                    <span>Building WASM...</span>
                                </>
                            ) : (
                                <span>{wasmPreviewUrl ? "Rebuild WASM Preview" : "Build WASM Preview"}</span>
                            )}
                        </button>
                    </div>

                    {wasmError && (
                        <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-700/60 text-rose-200 text-[11px] flex items-start justify-between gap-2">
                            <span className="min-w-0 break-words">{wasmError}</span>
                            <DocsLinkButton
                                url={DOCS_URLS.troubleshootingWasm}
                                tooltip="Troubleshoot missing wasm32-unknown-unknown target or build errors"
                                compact
                            />
                        </div>
                    )}

                    {wasmPreviewUrl && (
                        <div className="p-3.5 rounded-lg bg-zinc-950/80 border border-emerald-800/50 space-y-3">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                    <span className="font-mono text-[11px] text-emerald-300">
                                        {wasmPreviewUrl}
                                    </span>
                                </div>
                                {wasmBuildMeta && (
                                    <span className="text-[10px] font-mono text-zinc-400">
                                        {wasmBuildMeta.buildTimeMs ?? 0}ms
                                        {wasmBuildMeta.wasmSizeBytes
                                            ? ` • ${(wasmBuildMeta.wasmSizeBytes / 1024).toFixed(1)} KB`
                                            : ""}
                                        {wasmBuildMeta.cspRefreshed ? " • CSP Synced" : ""}
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsNativePreview(true);
                                        setIsSharePreviewOpen(false);
                                    }}
                                    className="px-2.5 py-2 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-200 text-[11px] font-medium"
                                >
                                    Embed in Canvas
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        sendOpenWasmPreviewExternal(wasmPreviewUrl, "external")
                                    }
                                    className="px-2.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium"
                                >
                                    Open in Browser
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyUrl}
                                    className="px-2.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium"
                                >
                                    {copiedUrl ? "Copied URL!" : "Copy Local URL"}
                                </button>
                            </div>

                            <div className="flex items-center justify-between pt-1">
                                <button
                                    type="button"
                                    onClick={() =>
                                        sendOpenWasmPreviewExternal(wasmPreviewUrl, "simple_browser")
                                    }
                                    className="text-[11px] text-sky-400 hover:text-sky-300 underline"
                                >
                                    Open in VS Code Simple Browser
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="p-3.5 rounded-lg bg-zinc-950/60 border border-zinc-800 space-y-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            Export Standalone Static Web Bundle
                        </div>
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={bundleOutputDir}
                                onChange={(e) => setBundleOutputDir(e.target.value)}
                                placeholder="wasm-bundle"
                                className="flex-1 h-7 px-2.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[11px] text-zinc-200 outline-none focus:border-blue-500"
                            />
                            <button
                                type="button"
                                disabled={!document || isExportingBundle}
                                onClick={() => {
                                    setIsExportingBundle(true);
                                    sendExportWasmWebBundle(bundleOutputDir, wasmTarget);
                                }}
                                className="h-7 px-3 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-zinc-200 text-[11px] font-medium"
                            >
                                {isExportingBundle ? "Exporting..." : "Export Web Bundle"}
                            </button>
                        </div>

                        {wasmBundleExportResult && (
                            <div
                                className={`p-2 rounded border text-[10px] font-mono ${
                                    wasmBundleExportResult.success
                                        ? "bg-emerald-950/40 border-emerald-700/60 text-emerald-300"
                                        : "bg-rose-950/40 border-rose-700/60 text-rose-300"
                                }`}
                            >
                                {wasmBundleExportResult.success
                                    ? `Exported index.html, wasm_runner.js, app.wasm -> ${wasmBundleExportResult.outputDir}`
                                    : wasmBundleExportResult.error}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
