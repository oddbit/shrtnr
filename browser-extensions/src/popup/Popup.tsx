// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0
//
// Toolbar popup. State machine driven by the shorten flow: every popup
// open re-runs config check + active tab read + shortenUrl(). The server
// returns the existing link for a URL it already knows, so reopening the
// popup on the same page never creates a duplicate. Errors are terminal
// until the user clicks Retry or Open settings.

import { useEffect, useMemo, useState } from "preact/hooks";
import { getConfig } from "../storage";
import { shortenUrl, getQrSvg, addCustomSlug, isShortenable, type ShortenResult } from "../api";
import { ExtensionError, logError, type ErrorCategory } from "../errors";
import { copyText } from "../clipboard";
import { COPY_CONFIRM_DURATION_MS, MAX_SLUG_LENGTH } from "../constants";
import { listRecent, recordRecent, type RecentLink } from "../recent";
import { ConfigForm } from "../components/ConfigForm";
import { DeployCta } from "../components/DeployCta";
import { createTranslateFn, detectLanguage, type SupportedLanguage, type TranslateFn } from "../i18n";
import { hostFromUrl } from "../url";

type QrState = {
  visible: boolean;
  svg: string | null;
  loading: boolean;
  error: ErrorCategory | null;
};

type SlugState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "error"; category: ErrorCategory; serverMessage?: string };

type SuccessState = {
  kind: "success";
  link: ShortenResult;
  /** The page that was shortened. Shown in the recent list. */
  pageUrl: string;
  baseUrl: string;
  qr: QrState;
  /** Set once a custom slug is added, so the QR encodes that slug rather than the primary one. */
  qrSlug?: string;
  copyStatus: "fresh" | "stale" | "failed";
  slugDraft: string;
  slugState: SlugState;
  recent: RecentLink[];
};

type State =
  | { kind: "loading" }
  | { kind: "not-configured" }
  | SuccessState
  | {
      kind: "error";
      category: ErrorCategory;
      serverMessage?: string;
      baseUrl?: string;
      recent: RecentLink[];
    };

const IDLE_QR: QrState = { visible: false, svg: null, loading: false, error: null };

async function getActiveTabUrl(): Promise<string | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab?.url ?? null;
  } catch {
    return null;
  }
}

// A validation error whose server sent no text (a proxy's HTML 400, say)
// has nothing to fill `{message}` with, so it takes the generic wording.
function errorMessageKey(category: ErrorCategory, serverMessage?: string): string {
  if (category === "validation" && !serverMessage) return "error.validationGeneric";
  return categoryToMessageKey(category);
}

function categoryToMessageKey(category: ErrorCategory): string {
  switch (category) {
    case "internal-page":
      return "error.internalPage";
    case "unparseable-url":
      return "error.unparseable";
    case "network":
      return "error.network";
    case "unauthorized":
      return "error.unauthorized";
    case "forbidden":
      return "error.forbidden";
    case "not-found":
      return "error.notFound";
    case "conflict":
      return "error.conflict";
    case "rate-limited":
      return "error.rateLimited";
    case "server":
      return "error.server";
    case "validation":
      return "error.validation";
    case "slug-invalid":
      return "error.slugInvalid";
  }
}

function toRecent(link: ShortenResult, pageUrl: string): RecentLink {
  return { id: link.id, slug: link.slug, shortUrl: link.shortUrl, url: pageUrl, createdAt: Date.now() };
}

