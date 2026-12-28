import type { CreateTeamPresetRequest, TeamPreset } from "./crdt";
import type { RuxDocument } from "./document";
import type { TargetFramework } from "./metadata";
import type { WidgetNode } from "./widget";

export interface DaemonValidationError {
    readonly message: string;
    readonly code: string;
    readonly line?: number;
    readonly column?: number;
    readonly nodeId?: string;
}

export interface DaemonValidationResult {
    readonly valid: boolean;
    readonly errors: readonly DaemonValidationError[];
    readonly document?: RuxDocument;
}

export type DaemonStatus = "connected" | "disconnected" | "validating" | "error";

export type DocumentLoadStatus = "loading" | "empty" | "loaded" | "syntax_error";

export type ViewMode = "scene_builder" | "text";

export interface BreadcrumbItem {
    readonly id: string;
    readonly widgetType: string;
    readonly name?: string;
}

export interface NodePatch {
    readonly nodeId: string;
    readonly path: readonly string[];
    readonly value: unknown;
}

export interface CodegenDiagnostic {
    readonly level: string;
    readonly message: string;
    readonly widget_id?: string;
}

export type TargetLanguage = "rust" | "go" | "python";

export { TargetFramework };

export interface GeneratedFile {
    readonly filename: string;
    readonly content: string;
    readonly file_type: string;
}

export interface DaemonCodegenParams {
    readonly content: string;
    readonly existing_controller?: string;
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
}

export interface DaemonCodegenResult {
    readonly ui_generated_code: string;
    readonly controller_code: string;
    readonly ui_generated_filename?: string;
    readonly controller_filename?: string;
    readonly auxiliary_files?: readonly GeneratedFile[];
    readonly diagnostics: readonly CodegenDiagnostic[];
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
    readonly framework_version?: string;
}

export type SyncMode = "auto-apply" | "review-diff";

export interface ProposedFileDiff {
    readonly path: string;
    readonly relative_path: string;
    readonly original_content: string;
    readonly proposed_content: string;
    readonly has_changes: boolean;
    readonly unified_diff: string;
}

export interface DaemonPreviewExportDiffParams {
    readonly content: string;
    readonly output_dir: string;
    readonly rux_path?: string;
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
}

export interface DaemonPreviewExportDiffResult {
    readonly files: readonly ProposedFileDiff[];
    readonly has_any_changes: boolean;
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
    readonly framework_version?: string;
}

export interface DaemonExportAgentWireframeParams {
    readonly content: string;
    readonly target_framework?: TargetFramework;
}

export interface DaemonExportAgentWireframeResult {
    readonly json: string;
    readonly compact_markdown: string;
    readonly svg_snapshot: string;
    readonly token_count_estimate: number;
}

export interface DaemonBuildAgentFeedbackPromptParams {
    readonly content: string;
    readonly source_dir?: string;
    readonly rux_path?: string;
    readonly target_framework?: TargetFramework;
}

export interface DaemonBuildAgentFeedbackPromptResult {
    readonly pin_count: number;
    readonly prompt: string;
    readonly pins: readonly {
        readonly index: number;
        readonly id: string;
        readonly widget_id: string;
        readonly note: string;
        readonly category?: string;
        readonly source_file?: string;
        readonly line?: number;
        readonly widget_type?: string;
    }[];
}

export interface DaemonExportCodeParams {
    readonly content: string;
    readonly output_dir: string;
    readonly rux_path?: string;
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
}

export interface DaemonExportCodeResult {
    readonly ui_generated_path: string;
    readonly controller_path: string;
    readonly auxiliary_paths?: readonly string[];
    readonly diagnostics: readonly CodegenDiagnostic[];
    readonly target_language?: TargetLanguage;
    readonly target_framework?: TargetFramework;
    readonly framework_version?: string;
}

export interface FrameworkSyncItem {
    readonly id: string;
    readonly name: string;
    readonly repo: string;
    readonly current_version: string;
    readonly target_crate: string;
    readonly status: string;
    readonly last_checked: string;
}

