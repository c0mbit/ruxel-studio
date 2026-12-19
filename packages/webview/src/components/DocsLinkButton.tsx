import { FC, type MouseEvent } from "react";
import type { WebviewToExtensionMessage } from "@ruxel/shared-types";
import { vscodeApi } from "../vscode.ts";

export interface DocsLinkButtonProps {
    readonly url: string;
    readonly tooltip: string;
    readonly label?: string;
    readonly compact?: boolean;
    readonly className?: string;
    readonly onOpenUrl?: (msg: WebviewToExtensionMessage) => void;
}

export function openDocsLink(
    url: string,
    postMessageFn?: (msg: WebviewToExtensionMessage) => void
): void {
    const sender =
        postMessageFn ??
        ((msg: WebviewToExtensionMessage) => vscodeApi.postMessage(msg));
    sender({
        type: "OPEN_DOCS_URL",
        url,
    });
}

export const DocsLinkButton: FC<DocsLinkButtonProps> = ({
    url,
    tooltip,
    label = "Docs",
    compact = false,
    className = "",
    onOpenUrl,
}) => {
    const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        openDocsLink(url, onOpenUrl);
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            title={tooltip}
            aria-label={tooltip}
            className={`inline-flex items-center gap-1 rounded border border-zinc-700/70 bg-zinc-800/80 hover:bg-zinc-700/80 text-zinc-300 hover:text-zinc-100 whitespace-nowrap shrink-0 transition-colors ${
                compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
            } ${className}`}
        >
            <span aria-hidden="true" className="text-sky-400 font-semibold">
                ?
            </span>
            {!compact && <span>{label}</span>}
            <span aria-hidden="true" className="text-[10px] opacity-80">
                ↗
            </span>
        </button>
    );
};