/** `lang` comes from the entry point, which tags <html lang> with the same value. */
export function Popup({ lang }: { lang?: SupportedLanguage } = {}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const t = useMemo<TranslateFn>(() => createTranslateFn(lang ?? detectLanguage()), [lang]);

  async function runFlow() {
    setState({ kind: "loading" });
    const [config, tabUrl] = await Promise.all([getConfig(), getActiveTabUrl()]);
    if (!config) {
      setState({ kind: "not-configured" });
      return;
    }
    if (!tabUrl) {
      setState({
        kind: "error",
        category: "unparseable-url",
        baseUrl: config.baseUrl,
        recent: await listRecent(),
      });
      return;
    }
    if (!isShortenable(tabUrl)) {
      setState({
        kind: "error",
        category: "internal-page",
        baseUrl: config.baseUrl,
        recent: await listRecent(),
      });
      return;
    }
    try {
      const link = await shortenUrl(tabUrl);
      setState({
        kind: "success",
        link,
        pageUrl: tabUrl,
        baseUrl: config.baseUrl,
        qr: IDLE_QR,
        copyStatus: "fresh",
        slugDraft: "",
        slugState: { kind: "idle" },
        recent: [],
      });
      const [recent] = await Promise.all([
        recordRecent(toRecent(link, tabUrl)),
        copyText(link.shortUrl).catch(() => {
          setState((prev) => (prev.kind === "success" ? { ...prev, copyStatus: "failed" } : prev));
        }),
      ]);
      setState((prev) => (prev.kind === "success" ? { ...prev, recent } : prev));
    } catch (err) {
      // The shorten failed, so nothing was recorded this time. Load the
      // stored list anyway: the earlier links stay reachable from the
      // error screen instead of vanishing with the failure.
      const recent = await listRecent();
      if (err instanceof ExtensionError) {
        logError(err.category, err.status);
        setState({
          kind: "error",
          category: err.category,
          serverMessage: err.serverMessage,
          baseUrl: config.baseUrl,
          recent,
        });
      } else {
        logError("server", undefined);
        setState({ kind: "error", category: "server", baseUrl: config.baseUrl, recent });
      }
    }
  }

  useEffect(() => {
    runFlow();
  }, []);

  useEffect(() => {
    if (state.kind !== "success" || state.copyStatus !== "fresh") return;
    const timeout = setTimeout(() => {
      setState((prev) =>
        prev.kind === "success" && prev.copyStatus === "fresh"
          ? { ...prev, copyStatus: "stale" }
          : prev,
      );
    }, COPY_CONFIRM_DURATION_MS);
    return () => clearTimeout(timeout);
  }, [state.kind, state.kind === "success" ? state.copyStatus : null]);

  function openOptions() {
    void chrome.runtime.openOptionsPage();
  }

  // Every write after an await goes through the updater form. The QR fetch
  // and the recent-list write land concurrently, so spreading the render
  // closure's `state` here would roll their results back.
  async function copyAgain() {
    if (state.kind !== "success") return;
    const shortUrl = state.link.shortUrl;
    try {
      await copyText(shortUrl);
      setState((prev) => (prev.kind === "success" ? { ...prev, copyStatus: "fresh" } : prev));
    } catch {
      setState((prev) => (prev.kind === "success" ? { ...prev, copyStatus: "failed" } : prev));
    }
  }

  async function toggleQr() {
    if (state.kind !== "success") return;
    if (state.qr.visible) {
      setState((prev) =>
        prev.kind === "success" ? { ...prev, qr: { ...prev.qr, visible: false } } : prev,
      );
      return;
    }
    // A cached answer, or a request still in flight, needs no second fetch:
    // reopening is enough, and the answer in flight lands in the open panel.
    if (state.qr.svg || state.qr.loading) {
      setState((prev) =>
        prev.kind === "success"
          ? { ...prev, qr: { ...prev.qr, visible: true, error: null } }
          : prev,
      );
      return;
    }
    setState((prev) =>
      prev.kind === "success"
        ? { ...prev, qr: { visible: true, svg: null, loading: true, error: null } }
        : prev,
    );
    const { id } = state.link;
    const qrSlug = state.qrSlug;
    // The answer belongs to the link and slug it was asked for. Adding a custom
    // slug while the fetch is in flight resets the QR and re-targets it, so a
    // late answer for the old slug must not land beside the new short URL.
    const stillWanted = (prev: SuccessState): boolean =>
      prev.link.id === id && prev.qrSlug === qrSlug;
    try {
      const svg = await getQrSvg(id, qrSlug);
      // `visible` stays as the user last set it: Hide QR during the fetch
      // keeps the panel closed, with the answer cached for the next Show.
      setState((prev) =>
        prev.kind === "success" && stillWanted(prev)
          ? { ...prev, qr: { ...prev.qr, svg, loading: false, error: null } }
          : prev,
      );
    } catch (err) {
      const category: ErrorCategory = err instanceof ExtensionError ? err.category : "server";
      logError(category, err instanceof ExtensionError ? err.status : undefined);
      setState((prev) =>
        prev.kind === "success" && stillWanted(prev)
          ? { ...prev, qr: { visible: false, svg: null, loading: false, error: category } }
          : prev,
      );
    }
  }

  function setSlugDraft(value: string) {
    setState((prev) =>
      prev.kind === "success"
        ? { ...prev, slugDraft: value, slugState: prev.slugState.kind === "error" ? { kind: "idle" } : prev.slugState }
        : prev,
    );
  }

  async function submitSlug(e?: Event) {
    e?.preventDefault();
    if (state.kind !== "success" || state.slugState.kind === "running") return;
    const draft = state.slugDraft.trim();
    if (!draft) return;
    const { link, pageUrl } = state;
    setState((prev) =>
      prev.kind === "success" ? { ...prev, slugState: { kind: "running" } } : prev,
    );
    try {
      const updated = await addCustomSlug(link.id, draft);
      const recent = await recordRecent(toRecent(updated, pageUrl));
      setState((prev) =>
        prev.kind === "success"
          ? {
              ...prev,
              link: updated,
              qr: IDLE_QR,
              qrSlug: updated.slug,
              copyStatus: "fresh",
              slugDraft: "",
              slugState: { kind: "idle" },
              recent,
            }
          : prev,
      );
      try {
        await copyText(updated.shortUrl);
      } catch {
        setState((prev) => (prev.kind === "success" ? { ...prev, copyStatus: "failed" } : prev));
      }
    } catch (err) {
      const category: ErrorCategory = err instanceof ExtensionError ? err.category : "server";
      const serverMessage = err instanceof ExtensionError ? err.serverMessage : undefined;
      logError(category, err instanceof ExtensionError ? err.status : undefined);
      setState((prev) =>
        prev.kind === "success" ? { ...prev, slugState: { kind: "error", category, serverMessage } } : prev,
      );
    }
  }

  return (
    <main class="popup">
      <header class="popup-header">
        <span class="brand-name">{t("brand.name")}</span>
        <span class="brand-tagline">{t("brand.tagline")}</span>
      </header>

      {state.kind === "loading" && (
        <section class="popup-state popup-state-loading" aria-live="polite">
          <p>{t("popup.loading")}</p>
        </section>
      )}

      {state.kind === "not-configured" && (
        <section class="popup-state popup-state-config">
          <h2 class="popup-heading">{t("popup.notConfigured.heading")}</h2>
          <p class="popup-body">{t("popup.notConfigured.body")}</p>
          <ConfigForm
            t={t}
            initial={null}
            onSaved={() => {
              void runFlow();
            }}
          />
          <DeployCta t={t} variant="popup" />
        </section>
      )}

      {state.kind === "success" && (
        <SuccessView
          t={t}
          state={state}
          onCopyAgain={copyAgain}
          onToggleQr={toggleQr}
          onOpenSettings={openOptions}
          onSlugInput={setSlugDraft}
          onSlugSubmit={submitSlug}
        />
      )}

      {state.kind === "error" && (
        <ErrorView
          t={t}
          state={state}
          onRetry={runFlow}
          onOpenSettings={openOptions}
        />
      )}
    </main>
  );
}

