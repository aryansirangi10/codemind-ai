"""The rule catalog. Every finding the engine emits maps to exactly one rule here."""
from typing import Dict, List

from app.analysis.base import Rule

PY = ("python",)
JS = ("javascript", "typescript")
ALL = ("*",)

_RULES: List[Rule] = [
    # ------------------------------------------------------------------ security
    Rule("SEC001", "Dynamic code execution", "security", "critical", ("python", "javascript", "typescript", "php", "ruby"),
         "eval()/exec()/new Function() runs arbitrary strings as code. If any part of the string is influenced by input, an attacker can execute code on your server.",
         "Remove dynamic evaluation. Parse data with a safe parser (json.loads, ast.literal_eval, JSON.parse) or dispatch through an explicit lookup table.",
         "CWE-95", "A03:2021 Injection"),
    Rule("SEC002", "SQL injection", "security", "critical", ALL,
         "A SQL statement is built by concatenating or formatting runtime values into the query string. Input can change the meaning of the query.",
         "Use parameterized queries / prepared statements and pass values as bound parameters, never by string building.",
         "CWE-89", "A03:2021 Injection"),
    Rule("SEC003", "OS command injection", "security", "high", ALL,
         "A shell command is executed with shell interpretation or a dynamically built string, allowing input to inject extra commands.",
         "Pass the command as an argument list without a shell (subprocess.run([...]), execFile) and validate every argument against an allow-list.",
         "CWE-78", "A03:2021 Injection"),
    Rule("SEC004", "Unsafe deserialization", "security", "high", ALL,
         "Deserializing untrusted bytes with pickle/marshal/yaml.load or similar can instantiate arbitrary objects and execute code.",
         "Use a data-only format (JSON) or a safe loader such as yaml.safe_load. Never unpickle data that crosses a trust boundary.",
         "CWE-502", "A08:2021 Software and Data Integrity Failures"),
    Rule("SEC005", "Hardcoded secret", "security", "high", ALL,
         "A credential, API key or token is written directly in source code. Anyone with read access to the repository (or its history) can use it.",
         "Load secrets from environment variables or a secrets manager, rotate the exposed value, and purge it from git history.",
         "CWE-798", "A07:2021 Identification and Authentication Failures"),
    Rule("SEC006", "Weak cryptographic hash", "security", "medium", ALL,
         "MD5 and SHA-1 are broken for collision resistance and unsuitable for passwords or integrity checks.",
         "Use SHA-256+ for integrity, and bcrypt/argon2/scrypt for passwords.",
         "CWE-328", "A02:2021 Cryptographic Failures"),
    Rule("SEC007", "TLS certificate verification disabled", "security", "high", ALL,
         "Disabling certificate verification lets any network attacker impersonate the remote server (man-in-the-middle).",
         "Keep verification on. If you use a private CA, point the client at its bundle instead of disabling checks.",
         "CWE-295", "A02:2021 Cryptographic Failures"),
    Rule("SEC008", "Cross-site scripting sink", "security", "high", ("javascript", "typescript", "php", "html"),
         "Untrusted data is written into the DOM/HTML as markup (innerHTML, document.write, echo of request data).",
         "Write text with textContent / framework auto-escaping, or sanitize with a vetted library such as DOMPurify.",
         "CWE-79", "A03:2021 Injection"),
    Rule("SEC009", "Debug mode enabled", "security", "medium", ALL,
         "Running with debug enabled can expose stack traces, source and interactive consoles to users.",
         "Drive debug flags from configuration and keep them off in production.",
         "CWE-489", "A05:2021 Security Misconfiguration"),
    Rule("SEC010", "Insecure randomness for secrets", "security", "medium", ALL,
         "Math.random()/random.* are predictable and must not generate tokens, passwords or IDs used for security.",
         "Use a CSPRNG: secrets.token_urlsafe() in Python, crypto.randomUUID()/crypto.getRandomValues() in JS.",
         "CWE-338", "A02:2021 Cryptographic Failures"),
    Rule("SEC011", "Insecure temporary file", "security", "medium", PY,
         "tempfile.mktemp() returns a name without creating the file, opening a race where an attacker creates it first.",
         "Use tempfile.NamedTemporaryFile() or tempfile.mkstemp().",
         "CWE-377", "A01:2021 Broken Access Control"),
    Rule("SEC012", "Cleartext HTTP endpoint", "security", "low", ALL,
         "Traffic to a non-local http:// URL travels unencrypted and can be read or modified in transit.",
         "Use https:// for every non-local endpoint.",
         "CWE-319", "A02:2021 Cryptographic Failures"),
    Rule("SEC013", "Permissive CORS policy", "security", "low", ALL,
         "Allowing every origin (*) lets any website read responses from this API in a user's browser.",
         "Allow-list the exact origins that need access.",
         "CWE-942", "A05:2021 Security Misconfiguration"),
    Rule("SEC014", "Assert used for security check", "security", "medium", PY,
         "assert statements are stripped when Python runs with -O, so the check silently disappears in optimized builds.",
         "Raise an explicit exception (e.g. PermissionError) instead of asserting.",
         "CWE-617", "A04:2021 Insecure Design"),

    # --------------------------------------------------------------- reliability
    Rule("REL001", "Syntax error", "reliability", "critical", ALL,
         "The file does not parse, so it cannot run at all.",
         "Fix the syntax error reported at the given line.",
         None, None),
    Rule("REL002", "Bare except clause", "reliability", "medium", PY,
         "`except:` also catches SystemExit and KeyboardInterrupt and hides the real failure.",
         "Catch the specific exceptions you expect, e.g. `except (ValueError, KeyError) as exc:`.",
         "CWE-396", None),
    Rule("REL003", "Exception silently swallowed", "reliability", "high", ALL,
         "An error handler does nothing, so failures vanish without a trace and the program continues in a bad state.",
         "Log the exception with context and either re-raise, return an explicit error, or handle it meaningfully.",
         "CWE-390", "A09:2021 Security Logging and Monitoring Failures"),
    Rule("REL004", "Mutable default argument", "reliability", "medium", PY,
         "Default values are evaluated once, so a list/dict/set default is shared and mutated across every call.",
         "Default to None and create the object inside the function.",
         None, None),
    Rule("REL005", "Comparison to None with ==", "reliability", "low", PY,
         "`== None` can be overridden by __eq__ and gives surprising results; identity is what you mean.",
         "Use `is None` / `is not None`.",
         None, None),
    Rule("REL006", "Identity comparison with a literal", "reliability", "medium", PY,
         "`is` compares object identity; whether two equal literals are the same object is an implementation detail.",
         "Use == for value comparison.",
         None, None),
    Rule("REL007", "HTTP request without timeout", "reliability", "medium", PY,
         "requests calls without a timeout can hang forever if the remote server stalls, exhausting workers.",
         "Always pass timeout=(connect, read), e.g. timeout=10.",
         "CWE-400", None),
    Rule("REL008", "File opened without a context manager", "reliability", "low", PY,
         "open() outside a `with` block leaks the file handle if an exception occurs before close().",
         "Use `with open(path) as fh:` so the file is always closed.",
         "CWE-772", None),
    Rule("REL009", "Loose equality", "reliability", "low", JS,
         "== performs type coercion ('0' == 0 is true), a common source of subtle bugs.",
         "Use === and !== for comparisons.",
         None, None),
    Rule("REL010", "Empty catch block", "reliability", "high", ("javascript", "typescript", "java", "csharp", "kotlin", "php"),
         "The catch block is empty, so errors are swallowed silently.",
         "Log the error and rethrow or handle it explicitly.",
         "CWE-390", None),

    # --------------------------------------------------------------- performance
    Rule("PRF001", "Query or network call inside a loop", "performance", "medium", ALL,
         "A database query or HTTP call runs once per loop iteration (the N+1 pattern), multiplying latency with data size.",
         "Batch the work: fetch everything with one query (IN / JOIN) or one bulk request before the loop.",
         None, None),
    Rule("PRF002", "Indexing with range(len(...))", "performance", "low", PY,
         "Iterating indices and indexing back into the sequence is slower and noisier than iterating directly.",
         "Use `for item in seq:` or `for i, item in enumerate(seq):`.",
         None, None),
    Rule("PRF003", "Nested loops", "performance", "medium", ALL,
         "Loops nested three or more deep scale as O(n³) or worse.",
         "Pre-index data in a dict/set for O(1) lookups or restructure into a single pass.",
         None, None),
    Rule("PRF004", "String concatenation in a loop", "performance", "low", ("python", "java"),
         "Building a string with += in a loop copies the whole string every iteration (quadratic time).",
         "Collect parts in a list and ''.join() them (Python) or use StringBuilder (Java).",
         None, None),

    # ---------------------------------------------------------- maintainability
    Rule("MNT001", "High cyclomatic complexity", "maintainability", "medium", ALL,
         "The function has many independent paths, making it hard to test and reason about.",
         "Extract branches into well-named helpers, use early returns, and replace conditionals with lookup tables where possible.",
         None, None),
    Rule("MNT002", "Function too long", "maintainability", "low", ALL,
         "Long functions usually do several jobs at once and are hard to review.",
         "Split it into smaller functions that each do one thing.",
         None, None),
    Rule("MNT003", "Too many parameters", "maintainability", "low", ALL,
         "Functions with many parameters are hard to call correctly.",
         "Group related parameters into a dataclass / options object.",
         None, None),
    Rule("MNT004", "Deep nesting", "maintainability", "medium", ALL,
         "Code nested more than four levels deep is hard to follow.",
         "Invert conditions and return early (guard clauses) or extract the inner block.",
         None, None),
    Rule("MNT005", "Wildcard import", "maintainability", "low", PY,
         "`from x import *` hides where names come from and can silently shadow other names.",
         "Import the specific names you use.",
         None, None),
    Rule("MNT006", "Global statement", "maintainability", "low", PY,
         "Mutating globals creates hidden coupling between functions.",
         "Pass state explicitly or encapsulate it in a class.",
         None, None),
    Rule("MNT007", "Unresolved TODO/FIXME", "maintainability", "info", ALL,
         "A TODO/FIXME marks known incomplete work.",
         "Resolve it or track it in your issue tracker with an owner.",
         None, None),
    Rule("MNT008", "Leftover debug output", "maintainability", "info", ("javascript", "typescript"),
         "console.log calls left in production code add noise and can leak data to the browser console.",
         "Remove it or use a logger with configurable levels.",
         None, None),
    Rule("MNT009", "Use of var", "maintainability", "low", JS,
         "`var` is function-scoped and hoisted, which causes surprising bugs inside blocks and loops.",
         "Use `const` by default, `let` when the binding must change.",
         None, None),

    # ------------------------------------------------------------ documentation
    Rule("DOC001", "Missing docstring", "documentation", "info", PY,
         "Public functions and classes without docstrings are harder for others to use correctly.",
         "Add a one-line summary docstring describing what it does, its arguments and return value.",
         None, None),
]

