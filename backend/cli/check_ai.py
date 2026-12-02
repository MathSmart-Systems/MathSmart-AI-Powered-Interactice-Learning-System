"""One bounded Gemini connectivity check, without printing environment values.

Run through `npm run check:ai` to use the same root environment loader as dev.
This sends synthetic evidence only, and does not read or write learner records.
"""

from __future__ import annotations

import asyncio

from pydantic import ValidationError

from app.config import Settings
from modules.shared.gemini_adapter import GeminiAdapter


async def check(settings: Settings) -> int:
    if not settings.gemini_enabled:
        print("Gemini is disabled. Enable GEMINI_ENABLED to run the connectivity check.")
        return 2
    result = await GeminiAdapter(settings).advise(
        purpose="connectivity check",
        evidence={"grade": "Grade 6 mathematics", "topic": "fractions"},
        instructions="Reply with one short encouraging sentence about practising fractions.",
    )
    if result is None:
        print("Gemini request failed. Authored feedback remains available.")
        return 1
    print("Gemini request succeeded. Advisory text was received.")
    return 0


def main() -> int:
    try:
        settings = Settings()
    except ValidationError as error:
        # Location names only. Never render errors containing original inputs.
        fields = sorted({str(item["loc"][0]).upper() for item in error.errors() if item["loc"]})
        print("Missing or invalid configuration: " + ", ".join(fields or ["Gemini settings"]))
        return 2
    return asyncio.run(check(settings))


if __name__ == "__main__":
    raise SystemExit(main())
