// Imported before mupdf so the wasm file is found inside the worker.
// The plan preview loads the same file from /mupdf-wasm.wasm.

const scope = self as unknown as { $libmupdf_wasm_Module?: { locateFile: (path: string) => string } };
scope.$libmupdf_wasm_Module = {
  locateFile: (path: string) => (path.endsWith(".wasm") ? "/mupdf-wasm.wasm" : path),
};

export {};
