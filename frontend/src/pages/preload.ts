// Chargement anticipé des pages lourdes (fichiers JS séparés, cf. App.tsx).
// Le navigateur ne télécharge chaque module qu'une fois : appeler ces
// fonctions en avance rend l'ouverture de la page quasi immédiate ensuite.

export const loadTabletopPage = () => import('@/pages/TabletopPage');

export const loadArpenteurView = () =>
  import('@/adventures/arpenteur/ui/ArpenteurView');

/** Lance `load` quand le navigateur n'a plus rien à faire (sans bloquer l'écran). */
export function preloadWhenIdle(load: () => Promise<unknown>): () => void {
  const run = () => {
    load().catch(() => {
      // échec réseau : la page sera chargée normalement à l'ouverture
    });
  };
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 4000 });
    return () => window.cancelIdleCallback(id);
  }
  const t = window.setTimeout(run, 1500);
  return () => window.clearTimeout(t);
}

/** Lance `load` tout de suite, en ignorant une éventuelle erreur réseau. */
export function preloadNow(load: () => Promise<unknown>): void {
  load().catch(() => {});
}
