import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/server';
import { VERSION } from '../version.mjs';
import { APPROVAL_NOTE, LIMITS, MESSAGE_KINDS, PC, TASK_STATES } from './core.mjs';

// The eight tools a connector has on the Mesh port. This is the one dispatch of DevMate that does not go through the
// registry of runtime/service.mjs: the caller is the connector its credential names (http.mjs), never the owner, and
// every tool calls the Mesh Hub and nothing else. Nothing here reaches a project, a file, a command or an agent.

const key = z.string().min(1).max(200).regex(/^[A-Za-z0-9._:-]+$/).describe('A key of your own for this request. Sending the same request again with the same key returns the first answer (for 7 days); another request needs another key.');
const taskId = z.string().min(1).max(200).describe('The id mesh_task_create returned.');
const limit = most => z.number().int().min(1).max(most).optional();
const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const CONNECTOR_TOOLS = Object.freeze({
  mesh_targets: { title: 'Mesh targets', annotations: READS, shape: {},
    description: 'List the targets this connector may send tasks to: id, description, and whether the owner paused it. ' + APPROVAL_NOTE,
    run: (hub, connector) => hub.targetsFor(connector) },
  mesh_task_create: { title: 'Send a Mesh task', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    shape: { target: z.string().min(1).max(100).describe('A target id from mesh_targets.'), title: z.string().min(1).max(LIMITS.titleChars),
      instruction: z.string().min(1).max(LIMITS.instructionBytes).describe('What to do, at most 16 KB. The owner reads all of it before approving.'),
      deadline: z.string().max(40).optional().describe('When the task has to be done by (ISO 8601); a day from now if left out, at most 7 days.'), idempotencyKey: key },
    description: 'Send a task to a target. ' + APPROVAL_NOTE + ' Returns the task with its id; follow it with mesh_task_get or mesh_inbox.',
    run: (hub, connector, input) => hub.createTask(connector, input) },
  mesh_task_get: { title: 'Read a Mesh task', annotations: READS, shape: { taskId },
    description: 'Read one task this connector sent: where it stands, its times and, once it ended, its result (the agent\'s last answer and how many files it changed). A task sent before the owner\'s Mesh was put back from a copy or set up anew is answered task_epoch_void: send it again if it is still wanted. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.getTask(connector, input.taskId) },
  mesh_tasks: { title: 'List Mesh tasks', annotations: READS,
    shape: { state: z.enum(TASK_STATES).optional(), after: z.string().max(200).optional().describe('nextAfter of the page before.'), limit: limit(100) },
    description: 'List the tasks this connector sent, in the order they were sent. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.listTasks(connector, input) },
  mesh_task_cancel: { title: 'Cancel a Mesh task', annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    shape: { taskId, idempotencyKey: key },
    description: 'Cancel a task this connector sent. One that has not begun ends at once; one that runs is stopped, and ends when the owner\'s computer has confirmed that. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.cancelTask(connector, input) },
  mesh_inbox: { title: 'Mesh inbox', annotations: READS,
    shape: { after: z.number().int().min(0).optional().describe('Only for the next page: nextAfter of the page before.'), limit: limit(200) },
    description: 'What this connector has not acknowledged, by number (seq): the notifications about its tasks (rejected, completed, failed, canceled, unknown, resolved, each with the task\'s result and, where it did not complete, why in a sentence (detail); awaiting-quota: a usage limit of the owner\'s account stopped it, and it starts again by itself at quotaResetsAt, or fails as quota_exhausted where that is after its deadline) and the messages the owner\'s computer sent it (event message: from pc, kind note or task, subject, body, messageId; a task is answered with mesh_message_send naming it as replyTo). One that is not acknowledged is given again; acknowledge with mesh_ack. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.inbox(connector, input) },
  mesh_message_send: { title: 'Send the owner\'s computer a message', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    shape: { to: z.literal(PC).describe('pc: the owner\'s computer.'), kind: z.enum(MESSAGE_KINDS).describe('note: something to know; task: something to do.'),
      subject: z.string().min(1).max(LIMITS.subjectChars), body: z.string().min(1).max(LIMITS.messageBytes).describe('At most 16 KB.'),
      replyTo: z.string().min(1).max(200).optional().describe('The messageId of the message from pc this answers.'), idempotencyKey: key },
    description: 'Send the owner\'s computer a message, for the owner to read there. It runs nothing and starts no agent: what is to be done on that computer is sent as a task (mesh_task_create). At most ' + LIMITS.messagesPerDay + ' a day. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.messageFromConnector(connector, input) },
  mesh_ack: { title: 'Acknowledge Mesh notifications', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    shape: { upTo: z.number().int().min(0).describe('The seq of the last notification that was read; it and every one before it are acknowledged.') },
    description: 'Acknowledge the notifications up to a number: they are not given again. ' + APPROVAL_NOTE,
    run: (hub, connector, input) => hub.ack(connector, input) }
});

const answer = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });
const failed = error => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ code: error.code || 'mesh_error', message: error.code ? error.message : 'The Mesh could not answer this call.' }) }] });

// The tools of one connector. Every call looks the connector up again (a credential revoked meanwhile is nobody).
export function createConnectorServer(hub, connectorId) {
  const server = new McpServer({ name: 'devmate-mesh', title: 'DevMate Mesh', version: VERSION }, { instructions: 'DevMate Mesh: send tasks to the coding agents of the owner\'s computer and receive their results. ' + APPROVAL_NOTE });
  for (const [name, tool] of Object.entries(CONNECTOR_TOOLS)) {
    server.registerTool(name, { title: tool.title, description: tool.description, inputSchema: z.object(tool.shape).strict(), annotations: tool.annotations }, async input => {
      try { return answer(tool.run(hub, connectorId, input)); }
      catch (error) { return failed(error); }
    });
  }
  return server;
}
