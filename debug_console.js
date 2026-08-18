// =====================================================================
// PHIÊN BẢN ĐƠN GIẢN HƠN - Chạy thẳng trong console Blooket
// Mở F12 > Console > Paste code này > Enter
// =====================================================================
(function scan() {
  const out = { fibers: [], dom: [] };
  
  // Tìm fiber key
  const fk = Object.keys(document.querySelector('#root') || document.body)
    .find(k => k.startsWith('__reactFiber') || k.startsWith('__reactInternalInstance'));
  
  if (!fk) { console.error('❌ Không có React fiber!'); return; }
  console.log('✅ Fiber key:', fk);
  
  // DFS toàn bộ fiber tree
  const seen = new Set();
  function dfs(node) {
    if (!node || seen.has(node)) return;
    seen.add(node);
    
    // Kiểm tra hook chain
    let h = node.memoizedState;
    while (h) {
      try {
        const v = h.memoizedState;
        if (v && typeof v === 'object') {
          const s = JSON.stringify(v).slice(0, 300);
          if (/question|correct|answer/i.test(s)) {
            out.fibers.push({ type: 'hook', preview: s.slice(0,150), val: v });
          }
        }
      } catch(e) {}
      h = h.next;
    }
    
    // Class component state
    try {
      if (node.stateNode?.state) {
        const s = JSON.stringify(node.stateNode.state).slice(0,300);
        if (/question|correct|answer/i.test(s)) {
          out.fibers.push({ type: 'class', preview: s.slice(0,150), val: node.stateNode.state });
        }
      }
    } catch(e) {}
    
    dfs(node.child);
    dfs(node.sibling);
  }
  
  // Scan từ root
  const root = document.querySelector('#root') || document.body;
  dfs(root[fk]);
  
  // Scan tất cả elements
  document.querySelectorAll('*').forEach(el => {
    if (el[fk]) dfs(el[fk]);
  });
  
  // DOM text
  document.querySelectorAll('*').forEach(el => {
    if (el.children.length) return;
    const t = el.innerText?.trim();
    if (t && t.length > 3 && t.length < 200) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) out.dom.push({ text: t, top: Math.round(r.top), tag: el.tagName });
    }
  });
  out.dom.sort((a,b) => a.top - b.top);
  
  console.log('=== KẾT QUẢ ===');
  console.log('Fiber nodes có question/correct/answer:', out.fibers.length);
  out.fibers.forEach((f,i) => { console.group(`[${i}] ${f.type}`); console.log(f.preview); console.log(f.val); console.groupEnd(); });
  console.log('DOM text (theo vị trí):'); console.table(out.dom);
  
  return out;
})();
