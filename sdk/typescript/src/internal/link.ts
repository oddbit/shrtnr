// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

import type { Link } from "../models";

/**
 * Fills in the fields a link, or each link of a list, arrived without. A
 * deployment older than a field answers without it, and the SDK can be
 * upgraded before the Worker is redeployed.
 *
 * - `shortOrigin`: the origin of the client's base URL, the origin such a
 *   deployment hands out.
 * - `disabledAt`: null. Such a deployment records a disable in `expiresAt`.
 */
export function withLinkDefaults<T extends Link | Link[]>(value: T, origin: string): T {
  const fill = (link: Link): Link => ({ ...link, shortOrigin: link.shortOrigin || origin, disabledAt: link.disabledAt ?? null });
  return (Array.isArray(value) ? value.map(fill) : fill(value)) as T;
}
