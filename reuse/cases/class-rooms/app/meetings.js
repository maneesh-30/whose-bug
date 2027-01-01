export async function createClass(token, topic, start) {
  const res = await fetch('https://api.zoom.us/v2/users/me/meetings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, type: 2, start_time: start, settings: { join_before_host: true } }),
  });
  if (!res.ok) throw new Error(`Could not create the class: ${res.status}`);
  return (await res.json()).join_url;
}
