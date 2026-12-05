"""Plan one vacuum action from text. Device control stays in the bridge routes."""
import getpass
import json
import os
from pathlib import Path
import tempfile

import requests

KEYFILE = Path(__file__).resolve().parents[1] / "gemini_api_key"
MODEL = "gemini-3.1-flash-lite"


def api_key():
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if key:
        return key
    try:
        return KEYFILE.read_text().strip()
    except OSError:
        return ""


def configure():
    key = getpass.getpass("Gemini-API-Schlüssel (Eingabe verborgen): ").strip()
    if not key or any(c.isspace() for c in key):
        raise SystemExit("Kein gültiger Schlüssel eingegeben.")
    with tempfile.NamedTemporaryFile(mode="w", dir=KEYFILE.parent, prefix=".gemini-", delete=False) as tmp:
        try:
            tmp.write(key)
            tmp.close()
            os.replace(tmp.name, KEYFILE)
        finally:
            Path(tmp.name).unlink(missing_ok=True)
    print("Gemini ist für die lokale Bridge eingerichtet.")


def suggest(text, controls, features):
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 500:
        raise ValueError("Bitte einen Auftrag mit höchstens 500 Zeichen eingeben.")
    key = api_key()
    if not key:
        raise RuntimeError("Gemini ist noch nicht eingerichtet. Auf dem Mac im Bridge-Ordner ./homerun gemini ausführen.")
    options = {k: v.get("options", [False, True] if v["kind"] == "bool" else [])
               for k, v in controls.items()}
    for k in ("home", "locate", "pause", "start", "stop"):
        if k in features:
            options[k] = []
    if "start" in features:
        options["resume"] = []
    options.update(status=[], unclear=[])
    schema = {"type": "OBJECT", "properties": {
        "action": {"type": "STRING", "enum": sorted(options)},
        "value": {"type": "STRING"},
        "rooms": {"type": "ARRAY", "items": {"type": "STRING"}}},
        "required": ["action", "value", "rooms"]}
    instruction = (
        "Classify one German vacuum request. A named room always means rooms, never start. "
        "start means explicitly clean the entire home. Copy requested room names only, without articles. "
        "For multiple actions, negation, guesses or missing details return unclear. "
        "For a status question return status. Encode a setting value as a string, "
        "lowercase true/false for booleans. Use an empty value for basic actions/triggers and "
        "an empty rooms list except for room cleaning. Valid actions and setting options: "
        + json.dumps(options, ensure_ascii=False))
    payload = {"systemInstruction": {"parts": [{"text": instruction}]},
               "contents": [{"role": "user", "parts": [{"text": text.strip()}]}],
               "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema}}
    try:
        reply = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
            headers={"x-goog-api-key": key}, json=payload, timeout=(5, 25), allow_redirects=False)
        if reply.status_code in (401, 403):
            raise RuntimeError("Google hat den Schlüssel oder den Modellzugriff abgelehnt.")
        if reply.status_code == 429:
            raise RuntimeError("Das Gemini-Kontingent ist aktuell ausgeschöpft.")
        reply.raise_for_status()
        candidate = reply.json()["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            raise ValueError()
        content = "".join(p["text"] for p in candidate["content"]["parts"] if "text" in p and not p.get("thought"))
        result = json.loads(content)
        action, raw, names = result["action"], result["value"], result["rooms"]
        if action not in options or not isinstance(raw, str) or not isinstance(names, list):
            raise ValueError()
        if len(names) > 24 or not all(isinstance(n, str) and 0 < len(n.strip()) <= 64 for n in names):
            raise ValueError()
        if names and action != "rooms":
            raise ValueError()
        proposal = {"action": action}
        if action == "rooms":
            proposal["roomNames"] = names
        values = options[action]
        if values:
            match = next((v for v in values if str(v).casefold() == raw.casefold()), None)
            if match is None:
                raise ValueError()
            proposal["value"] = match
        elif raw:
            raise ValueError()
        return proposal
    except requests.RequestException:
        raise RuntimeError("Gemini ist gerade nicht erreichbar. Die lokale Vorschau ist verfügbar.") from None
    except (ValueError, KeyError, TypeError, IndexError):
        return {"action": "unclear"}


if __name__ == "__main__":
    configure()
