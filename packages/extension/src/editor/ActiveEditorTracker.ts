export class ActiveEditorTracker<T> {
    private readonly managers = new Map<string, T>();
    private activeManager: T | undefined = undefined;

    public register(key: string, manager: T, isActive: boolean): void {
        this.managers.set(key, manager);
        if (isActive) {
            this.activeManager = manager;
        }
    }

    public setActiveState(manager: T, isActive: boolean): void {
        if (isActive) {
            this.activeManager = manager;
        } else if (this.activeManager === manager) {
            this.activeManager = undefined;
        }
    }

    public unregister(key: string, manager: T): void {
        if (this.activeManager === manager) {
            this.activeManager = undefined;
        }
        if (this.managers.get(key) === manager) {
            this.managers.delete(key);
        }
    }

    public getActive(): T | undefined {
        return this.activeManager;
    }

    public getByKey(key: string): T | undefined {
        return this.managers.get(key);
    }

    public resolveCommandTarget(fallbackKey?: string): T | undefined {
        if (this.activeManager !== undefined) {
            return this.activeManager;
        }
        if (fallbackKey !== undefined) {
            return this.managers.get(fallbackKey);
        }
        return undefined;
    }
}
