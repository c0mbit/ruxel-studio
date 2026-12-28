import type { ProjectMetadata, TargetFramework } from "./metadata";
import type { WindowConfig } from "./window";
import type { AssetRegistry } from "./asset";
import { type ThemeConfig, createDefaultTheme } from "./theme";
import type { WidgetLayout } from "./layout";
import type {
    AnimationDefinition,
    WidgetBindings,
    WidgetEvents,
    WidgetNode,
    WidgetProperties,
    WidgetType,
} from "./widget";

export interface I18nConfig {
    readonly default_locale: string;
    readonly locales: Record<string, Record<string, string>>;
}

export interface ComponentDefinition {
    readonly name: string;
    readonly root: WidgetNode;
    readonly file_path?: string;
    readonly description?: string;
    readonly props?: readonly string[];
}

export interface CanvasAnnotation {
    readonly id: string;
    readonly widget_id: string;
    readonly note: string;
    readonly category?: string;
    readonly resolved: boolean;
    readonly created_at?: string;
}

export interface ScreenDefinition {
    readonly id: string;
    readonly name: string;
    readonly route: string;
    readonly root: WidgetNode;
    readonly transition?: string;
}

export interface RuxDocument {
    readonly $schema?: string;
    readonly schema_version?: string;
    readonly version?: string;
    readonly metadata: ProjectMetadata;
    readonly window: WindowConfig;
    readonly assets: AssetRegistry;
    readonly i18n?: I18nConfig;
    readonly theme: ThemeConfig;
    readonly root: WidgetNode;
    readonly components?: Readonly<Record<string, ComponentDefinition>>;
    readonly annotations?: readonly CanvasAnnotation[];
    readonly screens?: readonly ScreenDefinition[];
    readonly active_screen?: string;
    readonly type?: WidgetType;
    readonly props?: WidgetProperties;
    readonly children?: readonly WidgetNode[];
}

function stripInternalCrdtKeysFromNode(
    node: WidgetNode | Record<string, unknown>
): WidgetNode {
    if (!node || typeof node !== "object") {
        return node as WidgetNode;
    }
    const raw = node as Record<string, unknown>;
    const {
        _order: _crdtOrder,
        children: rawChildren,
        branches: rawBranches,
        ...rest
    } = raw;
    const cleanedChildren = Array.isArray(rawChildren)
        ? (rawChildren as (WidgetNode | Record<string, unknown>)[]).map((child) =>
              stripInternalCrdtKeysFromNode(child)
          )
        : undefined;
    const cleanedBranches = Array.isArray(rawBranches)
        ? (rawBranches as Record<string, unknown>[]).map((branch) => ({
              ...branch,
              children: Array.isArray(branch.children)
                  ? (branch.children as (WidgetNode | Record<string, unknown>)[]).map((child) =>
                        stripInternalCrdtKeysFromNode(child)
                    )
                  : [],
          }))
        : undefined;
    return {
        ...rest,
        ...(cleanedChildren !== undefined ? { children: cleanedChildren } : {}),
        ...(cleanedBranches !== undefined ? { branches: cleanedBranches } : {}),
    } as unknown as WidgetNode;
}

export interface ParsedRuxResult {
    readonly document: RuxDocument | null;
    readonly status: "empty" | "loaded" | "syntax_error";
    readonly parseError?: string;
}

export function parseRuxDocumentWithError(rawJson: string): ParsedRuxResult {
    if (!rawJson || rawJson.trim().length === 0) {
        return { document: null, status: "empty" };
    }
    let raw: unknown;
    try {
        raw = JSON.parse(rawJson);
    } catch (err) {
        return {
            document: null,
            status: "syntax_error",
            parseError: err instanceof Error ? err.message : String(err),
        };
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {
            document: null,
            status: "syntax_error",
            parseError: "Document root must be a JSON object.",
        };
    }
    const record = raw as Record<string, unknown>;
    const candidateRoot =
        record.root && typeof record.root === "object" && !Array.isArray(record.root)
            ? (record.root as Record<string, unknown>)
            : record;
    const hasWidgetShape =
        typeof candidateRoot.widget_type === "string" ||
        typeof candidateRoot.type === "string" ||
        Boolean(record.root && typeof record.root === "object");
    if (!hasWidgetShape) {
        return {
            document: null,
            status: "syntax_error",
            parseError: "Missing 'root' widget definition.",
        };
    }
    const parsed = parseRuxDocumentNormalized(record);
    return { document: parsed, status: "loaded" };
}

