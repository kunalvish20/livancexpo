// Safe configuration check; no email is sent.
import 'dotenv/config';
import {config as dotenv} from 'dotenv';
dotenv({path:'.env.local',override:true,quiet:true});
import {smtpConfigured} from '../server/smtp-mailer.js';
const port=Number(process.env.SMTP_PORT);
const valid= smtpConfigured();
console.log(JSON.stringify({smtpReady:valid,hostSet:!!process.env.SMTP_HOST,port:port||null,usernameSet:!!process.env.SMTP_USER,passwordSet:!!process.env.SMTP_PASSWORD,fromSet:!!process.env.EMAIL_FROM,sendIntervalMs:Number(process.env.SMTP_SEND_INTERVAL_MS)||6000},null,2));
if(!valid)process.exitCode=1;
