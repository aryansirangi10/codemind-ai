from app.analysis import analyze_files


def rule_ids(code, path="main.py"):
    return {f.rule_id for f in analyze_files([(path, code)]).findings}


def first(code, rule_id, path="main.py"):
    return next(f for f in analyze_files([(path, code)]).findings if f.rule_id == rule_id)


def test_sql_injection_concat_gets_parameterized_fix():
    code = 'import sqlite3\ndef q(c, name):\n    c.execute("SELECT * FROM users WHERE name = \'" + name + "\'")\n'
    f = first(code, "SEC002")
    assert f.severity == "critical" and f.line == 3
    assert '"SELECT * FROM users WHERE name = ?"' in f.fix_code and "(name,)" in f.fix_code


def test_sql_injection_through_variable():
    code = 'def q(c, uid):\n    sql = f"DELETE FROM t WHERE id = {uid}"\n    c.execute(sql)\n'
    f = first(code, "SEC002")
    assert f.line == 3 and "%s" in f.fix_code and "(uid,)" in f.fix_code


def test_parameterized_query_is_clean():
    code = 'def q(c, uid):\n    c.execute("SELECT * FROM t WHERE id = %s", (uid,))\n'
    assert "SEC002" not in rule_ids(code)


def test_secrets_detected_and_masked():
    f = first('API_KEY = "abcd1234efgh5678"\n', "SEC005")
    assert "abcd1234efgh5678" not in (f.snippet or "") and "abcd1234efgh5678" not in f.message
    assert 'os.environ["API_KEY"]' in f.fix_code


def test_secret_false_positives_ignored():
    code = 'PASSWORD_FIELD = "password_input"\nTOKEN_URL = "https://example.com/token"\napi_key = os.environ["KEY"]\nsecret = ""\n'
    assert "SEC005" not in rule_ids(code)


def test_known_token_format_is_critical_in_any_language():
    f = first('const k = "AKIAABCDEFGHIJKLMNOP";\n', "SEC005", "a.js")
    assert f.severity == "critical"


def test_python_security_rules():
    code = (
        "import pickle, subprocess, hashlib, requests, yaml\n"
        "def f(data, cmd):\n"
        "    pickle.loads(data)\n"
        "    subprocess.run(cmd, shell=True)\n"
        "    hashlib.md5(data)\n"
        "    requests.get('https://x.io', verify=False, timeout=5)\n"
        "    yaml.load(data)\n"
        "    return eval(data)\n"
    )
    assert {"SEC001", "SEC003", "SEC004", "SEC006", "SEC007"} <= rule_ids(code)


def test_reliability_rules():
    code = (
        "import requests\n"
        "def f(x, items=[]):\n"
        "    try:\n"
        "        requests.get('https://x.io')\n"
        "    except:\n"
        "        pass\n"
        "    if x == None:\n"
        "        return x is 'a'\n"
    )
    ids = rule_ids(code)
    assert {"REL003", "REL004", "REL005", "REL006", "REL007"} <= ids


def test_bare_except_that_handles_error_is_rel002_not_rel003():
    code = "def f():\n    try:\n        g()\n    except:\n        log()\n        raise\n"
    ids = rule_ids(code)
    assert "REL002" in ids and "REL003" not in ids


def test_n_plus_one_reported_once_per_loop():
    code = "def f(db, ids):\n    for i in ids:\n        db.execute('SELECT 1')\n        db.execute('SELECT 2')\n"
    findings = [f for f in analyze_files([("m.py", code)]).findings if f.rule_id == "PRF001"]
    assert len(findings) == 1


def test_complexity_and_nesting():
    body = "\n".join(f"    if x == {i}:\n        return {i}" for i in range(12))
    code = f"def big(x):\n{body}\n"
    f = first(code, "MNT001")
    assert "complexity 13" in f.message


def test_syntax_error_reported():
    f = first("def broken(:\n    pass\n", "REL001")
    assert f.severity == "critical" and f.line == 1


def test_javascript_rules_and_fix():
    code = (
        'function load(req) {\n'
        '  db.query("SELECT * FROM users WHERE id = " + req.params.id);\n'
        '  el.innerHTML = req.query.name;\n'
        '  if (a == b) { console.log(a) }\n'
        '  try { x() } catch (e) {}\n'
        '}\n'
    )
    result = analyze_files([("app.js", code)])
    ids = {f.rule_id for f in result.findings}
    assert {"SEC002", "SEC008", "REL009", "MNT008", "REL010"} <= ids
    sql = next(f for f in result.findings if f.rule_id == "SEC002")
    assert sql.fix_code == 'db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);'


def test_innerhtml_with_literal_is_allowed():
    assert "SEC008" not in rule_ids('el.innerHTML = "<b>static</b>";\n', "a.js")


def test_clean_code_scores_high():
    code = (
        'import os\n\n\ndef fetch_user(cursor, user_id: int):\n'
        '    """Return the user row for user_id."""\n'
        '    cursor.execute("SELECT id, email FROM users WHERE id = %s", (user_id,))\n'
        '    return cursor.fetchone()\n'
    )
    result = analyze_files([("clean.py", code)])
    assert result.findings == []
    assert result.scores["overall"] >= 90 and result.scores["grade"] == "A"


def test_critical_caps_score():
    result = analyze_files([("m.py", "def f(x):\n    return eval(x)\n")])
    assert result.scores["overall"] <= 45 and result.scores["grade"] == "F"
    assert any("Capped" in n for n in result.scores["notes"])


def test_findings_sorted_by_severity():
    code = "# TODO later\ndef f(x):\n    return eval(x)\n"
    sev = [f.severity for f in analyze_files([("m.py", code)]).findings]
    assert sev == sorted(sev, key=["critical", "high", "medium", "low", "info"].index)


def test_swallowed_exception_severity_depends_on_breadth():
    sev = lambda handler: first(f"def f():\n    try:\n        g()\n    {handler}:\n        pass\n", "REL003").severity
    assert (sev("except"), sev("except Exception"), sev("except ValueError")) == ("high", "medium", "low")


def test_newer_python_syntax_is_not_a_critical_error():
    import sys
    code = "def f(cmd):\n    match cmd:\n        case 'go':\n            return 1\n"
    findings = analyze_files([("m.py", code)]).findings
    if sys.version_info >= (3, 10):
        assert not any(f.rule_id == "REL001" for f in findings)  # parses natively
    else:
        f = next(f for f in findings if f.rule_id == "REL001")
        assert f.severity == "info" and "newer than Python" in f.message
