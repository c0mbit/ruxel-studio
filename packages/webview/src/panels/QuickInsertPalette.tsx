import { FC, useEffect, useMemo, useRef, useState } from "react";
import type { WidgetType } from "@ruxel/shared-types";
import { useEditorStore } from "../state/editorStore";
import { useDocumentMutation } from "../hooks/useDocumentMutation";
import { findNodeById, findParentNode, insertChild } from "../utils/treeTraversal";
import {
    PALETTE_CATEGORIES,
    collectAllIds,
    createDefaultWidgetNode,
    getWidgetTypeIcon,
    getWidgetTypeLabel,
    isContainerWidget,
} from "../utils/widgetFactory";
import { createPrefabInstanceNode, listPrefabs } from "../utils/prefabs";
import { rankFuzzyItems } from "../utils/fuzzySearch";

interface QuickInsertPaletteProps {
    readonly onDocumentChange?: (rawText: string, summary?: string) => void;
}

type InsertOption =
    | {
          readonly kind: "widget";
          readonly key: string;
          readonly label: string;
          readonly category: string;
          readonly icon: string;
          readonly widgetType: WidgetType;
      }
    | {
          readonly kind: "prefab";
          readonly key: string;
          readonly label: string;
          readonly category: string;
          readonly icon: string;
          readonly prefabName: string;
      };

export const QuickInsertPalette: FC<QuickInsertPaletteProps> = ({
    onDocumentChange,
}) => {
    const isOpen = useEditorStore((state) => state.isQuickInsertOpen);
    const setIsOpen = useEditorStore((state) => state.setIsQuickInsertOpen);
    const document = useEditorStore((state) => state.document);
    const selectedNodeId = useEditorStore((state) => state.selectedNodeId);
    const setSelectedNodeId = useEditorStore((state) => state.setSelectedNodeId);
    const { executeNodeMutation } = useDocumentMutation(onDocumentChange);

    const [query, setQuery] = useState("");
    const [activeIndex, setActiveIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const allOptions = useMemo<readonly InsertOption[]>(() => {
        const seen = new Set<string>();
        const items: InsertOption[] = [];
        for (const cat of PALETTE_CATEGORIES) {
            for (const widgetType of cat.types) {
                if (seen.has(widgetType)) continue;
                seen.add(widgetType);
                items.push({
                    kind: "widget",
                    key: `w:${widgetType}`,
                    label: getWidgetTypeLabel(widgetType),
                    category: cat.name,
                    icon: getWidgetTypeIcon(widgetType),
                    widgetType,
                });
            }
        }
        if (document) {
            for (const prefab of listPrefabs(document)) {
                items.push({
                    kind: "prefab",
                    key: `p:${prefab.name}`,
                    label: prefab.name,
                    category: "Prefabs",
                    icon: "🧩",
                    prefabName: prefab.name,
                });
            }
        }
        return items;
    }, [document]);

    const ranked = useMemo(
        () =>
            rankFuzzyItems(
                allOptions,
                query,
                (opt) => `${opt.label} ${opt.category}`
            ),
        [allOptions, query]
    );

    useEffect(() => {
        if (isOpen) {
            setQuery("");
            setActiveIndex(0);
            const timer = setTimeout(() => inputRef.current?.focus(), 0);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [isOpen]);

    useEffect(() => {
        setActiveIndex(0);
    }, [query]);

    if (!isOpen || !document) {
        return null;
    }

    const insertOption = (opt: InsertOption) => {
        const existingIds = collectAllIds(document.root);
        let targetParentId = document.root.id;
        if (selectedNodeId) {
            const selected = findNodeById(document.root, selectedNodeId);
            if (selected && isContainerWidget(selected.widget_type)) {
                targetParentId = selectedNodeId;
            } else if (selectedNodeId !== document.root.id) {
                const parent = findParentNode(document.root, selectedNodeId);
                if (parent) {
                    targetParentId = parent.id;
                }
            }
        }

        if (opt.kind === "widget") {
            const node = createDefaultWidgetNode(opt.widgetType, existingIds);
            executeNodeMutation(`Quick Insert ${opt.label}`, (root) =>
                insertChild(root, targetParentId, node)
            );
            setSelectedNodeId(node.id);
        } else {
            const node = createPrefabInstanceNode(opt.prefabName, existingIds);
            executeNodeMutation(`Quick Insert Prefab ${opt.prefabName}`, (root) =>
                insertChild(root, targetParentId, node)
            );
            setSelectedNodeId(node.id);
        }
        setIsOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            setIsOpen(false);
        } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((prev) =>
                ranked.length === 0 ? 0 : (prev + 1) % ranked.length
            );
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((prev) =>
                ranked.length === 0 ? 0 : (prev - 1 + ranked.length) % ranked.length
            );
        } else if (e.key === "Enter") {
            e.preventDefault();
            const chosen = ranked[activeIndex]?.item;
            if (chosen) {
                insertOption(chosen);
            }
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/50 backdrop-blur-sm"
            onClick={() => setIsOpen(false)}
            role="dialog"
            aria-label="Quick Widget Insert"
        >
            <div
                className="w-full max-w-md bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-2.5 border-b border-zinc-800 flex items-center gap-2">
                    <span className="text-xs font-mono text-blue-400 px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30">
                        /
                    </span>
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Insert widget or prefab... (Enter to insert)"
                        className="flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
                    />
                    <span className="text-[10px] font-mono text-zinc-500">ESC</span>
                </div>

                <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
                    {ranked.length === 0 ? (
                        <div className="py-6 text-center text-xs text-zinc-500">
                            No matching widgets or prefabs.
                        </div>
                    ) : (
                        ranked.map(({ item }, idx) => (
                            <button
                                key={item.key}
                                type="button"
                                onMouseEnter={() => setActiveIndex(idx)}
                                onClick={() => insertOption(item)}
                                className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition-colors ${
                                    idx === activeIndex
                                        ? "bg-blue-600/30 text-white border border-blue-500/50"
                                        : "text-zinc-300 hover:bg-zinc-800 border border-transparent"
                                }`}
                            >
                                <span className="flex items-center gap-2 truncate">
                                    <span>{item.icon}</span>
                                    <span className="font-medium truncate">{item.label}</span>
                                </span>
                                <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                    {item.category}
                                </span>
                            </button>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
};
