// Hands out short lived TURN credentials from Cloudflare so the key itself never ends up in the page.
// Without the env vars set it just says so, and the game sticks to STUN like before.
//   TURN_KEY_ID         the TURN key's id from the Cloudflare dashboard (Realtime > TURN Server)
//   TURN_KEY_API_TOKEN  the API token that came with it

const TTL = 6 * 60 * 60; // a game never lasts longer than this

let cached = null; // { at, servers }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const id = process.env.TURN_KEY_ID;
  const token = process.env.TURN_KEY_API_TOKEN;
  if (!id || !token) return res.status(200).json({ iceServers: [] });

  // the same credentials are fine for everyone for a while, no need to ask Cloudflare on every join
  if (cached && Date.now() - cached.at < 60 * 60 * 1000) return res.status(200).json({ iceServers: cached.servers });

  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    });
    if (!r.ok) throw new Error('cloudflare said ' + r.status);
    const data = await r.json();
    const list = Array.isArray(data.iceServers) ? data.iceServers : data.iceServers ? [data.iceServers] : [];
    // port 53 gets blocked by most browsers anyway, leave those out
    const servers = list.map((s) => ({ ...s, urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length);
    cached = { at: Date.now(), servers };
    return res.status(200).json({ iceServers: servers });
  } catch (err) {
    console.error('turn credentials', err.message);
    return res.status(200).json({ iceServers: [] });
  }
}
