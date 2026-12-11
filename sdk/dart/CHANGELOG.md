# Changelog

## 2.4.0 (2026-12-11)

Links tell disabled apart from expired.

- **`Link.disabledAt`** carries the second the owner disabled the link, or `null` while it is enabled. `expiresAt` keeps the expiry the owner set: disable and enable leave a future one alone, and enable clears one that has passed. A link is off while `disabledAt` is set or once `expiresAt` has passed. It needs app 0.45.0 or later. `copyWith` carries it.
- **Older deployments still work.** A Worker that predates the field answers without it and records a disable in `expiresAt`. Every method that returns a link then reads `disabledAt` as `null`. The TypeScript and Python SDKs behave the same in 1.4.0.
- Records the spec hash for app 0.45.0.

## 2.3.1 (2026-11-24)

A safety fix on the slug methods. No public surface changes.

- **A slug of `''`, `'.'` or `'..'` is refused before any request.** The slug goes into the request path, and the URI parser collapses a dot segment: `slugs.disable(5, '..')` reached `/links/5/disable` and disabled the whole link. `slugs.lookup`, `disable`, `enable` and `remove` now throw `ShrtnrError` with status 404, the answer the server gives any slug that fails its pattern. The TypeScript and Python SDKs behave the same in 1.3.1.
- Records the spec hash for app 0.43.2.

## 2.3.0 (2026-10-20)

Clients can build the same short URLs the admin hands out.

- **`Link.shortOrigin`** carries the origin the deployment hands short URLs out on: its `SHORT_ORIGIN` when set, otherwise the request origin. Build a short URL as `'${link.shortOrigin}/$slug'`.
- **`client.config.get()`** returns that origin on its own as a `Config`, for a client that holds no link. It needs app 0.43.0 or later.
- **Older deployments still work.** A Worker that predates the field answers without it, and every method that returns a link fills in the origin of the client's `baseUrl`. An empty value counts as missing. The TypeScript and Python SDKs behave the same in 1.3.0.
- `Link.shortOrigin` defaults to `''` in the constructor, so code that builds a `Link` by hand keeps working.
- Records the spec hash for app 0.43.0.

## 2.2.1 (2026-09-22)

Error-handling fixes on the transport. No public surface changes.

- **A 2xx body of the wrong JSON container throws `ShrtnrError`.** Each call now tells `requestJson` which container it can consume, a single resource or a list. `[]` on `links.get()` used to fail on the resource method's `as Map<String, dynamic>` cast as a raw type error; `{}` on `links.list()` failed the same way on `as List`. The TypeScript and Python SDKs carry the same check in 1.2.1.
- **A bare JSON scalar on a 2xx body throws `ShrtnrError`.** `null`, a number, a string or a bool passed `jsonDecode` unchanged and failed on the resource method's `json!` as a null-check error, or on the cast as a type error, instead of the documented error.
- **A 204 throws `ShrtnrError` instead of returning null.** 2.1.2 kept null for a 204. No method can consume one, since every JSON call feeds a model or a list, so the transport treats it as an empty body and throws `Empty response body` with the response status.
- **A malformed base URL throws `ShrtnrError(0, ...)`.** `Uri.parse` and request construction failed on an unparsable host or port before any I/O and escaped as a raw exception, outside the documented "network failures throw `ShrtnrError(status: 0)`" guarantee. Matches the Python SDK.
- Records the spec hash for app 0.40.0. Paths and schemas are unchanged; only `info.version` moved.

## 2.2.0 (2026-09-10)

Restores a request header the 1.0 rewrite dropped. No public surface changes.

- **`X-Client: sdk` is sent again on every request.** The API reads this header to record how a link or bundle was created, setting `created_via` to `sdk` when it is present and `api` otherwise. 1.0 removed it deliberately, as this changelog records, which left every link and bundle created through this SDK recording as `api` while the admin detail pages showed that value as if it were meaningful. Both `requestJson` and `requestText` carry it, so attribution does not depend on the response type. Callers who read `createdVia` should expect `sdk` again for their own writes. The test asserting the header's absence is replaced by two asserting its presence, on the JSON path and the SVG text path.
- Documentation: the README's `Key types` list names `BreakdownPage`, which the TypeScript and Python READMEs already carried.
- Records the spec hash for app 0.39.0. Paths and schemas are unchanged; only `info.version` moved. The TypeScript and Python SDKs ship the same header restoration in 1.2.0.

