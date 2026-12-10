# DOCURA

## Guest access and account transition

- `POST /api/auth/guest` returns a guest token. Store it on the device and send it in `X-Guest-Token`. Send the previous token when starting a new guest session after signing out to preserve the installation's daily AI allowance. Save the replacement token before browsing again.
- Routes require a verified patient by default. Apply `@GuestAllowed()` to shared discovery or AI routes. The guard resolves an optional patient or guest identity. Apply `@Public()` to entry points that do their own authentication, such as registration.
- Save a booking selection with `PUT /api/auth/guest/booking-intent` (doctor ID, clinic ID and ISO timestamp in `startsAt`). The app can then prompt for sign-up or sign-in. Send the same `X-Guest-Token` when verifying email. The optional `data.bookingResume` indicates whether the selected time has passed or needs an availability check by the booking module.
- When login lands, it can call `GuestPromotionService.claim(tx, userId, guestToken)` inside its successful authenticated transaction, or the verified client can call `POST /api/auth/guest/claim` with both credentials. This endpoint also lets the client retry a claim. A different patient cannot obtain the claimed booking or history.
- Discovery should call `GuestHistoryService.rememberSearch` after an accepted search. Ask AI should call `GuestAiQuotaService.reserveMessage` before sending an accepted guest message to the provider, then record conversation messages with `GuestHistoryService`. The daily limit resets at midnight UTC and applies per server-issued installation identity. Both guest and patient history are available through `GET /api/auth/guest/history` and `GET /api/auth/guest/history/conversations/:id`.

### Guest events

| Event | When | Payload | Consumer |
| --- | --- | --- | --- |
| `auth.guest_session_claimed` | Authentication claims a guest session and writes the outbox row in the same transaction | Guest ID, patient ID, event ID and correlation ID | PostgreSQL outbox worker transfers searches and conversations |
| `auth.guest_history_transferred` | The history transfer and the processed marker commit | Guest ID and patient ID | In-process event bus for subscribers |

Workers use row locks so only one instance processes a job at a time. The transfer and processed marker commit together. Failures back off and remain visible in the outbox with `failed_at` after five attempts. The next database migration adds the guest tables and outbox.
