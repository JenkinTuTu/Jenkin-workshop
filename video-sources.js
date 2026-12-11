/* Portfolio playback routing. Language only selects UI copy, never a route. */
(() => {
  'use strict';

  const labels = {
    zh: {
      source: '播放源', domestic: '中国大陆源', overseas: '海外源', auto: '自动',
      detecting: '正在选择播放源…',
      overseasOnly: '这条作品目前只有海外源。若播放器无法加载，可在原平台打开；中国大陆网络可能无法访问。',
      domesticOnly: '这条作品目前只有中国大陆源。',
      domesticError: '中国大陆源暂时无法播放。可以重试，或切换到海外源。',
      domesticOnlyError: '中国大陆源暂时无法播放，请重试。',
      retry: '重试中国大陆源', original: '在原平台打开'
    },
    ja: {
      source: '再生ソース', domestic: '中国本土向け', overseas: '海外向け', auto: '自動',
      detecting: '再生ソースを選択しています…',
      overseasOnly: 'この作品は海外向けソースのみです。再生できない場合は元の配信サイトをお試しください。中国本土ではアクセスできない場合があります。',
      domesticOnly: 'この作品は中国本土向けソースのみです。',
      domesticError: '中国本土向けソースを再生できません。再試行するか、海外向けソースに切り替えてください。',
      domesticOnlyError: '中国本土向けソースを再生できません。再試行してください。',
      retry: '中国本土向けソースを再試行', original: '元の配信サイトで開く'
    },
    en: {
      source: 'Playback source', domestic: 'Mainland China', overseas: 'International', auto: 'Auto',
      detecting: 'Selecting playback source…',
      overseasOnly: 'This film only has an international source. If the player will not load, try opening it on the original platform. It may not be reachable from mainland China.',
      domesticOnly: 'This film only has a mainland China source.',
      domesticError: 'The mainland China source is unavailable. Retry it or switch to the international source.',
      domesticOnlyError: 'The mainland China source is unavailable. Please retry.',
      retry: 'Retry mainland China source', original: 'Open on original platform'
    }
  };

  const geoHosts = new Set(['jenkinworkshop.com', 'www.jenkinworkshop.com']);
  const prefPrefix = 'jenkin-playback-source:';
  let regionRequest;

  function secureUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url : null;
    } catch {
      return null;
    }
  }

  function getRegion() {
    if (!geoHosts.has(window.location.hostname)) return Promise.resolve('unknown');
    if (!regionRequest) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 1500);
      regionRequest = fetch('/api/video-region', {
        signal: controller.signal, cache: 'no-store', credentials: 'omit', redirect: 'error'
      }).then(response => {
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null;
        return response.json();
      }).then(data => ['cn', 'overseas'].includes(data?.region) ? data.region : 'unknown')
        .catch(() => 'unknown')
        .finally(() => window.clearTimeout(timer));
    }
    return regionRequest;
  }

  function originalUrl(source, fallback) {
    const explicit = secureUrl(fallback);
    if (explicit) return explicit;
    if (!source) return null;
    if (source.hostname === 'geo.dailymotion.com' || source.hostname === 'www.dailymotion.com') {
      const id = source.searchParams.get('video') || source.pathname.match(/\/video\/([a-z0-9]+)\/?$/i)?.[1];
      if (id) return new URL('https://www.dailymotion.com/video/' + encodeURIComponent(id));
    }
    if (source.hostname === 'player.vimeo.com') {
      const id = source.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
      if (id) {
        const hash = source.searchParams.get('h');
        if (hash && !/^[a-z0-9]+$/i.test(hash)) return source;
        return new URL('https://vimeo.com/' + id + (hash ? '/' + hash : ''));
      }
    }
    return source;
  }

  function savedMode(key) {
    try {
      const value = localStorage.getItem(prefPrefix + key);
      return ['domestic', 'overseas'].includes(value) ? value : 'auto';
    } catch {
      return 'auto';
    }
  }

  function saveMode(key, mode) {
    try {
      if (mode === 'auto') localStorage.removeItem(prefPrefix + key);
      else localStorage.setItem(prefPrefix + key, mode);
    } catch { /* Private mode / blocked storage: switching still works for this visit. */ }
  }

  function create(clip, options) {
    const domestic = secureUrl(clip.domestic);
    const overseas = secureUrl(clip.source);
    if (!domestic && !overseas) return null;

    const copy = labels[options.language] || labels.en;
    const key = options.key;
    const hasBoth = Boolean(domestic && overseas);
    const section = document.createElement('section');
    section.className = 'project-video';
    const wrapper = document.createElement('div');
    wrapper.className = 'video-wrapper';
    const controls = document.createElement('div');
    controls.className = 'work-video-controls';
    const actions = document.createElement('div');
    actions.className = 'work-video-controls__actions';

    const title = document.createElement('span');
    title.className = 'work-video-controls__label';
    title.textContent = copy.source + ':';
    const active = document.createElement('span');
    active.className = 'work-video-controls__active';
    active.setAttribute('role', 'status');
    const message = document.createElement('p');
    message.className = 'work-video-controls__message';
    message.setAttribute('role', 'status');
    message.hidden = true;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = copy.retry;
    retry.hidden = true;

    let selectedMode = hasBoth ? savedMode(key) : (domestic ? 'domestic' : 'overseas');
    let current;
    let sequence = 0;
    const buttons = {};

    function updateMessage() {
      message.textContent = hasBoth ? '' : (domestic ? copy.domesticOnly : copy.overseasOnly);
      message.hidden = hasBoth;
      retry.hidden = true;
    }

    function render(kind, force = false) {
      if (!force && current === kind) return;
      current = kind;
      active.textContent = copy[kind];
      updateMessage();

      const old = wrapper.querySelector('video');
      if (old) {
        old.pause();
        old.removeAttribute('src');
        old.load();
      }

      if (kind === 'domestic') {
        const video = document.createElement('video');
        video.controls = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.setAttribute('aria-label', options.title);
        video.addEventListener('error', () => {
          if (wrapper.firstElementChild !== video) return;
          message.textContent = overseas ? copy.domesticError : copy.domesticOnlyError;
          message.hidden = false;
          retry.hidden = false;
        }, { once: true });
        wrapper.replaceChildren(video);
        video.src = domestic.href;
      } else {
        const frame = document.createElement('iframe');
        const url = new URL(overseas.href);
        url.searchParams.set('autoplay', '1');
        frame.title = options.title;
        frame.loading = 'eager';
        frame.allow = 'autoplay; fullscreen; picture-in-picture; web-share';
        frame.allowFullscreen = true;
        if (url.hostname.endsWith('.dailymotion.com') || url.hostname === 'dailymotion.com') {
          frame.referrerPolicy = 'strict-origin-when-cross-origin';
        }
        frame.src = url.href;
        wrapper.replaceChildren(frame);
      }
      section.dataset.playbackSource = kind;
    }

    function select(mode) {
      selectedMode = mode;
      for (const [name, button] of Object.entries(buttons)) {
        button.setAttribute('aria-pressed', String(name === selectedMode));
      }

      const index = ++sequence;
      if (mode !== 'auto') return render(mode);
      if (!current) active.textContent = copy.detecting;
      getRegion().then(region => {
        if (index === sequence && section.isConnected) render(region === 'cn' ? 'domestic' : 'overseas');
      });
    }

    actions.append(title, active);
    if (hasBoth) {
      for (const name of ['auto', 'domestic', 'overseas']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = copy[name];
        button.addEventListener('click', () => {
          saveMode(key, name);
          select(name);
        });
        buttons[name] = button;
        actions.append(button);
      }
    }
    retry.addEventListener('click', () => render('domestic', true));
    actions.append(retry);

    const linkUrl = originalUrl(overseas, options.external);
    if (linkUrl) {
      const link = document.createElement('a');
      link.href = linkUrl.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = copy.original;
      actions.append(link);
    }
    controls.append(actions, message);
    section.append(wrapper, controls);
    select(selectedMode);
    return section;
  }

  window.JenkinVideoSources = { create };
})();
