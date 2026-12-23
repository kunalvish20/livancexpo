// Shared navigation data for pre-rendered SEO pages and the React CRM shell.
// Keep menu text/URLs here so the public and account headers cannot drift.
// One shared navigation source for public SEO pages, admin and member React shell.
// Descriptions match the user-provided reference. Group labels are non-interactive.
export const SITE_MENUS = [
  {id:'workspaces',label:'Workspaces',href:'/workspaces',items:[
    {href:'/day-pass',title:'Day pass',description:'₹500 a day, walk in and work'},
    {href:'/meeting-rooms',title:'Meeting rooms',description:'₹100 per seat per hour, booked online'},
    {href:'/dedicated-seats',title:'Dedicated desk',description:'Your own desk, monthly'},
    {href:'/virtual-office',title:'Virtual office',description:'Address for GST and company registration'}
  ]},
  {id:'locations',label:'Locations',href:'/locations',items:[
    {group:'GURUGRAM',href:'/locations/nh-8',title:'Cyber City, Gurugram',description:'Near Cyber City and the Rapid Metro'},
    {group:'NEW DELHI',href:'/locations/ghitorni',title:'Ghitorni, New Delhi',description:'Near Ghitorni Metro, Yellow Line'},
    {href:'/locations',title:'All locations',description:'',all:true}
  ]}
];
export const SITE_NAV_LINKS = [
  {href:'/virtual-office',title:'Virtual Office'},
  {href:'/contact',title:'Contact'}
];
export const SITE_FOOTER_WORKSPACES = [
  {href:'/day-pass',title:'Day pass'},
  {href:'/meeting-rooms',title:'Meeting rooms'},
  {href:'/dedicated-seats',title:'Dedicated desks'},
  {href:'/virtual-office',title:'Virtual office'}
];
export const SITE_FOOTER_COMPANY = [
  {href:'/contact',title:'Contact'},
  {href:'/gallery',title:'Gallery'},
  {href:'/user-login',title:'Member login'}
];
export const SITE_FOOTER_LEGAL = [
  {href:'/terms',title:'Terms'},
  {href:'/refund-policy',title:'Refund Policy'},
  {href:'/privacy-policy',title:'Privacy Policy'}
];
