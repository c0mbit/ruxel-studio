import { FC, useCallback, useEffect } from "react";
import { BottomBar } from "./components/BottomBar";
import { SceneBuilderView } from "./components/SceneBuilderView";
import { TextViewer } from "./components/TextViewer";
import { ThemeEditor } from "./panels/ThemeEditor";
import { FigmaImportModal } from "./panels/FigmaImportModal";
import { MultiplayerModal } from "./panels/MultiplayerModal";
import { SavePresetModal } from "./panels/SavePresetModal";
import { FrameworkSyncModal } from "./panels/FrameworkSyncModal";
import { ValidationDrawer } from "./panels/ValidationDrawer";
import { AiPromptModal } from "./panels/AiPromptModal";
import { SharePreviewModal } from "./panels/SharePreviewModal";
import { useExtensionIpc } from "./hooks/useExtensionIpc";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useDocumentMutation } from "./hooks/useDocumentMutation";
import { setRemoteDocumentSyncHandler, useEditorStore } from "./state/editorStore";
import {
    cloneNodeWithNewIds,
    duplicateNode,
    findNodeById,
    findParentNode,
    insertChild,
    removeChild,
} from "./utils/treeTraversal";
import { isContainerWidget, collectAllIds } from "./utils/widgetFactory";
import { sharedCrdtBridge, useCrdtStore } from "./state/crdtStore";
import { shouldDispatchCrdtDelta, uint8ArrayToBase64 } from "./crdt/crdtBridge";

