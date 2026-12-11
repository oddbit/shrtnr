# Changelog

All notable changes to the SDK are documented in this file.

## 1.4.0 (2026-12-11)

Links tell disabled apart from expired.

- **`Link.disabledAt`** carries the second the owner disabled the link, or `null` while it is enabled. `expiresAt` keeps the expiry the owner set: disable and enable leave a future one alone, and enable clears one that has passed. A link is off while `disabledAt` is set or once `expiresAt` has passed. It needs app 0.45.0 or later.
- **Older deployments still work.** A Worker that predates the field answers without it and records a disable in `expiresAt`. Every method that returns a link then reads `disabledAt` as `null`. The Python and Dart SDKs behave the same in 1.4.0 and 2.4.0.
- Records the spec hash for app 0.45.0. Dev dependencies are on their latest releases.

## 1.3.1 (2026-11-24)

A safety fix on the slug methods. No public surface changes.

- **A slug of `""`, `"."` or `".."` is refused before any request.** The slug goes into the request path, and the URL parser collapses a dot segment: `slugs.disable(5, "..")` reached `/links/5/disable` and disabled the whole link. `slugs.lookup`, `disable`, `enable` and `remove` now reject with `ShrtnrError` status 404, the answer the server gives any slug that fails its pattern. The Python and Dart SDKs behave the same in 1.3.1 and 2.3.1.
- Records the spec hash for app 0.43.2.

## 1.3.0 (2026-10-20)

Clients can build the same short URLs the admin hands out.

- **`Link.shortOrigin`** carries the origin the deployment hands short URLs out on: its `SHORT_ORIGIN` when set, otherwise the request origin. Build a short URL as `${link.shortOrigin}/${slug}`.
- **`client.config.get()`** returns that origin on its own, for a client that holds no link. It needs app 0.43.0 or later.
- **Older deployments still work.** A Worker that predates the field answers without it, and every method that returns a link fills in the origin of the client's `baseUrl`. An empty value counts as missing. The Python and Dart SDKs behave the same in 1.3.0 and 2.3.0.
- Records the spec hash for app 0.43.0. Dev dependencies are on their latest releases.

## 1.2.1 (2026-09-22)

Error-handling fixes on the transport. No public surface changes.

- **A 2xx body of the wrong JSON container raises `ShrtnrError`.** Each call now tells the transport which container it can consume, a single resource or a list. `[]` on `links.get()` used to come back typed as `Link` and crash on the first field access; `{}` on `links.list()` was returned as an object typed as an array. The Python and Dart SDKs carry the same check in 1.2.1 and 2.2.1.
- **A bare JSON scalar on a 2xx body raises `ShrtnrError`.** `null`, a number, a string or a bool cleared the JSON-parse guard and reached the caller as a bare value, crashing on the first field access instead of raising the documented error. Matches the guard the Python SDK carried for `null` since 1.2.0.
- **A 204 raises `ShrtnrError` instead of resolving to `undefined`.** No method can consume a 204, since every JSON call feeds a model or a list, so the transport treats it as an empty body and reports `Empty response body` with the response status, the same message Python and Dart raise.
- Records the spec hash for app 0.40.0. Paths and schemas are unchanged; only `info.version` moved.

## 1.2.0 (2026-09-10)

Restores a request header the 1.0 rewrite dropped, and fixes a silent field loss in case conversion. No public surface changes.

- **`X-Client: sdk` is sent again on every request.** The API reads this header to record how a link or bundle was created, setting `created_via` to `sdk` when it is present and `api` otherwise. The 1.0 rewrite stopped sending it without a changelog note, so every link and bundle created through this SDK since then recorded as `api`, and the admin detail pages showed that value as if it were meaningful. The header rides on both request paths, `request()` and `requestText()`, so attribution no longer depends on which method a caller reached for. Callers who parse `created_via` should expect `sdk` again for their own writes.
- **`keysToSnake` and `keysToCamel` no longer drop a `__proto__` key.** Both built their output on a plain object literal and assigned with `out[key] = value`. For the literal key `"__proto__"` that assignment reassigns the object's prototype instead of creating an own property, so the field vanished with no error. A request body built from parsed JSON, for example `client.links.update(id, JSON.parse(patch))`, silently lost it. Both functions now build on a null-prototype object.
- Records the spec hash for app 0.39.0. Paths and schemas are unchanged; only `info.version` moved.

