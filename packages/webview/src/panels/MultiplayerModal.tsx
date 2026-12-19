import { FC, useEffect } from "react";
import { DOCS_URLS } from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import { useCrdtStore } from "../state/crdtStore";
import { useEditorStore } from "../state/editorStore";

const COLOR_SWATCHES = [
    "#ef4444",
    "#f97316",
    "#f59e0b",
    "#10b981",
    "#06b6d4",
    "#3b82f6",
    "#8b5cf6",
    "#ec4899",
];

const LOCALHOST_WS_PATTERN = /^wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/ws)?\/?$/i;

export const MultiplayerModal: FC = () => {
    const isMultiplayerModalOpen = useCrdtStore(
        (state) => state.isMultiplayerModalOpen
    );
    const setIsMultiplayerModalOpen = useCrdtStore(
        (state) => state.setIsMultiplayerModalOpen
    );
    const connectionStatus = useCrdtStore((state) => state.connectionStatus);
    const serverUrl = useCrdtStore((state) => state.serverUrl);
    const setServerUrl = useCrdtStore((state) => state.setServerUrl);
    const roomId = useCrdtStore((state) => state.roomId);
    const setRoomId = useCrdtStore((state) => state.setRoomId);
    const userName = useCrdtStore((state) => state.userName);
    const setUserName = useCrdtStore((state) => state.setUserName);
    const userColor = useCrdtStore((state) => state.userColor);
    const setUserColor = useCrdtStore((state) => state.setUserColor);
    const peers = useCrdtStore((state) => state.peers);
    const connect = useCrdtStore((state) => state.connect);
    const disconnect = useCrdtStore((state) => state.disconnect);

    const syncServerStatus = useEditorStore((state) => state.syncServerStatus);
    const {
        sendStartLocalSyncServer,
        sendStopLocalSyncServer,
        sendShowDaemonLogs,
    } = useExtensionIpc();

    useEffect(() => {
        if (!isMultiplayerModalOpen) {
            return;
        }
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setIsMultiplayerModalOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isMultiplayerModalOpen, setIsMultiplayerModalOpen]);

    useEffect(() => {
        if (
            syncServerStatus.state === "running" &&
            syncServerStatus.url &&
            connectionStatus !== "connected"
        ) {
            const trimmed = serverUrl.trim();
            if (trimmed === "" || LOCALHOST_WS_PATTERN.test(trimmed)) {
                if (trimmed !== syncServerStatus.url) {
                    setServerUrl(syncServerStatus.url);
                }
            }
        }
    }, [
        syncServerStatus.state,
        syncServerStatus.url,
        connectionStatus,
        serverUrl,
        setServerUrl,
    ]);

    if (!isMultiplayerModalOpen) {
        return null;
    }

    const statusBadgeClass =
        syncServerStatus.state === "running"
            ? "bg-emerald-950/60 border-emerald-700/60 text-emerald-300"
            : syncServerStatus.state === "starting"
            ? "bg-amber-950/60 border-amber-700/60 text-amber-300"
            : syncServerStatus.state === "error"
            ? "bg-rose-950/60 border-rose-700/60 text-rose-300"
            : "bg-zinc-900 border-zinc-700/70 text-zinc-300";

    const statusDotClass =
        syncServerStatus.state === "running"
            ? "bg-emerald-400"
            : syncServerStatus.state === "starting"
            ? "bg-amber-400 animate-pulse"
            : syncServerStatus.state === "error"
            ? "bg-rose-500"
            : "bg-zinc-500";

    const statusLabel =
        syncServerStatus.state === "running"
            ? `Running (${syncServerStatus.url})`
            : syncServerStatus.state === "starting"
            ? "Starting..."
            : syncServerStatus.state === "error"
            ? "Error"
            : "Stopped";

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm select-none">
            <div className="w-[540px] max-w-[95vw] rounded-lg bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden flex flex-col">
                <header className="px-5 py-4 border-b border-zinc-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-xl" aria-hidden="true">🌐</span>
                        <div className="min-w-0">
                            <h2 className="text-sm font-semibold text-zinc-100">
                                Multiplayer Collaboration (CRDT)
                            </h2>
                            <p className="text-xs text-zinc-400">
                                Real-time conflict-free collaborative editing
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <DocsLinkButton
                            url={DOCS_URLS.workflowMultiplayer}
                            tooltip="Open Multiplayer Collaboration docs in browser"
                        />
                        <button
                            type="button"
                            onClick={() => setIsMultiplayerModalOpen(false)}
                            aria-label="Close Multiplayer modal"
                            title="Close (Escape)"
                            className="text-zinc-400 hover:text-zinc-200 p-1 rounded hover:bg-zinc-800 transition-colors"
                        >
                            <svg
                                className="w-4 h-4"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                                aria-hidden="true"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M6 18L18 6M6 6l12 12"
                                />
                            </svg>
                        </button>
                    </div>
                </header>

                <div className="p-5 space-y-4 text-xs">
                    <section className="p-3.5 rounded-lg bg-zinc-950/80 border border-zinc-800 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-zinc-200 font-semibold">
                                        Local Sync Server
                                    </span>
                                    <span
                                        data-testid="sync-server-status-pill"
                                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10px] font-mono ${statusBadgeClass}`}
                                    >
                                        <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                                        <span className="truncate max-w-[230px]">{statusLabel}</span>
                                    </span>
                                </div>
                                <p className="text-[11px] text-zinc-400">
                                    Launch the bundled rux-sync-server locally without opening a terminal.
                                </p>
                            </div>

                            {syncServerStatus.state === "running" ? (
                                <button
                                    type="button"
                                    data-testid="stop-local-sync-server"
                                    onClick={sendStopLocalSyncServer}
                                    title="Stop the managed local rux-sync-server process"
                                    className="px-3 py-1.5 rounded bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/50 text-rose-200 font-medium whitespace-nowrap shrink-0 transition-colors"
                                >
                                    Stop Server
                                </button>
                            ) : syncServerStatus.state === "starting" ? (
                                <button
                                    type="button"
                                    disabled
                                    className="px-3 py-1.5 rounded bg-amber-600/20 border border-amber-500/40 text-amber-200 font-medium whitespace-nowrap shrink-0 opacity-75"
                                >
                                    Starting...
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    data-testid="start-local-sync-server"
                                    onClick={sendStartLocalSyncServer}
                                    title="Start the bundled local rux-sync-server on port 4040"
                                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium whitespace-nowrap shrink-0 transition-colors"
                                >
                                    Start Local Sync Server
                                </button>
                            )}
                        </div>

                        {syncServerStatus.error && (
                            <div className="p-2.5 rounded bg-rose-950/40 border border-rose-700/60 text-rose-200 text-[11px] flex items-start justify-between gap-2">
                                <span className="min-w-0 break-words">{syncServerStatus.error}</span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={sendShowDaemonLogs}
                                        title="Open the Ruxel Studio output channel to inspect sync server logs"
                                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[10px] whitespace-nowrap"
                                    >
                                        View Logs
                                    </button>
                                    <DocsLinkButton
                                        url={DOCS_URLS.troubleshootingMultiplayer}
                                        tooltip="Troubleshoot multiplayer port 4040 and local sync server errors"
                                        compact
                                    />
                                </div>
                            </div>
                        )}
                    </section>

                    <div>
                        <label className="block text-zinc-300 font-medium mb-1">
                            WebSocket Sync Server URL
                        </label>
                        <input
                            type="text"
                            value={serverUrl}
                            onChange={(e) => setServerUrl(e.target.value)}
                            disabled={connectionStatus === "connected"}
                            title="Local or remote WebSocket collaboration endpoint (e.g. ws://127.0.0.1:4040/ws)"
                            className="w-full h-8 px-2.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 outline-none focus:border-blue-500 disabled:opacity-50"
                        />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="block text-zinc-300 font-medium mb-1">
                                Document Room ID
                            </label>
                            <input
                                type="text"
                                value={roomId}
                                onChange={(e) => setRoomId(e.target.value)}
                                disabled={connectionStatus === "connected"}
                                title="Collaborators sharing the same Room ID sync edits in real time"
                                className="w-full h-8 px-2.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 outline-none focus:border-blue-500 disabled:opacity-50"
                            />
                        </div>
                        <div>
                            <label className="block text-zinc-300 font-medium mb-1">
                                Display Name
                            </label>
                            <input
                                type="text"
                                value={userName}
                                onChange={(e) => setUserName(e.target.value)}
                                title="Name displayed alongside your live cursor for other peers"
                                className="w-full h-8 px-2.5 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 outline-none focus:border-blue-500"
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-zinc-300 font-medium mb-1.5">
                            Presence Color
                        </label>
                        <div className="flex items-center gap-2">
                            {COLOR_SWATCHES.map((color) => (
                                <button
                                    key={color}
                                    type="button"
                                    onClick={() => setUserColor(color)}
                                    aria-label={`Select presence color ${color}`}
                                    title={`Presence color ${color}`}
                                    className={`w-6 h-6 rounded-full transition-transform ${
                                        userColor === color
                                            ? "ring-2 ring-white scale-110"
                                            : "opacity-80 hover:opacity-100"
                                    }`}
                                    style={{ backgroundColor: color }}
                                />
                            ))}
                        </div>
                    </div>

                    <div className="pt-2 space-y-2">
                        {connectionStatus === "error" && (
                            <div className="p-2.5 rounded bg-rose-950/40 border border-rose-700/60 text-rose-200 text-[11px] flex items-start justify-between gap-2">
                                <span>
                                    Failed to connect to collaboration server at <span className="font-mono">{serverUrl}</span>. Check that the server is reachable and retry.
                                </span>
                                <DocsLinkButton
                                    url={DOCS_URLS.troubleshootingMultiplayer}
                                    tooltip="Troubleshoot multiplayer connection issues"
                                />
                            </div>
                        )}
                        {connectionStatus === "connected" ? (
                            <button
                                type="button"
                                onClick={disconnect}
                                className="w-full h-9 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
                            >
                                Disconnect from Room
                            </button>
                        ) : connectionStatus === "connecting" ? (
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled
                                    className="flex-1 h-9 rounded bg-blue-600 text-white font-medium opacity-60"
                                >
                                    Connecting...
                                </button>
                                <button
                                    type="button"
                                    onClick={disconnect}
                                    className="px-3 h-9 rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => connect()}
                                className="w-full h-9 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
                            >
                                Connect to Collaboration Room
                            </button>
                        )}
                    </div>

                    {connectionStatus === "connected" && (
                        <div className="mt-4 pt-4 border-t border-zinc-800">
                            <h3 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-2">
                                Active Collaborators ({peers.length + 1})
                            </h3>
                            <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                                <div className="flex items-center justify-between p-2 rounded bg-zinc-950/60 border border-zinc-800/80">
                                    <div className="flex items-center gap-2">
                                        <span
                                            className="w-3 h-3 rounded-full"
                                            style={{ backgroundColor: userColor }}
                                        />
                                        <span className="font-medium text-zinc-200">
                                            {userName}
                                        </span>
                                        <span className="text-[10px] text-blue-400 bg-blue-950 px-1.5 py-0.5 rounded border border-blue-800/60">
                                            You
                                        </span>
                                    </div>
                                    <span className="text-zinc-500 text-[11px] font-mono">
                                        Broadcasting
                                    </span>
                                </div>

                                {peers.map((peer) => (
                                    <div
                                        key={peer.clientId}
                                        className="flex items-center justify-between p-2 rounded bg-zinc-950/60 border border-zinc-800/80"
                                    >
                                        <div className="flex items-center gap-2">
                                            <span
                                                className="w-3 h-3 rounded-full"
                                                style={{ backgroundColor: peer.userColor }}
                                            />
                                            <span className="font-medium text-zinc-200">
                                                {peer.userName}
                                            </span>
                                            {peer.selectedNodeId && (
                                                <span className="text-[10px] text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded font-mono">
                                                    {peer.selectedNodeId}
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-emerald-400 text-[11px] flex items-center gap-1 font-mono">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                            Active
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
