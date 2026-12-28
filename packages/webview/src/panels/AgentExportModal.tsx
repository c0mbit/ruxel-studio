import { FC, useMemo, useState } from "react";
import { serializeRuxDocument } from "@ruxel/shared-types";
import { useEditorStore } from "../state/editorStore";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import {
    buildClientAgentFeedbackPrompt,
    buildClientWireframePreviewJson,
    estimateTokenCount,
    getActiveAnnotations,
} from "../utils/agentExport";
import { copyTextWithFallback } from "../utils/clipboard";

export const AgentExportModal: FC = () => {
    const isOpen = useEditorStore((state) => state.isAgentExportOpen);
    const setIsOpen = useEditorStore((state) => state.setIsAgentExportOpen);
    const document = useEditorStore((state) => state.document);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const daemonStatus = useEditorStore((state) => state.daemonStatus);
    const setUiNotice = useEditorStore((state) => state.setUiNotice);
    const lastExport = useEditorStore((state) => state.lastAgentWireframeExport);

    const { sendExportAgentWireframe, sendCopyAgentFeedbackPrompt } = useExtensionIpc();

    const [includeSnapshot, setIncludeSnapshot] = useState(true);
    const [outputPath, setOutputPath] = useState(".ruxel-agent-wireframe.json");

    const previewJson = useMemo(() => {
        if (!document) return "";
        return buildClientWireframePreviewJson(document, targetFramework);
    }, [document, targetFramework]);

    const tokenEstimate = useMemo(() => estimateTokenCount(previewJson), [previewJson]);
    const activePinCount = document ? getActiveAnnotations(document).length : 0;

    if (!isOpen || !document) {
        return null;
    }

    const serializedDoc = serializeRuxDocument(document);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            role="dialog"
            aria-label="Export AI Agent Wireframe"
            onClick={() => setIsOpen(false)}
        >
            <div
                className="w-full max-w-2xl max-h-[85vh] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <header className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <span className="text-base">🤖</span>
                        <div>
                            <h2 className="text-sm font-semibold text-zinc-100">
                                Agent-Readable Wireframe &amp; Design System Export
                            </h2>
                            <p className="text-[11px] text-zinc-400">
                                Compact deterministic JSON tree, active states, tokens, and optional SVG snapshot
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsOpen(false)}
                        className="text-zinc-400 hover:text-zinc-100 px-2 py-1 text-sm"
                        aria-label="Close Agent Export modal"
                    >
                        ×
                    </button>
                </header>

                <div className="p-4 flex-1 overflow-y-auto space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono text-[10px]">
                                ~{tokenEstimate} tokens
                            </span>
                            <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono text-[10px]">
                                {targetFramework}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-amber-300 font-mono text-[10px]">
                                {activePinCount} active pin(s)
                            </span>
                        </div>
                        <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeSnapshot}
                                onChange={(e) => setIncludeSnapshot(e.target.checked)}
                                className="rounded border-zinc-600 bg-zinc-950"
                            />
                            <span>Include SVG snapshot file</span>
                        </label>
                    </div>

                    <div className="space-y-1">
                        <label className="block text-[11px] text-zinc-400">
                            Workspace output file path
                        </label>
                        <input
                            type="text"
                            value={outputPath}
                            onChange={(e) => setOutputPath(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 font-mono text-xs focus:outline-none focus:border-blue-500"
                        />
                    </div>

                    <div className="space-y-1">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] text-zinc-400">
                                Preview JSON Payload
                            </span>
                            {lastExport && (
                                <span
                                    className={`text-[10px] font-mono ${
                                        lastExport.success ? "text-emerald-400" : "text-rose-400"
                                    }`}
                                >
                                    {lastExport.success
                                        ? lastExport.filePath
                                            ? `Saved: ${lastExport.filePath}`
                                            : "Copied to clipboard"
                                        : lastExport.error}
                                </span>
                            )}
                        </div>
                        <pre className="w-full max-h-72 overflow-auto p-3 rounded bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-emerald-300/90 leading-relaxed">
                            {previewJson}
                        </pre>
                    </div>
                </div>

                <footer className="px-4 py-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-zinc-950/60">
                    <button
                        type="button"
                        disabled={activePinCount === 0}
                        onClick={() => {
                            if (daemonStatus === "connected") {
                                sendCopyAgentFeedbackPrompt(serializedDoc, targetFramework);
                                return;
                            }
                            const prompt = buildClientAgentFeedbackPrompt(document, targetFramework);
                            void copyTextWithFallback(prompt).then(() => {
                                setUiNotice({
                                    type: "success",
                                    message: `Copied agent prompt with ${activePinCount} feedback pin(s).`,
                                });
                            });
                        }}
                        className="px-3 py-1.5 rounded bg-amber-600/20 hover:bg-amber-600/35 disabled:opacity-40 disabled:cursor-not-allowed border border-amber-500/40 text-amber-300 text-xs font-medium transition-colors"
                    >
                        Copy Agent Prompt ({activePinCount} pins)
                    </button>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() =>
                                sendExportAgentWireframe(
                                    serializedDoc,
                                    "file",
                                    includeSnapshot,
                                    targetFramework,
                                    outputPath.trim() || undefined
                                )
                            }
                            className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
                        >
                            Write to Workspace File
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (daemonStatus === "connected") {
                                    sendExportAgentWireframe(
                                        serializedDoc,
                                        "clipboard",
                                        false,
                                        targetFramework
                                    );
                                    return;
                                }
                                void copyTextWithFallback(previewJson).then(() => {
                                    setUiNotice({
                                        type: "success",
                                        message: "Copied AI agent wireframe context to clipboard.",
                                    });
                                });
                            }}
                            className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium transition-colors"
                        >
                            Copy for AI Agent
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
};
