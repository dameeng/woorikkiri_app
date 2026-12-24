// 휴대폰 푸시 알림을 받아서 띄우는 서비스 워커 코드
// vite.config.js 의 workbox.importScripts 로 자동 생성된 sw.js 에 붙는다.
// ⏰ 기상 알림(wake_*)은 진동을 길게 하고, 누르면 기상 미션 화면으로 간다.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const wake = typeof data.kind === 'string' && data.kind.startsWith('wake');
  const urgent = data.kind === 'wake_poke' || data.kind === 'wake_late';
  event.waitUntil(
    self.registration.showNotification(data.title || '우리끼리', {
      body: data.body || '새 알림이 있어요',
      icon: 'pwa-192.png',
      badge: 'pwa-192.png',
      tag: data.tag,
      vibrate: urgent ? [400, 150, 400, 150, 800] : undefined,
      requireInteraction: urgent,
      data: { url: self.registration.scope + (wake ? '?open=wake' : ''), wake },
    })
  );
});

// 알림을 누르면 열려 있는 앱으로 가고, 없으면 새로 연다
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const url = d.url || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
          if (d.wake) c.postMessage({ open: 'wake' });
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
