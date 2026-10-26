/* --- AI REVIEWS WORKSPACE PANEL --- */

import { repoState } from '../../state/repoState.js';
import { reviewService } from '../../services/reviewService.js';
import { eventBus } from '../../utils/eventBus.js';
import { logger } from '../../utils/logger.js';

export const repositoryReviewPanel = {
    render() {
        const container = document.getElementById("repo-sub-view-reviews");
        if (!container) return;

        container.innerHTML = `
            <!-- 1. Left explorer tree for target reviews -->
            <div class="workspace-panel-sidebar p-4 select-none font-code text-xs text-left">
                <div class="font-heading font-bold text-white uppercase tracking-wider mb-4 flex items-center justify-between">
                    <span>Code Review</span>
                    <span class="badge-premium badge-premium-accent animate-pulse">Live</span>
                </div>
                <div class="flex flex-col gap-2">
                    <label class="text-[10px] text-muted uppercase tracking-wider mb-1">Paste code</label>
                    <textarea id="code-review-input" rows="12" class="w-full p-3 bg-[#0c0c0c] border border-white/5 rounded-md text-[11px] font-code text-[#FF6B6B] focus:outline-none focus:border-[#FF3B30]/40 resize-none">def two_sum(nums, target):
    seen = {}
    for i, num in enumerate(nums):
        diff = target - num
        if diff in seen:
            return [seen[diff], i]
        seen[num] = i
    return []

print(two_sum([2, 7, 11, 15], 9))</textarea>
                    <button class="btn-premium btn-premium-primary text-xs h-9 w-full mb-4 justify-center" id="btn-trigger-review-scan">
                        ➔ Analyze Code
                    </button>
                    <div class="flex flex-col gap-1" id="review-files-tree">
                        <div class="py-1 px-2 hover:bg-white/5 rounded text-white cursor-pointer select-none">
                            📄 auth.py <span class="text-[#FF3B30] float-right">●</span>
                        </div>
                        <div class="py-1 px-2 hover:bg-white/5 rounded text-muted cursor-pointer select-none">
                            📄 review.py <span class="text-warning float-right">●</span>
                        </div>
                        <div class="py-1 px-2 hover:bg-white/5 rounded text-muted cursor-pointer select-none">
                            📄 config.py
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2. Center Monaco Diff editor panel -->
            <div class="workspace-panel-editor flex-1 flex flex-col relative min-w-0">
                <!-- Subheader controls -->
                <div class="h-10 border-b border-white/5 px-4 flex items-center justify-between bg-panel/30">
                    <span class="text-xs font-code text-muted" id="review-editor-file-label">auth.py (Original vs Suggested Patch)</span>
                    <div class="flex gap-2">
                        <button class="btn-premium btn-premium-secondary text-[10px] h-7 px-3 hidden" id="btn-review-preview">Preview Diff</button>
                        <button class="btn-premium btn-premium-primary text-[10px] h-7 px-3 hidden" id="btn-review-apply">Apply Patch</button>
                    </div>
                </div>
                
                <div class="flex-1 w-full bg-[#050505] min-h-0 relative">
                    <!-- Placeholder screen -->
                    <div class="flex flex-col items-center justify-center h-full text-muted gap-4" id="review-editor-placeholder">
                        <!-- Custom SVG pipeline map -->
                        <div class="w-full max-w-lg mb-4 flex flex-col items-center">
                            <span class="text-xs font-heading uppercase tracking-widest mb-6">AI Agent Analysis Journey</span>
                            <div id="svg-pipeline-holder" class="w-full h-24">
                                <!-- LangGraph nodes layout SVG -->
                                <svg viewBox="0 0 500 80" class="w-full h-full">
                                    <path d="M 20,40 L 80,40 L 140,40 L 200,40 L 260,40 L 320,40 L 380,40 L 440,40 L 480,40" stroke="rgba(255,255,255,0.06)" stroke-width="2" id="pipeline-svg-path"/>
                                    <path d="M 20,40 L 20,40" stroke="var(--primary)" stroke-width="2" id="pipeline-svg-pulse" fill="none"/>
                                    <circle cx="20" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-repo"/>
                                    <circle cx="80" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-ast"/>
                                    <circle cx="140" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-rag"/>
                                    <circle cx="200" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-security"/>
                                    <circle cx="260" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-performance"/>
                                    <circle cx="320" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-qa"/>
                                    <circle cx="380" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-arch"/>
                                    <circle cx="440" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-super"/>
                                    <circle cx="480" cy="40" r="6" fill="#111" stroke="rgba(255,255,255,0.2)" stroke-width="2" id="node-report"/>
                                </svg>
                            </div>
                        </div>
                        <span class="text-sm font-code">Click "Run Workspace Scan" to start multi-agent linter pipelines</span>
                    </div>
                    
                    <div id="monaco-diff-container" class="w-full h-full hidden"></div>
                </div>
            </div>

            <!-- 3. Right AI findings detail column -->
            <div class="workspace-panel-reviews p-4 overflow-y-auto select-none font-code text-xs text-left">
                <div class="font-heading font-bold text-white uppercase tracking-wider mb-6">Vulnerability Details</div>
                <div class="flex flex-col gap-4" id="review-findings-list">
                    <div class="text-muted italic">Run scan to view consolidated findings logs.</div>
                </div>
            </div>

            <!-- 4. Far Right timeline logs column -->
            <div class="workspace-panel-timeline p-4 overflow-y-auto font-code text-[11px] text-left">
                <div class="font-heading font-bold text-white uppercase tracking-wider text-xs mb-4">Pipeline Logs</div>
                <div class="flex flex-col gap-3 text-muted" id="pipeline-live-logs">
                    <div class="text-muted italic">Waiting for analysis trigger...</div>
                </div>
            </div>
        `;

        // Bind scan events
        document.getElementById("btn-trigger-review-scan").addEventListener("click", () => this.runScan());
        
        // Listen to progress steps
        eventBus.on("pipelineProgress", (step) => this.logPipelineStep(step));
        eventBus.on("reviewCompleted", (data) => this.renderFindings(data));
    },

    async runScan() {
        const triggerBtn = document.getElementById("btn-trigger-review-scan");
        triggerBtn.disabled = true;
        triggerBtn.innerHTML = "Auditing Code...";
        
        const logsContainer = document.getElementById("pipeline-live-logs");
        if (logsContainer) logsContainer.innerHTML = "";
        
        // Pulse animation start
        const pulse = document.getElementById("pipeline-svg-pulse");
        if (pulse) {
            pulse.setAttribute("d", "M 20,40 L 480,40");
            pulse.style.transition = "stroke-dashoffset 4.8s linear";
            pulse.style.strokeDasharray = "460";
            pulse.style.strokeDashoffset = "460";
            requestAnimationFrame(() => {
                pulse.style.strokeDashoffset = "0";
            });
        }

        const codeInput = document.getElementById("code-review-input");
        const fileCode = codeInput && codeInput.value.trim()
            ? codeInput.value
            : repoState.getFileContents("app/api/auth.py");
        await reviewService.runReview(fileCode);
        
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = "➔ Analyze Code";
    },

    logPipelineStep(step) {
        const logsContainer = document.getElementById("pipeline-live-logs");
        if (!logsContainer) return;
        
        // Node green coloring
        const node = document.getElementById(`node-${step.agent}`);
        if (node) {
            node.setAttribute("fill", "var(--success)");
            node.setAttribute("stroke", "var(--success)");
        }

        const log = document.createElement("div");
        log.className = "flex justify-between border-b border-white/5 py-1.5 animate-fade-in";
        log.innerHTML = `
            <span>● ${step.msg}</span>
            <span class="text-success">✓ Done</span>
        `;
        logsContainer.appendChild(log);
        logsContainer.scrollTop = logsContainer.scrollHeight;
    },

    renderFindings(data) {
        const list = document.getElementById("review-findings-list");
        if (!list) return;

        const findings = data.findings || [];
        const score = data.overall_score ?? data.score ?? 0;
        let scoreColor = score <= 35 ? '#FF5A4F' : score <= 60 ? '#F59E0B' : '#22C55E';
        let badgeClass = score <= 35 ? 'badge-premium-danger' : score <= 60 ? 'badge-premium-warning' : 'badge-premium-success';
        let statusText = score <= 35 ? 'CRITICAL RISK' : score <= 60 ? 'HIGH RISK' : 'HEALTHY';

        const scoreHtml = `
            <div class="glass-panel p-4 flex flex-col gap-2 border-l-4 mb-4" style="border-left-color: ${scoreColor}; background: #181A1F;">
                <div class="flex items-center justify-between">
                    <span class="text-[10px] uppercase tracking-wider text-muted font-bold">Health Score</span>
                    <span class="badge-premium ${badgeClass}">${statusText}</span>
                </div>
                <div class="text-3xl font-heading font-extrabold" style="color: ${scoreColor};">${score}/100</div>
                <div class="text-[11px] text-muted">${data.summary || 'Code analysis completed.'}</div>
            </div>
        `;

        if (findings.length === 0) {
            list.innerHTML = `${scoreHtml}<div class="text-muted text-xs p-3 border border-white/5 rounded-lg bg-white/5">🎉 No critical issues found in the submitted code.</div>`;
            return;
        }

        list.innerHTML = scoreHtml + findings.map(f => `
            <div class="glass-panel p-4 flex flex-col gap-2 border-l-2 ${f.severity === 'critical' ? 'border-[#FF3B30]' : 'border-[#F59E0B]'} bg-[#161212]/10 hover:border-white/20 transition-colors cursor-pointer finding-alert-item" data-finding-id="${f.id}">
                <div class="flex items-center justify-between">
                    <span class="badge-premium ${f.severity === 'critical' ? 'badge-premium-danger' : 'badge-premium-warning'}">${f.severity}</span>
                    <span class="text-muted font-bold">${f.cwe || 'Code Risk'}</span>
                </div>
                <div class="font-heading font-bold text-white text-xs mb-1">${f.title}</div>
                <div class="text-[10px] text-muted mb-2">${f.file || f.file_path || 'submitted_code.py'}:${f.line || f.line_number || 1}</div>
                <div class="text-[10px] text-muted">OWASP: ${f.owasp || 'General Review'}</div>
            </div>
        `).join('');

        // Bind clicks on findings to show Monaco Diff and show buttons
        document.querySelectorAll(".finding-alert-item").forEach(item => {
            item.addEventListener("click", () => {
                const id = parseInt(item.getAttribute("data-finding-id"));
                const finding = findings.find(f => Number(f.id) === id);
                if (finding) {
                    this.loadDiffEditor(finding);
                }
            });
        });

        // Focus the first finding automatically
        this.loadDiffEditor(findings[0]);
    },

    loadDiffEditor(finding) {
        if (!finding) return;
        logger.info(`Reviews Panel: Showing diff comparison for [${finding.title || finding.message}]`);
        
        document.getElementById("review-editor-placeholder").classList.add("hidden");
        const container = document.getElementById("monaco-diff-container");
        container.classList.remove("hidden");
        
        // Show buttons
        const previewBtn = document.getElementById("btn-review-preview");
        const applyBtn = document.getElementById("btn-review-apply");
        if (previewBtn) previewBtn.classList.remove("hidden");
        if (applyBtn) {
            applyBtn.classList.remove("hidden");
            const newApplyBtn = applyBtn.cloneNode(true);
            applyBtn.parentNode.replaceChild(newApplyBtn, applyBtn);
            newApplyBtn.addEventListener("click", () => {
                eventBus.emit("toastAlert", { title: "Patch Applied", desc: `Modified target code inside ${finding.file || 'source'}`, type: "success" });
                newApplyBtn.innerHTML = "Applied ✓";
                newApplyBtn.disabled = true;
            });
        }

        const origCode = finding.original || finding.original_code || "# Original code snippet";
        const suggCode = finding.suggested || finding.suggested_code || "# Recommended remediation";

        // Render robust, clean side-by-side diff in panel
        container.innerHTML = `
            <div class="h-full flex flex-col font-code text-xs bg-[#090b0e] border border-white/5 overflow-auto p-4 gap-4">
                <div class="p-3 bg-[#FF5A4F]/10 border border-[#FF5A4F]/20 rounded-lg">
                    <div class="text-[#FF6B6B] font-bold mb-2 flex items-center justify-between">
                        <span>- Original Vulnerable Line (${finding.file || 'code'}:${finding.line || finding.line_number || 1})</span>
                        <span class="badge-premium badge-premium-danger">${finding.severity || 'vulnerable'}</span>
                    </div>
                    <pre class="text-[#FF7B72] overflow-x-auto whitespace-pre-wrap">${this.escapeHtml(origCode)}</pre>
                </div>
                <div class="p-3 bg-[#22C55E]/10 border border-[#22C55E]/20 rounded-lg">
                    <div class="text-[#22C55E] font-bold mb-2 flex items-center justify-between">
                        <span>+ Recommended Autonomous Remediation</span>
                        <span class="badge-premium badge-premium-success">Auto-Fix</span>
                    </div>
                    <pre class="text-[#22C55E] overflow-x-auto whitespace-pre-wrap">${this.escapeHtml(suggCode)}</pre>
                </div>
            </div>
        `;
    },

    escapeHtml(text) {
        if (!text) return "";
        return text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }
};
export default repositoryReviewPanel;
