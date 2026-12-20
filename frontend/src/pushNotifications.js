import { apiFetch } from './api';

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  const viewA = new Uint8Array(a);
  const viewB = new Uint8Array(b);
  for (let i = 0; i < viewA.length; i += 1) {
    if (viewA[i] !== viewB[i]) return false;
  }
  return true;
}

function waitForWorkerActivation(worker, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      resolve();
      return;
    }
    if (worker.state === 'activated') {
      resolve();
      return;
    }
    if (worker.state === 'redundant') {
      reject(new Error('Service worker became redundant before activation.'));
      return;
    }

    const timer = window.setTimeout(() => {
      worker.removeEventListener('statechange', onStateChange);
      reject(new Error('Service worker activation timed out.'));
    }, timeoutMs);

    function onStateChange() {
      if (worker.state === 'activated') {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        resolve();
      } else if (worker.state === 'redundant') {
        window.clearTimeout(timer);
        worker.removeEventListener('statechange', onStateChange);
        reject(new Error('Service worker became redundant before activation.'));
      }
    }

    worker.addEventListener('statechange', onStateChange);
  });
}

export function isIosSafari() {
  const ua = window.navigator.userAgent || '';
  const isApple = /iPad|iPhone|iPod/.test(ua);
  const isWebKit = /WebKit/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return isApple && isWebKit;
}

export function isStandaloneDisplay() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function registerPushServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

  if (registration.active) {
    return registration;
  }

  const pendingWorker = registration.installing || registration.waiting;
  if (pendingWorker) {
    await waitForWorkerActivation(pendingWorker);
  }

  const readyReg = await navigator.serviceWorker.ready;
  return readyReg?.active ? readyReg : registration;
}

export async function getCurrentPushSubscription() {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export async function subscribeToPush() {
  if (!isPushSupported()) {
    throw new Error('Push notifications are not supported on this browser.');
  }

  if (isIosSafari() && !isStandaloneDisplay()) {
    throw new Error(
      'On iPhone/iPad, tap Share → Add to Home Screen, then open The VineYard from your Home Screen to enable notifications.'
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  const { publicKey } = await apiFetch('/api/push/vapid-public-key');
  if (!publicKey) {
    throw new Error('Server VAPID public key is not configured.');
  }

  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  const registration = await registerPushServiceWorker();
  let subscription = await registration.pushManager.getSubscription();

  if (subscription) {
    const currentKey = subscription.options?.applicationServerKey;
    if (currentKey && !uint8ArraysEqual(currentKey, applicationServerKey.buffer)) {
      const oldEndpoint = subscription.endpoint;
      await subscription.unsubscribe();
      await apiFetch('/api/push/subscribe', {
        method: 'DELETE',
        body: JSON.stringify({ endpoint: oldEndpoint }),
      }).catch(() => {});
      subscription = null;
    }
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey,
    });
  }

  await apiFetch('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify(subscription.toJSON()),
  });

  return subscription;
}

export async function unsubscribeFromPush() {
  const subscription = await getCurrentPushSubscription();
  if (!subscription) return;

  const endpoint = subscription.endpoint;
  await subscription.unsubscribe();

  await apiFetch('/api/push/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  });
}

export async function sendTestPush() {
  return apiFetch('/api/push/test', { method: 'POST' });
}

export function listenForPushSubscriptionChanges() {
  if (!('serviceWorker' in navigator)) return () => {};

  const handler = async (event) => {
    const data = event?.data;
    if (!data || data.type !== 'PUSH_SUBSCRIPTION_CHANGED' || !data.subscription) {
      return;
    }
    try {
      await apiFetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(data.subscription),
      });
    } catch {
      // Will retry on next user visit/toggle
    }
  };

  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}