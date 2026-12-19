# WESAL (وِصَال) — KDS Final Report

> **Component**: Kitchen Display System (KDS) / Merchant Portal  
> **Status**: **PASS (Production Ready)**  

---

## 1. Summary of Capabilities
- **Real-time Order Queue**: Instant websocket synchronization displaying active orders (`PENDING`, `ACCEPTED`, `PREPARING`, `READY_FOR_PICKUP`).
- **Kitchen Audio Chimes**: Web Audio API synthesized sound alerts on incoming orders.
- **Item Breakdown & Customization**: Product quantities, options, and special customer notes displayed per order card.
- **SLA & Prep Timers**: Elapsed time tracking and delay indicators to ensure rapid kitchen throughput.
- **One-Click Dispatch Trigger**: Automatically notifies and triggers courier dispatch the moment an order is marked ready.
