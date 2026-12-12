//! Saving the files the app makes (reports, worksheets, templates) into one folder on the person's Desktop, `Coop_System`, made when first needed,
//! sorted into a folder per kind of file (PDF, Excel, CSV, Text, Images, Data, Zip, Other; CIC files in CIC),
//! and opening a saved file or showing it in Explorer. Only the folder's own files can be opened from the app, so a page cannot open anything else.

use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;

/// The folder on the Desktop where every file the app saves goes.
pub const FOLDER: &str = "Coop_System";

fn coop_folder(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  let desktop = app.path().desktop_dir().map_err(|e| format!("The Desktop folder could not be found ({e})."))?;
  Ok(desktop.join(FOLDER))
}

/// The name decoded from the request header (sent URI-encoded so any language's letters arrive whole).
fn percent_decode(s: &str) -> String {
  let b = s.as_bytes();
  let mut out = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    if b[i] == b'%' && i + 2 < b.len() {
      let hex = |c: u8| (c as char).to_digit(16);
      if let (Some(h), Some(l)) = (hex(b[i + 1]), hex(b[i + 2])) {
        out.push((h * 16 + l) as u8);
        i += 3;
        continue;
      }
    }
    out.push(b[i]);
    i += 1;
  }
  String::from_utf8_lossy(&out).into_owned()
}

/// A file name Windows accepts: no folder parts, no reserved characters or names, not ending in a dot or space, not too long.
pub fn safe_name(raw: &str) -> String {
  let base = raw.rsplit(['/', '\\']).next().unwrap_or("");
  let mut s: String = base.chars().map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c }).collect();
  s = s.trim().trim_end_matches(['.', ' ']).to_string();
  if s.is_empty() {
    s = "file".to_string();
  }
  let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
  const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7",
    "LPT8", "LPT9",
  ];
  if RESERVED.contains(&stem.as_str()) {
    s.insert(0, '_');
  }
  if s.chars().count() > 150 {
    let ext = Path::new(&s).extension().map(|e| e.to_string_lossy().into_owned());
    let mut cut: String = s.chars().take(140).collect();
    if let Some(e) = ext {
      cut.push('.');
      cut.push_str(&e);
    }
    s = cut;
  }
  s
}

/// The folder inside Coop_System a file goes to, by its kind: PDF, Excel, CSV, Text, Images, Data, Zip, or Other; the CIC submission files (named _CSDF_) go to CIC.
pub fn kind_folder(name: &str) -> &'static str {
  // the CIC submission files ({provider}_CSDF_{time}.zip, .zip.gpg, PREVIEW_ ones) keep together, whatever their kind
  if name.to_ascii_uppercase().contains("_CSDF_") {
    return "CIC";
  }
  let ext = Path::new(name).extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
  match ext.as_str() {
    "pdf" => "PDF",
    "xlsx" | "xls" | "xlsm" => "Excel",
    "csv" => "CSV",
    "txt" | "dat" => "Text",
    "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" => "Images",
    "json" | "xml" => "Data",
    "zip" => "Zip",
    _ => "Other",
  }
}

/// The path to write to: the name itself, or "name (2).ext", "name (3).ext"... so an earlier file is never overwritten.
fn unique(dir: &Path, name: &str) -> PathBuf {
  let first = dir.join(name);
  if !first.exists() {
    return first;
  }
  let p = Path::new(name);
  let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string());
  let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
  (2..10_000).map(|i| dir.join(format!("{stem} ({i}){ext}"))).find(|c| !c.exists()).unwrap_or(first)
}

/// Writes the request's bytes to Desktop\Coop_System under the name in its `x-file-name` header; returns the full path written.
#[tauri::command]
pub fn save_to_coop_folder(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
  let InvokeBody::Raw(data) = request.body() else {
    return Err("The file reached the app without its contents, so nothing was saved.".into());
  };
  let name = request
    .headers()
    .get("x-file-name")
    .and_then(|v| v.to_str().ok())
    .map(percent_decode)
    .ok_or("The file reached the app without a name, so nothing was saved.")?;
  let name = safe_name(&name);
  let dir = coop_folder(&app)?.join(kind_folder(&name));
  std::fs::create_dir_all(&dir).map_err(|e| format!("The folder {} could not be made ({e}), so nothing was saved.", dir.display()))?;
  let path = unique(&dir, &name);
  std::fs::write(&path, data).map_err(|e| format!("{} could not be written ({e}). Close it if it is open in another program and try again.", path.display()))?;
  Ok(path.to_string_lossy().into_owned())
}

