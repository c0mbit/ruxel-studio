import { FC, useEffect, useRef, useState } from "react";
import { DOCS_URLS } from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { applyAiGenerationToDocument } from "../utils/aiCanvasMerge";

interface AiPromptModalProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

const STARTER_PROMPTS: readonly string[] = [
    "Create a sleek dark analytics KPI card row with 3 metric cards and a Refresh button",
    "Build a user login form with email input, password input, remember me checkbox, and Sign In button",
    "Design a settings sidebar navigation panel with profile header and Save Preferences action",
];

export const AiPromptModal: FC<AiPromptModalProps> = ({ onDocumentChange }) => {
    const isAiPromptOpen = useEditorStore((state) => state.isAiPromptOpen);
    const setIsAiPromptOpen = useEditorStore((state) => state.setIsAiPromptOpen);
    const aiGenerationState = useEditorStore((state) => state.aiGenerationState);
    const setAiGenerationState = useEditorStore((state) => state.setAiGenerationState);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const targetFramework = useEditorStore((state) => state.targetFramework);
    const document = useEditorStore((state) => state.document);

    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);
    const {
        sendGenerateUiFromPrompt,
        sendCancelAiGeneration,
        sendOpenAiKeySettings,
        sendOpenAiExtensionSettings,
    } = useExtensionIpc();

    const [prompt, setPrompt] = useState("");
    const [mode, setMode] = useState<"insert" | "replace">("insert");
    const lastAppliedRequestIdRef = useRef<string | null>(null);

    useEffect(() => {
        if (!isAiPromptOpen) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                if (aiGenerationState.isLoading && aiGenerationState.requestId) {
                    sendCancelAiGeneration(aiGenerationState.requestId);
                }
                setIsAiPromptOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [
        isAiPromptOpen,
        aiGenerationState.isLoading,
        aiGenerationState.requestId,
        sendCancelAiGeneration,
        setIsAiPromptOpen,
    ]);

    useEffect(() => {
        const res = aiGenerationState.lastResult;
        if (!res || !res.success || !isAiPromptOpen) {
            return;
        }
        if (lastAppliedRequestIdRef.current === res.requestId) {
            return;
        }
        lastAppliedRequestIdRef.current = res.requestId;

        executeDocumentMutation(
            `AI Generate UI (${res.mode})`,
            (doc) => applyAiGenerationToDocument(doc, res)
        );
        setAiGenerationState({
            isLoading: false,
            requestId: null,
            error: null,
            lastResult: null,
        });
        setIsAiPromptOpen(false);
    }, [
        aiGenerationState.lastResult,
        isAiPromptOpen,
        executeDocumentMutation,
        setAiGenerationState,
        setIsAiPromptOpen,
    ]);

    if (!isAiPromptOpen) {
        return null;
    }

    const handleSubmit = () => {
        if (!prompt.trim() || aiGenerationState.isLoading) {
            return;
        }
        sendGenerateUiFromPrompt(
            prompt.trim(),
            mode,
            mode === "insert" ? selectedNodeId ?? document?.root.id : undefined,
            targetFramework
        );
    };

    const handleCancel = () => {
        if (aiGenerationState.isLoading && aiGenerationState.requestId) {
            sendCancelAiGeneration(aiGenerationState.requestId);
        }
        setIsAiPromptOpen(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-[620px] bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl overflow-hidden text-xs font-sans">
                <header className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/70">
                    <div className="flex items-center gap-2.5">
                        <span className="text-base">✨</span>
                        <div>
                            <h2 className="text-sm font-semibold text-zinc-100">
                                AI Prompt-to-Canvas
                            </h2>
                            <p className="text-[11px] text-zinc-400">
                                Runs securely via VS Code Extension Host using SecretStorage keys or local Ollama/llama.cpp.
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <DocsLinkButton
                            url={DOCS_URLS.workflowAiUi}
                            tooltip="Open AI Prompt-to-Canvas documentation in browser"
                        />
                        <button
                            type="button"
                            onClick={sendOpenAiExtensionSettings}
                            title="Open Ruxel AI provider, endpoint, and model settings"
                            className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-[11px]"
                        >
                            AI Settings
                        </button>
                        <button
                            type="button"
                            onClick={sendOpenAiKeySettings}
                            title="Store or clear AI provider API key in VS Code SecretStorage"
                            className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-[11px]"
                        >
                            Set API Key
                        </button>
                        <button
                            type="button"
                            onClick={handleCancel}
                            aria-label="Close AI Prompt modal"
                            title="Close (Escape)"
                            className="p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded-lg"
                        >
                            ✕
                        </button>
                    </div>
                </header>

                <div className="p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="inline-flex rounded-lg bg-zinc-950 p-1 border border-zinc-800">
                            <button
                                type="button"
                                onClick={() => setMode("insert")}
                                className={`px-3 py-1 rounded text-[11px] font-medium transition-colors ${
                                    mode === "insert"
                                        ? "bg-blue-600 text-white"
                                        : "text-zinc-400 hover:text-zinc-200"
                                }`}
                            >
                                Insert into #{selectedNodeId ?? document?.root.id ?? "root"}
                            </button>
                            <button
                                type="button"
                                onClick={() => setMode("replace")}
                                className={`px-3 py-1 rounded text-[11px] font-medium transition-colors ${
                                    mode === "replace"
                                        ? "bg-amber-600 text-white"
                                        : "text-zinc-400 hover:text-zinc-200"
                                }`}
                            >
                                Replace Entire Canvas
                            </button>
                        </div>

                        <span className="font-mono text-[10px] text-zinc-500 uppercase">
                            Target: {targetFramework}
                        </span>
                    </div>

                    <textarea
                        rows={4}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                e.preventDefault();
                                handleSubmit();
                            }
                        }}
                        placeholder="Describe the UI layout, widgets, labels, and actions to generate..."
                        className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 focus:border-blue-500 outline-none text-xs text-zinc-100 resize-none"
                    />

                    <div className="space-y-1.5">
                        <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold">
                            Quick Prompts
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            {STARTER_PROMPTS.map((sample) => (
                                <button
                                    key={sample}
                                    type="button"
                                    onClick={() => setPrompt(sample)}
                                    className="px-2 py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-[10px] text-zinc-400 hover:text-zinc-200 text-left truncate max-w-full"
                                >
                                    {sample}
                                </button>
                            ))}
                        </div>
                    </div>

                    {aiGenerationState.error && (
                        <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-700/60 text-rose-200 text-[11px] flex items-start justify-between gap-2">
                            <span>{aiGenerationState.error}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={sendOpenAiExtensionSettings}
                                    className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[10px]"
                                >
                                    AI Settings
                                </button>
                                <button
                                    type="button"
                                    onClick={sendOpenAiKeySettings}
                                    title="Store or update your AI provider API key securely"
                                    className="px-2 py-0.5 rounded bg-rose-900/60 hover:bg-rose-800 text-rose-100 text-[10px]"
                                >
                                    Configure Key
                                </button>
                                <DocsLinkButton
                                    url={DOCS_URLS.troubleshootingAi}
                                    tooltip="Troubleshoot AI provider and local endpoint setup"
                                    compact
                                />
                            </div>
                        </div>
                    )}
                </div>

                <footer className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between">
                    <span className="text-[10px] text-zinc-500 font-mono">
                        Ctrl+Enter to generate • Full Undo/Redo enabled
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handleCancel}
                            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs"
                        >
                            {aiGenerationState.isLoading ? "Abort" : "Cancel"}
                        </button>
                        <button
                            type="button"
                            disabled={!prompt.trim() || aiGenerationState.isLoading}
                            onClick={handleSubmit}
                            className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5"
                        >
                            {aiGenerationState.isLoading ? (
                                <>
                                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                    <span>Generating...</span>
                                </>
                            ) : (
                                <span>Generate UI</span>
                            )}
                        </button>
                    </div>
                </footer>
            </div>
        </div>
    );
};
