package httpapi

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Versions pré-compressées des fichiers statiques.
//
// Le build du frontend (vite.config.ts, precompress) écrit à côté des
// fichiers JS, CSS, modèles 3D… leurs versions .br (brotli) et .gz (gzip).
// Quand le navigateur les accepte, on envoie directement la plus petite :
// brotli gagne encore 15 à 20 % sur gzip, et le serveur ne compresse plus
// rien à la volée.

func init() {
	// Absent de la table de Go : sans type, le navigateur reçoit du binaire brut.
	_ = mime.AddExtensionType(".glb", "model/gltf-binary")
}

// precompressedVariants : extension du fichier et valeur de Content-Encoding,
// par ordre de préférence.
var precompressedVariants = []struct{ ext, encoding string }{
	{".br", "br"},
	{".gz", "gzip"},
}

// acceptsEncoding indique si l'en-tête Accept-Encoding autorise `enc`
// (en ignorant les poids, sauf un refus explicite « q=0 »).
func acceptsEncoding(header, enc string) bool {
	for _, part := range strings.Split(header, ",") {
		name, params, _ := strings.Cut(strings.TrimSpace(part), ";")
		if !strings.EqualFold(strings.TrimSpace(name), enc) {
			continue
		}
		q := strings.ReplaceAll(strings.TrimSpace(params), " ", "")
		return q != "q=0" && q != "q=0.0" && q != "q=0.00" && q != "q=0.000"
	}
	return false
}

// precompressed cherche la meilleure version compressée de fullPath acceptée
// par la requête. Renvoie son chemin, ses infos et l'encodage, ou "" si aucune.
func precompressed(r *http.Request, fullPath string) (string, os.FileInfo, string) {
	accept := r.Header.Get("Accept-Encoding")
	if accept == "" {
		return "", nil, ""
	}
	for _, v := range precompressedVariants {
		if !acceptsEncoding(accept, v.encoding) {
			continue
		}
		p := fullPath + v.ext
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return p, info, v.encoding
		}
	}
	return "", nil, ""
}

// hasPrecompressed indique si fullPath a au moins une version compressée
// (la réponse dépend alors de Accept-Encoding).
func hasPrecompressed(fullPath string) bool {
	for _, v := range precompressedVariants {
		if _, err := os.Stat(fullPath + v.ext); err == nil {
			return true
		}
	}
	return false
}

// servePrecompressed envoie la version compressée encPath du fichier fullPath,
// avec le type du fichier d'origine. Gère If-None-Match / Range comme le
// serveur de fichiers standard.
func servePrecompressed(w http.ResponseWriter, r *http.Request, fullPath, encPath string, info os.FileInfo, encoding string) bool {
	f, err := os.Open(encPath)
	if err != nil {
		return false
	}
	defer f.Close()
	h := w.Header()
	ctype := mime.TypeByExtension(filepath.Ext(fullPath))
	if ctype == "" {
		ctype = "application/octet-stream"
	}
	h.Set("Content-Type", ctype)
	// Posé avant d'écrire : la compression à la volée (chi) laisse alors passer.
	h.Set("Content-Encoding", encoding)
	h.Add("Vary", "Accept-Encoding")
	http.ServeContent(w, r, filepath.Base(fullPath), info.ModTime(), f)
	return true
}