/// Opens a file saved in Desktop\Coop_System with its usual program, or (`reveal`) shows it selected in Explorer.
#[tauri::command]
pub fn open_saved_file(app: tauri::AppHandle, path: String, reveal: bool) -> Result<(), String> {
  let dir = coop_folder(&app)?;
  let file = PathBuf::from(&path);
  let inside = match (file.canonicalize(), dir.canonicalize()) {
    (Ok(f), Ok(d)) => f.starts_with(&d),
    _ => false,
  };
  if !inside {
    return Err(format!("Only files in the {FOLDER} folder on the Desktop can be opened from here. It may have been moved or deleted."));
  }
  open(&file, reveal).map_err(|e| format!("The file could not be opened ({e})."))
}

#[cfg(windows)]
fn open(file: &Path, reveal: bool) -> std::io::Result<()> {
  use std::os::windows::process::CommandExt;
  let mut c = std::process::Command::new("explorer.exe");
  // Explorer reads its own command line: the path in quotes right after /select, (Rust's own quoting would put the quotes around the whole argument)
  if reveal {
    c.raw_arg(format!("/select,\"{}\"", file.display()));
  } else {
    c.raw_arg(format!("\"{}\"", file.display()));
  }
  c.spawn().map(|_| ())
}

#[cfg(not(windows))]
fn open(file: &Path, reveal: bool) -> std::io::Result<()> {
  let target = if reveal { file.parent().unwrap_or(file) } else { file };
  let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
  std::process::Command::new(opener).arg(target).spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn names_windows_accepts() {
    assert_eq!(safe_name("aging-of-receivables-2026-12-10.xlsx"), "aging-of-receivables-2026-12-10.xlsx");
    assert_eq!(safe_name("..\\..\\Windows\\evil.exe"), "evil.exe");
    assert_eq!(safe_name("a:b*c?.csv"), "a_b_c_.csv");
    assert_eq!(safe_name("con.txt"), "_con.txt");
    assert_eq!(safe_name("report. "), "report");
    assert_eq!(safe_name(""), "file");
  }

  #[test]
  fn sorts_by_kind() {
    assert_eq!(kind_folder("portfolio-at-risk-2026-12-10.xlsx"), "Excel");
    assert_eq!(kind_folder("Worksheet.PDF"), "PDF");
    assert_eq!(kind_folder("register.csv"), "CSV");
    assert_eq!(kind_folder("CIC_20261210.txt"), "Text");
    assert_eq!(kind_folder("R-1-member-data.json"), "Data");
    assert_eq!(kind_folder("photo.jpg"), "Images");
    assert_eq!(kind_folder("CO008840_CSDF_20241231120000.zip.gpg"), "CIC", "the file sent to the CIC");
    assert_eq!(kind_folder("CO008840_CSDF_20241231120000.zip"), "CIC");
    assert_eq!(kind_folder("PREVIEW_CO008840_CSDF_20241231120000.zip"), "CIC");
    assert_eq!(kind_folder("backup.zip"), "Zip");
    assert_eq!(kind_folder("noextension"), "Other");
  }

  #[test]
  fn decodes_uri_names() {
    assert_eq!(percent_decode("Pe%C3%B1a%20loans.xlsx"), "Peña loans.xlsx");
    assert_eq!(percent_decode("100%"), "100%");
  }

  #[test]
  fn never_overwrites() {
    let dir = std::env::temp_dir().join(format!("coop-files-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("r.csv"), "x").unwrap();
    std::fs::write(dir.join("r (2).csv"), "x").unwrap();
    assert_eq!(unique(&dir, "r.csv").file_name().unwrap(), "r (3).csv");
    assert_eq!(unique(&dir, "new.csv").file_name().unwrap(), "new.csv");
    std::fs::remove_dir_all(&dir).unwrap();
  }
}