## 2.1.3 (2026-08-27)

Spec hash refresh. No code changes and no public surface changes.

- Records the spec hash for app 0.38.0. Paths and schemas are unchanged; only `info.version` moved. The TypeScript and Python SDKs ship their own fixes in 1.1.4 and 1.1.3 alongside it.

## 2.1.2 (2026-08-10)

Error-handling fixes. No public surface changes.

- A connection reset partway through a response body throws `ShrtnrError` with status 0. `send()` yields only headers and status; `http.Response.fromStream` reads the body afterward, so a mid-transfer drop surfaced as a raw stream error at that second call and escaped the documented "network failures throw `ShrtnrError(status: 0)`" guarantee. Both `requestJson` and `requestText` wrap the read.
- An empty body served with a non-204 2xx throws `ShrtnrError(statusCode, 'Empty response body')`, joining the adjacent guard that already rejects a non-JSON 2xx body. Nothing on the wire separates "no content by design" from a proxy that stripped the body off a 200, and every resource method follows the call with `json!`, so the truncated case reported "Null check operator used on a null value" and skipped `on ShrtnrError` handlers. A 204 still returns null. The Python SDK carries the same fix in 1.1.2.
- Records the spec hash for app 0.37.1. Paths and schemas are unchanged; only `info.version` moved.

## 2.1.1 (2026-07-28)

Error-handling and deserialization fixes. No public surface changes.

- A 2xx response whose body is not valid JSON now throws `ShrtnrError(statusCode, 'Invalid JSON response: ...')`. Previously `jsonDecode` threw a `FormatException` past the SDK's error type, so an HTML error page or a truncated body served with a 200 skipped `on ShrtnrError` handlers.
- `Bundle.fromJson` and `BundleWithSummary.fromJson` tolerate an absent or null `accent` and fall back to `BundleAccent.orange`. The unconditional `as String` cast threw a `TypeError` on any payload that omitted the field.
- `BundleArchivedFilter` doc comments describe what the server actually returns. `trueValue` and `activeOnly` both return archived bundles only, and `all` returns archived alongside active. The comments previously described `trueValue` and `all` the other way around. `activeOnly` is misnamed for what it does; the rename waits for the next major version, since the wire value is correct.
- README corrections: the `update()` rows show the current object-taking signature, the examples pass `TimelineRange` and `BundleAccent` values instead of raw strings, and the type list names `DateCount` and `SlugCount` and the four exported enums.
- The `meta` constraint moves to `^1.19.0`. `http` stays at `^1.6.0`.

## 2.1.0

Add `links.breakdown` and `bundles.breakdown` for paging through the countries, sources and domains analytics panels (offset/limit, returns items + total).

## 2.0.0 (2026-05-07)

**Breaking change to `update()` methods.** `LinksResource.update` and `BundlesResource.update` now take a `Link` / `Bundle` object instead of an id with optional named parameters. To edit a record, call `copyWith` on the value returned by `get()` (or any other read), then pass it to `update()`.

```dart
// 1.x
await client.links.update(42, label: null);

// 2.0
final link = await client.links.get(42);
await client.links.update(link.copyWith(label: null));
```

`Link`, `Bundle`, and `BundleWithSummary` now expose a `copyWith` method. Pass `null` to a nullable field to clear it; omit the parameter to preserve the current value. The disambiguation between "omit" and "explicit null" is encapsulated in `copyWith` via a private sentinel, so callers never see it. `update()` always sends the full writable payload, which sidesteps the omit-vs-clear ambiguity at the wire level.

The Python and TypeScript SDKs keep their existing partial-update shapes; each language implements the same set/clear/omit feature in its own idiom.

## 1.0.1 (2026-04-30)

Packaging and documentation only. No public surface changes.

