import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SCRIPT_SOURCE = fs.readFileSync(
  new URL('../ig-clean.user.js', import.meta.url),
  'utf8'
);

function createSandbox({ href = 'https://www.instagram.com/?variant=following', storedConfig = null, fetchHandler = null } = {}) {
  const storage = new Map();
  if (storedConfig !== null) {
    storage.set('ig_clean_config_v1', typeof storedConfig === 'string' ? storedConfig : JSON.stringify(storedConfig));
  }

  const redirects = [];
  const attrs = new Map();
  const listeners = new Map();
  const currentUrl = new URL(href);

  const location = {
    get href() { return currentUrl.href; },
    get origin() { return currentUrl.origin; },
    get pathname() { return currentUrl.pathname; },
    replace(next) { redirects.push({ type: 'replace', url: next }); },
    assign(next) { redirects.push({ type: 'assign', url: next }); },
    reload() { redirects.push({ type: 'reload' }); },
  };

  const documentElement = {
    setAttribute(k, v) { attrs.set(k, v); },
    getAttribute(k) { return attrs.get(k); },
    appendChild() {},
  };

  const document = {
    readyState: 'loading',
    documentElement,
    head: { appendChild() {} },
    body: null,
    getElementById() { return null; },
    createElement(tag) { return { tag, textContent: '', id: '' }; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };

  const history = {
    pushState() {},
    replaceState() {},
  };

  const localStorage = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
  };

  const baseFetch = fetchHandler || (async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));

  const sandbox = {
    URL,
    Headers,
    Response,
    queueMicrotask,
    console,
    location,
    document,
    history,
    localStorage,
    fetch: baseFetch,
    addEventListener() {},
  };
  sandbox.window = sandbox;

  vm.runInNewContext(SCRIPT_SOURCE, sandbox, { filename: 'ig-clean.user.js' });
  return { sandbox, redirects, attrs, listeners };
}

test('redirects algorithmic home / to /?variant=following', () => {
  const { redirects } = createSandbox({ href: 'https://www.instagram.com/' });
  assert.deepEqual(redirects, [
    { type: 'replace', url: 'https://www.instagram.com/?variant=following' },
  ]);
});

test('blocks /reels/ and /shop/ but allows direct /reel/<id> by default', () => {
  const reels = createSandbox({ href: 'https://www.instagram.com/reels/' });
  assert.equal(reels.redirects[0].url, 'https://www.instagram.com/?variant=following');

  const shop = createSandbox({ href: 'https://www.instagram.com/shop/' });
  assert.equal(shop.redirects[0].url, 'https://www.instagram.com/?variant=following');

  const directReel = createSandbox({ href: 'https://www.instagram.com/reel/Cx12345/' });
  assert.equal(directReel.redirects.length, 0);

  const directReelBlocked = createSandbox({
    href: 'https://www.instagram.com/reel/Cx12345/',
    storedConfig: { allowDirectReels: false },
  });
  assert.equal(directReelBlocked.redirects[0].url, 'https://www.instagram.com/?variant=following');
});

test('keeps /explore/ accessible for search while setting explore-hide attributes', () => {
  const { redirects, attrs } = createSandbox({ href: 'https://www.instagram.com/explore/' });
  assert.equal(redirects.length, 0);
  assert.equal(attrs.get('data-igc-hide-explore'), '1');
  assert.equal(attrs.get('data-igc-on-explore'), '1');
});

test('filters ads and suggested posts from feed fetch responses while keeping following posts', async () => {
  const payload = {
    data: {
      xdt_api__v1__feed__timeline__connection: {
        edges: [
          { node: { media: { pk: '1', user: { username: 'friend' } } } },
          { node: { ad: { ad_id: '99' } } },
          { node: { media: { pk: '2', ad_id: '100' } } },
          { node: { explore_story: { media: { pk: '3' } } } },
          { node: { suggested_users: { suggestions: [] } } },
        ],
        page_info: { end_cursor: 'abc', has_next_page: true },
      },
    },
  };

  const { sandbox } = createSandbox({
    fetchHandler: async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

  const res = await sandbox.fetch('https://www.instagram.com/graphql/query');
  const filtered = await res.json();
  const conn = filtered.data.xdt_api__v1__feed__timeline__connection;
  assert.equal(conn.edges.length, 1);
  assert.equal(conn.edges[0].node.media.pk, '1');
  assert.deepEqual(conn.page_info, { end_cursor: 'abc', has_next_page: true });
});

test('empties explore grid API payload when hideExploreGrid is enabled', async () => {
  const explorePayload = {
    sectional_items: [{ layout_type: 'media_grid', layout_content: { medias: [{ id: '1' }] } }],
    more_available: true,
  };

  const { sandbox } = createSandbox({
    fetchHandler: async () =>
      new Response(JSON.stringify(explorePayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

  const res = await sandbox.fetch('https://www.instagram.com/api/v1/discover/topical_explore/');
  const data = await res.json();
  assert.deepEqual(data.sectional_items, []);
});

test('falls back safely on corrupted localStorage config', () => {
  const { redirects } = createSandbox({
    href: 'https://www.instagram.com/',
    storedConfig: '{broken-json',
  });
  assert.equal(redirects[0].url, 'https://www.instagram.com/?variant=following');
});
