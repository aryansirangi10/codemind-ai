"""Line/pattern-based analysis used for every language (and brace-aware structure checks for C-style languages)."""
import re
from typing import List, Optional, Pattern, Tuple

from app.analysis.base import FileMetrics, Finding, SourceFile
from app.analysis.fixes import line_starts, span_edit
from app.analysis.languages import C_STYLE, is_comment_line
from app.analysis.rules import make_finding

NOT_PY = ("javascript", "typescript", "java", "kotlin", "go", "php", "ruby", "csharp", "c", "cpp", "rust", "swift", "sql", "shell", "html", "text")
ANY = ("*",)

SQL_KW = r"(?:SELECT\s[^;]*?\sFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|WHERE\s+\w+\s*(?:=|LIKE|IN))"
DYNAMIC = r"(?:[\"'`]\s*\+\s*[\w$(]|[\w$)\]]\s*\+\s*[\"'`]|\$\{|Sprintf\(|String\.format\(|\"\s*\.\s*\$|\$_(?:GET|POST|REQUEST)|#\{)"

# (rule_id, languages, compiled regex, message, fix_code, severity override)
LineRule = Tuple[str, tuple, Pattern, str, Optional[str], Optional[str]]


def _r(pattern: str, flags=re.IGNORECASE) -> Pattern:
    return re.compile(pattern, flags)


