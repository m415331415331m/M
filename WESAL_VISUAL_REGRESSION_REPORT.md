# WESAL Visual Regression Report

## Round 1 → Round 2 Visual Defects Found & Fixed
1. **HIGH — Mobile `390×844` Header Clipping & Overflow (`r1-home-mobile.png` → `r2-home-mobile.png`)**:
   - **Before**: Cart button `السلة (0)` clipped off the left viewport edge on `390px` mobile.
   - **Fix**: Added `overflow-x-hidden`, compacted mobile header spacing/logo sizing, and hid text label `السلة` below `sm` (keeping icon + count badge visible with `aria-label`).
   - **After**: `scrollWidth: 390 === clientWidth: 390` (`overflow: false`), all header controls cleanly aligned inside viewport.
2. **MEDIUM — Hero Zone `<select>` Native Arrow Misaligned in RTL (`r1-home-desktop.png` → `r2-home-desktop.png`)**:
   - **Before**: Browser default chevron hugged/crossed the left border of the white pill input in RTL Arabic.
   - **Fix**: Wrapped in `relative` container with `appearance-none ps-3.5 pe-9` and Lucide `<ChevronDown />` anchored at `end-3`.
   - **After**: Crisp, balanced icon positioning on both desktop RTL and mobile RTL.
3. **LOW — File Size RTL Flip on `/downloads` (`r1-downloads-desktop.png`)**:
   - **Fix**: Wrapped `sizeMb` span in `dir="ltr"` and removed duplicate `dark:text-stone-300` class.
4. **Console & Network**: `0` console errors, `0` console warnings, all API requests returned `200 OK` during Playwright sessions.
