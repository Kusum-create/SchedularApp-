// Firebase Messaging background service worker.
// Keep the Firebase config in sync with firebase-config.js.
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyB-rdO6ske9GaXCgmgf2hSBfSBivf8ji70",
  authDomain: "ai-task-manager-a8731.firebaseapp.com",
  projectId: "ai-task-manager-a8731",
  storageBucket: "ai-task-manager-a8731.firebasestorage.app",
  messagingSenderId: "23676398644",
  appId: "1:23676398644:web:a65f15fa6c74945b30ee61"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || "Task reminder";
  const options = {
    body: payload.notification?.body || "A task is scheduled now.",
    data: payload.data || {},
    tag: payload.data?.taskId || "task-reminder"
  };
  self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.openWindow("./"));
});