RULES: Dict[str, Rule] = {rule.id: rule for rule in _RULES}

# Rules that can emit a machine-applicable patch (in at least one language / common form).
AUTOFIX_RULES = {"SEC001", "SEC002", "SEC003", "SEC004", "SEC005", "SEC006", "SEC007", "SEC008", "SEC009", "SEC010",
                 "SEC014", "REL002", "REL003", "REL004", "REL005", "REL006", "REL007", "REL009", "REL010",
                 "MNT008", "MNT009"}


def get_rule(rule_id: str) -> Rule:
    return RULES[rule_id]


def catalog() -> List[Dict]:
    return [{**rule.to_dict(), "autofix": rule.id in AUTOFIX_RULES} for rule in _RULES]


def make_finding(rule_id: str, source, line: int, message: str = None, end_line: int = None,
                 suggestion: str = None, fix_code: str = None, confidence: str = "high",
                 severity: str = None, patch=None):
    """Build a Finding for `rule_id` anchored at `line` of `source` (a SourceFile)."""
    from app.analysis.base import Finding

    rule = RULES[rule_id]
    line = max(1, int(line or 1))
    return Finding(
        rule_id=rule.id,
        title=rule.title,
        message=message or rule.description,
        category=rule.category,
        severity=severity or rule.severity,
        file_path=source.path,
        line=line,
        end_line=end_line,
        snippet=source.snippet(line, end_line) or None,
        suggestion=suggestion or rule.remediation,
        fix_code=fix_code,
        cwe=rule.cwe,
        owasp=rule.owasp,
        confidence=confidence,
        patch=patch,
    )
