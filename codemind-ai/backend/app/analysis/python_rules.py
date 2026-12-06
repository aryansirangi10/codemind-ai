"""AST-based analysis for Python source files."""
import ast
import re
import sys
from typing import Dict, List, Optional, Set, Tuple

from app.analysis.base import FileMetrics, Finding, SourceFile
from app.analysis.fixes import line_starts, span_edit
from app.analysis.rules import make_finding

SQL_RE = re.compile(
    r"\b(SELECT\s.+?\sFROM|SELECT\s+\*|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|DROP\s+TABLE|WHERE\s+\w+\s*(=|LIKE|IN))",
    re.IGNORECASE | re.DOTALL,
)
SECRET_NAME_RE = re.compile(
    r"(pass(word|wd)?|secret|api[_-]?key|apikey|token|private[_-]?key|access[_-]?key|auth[_-]?key|credential|client[_-]?secret)",
    re.IGNORECASE,
)
NON_SECRET_SUFFIX_RE = re.compile(
    r"(_url|_uri|_name|_field|_header|_env|_var|_path|_file|_len|_length|_type|_prefix|_pattern|_regex|_label|_id|_key_name|_policy|_expire\w*|_minutes|_seconds)$",
    re.IGNORECASE,
)
PLACEHOLDER_RE = re.compile(r"^(<.*>|\$\{.*\}|\{\{.*\}\}|x+|\*+|\.+|your[_-].*|change[_-]?me|todo|none|null|example.*|placeholder|dummy|test)$", re.IGNORECASE)
RANDOM_TARGET_RE = re.compile(r"(token|secret|password|passwd|otp|nonce|salt|session|api[_-]?key|reset[_-]?code)", re.IGNORECASE)
AUTH_HINT_RE = re.compile(r"(admin|auth|permission|is_staff|is_superuser|role|logged_in|authorized|owner)", re.IGNORECASE)

# match/case (3.10), except* (3.11), PEP 695 generics and type aliases (3.12)
NEWER_SYNTAX_RE = re.compile(
    r"^\s*match\s+[^=\n]+:\s*$|^\s*except\s*\*|^\s*(def|class)\s+\w+\[[^\]]+\]\s*[(:]|^\s*type\s+\w+(\[[^\]]*\])?\s*=",
    re.MULTILINE)
DB_CALLS = {"execute", "executemany", "executescript", "exec_driver_sql", "raw", "read_sql", "read_sql_query", "mogrify"}
LOOP_IO_ATTRS = DB_CALLS | {"query", "fetch", "fetchone", "fetchall", "get_object", "filter_by", "scalar", "scalars"}
HTTP_METHODS = {"get", "post", "put", "patch", "delete", "head", "options", "request"}
CONTROL_NODES = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.With, ast.AsyncWith, ast.Try)
LOOP_NODES = (ast.For, ast.AsyncFor, ast.While)
FUNC_NODES = (ast.FunctionDef, ast.AsyncFunctionDef)


def _dotted(node: ast.AST) -> str:
    """Return 'a.b.c' for Name/Attribute chains, '' otherwise."""
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if isinstance(node, ast.Name):
        parts.append(node.id)
        return ".".join(reversed(parts))
    return ""


def _str_const(node: ast.AST) -> Optional[str]:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _flatten_concat(node: ast.AST) -> List[ast.AST]:
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return _flatten_concat(node.left) + _flatten_concat(node.right)
    return [node]


def _static_text(node: ast.AST) -> str:
    """Literal text contained in a string-building expression."""
    if isinstance(node, ast.JoinedStr):
        return "".join(v.value for v in node.values if isinstance(v, ast.Constant) and isinstance(v.value, str))
    if isinstance(node, ast.BinOp):
        return "".join(_static_text(p) for p in (_flatten_concat(node) if isinstance(node.op, ast.Add) else [node.left]))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        return _str_const(node.func.value) or ""
    return _str_const(node) or ""


def _is_dynamic_string(node: ast.AST) -> bool:
    if isinstance(node, ast.JoinedStr):
        return any(isinstance(v, ast.FormattedValue) for v in node.values)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        parts = _flatten_concat(node)
        return any(_str_const(p) is not None for p in parts) and any(_str_const(p) is None for p in parts)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
        return _str_const(node.left) is not None
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        return _str_const(node.func.value) is not None
    return False


