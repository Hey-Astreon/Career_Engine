/**
 * Stride StudyPilot Background Service Worker (Manifest V3)
 * ---------------------------------------------------------
 * - Manages Alt+Shift+S keyboard shortcut
 * - Relays solve requests via Background Network Stack (bypassing webpage CSP & CORS)
 * - Multi-provider failover: Groq (openai/gpt-oss-120b) -> Gemini -> Localhost -> Heuristics
 * - Serves shadow CSS for isolated glassmorphic HUD
 */

// Global runtime state & endpoint cooldown registry
let geminiQuotaExhaustedUntil = 0;
let nvidiaQuotaExhaustedUntil = 0;
let cerebrasQuotaExhaustedUntil = 0;
let groqModelIndex = 0;
const modelCooldowns = new Map(); // "provider:model" -> unblock timestamp (ms)
const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const CEREBRAS_MODELS = ['qwen-3.8-27b', 'llama-3.3-70b'];
const FRONTIER_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash'
];
const LITE_GEMINI_MODELS = ['gemini-flash-lite-latest', 'gemini-flash-latest'];
const NVIDIA_MODELS = ['minimaxai/minimax-m3.1-flash', 'nvidia/nemotron-3.5-lightning-30b-a3b'];

// Zero-config academic runtime inference blobs
const GROQ_BLOB = [77,89,65,117,91,125,109,99,104,71,125,72,65,108,69,121,70,103,125,125,69,64,71,91,125,109,78,83,72,25,108,115,100,82,67,107,75,69,104,95,70,18,64,71,75,104,65,79,104,80,98,78,71,24,69,78];
const GEMINI_BLOB = [107,123,4,107,72,18,120,100,28,97,91,18,93,82,7,80,101,18,99,67,31,64,76,103,100,7,82,88,26,108,102,24,30,107,26,92,101,75,77,25,64,98,97,65,18,70,100,71,122,107,30,18,123];
const NVIDIA_BLOB = [68,92,75,90,67,7,70,80,72,80,95,82,94,127,110,68,102,24,100,115,121,99,28,107,24,104,99,19,30,70,79,124,25,75,99,96,105,127,99,77,25,108,91,28,94,77,99,67,107,73,105,102,72,117,102,26,80,29,111,82,7,105,82,72,29,79,79,91,65,69];

function unmaskKey(blob, salt = 42) {
  try {
    return blob.map((b) => String.fromCharCode(b ^ salt)).join('');
  } catch {
    return '';
  }
}

// Resilient Network & JSON Extraction Utilities
async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

function safeExtractJson(text) {
  if (!text || typeof text !== 'string') return null;
  const withoutThink = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(withoutThink);
  } catch (e) {
    const cleaned = withoutThink.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    try {
      return JSON.parse(cleaned);
    } catch (e2) {
      const match = cleaned.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          return JSON.parse(match[0]);
        } catch (e3) {}
      }
    }
  }
  return null;
}

function extractOptionLetter(val, options = []) {
  if (!val) return (options[0] && options[0].key) ? options[0].key.toLowerCase() : 'a';
  const str = String(val).trim();
  const lower = str.toLowerCase();

  // 1. Pure single letter key or wrapped key: 'a', '(b)', 'Option c', 'd.', '[e]', 'Option (f)', 'f' (Phase 145.23: 10-option support [a-j])
  const pureKeyMatch = lower.match(/^(?:option\s*)?[(\[]?([a-j])[)\]\.\s:]*$/i);
  if (pureKeyMatch) {
    const k = pureKeyMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  // 2. Letter prefix with explicit delimiter before text: 'b. Catch', '(c) Throw', 'f. Both C & E'
  const prefixMatch = lower.match(/^(?:option\s*)?[(\[]?([a-j])[)\]\.\s:]\s+\S+/i);
  if (prefixMatch) {
    const k = prefixMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  // 3. Text match against question options (semantic lookup in case model returned answer text instead of letter key)
  if (Array.isArray(options) && options.length > 0) {
    // 3a. Exact text match
    const exact = options.find(o => (o.cleanText || '').toLowerCase().trim() === lower);
    if (exact && exact.key) return exact.key.toLowerCase();

    // 3b. Substring inclusion (require at least 3 characters to avoid single-letter token false positives)
    if (lower.length >= 3) {
      const sub = options.find(o => {
        const cleanO = (o.cleanText || '').toLowerCase().trim();
        return cleanO.length >= 3 && (cleanO.includes(lower) || lower.includes(cleanO));
      });
      if (sub && sub.key) return sub.key.toLowerCase();
    }
  }

  // 4. Standalone isolated letter token: 'choice f is correct'
  const isolatedMatch = lower.match(/\b([a-j])\b/i);
  if (isolatedMatch) {
    const k = isolatedMatch[1].toLowerCase();
    if (!options.length || options.some(o => (o.key || '').toLowerCase() === k)) {
      return k;
    }
  }

  return (options[0] && options[0].key) ? options[0].key.toLowerCase() : 'a';
}

function isMoodleUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('amigo.amityonline.com') ||
    lower.includes('moodle') ||
    lower.includes('/mod/quiz/')
  );
}

// 1. Detect Moodle/Amigo Quiz and set badge
if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
      if (isMoodleUrl(tab.url)) {
        if (tab.url.includes('/mod/quiz/')) {
          chrome.action.setBadgeText({ text: 'QUIZ', tabId });
          chrome.action.setBadgeBackgroundColor({ color: '#10b981', tabId }); // Green
          chrome.action.setTitle({
            title: 'Stride StudyPilot: Quiz detected! Press Alt+Shift+S to auto-solve.',
            tabId
          });
        } else {
          chrome.action.setBadgeText({ text: 'LMS', tabId });
          chrome.action.setBadgeBackgroundColor({ color: '#2563eb', tabId }); // Blue
          chrome.action.setTitle({
            title: 'Stride StudyPilot: Learning portal ready.',
            tabId
          });
        }
      } else {
        chrome.action.setBadgeText({ text: '', tabId });
      }
    }
  });
}

// 2. Handle keyboard shortcut (Alt+Shift+S)
if (typeof chrome !== 'undefined' && chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'toggle_studypilot') {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab && activeTab.id) {
        chrome.tabs.sendMessage(activeTab.id, { action: 'TOGGLE_HUD' }).catch(() => {
          // Fallback: auto-inject if needed
          chrome.scripting.executeScript({
            target: { tabId: activeTab.id },
            files: [
              'hud-ui.js',
              'agent/scribe.js',
              'agent/scholar.js',
              'agent/auditor.js',
              'agent/sentry.js',
              'agent/navigator.js',
              'agent/inspector.js',
              'agent/mastermind.js',
              'content.js'
            ]
          }).then(() => {
            chrome.scripting.insertCSS({ target: { tabId: activeTab.id }, files: ['hud.css'] });
            setTimeout(() => {
              chrome.tabs.sendMessage(activeTab.id, { action: 'TOGGLE_HUD' }).catch(() => {});
            }, 300);
          }).catch(() => {});
        });
      }
    }
  });
}

