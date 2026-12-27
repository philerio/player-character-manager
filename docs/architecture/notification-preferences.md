# 05.10 · Notification preferences and phone alerts

## Try it locally

Open **Inbox** and select the bell beside Refresh. Each login, including the DM, can turn on in-app banners and choose which of eight categories deserve attention. **Mute all** keeps the mailbox quiet. The unread badge still includes every unread, unarchived delivery accessible to the login. Opening an alert or a letter leaves it unread. Only **Mark read** changes that flag.

**Preview phone alert** demonstrates the private message without requesting browser permission. **Preview new alerts on this device** also simulates delivery inside the app, including once on return if eligible mail arrived while it was closed. Choose **Save preferences**. Both channels start off. When both are on, a single phone preview takes precedence over a banner. With the inbox already open, the mailbox refreshes in place.

For an end-to-end test, use separate browser profiles with the fictional player and DM. Enable a category, save and close the inbox. Have the other profile send a relevant letter or announcement. Return to the first window or wait for its visible refresh, normally within 30 seconds. A muted letter still increases the count. A scheduled letter can prompt only after release. The button on the alert opens the inbox for the signed-in account without changing the running character.

## Delivery and storage

- Apply [0038](../../worker/migrations/0038_mail_alerts.sql) after 0037. Bring the Worker and client up to date together. The change is additive and needs no import. Existing messages do not generate alerts.
- `mail.preferences` returns the caller's settings and latest delivery cursor. `mail.preferences.save` accepts a version, a banner choice and a distinct list of [topics](../../shared/mailAlerts.ts). Every write rechecks the login inside the transaction. A stale save returns a conflict and offers a reload.
- The choices apply to all characters on the login. Letters include replies and NPC letters. Decision requests and answers have their own category. Announcements, payments and bills, training, character changes, scouting and missions, and land development each have separate controls. [Classification](../../worker/mailAlerts.ts) uses structured records. Unknown events stay quiet.
- A delivery trigger records an account sequence, message reference and settings version on first visibility for configured accounts with selected topics. A held message may have a smaller message ID than one delivered earlier. Releasing it still advances the sequence. Canceling, skipping a recipient, retrying a command or editing read and archive flags cannot generate a second event.
- `mail.counts` still supports badge-only requests. With `afterAlert`, it returns the cursor and two booleans alongside the badge in one database snapshot. The first foreground check uses -1 for a silent baseline. The query rechecks access, current preference version and unread, unarchived state. An alert covers a group of arrivals. Saving a new version starts fresh and keeps previously muted mail quiet.
- D1 holds account settings and delivery history. The device stores only a number under a key scoped to the local deployment and login when preview is enabled. Disabling the preview or clearing site storage removes local consent. The account preferences and all mail survive. An offline browser can catch up only after it connects to the local server.
- Backup verification checks schema, delivery links, preference versions and sequence continuity. It accepts intact backups made before 0038. The device setting stays outside the database backup.

## Real phones

The local fork has no push subscription, native permission prompt, external sender or registered service worker. A [dormant handler](../../public/mail-alert-worker.js) and a [mock test](../../tests/mailAlertWorker.test.ts) demonstrate a fixed title and generic text, ignoring payloads and destination URLs. A tap opens the same origin at `/#inbox`. The inbox mounts after authentication. The handler has no fetch or cache logic.

Support both platforms in a separately authorized HTTPS environment.

- On iPhone, use a Home Screen web app on iOS 16.4 or later and request permission directly from a user action. See [WebKit's Home Screen Web Push guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
- On Android, feature-test the browser's service worker, notification and push support. Use an explicit device opt-in. [MDN describes secure contexts and the subscription API](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe).
- Before enabling delivery, implement authenticated subscription registration, deletion and revocation on logout or ownership change. Keep private endpoints and sending keys off client logs. Recheck eligibility before dispatch, expire invalid subscriptions, bound retries and deduplicate by device and event. Never send historical development events.
- Test [notification display](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification) and [click handling](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerGlobalScope/notificationclick_event) on physical phones with the app closed, permissions denied, expired sessions, multiple logins and a network outage. Confirm that only the generic text appears and the inbox remains authoritative.