- Ship `LICENSE`, `NOTICE`, and `TRADEMARK_POLICY.md` in the package alongside the source. The `LICENSE` file now carries the standard Apache-2.0 text, replacing an earlier shorter placeholder; `NOTICE` records third-party attributions and `TRADEMARK_POLICY.md` covers Oddbit's trademark policy.
- README polish: dropped the "Migrating from 0.x" section and replaced "License" with an "Attribution" section that points at the same files.

## 1.0.0 (2026-04-29)

Ground-up rewrite derived from the OpenAPI spec. This is a deliberate breaking release.

### Breaking changes

**Resource-grouped client.** All methods now live under `client.links`, `client.slugs`, or
`client.bundles`. Flat methods on the top-level client are gone.

```dart
// 0.x
await client.createLink(CreateLinkOptions(url: '...'));
await client.archiveBundle(42);

// 1.0
await client.links.create(url: '...');
await client.bundles.archive(42);
```

**Constructor shape.** The nested `auth: ApiKeyAuth(apiKey: ...)` parameter is replaced by a
flat `apiKey` string.

```dart
// 0.x
ShrtnrClient(baseUrl: '...', auth: ApiKeyAuth(apiKey: 'sk_...'))

// 1.0
ShrtnrClient(baseUrl: '...', apiKey: 'sk_...')
```

**`ShrtnrError` replaces `ShrtnrException`.** The old `body` and `statusCode` fields are gone.
Use `status` and `serverMessage`.

```dart
// 0.x
e.statusCode; e.body;

// 1.0
e.status; e.serverMessage;
```

**Result types.** `delete`, `addLink`, and `removeLink` return typed objects instead of `bool`.

```dart
// 0.x
if (await client.deleteLink(id)) { ... }

// 1.0
final result = await client.links.delete(id);
if (result.deleted) { ... }
```

**Timestamp fields changed.** `createdAt`, `expiresAt`, `disabledAt`, `archivedAt`,
`createdAt`, `updatedAt` are now plain `int` Unix seconds rather than `DateTime`. This matches
the wire format exactly and removes the timezone handling from the SDK.

**`ClickStats` expanded.** New fields from the spec: `referrerHosts`, `linkModes`, `channels`,
`numCountries`, `numReferrers`, `numReferrerHosts`, `numOs`, `numBrowsers`.

**`Link` gains `deltaPct?`:** click count change percentage versus the previous period.

**`BundleWithSummary` is flat.** Fields are directly on the object (it extends `Bundle`) instead
of nested under a `bundle` attribute.

**`bundles.list` `archived` parameter** is now the raw spec enum string (`"all"`, `"only"`,
`"1"`, `"true"`) instead of a `bool`.

**`TimelineData.summary` field names changed.** `last_24h` / `last_7d` style map keys now
surface as camelCase fields (`last24h`, `last7d`, `last30d`, `last90d`, `last1y`) on a typed
`TimelineSummary` object.

**`health()` removed.** The `/_/health` endpoint is outside the public API spec.

**`X-Client: sdk` header removed.** The 1.0 HTTP layer sends only `Authorization: Bearer ...`.

**`ApiKeyAuth`, `ShrtnrAuth`, and `ShrtnrBaseClient` are no longer exported.** They are internal
implementation details.

### New surface

- `client.links`: `get`, `list`, `create`, `update`, `disable`, `enable`, `delete`,
  `analytics`, `timeline`, `qr`, `bundles`
- `client.slugs`: `lookup`, `add`, `disable`, `enable`, `remove`
- `client.bundles`: `get`, `list`, `create`, `update`, `delete`, `archive`, `unarchive`,
  `analytics`, `links`, `addLink`, `removeLink`

See the README for the full method table and migration guide.

### 1.0 post-release fixes (SDK review)

**`BundleAccent` is now a real enum** (was `String`). `Bundle.accent` and
`BundleWithSummary.accent` are typed `BundleAccent`. Pass `BundleAccent.orange` (etc.)
instead of a raw string. The enum carries a `wireValue` getter for the string form.

**`TimelineRange` is now a real enum** (was `String?`). All `range` parameters across
`links`, `bundles`, and the returned `TimelineData.range` field use `TimelineRange`.
Wire values map via `wireValue`: `TimelineRange.last7d.wireValue == "7d"`.

