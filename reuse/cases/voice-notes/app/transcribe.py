import os
import httpx

def transcribe(audio: bytes) -> str:
    r = httpx.post(
        "https://api.deepgram.com/v1/listen?model=nova-3&language=en-IN",
        headers={"Authorization": f"Token {os.environ['DEEPGRAM_API_KEY']}", "Content-Type": "audio/wav"},
        content=audio,
    )
    return r.json()["results"]["channels"][0]["alternatives"][0]["transcript"]
