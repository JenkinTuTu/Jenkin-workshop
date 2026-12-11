const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const player = read('video-sources.js');
const regionFn = read('edge-functions/api/video-region.js').replace('export default function', 'function');

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.events = {};
    this.textContent = '';
  }
  append(...nodes) { this.children.push(...nodes); nodes.forEach(node => { node.parent = this; }); }
  replaceChildren(...nodes) {
    this.children.forEach(node => { node.parent = undefined; });
    this.children = [];
    this.append(...nodes);
  }
  get firstElementChild() { return this.children[0]; }
  get isConnected() { return this.tagName === 'root' || !!this.parent?.isConnected; }
  setAttribute(key, value) { this.attributes[key] = value; }
  removeAttribute(key) { delete this[key]; delete this.attributes[key]; }
  addEventListener(type, callback) { this.events[type] = callback; }
  querySelector(tagName) { return this.children.find(node => node.tagName === tagName); }
  pause() { this.paused = true; }
  load() { this.loaded = true; }
}

const overseas = 'https://geo.dailymotion.com/player.html?video=xat4pby&autoplay=0&mute=1&controls=1';
const domestic = 'https://media.jenkinworkshop.com/portfolio/example.mp4';
const clip = { source: overseas, domestic };
const tick = () => new Promise(resolve => setImmediate(resolve));

function mount({ hostname = 'jenkinworkshop.com', fetch, preference, language = 'en' } = {}) {
  const root = new Element('root');
  const values = new Map(preference ? [['jenkin-playback-source:example:0', preference]] : []);
  const window = { location: { hostname }, setTimeout, clearTimeout };
  let calls = 0;
  vm.runInNewContext(player, {
    URL, window, document: { createElement: name => new Element(name) }, AbortController,
    fetch(...args) { calls++; return fetch ? fetch(...args) : Promise.reject(new Error('offline')); },
    localStorage: {
      getItem: key => values.get(key),
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key)
    }
  });

  return {
    root, values, calls: () => calls,
    create(data, options = {}) {
      const node = window.JenkinVideoSources.create(data, { title: 'Example', language, key: 'example:0', ...options });
      if (node) root.append(node);
      return node;
    }
  };
}

const respond = region => Promise.resolve(new Response(JSON.stringify({ region }), {
  headers: { 'Content-Type': 'application/json' }
}));
const buttons = node => node.children[1].children[0].children.filter(el => el.tagName === 'button' && !el.hidden);
const wrappers = node => node.children[0];
const link = node => node.children[1].children[0].querySelector('a');

test('classifies only CN as mainland; omits viewer IP and disables caching', async () => {
  const onRequest = vm.runInNewContext(regionFn + '\nonRequest;', { Response });
  for (const [country, region] of [['CN', 'cn'], ['HK', 'overseas'], ['JP', 'overseas'], ['ZZ', 'unknown'], [undefined, 'unknown']]) {
    const result = onRequest({ request: { method: 'GET', eo: { geo: { countryCodeAlpha2: country }, clientIp: '192.0.2.10' } } });
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await result.json(), { region });
  }
  assert.deepEqual(await onRequest({ request: { method: 'GET' } }).json(), { region: 'unknown' });
});

test('official production host selects native MP4 for mainland even in Japanese UI', async () => {
  const h = mount({ language: 'ja', fetch: (url, options) => {
    assert.equal(url, '/api/video-region');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    return respond('cn');
  } });
  const n = h.create(clip);
  await tick();
  assert.equal(n.dataset.playbackSource, 'domestic');
  assert.equal(wrappers(n).firstElementChild.tagName, 'video');
  assert.equal(wrappers(n).firstElementChild.src, domestic);
  assert.equal(wrappers(n).firstElementChild.controls, true);
  assert.equal(wrappers(n).firstElementChild.playsInline, true);
});

