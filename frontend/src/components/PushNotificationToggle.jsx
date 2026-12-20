import { useEffect, useState } from 'react';
import {
  getCurrentPushSubscription,
  isIosSafari,
  isPushSupported,
  isStandaloneDisplay,
  sendTestPush,
  subscribeToPush,
  unsubscribeFromPush,
} from '../pushNotifications';

export default function PushNotificationToggle({ showTestButton = false }) {
  const supported = isPushSupported();
  const needsIosInstall = isIosSafari() && !isStandaloneDisplay();

  const [permission, setPermission] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [subscribed, setSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    if (!supported) return undefined;

    getCurrentPushSubscription()
      .then((sub) => {
        if (active) setSubscribed(Boolean(sub));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [supported]);

  async function handleToggle() {
    setErrorMsg('');
    setStatusMsg('');
    setLoading(true);
    try {
      if (subscribed) {
        await unsubscribeFromPush();
        setSubscribed(false);
        setStatusMsg('Push notifications disabled on this device.');
      } else {
        await subscribeToPush();
        setPermission(Notification.permission);
        setSubscribed(true);
        setStatusMsg('Push notifications enabled on this device.');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to update notification settings.');
      if (typeof Notification !== 'undefined') {
        setPermission(Notification.permission);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleTest() {
    setErrorMsg('');
    setStatusMsg('');
    setLoading(true);
    try {
      const stats = await sendTestPush();
      setStatusMsg(`Test sent: ${stats.sent} delivered, ${stats.removed} cleaned.`);
    } catch (err) {
      setErrorMsg(err?.message || 'Test notification failed.');
    } finally {
      setLoading(false);
    }
  }

  if (!supported) {
    return (
      <p className="text-sm text-slate-600">
        Push notifications are not supported in this browser.
      </p>
    );
  }

  if (needsIosInstall) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
        Install <strong className="text-emerald-800">The VineYard</strong> to your Home Screen
        (Share → Add to Home Screen), then reopen it from your Home Screen to enable push alerts.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleToggle}
          disabled={loading || permission === 'denied'}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {loading
            ? 'Saving...'
            : subscribed
              ? 'Disable Push Notifications'
              : 'Enable Push Notifications'}
        </button>

        {subscribed && showTestButton && (
          <button
            type="button"
            onClick={handleTest}
            disabled={loading}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            Send Test Alert
          </button>
        )}
      </div>

      {permission === 'denied' && (
        <p className="text-xs text-amber-700">
          Notifications are blocked in your browser/device settings. Re-enable them there first.
        </p>
      )}
      {statusMsg && <p className="text-xs text-emerald-700">{statusMsg}</p>}
      {errorMsg && <p className="text-xs text-rose-700">{errorMsg}</p>}
    </div>
  );
}