def _is_dynamic_sql(node: ast.AST) -> bool:
    return _is_dynamic_string(node) and bool(SQL_RE.search(_static_text(node)))


def _parameterize(node: ast.AST, placeholder: str) -> Optional[Tuple[str, List[str]]]:
    """Turn "... '" + x + "'" or f"...'{x}'" into ("... ?", ["x"]). Returns None if unsupported."""
    if isinstance(node, ast.JoinedStr):
        parts = [v.value if isinstance(v, ast.Constant) else v.value for v in node.values]
    elif isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        parts = [p.value if isinstance(p, ast.Constant) and isinstance(p.value, str) else p for p in _flatten_concat(node)]
    else:
        return None
    sql, params = "", []
    for part in parts:
        if isinstance(part, str):
            text = part
            if params and text[:1] in ("'", '"'):
                text = text[1:]  # closing quote around the previous value
            sql += text
        else:
            if sql[-1:] in ("'", '"'):
                sql = sql[:-1]  # opening quote around this value
            sql += placeholder
            params.append(ast.unparse(part) if hasattr(ast, "unparse") else "value")
    return (sql, params) if params else None


def _sql_literal(sql: str) -> str:
    """Render SQL as a Python string literal, preferring double quotes like most codebases."""
    if '"' not in sql and "\\" not in sql and "\n" not in sql:
        return f'"{sql}"'
    return repr(sql)


def _mask(value: str) -> str:
    return value[:3] + "*" * max(4, min(12, len(value) - 3))


