// Background Service Worker
// Lắng nghe messages từ content script và popup

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'ANSWERS_FOUND') {
    // Lưu answers vào storage để popup có thể đọc
    chrome.storage.local.set({ 
      answers: message.data,
      timestamp: Date.now(),
      tabId: sender.tab?.id
    });
    
    // Notify popup nếu đang mở
    chrome.runtime.sendMessage({ 
      type: 'ANSWERS_UPDATED', 
      data: message.data 
    }).catch(() => {}); // ignore nếu popup chưa mở
  }
  
  if (message.type === 'CLEAR_ANSWERS') {
    chrome.storage.local.remove(['answers', 'timestamp']);
  }
  
  if (message.type === 'GET_ANSWERS') {
    chrome.storage.local.get(['answers', 'timestamp'], (result) => {
      sendResponse(result);
    });
    return true; // async response
  }
});

// Khi tab thay đổi, xóa answers cũ
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    chrome.storage.local.remove(['answers', 'timestamp']);
  }
});
