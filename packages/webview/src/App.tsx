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
import { useEditorStore } from "./state/editorStore";
import { removeChild, duplicateNode } from "./utils/treeTraversal";
import { collectAllIds } from "./utils/widgetFactory";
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

    const handleHistoryChange = useCallback(() => {
        const currentText = useEditorStore.getState().rawText;
        sendDocumentChange(currentText, "History Rollback");
    }, [sendDocumentChange]);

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

    useKeyboardShortcuts({
        onUndo: handleHistoryChange,
        onRedo: handleHistoryChange,
        onSave: sendRequestSave,
        onDelete: handleDeleteSelected,
        onDuplicate: handleDuplicateSelected,
    });

    return (
        <div className="w-screen h-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden select-none">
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

            <BottomBar
                onSwitchMode={sendSwitchViewMode}
                onSelectNode={sendSelectNode}
                onUndo={handleHistoryChange}
                onRedo={handleHistoryChange}
            />

            <ThemeEditor
                isOpen={isThemeEditorOpen}
                onClose={() => setIsThemeEditorOpen(false)}
                onDocumentChange={sendDocumentChange}
            />

            <FigmaImportModal
                isOpen={isFigmaImportOpen}
                onClose={() => setIsFigmaImportOpen(false)}
                onImport={(token, url, nodeId, figmaJson) => {
                    sendImportFigma(token, url, nodeId, figmaJson);
                }}
            />

            <MultiplayerModal />
            <SavePresetModal />
            <FrameworkSyncModal />
            <ValidationDrawer />
            <AiPromptModal onDocumentChange={sendDocumentChange} />
            <SharePreviewModal />
        </div>
    );
};

export default App;