**`BundleArchivedFilter` is now a real enum** (was `String?`). Pass
`BundleArchivedFilter.all`, `.trueValue`, or `.activeOnly` to `bundles.list`.
The wire value `"1"` (numeric alias for `"true"`) is not exposed as a separate member;
use `trueValue` for both.

**`Bundle.accent` is now required at parse time.** A server response that omits `accent`
throws immediately rather than silently defaulting to `"orange"`.

**`DateClickCount` renamed to `DateCount`, `SlugClickCount` renamed to `SlugCount`**
to match the canonical names used by the Python and TypeScript SDKs.

---

## 0.3.0

- `getLinkAnalytics(linkId, {range})` accepts an optional `TimelineRange` keyword. Defaults to all-time when omitted. Use the parameter to scope a query to `'7d'`, `'30d'`, or any other supported window in the same call.
- `getBundleAnalytics(id, {range})` default changed from `'30d'` to `'all'` so it matches `getLinkAnalytics` and returns lifetime stats out of the box. Pass `range: '30d'` if you depended on the previous default.
- Both methods continue to return raw click counts. The server-side public API does not apply per-identity bot or self-referrer filters, regardless of the API key owner's admin settings, so SDK consumers always get unfiltered data.

## 0.2.2

- `disableSlug`, `enableSlug`, and `removeSlug` now work against bearer-token API keys. Previously these methods called URLs that only existed under `/_/admin/api/*`, so every call returned 404. The server now exposes the matching routes under `/_/api/*` with ownership enforcement (the API key owner acts-as the identity that minted it). No SDK code change was needed.

## 0.2.1

- Document every bundle method in the README with a short description and usage snippet.
- Extend `example/shrtnr_example.dart` to create a bundle, attach the example link, read bundle analytics, and clean up.

## 0.2.0

### New feature: Bundles

Bundles group related links so you can read combined engagement across the whole group. A link can belong to zero or many bundles.

### New methods

- `createBundle(options)`: create a new bundle.
- `listBundles({archived})`: list bundles with summary stats (total clicks, sparkline, top links).
- `getBundle(id)`: fetch a bundle's metadata.
- `updateBundle(id, options)`: rename, re-style, or edit a bundle.
- `deleteBundle(id)`: delete a bundle (member links are preserved).
- `archiveBundle(id)`: archive a bundle so it hides from the default list.
- `unarchiveBundle(id)`: restore a previously archived bundle.
- `getBundleAnalytics(id, {range})`: combined analytics across all links in the bundle.
- `listBundleLinks(id)`: list every link in a bundle.
- `addLinkToBundle(bundleId, linkId)`: attach a link. Idempotent.
- `removeLinkFromBundle(bundleId, linkId)`: detach a link from a bundle.
- `listBundlesForLink(linkId)`: list every bundle a link belongs to.

### Type additions

- `Bundle`, `BundleAccent`, `BundleWithSummary`, `BundleTopLink`, `BundleStats`, `BundleLinkStats`.
- `CreateBundleOptions`, `UpdateBundleOptions` (with `clearDescription` / `clearIcon` flags to match existing Dart nullability conventions).

## 0.1.2

- Add `example/shrtnr_example.dart` demonstrating the SDK end to end, so pub.dev recognizes the package has an example.
- Reformat `LICENSE` using the canonical Apache 2.0 template so pub.dev's license detector identifies it as OSI-approved.

## 0.1.1

- Updating documentation.

## 0.1.0

Initial Dart SDK release. Mirrors the TypeScript SDK's public surface:

- `ShrtnrClient` with link CRUD, custom slug management, click analytics, QR
  code retrieval, and a health endpoint.
- `ShrtnrException` for non-2xx responses, carrying status code, message, and
  raw body.
- `ApiKeyAuth` for Bearer-token authentication.
- Timestamp fields (`createdAt`, `expiresAt`, `disabledAt`, health
  `timestamp`) exposed as `DateTime` in UTC; JSON flag fields (`is_custom`,
  `is_primary`) exposed as `bool`.
