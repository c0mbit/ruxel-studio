export const DEFAULT_LOCAL_PREVIEW_PORTS = [4040, 8080, 8787, 3000, 4173, 5173] as const;

export interface WebviewCspOptions {
    readonly syncServerUrl?: string;
    readonly previewPorts?: readonly number[];
}

export function extractPortFromUrl(rawUrl?: string): number | null {
    if (!rawUrl || typeof rawUrl !== "string") {
        return null;
    }
    try {
        const parsed = new URL(rawUrl);
        if (!parsed.port) {
            return null;
        }
        const port = Number(parsed.port);
        if (Number.isInteger(port) && port >= 1 && port <= 65535) {
            return port;
        }
    } catch {
        return null;
    }
    return null;
}

export function extractWebSocketOrigin(rawUrl?: string): string | null {
    if (!rawUrl || typeof rawUrl !== "string") {
        return null;
    }
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") {
            return null;
        }
        return `${parsed.protocol}//${parsed.host}`;
    } catch {
        return null;
    }
}

export function buildWebviewCsp(
    cspSource: string,
    nonce: string,
    options: WebviewCspOptions = {}
): string {
    const portSet = new Set<number>(DEFAULT_LOCAL_PREVIEW_PORTS);
    const syncPort = extractPortFromUrl(options.syncServerUrl);
    if (syncPort !== null) {
        portSet.add(syncPort);
    }
    if (options.previewPorts) {
        for (const port of options.previewPorts) {
            if (Number.isInteger(port) && port >= 1 && port <= 65535) {
                portSet.add(port);
            }
        }
    }

    const explicitLocalOrigins: string[] = [];
    for (const port of Array.from(portSet).sort((a, b) => a - b)) {
        explicitLocalOrigins.push(`http://127.0.0.1:${port}`, `http://localhost:${port}`);
    }

    const syncOrigin = extractWebSocketOrigin(options.syncServerUrl);
    const connectSources = [
        cspSource,
        "ws://127.0.0.1:*",
        "ws://localhost:*",
        "wss://127.0.0.1:*",
        "wss://localhost:*",
        "http://127.0.0.1:*",
        "http://localhost:*",
    ];
    if (syncOrigin && !connectSources.includes(syncOrigin)) {
        connectSources.push(syncOrigin);
    }

    return [
        "default-src 'none'",
        `img-src ${cspSource} https: data: blob:`,
        `style-src ${cspSource} 'unsafe-inline'`,
        `script-src 'nonce-${nonce}' ${cspSource}`,
        `font-src ${cspSource} data:`,
        `connect-src ${connectSources.join(" ")}`,
        `frame-src ${cspSource} ${explicitLocalOrigins.join(" ")}`,
    ].join("; ") + ";";
}
