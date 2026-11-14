// Browser push notifications (Web Push). Used to alert the super admin about wallet top-ups.
// Keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT in server/.env, or generated once and kept in the database.
import webpush from 'web-push';
import mongoose from 'mongoose';
import PushSubscription from '../models/PushSubscription.js';

const PushKeys = mongoose.model('PushKeys', new mongoose.Schema({ _id: String, publicKey: String, privateKey: String }, { timestamps: true }));

let ready = null; // Promise<{ publicKey }>
function init() {
  ready ||= (async () => {
    let { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = process.env;
    if (!publicKey || !privateKey) {
      let k = await PushKeys.findById('vapid').lean();
      if (!k) {
        const g = webpush.generateVAPIDKeys();
        // upsert so two instances starting together end up with the same keys
        k = await PushKeys.findOneAndUpdate({ _id: 'vapid' }, { $setOnInsert: g }, { upsert: true, new: true }).lean();
      }
      ({ publicKey, privateKey } = k);
    }
    const subject = process.env.VAPID_SUBJECT || `mailto:admin@${new URL(process.env.CLIENT_URL || 'http://localhost').hostname.replace(/^localhost$/, 'example.com')}`;
    webpush.setVapidDetails(subject, publicKey, privateKey);
    return { publicKey };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

export const pushPublicKey = async () => (await init()).publicKey;

const service = (endpoint) => { try { return new URL(endpoint).hostname; } catch { return 'unknown'; } };

/**
 * Sends to every device of matching users. Never throws; removes subscriptions the browser has dropped.
 * Returns [{ service, ok, status, error }] per device (used by the "Send test notification" button).
 */
async function send(filter, payload) {
  try {
    await init();
    const subs = await PushSubscription.find(filter).lean();
    const body = JSON.stringify(payload);
    return await Promise.all(subs.map(async (s) => {
      try {
        const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 24 * 3600, urgency: 'high' });
        return { service: service(s.endpoint), ok: true, status: r.statusCode };
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await PushSubscription.deleteOne({ _id: s._id }); // unsubscribed / expired
        console.warn('[push] send failed:', service(s.endpoint), e.statusCode || '', e.body || e.message);
        return { service: service(s.endpoint), ok: false, status: e.statusCode || null, error: String(e.body || e.message).slice(0, 200), removed: e.statusCode === 404 || e.statusCode === 410 };
      }
    }));
  } catch (e) { console.warn('[push] not sent:', e.message); return [{ ok: false, error: e.message }]; }
}

/** Sends a test notification to this user's own devices and reports what happened. */
export const sendTest = (username) => send({ username }, {
  title: 'Test notification',
  body: 'Notifications are working on this device. You will be alerted here about wallet requests and top-ups.',
  url: '/wallet-requests', tag: `test-${Date.now()}`,
});

/** Alert all super admin devices. payload: { title, body, url, tag } */
export const notifyAdmins = (payload) => { send({ role: 'superadmin' }, payload); }; // fire-and-forget
