// injected.js v3 - Universal Blooket Answer Scanner
// Hỗ trợ: Gold Quest, Tower Defense, Cafe, Racing, Battle Royale, Fishing, Factory, Crypto, Blook Rush, ...

(function () {
  'use strict';

  /* ─────────────────────────────────────────────────────────────
     STATE
  ───────────────────────────────────────────────────────────── */
  let lastHash = '';
  let foundAnswers = [];
  let scanTimer = null;
  let highlightTimer = null;
  let autoClickEnabled = false;
  let lastAutoClickedQuestionHash = '';

  window.addEventListener('BLOOKET_TOGGLE_AUTOCLICK', e => {
    autoClickEnabled = !!e.detail?.enabled;
    console.log('%c[Blooket 🤖] Cập nhật trạng thái Auto Click:', 'color:#ffd32a;font-weight:bold;', autoClickEnabled);
  });

  // Yêu cầu trạng thái Auto Click hiện tại từ content.js (Bắt tay ban đầu)
  window.dispatchEvent(new CustomEvent('BLOOKET_REQUEST_AUTOCLICK'));

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 1: INTERCEPT MẠNG – bắt mọi request có câu hỏi
  ───────────────────────────────────────────────────────────── */

  (function hookNetwork() {
    // --- Fetch ---
    const _fetch = window.fetch;
    window.fetch = async function (...args) {
      const res = await _fetch.apply(this, args);
      try {
        res.clone().json().then(d => tryExtract(d)).catch(() => {});
      } catch (_) {}
      return res;
    };

    // --- XHR ---
    const _XHR = window.XMLHttpRequest;
    function HookedXHR() {
      const x = new _XHR();
      const _open = x.open.bind(x);
      x.open = function (m, u, ...r) {
        x.addEventListener('load', () => {
          try { tryExtract(JSON.parse(x.responseText)); } catch (_) {}
        });
        return _open(m, u, ...r);
      };
      return x;
    }
    HookedXHR.prototype = _XHR.prototype;
    window.XMLHttpRequest = HookedXHR;

    // --- WebSocket (Blooket dùng để sync game real-time) ---
    try {
      const _WS = window.WebSocket;
      window.WebSocket = function (...args) {
        const ws = new _WS(...args);
        ws.addEventListener('message', e => {
          try {
            if (typeof e.data === 'string') tryExtract(JSON.parse(e.data));
          } catch (_) {}
        });
        return ws;
      };
      window.WebSocket.prototype = _WS.prototype;
      window.WebSocket.CONNECTING = _WS.CONNECTING;
      window.WebSocket.OPEN = _WS.OPEN;
      window.WebSocket.CLOSING = _WS.CLOSING;
      window.WebSocket.CLOSED = _WS.CLOSED;
    } catch (_) {}
  })();

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 2: REACT FIBER – duyệt TOÀN BỘ không giới hạn
  ───────────────────────────────────────────────────────────── */

  function getFiberKey() {
    for (const el of document.querySelectorAll('[id]')) {
      const k = Object.keys(el).find(k =>
        k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance')
      );
      if (k) return { key: k, el };
    }
    // Fallback: body
    const k = Object.keys(document.body || {}).find(k =>
      k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance')
    );
    return k ? { key: k, el: document.body } : null;
  }

  function deepScanFiber() {
    const info = getFiberKey();
    if (!info) return null;

    // Lấy root fiber thực sự
    let root = info.el[info.key];
    // Đi lên return chain để lấy root
    while (root && root.return) root = root.return;

    const visited = new WeakSet();
    const results = [];

    function dfs(node) {
      if (!node || visited.has(node)) return;
      visited.add(node);

      // Kiểm tra hook chain
      let hook = node.memoizedState;
      while (hook) {
        extractFromValue(hook.memoizedState, results);
        hook = hook.next;
      }

      // Class component state
      if (node.stateNode && node.stateNode.state) {
        extractFromValue(node.stateNode.state, results);
      }

      // Props
      if (node.memoizedProps) {
        extractFromValue(node.memoizedProps, results);
      }

      dfs(node.child);
      dfs(node.sibling);
    }

    dfs(root);

    // Chọn result tốt nhất (nhiều câu nhất)
    if (results.length === 0) return null;
    results.sort((a, b) => b.length - a.length);
    return results[0];
  }

  function extractFromValue(val, results) {
    if (!val || typeof val !== 'object') return;
    try {
      // Tìm questions trực tiếp
      const qs = findQuestionsDeep(val, 8);
      if (qs && qs.length > 0) results.push(qs);
    } catch (_) {}
  }

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 3: TÌM QUESTIONS TRONG BẤT KỲ OBJECT NÀO
  ───────────────────────────────────────────────────────────── */

  const QUESTION_KEYS = new Set([
    'questions', 'questionSet', 'qs', 'set', 'questionsList',
    'questionData', 'gameQuestions', 'setData', 'questionArray',
    'data', 'items', 'list', 'cards'
  ]);

  function findQuestionsDeep(obj, depth, _seen = new WeakSet()) {
    if (!obj || typeof obj !== 'object' || depth <= 0) return null;
    if (_seen.has(obj)) return null;
    _seen.add(obj);

    // Direct array check
    if (Array.isArray(obj)) {
      if (isQuestionArray(obj)) return normalizeQuestions(obj);
      // Search inside array elements
      for (const item of obj) {
        const r = findQuestionsDeep(item, depth - 1, _seen);
        if (r) return r;
      }
      return null;
    }

    // Priority keys first
    for (const key of QUESTION_KEYS) {
      if (obj[key] !== undefined) {
        const v = obj[key];
        if (Array.isArray(v) && isQuestionArray(v)) return normalizeQuestions(v);
        const r = findQuestionsDeep(v, depth - 1, _seen);
        if (r) return r;
      }
    }

    // All keys
    for (const key of Object.keys(obj)) {
      if (key.startsWith('__') || key === 'children' || key === 'refs' ||
          key === 'style' || key === 'classList') continue;
      try {
        const v = obj[key];
        if (!v || typeof v !== 'object') continue;
        if (Array.isArray(v) && isQuestionArray(v)) return normalizeQuestions(v);
        const r = findQuestionsDeep(v, depth - 1, _seen);
        if (r) return r;
      } catch (_) {}
    }

    return null;
  }

  function isQuestionArray(arr) {
    if (!Array.isArray(arr) || arr.length < 1) return false;
    // Kiểm tra 1-3 phần tử đầu
    return arr.slice(0, Math.min(3, arr.length)).some(item => {
      if (!item || typeof item !== 'object') return false;
      const hasQ = 'question' in item || 'text' in item || 'q' in item ||
                   'questionText' in item || 'prompt' in item || 'word' in item ||
                   'term' in item;
      const hasA = 'correctAnswers' in item || 'correct' in item ||
                   'answer' in item || 'correctAnswer' in item ||
                   'definition' in item;
      return hasQ && hasA;
    });
  }

  function normalizeQuestions(arr) {
    return arr.map(q => ({
      question: q.question || q.text || q.q || q.questionText || q.prompt ||
                q.word || q.term || 'N/A',
      correctAnswers: extractCorrect(q),
      allAnswers: extractAllAnswers(q),
      image: q.image || q.img || null,
      type: q.type || 'multiple-choice'
    })).filter(q => q.correctAnswers.length > 0);
  }

  function extractCorrect(q) {
    const clean = v => {
      if (Array.isArray(v)) return v.map(String).filter(Boolean);
      if (v !== null && v !== undefined && v !== '') return [String(v)];
      return [];
    };
    if (q.correctAnswers !== undefined) return clean(q.correctAnswers);
    if (q.correctAnswer !== undefined) return clean(q.correctAnswer);
    if (q.correct !== undefined) {
      if (Array.isArray(q.correct)) return q.correct.map(String);
      if (typeof q.correct === 'boolean') {/* skip */} else return clean(q.correct);
    }
    if (q.answer !== undefined) return clean(q.answer);
    if (q.definition !== undefined) return clean(q.definition);

    // answers array có trường correct/isCorrect
    if (Array.isArray(q.answers)) {
      const corrects = q.answers.filter(a =>
        a && typeof a === 'object' && (a.correct === true || a.isCorrect === true)
      ).map(a => String(a.text || a.body || a.answer || a.value || ''));
      if (corrects.length > 0) return corrects;

      // correctIndex
      if (typeof q.correctIndex === 'number' && q.answers[q.correctIndex] !== undefined) {
        const a = q.answers[q.correctIndex];
        return [String(typeof a === 'object' ? (a.text || a.body || '') : a)];
      }
    }
    return [];
  }

  function extractAllAnswers(q) {
    if (Array.isArray(q.answers)) {
      return q.answers.map(a => typeof a === 'object' ? (a.text || a.body || String(a)) : String(a));
    }
    if (Array.isArray(q.choices)) return q.choices.map(String);
    if (Array.isArray(q.options)) return q.options.map(String);
    return [];
  }

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 4: WINDOW GLOBALS SCAN
  ───────────────────────────────────────────────────────────── */

  function scanWindowGlobals() {
    const skip = new Set([
      'window', 'document', 'navigator', 'history', 'location', 'console',
      'performance', 'crypto', 'screen', 'fetch', 'XMLHttpRequest', 'WebSocket',
      'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'serviceWorker',
      '__blooketHelper', 'blooketDebug'
    ]);

    const candidates = [];

    for (const key of Object.keys(window)) {
      if (skip.has(key) || key.startsWith('webkit') || key.startsWith('on')) continue;
      try {
        const val = window[key];
        if (!val || typeof val !== 'object') continue;
        const r = findQuestionsDeep(val, 6);
        if (r && r.length > 0) candidates.push(r);
      } catch (_) {}
    }

    // Next.js
    try {
      const nd = window.__NEXT_DATA__?.props;
      if (nd) {
        const r = findQuestionsDeep(nd, 7);
        if (r && r.length > 0) candidates.push(r);
      }
    } catch (_) {}

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.length - a.length);
    return candidates[0];
  }

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 5: TRY EXTRACT từ bất kỳ data nào (network)
  ───────────────────────────────────────────────────────────── */

  function tryExtract(data) {
    if (!data) return;
    const r = findQuestionsDeep(data, 8);
    if (r && r.length > 0) dispatchAnswers(r);
  }

  /* ─────────────────────────────────────────────────────────────
     BƯỚC 6: GẮN ⭐ NHỎ Ở GÓC Ô ĐÁP ÁN ĐÚNG
     Đọc câu hỏi trên màn hình → tìm đáp án → gắn ⭐
  ───────────────────────────────────────────────────────────── */

  function injectHighlightCSS() {
    if (document.getElementById('bah-highlight-css')) return;
    const s = document.createElement('style');
    s.id = 'bah-highlight-css';
    s.textContent = `
      .bah-star-badge {
        position: absolute !important;
        top: 6px !important;
        right: 8px !important;
        font-size: 16px !important;
        z-index: 99999 !important;
        pointer-events: none !important;
        line-height: 1 !important;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.5));
        animation: bahStarPop 0.22s cubic-bezier(0.175, 0.885, 0.32, 1.275);
      }
      @keyframes bahStarPop {
        0% { transform: scale(0); opacity: 0; }
        100% { transform: scale(1); opacity: 1; }
      }
    `;
    document.head.appendChild(s);
  }

  function clearHighlights() {
    document.querySelectorAll('.bah-star-badge').forEach(el => el.remove());
  }

  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

  // So khớp từ thông minh (tránh khớp sai các từ quá ngắn hoặc khớp sai cụm từ)
  function isMatch(text1, text2) {
    const t1 = norm(text1);
    const t2 = norm(text2);
    if (t1.length === 0 || t2.length === 0) return false;

    if (t1 === t2) return true;

    // Nếu một trong hai chuỗi quá ngắn (<= 3 ký tự), yêu cầu khớp chính xác tuyệt đối
    if (t1.length <= 3 || t2.length <= 3) {
      return t1 === t2;
    }

    // Khớp từ hoàn chỉnh để tránh khớp sai (ví dụ "red" khớp với "reduced" hoặc "1" khớp với "10")
    const escapeRegexp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      const regex1 = new RegExp('\\b' + escapeRegexp(t1) + '\\b');
      const regex2 = new RegExp('\\b' + escapeRegexp(t2) + '\\b');
      return regex1.test(t2) || regex2.test(t1);
    } catch (_) {
      // Fallback nếu có ký tự đặc biệt gây lỗi Regex
      return t1.includes(t2) || t2.includes(t1);
    }
  }

  // 1. Lấy text câu hỏi hiển thị trên màn hình (truy vấn nhanh, tránh giật lag)
  function getScreenQuestionText() {
    // Ưu tiên tìm các class chứa câu hỏi
    const qEls = document.querySelectorAll('[class*="question" i], [class*="prompt" i], [id*="question" i]');
    for (const el of qEls) {
      if (el.closest('#bah-overlay')) continue;
      const txt = (el.innerText || '').trim();
      if (txt.length > 3 && txt.length < 500) {
        return txt;
      }
    }

    // Fallback: Tìm thẻ có font lớn ở nửa trên màn hình
    const all = document.querySelectorAll('div, span, h1, h2, h3');
    const screenHeight = window.innerHeight;
    for (const el of all) {
      if (el.closest('#bah-overlay')) continue;
      if (el.children.length > 2) continue; // Chỉ xem các lá gần cuối
      
      const rect = el.getBoundingClientRect();
      if (rect.top > 0 && rect.top < screenHeight * 0.6) {
        const style = window.getComputedStyle(el);
        const fontSize = parseFloat(style.fontSize);
        if (fontSize >= 20) {
          const txt = (el.innerText || '').trim();
          if (txt.length > 3 && txt.length < 500) {
            return txt;
          }
        }
      }
    }
    return null;
  }

  // 2. Tìm câu hỏi trong React Fiber (Chính xác 100% khi game đang chạy)
  function scanActiveFiberForCurrentQuestion() {
    const info = getFiberKey();
    if (!info) return null;
    
    let root = info.el[info.key];
    while (root && root.return) root = root.return;
    
    const visited = new WeakSet();
    let found = null;
    
    function checkObj(obj) {
      if (!obj || typeof obj !== 'object') return false;
      const qText = obj.question || obj.questionText || obj.q || obj.text;
      if (typeof qText !== 'string' || qText.length < 2) return false;
      
      const hasCorrect = 'correctAnswers' in obj || 'correctAnswer' in obj || 'correct' in obj || 'answer' in obj;
      const hasAnswers = Array.isArray(obj.answers || obj.choices || obj.options);
      
      if (hasCorrect || hasAnswers) {
        const normalized = {
          question: qText,
          correctAnswers: extractCorrect(obj),
          allAnswers: extractAllAnswers(obj)
        };
        if (normalized.correctAnswers.length > 0) {
          found = normalized;
          return true;
        }
      }
      return false;
    }

    function dfs(node) {
      if (!node || visited.has(node) || found) return;
      visited.add(node);

      let hook = node.memoizedState;
      while (hook) {
        if (hook.memoizedState && typeof hook.memoizedState === 'object') {
          if (checkObj(hook.memoizedState)) return;
          if (checkObj(hook.memoizedState.question)) return;
          if (checkObj(hook.memoizedState.currentQuestion)) return;
        }
        hook = hook.next;
      }

      if (node.stateNode && node.stateNode.state) {
        const state = node.stateNode.state;
        if (checkObj(state)) return;
        if (checkObj(state.question)) return;
        if (checkObj(state.currentQuestion)) return;
      }

      if (node.memoizedProps) {
        const props = node.memoizedProps;
        if (checkObj(props)) return;
        if (checkObj(props.question)) return;
        if (checkObj(props.currentQuestion)) return;
        if (props.client && checkObj(props.client.question)) return;
      }

      dfs(node.child);
      dfs(node.sibling);
    }

    dfs(root);
    return found;
  }

  // 3. Khớp câu hỏi active hiện tại
  function findCurrentCorrectAnswers() {
    // A. Đọc câu hỏi trên màn hình
    const screenQ = getScreenQuestionText();
    const screenQNorm = screenQ ? norm(screenQ) : '';

    // B. Quét React Fiber để tìm câu hỏi active trong bộ nhớ
    const fiberQ = scanActiveFiberForCurrentQuestion();
    
    // Nếu Fiber tìm được câu hỏi active và trùng khớp với màn hình
    if (fiberQ) {
      const fiberQNorm = norm(fiberQ.question);
      if (!screenQ || screenQNorm.includes(fiberQNorm) || fiberQNorm.includes(screenQNorm)) {
        notifyActiveQuestion(fiberQ);
        return fiberQ;
      }
    }

    if (!screenQ) return null;

    // C. Khớp câu hỏi trên màn hình với ngân hàng câu hỏi đã quét (foundAnswers)
    let bestMatch = null;
    let bestScore = 0;

    for (const q of foundAnswers) {
      const qText = norm(q.question);
      if (qText.length < 2) continue;

      if (screenQNorm.includes(qText) || qText.includes(screenQNorm)) {
        const score = qText.length;
        if (score > bestScore) {
          bestScore = score;
          bestMatch = q;
        }
      }
    }

    if (bestMatch) {
      notifyActiveQuestion(bestMatch);
      return bestMatch;
    }

    // D. Nếu vẫn không thấy, sử dụng kết quả Fiber như là giải pháp cứu cánh cuối cùng
    if (fiberQ) {
      notifyActiveQuestion(fiberQ);
      return fiberQ;
    }

    return null;
  }

  function notifyActiveQuestion(q) {
    if (!q) return;
    const qHash = q.question + '|' + q.correctAnswers.join(',');
    if (window.__lastActiveHash === qHash) return;
    window.__lastActiveHash = qHash;
    
    window.dispatchEvent(new CustomEvent('BLOOKET_ACTIVE_QUESTION', {
      detail: q, bubbles: false, cancelable: false
    }));
  }

  // 4. Tìm các ứng cử viên nút đáp án trên màn hình
  function findAnswerButtonCandidates() {
    const list = [];
    const all = document.querySelectorAll('div, button, label, a');
    const screenWidth = window.innerWidth;
    const screenHeight = window.innerHeight;

    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el.closest('#bah-overlay')) continue;
      if (el.querySelector('.bah-star-badge')) continue;

      const rect = el.getBoundingClientRect();
      // Ô đáp án phải có kích thước hợp lý, loại bỏ container lớn
      if (rect.width < 50 || rect.width > 650) continue;
      if (rect.height < 20 || rect.height > 350) continue;
      
      // Phải nằm hoàn toàn trên màn hình hiển thị
      if (rect.top < 0 || rect.top > screenHeight || rect.left < 0 || rect.right > screenWidth + 10) continue;

      // Phải có chữ hoặc chứa ảnh
      const hasText = (el.innerText || '').trim().length > 0;
      const hasImg = el.querySelector('img') !== null;
      if (!hasText && !hasImg) continue;

      list.push(el);
    }
    return list;
  }

  // 5. Kiểm tra element có khớp với đáp án đúng không (Bao gồm chữ, React props, và ảnh)
  function doesElementMatchCorrectAnswer(el, correctAnswers) {
    if (!correctAnswers || correctAnswers.length === 0) return false;

    // A. So khớp chữ trực tiếp
    const fullText = el.innerText || '';
    if (fullText.trim().length > 0) {
      if (correctAnswers.some(c => isMatch(fullText, c))) {
        return true;
      }
    }

    // B. Kiểm tra React Fiber props (Vô cùng mạnh mẽ cho Katex toán học, text bị bao bọc phức tạp)
    const info = getFiberKey();
    if (info && el[info.key]) {
      let node = el[info.key];
      // Đi lên tối đa 4 cấp cha để kiểm tra props
      for (let depth = 0; depth < 4 && node; depth++) {
        if (node.memoizedProps) {
          const props = node.memoizedProps;
          const candidates = [
            props.value, props.text, props.answer, props.choice, props.option,
            props.displayText, props.label, props.children
          ];

          for (const cand of candidates) {
            if (!cand) continue;
            if (typeof cand === 'string' || typeof cand === 'number' || typeof cand === 'object') {
              let val = '';
              if (typeof cand === 'object') {
                val = cand.text || cand.value || cand.answer || cand.body || '';
              } else {
                val = String(cand);
              }
              if (val && correctAnswers.some(c => isMatch(val, c))) {
                return true;
              }
            }
          }
        }
        node = node.return;
      }
    }

    // C. So khớp hình ảnh (nếu đáp án là ảnh)
    const img = el.querySelector('img');
    if (img && img.src) {
      const src = img.src.toLowerCase();
      if (correctAnswers.some(c => c && (src.includes(c.toLowerCase()) || c.toLowerCase().includes(src)))) {
        return true;
      }
    }

    return false;
  }

  // Tự động tích (Auto Click) với độ trễ ngẫu nhiên mô phỏng hành vi người thật
  function triggerAutoClick(el) {
    const activeQ = findCurrentCorrectAnswers();
    if (!activeQ) return;

    const qHash = activeQ.question + '|' + activeQ.correctAnswers.join(',');
    if (lastAutoClickedQuestionHash === qHash) return; // Đã tự động tích câu này rồi!

    lastAutoClickedQuestionHash = qHash;

    // Độ trễ mô phỏng người thật: 550ms đến 1100ms (tránh bị hệ thống quét chặn)
    const delay = 550 + Math.random() * 550;

    setTimeout(() => {
      if (document.body.contains(el)) {
        el.click();
        console.log('%c[Blooket 🤖] Đã tự động chọn đáp án thành công!', 'color:#1dd1a1;font-weight:bold;');
      }
    }, delay);
  }

  // 6. Gắn ⭐ lên ô đáp án đúng
  function highlightOnScreen() {
    injectHighlightCSS();

    const matched = findCurrentCorrectAnswers();
    if (!matched) {
      clearHighlights();
      return 0;
    }

    const correctAnswers = matched.correctAnswers;
    if (!correctAnswers || correctAnswers.length === 0) {
      clearHighlights();
      return 0;
    }

    const candidates = findAnswerButtonCandidates();
    let highlightedElements = [];

    // Tìm tất cả các element khớp với đáp án đúng
    for (const el of candidates) {
      if (doesElementMatchCorrectAnswer(el, correctAnswers)) {
        highlightedElements.push(el);
      }
    }

    // Xóa bớt các phần tử cha nếu phần tử con cũng được highlight (tránh trùng lặp)
    const finalElements = highlightedElements.filter(el => {
      // Nếu có bất kỳ element nào khác trong danh sách là con của el, loại bỏ el
      return !highlightedElements.some(other => other !== el && el.contains(other));
    });

    // Xóa các badge cũ không nằm trong danh sách finalElements
    document.querySelectorAll('.bah-star-badge').forEach(star => {
      const parent = star.parentElement;
      if (!parent || !finalElements.includes(parent)) {
        star.remove();
      }
    });

    // Thêm ⭐ vào các element được chọn và tự động tích
    let count = 0;
    for (const el of finalElements) {
      if (autoClickEnabled) {
        triggerAutoClick(el);
      }

      if (el.querySelector('.bah-star-badge')) {
        count++;
        continue; // Đã có rồi
      }

      if (!el.style.position || el.style.position === 'static') {
        el.style.position = 'relative';
      }

      const star = document.createElement('span');
      star.className = 'bah-star-badge';
      star.textContent = '⭐';
      el.appendChild(star);
      count++;
    }

    return count;
  }

  function getDirectText(el) {
    let text = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    }
    return text.trim();
  }

  /* ─────────────────────────────────────────────────────────────
     MAIN SCAN & DISPATCH
  ───────────────────────────────────────────────────────────── */

  function dispatchAnswers(questions) {
    if (!questions || questions.length === 0) return;
    const hash = questions.slice(0, 5).map(q => q.question + q.correctAnswers[0]).join('|');
    if (hash === lastHash) return;
    lastHash = hash;
    foundAnswers = questions;

    window.dispatchEvent(new CustomEvent('BLOOKET_ANSWERS', {
      detail: questions, bubbles: false, cancelable: false
    }));

    // Highlight ngay
    setTimeout(highlightOnScreen, 100);
    setTimeout(highlightOnScreen, 500);

    console.log(
      '%c[Blooket ✅] Tìm thấy ' + questions.length + ' câu hỏi',
      'color:#1dd1a1;font-weight:bold;font-size:14px;'
    );
  }

  function runFullScan() {
    let result = null;
    try { result = deepScanFiber(); } catch (_) {}
    if (!result || result.length === 0) {
      try { result = scanWindowGlobals(); } catch (_) {}
    }
    if (result && result.length > 0) {
      dispatchAnswers(result);
    }
    // Luôn thử highlight lại (câu hỏi có thể đã đổi)
    highlightOnScreen();
  }

  // Mutation observer — khi DOM thay đổi = câu hỏi mới
  function startMutationObserver() {
    let debounceTimer = null;
    const observer = new MutationObserver((mutations) => {
      // Kiểm tra xem tất cả các thay đổi có phải do extension tự gây ra không (thêm/bớt thẻ ⭐)
      let isSelfTriggered = true;
      for (const m of mutations) {
        const nodes = [...m.addedNodes, ...m.removedNodes];
        for (const node of nodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (!node.classList.contains('bah-star-badge') && !node.querySelector('.bah-star-badge')) {
              isSelfTriggered = false;
              break;
            }
          } else {
            isSelfTriggered = false;
            break;
          }
        }
        if (!isSelfTriggered) break;
      }

      if (isSelfTriggered) return; // Bỏ qua nếu chỉ là các thẻ ⭐ tự thay đổi để tránh vòng lặp vô hạn

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        highlightOnScreen();
        // Nếu chưa có answers, thử scan lại
        if (foundAnswers.length === 0) runFullScan();
      }, 250);
    });

    observer.observe(document.body || document.documentElement, {
      childList: true, subtree: true
    });
  }

  function startPolling() {
    setTimeout(runFullScan, 300);
    setTimeout(runFullScan, 800);
    setTimeout(runFullScan, 1800);
    setTimeout(runFullScan, 3500);
    setTimeout(runFullScan, 6000);

    // Định kỳ scan + highlight
    scanTimer = setInterval(runFullScan, 3000);

    // Highlight riêng (nhanh hơn scan)
    highlightTimer = setInterval(highlightOnScreen, 1200);

    if (document.body) startMutationObserver();
    else document.addEventListener('DOMContentLoaded', startMutationObserver);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startPolling);
  } else {
    startPolling();
  }

  window.addEventListener('beforeunload', () => {
    clearInterval(scanTimer);
    clearInterval(highlightTimer);
    window.dispatchEvent(new CustomEvent('BLOOKET_CLEAR'));
  });

  /* ─────────────────────────────────────────────────────────────
     PUBLIC API
  ───────────────────────────────────────────────────────────── */
  window.__blooketHelper = {
    getAnswers:   () => foundAnswers,
    rescan:       () => { runFullScan(); return foundAnswers; },
    highlight:    () => highlightOnScreen(),
    clearHL:      () => clearHighlights(),
    findCurrent:  () => findCurrentCorrectAnswers(),
    _fiber:       () => deepScanFiber(),
    _window:      () => scanWindowGlobals(),
    _fiberKey:    () => getFiberKey()
  };

  console.log(
    '%c[Blooket Answer Helper v3] 🚀 Universal Scanner khởi động...',
    'color:#48dbfb;font-weight:bold;font-size:15px;background:#0a0820;padding:4px 10px;border-radius:6px;'
  );
})();

