import * as fs from "fs";
import * as path from "path";
import { isPathContainedInRoots } from "./AssetResolver";
import { DEFAULT_LOCAL_PREVIEW_PORTS } from "./WebviewCsp";

export function extractLocalhostPreviewPort(previewUrl: string): number | null {
    try {
        const parsed = new URL(previewUrl);
        if (parsed.protocol !== "http:") {
            return null;
        }
        const host = parsed.hostname.toLowerCase();
        if (host !== "127.0.0.1" && host !== "localhost") {
            return null;
        }
        if (!parsed.port) {
            return null;
        }
        const port = Number(parsed.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            return null;
        }
        return port;
    } catch {
        return null;
    }
}

export function isLocalPreviewUrlSafe(previewUrl: string): boolean {
    return extractLocalhostPreviewPort(previewUrl) !== null;
}

export function shouldRefreshWebviewCspForUrl(
    previewUrl: string,
    allowedPorts: ReadonlySet<number>
): { readonly needsRefresh: boolean; readonly port: number | null } {
    const port = extractLocalhostPreviewPort(previewUrl);
    if (port === null) {
        return { needsRefresh: false, port: null };
    }
    const isDefault = (DEFAULT_LOCAL_PREVIEW_PORTS as readonly number[]).includes(port);
    if (isDefault || allowedPorts.has(port)) {
        return { needsRefresh: false, port };
    }
    return { needsRefresh: true, port };
}

export function checkWasmCompileTrust(isTrusted: boolean): {
    readonly allowed: boolean;
    readonly error?: string;
} {
    if (isTrusted !== true) {
        return {
            allowed: false,
            error: "WASM compilation is disabled in Restricted Mode. Trust this workspace to run Cargo WASM builds.",
        };
    }
    return { allowed: true };
}

export interface WasmBundleExportResult {
    readonly success: boolean;
    readonly outputDir?: string;
    readonly files?: readonly string[];
    readonly error?: string;
}

export async function exportWasmWebBundleValidated(
    outputDir: string,
    allowedRoots: readonly string[],
    bundle: {
        readonly html: string;
        readonly js: string;
        readonly wasmBase64: string;
    },
    writeBinaryFn: (filePath: string, data: Buffer) => Promise<void> = async (
        filePath,
        data
    ) => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        await fs.promises.writeFile(filePath, data);
    }
): Promise<WasmBundleExportResult> {
    if (!outputDir || !isPathContainedInRoots(outputDir, allowedRoots)) {
        return {
            success: false,
            error: `WASM bundle export path outside authorized workspace root: ${outputDir}`,
        };
    }

    const targets: readonly { readonly name: string; readonly bytes: Buffer }[] = [
        { name: "index.html", bytes: Buffer.from(bundle.html, "utf-8") },
        { name: "wasm_runner.js", bytes: Buffer.from(bundle.js, "utf-8") },
        { name: "app.wasm", bytes: Buffer.from(bundle.wasmBase64, "base64") },
    ];

    const writtenFiles: string[] = [];
    for (const target of targets) {
        const resolved = path.resolve(outputDir, target.name);
        if (!isPathContainedInRoots(resolved, allowedRoots)) {
            return {
                success: false,
                error: `Resolved bundle file path outside authorized workspace root: ${resolved}`,
            };
        }
        await writeBinaryFn(resolved, target.bytes);
        writtenFiles.push(resolved);
    }

    return {
        success: true,
        outputDir: path.resolve(outputDir),
        files: writtenFiles,
    };
}
