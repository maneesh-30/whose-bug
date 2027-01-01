// Point-in-time recovery of the main Render Postgres database.
export async function restoreTo(databaseId, when) {
  const res = await fetch(`https://api.render.com/v1/postgres/${databaseId}/recovery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RENDER_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ restoreTime: when }),
  });
  if (!res.ok) throw new Error(`Restore failed: ${res.status}`);
  return res.json();
}
