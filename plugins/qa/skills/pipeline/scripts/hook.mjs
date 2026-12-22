#!/usr/bin/env node
/**
 * The pipeline's hooks: one script for SessionStart, SubagentStart, SubagentStop, Stop, PreCompact, and SessionEnd.
 * Each reads the hook input as JSON on stdin and acts only in a project with qa/profile.yaml and a pipeline that is
 * running or waiting, holding qa/state/.lock while it changes the state. On any problem it exits 0 and prints
 * nothing, so a hook never breaks a session.
 *   SessionStart   tells the session where the engagement stands, so it resumes there
 *   SubagentStart  gives a specialist the stage and the paths of the work item's files
 *   SubagentStop   retries missing specialist outputs at most twice, leaves parallel checks to the lead
 *   Stop           at autonomy L1 or above, sends the session that drives the pipeline on to the next stage
 *   PreCompact     checkpoints the state
 *   SessionEnd     for the session that drives the pipeline, adds a ledger line with time and tokens per stage to
 *                  qa/state/<file>.md; a finished engagement gets its last line once
 * No npm dependencies: plugins run on the user's machine as shipped.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { activeState, addTokens, advance, allStates, autonomyOf, continueDecision, describe, ledgerLine, loadPipelines, saveState, withStateLock } from './pipeline.mjs';

const SEND_BACK = 2;
// A specialist that never reported back stops counting as running after this long.
const RUNNING_FOR = 2 * 60 * 60 * 1000;
// Hook processes read the clock a moment apart, and a VM's clock can step back: allow that much, not a planted date.
const CLOCK_SKEW = 60 * 1000;
const stillRunning = (state, now) =>
  (state.running ?? []).filter((entry) => {
    const elapsed = Date.parse(now) - Date.parse(entry?.started);
    return elapsed > -CLOCK_SKEW && elapsed < RUNNING_FOR;
  });

/**
 * Total tokens in a transcript, from the usage of each assistant message. Claude Code writes a message as one line
 * per content block, each with the message's usage, so each message id counts once.
 */
function transcriptTokens(path) {
  if (!path || !existsSync(path)) return 0;
  const byMessage = new Map();
  let unnamed = 0;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    try {
      const message = JSON.parse(line).message ?? {};
      const usage = message.usage ?? {};
      const tokens = (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
      if (message.id) byMessage.set(message.id, tokens);
      else unnamed += tokens;
    } catch {
      // A line that is not JSON adds nothing.
    }
  }
  return unnamed + [...byMessage.values()].reduce((sum, tokens) => sum + tokens, 0);
}

/**
 * Adds the tokens a transcript gained since this hook last read it to the current stage. Counts are kept under the
 * transcript's session id, because the state is committed and a full path would name the person's home folder.
 */
function countTokens(state, path) {
  if (!path) return state;
  const session = basename(path, '.jsonl');
  state.seen ??= {};
  const total = transcriptTokens(path);
  addTokens(state, Math.max(0, total - (state.seen[session] ?? 0)));
  state.seen[session] = total;
  return state;
}

const context = (event, text) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });
const agentName = (type) => String(type ?? '').replace(/^[\w-]+:/, '');
// Only a session that has worked the pipeline is driven by it; other sessions in the project are left alone.
const drives = (path) => Boolean(path) && existsSync(path) && readFileSync(path, 'utf8').includes('pipeline.mjs');

function paths(root, state) {
  const candidates = [
    `qa/basis/${state.file}.md`,
    `qa/basis/${state.file}.review.md`,
    'qa/risk-register.md',
    `qa/cases/${state.file}.md`,
    `qa/plans/${state.file}.md`,
    'qa/trace.json',
    'qa/runs/',
    `qa/reports/${state.file}.md`,
  ];
  return candidates.filter((path) => existsSync(join(root, path)));
}

