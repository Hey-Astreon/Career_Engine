/**
 * Stride StudyPilot Popup Logic
 */

document.addEventListener('DOMContentLoaded', () => {
  const speedInputs = document.querySelectorAll('input[name="speed-mode"]');
  const toggleAutoSubmit = document.getElementById('toggle-auto-submit');
  const toggleAutoAdvance = document.getElementById('toggle-auto-advance');
  const inputGroq = document.getElementById('input-groq-key');
  const inputGemini = document.getElementById('input-gemini-key');
  const inputCerebras = document.getElementById('input-cerebras-key');
  const btnLaunch = document.getElementById('btn-launch-hud');
  const btnSave = document.getElementById('btn-save');
  const statusEl = document.getElementById('save-status');
  const booksStatusEl = document.getElementById('sp-books-status');

  // 0. Display bundled Semester-III Textbook Library status
  if (booksStatusEl && typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
    chrome.runtime.sendMessage({ action: 'GET_TEXTBOOK_STATUS' }, (res) => {
      if (chrome.runtime.lastError || !res || !res.available || !Array.isArray(res.books) || res.books.length === 0) {
        booksStatusEl.textContent = '📚 No bundled textbooks found (live RAG fallback active).';
        return;
      }
      const totalPages = res.books.reduce((sum, b) => sum + (b.pageCount || 0), 0);
      const codes = res.books.map((b) => b.code).join(', ');
      booksStatusEl.textContent = `📚 ${res.books.length} Semester-III Books Ready (${totalPages}p): ${codes}`;
    });
  }

  // 1. Load preferences
  chrome.storage.sync.get(
    ['sp_speed_mode', 'sp_auto_submit', 'sp_auto_advance', 'sp_groq_key', 'sp_gemini_key', 'sp_cerebras_key'],
    (res) => {
      const mode = (res && res.sp_speed_mode) || 'humanized';
      speedInputs.forEach((r) => {
        if (r.value === mode) r.checked = true;
      });

      if (toggleAutoSubmit) toggleAutoSubmit.checked = (res && typeof res.sp_auto_submit !== 'undefined') ? res.sp_auto_submit === true : true;
      if (toggleAutoAdvance) toggleAutoAdvance.checked = (res && typeof res.sp_auto_advance !== 'undefined') ? res.sp_auto_advance === true : true;
      if (inputGroq && res && res.sp_groq_key) inputGroq.value = res.sp_groq_key;
      if (inputGemini && res && res.sp_gemini_key) inputGemini.value = res.sp_gemini_key;
      if (inputCerebras && res && res.sp_cerebras_key) inputCerebras.value = res.sp_cerebras_key;
    }
  );

  // 2. Launch HUD directly into active tab
  if (btnLaunch) {
    btnLaunch.onclick = async () => {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab && activeTab.id) {
        chrome.tabs.sendMessage(activeTab.id, { action: 'SHOW_HUD', forceOpen: true }, (res) => {
          if (chrome.runtime.lastError || !res) {
            // Fallback: programmatic injection if page was opened before extension reload
            if (chrome.scripting && chrome.scripting.executeScript) {
              chrome.scripting.executeScript({
                target: { tabId: activeTab.id },
                files: [
                  'knowledge/retriever.js',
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
                if (chrome.scripting.insertCSS) {
                  chrome.scripting.insertCSS({ target: { tabId: activeTab.id }, files: ['hud.css'] }).catch(() => {});
                }
                setTimeout(() => {
                  chrome.tabs.sendMessage(activeTab.id, { action: 'SHOW_HUD', forceOpen: true }).catch(() => {});
                  window.close();
                }, 200);
              }).catch(() => {
                window.close();
              });
            } else {
              window.close();
            }
          } else {
            window.close();
          }
        });
      }
    };
  }

  // 3. Save preferences
  if (btnSave) {
    btnSave.onclick = () => {
      let selectedSpeed = 'humanized';
      speedInputs.forEach((r) => {
        if (r.checked) selectedSpeed = r.value;
      });

      const payload = {
        sp_speed_mode: selectedSpeed,
        sp_auto_submit: toggleAutoSubmit ? toggleAutoSubmit.checked : false,
        sp_auto_advance: toggleAutoAdvance ? toggleAutoAdvance.checked : false,
        sp_groq_key: inputGroq ? inputGroq.value.trim() : '',
        sp_gemini_key: inputGemini ? inputGemini.value.trim() : '',
        sp_cerebras_key: inputCerebras ? inputCerebras.value.trim() : ''
      };

      chrome.storage.sync.set(payload, () => {
        if (statusEl) {
          statusEl.textContent = 'Preferences saved successfully!';
          setTimeout(() => {
            statusEl.textContent = '';
          }, 2000);
        }
      });
    };
  }
});
