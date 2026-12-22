export type Position = 'P' | 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF' | 'DH';
export interface RosterEntry { id: string; name: string; number: number; position: Position;
  bats: 'L' | 'R' | 'S'; throws: 'L' | 'R'; speed: boolean }
export type PlayerStatus = 'idle' | 'working' | 'waiting' | 'testing' | 'done' | 'error';
export type Drill = 'longToss' | 'partnerCatch' | 'pitcherStretch' | 'pitcherFielding' | 'shagFlies' | 'bullpen'
  | 'grounders' | 'doublePlay' | 'flyBalls' | 'baserunning' | 'blocking' | 'framing' | 'battingPractice';
export interface Assignment { playerId: string; source: 'watch' | 'manager'; sessionId: string; label: string;
  status: PlayerStatus; lastActivity: string; cwd: string; startedAt: number; updatedAt: number;
  /** Set on subagent players: the session (or 'job:<id>') that spawned them. */
  parentSessionId?: string; agentType?: string;
  /** One redacted sentence (<= 90 chars) about the long-running purpose, e.g. "Fixing priceLabel.ts for WEB-42". */
  goal?: string }
/** One recent tool call, as the goal sentence sees it. */
export interface GoalTool { name: string; /** basename of the file/folder touched */ target?: string; test?: boolean }
/** Per-assignment bookkeeping the server keeps to build `goal` and the testing status (keyed by session key). */
export interface GoalMemo {
  /** Latest meaningful prompt (sessions) or the parent's Agent description (subagent children), redacted. */
  purpose?: string; plan?: boolean; tools: GoalTool[];
  /** Agent/Task descriptions this player has handed out that no SubagentStart has claimed yet. */
  pending?: { description: string; subagentType?: string }[];
  /** A test run in flight: the Bash tool_use_id, and whether it runs in the background. */
  testing?: { id?: string; bg: boolean } }
export type Play = 'research' | 'review' | 'free' | 'ticket';
export type JobPhase = 'starting' | 'running' | 'dugout' | 'umpire' | 'trainer' | 'safe' | 'pulled';
export interface DugoutItem { id: string; kind: 'question' | 'plan' | 'permission'; text: string;
  createdAt: number; answer?: string }
/** A Work-a-ticket job's git setup (Plan 3). */
export interface TicketInfo {
  /** Ticket key, e.g. "ABC-123". */
  key: string;
  /** `name` of the configured repo the ticket maps to. */
  repo: string;
  /** The ticket branch, e.g. "feature/ABC-123". */
  branch: string;
  /** The ref the branch was cut from, or the branch's own `origin/<name>` when it already existed. */
  base: string;
  /** The job's scratch worktree while it runs; unset once the worktree is removed. */
  worktree?: string;
  /** Sha of the job's single WIP commit on the branch, once saved (amended on every later save). */
  wip?: string }
export type TestState = 'queued' | 'running' | 'passed' | 'failed' | 'error';
/** One request_test turn at the cage (hitters) or bullpen (pitchers). */
export interface TestRun { id: string; jobId: string; playerId: string; station: 'cage' | 'bullpen';
  /** The test package/target the player asked for. */
  package: string;
  /** Repo-relative folder holding the (git-excluded) test package. */
  testDir: string;
  state: TestState; queuedAt: number; startedAt?: number; finishedAt?: number;
  /** One redacted line, e.g. "11 passed", "2 of 11 failed", or the error. */
  summary?: string;
  /** Path of the TEST_RESULTS.md copy the player can read (in the job's worktree). */
  report?: string }
export interface Job { id: string; playerId: string; play: Play; task: string; cwd: string; sessionId?: string;
  /** Id of the team goal this job belongs to; the manager agent runs it. Unset for jobs the owner starts by hand. */
  goal?: string;
  phase: JobPhase; step?: string; dugout: DugoutItem[]; feed: string[]; result?: string; error?: string;
  startedAt: number; updatedAt: number;
  /** Work-a-ticket jobs only, once the branch and worktree are ready. */
  ticket?: TicketInfo;
  /** Every test turn of this job, oldest first (Work-a-ticket jobs). */
  tests?: TestRun[] }
