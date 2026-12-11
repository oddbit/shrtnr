# Copyright 2026 Oddbit (https://oddbit.id)
# SPDX-License-Identifier: Apache-2.0

"""Sync client tests for the shrtnr SDK 1.0 surface.

Covers all 27 resource methods plus auth, errors, and URL edge cases.
"""

from __future__ import annotations

import json

import httpx
import pytest
import respx

from shrtnr import Config, Shrtnr, ShrtnrError
from shrtnr.models import Bundle, BundleWithSummary, Link

from .conftest import (
    API_KEY,
    BASE_URL,
    make_breakdown_dict,
    make_bundle_dict,
    make_bundle_with_summary_dict,
    make_click_stats_dict,
    make_config_dict,
    make_link_dict,
    make_slug_dict,
    make_timeline_dict,
)


@pytest.fixture()
def client() -> Shrtnr:
    return Shrtnr(base_url=BASE_URL, api_key=API_KEY)


# ---- Auth ----


@respx.mock
def test_auth_sends_bearer_header(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(200, json=[]))
    client.links.list()
    req = route.calls[0].request
    assert req.headers["Authorization"] == f"Bearer {API_KEY}"


@respx.mock
def test_sends_x_client_header(client: Shrtnr) -> None:
    """The API reads X-Client to set created_via on links and bundles
    (src/api/links.ts, src/api/bundles.ts): "sdk" when present, "api"
    otherwise. The 1.0 rewrite dropped it, so SDK-created records were
    indistinguishable from raw API calls."""
    route = respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(200, json=[]))
    client.links.list()
    assert route.calls[0].request.headers["X-Client"] == "sdk"


@respx.mock
def test_sends_x_client_header_on_write(client: Shrtnr) -> None:
    """Creation is the request that actually feeds created_via, so assert the
    header on the POST path and not only on reads."""
    route = respx.post(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(201, json=make_link_dict(link_id=1)),
    )
    client.links.create(url="https://example.com")
    assert route.calls[0].request.headers["X-Client"] == "sdk"


@respx.mock
def test_sends_x_client_header_on_text_response(client: Shrtnr) -> None:
    """The QR endpoint returns SVG through a separate text path; it carries the
    same header so attribution never depends on the response type."""
    route = respx.get(f"{BASE_URL}/_/api/links/5/qr").mock(
        return_value=httpx.Response(200, text="<svg/>"),
    )
    client.links.qr(5)
    assert route.calls[0].request.headers["X-Client"] == "sdk"


@respx.mock
def test_follows_redirects_on_the_owned_client(client: Shrtnr) -> None:
    # httpx.Client defaults to follow_redirects=False. The TS SDK (fetch,
    # default "follow") and Dart SDK (http.Client, follows by default) both
    # transparently follow a 3xx from the deployment's front door, so the
    # owned httpx client must opt in too or the same base_url behaves
    # differently depending on which SDK made the request.
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(301, headers={"Location": f"{BASE_URL}/_/api/links/"}),
    )
    respx.get(f"{BASE_URL}/_/api/links/").mock(return_value=httpx.Response(200, json=[]))
    assert client.links.list() == []


# ---- Error handling ----


