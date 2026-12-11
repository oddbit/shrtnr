// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0
//
// Canonical SDK unit test layout. Structurally mirrors
// sdk/typescript/tests/client.test.ts and
// sdk/python/tests/test_client.py: same describe/group blocks,
// same order, same test count, same intent. When adding a public
// method, add a matching test here AND in the other two SDKs.

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shrtnr/shrtnr.dart';
import 'package:test/test.dart';

const _base = 'https://shrtnr.test';
const _apiKey = 'sk_abc';

class _Capture {
  http.Request? request;
}

// Returns headers/status successfully, then errors while the body is still
// streaming, unlike MockClient's throws-before-any-response failure mode.
class _StreamErrorClient extends http.BaseClient {
  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final controller = StreamController<List<int>>();
    controller.add(utf8.encode('['));
    scheduleMicrotask(() {
      controller.addError(Exception('connection reset'));
      controller.close();
    });
    return http.StreamedResponse(
      controller.stream,
      200,
      headers: <String, String>{'content-type': 'application/json'},
    );
  }
}

({ShrtnrClient client, _Capture capture}) _mock({
  required int status,
  Object? body,
  String contentType = 'application/json',
}) {
  final capture = _Capture();
  final mock = MockClient((request) async {
    capture.request = request;
    final bodyString = body == null
        ? ''
        : (contentType.startsWith('application/json')
            ? jsonEncode(body)
            : body as String);
    return http.Response(
      bodyString,
      status,
      headers: <String, String>{'content-type': contentType},
    );
  });
  final client = ShrtnrClient(
    baseUrl: _base,
    apiKey: _apiKey,
    httpClient: mock,
  );
  return (client: client, capture: capture);
}

// ---- Fixture builders ----

Map<String, Object?> _linkJson({
  int id = 1,
  String url = 'https://example.com',
  int totalClicks = 0,
  double? deltaPct,
  List<Map<String, Object?>> slugs = const [],
  String shortOrigin = 'https://c.example',
}) =>
    <String, Object?>{
      'id': id,
      'url': url,
      'label': null,
      'created_at': 1000000,
      'expires_at': null,
      'disabled_at': null,
      'created_via': 'sdk',
      'created_by': 'owner@example.com',
      'slugs': slugs,
      'total_clicks': totalClicks,
      'short_origin': shortOrigin,
      if (deltaPct != null) 'delta_pct': deltaPct,
    };

Map<String, Object?> _slugJson({
  int linkId = 1,
  String slug = 'custom',
  int isCustom = 1,
  int? disabledAt,
}) =>
    <String, Object?>{
      'link_id': linkId,
      'slug': slug,
      'is_custom': isCustom,
      'is_primary': 0,
      'click_count': 5,
      'created_at': 1000000,
      'disabled_at': disabledAt,
    };

Map<String, Object?> _bundleJson({
  int id = 42,
  String name = 'B',
  String accent = 'orange',
  int? archivedAt,
}) =>
    <String, Object?>{
      'id': id,
      'name': name,
      'description': null,
      'icon': null,
      'accent': accent,
      'archived_at': archivedAt,
      'created_via': 'sdk',
      'created_by': 'owner@example.com',
      'created_at': 1000000,
      'updated_at': 1000000,
    };

Map<String, Object?> _bundleWithSummaryJson({
  int id = 42,
  String name = 'B',
  String accent = 'orange',
  int? archivedAt,
  double? deltaPct,
}) =>
    <String, Object?>{
      ..._bundleJson(
          id: id, name: name, accent: accent, archivedAt: archivedAt),
      'link_count': 3,
      'total_clicks': 100,
      'sparkline': <int>[10, 20, 30],
      'top_links': <dynamic>[],
      if (deltaPct != null) 'delta_pct': deltaPct,
    };

Map<String, Object?> _clickStatsJson({int totalClicks = 42}) =>
    <String, Object?>{
      'total_clicks': totalClicks,
      'countries': <dynamic>[],
      'referrers': <dynamic>[],
      'referrer_hosts': <dynamic>[],
      'devices': <dynamic>[],
      'os': <dynamic>[],
      'browsers': <dynamic>[],
      'link_modes': <dynamic>[],
      'channels': <dynamic>[],
      'clicks_over_time': <dynamic>[],
      'slug_clicks': <dynamic>[],
      'num_countries': 5,
      'num_referrers': 3,
      'num_referrer_hosts': 2,
      'num_os': 4,
      'num_browsers': 6,
    };

Map<String, Object?> _breakdownPageJson({
  List<Map<String, Object?>> items = const [
    <String, Object?>{'name': 'US', 'count': 5},
  ],
  int total = 42,
}) =>
    <String, Object?>{
      'items': items,
      'total': total,
    };

Map<String, Object?> _timelineJson() => <String, Object?>{
      'range': '7d',
      'buckets': <Map<String, Object?>>[
        <String, Object?>{'label': 'Mon', 'count': 10},
      ],
      'summary': <String, Object?>{
        'last_24h': 1,
        'last_7d': 7,
        'last_30d': 30,
        'last_90d': 90,
        'last_1y': 365,
      },
    };

