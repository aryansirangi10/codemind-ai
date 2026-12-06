"""Optional LLM providers (OpenAI-compatible, OpenRouter, Gemini) behind one small interface."""
import json
import logging
import re
from typing import Dict, List, Optional, Tuple

import requests

from app.analysis.base import CATEGORIES, SEVERITIES, Finding, SourceFile
from app.config import settings

log = logging.getLogger("codemind.ai")

DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "openrouter": "openai/gpt-4o-mini",
    "gemini": "gemini-2.0-flash",
}
CATEGORY_ALIASES = {
    "bug": "reliability", "bugs": "reliability", "correctness": "reliability", "error-handling": "reliability",
    "complexity": "maintainability", "smell": "maintainability", "style": "maintainability", "readability": "maintainability",
    "docs": "documentation", "perf": "performance",
}
MAX_PROMPT_CHARS = 40_000


class AIError(Exception):
    pass


def _key_for(provider: str) -> Optional[str]:
    return {"openai": settings.OPENAI_API_KEY, "openrouter": settings.OPENROUTER_API_KEY,
            "gemini": settings.GEMINI_API_KEY}.get(provider) or None


def active_provider() -> Optional[Tuple[str, str]]:
    if not settings.AI_ENABLED:
        return None
    order = [settings.AI_PROVIDER] if settings.AI_PROVIDER else ["openai", "openrouter", "gemini"]
    for provider in order:
        if provider in DEFAULT_MODELS and _key_for(provider):
            return provider, settings.AI_MODEL or DEFAULT_MODELS[provider]
    return None


def status() -> Dict:
    active = active_provider()
    return {"enabled": bool(active), "provider": active[0] if active else None, "model": active[1] if active else None}


def _post(url: str, headers: Dict, payload: Dict) -> Dict:
    try:
        resp = requests.post(url, headers=headers, json=payload, timeout=settings.AI_TIMEOUT_SECONDS)
    except requests.Timeout:
        raise AIError(f"AI provider timed out after {settings.AI_TIMEOUT_SECONDS}s")
    except requests.RequestException as exc:
        raise AIError(f"AI provider unreachable: {exc.__class__.__name__}")
    if resp.status_code != 200:
        detail = ""
        try:
            body = resp.json()
            err = body.get("error") if isinstance(body, dict) else None
            detail = (err.get("message") if isinstance(err, dict) else err) or ""
        except ValueError:
            detail = resp.text[:200]
        raise AIError(f"AI provider returned HTTP {resp.status_code}: {str(detail)[:240]}")
    return resp.json()


