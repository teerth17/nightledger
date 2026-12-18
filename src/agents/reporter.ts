import {writeFileSync} from 'node:fs';
import type {Ledger} from '../ledger.js';
import {generateMorningReport} from '../report.js';
export interface ReporterInput{ledger:Ledger;outputPath:string}
export function runReporter(input:ReporterInput):void{
 const entries=input.ledger.readAll();
 writeFileSync(input.outputPath,generateMorningReport(entries));
}