/** At the end of the session that drove the pipeline: its tokens, and a ledger line. A finished engagement gets one. */
function sessionEnd(root, input, manifest, now) {
  if (!drives(input.transcript_path)) return null;
  const finished = allStates(root, manifest)
    .filter((state) => (state.status === 'done' || state.status === 'stopped') && !state.ledger_closed)
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  const state = activeState(root, manifest) ?? finished[0];
  if (!state) return null;
  const counted = countTokens(state, input.transcript_path);
  if (counted.status === 'done' || counted.status === 'stopped') counted.ledger_closed = true;
  saveState(root, counted);
  appendFileSync(join(root, 'qa', 'state', `${counted.file}.md`), `${ledgerLine(counted, now)}\n`);
  return null;
}

function handle(input) {
  const root = input.cwd;
  if (typeof root !== 'string' || !existsSync(join(root, 'qa', 'profile.yaml')) || !existsSync(join(root, 'qa', 'state'))) return null;
  // Hooks for parallel specialists fire together: each reads, changes, and saves the state while holding the lock.
  return withStateLock(root, () => handleLocked(root, input));
}

function handleLocked(root, input) {
  const manifest = loadPipelines();
  const now = new Date().toISOString();
  const event = input.hook_event_name;
  if (event === 'SessionEnd') return sessionEnd(root, input, manifest, now);
  const state = activeState(root, manifest);
  if (!state) return null;

  if (event === 'SessionStart') {
    return context(event, `Alchemist-QA: ${describe(root, state, manifest)} Resume there with the pipeline skill's \`next\`.`);
  }
  const stage = manifest.pipelines[state.pipeline].stages.find((candidate) => candidate.id === state.stage);
  const owns = stage.agent === agentName(input.agent_type);
  if (event === 'SubagentStart') {
    // Remember the specialist, so Stop waits for it instead of spending the stage's attempts.
    saveState(root, { ...state, running: [...stillRunning(state, now), { id: input.agent_id ?? input.agent_type, started: now }] });
    const files = paths(root, state).join(', ');
    // A repair or a progress report can belong to a different role. Its packet sets the task.
    let brief = `Engagement ${state.item}, stage ${stage.id}.`;
    if (owns && stage.parallel) {
      brief += ' Cover your assigned capability in risk order. Return the run path and any failures.';
    } else if (owns) {
      brief = describe(root, state, manifest);
    }
    return context(event, `Alchemist-QA: ${brief} Work item files: ${files}.`);
  }
  if (event === 'SubagentStop') {
    const counted = countTokens(state, input.agent_transcript_path);
    const id = input.agent_id ?? input.agent_type;
    // Without an agent id, several engineers can share the same fallback name.
    const remaining = stillRunning(counted, now);
    const index = remaining.findIndex((running) => running.id === id);
    if (index !== -1) remaining.splice(index, 1);
    // Only the lead can write the review ledger, after the read-only reviewer returns.
    // An empty running list can mean the next engineer hasn't started yet.
    // The lead runs `next` once every call in the parallel batch has returned.
    if (!owns || stage.parallel || stage.exit.includes('review-recorded')) {
      saveState(root, { ...counted, running: remaining });
      return null;
    }
    const assessment = advance(root, counted, manifest, now);
    const current = assessment.state;
    const entry = current.stages[current.stage];
    if (current.status === 'running' && current.stage === stage.id && (entry.sent_back ?? 0) < SEND_BACK) {
      entry.sent_back = (entry.sent_back ?? 0) + 1;
      saveState(root, current);
      return { decision: 'block', reason: `${describe(root, current, manifest, assessment)} Finish the missing work before you return.` };
    }
    saveState(root, { ...current, running: remaining });
    return null;
  }
  if (event === 'Stop') {
    if (!drives(input.transcript_path)) return null;
    // A specialist is still working: the session waits for it, and that is not a failed attempt at the stage.
    if (stillRunning(state, now).length > 0) return null;
    const decision = continueDecision(root, countTokens(state, input.transcript_path), manifest, { autonomy: autonomyOf(root), now });
    return decision.block ? { decision: 'block', reason: decision.reason } : null;
  }
  if (event === 'PreCompact') {
    saveState(root, { ...state, checkpoint: now });
    return null;
  }
  return null;
}

try {
  const output = handle(JSON.parse(readFileSync(0, 'utf8')));
  if (output) process.stdout.write(JSON.stringify(output));
} catch {
  // The pipeline's hooks guide a session; they must never break one.
}
process.exit(0);