export function parseRuxDocument(rawJson: string): RuxDocument | null {
    return parseRuxDocumentWithError(rawJson).document;
}

function parseRuxDocumentNormalized(record: Record<string, unknown>): RuxDocument {
        const rawMeta =
            record.metadata && typeof record.metadata === "object"
                ? (record.metadata as Record<string, unknown>)
                : {};
        const schemaVersion = (record.schema_version ??
            rawMeta.schema_version ??
            "1.0.0") as string;
        const appName = (rawMeta.app_name ?? rawMeta.name ?? "RuxelApp") as string;
        const appVersion = (record.version ??
            rawMeta.app_version ??
            rawMeta.version ??
            "0.1.0") as string;
        const targetFrameworks = Array.isArray(rawMeta.target_frameworks)
            ? rawMeta.target_frameworks
            : ["iced"];

        const {
            schema_version: _metaSchemaVer,
            app_name: _metaAppName,
            name: _metaName,
            app_version: _metaAppVer,
            version: _metaVer,
            target_frameworks: _metaTargets,
            description: _metaDesc,
            authors: _metaAuthors,
            author: _metaAuthor,
            license: _metaLicense,
            ...unknownMetaKeys
        } = rawMeta;

        const metadata: ProjectMetadata = {
            ...unknownMetaKeys,
            schema_version: schemaVersion,
            app_name: appName,
            app_version: appVersion,
            target_frameworks: targetFrameworks as readonly TargetFramework[],
            ...(rawMeta.description
                ? { description: String(rawMeta.description) }
                : {}),
            ...(Array.isArray(rawMeta.authors)
                ? { authors: rawMeta.authors as readonly string[] }
                : rawMeta.author
                  ? {
                        authors: [String(rawMeta.author)],
                    }
                  : {}),
            ...(rawMeta.license ? { license: String(rawMeta.license) } : {}),
        };

        const window: WindowConfig =
            record.window && typeof record.window === "object"
                ? (record.window as WindowConfig)
                : {
                      title: "Ruxel Studio Window",
                      initial_width: 800,
                      initial_height: 600,
                      resizable: true,
                      scale_mode: "logical",
                      transparent: false,
                      decorations: true,
                      always_on_top: false,
                      fullscreen: false,
                  };

        const assets =
            record.assets && typeof record.assets === "object"
                ? (record.assets as AssetRegistry)
                : { fonts: [], icons: [], images: [] };

        const theme =
            record.theme && typeof record.theme === "object"
                ? (record.theme as ThemeConfig)
                : createDefaultTheme();

        const rawRoot = (
            record.root && typeof record.root === "object" ? record.root : record
        ) as Record<string, unknown>;
        const rootWidgetType = (rawRoot.widget_type ??
            rawRoot.type ??
            "v_box") as WidgetType;
        const rootProps = (rawRoot.properties ??
            rawRoot.props ??
            {}) as WidgetProperties;
        const rootChildren = Array.isArray(rawRoot.children)
            ? (rawRoot.children as (WidgetNode | Record<string, unknown>)[]).map((child) =>
                  stripInternalCrdtKeysFromNode(child)
              )
            : [];

        const {
            id: _rootId,
            widget_type: _rootWt,
            type: _rootLegacyType,
            properties: _rootPropsKey,
            props: _rootLegacyProps,
            layout: _rootLayout,
            events: _rootEvents,
            bindings: _rootBindings,
            animations: _rootAnims,
            slot: _rootSlot,
            children: _rootChildren,
            _order: _rootCrdtOrder,
            ...unknownRootKeys
        } = rawRoot;

        const root: WidgetNode = {
            ...unknownRootKeys,
            id: typeof rawRoot.id === "string" ? rawRoot.id : "root",
            widget_type: rootWidgetType,
            properties: rootProps,
            ...(rawRoot.layout && typeof rawRoot.layout === "object"
                ? { layout: rawRoot.layout as WidgetLayout }
                : {}),
            ...(rawRoot.events && typeof rawRoot.events === "object"
                ? { events: rawRoot.events as WidgetEvents }
                : {}),
            ...(rawRoot.bindings && typeof rawRoot.bindings === "object"
                ? { bindings: rawRoot.bindings as WidgetBindings }
                : {}),
            ...(Array.isArray(rawRoot.animations)
                ? { animations: rawRoot.animations as readonly AnimationDefinition[] }
                : {}),
            ...(typeof rawRoot.slot === "string" ? { slot: rawRoot.slot } : {}),
            children: rootChildren,
        };

        const {
            $schema: _docSchema,
            schema_version: _docSchemaVer,
            version: _docVer,
            metadata: _docMeta,
            window: _docWindow,
            assets: _docAssets,
            theme: _docTheme,
            root: _docRoot,
            components: _docComponents,
            annotations: _docAnnotations,
            screens: _docScreens,
            active_screen: _docActiveScreen,
            i18n: _docI18n,
            type: _docLegacyType,
            props: _docLegacyProps,
            children: _docLegacyChildren,
            ...unknownTopKeys
        } = record;

        const parsedComponents =
            record.components && typeof record.components === "object"
                ? Object.fromEntries(
                      Object.entries(
                          record.components as Record<string, ComponentDefinition & Record<string, unknown>>
                      ).map(([key, comp]) => [
                          key,
                          comp && typeof comp === "object" && comp.root && typeof comp.root === "object"
                              ? { ...comp, root: stripInternalCrdtKeysFromNode(comp.root) }
                              : comp,
                      ])
                  )
                : undefined;

        const parsedAnnotations = Array.isArray(record.annotations)
            ? (record.annotations as readonly CanvasAnnotation[])
            : undefined;
        const parsedScreens = Array.isArray(record.screens)
            ? (record.screens as Record<string, unknown>[]).map((s) => ({
                  id: String(s.id ?? ""),
                  name: String(s.name ?? s.id ?? ""),
                  route: String(s.route ?? "/"),
                  root: stripInternalCrdtKeysFromNode((s.root ?? { id: "root", widget_type: "v_box", properties: {}, children: [] }) as WidgetNode),
                  ...(typeof s.transition === "string" ? { transition: s.transition } : {}),
              }))
            : undefined;
        const parsedActiveScreen =
            typeof record.active_screen === "string" ? record.active_screen : undefined;

        return {
            ...unknownTopKeys,
            $schema:
                typeof record.$schema === "string" ? record.$schema : undefined,
            schema_version: schemaVersion,
            version: appVersion,
            metadata,
            window,
            assets,
            theme,
            ...(parsedComponents
                ? { components: parsedComponents as Record<string, ComponentDefinition> }
                : {}),
            ...(parsedAnnotations && parsedAnnotations.length > 0
                ? { annotations: parsedAnnotations }
                : {}),
            ...(parsedScreens && parsedScreens.length > 0
                ? { screens: parsedScreens }
                : {}),
            ...(parsedActiveScreen ? { active_screen: parsedActiveScreen } : {}),
            ...(record.i18n && typeof record.i18n === "object"
                ? { i18n: record.i18n as I18nConfig }
                : {}),
            root,
        };
}

