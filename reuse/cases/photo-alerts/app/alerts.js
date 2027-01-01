import twilio from 'twilio';

const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

// Sends a picture message (MMS) and lets Twilio report back when it is delivered.
export const sendPhoto = (to, photoUrl) => client.messages.create({
  from: process.env.TWILIO_US_NUMBER,
  to,
  body: 'Motion at your front door',
  mediaUrl: [photoUrl],
  statusCallback: 'https://example.com/delivered',
});
