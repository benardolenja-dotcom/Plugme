# Plug Me Accessories – Security Specification & Threat Model

## 1. Data Invariants
1. **Wholesale Cost & Profit Isolation**: `buyingPrice`, `totalBuyingCost`, and `grossProfit` live strictly in `product_costs/{productId}` and `sales/{saleId}` (and server-side RBAC-protected tables), never in public `products/{productId}` documents.
2. **PII Isolation**: Customer phone numbers, emails, and delivery addresses are isolated in `users/{userId}/private/profile` and `orders/{orderId}` with strict `isOwner(customerUid) || isAdmin()` reads.
3. **Immutable Audit & Ownership**: `createdAt` and `customerUid`/`authorUid` cannot be modified after creation. `createdAt` must equal `request.time` on creation and `updatedAt` must equal `request.time` on updates.
4. **Role Escalation Prevention**: Users cannot write to `/admins/{uid}`; only the Super Admin (`benardolenja@gmail.com` with `email_verified == true`) can create, modify, or remove admin role documents.
5. **Payment Integrity**: Customers cannot self-confirm M-Pesa payments or set `paymentStatus: "Confirmed"` or `orderStatus: "Delivered"` during order creation or update.
6. **Admin RBAC Enforcement**: Server-side `/api/admin/*` endpoints verify HMAC-signed Bearer tokens and enforce role permissions (`SUPER_ADMIN`, `PRODUCT_MANAGER`, `ORDER_MANAGER`, `SALES_MANAGER`, `CONTENT_MANAGER`, `ANALYTICS_VIEWER`), with scrypt password hashing and failed-login rate limiting.

## 2. Dirty Dozen Adversarial Payloads
1. **Shadow Field Injection on Order**: `{ orderNumber: "PM-9001", ..., isAdminApproved: true }` -> Rejected by `keys().hasOnly(...)`.
2. **Payment Self-Confirmation**: Customer creates order with `paymentStatus: "Confirmed"` -> Rejected (`paymentStatus` must be `"Awaiting Payment"` or `"Pending Verification"` on customer create).
3. **Unverified Admin Email Spoof**: Request with `email: "benardolenja@gmail.com"` and `email_verified: false` -> Rejected by `email_verified == true`.
4. **UID Hijacking on Order Create**: Attacker sends `customerUid: "victim_uid"` while signed in as `attacker_uid` -> Rejected by `incoming().customerUid == request.auth.uid`.
5. **Oversized ID Poisoning**: Document path `/products/${"A".repeat(200)}` -> Rejected by `isValidId()` (`size() <= 128` and regex).
6. **Blanket Order List Scraping**: Non-admin calls `list` on `/orders` without `customerUid == request.auth.uid` -> Rejected by `allow list: if isAdmin() || (isSignedIn() && resource.data.customerUid == request.auth.uid)`.
7. **Buying Price Leak**: Non-admin attempts `get` on `/product_costs/p1` -> Rejected by `isAdmin()`.
8. **Self-Role Escalation**: Authenticated user writes `{ uid: auth.uid, role: "SUPER_ADMIN" }` to `/admins/{uid}` -> Rejected by `isSuperAdmin()`.
9. **Terminal State Bypass**: Customer tries to update an order whose `orderStatus == "Delivered"` -> Rejected by terminal state guard.
10. **Client Timestamp Forgery**: Payload sends `createdAt` != `request.time` -> Rejected by `incoming().createdAt == request.time`.
11. **Negative Price / Stock Poisoning**: Payload sets `sellingPrice: -500` -> Rejected by numeric bounds check `sellingPrice >= 0`.
12. **Unbounded Array Flood**: Category update passes 500 subcategories -> Rejected by `subcategories.size() <= 30`.
