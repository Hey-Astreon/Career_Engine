/**
 * Agent 1: The Scribe (Perception, Traps & Curriculum Sensor)
 * -----------------------------------------------------------
 * Scrapes Amity Online (AMIGO) & Moodle quiz questions, options,
 * and syllabus navigation tree from the live DOM.
 * Detects negative constraint traps and dual-option traps.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StudyPilotScribe = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NEGATIVE_REGEX = /\b(not|except|incorrect|false|never|unlikely|cannot)\b/i;
  const DUAL_OPTION_REGEX = /\b(?:both\s*(?:of\s*these|of\s*the\s*above|\(?[a-j]\)?\s*(?:and|&)\s*\(?[a-j]\)?|[0-9ivx]+\s*(?:and|&)\s*[0-9ivx]+|statements?|are\s*(?:correct|true|valid))|all\s*(?:of\s*the\s*above|of\s*these|the\s*above|of\s*the\s*mentioned|options?\s*are\s*correct)|none\s*(?:of\s*these|of\s*the\s*above|of\s*the\s*mentioned)|neither\s*(?:of\s*these|statement|[0-9ivx]+|nor))\b/i;
  // Strictly filter only non-credit items that have NO radio button / completion tracking in AMIGO
  const NON_CREDIT_REGEX = /\b(announcements?|discussion\s*forum|interactive\s*slm|virtual\s*lab|student\s*support|planner|beSocial|e-magazine|academic\s*planner|help\s*us\s*plan|course\s*objectives|learning\s*outcomes)\b/i;
  const NON_CURRICULUM_REGEX = NON_CREDIT_REGEX;
  const CURRICULUM_TITLE_REGEX = /^\s*[✓o○\s]*(live\s*class|\d+\.\d+|quiz\s*:|syllabus|glossary|study\s*material|audio\s*slm|.*module.*assessment|\d+[a-z]{2}\s*module)/i;

  function extractCourseContext(doc = document) {
    const parts = [];

    // 1. Extract full breadcrumb hierarchy if present (e.g. Course > Module > Topic)
    const breadcrumbContainer = doc.querySelector('nav.breadcrumb, .breadcrumb, ol.breadcrumb, nav[aria-label*="breadcrumb" i]');
    if (breadcrumbContainer) {
      const liEls = Array.from(breadcrumbContainer.querySelectorAll('li'));
      const rawEls = liEls.length > 0 ? liEls : Array.from(breadcrumbContainer.querySelectorAll('a, span'));
      const items = rawEls
        .map(el => (el.innerText || el.textContent || '').trim())
        .filter(t => t.length > 1 && !['home', 'my courses', 'courses', 'amigo dashboard', '/', '»', '>', '·'].includes(t.toLowerCase()));

      const uniqueItems = Array.from(new Set(items));
      if (uniqueItems.length > 0) {
        parts.push(uniqueItems.join(' > '));
      }
    }

    // 2. Check page title or headings
    const titleEl = doc.querySelector('.page-header-headings h1, h1, .course-header');
    const titleText = titleEl ? (titleEl.innerText || titleEl.textContent || '').trim() : '';

    // 3. Check sidebar course name or AMIGO title
    const courseEl = doc.querySelector('.course-title, #course-index, .course-header, .header-title');
    const courseText = courseEl ? (courseEl.innerText || courseEl.textContent || '').trim() : '';

    // 4. Document Title fallback (e.g. "Quiz : 4.1.2 Green Values in Practice" or "2_Sem 3_CSE433")
    const docTitle = doc.title ? doc.title.split('|')[0].trim() : '';

    if (parts.length > 0) {
      const bc = parts[0];
      if (courseText && !bc.toLowerCase().includes(courseText.toLowerCase())) {
        parts.push(courseText);
      } else if (titleText && !bc.toLowerCase().includes(titleText.toLowerCase())) {
        parts.push(titleText);
      }
      return parts.join(' | ');
    }

    return titleText || courseText || docTitle || 'Amity University BCA Course';
  }

  function detectPageMode(doc = document, currentUrl = (typeof window !== 'undefined' ? window.location.href : '')) {
    if (currentUrl.includes('/mod/quiz/processattempt.php') || (currentUrl.includes('/mod/quiz/') && doc.title && (/^error\b/i.test(doc.title.trim()) || /^moodle\s*error/i.test(doc.title.trim())))) {
      return 'quiz-process-error';
    }
    if (currentUrl.includes('/mod/quiz/summary.php') || (doc.querySelector && doc.querySelector('.quizsummary'))) {
      return 'quiz-summary';
    }
    if (currentUrl.includes('/mod/quiz/review.php')) {
      return 'quiz-review';
    }
    if (currentUrl.includes('/mod/quiz/attempt.php') || (doc.querySelector && doc.querySelector('.que'))) {
      return 'quiz-attempt';
    }
    if (currentUrl.includes('/mod/quiz/view.php')) {
      return 'quiz-view';
    }
    if (currentUrl.includes('/mod/googlemeet/')) {
      return 'live-class';
    }
    if (currentUrl.includes('/mod/resource/')) {
      return 'resource-page';
    }
    if (currentUrl.includes('/mod/page/view.php') || currentUrl.includes('/mod/lesson/') || currentUrl.includes('/mod/book/') || (doc.querySelector && doc.querySelector('.modtype_page, video, iframe[src*="video"]'))) {
      return 'lecture-page';
    }
    if (currentUrl.includes('/course/view.php') || currentUrl.includes('/my/')) {
      return 'course-home';
    }
    return 'unknown';
  }

  function parseMoodleQuestions(doc = document) {
    const questionNodes = doc.querySelectorAll('.que.multichoice, .que.truefalse, .que.shortanswer, .que, div[id^="question-"]');
    const questions = [];
    let sharedCaseStudyPassage = '';

    questionNodes.forEach((node, index) => {
      // 1. Question ID or Index & Marks / Weight
      const id = node.id || `question-${index + 1}`;
      const qnoEl = node.querySelector('.info .no, .qno, h3.no');
      const rawQnoText = qnoEl ? (qnoEl.textContent || '') : '';
      const isDescriptionBlock = Boolean(
        (node.classList && node.classList.contains('description')) ||
        /\bdescription\b/i.test(node.className || '') ||
        /\binformation\b/i.test(rawQnoText)
      );
      const questionNumber = rawQnoText.replace(/[^0-9]/g, '') || String(index + 1);

      // Extract question marks / weight (e.g. "Marked out of 4.00" or "Marked out of 2.00")
      let marks = 1.0;
      const gradeEl = node.querySelector('.info .grade, .grade, .state');
      if (gradeEl) {
        const gTxt = (gradeEl.innerText || gradeEl.textContent || '').trim();
        const m = gTxt.match(/marked\s*out\s*of\s*([0-9\.]+)/i) || gTxt.match(/([0-9\.]+)\s*marks?/i);
        if (m) {
          marks = parseFloat(m[1]) || 1.0;
        }
      }

      // 2. Question Text
      const qtextEl = node.querySelector('.qtext, .formulation .qtext, .formulation');
      if (!qtextEl) return;

      // Extract question text while preserving code formatting, table rows/columns, inline selects, math, and image alt descriptions
      let questionText = '';
      const extractStructuredQText = (rootEl) => {
        if (!rootEl) return '';
        let working = rootEl;
        if (typeof rootEl.cloneNode === 'function') {
          working = rootEl.cloneNode(true);
          const ansSection = typeof working.querySelector === 'function' ? working.querySelector('.answer') : null;
          if (ansSection && typeof ansSection.remove === 'function') ansSection.remove();
          if (typeof working.querySelectorAll === 'function') {
            try {
              const createText = (s) => (working.ownerDocument && typeof working.ownerDocument.createTextNode === 'function')
                ? working.ownerDocument.createTextNode(s)
                : null;
              Array.from(working.querySelectorAll('.mjx-assistive-mml, .MathJax_Preview')).forEach(el => {
                if (typeof el.remove === 'function') el.remove();
              });
              Array.from(working.querySelectorAll('script[type*="math/tex"]')).forEach(sc => {
                const tex = (sc.textContent || '').trim();
                const tNode = tex ? createText(` $${tex}$ `) : null;
                if (tNode && sc.parentNode) sc.parentNode.replaceChild(tNode, sc);
              });
              Array.from(working.querySelectorAll('select')).forEach((sel, sIdx) => {
                const tNode = createText(` [Blank ${sIdx + 1}] `);
                if (tNode && sel.parentNode) sel.parentNode.replaceChild(tNode, sel);
              });
              Array.from(working.querySelectorAll('img')).forEach(img => {
                const alt = (img.getAttribute && (img.getAttribute('alt') || img.getAttribute('title'))) || img.alt || '';
                const tNode = alt ? createText(` [Image: ${alt}] `) : null;
                if (tNode && img.parentNode) img.parentNode.replaceChild(tNode, img);
              });
              Array.from(working.querySelectorAll('td, th')).forEach(cell => {
                const tNode = cell.nextElementSibling ? createText(' | ') : null;
                if (tNode) cell.appendChild(tNode);
              });
              Array.from(working.querySelectorAll('tr, p, br, pre')).forEach(el => {
                const tNode = createText('\n');
                if (tNode && el.tagName === 'BR' && el.parentNode) el.parentNode.replaceChild(tNode, el);
                else if (tNode) el.appendChild(tNode);
              });
            } catch (e) {}
          }
        }
        const raw = (working.innerText || working.textContent || '').replace(/\u00A0/g, ' ');
        return raw.split(/\r?\n/).map(line => line.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n').trim();
      };

      const pureQText = node.querySelector('.qtext');
      if (pureQText) {
        questionText = extractStructuredQText(pureQText);
      } else {
        questionText = extractStructuredQText(qtextEl);
      }

      // Extract meaningful diagram/chart image URLs (ignore small Moodle UI icons/spacers)
      const imageUrls = [];
      const seenImgs = new Set();
      const imgRoot = pureQText || qtextEl || node;
      if (imgRoot && typeof imgRoot.querySelectorAll === 'function') {
        const qImgs = Array.from(imgRoot.querySelectorAll('img'));
        const ansNode = node.querySelector('.answer');
        const allImgs = ansNode && typeof ansNode.querySelectorAll === 'function'
          ? [...qImgs, ...Array.from(ansNode.querySelectorAll('img'))]
          : qImgs;
        allImgs.forEach(img => {
          const src = (img.src || (typeof img.getAttribute === 'function' && img.getAttribute('src')) || '').trim();
          if (!src || src.startsWith('data:image/svg+xml')) return;
          if (/\/pix\/|theme\/image\.php|spacer\.gif|emoji/i.test(src)) return;
          const w = Number(img.naturalWidth || img.width || (typeof img.getAttribute === 'function' && img.getAttribute('width')) || 0);
          const h = Number(img.naturalHeight || img.height || (typeof img.getAttribute === 'function' && img.getAttribute('height')) || 0);
          if (w > 0 && w < 36 && h > 0 && h < 36) return;
          if (!seenImgs.has(src)) {
            seenImgs.add(src);
            imageUrls.push(src);
          }
        });
      }

      if (!questionText && imageUrls.length > 0) {
        questionText = '[Image-based question — read the attached diagram/chart carefully]';
      }
      if (!questionText) return;

      if (isDescriptionBlock) {
        if (questionText.length >= 20) {
          sharedCaseStudyPassage = sharedCaseStudyPassage
            ? `${sharedCaseStudyPassage}\n\n${questionText}`.slice(0, 2200)
            : questionText.slice(0, 2200);
        }
        return;
      }

      // 3. Extract Options (Filter out Moodle's hidden clear-choice radio value="-1" and disabled inputs!)
      const options = [];
      let optionContainers = Array.from(node.querySelectorAll('.answer > div, .answer .r0, .answer .r1, .answer .form-check, .answer label, .formulation .answer > div'));

      // Fallback: search all inputs inside the question
      if (optionContainers.length === 0) {
        const directInputs = Array.from(node.querySelectorAll('input[type="radio"], input[type="checkbox"]'));
        optionContainers = directInputs.map(inp => (typeof inp.closest === 'function' ? inp.closest('label') : null) || inp.parentElement).filter(Boolean);
      }

      optionContainers.forEach((optNode) => {
        let input = optNode.querySelector('input[type="radio"], input[type="checkbox"]');
        if (!input && optNode.tagName === 'INPUT') {
          input = optNode;
        }

        if (!input) {
          // Check sibling input or by ID
          const labelFor = optNode.getAttribute && optNode.getAttribute('for');
          if (labelFor) {
            input = doc.getElementById(labelFor);
          }
        }

        if (!input) return;

        // CRITICAL GATE 1: Skip Moodle's hidden "Clear my choice / Not answered" radio (value="-1")
        const rawVal = input.value !== undefined && input.value !== null ? String(input.value).trim() : '';
        const inClearChoice = typeof optNode.closest === 'function' && optNode.closest('.qtype_multichoice_clearchoice');
        const inputInClearChoice = typeof input.closest === 'function' && input.closest('.qtype_multichoice_clearchoice');
        if (rawVal === '-1' || input.disabled || input.type === 'hidden' || inClearChoice || inputInClearChoice) {
          return;
        }

        const optIdx = options.length;

        // Extract label element
        let label = optNode.tagName === 'LABEL' ? optNode : optNode.querySelector('label');
        if (!label && input.id) {
          label = doc.querySelector(`label[for="${input.id}"]`);
        }
        if (!label) label = optNode;

        let rawText = (label.innerText || label.textContent || '').trim();
        if (!rawText && typeof label.querySelector === 'function') {
          const optImg = label.querySelector('img[alt], img[title]');
          if (optImg) {
            rawText = (optImg.getAttribute('alt') || optImg.getAttribute('title') || '').trim();
          }
        }

        // Robust Option Key & Text Extraction (Immune to Leading Numbers in CleanText)
        // 1. Check for dedicated Moodle answer number element (e.g. <span class="answernumber">a. </span>)
        const answerNumberEl = (label && typeof label.querySelector === 'function')
          ? label.querySelector('.answernumber')
          : ((optNode && typeof optNode.querySelector === 'function') ? optNode.querySelector('.answernumber') : null);

        let key = '';
        let cleanText = rawText;

        if (answerNumberEl && answerNumberEl !== label) {
          const numTxt = (answerNumberEl.innerText || answerNumberEl.textContent || '').trim();
          // Answer numbers are strictly short tokens like "a.", "b)", "(c)" (<= 4 chars)
          if (numTxt.length <= 4) {
            const m = numTxt.match(/^([a-z])[\.\)]?/i);
            if (m) {
              key = m[1].toLowerCase();
              cleanText = rawText.replace(new RegExp('^' + numTxt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '').trim();
            }
          }
        }

        if (!key) {
          // Strictly match single letter a-z followed by dot, paren or brackets: e.g. "a. ", "(b) ", "C) "
          // NEVER match numbers [0-9] so numeric options like "1.5 degrees" or "2.0 PUE" are NOT corrupted!
          const letterMatch = rawText.match(/^(?:[([]?([a-z])[)\]\.]|\b([a-z])[\.\)])\s+([\s\S]*)/i);
          if (letterMatch) {
            key = (letterMatch[1] || letterMatch[2]).toLowerCase();
            cleanText = letterMatch[3].trim();
          } else {
            // Canonical zero-index fallback: 0 -> 'a', 1 -> 'b', 2 -> 'c', 3 -> 'd'
            key = String.fromCharCode(97 + optIdx);
            cleanText = rawText;
          }
        }

        // Normalize non-breaking spaces and whitespace
        cleanText = cleanText.replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

        // Avoid duplicate options (dedupe also by live input element reference so id-less nested label+div never adds twice!)
        if (!options.some(o => o.inputElement === input || (o.key === key && o.inputId === input.id))) {
          options.push({
            key,
            rawText,
            cleanText,
            inputId: input.id,
            inputName: input.name,
            inputElement: input,
            labelElement: label,
            isCheckbox: input.type === 'checkbox'
          });
        }
      });

      // 3b. Detect non-radio text/shortanswer inputs and select/matching dropdowns when no radio/checkboxes matched
      let questionType = options.length > 0 ? (options.some(o => o.isCheckbox) ? 'multichoice-multi' : 'multichoice') : 'unknown';
      let textInputElement = null;
      let selectControls = [];
      if (options.length === 0 && typeof node.querySelector === 'function') {
        const txtInput = node.querySelector('.answer input[type="text"], .answer input[type="number"], .answer textarea, .qtext input[type="text"], .qtext input[type="number"], input[type="text"], input[type="number"], textarea');
        const isTextControl = Boolean(txtInput && (
          txtInput.tagName === 'TEXTAREA' ||
          (txtInput.tagName === 'INPUT' && (!txtInput.type || txtInput.type === 'text' || txtInput.type === 'number'))
        ));
        if (isTextControl && !txtInput.disabled && !txtInput.readOnly) {
          questionType = 'text';
          textInputElement = txtInput;
        } else if (typeof node.querySelectorAll === 'function') {
          const selects = Array.from(node.querySelectorAll('.answer select, select'));
          if (selects.length > 0) {
            questionType = 'select';
            selectControls = selects.map((sel, sIdx) => {
              let rowPrompt = '';
              try {
                const tr = typeof sel.closest === 'function' ? sel.closest('tr') : null;
                if (tr && typeof tr.querySelector === 'function') {
                  const promptEl = tr.querySelector('td.text, th, .text, td:first-child');
                  if (promptEl) {
                    rowPrompt = (promptEl.innerText || promptEl.textContent || '').replace(/\s+/g, ' ').trim();
                  }
                }
                if (!rowPrompt && sel.parentElement && sel.parentElement.previousElementSibling) {
                  rowPrompt = (sel.parentElement.previousElementSibling.innerText || sel.parentElement.previousElementSibling.textContent || '').replace(/\s+/g, ' ').trim();
                }
                if (!rowPrompt && sel.id && typeof doc.querySelector === 'function') {
                  const lbl = doc.querySelector(`label[for="${sel.id}"]`);
                  if (lbl) rowPrompt = (lbl.innerText || lbl.textContent || '').replace(/\s+/g, ' ').trim();
                }
                if (!rowPrompt && questionText.includes(`[Blank ${sIdx + 1}]`)) {
                  rowPrompt = `Blank ${sIdx + 1}`;
                }
              } catch (e) {}

              return {
                index: sIdx,
                name: sel.name || sel.id || `select-${sIdx}`,
                prompt: rowPrompt,
                element: sel,
                choices: Array.from(sel.options || []).map(o => ({
                  value: o.value,
                  text: (o.textContent || o.innerText || '').trim()
                })).filter(c => c.value !== '' && c.value !== '0' && !/^choose/i.test(c.text))
              };
            });
          }
        }
      }

      // Guard against non-question Information/Case-Study blocks that have 0 answer inputs
      if (options.length === 0 && !textInputElement && selectControls.length === 0) {
        if (questionText.length >= 20) {
          sharedCaseStudyPassage = sharedCaseStudyPassage
            ? `${sharedCaseStudyPassage}\n\n${questionText}`.slice(0, 2200)
            : questionText.slice(0, 2200);
        }
        return;
      }

      // 4. Trap Detection
      const hasNegativeConstraint = NEGATIVE_REGEX.test(questionText);
      const hasDualOptionTrap = options.some(opt => DUAL_OPTION_REGEX.test(opt.cleanText));
      const questionSig = questionText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);

      questions.push({
        id,
        questionNumber: parseInt(questionNumber, 10) || questions.length + 1,
        questionText,
        caseStudyContext: sharedCaseStudyPassage || '',
        imageUrls: imageUrls.slice(0, 2),
        questionSig,
        questionType,
        options,
        textInputElement,
        selectControls,
        marks, // Question marks / weight (1.0, 2.0, 4.0)
        isMultipleChoice: options.some(o => o.isCheckbox),
        traps: {
          hasNegativeConstraint,
          hasDualOptionTrap
        },
        containerElement: node
      });
    });

    return {
      courseContext: extractCourseContext(doc),
      questionsCount: questions.length,
      questions
    };
  }

  function isUrlActive(itemHref, currentHref) {
    if (!itemHref || !currentHref) return false;
    try {
      const uItem = new URL(itemHref, 'https://amigo.amityonline.com');
      const uCurr = new URL(currentHref, 'https://amigo.amityonline.com');
      const idItem = uItem.searchParams.get('id');
      const idCurr = uCurr.searchParams.get('id');
      const cmidCurr = uCurr.searchParams.get('cmid');

      // Match /mod/quiz/view.php?id=X with /mod/quiz/attempt.php?cmid=X or review.php?cmid=X
      if (uItem.pathname.startsWith('/mod/quiz/') && uCurr.pathname.startsWith('/mod/quiz/')) {
        if (idItem && (idItem === idCurr || idItem === cmidCurr)) return true;
      }

      if (uItem.pathname !== uCurr.pathname) return false;

      if (idItem && idCurr) {
        return idItem === idCurr;
      }

      const attItem = uItem.searchParams.get('attempt');
      const attCurr = uCurr.searchParams.get('attempt');
      if (attItem && attCurr) {
        return attItem === attCurr;
      }

      const cmidItem = uItem.searchParams.get('cmid');
      if (cmidItem && cmidCurr) {
        return cmidItem === cmidCurr;
      }

      return uItem.search === uCurr.search;
    } catch (e) {
      return itemHref === currentHref;
    }
  }

  function parseCurriculum(doc = document, currentUrl = (typeof window !== 'undefined' ? window.location.href : '')) {
    // Queries sidebar drawer curriculum items from AMIGO / Moodle
    let linkNodes = Array.from(doc.querySelectorAll(
      '#nav-drawer a, .courseindex a, .drawer-content a, .list-group a, #course-index a, .course-index a, .courseindex-section a, .activity-item a'
    ));

    // Fallback only if no sidebar drawer items were found
    if (linkNodes.length === 0) {
      linkNodes = Array.from(doc.querySelectorAll('a[href*="/mod/page/"], a[href*="/mod/quiz/"], a[href*="/mod/lesson/"]'));
    }

    const items = [];
    const seenHrefs = new Set();

    linkNodes.forEach((node) => {
      const href = node.getAttribute('href') || '';
      if (!href || href === '#' || href.startsWith('javascript:')) return;

      const rawText = (node.innerText || node.textContent || '').trim();
      if (!rawText) return;

      // Strictly skip non-credit links like announcements, discussion forums, interactive slm, or Old Recordings
      const sectionEl = typeof node.closest === 'function' ? node.closest('.courseindex-section, .section, .card, li.section') : null;
      const sectionHeading = sectionEl && typeof sectionEl.querySelector === 'function'
        ? sectionEl.querySelector('.courseindex-section-title, .sectionname, .card-header, h3, h4')
        : null;
      const sectionTitle = sectionHeading ? (sectionHeading.innerText || sectionHeading.textContent || '') : '';
      if (NON_CREDIT_REGEX.test(rawText) || NON_CREDIT_REGEX.test(href) || /old\s*recordings/i.test(sectionTitle)) {
        return;
      }

      // Check if it's a credit item: numbered topic, quiz, lecture, live class, or study material
      const isNumbered = CURRICULUM_TITLE_REGEX.test(rawText);
      const isQuiz = rawText.toLowerCase().includes('quiz') || href.includes('/mod/quiz/');
      const isLecture = href.includes('/mod/page/') || href.includes('/mod/lesson/') || href.includes('/mod/book/');
      const isLiveClass = href.includes('/mod/googlemeet/') || /live\s*class/i.test(rawText);
      const isResource = href.includes('/mod/resource/') || /study\s*material|syllabus|glossary|audio\s*slm/i.test(rawText);

      if (!isNumbered && !isQuiz && !isLecture && !isLiveClass && !isResource) {
        return;
      }

      if (seenHrefs.has(href)) return;
      seenHrefs.add(href);

      const hasCheckmark = rawText.includes('✓') || rawText.includes('\u2713') || rawText.includes('\u2714') ||
        (typeof node.querySelector === 'function' && node.querySelector('.fa-check, .completion-check, .activity-completed') !== null) ||
        Boolean(typeof node.getAttribute === 'function' && node.getAttribute('aria-label') && (node.getAttribute('aria-label').includes('Completed') || node.getAttribute('aria-label').includes('Done')));

      const isExplicitPending = rawText.startsWith('○') || rawText.startsWith('o ') || rawText.startsWith('O ') || rawText.includes('\u25CB') ||
        (typeof node.querySelector === 'function' && node.querySelector('.fa-circle-o, .fa-circle-thin') !== null) ||
        Boolean(typeof node.getAttribute === 'function' && node.getAttribute('aria-label') && (node.getAttribute('aria-label').includes('Not completed') || node.getAttribute('aria-label').includes('To do')));

      // Check if this is an imperfect practice quiz that student still needs to master (Target: 100%)
      let hasImperfectPracticeScore = false;
      const quizId = (href.match(/[?&]id=([0-9]+)/) || [])[1] || '';
      if (isQuiz && quizId && typeof localStorage !== 'undefined') {
        try {
          const outcomeRaw = localStorage.getItem(`sp_quiz_outcome_${quizId}`);
          if (outcomeRaw) {
            const outcome = JSON.parse(outcomeRaw);
            // Only treat the quiz as "not mastered" once a real grade has been recorded.
            // (Fresh outcome records exist before the first attempt and must not mark an
            // untouched quiz as imperfect, or curriculum navigation would loop on it.)
            if (typeof outcome.score === 'number' && !outcome.isPerfect && !outcome.isHighStakes && !outcome.accepted) {
              hasImperfectPracticeScore = true;
            }
          }
        } catch (e) {}
      }

      const isCompleted = hasCheckmark && !isExplicitPending && !hasImperfectPracticeScore;

      const isCurrent = (node.classList && node.classList.contains('active')) || 
                        (typeof node.getAttribute === 'function' && node.getAttribute('aria-current') === 'true') ||
                        isUrlActive(href, currentUrl);

      items.push({
        title: rawText.replace(/^[✓○\s]+|^o(?=\s)/, '').trim(),
        rawTitle: rawText,
        href,
        isQuiz,
        isLecture,
        isCompleted,
        isCurrent,
        element: node
      });
    });

    // Determine current & next activity
    let currentIndex = items.findIndex(it => it.isCurrent);
    if (currentIndex === -1 && currentUrl) {
      currentIndex = items.findIndex(it => isUrlActive(it.href, currentUrl));
    }
    if (currentIndex === -1 && typeof doc.querySelector === 'function') {
      const headingEl = doc.querySelector('.page-header-headings h1, #region-main h2, h1');
      const headingNorm = headingEl ? (headingEl.innerText || headingEl.textContent || '').toLowerCase().replace(/\s+/g, ' ').trim() : '';
      if (headingNorm && headingNorm.length >= 4) {
        currentIndex = items.findIndex(it => {
          const t = it.title.toLowerCase().replace(/\s+/g, ' ').trim();
          return t && (t === headingNorm || headingNorm.includes(t) || t.includes(headingNorm));
        });
      }
    }
    const courseCtxRaw = typeof doc.querySelector === 'function' ? extractCourseContext(doc) : '';
    const courseCtxKey = (courseCtxRaw.split('>')[0] || 'default').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 48);
    if (currentIndex === -1 && currentUrl && /\/mod\/quiz\/(?:review|attempt|summary)\.php/i.test(currentUrl) && typeof sessionStorage !== 'undefined') {
      try {
        const savedIdx = parseInt(sessionStorage.getItem(`sp_curr_idx_${courseCtxKey}`) || '', 10);
        if (Number.isFinite(savedIdx) && savedIdx >= 0 && savedIdx < items.length) {
          currentIndex = savedIdx;
        }
      } catch (e) {}
    }
    if (currentIndex >= 0 && typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.setItem(`sp_curr_idx_${courseCtxKey}`, String(currentIndex));
      } catch (e) {}
    }

    const currentItem = currentIndex >= 0 ? items[currentIndex] : null;
    const nextItem = currentIndex >= 0 && currentIndex + 1 < items.length ? items[currentIndex + 1] : null;

    return {
      items,
      currentItem,
      nextItem,
      totalCount: items.length
    };
  }

  function hasPassiveViewCompletion(doc = document) {
    const candidates = Array.from(doc.querySelectorAll('.badge, .completion-info, [data-region="completion-info"], span, div'));
    for (const el of candidates) {
      const txt = (el.innerText || el.textContent || '').trim();
      if (/done:\s*view/i.test(txt)) {
        return true;
      }
    }
    return false;
  }

  // Removes the "Grade to pass: 15.00 out of 30.00" threshold phrase from a node's text instead
  // of discarding the whole node. Moodle sometimes wraps both the threshold and the real
  // "Highest grade: 21.00 / 30.00" inside the same container div, which previously made the
  // grade completely undetectable.
  function stripPassThreshold(raw) {
    return String(raw || '')
      .replace(/grade\s*to\s*pass\s*:?\s*[0-9\.]+\s*(?:out\s*of|\/)\s*[0-9\.]+\.?/gi, ' ')
      .replace(/passing\s*grade\s*:?\s*[0-9\.]+\s*(?:out\s*of|\/)\s*[0-9\.]+\.?/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractQuizGrade(doc = document) {
    const textNodes = Array.from(doc.querySelectorAll('h2, h3, h4, p, div.feedback, .quizinfo, .generaltable, .box, div, td, th'));

    // Priority 1: Search specifically for "Highest grade", "Final grade", "Your final grade for this quiz is", or "Overall grade"
    // after masking out the "Grade to pass: 15.00 out of 30.00" threshold text.
    for (const node of textNodes) {
      const txt = stripPassThreshold(node.innerText || node.textContent);
      if (!txt) continue;
      const match = txt.match(/(?:highest\s*grade|final\s*grade|overall\s*grade|your\s*final\s*grade[^0-9]*)[^0-9]*(?:is|:)?\s*([0-9\.]+)\s*(?:\/|\s*out of\s*)\s*([0-9\.]+)/i);
      if (match) {
        const score = parseFloat(match[1]);
        const total = parseFloat(match[2]);
        const percentage = total > 0 ? (score / total) * 100 : 0;
        const isPerfect = total > 0 && Math.abs(score - total) < 0.01;
        return {
          hasGrade: true,
          score,
          total,
          percentage,
          isPerfect,
          gradeText: `${score} / ${total}`
        };
      }
    }

    // Priority 2: Fallback for other grade labels (pass threshold already masked out)
    for (const node of textNodes) {
      const txt = stripPassThreshold(node.innerText || node.textContent);
      if (!txt) continue;
      const match = txt.match(/(?:your\s*grade|grade)[^0-9]*(?:is|:)?\s*([0-9\.]+)\s*(?:\/|\s*out of\s*)\s*([0-9\.]+)/i);
      if (match) {
        const score = parseFloat(match[1]);
        const total = parseFloat(match[2]);
        const percentage = total > 0 ? (score / total) * 100 : 0;
        const isPerfect = total > 0 && Math.abs(score - total) < 0.01;
        return {
          hasGrade: true,
          score,
          total,
          percentage,
          isPerfect,
          gradeText: `${score} / ${total}`
        };
      }
    }

    return { hasGrade: false, score: 0, total: 0, percentage: 0, isPerfect: false, gradeText: '' };
  }

  function extractQuizAttemptsHistory(doc = document) {
    const rows = Array.from(doc.querySelectorAll('.generaltable tbody tr, .quizattemptsummary tbody tr, table tr'));
    const attempts = [];
    const seenAttemptNumbers = new Set();

    rows.forEach((tr) => {
      const text = stripPassThreshold(tr.innerText || tr.textContent || '');
      if (!/attempt\s*\d+/i.test(text)) return;

      const marksMatch = text.match(/marks?[^0-9\n]*([0-9\.]+)\s*(?:\/|\s*out of\s*)\s*([0-9\.]+)/i);
      const gradeMatch = text.match(/grade[^0-9\n]*([0-9\.]+)\s*(?:\/|\s*out of\s*)\s*([0-9\.]+)/i);
      const ratioFallback = !marksMatch && !gradeMatch ? text.match(/\b([0-9]+\.[0-9]+|[0-9]{1,3})\s*\/\s*([0-9]+\.[0-9]+|[0-9]{1,3})\b(?!\s*\/\s*\d)/) : null;

      const attemptMatch = text.match(/attempt\s*([0-9]+)/i);
      const attemptNum = attemptMatch ? parseInt(attemptMatch[1], 10) : attempts.length + 1;

      if ((marksMatch || gradeMatch || ratioFallback) && !seenAttemptNumbers.has(attemptNum)) {
        seenAttemptNumbers.add(attemptNum);
        const primary = marksMatch || gradeMatch || ratioFallback;
        const score = parseFloat(primary[1]);
        const total = parseFloat(primary[2]);
        attempts.push({
          attemptNumber: attemptNum,
          score,
          total,
          percentage: total > 0 ? (score / total) * 100 : 0,
          gradeText: gradeMatch ? `${gradeMatch[1]}/${gradeMatch[2]}` : `${score}/${total}`
        });
      }
    });

    // Fallback: Card or Div layout in Moodle Boost (AMIGO wraps each Attempt inside a card header + nested table)
    if (attempts.length === 0) {
      const candidateDivs = Array.from(doc.querySelectorAll('.card, section, div, td, table')).filter(el => {
        if (typeof el.closest === 'function' && el.closest('#nav-drawer, .drawer-content, .courseindex, #course-index')) {
          return false;
        }
        const headers = Array.from(el.querySelectorAll('h2, h3, h4, h5, th, strong, b, .card-title, .card-header, caption'));
        const matchingAttemptNums = new Set();
        headers.forEach(h => {
          const hTxt = (h.innerText || h.textContent || '').trim();
          const m = hTxt.length <= 48 ? hTxt.match(/^\s*attempt\s*([0-9]+)\b/i) : null;
          if (m) matchingAttemptNums.add(parseInt(m[1], 10));
        });
        // Reject broad wrapper ancestors containing multiple attempt cards; accept card matching exactly 1 attempt
        return matchingAttemptNums.size === 1;
      });

      // Keep strictly innermost card containers so outer #region-main wrappers containing "Highest grade" / "Grade to pass" never eclipse the attempt card
      const innermostDivs = candidateDivs.filter(el =>
        !candidateDivs.some(other => other !== el && typeof el.contains === 'function' && el.contains(other))
      );

      innermostDivs.forEach((div) => {
        const txt = stripPassThreshold(div.innerText || div.textContent || '');
        const attemptMatch = txt.match(/attempt\s*([0-9]+)/i);
        const attemptNum = attemptMatch ? parseInt(attemptMatch[1], 10) : attempts.length + 1;
        if (seenAttemptNumbers.has(attemptNum)) return;

        const marksMatch = txt.match(/marks?[^0-9\n]*([0-9\.]+)\s*(?:out of|\/)\s*([0-9\.]+)/i);
        const gradeMatch = txt.match(/grade[^0-9\n]*([0-9\.]+)\s*(?:out of|\/)\s*([0-9\.]+)/i);
        if (marksMatch || gradeMatch) {
          seenAttemptNumbers.add(attemptNum);
          const primary = marksMatch || gradeMatch;
          const score = parseFloat(primary[1]);
          const total = parseFloat(primary[2]);
          attempts.push({
            attemptNumber: attemptNum,
            score,
            total,
            percentage: total > 0 ? (score / total) * 100 : 0,
            gradeText: gradeMatch ? `${gradeMatch[1]}/${gradeMatch[2]}` : `${score}/${total}`
          });
        }
      });
    }

    // Sort by attempt number ascending
    attempts.sort((a, b) => a.attemptNumber - b.attemptNumber);

    // --- Phase 144: Enhanced Stagnation & Regression Detection (Normalized by Percentage) ---
    let isStagnant = false;
    let consecutiveStagnantCount = 0;
    let consecutiveZeroCount = 0;
    let scoreRegressed = false;
    let bestScore = 0;
    let bestPercentage = 0;

    // Compute best historical score & percentage
    for (const a of attempts) {
      if (a.score > bestScore) bestScore = a.score;
      if (a.percentage > bestPercentage) bestPercentage = a.percentage;
    }
    // Count trailing zero-score attempts (from newest backward)
    for (let i = attempts.length - 1; i >= 0; i--) {
      if (attempts[i].percentage < 0.01) {
        consecutiveZeroCount++;
      } else {
        break;
      }
    }

    if (attempts.length >= 2) {
      const last = attempts[attempts.length - 1];
      const prev = attempts[attempts.length - 2];

      // Classic stagnation: two equal consecutive percentages (not perfect)
      if (Math.abs(last.percentage - prev.percentage) < 0.5 && last.percentage < 99) {
        consecutiveStagnantCount = 1;
        if (attempts.length >= 3) {
          const prev2 = attempts[attempts.length - 3];
          if (Math.abs(prev.percentage - prev2.percentage) < 0.5) {
            consecutiveStagnantCount = 2;
          }
        }
        isStagnant = true;
      }

      // Score regression: latest percentage is less than 50% of the best historical percentage
      if (bestPercentage > 0 && last.percentage < bestPercentage * 0.5 && last.percentage < 99) {
        scoreRegressed = true;
      }
    }

    return {
      attempts,
      totalAttempts: attempts.length,
      isStagnant,
      consecutiveStagnantCount,
      consecutiveZeroCount,
      scoreRegressed,
      bestScore,
      lastAttempt: attempts.length > 0 ? attempts[attempts.length - 1] : null
    };
  }

  function extractSectionCode(text) {
    const m = String(text || '').match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
    return m ? m[1] : '';
  }

  function getCourseStorageKey(courseContext) {
    const raw = String(courseContext || '');
    const codeMatch = raw.match(/\b([A-Z]{2,6}\d{2,4})\b/);
    if (codeMatch) {
      return `sp_course_kb_${codeMatch[1].toLowerCase()}`;
    }
    const base = raw.split('>')[0].replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase().slice(0, 48);
    return `sp_course_kb_${base || 'default'}`;
  }

  function extractSameOriginIframeUrls(doc = document, baseUrl = (typeof window !== 'undefined' ? window.location.href : '')) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const mainRoot = doc.querySelector('#region-main [role="main"], #region-main .generalbox, #region-main .no-overflow, #region-main') || doc.body;
    if (!mainRoot || typeof mainRoot.querySelectorAll !== 'function') return [];

    const urls = [];
    const seen = new Set();
    let baseOrigin = '';
    try {
      baseOrigin = baseUrl ? new URL(baseUrl).origin : '';
    } catch (e) {}

    Array.from(mainRoot.querySelectorAll('iframe[src], frame[src], embed[src], object[data]')).forEach((fr) => {
      const src = (fr.getAttribute('src') || fr.getAttribute('data') || '').trim();
      if (!src || src.startsWith('javascript:') || src.startsWith('about:')) return;
      try {
        const resolved = new URL(src, baseUrl || 'https://amigo.amityonline.com');
        if (baseOrigin && resolved.origin !== baseOrigin) return;
        if (/\.(?:pdf|mp4|webm|mp3|wav|zip|png|jpe?g|gif|webp|docx?|pptx?)(?:$|[?#])/i.test(resolved.pathname || '')) return;
        const href = resolved.href;
        if (!seen.has(href)) {
          seen.add(href);
          urls.push(href);
        }
      } catch (e) {}
    });
    return urls;
  }

  function extractLectureDigest(doc = document, extraDocs = []) {
    if (!doc || typeof doc.querySelector !== 'function') return null;

    const courseContext = extractCourseContext(doc);
    const titleEl = doc.querySelector('.page-header-headings h2, #region-main h2, #region-main h1, .breadcrumb li:last-child, h2, h1');
    const activityTitle = titleEl ? (titleEl.innerText || titleEl.textContent || '').trim() : (doc.title ? doc.title.split('|')[0].trim() : '');
    const sectionCode = extractSectionCode(activityTitle) || extractSectionCode(courseContext) || extractSectionCode(doc.title || '');

    const mainRoot = doc.querySelector('#region-main [role="main"], #region-main .generalbox, #region-main .no-overflow, #region-main') || doc.body;
    if (!mainRoot || typeof mainRoot.querySelectorAll !== 'function') {
      return null;
    }

    const noiseSelector = '#nav-drawer, .drawer-content, .courseindex, #course-index, .activity-navigation, .completion-info, footer, header, nav, script, style';
    const blocks = Array.from(mainRoot.querySelectorAll('h1, h2, h3, h4, p, li, dt, dd, td, th, pre, blockquote'));
    // Also harvest same-origin embedded SLM iframes (both live frames & explicitly supplied fetched iframe Docs)
    try {
      const iframes = Array.from(mainRoot.querySelectorAll('iframe'));
      for (const fr of iframes) {
        try {
          const iDoc = fr.contentDocument || (fr.contentWindow && fr.contentWindow.document);
          if (iDoc && iDoc.body && typeof iDoc.body.querySelectorAll === 'function') {
            blocks.push(...Array.from(iDoc.body.querySelectorAll('h1, h2, h3, h4, p, li, dt, dd, td, th, pre, blockquote')));
          }
        } catch (crossOriginErr) {}
      }
      if (Array.isArray(extraDocs)) {
        for (const eDoc of extraDocs) {
          const eRoot = eDoc && (eDoc.body || eDoc);
          if (eRoot && typeof eRoot.querySelectorAll === 'function') {
            blocks.push(...Array.from(eRoot.querySelectorAll('h1, h2, h3, h4, p, li, dt, dd, td, th, pre, blockquote')));
          }
        }
      }
    } catch (e) {}
    const seen = new Set();
    const highSignal = [];
    const standardLines = [];

    blocks.forEach((el) => {
      if (typeof el.closest === 'function' && el.closest(noiseSelector)) return;
      const txt = (el.innerText || el.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
      if (txt.length < 15 || seen.has(txt)) return;
      if (/^(done:\s*view|mark as done|back|next|previous|jump to|feedback)/i.test(txt)) return;
      seen.add(txt);

      const tag = (el.tagName || '').toUpperCase();
      const hasStrong = typeof el.querySelector === 'function' && Boolean(el.querySelector('strong, b'));
      if (/^H[1-4]$/.test(tag) || hasStrong || /\b(?:is defined as|refers to|stands for|means|consists of|types of|advantage|disadvantage|principle|layer|protocol)\b/i.test(txt)) {
        highSignal.push(txt);
      } else {
        standardLines.push(txt);
      }
    });

    const ordered = [...highSignal, ...standardLines];
    if (ordered.length === 0) return null;

    let digest = '';
    for (const line of ordered) {
      if ((digest.length + line.length + 3) > 12000) break;
      digest += (digest ? '\n- ' : '- ') + line;
    }

    if (!digest) return null;

    return {
      courseKey: getCourseStorageKey(courseContext),
      courseContext,
      activityTitle,
      sectionCode,
      digest,
      capturedAt: Date.now()
    };
  }

  return {
    parseMoodleQuestions,
    extractCourseContext,
    detectPageMode,
    parseCurriculum,
    hasPassiveViewCompletion,
    extractQuizGrade,
    extractQuizAttemptsHistory,
    extractSectionCode,
    getCourseStorageKey,
    extractSameOriginIframeUrls,
    extractLectureDigest
  };
});
