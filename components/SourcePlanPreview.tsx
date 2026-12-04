import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { C, FONT } from "./desktop/tokens";
import { mupdfController } from "../utils/mupdfController";
import { isPdfFile, planPageLabel } from "../lib/planPage";

/**
 * Detect-step drawing: the uploaded PDF rendered with MuPDF.
 * Symbol boxes are drawn in the overlay, in the same percent space as this canvas.
 */

export default function SourcePlanPreview({
  file,
  fileName,
  overlay,
  onPageChange,
  onSheetPointerDown,
  onSheetPointerMove,
  onSheetPointerUp,
}: {
  file: File | null;
  fileName?: string;
  overlay?: React.ReactNode;
  onPageChange?: (pageIndex: number, pageCount: number) => void;
  onSheetPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  if (!file) {
    return (
      <div
        style={{
          padding: 48,
          textAlign: "center",
          color: C.textMuted,
          fontStyle: "italic",
          fontSize: 13,
        }}
      >
        Upload a floor plan to preview the source drawing here.
      </div>
    );
  }

  if (!isPdfFile(file)) {
  return (
    <ImagePreview
      file={file}
      fileName={fileName}
      overlay={overlay}
      onSheetPointerDown={onSheetPointerDown}
      onSheetPointerMove={onSheetPointerMove}
      onSheetPointerUp={onSheetPointerUp}
    />
  );
}

  return (
    <MuPdfPreview
      file={file}
      fileName={fileName}
      overlay={overlay}
      onPageChange={onPageChange}
      onSheetPointerDown={onSheetPointerDown}
      onSheetPointerMove={onSheetPointerMove}
      onSheetPointerUp={onSheetPointerUp}
    />
  );
}

function Sheet({
  children,
  overlay,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: {
  children: React.ReactNode;
  overlay?: React.ReactNode;
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      className="es-plan-sheet"
      style={{ position: "relative" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {children}
      {overlay}
    </div>
  );
}

function ImagePreview({
  file,
  fileName,
  overlay,
  onSheetPointerDown,
  onSheetPointerMove,
  onSheetPointerUp,
}: {
  file: File;
  fileName?: string;
  overlay?: React.ReactNode;
  onSheetPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (!url) return null;
  return (
    <div>
      <Sheet
        overlay={overlay}
        onPointerDown={onSheetPointerDown}
        onPointerMove={onSheetPointerMove}
        onPointerUp={onSheetPointerUp}
      >
        <img
          src={url}
          alt={fileName ?? file.name}
          style={{ width: "100%", display: "block" }}
        />
      </Sheet>
      <Footer label={planPageLabel(fileName ?? file.name, 0, 1)} />
    </div>
  );
}

function MuPdfPreview({
  file,
  fileName,
  overlay,
  onPageChange,
  onSheetPointerDown,
  onSheetPointerMove,
  onSheetPointerUp,
}: {
  file: File;
  fileName?: string;
  overlay?: React.ReactNode;
  onPageChange?: (pageIndex: number, pageCount: number) => void;
  onSheetPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onSheetPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPageIndex(0);
    (async () => {
      try {
        const buf = await file.arrayBuffer();
        const count = await mupdfController.loadDocument(new Uint8Array(buf));
        if (cancelled) return;
        setPageCount(count);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not render PDF with MuPDF.");
        setEmbedUrl(URL.createObjectURL(file));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    return () => {
      if (embedUrl) URL.revokeObjectURL(embedUrl);
    };
  }, [embedUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || pageCount <= 0 || error) return;
    let cancelled = false;
    mupdfController
      .renderPageToCanvas(pageIndex, canvas, 1.5)
      .catch(e => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Render failed.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [file, pageIndex, pageCount, error]);

  useEffect(() => {
    if (pageCount > 0) onPageChange?.(pageIndex, pageCount);
  }, [pageIndex, pageCount, onPageChange]);

  const label = planPageLabel(fileName ?? file.name, pageIndex, pageCount || 1);

  if (error && embedUrl) {
    return (
      <div>
        <embed
          src={embedUrl}
          type="application/pdf"
          title={fileName ?? file.name}
          style={{ width: "100%", height: 520, border: "none", display: "block" }}
        />
        <Footer label={`${label} · browser viewer (MuPDF unavailable)`} />
      </div>
    );
  }

  return (
    <div>
      <Sheet
        overlay={overlay}
        onPointerDown={onSheetPointerDown}
        onPointerMove={onSheetPointerMove}
        onPointerUp={onSheetPointerUp}
      >
        <canvas
          ref={canvasRef}
          style={{ display: "block", width: "100%", height: "auto", background: "#fff" }}
        />
      </Sheet>
      <div
        style={{
          padding: "8px 14px",
          fontSize: 11,
          color: C.textSubtle,
          fontFamily: FONT.heading,
          borderTop: `1px solid ${C.border}`,
          backgroundColor: C.bg,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <span>{label}</span>
        {pageCount > 1 && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              className="es-link"
              disabled={pageIndex <= 0}
              onClick={() => setPageIndex(i => Math.max(0, i - 1))}
              style={{ display: "inline-flex", minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pageIndex <= 0 ? 0.4 : 1 }}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              className="es-link"
              disabled={pageIndex >= pageCount - 1}
              onClick={() => setPageIndex(i => Math.min(pageCount - 1, i + 1))}
              style={{ display: "inline-flex", minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center", opacity: pageIndex >= pageCount - 1 ? 0.4 : 1 }}
            >
              <ChevronRight size={14} />
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function Footer({ label }: { label: string }) {
  return (
    <div
      style={{
        padding: "8px 14px",
        fontSize: 11,
        color: C.textSubtle,
        fontFamily: FONT.heading,
        borderTop: `1px solid ${C.border}`,
        backgroundColor: C.bg,
      }}
    >
      {label}
    </div>
  );
}
