import { FC, useState } from "react";
import type { WidgetNode } from "@ruxel/shared-types";
import { useEditorStore } from "../state/editorStore";
import { usePresetStore } from "../state/presetStore";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { saveSelectionAsPrefab } from "../utils/prefabs";
import { findNodeById } from "../utils/treeTraversal";
import { getWidgetTypeLabel, getWidgetTypeIcon } from "../utils/widgetFactory";
import { PropertiesTab } from "./inspector/PropertiesTab";
import { LayoutTab } from "./inspector/LayoutTab";
import { CodeTab } from "./inspector/CodeTab";
import { EventFlowTab } from "./inspector/EventFlowTab";

type InspectorTabKey = "properties" | "layout" | "code" | "event_flow";

interface InspectorPanelProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

const TAB_DEFINITIONS: readonly {
    readonly key: InspectorTabKey;
    readonly label: string;
}[] = [
    { key: "properties", label: "Properties" },
    { key: "layout", label: "Layout" },
    { key: "code", label: "Code" },
    { key: "event_flow", label: "Event Flow" },
];

export const InspectorPanel: FC<InspectorPanelProps> = ({
    onDocumentChange,
}) => {
    const [activeTab, setActiveTab] = useState<InspectorTabKey>("properties");
    const [isPrefabPopoverOpen, setIsPrefabPopoverOpen] = useState(false);
    const [prefabNameInput, setPrefabNameInput] = useState("");
    const [prefabDescInput, setPrefabDescInput] = useState("");
    const [replaceWithInstance, setReplaceWithInstance] = useState(true);

    const document = useEditorStore((state) => state.document);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);
    const setActiveAnnotationWidgetId = useEditorStore(
        (state) => state.setActiveAnnotationWidgetId
    );
    const setIsSavePresetModalOpen = usePresetStore(
        (state) => state.setIsSavePresetModalOpen
    );
    const { sendJumpToCode } = useExtensionIpc();
    const { executeDocumentMutation } = useDocumentMutation(onDocumentChange);

    const selectedNode: WidgetNode | null =
        document && selectedNodeId
            ? findNodeById(document.root, selectedNodeId)
            : null;

    return (
        <div className="flex flex-col h-full bg-zinc-900 overflow-hidden">
            <header className="shrink-0 border-b border-zinc-800">
                {selectedNode ? (
                    <div className="px-3 py-1.5 flex items-center gap-2">
                        <span className="text-sm leading-none">
                            {getWidgetTypeIcon(selectedNode.widget_type)}
                        </span>
                        <span className="text-xs font-medium text-zinc-200 truncate">
                            {getWidgetTypeLabel(selectedNode.widget_type)}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 truncate">
                            #{selectedNode.id}
                        </span>
                        <div className="ml-auto flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => sendJumpToCode(selectedNode.id)}
                                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-blue-900/60 text-zinc-300 hover:text-blue-300 text-[10px] transition-colors"
                                title="Jump to widget definition in code"
                            >
                                <svg
                                    className="w-3 h-3"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
                                    />
                                </svg>
                                <span>Code</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveAnnotationWidgetId(selectedNode.id)}
                                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-amber-900/60 text-zinc-300 hover:text-amber-300 text-[10px] transition-colors"
                                title="Attach an AI review feedback pin to this widget"
                            >
                                <span>📌</span>
                                <span>Pin</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setPrefabNameInput(
                                        selectedNode.id
                                            .replace(/_/g, " ")
                                            .replace(/\b\w/g, (c) => c.toUpperCase())
                                    );
                                    setIsPrefabPopoverOpen((prev) => !prev);
                                }}
                                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-indigo-900/60 text-zinc-300 hover:text-indigo-200 text-[10px] transition-colors"
                                title="Save selected subtree as a reusable Prefab component"
                            >
                                <span>🧩</span>
                                <span>Prefab</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsSavePresetModalOpen(true)}
                                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[10px] transition-colors"
                                title="Save this widget as a team cloud preset"
                            >
                                <span>☁️</span>
                                <span>Preset</span>
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className="px-3 py-1.5">
                        <span className="text-xs text-zinc-500 italic">
                            No selection
                        </span>
                    </div>
                )}

                {isPrefabPopoverOpen && selectedNode && (
                    <div className="mx-1.5 mb-1.5 p-2 rounded bg-zinc-950 border border-indigo-500/50 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between text-indigo-300 font-medium">
                            <span>Save as Reusable Prefab</span>
                            <button
                                type="button"
                                onClick={() => setIsPrefabPopoverOpen(false)}
                                className="text-zinc-400 hover:text-zinc-100"
                            >
                                ×
                            </button>
                        </div>
                        <input
                            type="text"
                            value={prefabNameInput}
                            onChange={(e) => setPrefabNameInput(e.target.value)}
                            placeholder="Component name (e.g. MetricCard)"
                            className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-100 text-[11px] focus:outline-none focus:border-indigo-500"
                        />
                        <input
                            type="text"
                            value={prefabDescInput}
                            onChange={(e) => setPrefabDescInput(e.target.value)}
                            placeholder="Optional description"
                            className="w-full px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-[11px] focus:outline-none focus:border-indigo-500"
                        />
                        <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer text-[10px]">
                            <input
                                type="checkbox"
                                checked={replaceWithInstance}
                                onChange={(e) => setReplaceWithInstance(e.target.checked)}
                            />
                            <span>Replace selection with instance call</span>
                        </label>
                        <button
                            type="button"
                            onClick={() => {
                                if (!document) return;
                                const saved = saveSelectionAsPrefab(
                                    document,
                                    selectedNode.id,
                                    prefabNameInput || selectedNode.id,
                                    {
                                        description: prefabDescInput,
                                        replaceWithInstance,
                                    }
                                );
                                executeDocumentMutation(
                                    `Save prefab ${saved.prefabName}`,
                                    () => saved.doc
                                );
                                if (saved.instanceId) {
                                    setSelectedNodeId(saved.instanceId);
                                }
                                setPrefabDescInput("");
                                setIsPrefabPopoverOpen(false);
                            }}
                            className="w-full py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-[11px]"
                        >
                            Save Prefab
                        </button>
                    </div>
                )}

                <div className="flex bg-zinc-950/50 mx-1.5 mb-1.5 rounded border border-zinc-800 overflow-hidden">
                    {TAB_DEFINITIONS.map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => setActiveTab(tab.key)}
                            className={`flex-1 px-2 py-1 text-[11px] font-medium transition-colors ${
                                activeTab === tab.key
                                    ? "bg-blue-600/20 text-blue-400 border-b-2 border-blue-500"
                                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </header>

            <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700">
                {activeTab === "properties" && (
                    <PropertiesTab onDocumentChange={onDocumentChange} />
                )}
                {activeTab === "layout" && (
                    <LayoutTab onDocumentChange={onDocumentChange} />
                )}
                {activeTab === "code" && (
                    <CodeTab onDocumentChange={onDocumentChange} />
                )}
                {activeTab === "event_flow" && (
                    <EventFlowTab onDocumentChange={onDocumentChange} />
                )}
            </div>
        </div>
    );
};