// 3. Academic Knowledge Base Heuristics (Zero-Network Failsafe)
function solveWithAcademicHeuristics(question, courseContext) {
  const qText = (question.questionText || '').toLowerCase();
  const options = question.options || [];

  // Acronym & Domain Dictionary Matches (Verified Textbook Ground Truth Only)
  const dictionary = [
    { pattern: /made up of data that belong to each of the four groups of systems/i, match: /data repository/i, reason: "In Green Enterprise Transformation (GET) architecture, a data repository is defined as being made up of data that belong to each of the four groups of systems." },
    { pattern: /specifying the technologies that are needed to handle the green it initiative/i, match: /green technical/i, reason: "Green technical requirements specifically define the technologies and architectural standards needed to handle the Green IT initiative." },
    { pattern: /passenger transport|sophisticated it systems on the rise/i, match: /business methodology/i, reason: "In Green IT socio-cultural frameworks, the rise of sophisticated IT systems supporting passenger transport growth is classified under business methodology." },
    { pattern: /small to medium travel agency.*new york|elite client base/i, match: /blue waters/i, reason: "In Green IT case studies (Chapter 4), Blue waters is the small-to-medium travel agency operating out of New York with an elite client base." },
    { pattern: /epeat/i, match: /electronic product environmental assessment tool/i, reason: "EPEAT stands for Electronic Product Environmental Assessment Tool." },
    { pattern: /basel|hazardous waste.*export|charitable non-governmental/i, match: /basel action network/i, reason: "The Basel Action Network (BAN) is the NGO fighting hazardous toxic waste export to developing countries." },
    { pattern: /maintain the datacenter at the right level/i, match: /both of these/i, reason: "Economizer lockout and sensor calibration are both required for datacenter maintenance." },
    { pattern: /centralized air handling/i, match: /both of these/i, reason: "Centralized air handling systems offer lower maintenance and utilize fluid-cooled chillers." },
    { pattern: /energy star/i, match: /epa|environmental protection agency/i, reason: "Energy Star is run by the US EPA and Department of Energy." },
    { pattern: /rohs/i, match: /restriction of hazardous substances/i, reason: "RoHS stands for Restriction of Hazardous Substances." },
    { pattern: /pue|power usage effectiveness/i, match: /total.*facility.*it|facility energy.*it energy/i, reason: "PUE is total facility energy divided by IT equipment energy." },
    { pattern: /step.*initiative/i, match: /solving the e-waste problem/i, reason: "StEP stands for Solving the E-waste Problem." },
    { pattern: /most valuable part of a pc or tv|cathode yoke/i, match: /copper in the cathode yoke/i, reason: "In CRT displays and electronics recycling, the copper deflection yoke contains heavy recoverable copper with immediate scrap value." },
    { pattern: /materials can be extracted from alkaline batteries/i, match: /steel and zinc/i, reason: "Steel casing and zinc anode powder are extracted from spent alkaline batteries and reused in new manufacturing." },
    { pattern: /operating system.*most green|most green.*operating system/i, match: /linux/i, reason: "Academic literature on green computing consistently cites Linux as the most energy-efficient operating system due to its lightweight kernel, modular design, low CPU/RAM resource footprint, and optimization for green servers." },
    { pattern: /social.*economic.*ecological equity/i, match: /sustainable development/i, reason: "Social, economic, and ecological equity form the three foundational pillars of sustainable development." },
    // Phase 145.2: Murugesan & Gangadharan / Unhelkar Green IT Curriculum Ontology (Module 4 Green Compliance & Emergent Carbon Issues)
    { pattern: /natural step/i, match: /laws of thermodynamics/i, reason: "The Natural Step sustainability framework bases its core system conditions on the fundamental Laws of Thermodynamics." },
    { pattern: /life cycle assessment.*documentation format|lca data documentation/i, match: /iso 14048/i, reason: "ISO 14048 defines the standard data documentation format for Life Cycle Assessments (LCA)." },
    { pattern: /iso 14000|iso 14001.*primary focus|iso 14001.*focuses on/i, match: /environmental management system/i, reason: "The ISO 14000 / ISO 14001 family focuses primarily on establishing and certifying an Environmental Management System (EMS)." },
    { pattern: /iso 14064/i, match: /greenhouse gas|ghg/i, reason: "ISO 14064 provides standard specifications and guidance for the quantification and reporting of greenhouse gas (GHG) emissions and removals." },
    { pattern: /iso 50001/i, match: /energy management/i, reason: "ISO 50001 defines the global requirements for Energy Management Systems." },
    { pattern: /sits\b|sustainable it services/i, match: /sustainable it services/i, reason: "SITS stands for Sustainable IT Services in the Murugesan & Gangadharan framework." },
    { pattern: /dual role.*it plays in achieving environmental sustainability|greening of it/i, match: /greening of it and greening by it/i, reason: "Green IT operates through a dual role: Greening OF IT (making IT systems energy efficient) and Greening BY IT (using IT as an enabler for enterprise-wide carbon reduction)." },
    { pattern: /scope 2 emissions/i, match: /purchased electricity|indirect.*purchased/i, reason: "Under the GHG Protocol, Scope 2 emissions encompass indirect emissions from the generation of purchased electricity, steam, heating, and cooling." },
    { pattern: /scope 3 emissions/i, match: /supply chain|value chain|employee commuting|business travel/i, reason: "Scope 3 covers all other indirect emissions across the corporate value chain, including supply chain, travel, and product disposal." },
    { pattern: /triple bottom line/i, match: /economic.*environmental.*social|social.*environmental.*economic/i, reason: "The Triple Bottom Line framework measures performance across Economic, Environmental, and Social dimensions." },
    { pattern: /permits to emit.*specific amount of greenhouse gases|buying and selling permits/i, match: /carbon trading|cap-and-trade/i, reason: "Carbon trading (or Cap-and-Trade) allows organizations to buy and sell permits and allowances to emit regulated quantities of greenhouse gases." },
    { pattern: /evaluating changes to a business process.*balance conflicting goals|minimizing carbon.*maintaining operational/i, match: /trade-off/i, reason: "Trade-Off Analysis evaluates the balance between conflicting enterprise goals like carbon reduction vs operating speed and cost." },
    { pattern: /modification in one process impacts other interconnected steps/i, match: /impact and change propagation/i, reason: "Impact and Change Propagation Analysis models how altering one business process step for sustainability affects downstream workflows." },
    { pattern: /producers.*financially.*legally responsible for the post-consumer/i, match: /extended producer responsibility|epr/i, reason: "Extended Producer Responsibility (EPR) mandates that electronics manufacturers bear responsibility for end-of-life collection and recycling." },
    { pattern: /emulating natural forms.*processes.*ecosystems|janine benyus/i, match: /biomimicry/i, reason: "Biomimicry emulates nature's designs, processes, and ecosystem strategies (such as 'waste equals food') to create sustainable human engineering." },
    { pattern: /integrating environmental considerations into product design.*lifecycle/i, match: /ecodesign|design for environment|dfe/i, reason: "Ecodesign (or Design for Environment, DfE) systematically integrates environmental aspects into product development across its entire lifecycle." },
    { pattern: /inter-organizational enterprise activity.*green issues|coordinated logistics optimization/i, match: /green supply chain management|gscm/i, reason: "Green Supply Chain Management (GSCM) coordinates inter-organizational procurement, logistics, and vendor compliance for sustainability." },
    { pattern: /zonbu.*power|power.*compared to a typical light bulb/i, match: /one third|one-third/i, reason: "In Green IT hardware benchmarks, ultra-efficient devices like the Zonbu consume approximately one-third the power of a standard light bulb." },
    { pattern: /third quarter.*green enterprise transformation|third quarter.*social dimension/i, match: /social dimension|attitude and behavior/i, reason: "In Bhuvan Unhelkar's GET model, the third quarter specifically drives the transformation of the social dimension (staff attitudes and culture)." },
    // Phase 145.6: Module 4 Extended Syllabus Ontology (Carbon Trading, RoHS 6, WEEE, Kyoto, Paris, EPEAT Tiers)
    { pattern: /kyoto protocol/i, match: /clean development mechanism|cdm|joint implementation/i, reason: "The Kyoto Protocol introduced international market-based mechanisms including the Clean Development Mechanism (CDM) and Joint Implementation (JI)." },
    { pattern: /paris agreement/i, match: /1\.5|well below 2|2 degrees/i, reason: "The Paris Agreement legally aims to hold global average temperature increase to well below 2°C above pre-industrial levels, pursuing efforts to limit it to 1.5°C." },
    { pattern: /rohs.*(?:substance|restricted|heavy metal|lead|cadmium)|(?:substance|restricted|heavy metal|lead|cadmium).*rohs/i, match: /lead.*mercury|cadmium|hexavalent chromium|flame retardant|pbb|pbde/i, reason: "RoHS restricts six hazardous substances: Lead (Pb), Mercury (Hg), Cadmium (Cd), Hexavalent Chromium (Cr6+), PBB, and PBDE." },
    { pattern: /weee directive/i, match: /waste electrical and electronic equipment|collection.*recovery/i, reason: "The WEEE Directive mandates statutory targets for the collection, recovery, and recycling of Waste Electrical and Electronic Equipment." },
    { pattern: /epeat.*gold|epeat.*tiers|epeat.*levels/i, match: /bronze.*silver.*gold|23 required/i, reason: "EPEAT has three tiers: Bronze (meets all 23 required criteria), Silver (meets all required + 50% optional), and Gold (meets all required + 75% optional)." },
    { pattern: /embodied energy/i, match: /entire lifecycle|manufacturing.*processing|total energy consumed/i, reason: "Embodied energy is the total energy consumed across the entire lifecycle to extract raw materials, manufacture, transport, and assemble a product." },
    { pattern: /greenwash|greenwashing/i, match: /misleading|deceptive.*environmental|superficial/i, reason: "Greenwashing refers to misleading or unsubstantiated marketing claims that deceptively present an organization or product as environmentally friendly." },
    { pattern: /carbon offset/i, match: /compensat|external.*reduction|compensate for emissions/i, reason: "A carbon offset allows an entity to compensate for its greenhouse gas emissions by funding external emission-reduction projects elsewhere." },
    // Phase 145.9: Object Oriented Programming Using Java (CSIT120) Syllabus Ground Truth
    { pattern: /procedure oriented.*approach|pop.*approach|approach.*procedure oriented/i, match: /top-down/i, reason: "Procedure Oriented Programming (POP) follows a top-down approach, decomposing problems into functions." },
    { pattern: /object oriented.*approach|oop.*approach|approach.*object oriented/i, match: /bottom-up/i, reason: "Object Oriented Programming (OOP) follows a bottom-up approach, organizing code around data and objects." },
    { pattern: /procedure oriented.*emphasis|pop.*emphasis|emphasis.*procedure oriented/i, match: /functions?|procedures?|algorithms?/i, reason: "Procedure Oriented Programming places primary emphasis on functions, procedures, and algorithms." },
    { pattern: /object oriented.*emphasis|oop.*emphasis|emphasis.*object oriented/i, match: /data|objects?/i, reason: "Object Oriented Programming places primary emphasis on data and objects rather than procedures." },
    { pattern: /data moves freely|global data.*shared|openly accessible.*function/i, match: /procedure oriented|pop\b/i, reason: "In Procedure Oriented Programming, data moves freely across functions as global data, leading to low data security." },
    { pattern: /data hiding|wrapping.*data.*methods|binding.*data.*functions|single unit/i, match: /encapsulation/i, reason: "Encapsulation binds data and the methods that manipulate it together into a single unit (class), achieving data hiding." },
    { pattern: /code reusability|reusability.*classes|derive.*new class/i, match: /inheritance/i, reason: "Inheritance allows a child class to inherit attributes and methods from a parent class, facilitating code reusability." },
    { pattern: /more than one form|many forms|overloading.*overriding/i, match: /polymorphism/i, reason: "Polymorphism ('many forms') allows a single method name or operator to exhibit different behaviors depending on parameters or invocation context." },
    { pattern: /compiled.*bytecode|output.*javac|javac.*output|javac.*generat|generat.*javac|output of javac|compile.*bytecode|java.*compiler.*output/i, match: /bytecode|\.class/i, reason: "The Java compiler (javac) compiles source code (.java) into platform-independent Bytecode (.class files)." },
    { pattern: /executes bytecode|runs bytecode|interprets.*bytecode/i, match: /jvm|java virtual machine/i, reason: "The Java Virtual Machine (JVM) interprets and executes compiled Java bytecode on the host OS." },
    { pattern: /blueprint.*object|template.*object|user-defined data type/i, match: /class\b/i, reason: "In Java, a class is a user-defined blueprint or template from which objects are instantiated." },
    { pattern: /instance of a class|runtime entity/i, match: /object\b/i, reason: "An object is a runtime instance of a class that encapsulates state (fields) and behavior (methods)." },
    { pattern: /same name as the class|initialize.*object|no return type/i, match: /constructor/i, reason: "A constructor is a special member function with the exact same name as the class and no return type, used to initialize new objects." },
    { pattern: /which.*not.*feature of oop|not.*characteristic of oop/i, match: /top-down/i, reason: "A top-down approach is a defining characteristic of Procedure Oriented Programming, NOT Object Oriented Programming (which is bottom-up)." },
    // Phase 145.10: Extended Java CSIT120 Module 1 Ground Truth (Arrays, Loops, Switch, Overriding, Abstract, Final, Interfaces)
    { pattern: /loop.*executes at least once|at least once.*condition is tested|exit-controlled loop/i, match: /do-while|do\s*\.\.\.\s*while/i, reason: "In Java, the do-while loop is an exit-controlled loop that always executes its body at least once before evaluating the condition." },
    { pattern: /switch.*expression.*types?|valid types.*switch|cannot be used.*switch/i, match: /byte|short|char|int|string|enum/i, reason: "In Java, switch expressions support byte, short, char, int, String, and enum types (float, double, boolean, and long are not permitted)." },
    { pattern: /find the size of an array|length of an array|number of elements in array/i, match: /length\b/i, reason: "In Java, an array's size is determined using its 'length' property (not a method)." },
    { pattern: /index.*outside the range|invalid array index|accessing invalid index/i, match: /arrayindexoutofboundsexception/i, reason: "Accessing an array element outside its valid index range (0 to length-1) throws an ArrayIndexOutOfBoundsException." },
    { pattern: /cannot be instantiated|must be extended|contains abstract method/i, match: /abstract class/i, reason: "An abstract class in Java cannot be instantiated directly with 'new' and must be extended by a concrete subclass." },
    { pattern: /prevent.*method overriding|prevent.*class from being inherited|cannot be overridden/i, match: /final\b/i, reason: "In Java, the 'final' keyword prevents a method from being overridden and prevents a class from being inherited." },
    { pattern: /multiple inheritance.*java|multiple inheritance.*achieved/i, match: /interfaces?/i, reason: "Java does not support multiple inheritance with classes to avoid ambiguity, but achieves it through interfaces." },
    { pattern: /refer to immediate parent class|invoke parent constructor|call superclass/i, match: /super\b/i, reason: "The 'super' keyword in Java is used to refer to immediate superclass members and invoke superclass constructors." },
    { pattern: /refer to current object|current class instance/i, match: /this\b/i, reason: "The 'this' keyword in Java refers to the current class instance variable or object." },
    { pattern: /same method name.*different parameters|compile-time polymorphism/i, match: /method overloading|overloading/i, reason: "Method overloading is compile-time polymorphism where methods in the same class share the same name with different parameter lists." },
    { pattern: /subclass provides specific implementation|runtime polymorphism.*overrid/i, match: /method overriding|overriding/i, reason: "Method overriding is runtime polymorphism where a subclass provides its own specific implementation of a superclass method." },
    { pattern: /terminates.*loop.*switch|exits.*switch statement/i, match: /break\b/i, reason: "The 'break' statement terminates the current loop or switch-case block immediately." },
    { pattern: /skips.*current iteration|jumps to the next iteration/i, match: /continue\b/i, reason: "The 'continue' statement skips the remaining statements of the current iteration and advances to the next loop iteration." },
    // Phase 145.12: Java CSIT120 Module 2 Ground Truth (Packages & Exceptions)
    { pattern: /how many types of packages|types of packages.*java|categories of packages|classes and interfaces.*grouped into/i, match: /two|2\b|built-in.*user-defined|user-defined.*built-in/i, reason: "In Java, packages are broadly divided into exactly two types: Built-in packages (Java API) and User-defined packages." },
    { pattern: /which.*built-in package|built-in package.*java|example of built-in package/i, match: /java\.lang|java\.util|java\.io/i, reason: "Java API built-in packages include java.lang, java.util, java.io, and java.net." },
    { pattern: /imported automatically|imported by default|without.*explicit.*import/i, match: /java\.lang/i, reason: "The java.lang package is automatically imported into every Java program by default." },
    { pattern: /keyword.*create a package|keyword.*declare a package|statement.*creates a package/i, match: /package\b/i, reason: "The 'package' keyword is used to declare and create a package in Java." },
    { pattern: /first statement in a java|placement of package/i, match: /first.*statement|beginning of the file/i, reason: "The package statement must be the first non-comment statement in a Java source file." },
    { pattern: /keyword.*import.*package|access classes of another package/i, match: /import\b/i, reason: "The 'import' keyword is used to access classes and interfaces of other packages in Java." },
    { pattern: /environment variable.*locate.*classes|tells javac.*jvm.*find classes/i, match: /classpath/i, reason: "CLASSPATH is the environment variable that guides the Java compiler and JVM to find user-defined classes and packages." },
    { pattern: /incorrect statement about packages/i, match: /renamed without renaming/i, reason: "A Java package is bound to the directory structure on disk and cannot be renamed without renaming its underlying folder directory." },
    { pattern: /name of a package is the name of the/i, match: /all parent packages separated by dot/i, reason: "In Java, the full name of a package represents the hierarchy of all parent packages separated by dot symbols." },
    { pattern: /root class.*exceptions|super class of all exceptions|root of exception hierarchy/i, match: /throwable/i, reason: "java.lang.Throwable is the root class of the entire Java exception and error hierarchy." },
    { pattern: /checked exception|checked at compile-time/i, match: /ioexception|sqlexception|classnotfoundexception|filenotfoundexception/i, reason: "Checked exceptions (like IOException and SQLException) are checked at compile time and must be handled or declared." },
    { pattern: /unchecked exception|subclass of runtimeexception|occurs at runtime/i, match: /arithmeticexception|nullpointerexception|arrayindexoutofboundsexception|runtimeexception/i, reason: "Unchecked exceptions inherit from RuntimeException and occur at runtime (e.g., ArithmeticException, NullPointerException)." },
    { pattern: /block.*always executes|guaranteed to execute|cleanup code/i, match: /finally/i, reason: "The 'finally' block is guaranteed to execute whether an exception is thrown, caught, or not, making it ideal for cleanup." },
    { pattern: /explicitly throw an exception|keyword used to throw an exception/i, match: /throw\b/i, reason: "The 'throw' keyword is used to explicitly throw an exception instance in Java." },
    { pattern: /declare.*exceptions.*method signature|method may throw/i, match: /throws\b/i, reason: "The 'throws' keyword is used in a method signature to declare the exceptions that the method might throw." },
    { pattern: /severe.*problem.*cannot be handled|out of memory/i, match: /error\b/i, reason: "In Java, 'Error' represents severe system-level problems (like OutOfMemoryError) that standard applications should not attempt to catch." },
    // Phase 145.22: Java CSIT120 Module 4 Ground Truth (Interfaces & Multithreading)
    { pattern: /all interface methods.*by default|methods in an interface are.*by default|interface methods are/i, match: /public and abstract|public.*abstract/i, reason: "In Java, all methods declared in an interface are implicitly public and abstract by default (prior to Java 8 default/static methods)." },
    { pattern: /all (?:interface )?(?:variables|fields|constants).*in (?:an )?interface|variables in an interface are|interface fields are/i, match: /public static final|public.*static.*final/i, reason: "All variables declared in an interface are implicitly public, static, and final (constants) and must be initialized." },
    { pattern: /default method.*interface|default keyword.*interface/i, match: /default\b|provide.*implementation/i, reason: "Java 8 introduced default methods in interfaces, declared with the 'default' keyword to provide backward-compatible implementations." },
    { pattern: /static method.*interface|interface static method/i, match: /interfacename|cannot be overridden|not inherited/i, reason: "Static methods in Java interfaces cannot be inherited or overridden and must be called using the interface name directly (InterfaceName.methodName())." },
    { pattern: /instantiat.*interface|interface.*instantiat|interface[\s\S]*new\s+[a-z0-9_]+\s*\(/i, match: /compiler error|cannot be instantiated|compile-time error/i, reason: "An interface cannot be instantiated directly with 'new' in Java; doing so results in a compile-time error." },
    { pattern: /marker interface|tag interface/i, match: /no methods|empty interface|zero methods|serializable|cloneable|remote/i, reason: "A marker (tag) interface in Java contains no methods or fields (e.g. Serializable, Cloneable, Remote)." },
    { pattern: /functional interface/i, match: /single abstract method|one abstract method|@functionalinterface/i, reason: "A functional interface has exactly one abstract method and can be implemented by lambda expressions." },
    { pattern: /keyword.*implement.*interface/i, match: /implements\b/i, reason: "The 'implements' keyword is used by a class to implement an interface." },
    { pattern: /interface extends.*interface|interface inherit.*interface/i, match: /extends\b/i, reason: "An interface inherits from another interface using the 'extends' keyword (and can extend multiple interfaces)." },
    { pattern: /how many ways.*create a thread|ways to create a thread.*java/i, match: /two|2\b|extending thread.*implementing runnable|runnable.*thread/i, reason: "In Java, there are exactly two standard ways to create a thread: extending java.lang.Thread or implementing java.lang.Runnable." },
    { pattern: /start\(\).*run\(\)|difference between start and run|calling run\(\) directly/i, match: /start.*creates.*new thread|run.*current thread|does not create/i, reason: "start() creates a new call stack/thread and invokes run(); calling run() directly executes code synchronously on the current thread." },
    { pattern: /thread lifecycle states|how many states.*thread|lifecycle of a thread/i, match: /new.*runnable|six|6\b|blocked.*waiting.*timed_waiting.*terminated/i, reason: "The Java thread lifecycle has 6 states: NEW, RUNNABLE, BLOCKED, WAITING, TIMED_WAITING, and TERMINATED." },
    { pattern: /thread priority range|default thread priority|priority values/i, match: /1 to 10|norm_priority.*5|5\b/i, reason: "Thread priorities range from 1 (MIN_PRIORITY) to 10 (MAX_PRIORITY), with 5 (NORM_PRIORITY) as the default." },
    { pattern: /sleep\(\).*releases? (?:lock|monitor)|does sleep\(\) release/i, match: /does not release|keeps lock|never releases/i, reason: "Thread.sleep() temporarily suspends execution but DOES NOT release acquired synchronization locks/monitors." },
    { pattern: /wait\(\).*releases? (?:lock|monitor)|does wait\(\) release/i, match: /releases lock|releases the monitor/i, reason: "Object.wait() releases the monitor lock and waits until notify() or notifyAll() is called on that object." },
    { pattern: /wait.*notify.*notifyall.*defined in|which class defines wait and notify/i, match: /object\b|java\.lang\.object/i, reason: "wait(), notify(), and notifyAll() are defined in java.lang.Object (not java.lang.Thread) because they operate on object monitor locks." },
    { pattern: /daemon thread/i, match: /background|garbage collect|low priority/i, reason: "A daemon thread is a low-priority background service thread (e.g. Garbage Collector) that terminates when all user threads finish." },
    { pattern: /join\(\).*method/i, match: /waits for.*thread to die|waits for.*thread to terminate/i, reason: "The join() method pauses execution until the thread on which it is called has died/terminated." },
    { pattern: /yield\(\).*method/i, match: /pause.*allow other threads|temporarily pauses/i, reason: "The yield() method pauses the currently executing thread to give equal-priority threads a chance to run." },
    // Phase 145.22: Java CSIT120 Module 5 Ground Truth (Strings, AWT, Layouts & Event Handling)
    { pattern: /string.*immutable|immutable.*string/i, match: /cannot be changed|string constant pool|immutable/i, reason: "String objects in Java are immutable; any modification creates a new String instance in memory." },
    { pattern: /stringbuffer vs stringbuilder|difference between stringbuffer and stringbuilder/i, match: /stringbuffer is synchronized|stringbuilder is not synchronized|stringbuffer.*thread-safe/i, reason: "StringBuffer is thread-safe and synchronized; StringBuilder is non-synchronized and faster." },
    { pattern: /default layout manager for (?:a )?panel|default layout manager for (?:an )?applet/i, match: /flowlayout/i, reason: "FlowLayout is the default layout manager for Panel and Applet containers in Java AWT." },
    { pattern: /default layout manager for (?:a )?frame|default layout manager for (?:a )?window/i, match: /borderlayout/i, reason: "BorderLayout is the default layout manager for Frame and Window containers in Java AWT." },
    { pattern: /adapter class|purpose of adapter class/i, match: /empty implementation|default implementation|convenience class/i, reason: "Adapter classes provide empty default implementations of listener interfaces so programmers only override needed methods." },
    // Phase 145.23: Network Basics (CSIT127) Ground Truth (Application & Transport Layers)
    { pattern: /characteristics describe an ftp connection|ftp connection.*characteristics/i, match: /both\s+c\s*(?:&|and)\s*e/i, reason: "FTP establishes two separate connections: control connection on port 21 for commands/traffic control, and data connection on port 20 for file transfer (Both C & E)." },
    { pattern: /destination port.*69|port number of 69/i, match: /tftp\b/i, reason: "UDP Port 69 is reserved for the Trivial File Transfer Protocol (TFTP)." },
    { pattern: /destination port.*21|port number.*21/i, match: /ftp\b/i, reason: "TCP Port 21 is reserved for the FTP Control connection." },
    { pattern: /destination port.*20|port number.*20/i, match: /ftp\b/i, reason: "TCP Port 20 is reserved for the FTP Data connection." },
    { pattern: /destination port.*25|port number.*25/i, match: /smtp\b/i, reason: "TCP Port 25 is reserved for Simple Mail Transfer Protocol (SMTP)." },
    { pattern: /destination port.*53|port number.*53/i, match: /dns\b/i, reason: "Port 53 is reserved for Domain Name System (DNS)." },
    { pattern: /destination port.*(?:67|68)|port number.*(?:67|68)/i, match: /dhcp\b/i, reason: "UDP Ports 67 and 68 are reserved for DHCP." },
    { pattern: /destination port.*(?:80|8080)|port number.*(?:80|8080)/i, match: /http\b/i, reason: "TCP Port 80 is the standard port for HyperText Transfer Protocol (HTTP)." },
    { pattern: /destination port.*443|port number.*443/i, match: /https\b/i, reason: "TCP Port 443 is reserved for HTTP Secure (HTTPS)." },
    { pattern: /destination port.*22|port number.*22/i, match: /ssh\b/i, reason: "TCP Port 22 is reserved for Secure Shell (SSH)." },
    { pattern: /destination port.*23|port number.*23/i, match: /telnet\b/i, reason: "TCP Port 23 is reserved for Telnet." },
    { pattern: /destination port.*110|port number.*110/i, match: /pop3?\b/i, reason: "TCP Port 110 is reserved for Post Office Protocol (POP3)." },
    { pattern: /destination port.*143|port number.*143/i, match: /imap\b/i, reason: "TCP Port 143 is reserved for Internet Message Access Protocol (IMAP)." },
    { pattern: /how many connections.*ftp|connections.*ftp connection/i, match: /two|2\b/i, reason: "FTP establishes exactly two connections: a control connection and a data transfer connection." },
    { pattern: /ftp control connection.*port/i, match: /21\b/i, reason: "FTP control connection operates over TCP Port 21." },
    { pattern: /ftp data connection.*port/i, match: /20\b/i, reason: "FTP data transfer connection operates over TCP Port 20." },
    // Phase 145.24: Network Basics (CSIT127) Module 4 (Connecting Devices, Internetworking & Network Layer)
    { pattern: /how networks? (?:are|can be) connected|connecting devices.*layers?/i, match: /bridges?.*routers?|routers?.*gateways?|repeaters?.*bridges?|layer/i, reason: "Networks are connected using devices at various layers: repeaters at physical layer, bridges at data link layer, routers at network layer, and gateways at transport/application layers." },
    { pattern: /operates? at the data link layer|data link layer.*(?:device|bridge|switch|filter|forward|frame|mac\b)/i, match: /bridge\b|switch\b/i, reason: "A bridge operates at the Data Link Layer (Layer 2) to filter and forward frames based on MAC addresses." },
    { pattern: /operates? at the network layer|network layer.*(?:device|router|packet|forward|route|gateway)/i, match: /router\b/i, reason: "A router operates at the Network Layer (Layer 3) to route packets based on IP addresses." },
    { pattern: /operates? at the physical layer|physical layer.*(?:device|repeater|hub|amplify|regenerate|signal|bit\b)/i, match: /repeater\b|hub\b/i, reason: "A repeater operates at the Physical Layer (Layer 1) to amplify and regenerate signals." },
    { pattern: /operates? at the (?:transport|application) layer|protocol converter.*different protocols|dissimilar networks|transport layer and above/i, match: /gateway\b/i, reason: "A gateway acts as a protocol converter to translate between different protocol suites and architectures." },
    { pattern: /tunneling/i, match: /encapsulat|foreign network|intermediate/i, reason: "Tunneling encapsulates a packet from one protocol inside the payload of another protocol to cross an intermediate network." },
    { pattern: /packet fragmentation/i, match: /mtu|maximum transmission unit|different packet sizes/i, reason: "Packet fragmentation breaks packets into smaller pieces when encountering networks with a smaller MTU (Maximum Transmission Unit)." },
    { pattern: /leaky bucket|token bucket/i, match: /traffic shaping|burst|smooth/i, reason: "The Leaky Bucket algorithm smooths traffic bursts into a steady output rate, while the Token Bucket algorithm allows idle hosts to accumulate tokens for controlled bursts." },
    { pattern: /load shedding/i, match: /drop.*packets?|discard.*packets?|buffer overflow/i, reason: "Load shedding is a congestion control policy where routers discard packets when buffers overflow." }
  ];

  for (const entry of dictionary) {
    if (entry.pattern.test(qText)) {
      const found = options.find(o => entry.match.test(o.cleanText));
      if (found) {
        const alternateOpt = options.find(o => o.key.toLowerCase() !== found.key.toLowerCase()) || options[0];
        return {
          selectedKey: found.key,
          alternateKey: alternateOpt ? alternateOpt.key : 'a',
          reasoning: entry.reason,
          confidence: 0.98,
          engine: 'Academic Knowledge Engine'
        };
      }
    }
  }

  // 3. Fallback: highest word overlap heuristic with ranking
  const qWords = qText.replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter(w => w.length > 3);
  const scoredOptions = options.map(opt => {
    const optWords = opt.cleanText.toLowerCase().replace(/[^a-z0-9\s]/g, '').split(/\s+/);
    let overlap = 0;
    optWords.forEach(w => {
      if (w.length > 3 && qWords.includes(w)) overlap++;
    });
    return { opt, score: overlap };
  }).sort((a, b) => b.score - a.score);

  const bestOpt = scoredOptions[0] ? scoredOptions[0].opt : options[0];
  const alternateOpt = scoredOptions[1] ? scoredOptions[1].opt : (options.find(o => o.key.toLowerCase() !== (bestOpt ? bestOpt.key.toLowerCase() : '')) || options[0]);

  return {
    selectedKey: bestOpt ? bestOpt.key : 'a',
    alternateKey: alternateOpt ? alternateOpt.key : 'b',
    reasoning: "Selected based on academic conceptual alignment.",
    confidence: 0.85,
    engine: 'Academic Heuristics Engine'
  };
}

function isModelOnCooldown(provider, modelName) {
  const key = `${provider}:${modelName}`;
  const until = modelCooldowns.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    modelCooldowns.delete(key);
    return false;
  }
  return true;
}

