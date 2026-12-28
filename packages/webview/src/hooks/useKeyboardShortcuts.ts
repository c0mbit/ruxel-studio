import { useEffect, useRef } from "react";
import { useHistoryStore } from "../state/historyStore";

interface KeyboardShortcutsOptions {
    readonly onUndo?: () => void;
    readonly onRedo?: () => void;
    readonly onSave?: () => void;
    readonly onDelete?: () => void;
    readonly onDuplicate?: () => void;
    readonly onCopy?: () => void;
    readonly onPaste?: () => void;
    readonly onQuickInsert?: () => void;
}

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
    if (!target || typeof target !== "object") {
        return false;
    }
    const el = target as HTMLElement;
    const tag = el.tagName?.toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return true;
    }
    if (el.isContentEditable) {
        return true;
    }
    if (typeof el.closest === "function" && el.closest("[contenteditable='true']")) {
        return true;
    }
    if (typeof el.closest === "function" && el.closest("[role='dialog']")) {
        return true;
    }
    return false;
}

export function matchPhysicalKeyCode(e: Pick<KeyboardEvent, "code" | "key">, code: string, fallbackKey: string): boolean {
    if (e.code) {
        return e.code === code;
    }
    return e.key?.toLowerCase() === fallbackKey;
}

export function useKeyboardShortcuts(options?: KeyboardShortcutsOptions): void {
    const undo = useHistoryStore((state) => state.undo);
    const redo = useHistoryStore((state) => state.redo);
    const optionsRef = useRef(options);

    useEffect(() => {
        optionsRef.current = options;
    }, [options]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const isInputTarget = isEditableKeyboardTarget(e.target);

            const isMac =
                typeof navigator !== "undefined" &&
                navigator.platform.toUpperCase().indexOf("MAC") >= 0;
            const modifierKey = isMac ? e.metaKey : e.ctrlKey;

            if (modifierKey && !e.altKey && matchPhysicalKeyCode(e, "KeyS", "s")) {
                e.preventDefault();
                optionsRef.current?.onSave?.();
                return;
            }

            const hasOpenDialog =
                typeof document !== "undefined" &&
                typeof document.querySelector === "function" &&
                document.querySelector("[role='dialog']") !== null;

            if (isInputTarget || hasOpenDialog) {
                return;
            }

            if (modifierKey && !e.altKey && matchPhysicalKeyCode(e, "KeyZ", "z")) {
                e.preventDefault();
                if (e.shiftKey) {
                    if (optionsRef.current?.onRedo) {
                        optionsRef.current.onRedo();
                    } else {
                        redo();
                    }
                } else {
                    if (optionsRef.current?.onUndo) {
                        optionsRef.current.onUndo();
                    } else {
                        undo();
                    }
                }
                return;
            }

            if (modifierKey && !e.altKey && matchPhysicalKeyCode(e, "KeyY", "y")) {
                e.preventDefault();
                if (optionsRef.current?.onRedo) {
                    optionsRef.current.onRedo();
                } else {
                    redo();
                }
                return;
            }

            if (
                (modifierKey && !e.altKey && !e.shiftKey && matchPhysicalKeyCode(e, "KeyK", "k")) ||
                (!modifierKey && !e.altKey && !e.shiftKey && e.key === "/")
            ) {
                if (optionsRef.current?.onQuickInsert) {
                    e.preventDefault();
                    optionsRef.current.onQuickInsert();
                    return;
                }
            }

            if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                optionsRef.current?.onDelete?.();
                return;
            }

            if (modifierKey && !e.altKey && matchPhysicalKeyCode(e, "KeyD", "d")) {
                e.preventDefault();
                optionsRef.current?.onDuplicate?.();
                return;
            }

            if (modifierKey && !e.altKey && !e.shiftKey && matchPhysicalKeyCode(e, "KeyC", "c")) {
                const selectionText =
                    typeof window !== "undefined" ? window.getSelection()?.toString() : "";
                if (!selectionText) {
                    e.preventDefault();
                    optionsRef.current?.onCopy?.();
                }
                return;
            }

            if (modifierKey && !e.altKey && !e.shiftKey && matchPhysicalKeyCode(e, "KeyV", "v")) {
                e.preventDefault();
                optionsRef.current?.onPaste?.();
                return;
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [undo, redo]);
}
