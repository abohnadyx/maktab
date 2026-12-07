#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Maktab backend: owns the library folder.
//!   ~/.local/share/app.maktab.reader/library.json   – list of books
//!   ~/.local/share/app.maktab.reader/books/<id>.pdf – a private copy of each imported PDF
//! Pages are rendered natively by MuPDF (`mutool`), which stays fast even on old hardware.

use serde::{Deserialize, Serialize};
use std::ffi::OsStr;
use std::fs;
use std::io::ErrorKind;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{ipc::Response, AppHandle, Manager};

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Book {
    id: String,
    title: String,
    added_at: u64,
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not find the data folder: {e}"))?;
    fs::create_dir_all(dir.join("books")).map_err(|e| format!("Could not create the library folder: {e}"))?;
    Ok(dir)
}

fn book_path(dir: &Path, id: &str) -> PathBuf {
    dir.join("books").join(format!("{id}.pdf"))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric())
}

fn load_library(dir: &Path) -> Result<Vec<Book>, String> {
    match fs::read_to_string(dir.join("library.json")) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("The library file is damaged: {e}")),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("Could not read the library: {e}")),
    }
}

fn save_library(dir: &Path, books: &[Book]) -> Result<(), String> {
    let text = serde_json::to_string_pretty(books).map_err(|e| e.to_string())?;
    // Write to a temp file first so a crash never leaves a half-written library.
    let tmp = dir.join("library.json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Could not save the library: {e}"))?;
    fs::rename(&tmp, dir.join("library.json")).map_err(|e| format!("Could not save the library: {e}"))
}

#[tauri::command]
async fn list_books(app: AppHandle) -> Result<Vec<Book>, String> {
    let mut books = load_library(&data_dir(&app)?)?;
    books.sort_by(|a, b| b.added_at.cmp(&a.added_at));
    Ok(books)
}

#[tauri::command]
async fn import_book(app: AppHandle, path: String) -> Result<Book, String> {
    let src = PathBuf::from(&path);
    let bytes = fs::read(&src).map_err(|e| format!("Could not read the file: {e}"))?;
    let head = &bytes[..bytes.len().min(1024)];
    if !head.windows(5).any(|w| w == b"%PDF-") {
        return Err("This file isn't a PDF.".into());
    }

    let dir = data_dir(&app)?;
    let mut books = load_library(&dir)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?;
    let id = format!("{:x}", now.as_nanos());
    let title = src
        .file_stem()
        .map(|s| s.to_string_lossy().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Untitled".into());

    fs::write(book_path(&dir, &id), &bytes).map_err(|e| format!("Could not copy the book into the library: {e}"))?;
    let book = Book { id, title, added_at: now.as_millis() as u64 };
    books.push(book.clone());
    save_library(&dir, &books)?;
    Ok(book)
}

/// Runs `mutool` and turns its failures into readable messages.
fn mutool<I, S>(args: I) -> Result<Vec<u8>, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    let out = Command::new("mutool").args(args).output().map_err(|e| match e.kind() {
        ErrorKind::NotFound => "MuPDF is not installed. Install it with: sudo pacman -S mupdf-tools".to_string(),
        _ => format!("Could not run MuPDF: {e}"),
    })?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        if err.to_lowercase().contains("password") {
            return Err("This PDF is password-protected. Maktab can't open protected files yet.".into());
        }
        let detail = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("unknown error").trim();
        return Err(format!("This PDF could not be read ({detail})."));
    }
    Ok(out.stdout)
}

fn existing_book(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Invalid book id.".into());
    }
    let path = book_path(&data_dir(app)?, id);
    if !path.exists() {
        return Err("The book file is missing from the library folder. Remove it and import it again.".into());
    }
    Ok(path)
}

#[tauri::command]
async fn page_count(app: AppHandle, id: String) -> Result<u32, String> {
    let pdf = existing_book(&app, &id)?;
    // The trailing "1" limits mutool's resource listing to page 1, so this is fast for big books.
    let out = mutool([OsStr::new("info"), pdf.as_os_str(), OsStr::new("1")])?;
    String::from_utf8_lossy(&out)
        .lines()
        .find_map(|l| l.trim().strip_prefix("Pages:").and_then(|n| n.trim().parse::<u32>().ok()))
        .filter(|n| *n > 0)
        .ok_or_else(|| "Could not find any pages in this PDF.".into())
}

static RENDER_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Renders one page (1-based) to PNG at the given pixel width.
#[tauri::command]
async fn render_page(app: AppHandle, id: String, page: u32, width: u32) -> Result<Response, String> {
    let pdf = existing_book(&app, &id)?;
    let width = width.clamp(100, 6000).to_string();
    let page = page.max(1).to_string();
    let n = RENDER_COUNTER.fetch_add(1, Ordering::Relaxed);
    let png = std::env::temp_dir().join(format!("maktab-{}-{n}.png", std::process::id()));

    let result = mutool([
        OsStr::new("draw"), OsStr::new("-q"), OsStr::new("-F"), OsStr::new("png"),
        OsStr::new("-w"), OsStr::new(&width), OsStr::new("-o"), png.as_os_str(),
        pdf.as_os_str(), OsStr::new(&page),
    ])
    .and_then(|_| fs::read(&png).map_err(|e| format!("Could not read the rendered page: {e}")));
    let _ = fs::remove_file(&png);
    Ok(Response::new(result?))
}

#[tauri::command]
async fn remove_book(app: AppHandle, id: String) -> Result<(), String> {
    if !valid_id(&id) {
        return Err("Invalid book id.".into());
    }
    let dir = data_dir(&app)?;
    let mut books = load_library(&dir)?;
    books.retain(|b| b.id != id);
    save_library(&dir, &books)?;
    match fs::remove_file(book_path(&dir, &id)) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(format!("Could not delete the book file: {e}")),
        _ => Ok(()),
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![list_books, import_book, remove_book, page_count, render_page])
        .run(tauri::generate_context!())
        .expect("error while running Maktab");
}
