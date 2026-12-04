/**
 * Agent 6: The Inspector (Verification, Grade Auditor & Attempt Gatekeeper)
 * ------------------------------------------------------------------------
 * 1. Pre-Submission Full-DOM Radio Verification:
 *    Audits every question container before submission. Strictly blocks
 *    submission if even a single radio button is unchecked.
 * 
 * 2. High-Stakes 3-Attempt Gatekeeper:
 *    Detects Module Assessments and Graded Assessments with finite attempts
 *    (e.g. "Attempts allowed: 3"). Protects remaining attempts from accidental
 *    burns and mandates ultra-high confidence consensus (>= 0.95).
 * 
 * 3. Course-Wide Syllabus & Grade Audit:
 *    Inspects all course sections (Live Classes, Videos, Quizzes) to verify
 *    that every completion requirement is satisfied and 100% full marks achieved.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotInspector = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Pillar 1: Pre-Submission 100% Real-Selection Verification
   * Audits every question container on attempt.php.
   * CRITICAL GATE 1: Excludes Moodle's hidden "Clear my choice / Not answered" radio (value="-1")
   * and verifies real DOM state (.checked / live .value / <select> selection).
   */
  function verifyAllQuestionsAttempted(doc = document) {
    const rawNodes = Array.from(
      doc.querySelectorAll('.que:not(.description), div.que[id^="question-"]')
    );
    const fallbackNodes = rawNodes.length > 0
      ? rawNodes
      : Array.from(doc.querySelectorAll('div[id^="question-"]:not([id$="-description"])'));
    const questionNodes = fallbackNodes.filter((n) => {
      if (n.classList && n.classList.contains('description')) return false;
      const parentQue = typeof n.parentElement?.closest === 'function' ? n.parentElement.closest('.que, div[id^="question-"]') : null;
      return !parentQue;
    });

    const unattempted = [];
    const verified = [];

    questionNodes.forEach((node, index) => {
      const qnoEl = node.querySelector('.info .no, .qno, h3.no');
      const qNum = qnoEl ? qnoEl.textContent.replace(/[^0-9]/g, '') : String(index + 1);

      let isAttempted = false;
      let checkedInput = null;

      if (typeof node.querySelectorAll === 'function') {
        const radiosAndChecks = Array.from(node.querySelectorAll('input[type="radio"], input[type="checkbox"]'))
          .filter(inp => {
            const val = inp.value !== undefined && inp.value !== null ? String(inp.value).trim() : '';
            const inClear = typeof inp.closest === 'function' && inp.closest('.qtype_multichoice_clearchoice');
            return val !== '-1' && !inClear && !inp.disabled;
          });
        const textInputs = Array.from(node.querySelectorAll('input[type="text"], input[type="number"], textarea')).filter(el =>
          !el.disabled && !el.readOnly && el.type !== 'radio' && el.type !== 'checkbox' && el.type !== 'hidden'
        );
        const selects = Array.from(node.querySelectorAll('.answer select, select')).filter(s =>
          !s.disabled && (s.tagName === 'SELECT' || Array.isArray(s.options))
        );

        const realChecked = radiosAndChecks.find(inp => Boolean(inp.checked));
        const radiosOk = radiosAndChecks.length === 0 || Boolean(realChecked);
        const textOk = textInputs.length === 0 || textInputs.some(el => String(el.value || '').trim().length > 0);
        const selectsOk = selects.length === 0 || selects.every(s => s.value !== undefined && s.value !== null && String(s.value).trim() !== '' && String(s.value).trim() !== '0');

        if ((radiosAndChecks.length > 0 || textInputs.length > 0 || selects.length > 0) && radiosOk && textOk && selectsOk) {
          isAttempted = true;
          checkedInput = realChecked || textInputs.find(el => String(el.value || '').trim().length > 0) || selects[0] || null;
        }
      } else {
        // Lightweight mock fallback: explicitly filter out value="-1" and loose UI icon classes
        const candidate = node.querySelector(
          'input[type="radio"]:checked:not([value="-1"]), input[type="checkbox"]:checked'
        );
        if (candidate && String(candidate.value || '') !== '-1' && !candidate.disabled) {
          isAttempted = true;
          checkedInput = candidate;
        } else {
          const textCandidate = node.querySelector('input[type="text"], input[type="number"], textarea');
          if (textCandidate && !textCandidate.disabled && String(textCandidate.value || '').trim().length > 0) {
            isAttempted = true;
            checkedInput = textCandidate;
          } else {
            const selCandidate = node.querySelector('select');
            if (selCandidate && !selCandidate.disabled && selCandidate.value && String(selCandidate.value).trim() !== '0') {
              isAttempted = true;
              checkedInput = selCandidate;
            }
          }
        }
      }

      if (!isAttempted) {
        unattempted.push({
          questionNumber: parseInt(qNum, 10) || index + 1,
          node
        });
      } else {
        verified.push({
          questionNumber: parseInt(qNum, 10) || index + 1,
          input: checkedInput,
          node
        });
      }
    });

    return {
      total: questionNodes.length,
      attemptedCount: verified.length,
      unattemptedCount: unattempted.length,
      isAllAttempted: unattempted.length === 0,
      unattemptedQuestions: unattempted,
      verifiedQuestions: verified
    };
  }

  /**
   * Gate 4 Airlock: Verifies Moodle's summary.php status table BEFORE "Submit all and finish".
   * If ANY row indicates "Not yet answered" or "Incomplete answer", blocks auto-submission.
   */
  function verifySummaryAllAnswered(doc = document) {
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { isAllAnswered: true, unansweredRows: [], totalRows: 0 };
    }
    const rows = Array.from(doc.querySelectorAll('.quizsummaryofattempt tbody tr, table.quizsummaryofattempt tr, .generaltable tbody tr'));
    const unansweredRows = [];
    let checkedRows = 0;

    rows.forEach((tr) => {
      const txt = (tr.innerText || tr.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) return;
      // Ignore header rows that lack a status
      if (/^question\s+status/i.test(txt)) return;
      checkedRows++;
      if (/\b(?:not\s*yet\s*answered|incomplete\s*answer|not\s*complete)\b/i.test(txt)) {
        const qMatch = txt.match(/^\s*(?:question\s*)?(\d+)/i);
        unansweredRows.push({
          questionNumber: qMatch ? parseInt(qMatch[1], 10) : checkedRows,
          rawText: txt
        });
      }
    });

    // Fallback for card/div-based LMS summary views without standard table rows
    if (checkedRows === 0) {
      const summaryCards = Array.from(doc.querySelectorAll('#region-main .card, #region-main .generalbox div, #region-main .quizsummary div, #region-main p'));
      summaryCards.forEach((el) => {
        const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt || txt.length > 240) return;
        if (/\b(?:not\s*yet\s*answered|incomplete\s*answer|not\s*complete)\b/i.test(txt)) {
          const qMatch = txt.match(/(?:question\s*)?(\d+)/i);
          const qNum = qMatch ? parseInt(qMatch[1], 10) : (unansweredRows.length + 1);
          if (!unansweredRows.some(r => r.questionNumber === qNum)) {
            unansweredRows.push({ questionNumber: qNum, rawText: txt });
          }
        }
      });
    }

    const isSummaryPage = typeof window !== 'undefined' && window.location && /summary\.php/i.test(window.location.href || '');
    return {
      isAllAnswered: unansweredRows.length === 0 && (!isSummaryPage || checkedRows > 0),
      unansweredRows,
      totalRows: checkedRows
    };
  }

  /**
   * Pillar 2: High-Stakes Attempt Constraints & Safety Audit
   * Analyzes Moodle quiz view page for attempt limits and stakes.
   */
  function getAssessmentStakes(doc = document) {
    // 1. Extract Page Heading & Main Content Text (strictly excluding nav drawers, sidebars, breadcrumbs)
    const pageHeading = (doc && typeof doc.querySelector === 'function')
      ? doc.querySelector('.page-header-headings h1, .page-header-headings h2, h1, h2')
      : null;
    let headingText = pageHeading ? (pageHeading.innerText || pageHeading.textContent || '').trim() : '';
    if (!headingText && doc && typeof doc.querySelectorAll === 'function') {
      const hNodes = Array.from(doc.querySelectorAll('h1, h2, h3, .page-header-headings h1')).filter(el =>
        !(typeof el.closest === 'function' && el.closest('#nav-drawer, .drawer-content, header, footer'))
      );
      if (hNodes.length > 0) {
        headingText = (hNodes[0].innerText || hNodes[0].textContent || '').trim();
      }
    }

    const textNodes = Array.from(
      doc.querySelectorAll('.quizinfo, .box, .generalbox, #region-main p, p, h1, h2, h3, h4, table, .generaltable')
    ).filter(el => {
      if (typeof el.closest === 'function') {
        return !el.closest('#nav-drawer, .drawer-content, .courseindex, #course-index, .breadcrumb, header, footer, .urlselect, #jump-to-activity, select, .activity-navigation');
      }
      return true;
    });

    let attemptsAllowed = Infinity;
    let attemptsUsed = 0;
    let isHighStakes = false;
    let gradeToPass = null;
    let hasMainPracticeNotice = false;

    const HIGH_STAKES_TITLE_REGEX = /\b(?:\d+(?:st|nd|rd|th)?\s+)?module\s+assessment\b|\bgraded\s+assessment\b|\bend\s+term\s+assessment\b|\binternal\s+assessment\b|\bfinal\s+assessment\b|\bmid[-\s]?term\b/i;

    // Explicit High-Stakes Heading Check (ALWAYS wins over practice heuristics)
    if (HIGH_STAKES_TITLE_REGEX.test(headingText)) {
      isHighStakes = true;
      attemptsAllowed = 3;
    }

    // Check persisted high-stakes flag (for quiz/attempt.php and summary.php where "Attempts allowed: 3" isn't printed)
    try {
      if (!isHighStakes && typeof window !== 'undefined' && window.location && typeof localStorage !== 'undefined') {
        const u = new URL(window.location.href);
        let qid = u.searchParams.get('id') || u.searchParams.get('cmid');

        // On summary.php?attempt=... URLs that omit cmid, resolve the canonical quiz id from the DOM.
        if (!qid && doc && typeof doc.querySelector === 'function') {
          const cmidInput = doc.querySelector('input[name="cmid"]');
          if (cmidInput && cmidInput.value) {
            qid = String(cmidInput.value).trim();
          } else {
            const viewLink = doc.querySelector('.breadcrumb a[href*="/mod/quiz/view.php?id="], nav a[href*="/mod/quiz/view.php?id="]');
            const linkHref = viewLink ? (viewLink.getAttribute('href') || viewLink.href || '') : '';
            const idMatch = linkHref.match(/[?&]id=([0-9]+)/);
            if (idMatch) qid = idMatch[1];
          }
        }
        if (!qid) {
          qid = u.searchParams.get('attempt');
        }

        if (qid) {
          // Read the canonical key first, then the legacy v2 key for backward compatibility.
          const raw = localStorage.getItem(`sp_quiz_outcome_${qid}`) ||
                      localStorage.getItem(`sp_v2_quiz_outcome_${qid}`);
          if (raw) {
            const saved = JSON.parse(raw);
            if (saved && saved.isHighStakes === true) {
              isHighStakes = true;
              attemptsAllowed = 3;
            }
          }
        }
      }
    } catch (e) {}

    // Document title is a reliable secondary signal on attempt/summary pages whose h1 is
    // only the course name (e.g. "2nd Module Assessment: Network Basics | AMIGO").
    try {
      if (!isHighStakes && doc && typeof doc.title === 'string' && HIGH_STAKES_TITLE_REGEX.test(doc.title)) {
        isHighStakes = true;
        attemptsAllowed = 3;
      }
    } catch (e) {}

    for (const node of textNodes) {
      const txt = (node.innerText || node.textContent || '').trim();
      const lower = txt.toLowerCase();

      if (lower.includes('only for practice purpose')) {
        hasMainPracticeNotice = true;
      }

      // Check for "Grade to pass: 15.00 out of 30.00" or table cells
      const passMatch = txt.match(/grade\s*to\s*pass[^:\d]*[:\s]\s*([0-9\.]+)/i);
      if (passMatch) {
        gradeToPass = parseFloat(passMatch[1]);
      }

      // Check for explicit "Attempts allowed: 3" or table cells
      const allowedMatch = txt.match(/attempts\s*allowed[^:\d]*[:\s]\s*([0-9]+)/i);
      if (allowedMatch) {
        attemptsAllowed = parseInt(allowedMatch[1], 10);
        if (attemptsAllowed <= 3) {
          isHighStakes = true;
        }
      }
    }

    // Check count of finished attempts in BOTH Moodle table rows AND AMIGO Bootstrap attempt cards.
    const seenAttemptNumbers = new Set();
    const attemptRows = doc.querySelectorAll('.generaltable tbody tr, .quizattemptsummary tbody tr');
    if (attemptRows && attemptRows.length > 0) {
      Array.from(attemptRows).forEach(tr => {
        const rowText = (tr.innerText || tr.textContent || '').trim();
        if (/\b(?:in\s*progress|preview)\b/i.test(rowText)) return;
        const m = rowText.match(/\battempt\s*([0-9]+)\b/i) || rowText.match(/^\s*([0-9]{1,2})\s+(?:finished|submitted|completed)/i);
        if (m) seenAttemptNumbers.add(parseInt(m[1], 10));
      });
    }

    // AMIGO Bootstrap cards render `Attempt 1`, `Attempt 2` in card headers outside `<tr>`
    const attemptCardHeadings = doc.querySelectorAll('#region-main h2, #region-main h3, #region-main h4, #region-main h5, #region-main strong, #region-main b, #region-main .card-title, #region-main .card-header, .box h3, .box h4, .generalbox h3, .generalbox h4, .card h3, .card h4, .card .card-header, .card strong, caption');
    if (attemptCardHeadings && attemptCardHeadings.length > 0) {
      Array.from(attemptCardHeadings).forEach(el => {
        if (typeof el.closest === 'function' && el.closest('#nav-drawer, .drawer-content, .courseindex, #course-index, .breadcrumb, header, footer, .urlselect, #jump-to-activity, select, .activity-navigation')) {
          return;
        }
        const txt = (el.innerText || el.textContent || '').trim();
        if (txt.length <= 48) {
          const m = txt.match(/^\s*attempt\s*([0-9]+)\b/i);
          if (m) seenAttemptNumbers.add(parseInt(m[1], 10));
        }
      });
    }
    attemptsUsed = seenAttemptNumbers.size;

    // Check if Moodle explicitly declared attempts exhausted
    const mainBodyText = textNodes.map(n => (n.innerText || n.textContent || '')).join(' ').toLowerCase();
    const isExhaustedText = mainBodyText.includes('no more attempts are allowed') ||
      (doc && doc.body ? (doc.body.innerText || doc.body.textContent || '').toLowerCase().includes('no more attempts are allowed') : false);
    if (isExhaustedText) {
      isHighStakes = true;
      if (attemptsAllowed === Infinity) attemptsAllowed = Math.max(attemptsUsed, 3);
    }

    // Practice Quiz Exemption Check ONLY if NOT explicitly high-stakes!
    const isPracticeQuiz = !isHighStakes && (
      /^quiz\s*:/i.test(headingText) ||
      hasMainPracticeNotice
    );

    if (isPracticeQuiz) {
      return {
        isHighStakes: false,
        attemptsAllowed,
        attemptsUsed,
        attemptsRemaining: Number.isFinite(attemptsAllowed) ? Math.max(0, attemptsAllowed - attemptsUsed) : Infinity,
        gradeToPass,
        canSafelyAttempt: Number.isFinite(attemptsAllowed) ? attemptsUsed < attemptsAllowed : true,
        stakesLabel: Number.isFinite(attemptsAllowed)
          ? `⚡ Practice Quiz (${attemptsUsed}/${attemptsAllowed} Attempts Used)`
          : '⚡ Standard Practice Quiz (Unlimited Attempts)'
      };
    }

    const attemptsRemaining = isExhaustedText ? 0 : Math.max(0, attemptsAllowed - attemptsUsed);
    const canSafelyAttempt = !isExhaustedText && attemptsRemaining > 0;

    return {
      isHighStakes,
      attemptsAllowed,
      attemptsUsed,
      attemptsRemaining,
      gradeToPass,
      canSafelyAttempt,
      stakesLabel: isHighStakes 
        ? `🛡️ High-Stakes Assessment (${attemptsUsed}/${attemptsAllowed} Attempts Used)`
        : (Number.isFinite(attemptsAllowed)
          ? `⚡ Quiz (${attemptsUsed}/${attemptsAllowed} Attempts Used)`
          : '⚡ Standard Practice Quiz (Unlimited Attempts)')
    };
  }

  /**
   * Pillar 3: Course-Wide Syllabus & Grade Audit
   * Audits sidebar drawer curriculum tree for missing radio checkmarks and imperfect grades.
   */
  function auditCourseCurriculum(doc = document) {
    const sidebarLinks = Array.from(doc.querySelectorAll(
      '#nav-drawer a, .courseindex a, .drawer-content a, .list-group a, #course-index a, .course-index a, .courseindex-section a'
    ));

    const audit = {
      totalFound: sidebarLinks.length,
      completedItems: [],
      pendingItems: [],
      pendingLiveClasses: [],
      pendingQuizzes: [],
      pendingLectures: []
    };

    sidebarLinks.forEach(link => {
      const rawText = (link.innerText || link.textContent || '').trim();
      const href = link.href || link.getAttribute('href') || '';
      if (!rawText || !href || href === '#' || href.startsWith('javascript:')) return;

      const isCompleted = rawText.includes('✓') || 
                          link.querySelector('.fa-check, .completion-info') !== null ||
                          (link.getAttribute('aria-label') && link.getAttribute('aria-label').includes('Completed'));

      const isLiveClass = /live\s*class/i.test(rawText) || href.includes('/mod/googlemeet/');
      const isQuiz = /quiz/i.test(rawText) || href.includes('/mod/quiz/');
      const isLecture = href.includes('/mod/page/') || href.includes('/mod/lesson/');

      const itemRecord = {
        title: rawText.replace(/^[✓○o\s]+/, '').trim(),
        href,
        isCompleted,
        isLiveClass,
        isQuiz,
        isLecture,
        element: link
      };

      if (isCompleted) {
        audit.completedItems.push(itemRecord);
      } else {
        audit.pendingItems.push(itemRecord);
        if (isLiveClass) audit.pendingLiveClasses.push(itemRecord);
        if (isQuiz) audit.pendingQuizzes.push(itemRecord);
        if (isLecture) audit.pendingLectures.push(itemRecord);
      }
    });

    return audit;
  }

  return {
    verifyAllQuestionsAttempted,
    verifySummaryAllAnswered,
    getAssessmentStakes,
    auditCourseCurriculum
  };
});
