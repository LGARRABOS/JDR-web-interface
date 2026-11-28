import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Chargeur des modèles .glb de public/models (équipage, figurants, objets).
 *
 * - Les modèles sont compressés avec EXT_meshopt_compression (sans perte,
 *   environ 30 % plus légers) : le décodeur WebAssembly est branché ici.
 * - La politique de sécurité du site interdit fetch() sur les URL blob: :
 *   les textures intégrées au .glb passent par des <img> (autorisées).
 */
export function createGltfLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'jdr_textures_img' };
  });
  return loader;
}
