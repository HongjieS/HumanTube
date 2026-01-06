// Turn YouTube back to pre-AI.
(() => {
  "use strict";

  // YouTube uses sandboxed iframes (often `about:blank`). Only run in the top frame.
  try {
    if (window.top !== window) return;
    if (window.frameElement?.hasAttribute?.("sandbox")) return;
  } catch {
    return;
  }

  if (window.__preAI_YT_HIDE_AI_INIT__) return;
  window.__preAI_YT_HIDE_AI_INIT__ = true;

  // Hide anything uploaded AFTER Nov 22, 2022 (inclusive cutoff).
  // End-of-day UTC so 2022-11-22 is allowed.
  const CUTOFF_MS_UTC = Date.UTC(2022, 10, 22, 23, 59, 59, 999);

  const CANDIDATE_SELECTOR = [
    // Home / Discover feed
    "ytd-rich-item-renderer",
    // Search results
    "ytd-video-renderer",
    // Channel /videos grid
    "ytd-grid-video-renderer",
    // Watch page sidebar
    "ytd-compact-video-renderer",
    "ytd-compact-autoplay-renderer",
    // Misc
    "ytd-playlist-video-renderer",
    // Shorts
    "ytd-reel-item-renderer",
    "ytd-reel-shelf-renderer",
    "ytd-rich-shelf-renderer",
    // Home feed section wrapper (lets us hide/show shelves cleanly without leaving gaps)
    "ytd-rich-section-renderer",
    // Playlists / mixes
    "ytd-radio-renderer",
    "ytd-playlist-renderer",
    "ytd-compact-radio-renderer",
    "ytd-compact-playlist-renderer",
    // Podcasts (YouTube is inconsistent here; include common tags)
    "ytd-podcast-episode-renderer",
    "ytd-podcast-section-renderer",
    "ytd-podcast-renderer"
  ].join(",");

  const CLASS_HIDDEN = "preai-hidden";
  const CLASS_HIDE_SHORTS = "preai-hide-shorts";
  const CLASS_HIDE_PLAYLISTS = "preai-hide-playlists";
  const BADGE_ID = "preai-filter-badge";

  const SETTINGS_KEYS = ["preai_enabled", "preai_hideShorts", "preai_hideLivestreams", "preai_hidePlaylists"];

  const state = {
    enabled: true,
    hideShorts: true,
    hideLivestreams: false,
    hidePlaylists: false
  };

  const decisionById = new Map(); // videoId -> "allow" | "hide"
  const pending = new Set(); // Element
  let flushTimer = 0;
  /** @type {MutationObserver | null} */
  let observer = null;

  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function injectStyles() {
    const style = document.createElement("style");
    style.textContent = `
      .${CLASS_HIDDEN} { display: none !important; }

      #${BADGE_ID} {
        position: fixed;
        top: 12px;
        right: 12px;
        z-index: 2147483647;
        padding: 6px 10px;
        border-radius: 999px;
        font: 12px/1.2 system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
        background: rgba(0,0,0,0.78);
        color: #fff;
        border: 1px solid rgba(255,255,255,0.18);
        pointer-events: none;
      }

      /* Quick hide for obvious renderers (JS handles the harder cases). */
      .${CLASS_HIDE_SHORTS} ytd-reel-shelf-renderer,
      .${CLASS_HIDE_SHORTS} ytd-reel-item-renderer,
      .${CLASS_HIDE_SHORTS} ytd-shorts {
        display: none !important;
      }

      .${CLASS_HIDE_PLAYLISTS} ytd-radio-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-playlist-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-compact-radio-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-compact-playlist-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-podcast-episode-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-podcast-section-renderer,
      .${CLASS_HIDE_PLAYLISTS} ytd-podcast-renderer {
        display: none !important;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function setRootClasses() {
    const root = document.documentElement;

    if (!state.enabled) {
      root.classList.remove(CLASS_HIDE_SHORTS, CLASS_HIDE_PLAYLISTS);
      return;
    }

    root.classList.toggle(CLASS_HIDE_SHORTS, state.hideShorts);
    root.classList.toggle(CLASS_HIDE_PLAYLISTS, state.hidePlaylists);
  }

  function ensureBadge() {
    const existing = document.getElementById(BADGE_ID);
    if (!state.enabled) {
      existing?.remove();
      return;
    }
    if (existing) return;

    const badge = document.createElement("div");
    badge.id = BADGE_ID;
    badge.textContent = "HumanTube Active";
    document.documentElement.appendChild(badge);
  }

  function unhideAll() {
    document.querySelectorAll(`.${CLASS_HIDDEN}`).forEach((el) => el.classList.remove(CLASS_HIDDEN));
  }

  function parseIdFromHref(href) {
    if (!href) return null;
    try {
      const url = new URL(href, location.origin);

      if (url.pathname.startsWith("/shorts/")) {
        const id = url.pathname.split("/")[2];
        return id ? { id, isShort: true } : null;
      }

      if (url.pathname !== "/watch") return null;
      const id = url.searchParams.get("v");
      return id ? { id, isShort: false } : null;
    } catch {
      return null;
    }
  }

  function findVideoId(el) {
    const anchors = el.querySelectorAll(
      'a#thumbnail[href], a#video-title[href], a[href^="/watch?"], a[href^="/shorts/"], a[href*="/watch?v="], a[href*="/shorts/"]'
    );
    for (const a of anchors) {
      const info = parseIdFromHref(a.getAttribute("href") || a.href);
      if (info?.id) return info;
    }
    return null;
  }

  function isLive(el) {
    if (el.querySelector('[overlay-style="LIVE"]')) return true;
    if (el.querySelector(".badge-style-type-live-now")) return true;
    if (el.querySelector("ytd-badge-supported-renderer[live]")) return true;

    const badges = el.querySelectorAll("ytd-badge-supported-renderer, .badge, [class*='badge']");
    for (const b of badges) {
      const t = (b.textContent || "").trim().toUpperCase();
      if (t === "LIVE" || t === "LIVE NOW") return true;
    }
    return false;
  }

  function isPlaylistOrMix(el) {
    // Podcasts are treated as part of the "Playlists/Mixes" toggle.
    if (isPodcast(el)) return true;

    const tag = (el.tagName || "").toLowerCase();
    if (tag.includes("playlist") || tag.includes("radio")) return true;

    if (el.querySelector("ytd-playlist-thumbnail")) return true;
    if (el.querySelector("ytd-thumbnail-overlay-side-panel-renderer")) return true;
    if (el.querySelector('[overlay-style="MIX"]')) return true;

    if (el.querySelector('a[href*="start_radio="], a[href*="list=RD"]')) return true;

    // /playlist?list=... or watch?v=...&list=...
    const listLinks = el.querySelectorAll('a[href*="list="]');
    for (const a of listLinks) {
      const href = a.getAttribute("href") || "";
      if (href.includes("/playlist?list=")) return true;
      if (href.includes("/watch?") && href.includes("&list=")) return true;
    }

    return false;
  }

  function isPodcast(el) {
    const tag = (el.tagName || "").toLowerCase();
    if (tag.includes("podcast")) return true;

    // Podcast shelves on Home commonly use a rich shelf titled "Podcasts".
    if (tag === "ytd-rich-shelf-renderer") {
      const title = (el.querySelector("#title, #title-text")?.textContent || "").trim().toLowerCase();
      if (title.includes("podcast")) return true;
    }

    // Wrapper or container that contains a "Podcasts" shelf.
    const shelves = el.querySelectorAll?.("ytd-rich-shelf-renderer");
    if (shelves?.length) {
      for (const shelf of shelves) {
        const title = (shelf.querySelector("#title, #title-text")?.textContent || "").trim().toLowerCase();
        if (title.includes("podcast")) return true;
      }
    }

    // URL-based signals (YouTube sometimes links podcasts via /podcast* pages).
    if (el.querySelector('a[href^="/podcast"], a[href^="/podcasts"], a[href*="/podcast/"], a[href*="/podcasts"]')) {
      return true;
    }

    // Badge-based signal.
    const badges = el.querySelectorAll("ytd-badge-supported-renderer, .badge, [class*='badge']");
    for (const b of badges) {
      const t = (b.textContent || "").trim().toLowerCase();
      if (t === "podcast" || t === "podcasts") return true;
    }

    return false;
  }

  function isShortsShelf(el) {
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "ytd-reel-shelf-renderer") return true;

    if (tag === "ytd-rich-shelf-renderer") {
      const title = (el.querySelector("#title, #title-text")?.textContent || "").trim().toLowerCase();
      if (title.includes("shorts")) return true;
    }

    // Look for a descendant rich shelf titled "Shorts" (common on the home feed).
    const richShelves = el.querySelectorAll?.("ytd-rich-shelf-renderer");
    if (richShelves?.length) {
      for (const shelf of richShelves) {
        const title = (shelf.querySelector("#title, #title-text")?.textContent || "").trim().toLowerCase();
        if (title.includes("shorts")) return true;
      }
    }

    // Some shelves don't expose a clean title; use structure.
    if (el.querySelector?.("ytd-reel-shelf-renderer")) return true;

    return false;
  }

  function findRelativeDateText(el) {
    const nodes = el.querySelectorAll(
      "#metadata-line span, span.inline-metadata-item, ytd-video-meta-block span, #metadata span"
    );
    for (const n of nodes) {
      const t = (n.textContent || "").trim();
      if (!t) continue;
      if (/^today$/i.test(t) || /^yesterday$/i.test(t)) return t;
      if (/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i.test(t)) return t;
      if (/^(Streamed|Premiered)\b/i.test(t) && /\bago\b/i.test(t)) return t;
    }

    // Last resort: regex on the container text.
    const text = el.textContent || "";
    const m = text.match(/(?:Streamed|Premiered)?\s*\d+\s+(?:second|minute|hour|day|week|month|year)s?\s+ago/i);
    return m ? m[0].trim() : null;
  }

  function parseRelativeDate(text) {
    if (!text) return null;

    let t = String(text).trim();
    t = t.replace(/^(Streamed|Premiered)\s+/i, "").trim();

    const now = new Date();

    if (/^today$/i.test(t)) return now;
    if (/^yesterday$/i.test(t)) {
      const d = new Date(now);
      d.setDate(d.getDate() - 1);
      return d;
    }

    const m = t.match(/(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago/i);
    if (!m) return null;

    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    if (!Number.isFinite(n)) return null;

    const d = new Date(now);
    switch (unit) {
      case "second":
        d.setSeconds(d.getSeconds() - n);
        break;
      case "minute":
        d.setMinutes(d.getMinutes() - n);
        break;
      case "hour":
        d.setHours(d.getHours() - n);
        break;
      case "day":
        d.setDate(d.getDate() - n);
        break;
      case "week":
        d.setDate(d.getDate() - n * 7);
        break;
      case "month":
        d.setMonth(d.getMonth() - n);
        break;
      case "year":
        d.setFullYear(d.getFullYear() - n);
        break;
      default:
        return null;
    }

    return d;
  }

  function isAfterCutoff(el) {
    const text = findRelativeDateText(el);
    const date = parseRelativeDate(text);
    if (!date) return false; // Unknown date => show
    return date.getTime() > CUTOFF_MS_UTC;
  }

  function hideTarget(el) {
    // Shelves live inside section wrappers; hiding the wrapper avoids blank gaps.
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "ytd-rich-shelf-renderer" || tag === "ytd-reel-shelf-renderer") {
      return el.closest("ytd-rich-section-renderer") || el;
    }
    return el;
  }

  function decide(el) {
    // Section wrapper: only hide/show based on shelves inside (don't run date filtering on wrappers).
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "ytd-rich-section-renderer") {
      if (state.hideShorts && isShortsShelf(el)) return { decision: "hide", target: el };
      if (state.hidePlaylists && isPlaylistOrMix(el)) return { decision: "hide", target: el };
      return { decision: "allow", target: el };
    }

    // Hide the whole Shorts shelf (title + items).
    if (state.hideShorts && isShortsShelf(el)) return { decision: "hide", target: hideTarget(el) };

    // Hide playlists/mixes when enabled.
    if (state.hidePlaylists && isPlaylistOrMix(el)) return { decision: "hide", target: hideTarget(el) };

    const idInfo = findVideoId(el);
    const isShort = Boolean(idInfo?.isShort);
    const live = isLive(el);

    if (state.hideShorts && isShort) return { decision: "hide", target: el };
    if (state.hideLivestreams && live) return { decision: "hide", target: el };

    if (!idInfo?.id) return { decision: "allow", target: el };

    const cached = decisionById.get(idInfo.id);
    if (cached) return { decision: cached, target: el };

    const decision = isAfterCutoff(el) ? "hide" : "allow";
    decisionById.set(idInfo.id, decision);
    return { decision, target: el };
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;

    const el = /** @type {Element} */ (root);
    if (el.matches?.(CANDIDATE_SELECTOR)) pending.add(el);

    const found = el.querySelectorAll?.(CANDIDATE_SELECTOR);
    if (found?.length) for (const node of found) pending.add(node);
  }

  function scheduleFlush() {
    if (!state.enabled) return;
    if (flushTimer) return;
    flushTimer = window.setTimeout(() => {
      flushTimer = 0;
      flush();
    }, 80);
  }

  function flush() {
    if (!state.enabled || pending.size === 0) return;

    const batch = Array.from(pending);
    pending.clear();

    const toHide = [];
    const toShow = [];

    for (const el of batch) {
      if (!el?.isConnected) continue;
      const { decision, target } = decide(el);
      if (!target?.isConnected) continue;
      if (decision === "hide") toHide.push(target);
      else toShow.push(target);
    }

    requestAnimationFrame(() => {
      for (const el of toHide) el.classList.add(CLASS_HIDDEN);
      for (const el of toShow) el.classList.remove(CLASS_HIDDEN);
    });
  }

  function startObserver() {
    if (observer) return;

    observer = new MutationObserver((mutations) => {
      if (!state.enabled) return;

      let changed = false;
      for (const m of mutations) {
        for (const n of m.addedNodes) {
          if (!n || n.nodeType !== 1) continue;
          scan(/** @type {Element} */(n));
          changed = true;
        }
      }

      if (changed) scheduleFlush();
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  function stopObserver() {
    observer?.disconnect();
    observer = null;
  }

  async function loadSettings() {
    const items = await storageGet(SETTINGS_KEYS);
    state.enabled = items.preai_enabled !== false;
    state.hideShorts = items.preai_hideShorts !== false;
    state.hideLivestreams = items.preai_hideLivestreams === true;
    state.hidePlaylists = items.preai_hidePlaylists === true;
  }

  async function applyState() {
    setRootClasses();
    ensureBadge();

    if (!state.enabled) {
      stopObserver();
      unhideAll();
      decisionById.clear();
      pending.clear();
      return;
    }

    startObserver();
    scan(document.documentElement);
    scheduleFlush();
  }

  function hookSpaNavigation() {
    window.addEventListener("yt-navigate-finish", () => {
      if (!state.enabled) return;
      scan(document.documentElement);
      scheduleFlush();
    });
  }

  function hookStorageChanges() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const relevant =
        changes.preai_enabled ||
        changes.preai_hideShorts ||
        changes.preai_hideLivestreams ||
        changes.preai_hidePlaylists;
      if (!relevant) return;

      // Clear cache so all items get re-evaluated with new settings.
      decisionById.clear();

      loadSettings()
        .then(applyState)
        .catch(() => { });
    });
  }

  // Init
  injectStyles();
  hookSpaNavigation();
  hookStorageChanges();

  loadSettings()
    .then(applyState)
    .catch(() => { });
})();

