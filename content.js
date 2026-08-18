// content.js v4 - Content Script
(function () {
  'use strict';

  let autoClickEnabled = false;

  chrome.storage.local.get(['autoClickEnabled'], res => {
    autoClickEnabled = !!res.autoClickEnabled;
    sendAutoClickStateToPage(autoClickEnabled);
  });

  function sendAutoClickStateToPage(enabled) {
    window.dispatchEvent(new CustomEvent('BLOOKET_TOGGLE_AUTOCLICK', {
      detail: { enabled }
    }));
  }

  window.addEventListener('BLOOKET_REQUEST_AUTOCLICK', () => {
    sendAutoClickStateToPage(autoClickEnabled);
  });

  // Inject vào page context
  function injectScript(file) {
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL(file);
    s.type = 'text/javascript';
    (document.head || document.documentElement).appendChild(s);
  }
  injectScript('injected.js');

  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

  /* ── NHẬN SỰ KIỆN TỪ INJECTED.JS ── */
  window.addEventListener('BLOOKET_ANSWERS', e => {
    const data = e.detail;
    if (!data?.length) return;
    chrome.runtime.sendMessage({ type: 'ANSWERS_FOUND', data }).catch(() => {});
    showOverlay(data);
  });

  window.addEventListener('BLOOKET_CLEAR', () => {
    chrome.runtime.sendMessage({ type: 'CLEAR_ANSWERS' }).catch(() => {});
    removeOverlay();
  });

  window.addEventListener('BLOOKET_ACTIVE_QUESTION', e => {
    const q = e.detail;
    if (!q || !overlay) return;

    // 1. Cập nhật thẻ "CÂU HIỆN TẠI"
    const curQ = overlay.querySelector('.bah-cur-q');
    const curChips = overlay.querySelector('.bah-chips');
    
    if (curQ) curQ.textContent = trunc(q.question || '...', 90);
    if (curChips) {
      curChips.innerHTML = (q.correctAnswers || [])
        .map(a => `<span class="bah-chip">⭐ ${esc(a)}</span>`).join('') || 
        '<span class="bah-chip bah-chip--dim">?</span>';
    }

    // 2. Cập nhật highlights trong danh sách "TẤT CẢ"
    const rows = overlay.querySelectorAll('.bah-row');
    const targetHash = norm(q.question);

    let activeRow = null;
    rows.forEach(row => {
      const rowHash = row.getAttribute('data-q');
      if (rowHash === targetHash || rowHash.includes(targetHash) || targetHash.includes(rowHash)) {
        row.classList.add('bah-row--now');
        activeRow = row;
      } else {
        row.classList.remove('bah-row--now');
      }
    });

    // 3. Cuộn tự động để hiển thị hàng hoạt động trong danh sách
    if (activeRow) {
      activeRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  /* ── OVERLAY ── */
  let overlay = null;

  function showOverlay(answers) {
    removeOverlay();
    injectCSS();

    overlay = document.createElement('div');
    overlay.id = 'bah-overlay';
    overlay.innerHTML = buildHTML(answers);
    document.body.appendChild(overlay);

    // Đồng bộ checkbox Auto Click
    const chk = overlay.querySelector('#bah-auto-toggle');
    if (chk) {
      chk.checked = autoClickEnabled;
      chk.addEventListener('change', e => {
        autoClickEnabled = e.target.checked;
        chrome.storage.local.set({ autoClickEnabled });
        sendAutoClickStateToPage(autoClickEnabled);
      });
    }

    overlay.querySelector('#bah-hdr')?.addEventListener('mousedown', startDrag);
    overlay.querySelector('#bah-x')?.addEventListener('click', () => removeOverlay());
    overlay.querySelector('#bah-min')?.addEventListener('click', toggleMin);

    requestAnimationFrame(() => {
      overlay.style.opacity = '1';
      overlay.style.transform = 'translateY(0) scale(1)';
    });
  }

  function buildHTML(answers) {
    const q0 = answers[0] || {};
    const chips = (q0.correctAnswers || [])
      .map(a => `<span class="bah-chip">⭐ ${esc(a)}</span>`).join('');

    const rows = answers.slice(0, 25).map((q, i) => {
      const c = (q.correctAnswers || []).join(' / ');
      const qHash = norm(q.question);
      return `
        <div class="bah-row ${i === 0 ? 'bah-row--now' : ''}" data-q="${esc(qHash)}">
          <span class="bah-n">${i + 1}</span>
          <div class="bah-ri">
            <div class="bah-qt">${esc(trunc(q.question, 56))}</div>
            <div class="bah-qa">⭐ ${esc(c || '?')}</div>
          </div>
        </div>`;
    }).join('');

    return `
      <div id="bah-hdr">
        <div class="bah-ttl"><span>🎯</span><span>Blooket Answers</span>
          <span class="bah-cnt">${answers.length}</span></div>
        <div class="bah-ctl">
          <button id="bah-min">−</button>
          <button id="bah-x">✕</button>
        </div>
      </div>
      <div id="bah-bdy">
        <div class="bah-auto-row">
          <span class="bah-auto-lbl">🤖 Tự động tích (Auto Click)</span>
          <label class="bah-switch">
            <input type="checkbox" id="bah-auto-toggle">
            <span class="bah-slider"></span>
          </label>
        </div>
        <div class="bah-cur">
          <div class="bah-cur-lbl">🔥 CÂU HIỆN TẠI</div>
          <div class="bah-cur-q">${esc(trunc(q0.question || '...', 90))}</div>
          <div class="bah-chips">${chips || '<span class="bah-chip bah-chip--dim">?</span>'}</div>
        </div>
        <div class="bah-lhdr"><span class="bah-lttl">📋 TẤT CẢ</span></div>
        <div class="bah-list">${rows}</div>
      </div>`;
  }

  function injectCSS() {
    if (document.getElementById('bah-css')) return;
    const s = document.createElement('style');
    s.id = 'bah-css';
    s.textContent = `
      #bah-overlay {
        position:fixed;top:14px;right:14px;width:300px;max-height:84vh;
        background:rgba(8,6,24,0.97);
        border:1px solid rgba(72,219,251,0.22);
        border-radius:14px;
        box-shadow:0 10px 50px rgba(0,0,0,.75),0 0 0 1px rgba(255,255,255,.04);
        font-family:'Segoe UI',system-ui,sans-serif;font-size:13px;color:#fff;
        z-index:2147483647;overflow:hidden;
        opacity:0;transform:translateY(-14px) scale(.94);
        transition:opacity .22s,transform .22s;
        backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);
      }
      #bah-hdr {
        display:flex;align-items:center;justify-content:space-between;
        padding:10px 13px;background:rgba(72,219,251,.07);
        cursor:move;user-select:none;
        border-bottom:1px solid rgba(255,255,255,.07);
      }
      .bah-ttl{display:flex;align-items:center;gap:7px;font-weight:700;font-size:13px;}
      .bah-cnt{background:linear-gradient(135deg,#ff6b6b,#ee5a24);
        padding:1px 7px;border-radius:10px;font-size:11px;font-weight:700;}
      .bah-ctl{display:flex;gap:4px;}
      .bah-ctl button{width:22px;height:22px;border-radius:50%;border:none;
        cursor:pointer;font-size:12px;font-weight:700;
        display:flex;align-items:center;justify-content:center;transition:.15s;}
      #bah-min{background:rgba(255,220,50,.15);color:#ffd32a;}
      #bah-min:hover{background:#ffd32a;color:#000;}
      #bah-x{background:rgba(255,80,80,.15);color:#ff6b6b;}
      #bah-x:hover{background:#ff6b6b;color:#fff;}
      #bah-bdy{overflow-y:auto;max-height:calc(84vh - 46px);padding:10px;
        scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.12) transparent;}
      #bah-bdy::-webkit-scrollbar{width:3px;}
      #bah-bdy::-webkit-scrollbar-thumb{background:rgba(255,255,255,.15);border-radius:2px;}
      .bah-auto-row {
        display:flex;align-items:center;justify-content:space-between;
        padding:8px 10px;margin-bottom:10px;
        background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);
        border-radius:10px;
      }
      .bah-auto-lbl {
        font-weight:700;font-size:11px;color:#ffd32a;display:flex;align-items:center;gap:5px;
      }
      .bah-switch {
        position: relative;
        display: inline-block;
        width: 38px;
        height: 20px;
        flex-shrink: 0;
      }
      .bah-switch input {
        opacity: 0;
        width: 0;
        height: 0;
      }
      .bah-slider {
        position: absolute;
        cursor: pointer;
        top: 0;left: 0;right: 0;bottom: 0;
        background-color: rgba(255,255,255,0.15);
        transition: .3s;
        border-radius: 20px;
      }
      .bah-slider:before {
        position: absolute;
        content: "";
        height: 14px;
        width: 14px;
        left: 3px;
        bottom: 3px;
        background-color: white;
        transition: .3s;
        border-radius: 50%;
      }
      input:checked + .bah-slider {
        background-color: #1dd1a1;
        box-shadow: 0 0 8px rgba(29,209,161,0.5);
      }
      input:checked + .bah-slider:before {
        transform: translateX(18px);
      }
      .bah-cur{
        background:linear-gradient(135deg,rgba(72,219,251,.11),rgba(29,209,161,.11));
        border:1px solid rgba(72,219,251,.22);border-radius:10px;padding:10px;margin-bottom:10px;
      }
      .bah-cur-lbl{font-size:10px;font-weight:800;letter-spacing:1px;color:#48dbfb;margin-bottom:5px;}
      .bah-cur-q{font-size:12px;color:rgba(255,255,255,.9);margin-bottom:8px;line-height:1.45;}
      .bah-chips{display:flex;flex-wrap:wrap;gap:5px;}
      .bah-chip{background:linear-gradient(135deg,#f9ca24,#f0932b);color:#000;
        padding:4px 11px;border-radius:20px;font-size:12px;font-weight:800;
        box-shadow:0 2px 10px rgba(249,202,36,.4);}
      .bah-chip--dim{background:rgba(255,255,255,.12);color:rgba(255,255,255,.4);box-shadow:none;}
      .bah-lhdr{margin-bottom:6px;}
      .bah-lttl{font-size:10px;font-weight:700;letter-spacing:1px;color:rgba(255,255,255,.35);}
      .bah-list{display:flex;flex-direction:column;gap:4px;}
      .bah-row{display:flex;align-items:flex-start;gap:7px;padding:7px 9px;
        background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);
        border-radius:7px;transition:.15s;}
      .bah-row:hover{background:rgba(255,255,255,.08);}
      .bah-row--now{background:rgba(249,202,36,.09);border-color:rgba(249,202,36,.22);}
      .bah-n{min-width:20px;height:20px;background:rgba(255,255,255,.08);
        border-radius:50%;display:flex;align-items:center;justify-content:center;
        font-size:10px;font-weight:700;color:rgba(255,255,255,.45);flex-shrink:0;}
      .bah-row--now .bah-n{background:linear-gradient(135deg,#f9ca24,#f0932b);color:#000;}
      .bah-ri{flex:1;min-width:0;}
      .bah-qt{font-size:11px;color:rgba(255,255,255,.62);margin-bottom:2px;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .bah-qa{font-size:11px;color:#f9ca24;font-weight:700;
        white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      #bah-overlay.min #bah-bdy{display:none;}
    `;
    document.head.appendChild(s);
  }

  function removeOverlay() {
    if (overlay) {
      overlay.style.opacity = '0';
      overlay.style.transform = 'translateY(-14px) scale(.94)';
      const ref = overlay;
      setTimeout(() => ref.remove(), 220);
      overlay = null;
    }
    document.getElementById('bah-css')?.remove();
  }

  function toggleMin() {
    if (!overlay) return;
    overlay.classList.toggle('min');
    const btn = overlay.querySelector('#bah-min');
    if (btn) btn.textContent = overlay.classList.contains('min') ? '+' : '−';
  }

  /* ── DRAG ── */
  let drag = false, dx, dy, ox, oy;
  function startDrag(e) {
    if (e.target.tagName === 'BUTTON') return;
    drag = true; dx = e.clientX; dy = e.clientY;
    const r = overlay.getBoundingClientRect();
    ox = r.left; oy = r.top;
    document.addEventListener('mousemove', onDrag);
    document.addEventListener('mouseup', stopDrag);
  }
  function onDrag(e) {
    if (!drag || !overlay) return;
    overlay.style.left = (ox + e.clientX - dx) + 'px';
    overlay.style.top  = (oy + e.clientY - dy) + 'px';
    overlay.style.right = 'auto';
  }
  function stopDrag() {
    drag = false;
    document.removeEventListener('mousemove', onDrag);
    document.removeEventListener('mouseup', stopDrag);
  }

  /* ── HELPERS ── */
  function esc(s) {
    return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  function trunc(s, n) {
    s = String(s || '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  /* ── MESSAGES FROM BACKGROUND ── */
  chrome.runtime.onMessage.addListener(msg => {
    if (msg.type === 'ANSWERS_UPDATED' && msg.data) showOverlay(msg.data);
    if (msg.type === 'TRIGGER_SCAN') {
      window.dispatchEvent(new CustomEvent('BLOOKET_RESCAN'));
    }
  });
})();
