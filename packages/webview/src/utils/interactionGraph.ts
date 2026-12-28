import type {
    BindingCompletionItem,
    EventHandler,
    RuxDocument,
    WidgetEvents,
    WidgetNode,
    WidgetType,
} from "@ruxel/shared-types";

export type StandardEventKey =
    | "on_click"
    | "on_change"
    | "on_submit"
    | "on_hover"
    | "on_focus";

export interface EventPortDef {
    readonly key: string;
    readonly label: string;
    readonly payloadHint: string;
}

export interface InteractionSourceNode {
    readonly id: string;
    readonly widgetType: WidgetType;
    readonly label: string;
    readonly ports: readonly EventPortDef[];
    readonly events: WidgetEvents;
}

export interface InteractionTargetHandler {
    readonly handlerName: string;
    readonly source: "lsp" | "ast" | "custom";
    readonly detail?: string;
}

export interface InteractionEdge {
    readonly id: string;
    readonly sourceNodeId: string;
    readonly eventKey: string;
    readonly targetHandlerName: string;
    readonly message?: string;
    readonly navigateTo?: string;
}

export interface InteractionGraphData {
    readonly sourceNodes: readonly InteractionSourceNode[];
    readonly targetHandlers: readonly InteractionTargetHandler[];
    readonly edges: readonly InteractionEdge[];
}

const STANDARD_EVENT_KEYS: readonly StandardEventKey[] = [
    "on_click",
    "on_change",
    "on_submit",
    "on_hover",
    "on_focus",
];

const INTERACTIVE_WIDGET_TYPES: ReadonlySet<WidgetType> = new Set([
    "button",
    "text_input",
    "checkbox",
    "radio_button",
    "slider",
    "combo_box",
    "menu_item",
    "table_view",
    "data_grid",
    "tree_view",
    "tab_pane",
]);

function getPortsForWidget(node: WidgetNode): readonly EventPortDef[] {
    const ports: EventPortDef[] = [];
    const seen = new Set<string>();

    const pushPort = (key: string, label: string, payloadHint: string) => {
        if (seen.has(key)) return;
        seen.add(key);
        ports.push({ key, label, payloadHint });
    };

    switch (node.widget_type) {
        case "button":
        case "menu_item":
            pushPort("on_click", "on_press / on_click", "()");
            pushPort("on_hover", "on_hover", "()");
            pushPort("on_focus", "on_focus", "()");
            break;
        case "text_input":
            pushPort("on_change", "on_change", "String");
            pushPort("on_submit", "on_submit", "String");
            pushPort("on_focus", "on_focus", "()");
            break;
        case "checkbox":
        case "radio_button":
            pushPort("on_change", "on_toggle / on_change", "bool");
            pushPort("on_click", "on_click", "()");
            pushPort("on_focus", "on_focus", "()");
            break;
        case "slider":
            pushPort("on_change", "on_change", "f64");
            pushPort("on_focus", "on_focus", "()");
            break;
        case "combo_box":
            pushPort("on_change", "on_change", "String");
            pushPort("on_focus", "on_focus", "()");
            break;
        default:
            pushPort("on_click", "on_click", "()");
            pushPort("on_change", "on_change", "String");
            pushPort("on_hover", "on_hover", "()");
            pushPort("on_submit", "on_submit", "String");
            pushPort("on_focus", "on_focus", "()");
            break;
    }

    if (node.events) {
        for (const key of STANDARD_EVENT_KEYS) {
            if (node.events[key]) {
                pushPort(key, key, key === "on_change" || key === "on_submit" ? "Value" : "()");
            }
        }
        if (node.events.custom_events) {
            for (const customKey of Object.keys(node.events.custom_events)) {
                pushPort(customKey, customKey, "Event");
            }
        }
    }

    return ports;
}

function getNodeDisplayLabel(node: WidgetNode): string {
    const raw = node.properties?.text;
    if (typeof raw === "string" && raw.trim()) return raw;
    if (raw && typeof raw === "object" && "value" in raw) {
        const v = String((raw as { value: unknown }).value);
        if (v.trim()) return v;
    }
    return node.id;
}

