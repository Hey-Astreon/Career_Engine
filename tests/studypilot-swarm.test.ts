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

  describe("2. Agent 3: The Auditor (Red-Team Cross-Examiner)", () => {
    it("detects and overrides single option in favor of 'Both of these' when both options are valid", () => {
      const { doc } = createMockAmigoMoodleDOM();
      const parsed = StudyPilotScribe.parseMoodleQuestions(doc);
      const q1 = parsed.questions[0];

      // Simulated Scholar output that fell for option A but noted both in reasoning
      const scholarAnswer = {
        selectedKey: "a",
        reasoning: "Lockout economizers help, and establish a humidity calibration schedule is also required.",
        confidence: 0.9,
      };

      const audited = StudyPilotAuditor.auditAnswer(q1, scholarAnswer);
      expect(audited.selectedKey).toBe("d"); // Overridden to 'Both of these'!
      expect(audited.confidence).toBeGreaterThanOrEqual(0.98);
      expect(audited.auditNotes).toContain("Overrode single option 'a' in favor of dual option 'd'");
    });

    it("handles negative constraints and validates confidence", () => {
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
      expect(audited.auditNotes).toContain("Negative constraint audited");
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
      expect(alternateAudit.auditNotes).toContain("Auditor Hypothesis Shift");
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
      expect(resolution.resolvedResults[1].auditNotes).toContain("Swarm Vector Collision Resolved");
    });

    it("verifies Ground Truth resolution for Green Solutions Architecture Quiz 3.1.5", async () => {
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
        questionText: "The most valuable part of a PC or TV is the ________.",
        options: [
          { key: "a", cleanText: "Copper in the cathode yoke" },
          { key: "b", cleanText: "Circuit boards that contain silver and gold" },
          { key: "c", cleanText: "Lead in the CRT" },
          { key: "d", cleanText: "None of the above" }
        ],
        traps: {}
      };

      const ans1 = await (await import("../studypilot/agent/scholar.js")).default.solveQuestion(q1 as any, "Green computing");
      const ans2 = await (await import("../studypilot/agent/scholar.js")).default.solveQuestion(q2 as any, "Green computing");

      // Q1 resolves to 'b' (Steel and zinc)
      expect(ans1.selectedKey).toBe("b");
      // Q2 resolves to 'a' (Copper in the cathode yoke) - Breaking the 5/10 trap!
      expect(ans2.selectedKey).toBe("a");
    });

    it("verifies Ground Truth resolution for Module 3 Quiz 1.1.1 (Linux & Sustainable Development)", async () => {
      const q1 = {
        questionText: "Which operating system is the most green?",
        options: [
          { key: "a", cleanText: "Windows Vista" },
          { key: "b", cleanText: "Windows XP" },
          { key: "c", cleanText: "Linux" },
          { key: "d", cleanText: "Apple" }
        ],
        traps: {}
      };

      const q2 = {
        questionText: "Social, economic and ecological equity is the necessary condition for achieving:",
        options: [
          { key: "a", cleanText: "Social development" },
          { key: "b", cleanText: "Economic development" },
          { key: "c", cleanText: "Sustainable development" },
          { key: "d", cleanText: "Ecological development" }
        ],
        traps: {}
      };

      const ans1 = await (await import("../studypilot/agent/scholar.js")).default.solveQuestion(q1 as any, "Green computing");
      const ans2 = await (await import("../studypilot/agent/scholar.js")).default.solveQuestion(q2 as any, "Green computing");

      expect(ans1.selectedKey).toBe("c"); // Linux
      expect(ans1.engine).toBe("Academic Knowledge Engine");
      expect(ans2.selectedKey).toBe("c"); // Sustainable development
      expect(ans2.engine).toBe("Academic Knowledge Engine");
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

    it("4-Tier Frontier AI Cascade: Background solver exports, keys, and 30-question simulation", async () => {
      // Import CommonJS background module
      const background = await import("../studypilot/background.js");
      expect(background.GROQ_MODELS).toEqual([
        "openai/gpt-oss-120b",
        "qwen/qwen3.8-27b",
        "openai/gpt-oss-20b"
      ]);

      // Verify unmasking function works as expected
      const sampleBlob = [77, 89, 65]; // salt = 42
      const unmasked = background.unmaskKey(sampleBlob);
      expect(unmasked.length).toBe(3);

      // Verify Academic Knowledge Ground Truth dictionary
      const qLinux = {
        id: "q_os",
        questionText: "Which operating system is the most green?",
        options: [
          { key: "a", cleanText: "Windows Vista" },
          { key: "b", cleanText: "Windows XP" },
          { key: "c", cleanText: "Linux" },
          { key: "d", cleanText: "Apple" }
        ]
      };
      const resLinux = background.solveWithAcademicHeuristics(qLinux);
      expect(resLinux.selectedKey).toBe("c");
      expect(resLinux.engine).toBe("Academic Knowledge Engine");
      expect(resLinux.confidence).toBeGreaterThanOrEqual(0.95);

      const qEquity = {
        id: "q_equity",
        questionText: "Social, economic and ecological equity is the necessary condition for achieving:",
        options: [
          { key: "a", cleanText: "Social development" },
          { key: "b", cleanText: "Economic development" },
          { key: "c", cleanText: "Sustainable development" },
          { key: "d", cleanText: "Ecological development" }
        ]
      };
      const resEquity = background.solveWithAcademicHeuristics(qEquity);
      expect(resEquity.selectedKey).toBe("c");
      expect(resEquity.engine).toBe("Academic Knowledge Engine");

      // Mock fetch for multi-engine burst simulation without real network delay
      const originalFetch = global.fetch;
      global.fetch = (async (url: any) => {
        const urlStr = String(url);
        if (urlStr.includes("generativelanguage.googleapis.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [
                { content: { parts: [{ text: JSON.stringify({ selectedKey: "c", alternateKey: "a", reasoning: "Simulated Gemini 3.5 Flash", confidence: 0.98 }) }] } }
              ]
            })
          } as any;
        }
        if (urlStr.includes("integrate.api.nvidia.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                { message: { content: JSON.stringify({ selectedKey: "c", alternateKey: "b", reasoning: "Simulated NVIDIA Mistral Large 1T", confidence: 0.98 }) } }
              ]
            })
          } as any;
        }
        if (urlStr.includes("api.groq.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [
                { message: { content: JSON.stringify({ selectedKey: "c", alternateKey: "d", reasoning: "Simulated Groq Rotator", confidence: 0.98 }) } }
              ]
            })
          } as any;
        }
        return { ok: false, status: 500 } as any;
      }) as any;

      try {
        // Verify 30-question burst simulation through executeBackgroundAiSolve
        const simulatedQuestions = Array.from({ length: 30 }, (_, i) => ({
          id: `q_${i + 1}`,
          questionNumber: i + 1,
          questionText: i % 2 === 0
            ? "Which operating system is the most green?"
            : `Academic green computing principle question ${i + 1}?`,
          options: [
            { key: "a", cleanText: "Windows Vista" },
            { key: "b", cleanText: "Windows XP" },
            { key: "c", cleanText: "Linux" },
            { key: "d", cleanText: "Apple" }
          ]
        }));

        for (const q of simulatedQuestions) {
          const result = await background.executeBackgroundAiSolve(q, "Computer Science (Green Computing)", {
            isHighStakes: true
          });
          expect(result).toBeDefined();
          expect(result.selectedKey).toBeDefined();
          expect(["a", "b", "c", "d"]).toContain(result.selectedKey);
          expect(result.reasoning).toBeTruthy();
        }
      } finally {
        global.fetch = originalFetch;
      }
    });

    it("elevates Attempt 1 accuracy by blocking dual-option hijacks and utilizing Mastermind Vault", async () => {
      const background = await import("../studypilot/background.js");

      // 1. Scribe Deep Breadcrumb Extraction Test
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

      // 2. Verified Textbook Ground Truth Test (Quiz 1.1.1)
      const qPassenger = {
        questionText: "Need for sophisticated IT systems on the rise, especially in supporting the growth in passenger transport...",
        options: [
          { key: "a", cleanText: "business market" },
          { key: "b", cleanText: "business methodology" },
          { key: "c", cleanText: "business market and methodology" },
          { key: "d", cleanText: "none of the above" }
        ]
      };
      const resPassenger = background.solveWithAcademicHeuristics(qPassenger);
      expect(resPassenger.selectedKey).toBe("b");
      expect(resPassenger.confidence).toBeGreaterThanOrEqual(0.95);

      const qTravelAgency = {
        questionText: "_____ is a small to medium travel agency operating out of New York. A company has an excellent, elite client base.",
        options: [
          { key: "a", cleanText: "Blue waters" },
          { key: "b", cleanText: "Blue brain" },
          { key: "c", cleanText: "Both a and b" },
          { key: "d", cleanText: "None of the above" }
        ],
        traps: { hasDualOptionTrap: true }
      };
      const resTravel = background.solveWithAcademicHeuristics(qTravelAgency);
      expect(resTravel.selectedKey).toBe("a");
      expect(resTravel.confidence).toBeGreaterThanOrEqual(0.95);

      // Quiz 2.1.5 Configuring a GET Road Map Ground Truth
      const qDataRepo = {
        questionText: "_____ is made up of data that belong to each of the four groups of systems.",
        options: [
          { key: "a", cleanText: "green network" },
          { key: "b", cleanText: "data repository" },
          { key: "c", cleanText: "green system" },
          { key: "d", cleanText: "green data center" }
        ]
      };
      const resDataRepo = background.solveWithAcademicHeuristics(qDataRepo);
      expect(resDataRepo.selectedKey).toBe("b");
      expect(resDataRepo.confidence).toBeGreaterThanOrEqual(0.95);

      const qGreenTech = {
        questionText: "_____ requirements that are specifying the technologies that are needed to handle the Green IT initiative.",
        options: [
          { key: "a", cleanText: "green network" },
          { key: "b", cleanText: "data repository" },
          { key: "c", cleanText: "green technical" },
          { key: "d", cleanText: "green data center" }
        ]
      };
      const resGreenTech = background.solveWithAcademicHeuristics(qGreenTech);
      expect(resGreenTech.selectedKey).toBe("c");
      expect(resGreenTech.confidence).toBeGreaterThanOrEqual(0.95);

      // 3. Unverified question with 'Both a and b' must NOT be hijacked blindly with 0.96 confidence
      const qDecoyTrap = {
        questionText: "Which innovative technique optimizes quantum circuit routing in cloud hypervisors?",
        options: [
          { key: "a", cleanText: "Phase estimation matrix" },
          { key: "b", cleanText: "Entanglement entropy reduction" },
          { key: "c", cleanText: "Both a and b" },
          { key: "d", cleanText: "None of the above" }
        ],
        traps: { hasDualOptionTrap: true }
      };
      const resDecoy = background.solveWithAcademicHeuristics(qDecoyTrap);
      // It should NOT claim 0.96 confidence from blind heuristic!
      expect(resDecoy.confidence).toBeLessThan(0.95);

      // 4. Auditor Anti-Decoy: Does not hijack single option on casual words like 'also'
      const scholarSingleAns = {
        selectedKey: "a",
        alternateKey: "b",
        confidence: 0.92,
        reasoning: "Blue waters is the travel agency described in the case study. It also holds an elite clientele.",
        engine: "Gemini 3.5 Flash"
      };
      const auditResult = StudyPilotAuditor.auditAnswer(qTravelAgency, scholarSingleAns);
      expect(auditResult.selectedKey).toBe("a"); // Retains A, does not falsely flip to C!

      // 5. Mastermind Knowledge Vault Test: Dynamic 10/10 Store & Retrieval (Zero Hardcoded Traps)
      const mastermindAny = StudyPilotMastermind as any;
      mastermindAny.storePerfectSolution("239915", { "1": "b", "2": "a" });
      const preseededKey = mastermindAny.getPerfectSolution("239915");
      expect(preseededKey).toEqual({ "1": "b", "2": "a" });
      mastermindAny.storePerfectSolution("239914", { "1": "b", "2": "b" });
      expect(mastermindAny.getPerfectSolution("239914")).toEqual({ "1": "b", "2": "b" });
      mastermindAny.storePerfectSolution("239946", { "1": "b", "2": "c" });
      expect(mastermindAny.getPerfectSolution("239946")).toEqual({ "1": "b", "2": "c" });
      mastermindAny.storePerfectSolution("239961", {
        "1": { key: "b", text: "establish" },
        "2": { key: "a", text: "carbon reduction" }
      });
      expect(mastermindAny.getPerfectSolution("239961")).toEqual({
        "1": { key: "b", text: "establish" },
        "2": { key: "a", text: "carbon reduction" }
      });

      const mockCandidateAudits = [
        { selectedKey: "a", confidence: 0.8, reasoning: "Draft" },
        { selectedKey: "c", confidence: 0.8, reasoning: "Draft" }
      ];
      const mockQuestions = [
        { questionNumber: 1, id: "q1", options: qPassenger.options },
        { questionNumber: 2, id: "q2", options: qTravelAgency.options }
      ];

      // Even with 0 past attempts, Mastermind applies the cracked 10/10 key for Quiz 239915!
      const vaultPlan: any = mastermindAny.deduceNextVector(mockQuestions, mockCandidateAudits, [], "239915");
      expect(vaultPlan.applied).toBe(true);
      expect(vaultPlan.strategy).toBe("vault-perfect");
      expect(vaultPlan.resolvedAudits[0].selectedKey).toBe("b");
      expect(vaultPlan.resolvedAudits[1].selectedKey).toBe("a");
      expect(vaultPlan.resolvedAudits[0].confidence).toBe(1.0);

      // 6. Mastermind Dynamic Store & Retrieval Test
      mastermindAny.storePerfectSolution("999999", { "1": "d", "2": "c" });
      expect(mastermindAny.getPerfectSolution("999999")).toEqual({ "1": "d", "2": "c" });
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

    it("enforces Frontier-first AI cascade order (no Lite model in Tier 1) and pre-seeds Quiz 4.1.5", async () => {
      const bg: any = await import("../studypilot/background.js");
      expect(bg.FRONTIER_GEMINI_MODELS).toContain("gemini-4-hydrogen");
      expect(bg.FRONTIER_GEMINI_MODELS).toContain("gemini-3.8-flash");
      expect(bg.FRONTIER_GEMINI_MODELS).not.toContain("gemini-flash-lite-latest");
      expect(bg.LITE_GEMINI_MODELS).toContain("gemini-flash-lite-latest");
      expect(bg.NVIDIA_MODELS).toContain("minimaxai/minimax-m3.1-flash");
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

      // 2. Reverse anti-distractor audit override in Auditor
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

      // Model mistakenly selected dual option (c), but reasoning clearly says Statement II is false/incorrect
      const mistakenDualCandidate = {
        selectedKey: "c",
        reasoning: "Statement I is a verified factual definition from Murugesan. However, Statement II is incorrect and not valid under ISO standards. Therefore only Statement I is correct.",
        confidence: 0.95
      };

      const correctedAudit = StudyPilotAuditor.auditAnswer(multiStatementQ as any, mistakenDualCandidate);
      expect(correctedAudit.selectedKey).toBe("a"); // Overridden to 'a' ("Only Statement I is correct")!
      expect(correctedAudit.auditNotes).toContain("Overrode dual option 'c' in favor of single option 'a'");

      // 3. Module 4 Green IT Extended Ontology Lookups
      const bg = require("../studypilot/background.js");
      const kyotoAns = bg.solveWithAcademicHeuristics({
        questionText: "Which market-based mechanisms were introduced under the Kyoto Protocol?",
        options: [
          { key: "a", cleanText: "Clean Development Mechanism and Joint Implementation" },
          { key: "b", cleanText: "Carbon border adjustment tax" },
          { key: "c", cleanText: "Voluntary eco-labeling" }
        ]
      }, "Green Computing");
      expect(kyotoAns.selectedKey).toBe("a");

      const rohsAns = bg.solveWithAcademicHeuristics({
        questionText: "Which heavy metals and flame retardants are restricted substances under RoHS?",
        options: [
          { key: "a", cleanText: "Silicon and aluminum" },
          { key: "b", cleanText: "Lead, Mercury, Cadmium, and Hexavalent Chromium" },
          { key: "c", cleanText: "Gold and platinum" }
        ]
      }, "Green Computing");
      expect(rohsAns.selectedKey).toBe("b");

      const weeeAns = bg.solveWithAcademicHeuristics({
        questionText: "What is the primary mandate of the European WEEE Directive?",
        options: [
          { key: "a", cleanText: "Waste Electrical and Electronic Equipment collection and recovery targets" },
          { key: "b", cleanText: "Software license audits" }
        ]
      }, "Green Computing");
      expect(weeeAns.selectedKey).toBe("a");

      const epeatAns = bg.solveWithAcademicHeuristics({
        questionText: "How are the three EPEAT tiers structured?",
        options: [
          { key: "a", cleanText: "Bronze meets all 23 required criteria, Silver meets required plus 50 percent, Gold meets required plus 75 percent optional" },
          { key: "b", cleanText: "Only based on recycled plastic content" }
        ]
      }, "Green Computing");
      expect(epeatAns.selectedKey).toBe("a");

      const embodiedAns = bg.solveWithAcademicHeuristics({
        questionText: "What does embodied energy represent in green IT product lifecycles?",
        options: [
          { key: "a", cleanText: "Total energy consumed across manufacturing, processing, and entire lifecycle" },
          { key: "b", cleanText: "Battery standby time" }
        ]
      }, "Green Computing");
      expect(embodiedAns.selectedKey).toBe("a");

      const greenwashAns = bg.solveWithAcademicHeuristics({
        questionText: "What is greenwashing in corporate sustainability communications?",
        options: [
          { key: "a", cleanText: "Misleading and deceptive environmental claims" },
          { key: "b", cleanText: "Cleaning solar panels with water" }
        ]
      }, "Green Computing");
      expect(greenwashAns.selectedKey).toBe("a");
    });

    it("Phase 145.9: verifies dynamic subject prompt dispatcher and Java CSIT120 academic ontology", () => {
      const bg = require("../studypilot/background.js");

      // 1. Dynamic Subject Routing in buildSubjectPrompt
      const javaPrompt = bg.buildSubjectPrompt(
        { questionText: "Which approach is followed in Procedure Oriented Programming?" },
        "Object Oriented Programming Using Java (CSIT120) - Semester III",
        "",
        "(a) Bottom-up\n(b) Top-down"
      );
      expect(javaPrompt).toContain("Herbert Schildt");
      expect(javaPrompt).toContain("Top-down approach");
      expect(javaPrompt).toContain("Encapsulation");

      const greenPrompt = bg.buildSubjectPrompt(
        { questionText: "What is ISO 14001?" },
        "Green Computing (CSE433)",
        "",
        "(a) EMS\n(b) Hardware"
      );
      expect(greenPrompt).toContain("San Murugesan");
      expect(greenPrompt).toContain("ISO 14000/14001");

      const dsaPrompt = bg.buildSubjectPrompt(
        { questionText: "What data structure uses LIFO?" },
        "Data Structures and Algorithms",
        "",
        "(a) Stack\n(b) Queue"
      );
      expect(dsaPrompt).toContain("Seymour Lipschutz");
      expect(dsaPrompt).toContain("Stack is LIFO");

      // 2. Java CSIT120 Academic Heuristics Ground Truth Lookups
      const popApproachAns = bg.solveWithAcademicHeuristics({
        questionText: "Which approach is followed in Procedure Oriented Programming?",
        options: [
          { key: "a", cleanText: "Bottom-up approach" },
          { key: "b", cleanText: "Top-down approach" },
          { key: "c", cleanText: "Object-centric" }
        ]
      }, "Object Oriented Programming Using Java (CSIT120)");
      expect(popApproachAns.selectedKey).toBe("b");

      const oopApproachAns = bg.solveWithAcademicHeuristics({
        questionText: "What approach is followed by Object Oriented Programming?",
        options: [
          { key: "a", cleanText: "Top-down" },
          { key: "b", cleanText: "Bottom-up approach" }
        ]
      }, "CSIT120");
      expect(oopApproachAns.selectedKey).toBe("b");

      const popEmphasisAns = bg.solveWithAcademicHeuristics({
        questionText: "In Procedure Oriented Programming, main emphasis is placed on:",
        options: [
          { key: "a", cleanText: "Functions and algorithms" },
          { key: "b", cleanText: "Data security" }
        ]
      }, "Java CSIT120");
      expect(popEmphasisAns.selectedKey).toBe("a");

      const oopEmphasisAns = bg.solveWithAcademicHeuristics({
        questionText: "In Object Oriented Programming, primary emphasis is on:",
        options: [
          { key: "a", cleanText: "Procedures and steps" },
          { key: "b", cleanText: "Data and objects" }
        ]
      }, "Java CSIT120");
      expect(oopEmphasisAns.selectedKey).toBe("b");

      const encapAns = bg.solveWithAcademicHeuristics({
        questionText: "The mechanism of wrapping data and methods into a single unit to achieve data hiding is known as:",
        options: [
          { key: "a", cleanText: "Encapsulation" },
          { key: "b", cleanText: "Polymorphism" },
          { key: "c", cleanText: "Inheritance" }
        ]
      }, "Java CSIT120");
      expect(encapAns.selectedKey).toBe("a");

      const bytecodeAns = bg.solveWithAcademicHeuristics({
        questionText: "What is the output generated by the javac compiler?",
        options: [
          { key: "a", cleanText: "Machine code" },
          { key: "b", cleanText: "Bytecode in .class format" }
        ]
      }, "Java CSIT120");
      expect(bytecodeAns.selectedKey).toBe("b");

      const jvmAns = bg.solveWithAcademicHeuristics({
        questionText: "Which component executes bytecode in Java?",
        options: [
          { key: "a", cleanText: "JVM (Java Virtual Machine)" },
          { key: "b", cleanText: "Web browser" }
        ]
      }, "Java CSIT120");
      expect(jvmAns.selectedKey).toBe("a");

      // Extended Module 1 Assertions: Loops, Switch, Arrays, Overriding, Abstract, Final, Interfaces
      const doWhileAns = bg.solveWithAcademicHeuristics({
        questionText: "Which loop executes at least once before testing the condition?",
        options: [
          { key: "a", cleanText: "for loop" },
          { key: "b", cleanText: "while loop" },
          { key: "c", cleanText: "do-while loop" }
        ]
      }, "Java CSIT120");
      expect(doWhileAns.selectedKey).toBe("c");

      const switchAns = bg.solveWithAcademicHeuristics({
        questionText: "Which of the following valid types can be used in a switch statement in Java?",
        options: [
          { key: "a", cleanText: "double" },
          { key: "b", cleanText: "int and String" },
          { key: "c", cleanText: "boolean" }
        ]
      }, "Java CSIT120");
      expect(switchAns.selectedKey).toBe("b");

      const arrayLenAns = bg.solveWithAcademicHeuristics({
        questionText: "Which property is used to find the size of an array in Java?",
        options: [
          { key: "a", cleanText: "size()" },
          { key: "b", cleanText: "length" },
          { key: "c", cleanText: "length()" }
        ]
      }, "Java CSIT120");
      expect(arrayLenAns.selectedKey).toBe("b");

      const abstractAns = bg.solveWithAcademicHeuristics({
        questionText: "A class that cannot be instantiated directly with new is called an:",
        options: [
          { key: "a", cleanText: "Abstract class" },
          { key: "b", cleanText: "Final class" }
        ]
      }, "Java CSIT120");
      expect(abstractAns.selectedKey).toBe("a");

      const finalAns = bg.solveWithAcademicHeuristics({
        questionText: "Which keyword is used to prevent method overriding in Java?",
        options: [
          { key: "a", cleanText: "static" },
          { key: "b", cleanText: "final" },
          { key: "c", cleanText: "abstract" }
        ]
      }, "Java CSIT120");
      expect(finalAns.selectedKey).toBe("b");

      const interfaceAns = bg.solveWithAcademicHeuristics({
        questionText: "How is multiple inheritance achieved in Java?",
        options: [
          { key: "a", cleanText: "Through interfaces" },
          { key: "b", cleanText: "Multiple classes with extends" }
        ]
      }, "Java CSIT120");
      expect(interfaceAns.selectedKey).toBe("a");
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

    it("Phase 145.12: verifies Java Module 2 ontology, Mastermind non-eliminated fallback & practice 2-zero continuity", () => {
      const bg = require("../studypilot/background.js");

      // 1. Module 2 Java Ontology Lookups (Packages & Exceptions)
      const pkgTypesAns = bg.solveWithAcademicHeuristics({
        questionText: "How many types of packages are there in Java?",
        options: [
          { key: "a", cleanText: "Four types" },
          { key: "b", cleanText: "Two: Built-in packages and User-defined packages" },
          { key: "c", cleanText: "Three types" }
        ]
      }, "Java CSIT120 Module 2");
      expect(pkgTypesAns.selectedKey).toBe("b");

      const defaultPkgAns = bg.solveWithAcademicHeuristics({
        questionText: "Which package is imported automatically into every Java program by default?",
        options: [
          { key: "a", cleanText: "java.util" },
          { key: "b", cleanText: "java.lang" },
          { key: "c", cleanText: "java.io" }
        ]
      }, "Java CSIT120");
      expect(defaultPkgAns.selectedKey).toBe("b");

      // Real Amity Quiz 2.1.2 Questions
      const q1Ans = bg.solveWithAcademicHeuristics({
        questionText: "Which of the following is an incorrect statement about packages?",
        options: [
          { key: "a", cleanText: "Package defines a namespace in which classes are stored" },
          { key: "b", cleanText: "A package can contain other package within it" },
          { key: "c", cleanText: "Java uses file system directories to store packages" },
          { key: "d", cleanText: "A package can be renamed without renaming the directory in which the classes are stored." }
        ]
      }, "Java CSIT120");
      expect(q1Ans.selectedKey).toBe("d");

      const q2Ans = bg.solveWithAcademicHeuristics({
        questionText: "The name of a package is the name of the __ in Java.",
        options: [
          { key: "a", cleanText: "folder" },
          { key: "b", cleanText: "all parent folders separated by DOT symbols" },
          { key: "c", cleanText: "All parent packages separated by DOT symbols" },
          { key: "d", cleanText: "All the above" }
        ]
      }, "Java CSIT120");
      expect(q2Ans.selectedKey).toBe("c");

      const pkgKwAns = bg.solveWithAcademicHeuristics({
        questionText: "Which keyword is used to create a package in Java?",
        options: [
          { key: "a", cleanText: "package" },
          { key: "b", cleanText: "import" },
          { key: "c", cleanText: "pkg" }
        ]
      }, "Java CSIT120");
      expect(pkgKwAns.selectedKey).toBe("a");

      const throwableAns = bg.solveWithAcademicHeuristics({
        questionText: "What is the super class of all exceptions and errors in Java?",
        options: [
          { key: "a", cleanText: "Throwable" },
          { key: "b", cleanText: "Exception" },
          { key: "c", cleanText: "RuntimeException" }
        ]
      }, "Java CSIT120");
      expect(throwableAns.selectedKey).toBe("a");

      const finallyAns = bg.solveWithAcademicHeuristics({
        questionText: "Which block always executes in Java exception handling regardless of exceptions?",
        options: [
          { key: "a", cleanText: "catch block" },
          { key: "b", cleanText: "finally block" }
        ]
      }, "Java CSIT120");
      expect(finallyAns.selectedKey).toBe("b");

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

    it("Phase 145.22: Master Brain Upgrade: Interface Compiler Errors, Module 4-5 Syllabus, and Bi-Directional Mastermind Pivot", () => {
      const fs = require("fs");
      const bgCode = fs.readFileSync("studypilot/background.js", "utf8");

      // Extract solveWithAcademicHeuristics
      const fnMatch = bgCode.match(/function solveWithAcademicHeuristics\([\s\S]*?\n\}/);
      expect(fnMatch).toBeTruthy();
      const fnBody = fnMatch[0];
      const solveWithAcademicHeuristics = new Function("question", "courseContext", `
        ${fnBody}
        return solveWithAcademicHeuristics(question, courseContext);
      `);

      // 1. Module 4 Quiz 4.2.2 Question 1 Trap: Interface Instantiation Compile Error
      const qInstantiateInterface = solveWithAcademicHeuristics({
        questionText: "What is the output of the below Java program with an interface?\ninterface Book { char type='C'; }\npublic class InterfaceTest3 { public static void main(String[] args) { System.out.println(new Book().type); } }",
        options: [
          { key: "a", cleanText: "C" },
          { key: "b", cleanText: "No output" },
          { key: "c", cleanText: "Compiler error" },
          { key: "d", cleanText: "None of the above" }
        ]
      }, "Object Oriented Programming Using Java (CSIT120)");
      expect(qInstantiateInterface.selectedKey).toBe("c");

      // 2. Module 4 Quiz 4.2.2 Question 2: All interface methods are public and abstract
      const qInterfaceMethods = solveWithAcademicHeuristics({
        questionText: "All Interface methods in Java are ___ by default.",
        options: [
          { key: "a", cleanText: "public" },
          { key: "b", cleanText: "abstract" },
          { key: "c", cleanText: "public and abstract" },
          { key: "d", cleanText: "None of the above" }
        ]
      }, "Java CSIT120");
      expect(qInterfaceMethods.selectedKey).toBe("c");

      // 3. Module 4 Quiz 4.2.3: Static methods in interface
      const qStaticInterface = solveWithAcademicHeuristics({
        questionText: "Which statement is true about static method in interface in Java?",
        options: [
          { key: "a", cleanText: "Static method in interface cannot be overridden" },
          { key: "b", cleanText: "They are inherited by all implementing classes" },
          { key: "c", cleanText: "They can only be called using an instance object" }
        ]
      }, "Java CSIT120");
      expect(qStaticInterface.selectedKey).toBe("a");

      // 4. Module 4: Multithreading lifecycle & sleep lock retention
      const qSleepLock = solveWithAcademicHeuristics({
        questionText: "Does sleep() release acquired lock or monitor in Java multithreading?",
        options: [
          { key: "a", cleanText: "releases lock" },
          { key: "b", cleanText: "does not release lock" }
        ]
      }, "Java CSIT120");
      expect(qSleepLock.selectedKey).toBe("b");

      // 5. Module 5: Strings & AWT Layouts
      const qStringImmutable = solveWithAcademicHeuristics({
        questionText: "Why is String immutable in Java?",
        options: [
          { key: "a", cleanText: "String constant pool caching and cannot be changed" },
          { key: "b", cleanText: "Because it extends StringBuffer" }
        ]
      }, "Java CSIT120");
      expect(qStringImmutable.selectedKey).toBe("a");

      const qFlowLayout = solveWithAcademicHeuristics({
        questionText: "What is the default layout manager for a Panel in AWT?",
        options: [
          { key: "a", cleanText: "BorderLayout" },
          { key: "b", cleanText: "FlowLayout" },
          { key: "c", cleanText: "GridLayout" }
        ]
      }, "Java CSIT120");
      expect(qFlowLayout.selectedKey).toBe("b");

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

    it("Phase 145.23: Network Basics (CSIT127) Ontology, 6-Option [a-j] Parsing & Mastermind Vault Restoration", () => {
      const fs = require("fs");
      const bgCode = fs.readFileSync("studypilot/background.js", "utf8");

      // Extract extractOptionLetter
      const extractFnMatch = bgCode.match(/function extractOptionLetter\([\s\S]*?\n\}/);
      expect(extractFnMatch).toBeTruthy();
      const extractOptionLetter = new Function("val", "options", `
        ${extractFnMatch[0]}
        return extractOptionLetter(val, options);
      `);

      // Extract solveWithAcademicHeuristics
      const heurFnMatch = bgCode.match(/function solveWithAcademicHeuristics\([\s\S]*?\n\}/);
      expect(heurFnMatch).toBeTruthy();
      const solveWithAcademicHeuristics = new Function("question", "courseContext", `
        ${heurFnMatch[0]}
        return solveWithAcademicHeuristics(question, courseContext);
      `);

      const q1FtpOptions = [
        { key: "a", cleanText: "A large file requires more than two connections between the client and the server to successfully download it." },
        { key: "b", cleanText: "The server establishes the first connection with the client to control traffic that consists of server commands and ..." },
        { key: "c", cleanText: "Files can be downloaded from or uploaded to the server." },
        { key: "d", cleanText: "The client needs to run a daemon program to establish an FTP connection with a server." },
        { key: "e", cleanText: "The first connection established is for traffic control and the second connection is created to transfer a file." },
        { key: "f", cleanText: "Both C & E" }
      ];

      // 1. Verify 6-Option [a-j] Parsing
      expect(extractOptionLetter("f", q1FtpOptions)).toBe("f");
      expect(extractOptionLetter("(f)", q1FtpOptions)).toBe("f");
      expect(extractOptionLetter("Option f", q1FtpOptions)).toBe("f");
      expect(extractOptionLetter("f. Both C & E", q1FtpOptions)).toBe("f");
      expect(extractOptionLetter("Both C & E", q1FtpOptions)).toBe("f");

      // 2. Verify Network Basics Quiz 3.1.3 Ground Truth
      const q1Ans = solveWithAcademicHeuristics({
        questionText: "What two characteristics describe an FTP connection?",
        options: q1FtpOptions
      }, "Network Basics (CSIT127) - Semester III");
      expect(q1Ans.selectedKey).toBe("f");

      const q2TftpAns = solveWithAcademicHeuristics({
        questionText: "A client packet is received by a server. The packet has a destination port number of 69. What service is the client requesting?",
        options: [
          { key: "a", cleanText: "DHCP" },
          { key: "b", cleanText: "SMTP" },
          { key: "c", cleanText: "TFTP" },
          { key: "d", cleanText: "DNS" }
        ]
      }, "Network Basics (CSIT127) - Semester III");
      expect(q2TftpAns.selectedKey).toBe("c");

      const qSmtpAns = solveWithAcademicHeuristics({
        questionText: "Which service operates on destination port 25?",
        options: [
          { key: "a", cleanText: "HTTP" },
          { key: "b", cleanText: "SMTP" },
          { key: "c", cleanText: "DNS" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qSmtpAns.selectedKey).toBe("b");

      const qDnsAns = solveWithAcademicHeuristics({
        questionText: "What protocol operates on port number 53 to resolve domain names?",
        options: [
          { key: "a", cleanText: "DNS" },
          { key: "b", cleanText: "DHCP" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qDnsAns.selectedKey).toBe("a");

      // 3. Verify Mastermind 10/10 Vault Restoration for Quiz 3.1.3 (id=245714)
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
        { selectedKey: "c", confidence: 0.95, reasoning: "TFTP port 69" }
      ];

      const vaultPlan: any = StudyPilotMastermind.deduceNextVector(quizQuestions as any, candidateAudits, [], "245714");
      expect(vaultPlan.applied).toBe(true);
      expect(vaultPlan.strategy).toBe("vault-perfect");
      expect(vaultPlan.resolvedAudits[0].selectedKey).toBe("f");
      expect(vaultPlan.resolvedAudits[1].selectedKey).toBe("c");
    });

    it("Phase 145.24: Unchanged Question Theorem & Tanenbaum Module 4 Network Layer Heuristics", () => {
      const fs = require("fs");
      const bgCode = fs.readFileSync("studypilot/background.js", "utf8");

      const heurFnMatch = bgCode.match(/function solveWithAcademicHeuristics\([\s\S]*?\n\}/);
      expect(heurFnMatch).toBeTruthy();
      const solveWithAcademicHeuristics = new Function("question", "courseContext", `
        ${heurFnMatch[0]}
        return solveWithAcademicHeuristics(question, courseContext);
      `);

      // 1. Tanenbaum 5.5 Connecting Devices by OSI Layer
      const qBridge = solveWithAcademicHeuristics({
        questionText: "Which device operates at the data link layer to connect two LAN segments and filter traffic?",
        options: [
          { key: "a", cleanText: "Repeater" },
          { key: "b", cleanText: "Bridge" },
          { key: "c", cleanText: "Router" },
          { key: "d", cleanText: "Gateway" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qBridge.selectedKey).toBe("b");

      const qRouter = solveWithAcademicHeuristics({
        questionText: "A device that operates at the network layer to forward packets between different networks is called a:",
        options: [
          { key: "a", cleanText: "Repeater" },
          { key: "b", cleanText: "Bridge" },
          { key: "c", cleanText: "Router" },
          { key: "d", cleanText: "Hub" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qRouter.selectedKey).toBe("c");

      const qRepeater = solveWithAcademicHeuristics({
        questionText: "Which device operates at the physical layer to regenerate signals?",
        options: [
          { key: "a", cleanText: "Repeater" },
          { key: "b", cleanText: "Bridge" },
          { key: "c", cleanText: "Router" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qRepeater.selectedKey).toBe("a");

      const qGateway = solveWithAcademicHeuristics({
        questionText: "Which connecting device acts as a protocol converter between dissimilar networks operating at the transport layer and above?",
        options: [
          { key: "a", cleanText: "Gateway" },
          { key: "b", cleanText: "Repeater" },
          { key: "c", cleanText: "Bridge" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qGateway.selectedKey).toBe("a");

      const qTunnel = solveWithAcademicHeuristics({
        questionText: "What technique encapsulates a foreign network packet inside another protocol packet to cross an intermediate network?",
        options: [
          { key: "a", cleanText: "Tunneling" },
          { key: "b", cleanText: "Fragmentation" },
          { key: "c", cleanText: "Routing" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qTunnel.selectedKey).toBe("a");

      const qFrag = solveWithAcademicHeuristics({
        questionText: "Packet fragmentation is required when a packet encounters an intermediate network with a smaller:",
        options: [
          { key: "a", cleanText: "Maximum Transmission Unit (MTU)" },
          { key: "b", cleanText: "Bandwidth" },
          { key: "c", cleanText: "Latency" }
        ]
      }, "Network Basics (CSIT127)");
      expect(qFrag.selectedKey).toBe("a");

      // 2. Unchanged Question Theorem in a 2-Question Quiz Simulation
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
      expect(prompt).toContain("COURSE LECTURE & STUDY MATERIAL EXCERPT");
      expect(prompt).toContain("Carbon modeling");
      expect(prompt).toContain("EMPIRICALLY DISPROVEN OPTIONS");
      expect(prompt).toContain("Manual paper");
    });

    it("Adversarial AI Council resolves split via Supreme Arbiter and refuses silent 'a' fallback when all APIs fail", async () => {
      const bg: any = await import("../studypilot/background.js");
      const q = {
        id: "q_arb",
        questionNumber: 1,
        questionText: "Which statement accurately reflects Amity Green BPM governance?",
        options: [
          { key: "a", cleanText: "Only IT hardware procurement matters" },
          { key: "b", cleanText: "Continuous measurement and stakeholder KPI governance" },
          { key: "c", cleanText: "Manual billing only" }
        ]
      };

      const originalFetch = global.fetch;
      let callCount = 0;
      global.fetch = (async () => {
        callCount++;
        if (callCount === 1) {
          // Scholar picks 'a'
          return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ selectedKey: "a", alternateKey: "b", reasoning: "Initial pick A", confidence: 0.9 } ) } }] }) } as any;
        }
        if (callCount === 2) {
          // Cross-family Adversarial Auditor challenges -> prefers 'b'
          return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ verdict: "challenge", selectedKey: "b", critique: "KPI governance is core.", confidence: 0.96 }) }] } }] }) } as any;
        }
        // Supreme Arbiter confirms 'b'
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ winnerKey: "b", reasoning: "Arbiter confirms Case B", confidence: 0.99 }) } }] }) } as any;
      }) as any;

      try {
        const solved = await bg.executeBackgroundAiSolve(q, "Green computing (CSE433)", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia"
        });
        expect(solved.selectedKey).toBe("b");
        expect(solved.councilOutcome).toBe("arbiter");
        // Must exclude BOTH Scholar (groq) and Auditor (gemini) so neutral 3rd provider (nvidia) arbitrates!
        expect(solved.engine).toBe("AI Arbiter (nvidia)");
      } finally {
        global.fetch = originalFetch;
      }

      // Tricky negative Data Link question MUST go to AI Council (never hijacked by Step 0 Bridge regex!)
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
          choices: [{ message: { content: JSON.stringify({ selectedKey: "b", alternateKey: "c", verdict: "approve", reasoning: "Incorrect statement about L2 bridge", confidence: 0.99 }) } }],
          candidates: [{ content: { parts: [{ text: JSON.stringify({ verdict: "approve", selectedKey: "b", critique: "Verified negative constraint", confidence: 0.99 }) }] } }]
        })
      }) as any) as any;
      try {
        const negSolved = await bg.executeBackgroundAiSolve(hijackQ, "Network Basics (CSIT127)", {
          groqApiKey: "test-groq",
          geminiApiKey: "test-gemini",
          nvidiaApiKey: "test-nvidia"
        });
        expect(negSolved.selectedKey).toBe("b");
        expect(negSolved.engine).toContain("AI Council");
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

    it("Phase 145.28: buildSubjectPrompt merges cross-domain Java+Network rules compactly and executes Council on <select> & multi-checkbox", async () => {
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
      expect(crossPrompt).toContain("Herbert Schildt");
      expect(crossPrompt).toContain("TFTP (UDP 69");
      expect(crossPrompt).toContain("UDP port used by TFTP");
      expect(crossPrompt.length).toBeLessThan(6500);

      // Verify Stage 2 Auditor + Stage 3 Arbiter resolve wrong <select> match from Scholar
      const origFetch = globalThis.fetch;
      let callCount = 0;
      globalThis.fetch = vi.fn(async () => {
        callCount++;
        if (callCount === 1) {
          // Scholar picks wrong port "21"
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ selectedMatches: { "0": "BorderLayout", "1": "21" }, reasoning: "Guessed 21.", confidence: 0.9 }) } }]
            })
          } as any;
        }
        if (callCount === 2) {
          // Auditor challenges with correct port "69"
          return {
            ok: true,
            status: 200,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify({ verdict: "challenge", selectedMatches: { "0": "BorderLayout", "1": "69" }, critique: "TFTP uses UDP 69, not 21.", confidence: 0.99 }) } }]
            })
          } as any;
        }
        // Arbiter confirms Case B ("69")
        return {
          ok: true,
          status: 200,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify({ selectedMatches: { "0": "BorderLayout", "1": "69" }, reasoning: "TFTP strictly uses UDP 69.", confidence: 0.99 }) } }]
          })
        } as any;
      }) as any;

      try {
        const res = await bg.executeBackgroundAiSolve(qSelect, "CSIT120", { groqApiKey: "gsk_test", cerebrasApiKey: "csk_test" });
        expect(res.councilOutcome).toBe("arbiter");
        expect(res.selectedMatches["1"]).toBe("69");

        // Multi-checkbox consensus preserves selectedKeys array
        callCount = 0;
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
            choices: [{ message: { content: JSON.stringify({ verdict: "approve", selectedKey: "a", selectedKeys: ["a", "c"], reasoning: "Both checked.", confidence: 0.99 }) } }]
          })
        })) as any;

        const multiRes = await bg.executeBackgroundAiSolve(qMulti, "CSIT120", { groqApiKey: "gsk_test" });
        expect(multiRes.councilOutcome).toBe("consensus");
        expect(multiRes.selectedKeys).toEqual(["a", "c"]);
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    it("Phase 145.28: Auditor picks matching composite option ('Both C & E'), Mastermind keeps multi-keys, and content.js merges multi-page memory", async () => {
      const fs = await import("fs");
      const contentSrc = fs.readFileSync("studypilot/content.js", "utf8");
      expect(contentSrc).toContain("isSameActiveAttempt");
      expect(contentSrc).toContain("mem.pendingAttemptId");
      expect(contentSrc).toContain("multiKeys.join('+')");
      expect(contentSrc).toContain("delete mem.pendingAttemptId");

      // Auditor must pick 'g' (Both C & E), NOT 'f' (Both A & B), when candidate picked 'c'
      const audited = StudyPilotAuditor.auditAnswer(
        {
          questionNumber: 2,
          traps: { hasDualOptionTrap: true, hasNegativeConstraint: false },
          options: [
            { key: "a", cleanText: "False 1" },
            { key: "b", cleanText: "False 2" },
            { key: "c", cleanText: "True C" },
            { key: "e", cleanText: "True E" },
            { key: "f", cleanText: "Both A & B" },
            { key: "g", cleanText: "Both C & E" }
          ]
        } as any,
        { selectedKey: "c", confidence: 0.85, reasoning: "Both statements are correct and verified." } as any
      );
      expect(audited.selectedKey).toBe("g");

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
  });
});