@respx.mock
def test_error_on_404(client: Shrtnr) -> None:
    respx.get(f"{BASE_URL}/_/api/links/999").mock(
        return_value=httpx.Response(404, json={"error": "Link not found"}),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.get(999)
    assert exc_info.value.status == 404
    assert exc_info.value.server_message == "Link not found"


@respx.mock
def test_error_on_401(client: Shrtnr) -> None:
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(401, json={"error": "Unauthorized"}),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.list()
    assert exc_info.value.status == 401


@respx.mock
def test_error_on_400_with_server_message(client: Shrtnr) -> None:
    respx.post(f"{BASE_URL}/_/api/links/1/slugs").mock(
        return_value=httpx.Response(409, json={"error": "Slug already exists"}),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.slugs.add(1, "taken")
    assert exc_info.value.status == 409
    assert exc_info.value.server_message == "Slug already exists"
    assert "409" in str(exc_info.value)


def test_network_error_wraps_as_status_0(client: Shrtnr) -> None:
    with respx.mock:
        respx.get(f"{BASE_URL}/_/api/links").mock(side_effect=httpx.ConnectError("refused"))
        with pytest.raises(ShrtnrError) as exc_info:
            client.links.list()
        assert exc_info.value.status == 0


def test_malformed_base_url_wraps_as_status_0() -> None:
    # httpx.InvalidURL (e.g. a bad port) is raised synchronously from
    # request-building, before any I/O, and is not a subclass of
    # httpx.RequestError. It must still surface as the documented
    # ShrtnrError(status=0, ...), not escape as a raw httpx exception.
    # Closed via `with`, matching the async twin. The module's own client
    # fixture returns without closing, so this file has no teardown habit to
    # follow, but a client built inside a test should still release its pool.
    with Shrtnr(base_url="https://example.com:notaport", api_key=API_KEY) as client:
        with pytest.raises(ShrtnrError) as exc_info:
            client.links.list()
        assert exc_info.value.status == 0


@pytest.mark.parametrize("base_url", ["http://[::1", "https://shrtnr.test:notaport"])
def test_unparseable_base_url_fails_on_the_first_call_not_the_constructor(base_url: str) -> None:
    # urlsplit() raises ValueError for an unclosed IPv6 bracket, and .port
    # raises it for a port that is not a number. Deriving the fallback origin
    # in the constructor let either escape from Shrtnr(...) as a bare
    # ValueError. TypeScript and Dart construct the client and raise their
    # documented error on the first call, and so does this SDK.
    with Shrtnr(base_url=base_url, api_key=API_KEY) as client:
        with pytest.raises(ShrtnrError) as exc_info:
            client.links.list()
        assert exc_info.value.status == 0


# ---- Base URL normalization ----


@respx.mock
def test_base_url_strips_trailing_slash() -> None:
    c = Shrtnr(base_url=f"{BASE_URL}/", api_key=API_KEY)
    route = respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(200, json=[]))
    c.links.list()
    assert route.called


# ---- links.get ----


@respx.mock
def test_links_get(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/3").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=3)),
    )
    link = client.links.get(3)
    assert link.id == 3
    assert route.calls[0].request.method == "GET"


@respx.mock
def test_links_get_with_range(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/3?range=7d").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=3)),
    )
    client.links.get(3, range="7d")
    assert route.called


@respx.mock
def test_links_get_no_range_param_when_none(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/3").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=3)),
    )
    client.links.get(3)
    assert "range" not in str(route.calls[0].request.url)


@respx.mock
def test_links_get_exposes_short_origin(client: Shrtnr) -> None:
    """Every link response carries the origin the deployment hands short URLs
    out on, so a client can build f"{link.short_origin}/{slug}" itself."""
    respx.get(f"{BASE_URL}/_/api/links/3").mock(
        return_value=httpx.Response(
            200, json=make_link_dict(link_id=3, short_origin="https://c.example")
        ),
    )
    link = client.links.get(3)
    assert link.short_origin == "https://c.example"


@respx.mock
def test_links_get_exposes_disabled_at_apart_from_expires_at(client: Shrtnr) -> None:
    """A disabled link keeps the expiry its owner set: the two are separate
    fields."""
    respx.get(f"{BASE_URL}/_/api/links/3").mock(
        return_value=httpx.Response(
            200, json=make_link_dict(link_id=3, expires_at=2_000_000_000, disabled_at=1_700_000_000)
        ),
    )
    link = client.links.get(3)
    assert link.disabled_at == 1_700_000_000
    assert link.expires_at == 2_000_000_000


@respx.mock
def test_links_read_a_missing_disabled_at_as_none(client: Shrtnr) -> None:
    """A deployment older than the field answers without it."""
    legacy = make_link_dict(link_id=3)
    del legacy["disabled_at"]
    respx.get(f"{BASE_URL}/_/api/links/3").mock(return_value=httpx.Response(200, json=legacy))
    assert client.links.get(3).disabled_at is None


@respx.mock
def test_links_list_exposes_short_origin(client: Shrtnr) -> None:
    """One response's links all share the same short_origin."""
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(
            200,
            json=[
                make_link_dict(link_id=1, short_origin="https://c.example"),
                make_link_dict(link_id=2, short_origin="https://c.example"),
            ],
        ),
    )
    links = client.links.list()
    assert [link.short_origin for link in links] == ["https://c.example", "https://c.example"]


