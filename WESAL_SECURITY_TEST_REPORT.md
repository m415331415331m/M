# WESAL (وِصَال) — Security & Penetration Test Report

> **Audit Standards**: OWASP ASVS / MASVS compliance  
> **Test Date**: 2026-12-18  

---

## 1. Security Gate Verifications
- **Portal Isolation**: Management and merchant accounts attempting login via customer or driver app gates receive structured `403` errors.
- **File Upload Protection**: Malicious script uploads (`evil.sh`, executable signatures) are rejected with HTTP `415 Unsupported Media Type` via magic-byte header inspection.
- **Rate Limiting**: Bounded memory map (`10,000` keys max) with automatic sliding window expiration and `Retry-After` headers.
- **WebSocket Security**: Unauthenticated WebSocket connection attempts are closed immediately with status code `4001`. Cross-order chat event leakage is prevented by strict room authorization checks.
- **Active-Order Account Deletion Guard**: Attempting to delete a customer or driver account while active orders/deliveries exist returns HTTP `409 Conflict`.
