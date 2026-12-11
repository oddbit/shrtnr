// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

import type { FC } from "hono/jsx";
import type { Bundle, LinkWithSlugs, ClickStats, TimelineRange } from "../types";
import type { TranslateFn } from "../i18n";
import { countryName } from "../country";
import { escHtml } from "../escape";
import { formatAvgPerDay } from "../services/trends";
import { fmtNumber } from "../i18n/format";
import { pickPrimarySlug } from "../slugs";
import { isLinkOff } from "../link-state";
import { ACCESS_METHOD_OPTIONS, fillMissingOptions } from "../analytics-fill";

const StatBar: FC<{
  name: string;
  count: number;
  max: number;
  color: string;
  lang: string;
  icon?: string;
  flag?: string;
  mono?: boolean;
}> = ({ name, count, max, color, lang, icon, flag, mono }) => {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  return (
    <div class="stat-row">
      <div class={`name${mono ? " mono" : ""}`}>
        {flag && <span class="flag">{flag}</span>}
        {icon && <span aria-hidden="true" class="icon">{icon}</span>}
        <span class="label">{name}</span>
      </div>
      <div class="right">
        <span class="count">{fmtNumber(count, lang)}</span>
        <span class="pct">{pct}%</span>
      </div>
      <div class="bar"><div class={`fill ${color}`} style={`width:${pct}%`} /></div>
    </div>
  );
};

function deviceIcon(name: string): string {
  if (name === "mobile") return "phone_android";
  if (name === "tablet") return "tablet";
  return "computer";
}

function linkModeIcon(name: string): string {
  if (name === "qr") return "qr_code_2";
  return "link";
}

function osIcon(name: string): string {
  if (name === "ios") return "phone_iphone";
  if (name === "macos") return "laptop_mac";
  if (name === "android") return "android";
  if (name === "windows") return "desktop_windows";
  if (name === "linux" || name === "chromeos") return "computer";
  return "devices";
}

type Props = {
  link: LinkWithSlugs;
  // Slugs with at least one click over the link's life, with no filter. The
  // counts in `link` follow the viewer's range and filters. They would offer
  // Delete on a link the server refuses to delete.
  clickedSlugs: ReadonlySet<string>;
  analytics: ClickStats;
  bundles?: Bundle[];
  t: TranslateFn;
  lang: string;
  identity: string;
  initialRange: TimelineRange;
};