export interface AutopatchReport {
    readonly framework_id: string;
    readonly from_version: string;
    readonly to_version: string;
    readonly timestamp: string;
    readonly status: string;
    readonly attempts: number;
    readonly error_message?: string;
}

export interface DaemonFrameworkSyncStatusResult {
    readonly frameworks: readonly FrameworkSyncItem[];
    readonly last_sync: string;
    readonly recent_reports: readonly AutopatchReport[];
}

export interface ResolvedAssetItem {
    readonly originalPath: string;
    readonly webviewUri: string;
    readonly exists: boolean;
}

export type ResolvedAssetMap = Readonly<Record<string, ResolvedAssetItem>>;

export interface BindingCompletionItem {
    readonly label: string;
    readonly insertText: string;
    readonly detail?: string;
    readonly kind: "field" | "method" | "struct" | "variable";
    readonly source: "lsp" | "fallback";
}

export type HotReloadStatus = "idle" | "compiling" | "running" | "error";

export interface HotReloadStatePayload {
    readonly enabled: boolean;
    readonly status: HotReloadStatus;
    readonly message?: string;
    readonly errorOutput?: string;
    readonly timestamp: number;
}

export type SyncServerState = "stopped" | "starting" | "running" | "error";

export interface SyncServerStatusPayload {
    readonly state: SyncServerState;
    readonly url: string;
    readonly pid?: number;
    readonly error?: string;
}

