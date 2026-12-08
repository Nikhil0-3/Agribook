# AgriBook Brand Guidelines & Logo Assets

## Source Asset
- **Master source**: [`client/public/brand/logo-source.png`](../client/public/brand/logo-source.png) (copied unmodified from `D:\farm\logo.png`)
- **Dimensions**: `2048 × 2048 px` (`1:1` square mark, 8-bit RGBA PNG, `3,680,269` bytes)
- **Type**: Square mark (standalone stylized `"A"` / chevron emblem with no embedded wordmark)

## Brand Colours
- **Primary Brand Green**: `#1F5B3A` (HTML `theme-color`, PDF/print report headers, primary UI actions)
- **Mark Ink Green**: `#245B3B` (source emblem ink)
- **Brand Sand Surface**: `#FAF8F3` (background canvas, Apple touch icon background, PWA `background_color` & maskable icon fill, light badge tile behind marks on dark green banners)

## Placement Rule (Mark vs. Lockup)
- **Below `64px`** (top bars, collapsed sidebar, mobile header, small badges, favicons): use the **mark alone** (`/brand/logo-mark.png` / favicons) so edges stay crisp and legible.
- **`64px` and above** (login screen card, wide onboarding, PDF report headers, A4 HTML print headers): use the **full lockup** — the mark paired with `"AgriBook"` (and farm metadata where applicable).

## Generated Assets

### Client Public Brand & Icons
Generated reproducibly via [`client/scripts/generate-icons.mjs`](../client/scripts/generate-icons.mjs) using `sharp` (uniform border whitespace trimmed; `#F8F8F3` background removed cleanly to transparency for `"any"` variants and refilled onto opaque `#FAF8F3` for iOS/maskable variants):

| File | Dimensions | Background | Usage |
| --- | --- | --- | --- |
| `client/public/brand/logo-source.png` | `2048 × 2048` | Original opaque `#F8F8F3` | Unmodified archival source |
| `client/public/brand/logo-mark.png` | `512 × 512` | Transparent | In-app headers (`24px`) and login lockup (`64px`) |
| `client/public/icons/favicon-32.png` | `32 × 32` | Transparent | Standard browser tab favicon |
| `client/public/icons/favicon-48.png` | `48 × 48` | Transparent | High-DPI browser favicon / shortcut |
| `client/public/icons/favicon.ico` | Multi-size `16 / 32 / 48` | Transparent | Legacy & desktop `.ico` fallback |
| `client/public/icons/apple-touch-icon-180.png` | `180 × 180` | Opaque `#FAF8F3` (no alpha) | iOS Safari Home Screen & manifest icon |
| `client/public/icons/icon-192.png` | `192 × 192` | Transparent (`any`) | Android Chrome / PWA standard icon & manifest |
| `client/public/icons/icon-512.png` | `512 × 512` | Transparent (`any`) | PWA splash icon, `og:image`, & manifest |
| `client/public/icons/icon-maskable-512.png` | `512 × 512` | Opaque `#FAF8F3` (no alpha, mark at 60%) | Android adaptive maskable icon |
| `client/public/icons/icon-1024.png` | `1024 × 1024` | Transparent | Store & high-resolution marketing master |

### Server Document & API Brand Assets
Copied to `dist/assets/brand/logo.png` during `npm --prefix server run build`:
- `server/src/assets/brand/logo.png` (`512 × 512` transparent mark):
  - **PDF reports** (`server/src/services/pdf.service.ts`): rendered at `28mm` wide inside a `#FAF8F3` badge at top-left of `#1F5B3A` report headers, vertically aligned with the farm name block.
  - **Offline Print HTML** (`server/src/services/printView.service.ts`): embedded as an inline `data:image/png;base64,...` URI so Marathi/English archival print views render 100% offline.
  - **Public Brand Endpoint**: `GET /api/v1/brand/logo.png` serves the PNG with `Cache-Control: public, max-age=31536000, immutable`.
