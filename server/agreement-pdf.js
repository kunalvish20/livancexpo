import {PDFDocument} from 'pdf-lib';
import {createHash} from 'node:crypto';
export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export async function fillAgreement(bytes,order){
 const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
 const form=pdf.getForm(),s=order.selection;
 const values={customer_name:order.guest_name,company_name:s.business,service_centre:s.centre,
 booking_reference:order.id,plan:s.params.plan,duration_months:s.params.months,
 amount_paid_inr:(order.amount_paise/100).toFixed(2),addons:s.params.addons?.join(', ')||'None'};
 for(const [name,value] of Object.entries(values)){
  if(value==null||!String(value).trim())throw Error('Missing agreement field '+name);
  form.getTextField(name).setText(String(value));
 }
 form.flatten();
 return Buffer.from(await pdf.save());
}