// The base URL that created this link moments ago answers the slug request,
// so a 404 there means the link is gone. The host-configuration wording of
// the shorten screen would point the user at the wrong cause.
function slugErrorKey(category: ErrorCategory, serverMessage?: string): string {
  if (category === "not-found") return "error.linkGone";
  return errorMessageKey(category, serverMessage);
}

function SuccessView({
  t,
  state,
  onCopyAgain,
  onToggleQr,
  onOpenSettings,
  onSlugInput,
  onSlugSubmit,
}: {
  t: TranslateFn;
  state: SuccessState;
  onCopyAgain: () => void;
  onToggleQr: () => void;
  onOpenSettings: () => void;
  onSlugInput: (value: string) => void;
  onSlugSubmit: (e?: Event) => void;
}) {
  const { link, baseUrl, qr, copyStatus, slugDraft, slugState, recent } = state;
  const adminUrl = `${baseUrl}/_/admin/links/${link.id}`;
  const otherRecent = recent.filter((r) => r.id !== link.id);
  const slugBusy = slugState.kind === "running";
  // The network message names the host.
  const slugErrorParams: Record<string, string> = { host: hostFromUrl(baseUrl) };
  if (slugState.kind === "error" && slugState.category === "validation" && slugState.serverMessage) {
    slugErrorParams.message = slugState.serverMessage;
  }
  return (
    <section class="popup-state popup-state-success">
      <div class="short-url-wrap">
        <span class="field-label">{t("popup.shortUrlLabel")}</span>
        <a class="short-url" href={link.shortUrl} target="_blank" rel="noopener noreferrer">
          {link.shortUrl}
        </a>
      </div>

      {copyStatus === "fresh" && (
        <p class="copied-toast" role="status">
          ✓ {t("popup.copied")}
        </p>
      )}
      {copyStatus === "failed" && (
        <p class="form-status form-status-error" role="alert">
          {t("error.clipboard")}
        </p>
      )}

      <div class="popup-actions">
        <button type="button" class="button button-primary" onClick={onCopyAgain}>
          {copyStatus === "fresh" ? t("popup.copied") : t("popup.copy")}
        </button>
        <button type="button" class="button button-secondary" onClick={onToggleQr}>
          {qr.visible ? t("popup.qrHide") : t("popup.qrShow")}
        </button>
      </div>

      {qr.visible && qr.loading && (
        <p class="popup-body" aria-live="polite">
          {t("popup.qrLoading")}
        </p>
      )}
      {qr.error && (
        <p class="form-status form-status-error" role="alert">
          {t(qr.error === "forbidden" ? "error.qrForbidden" : "error.qrFailed")}
        </p>
      )}
      {qr.visible && qr.svg && (
        <div class="qr-container">
          <img
            class="qr-image"
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.svg)}`}
            alt={t("popup.qrAlt")}
          />
        </div>
      )}

      <form
        class="slug-form"
        onSubmit={(e) => {
          onSlugSubmit(e);
        }}
        noValidate
      >
        <div class="field slug-field">
          <label class="field-label" for="slug-input">
            {t("popup.slug.label")}
          </label>
          <div class="slug-row">
            <span class="slug-prefix" aria-hidden="true">
              {hostFromUrl(baseUrl)}/
            </span>
            <input
              id="slug-input"
              type="text"
              class="field-input field-input-mono slug-input"
              placeholder={t("popup.slug.placeholder")}
              value={slugDraft}
              maxLength={MAX_SLUG_LENGTH}
              onInput={(e) => onSlugInput((e.currentTarget as HTMLInputElement).value)}
              autoComplete="off"
              spellcheck={false}
              disabled={slugBusy}
            />
            <button
              type="submit"
              class="button button-secondary"
              disabled={slugBusy || slugDraft.trim() === ""}
            >
              {slugBusy ? t("popup.slug.adding") : t("popup.slug.add")}
            </button>
          </div>
          <span class="field-help">{t("popup.slug.help")}</span>
        </div>
        {slugState.kind === "error" && (
          <p class="form-status form-status-error" role="alert">
            {t(slugErrorKey(slugState.category, slugState.serverMessage) as never, slugErrorParams)}
          </p>
        )}
      </form>

      <RecentList t={t} items={otherRecent} />

      <footer class="popup-footer">
        <a class="link" href={adminUrl} target="_blank" rel="noopener noreferrer">
          {t("popup.viewInAdmin")}
        </a>
        <button type="button" class="button button-text" onClick={onOpenSettings}>
          {t("popup.openSettings")}
        </button>
      </footer>
    </section>
  );
}

/** Shared by the success and error screens: the links shortened earlier from this browser. */
function RecentList({ t, items }: { t: TranslateFn; items: RecentLink[] }) {
  if (items.length === 0) return null;
  return (
    <section class="recent" aria-labelledby="recent-heading">
      <h2 id="recent-heading" class="field-label">
        {t("popup.recent.heading")}
      </h2>
      <ul class="recent-list">
        {items.map((item) => (
          <li class="recent-item" key={item.id}>
            <a
              class="recent-slug"
              href={item.shortUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={item.shortUrl}
            >
              /{item.slug}
            </a>
            <span class="recent-host" title={item.url}>
              {hostFromUrl(item.url)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ErrorView({
  t,
  state,
  onRetry,
  onOpenSettings,
}: {
  t: TranslateFn;
  state: Extract<State, { kind: "error" }>;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  const messageKey = errorMessageKey(state.category, state.serverMessage);
  const params: Record<string, string> = {};
  if (state.baseUrl) params.host = hostFromUrl(state.baseUrl);
  if (state.category === "validation" && state.serverMessage) params.message = state.serverMessage;

  const showRetry =
    state.category === "network" ||
    state.category === "rate-limited" ||
    state.category === "server" ||
    state.category === "validation";
  const showSettings =
    state.category === "unauthorized" ||
    state.category === "forbidden" ||
    state.category === "not-found" ||
    state.category === "network";

  return (
    <section class="popup-state popup-state-error">
      <p class="error-message" role="alert">
        {t(messageKey as never, params)}
      </p>
      <div class="popup-actions">
        {showRetry && (
          <button type="button" class="button button-primary" onClick={onRetry}>
            {t("popup.retry")}
          </button>
        )}
        {showSettings && (
          <button type="button" class="button button-secondary" onClick={onOpenSettings}>
            {t("popup.openSettings")}
          </button>
        )}
        {!showRetry && !showSettings && (
          <button type="button" class="button button-text" onClick={onOpenSettings}>
            {t("popup.openSettings")}
          </button>
        )}
      </div>

      <RecentList t={t} items={state.recent} />
    </section>
  );
}