function hasAnyWiredEvent(events?: WidgetEvents): boolean {
    if (!events) return false;
    if (
        events.on_click ||
        events.on_change ||
        events.on_submit ||
        events.on_hover ||
        events.on_focus ||
        events.navigate
    ) {
        return true;
    }
    return Boolean(events.custom_events && Object.keys(events.custom_events).length > 0);
}

export function sanitizeRustHandlerName(raw: string): string {
    const cleaned = raw
        .trim()
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "");
    if (!cleaned) {
        return "on_action";
    }
    return /^[0-9]/.test(cleaned) ? `on_${cleaned}` : cleaned;
}

function extractMethodIdentifier(item: BindingCompletionItem): string | null {
    const raw = (item.insertText || item.label).replace(/\(.*\)$/, "").trim();
    const tail = raw.includes(".") ? raw.split(".").pop() ?? raw : raw;
    const clean = tail.replace(/[^a-zA-Z0-9_]/g, "");
    if (!clean) {
        return null;
    }
    if (
        item.kind === "method" ||
        clean.startsWith("on_") ||
        clean.startsWith("handle_") ||
        item.label.includes("(")
    ) {
        return sanitizeRustHandlerName(clean);
    }
    return null;
}

export function extractInteractionGraph(
    doc: RuxDocument | null,
    discoveredCompletions: readonly BindingCompletionItem[] = [],
    customHandlers: readonly string[] = []
): InteractionGraphData {
    if (!doc) {
        return { sourceNodes: [], targetHandlers: [], edges: [] };
    }

    const sourceNodes: InteractionSourceNode[] = [];
    const edges: InteractionEdge[] = [];
    const handlerMap = new Map<string, InteractionTargetHandler>();

    const registerHandler = (
        name: string,
        source: "lsp" | "ast" | "custom",
        detail?: string
    ) => {
        if (!name.trim()) return;
        const existing = handlerMap.get(name);
        if (!existing || (existing.source === "ast" && source === "lsp")) {
            handlerMap.set(name, { handlerName: name, source, detail });
        }
    };

    for (const item of discoveredCompletions) {
        const methodName = extractMethodIdentifier(item);
        if (methodName) {
            registerHandler(methodName, "lsp", item.detail);
        }
    }

    for (const custom of customHandlers) {
        const sanitized = sanitizeRustHandlerName(custom);
        registerHandler(sanitized, "custom", "New Rust mutator stub");
    }

    const visit = (node: WidgetNode) => {
        const events = node.events ?? {};
        const wired = hasAnyWiredEvent(events);
        if (INTERACTIVE_WIDGET_TYPES.has(node.widget_type) || wired) {
            sourceNodes.push({
                id: node.id,
                widgetType: node.widget_type,
                label: getNodeDisplayLabel(node),
                ports: getPortsForWidget(node),
                events,
            });
        }

        for (const key of STANDARD_EVENT_KEYS) {
            const handler = events[key];
            if (handler?.handler_name) {
                registerHandler(handler.handler_name, "ast");
                edges.push({
                    id: `${node.id}::${key}::${handler.handler_name}`,
                    sourceNodeId: node.id,
                    eventKey: key,
                    targetHandlerName: handler.handler_name,
                    message: handler.message,
                    navigateTo: handler.navigate_to,
                });
            }
        }

        if (events.custom_events) {
            for (const [customKey, handler] of Object.entries(events.custom_events)) {
                if (handler?.handler_name) {
                    registerHandler(handler.handler_name, "ast");
                    edges.push({
                        id: `${node.id}::${customKey}::${handler.handler_name}`,
                        sourceNodeId: node.id,
                        eventKey: customKey,
                        targetHandlerName: handler.handler_name,
                        message: handler.message,
                        navigateTo: handler.navigate_to,
                    });
                }
            }
        }

        if (node.children) {
            for (const child of node.children) {
                visit(child);
            }
        }
        if (node.branches) {
            for (const branch of node.branches) {
                for (const child of branch.children) {
                    visit(child);
                }
            }
        }
    };

    visit(doc.root);

    if (handlerMap.size === 0) {
        registerHandler("on_action", "custom", "Default handler stub");
    }

    return {
        sourceNodes,
        targetHandlers: Array.from(handlerMap.values()),
        edges,
    };
}

