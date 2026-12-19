# WESAL (وِصَال) — Windows Desktop Final Report

> **Component**: WESAL Windows Desktop Application (`apps/mawasil-desktop`)  
> **Status**: **PASS (Production Ready)**  

---

## 1. Summary of Capabilities
- **Enterprise Packaging**: NSIS installer (`WESAL-Desktop-Setup.exe`) bilingual wizard (`ar_SA` / `en_US`).
- **Isolated Portal Access**: Dedicated desktop login rejecting consumer credentials and hosting Merchant, KDS, Admin, and System consoles.
- **System Admin Tools**: Live server resource monitoring (CPU/RSS memory), SHA-256 database backup creation and cryptographic verification, error log inspection, and maintenance mode activation (`503`).
- **Performance**: Native Electron performance with lightweight memory footprint and direct secure API communication.
