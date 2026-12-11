# shrtnr

Python SDK for [shrtnr](https://oddb.it/shrtnr-website-pypi), a self-hosted URL shortener on Cloudflare Workers. Create short links, manage slugs, and read click analytics.

[![PyPI](https://img.shields.io/pypi/v/shrtnr)](https://pypi.org/project/shrtnr/)
[![license](https://img.shields.io/pypi/l/shrtnr)](https://www.apache.org/licenses/LICENSE-2.0)

## Install

```bash
pip install shrtnr
```

## Quick start

```python
from shrtnr import Shrtnr

client = Shrtnr(base_url="https://your-shrtnr.example.com", api_key="sk_your_api_key")

link = client.links.create(url="https://example.com/very-long-path")
print(link.slugs[0].slug)  # "a3x9"
```

Async:

```python
import asyncio
from shrtnr import AsyncShrtnr

async def main():
    async with AsyncShrtnr(base_url="https://your-shrtnr.example.com", api_key="sk_...") as client:
        link = await client.links.create(url="https://example.com")
        print(link.id)

asyncio.run(main())
```

## Configuration

```python
Shrtnr(
    base_url="https://your-shrtnr.example.com",  # required
    api_key="sk_...",                             # required; from the admin dashboard
    timeout=30.0,                                 # optional; seconds (default: 30)
    http_client=custom_httpx_client,              # optional; inject a custom httpx.Client
)
```

`AsyncShrtnr` takes the same parameters, with an `httpx.AsyncClient` for `http_client`. Both classes work as context managers:

```python
with Shrtnr(base_url="...", api_key="sk_...") as client:
    links = client.links.list()
```

## Resources

### Links (`client.links`)

| Method | Description |
|---|---|
| `get(id, *, range=None)` | Get a link with click count |
| `list(*, owner=None, range=None)` | List all links |
| `create(*, url, label=None, slug_length=None, expires_at=None, allow_duplicate=None)` | Create a short link |
| `update(id, *, url=None, label=UNSET, expires_at=UNSET)` | Update URL, label, or expiry. Omit a field to leave it unchanged; pass `None` to clear it |
| `disable(id)` | Stop redirecting |
| `enable(id)` | Resume redirecting |
| `delete(id)` | Permanently delete |
| `analytics(id, *, range=None)` | Click breakdown by country, device, referrer, etc. |
| `breakdown(id, *, dimension, range=None, offset=None, limit=None)` | Page through the countries, sources (referrers) or domains (referrer_hosts) breakdown |
| `timeline(id, *, range=None)` | Click counts bucketed over time |
| `qr(id, *, slug=None, size=None)` | QR code as SVG string |
| `bundles(id)` | Bundles this link belongs to |

```python
# Shorten a URL
link = client.links.create(url="https://example.com", label="Landing page")

# Get a 7-day click count
fresh = client.links.get(link.id, range="7d")

# Full analytics for the last 30 days
stats = client.links.analytics(link.id, range="30d")
print(stats.total_clicks, stats.countries, stats.browsers)
```

### Slugs (`client.slugs`)

| Method | Description |
|---|---|
| `lookup(slug)` | Find a link by slug |
| `add(link_id, slug)` | Add a custom slug |
| `disable(link_id, slug)` | Disable a slug |
| `enable(link_id, slug)` | Re-enable a slug |
| `remove(link_id, slug)` | Remove a slug |

```python
# Add a campaign slug then disable it when the campaign ends
client.slugs.add(link.id, "spring-sale")
client.slugs.disable(link.id, "spring-sale")

# Look up a link by its slug
found = client.slugs.lookup("spring-sale")
```

### Bundles (`client.bundles`)

Groups of related links with combined analytics.

| Method | Description |
|---|---|
| `get(id, *, range=None)` | Get a bundle with click summary |
| `list(*, archived=None, range=None)` | List bundles |
| `create(*, name, description=None, icon=None, accent=None)` | Create a bundle |
| `update(id, *, name=None, description=UNSET, icon=UNSET, accent=None)` | Update metadata. Omit a field to leave it unchanged; pass `None` to clear `description` or `icon` |
| `delete(id)` | Permanently delete |
| `archive(id)` | Hide from default listing |
| `unarchive(id)` | Restore an archived bundle |
| `analytics(id, *, range=None)` | Combined click analytics |
| `breakdown(id, *, dimension, range=None, offset=None, limit=None)` | Page through the countries, sources (referrers) or domains (referrer_hosts) breakdown |
| `links(id)` | List links in the bundle |
| `add_link(id, link_id)` | Add a link |
| `remove_link(id, link_id)` | Remove a link |

```python
# Create a bundle and add links to it
bundle = client.bundles.create(name="Spring 2026", accent="green")
client.bundles.add_link(bundle.id, link_a.id)
client.bundles.add_link(bundle.id, link_b.id)

# Combined analytics for the last 7 days
stats = client.bundles.analytics(bundle.id, range="7d")
print(stats.total_clicks)
```

### Config (`client.config`)

Deployment settings a client needs to build short URLs.

| Method | Description |
|---|---|
| `get()` | Origin short URLs are handed out on |

```python
# Matches the copy button and QR code: primary slug, else first custom, else generated.
# link.short_origin works on deployments that predate config.get().
primary = (
    next((s for s in link.slugs if s.is_primary), None)
    or next((s for s in link.slugs if s.is_custom), None)
    or link.slugs[0]
)
short_url = f"{link.short_origin}/{primary.slug}"
```

## Models

Model fields use snake_case, matching the wire format. Types are frozen dataclasses.

Every `Link` carries `short_origin`: the origin this deployment hands short URLs out on. It is the deployment's `SHORT_ORIGIN` when set, otherwise the request origin. `client.config.get()` returns the same value. Build short URLs as `f"{short_origin}/{slug}"` so they match the copy button, the QR code and the redirects. Deployments older than the field omit it, so the SDK fills in the origin of `base_url`.

A link is off while `disabled_at` is set or once `expires_at` has passed. `links.disable()` and `links.enable()` leave a future `expires_at` as set; `enable()` clears one that has passed. Deployments older than `disabled_at` omit it and record a disable in `expires_at`, so the SDK reads it as `None`.

Key types exported from `shrtnr`:

- `Link`, `Slug`, `Bundle`, `BundleWithSummary`, `BundleTopLink`
- `Config`
- `ClickStats`, `TimelineData`, `TimelineBucket`, `NameCount`, `TimelineSummary`
- `DateCount`, `SlugCount`
- `DeletedResult`, `AddedResult`, `RemovedResult`
- `TimelineRange` (`Literal["24h", "7d", "30d", "90d", "1y", "all"]`)
- `BreakdownDimension`, `BreakdownPage`
- `BundleAccent` (`Literal["orange", "red", "green", "blue", "purple"]`)

## Errors

Any 4xx/5xx response or network failure raises `ShrtnrError`. A network failure carries `status=0`.

```python
from shrtnr import ShrtnrError

try:
    client.links.get(99999)
except ShrtnrError as err:
    print(err.status)         # 404
    print(err.server_message) # "not found"
    print(str(err))           # "shrtnr API error (HTTP 404): not found"
```

## See also

- API docs: `/_/api/docs` on your shrtnr deployment
- OpenAPI spec: `/_/api/openapi.json`
- Source: [github.com/oddbit/shrtnr](https://github.com/oddbit/shrtnr)

## Attribution

`shrtnr` is developed and maintained by **[Oddbit](https://oddb.it/website)**.

- Source repository: <https://github.com/oddbit/shrtnr>
- License: [Apache License 2.0](LICENSE)
- Attribution notices: [NOTICE](NOTICE)
- Name and logo usage: [Trademark Policy](TRADEMARK_POLICY.md)

If you publish a fork or derivative work, retain the license and notice files,
preserve applicable copyright and attribution notices, and clearly indicate
that your version has been modified.
