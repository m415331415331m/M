# WESAL Role-Based Notification Matrix

Every event in `src/core/notificationRules.ts` (41 total rules) enforces strict role isolation via `isRecipientRoleAuthorized()` before insertion or WebSocket broadcast.

| Category | Event Types | Authorized Roles | Mandatory |
|---|---|---|---|
| ORDER | `ORDER_CREATED` | MERCHANT, MERCHANT_STAFF, ADMIN, SUPER_ADMIN | Yes |
| ORDER | `ORDER_ACCEPTED`, `ORDER_PREPARING` | CUSTOMER (+ ADMIN on accepted) | No |
| ORDER | `ORDER_READY` | CUSTOMER, DRIVER, ADMIN, SUPER_ADMIN | No |
| ORDER | `ORDER_CANCELLED`, `ORDER_REJECTED` | Order parties & admins | Yes |
| DISPATCH | `DRIVER_OFFER_CREATED` | DRIVER only | Yes |
| DISPATCH | `DRIVER_OFFER_EXPIRED` | DRIVER, ADMIN, SUPER_ADMIN | No |
| DISPATCH | `DRIVER_DIRECT_ASSIGNED`, `DRIVER_REASSIGNED` | DRIVER, CUSTOMER, MERCHANT, MERCHANT_STAFF, ADMIN, SUPER_ADMIN | Yes |
| DISPATCH | `DISPATCH_MANUAL_REQUIRED`, `DISPATCH_FAILED_ALERT` | ADMIN, SUPER_ADMIN (+ MERCHANT on failed) | Yes |
| DELIVERY | `DRIVER_PICKED_UP`, `DRIVER_ON_THE_WAY`, `ORDER_DELIVERED` | Order parties & admins | No |
| DELIVERY | `DRIVER_NEARBY` | CUSTOMER only | Yes |
| DELIVERY | `ORDER_DELIVERY_FAILED` | All order parties & admins | Yes |
| DELAY | `DELAY_KITCHEN_PREP`, `DELAY_DRIVER_ROUTE`, `DELAY_SLA_ESCALATION` | Order parties & admins | Yes |
| DELAY | `DELAY_NO_DRIVER` | MERCHANT, ADMIN, SUPER_ADMIN | Yes |
| DELAY | `ORDER_COMPENSATION_GRANTED` | CUSTOMER, ADMIN, SUPER_ADMIN | Yes |
| MESSAGE | `CHAT_ORDER_MESSAGE` | All order parties (excluding sender) | No |
| CALL | `CALL_INCOMING` (Yes) / `CALL_MISSED` (No) | All authorized call parties | Mixed |
| WALLET | `ORDER_REFUNDED`, `PAYOUT_REQUESTED`, `PAYOUT_STATUS_CHANGED` | Target roles & admins | Yes |
| WALLET | `WALLET_CREDITED`, `WALLET_DEBITED` | Target owner & admins | No |
| SUPPORT | `SUPPORT_TICKET_CREATED` | ADMIN, SUPER_ADMIN | Yes |
| SUPPORT | `SUPPORT_TICKET_REPLIED` | Author & admins | Yes |
| KYC | `KYC_DOCUMENT_STATUS`, `MERCHANT_VERIFICATION_STATUS`, `DRIVER_VERIFICATION_STATUS` | Owner role & admins | Yes |
| SECURITY | `SECURITY_LOGIN_ALERT`, `SECURITY_PASSWORD_RESET` | Account owner (all roles) | Yes |
| PROMOTION | `PROMO_OFFER_ANNOUNCED` | CUSTOMER only | No |
| SYSTEM | `STORE_AVAILABILITY_ALERT`, `SYSTEM_BROADCAST` | Target roles & admins | Yes |
| ORDER | `STORE_PRODUCT_ALERT` | MERCHANT, MERCHANT_STAFF, ADMIN, SUPER_ADMIN | No |

Lock-screen push payloads pass through `sanitizeLockScreenPushText()` to redact phone numbers and email addresses before leaving the server.
