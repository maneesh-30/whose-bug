import json
import os
import websockets

SETTINGS = {
    "type": "Settings",
    "agent": {
        "listen": {"provider": {"type": "deepgram", "model": "nova-3"}},
        "think": {"provider": {"type": "google", "model": "gemini-2.5-flash"}},
        "speak": {"provider": {"type": "deepgram", "model": "aura-2-thalia-en"}},
    },
}

async def start_helper():
    ws = await websockets.connect(
        "wss://agent.deepgram.com/v1/agent/converse",
        additional_headers={"Authorization": f"Token {os.environ['DEEPGRAM_API_KEY']}"},
    )
    await ws.send(json.dumps(SETTINGS))
    return ws