class _PythonVisitor(ast.NodeVisitor):
    def __init__(self, source: SourceFile, tree: ast.Module):
        self.src = source
        self.tree = tree
        self.findings: List[Finding] = []
        self.loop_stack: List[ast.AST] = []
        self.func_stack: List[ast.AST] = []
        self.sql_vars: Dict[str, ast.AST] = {}
        self.with_calls: Set[int] = set()
        self.reported_loops: Set[int] = set()
        self.empty_str_vars: Set[str] = set()
        imports = {n.names[0].name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import)}
        imports |= {(n.module or "").split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom)}
        self.imports = imports
        self.placeholder = "?" if "sqlite3" in imports else "%s"
        self.content = source.content
        self.starts = line_starts(source.content)

    # ------------------------------------------------------------ patch helpers
    def off(self, lineno: int, col: int) -> int:
        """AST columns are UTF-8 byte offsets; convert to a character offset into the file."""
        line = self.src.lines[lineno - 1] if 0 < lineno <= len(self.src.lines) else ""
        return self.starts[lineno - 1] + len(line.encode("utf-8")[:col].decode("utf-8", errors="ignore"))

    def span(self, node: ast.AST) -> Tuple[int, int]:
        return self.off(node.lineno, node.col_offset), self.off(node.end_lineno, node.end_col_offset)

    def seg(self, node: ast.AST) -> str:
        a, b = self.span(node)
        return self.content[a:b]

    def replace(self, node: ast.AST, text: str, reindent: bool = False) -> dict:
        a, b = self.span(node)
        return span_edit(self.content, self.starts, a, b, text, reindent)

    def rewrite(self, node: ast.AST, parts) -> str:
        """Source of `node` with inner nodes swapped out: parts = [(inner_node, new_text), ...]."""
        a, b = self.span(node)
        text = self.content[a:b]
        for inner, new in sorted(parts, key=lambda p: self.span(p[0])[0], reverse=True):
            x, y = self.span(inner)
            text = text[:x - a] + new + text[y - a:]
        return text

    def ensure_import(self, module: str):
        body = self.tree.body
        if any(isinstance(n, ast.Import) and any(a.name == module and a.asname is None for a in n.names) for n in body):
            return None
        line = 1
        if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
            line = body[0].end_lineno + 1
        futures = [n for n in body if isinstance(n, ast.ImportFrom) and n.module == "__future__"]
        first_import = next((n for n in body if isinstance(n, (ast.Import, ast.ImportFrom)) and n not in futures), None)
        if futures:
            line = futures[-1].end_lineno + 1
        elif first_import is not None:
            line = first_import.lineno
        if line == 1 and self.src.lines and self.src.lines[0].startswith("#!"):
            line = 2
        return {"start": line, "end": line - 1, "text": f"import {module}"}

    @staticmethod
    def patch(*edits):
        edits = [e for e in edits if e]
        return edits or None

    # ---------------------------------------------------------------- helpers
    def add(self, rule_id: str, node: ast.AST, **kwargs) -> Finding:
        finding = make_finding(rule_id, self.src, getattr(node, "lineno", 1),
                               end_line=kwargs.pop("end_line", getattr(node, "end_lineno", None)), **kwargs)
        self.findings.append(finding)
        return finding

    # ----------------------------------------------------------------- scopes
    def visit_FunctionDef(self, node):
        self.func_stack.append(node)
        saved_loops, self.loop_stack = self.loop_stack, []
        saved_empty, self.empty_str_vars = self.empty_str_vars, set()
        self._check_mutable_defaults(node)
        self.generic_visit(node)
        self.loop_stack, self.empty_str_vars = saved_loops, saved_empty
        self.func_stack.pop()

    visit_AsyncFunctionDef = visit_FunctionDef

    def _visit_loop(self, node):
        self.loop_stack.append(node)
        if len(self.loop_stack) == 3:
            self.add("PRF003", node, end_line=node.lineno,
                     message="This loop is nested three levels deep, so its body runs O(n³) times as input grows.")
        if isinstance(node, (ast.For, ast.AsyncFor)):
            it = node.iter
            if (isinstance(it, ast.Call) and _dotted(it.func) == "range" and len(it.args) == 1
                    and isinstance(it.args[0], ast.Call) and _dotted(it.args[0].func) == "len"):
                seq = ast.unparse(it.args[0].args[0]) if it.args[0].args else "seq"
                target = ast.unparse(node.target)
                self.add("PRF002", node, end_line=node.lineno,
                         fix_code=f"for {target}, item in enumerate({seq}):\n    ...")
        self.generic_visit(node)
        self.loop_stack.pop()

    visit_For = visit_AsyncFor = visit_While = _visit_loop

    def visit_With(self, node):
        for item in node.items:
            if isinstance(item.context_expr, ast.Call):
                self.with_calls.add(id(item.context_expr))
        self.generic_visit(node)

    visit_AsyncWith = visit_With

    # ------------------------------------------------------------ assignments
    def visit_Assign(self, node):
        for target in node.targets:
            self._check_assignment(target, node.value, node)
        self.generic_visit(node)

    def visit_AnnAssign(self, node):
        if node.value is not None:
            self._check_assignment(node.target, node.value, node)
        self.generic_visit(node)

    def visit_AugAssign(self, node):
        if (self.loop_stack and isinstance(node.op, ast.Add) and isinstance(node.target, ast.Name)
                and (node.target.id in self.empty_str_vars or isinstance(node.value, ast.JoinedStr)
                     or _str_const(node.value) is not None)):
            self.add("PRF004", node, message=f"'{node.target.id}' is grown with += inside a loop, copying the whole string on every iteration.",
                     fix_code=f"parts = []\nfor ...:\n    parts.append(...)\n{node.target.id} = \"\".join(parts)")
        self.generic_visit(node)

    def _check_assignment(self, target: ast.AST, value: ast.AST, node: ast.AST):
        name = target.id if isinstance(target, ast.Name) else (target.attr if isinstance(target, ast.Attribute) else None)
        if not name:
            return
        if _str_const(value) == "":
            self.empty_str_vars.add(name)
        if _is_dynamic_sql(value):
            self.sql_vars[name] = value
        self._check_secret(name, value, node)
        if RANDOM_TARGET_RE.search(name):
            for sub in ast.walk(value):
                if isinstance(sub, ast.Call) and _dotted(sub.func).startswith("random."):
                    direct = isinstance(value, ast.Call) and _dotted(value.func).startswith("random.")
                    self.add("SEC010", node, message=f"'{name}' is generated with the predictable `random` module.",
                             fix_code=f"import secrets\n{name} = secrets.token_urlsafe(32)",
                             patch=self.patch(self.replace(value, "secrets.token_urlsafe(32)"), self.ensure_import("secrets")) if direct else None)
                    break
        if name == "DEBUG" and isinstance(value, ast.Constant) and value.value is True and not self.func_stack:
            self.add("SEC009", node, confidence="medium",
                     fix_code='DEBUG = os.getenv("DEBUG", "false").lower() == "true"',
                     patch=self.patch(self.replace(value, 'os.getenv("DEBUG", "false").lower() == "true"'), self.ensure_import("os")))
        if isinstance(value, ast.Call) and _dotted(value.func) == "open" and id(value) not in self.with_calls:
            self.add("REL008", node, fix_code=f"with {ast.unparse(value)} as {name}:\n    ...")

    def _check_secret(self, name: str, value: ast.AST, node: ast.AST):
        literal = _str_const(value)
        if literal is None or len(literal) < 8 or " " in literal.strip():
            return
        if not SECRET_NAME_RE.search(name) or NON_SECRET_SUFFIX_RE.search(name):
            return
        if PLACEHOLDER_RE.match(literal) or literal.lower() == name.lower() or literal.isupper() and "_" in literal:
            return
        env = name.upper()
        finding = self.add("SEC005", node,
                           message=f"'{name}' is assigned a literal secret ({_mask(literal)}). It is exposed to anyone who can read this code.",
                           fix_code=f'import os\n\n{name} = os.environ["{env}"]',
                           patch=self.patch(self.replace(value, f'os.environ["{env}"]'), self.ensure_import("os")))
        if finding.snippet:
            finding.snippet = finding.snippet.replace(literal, _mask(literal))

    # ------------------------------------------------------------------ calls
    def visit_Call(self, node):
        name = _dotted(node.func)
        attr = node.func.attr if isinstance(node.func, ast.Attribute) else name
        kwargs = {kw.arg: kw.value for kw in node.keywords if kw.arg}

        if name in ("eval", "exec"):
            arg = node.args[0] if node.args else None
            fix = None
            if name == "eval" and arg is not None:
                fix = f"import ast\n\nvalue = ast.literal_eval({ast.unparse(arg)})  # only evaluates literals"
            safe = name == "eval" and len(node.args) == 1 and not node.keywords and isinstance(node.func, ast.Name)
            self.add("SEC001", node, message=f"{name}() executes a runtime string as Python code.", fix_code=fix,
                     patch=self.patch(self.replace(node.func, "ast.literal_eval"), self.ensure_import("ast")) if safe else None)

        if attr in DB_CALLS and node.args:
            self._check_sql_call(node)
        if name in ("text", "sqlalchemy.text", "sa.text") and node.args and _is_dynamic_sql(node.args[0]):
            self.add("SEC002", node, message="A dynamic string is wrapped in text() and executed as raw SQL.")

        if name.startswith("subprocess.") or name in ("run", "Popen", "call", "check_output", "check_call"):
            shell = kwargs.get("shell")
            if isinstance(shell, ast.Constant) and shell.value is True:
                cmd = ast.unparse(node.args[0]) if node.args else "cmd"
                patch = None
                if node.args:
                    arg0 = node.args[0]
                    parts = [(shell, "False")]
                    if not isinstance(arg0, (ast.List, ast.Tuple)):
                        parts.append((arg0, f"shlex.split({self.seg(arg0)})"))
                    patch = self.patch(self.replace(node, self.rewrite(node, parts)),
                                       None if isinstance(arg0, (ast.List, ast.Tuple)) else self.ensure_import("shlex"))
                self.add("SEC003", node, message="The command runs through the system shell (shell=True).",
                         fix_code=f"import shlex, subprocess\n\nsubprocess.run(shlex.split({cmd}), check=True)  # no shell",
                         patch=patch)
        if name in ("os.system", "os.popen") and node.args and not _str_const(node.args[0]):
            self.add("SEC003", node, message=f"{name}() runs a dynamically built command through the shell.",
                     fix_code="import subprocess\n\nsubprocess.run([\"program\", arg1, arg2], check=True)")

        if name in ("pickle.load", "pickle.loads", "cPickle.loads", "marshal.load", "marshal.loads", "dill.loads", "yaml.unsafe_load"):
            self.add("SEC004", node, message=f"{name}() can execute arbitrary code when given crafted input.")
        if name == "yaml.load":
            loader = kwargs.get("Loader")
            if loader is None or "Safe" not in _dotted(loader):
                patch = self.patch(self.replace(node.func, "yaml.safe_load")) if loader is None else self.patch(self.replace(loader, "yaml.SafeLoader"))
                self.add("SEC004", node, message="yaml.load() without SafeLoader can construct arbitrary Python objects.",
                         fix_code=f"yaml.safe_load({ast.unparse(node.args[0]) if node.args else 'stream'})", patch=patch)

        if name in ("hashlib.md5", "hashlib.sha1", "md5", "sha1") or (
                name == "hashlib.new" and node.args and (_str_const(node.args[0]) or "").lower() in ("md5", "sha1")):
            used_for_security = kwargs.get("usedforsecurity")
            if not (isinstance(used_for_security, ast.Constant) and used_for_security.value is False):
                patch = self.patch(self.replace(node.func, "hashlib.sha256")) if name in ("hashlib.md5", "hashlib.sha1") else None
                self.add("SEC006", node, fix_code="hashlib.sha256(data).hexdigest()", patch=patch)

        verify = kwargs.get("verify")
        if isinstance(verify, ast.Constant) and verify.value is False:
            self.add("SEC007", node, message="verify=False disables TLS certificate validation for this request.",
                     patch=self.patch(self.replace(verify, "True")))
        if name in ("ssl._create_unverified_context",):
            self.add("SEC007", node)

        if name == "tempfile.mktemp":
            self.add("SEC011", node, fix_code="with tempfile.NamedTemporaryFile(delete=False) as tmp:\n    path = tmp.name")

        if attr == "run" and "debug" in kwargs and isinstance(kwargs["debug"], ast.Constant) and kwargs["debug"].value is True:
            self.add("SEC009", node, message="The web server is started with debug=True.",
                     fix_code='app.run(debug=os.getenv("FLASK_DEBUG") == "1")',
                     patch=self.patch(self.replace(kwargs["debug"], 'os.getenv("FLASK_DEBUG") == "1"'), self.ensure_import("os")))

        for kw in node.keywords:
            if kw.arg and SECRET_NAME_RE.search(kw.arg) and not NON_SECRET_SUFFIX_RE.search(kw.arg):
                self._check_secret(kw.arg, kw.value, node)

        is_http = name.split(".")[0] in ("requests", "httpx") and attr in HTTP_METHODS
        if is_http and name.startswith("requests.") and "timeout" not in kwargs:
            call = ast.unparse(node)
            seg = self.seg(node)
            patch = None
            if seg.endswith(")"):
                head = seg[:-1].rstrip()
                addition = "timeout=10" if head.endswith("(") else (" timeout=10" if head.endswith(",") else ", timeout=10")
                patch = self.patch(self.replace(node, head + addition + ")"))
            self.add("REL007", node, fix_code=call[:-1] + (", " if node.args or node.keywords else "") + "timeout=10)", patch=patch)

        if self.loop_stack and (attr in LOOP_IO_ATTRS or is_http):
            loop = self.loop_stack[0]
            if id(loop) not in self.reported_loops:
                self.reported_loops.add(id(loop))
                self.add("PRF001", node,
                         message=f"`{name or attr}()` runs on every iteration of the loop starting at line {loop.lineno} (N+1 pattern).")

        self.generic_visit(node)

    def _check_sql_call(self, node: ast.Call):
        arg = node.args[0]
        tainted = isinstance(arg, ast.Name) and arg.id in self.sql_vars
        if not (_is_dynamic_sql(arg) or tainted or _is_dynamic_string(arg)):
            return
        receiver = ast.unparse(node.func)
        fix = patch = None
        converted = _parameterize(self.sql_vars[arg.id] if tainted else arg, self.placeholder)
        if converted:
            sql, params = converted
            tuple_src = ", ".join(params) + ("," if len(params) == 1 else "")
            fix = f'{receiver}(\n    {_sql_literal(sql)},\n    ({tuple_src}),\n)'
            if len(node.args) == 1 and not node.keywords:
                one_line = f"{self.seg(node.func)}({_sql_literal(sql)}, ({tuple_src}))"
                indent = len(self.src.lines[node.lineno - 1]) - len(self.src.lines[node.lineno - 1].lstrip())
                text = one_line if indent + len(one_line) <= 100 else f"{self.seg(node.func)}(\n    {_sql_literal(sql)},\n    ({tuple_src}),\n)"
                patch = self.patch(self.replace(node, text, reindent=True))
        else:
            fix = f'{receiver}(\n    "SELECT ... WHERE column = {self.placeholder}",\n    (value,),\n)'
        how = "a variable holding a dynamically built SQL string" if tainted else "a string built from runtime values"
        self.add("SEC002", node, message=f"{receiver}() executes {how}. An attacker can inject SQL through the interpolated values.",
                 fix_code=fix, confidence="high" if (tainted or _is_dynamic_sql(arg)) else "medium", patch=patch)

    # -------------------------------------------------------- other checks
    def visit_ExceptHandler(self, node):
        body = node.body
        swallowed = all(isinstance(s, (ast.Pass, ast.Continue)) or (isinstance(s, ast.Expr) and isinstance(s.value, ast.Constant))
                        for s in body)
        exc = ast.unparse(node.type) if node.type is not None else "Exception"
        if swallowed:
            what = "A bare `except:`" if node.type is None else f"`except {exc}`"
            patch = None
            if len(body) == 1 and isinstance(body[0], ast.Pass) and body[0].lineno != node.lineno:
                patch = self.patch(self._bare_except_edit(node) if node.type is None else None,
                                   self.replace(body[0], 'logging.getLogger(__name__).exception("Ignored error")'),
                                   self.ensure_import("logging"))
            # Bare except swallows everything (even KeyboardInterrupt); `except Exception` hides real bugs;
            # a specific type (`except ValueError: pass`) is often a deliberate try-parse idiom.
            broad = node.type is None or _dotted(node.type) in ("Exception", "BaseException")
            severity = "high" if node.type is None else ("medium" if broad else "low")
            self.add("REL003", node, end_line=body[-1].end_lineno, severity=severity,
                     message=f"{what} handler discards the error, so failures disappear silently.",
                     fix_code=f"except {exc if node.type is not None else '(ValueError, OSError)'} as exc:\n    logger.exception(\"operation failed\")\n    raise",
                     patch=patch)
        elif node.type is None:
            self.add("REL002", node, end_line=node.lineno,
                     fix_code="except (ValueError, OSError) as exc:  # list the errors you expect",
                     patch=self.patch(self._bare_except_edit(node)))
        self.generic_visit(node)

    def _bare_except_edit(self, handler: ast.ExceptHandler):
        start = self.off(handler.lineno, handler.col_offset)
        m = re.match(r"except\s*:", self.content[start:])
        if not m:
            return None
        return span_edit(self.content, self.starts, start, start + m.end(), "except Exception:")

    def visit_Compare(self, node):
        for op, comp in zip(node.ops, node.comparators):
            if isinstance(op, (ast.Eq, ast.NotEq)) and isinstance(comp, ast.Constant) and comp.value is None:
                left = ast.unparse(node.left)
                new_op = "is" if isinstance(op, ast.Eq) else "is not"
                patch = self.patch(self.replace(node, f"{self.seg(node.left)} {new_op} None")) if len(node.ops) == 1 else None
                self.add("REL005", node, fix_code=f"{left} {new_op} None", patch=patch)
            if (isinstance(op, (ast.Is, ast.IsNot)) and isinstance(comp, ast.Constant)
                    and comp.value is not None and not isinstance(comp.value, bool) and comp.value is not Ellipsis):
                left = ast.unparse(node.left)
                new_op = "==" if isinstance(op, ast.Is) else "!="
                patch = self.patch(self.replace(node, f"{self.seg(node.left)} {new_op} {self.seg(comp)}")) if len(node.ops) == 1 else None
                self.add("REL006", node, fix_code=f"{left} {new_op} {ast.unparse(comp)}", patch=patch)
        self.generic_visit(node)

    def visit_Assert(self, node):
        if self.func_stack and AUTH_HINT_RE.search(ast.unparse(node.test)):
            self.add("SEC014", node, confidence="medium",
                     fix_code=f"if not ({ast.unparse(node.test)}):\n    raise PermissionError(\"not authorized\")",
                     patch=self.patch(self.replace(node, f"if not {self._negatable(node.test)}:\n    raise PermissionError(\"not authorized\")", reindent=True)))

    def _negatable(self, test: ast.AST) -> str:
        simple = isinstance(test, (ast.Name, ast.Attribute, ast.Call, ast.Subscript, ast.Constant))
        return self.seg(test) if simple else f"({self.seg(test)})"
        self.generic_visit(node)

    def visit_ImportFrom(self, node):
        if any(alias.name == "*" for alias in node.names):
            self.add("MNT005", node, message=f"`from {node.module} import *` pulls every public name into this module.",
                     fix_code=f"from {node.module} import name_a, name_b")
        self.generic_visit(node)

    def visit_Global(self, node):
        self.add("MNT006", node, message=f"`global {', '.join(node.names)}` mutates module state from inside a function.")

    def _check_mutable_defaults(self, node):
        positional = node.args.posonlyargs + node.args.args
        pairs = list(zip(positional[len(positional) - len(node.args.defaults):], node.args.defaults))
        pairs += [(a, d) for a, d in zip(node.args.kwonlyargs, node.args.kw_defaults) if d is not None]
        body = node.body
        has_doc = bool(ast.get_docstring(node)) and isinstance(body[0], ast.Expr)
        anchor = body[1] if has_doc and len(body) > 1 else (None if has_doc else body[0])
        for arg, default in pairs:
            mutable = isinstance(default, (ast.List, ast.Dict, ast.Set)) or (
                isinstance(default, ast.Call) and _dotted(default.func) in ("list", "dict", "set"))
            if not mutable:
                continue
            name, default_src = arg.arg, self.seg(default)
            patch = None
            if body[0].lineno != node.lineno:  # skip one-line defs
                ref = anchor or body[0]
                ref_line = self.src.lines[ref.lineno - 1]
                indent = ref_line[: len(ref_line) - len(ref_line.lstrip())]
                insert_at = anchor.lineno if anchor is not None else body[0].end_lineno + 1
                guard = f"{indent}if {name} is None:\n{indent}    {name} = {default_src}"
                patch = self.patch(self.replace(default, "None"), {"start": insert_at, "end": insert_at - 1, "text": guard})
            self.add("REL004", default, message=f"Parameter '{name}' of {node.name}() defaults to a shared mutable {ast.unparse(default)}.",
                     fix_code=f"def {node.name}(..., {name}=None):\n    if {name} is None:\n        {name} = {ast.unparse(default)}",
                     patch=patch)


