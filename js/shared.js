export const AREAS = ['North', 'Northeast', 'Northwest', 'South', 'Southeast', 'Southwest',
  'Beaverton', 'Gresham', 'Hillsboro', 'Lake Oswego', 'Milwaukie', 'Tigard', 'Vancouver, WA'];

// `ok` matches private.chat_link_ok in supabase/schema.sql.
export const CHAT = {
  signal: { name: 'Signal', ok: /^https:\/\/signal\.me\/#(eu|p)\/[A-Za-z0-9_+=.%-]+$/, example: 'https://signal.me/#eu/…',
    help: 'In Signal, open Settings, tap your profile, then your username, and copy its link.' },
  whatsapp: { name: 'WhatsApp', ok: /^https:\/\/wa\.me\/[A-Za-z0-9/]+$/, example: 'https://wa.me/15035550100',
    help: 'Use wa.me/ followed by your number with country code, digits only.' },
  telegram: { name: 'Telegram', ok: /^https:\/\/t\.me\/[A-Za-z0-9_+/]+$/, example: 'https://t.me/yourname',
    help: 'Use t.me/ followed by your Telegram username.' },
  discord: { name: 'Discord', ok: /^https:\/\/discord\.com\/users\/[0-9]+$/, example: 'https://discord.com/users/123456789',
    help: 'Use discord.com/users/ followed by your numeric user ID.' },
  messenger: { name: 'Messenger', ok: /^https:\/\/m\.me\/[A-Za-z0-9.]+$/, example: 'https://m.me/yourname',
    help: 'Use m.me/ followed by your Facebook username.' },
  other: { name: 'Another app', ok: /^https:\/\/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(\/[^\s"<>]*)?$/, example: 'https://…',
    help: 'Paste any https link that lets someone message you.' },
};

export const chatOk = (app, link) => link.length <= 300 && !!CHAT[app]?.ok.test(link);

// True when the link itself gives away a phone number.
export const showsPhone = (app, link) =>
  (app === 'whatsapp' && /^https:\/\/wa\.me\/\d/.test(link)) ||
  (app === 'signal' && link.startsWith('https://signal.me/#p/')) ||
  (app === 'telegram' && /^https:\/\/t\.me\/\+\d/.test(link));

const plain = s => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// Every word must appear somewhere; no area chosen means everywhere.
export function search(skills, query, area) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return skills.filter(s => {
    if (area && s.member.area !== area) return false;
    const text = plain([s.title, s.details, s.member.name, s.member.area, s.member.neighborhood].join(' '));
    return words.every(w => text.includes(w));
  });
}
