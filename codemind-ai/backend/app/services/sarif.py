"""SARIF 2.1.0 export, the format GitHub code scanning and most CI tools ingest."""
from typing import Dict, Iterable, List

from app.analysis.rules import RULES
from app import __version__ as APP_VERSION

LEVEL = {"critical": "error", "high": "error", "medium": "warning", "low": "note", "info": "note"}
SECURITY_SEVERITY = {"critical": "9.5", "high": "7.5", "medium": "5.0", "low": "2.5", "info": "0.5"}


def _rule_entry(rule_id: str, title: str, category: str, severity: str) -> Dict:
    rule = RULES.get(rule_id)
    tags = [category] + ([rule.cwe] if rule and rule.cwe else [])
    entry = {
        "id": rule_id,
        "name": "".join(w.capitalize() for w in title.replace("(", " ").replace(")", " ").split()),
        "shortDescription": {"text": title},
        "defaultConfiguration": {"level": LEVEL.get(severity, "warning")},
        "properties": {"tags": tags, "security-severity": SECURITY_SEVERITY.get(severity, "5.0")},
    }
    if rule:
        entry["fullDescription"] = {"text": rule.description}
        entry["help"] = {"text": rule.remediation, "markdown": f"**Fix:** {rule.remediation}"}
        if rule.cwe:
            entry["helpUri"] = f"https://cwe.mitre.org/data/definitions/{rule.cwe.split('-')[-1]}.html"
    return entry


def to_sarif(findings: Iterable[Dict]) -> Dict:
    """findings: dicts with rule_id, title, message, category, severity, file_path, line, end_line, suggestion."""
    rules: Dict[str, Dict] = {}
    results: List[Dict] = []
    for f in findings:
        rid = f["rule_id"]
        if rid not in rules:
            rules[rid] = _rule_entry(rid, f["title"], f["category"], f["severity"])
        region = {"startLine": int(f.get("line") or 1)}
        if f.get("end_line") and int(f["end_line"]) >= region["startLine"]:
            region["endLine"] = int(f["end_line"])
        message = f["message"] + (f" Fix: {f['suggestion']}" if f.get("suggestion") else "")
        results.append({
            "ruleId": rid,
            "ruleIndex": list(rules).index(rid),
            "level": LEVEL.get(f["severity"], "warning"),
            "message": {"text": message},
            "locations": [{"physicalLocation": {"artifactLocation": {"uri": f["file_path"]}, "region": region}}],
            "properties": {"severity": f["severity"], "category": f["category"], "source": f.get("source", "static")},
        })
    return {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [{
            "tool": {"driver": {"name": "CodeMind AI", "version": APP_VERSION,
                                "informationUri": "https://github.com/aryansirangi10/codemind-ai",
                                "rules": list(rules.values())}},
            "results": results,
        }],
    }
