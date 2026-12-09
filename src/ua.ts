// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

/**
 * Lightweight User-Agent parsing. No dependencies.
 * Covers the major browsers and device types for analytics.
 */

export function parseDeviceType(ua: string): string {
  // Plain alternations only. A bare `Mobile` already covers "Android ...
  // Mobile". An Android UA that reaches the tablet check carries no
  // "Mobile". A `.*Mobile` scan would add nothing but quadratic CPU on long
  // headers.
  // iPad goes first: its browsers send "Mobile/15E148" like an iPhone does.
  // Safari on most iPads sends a Mac UA with no iPad token: it requests the
  // desktop site by default since iPadOS 13. Those visits count as desktop.
  // No server-side UA check can tell them from a Mac.
  if (/iPad/i.test(ua)) return "tablet";
  if (/Mobile|iPhone|iPod/i.test(ua)) return "mobile";
  if (/iPad|Android|Tablet/i.test(ua)) return "tablet";
  return "desktop";
}

export function parseOS(ua: string): string {
  // Order matters: check more specific patterns first
  if (/iPhone|iPad|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Windows/.test(ua)) return "windows";
  if (/CrOS/.test(ua)) return "chromeos";
  if (/Mac OS X|Macintosh/.test(ua)) return "macos";
  if (/Linux/.test(ua)) return "linux";
  return "other";
}

const BOT_PATTERNS = new RegExp(
  [
    "bot\\b",
    "crawl",
    "spider",
    "slurp",
    "facebookexternalhit",
    "mediapartners",
    "embedly",
    "feedfetcher",
    "whatsapp",
    "skypeuri",
    "preview",
    "curl/",
    "wget/",
    "python-requests",
    "go-http-client",
    "java/",
    "okhttp",
    "axios/",
    "node-fetch",
    "headlesschrome",
    "puppeteer",
    "phantomjs",
    "selenium",
    "lighthouse",
    "pagespeed",
  ].join("|"),
  "i",
);

export function isBot(ua: string): boolean {
  if (!ua || ua.trim() === "") return true;
  return BOT_PATTERNS.test(ua);
}

export function parseBrowser(ua: string): string {
  // Order matters: check more specific patterns first
  // The iOS builds carry their own tokens: EdgiOS, CriOS, FxiOS, and OPT
  // (older OPiOS) for Opera.
  if (/Edg(?:A|iOS)?\//.test(ua)) return "Edge";
  if (/OPR\/|Opera|OPT\/|OPiOS\//.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/YaBrowser\//.test(ua)) return "Yandex";
  if (/Brave/.test(ua)) return "Brave";
  if (/Vivaldi\//.test(ua)) return "Vivaldi";
  // The Google app embeds a browser engine and names itself GSA/.
  if (/GSA\//.test(ua)) return "Google App";
  if (/CriOS\//.test(ua)) return "Chrome";
  if (/FxiOS\//.test(ua)) return "Firefox";
  if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return "Chrome";
  if (/Chromium\//.test(ua)) return "Chromium";
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return "Safari";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/MSIE|Trident/.test(ua)) return "IE";
  return "Other";
}