export const LinkDetailPage: FC<Props> = ({ link, clickedSlugs, analytics, bundles = [], t, lang, identity, initialRange }) => {
  const now = Math.floor(Date.now() / 1000);
  // Off while disabled and from the second expires_at names, as the redirect
  // has it. The page shows one Disabled state and one Enable action for both.
  const isOff = isLinkOff(link, now);
  const isOwner = identity === link.created_by;

  const primarySlug = pickPrimarySlug(link.slugs);
  const displaySlug = primarySlug?.slug || "";
  const randomSlug = link.slugs.find((s) => !s.is_custom);
  const custom = link.slugs.filter((s) => s.is_custom);
  const hasMultipleSlugs = custom.length > 0;

  // The delete guard counts a link's clicks through its slugs.
  const linkEverClicked = clickedSlugs.size > 0;

  const maxSlugClicks = Math.max(1, link.slugs.reduce((s, slug) => s + slug.click_count, 0));

  // Denominators for the paginated panels: the sum of page one (the top
  // entries). The client reuses these so later pages' bars stay comparable.
  const countryDenom = analytics.countries.reduce((s, i) => s + i.count, 0) || 1;
  const hostDenom = analytics.referrer_hosts.reduce((s, i) => s + i.count, 0) || 1;
  const srcDenom = analytics.referrers.reduce((s, i) => s + i.count, 0) || 1;

  return (
    <>
      <div class="detail-header">
        <a href="/_/admin/links" class="detail-back" aria-label={t("linkDetail.backToLinks")}>
          <span aria-hidden="true" class="icon icon-lg">arrow_back</span>
        </a>
        <h1 class="page-title">{t("linkDetail.title")}</h1>
        <div class="timeline-range-selector" id="timeline-range" data-link-id={link.id} data-initial-range={initialRange}>
          {(["24h", "7d", "30d", "90d", "1y", "all"] as const).map((r) => (
            <button
              class={`timeline-range-btn${r === initialRange ? " active" : ""}`}
              data-range={r}
              onclick={`loadAnalytics(${link.id}, '${r}', true)`}
            >
              {t(`range.${r}` as const)}
            </button>
          ))}
        </div>
        <div class="detail-menu-anchor">
          <button
            class="btn btn-ghost btn-sm"
            onclick="toggleDetailMenu()"
            aria-label={t("linkDetail.moreActions")}
          >
            <span aria-hidden="true" class="icon icon-lg">more_vert</span>
          </button>
          <div class="detail-menu" id="detail-menu" style="display:none">
            <button class="detail-menu-item" onclick={`showAddSlugModal(${link.id})`}>
              <span aria-hidden="true" class="icon">add_link</span> {t("linkDetail.addCustomSlug")}
            </button>
            <button class="detail-menu-item" onclick={`showAddToBundleModal(${link.id})`}>
              <span aria-hidden="true" class="icon">inventory_2</span> {t("linkDetail.addToBundle")}
            </button>
            {isOwner && hasMultipleSlugs && (
              <button class="detail-menu-item" onclick={`showChangePrimaryModal(${link.id})`}>
                <span aria-hidden="true" class="icon">star</span> {t("linkDetail.changePrimary")}
              </button>
            )}
            <button class="detail-menu-item" data-duplicate-link={link.id} data-duplicate-url={link.url}>
              <span aria-hidden="true" class="icon">content_copy</span> {t("linkDetail.duplicate")}
            </button>
            {isOwner && (
              <>
                <div class="detail-menu-divider" />
                {isOff ? (
                  <button class="detail-menu-item" onclick={`showEnableLinkModal(${link.id})`}>
                    <span aria-hidden="true" class="icon">check_circle</span> {t("linkDetail.enable")}
                  </button>
                ) : !linkEverClicked ? (
                  <button class="detail-menu-item detail-menu-danger" onclick={`showDeleteLinkModal(${link.id})`}>
                    <span aria-hidden="true" class="icon">delete</span> {t("linkDetail.delete")}
                  </button>
                ) : (
                  <button class="detail-menu-item detail-menu-danger" onclick={`showDisableLinkModal(${link.id})`}>
                    <span aria-hidden="true" class="icon">block</span> {t("linkDetail.disable")}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {bundles.length > 0 && (
        <div class="bundle-chips-row">
          {bundles.map((b) => (
            <a
              href={`/_/admin/bundles/${b.id}`}
              class={`bundle-chip accent-${b.accent}`}
              title={b.description || b.name}
            >
              <span aria-hidden="true" class="icon">{b.icon ?? "inventory_2"}</span>
              <span>{b.name}</span>
            </a>
          ))}
        </div>
      )}

      <div class="detail-hero">
        <div class="left">
          <div class="label" id="label-display" onclick={`beginEditLabel(${link.id})`}>
            {link.label ? (
              <span class="inline-edit-value">{link.label}</span>
            ) : (
              <span class="inline-edit-placeholder">{t("linkDetail.setLabel")}</span>
            )}
            <span aria-hidden="true" class="icon inline-edit-icon">edit</span>
          </div>
          <div class="inline-edit-form" id="label-form" style="display:none">
            <input
              class="form-input form-input-sm"
              id="detail-label"
              aria-label={t("linkDetail.setLabel")}
              value={link.label || ""}
              placeholder={t("linkDetail.labelPlaceholder")}
              onkeydown={`if(event.key==='Enter')saveDetailLabel(${link.id});if(event.key==='Escape')cancelEditLabel();`}
            />
            <button class="inline-edit-btn confirm" onclick={`saveDetailLabel(${link.id})`} aria-label={t("linkDetail.save")}>
              <span aria-hidden="true" class="icon">check</span>
            </button>
            <button class="inline-edit-btn cancel" onclick="cancelEditLabel()" aria-label={t("linkDetail.cancel")}>
              <span aria-hidden="true" class="icon">close</span>
            </button>
          </div>
          {isOff && (
            <div class="disabled-badge mb-sm">{t("linkDetail.disabled")}</div>
          )}
          <div class="short-url-row">
            <span
              class={`short-url${isOff ? " dimmed" : ""}`}
              data-copy-slug={displaySlug}
            >
              <span aria-hidden="true" class="icon">link</span>{displaySlug}
            </span>
            <button
              class="btn-icon"
              data-copy-slug={displaySlug}
              title={t("linkDetail.copy")}
            >
              <span aria-hidden="true" class="icon">content_copy</span>
            </button>
            <button
              class="btn-icon"
              onclick={`showQRModal(${link.id}, '${escHtml(displaySlug)}')`}
              title={t("linkDetail.qr")}
            >
              <span aria-hidden="true" class="icon">qr_code_2</span>
            </button>
          </div>
          <a class="dest" href={link.url} target="_blank" rel="noopener noreferrer">
            <span aria-hidden="true" class="icon">open_in_new</span>{link.url}
          </a>
          <div class="meta-row">
            {link.created_by && link.created_by !== "anonymous" && (
              <span class="m">
                <span aria-hidden="true" class="icon">person</span>
                {t("linkDetail.createdBy")} <strong>{link.created_by}</strong>
              </span>
            )}
            <span class="m">
              <span aria-hidden="true" class="icon">schedule</span>
              {t("linkDetail.createdOn")}{" "}
              <strong>
                {new Date(link.created_at * 1000).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" })}
              </strong>
            </span>
            <span class="m inline-edit" id="expiry-display" onclick={`beginEditExpiry(${link.id})`}>
              <span aria-hidden="true" class="icon">event_busy</span>
              {/* != null, not truthiness: epoch 0 is an expiry, and the
                  redirect treats it as one. The Worker formats in UTC, so the
                  client repaints the date in the viewer's zone from the
                  instant (data-local-date), the zone the editor works in. */}
              {link.expires_at != null ? (
                <strong data-local-date={link.expires_at}>
                  {new Date(link.expires_at * 1000).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" })}
                </strong>
              ) : (
                t("linkDetail.neverExpires")
              )}
              <span aria-hidden="true" class="icon inline-edit-icon">edit</span>
            </span>
            <div class="inline-edit-form expiry-form" id="expiry-form" style="display:none">
              {/* The instant, not a wall-clock string: the Worker renders in
                  UTC and a datetime-local input is read in the viewer's zone,
                  so a prefilled value moved the expiry by the UTC offset on
                  every save. The client fills the field (beginEditExpiry). */}
              <input
                class="form-input form-input-sm"
                id="detail-expires"
                aria-label={t("linkDetail.expiresAt")}
                type="datetime-local"
                data-expires-at={link.expires_at ?? ""}
              />
              <button class="inline-edit-btn confirm" onclick={`saveDetailExpiry(${link.id})`} aria-label={t("linkDetail.save")}>
                <span aria-hidden="true" class="icon">check</span>
              </button>
              {link.expires_at != null && (
                <button
                  class="btn btn-ghost btn-sm"
                  onclick={`clearDetailExpiry(${link.id})`}
                >
                  {t("linkDetail.clear")}
                </button>
              )}
              <button class="inline-edit-btn cancel" onclick="cancelEditExpiry()" aria-label={t("linkDetail.cancel")}>
                <span aria-hidden="true" class="icon">close</span>
              </button>
            </div>
            {link.created_via && (
              <span class="m">
                <span aria-hidden="true" class="icon">api</span>
                {t("linkDetail.via")} <strong>{link.created_via}</strong>
              </span>
            )}
          </div>
        </div>
        <div class="right">
          <div class="hero-metric accent">
            <div class="n" id="hero-total-clicks">{fmtNumber(analytics.total_clicks, lang)}</div>
            <div class="l">{t("linkDetail.totalClicks")}</div>
          </div>
          <div class="hero-metric">
            <div class="n" id="hero-avg-per-day" data-created-at={link.created_at}>
              {formatAvgPerDay(analytics.total_clicks, initialRange, link.created_at, now)}
            </div>
            <div class="l">{t("linkDetail.avgPerDay")}</div>
          </div>
          <div class="hero-metric">
            <div class="n" id="hero-num-countries">{analytics.num_countries}</div>
            <div class="l">{t("linkDetail.countries")}</div>
          </div>
          <div class="hero-metric">
            <div class="n" id="hero-num-domains">{analytics.num_referrer_hosts}</div>
            <div class="l">{t("linkDetail.domains")}</div>
          </div>
        </div>
      </div>

      {/* Slugs management section */}
      <div class="bento-card mb-lg">
        <div class="bento-label">{t("linkDetail.slugs")}</div>
        <div class="slugs-table">
          {[...link.slugs].sort((a, b) => a.is_custom - b.is_custom).map((s) => {
            const slugDisabled = !!s.disabled_at;
            const effectivelyDisabled = slugDisabled || isOff;
            const isPrimary = s.is_primary === 1;
            const isCustom = s.is_custom === 1;
            const everClicked = clickedSlugs.has(s.slug);
            const canDelete = isOwner && isCustom && !everClicked && !slugDisabled;
            const canDisable = isOwner && isCustom && !slugDisabled && everClicked;
            const canEnable = isOwner && isCustom && slugDisabled;
            const pct = maxSlugClicks > 0 ? ((s.click_count / maxSlugClicks) * 100).toFixed(0) : "0";

            return (
              <div class={`slugs-row${effectivelyDisabled ? " slugs-row-disabled" : ""}${isPrimary ? " slugs-row-primary" : ""}`} data-slug-id={s.slug}>
                <div class="slugs-row-actions-left">
                  {!effectivelyDisabled && (
                    <>
                      <button
                        class="btn-icon"
                        data-copy-slug={s.slug}
                        title={t("linkDetail.copy")}
                      >
                        <span aria-hidden="true" class="icon icon-md">content_copy</span>
                      </button>
                      <button
                        class="btn-icon"
                        onclick={`showQRModal(${link.id}, '${escHtml(s.slug)}')`}
                        title={t("linkDetail.qr")}
                      >
                        <span aria-hidden="true" class="icon icon-md">qr_code_2</span>
                      </button>
                    </>
                  )}
                </div>

                <div class="slugs-row-slug">
                  <span class="slug-row-text">{s.slug}</span>
                  {isPrimary && (
                    <span class="slug-badge-primary" title={t("linkDetail.primarySlug")}>
                      <span aria-hidden="true" class="icon icon-xxs">star</span>
                    </span>
                  )}
                  {!isCustom && (
                    <span class="slug-badge-auto" title={t("linkDetail.autoGenerated")}>{t("linkDetail.autoGeneratedBadge")}</span>
                  )}
                </div>

                <div class="slugs-row-bar-container">
                  <div class="slugs-row-bar">
                    <div
                      class="slugs-row-fill orange"
                      data-slug-fill={s.slug}
                      style={`width:${pct}%`}
                    />
                  </div>
                </div>

                <div class="slugs-row-count" data-slug-count={s.slug}>{s.click_count}</div>

                <div class="slugs-row-actions-right">
                  {canDelete && (
                    <button
                      class="btn-icon btn-icon-danger"
                      onclick={`confirmDeleteSlug(${link.id}, '${escHtml(s.slug)}')`}
                      title={t("linkDetail.deleteSlug")}
                    >
                      <span aria-hidden="true" class="icon icon-md">delete</span>
                    </button>
                  )}
                  {canDisable && (
                    <button
                      class="btn-icon btn-icon-danger"
                      onclick={`confirmDisableSlug(${link.id}, '${escHtml(s.slug)}')`}
                      title={t("linkDetail.disableSlug")}
                    >
                      <span aria-hidden="true" class="icon icon-md">block</span>
                    </button>
                  )}
                  {canEnable && (
                    <button
                      class="btn-icon"
                      onclick={`confirmEnableSlug(${link.id}, '${escHtml(s.slug)}')`}
                      title={t("linkDetail.enableSlug")}
                    >
                      <span aria-hidden="true" class="icon icon-md">check_circle</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div class="detail-analytics" data-resource-kind="links" data-resource-id={link.id} data-range={initialRange}>
        <div class="detail-analytics-left">
          <div class="bento-card timeline-card">
            <div class="timeline-head">
              <div class="timeline-head-main">
                <div class="bento-label">{t("linkDetail.clicksOverTime")}</div>
                <div class="timeline-total-row">
                  <span class="timeline-total" id="timeline-total">{fmtNumber(analytics.total_clicks, lang)}</span>
                  <span class="timeline-total-label">{t("linkDetail.clicksInRange")}</span>
                </div>
              </div>
            </div>
            <div class="timeline-chart" id="timeline-chart">
              <div class="empty-card-hint">{t("linkDetail.noClickData")}</div>
            </div>
          </div>

          <div class="bento-card" id="card-countries" data-stat-dimension="countries" data-stat-total={analytics.num_countries} data-stat-denom={countryDenom}>
            <div class="bento-head">
              <div class="bento-label">{t("linkDetail.countries")}</div>
              {analytics.num_countries > 0 && (
                <div class="bento-count" id="count-countries">{fmtNumber(analytics.num_countries, lang)}</div>
              )}
            </div>
            <div class="stat-card-body">
              {analytics.countries.length > 0 ? (
                analytics.countries.map((c) => (
                  <StatBar
                    name={countryName(c.name, lang)}
                    flag={c.name}
                    count={c.count}
                    max={countryDenom}
                    color="orange"
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>

          <div class="bento-card" id="card-domains" data-stat-dimension="referrer_hosts" data-stat-total={analytics.num_referrer_hosts} data-stat-denom={hostDenom}>
            <div class="bento-head">
              <div class="bento-label">{t("linkDetail.domains")}</div>
              {analytics.num_referrer_hosts > 0 && (
                <div class="bento-count" id="count-domains">{fmtNumber(analytics.num_referrer_hosts, lang)}</div>
              )}
            </div>
            <div class="stat-card-body">
              {analytics.referrer_hosts.length > 0 ? (
                analytics.referrer_hosts.map((r) => (
                  <StatBar
                    name={r.name}
                    count={r.count}
                    max={hostDenom}
                    color="mint"
                    mono
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>

          <div class="bento-card" id="card-sources" data-stat-dimension="referrers" data-stat-total={analytics.num_referrers} data-stat-denom={srcDenom}>
            <div class="bento-head">
              <div class="bento-label">{t("linkDetail.sources")}</div>
              {analytics.num_referrers > 0 && (
                <div class="bento-count" id="count-sources">{fmtNumber(analytics.num_referrers, lang)}</div>
              )}
            </div>
            <div class="stat-card-body">
              {analytics.referrers.length > 0 ? (
                analytics.referrers.map((r) => (
                  <StatBar
                    name={r.name}
                    count={r.count}
                    max={srcDenom}
                    color="mint"
                    mono
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>
        </div>

        <div class="detail-analytics-right">
          <div class="bento-card" id="card-link-modes">
            <div class="bento-label">{t("linkDetail.linkModes")}</div>
            <div class="stat-card-body">
              {(() => {
                const modes = fillMissingOptions(analytics.link_modes, ACCESS_METHOD_OPTIONS);
                const modeMax = modes.reduce((s, i) => s + i.count, 0);
                return modes.map((m) => (
                  <StatBar
                    name={m.name}
                    count={m.count}
                    max={modeMax}
                    color="orange"
                    icon={linkModeIcon(m.name)}
                    lang={lang}
                  />
                ));
              })()}
            </div>
          </div>

          <div class="bento-card" id="card-devices">
            <div class="bento-label">{t("linkDetail.devices")}</div>
            <div class="stat-card-body">
              {analytics.devices.length > 0 ? (
                analytics.devices.map((d) => (
                  <StatBar
                    name={d.name}
                    count={d.count}
                    max={analytics.devices.reduce((s, i) => s + i.count, 0)}
                    color="orange"
                    icon={deviceIcon(d.name)}
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>

          <div class="bento-card" id="card-os">
            <div class="bento-head">
              <div class="bento-label">{t("linkDetail.os")}</div>
              {analytics.num_os > 0 && (
                <div class="bento-count" id="count-os">{fmtNumber(analytics.num_os, lang)}</div>
              )}
            </div>
            <div class="stat-card-body">
              {analytics.os.length > 0 ? (
                analytics.os.map((o) => (
                  <StatBar
                    name={o.name}
                    count={o.count}
                    max={analytics.os.reduce((s, i) => s + i.count, 0)}
                    color="mint"
                    icon={osIcon(o.name)}
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>

          <div class="bento-card" id="card-browsers">
            <div class="bento-head">
              <div class="bento-label">{t("linkDetail.browsers")}</div>
              {analytics.num_browsers > 0 && (
                <div class="bento-count" id="count-browsers">{fmtNumber(analytics.num_browsers, lang)}</div>
              )}
            </div>
            <div class="stat-card-body">
              {analytics.browsers.length > 0 ? (
                analytics.browsers.map((b) => (
                  <StatBar
                    name={b.name}
                    count={b.count}
                    max={analytics.browsers.reduce((s, i) => s + i.count, 0)}
                    color="mint"
                    lang={lang}
                  />
                ))
              ) : (
                <div class="muted-hint">{t("linkDetail.noData")}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
