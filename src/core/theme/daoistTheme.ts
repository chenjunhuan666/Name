export type DaoistTheme = 'yin' | 'yang';

const THEME_STORAGE_KEY = 'daoist-theme-mode:v1';

class DaoistThemeStore {
  private theme: DaoistTheme;
  private listeners = new Set<() => void>();

  constructor() {
    this.theme = this.readSavedTheme();
  }

  private readSavedTheme(): DaoistTheme {
    if (typeof window === 'undefined') return 'yin';
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'yang' || saved === 'yin') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'yin';
  }

  public init(): void {
    this.applyToDom(this.theme);
  }

  public getTheme(): DaoistTheme {
    return this.theme;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public toggle(): DaoistTheme {
    const next: DaoistTheme = this.theme === 'yin' ? 'yang' : 'yin';
    this.setTheme(next);
    return next;
  }

  public setTheme(theme: DaoistTheme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.applyToDom(theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  private applyToDom(theme: DaoistTheme): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'yang' ? '#f4ecda' : '#0a0e10');
    }
  }
}

export const daoistTheme = new DaoistThemeStore();
