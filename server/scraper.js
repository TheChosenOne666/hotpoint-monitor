const cheerio = require('cheerio');
// compatible fetch getter (prefer global fetch, otherwise dynamic import)
let _fetchFn = null;
function getFetch() {
  if (_fetchFn) return _fetchFn;
  if (typeof globalThis.fetch === 'function') {
    _fetchFn = globalThis.fetch.bind(globalThis);
    return _fetchFn;
  }
  // dynamic import for node-fetch (ESM)
  _fetchFn = async (...args) => {
    const mod = await import('node-fetch');
    return mod.default(...args);
  };
  return _fetchFn;
}

// config: timeout ms and retries (can be overridden by env)
const REQUEST_TIMEOUT = Number(process.env.REQUEST_TIMEOUT_MS || 10000);
const REQUEST_RETRIES = Number(process.env.REQUEST_RETRIES || 2);
const REQUEST_RETRY_DELAY = Number(process.env.REQUEST_RETRY_DELAY_MS || 500);

async function fetchWithTimeout(url, opts = {}) {
  const fetch = getFetch();
  if (!fetch) throw new Error('fetch unavailable');
  // use AbortController for timeout
  const controller = new (globalThis.AbortController || (await import('abort-controller')).default)();
  const id = setTimeout(() => controller.abort(), opts.timeout || REQUEST_TIMEOUT);
  try {
    const res = await fetch(url, { ...opts, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(id);
  }
}

async function retryFetch(url, opts = {}) {
  let lastErr = null;
  for (let i = 0; i <= REQUEST_RETRIES; i++) {
    try {
      return await fetchWithTimeout(url, opts);
    } catch (e) {
      lastErr = e;
      if (i < REQUEST_RETRIES) await new Promise(r => setTimeout(r, REQUEST_RETRY_DELAY));
    }
  }
  throw lastErr;
}
const ai = require('./ai');

// Example configurable sources. Extendable.
const SOURCES = [
  // search sources with optional alternatives array
  { name: 'Bing', type: 'search', templates: ['https://www.bing.com/search?q={q}'], engine: 'bing' },
  { name: 'Google', type: 'search', templates: ['https://www.google.com/search?q={q}'], engine: 'google' },
  { name: 'DuckDuckGo', type: 'search', templates: ['https://duckduckgo.com/html/?q={q}'], engine: 'duckduckgo' },
  { name: 'HackerNews RSS', type: 'rss', urls: ['https://hnrss.org/frontpage'] },
  { name: '搜狗', type: 'search', templates: ['https://www.sogou.com/web?query={q}'], engine: 'sogou' },
  { name: 'B 站', type: 'search', templates: ['https://search.bilibili.com/all?keyword={q}'], engine: 'bilibili' },
  { name: '微博', type: 'search', templates: ['https://s.weibo.com/weibo?q={q}'], engine: 'weibo' },
  { name: 'arXiv AI (cs.AI)', type: 'rss', urls: ['http://export.arxiv.org/rss/cs.AI'] }
];

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function scanAllKeywords(db, io, notifications) {
  const keywords = await db.all('SELECT * FROM keywords');
  for (const k of keywords) {
    await scanKeyword(db, io, notifications, k);
  }
}

async function scanKeyword(db, io, notifications, keywordRow) {
  const keyword = keywordRow.keyword;
  const candidates = [];
  // For each source, fetch candidate items (collectOnly mode)
  for (const src of SOURCES) {
    try {
      if (src.type === 'rss') {
        const urls = src.urls || (src.url ? [src.url] : []);
        for (const u of urls) {
          try {
            const items = await scanRssSource(db, io, notifications, keywordRow, { ...src, url: u, collectOnly: true });
            if (items && items.length) candidates.push(...items);
          } catch (e) { /* ignore per-source errors */ }
        }
      } else if (src.type === 'site') {
        try {
          const items = await scanSiteSource(db, io, notifications, keywordRow, { ...src, collectOnly: true });
          if (items && items.length) candidates.push(...items);
        } catch (e) {}
      } else if (src.type === 'search') {
        const templates = src.templates || (src.template ? [src.template] : []);
        for (const t of templates) {
          try {
            const items = await scanSearchSource(db, io, notifications, keywordRow, { ...src, template: t, collectOnly: true });
            if (items && items.length) candidates.push(...items);
          } catch (e) {}
        }
      }
      await sleep(400);
    } catch (err) {
      console.error('Error scanning source', src.name, err);
    }
  }

  // New workflow: analyze each candidate with AI model (GLM-4.7 if configured) using the full pipeline:
  // raw -> AI analysis (authenticity, relevance, importance, summary) -> if model indicates hotspot, push to realtime hotspots.
  for (const rep of candidates) {
    try {
      const result = await ai.analyzeContent(rep.title, rep.snippet || rep.description || '', keywordRow.keyword);
      if (result && result.is_hot) {
        const link = rep.url || '';
        try {
          await db.run('INSERT OR IGNORE INTO items (keyword_id, title, url, source, summary, score) VALUES (?, ?, ?, ?, ?, ?)', [keywordRow.id, rep.title, link, rep.source || '', result.summary || '', result.score || 0]);
          io.emit('hotspot', { keyword: keywordRow.keyword, title: rep.title, url: link, summary: result.summary, score: result.score, source: rep.source });
          await notifications.sendEmail(`Hotspot: ${rep.title}`, `<p>${result.summary}</p><p><a href="${link}">${link}</a></p>`);
        } catch (e) { console.error('Error storing/notifying hotspot', e); }
      }
      // non-hot items are not saved or exposed as pending per realtime-only requirement
    } catch (e) {
      console.error('Error analyzing candidate', e);
    }
  }
}

async function scanRssSource(db, io, notifications, keywordRow, src) {
  // src.url expected; if src.collectOnly true, return items instead of notifying
  const url = src.url;
  if (!url) return [];
  try {
    const res = await retryFetch(url, { headers: { 'User-Agent': 'HotpointMonitorBot/1.0 (+https://example.com)' } });
    if (!res.ok) return [];
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });
    const items = [];
    $('item').each((i, el) => {
      const title = $(el).find('title').text();
      const link = $(el).find('link').text();
      const desc = $(el).find('description').text();
      if ((title && title.toLowerCase().includes(keywordRow.keyword.toLowerCase())) || (desc && desc.toLowerCase().includes(keywordRow.keyword.toLowerCase()))) {
        items.push({ title: title || '', url: link || '', snippet: desc || '', source: src.name });
      }
    });
    if (src.collectOnly) return items;

    for (const it of items) {
      const result = await ai.analyzeContent(it.title, it.snippet, keywordRow.keyword);
      if (result && result.is_hot) {
        try {
          await db.run('INSERT OR IGNORE INTO items (keyword_id, title, url, source, summary, score) VALUES (?, ?, ?, ?, ?, ?)', [keywordRow.id, it.title, it.url, it.source, result.summary || '', result.score || 0]);
          io.emit('hotspot', { keyword: keywordRow.keyword, title: it.title, url: it.url, summary: result.summary, score: result.score, source: it.source });
          await notifications.sendEmail(`Hotspot: ${it.title}`, `<p>${result.summary}</p><p><a href="${it.url}">${it.url}</a></p>`);
        } catch (e) {}
      }
    }
    return items;
  } catch (e) {
    console.error('Error fetching RSS', url, e);
    return [];
  }
}