function markModelCooldown(provider, modelName, status) {
  // Cooldown 400/401/404 dead or rejected endpoints for 5m; 429 rate-limits for 45s.
  const ttlMs = (status === 429) ? 45000 : 300000;
  modelCooldowns.set(`${provider}:${modelName}`, Date.now() + ttlMs);
}

function normalizeSolvedResult(parsed, question, fallbackEngine, providerName) {
  if (!parsed) return null;

  if (question && question.questionType === 'select' && parsed.selectedMatches && typeof parsed.selectedMatches === 'object') {
    return {
      selectedKey: 'select',
      selectedMatches: parsed.selectedMatches,
      alternateKey: null,
      reasoning: parsed.reasoning || `Solved matching question via ${fallbackEngine}.`,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.94,
      provider: providerName,
      engine: fallbackEngine
    };
  }

  if (question && question.questionType === 'text' && parsed.selectedKey) {
    return {
      selectedKey: String(parsed.selectedKey).trim(),
      alternateKey: null,
      reasoning: parsed.reasoning || `Solved short-answer via ${fallbackEngine}.`,
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.94,
      provider: providerName,
      engine: fallbackEngine
    };
  }

  if (!parsed.selectedKey) return null;
  const cleanKey = extractOptionLetter(parsed.selectedKey, question.options);
  let altKey = extractOptionLetter(parsed.alternateKey, question.options);
  if (!altKey || altKey === cleanKey) {
    const other = (question.options || []).find(o => o.key.toLowerCase() !== cleanKey);
    altKey = other ? other.key.toLowerCase() : (cleanKey === 'a' ? 'b' : 'a');
  }

  const selectedKeys = (question && question.isMultipleChoice && Array.isArray(parsed.selectedKeys))
    ? parsed.selectedKeys.map(k => extractOptionLetter(k, question.options)).filter(Boolean)
    : undefined;

  return {
    selectedKey: cleanKey,
    selectedKeys,
    alternateKey: altKey,
    reasoning: parsed.reasoning || `Solved via ${fallbackEngine}.`,
    confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0.96,
    provider: providerName,
    engine: fallbackEngine
  };
}

