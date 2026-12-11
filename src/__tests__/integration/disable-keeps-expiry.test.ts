// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

// Disable and enable switch a link off and on. They leave the expiry its
// owner set alone (issue #70). Disable used to write the current second into
// expires_at and enable wrote null, so a link created to expire in six months
// came back from a disable and enable round trip with no expiry at all.
//
// A link is off while its owner has it disabled or once its expiry has
// passed. The admin UI shows one Disabled state and one Enable action for
// both, so enable must make either kind resolve again.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { env, SELF } from "cloudflare:test";
import { applyMigrations, resetData } from "../setup";
import { LinkRepository } from "../../db";
import { addCustomSlugToLink, createLink, disableLink, disableSlug, enableLink, enableSlug, updateLink } from "../../services/link-management";
import type { LinkWithSlugs } from "../../types";

const OWNER = "dev@local";

beforeAll(applyMigrations);
beforeEach(resetData);

const nowSec = () => Math.floor(Date.now() / 1000);
const SIX_MONTHS = 183 * 24 * 3600;

async function status(slug: string): Promise<number> {
  const res = await SELF.fetch(new Request(`https://shrtnr.test/${slug}`, { redirect: "manual" }));
  await res.body?.cancel();
  return res.status;
}

async function html(path: string): Promise<string> {
  const res = await SELF.fetch(new Request(`https://shrtnr.test${path}`));
  expect(res.status).toBe(200);
  return res.text();
}

