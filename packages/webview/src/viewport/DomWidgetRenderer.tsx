import { FC, memo, useEffect, useRef, useState, useMemo, useCallback } from "react";
import type {
    FlexContainer,
    GridContainer,
    GridTrack,
    RuxDocument,
    ThemeConfig,
    WidgetNode,
    WidgetProperties,
    WidgetType,
} from "@ruxel/shared-types";
import { useEditorStore } from "../state/editorStore";
import {
    calculateEffectiveDimensions,
    useViewportStore,
} from "../state/viewportStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import {
    validateWidgetTree,
    type WidgetValidationError,
} from "../utils/schemaValidator";
import { WidgetErrorBoundary } from "../components/WidgetErrorBoundary";
import { GenericWidgetPlaceholder } from "./GenericWidgetPlaceholder";
import { WidgetLayoutHandles } from "./WidgetLayoutHandles";
import { ViewportResizeHandles } from "./ViewportResizeHandles";
import {
    insertChild,
    moveNode,
    isDescendant,
    normalizeWidgetNode,
    updateNodeProperty,
} from "../utils/treeTraversal";

function updateBranchOnNode(root: WidgetNode, targetId: string, branchId: string): WidgetNode {
    return updateNodeProperty(root, targetId, (node) => ({
        ...node,
        active_branch: branchId,
    }));
}
import { resolveTransitionTarget, setActiveScreen } from "../utils/storyboard";
import { createPrefabInstanceNode } from "../utils/prefabs";
import {
    collectAllIds,
    createDefaultWidgetNode,
    getWidgetTypeLabel,
    isContainerWidget,
} from "../utils/widgetFactory";
import {
    resolveActivePalette,
    resolveColorToken,
    resolveRadiusToken,
    resolveShadowTokenCss,
    resolveSpacingToken,
    resolveTypographyToken,
} from "../utils/themeTokens";
import { evaluateNodeAnimatedStyles } from "../utils/animationEngine";

interface DomWidgetRendererProps {
    readonly document: RuxDocument;
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

function regenerateNodeIds(
    node: WidgetNode,
    existingIds: Set<string>
): WidgetNode {
    let base = node.id.replace(/_\d+$/, "");
    let count = 1;
    let newId = `${base}_${count}`;
    while (existingIds.has(newId)) {
        count++;
        newId = `${base}_${count}`;
    }
    existingIds.add(newId);

    return {
        ...node,
        id: newId,
        children: node.children?.map((c) =>
            regenerateNodeIds(c, existingIds)
        ),
    };
}

export interface ParentQueryableElement {
    readonly parentElement?: {
        readonly closest: (selector: string) => {
            getAttribute: (name: string) => string | null;
        } | null;
    } | null;
}

export function resolveParentNodeId(el: ParentQueryableElement | null | undefined): string | undefined {
    const parentEl = el?.parentElement?.closest("[data-node-id]");
    const parentId = parentEl?.getAttribute("data-node-id");
    return parentId ? parentId : undefined;
}

export const DomWidgetRenderer: FC<DomWidgetRendererProps> = memo(({
    document,
    onDocumentChange,
}) => {
    const windowContainerRef = useRef<HTMLDivElement>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const cameraZoom = useViewportStore((state) => state.camera.zoom);
    const batchRegisterBounds = useViewportStore(
        (state) => state.batchRegisterBounds
    );
    const setHoveredNodeId = useViewportStore(
        (state) => state.setHoveredNodeId
    );
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);

    const deviceMode = useViewportStore((state) => state.deviceMode);
    const orientation = useViewportStore((state) => state.orientation);
    const customDimensions = useViewportStore((state) => state.customDimensions);
    const effectiveDimensions = useMemo(
        () => calculateEffectiveDimensions(deviceMode, orientation, customDimensions),
        [deviceMode, orientation, customDimensions]
    );

    const [dragOverContainerId, setDragOverContainerId] = useState<string | null>(null);

    const { executeNodeMutation, executeDocumentMutation } = useDocumentMutation(onDocumentChange);
    const validationMap = useMemo(() => validateWidgetTree(document.root), [document.root]);

    const { window: winConfig, root, theme } = document;

    useEffect(() => {
        const container = windowContainerRef.current;
        const scrollContainer = scrollContainerRef.current;
        if (!container) {
            return;
        }

        const updateAllBounds = () => {
            const containerRect = container.getBoundingClientRect();
            if (containerRect.width === 0 || containerRect.height === 0) {
                return;
            }

            const currentZoom = useViewportStore.getState().camera.zoom || 1.0;
            const elements = container.querySelectorAll<HTMLElement>("[data-node-id]");
            const boundsList: {
                id: string;
                rect: { x: number; y: number; width: number; height: number };
                parentId?: string;
            }[] = [];

            elements.forEach((el) => {
                const id = el.getAttribute("data-node-id");
                if (!id) {
                    return;
                }

                const elRect = el.getBoundingClientRect();
                const worldX = (elRect.left - containerRect.left) / currentZoom;
                const worldY = (elRect.top - containerRect.top) / currentZoom;
                const worldWidth = elRect.width / currentZoom;
                const worldHeight = elRect.height / currentZoom;
                const parentId = resolveParentNodeId(el);

                boundsList.push({
                    id,
                    rect: {
                        x: Math.round(worldX),
                        y: Math.round(worldY),
                        width: Math.round(worldWidth),
                        height: Math.round(worldHeight),
                    },
                    ...(parentId ? { parentId } : {}),
                });
            });

            batchRegisterBounds(boundsList, true);
        };

        updateAllBounds();

        const observer = new ResizeObserver(() => {
            updateAllBounds();
        });

        observer.observe(container);
        if (scrollContainer) {
            observer.observe(scrollContainer);
            scrollContainer.addEventListener("scroll", updateAllBounds, { passive: true });
        }

        return () => {
            observer.disconnect();
            if (scrollContainer) {
                scrollContainer.removeEventListener("scroll", updateAllBounds);
            }
        };
    }, [document, effectiveDimensions, batchRegisterBounds]);

    const activePalette = resolveActivePalette(theme);

    return (
        <div
            ref={windowContainerRef}
            data-testid="viewport-device-frame"
            data-device-mode={deviceMode}
            style={{
                width: `${effectiveDimensions.width}px`,
                height: `${effectiveDimensions.height}px`,
                backgroundColor: activePalette?.background ?? "#09090b",
                color: activePalette?.on_background ?? "#f4f4f5",
                borderColor: activePalette?.outline ?? "#3f3f46",
            }}
            className={`relative shadow-2xl flex flex-col border rounded-t-lg transition-[width,height] duration-75 ${
                deviceMode === "mobile"
                    ? "rounded-b-2xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.7)]"
                    : ""
            }`}
        >
            {deviceMode === "responsive" && (
                <ViewportResizeHandles
                    effectiveDimensions={effectiveDimensions}
                    zoom={cameraZoom}
                />
            )}

            {winConfig.decorations && (
                <header
                    style={{
                        backgroundColor: activePalette?.surface ?? "#18181b",
                        borderColor: activePalette?.outline ?? "#27272a",
                        color: activePalette?.on_surface ?? "#e4e4e7",
                    }}
                    className="h-8 border-b flex items-center justify-between px-3 shrink-0 select-none"
                >
                    <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full bg-rose-500/80" />
                        <span className="w-3 h-3 rounded-full bg-amber-500/80" />
                        <span className="w-3 h-3 rounded-full bg-emerald-500/80" />
                        <span
                            style={{ color: activePalette?.on_surface ?? "#e4e4e7" }}
                            className="ml-2 text-xs font-medium"
                        >
                            {winConfig.title}
                        </span>
                        {deviceMode !== "responsive" && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded bg-blue-500/20 text-blue-400 font-mono text-[10px] uppercase font-semibold">
                                {deviceMode}
                            </span>
                        )}
                    </div>
                    <span
                        style={{ color: activePalette?.on_surface_variant ?? "#71717a" }}
                        className="text-[10px] font-mono"
                    >
                        {effectiveDimensions.width} &times; {effectiveDimensions.height}
                    </span>
                </header>
            )}

            <div
                ref={scrollContainerRef}
                data-testid="viewport-scroll-container"
                style={{
                    backgroundColor: activePalette?.background ?? "#09090b",
                }}
                className="flex-1 relative overflow-y-auto overflow-x-hidden flex flex-col scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent"
            >
                <WidgetDomNode
                    node={root}
                    rootNode={root}
                    isRoot={true}
                    selectedNodeId={selectedNodeId}
                    setHoveredNodeId={setHoveredNodeId}
                    setSelectedNodeId={setSelectedNodeId}
                    validationMap={validationMap}
                    dragOverContainerId={dragOverContainerId}
                    setDragOverContainerId={setDragOverContainerId}
                    executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                    cameraZoom={cameraZoom}
                />
            </div>
        </div>
    );
});

