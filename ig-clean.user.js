// ==UserScript==
// @name         IG Clean
// @namespace    https://github.com/lywjoel/ig-clean
// @version      0.1.0
// @description  Distraction-free Instagram Web: chronological following feed, hide ads/suggested posts, toggleable Reels/Shop/Explore grid blocks.
// @author       lywjoel
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @run-at       document-start
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/lywjoel/ig-clean/main/ig-clean.user.js
// @updateURL    https://raw.githubusercontent.com/lywjoel/ig-clean/main/ig-clean.user.js
// ==/UserScript==

(function () {
  'use strict';

  const STORAGE_KEY = 'ig_clean_config_v1';
  const DEFAULTS = {
    forceFollowing: true,
    hideAds: true,
    hideSuggested: true,
    blockReels: true,
    allowDirectReels: true,
    blockShop: true,
    hideExploreGrid: true,
  };

  function loadConfig() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return { ...DEFAULTS };
      const out = { ...DEFAULTS };
      for (const key of Object.keys(DEFAULTS)) {
        if (typeof parsed[key] === 'boolean') out[key] = parsed[key];
      }
      return out;
    } catch {
      return { ...DEFAULTS };
    }
  }

  function saveConfig(cfg) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  }

  const config = loadConfig();

  function homePath(cfg) {
    return cfg.forceFollowing ? '/?variant=following' : '/';
  }

  // Returns a replacement URL string if navigation should be redirected, or null if allowed.
  function resolveRedirect(urlInput, cfg) {
    let url;
    try {
      url = new URL(urlInput, window.location.origin);
    } catch {
      return null;
    }
    if (url.hostname !== 'www.instagram.com' && url.hostname !== 'instagram.com') {
      return null;
    }

    const path = url.pathname;

    if (cfg.blockReels) {
      if (path === '/reels' || path.startsWith('/reels/')) {
        return new URL(homePath(cfg), url.origin).href;
      }
      if (!cfg.allowDirectReels && (path === '/reel' || path.startsWith('/reel/'))) {
        return new URL(homePath(cfg), url.origin).href;
      }
    }

    if (cfg.blockShop && (path === '/shop' || path.startsWith('/shop/'))) {
      return new URL(homePath(cfg), url.origin).href;
    }

    if (cfg.forceFollowing && path === '/' && url.searchParams.get('variant') !== 'following') {
      url.searchParams.set('variant', 'following');
      return url.href;
    }

    return null;
  }

  // Redirect immediately at document-start before Instagram renders blocked routes or algorithmic home.
  const initialRedirect = resolveRedirect(window.location.href, config);
  if (initialRedirect && initialRedirect !== window.location.href) {
    window.location.replace(initialRedirect);
    return;
  }

  function isExplorePath(pathname) {
    return pathname === '/explore' || pathname === '/explore/';
  }

  function syncRootAttributes() {
    const root = document.documentElement;
    if (!root) return;
    root.setAttribute('data-igc-block-reels', config.blockReels ? '1' : '0');
    root.setAttribute('data-igc-block-shop', config.blockShop ? '1' : '0');
    root.setAttribute('data-igc-hide-explore', config.hideExploreGrid ? '1' : '0');
    root.setAttribute('data-igc-on-explore', isExplorePath(window.location.pathname) ? '1' : '0');
  }

  const STYLE_CSS = `
    [data-igc-hidden="1"] {
      display: none !important;
    }

    /* Hide Reels nav icon (profile reels live under /<user>/reels/, so leading /reels only matches global nav) */
    [data-igc-block-reels="1"] a[href="/reels"],
    [data-igc-block-reels="1"] a[href="/reels/"],
    [data-igc-block-reels="1"] a[href^="/reels/"] {
      display: none !important;
    }

    /* Hide Shop nav icon */
    [data-igc-block-shop="1"] a[href="/shop"],
    [data-igc-block-shop="1"] a[href="/shop/"],
    [data-igc-block-shop="1"] a[href^="/shop/"] {
      display: none !important;
    }

    /* Hide Explore recommendation grid while leaving the search input and profile/tag search results visible */
    [data-igc-hide-explore="1"][data-igc-on-explore="1"] main a[href^="/p/"],
    [data-igc-hide-explore="1"][data-igc-on-explore="1"] main a[href^="/reel/"] {
      display: none !important;
    }
  `;

  function injectStyle() {
    if (!document.documentElement || document.getElementById('ig-clean-style')) return;
    const style = document.createElement('style');
    style.id = 'ig-clean-style';
    style.textContent = STYLE_CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  // --- Feed & Explore JSON payload filtering ---

  function isAdItem(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.ad || entry.ad_id || entry.ad_action || entry.injected) return true;
    const media = entry.media_or_ad || entry.media || entry.node?.media || entry.node;
    if (!media || typeof media !== 'object') return false;
    return Boolean(
      media.ad_id ||
      media.ad_action ||
      media.ad_metadata ||
      media.injected ||
      media.product_type === 'ad' ||
      media.is_ad === true ||
      entry.node?.ad
    );
  }

  function isSuggestedItem(entry) {
    if (!entry || typeof entry !== 'object') return false;
    if (
      entry.explore_story ||
      entry.suggested_users ||
      entry.suggested_businesses ||
      entry.stories_netego ||
      entry.end_of_feed_demarcator ||
      entry.bloks_netego
    ) {
      return true;
    }
    const node = entry.node;
    if (node && typeof node === 'object') {
      if (
        node.explore_story ||
        node.suggested_users ||
        node.stories_netego ||
        node.end_of_feed_demarcator ||
        node.bloks_netego
      ) {
        return true;
      }
      if (node.media && (node.media.explore_context || node.media.is_suggested)) {
        return true;
      }
    }
    const media = entry.media_or_ad || entry.media;
    if (media && typeof media === 'object' && (media.explore_context || media.is_suggested)) {
      return true;
    }
    return false;
  }

  function shouldKeepFeedEntry(entry, cfg) {
    if (cfg.hideAds && isAdItem(entry)) return false;
    if (cfg.hideSuggested && isSuggestedItem(entry)) return false;
    return true;
  }

  // shortcut: walks known Instagram REST/GraphQL feed shapes; update keys here if Meta renames them.
  function filterPayload(data, url, cfg) {
    if (!data || typeof data !== 'object') return { data, changed: false };

    let changed = false;
    const urlStr = typeof url === 'string' ? url : '';
    const isExploreReq =
      urlStr.includes('/discover/topical_explore') ||
      urlStr.includes('/discover/web/explore_grid');

    function walk(obj, parentKey) {
      if (!obj || typeof obj !== 'object') return;
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) walk(obj[i], parentKey);
        return;
      }

      if (cfg.hideExploreGrid) {
        if (isExploreReq || parentKey === 'xdt_api__v1__discover__topical_explore') {
          if (Array.isArray(obj.sectional_items) && obj.sectional_items.length > 0) {
            obj.sectional_items = [];
            changed = true;
          }
          if (Array.isArray(obj.edges) && obj.edges.length > 0) {
            obj.edges = [];
            changed = true;
          }
        }
      }

      if (cfg.hideAds || cfg.hideSuggested) {
        if (Array.isArray(obj.feed_items)) {
          const filtered = obj.feed_items.filter((item) => shouldKeepFeedEntry(item, cfg));
          if (filtered.length !== obj.feed_items.length) {
            obj.feed_items = filtered;
            changed = true;
          }
        }
        if (Array.isArray(obj.edges) && parentKey && parentKey.includes('feed__timeline')) {
          const filtered = obj.edges.filter((edge) => shouldKeepFeedEntry(edge, cfg));
          if (filtered.length !== obj.edges.length) {
            obj.edges = filtered;
            changed = true;
          }
        }
      }

      for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (val && typeof val === 'object') {
          walk(val, key);
        }
      }
    }

    walk(data, '');
    return { data, changed };
  }

  function isTargetApiUrl(url) {
    if (typeof url !== 'string') return false;
    return (
      url.includes('/graphql/query') ||
      url.includes('/api/v1/feed/') ||
      url.includes('/api/v1/discover/')
    );
  }

  // Hook fetch before Instagram boots so ad/suggested items are dropped before React renders them.
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = async function igCleanFetch(input, init) {
      const response = await origFetch.apply(this, arguments);
      try {
        const reqUrl = typeof input === 'string' ? input : input?.url || response.url || '';
        if (!isTargetApiUrl(reqUrl)) return response;
        const ct = response.headers?.get?.('content-type') || '';
        if (!ct.includes('json') && !ct.includes('javascript')) return response;

        const text = await response.clone().text();
        if (!text) return response;

        // Instagram GraphQL sometimes streams newline-delimited JSON objects.
        const lines = text.split('\n');
        let anyChanged = false;
        const outLines = lines.map((line) => {
          const trimmed = line.trim();
          if (!trimmed || (!trimmed.startsWith('{') && !trimmed.startsWith('['))) return line;
          try {
            const parsed = JSON.parse(trimmed);
            const { data, changed } = filterPayload(parsed, reqUrl, config);
            if (changed) {
              anyChanged = true;
              return JSON.stringify(data);
            }
          } catch {
            // Leave non-JSON chunks untouched.
          }
          return line;
        });

        if (!anyChanged) return response;

        const headers = new Headers(response.headers);
        headers.delete('content-length');
        return new Response(outLines.join('\n'), {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      } catch {
        return response;
      }
    };
  }

  // Hook XMLHttpRequest as well (Instagram still uses XHR on some endpoints).
  if (typeof window.XMLHttpRequest === 'function') {
    const XHRProto = window.XMLHttpRequest.prototype;
    const origOpen = XHRProto.open;
    const respDesc = Object.getOwnPropertyDescriptor(XHRProto, 'responseText');

    XHRProto.open = function (method, url) {
      this.__igcUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.apply(this, arguments);
    };

    if (respDesc && respDesc.get) {
      Object.defineProperty(XHRProto, 'responseText', {
        configurable: true,
        get() {
          const raw = respDesc.get.call(this);
          try {
            if (!this.__igcUrl || !isTargetApiUrl(this.__igcUrl) || typeof raw !== 'string') {
              return raw;
            }
            const parsed = JSON.parse(raw);
            const { data, changed } = filterPayload(parsed, this.__igcUrl, config);
            return changed ? JSON.stringify(data) : raw;
          } catch {
            return raw;
          }
        },
      });
    }
  }

  // --- SPA navigation hooks ---

  function checkCurrentRoute() {
    syncRootAttributes();
    const target = resolveRedirect(window.location.href, config);
    if (target && target !== window.location.href) {
      window.location.replace(target);
    }
  }

  for (const method of ['pushState', 'replaceState']) {
    const orig = window.history?.[method];
    if (typeof orig === 'function') {
      window.history[method] = function (state, title, url) {
        if (url) {
          const target = resolveRedirect(String(url), config);
          if (target && target !== window.location.href) {
            window.location.replace(target);
            return;
          }
        }
        const res = orig.apply(this, arguments);
        syncRootAttributes();
        return res;
      };
    }
  }

  window.addEventListener('popstate', checkCurrentRoute);

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target?.closest?.('a[href]');
      if (!link) return;
      const href = link.getAttribute('href');
      if (!href) return;
      const target = resolveRedirect(href, config);
      if (target && target !== window.location.href) {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.location.assign(target);
      }
    },
    true
  );

  // --- DOM fallback for Sponsored & Suggested cards ---

  const AD_LABELS = new Set(['sponsored']);
  const SUGGESTED_LABELS = new Set([
    'suggested for you',
    'suggested posts',
    'suggested reels',
  ]);

  function classifyArticle(article) {
    const nodes = article.querySelectorAll('span, a, div');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.children.length > 0) continue;
      const text = (el.textContent || '').trim().toLowerCase();
      if (!text || text.length > 32) continue;
      if (AD_LABELS.has(text)) return 'ad';
      if (SUGGESTED_LABELS.has(text)) return 'suggested';
    }
    return null;
  }

  function scanFeedDom() {
    const articles = document.querySelectorAll('article');
    for (let i = 0; i < articles.length; i++) {
      const article = articles[i];
      const kind = classifyArticle(article);
      const shouldHide =
        (kind === 'ad' && config.hideAds) ||
        (kind === 'suggested' && config.hideSuggested);
      if (shouldHide) {
        article.setAttribute('data-igc-hidden', '1');
      } else if (article.getAttribute('data-igc-hidden') === '1') {
        article.removeAttribute('data-igc-hidden');
      }
    }
  }

  // --- Minimal Shadow DOM Settings UI ---

  const TOGGLES = [
    { key: 'forceFollowing', label: 'Chronological Following feed' },
    { key: 'hideAds', label: 'Hide Ads / Sponsored' },
    { key: 'hideSuggested', label: 'Hide Suggested posts' },
    { key: 'blockReels', label: 'Block Reels (hide icon + route)' },
    { key: 'allowDirectReels', label: 'Allow direct /reel/ links (DMs)' },
    { key: 'blockShop', label: 'Block Shop (hide icon + route)' },
    { key: 'hideExploreGrid', label: 'Hide Explore grid (keep Search)' },
  ];

  function mountSettingsUi() {
    if (!document.body || document.getElementById('ig-clean-ui-host')) return;

    const host = document.createElement('div');
    host.id = 'ig-clean-ui-host';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        .fab {
          position: fixed;
          right: 12px;
          bottom: calc(64px + env(safe-area-inset-bottom, 0px));
          z-index: 2147483647;
          width: 36px;
          height: 36px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.25);
          background: rgba(20, 20, 20, 0.78);
          color: #fff;
          font: 600 13px/1 -apple-system, BlinkMacSystemFont, sans-serif;
          cursor: pointer;
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }
        .backdrop {
          position: fixed;
          inset: 0;
          z-index: 2147483647;
          background: rgba(0, 0, 0, 0.55);
          display: none;
          align-items: center;
          justify-content: center;
          padding: 16px;
        }
        .backdrop.open { display: flex; }
        .panel {
          width: 100%;
          max-width: 340px;
          background: #18181b;
          color: #f4f4f5;
          border: 1px solid #27272a;
          border-radius: 14px;
          padding: 16px;
          font: 14px/1.4 -apple-system, BlinkMacSystemFont, sans-serif;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 12px;
        }
        .title { font-weight: 600; font-size: 15px; }
        .close {
          background: none;
          border: none;
          color: #a1a1aa;
          font-size: 18px;
          cursor: pointer;
          padding: 2px 6px;
        }
        .row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          padding: 8px 0;
          border-top: 1px solid #27272a;
          cursor: pointer;
        }
        .row input {
          width: 18px;
          height: 18px;
          accent-color: #38bdf8;
          flex-shrink: 0;
        }
        .footer {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
          margin-top: 14px;
        }
        .btn {
          border: none;
          border-radius: 8px;
          padding: 8px 12px;
          font: 600 13px -apple-system, BlinkMacSystemFont, sans-serif;
          cursor: pointer;
          background: #27272a;
          color: #f4f4f5;
        }
        .btn.primary {
          background: #0284c7;
          color: #fff;
        }
      </style>
      <button class="fab" type="button" aria-label="IG Clean settings" title="IG Clean">⚙</button>
      <div class="backdrop" role="dialog" aria-modal="true" aria-label="IG Clean settings">
        <div class="panel">
          <div class="header">
            <span class="title">IG Clean</span>
            <button class="close" type="button" aria-label="Close">×</button>
          </div>
          <div class="rows"></div>
          <div class="footer">
            <button class="btn primary reload" type="button">Reload page</button>
          </div>
        </div>
      </div>
    `;

    const fab = shadow.querySelector('.fab');
    const backdrop = shadow.querySelector('.backdrop');
    const closeBtn = shadow.querySelector('.close');
    const rowsEl = shadow.querySelector('.rows');
    const reloadBtn = shadow.querySelector('.reload');

    for (const item of TOGGLES) {
      const label = document.createElement('label');
      label.className = 'row';
      const span = document.createElement('span');
      span.textContent = item.label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(config[item.key]);
      input.addEventListener('change', () => {
        config[item.key] = input.checked;
        saveConfig(config);
        syncRootAttributes();
        scanFeedDom();
        checkCurrentRoute();
      });
      label.append(span, input);
      rowsEl.appendChild(label);
    }

    fab.addEventListener('click', () => backdrop.classList.add('open'));
    closeBtn.addEventListener('click', () => backdrop.classList.remove('open'));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
    reloadBtn.addEventListener('click', () => window.location.reload());

    document.body.appendChild(host);
  }

  function bootDom() {
    syncRootAttributes();
    injectStyle();
    scanFeedDom();
    mountSettingsUi();

    if (typeof MutationObserver === 'function' && document.body) {
      let scheduled = false;
      const observer = new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          syncRootAttributes();
          scanFeedDom();
          if (!document.getElementById('ig-clean-ui-host')) mountSettingsUi();
        });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  syncRootAttributes();
  injectStyle();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootDom, { once: true });
  } else {
    bootDom();
  }
})();
