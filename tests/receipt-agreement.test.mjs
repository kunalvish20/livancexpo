import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {fillAgreement} from '../server/agreement-pdf.js';
import {buildGuestPdf} from '../server/pdf-receipt.js';
import {smtpSend} from '../server/smtp-mailer.js';
import nodemailer from 'nodemailer';
const pdf=await PDFDocument.create(),page=pdf.addPage(),form=pdf.getForm();
let y=700;
for(const key of ['customer_name','company_name','service_centre','booking_reference','plan','duration_months','amount_paid_inr','addons']){
 form.createTextField(key).addToPage(page,{x:20,y,width:450,height:24});y-=40;
}
const row={guest_name:'Test Buyer',guest_email:'test@example.org',kind:'virtual_office',id:'fixture',amount_paise:100,selection:{business:'Test Ltd',centre:'gurugram',params:{months:12,plan:'gst'}}};
const output=await fillAgreement(await pdf.save(),row);
assert.equal((await PDFDocument.load(output)).getForm().getFields().length,0);
const file=await buildGuestPdf(row,{document_type:'payment_receipt',document_no:1});
assert.equal(file.content.slice(0,5).toString(),'%PDF-');
Object.assign(process.env,{SMTP_HOST:'test.invalid',SMTP_PORT:'587',SMTP_USER:'test',SMTP_PASSWORD:'test',EMAIL_FROM:'test@example.org'});
const transport=nodemailer.createTransport({streamTransport:true,buffer:true});
nodemailer.createTransport=()=>({async sendMail(msg){
 const {message}=await transport.sendMail(msg);
 assert.match(message.toString(),/Content-Type: application\/pdf/i);
 return {accepted:[msg.to],messageId:'mock-accepted'};
}});
assert.equal(await smtpSend({to:row.guest_email,subject:'Test',text:'Receipt',html:'Receipt',attachments:[{filename:file.filename,content:file.content,contentType:'application/pdf'}]}),'mock-accepted');
console.log('PASS filled PDF, flattened fields, receipt MIME, simulated SMTP acceptance');