interface WidgetDomNodeProps {
    readonly node: WidgetNode;
    readonly rootNode: WidgetNode;
    readonly isRoot?: boolean;
    readonly selectedNodeId: string | null;
    readonly setHoveredNodeId: (id: string | null) => void;
    readonly setSelectedNodeId: (id: string | null) => void;
    readonly validationMap: Map<string, WidgetValidationError[]>;
    readonly dragOverContainerId: string | null;
    readonly setDragOverContainerId: (id: string | null) => void;
    readonly executeNodeMutation: (
        description: string,
        mutator: (root: WidgetNode) => WidgetNode
    ) => void;
    readonly executeDocumentMutation: (
        description: string,
        mutator: (doc: RuxDocument) => RuxDocument
    ) => void;
    readonly cameraZoom: number;
    readonly prefabRenderStack?: ReadonlySet<string>;
}

const WidgetDomNode: FC<WidgetDomNodeProps> = ({
    node,
    rootNode,
    isRoot = false,
    selectedNodeId,
    setHoveredNodeId,
    setSelectedNodeId,
    validationMap,
    dragOverContainerId,
    setDragOverContainerId,
    executeNodeMutation,
    executeDocumentMutation,
    cameraZoom,
    prefabRenderStack,
}) => {
    const isSelected = node.id === selectedNodeId;
    const { id, widget_type, properties, layout, children } = node;
    const ruxDoc = useEditorStore((state) => state.document);
    const theme = ruxDoc?.theme;
    const resolvedAssets = useEditorStore((state) => state.resolvedAssets);
    const animationPreviewActive = useEditorStore((state) => state.animationPreviewActive);
    const animationCurrentTimeMs = useEditorStore((state) => state.animationCurrentTimeMs);
    const isAnnotationMode = useEditorStore((state) => state.isAnnotationMode);
    const isPrototypePreview = useEditorStore((state) => state.isPrototypePreview);
    const pushPrototypeScreen = useEditorStore((state) => state.pushPrototypeScreen);
    const popPrototypeScreen = useEditorStore((state) => state.popPrototypeScreen);
    const setActiveAnnotationWidgetId = useEditorStore((state) => state.setActiveAnnotationWidgetId);

    const isContainer = isContainerWidget(widget_type);
    const isDropTarget = dragOverContainerId === id;
    const errors = validationMap.get(id);
    const hasErrors = errors && errors.length > 0;

    const baseStyle = computeNodeStyle(properties, layout, theme, widget_type);
    const animatedStyle =
        animationPreviewActive && node.animations && node.animations.length > 0
            ? evaluateNodeAnimatedStyles(node, animationCurrentTimeMs)
            : null;
    const combinedStyle: React.CSSProperties = animatedStyle
        ? {
              ...baseStyle,
              ...animatedStyle,
              transform:
                  baseStyle.transform && animatedStyle.transform
                      ? `${baseStyle.transform} ${animatedStyle.transform}`
                      : (animatedStyle.transform as string | undefined) ?? baseStyle.transform,
          }
        : baseStyle;
    const style: React.CSSProperties = isRoot
        ? {
              width: "100%",
              minHeight: "100%",
              flex: "1 0 auto",
              ...combinedStyle,
          }
        : combinedStyle;

    const handleMouseEnter = (e: React.MouseEvent) => {
        e.stopPropagation();
        setHoveredNodeId(id);
    };

    const handleMouseLeave = (e: React.MouseEvent) => {
        e.stopPropagation();
        setHoveredNodeId(null);
    };

    const handleContainerDragOver = useCallback(
        (e: React.DragEvent) => {
            if (!isContainer) return;
            const hasTypes =
                e.dataTransfer.types.includes("application/ruxel-widget-type") ||
                e.dataTransfer.types.includes("application/ruxel-prefab-name") ||
                e.dataTransfer.types.includes("application/ruxel-preset-json") ||
                e.dataTransfer.types.includes("application/ruxel-tree-node-id");

            if (hasTypes) {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = "copy";
                setDragOverContainerId(id);
            }
        },
        [isContainer, id, setDragOverContainerId]
    );

    const handleContainerDragEnter = useCallback(
        (e: React.DragEvent) => {
            if (!isContainer) return;
            e.preventDefault();
            e.stopPropagation();
            setDragOverContainerId(id);
        },
        [isContainer, id, setDragOverContainerId]
    );

    const handleContainerDragLeave = useCallback(
        (e: React.DragEvent) => {
            if (!isContainer) return;
            e.stopPropagation();
            if (e.currentTarget === e.target) {
                setDragOverContainerId(null);
            }
        },
        [isContainer, setDragOverContainerId]
    );

    const handleContainerDrop = useCallback(
        (e: React.DragEvent) => {
            if (!isContainer) return;
            e.preventDefault();
            e.stopPropagation();
            setDragOverContainerId(null);

            const widgetType = e.dataTransfer.getData(
                "application/ruxel-widget-type"
            ) as WidgetType;
            const prefabName = e.dataTransfer.getData(
                "application/ruxel-prefab-name"
            );
            const presetJson = e.dataTransfer.getData(
                "application/ruxel-preset-json"
            );
            const treeNodeId = e.dataTransfer.getData(
                "application/ruxel-tree-node-id"
            );

            if (treeNodeId) {
                if (treeNodeId !== id && !isDescendant(rootNode, treeNodeId, id)) {
                    executeNodeMutation(`Move ${treeNodeId} into ${id}`, (root) =>
                        moveNode(root, treeNodeId, id)
                    );
                    setSelectedNodeId(treeNodeId);
                }
                return;
            }

            const existingIds = collectAllIds(rootNode);

            if (prefabName) {
                const freshNode = createPrefabInstanceNode(prefabName, existingIds);
                executeNodeMutation(
                    `Insert Prefab ${prefabName} into ${id}`,
                    (root) => insertChild(root, id, freshNode)
                );
                setSelectedNodeId(freshNode.id);
            } else if (presetJson) {
                try {
                    const parsed = normalizeWidgetNode(
                        JSON.parse(presetJson) as Record<string, unknown>
                    );
                    const freshNode = regenerateNodeIds(parsed, existingIds);
                    executeNodeMutation(
                        `Insert Preset into ${id}`,
                        (root) => insertChild(root, id, freshNode)
                    );
                    setSelectedNodeId(freshNode.id);
                } catch (err) {
                    console.warn("Failed to parse dropped preset JSON:", err);
                }
            } else if (widgetType) {
                const freshNode = createDefaultWidgetNode(widgetType, existingIds);
                executeNodeMutation(
                    `Insert ${getWidgetTypeLabel(widgetType)} into ${id}`,
                    (root) => insertChild(root, id, freshNode)
                );
                setSelectedNodeId(freshNode.id);
            }
        },
        [isContainer, id, rootNode, executeNodeMutation, setSelectedNodeId, setDragOverContainerId]
    );

    return (
        <WidgetErrorBoundary nodeId={id}>
            <div
                data-node-id={id}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
                onClick={
                    isAnnotationMode
                        ? (e) => {
                              e.stopPropagation();
                              setSelectedNodeId(id);
                              setActiveAnnotationWidgetId(id);
                          }
                        : isPrototypePreview && ruxDoc
                        ? (e) => {
                              const target = resolveTransitionTarget(ruxDoc, node);
                              if (!target) return;
                              e.stopPropagation();
                              if (target === "pop") {
                                  const prevId = popPrototypeScreen();
                                  if (prevId) {
                                      executeDocumentMutation(`Back to ${prevId}`, (doc) =>
                                          setActiveScreen(doc, prevId)
                                      );
                                  }
                                  return;
                              }
                              const currentScreenId =
                                  ruxDoc.active_screen ?? ruxDoc.screens?.[0]?.id ?? "home";
                              pushPrototypeScreen(currentScreenId);
                              executeDocumentMutation(`Navigate to ${target.name}`, (doc) =>
                                  setActiveScreen(doc, target.id)
                              );
                          }
                        : undefined
                }
                onDragOver={isContainer ? handleContainerDragOver : undefined}
                onDragEnter={isContainer ? handleContainerDragEnter : undefined}
                onDragLeave={isContainer ? handleContainerDragLeave : undefined}
                onDrop={isContainer ? handleContainerDrop : undefined}
                style={style}
                className={`relative transition-all ${
                    isSelected ? "outline-none" : ""
                } ${
                    isDropTarget
                        ? "ring-2 ring-blue-500 shadow-[0_0_18px_rgba(59,130,246,0.6)] border-blue-400 bg-blue-500/10"
                        : ""
                } ${
                    hasErrors
                        ? "ring-2 ring-red-500/90 shadow-[0_0_12px_rgba(239,68,68,0.5)] border-red-500"
                        : ""
                } ${getContainerClasses(widget_type, layout, properties)}`}
            >
                {isDropTarget && (
                    <div className="absolute top-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-blue-600 text-white font-mono text-[9px] font-semibold shadow-lg z-50 pointer-events-none flex items-center gap-1 border border-blue-400 whitespace-nowrap">
                        <span>↳</span>
                        <span>Drop into {getWidgetTypeLabel(widget_type)} (#{id})</span>
                    </div>
                )}

                {hasErrors && (
                    <div
                        className="group absolute -top-2.5 -right-2.5 z-40"
                        title={errors.map((e) => e.message).join("\n")}
                    >
                        <span className="w-5 h-5 rounded-full bg-red-600 border border-red-300 text-white text-[11px] font-bold flex items-center justify-center shadow-md cursor-help">
                            !
                        </span>
                        <div className="hidden group-hover:flex absolute right-0 top-6 px-2.5 py-1.5 rounded bg-zinc-950/95 border border-red-500 text-red-200 text-xs font-mono shadow-2xl z-50 whitespace-nowrap backdrop-blur-sm flex-col gap-0.5 pointer-events-none">
                            <div className="text-[10px] text-red-400 font-bold uppercase tracking-wider">
                                Validation Warning
                            </div>
                            {errors.map((err, i) => (
                                <div key={i} className="text-zinc-200 text-[11px]">
                                    • {err.message}
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {isSelected && (
                    <WidgetLayoutHandles
                        node={node}
                        cameraZoom={cameraZoom}
                        onLayoutChange={executeNodeMutation}
                    />
                )}

                {renderWidgetContent(
                    node,
                    selectedNodeId,
                    setHoveredNodeId,
                    theme,
                    resolvedAssets,
                    executeNodeMutation
                )}

                {widget_type === "custom_component" &&
                    node.properties?.custom_type &&
                    ruxDoc?.components?.[node.properties.custom_type]?.root &&
                    !(prefabRenderStack?.has(node.properties.custom_type)) && (
                        <div className="mt-1 pointer-events-none opacity-90">
                            <WidgetDomNode
                                node={ruxDoc.components[node.properties.custom_type].root}
                                rootNode={rootNode}
                                selectedNodeId={null}
                                setHoveredNodeId={() => {}}
                                setSelectedNodeId={() => {}}
                                validationMap={validationMap}
                                dragOverContainerId={null}
                                setDragOverContainerId={() => {}}
                                executeNodeMutation={() => {}}
                                executeDocumentMutation={() => {}}
                                cameraZoom={cameraZoom}
                                prefabRenderStack={
                                    new Set([
                                        ...(prefabRenderStack ?? []),
                                        node.properties.custom_type,
                                    ])
                                }
                            />
                        </div>
                    )}

                {widget_type === "conditional_node" &&
                    node.branches &&
                    node.branches.length > 0 &&
                    (() => {
                        const activeBranchId = node.active_branch ?? node.branches[0].id;
                        const activeBranch =
                            node.branches.find((b) => b.id === activeBranchId) ??
                            node.branches[0];
                        return activeBranch.children.map((child) => (
                            <WidgetDomNode
                                key={child.id}
                                node={child}
                                rootNode={rootNode}
                                selectedNodeId={selectedNodeId}
                                setHoveredNodeId={setHoveredNodeId}
                                setSelectedNodeId={setSelectedNodeId}
                                validationMap={validationMap}
                                dragOverContainerId={dragOverContainerId}
                                setDragOverContainerId={setDragOverContainerId}
                                executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                                cameraZoom={cameraZoom}
                            />
                        ));
                    })()}

                {children &&
                    children.length > 0 &&
                    !isSpecialSlotContainer(widget_type) &&
                    !(widget_type === "conditional_node" && node.branches && node.branches.length > 0) &&
                    (() => {
                        const visibleChildren =
                            widget_type === "tab_pane" && children.length > 1
                                ? [
                                      children[
                                          Math.max(
                                              0,
                                              Math.min(
                                                  properties?.active_tab ?? 0,
                                                  children.length - 1
                                              )
                                          )
                                      ],
                                  ]
                                : children;
                        return visibleChildren.map((child) => (
                            <WidgetDomNode
                                key={child.id}
                                node={child}
                                rootNode={rootNode}
                                selectedNodeId={selectedNodeId}
                                setHoveredNodeId={setHoveredNodeId}
                                setSelectedNodeId={setSelectedNodeId}
                                validationMap={validationMap}
                                dragOverContainerId={dragOverContainerId}
                                setDragOverContainerId={setDragOverContainerId}
                                executeNodeMutation={executeNodeMutation}
                                executeDocumentMutation={executeDocumentMutation}
                                cameraZoom={cameraZoom}
                                prefabRenderStack={prefabRenderStack}
                            />
                        ));
                    })()}

                {isSpecialSlotContainer(widget_type) &&
                    renderSlotChildren(
                        node,
                        rootNode,
                        selectedNodeId,
                        setHoveredNodeId,
                        setSelectedNodeId,
                        validationMap,
                        dragOverContainerId,
                        setDragOverContainerId,
                        executeNodeMutation,
                        executeDocumentMutation,
                        cameraZoom
                    )}
            </div>
        </WidgetErrorBoundary>
    );
};

function resolvePropertyValue(prop?: unknown, fallback = ""): string {
    if (prop === undefined || prop === null) return fallback;
    if (typeof prop === "string") return prop;
    if (typeof prop === "object") {
        const obj = prop as Record<string, unknown>;
        if ("value" in obj && typeof obj.value === "string") return obj.value;
        if ("static" in obj && typeof obj.static === "string") return obj.static;
        if ("binding" in obj && typeof obj.binding === "string") return obj.binding;
    }
    return String(prop);
}

function formatCssFlexAlign(val?: string): string | undefined {
    if (!val) return undefined;
    switch (val) {
        case "flex_start":
            return "flex-start";
        case "flex_end":
            return "flex-end";
        case "space_between":
            return "space-between";
        case "space_around":
            return "space-around";
        case "space_evenly":
            return "space-evenly";
        default:
            return val;
    }
}

function formatGridTrack(track: GridTrack): string {
    switch (track.unit) {
        case "fixed":
            return `${track.value}px`;
        case "percentage":
            return `${track.value}%`;
        case "fr":
            return `${track.value}fr`;
        case "auto":
            return "auto";
        case "min_max":
            return `minmax(${track.value[0]}px, ${track.value[1]}px)`;
    }
}

export function getButtonClasses(): string {
    return "w-full h-full min-w-[88px] min-h-[36px] px-4 py-2 rounded bg-blue-600 hover:opacity-90 text-white font-medium text-sm whitespace-nowrap inline-flex items-center justify-center transition-all shadow-sm disabled:opacity-50 select-none";
}

export function computeNodeStyle(
    props?: WidgetProperties,
    layout?: WidgetNode["layout"],
    theme?: ThemeConfig | null,
    widgetType?: WidgetType
): React.CSSProperties {
    const style: React.CSSProperties = {};

    if (widgetType === "grid" && props?.grid_columns && props.grid_columns > 0) {
        style.display = "grid";
        style.gridTemplateColumns = `repeat(${props.grid_columns}, minmax(0, 1fr))`;
    }
    if (widgetType === "button") {
        style.display = style.display ?? "inline-flex";
        style.flexShrink = 0;
    } else if (widgetType === "label" || widgetType === "tab_pane") {
        style.flexShrink = 0;
    }

    if (!props && !layout) {
        return style;
    }

    if (props) {
        if (props.visible === false) {
            style.opacity = 0.35;
            style.outline = "1px dashed rgba(161, 161, 170, 0.7)";
        } else if (props.opacity !== undefined) {
            style.opacity = props.opacity;
        }
        if (props.background_color) {
            style.backgroundColor = resolveColorToken(props.background_color, theme);
        }
        if (props.border_color) {
            style.borderColor = resolveColorToken(props.border_color, theme);
        }
        if (props.border_width !== undefined) {
            style.borderWidth = `${props.border_width}px`;
            style.borderStyle = "solid";
        }
        if (props.corner_radius !== undefined) {
            style.borderRadius = `${props.corner_radius}px`;
        } else {
            const radiusPx = resolveRadiusToken(props.radius_token, theme);
            if (radiusPx !== undefined) {
                style.borderRadius = `${radiusPx}px`;
            }
        }
        if (props.shadow_ref) {
            const boxShadow = resolveShadowTokenCss(props.shadow_ref, theme);
            if (boxShadow) {
                style.boxShadow = boxShadow;
            }
        }
        if (props.text_color) {
            style.color = resolveColorToken(props.text_color, theme);
        }
        const typeToken = resolveTypographyToken(props.typography_token, theme);
        if (typeToken) {
            style.fontFamily = typeToken.font_family;
            style.fontWeight = typeToken.font_weight;
            style.fontSize = `${typeToken.font_size}px`;
            style.lineHeight = `${typeToken.line_height}px`;
            style.letterSpacing = `${typeToken.letter_spacing}px`;
        }
        if (props.font_alias && !typeToken) {
            style.fontFamily = props.font_alias;
        }
        if (props.wrap_text !== undefined) {
            style.whiteSpace = props.wrap_text ? "normal" : "nowrap";
        }
        if (props.font_size) {
            style.fontSize = `${props.font_size}px`;
        }
        if (props.font_weight) {
            style.fontWeight = props.font_weight;
        }
        if (props.text_align) {
            style.textAlign = props.text_align;
        }
        if (props.spacing !== undefined) {
            style.gap = `${props.spacing}px`;
        } else {
            const spacingPx = resolveSpacingToken(props.spacing_token, theme);
            if (spacingPx !== undefined) {
                style.gap = `${spacingPx}px`;
            }
        }
        if (props.padding !== undefined) {
            style.padding = `${props.padding}px`;
        } else {
            const paddingPx = resolveSpacingToken(props.padding_token, theme);
            if (paddingPx !== undefined) {
                style.padding = `${paddingPx}px`;
            }
        }
    }

    if (layout) {
        if (layout.dimensions) {
            const dims = layout.dimensions;
            if (dims.width) {
                if (dims.width.type === "fixed") {
                    style.width = `${dims.width.value}px`;
                } else if (dims.width.type === "percentage") {
                    style.width = `${dims.width.value}%`;
                } else if (dims.width.type === "hug_content") {
                    style.width = "max-content";
                } else if (dims.width.type === "fill") {
                    style.width = "100%";
                    style.flexGrow = dims.width.value && dims.width.value > 0 ? dims.width.value : 1;
                    style.minWidth = 0;
                }
            }
            if (dims.height) {
                if (dims.height.type === "fixed") {
                    style.height = `${dims.height.value}px`;
                } else if (dims.height.type === "percentage") {
                    style.height = `${dims.height.value}%`;
                } else if (dims.height.type === "hug_content") {
                    style.height = "max-content";
                } else if (dims.height.type === "fill") {
                    style.height = "100%";
                    style.flexGrow = dims.height.value && dims.height.value > 0 ? dims.height.value : 1;
                    style.minHeight = 0;
                }
            }
            if (dims.min_width !== undefined) {
                style.minWidth = `${dims.min_width}px`;
            }
            if (dims.min_height !== undefined) {
                style.minHeight = `${dims.min_height}px`;
            }
            if (dims.max_width !== undefined) {
                style.maxWidth = `${dims.max_width}px`;
            }
            if (dims.max_height !== undefined) {
                style.maxHeight = `${dims.max_height}px`;
            }
        }

        if (props?.fill_width) {
            style.flexGrow = layout.flex_item?.grow ?? 1;
            style.alignSelf = style.alignSelf ?? "stretch";
            style.width = "100%";
            style.minWidth = 0;
        }

        if (props?.fill_height) {
            style.flexGrow = layout.flex_item?.grow ?? 1;
            style.height = "100%";
            style.minHeight = 0;
        }

        if (layout.flex_item) {
            const fi = layout.flex_item;
            if (fi.grow !== undefined) {
                style.flexGrow = fi.grow;
            }
            if (fi.shrink !== undefined) {
                style.flexShrink = fi.shrink;
            }
            if (fi.basis) {
                if (fi.basis.type === "fixed") {
                    style.flexBasis = `${fi.basis.value}px`;
                } else if (fi.basis.type === "percentage") {
                    style.flexBasis = `${fi.basis.value}%`;
                } else if (fi.basis.type === "auto") {
                    style.flexBasis = "auto";
                }
            }
            if (fi.align_self) {
                style.alignSelf = formatCssFlexAlign(fi.align_self);
            }
        }

        if (layout.container) {
            const c = layout.container;
            if (c.type === "flex") {
                const fc = c as unknown as FlexContainer;
                style.display = "flex";
                if (fc.direction) {
                    style.flexDirection =
                        fc.direction === "row_reverse"
                            ? "row-reverse"
                            : fc.direction === "column_reverse"
                            ? "column-reverse"
                            : fc.direction;
                }
                if (fc.wrap) {
                    style.flexWrap =
                        fc.wrap === "wrap_reverse"
                            ? "wrap-reverse"
                            : fc.wrap === "no_wrap"
                            ? "nowrap"
                            : "wrap";
                }
                if (fc.justify_content) {
                    style.justifyContent = formatCssFlexAlign(fc.justify_content);
                }
                if (fc.align_items) {
                    style.alignItems = formatCssFlexAlign(fc.align_items);
                }
                if (fc.gap !== undefined) {
                    style.gap = `${fc.gap}px`;
                }
            } else if (c.type === "grid") {
                const gc = c as unknown as GridContainer;
                style.display = "grid";
                if (gc.columns && gc.columns.length > 0) {
                    style.gridTemplateColumns = gc.columns.map(formatGridTrack).join(" ");
                }
                if (gc.rows && gc.rows.length > 0) {
                    style.gridTemplateRows = gc.rows.map(formatGridTrack).join(" ");
                }
                if (gc.column_gap !== undefined) {
                    style.columnGap = `${gc.column_gap}px`;
                }
                if (gc.row_gap !== undefined) {
                    style.rowGap = `${gc.row_gap}px`;
                }
                if (gc.align_items) {
                    style.alignItems = formatCssFlexAlign(gc.align_items);
                }
                if (gc.justify_items) {
                    style.justifyItems = formatCssFlexAlign(gc.justify_items);
                }
            }
        }

        if (layout.grid) {
            const g = layout.grid;
            if (g.column !== undefined) {
                style.gridColumnStart = g.column + 1;
            }
            if (g.column_span !== undefined) {
                style.gridColumnEnd = `span ${g.column_span}`;
            }
            if (g.row !== undefined) {
                style.gridRowStart = g.row + 1;
            }
            if (g.row_span !== undefined) {
                style.gridRowEnd = `span ${g.row_span}`;
            }
        }

        if (layout.spacing) {
            const { padding, margin } = layout.spacing;
            if (padding) {
                style.paddingTop = `${padding.top ?? 0}px`;
                style.paddingRight = `${padding.right ?? 0}px`;
                style.paddingBottom = `${padding.bottom ?? 0}px`;
                style.paddingLeft = `${padding.left ?? 0}px`;
            }
            if (margin) {
                style.marginTop = `${margin.top ?? 0}px`;
                style.marginRight = `${margin.right ?? 0}px`;
                style.marginBottom = `${margin.bottom ?? 0}px`;
                style.marginLeft = `${margin.left ?? 0}px`;
            }
        }

        if (layout.absolute) {
            style.position = "absolute";
            style.left = `${layout.absolute.x}px`;
            style.top = `${layout.absolute.y}px`;
            if (layout.absolute.z_index !== undefined) {
                style.zIndex = layout.absolute.z_index;
            }
        }

        if (layout.anchor) {
            style.position = "absolute";
            if (layout.anchor.left !== undefined) {
                style.left = `${layout.anchor.left}px`;
            }
            if (layout.anchor.top !== undefined) {
                style.top = `${layout.anchor.top}px`;
            }
            if (layout.anchor.right !== undefined) {
                style.right = `${layout.anchor.right}px`;
            }
            if (layout.anchor.bottom !== undefined) {
                style.bottom = `${layout.anchor.bottom}px`;
            }
        }
    }

    return style;
}

export function getContainerClasses(
    type: WidgetType,
    layout?: WidgetNode["layout"],
    props?: WidgetProperties
): string {
    const isFlexWrap =
        layout?.container?.type === "flex" &&
        (layout.container as unknown as FlexContainer).wrap === "wrap";

    switch (type) {
        case "v_box":
            return `flex flex-col gap-2 ${isFlexWrap ? "flex-wrap" : ""}`;
        case "h_box":
            return `flex flex-row items-center gap-2 ${isFlexWrap ? "flex-wrap" : ""}`;
        case "anchor_pane":
            return "relative w-full h-full";
        case "border_pane":
            return "grid grid-rows-[auto_1fr_auto] grid-cols-[auto_1fr_auto] w-full h-full";
        case "grid":
            return "grid gap-2";
        case "tab_pane":
            return "flex flex-col gap-2 rounded border border-zinc-700/80 bg-zinc-900/40 shrink-0";
        case "scroll_pane":
            if (props?.scroll_direction === "horizontal") {
                return "overflow-x-auto overflow-y-hidden flex flex-row gap-2";
            }
            if (props?.scroll_direction === "both") {
                return "overflow-auto";
            }
            return "overflow-y-auto overflow-x-hidden flex flex-col gap-2";
        case "tooltip":
            return "relative inline-flex items-center justify-center group";
        case "conditional_node":
            return "flex flex-col gap-2 p-2 rounded border border-dashed border-amber-500/30 bg-amber-950/10";
        case "generic_widget":
            return "flex flex-col gap-2 p-2 rounded border border-purple-500/30 bg-purple-950/10";
        default:
            return "";
    }
}

function isSpecialSlotContainer(type: WidgetType): boolean {
    return type === "border_pane";
}

function renderSlotChildren(
    node: WidgetNode,
    rootNode: WidgetNode,
    selectedNodeId: string | null,
    setHoveredNodeId: (id: string | null) => void,
    setSelectedNodeId: (id: string | null) => void,
    validationMap: Map<string, WidgetValidationError[]>,
    dragOverContainerId: string | null,
    setDragOverContainerId: (id: string | null) => void,
    executeNodeMutation: (
        description: string,
        mutator: (root: WidgetNode) => WidgetNode
    ) => void,
    executeDocumentMutation: (
        description: string,
        mutator: (doc: RuxDocument) => RuxDocument
    ) => void,
    cameraZoom: number
): React.ReactNode {
    const children = node.children ?? [];
    const topChild = children.find((c) => c.slot === "top");
    const bottomChild = children.find((c) => c.slot === "bottom");
    const leftChild = children.find((c) => c.slot === "left");
    const rightChild = children.find((c) => c.slot === "right");
    const centerChild = children.find(
        (c) => c.slot === "center" || (!c.slot && c !== topChild && c !== bottomChild && c !== leftChild && c !== rightChild)
    );

    return (
        <>
            {topChild && (
                <div className="col-span-3">
                    <WidgetDomNode
                        node={topChild}
                        rootNode={rootNode}
                        selectedNodeId={selectedNodeId}
                        setHoveredNodeId={setHoveredNodeId}
                        setSelectedNodeId={setSelectedNodeId}
                        validationMap={validationMap}
                        dragOverContainerId={dragOverContainerId}
                        setDragOverContainerId={setDragOverContainerId}
                        executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                        cameraZoom={cameraZoom}
                    />
                </div>
            )}
            {leftChild && (
                <div className="row-start-2 col-start-1">
                    <WidgetDomNode
                        node={leftChild}
                        rootNode={rootNode}
                        selectedNodeId={selectedNodeId}
                        setHoveredNodeId={setHoveredNodeId}
                        setSelectedNodeId={setSelectedNodeId}
                        validationMap={validationMap}
                        dragOverContainerId={dragOverContainerId}
                        setDragOverContainerId={setDragOverContainerId}
                        executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                        cameraZoom={cameraZoom}
                    />
                </div>
            )}
            {centerChild && (
                <div className="row-start-2 col-start-2 w-full h-full">
                    <WidgetDomNode
                        node={centerChild}
                        rootNode={rootNode}
                        selectedNodeId={selectedNodeId}
                        setHoveredNodeId={setHoveredNodeId}
                        setSelectedNodeId={setSelectedNodeId}
                        validationMap={validationMap}
                        dragOverContainerId={dragOverContainerId}
                        setDragOverContainerId={setDragOverContainerId}
                        executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                        cameraZoom={cameraZoom}
                    />
                </div>
            )}
            {rightChild && (
                <div className="row-start-2 col-start-3">
                    <WidgetDomNode
                        node={rightChild}
                        rootNode={rootNode}
                        selectedNodeId={selectedNodeId}
                        setHoveredNodeId={setHoveredNodeId}
                        setSelectedNodeId={setSelectedNodeId}
                        validationMap={validationMap}
                        dragOverContainerId={dragOverContainerId}
                        setDragOverContainerId={setDragOverContainerId}
                        executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                        cameraZoom={cameraZoom}
                    />
                </div>
            )}
            {bottomChild && (
                <div className="col-span-3 row-start-3">
                    <WidgetDomNode
                        node={bottomChild}
                        rootNode={rootNode}
                        selectedNodeId={selectedNodeId}
                        setHoveredNodeId={setHoveredNodeId}
                        setSelectedNodeId={setSelectedNodeId}
                        validationMap={validationMap}
                        dragOverContainerId={dragOverContainerId}
                        setDragOverContainerId={setDragOverContainerId}
                        executeNodeMutation={executeNodeMutation}
                    executeDocumentMutation={executeDocumentMutation}
                        cameraZoom={cameraZoom}
                    />
                </div>
            )}
        </>
    );
}

interface CanvasImageWidgetProps {
    readonly node: WidgetNode;
    readonly resolvedAsset?: { readonly webviewUri: string; readonly exists: boolean };
    readonly theme?: ThemeConfig | null;
}

export function isSafeImageSource(rawPath: string): boolean {
    if (!rawPath || typeof rawPath !== "string") {
        return false;
    }
    const trimmed = rawPath.trim();
    if (/^(https?:\/\/|vscode-(webview-)?resource:)/i.test(trimmed)) {
        return true;
    }
    if (/^data:image\/(png|jpeg|jpg|gif|webp|avif|bmp|x-icon);base64,/i.test(trimmed)) {
        return true;
    }
    return false;
}

const CanvasImageWidget: FC<CanvasImageWidgetProps> = ({ node, resolvedAsset, theme }) => {
    const [hasError, setHasError] = useState(false);
    const rawPath = node.properties?.image_path ?? "";
    const palette = resolveActivePalette(theme);

    useEffect(() => {
        setHasError(false);
    }, [rawPath, resolvedAsset?.webviewUri]);

    const isHttpOrData = isSafeImageSource(rawPath);
    const safeResolvedUri =
        resolvedAsset?.webviewUri && isSafeImageSource(resolvedAsset.webviewUri)
            ? resolvedAsset.webviewUri
            : null;
    const effectiveSrc = safeResolvedUri || (isHttpOrData ? rawPath : null);
    const isMissingOrFailed =
        !rawPath ||
        hasError ||
        (resolvedAsset && !resolvedAsset.exists) ||
        (!effectiveSrc && !isHttpOrData);

    if (isMissingOrFailed) {
        let statusLabel = "Missing Path";
        if (rawPath) {
            if (resolvedAsset && !resolvedAsset.exists) {
                statusLabel = "File Not Found";
            } else if (hasError) {
                statusLabel = "Load Error";
            } else {
                statusLabel = "Unresolved Asset";
            }
        }

        return (
            <div
                className="w-full h-full min-h-[96px] min-w-[96px] p-3 rounded-md border flex flex-col items-center justify-center gap-1.5 text-center select-none shadow-inner overflow-hidden"
                style={{
                    backgroundColor: palette?.surface ?? "#0f172a",
                    borderColor: palette?.outline ?? "#334155",
                    color: palette?.on_surface ?? "#e2e8f0",
                    borderRadius:
                        node.properties?.corner_radius !== undefined
                            ? `${node.properties.corner_radius}px`
                            : undefined,
                }}
                title={rawPath ? `Image source: ${rawPath} (${statusLabel})` : "No image path specified"}
            >
                <div
                    style={{
                        backgroundColor: palette?.surface_variant ?? "#1e293b",
                        borderColor: palette?.outline ?? "#334155",
                        color: palette?.on_surface_variant ?? "#94a3b8",
                    }}
                    className="w-8 h-8 rounded-full border flex items-center justify-center shrink-0"
                >
                    <svg
                        className="w-4 h-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
                        <circle cx="9" cy="9" r="2" />
                        <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
                        <line x1="3" y1="3" x2="21" y2="21" stroke="#f43f5e" strokeWidth="2" />
                    </svg>
                </div>
                <div className="flex flex-col items-center max-w-full px-1 overflow-hidden">
                    <span
                        style={{ color: palette?.on_surface ?? "#cbd5e1" }}
                        className="text-[11px] font-mono truncate max-w-[200px]"
                    >
                        {rawPath || "No image path"}
                    </span>
                    <span className="text-[9px] uppercase tracking-wider font-semibold font-mono text-rose-400 bg-rose-950/60 border border-rose-900/60 px-1.5 py-0.2 rounded mt-0.5">
                        {statusLabel}
                    </span>
                </div>
            </div>
        );
    }

    return (
        <img
            src={effectiveSrc ?? ""}
            alt={resolvePropertyValue(node.properties?.text, rawPath || "image")}
            onError={() => setHasError(true)}
            className="w-full h-full object-contain pointer-events-none select-none block"
            style={{
                borderRadius:
                    node.properties?.corner_radius !== undefined
                        ? `${node.properties.corner_radius}px`
                        : undefined,
            }}
        />
    );
};

function renderWidgetContent(
    node: WidgetNode,
    _selectedNodeId: string | null,
    _setHoveredNodeId: (id: string | null) => void,
    theme?: ThemeConfig | null,
    resolvedAssets?: Readonly<Record<string, { readonly webviewUri: string; readonly exists: boolean }>>,
    executeNodeMutation?: (
        description: string,
        mutator: (root: WidgetNode) => WidgetNode
    ) => void
): React.ReactNode {
    const { widget_type, properties } = node;

    switch (widget_type) {
        case "image":
            return (
                <CanvasImageWidget
                    node={node}
                    resolvedAsset={
                        node.properties?.image_path
                            ? resolvedAssets?.[node.properties.image_path]
                            : undefined
                    }
                    theme={theme}
                />
            );
        case "button": {
            const palette = resolveActivePalette(theme);
            const btnBg = resolveColorToken(properties?.background_color, theme) ?? palette?.primary;
            const btnColor = resolveColorToken(properties?.text_color, theme) ?? palette?.on_primary;
            const btnRadius = properties?.corner_radius ?? resolveRadiusToken(properties?.radius_token, theme) ?? theme?.border_radii?.md;
            return (
                <button
                    type="button"
                    disabled={properties?.disabled}
                    style={{
                        ...(btnBg ? { backgroundColor: btnBg } : {}),
                        ...(btnColor ? { color: btnColor } : {}),
                        ...(btnRadius !== undefined ? { borderRadius: `${btnRadius}px` } : {}),
                    }}
                    className={getButtonClasses()}
                >
                    {resolvePropertyValue(properties?.text, "Button")}
                </button>
            );
        }
        case "label": {
            const palette = resolveActivePalette(theme);
            const labelColor = resolveColorToken(properties?.text_color, theme) ?? palette?.on_background;
            return (
                <span
                    style={labelColor ? { color: labelColor } : undefined}
                    className="block text-sm text-zinc-200 leading-snug select-none"
                >
                    {resolvePropertyValue(properties?.text, "Label")}
                </span>
            );
        }
        case "text_input": {
            const palette = resolveActivePalette(theme);
            const inputBg = resolveColorToken(properties?.background_color, theme) ?? palette?.surface;
            const inputBorder = resolveColorToken(properties?.border_color, theme) ?? palette?.outline;
            const inputText = resolveColorToken(properties?.text_color, theme) ?? palette?.on_surface;
            const inputRadius = properties?.corner_radius ?? resolveRadiusToken(properties?.radius_token, theme) ?? theme?.border_radii?.sm;
            return (
                <input
                    type="text"
                    readOnly
                    placeholder={resolvePropertyValue(properties?.placeholder, "Input...")}
                    value={resolvePropertyValue(properties?.text, "")}
                    style={{
                        ...(inputBg ? { backgroundColor: inputBg } : {}),
                        ...(inputBorder ? { borderColor: inputBorder } : {}),
                        ...(inputText ? { color: inputText } : {}),
                        ...(inputRadius !== undefined ? { borderRadius: `${inputRadius}px` } : {}),
                    }}
                    className="px-3 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-200 text-sm outline-none w-full"
                />
            );
        }
        case "checkbox": {
            const palette = resolveActivePalette(theme);
            const textColor = resolveColorToken(properties?.text_color, theme) ?? palette?.on_background ?? "#d4d4d8";
            return (
                <label style={{ color: textColor }} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                        type="checkbox"
                        checked={properties?.checked ?? false}
                        readOnly
                        style={{ accentColor: palette?.primary ?? "#2563eb" }}
                        className="rounded"
                    />
                    <span>{resolvePropertyValue(properties?.text, "Checkbox")}</span>
                </label>
            );
        }
        case "radio_button": {
            const palette = resolveActivePalette(theme);
            const textColor = resolveColorToken(properties?.text_color, theme) ?? palette?.on_background ?? "#d4d4d8";
            return (
                <label style={{ color: textColor }} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                        type="radio"
                        checked={properties?.checked ?? false}
                        readOnly
                        style={{ accentColor: palette?.primary ?? "#2563eb" }}
                    />
                    <span>{resolvePropertyValue(properties?.text, "Radio")}</span>
                </label>
            );
        }
        case "slider": {
            const palette = resolveActivePalette(theme);
            return (
                <input
                    type="range"
                    min={properties?.min_value ?? 0}
                    max={properties?.max_value ?? 100}
                    value={properties?.current_value ?? 50}
                    readOnly
                    style={{
                        backgroundColor: palette?.surface_variant ?? "#27272a",
                        accentColor: palette?.primary ?? "#2563eb",
                    }}
                    className="w-full h-2 rounded-lg appearance-none cursor-pointer"
                />
            );
        }
        case "progress_bar": {
            const palette = resolveActivePalette(theme);
            const minVal = properties?.min_value ?? 0;
            const maxVal = properties?.max_value ?? 100;
            const currVal = properties?.current_value ?? 50;
            const span = maxVal - minVal;
            const pct = span > 0 ? Math.max(0, Math.min(100, ((currVal - minVal) / span) * 100)) : 0;
            return (
                <div
                    style={{ backgroundColor: palette?.surface_variant ?? "#27272a" }}
                    className="w-full rounded-full h-2.5 overflow-hidden"
                >
                    <div
                        className="h-2.5 rounded-full"
                        style={{
                            width: `${Math.round(pct)}%`,
                            backgroundColor: resolveColorToken(properties?.background_color, theme) ?? palette?.primary ?? "#2563eb",
                        }}
                    />
                </div>
            );
        }
        case "combo_box": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        backgroundColor: resolveColorToken(properties?.background_color, theme) ?? palette?.surface ?? "#18181b",
                        borderColor: resolveColorToken(properties?.border_color, theme) ?? palette?.outline ?? "#3f3f46",
                        color: resolveColorToken(properties?.text_color, theme) ?? palette?.on_surface ?? "#e4e4e7",
                    }}
                    className="px-3 py-1.5 rounded border text-sm flex items-center justify-between w-full"
                >
                    <span>{resolvePropertyValue(properties?.text, "Select option")}</span>
                    <span style={{ color: palette?.on_surface_variant ?? "#71717a" }} className="text-xs">&#9662;</span>
                </div>
            );
        }
        case "table_view": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        backgroundColor: palette?.surface ?? "#18181b",
                        borderColor: palette?.outline ?? "#27272a",
                        color: palette?.on_surface ?? "#e4e4e7",
                    }}
                    className="w-full border rounded overflow-hidden text-xs"
                >
                    <div
                        style={{
                            backgroundColor: palette?.surface_variant ?? "#18181b",
                            borderColor: palette?.outline ?? "#27272a",
                            color: palette?.on_surface_variant ?? "#a1a1aa",
                        }}
                        className="flex font-semibold border-b p-2"
                    >
                        {properties?.columns?.map((col) => (
                            <div key={col.id} className="flex-1">
                                {col.title}
                            </div>
                        )) ?? <div className="flex-1">Columns</div>}
                    </div>
                    <div style={{ color: palette?.on_surface_variant ?? "#71717a" }} className="p-3 italic text-center">
                        Data Table Rows
                    </div>
                </div>
            );
        }
        case "data_grid": {
            const palette = resolveActivePalette(theme);
            const surface = palette?.surface ?? "#09090b";
            const surfaceVar = palette?.surface_variant ?? "#18181b";
            const outline = palette?.outline ?? "#27272a";
            const onSurface = palette?.on_surface ?? "#e4e4e7";
            const muted = palette?.on_surface_variant ?? "#a1a1aa";
            return (
                <div
                    style={{ backgroundColor: surface, borderColor: outline, color: onSurface }}
                    className="w-full h-full min-h-[160px] border rounded flex flex-col overflow-hidden text-xs font-sans shadow-inner"
                >
                    <div
                        style={{ backgroundColor: surfaceVar, borderColor: outline, color: muted }}
                        className="flex items-center justify-between px-2.5 py-1.5 border-b text-[11px] select-none"
                    >
                        <div className="flex items-center gap-2">
                            <span style={{ color: onSurface }} className="font-semibold">DataGrid</span>
                            <span className="px-1.5 py-0.2 rounded bg-blue-500/20 border border-blue-500/40 text-blue-400 text-[10px]">Virtualized</span>
                        </div>
                        <span className="text-[10px] font-mono">100,000 items</span>
                    </div>
                    <div
                        style={{ backgroundColor: surfaceVar, borderColor: outline, color: onSurface }}
                        className="flex font-medium border-b text-[11px]"
                    >
                        {(properties?.columns && properties.columns.length > 0 ? properties.columns : [
                            { id: "col_id", title: "ID", width: 60 },
                            { id: "col_name", title: "Name", width: 140 },
                            { id: "col_role", title: "Role", width: 120 },
                            { id: "col_status", title: "Status", width: 100 },
                        ]).map((col) => (
                            <div
                                key={col.id}
                                style={{ width: col.width ? `${col.width}px` : "auto", borderColor: outline }}
                                className="px-3 py-1.5 flex items-center justify-between border-r shrink-0 font-mono text-[11px]"
                            >
                                <span>{col.title}</span>
                                <span style={{ color: muted }} className="text-[9px]">▲▼</span>
                            </div>
                        ))}
                    </div>
                    <div className="flex-1 flex flex-col overflow-hidden relative font-mono text-[11px]">
                        {[
                            { id: "#001", name: "Alpha Service", role: "Cluster", status: "Active" },
                            { id: "#002", name: "Beta Worker", role: "Compute", status: "Active" },
                            { id: "#003", name: "Gamma Gateway", role: "Ingress", status: "Idle" },
                            { id: "#004", name: "Delta Storage", role: "Database", status: "Active" },
                            { id: "#005", name: "Epsilon Telemetry", role: "Observability", status: "Active" },
                        ].map((row, idx) => (
                            <div
                                key={row.id}
                                style={{
                                    backgroundColor: idx % 2 === 0 ? surface : surfaceVar,
                                    borderColor: outline,
                                    color: onSurface,
                                }}
                                className="flex items-center px-3 py-1 border-b"
                            >
                                <span style={{ color: muted }} className="w-[60px] shrink-0">{row.id}</span>
                                <span className="w-[140px] shrink-0 font-sans">{row.name}</span>
                                <span style={{ color: muted }} className="w-[120px] shrink-0">{row.role}</span>
                                <span className="w-[100px] shrink-0 text-emerald-500 text-[10px]">● {row.status}</span>
                            </div>
                        ))}
                    </div>
                    <div
                        style={{ backgroundColor: surfaceVar, borderColor: outline, color: muted }}
                        className="px-3 py-1 border-t text-[10px] flex justify-between select-none"
                    >
                        <span>Rendering rows 1-5 of 100,000 (virtual window 140px)</span>
                        <span>Row Height: {properties?.row_height ?? 28}px</span>
                    </div>
                </div>
            );
        }
        case "chart":
        case "line_chart":
        case "bar_chart":
        case "pie_chart":
        case "scatter_chart": {
            const palette = resolveActivePalette(theme);
            const surface = palette?.surface ?? "#09090b";
            const outline = palette?.outline ?? "#27272a";
            const onSurface = palette?.on_surface ?? "#e4e4e7";
            const muted = palette?.on_surface_variant ?? "#71717a";
            return (
                <div
                    style={{ backgroundColor: surface, borderColor: outline, color: onSurface }}
                    className="w-full h-full min-h-[180px] p-3 rounded border flex flex-col justify-between overflow-hidden shadow-inner"
                >
                    <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold">{resolvePropertyValue(properties?.text, "Analytics & Financial Series")}</span>
                            <span style={{ color: muted }} className="text-[10px] font-mono">{properties?.chart_x_axis ?? "Q1-Q4"}</span>
                        </div>
                        <div style={{ color: muted }} className="flex items-center gap-1.5 text-[10px]">
                            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-500" /> ARR</span>
                            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" /> Margin</span>
                        </div>
                    </div>
                    <div className="flex-1 w-full relative flex items-center justify-center">
                        <svg className="w-full h-full overflow-visible" viewBox="0 0 400 160" preserveAspectRatio="none">
                            <defs>
                                <linearGradient id="chartGradientBlue" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.4" />
                                    <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                                </linearGradient>
                                <linearGradient id="chartGradientGreen" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor="#10b981" stopOpacity="0.3" />
                                    <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                                </linearGradient>
                            </defs>
                            <line x1="0" y1="40" x2="400" y2="40" stroke={outline} strokeDasharray="3 3" />
                            <line x1="0" y1="80" x2="400" y2="80" stroke={outline} strokeDasharray="3 3" />
                            <line x1="0" y1="120" x2="400" y2="120" stroke={outline} strokeDasharray="3 3" />
                            <path
                                d="M0,130 C60,110 120,80 180,95 C240,110 300,50 400,30 L400,160 L0,160 Z"
                                fill="url(#chartGradientBlue)"
                            />
                            <path
                                d="M0,130 C60,110 120,80 180,95 C240,110 300,50 400,30"
                                fill="none"
                                stroke="#3b82f6"
                                strokeWidth="2.5"
                            />
                            <path
                                d="M0,145 C70,130 140,115 210,120 C280,125 340,90 400,75 L400,160 L0,160 Z"
                                fill="url(#chartGradientGreen)"
                            />
                            <path
                                d="M0,145 C70,130 140,115 210,120 C280,125 340,90 400,75"
                                fill="none"
                                stroke="#10b981"
                                strokeWidth="2"
                                strokeDasharray="4 2"
                            />
                            <circle cx="180" cy="95" r="4" fill="#3b82f6" stroke={surface} strokeWidth="2" />
                            <circle cx="400" cy="30" r="4" fill="#3b82f6" stroke={surface} strokeWidth="2" />
                        </svg>
                    </div>
                    <div style={{ borderColor: outline, color: muted }} className="flex items-center justify-between pt-1 border-t text-[10px] font-mono">
                        <span>Jan</span>
                        <span>Mar</span>
                        <span>Jun</span>
                        <span>Sep</span>
                        <span>Dec</span>
                    </div>
                </div>
            );
        }
        case "tree_view": {
            const palette = resolveActivePalette(theme);
            const surface = palette?.surface ?? "#09090b";
            const outline = palette?.outline ?? "#27272a";
            const onSurface = palette?.on_surface ?? "#e4e4e7";
            const muted = palette?.on_surface_variant ?? "#a1a1aa";
            return (
                <div
                    style={{ backgroundColor: surface, borderColor: outline, color: onSurface }}
                    className="w-full h-full min-h-[160px] p-2 rounded border text-xs font-sans flex flex-col gap-1 overflow-hidden"
                >
                    <div style={{ borderColor: outline }} className="flex items-center gap-1.5 px-1 py-1 font-semibold border-b pb-1.5 mb-1">
                        <span style={{ color: muted }}>▾</span>
                        <span>📂</span>
                        <span>{resolvePropertyValue(properties?.text, "Project Explorer")}</span>
                    </div>
                    <div className="flex flex-col gap-0.5 pl-3">
                        <div className="flex items-center gap-1.5 px-1 py-0.5 rounded cursor-pointer">
                            <span style={{ color: muted }} className="text-[10px]">▾</span>
                            <span>📁</span>
                            <span className="font-mono text-[11px]">src/</span>
                        </div>
                        <div style={{ borderColor: outline }} className="flex flex-col gap-0.5 pl-4 border-l ml-1.5">
                            <div className="flex items-center gap-1.5 px-1 py-0.5 rounded bg-blue-500/20 text-blue-400">
                                <span>📄</span>
                                <span className="font-mono text-[11px]">main.rs</span>
                            </div>
                            <div style={{ color: muted }} className="flex items-center gap-1.5 px-1 py-0.5 rounded">
                                <span>📄</span>
                                <span className="font-mono text-[11px]">ui_generated.rs</span>
                            </div>
                            <div style={{ color: muted }} className="flex items-center gap-1.5 px-1 py-0.5 rounded">
                                <span>📄</span>
                                <span className="font-mono text-[11px]">controller.rs</span>
                            </div>
                        </div>
                        <div style={{ color: muted }} className="flex items-center gap-1.5 px-1 py-0.5 rounded cursor-pointer">
                            <span className="text-[10px]">▸</span>
                            <span>📁</span>
                            <span className="font-mono text-[11px]">assets/</span>
                        </div>
                        <div style={{ color: muted }} className="flex items-center gap-1.5 px-1 py-0.5 rounded">
                            <span className="text-[10px]">▸</span>
                            <span>⚙️</span>
                            <span className="font-mono text-[11px]">Cargo.toml</span>
                        </div>
                    </div>
                </div>
            );
        }
        case "viewport3_d":
        case "canvas3_d":
            return (
                <div className="w-full h-full min-h-[180px] rounded bg-gradient-to-b from-slate-950 via-zinc-950 to-slate-900 border border-zinc-700/80 relative flex flex-col justify-between overflow-hidden p-2 shadow-2xl">
                    <div className="flex items-center justify-between text-[10px] text-zinc-400 z-10 bg-zinc-900/70 backdrop-blur px-2 py-1 rounded border border-zinc-800">
                        <span className="font-semibold text-zinc-200 flex items-center gap-1">
                            <span>🧊</span> Viewport3D
                        </span>
                        <span className="font-mono text-zinc-400">FOV: {properties?.camera_fov ?? 60}° • GLTF PBR</span>
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <svg className="w-full h-full opacity-30" viewBox="0 0 200 140">
                            <line x1="100" y1="70" x2="20" y2="130" stroke="#38bdf8" strokeWidth="0.5" />
                            <line x1="100" y1="70" x2="180" y2="130" stroke="#38bdf8" strokeWidth="0.5" />
                            <line x1="100" y1="70" x2="100" y2="10" stroke="#38bdf8" strokeWidth="0.5" />
                            <polygon points="100,20 160,50 160,110 100,135 40,110 40,50" fill="none" stroke="#60a5fa" strokeWidth="0.75" strokeDasharray="2 2" />
                            <polygon points="100,45 135,65 135,100 100,115 65,100 65,65" fill="#3b82f6" fillOpacity="0.15" stroke="#38bdf8" strokeWidth="1.5" />
                            <line x1="100" y1="45" x2="100" y2="115" stroke="#38bdf8" strokeWidth="1" />
                            <line x1="100" y1="80" x2="135" y2="100" stroke="#38bdf8" strokeWidth="1" />
                            <line x1="100" y1="80" x2="65" y2="100" stroke="#38bdf8" strokeWidth="1" />
                        </svg>
                    </div>
                    <div className="z-10 flex items-end justify-between text-[9px] text-zinc-400 font-mono">
                        <div className="flex items-center gap-1.5 bg-black/50 px-1.5 py-0.5 rounded border border-zinc-800">
                            <span className="text-rose-400">X: 1.0</span>
                            <span className="text-emerald-400">Y: 0.0</span>
                            <span className="text-blue-400">Z: 0.5</span>
                        </div>
                        <span className="text-zinc-500">60 FPS • {properties?.model_3d_path ?? "mesh_model.gltf"}</span>
                    </div>
                </div>
            );
        case "menu_bar": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        backgroundColor: palette?.surface ?? "#18181b",
                        borderColor: palette?.outline ?? "#27272a",
                        color: palette?.on_surface ?? "#d4d4d8",
                    }}
                    className="flex items-center gap-4 px-3 py-1 border-b text-xs"
                >
                    <span>File</span>
                    <span>Edit</span>
                    <span>View</span>
                    <span>Help</span>
                </div>
            );
        }
        case "menu":
        case "menu_item": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        backgroundColor: palette?.surface ?? "#18181b",
                        borderColor: palette?.outline ?? "#27272a",
                        color: palette?.on_surface ?? "#d4d4d8",
                    }}
                    className="px-2.5 py-1 rounded border text-xs flex items-center justify-between"
                >
                    <span>{resolvePropertyValue(properties?.text, widget_type === "menu" ? "Menu" : "Menu Item")}</span>
                    {widget_type === "menu" && <span className="text-[10px]">▸</span>}
                </div>
            );
        }
        case "menu_separator": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{ backgroundColor: palette?.outline ?? "#3f3f46" }}
                    className="w-full h-px my-1"
                />
            );
        }
        case "rectangle": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    className="w-full h-full min-w-[48px] min-h-[32px] border rounded"
                    style={{
                        backgroundColor: resolveColorToken(properties?.background_color, theme) ?? palette?.surface_variant ?? "#27272a",
                        borderColor: resolveColorToken(properties?.border_color, theme) ?? palette?.outline ?? "#3f3f46",
                        borderRadius: properties?.corner_radius,
                    }}
                />
            );
        }
        case "circle":
        case "ellipse": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    className="w-full h-full min-w-[40px] min-h-[40px] rounded-full border"
                    style={{
                        backgroundColor: resolveColorToken(properties?.background_color, theme) ?? palette?.primary ?? "#8b5cf6",
                        borderColor: resolveColorToken(properties?.border_color, theme) ?? palette?.outline ?? "#3f3f46",
                    }}
                />
            );
        }
        case "line":
        case "path": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{ backgroundColor: resolveColorToken(properties?.border_color, theme) ?? palette?.outline ?? "#71717a" }}
                    className="w-full h-0.5 rounded"
                />
            );
        }
        case "tab_pane": {
            const palette = resolveActivePalette(theme);
            const tabs =
                node.properties?.tabs && node.properties.tabs.length > 0
                    ? node.properties.tabs
                    : ["Tab 1", "Tab 2"];
            const activeTab = node.properties?.active_tab ?? 0;
            return (
                <div
                    style={{ borderColor: palette?.outline ?? "#3f3f46" }}
                    className="w-full px-1.5 py-1 border-b flex flex-wrap items-center gap-1"
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    {tabs.map((label, idx) => {
                        const isActive = idx === activeTab;
                        return (
                            <button
                                key={`${node.id}-tab-${idx}`}
                                type="button"
                                data-testid={`tab-pill-${node.id}-${idx}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    executeNodeMutation?.(
                                        `Switch ${node.id} active tab to ${label}`,
                                        (root) =>
                                            updateNodeProperty(root, node.id, (n) => ({
                                                ...n,
                                                properties: {
                                                    ...(n.properties ?? {}),
                                                    active_tab: idx,
                                                },
                                            }))
                                    );
                                }}
                                className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors ${
                                    isActive
                                        ? "bg-blue-600 text-white"
                                        : "bg-zinc-800/80 text-zinc-400 hover:text-zinc-100"
                                }`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
            );
        }
        case "tooltip": {
            const tipText = node.properties?.tooltip_text ?? "Tooltip";
            const pos = node.properties?.tooltip_position ?? "top";
            const posClass =
                pos === "bottom"
                    ? "top-full left-1/2 -translate-x-1/2 mt-1"
                    : pos === "left"
                    ? "right-full top-1/2 -translate-y-1/2 mr-1"
                    : pos === "right"
                    ? "left-full top-1/2 -translate-y-1/2 ml-1"
                    : "bottom-full left-1/2 -translate-x-1/2 mb-1";
            return (
                <div
                    className={`pointer-events-none absolute ${posClass} z-40 px-2 py-0.5 rounded bg-zinc-950 border border-zinc-600 text-zinc-100 text-[10px] font-mono whitespace-nowrap shadow-lg ${
                        _selectedNodeId === node.id ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                    } transition-opacity`}
                >
                    {tipText}
                </div>
            );
        }
        case "split_pane":
        case "accordion": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        borderColor: palette?.outline ?? "#3f3f46",
                        color: palette?.on_surface_variant ?? "#a1a1aa",
                    }}
                    className="w-full px-2 py-1 border-b text-[10px] font-mono uppercase tracking-wider flex items-center justify-between"
                >
                    <span>{getWidgetTypeLabel(widget_type)}</span>
                    <span>#{node.id}</span>
                </div>
            );
        }
        case "custom_component": {
            const palette = resolveActivePalette(theme);
            return (
                <div
                    style={{
                        backgroundColor: palette?.surface ?? "#18181b",
                        borderColor: palette?.primary ?? "#3b82f6",
                        color: palette?.on_surface ?? "#e4e4e7",
                    }}
                    className="w-full px-2.5 py-1.5 rounded border border-dashed text-xs font-mono flex items-center justify-between gap-2"
                >
                    <span>🧩 {properties?.custom_type || node.id}</span>
                    <span className="text-[10px] opacity-70">component</span>
                </div>
            );
        }
        case "conditional_node": {
            const branches = node.branches ?? [];
            const activeBranchId = node.active_branch ?? branches[0]?.id;
            return (
                <div className="w-full flex flex-col p-2 rounded border border-dashed border-amber-500/50 bg-amber-950/20 text-amber-300 gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-mono font-semibold px-2 py-0.5 bg-amber-500/20 rounded w-fit border border-amber-500/30">
                            <span>🔀 Condition:</span>
                            <span className="text-amber-100">{node.properties?.condition ?? "state.status"}</span>
                        </div>
                        {branches.length > 0 && (
                            <div
                                className="flex items-center gap-1 bg-zinc-950/80 p-0.5 rounded border border-amber-500/30"
                                onPointerDown={(e) => e.stopPropagation()}
                            >
                                {branches.map((branch) => {
                                    const isActive = branch.id === activeBranchId;
                                    return (
                                        <button
                                            key={branch.id}
                                            type="button"
                                            data-testid={`branch-pill-${node.id}-${branch.id}`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                executeNodeMutation?.(
                                                    `Switch ${node.id} preview branch to ${branch.label}`,
                                                    (root) =>
                                                        updateBranchOnNode(root, node.id, branch.id)
                                                );
                                            }}
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                                                isActive
                                                    ? "bg-amber-500 text-zinc-950 font-bold"
                                                    : "text-amber-200/80 hover:bg-amber-500/20"
                                            }`}
                                        >
                                            {branch.label}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </div>
            );
        }
        case "generic_widget":
            return (
                <GenericWidgetPlaceholder
                    node={node}
                    isSelected={_selectedNodeId === node.id}
                />
            );
        default:
            return null;
    }
}

