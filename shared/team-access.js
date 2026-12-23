// The one list of admin sections. The server checks it, the admin panel draws it, and
// the database function lv_can() uses the same keys.
export const SECTIONS=[
 {key:'leads',label:'Leads & renewals',view:'See leads, follow-ups and notes',edit:'Add, update and assign leads'},
 {key:'customers',label:'Customers',view:'See customer names, email and phone',edit:'Add internal notes'},
 {key:'bookings',label:'Room schedule & bookings',view:'See bookings',edit:'Confirm, reject or cancel bookings'},
 {key:'virtual_offices',label:'Virtual office orders',view:'See virtual office orders and amounts',edit:'Resend their receipts'},
 {key:'payments',label:'Orders & invoices',view:'See every payment',edit:'Resend receipts and recheck payments'},
 {key:'kyc',label:'Clients & KYC',view:'See each client and their stage',edit:'Open Aadhaar and PAN details, documents, approve and restart KYC',sensitive:true},
 {key:'tickets',label:'Support tickets',view:'See tickets and customer names',edit:'Create tickets and change their status'},
 {key:'email',label:'Email',view:'See sent emails',edit:'Send emails to customers and leads'},
 {key:'catalogue',label:'Meeting rooms & seats',view:'See rooms and capacity',edit:'Change rooms and seats on the website'},
 {key:'discounts',label:'Discount codes',view:'See codes',edit:'Create codes and turn them on or off'},
 {key:'targets',label:'Revenue & targets',view:'See monthly revenue',edit:'Set the monthly target'},
 {key:'accounts',label:'Revenue & accounts',view:'See expenses and receivables',edit:'Record expenses and invoices'}
];
const KEYS=SECTIONS.map(x=>x.key);
export const PRESETS=[
 {name:'Sales',permissions:{leads:'edit',customers:'view',email:'edit'}},
 {name:'Front desk',permissions:{leads:'view',customers:'view',bookings:'edit',tickets:'edit'}},
 {name:'KYC & virtual office',permissions:{customers:'view',virtual_offices:'edit',kyc:'edit',tickets:'edit'}},
 {name:'Accounts',permissions:{payments:'edit',virtual_offices:'view',targets:'view',accounts:'edit'}}
];
/** Keeps only known sections with "view" or "edit". */
export const cleanPermissions=value=>Object.fromEntries(KEYS.filter(k=>['view','edit'].includes(value?.[k])).map(k=>[k,value[k]]));
/** person: {role, permissions}. Admins may do everything; staff only what was switched on. */
export function can(person,section,level='view'){
 if(person?.role==='admin')return true;
 if(person?.role!=='staff')return false;
 const has=person.permissions?.[section];
 return has==='edit'||level==='view'&&has==='view';
}
