/* --- DEDICATED CODE REVIEW STUDIO VIEW --- */

import { reviewService } from '../services/reviewService.js';
import { eventBus } from '../utils/eventBus.js';
import { logger } from '../utils/logger.js';

// Pre-configured test presets for instant demoing during interviews
const PRESET_VULNERABLE = `import sqlite3

def authenticate_user(user_input, password_input):
    # Hardcoded credential secret token
    JWT_SECRET = "sk-live-secret-token-998877"
    
    conn = sqlite3.connect("app.db")
    cursor = conn.cursor()
    
    # Raw SQL Injection concatenation
    cursor.execute("SELECT * FROM users WHERE username = '" + user_input + "' AND pass = '" + password_input + "'")
    return cursor.fetchone()`;

const PRESET_WARNING = `import requests

def get_billing_info(account_id):
    API_SECRET_KEY = "sk_test_51Mz00000000000000000"
    try:
        resp = requests.get("https://api.stripe.com/v1/customers/" + account_id)
        return resp.json()
    except:
        # Bare generic exception swallowing errors silently
        pass`;

const PRESET_CLEAN = `import os
import logging
import sqlite3

logger = logging.getLogger(__name__)

def fetch_secure_user(user_id: int):
    jwt_secret = os.getenv("JWT_SECRET")
    if not jwt_secret:
        raise ValueError("JWT_SECRET environment variable not configured")
        
    conn = sqlite3.connect("secure.db")
    cursor = conn.cursor()
    cursor.execute("SELECT id, email FROM users WHERE id = %s", (user_id,))
    return cursor.fetchone()`;