async function created(expires_at?: number): Promise<LinkWithSlugs> {
  const res = await createLink(env, { url: "https://example.com/campaign", expires_at, created_by: OWNER });
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

function data<T>(res: { ok: true; data: T } | { ok: false; error: string }): T {
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

const slugOf = (link: LinkWithSlugs) => link.slugs[0].slug;

describe("a disable and enable round trip", () => {
  it("keeps an expiry set at create", async () => {
    const expiry = nowSec() + SIX_MONTHS;
    const link = await created(expiry);

    const disabled = data(await disableLink(env, link.id, OWNER));
    expect(disabled.expires_at).toBe(expiry);
    expect(disabled.disabled_at).not.toBeNull();
    expect(await status(slugOf(link))).toBe(404);

    const enabled = data(await enableLink(env, link.id, OWNER));
    expect(enabled.expires_at).toBe(expiry);
    expect(enabled.disabled_at).toBeNull();
    expect(await status(slugOf(link))).toBe(301);
  });

  it("keeps an expiry set at update", async () => {
    const link = await created();
    const expiry = nowSec() + SIX_MONTHS;
    data(await updateLink(env, link.id, { expires_at: expiry }, OWNER));

    data(await disableLink(env, link.id, OWNER));
    const enabled = data(await enableLink(env, link.id, OWNER));
    expect(enabled.expires_at).toBe(expiry);
    expect((await LinkRepository.getById(env.DB, link.id))!.expires_at).toBe(expiry);
  });

  it("keeps no expiry as no expiry", async () => {
    const link = await created();
    expect(data(await disableLink(env, link.id, OWNER)).expires_at).toBeNull();
    expect(data(await enableLink(env, link.id, OWNER)).expires_at).toBeNull();
    expect(await status(slugOf(link))).toBe(301);
  });
});

describe("enable on a link whose expiry has passed", () => {
  // The UI offers Enable for an expired link as for a disabled one. A past
  // expiry would keep the link off, so enable clears it.
  it("clears the past expiry, so the link resolves again", async () => {
    const link = await created(nowSec() - 60);
    expect(await status(slugOf(link))).toBe(404);

    const enabled = data(await enableLink(env, link.id, OWNER));
    expect(enabled.expires_at).toBeNull();
    expect(enabled.disabled_at).toBeNull();
    expect(await status(slugOf(link))).toBe(301);
  });

  it("clears both when the expiry passed while the link was disabled", async () => {
    const link = await created(nowSec() + SIX_MONTHS);
    data(await disableLink(env, link.id, OWNER));
    await env.DB.prepare("UPDATE links SET expires_at = ? WHERE id = ?").bind(nowSec() - 60, link.id).run();

    const enabled = data(await enableLink(env, link.id, OWNER));
    expect(enabled.expires_at).toBeNull();
    expect(enabled.disabled_at).toBeNull();
    expect(await status(slugOf(link))).toBe(301);
  });
});

describe("a disabled link stays disabled until enabled", () => {
  it("through an expiry edit", async () => {
    const link = await created();
    data(await disableLink(env, link.id, OWNER));

    const later = nowSec() + SIX_MONTHS;
    const updated = data(await updateLink(env, link.id, { expires_at: later }, OWNER));
    expect(updated.expires_at).toBe(later);
    expect(updated.disabled_at).not.toBeNull();
    expect(await status(slugOf(link))).toBe(404);
  });

  it("through clearing the expiry", async () => {
    const link = await created(nowSec() + SIX_MONTHS);
    data(await disableLink(env, link.id, OWNER));

    const updated = data(await updateLink(env, link.id, { expires_at: null }, OWNER));
    expect(updated.expires_at).toBeNull();
    expect(updated.disabled_at).not.toBeNull();
    expect(await status(slugOf(link))).toBe(404);
  });

  it("through a URL edit", async () => {
    const link = await created();
    data(await disableLink(env, link.id, OWNER));
    data(await updateLink(env, link.id, { url: "https://example.com/moved" }, OWNER));
    expect(await status(slugOf(link))).toBe(404);
  });

  it("on a custom slug added while it is disabled", async () => {
    const link = await created();
    data(await disableLink(env, link.id, OWNER));
    data(await addCustomSlugToLink(env, link.id, { slug: "late-slug" }));
    expect(await status("late-slug")).toBe(404);

    data(await enableLink(env, link.id, OWNER));
    expect(await status("late-slug")).toBe(301);
  });

  it("on a custom slug disabled and enabled on its own meanwhile", async () => {
    const link = await created();
    data(await addCustomSlugToLink(env, link.id, { slug: "own-slug" }));
    data(await disableLink(env, link.id, OWNER));
    data(await disableSlug(env, link.id, "own-slug", OWNER));
    data(await enableSlug(env, link.id, "own-slug", OWNER));
    expect(await status("own-slug")).toBe(404);
    expect(await status(slugOf(link))).toBe(404);
  });

  it("also when the redirect reads D1, not the cache", async () => {
    const link = await created(nowSec() + SIX_MONTHS);
    data(await disableLink(env, link.id, OWNER));
    await env.SLUG_KV.delete(slugOf(link));
    expect(await status(slugOf(link))).toBe(404);
  });
});

describe("a disabled link with a future expiry in the admin", () => {
  it("lists under Disabled, not Active", async () => {
    const link = await created(nowSec() + SIX_MONTHS);
    data(await disableLink(env, link.id, OWNER));

    expect(await LinkRepository.count(env.DB, { status: "disabled" })).toBe(1);
    expect(await LinkRepository.count(env.DB, { status: "active" })).toBe(0);
    expect(await html("/_/admin/links")).not.toContain(`data-copy-slug="${slugOf(link)}"`);
    const listed = await html("/_/admin/links?filter=disabled");
    expect(listed).toContain(`data-copy-slug="${slugOf(link)}"`);
    expect(listed).toContain("slug-chip-disabled");
  });

  it("shows the Disabled badge, offers Enable and still shows its expiry", async () => {
    const expiry = nowSec() + SIX_MONTHS;
    const link = await created(expiry);
    data(await disableLink(env, link.id, OWNER));

    const page = await html(`/_/admin/links/${link.id}`);
    expect(page).toContain("disabled-badge");
    expect(page).toContain(`showEnableLinkModal(${link.id})`);
    expect(page).not.toContain(`showDisableLinkModal(${link.id})`);
    expect(page).toContain(`data-local-date="${expiry}"`);
    expect(page).toContain(`data-expires-at="${expiry}"`);
  });
});