export type ExtensionToWebviewMessage =
    | {
          readonly type: "DOCUMENT_INIT";
          readonly uri: string;
          readonly document: RuxDocument | null;
          readonly rawText: string;
          readonly isDirty: boolean;
          readonly isReadOnly: boolean;
          readonly documentStatus?: DocumentLoadStatus;
          readonly parseError?: string;
          readonly collaborationEnabled?: boolean;
          readonly defaultFramework?: TargetFramework;
          readonly syncMode?: SyncMode;
      }
    | {
          readonly type: "DOCUMENT_UPDATE";
          readonly rawText: string;
          readonly document: RuxDocument | null;
          readonly revision: number;
          readonly documentStatus?: DocumentLoadStatus;
          readonly parseError?: string;
      }
    | {
          readonly type: "CONFIG_UPDATE";
          readonly collaborationEnabled: boolean;
          readonly defaultFramework?: TargetFramework;
          readonly syncMode?: SyncMode;
      }
    | {
          readonly type: "VALIDATION_RESULT";
          readonly result: DaemonValidationResult;
      }
    | {
          readonly type: "DAEMON_STATUS";
          readonly status: DaemonStatus;
          readonly version?: string;
          readonly message?: string;
      }
    | {
          readonly type: "SELECT_NODE_EXTERNAL";
          readonly nodeId: string | null;
      }
    | {
          readonly type: "APPLY_PATCH_RESULT";
          readonly success: boolean;
          readonly error?: string;
      }
    | {
          readonly type: "GENERATE_CODE_RESULT";
          readonly result: DaemonCodegenResult;
      }
    | {
          readonly type: "EXPORT_CODE_RESULT";
          readonly result: DaemonExportCodeResult;
      }
    | {
          readonly type: "AST_UPDATED_FROM_CODE";
          readonly document: RuxDocument;
          readonly rawText: string;
          readonly changedFile: string;
          readonly timestamp: number;
          readonly patches?: readonly PropertyPatch[];
      }
    | {
          readonly type: "FIGMA_IMPORT_RESULT";
          readonly success: boolean;
          readonly result?: DaemonImportFigmaResult;
          readonly error?: string;
      }
    | {
          readonly type: "FIGMA_IMPORT_PROGRESS";
          readonly step: string;
          readonly progress: number;
      }
    | {
          readonly type: "WASM_PREVIEW_RESULT";
          readonly success: boolean;
          readonly previewUrl?: string;
          readonly wasmSizeBytes?: number;
          readonly buildTimeMs?: number;
          readonly log?: string;
          readonly error?: string;
          readonly targetFramework?: TargetFramework;
          readonly autoOpenPreview?: boolean;
          readonly cspRefreshed?: boolean;
      }
    | {
          readonly type: "IMPORT_ASSET_RESULT";
          readonly success: boolean;
          readonly result?: DaemonImportAssetResult;
          readonly error?: string;
      }
    | {
          readonly type: "FRAMEWORK_SYNC_STATUS_RESULT";
          readonly result: DaemonFrameworkSyncStatusResult;
      }
    | {
          readonly type: "SAVE_COMPLETE";
          readonly success: boolean;
      }
    | {
          readonly type: "CRDT_DELTA_UPDATE";
          readonly deltaBase64: string;
          readonly stateVectorBase64?: string;
          readonly revision?: number;
      }
    | {
          readonly type: "CRDT_SYNC_RESPONSE";
          readonly deltaBase64?: string;
          readonly stateVectorBase64: string;
      }
    | {
          readonly type: "ERROR";
          readonly code: string;
          readonly message: string;
      }
    | {
          readonly type: "ASSET_MAP_UPDATE";
          readonly assets: Record<string, ResolvedAssetItem>;
      }
    | {
          readonly type: "FETCH_PRESETS_RESULT";
          readonly requestId?: string;
          readonly success: boolean;
          readonly presets?: readonly TeamPreset[];
          readonly error?: string;
      }
    | {
          readonly type: "SAVE_PRESET_RESULT";
          readonly requestId?: string;
          readonly success: boolean;
          readonly preset?: TeamPreset;
          readonly error?: string;
      }
    | {
          readonly type: "DELETE_PRESET_RESULT";
          readonly requestId?: string;
          readonly success: boolean;
          readonly presetId: string;
          readonly error?: string;
      }
    | {
          readonly type: "JUMP_TO_CODE_RESULT";
          readonly nodeId: string;
          readonly found: boolean;
          readonly filePath?: string;
          readonly line?: number;
      }
    | {
          readonly type: "BINDING_COMPLETIONS_RESULT";
          readonly requestId: string;
          readonly prefix: string;
          readonly items: readonly BindingCompletionItem[];
          readonly source: "lsp" | "fallback" | "mixed";
      }
    | {
          readonly type: "HOT_RELOAD_STATUS";
          readonly payload: HotReloadStatePayload;
      }
    | {
          readonly type: "EXPORT_THEME_RESULT";
          readonly success: boolean;
          readonly filePath?: string;
          readonly filename?: string;
          readonly content?: string;
          readonly error?: string;
      }
    | {
          readonly type: "AI_UI_GENERATION_RESULT";
          readonly requestId: string;
          readonly success: boolean;
          readonly mode: "replace" | "insert";
          readonly targetParentId?: string;
          readonly document?: RuxDocument;
          readonly widgetNode?: WidgetNode;
          readonly provider?: string;
          readonly model?: string;
          readonly error?: string;
      }
    | {
          readonly type: "EXPORT_WASM_BUNDLE_RESULT";
          readonly success: boolean;
          readonly outputDir?: string;
          readonly files?: readonly string[];
          readonly error?: string;
      }
    | {
          readonly type: "SYNC_SERVER_STATUS";
          readonly state: SyncServerState;
          readonly url: string;
          readonly pid?: number;
          readonly error?: string;
      }
    | {
          readonly type: "DIFF_PREVIEW_PENDING";
          readonly previewId: string;
          readonly files: readonly ProposedFileDiff[];
          readonly outputDir: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "DIFF_PREVIEW_RESOLVED";
          readonly previewId: string;
          readonly applied: boolean;
          readonly message?: string;
      }
    | {
          readonly type: "EXPORT_AGENT_WIREFRAME_RESULT";
          readonly success: boolean;
          readonly destination: "clipboard" | "file";
          readonly filePath?: string;
          readonly snapshotPath?: string;
          readonly json?: string;
          readonly error?: string;
      }
    | {
          readonly type: "AGENT_FEEDBACK_PROMPT_RESULT";
          readonly success: boolean;
          readonly pinCount: number;
          readonly prompt?: string;
          readonly error?: string;
      }
    | {
          readonly type: "FIGMA_TOKENS_IMPORT_RESULT";
          readonly success: boolean;
          readonly document?: RuxDocument;
          readonly theme?: RuxDocument["theme"];
          readonly themeFile?: GeneratedFile;
          readonly themeFilePath?: string;
          readonly importedCounts?: FigmaTokenImportCounts;
          readonly warnings?: readonly string[];
          readonly error?: string;
      }
    | {
          readonly type: "SYNC_HISTORY_RESULT";
          readonly direction: "undo" | "redo";
          readonly applied: boolean;
          readonly summary?: string;
          readonly ruxContent?: string;
          readonly document?: RuxDocument;
          readonly restoredFiles: readonly string[];
          readonly canUndo: boolean;
          readonly canRedo: boolean;
          readonly error?: string;
      };

