import type {
    EventHandler,
    RuxDocument,
    ScreenDefinition,
    WidgetEvents,
    WidgetNode,
} from "@ruxel/shared-types";
import { updateNodeProperty } from "./treeTraversal.ts";

export type NavigationAction =
    | { readonly kind: "navigate"; readonly target: string }
    | { readonly kind: "push"; readonly target: string }
    | { readonly kind: "route"; readonly target: string }
    | { readonly kind: "pop" };

export interface StoryboardTriggerItem {
    readonly widgetId: string;
    readonly widgetType: string;
    readonly label: string;
    readonly eventKey: "on_click" | "on_submit";
    readonly action: NavigationAction | null;
}

export interface StoryboardEdge {
    readonly id: string;
    readonly sourceScreenId: string;
    readonly targetScreenId: string;
    readonly sourceWidgetId: string;
    readonly eventKey: "on_click" | "on_submit";
    readonly mode: "navigate" | "push";
}

export interface StoryboardGraph {
    readonly screens: readonly ScreenDefinition[];
    readonly activeScreenId: string;
    readonly edges: readonly StoryboardEdge[];
    readonly triggersByScreen: Readonly<Record<string, readonly StoryboardTriggerItem[]>>;
}

function slugifyId(input: string): string {
    const cleaned = input
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
    return cleaned.length > 0 ? cleaned : "screen";
}

function normalizeRoute(input: string, fallbackSlug: string): string {
    const trimmed = input.trim();
    if (trimmed.length === 0) {
        return `/${fallbackSlug}`;
    }
    return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function parseNavigationAction(value: string | undefined): NavigationAction | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (trimmed === "pop" || trimmed === "back" || trimmed === "nav:pop") {
        return { kind: "pop" };
    }
    if (trimmed.startsWith("navigate:")) {
        const target = trimmed.slice("navigate:".length).trim();
        return target ? { kind: "navigate", target } : null;
    }
    if (trimmed.startsWith("push:")) {
        const target = trimmed.slice("push:".length).trim();
        return target ? { kind: "push", target } : null;
    }
    if (trimmed.startsWith("route:")) {
        const target = trimmed.slice("route:".length).trim();
        return target ? { kind: "route", target } : null;
    }
    if (trimmed.startsWith("/")) {
        return { kind: "route", target: trimmed };
    }
    return { kind: "navigate", target: trimmed };
}

export function formatNavigationAction(action: NavigationAction): string {
    if (action.kind === "pop") {
        return "pop";
    }
    return `${action.kind}:${action.target}`;
}

function getWidgetDisplayLabel(node: WidgetNode): string {
    const textProp = node.properties?.text;
    if (typeof textProp === "string" && textProp.trim().length > 0) {
        return textProp.trim();
    }
    if (textProp && typeof textProp === "object") {
        const record = textProp as Record<string, unknown>;
        if (typeof record.value === "string" && record.value.trim().length > 0) {
            return record.value.trim();
        }
    }
    return node.id;
}

const INTERACTIVE_WIDGET_TYPES = new Set([
    "button",
    "menu_item",
]);

export interface PreviewFlowState {
    readonly screenCount: number;
    readonly transitionCount: number;
    readonly hint: string | null;
}

export function getPreviewFlowState(doc: RuxDocument): PreviewFlowState {
    const graph = extractStoryboardGraph(doc);
    const screenCount = graph.screens.length;
    const transitionCount = graph.edges.length;
    if (screenCount <= 1 || transitionCount === 0) {
        return {
            screenCount,
            transitionCount,
            hint: `Preview Flow is active, but this document has ${screenCount} screen(s) and ${transitionCount} transition(s). Open Storyboard to add a screen and wire a button trigger.`,
        };
    }
    return {
        screenCount,
        transitionCount,
        hint: null,
    };
}

