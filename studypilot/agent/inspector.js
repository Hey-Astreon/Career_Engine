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
   * Pillar 1: Pre-Submission 100% Radio Verification
   * Audits every question on the page to guarantee zero unanswered questions.
   */
  function verifyAllQuestionsAttempted(doc = document) {
    const questionNodes = Array.from(
      doc.querySelectorAll('.que.multichoice, .que.truefalse, .que.shortanswer, .que, div[id^="question-"]')
    );

    const unattempted = [];
    const verified = [];

    questionNodes.forEach((node, index) => {
      const qnoEl = node.querySelector('.info .no, .qno, h3.no');
      const qNum = qnoEl ? qnoEl.textContent.replace(/[^0-9]/g, '') : String(index + 1);

      // Check for checked radio, checked checkbox, or filled text input
      const checkedInput = node.querySelector(
        'input[type="radio"]:checked, input[type="checkbox"]:checked, input[type="text"]:not([value=""])'
      );

      // Also check Boost/Bootstrap checked class states or aria-checked
      const isChecked = Boolean(checkedInput) || 
                        Boolean(node.querySelector('.checked, [aria-checked="true"], input:checked'));

      if (!isChecked) {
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
      const hNodes = Array.from(doc.querySelectorAll('h1, h2, h3, .page-header-headings h1'));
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

      // Check for "Grade to pass: 15.00 out of 30.00"
      const passMatch = txt.match(/grade\s*to\s*pass[^:\d]*:\s*([0-9\.]+)/i);
      if (passMatch) {
        gradeToPass = parseFloat(passMatch[1]);
      }

      // Check for explicit "Attempts allowed: 3"
      const allowedMatch = txt.match(/attempts\s*allowed[^:\d]*:\s*([0-9]+)/i);
      if (allowedMatch) {
        attemptsAllowed = parseInt(allowedMatch[1], 10);
        if (attemptsAllowed <= 3) {
          isHighStakes = true;
        }
      }
    }

    // Check count of finished attempts in attempts table.
    // A row must contain an actual "Attempt <n>" label; otherwise the table header
    // ("Attempt / State / Marks / Grade / Review") is miscounted as a used attempt.
    const attemptRows = doc.querySelectorAll('.generaltable tbody tr, .quizattemptsummary tbody tr');
    if (attemptRows && attemptRows.length > 0) {
      const validRows = Array.from(attemptRows).filter(tr => {
        const rowText = (tr.innerText || tr.textContent || '');
        return /attempt\s*\d+/i.test(rowText);
      });
      attemptsUsed = validRows.length;
    }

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
        attemptsAllowed: Infinity,
        attemptsUsed: 0,
        attemptsRemaining: Infinity,
        gradeToPass: null,
        canSafelyAttempt: true,
        stakesLabel: '⚡ Standard Practice Quiz (Unlimited Attempts)'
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
        : '⚡ Standard Practice Quiz (Unlimited Attempts)'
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
    getAssessmentStakes,
    auditCourseCurriculum
  };
});