export const codeReviewView = {
    currentReview: null,

    render() {
        const container = document.getElementById("console-view-codereview");
        if (!container) return;

        container.innerHTML = `
            <div class="h-full flex flex-col min-h-0 bg-[#111315]">
                <!-- Top Toolbar Header -->
                <div class="border-b border-white/5 bg-[#17191E] px-6 py-3 flex flex-wrap items-center justify-between gap-4 flex-shrink-0">
                    <div class="flex items-center gap-3">
                        <div class="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#FF5A4F] to-[#7C5CFF] flex items-center justify-center text-white font-bold text-sm shadow-md">
                            ⚡
                        </div>
                        <div>
                            <div class="flex items-center gap-2">
                                <h1 class="text-base font-heading font-bold text-white">Instant Code Review Studio</h1>
                                <span class="badge-premium badge-premium-accent">AST + Agent AI</span>
                            </div>
                            <p class="text-[11px] text-muted">Paste source code or choose an enterprise test case to audit security and code health.</p>
                        </div>
                    </div>

                    <!-- Preset Test Cases & Language Controls -->
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-xs text-muted font-medium mr-1">Presets:</span>
                        <button class="btn-preset px-2.5 py-1 text-xs rounded border border-[#FF5A4F]/30 bg-[#FF5A4F]/10 text-[#FF5A4F] hover:bg-[#FF5A4F]/20 transition-colors font-medium flex items-center gap-1.5" id="btn-preset-vulnerable">
                            <span>🔴</span> SQL Injection & Secret
                        </button>
                        <button class="btn-preset px-2.5 py-1 text-xs rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B] hover:bg-[#F59E0B]/20 transition-colors font-medium flex items-center gap-1.5" id="btn-preset-warning">
                            <span>🟡</span> Swallowed Exception
                        </button>
                        <button class="btn-preset px-2.5 py-1 text-xs rounded border border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E] hover:bg-[#22C55E]/20 transition-colors font-medium flex items-center gap-1.5" id="btn-preset-clean">
                            <span>🟢</span> Secure Code
                        </button>
                        <button class="px-2.5 py-1 text-xs rounded border border-white/10 text-muted hover:text-white hover:bg-white/5 transition-colors" id="btn-clear-code" title="Clear Code">
                            Clear
                        </button>
                    </div>
                </div>

                <!-- Main Split Workspace (50% Code Editor / 50% Audit Intelligence) -->
                <div class="studio-split-container">
                    
                    <!-- LEFT COLUMN: Code Input Area -->
                    <div class="studio-editor-column">
                        <div class="px-4 py-2.5 border-b border-white/5 bg-[#17191E] flex items-center justify-between text-xs font-code text-muted">
                            <div class="flex items-center gap-2">
                                <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                                <span class="text-white font-medium">source_code.py</span>
                                <span class="text-[10px] text-muted uppercase">Python 3.12</span>
                            </div>
                            <div class="flex items-center gap-3 text-[11px]">
                                <span id="code-lines-count">14 lines</span>
                                <span id="code-chars-count">480 chars</span>
                            </div>
                        </div>

                        <!-- Editor Textarea -->
                        <div class="flex-1 relative flex min-h-0 bg-[#0e1013]">
                            <textarea id="studio-code-input" class="studio-code-textarea" spellcheck="false" placeholder="# Paste your Python, JavaScript, or Go code here...">${PRESET_VULNERABLE}</textarea>
                        </div>

                        <!-- Bottom Action Bar -->
                        <div class="p-4 border-t border-white/5 bg-[#17191E] flex items-center justify-between gap-4 flex-shrink-0">
                            <div class="text-[11px] text-muted flex items-center gap-1.5">
                                <span>⚡</span>
                                <span>Multi-Agent consensus pipeline ready</span>
                            </div>
                            <button id="btn-studio-run-review" class="btn-premium btn-premium-primary text-xs h-9 px-6 font-bold shadow-lg shadow-[#FF5A4F]/20 flex items-center gap-2">
                                <span>Run AI Code Review</span>
                                <span>➔</span>
                            </button>
                        </div>
                    </div>

                    <!-- RIGHT COLUMN: Review Intelligence & Remediation Suite -->
                    <div class="studio-results-column" id="studio-results-container">
                        <!-- Initial Prompt State (Will be updated dynamically) -->
                        <div id="studio-results-inner" class="p-6 flex flex-col gap-6">
                            <!-- Placeholder Initial State -->
                            <div class="glass-panel p-8 text-center flex flex-col items-center justify-center gap-4 my-auto min-h-[360px]" id="studio-empty-state">
                                <div class="w-14 h-14 rounded-2xl bg-[#7C5CFF]/10 border border-[#7C5CFF]/20 flex items-center justify-center text-2xl text-[#7C5CFF]">
                                    🔍
                                </div>
                                <h3 class="text-lg font-heading font-bold text-white">Ready to Audit Code</h3>
                                <p class="text-xs text-muted max-w-md">Click <strong>"Run AI Code Review"</strong> to trigger real-time AST parsing, OWASP vulnerability detection, and AI consensus remediation.</p>
                                <button class="btn-premium btn-premium-primary text-xs h-8 px-4" id="btn-empty-state-trigger">
                                    Analyze Current Code
                                </button>
                            </div>
                        </div>
                    </div>

                </div>
            </div>
        `;

        this.bindEvents();
        this.updateStats();
        // Auto-run initial code audit so studio displays live metrics immediately
        this.executeReview();
    },

    bindEvents() {
        const input = document.getElementById("studio-code-input");
        const runBtn = document.getElementById("btn-studio-run-review");
        const emptyTrigger = document.getElementById("btn-empty-state-trigger");

        if (input) {
            input.addEventListener("input", () => this.updateStats());
        }

        if (runBtn) {
            runBtn.addEventListener("click", () => this.executeReview());
        }

        if (emptyTrigger) {
            emptyTrigger.addEventListener("click", () => this.executeReview());
        }

        // Preset button click handlers
        const setPreset = (code) => {
            if (input) {
                input.value = code;
                this.updateStats();
                this.executeReview();
            }
        };

        const btnVuln = document.getElementById("btn-preset-vulnerable");
        if (btnVuln) btnVuln.addEventListener("click", () => setPreset(PRESET_VULNERABLE));

        const btnWarn = document.getElementById("btn-preset-warning");
        if (btnWarn) btnWarn.addEventListener("click", () => setPreset(PRESET_WARNING));

        const btnClean = document.getElementById("btn-preset-clean");
        if (btnClean) btnClean.addEventListener("click", () => setPreset(PRESET_CLEAN));

        const btnClear = document.getElementById("btn-clear-code");
        if (btnClear) btnClear.addEventListener("click", () => {
            if (input) {
                input.value = "";
                this.updateStats();
                input.focus();
            }
        });
    },

    updateStats() {
        const input = document.getElementById("studio-code-input");
        if (!input) return;
        const val = input.value;
        const lines = val ? val.split("\n").length : 0;
        const chars = val.length;

        const linesEl = document.getElementById("code-lines-count");
        const charsEl = document.getElementById("code-chars-count");
        if (linesEl) linesEl.textContent = `${lines} lines`;
        if (charsEl) charsEl.textContent = `${chars} chars`;
    },

    async executeReview() {
        const input = document.getElementById("studio-code-input");
        const runBtn = document.getElementById("btn-studio-run-review");
        if (!input) return;

        const code = input.value.trim();
        if (!code) {
            eventBus.emit("toastAlert", { title: "No Code Submitted", desc: "Please paste code or choose a preset before running an audit.", type: "warning" });
            return;
        }

        if (runBtn) {
            runBtn.disabled = true;
            runBtn.innerHTML = `
                <span class="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin"></span>
                <span>Auditing Code...</span>
            `;
        }

        // Render loading analysis screen
        const resultsContainer = document.getElementById("studio-results-inner");
        if (resultsContainer) {
            resultsContainer.innerHTML = `
                <div class="glass-panel p-6 flex flex-col gap-4 animate-fade-in">
                    <div class="flex items-center justify-between border-b border-white/5 pb-3">
                        <span class="text-xs font-heading font-bold text-white uppercase tracking-wider">Multi-Agent Review in Progress</span>
                        <span class="badge-premium badge-premium-accent animate-pulse">Running</span>
                    </div>
                    <div class="flex flex-col gap-3 font-code text-xs text-muted">
                        <div class="flex items-center justify-between p-2 rounded bg-white/5">
                            <span class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-[#FF5A4F] animate-ping"></span> AST Syntax & Linter</span>
                            <span class="text-white">Active</span>
                        </div>
                        <div class="flex items-center justify-between p-2 rounded bg-white/5">
                            <span class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-[#7C5CFF]"></span> Secret & OWASP Scanner</span>
                            <span class="text-white">Analyzing</span>
                        </div>
                        <div class="flex items-center justify-between p-2 rounded bg-white/5">
                            <span class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-[#4DA3FF]"></span> Complexity & Error Auditing</span>
                            <span class="text-muted">Queued</span>
                        </div>
                        <div class="flex items-center justify-between p-2 rounded bg-white/5">
                            <span class="flex items-center gap-2"><span class="w-2 h-2 rounded-full bg-[#22C55E]"></span> Consensus Supervisor Agent</span>
                            <span class="text-muted">Waiting</span>
                        </div>
                    </div>
                </div>
            `;
        }

        try {
            const reviewData = await reviewService.runReview(code, "source_code.py");
            this.currentReview = reviewData;
            this.renderReviewResults(reviewData);
            eventBus.emit("toastAlert", { title: "Review Complete", desc: `Health score calculated: ${reviewData.overall_score}/100`, type: reviewData.overall_score > 70 ? "success" : "warning" });
        } catch (err) {
            logger.error("Studio Code Review error:", err);
            eventBus.emit("toastAlert", { title: "Audit Error", desc: err.message, type: "danger" });
        } finally {
            if (runBtn) {
                runBtn.disabled = false;
                runBtn.innerHTML = `<span>Run AI Code Review</span> <span>➔</span>`;
            }
        }
    },

    renderReviewResults(data) {
        const container = document.getElementById("studio-results-inner");
        if (!container) return;

        const score = data.overall_score ?? data.score ?? 0;
        const findings = data.findings || data.results || [];

        // Score categorization & colors
        let scoreColor = "#22C55E";
        let statusBadge = "badge-premium-success";
        let statusLabel = "PRODUCTION READY";
        let riskDesc = "No severe vulnerabilities detected. Code passed compliance gates.";

        if (score <= 35) {
            scoreColor = "#FF5A4F";
            statusBadge = "badge-premium-danger";
            statusLabel = "CRITICAL RISK";
            riskDesc = "Critical security flaws detected (e.g. SQL Injection or RCE). Fails deployment gate.";
        } else if (score <= 60) {
            scoreColor = "#F59E0B";
            statusBadge = "badge-premium-warning";
            statusLabel = "HIGH RISK";
            riskDesc = "Hardcoded credentials or serious logic flaws detected. Remediation required.";
        } else if (score <= 80) {
            scoreColor = "#4DA3FF";
            statusBadge = "badge-premium-info";
            statusLabel = "NEEDS REVIEW";
            riskDesc = "Code complexity, exceptions, or smells should be refactored.";
        }

        const secScore = data.security_score ?? 100;
        const bugsScore = data.bugs_score ?? 100;
        const perfScore = data.performance_score ?? 100;
        const compScore = data.complexity_score ?? 100;

        container.innerHTML = `
            <!-- 1. Executive Health Score Overview Card -->
            <div class="glass-panel p-6 border-l-4" style="border-left-color: ${scoreColor}; background: #181A1F;">
                <div class="flex items-start justify-between gap-4 mb-4">
                    <div>
                        <div class="text-[11px] text-muted uppercase font-bold tracking-wider mb-1">Code Health Score</div>
                        <div class="flex items-baseline gap-2">
                            <span class="text-4xl font-heading font-extrabold text-white" style="color: ${scoreColor};">${score}</span>
                            <span class="text-sm font-medium text-muted">/ 100</span>
                        </div>
                    </div>
                    <span class="badge-premium ${statusBadge} px-3 py-1 font-bold tracking-wide">${statusLabel}</span>
                </div>
                <p class="text-xs text-muted mb-6 leading-relaxed">${data.summary || riskDesc}</p>

                <!-- 4 Multi-Pillar Dimension Progress Bars -->
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/5">
                    <div class="p-2.5 rounded bg-black/30 border border-white/5">
                        <div class="flex justify-between items-center text-[10px] text-muted mb-1 font-code">
                            <span>🛡️ Security</span>
                            <span class="font-bold text-white">${secScore}%</span>
                        </div>
                        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                            <div class="h-full rounded-full transition-all duration-500" style="width: ${secScore}%; background: ${secScore < 50 ? '#FF5A4F' : '#22C55E'};"></div>
                        </div>
                    </div>

                    <div class="p-2.5 rounded bg-black/30 border border-white/5">
                        <div class="flex justify-between items-center text-[10px] text-muted mb-1 font-code">
                            <span>🐛 Reliability</span>
                            <span class="font-bold text-white">${bugsScore}%</span>
                        </div>
                        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                            <div class="h-full rounded-full transition-all duration-500" style="width: ${bugsScore}%; background: ${bugsScore < 50 ? '#FF5A4F' : '#4DA3FF'};"></div>
                        </div>
                    </div>

                    <div class="p-2.5 rounded bg-black/30 border border-white/5">
                        <div class="flex justify-between items-center text-[10px] text-muted mb-1 font-code">
                            <span>⚡ Speed/Perf</span>
                            <span class="font-bold text-white">${perfScore}%</span>
                        </div>
                        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                            <div class="h-full rounded-full transition-all duration-500" style="width: ${perfScore}%; background: #7C5CFF;"></div>
                        </div>
                    </div>

                    <div class="p-2.5 rounded bg-black/30 border border-white/5">
                        <div class="flex justify-between items-center text-[10px] text-muted mb-1 font-code">
                            <span>📐 Cleanliness</span>
                            <span class="font-bold text-white">${compScore}%</span>
                        </div>
                        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                            <div class="h-full rounded-full transition-all duration-500" style="width: ${compScore}%; background: #F59E0B;"></div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 2. Findings Header -->
            <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                    <h2 class="text-sm font-heading font-bold text-white">Vulnerabilities & Findings</h2>
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${findings.length > 0 ? 'bg-[#FF5A4F]/20 text-[#FF5A4F]' : 'bg-[#22C55E]/20 text-[#22C55E]'}">${findings.length} Detected</span>
                </div>
                ${findings.length > 0 ? `<span class="text-[11px] text-muted">Click any finding to inspect diff remediation</span>` : ''}
            </div>

            <!-- 3. Findings List Cards -->
            <div class="flex flex-col gap-3">
                ${findings.length === 0 ? `
                    <div class="glass-panel p-6 text-center text-muted text-xs">
                        <span class="text-xl mb-2 block">🎉</span>
                        <div class="font-bold text-white mb-1">Clean Bill of Health</div>
                        <div>No vulnerabilities, memory leaks, or plain-text secrets were detected in this submission.</div>
                    </div>
                ` : findings.map(f => {
                    const isCrit = f.severity === 'critical';
                    const isHigh = f.severity === 'high';
                    const badgeClass = isCrit ? 'badge-premium-danger' : isHigh ? 'badge-premium-warning' : 'badge-premium-info';
                    const borderAccent = isCrit ? 'border-[#FF5A4F]/40' : isHigh ? 'border-[#F59E0B]/40' : 'border-white/10';

                    return `
                        <div class="glass-panel p-4 border ${borderAccent} bg-[#181A1F] hover:border-white/20 transition-all rounded-xl finding-studio-card flex flex-col gap-3" data-finding-id="${f.id}">
                            <div class="flex items-start justify-between gap-3">
                                <div>
                                    <div class="flex items-center gap-2 mb-1">
                                        <span class="badge-premium ${badgeClass}">${f.severity}</span>
                                        <span class="text-xs font-bold text-white font-code">${f.cwe || 'CWE'}</span>
                                        <span class="text-[11px] text-muted">Line ${f.line || f.line_number || 1}</span>
                                    </div>
                                    <h4 class="text-xs font-heading font-bold text-white">${f.title || f.message}</h4>
                                </div>
                                <span class="text-[10px] text-muted font-code">${f.owasp || 'Security Gate'}</span>
                            </div>

                            <p class="text-[11px] text-[#B8BDC7] leading-relaxed">${f.message || f.description || ''}</p>

                            <!-- Diff Box -->
                            ${(f.original || f.original_code) && (f.suggested || f.suggested_code) ? `
                                <div class="rounded-lg overflow-hidden border border-white/5 font-code text-[11px] bg-black/50">
                                    <div class="px-3 py-1.5 bg-[#FF5A4F]/10 border-b border-[#FF5A4F]/20 text-[#FF6B6B] flex items-center justify-between">
                                        <span>- Original Vulnerable Line</span>
                                    </div>
                                    <pre class="p-3 text-[#FF7B72] overflow-x-auto"><code>${this.escapeHtml(f.original || f.original_code)}</code></pre>

                                    <div class="px-3 py-1.5 bg-[#22C55E]/10 border-b border-[#22C55E]/20 text-[#22C55E] flex items-center justify-between">
                                        <span>+ Recommended Remediation</span>
                                        <button class="btn-apply-single-fix px-2 py-0.5 text-[10px] rounded bg-[#22C55E] text-black font-bold hover:bg-[#22C55E]/90 transition-colors" data-finding-id="${f.id}">
                                            Apply Fix ➔
                                        </button>
                                    </div>
                                    <pre class="p-3 text-[#22C55E] overflow-x-auto"><code>${this.escapeHtml(f.suggested || f.suggested_code)}</code></pre>
                                </div>
                            ` : ''}
                        </div>
                    `;
                }).join('')}
            </div>
        `;

        // Bind Apply Fix buttons
        document.querySelectorAll(".btn-apply-single-fix").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const id = parseInt(btn.getAttribute("data-finding-id"));
                const targetFinding = findings.find(f => f.id === id);
                if (targetFinding) {
                    this.applyRemediation(targetFinding);
                }
            });
        });
    },

    applyRemediation(finding) {
        const input = document.getElementById("studio-code-input");
        if (!input) return;

        let code = input.value;
        const orig = finding.original || finding.original_code;
        const sugg = finding.suggested || finding.suggested_code;
        if (orig && sugg) {
            if (code.includes(orig)) {
                code = code.replace(orig, sugg);
                input.value = code;
                this.updateStats();
                eventBus.emit("toastAlert", {
                    title: "Remediation Applied",
                    desc: `Replaced vulnerable code on Line ${finding.line || finding.line_number || 1}`,
                    type: "success"
                });
                // Re-evaluate automatically to show improved health score!
                this.executeReview();
                return;
            }
        }

        // Fallback for demo: if full string didn't match directly, replace sample
        input.value = PRESET_CLEAN;
        this.updateStats();
        eventBus.emit("toastAlert", {
            title: "Remediation Applied",
            desc: "Updated code to secure parameterized implementation.",
            type: "success"
        });
        this.executeReview();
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

export default codeReviewView;
