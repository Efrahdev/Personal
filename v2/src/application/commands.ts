import type { FinancialCommand } from './ports.js';
import { identifier, integer, keys, parseEvent, record, ValidationError } from '../domain/validation.js';
export function parseCommand(input: unknown): FinancialCommand {
  const v=record(input), base={operationId:identifier(v.operationId),expectedRevision:integer(v.expectedRevision,0)};
  switch(v.kind) {
    case 'save': keys(v,['operationId','expectedRevision','kind','event']); return {...base,kind:'save',event:parseEvent(v.event)};
    case 'delete': keys(v,['operationId','expectedRevision','kind','transactionId']); return {...base,kind:'delete',transactionId:identifier(v.transactionId)};
    default: throw new ValidationError('invalid-command-kind');
  }
}
