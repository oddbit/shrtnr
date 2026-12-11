# @oddbit/shrtnr

TypeScript SDK for [shrtnr](https://oddb.it/shrtnr-website-npm), a self-hosted URL shortener on Cloudflare Workers. Create short links, manage slugs, and read click analytics.

[![npm](https://img.shields.io/npm/v/@oddbit/shrtnr)](https://www.npmjs.com/package/@oddbit/shrtnr)
[![license](https://img.shields.io/npm/l/@oddbit/shrtnr)](https://www.apache.org/licenses/LICENSE-2.0)

## Install

```bash
npm install @oddbit/shrtnr
# or
yarn add @oddbit/shrtnr
```

## Quick start

```ts
import { ShrtnrClient } from "@oddbit/shrtnr";

const client = new ShrtnrClient({
  baseUrl: "https://your-shrtnr.example.com",
  apiKey: "sk_your_api_key",
});

const link = await client.links.create({ url: "https://example.com/very-long-path" });
console.log(link.slugs[0].slug); // "a3x9"
```

## Configuration

```ts
new ShrtnrClient({
  baseUrl: "https://your-shrtnr.example.com", // required
  apiKey: "sk_...",                            // required; from the admin dashboard
  fetch: customFetch,                          // optional; inject a custom HTTP client
})
```

Pass `fetch` for test mocks or custom TLS.

## Resources

### Links (`client.links`)

| Method | Description |
|---|---|
| `get(id, {range?})` | Get a link with click count |
| `list({owner?, range?})` | List all links |
| `create({url, label?, slugLength?, expiresAt?, allowDuplicate?})` | Create a short link |
| `update(id, {url?, label?, expiresAt?})` | Update URL, label, or expiry |
| `disable(id)` | Stop redirecting |
| `enable(id)` | Resume redirecting |
| `delete(id)` | Permanently delete |
| `analytics(id, {range?})` | Click breakdown by country, device, referrer, etc. |
| `breakdown(id, {dimension, range?, offset?, limit?})` | Page through the countries, sources (referrers) or domains (referrer_hosts) breakdown |
| `timeline(id, {range?})` | Click counts bucketed over time |
| `qr(id, {slug?, size?})` | QR code as SVG string |
| `bundles(id)` | Bundles this link belongs to |

```ts
// Shorten a URL
const link = await client.links.create({ url: "https://example.com", label: "Landing page" });

// Get a 7-day click count
const fresh = await client.links.get(link.id, { range: "7d" });

// Full analytics for the last 30 days
const stats = await client.links.analytics(link.id, { range: "30d" });
console.log(stats.totalClicks, stats.countries, stats.browsers);
```

### Slugs (`client.slugs`)

| Method | Description |
|---|---|
| `lookup(slug)` | Find a link by slug |
| `add(linkId, slug)` | Add a custom slug |
| `disable(linkId, slug)` | Disable a slug |
| `enable(linkId, slug)` | Re-enable a slug |
| `remove(linkId, slug)` | Remove a slug |

```ts
// Add a campaign slug then disable it when the campaign ends
await client.slugs.add(link.id, "spring-sale");
await client.slugs.disable(link.id, "spring-sale");

// Look up a link by its slug
const found = await client.slugs.lookup("spring-sale");
```

### Bundles (`client.bundles`)

Groups of related links with combined analytics.

| Method | Description |
|---|---|
| `get(id, {range?})` | Get a bundle with click summary |
| `list({archived?, range?})` | List bundles |
| `create({name, description?, icon?, accent?})` | Create a bundle |
| `update(id, {name?, description?, icon?, accent?})` | Update metadata |
| `delete(id)` | Permanently delete |
| `archive(id)` | Hide from default listing |
| `unarchive(id)` | Restore an archived bundle |
| `analytics(id, {range?})` | Combined click analytics |
| `breakdown(id, {dimension, range?, offset?, limit?})` | Page through the countries, sources (referrers) or domains (referrer_hosts) breakdown |
| `links(id)` | List links in the bundle |
| `addLink(id, linkId)` | Add a link |
| `removeLink(id, linkId)` | Remove a link |

```ts
// Create a bundle and add links to it
const bundle = await client.bundles.create({ name: "Spring 2026", accent: "green" });
await client.bundles.addLink(bundle.id, linkA.id);
await client.bundles.addLink(bundle.id, linkB.id);

// Combined analytics for the last 7 days
const stats = await client.bundles.analytics(bundle.id, { range: "7d" });
console.log(stats.totalClicks);
```

### Config (`client.config`)

Deployment settings a client needs to build short URLs.

| Method | Description |
|---|---|
| `get()` | Origin short URLs are handed out on |

```ts
// Matches the copy button and QR code: primary slug, else first custom, else generated.
// link.shortOrigin works on deployments that predate config.get().
const primary =
  link.slugs.find((s) => s.isPrimary) ?? link.slugs.find((s) => s.isCustom) ?? link.slugs[0];
const shortUrl = `${link.shortOrigin}/${primary.slug}`;
```

## Models

Model fields use camelCase. The SDK converts the snake_case wire JSON.

Every `Link` carries `shortOrigin`: the origin this deployment hands short URLs out on. It is the deployment's `SHORT_ORIGIN` when set, otherwise the request origin. `client.config.get()` returns the same value. Build short URLs as `${shortOrigin}/${slug}` so they match the copy button, the QR code and the redirects. Deployments older than the field omit it, so the SDK fills in the origin of `baseUrl`.

A link is off while `disabledAt` is set or once `expiresAt` has passed. `links.disable()` and `links.enable()` leave a future `expiresAt` as set; `enable()` clears one that has passed. Deployments older than `disabledAt` omit it and record a disable in `expiresAt`, so the SDK reads it as `null`.

Key types exported from `@oddbit/shrtnr`:

- `Link`, `Slug`, `Bundle`, `BundleWithSummary`, `BundleTopLink`, `Config`
- `ClickStats`, `TimelineData`, `TimelineBucket`, `NameCount`
- `DateCount`, `SlugCount`
- `DeletedResult`, `AddedResult`, `RemovedResult`
- `TimelineRange` (`"24h" | "7d" | "30d" | "90d" | "1y" | "all"`)
- `BundleAccent` (`"orange" | "red" | "green" | "blue" | "purple"`)
- `BreakdownDimension`, `BreakdownPage`
- Request body types: `CreateLinkBody`, `UpdateLinkBody`, `AddSlugBody`, `CreateBundleBody`, `UpdateBundleBody`

## Errors

Any 4xx/5xx response or network failure throws `ShrtnrError`. A network failure carries `status: 0`.

```ts
import { ShrtnrError } from "@oddbit/shrtnr";

try {
  await client.links.get(99999);
} catch (err) {
  if (err instanceof ShrtnrError) {
    console.error(err.status);        // 404
    console.error(err.serverMessage); // "not found"
    console.error(err.message);       // "shrtnr API error (HTTP 404): not found"
  }
}
```

## See also

- API docs: `/_/api/docs` on your shrtnr deployment
- OpenAPI spec: `/_/api/openapi.json`
- Source: [github.com/oddbit/shrtnr](https://github.com/oddbit/shrtnr)

## Attribution

`@oddbit/shrtnr` is developed and maintained by **[Oddbit](https://oddb.it/website)**.

- Source repository: <https://github.com/oddbit/shrtnr>
- License: [Apache License 2.0](LICENSE)
- Attribution notices: [NOTICE](NOTICE)
- Name and logo usage: [Trademark Policy](TRADEMARK_POLICY.md)

If you publish a fork or derivative work, retain the license and notice files,
preserve applicable copyright and attribution notices, and clearly indicate
that your version has been modified.
