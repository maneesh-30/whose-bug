import { createClass } from './meetings.js';
export async function onJoin(button, token) { location.href = await createClass(token, button.dataset.topic, button.dataset.start); }
