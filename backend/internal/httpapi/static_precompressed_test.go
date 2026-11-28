package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func writeStatic(t *testing.T, dir, name, content string) {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestStaticServesPrecompressedVariant(t *testing.T) {
	dir := t.TempDir()
	writeStatic(t, dir, "index.html", "<html></html>")
	writeStatic(t, dir, "assets/app.js", "console.log('brut')")
	writeStatic(t, dir, "assets/app.js.br", "BROTLI")
	writeStatic(t, dir, "assets/app.js.gz", "GZIP")
	writeStatic(t, dir, "models/a.glb", "modele")
	writeStatic(t, dir, "models/a.glb.gz", "modele-gz")
	h := spaFileServer(dir)

	get := func(p, accept string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, p, nil)
		if accept != "" {
			req.Header.Set("Accept-Encoding", accept)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		return rec
	}

	cases := []struct {
		path, accept, body, encoding, ctype string
	}{
		{"/assets/app.js", "gzip, deflate, br, zstd", "BROTLI", "br", "javascript"},
		{"/assets/app.js", "gzip", "GZIP", "gzip", "javascript"},
		{"/assets/app.js", "br;q=0, gzip", "GZIP", "gzip", "javascript"},
		{"/assets/app.js", "", "console.log('brut')", "", "javascript"},
		{"/models/a.glb", "br, gzip", "modele-gz", "gzip", "model/gltf-binary"},
	}
	for _, c := range cases {
		rec := get(c.path, c.accept)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s (%q) : code %d", c.path, c.accept, rec.Code)
		}
		if got := rec.Body.String(); got != c.body {
			t.Errorf("%s (%q) : corps %q, attendu %q", c.path, c.accept, got, c.body)
		}
		if got := rec.Header().Get("Content-Encoding"); got != c.encoding {
			t.Errorf("%s (%q) : Content-Encoding %q, attendu %q", c.path, c.accept, got, c.encoding)
		}
		if got := rec.Header().Get("Content-Type"); !strings.Contains(got, c.ctype) {
			t.Errorf("%s (%q) : Content-Type %q, attendu %q", c.path, c.accept, got, c.ctype)
		}
		if !strings.Contains(rec.Header().Get("Vary"), "Accept-Encoding") {
			t.Errorf("%s (%q) : Vary sans Accept-Encoding", c.path, c.accept)
		}
	}

	// Les en-têtes de cache sont conservés.
	if cc := get("/assets/app.js", "br").Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Errorf("assets : Cache-Control %q", cc)
	}
	// ETag propre à chaque encodage, et 304 si inchangé.
	gz := get("/models/a.glb", "gzip").Header().Get("ETag")
	raw := get("/models/a.glb", "").Header().Get("ETag")
	if gz == "" || raw == "" || gz == raw {
		t.Fatalf("ETag gzip %q, brut %q : attendus distincts", gz, raw)
	}
	req := httptest.NewRequest(http.MethodGet, "/models/a.glb", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	req.Header.Set("If-None-Match", gz)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Errorf("version gzip inchangée : code %d, attendu 304", rec.Code)
	}
}

// Derrière la compression à la volée, une version déjà compressée n'est pas
// compressée une seconde fois.
func TestPrecompressedNotCompressedTwice(t *testing.T) {
	dir := t.TempDir()
	writeStatic(t, dir, "index.html", "<html></html>")
	body := strings.Repeat("var a = 1;\n", 400)
	writeStatic(t, dir, "assets/app.js", body)
	writeStatic(t, dir, "assets/app.js.gz", "GZIP-DEJA-FAIT")
	h := compressExceptWS()(spaFileServer(dir))
	req := httptest.NewRequest(http.MethodGet, "/assets/app.js", nil)
	req.Header.Set("Accept-Encoding", "gzip")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Body.String() != "GZIP-DEJA-FAIT" || rec.Header().Get("Content-Encoding") != "gzip" {
		t.Fatalf("corps %q, Content-Encoding %q", rec.Body.String(), rec.Header().Get("Content-Encoding"))
	}
}

func TestAcceptsEncoding(t *testing.T) {
	for _, c := range []struct {
		header, enc string
		want        bool
	}{
		{"gzip, deflate, br", "br", true},
		{"gzip, deflate", "br", false},
		{"BR;q=0.5", "br", true},
		{"br;q=0", "br", false},
		{"br; q=0.0, gzip", "br", false},
		{"", "gzip", false},
	} {
		if got := acceptsEncoding(c.header, c.enc); got != c.want {
			t.Errorf("acceptsEncoding(%q, %q) = %v", c.header, c.enc, got)
		}
	}
}