const SUPPORTED_TARGET_FRAMEWORKS: readonly TargetFramework[] = [
    "iced",
    "egui",
    "slint",
    "dioxus",
    "fyne",
    "flet",
];

function buildOrderedFrameworks(primary: TargetFramework): readonly TargetFramework[] {
    return [primary, ...SUPPORTED_TARGET_FRAMEWORKS.filter((fw) => fw !== primary)];
}

export function createBlankCanvasDocument(
    fileName?: string,
    targetFramework: TargetFramework = "iced"
): RuxDocument {
    const rawName = fileName
        ? fileName.replace(/^.*[\\/]/, "").replace(/\.rux$/, "")
        : "RuxelApp";
    const appName = rawName.replace(/[^a-zA-Z0-9_]/g, "") || "RuxelApp";

    return {
        $schema: "https://ruxel.dev/schemas/rux-document.schema.json",
        schema_version: "1.0.0",
        version: "0.1.0",
        metadata: {
            schema_version: "1.0.0",
            app_name: appName,
            app_version: "0.1.0",
            target_frameworks: buildOrderedFrameworks(targetFramework),
            description: "Blank UI document created with Ruxel Studio",
            authors: ["Developer"],
            license: "MIT",
        },
        window: {
            title: `${appName} — Ruxel Studio`,
            initial_width: 800,
            initial_height: 600,
            resizable: true,
            scale_mode: "logical",
            transparent: false,
            decorations: true,
            always_on_top: false,
            fullscreen: false,
        },
        assets: {
            fonts: [],
            icons: [],
            images: [],
        },
        theme: createDefaultTheme(),
        root: {
            id: "root",
            widget_type: "v_box",
            properties: {
                background_color: "theme:background",
            },
            layout: {
                container: {
                    type: "flex",
                    direction: "column",
                    align_items: "stretch",
                    justify_content: "start",
                    gap: 12,
                },
                spacing: {
                    padding: { top: 24, bottom: 24, left: 24, right: 24 },
                },
            },
            events: {},
            bindings: {},
            animations: [],
            children: [],
        },
    };
}

