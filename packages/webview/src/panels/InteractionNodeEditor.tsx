import {
    FC,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { DOCS_URLS, type WidgetNode } from "@ruxel/shared-types";
import { DocsLinkButton } from "../components/DocsLinkButton";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { useExtensionIpc } from "../hooks/useExtensionIpc";
import {
    computeBezierWirePath,
    extractInteractionGraph,
    sanitizeRustHandlerName,
    unwireWidgetEvent,
    wireWidgetEvent,
    type InteractionEdge,
} from "../utils/interactionGraph";
import { getWidgetTypeIcon, getWidgetTypeLabel } from "../utils/widgetFactory";

interface InteractionNodeEditorProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

interface DragWireState {
    readonly sourceNodeId: string;
    readonly eventKey: string;
    readonly start: Point;
    readonly current: Point;
}

function getEventColor(eventKey: string): string {
    switch (eventKey) {
        case "on_click":
            return "#3b82f6";
        case "on_change":
            return "#10b981";
        case "on_submit":
            return "#f59e0b";
        case "on_hover":
            return "#a855f7";
        case "on_focus":
            return "#06b6d4";
        default:
            return "#ec4899";
    }
}

export const InteractionNodeEditor: FC<InteractionNodeEditorProps> = ({
    onDocumentChange,
}) => {
    const document = useEditorStore((state) => state.document);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);
    const bindingCompletions = useEditorStore((state) => state.bindingCompletions);
    const customHandlers = useEditorStore((state) => state.customHandlers);
    const addCustomHandler = useEditorStore((state) => state.addCustomHandler);
    const { executeNodeMutation } = useDocumentMutation(onDocumentChange);
    const { requestBindingCompletions } = useExtensionIpc();

    const [newHandlerInput, setNewHandlerInput] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
    const [pendingPort, setPendingPort] = useState<{
        readonly nodeId: string;
        readonly eventKey: string;
    } | null>(null);
    const [dragWire, setDragWire] = useState<DragWireState | null>(null);
    const [hoveredHandlerName, setHoveredHandlerName] = useState<string | null>(null);
    const [portCenters, setPortCenters] = useState<Record<string, Point>>({});
    const [handlerCenters, setHandlerCenters] = useState<Record<string, Point>>({});

    const canvasRef = useRef<HTMLDivElement>(null);
    const sourcePortRefs = useRef<Map<string, HTMLElement>>(new Map());
    const handlerPortRefs = useRef<Map<string, HTMLElement>>(new Map());

    useEffect(() => {
        requestBindingCompletions("");
    }, [requestBindingCompletions]);

    const graph = useMemo(
        () => extractInteractionGraph(document, bindingCompletions, customHandlers),
        [document, bindingCompletions, customHandlers]
    );

    const filteredSourceNodes = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return graph.sourceNodes;
        return graph.sourceNodes.filter(
            (n) =>
                n.id.toLowerCase().includes(q) ||
                n.widgetType.toLowerCase().includes(q) ||
                n.label.toLowerCase().includes(q)
        );
    }, [graph.sourceNodes, searchQuery]);

    const filteredHandlers = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return graph.targetHandlers;
        return graph.targetHandlers.filter((h) => h.handlerName.toLowerCase().includes(q));
    }, [graph.targetHandlers, searchQuery]);

    const measurePortPositions = useCallback(() => {
        const container = canvasRef.current;
        if (!container) return;
        const containerRect = container.getBoundingClientRect();

        const nextSource: Record<string, Point> = {};
        sourcePortRefs.current.forEach((el, key) => {
            const r = el.getBoundingClientRect();
            nextSource[key] = {
                x: r.left - containerRect.left + container.scrollLeft + r.width / 2,
                y: r.top - containerRect.top + container.scrollTop + r.height / 2,
            };
        });

        const nextHandler: Record<string, Point> = {};
        handlerPortRefs.current.forEach((el, key) => {
            const r = el.getBoundingClientRect();
            nextHandler[key] = {
                x: r.left - containerRect.left + container.scrollLeft + r.width / 2,
                y: r.top - containerRect.top + container.scrollTop + r.height / 2,
            };
        });

        setPortCenters(nextSource);
        setHandlerCenters(nextHandler);
    }, []);

    useLayoutEffect(() => {
        measurePortPositions();
        const container = canvasRef.current;
        if (!container) return;

        const observer = new ResizeObserver(() => measurePortPositions());
        observer.observe(container);
        window.addEventListener("resize", measurePortPositions);

        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measurePortPositions);
        };
    }, [measurePortPositions, filteredSourceNodes, filteredHandlers, graph.edges]);

    const connectPortToHandler = useCallback(
        (sourceNodeId: string, eventKey: string, handlerName: string) => {
            executeNodeMutation(
                `Bind ${sourceNodeId}.${eventKey} -> ${handlerName}`,
                (root: WidgetNode) => wireWidgetEvent(root, sourceNodeId, eventKey, handlerName)
            );
            setPendingPort(null);
            setSelectedEdgeId(`${sourceNodeId}::${eventKey}::${sanitizeRustHandlerName(handlerName)}`);
        },
        [executeNodeMutation]
    );

    const handleDisconnectEdge = useCallback(
        (edge: InteractionEdge) => {
            executeNodeMutation(
                `Unbind ${edge.sourceNodeId}.${edge.eventKey}`,
                (root: WidgetNode) => unwireWidgetEvent(root, edge.sourceNodeId, edge.eventKey)
            );
            if (selectedEdgeId === edge.id) {
                setSelectedEdgeId(null);
            }
        },
        [executeNodeMutation, selectedEdgeId]
    );

    const handleUpdateEdgeRoute = useCallback(
        (edge: InteractionEdge, navigateTo: string) => {
            executeNodeMutation(
                `Set route for ${edge.sourceNodeId}.${edge.eventKey}`,
                (root: WidgetNode) =>
                    wireWidgetEvent(root, edge.sourceNodeId, edge.eventKey, edge.targetHandlerName, {
                        message: edge.message,
                        navigateTo: navigateTo.trim() || undefined,
                    })
            );
        },
        [executeNodeMutation]
    );

    const handleStartPortDrag = useCallback(
        (e: React.PointerEvent, sourceNodeId: string, eventKey: string) => {
            e.preventDefault();
            e.stopPropagation();
            const container = canvasRef.current;
            if (!container) return;
            const rect = container.getBoundingClientRect();
            const portKey = `${sourceNodeId}::${eventKey}`;
            const start = portCenters[portKey] ?? {
                x: e.clientX - rect.left + container.scrollLeft,
                y: e.clientY - rect.top + container.scrollTop,
            };
            setDragWire({
                sourceNodeId,
                eventKey,
                start,
                current: {
                    x: e.clientX - rect.left + container.scrollLeft,
                    y: e.clientY - rect.top + container.scrollTop,
                },
            });
            setPendingPort({ nodeId: sourceNodeId, eventKey });
        },
        [portCenters]
    );

    const handleCanvasPointerMove = useCallback(
        (e: React.PointerEvent) => {
            if (!dragWire || !canvasRef.current) return;
            const container = canvasRef.current;
            const rect = container.getBoundingClientRect();
            setDragWire((prev) =>
                prev
                    ? {
                          ...prev,
                          current: {
                              x: e.clientX - rect.left + container.scrollLeft,
                              y: e.clientY - rect.top + container.scrollTop,
                          },
                      }
                    : null
            );
        },
        [dragWire]
    );

    const handleCanvasPointerUp = useCallback(() => {
        if (dragWire && hoveredHandlerName) {
            connectPortToHandler(
                dragWire.sourceNodeId,
                dragWire.eventKey,
                hoveredHandlerName
            );
        }
        setDragWire(null);
    }, [dragWire, hoveredHandlerName, connectPortToHandler]);

    useEffect(() => {
        if (!dragWire) {
            return;
        }
        const onWindowPointerUp = () => {
            handleCanvasPointerUp();
        };
        window.addEventListener("pointerup", onWindowPointerUp);
        return () => {
            window.removeEventListener("pointerup", onWindowPointerUp);
        };
    }, [dragWire, handleCanvasPointerUp]);

    const handleAddCustomHandler = useCallback(() => {
        const sanitized = sanitizeRustHandlerName(newHandlerInput);
        if (!sanitized) return;
        addCustomHandler(sanitized);
        if (pendingPort) {
            connectPortToHandler(pendingPort.nodeId, pendingPort.eventKey, sanitized);
        }
        setNewHandlerInput("");
    }, [newHandlerInput, addCustomHandler, pendingPort, connectPortToHandler]);

    const selectedEdge = graph.edges.find((e) => e.id === selectedEdgeId) ?? null;

    if (!document) {
        return null;
    }

    return (
        <div
            className="flex-1 flex flex-col h-full bg-zinc-950 text-xs font-sans overflow-hidden select-none"
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
        >
            <header className="h-10 px-3 bg-zinc-900/90 border-b border-zinc-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold text-zinc-200">Visual Event Wiring</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-zinc-400">
                        {graph.sourceNodes.length} widgets • {graph.targetHandlers.length} handlers • {graph.edges.length} wires
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter widgets or handlers..."
                        title="Filter source widgets and target Rust handler functions by name"
                        className="w-44 h-6 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 outline-none focus:border-blue-500"
                    />

                    <div className="flex items-center gap-1">
                        <input
                            type="text"
                            value={newHandlerInput}
                            onChange={(e) => setNewHandlerInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") handleAddCustomHandler();
                            }}
                            placeholder="new_handler_fn"
                            className="w-36 h-6 px-2 rounded bg-zinc-950 border border-zinc-800 font-mono text-[11px] text-emerald-300 outline-none focus:border-emerald-500"
                        />
                        <button
                            type="button"
                            onClick={handleAddCustomHandler}
                            title="Add a custom Rust event handler function target"
                            className="h-6 px-2 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium whitespace-nowrap shrink-0"
                        >
                            + Handler
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => requestBindingCompletions("")}
                        className="h-6 px-2 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-[11px] whitespace-nowrap shrink-0"
                        title="Refresh Rust handler targets from LSP / workspace"
                    >
                        Refresh LSP
                    </button>
                    <DocsLinkButton
                        url={DOCS_URLS.workflowInteractions}
                        tooltip="Open Interactions & Event Wiring documentation in browser"
                    />
                </div>
            </header>

            {pendingPort && (
                <div className="px-3 py-1 bg-blue-950/40 border-b border-blue-800/50 text-[11px] text-blue-300 flex items-center justify-between shrink-0">
                    <span>
                        Wiring <span className="font-mono font-semibold">#{pendingPort.nodeId}.{pendingPort.eventKey}</span> — drop on or click any Rust handler node on the right.
                    </span>
                    <button
                        type="button"
                        onClick={() => setPendingPort(null)}
                        className="text-blue-400 hover:text-blue-200 font-mono text-[10px]"
                    >
                        Cancel
                    </button>
                </div>
            )}

            <div
                ref={canvasRef}
                onScroll={measurePortPositions}
                className="flex-1 relative overflow-auto p-6"
                style={{
                    backgroundImage: "radial-gradient(circle, #27272a 1px, transparent 1px)",
                    backgroundSize: "18px 18px",
                }}
            >
                <svg className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible">
                    {graph.edges.map((edge) => {
                        const start = portCenters[`${edge.sourceNodeId}::${edge.eventKey}`];
                        const end = handlerCenters[edge.targetHandlerName];
                        if (!start || !end) return null;
                        const d = computeBezierWirePath(start.x, start.y, end.x, end.y);
                        const stroke = getEventColor(edge.eventKey);
                        const isSelected = selectedEdgeId === edge.id;
                        return (
                            <g key={edge.id} className="pointer-events-auto cursor-pointer">
                                <path
                                    d={d}
                                    fill="none"
                                    stroke="transparent"
                                    strokeWidth={14}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedEdgeId(edge.id);
                                    }}
                                />
                                <path
                                    d={d}
                                    fill="none"
                                    stroke={stroke}
                                    strokeWidth={isSelected ? 3.5 : 2.25}
                                    strokeOpacity={isSelected ? 1 : 0.85}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedEdgeId(edge.id);
                                    }}
                                />
                                <circle cx={start.x} cy={start.y} r={3.5} fill={stroke} />
                                <circle cx={end.x} cy={end.y} r={3.5} fill={stroke} />
                            </g>
                        );
                    })}

                    {dragWire && (
                        <path
                            d={computeBezierWirePath(
                                dragWire.start.x,
                                dragWire.start.y,
                                dragWire.current.x,
                                dragWire.current.y
                            )}
                            fill="none"
                            stroke={getEventColor(dragWire.eventKey)}
                            strokeWidth={2.5}
                            strokeDasharray="6 4"
                        />
                    )}
                </svg>

                <div className="relative z-20 flex justify-between gap-24 min-w-[680px]">
                    <div className="w-[310px] space-y-3 shrink-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
                            Widget Event Sources
                        </div>
                        {filteredSourceNodes.map((node) => {
                            const isSelected = selectedNodeId === node.id;
                            return (
                                <div
                                    key={node.id}
                                    onClick={() => setSelectedNodeId(node.id)}
                                    className={`rounded-xl bg-zinc-900/95 border shadow-lg overflow-hidden transition-colors ${
                                        isSelected
                                            ? "border-blue-500/70 ring-1 ring-blue-500/30"
                                            : "border-zinc-800 hover:border-zinc-700"
                                    }`}
                                >
                                    <div className="px-3 py-2 bg-zinc-950/70 border-b border-zinc-800 flex items-center justify-between">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <span>{getWidgetTypeIcon(node.widgetType)}</span>
                                            <span className="font-mono text-[11px] font-semibold text-zinc-100 truncate">
                                                #{node.id}
                                            </span>
                                        </div>
                                        <span className="text-[10px] text-zinc-500">
                                            {getWidgetTypeLabel(node.widgetType)}
                                        </span>
                                    </div>

                                    <div className="p-2 space-y-1.5">
                                        {node.ports.map((port) => {
                                            const portKey = `${node.id}::${port.key}`;
                                            const edge = graph.edges.find(
                                                (ed) => ed.sourceNodeId === node.id && ed.eventKey === port.key
                                            );
                                            const color = getEventColor(port.key);
                                            const isPending =
                                                pendingPort?.nodeId === node.id &&
                                                pendingPort?.eventKey === port.key;
                                            return (
                                                <div
                                                    key={port.key}
                                                    className={`flex items-center justify-between px-2 py-1 rounded-md border text-[11px] ${
                                                        isPending
                                                            ? "bg-blue-950/50 border-blue-500 text-blue-200"
                                                            : edge
                                                            ? "bg-zinc-950/80 border-zinc-700 text-zinc-200"
                                                            : "bg-zinc-950/40 border-zinc-800/80 text-zinc-400"
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <span className="font-mono truncate">{port.label}</span>
                                                        <span className="text-[9px] text-zinc-500 font-mono">
                                                            {port.payloadHint}
                                                        </span>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {edge && (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleDisconnectEdge(edge);
                                                                }}
                                                                className="text-[10px] text-rose-400 hover:text-rose-300 px-1"
                                                                title={`Disconnect ${edge.targetHandlerName}`}
                                                            >
                                                                ✕
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            ref={(el) => {
                                                                if (el) sourcePortRefs.current.set(portKey, el);
                                                                else sourcePortRefs.current.delete(portKey);
                                                            }}
                                                            onPointerDown={(e) => handleStartPortDrag(e, node.id, port.key)}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setPendingPort({ nodeId: node.id, eventKey: port.key });
                                                            }}
                                                            style={{ borderColor: color, backgroundColor: edge ? color : "#18181b" }}
                                                            className="w-3.5 h-3.5 rounded-full border-2 cursor-crosshair transition-transform hover:scale-125"
                                                            title="Drag wire to a Rust handler or click to connect"
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div className="w-[330px] space-y-3 shrink-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 px-1">
                            Rust State Mutators & Handlers
                        </div>
                        {filteredHandlers.map((handler) => {
                            const connectedEdges = graph.edges.filter(
                                (e) => e.targetHandlerName === handler.handlerName
                            );
                            const isHovered = hoveredHandlerName === handler.handlerName;
                            return (
                                <div
                                    key={handler.handlerName}
                                    onPointerEnter={() => setHoveredHandlerName(handler.handlerName)}
                                    onPointerLeave={() =>
                                        setHoveredHandlerName((prev) =>
                                            prev === handler.handlerName ? null : prev
                                        )
                                    }
                                    onClick={() => {
                                        if (pendingPort) {
                                            connectPortToHandler(
                                                pendingPort.nodeId,
                                                pendingPort.eventKey,
                                                handler.handlerName
                                            );
                                        }
                                    }}
                                    className={`rounded-xl bg-zinc-900/95 border shadow-lg p-3 transition-all ${
                                        dragWire && isHovered
                                            ? "border-emerald-400 ring-2 ring-emerald-500/30 bg-emerald-950/20"
                                            : pendingPort
                                            ? "border-blue-500/40 hover:border-emerald-400 cursor-pointer"
                                            : "border-zinc-800"
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <span
                                                ref={(el) => {
                                                    if (el) handlerPortRefs.current.set(handler.handlerName, el);
                                                    else handlerPortRefs.current.delete(handler.handlerName);
                                                }}
                                                className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                                                    connectedEdges.length > 0
                                                        ? "bg-emerald-500 border-emerald-300"
                                                        : "bg-zinc-950 border-zinc-500"
                                                }`}
                                            />
                                            <span className="font-mono text-xs font-semibold text-emerald-300 truncate">
                                                {handler.handlerName}
                                            </span>
                                        </div>
                                        <span
                                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase border ${
                                                handler.source === "lsp"
                                                    ? "bg-cyan-950/50 border-cyan-700/60 text-cyan-300"
                                                    : handler.source === "custom"
                                                    ? "bg-purple-950/50 border-purple-700/60 text-purple-300"
                                                    : "bg-zinc-950 border-zinc-700 text-zinc-400"
                                            }`}
                                        >
                                            {handler.source}
                                        </span>
                                    </div>

                                    <div className="mt-1.5 font-mono text-[10px] text-zinc-500 truncate">
                                        fn {handler.handlerName}(&amp;mut self, state: &amp;mut AppState)
                                    </div>

                                    {connectedEdges.length > 0 && (
                                        <div className="mt-2 pt-2 border-t border-zinc-800/80 flex flex-wrap gap-1">
                                            {connectedEdges.map((edge) => (
                                                <span
                                                    key={edge.id}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSelectedEdgeId(edge.id);
                                                    }}
                                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-zinc-300 cursor-pointer hover:border-zinc-600"
                                                >
                                                    <span>#{edge.sourceNodeId}.{edge.eventKey}</span>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>

            {selectedEdge && (
                <footer className="h-10 px-4 bg-zinc-900 border-t border-zinc-800 flex items-center justify-between gap-4 shrink-0">
                    <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-300">
                        <span className="text-blue-400">#{selectedEdge.sourceNodeId}.{selectedEdge.eventKey}</span>
                        <span>→</span>
                        <span className="text-emerald-400">{selectedEdge.targetHandlerName}()</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <label className="text-[11px] text-zinc-400">navigate_to:</label>
                        <input
                            type="text"
                            value={selectedEdge.navigateTo ?? ""}
                            placeholder="AppScreen (optional)"
                            onChange={(e) => handleUpdateEdgeRoute(selectedEdge, e.target.value)}
                            className="w-40 h-6 px-2 rounded bg-zinc-950 border border-zinc-700 font-mono text-[11px] text-purple-300 outline-none focus:border-purple-500"
                        />
                        <button
                            type="button"
                            onClick={() => handleDisconnectEdge(selectedEdge)}
                            className="h-6 px-2.5 rounded bg-rose-950/60 hover:bg-rose-900/70 border border-rose-700/60 text-rose-300 text-[11px]"
                        >
                            Remove Wire
                        </button>
                    </div>
                </footer>
            )}
        </div>
    );
};
