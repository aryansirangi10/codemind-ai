from typing import List
from app.domain.ai.agents.base import AgentResult

class SupervisorAgent:
    name = "supervisor_agent"
    role = "Consensus Supervisor"

    def synthesize(self, agent_results: List[AgentResult]) -> dict:
        if not agent_results:
            return {"overall_score": 100, "all_findings": []}

        all_findings = []
        has_critical = False
        has_high = False
        for r in agent_results:
            all_findings.extend(r.findings)
            for f in r.findings:
                sev = f.get("severity", "").lower()
                if sev == "critical":
                    has_critical = True
                elif sev == "high":
                    has_high = True

        total_score = sum(r.score for r in agent_results)
        raw_score = max(0, min(100, int(total_score / len(agent_results))))

        if has_critical:
            overall_score = min(35, raw_score)
        elif has_high:
            overall_score = min(58, raw_score)
        else:
            overall_score = raw_score

        overall_score = max(15, min(100, overall_score))

        return {
            "overall_score": overall_score,
            "security_score": agent_results[0].score if len(agent_results) > 0 else 100,
            "all_findings": all_findings
        }