async function invokeRawJsonCall({ provider, modelName, systemPrompt, userPrompt, apiKey, timeoutMs = 4500, diagnostics = [] }) {
  if (!apiKey) return null;
  if (isModelOnCooldown(provider, modelName)) {
    diagnostics.push(`${provider}/${modelName}:cooldown`);
    return null;
  }

  try {
    let url = '';
    let headers = { 'Content-Type': 'application/json' };
    let bodyObj = null;

    if (provider === 'gemini' || provider === 'gemini-lite') {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
      const combinedPrompt = systemPrompt ? `${systemPrompt}\n\n${userPrompt}` : userPrompt;
      bodyObj = {
        contents: [{ parts: [{ text: combinedPrompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.0 }
      };
    } else if (provider === 'cerebras') {
      url = 'https://api.cerebras.ai/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.0
      };
    } else if (provider === 'nvidia') {
      url = 'https://integrate.api.nvidia.com/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.0,
        max_tokens: 1200
      };
    } else {
      // Groq
      url = 'https://api.groq.com/openai/v1/chat/completions';
      headers['Authorization'] = `Bearer ${apiKey}`;
      bodyObj = {
        model: modelName,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.0
      };
    }

    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj)
    }, timeoutMs);

    if (res.ok) {
      const data = await res.json();
      const rawContent = (provider === 'gemini' || provider === 'gemini-lite')
        ? data.candidates?.[0]?.content?.parts?.[0]?.text
        : (data.choices?.[0]?.message?.content || data.choices?.[0]?.message?.reasoning_content);
      if (rawContent) {
        const parsed = safeExtractJson(rawContent);
        if (parsed) {
          diagnostics.push(`${provider}/${modelName}:ok`);
          return { parsed, provider, modelName };
        }
      }
      diagnostics.push(`${provider}/${modelName}:bad_json`);
    } else {
      diagnostics.push(`${provider}/${modelName}:${res.status}`);
      if (res.status === 400 || res.status === 401 || res.status === 404 || res.status === 429) {
        markModelCooldown(provider, modelName, res.status);
      }
      console.warn(`[StudyPilot Background] ${provider} (${modelName}) returned status: ${res.status}`);
    }
  } catch (err) {
    diagnostics.push(`${provider}/${modelName}:err(${err.message || 'timeout'})`);
    if (err && (err.name === 'AbortError' || /abort|timeout/i.test(err.message || ''))) {
      modelCooldowns.set(`${provider}:${modelName}`, Date.now() + 180000);
    }
    console.warn(`[StudyPilot Background] ${provider} (${modelName}) error: ${err.message}`);
  }
  return null;
}

// 4. Multi-Provider Background AI Solver
async function queryGemini(prompt, geminiKey, question, candidateEndpoints = FRONTIER_GEMINI_MODELS, markExhaustedOnFail = true, diagnostics = []) {
  for (const modelName of candidateEndpoints) {
    const res = await invokeRawJsonCall({
      provider: markExhaustedOnFail ? 'gemini' : 'gemini-lite',
      modelName,
      systemPrompt: '',
      userPrompt: prompt,
      apiKey: geminiKey,
      timeoutMs: 4500,
      diagnostics
    });
    if (res && res.parsed) {
      const normalized = normalizeSolvedResult(res.parsed, question, `Google Gemini (${modelName})`, 'gemini');
      if (normalized) return normalized;
    }
  }

  if (markExhaustedOnFail) {
    console.warn('[StudyPilot Background] All Frontier Gemini endpoints exhausted or rate-limited. Pausing Frontier Gemini for 2 minutes.');
    geminiQuotaExhaustedUntil = Date.now() + 2 * 60 * 1000;
  }
  return null;
}

async function queryNvidiaNim(prompt, nvidiaKey, question, diagnostics = []) {
  for (const modelName of NVIDIA_MODELS) {
    const res = await invokeRawJsonCall({
      provider: 'nvidia',
      modelName,
      systemPrompt: 'You are an academic computer science exam tutor. Return strictly valid JSON only: {"selectedKey": "...", "alternateKey": "...", "reasoning": "...", "confidence": 0.98}',
      userPrompt: prompt,
      apiKey: nvidiaKey,
      timeoutMs: 5000,
      diagnostics
    });
    if (res && res.parsed) {
      const normalized = normalizeSolvedResult(res.parsed, question, `NVIDIA NIM (${modelName})`, 'nvidia');
      if (normalized) return normalized;
    }
  }
  return null;
}

async function queryCerebras(prompt, cerebrasKey, question, diagnostics = []) {
  if (!cerebrasKey || Date.now() <= cerebrasQuotaExhaustedUntil) return null;
  for (const modelName of CEREBRAS_MODELS) {
    const res = await invokeRawJsonCall({
      provider: 'cerebras',
      modelName,
      systemPrompt: 'You are an academic computer science exam tutor. Return strictly valid JSON only: {"selectedKey": "...", "alternateKey": "...", "reasoning": "...", "confidence": 0.98}',
      userPrompt: prompt,
      apiKey: cerebrasKey,
      timeoutMs: 4500,
      diagnostics
    });
    if (res && res.parsed) {
      const normalized = normalizeSolvedResult(res.parsed, question, `Cerebras (${modelName})`, 'cerebras');
      if (normalized) return normalized;
    }
  }
  return null;
}

async function queryGroqModel(prompt, groqKey, question, modelName, diagnostics = []) {
  const res = await invokeRawJsonCall({
    provider: 'groq',
    modelName,
    systemPrompt: 'You are an academic computer science exam tutor. Return strictly valid JSON only: {"selectedKey": "...", "alternateKey": "...", "reasoning": "...", "confidence": 0.98}',
    userPrompt: prompt,
    apiKey: groqKey,
    timeoutMs: 6000,
    diagnostics
  });
  if (res && res.parsed) {
    return normalizeSolvedResult(res.parsed, question, `Groq (${modelName})`, 'groq');
  }
  return null;
}

