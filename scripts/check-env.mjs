import {localRupee,digioIssue,trial,dedicatedSandbox,localEnvLoaded} from '../server/env.js';
import {checkoutMode,checkoutSetupIssue} from '../server/checkout.js';
import {guestSetupIssue} from '../server/guest-checkout.js';
import {agreementConfigured} from '../server/vo-agreements.js';
console.log('.env.local:',localEnvLoaded?'loaded':'not found (using .env or system values)');
if(trial)console.log('Digio credentials:',digioIssue()||('pair present ('+(dedicatedSandbox?'DIGIO_SANDBOX_*':'DIGIO_*')+')'));
const issues=[];
const issue=checkoutSetupIssue()||guestSetupIssue();
if(issue)issues.push(issue);if(digioIssue()&&digioIssue()!==issue)issues.push(digioIssue());
if(!trial&&!agreementConfigured())issues.push('Virtual Office and Desk require approved agreement configuration.');
if(checkoutMode==='live'){
 for(const centre of ['GURUGRAM','GHITORNI']){
  for(const prefix of ['DESK_MONTHLY_INR_','DESK_CAPACITY_']){
   const value=Number(process.env[prefix+centre]);
   if(!Number.isSafeInteger(value)||value<1||(prefix.includes('CAPACITY')&&value>10000))issues.push('Check '+prefix+centre);
  }
 }
 if(!localRupee()&&(process.env.CRON_SECRET||'').length<24)issues.push('Use a random CRON_SECRET of at least 24 characters for receipt retries.');
}
console.log('Digio:',process.env.DIGIO_ENV);
console.log('Checkout:',process.env.CHECKOUT_AMOUNT_INR||'catalogue','INR');
if(localRupee())console.warn('REAL INR 1 payments. Keep this tab open if email and webhook are off.');
if(trial)console.log('Agreements: sandbox samples. No production approval required.');
for(const problem of issues)console.error(problem);
console.log('Mode:',checkoutMode,'|',issues.length?'Setup incomplete':'Configuration format OK','| No external requests or credentials tested.');
process.exitCode=issues.length?1:0;
