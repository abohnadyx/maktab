import { useEffect, useRef, useState } from "react";
import { type Book, describeError, pageCount, renderPage } from "./api";
import { BackIcon, MinusIcon, NextIcon, PlusIcon, PrevIcon } from "./icons";

const MAX_PAGE_WIDTH = 920; // page width at 100% zoom, keeps lines comfortable on wide screens
const STAGE_PADDING = 48;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const CACHE_SIZE = 8; // rendered pages kept in memory

const pageKey = (id: string) => `maktab:page:${id}`;

function savedPage(id: string) {
  const n = Number(localStorage.getItem(pageKey(id)));
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export default function Reader({ book, onClose }: { book: Book; onClose: () => void }) {
  const [numPages, setNumPages] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(() => savedPage(book.id));
  const [pageInput, setPageInput] = useState("");
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [image, setImage] = useState<{ src: string; cssWidth: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const cache = useRef(new Map<string, string>()); // "page:width" -> image URL, oldest first
  const latestRequest = useRef(0);

  // 1. Ask the backend how many pages the book has.
  useEffect(() => {
    let cancelled = false;
    pageCount(book.id)
      .then((n) => {
        if (cancelled) return;
        setPage((p) => Math.min(Math.max(p, 1), n));
        setNumPages(n);
      })
      .catch((e) => { if (!cancelled) setError(describeError(e)); });
    return () => { cancelled = true; };
  }, [book.id]);

  // Free rendered pages when the reader closes.
  useEffect(() => () => {
    for (const url of cache.current.values()) URL.revokeObjectURL(url);
    cache.current.clear();
  }, []);

  // 2. Track the available width (debounced, so resizing doesn't trigger a render per pixel).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let timer = 0;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => setWidth(el.clientWidth), 150);
    });
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, []);

  const cssWidth = Math.round(Math.max(Math.min(width - STAGE_PADDING, MAX_PAGE_WIDTH), 100) * zoom);
  const pixelWidth = Math.round(cssWidth * (window.devicePixelRatio || 1));

  async function fetchPage(n: number, px: number) {
    const key = `${n}:${px}`;
    const hit = cache.current.get(key);
    if (hit) {
      cache.current.delete(key); // mark as most recently used
      cache.current.set(key, hit);
      return hit;
    }
    const bytes = await renderPage(book.id, n, px);
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    cache.current.set(key, url);
    while (cache.current.size > CACHE_SIZE) {
      const [oldKey, oldUrl] = cache.current.entries().next().value!;
      cache.current.delete(oldKey);
      URL.revokeObjectURL(oldUrl);
    }
    return url;
  }

  // 3. Show the current page, then quietly prepare the next one.
  useEffect(() => {
    if (!numPages || width === 0) return;
    const request = ++latestRequest.current;
    setBusy(true);
    fetchPage(page, pixelWidth)
      .then((src) => {
        if (request !== latestRequest.current) return;
        setImage({ src, cssWidth });
        setBusy(false);
        if (page < numPages) fetchPage(page + 1, pixelWidth).catch(() => {});
      })
      .catch((e) => {
        if (request === latestRequest.current) setError(`Page ${page} could not be displayed. ${describeError(e)}`);
      });
  }, [numPages, page, pixelWidth]);

  // Remember the page, keep the input in sync, start each page at the top.
  useEffect(() => {
    setPageInput(String(page));
    if (numPages) localStorage.setItem(pageKey(book.id), String(page));
    stageRef.current?.scrollTo({ top: 0 });
  }, [page, numPages, book.id]);

  const goTo = (n: number) => {
    if (numPages) setPage(Math.min(Math.max(1, Math.round(n)), numPages));
  };
  const changeZoom = (delta: number) =>
    setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((z + delta) * 10) / 10)));

  // Keyboard: ←/→ and PageUp/PageDown turn pages, Home/End jump, Ctrl +/−/0 zoom, Esc returns to library.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement) return;
      if (e.ctrlKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); changeZoom(0.1); return; }
      if (e.ctrlKey && e.key === "-") { e.preventDefault(); changeZoom(-0.1); return; }
      if (e.ctrlKey && e.key === "0") { e.preventDefault(); setZoom(1); return; }
      if (!numPages) { if (e.key === "Escape") onClose(); return; }
      switch (e.key) {
        case "ArrowRight": case "PageDown": e.preventDefault(); setPage((p) => Math.min(p + 1, numPages)); break;
        case "ArrowLeft": case "PageUp": e.preventDefault(); setPage((p) => Math.max(p - 1, 1)); break;
        case "Home": e.preventDefault(); setPage(1); break;
        case "End": e.preventDefault(); setPage(numPages); break;
        case "Escape": onClose(); break;
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [numPages, onClose]);

  function commitPageInput() {
    const n = Number(pageInput);
    if (Number.isFinite(n) && n >= 1) goTo(n);
    else setPageInput(String(page));
  }

  return (
    <div className="reader">
      <header className="toolbar">
        <button className="icon-btn" onClick={onClose} title="Back to library (Esc)"><BackIcon /></button>
        <div className="toolbar-title" dir="auto">{book.title}</div>

        {numPages > 0 && !error && (
          <>
            <div className="group">
              <button className="icon-btn" onClick={() => goTo(page - 1)} disabled={page <= 1} title="Previous page (←)"><PrevIcon /></button>
              <input
                className="page-input"
                value={pageInput}
                inputMode="numeric"
                aria-label="Page number"
                onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                onBlur={commitPageInput}
              />
              <span className="page-total">/ {numPages}</span>
              <button className="icon-btn" onClick={() => goTo(page + 1)} disabled={page >= numPages} title="Next page (→)"><NextIcon /></button>
            </div>
            <div className="divider" />
            <div className="group">
              <button className="icon-btn" onClick={() => changeZoom(-0.1)} disabled={zoom <= ZOOM_MIN} title="Zoom out (Ctrl −)"><MinusIcon /></button>
              <button className="zoom-label" onClick={() => setZoom(1)} title="Fit to width (Ctrl 0)">{Math.round(zoom * 100)}%</button>
              <button className="icon-btn" onClick={() => changeZoom(0.1)} disabled={zoom >= ZOOM_MAX} title="Zoom in (Ctrl +)"><PlusIcon /></button>
            </div>
          </>
        )}
      </header>

      <div className="stage" ref={stageRef}>
        {error ? (
          <div className="status">
            <p className="err">{error}</p>
            <button className="btn" onClick={onClose}>Back to library</button>
          </div>
        ) : image ? (
          <div className="page-host">
            <img src={image.src} alt={`Page ${page}`} style={{ width: image.cssWidth }} className={busy ? "loading" : undefined} />
          </div>
        ) : (
          <div className="status">Opening…</div>
        )}
      </div>
    </div>
  );
}
