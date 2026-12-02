export type Wanted = "on" | "off" | null;

export type AgentState = {
  /** What the control page asks for; null until the switch is first flipped. */
  wanted: Wanted;
  /** The switch was flipped to off since the last check. Off is a one-time command, so a
   * server started by hand later (say, by a build agent) is left running. */
  offRequested: boolean;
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
  if (s.offRequested) return { action: s.sessionExists ? "stop" : "none", autoOff: false };
  if (s.wanted === "on") {
    if (!s.sessionExists) return { action: "start", autoOff: false };
    if (s.running && s.idleMs >= s.idleLimitMs) return { action: "stop", autoOff: true };
  }
  return { action: "none", autoOff: false };
}