test('overseas/unknown fall back to unchanged player in Chinese UI', async () => {
  for (const fetch of [() => respond('overseas'), () => respond('unknown'), () => Promise.reject()]) {
    const h = mount({ language: 'zh', fetch });
    const n = h.create(clip);
    await tick();
    assert.equal(n.dataset.playbackSource, 'overseas');
    assert.equal(wrappers(n).firstElementChild.src, overseas.replace('autoplay=0', 'autoplay=1'));
  }
});

test('static GitHub Pages makes no geo call; manual playout switch is reversible and stored', async () => {
  const h = mount({ hostname: 'jenkintutu.github.io' });
  const n = h.create(clip);
  await tick();
  assert.equal(h.calls(), 0);
  assert.equal(n.dataset.playbackSource, 'overseas');
  buttons(n)[1].events.click();
  assert.equal(buttons(n)[1].attributes['aria-pressed'], 'true');
  assert.equal(h.values.get('jenkin-playback-source:example:0'), 'domestic');
  const old = wrappers(n).firstElementChild;
  buttons(n)[2].events.click();
  assert.equal(n.dataset.playbackSource, 'overseas');
  assert.equal(old.paused, true);
  buttons(n)[0].events.click();
  await tick();
  assert.equal(h.values.size, 0);
});

test('saved mode wins immediately and an in-flight geo response cannot override a click', async () => {
  const saved = mount({ preference: 'domestic', fetch: () => respond('overseas') });
  assert.equal(saved.create(clip).dataset.playbackSource, 'domestic');
  assert.equal(saved.calls(), 0);
  let resolve;
  const h = mount({ fetch: () => new Promise(r => { resolve = r; }) });
  const n = h.create(clip);
  buttons(n)[2].events.click();
  resolve(new Response('{"region":"cn"}', { headers: { 'Content-Type': 'application/json' } }));
  await tick();
  assert.equal(n.dataset.playbackSource, 'overseas');
});

test('overseas-only hints are localized, can open original, and do not call GEO', () => {
  const h = mount({ language: 'zh' });
  const n = h.create({ source: overseas, domestic: 'javascript:alert(1)' });
  assert.equal(n.dataset.playbackSource, 'overseas');
  assert.equal(h.calls(), 0);
  assert.equal(buttons(n).length, 0);
  assert.match(n.children[1].children[1].textContent, /只有海外源/);
  assert.equal(link(n).href, 'https://www.dailymotion.com/video/xat4pby');
  const vimeo = h.create({ source: 'https://player.vimeo.com/video/42?h=abc123' });
  assert.equal(link(vimeo).href, 'https://vimeo.com/42/abc123');
});

test('DOM exposes retry and still allows switching after a local video error', () => {
  const h = mount({ preference: 'domestic' });
  const n = h.create(clip);
  const old = wrappers(n).firstElementChild;
  old.events.error();
  assert.match(n.children[1].children[1].textContent, /unavailable/);
  const retry = buttons(n)[3];
  assert.match(retry.textContent, /Retry/);
  retry.events.click();
  assert.notEqual(wrappers(n).firstElementChild, old);
  buttons(n)[2].events.click();
  assert.equal(n.dataset.playbackSource, 'overseas');
});

test('portfolio page keeps current licence display and uses both single and multi-clip config', () => {
  const index = read('index.html');
  assert.match(index, /https:\/\/beian\.miit\.gov\.cn\/.*冀ICP备2026031049号-1/);
  assert.match(index, /project\.videos \|\| \(project\.video \|\| project\.domestic/);
  assert.match(index, /source: project\.video, domestic: project\.domestic/);
  assert.match(index, /JenkinVideoSources\?\.create\(clip/);
  const window = {};
  vm.runInNewContext(read('projects.js'), { window });
  const clips = Object.values(window.JENKIN_PROJECTS).flatMap(project =>
    (project.videos || [{ source: project.video }]).filter(item => item.source)
  );
  assert.ok(clips.length >= 33);
  assert.ok(clips.some(item => item.source.startsWith('https://player.vimeo.com/')));
  assert.ok(clips.some(item => item.source.startsWith('https://geo.dailymotion.com/')));
});
