import { readFileSync } from 'node:fs';
import { approvalModes, createTaskyOperations as createOperations } from '../src/tasky-operations.mjs';

export { approvalModes };

// The MCP server and local host read the skill's files from disk.
export function createTaskyOperations(options) {
  return createOperations({ readSkillFile: path => readFileSync(new URL(`../skills/personal-life-manager/${path}`, import.meta.url), 'utf8'), ...options });
}