export const App: FC = () => {
    const viewMode = useEditorStore((state) => state.viewMode);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);
    const isThemeEditorOpen = useEditorStore((state) => state.isThemeEditorOpen);
    const setIsThemeEditorOpen = useEditorStore((state) => state.setIsThemeEditorOpen);
    const isFigmaImportOpen = useEditorStore((state) => state.isFigmaImportOpen);
    const setIsFigmaImportOpen = useEditorStore((state) => state.setIsFigmaImportOpen);
    const uiNotice = useEditorStore((state) => state.uiNotice);
    const setUiNotice = useEditorStore((state) => state.setUiNotice);
    const setClipboardNode = useEditorStore((state) => state.setClipboardNode);

    const {
        sendDocumentChange,
        sendCrdtDelta,
        sendSelectNode,
        sendValidateRequest,
        sendSwitchViewMode,
        sendRequestSave,
        sendImportFigma,
    } = useExtensionIpc();

    useEffect(() => {
        setRemoteDocumentSyncHandler(sendDocumentChange);
        return () => {
            setRemoteDocumentSyncHandler(null);
        };
    }, [sendDocumentChange]);

    useEffect(() => {
        if (!uiNotice) {
            return;
        }
        const timer = setTimeout(() => {
            setUiNotice(null);
        }, 4000);
        return () => clearTimeout(timer);
    }, [uiNotice, setUiNotice]);

    useEffect(() => {
        const unsubscribe = sharedCrdtBridge.onLocalDelta((delta, stateVector) => {
            if (!shouldDispatchCrdtDelta(useCrdtStore.getState().connectionStatus)) {
                return;
            }
            const deltaBase64 = uint8ArrayToBase64(delta);
            const svBase64 = uint8ArrayToBase64(stateVector);
            sendCrdtDelta(deltaBase64, svBase64, "CRDT Local Mutation");
        });
        return unsubscribe;
    }, [sendCrdtDelta]);

    const { executeNodeMutation } = useDocumentMutation(sendDocumentChange);

    const handleDeleteSelected = useCallback(() => {
        const doc = useEditorStore.getState().document;
        if (!doc || !selectedNodeId || selectedNodeId === doc.root.id) {
            return;
        }

        executeNodeMutation(`Delete ${selectedNodeId}`, (root) =>
            removeChild(root, selectedNodeId)
        );
        setSelectedNodeId(doc.root.id);
    }, [selectedNodeId, executeNodeMutation, setSelectedNodeId]);

    const handleDuplicateSelected = useCallback(() => {
        const doc = useEditorStore.getState().document;
        if (!doc || !selectedNodeId || selectedNodeId === doc.root.id) {
            return;
        }

        const allIds = collectAllIds(doc.root);
        executeNodeMutation(`Duplicate ${selectedNodeId}`, (root) =>
            duplicateNode(root, selectedNodeId, allIds)
        );
    }, [selectedNodeId, executeNodeMutation]);

    const handleCopySelected = useCallback(() => {
        const doc = useEditorStore.getState().document;
        if (!doc || !selectedNodeId || selectedNodeId === doc.root.id) {
            return;
        }
        const targetNode = findNodeById(doc.root, selectedNodeId);
        if (targetNode) {
            setClipboardNode(JSON.parse(JSON.stringify(targetNode)));
            setUiNotice({ type: "info", message: `Copied ${targetNode.id}` });
        }
    }, [selectedNodeId, setClipboardNode, setUiNotice]);

    const handlePasteSelected = useCallback(() => {
        const state = useEditorStore.getState();
        const doc = state.document;
        const clip = state.clipboardNode;
        if (!doc || !clip) {
            return;
        }
        const allIds = collectAllIds(doc.root);
        const cloned = cloneNodeWithNewIds(JSON.parse(JSON.stringify(clip)), allIds);
        const selected = state.selectedNodeId ? findNodeById(doc.root, state.selectedNodeId) : null;
        let targetParentId = doc.root.id;
        if (selected && isContainerWidget(selected.widget_type)) {
            targetParentId = selected.id;
        } else if (selected) {
            const parent = findParentNode(doc.root, selected.id);
            if (parent) {
                targetParentId = parent.id;
            }
        }
        executeNodeMutation(`Paste ${cloned.id}`, (root) =>
            insertChild(root, targetParentId, cloned)
        );
        setSelectedNodeId(cloned.id);
    }, [executeNodeMutation, setSelectedNodeId]);

    useKeyboardShortcuts({
        onSave: sendRequestSave,
        onDelete: handleDeleteSelected,
        onDuplicate: handleDuplicateSelected,
        onCopy: handleCopySelected,
        onPaste: handlePasteSelected,
    });

    return (
        <div className="w-screen h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden select-none relative">
            <div className="flex-1 flex overflow-hidden">
                {viewMode === "scene_builder" ? (
                    <SceneBuilderView
                        onSelectNode={sendSelectNode}
                        onDocumentChange={sendDocumentChange}
                    />
                ) : (
                    <TextViewer
                        onDocumentChange={sendDocumentChange}
                        onValidateRequest={sendValidateRequest}
                        onRequestSave={sendRequestSave}
                    />
                )}
            </div>

            {uiNotice && (
                <div
                    role="status"
                    className={`fixed bottom-9 right-4 z-50 px-3 py-1.5 rounded-lg border text-xs shadow-xl flex items-center gap-2 ${
                        uiNotice.type === "error"
                            ? "bg-rose-950/95 border-rose-700 text-rose-200"
                            : uiNotice.type === "success"
                            ? "bg-emerald-950/95 border-emerald-700 text-emerald-200"
                            : "bg-zinc-900/95 border-zinc-700 text-zinc-200"
                    }`}
                >
                    <span>{uiNotice.message}</span>
                    <button
                        type="button"
                        onClick={() => setUiNotice(null)}
                        className="text-zinc-400 hover:text-zinc-100 ml-1"
                        aria-label="Dismiss notification"
                    >
                        ×
                    </button>
                </div>
            )}

            <BottomBar
                onSwitchMode={sendSwitchViewMode}
                onSelectNode={sendSelectNode}
            />

            <ThemeEditor
                isOpen={isThemeEditorOpen}
                onClose={() => setIsThemeEditorOpen(false)}
                onDocumentChange={sendDocumentChange}
            />

            <FigmaImportModal
                isOpen={isFigmaImportOpen}
                onClose={() => setIsFigmaImportOpen(false)}
                onDocumentChange={sendDocumentChange}
                onImport={(token, url, nodeId, figmaJson) => {
                    sendImportFigma(token, url, nodeId, figmaJson);
                }}
            />

            <MultiplayerModal />
            <SavePresetModal />
            <FrameworkSyncModal />
            <ValidationDrawer onDocumentChange={sendDocumentChange} />
            <AiPromptModal onDocumentChange={sendDocumentChange} />
            <SharePreviewModal />
        </div>
    );
};

export default App;
