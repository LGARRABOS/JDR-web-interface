import type * as THREE from 'three';

// Diagnostic : temps de compilation de chaque shader.
//
// Le navigateur compile un shader au premier dessin qui l'utilise ; sous
// Windows (Chrome, Edge, Firefox passent par ANGLE et Direct3D), un shader
// trop complexe peut figer la page plusieurs secondes. On chronomètre de
// l'envoi (linkProgram) à la première lecture de son état, qui attend la fin
// de la compilation, pour nommer les plus lents dans la console.

interface Timing {
  start: number;
  ms: number;
}

export interface ShaderTimer {
  /** Les `n` shaders les plus lents, du plus lent au plus rapide. */
  slowest(n: number): { label: string; ms: number }[];
}

/** Nom lisible d'un programme : matériau, puis uniformes propres au shader. */
function label(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  info: { type?: string; name?: string } | undefined
): string {
  const base = [info?.type, info?.name].filter(Boolean).join(' ') || 'shader';
  let frag = '';
  try {
    for (const sh of gl.getAttachedShaders(program) ?? [])
      if (gl.getShaderParameter(sh, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER)
        frag = gl.getShaderSource(sh) ?? '';
  } catch {
    // contexte perdu : on garde le nom du matériau
  }
  // Uniformes déclarés après le préambule de Three : ceux du code du jeu.
  const own = [...frag.matchAll(/uniform\s+\w+\s+(u[A-Z]\w*)/g)]
    .map((m) => m[1])
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 3);
  const size = `${Math.round(frag.length / 1000)} ko`;
  return own.length
    ? `${base} (${own.join(', ')} ; ${size})`
    : `${base} (${size})`;
}

export function timeShaders(renderer: THREE.WebGLRenderer): ShaderTimer {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const times = new Map<WebGLProgram, Timing>();
  const link = gl.linkProgram.bind(gl);
  const param = gl.getProgramParameter.bind(gl);
  const log = gl.getProgramInfoLog.bind(gl);
  const done = (p: WebGLProgram) => {
    const t = times.get(p);
    if (t && t.ms < 0) t.ms = performance.now() - t.start;
  };
  gl.linkProgram = (p: WebGLProgram) => {
    times.set(p, { start: performance.now(), ms: -1 });
    link(p);
  };
  gl.getProgramParameter = (p: WebGLProgram, pname: GLenum) => {
    const v = param(p, pname);
    done(p);
    return v;
  };
  gl.getProgramInfoLog = (p: WebGLProgram) => {
    const v = log(p);
    done(p);
    return v;
  };
  return {
    slowest(n) {
      const infos = new Map<WebGLProgram, { type?: string; name?: string }>();
      for (const p of renderer.info.programs ?? []) {
        const wp = p as unknown as {
          program: WebGLProgram;
          type?: string;
          name?: string;
        };
        infos.set(wp.program, wp);
      }
      return [...times.entries()]
        .filter(([, t]) => t.ms >= 0)
        .sort((a, b) => b[1].ms - a[1].ms)
        .slice(0, n)
        .map(([p, t]) => ({ label: label(gl, p, infos.get(p)), ms: t.ms }));
    },
  };
}