function readEventNavigation(events: WidgetEvents | undefined): {
    readonly eventKey: "on_click" | "on_submit";
    readonly action: NavigationAction | null;
} {
    if (!events) {
        return { eventKey: "on_click", action: null };
    }
    if (events.on_click?.navigate_to) {
        return { eventKey: "on_click", action: parseNavigationAction(events.on_click.navigate_to) };
    }
    if (events.on_submit?.navigate_to) {
        return { eventKey: "on_submit", action: parseNavigationAction(events.on_submit.navigate_to) };
    }
    if (events.navigate) {
        return { eventKey: "on_click", action: parseNavigationAction(events.navigate) };
    }
    return { eventKey: "on_click", action: null };
}

function collectInteractiveTriggers(
    node: WidgetNode,
    results: StoryboardTriggerItem[]
): void {
    const { eventKey, action } = readEventNavigation(node.events);

    if (INTERACTIVE_WIDGET_TYPES.has(node.widget_type) || action !== null) {
        results.push({
            widgetId: node.id,
            widgetType: node.widget_type,
            label: getWidgetDisplayLabel(node),
            eventKey,
            action,
        });
    }

    if (node.branches && node.branches.length > 0) {
        for (const branch of node.branches) {
            for (const child of branch.children) {
                collectInteractiveTriggers(child, results);
            }
        }
    }
    if (node.children) {
        for (const child of node.children) {
            collectInteractiveTriggers(child, results);
        }
    }
}

export function getEffectiveScreens(doc: RuxDocument): readonly ScreenDefinition[] {
    if (doc.screens && doc.screens.length > 0) {
        const activeId = doc.active_screen ?? doc.screens[0].id;
        return doc.screens.map((screen) =>
            screen.id === activeId ? { ...screen, root: doc.root } : screen
        );
    }
    return [
        {
            id: "home",
            name: doc.metadata.app_name || "Home",
            route: "/",
            root: doc.root,
        },
    ];
}

export function extractStoryboardGraph(doc: RuxDocument): StoryboardGraph {
    const screens = getEffectiveScreens(doc);
    const activeScreenId =
        doc.active_screen && screens.some((s) => s.id === doc.active_screen)
            ? doc.active_screen
            : screens[0].id;

    const screensById = new Map(screens.map((s) => [s.id, s]));
    const screensByRoute = new Map(screens.map((s) => [s.route, s]));

    const triggersByScreen: Record<string, StoryboardTriggerItem[]> = {};
    const edges: StoryboardEdge[] = [];

    for (const screen of screens) {
        const triggers: StoryboardTriggerItem[] = [];
        collectInteractiveTriggers(screen.root, triggers);
        triggersByScreen[screen.id] = triggers;

        for (const trigger of triggers) {
            if (!trigger.action || trigger.action.kind === "pop") continue;
            const target =
                trigger.action.kind === "route"
                    ? screensByRoute.get(trigger.action.target)
                    : screensById.get(trigger.action.target);
            if (!target) continue;
            edges.push({
                id: `${screen.id}:${trigger.widgetId}->${target.id}`,
                sourceScreenId: screen.id,
                targetScreenId: target.id,
                sourceWidgetId: trigger.widgetId,
                eventKey: trigger.eventKey,
                mode: trigger.action.kind === "push" ? "push" : "navigate",
            });
        }
    }

    return {
        screens,
        activeScreenId,
        edges,
        triggersByScreen,
    };
}

function ensureScreensArray(doc: RuxDocument): {
    readonly screens: ScreenDefinition[];
    readonly activeScreenId: string;
} {
    if (doc.screens && doc.screens.length > 0) {
        const activeId =
            doc.active_screen && doc.screens.some((s) => s.id === doc.active_screen)
                ? doc.active_screen
                : doc.screens[0].id;
        return {
            screens: doc.screens.map((s) =>
                s.id === activeId ? { ...s, root: doc.root } : s
            ),
            activeScreenId: activeId,
        };
    }
    const homeScreen: ScreenDefinition = {
        id: "home",
        name: doc.metadata.app_name || "Home",
        route: "/",
        root: doc.root,
    };
    return {
        screens: [homeScreen],
        activeScreenId: homeScreen.id,
    };
}

