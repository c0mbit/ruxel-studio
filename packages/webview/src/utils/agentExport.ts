import type {
    CanvasAnnotation,
    RuxDocument,
    TargetFramework,
    WidgetNode,
} from "@ruxel/shared-types";

export const ANNOTATION_CATEGORIES = [
    "layout",
    "spacing",
    "token",
    "component",
    "copy",
    "state",
    "bug",
] as const;

export type AnnotationCategory = (typeof ANNOTATION_CATEGORIES)[number];

interface WireframeNodePreview {
    readonly id: string;
    readonly widget_type: string;
    readonly slot?: string;
    readonly layout: {
        readonly width?: string;
        readonly height?: string;
        readonly padding?: string;
        readonly gap?: number;
        readonly direction?: string;
    };
    readonly props?: Readonly<Record<string, string>>;
    readonly active_branch?: string;
    readonly branches?: Readonly<Record<string, readonly WireframeNodePreview[]>>;
    readonly children?: readonly WireframeNodePreview[];
}

function summarizePropValue(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    if (typeof value === "object") {
        const record = value as Record<string, unknown>;
        if (typeof record.value === "string") return record.value;
        if (typeof record.static === "string") return record.static;
        if (typeof record.binding === "string") return `{{${record.binding}}}`;
    }
    return null;
}

function formatSize(size: { readonly type: string; readonly value?: number } | undefined): string | undefined {
    if (!size) return undefined;
    if (size.type === "fixed") return `${size.value ?? 0}px`;
    if (size.type === "percentage") return `${size.value ?? 0}%`;
    if (size.type === "fill") return `fill(${size.value ?? 1})`;
    return size.type;
}

function toPreviewNode(node: WidgetNode): WireframeNodePreview {
    const props: Record<string, string> = {};
    if (node.properties) {
        for (const [key, rawValue] of Object.entries(node.properties)) {
            const summary = summarizePropValue(rawValue);
            if (summary !== null && summary.length > 0) {
                props[key] = summary;
            }
        }
    }

    const layout: {
        width?: string;
        height?: string;
        padding?: string;
        gap?: number;
        direction?: string;
    } = {};

    if (node.layout) {
        const width = formatSize(node.layout.dimensions?.width);
        if (width) {
            layout.width = width;
        }
        const height = formatSize(node.layout.dimensions?.height);
        if (height) {
            layout.height = height;
        }
        if (node.layout.spacing?.padding) {
            const p = node.layout.spacing.padding;
            layout.padding = `${p.top ?? 0} ${p.right ?? 0} ${p.bottom ?? 0} ${p.left ?? 0}`;
        }
        if (node.layout.container?.type === "flex") {
            const gapVal = node.layout.container.gap;
            if (typeof gapVal === "number") {
                layout.gap = gapVal;
            }
            const dirVal = node.layout.container.direction;
            if (typeof dirVal === "string") {
                layout.direction = dirVal;
            }
        }
    }

    const branches: Record<string, WireframeNodePreview[]> = {};
    if (node.branches && node.branches.length > 0) {
        for (const branch of node.branches) {
            branches[branch.label] = branch.children.map(toPreviewNode);
        }
    }

    return {
        id: node.id,
        widget_type: node.widget_type,
        ...(node.slot ? { slot: node.slot } : {}),
        layout,
        ...(Object.keys(props).length > 0 ? { props } : {}),
        ...(node.active_branch ? { active_branch: node.active_branch } : {}),
        ...(Object.keys(branches).length > 0 ? { branches } : {}),
        ...(node.children && node.children.length > 0
            ? { children: node.children.map(toPreviewNode) }
            : {}),
    };
}

export function buildClientWireframePreviewJson(
    doc: RuxDocument,
    framework: TargetFramework
): string {
    const palette =
        doc.theme.active_scheme === "dark"
            ? doc.theme.color_palettes.dark
            : doc.theme.color_palettes.light;

    const payload = {
        schema: "ruxel.agent_wireframe.v1",
        app_name: doc.metadata.app_name,
        target_framework: framework,
        window: {
            width: doc.window.initial_width,
            height: doc.window.initial_height,
        },
        design_tokens: {
            active_scheme: doc.theme.active_scheme,
            colors: {
                primary: palette.primary,
                secondary: palette.secondary,
                background: palette.background,
                surface: palette.surface,
                on_surface: palette.on_surface,
                error: palette.error,
                outline: palette.outline,
            },
            spacing: doc.theme.spacing,
            border_radii: doc.theme.border_radii,
        },
        screens: (doc.screens ?? []).map((s) => ({
            id: s.id,
            name: s.name,
            route: s.route,
        })),
        prefabs: Object.keys(doc.components ?? {}),
        annotations: doc.annotations ?? [],
        hierarchy: toPreviewNode(doc.root),
    };

    return JSON.stringify(payload, null, 2);
}