export function createDefaultStarterDocument(
    fileName?: string,
    targetFramework: TargetFramework = "iced"
): RuxDocument {
    const rawName = fileName
        ? fileName.replace(/^.*[\\/]/, "").replace(/\.rux$/, "")
        : "RuxelApp";
    const appName = rawName.replace(/[^a-zA-Z0-9_]/g, "") || "RuxelApp";

    return {
        $schema: "https://ruxel.dev/schemas/rux-document.schema.json",
        schema_version: "1.0.0",
        version: "0.1.0",
        metadata: {
            schema_version: "1.0.0",
            app_name: appName,
            app_version: "0.1.0",
            target_frameworks: buildOrderedFrameworks(targetFramework),
            description: "Starter UI document created with Ruxel Studio",
            authors: ["Developer"],
            license: "MIT",
        },
        window: {
            title: `${appName} — Ruxel Studio`,
            initial_width: 800,
            initial_height: 600,
            resizable: true,
            scale_mode: "logical",
            transparent: false,
            decorations: true,
            always_on_top: false,
            fullscreen: false,
        },
        assets: {
            fonts: [],
            icons: [],
            images: [],
        },
        theme: createDefaultTheme(),
        root: {
            id: "root",
            widget_type: "v_box",
            properties: {
                background_color: "theme:background",
            },
            layout: {
                container: {
                    type: "flex",
                    direction: "column",
                    align_items: "center",
                    justify_content: "center",
                    gap: 16,
                },
                spacing: {
                    padding: { top: 24, bottom: 24, left: 24, right: 24 },
                },
            },
            events: {},
            bindings: {},
            animations: [],
            children: [
                {
                    id: "welcome_title",
                    widget_type: "label",
                    properties: {
                        text: "Welcome to Ruxel Studio",
                        font_size: 24,
                        font_weight: "bold",
                        text_color: "theme:text",
                    },
                    events: {},
                    bindings: {},
                    animations: [],
                    children: [],
                },
                {
                    id: "welcome_subtitle",
                    widget_type: "label",
                    properties: {
                        text: "Drag widgets from the palette or start designing",
                        font_size: 14,
                        text_color: "theme:text_muted",
                    },
                    events: {},
                    bindings: {},
                    animations: [],
                    children: [],
                },
                {
                    id: "action_button",
                    widget_type: "button",
                    properties: {
                        text: "Get Started",
                        background_color: "theme:primary",
                        text_color: "theme:on_primary",
                        corner_radius: 6,
                    },
                    events: {
                        on_click: {
                            handler_name: "on_get_started_click",
                        },
                    },
                    bindings: {},
                    animations: [],
                    children: [],
                },
            ],
        },
    };
}

