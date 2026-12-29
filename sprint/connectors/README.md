# Local Paperclip connectors

From this directory use Node 24 and `npm ci --workspaces=false`, then
`DATABASE_URL=postgres://... GATEWAY_PORT=5314 npm start`. Binds to
127.0.0.1 on PORT (default 4314). Without DATABASE_URL only volatile test
storage is available. Use a direct PostgreSQL connection with schema creation
rights and session affinity. No real credentials are needed for `npm test`.
Set DATABASE_URL for the durable store replay check. Run `npm run typecheck`
for a separate compile check.

## Trust boundary

Only AI Control Center should have access to this loopback process. Isolate it
from other local clients. There is no authentication here. The app authorizes
each action, including paid reads, and supplies control RUNNING and any approval.
Missing or ambiguous signals stop execution. The approval hash binds the
arguments to the action. It cannot authenticate the caller.

POST /run as application/json (see [openapi.json](openapi.json)). Use global
unique request IDs. Replays for the same task and employee return the saved
answer even after a policy change. Reusing the ID across owners is refused.
Only reply data and hashes of identifiers are persisted. Keep secrets out of
identifiers and arguments. PostgreSQL reserves an unknown outcome before
dispatch and serializes retries. After a crash, timeout or ambiguous failure
the app should reconcile via its own audit before authorizing any new attempt.

[actions.json](actions.json) lists the 62 operations and Paperclip risk levels.
Use the input schema in the matching server/src/services/connectors/*/catalog.ts.
Neither DataForSEO nor Prospeo exposes writes. The refused-write test for each
uses an unsupported create action. No destructive actions are in these catalogs.
For any non-read, supply approval with approved true and hash equal to the
lowercase hex SHA-256 of UTF-8 canonical JSON for the object with keys action,
args, connector, employeeKey, requestId, taskId. Sort keys recursively by UTF-16
code unit, preserve array order, and use compact JavaScript JSON string and number
serialization. For example the input to the digest for a local tag creation is

```json
{"action":"kit_create_tag","args":{"name":"abc"},"connector":"kit","employeeKey":"e","requestId":"r","taskId":"t"}
```

## Local transport

The application supplies a **trusted local** stand-in or gateway. No gateway
is bundled for live traffic. Without GATEWAY_PORT, execution stops. The injected
client always targets HTTP 127.0.0.1 on that fixed port. The path is
/CONNECTOR followed by the original vendor path and query, e.g.
`GET /kit/v4/account`. The method, JSON body and provider credential header
are preserved. X-Task-Id, X-Employee-Key and X-Request-Id are percent encoded.
This gateway must enforce the app's current stop decision, disable logging
of credentials and discard the one-call secret. No redirects or retries.
Requests are limited to 256 KiB. Gateway timeout is 5 seconds and successful
responses are limited to 1 MiB before and after normalization. Paperclip
cancels non-success bodies without reading them. DataForSEO numeric amounts
are rounded to integer micro-USD. Eventbrite costs and Capsule opportunity
currency objects are omitted where exchange or minor-unit rules would be
needed. Arbitrary custom fields remain opaque and must never drive billing.

## Fixture checks

Checked the documented read envelopes and authorization headers on 2026-12-29.
Each timing is elapsed local test time for all six cases, including a forced
200 ms timeout. All clients were extracted in a single batch, so these timings
measure execution, not individual engineering effort. No vendor API was called.

| Connector and official reference | Credential | Documented read shape | ms |
|---|---|---|---:|
| [DataForSEO](https://docs.dataforseo.com/v3/appendix/user_data/) | [Basic](https://docs.dataforseo.com/v3/auth/) from login:password or Base64 | tasks[].result[].money | 322 |
| [Buttondown](https://docs.buttondown.com/api-newsletters-list) | Token | results[] | 244 |
| [folk](https://developer.folk.app/api-reference/users/get-the-current-user) | Bearer | data.id | 253 |
| [Eventbrite](https://www.eventbrite.com/platform/docs/api-explorer) | Bearer | id, name, emails[] | 281 |
| [Prospeo](https://prospeo.io/api-docs/account-information) | X-KEY | error, response.remaining_credits | 233 |
| [Capsule CRM](https://developer.capsulecrm.com/v2/operations/User) | [Bearer](https://developer.capsulecrm.com/v2/overview/authentication) | user.id | 235 |
| [EmailOctopus](https://emailoctopus.com/api-documentation/v2) | Bearer | data[], paging.next | 247 |
| [Kit](https://developers.kit.com/api-reference/accounts/get-current-account) | X-Kit-Api-Key | account.id, user.id | 253 |

## Source

See LICENSE and source headers. Clients, catalogs, hashes, HttpError and
transport are Paperclip code. Two implicit fetch defaults were removed.
Redaction replaces Paperclip's server-specific transfer and command helpers
with a local recursive filter and an additional secret leak check at the
response boundary. The app definitions supply base URLs. Vaults, discovery,
session governance and outbound networking stay outside this service.
