# WESAL Camera, Gallery, Uploads & Delivery Proof Audit

- **Upload Endpoint**: `POST /api/uploads` & `GET /api/uploads/:filename` (`src/server/routesUploadsAndAuthExtra.ts`).
- **Validation & Security Controls Verified Live**:
  1. Magic-byte MIME verification (`PNG`, `JPEG`, `WEBP`, `PDF`).
  2. Live test with disguised `<script>alert(1)</script>` payload labeled `fake.png` → rejected HTTP **`415`** (`CHECK10_BAD_MAGIC_BYTES`).
  3. Live test with valid 1×1 PNG upload → HTTP **`201`**, subsequent `GET /api/uploads/:filename` → HTTP **`200`** with headers:
     - `Content-Type: image/png`
     - `X-Content-Type-Options: nosniff`
     - `Content-Security-Policy: default-src 'none'; sandbox` (**added & verified this session**)
  4. Encoded path traversal test (`GET /api/uploads/%2e%2e%2f%2e%2e%2fetc%2fpasswd`) → rejected HTTP **`400`**.
  5. Strict filename regex `/^[a-f0-9-]+\.(png|jpg|jpeg|webp|pdf)$/i` + resolved path prefix check (`targetPath.startsWith(UPLOAD_ROOT + path.sep)`).
- **KYC Document URL Validation Fix**:
  - Added `isSafeDocumentUrl()` in `src/server/routesEnterpriseAddons.ts` for both `POST /api/merchant/documents` and `POST /api/driver/documents`, rejecting unsafe schemes (`javascript:`, `data:`, `vbscript:`) and traversal (`..`) with HTTP `400`.
- **Storage Persistence Note**: Local container `uploads/` directory currently holds only runtime-uploaded test assets (`0`–minimal bytes). For multi-instance cloud scaling, wire object storage (GCS/S3).
- **Physical Camera / Gallery Note**: Expo Image Picker integration exists in `DriverWorkspace.tsx`; physical Android/iOS camera permission testing requires real hardware or emulator.
