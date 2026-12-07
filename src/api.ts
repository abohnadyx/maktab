import { invoke } from "@tauri-apps/api/core";

export interface Book {
  id: string;
  title: string;
  addedAt: number;
}

export const listBooks = () => invoke<Book[]>("list_books");
export const importBook = (path: string) => invoke<Book>("import_book", { path });
export const removeBook = (id: string) => invoke<void>("remove_book", { id });
export const pageCount = (id: string) => invoke<number>("page_count", { id });

/** Renders one page (1-based) to a PNG of the given pixel width. */
export async function renderPage(id: string, page: number, width: number): Promise<ArrayBuffer> {
  const data = await invoke<ArrayBuffer | number[]>("render_page", { id, page, width });
  // Normally an ArrayBuffer; some WebKitGTK setups deliver a plain number array instead.
  return data instanceof ArrayBuffer ? data : new Uint8Array(data).buffer;
}

/** Turns anything thrown (Rust error strings, JS errors) into readable text. */
export function describeError(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong.";
}
