import { create } from "zustand";
import type {
    TeamPreset,
    CreateTeamPresetRequest,
    WebviewToExtensionMessage,
} from "@ruxel/shared-types";
import { useCrdtStore } from "./crdtStore.ts";
import { vscodeApi } from "../vscode.ts";

const PRESET_IPC_TIMEOUT_MS = 10000;

let presetIpcTransport: (message: WebviewToExtensionMessage) => void = (message) => {
    vscodeApi.postMessage(message);
};

export function setPresetIpcTransport(
    transport: ((message: WebviewToExtensionMessage) => void) | null
): void {
    presetIpcTransport = transport ?? ((message) => vscodeApi.postMessage(message));
}

let requestCounter = 0;

function nextRequestId(prefix: string): string {
    requestCounter += 1;
    return `${prefix}_${Date.now()}_${requestCounter}`;
}

interface PendingRequest<T> {
    readonly resolve: (value: T) => void;
    readonly timer: ReturnType<typeof setTimeout>;
}

const pendingFetchRequests = new Map<string, PendingRequest<void>>();
const pendingSaveRequests = new Map<string, PendingRequest<TeamPreset | null>>();
const pendingDeleteRequests = new Map<string, PendingRequest<boolean>>();

export interface PresetState {
    readonly presets: readonly TeamPreset[];
    readonly isLoading: boolean;
    readonly error: string | null;
    readonly isSavePresetModalOpen: boolean;

    readonly setIsSavePresetModalOpen: (isOpen: boolean) => void;
    readonly fetchPresets: () => Promise<void>;
    readonly savePreset: (request: CreateTeamPresetRequest) => Promise<TeamPreset | null>;
    readonly deletePreset: (id: string) => Promise<boolean>;
    readonly handleFetchPresetsResult: (payload: {
        readonly requestId?: string;
        readonly success: boolean;
        readonly presets?: readonly TeamPreset[];
        readonly error?: string;
    }) => void;
    readonly handleSavePresetResult: (payload: {
        readonly requestId?: string;
        readonly success: boolean;
        readonly preset?: TeamPreset;
        readonly error?: string;
    }) => void;
    readonly handleDeletePresetResult: (payload: {
        readonly requestId?: string;
        readonly success: boolean;
        readonly presetId: string;
        readonly error?: string;
    }) => void;
}

export const usePresetStore = create<PresetState>((set) => ({
    presets: [],
    isLoading: false,
    error: null,
    isSavePresetModalOpen: false,

    setIsSavePresetModalOpen: (isSavePresetModalOpen) =>
        set({ isSavePresetModalOpen }),

    fetchPresets: () => {
        const requestId = nextRequestId("fetch_presets");
        const serverUrl = useCrdtStore.getState().serverUrl;
        set({ isLoading: true, error: null });

        return new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
                if (pendingFetchRequests.delete(requestId)) {
                    set({ error: "Preset request timed out", isLoading: false });
                    resolve();
                }
            }, PRESET_IPC_TIMEOUT_MS);

            pendingFetchRequests.set(requestId, { resolve, timer });
            presetIpcTransport({
                type: "FETCH_PRESETS",
                requestId,
                serverUrl,
            });
        });
    },

    savePreset: (request: CreateTeamPresetRequest) => {
        const requestId = nextRequestId("save_preset");
        const serverUrl = useCrdtStore.getState().serverUrl;
        set({ isLoading: true, error: null });

        return new Promise<TeamPreset | null>((resolve) => {
            const timer = setTimeout(() => {
                if (pendingSaveRequests.delete(requestId)) {
                    set({ error: "Save preset request timed out", isLoading: false });
                    resolve(null);
                }
            }, PRESET_IPC_TIMEOUT_MS);

            pendingSaveRequests.set(requestId, { resolve, timer });
            presetIpcTransport({
                type: "SAVE_PRESET",
                requestId,
                serverUrl,
                preset: request,
            });
        });
    },

    deletePreset: (id: string) => {
        const requestId = nextRequestId("delete_preset");
        const serverUrl = useCrdtStore.getState().serverUrl;

        return new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => {
                if (pendingDeleteRequests.delete(requestId)) {
                    resolve(false);
                }
            }, PRESET_IPC_TIMEOUT_MS);

            pendingDeleteRequests.set(requestId, { resolve, timer });
            presetIpcTransport({
                type: "DELETE_PRESET",
                requestId,
                serverUrl,
                presetId: id,
            });
        });
    },

    handleFetchPresetsResult: (payload) => {
        if (payload.success) {
            set({
                presets: payload.presets ?? [],
                isLoading: false,
                error: null,
            });
        } else {
            set({
                error: payload.error ?? "Failed to load presets",
                isLoading: false,
            });
        }

        if (payload.requestId) {
            const pending = pendingFetchRequests.get(payload.requestId);
            if (pending) {
                clearTimeout(pending.timer);
                pendingFetchRequests.delete(payload.requestId);
                pending.resolve();
            }
        }
    },

    handleSavePresetResult: (payload) => {
        if (payload.success && payload.preset) {
            const created = payload.preset;
            set((state) => ({
                presets: [created, ...state.presets],
                isLoading: false,
                isSavePresetModalOpen: false,
                error: null,
            }));
        } else {
            set({
                error: payload.error ?? "Failed to save preset",
                isLoading: false,
            });
        }

        if (payload.requestId) {
            const pending = pendingSaveRequests.get(payload.requestId);
            if (pending) {
                clearTimeout(pending.timer);
                pendingSaveRequests.delete(payload.requestId);
                pending.resolve(payload.success && payload.preset ? payload.preset : null);
            }
        }
    },

    handleDeletePresetResult: (payload) => {
        if (payload.success) {
            set((state) => ({
                presets: state.presets.filter((p) => p.id !== payload.presetId),
            }));
        }

        if (payload.requestId) {
            const pending = pendingDeleteRequests.get(payload.requestId);
            if (pending) {
                clearTimeout(pending.timer);
                pendingDeleteRequests.delete(payload.requestId);
                pending.resolve(payload.success);
            }
        }
    },
}));