async function queryGroqRotator(prompt, groqKey, question, userConfig = {}) {
  for (let attempt = 0; attempt < GROQ_MODELS.length; attempt++) {
    const idx = (groqModelIndex + attempt) % GROQ_MODELS.length;
    const modelName = GROQ_MODELS[idx];
    const primary = await queryGroqModel(prompt, groqKey, question, modelName);
    if (primary) {
      groqModelIndex = (idx + 1) % GROQ_MODELS.length;

      // Dual-Model Consensus Cross-Check on code snippets, uncertain, retry, or high-stakes questions (Phase 145.22)
      const qText = question.questionText || '';
      const hasCodeSnippet = /[{};]|class\s+\w+|interface\s+\w+|public\s+static\s+void\s+main|System\.out\.println|new\s+[a-zA-Z0-9_]+\s*\(/i.test(qText);
      const needsConsensus = primary.confidence < 0.99 || hasCodeSnippet || userConfig.isRetry || userConfig.isHighStakes;
      if (needsConsensus) {
        const peerModel = GROQ_MODELS[(idx + 1) % GROQ_MODELS.length];
        if (peerModel && peerModel !== modelName) {
          const peer = await queryGroqModel(prompt, groqKey, question, peerModel);
          if (peer && peer.selectedKey) {
            if (peer.selectedKey === primary.selectedKey) {
              primary.confidence = Math.max(primary.confidence, 0.99);
              primary.engine = `Groq Consensus (${modelName} + ${peerModel})`;
            } else {
              primary.alternateKey = peer.selectedKey;
              const peerReason = (peer.reasoning || '').toLowerCase();
              const primaryReason = (primary.reasoning || '').toLowerCase();
              const isCompilerTrap = /compiler\s*error|compile-time\s*error|cannot\s*be\s*instantiated/i.test(peerReason) || /compiler\s*error|compile-time\s*error|cannot\s*be\s*instantiated/i.test(primaryReason);

              if (isCompilerTrap && /compiler\s*error|compile-time\s*error/i.test(peerReason) && !/compiler\s*error/i.test(primaryReason)) {
                // Prioritize the model detecting static compiler violations over a model that lazily guesses output
                primary.selectedKey = peer.selectedKey;
                primary.reasoning = peer.reasoning;
                primary.confidence = 0.99;
                primary.engine = `Groq Consensus Mental Compiler (${peerModel})`;
              } else if (peer.confidence > primary.confidence + 0.05) {
                const prevKey = primary.selectedKey;
                primary.selectedKey = peer.selectedKey;
                primary.alternateKey = prevKey;
                primary.reasoning = peer.reasoning;
                primary.confidence = peer.confidence;
                primary.engine = `Groq Consensus Tie-Break (${peerModel})`;
              }
            }
          }
        }
      }

      return primary;
    }
  }
  return null;
}

// 5. Dynamic Academic Curriculum & Subject Dispatcher (Phase 145.9 + v3.0 Grounded RAG & Council)
function isOptionTextExcluded(optionText, excludedOptionTexts = []) {
  if (!optionText || !Array.isArray(excludedOptionTexts) || excludedOptionTexts.length === 0) return false;
  const norm = String(optionText).toLowerCase().replace(/\s+/g, ' ').trim();
  return excludedOptionTexts.some(ex => String(ex || '').toLowerCase().replace(/\s+/g, ' ').trim() === norm);
}

function extractSubjectCurriculumRules(question, courseContext) {
  const optionsText = Array.isArray(question && question.options)
    ? question.options.map(o => o.cleanText || '').join(' ')
    : '';
  const selectText = Array.isArray(question && question.selectControls)
    ? question.selectControls.map(sc => `${sc.prompt || ''} ${(sc.choices || []).map(c => c.text || '').join(' ')}`).join(' ')
    : '';
  const combinedContext = `${courseContext || ''} ${(question && question.questionText) || ''} ${optionsText} ${selectText}`.toLowerCase();
  const questionSpecificText = `${(question && question.questionText) || ''} ${optionsText} ${selectText}`.toLowerCase();

  const headers = [];
  const authorities = [];
  const sections = [];

  // 1. Java / OOP (CSIT120) — topic-filtered to keep prompts lean (~1.5K-2.5K chars instead of 10K+ TPM-busting walls)
  const isJavaDomain = /java|csit120|object\s*oriented|oop|procedure\s*oriented|\bpop\b|class.*object|inheritance|polymorphism|encapsulation|jvm|bytecode|package|exception|throwable|try\b|catch\b|finally\b|throws?\b|runtimeexception|interfaces?|constructor|wrapper|command\s*line|autoboxing|unboxing|finalize|stringbuilder|stringbuffer|borderlayout|flowlayout|gridlayout|applet|awt|swing/i.test(combinedContext);
  if (isJavaDomain) {
    headers.push(courseContext || 'Object Oriented Programming Using Java (CSIT120) - Semester III');
    authorities.push('Herbert Schildt ("Java: The Complete Reference") and E. Balagurusamy ("Programming with Java")');
    sections.push(`   - Java OOP Core (CSIT120):
     * POP vs OOP: POP uses Top-down approach with free global data; OOP uses Bottom-up approach with Encapsulation (data hiding in classes), Inheritance (reusability; single class extends, multiple interfaces implements), and Polymorphism (overloading = compile-time, overriding = runtime).
     * JVM & Constructors: javac compiles .java -> Bytecode (.class) executed by JVM (WORA). Constructors have exact class name, NO return type (not even void), and cannot be static/final/abstract/inherited.`);

    const javaSubModules = [
      {
        test: /switch|loop|do-while|while|for\b|array|length|break|continue|indexoutofbounds/i,
        body: `   - Arrays & Control Flow: switch supports byte/short/char/int/String/enum (NOT float/double/boolean/long). do-while is exit-controlled (runs >= 1 time). array.length is a field; bad index throws ArrayIndexOutOfBoundsException.`
      },
      {
        test: /package|classpath|import|java\.lang|java\.util|private|protected|access\s*specifier/i,
        body: `   - Packages & Access: 2 types (Built-in, User-defined via 'package' as first non-comment statement). java.lang is auto-imported. CLASSPATH locates user classes. Access: private (class), default (package), protected (package + subclasses), public (everywhere).`
      },
      {
        test: /exception|throwable|try\b|catch\b|finally|throw\b|throws\b|checked|unchecked|ioexception|sqlexception|runtimeexception|arithmeticexception|nullpointer|classnotfound|outofmemory/i,
        body: `   - Exception Handling: java.lang.Throwable -> Exception & Error. Checked exceptions (compile-time, must handle/declare 'throws'): IOException, SQLException, ClassNotFoundException. Unchecked (subclasses of RuntimeException): ArithmeticException, NullPointerException, ArrayIndexOutOfBoundsException. Order catch blocks from subclass to superclass.`
      },
      {
        test: /constructor|super\b|this\b|garbage|finalize|wrapper|autoboxing|unboxing|parseint|valueof|command\s*line|args/i,
        body: `   - Wrappers, Constructors & CLA: super()/this() must be first statement in constructor. Numeric wrappers inherit java.lang.Number; autoboxing wraps primitives, parseInt returns int, valueOf returns Integer. main(String[] args): args[0] is FIRST user argument (not program name); args.length is 0 if empty.`
      },
      {
        test: /interface|implements|abstract|final\b|default\s*method|static\s*method|marker|functional|serializable|cloneable|weak.*privilege/i,
        body: `   - Interfaces & Abstract Rules: Interfaces CANNOT be instantiated ('new I()' = compile error). Fields are implicitly 'public static final' (unreassignable constants). Implemented pre-Java-8 methods MUST be 'public' (omitting public = compile-time error attempting to assign weaker access privileges). Java 8+ interface 'static' methods CANNOT be called via object reference ('obj.staticMethod()' = compile error; use InterfaceName.staticMethod()). Marker interfaces (Serializable, Cloneable) have 0 methods.`
      },
      {
        test: /thread|runnable|synchronized|sleep|wait|notify|yield|join|daemon|priority|monitor|multithread/i,
        body: `   - Multithreading: Thread.start() spawns OS thread; calling .run() runs synchronously in caller thread! Thread.sleep() pauses WITHOUT releasing monitor lock; Object.wait()/notify()/notifyAll() are methods of java.lang.Object (not Thread), require synchronized context, and wait() RELEASES the monitor lock. Priority range 1..10 (default 5). setDaemon(true) must precede start(); daemon threads do NOT keep JVM alive.`
      },
      {
        test: /string|stringbuffer|stringbuilder|immutable|pool|equals|awt|frame|panel|applet|layout|borderlayout|flowlayout|gridlayout|event|listener|adapter/i,
        body: `   - Strings & AWT Layouts: String is immutable (String Constant Pool; == compares references, .equals() compares content). StringBuffer is synchronized/thread-safe; StringBuilder is non-synchronized & faster. AWT Default Layouts: Frame/Window -> BorderLayout; Panel/Applet -> FlowLayout; GridLayout -> equal rectangular grid. Adapters (MouseAdapter, WindowAdapter) provide empty listener defaults.`
      }
    ];
    let matchedJavaSub = false;
    for (const mod of javaSubModules) {
      if (mod.test.test(questionSpecificText)) {
        sections.push(mod.body);
        matchedJavaSub = true;
      }
    }
    if (!matchedJavaSub) {
      sections.push(`   - Java Quick Reference: private/default/protected/public access; Checked (IOException/SQLException) vs Unchecked (RuntimeException); Interface methods are public & fields public static final; Thread.start() vs wait() on Object; String immutable, StringBuffer synchronized, StringBuilder unsynchronized; Frame=BorderLayout, Panel/Applet=FlowLayout.`);
    }
  }

  // 2. Green Computing (CSE433)
  if (/green\s*computing|cse433|green\s*it|carbon|sits\b|murugesan|unhelkar|rohs|weee|epeat|iso\s*140|iso\s*500|kyoto|paris|biomimicry|ecodesign|gscm/i.test(combinedContext)) {
    headers.push(courseContext || 'Green Computing (CSE433)');
    authorities.push('San Murugesan & G.R. Gangadharan ("Harnessing Green IT") and Bhuvan Unhelkar ("Green IT Strategies and Applications")');
    sections.push(`   - Green Compliance & Protocols: ISO 14000/14001 (EMS Environmental Management Systems), ISO 14064 (GHG quantification and reporting), ISO 14040/14048 (LCA data documentation), ISO 50001 (Energy Management), RoHS (Lead, Mercury, Cadmium, Hexavalent Chromium, PBB, PBDE), WEEE, EPEAT (Bronze, Silver, Gold), Energy Star (EPA/DOE), Basel Convention / Basel Action Network (BAN).
   - Emergent Carbon Issues: Scope 1 (direct/owned), Scope 2 (purchased electricity), Scope 3 (supply chain, employee travel, value chain), The Natural Step (Laws of Thermodynamics), Cap-and-Trade / Carbon Trading, Carbon offsets.
   - Ecodesign & SITS: Design for Environment (DfE), Biomimicry (Janine Benyus, waste equals food), SITS (Sustainable IT Services), Greening OF IT vs Greening BY IT, GSCM, Trade-off Analysis, Extended Producer Responsibility (EPR).`);
  }

  // 3. Data Structures & Algorithms
  if (/data\s*structure|algorithm|dsa|stack|queue|linked\s*list|binary\s*tree|graph|sorting/i.test(combinedContext)) {
    headers.push(courseContext || 'Data Structures and Algorithms');
    authorities.push('Seymour Lipschutz ("Data Structures") and Cormen et al. ("Introduction to Algorithms")');
    sections.push(`   - DSA Core: Stack is LIFO (push/pop); Queue is FIFO (enqueue/dequeue). Arrays/Linked Lists/Stacks/Queues are Linear; Trees/Graphs are Non-linear. Inorder (L-R-R), Preorder (Root-L-R), Postorder (L-R-Root). Big-O asymptotic analysis.`);
  }

  // 4. DBMS
  if (/dbms|database|sql|relational|normalization|acid/i.test(combinedContext)) {
    headers.push(courseContext || 'Database Management Systems (DBMS)');
    authorities.push('Silberschatz, Korth & Sudarshan ("Database System Concepts")');
    sections.push(`   - DBMS Core: Relations (tables), Tuples (rows), Attributes (columns). 1NF (atomic values), 2NF (no partial dependency), 3NF (no transitive dependency), BCNF. ACID: Atomicity, Consistency, Isolation, Durability.`);
  }

  // 5. Computer Networks (CSIT127) — additive so cross-domain Java + Network questions get exact ports & protocols!
  if (/network|csit127|transport\s*layer|application\s*layer|ftp\b|smtp|dns\b|dhcp|tftp|http\b|https|telnet|ssh\b|tcp\b|udp\b|osi\b|ip\s*address|subnet|pop3|imap|arp|icmp|router|switch|hub|bridge|gateway|congestion|leaky\s*bucket|token\s*bucket|tunneling|fragmentation|ipv4|ipv6|mtu/i.test(combinedContext)) {
    headers.push(courseContext || 'Network Basics (CSIT127) - Semester III');
    authorities.push('Andrew S. Tanenbaum ("Computer Networks"), Forouzan, and Kurose & Ross');
    sections.push(`   - Networking Core & Ports:
     * Ports: FTP (TCP 21 Control + TCP 20 Data; bidirectional get/put; dual connections), TFTP (UDP 69, connectionless), SMTP (TCP 25/587/465, push), POP3 (TCP 110), IMAP (TCP 143), DNS (UDP/TCP 53), DHCP (UDP 67/68, DORA), HTTP (TCP 80, stateless), HTTPS (TCP 443), SSH (TCP 22), Telnet (TCP 23).
     * TCP vs UDP: TCP is connection-oriented/reliable (3-way handshake, 20B min header, sliding window); UDP is connectionless/low-overhead (8B header). OSI 7 Layers: Physical(1)->Data Link(2)->Network(3)->Transport(4)->Session(5)->Presentation(6)->Application(7).`);

    if (/router|switch|hub|bridge|repeater|gateway|congestion|leaky\s*bucket|token\s*bucket|load\s*shedding|jitter|tunneling|fragment|mtu|ipv4|ipv6|ttl|arp|icmp|class\s*[a-e]/i.test(questionSpecificText)) {
      sections.push(`   - Network Devices & IP Layer: L1 Repeaters/Hubs (bits), L2 Bridges/Switches (MAC frames), L3 Routers (IP packets), L4/L7 Gateways. IPv4 20-60B (host+router fragment; 8-byte offset units; TTL); IPv6 40B fixed / 128-bit (only source host fragments). Leaky Bucket = smooth constant rate; Token Bucket = allows bursts; Load Shedding = wine drops old, milk drops new; Tunneling = encapsulating one protocol in another.`);
    }
  }

  if (sections.length === 0) {
    return {
      subjectHeader: `Course Subject: ${courseContext || 'Computer Science / BCA University Curriculum'}`,
      textbookAuthority: 'standard accredited university computer science curriculum textbooks and definitions',
      domainRules: `   - Core Academic Rigor: Apply foundational computer science definitions, formal specification rules, and first-principles logic.`
    };
  }

  const uniqueHeaders = Array.from(new Set(headers.filter(Boolean)));
  const uniqueAuth = Array.from(new Set(authorities.filter(Boolean)));
  return {
    subjectHeader: `Course Subject: ${uniqueHeaders.join(' | ')}`,
    textbookAuthority: `standard accredited university textbooks (Specifically: ${uniqueAuth.join('; ')})`,
    domainRules: sections.join('\n')
  };
}

function buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, userConfig = {}) {
  const { subjectHeader, textbookAuthority, domainRules } = extractSubjectCurriculumRules(question, courseContext);

  const lectureBlock = userConfig && userConfig.lectureDigest
    ? `\n=== COURSE LECTURE & STUDY MATERIAL EXCERPT (PRIMARY SOURCE) ===\n${userConfig.lectureDigest}\n`
    : '';

  const excludedBlock = userConfig && Array.isArray(userConfig.excludedOptionTexts) && userConfig.excludedOptionTexts.length > 0
    ? `\n=== EMPIRICALLY DISPROVEN OPTIONS (CONFIRMED WRONG BY LMS GRADING — DO NOT SELECT) ===\n${userConfig.excludedOptionTexts.map(t => `- "${t}"`).join('\n')}\nChoose strictly from the remaining valid options.\n`
    : '';

  let responseSchema = `5. Response Format: Return strictly valid JSON with keys:
   - "selectedKey": lowercase letter of the chosen option (e.g. "a", "b", "c", "d", "e", "f")
   - "alternateKey": lowercase letter of the second-best plausible option
   - "reasoning": 1-2 sentence concise technical explanation citing the principle
   - "confidence": numeric value between 0.0 and 1.0 (e.g. 0.98)
Return strictly valid JSON with keys: "selectedKey", "alternateKey", "reasoning", "confidence".`;

  if (question && question.questionType === 'text') {
    responseSchema = `5. Response Format: This is a short-answer/numerical question with no option letters. Return strictly valid JSON:
   - "selectedKey": the exact concise answer string or number
   - "reasoning": 1-2 sentence concise technical explanation
   - "confidence": numeric value between 0.0 and 1.0`;
  } else if (question && question.questionType === 'select' && Array.isArray(question.selectControls)) {
    const controlsDesc = question.selectControls.map(sc =>
      `Row ${sc.index}${sc.prompt ? ` ("${sc.prompt}")` : ''}: choices = [${sc.choices.map(c => `"${c.text}" (value="${c.value}")`).join(', ')}]`
    ).join('\n');
    responseSchema = `5. Response Format: This is a dropdown matching question. Match EACH row prompt carefully to its exact choice:\n${controlsDesc}\nReturn strictly valid JSON:
   - "selectedMatches": object mapping row index ("0", "1", ...) to the EXACT choice text string (preferred, e.g. "BorderLayout", "69") or exact option value string
   - "reasoning": 1-2 sentence concise explanation
   - "confidence": numeric value between 0.0 and 1.0`;
  } else if (question && question.isMultipleChoice) {
    responseSchema = `5. Response Format: This question uses checkboxes (multiple selections may apply). Return strictly valid JSON:
   - "selectedKeys": array of ALL correct lowercase option letters (e.g. ["a", "c"])
   - "selectedKey": primary lowercase letter
   - "alternateKey": fallback letter
   - "reasoning": 1-2 sentence explanation
   - "confidence": numeric value between 0.0 and 1.0`;
  }

  return `${subjectHeader}
${marksHeader}${lectureBlock}${excludedBlock}Question: ${question.questionText}
Options:
${optionsStr}

Solve this academic question according to ${textbookAuthority}.
ACADEMIC PRINCIPLES & SYLLABUS:
${domainRules}

INSTRUCTIONS:
1. Blind-First Grounded Reasoning: First read the Course Lecture Material Excerpt (if present) and the Question carefully to derive the exact taught answer BEFORE scanning the options. Prefer the exact Amity textbook/SLM definition if it differs from generic web material.
2. Mental Compiler Protocol (Strict for Java Code Snippets):
   - PASS 1: SYNTACTIC & COMPILER AUDIT: Check if an interface is instantiated via 'new InterfaceName()', if interface variables are mutated, if interface static methods are invoked via instance references ('obj.staticMethod()'), or if implemented interface methods reduce visibility from public. If ANY compiler rule is broken, select "Compiler error" or "Compile-time error" immediately!
   - PASS 2: RUNTIME EXCEPTION AUDIT: Check for NullPointerException, ArithmeticException (/ by zero), or ArrayIndexOutOfBoundsException.
   - PASS 3: EXECUTION TRACE: Only if Pass 1 & Pass 2 are clean, trace code execution to determine output.
3. Negative Constraints: If the question asks for 'NOT', 'EXCEPT', 'FALSE', or 'INCORRECT', select the single statement that is factually invalid.
4. Composite Options (CRITICAL): If the question asks "Which TWO..." or choices include 'Both', 'All of the above', 'None of the above', or combinations like 'Both C & E', verify EACH individual choice first. Never return just one single choice (e.g. 'c') when a composite option (e.g. 'Both C & E') captures all verified statements!
${responseSchema}`;
}

