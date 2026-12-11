// Use only EdgeOne's GeoIP metadata. Do not return an IP or precise location.
export default function onRequest({ request }) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } });
  const country = request.eo?.geo?.countryCodeAlpha2?.trim().toUpperCase();
  const region = country === 'CN'
    ? 'cn'
    : (/^[A-Z]{2}$/.test(country || '') && !['XX', 'ZZ'].includes(country) ? 'overseas' : 'unknown');
  return new Response(JSON.stringify({ region }), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'CDN-Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
