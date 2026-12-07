import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import { type Book, describeError, importBook, listBooks, removeBook } from "./api";
import { BookIcon, CloseIcon, PlusIcon, TrashIcon } from "./icons";

const SPINES = ["#d79921", "#458588", "#689d6a", "#b16286", "#cc241d", "#98971a", "#d65d0e"];

function spineColor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return SPINES[h % SPINES.length];
}

export default function Library({ onOpen }: { onOpen: (book: Book) => void }) {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setBooks(await listBooks());
    } catch (e) {
      setBooks([]);
      setError(describeError(e));
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function handleImport() {
    setError(null);
    let picked: string | string[] | null;
    try {
      picked = await open({ multiple: true, directory: false, filters: [{ name: "PDF documents", extensions: ["pdf", "PDF"] }] });
    } catch (e) {
      setError(describeError(e));
      return;
    }
    if (!picked) return;

    setImporting(true);
    const failures: string[] = [];
    for (const path of Array.isArray(picked) ? picked : [picked]) {
      try {
        await importBook(path);
      } catch (e) {
        failures.push(`${path.split("/").pop()}: ${describeError(e)}`);
      }
    }
    setImporting(false);
    if (failures.length) setError(failures.join("\n"));
    await refresh();
  }

  async function handleRemove(book: Book) {
    const confirmed = await ask(`Remove "${book.title}" from your library?`, {
      title: "Remove book", kind: "warning", okLabel: "Remove", cancelLabel: "Keep",
    });
    if (!confirmed) return;
    try {
      await removeBook(book.id);
      localStorage.removeItem(`maktab:page:${book.id}`);
      await refresh();
    } catch (e) {
      setError(describeError(e));
    }
  }

  const importButton = (
    <button className="btn primary" onClick={handleImport} disabled={importing}>
      <PlusIcon /> {importing ? "Importing…" : "Import PDF"}
    </button>
  );

  return (
    <div className="library">
      <header className="library-header">
        <div className="brand">
          <h1>Maktab</h1>
          {books && books.length > 0 && <span>{books.length} {books.length === 1 ? "book" : "books"}</span>}
        </div>
        {importButton}
      </header>

      {error && (
        <div className="notice" role="alert">
          <span>{error}</span>
          <button className="icon-btn" onClick={() => setError(null)} title="Dismiss"><CloseIcon /></button>
        </div>
      )}

      {books && books.length === 0 && (
        <div className="empty">
          <BookIcon size={40} />
          <h2>Your shelf is empty</h2>
          <p>Import a PDF to start reading.</p>
          {importButton}
        </div>
      )}

      {books && books.length > 0 && (
        <div className="shelf">
          {books.map((book) => (
            <div className="card" key={book.id} style={{ "--spine": spineColor(book.id) } as CSSProperties}>
              <button className="cover" onClick={() => onOpen(book)} title={`Open ${book.title}`}>
                <span className="cover-title" dir="auto">{book.title}</span>
                <span className="cover-mark"><BookIcon /></span>
              </button>
              <button className="icon-btn remove" onClick={() => handleRemove(book)} title="Remove from library">
                <TrashIcon />
              </button>
              <div className="card-meta">Added {new Date(book.addedAt).toLocaleDateString()}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
