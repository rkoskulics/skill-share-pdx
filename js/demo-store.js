// Stands in for Supabase with made-up people, kept in this browser only.
const KEY = 'skillshare-demo-2';
const DEMO_CODE = '123456';
const ORGANIZER = 'organizer@example.com';

const P = [
  ['organizer', 'Jordan Ellis', 'Southeast', 'Montavilla', 'signal', 'https://signal.me/#eu/sample-jordan', ['Bike flat repair', 'Patch a tube, swap a tire and true a wobbly wheel. Bring your bike; I have tools and a stand.']],
  ['maya', 'Maya Okafor', 'Northeast', 'Alberta Arts', 'signal', 'https://signal.me/#eu/sample-maya', ['Sourdough from scratch', 'We mix, fold and shape a loaf together, and you go home with starter and a schedule that fits a workday.'], ['Knife sharpening', '']],
  ['theo', 'Theo Lindqvist', 'North', 'St. Johns', 'telegram', 'https://t.me/sample_theo', ['Beginner guitar', 'Open chords, one strumming pattern and a full song by the end of the first session. I can lend a guitar.']],
  ['priya', 'Priya Raman', 'Southeast', 'Sellwood', 'whatsapp', 'https://wa.me/15035550142', ['South Indian home cooking', 'Dosas, sambar and coconut chutney for people who have never made them.'], ['Spreadsheet basics', '']],
  ['wren', 'Wren Castillo', 'Northeast', 'Cully', 'signal', 'https://signal.me/#eu/sample-wren', ['Conversational Spanish', 'Relaxed practice over coffee, all levels. We talk; I correct gently.'], ['Seed starting and garden beds', 'What to plant when in our climate, and how to build a raised bed from salvaged lumber.']],
  ['sam', 'Sam Whitaker', 'Southwest', 'Multnomah Village', 'other', 'https://chat.example.com/sam', ['Sewing machine confidence', '']],
  ['noor', 'Noor Haddad', 'Northwest', 'Nob Hill', 'signal', 'https://signal.me/#eu/sample-noor', ['Film photography', 'Load a roll, meter by eye and walk the neighborhood shooting. We develop black and white in my kitchen.']],
  ['lee', 'Lee Tran', 'Beaverton', 'Cedar Hills', 'messenger', 'https://m.me/sample.lee', ['Fix a dripping faucet', '']],
  ['ana', 'Ana Petrov', 'Vancouver, WA', 'Arnada', 'discord', 'https://discord.com/users/100000000000000001', ['Chess for adults', '']],
];

function fresh() {
  const db = { who: ORGANIZER, invites: [], members: [], skills: [] };
  const at = n => new Date(Date.now() - n * 864e5).toISOString();
  P.forEach(([id, name, area, neighborhood, chat_app, chat_link, ...skills], i) => {
    db.invites.push({ email: `${id}@example.com`, note: '', is_admin: !i, created_at: at(40 - i) });
    db.members.push({ id: `${id}@example.com`, name, area, neighborhood, chat_app, chat_link });
    skills.forEach(([title, details], n) => db.skills.push({ id: `${id}-${n}`, member_id: `${id}@example.com`, title, details, created_at: at((i * 5 + n * 7) % 23 + 1) }));
  });
  db.invites.push({ email: 'newmember@example.com', note: 'Wren’s neighbor', is_admin: false, created_at: at(1) });
  return db;
}

export async function open() {
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { /* storage may be off */ }
  db ||= fresh();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* same */ } };
  const invited = email => db.invites.find(i => i.email === email);

  return {
    demo: true, demoCode: DEMO_CODE,
    async viewAs(email) { db.who = email; save(); },
    async reset() { db = fresh(); save(); },
    isInvited: email => !!invited(email),
    async session() {
      if (!db.who) return null;
      const i = invited(db.who);
      return { id: db.who, email: db.who, access: i ? (i.is_admin ? 'admin' : 'member') : 'none' };
    },
    async sendCode() {},
    async verify(email, code) {
      if (!invited(email) || code !== DEMO_CODE) throw new Error('That code is wrong or has expired. Check it, or ask for a new one.');
      db.who = email; save();
    },
    async signOut() { db.who = null; save(); },
    async profile() { return db.members.find(m => m.id === db.who) || null; },
    async saveProfile(p) {
      const m = db.members.find(m => m.id === db.who);
      m ? Object.assign(m, p) : db.members.push({ ...p, id: db.who });
      save();
    },
    async skills() {
      return db.skills.map(s => ({ ...s, member: db.members.find(m => m.id === s.member_id) }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async saveSkill({ id, title, details }) {
      const s = db.skills.find(s => s.id === id);
      s ? Object.assign(s, { title, details })
        : db.skills.push({ id: 's' + Date.now(), member_id: db.who, title, details, created_at: new Date().toISOString() });
      save();
    },
    async deleteSkill(id) { db.skills = db.skills.filter(s => s.id !== id); save(); },
    async people() {
      return [...db.invites].sort((a, b) => b.is_admin - a.is_admin || b.created_at.localeCompare(a.created_at))
        .map(i => ({ ...i, name: db.members.find(m => m.id === i.email)?.name || null }));
    },
    async invite(email, note) {
      if (invited(email)) throw new Error('That address is already invited.');
      db.invites.push({ email, note, is_admin: false, created_at: new Date().toISOString() }); save();
    },
    async uninvite(email) {
      db.invites = db.invites.filter(i => i.email !== email);
      db.members = db.members.filter(m => m.id !== email);
      db.skills = db.skills.filter(s => s.member_id !== email);
      save();
    },
  };
}