@respx.mock
def test_links_fall_back_to_the_base_url_origin_without_short_origin(client: Shrtnr) -> None:
    """A deployment older than the field answers without it. Every call that
    returns a link must still work against it: the SDK can be upgraded before
    the Worker is redeployed. The client's own base URL is the answer such a
    deployment gives anyway."""
    legacy = make_link_dict(link_id=3)
    del legacy["short_origin"]
    respx.get(f"{BASE_URL}/_/api/links/3").mock(return_value=httpx.Response(200, json=legacy))
    respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(200, json=[legacy]))
    respx.get(f"{BASE_URL}/_/api/slugs/auto").mock(return_value=httpx.Response(200, json=legacy))
    respx.get(f"{BASE_URL}/_/api/bundles/42/links").mock(
        return_value=httpx.Response(200, json=[legacy])
    )
    respx.post(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(201, json=legacy))
    respx.put(f"{BASE_URL}/_/api/links/3").mock(return_value=httpx.Response(200, json=legacy))
    respx.post(f"{BASE_URL}/_/api/links/3/disable").mock(
        return_value=httpx.Response(200, json=legacy)
    )
    respx.post(f"{BASE_URL}/_/api/links/3/enable").mock(
        return_value=httpx.Response(200, json=legacy)
    )

    assert client.links.get(3).short_origin == BASE_URL
    assert [link.short_origin for link in client.links.list()] == [BASE_URL]
    assert client.slugs.lookup("auto").short_origin == BASE_URL
    assert [link.short_origin for link in client.bundles.links(42)] == [BASE_URL]
    assert client.links.create(url="https://example.com").short_origin == BASE_URL
    assert client.links.update(3, label="x").short_origin == BASE_URL
    assert client.links.disable(3).short_origin == BASE_URL
    assert client.links.enable(3).short_origin == BASE_URL


@respx.mock
def test_links_fallback_treats_an_empty_short_origin_as_missing(client: Shrtnr) -> None:
    respx.get(f"{BASE_URL}/_/api/links/3").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=3, short_origin=""))
    )
    assert client.links.get(3).short_origin == BASE_URL


@respx.mock
def test_links_fallback_is_the_origin_without_path_or_trailing_slash() -> None:
    legacy = make_link_dict(link_id=3)
    del legacy["short_origin"]
    respx.get(f"{BASE_URL}/_/api/links/3").mock(return_value=httpx.Response(200, json=legacy))
    with Shrtnr(base_url=f"{BASE_URL}/", api_key=API_KEY) as c:
        assert c.links.get(3).short_origin == BASE_URL


@respx.mock
def test_links_fallback_drops_credentials_from_the_base_url() -> None:
    legacy = make_link_dict(link_id=3)
    del legacy["short_origin"]
    respx.get(f"{BASE_URL}/_/api/links/3").mock(return_value=httpx.Response(200, json=legacy))
    with Shrtnr(base_url="https://user:secret@shrtnr.test", api_key=API_KEY) as c:
        assert c.links.get(3).short_origin == BASE_URL


@respx.mock
@pytest.mark.parametrize(
    ("base_url", "origin"),
    [
        ("https://Shrtnr.TEST:443", "https://shrtnr.test"),
        ("HTTP://shrtnr.test:80/api", "http://shrtnr.test"),
        ("http://shrtnr.test:8787", "http://shrtnr.test:8787"),
        ("http://[::1]:8787", "http://[::1]:8787"),
    ],
)
def test_links_fallback_matches_the_url_origin_the_server_and_other_sdks_use(
    base_url: str, origin: str
) -> None:
    # The server builds the origin with URL.origin, and the TypeScript and
    # Dart SDKs use URL.origin and Uri.origin: the host lowercased, a default
    # port dropped. This SDK has to hand out the same string.
    legacy = make_link_dict(link_id=3)
    del legacy["short_origin"]
    respx.get(url__regex=r".*/_/api/links/3$").mock(return_value=httpx.Response(200, json=legacy))
    with Shrtnr(base_url=base_url, api_key=API_KEY) as c:
        assert c.links.get(3).short_origin == origin


def test_link_constructor_does_not_require_short_origin() -> None:
    """Code and test fakes that build a Link by hand predate the field. Adding
    it must not break them, positional delta_pct included."""
    link = Link(3, "https://example.com", None, 0, None, None, "o@example.com", [], 0, 1.5)
    assert link.delta_pct == 1.5
    assert link.short_origin == ""


# ---- links.list ----


@respx.mock
def test_links_list(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(200, json=[make_link_dict()]),
    )
    links = client.links.list()
    assert len(links) == 1
    assert route.called


