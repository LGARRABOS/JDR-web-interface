import { LOADED_VERSION } from '@/core/version/version';

/**
 * Service worker (frontend/sw.js) : garde sur l'ordinateur le code, les
 * modèles 3D et les textures, servis ensuite sans repasser par le réseau.
 * Seulement sur le site construit (pas en développement, où les fichiers
 * changent sans cesse).
 */
export function registerServiceWorker() {
  // LOADED_VERSION est vide en développement et dans les tests.
  if (!LOADED_VERSION || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // navigation privée, HTTP non sécurisé… : le site marche sans
    });
  });
}
