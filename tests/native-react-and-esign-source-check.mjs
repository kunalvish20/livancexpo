/** Source assertions only; real provider/end-to-end execution is separate. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const file=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=file('client/src/main.jsx'),build=file('scripts/build-site.mjs'),widget=file('client/src/VirtualOfficeDocuments.jsx'),mount=file('client/src/document-mount.jsx');
assert.match(app,/VirtualOfficeDocuments/);
assert.match(build,/documentPreview\.js/);
assert.match(mount,/createRoot\(host\)/);
for(const value of ['vo-doc-tab','company','centre','drafts.find','SAMPLE PREVIEW'])assert.ok(widget.includes(value),value);
const flow=file('server/vo-agreements.js'),sql=file('sql/021_virtual_office_signing.sql'),ui=file('client/src/VoAgreementSteps.jsx');
for(const value of ["status!=='paid'","kyc?.status!=='verified'",'accepted_at','DIGIO_AGREEMENT_LEGAL_APPROVED',"sign_type:'aadhaar'",'download/','signed_sha256','livance_activate_signed_virtual_office'])assert.ok(flow.includes(value),'Missing '+value);
for(const value of ['verified paid Virtual Office','k.status=\'verified\'','esign_verified_at','signed_storage_key','security definer','revoke all'])assert.ok(sql.toLowerCase().includes(value.toLowerCase()),'Missing '+value);
assert.match(ui,/Review|review/);
assert.match(ui,/Request Aadhaar eSign/);
console.log('PASS: Native React preview source, legal approval guards, paid KYC requirement, signed PDF retrieval and activation source wiring.');
console.log('NOTE: Source assertions do NOT replace provider sandbox tests, full Vite build or E2E tests.');
