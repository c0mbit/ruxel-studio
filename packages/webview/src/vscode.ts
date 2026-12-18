import type { WebviewToExtensionMessage } from "@ruxel/shared-types";

interface VsCodeApi {
    postMessage(message: WebviewToExtensionMessage): void;
    getState<T>(): T | undefined;
    setState<T>(state: T): T;
}

declare function acquireVsCodeApi(): VsCodeApi;

class VsCodeApiWrapper implements VsCodeApi {
    private api: VsCodeApi | null = null;
    private attemptedAcquire = false;

    constructor() {
        this.getApi();
    }

    private getApi(): VsCodeApi | null {
        if (this.api) {
            return this.api;
        }
        if (!this.attemptedAcquire && typeof acquireVsCodeApi === "function") {
            this.attemptedAcquire = true;
            try {
                this.api = acquireVsCodeApi();
            } catch {
                this.api = null;
            }
        }
        return this.api;
    }

    public postMessage(message: WebviewToExtensionMessage): void {
        const api = this.getApi();
        if (api) {
            api.postMessage(message);
        } else if (typeof window !== "undefined" && window.parent) {
            window.parent.postMessage(message, "*");
        }
    }

    public getState<T>(): T | undefined {
        const api = this.getApi();
        if (api) {
            return api.getState<T>();
        }
        return undefined;
    }

    public setState<T>(state: T): T {
        const api = this.getApi();
        if (api) {
            return api.setState<T>(state);
        }
        return state;
    }
}

export const vscodeApi = new VsCodeApiWrapper();

