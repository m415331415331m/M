# WESAL (وِصَال) — Performance & Latency Benchmark Report

> **Benchmark Date**: 2026-12-18  

---

## 1. API Latency Benchmarks (Localhost / Production Gateway)

| Endpoint Route | Cold Response Time | Warm Response Time | Payload Size | Status |
|---|---|---|---|---|
| `/api/health` | `998.9 ms` | `43.7 ms` | 132 B | **PASSED** |
| `/api/public/zones` | `35.0 ms` | `18.8 ms` | 1,837 B | **PASSED** |
| `/api/public/stores` | `141.7 ms` | `20.4 ms` | 7,785 B | **PASSED** |
| `/api/public/offers` | `24.5 ms` | `16.9 ms` | 1,476 B | **PASSED** |
| `/api/public/site-config` | `348.2 ms` | `17.0 ms` | 5,426 B | **PASSED** |

---

## 2. Client Optimization
- **SWR Memory Caching**: 20s to 45s fresh windows prevent redundant API requests on mobile apps.
- **Non-blocking Startup**: Health checks and offline queue synchronization execute asynchronously in the background so UI workspaces load instantaneously (<100ms).
