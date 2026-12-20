import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api';
import {
  getCurrentPushSubscription,
  isIosSafari,
  isPushSupported,
  isStandaloneDisplay,
  sendTestPush,
  subscribeToPush,
  unsubscribeFromPush,
} from '../pushNotifications';

export function usePushNotifications() {
  const supported = isPushSupported();
  const needsIosInstall = isIosSafari() && !isStandaloneDisplay();

  const [permission, setPermission] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const refresh = useCallback(async () => {
    if (!supported) return;
    try {
      const localSub = await getCurrentPushSubscription();
      if (!localSub) {
        setSubscribed(false);
        return;
      }
      const params = new URLSearchParams({ endpoint: localSub.endpoint });
      const remote = await apiFetch(`/api/push/status?${params.toString()}`);
      setSubscribed(Boolean(remote?.subscribed));
    } catch {
      setSubscribed(false);
    } finally {
      if (typeof Notification !== 'undefined') {
        setPermission(Notification.permission);
      }
    }
  }, [supported]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const optIn = useCallback(async () => {
    setError('');
    setStatus('');
    setLoading(true);
    try {
      await subscribeToPush();
      setSubscribed(true);
      setStatus('Push notifications enabled.');
    } catch (err) {
      setError(err?.message || 'Could not enable push notifications.');
    } finally {
      if (typeof Notification !== 'undefined') {
        setPermission(Notification.permission);
      }
      setLoading(false);
    }
  }, []);

  const optOut = useCallback(async () => {
    setError('');
    setStatus('');
    setLoading(true);
    try {
      await unsubscribeFromPush();
      setSubscribed(false);
      setStatus('Push notifications turned off for this device.');
    } catch (err) {
      setError(err?.message || 'Could not disable push notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  const toggle = useCallback(async () => {
    if (subscribed) return optOut();
    return optIn();
  }, [subscribed, optIn, optOut]);

  const sendTest = useCallback(async () => {
    setError('');
    setStatus('');
    setLoading(true);
    try {
      const res = await sendTestPush();
      setStatus(`Test sent (${res.sent} delivered, ${res.removed} cleaned).`);
    } catch (err) {
      setError(err?.message || 'Failed to send test notification.');
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    supported,
    needsIosInstall,
    permission,
    subscribed,
    loading,
    error,
    status,
    optIn,
    optOut,
    toggle,
    sendTest,
    refresh,
  };
}