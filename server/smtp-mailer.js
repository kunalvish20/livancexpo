// Server-side SMTP transport. Never expose SMTP_USERNAME or SMTP_PASSWORD to the browser.
// Provider SMTP acceptance is NOT proof of inbox delivery.
import nodemailer from 'nodemailer';

export function smtpConfigured(env=process.env){
  const port=Number(env.SMTP_PORT);
  return Boolean(env.SMTP_HOST&&env.SMTP_USER&&env.SMTP_PASSWORD&&env.EMAIL_FROM&&Number.isInteger(port)&&[465,587].includes(port));
}

let transport;
let configurationKey='';
let nextSendAt=0;
let queue=Promise.resolve();
function getTransport(){
  if(!smtpConfigured())throw Object.assign(new Error('SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and EMAIL_FROM on the API server.'),{status:503});
  const host=process.env.SMTP_HOST,port=Number(process.env.SMTP_PORT);
  const cacheKey=[host,port,process.env.SMTP_USER,process.env.SMTP_PASSWORD].join('|');
  if(!transport||configurationKey!==cacheKey){
    configurationKey=cacheKey;
    transport=nodemailer.createTransport({host,port,secure:port===465,requireTLS:port===587,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},tls:{minVersion:'TLSv1.2',serverName:host},connectionTimeout:12000,greetingTimeout:12000,socketTimeout:20000,pool:false});
  }
  return transport;
}

export async function smtpSend({to,subject,text,html,unsubscribe,attachments}){
  const recipient=String(to||'').trim();
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient))throw Object.assign(new Error('Invalid email recipient'),{status:400});
  // Serialize SMTP requests and use a conservative interval per running API instance.
  // Actual account quotas and delivery policy remain enforced by the SMTP provider.
  const task=async()=>{
    const now=Date.now();
    const minInterval=Math.max(1000,Math.min(60000,Number(process.env.SMTP_SEND_INTERVAL_MS)||6000));
    if(nextSendAt>now)await new Promise(resolve=>setTimeout(resolve,nextSendAt-now));
    nextSendAt=Date.now()+minInterval;
    const options={from:process.env.EMAIL_FROM,to:recipient,subject:String(subject||'').slice(0,240),text:String(text||'').slice(0,12000),html:String(html||'').slice(0,32000)};
    if(unsubscribe&&/^https:\/\//.test(unsubscribe))options.list={unsubscribe:{url:unsubscribe}};
    if(attachments?.length)options.attachments=attachments.filter(a=>a?.filename&&Buffer.isBuffer(a.content)).slice(0,2);
    const result=await getTransport().sendMail(options);
    if(!result.accepted?.some(address=>address.toLowerCase()===recipient.toLowerCase()))throw Object.assign(new Error('SMTP server did not accept the recipient'),{status:502});
    return result.messageId||`smtp-${Date.now()}`;
  };
  const running=queue.then(task,task);
  queue=running.catch(()=>{});
  try{return await running}catch(error){
    // Do not reveal authentication secrets or the provider's raw failure response in the client.
    const out=Object.assign(new Error('SMTP delivery failed. Check server logs and email settings.'),{status:502});
    console.error('[SMTP]',error.code||error.name||'SMTP_ERROR');
    throw out;
  }
}