function isStandardEventKey(key: string): key is StandardEventKey {
    return (STANDARD_EVENT_KEYS as readonly string[]).includes(key);
}

function updateNodeInTree(
    node: WidgetNode,
    targetId: string,
    updater: (n: WidgetNode) => WidgetNode
): WidgetNode {
    if (node.id === targetId) {
        return updater(node);
    }
    let changed = false;
    let nextChildren = node.children;
    if (node.children && node.children.length > 0) {
        const mapped = node.children.map((child) => {
            const updated = updateNodeInTree(child, targetId, updater);
            if (updated !== child) changed = true;
            return updated;
        });
        nextChildren = mapped;
    }
    let nextBranches = node.branches;
    if (node.branches && node.branches.length > 0) {
        const mappedBranches = node.branches.map((branch) => {
            let branchChanged = false;
            const mappedChildren = branch.children.map((child) => {
                const updated = updateNodeInTree(child, targetId, updater);
                if (updated !== child) {
                    branchChanged = true;
                    changed = true;
                }
                return updated;
            });
            return branchChanged ? { ...branch, children: mappedChildren } : branch;
        });
        nextBranches = mappedBranches;
    }
    return changed
        ? {
              ...node,
              ...(nextChildren ? { children: nextChildren } : {}),
              ...(nextBranches ? { branches: nextBranches } : {}),
          }
        : node;
}

export function wireWidgetEvent(
    root: WidgetNode,
    nodeId: string,
    eventKey: string,
    handlerName: string,
    options?: { readonly message?: string; readonly navigateTo?: string }
): WidgetNode {
    const cleanHandler = sanitizeRustHandlerName(handlerName);
    const handlerPayload: EventHandler = {
        handler_name: cleanHandler,
        ...(options?.message ? { message: options.message } : {}),
        ...(options?.navigateTo ? { navigate_to: options.navigateTo } : {}),
    };

    return updateNodeInTree(root, nodeId, (node) => {
        const prevEvents = node.events ?? {};
        if (isStandardEventKey(eventKey)) {
            return {
                ...node,
                events: {
                    ...prevEvents,
                    [eventKey]: handlerPayload,
                },
            };
        }
        return {
            ...node,
            events: {
                ...prevEvents,
                custom_events: {
                    ...(prevEvents.custom_events ?? {}),
                    [eventKey]: handlerPayload,
                },
            },
        };
    });
}

export function unwireWidgetEvent(
    root: WidgetNode,
    nodeId: string,
    eventKey: string
): WidgetNode {
    return updateNodeInTree(root, nodeId, (node) => {
        const prevEvents = node.events;
        if (!prevEvents) {
            return node;
        }
        if (isStandardEventKey(eventKey)) {
            const nextEvents = { ...prevEvents } as Record<string, unknown>;
            delete nextEvents[eventKey];
            return {
                ...node,
                events: nextEvents as unknown as WidgetEvents,
            };
        }
        if (prevEvents.custom_events && eventKey in prevEvents.custom_events) {
            const nextCustom = { ...prevEvents.custom_events };
            delete nextCustom[eventKey];
            const nextEvents: Record<string, unknown> = { ...prevEvents };
            if (Object.keys(nextCustom).length > 0) {
                nextEvents.custom_events = nextCustom;
            } else {
                delete nextEvents.custom_events;
            }
            return {
                ...node,
                events: nextEvents as unknown as WidgetEvents,
            };
        }
        return node;
    });
}

export function computeBezierWirePath(
    x1: number,
    y1: number,
    x2: number,
    y2: number
): string {
    const dx = Math.max(48, Math.abs(x2 - x1) * 0.5);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}
