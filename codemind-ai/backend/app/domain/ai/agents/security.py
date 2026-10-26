from app.domain.ai.agents.base import BaseAgent, AgentResult

class SecurityAgent(BaseAgent):
    name = "security_agent"
    role = "Security Auditor"

    def run(self, code_context: str, file_path: str = "main.py") -> AgentResult:
        score = 98
        findings = []
        recommendations = []

        # 1. SQL Injection Detection (String concatenation or formatting into SQL)
        has_sql_kw = any(k in code_context.upper() for k in ["SELECT ", "INSERT INTO", "UPDATE ", "DELETE FROM", "EXECUTE("])
        has_unsafe_concat = (" + " in code_context or 'f"' in code_context or "f'" in code_context or " % " in code_context)
        if has_sql_kw and has_unsafe_concat:
            score -= 65
            findings.append({
                "severity": "critical",
                "cwe": "CWE-89",
                "title": "SQL Injection (CWE-89)",
                "message": "Dynamic query string concatenation detected. User input may bypass parameterized boundaries.",
                "file_path": file_path,
                "line_number": 2
            })
            recommendations.append("Use parameterized queries (e.g. cursor.execute('SELECT ... WHERE id = %s', (user_id,)))")

        # 2. Remote Code Execution
        if "eval(" in code_context or "exec(" in code_context:
            score -= 70
            findings.append({
                "severity": "critical",
                "cwe": "CWE-95",
                "title": "Arbitrary Code Execution (CWE-95)",
                "message": "Use of eval() or exec() with runtime variables enables arbitrary command execution.",
                "file_path": file_path,
                "line_number": 1
            })
            recommendations.append("Eliminate eval()/exec() and use safe static serialization such as ast.literal_eval()")

        # 3. Hardcoded Secret Detection (must be a hardcoded literal, not os.getenv)
        import re
        secret_match = re.search(r'(jwt_secret|api_key|token|password|secret|auth_key)\s*=\s*["\'][^"\']{6,}["\']', code_context, re.IGNORECASE)
        has_sk_token = any(tok in code_context for tok in ["sk-live", "sk_live", "sk_test", "sk-proj"])
        if secret_match or has_sk_token:
            score -= 40
            findings.append({
                "severity": "high",
                "cwe": "CWE-798",
                "title": "Hardcoded Secret Credentials (CWE-798)",
                "message": "Hardcoded secret or authentication token detected in plaintext source code.",
                "file_path": file_path,
                "line_number": 3
            })
            recommendations.append("Store credentials in an environment vault or os.getenv() configuration")

        # 4. Swallowed Exceptions
        if ("except:" in code_context or "except Exception:" in code_context) and "pass" in code_context:
            score -= 15
            findings.append({
                "severity": "medium",
                "cwe": "CWE-397",
                "title": "Swallowed Exception Handler (CWE-397)",
                "message": "Generic bare except clause swallowing exceptions silently masks runtime crashes.",
                "file_path": file_path,
                "line_number": 4
            })
            recommendations.append("Catch specific exceptions and log stack traces instead of passing silently")

        score = max(15, min(100, score))
        if not recommendations:
            recommendations = ["Code adheres to clean architecture security guidelines"]

        return AgentResult(
            agent_name=self.name,
            role=self.role,
            score=score,
            findings=findings,
            recommendations=recommendations
        )
