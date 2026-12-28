import { vscodeApi } from "../vscode.ts";

export type ClipboardFallbackPoster = (message: {
    readonly type: "COPY_TO_CLIPBOARD";
    readonly text: string;
}) => void;

export interface CopyTextOptions {
    readonly clipboard?: {
        readonly writeText: (value: string) => Promise<void>;
    } | null;
    readonly postMessage?: ClipboardFallbackPoster;
}

export async function copyTextWithFallback(
    text: string,
    options?: CopyTextOptions
): Promise<"webview" | "extension"> {
    const clipboard =
        options?.clipboard !== undefined
            ? options.clipboard
            : typeof navigator !== "undefined"
            ? navigator.clipboard
            : null;

    if (clipboard && typeof clipboard.writeText === "function") {
        try {
            await clipboard.writeText(text);
            return "webview";
        } catch (err) {
            console.warn("Webview clipboard write failed, falling back to extension host:", err);
        }
    }

    const poster: ClipboardFallbackPoster =
        options?.postMessage ??
        ((message) => {
            vscodeApi.postMessage(message);
        });
    poster({
        type: "COPY_TO_CLIPBOARD",
        text,
    });
    return "extension";
}
