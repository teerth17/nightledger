import {writeFileSync} from 'node:fs';
import {latestEntryPerIssue,type Ledger} from '../ledger.js';
import {generateMorningReport} from '../report.js';
export interface ReporterInput{ledger:Ledger;outputPath:string}
export function runReporter(input:ReporterInput):void{
 const entries=latestEntryPerIssue(input.ledger.readAll());
 writeFileSync(input.outputPath,generateMorningReport(entries));
}