export function cleanWidgetNodeForSerialization(
    node: WidgetNode | Record<string, unknown>
): WidgetNode {
    const raw = { ...node } as Record<string, unknown>;
    const widgetType = (raw.widget_type ?? raw.type ?? "v_box") as WidgetType;
    const properties = (raw.properties ?? raw.props ?? {}) as WidgetProperties;

    const {
        type: _legacyType,
        props: _legacyProps,
        id: rawId,
        widget_type: _wt,
        slot: rawSlot,
        properties: _props,
        layout: rawLayout,
        events: rawEvents,
        bindings: rawBindings,
        animations: rawAnimations,
        children: rawChildren,
        branches: rawBranches,
        active_branch: rawActiveBranch,
        _order: _crdtOrder,
        ...unknownKeys
    } = raw;

    const cleaned: WidgetNode = {
        ...unknownKeys,
        id: typeof rawId === "string" ? rawId : "root",
        widget_type: widgetType,
        ...(typeof rawSlot === "string" ? { slot: rawSlot } : {}),
        properties,
        ...(rawLayout && typeof rawLayout === "object"
            ? { layout: rawLayout as WidgetNode["layout"] }
            : {}),
        ...(rawEvents && typeof rawEvents === "object"
            ? { events: rawEvents as WidgetNode["events"] }
            : {}),
        ...(rawBindings && typeof rawBindings === "object"
            ? { bindings: rawBindings as WidgetNode["bindings"] }
            : {}),
        ...(Array.isArray(rawAnimations)
            ? { animations: rawAnimations as WidgetNode["animations"] }
            : {}),
        ...(Array.isArray(rawChildren)
            ? {
                  children: (rawChildren as (WidgetNode | Record<string, unknown>)[]).map(
                      (c) => cleanWidgetNodeForSerialization(c)
                  ),
              }
            : {}),
        ...(Array.isArray(rawBranches)
            ? {
                  branches: (rawBranches as Record<string, unknown>[]).map((b) => ({
                      id: String(b.id ?? ""),
                      label: String(b.label ?? b.id ?? ""),
                      ...(typeof b.condition_expr === "string"
                          ? { condition_expr: b.condition_expr }
                          : {}),
                      children: Array.isArray(b.children)
                          ? (b.children as (WidgetNode | Record<string, unknown>)[]).map((c) =>
                                cleanWidgetNodeForSerialization(c)
                            )
                          : [],
                  })),
              }
            : {}),
        ...(typeof rawActiveBranch === "string"
            ? { active_branch: rawActiveBranch }
            : {}),
    };

    return cleaned;
}

