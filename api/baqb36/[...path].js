// Forwards /baqb36/* to in.crispstats.com. Sends only the headers below:
// never visitors' cookies or authorization.
export const config = { runtime: 'edge' };

const UPSTREAM = 'https://in.crispstats.com/p/';
const FORWARD = ['content-type', 'user-agent', 'accept-language', 'referer', 'origin', 'if-none-match'];
const RETURN = ['content-type', 'cache-control', 'etag', 'access-control-allow-origin'];

export default async function handler(request) {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return new Response(null, { status: 405 });
  }

  const url = new URL(request.url);
  const match = url.pathname.match(/\/baqb36\/(.*)$/);
  if (!match) return new Response(null, { status: 404 });

  let segments;
  try {
    segments = match[1].split('/').map((segment) => decodeURIComponent(segment));
  } catch {
    return new Response(null, { status: 404 });
  }
  // Plain segments only: nothing that could climb out of the collector's path.
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || /[/\\]/.test(segment))) {
    return new Response(null, { status: 404 });
  }

  const headers = new Headers();
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  // The visitor's address: Cloudflare, then most hosts, then the first hop.
  const visitor =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (visitor) headers.set('x-forwarded-for', visitor);

  // Where the visitor is, when the host says so (Vercel, Cloudflare).
  const country = request.headers.get('x-vercel-ip-country') ?? request.headers.get('cf-ipcountry');
  const region = request.headers.get('x-vercel-ip-country-region') ?? request.headers.get('cf-region-code');
  const city = request.headers.get('x-vercel-ip-city') ?? request.headers.get('cf-ipcity');
  if (country && /^[A-Z]{2}$/.test(country) && country !== 'XX') headers.set('x-crispstats-country', country);
  if (region) headers.set('x-crispstats-region', region);
  if (city) {
    try {
      headers.set('x-crispstats-city', encodeURIComponent(decodeURIComponent(city)));
    } catch {
      // Send the hit without a city rather than fail it.
    }
  }

  const upstream = await fetch(
    UPSTREAM + segments.map((segment) => encodeURIComponent(segment)).join('/') + url.search,
    {
      method: request.method,
      headers,
      body: request.method === 'POST' ? await request.arrayBuffer() : undefined,
      cache: 'no-store',
    },
  );

  const out = new Headers();
  for (const name of RETURN) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