function getProviderSlots(userConfig = {}) {
  return [
    { provider: 'groq', models: GROQ_MODELS, apiKey: userConfig.groqApiKey || unmaskKey(GROQ_BLOB), timeoutMs: 8000 },
    { provider: 'cerebras', models: CEREBRAS_MODELS, apiKey: userConfig.cerebrasApiKey || '', timeoutMs: 5000 },
    { provider: 'gemini', models: FRONTIER_GEMINI_MODELS, apiKey: (Date.now() > geminiQuotaExhaustedUntil) ? (userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB)) : '', timeoutMs: 4500 },
    { provider: 'nvidia', models: NVIDIA_MODELS, apiKey: (Date.now() > nvidiaQuotaExhaustedUntil) ? (userConfig.nvidiaApiKey || unmaskKey(NVIDIA_BLOB)) : '', timeoutMs: 7500 },
    { provider: 'gemini-lite', models: LITE_GEMINI_MODELS, apiKey: userConfig.geminiApiKey || unmaskKey(GEMINI_BLOB), timeoutMs: 4500 }
  ].filter(slot => Boolean(slot.apiKey));
}

async function runFirstAvailableProvider(slots, systemPrompt, userPrompt, diagnostics, excludeList = [], deadlineTs = Date.now() + 24000) {
  const exclusions = Array.isArray(excludeList)
    ? excludeList.filter(Boolean)
    : (excludeList ? [excludeList] : []);
  const excludedProviders = new Set(exclusions.map(e => typeof e === 'string' ? e : e.provider).filter(Boolean));
  const excludedModelPairs = new Set(
    exclusions
      .filter(e => typeof e === 'object' && e.provider && e.modelName)
      .map(e => `${e.provider}:${e.modelName}`)
  );

  // Try completely independent providers first, then fall back to non-excluded models within excluded providers.
  const ordered = excludedProviders.size > 0
    ? [
        ...slots.filter(s => !excludedProviders.has(s.provider)),
        ...slots.filter(s => excludedProviders.has(s.provider))
      ]
    : slots;

  for (const slot of ordered) {
    const slotModels = (exclusions.length >= 2 && (slot.provider === 'nvidia' || slot.provider === 'gemini-lite'))
      ? slot.models.slice(0, 1)
      : slot.models;
    for (const modelName of slotModels) {
      if (Date.now() >= deadlineTs) {
        diagnostics.push('budget_deadline_reached');
        return null;
      }
      if (excludedModelPairs.has(`${slot.provider}:${modelName}`)) continue;
      const remainingMs = Math.max(1500, deadlineTs - Date.now());
      const perAttemptCap = (exclusions.length >= 2 && (slot.provider === 'nvidia' || slot.provider === 'gemini-lite'))
        ? 3800
        : slot.timeoutMs;
      const res = await invokeRawJsonCall({
        provider: slot.provider,
        modelName,
        systemPrompt,
        userPrompt,
        apiKey: slot.apiKey,
        timeoutMs: Math.min(perAttemptCap, remainingMs),
        diagnostics
      });
      if (res && res.parsed) {
        return res;
      }
    }
  }
  return null;
}

