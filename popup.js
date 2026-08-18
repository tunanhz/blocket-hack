// popup.js v3
const $  = id => document.getElementById(id);
const statusDot  = $('statusDot');
const statusText = $('statusText');
const emptyState = $('emptyState');
const answersSection = $('answersSection');
const currentQuestion = $('currentQuestion');
const currentAnswers  = $('currentAnswers');
const questionsList   = $('questionsList');
const questionCount   = $('questionCount');
const btnRefresh = $('btnRefresh');
const btnClear   = $('btnClear');

function setStatus(type, text) {
  statusText.textContent = text;
  statusDot.className = 'status-dot';
  if (type === 'active')  statusDot.classList.add('active');
  if (type === 'error')   statusDot.classList.add('error');
}

function esc(s) {
  return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function trunc(s,n) { s=String(s||''); return s.length>n?s.slice(0,n)+'…':s; }

function displayAnswers(answers) {
  if (!answers?.length) return;
  emptyState.style.display = 'none';
  answersSection.classList.add('visible');

  const q0 = answers[0] || {};
  currentQuestion.textContent = q0.question || '...';
  currentAnswers.innerHTML = (q0.correctAnswers || [])
    .map(a => `<span class="answer-chip">⭐ ${esc(a)}</span>`).join('');

  questionCount.textContent = `${answers.length} câu`;
  questionsList.innerHTML = answers.slice(0, 30).map((q, i) => {
    const c = (q.correctAnswers || []).join(' / ');
    return `
      <div class="q-row ${i===0?'highlight':''}">
        <div class="q-index">${i+1}</div>
        <div class="q-info">
          <div class="q-question-text">${esc(trunc(q.question,45))}</div>
          <div class="q-correct">⭐ ${esc(c||'?')}</div>
        </div>
      </div>`;
  }).join('');
}

async function init() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab?.url?.includes('blooket.com')) {
    setStatus('warning', 'Hãy mở blooket.com!');
    return;
  }
  setStatus('searching', 'Đang tìm dữ liệu game...');
  chrome.storage.local.get(['answers','timestamp'], res => {
    if (res.answers?.length && Date.now() - (res.timestamp||0) < 30*60*1000) {
      displayAnswers(res.answers);
      setStatus('active', `✅ ${res.answers.length} câu hỏi`);
    } else {
      triggerScan(tab.id);
    }
  });
}

async function triggerScan(tabId) {
  setStatus('searching', 'Đang quét...');
  try {
    if (!tabId) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tabs[0]?.id;
    }
    if (!tabId) return;

    await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        if (window.__blooketHelper) window.__blooketHelper.rescan();
      }
    });

    // Poll 3 lần
    [600, 1800, 4000].forEach(t => {
      setTimeout(() => {
        chrome.storage.local.get(['answers'], res => {
          if (res.answers?.length) {
            displayAnswers(res.answers);
            setStatus('active', `⭐ Tìm thấy ${res.answers.length} câu!`);
          }
        });
      }, t);
    });

    setTimeout(() => {
      chrome.storage.local.get(['answers'], res => {
        if (!res.answers?.length) setStatus('waiting', '⚠️ Chưa thấy — thử tải lại trang game');
      });
    }, 5000);

  } catch(e) {
    setStatus('error', 'Lỗi: ' + e.message);
  }
}

chrome.runtime.onMessage.addListener(msg => {
  if (msg.type === 'ANSWERS_UPDATED' && msg.data) {
    displayAnswers(msg.data);
    setStatus('active', `⭐ ${msg.data.length} câu hỏi`);
  }
});

btnRefresh.addEventListener('click', async () => {
  btnRefresh.textContent = '⏳ Đang quét...';
  btnRefresh.disabled = true;
  await triggerScan();
  setTimeout(() => { btnRefresh.textContent = '🔄 Làm mới'; btnRefresh.disabled = false; }, 2500);
});

btnClear.addEventListener('click', () => {
  chrome.storage.local.remove(['answers','timestamp']);
  answersSection.classList.remove('visible');
  emptyState.style.display = '';
  setStatus('waiting', 'Đã xóa');
});

init();
