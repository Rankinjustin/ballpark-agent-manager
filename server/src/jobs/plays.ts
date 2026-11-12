import type { Play } from '@bb/shared';

const RULES: Record<Play, string> = {
  research: 'This is a Research play: read-only. Never edit files; investigate and report.',
  review: 'This is a Review play: read-only. Review the changes on the given branch (or the working tree) for bugs and risky changes, and report findings with file:line. Never edit files.',
  free: 'This is a Free play: do the task. Before any file change, call `submit_plan` and wait for approval.',
  // Plan 3 Task C writes the full Work-a-ticket rules (worktree, request_test, no commits).
  ticket: 'This is a Work-a-ticket play.',
};

const TAIL = 'You are a player in the Brewers Ballpark. Use ask_manager for any question for the manager (the person running the ballpark); never guess. '
  + 'Call report_step at each step. When finished, give a final report that states plainly what is unverified. '
  + 'Only end your turn when the job is done. Ask questions only through ask_manager, never in plain text.';

/** The text of a job's play.md, appended to Claude Code's system prompt. */
export function playPrompt(play: Play, task: string): string {
  return `${RULES[play]}\n\nThe job: ${task}\n\n${TAIL}\n`;
}