# ---------------------------------------------------------------- functions
def _complexity(func: ast.AST) -> int:
    score = 1
    stack = list(ast.iter_child_nodes(func))
    while stack:
        node = stack.pop()
        if isinstance(node, (FUNC_NODES[0], FUNC_NODES[1], ast.ClassDef, ast.Lambda)):
            continue
        if isinstance(node, (ast.If, ast.IfExp, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.Assert)):
            score += 1
        elif isinstance(node, ast.BoolOp):
            score += len(node.values) - 1
        elif isinstance(node, ast.comprehension):
            score += 1 + len(node.ifs)
        elif hasattr(ast, "match_case") and isinstance(node, getattr(ast, "match_case")):
            score += 1
        stack.extend(ast.iter_child_nodes(node))
    return score


def _max_nesting(node: ast.AST, depth: int = 0) -> Tuple[int, ast.AST]:
    best, best_node = depth, node
    for child in ast.iter_child_nodes(node):
        if isinstance(child, (FUNC_NODES[0], FUNC_NODES[1], ast.ClassDef)):
            continue
        child_depth = depth + 1 if isinstance(child, CONTROL_NODES) else depth
        d, n = _max_nesting(child, child_depth)
        if d > best:
            best, best_node = d, n
    return best, best_node


def _function_checks(src: SourceFile, tree: ast.Module, metrics: FileMetrics) -> List[Finding]:
    findings: List[Finding] = []
    complexities: List[int] = []
    undocumented: List[ast.AST] = []

    def walk(parent: ast.AST, in_function: bool):
        for node in ast.iter_child_nodes(parent):
            if isinstance(node, FUNC_NODES):
                metrics.functions += 1
                cc = _complexity(node)
                complexities.append(cc)
                header = node.lineno
                if cc > 10:
                    findings.append(make_finding(
                        "MNT001", src, header, end_line=header, severity="high" if cc > 20 else "medium",
                        message=f"{node.name}() has cyclomatic complexity {cc} (recommended: 10 or less)."))
                length = (node.end_lineno or header) - header + 1
                if length > 60:
                    findings.append(make_finding(
                        "MNT002", src, header, end_line=header, severity="medium" if length > 120 else "low",
                        message=f"{node.name}() is {length} lines long (recommended: under 60)."))
                params = [a.arg for a in node.args.posonlyargs + node.args.args + node.args.kwonlyargs if a.arg not in ("self", "cls")]
                if len(params) > 6:
                    findings.append(make_finding(
                        "MNT003", src, header, end_line=header,
                        message=f"{node.name}() takes {len(params)} parameters (recommended: 6 or fewer)."))
                depth, deep_node = _max_nesting(node)
                metrics.max_nesting = max(metrics.max_nesting, depth)
                if depth > 4:
                    findings.append(make_finding(
                        "MNT004", src, getattr(deep_node, "lineno", header), end_line=getattr(deep_node, "lineno", header),
                        message=f"{node.name}() nests control flow {depth} levels deep (recommended: 4 or fewer)."))
                if not in_function and not node.name.startswith("_"):
                    metrics.public_defs += 1
                    if ast.get_docstring(node):
                        metrics.documented_defs += 1
                    elif length > 3:
                        undocumented.append(node)
                walk(node, True)
            elif isinstance(node, ast.ClassDef):
                metrics.classes += 1
                if not in_function and not node.name.startswith("_"):
                    metrics.public_defs += 1
                    if ast.get_docstring(node):
                        metrics.documented_defs += 1
                    else:
                        undocumented.append(node)
                walk(node, in_function)
            else:
                walk(node, in_function)

    walk(tree, False)
    if complexities:
        metrics.avg_complexity = round(sum(complexities) / len(complexities), 1)
        metrics.max_complexity = max(complexities)

    for node in undocumented[:5]:
        kind = "class" if isinstance(node, ast.ClassDef) else "function"
        findings.append(make_finding(
            "DOC001", src, node.lineno, end_line=node.lineno,
            message=f"Public {kind} '{node.name}' has no docstring.",
            fix_code=f'"""One-line summary of what {node.name} does."""'))
    if len(undocumented) > 5:
        rest = ", ".join(n.name for n in undocumented[5:12]) + ("…" if len(undocumented) > 12 else "")
        findings.append(make_finding(
            "DOC001", src, undocumented[5].lineno, end_line=undocumented[5].lineno,
            message=f"{len(undocumented) - 5} more public definitions lack docstrings: {rest}."))
    return findings


def analyze_python(src: SourceFile, metrics: FileMetrics) -> List[Finding]:
    try:
        tree = ast.parse(src.content, filename=src.path)
    except SyntaxError as exc:
        line = exc.lineno or 1
        if NEWER_SYNTAX_RE.search(src.content):
            # Probably valid code for a newer Python than the one running CodeMind: don't call it broken.
            return [make_finding("REL001", src, line, end_line=line, severity="info", confidence="low",
                                 message=f"This file uses syntax newer than Python {sys.version_info.major}.{sys.version_info.minor} "
                                         f"(the server's version), so only pattern rules were applied. Run CodeMind on a newer "
                                         f"Python for full AST analysis.",
                                 suggestion="Run the CodeMind server or CLI with the same Python version as this project.")]
        return [make_finding("REL001", src, line, end_line=line,
                             message=f"Python cannot parse this file: {exc.msg} (line {line}).")]
    visitor = _PythonVisitor(src, tree)
    visitor.visit(tree)
    return visitor.findings + _function_checks(src, tree, metrics)
