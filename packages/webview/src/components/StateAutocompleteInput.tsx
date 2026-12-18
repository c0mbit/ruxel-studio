import { FC, useEffect, useId, useMemo, useRef, useState } from "react";
import type { BindingCompletionItem } from "@ruxel/shared-types";
import type { InferredStateField, InferredStateTypeName } from "../utils/stateInference";

interface StateAutocompleteInputProps {
    readonly value?: string;
    readonly onChange: (val: string) => void;
    readonly inferredFields: readonly InferredStateField[];
    readonly lspCompletions?: readonly BindingCompletionItem[];
    readonly onRequestCompletions?: (prefix: string) => void;
    readonly placeholder?: string;
}

interface UnifiedSuggestionItem {
    readonly id: string;
    readonly insertText: string;
    readonly subtitle: string;
    readonly badgeText: string;
    readonly badgeClass: string;
    readonly isLsp: boolean;
}

const TYPE_BADGE_COLORS: Readonly<Record<InferredStateTypeName, string>> = {
    String: "bg-teal-950/70 text-teal-300 border-teal-800/80",
    bool: "bg-amber-950/70 text-amber-300 border-amber-800/80",
    f64: "bg-purple-950/70 text-purple-300 border-purple-800/80",
    "Option<String>": "bg-blue-950/70 text-blue-300 border-blue-800/80",
    "Vec<String>": "bg-emerald-950/70 text-emerald-300 border-emerald-800/80",
};

const LSP_KIND_COLORS: Readonly<Record<BindingCompletionItem["kind"], string>> = {
    field: "bg-cyan-950/80 text-cyan-300 border-cyan-700/80",
    method: "bg-indigo-950/80 text-indigo-300 border-indigo-700/80",
    struct: "bg-violet-950/80 text-violet-300 border-violet-700/80",
    variable: "bg-sky-950/80 text-sky-300 border-sky-700/80",
};

