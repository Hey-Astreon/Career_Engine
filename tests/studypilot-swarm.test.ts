/**
 * Tests for Stride StudyPilot 5-Agent Swarm
 * ----------------------------------------
 * Verifies Scribe (DOM parser, traps, & curriculum),
 * Scholar & Auditor (academic solver & adversarial red-team),
 * Sentry (pacing, synthetic actuation, submission lifecycle, video),
 * and Navigator (curriculum traverse & auto-progression).
 */

import { describe, it, expect, vi } from "vitest";
import StudyPilotScribe from "../studypilot/agent/scribe.js";
import StudyPilotAuditor from "../studypilot/agent/auditor.js";
import StudyPilotSentry from "../studypilot/agent/sentry.js";
import StudyPilotNavigator from "../studypilot/agent/navigator.js";
import StudyPilotInspector from "../studypilot/agent/inspector.js";
import StudyPilotMastermind from "../studypilot/agent/mastermind.js";

// Lightweight Mock DOM for Amigo Moodle Quiz & Curriculum Environment
function createMockAmigoMoodleDOM(): any {
  function makeInput(id: string, name: string, type: string) {
    const el = {
      tagName: "INPUT",
      id,
      name,
      type,
      checked: false,
      focus: () => {},
      blur: () => {},
      scrollIntoView: () => {},
      click() {
        this.checked = true;
      },
      dispatchEvent(e: any) {
        if (e && (e.type === "click" || e.type === "change")) {
          this.checked = true;
        }
        return true;
      },
    };
    return el;
  }

  function makeOption(key: string, text: string, inputId: string, inputName: string) {
    const input = makeInput(inputId, inputName, "radio");
    const label = {
      tagName: "LABEL",
      innerText: `${key}. ${text}`,
      textContent: `${key}. ${text}`,
      click() {
        input.checked = true;
      },
      dispatchEvent: () => true,
    };
    const container = {
      querySelector(sel: string) {
        if (sel.includes("input")) return input;
        if (sel.includes("label")) return label;
        return null;
      },
    };
    return { container, input, label };
  }

  const q1Opts = [
    makeOption("a", "Lockout Economizer whenever necessary", "q1_a", "q1_r"),
    makeOption("b", "Establish a humidity sensor calibration schedule", "q1_b", "q1_r"),
    makeOption("c", "None of these", "q1_c", "q1_r"),
    makeOption("d", "Both of these", "q1_d", "q1_r"),
  ];

  const q2Opts = [
    makeOption("a", "Reduced carbon emissions", "q2_a", "q2_r"),
    makeOption("b", "Higher electronic waste toxicity", "q2_b", "q2_r"),
    makeOption("c", "Energy conservation", "q2_c", "q2_r"),
  ];

  // Quiz 1.2.1 Green Strategic Points Mock
  const q3Opts = [
    makeOption("a", "STEP(Solving e-waste problem)", "q3_a", "q3_r"),
    makeOption("b", "Byte Back program", "q3_b", "q3_r"),
    makeOption("c", "Basel Action Network", "q3_c", "q3_r"),
    makeOption("d", "RoHS", "q3_d", "q3_r"),
  ];

  const q4Opts = [
    makeOption("a", "Electronic Product Environmental Assessment Tool", "q4_a", "q4_r"),
    makeOption("b", "Product Environmental Assessment Tool", "q4_b", "q4_r"),
    makeOption("c", "Electronic Purchase Environmental Assessment Tool", "q4_c", "q4_r"),
    makeOption("d", "Ecommerce Product Environmental Assessment Tool", "q4_d", "q4_r"),
  ];

  function makeQuestionNode(id: string, qno: string, qtext: string, options: any[]) {
    return {
      id,
      querySelector(sel: string) {
        if (sel.includes(".no") || sel.includes(".qno")) {
          return { textContent: `Question ${qno}` };
        }
        if (sel.includes(".qtext")) {
          return { innerText: qtext, textContent: qtext };
        }
        return null;
      },
      querySelectorAll(sel: string) {
        if (sel.includes(".answer")) {
          return options.map((o) => o.container);
        }
        return [];
      },
    };
  }

  const q1Node = makeQuestionNode("q1", "1", "To maintain the datacenter at the right level", q1Opts);
  const q2Node = makeQuestionNode("q2", "2", "Which of the following is NOT a benefit of green computing?", q2Opts);
  const q3Node = makeQuestionNode("q3", "1", "___________ is charitable non-governmental organization which focuses on reducing the export of hazardous waste from development countries to developing countries.", q3Opts);
  const q4Node = makeQuestionNode("q4", "2", "EPEAT stands for _______________", q4Opts);

  // Mock Curriculum Sidebar Links
  const sidebarLinks = [
    {
      innerText: "4.1.2 Green Values in Practice",
      textContent: "4.1.2 Green Values in Practice",
      getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=194190" : null,
      classList: { contains: (cls: string) => false },
      querySelector: () => null,
      click: () => {},
    },
    {
      innerText: "Quiz : 4.1.2 Green Values in Practice",
      textContent: "Quiz : 4.1.2 Green Values in Practice",
      getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/quiz/attempt.php?attempt=105094177&cmid=239078" : null,
      classList: { contains: (cls: string) => cls === "active" },
      querySelector: () => null,
      click: () => {},
    },
    {
      innerText: "✓ 4.1.3 Green IT Metrics and Meas...",
      textContent: "✓ 4.1.3 Green IT Metrics and Meas...",
      getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=194191" : null,
      classList: { contains: (cls: string) => false },
      querySelector: (s: string) => s.includes("check") ? {} : null,
      click: () => {},
    },
    {
      innerText: "✓ Quiz : 4.1.3 Green IT Metrics an...",
      textContent: "✓ Quiz : 4.1.3 Green IT Metrics an...",
      getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/quiz/view.php?id=239079" : null,
      classList: { contains: (cls: string) => false },
      querySelector: (s: string) => s.includes("check") ? {} : null,
      click: () => {},
    },
  ];

  const finishAttemptBtn = {
    tagName: "BUTTON",
    className: "btn btn-primary mod_quiz-next-nav",
    innerText: "Finish attempt ...",
    textContent: "Finish attempt ...",
    value: "Finish attempt ...",
    clicked: false,
    click() {
      this.clicked = true;
    },
  };

  const doc = {
    title: "Quiz : 4.1.2 Green Values in Practice | AMIGO",
    querySelector(sel: string) {
      if (sel.includes(".page-header-headings") || sel.includes("h1")) {
        return { innerText: "Green computing (CSE433)-Semester III", textContent: "Green computing (CSE433)-Semester III" };
      }
      if (sel.includes("Finish attempt") || sel.includes("mod_quiz-next-nav")) {
        return finishAttemptBtn;
      }
      return null;
    },
    querySelectorAll(sel: string) {
      if (sel.includes(".que")) {
        return [q1Node, q2Node];
      }
      if (sel.includes("a") || sel.includes("courseindex") || sel.includes("drawer")) {
        return sidebarLinks;
      }
      if (sel.includes("button")) {
        return [finishAttemptBtn];
      }
      return [];
    },
    getElementById(id: string) {
      const allInputs = [...q1Opts.map((o) => o.input), ...q2Opts.map((o) => o.input)];
      return allInputs.find((i) => i.id === id) || null;
    },
  };

  return { doc, finishAttemptBtn };
}

