import { useEffect, useRef, useState } from "react";
import { API_BASE, fetchSnapshot, parseSnapshot } from "../lib/api";
import type { ConnectionStatus, DashboardSnapshot } from "../types";

export function useLiveSnapshot() {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [error, setError] = useState<string | null>(null);
  const snapshotRef = useRef<DashboardSnapshot | null>(null);

  useEffect(() => {
    let disposed = false;
    let pollTimer: number | null = null;
    const requestController = new AbortController();
    const source = new EventSource(`${API_BASE}/api/stream`);

    const applySnapshot = (next: DashboardSnapshot) => {
      const current = snapshotRef.current;
      if (current && Date.parse(next.generated_at) < Date.parse(current.generated_at)) return;
      snapshotRef.current = next;
      setSnapshot(next);
      setError(null);
    };

    const poll = async () => {
      try {
        applySnapshot(await fetchSnapshot(requestController.signal));
        if (!disposed && source.readyState !== EventSource.OPEN) {
          setConnection("connecting");
        }
      } catch (reason) {
        if (disposed || (reason instanceof DOMException && reason.name === "AbortError")) return;
        setError(reason instanceof Error ? reason.message : "The Condense API is unreachable.");
        setConnection("unreachable");
      }
    };

    void poll();

    source.onopen = () => {
      if (disposed) return;
      setConnection("live");
      setError(null);
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    source.addEventListener("snapshot", (event) => {
      try {
        applySnapshot(parseSnapshot(JSON.parse((event as MessageEvent<string>).data) as unknown));
        if (!disposed) setConnection("live");
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "The stream sent an invalid snapshot.");
      }
    });

    source.onerror = () => {
      if (disposed) return;
      setConnection(snapshotRef.current ? "connecting" : "unreachable");
      if (pollTimer === null) {
        pollTimer = window.setInterval(() => void poll(), 5000);
      }
    };

    return () => {
      disposed = true;
      requestController.abort();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      source.close();
    };
  }, []);

  return { snapshot, connection, error };
}
