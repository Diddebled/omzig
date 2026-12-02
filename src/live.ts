import { useCallback, useEffect, useRef, useState } from "react";
import type { Room } from "../server/room.ts";
import { getToken } from "./api.ts";

export type HostView = ReturnType<Room["hostView"]>;
export type PlayerView = ReturnType<Room["playerView"]>;
type Common = { code: string; deckTitle: string; mode: "race" | "survival"; receivedAt: number };
export type LiveState = (Common & { role: "host"; view: HostView }) | (Common & { role: "player"; view: PlayerView });
export type LiveError = { code: string; message: string };
export type Send = (msg: { t: string; [key: string]: unknown }) => void;

/**
 * The live game socket. It reconnects by itself (and at once when a sleeping phone wakes),
 * calling `hello` on every connect so the screen rejoins its room.
 */
export function useLive(hello: (send: Send) => void) {
  const [state, setState] = useState<LiveState | null>(null);
  const [error, setError] = useState<LiveError | null>(null);
  const [connection, setConnection] = useState<"connecting" | "open" | "lost">("connecting");
  const ws = useRef<WebSocket | null>(null);
  const helloRef = useRef(hello);
  helloRef.current = hello;

  const send = useCallback<Send>((msg) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(msg));
  }, []);

  useEffect(() => {
    let stopped = false;
    let retries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function open() {
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      const socket = new WebSocket(`${scheme}://${location.host}/ws?token=${encodeURIComponent(getToken() ?? "")}`);
      ws.current = socket;
      socket.onopen = () => {
        retries = 0;
        setConnection("open");
        helloRef.current(send);
      };
      socket.onmessage = (e) => {
        const msg = JSON.parse(String(e.data));
        if (msg.t === "state") {
          setState({ ...msg, receivedAt: performance.now() });
          setError(null);
        } else if (msg.t === "error") setError({ code: msg.code, message: msg.message });
      };
      socket.onclose = () => {
        if (stopped || ws.current !== socket) return;
        setConnection("lost");
        timer = setTimeout(open, Math.min(5000, 500 * 2 ** retries++));
      };
    }

    function onVisible() {
      const s = ws.current?.readyState;
      if (document.visibilityState === "visible" && s !== WebSocket.OPEN && s !== WebSocket.CONNECTING) {
        clearTimeout(timer);
        open();
      }
    }

    open();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      ws.current?.close();
    };
  }, [send]);

  return { state, error, connection, send, clearError: () => setError(null) };
}

/** Whole seconds left on the server's clock, counting down locally between messages. */
export function useSecondsLeft(endsIn: number | null, receivedAt: number, paused: boolean) {
  const [, setFrame] = useState(0);
  useEffect(() => {
    if (endsIn === null || paused) return;
    const id = setInterval(() => setFrame((f) => f + 1), 200);
    return () => clearInterval(id);
  }, [endsIn, receivedAt, paused]);
  if (endsIn === null) return null;
  const left = paused ? endsIn : endsIn - (performance.now() - receivedAt);
  return Math.max(0, Math.ceil(left / 1000));
}

export const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
};
