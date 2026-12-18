import { useEffect, useRef } from "react";
import { useHistoryStore } from "../state/historyStore";

interface KeyboardShortcutsOptions {
    readonly onUndo?: () => void;
    readonly onRedo?: () => void;
    readonly onSave?: () => void;
    readonly onDelete?: () => void;
    readonly onDuplicate?: () => void;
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
            const isInputTarget =
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLTextAreaElement;

            const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
            const modifierKey = isMac ? e.metaKey : e.ctrlKey;

            if (modifierKey && e.key.toLowerCase() === "s") {
                e.preventDefault();
                optionsRef.current?.onSave?.();
                return;
            }

            if (isInputTarget) {
                return;
            }

            if (modifierKey && e.key.toLowerCase() === "z") {
                e.preventDefault();
                if (e.shiftKey) {
                    redo();
                    optionsRef.current?.onRedo?.();
                } else {
                    undo();
                    optionsRef.current?.onUndo?.();
                }
                return;
            }

            if (modifierKey && e.key.toLowerCase() === "y") {
                e.preventDefault();
                redo();
                optionsRef.current?.onRedo?.();
                return;
            }

            if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                optionsRef.current?.onDelete?.();
                return;
            }

            if (modifierKey && e.key.toLowerCase() === "d") {
                e.preventDefault();
                optionsRef.current?.onDuplicate?.();
                return;
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [undo, redo]);
}
