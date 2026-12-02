export type Wanted = "on" | "off" | null;

export type AgentState = {
  /** What the control page asks for; null until the switch is first flipped. */
  wanted: Wanted;
  /** The tmux session that runs the dev server exists. */
  sessionExists: boolean;
  /** The server answers its health check. */
  running: boolean;
  /** How long the server has had no open connections. */
  idleMs: number;
  idleLimitMs: number;
};

export type Decision = { action: "none" | "start" | "stop"; autoOff: boolean };

export function decide(s: AgentState): Decision {
  if (s.wanted === "off") return { action: s.sessionExists ? "stop" : "none", autoOff: false };
  if (s.wanted === "on") {
    if (!s.sessionExists) return { action: "start", autoOff: false };
    if (s.running && s.idleMs >= s.idleLimitMs) return { action: "stop", autoOff: true };
  }
  return { action: "none", autoOff: false };
}
