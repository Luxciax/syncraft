import type { AppModule, AppRoute, NavigationItem } from "./types";

export class ModuleRegistry {
  readonly #modules = new Map<string, AppModule>();

  register(module: AppModule): void {
    if (this.#modules.has(module.id)) {
      throw new Error(`Module already registered: ${module.id}`);
    }
    this.#modules.set(module.id, module);
  }

  getNavigation(): NavigationItem[] {
    return [...this.#modules.values()]
      .filter((module) => module.enabled)
      .flatMap((module) => module.navigation ?? [])
      .sort((left, right) => left.order - right.order);
  }

  findRoute(path: string): AppRoute | undefined {
    return [...this.#modules.values()]
      .filter((module) => module.enabled)
      .flatMap((module) => module.routes)
      .find((route) => route.path === path);
  }
}