function createStarterScreenRoot(screenId: string, title: string): WidgetNode {
    return {
        id: `${screenId}_root`,
        widget_type: "v_box",
        properties: {
            background_color: "surface",
        },
        layout: {
            dimensions: {
                width: { type: "fill", value: 1 },
                height: { type: "fill", value: 1 },
            },
            spacing: {
                padding: { top: 24, right: 24, bottom: 24, left: 24 },
            },
            container: {
                type: "flex",
                direction: "column",
                gap: 12,
                align_items: "flex_start",
            },
        },
        events: {},
        bindings: {},
        children: [
            {
                id: `${screenId}_heading`,
                widget_type: "label",
                properties: {
                    text: title,
                    font_size: 22,
                    text_color: "on_surface",
                },
                events: {},
                bindings: {},
                children: [],
            },
            {
                id: `${screenId}_back_btn`,
                widget_type: "button",
                properties: {
                    text: "Back",
                },
                events: {
                    on_click: {
                        handler_name: "navigate_back",
                        navigate_to: "pop",
                    },
                },
                bindings: {},
                children: [],
            },
        ],
    };
}

export function addScreen(
    doc: RuxDocument,
    name: string,
    route?: string
): { readonly doc: RuxDocument; readonly screenId: string } {
    const { screens, activeScreenId } = ensureScreensArray(doc);
    const trimmedName = name.trim() || `Screen ${screens.length + 1}`;
    const baseSlug = slugifyId(trimmedName);
    const existingIds = new Set(screens.map((s) => s.id));
    let screenId = baseSlug;
    let counter = 2;
    while (existingIds.has(screenId)) {
        screenId = `${baseSlug}_${counter}`;
        counter += 1;
    }

    const newScreen: ScreenDefinition = {
        id: screenId,
        name: trimmedName,
        route: normalizeRoute(route ?? "", screenId),
        root: createStarterScreenRoot(screenId, trimmedName),
    };

    return {
        doc: {
            ...doc,
            screens: [...screens, newScreen],
            active_screen: activeScreenId,
        },
        screenId,
    };
}

export function deleteScreen(doc: RuxDocument, screenId: string): RuxDocument {
    if (!doc.screens || doc.screens.length <= 1) {
        return doc;
    }
    const { screens, activeScreenId } = ensureScreensArray(doc);
    const remaining = screens.filter((s) => s.id !== screenId);
    if (remaining.length === 0 || remaining.length === screens.length) {
        return doc;
    }
    const nextActive =
        activeScreenId === screenId
            ? remaining[0]
            : remaining.find((s) => s.id === activeScreenId) ?? remaining[0];
    return {
        ...doc,
        screens: remaining,
        active_screen: nextActive.id,
        root: nextActive.root,
    };
}

export function updateScreenMeta(
    doc: RuxDocument,
    screenId: string,
    updates: {
        readonly name?: string;
        readonly route?: string;
        readonly transition?: string;
    }
): RuxDocument {
    const { screens, activeScreenId } = ensureScreensArray(doc);
    return {
        ...doc,
        active_screen: activeScreenId,
        screens: screens.map((s) => {
            if (s.id !== screenId) return s;
            return {
                ...s,
                ...(updates.name !== undefined ? { name: updates.name } : {}),
                ...(updates.route !== undefined ? { route: normalizeRoute(updates.route, s.id) } : {}),
                ...(updates.transition !== undefined ? { transition: updates.transition } : {}),
            };
        }),
    };
}

export function setActiveScreen(doc: RuxDocument, targetScreenId: string): RuxDocument {
    const { screens } = ensureScreensArray(doc);
    const target = screens.find((s) => s.id === targetScreenId);
    if (!target) {
        return doc;
    }
    return {
        ...doc,
        screens,
        active_screen: target.id,
        root: target.root,
    };
}