export const StateAutocompleteInput: FC<StateAutocompleteInputProps> = ({
    value,
    onChange,
    inferredFields,
    lspCompletions = [],
    onRequestCompletions,
    placeholder = "app_state.field",
}) => {
    const [draft, setDraft] = useState(value ?? "");
    const [isOpen, setIsOpen] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState(0);

    const containerRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const requestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const draftRef = useRef(draft);
    const listboxId = useId();

    useEffect(() => {
        setDraft(value ?? "");
        draftRef.current = value ?? "";
    }, [value]);

    useEffect(() => {
        draftRef.current = draft;
    }, [draft]);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(e.target as Node)
            ) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            if (requestTimerRef.current) {
                clearTimeout(requestTimerRef.current);
            }
            if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
            }
        };
    }, []);

    const scheduleCompletionRequest = (prefix: string) => {
        if (!onRequestCompletions) {
            return;
        }
        if (requestTimerRef.current) {
            clearTimeout(requestTimerRef.current);
        }
        requestTimerRef.current = setTimeout(() => {
            requestTimerRef.current = null;
            onRequestCompletions(prefix);
        }, 150);
    };

    const suggestions = useMemo<UnifiedSuggestionItem[]>(() => {
        const clean = draft.trim().toLowerCase();
        const bareClean = clean.replace(/^(app_state|state|self)\./, "");
        const seen = new Set<string>();
        const items: UnifiedSuggestionItem[] = [];

        for (const comp of lspCompletions) {
            if (seen.has(comp.insertText)) {
                continue;
            }
            const matches =
                !clean ||
                comp.insertText.toLowerCase().includes(clean) ||
                comp.label.toLowerCase().includes(clean) ||
                (bareClean.length > 0 &&
                    (comp.label.toLowerCase().includes(bareClean) ||
                        comp.insertText.toLowerCase().includes(bareClean)));
            if (!matches) {
                continue;
            }
            seen.add(comp.insertText);
            items.push({
                id: `lsp_${comp.insertText}`,
                insertText: comp.insertText,
                subtitle: comp.detail || (comp.source === "lsp" ? "rust-analyzer" : "rust symbol"),
                badgeText: comp.source === "lsp" ? `LSP ${comp.kind}` : comp.kind,
                badgeClass:
                    LSP_KIND_COLORS[comp.kind] ??
                    "bg-zinc-800 text-zinc-300 border-zinc-700",
                isLsp: true,
            });
        }

        for (const f of inferredFields) {
            if (seen.has(f.fullPath)) {
                continue;
            }
            const matches =
                !clean ||
                f.fullPath.toLowerCase().includes(clean) ||
                f.name.toLowerCase().includes(clean) ||
                f.sourceNodeId.toLowerCase().includes(clean);
            if (!matches) {
                continue;
            }
            seen.add(f.fullPath);
            items.push({
                id: `inf_${f.fullPath}_${f.sourceNodeId}`,
                insertText: f.fullPath,
                subtitle: f.isImplicit
                    ? `implicit #${f.sourceNodeId}`
                    : `bound #${f.sourceNodeId}`,
                badgeText: f.typeName,
                badgeClass:
                    TYPE_BADGE_COLORS[f.typeName] ??
                    "bg-zinc-800 text-zinc-300 border-zinc-700",
                isLsp: false,
            });
        }

        return items;
    }, [draft, inferredFields, lspCompletions]);

    const safeSelectedIndex =
        suggestions.length > 0
            ? Math.min(selectedIndex, suggestions.length - 1)
            : 0;

    const commitDraft = (nextValue: string) => {
        const trimmed = nextValue.trim();
        if (trimmed !== (value ?? "").trim()) {
            onChange(trimmed);
        }
    };

    const handleSelect = (item: UnifiedSuggestionItem) => {
        setDraft(item.insertText);
        onChange(item.insertText);
        setIsOpen(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            setIsOpen(true);
            onRequestCompletions?.(draft);
            return;
        }

        if (isOpen && suggestions.length > 0) {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((prev) => (prev + 1) % suggestions.length);
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex(
                    (prev) => (prev - 1 + suggestions.length) % suggestions.length
                );
                return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
                const target = suggestions[safeSelectedIndex];
                if (target) {
                    e.preventDefault();
                    handleSelect(target);
                    return;
                }
            }
            if (e.key === "Escape") {
                e.preventDefault();
                setIsOpen(false);
                return;
            }
        }

        if (e.key === "Enter") {
            commitDraft(draft);
            setIsOpen(false);
        }
    };

    const activeOptionId =
        isOpen && suggestions[safeSelectedIndex]
            ? `${listboxId}_opt_${safeSelectedIndex}`
            : undefined;

    return (
        <div ref={containerRef} className="flex-1 relative">
            <div className="flex items-center gap-1">
                <input
                    ref={inputRef}
                    type="text"
                    role="combobox"
                    aria-expanded={isOpen}
                    aria-autocomplete="list"
                    aria-controls={isOpen ? listboxId : undefined}
                    aria-activedescendant={activeOptionId}
                    value={draft}
                    onChange={(e) => {
                        const nextVal = e.target.value;
                        setDraft(nextVal);
                        setIsOpen(true);
                        setSelectedIndex(0);
                        scheduleCompletionRequest(nextVal);
                    }}
                    onFocus={() => {
                        setIsOpen(true);
                        setSelectedIndex(0);
                        onRequestCompletions?.(draft);
                    }}
                    onBlur={() => {
                        if (blurTimerRef.current) {
                            clearTimeout(blurTimerRef.current);
                        }
                        blurTimerRef.current = setTimeout(() => {
                            blurTimerRef.current = null;
                            commitDraft(draftRef.current);
                        }, 150);
                    }}
                    onKeyDown={handleKeyDown}
                    className="w-full h-5 px-1.5 rounded bg-zinc-950 border border-zinc-700 text-[10px] text-zinc-200 font-mono outline-none focus:border-blue-500/70"
                    placeholder={placeholder}
                />
                {draft && (
                    <button
                        type="button"
                        onClick={() => {
                            setDraft("");
                            onChange("");
                            setIsOpen(false);
                        }}
                        className="w-4 h-4 flex items-center justify-center text-zinc-500 hover:text-zinc-300 text-xs shrink-0"
                    >
                        ×
                    </button>
                )}
            </div>

            {isOpen && (
                <div
                    id={listboxId}
                    role="listbox"
                    className="absolute top-full left-0 right-0 mt-1 z-50 bg-zinc-900 border border-zinc-700 rounded-md shadow-2xl overflow-hidden max-h-48 overflow-y-auto scrollbar-thin scrollbar-thumb-zinc-700"
                >
                    <div className="px-2 py-1 bg-zinc-950 border-b border-zinc-800 flex items-center justify-between text-[9px] text-zinc-400 select-none">
                        <span>Rust &amp; AppState Bindings</span>
                        <span>{suggestions.length} available</span>
                    </div>

                    {suggestions.length === 0 ? (
                        <div className="p-2 text-center text-zinc-500 text-[10px] italic">
                            No matching bindings
                        </div>
                    ) : (
                        suggestions.map((item, idx) => {
                            const isHighlighted = idx === safeSelectedIndex;
                            return (
                                <button
                                    key={item.id}
                                    id={`${listboxId}_opt_${idx}`}
                                    role="option"
                                    aria-selected={isHighlighted}
                                    type="button"
                                    onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleSelect(item);
                                    }}
                                    onMouseEnter={() => setSelectedIndex(idx)}
                                    className={`w-full px-2 py-1 text-left flex items-center justify-between gap-1 transition-colors ${
                                        isHighlighted
                                            ? "bg-blue-600/25 border-l-2 border-blue-500"
                                            : "hover:bg-zinc-800/70"
                                    }`}
                                >
                                    <div className="flex flex-col truncate">
                                        <span className="font-mono text-[10px] text-zinc-200 truncate">
                                            {item.insertText}
                                        </span>
                                        <span className="text-[9px] text-zinc-500 truncate">
                                            {item.subtitle}
                                        </span>
                                    </div>
                                    <span
                                        className={`px-1 py-0.2 rounded border text-[9px] font-mono shrink-0 ${item.badgeClass}`}
                                    >
                                        {item.badgeText}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>
            )}
        </div>
    );
};
