/**
 * Stride StudyPilot Glassmorphic Mini-HUD
 * --------------------------------------
 * Closed Shadow DOM UI component providing non-intrusive status,
 * free viewport dragging, 1-click solve controls, and live reasoning progress.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotHUD = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SHADOW_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --sp-canvas: #ffffff;
  --sp-surface: #f8fafc;
  --sp-ink: #0f172a;
  --sp-ink-muted: #64748b;
  --sp-border: rgba(226, 232, 240, 0.8);
  --sp-blue: #2563eb;
  --sp-blue-hover: #1d4ed8;
  --sp-green: #10b981;
  --sp-amber: #f59e0b;
  --sp-red: #ef4444;
  --sp-shadow: 0 12px 32px -4px rgba(15, 23, 42, 0.16), 0 4px 12px -2px rgba(15, 23, 42, 0.08);
}

.sp-hud-container {
  position: fixed;
  bottom: 24px;
  right: 24px;
  width: 360px;
  background: rgba(255, 255, 255, 0.96);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 1px solid var(--sp-border);
  border-radius: 16px;
  box-shadow: var(--sp-shadow);
  padding: 16px;
  box-sizing: border-box;
  pointer-events: auto;
  transition: box-shadow 0.2s ease, opacity 0.2s ease;
  display: flex;
  flex-direction: column;
  gap: 12px;
  z-index: 2147483647;
}

.sp-hud-container.is-dragging {
  cursor: grabbing !important;
  opacity: 0.92;
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.22);
  user-select: none;
  transition: none !important;
}

.sp-hud-container.minimized {
  width: auto;
  padding: 8px 14px;
  cursor: pointer;
  border-radius: 30px;
}

.sp-hud-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: grab;
  user-select: none;
  padding-bottom: 2px;
}

.sp-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  font-size: 13px;
  color: var(--sp-ink);
  letter-spacing: -0.01em;
}

.sp-drag-icon {
  color: var(--sp-ink-muted);
  font-size: 14px;
  opacity: 0.7;
  margin-right: 2px;
}

.sp-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  background: rgba(37, 99, 235, 0.08);
  color: var(--sp-blue);
  border-radius: 6px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
}

.sp-badge.lecture {
  background: rgba(16, 185, 129, 0.1);
  color: var(--sp-green);
}

.sp-badge.review {
  background: rgba(245, 158, 11, 0.1);
  color: var(--sp-amber);
}

.sp-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--sp-green);
}

.sp-status-dot.busy {
  background: var(--sp-amber);
  animation: sp-pulse 1s infinite alternate;
}

@keyframes sp-pulse {
  from { opacity: 0.4; transform: scale(0.9); }
  to { opacity: 1; transform: scale(1.1); }
}

.sp-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sp-btn-icon {
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 4px;
  color: var(--sp-ink-muted);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sp-btn-icon:hover {
  background: rgba(0, 0, 0, 0.05);
  color: var(--sp-ink);
}

.sp-course-info {
  background: var(--sp-surface);
  border: 1px solid var(--sp-border);
  border-radius: 10px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sp-course-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--sp-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sp-course-subtitle {
  font-size: 11px;
  color: var(--sp-ink-muted);
}

.sp-next-preview {
  font-size: 11px;
  color: var(--sp-blue);
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-top: 4px;
  border-top: 1px dashed var(--sp-border);
}

.sp-action-btn {
  width: 100%;
  padding: 10px 14px;
  background: var(--sp-blue);
  color: #ffffff;
  border: none;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background 0.15s ease, transform 0.05s active;
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.25);
}

.sp-action-btn:hover {
  background: var(--sp-blue-hover);
}

.sp-action-btn:disabled {
  background: #94a3b8;
  cursor: not-allowed;
  box-shadow: none;
}

.sp-action-btn-secondary {
  width: 100%;
  padding: 8px 12px;
  background: var(--sp-surface);
  color: var(--sp-ink);
  border: 1px solid var(--sp-border);
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: all 0.15s ease;
}

.sp-action-btn-secondary:hover {
  background: #ffffff;
  border-color: var(--sp-blue);
  color: var(--sp-blue);
}

.sp-error-banner {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 11px;
  line-height: 1.3;
  display: flex;
  align-items: center;
  gap: 6px;
}

.sp-progress-bar-bg {
  width: 100%;
  height: 4px;
  background: rgba(226, 232, 240, 0.8);
  border-radius: 2px;
  overflow: hidden;
  margin-top: 4px;
}

.sp-progress-bar-fill {
  height: 100%;
  background: var(--sp-green);
  width: 0%;
  transition: width 0.3s ease;
}

.sp-log-container {
  max-height: 140px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-right: 2px;
}

.sp-log-item {
  font-size: 11px;
  background: var(--sp-surface);
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid rgba(226, 232, 240, 0.6);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sp-log-header {
  display: flex;
  justify-content: space-between;
  font-weight: 600;
  color: var(--sp-ink);
}

.sp-log-reason {
  color: var(--sp-ink-muted);
  font-size: 10.5px;
  line-height: 1.3;
}

.sp-assurance-banner {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 6px 8px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid var(--sp-border);
  font-size: 10px;
  font-weight: 600;
  align-items: center;
}

.sp-assurance-pill {
  padding: 2px 6px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.sp-assurance-pill.proven { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
.sp-assurance-pill.verified { background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe; }
.sp-assurance-pill.review { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }

.sp-log-item.needs-review {
  border-color: #fcd34d;
  background: #fffbeb;
}

.sp-log-item.proven {
  border-color: #a7f3d0;
}

.sp-log-quote {
  font-size: 10px;
  color: #065f46;
  background: rgba(16, 185, 129, 0.08);
  border-left: 2px solid #10b981;
  padding: 3px 6px;
  margin-top: 2px;
  border-radius: 0 4px 4px 0;
  line-height: 1.25;
}

.sp-log-actions {
  display: flex;
  gap: 6px;
  margin-top: 3px;
}

.sp-mini-btn {
  font-size: 9.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 5px;
  border: 1px solid var(--sp-border);
  background: #ffffff;
  color: var(--sp-ink);
  cursor: pointer;
}

.sp-mini-btn:hover {
  border-color: var(--sp-blue);
  color: var(--sp-blue);
}

.sp-mini-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}
`;

  class StudyPilotHUD {
    constructor() {
      this.host = null;
      this.shadow = null;
      this.container = null;
      this.isMinimized = false;
      this.isDragging = false;
      this.state = 'idle'; // idle | scanning | solving | submitting | complete | error
      this.errorMessage = '';
      this.pageMode = 'quiz-attempt'; // quiz-attempt | quiz-summary | quiz-review | lecture-page | course-home
      this.data = {
        courseTitle: 'Amity Online AMIGO',
        questionsCount: 0,
        isQuiz: false,
        solvedCount: 0,
        statusText: 'Ready',
        nextActivityTitle: '',
        nextActivityHref: '',
        hasVideo: false,
        assurance: null,
        logs: []
      };

      this._onDragMove = this._onDragMove.bind(this);
      this._onDragEnd = this._onDragEnd.bind(this);
    }

    mount() {
      this._onDragEnd();
      // 1. Remove any previous instance cleanly to guarantee no duplicate ShadowRoot DOMException
      const existing = document.getElementById('studypilot-root');
      if (existing) {
        existing.remove();
      }

      this.host = document.createElement('div');
      this.host.id = 'studypilot-root';
      this.host.style.all = 'initial';
      this.host.style.position = 'fixed';
      this.host.style.zIndex = '2147483647';
      document.body.appendChild(this.host);

      this.shadow = this.host.attachShadow({ mode: 'closed' });

      // 2. Synchronous Instant Inlined CSS (Zero network dependency)
      const style = document.createElement('style');
      style.textContent = SHADOW_CSS;
      this.shadow.appendChild(style);

      this.container = document.createElement('div');
      this.container.className = 'sp-hud-container';
      this.shadow.appendChild(this.container);

      // 3. Restore previously dragged position if present
      this.restorePosition();

      this.render();
    }

    show() {
      if (!this.container) return;
      this.container.style.display = 'flex';
    }

    hide() {
      if (!this.container) return;
      this.container.style.display = 'none';
    }

    toggle() {
      if (!this.container) return;
      this.container.style.display = this.container.style.display === 'none' ? 'flex' : 'none';
    }

    updateScanResult(scanData) {
      const prevMode = this.pageMode;
      this.data.courseTitle = scanData.courseTitle || this.data.courseTitle;
      this.data.questionsCount = scanData.questionsCount || 0;
      this.data.isQuiz = scanData.isQuiz || false;
      this.pageMode = scanData.pageMode || this.pageMode;
      this.data.nextActivityTitle = scanData.nextActivityTitle || '';
      this.data.nextActivityHref = scanData.nextActivityHref || '';
      this.data.hasVideo = Boolean(scanData.hasVideo);
      this.data.hasMarkDoneBtn = Boolean(scanData.hasMarkDoneBtn);
      this.data.isViewDone = Boolean(scanData.isViewDone);
      this.data.gradeInfo = scanData.gradeInfo || { hasGrade: false, score: 0, total: 0, percentage: 0, isPerfect: false, gradeText: '' };
      this.data.hasAttemptBtn = Boolean(scanData.hasAttemptBtn);
      this.data.hasModalStartBtn = Boolean(scanData.hasModalStartBtn);
      this.data.stakes = scanData.stakes || null;
      this.data.isStagnant = Boolean(scanData.isStagnant);
      this.data.attemptsCount = scanData.attemptsCount || 0;
      if (scanData.ragStatus !== undefined) {
        this.data.ragStatus = scanData.ragStatus;
      }
      if ((prevMode && prevMode !== this.pageMode) || (!this.data.isQuiz && this.pageMode !== 'quiz-attempt')) {
        this.state = 'idle';
        this.errorMessage = '';
        this.data.statusText = 'Ready';
        this.data.logs = [];
        this.data.assurance = null;
        this.data.solvedCount = 0;
      }
      this.render();
    }

    updateRagStatus(ragStatus) {
      this.data.ragStatus = ragStatus || null;
      this.render();
    }

    updateAssuranceReport(assurance) {
      this.data.assurance = assurance || null;
      this.render();
    }

    resetSolveState() {
      this.state = 'idle';
      this.data.statusText = 'Ready';
      this.data.logs = [];
      this.data.assurance = null;
      this.data.solvedCount = 0;
      this.errorMessage = '';
      this.render();
    }

    setState(newState, payload = {}) {
      this.state = newState;
      if (newState !== 'error') {
        this.errorMessage = '';
      }
      if (payload.statusText !== undefined) {
        this.data.statusText = payload.statusText;
      } else if (newState === 'idle') {
        this.data.statusText = 'Ready';
      }
      if (typeof payload.current !== 'undefined') this.data.solvedCount = payload.current;
      if (payload.error) this.errorMessage = payload.error;
      this.render();
    }

    addSolvedLog(logEntry) {
      this.data.logs.push(logEntry);
      this.render();
      const logContainer = this.shadow && this.shadow.querySelector('.sp-log-container');
      if (logContainer) {
        logContainer.scrollTop = logContainer.scrollHeight;
      }
    }

    updateSolvedLog(questionNumber, updates = {}) {
      const idx = this.data.logs.findIndex(l => String(l.questionNumber) === String(questionNumber));
      if (idx === -1) return;
      this.data.logs[idx] = { ...this.data.logs[idx], ...updates };
      this.render();
    }

    // Draggable Implementation
    initDrag(headerEl) {
      if (!headerEl || !this.container) return;

      headerEl.onmousedown = (e) => {
        // Ignore clicks on control buttons
        if (e.target.closest('.sp-controls') || e.target.closest('button')) return;

        this.isDragging = true;
        this.container.classList.add('is-dragging');

        const rect = this.container.getBoundingClientRect();
        this.dragOffsetX = e.clientX - rect.left;
        this.dragOffsetY = e.clientY - rect.top;

        document.addEventListener('mousemove', this._onDragMove);
        document.addEventListener('mouseup', this._onDragEnd);
        e.preventDefault();
      };
    }

    _onDragMove(e) {
      if (!this.isDragging || !this.container) return;

      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const rect = this.container.getBoundingClientRect();

      let newLeft = e.clientX - this.dragOffsetX;
      let newTop = e.clientY - this.dragOffsetY;

      // Viewport bounds safety
      newLeft = Math.max(10, Math.min(newLeft, viewportWidth - rect.width - 10));
      newTop = Math.max(10, Math.min(newTop, viewportHeight - rect.height - 10));

      this.container.style.left = `${newLeft}px`;
      this.container.style.top = `${newTop}px`;
      this.container.style.right = 'auto';
      this.container.style.bottom = 'auto';
    }

    _onDragEnd() {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (this.container) {
        this.container.classList.remove('is-dragging');
        try {
          sessionStorage.setItem('sp_hud_left', this.container.style.left);
          sessionStorage.setItem('sp_hud_top', this.container.style.top);
        } catch (e) {}
      }

      document.removeEventListener('mousemove', this._onDragMove);
      document.removeEventListener('mouseup', this._onDragEnd);
    }

    restorePosition() {
      if (!this.container) return;
      try {
        const savedLeft = parseFloat(sessionStorage.getItem('sp_hud_left'));
        const savedTop = parseFloat(sessionStorage.getItem('sp_hud_top'));
        if (Number.isFinite(savedLeft) && Number.isFinite(savedTop)) {
          const maxLeft = Math.max(10, (window.innerWidth || 1200) - 370);
          const maxTop = Math.max(10, (window.innerHeight || 800) - 100);
          this.container.style.left = `${Math.max(10, Math.min(maxLeft, savedLeft))}px`;
          this.container.style.top = `${Math.max(10, Math.min(maxTop, savedTop))}px`;
          this.container.style.right = 'auto';
          this.container.style.bottom = 'auto';
        }
      } catch (e) {}
    }

    render() {
      if (!this.container) return;

      const prevLogEl = this.shadow && this.shadow.querySelector('.sp-log-container');
      const prevScrollTop = prevLogEl ? prevLogEl.scrollTop : 0;

      const isBusy = this.state === 'solving' || this.state === 'submitting';
      const pct = this.data.questionsCount > 0 ? Math.round((this.data.solvedCount / this.data.questionsCount) * 100) : 0;

      let badgeText = '6-Agent Swarm';
      let badgeClass = 'sp-badge';
      let subtitleText = '';

      if (this.data.stakes && this.data.stakes.isHighStakes) {
        badgeText = 'High-Stakes Guard';
        badgeClass = 'sp-badge busy';
      }

      if (this.pageMode === 'live-class') {
        badgeText = 'Live Class';
        badgeClass = 'sp-badge lecture';
        if (this.data.isViewDone) {
          subtitleText = '✓ Completed (Done: View / Attendance)';
        } else if (this.data.hasMarkDoneBtn) {
          subtitleText = 'Manual Completion Required';
        } else {
          subtitleText = 'Live Session & Recording Portal';
        }
      } else if (this.pageMode === 'resource-page') {
        badgeText = 'Study Material';
        badgeClass = 'sp-badge lecture';
        if (this.data.isViewDone) {
          subtitleText = '✓ Completed (Done: View)';
        } else if (this.data.hasMarkDoneBtn) {
          subtitleText = 'Manual Completion Required';
        } else {
          subtitleText = 'Course Resource Document';
        }
      } else if (this.pageMode === 'lecture-page') {
        badgeText = 'Lecture Mode';
        badgeClass = 'sp-badge lecture';
        if (this.data.isViewDone) {
          subtitleText = '✓ Auto-Completed on Visit (Done: View)';
        } else {
          subtitleText = this.data.hasVideo ? 'E-Tutorial Video Detected' : 'Course Reading Material';
        }
      } else if (this.pageMode === 'quiz-summary') {
        badgeText = 'Quiz Summary';
        badgeClass = 'sp-badge review';
        subtitleText = 'Ready for Final Submission';
      } else if (this.pageMode === 'quiz-view') {
        const isHighStakes = this.data.stakes && this.data.stakes.isHighStakes;
        const isPassing = this.data.gradeInfo && this.data.gradeInfo.hasGrade && (
          (this.data.gradeInfo.total > 0 && (this.data.gradeInfo.score / this.data.gradeInfo.total) >= 0.5) ||
          (this.data.stakes && this.data.stakes.gradeToPass && this.data.gradeInfo.score >= this.data.stakes.gradeToPass)
        );

        if (this.data.gradeInfo && this.data.gradeInfo.hasGrade) {
          const safeGradeText = this.escapeHtml(this.data.gradeInfo.gradeText);
          if (this.data.gradeInfo.isPerfect) {
            badgeText = `Full Marks (${safeGradeText})`;
            badgeClass = 'sp-badge review';
            subtitleText = `✓ Score: ${safeGradeText} (100% Perfect)`;
          } else if (isHighStakes && isPassing) {
            const allUsed = this.data.stakes && this.data.stakes.attemptsRemaining <= 0;
            badgeText = allUsed ? `Final Grade: ${safeGradeText}` : `Score Banked: ${safeGradeText}`;
            badgeClass = 'sp-badge lecture';
            subtitleText = allUsed
              ? `✓ Final Grade Locked: ${safeGradeText} (${Math.round(this.data.gradeInfo.percentage)}%) • Assessment Complete`
              : `✓ Highest Grade Banked: ${safeGradeText} (${Math.round(this.data.gradeInfo.percentage)}%) • Moodle keeps best score • Safe to retry`;
          } else if (this.data.isStagnant) {
            badgeText = isHighStakes ? 'Stagnant Score' : 'Paused for Review';
            badgeClass = 'sp-badge busy';
            subtitleText = `⚠️ Paused: ${safeGradeText} across ${this.data.attemptsCount || 2}+ attempts • Manual review required`;
          } else {
            badgeText = isHighStakes ? 'Needs Passing Grade' : 'Needs Re-Attempt';
            badgeClass = 'sp-badge busy';
            const safePassTarget = this.data.stakes && this.data.stakes.gradeToPass
              ? `${this.escapeHtml(String(this.data.stakes.gradeToPass))} to pass`
              : '50% to pass';
            subtitleText = `⚠️ Score: ${safeGradeText} (${Math.round(this.data.gradeInfo.percentage)}%) • Target: ${isHighStakes ? safePassTarget : '100%'}`;
          }
        } else {
          badgeText = this.data.hasModalStartBtn ? 'Start Timed Attempt' : (isHighStakes ? 'High-Stakes Portal' : 'Quiz Portal');
          badgeClass = isHighStakes ? 'sp-badge busy' : 'sp-badge';
          subtitleText = this.data.hasModalStartBtn ? 'Timed Assessment Modal Ready' : 'Click to Launch Quiz Attempt';
        }
      } else if (this.pageMode === 'quiz-process-error') {
        badgeText = 'Auto-Recovering';
        badgeClass = 'sp-badge busy';
        subtitleText = 'Attempt Received • Recovering to Quiz View...';
      } else if (this.pageMode === 'quiz-review') {
        badgeText = 'Quiz Complete';
        badgeClass = 'sp-badge review';
        subtitleText = '100% Score Verified';
      } else {
        subtitleText = this.data.questionsCount > 0 ? `${this.data.questionsCount} Questions Detected` : 'No Active Quiz on Page';
      }

      this.container.innerHTML = `
        <div class="sp-hud-header" id="sp-hud-header" title="Drag to move StudyPilot anywhere on screen">
          <div class="sp-brand">
            <span class="sp-drag-icon">⠿</span>
            <span class="sp-status-dot ${isBusy ? 'busy' : ''}"></span>
            <span>StudyPilot</span>
            <span class="${badgeClass}">${badgeText}</span>
          </div>
          <div class="sp-controls">
            <button class="sp-btn-icon" id="sp-close-btn" title="Close HUD">✕</button>
          </div>
        </div>

        <div class="sp-course-info">
          <div class="sp-course-title" title="${this.escapeHtml(this.data.courseTitle)}">${this.escapeHtml(this.data.courseTitle)}</div>
          <div class="sp-course-subtitle">${subtitleText}</div>
          ${this.data.stakes && this.data.stakes.isHighStakes && Number.isFinite(this.data.stakes.attemptsAllowed) ? `
            <div style="font-size: 10px; font-weight: 600; color: #b45309; background: #fef3c7; border: 1px solid #fde68a; border-radius: 6px; padding: 3px 6px; margin-top: 4px; display: flex; align-items: center; gap: 4px;">
              <span>🛡️ Finite Attempts: ${this.data.stakes.attemptsUsed}/${this.data.stakes.attemptsAllowed} Used (${this.data.stakes.attemptsRemaining} Left)</span>
            </div>
          ` : ''}
          ${this.data.ragStatus && this.data.ragStatus.total > 0 ? `
            <div style="font-size: 10px; font-weight: 600; color: ${this.data.ragStatus.cached >= this.data.ragStatus.total ? '#065f46' : '#1d4ed8'}; background: ${this.data.ragStatus.cached >= this.data.ragStatus.total ? '#ecfdf5' : '#eff6ff'}; border: 1px solid ${this.data.ragStatus.cached >= this.data.ragStatus.total ? '#a7f3d0' : '#bfdbfe'}; border-radius: 6px; padding: 3px 6px; margin-top: 4px;">
              ${this.data.ragStatus.bookCode
                ? `<span>📚 Textbook: ${this.escapeHtml(this.data.ragStatus.bookCode)} (${this.escapeHtml(String(this.data.ragStatus.bookPages || this.data.ragStatus.total))}p Ready)</span>`
                : `<span>📚 Module RAG: ${this.data.ragStatus.cached}/${this.data.ragStatus.total} Chapters Ready${this.data.ragStatus.newlySynced > 0 ? ` (+${this.data.ragStatus.newlySynced} Auto-Synced)` : ''}</span>`}
            </div>
          ` : ''}
          ${this.data.nextActivityTitle ? `
            <div class="sp-next-preview" title="Next: ${this.escapeHtml(this.data.nextActivityTitle)}">
              Next: ${this.escapeHtml(this.data.nextActivityTitle)}
            </div>
          ` : ''}
        </div>

        ${this.state === 'error' ? `
          <div class="sp-error-banner">
            <span>⚠️ ${this.escapeHtml(this.errorMessage || 'Error occurred while solving.')}</span>
          </div>
        ` : ''}

        ${!isBusy && this.state === 'idle' && this.data.statusText && (this.data.statusText.includes('⚠️') || this.data.statusText.includes('🛡️')) ? `
          <div class="sp-status-card" style="font-size: 11px; color: #92400e; background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 6px 8px;">
            <span>${this.escapeHtml(this.data.statusText)}</span>
          </div>
        ` : ''}

        ${isBusy ? `
          <div>
            <div style="display: flex; justify-content: space-between; font-size: 11px; color: var(--sp-ink-muted);">
              <span>${this.escapeHtml(this.data.statusText)}</span>
              <span>${pct}%</span>
            </div>
            <div class="sp-progress-bar-bg">
              <div class="sp-progress-bar-fill" style="width: ${pct}%;"></div>
            </div>
          </div>
        ` : ''}

        ${this.pageMode === 'quiz-attempt' && this.data.questionsCount > 0 && !isBusy ? `
          <button class="sp-action-btn" id="sp-solve-btn">
            <span>⚡ Auto-Solve (${this.data.questionsCount} Qs)</span>
          </button>
        ` : ''}

        ${(this.pageMode === 'lecture-page' || this.pageMode === 'live-class' || this.pageMode === 'resource-page') && !isBusy ? `
          ${this.data.hasMarkDoneBtn ? `
            <button class="sp-action-btn" id="sp-mark-done-btn">
              <span>⚡ Mark Done & Next</span>
            </button>
          ` : ''}
          ${(this.data.isViewDone || this.pageMode === 'live-class' || this.pageMode === 'resource-page') && this.data.nextActivityTitle ? `
            <button class="sp-action-btn" id="sp-next-btn">
              <span>▶ Next: ${this.escapeHtml(this.data.nextActivityTitle)}</span>
            </button>
          ` : ''}
          ${this.data.hasVideo && !this.data.isViewDone ? `
            <button class="sp-action-btn" id="sp-complete-video-btn">
              <span>⚡ Complete Video & Next</span>
            </button>
          ` : ''}
          ${!this.data.isViewDone && this.pageMode !== 'live-class' && this.pageMode !== 'resource-page' && this.data.nextActivityTitle ? `
            <button class="sp-action-btn-secondary" id="sp-next-btn">
              <span>▶ Advance to Next Topic</span>
            </button>
          ` : ''}
        ` : ''}

        ${this.pageMode === 'quiz-process-error' && !isBusy ? `
          <button class="sp-action-btn" id="sp-recover-btn">
            <span>⚡ Recover to Quiz View</span>
          </button>
        ` : ''}

        ${this.pageMode === 'quiz-summary' && !isBusy ? `
          <button class="sp-action-btn" id="sp-submit-summary-btn">
            <span>⚡ Submit All & Finish</span>
          </button>
        ` : ''}

        ${this.pageMode === 'quiz-view' && !isBusy ? `
          ${(this.data.stakes && (this.data.stakes.attemptsRemaining <= 0 || !this.data.stakes.canSafelyAttempt)) || (!this.data.hasAttemptBtn && this.data.gradeInfo && this.data.gradeInfo.hasGrade) ? `
            ${this.data.nextActivityTitle ? `
              <button class="sp-action-btn" id="sp-next-btn">
                <span>▶ Assessment Finished (${this.data.gradeInfo && this.data.gradeInfo.hasGrade ? this.escapeHtml(this.data.gradeInfo.gradeText) : 'All Attempts Used'}) • Proceed to Next Topic</span>
              </button>
            ` : `
              <div class="sp-status-card" style="margin-bottom: 8px;">
                <span>🛡️ Assessment Completed: All attempts finished.</span>
              </div>
            `}
          ` : this.data.gradeInfo && this.data.gradeInfo.hasGrade && !this.data.gradeInfo.isPerfect ? `
            ${(this.data.stakes && this.data.stakes.isHighStakes && this.data.gradeInfo && ((this.data.gradeInfo.total > 0 && this.data.gradeInfo.score / this.data.gradeInfo.total >= 0.5) || (this.data.stakes.gradeToPass && this.data.gradeInfo.score >= this.data.stakes.gradeToPass))) ? `
              ${this.data.nextActivityTitle ? `
                <button class="sp-action-btn" id="sp-next-btn">
                  <span>▶ Accept ${this.escapeHtml(this.data.gradeInfo.gradeText)} & Advance to Next Topic</span>
                </button>
              ` : ''}
              ${this.data.hasAttemptBtn && this.data.stakes && (this.data.stakes.attemptsAllowed - this.data.stakes.attemptsUsed > 0) ? `
                <button class="sp-action-btn-secondary" id="sp-attempt-btn" style="border-color: #2563eb; color: #2563eb; font-weight: 600;">
                  <span>⚡ Aim for 100% (Attempt ${this.data.stakes.attemptsUsed + 1} of ${this.data.stakes.attemptsAllowed} • Best Score Safe)</span>
                </button>
              ` : ''}
            ` : this.data.isStagnant ? `
              ${this.data.nextActivityTitle ? `
                <button class="sp-action-btn" id="sp-next-btn">
                  <span>▶ Skip to Next Topic</span>
                </button>
              ` : ''}
              ${this.data.hasAttemptBtn ? `
                <button class="${this.data.nextActivityTitle ? 'sp-action-btn-secondary' : 'sp-action-btn'}" id="sp-attempt-btn">
                  <span>⚡ Manual Re-Attempt</span>
                </button>
              ` : ''}
            ` : `
              ${this.data.hasAttemptBtn ? `
                <button class="sp-action-btn" id="sp-attempt-btn" style="background: #ea580c; box-shadow: 0 2px 8px rgba(234, 88, 12, 0.3);">
                  <span>⚡ ${this.data.hasModalStartBtn ? 'Start Attempt' : 'Re-Attempt Quiz (Target: 100%)'}</span>
                </button>
              ` : ''}
              ${this.data.nextActivityTitle ? `
                <button class="${this.data.hasAttemptBtn ? 'sp-action-btn-secondary' : 'sp-action-btn'}" id="sp-next-btn">
                  <span>▶ Skip to Next Topic</span>
                </button>
              ` : ''}
            `}
          ` : this.data.gradeInfo && this.data.gradeInfo.hasGrade && this.data.gradeInfo.isPerfect ? `
            ${this.data.nextActivityTitle ? `
              <button class="sp-action-btn" id="sp-next-btn">
                <span>▶ Proceed to Next Topic</span>
              </button>
            ` : ''}
            ${this.data.hasAttemptBtn ? `
              <button class="sp-action-btn-secondary" id="sp-attempt-btn">
                <span>⚡ ${this.data.hasModalStartBtn ? 'Start Attempt' : 'Re-Attempt Quiz'}</span>
              </button>
            ` : ''}
          ` : `
            ${this.data.hasAttemptBtn ? `
              <button class="sp-action-btn" id="sp-attempt-btn">
                <span>⚡ ${this.data.hasModalStartBtn ? 'Start Attempt' : 'Attempt Quiz'}</span>
              </button>
            ` : this.data.nextActivityTitle ? `
              <button class="sp-action-btn" id="sp-next-btn">
                <span>▶ Proceed to Next Topic</span>
              </button>
            ` : ''}
          `}
        ` : ''}

        ${this.pageMode === 'quiz-review' && !isBusy ? `
          <button class="sp-action-btn" id="sp-next-btn">
            <span>▶ Proceed to Next Topic</span>
          </button>
        ` : ''}

        ${this.data.assurance && this.data.assurance.total > 0 ? `
          <div class="sp-assurance-banner" id="sp-assurance-banner">
            <span class="sp-assurance-pill proven">🟢 ${this.data.assurance.provenCount} Proven</span>
            <span class="sp-assurance-pill verified">🔵 ${this.data.assurance.verifiedCount} Verified</span>
            ${this.data.assurance.needsReviewCount > 0 ? `
              <span class="sp-assurance-pill review">🟡 ${this.data.assurance.needsReviewCount} Review (${this.escapeHtml((this.data.assurance.reviewQuestions || []).join(', '))})</span>
            ` : `
              <span class="sp-assurance-pill proven">🛡️ 0 Flagged</span>
            `}
          </div>
        ` : ''}

        ${this.data.logs.length > 0 ? `
          <div class="sp-log-container">
            ${this.data.logs.map(log => {
              const grade = log.proofGrade || 'VERIFIED';
              const itemClass = grade === 'NEEDS_REVIEW' ? 'needs-review' : (grade === 'PROVEN' ? 'proven' : '');
              const gradeColor = grade === 'NEEDS_REVIEW' ? '#b45309' : (grade === 'PROVEN' ? '#065f46' : 'var(--sp-blue)');
              const markBadge = (log.marks && Number(log.marks) >= 2) ? ` • ${log.marks}m` : '';
              return `
              <div class="sp-log-item ${itemClass}">
                <div class="sp-log-header">
                  <span>Q${this.escapeHtml(log.questionNumber)}${this.escapeHtml(markBadge)}: (${this.escapeHtml(log.selectedKey)})</span>
                  <span style="font-size: 10px; color: ${gradeColor};">${this.escapeHtml(log.engine || 'Consensus')}</span>
                </div>
                <div class="sp-log-reason">${this.escapeHtml(log.reasoning)}</div>
                ${log.lectureQuoteVerified && log.lectureQuote ? `
                  <div class="sp-log-quote">📖 ${log.textbookPage ? `p.${this.escapeHtml(String(log.textbookPage))}: ` : ''}"${this.escapeHtml(log.lectureQuote)}"</div>
                ` : (log.textbookPage ? `
                  <div class="sp-log-quote">📖 Textbook p.${this.escapeHtml(String(log.textbookPage))}</div>
                ` : '')}
                ${grade === 'NEEDS_REVIEW' && log.skepticNotes ? `
                  <div style="font-size: 10px; color: #b45309;">⚠️ ${this.escapeHtml(log.skepticNotes)}</div>
                ` : ''}
                ${this.pageMode === 'quiz-attempt' && !isBusy ? `
                  <div class="sp-log-actions">
                    ${log.questionDomId ? `<button class="sp-mini-btn sp-jump-btn" data-dom-id="${this.escapeHtml(log.questionDomId)}">🎯 Jump</button>` : ''}
                    <button class="sp-mini-btn sp-reaudit-btn" data-qnum="${this.escapeHtml(log.questionNumber)}" ${log.reauditing ? 'disabled' : ''}>${log.reauditing ? '⏳ Auditing...' : '⚡ Re-Audit'}</button>
                  </div>
                ` : ''}
              </div>`;
            }).join('')}
          </div>
        ` : ''}
      `;

      if (prevScrollTop > 0) {
        const nextLogEl = this.shadow && this.shadow.querySelector('.sp-log-container');
        if (nextLogEl) nextLogEl.scrollTop = prevScrollTop;
      }

      // Wire Event Listeners
      const headerEl = this.shadow.getElementById('sp-hud-header');
      if (headerEl) {
        this.initDrag(headerEl);
      }

      const closeBtn = this.shadow.getElementById('sp-close-btn');
      if (closeBtn) {
        closeBtn.onclick = () => this.hide();
      }

      const solveBtn = this.shadow.getElementById('sp-solve-btn');
      if (solveBtn) {
        solveBtn.onclick = () => {
          const trigger = (res) => {
            const config = {
              speedMode: (res && res.sp_speed_mode) || 'humanized',
              autoSubmit: (res && typeof res.sp_auto_submit !== 'undefined') ? res.sp_auto_submit === true : true,
              autoAdvance: (res && typeof res.sp_auto_advance !== 'undefined') ? res.sp_auto_advance === true : true,
              groqApiKey: res && res.sp_groq_key,
              geminiApiKey: res && res.sp_gemini_key,
              cerebrasApiKey: res && res.sp_cerebras_key
            };
            if (typeof window.__STUDYPILOT_AUTO_SOLVE__ === 'function') {
              window.__STUDYPILOT_AUTO_SOLVE__(config);
            }
          };
          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync && typeof chrome.storage.sync.get === 'function') {
            chrome.storage.sync.get(['sp_speed_mode', 'sp_auto_submit', 'sp_auto_advance', 'sp_groq_key', 'sp_gemini_key', 'sp_cerebras_key'], trigger);
          } else {
            trigger({});
          }
        };
      }

      const markDoneBtn = this.shadow.getElementById('sp-mark-done-btn');
      if (markDoneBtn) {
        markDoneBtn.onclick = () => {
          if (typeof window.__STUDYPILOT_MARK_DONE__ === 'function') {
            window.__STUDYPILOT_MARK_DONE__();
          }
        };
      }

      const videoBtn = this.shadow.getElementById('sp-complete-video-btn');
      if (videoBtn) {
        videoBtn.onclick = () => {
          if (typeof window.__STUDYPILOT_COMPLETE_VIDEO__ === 'function') {
            window.__STUDYPILOT_COMPLETE_VIDEO__();
          }
        };
      }

      const nextBtn = this.shadow.getElementById('sp-next-btn');
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (typeof window.__STUDYPILOT_NAVIGATE_NEXT__ === 'function') {
            window.__STUDYPILOT_NAVIGATE_NEXT__();
          }
        };
      }

      const summaryBtn = this.shadow.getElementById('sp-submit-summary-btn');
      if (summaryBtn) {
        summaryBtn.onclick = () => {
          if (typeof window.__STUDYPILOT_SUBMIT_SUMMARY__ === 'function') {
            window.__STUDYPILOT_SUBMIT_SUMMARY__();
          }
        };
      }

      const recoverBtn = this.shadow.getElementById('sp-recover-btn');
      if (recoverBtn) {
        recoverBtn.onclick = () => {
          try {
            const urlParams = new URLSearchParams(window.location.search);
            const cmid = urlParams.get('cmid') || urlParams.get('id');
            if (cmid) {
              window.location.href = `https://amigo.amityonline.com/mod/quiz/view.php?id=${cmid}`;
              return;
            }
          } catch (e) {}
          if (typeof window.__STUDYPILOT_NAVIGATE_NEXT__ === 'function') {
            window.__STUDYPILOT_NAVIGATE_NEXT__();
          }
        };
      }

      const attemptBtn = this.shadow.getElementById('sp-attempt-btn');
      if (attemptBtn) {
        attemptBtn.onclick = () => {
          if (typeof window.__STUDYPILOT_ATTEMPT_QUIZ__ === 'function') {
            window.__STUDYPILOT_ATTEMPT_QUIZ__();
          }
        };
      }

      const jumpButtons = this.shadow.querySelectorAll('.sp-jump-btn');
      if (jumpButtons && jumpButtons.length > 0) {
        Array.from(jumpButtons).forEach((btn) => {
          btn.onclick = () => {
            const domId = btn.getAttribute('data-dom-id');
            const targetEl = domId ? document.getElementById(domId) : null;
            if (targetEl && typeof targetEl.scrollIntoView === 'function') {
              targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
              const prevOutline = targetEl.style.outline;
              targetEl.style.outline = '2px solid #2563eb';
              setTimeout(() => { targetEl.style.outline = prevOutline || ''; }, 1800);
            }
          };
        });
      }

      const reauditButtons = this.shadow.querySelectorAll('.sp-reaudit-btn');
      if (reauditButtons && reauditButtons.length > 0) {
        Array.from(reauditButtons).forEach((btn) => {
          btn.onclick = () => {
            const qNum = btn.getAttribute('data-qnum');
            if (qNum && typeof window.__STUDYPILOT_REAUDIT_QUESTION__ === 'function') {
              window.__STUDYPILOT_REAUDIT_QUESTION__(qNum);
            }
          };
        });
      }
    }

    escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  }

  return StudyPilotHUD;
});
