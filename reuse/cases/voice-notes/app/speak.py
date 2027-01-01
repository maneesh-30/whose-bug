import os
import httpx

def read_aloud(note: str) -> bytes:
    r = httpx.post(
        "https://api.deepgram.com/v1/speak?model=aura-2-thalia-en",
        headers={"Authorization": f"Token {os.environ['DEEPGRAM_API_KEY']}"},
        json={"text": note},
        timeout=20,
    )
    r.raise_for_status()
    return r.content
