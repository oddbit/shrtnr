// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

import type { Link } from "./types";

/**
 * Whether a link refuses to redirect at `now`: its owner disabled it, or its
 * expiry has passed. A link is off from the second expires_at names, as the
 * redirect has it, and a stored 0 is an expiry, not "none".
 */
export function isLinkOff(link: Pick<Link, "disabled_at" | "expires_at">, now: number): boolean {
  return link.disabled_at != null || (link.expires_at != null && link.expires_at <= now);
}