export function estimateTokenCount(text: string): number {
    return Math.ceil(text.length / 4);
}

export function createAnnotationId(existing: readonly CanvasAnnotation[]): string {
    const used = new Set(existing.map((item) => item.id));
    let index = existing.length + 1;
    while (used.has(`pin_${index}`)) {
        index += 1;
    }
    return `pin_${index}`;
}

export function addCanvasAnnotation(
    doc: RuxDocument,
    widgetId: string,
    note: string,
    category?: string
): RuxDocument {
    const existing = doc.annotations ?? [];
    const trimmedNote = note.trim();
    const newAnnotation: CanvasAnnotation = {
        id: createAnnotationId(existing),
        widget_id: widgetId,
        note: trimmedNote.length > 0 ? trimmedNote : "Review widget layout",
        ...(category ? { category } : {}),
        resolved: false,
        created_at: new Date().toISOString(),
    };
    return {
        ...doc,
        annotations: [...existing, newAnnotation],
    };
}

export function updateCanvasAnnotation(
    doc: RuxDocument,
    annotationId: string,
    updates: { readonly note?: string; readonly category?: string }
): RuxDocument {
    const existing = doc.annotations ?? [];
    return {
        ...doc,
        annotations: existing.map((item) => {
            if (item.id !== annotationId) return item;
            return {
                ...item,
                ...(updates.note !== undefined ? { note: updates.note } : {}),
                ...(updates.category !== undefined ? { category: updates.category } : {}),
            };
        }),
    };
}

export function toggleAnnotationResolved(
    doc: RuxDocument,
    annotationId: string
): RuxDocument {
    const existing = doc.annotations ?? [];
    return {
        ...doc,
        annotations: existing.map((item) =>
            item.id === annotationId ? { ...item, resolved: !item.resolved } : item
        ),
    };
}

export function removeCanvasAnnotation(
    doc: RuxDocument,
    annotationId: string
): RuxDocument {
    const existing = doc.annotations ?? [];
    return {
        ...doc,
        annotations: existing.filter((item) => item.id !== annotationId),
    };
}

export function getActiveAnnotations(doc: RuxDocument): readonly CanvasAnnotation[] {
    return (doc.annotations ?? []).filter((item) => !item.resolved);
}

export function getWidgetAnnotations(
    doc: RuxDocument,
    widgetId: string
): readonly CanvasAnnotation[] {
    return (doc.annotations ?? []).filter((item) => item.widget_id === widgetId);
}

function findNodeInTree(node: WidgetNode, widgetId: string): WidgetNode | null {
    if (node.id === widgetId) {
        return node;
    }
    if (node.children) {
        for (const child of node.children) {
            const found = findNodeInTree(child, widgetId);
            if (found) return found;
        }
    }
    if (node.branches) {
        for (const branch of node.branches) {
            for (const child of branch.children) {
                const found = findNodeInTree(child, widgetId);
                if (found) return found;
            }
        }
    }
    return null;
}

export function buildClientAgentFeedbackPrompt(
    doc: RuxDocument,
    framework: TargetFramework
): string {
    const activePins = getActiveAnnotations(doc);
    const palette =
        doc.theme.active_scheme === "dark"
            ? doc.theme.color_palettes.dark
            : doc.theme.color_palettes.light;

    const lines: string[] = [
        `# Ruxel Studio Feedback Prompt — ${doc.metadata.app_name} (${framework})`,
        "",
        `Active design tokens: primary=${palette.primary}, surface=${palette.surface}, background=${palette.background}, text=${palette.on_background}, spacing.md=${doc.theme.spacing.md}px, radius.md=${doc.theme.border_radii.md}px.`,
        "",
    ];

    if (activePins.length === 0) {
        lines.push("No active feedback pins.");
        return `${lines.join("\n")}\n`;
    }

    lines.push("## Requested UI Changes");
    const structuredPins = activePins.map((pin, idx) => {
        const node = findNodeInTree(doc.root, pin.widget_id);
        const widgetType = node?.widget_type ?? "unknown";
        const category = pin.category ?? "general";
        lines.push(
            `${idx + 1}. \`[${category}]\` **${pin.widget_id}** (\`${widgetType}\`): ${pin.note}`
        );
        return {
            index: idx + 1,
            id: pin.id,
            widget_id: pin.widget_id,
            note: pin.note,
            category,
            widget_type: widgetType,
        };
    });

    lines.push("");
    lines.push("## Structured Pin Context (JSON)");
    lines.push("```json");
    lines.push(JSON.stringify(structuredPins, null, 2));
    lines.push("```");
    return `${lines.join("\n")}\n`;
}