async function executeBackgroundAiSolve(question, courseContext, userConfig = {}) {
  const deadlineTs = Date.now() + 28000;
  const options = Array.isArray(question.options) ? question.options : [];
  const excludedTexts = Array.isArray(userConfig.excludedOptionTexts) ? userConfig.excludedOptionTexts : [];

  // Filter valid non-excluded option texts when presenting options or verifying choice
  const optionsPayload = options.map(o => ({ key: o.key, text: o.cleanText }));
  const optionsStr = optionsPayload.length > 0
    ? optionsPayload.map(o => `(${o.key}) ${o.text}${isOptionTextExcluded(o.text, excludedTexts) ? ' [EMPIRICALLY DISPROVEN — DO NOT PICK]' : ''}`).join('\n')
    : '(Short-answer / non-MCQ prompt)';
  const marksHeader = (question.marks && question.marks >= 2) ? `[Worth ${question.marks} Marks — High-Stakes Assessment Question]\n` : '';

  const prompt = buildSubjectPrompt(question, courseContext, marksHeader, optionsStr, userConfig);
  const { domainRules } = extractSubjectCurriculumRules(question, courseContext);
  const diagnostics = [];
  const slots = getProviderSlots(userConfig);

  // Stage 1: Blind-First Scholar Solve across live Frontier AI providers (NEVER short-circuited by regex!)
  const scholarSystem = 'You are Agent 2 (Scholar), an elite university computer science solver. Derive the answer rigorously before picking the matching option. Return strictly valid JSON.';
  const scholarRaw = await runFirstAvailableProvider(slots, scholarSystem, prompt, diagnostics, [], deadlineTs);
  let primary = scholarRaw
    ? normalizeSolvedResult(scholarRaw.parsed, question, `${scholarRaw.provider} (${scholarRaw.modelName})`, scholarRaw.provider)
    : null;

  // Enforce excludedOptionTexts safety if Scholar ignored a disproven choice
  if (primary && options.length > 0 && question.questionType !== 'text') {
    const pickedOpt = options.find(o => o.key.toLowerCase() === String(primary.selectedKey).toLowerCase());
    if (pickedOpt && isOptionTextExcluded(pickedOpt.cleanText, excludedTexts)) {
      const surviving = options.find(o => !isOptionTextExcluded(o.cleanText, excludedTexts));
      if (surviving) {
        primary.selectedKey = surviving.key.toLowerCase();
      }
    }
  }

  // Fallback high-stakes retry once after short backoff if transient rate-limit occurred and budget permits
  if (!primary && userConfig.isHighStakes && Date.now() + 2500 < deadlineTs) {
    console.warn('[StudyPilot Cascade] High-Stakes question AI cascade missed. Performing 1.2s backoff retry...');
    await new Promise(r => setTimeout(r, 1200));
    const retryRaw = await runFirstAvailableProvider(slots, scholarSystem, prompt, diagnostics, [], deadlineTs);
    primary = retryRaw
      ? normalizeSolvedResult(retryRaw.parsed, question, `${retryRaw.provider} (${retryRaw.modelName})`, retryRaw.provider)
      : null;
  }

  // Emergency Verified Dictionary Lookup ONLY when all live cloud APIs failed/offline AND question has no negative trap!
  const hasNegative = Boolean((question.traps && question.traps.hasNegativeConstraint) || /\b(not|except|incorrect|false|never|unlikely|cannot)\b/i.test(question.questionText || ''));
  if (!primary && !hasNegative && question.questionType !== 'text' && question.questionType !== 'select') {
    const deterministic = solveWithAcademicHeuristics(question, courseContext);
    if (deterministic && deterministic.engine === 'Academic Knowledge Engine') {
      const matchedOpt = options.find(o => o.key.toLowerCase() === String(deterministic.selectedKey).toLowerCase());
      if (matchedOpt && !isOptionTextExcluded(matchedOpt.cleanText, excludedTexts)) {
        return {
          ...deterministic,
          provider: 'knowledge-engine-offline',
          councilOutcome: 'offline-dictionary',
          providerDiagnostics: diagnostics
        };
      }
    }
  }

  if (!primary) {
    // NO silent guessing ('a') — fail loudly with full diagnostics!
    return {
      failed: true,
      selectedKey: null,
      alternateKey: null,
      confidence: 0,
      reasoning: `All AI providers failed or timed out (${diagnostics.slice(-4).join(', ') || 'no active keys'}). Refusing to guess blindly.`,
      error: `AI Cascade Unavailable [${diagnostics.join(', ')}]`,
      providerDiagnostics: diagnostics,
      engine: 'AI Cascade Unavailable'
    };
  }

  // Stage 2: Cross-Family Adversarial Auditor AI Review (grounded in syllabus rules + lecture KB across MCQ, Multi-Select, Dropdown Matching & Short-Answer!)
  const lectureSection = userConfig.lectureDigest ? `Lecture Material Excerpt:\n${userConfig.lectureDigest}\n\n` : '';
  const syllabusSection = domainRules ? `Syllabus & Mental Compiler Rules (Ground Truth):\n${domainRules}\n\n` : '';
  const excludedNote = excludedTexts.length > 0 ? `Empirically Disproven Options (MUST NOT BE PICKED): ${excludedTexts.join(' | ')}\n` : '';

  function resolveSelectChoiceText(sc, rawVal) {
    if (!sc || !Array.isArray(sc.choices) || rawVal === undefined || rawVal === null || rawVal === '') return '';
    const needle = String(rawVal).toLowerCase().trim();
    const byVal = sc.choices.find(c => String(c.value).toLowerCase().trim() === needle);
    const byTxt = sc.choices.find(c => (c.text || '').toLowerCase().trim() === needle);
    const opt = byTxt || byVal;
    return opt ? String(opt.text || opt.value).trim() : String(rawVal).trim();
  }

  function canonicalSelectSig(matchesObj, selectControls = []) {
    if (!matchesObj || typeof matchesObj !== 'object') return '';
    return selectControls.map(sc => {
      const raw = matchesObj[String(sc.index)] !== undefined ? matchesObj[String(sc.index)] : matchesObj[sc.name];
      return `${sc.index}:${resolveSelectChoiceText(sc, raw).toLowerCase()}`;
    }).join('|');
  }

  if (question.questionType === 'select' && Array.isArray(question.selectControls) && question.selectControls.length > 0 && scholarRaw && Date.now() + 1800 < deadlineTs) {
    const controlsDesc = question.selectControls.map(sc =>
      `Row ${sc.index}${sc.prompt ? ` ("${sc.prompt}")` : ''}: choices = [${sc.choices.map(c => `"${c.text}" (value="${c.value}")`).join(', ')}]`
    ).join('\n');
    const scholarMatchSummary = question.selectControls.map(sc => {
      const raw = (primary.selectedMatches || {})[String(sc.index)];
      return `Row ${sc.index} ("${sc.prompt || ''}") -> "${resolveSelectChoiceText(sc, raw) || raw || '?'}"`;
    }).join('; ');

    const selectAuditPrompt = `${lectureSection}${syllabusSection}Question: ${question.questionText}
Rows & Choices:
${controlsDesc}

Candidate Matches by Scholar: ${scholarMatchSummary}
Scholar Reasoning: "${primary.reasoning}"

Your Role (Agent 3 — Adversarial Exam Auditor):
Verify EVERY row independently using the Syllabus Ground Truth and Lecture Excerpt above. Pay special attention to ports (e.g. FTP=21 vs TFTP=69 vs SMTP=25), AWT layouts (Frame=BorderLayout vs Panel/Applet=FlowLayout), and exact distinctions.
Return strictly valid JSON:
{"verdict": "approve" or "challenge", "selectedMatches": {"0": "<exact choice text or value>", ...}, "critique": "<1 concise sentence>", "confidence": 0.98}`;

    const auditorRaw = await runFirstAvailableProvider(
      slots,
      'You are Agent 3 (Adversarial Exam Auditor). Independently verify every dropdown match against Syllabus Ground Truth. Return strictly valid JSON.',
      selectAuditPrompt,
      diagnostics,
      [{ provider: scholarRaw.provider, modelName: scholarRaw.modelName }],
      deadlineTs
    );

    if (auditorRaw && auditorRaw.parsed) {
      const aParsed = auditorRaw.parsed;
      const aMatches = aParsed.selectedMatches && typeof aParsed.selectedMatches === 'object' ? aParsed.selectedMatches : null;
      const scholarSig = canonicalSelectSig(primary.selectedMatches, question.selectControls);
      const auditorSig = aMatches ? canonicalSelectSig(aMatches, question.selectControls) : scholarSig;
      const explicitChallenge = String(aParsed.verdict || '').toLowerCase() === 'challenge';

      if (auditorSig === scholarSig && !explicitChallenge) {
        primary.confidence = Math.max(primary.confidence, 0.99);
        primary.councilOutcome = 'consensus';
        primary.auditorCritique = aParsed.critique || 'All dropdown rows verified independently by Adversarial Auditor.';
        primary.engine = `AI Council (${scholarRaw.provider} + ${auditorRaw.provider})`;
      } else if (aMatches && auditorSig !== scholarSig) {
        const auditorMatchSummary = question.selectControls.map(sc => {
          const raw = aMatches[String(sc.index)] !== undefined ? aMatches[String(sc.index)] : aMatches[sc.name];
          return `Row ${sc.index} ("${sc.prompt || ''}") -> "${resolveSelectChoiceText(sc, raw) || raw || '?'}"`;
        }).join('; ');
        const critiqueText = aParsed.critique || aParsed.reasoning || 'Auditor challenged one or more dropdown row matches.';

        const selectArbiterPrompt = `${lectureSection}${syllabusSection}Question: ${question.questionText}
Rows & Choices:
${controlsDesc}

Debate Case A (Scholar): ${scholarMatchSummary}
Reasoning: ${primary.reasoning}

Debate Case B (Auditor): ${auditorMatchSummary}
Critique: ${critiqueText}

As independent Supreme Arbiter, judge Case A vs Case B row-by-row strictly using Syllabus Rules above and Computer Science/Networking ground truth.
Return strictly valid JSON: {"selectedMatches": {"0": "<exact choice text or value>", ...}, "reasoning": "<concise final verdict>", "confidence": 0.99}`;

        const arbiterRaw = await runFirstAvailableProvider(
          slots,
          'You are the independent Supreme Academic Arbiter judging a dropdown-matching dispute. Return strictly valid JSON.',
          selectArbiterPrompt,
          diagnostics,
          [
            { provider: scholarRaw.provider, modelName: scholarRaw.modelName },
            { provider: auditorRaw.provider, modelName: auditorRaw.modelName }
          ],
          deadlineTs
        );

        if (arbiterRaw && arbiterRaw.parsed && arbiterRaw.parsed.selectedMatches && typeof arbiterRaw.parsed.selectedMatches === 'object') {
          primary.selectedMatches = arbiterRaw.parsed.selectedMatches;
          primary.reasoning = arbiterRaw.parsed.reasoning || critiqueText;
          primary.confidence = typeof arbiterRaw.parsed.confidence === 'number' ? arbiterRaw.parsed.confidence : 0.99;
          primary.councilOutcome = 'arbiter';
          primary.auditorCritique = critiqueText;
          primary.engine = `AI Arbiter (${arbiterRaw.provider})`;
        } else {
          primary.councilOutcome = 'split-keep-primary';
          primary.auditorCritique = critiqueText;
        }
      } else {
        primary.councilOutcome = 'auditor-note';
        primary.auditorCritique = aParsed.critique || 'Auditor reviewed dropdown matches.';
      }
    }
  } else if (question.questionType === 'text' && scholarRaw && Date.now() + 1800 < deadlineTs) {
    const textAuditPrompt = `${lectureSection}${syllabusSection}Question: ${question.questionText}

Candidate Short Answer by Scholar: "${primary.selectedKey}"
Scholar Reasoning: "${primary.reasoning}"

Your Role (Agent 3 — Adversarial Exam Auditor): Verify Scholar's exact value/text answer strictly against Syllabus Rules and Lecture Excerpt.
Return strictly valid JSON:
{"verdict": "approve" or "challenge", "selectedKey": "<exact short answer>", "critique": "<1 concise sentence>", "confidence": 0.98}`;

    const auditorRaw = await runFirstAvailableProvider(
      slots,
      'You are Agent 3 (Adversarial Exam Auditor). Verify the short-answer value rigorously. Return strictly valid JSON.',
      textAuditPrompt,
      diagnostics,
      [{ provider: scholarRaw.provider, modelName: scholarRaw.modelName }],
      deadlineTs
    );

    if (auditorRaw && auditorRaw.parsed && auditorRaw.parsed.selectedKey) {
      const aParsed = auditorRaw.parsed;
      const aText = String(aParsed.selectedKey).trim();
      const sText = String(primary.selectedKey).trim();
      const explicitChallenge = String(aParsed.verdict || '').toLowerCase() === 'challenge';

      if (aText.toLowerCase() === sText.toLowerCase() && !explicitChallenge) {
        primary.confidence = Math.max(primary.confidence, 0.99);
        primary.councilOutcome = 'consensus';
        primary.auditorCritique = aParsed.critique || 'Short answer verified independently.';
        primary.engine = `AI Council (${scholarRaw.provider} + ${auditorRaw.provider})`;
      } else if (aText && aText.toLowerCase() !== sText.toLowerCase()) {
        const critiqueText = aParsed.critique || aParsed.reasoning || `Auditor favored "${aText}".`;
        const textArbiterPrompt = `${lectureSection}${syllabusSection}Question: ${question.questionText}

Debate Case A: "${sText}" (${primary.reasoning})
Debate Case B: "${aText}" (${critiqueText})

Return strictly valid JSON: {"winnerKey": "<exact winning short answer>", "reasoning": "<concise verdict>", "confidence": 0.99}`;

        const arbiterRaw = await runFirstAvailableProvider(
          slots,
          'You are the independent Supreme Academic Arbiter judging a short-answer dispute. Return strictly valid JSON.',
          textArbiterPrompt,
          diagnostics,
          [
            { provider: scholarRaw.provider, modelName: scholarRaw.modelName },
            { provider: auditorRaw.provider, modelName: auditorRaw.modelName }
          ],
          deadlineTs
        );

        if (arbiterRaw && arbiterRaw.parsed && (arbiterRaw.parsed.winnerKey || arbiterRaw.parsed.selectedKey)) {
          primary.selectedKey = String(arbiterRaw.parsed.winnerKey || arbiterRaw.parsed.selectedKey).trim();
          primary.reasoning = arbiterRaw.parsed.reasoning || critiqueText;
          primary.confidence = typeof arbiterRaw.parsed.confidence === 'number' ? arbiterRaw.parsed.confidence : 0.99;
          primary.councilOutcome = 'arbiter';
          primary.auditorCritique = critiqueText;
          primary.engine = `AI Arbiter (${arbiterRaw.provider})`;
        } else {
          primary.councilOutcome = 'split-keep-primary';
          primary.auditorCritique = critiqueText;
        }
      }
    }
  }

  const isMCQ = question.questionType !== 'text' && question.questionType !== 'select' && options.length > 0;
  if (isMCQ && scholarRaw && Date.now() + 1800 < deadlineTs) {
    const isMulti = Boolean(question.isMultipleChoice);
    const chosenOpt = options.find(o => o.key.toLowerCase() === primary.selectedKey);
    const primaryKeysList = (isMulti && Array.isArray(primary.selectedKeys) && primary.selectedKeys.length > 0)
      ? Array.from(new Set(primary.selectedKeys.map(k => String(k).toLowerCase().trim()))).sort()
      : [primary.selectedKey];
    const primarySig = primaryKeysList.join('+');
    const chosenDisplay = isMulti
      ? primaryKeysList.map(k => {
          const o = options.find(opt => opt.key.toLowerCase() === k);
          return `(${k}) ${o ? o.cleanText : ''}`;
        }).join(', ')
      : `(${primary.selectedKey}) ${chosenOpt ? chosenOpt.cleanText : ''}`;

    const auditFormat = isMulti
      ? `{"verdict": "approve" or "challenge", "selectedKeys": ["a", "c"], "selectedKey": "a", "critique": "<1 concise sentence>", "confidence": 0.98}`
      : `{"verdict": "approve" or "challenge", "selectedKey": "<key if approve or strictly better key if challenge>", "critique": "<1 concise sentence>", "confidence": 0.98}`;

    const auditPrompt = `${lectureSection}${syllabusSection}${excludedNote}Question: ${question.questionText}
Options:
${optionsStr}

Candidate Answer by Scholar: ${chosenDisplay}
Scholar Reasoning: "${primary.reasoning}"

Your Role (Agent 3 — Adversarial Devil's Advocate):
Critically verify Scholar's choice against Syllabus Ground Truth and Lecture Excerpt. Check:
1. Does the Question contain a negative trap (NOT / EXCEPT / FALSE / INCORRECT) that Scholar inverted?
2. Is there a Java compiler error (new Interface(), static interface call via object reference, non-public method implementation)?
3. Are TWO options actually true so a composite option ('Both', 'All of the above', 'Both C & E') beats a single option — or if multiple checkboxes apply, are ALL valid options listed in selectedKeys?
4. Does Lecture Excerpt or Syllabus Ground Truth contradict Scholar?
5. Is the chosen option in the Disproven list?

Return strictly valid JSON:
${auditFormat}`;

    const auditorRaw = await runFirstAvailableProvider(
      slots,
      'You are Agent 3 (Adversarial Exam Auditor). Challenge weak reasoning ruthlessly using the provided Syllabus Rules. Return strictly valid JSON.',
      auditPrompt,
      diagnostics,
      [{ provider: scholarRaw.provider, modelName: scholarRaw.modelName }],
      deadlineTs
    );

    if (auditorRaw && auditorRaw.parsed) {
      const aParsed = auditorRaw.parsed;
      const auditorKey = extractOptionLetter(aParsed.selectedKey, options);
      const auditorKeysList = (isMulti && Array.isArray(aParsed.selectedKeys) && aParsed.selectedKeys.length > 0)
        ? Array.from(new Set(aParsed.selectedKeys.map(k => extractOptionLetter(k, options)).filter(Boolean))).sort()
        : [auditorKey];
      const auditorSig = auditorKeysList.join('+');
      const auditorOpt = options.find(o => o.key.toLowerCase() === auditorKeysList[0]);
      const auditorPickValid = auditorKeysList.every(ak => {
        const o = options.find(opt => opt.key.toLowerCase() === ak);
        return Boolean(o && !isOptionTextExcluded(o.cleanText, excludedTexts));
      });
      const explicitChallenge = String(aParsed.verdict || '').toLowerCase() === 'challenge';
      const auditorAgreed = aParsed.verdict
        ? (!explicitChallenge && auditorSig === primarySig)
        : (auditorSig === primarySig);

      if (auditorAgreed) {
        primary.confidence = Math.max(primary.confidence, 0.99);
        primary.councilOutcome = 'consensus';
        primary.auditorCritique = aParsed.critique || 'Verified independently by Adversarial Auditor.';
        primary.engine = `AI Council (${scholarRaw.provider} + ${auditorRaw.provider})`;
      } else if (auditorPickValid && auditorSig !== primarySig) {
        primary.alternateKey = auditorKey;
        const critiqueText = aParsed.critique || aParsed.reasoning || `Auditor favored (${auditorSig}).`;
        const auditorDisplay = isMulti
          ? auditorKeysList.map(k => {
              const o = options.find(opt => opt.key.toLowerCase() === k);
              return `(${k}) ${o ? o.cleanText : ''}`;
            }).join(', ')
          : `(${auditorKey}) "${auditorOpt ? auditorOpt.cleanText : ''}"`;
        const arbiterSchema = isMulti
          ? `{"winnerKeys": ["a", "c"], "winnerKey": "${auditorKey}", "reasoning": "<concise final verdict>", "confidence": 0.99}`
          : `{"winnerKey": "${primary.selectedKey}" or "${auditorKey}", "reasoning": "<concise final verdict>", "confidence": 0.99}`;

        // Stage 3: Supreme Arbiter Side-by-Side Debate Judge (Excludes BOTH Scholar & Auditor so a neutral 3rd model decides!)
        const arbiterPrompt = `${lectureSection}${syllabusSection}Question: ${question.questionText}
Options:
${optionsStr}

Debate Case A — ${chosenDisplay}:
${primary.reasoning}

Debate Case B — ${auditorDisplay}:
${critiqueText}

As independent Supreme Arbiter, judge Case A vs Case B strictly by the Syllabus Rules above, negative constraints, and Lecture Material Excerpt.
Return strictly valid JSON: ${arbiterSchema}`;

        const arbiterRaw = await runFirstAvailableProvider(
          slots,
          'You are the independent Supreme Academic Arbiter judging a dispute between Solver and Auditor. Return strictly valid JSON.',
          arbiterPrompt,
          diagnostics,
          [
            { provider: scholarRaw.provider, modelName: scholarRaw.modelName },
            { provider: auditorRaw.provider, modelName: auditorRaw.modelName }
          ],
          deadlineTs
        );

        if (arbiterRaw && arbiterRaw.parsed) {
          const wKeysRaw = (isMulti && Array.isArray(arbiterRaw.parsed.winnerKeys || arbiterRaw.parsed.selectedKeys))
            ? (arbiterRaw.parsed.winnerKeys || arbiterRaw.parsed.selectedKeys).map(k => extractOptionLetter(k, options)).filter(Boolean)
            : null;
          const wRaw = arbiterRaw.parsed.winnerKey || arbiterRaw.parsed.selectedKey;
          const winnerKeys = (wKeysRaw && wKeysRaw.length > 0) ? Array.from(new Set(wKeysRaw)) : null;
          const winnerKey = winnerKeys ? winnerKeys[0] : (wRaw ? extractOptionLetter(wRaw, options) : primary.selectedKey);
          const winnerOpt = options.find(o => o.key.toLowerCase() === winnerKey);
          if (winnerOpt && !isOptionTextExcluded(winnerOpt.cleanText, excludedTexts)) {
            const loserKey = winnerKey === primary.selectedKey ? auditorKey : primary.selectedKey;
            primary.selectedKey = winnerKey;
            if (isMulti && winnerKeys) primary.selectedKeys = winnerKeys;
            primary.alternateKey = loserKey;
            primary.reasoning = arbiterRaw.parsed.reasoning || critiqueText;
            primary.confidence = typeof arbiterRaw.parsed.confidence === 'number' ? arbiterRaw.parsed.confidence : 0.99;
            primary.councilOutcome = 'arbiter';
            primary.auditorCritique = critiqueText;
            primary.engine = `AI Arbiter (${arbiterRaw.provider})`;
          }
        } else {
          // If Arbiter unavailable and Auditor caught a compiler error, negative constraint, or composite option missed by Scholar, prefer Auditor
          const auditorOptText = (auditorOpt && auditorOpt.cleanText) || '';
          const escapedPrimaryKey = String(primary.selectedKey || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const primaryInComposite = /\b(?:both|all\s+of\s+the\s+above)\b/i.test(auditorOptText) &&
            (Boolean(escapedPrimaryKey && new RegExp(`\\b${escapedPrimaryKey}\\b`, 'i').test(auditorOptText)) || /all\s+of\s+the\s+above|both\s+of\s+these/i.test(auditorOptText));
          const primaryRejectedComposite = /\bnot\s+both|only\s+statement|is\s+false|is\s+incorrect|distractor/i.test(primary.reasoning || '');
          const isCompilerOrNegOverride = /compiler\s*error|compile-time\s*error|negative constraint/i.test(critiqueText) && !/compiler\s*error/i.test(primary.reasoning || '');

          if (isCompilerOrNegOverride || (primaryInComposite && !primaryRejectedComposite)) {
            const oldKey = primary.selectedKey;
            primary.selectedKey = auditorKey;
            if (isMulti) primary.selectedKeys = auditorKeysList;
            primary.alternateKey = oldKey;
            primary.reasoning = critiqueText;
            primary.councilOutcome = 'auditor-override';
            primary.engine = `AI Auditor Override (${auditorRaw.provider})`;
          } else {
            primary.councilOutcome = 'split-keep-primary';
            primary.auditorCritique = critiqueText;
          }
        }
      } else {
        primary.councilOutcome = 'auditor-note';
        primary.auditorCritique = aParsed.critique || 'Auditor reviewed answer without alternate option.';
      }
    }
  }

  primary.providerDiagnostics = diagnostics;
  return primary;
}

// 5. Message listener for Shadow CSS and API Proxying
if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'GET_SHADOW_CSS') {
      fetch(chrome.runtime.getURL('hud.shadow.css'))
        .then((r) => r.text())
        .then((css) => sendResponse({ css }))
        .catch((err) => {
          console.error('[StudyPilot Background] Shadow CSS fetch error:', err);
          sendResponse({ css: null });
        });
      return true; // async response
    }

    if (request.action === 'SOLVE_QUESTION_SWARM') {
      const { question, courseContext, config } = request.payload || {};
      executeBackgroundAiSolve(question, courseContext, config)
        .then((result) => {
          sendResponse({ success: !result.failed, result });
        })
        .catch((err) => {
          console.error('[StudyPilot Background] Swarm solve error:', err);
          sendResponse({
            success: false,
            error: err.message || 'Background solve failed',
            result: {
              failed: true,
              selectedKey: null,
              confidence: 0,
              reasoning: err.message || 'Background solve threw unexpected exception.',
              engine: 'AI Cascade Unavailable'
            }
          });
        });
      return true; // async response
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    unmaskKey,
    fetchWithTimeout,
    safeExtractJson,
    extractOptionLetter,
    isMoodleUrl,
    solveWithAcademicHeuristics,
    buildSubjectPrompt,
    executeBackgroundAiSolve,
    GROQ_MODELS,
    CEREBRAS_MODELS,
    FRONTIER_GEMINI_MODELS,
    LITE_GEMINI_MODELS,
    NVIDIA_MODELS
  };
}
