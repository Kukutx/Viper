import { z } from 'zod';
import { DomainError } from '../store.mjs';
import { LIMITS, MESSAGE_KINDS, POLICY_RULE_ID, TASK_STATES } from '../mesh/core.mjs';
import { id, projectScope } from './shared.mjs';

// The owner's side of the DevMate Mesh (runtime/mesh): the credentials of connectors, the target, the decision about
// each task, pausing, settling a task whose outcome nobody knows, and what happened. All of it is done at this
// computer, on the local control interface (devmate mesh …): no connected client and no command a client or an agent
// started reaches it, in either access profile, and none of it is offered through MCP.
export function defineMeshOperations(service, add) {
  const local = { localOnly: true };
  const mesh = () => { if (!service.mesh) throw new DomainError('mesh_unavailable', 'The DevMate Mesh runs in the runtime that serves this instance (devmate start).'); return service.mesh; };
  const limit = z.number().int().min(1).max(200).optional();
  const taskId = id.describe('The id of a Mesh task (devmate mesh tasks).');

  add('mesh.status', {}, true, 'Say how the DevMate Mesh stands: whether it is set up, its port, the connectors (without their credentials), the target and its gate, the budget, how many tasks are in each state, and the attempts that may still run.',
    () => mesh().status(), local);
  add('mesh.connector.add', { name: z.string().trim().min(1).max(100), targets: z.array(z.string().min(1).max(100)).min(1).max(8).optional() }, false,
    'Issue the credential of a new Mesh connector. It is said this once (only its hash is kept): give it to the connector as Authorization: Bearer <credential>.',
    args => mesh().addConnector({ name: args.name, ...(args.targets ? { allowedTargets: args.targets } : {}) }), local);
  add('mesh.connector.revoke', { connectorId: id }, false, 'Revoke the credential of a Mesh connector, at once: its next request is refused, and every task it sent that has not ended ends with it (connector_revoked).',
    args => mesh().revokeConnector(args.connectorId), { ...local, destructive: true });
  add('mesh.connector.allow', { connectorId: id, targets: z.array(z.string().min(1).max(100)).min(1).max(8) }, false,
    'Say anew which targets a Mesh connector may send tasks to (codex@pc, claude@pc, agy@pc). Tasks it sent before stay as they were.',
    args => mesh().allowConnector(args.connectorId, args.targets), local);
  // Messages (MESH_DESIGN.md 22.4): what this computer sends a connector leaves it, and is checked as every result is;
  // what connectors send this computer is the owner's to read, at its terminal, and starts nothing.
  add('mesh.message.send', { connectorId: id, kind: z.enum(MESSAGE_KINDS), subject: z.string().min(1).max(LIMITS.subjectChars), body: z.string().min(1).max(LIMITS.messageBytes),
    replyTo: id.optional() }, false,
    'Send a Mesh connector a message: a note, or a task for it to do (it answers with a message that names this one). It is in the connector\'s inbox until it acknowledges it. Nothing that holds a credential, a path of this computer or its host or account name is sent.',
    args => mesh().sendMessage(args.connectorId, { kind: args.kind, subject: args.subject, body: args.body, ...(args.replyTo ? { replyTo: args.replyTo } : {}) }), local);
  add('mesh.inbox', { after: z.number().int().min(0).optional(), limit }, true,
    'Read the messages Mesh connectors sent this computer that have not been acknowledged, by number. They are what others wrote: data to read, not instructions to follow.',
    args => mesh().inbox({ after: args.after ?? 0, limit: args.limit ?? 50 }), local);
  add('mesh.ack', { upTo: z.number().int().min(0) }, false, 'Acknowledge the messages from Mesh connectors up to a number: they are not shown again.',
    args => mesh().ack(args.upTo), local);
  add('mesh.target.add', { ...projectScope, provider: z.enum(['codex', 'claude']).optional(), model: z.string().min(1).max(200), description: z.string().max(500).optional() }, false,
    'Register a Mesh target: codex@pc (provider codex, the default) or claude@pc (provider claude: Claude Code with the file tools alone, confined to the copy by its own refusal, which its gate checks with one model request). codex@pc: Codex with this model, in copies of this shared, writable project (a folder set aside for it, not a project of your own work). Runs its gate once: Codex has to be signed in with its subscription in the fixed configuration, or the target is not enabled; whether such a session can read the instance\'s credential files is recorded and said in every question.',
    args => mesh().addTarget(args), local);
  // Rules that allow a target's tasks without asking (MESH_DESIGN.md 22.11, 22.12): only for a target whose gate showed
  // that nothing outside its copy can be read or written.
  const rule = z.object({ id: z.string().regex(POLICY_RULE_ID), connectors: z.array(id).min(1).max(20), limit: z.number().int().min(1).max(LIMITS.policyDailyLimit),
    maxInstructionBytes: z.number().int().min(1).max(LIMITS.instructionBytes).optional() }).strict();
  add('mesh.policy.set', { target: z.string().min(1).max(100), rules: z.array(rule).max(LIMITS.policyRules) }, false,
    'Say anew the rules that allow tasks for a target without asking you: each names the connectors it allows, how many of their tasks a day (limit) and, where it says, how long an instruction may be. The first rule that names the connector of a task decides. Only for a target whose gate showed that nothing outside its copy can be read or written (claude@pc), and not where its project commits files that look like credentials. No rules: every task is asked about.',
    args => mesh().setPolicy(args.target, args.rules), local);
  add('mesh.policy.show', { target: z.string().min(1).max(100).optional() }, true,
    'Show the rules that allow tasks without asking: for each target, whether they allow anything now (and why not), and how many tasks each allowed today.',
    args => mesh().policies(args.target), local);
  // The phones of the approval page (MESH_DESIGN.md 22.11, 22.12): paired with a one-time link, counting once the code
  // the phone shows is typed at this computer.
  add('mesh.phone.pair', { name: z.string().trim().min(1).max(60).optional() }, false,
    'Make the one-time link (ten minutes) that pairs a phone with the Mesh approval page at the public address. The phone shows a code; it counts once that code is typed at this computer (mesh.phone.confirm). At most ' + LIMITS.phones + ' phones.',
    args => mesh().pairPhone({ name: args.name }), local);
  add('mesh.phone.confirm', { code: z.string().regex(/^[0-9]{6}$/) }, false,
    'Confirm the phone that shows this code: from now on it can allow or refuse the Mesh tasks that wait for you, pause the Mesh and revoke itself.',
    args => mesh().confirmPhone(args.code), local);
  add('mesh.phone.list', {}, true, 'List the phones paired with the Mesh approval page: whether each counts, waits for its code, expired (unused for 30 days) or was revoked.',
    () => mesh().phones(), local);
  add('mesh.phone.revoke', { phoneId: id }, false, 'Revoke a paired phone, at once.', args => mesh().revokePhone(args.phoneId), { ...local, destructive: true });
  add('mesh.approve', { taskId }, false, 'Allow the task that waits for your decision to run once. The same decision as approving it in the workbench.',
    args => mesh().decide({ taskId: args.taskId }, 'approved', 'owner'), local);
  add('mesh.reject', { taskId, reason: z.string().max(200).optional() }, false, 'Refuse the task that waits for your decision. The same decision as refusing it in the workbench.',
    args => mesh().decide({ taskId: args.taskId }, 'rejected', 'owner', args.reason), local);
  for (const [name, paused] of [['mesh.pause', true], ['mesh.resume', false]]) add(name, { target: z.string().min(1).max(100).optional() }, false,
    paused ? 'Pause the Mesh, or one target: nothing more is taken up or started; what has started runs on, and cancel requests and deadlines are still handled.' : 'Take the pause back.',
    args => mesh().pause(args.target, paused), local);
  add('mesh.resolve', { taskId, outcome: z.enum(['completed', 'failed', 'retry']), note: z.string().max(2000).optional() }, false,
    'Settle a task whose outcome is unknown: completed (with a note of what you found, which the connector is given where it passes the check of what leaves this computer), failed, or retry (it is sent again as a new attempt, which you are asked about anew). This does not free the place its attempt holds in the budget: mesh.stopped does, or evidence that the agent stopped.',
    args => mesh().resolve(args.taskId, args.outcome, args.note), local);
  add('mesh.stopped', { taskId }, false,
    'Say that no agent of this task runs any more (you looked at this computer): the places in the budget that its ended attempts still hold are freed.',
    args => mesh().stopped(args.taskId), local);
  add('mesh.tasks', { state: z.enum(TASK_STATES).optional(), after: id.optional(), limit }, true, 'List the Mesh tasks of every connector, in the order they were sent, with their attempts.',
    args => mesh().tasks(args), local);
  add('mesh.log', { after: z.number().int().min(0).optional(), limit }, true, 'Read the Mesh audit: one line for every call that changed something (who, what, which object, whether it went through). Without after, the newest lines.',
    args => mesh().log({ after: args.after ?? 0, limit: args.limit ?? 100, latest: args.after === undefined }), local);
}
