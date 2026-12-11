"use strict";

/* Notification persistence only. Keep presentation, role checks, copy and navigation in index.html. */
(function (root) {
  const TABLE_ADMIN = "admin_notifications";
  const TABLE_MERCHANT = "merchant_notifications";

  async function fetchWelcomeNotifications(client, userId, kinds) {
    return await client.from(TABLE_MERCHANT)
      .select("id,kind,title,body,read_at,created_at")
      .eq("merchant_user_id", userId)
      .in("kind", kinds)
      .order("created_at", { ascending: false });
  }

  async function fetchAdminNoticeNotifications(client, userId, limit) {
    return await client.from(TABLE_MERCHANT)
      .select("id,kind,title,body,read_at,created_at")
      .eq("merchant_user_id", userId)
      .eq("kind", "admin_notice")
      .order("created_at", { ascending: false })
      .limit(limit || 20);
  }

  async function fetchAdminUnreadCount(client) {
    return await client.from(TABLE_ADMIN)
      .select("id", { count: "exact", head: true })
      .is("read_at", null);
  }

  async function fetchAdminNotifications(client, limit) {
    return await client.from(TABLE_ADMIN)
      .select("id, kind, title, body, created_at, read_at, ref_user_id")
      .order("created_at", { ascending: false })
      .limit(limit || 50);
  }

  async function fetchAdminNotificationBox(client, limit) {
    return await client.from(TABLE_ADMIN)
      .select("id, title, body, created_at, read_at")
      .order("created_at", { ascending: false })
      .limit(limit || 30);
  }

  async function markAllAdminNotificationsRead(client, timestamp) {
    return await client.from(TABLE_ADMIN)
      .update({ read_at: timestamp || new Date().toISOString() })
      .is("read_at", null);
  }

  async function markAdminNotificationRead(client, notificationId, timestamp) {
    return await client.from(TABLE_ADMIN)
      .update({ read_at: timestamp || new Date().toISOString() })
      .eq("id", notificationId);
  }

  async function fetchMerchantUnreadCount(client, userId) {
    return await client.from(TABLE_MERCHANT)
      .select("id", { count: "exact", head: true })
      .eq("merchant_user_id", userId)
      .is("read_at", null);
  }

  async function fetchMerchantNotifications(client, userId, limit) {
    return await client.from(TABLE_MERCHANT)
      .select("id, kind, title, body, created_at, read_at, ref_conversation_id, ref_product_id")
      .eq("merchant_user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit || 50);
  }

  async function markAllMerchantNotificationsRead(client, userId, timestamp) {
    return await client.from(TABLE_MERCHANT)
      .update({ read_at: timestamp || new Date().toISOString() })
      .eq("merchant_user_id", userId)
      .is("read_at", null);
  }

  async function markMerchantNotificationRead(client, userId, notificationId, timestamp) {
    return await client.from(TABLE_MERCHANT)
      .update({ read_at: timestamp || new Date().toISOString() })
      .eq("id", notificationId)
      .eq("merchant_user_id", userId);
  }

  async function markMerchantNotificationsReadByIds(client, userId, ids, timestamp) {
    if (!Array.isArray(ids) || !ids.length) return { data: null, error: null };
    return await client.from(TABLE_MERCHANT)
      .update({ read_at: timestamp || new Date().toISOString() })
      .eq("merchant_user_id", userId)
      .in("id", ids);
  }

  async function upsertPushSubscription(client, userId, subscription, userAgent, timestamp) {
    return await client.from("push_subscriptions").upsert({
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      user_agent: (userAgent || "").slice(0, 200),
      last_seen_at: timestamp || new Date().toISOString()
    }, { onConflict: "endpoint" });
  }

  async function deletePushSubscription(client, userId, endpoint) {
    return await client.from("push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", endpoint);
  }

  function createLocalNotification(db, notification) {
    if (!db || !Array.isArray(db.notifications)) throw new TypeError("Local notification store is unavailable");
    db.notifications.push(notification);
    return notification;
  }

  function createLocalNotificationIfMissing(db, notification) {
    if (!db || !Array.isArray(db.notifications)) throw new TypeError("Local notification store is unavailable");
    const exists = db.notifications.some(item =>
      item && item.user_id === notification.user_id && item.sub_key === notification.sub_key
    );
    if (exists) return { created: false, notification: null };
    createLocalNotification(db, notification);
    return { created: true, notification: notification };
  }

  function getLocalNotificationsForUser(db, userId) {
    return (db && Array.isArray(db.notifications) ? db.notifications : [])
      .filter(item => item && item.user_id === userId)
      .slice()
      .reverse();
  }

  function countLocalUnreadNotifications(db, userId) {
    return (db && Array.isArray(db.notifications) ? db.notifications : [])
      .filter(item => item && item.user_id === userId && !item.is_read).length;
  }

  function markLocalNotificationsRead(db, userId) {
    const rows = db && Array.isArray(db.notifications) ? db.notifications : [];
    rows.forEach(item => {
      if (item && item.user_id === userId) item.is_read = true;
    });
    return rows;
  }

  root.NotificationService = {
    fetchWelcomeNotifications,
    fetchAdminNoticeNotifications,
    fetchAdminUnreadCount,
    fetchAdminNotifications,
    fetchAdminNotificationBox,
    markAllAdminNotificationsRead,
    markAdminNotificationRead,
    fetchMerchantUnreadCount,
    fetchMerchantNotifications,
    markAllMerchantNotificationsRead,
    markMerchantNotificationRead,
    markMerchantNotificationsReadByIds,
    upsertPushSubscription,
    deletePushSubscription,
    createLocalNotification,
    createLocalNotificationIfMissing,
    getLocalNotificationsForUser,
    countLocalUnreadNotifications,
    markLocalNotificationsRead
  };
})(typeof window !== "undefined" ? window : globalThis);
