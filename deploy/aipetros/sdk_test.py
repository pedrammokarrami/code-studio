#!/usr/bin/env python3
"""Real OpenAI Python SDK test against https://aipetros.xyz/v1."""

from __future__ import annotations

import os

from openai import OpenAI


def main() -> int:
    base_url = os.environ.get("PETROS_BASE_URL", "https://aipetros.xyz/v1")
    api_key = os.environ.get("API_KEY") or "sk-placeholder-open-gateway"
    client = OpenAI(base_url=base_url, api_key=api_key, timeout=120.0)

    response = client.chat.completions.create(
        model="petros-auto",
        messages=[{"role": "user", "content": "Say hello in Persian."}],
        max_tokens=128,
    )
    content = response.choices[0].message.content or ""
    assert content.strip(), "OpenAI SDK returned an empty answer"
    extra = getattr(response, "model_extra", None) or {}
    petros = extra.get("petros") if isinstance(extra, dict) else None
    provider = petros.get("provider") if isinstance(petros, dict) else "unknown"
    print(
        f"[PASS] OpenAI Python SDK non-stream: model={response.model} provider={provider} "
        f"chars={len(content)} content={content[:120]!r}",
        flush=True,
    )

    stream = client.chat.completions.create(
        model="petros-auto",
        messages=[{"role": "user", "content": "Count from 1 to 3."}],
        max_tokens=64,
        stream=True,
    )
    chunks = 0
    parts: list[str] = []
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
            chunks += 1
            parts.append(chunk.choices[0].delta.content)
    streamed = "".join(parts)
    assert streamed.strip(), "OpenAI SDK streaming returned an empty answer"
    print(
        f"[PASS] OpenAI Python SDK stream: chunks={chunks} chars={len(streamed)} "
        f"content={streamed[:120]!r}",
        flush=True,
    )
    print("[PASS] OpenAI Python SDK COMPATIBILITY PASSED", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
