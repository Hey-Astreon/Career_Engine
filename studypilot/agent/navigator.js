/**
 * Agent 5: The Navigator (Curriculum & Autonomous Syllabus Progression)
 * --------------------------------------------------------------------
 * Traverses Amity Online AMIGO left navigation sidebar and course modules.
 * Connects lecture chapters to quizzes and automatically advances when complete.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotNavigator = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Strictly filter only non-credit items that have NO radio button / completion tracking in AMIGO
  const NON_CREDIT_REGEX = /\b(announcements?|discussion\s*forum|interactive\s*slm|virtual\s*lab|student\s*support|planner|beSocial|e-magazine|academic\s*planner|help\s*us\s*plan|course\s*objectives|learning\s*outcomes)\b/i;

  function isNonCredit(str) {
    return NON_CREDIT_REGEX.test(String(str || '').replace(/[_-]+/g, ' '));
  }

  function getCurriculumPlan(doc = document) {
    const Scribe = typeof window !== 'undefined' ? window.StudyPilotScribe : null;
    if (Scribe && typeof Scribe.parseCurriculum === 'function') {
      const href = typeof window !== 'undefined' && window.location ? window.location.href : '';
      return Scribe.parseCurriculum(doc, href);
    }
    return { items: [], currentItem: null, nextItem: null, totalCount: 0 };
  }

  function navigateToNextActivity(doc = document) {
    const plan = getCurriculumPlan(doc);

    // Strategy 1: If current page is in the academic curriculum, follow the strict serial order
    if (plan.currentItem && plan.nextItem) {
      if (plan.nextItem.element && typeof plan.nextItem.element.click === 'function') {
        plan.nextItem.element.click();
        return { success: true, target: plan.nextItem.title, url: plan.nextItem.href };
      }
      if (plan.nextItem.href && typeof window !== 'undefined') {
        window.location.href = plan.nextItem.href;
        return { success: true, target: plan.nextItem.title, url: plan.nextItem.href };
      }
    }

    // Strategy 2: Standard Moodle bottom navigation link (activity-navigation)
    // Check Moodle's own forward "Next Activity" link BEFORE scanning from index 0!
    const nextActivityLink = doc.querySelector(
      '#next-activity-link a, .activity-navigation .next a, .nav-item-next a, .activity-navigation a[title*="Next" i]'
    );
    if (nextActivityLink) {
      const linkText = (nextActivityLink.innerText || nextActivityLink.textContent || (typeof nextActivityLink.getAttribute === 'function' && nextActivityLink.getAttribute('title')) || '').trim();
      const linkHref = nextActivityLink.href || (typeof nextActivityLink.getAttribute === 'function' && nextActivityLink.getAttribute('href')) || '';

      if (!isNonCredit(linkText) && !isNonCredit(linkHref)) {
        if (typeof nextActivityLink.click === 'function') {
          nextActivityLink.click();
          return { success: true, target: linkText || 'Next Activity', url: linkHref };
        }
        if (linkHref && typeof window !== 'undefined') {
          window.location.href = linkHref;
          return { success: true, target: linkText || 'Next Activity', url: linkHref };
        }
      }
    }

    // Strategy 3: If current page is a non-curriculum static page (e.g. Glossary, Syllabus),
    // find the next incomplete chapter forward in the course curriculum!
    const nextIncomplete = findNextIncompleteActivity(doc);
    if (nextIncomplete) {
      if (nextIncomplete.element && typeof nextIncomplete.element.click === 'function') {
        nextIncomplete.element.click();
        return { success: true, target: nextIncomplete.title, url: nextIncomplete.href };
      }
      if (nextIncomplete.href && typeof window !== 'undefined') {
        window.location.href = nextIncomplete.href;
        return { success: true, target: nextIncomplete.title, url: nextIncomplete.href };
      }
    }

    // Strategy 4: Text search across main-region links (strictly ignoring nav drawers, headers, footers, and non-curriculum links)
    const allLinks = Array.from(doc.querySelectorAll('.activity-navigation a, #region-main a.btn, a.btn'));
    for (const link of allLinks) {
      if (typeof link.closest === 'function' && link.closest('#nav-drawer, header, footer')) continue;
      const txt = (link.innerText || link.textContent || '').trim().toLowerCase();
      const href = link.href || (typeof link.getAttribute === 'function' && link.getAttribute('href')) || '';
      if (!href || href === '#' || /^javascript:/i.test(href)) continue;
      if (isNonCredit(txt) || isNonCredit(href)) {
        continue;
      }
      if (txt.includes('next activity') || txt === 'next >' || txt.includes('next chapter') || txt.includes('next topic')) {
        if (typeof link.click === 'function') link.click();
        return { success: true, target: (link.innerText || link.textContent || '').trim(), url: href };
      }
    }

    return { success: false, reason: 'No next activity found in course curriculum' };
  }

  function findNextIncompleteActivity(doc = document) {
    const plan = getCurriculumPlan(doc);
    const currentUrl = typeof window !== 'undefined' && window.location ? window.location.href : '';
    const currentIdx = plan.currentItem ? plan.items.indexOf(plan.currentItem) : -1;
    const isNotCurrent = (it) => (
      it &&
      it !== plan.currentItem &&
      !it.isCurrent &&
      (!currentUrl || !it.href || it.href !== currentUrl)
    );
    const afterCurrent = currentIdx >= 0 ? plan.items.slice(currentIdx + 1) : [];
    // Never wrap backwards to earlier modules (Module 1 / Introduction / Live Class) when currentIdx is known!
    const searchPool = currentIdx >= 0 ? afterCurrent : plan.items;
    return searchPool.find(it => !it.isCompleted && isNotCurrent(it)) || null;
  }

  function findNextIncompleteQuiz(doc = document) {
    const plan = getCurriculumPlan(doc);
    const incompleteQuizzes = plan.items.filter(it => it.isQuiz && !it.isCompleted);
    return incompleteQuizzes[0] || null;
  }

  return {
    getCurriculumPlan,
    navigateToNextActivity,
    findNextIncompleteActivity,
    findNextIncompleteQuiz
  };
});