export type JobEvent =
  | { type: 'created'; job: Job } | { type: 'session'; id: string; sessionId: string }
  | { type: 'feed'; id: string; line: string } | { type: 'step'; id: string; step: string }
  | { type: 'dugout'; id: string; item: DugoutItem } | { type: 'answered'; id: string; itemId: string; answer: string }
  | { type: 'finished'; id: string; result: string } | { type: 'died'; id: string; error: string }
  | { type: 'safe'; id: string } | { type: 'out'; id: string; feedback: string } | { type: 'pulled'; id: string }
  | { type: 'resumed'; id: string }
  /** A finished player started another turn (a message reached him). */
  | { type: 'working'; id: string }
  /** Plain text the manager agent wrote (players' text only goes to the feed). */
  | { type: 'said'; id: string; text: string }
  /** The ticket's branch/worktree changed (set up, WIP saved, worktree removed). */
  | { type: 'ticket'; id: string; ticket: TicketInfo }
  /** A test turn was queued, started or finished: upsert into `job.tests` by `run.id`. */
  | { type: 'test'; id: string; run: TestRun };
/** A run of a job's check command, done by the server. */
export interface CheckRun { state: 'running' | 'passed' | 'failed'; /** Redacted end of the output. */ output: string }
/** One job of the manager's lineup. `after` holds the keys of jobs that must be safe first. */
export interface LineupJob { key: string; title: string; folder: string; task: string; play: 'research' | 'review' | 'free';
  after: string[]; check?: string;
  /** The owner approved exactly this content. */
  approved: boolean;
  /** The manager assigned it; the server starts it as soon as nothing blocks it. */
  assigned?: boolean;
  jobId?: string;
  /** Times the manager sent it back. */
  outs: number;
  /** Latest check of the job's current result; cleared when the player works on. */
  lastCheck?: CheckRun }
export interface TeamNote { id: string; from: 'owner' | 'manager'; text: string; at: number;
  /** A question from the manager that the owner has not answered yet. */
  open?: boolean }
export type TeamPhase = 'active' | 'review' | 'accepted' | 'broken' | 'stopped';
/** The owner's goal and the manager agent that runs it. One at a time. */
export interface TeamGoal { id: string; text: string; cwd: string; phase: TeamPhase;
  /** Job-runner id and Claude session of the manager agent. */
  managerId: string; sessionId?: string;
  /** The manager is mid-turn. */
  busy: boolean;
  lineup: LineupJob[];
  /** Goes up with every lineup change, so the owner approves the lineup they saw. */
  lineupVersion: number;
  notes: TeamNote[]; report?: string; error?: string;
  /** Messages for the manager that are not written to its session yet. */
  queue: string[];
  startedAt: number; updatedAt: number }

/** True when an open dugout item is the manager agent's to answer; everything else is the owner's. */
export function forManager(goal: TeamGoal | undefined, job: Pick<Job, 'goal'>, item: Pick<DugoutItem, 'kind'>): boolean {
  return item.kind !== 'permission' && !!goal && job.goal === goal.id && (goal.phase === 'active' || goal.phase === 'review');
}

export interface BallparkState { roster: RosterEntry[]; assignments: Assignment[]; unassigned: { id: string; updatedAt: number }[];
  jobs: Job[];
  goal?: TeamGoal;
  /** Recently stopped subagent child keys; late async tool events for them are ignored. */
  stoppedChildren?: { key: string; until: number }[];
  goalMemo?: Record<string, GoalMemo>;
  /** Added to the client copy only: the working folder the job form starts with (`ballpark.local.json`). */
  defaultCwd?: string;
  /** Added to the client copy only: the repos a ticket can map to (`repos` in `ballpark.local.json`). */
  ticketRepos?: { name: string; prefixes: string[]; bench: boolean }[] }
export interface HookEvent { hook_event_name: string; session_id: string; cwd?: string; tool_name?: string;
  prompt?: string; message?: string; notification_type?: string;
  ballpark_job?: string; agent_id?: string; agent_type?: string; tool_use_id?: string; permission_mode?: string;
  tool_input?: Record<string, unknown> }