## 1.1.4 (2026-08-27)

Error-handling fix. No public surface changes.

- A connection reset while streaming a non-2xx error body raises `ShrtnrError` with status 0, the same transport-failure signal every other read path reports. 1.1.3 separated reading from parsing on the success path, but both error branches (`request` and `requestText`) still called `res.json()` directly, so a reset mid-body on a 500 was swallowed by the parse guard and reported as `ShrtnrError(500, "HTTP 500")`, labelling a transport failure with the server's declared status.
- Records the spec hash for app 0.38.0. Paths and schemas are unchanged; only `info.version` moved.

## 1.1.3 (2026-08-10)

Error-handling fixes. No public surface changes.

- A caller-supplied `fetch` binds to `globalThis`, matching the treatment the default already got in 1.1.1. Only the fallback branch was ever bound, so `fetch: window.fetch` (the README's own custom-fetch example) was invoked with the `HttpClient` instance as its receiver and failed the brand check browsers perform on `fetch`, throwing `Illegal invocation`.
- A connection reset partway through a response body raises `ShrtnrError` with status 0 rather than escaping the SDK's error type. `fetch` settles once headers arrive, so the body read is a second point of failure that neither path accounted for: `qr()` returned `res.text()` unwrapped and leaked a raw `TypeError`, and JSON responses reported the response status, labelling a transport failure as `ShrtnrError(200, "Invalid JSON response: ...")`. Reading the body and parsing it are now separate steps, so a failed read carries status 0 and only a body that arrived intact but is not JSON keeps the response status.
- Documentation: the `Key types` list names the types added since it was written (`BundleTopLink`, `DateCount`, `SlugCount`, `DeletedResult`, `AddedResult`, `RemovedResult`, `BreakdownDimension`, `BreakdownPage`).
- Records the spec hash for app 0.37.1. Paths and schemas are unchanged; only `info.version` moved.

## 1.1.2 (2026-08-05)

Serialization fix. No public surface changes.

- Key case conversion no longer recurses into class instances. `keysToSnake` and `keysToCamel` treated any `typeof value === "object"` as a map to walk, and `Object.entries()` on a `Date`, `Map`, or `URL` yields no own enumerable properties, so such a value passed for a body field serialized to `{}` on the wire with no error. Recursion is now limited to plain objects (`Object.prototype` or a null prototype); anything else passes through for `JSON.stringify` to handle, so a `Date` sends its ISO string.

## 1.1.1 (2026-07-28)

Error-handling fixes. No public surface changes.

- A 2xx response whose body is not valid JSON now raises `ShrtnrError(status, "Invalid JSON response: ...")`. Previously `res.json()` threw a bare `SyntaxError`, so an HTML error page or a truncated body served with a 200 escaped the SDK's error type and bypassed any `catch (err) { if (err instanceof ShrtnrError) ... }` handling.
- The default fetch binds to `globalThis`. Browsers brand-check the receiver of `fetch`, so calling the unbound reference stored on the client threw an `Illegal invocation`.
- An environment with no global fetch (Node 17 and older, legacy browsers) raises `ShrtnrError` naming the client's `fetch` option instead of failing later with a `TypeError` from an undefined call.

## 1.1.0 (2026-06-19)

- Add `links.breakdown` and `bundles.breakdown` for paging through the countries, sources and domains analytics panels (offset/limit, returns `{ items, total }`). Exports new types `BreakdownDimension` and `BreakdownPage`.

## 1.0.2 (2026-05-07)

- `qr()` now accepts `size` as a `number` instead of a `string`. The API schema declares the parameter as an integer, so the previous string type forced callers to pre-stringify a number they already had. The method converts internally before appending to the query string.
- Regression coverage added for null-clearing on `links.update` (label, expiresAt) and `bundles.update` (description) so omit-vs-clear semantics are pinned down by tests.

## 1.0.1 (2026-04-30)

Packaging and documentation only. No public surface changes.

- Ship `LICENSE`, `NOTICE`, and `TRADEMARK_POLICY.md` in the published tarball alongside `dist`. Consumers running license scanners now see Apache-2.0 attribution and Oddbit's trademark policy without having to clone the repo.
- README polish: dropped the "Migrating from 0.x" section (the 0.x line is past its rewrite window) and replaced "License" with an "Attribution" section that points at the same files.

## 1.0.0 (2026-04-29)

Ground-up rewrite. This is a deliberate breaking release derived from the OpenAPI spec.

### Breaking changes

**Resource-grouped client.** All methods now live under `client.links`, `client.slugs`, or `client.bundles`. Flat methods on the top-level client are gone.

```ts
// 0.x
client.createLink(...)
client.archiveBundle(...)

// 1.0
client.links.create(...)
client.bundles.archive(...)
```

**Constructor shape.** The nested `auth: { apiKey }` object is replaced by a flat `apiKey` field.

```ts
// 0.x
new ShrtnrClient({ baseUrl: "...", auth: { apiKey: "sk_..." } })

// 1.0
new ShrtnrClient({ baseUrl: "...", apiKey: "sk_..." })
```

**All model fields are camelCase.** The HTTP layer converts snake_case wire format on parse and serialize. Fields like `created_at`, `total_clicks`, `is_custom`, `link_id` are now `createdAt`, `totalClicks`, `isCustom`, `linkId`.

**`ShrtnrError` shape.** The `body` field is removed. Use `serverMessage` (the `error` string from the JSON response). The `message` property formats as `"shrtnr API error (HTTP {status}): {serverMessage}"`.

**`ClickStats` expanded.** New fields from the spec: `referrerHosts`, `linkModes`, `channels`, `numCountries`, `numReferrers`, `numReferrerHosts`, `numOs`, `numBrowsers`.

**`TimelineData.summary` keys renamed.** `last_24h` → `last24h`, `last_7d` → `last7d`, etc.

**`Link` gains `deltaPct?`:** click count change percentage versus the previous period.

**`BundleWithSummary.topLinks[].clickCount`** (was `click_count`).

**`links.list` and `bundles.list` accept `range?`** to scope click counts to a time window.

**`bundles.list` `archived` parameter** is now the raw spec enum (`"all"`, `"only"`, `"1"`, `"true"`) instead of a boolean.

**`health()` removed.** The `/_/health` endpoint is outside the public API spec.

### New surface

- `client.links`: `get`, `list`, `create`, `update`, `disable`, `enable`, `delete`, `analytics`, `timeline`, `qr`, `bundles`
- `client.slugs`: `lookup`, `add`, `disable`, `enable`, `remove`
- `client.bundles`: `get`, `list`, `create`, `update`, `delete`, `archive`, `unarchive`, `analytics`, `links`, `addLink`, `removeLink`

See the README for the full method table and migration guide.

### 1.0 post-release fixes (SDK review)

**Named result types.** `links.delete`, `bundles.delete`, `bundles.addLink`,
`bundles.removeLink`, and `slugs.remove` previously returned anonymous inline object
types (`Promise<{ deleted: boolean }>` etc.). They now return the named interfaces
`DeletedResult`, `AddedResult`, and `RemovedResult` exported from the package.
Existing code that destructures or reads `.deleted`, `.added`, `.removed` continues
to work without change.

**Named analytics sub-types.** `ClickStats.clicksOverTime` is now `DateCount[]`
(was `{ date: string; count: number }[]`). `ClickStats.slugClicks` is now
`SlugCount[]`. `BundleWithSummary.topLinks` is now `BundleTopLink[]`.
All three interfaces are exported from the package.

---

## 0.8.0

- `getLinkAnalytics(linkId, range?)` accepts an optional `TimelineRange`. Defaults to all-time when omitted. Use the parameter to scope a query to `"7d"`, `"30d"`, or any other supported window in the same call.
- `getBundleAnalytics(id, range?)` default changed from `"30d"` to `"all"` so it matches `getLinkAnalytics` and returns lifetime stats out of the box. Pass an explicit `"30d"` if you depended on the previous default.
- Both methods continue to return raw click counts. The server-side public API does not apply per-identity bot or self-referrer filters, regardless of the API key owner's admin settings, so SDK consumers always get unfiltered data.

## 0.7.2

- `disableSlug`, `enableSlug`, and `removeSlug` now work against bearer-token API keys. Previously these methods called URLs that only existed under `/_/admin/api/*`, so every call returned 404. The server now exposes the matching routes under `/_/api/*` with ownership enforcement (the API key owner acts-as the identity that minted it). No SDK code change was needed — the methods always pointed at the correct URL, the server just had not yet implemented it.

## 0.7.1

- Document every bundle method in the README with a short description and usage snippet. The methods shipped in 0.7.0 but were only mentioned in the feature list, so consumers had to read the source to discover them.

## 0.7.0

### New feature: Bundles

Bundles group related links so you can read combined engagement across the whole group. A link can belong to zero or many bundles.

### New methods

- `createBundle(options)`: create a new bundle (name, description, icon, accent).
- `listBundles(options?)`: list bundles with summary stats (total clicks, sparkline, top links).
- `getBundle(id)`: fetch a bundle's metadata.
- `updateBundle(id, patch)`: rename, re-style, or edit a bundle.
- `deleteBundle(id)`: delete a bundle (member links are preserved).
- `archiveBundle(id)`: archive a bundle so it hides from the default list.
- `unarchiveBundle(id)`: restore a previously archived bundle.
- `getBundleAnalytics(id, range?)`: combined analytics across all links in the bundle.
- `listBundleLinks(id)`: list every link in a bundle.
- `addLinkToBundle(bundleId, linkId)`: attach a link. Idempotent.
- `removeLinkFromBundle(bundleId, linkId)`: detach a link from a bundle.
- `listBundlesForLink(linkId)`: list every bundle a link belongs to.

### Type additions

- `Bundle`, `BundleAccent`, `BundleWithSummary`, `BundleStats`, `BundleStatsPerLink`.
- `CreateBundleOptions`, `UpdateBundleOptions`, `ListBundlesOptions`.
- `TimelineRange`, `TimelineBucket`, `TimelineData` now exported.

## 0.6.2

- Updating documentation.

## 0.6.1

- `ClickStats` now includes `slug_clicks`, providing a breakdown of clicks for each individual slug associated with a link.

## 0.6.0

### Breaking

- `disableSlug(linkId, slug)`, `enableSlug(linkId, slug)`, and `removeSlug(linkId, slug)` now identify slugs by their text value instead of a numeric id. Update any call sites that passed a numeric `slugId`.
- `Slug.id` field removed. The `slug` string is the identifier.

### Other

- `disableSlug`, `enableSlug`, and `removeSlug` URL-encode the slug text, so slugs with special characters are handled correctly.

## 0.5.0

### New methods

- `enableLink(id)` — re-enable a previously disabled link.
- `deleteLink(id)` — delete a zero-click link permanently.
- `listLinksByOwner(owner)` — list all links created by a specific identity (email).
- `disableSlug(linkId, slug)` — disable a custom slug without touching the parent link.
- `enableSlug(linkId, slug)` — re-enable a disabled custom slug.
- `removeSlug(linkId, slug)` — permanently remove a zero-click custom slug.

### Type additions

- `Link.created_by` — identity (email or "anonymous") that created the link.
- `Slug.is_primary` — whether the slug is the primary redirect target.
- `Slug.disabled_at` — Unix timestamp when the slug was disabled, or null if active.

## 0.3.0

### Breaking

- `addVanitySlug` renamed to `addCustomSlug`. Update any call sites.
- `Slug.is_vanity` renamed to `Slug.is_custom`.
- `CreateLinkOptions.vanity_slug` renamed to `CreateLinkOptions.custom_slug`.

### New methods

- `getLinkBySlug(slug)` — fetch a link by its short URL slug.
- `getLinkQR(linkId, slug?)` — fetch the QR code SVG for a link as a string.

### Type additions

- `Link.created_via` field added.
- `ClickStats.channels` breakdown added.

### Other

- `X-Client: sdk` request header sent on every request.

## 0.2.5

- Rewrote README with clearer quick start, concrete method descriptions, and runtime compatibility note (Node.js, Deno, Bun, browser)
- Expanded npm keywords for better discoverability: `link-shortener`, `short-url`, `shorten-url`, `click-analytics`, `custom-slug`

## 0.2.4

- Config fix

## 0.2.2

- Removed unreachable admin client and internal entry point (dead code)
- Removed unused admin types: `DashboardStats`, `ApiKey`, `CreatedApiKey`, `Settings`, `CreateApiKeyOptions`

## 0.2.1

- Updating documentation.

## 0.2.0

- Added API key management methods to the SDK client.
- Added strict typed request and response models for settings, health, links, slugs, and analytics.
- Improved error handling with structured API error parsing.