def chat(system: str, messages: List[Dict[str, str]], json_mode: bool = False) -> str:
    active = active_provider()
    if not active:
        raise AIError("No AI provider configured")
    provider, model = active
    key = _key_for(provider)
    if provider in ("openai", "openrouter"):
        base = settings.OPENAI_BASE_URL.rstrip("/") if provider == "openai" else "https://openrouter.ai/api/v1"
        payload = {"model": model, "temperature": 0.2,
                   "messages": [{"role": "system", "content": system}] + messages}
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        data = _post(f"{base}/chat/completions", {"Authorization": f"Bearer {key}"}, payload)
        try:
            return data["choices"][0]["message"]["content"] or ""
        except (KeyError, IndexError, TypeError):
            raise AIError("AI provider returned an unexpected response shape")
    # Gemini
    contents = [{"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]} for m in messages]
    payload = {"systemInstruction": {"parts": [{"text": system}]}, "contents": contents,
               "generationConfig": {"temperature": 0.2}}
    if json_mode:
        payload["generationConfig"]["responseMimeType"] = "application/json"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    data = _post(url, {"x-goog-api-key": key}, payload)
    try:
        return "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
    except (KeyError, IndexError, TypeError):
        raise AIError("AI provider returned an unexpected response shape")


def _parse_json(text: str) -> Dict:
    text = text.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fenced:
        text = fenced.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise AIError("AI response did not contain JSON")
    try:
        return json.loads(text[start:end + 1])
    except json.JSONDecodeError as exc:
        raise AIError(f"AI response was not valid JSON ({exc.msg})")


REVIEW_SYSTEM = """You are a senior staff engineer performing a precise code review.
A deterministic static analyzer has already run; its findings are listed for you. Do NOT repeat them.
Report only additional, concrete, high-confidence problems: logic bugs, race conditions, missing validation,
authorization gaps, resource leaks, incorrect error handling, performance traps, and confusing design.
Never invent line numbers: use the numbers shown at the start of each code line.

Respond with a single JSON object and nothing else:
{
  "summary": "2-3 sentence overall assessment of the code's quality and its most important risk",
  "findings": [
    {
      "file_path": "exact path from the input",
      "line": 12,
      "title": "short title (max 8 words)",
      "category": "security|reliability|performance|maintainability|documentation",
      "severity": "critical|high|medium|low|info",
      "message": "what is wrong and why it matters, specific to this code",
      "suggestion": "how to fix it",
      "fix_code": "corrected code snippet, or empty string"
    }
  ]
}
Return at most 8 findings. Return an empty findings list if the static results already cover everything."""


def _numbered(src: SourceFile) -> str:
    width = len(str(len(src.lines)))
    return "\n".join(f"{str(i).rjust(width)} | {line}" for i, line in enumerate(src.lines, start=1))


def review(files: List[SourceFile], static_findings: List[Finding]) -> Tuple[List[Finding], str, str]:
    """Returns (ai_findings, ai_summary, engine_label). Raises AIError on any failure."""
    active = active_provider()
    if not active:
        raise AIError("No AI provider configured")
    blocks, budget = [], MAX_PROMPT_CHARS
    for src in files:
        block = f"### File: {src.path} ({src.language})\n{_numbered(src)}\n"
        if len(block) > budget:
            block = block[:budget] + "\n… (truncated)\n"
        blocks.append(block)
        budget -= len(block)
        if budget <= 0:
            break
    known = "\n".join(f"- {f.file_path}:{f.line} [{f.severity}] {f.rule_id} {f.title}" for f in static_findings[:60]) or "- none"
    prompt = f"Static analyzer findings (already reported):\n{known}\n\nCode to review:\n\n" + "\n".join(blocks)

    data = _parse_json(chat(REVIEW_SYSTEM, [{"role": "user", "content": prompt}], json_mode=True))
    by_path = {s.path: s for s in files}
    out: List[Finding] = []
    for item in (data.get("findings") or [])[:8]:
        if not isinstance(item, dict):
            continue
        path = str(item.get("file_path") or files[0].path)
        src = by_path.get(path) or (files[0] if len(files) == 1 else None)
        if src is None:
            continue
        try:
            line = int(item.get("line") or 1)
        except (TypeError, ValueError):
            line = 1
        last = len(src.lines)
        while last > 1 and not src.lines[last - 1].strip():
            last -= 1
        line = min(max(1, line), last)
        category = str(item.get("category", "maintainability")).lower()
        category = CATEGORY_ALIASES.get(category, category)
        if category not in CATEGORIES:
            category = "maintainability"
        severity = str(item.get("severity", "medium")).lower()
        if severity not in SEVERITIES:
            severity = "medium"
        title = str(item.get("title") or "AI finding")[:120]
        message = str(item.get("message") or "").strip()
        if not message:
            continue
        out.append(Finding(
            rule_id=f"AI-{category[:3].upper()}", title=title, message=message, category=category,
            severity=severity, file_path=src.path, line=line, snippet=src.snippet(line) or None,
            suggestion=str(item.get("suggestion") or "").strip() or None,
            fix_code=str(item.get("fix_code") or "").strip() or None,
            confidence="medium", source="ai",
        ))
    summary = str(data.get("summary") or "").strip()
    return out, summary, f"{active[0]}:{active[1]}"
