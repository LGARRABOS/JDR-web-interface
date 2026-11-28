import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/**
 * Identifiant de la version construite : APP_VERSION si fourni (déploiement),
 * sinon le commit git, sinon l'heure du build. Voir core/version/version.ts.
 */
function buildVersion(): string {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  try {
    return execSync('git rev-parse --short=12 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return String(Date.now());
  }
}

/** Écrit dist/version.json : la page le compare à la version qu'elle a chargée. */
function versionFile(version: string): Plugin {
  return {
    name: 'jdr-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ version }),
      });
    },
  };
}

/** Fichiers texte ou binaires non compressés, qui gagnent à l'être. */
const COMPRESSIBLE = /\.(js|css|html|json|svg|webmanifest|txt|glb)$/;

/**
 * Écrit à côté de chaque fichier compressible ses versions .br (brotli) et
 * .gz (gzip), au niveau maximal. Le serveur Go les envoie telles quelles
 * (server.go, precompressed) : plus petites que la compression à la volée et
 * sans calcul à chaque requête.
 */
function precompress(): Plugin {
  let outDir = 'dist';
  return {
    name: 'jdr-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const file = join(dir, name);
          if (statSync(file).isDirectory()) {
            walk(file);
            continue;
          }
          if (!COMPRESSIBLE.test(name)) continue;
          const raw = readFileSync(file);
          if (raw.length < 1024) continue;
          const br = brotliCompressSync(raw, {
            params: {
              // Niveau maximal sauf pour les gros modèles 3D (build trop lent).
              [zlib.BROTLI_PARAM_QUALITY]:
                raw.length > 1 << 20 ? 9 : zlib.BROTLI_MAX_QUALITY,
              [zlib.BROTLI_PARAM_SIZE_HINT]: raw.length,
            },
          });
          const gz = gzipSync(raw, { level: 9 });
          // Inutile de garder une version qui ne fait pas gagner 5 %.
          if (br.length < raw.length * 0.95) writeFileSync(`${file}.br`, br);
          if (gz.length < raw.length * 0.95) writeFileSync(`${file}.gz`, gz);
        }
      };
      walk(outDir);
    },
  };
}

export default defineConfig(({ command }) => {
  // En dev, pas de version : la vérification est désactivée.
  const version = command === 'build' ? buildVersion() : '';
  return {
    plugins: [react(), versionFile(version), precompress()],
    define: { __APP_VERSION__: JSON.stringify(version) },
    // Alias « @/ » = frontend/src (voir tsconfig.json, paths).
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      // three.js seul pèse ~720 ko (185 ko compressé), chargé à la demande.
      chunkSizeWarningLimit: 800,
      rollupOptions: {
        output: {
          // Bibliothèques dans des fichiers à part : leur nom ne change pas d'une
          // mise en ligne à l'autre, le navigateur les garde donc en cache et ne
          // retélécharge que le code du site. three.js reste chargé à la demande
          // (seules les vues 3D l'importent).
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/node_modules/three/')) return 'three';
            if (
              /\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run|axios)\//.test(
                id
              )
            )
              return 'vendor';
            return undefined;
          },
        },
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:4000',
          changeOrigin: true,
          ws: true,
        },
      },
    },
  };
});
