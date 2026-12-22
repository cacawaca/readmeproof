const PRIVATE = /^(?:localhost|.*\.(?:localhost|local|test|example|invalid|internal)|(?:.*\.)?example\.(?:com|org|net)|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|\[::1?\])$/i;

export function isPublicUrl(url) {
  if (/[{}<>$]|\.\.\.|…/.test(url)) return false;
  try { const { protocol, hostname } = new URL(url); return /^https?:$/.test(protocol) && hostname.includes('.') && !PRIVATE.test(hostname); } catch { return false; }
}

// Map url -> { state: 'ok' | 'broken' | 'unknown', detail }. Only a clear "it is not there" counts as broken.
export async function checkUrls(urls, { concurrency = 4, timeout = 15_000, fetcher = fetch } = {}) {
  const queue = [...new Set(urls)];
  const results = new Map();
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift();
      results.set(url, await checkUrl(url, timeout, fetcher));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return results;
}

async function checkUrl(url, timeout, fetcher) {
  let last;
  // Some servers answer HEAD wrongly, so a failure is confirmed with GET.
  for (const method of ['HEAD', 'GET']) {
    try {
      const response = await fetcher(url, { method, redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'readmeproof (link checker)', accept: '*/*' } });
      await response.body?.cancel();
      if (response.ok) return { state: 'ok', detail: `HTTP ${response.status}` };
      last = { state: response.status === 404 || response.status === 410 ? 'broken' : 'unknown', detail: `HTTP ${response.status}` };
    } catch (error) {
      const code = error.cause?.code ?? error.name;
      last = { state: code === 'ENOTFOUND' ? 'broken' : 'unknown', detail: code === 'ENOTFOUND' ? 'the host does not exist' : code === 'TimeoutError' ? 'timed out' : code };
    }
  }
  return last;
}