export function cleanDocumentForSerialization(
    doc: RuxDocument | Record<string, unknown>
): RuxDocument {
    const raw = { ...doc } as Record<string, unknown>;

    const rawMeta = (
        raw.metadata && typeof raw.metadata === "object"
            ? raw.metadata
            : {}
    ) as Record<string, unknown>;
    const appName = String(rawMeta.app_name ?? rawMeta.name ?? "RuxelApp");
    const appVersion = String(
        raw.version ?? rawMeta.app_version ?? rawMeta.version ?? "0.1.0"
    );
    const schemaVersion = String(
        raw.schema_version ?? rawMeta.schema_version ?? "1.0.0"
    );
    const authors = Array.isArray(rawMeta.authors)
        ? (rawMeta.authors as readonly string[])
        : rawMeta.author
          ? [String(rawMeta.author)]
          : [];

    const {
        schema_version: _metaSchemaVer,
        app_name: _metaAppName,
        name: _metaName,
        app_version: _metaAppVer,
        version: _metaVer,
        target_frameworks: _metaTargets,
        description: _metaDesc,
        authors: _metaAuthors,
        author: _metaAuthor,
        license: _metaLicense,
        created_at: _metaCreatedAt,
        updated_at: _metaUpdatedAt,
        ...unknownMetaKeys
    } = rawMeta;

    const metadata: ProjectMetadata = {
        ...unknownMetaKeys,
        schema_version: schemaVersion,
        app_name: appName,
        app_version: appVersion,
        target_frameworks: (Array.isArray(rawMeta.target_frameworks)
            ? rawMeta.target_frameworks
            : ["iced"]) as readonly (
            | "iced"
            | "egui"
            | "slint"
            | "dioxus"
            | "fyne"
            | "flet"
        )[],
        ...(rawMeta.description ? { description: String(rawMeta.description) } : {}),
        ...(authors.length > 0 ? { authors } : {}),
        ...(rawMeta.license ? { license: String(rawMeta.license) } : {}),
        ...(rawMeta.created_at ? { created_at: String(rawMeta.created_at) } : {}),
        ...(rawMeta.updated_at ? { updated_at: String(rawMeta.updated_at) } : {}),
    };

    const rootNode =
        raw.root && typeof raw.root === "object"
            ? (raw.root as WidgetNode)
            : ({
                  id: "root",
                  widget_type: "v_box",
                  properties: {},
                  children: [],
              } as WidgetNode);

    const {
        $schema: _docSchema,
        schema_version: _docSchemaVer,
        version: _docVer,
        metadata: _docMeta,
        window: _docWindow,
        assets: _docAssets,
        i18n: _docI18n,
        theme: _docTheme,
        root: _docRoot,
        components: _docComponents,
        annotations: _docAnnotations,
        screens: _docScreens,
        active_screen: _docActiveScreen,
        type: _docLegacyType,
        props: _docLegacyProps,
        children: _docLegacyChildren,
        ...unknownTopKeys
    } = raw;

    const cleaned: RuxDocument = {
        ...unknownTopKeys,
        ...(typeof raw.$schema === "string" ? { $schema: raw.$schema } : {}),
        schema_version: schemaVersion,
        version: appVersion,
        metadata,
        window: (raw.window && typeof raw.window === "object"
            ? raw.window
            : {}) as WindowConfig,
        assets: (raw.assets && typeof raw.assets === "object"
            ? raw.assets
            : { fonts: [], icons: [], images: [] }) as AssetRegistry,
        ...(raw.i18n && typeof raw.i18n === "object"
            ? { i18n: raw.i18n as I18nConfig }
            : {}),
        theme: (raw.theme && typeof raw.theme === "object"
            ? raw.theme
            : {}) as ThemeConfig,
        root: cleanWidgetNodeForSerialization(rootNode),
        ...(raw.components && typeof raw.components === "object"
            ? {
                  components: Object.fromEntries(
                      Object.entries(
                          raw.components as Record<string, ComponentDefinition & Record<string, unknown>>
                      ).map(([k, comp]) => {
                          const {
                              name: compName,
                              root: compRoot,
                              file_path: compFilePath,
                              description: compDescription,
                              props: compProps,
                              ...unknownCompKeys
                          } = comp;
                          return [
                              k,
                              {
                                  ...unknownCompKeys,
                                  name: compName || k,
                                  root: cleanWidgetNodeForSerialization(compRoot),
                                  ...(compFilePath ? { file_path: compFilePath } : {}),
                                  ...(compDescription ? { description: compDescription } : {}),
                                  ...(Array.isArray(compProps) && compProps.length > 0
                                      ? { props: compProps }
                                      : {}),
                              },
                          ];
                      })
                  ),
              }
            : {}),
        ...(Array.isArray(raw.annotations) && raw.annotations.length > 0
            ? { annotations: raw.annotations as readonly CanvasAnnotation[] }
            : {}),
        ...(Array.isArray(raw.screens) && raw.screens.length > 0
            ? {
                  screens: (raw.screens as Record<string, unknown>[]).map((s) => ({
                      id: String(s.id ?? ""),
                      name: String(s.name ?? s.id ?? ""),
                      route: String(s.route ?? "/"),
                      root: cleanWidgetNodeForSerialization(
                          (s.root ?? { id: "root", widget_type: "v_box", properties: {}, children: [] }) as WidgetNode
                      ),
                      ...(typeof s.transition === "string" ? { transition: s.transition } : {}),
                  })),
              }
            : {}),
        ...(typeof raw.active_screen === "string" && raw.active_screen.length > 0
            ? { active_screen: raw.active_screen }
            : {}),
    };

    return cleaned;
}

export function serializeRuxDocument(
    doc: RuxDocument | Record<string, unknown>
): string {
    const cleaned = cleanDocumentForSerialization(doc);
    return JSON.stringify(cleaned, null, 2);
}
