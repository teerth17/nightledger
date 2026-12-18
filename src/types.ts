export type Decision='fixed'|'failed'|'skipped'|'needs-human';
export interface SonarIssue{key:string;rule:string;title:string;component:string;type?:string;severity?:string;tags?:string[]}
export interface DiffStats{files:number;linesAdded:number;linesRemoved:number}
export interface TestResult{command:string;passed:boolean;durationMs:number}
export interface GateStatus{status:'green'|'red'|'unknown'}
export interface SonarCounts{open:number;total:number}
export interface LedgerEntry{timestamp:string;issueKey:string;rule:string;file:string;claim:string;branch:string|null;diff:DiffStats|null;testsBefore:TestResult[]|null;testsAfter:TestResult[]|null;sonarBefore:SonarCounts;sonarAfter:SonarCounts;gateBefore:GateStatus|null;gateAfter:GateStatus|null;decision:Decision;attempts:number;durationMs:number;idempotencyKey:string}
export type NewLedgerEntry=Omit<LedgerEntry,'timestamp'>;