KNOWN_TOKENS = [
    ("AWS access key", _r(r"\bAKIA[0-9A-Z]{16}\b", 0)),
    ("GitHub token", _r(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b", 0)),
    ("Stripe live secret key", _r(r"\bsk_live_[0-9a-zA-Z]{16,}\b", 0)),
    ("Slack token", _r(r"\bxox[baprs]-[0-9A-Za-z-]{10,}\b", 0)),
    ("Google API key", _r(r"\bAIza[0-9A-Za-z\-_]{35}\b", 0)),
    ("OpenAI API key", _r(r"\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b", 0)),
    ("private key", _r(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----", 0)),
]

GENERIC_SECRET = _r(
    r"\b([\w.-]*(?:password|passwd|secret|api[_-]?key|apikey|access[_-]?key|auth[_-]?token|token|private[_-]?key|client[_-]?secret)[\w-]*)[\"']?\s*(?::|=|:=|=>)\s*[\"'`]([^\"'`\s]{8,})[\"'`]"
)
PLACEHOLDER = _r(r"^(<.*>|\$\{.*\}|\{\{.*\}\}|x+|\*+|your[_-].*|change[_-]?me|placeholder|example.*|dummy|process\.env.*)$")

LINE_RULES: List[LineRule] = [
    # Dynamic code execution
    ("SEC001", ("javascript", "typescript"), _r(r"(?<![\w.])eval\s*\(|new\s+Function\s*\(|set(?:Timeout|Interval)\(\s*[\"'`]", 0),
     "Runtime strings are executed as JavaScript code.", "const value = JSON.parse(input); // parse data, don't execute it", None),
    ("SEC001", ("php", "ruby"), _r(r"(?<![\w.])(eval|instance_eval|class_eval)\s*\(", 0),
     "Runtime strings are executed as code.", None, None),
    # SQL injection
    ("SEC002", NOT_PY, _r(SQL_KW + r".*" + DYNAMIC + r"|" + DYNAMIC + r".*" + SQL_KW),
     "SQL is assembled from runtime values. Untrusted input can rewrite the query.",
     "db.query(\"SELECT * FROM users WHERE email = $1\", [email]);", None),
    # Command injection
    ("SEC003", ("javascript", "typescript"), _r(r"\b(exec|execSync|spawnSync?)\s*\(\s*(`[^`]*\$\{|[\"'][^\"']*[\"']\s*\+|\w+\s*\+)", 0),
     "A shell command is built from runtime values.", "execFile(\"git\", [\"log\", branch]); // arguments are not shell-parsed", None),
    ("SEC003", ("java", "kotlin"), _r(r"Runtime\.getRuntime\(\)\.exec\(.*\+", 0),
     "A command string is concatenated and executed.", "new ProcessBuilder(\"program\", arg).start();", None),
    ("SEC003", ("go",), _r(r"exec\.Command\(\s*\"(sh|bash)\"\s*,\s*\"-c\"", 0),
     "The command runs through a shell with -c.", "exec.Command(\"program\", arg)", None),
    ("SEC003", ("php",), _r(r"\b(shell_exec|system|passthru|exec|popen)\s*\(\s*[^)]*\$", 0),
     "A shell command includes a PHP variable.", "escapeshellarg($arg) // and avoid the shell entirely when possible", None),
    ("SEC003", ("ruby",), _r(r"(`[^`]*#\{|\bsystem\(\s*\"[^\"]*#\{|%x\()", 0),
     "A shell command interpolates runtime values.", "system(\"program\", arg) # argument form, no shell", None),
    # Deserialization
    ("SEC004", ("java", "kotlin"), _r(r"new\s+ObjectInputStream\s*\(|\.readObject\s*\(\s*\)", 0),
     "Java native deserialization of untrusted streams can execute gadget chains.", None, None),
    ("SEC004", ("php",), _r(r"\bunserialize\s*\(\s*\$_", 0), "unserialize() is called on request data.", "json_decode($input, true)", None),
    ("SEC004", ("ruby",), _r(r"\b(Marshal\.load|YAML\.load)\s*\(", 0), "Unsafe deserialization of untrusted data.", "YAML.safe_load(input)", None),
    ("SEC004", ("javascript", "typescript"), _r(r"(node-serialize|\bunserialize\s*\()", 0), "node-serialize can execute embedded functions.", "JSON.parse(input)", None),
    # Weak hashes
    ("SEC006", NOT_PY, _r(r"createHash\(\s*[\"'](md5|sha1)[\"']|MessageDigest\.getInstance\(\s*\"(MD5|SHA-?1)\"|\b(md5|sha1)\s*\(|crypto/(md5|sha1)\b|Digest::(MD5|SHA1)"),
     "MD5/SHA-1 are cryptographically broken.", "crypto.createHash(\"sha256\")", None),
    # TLS
    ("SEC007", ANY, _r(r"rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*[\"']?0|CURLOPT_SSL_VERIFYPEER\s*,\s*(false|0)|VERIFY_NONE|ServerCertificateValidationCallback\s*\+?=.*=>\s*true"),
     "TLS certificate verification is turned off.", None, None),
    # XSS
    ("SEC008", ("javascript", "typescript", "html"), _r(r"\.(innerHTML|outerHTML)\s*\+?=(?!=)(?!\s*[\"'`][^\"'`$]*[\"'`]\s*;?\s*$)|document\.write(ln)?\s*\(|insertAdjacentHTML\s*\(", 0),
     "Dynamic content is inserted into the page as HTML.", "element.textContent = value; // inserted as text, never parsed as HTML", None),
    ("SEC008", ("javascript", "typescript", "html"), _r(r"dangerouslySetInnerHTML|v-html\s*=", 0),
     "Raw HTML rendering bypasses the framework's escaping.", "<div>{value}</div> // let React escape it, or sanitize with DOMPurify first", "medium"),
    ("SEC008", ("php",), _r(r"\b(echo|print)\b[^;]*\$_(GET|POST|REQUEST|COOKIE)", 0),
     "Request data is echoed into the response without escaping.", "echo htmlspecialchars($_GET['q'], ENT_QUOTES, 'UTF-8');", None),
    # Debug
    ("SEC009", ("php",), _r(r"ini_set\(\s*[\"']display_errors[\"']\s*,\s*[\"']?(1|on|true)", 0), "Errors are displayed to users.", None, None),
    # Insecure randomness
    ("SEC010", ("javascript", "typescript"), _r(r"(token|secret|password|passwd|otp|nonce|salt|session|apikey|api_key)[^\n]*Math\.random\(\)|Math\.random\(\)[^\n]*(token|secret|password|otp|nonce|salt|session)"),
     "Math.random() is used to produce a security-sensitive value.", "const token = crypto.randomUUID();", None),
    ("SEC010", ("java", "kotlin"), _r(r"(token|secret|password|otp|nonce|salt|session)[^\n]*new\s+Random\s*\("),
     "java.util.Random is predictable.", "new SecureRandom()", None),
    # Cleartext / CORS (all languages)
    ("SEC012", ANY, _r(r"[\"'`]http://(?!localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|example\.|www\.w3\.org|schemas\.|json-schema\.org|xmlns)", 0),
     "A request target uses unencrypted http://.", None, None),
    ("SEC013", ANY, _r(r"Access-Control-Allow-Origin[\"']?\s*[,:]\s*[\"']\*|\borigin\s*:\s*[\"']\*[\"']|allow_origins\s*=\s*\[\s*[\"']\*[\"']|AllowAnyOrigin\(\)"),
     "Every origin is allowed by the CORS policy.", None, None),
    # Reliability / maintainability
    ("MNT008", ("javascript", "typescript"), _r(r"\bconsole\.(log|debug)\s*\(", 0), "console.log left in code.", None, None),
    ("MNT009", ("javascript", "typescript"), _r(r"^\s*var\s+\w", 0), "`var` declaration.", None, None),
]

STRING_RE = re.compile(r"\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`")
LOOSE_EQ = re.compile(r"[^=!<>]==[^=]|!=[^=]")
TODO_RE = re.compile(r"\b(TODO|FIXME|HACK|XXX)\b")
LOOP_RE = re.compile(r"\b(for|while)\s*\(|\bfor\s+\w+\s*(:=|,|\s+in\s)|\bfor\s*\{|\.(forEach|map|flatMap|reduce)\s*\(")
LOOP_IO_RE = re.compile(
    r"\b(await\s+)?(db|pool|client|conn|connection|knex|prisma|repo|repository|session|stmt|em|entityManager|model|Model)\.\w*(query|execute|find|get|exec|fetch|select|insert|update|save)\w*\s*\(|"
    r"\bfetch\s*\(|\baxios\.(get|post|put|delete|request)\s*\(|\.(executeQuery|executeUpdate|findOne|findById|findUnique|findFirst)\s*\(|\bhttp\.(Get|Post)\(",
)
DECISION_RE = re.compile(r"\b(if|for|while|case|catch|elif|elsif|foreach)\b|&&|\|\||\?\?|\s\?\s")
FUNC_PATTERNS = {
    "js": re.compile(
        r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*(?P<name>[\w$]*)\s*\((?P<params>[^)]*)\)"
        r"|^\s*(?:export\s+)?(?:const|let|var)\s+(?P<name2>[\w$]+)\s*=\s*(?:async\s+)?(?:function\s*)?\((?P<params2>[^)]*)\)\s*(?:=>)?"
        r"|^\s*(?:public\s+|private\s+|protected\s+|static\s+|async\s+|readonly\s+)*(?P<name3>(?!if\b|for\b|while\b|switch\b|catch\b|return\b|function\b)[\w$]+)\s*\((?P<params3>[^)]*)\)\s*(?::\s*[\w<>\[\]|, .]+)?\s*\{"),
    "java": re.compile(
        r"^\s*(?:(?:public|private|protected|internal|static|final|override|async|virtual|abstract|synchronized|open|suspend)\s+)+"
        r"(?:[\w<>\[\],.?]+\s+)?(?P<name>(?!if\b|for\b|while\b|switch\b|catch\b)\w+)\s*\((?P<params>[^)]*)\)"),
    "go": re.compile(r"^\s*func\s*(?:\([^)]*\)\s*)?(?P<name>\w+)\s*\((?P<params>[^)]*)\)"),
    "php": re.compile(r"^\s*(?:(?:public|private|protected|static)\s+)*function\s+(?P<name>\w+)\s*\((?P<params>[^)]*)\)"),
}
FUNC_FAMILY = {"javascript": "js", "typescript": "js", "java": "java", "kotlin": "java", "csharp": "java",
               "go": "go", "php": "php", "swift": "js", "rust": "go", "c": "java", "cpp": "java"}


def _js_parameterize(line: str) -> Optional[str]:
    """Rewrite `x.query("... '" + a + "'")` or `x.query(`... ${a}`)` into a placeholder query."""
    m = re.search(r"([\w$.]+)\(\s*(.+?)\s*\)\s*;?\s*$", line.strip())
    if not m:
        return None
    receiver, arg = m.group(1), m.group(2)
    params: List[str] = []
    if arg.startswith("`") and arg.endswith("`"):
        def repl(mm):
            params.append(mm.group(1).strip())
            return f"${len(params)}"
        sql = re.sub(r"[\"']?\$\{([^}]+)\}[\"']?", repl, arg[1:-1])
    else:
        tokens = re.findall(r"\"(?:\\.|[^\"\\])*\"|'(?:\\.|[^'\\])*'|[^+]+", arg)
        sql = ""
        for tok in (t.strip() for t in tokens):
            if not tok:
                continue
            if tok[0] in "\"'" and tok[-1] == tok[0]:
                text = tok[1:-1]
                if params and text[:1] in ("'", '"'):
                    text = text[1:]
                sql += text
            else:
                if sql[-1:] in ("'", '"'):
                    sql = sql[:-1]
                params.append(tok)
                sql += f"${len(params)}"
    if not params:
        return None
    return f'{receiver}("{sql}", [{", ".join(params)}]);'


SQL_RECEIVERS = {"query", "execute", "exec", "raw", "prepare", "run", "all", "get", "one", "many", "any", "none", "sql", "unsafe"}
JS_SECRET_DECL = re.compile(r"^(\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)(?:\s*:\s*string)?\s*=\s*)([\"'`])[^\"'`]*\3(\s*;?\s*)$")


def _balanced(code: str) -> bool:
    stripped = _strip_strings(code)
    return all(stripped.count(a) == stripped.count(b) for a, b in ("()", "[]", "{}"))


def _js_parameterize_line(raw: str) -> Optional[str]:
    """Whole-line version of _js_parameterize that keeps everything before the call (const x = await ...)."""
    m = re.search(r"([\w$.]+)\(\s*(.+?)\s*\)\s*(;?)\s*$", raw)
    if not m or m.group(1).split(".")[-1] not in SQL_RECEIVERS:
        return None
    call = _js_parameterize(raw[m.start():])
    if not call:
        return None
    new = raw[:m.start()] + call.rstrip(";") + (";" if m.group(3) else "")
    return new if _balanced(new) else None


def _line_patch(rule_id: str, raw: str, lang: str):
    """Return a single-line edit text for simple, safe JS/TS fixes; False means delete the line."""
    if lang not in ("javascript", "typescript"):
        return None
    code = _code_part(raw, lang)
    if rule_id == "SEC002":
        return _js_parameterize_line(raw)
    if rule_id == "REL009":
        if len(LOOSE_EQ.findall(code)) != len(LOOSE_EQ.findall(raw)):
            return None  # an == also appears inside a string; don't touch it
        new = re.sub(r"(?<![=!<>])==(?!=)", "===", raw)
        return re.sub(r"!=(?!=)", "!==", new)
    if rule_id == "MNT009":
        return re.sub(r"^(\s*)var(\s)", r"\1let\2", raw, count=1)
    if rule_id == "MNT008":
        return False if re.fullmatch(r"\s*console\.(log|debug)\(.*\)\s*;?\s*", raw) and _balanced(raw) else None
    if rule_id == "SEC008" and re.search(r"\.innerHTML\s*\+?=(?!=)", code):
        return re.sub(r"\.innerHTML(\s*\+?=)(?!=)", r".textContent\1", raw, count=1)
    if rule_id == "SEC005":
        m = JS_SECRET_DECL.match(raw)
        if m:
            return f"{m.group(1)}process.env.{m.group(2).upper()}{m.group(4)}"
    return None


def _only_statement_in_block(lines: List[str], idx: int) -> bool:
    prev = next((l for l in reversed(lines[:idx - 1]) if l.strip()), "")
    nxt = next((l for l in lines[idx:] if l.strip()), "")
    return prev.rstrip().endswith("{") and nxt.lstrip().startswith("}")


def _edit_for(idx: int, raw: str, new) -> Optional[list]:
    if new is None or new == raw:
        return None
    return [{"start": idx, "end": idx, "text": None if new is False else new}]


def _strip_strings(line: str) -> str:
    return STRING_RE.sub('""', line)


def _code_part(line: str, language: str) -> str:
    """Line with strings blanked and trailing // comments removed."""
    stripped = _strip_strings(line)
    if language in C_STYLE:
        stripped = stripped.split("//", 1)[0]
    return stripped


def _scan_lines(src: SourceFile, metrics: FileMetrics) -> List[Finding]:
    lang = src.language
    findings: List[Finding] = []
    for idx, raw in enumerate(src.lines, start=1):
        stripped = raw.strip()
        if not stripped:
            metrics.blank_lines += 1
            continue
        if is_comment_line(stripped, lang):
            metrics.comment_lines += 1
            if TODO_RE.search(stripped):
                findings.append(make_finding("MNT007", src, idx, message=f"Unresolved marker: {stripped[:120]}"))
            continue
        metrics.code_lines += 1
        if TODO_RE.search(raw) and ("//" in raw or "#" in raw):
            findings.append(make_finding("MNT007", src, idx, message=f"Unresolved marker: {stripped[:120]}"))

        for name, pattern in KNOWN_TOKENS:
            if pattern.search(raw):
                f = make_finding("SEC005", src, idx, severity="critical",
                                 message=f"A real-looking {name} is committed in source code. Treat it as leaked: revoke and rotate it.")
                f.snippet = pattern.sub(lambda m: m.group(0)[:6] + "…", f.snippet or "")
                findings.append(f)
                break
        else:
            if lang != "python":
                m = GENERIC_SECRET.search(raw)
                if m and not PLACEHOLDER.match(m.group(2)) and "env" not in raw.lower():
                    f = make_finding("SEC005", src, idx,
                                     message=f"'{m.group(1)}' holds a literal secret value.",
                                     patch=_edit_for(idx, raw, _line_patch("SEC005", raw, lang)),
                                     fix_code=f"const {m.group(1).split('.')[-1]} = process.env.{m.group(1).split('.')[-1].upper()};"
                                     if lang in ("javascript", "typescript") else None)
                    f.snippet = (f.snippet or "").replace(m.group(2), m.group(2)[:3] + "****")
                    findings.append(f)

        for rule_id, langs, pattern, message, fix, severity in LINE_RULES:
            if langs != ANY and lang not in langs:
                continue
            target = raw if rule_id in ("SEC002", "SEC012", "SEC013", "SEC006", "SEC010") else _code_part(raw, lang)
            if pattern.search(target):
                if rule_id == "SEC002" and lang in ("javascript", "typescript"):
                    fix = _js_parameterize(raw) or fix
                new = _line_patch(rule_id, raw, lang)
                if new is False and _only_statement_in_block(src.lines, idx):
                    new = None  # deleting it would leave an empty block
                findings.append(make_finding(rule_id, src, idx, message=message, fix_code=fix, severity=severity,
                                             patch=_edit_for(idx, raw, new)))

        if lang in ("javascript", "typescript"):
            code = _code_part(raw, lang)
            if LOOSE_EQ.search(code) and "== null" not in code and "!= null" not in code:
                fixed = re.sub(r"(?<![=!<>])==(?!=)", "===", raw.strip())
                fixed = re.sub(r"!=(?!=)", "!==", fixed)
                findings.append(make_finding("REL009", src, idx, fix_code=fixed,
                                             patch=_edit_for(idx, raw, _line_patch("REL009", raw, lang))))
    return findings


def _scan_structure(src: SourceFile, metrics: FileMetrics) -> List[Finding]:
    """Brace-aware checks for C-style languages: functions, nesting, loops, empty catches."""
    lang = src.language
    if lang not in C_STYLE:
        return []
    findings: List[Finding] = []
    family = FUNC_PATTERNS.get(FUNC_FAMILY.get(lang, "java"))
    depth = 0
    in_block_comment = False
    loop_depths: List[int] = []
    reported_loop_lines = set()
    func: Optional[dict] = None
    complexities: List[int] = []
    prev_comment = False

    for idx, raw in enumerate(src.lines, start=1):
        line = raw
        if in_block_comment:
            if "*/" in line:
                in_block_comment = False
                line = line.split("*/", 1)[1]
            else:
                prev_comment = True
                continue
        code = _code_part(line, lang)
        if "/*" in code:
            before, _, after = code.partition("/*")
            if "*/" not in after:
                in_block_comment = True
            code = before + (after.split("*/", 1)[1] if "*/" in after else "")
        stripped = code.strip()
        if not stripped:
            prev_comment = prev_comment or raw.strip().startswith(("//", "*", "/*"))
            continue

        # function start
        if func is None and family is not None:
            m = family.match(code)
            if m and ("{" in code or (idx < len(src.lines) and src.lines[idx].strip().startswith("{")) or "=>" in code):
                name = next((m.group(g) for g in ("name", "name2", "name3") if g in m.groupdict() and m.group(g)), "anonymous")
                params_src = next((m.group(g) for g in ("params", "params2", "params3") if g in m.groupdict() and m.group(g) is not None), "")
                params = [p for p in params_src.split(",") if p.strip()]
                func = {"name": name or "anonymous", "start": idx, "depth": depth, "cc": 1, "max_nest": 0,
                        "params": len(params), "documented": prev_comment, "opened": "{" in code}
                metrics.functions += 1

        if LOOP_RE.search(code):
            if len(loop_depths) >= 2 and idx not in reported_loop_lines:
                findings.append(make_finding("PRF003", src, idx, message="This loop is nested three levels deep (O(n³) growth)."))
            loop_depths.append(depth)
            reported_loop_lines.add(idx)
        elif loop_depths and LOOP_IO_RE.search(code):
            key = ("io", loop_depths[0])
            if key not in reported_loop_lines:
                reported_loop_lines.add(key)
                findings.append(make_finding("PRF001", src, idx,
                                             message="A query or network request runs on every loop iteration (N+1 pattern)."))

        if func is not None:
            func["cc"] += len(DECISION_RE.findall(code))
            func["max_nest"] = max(func["max_nest"], depth - func["depth"])

        for ch in code:
            if ch == "{":
                depth += 1
                if func is not None:
                    func["opened"] = True
            elif ch == "}":
                depth = max(0, depth - 1)
                while loop_depths and depth <= loop_depths[-1]:
                    loop_depths.pop()
                if func is not None and func["opened"] and depth <= func["depth"]:
                    findings.extend(_finish_function(src, func, idx, metrics, complexities))
                    func = None
        metrics.max_nesting = max(metrics.max_nesting, depth)
        prev_comment = False

    # Empty catch blocks / Go ignored errors (multi-line aware)
    text = src.content
    starts = line_starts(text)
    for m in re.finditer(r"catch\s*(\([^)]*\))?\s*\{\s*(//[^\n]*\s*)*\}", text):
        line = text.count("\n", 0, m.start()) + 1
        patch = None
        if lang in ("javascript", "typescript"):
            var = (m.group(1) or "").strip("() ") or "err"
            if re.fullmatch(r"[A-Za-z_$][\w$]*", var):
                patch = [span_edit(text, starts, m.start(), m.end(), f"catch ({var}) {{ console.error({var}); }}")]
        findings.append(make_finding("REL010", src, line, end_line=text.count("\n", 0, m.end()) + 1,
                                     fix_code="catch (err) {\n  logger.error(\"operation failed\", err);\n  throw err;\n}", patch=patch))
    if lang == "go":
        for m in re.finditer(r"if\s+err\s*!=\s*nil\s*\{\s*\}", text):
            line = text.count("\n", 0, m.start()) + 1
            findings.append(make_finding("REL003", src, line, message="The error is checked but the branch is empty.",
                                         fix_code="if err != nil {\n\treturn fmt.Errorf(\"doing X: %w\", err)\n}"))

    if complexities:
        metrics.avg_complexity = round(sum(complexities) / len(complexities), 1)
        metrics.max_complexity = max(complexities)
    return findings


def _finish_function(src, func, end_idx, metrics, complexities) -> List[Finding]:
    out = []
    cc, start, name = func["cc"], func["start"], func["name"]
    complexities.append(cc)
    length = end_idx - start + 1
    if func["documented"]:
        metrics.documented_defs += 1
    metrics.public_defs += 1
    if cc > 10:
        out.append(make_finding("MNT001", src, start, end_line=start, severity="high" if cc > 20 else "medium",
                                message=f"{name}() has an estimated cyclomatic complexity of {cc} (recommended: 10 or less)."))
    if length > 60:
        out.append(make_finding("MNT002", src, start, end_line=start, severity="medium" if length > 120 else "low",
                                message=f"{name}() is {length} lines long (recommended: under 60)."))
    if func["params"] > 6:
        out.append(make_finding("MNT003", src, start, end_line=start,
                                message=f"{name}() takes {func['params']} parameters (recommended: 6 or fewer)."))
    if func["max_nest"] > 5:  # function body itself is one level
        out.append(make_finding("MNT004", src, start, end_line=start,
                                message=f"{name}() nests blocks {func['max_nest'] - 1} levels deep (recommended: 4 or fewer)."))
    return out


def analyze_patterns(src: SourceFile, metrics: FileMetrics) -> List[Finding]:
    return _scan_lines(src, metrics) + _scan_structure(src, metrics)