export type WebviewToExtensionMessage =
    | {
          readonly type: "READY";
      }
    | {
          readonly type: "RESOLVE_ASSETS_REQUEST";
          readonly paths: readonly string[];
      }
    | {
          readonly type: "GET_FRAMEWORK_SYNC_STATUS_REQUEST";
      }
    | {
          readonly type: "DOCUMENT_CHANGE";
          readonly rawText: string;
          readonly summary?: string;
      }
    | {
          readonly type: "CRDT_DELTA_CHANGE";
          readonly deltaBase64: string;
          readonly stateVectorBase64?: string;
          readonly summary?: string;
      }
    | {
          readonly type: "CRDT_SYNC_REQUEST";
          readonly stateVectorBase64?: string;
      }
    | {
          readonly type: "NODE_PATCH";
          readonly patch: NodePatch;
      }
    | {
          readonly type: "VALIDATE_REQUEST";
          readonly rawText: string;
      }
    | {
          readonly type: "SELECT_NODE";
          readonly nodeId: string | null;
      }
    | {
          readonly type: "SWITCH_VIEW_MODE";
          readonly mode: ViewMode;
      }
    | {
          readonly type: "REQUEST_SAVE";
          readonly rawText?: string;
      }
    | {
          readonly type: "GENERATE_CODE_REQUEST";
          readonly rawText: string;
          readonly existingController?: string;
          readonly targetLanguage?: TargetLanguage;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "EXPORT_CODE_TO_DISK";
          readonly rawText: string;
          readonly outputDir?: string;
          readonly targetLanguage?: TargetLanguage;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "FIGMA_IMPORT_REQUEST";
          readonly figmaToken?: string;
          readonly fileKeyOrUrl?: string;
          readonly nodeId?: string;
          readonly figmaJson?: string;
      }
    | {
          readonly type: "COMPILE_WASM_REQUEST";
          readonly rawText: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "GET_WASM_STATUS_REQUEST";
      }
    | {
          readonly type: "IMPORT_ASSET_REQUEST";
          readonly assetName: string;
          readonly assetType: "image" | "font";
          readonly dataBase64?: string;
          readonly sourcePath?: string;
      }
    | {
          readonly type: "EXECUTE_COMMAND";
          readonly command: "undo" | "redo" | "save" | "format";
      }
    | {
          readonly type: "FETCH_PRESETS";
          readonly requestId?: string;
          readonly serverUrl?: string;
      }
    | {
          readonly type: "SAVE_PRESET";
          readonly requestId?: string;
          readonly serverUrl?: string;
          readonly preset: CreateTeamPresetRequest;
      }
    | {
          readonly type: "DELETE_PRESET";
          readonly requestId?: string;
          readonly serverUrl?: string;
          readonly presetId: string;
      }
    | {
          readonly type: "JUMP_TO_CODE";
          readonly nodeId: string;
      }
    | {
          readonly type: "REQUEST_BINDING_COMPLETIONS";
          readonly requestId: string;
          readonly prefix: string;
      }
    | {
          readonly type: "TOGGLE_HOT_RELOAD";
          readonly enabled: boolean;
          readonly mode?: "check" | "run";
      }
    | {
          readonly type: "EXPORT_THEME_TO_DISK";
          readonly rawText: string;
          readonly outputDir?: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "GENERATE_UI_FROM_PROMPT";
          readonly requestId: string;
          readonly prompt: string;
          readonly mode: "replace" | "insert";
          readonly targetParentId?: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "CANCEL_AI_UI_GENERATION";
          readonly requestId: string;
      }
    | {
          readonly type: "OPEN_AI_KEY_SETTINGS";
      }
    | {
          readonly type: "OPEN_AI_EXTENSION_SETTINGS";
      }
    | {
          readonly type: "RESTART_DAEMON";
      }
    | {
          readonly type: "SHOW_DAEMON_LOGS";
      }
    | {
          readonly type: "OPEN_WASM_PREVIEW_EXTERNAL";
          readonly previewUrl: string;
          readonly mode: "external" | "simple_browser";
      }
    | {
          readonly type: "EXPORT_WASM_WEB_BUNDLE";
          readonly outputDir?: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "START_LOCAL_SYNC_SERVER";
      }
    | {
          readonly type: "STOP_LOCAL_SYNC_SERVER";
      }
    | {
          readonly type: "OPEN_DOCS_URL";
          readonly url: string;
      }
    | {
          readonly type: "CONFIRM_DIFF_PREVIEW";
          readonly previewId: string;
      }
    | {
          readonly type: "DISCARD_DIFF_PREVIEW";
          readonly previewId: string;
      }
    | {
          readonly type: "EXPORT_AGENT_WIREFRAME_REQUEST";
          readonly rawText: string;
          readonly destination: "clipboard" | "file";
          readonly includeSnapshot?: boolean;
          readonly targetFramework?: TargetFramework;
          readonly outputPath?: string;
      }
    | {
          readonly type: "COPY_AGENT_FEEDBACK_PROMPT";
          readonly rawText: string;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "FIGMA_TOKENS_IMPORT_REQUEST";
          readonly rawText: string;
          readonly tokensJson: string;
          readonly writeThemeFile?: boolean;
          readonly targetFramework?: TargetFramework;
      }
    | {
          readonly type: "SYNC_UNDO_REQUEST";
      }
    | {
          readonly type: "SYNC_REDO_REQUEST";
      }
    | {
          readonly type: "COPY_TO_CLIPBOARD";
          readonly text: string;
      };