@respx.mock
def test_links_list_with_owner_and_range(client: Shrtnr) -> None:
    route = respx.get(
        url__regex=rf"^{BASE_URL}/_/api/links\?",
    ).mock(return_value=httpx.Response(200, json=[]))
    client.links.list(owner="user@example.com", range="30d")
    url = str(route.calls[0].request.url)
    assert "owner=user%40example.com" in url
    assert "range=30d" in url


# ---- links.create ----


@respx.mock
def test_links_create(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(201, json=make_link_dict(url="https://example.com", label="L")),
    )
    client.links.create(url="https://example.com", label="L")
    body = json.loads(route.calls[0].request.content)
    assert body["url"] == "https://example.com"
    assert body["label"] == "L"


# ---- links.update ----


@respx.mock
def test_links_update(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/links/1").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.update(1, url="https://new.com")
    body = json.loads(route.calls[0].request.content)
    assert body == {"url": "https://new.com"}


@respx.mock
def test_links_update_clears_label_with_none(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/links/1").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.update(1, label=None)
    body = json.loads(route.calls[0].request.content)
    assert "label" in body
    assert body["label"] is None


@respx.mock
def test_links_update_omits_label_when_not_provided(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/links/1").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.update(1, url="https://new.com")
    body = json.loads(route.calls[0].request.content)
    assert "label" not in body


@respx.mock
def test_links_update_clears_expires_at_with_none(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/links/1").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.update(1, expires_at=None)
    body = json.loads(route.calls[0].request.content)
    assert "expires_at" in body
    assert body["expires_at"] is None


# ---- links.disable ----


@respx.mock
def test_links_disable(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links/1/disable").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.disable(1)
    assert route.calls[0].request.method == "POST"


# ---- links.enable ----


@respx.mock
def test_links_enable(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links/1/enable").mock(
        return_value=httpx.Response(200, json=make_link_dict(link_id=1)),
    )
    client.links.enable(1)
    assert route.calls[0].request.method == "POST"


# ---- links.delete ----


@respx.mock
def test_links_delete(client: Shrtnr) -> None:
    route = respx.delete(f"{BASE_URL}/_/api/links/1").mock(
        return_value=httpx.Response(200, json={"deleted": True}),
    )
    result = client.links.delete(1)
    assert result.deleted is True
    assert route.calls[0].request.method == "DELETE"


# ---- links.analytics ----


@respx.mock
def test_links_analytics(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/analytics").mock(
        return_value=httpx.Response(200, json=make_click_stats_dict(total_clicks=42)),
    )
    stats = client.links.analytics(5)
    assert stats.total_clicks == 42
    assert route.called


@respx.mock
def test_links_analytics_with_range(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/analytics?range=7d").mock(
        return_value=httpx.Response(200, json=make_click_stats_dict()),
    )
    client.links.analytics(5, range="7d")
    assert route.called


# ---- links.breakdown ----


@respx.mock
def test_links_breakdown(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/breakdown?dimension=countries").mock(
        return_value=httpx.Response(200, json=make_breakdown_dict()),
    )
    page = client.links.breakdown(5, dimension="countries")
    assert page.total == 42
    assert page.items[0].name == "US"
    assert route.called


@respx.mock
def test_links_breakdown_with_range_offset_limit(client: Shrtnr) -> None:
    route = respx.get(
        f"{BASE_URL}/_/api/links/5/breakdown?dimension=referrers&range=7d&offset=10&limit=25"
    ).mock(return_value=httpx.Response(200, json=make_breakdown_dict()))
    client.links.breakdown(5, dimension="referrers", range="7d", offset=10, limit=25)
    assert route.called


# ---- links.timeline ----


@respx.mock
def test_links_timeline(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/timeline").mock(
        return_value=httpx.Response(200, json=make_timeline_dict(range="7d")),
    )
    td = client.links.timeline(5)
    assert td.range == "7d"
    assert route.called


@respx.mock
def test_links_timeline_with_range(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/timeline?range=30d").mock(
        return_value=httpx.Response(200, json=make_timeline_dict(range="30d")),
    )
    client.links.timeline(5, range="30d")
    assert route.called


# ---- links.qr ----


@respx.mock
def test_links_qr(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/5/qr").mock(
        return_value=httpx.Response(
            200,
            text="<svg xmlns='http://www.w3.org/2000/svg'></svg>",
            headers={"Content-Type": "image/svg+xml"},
        ),
    )
    svg = client.links.qr(5)
    assert svg.startswith("<svg")
    assert route.called


@respx.mock
def test_links_qr_with_slug_and_size(client: Shrtnr) -> None:
    route = respx.get(url__regex=rf"^{BASE_URL}/_/api/links/5/qr\?").mock(
        return_value=httpx.Response(200, text="<svg/>"),
    )
    client.links.qr(5, slug="promo", size=200)
    url = str(route.calls[0].request.url)
    assert "slug=promo" in url
    assert "size=200" in url


# ---- links.bundles ----


@respx.mock
def test_links_bundles(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/links/7/bundles").mock(
        return_value=httpx.Response(200, json=[make_bundle_dict()]),
    )
    bundles = client.links.bundles(7)
    assert len(bundles) == 1
    assert route.called


# ---- slugs.lookup ----


@respx.mock
def test_slugs_lookup(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/slugs/find-me").mock(
        return_value=httpx.Response(200, json=make_link_dict()),
    )
    link = client.slugs.lookup("find-me")
    assert link.id == 1
    assert route.called


@respx.mock
def test_slugs_lookup_url_encodes_reserved_chars(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/slugs/foo%2Fbar").mock(
        return_value=httpx.Response(200, json=make_link_dict()),
    )
    client.slugs.lookup("foo/bar")
    assert route.called


# Percent-encoding leaves "." untouched, and the URL parser collapses a "." or
# ".." path segment. slugs.disable(5, "..") therefore requested
# POST /_/api/links/5/disable and disabled the whole link. No slug is a dot
# segment or empty, so these never leave the client: they raise the 404 the
# server answers for any slug that fails its path pattern.
@pytest.mark.parametrize(
    "call",
    [
        lambda c: c.slugs.lookup(".."),
        lambda c: c.slugs.disable(5, ".."),
        lambda c: c.slugs.enable(5, ".."),
        lambda c: c.slugs.remove(5, ".."),
        lambda c: c.slugs.disable(5, "."),
        lambda c: c.slugs.remove(5, ""),
        lambda c: c.slugs.lookup(""),
    ],
)
@respx.mock
def test_slug_dot_segments_raise_404_and_send_nothing(client: Shrtnr, call) -> None:  # type: ignore[no-untyped-def]
    catch_all = respx.route().mock(return_value=httpx.Response(200, json=make_link_dict()))
    with pytest.raises(ShrtnrError) as exc_info:
        call(client)
    assert exc_info.value.status == 404
    assert not catch_all.called


@respx.mock
def test_slugs_lookup_still_sends_a_slug_that_contains_dots(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/slugs/v1.2").mock(
        return_value=httpx.Response(200, json=make_link_dict()),
    )
    client.slugs.lookup("v1.2")
    assert route.called


# ---- slugs.add ----


@respx.mock
def test_slugs_add(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links/1/slugs").mock(
        return_value=httpx.Response(
            201, json=make_slug_dict(link_id=1, slug="custom", is_custom=1)
        ),
    )
    slug = client.slugs.add(1, "custom")
    assert slug.slug == "custom"
    body = json.loads(route.calls[0].request.content)
    assert body == {"slug": "custom"}


# ---- slugs.disable ----


@respx.mock
def test_slugs_disable(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links/1/slugs/abc/disable").mock(
        return_value=httpx.Response(
            200,
            json=make_slug_dict(link_id=1, slug="abc", is_custom=1, disabled_at=1),
        ),
    )
    slug = client.slugs.disable(1, "abc")
    assert slug.disabled_at == 1
    assert route.calls[0].request.method == "POST"


# ---- slugs.enable ----


@respx.mock
def test_slugs_enable(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/links/1/slugs/abc/enable").mock(
        return_value=httpx.Response(200, json=make_slug_dict(link_id=1, slug="abc", is_custom=1)),
    )
    slug = client.slugs.enable(1, "abc")
    assert slug.disabled_at is None
    assert route.calls[0].request.method == "POST"


# ---- slugs.remove ----


@respx.mock
def test_slugs_remove(client: Shrtnr) -> None:
    route = respx.delete(f"{BASE_URL}/_/api/links/1/slugs/abc").mock(
        return_value=httpx.Response(200, json={"removed": True}),
    )
    result = client.slugs.remove(1, "abc")
    assert result.removed is True
    assert route.calls[0].request.method == "DELETE"


# ---- bundles.get ----


@respx.mock
def test_bundles_get(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/42").mock(
        return_value=httpx.Response(200, json=make_bundle_with_summary_dict()),
    )
    b = client.bundles.get(42)
    assert b.id == 42
    assert route.calls[0].request.method == "GET"


@respx.mock
def test_bundles_get_with_range(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/42?range=7d").mock(
        return_value=httpx.Response(200, json=make_bundle_with_summary_dict()),
    )
    client.bundles.get(42, range="7d")
    assert route.called


# ---- bundles.list ----


@respx.mock
def test_bundles_list(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles").mock(
        return_value=httpx.Response(200, json=[make_bundle_with_summary_dict()]),
    )
    bundles = client.bundles.list()
    assert len(bundles) == 1
    assert route.called


@respx.mock
def test_bundles_list_with_archived(client: Shrtnr) -> None:
    route = respx.get(
        url__regex=rf"^{BASE_URL}/_/api/bundles\?archived=all",
    ).mock(return_value=httpx.Response(200, json=[]))
    client.bundles.list(archived="all")
    assert route.called


# ---- bundles.create ----


@respx.mock
def test_bundles_create(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/bundles").mock(
        return_value=httpx.Response(201, json=make_bundle_dict(name="B", accent="blue")),
    )
    b = client.bundles.create(name="B", accent="blue")
    assert b.name == "B"
    body = json.loads(route.calls[0].request.content)
    assert body == {"name": "B", "accent": "blue"}


# ---- bundles.update ----


@respx.mock
def test_bundles_update(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/bundles/42").mock(
        return_value=httpx.Response(200, json=make_bundle_dict(description="edited")),
    )
    client.bundles.update(42, description="edited")
    body = json.loads(route.calls[0].request.content)
    assert body == {"description": "edited"}


@respx.mock
def test_bundles_update_clears_description_with_none(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/bundles/42").mock(
        return_value=httpx.Response(200, json=make_bundle_dict()),
    )
    client.bundles.update(42, description=None)
    body = json.loads(route.calls[0].request.content)
    assert "description" in body
    assert body["description"] is None


@respx.mock
def test_bundles_update_omits_description_when_not_provided(client: Shrtnr) -> None:
    route = respx.put(f"{BASE_URL}/_/api/bundles/42").mock(
        return_value=httpx.Response(200, json=make_bundle_dict()),
    )
    client.bundles.update(42, name="New Name")
    body = json.loads(route.calls[0].request.content)
    assert "description" not in body


# ---- bundles.delete ----


@respx.mock
def test_bundles_delete(client: Shrtnr) -> None:
    route = respx.delete(f"{BASE_URL}/_/api/bundles/42").mock(
        return_value=httpx.Response(200, json={"deleted": True}),
    )
    result = client.bundles.delete(42)
    assert result.deleted is True
    assert route.calls[0].request.method == "DELETE"


# ---- bundles.archive ----


@respx.mock
def test_bundles_archive(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/bundles/42/archive").mock(
        return_value=httpx.Response(200, json=make_bundle_dict(archived_at=1)),
    )
    b = client.bundles.archive(42)
    assert b.archived_at == 1
    assert route.calls[0].request.method == "POST"


# ---- bundles.unarchive ----


@respx.mock
def test_bundles_unarchive(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/bundles/42/unarchive").mock(
        return_value=httpx.Response(200, json=make_bundle_dict()),
    )
    client.bundles.unarchive(42)
    assert route.calls[0].request.method == "POST"


# ---- bundles.analytics ----


@respx.mock
def test_bundles_analytics(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/42/analytics").mock(
        return_value=httpx.Response(200, json=make_click_stats_dict(total_clicks=99)),
    )
    stats = client.bundles.analytics(42)
    assert stats.total_clicks == 99
    assert route.called


@respx.mock
def test_bundles_analytics_with_range(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/42/analytics?range=7d").mock(
        return_value=httpx.Response(200, json=make_click_stats_dict()),
    )
    client.bundles.analytics(42, range="7d")
    assert route.called


# ---- bundles.breakdown ----


@respx.mock
def test_bundles_breakdown(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/5/breakdown?dimension=countries").mock(
        return_value=httpx.Response(200, json=make_breakdown_dict()),
    )
    page = client.bundles.breakdown(5, dimension="countries")
    assert page.total == 42
    assert page.items[0].name == "US"
    assert route.called


@respx.mock
def test_bundles_breakdown_with_range_offset_limit(client: Shrtnr) -> None:
    route = respx.get(
        f"{BASE_URL}/_/api/bundles/5/breakdown?dimension=referrer_hosts&range=30d&offset=5&limit=50"
    ).mock(return_value=httpx.Response(200, json=make_breakdown_dict()))
    client.bundles.breakdown(5, dimension="referrer_hosts", range="30d", offset=5, limit=50)
    assert route.called


# ---- bundles.links ----


@respx.mock
def test_bundles_links(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/bundles/42/links").mock(
        return_value=httpx.Response(200, json=[make_link_dict()]),
    )
    links = client.bundles.links(42)
    assert len(links) == 1
    assert route.called


# ---- bundles.add_link ----


@respx.mock
def test_bundles_add_link(client: Shrtnr) -> None:
    route = respx.post(f"{BASE_URL}/_/api/bundles/42/links").mock(
        return_value=httpx.Response(200, json={"added": True}),
    )
    result = client.bundles.add_link(42, 7)
    assert result.added is True
    body = json.loads(route.calls[0].request.content)
    assert body == {"link_id": 7}


# ---- bundles.remove_link ----


@respx.mock
def test_bundles_remove_link(client: Shrtnr) -> None:
    route = respx.delete(f"{BASE_URL}/_/api/bundles/42/links/7").mock(
        return_value=httpx.Response(200, json={"removed": True}),
    )
    result = client.bundles.remove_link(42, 7)
    assert result.removed is True
    assert route.calls[0].request.method == "DELETE"


# ---- config.get ----


@respx.mock
def test_config_get(client: Shrtnr) -> None:
    route = respx.get(f"{BASE_URL}/_/api/config").mock(
        return_value=httpx.Response(200, json=make_config_dict(short_origin="https://c.example")),
    )
    config = client.config.get()
    assert config.short_origin == "https://c.example"
    assert route.calls[0].request.method == "GET"
    assert route.calls[0].request.headers["Authorization"] == f"Bearer {API_KEY}"


def test_config_from_dict_raises_on_missing_short_origin() -> None:
    """Config.short_origin is required; a missing key must raise KeyError,
    not silently default."""
    with pytest.raises(KeyError):
        Config.from_dict({})


# ---- Context manager ----


@respx.mock
def test_context_manager_closes_client() -> None:
    with Shrtnr(base_url=BASE_URL, api_key=API_KEY) as c:
        respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(200, json=[]))
        c.links.list()


# ---- Bundle.accent required field ----


def test_bundle_from_dict_raises_on_missing_accent() -> None:
    """Bundle.accent is required; a missing key must raise KeyError, not silently default."""
    data = {
        "id": 1,
        "name": "test",
        "description": None,
        "icon": None,
        # accent intentionally absent
        "archived_at": None,
        "created_via": None,
        "created_by": "user@example.com",
        "created_at": 1000000,
        "updated_at": 1000000,
    }
    with pytest.raises(KeyError):
        Bundle.from_dict(data)


def test_bundle_with_summary_from_dict_raises_on_missing_accent() -> None:
    """BundleWithSummary.accent is required; a missing key must raise KeyError."""
    data = {
        "id": 1,
        "name": "test",
        "description": None,
        "icon": None,
        # accent intentionally absent
        "archived_at": None,
        "created_via": None,
        "created_by": "user@example.com",
        "created_at": 1000000,
        "updated_at": 1000000,
        "link_count": 0,
        "total_clicks": 0,
        "sparkline": [],
        "top_links": [],
    }
    with pytest.raises(KeyError):
        BundleWithSummary.from_dict(data)


# ---- parse_json_response: non-JSON 2xx wraps as ShrtnrError ----


@respx.mock
def test_non_json_2xx_raises_shrtnr_error(client: Shrtnr) -> None:
    """A 2xx response with a non-JSON body must raise ShrtnrError, not JSONDecodeError."""
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(200, text="<html>Bad Gateway</html>"),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.list()
    assert exc_info.value.status == 200


@respx.mock
def test_empty_body_2xx_raises_shrtnr_error(client: Shrtnr) -> None:
    """A non-204 2xx response with an empty body must raise ShrtnrError, not
    silently return None into a model's from_dict (a bare AttributeError)."""
    respx.delete(f"{BASE_URL}/_/api/links/5").mock(
        return_value=httpx.Response(200, content=b""),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.delete(5)
    assert exc_info.value.status == 200


@respx.mock
def test_204_on_list_raises_shrtnr_error(client: Shrtnr) -> None:
    """A 204 on a list endpoint must raise ShrtnrError. The transport used to
    return None for any 204 before the shape check ran, and the list
    comprehension in links.list() turned that into a bare TypeError once the
    `data or []` guard was gone."""
    respx.get(f"{BASE_URL}/_/api/links").mock(return_value=httpx.Response(204))
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.list()
    assert exc_info.value.status == 204


@respx.mock
def test_null_body_2xx_raises_shrtnr_error(client: Shrtnr) -> None:
    """A non-204 2xx response whose body is the JSON literal `null` must also
    raise ShrtnrError. content is non-empty (4 bytes) and valid JSON, so it
    slips past both the empty-body check and the JSON-parse check above, and
    used to reach `SomeModel.from_dict(None)` as a bare AttributeError."""
    respx.delete(f"{BASE_URL}/_/api/links/5").mock(
        return_value=httpx.Response(
            200, content=b"null", headers={"content-type": "application/json"}
        ),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.delete(5)
    assert exc_info.value.status == 200


@respx.mock
def test_scalar_body_2xx_raises_shrtnr_error_on_get(client: Shrtnr) -> None:
    """A non-204 2xx response whose body is a bare JSON number (not null,
    covered above) must also raise ShrtnrError rather than reach
    Link.from_dict(5), which raises a bare AttributeError since an int has
    no .get()."""
    respx.get(f"{BASE_URL}/_/api/links/5").mock(
        return_value=httpx.Response(
            200, content=b"5", headers={"content-type": "application/json"}
        ),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.get(5)
    assert exc_info.value.status == 200


@respx.mock
def test_falsy_scalar_body_2xx_raises_shrtnr_error_on_list(client: Shrtnr) -> None:
    """A bare JSON `0` on a list() endpoint must raise ShrtnrError instead of
    silently returning [] via `data or []`."""
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(
            200, content=b"0", headers={"content-type": "application/json"}
        ),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.list()
    assert exc_info.value.status == 200


@respx.mock
def test_array_body_2xx_raises_shrtnr_error_on_get(client: Shrtnr) -> None:
    """A 2xx `[]` on a single-object endpoint must raise ShrtnrError rather
    than reach Link.from_dict([]), which fails with a bare AttributeError
    since a list has no .get(). The transport is told which container the
    caller expects, so the wrong one is rejected before any model sees it."""
    respx.get(f"{BASE_URL}/_/api/links/5").mock(
        return_value=httpx.Response(
            200, content=b"[]", headers={"content-type": "application/json"}
        ),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.get(5)
    assert exc_info.value.status == 200
    assert "object" in exc_info.value.server_message


@respx.mock
def test_object_body_2xx_raises_shrtnr_error_on_list(client: Shrtnr) -> None:
    """A 2xx `{}` on a list endpoint must raise ShrtnrError rather than
    iterate the dict's keys and hand each key string to Link.from_dict."""
    respx.get(f"{BASE_URL}/_/api/links").mock(
        return_value=httpx.Response(
            200, content=b'{"id": 1}', headers={"content-type": "application/json"}
        ),
    )
    with pytest.raises(ShrtnrError) as exc_info:
        client.links.list()
    assert exc_info.value.status == 200
    assert "array" in exc_info.value.server_message


# ---- links.qr: size accepts int ----


@respx.mock
def test_links_qr_size_accepts_int(client: Shrtnr) -> None:
    """qr(id, size=200) must send size=200 as a query parameter string."""
    route = respx.get(f"{BASE_URL}/_/api/links/5/qr").mock(
        return_value=httpx.Response(200, text="<svg/>"),
    )
    client.links.qr(5, size=200)
    assert route.called
    assert route.calls[0].request.url.params["size"] == "200"


@respx.mock
def test_links_qr_size_omitted_when_none(client: Shrtnr) -> None:
    """qr(id) without size must not include a size query parameter."""
    route = respx.get(f"{BASE_URL}/_/api/links/5/qr").mock(
        return_value=httpx.Response(200, text="<svg/>"),
    )
    client.links.qr(5)
    assert route.called
    assert "size" not in route.calls[0].request.url.params