function absoluteUrl(href, base) {
  try {
    return new URL(href, base).toString();
  } catch (e) { return null; }
}

function extractLinksFromHTML($, base, keyword) {
  const found = [];
  const lower = (keyword || '').toLowerCase();
  $('a').each((i, el) => {
    const href = $(el).attr('href');
    const text = ($(el).text() || '').trim();
    if (!href) return;
    const url = absoluteUrl(href, base);
    if (!url) return;
    // prefer links where text or title contains keyword
    const title = ($(el).attr('title') || '').trim();
    if ((text && text.toLowerCase().includes(lower)) || (title && title.toLowerCase().includes(lower))) {
      found.push({ title: text || title || url, url });
    }
  });
  // if none matches, fallback: take first few unique absolute links
  if (found.length === 0) {
    const seen = new Set();
    $('a').each((i, el) => {
      if (found.length >= 8) return;
      const href = $(el).attr('href');
      const url = absoluteUrl(href, base);
      if (!url) return;
      if (seen.has(url)) return;
      seen.add(url);
      const text = ($(el).text() || '').trim();
      if (text.length < 2) return;
      found.push({ title: text, url });
    });
  }
  return found.slice(0, 10);
}

async function scanSearchSource(db, io, notifications, keywordRow, src) {
  const q = encodeURIComponent(keywordRow.keyword);
  const url = src.template.replace('{q}', q);
  try {
    const res = await retryFetch(url, { headers: { 'User-Agent': 'HotpointMonitorBot/1.0 (+https://example.com)' } });
    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);
    let items = [];
    // engine-specific selectors for better results
    if (src.engine === 'bing') {
      $('li.b_algo h2 a').each((i, el) => { const a = $(el); items.push({ title: a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    } else if (src.engine === 'duckduckgo') {
      $('a.result__a').each((i, el) => { const a = $(el); items.push({ title: a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    } else if (src.engine === 'google') {
      $('div.yuRUbf > a').each((i, el) => { const a = $(el); items.push({ title: a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    } else if (src.engine === 'bilibili') {
      $('a[href*="/video/"]').each((i, el) => { const a = $(el); items.push({ title: a.attr('title') || a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    } else if (src.engine === 'weibo') {
      $('.card-wrap a[href*="/status/"]').each((i, el) => { const a = $(el); items.push({ title: a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    } else if (src.engine === 'sogou') {
      $('div.vrwrap h3.vrTitle a').each((i, el) => { const a = $(el); items.push({ title: a.text().trim(), url: absoluteUrl(a.attr('href'), url), source: src.name }); });
    }
    if (items.length === 0) {
      items = extractLinksFromHTML($, url, keywordRow.keyword).map(it => ({ ...it, source: src.name }));
    }

    if (src.collectOnly) return items;

    for (const it of items) {
      if (!it || !it.url) continue;
      const title = it.title || '';
      const link = it.url;
      const desc = '';
      if ((title && title.includes(keywordRow.keyword)) || (desc && desc.includes(keywordRow.keyword))) {
        const result = await ai.analyzeContent(title, desc, keywordRow.keyword);
        if (result && result.is_hot) {
          try {
            await db.run('INSERT OR IGNORE INTO items (keyword_id, title, url, source, summary, score) VALUES (?, ?, ?, ?, ?, ?)', [keywordRow.id, title, link, src.name, result.summary || '', result.score || 0]);
            io.emit('hotspot', { keyword: keywordRow.keyword, title, url: link, summary: result.summary, score: result.score, source: src.name });
            await notifications.sendEmail(`Hotspot: ${title}`, `<p>${result.summary}</p><p><a href="${link}">${link}</a></p>`);
          } catch (e) { }
        }
      }
    }
    return items;
  } catch (e) {
    console.error('Error scanning search source', src.name, e);
    return [];
  }
}

async function scanSiteSource(db, io, notifications, keywordRow, src) {
  // Generic site scraper for pages listed in src.pages (array)
  if (!src.pages || !Array.isArray(src.pages)) return [];
  const collected = [];
  for (const pageUrl of src.pages) {
    try {
      const res = await retryFetch(pageUrl, { headers: { 'User-Agent': 'HotpointMonitorBot/1.0 (+https://example.com)' } });
      if (!res.ok) continue;
      const html = await res.text();
      const $ = cheerio.load(html);
      const title = ($('title').text() || '').trim();
      const desc = ($('meta[name="description"]').attr('content') || '').trim();
      // gather brief content
      let text = '';
      $('p').each((i, el) => { if (i < 20) text += $(el).text() + '\n'; });
      const combined = `${title}\n${desc}\n${text}`;
      if (combined.toLowerCase().includes(keywordRow.keyword.toLowerCase())) {
        collected.push({ title: title || combined.slice(0,120), url: pageUrl, snippet: combined, source: src.name });
        if (!src.collectOnly) {
          const result = await ai.analyzeContent(title, combined, keywordRow.keyword);
          if (result && result.is_hot) {
            try {
              await db.run('INSERT OR IGNORE INTO items (keyword_id, title, url, source, summary, score) VALUES (?, ?, ?, ?, ?, ?)', [keywordRow.id, title || combined.slice(0,120), pageUrl, src.name, result.summary || '', result.score || 0]);
              io.emit('hotspot', { keyword: keywordRow.keyword, title: title || pageUrl, url: pageUrl, summary: result.summary, score: result.score, source: src.name });
              await notifications.sendEmail(`Hotspot: ${title || pageUrl}`, `<p>${result.summary}</p><p><a href="${pageUrl}">${pageUrl}</a></p>`);
            } catch (e) {}
          }
        }
      }
    } catch (e) {
      console.error('Error scanning page', pageUrl, e);
    }
    // polite pause between pages
    await sleep(300);
  }
  return collected;
}

async function scanTwitter(db, io, notifications, keyword) {
  const API_KEY = process.env.TWITTERAPI_KEY;
  if (!API_KEY) return;
  let nextToken = null;
  let page = 0;
  const maxPages = 3;
  do {
    const params = new URLSearchParams();
    params.set('query', keyword);
    params.set('max_results', '10');
    if (nextToken) params.set('next_token', nextToken);
    const url = `https://twitterapi.io/api/v1/search/tweets?${params.toString()}`;
    const fetch = getFetch();
    if (!fetch) return;
    const res = await fetch(url, { headers: { 'Authorization': `Bearer ${API_KEY}` } });
    if (!res.ok) {
      console.warn('Twitter API responded', res.status);
      return;
    }
    const data = await res.json();
    if (!data || !data.data) return;
    for (const t of data.data) {
      const text = t.text || '';
      const link = `https://twitter.com/i/web/status/${t.id}`;
      const result = await ai.analyzeContent(text.slice(0, 500), text, keyword);
      if (result && result.is_hot) {
        try {
          await db.run('INSERT OR IGNORE INTO items (keyword_id, title, url, source, summary, score) VALUES ((SELECT id FROM keywords WHERE keyword = ?), ?, ?, ?, ?, ?)', [keyword, text.slice(0,120), link, 'Twitter', result.summary || '', result.score || 0]);
          io.emit('hotspot', { keyword, title: text.slice(0,120), url: link, summary: result.summary, score: result.score, source: 'Twitter' });
          await notifications.sendEmail(`Hotspot (Twitter): ${text.slice(0,40)}`, `<p>${result.summary}</p><p><a href="${link}">${link}</a></p>`);
        } catch (e) {}
      }
    }
    // get pagination token if present (support multiple response formats)
    nextToken = (data.meta && data.meta.next_token) || data.next_token || null;
    page += 1;
    // respect rate limits: brief pause
    await sleep(800);
  } while (nextToken && page < maxPages);
}

module.exports = { scanAllKeywords, scanKeyword };