export interface JsonRpcRequest<T = unknown> {
    readonly jsonrpc: "2.0";
    readonly id: string | number;
    readonly method: string;
    readonly params?: T;
}

export interface JsonRpcError {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
}

export interface JsonRpcResponse<T = unknown> {
    readonly jsonrpc: "2.0";
    readonly id: string | number;
    readonly result?: T;
    readonly error?: JsonRpcError;
}

export interface DaemonValidateParams {
    readonly content: string;
}

export interface DaemonFormatParams {
    readonly content: string;
}

export interface DaemonVersionResult {
    readonly version: string;
    readonly protocol_version: string;
}

export interface PropertyPatch {
    readonly widget_id: string;
    readonly property_name: string;
    readonly old_value?: string;
    readonly new_value: string;
}

export interface AstPatchedFromCodePayload {
    readonly document: RuxDocument;
    readonly rux_path?: string;
    readonly changed_file: string;
    readonly timestamp: number;
    readonly patches_count?: number;
    readonly patches?: readonly PropertyPatch[];
}

export interface AstParseErrorPayload {
    readonly error: string;
    readonly rux_path?: string;
    readonly changed_file: string;
}

export interface DaemonWatchParams {
    readonly watch_dir: string;
    readonly rux_path?: string;
    readonly target_framework?: TargetFramework;
}

export interface DaemonWatchResult {
    readonly watching: boolean;
    readonly watch_dir: string;
    readonly monitored_files: readonly string[];
}

export interface DaemonUnwatchParams {
    readonly watch_dir: string;
}

export interface DaemonUnwatchResult {
    readonly unwatched: boolean;
    readonly watch_dir: string;
}

export interface DaemonReverseParseParams {
    readonly content: string;
    readonly code: string;
    readonly target_framework?: TargetFramework;
}

export interface DaemonReverseParseResult {
    readonly document: RuxDocument;
    readonly patches_count: number;
    readonly patches: readonly PropertyPatch[];
}

export interface DaemonImportFigmaParams {
    readonly figma_token?: string;
    readonly file_key?: string;
    readonly node_id?: string;
    readonly project_dir?: string;
    readonly figma_json?: string;
}