void main() {
  // ---- 1. Auth header ----

  group('Auth header', () {
    test('sends Authorization: Bearer on every request', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.links.list();
      expect(
        m.capture.request!.headers['Authorization'],
        'Bearer $_apiKey',
      );
    });

    // Replaces a test that asserted this header's absence. 1.0 dropped it
    // deliberately, but the API reads X-Client to set created_via on links
    // and bundles (src/api/links.ts, src/api/bundles.ts), so dropping it
    // silently recorded every SDK-created record as "api".
    test('sends X-Client: sdk on a JSON request', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.links.list();
      expect(m.capture.request!.headers['X-Client'], 'sdk');
    });

    test('sends X-Client: sdk on the non-JSON text path', () async {
      final m =
          _mock(status: 200, body: '<svg/>', contentType: 'image/svg+xml');
      await m.client.links.qr(5);
      expect(m.capture.request!.headers['X-Client'], 'sdk');
    });
  });

  // ---- 2. Error handling ----

  group('Error handling', () {
    test('throws ShrtnrError on 4xx', () async {
      final m =
          _mock(status: 404, body: <String, Object?>{'error': 'not found'});
      expect(() => m.client.links.get(999), throwsA(isA<ShrtnrError>()));
    });

    test('populates status and serverMessage from error body', () async {
      final m = _mock(
          status: 409, body: <String, Object?>{'error': 'Slug already exists'});
      try {
        await m.client.slugs.add(1, 'taken');
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 409);
        expect(e.serverMessage, 'Slug already exists');
      }
    });

    test('throws ShrtnrError on 401', () async {
      final m =
          _mock(status: 401, body: <String, Object?>{'error': 'Unauthorized'});
      expect(() => m.client.links.list(), throwsA(isA<ShrtnrError>()));
    });

    test('throws ShrtnrError with status 0 on network error', () async {
      final capture = _Capture();
      final mock = MockClient((request) async {
        capture.request = request;
        throw Exception('connection refused');
      });
      final client =
          ShrtnrClient(baseUrl: _base, apiKey: _apiKey, httpClient: mock);
      try {
        await client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 0);
        expect(e.serverMessage, contains('connection refused'));
      }
    });

    test('throws ShrtnrError with status 0 on a malformed base URL', () async {
      // Uri.parse throws FormatException on a bad port, and _buildUri runs
      // outside the try that wraps send(), so the raw exception escaped the
      // documented "network failures throw ShrtnrError with status: 0"
      // contract in README.md. Covers both request paths: links.list() goes
      // through requestJson, links.qrSvg() through requestText.
      final client = ShrtnrClient(
          baseUrl: 'https://example.com:notaport', apiKey: _apiKey);
      try {
        await client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 0);
      }
      try {
        await client.links.qr(1);
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 0);
      }
      client.close();
    });

    test(
        'wraps a non-JSON 2xx body in ShrtnrError instead of throwing a raw FormatException',
        () async {
      final m = _mock(
        status: 200,
        body: '<html>Bad Gateway</html>',
        contentType: 'text/html',
      );
      try {
        await m.client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
      }
    });

    test(
        'throws ShrtnrError with status 0 when the connection drops mid-body, not just before headers',
        () async {
      // send() only yields headers/status; http.Response.fromStream reads
      // the body afterward. A stream that errors after headers arrive
      // simulates a connection reset partway through, which the
      // MockClient-throws-immediately test above (send() itself failing)
      // does not exercise.
      final httpClient = _StreamErrorClient();
      final client = ShrtnrClient(
        baseUrl: _base,
        apiKey: _apiKey,
        httpClient: httpClient,
      );
      try {
        await client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 0);
      }
    });

    test('throws ShrtnrError on an empty body served with a non-204 2xx',
        () async {
      // A proxy that strips the body off a 200 leaves nothing to build a
      // model from, so returning null here only defers the failure to the
      // resource method's `json!` and reports it as a null-check error
      // rather than the documented ShrtnrError. Python 1.1.2 raises on the
      // same case.
      final m = _mock(status: 200);
      try {
        await m.client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
        expect(e.serverMessage, contains('Empty response body'));
      }
    });

    test('throws ShrtnrError when a list endpoint answers 204', () async {
      // The transport used to return null for any 204 before the shape
      // check ran, so links.list() failed on `json! as List` with a
      // null-check error instead of the documented ShrtnrError.
      final m = _mock(status: 204);
      try {
        await m.client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 204);
        expect(e.serverMessage, contains('Empty response body'));
      }
    });

    test('throws ShrtnrError when a non-204 2xx body is the literal JSON null',
        () async {
      // "null" is valid, non-empty JSON, so it passes both the empty-body
      // and jsonDecode checks and used to reach the caller as a bare
      // `null`, failing on the resource method's `json!` with a null-check
      // error instead of the documented ShrtnrError. Matches the Python
      // SDK's guard for the same case.
      final mock = MockClient((request) async {
        return http.Response('null', 200,
            headers: <String, String>{'content-type': 'application/json'});
      });
      final client =
          ShrtnrClient(baseUrl: _base, apiKey: _apiKey, httpClient: mock);
      try {
        await client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
      }
    });

    test('throws ShrtnrError when a non-204 2xx body is a bare JSON scalar',
        () async {
      // A bare number/string/bool is just as invalid a shape as null for a
      // resource method expecting a Map or a List.
      final mock = MockClient((request) async {
        return http.Response('5', 200,
            headers: <String, String>{'content-type': 'application/json'});
      });
      final client =
          ShrtnrClient(baseUrl: _base, apiKey: _apiKey, httpClient: mock);
      try {
        await client.links.get(1);
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
      }
    });

    test(
        'throws ShrtnrError when a single-object method receives a 2xx JSON array',
        () async {
      // The transport is told which container the caller expects. `[]` on
      // links.get() used to reach `json! as Map<String, dynamic>` and fail
      // with a raw type error instead of the documented ShrtnrError.
      final mock = MockClient((request) async {
        return http.Response('[]', 200,
            headers: <String, String>{'content-type': 'application/json'});
      });
      final client =
          ShrtnrClient(baseUrl: _base, apiKey: _apiKey, httpClient: mock);
      try {
        await client.links.get(1);
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
        expect(e.serverMessage, contains('object'));
      }
    });

    test('throws ShrtnrError when a list method receives a 2xx JSON object',
        () async {
      // `{}` on links.list() used to reach `json! as List<dynamic>` and fail
      // with a raw type error instead of the documented ShrtnrError.
      final mock = MockClient((request) async {
        return http.Response('{"id": 1}', 200,
            headers: <String, String>{'content-type': 'application/json'});
      });
      final client =
          ShrtnrClient(baseUrl: _base, apiKey: _apiKey, httpClient: mock);
      try {
        await client.links.list();
        fail('expected ShrtnrError');
      } on ShrtnrError catch (e) {
        expect(e.status, 200);
        expect(e.serverMessage, contains('array'));
      }
    });
  });

  // ---- 3. links.get ----

  group('links.get', () {
    test('GETs /_/api/links/:id', () async {
      final m = _mock(status: 200, body: _linkJson(id: 3));
      final link = await m.client.links.get(3);
      expect(link.id, 3);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/3');
      expect(m.capture.request!.method, 'GET');
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.links.get(1, range: TimelineRange.last7d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/1?range=7d',
      );
    });

    test('omits range param when not given', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.links.get(1);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/1');
    });

    test("exposes the response's short_origin as shortOrigin", () async {
      final m = _mock(
        status: 200,
        body: _linkJson(shortOrigin: 'https://c.example'),
      );
      final link = await m.client.links.get(3);
      expect(link.shortOrigin, 'https://c.example');
    });

    test('exposes disabled_at and expires_at apart', () async {
      final m = _mock(
        status: 200,
        body: <String, Object?>{
          ..._linkJson(),
          'expires_at': 2000000000,
          'disabled_at': 1700000000,
        },
      );
      final link = await m.client.links.get(3);
      expect(link.disabledAt, 1700000000);
      expect(link.expiresAt, 2000000000);
    });

    test('reads a missing disabled_at as null', () async {
      final m = _mock(status: 200, body: _linkJson()..remove('disabled_at'));
      final link = await m.client.links.get(3);
      expect(link.disabledAt, isNull);
    });
  });

  // A deployment older than the field answers without it. The SDK can be
  // upgraded before the Worker is redeployed, so every call that returns a
  // link fills in the origin of the client's base URL: the origin such a
  // deployment hands out.
  group('links without short_origin', () {
    Map<String, Object?> legacy() => _linkJson()..remove('short_origin');

    final calls = <String, (Object?, Future<Object> Function(ShrtnrClient))>{
      'links.get': (legacy(), (c) => c.links.get(1)),
      'links.list': (<Object?>[legacy()], (c) => c.links.list()),
      'links.create': (
        legacy(),
        (c) => c.links.create(url: 'https://example.com')
      ),
      'links.update': (
        legacy(),
        (c) => c.links.update(Link.fromJson(_linkJson()))
      ),
      'links.disable': (legacy(), (c) => c.links.disable(1)),
      'links.enable': (legacy(), (c) => c.links.enable(1)),
      'slugs.lookup': (legacy(), (c) => c.slugs.lookup('abc')),
      'bundles.links': (<Object?>[legacy()], (c) => c.bundles.links(1)),
    };

    for (final MapEntry(key: name, value: (body, call)) in calls.entries) {
      test('$name falls back to the base URL origin', () async {
        final m = _mock(status: 200, body: body);
        final result = await call(m.client);
        final links = result is List<Link> ? result : <Link>[result as Link];
        expect(links.map((l) => l.shortOrigin), everyElement(_base));
        expect(links, isNotEmpty);
      });
    }

    test('uses the origin, without a trailing slash or credentials', () async {
      for (final baseUrl in <String>[
        '$_base/',
        'https://user:secret@shrtnr.test'
      ]) {
        final mock = MockClient(
          (request) async => http.Response(
            jsonEncode(legacy()),
            200,
            headers: <String, String>{'content-type': 'application/json'},
          ),
        );
        final client =
            ShrtnrClient(baseUrl: baseUrl, apiKey: _apiKey, httpClient: mock);
        expect((await client.links.get(1)).shortOrigin, _base, reason: baseUrl);
      }
    });

    // Python and TypeScript treat an empty value as missing. Dart replaced
    // only null, and an empty origin builds '/abc' instead of a URL.
    test('treats an empty short_origin as missing', () async {
      final m = _mock(status: 200, body: _linkJson(shortOrigin: ''));
      expect((await m.client.links.get(1)).shortOrigin, _base);
    });

    test('keeps the value a response carries', () async {
      final m =
          _mock(status: 200, body: _linkJson(shortOrigin: 'https://c.example'));
      expect((await m.client.links.get(1)).shortOrigin, 'https://c.example');
    });
  });

  // Code and test fakes that build a Link by hand predate the field. Adding it
  // must not break them.
  test('Link constructor does not require shortOrigin', () {
    const link = Link(
      id: 1,
      url: 'https://example.com',
      label: null,
      createdAt: 0,
      expiresAt: null,
      createdVia: null,
      createdBy: 'o@example.com',
      slugs: <Slug>[],
      totalClicks: 0,
    );
    expect(link.shortOrigin, '');
  });

  // ---- 4. links.list ----

  group('links.list', () {
    test('GETs /_/api/links with no params by default', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.links.list();
      expect(m.capture.request!.url.toString(), '$_base/_/api/links');
    });

    test('appends owner query param when given', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.links.list(owner: 'user@example.com');
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links?owner=user%40example.com',
      );
    });

    test('appends range query param when given', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.links.list(range: TimelineRange.last30d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links?range=30d',
      );
    });
  });

  // ---- 5. links.create ----

  group('links.create', () {
    test('POSTs /_/api/links with required and optional fields', () async {
      final m = _mock(status: 201, body: _linkJson(url: 'https://example.com'));
      await m.client.links.create(
        url: 'https://example.com',
        label: 'My link',
        slugLength: 6,
        expiresAt: 9999999,
        allowDuplicate: true,
      );
      final req = m.capture.request!;
      expect(req.url.toString(), '$_base/_/api/links');
      expect(req.method, 'POST');
      final body = jsonDecode(req.body) as Map<String, Object?>;
      expect(body['url'], 'https://example.com');
      expect(body['label'], 'My link');
      expect(body['slug_length'], 6);
      expect(body['expires_at'], 9999999);
      expect(body['allow_duplicate'], true);
    });

    test('omits optional fields when not provided', () async {
      final m = _mock(status: 201, body: _linkJson());
      await m.client.links.create(url: 'https://example.com');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body.containsKey('label'), isFalse);
      expect(body.containsKey('slug_length'), isFalse);
    });
  });

  // ---- 6. links.update ----

  group('links.update', () {
    test('PUTs /_/api/links/:id with full writable payload', () async {
      final m = _mock(status: 200, body: _linkJson(url: 'https://new.com'));
      final original = Link.fromJson(_linkJson(id: 1, url: 'https://old.com'));
      await m.client.links.update(original.copyWith(url: 'https://new.com'));
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/1');
      expect(m.capture.request!.method, 'PUT');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['url'], 'https://new.com');
      // All writable fields are present in the wire payload.
      expect(body.containsKey('label'), isTrue);
      expect(body.containsKey('expires_at'), isTrue);
    });

    test('copyWith(label: null) sends label: null to clear', () async {
      final m = _mock(status: 200, body: _linkJson());
      final original = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 1),
        'label': 'old label',
      });
      await m.client.links.update(original.copyWith(label: null));
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['label'], isNull);
    });

    test('copyWith preserves unchanged label so the server keeps the old value',
        () async {
      final m = _mock(status: 200, body: _linkJson());
      final original = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 1),
        'label': 'preserve me',
      });
      await m.client.links.update(original.copyWith(url: 'https://new.com'));
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['label'], 'preserve me');
    });
  });

  // ---- 6a. Link.copyWith semantics ----

  group('Link.copyWith', () {
    test('omitted parameters preserve the existing value', () {
      final link = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 5, url: 'https://orig.com'),
        'label': 'keep',
        'expires_at': 9999999,
      });
      final copy = link.copyWith();
      expect(copy.id, 5);
      expect(copy.url, 'https://orig.com');
      expect(copy.label, 'keep');
      expect(copy.expiresAt, 9999999);
    });

    test('passing null clears nullable fields', () {
      final link = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 5),
        'label': 'old',
        'expires_at': 9999999,
      });
      final copy = link.copyWith(label: null, expiresAt: null);
      expect(copy.label, isNull);
      expect(copy.expiresAt, isNull);
    });

    test('disabledAt is preserved when omitted and cleared by null', () {
      final link = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 5),
        'disabled_at': 1700000000,
      });
      expect(link.copyWith().disabledAt, 1700000000);
      expect(link.copyWith(disabledAt: null).disabledAt, isNull);
    });

    test('passing a value overrides only that field', () {
      final link = Link.fromJson(<String, Object?>{
        ..._linkJson(id: 5, url: 'https://orig.com'),
        'label': 'keep',
      });
      final copy = link.copyWith(url: 'https://new.com');
      expect(copy.url, 'https://new.com');
      expect(copy.label, 'keep');
    });
  });

  // ---- 7. links.disable ----

  group('links.disable', () {
    test('POSTs /_/api/links/:id/disable', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.links.disable(1);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/1/disable');
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 8. links.enable ----

  group('links.enable', () {
    test('POSTs /_/api/links/:id/enable', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.links.enable(1);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/1/enable');
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 9. links.delete ----

  group('links.delete', () {
    test('DELETEs /_/api/links/:id and returns DeletedResult', () async {
      final m = _mock(status: 200, body: <String, Object?>{'deleted': true});
      final result = await m.client.links.delete(1);
      expect(result.deleted, isTrue);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/1');
      expect(m.capture.request!.method, 'DELETE');
    });
  });

  // ---- 10. links.analytics ----

  group('links.analytics', () {
    test('GETs /_/api/links/:id/analytics', () async {
      final m = _mock(status: 200, body: _clickStatsJson(totalClicks: 99));
      final stats = await m.client.links.analytics(5);
      expect(stats.totalClicks, 99);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/analytics',
      );
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: _clickStatsJson());
      await m.client.links.analytics(5, range: TimelineRange.last30d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/analytics?range=30d',
      );
    });

    test('omits range param when not given', () async {
      final m = _mock(status: 200, body: _clickStatsJson());
      await m.client.links.analytics(5);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/analytics',
      );
    });

    test('maps snake_case num_* fields to camelCase', () async {
      final m = _mock(status: 200, body: _clickStatsJson());
      final stats = await m.client.links.analytics(1);
      expect(stats.numCountries, 5);
      expect(stats.numReferrers, 3);
      expect(stats.numReferrerHosts, 2);
      expect(stats.numOs, 4);
      expect(stats.numBrowsers, 6);
    });
  });

  // ---- 10a. links.breakdown ----

  group('links.breakdown', () {
    test('GETs /_/api/links/:id/breakdown with only dimension', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      await m.client.links
          .breakdown(5, dimension: BreakdownDimension.countries);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/breakdown?dimension=countries',
      );
    });

    test('appends dimension, range, offset, and limit params', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      await m.client.links.breakdown(
        5,
        dimension: BreakdownDimension.countries,
        range: TimelineRange.last30d,
        offset: 10,
        limit: 10,
      );
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/breakdown?dimension=countries&range=30d&offset=10&limit=10',
      );
    });

    test('parses items and total', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      final stats = await m.client.links
          .breakdown(5, dimension: BreakdownDimension.countries);
      expect(stats.total, 42);
      expect(stats.items.first.name, 'US');
      expect(stats.items.first.count, 5);
    });
  });

  // ---- 11. links.timeline ----

  group('links.timeline', () {
    test('GETs /_/api/links/:id/timeline and parses TimelineData', () async {
      final m = _mock(status: 200, body: _timelineJson());
      final td = await m.client.links.timeline(5);
      expect(td.range, TimelineRange.last7d);
      expect(td.buckets.length, 1);
      expect(td.buckets[0].label, 'Mon');
      expect(td.buckets[0].count, 10);
      expect(td.summary.last7d, 7);
      expect(td.summary.last30d, 30);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/timeline',
      );
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: _timelineJson());
      await m.client.links.timeline(5, range: TimelineRange.last90d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/5/timeline?range=90d',
      );
    });
  });

  // ---- 12. links.qr ----

  group('links.qr', () {
    test('GETs /_/api/links/:id/qr and returns SVG body', () async {
      final m =
          _mock(status: 200, body: '<svg/>', contentType: 'image/svg+xml');
      final svg = await m.client.links.qr(5);
      expect(svg, contains('<svg'));
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/5/qr');
    });

    test('appends slug and size params when given', () async {
      final m =
          _mock(status: 200, body: '<svg/>', contentType: 'image/svg+xml');
      await m.client.links.qr(5, slug: 'promo', size: 256);
      final url = m.capture.request!.url.toString();
      expect(url, contains('slug=promo'));
      expect(url, contains('size=256'));
    });

    test('omits query params when not given', () async {
      final m =
          _mock(status: 200, body: '<svg/>', contentType: 'image/svg+xml');
      await m.client.links.qr(5);
      expect(m.capture.request!.url.toString(), '$_base/_/api/links/5/qr');
    });
  });

  // ---- 13. links.bundles ----

  group('links.bundles', () {
    test('GETs /_/api/links/:id/bundles', () async {
      final m = _mock(
        status: 200,
        body: <Map<String, Object?>>[_bundleJson()],
      );
      final bundles = await m.client.links.bundles(7);
      expect(bundles.length, 1);
      expect(bundles[0].id, 42);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/7/bundles',
      );
    });
  });

  // ---- 14. slugs.lookup ----

  group('slugs.lookup', () {
    test('GETs /_/api/slugs/:slug', () async {
      final m = _mock(status: 200, body: _linkJson(id: 7));
      final link = await m.client.slugs.lookup('find-me');
      expect(link.id, 7);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/slugs/find-me',
      );
    });

    test('URL-encodes slugs with reserved characters', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.slugs.lookup('foo/bar');
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/slugs/foo%2Fbar',
      );
    });
  });

  // Percent-encoding leaves "." untouched, and the URI parser collapses a "."
  // or ".." path segment. slugs.disable(5, '..') therefore requested
  // POST /_/api/links/5/disable and disabled the whole link. No slug is a dot
  // segment or empty, so these never leave the client: they throw the 404 the
  // server answers for any slug that fails its path pattern.
  group('slug path segments that would retarget the request', () {
    final calls = <String, Future<Object?> Function(ShrtnrClient)>{
      'slugs.lookup("..")': (c) => c.slugs.lookup('..'),
      'slugs.disable(5, "..")': (c) => c.slugs.disable(5, '..'),
      'slugs.enable(5, "..")': (c) => c.slugs.enable(5, '..'),
      'slugs.remove(5, "..")': (c) => c.slugs.remove(5, '..'),
      'slugs.disable(5, ".")': (c) => c.slugs.disable(5, '.'),
      'slugs.remove(5, "")': (c) => c.slugs.remove(5, ''),
      'slugs.lookup("")': (c) => c.slugs.lookup(''),
    };

    for (final entry in calls.entries) {
      test('${entry.key} throws ShrtnrError 404 and sends nothing', () async {
        final m = _mock(status: 200, body: _linkJson());
        await expectLater(
          entry.value(m.client),
          throwsA(isA<ShrtnrError>().having((e) => e.status, 'status', 404)),
        );
        expect(m.capture.request, isNull);
      });
    }

    test('still sends a slug that merely contains dots', () async {
      final m = _mock(status: 200, body: _linkJson());
      await m.client.slugs.lookup('v1.2');
      expect(m.capture.request!.url.toString(), '$_base/_/api/slugs/v1.2');
    });
  });

  // ---- 15. slugs.add ----

  group('slugs.add', () {
    test('POSTs /_/api/links/:id/slugs with slug body', () async {
      final m = _mock(status: 201, body: _slugJson(slug: 'custom'));
      await m.client.slugs.add(1, 'custom');
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/1/slugs',
      );
      expect(m.capture.request!.method, 'POST');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body, <String, Object?>{'slug': 'custom'});
    });
  });

  // ---- 16. slugs.disable ----

  group('slugs.disable', () {
    test('POSTs /_/api/links/:id/slugs/:slug/disable', () async {
      final m =
          _mock(status: 200, body: _slugJson(slug: 'abc', disabledAt: 9999999));
      await m.client.slugs.disable(1, 'abc');
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/1/slugs/abc/disable',
      );
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 17. slugs.enable ----

  group('slugs.enable', () {
    test('POSTs /_/api/links/:id/slugs/:slug/enable', () async {
      final m = _mock(status: 200, body: _slugJson(slug: 'abc'));
      await m.client.slugs.enable(1, 'abc');
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/1/slugs/abc/enable',
      );
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 18. slugs.remove ----

  group('slugs.remove', () {
    test('DELETEs /_/api/links/:id/slugs/:slug and returns RemovedResult',
        () async {
      final m = _mock(status: 200, body: <String, Object?>{'removed': true});
      final result = await m.client.slugs.remove(1, 'abc');
      expect(result.removed, isTrue);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/links/1/slugs/abc',
      );
      expect(m.capture.request!.method, 'DELETE');
    });
  });

  // ---- 19. bundles.get ----

  group('bundles.get', () {
    test('GETs /_/api/bundles/:id', () async {
      final m = _mock(status: 200, body: _bundleWithSummaryJson(id: 42));
      final b = await m.client.bundles.get(42);
      expect(b.id, 42);
      expect(m.capture.request!.url.toString(), '$_base/_/api/bundles/42');
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: _bundleWithSummaryJson());
      await m.client.bundles.get(42, range: TimelineRange.last7d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42?range=7d',
      );
    });

    test('omits range param when not given', () async {
      final m = _mock(status: 200, body: _bundleWithSummaryJson());
      await m.client.bundles.get(42);
      expect(m.capture.request!.url.toString(), '$_base/_/api/bundles/42');
    });
  });

  // ---- 20. bundles.list ----

  group('bundles.list', () {
    test('GETs /_/api/bundles with no params by default', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.bundles.list();
      expect(m.capture.request!.url.toString(), '$_base/_/api/bundles');
    });

    test('appends archived param when given', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.bundles.list(archived: BundleArchivedFilter.all);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles?archived=all',
      );
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: <dynamic>[]);
      await m.client.bundles.list(range: TimelineRange.last30d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles?range=30d',
      );
    });
  });

  // ---- 21. bundles.create ----

  group('bundles.create', () {
    test('POSTs /_/api/bundles with required and optional fields', () async {
      final m =
          _mock(status: 201, body: _bundleJson(name: 'B', accent: 'blue'));
      await m.client.bundles.create(
          name: 'B',
          description: 'desc',
          icon: 'star',
          accent: BundleAccent.blue);
      final req = m.capture.request!;
      expect(req.url.toString(), '$_base/_/api/bundles');
      expect(req.method, 'POST');
      final body = jsonDecode(req.body) as Map<String, Object?>;
      expect(body['name'], 'B');
      expect(body['description'], 'desc');
      expect(body['icon'], 'star');
      expect(body['accent'], 'blue');
    });

    test('omits optional fields when not provided', () async {
      final m = _mock(status: 201, body: _bundleJson());
      await m.client.bundles.create(name: 'B');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body.containsKey('description'), isFalse);
      expect(body.containsKey('icon'), isFalse);
      expect(body.containsKey('accent'), isFalse);
    });
  });

  // ---- 22. bundles.update ----

  group('bundles.update', () {
    test('PUTs /_/api/bundles/:id with full writable payload', () async {
      final m = _mock(status: 200, body: _bundleJson(name: 'Updated'));
      final original = Bundle.fromJson(_bundleJson(id: 42, name: 'Old'));
      await m.client.bundles.update(original.copyWith(name: 'Updated'));
      expect(m.capture.request!.url.toString(), '$_base/_/api/bundles/42');
      expect(m.capture.request!.method, 'PUT');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['name'], 'Updated');
      // Full writable payload: all four fields present.
      expect(body.containsKey('description'), isTrue);
      expect(body.containsKey('icon'), isTrue);
      expect(body['accent'], 'orange');
    });

    test('copyWith(description: null) sends description: null to clear',
        () async {
      final m = _mock(status: 200, body: _bundleJson());
      final original = Bundle.fromJson(<String, Object?>{
        ..._bundleJson(id: 42),
        'description': 'old desc',
      });
      await m.client.bundles.update(original.copyWith(description: null));
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['description'], isNull);
    });

    test('copyWith preserves the description so the server keeps the old value',
        () async {
      final m = _mock(status: 200, body: _bundleJson());
      final original = Bundle.fromJson(<String, Object?>{
        ..._bundleJson(id: 42),
        'description': 'preserve me',
      });
      await m.client.bundles.update(original.copyWith(name: 'Renamed'));
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['description'], 'preserve me');
    });

    test('accepts a BundleWithSummary (covariant)', () async {
      final m = _mock(status: 200, body: _bundleJson(name: 'Updated'));
      final summary =
          BundleWithSummary.fromJson(_bundleWithSummaryJson(id: 42));
      await m.client.bundles.update(summary.copyWith(name: 'Updated'));
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body['name'], 'Updated');
      // Summary fields like link_count are not part of the wire payload.
      expect(body.containsKey('link_count'), isFalse);
    });
  });

  // ---- 22a. Bundle.copyWith semantics ----

  group('Bundle.copyWith', () {
    test('omitted parameters preserve the existing value', () {
      final bundle = Bundle.fromJson(<String, Object?>{
        ..._bundleJson(id: 42, name: 'orig', accent: 'blue'),
        'description': 'desc',
        'icon': 'star',
      });
      final copy = bundle.copyWith();
      expect(copy.id, 42);
      expect(copy.name, 'orig');
      expect(copy.description, 'desc');
      expect(copy.icon, 'star');
      expect(copy.accent, BundleAccent.blue);
    });

    test('passing null clears nullable fields', () {
      final bundle = Bundle.fromJson(<String, Object?>{
        ..._bundleJson(id: 42),
        'description': 'old',
        'icon': 'star',
      });
      final copy = bundle.copyWith(description: null, icon: null);
      expect(copy.description, isNull);
      expect(copy.icon, isNull);
    });

    test(
        'BundleWithSummary.copyWith returns BundleWithSummary preserving summary',
        () {
      final summary =
          BundleWithSummary.fromJson(_bundleWithSummaryJson(id: 42));
      final copy = summary.copyWith(name: 'Renamed');
      expect(copy, isA<BundleWithSummary>());
      expect(copy.name, 'Renamed');
      expect(copy.linkCount, 3);
      expect(copy.totalClicks, 100);
    });
  });

  // ---- 23. bundles.delete ----

  group('bundles.delete', () {
    test('DELETEs /_/api/bundles/:id and returns DeletedResult', () async {
      final m = _mock(status: 200, body: <String, Object?>{'deleted': true});
      final result = await m.client.bundles.delete(42);
      expect(result.deleted, isTrue);
      expect(m.capture.request!.url.toString(), '$_base/_/api/bundles/42');
      expect(m.capture.request!.method, 'DELETE');
    });
  });

  // ---- 24. bundles.archive ----

  group('bundles.archive', () {
    test('POSTs /_/api/bundles/:id/archive', () async {
      final m = _mock(status: 200, body: _bundleJson(archivedAt: 9999999));
      await m.client.bundles.archive(42);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/archive',
      );
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 25. bundles.unarchive ----

  group('bundles.unarchive', () {
    test('POSTs /_/api/bundles/:id/unarchive', () async {
      final m = _mock(status: 200, body: _bundleJson());
      await m.client.bundles.unarchive(42);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/unarchive',
      );
      expect(m.capture.request!.method, 'POST');
    });
  });

  // ---- 26. bundles.analytics ----

  group('bundles.analytics', () {
    test('GETs /_/api/bundles/:id/analytics', () async {
      final m = _mock(status: 200, body: _clickStatsJson(totalClicks: 55));
      final stats = await m.client.bundles.analytics(42);
      expect(stats.totalClicks, 55);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/analytics',
      );
    });

    test('appends range param when given', () async {
      final m = _mock(status: 200, body: _clickStatsJson());
      await m.client.bundles.analytics(42, range: TimelineRange.last7d);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/analytics?range=7d',
      );
    });

    test('omits range param when not given', () async {
      final m = _mock(status: 200, body: _clickStatsJson());
      await m.client.bundles.analytics(42);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/analytics',
      );
    });
  });

  // ---- 26a. bundles.breakdown ----

  group('bundles.breakdown', () {
    test('GETs /_/api/bundles/:id/breakdown with only dimension', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      await m.client.bundles
          .breakdown(42, dimension: BreakdownDimension.countries);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/breakdown?dimension=countries',
      );
    });

    test('appends dimension, range, offset, and limit params', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      await m.client.bundles.breakdown(
        42,
        dimension: BreakdownDimension.countries,
        range: TimelineRange.last30d,
        offset: 10,
        limit: 10,
      );
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/breakdown?dimension=countries&range=30d&offset=10&limit=10',
      );
    });

    test('parses items and total', () async {
      final m = _mock(status: 200, body: _breakdownPageJson());
      final stats = await m.client.bundles
          .breakdown(42, dimension: BreakdownDimension.countries);
      expect(stats.total, 42);
      expect(stats.items.first.name, 'US');
      expect(stats.items.first.count, 5);
    });
  });

  // ---- 27. bundles.links ----

  group('bundles.links', () {
    test('GETs /_/api/bundles/:id/links', () async {
      final m = _mock(
        status: 200,
        body: <Map<String, Object?>>[_linkJson(id: 3)],
      );
      final links = await m.client.bundles.links(42);
      expect(links.length, 1);
      expect(links[0].id, 3);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/links',
      );
    });
  });

  // ---- 28. bundles.addLink ----

  group('bundles.addLink', () {
    test('POSTs /_/api/bundles/:id/links with link_id and returns AddedResult',
        () async {
      final m = _mock(status: 200, body: <String, Object?>{'added': true});
      final result = await m.client.bundles.addLink(42, 7);
      expect(result.added, isTrue);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/links',
      );
      expect(m.capture.request!.method, 'POST');
      final body = jsonDecode(m.capture.request!.body) as Map<String, Object?>;
      expect(body, <String, Object?>{'link_id': 7});
    });
  });

  // ---- 29. bundles.removeLink ----

  group('bundles.removeLink', () {
    test('DELETEs /_/api/bundles/:id/links/:linkId and returns RemovedResult',
        () async {
      final m = _mock(status: 200, body: <String, Object?>{'removed': true});
      final result = await m.client.bundles.removeLink(42, 7);
      expect(result.removed, isTrue);
      expect(
        m.capture.request!.url.toString(),
        '$_base/_/api/bundles/42/links/7',
      );
      expect(m.capture.request!.method, 'DELETE');
    });
  });

  // ---- 30. config.get ----

  group('config.get', () {
    test('GETs /_/api/config and returns shortOrigin', () async {
      final m = _mock(
        status: 200,
        body: <String, Object?>{'short_origin': 'https://c.example'},
      );
      final config = await m.client.config.get();
      expect(config.shortOrigin, 'https://c.example');
      expect(m.capture.request!.url.toString(), '$_base/_/api/config');
      expect(m.capture.request!.method, 'GET');
    });

    test('sends the Authorization header', () async {
      final m = _mock(
        status: 200,
        body: <String, Object?>{'short_origin': 'https://c.example'},
      );
      await m.client.config.get();
      expect(
        m.capture.request!.headers['Authorization'],
        'Bearer $_apiKey',
      );
    });
  });

  // ---- 31. Base URL normalization ----

  group('Base URL normalization', () {
    test('strips trailing slashes from baseUrl', () async {
      final capture = _Capture();
      final mock = MockClient((request) async {
        capture.request = request;
        return http.Response('[]', 200,
            headers: <String, String>{'content-type': 'application/json'});
      });
      final client =
          ShrtnrClient(baseUrl: '$_base/', apiKey: _apiKey, httpClient: mock);
      await client.links.list();
      expect(capture.request!.url.toString(), '$_base/_/api/links');
    });
  });

  // ---- 32. snake_case → camelCase model mapping ----

  group('snake_case to camelCase model mapping', () {
    test('Link maps snake_case fields to camelCase', () async {
      final m = _mock(
        status: 200,
        body: _linkJson(id: 99, totalClicks: 77, deltaPct: 12.5),
      );
      final link = await m.client.links.get(99);
      expect(link.totalClicks, 77);
      expect(link.deltaPct, 12.5);
      expect(link.createdBy, 'owner@example.com');
      expect(link.createdVia, 'sdk');
    });

    test('Slug maps snake_case fields to camelCase', () async {
      final m = _mock(
        status: 201,
        body:
            _slugJson(linkId: 5, slug: 'custom', isCustom: 1, disabledAt: null),
      );
      final slug = await m.client.slugs.add(5, 'custom');
      expect(slug.linkId, 5);
      expect(slug.isCustom, 1);
      expect(slug.isPrimary, 0);
      expect(slug.clickCount, 5);
      expect(slug.disabledAt, isNull);
    });

    test('Bundle maps snake_case fields to camelCase', () async {
      final m = _mock(status: 200, body: _bundleJson(archivedAt: 9999999));
      final bundle = await m.client.bundles.archive(42);
      expect(bundle.archivedAt, 9999999);
      expect(bundle.createdBy, 'owner@example.com');
      expect(bundle.createdVia, 'sdk');
    });

    test('BundleWithSummary maps flat JSON fields correctly', () async {
      final m = _mock(
        status: 200,
        body: _bundleWithSummaryJson(deltaPct: 5.0),
      );
      final b = await m.client.bundles.get(42);
      expect(b.linkCount, 3);
      expect(b.totalClicks, 100);
      expect(b.deltaPct, 5.0);
      expect(b.sparkline, <int>[10, 20, 30]);
    });

    test('TimelineData.summary maps last_* fields to camelCase', () async {
      final m = _mock(status: 200, body: _timelineJson());
      final td = await m.client.links.timeline(1);
      expect(td.summary.last24h, 1);
      expect(td.summary.last7d, 7);
      expect(td.summary.last30d, 30);
      expect(td.summary.last90d, 90);
      expect(td.summary.last1y, 365);
    });
  });

  // ---- 33. BundleAccent enum ----

  group('BundleAccent enum', () {
    test('wireValue round-trips for every member', () {
      expect(BundleAccent.orange.wireValue, 'orange');
      expect(BundleAccent.red.wireValue, 'red');
      expect(BundleAccent.green.wireValue, 'green');
      expect(BundleAccent.blue.wireValue, 'blue');
      expect(BundleAccent.purple.wireValue, 'purple');
    });

    test('fromWire parses known values', () {
      expect(BundleAccent.fromWire('orange'), BundleAccent.orange);
      expect(BundleAccent.fromWire('blue'), BundleAccent.blue);
    });

    test('fromWire throws ArgumentError for unknown value', () {
      expect(
          () => BundleAccent.fromWire('neon'), throwsA(isA<ArgumentError>()));
    });

    test('Bundle.fromJson defaults accent to orange when absent', () {
      final json = <String, Object?>{
        'id': 1,
        'name': 'test',
        'description': null,
        'icon': null,
        'archived_at': null,
        'created_via': null,
        'created_by': 'user@example.com',
        'created_at': 1000000,
        'updated_at': 1000000,
      };
      expect(Bundle.fromJson(json).accent, BundleAccent.orange);
    });
  });

  // ---- 34. TimelineRange enum ----

  group('TimelineRange enum', () {
    test('wireValue round-trips for every member', () {
      expect(TimelineRange.last24h.wireValue, '24h');
      expect(TimelineRange.last7d.wireValue, '7d');
      expect(TimelineRange.last30d.wireValue, '30d');
      expect(TimelineRange.last90d.wireValue, '90d');
      expect(TimelineRange.last1y.wireValue, '1y');
      expect(TimelineRange.all.wireValue, 'all');
    });

    test('fromWire parses known values', () {
      expect(TimelineRange.fromWire('7d'), TimelineRange.last7d);
      expect(TimelineRange.fromWire('all'), TimelineRange.all);
    });

    test('fromWire throws ArgumentError for unknown value', () {
      expect(
        () => TimelineRange.fromWire('forever'),
        throwsA(isA<ArgumentError>()),
      );
    });
  });

  // ---- 35. BundleArchivedFilter enum ----

  group('BundleArchivedFilter enum', () {
    test('wireValue maps to correct strings', () {
      expect(BundleArchivedFilter.trueValue.wireValue, 'true');
      expect(BundleArchivedFilter.activeOnly.wireValue, 'only');
      expect(BundleArchivedFilter.all.wireValue, 'all');
    });

    test('fromWire parses known values', () {
      expect(BundleArchivedFilter.fromWire('only'),
          BundleArchivedFilter.activeOnly);
      expect(BundleArchivedFilter.fromWire('all'), BundleArchivedFilter.all);
    });

    test('fromWire throws ArgumentError for unknown value', () {
      expect(
        () => BundleArchivedFilter.fromWire('1'),
        throwsA(isA<ArgumentError>()),
      );
    });
  });

  // ---- 36. Bundle.fromJson null accent ----

  group('Bundle.fromJson null accent', () {
    test('defaults to orange when accent is absent', () {
      final json = <String, Object?>{
        'id': 1,
        'name': 'Test',
        'description': null,
        'icon': null,
        // 'accent' key absent
        'archived_at': null,
        'created_via': null,
        'created_by': 'user@example.com',
        'created_at': 1000000,
        'updated_at': 1000000,
      };
      final bundle = Bundle.fromJson(json);
      expect(bundle.accent, BundleAccent.orange);
    });

    test('defaults to orange when accent is null', () {
      final json = <String, Object?>{
        'id': 1,
        'name': 'Test',
        'description': null,
        'icon': null,
        'accent': null,
        'archived_at': null,
        'created_via': null,
        'created_by': 'user@example.com',
        'created_at': 1000000,
        'updated_at': 1000000,
      };
      final bundle = Bundle.fromJson(json);
      expect(bundle.accent, BundleAccent.orange);
    });
  });

  // ---- 37. BundleWithSummary.fromJson null accent ----

  group('BundleWithSummary.fromJson null accent', () {
    test('defaults to orange when accent is absent', () {
      final json = <String, Object?>{
        'id': 1,
        'name': 'Test',
        'description': null,
        'icon': null,
        // 'accent' key absent
        'archived_at': null,
        'created_via': null,
        'created_by': 'user@example.com',
        'created_at': 1000000,
        'updated_at': 1000000,
        'link_count': 0,
        'total_clicks': 0,
        'sparkline': <int>[],
        'top_links': <dynamic>[],
      };
      final bundle = BundleWithSummary.fromJson(json);
      expect(bundle.accent, BundleAccent.orange);
    });

    test('defaults to orange when accent is null', () {
      final json = <String, Object?>{
        'id': 1,
        'name': 'Test',
        'description': null,
        'icon': null,
        'accent': null,
        'archived_at': null,
        'created_via': null,
        'created_by': 'user@example.com',
        'created_at': 1000000,
        'updated_at': 1000000,
        'link_count': 0,
        'total_clicks': 0,
        'sparkline': <int>[],
        'top_links': <dynamic>[],
      };
      final bundle = BundleWithSummary.fromJson(json);
      expect(bundle.accent, BundleAccent.orange);
    });
  });
}
