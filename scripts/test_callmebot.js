const https = require('https');

const phone = '+918072698434';
const apikey = 'VXqxeHcNpYpR';
const text = encodeURIComponent('StashBook Test Alert: CallMeBot / TextMeBot connection test');

console.log('Testing TextMeBot API (https://api.textmebot.com/send.php)...');
const url1 = `https://api.textmebot.com/send.php?recipient=${encodeURIComponent(phone)}&apikey=${apikey}&text=${text}`;

https.get(url1, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('TextMeBot HTTP Status:', res.statusCode);
    console.log('TextMeBot Response Body:', data.trim());
  });
}).on('error', err => {
  console.error('TextMeBot Error:', err.message);
});

const phoneClean = phone.replace('+', '');
const url2 = `https://api.callmebot.com/whatsapp.php?phone=${phoneClean}&text=${text}&apikey=${apikey}`;
console.log('Testing CallMeBot API (https://api.callmebot.com/whatsapp.php)...');

https.get(url2, (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('CallMeBot HTTP Status:', res.statusCode);
    console.log('CallMeBot Response Body:', data.trim());
  });
}).on('error', err => {
  console.error('CallMeBot Error:', err.message);
});
