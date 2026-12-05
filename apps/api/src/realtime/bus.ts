import type { RealtimeEvent } from "@groupss/shared/realtime";

/**
 * In-process topic fan-out. It reaches only the SSE connections held by *this*
 * Node process — the whole realtime story while the API runs as one instance,
 * and the only file that has to change to outgrow it: swap the channels below
 * for Redis pub/sub (or Postgres LISTEN/NOTIFY on a session-mode connection;
 * the transaction pooler on :6543 won't carry notifications) and everything
 * upstream keeps working unchanged.
 */
function createChannel<T>() {
  const registry = new Map<string, Set<(message: T) => void>>();

  return {
    subscribe(topic: string, listener: (message: T) => void): () => void {
      let listeners = registry.get(topic);
      if (!listeners) {
        listeners = new Set();
        registry.set(topic, listeners);
      }
      listeners.add(listener);

      return () => {
        const current = registry.get(topic);
        if (!current) return;
        current.delete(listener);
        if (current.size === 0) registry.delete(topic);
      };
    },

    publish(topic: string, message: T): void {
      const listeners = registry.get(topic);
      if (!listeners) return;

      for (const listener of listeners) {
        // A dead or wedged connection must never take down the mutation that
        // produced the event — delivery is best-effort by design.
        try {
          listener(message);
        } catch (error) {
          console.error("realtime delivery failed for topic", topic, error);
        }
      }
    },
  };
}

// ---- Events the browser sees ------------------------------------------------

const events = createChannel<RealtimeEvent>();

export const subscribe = events.subscribe;
export const publish = events.publish;

// ---- Membership changes (server-internal) ----------------------------------

export type MembershipChange = { groupId: string; joined: boolean };

const memberships = createChannel<MembershipChange>();

/**
 * Tells the user's open SSE connections that they joined or left a group, so
 * they start or stop receiving that group's events without reconnecting.
 * Never forwarded to the browser itself.
 */
export function announceMembership(
  userId: string,
  change: MembershipChange,
): void {
  memberships.publish(userId, change);
}

export function onMembershipChange(
  userId: string,
  listener: (change: MembershipChange) => void,
): () => void {
  return memberships.subscribe(userId, listener);
}