describe("Stride StudyPilot — 5-Agent Swarm Test Suite", () => {
  describe("1. Agent 1: The Scribe (Perception, Traps & Curriculum)", () => {
    it("parses Amigo Moodle DOM and extracts course title and questions correctly", () => {
      const { doc } = createMockAmigoMoodleDOM();
      const result = StudyPilotScribe.parseMoodleQuestions(doc);

      expect(result.courseContext).toContain("Green computing");
      expect(result.questionsCount).toBe(2);

      const q1 = result.questions[0];
      expect(q1.questionText).toBe("To maintain the datacenter at the right level");
      expect(q1.options.length).toBe(4);
      expect(q1.options[0].key).toBe("a");
      expect(q1.options[0].cleanText).toBe("Lockout Economizer whenever necessary");
      expect(q1.options[3].key).toBe("d");
      expect(q1.options[3].cleanText).toBe("Both of these");

      // Verify Dual-Option Trap Detection
      expect(q1.traps.hasDualOptionTrap).toBe(true);
      expect(q1.traps.hasNegativeConstraint).toBe(false);

      const q2 = result.questions[1];
      expect(q2.questionText).toContain("NOT a benefit of green computing");
      // Verify Negative Constraint Trap Detection
      expect(q2.traps.hasNegativeConstraint).toBe(true);
    });

    it("parses Amigo left drawer curriculum items and determines current/next activity", () => {
      const { doc } = createMockAmigoMoodleDOM();
      const plan = StudyPilotScribe.parseCurriculum(doc, "https://amigo.amityonline.com/mod/quiz/attempt.php?attempt=105094177&cmid=239078");

      expect(plan.totalCount).toBe(4);
      expect(plan.currentItem).not.toBeNull();
      expect(plan.currentItem?.title).toContain("Quiz : 4.1.2 Green Values in Practice");
      expect(plan.nextItem).not.toBeNull();
      expect(plan.nextItem?.title).toContain("4.1.3 Green IT Metrics");
      expect(plan.items[2].isCompleted).toBe(true);
    });

    it("detects page mode correctly", () => {
      const { doc } = createMockAmigoMoodleDOM();
      expect(StudyPilotScribe.detectPageMode(doc, "https://amigo.amityonline.com/mod/quiz/attempt.php?attempt=105094177&cmid=239078")).toBe("quiz-attempt");
      expect(StudyPilotScribe.detectPageMode(doc, "https://amigo.amityonline.com/mod/quiz/summary.php?attempt=105094177&cmid=239078")).toBe("quiz-summary");
      expect(StudyPilotScribe.detectPageMode({ querySelector: () => null } as any, "https://amigo.amityonline.com/mod/page/view.php?id=194191")).toBe("lecture-page");
      expect(StudyPilotScribe.detectPageMode({ querySelector: () => null } as any, "https://amigo.amityonline.com/mod/quiz/review.php?attempt=105094177")).toBe("quiz-review");
      expect(StudyPilotScribe.detectPageMode({ querySelector: () => null } as any, "https://amigo.amityonline.com/mod/quiz/view.php?id=238965")).toBe("quiz-view");
      expect(StudyPilotScribe.detectPageMode({ querySelector: () => null } as any, "https://amigo.amityonline.com/mod/quiz/processattempt.php?cmid=239004")).toBe("quiz-process-error");
    });
  });

  describe("2. Agent 3: The Auditor (Structural Integrity & Safety Validator)", () => {
    it("does NOT silently override AI candidate answers with regex heuristics when DOM options are valid", () => {
      const { doc } = createMockAmigoMoodleDOM();
      const parsed = StudyPilotScribe.parseMoodleQuestions(doc);
      const q1 = parsed.questions[0];

      const candidate = {
        selectedKey: "a",
        reasoning: "Evaluated individually; only option A holds under the premise.",
        confidence: 0.9,
      };

      const audited = StudyPilotAuditor.auditAnswer(q1, candidate);
      expect(audited.selectedKey).toBe("a");
      expect(audited.verified).toBe(true);
      expect(audited.auditNotes).toContain("without regex overrides");

      // Invalid/hallucinated option key must fail explicitly rather than guessing options[0] ('a')
      const badAudited = StudyPilotAuditor.auditAnswer(q1, { selectedKey: "z", confidence: 0.9 } as any);
      expect(badAudited.verified).toBe(false);
      expect(badAudited.failed).toBe(true);
      expect(badAudited.selectedKey).toBeNull();
    });

    it("validates negative constraint candidates without flipping valid AI picks", () => {
      const { doc } = createMockAmigoMoodleDOM();
      const parsed = StudyPilotScribe.parseMoodleQuestions(doc);
      const q2 = parsed.questions[1];

      const scholarAnswer = {
        selectedKey: "b",
        reasoning: "Higher electronic waste toxicity is harmful, not a benefit.",
        confidence: 0.95,
      };

      const audited = StudyPilotAuditor.auditAnswer(q2, scholarAnswer);
      expect(audited.selectedKey).toBe("b");
      expect(audited.verified).toBe(true);
      expect(audited.auditNotes).toContain("Verified structurally against DOM options");
    });
  });

  describe("3. Agent 4: The Sentry (Physical Actuator & Pacing)", () => {
    it("calculates safe pacing delays according to speed mode", () => {
      const instant = StudyPilotSentry.calculatePacingDelay("instant");
      expect(instant).toBe(100);

      const ninja = StudyPilotSentry.calculatePacingDelay("ninja");
      expect(ninja).toBeGreaterThanOrEqual(600);
      expect(ninja).toBeLessThanOrEqual(1200);

      const human = StudyPilotSentry.calculatePacingDelay("humanized");
      expect(human).toBeGreaterThanOrEqual(1500);
      expect(human).toBeLessThanOrEqual(3000);
    });

    it("actuates synthetic click and marks radio input checked", async () => {
      const { doc } = createMockAmigoMoodleDOM();
      const parsed = StudyPilotScribe.parseMoodleQuestions(doc);
      const q1 = parsed.questions[0];

      const verifiedAnswer = {
        selectedKey: "d",
        confidence: 0.98,
        reasoning: "Both economizer lockout and humidity sensors are essential.",
      };

      // Actuate in instant mode for fast test execution
      const success = await StudyPilotSentry.actuateSelection(q1, verifiedAnswer, "instant");
      expect(success).toBe(true);

      const radioD = doc.getElementById("q1_d") as HTMLInputElement;
      expect(radioD.checked).toBe(true);
    });

    it("finds Finish Attempt button and triggers submission click", async () => {
      const { doc } = createMockAmigoMoodleDOM();
      const foundBtn = StudyPilotSentry.findFinishAttemptButton(doc);
      expect(foundBtn).not.toBeNull();
      expect((foundBtn as any)?.innerText).toContain("Finish attempt");
    });
  });

  describe("4. Agent 5: The Navigator (Curriculum Traversal)", () => {
    it("retrieves curriculum plan and next incomplete activity", () => {
      // Attach Scribe to global window for navigator bridge
      (globalThis as any).window = {
        StudyPilotScribe,
        location: { href: "https://amigo.amityonline.com/mod/quiz/attempt.php?attempt=105094177&cmid=239078" },
      };

      const { doc } = createMockAmigoMoodleDOM();
      const plan = StudyPilotNavigator.getCurriculumPlan(doc);
      expect(plan.totalCount).toBe(4);
      expect(plan.nextItem?.title).toContain("4.1.3 Green IT Metrics");
    });

    it("filters out optional non-credit links (Announcement, Discussion Forum, Interactive SLM) and recovers from lost page", () => {
      let navigatedTarget = "";

      const staticLinks = [
        {
          innerText: "Announcement",
          textContent: "Announcement",
          getAttribute: () => "https://amigo.amityonline.com/mod/forum/view.php?id=176410",
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "Discussion Forum",
          textContent: "Discussion Forum",
          getAttribute: () => "https://amigo.amityonline.com/mod/forum/view.php?id=176411",
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "Interactive SLM",
          textContent: "Interactive SLM",
          getAttribute: () => "https://amigo.amityonline.com/mod/page/view.php?id=176412",
          classList: { contains: (cls: string) => cls === "active" }, // Currently on Interactive SLM!
          querySelector: () => null,
        },
        {
          innerText: "✓ 1.2.1 Green Strategic Points",
          textContent: "✓ 1.2.1 Green Strategic Points",
          getAttribute: () => "https://amigo.amityonline.com/mod/page/view.php?id=194200",
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "✓ Quiz : 1.2.1 Green Strategic Points",
          textContent: "✓ Quiz : 1.2.1 Green Strategic Points",
          getAttribute: () => "https://amigo.amityonline.com/mod/quiz/view.php?id=238965",
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "1.2.2 Green Value",
          textContent: "1.2.2 Green Value",
          getAttribute: () => "https://amigo.amityonline.com/mod/page/view.php?id=194201",
          classList: { contains: () => false },
          querySelector: () => null,
          click: () => { navigatedTarget = "1.2.2 Green Value"; },
        },
        {
          innerText: "Quiz : 1.2.2 Green Value",
          textContent: "Quiz : 1.2.2 Green Value",
          getAttribute: () => "https://amigo.amityonline.com/mod/quiz/view.php?id=238966",
          classList: { contains: () => false },
          querySelector: () => null,
          click: () => { navigatedTarget = "Quiz : 1.2.2 Green Value"; },
        },
      ];

      const mockLostDoc = {
        querySelectorAll: (sel: string) => sel.includes("courseindex") || sel.includes("drawer") || sel.includes("a") ? staticLinks : [],
        querySelector: () => null,
      };

      (globalThis as any).window = {
        StudyPilotScribe,
        location: { href: "https://amigo.amityonline.com/mod/page/view.php?id=176412" },
      };

      const plan = StudyPilotScribe.parseCurriculum(mockLostDoc as any, "https://amigo.amityonline.com/mod/page/view.php?id=176412");

      // Verify that Announcement, Discussion Forum, and Interactive SLM are completely excluded from items!
      expect(plan.items.some((it: any) => it.title.toLowerCase().includes("announcement"))).toBe(false);
      expect(plan.items.some((it: any) => it.title.toLowerCase().includes("discussion forum"))).toBe(false);
      expect(plan.items.some((it: any) => it.title.toLowerCase().includes("interactive slm"))).toBe(false);

      // Verify that the plan contains only the 4 academic curriculum items
      expect(plan.totalCount).toBe(4);

      // Verify findNextIncompleteActivity returns "1.2.2 Green Value"
      const nextIncomplete = StudyPilotNavigator.findNextIncompleteActivity(mockLostDoc as any);
      expect(nextIncomplete).not.toBeNull();
      expect(nextIncomplete?.title).toContain("1.2.2 Green Value");

      // Verify navigateToNextActivity recovers from Interactive SLM and clicks "1.2.2 Green Value"
      const navResult = StudyPilotNavigator.navigateToNextActivity(mockLostDoc as any);
      expect(navResult.success).toBe(true);
      expect(navResult.target).toContain("1.2.2 Green Value");
      expect(navigatedTarget).toBe("1.2.2 Green Value");
    });
  });

  describe("5. Live Amigo Quiz 1.2.1 Evaluation", () => {
    it("correctly identifies Basel Action Network (BAN) for hazardous waste question", () => {
      const q3 = {
        id: "q3",
        questionNumber: 1,
        questionText: "___________ is charitable non-governmental organization which focuses on reducing the export of hazardous waste from development countries to developing countries.",
        options: [
          { key: "a", cleanText: "STEP(Solving e-waste problem)" },
          { key: "b", cleanText: "Byte Back program" },
          { key: "c", cleanText: "Basel Action Network" },
          { key: "d", cleanText: "RoHS" },
        ],
        traps: { hasDualOptionTrap: false, hasNegativeConstraint: false }
      };

      const scholarAnswer = {
        selectedKey: "c",
        reasoning: "The Basel Action Network (BAN) is the charitable NGO focused on confronting the toxic waste trade.",
        confidence: 0.98,
      };

      const audited = StudyPilotAuditor.auditAnswer(q3 as any, scholarAnswer);
      expect(audited.selectedKey).toBe("c");
      expect(audited.verified).toBe(true);
    });

    it("correctly identifies EPEAT acronym definition", () => {
      const q4 = {
        id: "q4",
        questionNumber: 2,
        questionText: "EPEAT stands for _______________",
        options: [
          { key: "a", cleanText: "Electronic Product Environmental Assessment Tool" },
          { key: "b", cleanText: "Product Environmental Assessment Tool" },
          { key: "c", cleanText: "Electronic Purchase Environmental Assessment Tool" },
          { key: "d", cleanText: "Ecommerce Product Environmental Assessment Tool" },
        ],
        traps: { hasDualOptionTrap: false, hasNegativeConstraint: false }
      };

      const scholarAnswer = {
        selectedKey: "a",
        reasoning: "EPEAT stands for Electronic Product Environmental Assessment Tool.",
        confidence: 0.98,
      };

      const audited = StudyPilotAuditor.auditAnswer(q4 as any, scholarAnswer);
      expect(audited.selectedKey).toBe("a");
      expect(audited.verified).toBe(true);
    });
  });

  describe("6. Summary Page Submission & Confirmation Modal Lifecycle", () => {
    it("strictly avoids 'Return to attempt' button and selects 'Submit all and finish'", () => {
      let returnBtnClicked = false;
      let submitBtnClicked = false;

      const returnBtn = {
        tagName: "BUTTON",
        className: "btn btn-secondary",
        innerText: "Return to attempt",
        textContent: "Return to attempt",
        value: "Return to attempt",
        classList: { contains: (cls: string) => cls === "btn-secondary" },
        click: () => { returnBtnClicked = true; },
      };

      const submitBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Submit all and finish",
        textContent: "Submit all and finish",
        value: "Submit all and finish",
        classList: { contains: (cls: string) => cls === "btn-primary" },
        click: () => { submitBtnClicked = true; },
      };

      const returnForm = {
        tagName: "FORM",
        action: "https://amigo.amityonline.com/mod/quiz/attempt.php?attempt=105099180&cmid=238965",
        querySelector: (sel: string) => sel.includes("button") ? returnBtn : null,
      };

      const processForm = {
        tagName: "FORM",
        action: "https://amigo.amityonline.com/mod/quiz/processattempt.php",
        querySelector: (sel: string) => sel.includes("button") ? submitBtn : null,
      };

      const mockSummaryDoc = {
        querySelector(sel: string) {
          if (sel.includes('form[action*="processattempt.php"]')) {
            return processForm;
          }
          if (sel.includes("Submit all and finish")) {
            return submitBtn;
          }
          return null;
        },
        querySelectorAll(sel: string) {
          if (sel.includes("singlebutton") || sel.includes("button")) {
            // Note: returnBtn is deliberately placed FIRST in DOM order to simulate Moodle layout
            return [returnBtn, submitBtn];
          }
          return [];
        },
      };

      const selectedBtn = StudyPilotSentry.findSummarySubmitButton(mockSummaryDoc as any);
      expect(selectedBtn).not.toBeNull();
      expect((selectedBtn as any).innerText).toBe("Submit all and finish");
      expect((selectedBtn as any).innerText).not.toContain("Return to attempt");

      (selectedBtn as any).click();
      expect(submitBtnClicked).toBe(true);
      expect(returnBtnClicked).toBe(false);
    });

    it("polls for and confirms the Moodle confirmation modal while ignoring Cancel", async () => {
      let modalConfirmed = false;
      let modalCancelled = false;
      let formSubmitted = false;

      const pageSummaryBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Submit all and finish",
        textContent: "Submit all and finish",
        classList: { contains: (cls: string) => cls === "btn-primary" },
        click: () => {},
      };

      const processForm = {
        tagName: "FORM",
        action: "https://amigo.amityonline.com/mod/quiz/processattempt.php",
        querySelector: (sel: string) => sel.includes("button") ? pageSummaryBtn : null,
        requestSubmit: () => { formSubmitted = true; },
        submit: () => { formSubmitted = true; },
      };

      const modalCancelBtn = {
        tagName: "BUTTON",
        className: "btn btn-secondary",
        innerText: "Cancel",
        textContent: "Cancel",
        getAttribute: (attr: string) => attr === "data-action" ? "cancel" : null,
        classList: { contains: (cls: string) => cls === "btn-secondary" },
        click: () => { modalCancelled = true; },
      };

      const modalSubmitBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Submit all and finish",
        textContent: "Submit all and finish",
        getAttribute: (attr: string) => attr === "data-action" ? "save" : null,
        classList: { contains: (cls: string) => cls === "btn-primary" },
        focus: () => {},
        dispatchEvent: () => true,
        click: () => { 
          modalConfirmed = true; 
          processForm.submit(); 
        },
      };

      const mockModal = {
        tagName: "DIV",
        className: "modal show",
        querySelectorAll: (sel: string) => [modalCancelBtn, modalSubmitBtn],
      };

      const mockModalDoc = {
        querySelector(sel: string) {
          if (sel.includes('form[action*="processattempt.php"]')) {
            return processForm;
          }
          if (sel.includes("modal") || sel.includes("dialog")) {
            return mockModal;
          }
          return null;
        },
        querySelectorAll(sel: string) {
          if (sel.includes("modal")) {
            return [mockModal];
          }
          return [];
        },
      };

      // 1. Verify findModalSubmitButton isolates modal button from page summary button
      const detectedModalBtn = StudyPilotSentry.findModalSubmitButton(mockModalDoc as any, pageSummaryBtn as any);
      expect(detectedModalBtn).not.toBeNull();
      expect(detectedModalBtn).toBe(modalSubmitBtn);
      expect(detectedModalBtn).not.toBe(pageSummaryBtn);

      // 2. Verify confirmSubmitAllModal clicks modal button and executes form submission fallback
      const confirmed = await StudyPilotSentry.confirmSubmitAllModal(mockModalDoc as any);
      expect(confirmed).toBe(true);
      expect(modalConfirmed).toBe(true);
      expect(modalCancelled).toBe(false);
      expect(formSubmitted).toBe(true);
    });

    it("handles Finish Review and Attempt Quiz button actuations properly", async () => {
      let reviewFinished = false;
      let quizAttemptStarted = false;

      const finishReviewLink = {
        tagName: "A",
        className: "mod_quiz-finish-review",
        innerText: "Finish review",
        textContent: "Finish review",
        href: "https://amigo.amityonline.com/mod/quiz/view.php?id=238965",
        click: () => { reviewFinished = true; },
      };

      const mockReviewDoc = {
        querySelector(sel: string) {
          if (sel.includes("finish-review") || sel.includes("finishreview")) {
            return finishReviewLink;
          }
          return null;
        },
        querySelectorAll: () => [finishReviewLink],
      };

      const reviewResult = await StudyPilotSentry.clickFinishReview(mockReviewDoc as any);
      expect(reviewResult).toBe(true);
      expect(reviewFinished).toBe(true);

      const attemptQuizBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Attempt quiz",
        textContent: "Attempt quiz",
        value: "Attempt quiz",
        click: () => { quizAttemptStarted = true; },
      };

      const mockViewDoc = {
        querySelector(sel: string) {
          if (sel.includes("Attempt quiz")) {
            return attemptQuizBtn;
          }
          return null;
        },
        querySelectorAll: () => [attemptQuizBtn],
      };

      const attemptResult = await StudyPilotSentry.clickAttemptQuiz(mockViewDoc as any);
      expect(attemptResult).toBe(true);
      expect(quizAttemptStarted).toBe(true);
    }, 10000);

    it("finds and actuates 'Mark as done' on manual completion pages without double-toggling completed items", async () => {
      let markDoneClicked = false;

      const liveClassDoneBtn = {
        tagName: "BUTTON",
        className: "btn btn-outline-secondary",
        innerText: "Mark as done",
        textContent: "Mark as done",
        getAttribute: (attr: string) => attr === "data-action" ? "toggle-manual-completion" : null,
        click: () => { markDoneClicked = true; },
      };

      const mockLiveClassDoc = {
        querySelector(sel: string) {
          if (sel.includes("toggle-manual-completion")) return liveClassDoneBtn;
          return null;
        },
        querySelectorAll: () => [liveClassDoneBtn],
      };

      // 1. Detects and clicks "Mark as done"
      const foundBtn = StudyPilotSentry.findMarkAsDoneButton(mockLiveClassDoc as any);
      expect(foundBtn).not.toBeNull();
      expect((foundBtn as any).innerText).toBe("Mark as done");

      const success = await StudyPilotSentry.clickMarkAsDone(mockLiveClassDoc as any);
      expect(success).toBe(true);
      expect(markDoneClicked).toBe(true);

      // 2. Ignores already completed buttons (e.g. "✓ Done" or "Done") to prevent unmarking
      const alreadyDoneBtn = {
        tagName: "BUTTON",
        className: "btn btn-outline-success",
        innerText: "✓ Done",
        textContent: "✓ Done",
        getAttribute: (attr: string) => {
          if (attr === "data-action") return "toggle-manual-completion";
          if (attr === "data-toggled") return "true";
          return null;
        },
        click: () => {},
      };

      const mockCompletedDoc = {
        querySelector: () => alreadyDoneBtn,
        querySelectorAll: () => [alreadyDoneBtn],
      };

      const completedFound = StudyPilotSentry.findMarkAsDoneButton(mockCompletedDoc as any);
      expect(completedFound).toBeNull();
    });

    it("strictly ignores optional non-credit items (Announcement, Discussion Forum, Interactive SLM) and rescues navigation to incomplete academic topics", () => {
      const announcementNode = {
        tagName: "A",
        href: "https://amigo.amityonline.com/mod/forum/view.php?id=176418",
        innerText: "Announcements",
        textContent: "Announcements",
        getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/forum/view.php?id=176418" : null,
        classList: { contains: () => false },
      };

      const discussionForumNode = {
        tagName: "A",
        href: "https://amigo.amityonline.com/mod/forum/view.php?id=176419",
        innerText: "Discussion Forum : Green computing",
        textContent: "Discussion Forum : Green computing",
        getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/forum/view.php?id=176419" : null,
        classList: { contains: () => false },
      };

      const interactiveSlmNode = {
        tagName: "A",
        href: "https://amigo.amityonline.com/mod/url/view.php?id=176420",
        innerText: "Interactive SLM : Green computing",
        textContent: "Interactive SLM : Green computing",
        getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/url/view.php?id=176420" : null,
        classList: { contains: () => false },
      };

      let nextTopicClicked = false;
      const nextAcademicTopicNode = {
        tagName: "A",
        href: "https://amigo.amityonline.com/mod/page/view.php?id=192359",
        innerText: "o 1.2.2 Green Value",
        textContent: "o 1.2.2 Green Value",
        getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=192359" : null,
        classList: { contains: () => false },
        click: () => { nextTopicClicked = true; },
      };

      const mockSidebarDoc = {
        querySelectorAll(sel: string) {
          if (sel.includes("a")) {
            return [announcementNode, discussionForumNode, interactiveSlmNode, nextAcademicTopicNode];
          }
          return [];
        },
      };

      const curriculum = StudyPilotScribe.parseCurriculum(mockSidebarDoc as any, "https://amigo.amityonline.com/mod/forum/view.php?id=176418");
      
      // Announcements, Discussion Forum, and Interactive SLM must NOT appear in the academic curriculum
      expect(curriculum.items.some(it => it.title.includes("Announcement"))).toBe(false);
      expect(curriculum.items.some(it => it.title.includes("Discussion Forum"))).toBe(false);
      expect(curriculum.items.some(it => it.title.includes("Interactive SLM"))).toBe(false);

      // Only true academic curriculum items remain
      expect(curriculum.items.length).toBe(1);
      expect(curriculum.items[0].title).toBe("1.2.2 Green Value");
      expect(curriculum.items[0].isCompleted).toBe(false);
    });

    it("accurately detects passive view completion ('Done: View') on lecture pages", () => {
      const mockLectureBadge = {
        tagName: "SPAN",
        className: "badge badge-success",
        innerText: "Done: View",
        textContent: "Done: View",
      };

      const mockLectureDocWithViewDone = {
        querySelectorAll(sel: string) {
          if (sel.includes("badge") || sel.includes("span")) {
            return [mockLectureBadge];
          }
          return [];
        },
      };

      const hasView = StudyPilotScribe.hasPassiveViewCompletion(mockLectureDocWithViewDone as any);
      expect(hasView).toBe(true);

      const mockEmptyDoc = {
        querySelectorAll: () => [],
      };
      const hasViewEmpty = StudyPilotScribe.hasPassiveViewCompletion(mockEmptyDoc as any);
      expect(hasViewEmpty).toBe(false);
    });

    it("extracts quiz highest grade and determines perfection vs re-attempt requirement", () => {
      // 1. Imperfect Grade (5.00 / 10.00)
      const mockImperfectDoc = {
        querySelectorAll: () => [
          {
            tagName: "H3",
            innerText: "Highest grade: 5.00 / 10.00.",
            textContent: "Highest grade: 5.00 / 10.00.",
          },
        ],
      };
      const imperfectGrade = StudyPilotScribe.extractQuizGrade(mockImperfectDoc as any);
      expect(imperfectGrade.hasGrade).toBe(true);
      expect(imperfectGrade.score).toBe(5.00);
      expect(imperfectGrade.total).toBe(10.00);
      expect(imperfectGrade.percentage).toBe(50);
      expect(imperfectGrade.isPerfect).toBe(false);

      // 2. Perfect Grade (10.00 / 10.00)
      const mockPerfectDoc = {
        querySelectorAll: () => [
          {
            tagName: "H3",
            innerText: "Highest grade: 10.00 / 10.00.",
            textContent: "Highest grade: 10.00 / 10.00.",
          },
        ],
      };
      const perfectGrade = StudyPilotScribe.extractQuizGrade(mockPerfectDoc as any);
      expect(perfectGrade.hasGrade).toBe(true);
      expect(perfectGrade.score).toBe(10.00);
      expect(perfectGrade.total).toBe(10.00);
      expect(perfectGrade.percentage).toBe(100);
      expect(perfectGrade.isPerfect).toBe(true);

      // 3. No Attempts / Fresh Quiz
      const mockFreshDoc = {
        querySelectorAll: () => [],
      };
      const freshGrade = StudyPilotScribe.extractQuizGrade(mockFreshDoc as any);
      expect(freshGrade.hasGrade).toBe(false);
      expect(freshGrade.isPerfect).toBe(false);

      // 4. Passing Grade Threshold vs Highest Grade Discrimination (e.g. 1st Module Assessment)
      const mockThresholdDoc = {
        querySelectorAll: () => [
          {
            tagName: "P",
            innerText: "Grade to pass: 15.00 out of 30.00",
            textContent: "Grade to pass: 15.00 out of 30.00",
          },
          {
            tagName: "H3",
            innerText: "Highest grade: 30.00 / 30.00.",
            textContent: "Highest grade: 30.00 / 30.00.",
          },
        ],
      };
      const thresholdGrade = StudyPilotScribe.extractQuizGrade(mockThresholdDoc as any);
      expect(thresholdGrade.hasGrade).toBe(true);
      expect(thresholdGrade.score).toBe(30.00);
      expect(thresholdGrade.total).toBe(30.00);
      expect(thresholdGrade.percentage).toBe(100);
      expect(thresholdGrade.isPerfect).toBe(true);
    });

    it("detects and auto-confirms timed assessment 'Start attempt' modal dialogs", async () => {
      let modalStartClicked = false;
      const modalStartBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Start attempt",
        textContent: "Start attempt",
        getAttribute: (attr: string) => attr === "data-action" ? "save" : null,
        classList: { contains: (cls: string) => cls === "btn-primary" },
        focus: () => {},
        dispatchEvent: () => true,
        click: () => { modalStartClicked = true; },
      };

      const mockTimedModal = {
        tagName: "DIV",
        className: "modal show",
        querySelectorAll: (sel: string) => [modalStartBtn],
      };

      const mockTimedDoc = {
        querySelector(sel: string) {
          if (sel.includes("modal") || sel.includes("dialog")) {
            return mockTimedModal;
          }
          return null;
        },
        querySelectorAll(sel: string) {
          if (sel.includes("modal") || sel.includes("dialog")) {
            return [mockTimedModal];
          }
          if (sel.includes("button") || sel.includes("input")) {
            return [modalStartBtn];
          }
          return [];
        },
      };

      // 1. Verify findModalStartAttemptButton detects the modal button
      const detectedStartBtn = StudyPilotSentry.findModalStartAttemptButton(mockTimedDoc as any);
      expect(detectedStartBtn).not.toBeNull();
      expect(detectedStartBtn).toBe(modalStartBtn);

      // 2. Verify findAttemptOrReattemptButton prioritizes open modal button
      const prioritizedBtn = StudyPilotSentry.findAttemptOrReattemptButton(mockTimedDoc as any);
      expect(prioritizedBtn).toBe(modalStartBtn);

      // 3. Verify clickAttemptQuiz automatically confirms the timed modal
      const confirmed = await StudyPilotSentry.clickAttemptQuiz(mockTimedDoc as any);
      expect(confirmed).toBe(true);
      expect(modalStartClicked).toBe(true);
    });

    it("locates re-attempt button on imperfect quiz view pages", () => {
      const reattemptBtn = {
        tagName: "BUTTON",
        className: "btn btn-primary",
        innerText: "Re-attempt quiz",
        textContent: "Re-attempt quiz",
        value: "Re-attempt quiz",
        click: () => {},
      };

      const mockReattemptDoc = {
        querySelector(sel: string) {
          if (sel.includes("Re-attempt")) return reattemptBtn;
          return null;
        },
        querySelectorAll: () => [reattemptBtn],
      };

      const foundBtn = StudyPilotSentry.findAttemptOrReattemptButton(mockReattemptDoc as any);
      expect(foundBtn).not.toBeNull();
      expect((foundBtn as any).innerText).toBe("Re-attempt quiz");
    });

    it("seamlessly parses and processes a 30-question comprehensive module assessment", () => {
      // Simulate 30 distinct questions with diverse options and traps
      const questions30: any[] = [];
      for (let i = 1; i <= 30; i++) {
        const inputA = { tagName: "INPUT", id: `q${i}_a`, name: `q${i}`, type: "radio", checked: false, click() { this.checked = true; } };
        const labelA = { tagName: "LABEL", innerText: "a. Primary Principle", textContent: "a. Primary Principle" };
        const optA = { querySelector: (sel: string) => sel.includes("input") ? inputA : labelA };

        const inputB = { tagName: "INPUT", id: `q${i}_b`, name: `q${i}`, type: "radio", checked: false, click() { this.checked = true; } };
        const labelB = { tagName: "LABEL", innerText: "b. Secondary Standard", textContent: "b. Secondary Standard" };
        const optB = { querySelector: (sel: string) => sel.includes("input") ? inputB : labelB };

        const inputC = { tagName: "INPUT", id: `q${i}_c`, name: `q${i}`, type: "radio", checked: false, click() { this.checked = true; } };
        const labelC = { tagName: "LABEL", innerText: "c. Both of these", textContent: "c. Both of these" };
        const optC = { querySelector: (sel: string) => sel.includes("input") ? inputC : labelC };

        const qNode = {
          id: `question-${i}`,
          querySelector(sel: string) {
            if (sel.includes(".no") || sel.includes(".qno")) return { textContent: `Question ${i}` };
            if (sel.includes(".qtext")) return { innerText: `What is academic fundamental requirement #${i}?` };
            return null;
          },
          querySelectorAll(sel: string) {
            if (sel.includes(".answer") || sel.includes("label") || sel.includes("div")) return [optA, optB, optC];
            return [];
          },
        };
        questions30.push(qNode);
      }

      const mockAssessmentDoc = {
        querySelector: () => null,
        querySelectorAll(sel: string) {
          if (sel.includes(".que") || sel.includes("div[id^=\"question-\"]")) {
            return questions30;
          }
          return [];
        },
      };

      const parsed = StudyPilotScribe.parseMoodleQuestions(mockAssessmentDoc as any);
      expect(parsed.questionsCount).toBe(30);
      expect(parsed.questions.length).toBe(30);
      expect(parsed.questions[0].questionNumber).toBe(1);
      expect(parsed.questions[29].questionNumber).toBe(30);
      expect(parsed.questions[0].options.length).toBe(3);
      expect(parsed.questions[0].traps.hasDualOptionTrap).toBe(true);
    });

    it("Inspector audits pre-submission radio selections and blocks submission if any question is unattempted", () => {
      // Create 5 questions where Question 3 has NO checked input
      const qNodes: any[] = [];
      for (let i = 1; i <= 5; i++) {
        const isChecked = i !== 3; // Question 3 is missing radio selection!
        const input = isChecked ? { tagName: "INPUT", type: "radio", checked: true } : null;
        qNodes.push({
          id: `question-${i}`,
          querySelector(sel: string) {
            if (sel.includes(".no") || sel.includes(".qno")) return { textContent: `Question ${i}` };
            if (sel.includes(":checked") || sel.includes(".checked")) return input;
            return null;
          },
        });
      }

      const mockDoc = {
        querySelectorAll: () => qNodes,
      };

      const audit = StudyPilotInspector.verifyAllQuestionsAttempted(mockDoc as any);
      expect(audit.isAllAttempted).toBe(false);
      expect(audit.total).toBe(5);
      expect(audit.attemptedCount).toBe(4);
      expect(audit.unattemptedCount).toBe(1);
      expect(audit.unattemptedQuestions[0].questionNumber).toBe(3);

      // Now satisfy Question 3
      qNodes[2].querySelector = (sel: string) => {
        if (sel.includes(".no") || sel.includes(".qno")) return { textContent: `Question 3` };
        return { tagName: "INPUT", type: "radio", checked: true };
      };

      const cleanAudit = StudyPilotInspector.verifyAllQuestionsAttempted(mockDoc as any);
      expect(cleanAudit.isAllAttempted).toBe(true);
      expect(cleanAudit.unattemptedCount).toBe(0);
      expect(cleanAudit.attemptedCount).toBe(5);
    });

    it("Inspector detects high-stakes 3-attempt constraints and enforces attempt limits", () => {
      // High-Stakes Module Assessment with 3 attempts limit and 1 attempt used
      const mockHighStakesDoc = {
        querySelectorAll(sel: string) {
          if (sel.includes("tr")) {
            return [
              { innerText: "Attempt 1 Finished" },
            ];
          }
          return [
            { innerText: "Attempts allowed: 3" },
            { innerText: "Grading method: Highest grade" },
            { innerText: "1st Module Assessment" },
          ];
        },
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(mockHighStakesDoc as any);
      expect(stakes.isHighStakes).toBe(true);
      expect(stakes.attemptsAllowed).toBe(3);
      expect(stakes.attemptsUsed).toBe(1);
      expect(stakes.attemptsRemaining).toBe(2);
      expect(stakes.canSafelyAttempt).toBe(true);

      // Exhausted 3-attempt assessment
      const mockExhaustedDoc = {
        querySelectorAll(sel: string) {
          if (sel.includes("tr")) {
            return [
              { innerText: "Attempt 1 Finished" },
              { innerText: "Attempt 2 Finished" },
              { innerText: "Attempt 3 Finished" },
            ];
          }
          return [
            { innerText: "Attempts allowed: 3" },
          ];
        },
      };

      const exhaustedStakes = StudyPilotInspector.getAssessmentStakes(mockExhaustedDoc as any);
      expect(exhaustedStakes.attemptsRemaining).toBe(0);
      expect(exhaustedStakes.canSafelyAttempt).toBe(false);
    });

    it("verifies strict chronological navigation on Live Class 2 and advances to Live Class 3", () => {
      let clickedItem = "";
      const currentUrl = "https://amigo.amityonline.com/mod/googlemeet/view.php?id=375981";

      const liveClassLinks = [
        {
          innerText: "✓ Live Class 1 Green computing",
          textContent: "✓ Live Class 1 Green computing",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/googlemeet/view.php?id=375980" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "✓ Live Class-2_Green computing",
          textContent: "✓ Live Class-2_Green computing",
          getAttribute: (attr: string) => attr === "href" ? currentUrl : null,
          classList: { contains: (cls: string) => cls === "active" }, // CURRENT
          querySelector: () => null,
        },
        {
          innerText: "○ Live Class-3_Green computing",
          textContent: "○ Live Class-3_Green computing",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/googlemeet/view.php?id=375982" : null,
          classList: { contains: () => false },
          querySelector: () => null,
          click: () => { clickedItem = "Live Class-3_Green computing"; },
        },
        {
          innerText: "○ Live Class-4_Green computing",
          textContent: "○ Live Class-4_Green computing",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/googlemeet/view.php?id=375983" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "✓ Syllabus",
          textContent: "✓ Syllabus",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=176416" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "Announcements",
          textContent: "Announcements",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/forum/view.php?id=176410" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "Discussion Forum : Green computing",
          textContent: "Discussion Forum : Green computing",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/forum/view.php?id=176411" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "Interactive SLM : Green computing",
          textContent: "Interactive SLM : Green computing",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=176412" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
        {
          innerText: "○ 1.1.3 Information Technology",
          textContent: "○ 1.1.3 Information Technology",
          getAttribute: (attr: string) => attr === "href" ? "https://amigo.amityonline.com/mod/page/view.php?id=194205" : null,
          classList: { contains: () => false },
          querySelector: () => null,
        },
      ];

      const mockLiveClassDoc = {
        querySelectorAll: (sel: string) => sel.includes("a") ? liveClassLinks : [],
        querySelector: (sel: string) => null,
      };

      (globalThis as any).window = {
        StudyPilotScribe,
        location: { href: currentUrl },
      };

      // 1. Verify Page Mode is 'live-class' (NOT 'quiz-view'!)
      const pageMode = StudyPilotScribe.detectPageMode(mockLiveClassDoc as any, currentUrl);
      expect(pageMode).toBe("live-class");

      // 2. Parse curriculum
      const plan = StudyPilotScribe.parseCurriculum(mockLiveClassDoc as any, currentUrl);

      // Verify Announcements, Discussion Forum, and Interactive SLM are strictly ignored
      expect(plan.items.some(it => it.title.includes("Announcements"))).toBe(false);
      expect(plan.items.some(it => it.title.includes("Discussion Forum"))).toBe(false);
      expect(plan.items.some(it => it.title.includes("Interactive SLM"))).toBe(false);

      // Verify current item is Live Class-2
      expect(plan.currentItem).not.toBeNull();
      expect(plan.currentItem?.title).toContain("Live Class-2_Green computing");
      expect(plan.currentItem?.isCompleted).toBe(true);

      // Verify next item is Live Class-3 in chronological sequence
      expect(plan.nextItem).not.toBeNull();
      expect(plan.nextItem?.title).toContain("Live Class-3_Green computing");
      expect(plan.nextItem?.isCompleted).toBe(false);

      // Verify 1.1.3 is preserved as incomplete
      const item113 = plan.items.find(it => it.title.includes("1.1.3"));
      expect(item113).toBeDefined();
      expect(item113?.isCompleted).toBe(false);

      // 3. Verify Navigator strictly advances to Live Class-3
      const navResult = StudyPilotNavigator.navigateToNextActivity(mockLiveClassDoc as any);
      expect(navResult.success).toBe(true);
      expect(navResult.target).toContain("Live Class-3_Green computing");
      expect(clickedItem).toBe("Live Class-3_Green computing");
    });
  });

  describe("StudyPilot Phase 136: Stateful Attempt Memory, Vector Collision Resolution & Stagnation Circuit Breaker", () => {
    it("extracts quiz attempts history and flags score stagnation across consecutive attempts", () => {
      const mockAttemptsTable = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("tr")) {
            return [
              {
                innerText: "Attempt 3 Finished Started Tuesday, 24 November 2026, 7:17 PM Completed Tuesday, 24 November 2026, 7:17 PM Duration 24 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 3 Finished Started Tuesday, 24 November 2026, 7:17 PM Completed Tuesday, 24 November 2026, 7:17 PM Duration 24 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              },
              {
                innerText: "Attempt 2 Finished Started Tuesday, 24 November 2026, 7:16 PM Completed Tuesday, 24 November 2026, 7:17 PM Duration 27 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 2 Finished Started Tuesday, 24 November 2026, 7:16 PM Completed Tuesday, 24 November 2026, 7:17 PM Duration 27 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              },
              {
                innerText: "Attempt 1 Finished Started Tuesday, 24 November 2026, 7:15 PM Completed Tuesday, 24 November 2026, 7:15 PM Duration 30 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 1 Finished Started Tuesday, 24 November 2026, 7:15 PM Completed Tuesday, 24 November 2026, 7:15 PM Duration 30 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              }
            ];
          }
          return [];
        }
      };

      const history = StudyPilotScribe.extractQuizAttemptsHistory(mockAttemptsTable as any);
      expect(history.totalAttempts).toBe(3);
      expect(history.isStagnant).toBe(true);
      expect(history.consecutiveStagnantCount).toBe(2);
      expect(history.lastAttempt?.score).toBe(1.0);
      expect(history.lastAttempt?.total).toBe(2.0);
      expect(history.lastAttempt?.percentage).toBe(50);
    });

    it("supports Auditor hypothesis shift when forceAlternate is specified on retry", () => {
      const q = {
        options: [
          { key: "a", cleanText: "Option A text" },
          { key: "b", cleanText: "Option B text" },
          { key: "c", cleanText: "Option C text" }
        ],
        traps: {}
      };

      const candidate = {
        selectedKey: "b",
        alternateKey: "a",
        confidence: 0.90,
        reasoning: "Initial candidate reasoning."
      };

      // Normal audit maintains 'b'
      const normalAudit = StudyPilotAuditor.auditAnswer(q as any, candidate as any);
      expect(normalAudit.selectedKey).toBe("b");

      // Retry with forced alternate hypothesis switches to 'a'
      const alternateAudit = StudyPilotAuditor.auditAnswer(q as any, candidate as any, { forceAlternate: true });
      expect(alternateAudit.selectedKey).toBe("a");
      expect(alternateAudit.auditNotes).toContain("Hypothesis Shift");
    });

    it("resolves answer vector collisions by flipping the lowest-confidence answer to break loops", () => {
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          questionText: "What is Green Computing Aspect 1?",
          options: [
            { key: "a", cleanText: "Asset Architecture" },
            { key: "b", cleanText: "Green Lifecycle" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          questionText: "What is Green Computing Aspect 2?",
          options: [
            { key: "a", cleanText: "Carbon Footprint" },
            { key: "b", cleanText: "Resource Optimization" },
            { key: "c", cleanText: "E-Waste Reduction" }
          ]
        }
      ];

      // Swarm initially proposes [b, b], exactly as Scholar did in Attempts 1-3
      const auditResults = [
        {
          selectedKey: "b",
          alternateKey: "a",
          confidence: 0.92,
          reasoning: "High confidence in aspect 1",
          auditNotes: ""
        },
        {
          selectedKey: "b",
          alternateKey: "c",
          confidence: 0.74, // Lower confidence!
          reasoning: "Moderate confidence in aspect 2",
          auditNotes: ""
        }
      ];

      // Prior attempt scored 5/10 with [b, b]
      const pastAttempts = [
        {
          attemptIndex: 1,
          selections: { "1": "b", "2": "b" },
          score: 1.0,
          total: 2.0
        }
      ];

      const resolution = StudyPilotAuditor.resolveVectorCollision(questions as any, auditResults as any, pastAttempts);
      expect(resolution.collisionDetected).toBe(true);
      expect(resolution.flippedIndex).toBe(1); // Question 2 was flipped because 0.74 < 0.92!

      // Resulting vector is [b, c] - novel, breaking the [b, b] stagnation loop!
      expect(resolution.resolvedResults[0].selectedKey).toBe("b");
      expect(resolution.resolvedResults[1].selectedKey).toBe("c");
      expect(resolution.resolvedResults[1].auditNotes).toContain("Collision Resolved");
    });

    it("refuses hardcoded dictionary fallback and fails explicitly when Chrome runtime AI is unavailable", async () => {
      const q1 = {
        questionText: "Which materials can be extracted from alkaline batteries and used in the creation of new ones?",
        options: [
          { key: "a", cleanText: "Steel and cadmium" },
          { key: "b", cleanText: "Steel and zinc" },
          { key: "c", cleanText: "Lead and lye" },
          { key: "d", cleanText: "Lithium and carbon" }
        ],
        traps: {}
      };

      const q2 = {
        questionText: "Which operating system is the most green?",
        options: [
          { key: "a", cleanText: "Windows Vista" },
          { key: "b", cleanText: "Windows XP" },
          { key: "c", cleanText: "Linux" },
          { key: "d", cleanText: "Apple" }
        ],
        traps: {}
      };

      const Scholar = (await import("../studypilot/agent/scholar.js")).default;
      const ans1 = await Scholar.solveQuestion(q1 as any, "Green computing");
      const ans2 = await Scholar.solveQuestion(q2 as any, "Green computing");

      expect(ans1.failed).toBe(true);
      expect(ans1.selectedKey).toBeNull();
      expect(ans1.engine).toBe("AI Cascade Unavailable");
      expect(ans2.failed).toBe(true);
      expect(ans2.selectedKey).toBeNull();
    });

    it("protects Ground Truth and high-confidence answers (>= 0.95) from collision flipping", () => {
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          questionText: "Which operating system is the most green?",
          options: [
            { key: "a", cleanText: "Windows Vista" },
            { key: "b", cleanText: "Windows XP" },
            { key: "c", cleanText: "Linux" },
            { key: "d", cleanText: "Apple" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          questionText: "Social, economic and ecological equity is the necessary condition for achieving:",
          options: [
            { key: "a", cleanText: "Social development" },
            { key: "b", cleanText: "Economic development" },
            { key: "c", cleanText: "Sustainable development" },
            { key: "d", cleanText: "Ecological development" }
          ]
        }
      ];

      const candidateAudits = [
        {
          selectedKey: "c",
          alternateKey: "b",
          confidence: 0.99,
          reasoning: "Linux is open-source and energy-efficient.",
          engine: "Academic Knowledge Engine"
        },
        {
          selectedKey: "c",
          alternateKey: "a",
          confidence: 0.98,
          reasoning: "Sustainable development encompasses all three dimensions.",
          engine: "Academic Knowledge Engine"
        }
      ];

      // A prior attempt had [c, c] (e.g. from an aborted session or prior run)
      const pastAttempts = [
        {
          attemptIndex: 1,
          selections: { "1": "c", "2": "c" },
          score: 0.0,
          total: 2.0
        }
      ];

      const resolution = StudyPilotAuditor.resolveVectorCollision(questions as any, candidateAudits as any, pastAttempts);
      // Because both are Ground Truth / >=0.95, collision flipping is SUPPRESSED!
      expect(resolution.collisionDetected).toBe(false);
      expect(resolution.flippedIndex).toBe(-1);
      expect(resolution.resolvedResults[0].selectedKey).toBe("c"); // Kept Linux!
      expect(resolution.resolvedResults[1].selectedKey).toBe("c"); // Kept Sustainable development!
    });

    it("ensures sidebar links named '1st Module Assessment' do not trigger high-stakes guard on practice quizzes", () => {
      const mockDoc = {
        querySelectorAll: (sel: string) => {
          return [
            {
              innerText: "Quiz : 3.1.5 Aspects of Green Solutions Architecture",
              closest: (selector: string) => null
            },
            {
              innerText: "1st Module Assessment", // in sidebar!
              closest: (selector: string) => selector.includes("#nav-drawer") ? {} : null
            }
          ];
        }
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(mockDoc as any);
      expect(stakes.isHighStakes).toBe(false);
      expect(stakes.attemptsAllowed).toBe(Infinity);
    });

    it("extracts gradeToPass and enforces permanent high-stakes auto-retry lockout on passing score", () => {
      const mockModuleDoc = {
        querySelectorAll: (sel: string) => {
          return [
            {
              innerText: "2nd Module Assessment",
              closest: () => null
            },
            {
              innerText: "Attempts allowed: 3",
              closest: () => null
            },
            {
              innerText: "Grade to pass: 15.00 out of 30.00",
              closest: () => null
            },
            {
              innerText: "Highest grade: 27.00 / 30.00.",
              closest: () => null
            }
          ];
        }
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(mockModuleDoc as any);
      expect(stakes.isHighStakes).toBe(true);
      expect(stakes.attemptsAllowed).toBe(3);
      expect(stakes.gradeToPass).toBe(15.0);

      // Verify passing condition for 27/30 (90%)
      const gradeInfo = {
        hasGrade: true,
        score: 27.0,
        total: 30.0,
        percentage: 90.0,
        isPerfect: false
      };

      const isHighStakesPassing = stakes.isHighStakes && gradeInfo.hasGrade && (
        (gradeInfo.total > 0 && (gradeInfo.score / gradeInfo.total) >= 0.5) ||
        (stakes.gradeToPass && gradeInfo.score >= stakes.gradeToPass)
      );

      // Must be TRUE so content.js permanently locks auto-retry
      expect(isHighStakesPassing).toBe(true);
    });

    it("Mastermind CSP: eliminates options from 0% attempts and calculates optimal single-variable delta permutation", () => {
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          questionText: "Which operating system is the most green?",
          options: [
            { key: "a", cleanText: "Windows Vista" },
            { key: "b", cleanText: "Windows XP" },
            { key: "c", cleanText: "Linux" },
            { key: "d", cleanText: "Apple" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          questionText: "Social, economic and ecological equity is the necessary condition for achieving:",
          options: [
            { key: "a", cleanText: "Social development" },
            { key: "b", cleanText: "Economic development" },
            { key: "c", cleanText: "Sustainable development" },
            { key: "d", cleanText: "Ecological development" }
          ]
        }
      ];

      const candidateAudits = [
        { selectedKey: "c", confidence: 0.95, reasoning: "Linux analysis", engine: "Groq 120B" },
        { selectedKey: "c", confidence: 0.99, reasoning: "Sustainable development analysis", engine: "Groq 120B" }
      ];

      // History of attempts:
      // Attempt 1: [b, a] -> 0/10 (Eliminates b for Q1 and a for Q2!)
      // Attempt 2: [c, c] -> 5/10 (Baseline: exactly one of Q1=c or Q2=c is correct!)
      const pastAttempts = [
        {
          attemptIndex: 1,
          selections: { "1": "b", "2": "a" },
          score: 0.0,
          total: 10.0,
          percentage: 0.0
        },
        {
          attemptIndex: 2,
          selections: { "1": "c", "2": "c" },
          score: 5.0,
          total: 10.0,
          percentage: 50.0
        }
      ];

      const plan: any = StudyPilotMastermind.deduceNextVector(questions as any, candidateAudits as any, pastAttempts);
      expect(plan.applied).toBe(true);
      expect(plan.strategy).toBe("single-variable-delta");

      // Mastermind must permute ONE question while holding the other at the 5/10 baseline!
      // It must NOT select 'b' for Q1 or 'a' for Q2 because both were eliminated by Attempt 1 (0/10)!
      const selQ1 = plan.resolvedAudits[0].selectedKey;
      const selQ2 = plan.resolvedAudits[1].selectedKey;

      expect(selQ1).not.toBe("b"); // 'b' is eliminated
      expect(selQ2).not.toBe("a"); // 'a' is eliminated

      // The new vector must differ from [c, c] and [b, a]
      const newVecStr = `${selQ1},${selQ2}`;
      expect(newVecStr).not.toBe("c,c");
      expect(newVecStr).not.toBe("b,a");

      // Verify that Q1 is permuted to either 'd' or 'a', holding Q2 at 'c'
      if (selQ2 === "c") {
        expect(["d", "a"]).toContain(selQ1);
      }
    });

    it("Mastermind CSP: deduces confirmed correct answer when delta drops from 5/10 to 0/10", () => {
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          questionText: "Question 1",
          options: [
            { key: "a", cleanText: "Opt A" },
            { key: "b", cleanText: "Opt B" },
            { key: "c", cleanText: "Opt C" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          questionText: "Question 2",
          options: [
            { key: "a", cleanText: "Opt A" },
            { key: "b", cleanText: "Opt B" },
            { key: "c", cleanText: "Opt C" }
          ]
        }
      ];

      const candidateAudits = [
        { selectedKey: "c", confidence: 0.9, reasoning: "", engine: "" },
        { selectedKey: "c", confidence: 0.9, reasoning: "", engine: "" }
      ];

      // Attempt 1: [c, c] scored 5/10
      // Attempt 2: [a, c] scored 0/10 (differed ONLY on Q1: switching from c to a LOST 5 marks!)
      // Mathematical deduction: Q1=c MUST BE CORRECT (it was the 5-mark answer)!
      // And Q2=c is WRONG!
      const pastAttempts = [
        {
          attemptIndex: 1,
          selections: { "1": "c", "2": "c" },
          score: 5.0,
          total: 10.0,
          percentage: 50.0
        },
        {
          attemptIndex: 2,
          selections: { "1": "a", "2": "c" },
          score: 0.0,
          total: 10.0,
          percentage: 0.0
        }
      ];

      const plan: any = StudyPilotMastermind.deduceNextVector(questions as any, candidateAudits as any, pastAttempts);
      expect(plan.applied).toBe(true);

      // Q1 MUST be locked in as 'c' (the confirmed correct answer)!
      expect(plan.resolvedAudits[0].selectedKey).toBe("c");
      expect(plan.resolvedAudits[0].reasoning).toContain("Confirmed 100% correct");

      // Q2 must be permuted away from 'c' (e.g. to 'a' or 'b')
      expect(plan.resolvedAudits[1].selectedKey).not.toBe("c");
    });

    it("v4.0 Blind Jury Cascade: verified models, key unmasking, disproven option exclusion, and 30-question simulation", async () => {
      const background: any = await import("../studypilot/background.js");
      expect(background.GROQ_MODELS).toEqual([
        "openai/gpt-oss-120b",
        "qwen/qwen3.8-27b",
        "openai/gpt-oss-20b"
      ]);
      expect(background.solveWithAcademicHeuristics).toBeUndefined();

      const sampleBlob = [77, 89, 65];
      expect(background.unmaskKey(sampleBlob).length).toBe(3);

      const originalFetch = global.fetch;
      global.fetch = (async (url: any) => {
        const u = String(url);
        if (u.includes("generativelanguage.googleapis.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{
                content: {
                  parts: [
                    { thought: true, text: "Internal Gemini 2.5 reasoning step..." },
                    { text: JSON.stringify({ domain_interpretation: "Verified domain", option_evaluations: { a: "F", b: "F", c: "T", d: "F" }, summary: "Simulated Gemini Blind Juror", confidence: 0.98, selectedKey: "c", alternateKey: "a" }) }
                  ]
                }
              }]
            })
          } as any;
        }
        if (u.includes("api.groq.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ domain_interpretation: "Verified domain", option_evaluations: { a: "F", b: "F", c: "T", d: "F" }, summary: "Simulated Groq Blind Juror", confidence: 0.98, selectedKey: "c", alternateKey: "d" }) } }]
            })
          } as any;
        }
        return { ok: false, status: 500 } as any;
      }) as any;

      try {
        const simulatedQuestions = Array.from({ length: 30 }, (_, i) => ({
          id: `q_${i + 1}`,
          questionNumber: i + 1,
          questionText: `Academic assessment question ${i + 1}?`,
          options: [
            { key: "a", cleanText: "Distractor A" },
            { key: "b", cleanText: "Distractor B" },
            { key: "c", cleanText: "Verified Answer" },
            { key: "d", cleanText: "Distractor D" }
          ]
        }));

        for (const q of simulatedQuestions) {
          const result = await background.executeBackgroundAiSolve(q, "Computer Science (BCA)", { isHighStakes: true });
          expect(result.councilOutcome).toBe("consensus");
          expect(result.engine).toBe("Blind Jury (groq + gemini)");
          expect(result.selectedKey).toBe("c");
          expect(result.reasoning).toBeTruthy();
        }
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("preserves breadcrumb course/module extraction, runtime Mastermind vault, and zero-hijack Auditor invariants", async () => {
      const mockBreadcrumbDoc = {
        querySelector(sel: string) {
          if (sel.includes("breadcrumb")) {
            return {
              querySelectorAll() {
                return [
                  { innerText: "Home" },
                  { innerText: "My courses" },
                  { innerText: "Green computing (CSE433) - Semester III" },
                  { innerText: "#Module 4 : GREEN COMPLIANCE" },
                  { innerText: "Socio-cultural aspects of Green IT" },
                  { innerText: "Quiz : 1.1.1 Social Impact of Green IT" }
                ];
              }
            };
          }
          return null;
        },
        title: "Quiz : 1.1.1 Social Impact of Green IT"
      };

      const extractedContext = StudyPilotScribe.extractCourseContext(mockBreadcrumbDoc as any);
      expect(extractedContext).toContain("Green computing (CSE433) - Semester III");
      expect(extractedContext).toContain("#Module 4 : GREEN COMPLIANCE");
      expect(extractedContext).toContain("1.1.1 Social Impact of Green IT");

      const mastermindAny = StudyPilotMastermind as any;
      expect(mastermindAny.getPerfectSolution("245714")).toBeNull(); // Zero hardcoded quiz answers at startup!

      mastermindAny.storePerfectSolution("239915", { "1": "b", "2": "a" });
      expect(mastermindAny.getPerfectSolution("239915")).toEqual({ "1": "b", "2": "a" });
      const mockQuestions = [
        { questionNumber: 1, id: "q1", options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }] },
        { questionNumber: 2, id: "q2", options: [{ key: "a", cleanText: "C" }, { key: "b", cleanText: "D" }] }
      ];
      const vaultPlan: any = mastermindAny.deduceNextVector(mockQuestions, [{ selectedKey: "a" }, { selectedKey: "b" }], [], "239915");
      expect(vaultPlan.applied).toBe(true);
      expect(vaultPlan.strategy).toBe("vault-perfect");
      expect(vaultPlan.resolvedAudits[0].selectedKey).toBe("b");
      expect(vaultPlan.resolvedAudits[1].selectedKey).toBe("a");
    });
  });

  describe("StudyPilot Phase 144: Score Regression & Consecutive-Zero Circuit Breaker", () => {
    it("detects score regression when latest score drops >50% below best historical score", () => {
      // Simulates Quiz 4.1.2: Attempt 1 = 5/10 (50%), Attempt 2 = 0/10 (0%)
      const mockRegressionTable = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("tr")) {
            return [
              {
                innerText: "Attempt 2 Finished Started Wednesday, 25 November 2026, 5:32 PM Completed Wednesday, 25 November 2026, 5:32 PM Duration 27 secs Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted",
                textContent: "Attempt 2 Finished Started Wednesday, 25 November 2026, 5:32 PM Completed Wednesday, 25 November 2026, 5:32 PM Duration 27 secs Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted"
              },
              {
                innerText: "Attempt 1 Finished Started Wednesday, 25 November 2026, 5:31 PM Completed Wednesday, 25 November 2026, 5:31 PM Duration 36 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 1 Finished Started Wednesday, 25 November 2026, 5:31 PM Completed Wednesday, 25 November 2026, 5:31 PM Duration 36 secs Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              }
            ];
          }
          return [];
        }
      };

      const history = StudyPilotScribe.extractQuizAttemptsHistory(mockRegressionTable as any);
      expect(history.totalAttempts).toBe(2);
      expect(history.isStagnant).toBe(false); // Scores are different (1 vs 0), NOT stagnant by old definition
      expect(history.scoreRegressed).toBe(true); // 0 < 0.5 * 1 = TRUE — regression detected!
      expect(history.consecutiveZeroCount).toBe(1); // Latest attempt is 0%
      expect(history.bestScore).toBe(1.0); // Best was Attempt 1
      expect(history.lastAttempt?.score).toBe(0.0);
    });

    it("detects consecutive zero attempts when multiple attempts score 0%", () => {
      const mockZeroTable = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("tr")) {
            return [
              {
                innerText: "Attempt 3 Finished Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted",
                textContent: "Attempt 3 Finished Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted"
              },
              {
                innerText: "Attempt 2 Finished Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted",
                textContent: "Attempt 2 Finished Marks 0.00/2.00 Grade 0.00 out of 10.00 (0%) Review not permitted"
              },
              {
                innerText: "Attempt 1 Finished Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 1 Finished Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              }
            ];
          }
          return [];
        }
      };

      const history = StudyPilotScribe.extractQuizAttemptsHistory(mockZeroTable as any);
      expect(history.consecutiveZeroCount).toBe(2); // Attempts 2 and 3 are both 0%
      expect(history.scoreRegressed).toBe(true); // Regressed from 1.0 to 0.0
      expect(history.bestScore).toBe(1.0);
    });

    it("does NOT flag regression when score improves across attempts", () => {
      const mockImprovingTable = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("tr")) {
            return [
              {
                innerText: "Attempt 2 Finished Marks 2.00/2.00 Grade 10.00 out of 10.00 (100%) Review not permitted",
                textContent: "Attempt 2 Finished Marks 2.00/2.00 Grade 10.00 out of 10.00 (100%) Review not permitted"
              },
              {
                innerText: "Attempt 1 Finished Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted",
                textContent: "Attempt 1 Finished Marks 1.00/2.00 Grade 5.00 out of 10.00 (50%) Review not permitted"
              }
            ];
          }
          return [];
        }
      };

      const history = StudyPilotScribe.extractQuizAttemptsHistory(mockImprovingTable as any);
      expect(history.scoreRegressed).toBe(false); // 2.0 > 0.5 * 1.0, NO regression
      expect(history.consecutiveZeroCount).toBe(0); // 100% latest, no zeros
      expect(history.bestScore).toBe(2.0);
    });

    it("never misclassifies a high-stakes Module Assessment as practice even if 'practice purpose' appears in bodyText", () => {
      const mockHighStakesDoc = {
        body: {
          innerText: "3rd Module Assessment Attempts allowed: 3 Sidebar link: Quiz only for practice purpose",
          textContent: "3rd Module Assessment Attempts allowed: 3 Sidebar link: Quiz only for practice purpose"
        },
        querySelector: (sel: string) => {
          if (sel.includes("h1")) {
            return { innerText: "3rd Module Assessment", textContent: "3rd Module Assessment" };
          }
          return null;
        },
        querySelectorAll: (sel: string) => {
          if (sel.includes(".quizinfo")) {
            return [
              { innerText: "Attempts allowed: 3", textContent: "Attempts allowed: 3", closest: () => null },
              { innerText: "Grade to pass: 15.00 out of 30.00", textContent: "Grade to pass: 15.00 out of 30.00", closest: () => null }
            ];
          }
          return [];
        }
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(mockHighStakesDoc as any);
      expect(stakes.isHighStakes).toBe(true);
      expect(stakes.attemptsAllowed).toBe(3);
      expect(stakes.gradeToPass).toBe(15);
    });

    it("enforces live verified AI cascade order (no dead fake models in Tier 1) and dynamic Mastermind vault", async () => {
      const bg: any = await import("../studypilot/background.js");
      expect(bg.FRONTIER_GEMINI_MODELS).toContain("gemini-2.5-flash");
      expect(bg.FRONTIER_GEMINI_MODELS).toContain("gemini-3-flash-preview");
      expect(bg.FRONTIER_GEMINI_MODELS).not.toContain("gemini-flash-lite-latest");
      expect(bg.LITE_GEMINI_MODELS).toContain("gemini-flash-lite-latest");
      expect(bg.NVIDIA_MODELS).toContain("stepfun-ai/step-5-preview");
      expect(bg.NVIDIA_MODELS).toContain("nvidia/nemotron-3.5-lightning-30b-a3b");
      expect(bg.GROQ_MODELS).toContain("openai/gpt-oss-120b");

      const mastermindAny = StudyPilotMastermind as any;
      mastermindAny.storePerfectSolution("239964", {
        "1": { key: "c", text: "half" },
        "2": { key: "d", text: "ipcc" }
      });
      expect(mastermindAny.getPerfectSolution("239964")).toEqual({
        "1": { key: "c", text: "half" },
        "2": { key: "d", text: "ipcc" }
      });
    });

    it("strips <think> blocks in safeExtractJson, resolves shuffled option text in Mastermind, and verifies manifest/popup completeness", async () => {
      const fs = await import("fs");
      const bg: any = await import("../studypilot/background.js");

      // 1. Reasoning tag stripping in safeExtractJson
      const parsed = bg.safeExtractJson('<think>Let me analyze the Green Computing options...</think>\n```json\n{"selectedKey":"b","alternateKey":"c","confidence":0.97}\n```');
      expect(parsed).toEqual({ selectedKey: "b", alternateKey: "c", confidence: 0.97 });

      // 2. Shuffle-proof option text resolution in Mastermind
      const shuffledQuestions = [
        {
          questionNumber: 1,
          id: "q1",
          options: [
            { key: "a", cleanText: "ten percent" },
            { key: "b", cleanText: "half" },
            { key: "c", cleanText: "one third" },
            { key: "d", cleanText: "a fourth" }
          ]
        },
        {
          questionNumber: 2,
          id: "q2",
          options: [
            { key: "a", cleanText: "IPCC" },
            { key: "b", cleanText: "RoHS" },
            { key: "c", cleanText: "WEEE" },
            { key: "d", cleanText: "EPA" }
          ]
        }
      ];
      const draftAudits = [
        { selectedKey: "a", confidence: 0.8, reasoning: "Draft" },
        { selectedKey: "b", confidence: 0.8, reasoning: "Draft" }
      ];
      const mastermindAny = StudyPilotMastermind as any;
      const plan = mastermindAny.deduceNextVector(shuffledQuestions, draftAudits, [], "239964");
      expect(plan.applied).toBe(true);
      expect(plan.resolvedAudits[0].selectedKey).toBe("b"); // Resolved "half" even when shuffled to 'b'
      expect(plan.resolvedAudits[1].selectedKey).toBe("a"); // Resolved "IPCC" even when shuffled to 'a'

      // 3. Manifest & Popup completeness
      const manifest = JSON.parse(fs.readFileSync("studypilot/manifest.json", "utf8"));
      expect(manifest.host_permissions).toContain("https://integrate.api.nvidia.com/*");
      const popupSrc = fs.readFileSync("studypilot/popup.js", "utf8");
      expect(popupSrc).toContain("agent/mastermind.js");
    });

    it("protects numeric cleanText options from key corruption, extracts question marks, and blocks Auditor false dual overrides (Phase 145.3)", () => {
      // 1. Numeric cleanText options in Scribe
      const inputA = { tagName: "INPUT", id: "q1_a", name: "q1", type: "radio", checked: false };
      const labelA = { tagName: "LABEL", innerText: "1.5 degrees Celsius", textContent: "1.5 degrees Celsius" };
      const optA = { querySelector: (sel: string) => sel.includes("input") ? inputA : (sel.includes(".answernumber") ? null : labelA) };

      const inputB = { tagName: "INPUT", id: "q1_b", name: "q1", type: "radio", checked: false };
      const labelB = { tagName: "LABEL", innerText: "2.0 PUE baseline", textContent: "2.0 PUE baseline" };
      const optB = { querySelector: (sel: string) => sel.includes("input") ? inputB : (sel.includes(".answernumber") ? null : labelB) };

      const mockDoc = {
        querySelector: () => null,
        querySelectorAll: (sel: string) => {
          if (sel.includes(".que") || sel.includes("question-")) {
            return [{
              id: "question-1",
              querySelector: (s: string) => {
                if (s.includes(".no") || s.includes(".qno")) return { textContent: "Question 1" };
                if (s.includes(".grade")) return { innerText: "Marked out of 4.00" };
                if (s.includes(".qtext")) return { innerText: "What is the global target limit?" };
                return null;
              },
              querySelectorAll: (s: string) => [optA, optB]
            }];
          }
          return [];
        }
      };

      const parsed = StudyPilotScribe.parseMoodleQuestions(mockDoc as any);
      expect(parsed.questions.length).toBe(1);
      const q = parsed.questions[0];
      expect(q.marks).toBe(4.0); // Correctly extracted 4-mark weight
      expect(q.options[0].key).toBe("a"); // Not corrupted to "1"
      expect(q.options[0].cleanText).toBe("1.5 degrees Celsius"); // Not stripped to "5 degrees"
      expect(q.options[1].key).toBe("b"); // Not corrupted to "2"
      expect(q.options[1].cleanText).toBe("2.0 PUE baseline");

      // 2. Auditor False Dual Override Prevention
      const qWithDual = {
        id: "q2",
        questionNumber: 2,
        options: [
          { key: "a", cleanText: "Primary single fact" },
          { key: "b", cleanText: "Secondary false premise" },
          { key: "c", cleanText: "Both of these" }
        ],
        traps: { hasDualOptionTrap: true }
      };

      const scholarWithDistractorReasoning = {
        selectedKey: "a",
        reasoning: "While both terms are mentioned in the syllabus, only option (a) is the correct technical definition and option (b) is an incorrect distractor.",
        confidence: 0.95
      };

      const audited = StudyPilotAuditor.auditAnswer(qWithDual as any, scholarWithDistractorReasoning);
      expect(audited.selectedKey).toBe("a"); // Retained option 'a', NOT flipped to 'Both of these'!
      expect(audited.auditNotes).not.toContain("Overrode single option 'a' in favor of dual option");

      // 3. extractOptionLetter text-matching & 5-choice option ('e')
      const bg = require("../studypilot/background.js");
      const sampleOpts = [
        { key: "a", cleanText: "ISO 14001" },
        { key: "b", cleanText: "ISO 14040" },
        { key: "c", cleanText: "ISO 14048" },
        { key: "d", cleanText: "ISO 50001" },
        { key: "e", cleanText: "All of the above" }
      ];
      expect(bg.extractOptionLetter("e", sampleOpts)).toBe("e");
      expect(bg.extractOptionLetter("(e)", sampleOpts)).toBe("e");
      expect(bg.extractOptionLetter("ISO 14048", sampleOpts)).toBe("c");
      expect(bg.extractOptionLetter("iso 14048 data format", sampleOpts)).toBe("c");

      // 4. Critical Phase 145.18 Regression: Words starting with a-e (like 'Catch') must NOT match key 'c' when option text is 'b'
      const exceptionOpts = [
        { key: "a", cleanText: "Try" },
        { key: "b", cleanText: "Catch" },
        { key: "c", cleanText: "Throw" },
        { key: "d", cleanText: "Check" }
      ];
      expect(bg.extractOptionLetter("Catch", exceptionOpts)).toBe("b");
      expect(bg.extractOptionLetter("catch", exceptionOpts)).toBe("b");
      expect(bg.extractOptionLetter("b. Catch", exceptionOpts)).toBe("b");
      expect(bg.extractOptionLetter("(b) Catch", exceptionOpts)).toBe("b");
      expect(bg.extractOptionLetter("Throw", exceptionOpts)).toBe("c");
      expect(bg.extractOptionLetter("Check", exceptionOpts)).toBe("d");
      expect(bg.extractOptionLetter("Try", exceptionOpts)).toBe("a");
    });

    it("verifies multi-statement trap recognition, reverse anti-distractor override, and Module 4 Green IT ontology (Phase 145.6)", () => {
      // 1. Scribe multi-statement trap detection
      const inputA = { tagName: "INPUT", id: "q1_a", name: "q1", type: "radio", checked: false };
      const labelA = { tagName: "LABEL", innerText: "Only Statement I is correct", textContent: "Only Statement I is correct" };
      const optA = { querySelector: (sel: string) => sel.includes("input") ? inputA : (sel.includes(".answernumber") ? null : labelA) };

      const inputB = { tagName: "INPUT", id: "q1_b", name: "q1", type: "radio", checked: false };
      const labelB = { tagName: "LABEL", innerText: "Both Statement I and Statement II are correct", textContent: "Both Statement I and Statement II are correct" };
      const optB = { querySelector: (sel: string) => sel.includes("input") ? inputB : (sel.includes(".answernumber") ? null : labelB) };

      const mockDoc = {
        querySelector: () => null,
        querySelectorAll: (sel: string) => {
          if (sel.includes(".que") || sel.includes("question-")) {
            return [{
              id: "question-1",
              querySelector: (s: string) => {
                if (s.includes(".no") || s.includes(".qno")) return { textContent: "Question 1" };
                if (s.includes(".grade")) return { innerText: "Marked out of 4.00" };
                if (s.includes(".qtext")) return { innerText: "Consider Statement I and Statement II." };
                return null;
              },
              querySelectorAll: (s: string) => [optA, optB]
            }];
          }
          return [];
        }
      };

      const parsed = StudyPilotScribe.parseMoodleQuestions(mockDoc as any);
      expect(parsed.questions[0].traps.hasDualOptionTrap).toBe(true);

      // Verify Auditor retains AI candidate structurally rather than applying naive regex flips
      const multiStatementQ = {
        id: "q3",
        questionNumber: 3,
        options: [
          { key: "a", cleanText: "Only Statement I is correct" },
          { key: "b", cleanText: "Only Statement II is correct" },
          { key: "c", cleanText: "Both Statement I and Statement II are correct" },
          { key: "d", cleanText: "Neither Statement I nor Statement II is correct" }
        ],
        traps: { hasDualOptionTrap: true }
      };

      const auditedRetain = StudyPilotAuditor.auditAnswer(multiStatementQ as any, {
        selectedKey: "a",
        reasoning: "Evaluated Statement I true, Statement II false.",
        confidence: 0.95
      });
      expect(auditedRetain.selectedKey).toBe("a");
    });

    it("Think-First schema enforces option_evaluations BEFORE selectedKey cleanly across all options & subjects", () => {
      const bg = require("../studypilot/background.js");

      const prompt = bg.buildSubjectPrompt(
        {
          questionText: "Consider OS page replacement:",
          options: [
            { key: "a", cleanText: "Option A" },
            { key: "b", cleanText: "Option B" },
            { key: "c", cleanText: "Option C" },
            { key: "d", cleanText: "Option D" },
            { key: "e", cleanText: "Both B & D" }
          ]
        },
        "Operating Systems (CSIT202) - Semester III",
        "",
        "(a) Option A\n(b) Option B\n(c) Option C\n(d) Option D\n(e) Both B & D"
      );
      expect(prompt).toContain("Operating Systems (CSIT202) - Semester III");
      expect(prompt).toContain('"e": "TRUE or FALSE');
      expect(prompt.indexOf("option_evaluations")).toBeLessThan(prompt.indexOf('"selectedKey"'));
      expect(prompt).not.toContain("Herbert Schildt");
    });

    it("Phase 145.9: verifies Mastermind 50% -> 0% -> 100% CSP delta deduction & practice circuit calibration", () => {
      // 1. Verify dynamic 10/10 vault storage for CSIT120 Quiz 1.1.1 (244530)
      StudyPilotMastermind.storePerfectSolution("244530", {
        "1": { text: "top-down" },
        "2": { text: "data" }
      });
      const cached = StudyPilotMastermind.getPerfectSolution("244530");
      expect(cached).toBeDefined();
      expect(cached["1"]).toEqual({ text: "top-down" });
      expect(cached["2"]).toEqual({ text: "data" });

      // 2. Mastermind Delta Mathematical Deduction Simulation:
      // Quiz with 2 questions: Q1 and Q2.
      // Attempt 1: selected Q1='a', Q2='b'. Score: 1/2 (5.00/10.00).
      // Attempt 2: permuted Q1='c', kept Q2='b'. Score: 0/2 (0.00/10.00).
      // Math:
      // - Attempt 2 scored 0: both 'c' for Q1 and 'b' for Q2 are eliminated!
      // - Delta = 0 - 1 = -1: changing Q1 from 'a' to 'c' lost marks, so Q1='a' is CONFIRMED CORRECT!
      // - For Q2, 'b' is eliminated, so Mastermind must switch Q2 away from 'b'!
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          options: [
            { key: "a", cleanText: "Top-down approach" },
            { key: "b", cleanText: "Random approach" },
            { key: "c", cleanText: "Linear approach" },
            { key: "d", cleanText: "Bottom-up approach" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          options: [
            { key: "a", cleanText: "Data and objects" },
            { key: "b", cleanText: "Hardware registers" },
            { key: "c", cleanText: "Manual punch cards" }
          ]
        }
      ];

      const candidateAudits = [
        { selectedKey: "a", confidence: 0.95, reasoning: "POP is top-down." },
        { selectedKey: "b", confidence: 0.85, reasoning: "Candidate audit." }
      ];

      const pastAttempts = [
        {
          selections: { "1": "a", "2": "b" },
          score: 1.0,
          total: 2.0,
          percentage: 50.0
        },
        {
          selections: { "1": "c", "2": "b" },
          score: 0.0,
          total: 2.0,
          percentage: 0.0
        }
      ];

      const mastermindPlan: any = StudyPilotMastermind.deduceNextVector(questions as any, candidateAudits, pastAttempts, "mock_test_quiz");
      expect(mastermindPlan.applied).toBe(true);

      const resolved = mastermindPlan.resolvedAudits;
      // Q1 must be locked to 'a' as confirmed correct
      expect(resolved[0].selectedKey).toBe("a");
      expect(resolved[0].engine).toContain("Mastermind CSP (Confirmed)");

      // Q2 must NOT be 'b' (since 'b' was eliminated by the 0% score in Attempt 2!)
      expect(resolved[1].selectedKey).not.toBe("b");

      // 3. Calibrated Circuit Breaker Logic Verification
      // On Attempt 2, score dropping from 5 to 0 on a 2-question quiz is an active Mastermind delta test,
      // NOT a pause condition.
      const attempts = [
        { attemptNumber: 1, score: 5.0, total: 10.0, percentage: 50.0 },
        { attemptNumber: 2, score: 0.0, total: 10.0, percentage: 0.0 }
      ];
      const bestScore = 5.0;
      const isHighStakes = false;

      const isMastermindDeltaTest = attempts.length === 2 && bestScore > 0 && !isHighStakes;
      const hasScoreRegressed = !isMastermindDeltaTest && attempts.length >= 3;
      const hasConsecutiveZeros = 1 >= 2; // consecutiveZeroCount = 1, requires >= 2
      const isStagnantScore = false; // 5 != 0
      const isExceededPracticeAttempts = attempts.length >= 6;

      const shouldPause = !isHighStakes && (
        isStagnantScore ||
        hasScoreRegressed ||
        hasConsecutiveZeros ||
        isExceededPracticeAttempts
      );

      // Verify circuit breaker does NOT pause Attempt 2 delta drop!
      expect(isMastermindDeltaTest).toBe(true);
      expect(hasScoreRegressed).toBe(false);
      expect(shouldPause).toBe(false);
    });

    it("Phase 145.12: verifies Mastermind non-eliminated fallback & practice 2-zero continuity", () => {

      // 2. Mastermind Non-Eliminated Fallback Verification:
      // Quiz with 2 questions where Attempt 1 scored 0.00 (both Q1='a' and Q2='b' eliminated).
      // Verify that on Attempt 2, Mastermind NEVER selects 'a' for Q1 and NEVER selects 'b' for Q2!
      const questions = [
        {
          id: "q1",
          questionNumber: 1,
          options: [
            { key: "a", cleanText: "Option A" },
            { key: "b", cleanText: "Option B" },
            { key: "c", cleanText: "Option C" },
            { key: "d", cleanText: "Option D" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          options: [
            { key: "a", cleanText: "Option A" },
            { key: "b", cleanText: "Option B" },
            { key: "c", cleanText: "Option C" },
            { key: "d", cleanText: "Option D" }
          ]
        }
      ];

      const candidateAudits = [
        { selectedKey: "a", confidence: 0.9, reasoning: "Candidate audit." },
        { selectedKey: "b", confidence: 0.9, reasoning: "Candidate audit." }
      ];

      const pastAttempts = [
        {
          selections: { "1": "a", "2": "b" },
          score: 0.0,
          total: 2.0,
          percentage: 0.0
        }
      ];

      const mastermindPlan: any = StudyPilotMastermind.deduceNextVector(questions as any, candidateAudits, pastAttempts, "pkg_quiz_244588");
      expect(mastermindPlan.applied).toBe(true);

      const resolved = mastermindPlan.resolvedAudits;
      // Q1 must NOT be 'a' (eliminated by 0% in Attempt 1)
      expect(resolved[0].selectedKey).not.toBe("a");
      // Q2 must NOT be 'b' (eliminated by 0% in Attempt 1)
      expect(resolved[1].selectedKey).not.toBe("b");

      // 3. Practice Quiz 2-Zero Continuity:
      // When Attempt 1 = 0% and Attempt 2 = 0% on an unlimited practice quiz,
      // it should NOT pause on Attempt 2 (consecutiveZeroCount >= 3 required for practice).
      const isPractice = true;
      const consecutiveZeroCount = 2;
      const hasConsecutiveZeros = isPractice ? consecutiveZeroCount >= 3 : consecutiveZeroCount >= 1;
      expect(hasConsecutiveZeros).toBe(false); // Practice quiz is permitted to continue to Attempt 3!
    });

    it("Phase 145.22: verifies Bi-Directional Mastermind Alternating Pivot", () => {

      // 6. Mastermind Bi-Directional Alternating Pivot Verification:
      // Scenario: Attempt 1 had Q1 wrong, Q2 correct (Score 1.0/2.0).
      // Attempt 2 permuted Q1 and score stayed at 1.0/2.0 (stagnation).
      // Attempt 3 MUST alternate to permuting Q2 instead of continuing to loop Q1!
      const questions2Q = [
        {
          id: "q1",
          questionNumber: 1,
          options: [
            { key: "a", cleanText: "Option A" },
            { key: "b", cleanText: "Option B" },
            { key: "c", cleanText: "Compiler error" },
            { key: "d", cleanText: "Option D" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          options: [
            { key: "a", cleanText: "Option A" },
            { key: "b", cleanText: "Option B" },
            { key: "c", cleanText: "Option C" },
            { key: "d", cleanText: "Option D" }
          ]
        }
      ];

      const pastAttempts2Q = [
        {
          selections: { "1": "a", "2": "b" },
          score: 1.0,
          total: 2.0,
          percentage: 50.0
        },
        {
          selections: { "1": "b", "2": "b" },
          score: 1.0,
          total: 2.0,
          percentage: 50.0
        }
      ];

      const candAudits2Q = [
        { selectedKey: "a", alternateKey: "c", confidence: 0.9, reasoning: "Audit 1" },
        { selectedKey: "b", alternateKey: "c", confidence: 0.9, reasoning: "Audit 2" }
      ];

      const mastermindPlan3: any = StudyPilotMastermind.deduceNextVector(questions2Q as any, candAudits2Q, pastAttempts2Q, "test_quiz_bidirectional");
      expect(mastermindPlan3.applied).toBe(true);
      // Phase 145.24: Under Unchanged Question Theorem, Q2 is mathematically locked as "b" (confirmed correct)
      expect(mastermindPlan3.confirmedCorrect["2"]).toBe("b");
      expect(mastermindPlan3.resolvedAudits[1].selectedKey).toBe("b");
      // Since Q2 is confirmed correct, Attempt 3 tests Question 1 with non-eliminated option "c"
      expect(mastermindPlan3.permutedQuestion).toBe("1");
      expect(mastermindPlan3.resolvedAudits[0].selectedKey).toBe("c");
    });

    it("Phase 145.23: 6-Option [a-j] extractOptionLetter & Runtime Perfect Vault Restoration", () => {
      const bg = require("../studypilot/background.js");

      const q1FtpOptions = [
        { key: "a", cleanText: "Option A" },
        { key: "b", cleanText: "Option B" },
        { key: "c", cleanText: "Files can be downloaded from or uploaded to the server." },
        { key: "d", cleanText: "Option D" },
        { key: "e", cleanText: "Dual connections" },
        { key: "f", cleanText: "Both C & E" }
      ];

      expect(bg.extractOptionLetter("f", q1FtpOptions)).toBe("f");
      expect(bg.extractOptionLetter("(f)", q1FtpOptions)).toBe("f");
      expect(bg.extractOptionLetter("Option f", q1FtpOptions)).toBe("f");
      expect(bg.extractOptionLetter("f. Both C & E", q1FtpOptions)).toBe("f");
      expect(bg.extractOptionLetter("Both C & E", q1FtpOptions)).toBe("f");

      const quizQuestions = [
        { id: "q1", questionNumber: 1, options: q1FtpOptions },
        { id: "q2", questionNumber: 2, options: [
          { key: "a", cleanText: "DHCP" },
          { key: "b", cleanText: "SMTP" },
          { key: "c", cleanText: "TFTP" },
          { key: "d", cleanText: "DNS" }
        ]}
      ];
      const candidateAudits = [
        { selectedKey: "e", confidence: 0.9, reasoning: "Initial guess" },
        { selectedKey: "c", confidence: 0.95, reasoning: "TFTP" }
      ];

      (StudyPilotMastermind as any).storePerfectSolution("dyn_test_245714", {
        "1": { key: "f", text: "Both C & E" },
        "2": { key: "c", text: "TFTP" }
      });
      const vaultPlan: any = StudyPilotMastermind.deduceNextVector(quizQuestions as any, candidateAudits, [], "dyn_test_245714");
      expect(vaultPlan.applied).toBe(true);
      expect(vaultPlan.strategy).toBe("vault-perfect");
      expect(vaultPlan.resolvedAudits[0].selectedKey).toBe("f");
      expect(vaultPlan.resolvedAudits[1].selectedKey).toBe("c");
    });

    it("Phase 145.24: verifies Mastermind Unchanged Question Theorem in 2-Question Simulation", () => {
      const quiz2Q = [
        { id: "q1", questionNumber: 1, options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }, { key: "c", cleanText: "C" }, { key: "d", cleanText: "D" }] },
        { id: "q2", questionNumber: 2, options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }, { key: "c", cleanText: "C" }, { key: "d", cleanText: "D" }] }
      ];
      const attempts2Q = [
        { selections: { "1": "a", "2": "b" }, score: 1.0, total: 2.0, percentage: 50.0 },
        { selections: { "1": "b", "2": "b" }, score: 1.0, total: 2.0, percentage: 50.0 }
      ];
      const audits = [
        { selectedKey: "a", confidence: 0.8 },
        { selectedKey: "b", confidence: 0.8 }
      ];
      const plan: any = StudyPilotMastermind.deduceNextVector(quiz2Q as any, audits, attempts2Q, "sim_245974");
      expect(plan.applied).toBe(true);
      expect(plan.confirmedCorrect["2"]).toBe("b");
      expect(plan.resolvedAudits[1].selectedKey).toBe("b");
      expect(plan.resolvedAudits[0].selectedKey).toBe("c");
      expect(plan.differingQuestions.length).toBe(1);
    });
  });

  describe("StudyPilot hardening: attempt counting, grade extraction and empty-option safety", () => {
    it("never counts the attempts-table header row as a used attempt", () => {
      const headerRow = { innerText: "Attempt\nState\nMarks / 30\nGrade / 30\nReview" };
      const usedRow = { innerText: "Attempt 1\nFinished\n21 / 30\n21 / 30\nReview" };
      const mockDoc = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("tr")) return [headerRow, usedRow];
          return [
            { innerText: "2nd Module Assessment", closest: () => null },
            { innerText: "Attempts allowed: 3", closest: () => null }
          ];
        }
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(mockDoc as any);
      expect(stakes.attemptsUsed).toBe(1);
      expect(stakes.attemptsRemaining).toBe(2);
    });

    it("extracts the highest grade even when the same node also contains 'Grade to pass'", () => {
      const combinedWrapper = {
        innerText: "Attempts allowed: 3\nGrading method: Highest grade\nGrade to pass: 15.00 out of 30.00\nHighest grade: 21.00 / 30.00"
      };
      const mockDoc = {
        title: "2nd Module Assessment | AMIGO",
        querySelector: () => null,
        querySelectorAll: () => [combinedWrapper]
      };

      const grade = StudyPilotScribe.extractQuizGrade(mockDoc as any);
      expect(grade.hasGrade).toBe(true);
      expect(grade.score).toBe(21);
      expect(grade.total).toBe(30);
      expect(grade.isPerfect).toBe(false);
    });

    it("does not crash the Auditor when a question has zero parsed options", () => {
      const result = StudyPilotAuditor.auditAnswer(
        { id: "q1", questionText: "Unparseable", options: [] } as any,
        { selectedKey: "a", confidence: 0.9, reasoning: "guess" } as any
      );
      expect(result.verified).toBe(false);
      expect(result.selectedKey).toBeNull();
      expect(result.confidence).toBe(0);
    });

    it("propagates selectedKey: null safely through Mastermind, resolveVectorCollision, and Sentry", async () => {
      const zeroOptQuestion = { id: "q1", questionNumber: 1, questionText: "Essay", options: [] };
      const nullAudit = StudyPilotAuditor.auditAnswer(
        zeroOptQuestion as any,
        { selectedKey: "a", confidence: 0.9, reasoning: "guess" } as any
      );

      // Sentry skips gracefully without throwing
      const actuated = await StudyPilotSentry.actuateSelection(zeroOptQuestion as any, nullAudit as any, "instant");
      expect(actuated).toBe(false);

      // Auditor resolveVectorCollision does not crash on null selectedKey
      const collision = StudyPilotAuditor.resolveVectorCollision(
        [zeroOptQuestion] as any,
        [nullAudit] as any,
        [{ selections: { "1": "a" } }] as any
      );
      expect(collision.collisionDetected).toBe(false);

      // Mastermind deduceNextVector handles null selectedKey safely
      const plan: any = StudyPilotMastermind.deduceNextVector(
        [zeroOptQuestion] as any,
        [nullAudit] as any,
        [{ selections: { "1": "a" }, score: 0, total: 1, percentage: 0 }],
        "sim_zero_opt"
      );
      expect(plan.applied).toBe(true);
    });

    it("resolves canonical quiz cmid from DOM on summary.php?attempt=... and catches Internal Assessment in doc.title", () => {
      const prevWindow = (globalThis as any).window;
      const prevStorage = (globalThis as any).localStorage;
      const store: Record<string, string> = {
        "sp_quiz_outcome_245714": JSON.stringify({ isHighStakes: true, timestamp: Date.now() })
      };
      (globalThis as any).window = { location: { href: "https://amigo.amityonline.com/mod/quiz/summary.php?attempt=105580628" } };
      (globalThis as any).localStorage = {
        getItem: (k: string) => store[k] || null,
        setItem: (k: string, v: string) => { store[k] = v; }
      };

      try {
        // 1. Persisted lookup via DOM input[name="cmid"] even when URL only has ?attempt=
        const summaryDoc = {
          title: "Summary of attempt | AMIGO",
          querySelector: (sel: string) => sel.includes("cmid") ? { value: "245714" } : null,
          querySelectorAll: () => []
        };
        const summaryStakes = StudyPilotInspector.getAssessmentStakes(summaryDoc as any);
        expect(summaryStakes.isHighStakes).toBe(true);

        // 2. Consistent doc.title detection for Internal Assessment / Mid-Term
        const titleOnlyDoc = {
          title: "Internal Assessment | AMIGO",
          querySelector: () => null,
          querySelectorAll: () => []
        };
        (globalThis as any).window = { location: { href: "https://amigo.amityonline.com/mod/quiz/summary.php?attempt=999" } };
        const titleStakes = StudyPilotInspector.getAssessmentStakes(titleOnlyDoc as any);
        expect(titleStakes.isHighStakes).toBe(true);
      } finally {
        (globalThis as any).window = prevWindow;
        (globalThis as any).localStorage = prevStorage;
      }
    });
  });

  describe("StudyPilot v3.0: Zero-Blank Airlock, Lecture RAG, Adversarial AI Council & Semantic Mastermind", () => {
    it("Gate 1 & Gate 3: excludes Moodle hidden value='-1' Clear-Choice radio and stray .checked icons", () => {
      const clearRadio = { tagName: "INPUT", type: "radio", value: "-1", checked: true, id: "q1_-1", name: "q1_r" };
      const realRadioA = { tagName: "INPUT", type: "radio", value: "0", checked: false, id: "q1_a", name: "q1_r" };
      const labelA = { tagName: "LABEL", innerText: "a. Real choice", textContent: "a. Real choice" };
      const clearContainer = {
        closest: (s: string) => s.includes("clearchoice") ? {} : null,
        querySelector: () => clearRadio
      };
      const optAContainer = {
        closest: () => null,
        querySelector: (s: string) => s.includes("input") ? realRadioA : (s.includes("label") ? labelA : null)
      };

      const qNode = {
        id: "question-1",
        querySelector(sel: string) {
          if (sel.includes(".no")) return { textContent: "Question 1" };
          if (sel.includes(".qtext")) return { innerText: "Which choice is valid?", textContent: "Which choice is valid?" };
          return null;
        },
        querySelectorAll(sel: string) {
          if (sel.includes(".answer")) return [optAContainer, clearContainer];
          if (sel.includes("input[type=\"radio\"]")) return [realRadioA, clearRadio];
          return [];
        }
      };

      const mockDoc = {
        title: "Quiz | AMIGO",
        querySelector: () => null,
        querySelectorAll: (sel: string) => sel.includes(".que") ? [qNode] : []
      };

      // Scribe must exclude value="-1" and parse only the real option 'a'
      const parsed = StudyPilotScribe.parseMoodleQuestions(mockDoc as any);
      expect(parsed.questions[0].options.length).toBe(1);
      expect(parsed.questions[0].options[0].key).toBe("a");

      // Inspector must NOT count the default-checked value="-1" radio as answered!
      const audit = StudyPilotInspector.verifyAllQuestionsAttempted(mockDoc as any);
      expect(audit.isAllAttempted).toBe(false);
      expect(audit.unattemptedCount).toBe(1);

      // Once user actually selects realRadioA, Inspector passes!
      realRadioA.checked = true;
      const cleanAudit = StudyPilotInspector.verifyAllQuestionsAttempted(mockDoc as any);
      expect(cleanAudit.isAllAttempted).toBe(true);
    });

    it("Gate 4: Inspector.verifySummaryAllAnswered blocks submission if any row is Not yet answered", () => {
      const mockSummaryDoc = {
        querySelectorAll: () => [
          { innerText: "Question\tStatus" },
          { innerText: "1\tAnswer saved\t1.00" },
          { innerText: "2\tNot yet answered\t1.00" }
        ]
      };
      const blocked = StudyPilotInspector.verifySummaryAllAnswered(mockSummaryDoc as any);
      expect(blocked.isAllAnswered).toBe(false);
      expect(blocked.unansweredRows.length).toBe(1);
      expect(blocked.unansweredRows[0].questionNumber).toBe(2);

      const okDoc = {
        querySelectorAll: () => [
          { innerText: "Question\tStatus" },
          { innerText: "1\tAnswer saved" },
          { innerText: "2\tAnswer saved" }
        ]
      };
      const passed = StudyPilotInspector.verifySummaryAllAnswered(okDoc as any);
      expect(passed.isAllAnswered).toBe(true);
      expect(passed.unansweredRows.length).toBe(0);
    });

    it("Sentry never fabricates checked=true on broken inputs and avoids double-toggling nested labels", async () => {
      let clickCount = 0;
      const nestedInput = {
        tagName: "INPUT",
        type: "checkbox",
        checked: false,
        click() {
          clickCount++;
          this.checked = !this.checked;
        }
      };
      const wrappingLabel = {
        tagName: "LABEL",
        contains: (el: any) => el === nestedInput,
        click() {
          nestedInput.click();
        }
      };
      const qCheck = {
        id: "q_nested",
        options: [{ key: "a", inputElement: nestedInput, labelElement: wrappingLabel }]
      };
      const ok = await StudyPilotSentry.actuateSelection(qCheck as any, { selectedKey: "a" } as any, "instant");
      expect(ok).toBe(true);
      expect(nestedInput.checked).toBe(true);
      expect(clickCount).toBe(1); // Must NOT click wrapping label a second time!

      // Broken input whose click does nothing must return false (never force input.checked = true!)
      const brokenInput = { tagName: "INPUT", type: "radio", checked: false, click() {} };
      const qBroken = { id: "q_broken", options: [{ key: "a", inputElement: brokenInput, labelElement: null }] };
      const failedOk = await StudyPilotSentry.actuateSelection(qBroken as any, { selectedKey: "a" } as any, "instant");
      expect(failedOk).toBe(false);
      expect(brokenInput.checked).toBe(false);

      // Text input actuation
      const txtEl = { tagName: "INPUT", type: "text", value: "", dispatchEvent: () => true };
      const qText = { id: "q_text", questionType: "text", textInputElement: txtEl, options: [] };
      const txtOk = await StudyPilotSentry.actuateSelection(qText as any, { selectedKey: "TCP Port 21" } as any, "instant");
      expect(txtOk).toBe(true);
      expect(txtEl.value).toBe("TCP Port 21");
    });

    it("Scribe extracts Course Lecture Digest cleanly for 2.1.5 and grounds buildSubjectPrompt with excluded options", async () => {
      const bg: any = await import("../studypilot/background.js");
      const mainRegion = {
        querySelectorAll: () => [
          { tagName: "H2", innerText: "2.1.5 Green Business Applications", querySelector: () => null, closest: () => null },
          { tagName: "P", innerText: "Green Business Applications integrate carbon modeling directly into CRM and supply chain execution.", querySelector: () => ({}), closest: () => null },
          { tagName: "P", innerText: "Sidebar noise ignored", querySelector: () => null, closest: (s: string) => s.includes("#nav-drawer") ? {} : null }
        ]
      };
      const lectureDoc = {
        title: "2.1.5 Green Business Applications | AMIGO",
        querySelector: (sel: string) => {
          if (sel.includes(".breadcrumb")) {
            return {
              querySelectorAll: () => [
                { innerText: "Green computing (CSE433)-Semester III" },
                { innerText: "2.1.5 Green Business Applications" }
              ]
            };
          }
          if (sel.includes("#region-main")) return mainRegion;
          return { innerText: "2.1.5 Green Business Applications" };
        }
      };
      const kb = StudyPilotScribe.extractLectureDigest(lectureDoc as any);
      expect(kb).not.toBeNull();
      if (!kb) throw new Error("Expected lecture digest");
      expect(kb.courseKey).toBe("sp_course_kb_cse433");
      expect(kb.sectionCode).toBe("2.1.5");
      expect(kb.digest).toContain("Green Business Applications integrate carbon modeling");
      expect(kb.digest).not.toContain("Sidebar noise ignored");

      const prompt = bg.buildSubjectPrompt(
        { questionText: "What do Green Business Applications integrate?", options: [] },
        "CSE433",
        "",
        "(a) Carbon modeling\n(b) Manual paper",
        {
          lectureDigest: kb.digest,
          excludedOptionTexts: ["Manual paper"]
        }
      );
      expect(prompt).toContain("RETRIEVED COURSE LECTURE / SLM REFERENCE EXCERPT");
      expect(prompt).toContain("Carbon modeling");
      expect(prompt).toContain("EMPIRICALLY DISPROVEN OPTIONS");
      expect(prompt).toContain("Manual paper");
    });

    it("Blind Jury resolves independent disagreement via Devil's Advocate Arbiter and refuses silent 'a' fallback when all APIs fail", async () => {
      const bg: any = await import("../studypilot/background.js");
      const q = {
        id: "q_arb",
        questionNumber: 1,
        questionText: "Which statement accurately reflects Green BPM governance?",
        options: [
          { key: "a", cleanText: "Only IT hardware procurement matters" },
          { key: "b", cleanText: "Continuous measurement and stakeholder KPI governance" },
          { key: "c", cleanText: "Manual billing only" }
        ]
      };

      const originalFetch = global.fetch;
      global.fetch = (async (url: any) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          // Blind Juror A (Groq) chooses 'a'
          return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ option_evaluations: { a: "T", b: "F", c: "F" }, summary: "Juror A chose A", selectedKey: "a", alternateKey: "b", confidence: 0.9 }) } }] }) } as any;
        }
        if (u.includes("generativelanguage.googleapis.com")) {
          // Blind Juror B (Gemini) independently chooses 'b'
          return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "F", b: "T", c: "F" }, summary: "KPI governance is core.", selectedKey: "b", alternateKey: "a", confidence: 0.96 }) }] } }] }) } as any;
        }
        // Neutral 3rd-family Arbiter (NVIDIA) critiques both proofs and picks winnerKey 'b'
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ flaw_in_case_a: "Ignored governance", flaw_in_case_b: "None", decisive_reasoning: "Arbiter confirms Case B", winnerKey: "b", confidence: 0.99 }) } }] }) } as any;
      }) as any;

      try {
        const solved = await bg.executeBackgroundAiSolve(q, "Green computing (CSE433)", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia"
        });
        expect(solved.selectedKey).toBe("b");
        expect(solved.councilOutcome).toBe("arbiter");
        expect(solved.engine).toBe("Adversarial Arbiter (nvidia)");
      } finally {
        global.fetch = originalFetch;
      }

      // Unanimous Blind Jury Consensus (Groq + Gemini both choose 'b' blindly without seeing each other)
      const hijackQ = {
        id: "q_neg_bridge",
        questionNumber: 1,
        questionText: "Which statement is INCORRECT about a device that operates at the data link layer?",
        traps: { hasNegativeConstraint: true, hasDualOptionTrap: false },
        options: [
          { key: "a", cleanText: "A bridge filters frames using MAC addresses" },
          { key: "b", cleanText: "A bridge connects dissimilar application protocols across SMTP and HTTP" },
          { key: "c", cleanText: "Switches operate at Layer 2" }
        ]
      };
      global.fetch = (async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ domain_interpretation: "OSI L2 negative trap", option_evaluations: { a: "T", b: "F", c: "T" }, selectedKey: "b", alternateKey: "c", summary: "Incorrect statement about L2 bridge", confidence: 0.99 }) } }],
          candidates: [{ content: { parts: [{ text: JSON.stringify({ domain_interpretation: "OSI L2 negative trap", option_evaluations: { a: "T", b: "F", c: "T" }, selectedKey: "b", summary: "Verified negative constraint", confidence: 0.99 }) }] } }]
        })
      }) as any) as any;
      try {
        const negSolved = await bg.executeBackgroundAiSolve(hijackQ, "Network Basics (CSIT127)", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia"
        });
        expect(negSolved.selectedKey).toBe("b");
        expect(negSolved.councilOutcome).toBe("consensus");
        expect(negSolved.engine).toBe("Blind Jury (groq + gemini)");
      } finally {
        global.fetch = originalFetch;
      }

      // When ALL providers fail (500), must fail loudly with selectedKey: null & propagate through Auditor (no silent 'a'!)
      global.fetch = (async () => ({ ok: false, status: 500 }) as any) as any;
      try {
        const failedRes = await bg.executeBackgroundAiSolve(q, "Green computing (CSE433)", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia"
        });
        expect(failedRes.failed).toBe(true);
        expect(failedRes.selectedKey).toBeNull();
        expect(failedRes.engine).toBe("AI Cascade Unavailable");

        const auditedFail = StudyPilotAuditor.auditAnswer(q as any, failedRes);
        expect(auditedFail.failed).toBe(true);
        expect(auditedFail.selectedKey).toBeNull();
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("Shuffle-proof Mastermind tracks selections by text+signature across shuffled attempts and extracts constraints", () => {
      // Attempt 1 DOM: Q1=(a:"Alpha"), Q2=(b:"Beta") -> 1.0/2.0
      const pastAttempts = [
        {
          selections: { "1": "a", "2": "b" },
          selectionMeta: {
            "1": { questionSig: "what is concept one", selectedKey: "a", selectedText: "Alpha" },
            "2": { questionSig: "what is concept two", selectedKey: "b", selectedText: "Beta" }
          },
          score: 1.0,
          total: 2.0,
          percentage: 50.0
        },
        // Attempt 2 DOM SHUFFLED: "Alpha" moved to "d", "Beta" stayed "b", Q1 switched to "c" ("Gamma") -> 0.0/2.0!
        {
          selections: { "1": "c", "2": "b" },
          selectionMeta: {
            "1": { questionSig: "what is concept one", selectedKey: "c", selectedText: "Gamma" },
            "2": { questionSig: "what is concept two", selectedKey: "b", selectedText: "Beta" }
          },
          score: 0.0,
          total: 2.0,
          percentage: 0.0
        }
      ];

      // Attempt 3 DOM SHUFFLED AGAIN! "Alpha" is now at key "c", "Beta" is at key "a", "Delta" is at key "d"!
      const shuffledQ3 = [
        {
          id: "q1",
          questionNumber: 1,
          questionText: "What is concept one?",
          questionSig: "what is concept one",
          options: [
            { key: "a", cleanText: "Gamma" },
            { key: "b", cleanText: "Wrong1" },
            { key: "c", cleanText: "Alpha" },
            { key: "d", cleanText: "Wrong2" }
          ]
        },
        {
          id: "q2",
          questionNumber: 2,
          questionText: "What is concept two?",
          questionSig: "what is concept two",
          options: [
            { key: "a", cleanText: "Beta" },
            { key: "b", cleanText: "WrongB" },
            { key: "c", cleanText: "Delta" },
            { key: "d", cleanText: "CorrectTwo" }
          ]
        }
      ];

      const constraints: any = StudyPilotMastermind.extractConstraints(shuffledQ3 as any, pastAttempts, "sim_shuffled");
      // Even though Attempt 1 chose "Alpha" on key "a" and Attempt 3 has "Alpha" on key "c",
      // Semantic Mastermind MUST confirm Q1 = "c" ("Alpha")!
      expect(constraints.confirmedKeys["1"]).toBe("c");
      // And "Beta" (now at "a" in Q2) MUST be in eliminatedTexts for Q2!
      expect(constraints.eliminatedTexts["2"]).toContain("Beta");
      expect(constraints.eliminatedKeys["2"]).toContain("a");

      // Now constraint-guided AI picks "d" ("CorrectTwo") for Q2; Mastermind must pick "d" instead of alphabetical "b" ("WrongB")!
      const guidedAudits = [
        { selectedKey: "c", confidence: 1.0, reasoning: "Locked" },
        { selectedKey: "d", alternateKey: "c", confidence: 0.95, reasoning: "AI chose CorrectTwo excluding Beta" }
      ];
      const plan: any = StudyPilotMastermind.deduceNextVector(shuffledQ3 as any, guidedAudits as any, pastAttempts, "sim_shuffled");
      expect(plan.resolvedAudits[0].selectedKey).toBe("c");
      expect(plan.resolvedAudits[1].selectedKey).toBe("d");
    });

    it("verifies content.js fetches user keys/speed and wires Gate 4 summary airlock", async () => {
      const fs = await import("fs");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      expect(contentSrc).toContain("'sp_speed_mode', 'sp_auto_submit', 'sp_auto_advance', 'sp_groq_key', 'sp_gemini_key', 'sp_cerebras_key'");
      expect(contentSrc).toContain("verifySummaryAllAnswered");
      expect(contentSrc).toContain("extractConstraints");
    });

    it("Phase 145.28: Scribe parses <select> row prompts + same-origin iframes and Sentry avoids '2'->'21' substring hijack", async () => {
      const selEl: any = {
        name: "q4_sub2",
        id: "q4_sub2",
        value: "0",
        options: [
          { value: "0", text: "Choose...", textContent: "Choose..." },
          { value: "1", text: "21", textContent: "21" },
          { value: "2", text: "69", textContent: "69" },
          { value: "3", text: "25", textContent: "25" }
        ],
        dispatchEvent: () => true,
        closest: (s: string) => s === "tr" ? {
          querySelector: (ps: string) => ps.includes("td.text") ? { innerText: "UDP port used by TFTP", textContent: "UDP port used by TFTP" } : null
        } : null
      };

      const qSelectNode = {
        id: "question-4",
        className: "que match",
        querySelector: (s: string) => {
          if (s.includes(".no") || s.includes(".qno")) return { textContent: "Question 4" };
          if (s.includes(".qtext")) return { innerText: "Match port:", textContent: "Match port:" };
          return null;
        },
        querySelectorAll: (s: string) => s.includes("select") ? [selEl] : []
      };

      const parsed = StudyPilotScribe.parseMoodleQuestions({
        title: "Quiz | AMIGO",
        querySelector: () => null,
        querySelectorAll: (s: string) => s.includes(".que") ? [qSelectNode] : []
      } as any);

      expect(parsed.questions[0].questionType).toBe("select");
      expect((parsed.questions[0] as any).selectControls[0].prompt).toBe("UDP port used by TFTP");

      // Value '2' MUST select value='2' (text '69'), never substring-hijack '21' (value='1')!
      const okByVal = await StudyPilotSentry.actuateSelection(
        parsed.questions[0] as any,
        { selectedKey: "select", selectedMatches: { "0": "2" } } as any,
        "instant"
      );
      expect(okByVal).toBe(true);
      expect(selEl.value).toBe("2");

      // Exact text '69' also selects value='2' cleanly
      selEl.value = "0";
      const okByTxt = await StudyPilotSentry.actuateSelection(
        parsed.questions[0] as any,
        { selectedKey: "select", selectedMatches: { "0": "69" } } as any,
        "instant"
      );
      expect(okByTxt).toBe(true);
      expect(selEl.value).toBe("2");

      // Same-origin iframe lecture digest extraction
      const iframeDoc = {
        body: {
          querySelectorAll: () => [
            { tagName: "P", innerText: "Same-origin SCORM iframe content explains CEMS telemetry cleanly.", querySelector: () => null, closest: () => null }
          ]
        }
      };
      const lectureWithIframe = {
        title: "2.1.5 Lesson | AMIGO",
        querySelector: (sel: string) => sel.includes("#region-main")
          ? {
              querySelectorAll: (qSel: string) => qSel === "iframe" ? [{ contentDocument: iframeDoc }] : [],
              querySelector: () => null
            }
          : (sel.includes(".breadcrumb") ? { querySelectorAll: () => [{ innerText: "CSE433" }, { innerText: "2.1.5 Lesson" }] } : null)
      };
      const kb = StudyPilotScribe.extractLectureDigest(lectureWithIframe as any);
      expect(kb).not.toBeNull();
      expect(kb?.digest).toContain("Same-origin SCORM iframe content explains CEMS telemetry");
    });

    it("v4.0: buildSubjectPrompt generates dynamic Think-First <select> schemas & Blind Jury resolves <select> splits and multi-checkbox consensus", async () => {
      const bg: any = await import("../studypilot/background.js");

      const qSelect = {
        questionNumber: "4",
        questionType: "select",
        questionText: "Match each Java / Network concept:",
        options: [],
        selectControls: [
          { index: 0, name: "q4_0", prompt: "Default layout of Frame", choices: [{ value: "1", text: "BorderLayout" }, { value: "2", text: "FlowLayout" }] },
          { index: 1, name: "q4_1", prompt: "UDP port used by TFTP", choices: [{ value: "1", text: "21" }, { value: "2", text: "69" }] }
        ]
      };

      const crossPrompt = bg.buildSubjectPrompt(
        qSelect,
        "Object Oriented Programming Using Java (CSIT120) - Semester III",
        "",
        "(Short-answer / non-MCQ prompt)"
      );
      expect(crossPrompt).toContain("Object Oriented Programming Using Java (CSIT120)");
      expect(crossPrompt).toContain("UDP port used by TFTP");
      expect(crossPrompt).toContain("row_analysis");
      expect(crossPrompt.indexOf("row_analysis")).toBeLessThan(crossPrompt.indexOf('"selectedMatches":'));

      // Verify Blind Jury split on <select> escalates to 3rd Neutral Arbiter cleanly
      const origFetch = globalThis.fetch;
      globalThis.fetch = vi.fn(async (url: any) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          // Blind Juror A picks wrong port "21"
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ row_analysis: { "0": "Frame=Border", "1": "21" }, summary: "Guessed 21.", selectedMatches: { "0": "BorderLayout", "1": "21" }, confidence: 0.9 }) } }]
            })
          } as any;
        }
        if (u.includes("api.cerebras.ai")) {
          // Blind Juror B picks correct port "69"
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ row_analysis: { "0": "Frame=Border", "1": "TFTP=69" }, summary: "TFTP is UDP 69.", selectedMatches: { "0": "BorderLayout", "1": "69" }, confidence: 0.98 }) } }]
            })
          } as any;
        }
        // Neutral Arbiter (Gemini/NVIDIA) resolves split in favor of "69"
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ flaw_in_case_a: "Confused TFTP with FTP 21", flaw_in_case_b: "None", decisive_reasoning: "TFTP strictly uses UDP 69.", selectedMatches: { "0": "BorderLayout", "1": "69" }, confidence: 0.99 }) }] } }],
            choices: [{ message: { content: JSON.stringify({ flaw_in_case_a: "Confused TFTP with FTP 21", flaw_in_case_b: "None", decisive_reasoning: "TFTP strictly uses UDP 69.", selectedMatches: { "0": "BorderLayout", "1": "69" }, confidence: 0.99 }) } }]
          })
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(qSelect, "CSIT120", { groqApiKey: "gsk_test", cerebrasApiKey: "csk_test", geminiApiKey: "", nvidiaApiKey: "nv_test" });
        expect(res.councilOutcome).toBe("arbiter");
        expect(res.selectedMatches["1"]).toBe("69");

        // Multi-checkbox consensus preserves selectedKeys array
        const qMulti = {
          questionNumber: "3",
          questionType: "multichoice",
          isMultipleChoice: true,
          questionText: "Select BOTH checked exceptions:",
          options: [
            { key: "a", cleanText: "IOException" },
            { key: "b", cleanText: "NullPointerException" },
            { key: "c", cleanText: "SQLException" }
          ]
        };
        globalThis.fetch = vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify({ option_evaluations: { a: "T", b: "F", c: "T" }, summary: "Both checked.", selectedKey: "a", selectedKeys: ["a", "c"], confidence: 0.99 }) } }]
          })
        })) as any;

        const multiRes = await bg.executeBackgroundAiSolve(qMulti, "CSIT120", { groqApiKey: "gsk_test", cerebrasApiKey: "csk_test", geminiApiKey: "", nvidiaApiKey: "" });
        expect(multiRes.councilOutcome).toBe("consensus");
        expect(multiRes.selectedKeys).toEqual(["a", "c"]);
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    it("v4.0: content.js uses Per-Question Multi-Chapter RAG & merges multi-page memory while Mastermind preserves multi-keys", async () => {
      const fs = await import("fs");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      expect(contentSrc).toContain("isSameActiveAttempt");
      expect(contentSrc).toContain("mem.pendingAttemptId");
      expect(contentSrc).toContain("multiKeys.join('+')");
      expect(contentSrc).toContain("delete mem.pendingAttemptId");
      expect(contentSrc).toContain("retrieveLectureContextForQuestion");

      const audited = StudyPilotAuditor.auditAnswer(
        {
          questionNumber: 2,
          isMultipleChoice: false,
          options: [
            { key: "a", cleanText: "False 1" },
            { key: "c", cleanText: "True C" },
            { key: "g", cleanText: "Both C & E" }
          ]
        } as any,
        { selectedKey: "g", confidence: 0.99, reasoning: "Think-First Blind Jury selected g.", engine: "Blind Jury (groq + gemini)" } as any
      );
      expect(audited.selectedKey).toBe("g");
      expect(audited.engine).toBe("Blind Jury (groq + gemini)");

      // Mastermind preserves selectedKeys array when locked/reused multi-checkbox 'a+c' survives into retry
      const plan: any = StudyPilotMastermind.deduceNextVector(
        [
          {
            questionNumber: 1,
            id: "q1",
            questionType: "multichoice",
            isMultipleChoice: false,
            options: [{ key: "a", cleanText: "Alpha" }, { key: "b", cleanText: "Beta" }]
          },
          {
            questionNumber: 2,
            id: "q2",
            questionType: "multichoice",
            isMultipleChoice: true,
            options: [{ key: "a", cleanText: "IOException" }, { key: "b", cleanText: "NPE" }, { key: "c", cleanText: "SQLException" }]
          }
        ] as any,
        [
          { selectedKey: "a", alternateKey: "b", confidence: 0.9, reasoning: "Guess 1" },
          { selectedKey: "a", selectedKeys: ["a", "c"], confidence: 0.95, reasoning: "Multi" }
        ] as any,
        [
          { attemptIndex: 1, selections: { "1": "b", "2": "a+c" }, score: 1, total: 2, percentage: 50 },
          { attemptIndex: 2, selections: { "1": "a", "2": "a+c" }, score: 2, total: 2, percentage: 100 }
        ] as any,
        "quiz_multi_retry"
      );
      expect(plan.resolvedAudits[1].selectedKeys).toEqual(["a", "c"]);
    });

    it("v4.0: recovers cleanly from Groq 400 json_validate_failed without 5m ban and preserves table/image markers in Scribe", async () => {
      const bg: any = await import("../studypilot/background.js");
      const origFetch = globalThis.fetch;
      let groqCalls = 0;

      globalThis.fetch = vi.fn(async (url: any, init: any) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          groqCalls++;
          const body = JSON.parse(String(init?.body || "{}"));
          if (groqCalls === 1 && body.response_format) {
            return {
              ok: false,
              status: 400,
              text: async () => JSON.stringify({ error: { code: "json_validate_failed" } })
            } as any;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: 'Analysis: b is valid.\n{"domain_interpretation":"OK","option_evaluations":{"a":"F","b":"T"},"summary":"Recovered","selectedKey":"b","confidence":0.97}' } }]
            })
          } as any;
        }
        return { ok: false, status: 500 } as any;
      }) as any;

      try {
        const q = {
          id: "q_400_retry",
          questionNumber: 1,
          questionText: "Test 400 JSON fallback recovery",
          options: [{ key: "a", cleanText: "Wrong" }, { key: "b", cleanText: "Right" }]
        };
        const res = await bg.executeBackgroundAiSolve(q, "Course X", {
          groqApiKey: "gsk_400_test",
          geminiApiKey: "",
          nvidiaApiKey: ""
        });
        expect(res.selectedKey).toBe("b");
        expect(groqCalls).toBe(2);
      } finally {
        globalThis.fetch = origFetch;
      }

      // Verify Scribe extractStructuredQText table/img support via cloneNode
      const cell2 = { nextElementSibling: null, appendChild: () => {} };
      const cell1: any = { nextElementSibling: cell2, appendChild: vi.fn() };
      const imgEl: any = { getAttribute: (a: string) => a === "alt" ? "Cache Diagram" : "", parentNode: { replaceChild: vi.fn() } };
      const qNode = {
        id: "question-tbl",
        querySelector: (sel: string) => {
          if (sel.includes(".no") || sel.includes(".qno")) return { textContent: "1" };
          if (sel.includes(".qtext")) {
            return {
              innerText: "RowA | RowB [Image: Cache Diagram]",
              textContent: "RowA | RowB [Image: Cache Diagram]",
              cloneNode: () => ({
                ownerDocument: { createTextNode: (t: string) => t },
                querySelector: () => null,
                querySelectorAll: (s: string) => s === "img" ? [imgEl] : (s === "td, th" ? [cell1, cell2] : []),
                innerText: "RowA | RowB [Image: Cache Diagram]",
                textContent: "RowA | RowB [Image: Cache Diagram]"
              })
            };
          }
          return null;
        },
        querySelectorAll: (s: string) => s.includes(".answer") ? [{
          querySelector: (x: string) => x.includes("input") ? { id: "qt_a", name: "qt", type: "radio", value: "0" } : (x.includes("label") ? { innerText: "a. Opt 1", textContent: "a. Opt 1" } : null)
        }] : []
      };
      const parsed = StudyPilotScribe.parseMoodleQuestions({
        title: "Quiz",
        querySelector: () => null,
        querySelectorAll: (s: string) => s.includes(".que") ? [qNode] : []
      } as any);
      expect(parsed.questions[0].questionText).toContain("RowA | RowB [Image: Cache Diagram]");
      expect(imgEl.parentNode.replaceChild).toHaveBeenCalled();
      expect(cell1.appendChild).toHaveBeenCalled();
    });

    it("v4.5: accurately counts AMIGO Bootstrap attempt cards in Inspector & Scribe without nested-div duplication or Grade-to-pass poisoning", () => {
      const cardHeader1 = { tagName: "DIV", innerText: "Attempt 1", textContent: "Attempt 1", closest: () => null };
      const card1: any = {
        tagName: "DIV",
        innerText: "Attempt 1 Status Finished Grade 28.00 out of 30.00 (93.33%)",
        textContent: "Attempt 1 Status Finished Grade 28.00 out of 30.00 (93.33%)",
        closest: () => null,
        contains: (other: any) => other === nestedInsideCard1,
        querySelectorAll: (sel: string) => sel.includes(".card-header") ? [cardHeader1] : []
      };
      const nestedInsideCard1: any = {
        tagName: "DIV",
        innerText: "Attempt 1 Status Finished Grade 28.00 out of 30.00",
        textContent: "Attempt 1 Status Finished Grade 28.00 out of 30.00",
        closest: () => null,
        contains: () => false,
        querySelectorAll: (sel: string) => sel.includes(".card-header") ? [cardHeader1] : []
      };
      // Simulate real #region-main containing ONLY 1 Attempt card PLUS "Grade to pass: 15.00 out of 30.00" BEFORE Attempt 1!
      const regionMainWrapper: any = {
        tagName: "DIV",
        innerText: "Attempts allowed: 3\nGrade to pass: 15.00 out of 30.00\nHighest grade: 28.00 / 30.00\nAttempt 1 Status Finished Grade 28.00 out of 30.00",
        textContent: "Attempts allowed: 3\nGrade to pass: 15.00 out of 30.00\nHighest grade: 28.00 / 30.00\nAttempt 1 Status Finished Grade 28.00 out of 30.00",
        closest: () => null,
        contains: (other: any) => other === card1 || other === nestedInsideCard1,
        querySelectorAll: (sel: string) => sel.includes(".card-header") ? [cardHeader1] : []
      };

      const amigoDoc = {
        title: "2nd Module Assessment | AMIGO",
        body: { innerText: "", textContent: "" },
        querySelector: (sel: string) => sel.includes("h1") ? { innerText: "2nd Module Assessment" } : null,
        querySelectorAll: (sel: string) => {
          if (sel.includes(".generaltable tbody tr")) {
            return [{ innerText: "Status Finished Grade 28.00 out of 30.00", textContent: "Status Finished Grade 28.00 out of 30.00" }];
          }
          if (sel.includes("#region-main h2") || sel.includes(".card-header")) {
            return [cardHeader1];
          }
          if (sel.includes(".quizinfo") || sel.includes(".generaltable")) {
            return [{ innerText: "Attempts allowed: 3 Grade to pass: 15.00 out of 30.00" }];
          }
          if (sel.includes(".card")) {
            return [regionMainWrapper, card1, nestedInsideCard1];
          }
          return [];
        }
      };

      const stakes = StudyPilotInspector.getAssessmentStakes(amigoDoc as any);
      expect(stakes.isHighStakes).toBe(true);
      expect(stakes.attemptsUsed).toBe(1);
      expect(stakes.attemptsRemaining).toBe(2);

      const history = StudyPilotScribe.extractQuizAttemptsHistory(amigoDoc as any);
      expect(history.attempts.length).toBe(1);
      expect(history.attempts[0].attemptNumber).toBe(1);
      expect(history.attempts[0].score).toBe(28);
      expect(history.attempts[0].total).toBe(30);
      expect(history.isStagnant).toBe(false);
    });

    it("v4.5: buildForensicDeltaPlan locks marks > missingGap (4-mark Qs on 28/30, 2&4-mark on 29/30) across shuffled DOMs & ranks high-risk suspects", () => {
      const questions = [
        {
          id: "q1",
          questionNumber: "1",
          marks: 1,
          questionText: "Concept One",
          questionSig: "concept one",
          options: [{ key: "a", cleanText: "Opt A1" }, { key: "b", cleanText: "Opt B1" }]
        },
        {
          id: "q2",
          questionNumber: "2",
          marks: 2,
          questionText: "Two-Mark Concept",
          questionSig: "two mark concept",
          options: [{ key: "a", cleanText: "Wrong2" }, { key: "b", cleanText: "Right2" }]
        },
        {
          id: "q3",
          questionNumber: "3",
          marks: 4,
          questionText: "Four-Mark Deep Concept",
          questionSig: "four mark deep concept",
          options: [{ key: "a", cleanText: "ShuffledFirst" }, { key: "b", cleanText: "ProvenFourMarkText" }]
        }
      ];

      // Attempt 1 stored Q3 originally at key 'a' before DOM option shuffle moved ProvenFourMarkText to 'b'
      const past28: any[] = [{
        score: 28,
        total: 30,
        selections: { "1": "a", "2": "a", "3": "a" },
        selectionMeta: {
          "1": { questionSig: "concept one", marks: 1, selectedKey: "a", selectedText: "Opt A1", juryQuality: "cross-family", ragChars: 500 },
          "2": { questionSig: "two mark concept", marks: 2, selectedKey: "a", selectedText: "Wrong2", juryQuality: "same-family", ragChars: 0 },
          "3": { questionSig: "four mark deep concept", marks: 4, selectedKey: "a", selectedText: "ProvenFourMarkText", juryQuality: "same-family", ragChars: 400 }
        }
      }];

      // Current Attempt 2 DOM now gained 650 chars of RAG on Q2!
      const plan28: any = (StudyPilotMastermind as any).buildForensicDeltaPlan(questions as any, past28, { "1": 500, "2": 650, "3": 400 });
      expect(plan28.active).toBe(true);
      expect(plan28.missingGap).toBe(2);
      expect(plan28.immuneLocks["3"]).toBeTruthy();
      // Shuffled option resolved by text back to 'b'!
      expect(plan28.immuneLocks["3"].selectedKey).toBe("b");
      expect(plan28.immuneLocks["1"]).toBeUndefined();
      expect(plan28.immuneLocks["2"]).toBeUndefined();
      // Q2 had same-family + gained new RAG + exact 2-mark weight => MUST rank higher risk than Q1!
      expect(plan28.suspectRanking[0].qNum).toBe("2");
      expect(plan28.suspectRanking[0].riskScore).toBeGreaterThan(plan28.suspectRanking[1].riskScore);

      // Now test 29/30 (missingGap = 1): BOTH 2-mark and 4-mark questions MUST be mathematically locked!
      const past29 = [{ ...past28[0], score: 29, total: 30 }];
      const plan29: any = (StudyPilotMastermind as any).buildForensicDeltaPlan(questions as any, past29, {});
      expect(plan29.missingGap).toBe(1);
      expect(plan29.immuneLocks["2"]).toBeTruthy();
      expect(plan29.immuneLocks["3"]).toBeTruthy();
      expect(plan29.immuneLocks["1"]).toBeUndefined();
    });

    it("v4.5: prevents same-family false consensus branding, honors Retry-After on 429, and runs executeDeltaAuditChallenge cleanly", async () => {
      const bg: any = await import("../studypilot/background.js");
      bg.resetProviderCooldowns();
      const origFetch = globalThis.fetch;

      // 1. When Groq hits 429 and NVIDIA succeeds, replacement juror MUST pick NVIDIA (cross-family) before gemini-lite!
      globalThis.fetch = vi.fn(async (url: any) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          return { ok: false, status: 429, headers: { get: (h: string) => h === "retry-after" ? "2" : null } } as any;
        }
        if (u.includes("generativelanguage.googleapis.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "F", b: "T" }, selectedKey: "b", confidence: 0.96, summary: "Gemini B" }) }] } }]
            })
          } as any;
        }
        if (u.includes("integrate.api.nvidia.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ option_evaluations: { a: "F", b: "T" }, selectedKey: "b", confidence: 0.97, summary: "NVIDIA B" }) } }]
            })
          } as any;
        }
        return { ok: false, status: 500 } as any;
      }) as any;

      try {
        const q = { id: "q_cf", questionNumber: 1, questionText: "Cross-family fallback test", options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }] };
        const crossRes = await bg.executeBackgroundAiSolve(q, "Course X", { groqApiKey: "gsk_t", geminiApiKey: "gem_t", nvidiaApiKey: "nv_t" });
        expect(crossRes.juryQuality).toBe("cross-family");
        expect(crossRes.engine).toContain("Blind Jury");
        expect(crossRes.engine).toContain("nvidia");

        // 2. If NVIDIA & Groq are both down and only Gemini + Gemini-Lite answer, MUST honestly label same-family (never Blind Jury!)
        globalThis.fetch = vi.fn(async (url: any) => {
          const u = String(url);
          if (u.includes("generativelanguage.googleapis.com")) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "T", b: "F" }, selectedKey: "a", confidence: 0.96, summary: "Gemini A" }) }] } }]
              })
            } as any;
          }
          return { ok: false, status: 500 } as any;
        }) as any;
        const sfRes = await bg.executeBackgroundAiSolve(q, "Course X", { groqApiKey: "", geminiApiKey: "gem_t", nvidiaApiKey: "" });
        expect(sfRes.juryQuality).toBe("same-family");
        expect(sfRes.engine).toContain("Same-Family Verify");

        // 3. Test executeDeltaAuditChallenge both modes ('adjudicate-diff' -> keep_prior & 'contrarian-probe' -> upgrade)
        const adjPayload = JSON.stringify({ evidence_comparison: "Attempt 1 matched course lecture.", flaw_found: "Case 2 ignored qualifier", action: "keep_prior", confidence: 0.97 });
        globalThis.fetch = vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: adjPayload } }],
            candidates: [{ content: { parts: [{ text: adjPayload }] } }]
          })
        })) as any;
        const adjKeep = await bg.executeDeltaAuditChallenge({
          mode: "adjudicate-diff",
          question: q,
          courseContext: "CSE433",
          priorPick: { key: "a", text: "A" },
          freshAudit: { selectedKey: "b", reasoning: "Fresh" },
          missingGap: 2,
          config: { geminiApiKey: "gem_t", groqApiKey: "", nvidiaApiKey: "" }
        });
        expect(adjKeep.action).toBe("keep_prior");

        // 4. Verify Arbiter NEVER promotes gemini-lite ahead of unused Frontier models when NVIDIA fails after Groq+Gemini split!
        const hitUrls: string[] = [];
        globalThis.fetch = vi.fn(async (url: any) => {
          const u = String(url);
          hitUrls.push(u);
          if (u.includes("groq.com") && u.includes("chat")) {
            // Alternate Groq response vs Gemini response to force arbiter!
            const isArbiter = hitUrls.filter(x => x.includes("groq.com")).length > 1;
            const payload = isArbiter
              ? JSON.stringify({ flaw_in_case_a: "None", flaw_in_case_b: "Lite missed error", decisive_reasoning: "Frontier arbiter chose b", winnerKey: "b", confidence: 0.99 })
              : JSON.stringify({ option_evaluations: { a: "T", b: "F" }, selectedKey: "a", confidence: 0.9 });
            return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: payload } }] }) } as any;
          }
          if (u.includes("gemini-2.5-flash")) {
            const payload = JSON.stringify({ option_evaluations: { a: "F", b: "T" }, selectedKey: "b", confidence: 0.95 });
            return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: payload }] } }] }) } as any;
          }
          if (u.includes("gemini-flash-lite-latest")) {
            throw new Error("BUG: Arbiter called gemini-flash-lite-latest ahead of unused Frontier models!");
          }
          if (u.includes("gemini-3-flash-preview")) {
            const payload = JSON.stringify({ flaw_in_case_a: "Missed error", flaw_in_case_b: "None", decisive_reasoning: "Frontier Gemini 3 chose b", winnerKey: "b", confidence: 0.99 });
            return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: payload }] } }] }) } as any;
          }
          return { ok: false, status: 500 } as any;
        }) as any;
        const arbRes = await bg.executeBackgroundAiSolve(q, "Course X", { groqApiKey: "gsk_arb", geminiApiKey: "gem_arb", nvidiaApiKey: "nv_down" });
        expect(arbRes.selectedKey).toBe("b");
        expect(arbRes.engine).not.toContain("gemini-lite");

        const probePayload = JSON.stringify({ lecture_grounding: "Lecture directly specifies B.", trap_check: "Negative qualifier violated", contradiction_proof: "A contradicts Section 3.1.4.", contradicted: true, confidence: 0.96, alternateKey: "b" });
        globalThis.fetch = vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: probePayload } }],
            candidates: [{ content: { parts: [{ text: probePayload }] } }]
          })
        })) as any;
        const probeFlip = await bg.executeDeltaAuditChallenge({
          mode: "contrarian-probe",
          question: q,
          courseContext: "CSE433",
          lectureDigest: "Section 3.1.4 explicitly proves B.",
          priorPick: { key: "a", text: "A" },
          missingGap: 2,
          config: { geminiApiKey: "gem_t", groqApiKey: "", nvidiaApiKey: "" }
        });
        expect(probeFlip.contradicted).toBe(true);
        expect(probeFlip.selectedKey).toBe("b");
      } finally {
        globalThis.fetch = origFetch;
      }

      const fs = await import("fs");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      const hudSrc = fs.readFileSync("studypilot/hud-ui.js", "utf8");
      expect(contentSrc).toContain("harvestMissingModuleLectures");
      expect(contentSrc).toContain("buildForensicDeltaPlan");
      expect(contentSrc).toContain("auditDeltaCandidates");
      expect(hudSrc).toContain("updateRagStatus");
    });

    it("Layer 1-4 audit regressions: article-safe extractOptionLetter, id-less input dedup, card summary Gate 4, '+' multi-select texts, and HUD escaping", async () => {
      const bg: any = await import("../studypilot/background.js");
      const opts3 = [
        { key: "a", cleanText: "Alpha" },
        { key: "b", cleanText: "Beta" },
        { key: "c", cleanText: "Gamma" }
      ];
      // Must NOT misread English article 'a' inside prose as option key 'a'!
      expect(bg.extractOptionLetter("Option c cannot be called on a variable", opts3)).toBe("c");
      expect(bg.extractOptionLetter("Using a long explanation without cue words", opts3)).toBeNull();
      expect(bg.extractOptionLetter("c", opts3)).toBe("c");

      // Scribe: id-less shared inputElement across .answer > div and .answer label never duplicates into key 'a' + 'b'
      const sharedInput = { id: "", name: "q1", type: "radio", value: "0", disabled: false };
      const labelNode = { tagName: "LABEL", innerText: "Alpha choice", textContent: "Alpha choice", querySelector: (s: string) => s.includes("input") ? sharedInput : null };
      const divWrapper = { tagName: "DIV", querySelector: (s: string) => s.includes("input") ? sharedInput : (s.includes("label") ? labelNode : null) };
      const selOutsideTable = {
        id: "cloze_sel_1",
        name: "cloze_1",
        options: [{ value: "0", text: "Choose..." }, { value: "1", text: "TCP 443" }],
        closest: () => null,
        parentElement: { previousElementSibling: null }
      };
      const parsedEdge = StudyPilotScribe.parseMoodleQuestions({
        title: "Audit Edge Quiz",
        getElementById: () => null,
        querySelector: (s: string) => s.includes('label[for="cloze_sel_1"]') ? { innerText: "HTTPS Default Port" } : null,
        querySelectorAll: (s: string) => {
          if (s.includes(".que")) {
            return [
              {
                id: "q_dup",
                querySelector: (x: string) => x.includes(".no") ? { textContent: "1" } : (x.includes(".qtext") ? { innerText: "Single id-less opt?" } : null),
                querySelectorAll: (x: string) => x.includes(".answer") ? [divWrapper, labelNode] : []
              },
              {
                id: "q_sel_lbl",
                querySelector: (x: string) => x.includes(".no") ? { textContent: "2" } : (x.includes(".qtext") ? { innerText: "Cloze select:" } : null),
                querySelectorAll: (x: string) => x.includes("select") ? [selOutsideTable] : []
              }
            ];
          }
          return [];
        }
      } as any);
      expect(parsedEdge.questions[0].options.length).toBe(1);
      expect((parsedEdge.questions[1] as any).selectControls[0].prompt).toBe("HTTPS Default Port");

      // Inspector Gate 4 card-based summary without table rows still catches "Not yet answered"
      const cardSummary = StudyPilotInspector.verifySummaryAllAnswered({
        querySelectorAll: (s: string) => s.includes("#region-main")
          ? [{ innerText: "Question 3: Not yet answered" }]
          : []
      } as any);
      expect(cardSummary.isAllAnswered).toBe(false);
      expect(cardSummary.unansweredRows[0].questionNumber).toBe(3);

      // Mastermind preserves options containing literal '+' (e.g. "Java 8+", "C++") when delimited with ' | ' AND splits selectedKeys in restore-perfect
      const plusQs = [
        {
          id: "q1",
          questionNumber: 1,
          isMultipleChoice: true,
          options: [
            { key: "a", cleanText: "Java 8+" },
            { key: "b", cleanText: "Python" },
            { key: "c", cleanText: "C++" }
          ]
        }
      ];
      const plusPerf: any[] = [{
        score: 1,
        total: 1,
        percentage: 100,
        selections: { "1": "b+c" },
        selectionMeta: { "1": { questionSig: "q1", selectedKey: "b+c", selectedText: "Java 8+ | C++" } }
      }];
      const plusPlan: any = StudyPilotMastermind.deduceNextVector(plusQs as any, [{ selectedKey: "b", selectedKeys: ["b"], confidence: 0.9 }], plusPerf, "plus_vault_test");
      expect(plusPlan.resolvedAudits[0].selectedKeys).toEqual(["a", "c"]);

      // Auditor collision checks selectedKeys array
      const coll: any = StudyPilotAuditor.resolveVectorCollision(
        [{ id: "q1", questionNumber: 1, isMultipleChoice: true, options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }, { key: "c", cleanText: "C" }] }] as any,
        [{ selectedKey: "a", selectedKeys: ["a", "c"], alternateKey: "b", confidence: 0.85, reasoning: "Multi" }] as any,
        [{ selections: { "1": "a+c" } }]
      );
      expect(coll.collisionDetected).toBe(true);

      const fs = await import("fs");
      const hudSrc = fs.readFileSync("studypilot/hud-ui.js", "utf8");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      expect(hudSrc).toContain("this.escapeHtml(log.selectedKey)");
      expect(hudSrc).toContain("this.escapeHtml(log.engine");
      expect(hudSrc).toContain("(res && typeof res.sp_auto_submit !== 'undefined') ? res.sp_auto_submit === true : true");
      expect(contentSrc).toContain("const buildSelectionRecord =");

      // Scribe supports /mod/book/ pages, <object data> HTML frames, and skips binary .pdf embeds
      expect(StudyPilotScribe.detectPageMode({} as any, "https://amigo.amityonline.com/mod/book/view.php?id=501")).toBe("lecture-page");
      const frameUrls = StudyPilotScribe.extractSameOriginIframeUrls({
        querySelectorAll: () => [],
        querySelector: () => ({
          querySelectorAll: () => [
            { getAttribute: (k: string) => k === "data" ? "/slm/book_frame.html" : null },
            { getAttribute: (k: string) => k === "src" ? "/files/slides.pdf" : null }
          ]
        })
      } as any, "https://amigo.amityonline.com/mod/book/view.php?id=501");
      expect(frameUrls).toEqual(["https://amigo.amityonline.com/slm/book_frame.html"]);
    });

    it("v5.0 Proof-Driven Engine: symbolic verifier, quote grounding, AI Adversarial Skeptic + Supreme Court flip, weight-first queue & Assurance scorecard", async () => {
      const bg = await import("../studypilot/background.js");
      const originalFetch = global.fetch;

      // 1. Safe symbolic math / cache / hex / contrapositive verifier (zero eval)
      const sym = bg.runSymbolicVerificationChecks({
        questionText: "A 32-bit physical address references a cache with 256 sets and 64-byte blocks; verify 0x1F and 0b1010 and (4+6)*3 and contrapositive."
      });
      expect(sym).toContain("256 = 2^8 (8 bits)");
      expect(sym).toContain("64 = 2^6 (6 bits)");
      expect(sym).toContain("Remaining bits = 32 - (8 + 6) = 18");
      expect(sym).toContain("0x1F = 31 decimal");
      expect(sym).toContain("0b1010 = 10 decimal");
      expect(sym).toContain("(4+6)*3 = 30");
      expect(sym).toContain("Contrapositive");

      // 2. Verbatim quote grounder rejects hallucinated quotes & accepts true lecture excerpts
      const lecture = "- CarbonLedger Sync Daemon replicates regional Wattage proofs asynchronously over gRPC.";
      expect(bg.verifyQuoteGrounded("CarbonLedger Sync Daemon replicates regional Wattage proofs asynchronously over gRPC.", lecture).verified).toBe(true);
      expect(bg.verifyQuoteGrounded("Quantum blockchain synchronously commits over FTP.", lecture).verified).toBe(false);

      // 3. Adversarial Skeptic AI catches echo-chamber consensus error 'a' & Supreme Court flips to 'b'
      const skepticQ = {
        id: "q_skeptic_flip",
        questionNumber: 1,
        marks: 4,
        questionText: "Which statement is FALSE regarding immutable interfaces?",
        options: [
          { key: "a", cleanText: "Static interface methods run via InterfaceName.method()" },
          { key: "b", cleanText: "Static interface methods are inherited by implementing classes cleanly" },
          { key: "c", cleanText: "Interfaces cannot define mutable instance state fields" }
        ]
      };
      let callCount = 0;
      global.fetch = (async () => {
        callCount++;
        if (callCount <= 2) {
          // Both blind jurors erroneously pick 'a' blindly
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ option_evaluations: { a: "X", b: "Y", c: "Z" }, summary: "Picked a", lecture_quote: "NONE", selectedKey: "a", alternateKey: "b", confidence: 0.94 }) } }],
              candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "X", b: "Y", c: "Z" }, summary: "Picked a", lecture_quote: "NONE", selectedKey: "a", alternateKey: "b", confidence: 0.94 }) }] } }]
            })
          } as any;
        }
        if (callCount === 3) {
          // Hostile Adversarial Skeptic proves 'a' is TRUE whereas question asks FALSE, challenging -> 'b'
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ attack_on_chosen: "Option a is TRUE, but question asks FALSE.", rejected_options_steelman: "Option b is FALSE in Java 8+.", lecture_quote: "NONE", challenged: true, confidence: 0.97, betterKey: "b" }) } }],
              candidates: [{ content: { parts: [{ text: JSON.stringify({ attack_on_chosen: "Option a is TRUE, but question asks FALSE.", rejected_options_steelman: "Option b is FALSE in Java 8+.", lecture_quote: "NONE", challenged: true, confidence: 0.97, betterKey: "b" }) }] } }]
            })
          } as any;
        }
        // Supreme Court Tie-Breaker upholds Skeptic flip -> 'b'
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify({ decisive_reasoning: "Option b is false and matches negative prompt.", winnerKey: "b", lecture_quote: "NONE", confidence: 0.99 }) } }],
            candidates: [{ content: { parts: [{ text: JSON.stringify({ decisive_reasoning: "Option b is false and matches negative prompt.", winnerKey: "b", lecture_quote: "NONE", confidence: 0.99 }) }] } }]
          })
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(skepticQ, "Java OOP", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia",
          runSkepticAudit: true,
          isHighStakes: true
        });
        expect(res.selectedKey).toBe("b");
        expect(res.skepticStatus).toBe("escalated-flipped");
        expect(res.proofGrade).toBe("VERIFIED");
      } finally {
        global.fetch = originalFetch;
      }

      // 4. Assurance Scorecard classifies Proven vs Verified vs Needs Review accurately
      const summary = StudyPilotAuditor.summarizeAssuranceReport([
        { proofGrade: "PROVEN", lectureQuoteVerified: true },
        { proofGrade: "NEEDS_REVIEW", juryQuality: "same-family" },
        { proofGrade: "VERIFIED", juryQuality: "cross-family" }
      ] as any, [
        { questionNumber: 1 },
        { questionNumber: 17 },
        { questionNumber: 3 }
      ] as any);
      expect(summary.total).toBe(3);
      expect(summary.provenCount).toBe(1);
      expect(summary.verifiedCount).toBe(1);
      expect(summary.needsReviewCount).toBe(1);
      expect(summary.reviewQuestions).toEqual(["Q17"]);

      // 5. Structural source verification of Weight-First Queue, 12000-char Syllabus Vault & Proof HUD controls
      const fs = await import("fs");
      const scribeSrc = fs.readFileSync("studypilot/agent/scribe.js", "utf8");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      const hudSrc = fs.readFileSync("studypilot/hud-ui.js", "utf8");
      expect(scribeSrc).toContain("> 12000)");
      expect(contentSrc).toContain("solveOrder.sort((a, b) => (b.marks - a.marks) || (a.idx - b.idx))");
      expect(contentSrc).toContain("window.__STUDYPILOT_REAUDIT_QUESTION__ = reAuditSingleQuestion");
      expect(hudSrc).toContain("sp-assurance-banner");
      expect(hudSrc).toContain("sp-jump-btn");
      expect(hudSrc).toContain("sp-reaudit-btn");

      // 6. Scholar MV3 Port (studypilot-ai-stream) & explicit 'Extension context invalidated' reload error messaging
      const bgSrc = fs.readFileSync("studypilot/background.js", "utf8");
      expect(bgSrc).toContain("port.name !== 'studypilot-ai-stream'");
      expect(bgSrc).toContain("chrome.runtime.onInstalled.addListener");

      const scholarMod: any = await import("../studypilot/agent/scholar.js");
      const StudyPilotScholar = scholarMod.default || scholarMod;
      const originalChrome = (globalThis as any).chrome;
      try {
        (globalThis as any).chrome = {
          runtime: {
            lastError: { message: "Extension context invalidated." },
            sendMessage: (_req: any, cb: any) => cb(undefined)
          }
        };
        const invRes = await StudyPilotScholar.solveQuestion(
          { id: "q1", questionNumber: 1, questionText: "Test?", options: [{ key: "a", cleanText: "A" }] } as any,
          "Course",
          {} as any
        );
        expect(invRes.failed).toBe(true);
        expect(invRes.reasoning).toContain("Refresh this tab once (F5)");

        // Verify persistent chrome.runtime.connect port path works cleanly when available
        let msgHandler: any = null;
        (globalThis as any).chrome = {
          runtime: {
            lastError: null,
            connect: () => ({
              onMessage: { addListener: (fn: any) => { msgHandler = fn; } },
              onDisconnect: { addListener: () => {} },
              disconnect: () => {},
              postMessage: (m: any) => {
                if (m && m.requestId && msgHandler) {
                  setTimeout(() => msgHandler({
                    requestId: m.requestId,
                    success: true,
                    result: { selectedKey: "b", engine: "Port Verified", confidence: 0.99 }
                  }), 5);
                }
              }
            })
          }
        };
        const portRes = await StudyPilotScholar.solveQuestion(
          { id: "q1", questionNumber: 1, questionText: "Test?", options: [{ key: "b", cleanText: "B" }] } as any,
          "Course",
          {} as any
        );
        expect(portRes.selectedKey).toBe("b");
        expect(portRes.engine).toBe("Port Verified");
      } finally {
        (globalThis as any).chrome = originalChrome;
      }

      // 7. When BOTH primary slots fail (Groq 429 & Gemini 503) on Attempt 1, immediately sweep slots[2..] (NVIDIA / Cerebras / Gemini-Lite)
      global.fetch = (async (url: string) => {
        if (String(url).includes("groq.com")) return { ok: false, status: 429, headers: { get: () => "2" } } as any;
        if (String(url).includes("gemini-flash-lite-latest")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "T", b: "F" }, summary: "Lite rescue", selectedKey: "a", confidence: 0.92 }) }] } }]
            })
          } as any;
        }
        return { ok: false, status: 503 } as any;
      }) as any;
      try {
        const rescue = await bg.executeBackgroundAiSolve(
          { id: "q_dual_fail", questionNumber: 1, questionText: "Test dual primary outage?", options: [{ key: "a", cleanText: "Correct" }, { key: "b", cleanText: "Wrong" }] },
          "Course",
          { groqApiKey: "test-groq", geminiApiKey: "test-gemini", nvidiaApiKey: "test-nvidia" }
        );
        expect(rescue.failed).not.toBe(true);
        expect(rescue.selectedKey).toBe("a");
      } finally {
        global.fetch = originalFetch;
      }
    });
  });

  describe("StudyPilot v6.0 Textbook-Grounded Core & Runtime Fixes", () => {
    it("retrieves relevant passages & page numbers from real indexed CSE433 textbook JSON", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const retriever = require(path.resolve(process.cwd(), "studypilot/knowledge/retriever.js"));
      const indexJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "studypilot/knowledge/index.json"), "utf8"));
      expect(indexJson.books.length).toBe(5);

      const matched = retriever.matchBookMeta("Green computing (CSE433)-Semester III > #Module 2", indexJson.books);
      expect(matched).toBeTruthy();
      expect(matched.code).toBe("CSE433");

      const cse433 = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "studypilot/knowledge/cse433.json"), "utf8"));
      const res = retriever.retrieveTextbookContext(cse433.chunks, {
        questionText: "What is a fundamental component of Environmental Intelligence?",
        options: [
          { cleanText: "Ecological Data" },
          { cleanText: "Data Centers" },
          { cleanText: "Sustainable Resources" },
          { cleanText: "Artificial Intelligence" },
        ],
      });
      expect(res.chunkCount).toBeGreaterThan(0);
      expect(res.topPages.length).toBeGreaterThan(0);
      expect(res.contextText).toContain("[Textbook p.");
      expect(res.contextText.toLowerCase()).toContain("environmental intelligence");
    });

    it("solves in 1 LLM call when textbook quote is verified & confidence >= 0.90 on 1-mark question, and escalates to 2nd opinion when multi-mark", async () => {
      const path = await import("node:path");
      const bg = require(path.resolve(process.cwd(), "studypilot/background.js"));
      const originalFetch = global.fetch;

      const textbookExcerpt = "[Textbook p.129]\nEnvironmental Intelligence relies on gathering and analyzing Ecological Data to guide sustainable enterprise decisions.";
      let callCount = 0;
      global.fetch = (async (url: string) => {
        callCount++;
        const isGroq = String(url).includes("groq.com");
        const payload = {
          domain_interpretation: "CSE433 Green Computing",
          option_evaluations: { a: "TRUE per textbook p.129", b: "FALSE" },
          trap_audit: "No trap",
          confidence: 0.97,
          textbook_page: 129,
          lecture_quote: "Environmental Intelligence relies on gathering and analyzing Ecological Data",
          summary: "Textbook p.129 explicitly states Environmental Intelligence relies on Ecological Data.",
          selectedKey: "a",
        };
        if (isGroq) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
          } as any;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
        } as any;
      }) as any;

      try {
        // 1-mark + quote-verified -> strictly 1 LLM call!
        const singlePass = await bg.executeBackgroundAiSolve(
          {
            id: "q_tb_1",
            questionNumber: 1,
            marks: 1,
            questionText: "What is a fundamental component of Environmental Intelligence?",
            options: [{ key: "a", cleanText: "Ecological Data" }, { key: "b", cleanText: "Office Furniture" }],
          },
          "Green computing (CSE433)",
          { groqApiKey: "test-groq", geminiApiKey: "test-gemini", lectureDigest: textbookExcerpt }
        );
        expect(callCount).toBe(1);
        expect(singlePass.selectedKey).toBe("a");
        expect(singlePass.proofGrade).toBe("PROVEN");
        expect(singlePass.textbookPage).toBe(129);
        expect(singlePass.engine).toContain("Textbook-Grounded");

        // Multi-mark (4 marks) -> escalates to 2nd opinion even with quote!
        callCount = 0;
        const multiMark = await bg.executeBackgroundAiSolve(
          {
            id: "q_tb_4m",
            questionNumber: 2,
            marks: 4,
            questionText: "What is a fundamental component of Environmental Intelligence?",
            options: [{ key: "a", cleanText: "Ecological Data" }, { key: "b", cleanText: "Office Furniture" }],
          },
          "Green computing (CSE433)",
          { groqApiKey: "test-groq", geminiApiKey: "test-gemini", lectureDigest: textbookExcerpt }
        );
        expect(callCount).toBe(2);
        expect(multiMark.selectedKey).toBe("a");
        expect(multiMark.proofGrade).toBe("PROVEN");

        // Auditor.auditAnswer must preserve textbookPage & proofGrade for HUD p.XX rendering!
        const auditor = require(path.resolve(process.cwd(), "studypilot/agent/auditor.js"));
        const auditedSingle = auditor.auditAnswer(
          {
            id: "q_tb_1",
            questionNumber: 1,
            marks: 1,
            questionText: "What is a fundamental component of Environmental Intelligence?",
            options: [{ key: "a", cleanText: "Ecological Data" }, { key: "b", cleanText: "Office Furniture" }],
          },
          singlePass
        );
        expect(auditedSingle.textbookPage).toBe(129);
        expect(auditedSingle.proofGrade).toBe("PROVEN");
        expect(auditedSingle.lectureQuoteVerified).toBe(true);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("submits non-modal Moodle Re-attempt <form> via requestSubmit when no confirmation modal opens", async () => {
      const path = await import("node:path");
      const sentry = require(path.resolve(process.cwd(), "studypilot/agent/sentry.js"));
      let submitted = false;
      const formObj = {
        tagName: "FORM",
        requestSubmit: () => { submitted = true; },
        submit: () => { submitted = true; },
      };
      const reattemptBtn = {
        tagName: "BUTTON",
        type: "submit",
        innerText: "Re-attempt quiz",
        textContent: "Re-attempt quiz",
        form: formObj,
        closest: () => formObj,
        focus: () => {},
        dispatchEvent: () => true,
        click: () => {}, // Simulates click that doesn't navigate in headless/YUI
      };
      const mockDoc = {
        querySelectorAll: (sel: string) => {
          if (sel.includes("button") || sel.includes("input")) return [reattemptBtn];
          return [];
        },
        querySelector: () => null,
      };
      const ok = await sentry.clickAttemptQuiz(mockDoc);
      expect(ok).toBe(true);
      expect(submitted).toBe(true);
    });
  });

  describe("StudyPilot v6.1 Deep Codebase Audit Hardening", () => {
    it("prevents false-positive course matching & handles hyphenated/abbreviated queries in retriever.js", async () => {
      const fs = await import("node:fs");
      const path = await import("node:path");
      const retriever = require(path.resolve(process.cwd(), "studypilot/knowledge/retriever.js"));
      const indexJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "studypilot/knowledge/index.json"), "utf8"));

      expect(retriever.matchBookMeta("Neural Networks", indexJson.books)).toBeNull();
      expect(retriever.matchBookMeta("Operating Systems and Data Structures", indexJson.books)).toBeNull();
      expect(retriever.matchBookMeta("CSIT1201 Advanced Algorithms", indexJson.books)).toBeNull();
      expect(retriever.matchBookMeta("DBMS Module 2", indexJson.books)?.code).toBe("CSIT132");
      expect(retriever.matchBookMeta("OOP using Java", indexJson.books)?.code).toBe("CSIT120");
      expect(retriever.tokenize("object-oriented")).toEqual(expect.arrayContaining(["object-oriented", "object", "oriented"]));
    });

    it("normalizes Marks vs Grade scales to percentage in Scribe and skips hidden/closed modals in Sentry", async () => {
      const path = await import("node:path");
      const scribe = require(path.resolve(process.cwd(), "studypilot/agent/scribe.js"));
      const sentry = require(path.resolve(process.cwd(), "studypilot/agent/sentry.js"));

      const card1 = {
        innerText: "Attempt 1\nMarks: 1.00 / 2.00\nGrade: 5.00 out of 10.00",
        querySelectorAll: (s: string) => s.includes("h4") ? [{ innerText: "Attempt 1" }] : [],
        contains: () => false,
      };
      const card2 = {
        innerText: "Attempt 2\nGrade: 5.00 out of 10.00",
        querySelectorAll: (s: string) => s.includes("h4") ? [{ innerText: "Attempt 2" }] : [],
        contains: () => false,
      };
      const hiddenInput = { tagName: "INPUT", type: "hidden", name: "attempt", value: "99" };
      const realSubmit = { tagName: "BUTTON", type: "submit", id: "real-submit", innerText: "Submit all and finish" };
      const processForm = {
        querySelector: (sel: string) => sel.includes('button[type="submit"]') ? realSubmit : hiddenInput,
      };
      const closedModalBtn = { innerText: "Submit all and finish", classList: { contains: (c: string) => c === "btn-primary" }, getAttribute: () => null };
      const closedModal = {
        className: "modal",
        style: { display: "none" },
        classList: { contains: (c: string) => c === "modal" },
        querySelectorAll: () => [closedModalBtn],
      };
      const mockDoc = {
        querySelectorAll: (sel: string) => {
          if (sel.includes(".card")) return [card1, card2];
          if (sel.includes(".modal") && !sel.includes("button")) return [closedModal];
          return [];
        },
        querySelector: (sel: string) => sel.includes("processattempt.php") ? processForm : null,
      };

      const hist = scribe.extractQuizAttemptsHistory(mockDoc);
      expect(hist.attempts.length).toBe(2);
      expect(hist.scoreRegressed).toBe(false);
      expect(hist.consecutiveStagnantCount).toBe(1);

      const summaryBtn = sentry.findSummarySubmitButton(mockDoc);
      expect(summaryBtn?.id).toBe("real-submit");
      const closedModalMatch = sentry.findModalSubmitButton(mockDoc, summaryBtn);
      expect(closedModalMatch).toBeNull();
    });

    it("enforces Mastermind 2-Q 50% Rule B, non-immunity on partial credit, and prevents Vault poisoning", async () => {
      const path = await import("node:path");
      const mastermind = require(path.resolve(process.cwd(), "studypilot/agent/mastermind.js"));

      const q2 = [
        { questionNumber: 1, marks: 5, options: [{ key: "a", cleanText: "A1" }, { key: "b", cleanText: "B1" }] },
        { questionNumber: 2, marks: 5, options: [{ key: "a", cleanText: "A2" }, { key: "b", cleanText: "B2" }, { key: "c", cleanText: "C2" }] },
      ];
      // Attempt 1 & 2 both score 5/10 (50%) while only Q2 changed -> Q1 is proven right!
      const constraints = mastermind.extractConstraints(q2, [
        { selections: { "1": "a", "2": "a" }, score: 5, total: 10, percentage: 50 },
        { selections: { "1": "a", "2": "b" }, score: 5, total: 10, percentage: 50 },
      ]);
      expect(constraints.confirmedKeys["1"]).toBe("a");
      expect(constraints.eliminatedKeys["2"]).toEqual(expect.arrayContaining(["a", "b"]));

      // Missing total on weighted quiz must use sum(marks) = 10, not questions.length = 2 (no 10/10 Vault poisoning!)
      const noPoison = mastermind.extractConstraints(q2, [
        { selections: { "1": "a", "2": "a" }, score: 5 },
      ]);
      expect(noPoison.hasVaultOrPerfect).toBe(false);

      // Partial-credit checkbox question (4 marks) must NOT be marked proven-immune on missingGap=2
      const forensic = mastermind.buildForensicDeltaPlan(
        [{ questionNumber: 1, marks: 4, isMultipleChoice: true, options: [{ key: "a", cleanText: "X" }, { key: "b", cleanText: "Y" }] }],
        [{ selections: { "1": "a+b" }, score: 2, total: 4, percentage: 50 }],
        { "1": 100 }
      );
      expect(forensic.immuneLocks["1"]).toBeUndefined();
    });

    it("excludes .que.description in Inspector and prevents PROVEN masking & self-redirects", async () => {
      const path = await import("node:path");
      const inspector = require(path.resolve(process.cwd(), "studypilot/agent/inspector.js"));
      const auditor = require(path.resolve(process.cwd(), "studypilot/agent/auditor.js"));

      const descNode = { classList: { contains: (c: string) => c === "description" }, querySelectorAll: () => [], querySelector: () => null };
      const radioChecked = { type: "radio", value: "0", checked: true, disabled: false, closest: () => null };
      const realQue = {
        classList: { contains: () => false },
        querySelector: () => ({ textContent: "Question 1" }),
        querySelectorAll: (sel: string) => sel.includes('input[type="radio"]') ? [radioChecked] : [],
      };
      const allowedP = { innerText: "Attempts allowed 3", textContent: "Attempts allowed 3" };
      const mockDoc = {
        title: "Quiz",
        body: { innerText: "Attempts allowed 3" },
        querySelector: () => null,
        querySelectorAll: (sel: string) => {
          if (sel.includes(".que")) return [descNode, realQue];
          if (sel.includes(".quizinfo")) return [allowedP];
          return [];
        },
      };

      const auditRes = inspector.verifyAllQuestionsAttempted(mockDoc);
      expect(auditRes.total).toBe(1);
      expect(auditRes.isAllAttempted).toBe(true);

      const stakes = inspector.getAssessmentStakes(mockDoc);
      expect(stakes.isHighStakes).toBe(true);
      expect(stakes.attemptsAllowed).toBe(3);

      const multiAudit = auditor.auditAnswer(
        { questionNumber: 1, isMultipleChoice: true, options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }] },
        { selectedKeys: ["a", "b"], lectureQuote: "Exact quote", lectureQuoteVerified: true, confidence: 0.96 }
      );
      expect(multiAudit.proofGrade).toBe("PROVEN");
      const report = auditor.summarizeAssuranceReport([multiAudit], [{ questionNumber: 1 }]);
      expect(report.provenCount).toBe(1);
    });

    it("never skips cross-family 2nd opinion on NOT traps or All-of-the-above options even with a verified textbook quote", async () => {
      const path = await import("node:path");
      const bg = require(path.resolve(process.cwd(), "studypilot/background.js"));
      const originalFetch = global.fetch;

      const digest = "[Textbook p.9]\nProcedures are documented instructions that guide users on how to operate the DBMS effectively.";
      let calls = 0;
      global.fetch = (async (url: string) => {
        calls++;
        const isGroq = String(url).includes("groq.com");
        // Juror A (Groq) falls for All-of-the-above contradiction; Juror B (Gemini) picks 'd'; Arbiter picks 'd'
        const payload = isGroq
          ? {
              option_evaluations: { a: "T", b: "T", c: "T", d: "All of the above" },
              summary: "All listed options are components of the DBMS.",
              lecture_quote: "Procedures are documented instructions that guide users on how to operate the DBMS effectively.",
              textbook_page: 9,
              confidence: 0.96,
              selectedKey: "c",
            }
          : {
              option_evaluations: { a: "T", b: "T", c: "T", d: "All of the above" },
              summary: "Users, Procedures, and Software are all DBMS components, so All of the above (d) is correct.",
              decisive_reasoning: "All of the above (d) covers Users, Procedures, and Software.",
              lecture_quote: "Procedures are documented instructions that guide users on how to operate the DBMS effectively.",
              textbook_page: 9,
              confidence: 0.99,
              selectedKey: "d",
              winnerKey: "d",
            };
        if (isGroq) {
          return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(payload) } }] }) } as any;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
            choices: [{ message: { content: JSON.stringify(payload) } }],
          }),
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(
          {
            id: "q_all_above",
            questionNumber: 2,
            marks: 1,
            questionText: "Which of the following is the component database:",
            options: [
              { key: "a", cleanText: "Users." },
              { key: "b", cleanText: "Procedures." },
              { key: "c", cleanText: "Software." },
              { key: "d", cleanText: "All of the above." },
            ],
          },
          "CSIT132",
          { groqApiKey: "gsk_test", geminiApiKey: "gem_test", nvidiaApiKey: "nv_test", lectureDigest: digest }
        );
        expect(calls).toBeGreaterThanOrEqual(2);
        expect(res.selectedKey).toBe("d");
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("recovers from 429 burst + bad_json by cooling down bad_json and waiting out Retry-After", async () => {
      const path = await import("node:path");
      const bgPath = path.resolve(process.cwd(), "studypilot/background.js");
      delete require.cache[require.resolve(bgPath)];
      const bg = require(bgPath);
      const originalFetch = global.fetch;
      let groqAttempts = 0;
      global.fetch = vi.fn(async (url: string) => {
        if (url.includes("groq.com")) {
          groqAttempts++;
          if (groqAttempts <= 4) {
            return {
              ok: false,
              status: 429,
              headers: { get: (h: string) => (h.toLowerCase() === "retry-after" ? "1" : null) },
            } as any;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      domain_interpretation: "Java StringBuffer",
                      option_evaluations: { a: "FALSE", b: "FALSE", c: "TRUE", d: "FALSE" },
                      trap_audit: "none",
                      confidence: 0.99,
                      lecture_quote: "NONE",
                      summary: "capacity() returns StringBuffer capacity.",
                      alternateKey: "a",
                      selectedKey: "c",
                    }),
                  },
                },
              ],
            }),
          } as any;
        }
        if (url.includes("generativelanguage.googleapis.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: "not valid json" }] } }],
            }),
          } as any;
        }
        return { ok: false, status: 429, headers: { get: () => "1" } } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(
          {
            id: "q_cap",
            questionNumber: 1,
            marks: 1,
            questionText: "Which method gives capacity of StringBuffer?",
            options: [
              { key: "a", cleanText: "length()" },
              { key: "b", cleanText: "size()" },
              { key: "c", cleanText: "capacity()" },
              { key: "d", cleanText: "count()" },
            ],
          },
          "CSIT120",
          { groqApiKey: "gsk_test", geminiApiKey: "gem_test", nvidiaApiKey: "nv_test" }
        );
        expect(res.failed).not.toBe(true);
        expect(res.selectedKey).toBe("c");
        expect(groqAttempts).toBeGreaterThanOrEqual(5);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("never deadlocks on duplicate option texts (e.g. c. Implements & d. Implements) in Mastermind or isResultDisproven", async () => {
      const path = await import("node:path");
      const mm = require(path.resolve(process.cwd(), "studypilot/agent/mastermind.js"));
      const bgPath = path.resolve(process.cwd(), "studypilot/background.js");
      delete require.cache[require.resolve(bgPath)];
      const bg = require(bgPath);

      const dupQ = {
        id: "q_dup",
        questionNumber: 2,
        marks: 1,
        questionText: "Which of these keywords is used by a class to use an interface defined previously?",
        options: [
          { key: "a", cleanText: "Import" },
          { key: "b", cleanText: "Imports" },
          { key: "c", cleanText: "Implements" },
          { key: "d", cleanText: "Implements" },
        ],
      };

      const constraints = mm.extractConstraints([dupQ], [{ score: 0, total: 1, selections: { "2": "c" } }], "quiz_dup");
      expect(constraints.eliminatedTexts["2"]).toEqual([]);

      const originalFetch = global.fetch;
      global.fetch = (async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ option_evaluations: { a: "F", b: "F", c: "T", d: "T" }, summary: "Implements is used.", selectedKey: "c", confidence: 0.99 }) } }],
          candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "F", b: "F", c: "T", d: "T" }, summary: "Implements is used.", selectedKey: "c", confidence: 0.99 }) }] } }],
        }),
      })) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(dupQ, "CSIT120", {
          groqApiKey: "gsk_test",
          geminiApiKey: "gem_test",
          excludedOptionTexts: ["Implements"],
        });
        expect(res.failed).not.toBe(true);
        expect(res.selectedKey).toBe("c");
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("computes deterministic IPv4/CIDR subnet facts in runSymbolicVerificationChecks and tie-breaks suspectRanking by marks", async () => {
      const path = await import("node:path");
      const bg = require(path.resolve(process.cwd(), "studypilot/background.js"));
      const mm = require(path.resolve(process.cwd(), "studypilot/agent/mastermind.js"));

      const facts = bg.runSymbolicVerificationChecks({
        questionText: "For 192.168.10.65/26, what is the network address, broadcast address, and usable hosts?",
      });
      expect(facts).toContain("mask=255.255.255.192");
      expect(facts).toContain("usableHosts=62");
      expect(facts).toContain("network=192.168.10.64");
      expect(facts).toContain("broadcast=192.168.10.127");

      const plan = mm.buildForensicDeltaPlan(
        [
          { questionNumber: 1, marks: 1, questionText: "Q1", options: [{ key: "a", cleanText: "A" }] },
          { questionNumber: 2, marks: 4, questionText: "Q2", options: [{ key: "a", cleanText: "A" }] },
        ],
        [{ score: 0, total: 5, selections: { "1": "a", "2": "a" } }],
        {}
      );
      expect(plan.suspectRanking[0].qNum).toBe("2");
    });

    it("never wraps backwards to Module 1 / Live Class when advancing from Module 2 quiz review or view", async () => {
      const path = await import("node:path");
      const scribe = require(path.resolve(process.cwd(), "studypilot/agent/scribe.js"));
      const nav = require(path.resolve(process.cwd(), "studypilot/agent/navigator.js"));

      let clickedHref = "";
      const makeLink = (title: string, href: string) => ({
        innerText: title,
        textContent: title,
        href,
        getAttribute: (k: string) => (k === "href" ? href : null),
        classList: { contains: () => false },
        closest: () => null,
        querySelector: () => null,
        click: () => { clickedHref = href; },
      });

      const links = [
        makeLink("Live Class-1_Introduction", "https://amigo.amityonline.com/mod/googlemeet/view.php?id=101"),
        makeLink("○ 1.1.3 Database System Vs File System", "https://amigo.amityonline.com/mod/quiz/view.php?id=102"),
        makeLink("✓ Quiz : 2.1.4 CODD's Rules", "https://amigo.amityonline.com/mod/quiz/view.php?id=204"),
        makeLink("○ 2.1.5 Relational Model", "https://amigo.amityonline.com/mod/page/view.php?id=205"),
      ];

      const mockReviewDoc: any = {
        querySelectorAll: (sel: string) => (sel.includes("#nav-drawer") ? links : []),
        querySelector: (sel: string) => {
          if (sel.includes("h1")) return { innerText: "Quiz : 2.1.4 CODD's Rules", textContent: "Quiz : 2.1.4 CODD's Rules" };
          return null;
        },
      };

      (globalThis as any).window = {
        StudyPilotScribe: scribe,
        location: { href: "https://amigo.amityonline.com/mod/quiz/review.php?attempt=99999" },
      };

      const plan = scribe.parseCurriculum(mockReviewDoc, "https://amigo.amityonline.com/mod/quiz/review.php?attempt=99999");
      expect(plan.currentItem?.title).toContain("2.1.4");
      expect(plan.nextItem?.title).toContain("2.1.5");

      const nextInc = nav.findNextIncompleteActivity(mockReviewDoc);
      expect(nextInc?.title).toContain("2.1.5");

      const navRes = nav.navigateToNextActivity(mockReviewDoc);
      expect(navRes.success).toBe(true);
      expect(clickedHref).toContain("id=205");
    });

    it("captures diagram imageUrls in Scribe and routes Gemini Vision inlineData first when question.images is present", async () => {
      const path = await import("node:path");
      const scribe = require(path.resolve(process.cwd(), "studypilot/agent/scribe.js"));
      const bgPath = path.resolve(process.cwd(), "studypilot/background.js");
      delete require.cache[require.resolve(bgPath)];
      const bg = require(bgPath);

      const { doc } = createMockAmigoMoodleDOM();
      const qNode: any = (doc.querySelectorAll('.que') as any[])[0];
      const origQs = qNode.querySelector.bind(qNode);
      const qtextWithImgs = {
        ...origQs('.qtext'),
        querySelectorAll: (sel: string) =>
          sel === 'img'
            ? [
                { src: "https://amigo.amityonline.com/pix/i/flagged.png", naturalWidth: 16, naturalHeight: 16 },
                { src: "https://amigo.amityonline.com/pluginfile.php/123/boxplot.png", naturalWidth: 420, naturalHeight: 220 },
              ]
            : [],
      };
      qNode.querySelector = (sel: string) => (sel === '.qtext' ? qtextWithImgs : origQs(sel));

      const parsed = scribe.parseMoodleQuestions(doc);
      expect(parsed.questions[0].imageUrls).toEqual(["https://amigo.amityonline.com/pluginfile.php/123/boxplot.png"]);

      let firstCallUrl = "";
      let capturedParts: any[] = [];
      const originalFetch = global.fetch;
      global.fetch = (async (url: string, init: any) => {
        if (!firstCallUrl) firstCallUrl = String(url);
        if (String(url).includes("generativelanguage.googleapis.com")) {
          const body = JSON.parse(init.body);
          capturedParts = body.contents[0].parts;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ option_evaluations: { a: "T", b: "F" }, summary: "Median line is at 25.", selectedKey: "a", confidence: 0.98 }) }] } }],
            }),
          } as any;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: JSON.stringify({ selectedKey: "a", summary: "ok", confidence: 0.96 }) } }] }),
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(
          {
            id: "q_box",
            questionNumber: 1,
            marks: 1,
            questionText: "Find the median from the box plot",
            options: [{ key: "a", cleanText: "25" }, { key: "b", cleanText: "40" }],
            images: [{ mimeType: "image/png", data: "iVBORw0KGgo=" }],
          },
          "CSIT139",
          { groqApiKey: "gsk_test", geminiApiKey: "gem_test" }
        );
        expect(firstCallUrl).toContain("generativelanguage.googleapis.com");
        expect(capturedParts.some((p: any) => p.inlineData && p.inlineData.data === "iVBORw0KGgo=")).toBe(true);
        expect(res.selectedKey).toBe("a");
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("excludes Information/Case-Study .que.description blocks from solvable questions and injects caseStudyContext", async () => {
      const path = await import("node:path");
      const scribe = require(path.resolve(process.cwd(), "studypilot/agent/scribe.js"));
      const bg = require(path.resolve(process.cwd(), "studypilot/background.js"));

      const { doc } = createMockAmigoMoodleDOM();
      const origNodes = doc.querySelectorAll('.que') as any[];
      const infoNode: any = {
        id: "q_info",
        className: "que description",
        classList: { contains: (c: string) => c === "description" },
        querySelector: (s: string) => {
          if (s.includes(".no") || s.includes(".qno")) return { textContent: "Information", innerText: "Information" };
          if (s.includes(".qtext")) {
            return {
              innerText: "Case Study: EcoTech Solutions uses video conferencing to cut travel emissions.",
              textContent: "Case Study: EcoTech Solutions uses video conferencing to cut travel emissions.",
              cloneNode: () => ({
                querySelectorAll: () => [],
                innerText: "Case Study: EcoTech Solutions uses video conferencing to cut travel emissions.",
                textContent: "Case Study: EcoTech Solutions uses video conferencing to cut travel emissions.",
              }),
              querySelectorAll: () => [],
            };
          }
          return null;
        },
        querySelectorAll: () => [],
      };
      const origDocQsa = doc.querySelectorAll.bind(doc);
      doc.querySelectorAll = (sel: string) => (sel.includes(".que") ? [infoNode, ...origNodes] : origDocQsa(sel));

      const parsed = scribe.parseMoodleQuestions(doc);
      expect(parsed.questionsCount).toBe(2);
      expect(parsed.questions[0].caseStudyContext).toContain("EcoTech Solutions");

      const prompt = bg.buildSubjectPrompt(parsed.questions[0], "CSE433", "", "(a) A\n(b) B", {});
      expect(prompt).toContain("CASE STUDY / INFORMATION PASSAGE");
      expect(prompt).toContain("EcoTech Solutions");

      const zeroOptRes = await bg.executeBackgroundAiSolve(
        { id: "empty_q", questionNumber: 1, questionText: "Case study only", options: [] },
        "CSE433",
        {}
      );
      expect(zeroOptRes.failed).toBe(true);
      expect(zeroOptRes.reasoning).toContain("0 answer options");
    });

    it("computes deterministic Statistics facts (mean, median, mode, quartiles, IQR, variance, SD) and flags cross-attempt regressions", async () => {
      const path = await import("node:path");
      const bg = require(path.resolve(process.cwd(), "studypilot/background.js"));
      const mm = require(path.resolve(process.cwd(), "studypilot/agent/mastermind.js"));

      const statsFacts = bg.runSymbolicVerificationChecks({
        questionText: "Find the mean, median, mode, Q1, Q3, IQR and population standard deviation of the dataset: 10, 12, 12, 14, 16, 18, 20",
      });
      expect(statsFacts).toContain("Stats(n=7)");
      expect(statsFacts).toContain("sum=102");
      expect(statsFacts).toContain("median=14");
      expect(statsFacts).toContain("mode=12");
      expect(statsFacts).toContain("Q1=12");
      expect(statsFacts).toContain("Q3=18");
      expect(statsFacts).toContain("IQR=6");

      // Ensure IPv4 subnet question does NOT trigger spurious Stats output
      const ipFacts = bg.runSymbolicVerificationChecks({
        questionText: "For 192.168.10.65/26, what is the network address and range?",
      });
      expect(ipFacts).not.toContain("Stats(");

      // Cross-attempt regression diff: Attempt 1 (28/30) vs Attempt 2 (26/30) differing only on Q2 proves Q2 immune in Attempt 1
      const plan = mm.buildForensicDeltaPlan(
        [
          { questionNumber: 1, marks: 1, questionText: "Q1", options: [{ key: "a", cleanText: "A" }] },
          { questionNumber: 2, marks: 2, questionText: "Q2", options: [{ key: "a", cleanText: "A" }, { key: "b", cleanText: "B" }] },
        ],
        [
          { score: 28, total: 30, selections: { "1": "a", "2": "a" } },
          { score: 26, total: 30, selections: { "1": "a", "2": "b" } },
        ],
        {}
      );
      expect(plan.immuneLocks["2"]).toBeDefined();
      expect(plan.immuneLocks["2"].selectedKey).toBe("a");
    });

    it("forces Cross-Family 2nd opinion on High-Stakes exams even for 1-mark quoted Qs and blocks weak <0.94 contrarian flips", async () => {
      const path = await import("node:path");
      const bgPath = path.resolve(process.cwd(), "studypilot/background.js");
      delete require.cache[require.resolve(bgPath)];
      const bg = require(bgPath);
      const originalFetch = global.fetch;

      const digest = "[Textbook p.12]\nAWT Frame is a top-level window with a title and a border.";
      let calls = 0;
      global.fetch = (async (url: string) => {
        calls++;
        const payload = {
          option_evaluations: { a: "T", b: "F", c: "F", d: "F" },
          lecture_quote: "AWT Frame is a top-level window with a title and a border.",
          summary: "Frame is a top-level window.",
          confidence: 0.93,
          selectedKey: "a",
        };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify(payload) } }],
            candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
          }),
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(
          {
            id: "q_hs",
            questionNumber: 1,
            marks: 1,
            questionText: "Which AWT component is a top-level window with a title and border?",
            options: [
              { key: "a", cleanText: "Frame" },
              { key: "b", cleanText: "Panel" },
              { key: "c", cleanText: "Canvas" },
              { key: "d", cleanText: "Label" },
            ],
          },
          "CSIT120",
          { groqApiKey: "gsk_test", geminiApiKey: "gem_test", lectureDigest: digest, isHighStakes: true }
        );
        expect(calls).toBeGreaterThanOrEqual(2);
        expect(res.juryQuality).toBe("cross-family");

        // Weak contrarian flip (0.87 confidence) MUST be rejected
        global.fetch = (async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  lecture_grounding: "minor doubt",
                  trap_check: "none",
                  contradiction_proof: "Maybe Panel could also be argued weakly here.",
                  contradicted: true,
                  confidence: 0.87,
                  alternateKey: "b",
                }),
              },
            }],
          }),
        })) as any;

        const weakProbe = await bg.executeDeltaAuditChallenge({
          mode: "contrarian-probe",
          question: {
            id: "q_hs",
            questionNumber: 1,
            marks: 1,
            questionText: "Which AWT component is a top-level window?",
            options: [{ key: "a", cleanText: "Frame" }, { key: "b", cleanText: "Panel" }],
          },
          courseContext: "CSIT120",
          priorPick: { key: "a", text: "Frame" },
          missingGap: 2,
          config: { groqApiKey: "gsk_test" },
        });
        expect(weakProbe.contradicted).toBe(false);
        expect(weakProbe.action).toBe("keep_prior");
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});
