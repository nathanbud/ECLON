# Printing

Moved here from CLAUDE.md on 2026-12-02, word for word; CLAUDE.md keeps a short summary that links here.

- **Service invoice printing**: the posted windows for savings, share capital and loan payments have Print invoice (`ServiceInvoice.tsx`, a half-page slip shown alone by the print style). In the desktop app it prints straight to the default printer with no print window through the Tauri command `print_silent` (`src-tauri/src/print.rs`, WebView2 `Print` with default settings; Windows only; `webview2-com` 0.39 and `windows` 0.62, matching the versions Tauri locks); in a browser, or if that fails, `window.print()` opens the usual print window. The silent path compiles (`cargo check`) but has not been tried against a real printer.