function withEventNavigation(
    events: WidgetEvents | undefined,
    eventKey: "on_click" | "on_submit",
    navigateTo: string,
    handlerFallback: string
): WidgetEvents {
    const existing = events?.[eventKey];
    const updatedHandler: EventHandler = {
        handler_name: existing?.handler_name ?? handlerFallback,
        ...(existing?.message ? { message: existing.message } : {}),
        navigate_to: navigateTo,
    };
    return {
        ...(events ?? {}),
        [eventKey]: updatedHandler,
    };
}

export function linkWidgetToScreen(
    doc: RuxDocument,
    sourceScreenId: string,
    widgetId: string,
    targetScreenId: string,
    eventKey: "on_click" | "on_submit" = "on_click",
    mode: "navigate" | "push" = "navigate"
): RuxDocument {
    const { screens, activeScreenId } = ensureScreensArray(doc);
    const navigateTo = formatNavigationAction({ kind: mode, target: targetScreenId });

    const nextScreens = screens.map((screen) => {
        if (screen.id !== sourceScreenId) return screen;
        const nextRoot = updateNodeProperty(screen.root, widgetId, (node) => ({
            ...node,
            events: withEventNavigation(
                node.events,
                eventKey,
                navigateTo,
                `${mode}_${targetScreenId}`
            ),
        }));
        return {
            ...screen,
            root: nextRoot,
        };
    });

    const active = nextScreens.find((s) => s.id === activeScreenId) ?? nextScreens[0];
    return {
        ...doc,
        screens: nextScreens,
        active_screen: active.id,
        root: active.root,
    };
}

export function linkWidgetToPop(
    doc: RuxDocument,
    sourceScreenId: string,
    widgetId: string,
    eventKey: "on_click" | "on_submit" = "on_click"
): RuxDocument {
    const { screens, activeScreenId } = ensureScreensArray(doc);
    const nextScreens = screens.map((screen) => {
        if (screen.id !== sourceScreenId) return screen;
        const nextRoot = updateNodeProperty(screen.root, widgetId, (node) => ({
            ...node,
            events: withEventNavigation(node.events, eventKey, "pop", "navigate_back"),
        }));
        return {
            ...screen,
            root: nextRoot,
        };
    });

    const active = nextScreens.find((s) => s.id === activeScreenId) ?? nextScreens[0];
    return {
        ...doc,
        screens: nextScreens,
        active_screen: active.id,
        root: active.root,
    };
}

export function unlinkWidgetTransition(
    doc: RuxDocument,
    sourceScreenId: string,
    widgetId: string,
    eventKey: "on_click" | "on_submit" = "on_click"
): RuxDocument {
    const { screens, activeScreenId } = ensureScreensArray(doc);
    const nextScreens = screens.map((screen) => {
        if (screen.id !== sourceScreenId) return screen;
        const nextRoot = updateNodeProperty(screen.root, widgetId, (node) => {
            const current = node.events?.[eventKey];
            const cleanedHandler: EventHandler | undefined = current
                ? {
                      handler_name: current.handler_name,
                      ...(current.message ? { message: current.message } : {}),
                  }
                : undefined;
            const nextEvents: WidgetEvents = {
                ...(node.events ?? {}),
                ...(cleanedHandler ? { [eventKey]: cleanedHandler } : {}),
                navigate: undefined,
            };
            return {
                ...node,
                events: nextEvents,
            };
        });
        return {
            ...screen,
            root: nextRoot,
        };
    });

    const active = nextScreens.find((s) => s.id === activeScreenId) ?? nextScreens[0];
    return {
        ...doc,
        screens: nextScreens,
        active_screen: active.id,
        root: active.root,
    };
}

export function resolveTransitionTarget(
    doc: RuxDocument,
    node: WidgetNode
): ScreenDefinition | "pop" | null {
    const { action } = readEventNavigation(node.events);
    if (!action) return null;
    if (action.kind === "pop") return "pop";

    const screens = getEffectiveScreens(doc);
    if (action.kind === "route") {
        return screens.find((s) => s.route === action.target) ?? null;
    }
    return screens.find((s) => s.id === action.target) ?? null;
}