export interface DaemonImportFigmaResult {
    readonly document: RuxDocument;
    readonly imported_node_count: number;
    readonly assets_downloaded: readonly string[];
    readonly warnings: readonly string[];
}

export interface JsonRpcNotification<T = unknown> {
    readonly jsonrpc: "2.0";
    readonly method: string;
    readonly params: T;
}

export interface DaemonCompileWasmParams {
    readonly content: string;
    readonly target_framework?: string;
}

export interface DaemonCompileWasmResult {
    readonly success: boolean;
    readonly preview_url: string;
    readonly wasm_size_bytes: number;
    readonly build_time_ms: number;
    readonly log: string;
}

export interface DaemonWasmPreviewStatus {
    readonly is_running: boolean;
    readonly port: number;
    readonly preview_url: string;
    readonly has_binary: boolean;
    readonly last_build_time_ms: number;
}

export interface DaemonImportAssetParams {
    readonly workspace_path: string;
    readonly asset_name: string;
    readonly asset_type: string;
    readonly data_base64?: string;
    readonly source_path?: string;
}

export interface DaemonImportAssetResult {
    readonly relative_path: string;
    readonly full_path: string;
    readonly asset_type: string;
    readonly alias: string;
}

export interface DaemonPatchMultiFileParams {
    readonly base_dir: string;
    readonly rux_path: string;
    readonly target_framework?: TargetFramework;
    readonly patches: readonly PropertyPatch[];
    readonly dry_run?: boolean;
}

export interface DaemonPatchMultiFileResult {
    readonly success: boolean;
    readonly patched_files: readonly string[];
    readonly updated_document?: RuxDocument;
    readonly errors: readonly string[];
}

export interface DaemonCrdtSyncParams {
    readonly rux_path: string;
    readonly state_vector_base64?: string;
    readonly document?: RuxDocument;
}

export interface DaemonCrdtSyncResult {
    readonly delta_base64?: string;
    readonly state_vector_base64: string;
}

export interface DaemonCrdtApplyDeltaParams {
    readonly rux_path: string;
    readonly delta_base64: string;
}

export interface DaemonCrdtApplyDeltaResult {
    readonly success: boolean;
    readonly state_vector_base64: string;
    readonly updated_ast?: RuxDocument;
}

export interface DaemonGenerateThemeParams {
    readonly content: string;
    readonly target_framework?: TargetFramework;
}

export interface FigmaTokenImportCounts {
    readonly colors: number;
    readonly typography: number;
    readonly spacing: number;
    readonly border_radii: number;
    readonly shadows: number;
}

export interface DaemonImportFigmaTokensParams {
    readonly content?: string;
    readonly tokens_json: string;
    readonly target_framework?: TargetFramework;
}

export interface DaemonImportFigmaTokensResult {
    readonly document: RuxDocument;
    readonly theme: RuxDocument["theme"];
    readonly theme_file: GeneratedFile;
    readonly imported_counts: FigmaTokenImportCounts;
    readonly warnings: readonly string[];
}

export interface SyncHistoryFileSnapshot {
    readonly path: string;
    readonly before: string | null;
    readonly after: string;
}

export interface DaemonRecordSyncHistoryParams {
    readonly doc_key: string;
    readonly summary: string;
    readonly rux_before: string;
    readonly rux_after: string;
    readonly files: readonly SyncHistoryFileSnapshot[];
}

export interface DaemonRecordSyncHistoryResult {
    readonly id: number;
    readonly can_undo: boolean;
    readonly can_redo: boolean;
}

export interface DaemonSyncHistoryKeyParams {
    readonly doc_key: string;
}

export interface DaemonSyncHistoryOutcome {
    readonly applied: boolean;
    readonly summary?: string;
    readonly rux_content?: string;
    readonly restored_files: readonly string[];
    readonly can_undo: boolean;
    readonly can_redo: boolean;
}

export interface DaemonWasmBundleResult {
    readonly html: string;
    readonly js: string;
    readonly wasm_base64: string;
    readonly framework: string;
}

