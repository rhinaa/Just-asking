/* -------------------------------------------------------------------------- */
/* Global state                                                               */
/* -------------------------------------------------------------------------- */

const rejectionData = { reasons: [] };
window.rejectionData = rejectionData;

const AUTO_ADVANCE_PAGES = {
  'page-sad-pause': { next: 'page-change', delay: 1800 },
  'page-no-chance': { next: 'page-talking', delay: 1800 },
};

/* -------------------------------------------------------------------------- */
/* Supabase persistence                                                       */
/* -------------------------------------------------------------------------- */

const SUPABASE_PLACEHOLDER_PATTERN =
  /your[-_\s]?(?:supabase[-_\s]?)?(?:url|anon|key)|paste|placeholder|example|xxxx/i;

/**
 * Remove a trailing slash and any /rest/v1 suffix from a Supabase URL.
 * @param {string} rawUrl
 * @returns {string}
 */
function normalizeSupabaseUrl(rawUrl) {
  return String(rawUrl || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/, '');
}

/**
 * Save the selected rejection reasons to Supabase when configured.
 * Fails quietly so a database problem never breaks the page.
 *
 * @param {string[]} reasonsArray
 * @returns {Promise<boolean>} True when Supabase accepted the row.
 */
async function saveRejectionToDB(reasonsArray) {
  const config = window.SUPABASE_CONFIG || {};
  const anonKey = String(config.anonKey || '').trim();
  const baseUrl = normalizeSupabaseUrl(config.url);
  const table = String(config.table || '').trim();
  const reasons = Array.isArray(reasonsArray) ? reasonsArray : [];

  // Skip cleanly when the project has not been configured yet.
  if (
    !anonKey ||
    SUPABASE_PLACEHOLDER_PATTERN.test(anonKey) ||
    !baseUrl ||
    !table ||
    reasons.length === 0
  ) {
    return false;
  }

  try {
    const response = await fetch(`${baseUrl}/rest/v1/${encodeURIComponent(table)}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ reasons: reasons.join(', ') }),
    });

    return response.ok;
  } catch (error) {
    // Network and CORS failures are non-fatal for the question flow.
    return false;
  }
}

window.saveRejectionToDB = saveRejectionToDB;

/* -------------------------------------------------------------------------- */
/* Twemoji rendering                                                          */
/* -------------------------------------------------------------------------- */

const TWEMOJI_OPTIONS = {
  folder: 'svg',
  ext: '.svg',
  // Use jsDelivr-hosted assets so emojis render reliably across devices.
  base: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/',
};

/**
 * Parse emojis in a root element into consistent SVG images.
 * @param {HTMLElement} [root=document.body]
 */
function renderEmojis(root = document.body) {
  if (typeof twemoji === 'undefined' || typeof twemoji.parse !== 'function') {
    return;
  }

  twemoji.parse(root, TWEMOJI_OPTIONS);
}

window.renderEmojis = renderEmojis;
window.addEventListener('load', () => renderEmojis(document.body));

/* -------------------------------------------------------------------------- */
/* View controller                                                            */
/* -------------------------------------------------------------------------- */

const activeTimers = new Set();
const evasiveRegistry = new Set();

/**
 * Register a timeout so showPage() can clear it during navigation.
 * @param {ReturnType<typeof setTimeout>} timerId
 * @returns {ReturnType<typeof setTimeout>}
 */
function registerTimer(timerId) {
  activeTimers.add(timerId);
  return timerId;
}

/**
 * Clear and forget a registered timeout.
 * @param {ReturnType<typeof setTimeout>} timerId
 */
function clearRegisteredTimer(timerId) {
  clearTimeout(timerId);
  activeTimers.delete(timerId);
}

window.registerTimer = registerTimer;
window.clearRegisteredTimer = clearRegisteredTimer;

/**
 * Show a page by id with smooth opacity transitions. Cleans up any active
 * auto-advance timers and restores detached evasive buttons before switching.
 * @param {string} pageId
 * @returns {boolean}
 */
function showPage(pageId) {
  const nextPage = document.getElementById(pageId);

  if (!nextPage || !nextPage.classList.contains('page')) {
    console.warn(`showPage: no page found with id "${pageId}"`);
    return false;
  }

  // Clean up auto-advance timers so stale navigations cannot fire.
  activeTimers.forEach((timerId) => clearTimeout(timerId));
  activeTimers.clear();

  // Restore any evasive buttons detached into document.body.
  evasiveRegistry.forEach((controller) => {
    if (typeof controller.restore === 'function') {
      controller.restore();
    }
  });

  document.querySelectorAll('.page').forEach((page) => {
    const isActive = page === nextPage;
    page.classList.toggle('is-active', isActive);
    page.setAttribute('aria-hidden', String(!isActive));
  });

  // Some heartbreak moments are intentionally brief before the next reveal.
  const autoAdvance = AUTO_ADVANCE_PAGES[pageId];
  if (autoAdvance) {
    const advanceTimer = registerTimer(setTimeout(() => {
      clearRegisteredTimer(advanceTimer);
      showPage(autoAdvance.next);
    }, autoAdvance.delay));
  }

  return true;
}

window.showPage = showPage;

/* -------------------------------------------------------------------------- */
/* Reusable evasive button utility                                            */
/* -------------------------------------------------------------------------- */

const DEFAULT_DODGE_LABELS = ['Nope', 'Try again', 'Not this one', 'Too slow'];
const EVASIVE_MARGIN = 24;
const EVASIVE_COOLDOWN_MS = 90;

/**
 * Attach playful evasive behavior to a button. The button dodges pointer,
 * touch, and keyboard activation attempts while staying inside the viewport
 * and away from a safe button. It is restored to its original DOM position
 * when showPage() navigates away.
 *
 * @param {HTMLButtonElement} btn - The button that should evade interaction.
 * @param {HTMLElement|null} safeBtn - A button/area to avoid overlapping.
 * @param {string[]} [dodgeLabels=DEFAULT_DODGE_LABELS] - Labels cycled on dodge.
 * @returns {{ restore: () => void, destroy: () => void }}
 */
function attachEvasiveBehavior(btn, safeBtn, dodgeLabels = DEFAULT_DODGE_LABELS) {
  if (!(btn instanceof HTMLElement)) {
    console.warn('attachEvasiveBehavior: btn must be an HTMLElement');
    return {
      restore() {},
      destroy() {},
    };
  }

  const labels = Array.isArray(dodgeLabels) && dodgeLabels.length > 0
    ? dodgeLabels
    : DEFAULT_DODGE_LABELS;

  const home = {
    parent: btn.parentElement,
    nextSibling: btn.nextSibling,
  };
  const originalLabel = btn.innerHTML;
  let labelIndex = 0;
  let lastDodgeAt = 0;
  let destroyed = false;

  function isActive() {
    return !destroyed && btn.isConnected;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function getViewportBounds(size, viewportSize) {
    const freeSpace = viewportSize - size;
    if (freeSpace <= EVASIVE_MARGIN * 2) {
      const centered = Math.max(0, freeSpace / 2);
      return { min: centered, max: centered };
    }
    return { min: EVASIVE_MARGIN, max: freeSpace - EVASIVE_MARGIN };
  }

  function rectsOverlap(a, b, padding = 0) {
    return !(
      a.right + padding <= b.left ||
      a.left - padding >= b.right ||
      a.bottom + padding <= b.top ||
      a.top - padding >= b.bottom
    );
  }

  function getRandomPosition() {
    const width = btn.offsetWidth;
    const height = btn.offsetHeight;
    const horizontal = getViewportBounds(width, window.innerWidth);
    const vertical = getViewportBounds(height, window.innerHeight);
    const safeRect = safeBtn instanceof HTMLElement ? safeBtn.getBoundingClientRect() : null;

    let left = horizontal.min;
    let top = vertical.min;

    for (let attempt = 0; attempt < 24; attempt += 1) {
      left = horizontal.min + Math.random() * Math.max(0, horizontal.max - horizontal.min);
      top = vertical.min + Math.random() * Math.max(0, vertical.max - vertical.min);

      if (!safeRect) {
        break;
      }

      const candidate = {
        left,
        top,
        right: left + width,
        bottom: top + height,
      };

      if (!rectsOverlap(candidate, safeRect, 12)) {
        break;
      }
    }

    return { left, top };
  }

  function keepInView() {
    if (!btn.classList.contains('is-evasive')) {
      return;
    }

    const horizontal = getViewportBounds(btn.offsetWidth, window.innerWidth);
    const vertical = getViewportBounds(btn.offsetHeight, window.innerHeight);
    const currentLeft = parseFloat(btn.style.left);
    const currentTop = parseFloat(btn.style.top);
    const left = clamp(Number.isFinite(currentLeft) ? currentLeft : horizontal.min, horizontal.min, horizontal.max);
    const top = clamp(Number.isFinite(currentTop) ? currentTop : vertical.min, vertical.min, vertical.max);

    btn.style.left = `${left}px`;
    btn.style.top = `${top}px`;
  }

  function ensureDetached() {
    if (btn.classList.contains('is-evasive')) {
      return;
    }

    const rect = btn.getBoundingClientRect();
    document.body.appendChild(btn);
    btn.classList.add('is-evasive');
    btn.style.left = `${rect.left}px`;
    btn.style.top = `${rect.top}px`;
    btn.style.width = `${rect.width}px`;
    btn.style.height = `${rect.height}px`;
    // Commit the starting position so the next move transitions smoothly.
    void btn.offsetWidth;
  }

  function dodge(event) {
    if (!isActive()) {
      return;
    }

    if (event && event.type === 'touchstart') {
      event.preventDefault();
    }

    if (event && event.type === 'keydown') {
      const key = event.key;
      const isActivationKey = key === 'Enter' || key === ' ' || key === 'Spacebar';
      if (!isActivationKey) {
        return;
      }
      event.preventDefault();
    }

    const now = Date.now();
    if (now - lastDodgeAt < EVASIVE_COOLDOWN_MS) {
      return;
    }
    lastDodgeAt = now;

    ensureDetached();

    btn.innerHTML = labels[labelIndex % labels.length];
    labelIndex += 1;
    renderEmojis(btn);

    const { left, top } = getRandomPosition();
    btn.style.left = `${left}px`;
    btn.style.top = `${top}px`;
  }

  function handleClick(event) {
    if (!isActive()) {
      return;
    }
    event.preventDefault();
    dodge(event);
  }

  function restore() {
    if (destroyed) {
      return;
    }

    btn.classList.remove('is-evasive');
    btn.style.left = '';
    btn.style.top = '';
    btn.style.width = '';
    btn.style.height = '';
    btn.innerHTML = originalLabel;
    labelIndex = 0;
    lastDodgeAt = 0;

    if (home.parent && btn.parentElement !== home.parent) {
      home.parent.insertBefore(btn, home.nextSibling);
    }

    renderEmojis(btn);
  }

  function handleResize() {
    keepInView();
  }

  btn.addEventListener('mouseover', dodge);
  btn.addEventListener('touchstart', dodge, { passive: false });
  btn.addEventListener('click', handleClick);
  btn.addEventListener('keydown', dodge);
  btn.addEventListener('focus', dodge);
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);

  const controller = {
    restore,
    destroy() {
      if (destroyed) {
        return;
      }
      restore();
      destroyed = true;
      btn.removeEventListener('mouseover', dodge);
      btn.removeEventListener('touchstart', dodge);
      btn.removeEventListener('click', handleClick);
      btn.removeEventListener('keydown', dodge);
      btn.removeEventListener('focus', dodge);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      evasiveRegistry.delete(controller);
    },
  };

  evasiveRegistry.add(controller);
  return controller;
}

window.attachEvasiveBehavior = attachEvasiveBehavior;

/* -------------------------------------------------------------------------- */
/* Page 1: the invitation                                                     */
/* -------------------------------------------------------------------------- */

const yesButton = document.getElementById('yes-button');
const noButton = document.getElementById('no-button');

const YES_DODGE_LABELS = [
  'Are you sure? 🤔',
  'Miss! 💨',
  'Try No instead 👀',
  'Not this one! 🏃‍♂️',
];

attachEvasiveBehavior(yesButton, noButton, YES_DODGE_LABELS);

noButton.addEventListener('click', () => {
  showPage('page-reasons');
});

/* -------------------------------------------------------------------------- */
/* Page 2: reasons                                                            */
/* -------------------------------------------------------------------------- */

const reasonsForm = document.getElementById('reasons-form');
const reasonsError = document.getElementById('reasons-error');
const reasonInputs = Array.from(reasonsForm.querySelectorAll('input[name="reason"]'));
const savedRejectionSignatures = new Set();

reasonsForm.addEventListener('submit', (event) => {
  event.preventDefault();

  const selectedReasons = reasonInputs
    .filter((input) => input.checked)
    .map((input) => input.value);

  if (selectedReasons.length === 0) {
    reasonsError.hidden = false;
    renderEmojis(reasonsError);
    reasonInputs[0].focus();
    return;
  }

  reasonsError.hidden = true;
  rejectionData.reasons = selectedReasons;

  // Navigate first so the database call never delays the sad pause.
  showPage('page-sad-pause');

  const signature = selectedReasons.join('|');
  if (savedRejectionSignatures.has(signature)) {
    return;
  }
  savedRejectionSignatures.add(signature);

  void saveRejectionToDB(rejectionData.reasons)
    .then((saved) => {
      // Allow a later retry if the row never reached the database.
      if (!saved) {
        savedRejectionSignatures.delete(signature);
      }
    })
    .catch(() => {
      savedRejectionSignatures.delete(signature);
    });
});

reasonInputs.forEach((input) => {
  input.addEventListener('change', () => {
    if (reasonInputs.some((item) => item.checked)) {
      reasonsError.hidden = true;
    }
  });
});

/* -------------------------------------------------------------------------- */
/* Page 3: can anything change?                                               */
/* -------------------------------------------------------------------------- */

const changeYesButton = document.getElementById('change-yes-button');
const changeNoButton = document.getElementById('change-no-button');

const CHANGE_DODGE_LABELS = [
  'Are you sure? 🤔',
  'Keep dreaming 💭',
  'Try No instead 👀',
  'Nope! 💨',
];

attachEvasiveBehavior(changeYesButton, changeNoButton, CHANGE_DODGE_LABELS);

changeNoButton.addEventListener('click', () => {
  showPage('page-no-chance');
});

/* -------------------------------------------------------------------------- */
/* Page 4: at least talking?                                                  */
/* -------------------------------------------------------------------------- */

const talkingYesButton = document.getElementById('talking-yes-button');
const talkingNoButton = document.getElementById('talking-no-button');

const TALKING_DODGE_LABELS = [
  'Really? 👀',
  'Too slow! 💨',
  'Click No! 😅',
  'Nice try! 🙈',
];

attachEvasiveBehavior(talkingYesButton, talkingNoButton, TALKING_DODGE_LABELS);

talkingNoButton.addEventListener('click', () => {
  showPage('page-never-met');
});

/* -------------------------------------------------------------------------- */
/* Page 5: never met?                                                         */
/* -------------------------------------------------------------------------- */

const neverMetYesButton = document.getElementById('never-met-yes-button');
const neverMetNoButton = document.getElementById('never-met-no-button');

const NEVER_MET_DODGE_LABELS = [
  'Are you sure? 🤔',
  'Too slow! 💨',
  'Try Yes instead 👀',
  'Nice try! 🙈',
];

attachEvasiveBehavior(neverMetNoButton, neverMetYesButton, NEVER_MET_DODGE_LABELS);

neverMetYesButton.addEventListener('click', () => {
  resetFinalState();
  showPage('page-final');
});

/* -------------------------------------------------------------------------- */
/* Page 6: the final goodbye                                                  */
/* -------------------------------------------------------------------------- */

const finalPrompt = document.getElementById('final-prompt');
const finalReveal = document.getElementById('final-reveal');
const finalReasons = document.getElementById('final-reasons');
const finalYesButton = document.getElementById('final-yes-button');
const finalNoButton = document.getElementById('final-no-button');
const copySummaryButton = document.getElementById('copy-summary');

const FINAL_DODGE_LABELS = [
  'No take-backs! 😜',
  'Miss! 💨',
  'Too late! 😅',
  'Wrong button! 👀',
];

const COPY_SUMMARY_LABEL = 'Copy Summary 📋';
const COPIED_SUMMARY_LABEL = 'Copied! 💔';
const COPY_FAILED_LABEL = 'Copy failed 😢';
let copyFeedbackTimer = null;

const finalNoController = attachEvasiveBehavior(
  finalNoButton,
  finalYesButton,
  FINAL_DODGE_LABELS,
);

function renderFinalReasons() {
  finalReasons.replaceChildren();

  const reasons = rejectionData.reasons.length > 0
    ? rejectionData.reasons
    : ['You never gave me a reason 💔'];

  reasons.forEach((reason) => {
    const item = document.createElement('li');
    item.textContent = reason;
    finalReasons.appendChild(item);
  });

  renderEmojis(finalReasons);
}

function getFinalSummaryText() {
  const reasons = rejectionData.reasons.length > 0
    ? rejectionData.reasons.map((reason) => `• ${reason}`).join('\n')
    : '• No reasons given 💔';

  return [
    'The final goodbye 💔',
    '',
    'So I better move out of your life forever... 🚶‍♂️💔',
    '',
    'Your reasons:',
    reasons,
    '',
    'Goodbye forever... take care of yourself. 🚶‍♂️💔',
  ].join('\n');
}

/** Fallback for browsers or contexts without the async Clipboard API. */
function copyWithTextarea(text) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-1000px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  let copied = false;

  try {
    copied = document.execCommand('copy');
  } catch (error) {
    copied = false;
  }

  textarea.remove();
  return copied;
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (error) {
      // Fall through to the older copy path when permission is denied.
    }
  }

  return copyWithTextarea(text);
}

function resetFinalState() {
  if (copyFeedbackTimer !== null) {
    clearRegisteredTimer(copyFeedbackTimer);
    copyFeedbackTimer = null;
  }

  finalNoController.restore();
  copySummaryButton.textContent = COPY_SUMMARY_LABEL;
  finalPrompt.hidden = false;
  finalReveal.hidden = true;
  renderEmojis(finalPrompt);
  renderEmojis(copySummaryButton);
}

function revealFinalSummary() {
  finalNoController.restore();
  finalPrompt.hidden = true;
  renderFinalReasons();
  finalReveal.hidden = false;
  renderEmojis(finalReveal);
}

finalYesButton.addEventListener('click', revealFinalSummary);

copySummaryButton.addEventListener('click', async () => {
  const copied = await copyText(getFinalSummaryText());

  if (copyFeedbackTimer !== null) {
    clearRegisteredTimer(copyFeedbackTimer);
  }

  copySummaryButton.textContent = copied
    ? COPIED_SUMMARY_LABEL
    : COPY_FAILED_LABEL;
  renderEmojis(copySummaryButton);

  copyFeedbackTimer = registerTimer(setTimeout(() => {
    clearRegisteredTimer(copyFeedbackTimer);
    copyFeedbackTimer = null;
    copySummaryButton.textContent = COPY_SUMMARY_LABEL;
    renderEmojis(copySummaryButton);
  }, 2200));
});


