import type { CalendarDate } from './date.js';
import { calendarDate } from './date.js';
import { cardReport, type StatementWindow, type StatementAssignment } from './card-statements.js';
import type { Account, JournalRevision } from './contracts.js';
import { identifier, integer, requireValid } from './validation.js';
export const reminderPolicy={hours:[9,15,21] as const,leadHours:72,overdueDays:45};
export interface ReminderState {readonly key:string;readonly dismissed:boolean;readonly done:boolean;readonly snoozeUntil:number|null;}
export interface DeliveryIntent {readonly key:string;readonly reminderKey:string;readonly recipientId:string;readonly due:CalendarDate;readonly slot:string;}
/** Pure planner. Trusted server supplies the current time and recipient authorisation.
 * End of due day and scheduling windows use Asia/Kolkata (fixed UTC+05:30). */
export function planCardReminders(input:{history:readonly JournalRevision[];accounts:ReadonlyMap<string,Account>;cardId:string;windows:readonly StatementWindow[];assignments:readonly StatementAssignment[];recipientId:string;nowMs:number;states:readonly ReminderState[];alreadyAttempted:ReadonlySet<string>}){
  const {history,accounts,cardId,windows,assignments,recipientId,nowMs,states,alreadyAttempted}=input;identifier(recipientId);integer(nowMs,0);
  const local=new Date(nowMs+330*60000),asOf=calendarDate(local.toISOString().slice(0,10)),hour=local.getUTCHours();
  const slotHour=[...reminderPolicy.hours].reverse().find(h=>h<=hour);if(slotHour===undefined)return [];
  const slot=asOf+'T'+String(slotHour).padStart(2,'0');
  // Do not infer zero debt from an empty/uncovered card history.
  requireValid(windows.some(w=>w.start<=asOf&&w.statementDate>=asOf),'missing-current-statement');
  const report=cardReport(history,accounts,cardId,windows,assignments,asOf),byKey=new Map<string,ReminderState>();
  for(const s of states){requireValid(typeof s.key==='string'&&!byKey.has(s.key)&&typeof s.dismissed==='boolean'&&typeof s.done==='boolean','invalid-reminder-state');if(s.snoozeUntil!==null)integer(s.snoozeUntil,0);byKey.set(s.key,s);}
  const result:DeliveryIntent[]=[];
  for(const statement of report.statements){if(!statement.closed||statement.outstanding<=0)continue;
    const dueMs=Date.parse(statement.dueDate+'T23:59:59+05:30'),left=dueMs-nowMs;if(left>reminderPolicy.leadHours*3600000||left< -reminderPolicy.overdueDays*86400000)continue;
    const reminderKey=JSON.stringify([cardId,statement.id,statement.dueDate,recipientId]),state=byKey.get(reminderKey);if(state?.dismissed||state?.done||(state?.snoozeUntil??0)>nowMs)continue;
    const key=JSON.stringify([reminderKey,slot,'push']);if(alreadyAttempted.has(key))continue;
    result.push({key,reminderKey,recipientId,due:statement.dueDate,slot});
  }
  return result;
}
